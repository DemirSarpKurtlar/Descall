//! Main-process errors: to admin > Error logs straight from the shell (POST /api/errors,
//! descall_shell::main_errors::report_body) and to the page as `app:main-error`
//! (electronAPI.onMainError), whose Sentry client reports them (frontend/src/lib/sentry.js
//! reportMainProcessError). Rules in descall_shell::main_errors (scrubbed summaries, queue until
//! the page has mounted, crash file kept until delivered, main-thread hang watch).
//!
//! Release builds abort on panic, so the hook writes the summary to the crash file in the app
//! data folder; the next start posts it to Error logs itself (no page needed) and deletes the
//! file only once the backend took it. Before, the file was handed to the page at app-mounted
//! and deleted at once, and the page posted it from its error reporter 3 s later: a second
//! crash within those seconds lost it, and a frozen (deadlocked) app never wrote one at all.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex, OnceLock};
use std::time::{Duration, Instant};

use descall_shell::main_errors::{self, CrashFileStep, HangStep, MainThreadWatch, Relay, Summary, CRASH_FILE};
use tauri::{AppHandle, Runtime};

static RELAY: LazyLock<Mutex<Relay>> = LazyLock::new(|| Mutex::new(Relay::default()));
static THROTTLE: Mutex<main_errors::ReportThrottle> = Mutex::new(main_errors::ReportThrottle::new());
static CRASH_PATH: OnceLock<PathBuf> = OnceLock::new();
/// Set once the app handle exists: the hook can emit to a page that is already attached.
type EmitHook = Box<dyn Fn(&Summary) + Send + Sync>;
static EMIT: OnceLock<EmitHook> = OnceLock::new();
/// The signed-in session, so the row names its user (None: an anonymous row).
type TokenReader = Box<dyn Fn() -> Option<String> + Send + Sync>;
static TOKEN: OnceLock<TokenReader> = OnceLock::new();

/// Same backend as the page (frontend/src/config/api.js PRODUCTION_URL, clientErrorReportUrl).
pub const REPORT_ENDPOINT: &str = "https://des-call.onrender.com/api/errors";
/// Render can take a while to wake up.
const REPORT_TIMEOUT: Duration = Duration::from_secs(30);

/// First thing in main(): panics during plugin setup (before `init`) still reach the crash
/// file. Same folder as Tauri's app_data_dir: `%APPDATA%\<identifier>`.
pub fn init_early() {
    if let Some(appdata) = std::env::var_os("APPDATA") {
        let _ = CRASH_PATH.set(PathBuf::from(appdata).join(descall_shell::channel::CURRENT.identifier).join(CRASH_FILE));
    }
}

/// Call in setup, once the data folder is known: posts the previous run's crash (if any) and
/// starts the main-thread hang watch.
pub fn init<R: Runtime>(app: &AppHandle<R>) {
    if let Some(dir) = crate::state::data_dir(app) {
        let _ = CRASH_PATH.set(dir.join(CRASH_FILE));
    }
    let h = app.clone();
    let _ = EMIT.set(Box::new(move |s: &Summary| crate::state::to_main(&h, "app:main-error", s.clone())));
    let t = app.clone();
    let _ = TOKEN.set(Box::new(move || crate::secure_store::get(&t, crate::secure_store::TOKEN)));
    forward_previous_crash();
    start_hang_watch(app);
}

fn send(list: Vec<Summary>) {
    if let Some(emit) = EMIT.get() {
        for s in &list {
            emit(s);
        }
    }
}

/// A shell-side error (renderer process gone, ...): logged, posted to Error logs, then to the
/// page (Sentry only: it is marked as reported).
pub fn report(s: Summary) {
    report_with(s, false);
}

/// [`report`] for a failure the shell restarts after (the WebView2 browser process died, GPU
/// safe mode): the summary goes to the crash file first, so a restart that ends the process
/// before the post is done still gets it into Error logs at the next start.
pub fn report_durable(s: Summary) {
    report_with(s, true);
}

