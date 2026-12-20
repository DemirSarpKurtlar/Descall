'use strict';

/**
 * Pure decision logic for when a downloaded Electron update may restart the app.
 *
 * Downloading waits for games (Dec 2026, owner report: ping rose in matches because the
 * app downloaded its next release during play): no automatic download starts while a game
 * or full-screen app is in front or within GAME_END_SETTLE_MS after one was last seen
 * (decideUpdateDownload, port of descall_shell::deferral::download_hold); a running one is
 * cancelled when a game shows up and starts again after it. Only the user's own Check
 * downloads during a game. Installing is not allowed while any voice session is
 * busy (DM call including incoming ring, group call including incoming ring,
 * server voice channel including the join/connecting window, screen share),
 * or while the user is typing / uploading (userBusy, 2.11.1: unsent composer
 * text, a running upload or a voice-message recording).
 *
 * An automatic install is allowed only when one of these is true AND a fresh
 * read still says the user is not in a call:
 *   - the user left every call and stayed out for CALL_GRACE_MS (2 min)
 *   - the OS reports the session locked, or input idle for SYSTEM_IDLE_THRESHOLD_MS
 *     (2 min, 2.11.1), and no post-call grace is still running
 *   - the update never overlapped a call, and the window has been in the
 *     background for BACKGROUND_SETTLE_MS (12s) — the previous quiet path
 *   - splash/prelaunch (no renderer, so no live call can exist)
 * While a game or another full-screen app is in front (`gaming`, Dec 2026, owner
 * report "otomatik güncelleme oyunda da yapıyo") every automatic path waits
 * except the locked session (the splash gate too: it no longer runs at all when
 * a game is open at start): the user is at the keyboard (or on
 * a controller, which Windows does not count as input), and a restart in the
 * middle of a match is exactly what the owner asked us never to do.
 * Normal app quit is electron-updater autoInstallOnAppQuit and is not decided here.
 * An explicit "restart now" after the user confirms is the only mid-call install.
 */

const CALL_GRACE_MS = 2 * 60 * 1000;
const SYSTEM_IDLE_THRESHOLD_MS = 2 * 60 * 1000;
const BACKGROUND_SETTLE_MS = 12 * 1000;
/** A game seen this recently still holds automatic downloads (loading screens, alt-tab). */
const GAME_END_SETTLE_MS = 2 * 60 * 1000;
/** Retry of a held download while / after a game (instead of the 5-minute check). */
const GAMING_RECHECK_MS = 60 * 1000;
/** How often a running automatic download looks for a game that just started. */
const DOWNLOAD_GAME_WATCH_MS = 2 * 1000;

/** Check reasons that are the user's own (Settings > Desktop app "Check", the card's retry). */
function isUserCheck(reason) {
  return reason === 'ipc';
}

/**
 * Whether an automatic download may start now (descall_shell::deferral::download_hold).
 * @returns {{ action: 'download' | 'wait', reason: string }}
 */
function decideUpdateDownload({ userAsked = false, gaming = false, lastGamingAt = null, now } = {}) {
  if (userAsked) return { action: 'download', reason: 'user-asked' };
  if (gaming) return { action: 'wait', reason: 'gaming' };
  const at = Number(lastGamingAt);
  const t = Number(now) || 0;
  if (lastGamingAt != null && Number.isFinite(at)) {
    // A clock that went backwards (at > t) still waits one settle window at most.
    const since = t >= at ? t - at : 0;
    if (since < GAME_END_SETTLE_MS && t < at + GAME_END_SETTLE_MS) return { action: 'wait', reason: 'game-settling' };
  }
  return { action: 'download', reason: 'clear' };
}

/**
 * The splash update gate at a cold start: skipped while a game is open (it would check,
 * download and restart under the player), otherwise as before.
 */
function decidePrelaunchGate({ packaged = true, smoke = false, gaming = false } = {}) {
  if (!packaged || smoke) return { action: 'skip', reason: 'unpackaged' };
  if (gaming) return { action: 'skip', reason: 'gaming' };
  return { action: 'run', reason: 'cold-start' };
}

function createDeferralState() {
  return {
    updateReady: false,
    voiceBusy: false,
    /** Typing / uploading in the renderer. Blocks install, never arms the call grace. */
    userBusy: false,
    /** Epoch ms. Non-null while the post-call grace window is running. */
    graceUntil: null,
    /** True once a pending update overlapped a voice session. Blocks the 12s background path. */
    callDeferralArmed: false,
    appInBackground: false,
    backgroundSince: null,
    systemIdleMs: 0,
    sessionLocked: false,
    prelaunch: false,
    /** A game or full-screen app is in front (OS full-screen state or a detected game). */
    gaming: false,
  };
}

