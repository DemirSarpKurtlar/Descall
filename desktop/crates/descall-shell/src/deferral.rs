//! When a downloaded update may restart the app. Port of electron/updateDeferral.cjs.
//!
//! Downloading is always allowed. Installing is not while a voice session is busy (DM call
//! or ring, group call or ring, server voice including connecting, screen share) or while
//! the user is typing / uploading / recording. An automatic install happens only when:
//! - the user left every call and stayed out for CALL_GRACE_MS (2 min);
//! - the session is locked, or input idle for SYSTEM_IDLE_THRESHOLD_MS, outside a grace;
//! - the update never overlapped a call and the window was in the background for
//!   BACKGROUND_SETTLE_MS (12 s);
//! - prelaunch (no page yet, so no call can exist).
//!
//! While a game or another full-screen app is in front (`gaming`: Windows full-screen state,
//! a game found by the page's activity scan, or the shell's own scan of game_procs; Dec 2026,
//! owner report "otomatik güncelleme oyunda da yapıyo") every automatic path waits except the
//! locked session. The cold-start gate too (owner, 19 Dec 2026: "ping rises a lot, it must
//! NEVER update while a game is running"): a game seen while the gate is open closes it
//! ([`gate_after_gaming`]), and a staged update never installs as "prelaunch" over a game.
//!
//! Downloading waits for games too (4.7.5, owner report 18 Dec 2026 "oyundayken hala indirme
//! başlatıyo her sürüm"): the rule above held only the install, so the 5-minute check and the
//! check on blur (alt-tab into the game) still downloaded the next release under the player.
//! No automatic check starts while a game runs or within [`GAME_END_SETTLE_MS`] after one was
//! last seen ([`download_hold`]); a download already running stops when a game shows up and the
//! next check after the game picks it up again. Only the user's own Check (Settings > Desktop
//! app, the card's retry) downloads during a game.
//!
//! An explicit "restart now" after the user confirmed is the only mid-call install.

use serde::Serialize;

pub const CALL_GRACE_MS: u64 = 2 * 60 * 1000;
pub const SYSTEM_IDLE_THRESHOLD_MS: u64 = 2 * 60 * 1000;
pub const BACKGROUND_SETTLE_MS: u64 = 12 * 1000;
/// main.cjs UPDATE_CHECK_INTERVAL_MS and UPDATE_INSTALL_POLL_MS.
pub const UPDATE_CHECK_INTERVAL_MS: u64 = 5 * 60 * 1000;
pub const UPDATE_INSTALL_POLL_MS: u64 = 5 * 1000;
/// main.cjs runPrelaunchUpdateGate checked, downloaded and installed from the splash before the
/// main window opened, so a cold start came up on the new version (owner: "update on start, like
/// Electron"). The Rust shell has no splash window of its own: it checks at once on a cold
/// start with Electron's two limits. A check that finds a release within
/// [`PRELAUNCH_CHECK_TIMEOUT_MS`] of the start keeps the gate open until its download ends, at
/// most [`PRELAUNCH_DOWNLOAD_TIMEOUT_MS`] later ([`prelaunch_found`]); an update staged inside
/// the gate installs at once (reason "prelaunch") unless a call or unsent text holds it. Later
/// ones follow the normal deferral.
pub const PRELAUNCH_CHECK_TIMEOUT_MS: u64 = 25 * 1000;
pub const PRELAUNCH_DOWNLOAD_TIMEOUT_MS: u64 = 10 * 60 * 1000;
/// The gate before any release is found (the check timeout).
pub const PRELAUNCH_GATE_MS: u64 = PRELAUNCH_CHECK_TIMEOUT_MS;
/// First check after an updater relaunch: the installer that started us finishes meanwhile
/// (and the version was checked a moment ago by the run that installed it).
pub const RELAUNCH_FIRST_CHECK_MS: u64 = 45 * 1000;
/// main.cjs: a check when the window loses the focus, at most one per 15 minutes.
pub const BLUR_CHECK_GAP_MS: u64 = 15 * 60 * 1000;
/// Minimize / hide to the tray check every time in main.cjs; one per minute here is plenty and
/// keeps a user who minimizes often from hitting the update endpoint each time.
pub const AWAY_CHECK_GAP_MS: u64 = 60 * 1000;