fn report_with(mut s: Summary, durable: bool) {
    log::error!("[main] {}: {}: {}", s.kind, s.name, s.message);
    // The same report again within half an hour (a GPU driver that keeps crashing, one hung
    // page episode after another): in main.log only (main_errors::ReportThrottle).
    if !THROTTLE.lock().map(|mut t| t.allow(&s, crate::state::now_ms())).unwrap_or(true) {
        log::info!("[main] {} not sent again (same report a moment ago)", s.kind);
        return;
    }
    let file = durable
        .then(|| CRASH_PATH.get())
        .flatten()
        .map(|p| {
            let at = crate::state::now_ms();
            let _ = std::fs::write(p, main_errors::encode_crash(&s, at));
            (p.clone(), at, 0)
        });
    deliver(s.clone(), file);
    s.reported = true;
    let out = RELAY.lock().map(|mut r| r.push(s)).unwrap_or_default();
    send(out);
}

fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

/// POST one summary to /api/errors on the async runtime (it keeps running while the event
/// loop is stuck). `file`: the crash file it came from (path, written at, tries so far), which
/// the answer removes or keeps for the next start (main_errors::after_delivery).
fn deliver(s: Summary, file: Option<(PathBuf, u64, u32)>) {
    let body = main_errors::report_body(&s, app_version(), crate::state::now_ms());
    let token = TOKEN.get().and_then(|read| read());
    tauri::async_runtime::spawn(async move {
        let status = post(&body, token).await;
        match status {
            Some(code) if (200..300).contains(&code) => log::info!("[main] {} sent to Error logs", s.kind),
            other => log::warn!("[main] {} not sent to Error logs ({other:?})", s.kind),
        }
        if let Some((path, at, tries)) = file {
            match main_errors::after_delivery(status, tries) {
                CrashFileStep::Delete => {
                    let _ = std::fs::remove_file(&path);
                }
                CrashFileStep::Retry(n) => {
                    let _ = std::fs::write(&path, main_errors::encode_crash_tries(&s, at, n));
                }
            }
        }
    });
}

async fn post(body: &serde_json::Value, token: Option<String>) -> Option<u16> {
    let client = crate::tls::client_builder().user_agent(main_errors::report_user_agent(app_version())).timeout(REPORT_TIMEOUT).build().ok()?;
    let mut req = client.post(REPORT_ENDPOINT).json(body);
    if let Some(t) = token.filter(|t| !t.is_empty()) {
        req = req.bearer_auth(t);
    }
    req.send().await.ok().map(|r| r.status().as_u16())
}

/// The previous run's crash file: to Error logs now (the file stays until the backend has it),
/// and to the page's Sentry once it mounts.
fn forward_previous_crash() {
    let Some(p) = CRASH_PATH.get() else { return };
    let Ok(bytes) = std::fs::read(p) else { return };
    let now = crate::state::now_ms();
    let Some(mut prev) = main_errors::decode_crash(&bytes, now) else {
        // Unreadable or older than a week.
        let _ = std::fs::remove_file(p);
        return;
    };
    let at = serde_json::from_slice::<serde_json::Value>(&bytes).ok().and_then(|v| v.get("at").and_then(serde_json::Value::as_u64)).unwrap_or(now);
    log::warn!("[main] previous run ended with {}: {}", prev.kind, prev.message);
    deliver(prev.clone(), Some((p.clone(), at, main_errors::crash_tries(&bytes))));
    prev.reported = true;
    if let Ok(mut r) = RELAY.lock() {
        r.push(prev);
    }
}

