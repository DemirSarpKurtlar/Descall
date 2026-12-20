//! WebView2 specifics of the main window: the boot-retry clean reload, page permissions
//! without prompts (Electron's session permission handlers) and the Retry / Quit dialog.

use tauri::{AppHandle, Manager, Runtime, WebviewWindow};

/// DevTools for every webview of the app (windowKeys.cjs canOpenDevTools): dev runs, or a
/// release build with `<app data>/devtools-enabled` (support opt-in). The tauri `devtools`
/// feature is on so the opt-in can work in release; without `.devtools(..)` a builder would then
/// default to on, so every WebviewWindowBuilder sets it from here. Read once per run.
pub fn devtools_allowed<R: Runtime>(app: &tauri::AppHandle<R>) -> bool {
    use tauri::Manager;
    static ALLOWED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ALLOWED.get_or_init(|| {
        let dir = app.path().app_data_dir().ok();
        descall_shell::window_keys::devtools_allowed(cfg!(debug_assertions), dir.as_deref(), |p| p.is_file())
    })
}

/// Script fallback for a clean reload: drop Service Workers and Cache Storage, reload.
const CLEAR_JS: &str = "(async()=>{try{for(const r of await navigator.serviceWorker.getRegistrations())await r.unregister();for(const k of await caches.keys())await caches.delete(k);}catch(e){}location.reload();})()";

/// clearAndReloadRenderer: Service Workers + Cache Storage + HTTP disk cache, then reload.
/// localStorage, IndexedDB and cookies stay (BOOT_RETRY_STORAGES).
pub fn clear_and_reload<R: Runtime>(window: &WebviewWindow<R>, why: &str) {
    log::warn!("[boot] clean reload ({why})");
    #[cfg(windows)]
    {
        let fallback = window.clone();
        let done = window.with_webview(|pw| unsafe {
            use webview2_com::Microsoft::Web::WebView2::Win32::{
                ICoreWebView2Profile2, ICoreWebView2_13, COREWEBVIEW2_BROWSING_DATA_KINDS_CACHE_STORAGE, COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE,
                COREWEBVIEW2_BROWSING_DATA_KINDS_SERVICE_WORKERS,
            };
            use windows_core::Interface;
            let r = (|| -> windows_core::Result<()> {
                let core = pw.controller().CoreWebView2()?;
                let profile: ICoreWebView2Profile2 = core.cast::<ICoreWebView2_13>()?.Profile()?.cast()?;
                let kinds = COREWEBVIEW2_BROWSING_DATA_KINDS_CACHE_STORAGE | COREWEBVIEW2_BROWSING_DATA_KINDS_SERVICE_WORKERS | COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE;
                let reload = core.clone();
                let handler = webview2_com::ClearBrowsingDataCompletedHandler::create(Box::new(move |_| {
                    let _ = reload.Reload();
                    Ok(())
                }));
                profile.ClearBrowsingData(kinds, &handler)
            })();
            if r.is_err() {
                if let Ok(core) = pw.controller().CoreWebView2() {
                    let _ = core.ExecuteScript(&windows_core::HSTRING::from(CLEAR_JS), None);
                }
            }
        });
        if done.is_err() {
            let _ = fallback.eval(CLEAR_JS);
        }
    }
    #[cfg(not(windows))]
    {
        let _ = window.eval(CLEAR_JS);
    }
}