/// A game seen this recently still holds automatic downloads: loading screens, alt-tab between
/// matches and the Windows full-screen state flickering off for a moment are not "the game ended".
pub const GAME_END_SETTLE_MS: u64 = 2 * 60 * 1000;
/// Background check interval while a game holds the download, so the update comes soon after the
/// game ends instead of up to [`UPDATE_CHECK_INTERVAL_MS`] later.
pub const GAMING_RECHECK_MS: u64 = 60 * 1000;
/// How often a running automatic download looks for a game that just started.
pub const DOWNLOAD_GAME_WATCH_MS: u64 = 2 * 1000;
/// Blur / minimize / hide checks wait this long first: alt-tab into a launcher is followed by
/// the game a few seconds later, and the check then sees it instead of starting a download.
pub const AWAY_CHECK_DELAY_MS: u64 = 15 * 1000;

/// Whether an automatic check / download may run now. `None` = go; `Some(reason)` = wait.
/// `user_asked`: the user pressed Check (always allowed). `gaming`: a game / full-screen app now;
/// `last_gaming_at`: the last moment one was seen (epoch ms).
pub fn download_hold(user_asked: bool, gaming: bool, last_gaming_at: Option<u64>, now: u64) -> Option<&'static str> {
    if user_asked {
        return None;
    }
    if gaming {
        return Some("gaming");
    }
    match last_gaming_at {
        Some(t) if now.saturating_sub(t) < GAME_END_SETTLE_MS => Some("game-settling"),
        _ => None,
    }
}

/// Delay before the next background check: sooner while a game holds the download.
pub fn next_check_delay_ms(held_for_game: bool) -> u64 {
    if held_for_game {
        GAMING_RECHECK_MS
    } else {
        UPDATE_CHECK_INTERVAL_MS
    }
}

