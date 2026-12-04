"use strict";

// Settings v4 "Profil": pure rules for links, visibility, the status timer, the rel="me"
// check and the weekly views summary.  node frontend/backend/lib/profileExtras.selftest.cjs

const assert = require("node:assert/strict");
const x = require("./profileExtras");
const v = require("./profileLinkVerify");
const views = require("./profileViews");

// Visibility
assert.deepEqual(x.normalizeVisibility(null), x.DEFAULT_VISIBILITY);
assert.deepEqual(x.normalizeVisibility({ bio: "friends", links: "nobody", sharedServers: false }), { ...x.DEFAULT_VISIBILITY, bio: "friends", sharedServers: false });
assert.equal(x.parseVisibilityInput({ bio: "friends" }).ok, true);
assert.equal(x.parseVisibilityInput({ bio: "nobody" }).error, "visibility_invalid");
assert.equal(x.parseVisibilityInput({ email: "everyone" }).error, "visibility_invalid");
assert.equal(x.parseVisibilityInput({ sharedServers: "yes" }).error, "visibility_invalid");
assert.equal(x.parseVisibilityInput([]).error, "visibility_invalid");

// Links
assert.deepEqual(x.parseLink("github.com/descall"), { ok: true, url: "https://github.com/descall", kind: "github" });
assert.equal(x.parseLink("https://www.youtube.com/@descall").kind, "youtube");
assert.equal(x.parseLink("https://twitter.com/descall").kind, "x");
assert.equal(x.parseLink("https://descall.com").kind, "website");
assert.equal(x.parseLink("http://descall.com").error, "link_https_only");
assert.equal(x.parseLink("javascript:alert(1)").error, "link_https_only");
assert.equal(x.parseLink("ftp://x.com").error, "link_https_only");
assert.equal(x.parseLink("https://user:pw@x.com").error, "link_invalid");
assert.equal(x.parseLink("https://x.com:8443/a").error, "link_invalid");
assert.equal(x.parseLink("https://127.0.0.1/").error, "link_invalid");
assert.equal(x.parseLink("https://localhost/").error, "link_invalid");
assert.equal(x.parseLink("https://router.local/").error, "link_invalid");
assert.equal(x.parseLink("https://intranet/").error, "link_invalid");
assert.equal(x.parseLink("https://a.com/ b").error, "link_invalid");
assert.equal(x.parseLink("https://a.com/‮").error, "link_invalid");
assert.equal(x.parseLink("").error, "link_empty");
assert.equal(x.parseLink(`https://a.com/${"x".repeat(300)}`).error, "link_too_long");
assert.equal(x.parseLink("https://a.com/x#frag").url, "https://a.com/x");
assert.equal(x.displayUrl("https://www.github.com/descall/"), "github.com/descall");
assert.equal(x.displayUrl("https://youtube.com/@descall?si=1"), "youtube.com/@descall");

let r = x.parseLinksInput(["a.com", "b.com", "c.com", "d.com", "e.com", "f.com"]);
assert.equal(r.error, "links_too_many");
r = x.parseLinksInput("a.com");
assert.equal(r.error, "links_invalid");
r = x.parseLinksInput(["https://a.com", "a.com", { url: "github.com/x" }], [{ url: "https://a.com/", verifiedAt: "2026-11-01T00:00:00.000Z" }]);
assert.equal(r.ok, true);
assert.deepEqual(r.value.map((l) => l.url), ["https://a.com/", "https://github.com/x"], "deduplicated");
assert.equal(r.value[0].verifiedAt, "2026-11-01T00:00:00.000Z", "verification kept for an unchanged URL");
assert.equal(r.value[1].verifiedAt, undefined);
assert.deepEqual(x.normalizeStoredLinks([{ url: "http://bad" }, { url: "https://ok.com", verifiedAt: "nope" }, 5]), [{ url: "https://ok.com/" }]);
assert.deepEqual(x.publicLinks([{ url: "https://github.com/d", verifiedAt: "2026-11-01T00:00:00Z" }]), [{ url: "https://github.com/d", kind: "github", label: "github.com/d", verified: true }]);

// Status timer
const now = Date.parse("2026-11-30T12:00:00Z");
assert.deepEqual(x.parseStatusExpiry(null, now), { ok: true, value: null });
assert.equal(x.parseStatusExpiry("2026-11-30T16:00:00Z", now).value, "2026-11-30T16:00:00.000Z");
assert.equal(x.parseStatusExpiry("2026-11-30T11:00:00Z", now).error, "expiry_past");
assert.equal(x.parseStatusExpiry("2027-02-01T00:00:00Z", now).error, "expiry_too_far");
assert.equal(x.parseStatusExpiry("soon", now).error, "expiry_invalid");
assert.equal(x.statusExpired("2026-11-30T11:59:00Z", now), true);
assert.equal(x.statusExpired(null, now), false);

