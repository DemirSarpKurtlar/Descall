"use strict";

/**
 * One path for "this message earns 1 DesCoin" (DM, group, server channel,
 * notification quick reply). Rules: lib/descoinMessageGuard.js (repeat, 15 s
 * pace, at least 2 letters or digits) and the message_activity caps in
 * lib/descoin.js (30 per clock hour, 60 per UTC day, 400 total per day).
 *
 * When a cap stops a credit, the user is told once per window
 * (`descoin:cap` { kind: "message", scope, limit, resetAt }); before, the
 * coins just stopped and it looked like a hidden slowdown.
 */

const descoin = require("./descoin");
const { messageEarnVerdict } = require("./descoinMessageGuard");

const noticeSent = new Map(); // userId -> "scope:resetAt"

/** True the first time this user hits this scope in this window. */
function takeCapNotice(userId, scope, resetAt) {
  const key = `${scope}:${resetAt || ""}`;
  if (noticeSent.get(userId) === key) return false;
  noticeSent.set(userId, key);
  if (noticeSent.size > 50_000) noticeSent.delete(noticeSent.keys().next().value);
  return true;
}

/**
 * @param {object} o
 * @param {string} o.userId
 * @param {string} o.text   stored message text
 * @param {object} o.meta   ledger meta (context, ids)
 * @param {(event: string, payload: object) => void} o.emit  sends to the author
 * @param {(msg: string) => void} [o.warn]
 */
function rewardMessage({ userId, text, meta = {}, emit, warn = (m) => console.warn(m) }) {
  const verdict = messageEarnVerdict(userId, text);
  if (!verdict.ok) return Promise.resolve({ credited: 0, skipped: verdict.reason });
  return descoin
    .creditCapped(userId, 1, "message_activity", meta)
    .then((result) => {
      if (result.credited > 0) {
        emit("descoin:balance", { balance: result.balance, delta: result.credited, reason: "message_activity" });
      } else if (result.capped && result.capped !== "frozen" && takeCapNotice(userId, result.capped, result.resetAt)) {
        emit("descoin:cap", {
          kind: "message",
          scope: result.capped,
          limit: result.limit ?? null,
          resetAt: result.resetAt || null,
        });
      }
      return result;
    })
    .catch((err) => {
      warn(`[DesCoin] message credit failed (${meta.context || "?"}): ${err?.message || err}`);
      return { credited: 0, error: true };
    });
}

module.exports = { rewardMessage, _takeCapNotice: takeCapNotice, _resetNotices: () => noticeSent.clear() };
