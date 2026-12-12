//! Packaged boot smoke of the Tauri app (port of electron/bootSmoke.cjs).
//!
//! `Descall --descall-smoke-boot` (or `DESCALL_SMOKE=boot`) opens the real main window from
//! the packaged frontend/dist and exits 0 only when React mounted, the page painted, the boot
//! splash is gone and index.html's inline boot scripts ran (their CSP hashes matched). CI runs
//! it on the macOS build (.github/workflows/tauri-build.yml, tauri-release.yml), where nobody
//! can open the app by hand: a build that would show a white window or a stuck splash fails
//! the job. Everything here is pure; app/src-tauri/src/smoke.rs is the glue.
//!
//! The milestones come from the page itself (electronAPI.bootState -> app_boot_state, the same
//! reports the paint watchdog uses) plus a DOM probe the shell evaluates in the main window
//! ([`PROBE_JS`], answered through the `app_smoke_probe` command).

use serde::Serialize;

pub const ARG: &str = "--descall-smoke-boot";
/// `DESCALL_SMOKE=boot`: the same switch for a launcher that cannot pass arguments.
pub const ENV: &str = "DESCALL_SMOKE";
/// Optional file the verdict is written to (JSON, one object), besides stdout and main.log.
pub const RESULT_ENV: &str = "DESCALL_SMOKE_RESULT";
/// Optional: keep the window on screen this long after a pass (CI takes its screenshot then).
pub const HOLD_ENV: &str = "DESCALL_SMOKE_HOLD_MS";

/// A cold WKWebView start on a CI runner (first launch, Gatekeeper scan, network) is slower
/// than Electron's 45 s budget allowed for.
pub const TIMEOUT_MS: u64 = 90_000;
pub const POLL_MS: u64 = 500;
/// The page gets a moment to report CSP violations before a pass counts.
pub const SETTLE_MS: u64 = 3_000;
pub const MAX_HOLD_MS: u64 = 120_000;

/// Smoke mode was asked for (argument or environment).
pub fn requested(argv: &[String], env_value: Option<&str>) -> bool {
    argv.iter().skip(1).any(|a| a == ARG) || env_value.is_some_and(|v| v.trim().eq_ignore_ascii_case("boot"))
}

/// The hold after a pass, from `DESCALL_SMOKE_HOLD_MS` (0 when absent or not a number).
pub fn hold_ms(env_value: Option<&str>) -> u64 {
    env_value.and_then(|v| v.trim().parse::<u64>().ok()).unwrap_or(0).min(MAX_HOLD_MS)
}

/// In-page probe, evaluated in the main window. It reports through the app's own IPC, so a
/// page whose bridge never came up cannot pass either.
pub const PROBE_JS: &str = r#"(() => {
  try {
    const r = document.getElementById('root');
    const text = r ? (r.innerText || '').replace(/\s+/g, ' ').trim() : '';
    const probe = {
      splashes: document.querySelectorAll('#boot-splash').length,
      inlineRan: typeof window.__descallReportBoot === 'function' && typeof window.__descallDismissBootSplash === 'function',
      rootPainted: !!(r && r.firstElementChild && r.getBoundingClientRect().height >= 80 && text.length > 0),
      bridge: !!window.electronAPI,
      platform: String((window.electronAPI && window.electronAPI.platform) || ''),
      platformClass: Array.from(document.documentElement.classList).filter((c) => c.indexOf('platform-') === 0).join(' '),
      mediaDevices: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
      origin: String(location.origin || location.protocol + '//' + location.host).slice(0, 64),
      path: String(location.pathname || '').slice(0, 64),
    };
    window.__TAURI__.core.invoke('app_smoke_probe', { probe }).catch(() => {});
  } catch (_) {}
})();"#;

/// What the page answered to [`PROBE_JS`].
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Probe {
    pub splashes: u32,
    pub inline_ran: bool,
    pub root_painted: bool,
    pub bridge: bool,
    pub platform: String,
    pub platform_class: String,
    pub media_devices: bool,
    pub origin: String,
    pub path: String,
}

impl Probe {
    /// From the command's JSON argument; strings are cut short (they end up in a log).
    pub fn from_json(v: &serde_json::Value) -> Probe {
        let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or_default().chars().take(64).collect::<String>();
        let b = |k: &str| v.get(k).and_then(|x| x.as_bool()).unwrap_or(false);
        Probe {
            splashes: v.get("splashes").and_then(|x| x.as_u64()).unwrap_or(0).min(99) as u32,
            inline_ran: b("inlineRan"),
            root_painted: b("rootPainted"),
            bridge: b("bridge"),
            platform: s("platform"),
            platform_class: s("platformClass"),
            media_devices: b("mediaDevices"),
            origin: s("origin"),
            path: s("path"),
        }
    }
}

