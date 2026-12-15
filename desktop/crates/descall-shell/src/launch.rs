//! Cold-start visibility. Port of electron/launchVisibility.cjs.
//!
//! A manual launch (Start menu, desktop shortcut, taskbar) always shows the window. Hidden
//! boot is only for the Windows login auto-start, registered with `--autostart --hidden`
//! under the Run value `com.descall.app` (the same value name Electron used, so the Task
//! Manager on/off state carries over). A quiet updater relaunch is a one-shot marker.

pub const AUTOSTART_ARGS: [&str; 2] = ["--autostart", "--hidden"];
pub const UPDATER_RELAUNCH_MAX_AGE_MS: i64 = 15 * 60 * 1000;
/// HKCU\Software\Microsoft\Windows\CurrentVersion\Run value name = the AppUserModelID
/// (`com.descall.app`; `com.descall.app.dev` for Descall Dev, crate::channel).
pub const RUN_VALUE: &str = crate::channel::CURRENT.identifier;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartAction {
    Show,
    Hide,
    Minimize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartReason {
    Manual,
    Autostart,
    UpdaterRelaunch,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ColdStart {
    pub action: StartAction,
    pub show_splash: bool,
    pub reason: StartReason,
}

/// A minimized start (StartAction::Minimize) shows the window with ShowWindow(SW_SHOWMINNOACTIVE)
/// itself, so that it takes no focus; tao, which keeps its own record of the window, is told
/// afterwards. Minimized first: tao rewrites the window style when it learns the window is
/// visible, and on a window it does not know is minimized that drops WS_MINIMIZE from a
/// minimized window, which Windows then cannot restore. Without the update at all, tao took the
/// window for hidden for the whole run and its next style change (the title bar minimize) hid
/// it from the taskbar.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TaoSync {
    Minimized,
    Visible,
}

pub const MINIMIZED_START_SYNC: [TaoSync; 2] = [TaoSync::Minimized, TaoSync::Visible];

/// Saved "start in background" mode of the previous run.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BackgroundMode {
    Hidden,
    Minimized,
}

/// Why the app relaunches; decides how it comes back (the one-shot relaunch marker).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Relaunch {
    /// An install the deferral started on its own (deferral::is_quiet_install): main.cjs
    /// installQuietly brought the app back minimized when the window was on screen, else in
    /// the tray. Never in front: the user is in a game or another app, or away.
    Quiet,
    /// The cold-start gate installed while the app was still starting: back the way this start
    /// meant to open (`start`, from [`start_mode`]) unless the window is already on screen.
    Prelaunch { start: Option<BackgroundMode> },
    /// The user asked (Restart now, Update and quit, Settings > Restart): as the window was left.
    AsLeft,
}

/// The marker's mode: None = shown, else how the relaunched window starts.
pub fn relaunch_mode(kind: Relaunch, visible: bool, minimized: bool) -> Option<BackgroundMode> {
    let as_left = if !visible {
        Some(BackgroundMode::Hidden)
    } else if minimized {
        Some(BackgroundMode::Minimized)
    } else {
        None
    };
    match kind {
        Relaunch::Quiet if visible => Some(BackgroundMode::Minimized),
        Relaunch::Quiet => Some(BackgroundMode::Hidden),
        Relaunch::Prelaunch { start } if !visible => start,
        Relaunch::Prelaunch { .. } | Relaunch::AsLeft => as_left,
    }
}

/// How the app comes back after installing an update for `reason` (the install reasons of
/// deferral::decide plus the explicit ones: "ipc", "tray", "user-confirmed").
pub fn install_relaunch(reason: &str, start: Option<BackgroundMode>) -> Relaunch {
    if reason == "prelaunch" {
        Relaunch::Prelaunch { start }
    } else if crate::deferral::is_quiet_install(reason) {
        Relaunch::Quiet
    } else {
        Relaunch::AsLeft
    }
}

/// The visibility a cold start chose, as a relaunch mode (None = shown).
pub fn start_mode(action: StartAction) -> Option<BackgroundMode> {
    match action {
        StartAction::Show => None,
        StartAction::Hide => Some(BackgroundMode::Hidden),
        StartAction::Minimize => Some(BackgroundMode::Minimized),
    }
}

/// True for an argument that is a URI (`descall:dm/x`, `descall://...`, `https://...`): what a
/// web page or a document can make Windows start the app with. Drive paths (`C:\x`) are not.
pub fn is_uri_arg(arg: &str) -> bool {
    let arg = arg.trim().trim_matches('"');
    if arg.contains("://") {
        return true;
    }
    match arg.split_once(':') {
        Some((scheme, _)) => scheme.len() >= 2 && scheme.starts_with(|c: char| c.is_ascii_alphabetic()) && scheme.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.')),
        None => false,
    }
}

