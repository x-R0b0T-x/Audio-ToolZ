//! Z-Tag - Backend Rust de lecture/écriture sécurisée des métadonnées audio via `lofty` (LOT 4.2).
//!
//! Garanties techniques :
//! - Aucun réencodage audio : `lofty` ne modifie que les blocs/chunks/atomes de métadonnées.
//! - Remplacement atomique Windows via `ReplaceFileW(..., REPLACEFILE_WRITE_THROUGH)` (aucune fenêtre
//!   où le fichier cible disparaît) et `MoveFileExW` sans écrasement pour les renommages.
//! - Journal de transaction persistant (`manifest.json`, statut `in_progress` -> `completed`) créé
//!   AVANT la première écriture du lot, permettant la récupération après arrêt brutal.
//! - Annulation coopérative de lot avec rollback automatique des fichiers déjà modifiés.
//! - Mémorisation et restauration de la version ID3v2 d'origine (v2.3 / v2.4).
//! - Limitations propres à chaque conteneur explicitement exposées (WMA refusé en écriture).

use lofty::ape::{ApeItem, ApeTag};
use lofty::config::WriteOptions;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::id3::v2::{ExtendedTextFrame, Frame, Id3v2Tag};
use lofty::mp4::{Atom, AtomData, AtomIdent, Ilst};
use lofty::ogg::tag::VorbisComments;
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::probe::Probe;
use lofty::tag::items::Timestamp;
use lofty::tag::{Accessor, ItemKey, ItemValue, SplitTag, Tag, TagType};
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri_plugin_dialog::DialogExt;
use uuid::Uuid;

static BATCH_CANCEL: AtomicBool = AtomicBool::new(false);

const SUPPORTED_EXTS: &[&str] = &[
    "mp3", "flac", "wav", "aiff", "aif", "m4a", "mp4", "ogg", "opus", "ape", "wma",
];

const WINDOWS_RESERVED_STEMS: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

#[cfg(windows)]
mod win_atomic {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    const REPLACEFILE_WRITE_THROUGH: u32 = 0x0000_0001;
    const MOVEFILE_WRITE_THROUGH: u32 = 0x0000_0008;

    #[link(name = "kernel32")]
    extern "system" {
        fn ReplaceFileW(
            lpReplacedFileName: *const u16,
            lpReplacementFileName: *const u16,
            lpBackupFileName: *const u16,
            dwReplaceFlags: u32,
            lpExclude: *mut core::ffi::c_void,
            lpReserved: *mut core::ffi::c_void,
        ) -> i32;

        fn MoveFileExW(
            lpExistingFileName: *const u16,
            lpNewFileName: *const u16,
            dwFlags: u32,
        ) -> i32;
    }

    fn to_wide(p: &Path) -> Vec<u16> {
        OsStr::new(p).encode_wide().chain(std::iter::once(0)).collect()
    }

