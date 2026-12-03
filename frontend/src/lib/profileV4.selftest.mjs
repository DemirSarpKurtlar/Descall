// Settings v4 "Profil": pure rules (links, visibility, completeness, status timer, chart).
//   node src/lib/profileV4.selftest.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as p from "./profileV4.js";
import { hoverCardModel, mergeHoverProfile } from "./hoverProfile.js";

// Links: same answers as the server (backend/lib/profileExtras.js).
const require = createRequire(import.meta.url);
const server = require("../../backend/lib/profileExtras.js");
for (const raw of ["github.com/descall", "https://www.youtube.com/@d", "http://x.com", "https://127.0.0.1", "https://a.com:81", "javascript:x", "", "https://a.com/ b", "https://router.local", "t.me/descall", "https://x.com/a#b"]) {
  const c = p.parseLinkInput(raw);
  const s = server.parseLink(raw);
  assert.equal(c.ok, s.ok, `same verdict for ${raw}`);
  if (c.ok) {
    assert.equal(c.url, s.url, raw);
    assert.equal(c.kind, s.kind, raw);
    assert.equal(p.displayLink(c.url), server.displayUrl(s.url), raw);
  } else {
    assert.equal(c.error, s.error, raw);
  }
}
assert.equal(p.linkKind("https://twitter.com/a"), "x");
assert.equal(p.linkKind("https://descall.com"), "website");
assert.equal(p.displayLink("https://www.github.com/descall/"), "github.com/descall");

let r = p.upsertLink([], "github.com/a");
assert.equal(r.ok, true);
assert.deepEqual(r.links, [{ url: "https://github.com/a", kind: "github", label: "github.com/a", verified: false }]);
assert.equal(p.upsertLink(r.links, "https://github.com/a").error, "link_duplicate");
let five = [];
for (const h of ["a.com", "b.com", "c.com", "d.com", "e.com"]) five = p.upsertLink(five, h).links;
assert.equal(five.length, 5);
assert.equal(p.upsertLink(five, "f.com").error, "links_too_many");
const edited = p.upsertLink(five, "z.com", 1);
assert.equal(edited.ok, true, "editing does not count as a sixth");
assert.equal(edited.links[1].url, "https://z.com/");
const kept = p.upsertLink([{ url: "https://a.com/", verified: true }], "a.com", 0);
assert.equal(kept.links[0].verified, true, "unchanged URL keeps its mark");
assert.deepEqual(p.moveLink([1, 2, 3], 2, -1), [1, 3, 2]);
assert.deepEqual(p.moveLink([1, 2, 3], 0, -1), [1, 2, 3]);
assert.equal(p.sameLinks([{ url: "a" }], [{ url: "a" }]), true);
assert.equal(p.sameLinks([{ url: "a" }, { url: "b" }], [{ url: "b" }, { url: "a" }]), false);

// Visibility
assert.deepEqual(p.normalizeVisibility({ bio: "friends", links: "x" }), { ...p.DEFAULT_VISIBILITY, bio: "friends" });
assert.deepEqual(p.visibilitySummary({}), { mode: "everyone", friends: 0, total: 5, sharedServers: true });
assert.equal(p.visibilitySummary({ bio: "friends", links: "friends" }).mode, "mixed");
assert.equal(p.visibilitySummary({ bio: "friends", links: "friends" }).friends, 2);
assert.equal(p.visibilitySummary({ bio: "friends", status: "friends", links: "friends", country: "friends", joined: "friends" }).mode, "friends");
assert.equal(p.sameVisibility({}, p.DEFAULT_VISIBILITY), true);
assert.equal(p.sameVisibility({ sharedServers: false }, {}), false);

// Completeness
let c = p.completeness({});
assert.equal(c.percent, 0);
assert.deepEqual(c.missing, p.COMPLETION_STEPS);
c = p.completeness({ avatarUrl: "a", bannerUrl: "b", displayName: "Demir", username: "demir2", bio: "x", customStatus: "y", links: [] });
assert.equal(c.percent, 83);
assert.deepEqual(c.missing, ["links"]);
assert.equal(p.completeness({ displayName: "admin", username: "admin" }).done.name, false, "the username is not a display name");
assert.equal(p.completeness({ displayName: "admin", username: "admin", nameSet: true }).done.name, true);
assert.equal(p.completeness({ avatarUrl: "a", bannerUrl: "b", displayName: "D", username: "x", bio: "x", customStatus: "y", links: [{ url: "u" }] }).percent, 100);

// Status timer
const now = Date.parse("2026-11-30T12:00:00Z");
assert.deepEqual(p.expiryFor("never", { now }), { ok: true, value: null });
assert.equal(p.expiryFor("30m", { now }).value, "2026-11-30T12:30:00.000Z");
assert.equal(p.expiryFor("1h", { now }).value, "2026-11-30T13:00:00.000Z");
assert.equal(p.expiryFor("4h", { now }).value, "2026-11-30T16:00:00.000Z");
assert.equal(p.expiryFor("keep", { now, saved: "2026-12-01T00:00:00.000Z" }).value, "2026-12-01T00:00:00.000Z");
const today = Date.parse(p.expiryFor("today", { now }).value);
assert.ok(today > now && today - now <= 24 * 3600 * 1000, "today ends within a day");
assert.equal(new Date(today).getHours(), 23);
assert.equal(p.expiryFor("custom", { now, custom: p.toLocalInputValue(now + 3 * 3600 * 1000) }).ok, true);
assert.equal(p.expiryFor("custom", { now, custom: p.toLocalInputValue(now - 3600 * 1000) }).error, "expiry_past");
assert.equal(p.expiryFor("custom", { now, custom: p.toLocalInputValue(now + 40 * 24 * 3600 * 1000) }).error, "expiry_too_far");
assert.equal(p.expiryFor("custom", { now, custom: "" }).error, "expiry_invalid");
assert.deepEqual(p.remainingParts("2026-11-30T15:40:00Z", now), { d: 0, h: 3, m: 40, past: false });
assert.deepEqual(p.remainingParts("2026-12-02T13:00:00Z", now), { d: 2, h: 1, m: 0, past: false });
assert.equal(p.remainingParts("2026-11-30T11:00:00Z", now).past, true);
assert.equal(p.remainingParts(null, now), null);
assert.match(p.toLocalInputValue(now), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

// Chart
assert.deepEqual(p.sparkHeights([{ count: 0 }, { count: 5 }, { count: 10 }]), [8, 50, 100]);
assert.deepEqual(p.sparkHeights([{ count: 0 }, { count: 0 }]), [8, 8]);
assert.deepEqual(p.sparkHeights([{ count: 1 }, { count: 100 }]), [14, 100], "a small day still shows");

// Hover card: a field the owner keeps for friends never comes back from the message author.
const author = { id: "u1", username: "a", bio: "old", createdAt: "2025-01-01T00:00:00Z", customStatus: "x" };
const full = { id: "u1", bio: null, createdAt: null, customStatus: null, profileHidden: ["bio", "joined", "status", "links"], profileLinks: [] };
const model = hoverCardModel(mergeHoverProfile(author, full));
assert.equal(model.bio, "");
assert.equal(model.createdAt, null);
assert.equal(model.customStatus, "");
assert.deepEqual(model.links, []);
const open = hoverCardModel({ id: "u1", profileLinks: [{ url: "https://a.com/", kind: "website", label: "a.com", verified: true }] });
assert.equal(open.links.length, 1);

console.log("profileV4.selftest ok");