/// Check reasons that are the user's own (Settings > Desktop app "Check", the card's retry):
/// they download even during a game. Every background reason waits ([`download_hold`]).
pub fn is_user_check(reason: &str) -> bool {
    reason == "ipc"
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    pub update_ready: bool,
    pub voice_busy: bool,
    /// Typing / uploading in the page. Blocks install, never arms the call grace.
    pub user_busy: bool,
    /// Epoch ms; Some while the post-call grace window runs.
    pub grace_until: Option<u64>,
    /// True once a pending update overlapped a voice session (blocks the 12 s path).
    pub call_deferral_armed: bool,
    pub app_in_background: bool,
    pub background_since: Option<u64>,
    pub system_idle_ms: u64,
    pub session_locked: bool,
    pub prelaunch: bool,
    /// A game or full-screen app is in front (no automatic restart under the player).
    pub gaming: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Event {
    UpdateReady,
    VoiceBusy(bool),
    UserBusy(bool),
    /// Page crash / reload / window closed.
    ResetVoice,
    Presence { app_in_background: bool, system_idle_ms: u64, session_locked: bool, prelaunch: bool },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Install,
    Wait,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Decision {
    pub action: Action,
    pub reason: &'static str,
}

const fn wait(reason: &'static str) -> Decision {
    Decision { action: Action::Wait, reason }
}
const fn install(reason: &'static str) -> Decision {
    Decision { action: Action::Install, reason }
}

pub fn apply(state: &State, event: Event, now: u64) -> State {
    apply_with(state, event, now, CALL_GRACE_MS)
}

pub fn apply_with(state: &State, event: Event, now: u64, grace_ms: u64) -> State {
    let mut next = state.clone();
    match event {
        Event::UpdateReady => {
            next.update_ready = true;
            if next.voice_busy {
                next.call_deferral_armed = true;
                next.grace_until = None;
            }
        }
        Event::VoiceBusy(true) => {
            // A call starting during grace cancels the grace; the next leave starts a new one.
            next.voice_busy = true;
            next.grace_until = None;
            if next.update_ready {
                next.call_deferral_armed = true;
            }
        }
        Event::VoiceBusy(false) => {
            if next.voice_busy {
                next.voice_busy = false;
                next.grace_until = if next.update_ready && next.call_deferral_armed { Some(now + grace_ms) } else { None };
            }
        }
        Event::UserBusy(b) => next.user_busy = b,
        Event::ResetVoice => {
            // Same transition as "call ended" when a call was up; a reset while idle must not
            // start or extend a grace window.
            let cleared = State { user_busy: false, ..state.clone() };
            return apply_with(&cleared, Event::VoiceBusy(false), now, grace_ms);
        }
        Event::Presence { app_in_background, system_idle_ms, session_locked, prelaunch } => {
            next.app_in_background = app_in_background;
            next.system_idle_ms = system_idle_ms;
            next.session_locked = session_locked;
            next.prelaunch = prelaunch;
            if app_in_background {
                if next.background_since.is_none() {
                    next.background_since = Some(now);
                }
            } else {
                next.background_since = None;
            }
        }
    }
    next
}

/// The busy and presence signals of one moment (syncDeferralSignals). The shell reads them
/// BEFORE it takes its updater lock: reading whether the window is in the background asks the
/// event loop (is_visible / is_minimized / is_focused), and the event loop takes that lock
/// itself (voice / activity busy, tray state). Read under the lock from the install poll, the
/// two waited for each other and the app froze.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Readings {
    pub voice_busy: bool,
    pub user_busy: bool,
    pub app_in_background: bool,
    pub system_idle_ms: u64,
    pub session_locked: bool,
    /// Still inside the cold-start gate ([`in_prelaunch`]).
    pub prelaunch: bool,
    /// Windows says a full-screen app / game is in front, or the page saw a game running.
    pub gaming: bool,
}

/// Fold one set of [`Readings`] into the state (busy edges first, then presence).
pub fn sync_readings(state: &State, r: Readings, now: u64) -> State {
    let mut next = state.clone();
    if r.voice_busy != next.voice_busy {
        next = apply(&next, Event::VoiceBusy(r.voice_busy), now);
    }
    if r.user_busy != next.user_busy {
        next = apply(&next, Event::UserBusy(r.user_busy), now);
    }
    next.gaming = r.gaming;
    apply(&next, Event::Presence { app_in_background: r.app_in_background, system_idle_ms: r.system_idle_ms, session_locked: r.session_locked, prelaunch: r.prelaunch }, now)
}

/// End of the cold-start gate ([`PRELAUNCH_GATE_MS`] after `started_ms`); none after an updater
/// relaunch (that run was itself the install).
pub fn prelaunch_until(started_ms: u64, updater_relaunch: bool) -> Option<u64> {
    (!updater_relaunch).then(|| started_ms + PRELAUNCH_GATE_MS)
}

/// The startup check found a release at `now`: inside the gate, the gate stays open for its
/// download (main.cjs PRELAUNCH_DOWNLOAD_TIMEOUT_MS); otherwise unchanged.
pub fn prelaunch_found(until: Option<u64>, now: u64) -> Option<u64> {
    if in_prelaunch(until, now) {
        Some(now + PRELAUNCH_DOWNLOAD_TIMEOUT_MS)
    } else {
        until
    }
}

/// A game / full-screen app seen while the cold-start gate is open closes the gate: nothing is
/// installed "at once" over it, the update follows the normal deferral after the game.
pub fn gate_after_gaming(until: Option<u64>, gaming: bool) -> Option<u64> {
    if gaming {
        None
    } else {
        until
    }
}

pub fn in_prelaunch(until: Option<u64>, now: u64) -> bool {
    until.is_some_and(|u| now < u)
}

/// Delay of the first background check: at once on a cold start (main.cjs checked from the
/// splash), [`RELAUNCH_FIRST_CHECK_MS`] after an updater relaunch.
pub fn first_check_delay_ms(updater_relaunch: bool) -> u64 {
    if updater_relaunch {
        RELAUNCH_FIRST_CHECK_MS
    } else {
        0
    }
}

/// The window left the user's sight (main.cjs tryBackgroundCheck): minimized, hidden to the
/// tray, or blurred.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AwayTrigger {
    Minimize,
    Hide,
    Blur,
}

/// Whether this away event checks for an update now. `last` is the previous check of the same
/// family (blur, or minimize / hide).
pub fn away_check_due(trigger: AwayTrigger, last: Option<u64>, now: u64) -> bool {
    let gap = if trigger == AwayTrigger::Blur { BLUR_CHECK_GAP_MS } else { AWAY_CHECK_GAP_MS };
    last.is_none_or(|t| now.saturating_sub(t) >= gap)
}

/// Reasons the deferral installs on its own, without the user asking ([`decide`]): the app
/// relaunches out of the way (main.cjs installQuietly), never in front.
pub fn is_quiet_install(reason: &str) -> bool {
    matches!(reason, "call-grace-elapsed" | "session-locked" | "system-idle" | "background-quiet")
}

