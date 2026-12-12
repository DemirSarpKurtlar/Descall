"use strict";
// node backend/lib/adminNotify/rules.selftest.cjs
// Yönetici bildirimleri: recipients by section, owner always, throttle windows, quiet hours,
// severity, channels, preference bodies, detectors and the copy in every live locale.
const assert = require("assert");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");
const R = require("./rules");
const perms = require("../adminPermissions");
const copy = require("../../i18n/adminNotify");
const { messageArguments, isWellFormedMessage } = require("../messageFormat");

const MIN = 60 * 1000;
const owner = { id: "o", username: "admin", is_admin: true, admin_permissions: [] };
const reportsAdmin = { id: "r", username: "ra", is_admin: true, admin_permissions: ["reports"] };
const sysAdmin = { id: "s", username: "sa", is_admin: true, admin_permissions: ["system", "errors"] };
const legacyAdmin = { id: "l", username: "la", is_admin: true, admin_permissions: null };
const superAdmin = { id: "x", username: "boss", is_admin: true, is_super_admin: true, admin_permissions: [] };
const notAdmin = { id: "u", username: "user", is_admin: false, admin_permissions: ["reports"] };
const admins = [owner, reportsAdmin, sysAdmin, legacyAdmin, superAdmin, notAdmin];

// 1. Every kind is well formed and points at a real section / panel tab.
const SECTIONS = new Set([...perms.GRANTABLE_SECTIONS, "overview", "nodes", "adminToken"]);
for (const [kind, def] of Object.entries(R.KINDS)) {
  assert.ok(SECTIONS.has(def.section), `${kind}: unknown section ${def.section}`);
  assert.ok(R.SEVERITIES.includes(def.severity), `${kind}: severity`);
  assert.ok(def.windowMs > 0, `${kind}: window`);
  assert.ok(/^[A-Za-z0-9]{2,40}$/.test(def.tab), `${kind}: tab`);
  assert.ok(Array.isArray(def.vars), `${kind}: vars`);
  assert.ok(/^[A-Za-z0-9]{2,40}$/.test(kind), `${kind}: id fits the migration check`);
}
const navSrc = fs.readFileSync(path.join(__dirname, "../../../src/components/admin/adminNav.js"), "utf8");
for (const def of Object.values(R.KINDS)) assert.ok(navSrc.includes(`"${def.tab}"`), `tab ${def.tab} is a menu page`);
assert.strictEqual(R.deepLinkFor("reportUrgent"), "/admin/panel?tab=reports");
assert.strictEqual(R.deepLinkFor("appealNew"), "/admin/panel?tab=appeals");

// 2. Recipients: section holders + the owner (and super admins) always; never a non-admin.
assert.deepStrictEqual(R.recipientsFor("reportNew", admins).sort(), ["l", "o", "r", "x"]);
assert.deepStrictEqual(R.recipientsFor("dbBreakerOpen", admins).sort(), ["l", "o", "s", "x"]);
assert.deepStrictEqual(R.recipientsFor("errorSpike", admins).sort(), ["l", "o", "s", "x"]);
// Sensitive / owner-only: legacy NULL admins do not get dmReview-like sections; tokens = owner only.
assert.deepStrictEqual(R.recipientsFor("tokenAlert", admins).sort(), ["o", "x"]);
assert.deepStrictEqual(R.recipientsFor("nodesAlert", admins).sort(), ["o", "x"]);
// Economy: only the owner here (nobody else holds it).
assert.deepStrictEqual(R.recipientsFor("economyBigGrant", [owner, reportsAdmin, sysAdmin]), ["o"]);
// Target kinds: only the named admins, never a non-admin even when named.
assert.deepStrictEqual(R.recipientsFor("staffChanged", admins, { to: ["r", "u"] }), ["r"]);
assert.deepStrictEqual(R.recipientsFor("test", admins, {}), []);
// An explicit list narrows section holders, never widens.
assert.deepStrictEqual(R.recipientsFor("reportNew", admins, { to: ["r", "s"] }), ["r"]);
assert.deepStrictEqual(R.recipientsFor("nope", admins), []);
// kindsForAdmin: what the settings card lists.
assert.ok(R.kindsForAdmin(reportsAdmin).includes("reportUrgent"));
assert.ok(!R.kindsForAdmin(reportsAdmin).includes("dbBreakerOpen"));
assert.ok(R.kindsForAdmin(reportsAdmin).includes("staffChanged"));
assert.ok(!R.kindsForAdmin(reportsAdmin).includes("test"));
assert.ok(R.kindsForAdmin(owner).includes("tokenAlert"));

