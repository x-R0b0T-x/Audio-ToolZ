use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{Seek, SeekFrom, Write};
use std::path::Path;
use tauri::{Manager, Window};
use tauri_plugin_dialog::DialogExt;

const SECTOR_BYTES: usize = 2352;
const SECTORS_PER_SECOND: f64 = 75.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CdDriveInfo {
    pub letter: String,
    pub label: String,
    pub has_disc: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CdTrackEntry {
    pub number: u8,
    pub start_lba: u32,
    pub end_lba: u32,
    pub length_sectors: u32,
    pub duration_seconds: f64,
    pub is_audio: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CdTocInfo {
    pub drive: String,
    pub disc_id: String,
    pub first_track: u8,
    pub last_track: u8,
    pub leadout_lba: u32,
    pub total_seconds: f64,
    pub tracks: Vec<CdTrackEntry>,
}

/// Minimal pure-Rust SHA-1 (FIPS 180-4) used exclusively to compute the official MusicBrainz DiscID.
fn sha1_digest(data: &[u8]) -> [u8; 20] {
    let mut h0: u32 = 0x67452301;
    let mut h1: u32 = 0xEFCDAB89;
    let mut h2: u32 = 0x98BADCFE;
    let mut h3: u32 = 0x10325476;
    let mut h4: u32 = 0xC3D2E1F0;

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut msg = data.to_vec();
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }

        let (mut a, mut b, mut c, mut d, mut e) = (h0, h1, h2, h3, h4);
        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A827999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDCu32),
                _ => (b ^ c ^ d, 0xCA62C1D6u32),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }
        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }

    let mut out = [0u8; 20];
    out[0..4].copy_from_slice(&h0.to_be_bytes());
    out[4..8].copy_from_slice(&h1.to_be_bytes());
    out[8..12].copy_from_slice(&h2.to_be_bytes());
    out[12..16].copy_from_slice(&h3.to_be_bytes());
    out[16..20].copy_from_slice(&h4.to_be_bytes());
    out
}

