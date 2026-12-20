use std::sync::atomic::Ordering;

use descall_shell::watchdog;
use tauri::{AppHandle, Runtime, WebviewWindow};

use crate::state::{self, shell};

/// app-version.
#[tauri::command]
pub fn app_version<R: Runtime>(app: AppHandle<R>) -> String {
    app.package_info().version.to_string()
}

/// app:locale: tray, capsules, overlay and dialogs follow the UI language.
#[tauri::command]
pub fn app_set_locale<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>, locale: String) {
    if !descall_shell::bridge::sets_ui_locale(window.label()) {
        return;
    }
    let locale: String = locale.chars().take(16).collect();
    if state::set_ui_locale(&app, &locale) {
        crate::premium::set_locale(&locale);
        crate::tray::rebuild(&app);
        #[cfg(target_os = "macos")]
        crate::app_menu::rebuild(&app);
        crate::commands::overlay::refresh_language(&app);
    }
}

/// app:boot-retry ("Tekrar dene"): Service Worker + Cache Storage + HTTP cache, then reload.
/// localStorage, IndexedDB and cookies are never touched (the session lives there).
#[tauri::command]
pub fn app_boot_retry<R: Runtime>(window: WebviewWindow<R>) {
    if window.label() != state::MAIN {
        return;
    }
    log::warn!("[boot] page asked for a boot retry");
    crate::webview::clear_and_reload(&window, "page-retry");
}

/// app:boot-state milestones (index.html / React). Feeds the paint watchdog; app-mounted also
/// finishes the migrator's health handshake on a migrated start (crate::migration).
#[tauri::command]
pub fn app_boot_state<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>, phase: String, ms: f64) {
    if window.label() != state::MAIN {
        return;
    }
    let Some(report) = watchdog::normalize_boot_report(&phase, ms) else { return };
    crate::smoke::note_phase(report.phase);
    log::info!("[boot] page {} ({} ms)", report.phase, report.ms.map(|m| m.to_string()).unwrap_or_else(|| "?".into()));
    {
        let sh = shell(&app);
        let mut b = sh.boot.lock().unwrap();
        if watchdog::ends_paint_watch(report.phase) {
            b.painted = true;
        }
        if report.phase == "app-mounted" {
            b.mounted = true;
        }
    }
    if report.phase == "app-mounted" {
        crate::migration::on_app_mounted(&app);
        // Main-process errors queued so far (and the previous run's crash) to Sentry.
        crate::errors::attach();
    }
    // The boot splash is on screen: show the window now on a normal start, not only once the
    // main bundle has run (PageLoadEvent::Finished in main.rs, which stays as the fallback).
    if report.phase == "splash" && shell(&app).show_on_load.load(Ordering::Acquire) {
        let mounted = shell(&app).boot.lock().unwrap().mounted;
        if !mounted && !window.is_visible().unwrap_or(true) {
            state::show_main(&app);
        }
    }
    if report.phase == "inline-missing" {
        log::error!("[boot] index.html inline boot scripts did not run (CSP hash mismatch?)");
    }
}

/// Page warnings and errors to main.log (Electron: console-message -> main.log): the shim
/// sends console.warn / console.error of the first minute, uncaught errors, unhandled
/// rejections and CSP violations. Tokens are dropped, lines capped and rate limited.
#[tauri::command]
pub fn app_log<R: Runtime>(window: WebviewWindow<R>, level: String, message: String) {
    use descall_shell::logfile;
    // Before the rate limit: the boot smoke counts every blocked inline script.
    if window.label() == state::MAIN {
        crate::smoke::note_log(&message);
    }
    static RATE: std::sync::Mutex<(u64, u32)> = std::sync::Mutex::new((0, 0));
    let Ok(mut rate) = RATE.lock() else { return };
    let (next, allowed) = logfile::renderer_rate(*rate, state::now_ms());
    *rate = next;
    drop(rate);
    if !allowed {
        return;
    }
    let line = logfile::renderer_message(&message);
    if level == "error" {
        log::error!("[renderer:{}] {line}", window.label());
    } else {
        log::warn!("[renderer:{}] {line}", window.label());
    }
}

/// The boot smoke's DOM probe answer (crate::smoke, descall_shell::smoke::PROBE_JS).
#[tauri::command]
pub fn app_smoke_probe<R: Runtime>(window: WebviewWindow<R>, probe: serde_json::Value) {
    crate::smoke::record_probe(window.label(), &probe);
}

/// native-theme:reduced-transparency (sendSync in Electron; the shim answers from the boot
/// snapshot and this command refreshes it).
#[tauri::command]
pub fn app_reduced_transparency() -> bool {
    crate::platform::reduced_transparency()
}

/// voice:set-busy: DM / group / server voice (ringing counts). Main window only.
#[tauri::command]
pub fn voice_set_busy<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>, busy: bool) {
    if window.label() != state::MAIN {
        return;
    }
    if shell(&app).voice_busy.swap(busy, Ordering::AcqRel) != busy {
        crate::commands::updates::note_busy(&app);
        // A call in the tray keeps the page at its normal memory target.
        crate::webview::update_main_memory(&app);
    }
}

/// activity:set-busy: unsent composer text, an upload or a voice-message recording.
#[tauri::command]
pub fn activity_set_busy<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>, busy: bool) {
    if window.label() != state::MAIN {
        return;
    }
    if shell(&app).user_busy.swap(busy, Ordering::AcqRel) != busy {
        crate::commands::updates::note_busy(&app);
    }
}

/// game:set-busy: the page's activity scan found a game running. Holds automatic update
/// checks, downloads and restarts (descall_shell::deferral "gaming") together with the Windows
/// full-screen state. `exes` = the running games' exe names: remembered (known-games.json) so a
/// later cold start knows the game before the page has scanned (descall_shell::game_procs).
#[tauri::command]
pub fn game_set_busy<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>, busy: bool, exes: Option<Vec<String>>) {
    if window.label() != state::MAIN {
        return;
    }
    if busy {
        if let Some(exes) = exes.filter(|e| !e.is_empty()) {
            crate::commands::updates::learn_games(&app, &exes);
        }
    }
    if shell(&app).game_busy.swap(busy, Ordering::AcqRel) != busy {
        crate::commands::updates::note_busy(&app);
        if busy {
            crate::commands::updates::note_game_started(&app);
        }
    }
}

/// The pending descall:// link (cold start or second launch), taken once: the page routes it
/// with frontend/src/lib/deepLinks.js. Main window only.
#[tauri::command]
pub fn deep_link_take<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>) -> Option<String> {
    if window.label() != state::MAIN {
        return None;
    }
    shell(&app).deep_link.lock().unwrap().take()
}
