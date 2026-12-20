//! Main-process error reporting. Port of electron/mainErrors.cjs (scrubPaths,
//! summarizeError, createErrorRelay) plus the crash file the Rust shell needs on top.
//!
//! Summaries `{ kind, name, message, stack }` go to the page as `app:main-error`
//! (electronAPI.onMainError), whose Sentry client reports them. They carry no absolute
//! paths and no user names.
//!
//! Release builds use `panic = "abort"`: a panic ends the process right after the hook, so an
//! event emitted from the hook never reaches the page. The hook therefore also writes the
//! summary to a small crash file, and the next start forwards it once the page has mounted.

use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

pub const MAX_MESSAGE: usize = 300;
pub const MAX_STACK: usize = 2000;
pub const MAX_PENDING: usize = 10;
/// In the app data folder; read and removed on the next start.
pub const CRASH_FILE: &str = "last-crash.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Summary {
    pub kind: String,
    pub name: String,
    pub message: String,
    pub stack: String,
    /// The shell already sent it to admin > Error logs itself ([`report_body`]): the page
    /// passes it to Sentry only and does not post it to /api/errors a second time.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub reported: bool,
}

fn cut(s: &str, max: usize) -> String {
    s.chars().take(max).collect()
}

/// Drop user names and absolute paths: `C:\Users\x\...\file.rs` -> `~\file.rs`,
/// `/home/x/...` and `/Users/x/...` -> `~/...`.
pub fn scrub_paths(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while i < chars.len() {
        // Drive path: X:\ followed by directories; keep only the last component.
        if i + 2 < chars.len() && chars[i].is_ascii_alphabetic() && chars[i + 1] == ':' && (chars[i + 2] == '\\' || chars[i + 2] == '/') && (i == 0 || !chars[i - 1].is_ascii_alphanumeric()) {
            let mut j = i + 3;
            let mut last_sep = i + 2;
            while j < chars.len() && !chars[j].is_whitespace() && chars[j] != ':' && chars[j] != ')' && chars[j] != '\'' && chars[j] != '"' {
                if chars[j] == '\\' || chars[j] == '/' {
                    last_sep = j;
                }
                j += 1;
            }
            out.push('~');
            out.push(chars[last_sep]);
            out.extend(&chars[last_sep + 1..j]);
            i = j;
            continue;
        }
        // Unix home: /home/<user> or /Users/<user>.
        for prefix in ["/home/", "/Users/"] {
            let p: Vec<char> = prefix.chars().collect();
            if chars[i..].starts_with(&p) {
                let mut j = i + p.len();
                while j < chars.len() && chars[j] != '/' && !chars[j].is_whitespace() {
                    j += 1;
                }
                out.push('~');
                i = j;
                break;
            }
        }
        if i < chars.len() {
            out.push(chars[i]);
            i += 1;
        }
    }
    out
}

/// A Rust panic (`std::panic::PanicHookInfo`: payload text and source location).
pub fn panic_summary(payload: &str, file: Option<&str>, line: Option<u32>, thread: Option<&str>) -> Summary {
    let mut stack = String::new();
    if let Some(f) = file {
        stack = format!("at {}:{}", scrub_paths(f), line.unwrap_or(0));
    }
    if let Some(t) = thread.filter(|t| !t.is_empty()) {
        if !stack.is_empty() {
            stack.push('\n');
        }
        stack.push_str(&format!("thread {}", cut(t, 60)));
    }
    // The message also goes through crate::crash::redact_paths (T10): any path-like token
    // that scrub_paths keeps (relative, file:, ~/...) is replaced as well.
    let message = crate::secrets::redact(&crate::crash::redact_paths(&scrub_paths(payload)));
    Summary { kind: "panic".into(), name: "RustPanic".into(), message: cut(&message, MAX_MESSAGE), stack: cut(&stack, MAX_STACK), reported: false }
}

/// Any other shell-side failure (renderer process gone, ...).
pub fn summary(kind: &str, name: &str, message: &str) -> Summary {
    Summary { kind: cut(kind, 40), name: cut(name, 60), message: cut(&crate::secrets::redact(&scrub_paths(message)), MAX_MESSAGE), stack: String::new(), reported: false }
}