// Visibility per viewer
const vis = { ...x.DEFAULT_VISIBILITY, bio: "friends", links: "friends", country: "friends", joined: "friends" };
assert.deepEqual(x.hiddenFields(vis, "friend"), []);
assert.deepEqual(x.hiddenFields(vis, "self"), []);
assert.deepEqual(x.hiddenFields(vis, "other"), ["bio", "links", "country", "joined"]);
assert.deepEqual(x.hiddenFields(null, "other", { known: false }), ["bio", "status", "links", "joined"]);
const pub = { id: "u", bio: "hi", customStatus: "away", custom_status: "away", created_at: "2025-01-01", createdAt: "2025-01-01", equippedCountry: { code: "TR" } };
let out = x.applyVisibility(pub, { visibility: vis, links: [{ url: "https://a.com/" }], relation: "other", now });
assert.equal(out.bio, null);
assert.equal(out.customStatus, "away", "status left on Herkes");
assert.equal(out.created_at, null);
assert.equal(out.createdAt, null);
assert.equal(out.equippedCountry, null);
assert.deepEqual(out.profileLinks, []);
assert.deepEqual(out.profileHidden, ["bio", "links", "country", "joined"]);
assert.equal(pub.bio, "hi", "input is not changed");
out = x.applyVisibility(pub, { visibility: vis, links: [{ url: "https://a.com/" }], relation: "friend", now });
assert.equal(out.bio, "hi");
assert.equal(out.profileLinks.length, 1);
out = x.applyVisibility(pub, { visibility: null, expiresAt: "2026-11-30T11:00:00Z", relation: "self", now });
assert.equal(out.customStatus, null, "an expired status is gone for everyone before the sweep");
assert.equal(out.custom_status, null);
assert.equal(x.sharedServersVisible({ sharedServers: false }), false);
assert.equal(x.sharedServersVisible(null), true);

// rel="me"
const base = "https://example.com/about";
assert.equal(v.profileUrl("Admin"), "https://descall.com/r/admin");
assert.equal(v.hasRelMe('<a href="https://descall.com/r/Admin" rel="me noopener">x</a>', base, "admin"), true);
assert.equal(v.hasRelMe("<link rel='me' href='https://www.descall.com/r/admin/'>", base, "admin"), true);
assert.equal(v.hasRelMe('<a rel="nofollow me" href=https://descall.com/r/admin>x</a>', base, "admin"), true);
assert.equal(v.hasRelMe('<a href="https://descall.com/r/admin">no rel</a>', base, "admin"), false);
assert.equal(v.hasRelMe('<a rel="me" href="https://descall.com/r/someoneelse">x</a>', base, "admin"), false);
assert.equal(v.hasRelMe('<a rel="me" href="https://evil.com/r/admin">x</a>', base, "admin"), false);
assert.equal(v.hasRelMe('<a rel="mention" href="https://descall.com/r/admin">x</a>', base, "admin"), false);
assert.equal(v.pointsToProfile("/r/admin", "https://descall.com/x", "admin"), true, "relative href on descall.com itself");

// Weekly views summary
const today = "2026-11-30";
const rows = [
  { day: today, from_friend: true },
  { day: today, from_friend: false },
  { day: "2026-11-28", from_friend: true },
  { day: "2026-11-24", from_friend: false },
  { day: "2026-11-23", from_friend: false }, // previous week
  { day: "2026-11-17", from_friend: false }, // previous week
  { day: "2026-11-10", from_friend: false }, // older: ignored
];
const s = views.summarize(rows, now);
assert.equal(s.days.length, 7);
assert.equal(s.days[0].day, "2026-11-24");
assert.equal(s.days[6].day, today);
assert.equal(s.days[6].count, 2);
assert.equal(s.total, 4);
assert.equal(s.fromFriends, 2);
assert.equal(s.previous, 2);
assert.equal(s.change, 100);
assert.equal(views.summarize([], now).change, null, "no trend without a previous week");
assert.equal(views.viewerKey("u1").length, 32);
assert.notEqual(views.viewerKey("u1"), "u1");
assert.equal(views.viewerKey("u1"), views.viewerKey("u1"));

console.log("profileExtras.selftest ok");
