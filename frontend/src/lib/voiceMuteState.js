/**
 * Server voice mute / deafen as the buttons must show it (Dec 2026, owner report:
 * "a moderator muted / deafened me, the buttons flip on screen but nothing changes").
 *
 * Two independent layers:
 *   self   = what the user chose (mic button, deafen button, push to talk)
 *   server = locks the server decides (moderator mute / deafen, AFK channel, no SPEAK).
 *            The server folds a moderator deafen into serverMuted too.
 * The buttons show the EFFECTIVE state (either layer). A locked button never flips:
 * a click explains the lock instead, and the self choice is kept so a lifted lock
 * returns to what the user had before the moderator stepped in.
 *
 * Pure: no React, no DOM. Used by useServerVoice (state + toggles), lib/userVoicePanel
 * (bottom-left panel, tray, shortcuts) and ServerVoicePanel (room dock).
 */

/** Why the microphone is locked, or null: "deafen" | "afk" | "moderator" | "permission". */
export function micLockReason({ serverMuted = false, serverDeafened = false, modMuted = false, afkChannel = false, canSpeak = true } = {}) {
  if (!serverMuted && !serverDeafened) return null;
  if (serverDeafened) return "deafen";
  if (afkChannel) return "afk";
  if (modMuted) return "moderator";
  if (canSpeak === false) return "permission";
  return "moderator";
}

/** Why the headphones are locked, or null (only a moderator deafen locks them). */
export function deafenLockReason({ serverDeafened = false } = {}) {
  return serverDeafened ? "moderator" : null;
}

export function effectiveMicMuted({ selfMuted = false, selfDeafened = false, serverMuted = false, serverDeafened = false } = {}) {
  return Boolean(selfMuted || selfDeafened || serverMuted || serverDeafened);
}

export function effectiveDeafened({ selfDeafened = false, serverDeafened = false } = {}) {
  return Boolean(selfDeafened || serverDeafened);
}

/** Which lock wins for a button: "server" when the server holds it, else null. */
export function lockedBy(kind, state = {}) {
  const reason = kind === "deafen" ? deafenLockReason(state) : micLockReason(state);
  return reason ? "server" : null;
}

const MIC_NOTICE = {
  deafen: "svoice.unmuteServerDeafened",
  afk: "svoice.unmuteAfk",
  moderator: "svoice.unmuteServerMuted",
  permission: "svoice.unmuteNoSpeak",
};

const MIC_TIP = {
  deafen: "svoice.lockedDeafenTip",
  afk: "svoice.unmuteAfk",
  moderator: "svoice.lockedMicTip",
  permission: "svoice.unmuteNoSpeak",
};

/** Toast key for a click on a locked button (null = not locked, the toggle runs). */
export function lockedNoticeKey(kind, state = {}) {
  if (kind === "deafen") return deafenLockReason(state) ? "svoice.undeafenServerDeafened" : null;
  const reason = micLockReason(state);
  return reason ? MIC_NOTICE[reason] : null;
}

/** Tooltip key for a locked button (null = not locked: the plain Mute / Deafen label). */
export function lockedTipKey(kind, state = {}) {
  if (kind === "deafen") return deafenLockReason(state) ? "svoice.lockedDeafenTip" : null;
  const reason = micLockReason(state);
  return reason ? MIC_TIP[reason] : null;
}

/** Everything a mic / deafen button needs, from both layers. */
export function voiceMuteState(input = {}) {
  const state = {
    selfMuted: Boolean(input.selfMuted),
    selfDeafened: Boolean(input.selfDeafened),
    serverMuted: Boolean(input.serverMuted),
    serverDeafened: Boolean(input.serverDeafened),
    modMuted: Boolean(input.modMuted),
    afkChannel: Boolean(input.afkChannel),
    canSpeak: input.canSpeak === undefined ? true : Boolean(input.canSpeak),
  };
  const micLockedBy = micLockReason(state);
  const deafenLockedBy = deafenLockReason(state);
  return {
    micMuted: effectiveMicMuted(state),
    deafened: effectiveDeafened(state),
    selfMuted: state.selfMuted,
    selfDeafened: state.selfDeafened,
    micLocked: Boolean(micLockedBy),
    deafenLocked: Boolean(deafenLockedBy),
    micLockedBy,
    deafenLockedBy,
    micTipKey: lockedTipKey("mic", state),
    deafenTipKey: lockedTipKey("deafen", state),
  };
}

/**
 * The mic lock was lifted: should the track come back on? Only when the user had it
 * on before the lock, is not self-deafened, may publish here and no lock is left.
 */
export function micOnAfterLift({ preLockMuted = true, selfDeafened = false, canPublish = true, stillLocked = false } = {}) {
  return !preLockMuted && !selfDeafened && Boolean(canPublish) && !stillLocked;
}

/**
 * Remote side of a mesh call: audio from a member the server locked is not played,
 * whatever their client sends (a patched client cannot talk through a server mute).
 */
export function remoteVoiceSilenced(member) {
  return Boolean(member && (member.serverMuted || member.serverDeafened));
}
