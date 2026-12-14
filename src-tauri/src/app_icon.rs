//! Switches the Dock icon while the app runs (Settings → App icon).
//!
//! macOS lets a running app replace its Dock icon at any time; the bundle's
//! own icon, which Finder and Launchpad show, stays as built. The choice is
//! applied again on every launch by the frontend.

/// The alternative icon, embedded so it needs no file on disk.
#[cfg(target_os = "macos")]
const SALMA: &[u8] = include_bytes!("../icons/salma.png");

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
                if name == "salma" {
                    let data = NSData::with_bytes(SALMA);
                    let image = NSImage::initWithData(NSImage::alloc(), &data);
                    ns_app.setApplicationIconImage(image.as_deref());
                } else {
                    // None restores the bundle's icon.
                    ns_app.setApplicationIconImage(None);
                }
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
