//! Z-Splitter - Backend Rust de découpage CUE sécurisé (LOT 4.3).
//!
//! Principes stricts :
//! - WAV PCM et AIFF PCM : découpage direct aux frontières d'échantillons, sans réencodage.
//! - FLAC : décodage PCM exact via `symphonia`, découpage exact, puis réencodage FLAC sans perte (RFC 9639).
//! - MP3 : découpage direct aux frontières de trames MPEG sans réencodage, avec avertissement explicite
//!   (granularité ~26 ms, limites du bit reservoir, absence de garantie gapless).
//! - M4A / OGG Vorbis : décodage PCM exact via `symphonia` puis réencodage explicite (WAV 16/24-bit ou FLAC lossless).
//! - OPUS, APE, WMA : refusés proprement en V2.0 (décodeurs non activés).
//! - Métadonnées et pochettes écrites en réutilisant `crate::tags::write_single_file_atomic`.
//! - Sécurité : source jamais modifiée, zéro écrasement silencieux, temporaires nettoyés sur échec/annulation.

use crate::tags::{
    self, validate_windows_file_name, ZTagCoverAction, ZTagFields,
};
use lofty::file::AudioFile;
use lofty::probe::Probe;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use symphonia::core::codecs::{audio::AudioDecoderOptions, CodecParameters};
use symphonia::core::formats::{probe::Hint, FormatOptions};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use tauri::Emitter;
use tauri_plugin_dialog::DialogExt;
use uuid::Uuid;

static SPLIT_CANCEL: AtomicBool = AtomicBool::new(false);

const AUDIO_FILTER_EXTS: &[&str] = &["wav", "aiff", "aif", "flac", "mp3", "m4a", "mp4", "ogg"];

#[cfg(windows)]
mod win_split {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    const MOVEFILE_WRITE_THROUGH: u32 = 0x0000_0008;

    #[link(name = "kernel32")]
    extern "system" {
        fn MoveFileExW(
            lpExistingFileName: *const u16,
            lpNewFileName: *const u16,
            dwFlags: u32,
        ) -> i32;
    }

