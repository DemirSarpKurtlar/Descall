"use strict";

// node backend/lib/stories/model.selftest.cjs
// Pure story rules: kinds and bodies, visibility, ordering, settings, reply cards, the server
// copy in 7 languages, and that the migration's lists match the code.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const m = require("./model");
const { COPY } = require("../../i18n/stories");
const { isSafePath } = require("../privateMedia");

let n = 0;
function ok(name, fn) {
  fn();
  n += 1;
  console.log(`ok ${n} - ${name}`);
}

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

ok("kinds and limits", () => {
  assert.deepEqual([...m.KINDS], ["photo", "video", "text", "streak", "badge", "now"]);
  assert.equal(m.TTL_MS, 24 * 3600000);
  assert.equal(m.LIMITS.maxActive, 20);
  assert.equal(m.LIMITS.maxPerDay, 40);
  assert.equal(m.LIMITS.videoMs, 60000);
  assert.equal(m.LIMITS.replyMax, 1000);
});

ok("text body: cleaned, bg / font keys, empty refused", () => {
  const r = m.normalizeBody("text", { text: "  merhaba​ dunya  ", bg: 2, font: "mono" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.body, { text: "merhaba dunya", bg: "mint", font: "mono", align: "center" });
  assert.equal(m.normalizeBody("text", { text: "a", bg: "night" }).body.bg, "night");
  assert.equal(m.normalizeBody("text", { text: "a", bg: 99, font: "comic" }).body.bg, "aurora");
  assert.equal(m.normalizeBody("text", { text: "a", font: "comic" }).body.font, "bold");
  assert.deepEqual(m.normalizeBody("text", { text: "   " }), { ok: false, code: "bad_text" });
  const long = "x".repeat(400);
  assert.equal(m.textLength(m.normalizeBody("text", { text: long }).body.text), m.LIMITS.textMax);
});

ok("text body: moved text keeps a clamped pos, old clients / the centre send none", () => {
  const r = m.normalizeBody("text", { text: "Moda", pos: { x: 0.3, y: 0.81234567, scale: 1.5, rotation: -12.34 } });
  assert.deepEqual(r.body, { text: "Moda", bg: "aurora", font: "bold", align: "center", pos: { x: 0.3, y: 0.8123, scale: 1.5, rotation: -12.3 } });
  // Out of range is clamped, garbage falls back per field.
  assert.deepEqual(m.normalizeBody("text", { text: "a", pos: { x: 4, y: -2, scale: 9, rotation: 999 } }).body.pos, { x: 1, y: 0, scale: 3, rotation: 180 });
  assert.deepEqual(m.normalizeBody("text", { text: "a", pos: { x: "abc", y: 0.2, scale: null } }).body.pos, { x: 0.5, y: 0.2, scale: 1, rotation: 0 });
  // No pos (older clients), the centre, or a pos that is not an object: the old body, no pos key.
  for (const pos of [undefined, null, { x: 0.5, y: 0.5, scale: 1, rotation: 0 }, {}, [0.2, 0.3], "0.2,0.3", 5]) {
    const b = m.normalizeBody("text", { text: "a", pos }).body;
    assert.deepEqual(b, { text: "a", bg: "aurora", font: "bold", align: "center" }, JSON.stringify(pos));
  }
  // pos never leaks into other kinds.
  assert.deepEqual(m.normalizeBody("photo", { pos: { x: 0.2 } }).body, {});
  assert.equal(m.normalizeTextPos({ x: 0.1 }).x, 0.1);
});

ok("photo / video caption: clamped, colour key or hex, no text = no caption", () => {
  const r = m.normalizeBody("photo", { caption: { text: "Moda", x: 2, y: -1, scale: 9, rotation: 400, style: "accent", color: "#FFFFFF" } });
  assert.deepEqual(r.body.caption, { text: "Moda", x: 1, y: 0, scale: 3, rotation: 180, style: "accent", color: "white" });
  assert.equal(m.normalizeBody("video", { caption: { text: "a", color: "pink", style: "odd" } }).body.caption.style, "label");
  assert.equal(m.normalizeBody("video", { caption: { text: "a", color: "pink" } }).body.caption.color, "pink");
  assert.equal(m.normalizeBody("video", { caption: { text: "a", color: "#123456" } }).body.caption.color, "white");
  assert.deepEqual(m.normalizeBody("photo", { caption: { text: "" } }).body, {});
  assert.deepEqual(m.normalizeBody("photo", null).body, {});
});

ok("streak / badge / now requests", () => {
  assert.deepEqual(m.normalizeBody("streak", { peerId: A.toUpperCase() }).body, { peerId: A });
  assert.equal(m.normalizeBody("streak", { peerId: "x" }).code, "bad_peer");
  assert.deepEqual(m.normalizeBody("badge", { badgeId: "seri100" }).body, { badgeId: "seri100" });
  assert.equal(m.normalizeBody("badge", { badgeId: "../x" }).code, "bad_badge");
  assert.equal(m.normalizeBody("now", { type: "video" }).code, "bad_now");
  assert.equal(m.normalizeBody("now", { type: "music" }).ok, true);
  assert.equal(m.normalizeBody("poll", {}).code, "bad_kind");
});

ok("now card comes from the person's own activity", () => {
  const presence = { app_type: "music", app_name: "Spotify", display_name: "Song - Artist", started_at: "2026-12-15T10:00:00Z" };
  assert.deepEqual(m.nowBodyFrom(presence, { type: "music" }), { type: "music", title: "Song - Artist", subtitle: "Spotify", startedAt: "2026-12-15T10:00:00.000Z" });
  assert.equal(m.nowBodyFrom(presence, { type: "game" }), null, "type must match what is live");
  assert.equal(m.nowBodyFrom({ ...presence, is_manual: true }, { type: "music" }), null, "manual status is not an activity");
  assert.equal(m.nowBodyFrom({ app_type: "browser", app_name: "x" }, { type: "music" }), null);
  assert.equal(m.nowBodyFrom(null, { type: "music" }), null);
  assert.equal(m.nowBodyFrom({ app_type: "game", app_name: "Chess" }, { type: "game", subtitle: "Ranked" }).subtitle, "Ranked");
});

ok("active = not deleted and not expired", () => {
  const now = Date.parse("2026-12-15T12:00:00Z");
  assert.equal(m.isActive({ expires_at: "2026-12-15T12:00:01Z" }, now), true);
  assert.equal(m.isActive({ expires_at: "2026-12-15T12:00:00Z" }, now), false);
  assert.equal(m.isActive({ expires_at: "2026-12-16T00:00:00Z", deleted_at: "2026-12-15T11:00:00Z" }, now), false);
  assert.equal(m.expiresAtFor(now), "2026-12-16T12:00:00.000Z");
});

ok("visibility: owner, friends only, blocks, hide_from, banned", () => {
  assert.equal(m.canSee({ viewerId: A, ownerId: A }), true);
  assert.equal(m.canSee({ viewerId: A, ownerId: B }), false, "not a friend");
  assert.equal(m.canSee({ viewerId: A, ownerId: B, isFriend: true }), true);
  assert.equal(m.canSee({ viewerId: A, ownerId: B, isFriend: true, blocked: true }), false);
  assert.equal(m.canSee({ viewerId: A, ownerId: B, isFriend: true, hidden: true }), false);
  assert.equal(m.canSee({ viewerId: A, ownerId: B, isFriend: true, banned: true }), false);
  assert.equal(m.hiddenFrom({ hide_from: [A.toUpperCase()] }, A), true);
  assert.equal(m.hiddenFrom({ hide_from: [] }, A), false);
  assert.equal(m.hiddenFrom(null, A), false);
});

ok("strip order: unseen latest first, then seen, muted last", () => {
  const p = (id, latestAt, allSeen, muted = false) => ({ user: { id }, latestAt, allSeen, muted });
  const out = m.orderPeople([
    p("seen-new", "2026-12-15T11:00:00Z", true),
    p("muted", "2026-12-15T11:59:00Z", false, true),
    p("unseen-old", "2026-12-15T08:00:00Z", false),
    p("unseen-new", "2026-12-15T10:00:00Z", false),
    p("seen-old", "2026-12-15T07:00:00Z", true),
  ]);
  assert.deepEqual(out.map((x) => x.user.id), ["unseen-new", "unseen-old", "seen-new", "seen-old", "muted"]);
  const rows = m.sortStories([
    { id: "b", created_at: "2026-12-15T10:00:00Z" },
    { id: "a", created_at: "2026-12-15T09:00:00Z" },
  ]);
  assert.deepEqual(rows.map((r) => r.id), ["a", "b"]);
});

ok("story JSON and person entry", () => {
  const row = { id: "s1", user_id: A, kind: "photo", body: { caption: { text: "x" } }, media_path: "stories/a/s1.webp", thumb_path: "stories/a/s1-t.webp", media_type: "image/webp", width: 1080, height: 1920, created_at: "2026-12-15T10:00:00Z", expires_at: "2026-12-16T10:00:00Z" };
  const j = m.storyJson(row, { urls: (p) => `u:${p}`, view: { reaction: "fire" } });
  assert.equal(j.mediaUrl, "u:stories/a/s1.webp");
  assert.equal(j.thumbUrl, "u:stories/a/s1-t.webp");
  assert.equal(j.seen, true);
  assert.equal(j.reaction, "fire");
  assert.equal("viewCount" in j, false, "viewCount only for the owner");
  const own = m.storyJson(row, { own: true, viewCount: 4 });
  assert.equal(own.viewCount, 4);
  assert.equal(own.seen, true);
  const unseen = m.storyJson({ ...row, media_path: null, thumb_path: null }, {});
  assert.equal(unseen.seen, false);
  assert.equal(unseen.mediaUrl, null);
  const person = m.personEntry({ id: A }, [j, unseen]);
  assert.equal(person.allSeen, false);
  assert.equal(person.latestAt, "2026-12-15T10:00:00.000Z");
  assert.deepEqual(m.publicUser({ id: A, username: "x", display_name: "X", avatar_url: null, email: "no" }), { id: A, username: "x", displayName: "X", avatarUrl: null });
});

ok("reply card meta carries the story, never the media", () => {
  const meta = m.replyMeta({ id: "s1", user_id: A, kind: "text", body: { text: "Moda'da gun batimi" }, media_path: "stories/a/s1.webp" }, { reaction: "heart" });
  assert.deepEqual(meta, { story: { id: "s1", ownerId: A, kind: "text", label: "Moda'da gun batimi", reaction: "heart" } });
  assert.equal(m.labelFor({ kind: "streak", body: { count: 30 } }), "30");
  assert.equal(m.labelFor({ kind: "badge", body: { name: "Seri 100", badgeId: "seri100" } }), "Seri 100");
  assert.equal(m.labelFor({ kind: "now", body: { title: "Song" } }), "Song");
  assert.equal(m.labelFor({ kind: "photo", body: {} }), null);
  assert.equal(m.labelFor({ kind: "text", body: { text: "y".repeat(200) } }).length, m.LIMITS.labelMax);
});

ok("settings: defaults, patch, hide_from rules", () => {
  assert.deepEqual(m.settingsView(null), { hideFrom: [], replies: "friends", notifyReplies: true, notifyNew: false });
  assert.deepEqual(m.settingsView({ hide_from: [B], replies: "off", notify_replies: false, notify_new: true }), { hideFrom: [B], replies: "off", notifyReplies: false, notifyNew: true });
  const r = m.cleanSettings({ hideFrom: [B, B.toUpperCase(), A, C], replies: "off" }, { selfId: A });
  assert.deepEqual(r, { ok: true, patch: { hide_from: [B, C], replies: "off" } });
  assert.equal(m.cleanSettings({ hideFrom: ["x"] }).code, "bad_settings");
  assert.equal(m.cleanSettings({ replies: "everyone" }).code, "bad_settings");
  assert.equal(m.cleanSettings({ notifyNew: "yes" }).code, "bad_settings");
  assert.equal(m.cleanSettings({}).code, "bad_settings");
  const many = Array.from({ length: 201 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  assert.equal(m.cleanSettings({ hideFrom: many }).code, "too_many_hidden");
});

ok("reactions and replies", () => {
  assert.equal(m.isReaction("heart"), true);
  assert.equal(m.isReaction("love"), false);
  assert.equal(m.cleanReply("  selam  "), "selam");
  assert.equal(m.cleanReply("   "), null);
  assert.equal(m.textLength(m.cleanReply("z".repeat(1200))), 1000);
});

ok("signed URL expiry is stable for 10 minutes", () => {
  const t = Date.parse("2026-12-15T12:00:10Z");
  assert.equal(m.urlExpiry(t) % 600, 0);
  assert.ok(m.urlExpiry(t) >= t / 1000 + m.SIGNED_URL_TTL_S);
  assert.equal(m.urlExpiry(t), m.urlExpiry(t + 30000));
});

ok("limiter", () => {
  const l = m.createLimiter({ windowMs: 1000, max: 2 });
  assert.equal(l.hit("k", 0), false);
  assert.equal(l.hit("k", 10), false);
  assert.equal(l.hit("k", 20), true);
  assert.equal(l.hit("k", 1500), false, "window slides");
});

ok("server copy: same keys and placeholders in 7 languages, no emoji", () => {
  const langs = ["tr", "en", "de", "es", "fr", "pt-BR", "ru"];
  const emoji = /\p{Extended_Pictographic}/u;
  for (const [key, row] of Object.entries(COPY)) {
    assert.deepEqual(Object.keys(row).sort(), [...langs].sort(), key);
    const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort().join(",");
    for (const l of langs) {
      assert.ok(row[l] && row[l].trim(), `${key}.${l}`);
      assert.equal(vars(row[l]), vars(row.en), `${key}.${l} placeholders`);
      assert.ok(!emoji.test(row[l]), `${key}.${l} has no emoji`);
    }
  }
});

ok("migration lists and paths match the code", () => {
  const sql = fs.readFileSync(path.join(__dirname, "../../../../supabase/migrations/20261215a_stories.sql"), "utf8");
  const kinds = sql.match(/kind\s+text NOT NULL CHECK \(kind IN \(([^)]*)\)\)/)[1];
  assert.deepEqual(kinds.split(",").map((s) => s.trim().replace(/'/g, "")), [...m.KINDS]);
  const reactions = sql.match(/reaction IN \(([^)]*)\)/)[1];
  assert.deepEqual(reactions.split(",").map((s) => s.trim().replace(/'/g, "")), [...m.REACTIONS]);
  assert.ok(sql.includes("'story'"), "media_scans purpose widened");
  assert.equal(isSafePath(`stories/${A}/${B}.webp`), true);
  assert.equal(isSafePath(`stories/${A}/${B}-t.webp`), true);
  assert.equal(isSafePath(`stories/${A}/../x.webp`), false);
});

console.log(`\n${n} passed`);