pub fn has_arg<S: AsRef<str>>(argv: &[S], flag: &str) -> bool {
    // A URL argument (an OS link such as descall://... that a web page can start the app
    // with) never carries launch flags, whatever text it holds: `descall:x --hidden` (a link
    // with raw spaces, which Windows hands over as one argument) used to start Descall hidden.
    argv.iter().map(|a| a.as_ref()).filter(|a| !a.is_empty() && !is_uri_arg(a)).any(|raw| {
        if raw == flag {
            return true;
        }
        let parts: Vec<&str> = raw.split_whitespace().collect();
        parts.len() > 1 && parts.contains(&flag)
    })
}

pub fn is_autostart_launch<S: AsRef<str>>(argv: &[S]) -> bool {
    AUTOSTART_ARGS.iter().any(|f| has_arg(argv, f))
}

pub fn is_fresh_relaunch_marker(mtime_ms: Option<i64>, now_ms: i64) -> bool {
    match mtime_ms {
        Some(m) => {
            let age = now_ms - m;
            (-5000..=UPDATER_RELAUNCH_MAX_AGE_MS).contains(&age)
        }
        None => false,
    }
}

pub fn decide_cold_start<S: AsRef<str>>(argv: &[S], background: Option<BackgroundMode>, updater_relaunch: bool) -> ColdStart {
    // --updated alone is not enough: a manual launch that installs from the splash is
    // relaunched with that flag, and a stale tray file must not hide it. A fresh marker comes
    // first: tauri-plugin-updater (and app.restart) relaunch with the SAME argv (NSIS /ARGS),
    // so an app that was started at login keeps `--autostart --hidden` and would come back
    // hidden after "Restart now" although its window was open (electron-updater relaunched
    // with `--updated` only).
    if updater_relaunch {
        return match background {
            Some(mode) => {
                let action = if mode == BackgroundMode::Minimized { StartAction::Minimize } else { StartAction::Hide };
                ColdStart { action, show_splash: false, reason: StartReason::UpdaterRelaunch }
            }
            None => ColdStart { action: StartAction::Show, show_splash: true, reason: StartReason::UpdaterRelaunch },
        };
    }
    if is_autostart_launch(argv) {
        return ColdStart { action: StartAction::Hide, show_splash: false, reason: StartReason::Autostart };
    }
    ColdStart { action: StartAction::Show, show_splash: true, reason: StartReason::Manual }
}

/// A second launch (desktop shortcut, taskbar, Start menu) reached this instance while it was
/// still starting, before its main window existed (Electron `userRequestedShow`): the user
/// asked for the window, so a hidden login start or a quiet updater relaunch shows it too.
/// Before this the request found no window and was dropped: the second click did nothing.
pub fn with_show_request(start: ColdStart, requested: bool) -> ColdStart {
    if requested {
        ColdStart { action: StartAction::Show, ..start }
    } else {
        start
    }
}

/// Marker file (app data folder) once the first start has decided on auto-start. Same name
/// as Electron's (launchVisibility.cjs AUTOSTART_MARKER_FILE), which lives in
/// `%APPDATA%\Descall`; an Electron marker counts too: that user already decided there and the
/// migrator carried their Run value (or its absence) over unchanged.
pub const AUTOSTART_MARKER_FILE: &str = "autostart-initialized";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AutostartAction {
    /// First start ever: turn login auto-start on (Electron's first packaged run did).
    Enable,
    /// The Run value exists but would start the window visible: add the hidden args.
    RewriteArgs,
    None,
}

/// autostartLaunchAction: decided once, never re-enabled after the user turned it off.
/// `run_value` is the current `HKCU\...\Run\com.descall.app` data, if any.
pub fn autostart_launch_action(marker_exists: bool, electron_marker_exists: bool, run_value: Option<&str>) -> AutostartAction {
    if !marker_exists && !electron_marker_exists {
        return AutostartAction::Enable;
    }
    match run_value {
        Some(cmd) if !cmd.trim().is_empty() && !AUTOSTART_ARGS.iter().all(|f| cmd.split_whitespace().any(|p| p == *f)) => AutostartAction::RewriteArgs,
        _ => AutostartAction::None,
    }
}

/// Run value data for an enabled auto-start: the quoted exe plus the hidden args.
pub fn run_command(exe: &str) -> String {
    format!("\"{exe}\" {}", AUTOSTART_ARGS.join(" "))
}

#[cfg(test)]
mod tests {
    //! launchVisibility.selftest.mjs.
    use super::*;

