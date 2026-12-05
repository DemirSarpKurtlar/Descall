// node src/components/admin/privacy/privacyRequests.selftest.mjs
// KVKK talepleri, client: helpers match the server rules, copy in every live locale,
// the section is wired (menu, panel, permissions, sensitive), overlays go through a portal.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as c from "./privacyModel.js";
import { ADMIN_NAV_GROUPS } from "../adminNav.js";

const require = createRequire(import.meta.url);
const m = require("../../../../backend/lib/privacyRequests/model.js");
const perms = require("../../../../backend/lib/adminPermissions.js");
const rd = (f) => readFileSync(new URL(f, import.meta.url), "utf8");

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-05T12:00:00Z");
const iso = (ms) => new Date(ms).toISOString();

// 1. Same lists and deadline as the server.
assert.deepEqual([...c.KINDS], [...m.KINDS]);
assert.deepEqual([...c.CHANNELS], [...m.CHANNELS]);
assert.deepEqual([...c.OPEN_STATUSES], [...m.OPEN_STATUSES]);
assert.deepEqual([...c.CLOSED_STATUSES], [...m.CLOSED_STATUSES]);
assert.deepEqual([...c.STATUSES], [...m.STATUSES]);
assert.deepEqual([...c.SOURCES], [...m.SOURCES]);
assert.deepEqual([...c.AUTO_NOTES], [...m.AUTO_NOTES]);
assert.equal(c.DEADLINE_DAYS, m.DEADLINE_DAYS);
assert.equal(c.SUMMARY_MAX, m.SUMMARY_MAX);
assert.equal(c.NOTE_MAX, m.NOTE_MAX);
assert.equal(c.dueFrom("2026-12-01T10:00:00.000Z"), m.dueAtFor("2026-12-01T10:00:00.000Z"));

// 2. The form accepts what the server accepts.
const form = { kind: "access", channel: "post", received: "2026-12-01", summary: "Asked for a copy by letter", subject: "Anna K." };
const { body, errors } = c.manualBody(form, NOW);
assert.deepEqual(errors, {});
assert.deepEqual(m.validateManual(body, NOW).errors, [], "server accepts the client body");
assert.equal(body.channel, "post");
assert.equal(c.manualBody({ ...form, received: "" }, NOW).errors.received, "preq.err.received");
assert.equal(c.manualBody({ ...form, received: "2024-01-01" }, NOW).errors.received, "preq.err.tooOld");
assert.equal(c.manualBody({ ...form, summary: "ab" }, NOW).errors.summary, "preq.err.summary");
assert.equal(c.manualBody({ ...form, subject: "" }, NOW).errors.subject, "preq.err.subject");
assert.equal(c.manualBody({ ...form, userId: "x" }, NOW).errors.userId, "preq.err.userId");
assert.equal(c.manualBody({ ...form, kind: "" }, NOW).errors.kind, "preq.err.kind");
assert.ok(Date.parse(c.receivedIso("2099-01-01", NOW)) <= NOW, "a future day is clamped to now");
assert.equal(c.receivedIso("01/12/2026", NOW), null);
assert.deepEqual(c.closeBody({ status: "completed", note: "Sent it." }), { body: { status: "completed", note: "Sent it." }, error: null });
assert.equal(c.closeBody({ status: "open", note: "Sent it." }).error, "preq.err.closeStatus");
assert.equal(c.closeBody({ status: "rejected", note: "" }).error, "preq.err.closeNote");
for (const s of c.CLOSED_STATUSES) assert.deepEqual(m.validateClose({ status: s, note: "done ok" }).errors, []);

// 3. Deadline chip agrees with the server state.
for (const [offset, tone] of [[20, "blue"], [5, "amber"], [-2, "red"]]) {
  const req = { status: "open", dueAt: iso(NOW + offset * DAY) };
  assert.equal(c.deadlineTone(req, NOW), tone);
  const server = m.deadlineState(req, NOW).state;
  assert.equal({ blue: "ok", amber: "soon", red: "overdue" }[tone], server, `tone ${tone} = server ${server}`);
}
assert.deepEqual(c.deadlineLabel({ status: "open", dueAt: iso(NOW - 2.5 * DAY) }, NOW), ["preq.deadline.overdue", { n: 3 }]);
assert.deepEqual(c.deadlineLabel({ status: "open", dueAt: iso(NOW + 10 * DAY) }, NOW), ["preq.deadline.left", { n: 10 }]);
assert.deepEqual(c.deadlineLabel({ status: "open", dueAt: iso(NOW + 3600 * 1000) }, NOW), ["preq.deadline.today"]);
assert.deepEqual(c.deadlineLabel({ status: "completed", deadline: { closedLate: true } }, NOW), ["preq.deadline.closedLate"]);
assert.deepEqual(c.deadlineLabel({ status: "withdrawn" }, NOW), ["preq.deadline.closedOnTime"]);
assert.equal(c.deadlineTone({ status: "completed", deadline: { closedLate: false } }, NOW), "green");

