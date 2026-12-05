// node src/components/admin/voiceQuality/voiceQuality.selftest.mjs
// Ses kalitesi (Yönetici Paneli, section "voiceQuality"): model helpers, the
// telemetry fields the call hooks add, panel + menu + permission wiring, copy
// in every live language (every reason the glossary can show), no emoji.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  RANGES,
  PLATFORMS,
  KINDS,
  LINK_FAIL_KEYS,
  DROP_KEYS,
  reasonKey,
  reasonName,
  reasonText,
  errorsQueryFor,
  errorsRangeFor,
  COMPARE_METRICS,
  changeTone,
  compareRows,
  kpiTone,
  tickLabel,
  chartRows,
} from "./voiceQualityModel.js";
import { voiceQualityFields } from "../../../lib/voiceQualityTelemetry.js";
import { ADMIN_NAV_GROUPS } from "../adminNav.js";

const require = createRequire(import.meta.url);
const rd = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const ui = rd("./VoiceQualityTab.jsx");
const modelSrc = rd("./voiceQualityModel.js");
const panel = rd("../AdminPanel.jsx");
const errorsTab = rd("../ErrorIssuesTab.jsx");
const css = rd("../../../styles/admin-voice-quality.css");
const route = rd("../../../../backend/routes/adminVoiceQuality.js");
const adminRoutes = rd("../../../../backend/routes/admin.js");
const linkReport = rd("../../../lib/linkFailureReport.js");
const callDiag = rd("../../../../backend/lib/callDiag.js");

// ---- model helpers ----
assert.deepEqual([...RANGES], [1, 7, 30]);
assert.deepEqual([...KINDS], ["dm", "group", "server"]);
for (const p of ["web", "electron", "tauri", "ios", "android"]) assert.ok(PLATFORMS.includes(p), p);

assert.equal(reasonKey("link", "no-relay"), "no_relay");
assert.equal(reasonKey("link", "made-up"), "other");
assert.equal(reasonKey("drop", "other_device"), "other_device");
assert.equal(reasonKey("drop", ""), "other");

const t = (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k);
assert.equal(reasonName(t, "link", "ice-failed"), "voiceQuality.lfName_ice_failed");
assert.equal(reasonText(t, "link", "ice-failed"), "voiceQuality.lf_ice_failed");
assert.equal(reasonName(t, "drop", "moderator"), "voiceQuality.drName_moderator");
assert.equal(reasonName(t, "drop", "weird_new"), "weird_new", "an unknown drop token shows as itself");
assert.equal(reasonText(t, "drop", "weird_new"), "voiceQuality.dr_other");

// Every reason the client can send has a plain-words entry (and nothing the model lists is unknown to the client).
for (const m of linkReport.matchAll(/"([a-z]+(?:-[a-z]+)+|ice-failed)"/g)) {
  if (/^(answer-timeout|no-remote-cands|no-local-cands|no-turn|no-relay|remote-no-relay|connect-timeout|ice-failed)$/.test(m[1])) {
    assert.ok(LINK_FAIL_KEYS.includes(m[1]), `link reason ${m[1]} listed`);
  }
}

