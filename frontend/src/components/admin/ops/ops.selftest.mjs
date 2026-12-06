/**
 * Yönetici Paneli › Operasyon (section "ops"): pure model, copy and wiring checks.
 *   node src/components/admin/ops/ops.selftest.mjs   (from frontend/)
 * - every background job the backend registers (opsJobs.job / cluster.leaderOnly) has a
 *   name in JOB_NAMES and copy in every live locale, and JOB_NAMES lists nothing else
 * - every aops.* key the ops files use exists in all 7 locales, with the same placeholders
 * - migration events / decision reasons / error codes match backend lib/desktopMigration.js
 * - dialogs render through OverlayPortal with useModalFocus(ADMIN_MODAL_FOCUS); no emoji
 * - the menu has "ops" in the Sistem group and AdminPanel renders AdminOps
 * - patchOf / migrationState / errorKey / agoLabel / durationLabel behave
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as M from "./opsModel.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const front = path.resolve(here, "../../../..");
const backend = path.join(front, "backend");
const read = (p) => fs.readFileSync(p, "utf8");

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(c?js|mjs)$/.test(e.name) && !/selftest|\.test\.|bench/.test(e.name)) out.push(p);
  }
  return out;
}

/* ---------- job names = backend registrations ---------- */
{
  const names = new Set();
  const files = [...walk(path.join(backend, "lib")), ...walk(path.join(backend, "socket")), ...walk(path.join(backend, "routes")), path.join(backend, "server.js")];
  for (const f of files) {
    const src = read(f);
    for (const m of src.matchAll(/\.job\(\s*"([A-Za-z0-9]+)"/g)) names.add(m[1]);
    for (const m of src.matchAll(/leaderOnly\(\s*"([A-Za-z0-9]+)"/g)) names.add(m[1]);
  }
  const backendNames = [...names].sort();
  assert.ok(backendNames.length >= 20, `expected the backend jobs, found ${backendNames.length}`);
  assert.deepEqual([...M.JOB_NAMES].sort(), backendNames, "JOB_NAMES must equal the backend job registrations");
  for (const n of M.JOB_NAMES) assert.equal(M.jobLabelKey(n), `aops.job.${n}`);
  assert.equal(M.jobLabelKey("x"), null);
}

/* ---------- migration lists = backend ---------- */
{
  const lib = read(path.join(backend, "lib/desktopMigration.js"));
  const route = read(path.join(backend, "routes/adminDesktopMigration.js"));
  const evBlock = lib.match(/const EVENTS = Object\.freeze\(\[([\s\S]*?)\]\)/)[1];
  const events = [...evBlock.replace(/\/\/[^\n]*/g, "").matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...M.MIGRATION_EVENTS], events, "MIGRATION_EVENTS must match backend EVENTS");
  const reasons = new Set([...lib.matchAll(/none\("([a-z_]+)"/g), ...lib.matchAll(/reason: "([a-z_]+)"/g)].map((m) => m[1]));
  assert.deepEqual([...M.DECISION_REASONS].sort(), [...reasons].sort(), "DECISION_REASONS must match backend decide()");
  // Every code the admin routes can return for a config change has copy.
  const cfgFn = lib.slice(lib.indexOf("function cleanArtifact"), lib.indexOf("function normalizeStored"));
  const codes = new Set([...cfgFn.matchAll(/error: "([a-z_0-9]+)"/g)].map((m) => m[1]));
  for (const m of route.matchAll(/"(reason_required|bad_[a-z_]+)"/g)) codes.add(m[1]);
  for (const c of codes) assert.ok(M.MIGRATION_ERRORS.includes(c), `backend config error ${c} has no MIGRATION_ERRORS entry`);
  const hosts = lib.match(/ALLOWED_DOWNLOAD_HOSTS = new Set\(\[([^\]]*)\]\)/)[1];
  assert.deepEqual([...M.ARTIFACT_HOSTS].sort(), [...hosts.matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort(), "ARTIFACT_HOSTS must match the backend");
}

/* ---------- copy in every locale ---------- */
const LOCALES = [
  ["en", "AOPS_EN"],
  ["tr", "AOPS_TR"],
  ["de", "AOPS_DE"],
  ["es", "AOPS_ES"],
  ["fr", "AOPS_FR"],
  ["pt-BR", "AOPS_PT_BR"],
  ["ru", "AOPS_RU"],
];
const flat = (o, p = "", out = {}) => {
  for (const [k, v] of Object.entries(o)) {
    const key = p ? `${p}.${k}` : k;
    if (v && typeof v === "object") flat(v, key, out);
    else out[key] = String(v);
  }
  return out;
};
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;
const catalogs = {};
for (const [loc, name] of LOCALES) {
  const mod = await import(path.join(front, `src/i18n/locales/aops.${loc}.js`));
  assert.ok(mod[name], `aops.${loc}.js exports ${name}`);
  catalogs[loc] = flat(mod[name]);
  const index = read(path.join(front, `src/i18n/locales/${loc}.js`));
  assert.ok(index.includes(`"aops": ${name}`), `${loc}.js registers the aops namespace`);
}
const en = catalogs.en;
for (const [loc] of LOCALES) {
  const c = catalogs[loc];
  assert.deepEqual(Object.keys(c).sort(), Object.keys(en).sort(), `aops.${loc} has the same keys as English`);
  for (const [k, v] of Object.entries(c)) {
    assert.ok(v.trim(), `aops.${loc}.${k} is empty`);
    assert.equal(placeholders(v), placeholders(en[k]), `aops.${loc}.${k} placeholders`);
    assert.ok(!EMOJI.test(v), `aops.${loc}.${k} has an emoji`);
  }
}
const has = (key) => Object.prototype.hasOwnProperty.call(en, key.replace(/^aops\./, ""));
for (const n of M.JOB_NAMES) assert.ok(has(`aops.job.${n}`), `copy for job ${n}`);
for (const s of M.JOB_STATUSES) assert.ok(has(`aops.status.${s}`), `copy for status ${s}`);
for (const s of M.SKIP_REASONS) assert.ok(has(`aops.skip.${s}`), `copy for skip ${s}`);
for (const s of M.BREAKER_STATES) assert.ok(has(`aops.breaker.state.${s}`), `copy for breaker ${s}`);
for (const k of M.LIMIT_KINDS) assert.ok(has(`aops.kind.${k}`), `copy for kind ${k}`);
for (const e of M.MIGRATION_EVENTS) assert.ok(has(M.eventKey(e)), `copy for event ${e}`);
for (const r of M.DECISION_REASONS) assert.ok(has(M.decisionKey(r)), `copy for reason ${r}`);
for (const e of M.MIGRATION_ERRORS) assert.ok(has(`aops.err.${e}`), `copy for error ${e}`);
for (const s of ["kill", "unsigned", "notConfigured", "off", "live"]) {
  assert.ok(has(`aops.dm.state.${s}`) && has(`aops.dm.stateBody.${s}`), `copy for state ${s}`);
}

// Static t("aops.…") / key: "aops.…" uses in the ops files all exist.
const opsFiles = fs.readdirSync(here).filter((f) => /\.(jsx?|mjs)$/.test(f) && !f.includes("selftest"));
for (const f of opsFiles) {
  const src = read(path.join(here, f));
  assert.ok(!EMOJI.test(src), `${f} contains an emoji`);
  for (const m of src.matchAll(/["'`](aops\.[A-Za-z0-9_.]+)["'`]/g)) {
    const key = m[1];
    if (key.endsWith(".")) continue; // a prefix used with a template
    assert.ok(has(key), `${f} uses ${key}, which is missing`);
  }
}

/* ---------- overlays + focus ---------- */
{
  const dialog = read(path.join(here, "OpsDialog.jsx"));
  assert.match(dialog, /OverlayPortal/, "OpsDialog renders through OverlayPortal");
  assert.match(dialog, /useModalFocus\([^)]*ADMIN_MODAL_FOCUS/, "OpsDialog uses useModalFocus(ADMIN_MODAL_FOCUS)");
  assert.match(dialog, /role="dialog"/);
  assert.match(dialog, /aria-modal="true"/);
  for (const f of ["AdminOps.jsx", "OpsHealth.jsx", "DesktopMigrationPanel.jsx", "OpsDialog.jsx"]) {
    const src = read(path.join(here, f));
    assert.ok(!/from "@phosphor-icons\/react"/.test(src), `${f} imports icons through components/ui/Icon.jsx`);
    assert.ok(!/autoFocus/.test(src), `${f} must not autofocus`);
  }
  const panel = read(path.join(here, "DesktopMigrationPanel.jsx"));
  assert.ok((panel.match(/<ReasonDialog/g) || []).length >= 5, "every migration change goes through a reason dialog");
}

/* ---------- menu wiring ---------- */
{
  const panel = read(path.join(front, "src/components/admin/AdminPanel.jsx"));
  assert.match(panel, /\{ id: "ops", label: "aops\.nav"/, "TABS has the ops entry");
  assert.match(panel, /tab === "ops" && <AdminOps/, "AdminPanel renders AdminOps");
  const { ADMIN_NAV_GROUPS } = await import(path.join(front, "src/components/admin/adminNav.js"));
  const groups = Array.isArray(ADMIN_NAV_GROUPS) ? ADMIN_NAV_GROUPS : Object.entries(ADMIN_NAV_GROUPS);
  const system = groups.find((g) => (Array.isArray(g) ? g[0] : g.id) === "system");
  const ids = Array.isArray(system) ? system[1] : system.ids || system.tabs;
  assert.ok(ids.includes("ops"), "ops sits in the Sistem group");
  // Sunucu Ağı (owner only) keeps the slot right after Sistem (adminNodes.selftest); Operasyon follows it.
  assert.equal(ids.indexOf("ops"), ids.indexOf("nodes") + 1, "ops comes right after Sistem and Sunucu Ağı");
  const perms = read(path.join(backend, "lib/adminPermissions.js"));
  assert.match(perms, /"ops"/, "ops is a grantable section");
}

/* ---------- pure model ---------- */
{
  const now = Date.parse("2026-12-05T12:00:00Z");
  assert.deepEqual(M.agoLabel(null, now), { key: "aops.ago.never" });
  assert.deepEqual(M.agoLabel(now - 2000, now), { key: "aops.ago.now" });
  assert.deepEqual(M.agoLabel(now - 42_000, now), { key: "aops.ago.s", vars: { n: 42 } });
  assert.deepEqual(M.agoLabel(new Date(now - 5 * 60_000).toISOString(), now), { key: "aops.ago.m", vars: { n: 5 } });
  assert.deepEqual(M.agoLabel(now - 3 * 3600_000, now), { key: "aops.ago.h", vars: { n: 3 } });
  assert.deepEqual(M.agoLabel(now - 2 * 86400_000, now), { key: "aops.ago.d", vars: { n: 2 } });
  assert.deepEqual(M.durationLabel(840), { key: "aops.dur.ms", vars: { n: 840 } });
  assert.deepEqual(M.durationLabel(2400), { key: "aops.dur.s", vars: { n: 2.4 } });
  assert.deepEqual(M.durationLabel(-1), { key: "aops.dash" });
  assert.deepEqual(M.intervalLabel(6 * 3600_000), { key: "aops.every.h", vars: { n: 6 } });
  assert.deepEqual(M.intervalLabel(0), { key: "aops.every.unknown" });

  const jobs = [
    { name: "b", status: "ok" },
    { name: "a", status: "failing" },
    { name: "c", status: "standby" },
    { name: "d", status: "stuck" },
  ];
  assert.deepEqual(M.sortJobs(jobs).map((j) => j.name), ["d", "a", "b", "c"]);
  assert.deepEqual(M.filterJobs(jobs, "attention").map((j) => j.name), ["d", "a"]);
  assert.deepEqual(M.filterJobs(jobs, "standby").map((j) => j.name), ["c"]);
  assert.deepEqual(M.countJobs(jobs), { total: 4, attention: 2, standby: 1, ok: 1 });
  assert.deepEqual(M.skipSummary({ not_leader: 4, breaker_open: 9, weird: 1, busy: 0 }), [
    { reason: "breaker_open", n: 9 },
    { reason: "not_leader", n: 4 },
    { reason: "disabled", n: 1 },
  ]);
  assert.equal(M.breakerTone("open"), "bad");
  assert.equal(M.breakerTone("half_open"), "warn");
  assert.equal(M.breakerTone("closed"), "ok");
  assert.equal(M.tripDurationMs({ at: now - 8000, closedAt: now - 2000 }, now), 6000);
  assert.equal(M.tripDurationMs({ at: now - 8000 }, now), 8000);
  assert.equal(M.levelTone("weird"), "ok");
  assert.equal(M.sparkPath([1]), "");
  assert.match(M.sparkPath([0, 2, 1]), /^M0\.0,27\.0 L60\.0,1\.0 L120\.0,14\.0$/);
  assert.deepEqual(M.funnelRows({ offered: 10, downloaded: 8, handoffOk: 7, started: 7, done: 5 }).map((r) => r.pct), [100, 80, 70, 70, 50]);

  // migrationState: kill > unsigned > notConfigured > off > live
  const art = { url: "https://github.com/x/y", sha256: "a".repeat(64), size: 10 };
  const base = { config: { killSwitch: false, percent: 0, allowlist: [], migrator: art, setup: { ...art, version: "4.0.0" } }, signing: { configured: true } };
  assert.equal(M.migrationState(null), "loading");
  assert.equal(M.migrationState({ ...base, config: { ...base.config, killSwitch: true } }), "kill");
  assert.equal(M.migrationState({ ...base, signing: { configured: false } }), "unsigned");
  assert.equal(M.migrationState({ ...base, config: { ...base.config, setup: null } }), "notConfigured");
  assert.equal(M.migrationState(base), "off");
  assert.equal(M.migrationState({ ...base, config: { ...base.config, allowlist: ["u"] } }), "live");
  assert.equal(M.migrationState({ ...base, config: { ...base.config, percent: 5 } }), "live");

  assert.equal(M.reasonOk("  ab "), false);
  assert.equal(M.reasonOk("ok then"), true);

  // patchOf: only changed fields, validated like the server, keeps the stored setup args.
  const cfg = {
    percent: 5,
    minWinBuild: 19041,
    healthTimeoutSec: 180,
    planTtlSec: 3600,
    retryFailed: false,
    migrator: art,
    setup: { ...art, version: "4.0.0", args: ["/S", "/D={dir}"] },
  };
  const same = M.patchOf(cfg, M.draftOf(cfg));
  assert.deepEqual(same, { patch: {}, errors: {}, changed: [] }, "an untouched draft changes nothing");
  const d = M.draftOf(cfg);
  d.percent = "12,5";
  d.retryFailed = true;
  d.setup = { ...d.setup, version: "4.0.1" };
  const p = M.patchOf(cfg, d);
  assert.deepEqual(p.errors, {});
  assert.deepEqual(p.changed.sort(), ["percent", "retryFailed", "setup"]);
  assert.equal(p.patch.percent, 12.5);
  assert.deepEqual(p.patch.setup.args, ["/S", "/D={dir}"], "setup args are kept");
  const bad = M.draftOf(cfg);
  bad.percent = "101";
  bad.minWinBuild = "1.5";
  bad.healthTimeoutSec = "5";
  bad.planTtlSec = "abc";
  bad.migrator = { url: "http://evil.example/x.exe", sha256: "zz", size: "-1" };
  const e = M.patchOf(cfg, bad).errors;
  assert.deepEqual(e, {
    percent: "bad_percent",
    minWinBuild: "bad_min_build",
    healthTimeoutSec: "bad_health_timeout",
    planTtlSec: "bad_plan_ttl",
    "migrator.url": "bad_artifact_url",
    "migrator.sha256": "bad_artifact_sha256",
    "migrator.size": "bad_artifact_size",
  });
  const cleared = M.draftOf(cfg);
  cleared.migrator = { url: "", sha256: "", size: "" };
  assert.deepEqual(M.patchOf(cfg, cleared).patch, { migrator: null }, "an emptied artifact clears it");

  assert.equal(M.errorKey({ code: "bad_percent" }), "aops.err.bad_percent");
  assert.equal(M.errorKey({ status: 403 }), "aops.err.denied");
  assert.equal(M.errorKey({ code: "ADMIN_PERMISSION_DENIED" }), "aops.err.denied");
  assert.equal(M.errorKey({ status: 404 }), "aops.err.notFound");
  assert.equal(M.errorKey({ status: 429 }), "aops.err.rateLimited");
  assert.equal(M.errorKey(new Error("x")), "aops.err.generic");
  assert.equal(M.decisionKey("nope"), "aops.dm.reason.other");
}

console.log(`ops.selftest: ok (${M.JOB_NAMES.length} jobs, ${Object.keys(en).length} strings x ${LOCALES.length} locales)`);