    #[test]
    fn a_minimized_start_tells_tao_minimized_before_visible() {
        assert_eq!(MINIMIZED_START_SYNC, [TaoSync::Minimized, TaoSync::Visible]);
    }

    const EXE: &str = r"C:\Program Files\Descall\Descall.exe";

    #[test]
    fn a_second_launch_during_boot_shows_the_window() {
        let hidden = decide_cold_start(&["descall.exe", "--autostart", "--hidden"], None, false);
        assert_eq!(hidden.action, StartAction::Hide);
        let shown = with_show_request(hidden, true);
        assert_eq!(shown.action, StartAction::Show);
        assert_eq!(shown.reason, StartReason::Autostart, "only the visibility changes");
        assert_eq!(with_show_request(hidden, false), hidden);
        let quiet = decide_cold_start(&["descall.exe"], Some(BackgroundMode::Minimized), true);
        assert_eq!(with_show_request(quiet, true).action, StartAction::Show);
        let manual = decide_cold_start(&["descall.exe"], None, false);
        assert_eq!(with_show_request(manual, true), manual);
    }

    #[test]
    fn url_arguments_never_carry_flags() {
        assert!(!is_autostart_launch(&[EXE, "descall://open --autostart --hidden"]));
        // Links without "//" (descall:whats-new is a valid deep link) carry no flags either.
        assert!(!is_autostart_launch(&[EXE, "descall:x --hidden"]));
        assert!(!is_autostart_launch(&[EXE, "\"DESCALL:dm/a --autostart\""]));
        assert!(!is_autostart_launch(&[EXE, "mailto:a --hidden"]));
        assert!(is_uri_arg("descall:whats-new") && is_uri_arg("https://descall.com") && !is_uri_arg(r"C:\Program Files\Descall\Descall.exe") && !is_uri_arg("--hidden") && !is_uri_arg("--migration-id=m-1"));
        assert!(!is_autostart_launch(&[EXE, "https://x.example/ --hidden"]));
        assert!(is_autostart_launch(&[EXE, "--autostart --hidden"]), "a joined flag string still counts");
        assert_eq!(decide_cold_start(&[EXE, "descall://x --hidden"], None, false).action, StartAction::Show);
    }

    #[test]
    fn autostart_is_decided_once() {
        let ok = run_command(EXE);
        // Fresh install, no Electron before: on, once.
        assert_eq!(autostart_launch_action(false, false, None), AutostartAction::Enable);
        // Turned off later (no Run value): stays off on every later start.
        assert_eq!(autostart_launch_action(true, false, None), AutostartAction::None);
        // Migrated from Electron with auto-start off: the Electron marker keeps it off.
        assert_eq!(autostart_launch_action(false, true, None), AutostartAction::None);
        // On with the hidden args: nothing to do.
        assert_eq!(autostart_launch_action(true, false, Some(&ok)), AutostartAction::None);
        assert_eq!(autostart_launch_action(false, true, Some(&ok)), AutostartAction::None);
        // On, but the value would open the window at login: rewrite with the args.
        assert_eq!(autostart_launch_action(true, false, Some(&format!("\"{EXE}\""))), AutostartAction::RewriteArgs);
        assert_eq!(autostart_launch_action(false, true, Some(&format!("\"{EXE}\" --autostart"))), AutostartAction::RewriteArgs);
        assert_eq!(autostart_launch_action(true, false, Some("  ")), AutostartAction::None);
    }

    #[test]
    fn manual_launch_ignores_stale_flags() {
        assert_eq!(decide_cold_start(&[EXE], Some(BackgroundMode::Hidden), false).action, StartAction::Show);
        assert_eq!(decide_cold_start(&[EXE], Some(BackgroundMode::Minimized), false).reason, StartReason::Manual);
        assert_eq!(decide_cold_start(&[EXE, "--updated"], Some(BackgroundMode::Hidden), false).action, StartAction::Show);
    }

    #[test]
    fn login_autostart_is_the_only_hidden_boot() {
        for flag in AUTOSTART_ARGS {
            let d = decide_cold_start(&[EXE, flag], None, false);
            assert_eq!((d.action, d.show_splash, d.reason), (StartAction::Hide, false, StartReason::Autostart));
        }
        assert_eq!(decide_cold_start(&[EXE, "--hidden-room"], None, false).action, StartAction::Show);
        let joined = format!("{EXE} --autostart --hidden");
        assert_eq!(decide_cold_start(&[joined.as_str()], None, false).action, StartAction::Hide);
    }