assert.equal(errorsQueryFor("no-relay"), "peer link failed (no-relay)");
assert.equal(errorsQueryFor("other"), "peer link failed");
assert.equal(errorsQueryFor("<script>"), "peer link failed");
assert.match(callDiag, /peer link failed \(/, "Hata Kayıtları rows carry the token the query searches for");
assert.equal(errorsRangeFor(1), "24h");
assert.equal(errorsRangeFor(7), "7d");
assert.equal(errorsRangeFor(30), "30d");

const drops = COMPARE_METRICS.find((m) => m.id === "dropsPerHour");
const link = COMPARE_METRICS.find((m) => m.id === "linkSuccess");
const sessions = COMPARE_METRICS.find((m) => m.id === "sessions");
assert.equal(changeTone(drops, 0.5), "worse");
assert.equal(changeTone(drops, -0.5), "better");
assert.equal(changeTone(link, 2), "better");
assert.equal(changeTone(link, 0), "same");
assert.equal(changeTone(sessions, 10), "neutral");
assert.equal(changeTone(link, null), "neutral");
const rows = compareRows({ current: { linkSuccess: 95 }, previous: { linkSuccess: 97 }, delta: { linkSuccess: -2 } });
assert.equal(rows.length, COMPARE_METRICS.length);
assert.equal(rows.find((r) => r.id === "linkSuccess").tone, "worse");
assert.equal(rows.find((r) => r.id === "mos").now, null);

assert.equal(kpiTone("linkSuccess", 80), "warn");
assert.equal(kpiTone("linkSuccess", 99), null);
assert.equal(kpiTone("mos", 3.2), "warn");
assert.equal(kpiTone("mos", null), null);

assert.equal(tickLabel("day", "2026-12-05"), "5.12");
assert.match(tickLabel("hour", "2026-12-05T14:00:00Z"), /^\d{2}$/);
const ch = chartRows({ points: [{ label: "a", sessions: 3, linkFailed: 1, drops: 2 }] });
assert.deepEqual(ch.sessions, [{ label: "a", values: [3] }]);
assert.deepEqual(ch.problems, [{ label: "a", values: [1, 2] }]);
assert.deepEqual(chartRows(null), { sessions: [], problems: [] });

// ---- telemetry fields (useServerVoice / useGroupCall) ----
const snap = { kind: "server", ageMs: 2000, nsEngine: "gtcrn", nsUnderruns: 3.4, rttMs: 81.6, outFractionLost: 0.004, localCandidateType: "srflx", remoteCandidateType: "host" };
assert.deepEqual(voiceQualityFields(snap, { kind: "server", sessionS: 60 }), {
  nsEngine: "gtcrn", nsUnderruns: 3, rttMs: 82, lossPm: 4, pair: "srflx/host",
});
assert.deepEqual(voiceQualityFields(snap, { kind: "group", sessionS: 60 }), {}, "a snapshot of another kind is ignored");
assert.deepEqual(voiceQualityFields({ ...snap, ageMs: 60_000 }, { kind: "server" }), {}, "stale snapshot");
assert.deepEqual(voiceQualityFields({ ...snap, ageMs: 9000 }, { kind: "server", sessionS: 2 }), {}, "snapshot of the previous session");
assert.equal(voiceQualityFields({ ...snap, candidateType: "relay" }, { kind: "server" }).pair, "relay/host", "relay wins");
assert.deepEqual(voiceQualityFields(null, { kind: "server" }), {});
assert.equal(voiceQualityFields({ kind: "group", rttMs: 10 }, { kind: "group" }).lossPm, 0);

// ---- wiring ----
assert.match(panel, /id: "voiceQuality", label: "voiceQuality\.nav"/, "AdminPanel TABS entry");
assert.match(panel, /<VoiceQualityTab/, "AdminPanel renders the tab");
assert.match(panel, /can\("errors"\)/, "the Hata Kayıtları link only for admins who can open it");
assert.match(errorsTab, /initialQuery/, "ErrorIssuesTab takes the filter");
const system = ADMIN_NAV_GROUPS.map(([, tabs]) => tabs).find((tabs) => tabs.includes("voiceQuality"));
assert.ok(system, "voiceQuality is in a menu group");
assert.equal(system[system.indexOf("voiceQuality") - 1], "errors", "right after Hata Kayıtları");
const perms = require("../../../../backend/lib/adminPermissions.js");
assert.ok(perms.GRANTABLE_SECTIONS.includes("voiceQuality"));
assert.equal(perms.sectionForPath("/voice-quality"), "voiceQuality");
assert.match(adminRoutes, /adminVoiceQuality/, "route mounted in routes/admin.js");
assert.match(route, /\/voice-quality/);
assert.match(route, /ready: false/, "answers ready:false before the migration");

// UI rules: Phosphor icons through ui/Icon, GrowthCharts reused, no fixed copy.
assert.match(ui, /from "\.\.\/\.\.\/ui\/Icon(\.jsx)?"/);
assert.match(ui, /GrowthCharts/);
assert.match(css, /backdrop-filter|--gd-glass-fill|rgba\(/, "glass surface");

// ---- copy in every live locale ----
const LOCALES = ["en", "tr", "de", "es", "fr", "pt-BR", "ru"];
const catalogs = {};
for (const loc of LOCALES) {
  const mod = await import(`../../../i18n/locales/voiceQuality.${loc}.js`);
  const name = `VOICE_QUALITY_${loc.toUpperCase().replace("-", "_")}`;
  assert.ok(mod[name], `${loc} export ${name}`);
  catalogs[loc] = mod[name];
  const cat = rd(`../../../i18n/locales/${loc}.js`);
  assert.match(cat, new RegExp(`voiceQuality"?: ${name}`), `${loc} catalog registers voiceQuality`);
  const api = loc === "en" ? null : rd(`../../../i18n/locales/api.${loc}.js`);
  if (api) assert.match(api, /"Could not load voice quality\.":/, `${loc} API error phrase`);
}
const enKeys = Object.keys(catalogs.en).sort();
const needed = new Set();
for (const src of [ui, modelSrc, panel]) for (const m of src.matchAll(/voiceQuality\.([A-Za-z0-9_]+)\b/g)) needed.add(m[1]);
for (const n of RANGES) needed.add(`range${n}`);
for (const p of PLATFORMS) needed.add(`platform_${p}`);
for (const k of KINDS) needed.add(`kind_${k}`);
for (const k of LINK_FAIL_KEYS) { needed.add(`lfName_${reasonKey("link", k)}`); needed.add(`lf_${reasonKey("link", k)}`); }
for (const k of DROP_KEYS) { needed.add(`drName_${k}`); needed.add(`dr_${k}`); }
for (const id of ["LinkSuccess", "Drops", "Relay", "Ns", "Mos"]) { needed.add(`kpi${id}`); needed.add(`explain${id}`); }
for (const k of needed) {
  if (/_$/.test(k) || /^(kpi|explain|range|lfName|lf|drName|dr|platform|kind)$/.test(k)) continue; // template prefixes
  assert.ok(enKeys.includes(k), `en has voiceQuality.${k}`);
}
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;
for (const loc of LOCALES) {
  assert.deepEqual(Object.keys(catalogs[loc]).sort(), enKeys, `${loc} has the same keys as en`);
  for (const [k, v] of Object.entries(catalogs[loc])) {
    assert.equal(typeof v, "string", `${loc}.${k}`);
    assert.ok(v.trim(), `${loc}.${k} not empty`);
    assert.ok(!EMOJI.test(v), `${loc}.${k} has no emoji`);
    const want = (catalogs.en[k].match(/\{[a-z]+\}/gi) || []).sort().join();
    assert.equal((v.match(/\{[a-z]+\}/gi) || []).sort().join(), want, `${loc}.${k} placeholders`);
  }
}
for (const [name, src] of [["VoiceQualityTab.jsx", ui], ["voiceQualityModel.js", modelSrc], ["admin-voice-quality.css", css]]) {
  assert.ok(!EMOJI.test(src), `${name} has no emoji`);
}

console.log("voiceQuality.selftest: ok");
