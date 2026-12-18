/**
 * Davet şeridi (growth, owner pick draft B, Dec 2026, docs/design/invite-moments/): when to
 * show the thin invite strip and how a dismiss is remembered. Pure; tested by
 * inviteStrip.selftest.mjs.
 *
 * Two moments:
 *  - "voice_alone": you are in a server voice channel (not a stage, nobody sharing) and nobody
 *    else is there for VOICE_ALONE_MS. The strip offers your personal invite link
 *    (descall.com/r/<you>, the one that pays the invite reward).
 *  - "new_server": you can invite people to a server that has fewer than
 *    NEW_SERVER_MAX_MEMBERS members. The strip offers a server invite link (sign up and land
 *    straight in the server).
 * A dismiss (X) hides that moment until the next local day; the new-server strip also hides
 * per server for good once the server reaches NEW_SERVER_MAX_MEMBERS.
 */

export const STRIP_MOMENTS = Object.freeze(["voice_alone", "new_server"]);
export const VOICE_ALONE_MS = 20_000;
export const NEW_SERVER_MAX_MEMBERS = 3;
/** Server invite created by the strip: 7 days, no use limit (the modal's default). */
export const STRIP_INVITE_MAX_AGE_S = 7 * 24 * 3600;

const KEY_PREFIX = "descall:inviteStrip:";

/** YYYY-MM-DD of the device's own day (a dismiss lasts until local midnight). */
export function localDay(ms = Date.now()) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function dismissKey(moment, scope = "") {
  return `${KEY_PREFIX}${moment}${scope ? `:${scope}` : ""}`;
}

export function isDismissed(storage, moment, { scope = "", now = Date.now() } = {}) {
  try {
    return storage?.getItem?.(dismissKey(moment, scope)) === localDay(now);
  } catch {
    return false;
  }
}

export function rememberDismiss(storage, moment, { scope = "", now = Date.now() } = {}) {
  try {
    storage?.setItem?.(dismissKey(moment, scope), localDay(now));
  } catch {
    /* private mode / quota: the strip comes back next time, harmless */
  }
}

/** Can this account create invites to the server (same rule as ServerInviteModal). */
export function canInviteTo(server) {
  const f = server?.myPermissions?.flags || {};
  return Boolean(server?.isOwner || f.CREATE_INSTANT_INVITE || f.ADMINISTRATOR);
}

/**
 * Voice moment. `aloneSince` = when the room became "just you" (null while others are there).
 * Returns { show, waitMs }: waitMs > 0 = check again after that long.
 */
export function voiceStripState({ inThis, othersCount, isStage, sharing, worldOpen, aloneSince, hasUsername, dismissed, now = Date.now() }) {
  if (!inThis || isStage || sharing || worldOpen || !hasUsername || dismissed) return { show: false, waitMs: 0 };
  if ((Number(othersCount) || 0) > 0 || aloneSince == null) return { show: false, waitMs: 0 };
  const left = VOICE_ALONE_MS - (now - aloneSince);
  return left > 0 ? { show: false, waitMs: left } : { show: true, waitMs: 0 };
}

/** New-server moment: an invitable server that still has fewer than 3 members. */
export function serverStripVisible({ server, dismissed }) {
  if (!server?.id || dismissed) return false;
  if (!canInviteTo(server)) return false;
  const members = Number(server.memberCount);
  if (!Number.isFinite(members) || members <= 0) return false; // unknown count: stay quiet
  return members < NEW_SERVER_MAX_MEMBERS;
}

/** A listed server invite the strip can reuse: not revoked, not expired, uses left. */
export function usableInvite(invites, now = Date.now()) {
  for (const inv of Array.isArray(invites) ? invites : []) {
    if (!inv?.url) continue;
    const exp = inv.expiresAt || inv.expires_at;
    if (exp && Date.parse(exp) <= now + 3600_000) continue; // expires within the hour
    const max = Number(inv.maxUses ?? inv.max_uses);
    const uses = Number(inv.uses) || 0;
    if (Number.isFinite(max) && max > 0 && uses >= max) continue;
    if (inv.temporary) continue;
    return inv;
  }
  return null;
}

/** "https://descall.com/r/deniz" -> "descall.com/r/deniz". */
export function displayLink(url) {
  return String(url || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
}
