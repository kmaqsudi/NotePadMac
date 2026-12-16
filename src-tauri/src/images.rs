//! Images in notes: pasted screenshots, dropped or picked image files, and
//! reading them back for the live preview.
//!
//! A saved note keeps its images in an `attachments` folder next to it and
//! links them by relative path, so the note and its folder can be moved or
//! synced together. An untitled tab has no folder yet, so its images wait in
//! the app's data folder (one folder per tab) until the note is first saved,
//! when the frontend moves them next to the file.

use std::fs;
use std::path::{Path, PathBuf};

use percent_encoding::percent_decode_str;
use tauri::ipc::{InvokeBody, Request, Response};

use crate::session::app_dir;

const IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif", "heic", "tif", "tiff"];

pub(crate) fn is_image(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| IMAGE_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Where untitled tabs keep their images.
fn untitled_root() -> PathBuf {
    app_dir().join("attachments")
}

/// Only letters, digits, - and _ from a tab id, so it can't climb out of the folder.
fn safe_tab_id(id: &str) -> String {
    let s: String = id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect();
    if s.is_empty() { "tab".into() } else { s }
}

/// The folder an image for this note goes in.
fn attachments_dir(note_dir: Option<&str>, tab_id: &str) -> PathBuf {
    match note_dir {
        Some(dir) if !dir.is_empty() => Path::new(dir).join("attachments"),
        _ => untitled_root().join(safe_tab_id(tab_id)),
    }
}

/// A file name without any folder part, and never empty or hidden.
fn safe_file_name(name: &str, fallback_ext: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("").trim();
    let base = base.trim_start_matches('.');
    if base.is_empty() {
        format!("image.{fallback_ext}")
    } else {
        base.to_string()
    }
}

/// `name`, or `name-1`, `name-2`... so nothing is ever overwritten.
fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    (1..)
        .map(|n| dir.join(format!("{stem}-{n}{ext}")))
        .find(|p| !p.exists())
        .expect("unbounded")
}

fn header(request: &Request<'_>, name: &str) -> Option<String> {
    let value = request.headers().get(name)?.to_str().ok()?;
    Some(percent_decode_str(value).decode_utf8().ok()?.into_owned())
}

/// Saves image bytes (a paste) and returns the new file's path.
///
/// The bytes come as the raw request body, so a large screenshot isn't
/// blown up into a JSON array. Headers, percent-encoded: `x-note-dir` (empty
/// for an untitled tab), `x-tab-id` and `x-name`.
#[tauri::command]
pub fn save_image(request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected image bytes".into());
    };
    if bytes.is_empty() {
        return Err("empty image".into());
    }
    let note_dir = header(&request, "x-note-dir");
    let tab_id = header(&request, "x-tab-id").unwrap_or_default();
    let name = safe_file_name(&header(&request, "x-name").unwrap_or_default(), "png");
    if !is_image(Path::new(&name)) {
        return Err("not an image file name".into());
    }
    write_image(bytes, note_dir.as_deref(), &tab_id, &name)
}

