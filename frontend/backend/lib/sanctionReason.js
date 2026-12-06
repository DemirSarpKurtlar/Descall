"use strict";

/**
 * Bans and timeouts always carry a reason (İşlem kaydı, Dec 2026).
 *
 * POST /admin/users/:id/ban, /users/:id/timeout and /users/bulk accept the reason as
 * { category } (a known moderation category) or { category: "other", otherText } (at
 * least 3 characters; `reason` is accepted as the older name of otherText). Anything
 * else answers 400 REASON_REQUIRED.
 *
 * One compatibility exception: the Apple Watch admin menu (3.7.20) sends no reason and
 * cannot be updated on every wrist at once. Its requests come through the iPhone bridge
 * (DescallWatchBridge.swift), which always adds `X-Descall-Client: watch`; for those the
 * reason defaults to category "other" with the text "Watch" and the audit entry gets
 * meta.reasonDefaulted = "watch", so the console shows where the reasonless sanction
 * came from. No other client gets a default.
 *
 * Report routes (/reports/:id/ban|timeout) take the reason from the report itself.
 */

const MIN_OTHER = 3;

function categoryIds() {
  try {
    return new Set((require("./moderation").MOD_CATEGORIES || []).map((c) => c.id));
  } catch {
    return new Set();
  }
}

function isWatchClient(req) {
  const v = String(req?.get?.("x-descall-client") || req?.headers?.["x-descall-client"] || "").trim().toLowerCase();
  return v === "watch";
}

/**
 * @param {object} req express request (body + headers)
 * @returns {{ ok: true, category: string, otherText: string|null, defaulted: string|null } | { ok: false, code: string }}
 */
function resolveSanctionReason(req, { ids = categoryIds() } = {}) {
  const body = req?.body && typeof req.body === "object" ? req.body : {};
  const category = typeof body.category === "string" ? body.category.trim() : "";
  const textRaw = typeof body.otherText === "string" && body.otherText.trim() ? body.otherText : typeof body.reason === "string" ? body.reason : "";
  const text = textRaw.replace(/\s+/g, " ").trim().slice(0, 300);
  if (category && category !== "other" && ids.has(category)) return { ok: true, category, otherText: text || null, defaulted: null };
  if (text.length >= MIN_OTHER) return { ok: true, category: "other", otherText: text, defaulted: null };
  if (isWatchClient(req)) return { ok: true, category: "other", otherText: "Watch", defaulted: "watch" };
  return { ok: false, code: "REASON_REQUIRED" };
}

module.exports = { resolveSanctionReason, isWatchClient, MIN_OTHER };
