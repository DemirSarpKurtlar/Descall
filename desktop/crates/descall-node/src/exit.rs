//! Why the backend stopped. The app keeps the last [`TAIL_LINES`] lines the backend printed
//! (stdout and stderr, already redacted by the log rules) and its exit code; when the
//! supervisor counts a stop as a crash this turns them into a [`LastExit`]: a kind the popover
//! can explain ("the memory share was not enough", "the local port is taken") and one short
//! line of the backend's own words (the hint). The register heartbeat reports it to the
//! primary, which keeps it as a `pc_exit` node event.

use std::collections::VecDeque;

/// Lines kept per backend process.
pub const TAIL_LINES: usize = 40;
/// Longest hint (characters).
pub const HINT_MAX: usize = 200;
/// Longest line kept in the tail (characters).
const LINE_MAX: usize = 1000;

/// Windows NTSTATUS exit codes of a process that ran out of commit (as `i32`).
pub const STATUS_NO_MEMORY: i32 = 0xC000_0017u32 as i32;
pub const STATUS_COMMITMENT_LIMIT: i32 = 0xC000_012Du32 as i32;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExitKind {
    /// V8 heap out of memory, or a native allocation failed against the job's memory limit.
    Oom,
    /// The local port was taken (EADDRINUSE).
    Port,
    /// A backend file is missing (Cannot find module).
    Module,
    /// Never answered health within the start timeout (the app stopped it).
    Timeout,
    /// Was serving, then stopped answering for a minute (the app stopped it).
    Hang,
    /// Anything else (an uncaught exception, a native crash...).
    Crash,
}

impl ExitKind {
    /// Wire name (`lastExit.kind`), the closed list the primary accepts.
    pub fn key(self) -> &'static str {
        match self {
            ExitKind::Oom => "oom",
            ExitKind::Port => "port",
            ExitKind::Module => "module",
            ExitKind::Timeout => "timeout",
            ExitKind::Hang => "hang",
            ExitKind::Crash => "crash",
        }
    }
}

pub const KINDS: &[&str] = &["oom", "port", "module", "timeout", "hang", "crash"];

/// Who ended the backend process.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StopBy {
    /// It exited by itself.
    Itself,
    /// The app: it did not answer health in time after a start.
    StartTimeout,
    /// The app: it was serving and went silent.
    Hang,
}

/// How busy the PC was when the app had to stop the backend. "Did not start in time" alone
/// does not say whether the PC was starved or the backend was stuck; this does.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct PcLoad {
    /// Whole PC, 0-100.
    pub cpu_pct: Option<f64>,
    pub ram_pct: Option<f64>,
    /// The backend, of the cores it may use, 0-100.
    pub server_cpu_pct: Option<f64>,
}