/// Grant microphone / camera / autoplay to the app origin without a prompt, as Electron's
/// setPermissionRequestHandler did (descall_shell::clipboard::permission_decision); every
/// other request is refused without a prompt, as Electron refused it.
pub fn install_permission_handler<R: Runtime>(window: &WebviewWindow<R>) {
    #[cfg(windows)]
    {
        let _ = window.with_webview(|pw| unsafe {
            use descall_shell::clipboard::{permission_decision, PermissionKind};
            use webview2_com::Microsoft::Web::WebView2::Win32::*;
            let Ok(core) = pw.controller().CoreWebView2() else { return };
            let handler = webview2_com::PermissionRequestedEventHandler::create(Box::new(|_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut kind = COREWEBVIEW2_PERMISSION_KIND_UNKNOWN_PERMISSION;
                args.PermissionKind(&mut kind)?;
                let mut uri = windows_core::PWSTR::null();
                args.Uri(&mut uri)?;
                let uri = webview2_com::take_pwstr(uri);
                let k = match kind {
                    COREWEBVIEW2_PERMISSION_KIND_MICROPHONE => PermissionKind::Microphone,
                    COREWEBVIEW2_PERMISSION_KIND_CAMERA => PermissionKind::Camera,
                    COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY => PermissionKind::Autoplay,
                    COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ => PermissionKind::ClipboardRead,
                    COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS => PermissionKind::Notifications,
                    COREWEBVIEW2_PERMISSION_KIND_GEOLOCATION => PermissionKind::Geolocation,
                    _ => PermissionKind::Other,
                };
                // Allow the app's media, refuse the rest silently as Electron did: left at
                // "default", WebView2 showed its own Edge prompt ("tauri.localhost wants to show
                // notifications") over the app. Kinds the shared rules do not know are refused
                // too (T8), except multiple automatic downloads (exports); autoplay outside the
                // app keeps WebView2's default (T7).
                match permission_decision(k, &uri, cfg!(debug_assertions)) {
                    Some(true) => args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?,
                    Some(false) => args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?,
                    None if k == PermissionKind::Other && kind != COREWEBVIEW2_PERMISSION_KIND_MULTIPLE_AUTOMATIC_DOWNLOADS => {
                        args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?
                    }
                    None => {}
                }
                Ok(())
            }));
            let mut token = 0i64;
            let _ = core.add_PermissionRequested(&handler, &mut token);
            // Stored grants for the app origin (descall_shell::clipboard::pregranted): Electron's
            // setPermissionCheckHandler said yes to media on every check, so device names were
            // there before any call. A fresh WebView2 profile had no camera grant: Settings
            // listed one unnamed camera until the first video call.
            use windows_core::Interface;
            if let Ok(profile) = core.cast::<ICoreWebView2_13>().and_then(|c| c.Profile()) {
                if let Ok(p4) = profile.cast::<ICoreWebView2Profile4>() {
                    for (k, origin) in descall_shell::clipboard::pregranted(cfg!(debug_assertions)) {
                        let kind = match k {
                            PermissionKind::Microphone => COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
                            PermissionKind::Camera => COREWEBVIEW2_PERMISSION_KIND_CAMERA,
                            _ => continue,
                        };
                        let done = webview2_com::SetPermissionStateCompletedHandler::create(Box::new(|_| Ok(())));
                        let _ = p4.SetPermissionState(kind, &windows_core::HSTRING::from(origin), COREWEBVIEW2_PERMISSION_STATE_ALLOW, &done);
                    }
                }
            }
        });
    }
    #[cfg(not(windows))]
    {
        let _ = window;
    }
}

