"use strict";
// node backend/lib/queueSla.selftest.cjs
// Kuyruk SLA'ları: targets, states, counts strip, timings (median / p90), to-do rows.

const assert = require("node:assert/strict");
const sla = require("./queueSla");
const { pickConfig, DEFAULT_SYSTEM_CONFIG } = require("./systemSettings");

const H = sla.HOUR_MS;
const NOW = Date.parse("2026-12-05T12:00:00Z");
const ago = (h) => new Date(NOW - h * H).toISOString();

// Defaults and config keys.
assert.deepEqual(sla.QUEUES, ["reports", "appeals", "flagged", "feedback"]);
assert.deepEqual({ ...sla.DEFAULT_TARGET_HOURS }, { reports: 24, appeals: 48, flagged: 24, feedback: 72 });
assert.deepEqual(sla.targetsFromConfig({}), { reports: 24, appeals: 48, flagged: 24, feedback: 72 });
assert.deepEqual(sla.targetsFromConfig(null), sla.targetsFromConfig({}));
assert.deepEqual(sla.targetsFromConfig({ slaReportsHours: 6, slaAppealsHours: "12", slaFlaggedHours: "x", slaFeedbackHours: 9999 }), {
  reports: 6,
  appeals: 12,
  flagged: 24,
  feedback: 720,
});
for (const q of sla.QUEUES) assert.equal(DEFAULT_SYSTEM_CONFIG[sla.CONFIG_KEYS[q]], sla.DEFAULT_TARGET_HOURS[q], `system default ${q}`);

// cleanHours (reading config) clamps; strictHours (owner input) refuses.
assert.equal(sla.cleanHours(0), 1);
assert.equal(sla.cleanHours(1000), 720);
assert.equal(sla.cleanHours(2.6), 3);
for (const bad of [null, undefined, "", true, "abc", NaN]) assert.equal(sla.cleanHours(bad), null);
assert.equal(sla.strictHours(24), 24);
assert.equal(sla.strictHours("48"), 48);
for (const bad of [0, 721, 2.5, "2.5", "-3", "", null, "12h", true, {}]) assert.equal(sla.strictHours(bad), null, `strict ${JSON.stringify(bad)}`);

// configPatch: only named queues, out of range = error (never clamped).
assert.deepEqual(sla.configPatch({ reports: 12, feedback: "96", unknown: 5 }), { patch: { slaReportsHours: 12, slaFeedbackHours: 96 }, errors: [] });
assert.deepEqual(sla.configPatch({ reports: 0, appeals: 800, flagged: 6 }), { patch: { slaFlaggedHours: 6 }, errors: ["reports", "appeals"] });
assert.deepEqual(sla.configPatch(null), { patch: {}, errors: [] });

// pickSlaConfig / systemSettings.pickConfig keep the SLA keys.
assert.deepEqual(sla.pickSlaConfig({ slaReportsHours: 10, slaAppealsHours: "bad", other: 1 }), { slaReportsHours: 10 });
assert.equal(pickConfig({ slaFeedbackHours: 100 }).slaFeedbackHours, 100);
assert.equal(pickConfig({ slaFeedbackHours: "nope" }).slaFeedbackHours, undefined);

// slaState: ok until 75 %, soon, overdue at the target.
assert.equal(sla.slaState(ago(1), 24, NOW).state, "ok");
assert.equal(sla.slaState(ago(17.99), 24, NOW).state, "ok");
assert.equal(sla.slaState(ago(18), 24, NOW).state, "soon");
assert.equal(sla.slaState(ago(24), 24, NOW).state, "overdue");
const st = sla.slaState(ago(30), 24, NOW);
assert.equal(st.remainingMs, -6 * H);
assert.equal(st.dueAt, ago(6));
assert.equal(sla.slaState("bad", 24, NOW).state, "unknown");
assert.equal(sla.slaState(new Date(NOW + H).toISOString(), 24, NOW).ageMs, 0, "a future time never has a negative age");

// cutoffs line up with slaState.
const c = sla.cutoffs(24, NOW);
assert.equal(c.soonBefore, ago(18));
assert.equal(c.overdueBefore, ago(24));

// Counts strip: consistent even when the counts disagree (rows moved between queries).
assert.deepEqual(sla.stripFromCounts({ open: 10, pastSoon: 4, pastDue: 1 }), { open: 10, ok: 6, soon: 3, overdue: 1 });
assert.deepEqual(sla.stripFromCounts({ open: 2, pastSoon: 1, pastDue: 5 }), { open: 2, ok: 0, soon: 0, overdue: 2 });
assert.deepEqual(sla.stripFromCounts({ open: 3, pastSoon: null, pastDue: 2 }), { open: 3, ok: 1, soon: 0, overdue: 2 });
assert.deepEqual(sla.stripFromCounts({}), { open: 0, ok: 0, soon: 0, overdue: 0 });