    pub fn move_no_overwrite(src: &Path, dst: &Path) -> Result<(), std::io::Error> {
        let s: Vec<u16> = OsStr::new(src).encode_wide().chain(std::iter::once(0)).collect();
        let d: Vec<u16> = OsStr::new(dst).encode_wide().chain(std::iter::once(0)).collect();
        let ok = unsafe { MoveFileExW(s.as_ptr(), d.as_ptr(), MOVEFILE_WRITE_THROUGH) };
        if ok != 0 {
            Ok(())
        } else {
            Err(std::io::Error::last_os_error())
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZSplitterAudioProbe {
    pub path: String,
    pub file_name: String,
    pub extension: String,
    pub format_label: String,
    pub supported: bool,
    pub split_mode_note: String,
    pub duration_secs: f64,
    pub sample_rate: u32,
    pub channels: u16,
    pub bit_depth: Option<u16>,
    pub bitrate_kbps: Option<u32>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZSplitterCueLoadResult {
    pub cue_path: String,
    pub cue_text: String,
    pub resolved_audio_path: Option<String>,
    pub audio_exists: bool,
    pub audio_probe: Option<ZSplitterAudioProbe>,
    pub default_output_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZSplitterTrackRequest {
    pub track_number: u32,
    pub title: String,
    pub artist: String,
    pub start_sec: f64,
    pub end_sec: f64,
    pub output_file_name: String,
    #[serde(default)]
    pub source_audio_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZSplitterExecuteRequest {
    pub source_audio_path: String,
    pub output_dir: String,
    /// "auto" | "wav16" | "wav24" | "flac"
    pub output_format: String,
    pub write_tags: bool,
    pub album: String,
    pub album_artist: String,
    pub genre: String,
    pub year: Option<u32>,
    pub disc_number: Option<u32>,
    pub disc_total: Option<u32>,
    pub cover_action: Option<ZTagCoverAction>,
    pub tracks: Vec<ZSplitterTrackRequest>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZSplitterTrackResult {
    pub track_number: u32,
    pub title: String,
    pub output_path: String,
    /// "ok" | "failed" | "cancelled"
    pub status: String,
    pub method_used: String,
    pub warning: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZSplitterExecuteResult {
    pub cancelled: bool,
    pub succeeded_count: usize,
    pub failed_count: usize,
    pub cancelled_count: usize,
    pub results: Vec<ZSplitterTrackResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZSplitterProgressEvent {
    pub current_index: usize,
    pub total_tracks: usize,
    pub track_title: String,
    pub percent: f64,
}

fn format_support_info(ext: &str) -> (&'static str, bool, &'static str) {
    match ext {
        "wav" => (
            "WAV PCM",
            true,
            "Découpage direct aux frontières d'échantillons, sans réencodage (PCM bit-exact).",
        ),
        "aiff" | "aif" => (
            "AIFF PCM",
            true,
            "Découpage direct aux frontières d'échantillons, sans réencodage (PCM bit-exact).",
        ),
        "flac" => (
            "FLAC",
            true,
            "Décodage PCM exact puis réencodage FLAC sans perte (identité PCM vérifiée).",
        ),
        "mp3" => (
            "MP3",
            true,
            "Découpage direct aux frontières de trames MPEG sans réencodage (~26 ms de granularité, limites bit reservoir, sans garantie gapless).",
        ),
        "m4a" | "mp4" => (
            "M4A / MP4",
            true,
            "Décodage PCM exact via Symphonia puis réencodage explicite (WAV ou FLAC sans perte).",
        ),
        "ogg" => (
            "OGG Vorbis",
            true,
            "Décodage PCM exact via Symphonia puis réencodage explicite (WAV ou FLAC sans perte).",
        ),
        "opus" => (
            "OPUS",
            false,
            "Format OPUS non pris en charge dans Z-Splitter V2.0 (décodeur non activé).",
        ),
        "ape" => (
            "APE",
            false,
            "Format APE non pris en charge dans Z-Splitter V2.0 (décodeur non activé).",
        ),
        "wma" => (
            "WMA",
            false,
            "Format WMA non pris en charge dans Z-Splitter V2.0.",
        ),
        _ => ("Audio", false, "Format non pris en charge par Z-Splitter."),
    }
}

pub fn probe_audio_for_splitter(path: &Path) -> ZSplitterAudioProbe {
    let path_str = path.to_string_lossy().to_string();
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path_str.clone());
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let (format_label, supported, split_mode_note) = format_support_info(&ext);

    if !path.exists() {
        return ZSplitterAudioProbe {
            path: path_str,
            file_name,
            extension: ext,
            format_label: format_label.into(),
            supported: false,
            split_mode_note: split_mode_note.into(),
            duration_secs: 0.0,
            sample_rate: 0,
            channels: 0,
            bit_depth: None,
            bitrate_kbps: None,
            error: Some("Fichier audio introuvable sur disque.".into()),
        };
    }

    if !supported {
        return ZSplitterAudioProbe {
            path: path_str,
            file_name,
            extension: ext,
            format_label: format_label.into(),
            supported: false,
            split_mode_note: split_mode_note.into(),
            duration_secs: 0.0,
            sample_rate: 0,
            channels: 0,
            bit_depth: None,
            bitrate_kbps: None,
            error: Some(split_mode_note.into()),
        };
    }

    match Probe::open(path).and_then(|p| p.read()) {
        Ok(tagged) => {
            let props = tagged.properties();
            ZSplitterAudioProbe {
                path: path_str,
                file_name,
                extension: ext,
                format_label: format_label.into(),
                supported: true,
                split_mode_note: split_mode_note.into(),
                duration_secs: props.duration().as_secs_f64(),
                sample_rate: props.sample_rate().unwrap_or(44100),
                channels: props.channels().unwrap_or(2) as u16,
                bit_depth: props.bit_depth().map(|b| b as u16),
                bitrate_kbps: props.audio_bitrate().or_else(|| props.overall_bitrate()),
                error: None,
            }
        }
        Err(e) => ZSplitterAudioProbe {
            path: path_str,
            file_name,
            extension: ext,
            format_label: format_label.into(),
            supported: false,
            split_mode_note: split_mode_note.into(),
            duration_secs: 0.0,
            sample_rate: 0,
            channels: 0,
            bit_depth: None,
            bitrate_kbps: None,
            error: Some(format!("Impossible d'analyser le fichier audio : {e}")),
        },
    }
}

fn dir_has_name_case_insensitive(dir: &Path, name: &str) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    entries.flatten().any(|e| {
        e.file_name()
            .to_str()
            .map(|s| s.eq_ignore_ascii_case(name))
            .unwrap_or(false)
    })
}

fn finalize_temp_without_overwrite(tmp: &Path, dst: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        win_split::move_no_overwrite(tmp, dst).map_err(|e| {
            let _ = fs::remove_file(tmp);
            format!("Impossible de finaliser le fichier (existe déjà ou verrouillé) : {e}")
        })
    }
    #[cfg(not(windows))]
    {
        if dst.exists() {
            let _ = fs::remove_file(tmp);
            return Err("Le fichier de destination existe déjà.".into());
        }
        fs::rename(tmp, dst).map_err(|e| {
            let _ = fs::remove_file(tmp);
            format!("Échec de finalisation du fichier : {e}")
        })
    }
}

// --- 1. Découpage WAV PCM direct (sans réencodage, bit-exact) ---

struct ParsedWav {
    fmt_chunk: Vec<u8>,
    sample_rate: u32,
    block_align: u16,
    data_offset: usize,
    data_len: usize,
}

fn parse_wav_structure(bytes: &[u8]) -> Result<ParsedWav, String> {
    if bytes.len() < 44 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err("En-tête RIFF/WAVE invalide.".into());
    }
    let mut pos = 12usize;
    let mut fmt_chunk: Option<Vec<u8>> = None;
    let mut sample_rate = 0u32;
    let mut channels = 0u16;
    let mut block_align = 0u16;
    let mut data_offset = 0usize;
    let mut data_len = 0usize;

    while pos + 8 <= bytes.len() {
        let id = &bytes[pos..pos + 4];
        let len = u32::from_le_bytes([bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]]) as usize;
        if pos + 8 + len > bytes.len() {
            break;
        }
        if id == b"fmt " && len >= 16 {
            let payload = &bytes[pos + 8..pos + 8 + len];
            let audio_fmt = u16::from_le_bytes([payload[0], payload[1]]);
            if audio_fmt != 1 && audio_fmt != 3 && audio_fmt != 0xFFFE {
                return Err(format!("WAV non PCM (format {audio_fmt}) non supporté en découpage direct."));
            }
            channels = u16::from_le_bytes([payload[2], payload[3]]);
            sample_rate = u32::from_le_bytes([payload[4], payload[5], payload[6], payload[7]]);
            block_align = u16::from_le_bytes([payload[12], payload[13]]);
            fmt_chunk = Some(payload.to_vec());
        } else if id == b"data" {
            data_offset = pos + 8;
            data_len = len;
        }
        pos += 8 + len + (len % 2);
    }

    let fmt = fmt_chunk.ok_or("Chunk fmt introuvable dans WAV.")?;
    if data_len == 0 || sample_rate == 0 || channels == 0 || block_align == 0 {
        return Err("Chunk data ou paramètres WAV invalides.".into());
    }
    Ok(ParsedWav {
        fmt_chunk: fmt,
        sample_rate,
        block_align,
        data_offset,
        data_len,
    })
}

fn slice_wav_direct(bytes: &[u8], wav: &ParsedWav, start_sec: f64, end_sec: f64) -> Result<Vec<u8>, String> {
    let total_frames = wav.data_len / (wav.block_align as usize);
    let start_frame = ((start_sec.max(0.0) * wav.sample_rate as f64).round() as usize).min(total_frames);
    let end_frame = ((end_sec.max(0.0) * wav.sample_rate as f64).round() as usize).min(total_frames);
    if end_frame <= start_frame {
        return Err("Plage d'échantillons WAV vide ou invalide.".into());
    }
    let byte_start = wav.data_offset + start_frame * (wav.block_align as usize);
    let byte_end = wav.data_offset + end_frame * (wav.block_align as usize);
    let slice = &bytes[byte_start..byte_end];

    let fmt_pad = wav.fmt_chunk.len() % 2;
    let data_pad = slice.len() % 2;
    let riff_size = 4 + (8 + wav.fmt_chunk.len() + fmt_pad) + (8 + slice.len() + data_pad);

    let mut out = Vec::with_capacity(8 + riff_size);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(riff_size as u32).to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&(wav.fmt_chunk.len() as u32).to_le_bytes());
    out.extend_from_slice(&wav.fmt_chunk);
    if fmt_pad == 1 {
        out.push(0);
    }
    out.extend_from_slice(b"data");
    out.extend_from_slice(&(slice.len() as u32).to_le_bytes());
    out.extend_from_slice(slice);
    if data_pad == 1 {
        out.push(0);
    }
    Ok(out)
}

// --- 2. Découpage AIFF PCM direct (sans réencodage, bit-exact) ---

struct ParsedAiff {
    channels: u16,
    bits_per_sample: u16,
    sample_rate_ext80: [u8; 10],
    sample_rate: u32,
    frame_bytes: usize,
    pcm_offset: usize,
    total_frames: usize,
}

fn decode_ieee80_sample_rate(b: &[u8; 10]) -> u32 {
    let exp = (((b[0] & 0x7f) as i32) << 8 | (b[1] as i32)) - 16383;
    let mant = u64::from_be_bytes([b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9]]);
    if exp < 0 || exp > 31 {
        return 44100;
    }
    let val = (mant as f64) * 2f64.powi(exp - 63);
    val.round().max(1.0) as u32
}

fn parse_aiff_structure(bytes: &[u8]) -> Result<ParsedAiff, String> {
    if bytes.len() < 46 || &bytes[0..4] != b"FORM" || &bytes[8..12] != b"AIFF" {
        return Err("En-tête FORM/AIFF PCM invalide.".into());
    }
    let mut pos = 12usize;
    let mut channels = 0u16;
    let mut bits_per_sample = 0u16;
    let mut sample_rate_ext80 = [0u8; 10];
    let mut sample_rate = 0u32;
    let mut num_frames = 0usize;
    let mut pcm_offset = 0usize;
    let mut ssnd_pcm_len = 0usize;

    while pos + 8 <= bytes.len() {
        let id = &bytes[pos..pos + 4];
        let len = u32::from_be_bytes([bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]]) as usize;
        if pos + 8 + len > bytes.len() {
            break;
        }
        if id == b"COMM" && len >= 18 {
            let p = &bytes[pos + 8..pos + 8 + len];
            channels = u16::from_be_bytes([p[0], p[1]]);
            num_frames = u32::from_be_bytes([p[2], p[3], p[4], p[5]]) as usize;
            bits_per_sample = u16::from_be_bytes([p[6], p[7]]);
            sample_rate_ext80.copy_from_slice(&p[8..18]);
            sample_rate = decode_ieee80_sample_rate(&sample_rate_ext80);
        } else if id == b"SSND" && len >= 8 {
            let ssnd_off = u32::from_be_bytes([bytes[pos + 8], bytes[pos + 9], bytes[pos + 10], bytes[pos + 11]]) as usize;
            pcm_offset = pos + 16 + ssnd_off;
            ssnd_pcm_len = len.saturating_sub(8 + ssnd_off);
        }
        pos += 8 + len + (len % 2);
    }

    let bytes_per_sample = ((bits_per_sample as usize) + 7) / 8;
    let frame_bytes = (channels as usize) * bytes_per_sample;
    if frame_bytes == 0 || ssnd_pcm_len == 0 || sample_rate == 0 {
        return Err("Chunks COMM/SSND AIFF invalides.".into());
    }
    let total_frames = num_frames.min(ssnd_pcm_len / frame_bytes);
    Ok(ParsedAiff {
        channels,
        bits_per_sample,
        sample_rate_ext80,
        sample_rate,
        frame_bytes,
        pcm_offset,
        total_frames,
    })
}

fn slice_aiff_direct(bytes: &[u8], aiff: &ParsedAiff, start_sec: f64, end_sec: f64) -> Result<Vec<u8>, String> {
    let start_frame = ((start_sec.max(0.0) * aiff.sample_rate as f64).round() as usize).min(aiff.total_frames);
    let end_frame = ((end_sec.max(0.0) * aiff.sample_rate as f64).round() as usize).min(aiff.total_frames);
    if end_frame <= start_frame {
        return Err("Plage d'échantillons AIFF vide ou invalide.".into());
    }
    let count = end_frame - start_frame;
    let byte_start = aiff.pcm_offset + start_frame * aiff.frame_bytes;
    let byte_end = aiff.pcm_offset + end_frame * aiff.frame_bytes;
    let slice = &bytes[byte_start..byte_end];

    let comm_size: u32 = 18;
    let ssnd_size: u32 = 8 + slice.len() as u32;
    let ssnd_pad = slice.len() % 2;
    let form_size: u32 = 4 + (8 + comm_size) + (8 + ssnd_size + ssnd_pad as u32);

    let mut out = Vec::with_capacity(8 + form_size as usize);
    out.extend_from_slice(b"FORM");
    out.extend_from_slice(&form_size.to_be_bytes());
    out.extend_from_slice(b"AIFF");
    out.extend_from_slice(b"COMM");
    out.extend_from_slice(&comm_size.to_be_bytes());
    out.extend_from_slice(&aiff.channels.to_be_bytes());
    out.extend_from_slice(&(count as u32).to_be_bytes());
    out.extend_from_slice(&aiff.bits_per_sample.to_be_bytes());
    out.extend_from_slice(&aiff.sample_rate_ext80);
    out.extend_from_slice(b"SSND");
    out.extend_from_slice(&ssnd_size.to_be_bytes());
    out.extend_from_slice(&0u32.to_be_bytes()); // offset
    out.extend_from_slice(&0u32.to_be_bytes()); // blockSize
    out.extend_from_slice(slice);
    if ssnd_pad == 1 {
        out.push(0);
    }
    Ok(out)
}

// --- 3. Découpage MP3 direct aux frontières de trames MPEG (sans réencodage) ---

#[derive(Debug, Clone)]
struct Mp3FrameInfo {
    offset: usize,
    length: usize,
    start_sec: f64,
    end_sec: f64,
}

fn parse_mp3_frame_header(hdr: &[u8]) -> Option<(usize, u32, u32)> {
    if hdr.len() < 4 || hdr[0] != 0xFF || (hdr[1] & 0xE0) != 0xE0 {
        return None;
    }
    let version_id = (hdr[1] >> 3) & 0x03;
    let layer = (hdr[1] >> 1) & 0x03;
    if version_id == 1 || layer != 1 {
        // Layer III uniquement (layer == 1)
        return None;
    }
    let br_idx = ((hdr[2] >> 4) & 0x0F) as usize;
    let sr_idx = ((hdr[2] >> 2) & 0x03) as usize;
    let padding = ((hdr[2] >> 1) & 0x01) as usize;
    if br_idx == 0 || br_idx == 15 || sr_idx == 3 {
        return None;
    }

    const BR_V1_L3: [u32; 16] = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
    const BR_V2_L3: [u32; 16] = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
    const SR_V1: [u32; 3] = [44100, 48000, 32000];
    const SR_V2: [u32; 3] = [22050, 24000, 16000];
    const SR_V25: [u32; 3] = [11025, 12000, 8000];

    let (bitrate_kbps, sample_rate, samples_per_frame) = match version_id {
        3 => (BR_V1_L3[br_idx], SR_V1[sr_idx], 1152u32),
        2 => (BR_V2_L3[br_idx], SR_V2[sr_idx], 576u32),
        0 => (BR_V2_L3[br_idx], SR_V25[sr_idx], 576u32),
        _ => return None,
    };
    let coeff = if version_id == 3 { 144 } else { 72 };
    let frame_len = (coeff * (bitrate_kbps as usize) * 1000) / (sample_rate as usize) + padding;
    if frame_len < 4 {
        return None;
    }
    Some((frame_len, sample_rate, samples_per_frame))
}

fn scan_mp3_frames(bytes: &[u8]) -> Result<Vec<Mp3FrameInfo>, String> {
    let mut pos = 0usize;
    if bytes.len() >= 10 && &bytes[0..3] == b"ID3" {
        let sz = (((bytes[6] & 0x7f) as usize) << 21)
            | (((bytes[7] & 0x7f) as usize) << 14)
            | (((bytes[8] & 0x7f) as usize) << 7)
            | ((bytes[9] & 0x7f) as usize);
        let footer = if (bytes[5] & 0x10) != 0 { 10 } else { 0 };
        pos = (10 + sz + footer).min(bytes.len());
    }
    let mut end = bytes.len();
    if end >= pos + 128 && &bytes[end - 128..end - 125] == b"TAG" {
        end -= 128;
    }

    let mut frames = Vec::new();
    let mut t_sec = 0.0f64;
    while pos + 4 <= end {
        if let Some((len, sr, spf)) = parse_mp3_frame_header(&bytes[pos..end]) {
            if pos + len <= end {
                // Ignore la trame d'en-tête Xing / Info sans audio si c'est la toute première trame
                let frame_slice = &bytes[pos..pos + len];
                let is_xing = frames.is_empty()
                    && (frame_slice.windows(4).any(|w| w == b"Xing" || w == b"Info"));
                if !is_xing {
                    let dur = (spf as f64) / (sr as f64);
                    frames.push(Mp3FrameInfo {
                        offset: pos,
                        length: len,
                        start_sec: t_sec,
                        end_sec: t_sec + dur,
                    });
                    t_sec += dur;
                }
                pos += len;
                continue;
            }
        }
        pos += 1;
    }
    if frames.is_empty() {
        return Err("Aucune trame MPEG Layer III valide trouvée dans le fichier MP3.".into());
    }
    Ok(frames)
}

fn slice_mp3_frames_direct(bytes: &[u8], frames: &[Mp3FrameInfo], start_sec: f64, end_sec: f64) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    for fr in frames {
        if fr.end_sec > start_sec && fr.start_sec < end_sec {
            out.extend_from_slice(&bytes[fr.offset..fr.offset + fr.length]);
        }
    }
    if out.is_empty() {
        return Err("Aucune trame MP3 comprise dans l'intervalle demandé.".into());
    }
    Ok(out)
}