/// Electron never showed a browser menu or ran browser shortcuts. WebView2 does both (Back,
/// Reload, Save as, Print, More tools; Ctrl+R, F5, Alt+Left, Ctrl+P, Ctrl+Shift+I), which could
/// reload the app or navigate it away. Browser accelerator keys go off (editing keys such as
/// Ctrl+C/V/X/A/Z stay with the page); the default menu is trimmed to Electron's
/// (descall_shell::clipboard::electron_menu_items: edit items on a field, Copy on selected
/// text, else none). The page's own menus call preventDefault, so WebView2 never asks for them.
/// Password saving goes off here; autofill pop-ups are off through the builders
/// (general_autofill_enabled(false), Electron never showed either). electron-api-shim.js has
/// the same rules on the page side.
pub fn install_browser_guards<R: Runtime>(window: &WebviewWindow<R>) {
    #[cfg(windows)]
    {
        let _ = window.with_webview(|pw| unsafe {
            use webview2_com::Microsoft::Web::WebView2::Win32::*;
            use windows_core::Interface;
            let Ok(core) = pw.controller().CoreWebView2() else { return };
            if let Ok(settings) = core.Settings() {
                if let Ok(s3) = settings.cast::<ICoreWebView2Settings3>() {
                    let _ = s3.SetAreBrowserAcceleratorKeysEnabled(false);
                }
                // Autofill is off through general_autofill_enabled(false) on every app window
                // builder; WebView2's password manager has no builder switch.
                if let Ok(s4) = settings.cast::<ICoreWebView2Settings4>() {
                    let _ = s4.SetIsPasswordAutosaveEnabled(false);
                }
                if let Ok(s6) = settings.cast::<ICoreWebView2Settings6>() {
                    let _ = s6.SetIsSwipeNavigationEnabled(false);
                }
            }
            let Ok(core11) = core.cast::<ICoreWebView2_11>() else { return };
            let handler = webview2_com::ContextMenuRequestedEventHandler::create(Box::new(|_, args| {
                let Some(args) = args else { return Ok(()) };
                let target = args.ContextMenuTarget()?;
                let mut editable = windows_core::BOOL(0);
                target.IsEditable(&mut editable)?;
                let mut selection = windows_core::BOOL(0);
                let _ = target.HasSelection(&mut selection);
                let menu = args.MenuItems()?;
                let mut count = 0u32;
                menu.Count(&mut count)?;
                let mut items = Vec::with_capacity(count as usize);
                for i in 0..count {
                    let item = menu.GetValueAtIndex(i)?;
                    let mut name = windows_core::PWSTR::null();
                    item.Name(&mut name)?;
                    let mut kind = COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_COMMAND;
                    item.Kind(&mut kind)?;
                    items.push((webview2_com::take_pwstr(name), kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SEPARATOR));
                }
                let keep = descall_shell::clipboard::electron_menu_items(editable.as_bool(), selection.as_bool(), &items);
                if !keep.iter().any(|k| *k) {
                    args.SetHandled(true)?;
                    return Ok(());
                }
                for i in (0..count).rev() {
                    if !keep[i as usize] {
                        menu.RemoveValueAtIndex(i)?;
                    }
                }
                Ok(())
            }));
            let mut token = 0i64;
            let _ = core11.add_ContextMenuRequested(&handler, &mut token);
        });
    }
    #[cfg(not(windows))]
    {
        let _ = window;
    }
}

/// Page downloads (<a download> exports, blob: / data: files): WebView2's own download bubble
/// (an Edge flyout over the app) is replaced by what electronAPI.downloadFile does: the file
/// goes to Downloads under a free name (descall_shell::download) and is shown in Explorer.
pub fn on_download<R: Runtime>(webview: tauri::Webview<R>, event: tauri::webview::DownloadEvent<'_>) -> bool {
    use tauri::webview::DownloadEvent;
    use tauri::Manager;
    match event {
        DownloadEvent::Requested { destination, .. } => {
            let name = destination.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            if let Ok(dir) = webview.app_handle().path().download_dir() {
                if let Ok((_, safe)) = descall_shell::download::resolve_download_path(&dir, &name) {
                    *destination = descall_shell::download::unique_path(&dir, &safe, |p| p.exists());
                }
            }
            true
        }
        DownloadEvent::Finished { path, success, .. } => {
            if success {
                if let Some(p) = path {
                    use tauri_plugin_opener::OpenerExt;
                    let _ = webview.app_handle().opener().reveal_item_in_dir(&p);
                }
            }
            true
        }
        _ => true,
    }
}