    #[test]
    fn quiet_updater_relaunch() {
        assert_eq!(decide_cold_start(&[EXE, "--updated"], Some(BackgroundMode::Hidden), true).action, StartAction::Hide);
        assert_eq!(decide_cold_start(&[EXE], Some(BackgroundMode::Hidden), false).action, StartAction::Show);
        assert_eq!(decide_cold_start(&[EXE], Some(BackgroundMode::Minimized), true).action, StartAction::Minimize);
        assert_eq!(decide_cold_start(&[EXE, "--updated"], None, true).action, StartAction::Show);
    }

    /// Started at login, opened from the tray, then "Restart now": the updater relaunches with
    /// the same `--autostart --hidden` argv. The marker ("shown") must win, or the window is gone.
    #[test]
    fn updater_relaunch_of_a_login_start_comes_back_as_left() {
        let argv = [EXE, "--autostart", "--hidden"];
        let d = decide_cold_start(&argv, None, true);
        assert_eq!((d.action, d.reason), (StartAction::Show, StartReason::UpdaterRelaunch));
        assert_eq!(decide_cold_start(&argv, Some(BackgroundMode::Hidden), true).action, StartAction::Hide);
        assert_eq!(decide_cold_start(&argv, Some(BackgroundMode::Minimized), true).action, StartAction::Minimize);
        // No (or a stale) marker: a real login start stays in the tray.
        assert_eq!(decide_cold_start(&argv, None, false).action, StartAction::Hide);
        assert_eq!(decide_cold_start(&argv, Some(BackgroundMode::Minimized), false).action, StartAction::Hide);
    }

    /// A quiet install never relaunches in front (main.cjs installQuietly): a window that was
    /// on screen, even focused, comes back minimized; one in the tray stays there.
    #[test]
    fn quiet_installs_come_back_out_of_the_way() {
        assert_eq!(relaunch_mode(Relaunch::Quiet, true, false), Some(BackgroundMode::Minimized));
        assert_eq!(relaunch_mode(Relaunch::Quiet, true, true), Some(BackgroundMode::Minimized));
        assert_eq!(relaunch_mode(Relaunch::Quiet, false, false), Some(BackgroundMode::Hidden));
        // And the cold start then never shows / focuses it.
        for (v, m) in [(true, false), (false, false)] {
            let mode = relaunch_mode(Relaunch::Quiet, v, m);
            assert_ne!(decide_cold_start(&[EXE], mode, true).action, StartAction::Show);
        }
        // Restart now / Update and quit: as the window was left.
        assert_eq!(relaunch_mode(Relaunch::AsLeft, true, false), None);
        assert_eq!(relaunch_mode(Relaunch::AsLeft, true, true), Some(BackgroundMode::Minimized));
        assert_eq!(relaunch_mode(Relaunch::AsLeft, false, false), Some(BackgroundMode::Hidden));
        // Cold-start gate: the window may not be up yet; a manual start still comes back shown,
        // a login start stays in the tray, a window already on screen stays as it is.
        let manual = Relaunch::Prelaunch { start: start_mode(StartAction::Show) };
        let login = Relaunch::Prelaunch { start: start_mode(StartAction::Hide) };
        assert_eq!(relaunch_mode(manual, false, false), None);
        assert_eq!(relaunch_mode(login, false, false), Some(BackgroundMode::Hidden));
        assert_eq!(relaunch_mode(login, true, false), None, "opened from the tray meanwhile");
        assert_eq!(relaunch_mode(Relaunch::Prelaunch { start: start_mode(StartAction::Minimize) }, false, false), Some(BackgroundMode::Minimized));
        // Install reasons.
        for r in ["background-quiet", "system-idle", "session-locked", "call-grace-elapsed"] {
            assert_eq!(install_relaunch(r, None), Relaunch::Quiet, "{r}");
        }
        for r in ["ipc", "tray", "user-confirmed"] {
            assert_eq!(install_relaunch(r, Some(BackgroundMode::Hidden)), Relaunch::AsLeft, "{r}");
        }
        assert_eq!(install_relaunch("prelaunch", Some(BackgroundMode::Hidden)), Relaunch::Prelaunch { start: Some(BackgroundMode::Hidden) });
    }

    #[test]
    fn relaunch_marker_freshness() {
        let now = 1_700_000_000_000;
        assert!(is_fresh_relaunch_marker(Some(now), now));
        assert!(!is_fresh_relaunch_marker(Some(now - UPDATER_RELAUNCH_MAX_AGE_MS - 1), now));
        assert!(!is_fresh_relaunch_marker(None, now));
    }

    #[test]
    fn run_value_carries_the_hidden_args() {
        let cmd = run_command(EXE);
        assert!(cmd.starts_with('"') && cmd.contains("--autostart") && cmd.contains("--hidden"));
        assert!(is_autostart_launch(&[cmd.as_str()]));
    }
}
