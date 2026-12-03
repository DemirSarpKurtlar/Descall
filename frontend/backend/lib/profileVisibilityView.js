"use strict";

/**
 * Settings v4 "Profil": who is reading a profile, for the routes that return ONE other user's
 * profile (GET /auth/users/:id, /friends/mutual/:username, the /profile slash card).
 *
 *   viewerContext(viewerId, ownerId, { previewPublic })  → { relation, entry, preview }
 *   applyForViewer(user, view)                           → the payload with hidden fields removed
 *   countView(ownerId, viewerId, view)                   → one profile view (fire-and-forget)
 *
 * relation: "self" | "friend" | "other". `previewPublic` (your own id with ?as=public) reads
 * your profile as a stranger would ("Profili önizle") and is never counted as a view.
 */

const extras = require("./profileExtras");
const privacy = require("./profilePrivacy");
const views = require("./profileViews");

async function isFriend(a, b) {
  try {
    return Boolean(await require("./dmMessages").isAcceptedFriend(String(a), String(b)));
  } catch {
    return false;
  }
}

async function viewerContext(viewerId, ownerId, { previewPublic = false } = {}) {
  const self = String(viewerId) === String(ownerId);
  const [entry, friend] = await Promise.all([
    privacy.get(ownerId).catch(() => null),
    self ? Promise.resolve(false) : isFriend(viewerId, ownerId),
  ]);
  const relation = self ? (previewPublic ? "other" : "self") : friend ? "friend" : "other";
  return { relation, entry, preview: self && previewPublic };
}

function applyForViewer(user, view) {
  const entry = view?.entry;
  const out = extras.applyVisibility(user, {
    visibility: entry?.visibility,
    links: entry?.links || [],
    expiresAt: entry?.expiresAt || null,
    relation: view?.relation || "other",
    known: Boolean(entry?.known),
  });
  if (view?.preview) out.profilePreview = true;
  return out;
}

function countView(ownerId, viewerId, view) {
  if (!ownerId || !viewerId || view?.preview || String(ownerId) === String(viewerId)) return;
  views.record(ownerId, viewerId, { fromFriend: view?.relation === "friend" }).catch(() => {});
}

/** Mutual servers for this viewer: [] when the owner switched "Ortak sunucular" off. */
function sharedServersAllowed(view) {
  if (!view || view.relation === "self") return true;
  return extras.sharedServersVisible(view.entry?.visibility);
}

module.exports = { viewerContext, applyForViewer, countView, sharedServersAllowed };
