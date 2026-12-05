// node src/components/admin/queueSla.selftest.mjs
// Kuyruk SLA'ları, client: same rules as backend/lib/queueSla.js, display helpers,
// copy in every live locale, and the four queue pages + Genel Bakış wired to the strip.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as c from "./queueSla.js";

const require = createRequire(import.meta.url);
const s = require("../../../backend/lib/queueSla.js");
const rd = (f) => readFileSync(new URL(f, import.meta.url), "utf8");

// 1. Parity with the server rules.
assert.deepEqual([...c.QUEUES], [...s.QUEUES]);
assert.deepEqual({ ...c.DEFAULT_TARGET_HOURS }, { ...s.DEFAULT_TARGET_HOURS });
assert.equal(c.MIN_HOURS, s.MIN_HOURS);
assert.equal(c.MAX_HOURS, s.MAX_HOURS);
assert.equal(c.DUE_SOON_SHARE, s.DUE_SOON_SHARE);
assert.deepEqual([...c.STATS_WINDOWS], [...s.STATS_WINDOWS]);
assert.deepEqual({ ...c.QUEUE_TAB }, { ...s.QUEUE_TAB });
const NOW = Date.parse("2026-12-05T12:00:00Z");
const H = c.HOUR_MS;
for (const v of [null, "", "x", 0, 1, 2.4, 24, "48", 999, true]) assert.equal(c.cleanHours(v), s.cleanHours(v), `cleanHours ${v}`);
for (const h of [0, 1, 10, 17.9, 18, 23.9, 24, 30, 100]) {
  for (const target of [24, 48, 1, 720]) {
    const at = new Date(NOW - h * H).toISOString();
    assert.deepEqual(c.slaState(at, target, NOW), s.slaState(at, target, NOW), `slaState ${h}h / ${target}h`);
  }
}
assert.deepEqual(c.slaState("nope", 24, NOW), s.slaState("nope", 24, NOW));
const rows = [{ createdAt: "2026-12-01T00:00:00Z" }, {}, { created_at: "2026-11-01T00:00:00Z" }, { createdAt: "2026-12-03T00:00:00Z" }];
assert.deepEqual(c.sortByAge(rows), s.sortByAge(rows));
const queues = { reports: { ready: true, overdue: 1, soon: 0 }, appeals: { ready: true, overdue: 0, soon: 2 }, flagged: { ready: false }, feedback: { ready: true, overdue: 0, soon: 0 } };
assert.deepEqual(c.overdueTodo(queues), s.overdueTodo(queues));

// 2. Form rule = server rule (targetsBody vs configPatch).
for (const v of ["24", "1", "720", "0", "721", "2.5", "", "abc", " 12 "]) {
  const client = c.targetsBody({ reports: v, appeals: "48", flagged: "24", feedback: "72" });
  const server = s.configPatch({ reports: v });
  assert.equal(client.bad.includes("reports"), server.errors.includes("reports"), `targets "${v}"`);
  if (!client.bad.includes("reports")) assert.equal(client.targets.reports, server.patch.slaReportsHours);
}
assert.deepEqual(c.targetsBody({ reports: "12", appeals: "48", flagged: "24", feedback: "72" }), {
  targets: { reports: 12, appeals: 48, flagged: 24, feedback: 72 },
  bad: [],
});

// 3. Display helpers.
const t = (k, v) => (v ? `${k}${JSON.stringify(v)}` : k);
assert.deepEqual(c.durationParts(30 * 1000), { key: "qsla.dur.m", n: 1 });
assert.deepEqual(c.durationParts(90 * 60 * 1000), { key: "qsla.dur.h", n: 2 });
assert.deepEqual(c.durationParts(47 * H), { key: "qsla.dur.h", n: 47 });
assert.deepEqual(c.durationParts(72 * H), { key: "qsla.dur.d", n: 3 });
assert.deepEqual(c.durationParts(-5), { key: "qsla.dur.m", n: 1 });
assert.equal(c.formatDuration(null, t), "—");
assert.equal(c.formatTarget(72, t), 'qsla.dur.d{"n":3}');
assert.equal(c.formatTarget(36, t), 'qsla.dur.h{"n":36}');
const over = c.ageBadge(new Date(NOW - 30 * H).toISOString(), 24, NOW);
assert.equal(over.state, "overdue");
assert.deepEqual(over.label, ["qsla.badge.overdue", { d: ["qsla.dur.h", { n: 6 }] }]);
assert.equal(c.sayBadge(over.label, (k, v) => (k === "qsla.dur.h" ? `${v.n} h` : `over ${v.d}`)), "over 6 h");
assert.equal(c.ageBadge(new Date(NOW - 2 * H).toISOString(), 24, NOW).label[0], "qsla.badge.age");
assert.equal(c.ageBadge(null, 24, NOW).label, null);
assert.deepEqual(c.targetsOf({ targets: { reports: 6 } }), { reports: 6, appeals: 48, flagged: 24, feedback: 72 });
assert.deepEqual(c.stripOf({ queues: { appeals: { ready: false } } }, "appeals"), { ready: false, open: 0, ok: 0, soon: 0, overdue: 0, targetHours: 48 });
assert.equal(c.stripOf({ queues: {} }, "reports"), null);
assert.equal(c.stripOf({ queues: { reports: { ready: true, open: 3, ok: 1, soon: 1, overdue: 1, targetHours: 12 } } }, "reports").targetHours, 12);
assert.equal(c.oldestOpenAt({ reports: [{ status: "resolved", createdAt: "2026-01-01T00:00:00Z" }, { status: "open", createdAt: "2026-12-02T00:00:00Z" }, { status: "open", createdAt: "2026-12-01T00:00:00Z" }] }), "2026-12-01T00:00:00Z");
assert.equal(c.oldestOpenAt({ reports: [{ status: "resolved", createdAt: "2026-01-01T00:00:00Z" }] }), null);