static CRASH_RELOADS: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
static ASKING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Reload the main frame from any thread (WebView2 Reload; works while the renderer is hung).
fn reload<R: Runtime>(window: &WebviewWindow<R>) {
    #[cfg(windows)]
    {
        let _ = window.with_webview(|pw| unsafe {
            if let Ok(core) = pw.controller().CoreWebView2() {
                let _ = core.Reload();
            }
        });
    }
    #[cfg(not(windows))]
    {
        let _ = window.eval("location.reload()");
    }
}

/// WebView2 ProcessFailed on the main window (Electron render-process-gone / unresponsive /
/// child-process-gone). Before, a renderer crash left a dead page and was never reported.
/// The summary goes to the page's error reporting once the reloaded page has mounted.
pub fn on_process_failed<R: Runtime>(window: &WebviewWindow<R>, kind: i32) {
    use descall_shell::watchdog::{renderer_gone_action, RendererGone};
    use std::sync::atomic::Ordering;
    let app = window.app_handle().clone();
    let (action, name) = renderer_gone_action(kind, CRASH_RELOADS.load(Ordering::Acquire));
    if kind == 2 {
        // Hung, not gone: WebView2 repeats this report every few seconds while the page stays
        // hung. Reported once per hang; asked once, 10 s in, with the window on screen
        // (main.cjs 'unresponsive'). A live call keeps counting as busy until the user reloads.
        let (hang, new) = HANG.lock().map(|mut h| h.report(crate::state::now_ms())).unwrap_or((0, false));
        if !new {
            return;
        }
        crate::errors::report(descall_shell::main_errors::summary("render-process-gone", name, &format!("WebView2 process failed (kind {kind})")));
        let win = window.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(descall_shell::watchdog::HANG_ASK_AFTER_MS)).await;
            let visible = win.is_visible().unwrap_or(false) && !win.is_minimized().unwrap_or(false);
            if HANG.lock().map(|mut h| h.due(hang, visible)).unwrap_or(false) {
                ask(&win, kind);
            }
        });
        return;
    }
    if action != RendererGone::ReportOnly {
        // The page is gone: hold the report for the next document, and a live call cannot
        // survive this (the update deferral treats it as "call ended").
        crate::errors::detach();
        crate::commands::updates::reset_voice(&app);
        // The mini call card goes with the call (main.cjs resetVoiceBusyFromLifecycle hid it on
        // render-process-gone). Left up after a crash that ends at the dialog, its dead buttons
        // stayed on top of everything and, counted as a live call, held every quiet update.
        // Off this WebView2 callback: destroying a webview inside one can deadlock.
        let a = app.clone();
        tauri::async_runtime::spawn(async move { crate::commands::overlay::hide(&a) });
    }
    let summary = descall_shell::main_errors::summary("render-process-gone", name, &format!("WebView2 process failed (kind {kind})"));
    let restart_now = kind == 0 && browser_gone_restart(&app);
    if restart_now {
        // The restart can end the process before the report is posted: crash file first.
        crate::errors::report_durable(summary);
    } else {
        crate::errors::report(summary);
    }
    if kind == descall_shell::gpu_fallback::GPU_PROCESS_EXITED_KIND {
        on_gpu_crash(&app);
    }
    match action {
        RendererGone::ReportOnly => {}
        RendererGone::Reload => {
            CRASH_RELOADS.fetch_add(1, Ordering::AcqRel);
            log::warn!("[boot] {name}: reloading the page");
            reload(window);
        }
        RendererGone::Ask if restart_now => {
            log::warn!("[boot] {name}: WebView2 browser process gone, restarting the app");
            // Off this WebView2 callback (the restart tears the webview down).
            let a = app.clone();
            tauri::async_runtime::spawn(async move { crate::state::restart(&a) });
        }
        RendererGone::Ask => ask(window, kind),
    }
}