// Sort by age: oldest first, unknown times last, input untouched.
const items = [{ id: "a", createdAt: ago(1) }, { id: "b" }, { id: "c", created_at: ago(9) }, { id: "d", createdAt: ago(3) }];
assert.deepEqual(sla.sortByAge(items).map((x) => x.id), ["c", "d", "a", "b"]);
assert.equal(items[0].id, "a");

// Percentiles (nearest rank) and duration stats.
assert.equal(sla.percentile([], 50), null);
assert.equal(sla.percentile([5], 90), 5);
const ten = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
assert.equal(sla.percentile(ten, 50), 5);
assert.equal(sla.percentile(ten, 90), 9);
assert.deepEqual(sla.durationStats([10, -1, NaN, 30, 20]), { n: 3, medianMs: 20, p90Ms: 30 });
assert.deepEqual(sla.durationStats([]), { n: 0, medianMs: null, p90Ms: null });

// Reports: first of assigned / a case note after the report / resolved.
const rep = sla.reportSamples(
  [
    { target_id: "t1", status: "open", created_at: ago(10), assigned_at: ago(8) },
    { target_id: "t2", status: "resolved", created_at: ago(10), resolved_at: ago(2) },
    { target_id: "t3", status: "open", created_at: ago(10), assigned_at: ago(20) }, // assigned for an older report
  ],
  [
    { target_id: "t2", created_at: ago(9) },
    { target_id: "t3", created_at: ago(30) }, // before this report: ignored
  ]
);
assert.equal(rep[0].firstAt, NOW - 8 * H);
assert.equal(rep[0].resolvedAt, null);
assert.equal(rep[1].firstAt, NOW - 9 * H, "a note on the case counts as the first response");
assert.equal(rep[1].resolvedAt, NOW - 2 * H);
assert.equal(rep[2].firstAt, null, "an assignment before the report is not a response to it");

// Appeals / flagged: the decision.
const dec = sla.decidedSamples([
  { status: "pending", created_at: ago(5), decided_at: null },
  { status: "approved", created_at: ago(5), decided_at: ago(1) },
]);
assert.equal(dec[0].firstAt, null);
assert.equal(dec[1].firstAt, NOW - H);
assert.equal(dec[1].resolvedAt, NOW - H);

// Feedback: internal notes do not count; status lines and visible replies do.
const fb = sla.feedbackSamples([
  {
    status: "resolved",
    created_at: ago(10),
    admin_replies: [
      { isAdmin: true, internal: true, created_at: ago(9) },
      { isAdmin: true, created_at: ago(7) },
      { type: "system", status: "resolved", created_at: ago(4) },
    ],
  },
  { status: "closed", created_at: ago(10), updated_at: ago(3), admin_replies: [] },
  { status: "new", created_at: ago(10), admin_replies: [{ isAdmin: false, created_at: ago(9) }] },
]);
assert.equal(fb[0].firstAt, NOW - 7 * H);
assert.equal(fb[0].resolvedAt, NOW - 4 * H);
assert.equal(fb[1].resolvedAt, NOW - 3 * H, "old rows without status lines use updated_at");
assert.equal(fb[1].firstAt, NOW - 3 * H);
assert.equal(fb[2].firstAt, null, "the sender's own message is not a response");

// Window stats: only items created in the window.
const samples = [
  { createdAt: NOW - 2 * H, firstAt: NOW - H, resolvedAt: NOW },
  { createdAt: NOW - 3 * H, firstAt: null, resolvedAt: null },
  { createdAt: NOW - 10 * 24 * H, firstAt: NOW - 9 * 24 * H, resolvedAt: null },
];
const w7 = sla.windowStats(samples, { days: 7, now: NOW });
assert.equal(w7.total, 2);
assert.equal(w7.waiting, 1);
assert.deepEqual(w7.firstResponse, { n: 1, medianMs: H, p90Ms: H });
assert.deepEqual(w7.resolution, { n: 1, medianMs: 2 * H, p90Ms: 2 * H });
assert.equal(sla.windowStats(samples, { days: 30, now: NOW }).total, 3);
assert.equal(sla.cleanDays("30"), 30);
assert.equal(sla.cleanDays("90"), 7);

// To-do rows: overdue beats due soon; missing tables stay quiet.
assert.deepEqual(
  sla.overdueTodo({
    reports: { ready: true, overdue: 2, soon: 5 },
    appeals: { ready: true, overdue: 0, soon: 1 },
    flagged: { ready: false, overdue: 9 },
    feedback: { ready: true, overdue: 0, soon: 0 },
  }),
  [
    { queue: "reports", level: "bad", n: 2, tab: "reports" },
    { queue: "appeals", level: "warn", n: 1, tab: "appeals" },
  ]
);

console.log("queueSla.selftest ok");
