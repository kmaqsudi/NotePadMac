//! Notepad++-style sessions: every tab, saved or not, comes back exactly as it
//! was, even after a crash or a forced quit.
//!
//! Layout, under ~/Library/Application Support/com.kmaqsudi.notepad/:
//!
//!   session.json        tab list, order, titles, paths, cursor, scroll
//!   backup/<tab id>.txt the text of each untitled or unsaved tab
//!
//! Every write goes to a temporary file that is flushed and then renamed over
//! the old one, so a crash mid-write leaves the previous version intact.
//! Backups are written before `session.json`, and old backups are only
//! removed after it, so the session on disk never points at a backup that
//! isn't there yet.

use crate::file_ops::read_file;
use crate::models::{SessionData, TabState};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;

pub(crate) fn app_dir() -> PathBuf {
    #[cfg(test)]
    if let Some(dir) = tests::data_dir() {
        return dir;
    }
    let mut path = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    path.push("com.kmaqsudi.notepad");
    path
}

fn session_file_path() -> PathBuf {
    app_dir().join("session.json")
}

fn backup_dir() -> PathBuf {
    app_dir().join("backup")
}

/// Tab ids come from the frontend; keep only characters safe in a file name.
fn backup_path(tab_id: &str) -> PathBuf {
    let safe: String = tab_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    backup_dir().join(format!("{}.txt", if safe.is_empty() { "tab" } else { &safe }))
}

/// Writes via a temporary file in the same folder, then renames it into place.
fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    {
        let mut file = File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }
    fs::rename(&tmp, path)
}

/* ---------------- modification times ---------------- */

/// Modification time of each file as of the app's last read or write of it.
fn known_mtimes() -> &'static Mutex<HashMap<String, u64>> {
    static MAP: OnceLock<Mutex<HashMap<String, u64>>> = OnceLock::new();
    MAP.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn mtime_of(path: &str) -> Option<u64> {
    let modified = fs::metadata(path).ok()?.modified().ok()?;
    Some(modified.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

/// Call after reading or writing a file: its current state is now "known".
pub fn remember_mtime(path: &str) {
    if let (Some(mtime), Ok(mut map)) = (mtime_of(path), known_mtimes().lock()) {
        map.insert(path.to_string(), mtime);
    }
}

fn known_mtime(path: &str) -> Option<u64> {
    known_mtimes().lock().ok()?.get(path).copied()
}

/// The user kept their edits over a file that changed on disk: stop warning.
#[tauri::command]
pub fn acknowledge_disk_change(path: String) {
    remember_mtime(&path);
}

/* ---------------- save ---------------- */

/// One save at a time, so two debounced saves can't interleave their writes.
fn save_lock() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

#[tauri::command]
pub fn save_session(session: SessionData) -> Result<(), String> {
    let _guard = save_lock().lock().map_err(|e| e.to_string())?;
    let backups = backup_dir();
    fs::create_dir_all(&backups).map_err(|e| e.to_string())?;

    // 1. Backups first.
    let mut keep: HashSet<PathBuf> = HashSet::new();
    let mut stored: Vec<TabState> = Vec::with_capacity(session.tabs.len());
    for mut tab in session.tabs {
        if tab.has_backup {
            let path = backup_path(&tab.id);
            if let Some(content) = &tab.content {
                write_atomic(&path, content.as_bytes()).map_err(|e| e.to_string())?;
            }
            keep.insert(path);
        }
        tab.content = None;
        tab.changed_on_disk = false;
        tab.disk_mtime = tab.file_path.as_deref().and_then(known_mtime);
        stored.push(tab);
    }

    // 2. Then the session that refers to them.
    let json = serde_json::to_string_pretty(&SessionData {
        tabs: stored,
        active_tab_id: session.active_tab_id,
    })
    .map_err(|e| e.to_string())?;
    write_atomic(&session_file_path(), json.as_bytes()).map_err(|e| e.to_string())?;

    // 3. Only now drop backups of tabs that were closed or saved, and any
    //    temporary file a crash left behind.
    if let Ok(entries) = fs::read_dir(&backups) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !keep.contains(&path) {
                let _ = fs::remove_file(path);
            }
        }
    }
    Ok(())
}

/* ---------------- load ---------------- */