/// Windows SEH codes worth a name in a crash summary.
fn exception_name(code: u32) -> &'static str {
    match code {
        0xC000_0005 => "access violation",
        0xC000_00FD => "stack overflow",
        0xC000_0374 => "heap corruption",
        0xC000_0409 => "stack buffer overrun / fail fast",
        0xC000_001D => "illegal instruction",
        0xC000_0094 => "integer divide by zero",
        0x8000_0003 => "breakpoint",
        0xE06D_7363 => "C++ exception",
        _ => "native exception",
    }
}

/// A native crash (an unhandled Windows exception: no Rust panic, so the panic hook never
/// ran). `module`: file name or path of the module the faulting address is in (only the file
/// name is kept), `offset`: the address relative to that module's base, which is enough to
/// find the function in the release build's symbols.
pub fn native_crash_summary(code: u32, module: Option<&str>, offset: Option<usize>, thread: Option<&str>) -> Summary {
    let file = module.map(|m| m.rsplit(['\\', '/']).next().unwrap_or(m)).filter(|m| !m.is_empty());
    let at = match (file, offset) {
        (Some(f), Some(o)) => format!(" in {}+0x{o:x}", cut(f, 80)),
        (Some(f), None) => format!(" in {}", cut(f, 80)),
        _ => String::new(),
    };
    let message = format!("0x{code:08X} {}{at}", exception_name(code));
    let stack = thread.filter(|t| !t.is_empty()).map(|t| format!("thread {}", cut(t, 60))).unwrap_or_default();
    Summary { kind: "native-crash".into(), name: "NativeCrash".into(), message: cut(&message, MAX_MESSAGE), stack, reported: false }
}

/// The page's text for the payload of `std::panic::PanicHookInfo`.
pub fn payload_text(payload: &(dyn std::any::Any + Send)) -> String {
    if let Some(s) = payload.downcast_ref::<&str>() {
        (*s).to_string()
    } else if let Some(s) = payload.downcast_ref::<String>() {
        s.clone()
    } else {
        "panic".to_string()
    }
}

/// createErrorRelay: errors raised before the page can receive them wait here (at most
/// `MAX_PENDING`, oldest dropped). `attach` is called once the page has mounted.
#[derive(Debug, Default)]
pub struct Relay {
    pending: VecDeque<Summary>,
    attached: bool,
}

impl Relay {
    /// Queue a summary. Returns the summaries to send now (all pending, in order) when
    /// the page is attached.
    pub fn push(&mut self, s: Summary) -> Vec<Summary> {
        self.pending.push_back(s);
        while self.pending.len() > MAX_PENDING {
            self.pending.pop_front();
        }
        if self.attached {
            self.pending.drain(..).collect()
        } else {
            Vec::new()
        }
    }

    /// The page can receive events: everything queued so far, in order.
    pub fn attach(&mut self) -> Vec<Summary> {
        self.attached = true;
        self.pending.drain(..).collect()
    }

    /// A new document started loading: queue until it mounts again.
    pub fn detach(&mut self) {
        self.attached = false;
    }

    pub fn len(&self) -> usize {
        self.pending.len()
    }

    pub fn is_empty(&self) -> bool {
        self.pending.is_empty()
    }
}

/// Crash file body (one summary; a second crash before the next start replaces it).
pub fn encode_crash(s: &Summary, at_ms: u64) -> Vec<u8> {
    serde_json::to_vec(&serde_json::json!({ "v": 1, "at": at_ms, "summary": s })).unwrap_or_default()
}

/// The summary in a crash file, re-scrubbed and capped (the file is ours, but it sits in a
/// user-writable folder). Files older than a week are dropped.
pub fn decode_crash(bytes: &[u8], now_ms: u64) -> Option<Summary> {
    const WEEK_MS: u64 = 7 * 24 * 3600 * 1000;
    let v: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let at = v.get("at")?.as_u64()?;
    if now_ms.saturating_sub(at) > WEEK_MS {
        return None;
    }
    let s: Summary = serde_json::from_value(v.get("summary")?.clone()).ok()?;
    if s.message.trim().is_empty() {
        return None;
    }
    Some(Summary {
        kind: cut(&s.kind, 40),
        name: cut(&s.name, 60),
        message: cut(&scrub_paths(&s.message), MAX_MESSAGE),
        stack: format!("previous run\n{}", cut(&scrub_paths(&s.stack), MAX_STACK)),
        reported: false,
    })
}

