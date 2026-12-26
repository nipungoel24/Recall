//! Local-first note attachment storage and native file/folder picker commands.
//!
//! All uploaded note attachments (images, audio, video, generic files) are stored
//! inside `<app_data_dir>/note-attachments/<scope>/<uuid>_<sanitized-name>` and
//! confined strictly through `crate::path_guard::resolve_within`.
//!
//! Linked folders are selected via the OS native folder picker and recorded in a
//! Rust-owned JSON registry (`folders.json`) keyed by UUID (`recall-folder://<uuid>`),
//! so the renderer can never pass arbitrary OS paths to open.

use crate::brand_paths::resolve_app_data_dir;
use crate::path_guard::resolve_within;
use log::{info as log_info, warn as log_warn};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Runtime};
use uuid::Uuid;

const ATTACHMENT_SCHEME: &str = "recall-attachment://";
const FOLDER_SCHEME: &str = "recall-folder://";
const ATTACHMENTS_SUBDIR: &str = "note-attachments";
const FOLDERS_REGISTRY_FILE: &str = "folders.json";
const MAX_ATTACHMENT_BYTES: usize = 100 * 1024 * 1024; // 100 MiB safety cap

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedNoteAttachment {
    pub attachment_ref: String,
    pub filename: String,
    pub mime_type: String,
    pub size_bytes: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadNoteAttachment {
    pub data_base64: String,
    pub mime_type: String,
    pub filename: String,
}

const B64_ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn encode_base64(input: &[u8]) -> String {
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(B64_ALPHABET[((triple >> 18) & 0x3F) as usize] as char);
        out.push(B64_ALPHABET[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(B64_ALPHABET[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(B64_ALPHABET[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let mut table = [255u8; 256];
    for (i, &b) in B64_ALPHABET.iter().enumerate() {
        table[b as usize] = i as u8;
    }

    let cleaned: Vec<u8> = input.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    if cleaned.len() % 4 != 0 {
        return Err("Invalid base64 payload length".to_string());
    }

    let mut out = Vec::with_capacity((cleaned.len() / 4) * 3);
    for chunk in cleaned.chunks_exact(4) {
        let a = table[chunk[0] as usize];
        let b = table[chunk[1] as usize];
        if a == 255 || b == 255 {
            return Err("Invalid base64 character".to_string());
        }
        let c_pad = chunk[2] == b'=';
        let d_pad = chunk[3] == b'=';
        let c = if c_pad { 0 } else { table[chunk[2] as usize] };
        let d = if d_pad { 0 } else { table[chunk[3] as usize] };
        if (!c_pad && c == 255) || (!d_pad && d == 255) {
            return Err("Invalid base64 character".to_string());
        }
        out.push((a << 2) | (b >> 4));
        if !c_pad {
            out.push((b << 4) | (c >> 2));
        }
        if !d_pad {
            out.push((c << 6) | d);
        }
    }
    Ok(out)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedNoteFolder {
    pub attachment_ref: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct FolderBookmark {
    path: String,
    name: String,
}

fn sanitize_scope(meeting_id: Option<&str>) -> String {
    let raw = meeting_id.unwrap_or("shared").trim();
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(80)
        .collect();
    if cleaned.is_empty() {
        "shared".to_string()
    } else {
        cleaned
    }
}

fn sanitize_filename(filename: &str) -> String {
    // Take only the final path component across both Windows and POSIX separators
    let leaf = filename
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("attachment")
        .trim();

    let mut cleaned: String = leaf
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ' ') {
                c
            } else {
                '_'
            }
        })
        .collect();

    cleaned = cleaned.trim_matches(['.', ' ']).to_string();
    if cleaned.is_empty() {
        return "attachment.bin".to_string();
    }
    if cleaned.len() > 120 {
        let ext = Path::new(&cleaned)
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| format!(".{}", e))
            .unwrap_or_default();
        let stem_max = 120usize.saturating_sub(ext.len());
        let stem: String = cleaned.chars().take(stem_max).collect();
        format!("{}{}", stem, ext)
    } else {
        cleaned
    }
}

fn infer_mime_type(filename: &str) -> &'static str {
    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        // Images
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "avif" => "image/avif",
        // Audio
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "ogg" | "oga" => "audio/ogg",
        "flac" => "audio/flac",
        "opus" => "audio/opus",
        "weba" => "audio/webm",
        // Video
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        // Common documents
        "pdf" => "application/pdf",
        "txt" => "text/plain; charset=utf-8",
        "md" => "text/markdown; charset=utf-8",
        "json" => "application/json",
        "csv" => "text/csv; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn attachments_root(app_data_dir: &Path) -> Result<PathBuf, String> {
    let root = app_data_dir.join(ATTACHMENTS_SUBDIR);
    fs::create_dir_all(&root)
        .map_err(|e| format!("Failed to create note attachments directory: {}", e))?;
    Ok(root)
}

fn validate_single_segment(seg: &str) -> Result<(), String> {
    if seg.is_empty()
        || seg == "."
        || seg == ".."
        || seg.contains('/')
        || seg.contains('\\')
        || seg.contains('\0')
        || seg.contains("..")
    {
        return Err("Invalid attachment reference".to_string());
    }
    Ok(())
}

fn save_attachment_in_dir(
    app_data_dir: &Path,
    meeting_id: Option<&str>,
    filename: &str,
    bytes: Vec<u8>,
) -> Result<SavedNoteAttachment, String> {
    if bytes.is_empty() {
        return Err("Cannot attach an empty file".to_string());
    }
    if bytes.len() > MAX_ATTACHMENT_BYTES {
        return Err(format!(
            "File is too large ({:.1} MB). Maximum attachment size is 100 MB.",
            bytes.len() as f64 / (1024.0 * 1024.0)
        ));
    }

    let root = attachments_root(app_data_dir)?;
    let scope = sanitize_scope(meeting_id);
    let safe_name = sanitize_filename(filename);
    let stored_name = format!("{}_{}", Uuid::new_v4().simple(), safe_name);

    let scope_dir = root.join(&scope);
    let confined_scope = resolve_within(&scope_dir, std::slice::from_ref(&root))?;
    fs::create_dir_all(&confined_scope)
        .map_err(|e| format!("Failed to create meeting attachments folder: {}", e))?;

    let target_path = confined_scope.join(&stored_name);
    let confined_target = resolve_within(&target_path, std::slice::from_ref(&root))?;

    fs::write(&confined_target, &bytes)
        .map_err(|e| format!("Failed to write attachment file: {}", e))?;

    let mime_type = infer_mime_type(&safe_name).to_string();
    let attachment_ref = format!("{}{}/{}", ATTACHMENT_SCHEME, scope, stored_name);

    Ok(SavedNoteAttachment {
        attachment_ref,
        filename: safe_name,
        mime_type,
        size_bytes: bytes.len(),
    })
}

fn resolve_attachment_path(
    app_data_dir: &Path,
    attachment_ref: &str,
) -> Result<(PathBuf, String), String> {
    let rest = attachment_ref
        .strip_prefix(ATTACHMENT_SCHEME)
        .ok_or_else(|| "Unsupported attachment reference scheme".to_string())?;

    let mut parts = rest.split('/');
    let scope = parts
        .next()
        .ok_or_else(|| "Missing attachment scope".to_string())?;
    let stored_name = parts
        .next()
        .ok_or_else(|| "Missing attachment filename".to_string())?;
    if parts.next().is_some() {
        return Err("Invalid attachment reference path".to_string());
    }

    validate_single_segment(scope)?;
    validate_single_segment(stored_name)?;

    let root = attachments_root(app_data_dir)?;
    let candidate = root.join(scope).join(stored_name);
    let confined = resolve_within(&candidate, std::slice::from_ref(&root))?;
    if !confined.is_file() {
        return Err("Attachment file not found".to_string());
    }

    // Strip the leading `<32-hex-uuid>_` prefix when presenting the display filename
    let display_name = stored_name
        .split_once('_')
        .map(|(_, rest_name)| rest_name.to_string())
        .unwrap_or_else(|| stored_name.to_string());

    Ok((confined, display_name))
}

fn read_attachment_in_dir(
    app_data_dir: &Path,
    attachment_ref: &str,
) -> Result<ReadNoteAttachment, String> {
    let (confined, display_name) = resolve_attachment_path(app_data_dir, attachment_ref)?;
    let bytes =
        fs::read(&confined).map_err(|e| format!("Failed to read attachment file: {}", e))?;
    let mime_type = infer_mime_type(&display_name).to_string();
    Ok(ReadNoteAttachment {
        data_base64: encode_base64(&bytes),
        mime_type,
        filename: display_name,
    })
}

fn load_folder_registry(root: &Path) -> HashMap<String, FolderBookmark> {
    let reg_path = root.join(FOLDERS_REGISTRY_FILE);
    match fs::read_to_string(&reg_path) {
        Ok(raw) => serde_json::from_str(&raw).unwrap_or_default(),
        Err(_) => HashMap::new(),
    }
}

fn save_folder_registry(
    root: &Path,
    registry: &HashMap<String, FolderBookmark>,
) -> Result<(), String> {
    let reg_path = root.join(FOLDERS_REGISTRY_FILE);
    let confined = resolve_within(&reg_path, std::slice::from_ref(&root.to_path_buf()))?;
    let payload = serde_json::to_string_pretty(registry)
        .map_err(|e| format!("Failed to serialize folder registry: {}", e))?;
    fs::write(&confined, payload).map_err(|e| format!("Failed to save folder registry: {}", e))
}

fn register_folder_bookmark(
    app_data_dir: &Path,
    folder_path: &Path,
) -> Result<PickedNoteFolder, String> {
    if !folder_path.is_dir() {
        return Err("Selected folder does not exist".to_string());
    }
    let root = attachments_root(app_data_dir)?;
    let mut registry = load_folder_registry(&root);
    let id = Uuid::new_v4().simple().to_string();
    let name = folder_path
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.trim().is_empty())
        .map(|n| n.to_string())
        .unwrap_or_else(|| folder_path.to_string_lossy().to_string());

    registry.insert(
        id.clone(),
        FolderBookmark {
            path: folder_path.to_string_lossy().to_string(),
            name: name.clone(),
        },
    );
    save_folder_registry(&root, &registry)?;

    Ok(PickedNoteFolder {
        attachment_ref: format!("{}{}", FOLDER_SCHEME, id),
        name,
    })
}

fn open_path_in_os(target: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        if target.is_dir() {
            std::process::Command::new("explorer")
                .arg(target)
                .spawn()
                .map_err(|e| format!("Failed to open folder: {}", e))?;
        } else {
            // explorer.exe safely opens registered file types without shell interpretation
            std::process::Command::new("explorer")
                .arg(target)
                .spawn()
                .map_err(|e| format!("Failed to open file: {}", e))?;
        }
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(target)
            .spawn()
            .map_err(|e| format!("Failed to open attachment: {}", e))?;
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(target)
            .spawn()
            .map_err(|e| format!("Failed to open attachment: {}", e))?;
    }

    Ok(())
}

/// Save a local file attachment (image, audio, video, document) into Recall's confined
/// note-attachments directory and return a portable `recall-attachment://` reference.
#[tauri::command]
pub async fn api_save_note_attachment<R: Runtime>(
    app: AppHandle<R>,
    meeting_id: Option<String>,
    filename: String,
    data_base64: String,
) -> Result<SavedNoteAttachment, String> {
    let app_data_dir = resolve_app_data_dir(&app)?;
    let saved = tokio::task::spawn_blocking(move || {
        let bytes = decode_base64(&data_base64)?;
        save_attachment_in_dir(&app_data_dir, meeting_id.as_deref(), &filename, bytes)
    })
    .await
    .map_err(|e| format!("Attachment save task failed: {}", e))??;

    log_info!(
        "Saved note attachment '{}' ({} bytes) -> {}",
        saved.filename,
        saved.size_bytes,
        saved.attachment_ref
    );
    Ok(saved)
}

/// Read a previously saved note attachment strictly from Recall's confined note-attachments
/// directory so BlockNote can render inline image previews and audio/video players offline.
#[tauri::command]
pub async fn api_read_note_attachment<R: Runtime>(
    app: AppHandle<R>,
    attachment_ref: String,
) -> Result<ReadNoteAttachment, String> {
    let app_data_dir = resolve_app_data_dir(&app)?;
    tokio::task::spawn_blocking(move || read_attachment_in_dir(&app_data_dir, &attachment_ref))
        .await
        .map_err(|e| format!("Attachment read task failed: {}", e))?
}

/// Open the native OS folder picker and register a safe `recall-folder://` bookmark
/// so users can link local folders inside Meeting Notes.
#[tauri::command]
pub async fn api_pick_note_folder<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Option<PickedNoteFolder>, String> {
    use tauri_plugin_dialog::DialogExt;

    let app_clone = app.clone();
    let picked =
        tokio::task::spawn_blocking(move || app_clone.dialog().file().blocking_pick_folder())
            .await
            .map_err(|e| format!("Folder dialog task failed: {}", e))?;

    let Some(folder) = picked else {
        return Ok(None);
    };

    let folder_path = PathBuf::from(folder.to_string());
    let app_data_dir = resolve_app_data_dir(&app)?;
    let bookmark =
        tokio::task::spawn_blocking(move || register_folder_bookmark(&app_data_dir, &folder_path))
            .await
            .map_err(|e| format!("Folder bookmark task failed: {}", e))??;

    log_info!(
        "Linked note folder '{}' -> {}",
        bookmark.name,
        bookmark.attachment_ref
    );
    Ok(Some(bookmark))
}

/// Open an attached file (`recall-attachment://...`) or registered folder (`recall-folder://...`)
/// using the OS default viewer / file manager.
#[tauri::command]
pub async fn api_open_note_attachment<R: Runtime>(
    app: AppHandle<R>,
    attachment_ref: String,
) -> Result<(), String> {
    let app_data_dir = resolve_app_data_dir(&app)?;

    if attachment_ref.starts_with(ATTACHMENT_SCHEME) {
        let (confined, _) = resolve_attachment_path(&app_data_dir, &attachment_ref)?;
        return open_path_in_os(&confined);
    }

    if let Some(folder_id) = attachment_ref.strip_prefix(FOLDER_SCHEME) {
        validate_single_segment(folder_id)?;
        let root = attachments_root(&app_data_dir)?;
        let registry = load_folder_registry(&root);
        let bookmark = registry
            .get(folder_id)
            .ok_or_else(|| "Linked folder bookmark not found".to_string())?;
        let folder_path = PathBuf::from(&bookmark.path);
        if !folder_path.exists() {
            log_warn!("Linked note folder no longer exists: {}", bookmark.path);
            return Err(format!("Linked folder no longer exists: {}", bookmark.name));
        }
        return open_path_in_os(&folder_path);
    }

    Err("Unsupported attachment reference".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "recall-attach-test-{}-{}",
            label,
            Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn save_and_read_attachment_roundtrip() {
        let base = temp_dir("roundtrip");
        let saved = save_attachment_in_dir(
            &base,
            Some("meeting-123"),
            "demo clip.mp3",
            vec![1, 2, 3, 4, 5],
        )
        .expect("save should succeed");

        assert!(saved
            .attachment_ref
            .starts_with("recall-attachment://meeting-123/"));
        assert_eq!(saved.mime_type, "audio/mpeg");
        assert_eq!(saved.filename, "demo clip.mp3");

        let read =
            read_attachment_in_dir(&base, &saved.attachment_ref).expect("read should succeed");
        assert_eq!(
            decode_base64(&read.data_base64).unwrap(),
            vec![1, 2, 3, 4, 5]
        );
        assert_eq!(read.mime_type, "audio/mpeg");
        assert_eq!(read.filename, "demo clip.mp3");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn rejects_path_traversal_and_invalid_schemes() {
        let base = temp_dir("traversal");
        assert!(
            read_attachment_in_dir(&base, "recall-attachment://../meeting_minutes.sqlite").is_err()
        );
        assert!(read_attachment_in_dir(&base, "recall-attachment://a/../../secret.txt").is_err());
        assert!(read_attachment_in_dir(&base, "file:///etc/passwd").is_err());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn folder_bookmark_registers_and_resolves() {
        let base = temp_dir("folder");
        let target = base.join("Project Docs");
        fs::create_dir_all(&target).unwrap();

        let picked = register_folder_bookmark(&base, &target).expect("bookmark should register");
        assert!(picked.attachment_ref.starts_with("recall-folder://"));
        assert_eq!(picked.name, "Project Docs");

        let root = attachments_root(&base).unwrap();
        let reg = load_folder_registry(&root);
        let id = picked.attachment_ref.strip_prefix(FOLDER_SCHEME).unwrap();
        assert_eq!(reg.get(id).unwrap().path, target.to_string_lossy());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn mime_type_inference_covers_media_and_files() {
        assert_eq!(infer_mime_type("photo.png"), "image/png");
        assert_eq!(infer_mime_type("voice.wav"), "audio/wav");
        assert_eq!(infer_mime_type("recording.mp4"), "video/mp4");
        assert_eq!(infer_mime_type("spec.pdf"), "application/pdf");
    }
}
