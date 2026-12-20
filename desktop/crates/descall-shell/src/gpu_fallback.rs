//! GPU process crashes of the WebView2 the Rust shell runs on. Port of
//! electron/gpuCrashPolicy.cjs, with the WebView2 specifics on top.
//!
//! Production (Dec 2026): `render-process-gone: gpu-process-exited: WebView2 process failed
//! (kind 6)`, several a day on some machines, mostly driver trouble. WebView2 restarts the GPU
//! process by itself, but a machine whose driver keeps crashing stays unstable for the whole
//! session, and the shell only reported it. Rules:
//!  - every GPU crash is counted (per run);
//!  - [`GPU_CRASH_LIMIT`] crashes within [`GPU_CRASH_WINDOW_MS`] while hardware acceleration is
//!    on: persist a fallback flag ([`GPU_FALLBACK_FILE`]) so the next starts pass
//!    [`SAFE_GPU_ARGS`] (software rendering), and restart now unless a call / voice session is
//!    live (a call is never cut; the flag applies on the next start then);
//!  - the flag expires after [`FALLBACK_TTL_MS`] and is ignored once the WebView2 runtime
//!    version changed (a runtime or driver update may have fixed it), so hardware acceleration
//!    comes back. With it already off nothing escalates: no restart loop.
//!
//! WebView2 takes its browser arguments once per environment and every window shares one
//! environment, so the switch can only change at a start ([`browser_args`]).

use serde::{Deserialize, Serialize};

/// In the app data folder, next to the other one-shot markers.
pub const GPU_FALLBACK_FILE: &str = "gpu-fallback.json";
pub const GPU_CRASH_WINDOW_MS: u64 = 10 * 60 * 1000;
pub const GPU_CRASH_LIMIT: usize = 3;
pub const FALLBACK_TTL_MS: u64 = 7 * 24 * 60 * 60 * 1000;

/// What `app.disableHardwareAcceleration()` does in Electron: no GPU process work, software
/// compositing. Added after the shared browser arguments (never a second
/// `--disable-features`, which would replace the first).
pub const SAFE_GPU_ARGS: &str = "--disable-gpu --disable-gpu-compositing";

/// WebView2 ProcessFailed kind 6 (COREWEBVIEW2_PROCESS_FAILED_KIND_GPU_PROCESS_EXITED).
pub const GPU_PROCESS_EXITED_KIND: i32 = 6;