// 4. Copy: every qsla.* key the UI asks for exists in every live locale, same shape as English.
const locales = JSON.parse(rd("../../i18n/locales.json")).locales.filter((l) => l.status === "live").map((l) => l.id);
const constName = (id) => `QSLA_${id.toUpperCase().replace("-", "_")}`;
const flat = (o, p = "", out = {}) => {
  for (const [k, v] of Object.entries(o)) {
    if (v && typeof v === "object") flat(v, `${p}${k}.`, out);
    else out[`${p}${k}`] = v;
  }
  return out;
};
const cats = {};
for (const id of locales) cats[id] = flat((await import(`../../i18n/locales/qsla.${id}.js`))[constName(id)]);
const enKeys = Object.keys(cats.en).sort();
for (const id of locales) {
  assert.deepEqual(Object.keys(cats[id]).sort(), enKeys, `qsla.${id} has the English keys`);
  for (const k of enKeys) assert.ok(String(cats[id][k]).trim(), `qsla.${id} ${k} is not empty`);
}
const ui = ["QueueSla.jsx", "queueSla.js", "adminOverviewModel.js"].map(rd).join("\n");
const used = new Set([...ui.matchAll(/"qsla\.([\w.]+)"/g)].map((m) => m[1]));
for (const q of c.QUEUES) {
  used.add(`queue.${q}`);
  used.add(`todo.${q}.overdue`);
  used.add(`todo.${q}.soon`);
}
for (const st of ["ok", "soon", "overdue"]) used.add(`state.${st}`);
for (const k of used) assert.ok(k in cats.en, `qsla.${k} is in the catalog`);
for (const id of locales) {
  const root = rd(`../../i18n/locales/${id}.js`);
  assert.match(root, new RegExp(`${constName(id)} \\} from "\\./qsla\\.${id}\\.js"`), `${id}.js imports qsla`);
}

// 5. Wiring: four queue pages show the strip (+ age badges), Genel Bakış shows the card.
for (const [file, queue] of [
  ["AdminReports.jsx", "reports"],
  ["AdminAppeals.jsx", "appeals"],
  ["moderation/ContentFilters.jsx", "flagged"],
  ["feedback3/AdminFeedbackV3.jsx", "feedback"],
]) {
  const src = rd(file);
  assert.match(src, new RegExp(`<QueueSlaStrip data=\\{sla\\.data\\} queue="${queue}"`), `${file} shows the ${queue} strip`);
  assert.match(src, /<SlaAge /, `${file} shows the age badge`);
  assert.match(src, /useQueueSla\(\)/, `${file} reads the targets`);
}
for (const file of ["AdminReports.jsx", "AdminAppeals.jsx", "moderation/ContentFilters.jsx"]) assert.match(rd(file), /<SlaSortButton /, `${file} sorts by age`);
assert.match(rd("AdminOverview.jsx"), /<QueueSlaCard data=\{data\.queues\}/);
const card = rd("QueueSla.jsx");
assert.match(card, /adminFetch\("\/queues\/sla"/);
assert.match(card, /\/queues\/sla\/stats\?days=/);
assert.match(card, /"\/queues\/sla\/targets", \{\s*method: "PUT"/);
assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(card + ui), "no emoji");
assert.ok(!/from "@phosphor-icons\/react"/.test(card), "icons through components/ui/Icon.jsx");

// 6. Server: route mounted, section rule, owner-only write, audit code has a family.
const adminRouter = rd("../../../backend/routes/admin.js");
assert.match(adminRouter, /router\.use\(require\("\.\/adminQueues"\)\)/);
const route = rd("../../../backend/routes/adminQueues.js");
assert.match(route, /OWNER_ONLY/);
assert.match(route, /action: "queue_sla_targets"/);
const perms = require("../../../backend/lib/adminPermissions.js");
assert.equal(perms.sectionForPath("/queues/sla"), "overview");
assert.equal(perms.sectionForPath("/queues/sla/targets"), "overview");

console.log(`queueSla.selftest ok (${enKeys.length} keys x ${locales.length} locales)`);
