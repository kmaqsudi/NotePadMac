//! Switches the Dock icon while the app runs (Settings → App icon).
//!
//! macOS lets a running app replace its Dock icon at any time; the bundle's
//! own icon, which Finder and Launchpad show, stays as built. The choice is
//! applied again on every launch by the frontend.

/// The alternative icon, embedded so it needs no file on disk.
#[cfg(target_os = "macos")]
const SALMA: &[u8] = include_bytes!("../icons/salma.png");

/// The icon Finder, Launchpad and the Dock show while the app is *not*
/// running: a custom icon on the .app itself, as Finder's Get Info → paste
/// sets. Without it the Dock went back to the built-in icon on quit.
/// An update or reinstall replaces the bundle and drops it; the frontend
/// applies the choice on every launch, which puts it back.
#[cfg(target_os = "macos")]
unsafe fn set_bundle_icon(image: Option<&objc2_app_kit::NSImage>) {
    use objc2_app_kit::{NSWorkspace, NSWorkspaceIconCreationOptions};
    use objc2_foundation::NSBundle;

    let bundle = NSBundle::mainBundle().bundlePath();
    let path = bundle.to_string();
    // Not when run from a bare binary (development builds).
    if !path.ends_with(".app") {
        return;
    }
    // Finder keeps a custom icon in a file named "Icon\r" in the bundle.
    // Skip the write when it is already as wanted.
    let has_custom = std::path::Path::new(&path).join("Icon\r").exists();
    if has_custom == image.is_some() {
        return;
    }
    let workspace = NSWorkspace::sharedWorkspace();
    workspace.setIcon_forFile_options(image, &bundle, NSWorkspaceIconCreationOptions::empty());
    workspace.noteFileSystemChanged_(&bundle);
}

/// `name` is "salma" or "classic"; anything else means the built-in icon.
#[tauri::command]
pub fn set_app_icon(app: tauri::AppHandle, name: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        app.run_on_main_thread(move || {
            #[allow(unused_unsafe)]
            unsafe {
                use objc2::{AllocAnyThread, MainThreadMarker};
                use objc2_app_kit::{NSApplication, NSImage};
                use objc2_foundation::NSData;

                let Some(mtm) = MainThreadMarker::new() else { return };
                let ns_app = NSApplication::sharedApplication(mtm);
                let salma = name == "salma";
                let image = if salma {
                    NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(SALMA))
                } else {
                    None
                };
                // The running app's Dock icon. None restores the bundle's icon.
                ns_app.setApplicationIconImage(image.as_deref());
                set_bundle_icon(image.as_deref());
            }
        })
        .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, name);
        Ok(())
    }
}