// 3. Severity: the payload can raise, never lower.
assert.strictEqual(R.severityFor("reportNew", "critical"), "critical");
assert.strictEqual(R.severityFor("reportUrgent", "info"), "critical");
assert.strictEqual(R.severityFor("reportNew", "bogus"), "info");

// 4. Vars: listed names only, labels from their list, numbers clamped, no free text.
assert.deepStrictEqual(R.cleanVars("reportNew", { reason: "threats", username: "ada" }), { reason: "threats" });
assert.deepStrictEqual(R.cleanVars("reportNew", { reason: "<script>" }), { reason: "other" });
assert.deepStrictEqual(R.cleanVars("tokenAlert", { token: "weird" }), {});
assert.deepStrictEqual(R.cleanVars("errorSpike", { count: "61", minutes: -4 }), { count: 61, minutes: 0 });
assert.deepStrictEqual(R.cleanVars("jobFailed", { job: "shop2 set_publish; drop table" }), { job: "shop2 set_publish drop table" });
assert.deepStrictEqual(R.withLabelRefs({ reason: "spam", count: 2 }), { reason: { key: "push.admn.label.reason.spam" }, count: 2 });

// 5. Quiet hours: wraps midnight, equal bounds = off, critical bypasses push silence.
const at = (hhmm) => Date.parse(`2026-12-05T${hhmm}:00Z`); // UTC; Istanbul = +3
assert.strictEqual(R.inQuietHours(at("20:30"), { start: "23:00", end: "07:00", tz: "Europe/Istanbul" }), true); // 23:30
assert.strictEqual(R.inQuietHours(at("03:59"), { start: "23:00", end: "07:00", tz: "Europe/Istanbul" }), true); // 06:59
assert.strictEqual(R.inQuietHours(at("04:00"), { start: "23:00", end: "07:00", tz: "Europe/Istanbul" }), false); // 07:00 = end, outside
assert.strictEqual(R.inQuietHours(at("03:00"), { start: "23:00", end: "07:00", tz: "Europe/Istanbul" }), true); // 06:00
assert.strictEqual(R.inQuietHours(at("10:00"), { start: 600, end: 600 }), false);
assert.strictEqual(R.inQuietHours(at("10:00"), { start: null, end: 600 }), false);
assert.strictEqual(R.inQuietHours(at("10:00"), { start: "12:00", end: "14:00", tz: "UTC" }), false);
assert.strictEqual(R.inQuietHours(at("13:00"), { start: "12:00", end: "14:00", tz: "UTC" }), true);
assert.strictEqual(R.inQuietHours(at("13:00"), { start: "12:00", end: "14:00", tz: "Not/AZone" }), false); // Istanbul 16:00
assert.strictEqual(R.toMinutes("7:05"), 425);
assert.strictEqual(R.toMinutes("24:00"), null);

const quietRows = [{ kind: "*", push: true, in_app: true, quiet_start: 0, quiet_end: 1439, tz: "UTC" }];
const pInfo = R.prefFor(quietRows, "reportNew");
assert.deepStrictEqual(R.channelsFor({ severity: "info", pref: { ...pInfo, push: true }, nowMs: at("10:00") }), { inbox: true, live: true, push: false, quiet: true });
assert.deepStrictEqual(R.channelsFor({ severity: "critical", pref: R.prefFor(quietRows, "reportUrgent"), nowMs: at("10:00") }), { inbox: true, live: true, push: true, quiet: true });
// In-app off: critical still reaches the open panel.
const offRows = [{ kind: "reportUrgent", push: false, in_app: false }];
assert.deepStrictEqual(R.channelsFor({ severity: "critical", pref: R.prefFor(offRows, "reportUrgent"), nowMs: at("10:00") }), { inbox: true, live: true, push: false, quiet: false });
assert.strictEqual(R.channelsFor({ severity: "info", pref: R.prefFor([{ kind: "reportNew", in_app: false }], "reportNew") }).live, false);

