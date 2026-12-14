//! The file explorer sidebar: list a folder, create files and folders in it.
//!
//! Hidden entries (names starting with a dot) are left out of listings, as
//! Finder does. Creating never overwrites: an existing name is an error.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Serialize, PartialEq)]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

/// Folders first, then files, each in case-insensitive name order.
#[tauri::command]
pub fn list_dir(path: String) -> Result<Vec<DirEntry>, String> {
    let mut entries: Vec<DirEntry> = fs::read_dir(&path)
        .map_err(|e| format!("Can't read {path}: {e}"))?
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                return None;
            }
            // Follow symlinks, so a linked folder can be opened like any other.
            let is_dir = fs::metadata(entry.path()).map(|m| m.is_dir()).unwrap_or(false);
            Some(DirEntry { name, path: entry.path().to_string_lossy().into_owned(), is_dir })
        })
        .collect();
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

/// A single path component the user typed: no separators, nothing hidden.
fn child_path(dir: &str, name: &str) -> Result<PathBuf, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Enter a name.".into());
    }
    if name == "." || name == ".." || name.contains('/') || name.contains('\\') || name.contains('\0') {
        return Err(format!("\"{name}\" can't be used as a name."));
    }
    let dir = Path::new(dir);
    if !dir.is_dir() {
        return Err(format!("{} is not a folder.", dir.display()));
    }
    let path = dir.join(name);
    if path.symlink_metadata().is_ok() {
        return Err(format!("\"{name}\" already exists here."));
    }
    Ok(path)
}

/// Creates an empty file and returns its path.
#[tauri::command]
pub fn create_file(dir: String, name: String) -> Result<String, String> {
    let path = child_path(&dir, &name)?;
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| format!("Couldn't create {}: {e}", path.display()))?;
    Ok(path.to_string_lossy().into_owned())
}

/// Creates a folder and returns its path.
#[tauri::command]
pub fn create_folder(dir: String, name: String) -> Result<String, String> {
    let path = child_path(&dir, &name)?;
    fs::create_dir(&path).map_err(|e| format!("Couldn't create {}: {e}", path.display()))?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("salmanotes-explorer-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn lists_folders_first_and_skips_hidden() {
        let dir = temp_dir("list");
        fs::write(dir.join("b.md"), "").unwrap();
        fs::write(dir.join("A.txt"), "").unwrap();
        fs::write(dir.join(".hidden"), "").unwrap();
        fs::create_dir(dir.join("zeta")).unwrap();
        fs::create_dir(dir.join(".git")).unwrap();
        let names: Vec<_> = list_dir(dir.to_string_lossy().into())
            .unwrap()
            .into_iter()
            .map(|e| (e.name, e.is_dir))
            .collect();
        assert_eq!(
            names,
            vec![("zeta".into(), true), ("A.txt".into(), false), ("b.md".into(), false)]
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn creates_files_and_folders_without_overwriting() {
        let dir = temp_dir("create");
        let d = dir.to_string_lossy().to_string();
        let file = create_file(d.clone(), " notes.md ".into()).unwrap();
        assert!(Path::new(&file).is_file());
        assert!(file.ends_with("/notes.md"));
        fs::write(&file, "keep me").unwrap();
        assert!(create_file(d.clone(), "notes.md".into()).is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "keep me");

        let folder = create_folder(d.clone(), "Projects".into()).unwrap();
        assert!(Path::new(&folder).is_dir());
        assert!(create_folder(d.clone(), "Projects".into()).is_err());
        assert!(create_file(folder.clone(), "inside.txt".into()).is_ok());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rejects_names_that_are_not_a_single_component() {
        let dir = temp_dir("names");
        let d = dir.to_string_lossy().to_string();
        for bad in ["", "  ", ".", "..", "a/b", "../escape", "a\\b"] {
            assert!(create_file(d.clone(), bad.into()).is_err(), "accepted {bad:?}");
            assert!(create_folder(d.clone(), bad.into()).is_err(), "accepted {bad:?}");
        }
        assert!(create_file(dir.join("missing").to_string_lossy().into(), "x".into()).is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