/// WebView2 browser process gone (kind 0): restart on our own unless the shell already did
/// within descall_shell::watchdog::BROWSER_RESTART_GAP_MS (then the Retry / Quit box, so a
/// browser that dies at every start never loops). Records the restart when it says yes.
fn browser_gone_restart<R: Runtime>(app: &AppHandle<R>) -> bool {
    use descall_shell::watchdog::{browser_gone_restarts, parse_restart_stamp, BROWSER_RESTART_FILE};
    let Some(dir) = crate::state::data_dir(app) else { return false };
    let path = dir.join(BROWSER_RESTART_FILE);
    let last = std::fs::read_to_string(&path).ok().and_then(|t| parse_restart_stamp(&t));
    let now = crate::state::now_ms();
    let quitting = crate::state::shell(app).quitting.load(std::sync::atomic::Ordering::Acquire);
    if !browser_gone_restarts(last, now, quitting) {
        return false;
    }
    // Without the stamp the next start could not tell it already restarted once: ask instead.
    std::fs::write(&path, now.to_string()).is_ok()
}

// ---- GPU process crashes (descall_shell::gpu_fallback, Electron gpuCrashPolicy.cjs) -------------

static GPU_CRASHES: std::sync::Mutex<Vec<u64>> = std::sync::Mutex::new(Vec::new());
static GPU_SAFE_MODE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static GPU_RESTARTING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// The WebView2 runtime the flag is keyed on ("" when it cannot be read).
fn webview_runtime() -> String {
    tauri::webview_version().unwrap_or_default()
}

/// Before the first window: software rendering for this run while a fallback flag from an
/// earlier run is active (main.rs browser_args()).
pub fn init_gpu_mode<R: Runtime>(app: &AppHandle<R>) {
    use descall_shell::gpu_fallback::{browser_args, flag_active, GPU_FALLBACK_FILE};
    let active = crate::state::data_dir(app)
        .and_then(|d| std::fs::read_to_string(d.join(GPU_FALLBACK_FILE)).ok())
        .is_some_and(|t| flag_active(&t, crate::state::now_ms(), &webview_runtime()));
    if active {
        log::warn!("[gpu] hardware acceleration off: repeated GPU process crashes on an earlier run");
    }
    GPU_SAFE_MODE.store(active, std::sync::atomic::Ordering::Release);
    crate::set_browser_args(browser_args(crate::BROWSER_ARGS, active));
}

/// One GPU process crash (WebView2 restarted it already). Repeated ones save the fallback flag
/// and restart in software mode, unless a call / voice session is live (the flag then applies
/// on the next start).
fn on_gpu_crash<R: Runtime>(app: &AppHandle<R>) {
    use std::sync::atomic::Ordering;
    let now = crate::state::now_ms();
    let busy = crate::commands::updates::live_busy(app);
    let plan = {
        let Ok(mut times) = GPU_CRASHES.lock() else { return };
        let plan = descall_shell::gpu_fallback::decide(&times, now, GPU_SAFE_MODE.load(Ordering::Acquire), busy, GPU_RESTARTING.load(Ordering::Acquire));
        *times = plan.crash_times.clone();
        plan
    };
    log::warn!("[gpu] GPU process crash {} in the last 10 min", plan.crash_times.len());
    if !plan.persist_fallback {
        return;
    }
    let saved = crate::state::data_dir(app)
        .map(|d| std::fs::write(d.join(descall_shell::gpu_fallback::GPU_FALLBACK_FILE), descall_shell::gpu_fallback::serialize_flag(now, &webview_runtime(), plan.crash_times.len())).is_ok())
        .unwrap_or(false);
    if !saved {
        // Without the flag a restart would come back on the same GPU path.
        log::warn!("[gpu] could not save the fallback flag");
        return;
    }
    log::warn!("[gpu] {} GPU crashes in a row: hardware acceleration off for the next starts", plan.crash_times.len());
    crate::errors::report_durable(descall_shell::main_errors::summary("gpu-fallback", "software-rendering", &format!("{} GPU process crashes in 10 min, hardware acceleration off for 7 days", plan.crash_times.len())));
    if plan.restart && !GPU_RESTARTING.swap(true, Ordering::AcqRel) {
        log::warn!("[gpu] restarting with hardware acceleration off");
        let a = app.clone();
        tauri::async_runtime::spawn(async move { crate::state::restart(&a) });
    }
}