// 6. Preferences: defaults, own row, master switches.
assert.strictEqual(R.prefFor([], "reportNew").push, false);
assert.strictEqual(R.prefFor([], "reportUrgent").push, true);
assert.strictEqual(R.prefFor([{ kind: "reportNew", push: true }], "reportNew").push, true);
assert.strictEqual(R.prefFor([{ kind: "reportUrgent", push: true }, { kind: "*", push: false }], "reportUrgent").push, false);
assert.strictEqual(R.prefFor([{ kind: "*", in_app: false }], "reportNew").inApp, false);
const rows = R.normalizePrefsBody({ kinds: { reportNew: { push: true }, errorSpike: { inApp: false } }, global: { quietStart: "23:00", quietEnd: "07:30", tz: "Europe/Berlin", push: true } });
assert.deepStrictEqual(rows, [
  { kind: "reportNew", push: true },
  { kind: "errorSpike", in_app: false },
  { kind: "*", push: true, quiet_start: 1380, quiet_end: 450, tz: "Europe/Berlin" },
]);
assert.deepStrictEqual(R.normalizePrefsBody({ global: { quietStart: "", quietEnd: null } }), [{ kind: "*", quiet_start: null, quiet_end: null }]);
assert.throws(() => R.normalizePrefsBody({ kinds: { nope: { push: true } } }), (e) => e.code === "BAD_KIND");
assert.throws(() => R.normalizePrefsBody({ global: { quietStart: "25:00" } }), (e) => e.code === "BAD_TIME");
assert.throws(() => R.normalizePrefsBody({ global: { tz: "Mars/Base" } }), (e) => e.code === "BAD_TZ");
const view = R.prefsView([{ kind: "reportNew", push: true }, { kind: "*", quiet_start: 60, quiet_end: 120 }], ["reportNew", "reportUrgent"]);
assert.deepStrictEqual(view.global, { push: true, inApp: true, quietStart: 60, quietEnd: 120, tz: "Europe/Istanbul" });
assert.deepStrictEqual(view.kinds.map((k) => [k.kind, k.push, k.inApp]), [["reportNew", true, true], ["reportUrgent", true, true]]);

// 7. Throttle: one per kind + key per window, the next delivery carries "+N more".
const th = R.createThrottle();
assert.deepStrictEqual(th.allow("reportNew", "", 0), { ok: true, more: 0 });
assert.deepStrictEqual(th.allow("reportNew", "", 1000), { ok: false, more: 1 });
assert.deepStrictEqual(th.allow("reportNew", "", 2000), { ok: false, more: 2 });
assert.deepStrictEqual(th.allow("reportNew", "other", 2000), { ok: true, more: 0 }, "keys are separate");
assert.deepStrictEqual(th.allow("reportUrgent", "", 2000), { ok: true, more: 0 }, "kinds are separate");
assert.deepStrictEqual(th.allow("reportNew", "", 10 * MIN), { ok: true, more: 2 }, "window over: delivered with +2");
assert.deepStrictEqual(th.allow("reportNew", "", 10 * MIN + 1), { ok: false, more: 1 });
assert.deepStrictEqual(th.allow("test", "", 0), { ok: true, more: 0 });
assert.deepStrictEqual(th.allow("test", "", 11 * 1000), { ok: true, more: 0 }, "kind window (10 s)");

// 8. Rate detector: fires once per crossing, again only after falling below.
const det = R.createRateDetector({ windowMs: 10 * MIN, threshold: 3 });
assert.strictEqual(det.note("k", 0), 0);
assert.strictEqual(det.note("k", 1), 0);
assert.strictEqual(det.note("k", 2), 3);
assert.strictEqual(det.note("k", 3), 0, "already fired");
assert.strictEqual(det.note("k", 20 * MIN), 0, "window passed, count 1");
assert.strictEqual(det.note("k", 20 * MIN + 1), 0);
assert.strictEqual(det.note("k", 20 * MIN + 2), 3, "fires again after a new crossing");

// 9. Event mapping.
assert.deepStrictEqual(R.reportEvents({ reason: "spam", openCount: 1, targetId: "t" }).map((e) => e.kind), ["reportNew"]);
assert.deepStrictEqual(R.reportEvents({ reason: "child_safety", openCount: 3, targetId: "t" }).map((e) => e.kind), ["reportUrgent", "reportHot"]);
assert.strictEqual(R.signupSuspicious({ signals: [{ tone: "warn" }] }), false);
assert.strictEqual(R.signupSuspicious({ signals: [{ tone: "bad" }] }), true);
assert.deepStrictEqual(R.auditSignals({ action: "descoin_grant", actorId: "a", meta: { amount: 6000 } }).map((e) => e.kind), ["economyBigGrant"]);
assert.deepStrictEqual(R.auditSignals({ action: "descoin_grant", meta: { amount: 50 } }), []);
const buf = [];
for (let i = 0; i < 6; i += 1) buf.push({ id: `b${i}`, at: new Date(1e12 + i * 1000).toISOString(), action: "ban", actorId: "a1" });
assert.deepStrictEqual(R.detectAuditAnomalies(buf.slice(0, 5), buf[4]).length, 0, "5 bans = at the limit");
const found = R.detectAuditAnomalies(buf, buf[5]);
assert.strictEqual(found.length, 1);
assert.strictEqual(found[0].rule, "ban_burst");
assert.ok(R.LABELS.rule.includes(found[0].rule));