/// From the panic hook: never blocks (try_lock), never panics.
pub fn on_panic(info: &std::panic::PanicHookInfo<'_>) {
    let thread = std::thread::current();
    let s = main_errors::panic_summary(&main_errors::payload_text(info.payload()), info.location().map(|l| l.file()), info.location().map(|l| l.line()), thread.name());
    if cfg!(panic = "abort") {
        // The process ends right after this hook: an event would never be delivered.
        if let Some(p) = CRASH_PATH.get() {
            let _ = std::fs::write(p, main_errors::encode_crash(&s, crate::state::now_ms()));
        }
        return;
    }
    let out = RELAY.try_lock().map(|mut r| r.push(s)).unwrap_or_default();
    send(out);
}

// ---- main thread breadcrumbs and hang watch ---------------------------------------------------

/// What the event loop started last: (what, started, returned at), monotonic ms.
type Crumb = (String, u64, Option<u64>);
static CRUMB: Mutex<Option<Crumb>> = Mutex::new(None);
/// A modal loop of ours runs on the event loop (the window menu): pings wait on purpose.
static MODAL: AtomicBool = AtomicBool::new(false);
static BEAT: AtomicU64 = AtomicU64::new(0);
static PING_PENDING: AtomicBool = AtomicBool::new(false);
static CLOCK: LazyLock<Instant> = LazyLock::new(Instant::now);

fn mono_ms() -> u64 {
    CLOCK.elapsed().as_millis() as u64
}

/// The event loop starts `what` (an IPC command, a window event). Never blocks.
pub fn crumb(what: &str) {
    if let Ok(mut c) = CRUMB.try_lock() {
        *c = Some((what.chars().take(80).collect(), mono_ms(), None));
    }
}

/// The last [`crumb`] returned.
pub fn crumb_done() {
    if let Ok(mut c) = CRUMB.try_lock() {
        if let Some((_, _, done)) = c.as_mut() {
            *done = Some(mono_ms());
        }
    }
}

/// The event loop enters / leaves a modal loop of ours (TrackPopupMenu).
pub fn set_modal(on: bool) {
    MODAL.store(on, Ordering::Release);
}

fn last_crumb() -> String {
    let now = mono_ms();
    match CRUMB.try_lock().ok().and_then(|c| c.clone()) {
        Some((what, _, Some(done))) => main_errors::breadcrumb(&what, true, now.saturating_sub(done)),
        Some((what, started, None)) => main_errors::breadcrumb(&what, false, now.saturating_sub(started)),
        None => String::new(),
    }
}

/// A watchdog thread pings the event loop every HANG_TICK_MS; HANG_AFTER_MS without an answer
/// is reported once, with the last breadcrumb: crash file first (a user who ends the frozen
/// app from Task Manager still gets it into Error logs at the next start), then straight to
/// Error logs from the async runtime, which is not stuck.
fn start_hang_watch<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    let _ = std::thread::Builder::new().name("descall-hang-watch".into()).spawn(move || {
        BEAT.store(mono_ms(), Ordering::Release);
        let mut watch = MainThreadWatch::new(mono_ms());
        let mut seen = 0u64;
        loop {
            std::thread::sleep(Duration::from_millis(main_errors::HANG_TICK_MS));
            if !PING_PENDING.swap(true, Ordering::AcqRel) {
                let sent = app.run_on_main_thread(|| {
                    BEAT.store(mono_ms(), Ordering::Release);
                    PING_PENDING.store(false, Ordering::Release);
                });
                if sent.is_err() {
                    return; // the event loop is gone: the app is quitting
                }
            }
            let beat = BEAT.load(Ordering::Acquire);
            if beat > seen {
                seen = beat;
                if let Some(ms) = watch.beat(beat) {
                    log::warn!("[main] event loop answers again after {} s", ms / 1000);
                }
            }
            if let HangStep::Hung(ms) = watch.tick(mono_ms(), MODAL.load(Ordering::Acquire)) {
                let s = main_errors::hang_summary(ms, &last_crumb());
                log::error!("[main] {}: {}", s.name, s.message);
                log::logger().flush();
                let at = crate::state::now_ms();
                let file = CRASH_PATH.get().map(|p| {
                    let _ = std::fs::write(p, main_errors::encode_crash(&s, at));
                    (p.clone(), at, 0)
                });
                deliver(s, file);
            }
        }
    });
}