/// `explicit_confirm`: the user confirmed "restart now" in the page.
pub fn decide(state: &State, now: u64, explicit_confirm: bool) -> Decision {
    decide_with(state, now, explicit_confirm, SYSTEM_IDLE_THRESHOLD_MS, BACKGROUND_SETTLE_MS)
}

pub fn decide_with(state: &State, now: u64, explicit_confirm: bool, idle_ms: u64, settle_ms: u64) -> Decision {
    if !state.update_ready {
        return wait("no-update");
    }
    if explicit_confirm {
        return install("user-confirmed");
    }
    if state.voice_busy {
        return wait("voice-busy");
    }
    // Unsent text / upload / recording would be lost by a restart.
    if state.user_busy {
        return wait("user-busy");
    }
    if let Some(until) = state.grace_until {
        if now < until {
            return wait("call-grace");
        }
    }
    // Nobody is watching the screen: safe even with a game left open.
    if state.session_locked {
        return install("session-locked");
    }
    // A game / full-screen app in front: never restart under the player. Idle time does not
    // count (a controller is not input to Windows; a loading screen is not the user leaving).
    // The cold-start gate waits too (a game started during its download).
    if state.gaming {
        return wait("gaming");
    }
    if state.prelaunch {
        return install("prelaunch");
    }
    if state.grace_until.is_some() {
        return install("call-grace-elapsed");
    }
    if state.system_idle_ms >= idle_ms {
        return install("system-idle");
    }
    // Quiet background install only when this update never overlapped a call.
    if !state.call_deferral_armed && state.app_in_background {
        return match state.background_since {
            Some(since) if now.saturating_sub(since) >= settle_ms => install("background-quiet"),
            _ => wait("background-settling"),
        };
    }
    if state.call_deferral_armed {
        return wait("awaiting-idle");
    }
    wait("foreground-active")
}

/// Folders tauri-plugin-updater leaves in %TEMP% (`<app>-<version>-updater-<random>`, holding
/// the downloaded installer): Update::install ends the process with std::process::exit, so its
/// TempPath never drops and every update left one installer behind (electron main.cjs pruned
/// old setups the same way). Names only; the caller deletes them at the next start.
pub fn is_stale_updater_dir(name: &str, app_name: &str) -> bool {
    let Some(rest) = name.strip_prefix(app_name).and_then(|r| r.strip_prefix('-')) else { return false };
    let Some((version, random)) = rest.split_once("-updater-") else { return false };
    !random.is_empty() && !version.is_empty() && version.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '+')
}

#[cfg(test)]
mod tests {
    //! updateDeferral.selftest.mjs, case for case.
    use super::*;

    fn with(s: &State, f: impl FnOnce(&mut State)) -> State {
        let mut c = s.clone();
        f(&mut c);
        c
    }
    fn presence(bg: bool, idle: u64, locked: bool, pre: bool) -> Event {
        Event::Presence { app_in_background: bg, system_idle_ms: idle, session_locked: locked, prelaunch: pre }
    }

    /// 4.7.5, owner report "oyundayken hala indirme başlatıyo her sürüm": automatic checks do
    /// not download during a game, nor right after it; the user's own Check still does.
    #[test]
    fn no_automatic_download_during_a_game() {
        let now = 10_000_000;
        assert_eq!(download_hold(false, true, Some(now), now), Some("gaming"));
        assert_eq!(download_hold(false, true, None, now), Some("gaming"), "first reading already holds");
        assert_eq!(download_hold(true, true, Some(now), now), None, "the user's Check downloads");
        // Game closed a moment ago (or the full-screen state flickered): still waiting.
        assert_eq!(download_hold(false, false, Some(now - 1_000), now), Some("game-settling"));
        assert_eq!(download_hold(false, false, Some(now - GAME_END_SETTLE_MS + 1), now), Some("game-settling"));
        // Settled: the update downloads.
        assert_eq!(download_hold(false, false, Some(now - GAME_END_SETTLE_MS), now), None);
        assert_eq!(download_hold(false, false, None, now), None, "no game seen: as before");
        // A clock that went backwards never holds forever.
        assert_eq!(download_hold(false, false, Some(now + 5_000), now), Some("game-settling"));
        assert_eq!(download_hold(false, false, Some(now + 5_000), now + 5_000 + GAME_END_SETTLE_MS), None);
    }