// ---- admin > Error logs, straight from the shell ---------------------------------------------
//
// Before, a crash reached Error logs only through the page: the next start forwarded the crash
// file to the page at app-mounted and deleted it at once, and the page posted it from its
// error reporter, which starts 3 s later (lib/lateBoot.js). A shell that crashed again within
// those seconds (the owner's "crashes on every click") lost the report for good, and a crash
// before the page mounted, or a hang, never produced one. The shell now posts its own
// summaries to POST /api/errors (frontend/backend/routes/errors.js) and keeps the crash file
// until the backend took it.

/// `source` of every shell report (the page used the same before: utils/errorHandler.js).
pub const REPORT_SOURCE: &str = "desktop-main";
/// `url` of a shell report: the app origin, so Error logs shows it next to the app's own rows.
pub const REPORT_URL: &str = "https://tauri.localhost/#desktop-main";
/// How many starts try to deliver one crash file before it is dropped.
pub const MAX_DELIVERY_TRIES: u32 = 5;

/// User agent of a shell report: the backend files it under "windows-app"
/// (backend/lib/errorGroups.js platformOf).
pub fn report_user_agent(app_version: &str) -> String {
    format!("Descall-Desktop/{} (Windows; Tauri)", cut(app_version, 32))
}

/// The Error logs message: same text the page's reporter sent (`[desktop-main] kind: name:
/// message`), so the issue grouping (fingerprint) stays the same.
pub fn report_message(s: &Summary) -> String {
    cut(&format!("[{REPORT_SOURCE}] {}: {}: {}", s.kind, s.name, s.message), 500)
}

/// Crashes, native faults and hangs end the app for the user: critical. The rest: error.
pub fn report_severity(kind: &str) -> &'static str {
    match kind {
        "panic" | "native-crash" | "hang" => "critical",
        _ => "error",
    }
}

/// JSON body of POST /api/errors for a shell summary.
pub fn report_body(s: &Summary, app_version: &str, at_ms: u64) -> serde_json::Value {
    serde_json::json!({
        "message": report_message(s),
        "stack": if s.stack.is_empty() { serde_json::Value::Null } else { serde_json::Value::String(cut(&s.stack, MAX_STACK)) },
        "url": REPORT_URL,
        "userAgent": report_user_agent(app_version),
        "timestamp": at_ms,
        "severity": report_severity(&s.kind),
        "source": REPORT_SOURCE,
        "appVersion": cut(app_version, 32),
    })
}

/// Crash file body with the number of starts that already tried to deliver it.
pub fn encode_crash_tries(s: &Summary, at_ms: u64, tries: u32) -> Vec<u8> {
    serde_json::to_vec(&serde_json::json!({ "v": 1, "at": at_ms, "tries": tries, "summary": s })).unwrap_or_default()
}

/// Delivery attempts recorded in a crash file (0 for files written by the crash itself).
pub fn crash_tries(bytes: &[u8]) -> u32 {
    serde_json::from_slice::<serde_json::Value>(bytes).ok().and_then(|v| v.get("tries").and_then(serde_json::Value::as_u64)).map_or(0, |t| t.min(u32::MAX as u64) as u32)
}

/// What happens to the crash file after one delivery attempt.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CrashFileStep {
    /// The backend has it (or will never take it): remove the file.
    Delete,
    /// Keep it for the next start, with this many tries recorded.
    Retry(u32),
}

/// `status`: HTTP status of POST /api/errors, None when no answer came (offline, timeout).
pub fn after_delivery(status: Option<u16>, tries_before: u32) -> CrashFileStep {
    let tries = tries_before.saturating_add(1);
    match status {
        Some(s) if (200..300).contains(&s) => CrashFileStep::Delete,
        // A body the backend refuses for good (400, 413, ...): retrying cannot help.
        Some(s) if (400..500).contains(&s) && s != 408 && s != 429 => CrashFileStep::Delete,
        _ if tries >= MAX_DELIVERY_TRIES => CrashFileStep::Delete,
        _ => CrashFileStep::Retry(tries),
    }
}