/// Hung renderer episodes of the main window (descall_shell::watchdog::HangWatch).
static HANG: std::sync::Mutex<descall_shell::watchdog::HangWatch> = std::sync::Mutex::new(descall_shell::watchdog::HangWatch::new());

/// Native Retry / Cancel for a gone (kind 0 / 1) or hung (kind 2) page, one at a time.
fn ask<R: Runtime>(window: &WebviewWindow<R>, kind: i32) {
    use std::sync::atomic::Ordering;
    if ASKING.swap(true, Ordering::AcqRel) {
        return;
    }
    let app = window.app_handle().clone();
    let win = window.clone();
    tauri::async_runtime::spawn(async move {
        let hung = kind == 2;
        if hung {
            // main.cjs 'unresponsive': "Descall", Wait (default) / Reload.
            let message = crate::state::et(&app, "dialog.unresponsive", &[]);
            let detail = crate::state::et(&app, "dialog.unresponsiveDetail", &[]);
            let labels: Vec<(i32, String)> = descall_shell::watchdog::HANG_BUTTONS.iter().map(|(id, key)| (*id, crate::state::et(&app, key, &[]))).collect();
            // Modal to the main window, as Electron's showMessageBox(mainWindow, ...).
            #[cfg(windows)]
            let parent = win.hwnd().map(|h| h.0 as isize).unwrap_or(0);
            #[cfg(not(windows))]
            let parent = 0isize;
            let pressed = tauri::async_runtime::spawn_blocking(move || ask_hang(parent, &message, &detail, &labels)).await.unwrap_or(0);
            ASKING.store(false, Ordering::Release);
            if descall_shell::watchdog::hang_choice(pressed) == descall_shell::watchdog::HangChoice::Reload {
                log::warn!("[main] user reloaded the unresponsive page");
                reload(&win);
            }
            return;
        }
        let (title, detail) = (crate::state::et(&app, "dialog.openFailed", &[]), crate::state::et(&app, "dialog.openFailedDetail", &[]));
        let retry = tauri::async_runtime::spawn_blocking(move || ask_retry(&title, &detail)).await.unwrap_or(false);
        ASKING.store(false, Ordering::Release);
        match (kind, retry) {
            // Browser process gone: only a fresh start brings the WebView back.
            (0, true) => {
                crate::state::restart(&app);
            }
            (0, false) => {
                crate::state::set_quitting(&app);
                app.exit(0);
            }
            (_, true) => reload(&win),
            // Keep the window as it is.
            (_, false) => {}
        }
    });
}

/// Subscribe the main window to WebView2 ProcessFailed (see on_process_failed).
pub fn install_process_failed_handler<R: Runtime>(window: &WebviewWindow<R>) {
    #[cfg(windows)]
    {
        let win = window.clone();
        let _ = window.with_webview(move |pw| unsafe {
            use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_PROCESS_FAILED_KIND;
            let Ok(core) = pw.controller().CoreWebView2() else { return };
            let handler = webview2_com::ProcessFailedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                args.ProcessFailedKind(&mut kind)?;
                on_process_failed(&win, kind.0);
                Ok(())
            }));
            let mut token = 0i64;
            let _ = core.add_ProcessFailed(&handler, &mut token);
        });
    }
    #[cfg(not(windows))]
    {
        let _ = window;
    }
}

