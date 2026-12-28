#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use uuid::Uuid;

const MAX_RECENT_FILES: usize = 10;
const TOKEN_TTL_SECS: u64 = 300;
const COMMUNITY_URL: &str = "https://t.me/Audio_ToolZ";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RecentFile {
    id: String,
    name: String,
    path: String,
}

#[derive(Debug, Serialize)]
struct DesktopAudioFile {
    token: String,
    name: String,
    path: String,
    data: Vec<u8>,
}

struct PendingEntry {
    path: String,
    created: Instant,
}

struct AppState {
    recent_store_path: PathBuf,
    pending: Mutex<HashMap<String, PendingEntry>>,
    recent_lock: Mutex<()>,
    close_guard: AtomicBool,
}

fn resolve_portable_user_data() -> PathBuf {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| PathBuf::from("."));
    let portable_dir = exe_dir.join("user-data");
    let probe = portable_dir.join(".write-check");
    if fs::create_dir_all(&portable_dir).is_ok() && fs::write(&probe, b"").is_ok() {
        let _ = fs::remove_file(&probe);
        return portable_dir.join("recent-files.json");
    }
    let fallback_base = std::env::var_os("LOCALAPPDATA")
        .or_else(|| std::env::var_os("XDG_DATA_HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let fallback_dir = fallback_base.join("Audio ToolZ").join("user-data");
    let _ = fs::create_dir_all(&fallback_dir);
    fallback_dir.join("recent-files.json")
}

fn read_recent_list(store_path: &Path) -> Vec<RecentFile> {
    let Ok(raw) = fs::read_to_string(store_path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<RecentFile>>(&raw).unwrap_or_default()
}

fn write_recent_list(store_path: &Path, items: &[RecentFile]) {
    if let Some(parent) = store_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(items) {
        let _ = fs::write(store_path, json);
    }
}

fn remember_path(state: &AppState, raw_path: &str) {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return;
    }
    let _guard = state.recent_lock.lock().unwrap();
    let mut items = read_recent_list(&state.recent_store_path);
    items.retain(|item| !item.path.eq_ignore_ascii_case(trimmed));
    let name = Path::new(trimmed)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| trimmed.to_string());
    items.insert(
        0,
        RecentFile {
            id: Uuid::new_v4().to_string(),
            name,
            path: trimmed.to_string(),
        },
    );
    items.truncate(MAX_RECENT_FILES);
    write_recent_list(&state.recent_store_path, &items);
}

fn build_payload(state: &AppState, file_path: &Path) -> Result<DesktopAudioFile, String> {
    let data = fs::read(file_path)
        .map_err(|e| format!("Impossible de lire le fichier ({e}). Il a peut-être été déplacé ou supprimé."))?;
    let name = file_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "audio.wav".to_string());
    let token = Uuid::new_v4().to_string();

    let mut pending = state.pending.lock().unwrap();
    let now = Instant::now();
    pending.retain(|_, v| now.duration_since(v.created) < Duration::from_secs(TOKEN_TTL_SECS));
    if pending.len() >= 100 {
        if let Some(first_key) = pending.keys().next().cloned() {
            pending.remove(&first_key);
        }
    }
    let path_str = file_path.to_string_lossy().to_string();
    pending.insert(
        token.clone(),
        PendingEntry {
            path: path_str.clone(),
            created: now,
        },
    );
    Ok(DesktopAudioFile { token, name, path: path_str, data })
}

#[tauri::command]
fn save_audio_file(path: String, data: Vec<u8>) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Chemin de fichier vide.".to_string());
    }
    fs::write(trimmed, &data).map_err(|e| format!("Impossible d'enregistrer le fichier ({e})."))
}

#[tauri::command]
fn get_recent_files(state: State<AppState>) -> Vec<RecentFile> {
    let _guard = state.recent_lock.lock().unwrap();
    read_recent_list(&state.recent_store_path)
}

#[tauri::command]
fn clear_recent_files(state: State<AppState>) {
    let _guard = state.recent_lock.lock().unwrap();
    write_recent_list(&state.recent_store_path, &[]);
}

#[tauri::command]
fn remember_file(state: State<AppState>, path: String) {
    remember_path(&state, &path);
}