// ---- main thread watchdog ---------------------------------------------------------------------
//
// A deadlock on the event-loop thread (a lock held by another thread that waits for the event
// loop, while the event loop waits for that lock) freezes the window: no panic, no native
// exception, so neither the panic hook nor the exception filter ever writes a crash file, and
// the user ends a "crashed" app from Task Manager or the "not responding" dialog. A watchdog
// thread pings the event loop; when the pings stop for HANG_AFTER_MS it reports a hang with the
// last thing the event loop started (an IPC command, a window event).

/// Ping interval of the watchdog thread.
pub const HANG_TICK_MS: u64 = 5_000;
/// No answer from the event loop for this long counts as a hang.
pub const HANG_AFTER_MS: u64 = 20_000;
/// A watchdog tick that came this much later than planned means the PC slept (or the whole
/// process was suspended): the silence is not a hang.
pub const SLEEP_GAP_MS: u64 = 10_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HangStep {
    None,
    /// The event loop has not answered for this many ms: report it once.
    Hung(u64),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MainThreadWatch {
    last_beat: u64,
    last_tick: u64,
    reported: bool,
}

impl MainThreadWatch {
    pub const fn new(now: u64) -> Self {
        Self { last_beat: now, last_tick: now, reported: false }
    }

    /// The event loop answered a ping. Some(ms) when it comes back from a reported hang.
    pub fn beat(&mut self, now: u64) -> Option<u64> {
        let was = self.reported.then(|| now.saturating_sub(self.last_beat));
        self.last_beat = now;
        self.reported = false;
        was
    }

    /// A watchdog tick. `modal`: the event loop is in a modal loop of ours on purpose (the
    /// window menu), which holds the pings back without being stuck.
    pub fn tick(&mut self, now: u64, modal: bool) -> HangStep {
        let gap = now.saturating_sub(self.last_tick);
        self.last_tick = now;
        if gap > HANG_TICK_MS + SLEEP_GAP_MS || modal || now < self.last_beat {
            self.last_beat = now;
            return HangStep::None;
        }
        let silent = now - self.last_beat;
        if !self.reported && silent >= HANG_AFTER_MS {
            self.reported = true;
            return HangStep::Hung(silent);
        }
        HangStep::None
    }
}

/// The same report (kind + name + message) at most once per [`REPORT_REPEAT_MS`], and at most
/// [`REPORT_MAX_PER_HOUR`] reports an hour, per run. A machine with a bad GPU driver sent the
/// same `gpu-process-exited` several times a session, a hung page one per hang episode; the
/// first one tells the story, the log keeps every one.
pub const REPORT_REPEAT_MS: u64 = 30 * 60 * 1000;
pub const REPORT_MAX_PER_HOUR: usize = 20;
const THROTTLE_KEYS: usize = 32;

#[derive(Debug, Default, Clone)]
pub struct ReportThrottle {
    /// (key, last sent) for the last [`THROTTLE_KEYS`] distinct reports.
    seen: VecDeque<(String, u64)>,
    /// Send times of the last hour.
    sent: VecDeque<u64>,
}

impl ReportThrottle {
    pub const fn new() -> Self {
        ReportThrottle { seen: VecDeque::new(), sent: VecDeque::new() }
    }

    /// Send `s` at `now`? Records it when the answer is yes.
    pub fn allow(&mut self, s: &Summary, now: u64) -> bool {
        let key = format!("{}\u{1f}{}\u{1f}{}", s.kind, s.name, s.message);
        while self.sent.front().is_some_and(|t| *t > now || now - t >= 60 * 60 * 1000) {
            self.sent.pop_front();
        }
        if let Some(i) = self.seen.iter().position(|(k, _)| *k == key) {
            let last = self.seen[i].1;
            if last <= now && now - last < REPORT_REPEAT_MS {
                return false;
            }
            self.seen.remove(i);
        }
        if self.sent.len() >= REPORT_MAX_PER_HOUR {
            return false;
        }
        self.seen.push_back((key, now));
        if self.seen.len() > THROTTLE_KEYS {
            self.seen.pop_front();
        }
        self.sent.push_back(now);
        true
    }
}

/// Summary of a main-thread hang. `last`: what the event loop started last and whether it
/// returned (from the shell's breadcrumbs), e.g. "ipc tray_set_state (still running)".
pub fn hang_summary(silent_ms: u64, last: &str) -> Summary {
    let secs = silent_ms / 1000;
    let last = crate::secrets::redact(&scrub_paths(last));
    let message = if last.trim().is_empty() { format!("main thread not responding for {secs} s") } else { format!("main thread not responding for {secs} s; last: {}", cut(&last, 160)) };
    Summary { kind: "hang".into(), name: "MainThreadHang".into(), message: cut(&message, MAX_MESSAGE), stack: "thread main".into(), reported: false }
}

/// Breadcrumb text: `what` (an IPC command or window event name) and whether it returned.
pub fn breadcrumb(what: &str, done: bool, age_ms: u64) -> String {
    let what = cut(what, 80);
    if done {
        format!("{what} (returned, {} s before)", age_ms / 1000)
    } else {
        format!("{what} (still running, started {} s before)", age_ms / 1000)
    }
}

#[cfg(test)]
mod tests {
    //! mainErrors.selftest.mjs.
    use super::*;

    #[test]
    fn repeated_reports_are_throttled() {
        let t0 = 1_766_000_000_000;
        let gpu = summary("render-process-gone", "gpu-process-exited", "WebView2 process failed (kind 6)");
        let hang = summary("render-process-gone", "render-process-unresponsive", "WebView2 process failed (kind 2)");
        let mut t = ReportThrottle::new();
        assert!(t.allow(&gpu, t0));
        assert!(!t.allow(&gpu, t0 + 60_000), "the same report a minute later is held back");
        assert!(t.allow(&hang, t0 + 60_000), "another report still goes");
        assert!(t.allow(&gpu, t0 + REPORT_REPEAT_MS), "half an hour later it goes again");
        // A burst of different reports stops at the hourly cap.
        let mut b = ReportThrottle::new();
        for i in 0..REPORT_MAX_PER_HOUR {
            assert!(b.allow(&summary("x", "y", &format!("m{i}")), t0 + i as u64));
        }
        assert!(!b.allow(&summary("x", "y", "one more"), t0 + 1000));
        assert!(b.allow(&summary("x", "y", "one more"), t0 + 60 * 60 * 1000 + 30), "the hour moved on");
    }

    /// The shell's own report reaches POST /api/errors with the fields routes/errors.js
    /// stores, as "desktop-main" from the Windows app, and keeps the page's message text.
    #[test]
    fn shell_reports_have_the_error_logs_shape() {
        let s = panic_summary("already borrowed: BorrowMutError", Some(r"C:\Users\runner\x\src\taskbar.rs"), Some(21), Some("main"));
        let b = report_body(&s, "4.2.3", 1_764_000_000_000);
        assert_eq!(b["source"], "desktop-main");
        assert_eq!(b["severity"], "critical");
        assert_eq!(b["message"], "[desktop-main] panic: RustPanic: already borrowed: BorrowMutError");
        assert_eq!(b["appVersion"], "4.2.3");
        assert!(b["url"].as_str().unwrap().starts_with("https://tauri.localhost"));
        assert!(b["userAgent"].as_str().unwrap().starts_with("Descall-Desktop/4.2.3"));
        assert_eq!(b["timestamp"], 1_764_000_000_000u64);
        assert!(!b["stack"].as_str().unwrap().contains("runner"), "no build machine path");
        let gone = summary("render-process-gone", "crashed", "WebView2 process failed (kind 1)");
        assert_eq!(report_body(&gone, "4.2.3", 0)["severity"], "error");
        assert!(report_body(&gone, "4.2.3", 0)["stack"].is_null());
        // The page skips what the shell already posted (utils/errorHandler.js).
        let mut sent = gone.clone();
        sent.reported = true;
        assert_eq!(serde_json::to_value(&sent).unwrap()["reported"], true);
        assert!(serde_json::to_value(&gone).unwrap().get("reported").is_none(), "older pages see the old shape");
    }

    /// The crash file stays until the backend has the report: a start that crashes again
    /// before the report went out tries again next time (it used to be deleted at once).
    #[test]
    fn crash_file_is_kept_until_delivered() {
        assert_eq!(after_delivery(Some(200), 0), CrashFileStep::Delete);
        assert_eq!(after_delivery(Some(201), 3), CrashFileStep::Delete);
        assert_eq!(after_delivery(None, 0), CrashFileStep::Retry(1), "offline: next start");
        assert_eq!(after_delivery(Some(503), 1), CrashFileStep::Retry(2), "Render waking up");
        assert_eq!(after_delivery(Some(429), 1), CrashFileStep::Retry(2), "rate limited");
        assert_eq!(after_delivery(Some(400), 0), CrashFileStep::Delete, "refused for good");
        assert_eq!(after_delivery(None, MAX_DELIVERY_TRIES - 1), CrashFileStep::Delete, "gives up after a few starts");
        let s = native_crash_summary(0xC000_0005, Some("Descall.exe"), Some(0x10), Some("main"));
        let b = encode_crash_tries(&s, 1_000, 2);
        assert_eq!(crash_tries(&b), 2);
        assert_eq!(crash_tries(&encode_crash(&s, 1_000)), 0, "written by the crash itself");
        assert_eq!(decode_crash(&b, 2_000).unwrap().message, s.message, "same summary");
    }

    /// The app side (errors.rs): the crash file is read at start and posted by the shell
    /// itself, removed only by the delivery answer; app-mounted no longer consumes it; the hang
    /// watch runs; every IPC command leaves a breadcrumb.
    #[test]
    fn the_app_posts_crashes_itself_and_keeps_the_file_until_then() {
        let errors = crate::lock_scope::shipped(include_str!("../../../app/src-tauri/src/errors.rs"));
        let body = |f: &str| {
            let at = errors.find(f).unwrap_or_else(|| panic!("{f}"));
            &errors[at..at + errors[at..].find("\n}\n").unwrap()]
        };
        let attach = body("pub fn attach()");
        assert!(!attach.contains("remove_file") && !attach.contains("fs::read"), "app-mounted does not consume the crash file");
        let init = body("pub fn init<R: Runtime>");
        assert!(init.contains("forward_previous_crash();") && init.contains("start_hang_watch(app);"));
        let fwd = body("fn forward_previous_crash()");
        let deliver = fwd.find("deliver(prev.clone(), Some((p.clone()").expect("posted with its file");
        assert_eq!(fwd[..deliver].matches("remove_file").count(), 1, "removed before delivery only when unreadable");
        assert!(fwd.contains("// Unreadable or older than a week.\n        let _ = std::fs::remove_file(p);"));
        assert!(body("fn deliver(").contains("main_errors::after_delivery(status, tries)"));
        assert!(body("pub fn report(").contains("report_with(s, false);"), "renderer crashes too");
        let with = body("fn report_with(");
        assert!(with.contains("deliver(s.clone(), file);"));
        // A report the shell restarts after keeps its crash file until the backend has it.
        assert!(with.find("main_errors::encode_crash(&s, at)").unwrap() < with.find("deliver(s.clone(), file);").unwrap());
        assert!(with.find("t.allow(&s,").unwrap() < with.find("deliver(").unwrap(), "throttled before it is sent");
        assert!(errors.contains("pub const REPORT_ENDPOINT: &str = \"https://des-call.onrender.com/api/errors\";"));
        let main = include_str!("../../../app/src-tauri/src/main.rs");
        assert!(main.contains("errors::crumb(&format!(\"ipc {} ({label})\", invoke.message.command()));") && main.contains("errors::crumb_done();"));
        let window = include_str!("../../../app/src-tauri/src/commands/window.rs");
        let menu = &window[window.find("fn track_system_menu").unwrap()..];
        assert!(menu.find("set_modal(true)").unwrap() < menu.find("TrackPopupMenu(menu").unwrap() && menu.find("TrackPopupMenu(menu").unwrap() < menu.find("set_modal(false)").unwrap());
    }

    /// A frozen event loop is reported once after HANG_AFTER_MS, a sleeping PC or an open
    /// window menu is not, and the next answer clears it.
    #[test]
    fn main_thread_hangs_are_seen_once() {
        let mut w = MainThreadWatch::new(0);
        let mut t = 0;
        let mut got = Vec::new();
        while t < 40_000 {
            t += HANG_TICK_MS;
            if let HangStep::Hung(ms) = w.tick(t, false) {
                got.push((t, ms));
            }
        }
        let first = HANG_AFTER_MS.div_ceil(HANG_TICK_MS) * HANG_TICK_MS;
        assert_eq!(got, vec![(first, first)], "one report");
        assert_eq!(w.beat(41_000), Some(41_000), "recovered after 41 s");
        assert_eq!(w.tick(41_000 + HANG_TICK_MS, false), HangStep::None);
        // Beating: never a hang.
        let mut w = MainThreadWatch::new(0);
        for i in 1..100 {
            w.beat(i * HANG_TICK_MS - 10);
            assert_eq!(w.tick(i * HANG_TICK_MS, false), HangStep::None);
        }
        // The PC slept for an hour: the first tick after it resets the clock.
        let mut w = MainThreadWatch::new(0);
        assert_eq!(w.tick(3_600_000, false), HangStep::None);
        assert_eq!(w.tick(3_600_000 + HANG_TICK_MS, false), HangStep::None);
        // The window menu (TrackPopupMenu) holds the pings back on purpose.
        let mut w = MainThreadWatch::new(0);
        for i in 1..30 {
            assert_eq!(w.tick(i * HANG_TICK_MS, true), HangStep::None);
        }
        let h = hang_summary(16_000, &breadcrumb("ipc tray_set_state", false, 16_200));
        assert_eq!((h.kind.as_str(), h.name.as_str()), ("hang", "MainThreadHang"));
        assert_eq!(h.message, "main thread not responding for 16 s; last: ipc tray_set_state (still running, started 16 s before)");
        assert_eq!(report_body(&h, "4.2.3", 0)["severity"], "critical");
        assert_eq!(hang_summary(20_000, "").message, "main thread not responding for 20 s");
    }

    #[test]
    fn user_paths_are_scrubbed() {
        let w = scrub_paths(r"at C:\Users\demir\.cargo\registry\src\tauri-2.12.7\src\app.rs:12:5");
        assert!(!w.contains("demir") && !w.contains("Users"), "{w}");
        assert!(w.contains("app.rs"), "{w}");
        assert!(!scrub_paths("ENOENT: /home/ayse/.config/Descall/x.json").contains("ayse"));
        assert!(!scrub_paths("/Users/mert/Library/x").contains("mert"));
        assert_eq!(scrub_paths("index out of bounds: the len is 3 but the index is 5"), "index out of bounds: the len is 3 but the index is 5");
        // Not a drive path: a word ending in a letter before ':'.
        assert_eq!(scrub_paths("error: x"), "error: x");
    }

    #[test]
    fn native_crashes_name_the_module_without_the_path() {
        let s = native_crash_summary(0xC000_0005, Some(r"C:\Users\demir\AppData\Local\Descall\Descall.exe"), Some(0x1a2b3c), Some("main"));
        assert_eq!(s.kind, "native-crash");
        assert_eq!(s.message, "0xC0000005 access violation in Descall.exe+0x1a2b3c");
        assert!(!s.message.contains("demir") && !s.stack.contains("demir"));
        assert_eq!(s.stack, "thread main");
        let s = native_crash_summary(0xC000_0409, None, None, None);
        assert_eq!(s.message, "0xC0000409 stack buffer overrun / fail fast");
        assert_eq!(native_crash_summary(0x1234, Some("EmbeddedBrowserWebView.dll"), None, None).message, "0x00001234 native exception in EmbeddedBrowserWebView.dll");
        // Round trip through the crash file like a panic.
        let back = decode_crash(&encode_crash(&native_crash_summary(0xC000_00FD, Some("x.dll"), Some(16), None), 1_000), 2_000).expect("decoded");
        assert!(back.message.starts_with("0xC00000FD stack overflow in x.dll+0x10"), "{}", back.message);
    }

    #[test]
    /// Moved from bridge.rs (T1): one panic summary for the page, mainErrors.cjs shape.
    fn panic_summary_is_scrubbed() {
        let s = panic_summary(r"open C:\Users\Ayşe\AppData\Roaming\com.descall.app\x.json failed", Some(r"C:\Users\runner\.cargo\registry\src\tauri-2.12.7\src\lib.rs"), Some(10), None);
        assert_eq!((s.kind.as_str(), s.name.as_str()), ("panic", "RustPanic"));
        assert!(!s.message.contains("Ayşe") && s.message.starts_with("open ") && s.message.ends_with(" failed"), "{}", s.message);
        assert_eq!(s.stack, r"at ~\lib.rs:10");
        assert_eq!(scrub_paths("at /home/demir/app/x.js and /Users/ali/y"), "at ~/app/x.js and ~/y");
        assert_eq!(scrub_paths("src\\premium\\mod.rs:12:5"), "src\\premium\\mod.rs:12:5", "relative paths stay");
    }

    /// A panic or shell error that quotes a URL or a session object goes to Sentry (through
    /// the page) and to the crash file without its sign-in secrets.
    #[test]
    fn summaries_carry_no_tokens() {
        let jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJlLXNpZ25hdHVyZQ";
        let s = panic_summary(&format!("called `Result::unwrap()` on an `Err` value: reqwest::Error {{ url: \"https://x.supabase.co/a?token=SeCrEt\", auth: Bearer {jwt} }}"), None, None, None);
        assert!(!s.message.contains("SeCrEt") && !s.message.contains(jwt), "{}", s.message);
        let t = summary("render-process-gone", "crashed", r#"state {"refresh_token":"r3fr3sh"}"#);
        assert!(!t.message.contains("r3fr3sh"), "{}", t.message);
        let back = decode_crash(&encode_crash(&s, 1_000), 2_000).expect("fresh crash file");
        assert!(!back.message.contains("SeCrEt"));
    }

    #[test]
    fn panic_summary_has_no_paths_and_is_capped() {
        let s = panic_summary(&format!("boom C:\\Users\\demir\\x.txt {}", "x".repeat(900)), Some(r"C:\Users\runneradmin\.cargo\registry\src\x\updater.rs"), Some(42), Some("tokio-runtime-worker"));
        assert_eq!(s.kind, "panic");
        assert!(!s.message.contains("demir") && s.message.chars().count() == MAX_MESSAGE);
        assert!(!s.stack.contains("runneradmin") && s.stack.contains("updater.rs:42") && s.stack.contains("tokio-runtime-worker"), "{}", s.stack);
        let p: Box<dyn std::any::Any + Send> = Box::new(String::from("owned"));
        assert_eq!(payload_text(p.as_ref()), "owned");
        let p: Box<dyn std::any::Any + Send> = Box::new("static");
        assert_eq!(payload_text(p.as_ref()), "static");
        let p: Box<dyn std::any::Any + Send> = Box::new(7u8);
        assert_eq!(payload_text(p.as_ref()), "panic");
    }

    #[test]
    fn relay_queues_until_attached_and_caps() {
        let mut r = Relay::default();
        for n in 0..12 {
            assert!(r.push(summary("k", "n", &n.to_string())).is_empty());
        }
        assert_eq!(r.len(), MAX_PENDING);
        let sent = r.attach();
        assert_eq!(sent.first().map(|s| s.message.as_str()), Some("2"));
        assert_eq!(sent.last().map(|s| s.message.as_str()), Some("11"));
        assert!(r.is_empty());
        assert_eq!(r.push(summary("k", "n", "live")).len(), 1, "attached: sent at once");
        r.detach();
        assert!(r.push(summary("k", "n", "reload")).is_empty(), "a reload queues again");
    }

    #[test]
    fn crash_file_round_trip_and_expiry() {
        let s = panic_summary("boom", Some("src/main.rs"), Some(1), None);
        let b = encode_crash(&s, 1_000);
        let back = decode_crash(&b, 2_000).expect("decoded");
        assert_eq!(back.message, "boom");
        assert!(back.stack.starts_with("previous run"));
        assert!(decode_crash(&b, 1_000 + 8 * 24 * 3600 * 1000).is_none(), "older than a week");
        assert!(decode_crash(b"not json", 0).is_none());
        let tampered = br#"{"v":1,"at":5,"summary":{"kind":"panic","name":"x","message":"C:\\Users\\eve\\a.txt","stack":""}}"#;
        assert!(!decode_crash(tampered, 6).unwrap().message.contains("eve"));
    }
}