#[tauri::command]
pub fn load_session() -> Result<Option<SessionData>, String> {
    let path = session_file_path();
    if !path.exists() {
        return Ok(None);
    }
    let json = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let session: SessionData = match serde_json::from_str(&json) {
        Ok(session) => session,
        Err(err) => {
            set_aside_unreadable_session();
            return Err(format!("Session file could not be read and was set aside: {err}"));
        }
    };

    let mut tabs = Vec::with_capacity(session.tabs.len());
    for tab in session.tabs {
        if let Some(tab) = restore_tab(tab) {
            tabs.push(tab);
        }
    }
    Ok(Some(SessionData {
        tabs,
        active_tab_id: session.active_tab_id,
    }))
}

/// Moves an unreadable session and its backups out of the way, untouched, so
/// the next save starts clean without deleting anything that might be
/// recovered by hand.
fn set_aside_unreadable_session() {
    let stamp = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let dir = app_dir();
    let _ = fs::rename(session_file_path(), dir.join(format!("session-unreadable-{stamp}.json")));
    let _ = fs::rename(backup_dir(), dir.join(format!("backup-unreadable-{stamp}")));
}

/// Fills in a tab's text. Returns None for a tab with nothing left to show:
/// a saved file that has since been deleted or can no longer be read.
fn restore_tab(mut tab: TabState) -> Option<TabState> {
    // Unsaved text: from its backup, or from the old all-in-one session file.
    let mut text = if tab.has_backup {
        fs::read_to_string(backup_path(&tab.id)).ok()
    } else {
        None
    };
    if text.is_none() && (tab.is_dirty || tab.file_path.is_none()) {
        text = tab.content.take();
    }
    tab.content = None;

    match (&tab.file_path, text) {
        (Some(file), Some(text)) => {
            // Unsaved edits over a file. Warn if the file moved on without us.
            let now = mtime_of(file);
            tab.changed_on_disk = matches!((tab.disk_mtime, now), (Some(then), Some(now)) if then != now);
            // Keep the old baseline until the user decides, so the warning
            // survives another relaunch if they ignore it.
            if let (Some(base), Ok(mut map)) = (tab.disk_mtime, known_mtimes().lock()) {
                map.insert(file.clone(), base);
            }
            tab.is_dirty = true;
            tab.content = Some(text);
        }
        (Some(file), None) => {
            // A saved file: read it fresh, so outside edits show up.
            let read = read_file(file.clone()).ok()?;
            tab.content = Some(read.content);
            tab.encoding = read.encoding;
            tab.line_ending = read.line_ending;
            tab.is_dirty = false;
        }
        (None, text) => {
            tab.content = Some(text.unwrap_or_default());
        }
    }
    Some(tab)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    thread_local! {
        static DIR: RefCell<Option<PathBuf>> = const { RefCell::new(None) };
    }

    pub fn data_dir() -> Option<PathBuf> {
        DIR.with(|d| d.borrow().clone())
    }

    /// A fresh data folder for one test, on this thread only.
    fn sandbox(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("salmanotes-test-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        DIR.with(|d| *d.borrow_mut() = Some(dir.clone()));
        dir
    }

    fn tab(id: &str, file: Option<&Path>, content: Option<&str>, dirty: bool, backup: bool) -> TabState {
        TabState {
            id: id.into(),
            title: id.into(),
            file_path: file.map(|p| p.to_string_lossy().into_owned()),
            is_dirty: dirty,
            encoding: "UTF-8".into(),
            line_ending: "LF".into(),
            cursor_line: 2,
            cursor_col: 3,
            scroll_top: 0.0,
            content: content.map(Into::into),
            has_backup: backup,
            disk_mtime: None,
            changed_on_disk: false,
        }
    }

    fn save(tabs: Vec<TabState>) {
        save_session(SessionData { tabs, active_tab_id: "a".into() }).unwrap();
    }

    fn load() -> Vec<TabState> {
        load_session().unwrap().unwrap().tabs
    }

    #[test]
    fn untitled_text_lives_in_backups_not_session_json() {
        let dir = sandbox("backups");
        save(vec![tab("a", None, Some("hello\n```\necho hi\n```"), true, true)]);

        let json = fs::read_to_string(dir.join("session.json")).unwrap();
        assert!(!json.contains("hello"), "text leaked into session.json");
        assert_eq!(fs::read_to_string(dir.join("backup/a.txt")).unwrap(), "hello\n```\necho hi\n```");

        let tabs = load();
        assert_eq!(tabs[0].content.as_deref(), Some("hello\n```\necho hi\n```"));
        assert_eq!((tabs[0].cursor_line, tabs[0].cursor_col), (2, 3));
    }

    #[test]
    fn unchanged_backup_is_kept_without_resending() {
        let dir = sandbox("keep");
        save(vec![tab("a", None, Some("first"), true, true)]);
        // Next save: frontend omits content because it hasn't changed.
        save(vec![tab("a", None, None, true, true)]);
        assert_eq!(fs::read_to_string(dir.join("backup/a.txt")).unwrap(), "first");
    }

    #[test]
    fn closed_tab_backup_is_removed() {
        let dir = sandbox("closed");
        save(vec![tab("a", None, Some("x"), true, true), tab("b", None, Some("y"), true, true)]);
        save(vec![tab("a", None, None, true, true)]);
        assert!(dir.join("backup/a.txt").exists());
        assert!(!dir.join("backup/b.txt").exists());
        assert!(!dir.join("session.json.tmp").exists());
    }

    #[test]
    fn saved_file_is_reread_from_disk() {
        let dir = sandbox("clean");
        let file = dir.join("notes.txt");
        fs::write(&file, "v1").unwrap();
        save(vec![tab("a", Some(&file), None, false, false)]);
        fs::write(&file, "v2 from elsewhere").unwrap();
        let tabs = load();
        assert_eq!(tabs[0].content.as_deref(), Some("v2 from elsewhere"));
        assert!(!tabs[0].is_dirty);
        assert!(!tabs[0].changed_on_disk);
    }

    #[test]
    fn unsaved_edits_survive_and_outside_change_is_flagged() {
        let dir = sandbox("dirty");
        let file = dir.join("script.sh");
        fs::write(&file, "on disk").unwrap();
        remember_mtime(file.to_str().unwrap());
        save(vec![tab("a", Some(&file), Some("my edits"), true, true)]);

        // Unchanged file: edits restored, no warning.
        let tabs = load();
        assert_eq!(tabs[0].content.as_deref(), Some("my edits"));
        assert!(tabs[0].is_dirty && !tabs[0].changed_on_disk);

        // Someone else edits the file while we're closed.
        std::thread::sleep(std::time::Duration::from_millis(20));
        fs::write(&file, "changed elsewhere").unwrap();
        let tabs = load();
        assert_eq!(tabs[0].content.as_deref(), Some("my edits"));
        assert!(tabs[0].changed_on_disk);
    }

    #[test]
    fn deleted_saved_file_is_dropped() {
        let dir = sandbox("deleted");
        let file = dir.join("gone.txt");
        fs::write(&file, "x").unwrap();
        save(vec![tab("a", Some(&file), None, false, false), tab("b", None, Some("keep me"), true, true)]);
        fs::remove_file(&file).unwrap();
        let tabs = load();
        assert_eq!(tabs.len(), 1);
        assert_eq!(tabs[0].id, "b");
    }

    #[test]
    fn old_all_in_one_sessions_still_load() {
        let dir = sandbox("legacy");
        fs::write(
            dir.join("session.json"),
            r#"{"tabs":[{"id":"a","title":"Untitled","file_path":null,"content":"old text","is_dirty":true,
               "encoding":"UTF-8","line_ending":"LF","cursor_line":1,"cursor_col":1,"scroll_top":0}],
               "active_tab_id":"a"}"#,
        )
        .unwrap();
        let tabs = load();
        assert_eq!(tabs[0].content.as_deref(), Some("old text"));
    }

    #[test]
    fn unreadable_session_is_set_aside_not_deleted() {
        let dir = sandbox("corrupt");
        fs::create_dir_all(dir.join("backup")).unwrap();
        fs::write(dir.join("backup/a.txt"), "precious").unwrap();
        fs::write(dir.join("session.json"), "{ not json").unwrap();
        assert!(load_session().is_err());
        assert!(!dir.join("session.json").exists());
        let names: Vec<String> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        assert!(names.iter().any(|n| n.starts_with("session-unreadable-")));
        let backup = names.iter().find(|n| n.starts_with("backup-unreadable-")).unwrap();
        assert_eq!(fs::read_to_string(dir.join(backup).join("a.txt")).unwrap(), "precious");
    }

    #[test]
    fn tab_ids_cannot_escape_the_backup_folder() {
        sandbox("escape");
        assert_eq!(backup_path("../../etc/passwd").file_name().unwrap(), "etcpasswd.txt");
    }
}