    #[test]
    fn background_checks_come_back_soon_after_a_game() {
        assert_eq!(next_check_delay_ms(false), UPDATE_CHECK_INTERVAL_MS);
        assert_eq!(next_check_delay_ms(true), GAMING_RECHECK_MS);
        assert!(GAMING_RECHECK_MS < UPDATE_CHECK_INTERVAL_MS);
        assert!(DOWNLOAD_GAME_WATCH_MS <= 5_000, "a starting game stops the download within seconds");
        assert!(AWAY_CHECK_DELAY_MS >= 10_000, "alt-tab into a launcher: the game shows up first");
    }

    #[test]
    fn only_the_users_check_skips_the_game_hold() {
        assert!(is_user_check("ipc"));
        for r in ["startup", "interval", "blur", "minimize", "hide", "tray"] {
            assert!(!is_user_check(r), "{r}");
        }
    }

    /// The readings taken outside the lock fold in exactly as the old in-lock sync did.
    #[test]
    fn readings_fold_like_the_old_sync() {
        let ready = apply(&State::default(), Event::UpdateReady, 0);
        let r = Readings { voice_busy: true, user_busy: false, app_in_background: false, system_idle_ms: 5, session_locked: false, prelaunch: false, gaming: false };
        let s = sync_readings(&ready, r, 10);
        let by_hand = apply(&apply(&ready, Event::VoiceBusy(true), 10), presence(false, 5, false, false), 10);
        assert_eq!(s, by_hand);
        assert!(s.call_deferral_armed, "a call over a staged update arms the deferral");
        // Call ends while in the background: grace, then the background clock.
        let s = sync_readings(&s, Readings { voice_busy: false, app_in_background: true, ..r }, 20);
        assert_eq!(s.grace_until, Some(20 + CALL_GRACE_MS));
        assert_eq!(s.background_since, Some(20));
        assert_eq!(decide(&s, 30, false).reason, "call-grace");
        // Same readings again: nothing moves (the poll runs every 5 s).
        assert_eq!(sync_readings(&s, Readings { voice_busy: false, app_in_background: true, ..r }, 25).background_since, Some(20));
        let typing = sync_readings(&State { update_ready: true, ..State::default() }, Readings { user_busy: true, ..Readings::default() }, 1);
        assert_eq!(decide(&typing, 2, false).reason, "user-busy");
    }

    #[test]
    fn constants() {
        assert_eq!(CALL_GRACE_MS, 120_000);
        assert_eq!(SYSTEM_IDLE_THRESHOLD_MS, 120_000);
        assert_eq!(BACKGROUND_SETTLE_MS, 12_000);
    }

    #[test]
    fn nothing_staged() {
        let s = with(&State::default(), |s| {
            s.voice_busy = true;
            s.system_idle_ms = SYSTEM_IDLE_THRESHOLD_MS;
        });
        assert_eq!(decide(&s, 0, true).reason, "no-update");
    }

    #[test]
    fn a_live_call_blocks_every_automatic_trigger() {
        let mut s = apply(&State::default(), Event::UpdateReady, 0);
        s = apply(&s, Event::VoiceBusy(true), 0);
        assert!(s.call_deferral_armed);
        assert_eq!(s.grace_until, None);
        let variants = [
            with(&s, |s| {
                s.system_idle_ms = SYSTEM_IDLE_THRESHOLD_MS * 2;
                s.session_locked = true;
            }),
            with(&s, |s| {
                s.app_in_background = true;
                s.background_since = Some(0);
                s.prelaunch = true;
            }),
            with(&s, |s| s.grace_until = Some(0)),
        ];
        for v in variants {
            let d = decide(&v, 60_000, false);
            assert_eq!(d, Decision { action: Action::Wait, reason: "voice-busy" });
        }
    }

    #[test]
    fn explicit_confirm_is_the_only_mid_call_install() {
        let mut s = apply(&State::default(), Event::UpdateReady, 0);
        s = apply(&s, Event::VoiceBusy(true), 0);
        assert_eq!(decide(&s, 1000, true), Decision { action: Action::Install, reason: "user-confirmed" });
    }

