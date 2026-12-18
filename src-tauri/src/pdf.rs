//! File → Export as PDF…: the page as printed, written straight to a file.
//!
//! On macOS this is the print engine with the panel skipped and the job set
//! to save, which is what the print panel's own "Save as PDF" does. The
//! frontend has already put the rendered note where the print stylesheet
//! shows it. Elsewhere it falls back to the print dialog, which can print
//! to a file.

#[tauri::command]
pub async fn export_pdf(webview: tauri::Webview, path: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        webview
            .with_webview(move |platform| {
                // SAFETY: inner() is the window's live WKWebView, used on the main thread.
                let result = unsafe { save_pdf(platform.inner().cast(), &path) };
                let _ = tx.send(result);
            })
            .map_err(|e| e.to_string())?;
        rx.recv().map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = path;
        webview.print().map_err(|e| e.to_string())
    }
}

#[cfg(target_os = "macos")]
unsafe fn save_pdf(webview: *mut objc2::runtime::AnyObject, path: &str) -> Result<(), String> {
    use objc2::rc::{Allocated, Retained};
    use objc2::runtime::{AnyObject, Sel};
    use objc2::{class, msg_send};
    use objc2_foundation::{NSRect, NSString, NSURL};

    let webview = webview.as_ref().ok_or("no web view")?;
    let window: *mut AnyObject = msg_send![webview, window];
    if window.is_null() {
        return Err("no window".into());
    }

    let url = NSURL::fileURLWithPath(&NSString::from_str(path));
    let disposition_key = NSString::from_str("NSPrintJobDisposition");
    let save_job = NSString::from_str("NSPrintSaveJob");
    let url_key = NSString::from_str("NSPrintJobSavingURL");

    // Fresh settings that say "save to this file" from the start. (Editing a
    // copy of the shared settings was not enough: macOS kept the printer.)
    let settings: Retained<AnyObject> = msg_send![class!(NSMutableDictionary), new];
    let _: () = msg_send![&*settings, setObject: &*save_job, forKey: &*disposition_key];
    let _: () = msg_send![&*settings, setObject: &*url, forKey: &*url_key];
    let blank: Allocated<AnyObject> = msg_send![class!(NSPrintInfo), alloc];
    let info: Retained<AnyObject> = msg_send![blank, initWithDictionary: &*settings];
    let _: () = msg_send![&*info, setJobDisposition: &*save_job];
    // 16 mm, as when printing.
    let margin: f64 = 45.0;
    let _: () = msg_send![&*info, setTopMargin: margin];
    let _: () = msg_send![&*info, setBottomMargin: margin];
    let _: () = msg_send![&*info, setLeftMargin: margin];
    let _: () = msg_send![&*info, setRightMargin: margin];
    // NSPrintingPaginationModeFit across, automatic down.
    let _: () = msg_send![&*info, setHorizontalPagination: 1isize];
    let _: () = msg_send![&*info, setVerticallyCentered: false];

    let op: *mut AnyObject = msg_send![webview, printOperationWithPrintInfo: &*info];
    if op.is_null() {
        return Err("this web view can't print".into());
    }

    // The operation works from its own copy of the settings: say it again
    // there, then make sure it took. Never let an export reach a printer.
    let op_info: *mut AnyObject = msg_send![op, printInfo];
    if op_info.is_null() {
        return Err("no print settings".into());
    }
    let _: () = msg_send![op_info, setJobDisposition: &*save_job];
    let op_settings: *mut AnyObject = msg_send![op_info, dictionary];
    if !op_settings.is_null() {
        let _: () = msg_send![op_settings, setObject: &*url, forKey: &*url_key];
    }
    let disposition: *mut AnyObject = msg_send![op_info, jobDisposition];
    let is_save: bool = !disposition.is_null() && msg_send![disposition, isEqualToString: &*save_job];
    if !is_save {
        return Err("macOS would not save the PDF to a file; nothing was printed".into());
    }

    let _: () = msg_send![op, setShowsPrintPanel: false];
    let _: () = msg_send![op, setShowsProgressPanel: false];
    // Without a size, WKWebView's print view comes out as blank pages.
    let view: *mut AnyObject = msg_send![op, view];
    if !view.is_null() {
        let bounds: NSRect = msg_send![webview, bounds];
        let _: () = msg_send![view, setFrame: bounds];
    }
    let none: Option<&AnyObject> = None;
    let no_selector: Option<Sel> = None;
    let _: () = msg_send![op, runOperationModalForWindow: window, delegate: none,
                         didRunSelector: no_selector, contextInfo: std::ptr::null_mut::<std::ffi::c_void>()];
    Ok(())
}