// --- 4. Décodage PCM exact via Symphonia + encodeurs WAV PCM et FLAC lossless pur Rust ---

struct DecodedPcm {
    sample_rate: u32,
    channels: usize,
    bits_per_sample: u16,
    samples_i32: Vec<i32>, // entrelacés [L0, R0, L1, R1, ...] à l'échelle de bits_per_sample (16 ou 24 bits signés)
}

fn decode_pcm_exact_symphonia(bytes: &[u8]) -> Result<DecodedPcm, String> {
    let stream = MediaSourceStream::new(Box::new(Cursor::new(bytes.to_vec())), Default::default());
    let mut format = symphonia::default::get_probe()
        .probe(&Hint::new(), stream, FormatOptions::default(), MetadataOptions::default())
        .map_err(|e| format!("Échec d'analyse Symphonia : {e}"))?;

    let (track_id, sample_rate, channels, bits_per_sample, mut decoder) = format
        .tracks()
        .iter()
        .find_map(|track| {
            let params = match track.codec_params.as_ref()? {
                CodecParameters::Audio(p) => p,
                _ => return None,
            };
            let sr = params.sample_rate?;
            let ch = params.channels.as_ref().map(|c| c.count()).unwrap_or(2);
            let bps = params.bits_per_sample.unwrap_or(16) as u16;
            let dec = symphonia::default::get_codecs()
                .make_audio_decoder(params, &AudioDecoderOptions::default())
                .ok()?;
            Some((track.id, sr, ch, if bps > 16 { 24 } else { 16 }, dec))
        })
        .ok_or("Aucune piste audio décodable par Symphonia.")?;

    let scale = if bits_per_sample == 24 { 8_388_608.0f64 } else { 32_768.0f64 };
    let min_v = if bits_per_sample == 24 { -8_388_608i32 } else { -32_768i32 };
    let max_v = if bits_per_sample == 24 { 8_388_607i32 } else { 32_767i32 };

    let mut samples_i32 = Vec::new();
    let mut fbuf: Vec<f32> = Vec::new();
    let mut last_err: Option<String> = None;
    loop {
        match format.next_packet() {
            Ok(Some(pkt)) => {
                if pkt.track_id != track_id {
                    continue;
                }
                let audio = decoder.decode(&pkt).map_err(|e| format!("Erreur décodage Symphonia : {e}"))?;
                fbuf.resize(audio.samples_interleaved(), 0.0);
                audio.copy_to_slice_interleaved(&mut fbuf[..]);
                for &s in &fbuf {
                    let q = ((s as f64) * scale).round() as i32;
                    samples_i32.push(q.clamp(min_v, max_v));
                }
            }
            Ok(None) => break,
            Err(e) => {
                last_err = Some(e.to_string());
                break;
            }
        }
    }

    if samples_i32.is_empty() {
        return Err(format!(
            "Le décodage Symphonia n'a produit aucun échantillon ({:?}).",
            last_err
        ));
    }
    Ok(DecodedPcm {
        sample_rate,
        channels,
        bits_per_sample,
        samples_i32,
    })
}

fn encode_pcm_to_wav(
    samples_i32: &[i32],
    src_bits: u16,
    target_bits: u16,
    sample_rate: u32,
    channels: usize,
) -> Vec<u8> {
    let bytes_per_sample = (target_bits / 8) as usize;
    let data_len = samples_i32.len() * bytes_per_sample;
    let mut out = Vec::with_capacity(44 + data_len);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&((36 + data_len) as u32).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&(channels as u16).to_le_bytes());
    out.extend_from_slice(&sample_rate.to_le_bytes());
    out.extend_from_slice(&(sample_rate * (channels as u32) * (bytes_per_sample as u32)).to_le_bytes());
    out.extend_from_slice(&((channels * bytes_per_sample) as u16).to_le_bytes());
    out.extend_from_slice(&target_bits.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&(data_len as u32).to_le_bytes());

    for &v in samples_i32 {
        let shifted = if target_bits == src_bits {
            v
        } else if target_bits == 16 && src_bits == 24 {
            (v >> 8).clamp(-32768, 32767)
        } else if target_bits == 24 && src_bits == 16 {
            v << 8
        } else {
            v
        };
        if target_bits == 16 {
            out.extend_from_slice(&(shifted as i16).to_le_bytes());
        } else {
            let b = shifted.to_le_bytes();
            out.extend_from_slice(&b[0..3]);
        }
    }
    out
}

// --- Encodeur FLAC sans perte pur Rust (RFC 9639, CONSTANT / FIXED+Rice / VERBATIM, CRC-8 + CRC-16 exacts) ---

fn flac_crc8(data: &[u8]) -> u8 {
    use symphonia::core::checksum::Crc8Ccitt;
    use symphonia::core::io::Monitor;
    let mut crc = Crc8Ccitt::new(0);
    crc.process_buf_bytes(data);
    crc.crc()
}

fn flac_crc16(data: &[u8]) -> u16 {
    use symphonia::core::checksum::Crc16Ansi;
    use symphonia::core::io::Monitor;
    let mut crc = Crc16Ansi::new(0);
    crc.process_buf_bytes(data);
    crc.crc()
}

fn encode_utf8_u64(val: u64, out: &mut Vec<u8>) {
    if val < 0x80 {
        out.push(val as u8);
    } else if val < 0x800 {
        out.push(0xC0 | ((val >> 6) as u8));
        out.push(0x80 | ((val & 0x3F) as u8));
    } else if val < 0x10000 {
        out.push(0xE0 | ((val >> 12) as u8));
        out.push(0x80 | (((val >> 6) & 0x3F) as u8));
        out.push(0x80 | ((val & 0x3F) as u8));
    } else if val < 0x200000 {
        out.push(0xF0 | ((val >> 18) as u8));
        out.push(0x80 | (((val >> 12) & 0x3F) as u8));
        out.push(0x80 | (((val >> 6) & 0x3F) as u8));
        out.push(0x80 | ((val & 0x3F) as u8));
    } else {
        out.push(0xF8 | ((val >> 24) as u8));
        out.push(0x80 | (((val >> 18) & 0x3F) as u8));
        out.push(0x80 | (((val >> 12) & 0x3F) as u8));
        out.push(0x80 | (((val >> 6) & 0x3F) as u8));
        out.push(0x80 | ((val & 0x3F) as u8));
    }
}

struct BitWriter {
    buf: Vec<u8>,
    cur: u8,
    bits: u8,
}

impl BitWriter {
    fn new() -> Self {
        Self { buf: Vec::new(), cur: 0, bits: 0 }
    }
    fn write_bits(&mut self, val: u32, count: u8) {
        for i in (0..count).rev() {
            let bit = ((val >> i) & 1) as u8;
            self.cur = (self.cur << 1) | bit;
            self.bits += 1;
            if self.bits == 8 {
                self.buf.push(self.cur);
                self.cur = 0;
                self.bits = 0;
            }
        }
    }
    fn write_i64_bits(&mut self, val: i64, count: u8) {
        let mask = if count >= 64 { u64::MAX } else { (1u64 << count) - 1 };
        let u = (val as u64) & mask;
        for i in (0..count).rev() {
            let bit = ((u >> i) & 1) as u8;
            self.cur = (self.cur << 1) | bit;
            self.bits += 1;
            if self.bits == 8 {
                self.buf.push(self.cur);
                self.cur = 0;
                self.bits = 0;
            }
        }
    }
    fn write_rice(&mut self, residual: i64, param: u8) {
        let folded: u64 = if residual >= 0 {
            (residual as u64) << 1
        } else {
            ((-residual - 1) as u64) * 2 + 1
        };
        let quotient = folded >> param;
        for _ in 0..quotient {
            self.write_bits(0, 1);
        }
        self.write_bits(1, 1);
        if param > 0 {
            let mask = (1u64 << param) - 1;
            let rem = folded & mask;
            for i in (0..param).rev() {
                let bit = ((rem >> i) & 1) as u8;
                self.cur = (self.cur << 1) | bit;
                self.bits += 1;
                if self.bits == 8 {
                    self.buf.push(self.cur);
                    self.cur = 0;
                    self.bits = 0;
                }
            }
        }
    }
    fn align_byte(&mut self) {
        if self.bits > 0 {
            self.cur <<= 8 - self.bits;
            self.buf.push(self.cur);
            self.cur = 0;
            self.bits = 0;
        }
    }
}