/// Everything the shell knows about the boot so far.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    /// app-mounted (React).
    pub mounted: bool,
    /// painted / forced-dismiss (index.html after the splash, App.jsx 2.5 s after mount).
    pub painted: bool,
    /// inline-missing: index.html's inline boot scripts never ran.
    pub inline_missing: bool,
    /// Inline scripts the CSP blocked (page warnings forwarded to app_log).
    pub csp_inline_blocked: u32,
    pub probe: Option<Probe>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Verdict {
    pub done: bool,
    pub ok: bool,
    pub reason: String,
}

impl Verdict {
    fn wait() -> Verdict {
        Verdict { done: false, ok: false, reason: String::new() }
    }
    fn fail(reason: impl Into<String>) -> Verdict {
        Verdict { done: true, ok: false, reason: reason.into() }
    }
}

/// A forwarded page warning that is a blocked inline script: the shim's own
/// securitypolicyviolation line ("CSP script-src-elem blocked inline"), or the engine's console
/// wording (Chromium, WebKit).
pub fn is_inline_csp_violation(message: &str) -> bool {
    let m = message.to_ascii_lowercase();
    let shim = m.contains("csp script-src") && m.contains("blocked inline");
    let engine = m.contains("content security policy") && (m.contains("inline script") || (m.contains("script-src") && m.contains("inline")));
    shim || engine
}

/// evaluateBootSmoke: pass once React mounted, the page painted, the splash is gone, the
/// probe saw a painted #root and the settle time passed; fail at once on a blocked inline
/// script, and at the timeout with the step that never came.
pub fn evaluate(s: &Sample, elapsed_ms: u64, timeout_ms: u64) -> Verdict {
    if s.csp_inline_blocked > 0 {
        return Verdict::fail(format!("{} inline script(s) blocked by CSP", s.csp_inline_blocked));
    }
    if s.inline_missing {
        return Verdict::fail("index.html inline boot scripts did not run");
    }
    if let Some(p) = &s.probe {
        if s.mounted && s.painted && elapsed_ms >= SETTLE_MS && p.root_painted && p.splashes == 0 {
            if !p.inline_ran {
                return Verdict::fail("index.html inline boot scripts did not run");
            }
            if !p.bridge {
                return Verdict::fail("window.electronAPI (the shell bridge) is missing");
            }
            return Verdict { done: true, ok: true, reason: "painted, splash removed".into() };
        }
    }
    if elapsed_ms >= timeout_ms {
        let why = match &s.probe {
            None => "no answer from the page probe",
            Some(p) if p.splashes > 0 => "boot splash still on screen",
            _ if !s.mounted => "React never reported app-mounted",
            _ if !s.painted => "the page never reported painted",
            _ => "app never painted",
        };
        return Verdict::fail(format!("{why} after {elapsed_ms}ms"));
    }
    Verdict::wait()
}