    #[test]
    fn leave_call_grace_cancel_and_restart() {
        let mut s = apply(&State::default(), Event::UpdateReady, 0);
        s = apply(&s, Event::VoiceBusy(true), 0);
        s = apply(&s, Event::VoiceBusy(false), 10_000);
        assert_eq!(s.grace_until, Some(10_000 + CALL_GRACE_MS));
        assert!(!s.voice_busy);
        let during = with(&s, |s| {
            s.system_idle_ms = SYSTEM_IDLE_THRESHOLD_MS;
            s.session_locked = true;
            s.app_in_background = true;
            s.background_since = Some(0);
        });
        assert_eq!(decide(&during, 70_000, false), wait("call-grace"));

        s = apply(&s, Event::VoiceBusy(true), 20_000);
        assert_eq!(s.grace_until, None);
        assert!(s.call_deferral_armed);
        assert_eq!(decide(&s, 20_000 + CALL_GRACE_MS, false).reason, "voice-busy");

        s = apply(&s, Event::VoiceBusy(false), 30_000);
        let until = s.grace_until.unwrap();
        assert_eq!(until, 30_000 + CALL_GRACE_MS);
        assert_eq!(decide(&s, until - 1, false), wait("call-grace"));
        // Re-check right before install: busy again -> no install.
        assert_eq!(decide(&with(&s, |s| s.voice_busy = true), until, false), wait("voice-busy"));
        // Grace elapsed and still idle -> install even with the window focused.
        assert_eq!(decide(&s, until, false), install("call-grace-elapsed"));
    }

    #[test]
    fn a_second_not_busy_does_not_extend_the_grace() {
        let mut s = apply(&State::default(), Event::UpdateReady, 0);
        s = apply(&s, Event::VoiceBusy(true), 0);
        s = apply(&s, Event::VoiceBusy(false), 5_000);
        let until = s.grace_until;
        s = apply(&s, Event::VoiceBusy(false), 50_000);
        assert_eq!(s.grace_until, until);
    }

    #[test]
    fn reset_starts_grace_only_if_a_call_was_up() {
        let mut s = apply(&State::default(), Event::VoiceBusy(true), 0);
        s = apply(&s, Event::UpdateReady, 1_000);
        assert!(s.call_deferral_armed);
        s = apply(&s, Event::ResetVoice, 4_000);
        assert!(!s.voice_busy);
        assert_eq!(s.grace_until, Some(4_000 + CALL_GRACE_MS));
        assert_eq!(decide(&s, 5_000, false).reason, "call-grace");

        let mut idle = apply(&State::default(), Event::UpdateReady, 0);
        idle = apply(&idle, Event::ResetVoice, 2_000);
        assert_eq!(idle.grace_until, None);
        assert!(!idle.call_deferral_armed);
        assert!(!idle.voice_busy);
    }

    #[test]
    fn idle_and_lock_install_outside_calls() {
        let mut s = apply(&State::default(), Event::UpdateReady, 0);
        s = apply(&s, presence(false, SYSTEM_IDLE_THRESHOLD_MS - 1, false, false), 0);
        assert_eq!(decide(&s, 1_000, false).reason, "foreground-active");
        s = apply(&s, presence(false, SYSTEM_IDLE_THRESHOLD_MS, false, false), 1_000);
        assert_eq!(decide(&s, 1_000, false).reason, "system-idle");
        s = apply(&s, presence(false, 0, true, false), 1_000);
        assert_eq!(decide(&s, 1_000, false).reason, "session-locked");
    }

    #[test]
    fn background_quiet_path() {
        let mut s = apply(&State::default(), Event::UpdateReady, 0);
        s = apply(&s, presence(true, 0, false, false), 1_000);
        assert_eq!(s.background_since, Some(1_000));
        assert_eq!(decide(&s, 1_000 + BACKGROUND_SETTLE_MS - 1, false).reason, "background-settling");
        assert_eq!(decide(&s, 1_000 + BACKGROUND_SETTLE_MS, false).reason, "background-quiet");
        s = apply(&s, presence(true, 0, false, false), 5_000);
        assert_eq!(s.background_since, Some(1_000), "ticks do not move the settle clock");
        s = apply(&s, presence(false, 0, false, false), 6_000);
        assert_eq!(s.background_since, None);
        s = apply(&s, Event::VoiceBusy(true), 7_000);
        s = apply(&s, Event::VoiceBusy(false), 8_000);
        s = apply(&s, presence(true, 0, false, false), 8_000);
        assert_eq!(decide(&s, 8_000 + BACKGROUND_SETTLE_MS, false).reason, "call-grace");
    }

    #[test]
    fn prelaunch_only_without_a_call() {
        let mut s = apply(&State::default(), Event::UpdateReady, 0);
        s = apply(&s, presence(false, 0, false, true), 0);
        assert_eq!(decide(&s, 0, false).reason, "prelaunch");
        s = apply(&s, Event::VoiceBusy(true), 0);
        assert_eq!(decide(&s, 0, false).reason, "voice-busy");
    }

