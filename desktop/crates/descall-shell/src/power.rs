//! System power and session events, as electron main.cjs scheduleBackgroundUpdateChecks and
//! Electron's own session-end handling reacted to them:
//!
//! - `powerMonitor 'resume'` (back from sleep): look for an update 5 s later;
//! - `'lock-screen'`: a staged update may install now (evaluatePendingUpdate);
//! - `'unlock-screen'`: look for an update 5 s later;
//! - Windows shutdown / sign-out (WM_ENDSESSION): Electron closed its windows, so each page
//!   ran its pagehide / beforeunload work (voice channel left at once, draft saved, app time
//!   flushed). It never installed an update there (before-quit is not emitted on a system
//!   shutdown), and neither does Descall.
//!
//! The app crate's hidden watcher window (app/src-tauri/src/power.rs) feeds the raw Win32
//! messages through [`classify`] and acts on [`reaction`].

/// WM_QUERYENDSESSION: Windows asks whether the session may end. Always yes (Electron did not
/// block shutdown either).
pub const WM_QUERYENDSESSION: u32 = 0x0011;
/// WM_ENDSESSION: wParam != 0 = the session ends after this message returns.
pub const WM_ENDSESSION: u32 = 0x0016;
pub const WM_POWERBROADCAST: u32 = 0x0218;
pub const WM_WTSSESSION_CHANGE: u32 = 0x02B1;
/// Sent once on every wake (with or without user input); Chromium's 'resume' uses it too.
/// PBT_APMRESUMESUSPEND follows it when a user is present: ignored, so one wake = one check.
pub const PBT_APMRESUMEAUTOMATIC: usize = 0x12;
pub const WTS_SESSION_LOCK: usize = 0x7;
pub const WTS_SESSION_UNLOCK: usize = 0x8;
/// A monitor was added, removed or changed resolution (sent to every top-level window).
pub const WM_DISPLAYCHANGE: u32 = 0x007E;
pub const WM_SETTINGCHANGE: u32 = 0x001A;
/// WM_SETTINGCHANGE wParam: the work area changed (taskbar moved, resized, auto-hide).
pub const SPI_SETWORKAREA: usize = 0x2F;

/// main.cjs `setTimeout(() => checkForAppUpdates('resume'), 5 * 1000)` (network comes back).
pub const RESUME_CHECK_DELAY_MS: u64 = 5 * 1000;
/// main.cjs `setTimeout(() => checkForAppUpdates('unlock'), 5 * 1000)`.
pub const UNLOCK_CHECK_DELAY_MS: u64 = 5 * 1000;
/// Most the shutdown path waits for the pages' unload work. Windows allows about 5 s for
/// WM_ENDSESSION before it shows "this app is preventing shutdown"; stay well under it.
pub const END_SESSION_UNLOAD_MS: u64 = 1500;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PowerEvent {
    Resume,
    Lock,
    Unlock,
    /// The Windows session is ending (shutdown, restart, sign-out) and the process will end.
    SessionEnding,
    /// The monitor layout or a work area changed (Electron screen 'display-added' /
    /// 'display-removed' / 'display-metrics-changed').
    DisplayChange,
}