/// Encode un subframe FLAC optimal (CONSTANT / FIXED ordres 0..4 + Rice / VERBATIM).
/// Retourne les bits exacts (non alignés) pour permettre l'emballage compact multi-canaux.
fn encode_flac_subframe_bits(samples: &[i32], bps: u8) -> (Vec<u8>, u8, u8) {
    let n = samples.len();
    let write_to = |bw: &mut BitWriter, kind: u8, order: usize, rice_k: u8, residuals: &[i64]| {
        if kind == 0 {
            bw.write_bits(0x00, 8);
            bw.write_i64_bits(samples[0] as i64, bps);
        } else if kind == 1 {
            bw.write_bits(0x02, 8);
            for &s in samples {
                bw.write_i64_bits(s as i64, bps);
            }
        } else {
            let hdr = ((0b001000u32 | (order as u32)) << 1) & 0x7E;
            bw.write_bits(hdr, 8);
            for i in 0..order {
                bw.write_i64_bits(samples[i] as i64, bps);
            }
            bw.write_bits(0b00, 2);
            bw.write_bits(0, 4);
            bw.write_bits(rice_k as u32, 4);
            for &r in residuals {
                bw.write_rice(r, rice_k);
            }
        }
    };

    if n > 0 && samples.iter().all(|&s| s == samples[0]) {
        let mut bw = BitWriter::new();
        write_to(&mut bw, 0, 0, 0, &[]);
        return (bw.buf, bw.cur, bw.bits);
    }

    let verbatim_bits: u64 = 8 + (n as u64) * (bps as u64);
    let mut best_bits = verbatim_bits;
    let mut best_cfg: Option<(usize, u8, Vec<i64>)> = None;

    if n >= 16 {
        let mut residuals = Vec::with_capacity(n);
        for order in 0..=4usize {
            if n <= order { continue; }
            residuals.clear();
            let mut sum_folded: u128 = 0;
            let mut safe = true;
            for i in order..n {
                let s0 = samples[i] as i64;
                let pred: i64 = match order {
                    0 => 0,
                    1 => samples[i - 1] as i64,
                    2 => 2 * (samples[i - 1] as i64) - (samples[i - 2] as i64),
                    3 => 3 * (samples[i - 1] as i64) - 3 * (samples[i - 2] as i64) + (samples[i - 3] as i64),
                    _ => 4 * (samples[i - 1] as i64) - 6 * (samples[i - 2] as i64) + 4 * (samples[i - 3] as i64) - (samples[i - 4] as i64),
                };
                let r = s0 - pred;
                if r.abs() > 16_777_216 {
                    safe = false;
                    break;
                }
                let folded: u64 = if r >= 0 { (r as u64) << 1 } else { ((-r - 1) as u64) * 2 + 1 };
                sum_folded += folded as u128;
                residuals.push(r);
            }
            if !safe || residuals.is_empty() { continue; }
            let mean = (sum_folded / (residuals.len() as u128)).max(1) as f64;
            let est_k = (mean.log2().floor() as i32).clamp(0, 14) as u8;
            let candidates = [est_k.saturating_sub(1), est_k, (est_k + 1).min(14)];
            for &k in &candidates {
                let mut total_bits: u64 = 8 + (order as u64) * (bps as u64) + 2 + 4 + 4;
                for &r in &residuals {
                    let folded: u64 = if r >= 0 { (r as u64) << 1 } else { ((-r - 1) as u64) * 2 + 1 };
                    let q = folded >> k;
                    if q > 4096 {
                        total_bits = u64::MAX;
                        break;
                    }
                    total_bits += q + 1 + (k as u64);
                }
                if total_bits < best_bits {
                    best_bits = total_bits;
                    best_cfg = Some((order, k, residuals.clone()));
                }
            }
        }
    }

    let mut bw = BitWriter::new();
    if let Some((order, k, res)) = best_cfg {
        write_to(&mut bw, 2, order, k, &res);
    } else {
        write_to(&mut bw, 1, 0, 0, &[]);
    }
    (bw.buf, bw.cur, bw.bits)
}

fn append_bit_chunk(dst: &mut BitWriter, bytes: &[u8], tail: u8, tail_bits: u8) {
    for &b in bytes {
        dst.write_bits(b as u32, 8);
    }
    if tail_bits > 0 {
        dst.write_bits(tail as u32, tail_bits);
    }
}

fn encode_pcm_to_flac_lossless(
    samples_i32: &[i32],
    sample_rate: u32,
    channels: usize,
    bits_per_sample: u16,
) -> Result<Vec<u8>, String> {
    if channels == 0 || channels > 8 {
        return Err("Nombre de canaux FLAC non supporté.".into());
    }
    let total_frames = samples_i32.len() / channels;
    if total_frames == 0 {
        return Err("Aucun échantillon à encoder en FLAC.".into());
    }
    let bps = if bits_per_sample == 24 { 24u16 } else { 16u16 };
    let block_size: usize = 1024;

    let mut out = Vec::new();
    out.extend_from_slice(b"fLaC");

    // Bloc STREAMINFO (last_metadata_block = 0, type = 0, len = 34)
    out.push(0x00);
    out.extend_from_slice(&[0x00, 0x00, 34]);
    let mut si = [0u8; 34];
    si[0..2].copy_from_slice(&(block_size as u16).to_be_bytes()); // min blocksize (fixed strategy)
    si[2..4].copy_from_slice(&(block_size as u16).to_be_bytes()); // max blocksize
    // min/max framesize remplis après encodage
    let sr20 = sample_rate & 0xFFFFF;
    let ch3 = ((channels - 1) as u32) & 0x07;
    let bps5 = ((bps - 1) as u32) & 0x1F;
    let ts36 = (total_frames as u64) & 0xF_FFFF_FFFF;
    si[10] = (sr20 >> 12) as u8;
    si[11] = ((sr20 >> 4) & 0xFF) as u8;
    si[12] = (((sr20 & 0x0F) << 4) | (ch3 << 1) | ((bps5 >> 4) & 1)) as u8;
    si[13] = (((bps5 & 0x0F) << 4) | (((ts36 >> 32) as u32) & 0x0F)) as u8;
    si[14..18].copy_from_slice(&((ts36 & 0xFFFF_FFFF) as u32).to_be_bytes());
    out.extend_from_slice(&si);

    // Bloc PADDING standard (last_metadata_block = 1, type = 1, len = 64) comme libFLAC/ffmpeg
    out.push(0x81);
    out.extend_from_slice(&[0x00, 0x00, 64]);
    out.extend_from_slice(&[0u8; 64]);

    let sr_code: u8 = match sample_rate {
        88200 => 0b0001,
        176400 => 0b0010,
        192000 => 0b0011,
        8000 => 0b0100,
        16000 => 0b0101,
        22050 => 0b0110,
        24000 => 0b0111,
        32000 => 0b1000,
        44100 => 0b1001,
        48000 => 0b1010,
        96000 => 0b1011,
        sr if sr <= 65_535 => 0b1101,
        sr if sr <= 655_350 && sr % 10 == 0 => 0b1110,
        _ => 0b0000,
    };
    let bps_code: u8 = if bps == 24 { 0b110 } else { 0b100 };

    let mut frame_index: u64 = 0;
    let mut offset_frames: usize = 0;
    let mut min_frame_len: u32 = u32::MAX;
    let mut max_frame_len: u32 = 0;
    while offset_frames < total_frames {
        let cur_bs = (total_frames - offset_frames).min(block_size);
        let mut frame = Vec::new();
        // Sync code 14 bits (0x3FFE) + reserved 0 + blocking strategy 0 (fixed -> frame number)
        frame.push(0xFF);
        frame.push(0xF8);
        let bs_code: u8 = if cur_bs == 1024 { 0b1010 } else { 0b0111 }; // 0b0111 = 16-bit (blocksize - 1)
        frame.push((bs_code << 4) | sr_code);
        let ch_assign = ((channels - 1) as u8) & 0x0F;
        frame.push((ch_assign << 4) | (bps_code << 1));
        encode_utf8_u64(frame_index, &mut frame);
        if bs_code == 0b0111 {
            frame.extend_from_slice(&((cur_bs - 1) as u16).to_be_bytes());
        }
        if sr_code == 0b1101 {
            frame.extend_from_slice(&(sample_rate as u16).to_be_bytes());
        } else if sr_code == 0b1110 {
            frame.extend_from_slice(&((sample_rate / 10) as u16).to_be_bytes());
        }
        let crc8 = flac_crc8(&frame);
        frame.push(crc8);

        // Subframes optimaux (CONSTANT / FIXED+Rice / VERBATIM) pour chaque canal
        let mut bw = BitWriter::new();
        let mut ch_buf = vec![0i32; cur_bs];
        for ch in 0..channels {
            for i in 0..cur_bs {
                ch_buf[i] = samples_i32[(offset_frames + i) * channels + ch];
            }
            let (s_bytes, s_tail, s_bits) = encode_flac_subframe_bits(&ch_buf, bps as u8);
            append_bit_chunk(&mut bw, &s_bytes, s_tail, s_bits);
        }
        bw.align_byte();
        frame.extend_from_slice(&bw.buf);
        let crc16 = flac_crc16(&frame);
        frame.extend_from_slice(&crc16.to_be_bytes());

        let flen = frame.len() as u32;
        if flen < min_frame_len { min_frame_len = flen; }
        if flen > max_frame_len { max_frame_len = flen; }
        out.extend_from_slice(&frame);
        offset_frames += cur_bs;
        frame_index += 1;
    }

    // Renseigne min_framesize (si[4..7] -> out[12..15]) et max_framesize (si[7..10] -> out[15..18])
    if min_frame_len != u32::MAX && max_frame_len <= 0xFF_FFFF {
        out[12] = ((min_frame_len >> 16) & 0xFF) as u8;
        out[13] = ((min_frame_len >> 8) & 0xFF) as u8;
        out[14] = (min_frame_len & 0xFF) as u8;
        out[15] = ((max_frame_len >> 16) & 0xFF) as u8;
        out[16] = ((max_frame_len >> 8) & 0xFF) as u8;
        out[17] = (max_frame_len & 0xFF) as u8;
    }

    Ok(out)
}

