use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileContent {
    pub content: String,
    pub encoding: String,
    pub line_ending: String,
}

/// One tab, as it crosses the bridge and as it sits in `session.json`.
///
/// The text itself lives in a backup file per tab, not in `session.json`, so
/// one bad write can never take every tab with it. That is why `content` is
/// optional: on save the frontend sends it only for tabs whose text changed
/// since their last backup; on load it is always filled in.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TabState {
    pub id: String,
    pub title: String,
    pub file_path: Option<String>,
    pub is_dirty: bool,
    pub encoding: String,
    pub line_ending: String,
    pub cursor_line: usize,
    pub cursor_col: usize,
    pub scroll_top: f64,

    /// New text to back up (save), or the tab's text (load). In sessions
    /// written before backups existed, the text was stored here directly.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,

    /// Whether the tab's text is kept in a backup file. True for untitled tabs
    /// with text and for files with unsaved edits; a clean file is simply read
    /// from disk again on launch.
    #[serde(default)]
    pub has_backup: bool,

    /// The file's modification time (ms since the epoch) when the app last
    /// read or wrote it. Lets launch notice a file that changed underneath
    /// unsaved edits.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disk_mtime: Option<u64>,

    /// Load only: the file changed on disk since the unsaved edits in this
    /// tab were made.
    #[serde(default)]
    pub changed_on_disk: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionData {
    pub tabs: Vec<TabState>,
    pub active_tab_id: String,
}
