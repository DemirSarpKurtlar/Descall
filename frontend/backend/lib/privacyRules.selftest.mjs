// node backend/lib/privacyRules.selftest.mjs
// Ayarlar › Gizlilik: the one rule set the server applies and the preview shows.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  activityKind,
  activityShareable,
  appKey,
  audienceOf,
  broadcastPlan,
  historyRowVisible,
  isExcluded,
  kindShared,
  liveActivityVisible,
  normalizeHiddenApps,
  normalizeSettings,
  periodStarts,
  previewFor,
  privacyValue,
  relationAllowed,
  seenVisible,
  typingVisible,
  usageTotals,
  usageVisible,
  MAX_HIDDEN_APPS,
} from "./privacyRules.mjs";

// Audience values: the legacy "only-me" and "hidden" both mean nobody; unknown = friends.
assert.equal(audienceOf("friends"), "friends");
assert.equal(audienceOf("servers"), "servers");
assert.equal(audienceOf("hidden"), "nobody");
assert.equal(audienceOf("only-me"), "nobody");
assert.equal(audienceOf(undefined), "friends");
assert.equal(audienceOf("everyone"), "friends", "unknown never widens");
assert.equal(privacyValue("nobody"), "hidden");
assert.equal(privacyValue("servers"), "servers");
assert.equal(privacyValue("x"), "friends");

// Relations per audience.
for (const [aud, friend, server, other] of [["friends", true, false, false], ["servers", true, true, false], ["nobody", false, false, false]]) {
  assert.equal(relationAllowed(aud, "friend"), friend, `${aud} friend`);
  assert.equal(relationAllowed(aud, "server"), server, `${aud} server`);
  assert.equal(relationAllowed(aud, "other"), other, `${aud} other`);
  assert.equal(relationAllowed(aud, "self"), true, `${aud} self`);
}

// Kinds: both row shapes; the Descall time rows have their own switch.
assert.equal(activityKind({ app_name: "Counter-Strike 2", app_type: "game" }), "game");
assert.equal(activityKind({ appName: "Chrome", appType: "browser" }), "browser");
assert.equal(activityKind({ app_name: "Descall", app_type: "app" }), "descall");
assert.equal(activityKind({ appName: "Spotify", appType: "music" }), "app");
assert.equal(activityKind({ appName: "manual", appType: "manual", isManual: true }), "manual");
const defaults = normalizeSettings(null);
assert.deepEqual(defaults, { privacy: "friends", show_game_activity: true, show_app_activity: true, show_browser: false, show_descall_time: true, hidden_apps: [] });
assert.equal(kindShared("browser", defaults), false, "browser off by default");
assert.equal(kindShared("descall", { show_app_activity: false }), true, "app switch does not hide the Descall time");
assert.equal(kindShared("descall", { show_descall_time: false }), false);
assert.equal(kindShared("manual", { show_app_activity: false, show_game_activity: false }), true);

// Never-share list: normalized, deduped by key, capped; Descall itself cannot be listed.
assert.deepEqual(normalizeHiddenApps(["  Figma ", "figma", "FIGMA", "Notion", "", 3, null, "Descall"]), ["Figma", "Notion"]);
assert.equal(normalizeHiddenApps(Array.from({ length: 80 }, (_, i) => `App ${i}`)).length, MAX_HIDDEN_APPS);
assert.equal(normalizeHiddenApps(["x".repeat(300)])[0].length, 100);
assert.equal(appKey("ＦＩＧＭＡ"), "figma", "full-width folds");
assert.equal(isExcluded({ appName: "Figma", appType: "creative" }, ["figma"]), true);
assert.equal(isExcluded({ app_name: "Figma Agent" }, ["Figma"]), false, "exact identity, not a substring");
assert.equal(isExcluded({ appName: "manual", appType: "manual", isManual: true, displayName: "Figma" }, ["manual", "Figma"]), false, "a manual status is never matched");
assert.equal(activityShareable({ appName: "Figma", appType: "creative" }, { hidden_apps: ["Figma"] }), false);

// Live activity per viewer.
const game = { app_name: "Valheim", app_type: "game" };
const base = { relation: "friend", settings: {}, activity: game };
assert.equal(liveActivityVisible(base), true);
assert.equal(liveActivityVisible({ ...base, relation: "server" }), false, "friends audience: server members do not see it");
assert.equal(liveActivityVisible({ ...base, relation: "server", settings: { privacy: "servers" } }), true);
assert.equal(liveActivityVisible({ ...base, relation: "other", settings: { privacy: "servers" } }), false);
assert.equal(liveActivityVisible({ ...base, settings: { privacy: "hidden" } }), false);
assert.equal(liveActivityVisible({ ...base, invisible: true }), false, "invisible hides it");
assert.equal(liveActivityVisible({ ...base, relation: "self", invisible: true, settings: { privacy: "hidden" } }), true, "self sees own");
assert.equal(liveActivityVisible({ ...base, settings: { show_game_activity: false } }), false);
assert.equal(liveActivityVisible({ ...base, settings: { hidden_apps: ["valheim"] } }), false);
assert.equal(liveActivityVisible({ ...base, activity: null }), false);