#[tauri::command]
fn confirm_opened(state: State<AppState>, token: String) -> Result<(), String> {
    let entry = {
        let mut pending = state.pending.lock().unwrap();
        pending.remove(&token)
    };
    let Some(entry) = entry else {
        return Err("Ouverture expirée.".to_string());
    };
    if entry.created.elapsed() > Duration::from_secs(TOKEN_TTL_SECS) {
        return Err("Ouverture expirée.".to_string());
    }
    remember_path(&state, &entry.path);
    Ok(())
}

#[tauri::command]
fn open_recent(state: State<AppState>, id: String) -> Result<DesktopAudioFile, String> {
    let path_str = {
        let _guard = state.recent_lock.lock().unwrap();
        read_recent_list(&state.recent_store_path)
            .into_iter()
            .find(|item| item.id == id)
            .map(|item| item.path)
    };
    let Some(path_str) = path_str else {
        return Err("Fichier absent de la liste.".to_string());
    };
    build_payload(&state, Path::new(&path_str))
}

#[tauri::command]
async fn pick_audio_files(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<DesktopAudioFile>, String> {
    let last_dir = {
        let _guard = state.recent_lock.lock().unwrap();
        read_recent_list(&state.recent_store_path)
            .into_iter()
            .find_map(|item| {
                let p = Path::new(&item.path).parent()?.to_path_buf();
                if p.is_dir() { Some(p) } else { None }
            })
    };

    let (tx, rx) = std::sync::mpsc::channel();
    let mut dialog = app
        .dialog()
        .file()
        .set_title("Ouvrir un fichier audio")
        .add_filter("Audio et video", &["wav", "mp3", "flac", "ogg", "oga", "opus", "m4a", "mp4", "aac", "aif", "aiff", "caf", "mka", "mkv", "webm"]);
    if let Some(dir) = last_dir {
        dialog = dialog.set_directory(dir);
    }
    dialog.pick_files(move |paths| {
        let _ = tx.send(paths);
    });

    let picked = rx.recv().map_err(|_| "Sélection annulée.".to_string())?;
    let Some(paths) = picked else {
        return Ok(Vec::new());
    };

    let mut out = Vec::new();
    for fp in paths {
        if let Ok(path_buf) = fp.into_path() {
            out.push(build_payload(&state, &path_buf)?);
        }
    }
    Ok(out)
}

#[tauri::command]
fn open_community_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let target = url.trim_end_matches('/');
    if target != COMMUNITY_URL && target != "https://www.youtube.com/@AldenMagiX" && target != "https://github.com/x-R0b0T-x/Audio-ToolZ" && target != "https://www.paypal.com/ncp/payment/GAUJE54VM28T8" {
        return Err("URL externe non autorisée.".to_string());
    }
    app.opener()
        .open_url(target, None::<&str>)
        .map_err(|e| format!("Impossible d'ouvrir le navigateur : {e}"))
}

#[tauri::command]
fn set_close_guard(state: State<AppState>, active: bool) {
    state.close_guard.store(active, Ordering::SeqCst);
}

#[cfg(target_os = "windows")]
extern "system" {
    fn Beep(dwFreq: u32, dwDuration: u32) -> i32;
}

#[tauri::command]
async fn system_beep(freq: u32, duration_ms: u32) {
    let f = freq.clamp(120, 8000);
    let d = duration_ms.clamp(30, 1500);
    #[cfg(target_os = "windows")]
    {
        let _ = tauri::async_runtime::spawn_blocking(move || unsafe {
            Beep(f, d);
        })
        .await;
    }
}