/// The browser arguments of this run: `base` (main.rs BROWSER_ARGS), plus [`SAFE_GPU_ARGS`]
/// while the fallback is on.
pub fn browser_args(base: &str, fallback: bool) -> String {
    if fallback {
        format!("{base} {SAFE_GPU_ARGS}")
    } else {
        base.to_string()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Plan {
    /// Crash times to keep (inside the window, this one included).
    pub crash_times: Vec<u64>,
    /// Write the fallback flag now.
    pub persist_fallback: bool,
    /// Restart now (the flag was saved, nothing live, not already restarting).
    pub restart: bool,
}

fn recent(crash_times: &[u64], now: u64) -> Vec<u64> {
    crash_times.iter().copied().filter(|t| *t <= now && now - t < GPU_CRASH_WINDOW_MS).collect()
}

/// One GPU crash at `now` (gpuCrashPolicy.decideGpuRecovery).
pub fn decide(crash_times: &[u64], now: u64, hardware_disabled: bool, busy: bool, restarting: bool) -> Plan {
    let mut kept = recent(crash_times, now);
    kept.push(now);
    let persist_fallback = kept.len() >= GPU_CRASH_LIMIT && !hardware_disabled;
    Plan { crash_times: kept, persist_fallback, restart: persist_fallback && !busy && !restarting }
}

#[derive(Debug, Serialize, Deserialize)]
struct Flag {
    v: u32,
    since: u64,
    /// WebView2 runtime version the crashes happened on.
    runtime: String,
    crashes: u32,
}

pub fn serialize_flag(now: u64, runtime: &str, crashes: usize) -> String {
    serde_json::to_string(&Flag { v: 1, since: now, runtime: runtime.to_string(), crashes: crashes.min(u32::MAX as usize) as u32 }).unwrap_or_default()
}

/// True while a stored flag keeps hardware acceleration off. Anything unreadable = off.
pub fn flag_active(text: &str, now: u64, runtime: &str) -> bool {
    let Ok(flag) = serde_json::from_str::<Flag>(text) else { return false };
    if flag.v != 1 || flag.since > now {
        // Unknown layout, or the clock moved back: do not trust it.
        return false;
    }
    now - flag.since < FALLBACK_TTL_MS && flag.runtime == runtime
}

#[cfg(test)]
mod tests {
    //! gpuCrashPolicy.selftest.mjs.
    use super::*;

    const MIN: u64 = 60 * 1000;

    #[test]
    fn three_crashes_in_ten_minutes_turn_the_gpu_off() {
        let t0 = 1_766_000_000_000;
        let p1 = decide(&[], t0, false, false, false);
        assert_eq!(p1.crash_times, vec![t0]);
        assert!(!p1.persist_fallback && !p1.restart);
        let p2 = decide(&p1.crash_times, t0 + 3 * MIN, false, false, false);
        assert!(!p2.persist_fallback);
        let p3 = decide(&p2.crash_times, t0 + 6 * MIN, false, false, false);
        assert!(p3.persist_fallback && p3.restart);
        assert_eq!(p3.crash_times.len(), 3);
    }

    #[test]
    fn spread_out_crashes_do_not_count() {
        let t0 = 1_766_000_000_000;
        let p = decide(&[t0, t0 + 5 * MIN], t0 + 11 * MIN, false, false, false);
        // t0 left the window: two crashes inside it.
        assert_eq!(p.crash_times, vec![t0 + 5 * MIN, t0 + 11 * MIN]);
        assert!(!p.persist_fallback);
        // A time in the future (clock moved back) is dropped.
        let q = decide(&[t0 + 60 * MIN], t0, false, false, false);
        assert_eq!(q.crash_times, vec![t0]);
    }

    #[test]
    fn a_live_call_is_never_cut_and_safe_mode_never_loops() {
        let t0 = 1_766_000_000_000;
        let crashes = [t0, t0 + MIN];
        let busy = decide(&crashes, t0 + 2 * MIN, false, true, false);
        assert!(busy.persist_fallback, "the flag is saved for the next start");
        assert!(!busy.restart, "no restart during a call");
        let again = decide(&crashes, t0 + 2 * MIN, false, false, true);
        assert!(!again.restart, "one restart at a time");
        let off = decide(&crashes, t0 + 2 * MIN, true, false, false);
        assert!(!off.persist_fallback && !off.restart, "already in software mode: nothing escalates");
    }

    #[test]
    fn the_flag_expires_and_follows_the_runtime() {
        let t0 = 1_766_000_000_000;
        let flag = serialize_flag(t0, "143.0.3650.80", 3);
        assert!(flag_active(&flag, t0 + MIN, "143.0.3650.80"));
        assert!(flag_active(&flag, t0 + FALLBACK_TTL_MS - 1, "143.0.3650.80"));
        assert!(!flag_active(&flag, t0 + FALLBACK_TTL_MS, "143.0.3650.80"), "a week later the GPU is tried again");
        assert!(!flag_active(&flag, t0 + MIN, "144.0.3700.10"), "a new WebView2 runtime tries the GPU again");
        assert!(!flag_active(&flag, t0 - MIN, "143.0.3650.80"), "clock moved back");
        for bad in ["", "{}", "not json", r#"{"v":2,"since":1,"runtime":"","crashes":3}"#] {
            assert!(!flag_active(bad, t0, ""), "{bad}");
        }
    }

    #[test]
    fn safe_mode_adds_to_the_shared_arguments() {
        let base = "--disable-features=msWebOOUI,CalculateNativeWinOcclusion --autoplay-policy=no-user-gesture-required";
        assert_eq!(browser_args(base, false), base);
        let safe = browser_args(base, true);
        assert!(safe.starts_with(base) && safe.ends_with(SAFE_GPU_ARGS));
        assert_eq!(safe.matches("--disable-features=").count(), 1, "one --disable-features switch");
        assert!(safe.contains("--disable-gpu ") && safe.contains("--disable-gpu-compositing"));
    }
}