/// Native crashes (an access violation in our code, a COM callback or a DLL) never reach the
/// panic hook: the process just vanished with nothing in main.log or Error logs. A top-level
/// exception filter writes the same crash file (exception code, module and offset), which the
/// next start forwards like a panic, and a main.log line. Call first thing in main().
#[cfg(windows)]
pub fn install_native_crash_filter() {
    use std::ffi::c_void;

    // EXCEPTION_RECORD / EXCEPTION_POINTERS (winnt.h); only code and address are read.
    #[repr(C)]
    #[allow(dead_code)]
    struct ExceptionRecord {
        code: u32,
        flags: u32,
        next: *mut ExceptionRecord,
        address: *mut c_void,
        params: u32,
        info: [usize; 15],
    }
    #[repr(C)]
    #[allow(dead_code)]
    struct ExceptionPointers {
        record: *mut ExceptionRecord,
        context: *mut c_void,
    }
    type Filter = Option<unsafe extern "system" fn(*const ExceptionPointers) -> i32>;
    #[link(name = "kernel32")]
    extern "system" {
        fn SetUnhandledExceptionFilter(filter: Filter) -> Filter;
    }

    /// Module (file name) and offset of `addr`, best effort.
    fn module_of(addr: *mut c_void) -> (Option<String>, Option<usize>) {
        use windows::Win32::Foundation::HMODULE;
        use windows::Win32::System::LibraryLoader::{GetModuleFileNameW, GetModuleHandleExW, GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS, GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT};
        let mut module = HMODULE::default();
        let flags = GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT;
        // SAFETY: with FROM_ADDRESS the "name" argument is the address itself.
        if unsafe { GetModuleHandleExW(flags, windows_core::PCWSTR(addr as *const u16), &mut module) }.is_err() {
            return (None, None);
        }
        let mut buf = [0u16; 260];
        let n = unsafe { GetModuleFileNameW(Some(module), &mut buf) } as usize;
        let name = (n > 0).then(|| String::from_utf16_lossy(&buf[..n.min(buf.len())]));
        (name, (addr as usize).checked_sub(module.0 as usize))
    }

    unsafe extern "system" fn filter(info: *const ExceptionPointers) -> i32 {
        static ONCE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
        if !ONCE.swap(true, std::sync::atomic::Ordering::AcqRel) {
            // SAFETY: Windows passes valid pointers for the duration of the filter.
            if let Some(rec) = unsafe { info.as_ref() }.and_then(|i| unsafe { i.record.as_ref() }) {
                let (module, offset) = module_of(rec.address);
                let thread = std::thread::current();
                let s = main_errors::native_crash_summary(rec.code, module.as_deref(), offset, thread.name());
                if let Some(p) = CRASH_PATH.get() {
                    let _ = std::fs::write(p, main_errors::encode_crash(&s, crate::state::now_ms()));
                }
                log::error!("[main] native crash: {} ({})", s.message, s.stack);
                log::logger().flush();
            }
        }
        0 // EXCEPTION_CONTINUE_SEARCH: Windows Error Reporting still gets the crash.
    }

    // SAFETY: plain Win32 call with a valid function pointer.
    unsafe {
        SetUnhandledExceptionFilter(Some(filter));
    }
}

#[cfg(not(windows))]
pub fn install_native_crash_filter() {}

/// The page mounted (app-mounted): everything queued so far, the previous run's crash
/// included (forward_previous_crash, already sent to Error logs by the shell).
pub fn attach() {
    let out = RELAY.lock().map(|mut r| r.attach()).unwrap_or_default();
    send(out);
}

/// A new main-frame document: queue until it mounts.
pub fn detach() {
    if let Ok(mut r) = RELAY.lock() {
        r.detach();
    }
}