/// The line written to stdout / the result file.
pub fn result_json(v: &Verdict, s: &Sample, elapsed_ms: u64, os: &str) -> String {
    serde_json::json!({ "ok": v.ok, "reason": v.reason, "elapsedMs": elapsed_ms, "os": os, "sample": s }).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn painted_probe() -> Probe {
        Probe { splashes: 0, inline_ran: true, root_painted: true, bridge: true, platform: "darwin".into(), ..Default::default() }
    }

    #[test]
    fn switch() {
        let a = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(requested(&a(&["Descall", ARG]), None));
        assert!(requested(&a(&["Descall"]), Some("boot")));
        assert!(requested(&a(&["Descall"]), Some(" BOOT ")));
        assert!(!requested(&a(&["Descall"]), None));
        assert!(!requested(&a(&["Descall"]), Some("1")));
        assert!(!requested(&a(&[ARG]), None), "argv[0] is the program");
        assert!(!requested(&a(&["Descall", "--descall-smoke-boot=1"]), None));
    }

    #[test]
    fn hold() {
        assert_eq!(hold_ms(None), 0);
        assert_eq!(hold_ms(Some("8000")), 8000);
        assert_eq!(hold_ms(Some("x")), 0);
        assert_eq!(hold_ms(Some("99999999")), MAX_HOLD_MS);
    }

    #[test]
    fn passes_only_when_everything_is_there() {
        let full = Sample { mounted: true, painted: true, probe: Some(painted_probe()), ..Default::default() };
        assert!(evaluate(&full, SETTLE_MS, TIMEOUT_MS).ok);
        assert!(!evaluate(&full, SETTLE_MS - 1, TIMEOUT_MS).done, "settle time first");
        for broken in [
            Sample { mounted: false, ..full.clone() },
            Sample { painted: false, ..full.clone() },
            Sample { probe: None, ..full.clone() },
            Sample { probe: Some(Probe { splashes: 1, ..painted_probe() }), ..full.clone() },
            Sample { probe: Some(Probe { root_painted: false, ..painted_probe() }), ..full.clone() },
        ] {
            let v = evaluate(&broken, SETTLE_MS, TIMEOUT_MS);
            assert!(!v.done, "{broken:?} waits");
            let v = evaluate(&broken, TIMEOUT_MS, TIMEOUT_MS);
            assert!(v.done && !v.ok && v.reason.ends_with(&format!("after {TIMEOUT_MS}ms")), "{broken:?}: {v:?}");
        }
    }

    #[test]
    fn fails_fast_on_blocked_scripts_and_a_missing_bridge() {
        let full = Sample { mounted: true, painted: true, probe: Some(painted_probe()), ..Default::default() };
        let v = evaluate(&Sample { csp_inline_blocked: 2, ..full.clone() }, 0, TIMEOUT_MS);
        assert!(v.done && !v.ok && v.reason.contains("blocked by CSP"));
        assert!(!evaluate(&Sample { inline_missing: true, ..Default::default() }, 0, TIMEOUT_MS).ok);
        let v = evaluate(&Sample { probe: Some(Probe { inline_ran: false, ..painted_probe() }), ..full.clone() }, SETTLE_MS, TIMEOUT_MS);
        assert!(v.done && !v.ok && v.reason.contains("inline"));
        let v = evaluate(&Sample { probe: Some(Probe { bridge: false, ..painted_probe() }), ..full }, SETTLE_MS, TIMEOUT_MS);
        assert!(v.done && !v.ok && v.reason.contains("bridge"));
    }

    #[test]
    fn timeout_names_the_missing_step() {
        let v = evaluate(&Sample::default(), TIMEOUT_MS, TIMEOUT_MS);
        assert!(v.reason.starts_with("no answer from the page probe"));
        let v = evaluate(&Sample { probe: Some(Probe { splashes: 1, ..Default::default() }), ..Default::default() }, TIMEOUT_MS, TIMEOUT_MS);
        assert!(v.reason.starts_with("boot splash still on screen"));
        let v = evaluate(&Sample { probe: Some(painted_probe()), ..Default::default() }, TIMEOUT_MS, TIMEOUT_MS);
        assert!(v.reason.starts_with("React never reported app-mounted"));
    }

    #[test]
    fn csp_wording() {
        assert!(is_inline_csp_violation("Refused to execute inline script because it violates the following Content Security Policy directive: \"script-src 'self'\""));
        assert!(is_inline_csp_violation("[csp] Content Security Policy: script-src 'self' blocked an inline script"));
        assert!(!is_inline_csp_violation("Refused to load the image because it violates the following Content Security Policy directive"));
        assert!(is_inline_csp_violation("CSP script-src-elem blocked inline"));
        assert!(!is_inline_csp_violation("CSP img-src blocked https://x.example/a.png"));
        assert!(!is_inline_csp_violation("CSP script-src-elem blocked https://x.example/a.js"));
        assert!(!is_inline_csp_violation("inline script ran"));
    }

    #[test]
    fn probe_json_is_bounded() {
        let v = serde_json::json!({ "splashes": 5000, "inlineRan": true, "rootPainted": true, "bridge": true, "platform": "darwin", "origin": "x".repeat(500) });
        let p = Probe::from_json(&v);
        assert_eq!(p.splashes, 99);
        assert_eq!(p.origin.len(), 64);
        assert_eq!(p.platform, "darwin");
        assert_eq!(Probe::from_json(&serde_json::Value::Null), Probe::default());
        let out = result_json(&Verdict { done: true, ok: true, reason: "x".into() }, &Sample::default(), 5, "macos");
        let back: serde_json::Value = serde_json::from_str(&out).unwrap();
        assert_eq!(back["ok"], true);
        assert_eq!(back["os"], "macos");
    }

    /// The probe answers through the command the app registers and the guard allows for main.
    #[test]
    fn probe_command_is_registered() {
        assert!(PROBE_JS.contains("invoke('app_smoke_probe'"));
        let main = include_str!("../../../app/src-tauri/src/main.rs");
        assert!(main.contains("commands::app::app_smoke_probe,"));
        assert!(crate::ipc_policy::allowed("main", "app_smoke_probe"));
        assert!(!crate::ipc_policy::allowed("notif-1", "app_smoke_probe"));
    }
}
