// node src/lib/privacyTab.selftest.mjs
// Ayarlar › Gizlilik (Settings v4, draft B): the tab's pure helpers.
import assert from "node:assert/strict";
import {
  SECTIONS,
  activeSection,
  activityIconKind,
  activityTitle,
  activityVerbKey,
  appHue,
  blockedSummary,
  cachedGlance,
  formatDuration,
  glanceQuery,
  loadGlance,
  minutesSince,
  presenceFromRow,
  searchApps,
  _clearGlanceCache,
} from "./privacyTab.js";

const t = (key, vars = {}) => `${key}${Object.keys(vars).length ? JSON.stringify(vars) : ""}`;

// Durations through the catalog.
assert.equal(formatDuration(0, t), "s4g.dur.lessMin");
assert.equal(formatDuration(59, t), "s4g.dur.lessMin");
assert.equal(formatDuration(42 * 60, t), 's4g.dur.m{"m":42}');
assert.equal(formatDuration(2 * 3600, t), 's4g.dur.h{"h":2}');
assert.equal(formatDuration(8040, t), 's4g.dur.hm{"h":2,"m":14}', "2 sa 14 dk");
assert.equal(minutesSince(new Date(Date.now() - 42 * 60000 - 5000).toISOString()), 42);
assert.equal(minutesSince("nope"), 0);

// Activity block labels.
assert.equal(activityVerbKey({ appType: "game", appName: "Valheim" }), "s4g.verb.playing");
assert.equal(activityVerbKey({ appType: "music" }), "s4g.verb.listening");
assert.equal(activityVerbKey({ appType: "dev", displayName: "Coding in VS Code" }), "s4g.verb.using");
assert.equal(activityVerbKey({ appType: "media", displayName: "Watching with VLC" }), "s4g.verb.watching");
assert.equal(activityVerbKey({ appType: "manual", isManual: true }), "s4g.verb.status");
assert.equal(activityTitle({ appName: "VS Code", appType: "dev", displayName: "Coding in VS Code" }), "VS Code");
assert.equal(activityTitle({ appName: "manual", appType: "manual", isManual: true, displayName: "Ders çalışıyorum" }), "Ders çalışıyorum");
assert.equal(activityIconKind({ app_type: "browser" }), "browser");
assert.equal(activityIconKind({ appType: "dev" }), "dev");

// Chips: stable hue and a letter, never an emoji.
assert.equal(appHue("Figma"), appHue("figma"));
assert.ok(appHue("Figma") >= 0 && appHue("Figma") < 360);

// Picker search: Turkish-insensitive, prefix first, listed ones and duplicates skipped.
const apps = [{ name: "Spotify" }, { name: "Hotspot Shield" }, { name: "F-Spot" }, { name: "Figma" }, { name: "Spotify" }, "İnkscape"];
assert.deepEqual(searchApps(apps, "spot").map((a) => a.name), ["Spotify", "Hotspot Shield", "F-Spot"]);
assert.deepEqual(searchApps(apps, "SPOT", ["spotify"]).map((a) => a.name), ["Hotspot Shield", "F-Spot"]);
assert.deepEqual(searchApps(apps, "ink").map((a) => a.name), ["İnkscape"], "İ folds to i");
assert.equal(searchApps(apps, "", [], 2).length, 2);

// "Burak, Kerem ve Tolga".
assert.deepEqual(blockedSummary([{ displayName: "Burak" }, { username: "kerem" }, { display_name: "Tolga" }, { username: "x" }]), { shown: ["Burak", "kerem", "Tolga"], more: 1, total: 4 });
assert.deepEqual(blockedSummary([]), { shown: [], more: 0, total: 0 });

// Jump pills.
assert.deepEqual(SECTIONS, ["activity", "messages", "analytics", "data", "legal"]);
const tops = [{ id: "activity", top: -400 }, { id: "messages", top: 90 }, { id: "analytics", top: 500 }];
assert.equal(activeSection(tops, { offset: 120 }), "messages");
assert.equal(activeSection(tops, { offset: 60 }), "activity");
assert.equal(activeSection(tops, { offset: 60, atEnd: true }), "analytics");
assert.equal(activeSection([], {}), null);

// Hover card glance: query, one request per id, cached, shape cleaned.
assert.match(glanceQuery(new Date(2026, 10, 26, 21, 4)), /^day=[^&]+&week=[^&]+$/);
_clearGlanceCache();
let calls = 0;
const fetcher = async () => { calls += 1; return { presence: { app_name: "VS Code", app_type: "dev", display_name: "Coding in VS Code", started_at: "2026-11-26T20:00:00Z" }, usage: { todaySec: 8040, weekSec: 9000 }, extra: "dropped" }; };
const [a, b] = await Promise.all([loadGlance("u1", fetcher), loadGlance("u1", fetcher)]);
assert.equal(calls, 1, "one request in flight");
assert.deepEqual(a, b);
assert.equal(a.extra, undefined);
assert.deepEqual(cachedGlance("u1"), a);
await loadGlance("u1", fetcher);
assert.equal(calls, 1, "cached for a moment");
assert.equal(await loadGlance("u2", async () => { throw new Error("x"); }), null, "never rejects");
assert.deepEqual(presenceFromRow(a.presence, "u1"), { userId: "u1", appName: "VS Code", appType: "dev", displayName: "Coding in VS Code", startedAt: "2026-11-26T20:00:00Z", isManual: false });
assert.equal(presenceFromRow(null, "u1"), null);

// App tiles show the app's kind with an icon, never a letter logo (owner rule: no made-up glyphs).
{
  const { readFileSync } = await import("node:fs");
  const apps = readFileSync(new URL("../components/settings/v4/PrivacyTabApps.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(apps, /appInitial|charAt\(0\)/, "PrivacyTabApps never draws an initial letter");
  assert.match(apps, /TYPE_ICON/, "PrivacyTabApps maps the app type to an icon");
}
console.log("privacyTab selftest ok");