    #[test]
    fn leaving_a_call_before_an_update_does_not_arm_a_later_grace() {
        let mut s = apply(&State::default(), Event::VoiceBusy(true), 0);
        s = apply(&s, Event::VoiceBusy(false), 1_000);
        assert_eq!(s.grace_until, None);
        assert!(!s.call_deferral_armed);
        s = apply(&s, Event::UpdateReady, 2_000);
        assert!(!s.call_deferral_armed);
    }

    #[test]
    fn typing_holds_the_install_even_hidden_and_idle() {
        let mut s = apply(&State::default(), Event::UpdateReady, 0);
        s = apply(&s, Event::UserBusy(true), 0);
        let hidden = with(&s, |s| {
            s.system_idle_ms = 1_000_000_000;
            s.session_locked = true;
            s.app_in_background = true;
        });
        assert_eq!(decide(&hidden, 1_000_000_000, false), wait("user-busy"));
        assert_eq!(decide(&s, 1_000_000_000, true).action, Action::Install);
        s = apply(&s, Event::UserBusy(false), 1);
        assert!(!s.user_busy);
    }

    #[test]
    fn cold_start_gate() {
        assert_eq!(prelaunch_until(1_000, true), None, "an updater relaunch has no gate");
        let until = prelaunch_until(1_000, false);
        assert_eq!(until, Some(1_000 + PRELAUNCH_CHECK_TIMEOUT_MS), "main.cjs PRELAUNCH_CHECK_TIMEOUT_MS");
        assert_eq!(PRELAUNCH_CHECK_TIMEOUT_MS, 25_000);
        assert_eq!(PRELAUNCH_DOWNLOAD_TIMEOUT_MS, 600_000);
        // Found inside the gate: open for the download (10 min); found later: no change.
        assert_eq!(prelaunch_found(until, 20_000), Some(20_000 + PRELAUNCH_DOWNLOAD_TIMEOUT_MS));
        assert_eq!(prelaunch_found(until, 30_000), until);
        assert_eq!(prelaunch_found(None, 5), None, "an updater relaunch never gets a gate");
        assert!(in_prelaunch(until, 1_000) && in_prelaunch(until, until.unwrap() - 1));
        assert!(!in_prelaunch(until, until.unwrap()) && !in_prelaunch(None, 0));
        assert_eq!(first_check_delay_ms(false), 0, "a cold start checks at once");
        assert_eq!(first_check_delay_ms(true), RELAUNCH_FIRST_CHECK_MS);
        // Staged inside the gate: installs at once, focused window or not, but never over a
        // call or unsent text.
        let ready = apply(&State::default(), Event::UpdateReady, 0);
        let r = Readings { prelaunch: true, ..Readings::default() };
        assert_eq!(decide(&sync_readings(&ready, r, 1), 1, false), install("prelaunch"));
        assert_eq!(decide(&sync_readings(&ready, Readings { voice_busy: true, ..r }, 1), 1, false).reason, "voice-busy");
        assert_eq!(decide(&sync_readings(&ready, Readings { user_busy: true, ..r }, 1), 1, false).reason, "user-busy");
        assert_eq!(decide(&sync_readings(&ready, Readings::default(), 1), 1, false).reason, "foreground-active");
    }

    /// A game open at a cold start (or started during the gate's download) closes the gate:
    /// no "install at once", the update waits like any other.
    #[test]
    fn a_game_closes_the_cold_start_gate() {
        let until = prelaunch_until(1_000, false);
        assert_eq!(gate_after_gaming(until, false), until);
        assert_eq!(gate_after_gaming(until, true), None);
        assert_eq!(gate_after_gaming(None, false), None);
        assert!(!in_prelaunch(gate_after_gaming(until, true), 2_000));
        // Found after the gate closed for a game: it does not open again.
        assert_eq!(prelaunch_found(gate_after_gaming(until, true), 2_000), None);
        // The startup check itself is a background check: held while a game runs.
        assert!(!is_user_check("startup"));
        assert_eq!(download_hold(false, true, None, 2_000), Some("gaming"));
    }

