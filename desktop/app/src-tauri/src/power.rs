//! Wake, lock / unlock and Windows shutdown (descall_shell::power): a hidden top-level window
//! on its own thread receives WM_POWERBROADCAST, WM_WTSSESSION_CHANGE and WM_ENDSESSION, as
//! Electron's powerMonitor and its session-end handling did.
//!
//! - wake / unlock: look for an update 5 s later (main.cjs scheduleBackgroundUpdateChecks);
//! - lock: a staged update may install now (evaluatePendingUpdate('lock-screen'));
//! - shutdown / sign-out: the pages get app:will-quit and a moment for their unload work
//!   before Windows ends the process (no update install there, like Electron);
//! - display change (WM_DISPLAYCHANGE, work area), wake, lock / unlock: the main window's fit
//!   waits until the monitor layout settled and never runs while locked (boot.rs
//!   note_window_event; Electron screen 'display-added' / 'display-removed' / 'display-metrics-changed').

use tauri::{AppHandle, Wry};

#[cfg(windows)]
pub fn start(app: &AppHandle<Wry>) {
    win::start(app.clone());
}

#[cfg(not(windows))]
pub fn start(_app: &AppHandle<Wry>) {}

/// Acts on one event (shared by the Win32 watcher and the tests' source checks).
#[allow(dead_code)]
fn handle(app: &AppHandle<Wry>, ev: descall_shell::power::PowerEvent) {
    use descall_shell::power::{reaction, window_note, Reaction};
    // The main window is never fitted to a layout that is still changing or locked away
    // (descall_shell::window_fit::DisplayCalm; boot.rs fit_minimum_to_monitor).
    if let Some(note) = window_note(ev) {
        crate::boot::note_window_event(app, note);
    }
    match reaction(ev) {
        Reaction::Check { reason, delay_ms } => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
                let _ = crate::commands::updates::check(app, reason).await;
            });
        }
        Reaction::Evaluate { reason } => crate::commands::updates::evaluate(app, reason),
        Reaction::Unload { budget_ms } => unload_for_session_end(app, budget_ms),
        Reaction::None => {}
    }
}

/// Called on the watcher thread while Windows waits for WM_ENDSESSION to return: tell the
/// pages (the same app:will-quit the quit path sends, state::after_unload) and hold the
/// message long enough for their pagehide work. The process ends right after.
#[allow(dead_code)]
fn unload_for_session_end(app: &AppHandle<Wry>, budget_ms: u64) {
    use tauri::{Emitter, Manager};
    crate::state::set_quitting(app);
    let pages: Vec<String> = app.webview_windows().into_keys().filter(|l| descall_shell::bridge::unloads_on_quit(l)).collect();
    if pages.is_empty() {
        return;
    }
    log::info!("[power] session ending: unloading {} page(s)", pages.len());
    for label in &pages {
        let _ = app.emit_to(label.as_str(), "app:will-quit", ());
    }
    let wait = crate::state::QUIT_UNLOAD_GRACE_MS.min(budget_ms);
    std::thread::sleep(std::time::Duration::from_millis(wait));
    log::logger().flush();
}

#[cfg(windows)]
mod win {
    use std::sync::OnceLock;

    use descall_shell::power::{classify, WM_QUERYENDSESSION};
    use tauri::{AppHandle, Wry};
    use windows::core::w;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::System::RemoteDesktop::{WTSRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION};
    use windows::Win32::UI::WindowsAndMessaging::*;

    static APP: OnceLock<AppHandle<Wry>> = OnceLock::new();

    unsafe extern "system" fn proc_(h: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
        if msg == WM_QUERYENDSESSION {
            // Never block shutdown (Electron did not either).
            return LRESULT(1);
        }
        if let (Some(app), Some(ev)) = (APP.get(), classify(msg, wp.0)) {
            super::handle(app, ev);
            if msg == descall_shell::power::WM_ENDSESSION {
                return LRESULT(0);
            }
        }
        DefWindowProcW(h, msg, wp, lp)
    }

    pub fn start(app: AppHandle<Wry>) {
        if APP.set(app).is_err() {
            return;
        }
        let _ = std::thread::Builder::new().name("power-watch".into()).spawn(|| unsafe {
            let Ok(inst) = GetModuleHandleW(None) else { return };
            let class = w!("DescallPowerWatch");
            let wc = WNDCLASSW { lpfnWndProc: Some(proc_), hInstance: inst.into(), lpszClassName: class, ..Default::default() };
            RegisterClassW(&wc);
            // A hidden top-level window: message-only windows get no broadcasts (power,
            // end-session).
            let Ok(h) = CreateWindowExW(WS_EX_TOOLWINDOW, class, w!(""), WS_POPUP, 0, 0, 0, 0, None, None, Some(inst.into()), None) else { return };
            let _ = WTSRegisterSessionNotification(h, NOTIFY_FOR_THIS_SESSION);
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn started_from_setup_and_uses_the_quit_unload_event() {
        let main = include_str!("main.rs");
        assert!(main.contains("power::start("), "main.rs starts the power watcher");
        let src = include_str!("power.rs");
        assert!(src.contains("\"app:will-quit\""), "shutdown sends the same unload event as quit");
        assert!(src.contains("updates::check(app, reason)"), "wake / unlock look for an update");
        assert!(src.contains("updates::evaluate(app, reason)"), "lock re-runs the install decision");
        let session_end = &src[src.find("fn unload_for_session_end").unwrap()..src.find("#[cfg(windows)]\nmod win").unwrap()];
        assert!(!session_end.contains("install("), "never installs an update on shutdown (Electron did not)");
        let handle = &src[src.find("fn handle(").unwrap()..src.find("fn unload_for_session_end").unwrap()];
        assert!(handle.contains("boot::note_window_event(app, note)"), "display changes, wake and lock reach the window fit");
    }
}