// 4. List query and timeline lines.
assert.equal(c.listQuery({}), "status=open");
assert.equal(c.listQuery({ status: "overdue", kind: "delete", source: "auto", assignee: "me", q: " anna " }), "status=overdue&kind=delete&source=auto&assignee=me&q=anna");
assert.equal(c.listQuery({ status: "x", kind: "x", source: "x", assignee: "x" }), "status=open");
assert.deepEqual(m.cleanFilter(Object.fromEntries(new URLSearchParams(c.listQuery({ status: "closed", kind: "object", source: "manual" })))), {
  status: "closed",
  kind: "object",
  source: "manual",
  assignee: null,
  search: null,
});
assert.deepEqual(c.noteLine({ kind: "assign", author: "boss", meta: { to: "anna" } }), ["preq.tl.assign", { who: "@boss", to: "@anna" }]);
assert.deepEqual(c.noteLine({ kind: "assign", author: "boss", meta: {} }), ["preq.tl.unassign", { who: "@boss" }]);
assert.deepEqual(c.noteLine({ kind: "auto", meta: { code: "deletion_completed" } }), ["preq.auto.deletion_completed", { who: "-" }]);
assert.deepEqual(c.noteLine({ kind: "auto", meta: { code: "weird" } }), ["preq.auto.unknown", { who: "-" }]);
assert.deepEqual(c.subjectOf({ user: { username: "anna" } }), { key: null, text: "@anna" });
assert.deepEqual(c.subjectOf({}), { key: "preq.unknownSubject", text: "" });

// 5. Copy: same keys in every live locale; every key the UI uses exists.
const locales = JSON.parse(rd("../../../i18n/locales.json")).locales.filter((l) => l.status === "live").map((l) => l.id);
const constName = (id) => `PREQ_${id.toUpperCase().replace("-", "_")}`;
const flat = (o, p = "", out = {}) => {
  for (const [k, v] of Object.entries(o)) {
    if (v && typeof v === "object") flat(v, `${p}${k}.`, out);
    else out[`${p}${k}`] = v;
  }
  return out;
};
const cats = {};
for (const id of locales) cats[id] = flat((await import(`../../../i18n/locales/preq.${id}.js`))[constName(id)]);
const enKeys = Object.keys(cats.en).sort();
for (const id of locales) {
  assert.deepEqual(Object.keys(cats[id]).sort(), enKeys, `preq.${id} has the English keys`);
  assert.match(rd(`../../../i18n/locales/${id}.js`), new RegExp(`${constName(id)} \\} from "\\./preq\\.${id}\\.js"`), `${id}.js imports preq`);
}
const tab = rd("./PrivacyRequestsTab.jsx");
const model = rd("./privacyModel.js");
const used = new Set([...(tab + model).matchAll(/"preq\.([\w.]+)"/g)].map((x) => x[1]));
for (const k of c.KINDS) used.add(`kind.${k}`);
for (const s of c.STATUSES) used.add(`status.${s}`);
for (const s of c.SOURCES) used.add(`source.${s}`);
for (const ch of c.CHANNELS) used.add(`channel.${ch}`);
for (const f of c.LIST_FILTERS) {
  used.add(`filter.${f}`);
  used.add(`empty.${f}`);
}
for (const s of ["all", "manual", "auto"]) used.add(`filter.src.${s}`);
for (const a of [...c.AUTO_NOTES, "unknown"]) used.add(`auto.${a}`);
for (const k of used) assert.ok(k in cats.en, `preq.${k} is in the catalog`);

// 6. Wiring: menu group, panel tab, server section rule, sensitive (owner grants it).
assert.ok(ADMIN_NAV_GROUPS.some(([, ids]) => ids.includes("privacyRequests")), "in the admin menu");
const panel = rd("../AdminPanel.jsx");
assert.match(panel, /\{ id: "privacyRequests", label: "preq\.nav", icon: \w+ \}/);
assert.match(panel, /tab === "privacyRequests" && <PrivacyRequestsTab \/>/);
assert.ok(perms.GRANTABLE_SECTIONS.includes("privacyRequests"));
assert.ok(perms.SENSITIVE_SECTIONS.includes("privacyRequests"), "sensitive: never in the legacy NULL default");
assert.ok(!perms.LEGACY_SECTIONS.includes("privacyRequests"));
for (const p of ["/privacy-requests", "/privacy-requests/abc", "/privacy-requests/abc/close"]) assert.equal(perms.sectionForPath(p), "privacyRequests");
assert.match(rd("../../../../backend/routes/admin.js"), /router\.use\(require\("\.\/adminPrivacyRequests"\)\)/);

// 7. UI rules: portal overlays, icons through the shared wrapper, no emoji, solid fallback.
assert.match(tab, /<OverlayPortal/);
assert.ok(!/from "@phosphor-icons\/react"/.test(tab), "icons through components/ui/Icon.jsx");
assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(tab + model), "no emoji");
const css = rd("../../../styles/admin-privacy.css");
assert.match(css, /a11y-solid/);
assert.match(css, /prefers-reduced-transparency/);

console.log(`privacyRequests.selftest ok (${enKeys.length} keys x ${locales.length} locales)`);