// 10. Copy: every kind has title + body in every live locale, same placeholders as English,
//     only the kind's vars, every label line, and the app catalogs mirror it.
const registry = require("../../../src/i18n/locales.json");
const live = registry.locales.filter((l) => l.status === "live").map((l) => l.id);
assert.deepStrictEqual(Object.keys(copy.KINDS).sort(), [...R.KIND_IDS].sort(), "copy covers every kind");
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
for (const [kind, c] of Object.entries(copy.KINDS)) {
  for (const field of ["name", "title", "body"]) {
    const en = messageArguments(c[field].en);
    for (const v of en) assert.ok(R.KINDS[kind].vars.includes(v), `${kind}.${field}: {${v}} is not a var of the kind`);
    for (const lang of live) {
      const s = c[field][lang];
      assert.ok(typeof s === "string" && s.length > 0, `${kind}.${field}.${lang}`);
      assert.ok(isWellFormedMessage(s), `${kind}.${field}.${lang} well formed`);
      assert.deepStrictEqual([...messageArguments(s)].sort(), [...en].sort(), `${kind}.${field}.${lang} placeholders`);
      assert.ok(!EMOJI.test(s), `${kind}.${field}.${lang}: no emoji`);
    }
  }
}
for (const [name, codes] of Object.entries(R.LABELS)) {
  assert.deepStrictEqual(Object.keys(copy.LABELS[name]).sort(), [...codes].sort(), `labels ${name}`);
  for (const code of codes) for (const lang of live) assert.ok(copy.LABELS[name][code][lang], `label ${name}.${code}.${lang}`);
}
const i18n = require("../i18n");
for (const lang of live) {
  assert.notStrictEqual(i18n.bt(lang, "push.admn.reportUrgent.title"), "push.admn.reportUrgent.title", `${lang} catalog has push.admn`);
}
assert.strictEqual(i18n.bt("en", "push.admn.reportUrgent.body", R.withLabelRefs({ reason: "threats" })), "Reason: Threats. Review it now.");
assert.strictEqual(i18n.bt("tr", "push.admn.withMore", { text: "a", count: 2 }), "a (+2 daha)");

(async () => {
  for (const lang of live) {
    const file = path.join(__dirname, "../../../src/i18n/locales", `admn.${lang}.js`);
    const mod = await import(pathToFileURL(file).href);
    const cat = mod[`ADMN_${lang.toUpperCase().replace("-", "_")}`];
    assert.ok(cat, `admn.${lang}.js export`);
    for (const [kind, c] of Object.entries(copy.KINDS)) {
      for (const field of ["name", "title", "body"]) assert.strictEqual(cat.kind[kind][field], c[field][lang], `app admn.${lang} kind.${kind}.${field} mirrors the server copy`);
    }
    for (const [name, codes] of Object.entries(copy.LABELS)) {
      for (const [code, l] of Object.entries(codes)) assert.strictEqual(cat.label[name][code], l[lang], `app label ${name}.${code}.${lang}`);
    }
    assert.strictEqual(cat.withMore, copy.WITH_MORE[lang]);
    for (const s of Object.values(cat.ui)) assert.ok(!EMOJI.test(s), `ui ${lang}: no emoji`);
  }
  // The app inbox translates exactly the label vars the server sends (adminNotifyModel LABEL_VARS).
  {
    const src = require("fs").readFileSync(require("path").join(__dirname, "../../../src/components/admin/notify/adminNotifyModel.js"), "utf8");
    const m = src.match(/LABEL_VARS = Object\.freeze\((\[[^\]]*\])\)/);
    assert.ok(m, "LABEL_VARS in adminNotifyModel.js");
    assert.deepStrictEqual(JSON.parse(m[1]).sort(), Object.keys(R.LABELS).sort(), "app LABEL_VARS = server LABELS");
  }
  // Sağlık bildirimleri: owner only, the all-is-well report is a quiet push, outages are critical.
  assert.strictEqual(R.KINDS.healthDigest.audience, "owner");
  assert.strictEqual(R.KINDS.platformDown.severity, "critical");
  assert.strictEqual(R.KINDS.healthDigest.quietWhenInfo, true);
  assert.strictEqual(i18n.bt("tr", "push.admn.platformDown.title", R.withLabelRefs({ part: "database" })), "Kritik: Veritabanı (Supabase) çalışmıyor");
  assert.strictEqual(
    i18n.bt("en", "push.admn.healthDigest.body", R.withLabelRefs({ db: "ok", server: "ok", site: "ok", errors: 1, online: 42 })),
    "Database healthy · Server healthy · Site up · 1 error in the last hour · 42 connections now"
  );
  console.log("adminNotify rules.selftest: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
