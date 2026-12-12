//! Packaged boot smoke (`--descall-smoke-boot` / `DESCALL_SMOKE=boot`): the glue around
//! descall_shell::smoke. The page's boot reports (app_boot_state) and forwarded warnings
//! (app_log) feed a sample, a DOM probe runs in the main window every POLL_MS, and the
//! process exits 0 only once the page mounted and painted (1 on a failure or the timeout).
//! CI runs it on the macOS build; any platform can.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use descall_shell::smoke::{self, Probe, Sample};
use tauri::{AppHandle, Runtime};

use crate::state;

static ACTIVE: AtomicBool = AtomicBool::new(false);
static SAMPLE: Mutex<Option<Sample>> = Mutex::new(None);

/// Smoke mode on for this run (main(), before the app is built).
pub fn init(argv: &[String]) -> bool {
    let on = smoke::requested(argv, std::env::var(smoke::ENV).ok().as_deref());
    if on {
        ACTIVE.store(true, Ordering::Release);
        *SAMPLE.lock().unwrap() = Some(Sample::default());
        log::info!("[smoke] boot smoke requested");
    }
    on
}

pub fn active() -> bool {
    ACTIVE.load(Ordering::Acquire)
}

fn with_sample(f: impl FnOnce(&mut Sample)) {
    if let Some(s) = SAMPLE.lock().unwrap().as_mut() {
        f(s);
    }
}

/// A boot milestone from the main page (app_boot_state, already normalized).
pub fn note_phase(phase: &str) {
    if !active() {
        return;
    }
    with_sample(|s| match phase {
        "app-mounted" => s.mounted = true,
        "inline-missing" => s.inline_missing = true,
        p if descall_shell::watchdog::ends_paint_watch(p) => s.painted = true,
        _ => {}
    });
}

/// A forwarded page warning (app_log): counts inline scripts the CSP blocked.
pub fn note_log(message: &str) {
    if active() && smoke::is_inline_csp_violation(message) {
        with_sample(|s| s.csp_inline_blocked += 1);
    }
}

/// The page's answer to descall_shell::smoke::PROBE_JS (commands::app::app_smoke_probe).
/// Main window only; ignored outside smoke mode.
pub fn record_probe(label: &str, probe: &serde_json::Value) {
    if label != state::MAIN || !active() {
        return;
    }
    let p = Probe::from_json(probe);
    with_sample(|s| s.probe = Some(p));
}

/// Runs the probe loop until a verdict, then reports it and exits (setup, smoke mode only).
pub fn start<R: Runtime>(app: &AppHandle<R>) {
    if !active() {
        return;
    }
    // The window is the thing being tested: on screen whatever the start mode said.
    state::show_main(app);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let started = Instant::now();
        loop {
            tokio::time::sleep(Duration::from_millis(smoke::POLL_MS)).await;
            if let Some(w) = state::main_window(&app) {
                let _ = w.eval(smoke::PROBE_JS);
            }
            let elapsed = started.elapsed().as_millis() as u64;
            let sample = SAMPLE.lock().unwrap().clone().unwrap_or_default();
            let verdict = smoke::evaluate(&sample, elapsed, smoke::TIMEOUT_MS);
            if !verdict.done {
                continue;
            }
            let line = smoke::result_json(&verdict, &sample, elapsed, std::env::consts::OS);
            println!("DESCALL_SMOKE {line}");
            if verdict.ok {
                log::info!("[smoke] PASS {line}");
            } else {
                log::error!("[smoke] FAIL {line}");
            }
            if let Ok(path) = std::env::var(smoke::RESULT_ENV) {
                if !path.trim().is_empty() {
                    let _ = std::fs::write(path.trim(), format!("{line}\n"));
                }
            }
            if verdict.ok {
                let hold = smoke::hold_ms(std::env::var(smoke::HOLD_ENV).ok().as_deref());
                if hold > 0 {
                    tokio::time::sleep(Duration::from_millis(hold)).await;
                }
            }
            let code = if verdict.ok { 0 } else { 1 };
            log::logger().flush();
            // Backstop: the process ends even if the event loop never gets to the exit.
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(10));
                std::process::exit(code);
            });
            app.exit(code);
            return;
        }
    });
}