/// The hung-page dialog with Electron's own buttons (main.cjs 'unresponsive': title "Descall",
/// message + detail, Wait / Reload, Wait the default). A task dialog, since MessageBox has no
/// custom labels; TaskDialogIndirect is looked up at run time (comctl32 v6, which Tauri's
/// manifest selects), and a missing one answers Wait. Returns the pressed button id.
/// Blocking; call off the UI thread.
pub fn ask_hang(parent: isize, message: &str, detail: &str, buttons: &[(i32, String)]) -> i32 {
    #[cfg(windows)]
    unsafe {
        use windows::core::{BOOL, HRESULT, PCSTR, PCWSTR};
        use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
        use windows::Win32::UI::Controls::{TASKDIALOGCONFIG, TASKDIALOG_BUTTON, TDF_ALLOW_DIALOG_CANCELLATION, TDF_POSITION_RELATIVE_TO_WINDOW, TD_WARNING_ICON};
        type TaskDialogIndirectFn = unsafe extern "system" fn(*const TASKDIALOGCONFIG, *mut i32, *mut i32, *mut BOOL) -> HRESULT;
        let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
        let Ok(lib) = LoadLibraryW(windows::core::w!("comctl32.dll")) else { return descall_shell::watchdog::HANG_WAIT_ID };
        let Some(proc) = GetProcAddress(lib, PCSTR(c"TaskDialogIndirect".as_ptr().cast())) else { return descall_shell::watchdog::HANG_WAIT_ID };
        let task_dialog: TaskDialogIndirectFn = std::mem::transmute(proc);
        let (title, main, content) = (wide(descall_shell::channel::CURRENT.product_name), wide(message), wide(detail));
        let labels: Vec<Vec<u16>> = buttons.iter().map(|(_, l)| wide(l)).collect();
        let items: Vec<TASKDIALOG_BUTTON> = buttons.iter().zip(&labels).map(|((id, _), l)| TASKDIALOG_BUTTON { nButtonID: *id, pszButtonText: PCWSTR(l.as_ptr()) }).collect();
        let mut config = TASKDIALOGCONFIG {
            cbSize: std::mem::size_of::<TASKDIALOGCONFIG>() as u32,
            hwndParent: windows::Win32::Foundation::HWND(parent as *mut core::ffi::c_void),
            dwFlags: TDF_ALLOW_DIALOG_CANCELLATION | TDF_POSITION_RELATIVE_TO_WINDOW,
            pszWindowTitle: PCWSTR(title.as_ptr()),
            pszMainInstruction: PCWSTR(main.as_ptr()),
            pszContent: PCWSTR(content.as_ptr()),
            cButtons: items.len() as u32,
            pButtons: items.as_ptr(),
            nDefaultButton: descall_shell::watchdog::HANG_DEFAULT_ID,
            ..Default::default()
        };
        config.Anonymous1.pszMainIcon = TD_WARNING_ICON;
        let mut pressed = 0i32;
        if task_dialog(&config, &mut pressed, std::ptr::null_mut(), std::ptr::null_mut()).is_err() {
            return descall_shell::watchdog::HANG_WAIT_ID;
        }
        pressed
    }
    #[cfg(not(windows))]
    {
        let _ = (parent, message, detail, buttons);
        descall_shell::watchdog::HANG_WAIT_ID
    }
}

/// Native "Descall could not open" with Retry / Cancel(quit). Blocking; call off the UI thread.
pub fn ask_retry(title: &str, detail: &str) -> bool {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, IDRETRY, MB_ICONWARNING, MB_RETRYCANCEL, MB_SETFOREGROUND};
        use windows_core::HSTRING;
        MessageBoxW(None, &HSTRING::from(detail), &HSTRING::from(title), MB_RETRYCANCEL | MB_ICONWARNING | MB_SETFOREGROUND) == IDRETRY
    }
    #[cfg(not(windows))]
    {
        let _ = (title, detail);
        true
    }
}