/// MusicBrainz custom base64 encoding (`+` -> `.`, `/` -> `_`, `=` -> `-`).
fn mb_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._";
    let mut out = String::with_capacity(28);
    let mut i = 0;
    while i < bytes.len() {
        let b0 = bytes[i] as u32;
        let b1 = if i + 1 < bytes.len() { bytes[i + 1] as u32 } else { 0 };
        let b2 = if i + 2 < bytes.len() { bytes[i + 2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if i + 1 < bytes.len() {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('-');
        }
        if i + 2 < bytes.len() {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('-');
        }
        i += 3;
    }
    out
}

/// Computes the official MusicBrainz DiscID from first track, last track, leadout LBA, and track start LBAs.
fn compute_musicbrainz_disc_id(first_track: u8, last_track: u8, leadout_lba: u32, offsets: &[u32; 99]) -> String {
    let mut payload = String::with_capacity(4 + 8 * 100);
    payload.push_str(&format!("{first_track:02X}{last_track:02X}{:08X}", leadout_lba + 150));
    for off in offsets.iter() {
        payload.push_str(&format!("{off:08X}"));
    }
    let hash = sha1_digest(payload.as_bytes());
    mb_base64(&hash)
}

fn write_wav_header(file: &mut File, data_bytes: u32) -> Result<(), String> {
    let riff_size = 36u32.saturating_add(data_bytes);
    let mut hdr = [0u8; 44];
    hdr[0..4].copy_from_slice(b"RIFF");
    hdr[4..8].copy_from_slice(&riff_size.to_le_bytes());
    hdr[8..12].copy_from_slice(b"WAVE");
    hdr[12..16].copy_from_slice(b"fmt ");
    hdr[16..20].copy_from_slice(&16u32.to_le_bytes()); // PCM chunk size
    hdr[20..22].copy_from_slice(&1u16.to_le_bytes()); // PCM format
    hdr[22..24].copy_from_slice(&2u16.to_le_bytes()); // 2 channels (stereo)
    hdr[24..28].copy_from_slice(&44100u32.to_le_bytes()); // 44.1 kHz
    hdr[28..32].copy_from_slice(&(44100u32 * 4).to_le_bytes()); // byte rate
    hdr[32..34].copy_from_slice(&4u16.to_le_bytes()); // block align
    hdr[34..36].copy_from_slice(&16u16.to_le_bytes()); // 16-bit
    hdr[36..40].copy_from_slice(b"data");
    hdr[40..44].copy_from_slice(&data_bytes.to_le_bytes());
    file.seek(SeekFrom::Start(0)).map_err(|e| e.to_string())?;
    file.write_all(&hdr).map_err(|e| e.to_string())
}

#[cfg(target_os = "windows")]
mod win_cd {
    use super::*;
    use std::ffi::c_void;
    use std::ptr;

    const DRIVE_CDROM: u32 = 5;
    const GENERIC_READ: u32 = 0x80000000;
    const FILE_SHARE_READ: u32 = 0x00000001;
    const FILE_SHARE_WRITE: u32 = 0x00000002;
    const OPEN_EXISTING: u32 = 3;
    const INVALID_HANDLE_VALUE: isize = -1;

    const IOCTL_CDROM_READ_TOC: u32 = 0x00024000;
    const IOCTL_CDROM_RAW_READ: u32 = 0x0002403E;
    const IOCTL_STORAGE_EJECT_MEDIA: u32 = 0x002D4808;
    const CDROM_TRACK_MODE_CDDA: u32 = 2;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct TrackData {
        reserved: u8,
        control_adr: u8,
        track_number: u8,
        reserved1: u8,
        address: [u8; 4], // [0, M, S, F]
    }

    #[repr(C)]
    struct CdromToc {
        length: [u8; 2],
        first_track: u8,
        last_track: u8,
        track_data: [TrackData; 100],
    }

    #[repr(C)]
    struct RawReadInfo {
        disk_offset: i64,
        sector_count: u32,
        track_mode: u32,
    }

    extern "system" {
        fn GetDriveTypeW(lpRootPathName: *const u16) -> u32;
        fn CreateFileW(
            lpFileName: *const u16,
            dwDesiredAccess: u32,
            dwShareMode: u32,
            lpSecurityAttributes: *const c_void,
            dwCreationDisposition: u32,
            dwFlagsAndAttributes: u32,
            hTemplateFile: isize,
        ) -> isize;
        fn DeviceIoControl(
            hDevice: isize,
            dwIoControlCode: u32,
            lpInBuffer: *const c_void,
            nInBufferSize: u32,
            lpOutBuffer: *mut c_void,
            nOutBufferSize: u32,
            lpBytesReturned: *mut u32,
            lpOverlapped: *mut c_void,
        ) -> i32;
        fn CloseHandle(hObject: isize) -> i32;
    }

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn msf_to_lba(addr: [u8; 4]) -> u32 {
        let m = addr[1] as u32;
        let s = addr[2] as u32;
        let f = addr[3] as u32;
        (m * 60 * 75 + s * 75 + f).saturating_sub(150)
    }

    fn normalize_drive_letter(drive: &str) -> Result<char, String> {
        let ch = drive
            .trim()
            .chars()
            .find(|c| c.is_ascii_alphabetic())
            .ok_or_else(|| "Lettre de lecteur CD invalide.".to_string())?;
        Ok(ch.to_ascii_uppercase())
    }

    fn open_drive_handle(letter: char) -> Result<isize, String> {
        let dev_path = to_wide(&format!("\\\\.\\{letter}:"));
        let handle = unsafe {
            CreateFileW(
                dev_path.as_ptr(),
                GENERIC_READ,
                FILE_SHARE_READ | FILE_SHARE_WRITE,
                ptr::null(),
                OPEN_EXISTING,
                0,
                0,
            )
        };
        if handle == INVALID_HANDLE_VALUE || handle == 0 {
            return Err(format!("Impossible d'ouvrir le lecteur {letter}: (aucun CD ou accès refusé)."));
        }
        Ok(handle)
    }

    pub fn list_drives() -> Vec<CdDriveInfo> {
        let mut drives = Vec::new();
        for b in b'A'..=b'Z' {
            let letter = b as char;
            let root = to_wide(&format!("{letter}:\\"));
            let dtype = unsafe { GetDriveTypeW(root.as_ptr()) };
            if dtype == DRIVE_CDROM {
                let has_disc = read_toc(&format!("{letter}:")).is_ok();
                drives.push(CdDriveInfo {
                    letter: format!("{letter}:"),
                    label: format!("Lecteur CD/DVD ({letter}:)"),
                    has_disc,
                });
            }
        }
        drives
    }

    pub fn read_toc(drive: &str) -> Result<CdTocInfo, String> {
        let letter = normalize_drive_letter(drive)?;
        let handle = open_drive_handle(letter)?;

        let mut toc = CdromToc {
            length: [0; 2],
            first_track: 0,
            last_track: 0,
            track_data: [TrackData {
                reserved: 0,
                control_adr: 0,
                track_number: 0,
                reserved1: 0,
                address: [0; 4],
            }; 100],
        };
        let mut bytes_returned: u32 = 0;
        let ok = unsafe {
            DeviceIoControl(
                handle,
                IOCTL_CDROM_READ_TOC,
                ptr::null(),
                0,
                (&mut toc as *mut CdromToc) as *mut c_void,
                std::mem::size_of::<CdromToc>() as u32,
                &mut bytes_returned,
                ptr::null_mut(),
            )
        };
        unsafe { CloseHandle(handle) };

        if ok == 0 || toc.last_track < toc.first_track || toc.first_track == 0 {
            return Err(format!("Aucun CD Audio détecté dans le lecteur {letter}:."));
        }

        let track_count = (toc.last_track - toc.first_track + 1) as usize;
        if track_count == 0 || track_count >= 100 {
            return Err("Table des matières CD invalide.".to_string());
        }

        let mut tracks = Vec::with_capacity(track_count);
        let mut mb_offsets = [0u32; 99];

        for idx in 0..track_count {
            let cur = toc.track_data[idx];
            let next = toc.track_data[idx + 1];
            let start_lba = msf_to_lba(cur.address);
            let end_lba = msf_to_lba(next.address);
            let length_sectors = end_lba.saturating_sub(start_lba);
            // Bit 2 of control nibble (low 4 bits of control_adr): 0 = audio, 1 = data
            let is_audio = (cur.control_adr & 0x04) == 0;
            if cur.track_number >= 1 && (cur.track_number as usize) <= 99 {
                mb_offsets[(cur.track_number - 1) as usize] = start_lba + 150;
            }
            tracks.push(CdTrackEntry {
                number: cur.track_number,
                start_lba,
                end_lba,
                length_sectors,
                duration_seconds: length_sectors as f64 / SECTORS_PER_SECOND,
                is_audio,
            });
        }

        let leadout_lba = msf_to_lba(toc.track_data[track_count].address);
        let total_seconds = tracks.iter().filter(|t| t.is_audio).map(|t| t.duration_seconds).sum();
        let disc_id = compute_musicbrainz_disc_id(toc.first_track, toc.last_track, leadout_lba, &mb_offsets);

        Ok(CdTocInfo {
            drive: format!("{letter}:"),
            disc_id,
            first_track: toc.first_track,
            last_track: toc.last_track,
            leadout_lba,
            total_seconds,
            tracks,
        })
    }

    pub fn rip_sectors_to_wav(
        drive: &str,
        start_lba: u32,
        end_lba: u32,
        output_wav_path: &str,
        window: &Window,
    ) -> Result<u64, String> {
        if end_lba <= start_lba {
            return Err("Plage de secteurs CD invalide.".to_string());
        }
        let letter = normalize_drive_letter(drive)?;
        let handle = open_drive_handle(letter)?;

        if let Some(parent) = Path::new(output_wav_path).parent() {
            let _ = fs::create_dir_all(parent);
        }
        let mut out_file = File::create(output_wav_path)
            .map_err(|e| format!("Impossible de créer le fichier WAV ({e})."))?;
        write_wav_header(&mut out_file, 0)?;

        const CHUNK_SECTORS: u32 = 24;
        let mut buf = vec![0u8; (CHUNK_SECTORS as usize) * SECTOR_BYTES];
        let total_sectors = end_lba - start_lba;
        let mut current = start_lba;
        let mut total_written: u64 = 0;

        while current < end_lba {
            let count = (end_lba - current).min(CHUNK_SECTORS);
            let info = RawReadInfo {
                // Windows IOCTL_CDROM_RAW_READ expects sector offset * 2048
                disk_offset: (current as i64) * 2048,
                sector_count: count,
                track_mode: CDROM_TRACK_MODE_CDDA,
            };
            let need_bytes = (count as usize) * SECTOR_BYTES;
            let mut returned: u32 = 0;
            let ok = unsafe {
                DeviceIoControl(
                    handle,
                    IOCTL_CDROM_RAW_READ,
                    (&info as *const RawReadInfo) as *const c_void,
                    std::mem::size_of::<RawReadInfo>() as u32,
                    buf.as_mut_ptr() as *mut c_void,
                    need_bytes as u32,
                    &mut returned,
                    ptr::null_mut(),
                )
            };
            if ok == 0 {
                unsafe { CloseHandle(handle) };
                return Err(format!("Erreur de lecture audio CD au secteur {current}."));
            }
            let valid = (returned as usize).min(need_bytes);
            out_file.write_all(&buf[..valid]).map_err(|e| e.to_string())?;
            total_written += valid as u64;
            current += count;

            let done = current.saturating_sub(start_lba);
            let pct = (done as f64 / total_sectors.max(1) as f64) * 100.0;
            if let Some(view) = window.app_handle().get_webview_window(window.label()) {
                let _ = view.eval(&format!(
                    "window.dispatchEvent(new CustomEvent('audio-toolz:cd-rip-progress',{{detail:{{currentSector:{done},totalSectors:{total_sectors},percent:{pct:.2}}}}}))"
                ));
            }
        }

        unsafe { CloseHandle(handle) };
        write_wav_header(&mut out_file, total_written.min(u32::MAX as u64) as u32)?;
        out_file.flush().map_err(|e| e.to_string())?;
        Ok(total_written)
    }

    pub fn eject_drive(drive: &str) -> Result<(), String> {
        let letter = normalize_drive_letter(drive)?;
        let handle = open_drive_handle(letter)?;
        let mut returned: u32 = 0;
        let ok = unsafe {
            DeviceIoControl(
                handle,
                IOCTL_STORAGE_EJECT_MEDIA,
                ptr::null(),
                0,
                ptr::null_mut(),
                0,
                &mut returned,
                ptr::null_mut(),
            )
        };
        unsafe { CloseHandle(handle) };
        if ok == 0 {
            return Err(format!("Impossible d'éjecter le lecteur {letter}:."));
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn cd_list_drives() -> Vec<CdDriveInfo> {
    #[cfg(target_os = "windows")]
    {
        tauri::async_runtime::spawn_blocking(win_cd::list_drives)
            .await
            .unwrap_or_default()
    }
    #[cfg(not(target_os = "windows"))]
    {
        Vec::new()
    }
}

#[tauri::command]
pub async fn cd_read_toc(drive: String) -> Result<CdTocInfo, String> {
    #[cfg(target_os = "windows")]
    {
        tauri::async_runtime::spawn_blocking(move || win_cd::read_toc(&drive))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = drive;
        Err("Z-Ripper nécessite Windows pour l'accès natif au lecteur CD.".to_string())
    }
}

#[tauri::command]
pub async fn cd_rip_sector_range(
    drive: String,
    start_lba: u32,
    end_lba: u32,
    output_wav_path: String,
    window: Window,
) -> Result<u64, String> {
    #[cfg(target_os = "windows")]
    {
        tauri::async_runtime::spawn_blocking(move || {
            win_cd::rip_sectors_to_wav(&drive, start_lba, end_lba, &output_wav_path, &window)
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (drive, start_lba, end_lba, output_wav_path, window);
        Err("Z-Ripper nécessite Windows pour l'extraction audio CD.".to_string())
    }
}

#[tauri::command]
pub async fn cd_eject_drive(drive: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        tauri::async_runtime::spawn_blocking(move || win_cd::eject_drive(&drive))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = drive;
        Err("Éjection CD disponible uniquement sous Windows.".to_string())
    }
}

#[tauri::command]
pub async fn cd_pick_output_dir(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.dialog().file().pick_folder(move |folder| {
        let path = folder.and_then(|p| p.into_path().ok()).map(|p| p.to_string_lossy().to_string());
        let _ = tx.send(path);
    });
    rx.recv().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cd_write_file(path: String, data: Vec<u8>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(parent) = Path::new(&path).parent() {
            let _ = fs::create_dir_all(parent);
        }
        fs::write(&path, data).map_err(|e| format!("Écriture impossible ({e})."))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn cd_read_file_bytes(path: String) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs::read(&path).map_err(|e| format!("Lecture impossible ({e})."))
    })
    .await
    .map_err(|e| e.to_string())?
}