/// Raw window message -> event (None = not ours).
pub fn classify(msg: u32, wparam: usize) -> Option<PowerEvent> {
    match msg {
        WM_POWERBROADCAST if wparam == PBT_APMRESUMEAUTOMATIC => Some(PowerEvent::Resume),
        WM_WTSSESSION_CHANGE if wparam == WTS_SESSION_LOCK => Some(PowerEvent::Lock),
        WM_WTSSESSION_CHANGE if wparam == WTS_SESSION_UNLOCK => Some(PowerEvent::Unlock),
        WM_ENDSESSION if wparam != 0 => Some(PowerEvent::SessionEnding),
        WM_DISPLAYCHANGE => Some(PowerEvent::DisplayChange),
        WM_SETTINGCHANGE if wparam == SPI_SETWORKAREA => Some(PowerEvent::DisplayChange),
        _ => None,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reaction {
    /// Look for an update after `delay_ms` (reason as main.cjs logs it).
    Check { reason: &'static str, delay_ms: u64 },
    /// Re-run the install decision for a staged update now.
    Evaluate { reason: &'static str },
    /// Give the pages their unload moment (app:will-quit), at most `budget_ms`, no install.
    Unload { budget_ms: u64 },
    /// Nothing for the updater; the main window's fit hears about it (window_note).
    None,
}

pub fn reaction(ev: PowerEvent) -> Reaction {
    match ev {
        PowerEvent::Resume => Reaction::Check { reason: "resume", delay_ms: RESUME_CHECK_DELAY_MS },
        PowerEvent::Unlock => Reaction::Check { reason: "unlock", delay_ms: UNLOCK_CHECK_DELAY_MS },
        PowerEvent::Lock => Reaction::Evaluate { reason: "lock-screen" },
        PowerEvent::SessionEnding => Reaction::Unload { budget_ms: END_SESSION_UNLOAD_MS },
        PowerEvent::DisplayChange => Reaction::None,
    }
}

/// What the main window's fit (descall_shell::window_fit::DisplayCalm) learns from an event:
/// the monitors may be off or changing while the session is locked or the PC sleeps, so the
/// shell never shrinks or moves the window to fit such a transient layout.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WindowNote {
    /// The layout changed (or may have: wake from sleep): refit once it has settled.
    DisplayChanged,
    Locked,
    /// Refit once the monitors are back and settled.
    Unlocked,
}

pub fn window_note(ev: PowerEvent) -> Option<WindowNote> {
    match ev {
        PowerEvent::DisplayChange | PowerEvent::Resume => Some(WindowNote::DisplayChanged),
        PowerEvent::Lock => Some(WindowNote::Locked),
        PowerEvent::Unlock => Some(WindowNote::Unlocked),
        PowerEvent::SessionEnding => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn messages_map_like_electron_power_monitor() {
        assert_eq!(classify(WM_POWERBROADCAST, PBT_APMRESUMEAUTOMATIC), Some(PowerEvent::Resume));
        // PBT_APMRESUMESUSPEND (7) follows the automatic resume: one wake, one check.
        assert_eq!(classify(WM_POWERBROADCAST, 0x7), None);
        // PBT_APMSUSPEND (4): nothing to do before sleep.
        assert_eq!(classify(WM_POWERBROADCAST, 0x4), None);
        assert_eq!(classify(WM_WTSSESSION_CHANGE, WTS_SESSION_LOCK), Some(PowerEvent::Lock));
        assert_eq!(classify(WM_WTSSESSION_CHANGE, WTS_SESSION_UNLOCK), Some(PowerEvent::Unlock));
        // WTS_REMOTE_CONNECT (3) and friends are not lock changes.
        assert_eq!(classify(WM_WTSSESSION_CHANGE, 0x3), None);
        assert_eq!(classify(WM_ENDSESSION, 1), Some(PowerEvent::SessionEnding));
        // wParam 0 = another app refused, the session goes on.
        assert_eq!(classify(WM_ENDSESSION, 0), None);
        assert_eq!(classify(WM_QUERYENDSESSION, 0), None);
        assert_eq!(classify(WM_DISPLAYCHANGE, 32), Some(PowerEvent::DisplayChange));
        assert_eq!(classify(WM_SETTINGCHANGE, SPI_SETWORKAREA), Some(PowerEvent::DisplayChange));
        assert_eq!(classify(WM_SETTINGCHANGE, 0), None, "other settings are not display changes");
    }

    #[test]
    fn the_window_fit_waits_out_sleep_lock_and_display_changes() {
        assert_eq!(window_note(PowerEvent::DisplayChange), Some(WindowNote::DisplayChanged));
        assert_eq!(window_note(PowerEvent::Resume), Some(WindowNote::DisplayChanged), "monitors re-enumerate after a wake");
        assert_eq!(window_note(PowerEvent::Lock), Some(WindowNote::Locked));
        assert_eq!(window_note(PowerEvent::Unlock), Some(WindowNote::Unlocked));
        assert_eq!(window_note(PowerEvent::SessionEnding), None);
        assert_eq!(reaction(PowerEvent::DisplayChange), Reaction::None, "no update check for a display change");
    }

    #[test]
    fn reactions_match_main_cjs() {
        assert_eq!(reaction(PowerEvent::Resume), Reaction::Check { reason: "resume", delay_ms: 5000 });
        assert_eq!(reaction(PowerEvent::Unlock), Reaction::Check { reason: "unlock", delay_ms: 5000 });
        assert_eq!(reaction(PowerEvent::Lock), Reaction::Evaluate { reason: "lock-screen" });
        match reaction(PowerEvent::SessionEnding) {
            Reaction::Unload { budget_ms } => assert!(budget_ms >= crate_quit_grace() && budget_ms < 5000),
            other => panic!("shutdown must only unload the pages, got {other:?}"),
        }
    }

    /// state::QUIT_UNLOAD_GRACE_MS in the app crate: the shutdown budget covers it.
    fn crate_quit_grace() -> u64 {
        400
    }
}