// History rows and usage.
assert.equal(historyRowVisible({ relation: "friend", settings: {}, row: { app_name: "Descall", app_type: "app" } }), true);
assert.equal(historyRowVisible({ relation: "friend", settings: { show_descall_time: false }, row: { app_name: "Descall" } }), false);
assert.equal(historyRowVisible({ relation: "friend", settings: { show_app_activity: false }, row: { app_name: "Descall" } }), true);
assert.equal(usageVisible({ relation: "friend", settings: {} }), true);
assert.equal(usageVisible({ relation: "server", settings: {} }), false);
assert.equal(usageVisible({ relation: "server", settings: { privacy: "servers" } }), true);
assert.equal(usageVisible({ relation: "friend", settings: { show_descall_time: false } }), false);

// Broadcast plan after a change.
assert.equal(broadcastPlan({ settings: {}, activity: game }), "update");
assert.equal(broadcastPlan({ settings: { show_game_activity: false }, activity: game }), "clear");
assert.equal(broadcastPlan({ settings: { privacy: "only-me" }, activity: game }), "clear");
assert.equal(broadcastPlan({ settings: {}, activity: game, invisible: true }), "clear");
assert.equal(broadcastPlan({ settings: {}, activity: null }), "clear");

// Görüldü and yazıyor.
assert.equal(seenVisible({ relation: "friend" }), true);
assert.equal(seenVisible({ relation: "friend", readReceipts: false }), false);
assert.equal(seenVisible({ relation: "server" }), false, "server channels have no read receipts");
assert.equal(typingVisible({ relation: "server" }), true);
assert.equal(typingVisible({ relation: "other" }), false);
assert.equal(typingVisible({ relation: "friend", typingIndicator: false }), false);

// Usage totals: only Descall rows, by local day / week start.
const now = new Date(2026, 10, 26, 21, 4); // Thursday
const { dayStartMs, weekStartMs } = periodStarts(now);
assert.equal(new Date(dayStartMs).getDate(), 26);
assert.equal(new Date(weekStartMs).getDay(), 1, "week starts on Monday");
const at = (d, h) => new Date(2026, 10, d, h).toISOString();
const rows = [
  { app_name: "Descall", started_at: at(26, 9), duration_sec: 3600 },
  { app_name: "Descall", started_at: at(26, 14), duration_sec: 4440 },
  { app_name: "Descall", started_at: at(24, 10), duration_sec: 7200 },
  { app_name: "Descall", started_at: at(20, 10), duration_sec: 9999 },
  { app_name: "Valheim", app_type: "game", started_at: at(26, 10), duration_sec: 5000 },
];
assert.deepEqual(usageTotals(rows, { dayStartMs, weekStartMs }), { todaySec: 8040, weekSec: 15240 });

// Preview: friend / server member / others, every switch.
const scanner = true;
const act = { appName: "Visual Studio Code", appType: "dev", displayName: "Coding in Visual Studio Code" };
let p = previewFor({ viewer: "friend", settings: {}, activity: act, usage: { todaySec: 60, weekSec: 60 }, scanner });
assert.equal(p.activityState, "shown");
assert.equal(p.activity, act);
assert.deepEqual(p.usage, { todaySec: 60, weekSec: 60 });
assert.equal(p.seen, true);
assert.equal(p.typing, true);
assert.deepEqual(p.items.map((i) => [i.key, i.visible]), [["game", true], ["app", true], ["browser", false], ["usage", true], ["seen", true], ["typing", true]]);
p = previewFor({ viewer: "server", settings: {}, activity: act, scanner });
assert.equal(p.activityState, "hidden");
assert.equal(p.activity, null);
assert.equal(p.seen, false);
assert.equal(p.typing, true);
p = previewFor({ viewer: "server", settings: { privacy: "servers" }, activity: act, scanner });
assert.equal(p.activityState, "shown");
p = previewFor({ viewer: "other", settings: { privacy: "servers" }, activity: act, scanner });
assert.equal(p.activityState, "hidden");
assert.equal(p.typing, false);
assert.equal(p.canMessage, false);
assert.ok(p.items.every((i) => !i.visible), "others see none of it");
assert.equal(previewFor({ viewer: "friend", activity: act, invisible: true }).activityState, "invisible");
assert.equal(previewFor({ viewer: "friend", activity: act, settings: { hidden_apps: ["Visual Studio Code"] } }).activityState, "excluded");
assert.equal(previewFor({ viewer: "friend", activity: act, settings: { show_app_activity: false } }).activityState, "off");
assert.equal(previewFor({ viewer: "friend", activity: null }).activityState, "none");
p = previewFor({ viewer: "friend", readReceipts: false, typingIndicator: false });
assert.equal(p.seen, false);
assert.equal(p.typing, false);
assert.deepEqual(p.items.map((i) => i.key), ["usage", "seen", "typing"], "no game / app / browser rows without the scanner");

// The server really uses this module (one rule set, no drift).
const rd = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
for (const f of ["../routes/activity.js", "../routes/activityPresenceBatch.js", "../socket/activityHandlers.js", "../routes/premiumGaming.js", "./privacySettings.js"]) {
  assert.match(rd(f), /privacyRules\.mjs/, `${f} imports privacyRules.mjs`);
}
console.log("privacyRules selftest ok");
