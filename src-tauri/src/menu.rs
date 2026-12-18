#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

//! The Mac menu bar, mirroring the menus inside the window (File, Edit,
//! View) plus the standard SalmaNotes and Window menus.
//!
//! Most items send their id to the frontend as a `menu` event, which runs
//! the same action as the in-app menu. Cut, Copy, Paste and Select All are
//! the system's own items, so they act on whatever has focus (the editor,
//! or a text box such as Find).
//!
//! Shortcuts are shown here and still handled by the page first: WebKit
//! offers a key to the page before the menu, and the page's shortcut
//! handler claims the ones it knows, so nothing runs twice.

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime};

/// The View menu's checkmarks, by id, so the frontend can keep them in step
/// with its settings.
pub struct MenuChecks<R: Runtime>(pub Mutex<HashMap<String, CheckMenuItem<R>>>);

const CHECKS: &[(&str, &str, Option<&str>)] = &[
    ("word-wrap", "Word Wrap", None),
    ("file-explorer", "File Explorer", Some("CmdOrCtrl+Shift+E")),
    ("toolbar", "Toolbar", None),
    ("render-markdown", "Render Markdown", None),
    ("status-bar", "Status Bar", None),
];

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let item = |id: &str, label: &str, accel: Option<&str>| MenuItem::with_id(app, id, label, true, accel);
    let sep = || PredefinedMenuItem::separator(app);

    let app_menu = Submenu::with_items(
        app,
        "SalmaNotes",
        true,
        &[
            &PredefinedMenuItem::about(app, Some("About SalmaNotes"), None)?,
            &item("check-updates", "Check for Updates…", None)?,
            &sep()?,
            &item("settings", "Settings…", Some("CmdOrCtrl+,"))?,
            &sep()?,
            &PredefinedMenuItem::services(app, None)?,
            &sep()?,
            // Not the system Hide: its ⌘H is Replace here.
            &item("hide-app", "Hide SalmaNotes", None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &sep()?,
            &PredefinedMenuItem::quit(app, Some("Quit SalmaNotes"))?,
        ],
    )?;

    let file = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &item("new-tab", "New Tab", Some("CmdOrCtrl+N"))?,
            &item("open", "Open…", Some("CmdOrCtrl+O"))?,
            &item("open-folder", "Open Folder…", Some("CmdOrCtrl+Shift+O"))?,
            &item("save", "Save", Some("CmdOrCtrl+S"))?,
            &item("save-as", "Save As…", Some("CmdOrCtrl+Shift+S"))?,
            &sep()?,
            &item("export-html", "Export as HTML…", None)?,
            &item("export-pdf", "Export as PDF…", None)?,
            &sep()?,
            &item("print", "Print…", Some("CmdOrCtrl+P"))?,
            &sep()?,
            &item("check-updates-file", "Check for Updates…", None)?,
            &sep()?,
            &item("close-tab", "Close Tab", Some("CmdOrCtrl+W"))?,
        ],
    )?;

    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &item("undo", "Undo", Some("CmdOrCtrl+Z"))?,
            &item("redo", "Redo", Some("CmdOrCtrl+Shift+Z"))?,
            &sep()?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &item("delete", "Delete", None)?,
            &sep()?,
            &item("find", "Find…", Some("CmdOrCtrl+F"))?,
            &item("replace", "Replace…", Some("CmdOrCtrl+H"))?,
            &sep()?,
            &PredefinedMenuItem::select_all(app, None)?,
            &item("time-date", "Time/Date", Some("F5"))?,
            &sep()?,
            &item("code-block", "Code Block", Some("CmdOrCtrl+Shift+C"))?,
        ],
    )?;

    let mut checks = HashMap::new();
    let view = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &item("zoom-in", "Zoom In", Some("CmdOrCtrl+="))?,
            &item("zoom-out", "Zoom Out", Some("CmdOrCtrl+-"))?,
            &item("zoom-reset", "Reset Zoom", Some("CmdOrCtrl+0"))?,
            &sep()?,
        ],
    )?;
    for (id, label, accel) in CHECKS {
        // Ticked for real once the frontend reports its settings.
        let check = CheckMenuItem::with_id(app, *id, *label, true, false, *accel)?;
        view.append(&check)?;
        checks.insert(id.to_string(), check);
    }
    app.manage(MenuChecks(Mutex::new(checks)));

    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &sep()?,
            &PredefinedMenuItem::fullscreen(app, None)?,
        ],
    )?;

    Menu::with_items(app, &[&app_menu, &file, &edit, &view, &window])
}

pub fn on_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    match event.id().as_ref() {
        "hide-app" => {
            #[cfg(target_os = "macos")]
            let _ = app.hide();
        }
        "check-updates-file" => {
            let _ = app.emit("menu", "check-updates");
        }
        id => {
            let _ = app.emit("menu", id);
        }
    }
}

/// The frontend's View settings, so the checkmarks match (on launch, and
/// whenever they change from the in-app menu, a shortcut or Settings).
#[tauri::command]
pub fn sync_menu_checks(app: AppHandle, checks: HashMap<String, bool>) {
    let Some(state) = app.try_state::<MenuChecks<tauri::Wry>>() else { return };
    let Ok(items) = state.0.lock() else { return };
    for (id, on) in checks {
        if let Some(item) = items.get(&id) {
            let _ = item.set_checked(on);
        }
    }
}