// --- Moteur principal d'exécution sécurisée de Z-Splitter ---

pub fn execute_split_with_cancel<F>(
    req: ZSplitterExecuteRequest,
    cancel_flag: &AtomicBool,
    mut on_progress: F,
) -> Result<ZSplitterExecuteResult, String>
where
    F: FnMut(ZSplitterProgressEvent),
{
    let src_path = Path::new(&req.source_audio_path);
    if !src_path.exists() {
        return Err("Le fichier audio source est introuvable.".into());
    }
    let src_ext = src_path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let (_, supported, support_note) = format_support_info(&src_ext);
    if !supported {
        return Err(support_note.into());
    }
    if req.tracks.is_empty() {
        return Err("Aucune piste à découper.".into());
    }

    let out_dir = Path::new(&req.output_dir);
    fs::create_dir_all(out_dir).map_err(|e| format!("Impossible de créer le dossier de sortie ({e})"))?;

    // 1. Pré-vérification complète de TOUS les noms de sortie avant toute écriture
    let mut seen_names = HashSet::new();
    for tr in &req.tracks {
        let clean_name = tr.output_file_name.trim();
        validate_windows_file_name(clean_name)?;
        let key = clean_name.to_lowercase();
        if !seen_names.insert(key) {
            return Err(format!("Collision de noms détectée dans le lot : « {clean_name} »."));
        }
        if dir_has_name_case_insensitive(out_dir, clean_name) {
            return Err(format!(
                "Le fichier de sortie « {clean_name} » existe déjà (écrasement refusé)."
            ));
        }
    }

    // 2. Cache multi-fichiers en une passe (chaque source lue/décodée au plus une fois)
    struct CachedSource {
        bytes: Vec<u8>,
        effective_out: String,
        wav_info: Option<ParsedWav>,
        aiff_info: Option<ParsedAiff>,
        mp3_frames: Option<Vec<Mp3FrameInfo>>,
        decoded_pcm: Option<DecodedPcm>,
    }
    let mut source_cache: std::collections::HashMap<String, CachedSource> = std::collections::HashMap::new();
    let resolve_effective_out = |ext: &str| -> String {
        match req.output_format.as_str() {
            "wav16" => "wav16".into(),
            "wav24" => "wav24".into(),
            "flac" => "flac".into(),
            _ => match ext {
                "wav" => "wav-direct".into(),
                "aiff" | "aif" => "aiff-direct".into(),
                "mp3" => "mp3-direct".into(),
                "flac" => "flac".into(),
                _ => "wav16".into(),
            },
        }
    };
    let load_source = |path_str: &str, cache: &mut std::collections::HashMap<String, CachedSource>| -> Result<(), String> {
        if cache.contains_key(path_str) {
            return Ok(());
        }
        let p = Path::new(path_str);
        if !p.exists() {
            return Err(format!("Le fichier audio source est introuvable : {path_str}"));
        }
        let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
        let (_, sup, note) = format_support_info(&ext);
        if !sup {
            return Err(note.into());
        }
        let bytes = fs::read(p).map_err(|e| format!("Impossible de lire le fichier source ({e})"))?;
        let eff = resolve_effective_out(&ext);
        let wav_info = if eff == "wav-direct" { Some(parse_wav_structure(&bytes)?) } else { None };
        let aiff_info = if eff == "aiff-direct" { Some(parse_aiff_structure(&bytes)?) } else { None };
        let mp3_frames = if eff == "mp3-direct" { Some(scan_mp3_frames(&bytes)?) } else { None };
        let decoded_pcm = if matches!(eff.as_str(), "wav16" | "wav24" | "flac") {
            Some(decode_pcm_exact_symphonia(&bytes)?)
        } else {
            None
        };
        cache.insert(path_str.to_string(), CachedSource { bytes, effective_out: eff, wav_info, aiff_info, mp3_frames, decoded_pcm });
        Ok(())
    };
    let default_effective_out = resolve_effective_out(&src_ext);
    load_source(&req.source_audio_path, &mut source_cache)?;

    let op_id = Uuid::new_v4().to_string();
    let mut created_temps: Vec<PathBuf> = Vec::new();
    let total_tracks = req.tracks.len();
    let track_total_u32 = total_tracks as u32;
    let mut results = Vec::with_capacity(total_tracks);
    let mut cancelled = false;

    for (idx, tr) in req.tracks.iter().enumerate() {
        if cancel_flag.load(Ordering::SeqCst) {
            cancelled = true;
            results.push(ZSplitterTrackResult {
                track_number: tr.track_number,
                title: tr.title.clone(),
                output_path: out_dir.join(tr.output_file_name.trim()).to_string_lossy().to_string(),
                status: "cancelled".into(),
                method_used: default_effective_out.clone(),
                warning: None,
                error: Some("Opération annulée par l'utilisateur.".into()),
            });
            continue;
        }

        on_progress(ZSplitterProgressEvent {
            current_index: idx + 1,
            total_tracks,
            track_title: tr.title.clone(),
            percent: ((idx as f64) / (total_tracks as f64)) * 100.0,
        });

        let final_name = tr.output_file_name.trim();
        let final_path = out_dir.join(final_name);
        let out_ext = final_path
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_else(|| "wav".into());
        let stem = final_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("track");
        let tmp_path = out_dir.join(format!(".{stem}.{op_id}.{idx}.atz-split-tmp.{out_ext}"));
        created_temps.push(tmp_path.clone());

        let tr_src_path = tr
            .source_audio_path
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&req.source_audio_path);
        let mut method_used = default_effective_out.clone();
        let mut warning: Option<String> = None;
        let produce_res: Result<(), String> = (|| {
            if tr.end_sec <= tr.start_sec {
                return Err("Bornes de découpage incohérentes (fin <= début).".into());
            }
            load_source(tr_src_path, &mut source_cache)?;
            let cached = source_cache.get(tr_src_path).unwrap();
            method_used = cached.effective_out.clone();
            let out_bytes: Vec<u8> = match cached.effective_out.as_str() {
                "wav-direct" => slice_wav_direct(&cached.bytes, cached.wav_info.as_ref().unwrap(), tr.start_sec, tr.end_sec)?,
                "aiff-direct" => slice_aiff_direct(&cached.bytes, cached.aiff_info.as_ref().unwrap(), tr.start_sec, tr.end_sec)?,
                "mp3-direct" => {
                    warning = Some(
                        "MP3 découpé aux frontières de trames (~26 ms, limites bit reservoir, sans garantie gapless).".into(),
                    );
                    slice_mp3_frames_direct(&cached.bytes, cached.mp3_frames.as_ref().unwrap(), tr.start_sec, tr.end_sec)?
                }
                "wav16" | "wav24" | "flac" => {
                    let pcm = cached.decoded_pcm.as_ref().unwrap();
                    let total_frames = pcm.samples_i32.len() / pcm.channels;
                    let s_frame = ((tr.start_sec.max(0.0) * pcm.sample_rate as f64).round() as usize).min(total_frames);
                    let e_frame = ((tr.end_sec.max(0.0) * pcm.sample_rate as f64).round() as usize).min(total_frames);
                    if e_frame <= s_frame {
                        return Err("Plage PCM décodée vide ou hors limites.".into());
                    }
                    let slice = &pcm.samples_i32[s_frame * pcm.channels..e_frame * pcm.channels];
                    if cached.effective_out == "flac" {
                        encode_pcm_to_flac_lossless(slice, pcm.sample_rate, pcm.channels, pcm.bits_per_sample)?
                    } else {
                        let target_bits = if cached.effective_out == "wav24" { 24 } else { 16 };
                        encode_pcm_to_wav(slice, pcm.bits_per_sample, target_bits, pcm.sample_rate, pcm.channels)
                    }
                }
                _ => return Err("Mode de sortie inconnu.".into()),
            };

            fs::write(&tmp_path, &out_bytes).map_err(|e| format!("Échec d'écriture temporaire ({e})"))?;

            if req.write_tags {
                let fields = ZTagFields {
                    title: tr.title.clone(),
                    artist: if tr.artist.trim().is_empty() {
                        req.album_artist.clone()
                    } else {
                        tr.artist.clone()
                    },
                    album: req.album.clone(),
                    album_artist: req.album_artist.clone(),
                    track_number: if tr.track_number > 0 { Some(tr.track_number) } else { None },
                    track_total: Some(track_total_u32),
                    disc_number: req.disc_number,
                    disc_total: req.disc_total,
                    year: req.year,
                    genre: req.genre.clone(),
                    composer: String::new(),
                    comment: String::new(),
                    lyrics: String::new(),
                    custom_fields: vec![],
                };
                let cov = req.cover_action.clone().unwrap_or(ZTagCoverAction {
                    action: "keep".into(),
                    mime: None,
                    base64: None,
                });
                tags::write_single_file_atomic(&tmp_path, &fields, &cov, None, true)?;
            }

            finalize_temp_without_overwrite(&tmp_path, &final_path)?;
            Ok(())
        })();

        match produce_res {
            Ok(()) => {
                results.push(ZSplitterTrackResult {
                    track_number: tr.track_number,
                    title: tr.title.clone(),
                    output_path: final_path.to_string_lossy().to_string(),
                    status: "ok".into(),
                    method_used: method_used.clone(),
                    warning,
                    error: None,
                });
            }
            Err(err) => {
                let _ = fs::remove_file(&tmp_path);
                results.push(ZSplitterTrackResult {
                    track_number: tr.track_number,
                    title: tr.title.clone(),
                    output_path: final_path.to_string_lossy().to_string(),
                    status: "failed".into(),
                    method_used: method_used.clone(),
                    warning,
                    error: Some(err),
                });
            }
        }
    }

    // Nettoyage garanti des temporaires appartenant UNIQUEMENT à cette opération
    for tp in created_temps {
        if tp.exists() {
            let _ = fs::remove_file(tp);
        }
    }

    on_progress(ZSplitterProgressEvent {
        current_index: total_tracks,
        total_tracks,
        track_title: String::new(),
        percent: 100.0,
    });

    let succeeded_count = results.iter().filter(|r| r.status == "ok").count();
    let failed_count = results.iter().filter(|r| r.status == "failed").count();
    let cancelled_count = results.iter().filter(|r| r.status == "cancelled").count();

    Ok(ZSplitterExecuteResult {
        cancelled,
        succeeded_count,
        failed_count,
        cancelled_count,
        results,
    })
}