#[tauri::command]
async fn synthesize_zonyx_voice(text: String, lang: String) -> Result<tauri::ipc::Response, String> {
    let clean = text
        .replace("ZØNYX", "Zonix")
        .replace("zønyx", "Zonix")
        .replace('Ø', "O")
        .replace('ø', "o")
        .trim()
        .to_string();
    if clean.is_empty() {
        return Err("Texte vide".into());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let prefix = if lang.to_lowercase().starts_with("en") { "en" } else { "fr" };
        let wav = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<u8>, String> {
            let tmp = std::env::temp_dir().join(format!("zonyx_tts_{}.wav", Uuid::new_v4()));
            let tmp_str = tmp.to_string_lossy().to_string();
            let script = r#"
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$pref = $env:ZONYX_TTS_LANG
$voices = $s.GetInstalledVoices() | Where-Object { $_.Enabled }
$v = $voices | Where-Object { $_.VoiceInfo.Culture.Name.ToLower().StartsWith($pref) -and $_.VoiceInfo.Gender -eq 'Male' } | Select-Object -First 1
if (-not $v) { $v = $voices | Where-Object { $_.VoiceInfo.Culture.Name.ToLower().StartsWith($pref) } | Select-Object -First 1 }
if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }
$s.Rate = 1
$s.Volume = 100
$s.SetOutputToWaveFile($env:ZONYX_TTS_OUT)
$s.Speak($env:ZONYX_TTS_TEXT)
$s.Dispose()
"#;
            let status = std::process::Command::new("powershell.exe")
                .creation_flags(CREATE_NO_WINDOW)
                .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script])
                .env("ZONYX_TTS_TEXT", &clean)
                .env("ZONYX_TTS_LANG", prefix)
                .env("ZONYX_TTS_OUT", &tmp_str)
                .status()
                .map_err(|e| format!("TTS launch failed: {e}"))?;
            let bytes = fs::read(&tmp).map_err(|e| format!("TTS read failed: {e}"));
            let _ = fs::remove_file(&tmp);
            if !status.success() {
                return Err("TTS process failed".into());
            }
            bytes
        })
        .await
        .map_err(|e| e.to_string())??;
        return Ok(tauri::ipc::Response::new(wav));
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (clean, lang);
        Err("Native TTS is Windows-only".into())
    }
}

#[tauri::command]
fn set_window_theme_icon(window: tauri::Window, theme: String) {
    let bytes: &[u8] = match theme.as_str() {
        "foundry" => include_bytes!("../icons/theme-icons/foundry.rgba"),
        "candy" => include_bytes!("../icons/theme-icons/candy.rgba"),
        "dream" => include_bytes!("../icons/theme-icons/dream.rgba"),
        "metallic" => include_bytes!("../icons/theme-icons/metallic.rgba"),
        "matrix" => include_bytes!("../icons/theme-icons/matrix.rgba"),
        _ => include_bytes!("../icons/theme-icons/default.rgba"),
    };
    let _ = window.set_icon(tauri::image::Image::new_owned(bytes.to_vec(), 64, 64));
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

fn main() {
    let state = AppState {
        recent_store_path: resolve_portable_user_data(),
        pending: Mutex::new(HashMap::new()),
        recent_lock: Mutex::new(()),
        close_guard: AtomicBool::new(false),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(state)
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let guarded = window.state::<AppState>().close_guard.load(Ordering::SeqCst);
                if guarded {
                    api.prevent_close();
                    if let Some(view) = window.app_handle().get_webview_window(window.label()) {
                        let _ = view.eval("window.dispatchEvent(new CustomEvent('audio-toolz:close-requested'))");
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_recent_files,
            clear_recent_files,
            remember_file,
            confirm_opened,
            open_recent,
            pick_audio_files,
            save_audio_file,
            audio_fallback::decode_audio_fallback,
            configuration_scan::scan_configuration_section,
            open_community_url,
            set_close_guard,
            system_beep,
            synthesize_zonyx_voice,
            set_window_theme_icon,
            quit_app,
            cd_ripper::cd_list_drives,
            cd_ripper::cd_read_toc,
            cd_ripper::cd_rip_sector_range,
            cd_ripper::cd_eject_drive,
            cd_ripper::cd_pick_output_dir,
            cd_ripper::cd_write_file,
            cd_ripper::cd_read_file_bytes,
            tags::ztag_pick_files,
            tags::ztag_pick_folder,
            tags::ztag_read_file,
            tags::ztag_scan_folder,
            tags::ztag_write_batch,
            tags::ztag_cancel_batch,
            tags::ztag_restore_backup,
            tags::ztag_list_backups,
            tags::ztag_list_pending_recovery,
            tags::ztag_dismiss_recovery,
            splitter::zsplitter_pick_cue,
            splitter::zsplitter_pick_audio,
            splitter::zsplitter_pick_output_dir,
            splitter::zsplitter_probe_audio,
            splitter::zsplitter_read_cue_and_probe,
            splitter::zsplitter_execute,
            splitter::zsplitter_cancel
        ])
        .run(tauri::generate_context!())
        .expect("Erreur au démarrage d'Audio ToolZ");
}

mod audio_fallback;
mod cd_ripper;
mod configuration_scan;
mod splitter;
mod tags;