    /// Remplacement atomique NTFS via `ReplaceFileW` avec `REPLACEFILE_WRITE_THROUGH`.
    /// Aucune fenêtre pendant laquelle `target` disparaît.
    pub fn replace_file_atomic(
        target: &Path,
        replacement: &Path,
        backup_file: Option<&Path>,
    ) -> Result<(), std::io::Error> {
        let t = to_wide(target);
        let r = to_wide(replacement);
        let b_vec = backup_file.map(to_wide);
        let b_ptr = b_vec.as_ref().map_or(std::ptr::null(), |v| v.as_ptr());
        let ok = unsafe {
            ReplaceFileW(
                t.as_ptr(),
                r.as_ptr(),
                b_ptr,
                REPLACEFILE_WRITE_THROUGH,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        if ok != 0 {
            Ok(())
        } else {
            Err(std::io::Error::last_os_error())
        }
    }

    /// Déplacement atomique sans jamais écraser une destination existante.
    pub fn move_file_no_overwrite(src: &Path, dst: &Path) -> Result<(), std::io::Error> {
        let s = to_wide(src);
        let d = to_wide(dst);
        let ok = unsafe { MoveFileExW(s.as_ptr(), d.as_ptr(), MOVEFILE_WRITE_THROUGH) };
        if ok != 0 {
            Ok(())
        } else {
            Err(std::io::Error::last_os_error())
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ZTagCustomField {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZTagCoverData {
    pub mime: String,
    pub base64: String,
    pub size_bytes: usize,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ZTagFields {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub album_artist: String,
    pub track_number: Option<u32>,
    pub track_total: Option<u32>,
    pub disc_number: Option<u32>,
    pub disc_total: Option<u32>,
    pub year: Option<u32>,
    pub genre: String,
    pub composer: String,
    pub comment: String,
    pub lyrics: String,
    pub custom_fields: Vec<ZTagCustomField>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZTagFileRecord {
    pub path: String,
    pub file_name: String,
    pub extension: String,
    pub format_label: String,
    pub writable: bool,
    pub read_only_fs: bool,
    pub format_note: String,
    pub tag_types: Vec<String>,
    pub id3v2_version: Option<u8>,
    pub duration_secs: f64,
    pub sample_rate: Option<u32>,
    pub channels: Option<u8>,
    pub bitrate_kbps: Option<u32>,
    pub overall_bitrate_kbps: Option<u32>,
    pub fields: ZTagFields,
    pub cover: Option<ZTagCoverData>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZTagCoverAction {
    /// "keep" | "set" | "remove"
    pub action: String,
    pub mime: Option<String>,
    pub base64: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZTagWriteRequestItem {
    pub path: String,
    pub fields: ZTagFields,
    pub cover_action: ZTagCoverAction,
    pub new_file_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZTagWriteItemResult {
    pub path: String,
    pub final_path: String,
    pub ok: bool,
    pub error: Option<String>,
    pub verified: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZTagWriteBatchResult {
    pub backup_id: Option<String>,
    pub cancelled: bool,
    pub rolled_back_count: usize,
    pub results: Vec<ZTagWriteItemResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZTagBackupSummary {
    pub backup_id: String,
    pub created_at_epoch_ms: u64,
    pub file_count: usize,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZTagPendingRecovery {
    pub interrupted_batches: Vec<ZTagBackupSummary>,
    pub orphan_temp_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupEntry {
    original_path: String,
    current_path: String,
    /// "pending" | "modified" | "unchanged" | "failed" | "rolled_back"
    #[serde(default = "default_entry_status")]
    status: String,
    #[serde(default)]
    id3v2_version: Option<u8>,
    fields: ZTagFields,
    cover_mime: Option<String>,
    cover_file: Option<String>,
}

fn default_entry_status() -> String {
    "modified".into()
}

fn default_manifest_status() -> String {
    "completed".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupManifest {
    backup_id: String,
    created_at_epoch_ms: u64,
    /// "in_progress" | "completed" | "completed_with_errors" | "cancelled_rolled_back" | "cancelled_partial" | "dismissed"
    #[serde(default = "default_manifest_status")]
    status: String,
    entries: Vec<BackupEntry>,
}

// --- Base64 pur Rust (zéro dépendance externe) ---

const B64_ENC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn encode_base64(input: &[u8]) -> String {
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(B64_ENC[((n >> 18) & 63) as usize] as char);
        out.push(B64_ENC[((n >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(B64_ENC[((n >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(B64_ENC[(n & 63) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

pub fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let clean: Vec<u8> = input.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    if clean.len() % 4 != 0 {
        return Err("Base64 invalide (longueur non multiple de 4)".into());
    }
    let val = |c: u8| -> Result<u32, String> {
        match c {
            b'A'..=b'Z' => Ok((c - b'A') as u32),
            b'a'..=b'z' => Ok((c - b'a' + 26) as u32),
            b'0'..=b'9' => Ok((c - b'0' + 52) as u32),
            b'+' => Ok(62),
            b'/' => Ok(63),
            _ => Err("Caractère Base64 invalide".into()),
        }
    };
    let mut out = Vec::with_capacity((clean.len() / 4) * 3);
    for chunk in clean.chunks(4) {
        let a = val(chunk[0])?;
        let b = val(chunk[1])?;
        let c = if chunk[2] == b'=' { 0 } else { val(chunk[2])? };
        let d = if chunk[3] == b'=' { 0 } else { val(chunk[3])? };
        let n = (a << 18) | (b << 12) | (c << 6) | d;
        out.push(((n >> 16) & 0xff) as u8);
        if chunk[2] != b'=' {
            out.push(((n >> 8) & 0xff) as u8);
        }
        if chunk[3] != b'=' {
            out.push((n & 0xff) as u8);
        }
    }
    Ok(out)
}

/// Détecte les dimensions (largeur, hauteur) d'une image PNG ou JPEG depuis son en-tête binaire.
pub fn probe_image_dimensions(bytes: &[u8]) -> (Option<u32>, Option<u32>) {
    if bytes.len() >= 24 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" {
        let w = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
        let h = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
        return (Some(w), Some(h));
    }
    if bytes.len() >= 4 && bytes[0] == 0xff && bytes[1] == 0xd8 {
        let mut i = 2;
        while i + 9 < bytes.len() {
            if bytes[i] != 0xff {
                i += 1;
                continue;
            }
            let marker = bytes[i + 1];
            i += 2;
            if marker == 0xd8 || marker == 0xd9 || marker == 0x01 || (0xd0..=0xd7).contains(&marker) {
                continue;
            }
            if i + 2 > bytes.len() {
                break;
            }
            let seg_len = u16::from_be_bytes([bytes[i], bytes[i + 1]]) as usize;
            if seg_len < 2 || i + seg_len > bytes.len() {
                break;
            }
            if matches!(marker, 0xc0 | 0xc1 | 0xc2 | 0xc3) && seg_len >= 7 {
                let h = u16::from_be_bytes([bytes[i + 3], bytes[i + 4]]) as u32;
                let w = u16::from_be_bytes([bytes[i + 5], bytes[i + 6]]) as u32;
                return (Some(w), Some(h));
            }
            i += seg_len;
        }
    }
    (None, None)
}

/// Détecte la version majeure ID3v2 (2, 3 ou 4) présente dans un fichier MP3, WAV ou AIFF.
pub fn detect_id3v2_major_version(path: &Path) -> Option<u8> {
    let bytes = fs::read(path).ok()?;
    if bytes.len() >= 4 && &bytes[0..3] == b"ID3" && matches!(bytes[3], 2 | 3 | 4) {
        return Some(bytes[3]);
    }
    // WAV : chunk RIFF "id3 " ou "ID3 "
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WAVE" {
        let mut pos = 12usize;
        while pos + 8 <= bytes.len() {
            let id = &bytes[pos..pos + 4];
            let len = u32::from_le_bytes([bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]]) as usize;
            if (id == b"id3 " || id == b"ID3 ") && pos + 12 <= bytes.len() {
                let p = &bytes[pos + 8..];
                if p.len() >= 4 && &p[0..3] == b"ID3" && matches!(p[3], 2 | 3 | 4) {
                    return Some(p[3]);
                }
            }
            let step = 8usize.saturating_add(len).saturating_add(len % 2);
            if step == 0 || pos + step > bytes.len() {
                break;
            }
            pos += step;
        }
    }
    // AIFF : chunk FORM "ID3 "
    if bytes.len() >= 12 && &bytes[0..4] == b"FORM" && (&bytes[8..12] == b"AIFF" || &bytes[8..12] == b"AIFC") {
        let mut pos = 12usize;
        while pos + 8 <= bytes.len() {
            let id = &bytes[pos..pos + 4];
            let len = u32::from_be_bytes([bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]]) as usize;
            if id == b"ID3 " && pos + 12 <= bytes.len() {
                let p = &bytes[pos + 8..];
                if p.len() >= 4 && &p[0..3] == b"ID3" && matches!(p[3], 2 | 3 | 4) {
                    return Some(p[3]);
                }
            }
            let step = 8usize.saturating_add(len).saturating_add(len % 2);
            if step == 0 || pos + step > bytes.len() {
                break;
            }
            pos += step;
        }
    }
    None
}

/// Vérifie si un nom de fichier est interdit sous Windows (caractères interdits ou noms réservés CON, PRN, AUX, NUL, COM1..9, LPT1..9).
pub fn validate_windows_file_name(name: &str) -> Result<(), String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Nom de fichier vide.".into());
    }
    if trimmed == "." || trimmed == ".." {
        return Err("Nom de fichier invalide.".into());
    }
    if trimmed.ends_with('.') || trimmed.ends_with(' ') {
        return Err("Un nom de fichier Windows ne peut pas se terminer par un point ou un espace.".into());
    }
    if trimmed
        .chars()
        .any(|c| matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || (c as u32) < 32)
    {
        return Err(format!("Le nom « {trimmed} » contient des caractères interdits sous Windows."));
    }
    let stem = trimmed.split('.').next().unwrap_or(trimmed).trim().to_ascii_uppercase();
    if WINDOWS_RESERVED_STEMS.contains(&stem.as_str()) {
        return Err(format!("« {trimmed} » est un nom réservé par Windows."));
    }
    Ok(())
}

fn is_case_only_rename(src: &Path, dst: &Path) -> bool {
    if src.parent() != dst.parent() {
        return false;
    }
    let Some(s_name) = src.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    let Some(d_name) = dst.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    s_name != d_name && s_name.eq_ignore_ascii_case(d_name)
}

fn dir_contains_name_case_insensitive(dir: &Path, target_name: &str, ignore_exact: Option<&str>) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(s) = name.to_str() else { continue };
        if let Some(ign) = ignore_exact {
            if s == ign {
                continue;
            }
        }
        if s.eq_ignore_ascii_case(target_name) {
            return true;
        }
    }
    false
}

fn format_info_for_ext(ext: &str) -> (&'static str, bool, &'static str) {
    match ext {
        "mp3" => ("MP3", true, "ID3v2.3/v2.4 complet (pochettes, paroles, champs perso)."),
        "flac" => ("FLAC", true, "Vorbis Comments + PICTURE natifs (un éventuel ID3v2 résiduel reste en lecture seule)."),
        "wav" => ("WAV", true, "Champs de base synchronisés en RIFF INFO + jeu complet/pochettes en chunk ID3v2."),
        "aiff" | "aif" => ("AIFF", true, "Pochettes, paroles et champs étendus écrits en chunk ID3v2."),
        "m4a" | "mp4" => ("M4A / MP4", true, "Atomes iTunes ilst + covr (JPEG/PNG uniquement ; hors fichiers DRM)."),
        "ogg" => ("OGG Vorbis", true, "Vorbis Comments + METADATA_BLOCK_PICTURE (base64 Xiph)."),
        "opus" => ("OPUS", true, "Vorbis Comments + METADATA_BLOCK_PICTURE (décodeur PCM Symphonia non activé)."),
        "ape" => ("APE", true, "APEv2 natif (décodeur PCM Symphonia non activé ; ID3v2 résiduel en lecture seule)."),
        "wma" => ("WMA (ASF)", false, "Non pris en charge en écriture par lofty (lecture limitée uniquement)."),
        _ => ("Audio", false, "Format non pris en charge."),
    }
}

fn tag_type_label(tt: TagType) -> String {
    match tt {
        TagType::Id3v2 => "ID3v2".into(),
        TagType::Id3v1 => "ID3v1".into(),
        TagType::VorbisComments => "Vorbis".into(),
        TagType::Mp4Ilst => "MP4 ilst".into(),
        TagType::RiffInfo => "RIFF INFO".into(),
        TagType::AiffText => "AIFF Text".into(),
        TagType::Ape => "APEv2".into(),
        other => format!("{other:?}"),
    }
}

const EXTRA_CUSTOM_KEYS: &[(ItemKey, &str)] = &[
    (ItemKey::Label, "LABEL"),
    (ItemKey::Publisher, "PUBLISHER"),
    (ItemKey::Mood, "MOOD"),
    (ItemKey::InitialKey, "INITIALKEY"),
    (ItemKey::Isrc, "ISRC"),
    (ItemKey::CatalogNumber, "CATALOGNUMBER"),
    (ItemKey::CopyrightMessage, "COPYRIGHT"),
    (ItemKey::Conductor, "CONDUCTOR"),
    (ItemKey::Remixer, "REMIXER"),
    (ItemKey::Language, "LANGUAGE"),
    (ItemKey::Work, "WORK"),
    (ItemKey::TrackSubtitle, "SUBTITLE"),
];

fn push_unique_custom_field(out: &mut Vec<ZTagCustomField>, key: &str, value: &str) {
    let k = key.trim();
    let v = value.trim();
    if k.is_empty() || v.is_empty() {
        return;
    }
    if !out.iter().any(|c| c.key.eq_ignore_ascii_case(k) && c.value == v) {
        out.push(ZTagCustomField {
            key: k.to_string(),
            value: v.to_string(),
        });
    }
}

fn extract_custom_fields_from_tag(tag: &Tag) -> Vec<ZTagCustomField> {
    let mut custom_fields = Vec::new();

    match tag.tag_type() {
        TagType::Id3v2 => {
            let (rem, _) = Id3v2Tag::from(tag.clone()).split_tag();
            for frame in rem.iter() {
                if let Frame::UserText(ExtendedTextFrame {
                    description,
                    content,
                    ..
                }) = frame
                {
                    push_unique_custom_field(&mut custom_fields, description.as_ref(), content.as_ref());
                }
            }
        }
        TagType::VorbisComments => {
            let (rem, _) = VorbisComments::from(tag.clone()).split_tag();
            for (k, v) in rem.items() {
                push_unique_custom_field(&mut custom_fields, k, v);
            }
        }
        TagType::Mp4Ilst => {
            let (rem, _) = Ilst::from(tag.clone()).split_tag();
            for atom in &*rem {
                if let AtomIdent::Freeform { mean, name } = atom.ident() {
                    if mean.eq_ignore_ascii_case("com.apple.iTunes") {
                        for d in atom.data() {
                            match d {
                                AtomData::UTF8(s) | AtomData::UTF16(s) => {
                                    push_unique_custom_field(&mut custom_fields, name.as_ref(), s);
                                }
                                _ => {}
                            }
                        }
                    }
                }
            }
        }
        TagType::Ape => {
            let (rem, _) = ApeTag::from(tag.clone()).split_tag();
            for item in &*rem {
                if let ItemValue::Text(s) = item.value() {
                    push_unique_custom_field(&mut custom_fields, item.key(), s);
                }
            }
        }
        _ => {}
    }

    for &(item_key, label) in EXTRA_CUSTOM_KEYS {
        if let Some(val) = tag.get_string(item_key) {
            if !custom_fields.iter().any(|c| c.key.eq_ignore_ascii_case(label)) {
                push_unique_custom_field(&mut custom_fields, label, val);
            }
        }
    }

    custom_fields
}

fn merge_generic_into_rebuilt(mut rebuilt: Tag, generic: Tag) -> Tag {
    let custom_keys: HashSet<ItemKey> = rebuilt.items().map(|it| it.key()).collect();
    for item in generic.items() {
        if !custom_keys.contains(&item.key()) {
            rebuilt.push_unchecked(item.clone());
        }
    }
    for pic in generic.pictures() {
        rebuilt.push_picture(pic.clone());
    }
    rebuilt
}

fn apply_custom_fields_to_tag(tag: &mut Tag, custom_fields: &[ZTagCustomField]) {
    let tag_type = tag.tag_type();

    // Nettoie uniquement les clés étendues gérées par `custom_fields`, en préservant
    // intactes toutes les autres clés techniques/standard (EncoderSoftware, ReplayGain, MusicBrainz...).
    for &(item_key, _) in EXTRA_CUSTOM_KEYS {
        tag.remove_key(item_key);
    }

    let valid_customs: Vec<(&str, &str)> = custom_fields
        .iter()
        .filter_map(|cf| {
            let k = cf.key.trim();
            let v = cf.value.trim();
            if !k.is_empty() && !v.is_empty() {
                Some((k, v))
            } else {
                None
            }
        })
        .collect();

    let current = std::mem::replace(tag, Tag::new(tag_type));
    *tag = match tag_type {
        TagType::Id3v2 => {
            let (rem, generic) = Id3v2Tag::from(current).split_tag();
            let mut rem_tag: Id3v2Tag = rem.into();
            // Supprime uniquement les anciennes trames TXXX non mappées,
            // en préservant intactes PRIV, UFID, GEOB, CHAP, WXXX, POPM, TIPL, etc.
            rem_tag.retain(|f| !matches!(f, Frame::UserText(_)));
            for (k, v) in valid_customs {
                let _ = rem_tag.insert_user_text(k.to_string(), v.to_string());
            }
            merge_generic_into_rebuilt(Tag::from(rem_tag), generic)
        }
        TagType::VorbisComments => {
            let (rem, generic) = VorbisComments::from(current).split_tag();
            let mut rem_tag: VorbisComments = rem.into();
            let _ = rem_tag.take_items();
            for (k, v) in valid_customs {
                rem_tag.push(k.to_string(), v.to_string());
            }
            merge_generic_into_rebuilt(Tag::from(rem_tag), generic)
        }
        TagType::Mp4Ilst => {
            let (rem, generic) = Ilst::from(current).split_tag();
            let mut rem_tag: Ilst = rem.into();
            // Supprime uniquement les anciens atomes freeform texte com.apple.iTunes,
            // en préservant intacts tous les autres atomes (binaires ou autres namespaces).
            rem_tag.retain(|atom| {
                let is_itunes_freeform = matches!(
                    atom.ident(),
                    AtomIdent::Freeform { mean, .. } if mean.eq_ignore_ascii_case("com.apple.iTunes")
                );
                let is_text_only = atom
                    .data()
                    .all(|d| matches!(d, AtomData::UTF8(_) | AtomData::UTF16(_)));
                !(is_itunes_freeform && is_text_only)
            });
            for (k, v) in valid_customs {
                rem_tag.insert(Atom::new(
                    AtomIdent::Freeform {
                        mean: Cow::Borrowed("com.apple.iTunes"),
                        name: Cow::Owned(k.to_string()),
                    },
                    AtomData::UTF8(v.to_string()),
                ));
            }
            merge_generic_into_rebuilt(Tag::from(rem_tag), generic)
        }
        TagType::Ape => {
            let (rem, generic) = ApeTag::from(current).split_tag();
            let mut rem_tag: ApeTag = rem.into();
            // Supprime uniquement les anciens items texte non mappés,
            // en préservant intacts les items binaires/locators inconnus.
            let text_keys: Vec<String> = (&rem_tag)
                .into_iter()
                .filter_map(|it| match it.value() {
                    ItemValue::Text(_) => Some(it.key().to_string()),
                    _ => None,
                })
                .collect();
            for k in text_keys {
                rem_tag.remove(&k);
            }
            for (k, v) in valid_customs {
                if let Ok(item) = ApeItem::new(k.to_string(), ItemValue::Text(v.to_string())) {
                    rem_tag.insert(item);
                }
            }
            merge_generic_into_rebuilt(Tag::from(rem_tag), generic)
        }
        _ => current,
    };
}

fn extract_fields_from_tag(tag: &Tag) -> ZTagFields {
    let custom_fields = extract_custom_fields_from_tag(tag);
    ZTagFields {
        title: tag.title().map(|s| s.to_string()).unwrap_or_default(),
        artist: tag.artist().map(|s| s.to_string()).unwrap_or_default(),
        album: tag.album().map(|s| s.to_string()).unwrap_or_default(),
        album_artist: tag.get_string(ItemKey::AlbumArtist).unwrap_or("").to_string(),
        track_number: tag.track(),
        track_total: tag.track_total(),
        disc_number: tag.disk(),
        disc_total: tag.disk_total(),
        year: tag.date().map(|d| u32::from(d.year)),
        genre: tag.genre().map(|s| s.to_string()).unwrap_or_default(),
        composer: tag.get_string(ItemKey::Composer).unwrap_or("").to_string(),
        comment: tag.comment().map(|s| s.to_string()).unwrap_or_default(),
        lyrics: tag
            .get_string(ItemKey::UnsyncLyrics)
            .or_else(|| tag.get_string(ItemKey::Lyrics))
            .unwrap_or("")
            .to_string(),
        custom_fields,
    }
}

fn apply_fields_to_tag(tag: &mut Tag, fields: &ZTagFields, basic_only: bool) {
    let set_or_remove = |t: &mut Tag, key: ItemKey, val: &str| {
        let trimmed = val.trim();
        if trimmed.is_empty() {
            t.remove_key(key);
        } else {
            t.insert_text(key, trimmed.to_string());
        }
    };

    set_or_remove(tag, ItemKey::TrackTitle, &fields.title);
    set_or_remove(tag, ItemKey::TrackArtist, &fields.artist);
    set_or_remove(tag, ItemKey::AlbumTitle, &fields.album);
    set_or_remove(tag, ItemKey::Genre, &fields.genre);
    set_or_remove(tag, ItemKey::Comment, &fields.comment);

    if let Some(y) = fields.year {
        if let Ok(year_u16) = u16::try_from(y) {
            // Préserve une date complète existante (mois/jour/heure) si l'année n'a pas changé.
            let preserved = tag.date().filter(|d| d.year == year_u16);
            tag.set_date(preserved.unwrap_or(Timestamp {
                year: year_u16,
                ..Default::default()
            }));
        }
    } else {
        tag.remove_date();
    }
    if let Some(tr) = fields.track_number {
        tag.set_track(tr);
    } else {
        tag.remove_track();
    }

    if basic_only {
        return;
    }

    set_or_remove(tag, ItemKey::AlbumArtist, &fields.album_artist);
    set_or_remove(tag, ItemKey::Composer, &fields.composer);

    let lyrics_trimmed = fields.lyrics.trim();
    tag.remove_key(ItemKey::Lyrics);
    tag.remove_key(ItemKey::UnsyncLyrics);
    if !lyrics_trimmed.is_empty() {
        let lyrics_key = match tag.tag_type() {
            TagType::Id3v2 => ItemKey::UnsyncLyrics,
            _ => ItemKey::Lyrics,
        };
        tag.insert_text(lyrics_key, lyrics_trimmed.to_string());
    }

    if let Some(tt) = fields.track_total {
        tag.set_track_total(tt);
    } else {
        tag.remove_track_total();
    }
    if let Some(dn) = fields.disc_number {
        tag.set_disk(dn);
    } else {
        tag.remove_disk();
    }
    if let Some(dt) = fields.disc_total {
        tag.set_disk_total(dt);
    } else {
        tag.remove_disk_total();
    }

    apply_custom_fields_to_tag(tag, &fields.custom_fields);
}

fn apply_cover_action_to_tag(tag: &mut Tag, action: &ZTagCoverAction) -> Result<(), String> {
    let tag_type = tag.tag_type();
    match action.action.as_str() {
        "keep" => Ok(()),
        "remove" => {
            tag.remove_picture_type(PictureType::CoverFront);
            while !tag.pictures().is_empty() {
                tag.remove_picture(0);
            }
            if tag_type == TagType::Ape {
                let current = std::mem::replace(tag, Tag::new(TagType::Ape));
                let (rem, generic) = ApeTag::from(current).split_tag();
                let mut rem_tag: ApeTag = rem.into();
                let cover_keys: Vec<String> = (&rem_tag)
                    .into_iter()
                    .filter(|it| it.key().to_ascii_lowercase().starts_with("cover art"))
                    .map(|it| it.key().to_string())
                    .collect();
                for k in cover_keys {
                    rem_tag.remove(&k);
                }
                *tag = merge_generic_into_rebuilt(Tag::from(rem_tag), generic);
            }
            Ok(())
        }
        "set" => {
            let b64 = action.base64.as_deref().ok_or("Données pochette manquantes.")?;
            let bytes = decode_base64(b64)?;
            if bytes.is_empty() || bytes.len() > 12 * 1024 * 1024 {
                return Err("Taille de pochette invalide (max 12 Mo).".into());
            }
            let mime = match action.mime.as_deref().unwrap_or("image/jpeg") {
                "image/png" => MimeType::Png,
                "image/jpeg" | "image/jpg" => MimeType::Jpeg,
                other => return Err(format!("Format d'image non pris en charge ({other}). Utilisez JPEG ou PNG.")),
            };
            let pic = Picture::unchecked(bytes)
                .pic_type(PictureType::CoverFront)
                .mime_type(mime)
                .description("")
                .build();
            if tag_type == TagType::Mp4Ilst {
                // Les atomes MP4 `covr` ne portent pas de PictureType (relus en PictureType::Other) :
                // on remplace les pochettes existantes pour éviter de conserver l'ancienne image en tête.
                while !tag.pictures().is_empty() {
                    tag.remove_picture(0);
                }
            } else {
                tag.remove_picture_type(PictureType::CoverFront);
            }
            if tag_type == TagType::Ape {
                // Contournement ciblé lofty 0.26.0 : ApeTag::as_tag_ref() ne sérialise pas
                // `tag.pictures`, uniquement `tag.items` et `companion_tag`. On stocke donc
                // explicitement la pochette en item binaire APEv2 "Cover Art (Front)".
                let current = std::mem::replace(tag, Tag::new(TagType::Ape));
                let (rem, generic) = ApeTag::from(current).split_tag();
                let mut rem_tag: ApeTag = rem.into();
                rem_tag.remove("Cover Art (Front)");
                if let Ok(cover_item) = ApeItem::new(
                    "Cover Art (Front)".to_string(),
                    ItemValue::Binary(pic.as_ape_bytes()),
                ) {
                    rem_tag.insert(cover_item);
                }
                *tag = merge_generic_into_rebuilt(Tag::from(rem_tag), generic);
            } else {
                tag.push_picture(pic);
            }
            Ok(())
        }
        other => Err(format!("Action pochette inconnue : {other}")),
    }
}

pub fn read_tag_record(path: &Path) -> ZTagFileRecord {
    let path_str = path.to_string_lossy().to_string();
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path_str.clone());
    let extension = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let (format_label, format_writable, format_note) = format_info_for_ext(&extension);
    let read_only_fs = fs::metadata(path)
        .map(|m| m.permissions().readonly())
        .unwrap_or(false);
    let id3v2_version = detect_id3v2_major_version(path);

    if extension == "wma" {
        return ZTagFileRecord {
            path: path_str,
            file_name,
            extension,
            format_label: format_label.into(),
            writable: false,
            read_only_fs,
            format_note: format_note.into(),
            tag_types: vec![],
            id3v2_version: None,
            duration_secs: 0.0,
            sample_rate: None,
            channels: None,
            bitrate_kbps: None,
            overall_bitrate_kbps: None,
            fields: ZTagFields::default(),
            cover: None,
            error: Some("Format WMA non éditable dans Z-Tag V2.0.".into()),
        };
    }

    let tagged = match Probe::open(path).and_then(|p| p.read()) {
        Ok(f) => f,
        Err(err) => {
            return ZTagFileRecord {
                path: path_str,
                file_name,
                extension,
                format_label: format_label.into(),
                writable: false,
                read_only_fs,
                format_note: format_note.into(),
                tag_types: vec![],
                id3v2_version,
                duration_secs: 0.0,
                sample_rate: None,
                channels: None,
                bitrate_kbps: None,
                overall_bitrate_kbps: None,
                fields: ZTagFields::default(),
                cover: None,
                error: Some(format!("Impossible de lire les métadonnées : {err}")),
            };
        }
    };

    let props = tagged.properties();
    let tag_types: Vec<String> = tagged.tags().iter().map(|t| tag_type_label(t.tag_type())).collect();

    let primary = tagged.primary_tag().or_else(|| tagged.first_tag());
    let mut fields = primary.map(extract_fields_from_tag).unwrap_or_default();

    if extension == "wav" {
        if let Some(riff) = tagged.tag(TagType::RiffInfo) {
            let rf = extract_fields_from_tag(riff);
            if fields.title.is_empty() { fields.title = rf.title; }
            if fields.artist.is_empty() { fields.artist = rf.artist; }
            if fields.album.is_empty() { fields.album = rf.album; }
            if fields.genre.is_empty() { fields.genre = rf.genre; }
            if fields.comment.is_empty() { fields.comment = rf.comment; }
            if fields.year.is_none() { fields.year = rf.year; }
            if fields.track_number.is_none() { fields.track_number = rf.track_number; }
        }
    }

    let cover = primary
        .and_then(|t| {
            if let Some(pic) = t
                .pictures()
                .iter()
                .find(|p| p.pic_type() == PictureType::CoverFront)
                .or_else(|| t.pictures().first())
            {
                return Some(pic.clone());
            }
            if t.tag_type() == TagType::Ape {
                let ape = ApeTag::from(t.clone());
                let mut fallback: Option<Picture> = None;
                for item in &ape {
                    if let ItemValue::Binary(raw) = item.value() {
                        if item.key().to_ascii_lowercase().starts_with("cover art") {
                            if let Ok(pic) = Picture::from_ape_bytes(item.key(), raw) {
                                if pic.pic_type() == PictureType::CoverFront {
                                    return Some(pic);
                                }
                                if fallback.is_none() {
                                    fallback = Some(pic);
                                }
                            }
                        }
                    }
                }
                return fallback;
            }
            None
        })
        .map(|pic| {
            let data = pic.data();
            let (width, height) = probe_image_dimensions(data);
            ZTagCoverData {
                mime: pic.mime_type().map(|m| m.as_str().to_string()).unwrap_or_else(|| "image/jpeg".into()),
                base64: encode_base64(data),
                size_bytes: data.len(),
                width,
                height,
            }
        });

    ZTagFileRecord {
        path: path_str,
        file_name,
        extension,
        format_label: format_label.into(),
        writable: format_writable && !read_only_fs,
        read_only_fs,
        format_note: format_note.into(),
        tag_types,
        id3v2_version,
        duration_secs: props.duration().as_secs_f64(),
        sample_rate: props.sample_rate(),
        channels: props.channels(),
        bitrate_kbps: props.audio_bitrate(),
        overall_bitrate_kbps: props.overall_bitrate(),
        fields,
        cover,
        error: None,
    }
}

fn replace_in_place_secure(target: &Path, tmp_path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        let parent = target.parent().ok_or("Dossier parent introuvable.")?;
        let bak_path = parent.join(format!(".{}.atz-bak", Uuid::new_v4()));
        win_atomic::replace_file_atomic(target, tmp_path, Some(&bak_path)).map_err(|e| {
            let _ = fs::remove_file(tmp_path);
            let _ = fs::remove_file(&bak_path);
            if e.raw_os_error() == Some(32) || e.raw_os_error() == Some(33) {
                format!("Fichier verrouillé par une autre application ({e}).")
            } else {
                format!("Échec du remplacement atomique Windows ({e}).")
            }
        })?;
        // ReplaceFileW a réussi de façon atomique ; on nettoie le .atz-bak désormais redondant.
        let _ = fs::remove_file(&bak_path);
        Ok(())
    }
    #[cfg(not(windows))]
    {
        fs::rename(tmp_path, target).map_err(|e| {
            let _ = fs::remove_file(tmp_path);
            format!("Échec du remplacement atomique ({e}).")
        })
    }
}

fn write_manifest_atomic(manifest_path: &Path, manifest: &BackupManifest) -> Result<(), String> {
    let json = serde_json::to_string_pretty(manifest).map_err(|e| e.to_string())?;
    let parent = manifest_path.parent().ok_or("Dossier de sauvegarde introuvable.")?;
    let tmp = parent.join(format!(".manifest.{}.atz-tmp.json", Uuid::new_v4()));
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    if manifest_path.exists() {
        replace_in_place_secure(manifest_path, &tmp)
    } else {
        fs::rename(&tmp, manifest_path).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            e.to_string()
        })
    }
}

pub fn write_single_file_atomic(
    path: &Path,
    fields: &ZTagFields,
    cover_action: &ZTagCoverAction,
    new_file_name: Option<&str>,
    id3v2_use_v23: bool,
) -> Result<PathBuf, String> {
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let (_, format_writable, _) = format_info_for_ext(&ext);
    if !format_writable {
        return Err(format!("Écriture non prise en charge pour le format .{ext}"));
    }

    let meta = fs::metadata(path).map_err(|e| format!("Fichier introuvable ou inaccessible ({e})"))?;
    if meta.permissions().readonly() {
        return Err("Fichier en lecture seule : écriture refusée.".into());
    }

    let parent = path.parent().ok_or("Dossier parent introuvable.")?;
    let current_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");

    // Validation du renommage AVANT toute écriture disque
    let mut final_path = path.to_path_buf();
    let mut case_only_rename = false;
    if let Some(raw_new) = new_file_name {
        let clean = raw_new.trim();
        if !clean.is_empty() && clean != current_name {
            validate_windows_file_name(clean)?;
            let candidate = parent.join(clean);
            if is_case_only_rename(path, &candidate) {
                case_only_rename = true;
                final_path = candidate;
            } else {
                if candidate.exists() || dir_contains_name_case_insensitive(parent, clean, Some(current_name)) {
                    return Err(format!("Impossible de renommer : « {clean} » existe déjà."));
                }
                final_path = candidate;
            }
        }
    }

    let tmp_name = format!(
        ".{}.{}.atz-tmp.{}",
        path.file_stem().and_then(|n| n.to_str()).unwrap_or("audio"),
        Uuid::new_v4(),
        ext
    );
    let tmp_path = parent.join(tmp_name);

    // 1. Copie vers fichier temporaire voisin (l'original reste intact en cas d'erreur)
    fs::copy(path, &tmp_path).map_err(|e| format!("Impossible de créer le fichier temporaire ({e})"))?;

    let write_res: Result<(), String> = (|| {
        let mut tagged = Probe::open(&tmp_path)
            .map_err(|e| format!("Fichier audio corrompu ou illisible : {e}"))?
            .guess_file_type()
            .map_err(|e| format!("Format audio non reconnu : {e}"))?
            .read()
            .map_err(|e| format!("Fichier audio corrompu ou illisible : {e}"))?;

        let primary_type = tagged.primary_tag_type();
        if tagged.tag(primary_type).is_none() {
            tagged.insert_tag(Tag::new(primary_type));
        }
        if let Some(tag) = tagged.tag_mut(primary_type) {
            apply_fields_to_tag(tag, fields, false);
            apply_cover_action_to_tag(tag, cover_action)?;
        }

        if ext == "wav" && primary_type != TagType::RiffInfo {
            if tagged.tag(TagType::RiffInfo).is_none() {
                tagged.insert_tag(Tag::new(TagType::RiffInfo));
            }
            if let Some(riff) = tagged.tag_mut(TagType::RiffInfo) {
                apply_fields_to_tag(riff, fields, true);
            }
        }

        let opts = if id3v2_use_v23 {
            WriteOptions::new().use_id3v23(true)
        } else {
            WriteOptions::new()
        };

        tagged
            .save_to_path(&tmp_path, opts)
            .map_err(|e| format!("Échec d'écriture des métadonnées : {e}"))?;

        // 2. Relecture de vérification immédiate sur le fichier temporaire
        let _verified = Probe::open(&tmp_path)
            .map_err(|e| format!("Échec de vérification après écriture : {e}"))?
            .guess_file_type()
            .map_err(|e| format!("Échec de vérification après écriture : {e}"))?
            .read()
            .map_err(|e| format!("Échec de vérification après écriture : {e}"))?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    // 3. Remplacement atomique / renommage sécurisé
    if final_path == path {
        replace_in_place_secure(path, &tmp_path)?;
    } else if case_only_rename {
        // Remplace d'abord le contenu de manière atomique, puis change la casse du nom
        replace_in_place_secure(path, &tmp_path)?;
        fs::rename(path, &final_path)
            .map_err(|e| format!("Métadonnées enregistrées mais échec du changement de casse ({e})."))?;
    } else {
        // Déplace le temporaire vers le nouveau nom SANS écraser un fichier existant
        #[cfg(windows)]
        {
            win_atomic::move_file_no_overwrite(&tmp_path, &final_path).map_err(|e| {
                let _ = fs::remove_file(&tmp_path);
                format!("Échec du renommage (collision ou permission) : {e}")
            })?;
        }
        #[cfg(not(windows))]
        {
            if final_path.exists() {
                let _ = fs::remove_file(&tmp_path);
                return Err("Impossible de renommer : le fichier cible existe déjà.".into());
            }
            fs::rename(&tmp_path, &final_path).map_err(|e| {
                let _ = fs::remove_file(&tmp_path);
                format!("Échec du renommage ({e}).")
            })?;
        }

        // Suppression vérifiée de l'ancien chemin : si verrouillé, on annule la copie renommée (zéro doublon)
        if let Err(e) = fs::remove_file(path) {
            let _ = fs::remove_file(&final_path);
            return Err(format!(
                "Impossible de supprimer l'ancien fichier après renommage (fichier verrouillé ?) : {e}"
            ));
        }
    }

    Ok(final_path)
}

fn backup_root_dir() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .or_else(|| std::env::var_os("XDG_DATA_HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let dir = base.join("Audio ToolZ").join("user-data").join("ztag-backups");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn collect_audio_files(dir: &Path, recursive: bool, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            if recursive {
                collect_audio_files(&p, true, out);
            }
        } else if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
            if SUPPORTED_EXTS.contains(&ext.to_lowercase().as_str()) {
                out.push(p);
            }
        }
    }
}

/// Vérifie qu'aucun couple de fichiers d'un lot ne cible le même chemin final (insensible à la casse).
pub fn validate_batch_target_collisions(items: &[ZTagWriteRequestItem]) -> Result<(), String> {
    let mut seen_targets: HashSet<String> = HashSet::new();
    for item in items {
        let src = PathBuf::from(&item.path);
        let parent = src.parent().unwrap_or_else(|| Path::new(""));
        let target_path = if let Some(ref raw_new) = item.new_file_name {
            let clean = raw_new.trim();
            if !clean.is_empty() {
                validate_windows_file_name(clean)?;
                parent.join(clean)
            } else {
                src.clone()
            }
        } else {
            src.clone()
        };
        let key = target_path.to_string_lossy().to_lowercase();
        if !seen_targets.insert(key) {
            return Err(format!(
                "Collision de renommage détectée dans le lot : plusieurs fichiers ciblent « {} ».",
                target_path.file_name().and_then(|n| n.to_str()).unwrap_or(&item.path)
            ));
        }
    }
    Ok(())
}

fn restore_single_backup_entry(entry: &BackupEntry, bdir: &Path) -> Result<PathBuf, String> {
    let cur = PathBuf::from(&entry.current_path);
    let orig = PathBuf::from(&entry.original_path);
    let restore_name = if cur != orig {
        orig.file_name().and_then(|n| n.to_str()).map(|s| s.to_string())
    } else {
        None
    };
    let cover_action = if let (Some(cf), Some(cm)) = (&entry.cover_file, &entry.cover_mime) {
        match fs::read(bdir.join(cf)) {
            Ok(bytes) => ZTagCoverAction {
                action: "set".into(),
                mime: Some(cm.clone()),
                base64: Some(encode_base64(&bytes)),
            },
            Err(_) => ZTagCoverAction {
                action: "keep".into(),
                mime: None,
                base64: None,
            },
        }
    } else {
        ZTagCoverAction {
            action: "remove".into(),
            mime: None,
            base64: None,
        }
    };
    // Restaure la version ID3v2 d'origine (ID3v2.4 si Some(4), sinon ID3v2.3 par défaut)
    let use_v23 = entry.id3v2_version != Some(4);
    write_single_file_atomic(&cur, &entry.fields, &cover_action, restore_name.as_deref(), use_v23)
}

pub fn write_batch_internal(
    items: Vec<ZTagWriteRequestItem>,
    create_backup: bool,
    id3v2_use_v23: bool,
    backup_base: &Path,
) -> Result<ZTagWriteBatchResult, String> {
    BATCH_CANCEL.store(false, Ordering::SeqCst);
    write_batch_with_cancel(items, create_backup, id3v2_use_v23, backup_base, &BATCH_CANCEL)
}

pub fn write_batch_with_cancel(
    items: Vec<ZTagWriteRequestItem>,
    create_backup: bool,
    id3v2_use_v23: bool,
    backup_base: &Path,
    cancel_flag: &AtomicBool,
) -> Result<ZTagWriteBatchResult, String> {
    // 0. Contrôle préalable des collisions intra-lot avant de toucher le disque
    validate_batch_target_collisions(&items)?;

    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    // 1. Création préalable de la sauvegarde complète + journal `in_progress` AVANT toute écriture
    let backup_id = if create_backup && !items.is_empty() {
        Some(Uuid::new_v4().to_string())
    } else {
        None
    };

    let backup_dir = backup_id.as_ref().map(|id| backup_base.join(id));
    let mut manifest = backup_id.as_ref().map(|id| BackupManifest {
        backup_id: id.clone(),
        created_at_epoch_ms: now_ms,
        status: "in_progress".into(),
        entries: Vec::with_capacity(items.len()),
    });

    if let (Some(ref bdir), Some(ref mut man)) = (&backup_dir, &mut manifest) {
        fs::create_dir_all(bdir).map_err(|e| format!("Impossible de créer le dossier de sauvegarde ({e})"))?;
        for (idx, item) in items.iter().enumerate() {
            let src_path = PathBuf::from(&item.path);
            let snap = read_tag_record(&src_path);
            let mut cover_file = None;
            let mut cover_mime = None;
            if snap.error.is_none() {
                if let Some(cov) = snap.cover {
                    if let Ok(raw) = decode_base64(&cov.base64) {
                        let cname = format!("cover_{idx}.bin");
                        if fs::write(bdir.join(&cname), raw).is_ok() {
                            cover_file = Some(cname);
                            cover_mime = Some(cov.mime);
                        }
                    }
                }
            }
            man.entries.push(BackupEntry {
                original_path: item.path.clone(),
                current_path: item.path.clone(),
                status: "pending".into(),
                id3v2_version: snap.id3v2_version,
                fields: snap.fields,
                cover_mime,
                cover_file,
            });
        }
        write_manifest_atomic(&bdir.join("manifest.json"), man)?;
    }

    // 2. Exécution fichier par fichier avec mise à jour du journal
    let mut results = Vec::with_capacity(items.len());
    let mut cancelled = false;
    let mut had_error = false;

    for (idx, item) in items.into_iter().enumerate() {
        if cancel_flag.load(Ordering::SeqCst) {
            cancelled = true;
            break;
        }
        let src_path = PathBuf::from(&item.path);
        match write_single_file_atomic(
            &src_path,
            &item.fields,
            &item.cover_action,
            item.new_file_name.as_deref(),
            id3v2_use_v23,
        ) {
            Ok(final_path) => {
                let final_str = final_path.to_string_lossy().to_string();
                if let (Some(ref bdir), Some(ref mut man)) = (&backup_dir, &mut manifest) {
                    if let Some(entry) = man.entries.get_mut(idx) {
                        entry.current_path = final_str.clone();
                        entry.status = "modified".into();
                    }
                    let _ = write_manifest_atomic(&bdir.join("manifest.json"), man);
                }
                results.push(ZTagWriteItemResult {
                    path: item.path,
                    final_path: final_str,
                    ok: true,
                    error: None,
                    verified: true,
                });
            }
            Err(err) => {
                had_error = true;
                if let (Some(ref bdir), Some(ref mut man)) = (&backup_dir, &mut manifest) {
                    if let Some(entry) = man.entries.get_mut(idx) {
                        entry.status = "failed".into();
                    }
                    let _ = write_manifest_atomic(&bdir.join("manifest.json"), man);
                }
                results.push(ZTagWriteItemResult {
                    path: item.path.clone(),
                    final_path: item.path,
                    ok: false,
                    error: Some(err),
                    verified: false,
                });
            }
        }
    }

    // 3. Si annulé en cours de lot, rollback sûr des fichiers déjà modifiés (sauvegarde conservée)
    let mut rolled_back_count = 0usize;
    if cancelled {
        let mut rollback_failed = false;
        if let (Some(ref bdir), Some(ref mut man)) = (&backup_dir, &mut manifest) {
            for entry in man.entries.iter_mut() {
                if entry.status == "modified" {
                    match restore_single_backup_entry(entry, bdir) {
                        Ok(restored_path) => {
                            entry.current_path = restored_path.to_string_lossy().to_string();
                            entry.status = "rolled_back".into();
                            rolled_back_count += 1;
                        }
                        Err(_) => {
                            rollback_failed = true;
                        }
                    }
                } else if entry.status == "pending" {
                    entry.status = "unchanged".into();
                }
            }
            man.status = if rollback_failed {
                "cancelled_partial".into()
            } else {
                "cancelled_rolled_back".into()
            };
            let _ = write_manifest_atomic(&bdir.join("manifest.json"), man);
        }
    } else if let (Some(ref bdir), Some(ref mut man)) = (&backup_dir, &mut manifest) {
        for entry in man.entries.iter_mut() {
            if entry.status == "pending" {
                entry.status = "unchanged".into();
            }
        }
        man.status = if had_error {
            "completed_with_errors".into()
        } else {
            "completed".into()
        };
        let _ = write_manifest_atomic(&bdir.join("manifest.json"), man);
    }

    Ok(ZTagWriteBatchResult {
        backup_id,
        cancelled,
        rolled_back_count,
        results,
    })
}

pub fn restore_backup_internal(backup_id: &str, backup_base: &Path) -> Result<Vec<ZTagWriteItemResult>, String> {
    let bdir = backup_base.join(backup_id);
    let manifest_path = bdir.join("manifest.json");
    let raw = fs::read_to_string(&manifest_path)
        .map_err(|e| format!("Sauvegarde introuvable ({e})"))?;
    let mut manifest: BackupManifest =
        serde_json::from_str(&raw).map_err(|e| format!("Manifeste de sauvegarde invalide ({e})"))?;

    let mut results = Vec::new();
    let mut all_ok = true;
    for entry in manifest.entries.iter_mut() {
        // Ne restaure que les fichiers qui ont été réellement modifiés (ou en cours avant crash)
        if entry.status == "unchanged" || entry.status == "failed" || entry.status == "rolled_back" {
            continue;
        }
        match restore_single_backup_entry(entry, &bdir) {
            Ok(final_path) => {
                let final_str = final_path.to_string_lossy().to_string();
                results.push(ZTagWriteItemResult {
                    path: entry.current_path.clone(),
                    final_path: final_str.clone(),
                    ok: true,
                    error: None,
                    verified: true,
                });
                entry.current_path = final_str;
                entry.status = "rolled_back".into();
            }
            Err(err) => {
                all_ok = false;
                results.push(ZTagWriteItemResult {
                    path: entry.current_path.clone(),
                    final_path: entry.current_path.clone(),
                    ok: false,
                    error: Some(err),
                    verified: false,
                });
            }
        }
    }

    if all_ok && manifest.status == "in_progress" {
        manifest.status = "completed".into();
    }
    let _ = write_manifest_atomic(&manifest_path, &manifest);
    Ok(results)
}

/// Identifie les opérations interrompues (`in_progress`) et les fichiers temporaires/sauvegardes orphelins
/// sans jamais supprimer automatiquement de données potentiellement récupérables.
pub fn list_pending_recovery_internal(backup_base: &Path) -> ZTagPendingRecovery {
    let mut interrupted_batches = Vec::new();
    let mut orphan_temp_files = Vec::new();
    let mut dirs_to_inspect: HashSet<PathBuf> = HashSet::new();

    if let Ok(entries) = fs::read_dir(backup_base) {
        for entry in entries.flatten() {
            let mp = entry.path().join("manifest.json");
            if let Ok(raw) = fs::read_to_string(&mp) {
                if let Ok(m) = serde_json::from_str::<BackupManifest>(&raw) {
                    if m.status == "in_progress" || m.status == "cancelled_partial" {
                        interrupted_batches.push(ZTagBackupSummary {
                            backup_id: m.backup_id.clone(),
                            created_at_epoch_ms: m.created_at_epoch_ms,
                            file_count: m.entries.len(),
                            status: m.status.clone(),
                        });
                    }
                    for be in &m.entries {
                        if let Some(p) = Path::new(&be.original_path).parent() {
                            dirs_to_inspect.insert(p.to_path_buf());
                        }
                    }
                }
            }
        }
    }

    for dir in dirs_to_inspect {
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.contains(".atz-tmp") || name.ends_with(".atz-bak") || name.ends_with(".atz-swap") {
                    orphan_temp_files.push(entry.path().to_string_lossy().to_string());
                }
            }
        }
    }

    interrupted_batches.sort_by(|a, b| b.created_at_epoch_ms.cmp(&a.created_at_epoch_ms));
    orphan_temp_files.sort();
    ZTagPendingRecovery {
        interrupted_batches,
        orphan_temp_files,
    }
}

pub fn dismiss_recovery_internal(backup_id: &str, backup_base: &Path) -> Result<(), String> {
    let mp = backup_base.join(backup_id).join("manifest.json");
    let raw = fs::read_to_string(&mp).map_err(|e| format!("Sauvegarde introuvable ({e})"))?;
    let mut manifest: BackupManifest = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    manifest.status = "dismissed".into();
    write_manifest_atomic(&mp, &manifest)
}

// --- Commandes Tauri 2 exposées au frontend ---

#[tauri::command]
pub async fn ztag_pick_files(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter("Audio", SUPPORTED_EXTS)
            .blocking_pick_files();
        Ok(picked
            .unwrap_or_default()
            .into_iter()
            .filter_map(|p| p.into_path().ok().map(|pb| pb.to_string_lossy().to_string()))
            .collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn ztag_pick_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app.dialog().file().blocking_pick_folder();
        Ok(picked.and_then(|p| p.into_path().ok().map(|pb| pb.to_string_lossy().to_string())))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn ztag_read_file(path: String) -> Result<ZTagFileRecord, String> {
    tauri::async_runtime::spawn_blocking(move || Ok(read_tag_record(Path::new(&path))))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn ztag_scan_folder(dir_path: String, recursive: bool) -> Result<Vec<ZTagFileRecord>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = Path::new(&dir_path);
        if !root.is_dir() {
            return Err("Le dossier sélectionné n'existe pas.".into());
        }
        let mut paths = Vec::new();
        collect_audio_files(root, recursive, &mut paths);
        paths.sort();
        Ok(paths.iter().map(|p| read_tag_record(p)).collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn ztag_write_batch(
    items: Vec<ZTagWriteRequestItem>,
    create_backup: bool,
    id3v2_use_v23: bool,
) -> Result<ZTagWriteBatchResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        write_batch_internal(items, create_backup, id3v2_use_v23, &backup_root_dir())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn ztag_cancel_batch() {
    BATCH_CANCEL.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub async fn ztag_restore_backup(backup_id: String) -> Result<Vec<ZTagWriteItemResult>, String> {
    tauri::async_runtime::spawn_blocking(move || restore_backup_internal(&backup_id, &backup_root_dir()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn ztag_list_backups() -> Result<Vec<ZTagBackupSummary>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = backup_root_dir();
        let mut list = Vec::new();
        if let Ok(entries) = fs::read_dir(&root) {
            for entry in entries.flatten() {
                let mp = entry.path().join("manifest.json");
                if let Ok(raw) = fs::read_to_string(mp) {
                    if let Ok(m) = serde_json::from_str::<BackupManifest>(&raw) {
                        list.push(ZTagBackupSummary {
                            backup_id: m.backup_id,
                            created_at_epoch_ms: m.created_at_epoch_ms,
                            file_count: m.entries.len(),
                            status: m.status,
                        });
                    }
                }
            }
        }
        list.sort_by(|a, b| b.created_at_epoch_ms.cmp(&a.created_at_epoch_ms));
        list.truncate(15);
        Ok(list)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn ztag_list_pending_recovery() -> Result<ZTagPendingRecovery, String> {
    tauri::async_runtime::spawn_blocking(move || Ok(list_pending_recovery_internal(&backup_root_dir())))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn ztag_dismiss_recovery(backup_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || dismiss_recovery_internal(&backup_id, &backup_root_dir()))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    use symphonia::core::{
        codecs::{audio::AudioDecoderOptions, CodecParameters},
        formats::{probe::Hint, FormatOptions},
        io::MediaSourceStream,
        meta::MetadataOptions,
    };

    const SAMPLE_MP3: &[u8] = include_bytes!("test_fixtures/sample.mp3");
    const SAMPLE_FLAC: &[u8] = include_bytes!("test_fixtures/sample.flac");
    const SAMPLE_M4A: &[u8] = include_bytes!("test_fixtures/sample.m4a");
    const SAMPLE_OGG: &[u8] = include_bytes!("test_fixtures/sample.ogg");

    const TINY_PNG: &[u8] = &[
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
        0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
        0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
        0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
        0x44, 0xae, 0x42, 0x60, 0x82,
    ];

    /// Minimal valid 1x1 JPEG image (SOI + SOF0 1x1 + EOI) for cover replacement tests.
    const TINY_JPEG: &[u8] = &[
        0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
        0x00, 0x01, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11,
        0x00, 0xff, 0xd9,
    ];

    /// SHA-256 pur Rust (RFC 6234) pour la vérification cryptographique des charges utiles audio.
    fn sha256(data: &[u8]) -> [u8; 32] {
        const K: [u32; 64] = [
            0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
            0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
            0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
            0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
            0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
            0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
            0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
            0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
        ];
        let mut h: [u32; 8] = [
            0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
        ];
        let bit_len = (data.len() as u64) * 8;
        let mut msg = data.to_vec();
        msg.push(0x80);
        while (msg.len() % 64) != 56 {
            msg.push(0);
        }
        msg.extend_from_slice(&bit_len.to_be_bytes());
        for block in msg.chunks_exact(64) {
            let mut w = [0u32; 64];
            for i in 0..16 {
                w[i] = u32::from_be_bytes([block[i * 4], block[i * 4 + 1], block[i * 4 + 2], block[i * 4 + 3]]);
            }
            for i in 16..64 {
                let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
                let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
                w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
            }
            let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
            for i in 0..64 {
                let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
                let ch = (e & f) ^ ((!e) & g);
                let temp1 = hh.wrapping_add(s1).wrapping_add(ch).wrapping_add(K[i]).wrapping_add(w[i]);
                let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
                let maj = (a & b) ^ (a & c) ^ (b & c);
                let temp2 = s0.wrapping_add(maj);
                hh = g; g = f; f = e; e = d.wrapping_add(temp1);
                d = c; c = b; b = a; a = temp1.wrapping_add(temp2);
            }
            h[0] = h[0].wrapping_add(a); h[1] = h[1].wrapping_add(b);
            h[2] = h[2].wrapping_add(c); h[3] = h[3].wrapping_add(d);
            h[4] = h[4].wrapping_add(e); h[5] = h[5].wrapping_add(f);
            h[6] = h[6].wrapping_add(g); h[7] = h[7].wrapping_add(hh);
        }
        let mut out = [0u8; 32];
        for (i, word) in h.iter().enumerate() {
            out[i * 4..(i + 1) * 4].copy_from_slice(&word.to_be_bytes());
        }
        out
    }

    fn decode_pcm_symphonia(bytes: &[u8]) -> Vec<f32> {
        // Note : symphonia dans Cargo.toml utilise `default-features = false` sans la feature `id3v2` ;
        // pour éviter qu'un BOM UTF-16LE `FF FE` dans un tag ID3v2.3 soit confondu avec une sync MP1,
        // on avance au-delà de l'en-tête ID3v2 valide (déjà vérifié par `extract_mp3_audio_frames`).
        let payload = if bytes.len() >= 10 && &bytes[0..3] == b"ID3" {
            let sz = (((bytes[6] & 0x7f) as usize) << 21)
                | (((bytes[7] & 0x7f) as usize) << 14)
                | (((bytes[8] & 0x7f) as usize) << 7)
                | ((bytes[9] & 0x7f) as usize);
            let footer = if (bytes[5] & 0x10) != 0 { 10 } else { 0 };
            let start = 10 + sz + footer;
            assert!(start < bytes.len(), "Taille ID3v2 invalide lors du décodage Symphonia");
            &bytes[start..]
        } else {
            bytes
        };
        let stream = MediaSourceStream::new(Box::new(Cursor::new(payload.to_vec())), Default::default());
        let mut format = symphonia::default::get_probe()
            .probe(&Hint::new(), stream, FormatOptions::default(), MetadataOptions::default())
            .expect("probe symphonia");
        let (id, mut decoder) = format
            .tracks()
            .iter()
            .find_map(|track| {
                let params = match track.codec_params.as_ref()? {
                    CodecParameters::Audio(p) => p,
                    _ => return None,
                };
                symphonia::default::get_codecs()
                    .make_audio_decoder(params, &AudioDecoderOptions::default())
                    .ok()
                    .map(|d| (track.id, d))
            })
            .unwrap_or_else(|| {
                let info: Vec<String> = format
                    .tracks()
                    .iter()
                    .map(|t| format!("id={} params={:?}", t.id, t.codec_params))
                    .collect();
                panic!(
                    "audio track introuvable (tracks={}, info={:?}, head={:02x?})",
                    format.tracks().len(),
                    info,
                    &bytes[..bytes.len().min(32)]
                )
            });
        let mut all = Vec::new();
        let mut buf = Vec::new();
        while let Ok(Some(pkt)) = format.next_packet() {
            if pkt.track_id != id { continue; }
            let audio = decoder.decode(&pkt).expect("decode");
            buf.resize(audio.samples_interleaved(), 0.0);
            audio.copy_to_slice_interleaved(&mut buf[..]);
            all.extend_from_slice(&buf);
        }
        assert!(!all.is_empty(), "Le flux PCM décodé ne doit pas être vide");
        all
    }

    fn extract_wav_data_chunk(bytes: &[u8]) -> Vec<u8> {
        let mut pos = 12;
        while pos + 8 <= bytes.len() {
            let id = &bytes[pos..pos + 4];
            let len = u32::from_le_bytes([bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]]) as usize;
            if id == b"data" && pos + 8 + len <= bytes.len() {
                return bytes[pos + 8..pos + 8 + len].to_vec();
            }
            pos += 8 + len + (len % 2);
        }
        panic!("Chunk data introuvable dans WAV");
    }

    fn extract_aiff_ssnd_chunk(bytes: &[u8]) -> Vec<u8> {
        let mut pos = 12;
        while pos + 8 <= bytes.len() {
            let id = &bytes[pos..pos + 4];
            let len = u32::from_be_bytes([bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]]) as usize;
            if id == b"SSND" && pos + 8 + len <= bytes.len() {
                return bytes[pos + 8..pos + 8 + len].to_vec();
            }
            pos += 8 + len + (len % 2);
        }
        panic!("Chunk SSND introuvable dans AIFF");
    }

    /// Extrait les trames audio MPEG brutes d'un MP3 (hors ID3v2 en tête et ID3v1 en queue).
    fn extract_mp3_audio_frames(bytes: &[u8]) -> Vec<u8> {
        let mut start = 0usize;
        if bytes.len() >= 10 && &bytes[0..3] == b"ID3" {
            let sz = (((bytes[6] & 0x7f) as usize) << 21)
                | (((bytes[7] & 0x7f) as usize) << 14)
                | (((bytes[8] & 0x7f) as usize) << 7)
                | ((bytes[9] & 0x7f) as usize);
            let has_footer = (bytes[5] & 0x10) != 0;
            start = 10 + sz + if has_footer { 10 } else { 0 };
        }
        let mut end = bytes.len();
        if end >= start + 128 && &bytes[end - 128..end - 125] == b"TAG" {
            end -= 128;
        }
        assert!(end > start, "Trames MPEG introuvables");
        bytes[start..end].to_vec()
    }

    /// Extrait les trames audio FLAC brutes (après le dernier bloc de métadonnées FLAC).
    fn extract_flac_audio_frames(bytes: &[u8]) -> Vec<u8> {
        assert!(bytes.len() > 8 && &bytes[0..4] == b"fLaC", "En-tête fLaC manquant");
        let mut pos = 4usize;
        loop {
            assert!(pos + 4 <= bytes.len(), "Fin inattendue dans les blocs FLAC");
            let is_last = (bytes[pos] & 0x80) != 0;
            let len = ((bytes[pos + 1] as usize) << 16)
                | ((bytes[pos + 2] as usize) << 8)
                | (bytes[pos + 3] as usize);
            pos += 4 + len;
            if is_last {
                break;
            }
        }
        assert!(pos < bytes.len(), "Trames audio FLAC vides");
        bytes[pos..].to_vec()
    }

    /// Extrait le contenu brut de l'atome `mdat` (trames AAC compressées) d'un conteneur MP4/M4A.
    fn extract_mp4_mdat_payload(bytes: &[u8]) -> Vec<u8> {
        let mut pos = 0usize;
        while pos + 8 <= bytes.len() {
            let size32 = u32::from_be_bytes([bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]]) as usize;
            let atom_type = &bytes[pos + 4..pos + 8];
            let (header_len, atom_size) = if size32 == 1 && pos + 16 <= bytes.len() {
                let sz64 = u64::from_be_bytes([
                    bytes[pos + 8], bytes[pos + 9], bytes[pos + 10], bytes[pos + 11],
                    bytes[pos + 12], bytes[pos + 13], bytes[pos + 14], bytes[pos + 15],
                ]) as usize;
                (16usize, sz64)
            } else if size32 == 0 {
                (8usize, bytes.len() - pos)
            } else {
                (8usize, size32)
            };
            assert!(atom_size >= header_len && pos + atom_size <= bytes.len(), "Atome MP4 invalide");
            if atom_type == b"mdat" {
                return bytes[pos + header_len..pos + atom_size].to_vec();
            }
            pos += atom_size;
        }
        panic!("Atome mdat introuvable dans M4A");
    }

    /// Extrait tous les paquets audio Vorbis bruts d'un flux Ogg Vorbis (paquets d'index >= 3,
    /// c'est-à-dire tous les paquets audio situés après les 3 en-têtes Vorbis \x01, \x03, \x05).
    fn extract_ogg_vorbis_audio_packets(bytes: &[u8]) -> Vec<u8> {
        let mut pos = 0usize;
        let mut packets: Vec<Vec<u8>> = Vec::new();
        let mut current = Vec::new();
        while pos + 27 <= bytes.len() {
            assert_eq!(&bytes[pos..pos + 4], b"OggS", "Page OggS invalide");
            let num_segs = bytes[pos + 26] as usize;
            assert!(pos + 27 + num_segs <= bytes.len());
            let lacing = &bytes[pos + 27..pos + 27 + num_segs];
            let mut body_pos = pos + 27 + num_segs;
            for &seg_len in lacing {
                let sl = seg_len as usize;
                current.extend_from_slice(&bytes[body_pos..body_pos + sl]);
                body_pos += sl;
                if seg_len < 255 {
                    packets.push(std::mem::take(&mut current));
                }
            }
            pos = body_pos;
        }
        assert!(packets.len() > 3, "Paquets audio Vorbis introuvables");
        let mut audio_concat = Vec::new();
        for pkt in &packets[3..] {
            audio_concat.extend_from_slice(pkt);
        }
        assert!(!audio_concat.is_empty(), "Flux audio Vorbis vide");
        audio_concat
    }

    fn make_test_wav(samples: &[i16]) -> Vec<u8> {
        let payload: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
        let mut b = Vec::new();
        b.extend_from_slice(b"RIFF");
        b.extend_from_slice(&(36 + payload.len() as u32).to_le_bytes());
        b.extend_from_slice(b"WAVEfmt ");
        b.extend_from_slice(&16u32.to_le_bytes());
        b.extend_from_slice(&1u16.to_le_bytes());
        b.extend_from_slice(&2u16.to_le_bytes());
        b.extend_from_slice(&44100u32.to_le_bytes());
        b.extend_from_slice(&(44100u32 * 4).to_le_bytes());
        b.extend_from_slice(&4u16.to_le_bytes());
        b.extend_from_slice(&16u16.to_le_bytes());
        b.extend_from_slice(b"data");
        b.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        b.extend_from_slice(&payload);
        b
    }

    fn make_test_aiff(samples: &[i16]) -> Vec<u8> {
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

    /// Cycle complet ajout -> modification -> suppression de tags + pochette avec preuve SHA-256 + PCM.
    fn assert_full_format_integrity_cycle(
        ext: &str,
        fixture: &[u8],
        extract_audio: fn(&[u8]) -> Vec<u8>,
        id3v2_use_v23: bool,
    ) {
        let dir = std::env::temp_dir().join(format!("ztag-int-{}-{}", ext, Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join(format!("sample.{ext}"));
        fs::write(&file, fixture).unwrap();

        let hash_before = sha256(&extract_audio(fixture));
        let pcm_before = decode_pcm_symphonia(fixture);

        // 1. Ajout tags complets + pochette PNG
        let f1 = ZTagFields {
            title: format!("Titre {ext}"),
            artist: "ZONYX Studio".into(),
            album: "Validation Lofty 0.26".into(),
            album_artist: "ZONYX".into(),
            track_number: Some(2),
            track_total: Some(8),
            disc_number: Some(1),
            disc_total: Some(2),
            year: Some(2026),
            genre: "Electronic".into(),
            composer: "Audio ToolZ".into(),
            comment: "Test intégrité".into(),
            lyrics: "Ligne 1\nLigne 2 paroles test".into(),
            custom_fields: vec![
                ZTagCustomField { key: "LABEL".into(), value: "ATZ".into() },
                ZTagCustomField { key: "ATZ_MOOD".into(), value: "Deep".into() },
            ],
        };
        write_single_file_atomic(
            &file,
            &f1,
            &ZTagCoverAction {
                action: "set".into(),
                mime: Some("image/png".into()),
                base64: Some(encode_base64(TINY_PNG)),
            },
            None,
            id3v2_use_v23,
        )
        .unwrap();

        let b1 = fs::read(&file).unwrap();
        assert_eq!(sha256(&extract_audio(&b1)), hash_before, "[{ext}] SHA-256 flux audio modifié après ajout");
        assert_eq!(decode_pcm_symphonia(&b1), pcm_before, "[{ext}] PCM Symphonia modifié après ajout");
        let rec1 = read_tag_record(&file);
        assert!(rec1.error.is_none(), "[{ext}] Erreur relecture après ajout : {:?}", rec1.error);
        assert_eq!(rec1.fields.title, format!("Titre {ext}"), "[{ext}] title");
        assert_eq!(rec1.fields.artist, "ZONYX Studio", "[{ext}] artist");
        assert_eq!(rec1.fields.album, "Validation Lofty 0.26", "[{ext}] album");
        assert_eq!(rec1.fields.album_artist, "ZONYX", "[{ext}] album_artist");
        assert_eq!(rec1.fields.track_number, Some(2), "[{ext}] track_number");
        assert_eq!(rec1.fields.track_total, Some(8), "[{ext}] track_total");
        assert_eq!(rec1.fields.disc_number, Some(1), "[{ext}] disc_number");
        assert_eq!(rec1.fields.disc_total, Some(2), "[{ext}] disc_total");
        assert_eq!(rec1.fields.year, Some(2026), "[{ext}] year");
        assert_eq!(rec1.fields.genre, "Electronic", "[{ext}] genre");
        assert_eq!(rec1.fields.composer, "Audio ToolZ", "[{ext}] composer");
        assert_eq!(rec1.fields.comment, "Test intégrité", "[{ext}] comment");
        assert_eq!(rec1.fields.lyrics, "Ligne 1\nLigne 2 paroles test", "[{ext}] lyrics");
        assert!(
            rec1.fields.custom_fields.iter().any(|c| c.key.eq_ignore_ascii_case("LABEL") && c.value == "ATZ"),
            "[{ext}] custom_field LABEL manquant : {:?}", rec1.fields.custom_fields
        );
        assert!(
            rec1.fields.custom_fields.iter().any(|c| c.key.eq_ignore_ascii_case("ATZ_MOOD") && c.value == "Deep"),
            "[{ext}] custom_field ATZ_MOOD manquant : {:?}", rec1.fields.custom_fields
        );
        let cov1 = rec1.cover.as_ref().expect(&format!("[{ext}] Pochette non relue après ajout"));
        assert_eq!(cov1.mime, "image/png", "[{ext}] MIME pochette PNG");
        assert_eq!(cov1.size_bytes, TINY_PNG.len(), "[{ext}] Taille pochette PNG");
        assert_eq!((cov1.width, cov1.height), (Some(1), Some(1)), "[{ext}] Dimensions pochette PNG");

        // 2. Modification tags + remplacement pochette PNG -> JPEG
        let f2 = ZTagFields {
            title: format!("Titre Modifié {ext}"),
            artist: "Nouvel Artiste".into(),
            album: "Album V2".into(),
            year: Some(2025),
            lyrics: "Nouvelles paroles".into(),
            custom_fields: vec![
                ZTagCustomField { key: "STUDIO".into(), value: "ZONYX".into() },
            ],
            ..f1.clone()
        };
        write_single_file_atomic(
            &file,
            &f2,
            &ZTagCoverAction {
                action: "set".into(),
                mime: Some("image/jpeg".into()),
                base64: Some(encode_base64(TINY_JPEG)),
            },
            None,
            id3v2_use_v23,
        )
        .unwrap();

        let b2 = fs::read(&file).unwrap();
        assert_eq!(sha256(&extract_audio(&b2)), hash_before, "[{ext}] SHA-256 flux audio modifié après édition");
        assert_eq!(decode_pcm_symphonia(&b2), pcm_before, "[{ext}] PCM Symphonia modifié après édition");
        let rec2 = read_tag_record(&file);
        assert_eq!(rec2.fields.title, format!("Titre Modifié {ext}"));
        assert_eq!(rec2.fields.artist, "Nouvel Artiste");
        assert_eq!(rec2.fields.year, Some(2025));
        assert_eq!(rec2.fields.lyrics, "Nouvelles paroles");
        assert!(
            rec2.fields.custom_fields.iter().any(|c| c.key.eq_ignore_ascii_case("STUDIO") && c.value == "ZONYX"),
            "[{ext}] custom_field STUDIO manquant après édition : {:?}", rec2.fields.custom_fields
        );
        assert!(
            !rec2.fields.custom_fields.iter().any(|c| c.key.eq_ignore_ascii_case("ATZ_MOOD")),
            "[{ext}] ancien custom_field ATZ_MOOD non remplacé : {:?}", rec2.fields.custom_fields
        );
        let cov2 = rec2.cover.as_ref().expect(&format!("[{ext}] Pochette JPEG absente après remplacement"));
        assert_eq!(cov2.mime, "image/jpeg", "[{ext}] MIME pochette JPEG");
        assert_eq!(cov2.size_bytes, TINY_JPEG.len(), "[{ext}] Taille pochette JPEG");

        // 3. Suppression tags + suppression pochette
        write_single_file_atomic(
            &file,
            &ZTagFields::default(),
            &ZTagCoverAction { action: "remove".into(), mime: None, base64: None },
            None,
            id3v2_use_v23,
        )
        .unwrap();

        let b3 = fs::read(&file).unwrap();
        assert_eq!(sha256(&extract_audio(&b3)), hash_before, "[{ext}] SHA-256 flux audio modifié après suppression");
        assert_eq!(decode_pcm_symphonia(&b3), pcm_before, "[{ext}] PCM Symphonia modifié après suppression");
        let rec3 = read_tag_record(&file);
        assert_eq!(rec3.fields.title, "");
        assert_eq!(rec3.fields.artist, "");
        assert_eq!(rec3.fields.album, "");
        assert_eq!(rec3.fields.album_artist, "");
        assert_eq!(rec3.fields.track_number, None);
        assert_eq!(rec3.fields.track_total, None);
        assert_eq!(rec3.fields.disc_number, None);
        assert_eq!(rec3.fields.disc_total, None);
        assert_eq!(rec3.fields.year, None);
        assert_eq!(rec3.fields.genre, "");
        assert_eq!(rec3.fields.composer, "");
        assert_eq!(rec3.fields.comment, "");
        assert_eq!(rec3.fields.lyrics, "");
        assert!(rec3.fields.custom_fields.is_empty(), "[{ext}] custom_fields non vidés : {:?}", rec3.fields.custom_fields);
        assert!(rec3.cover.is_none(), "[{ext}] Pochette encore présente après suppression");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn audio_properties_bitrate_and_duration_are_consistent_across_six_formats() {
        let dir = std::env::temp_dir().join(format!("ztag-props-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        let pcm_samples: Vec<i16> = (0..44100 * 2).map(|i| ((i as f32 * 0.05).sin() * 12000.0) as i16).collect();
        let wav_path = dir.join("p.wav");
        let aiff_path = dir.join("p.aiff");
        let mp3_path = dir.join("p.mp3");
        let flac_path = dir.join("p.flac");
        let m4a_path = dir.join("p.m4a");
        let ogg_path = dir.join("p.ogg");

        fs::write(&wav_path, make_test_wav(&pcm_samples)).unwrap();
        fs::write(&aiff_path, make_test_aiff(&pcm_samples)).unwrap();
        fs::write(&mp3_path, SAMPLE_MP3).unwrap();
        fs::write(&flac_path, SAMPLE_FLAC).unwrap();
        fs::write(&m4a_path, SAMPLE_M4A).unwrap();
        fs::write(&ogg_path, SAMPLE_OGG).unwrap();

        // WAV 1s 44.1 kHz stereo 16-bit -> ~1411 kbps
        let r_wav = read_tag_record(&wav_path);
        assert!((r_wav.duration_secs - 1.0).abs() < 0.05, "WAV duration: {}", r_wav.duration_secs);
        assert_eq!(r_wav.sample_rate, Some(44100));
        assert_eq!(r_wav.channels, Some(2));
        let wav_br = r_wav.bitrate_kbps.or(r_wav.overall_bitrate_kbps).unwrap_or(0);
        assert!(wav_br >= 1400 && wav_br <= 1420, "WAV bitrate attendu ~1411 kbps, reçu {wav_br}");

        // AIFF 1s 44.1 kHz stereo 16-bit -> ~1411 kbps
        let r_aiff = read_tag_record(&aiff_path);
        assert!((r_aiff.duration_secs - 1.0).abs() < 0.05, "AIFF duration: {}", r_aiff.duration_secs);
        assert_eq!(r_aiff.sample_rate, Some(44100));
        let aiff_br = r_aiff.bitrate_kbps.or(r_aiff.overall_bitrate_kbps).unwrap_or(0);
        assert!(aiff_br >= 1400 && aiff_br <= 1420, "AIFF bitrate attendu ~1411 kbps, reçu {aiff_br}");

        // MP3 ~0.15s @ 128 kbps nominal (inclut trame LAME/Xing sur durée courte -> ~128..160 kbps)
        let r_mp3 = read_tag_record(&mp3_path);
        assert!(r_mp3.duration_secs > 0.1 && r_mp3.duration_secs < 0.3, "MP3 duration: {}", r_mp3.duration_secs);
        assert_eq!(r_mp3.sample_rate, Some(44100));
        let mp3_br = r_mp3.bitrate_kbps.unwrap_or(0);
        assert!(mp3_br >= 110 && mp3_br <= 180, "MP3 audio_bitrate hors plage cohérente : {mp3_br}");

        // FLAC ~0.15s lossless
        let r_flac = read_tag_record(&flac_path);
        assert!(r_flac.duration_secs > 0.1 && r_flac.duration_secs < 0.3, "FLAC duration: {}", r_flac.duration_secs);
        assert_eq!(r_flac.sample_rate, Some(44100));
        assert!(r_flac.bitrate_kbps.or(r_flac.overall_bitrate_kbps).unwrap_or(0) > 0);

        // M4A (AAC) ~0.15s
        let r_m4a = read_tag_record(&m4a_path);
        assert!(r_m4a.duration_secs > 0.1 && r_m4a.duration_secs < 0.3, "M4A duration: {}", r_m4a.duration_secs);
        assert_eq!(r_m4a.sample_rate, Some(44100));
        assert!(r_m4a.bitrate_kbps.or(r_m4a.overall_bitrate_kbps).unwrap_or(0) > 0);

        // OGG Vorbis ~0.15s
        let r_ogg = read_tag_record(&ogg_path);
        assert!(r_ogg.duration_secs > 0.1 && r_ogg.duration_secs < 0.3, "OGG duration: {}", r_ogg.duration_secs);
        assert_eq!(r_ogg.sample_rate, Some(44100));
        assert!(r_ogg.bitrate_kbps.or(r_ogg.overall_bitrate_kbps).unwrap_or(0) > 0);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn wav_tagging_preserves_audio_sha256_and_pcm_exactness_and_supports_backup_restore() {
        let samples: Vec<i16> = (0..2048).map(|i| ((i as f32 * 0.1).sin() * 16000.0) as i16).collect();
        let wav = make_test_wav(&samples);
        assert_full_format_integrity_cycle("wav", &wav, extract_wav_data_chunk, true);
    }

    #[test]
    fn aiff_tagging_preserves_ssnd_sha256_and_pcm_exactness() {
        let samples: Vec<i16> = (0..1024).map(|i| ((i as f32 * 0.2).cos() * 14000.0) as i16).collect();
        let aiff = make_test_aiff(&samples);
        assert_full_format_integrity_cycle("aiff", &aiff, extract_aiff_ssnd_chunk, true);
    }

    #[test]
    fn mp3_tagging_preserves_mpeg_frames_sha256_and_pcm_exactness() {
        assert_full_format_integrity_cycle("mp3", SAMPLE_MP3, extract_mp3_audio_frames, true);
        assert_full_format_integrity_cycle("mp3", SAMPLE_MP3, extract_mp3_audio_frames, false);
    }

    #[test]
    fn flac_tagging_preserves_audio_frames_sha256_and_pcm_exactness() {
        assert_full_format_integrity_cycle("flac", SAMPLE_FLAC, extract_flac_audio_frames, true);
    }

    #[test]
    fn m4a_tagging_preserves_mdat_sha256_and_pcm_exactness() {
        assert_full_format_integrity_cycle("m4a", SAMPLE_M4A, extract_mp4_mdat_payload, true);
    }

    #[test]
    fn ogg_vorbis_tagging_preserves_audio_packets_sha256_and_pcm_exactness() {
        assert_full_format_integrity_cycle("ogg", SAMPLE_OGG, extract_ogg_vorbis_audio_packets, true);
    }

    #[test]
    fn safe_rename_handles_case_only_reserved_names_and_collisions() {
        let dir = std::env::temp_dir().join(format!("ztag-rename-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let wav_bytes = make_test_wav(&[0, 1000, -1000, 0, 500, -500]);
        let f1 = dir.join("track.wav");
        let f2 = dir.join("other.wav");
        fs::write(&f1, &wav_bytes).unwrap();
        fs::write(&f2, &wav_bytes).unwrap();

        // 1. Renommage réel vers un nouveau nom
        let renamed = write_single_file_atomic(
            &f1,
            &ZTagFields { title: "Renamed".into(), ..Default::default() },
            &ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
            Some("01 - Renamed.wav"),
            true,
        )
        .unwrap();
        assert_eq!(renamed.file_name().unwrap().to_str().unwrap(), "01 - Renamed.wav");
        assert!(renamed.exists());
        assert!(!f1.exists(), "L'ancien chemin ne doit plus exister après renommage");

        // 2. Changement de casse uniquement (01 - Renamed.wav -> 01 - renamed.wav)
        let cased = write_single_file_atomic(
            &renamed,
            &ZTagFields { title: "Renamed".into(), ..Default::default() },
            &ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
            Some("01 - renamed.wav"),
            true,
        )
        .unwrap();
        assert_eq!(cased.file_name().unwrap().to_str().unwrap(), "01 - renamed.wav");
        assert!(cased.exists());

        // 3. Nom réservé Windows refusé (CON.wav, NUL.wav)
        assert!(write_single_file_atomic(
            &cased,
            &ZTagFields::default(),
            &ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
            Some("CON.wav"),
            true,
        )
        .is_err());

        // 4. Collision avec fichier déjà existant (other.wav / OTHER.wav)
        assert!(write_single_file_atomic(
            &cased,
            &ZTagFields::default(),
            &ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
            Some("OTHER.wav"),
            true,
        )
        .is_err());

        // 5. Collision intra-lot refusée avant toute écriture
        let collision_batch = write_batch_internal(
            vec![
                ZTagWriteRequestItem {
                    path: cased.to_string_lossy().to_string(),
                    fields: ZTagFields { title: "A".into(), ..Default::default() },
                    cover_action: ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
                    new_file_name: Some("same_target.wav".into()),
                },
                ZTagWriteRequestItem {
                    path: f2.to_string_lossy().to_string(),
                    fields: ZTagFields { title: "B".into(), ..Default::default() },
                    cover_action: ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
                    new_file_name: Some("SAME_TARGET.wav".into()),
                },
            ],
            true,
            true,
            &dir.join("backups"),
        );
        assert!(collision_batch.is_err(), "Une collision intra-lot doit être bloquée");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn multi_file_restore_after_rename_preserves_covers_custom_fields_and_id3v24() {
        let dir = std::env::temp_dir().join(format!("ztag-restore-multi-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let backups = dir.join("backups");

        // Fichier 1 : MP3 initialement écrit en ID3v2.4 avec pochette + champ personnalisé
        let mp3 = dir.join("orig1.mp3");
        fs::write(&mp3, SAMPLE_MP3).unwrap();
        let init_mp3_fields = ZTagFields {
            title: "Init MP3 v2.4".into(),
            artist: "Initial Artist".into(),
            custom_fields: vec![ZTagCustomField { key: "ATZ_MOOD".into(), value: "Deep".into() }],
            ..Default::default()
        };
        write_single_file_atomic(
            &mp3,
            &init_mp3_fields,
            &ZTagCoverAction {
                action: "set".into(),
                mime: Some("image/png".into()),
                base64: Some(encode_base64(TINY_PNG)),
            },
            None,
            false, // ID3v2.4 !
        )
        .unwrap();
        assert_eq!(detect_id3v2_major_version(&mp3), Some(4));

        // Fichier 2 : FLAC initial avec champ personnalisé
        let flac = dir.join("orig2.flac");
        fs::write(&flac, SAMPLE_FLAC).unwrap();
        let init_flac_fields = ZTagFields {
            title: "Init FLAC".into(),
            custom_fields: vec![ZTagCustomField { key: "STUDIO".into(), value: "ZONYX".into() }],
            ..Default::default()
        };
        write_single_file_atomic(
            &flac,
            &init_flac_fields,
            &ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
            None,
            true,
        )
        .unwrap();

        // Lot modifiant + renommant les 2 fichiers en ID3v2.3 et supprimant la pochette MP3
        let batch = write_batch_internal(
            vec![
                ZTagWriteRequestItem {
                    path: mp3.to_string_lossy().to_string(),
                    fields: ZTagFields { title: "Modifié 1".into(), ..Default::default() },
                    cover_action: ZTagCoverAction { action: "remove".into(), mime: None, base64: None },
                    new_file_name: Some("renamed1.mp3".into()),
                },
                ZTagWriteRequestItem {
                    path: flac.to_string_lossy().to_string(),
                    fields: ZTagFields { title: "Modifié 2".into(), ..Default::default() },
                    cover_action: ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
                    new_file_name: Some("renamed2.flac".into()),
                },
            ],
            true,
            true, // écrit en ID3v2.3 pendant le lot
            &backups,
        )
        .unwrap();

        assert_eq!(batch.results.len(), 2);
        assert!(batch.results.iter().all(|r| r.ok));
        let backup_id = batch.backup_id.expect("backup_id attendu");
        assert!(dir.join("renamed1.mp3").exists());
        assert!(dir.join("renamed2.flac").exists());
        assert_eq!(detect_id3v2_major_version(&dir.join("renamed1.mp3")), Some(3));

        // Restauration du lot complet
        let restored = restore_backup_internal(&backup_id, &backups).unwrap();
        assert_eq!(restored.len(), 2);
        assert!(restored.iter().all(|r| r.ok));

        // Vérifie noms d'origine, champs perso, pochette et version ID3v2.4 restaurée !
        assert!(mp3.exists());
        assert!(flac.exists());
        assert_eq!(detect_id3v2_major_version(&mp3), Some(4), "La version ID3v2.4 d'origine doit être restaurée");
        let rec_mp3 = read_tag_record(&mp3);
        assert_eq!(rec_mp3.fields.title, "Init MP3 v2.4");
        assert!(rec_mp3.cover.is_some(), "La pochette d'origine doit être restaurée");
        assert!(rec_mp3.fields.custom_fields.iter().any(|c| c.key == "ATZ_MOOD" && c.value == "Deep"));

        let rec_flac = read_tag_record(&flac);
        assert_eq!(rec_flac.fields.title, "Init FLAC");
        assert!(rec_flac.fields.custom_fields.iter().any(|c| c.key == "STUDIO" && c.value == "ZONYX"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn batch_cancel_rolls_back_and_interrupted_recovery_is_detected_without_deleting_orphans() {
        let dir = std::env::temp_dir().join(format!("ztag-cancel-rec-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let backups = dir.join("backups");

        let f1 = dir.join("a.wav");
        let f2 = dir.join("b.wav");
        let wav_bytes = make_test_wav(&[100, -100, 200, -200]);
        fs::write(&f1, &wav_bytes).unwrap();
        fs::write(&f2, &wav_bytes).unwrap();

        // 1. Annulation immédiate : aucun fichier modifié, sauvegarde conservée
        let cancel_flag = AtomicBool::new(true);
        let res = write_batch_with_cancel(
            vec![
                ZTagWriteRequestItem {
                    path: f1.to_string_lossy().to_string(),
                    fields: ZTagFields { title: "Should Not Write".into(), ..Default::default() },
                    cover_action: ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
                    new_file_name: None,
                },
                ZTagWriteRequestItem {
                    path: f2.to_string_lossy().to_string(),
                    fields: ZTagFields { title: "Should Not Write 2".into(), ..Default::default() },
                    cover_action: ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
                    new_file_name: None,
                },
            ],
            true,
            true,
            &backups,
            &cancel_flag,
        )
        .unwrap();
        assert!(res.cancelled);
        assert!(res.backup_id.is_some());
        assert_eq!(read_tag_record(&f1).fields.title, "");

        // 2. Simulation d'un crash (manifeste `in_progress` + fichier .atz-tmp orphelin)
        let crash_id = "crash-sim-001";
        let crash_dir = backups.join(crash_id);
        fs::create_dir_all(&crash_dir).unwrap();
        let orphan_tmp = dir.join(".a.orphan.atz-tmp.wav");
        fs::write(&orphan_tmp, b"recoverable-data").unwrap();
        write_single_file_atomic(
            &f1,
            &ZTagFields { title: "Crash Partial".into(), ..Default::default() },
            &ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
            None,
            true,
        )
        .unwrap();

        let crash_manifest = BackupManifest {
            backup_id: crash_id.into(),
            created_at_epoch_ms: 1700000000000,
            status: "in_progress".into(),
            entries: vec![BackupEntry {
                original_path: f1.to_string_lossy().to_string(),
                current_path: f1.to_string_lossy().to_string(),
                status: "modified".into(),
                id3v2_version: None,
                fields: ZTagFields::default(),
                cover_mime: None,
                cover_file: None,
            }],
        };
        write_manifest_atomic(&crash_dir.join("manifest.json"), &crash_manifest).unwrap();

        let pending = list_pending_recovery_internal(&backups);
        assert!(pending.interrupted_batches.iter().any(|b| b.backup_id == crash_id));
        assert!(pending.orphan_temp_files.iter().any(|p| p.contains(".atz-tmp")));
        // L'orphelin ne doit PAS avoir été supprimé automatiquement
        assert!(orphan_tmp.exists(), "Un fichier temporaire orphelin ne doit jamais être supprimé automatiquement");

        // Restauration de l'opération interrompue
        let recovered = restore_backup_internal(crash_id, &backups).unwrap();
        assert!(recovered[0].ok);
        assert_eq!(read_tag_record(&f1).fields.title, "");

        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn locked_file_is_rejected_without_corrupting_original_or_leaving_temp_files() {
        use std::os::windows::fs::OpenOptionsExt;

        let dir = std::env::temp_dir().join(format!("ztag-locked-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("locked.wav");
        let wav_bytes = make_test_wav(&[10, 20, 30, 40]);
        fs::write(&file, &wav_bytes).unwrap();

        // Ouvre le fichier avec un verrou exclusif (share_mode = 0)
        let _lock = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .share_mode(0)
            .open(&file)
            .unwrap();

        let err = write_single_file_atomic(
            &file,
            &ZTagFields { title: "Locked".into(), ..Default::default() },
            &ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
            None,
            true,
        );
        assert!(err.is_err(), "Un fichier verrouillé doit être refusé proprement");

        drop(_lock);
        assert_eq!(fs::read(&file).unwrap(), wav_bytes, "Le fichier original doit rester intact");
        let left_tmp = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .any(|e| e.file_name().to_string_lossy().contains(".atz-"));
        assert!(!left_tmp, "Aucun fichier temporaire ne doit subsister");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_wma_corrupt_and_readonly_files_without_leaving_temp_files() {
        let dir = std::env::temp_dir().join(format!("ztag-test-err-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        let wma = dir.join("old.wma");
        fs::write(&wma, b"not-a-wma").unwrap();
        assert!(!read_tag_record(&wma).writable);
        assert!(write_single_file_atomic(
            &wma,
            &ZTagFields::default(),
            &ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
            None,
            true
        )
        .is_err());

        let bad = dir.join("corrupt.mp3");
        fs::write(&bad, b"garbage-bytes-12345").unwrap();
        assert!(write_single_file_atomic(
            &bad,
            &ZTagFields { title: "X".into(), ..Default::default() },
            &ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
            None,
            true
        )
        .is_err());
        assert_eq!(fs::read(&bad).unwrap(), b"garbage-bytes-12345");
        let left_tmp = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .any(|e| e.file_name().to_string_lossy().contains(".atz-tmp"));
        assert!(!left_tmp);

        let ro = dir.join("readonly.wav");
        fs::write(&ro, make_test_wav(&[0, 100, -100, 0])).unwrap();
        let mut perms = fs::metadata(&ro).unwrap().permissions();
        perms.set_readonly(true);
        fs::set_permissions(&ro, perms).unwrap();
        assert!(write_single_file_atomic(
            &ro,
            &ZTagFields { title: "Blocked".into(), ..Default::default() },
            &ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
            None,
            true
        )
        .is_err());

        let mut perms2 = fs::metadata(&ro).unwrap().permissions();
        perms2.set_readonly(false);
        let _ = fs::set_permissions(&ro, perms2);
        let _ = fs::remove_dir_all(&dir);
    }

    fn ogg_crc32(data: &[u8]) -> u32 {
        let mut crc = 0u32;
        for &byte in data {
            crc ^= (byte as u32) << 24;
            for _ in 0..8 {
                if (crc & 0x8000_0000) != 0 {
                    crc = (crc << 1) ^ 0x04c1_1db7;
                } else {
                    crc <<= 1;
                }
            }
        }
        crc
    }

    fn make_ogg_page(header_type: u8, granule: u64, serial: u32, seq: u32, packet: &[u8]) -> Vec<u8> {
        let mut segments = Vec::new();
        let mut rem = packet.len();
        loop {
            if rem >= 255 {
                segments.push(255u8);
                rem -= 255;
            } else {
                segments.push(rem as u8);
                break;
            }
        }
        let mut page = Vec::with_capacity(27 + segments.len() + packet.len());
        page.extend_from_slice(b"OggS");
        page.push(0); // version
        page.push(header_type);
        page.extend_from_slice(&granule.to_le_bytes());
        page.extend_from_slice(&serial.to_le_bytes());
        page.extend_from_slice(&seq.to_le_bytes());
        page.extend_from_slice(&0u32.to_le_bytes()); // CRC placeholder
        page.push(segments.len() as u8);
        page.extend_from_slice(&segments);
        page.extend_from_slice(packet);
        let crc = ogg_crc32(&page);
        page[22..26].copy_from_slice(&crc.to_le_bytes());
        page
    }

    /// Construit un conteneur Ogg Opus conforme RFC 7845 minimal (OpusHead + OpusTags + paquet audio).
    fn make_test_opus() -> Vec<u8> {
        let mut head = Vec::new();
        head.extend_from_slice(b"OpusHead");
        head.push(1); // version
        head.push(2); // stereo
        head.extend_from_slice(&312u16.to_le_bytes()); // pre_skip
        head.extend_from_slice(&48000u32.to_le_bytes()); // input sample rate
        head.extend_from_slice(&0i16.to_le_bytes()); // output gain
        head.push(0); // mapping family 0

        let mut tags = Vec::new();
        tags.extend_from_slice(b"OpusTags");
        let vendor = b"libopus-test";
        tags.extend_from_slice(&(vendor.len() as u32).to_le_bytes());
        tags.extend_from_slice(vendor);
        tags.extend_from_slice(&0u32.to_le_bytes()); // 0 user comments

        let audio_pkt: &[u8] = &[0xfc, 0xff, 0xfe, 0x11, 0x22, 0x33, 0x44, 0x55];

        let mut out = Vec::new();
        out.extend_from_slice(&make_ogg_page(0x02, 0, 0x1234_5678, 0, &head));
        out.extend_from_slice(&make_ogg_page(0x00, 0, 0x1234_5678, 1, &tags));
        out.extend_from_slice(&make_ogg_page(0x04, 48000 + 312, 0x1234_5678, 2, audio_pkt));
        out
    }

    fn extract_ogg_opus_audio_packets(bytes: &[u8]) -> Vec<u8> {
        let mut pos = 0usize;
        let mut packets: Vec<Vec<u8>> = Vec::new();
        let mut current = Vec::new();
        while pos + 27 <= bytes.len() {
            assert_eq!(&bytes[pos..pos + 4], b"OggS", "Page OggS Opus invalide");
            let num_segs = bytes[pos + 26] as usize;
            let lacing = &bytes[pos + 27..pos + 27 + num_segs];
            let mut body_pos = pos + 27 + num_segs;
            for &seg_len in lacing {
                let sl = seg_len as usize;
                current.extend_from_slice(&bytes[body_pos..body_pos + sl]);
                body_pos += sl;
                if seg_len < 255 {
                    packets.push(std::mem::take(&mut current));
                }
            }
            pos = body_pos;
        }
        assert!(packets.len() > 2, "Paquets audio Opus introuvables");
        let mut audio = Vec::new();
        for pkt in &packets[2..] {
            audio.extend_from_slice(pkt);
        }
        audio
    }

    /// Construit un fichier Monkey's Audio (APE v3.990) minimal valide pour tester les tags APEv2.
    fn make_test_ape() -> Vec<u8> {
        let audio_payload = vec![0xa5u8; 64];
        let mut b = Vec::new();
        // Descriptor (52 bytes)
        b.extend_from_slice(b"MAC ");
        b.extend_from_slice(&3990u16.to_le_bytes()); // version >= 3980
        b.extend_from_slice(&0u16.to_le_bytes()); // padding
        b.extend_from_slice(&52u32.to_le_bytes()); // descriptor_len
        b.extend_from_slice(&24u32.to_le_bytes()); // header_len
        b.extend_from_slice(&0u32.to_le_bytes()); // seektable_len
        b.extend_from_slice(&0u32.to_le_bytes()); // wavheader_len
        b.extend_from_slice(&(audio_payload.len() as u32).to_le_bytes()); // audiodata_len
        b.extend_from_slice(&0u32.to_le_bytes()); // audiodata_high
        b.extend_from_slice(&0u32.to_le_bytes()); // wavtail_len
        b.extend_from_slice(&[0u8; 16]); // md5
        assert_eq!(b.len(), 52);
        // Header (24 bytes)
        b.extend_from_slice(&2000u16.to_le_bytes()); // compression_type
        b.extend_from_slice(&0u16.to_le_bytes()); // format_flags
        b.extend_from_slice(&73728u32.to_le_bytes()); // blocks_per_frame
        b.extend_from_slice(&44100u32.to_le_bytes()); // final_frame_blocks (1.0s)
        b.extend_from_slice(&1u32.to_le_bytes()); // total_frames
        b.extend_from_slice(&16u16.to_le_bytes()); // bit_depth
        b.extend_from_slice(&2u16.to_le_bytes()); // channels
        b.extend_from_slice(&44100u32.to_le_bytes()); // sample_rate
        assert_eq!(b.len(), 76);
        b.extend_from_slice(&audio_payload);
        b
    }

    fn extract_ape_audio_stream(bytes: &[u8]) -> Vec<u8> {
        let end = bytes
            .windows(8)
            .position(|w| w == b"APETAGEX")
            .unwrap_or(bytes.len());
        bytes[..end].to_vec()
    }

    #[test]
    fn opus_and_ape_full_metadata_and_cover_lifecycle() {
        let cases: &[(&str, Vec<u8>, fn(&[u8]) -> Vec<u8>, u32)] = &[
            ("opus", make_test_opus(), extract_ogg_opus_audio_packets, 48000),
            ("ape", make_test_ape(), extract_ape_audio_stream, 44100),
        ];

        for (ext, fixture, extract_audio, expected_sr) in cases {
            let dir = std::env::temp_dir().join(format!("ztag-ext-{}-{}", ext, Uuid::new_v4()));
            fs::create_dir_all(&dir).unwrap();
            let file = dir.join(format!("sample.{ext}"));
            fs::write(&file, fixture).unwrap();

            let hash_before = sha256(&extract_audio(fixture));

            // 0. Propriétés audio initiales
            let rec0 = read_tag_record(&file);
            assert!(rec0.error.is_none(), "[{ext}] Erreur lecture initiale : {:?}", rec0.error);
            assert!(rec0.writable, "[{ext}] Doit être inscriptible");
            assert_eq!(rec0.sample_rate, Some(*expected_sr), "[{ext}] sample_rate");
            assert_eq!(rec0.channels, Some(2), "[{ext}] channels");
            assert!(rec0.duration_secs > 0.5, "[{ext}] duration : {}", rec0.duration_secs);

            // 1. Ajout complet + pochette PNG
            let f1 = ZTagFields {
                title: format!("Titre {ext}"),
                artist: "ZONYX Studio".into(),
                album: "Validation Lofty 0.26".into(),
                album_artist: "ZONYX".into(),
                track_number: Some(3),
                track_total: Some(10),
                disc_number: Some(1),
                disc_total: Some(2),
                year: Some(2026),
                genre: "Ambient".into(),
                composer: "Audio ToolZ".into(),
                comment: "Commentaire complet".into(),
                lyrics: "Paroles ligne 1\nParoles ligne 2".into(),
                custom_fields: vec![
                    ZTagCustomField { key: "LABEL".into(), value: "ATZ".into() },
                    ZTagCustomField { key: "ATZ_MOOD".into(), value: "Deep".into() },
                ],
            };
            write_single_file_atomic(
                &file,
                &f1,
                &ZTagCoverAction {
                    action: "set".into(),
                    mime: Some("image/png".into()),
                    base64: Some(encode_base64(TINY_PNG)),
                },
                None,
                true,
            )
            .unwrap();

            let b1 = fs::read(&file).unwrap();
            assert_eq!(sha256(&extract_audio(&b1)), hash_before, "[{ext}] Audio modifié après ajout");
            let rec1 = read_tag_record(&file);
            assert_eq!(rec1.fields.title, format!("Titre {ext}"));
            assert_eq!(rec1.fields.artist, "ZONYX Studio");
            assert_eq!(rec1.fields.album, "Validation Lofty 0.26");
            assert_eq!(rec1.fields.album_artist, "ZONYX");
            assert_eq!(rec1.fields.track_number, Some(3));
            assert_eq!(rec1.fields.track_total, Some(10));
            assert_eq!(rec1.fields.disc_number, Some(1));
            assert_eq!(rec1.fields.disc_total, Some(2));
            assert_eq!(rec1.fields.year, Some(2026));
            assert_eq!(rec1.fields.genre, "Ambient");
            assert_eq!(rec1.fields.composer, "Audio ToolZ");
            assert_eq!(rec1.fields.comment, "Commentaire complet");
            assert_eq!(rec1.fields.lyrics, "Paroles ligne 1\nParoles ligne 2");
            assert!(rec1.fields.custom_fields.iter().any(|c| c.key.eq_ignore_ascii_case("LABEL") && c.value == "ATZ"));
            assert!(rec1.fields.custom_fields.iter().any(|c| c.key.eq_ignore_ascii_case("ATZ_MOOD") && c.value == "Deep"));
            assert_eq!(rec1.cover.as_ref().map(|c| c.mime.as_str()), Some("image/png"));

            // 2. Modification + remplacement pochette JPEG
            let f2 = ZTagFields {
                title: format!("Édité {ext}"),
                year: Some(2025),
                lyrics: "Paroles éditées".into(),
                custom_fields: vec![ZTagCustomField { key: "STUDIO".into(), value: "ZONYX".into() }],
                ..f1.clone()
            };
            write_single_file_atomic(
                &file,
                &f2,
                &ZTagCoverAction {
                    action: "set".into(),
                    mime: Some("image/jpeg".into()),
                    base64: Some(encode_base64(TINY_JPEG)),
                },
                None,
                true,
            )
            .unwrap();

            let b2 = fs::read(&file).unwrap();
            assert_eq!(sha256(&extract_audio(&b2)), hash_before, "[{ext}] Audio modifié après édition");
            let rec2 = read_tag_record(&file);
            assert_eq!(rec2.fields.title, format!("Édité {ext}"));
            assert_eq!(rec2.fields.year, Some(2025));
            assert_eq!(rec2.fields.lyrics, "Paroles éditées");
            assert!(rec2.fields.custom_fields.iter().any(|c| c.key.eq_ignore_ascii_case("STUDIO") && c.value == "ZONYX"));
            assert!(!rec2.fields.custom_fields.iter().any(|c| c.key.eq_ignore_ascii_case("ATZ_MOOD")));
            assert_eq!(rec2.cover.as_ref().map(|c| c.mime.as_str()), Some("image/jpeg"));

            // 3. Suppression complète + suppression pochette
            write_single_file_atomic(
                &file,
                &ZTagFields::default(),
                &ZTagCoverAction { action: "remove".into(), mime: None, base64: None },
                None,
                true,
            )
            .unwrap();

            let b3 = fs::read(&file).unwrap();
            assert_eq!(sha256(&extract_audio(&b3)), hash_before, "[{ext}] Audio modifié après suppression");
            let rec3 = read_tag_record(&file);
            assert_eq!(rec3.fields.title, "");
            assert_eq!(rec3.fields.lyrics, "");
            assert_eq!(rec3.fields.year, None);
            assert!(rec3.fields.custom_fields.is_empty(), "[{ext}] custom_fields restants : {:?}", rec3.fields.custom_fields);
            assert!(rec3.cover.is_none(), "[{ext}] pochette restante après suppression");

            let _ = fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn flac_large_cover_replace_and_remove_preserves_audio_and_untouched_tags() {
        let dir = std::env::temp_dir().join(format!("ztag-flac-shrink-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("shrink.flac");
        fs::write(&file, SAMPLE_FLAC).unwrap();

        let hash_before = sha256(&extract_flac_audio_frames(SAMPLE_FLAC));
        let pcm_before = decode_pcm_symphonia(SAMPLE_FLAC);

        // Pré-injecte EncoderSoftware + ReplayGainTrackGain non gérés par Z-Tag
        {
            let mut tagged = Probe::open(&file).unwrap().read().unwrap();
            let pt = tagged.primary_tag_type();
            if tagged.tag(pt).is_none() {
                tagged.insert_tag(Tag::new(pt));
            }
            let tag = tagged.tag_mut(pt).unwrap();
            tag.insert_text(ItemKey::EncoderSoftware, "ATZ-FLAC-ENC".into());
            tag.insert_text(ItemKey::ReplayGainTrackGain, "-6.50 dB".into());
            tagged.save_to_path(&file, WriteOptions::new()).unwrap();
        }

        // Grosse pochette PNG (~20 Ko : en-tête PNG valide + bloc de données) pour stresser le rétrécissement FLAC
        let mut large_png = TINY_PNG.to_vec();
        large_png.extend(std::iter::repeat(0x42u8).take(20 * 1024));

        let f1 = ZTagFields {
            title: "FLAC Gros Cover".into(),
            artist: "ZONYX".into(),
            year: Some(2026),
            lyrics: "Paroles FLAC".into(),
            custom_fields: vec![ZTagCustomField { key: "STUDIO".into(), value: "ATZ".into() }],
            ..Default::default()
        };
        write_single_file_atomic(
            &file,
            &f1,
            &ZTagCoverAction {
                action: "set".into(),
                mime: Some("image/png".into()),
                base64: Some(encode_base64(&large_png)),
            },
            None,
            true,
        )
        .unwrap();
        let size_with_large_cover = fs::metadata(&file).unwrap().len();
        assert!(size_with_large_cover > (SAMPLE_FLAC.len() as u64) + 18_000);

        // 1. Remplacement par une petite pochette JPEG (rétrécissement fort du bloc métadonnées FLAC)
        write_single_file_atomic(
            &file,
            &f1,
            &ZTagCoverAction {
                action: "set".into(),
                mime: Some("image/jpeg".into()),
                base64: Some(encode_base64(TINY_JPEG)),
            },
            None,
            true,
        )
        .unwrap();

        let b_mid = fs::read(&file).unwrap();
        assert_eq!(sha256(&extract_flac_audio_frames(&b_mid)), hash_before);
        assert_eq!(decode_pcm_symphonia(&b_mid), pcm_before);
        let rec_mid = read_tag_record(&file);
        assert_eq!(rec_mid.cover.as_ref().map(|c| c.mime.as_str()), Some("image/jpeg"));
        assert_eq!(rec_mid.fields.lyrics, "Paroles FLAC");

        // 2. Suppression complète de la pochette (second rétrécissement FLAC)
        write_single_file_atomic(
            &file,
            &f1,
            &ZTagCoverAction { action: "remove".into(), mime: None, base64: None },
            None,
            true,
        )
        .unwrap();

        let b_end = fs::read(&file).unwrap();
        assert_eq!(sha256(&extract_flac_audio_frames(&b_end)), hash_before);
        assert_eq!(decode_pcm_symphonia(&b_end), pcm_before);
        let rec_end = read_tag_record(&file);
        assert!(rec_end.cover.is_none());
        assert_eq!(rec_end.fields.title, "FLAC Gros Cover");
        assert!(rec_end.fields.custom_fields.iter().any(|c| c.key == "STUDIO" && c.value == "ATZ"));

        // Vérifie la conservation des champs techniques non modifiés (EncoderSoftware & ReplayGain)
        let tagged_end = Probe::open(&file).unwrap().read().unwrap();
        let tag_end = tagged_end.primary_tag().unwrap();
        assert_eq!(tag_end.get_string(ItemKey::EncoderSoftware), Some("ATZ-FLAC-ENC"));
        assert_eq!(tag_end.get_string(ItemKey::ReplayGainTrackGain), Some("-6.50 dB"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn preserves_untouched_unknown_fields_full_dates_and_secondary_covers() {
        use lofty::id3::v2::PrivateFrame;
        use lofty::mp4::DataType;

        let dir = std::env::temp_dir().join(format!("ztag-preserve-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        // --- A. MP3 ID3v2.4 & ID3v2.3 : trame PRIV inconnue, EncoderSoftware, date complète, CoverBack ---
        for (label, use_v23) in [("v24", false), ("v23", true)] {
            let mp3 = dir.join(format!("preserve_{label}.mp3"));
            fs::write(&mp3, SAMPLE_MP3).unwrap();
            let hash_before = sha256(&extract_mp3_audio_frames(SAMPLE_MP3));
            let pcm_before = decode_pcm_symphonia(SAMPLE_MP3);

            {
                let mut tagged = Probe::open(&mp3).unwrap().read().unwrap();
                let mut id3 = Id3v2Tag::new();
                id3.insert(Frame::Private(PrivateFrame::new(
                    "com.audiotoolz.private",
                    vec![1, 2, 3, 4],
                )));
                let mut tag = Tag::from(id3);
                tag.insert_text(ItemKey::EncoderSoftware, "LAME-ATZ".into());
                tag.set_date(Timestamp {
                    year: 2024,
                    month: Some(6),
                    day: Some(15),
                    ..Default::default()
                });
                tag.push_picture(
                    Picture::unchecked(TINY_JPEG.to_vec())
                        .pic_type(PictureType::CoverBack)
                        .mime_type(MimeType::Jpeg)
                        .description("Back")
                        .build(),
                );
                tagged.insert_tag(tag);
                let opts = if use_v23 { WriteOptions::new().use_id3v23(true) } else { WriteOptions::new() };
                tagged.save_to_path(&mp3, opts).unwrap();
            }

            let fields = ZTagFields {
                title: format!("MP3 {label}"),
                year: Some(2024), // même année -> la date complète 2024-06-15 doit rester intacte !
                lyrics: "Paroles ID3v2 USLT".into(),
                custom_fields: vec![ZTagCustomField { key: "ATZ_CUSTOM".into(), value: "OK".into() }],
                ..Default::default()
            };
            write_single_file_atomic(
                &mp3,
                &fields,
                &ZTagCoverAction {
                    action: "set".into(),
                    mime: Some("image/png".into()),
                    base64: Some(encode_base64(TINY_PNG)),
                },
                None,
                use_v23,
            )
            .unwrap();

            let bytes_after = fs::read(&mp3).unwrap();
            assert_eq!(sha256(&extract_mp3_audio_frames(&bytes_after)), hash_before);
            assert_eq!(decode_pcm_symphonia(&bytes_after), pcm_before);

            let tagged_after = Probe::open(&mp3).unwrap().read().unwrap();
            let tag_after = tagged_after.primary_tag().unwrap();
            // En ID3v2, la trame TSSE est mappée vers EncoderSettings | EncoderSoftware (priorité EncoderSettings à la relecture).
            assert_eq!(
                tag_after
                    .get_string(ItemKey::EncoderSettings)
                    .or_else(|| tag_after.get_string(ItemKey::EncoderSoftware)),
                Some("LAME-ATZ")
            );
            let dt = tag_after.date().expect("Date attendue après édition MP3");
            assert_eq!(dt.year, 2024);
            if !use_v23 {
                assert_eq!((dt.month, dt.day), (Some(6), Some(15)), "Date complète ID3v2.4 tronquée !");
            }
            assert!(
                tag_after.pictures().iter().any(|p| p.pic_type() == PictureType::CoverFront),
                "CoverFront manquante ({label})"
            );
            assert!(
                tag_after.pictures().iter().any(|p| p.pic_type() == PictureType::CoverBack),
                "CoverBack existante perdue ({label})"
            );
            let id3_after = Id3v2Tag::from(tag_after.clone());
            let has_priv = (&id3_after).into_iter().any(|f| {
                matches!(f, Frame::Private(pf) if pf.owner == "com.audiotoolz.private" && pf.private_data.as_ref() == [1, 2, 3, 4])
            });
            assert!(has_priv, "Trame PRIV inconnue perdue ({label})");
        }

        // --- B. M4A/MP4 : atome binaire inconnu + EncoderSoftware préservés ---
        {
            let m4a = dir.join("preserve.m4a");
            fs::write(&m4a, SAMPLE_M4A).unwrap();
            let hash_before = sha256(&extract_mp4_mdat_payload(SAMPLE_M4A));
            let pcm_before = decode_pcm_symphonia(SAMPLE_M4A);

            {
                let mut tagged = Probe::open(&m4a).unwrap().read().unwrap();
                let mut ilst = Ilst::new();
                ilst.insert(Atom::new(
                    AtomIdent::Freeform {
                        mean: Cow::Borrowed("com.audiotoolz.bin"),
                        name: Cow::Borrowed("RAW"),
                    },
                    AtomData::Unknown {
                        code: DataType::Reserved,
                        data: vec![0xde, 0xad, 0xbe, 0xef],
                    },
                ));
                let mut tag = Tag::from(ilst);
                tag.insert_text(ItemKey::EncoderSoftware, "MP4-ATZ".into());
                tagged.insert_tag(tag);
                tagged.save_to_path(&m4a, WriteOptions::new()).unwrap();
            }

            write_single_file_atomic(
                &m4a,
                &ZTagFields {
                    title: "MP4 Preserve".into(),
                    custom_fields: vec![ZTagCustomField { key: "ATZ_KEY".into(), value: "VAL".into() }],
                    ..Default::default()
                },
                &ZTagCoverAction {
                    action: "set".into(),
                    mime: Some("image/png".into()),
                    base64: Some(encode_base64(TINY_PNG)),
                },
                None,
                true,
            )
            .unwrap();

            let bytes_after = fs::read(&m4a).unwrap();
            assert_eq!(sha256(&extract_mp4_mdat_payload(&bytes_after)), hash_before);
            assert_eq!(decode_pcm_symphonia(&bytes_after), pcm_before);

            let tagged_after = Probe::open(&m4a).unwrap().read().unwrap();
            let tag_after = tagged_after.primary_tag().unwrap();
            assert_eq!(tag_after.get_string(ItemKey::EncoderSoftware), Some("MP4-ATZ"));
            let ilst_after = Ilst::from(tag_after.clone());
            let has_bin = (&ilst_after).into_iter().any(|a| {
                matches!(
                    a.ident(),
                    AtomIdent::Freeform { mean, name } if mean == "com.audiotoolz.bin" && name == "RAW"
                ) && a.data().any(|d| matches!(d, AtomData::Unknown { data, .. } if data == &[0xde, 0xad, 0xbe, 0xef]))
            });
            assert!(has_bin, "Atome binaire MP4 inconnu perdu");
        }

        // --- C. APE : item binaire inconnu + EncoderSoftware préservés ---
        {
            let ape = dir.join("preserve.ape");
            fs::write(&ape, make_test_ape()).unwrap();
            {
                let mut tagged = Probe::open(&ape).unwrap().read().unwrap();
                let mut ape_tag = ApeTag::new();
                ape_tag.insert(ApeItem::new("ATZ_BIN".into(), ItemValue::Binary(vec![9, 8, 7, 6])).unwrap());
                let mut tag = Tag::from(ape_tag);
                tag.insert_text(ItemKey::EncodedBy, "APE-ATZ".into());
                tagged.insert_tag(tag);
                tagged.save_to_path(&ape, WriteOptions::new()).unwrap();
            }

            write_single_file_atomic(
                &ape,
                &ZTagFields {
                    title: "APE Preserve".into(),
                    custom_fields: vec![ZTagCustomField { key: "ATZ_KEY".into(), value: "VAL".into() }],
                    ..Default::default()
                },
                &ZTagCoverAction { action: "keep".into(), mime: None, base64: None },
                None,
                true,
            )
            .unwrap();

            let tagged_after = Probe::open(&ape).unwrap().read().unwrap();
            let tag_after = tagged_after.primary_tag().unwrap();
            assert_eq!(tag_after.get_string(ItemKey::EncodedBy), Some("APE-ATZ"));
            let ape_after = ApeTag::from(tag_after.clone());
            let has_bin = (&ape_after).into_iter().any(|it| {
                it.key() == "ATZ_BIN" && matches!(it.value(), ItemValue::Binary(b) if b == &[9, 8, 7, 6])
            });
            assert!(has_bin, "Item binaire APE inconnu perdu");
        }

        let _ = fs::remove_dir_all(&dir);
    }
}