fn write_image(bytes: &[u8], note_dir: Option<&str>, tab_id: &str, name: &str) -> Result<String, String> {
    let dir = attachments_dir(note_dir, tab_id);
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    let path = unique_path(&dir, name);
    fs::write(&path, bytes).map_err(|e| format!("Could not save image: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

/// Saves the picture on the system clipboard, for pastes where the webview
/// passed on no image data. Returns None when there is no picture there.
#[tauri::command]
pub fn paste_clipboard_image(note_dir: Option<String>, tab_id: String, name: String) -> Result<Option<String>, String> {
    let Some(png) = clipboard_png() else { return Ok(None) };
    let mut name = safe_file_name(&name, "png");
    if !name.to_ascii_lowercase().ends_with(".png") {
        name.push_str(".png");
    }
    write_image(&png, note_dir.as_deref(), &tab_id, &name).map(Some)
}

/// The pasteboard's image as PNG bytes. Screenshots come as PNG; images
/// copied from Preview, Safari and most apps come as TIFF, converted here.
#[cfg(target_os = "macos")]
fn clipboard_png() -> Option<Vec<u8>> {
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSPasteboard, NSPasteboardTypePNG, NSPasteboardTypeTIFF};
    use objc2_foundation::NSDictionary;

    #[allow(unused_unsafe)]
    unsafe {
        let pasteboard = NSPasteboard::generalPasteboard();
        if let Some(data) = pasteboard.dataForType(NSPasteboardTypePNG) {
            return Some(data.to_vec());
        }
        let tiff = pasteboard.dataForType(NSPasteboardTypeTIFF)?;
        let rep = NSBitmapImageRep::imageRepWithData(&tiff)?;
        let png = rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())?;
        Some(png.to_vec())
    }
}

#[cfg(not(target_os = "macos"))]
fn clipboard_png() -> Option<Vec<u8>> {
    None
}

/// Brings an image file into a note: picked from the toolbar, dropped on the
/// editor, or (with `move_file`) an untitled tab's image moving next to the
/// newly saved note. An image already inside the note's folder stays where
/// it is. Returns the path to link to.
#[tauri::command]
pub fn import_image(src: String, note_dir: Option<String>, tab_id: String, move_file: bool) -> Result<String, String> {
    let src = PathBuf::from(src);
    if !src.is_file() {
        return Err(format!("{} not found", src.display()));
    }
    if !is_image(&src) {
        return Err(format!("{} is not an image", src.display()));
    }
    if let Some(dir) = note_dir.as_deref().filter(|d| !d.is_empty()) {
        if let (Ok(s), Ok(d)) = (src.canonicalize(), Path::new(dir).canonicalize()) {
            if s.starts_with(&d) {
                return Ok(src.to_string_lossy().into_owned());
            }
        }
    }
    let dir = attachments_dir(note_dir.as_deref(), &tab_id);
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    let name = safe_file_name(&src.file_name().unwrap_or_default().to_string_lossy(), "png");
    let dest = unique_path(&dir, &name);
    if move_file {
        if fs::rename(&src, &dest).is_err() {
            // Across volumes: copy, then remove.
            fs::copy(&src, &dest).map_err(|e| format!("Could not move image: {e}"))?;
            let _ = fs::remove_file(&src);
        }
        // Tidy the untitled tab's folder once it is empty.
        if let Some(parent) = src.parent() {
            if parent.starts_with(untitled_root()) {
                let _ = fs::remove_dir(parent);
            }
        }
    } else {
        fs::copy(&src, &dest).map_err(|e| format!("Could not copy image: {e}"))?;
    }
    Ok(dest.to_string_lossy().into_owned())
}

/// The bytes of an image, for the preview. Image files only.
#[tauri::command]
pub fn read_image(path: String) -> Result<Response, String> {
    let path = PathBuf::from(path);
    if !is_image(&path) {
        return Err("not an image".into());
    }
    fs::read(&path).map(Response::new).map_err(|e| format!("{}: {e}", path.display()))
}

/// The folder untitled tabs' images wait in, so the frontend can tell
/// which links need moving when a note is first saved.
#[tauri::command]
pub fn untitled_attachments_dir() -> String {
    untitled_root().to_string_lossy().into_owned()
}

/// Deletes the waiting images of tabs that no longer exist (closed without saving).
#[tauri::command]
pub fn prune_untitled_attachments(live_tab_ids: Vec<String>) {
    let live: Vec<String> = live_tab_ids.iter().map(|id| safe_tab_id(id)).collect();
    let Ok(entries) = fs::read_dir(untitled_root()) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if entry.path().is_dir() && !live.contains(&name) {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

/// Finds a file by name under a folder, for Obsidian's `![[image.png]]`,
/// which names a file anywhere in the vault. Skips hidden folders and
/// stops after a bounded number of entries.
#[tauri::command]
pub fn find_file(root: String, name: String) -> Option<String> {
    let name = safe_file_name(&name, "");
    let mut queue = vec![PathBuf::from(root)];
    let mut seen = 0usize;
    while let Some(dir) = queue.pop() {
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        let mut subdirs = Vec::new();
        for entry in entries.flatten() {
            seen += 1;
            if seen > 50_000 {
                return None;
            }
            let file_name = entry.file_name();
            let file_name = file_name.to_string_lossy();
            if file_name.starts_with('.') || file_name == "node_modules" {
                continue;
            }
            let path = entry.path();
            if path.is_dir() {
                subdirs.push(path);
            } else if *file_name == name {
                return Some(path.to_string_lossy().into_owned());
            }
        }
        // Breadth-ish: nearer folders first.
        subdirs.sort();
        subdirs.reverse();
        queue.splice(0..0, subdirs);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("salmanotes-img-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn names_never_overwrite() {
        let dir = temp("unique");
        assert_eq!(unique_path(&dir, "a.png"), dir.join("a.png"));
        fs::write(dir.join("a.png"), b"x").unwrap();
        assert_eq!(unique_path(&dir, "a.png"), dir.join("a-1.png"));
        fs::write(dir.join("a-1.png"), b"x").unwrap();
        assert_eq!(unique_path(&dir, "a.png"), dir.join("a-2.png"));
    }

    #[test]
    fn file_names_stay_in_their_folder() {
        assert_eq!(safe_file_name("../../etc/passwd.png", "png"), "passwd.png");
        assert_eq!(safe_file_name(".hidden.png", "png"), "hidden.png");
        assert_eq!(safe_file_name("", "png"), "image.png");
        assert_eq!(safe_tab_id("../x/y"), "xy");
        assert!(is_image(Path::new("A.PNG")));
        assert!(!is_image(Path::new("a.txt")));
    }

    #[test]
    fn import_copies_into_attachments_or_links_in_place() {
        let root = temp("import");
        let note_dir = root.join("notes");
        fs::create_dir_all(&note_dir).unwrap();
        let outside = root.join("shot.png");
        fs::write(&outside, b"png").unwrap();

        let out = import_image(outside.to_string_lossy().into(), Some(note_dir.to_string_lossy().into()), "t".into(), false).unwrap();
        assert_eq!(PathBuf::from(&out), note_dir.join("attachments").join("shot.png"));
        assert!(outside.exists(), "copy keeps the original");

        // Already beside the note: linked where it is.
        let inside = note_dir.join("pic.png");
        fs::write(&inside, b"png").unwrap();
        let out = import_image(inside.to_string_lossy().into(), Some(note_dir.to_string_lossy().into()), "t".into(), false).unwrap();
        assert_eq!(PathBuf::from(out), inside);

        // Moving takes it away from where it was.
        let out = import_image(outside.to_string_lossy().into(), Some(note_dir.to_string_lossy().into()), "t".into(), true).unwrap();
        assert_eq!(PathBuf::from(&out), note_dir.join("attachments").join("shot-1.png"));
        assert!(!outside.exists());

        assert!(import_image(root.join("nope.png").to_string_lossy().into(), None, "t".into(), false).is_err());
    }

    #[test]
    fn finds_vault_files_by_name() {
        let root = temp("find");
        fs::create_dir_all(root.join("a/b")).unwrap();
        fs::create_dir_all(root.join(".hidden")).unwrap();
        fs::write(root.join("a/b/target.png"), b"x").unwrap();
        fs::write(root.join(".hidden/secret.png"), b"x").unwrap();
        assert_eq!(
            find_file(root.to_string_lossy().into(), "target.png".into()).map(PathBuf::from),
            Some(root.join("a/b/target.png"))
        );
        assert_eq!(find_file(root.to_string_lossy().into(), "secret.png".into()), None);
    }
}