impl PcLoad {
    /// "PC CPU 97%, RAM 91%, server CPU 4%" (only what is known; may be empty).
    pub fn text(&self) -> String {
        [("PC CPU", self.cpu_pct), ("RAM", self.ram_pct), ("server CPU", self.server_cpu_pct)]
            .iter()
            .filter_map(|(n, v)| v.filter(|v| v.is_finite()).map(|v| format!("{n} {}%", v.clamp(0.0, 100.0).round())))
            .collect::<Vec<_>>()
            .join(", ")
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct LastExit {
    /// Unix ms of the stop.
    pub at: u64,
    pub code: Option<i32>,
    pub kind: ExitKind,
    /// One masked line, at most [`HINT_MAX`] characters (may be empty).
    pub hint: String,
}

impl LastExit {
    pub fn new(at: u64, code: Option<i32>, by: StopBy, lines: &[String]) -> LastExit {
        LastExit { at, code, kind: classify(code, by, lines), hint: pick_hint(lines) }
    }

    /// Puts the PC's load in front of the hint of a stop the app decided.
    pub fn with_load(mut self, load: &PcLoad) -> LastExit {
        let text = load.text();
        if matches!(self.kind, ExitKind::Timeout | ExitKind::Hang) && !text.is_empty() {
            let full = if self.hint.is_empty() { text } else { format!("{text} | {}", self.hint) };
            self.hint = full.chars().take(HINT_MAX).collect();
        }
        self
    }
}

/// The last lines of one backend process.
#[derive(Debug, Clone, Default)]
pub struct Tail {
    lines: VecDeque<String>,
}

impl Tail {
    pub fn push(&mut self, line: &str) {
        let line = line.trim_end();
        if line.trim().is_empty() {
            return;
        }
        if self.lines.len() >= TAIL_LINES {
            self.lines.pop_front();
        }
        self.lines.push_back(line.chars().take(LINE_MAX).collect());
    }

    pub fn lines(&self) -> Vec<String> {
        self.lines.iter().cloned().collect()
    }
}

const OOM_MARKS: &[&str] = &["heap out of memory", "fatal process out of memory", "reached heap limit", "allocation failed", "out of memory", "enomem", "commitment limit"];
const PORT_MARKS: &[&str] = &["eaddrinuse"];
const MODULE_MARKS: &[&str] = &["cannot find module", "err_module_not_found"];

fn any(lines: &[String], marks: &[&str]) -> bool {
    lines.iter().any(|l| {
        let l = l.to_lowercase();
        marks.iter().any(|m| l.contains(m))
    })
}

pub fn classify(code: Option<i32>, by: StopBy, lines: &[String]) -> ExitKind {
    if by == StopBy::StartTimeout {
        ExitKind::Timeout
    } else if by == StopBy::Hang {
        ExitKind::Hang
    } else if matches!(code, Some(STATUS_NO_MEMORY) | Some(STATUS_COMMITMENT_LIMIT)) || any(lines, OOM_MARKS) {
        ExitKind::Oom
    } else if any(lines, PORT_MARKS) {
        ExitKind::Port
    } else if any(lines, MODULE_MARKS) {
        ExitKind::Module
    } else {
        ExitKind::Crash
    }
}

/// Lines worth showing, strongest first; within one pattern the latest line wins.
const HINT_PATTERNS: &[&str] = &["heap out of memory", "fatal error", "out of memory", "cannot find module", "eaddrinuse", "error:"];

/// The line that says the most: one matching [`HINT_PATTERNS`], else the last line that is not
/// a stack frame. Masked again ([`crate::redact`]), Windows user folders hidden, control
/// characters removed, at most [`HINT_MAX`] characters.
pub fn pick_hint(lines: &[String]) -> String {
    let useful = |l: &&String| {
        let t = l.trim_start();
        !t.starts_with("at ") && t.chars().any(char::is_alphanumeric)
    };
    let chosen = HINT_PATTERNS
        .iter()
        .find_map(|p| lines.iter().rev().filter(useful).find(|l| l.to_lowercase().contains(p)))
        .or_else(|| lines.iter().rev().find(useful));
    chosen.map(|l| clean_hint(l)).unwrap_or_default()
}

/// Mask, hide the Windows user name in paths, drop control characters, trim to [`HINT_MAX`].
pub fn clean_hint(line: &str) -> String {
    let masked = crate::redact::redact_shapes(line);
    let no_user = hide_user_dirs(&masked);
    let flat: String = no_user.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let squeezed = flat.split_whitespace().collect::<Vec<_>>().join(" ");
    squeezed.chars().take(HINT_MAX).collect()
}

/// `C:\Users\Demir\AppData\...` -> `C:\Users\…\AppData\...` (the account name stays on the PC).
fn hide_user_dirs(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    loop {
        // ASCII lower-casing keeps every byte offset (a Turkish "İ" in the name stays as is).
        let lower = rest.to_ascii_lowercase();
        let hit = ["\\users\\", "/users/"].iter().filter_map(|m| lower.find(m).map(|i| (i, m.len()))).min_by_key(|(i, _)| *i);
        let Some((i, n)) = hit else {
            out.push_str(rest);
            return out;
        };
        out.push_str(&rest[..i + n]);
        let after = &rest[i + n..];
        let end = after.find(['\\', '/']).unwrap_or(after.len());
        out.push('…');
        rest = &after[end..];
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(lines: &[&str]) -> Vec<String> {
        lines.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn heap_out_of_memory() {
        let lines = v(&[
            "[boot] shop catalog ready",
            "<--- Last few GCs --->",
            "[1234:000001]   812345 ms: Mark-Compact 702.1 (720.3) -> 699.8 (721.1) MB, 1803.21 / 0.00 ms  (average mu = 0.112) allocation failure",
            "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory",
            " 1: 00007FF6C2B4E1AF node::SetCppgcReference+15695",
            " 2: 00007FF6C2AC7A86 node::OnFatalError+294",
        ]);
        let e = LastExit::new(1_000, Some(134), StopBy::Itself, &lines);
        assert_eq!(e.kind, ExitKind::Oom);
        assert_eq!(e.hint, "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory");
        assert_eq!(e.code, Some(134));
    }

    #[test]
    fn native_commit_failure_is_memory_too() {
        assert_eq!(classify(Some(STATUS_NO_MEMORY), StopBy::Itself, &[]), ExitKind::Oom);
        assert_eq!(classify(Some(STATUS_COMMITMENT_LIMIT), StopBy::Itself, &[]), ExitKind::Oom);
        let lines = v(&["#", "# Fatal process out of memory: Zone", "#"]);
        assert_eq!(classify(Some(134), StopBy::Itself, &lines), ExitKind::Oom);
        assert_eq!(pick_hint(&lines), "# Fatal process out of memory: Zone");
        assert_eq!(classify(Some(134), StopBy::Itself, &v(&["abort for another reason"])), ExitKind::Crash, "an abort alone is not memory");
    }

    #[test]
    fn port_in_use() {
        let lines = v(&[
            "node:events:497",
            "      throw er; // Unhandled 'error' event",
            "      ^",
            "Error: listen EADDRINUSE: address already in use 127.0.0.1:3210",
            "    at Server.setupListenHandle [as _listen2] (node:net:1908:16)",
            "    at listenInCluster (node:net:1965:12)",
        ]);
        let e = LastExit::new(5, Some(1), StopBy::Itself, &lines);
        assert_eq!(e.kind, ExitKind::Port);
        assert_eq!(e.hint, "Error: listen EADDRINUSE: address already in use 127.0.0.1:3210");
    }

    #[test]
    fn missing_module_and_paths_hide_the_user() {
        let lines = v(&[r"Error: Cannot find module 'sharp'", r"Require stack:", r"- C:\Users\Demir\AppData\Local\DescallNode\backend\frontend\backend\lib\media.js"]);
        let e = LastExit::new(5, Some(1), StopBy::Itself, &lines);
        assert_eq!(e.kind, ExitKind::Module);
        assert_eq!(e.hint, "Error: Cannot find module 'sharp'");
        assert_eq!(clean_hint(r"- C:\Users\Demir\AppData\Local\x.js"), r"- C:\Users\…\AppData\Local\x.js");
        assert_eq!(clean_hint("/Users/demir/app/x.js and /users/other/y"), "/Users/…/app/x.js and /users/…/y");
        assert_eq!(clean_hint(r"at C:\USERS\İlker Şen\x.js"), r"at C:\USERS\…\x.js");
    }

    #[test]
    fn uncaught_exception_takes_the_error_line_not_the_stack() {
        let lines = v(&[
            "[socket] 120 connections",
            r"C:\Users\Demir\AppData\Local\DescallNode\backend\frontend\backend\socket\handlers.js:812",
            "    const n = payload.items.length;",
            "                            ^",
            "",
            "TypeError: Cannot read properties of undefined (reading 'length')",
            "    at Socket.<anonymous> (handlers.js:812:29)",
            "Node.js v22.12.0",
        ]);
        let e = LastExit::new(5, Some(1), StopBy::Itself, &lines);
        assert_eq!(e.kind, ExitKind::Crash);
        assert_eq!(e.hint, "TypeError: Cannot read properties of undefined (reading 'length')");
    }

    #[test]
    fn last_line_when_nothing_matches_and_timeouts() {
        let e = LastExit::new(5, None, StopBy::Itself, &v(&["starting", "connected to the key value store", "    at x"]));
        assert_eq!((e.kind, e.hint.as_str()), (ExitKind::Crash, "connected to the key value store"));
        let t = LastExit::new(5, None, StopBy::StartTimeout, &v(&["[boot] loading catalog"]));
        assert_eq!(t.kind, ExitKind::Timeout);
        assert_eq!(LastExit::new(5, None, StopBy::Hang, &v(&["FATAL ERROR: out of memory"])).kind, ExitKind::Hang, "the app ended it, whatever it printed");
        assert_eq!(LastExit::new(5, Some(1), StopBy::Itself, &[]).hint, "");
    }

    #[test]
    fn hints_are_masked_short_and_flat() {
        let h = clean_hint("Error: connect failed rediss://default:p4ssw0rd-long@host:6379 dsk_node_AbCdEfGhIjKlMnOp\u{7}");
        assert!(!h.contains("p4ssw0rd") && !h.contains("AbCdEfGh") && !h.contains('\u{7}'), "{h}");
        let long = format!("Error: {}", "x".repeat(500));
        assert_eq!(clean_hint(&long).chars().count(), HINT_MAX);
        assert_eq!(clean_hint("a\tb\r\nc"), "a b c");
    }

    #[test]
    fn a_stop_by_the_app_says_how_busy_the_pc_was() {
        let load = PcLoad { cpu_pct: Some(96.6), ram_pct: Some(91.2), server_cpu_pct: Some(4.0) };
        let line = v(&["[sentry] enabled"]);
        let t = LastExit::new(5, None, StopBy::StartTimeout, &line).with_load(&load);
        assert_eq!(t.hint, "PC CPU 97%, RAM 91%, server CPU 4% | [sentry] enabled");
        let h = LastExit::new(5, None, StopBy::Hang, &[]).with_load(&PcLoad { ram_pct: Some(50.0), ..load });
        assert_eq!(h.hint, "PC CPU 97%, RAM 50%, server CPU 4%");
        assert_eq!(LastExit::new(5, None, StopBy::Hang, &line).with_load(&PcLoad::default()).hint, "[sentry] enabled");
        assert_eq!(LastExit::new(5, Some(1), StopBy::Itself, &line).with_load(&load).hint, "[sentry] enabled", "its own crash keeps its own words");
        let long = v(&[&"x".repeat(400)]);
        assert_eq!(LastExit::new(5, None, StopBy::Hang, &long).with_load(&load).hint.chars().count(), HINT_MAX);
    }

    #[test]
    fn tail_keeps_the_last_lines() {
        let mut t = Tail::default();
        for i in 0..100 {
            t.push(&format!("line {i}"));
        }
        t.push("   ");
        let l = t.lines();
        assert_eq!(l.len(), TAIL_LINES);
        assert_eq!(l.first().unwrap(), "line 60");
        assert_eq!(l.last().unwrap(), "line 99");
        for k in [ExitKind::Oom, ExitKind::Port, ExitKind::Module, ExitKind::Timeout, ExitKind::Hang, ExitKind::Crash] {
            assert!(KINDS.contains(&k.key()));
        }
    }
}
