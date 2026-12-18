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
    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, Sel};
    use objc2::{class, msg_send};
    use objc2_foundation::{NSRect, NSString, NSURL};

    let webview = webview.as_ref().ok_or("no web view")?;
    let window: *mut AnyObject = msg_send![webview, window];
    if window.is_null() {
        return Err("no window".into());
    }

    // A copy, so printing keeps its own settings.
    let shared: *mut AnyObject = msg_send![class!(NSPrintInfo), sharedPrintInfo];
    let info: Retained<AnyObject> = msg_send![shared, copy];
    let settings: *mut AnyObject = msg_send![&*info, dictionary];
    let url = NSURL::fileURLWithPath(&NSString::from_str(path));
    let _: () = msg_send![settings, setObject: &*NSString::from_str("NSPrintSaveJob"),
                                   forKey: &*NSString::from_str("NSPrintJobDisposition")];
    let _: () = msg_send![settings, setObject: &*url, forKey: &*NSString::from_str("NSPrintJobSavingURL")];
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