/// WebView2 MemoryUsageTargetLevel (ICoreWebView2_19, Runtime 114+; older runtimes ignore it).
/// The page keeps running either way (no TrySuspend).
pub fn set_memory_low<R: Runtime>(window: &WebviewWindow<R>, low: bool) {
    #[cfg(windows)]
    {
        let _ = window.with_webview(move |pw| unsafe {
            use webview2_com::Microsoft::Web::WebView2::Win32::{
                ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
            };
            use windows_core::Interface;
            let Ok(core) = pw.controller().CoreWebView2() else { return };
            let Ok(core19) = core.cast::<ICoreWebView2_19>() else { return };
            let level = if low { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
            let _ = core19.SetMemoryUsageTargetLevel(level);
        });
    }
    #[cfg(not(windows))]
    {
        let _ = (window, low);
    }
}

/// The main window went to the background or came back, or a call started / ended:
/// re-evaluate its memory target (descall_shell::memory_target). Low only after the window
/// stayed hidden / minimized for LOW_AFTER_MS without a call; Normal again at once.
pub fn update_main_memory<R: Runtime>(app: &tauri::AppHandle<R>) {
    use descall_shell::memory_target::{Level, Step};
    let Some(w) = crate::state::main_window(app) else { return };
    // Read the window first: is_visible / is_minimized can wait for the event loop, never
    // with the lock held.
    let level = main_memory_level(app, &w);
    let step = crate::state::shell(app).memory.lock().unwrap().want(level);
    match step {
        Step::Keep => {}
        Step::NormalNow => {
            log::info!("[memory] main window target normal");
            set_memory_low(&w, false);
        }
        Step::LowLater { gen, ms } => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(ms)).await;
                let Some(w) = crate::state::main_window(&app) else { return };
                let still = main_memory_level(&app, &w);
                let due = crate::state::shell(&app).memory.lock().unwrap().due(gen, still);
                if due && still == Level::Low {
                    log::info!("[memory] main window in the background: target low");
                    set_memory_low(&w, true);
                }
            });
        }
    }
}

/// An admin window (admin.rs) was minimized, restored, focused or blurred: re-evaluate its
/// memory target (descall_shell::memory_target::wanted_secondary). Same timing as the main
/// window: Low only after LOW_AFTER_MS out of use, Normal again at once on focus. `target` is
/// that window's own state (the event handler keeps it).
pub fn update_secondary_memory<R: Runtime>(w: &WebviewWindow<R>, target: &std::sync::Arc<std::sync::Mutex<descall_shell::memory_target::Target>>) {
    use descall_shell::memory_target::{Level, Step};
    let level = secondary_memory_level(w);
    let step = target.lock().unwrap_or_else(|e| e.into_inner()).want(level);
    match step {
        Step::Keep => {}
        Step::NormalNow => {
            log::info!("[memory] {} target normal", w.label());
            set_memory_low(w, false);
        }
        Step::LowLater { gen, ms } => {
            let w = w.clone();
            let target = target.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(ms)).await;
                // Closed in the meantime: the getters fail and nothing is set.
                if w.is_visible().is_err() {
                    return;
                }
                let still = secondary_memory_level(&w);
                let due = target.lock().unwrap_or_else(|e| e.into_inner()).due(gen, still);
                if due && still == Level::Low {
                    log::info!("[memory] {} out of use: target low", w.label());
                    set_memory_low(&w, true);
                }
            });
        }
    }
}

fn secondary_memory_level<R: Runtime>(w: &WebviewWindow<R>) -> descall_shell::memory_target::Level {
    descall_shell::memory_target::wanted_secondary(w.is_focused().unwrap_or(true), w.is_visible().unwrap_or(true), w.is_minimized().unwrap_or(false))
}

fn main_memory_level<R: Runtime>(app: &tauri::AppHandle<R>, w: &WebviewWindow<R>) -> descall_shell::memory_target::Level {
    let backgrounded = !w.is_visible().unwrap_or(true) || w.is_minimized().unwrap_or(false);
    let busy = crate::state::shell(app).voice_busy.load(std::sync::atomic::Ordering::Acquire) || crate::commands::overlay::is_visible(app);
    descall_shell::memory_target::wanted(backgrounded, busy)
}
