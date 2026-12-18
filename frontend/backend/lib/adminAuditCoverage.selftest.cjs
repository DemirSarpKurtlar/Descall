"use strict";
// Run: node lib/adminAuditCoverage.selftest.cjs
// İşlem kaydı (Dec 2026, "her yönetici yazması kayıtlı"): every admin write handler
// (POST / PUT / PATCH / DELETE in routes/admin*.js, the legacy /api/feedback admin
// router and the admin paths of /api/errors) calls state.appendAudit / an audit()
// helper itself, or is listed below with the reason it does not:
//   via + auditedIn: the handler calls `via`, and that function's file writes the
//                    audit entry (checked: the file contains appendAudit / audit( ).
//   reason only:     the handler changes nothing on the platform (410 stubs, previews,
//                    no-op answers, reads over POST, the admin's own data).
// A new write route without an audit call fails here; so does a stale allow entry.
// Socket admin events (socket/adminHandlers.js) are checked at the end.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROUTES = path.join(__dirname, "..", "routes");
const read = (rel) => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
const AUDIT_CALL = /appendAudit|audit\w*\s*\(|recordAction\s*\(/i;

const GONE = "410 stub of a removed tool: answers LEGACY_*_GONE and changes nothing";
const ALLOW = {
  // admin.js
  "admin.js POST /step-up/passkey/options": { reason: "issues a WebAuthn challenge for the step-up itself; no platform change" },
  "admin.js POST /step-up/renew": { reason: "renews the desktop admin window's own step-up token; no platform change" },
  "admin.js POST /step-up": { reason: "issues the step-up token itself (the code check); no platform change" },
  "adminHelpCenter.js POST /help-center/preview": { reason: "renders markdown to HTML for the editor preview; stores nothing" },
  "adminCasino.js POST /credits/players/:id/reset": { via: "adjustCredits", auditedIn: "routes/adminCasino.js" },
  "adminInvites.js POST /invites/alerts/:id": { via: "engine.handleAlert", auditedIn: "lib/referrals/engine.js" },
  "admin.js POST /users": { reason: GONE },
  "admin.js DELETE /users/:id": { reason: GONE },
  "admin.js POST /broadcast": { reason: GONE },
  "admin.js POST /sockets/kick-all": { reason: GONE },
  "admin.js POST /cleanup": { reason: GONE },
  "admin.js POST /backup": { reason: GONE },
  "admin.js POST /restart": { reason: GONE },
  "admin.js POST /cache/clear": { reason: GONE },
  "admin.js POST /logs/archive": { reason: GONE },
  "adminAccountManage.js PATCH /accounts/:id": { via: "patchAccount", auditedIn: "routes/adminAccountManage.js" },
  "admin.js PUT /make-admin/:userId": { via: "setAdminFlag", auditedIn: "routes/admin.js" },
  "admin.js PUT /remove-admin/:userId": { via: "setAdminFlag", auditedIn: "routes/admin.js" },
  "admin.js PATCH /system": { via: "applySettingsChange", auditedIn: "lib/systemSettingsChange.js" },
  "admin.js POST /sockets/kick/:userId": { via: "kickUser", auditedIn: "socket/adminHandlers.js" },
  "admin.js POST /credits/update": { via: "adjustCredits", auditedIn: "routes/adminCasino.js" },
  // admin agent
  "adminAgent.js PUT /agent/settings": { via: "adminAuditStore\").persist", auditedIn: "lib/adminAuditStore.js", reason: "writes agent_settings straight to admin_audit" },
  "adminAgent.js POST /agent/chat": { via: "runChat", auditedIn: "lib/adminAgent/actions.js", reason: "every tool call the agent makes is its own agent_tool entry" },
  "adminAgentPlans.js PATCH /agent/plans/:id/selection": { via: "plans.setSelection", auditedIn: "lib/adminAgent/plans.js" },
  "adminAgentPlans.js POST /agent/plans/:id/edit": { via: "plans.editItems", auditedIn: "lib/adminAgent/plans.js" },
  "adminAgentPlans.js POST /agent/plans/:id/dry-run": { via: "plans.dryRun", auditedIn: "lib/adminAgent/plans.js" },
  "adminAgentPlans.js POST /agent/plans/:id/discard": { via: "plans.discard", auditedIn: "lib/adminAgent/plans.js" },
  "adminAgentPlans.js POST /agent/plans/:id/approve": { via: "plans.approve", auditedIn: "lib/adminAgent/plans.js" },
  "adminAgentPlans.js POST /agent/plans/:id/${op}": { via: "plans[op]", auditedIn: "lib/adminAgent/plans.js" },
  "adminAgentPlans.js POST /agent/plans/:id/undo": { via: "plans.undo", auditedIn: "lib/adminAgent/plans.js" },
  // announcements
  "adminAnnouncements.js POST /announcements/audience/preview": { reason: "read over POST: counts the audience" },
  "adminAnnouncements.js POST /announcements/templates/fill/preview": { reason: "read over POST: fills a template preview" },
  "adminAnnouncements.js POST /announcements/:id/publish": { via: "publishFlow", auditedIn: "routes/adminAnnouncements.js" },
  "adminLivePopup.js POST /popup/audience/preview": { reason: "read over POST: counts the audience" },
  // antibot
  "adminAntibot.js POST /users/:id/release": { reason: "monitor mode: always 409, nothing is withheld or released" },
  // audit console
  "adminAuditConsole.js POST /audit/entry/:id/undo": { via: "undo.undoEntry", auditedIn: "lib/auditUndo.js" },
  "adminAuditConsole.js POST /audit/reviews/:id/approve": { via: "decide(", auditedIn: "routes/adminAuditConsole.js" },
  "adminAuditConsole.js POST /audit/reviews/:id/decline": { via: "decide(", auditedIn: "routes/adminAuditConsole.js" },
  // feedback / bug hunter
  "adminBugHunter.js POST /feedback/:id/bug-confirm": { via: "service.confirm", auditedIn: "lib/bugHunter/service.js" },
  "adminBugHunter.js POST /feedback/:id/bug-undo": { via: "service.undo", auditedIn: "lib/bugHunter/service.js" },
  // economy
  "adminCasino.js POST /credits/players/:id/adjust": { via: "adjustCredits", auditedIn: "routes/adminCasino.js" },
  "adminDesktopMigration.js PATCH /desktop-migration": { via: "save(", auditedIn: "routes/adminDesktopMigration.js" },
  "adminDesktopMigration.js POST /desktop-migration/kill": { via: "save(", auditedIn: "routes/adminDesktopMigration.js" },
  "adminDesktopMigration.js POST /desktop-migration/allowlist": { via: "save(", auditedIn: "routes/adminDesktopMigration.js" },
  "adminInvites.js POST /invites/inviter/:id/hold": { via: "engine.holdRewards", auditedIn: "lib/referrals/engine.js" },
  "adminInvites.js POST /invites/inviter/:id/release": { via: "engine.releaseRewards", auditedIn: "lib/referrals/engine.js" },
  "adminInvites.js POST /invites/inviter/:id/revoke": { via: "engine.revokeRewards", auditedIn: "lib/referrals/engine.js" },
  "adminInvites.js POST /invites/inviter/:id/pause": { via: "engine.setLinkPaused", auditedIn: "lib/referrals/engine.js" },
  "adminInvites.js POST /invites/actions/:id/undo": { via: "engine.undoAction", auditedIn: "lib/referrals/engine.js" },
  "adminInvites.js PUT /invites/rules": { via: "engine.publishRules", auditedIn: "lib/referrals/engine.js" },
  // maintenance windows: the service writes maintenance_audit AND the console entry
  "adminMaintenance.js POST /maintenance/windows": { via: "service.create", auditedIn: "lib/maintenanceService.js" },
  "adminMaintenance.js PATCH /maintenance/windows/:id": { via: "service.update", auditedIn: "lib/maintenanceService.js" },
  "adminMaintenance.js POST /maintenance/windows/:id/extend": { via: "service.extend", auditedIn: "lib/maintenanceService.js" },
  "adminMaintenance.js POST /maintenance/windows/:id/end": { via: "service.endNow", auditedIn: "lib/maintenanceService.js" },
  "adminMaintenance.js POST /maintenance/windows/:id/cancel": { via: "service.cancel", auditedIn: "lib/maintenanceService.js" },
  // reports
  "adminPeople.js POST /reports/:id/timeout": { via: "applyFromReport", auditedIn: "routes/adminPeople.js" },
  "adminPeople.js POST /reports/:id/ban": { via: "applyFromReport", auditedIn: "routes/adminPeople.js" },
  // performance
  "adminPerf.js POST /perf/rules/preview": { reason: "read over POST: previews a rule" },
  "adminPerf.js POST /perf/alerts/:id/hide": { via: "setAlertStatus", auditedIn: "routes/adminPerf.js" },
  "adminPerf.js POST /perf/alerts/:id/unhide": { via: "setAlertStatus", auditedIn: "routes/adminPerf.js" },
  // security / system settings (settings history + audit entry in one place)
  "adminSecurity.js PATCH /security/settings": { via: "applySettingsChange", auditedIn: "lib/systemSettingsChange.js" },
  "adminQueues.js PUT /queues/sla/targets": { via: "applySettingsChange", auditedIn: "lib/systemSettingsChange.js" },
  "adminFun.js PUT /overview/fun/goal": { via: "applySettingsChange", auditedIn: "lib/systemSettingsChange.js" },
  // Yönetici bildirimleri: each admin's own bell and preferences, not an action on the platform.
  "adminNotify.js POST /notify/inbox/read": { reason: "marks the admin's own alerts read; no platform change" },
  "adminNotify.js PUT /notify/prefs": { reason: "the admin's own alert preferences; no platform change" },
  "adminNotify.js POST /notify/test": { reason: "sends a test alert to the admin who pressed it; no platform change" },
  "adminSecurity.js POST /security/locks": { via: "locks.startLocks", auditedIn: "lib/systemSettingsChange.js" },
  "adminSecurity.js POST /security/locks/lift": { via: "locks.liftLocks", auditedIn: "lib/systemSettingsChange.js" },
  "adminSecurity.js POST /security/locks/extend": { via: "locks.extendLock", auditedIn: "lib/systemSettingsChange.js" },
  "adminSecurity.js POST /security/history/:id/revert": { via: "applySettingsChange", auditedIn: "lib/systemSettingsChange.js" },
  "adminSystem.js PATCH /system/flags/:key": { via: "applyFlagRule", auditedIn: "lib/systemSettingsChange.js" },
  "adminSystem.js POST /system/flags/:key/toggle": { via: "applyFlagRule", auditedIn: "lib/systemSettingsChange.js" },
  "adminSystem.js POST /system/flags/:key/restore": { via: "applyFlagRule", auditedIn: "lib/systemSettingsChange.js" },
  "adminSystem.js POST /system/edge/stage": { via: "applyFlagRule", auditedIn: "lib/systemSettingsChange.js" },
  "adminSystem.js PATCH /system/switches": { via: "applySettingsChange", auditedIn: "lib/systemSettingsChange.js" },
  "adminSystem.js PATCH /system/limits": { via: "applySettingsChange", auditedIn: "lib/systemSettingsChange.js" },
  "adminSystem.js POST /system/limits/reset": { via: "applySettingsChange", auditedIn: "lib/systemSettingsChange.js" },
  "adminSystem.js POST /system/history/:id/undo": { via: "applySettingsChange", auditedIn: "lib/systemSettingsChange.js" },
  // the admin's own data
  "adminWatchGames.js POST /watch-games/scores": { reason: "the admin's own Apple Watch game scores, not a platform change" },
  // /api/errors: public client reports, not admin writes
  "errors.js POST /": { reason: "client error report (any signed-in or anonymous client), not an admin action" },
  "errors.js POST /feedback": { reason: "user feedback submit (legacy path of /api/feedback/submit), not an admin action" },
};

function routeFiles() {
  return fs.readdirSync(ROUTES).filter((f) => /^admin.*\.js$/.test(f) || f === "legacyFeedbackAdmin.js" || f === "errors.js");
}

/** Write handlers: "file METHOD path" -> handler source (up to the next route). */
function writeHandlers() {
  const out = new Map();
  for (const f of routeFiles()) {
    const src = fs.readFileSync(path.join(ROUTES, f), "utf8");
    const re = /router\.(get|post|put|patch|delete|use)\(\s*(["'`])([^"'`]+)\2/g;
    const starts = [];
    let m;
    while ((m = re.exec(src))) starts.push({ i: m.index, method: m[1], p: m[3] });
    for (let k = 0; k < starts.length; k += 1) {
      const s = starts[k];
      if (!["post", "put", "patch", "delete"].includes(s.method)) continue;
      const end = k + 1 < starts.length ? starts[k + 1].i : src.length;
      const key = `${f} ${s.method.toUpperCase()} ${s.p}`;
      // Two handlers on one path: the first one is the one Express runs.
      if (!out.has(key)) out.set(key, src.slice(s.i, end));
    }
  }
  return out;
}

const handlers = writeHandlers();
assert.ok(handlers.size > 200, `found ${handlers.size} admin write handlers`);

const missing = [];
const used = new Set();
for (const [key, body] of handlers) {
  if (AUDIT_CALL.test(body)) continue;
  const allow = ALLOW[key];
  if (!allow) {
    missing.push(key);
    continue;
  }
  used.add(key);
  assert.ok(allow.reason || allow.via, `${key}: allow entry needs a reason or a via`);
  if (allow.via) {
    assert.ok(body.includes(allow.via), `${key}: handler no longer calls ${allow.via}`);
    assert.ok(allow.auditedIn, `${key}: say which file writes the audit entry`);
    assert.match(read(allow.auditedIn), /appendAudit|\baudit\w*\s*\(|persist\(/, `${key}: ${allow.auditedIn} writes no audit entry`);
  }
}
assert.deepEqual(missing, [], `admin write routes without an audit entry (add state.appendAudit, or an ALLOW entry with a reason):\n  ${missing.join("\n  ")}`);
const stale = Object.keys(ALLOW).filter((k) => !used.has(k));
assert.deepEqual(stale, [], `stale ALLOW entries (route gone or audited now):\n  ${stale.join("\n  ")}`);

// The legacy admin routers run the same chain as /api/admin (rate limit + request facts).
for (const f of ["routes/legacyFeedbackAdmin.js", "routes/errors.js"]) {
  const src = read(f);
  assert.match(src, /adminRateLimit/, `${f} rate limits admins`);
  assert.match(src, /auditRuntime/, `${f} records the request facts`);
}

// Socket admin events that change something are audited too.
const sock = read("socket/adminHandlers.js");
for (const ev of ["admin:kick_user", "admin:broadcast"]) {
  const i = sock.indexOf(`socket.on("${ev}"`);
  assert.ok(i > 0, `${ev} handler exists`);
  const body = sock.slice(i, sock.indexOf("socket.on(", i + 10));
  assert.ok(/appendAudit|kickUser\(/.test(body), `${ev} is audited`);
}
assert.match(sock.slice(sock.indexOf("async function kickUser") >= 0 ? sock.indexOf("async function kickUser") : sock.indexOf("function kickUser")), /appendAudit/);

console.log(`adminAuditCoverage.selftest ok (${handlers.size} write handlers, ${used.size} allowed with a reason)`);