    #[test]
    fn away_checks_are_throttled() {
        assert!(away_check_due(AwayTrigger::Blur, None, 5));
        assert!(!away_check_due(AwayTrigger::Blur, Some(0), BLUR_CHECK_GAP_MS - 1));
        assert!(away_check_due(AwayTrigger::Blur, Some(0), BLUR_CHECK_GAP_MS));
        for t in [AwayTrigger::Minimize, AwayTrigger::Hide] {
            assert!(away_check_due(t, None, 0));
            assert!(!away_check_due(t, Some(10), 10 + AWAY_CHECK_GAP_MS - 1));
            assert!(away_check_due(t, Some(10), 10 + AWAY_CHECK_GAP_MS));
        }
        assert_eq!(BLUR_CHECK_GAP_MS, 15 * 60 * 1000);
    }

    #[test]
    fn quiet_installs_are_the_automatic_ones() {
        for r in ["call-grace-elapsed", "session-locked", "system-idle", "background-quiet"] {
            assert!(is_quiet_install(r), "{r}");
        }
        for r in ["user-confirmed", "ipc", "tray", "quit", "prelaunch", ""] {
            assert!(!is_quiet_install(r), "{r}");
        }
        // Every automatic install reason decide() can return is quiet, except the cold-start gate.
        let base = apply(&State::default(), Event::UpdateReady, 0);
        for s in [
            with(&base, |s| s.session_locked = true),
            with(&base, |s| s.system_idle_ms = SYSTEM_IDLE_THRESHOLD_MS),
            with(&base, |s| {
                s.app_in_background = true;
                s.background_since = Some(0);
            }),
            with(&base, |s| s.grace_until = Some(0)),
        ] {
            let d = decide(&s, BACKGROUND_SETTLE_MS, false);
            assert_eq!(d.action, Action::Install);
            assert!(is_quiet_install(d.reason), "{}", d.reason);
        }
    }

    #[test]
    fn stale_updater_dirs_are_only_ours() {
        assert!(is_stale_updater_dir("Descall-4.2.0-updater-AbC123", "Descall"));
        assert!(is_stale_updater_dir("Descall-4.2.0-beta.1-updater-x", "Descall"));
        assert!(!is_stale_updater_dir("Descall-4.2.0-updater-", "Descall"));
        assert!(!is_stale_updater_dir("Descall-Setup", "Descall"));
        assert!(!is_stale_updater_dir("Other-4.2.0-updater-x", "Descall"));
        assert!(!is_stale_updater_dir("Descall-../x-updater-y", "Descall"));
        assert!(!is_stale_updater_dir("DescallX-4.2.0-updater-y", "Descall"));
    }

    #[test]
    fn a_game_in_front_holds_every_quiet_install() {
        // updateDeferral.selftest.mjs "gaming" case.
        let ready = apply(&State::default(), Event::UpdateReady, 0);
        let playing = Readings { gaming: true, app_in_background: true, system_idle_ms: 30 * 60 * 1000, ..Readings::default() };
        let s = sync_readings(&ready, playing, 0);
        assert!(s.gaming);
        assert_eq!(decide(&s, 10 * 60 * 1000, false).reason, "gaming");
        // A call grace that ran out while playing waits too.
        let c = apply(&apply(&apply(&State::default(), Event::VoiceBusy(true), 0), Event::UpdateReady, 0), Event::VoiceBusy(false), 1_000);
        let c = sync_readings(&c, Readings { gaming: true, ..Readings::default() }, 1_000);
        assert_eq!(decide(&c, 1_000 + CALL_GRACE_MS + 1, false).reason, "gaming");
        // Locked session and an explicit restart still install; voice keeps its reason. The
        // cold-start gate waits for the game (owner, 19 Dec 2026).
        assert_eq!(decide(&sync_readings(&ready, Readings { session_locked: true, ..playing }, 1), 1, false).reason, "session-locked");
        assert_eq!(decide(&sync_readings(&ready, Readings { prelaunch: true, ..playing }, 1), 1, false).reason, "gaming");
        assert_eq!(decide(&sync_readings(&ready, Readings { prelaunch: true, gaming: false, ..playing }, 1), 1, false).reason, "prelaunch");
        assert_eq!(decide(&s, 1, true).reason, "user-confirmed");
        assert_eq!(decide(&sync_readings(&ready, Readings { voice_busy: true, ..playing }, 1), 1, false).reason, "voice-busy");
        // Game closed: the background path resumes.
        let done = sync_readings(&s, Readings { gaming: false, system_idle_ms: 0, ..playing }, 1);
        assert_eq!(decide(&done, BACKGROUND_SETTLE_MS + 1, false).reason, "background-quiet");
    }
}