// --- Commandes Tauri 2 exposées au frontend ---

#[tauri::command]
pub async fn zsplitter_pick_cue(app: tauri::AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter("CUE Sheet", &["cue"])
            .blocking_pick_file();
        Ok(picked.and_then(|p| p.into_path().ok().map(|pb| pb.to_string_lossy().to_string())))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn zsplitter_pick_audio(app: tauri::AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter("Audio", AUDIO_FILTER_EXTS)
            .blocking_pick_file();
        Ok(picked.and_then(|p| p.into_path().ok().map(|pb| pb.to_string_lossy().to_string())))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn zsplitter_pick_output_dir(app: tauri::AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app.dialog().file().blocking_pick_folder();
        Ok(picked.and_then(|p| p.into_path().ok().map(|pb| pb.to_string_lossy().to_string())))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn zsplitter_probe_audio(path: String) -> Result<ZSplitterAudioProbe, String> {
    tauri::async_runtime::spawn_blocking(move || Ok(probe_audio_for_splitter(Path::new(&path))))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn zsplitter_read_cue_and_probe(cue_path: String) -> Result<ZSplitterCueLoadResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let cp = PathBuf::from(&cue_path);
        let raw_bytes = fs::read(&cp).map_err(|e| format!("Impossible de lire le fichier CUE ({e})"))?;
        // Tolère UTF-8 et repli Latin-1 (très courant dans les fichiers .cue anciens)
        let cue_text = match String::from_utf8(raw_bytes.clone()) {
            Ok(s) => s,
            Err(_) => raw_bytes.iter().map(|&b| b as char).collect(),
        };

        // Extrait la première directive FILE "..." pour résoudre le chemin audio voisin
        let mut file_ref: Option<String> = None;
        for line in cue_text.lines() {
            let trimmed = line.trim();
            if trimmed.to_ascii_uppercase().starts_with("FILE ") {
                let rest = trimmed[5..].trim();
                if let Some(stripped) = rest.strip_prefix('"') {
                    if let Some(end_q) = stripped.find('"') {
                        file_ref = Some(stripped[..end_q].to_string());
                        break;
                    }
                } else if let Some(first_tok) = rest.split_whitespace().next() {
                    file_ref = Some(first_tok.to_string());
                    break;
                }
            }
        }

        let parent = cp.parent().unwrap_or_else(|| Path::new("."));
        let default_output_dir = parent
            .join(format!(
                "{}_split",
                cp.file_stem().and_then(|s| s.to_str()).unwrap_or("tracks")
            ))
            .to_string_lossy()
            .to_string();

        let resolved = file_ref.map(|f| {
            let p = PathBuf::from(&f);
            if p.is_absolute() { p } else { parent.join(p) }
        });
        let audio_exists = resolved.as_ref().map(|p| p.exists()).unwrap_or(false);
        let audio_probe = resolved.as_ref().map(|p| probe_audio_for_splitter(p));

        Ok(ZSplitterCueLoadResult {
            cue_path,
            cue_text,
            resolved_audio_path: resolved.map(|p| p.to_string_lossy().to_string()),
            audio_exists,
            audio_probe,
            default_output_dir,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn zsplitter_execute(
    app: tauri::AppHandle,
    req: ZSplitterExecuteRequest,
) -> Result<ZSplitterExecuteResult, String> {
    SPLIT_CANCEL.store(false, Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        execute_split_with_cancel(req, &SPLIT_CANCEL, |ev| {
            let _ = app.emit("zsplitter-progress", ev);
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn zsplitter_cancel() {
    SPLIT_CANCEL.store(true, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_MP3: &[u8] = include_bytes!("test_fixtures/sample.mp3");
    const SAMPLE_FLAC: &[u8] = include_bytes!("test_fixtures/sample.flac");
    const SAMPLE_M4A: &[u8] = include_bytes!("test_fixtures/sample.m4a");
    const SAMPLE_OGG: &[u8] = include_bytes!("test_fixtures/sample.ogg");

    fn make_wav_pcm16(samples: &[i16], sr: u32) -> Vec<u8> {
        let payload: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
        let mut b = Vec::new();
        b.extend_from_slice(b"RIFF");
        b.extend_from_slice(&(36 + payload.len() as u32).to_le_bytes());
        b.extend_from_slice(b"WAVEfmt ");
        b.extend_from_slice(&16u32.to_le_bytes());
        b.extend_from_slice(&1u16.to_le_bytes());
        b.extend_from_slice(&2u16.to_le_bytes());
        b.extend_from_slice(&sr.to_le_bytes());
        b.extend_from_slice(&(sr * 4).to_le_bytes());
        b.extend_from_slice(&4u16.to_le_bytes());
        b.extend_from_slice(&16u16.to_le_bytes());
        b.extend_from_slice(b"data");
        b.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        b.extend_from_slice(&payload);
        b
    }

    fn make_aiff_pcm16(samples: &[i16]) -> Vec<u8> {
        let payload: Vec<u8> = samples.iter().flat_map(|s| s.to_be_bytes()).collect();
        let num_frames = (samples.len() / 2) as u32;
        let comm_size: u32 = 18;
        let ssnd_size: u32 = 8 + payload.len() as u32;
        let form_size: u32 = 4 + (8 + comm_size) + (8 + ssnd_size);
        let mut b = Vec::new();
        b.extend_from_slice(b"FORM");
        b.extend_from_slice(&form_size.to_be_bytes());
        b.extend_from_slice(b"AIFF");
        b.extend_from_slice(b"COMM");
        b.extend_from_slice(&comm_size.to_be_bytes());
        b.extend_from_slice(&2u16.to_be_bytes());
        b.extend_from_slice(&num_frames.to_be_bytes());
        b.extend_from_slice(&16u16.to_be_bytes());
        b.extend_from_slice(&[0x40, 0x0e, 0xac, 0x44, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
        b.extend_from_slice(b"SSND");
        b.extend_from_slice(&ssnd_size.to_be_bytes());
        b.extend_from_slice(&0u32.to_be_bytes());
        b.extend_from_slice(&0u32.to_be_bytes());
        b.extend_from_slice(&payload);
        b
    }

    #[test]
    fn wav_and_aiff_direct_split_preserve_exact_pcm_samples_source_and_metadata() {
        let dir = std::env::temp_dir().join(format!("zsplit-pcm-{}", Uuid::new_v4()));
        let out_wav = dir.join("out_wav");
        let out_aiff = dir.join("out_aiff");
        fs::create_dir_all(&dir).unwrap();

        // 2 secondes à 44100 Hz stéréo (88200 frames = 176400 échantillons i16)
        let samples: Vec<i16> = (0..44100 * 2 * 2)
            .map(|i| ((i as f32 * 0.031).sin() * 20000.0) as i16)
            .collect();
        let wav_bytes = make_wav_pcm16(&samples, 44100);
        let aiff_bytes = make_aiff_pcm16(&samples);

        let wav_src = dir.join("album.wav");
        let aiff_src = dir.join("album.aiff");
        fs::write(&wav_src, &wav_bytes).unwrap();
        fs::write(&aiff_src, &aiff_bytes).unwrap();

        // 1. Découpage WAV direct en 2 pistes de 1.0 s + écriture métadonnées Z-Tag
        let res_wav = execute_split_with_cancel(
            ZSplitterExecuteRequest {
                source_audio_path: wav_src.to_string_lossy().to_string(),
                output_dir: out_wav.to_string_lossy().to_string(),
                output_format: "auto".into(),
                write_tags: true,
                album: "Album Test".into(),
                album_artist: "ZONYX".into(),
                genre: "Electronic".into(),
                year: Some(2026),
                disc_number: Some(1),
                disc_total: Some(1),
                cover_action: None,
                tracks: vec![
                    ZSplitterTrackRequest {
                        track_number: 1,
                        title: "Intro".into(),
                        artist: "Artiste 1".into(),
                        start_sec: 0.0,
                        end_sec: 1.0,
                        output_file_name: "01 - Artiste 1 - Intro.wav".into(),
                        source_audio_path: None,
                    },
                    ZSplitterTrackRequest {
                        track_number: 2,
                        title: "Outro".into(),
                        artist: "Artiste 2".into(),
                        start_sec: 1.0,
                        end_sec: 2.0,
                        output_file_name: "02 - Artiste 2 - Outro.wav".into(),
                        source_audio_path: None,
                    },
                ],
            },
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();

        assert_eq!(res_wav.succeeded_count, 2);
        assert_eq!(res_wav.failed_count, 0);
        // Source 100 % intacte
        assert_eq!(fs::read(&wav_src).unwrap(), wav_bytes);

        // Vérification PCM exacte piste 1 et piste 2 via Symphonia
        let p1 = decode_pcm_exact_symphonia(&fs::read(out_wav.join("01 - Artiste 1 - Intro.wav")).unwrap()).unwrap();
        let p2 = decode_pcm_exact_symphonia(&fs::read(out_wav.join("02 - Artiste 2 - Outro.wav")).unwrap()).unwrap();
        let ref1: Vec<i32> = samples[0..44100 * 2].iter().map(|&v| v as i32).collect();
        let ref2: Vec<i32> = samples[44100 * 2..44100 * 4].iter().map(|&v| v as i32).collect();
        assert_eq!(p1.samples_i32, ref1, "PCM WAV piste 1 doit être strictement identique");
        assert_eq!(p2.samples_i32, ref2, "PCM WAV piste 2 doit être strictement identique");

        // Vérification métadonnées écrites via Z-Tag
        let rec1 = tags::read_tag_record(&out_wav.join("01 - Artiste 1 - Intro.wav"));
        assert_eq!(rec1.fields.title, "Intro");
        assert_eq!(rec1.fields.artist, "Artiste 1");
        assert_eq!(rec1.fields.album, "Album Test");
        assert_eq!(rec1.fields.track_number, Some(1));
        assert_eq!(rec1.fields.track_total, Some(2));

        // 2. Découpage AIFF direct en 2 pistes de 1.0 s + vérification PCM exacte
        let res_aiff = execute_split_with_cancel(
            ZSplitterExecuteRequest {
                source_audio_path: aiff_src.to_string_lossy().to_string(),
                output_dir: out_aiff.to_string_lossy().to_string(),
                output_format: "auto".into(),
                write_tags: true,
                album: "AIFF Album".into(),
                album_artist: "ZONYX".into(),
                genre: "House".into(),
                year: Some(2026),
                disc_number: Some(1),
                disc_total: Some(1),
                cover_action: None,
                tracks: vec![
                    ZSplitterTrackRequest {
                        track_number: 1,
                        title: "Part 1".into(),
                        artist: "A".into(),
                        start_sec: 0.0,
                        end_sec: 1.0,
                        output_file_name: "01 - Part 1.aiff".into(),
                        source_audio_path: None,
                    },
                    ZSplitterTrackRequest {
                        track_number: 2,
                        title: "Part 2".into(),
                        artist: "B".into(),
                        start_sec: 1.0,
                        end_sec: 2.0,
                        output_file_name: "02 - Part 2.aiff".into(),
                        source_audio_path: None,
                    },
                ],
            },
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();

        assert_eq!(res_aiff.succeeded_count, 2);
        let a1 = decode_pcm_exact_symphonia(&fs::read(out_aiff.join("01 - Part 1.aiff")).unwrap()).unwrap();
        let a2 = decode_pcm_exact_symphonia(&fs::read(out_aiff.join("02 - Part 2.aiff")).unwrap()).unwrap();
        assert_eq!(a1.samples_i32, ref1, "PCM AIFF piste 1 doit être strictement identique");
        assert_eq!(a2.samples_i32, ref2, "PCM AIFF piste 2 doit être strictement identique");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn flac_split_reencodes_losslessly_with_bit_exact_pcm_identity_and_tags() {
        let dir = std::env::temp_dir().join(format!("zsplit-flac-{}", Uuid::new_v4()));
        let out_dir = dir.join("out");
        fs::create_dir_all(&dir).unwrap();
        let src = dir.join("album.flac");
        fs::write(&src, SAMPLE_FLAC).unwrap();

        let ref_pcm = decode_pcm_exact_symphonia(SAMPLE_FLAC).unwrap();
        let total_frames = ref_pcm.samples_i32.len() / ref_pcm.channels;
        let mid_sec = (total_frames / 2) as f64 / ref_pcm.sample_rate as f64;
        let end_sec = total_frames as f64 / ref_pcm.sample_rate as f64;

        let res = execute_split_with_cancel(
            ZSplitterExecuteRequest {
                source_audio_path: src.to_string_lossy().to_string(),
                output_dir: out_dir.to_string_lossy().to_string(),
                output_format: "auto".into(),
                write_tags: true,
                album: "FLAC Studio".into(),
                album_artist: "ZONYX".into(),
                genre: "Ambient".into(),
                year: Some(2026),
                disc_number: Some(1),
                disc_total: Some(1),
                cover_action: None,
                tracks: vec![
                    ZSplitterTrackRequest {
                        track_number: 1,
                        title: "First Half".into(),
                        artist: "ZONYX".into(),
                        start_sec: 0.0,
                        end_sec: mid_sec,
                        output_file_name: "01 - First Half.flac".into(),
                        source_audio_path: None,
                    },
                    ZSplitterTrackRequest {
                        track_number: 2,
                        title: "Second Half".into(),
                        artist: "ZONYX".into(),
                        start_sec: mid_sec,
                        end_sec,
                        output_file_name: "02 - Second Half.flac".into(),
                        source_audio_path: None,
                    },
                ],
            },
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();

        assert_eq!(res.succeeded_count, 2);
        let d1 = decode_pcm_exact_symphonia(&fs::read(out_dir.join("01 - First Half.flac")).unwrap()).unwrap();
        let d2 = decode_pcm_exact_symphonia(&fs::read(out_dir.join("02 - Second Half.flac")).unwrap()).unwrap();
        let mut combined = d1.samples_i32;
        combined.extend_from_slice(&d2.samples_i32);
        assert_eq!(combined, ref_pcm.samples_i32, "Le réencodage FLAC doit préserver l'identité PCM exacte");

        let rec = tags::read_tag_record(&out_dir.join("02 - Second Half.flac"));
        assert_eq!(rec.fields.title, "Second Half");
        assert_eq!(rec.fields.track_number, Some(2));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn mp3_frame_split_m4a_ogg_reencode_and_safety_guards() {
        let dir = std::env::temp_dir().join(format!("zsplit-guard-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        // 1. MP3 découpage direct aux frontières de trames + avertissement explicite
        let mp3_src = dir.join("mix.mp3");
        fs::write(&mp3_src, SAMPLE_MP3).unwrap();
        let out_mp3 = dir.join("out_mp3");
        let res_mp3 = execute_split_with_cancel(
            ZSplitterExecuteRequest {
                source_audio_path: mp3_src.to_string_lossy().to_string(),
                output_dir: out_mp3.to_string_lossy().to_string(),
                output_format: "auto".into(),
                write_tags: true,
                album: "Mix MP3".into(),
                album_artist: "DJ".into(),
                genre: "Club".into(),
                year: Some(2026),
                disc_number: None,
                disc_total: None,
                cover_action: None,
                tracks: vec![ZSplitterTrackRequest {
                    track_number: 1,
                    title: "Track 1".into(),
                    artist: "DJ".into(),
                    start_sec: 0.0,
                    end_sec: 0.12,
                    output_file_name: "01 - Track 1.mp3".into(),
                    source_audio_path: None,
                }],
            },
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        assert_eq!(res_mp3.succeeded_count, 1);
        assert!(res_mp3.results[0].warning.as_deref().unwrap_or("").contains("gapless"));
        assert!(decode_pcm_exact_symphonia(&fs::read(out_mp3.join("01 - Track 1.mp3")).unwrap()).is_ok());

        // 2. M4A et OGG Vorbis -> décodage Symphonia + réencodage WAV/FLAC
        for (name, bytes, out_fmt, out_file) in [
            ("src.m4a", SAMPLE_M4A, "wav16", "01 - m4a.wav"),
            ("src.ogg", SAMPLE_OGG, "flac", "01 - ogg.flac"),
        ] {
            let p = dir.join(name);
            fs::write(&p, bytes).unwrap();
            let odir = dir.join(format!("out_{name}"));
            let r = execute_split_with_cancel(
                ZSplitterExecuteRequest {
                    source_audio_path: p.to_string_lossy().to_string(),
                    output_dir: odir.to_string_lossy().to_string(),
                    output_format: out_fmt.into(),
                    write_tags: false,
                    album: String::new(),
                    album_artist: String::new(),
                    genre: String::new(),
                    year: None,
                    disc_number: None,
                    disc_total: None,
                    cover_action: None,
                    tracks: vec![ZSplitterTrackRequest {
                        track_number: 1,
                        title: "Cut".into(),
                        artist: String::new(),
                        start_sec: 0.0,
                        end_sec: 0.1,
                        output_file_name: out_file.into(),
                        source_audio_path: None,
                    }],
                },
                &AtomicBool::new(false),
                |_| {},
            )
            .unwrap();
            assert_eq!(r.succeeded_count, 1);
            assert!(odir.join(out_file).exists());
        }

        // 3. Collision de noms + fichier déjà existant refusés AVANT écriture
        let col_err = execute_split_with_cancel(
            ZSplitterExecuteRequest {
                source_audio_path: mp3_src.to_string_lossy().to_string(),
                output_dir: out_mp3.to_string_lossy().to_string(),
                output_format: "auto".into(),
                write_tags: false,
                album: String::new(),
                album_artist: String::new(),
                genre: String::new(),
                year: None,
                disc_number: None,
                disc_total: None,
                cover_action: None,
                tracks: vec![ZSplitterTrackRequest {
                    track_number: 1,
                    title: "Exists".into(),
                    artist: String::new(),
                    start_sec: 0.0,
                    end_sec: 0.1,
                    output_file_name: "01 - Track 1.mp3".into(), // existe déjà !
                    source_audio_path: None,
                }],
            },
            &AtomicBool::new(false),
            |_| {},
        );
        assert!(col_err.is_err(), "Un fichier existant ne doit jamais être écrasé");

        // 4. Annulation + échec d'une piste sans corrompre les autres + formats non supportés
        let out_cancel = dir.join("out_cancel");
        let cancel_flag = AtomicBool::new(true);
        let r_can = execute_split_with_cancel(
            ZSplitterExecuteRequest {
                source_audio_path: mp3_src.to_string_lossy().to_string(),
                output_dir: out_cancel.to_string_lossy().to_string(),
                output_format: "auto".into(),
                write_tags: false,
                album: String::new(),
                album_artist: String::new(),
                genre: String::new(),
                year: None,
                disc_number: None,
                disc_total: None,
                cover_action: None,
                tracks: vec![ZSplitterTrackRequest {
                    track_number: 1,
                    title: "C".into(),
                    artist: String::new(),
                    start_sec: 0.0,
                    end_sec: 0.1,
                    output_file_name: "01 - C.mp3".into(),
                    source_audio_path: None,
                }],
            },
            &cancel_flag,
            |_| {},
        )
        .unwrap();
        assert!(r_can.cancelled);
        assert_eq!(r_can.cancelled_count, 1);
        assert!(!out_cancel.join("01 - C.mp3").exists());

        // Échec d'une piste (bornes invalides) n'empêche pas la piste valide de réussir
        let out_partial = dir.join("out_partial");
        let r_part = execute_split_with_cancel(
            ZSplitterExecuteRequest {
                source_audio_path: mp3_src.to_string_lossy().to_string(),
                output_dir: out_partial.to_string_lossy().to_string(),
                output_format: "auto".into(),
                write_tags: false,
                album: String::new(),
                album_artist: String::new(),
                genre: String::new(),
                year: None,
                disc_number: None,
                disc_total: None,
                cover_action: None,
                tracks: vec![
                    ZSplitterTrackRequest {
                        track_number: 1,
                        title: "Bad".into(),
                        artist: String::new(),
                        start_sec: 0.1,
                        end_sec: 0.05, // invalide
                        output_file_name: "01 - Bad.mp3".into(),
                        source_audio_path: None,
                    },
                    ZSplitterTrackRequest {
                        track_number: 2,
                        title: "Good".into(),
                        artist: String::new(),
                        start_sec: 0.0,
                        end_sec: 0.1,
                        output_file_name: "02 - Good.mp3".into(),
                        source_audio_path: None,
                    },
                ],
            },
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        assert_eq!(r_part.failed_count, 1);
        assert_eq!(r_part.succeeded_count, 1);
        assert!(!out_partial.join("01 - Bad.mp3").exists());
        assert!(out_partial.join("02 - Good.mp3").exists());

        // Formats non supportés refusés proprement
        for bad_ext in ["opus", "ape", "wma"] {
            let p = dir.join(format!("test.{bad_ext}"));
            fs::write(&p, b"dummy").unwrap();
            assert!(!probe_audio_for_splitter(&p).supported);
        }

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn flac_sample_rate_encoding_rfc9639_symphonia_and_ffmpeg() {
        let dir = std::env::temp_dir().join(format!("zsplit-flac-sr-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let ffmpeg_ok = std::process::Command::new("ffmpeg")
            .arg("-version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);

        // (sample_rate, expected_sr_code, expected_extra_u16)
        let cases: &[(u32, u8, Option<u16>)] = &[
            (40_000, 0b1101, Some(40_000)),
            (65_535, 0b1101, Some(65_535)),
            (70_000, 0b1110, Some(7_000)),
            (70_001, 0b0000, None),
            (96_000, 0b1011, None),
            (111_111, 0b0000, None),
        ];

        // 1500 frames stéréo 16-bit (1 trame de 1024 + 1 dernière trame courte de 476)
        let frames_count = 1500usize;
        let channels = 2usize;
        let ref_samples: Vec<i32> = (0..frames_count * channels)
            .map(|i| (((i as f64) * 0.043).sin() * 18_000.0).round() as i32)
            .collect();
        let ref_pcm_le: Vec<u8> = ref_samples
            .iter()
            .flat_map(|&s| (s as i16).to_le_bytes())
            .collect();

        for &(sr, exp_code, exp_extra) in cases {
            let flac = encode_pcm_to_flac_lossless(&ref_samples, sr, channels, 16).unwrap();

            // 1. Cohérence STREAMINFO (20 bits @ out[18..21])
            let si_sr = ((flac[18] as u32) << 12)
                | ((flac[19] as u32) << 4)
                | (((flac[20] as u32) >> 4) & 0x0F);
            assert_eq!(si_sr, sr, "STREAMINFO sample_rate incohérent pour {sr} Hz");

            // 2. Vérification en-tête de la trame 0 (offset 4 + 38 STREAMINFO + 68 PADDING = 110)
            let f0 = &flac[110..];
            assert_eq!(&f0[0..2], &[0xFF, 0xF8]);
            let got_sr_code = f0[2] & 0x0F;
            assert_eq!(got_sr_code, exp_code, "sr_code incorrect pour {sr} Hz");

            // Header fixe 1024 : 4 octets + frame_index(0)=1 octet -> offset 5
            let header_len_before_crc8 = match exp_extra {
                Some(expected_val) => {
                    let encoded_val = u16::from_be_bytes([f0[5], f0[6]]);
                    assert_eq!(encoded_val, expected_val, "Valeur sr encodée incorrecte pour {sr} Hz");
                    7usize
                }
                None => 5usize,
            };
            let expected_crc8 = flac_crc8(&f0[..header_len_before_crc8]);
            assert_eq!(f0[header_len_before_crc8], expected_crc8, "CRC-8 invalide pour {sr} Hz");

            // Vérifie aussi le CRC-16 exact de la trame 0 (taille variable avec FIXED+Rice)
            let total_blocks = (frames_count + 1023) / 1024;
            if total_blocks == 1 {
                let frame0_body_end = f0.len() - 2;
                let expected_crc16 = flac_crc16(&f0[..frame0_body_end]);
                let got_crc16 = u16::from_be_bytes([f0[frame0_body_end], f0[frame0_body_end + 1]]);
                assert_eq!(got_crc16, expected_crc16, "CRC-16 invalide pour {sr} Hz");
            }
            assert!(flac.len() < ref_pcm_le.len(), "FLAC FIXED+Rice doit compresser le signal pour {sr} Hz (flac={} pcm={})", flac.len(), ref_pcm_le.len());

            // 3. Décodage intégral Symphonia + comparaison PCM bit-à-bit
            let dec = decode_pcm_exact_symphonia(&flac).unwrap();
            assert_eq!(dec.sample_rate, sr, "Symphonia sample_rate incorrect pour {sr} Hz");
            assert_eq!(dec.samples_i32, ref_samples, "Symphonia PCM différent pour {sr} Hz");

            // 4. Vérification indépendante FFmpeg si disponible
            if ffmpeg_ok {
                let fpath = dir.join(format!("sr_{sr}.flac"));
                let out_pcm = dir.join(format!("sr_{sr}.pcm"));
                fs::write(&fpath, &flac).unwrap();
                let status = std::process::Command::new("ffmpeg")
                    .args([
                        "-y",
                        "-v",
                        "error",
                        "-i",
                        fpath.to_str().unwrap(),
                        "-f",
                        "s16le",
                        "-acodec",
                        "pcm_s16le",
                        out_pcm.to_str().unwrap(),
                    ])
                    .output()
                    .unwrap();
                assert!(
                    status.status.success(),
                    "FFmpeg a rejeté {sr} Hz : {}",
                    String::from_utf8_lossy(&status.stderr)
                );
                assert_eq!(
                    fs::read(&out_pcm).unwrap(),
                    ref_pcm_le,
                    "FFmpeg PCM différent pour {sr} Hz"
                );
            }
        }

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn zsplitter_flac_fixed_rice_24bit_and_multi_file_cue() {
        let dir = std::env::temp_dir().join(format!("atz_split_v21_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        let sr = 48000u32;
        let frames = 2048usize;
        let mut samples_24 = Vec::with_capacity(frames * 2);
        for i in 0..frames {
            let l = ((2.0 * std::f64::consts::PI * 440.0 * i as f64 / sr as f64).sin() * 4_000_000.0) as i32;
            let r = ((2.0 * std::f64::consts::PI * 660.0 * i as f64 / sr as f64).cos() * 3_500_000.0) as i32;
            samples_24.push(l);
            samples_24.push(r);
        }
        let flac24 = encode_pcm_to_flac_lossless(&samples_24, sr, 2, 24).unwrap();
        let raw_pcm_bytes = frames * 2 * 3;
        assert!(flac24.len() < raw_pcm_bytes * 7 / 10, "FLAC 24-bit FIXED+Rice doit réduire nettement la taille ({} vs {})", flac24.len(), raw_pcm_bytes);
        let dec24 = decode_pcm_exact_symphonia(&flac24).unwrap();
        assert_eq!(dec24.samples_i32, samples_24, "FLAC 24-bit doit être bit-exact");

        let make_wav = |freq: f64| -> Vec<u8> {
            let n = 4800usize;
            let mut s = Vec::with_capacity(n * 2);
            for i in 0..n {
                let v = ((2.0 * std::f64::consts::PI * freq * i as f64 / 48000.0).sin() * 12000.0) as i32;
                s.push(v);
                s.push(v);
            }
            encode_pcm_to_wav(&s, 16, 16, 48000, 2)
        };
        let src1 = dir.join("side_a.wav");
        let src2 = dir.join("side_b.wav");
        let out_dir = dir.join("out");
        fs::write(&src1, make_wav(330.0)).unwrap();
        fs::write(&src2, make_wav(550.0)).unwrap();

        let req = ZSplitterExecuteRequest {
            source_audio_path: src1.to_string_lossy().to_string(),
            output_dir: out_dir.to_string_lossy().to_string(),
            output_format: "flac".into(),
            write_tags: false,
            album: "MultiTest".into(),
            album_artist: "Audio ToolZ".into(),
            genre: "Electronic".into(),
            year: Some(2026),
            disc_number: Some(1),
            disc_total: Some(1),
            cover_action: None,
            tracks: vec![
                ZSplitterTrackRequest {
                    track_number: 1,
                    title: "A1".into(),
                    artist: "Art".into(),
                    start_sec: 0.0,
                    end_sec: 0.08,
                    output_file_name: "01_A1.flac".into(),
                    source_audio_path: Some(src1.to_string_lossy().to_string()),
                },
                ZSplitterTrackRequest {
                    track_number: 2,
                    title: "B1".into(),
                    artist: "Art".into(),
                    start_sec: 0.0,
                    end_sec: 0.08,
                    output_file_name: "02_B1.flac".into(),
                    source_audio_path: Some(src2.to_string_lossy().to_string()),
                },
            ],
        };
        let flag = AtomicBool::new(false);
        let res = execute_split_with_cancel(req, &flag, |_| {}).unwrap();
        assert_eq!(res.succeeded_count, 2);
        assert_eq!(res.failed_count, 0);
        assert!(out_dir.join("01_A1.flac").exists());
        assert!(out_dir.join("02_B1.flac").exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
