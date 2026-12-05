//! Descall+ app lock: which windows the lock covers and when it starts locked. Port of the
//! window rules in `frontend/electron/premium/features/app_lock.cjs` (`start`, `hideOtherWindows`,
//! the `browser-window-created` hook).
//!
//! - A restart must not open the app unlocked: with the lock enabled and a PIN record present,
//!   the shell starts locked (Electron `if (config.enabled) lock('launch')`).
//! - The main window draws the lock screen itself. Every other app window (a pop-out, an extra
//!   account window) is hidden while locked, also one that opens after the lock (session
//!   restore, the tray account menu), and comes back on unlock. Portal windows (call, sidebar)
//!   are `about:blank` documents of the main renderer, which Electron does not hide either.

/// Window kinds the lock hides (the shell's registry kinds, `premium/wins.rs`).
pub const HIDDEN_KINDS: &[&str] = &["popout", "account"];

/// Whether the shell starts locked: the lock is enabled and a PIN record exists.
pub fn locks_at_launch(enabled: bool, has_pin: bool) -> bool {
    enabled && has_pin
}

/// Whether the lock hides this window (never the main window, which shows the PIN screen).
pub fn covers(label: &str, kind: &str) -> bool {
    label != "main" && HIDDEN_KINDS.contains(&kind)
}

/// Whether a window that is opened or shown now must stay hidden until the PIN is entered.
pub fn hold_while_locked(locked: bool, label: &str, kind: &str) -> bool {
    locked && covers(label, kind)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lock_scope::{shipped, waits_under_lock};

    const APP_LOCK_RS: &str = include_str!("../../../app/src-tauri/src/premium/features/app_lock.rs");

    #[test]
    fn starts_locked_only_with_the_lock_on_and_a_pin() {
        assert!(locks_at_launch(true, true), "a restart must not open the app unlocked");
        assert!(!locks_at_launch(true, false));
        assert!(!locks_at_launch(false, true));
        assert!(!locks_at_launch(false, false));
    }

    #[test]
    fn covers_pop_outs_and_account_windows_never_main() {
        assert!(covers("popout-3", "popout"));
        assert!(covers("acct-0a1b2c3d4e5f", "account"));
        assert!(!covers("main", "main"));
        assert!(!covers("main", "popout"), "main draws the lock screen");
        // Portal windows belong to the main renderer (Electron: about:blank, not an app URL).
        assert!(!covers("pip", "call"));
        assert!(!covers("sidebar", "sidebar"));
        assert!(!covers("launcher", "launcher"));
        assert!(!covers("acct-1", ""), "an untracked window is not guessed from its label");
    }

    #[test]
    fn windows_opened_while_locked_stay_hidden() {
        assert!(hold_while_locked(true, "popout-1", "popout"), "session restore / a pop-out");
        assert!(hold_while_locked(true, "acct-ab", "account"), "tray account menu");
        assert!(!hold_while_locked(false, "popout-1", "popout"), "unlocked: shown as usual");
        assert!(!hold_while_locked(true, "main", "main"));
        assert!(!hold_while_locked(true, "pip", "call"));
    }

    /// The Tauri app crate only builds on Windows: check its source for the wiring.
    #[test]
    fn the_tauri_feature_locks_at_launch_and_holds_new_windows() {
        let src = shipped(APP_LOCK_RS);
        let start = &src[src.find("fn start(&self, h: &Host)").expect("start")..];
        let start = &start[..start.find("\n    fn stop(").expect("stop after start")];
        assert!(start.contains("app_lock::locks_at_launch("), "start() decides with locks_at_launch");
        assert!(start.contains("self.do_lock(h, \"launch\")"), "start() locks with reason launch");
        assert!(src.contains("app_lock::hold_while_locked("), "new windows are checked against the lock");
        assert!(src.contains("app_lock::covers("), "hide_others uses the same window rule");
        let wins = shipped(include_str!("../../../app/src-tauri/src/premium/wins.rs"));
        let track = &wins[wins.find("pub fn track(").expect("track")..];
        let track = &track[..track.find("\n}\n").expect("end of track")];
        assert!(track.contains("app_lock::hold_if_locked("), "track() hides a window opened while locked");
        let show = &wins[wins.find("pub fn show(").expect("show")..];
        let show = &show[..show.find("\n}\n").expect("end of show")];
        assert!(show.contains("app_lock::hold_if_locked("), "show() never reveals a window while locked");
        let acct = shipped(include_str!("../../../app/src-tauri/src/premium/features/multi_account.rs"));
        assert!(acct.contains("app_lock::hold_if_locked("), "an existing account window is not shown while locked");
    }

    /// The hidden-window list is taken from the creating thread (which can be the event loop):
    /// it must never be held across a call that waits for the event loop (lock_scope.rs).
    #[test]
    fn the_hidden_list_is_never_held_across_an_event_loop_wait() {
        let src = shipped(APP_LOCK_RS);
        assert!(src.matches("lock(&HIDDEN)").count() >= 2, "the scan sees the list's locks");
        let found = waits_under_lock(src, "lock(&HIDDEN)");
        assert!(found.is_empty(), "hidden list held across an event-loop wait: {found:?}");
    }
}