function applyDeferralEvent(state, event, opts = {}) {
  const graceMs = opts.graceMs ?? CALL_GRACE_MS;
  const next = { ...state };
  const now = Number(event.now) || 0;

  switch (event.type) {
    case 'update-ready':
      next.updateReady = true;
      if (next.voiceBusy) {
        next.callDeferralArmed = true;
        next.graceUntil = null;
      }
      break;

    case 'voice-busy':
      if (event.busy) {
        // A call starting during grace cancels the grace. The next leave starts a new one.
        next.voiceBusy = true;
        next.graceUntil = null;
        if (next.updateReady) next.callDeferralArmed = true;
      } else if (next.voiceBusy) {
        next.voiceBusy = false;
        if (next.updateReady && next.callDeferralArmed) {
          next.graceUntil = now + graceMs;
        } else {
          next.graceUntil = null;
        }
      }
      break;

    case 'user-busy':
      next.userBusy = Boolean(event.busy);
      break;

    case 'gaming':
      next.gaming = Boolean(event.busy);
      break;

    case 'reset-voice':
      // Renderer crash / reload / window closed. Same transition as "call ended"
      // when a call was active, so a pending update waits out the grace period
      // instead of restarting in the same breath. A reset while already idle
      // must not start or extend a grace window.
      return applyDeferralEvent({ ...state, userBusy: false }, { type: 'voice-busy', busy: false, now }, opts);

    case 'presence':
      next.appInBackground = Boolean(event.appInBackground);
      next.systemIdleMs = Math.max(0, Number(event.systemIdleMs) || 0);
      next.sessionLocked = Boolean(event.sessionLocked);
      next.prelaunch = Boolean(event.prelaunch);
      if (next.appInBackground) {
        if (next.backgroundSince == null) next.backgroundSince = now;
      } else {
        next.backgroundSince = null;
      }
      break;

    default:
      break;
  }

  return next;
}

/**
 * @param {object} state deferral fields plus `now` (epoch ms) and optional `explicitConfirm`
 * @returns {{ action: 'install' | 'wait', reason: string }}
 */
function decideUpdateInstall(state, opts = {}) {
  const idleMs = opts.systemIdleThresholdMs ?? SYSTEM_IDLE_THRESHOLD_MS;
  const settleMs = opts.backgroundSettleMs ?? BACKGROUND_SETTLE_MS;
  const now = Number(state.now);

  if (!state.updateReady) return { action: 'wait', reason: 'no-update' };
  if (!Number.isFinite(now)) return { action: 'wait', reason: 'no-clock' };

  // The only automatic-or-UI path that may cut a live call. The user already
  // confirmed in the renderer. App quit is handled by autoInstallOnAppQuit.
  if (state.explicitConfirm) return { action: 'install', reason: 'user-confirmed' };

  if (state.voiceBusy) return { action: 'wait', reason: 'voice-busy' };
  // Unsent text / upload / recording would be lost by a restart.
  if (state.userBusy) return { action: 'wait', reason: 'user-busy' };

  const graceUntil = state.graceUntil;
  if (graceUntil != null && now < graceUntil) {
    return { action: 'wait', reason: 'call-grace' };
  }

  // Nobody is watching the screen: safe even with a game left open.
  if (state.sessionLocked) return { action: 'install', reason: 'session-locked' };

  // A game / full-screen app in front: never restart under the player. Idle
  // time does not count here (a controller is not input to Windows, and a
  // loading screen or a cutscene is not the user walking away). This holds the
  // splash gate too: a game that started during its download keeps the app open.
  if (state.gaming) return { action: 'wait', reason: 'gaming' };

  // Splash gate runs before any renderer exists. A stuck busy flag must still
  // block this — prelaunch never sets one, and blocking a real call matters more
  // than the splash. Main only uses this when the busy signals are clear.
  if (state.prelaunch) return { action: 'install', reason: 'prelaunch' };

  if (graceUntil != null && now >= graceUntil) {
    return { action: 'install', reason: 'call-grace-elapsed' };
  }

  if (state.systemIdleMs >= idleMs) return { action: 'install', reason: 'system-idle' };

  // Quiet background install only when this update never overlapped a call.
  // Otherwise we are waiting for the post-call grace (or for the user to leave).
  if (!state.callDeferralArmed && state.appInBackground) {
    const since = state.backgroundSince;
    if (since == null || now - since < settleMs) {
      return { action: 'wait', reason: 'background-settling' };
    }
    return { action: 'install', reason: 'background-quiet' };
  }

  if (state.callDeferralArmed) return { action: 'wait', reason: 'awaiting-idle' };
  return { action: 'wait', reason: 'foreground-active' };
}

module.exports = {
  CALL_GRACE_MS,
  SYSTEM_IDLE_THRESHOLD_MS,
  BACKGROUND_SETTLE_MS,
  GAME_END_SETTLE_MS,
  GAMING_RECHECK_MS,
  DOWNLOAD_GAME_WATCH_MS,
  isUserCheck,
  decideUpdateDownload,
  decidePrelaunchGate,
  createDeferralState,
  applyDeferralEvent,
  decideUpdateInstall,
};
