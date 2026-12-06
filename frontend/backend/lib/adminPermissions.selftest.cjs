"use strict";

// node backend/lib/adminPermissions.selftest.cjs
const assert = require("assert");
const perms = require("./adminPermissions");

let n = 0;
const ok = (name, fn) => {
  fn();
  n += 1;
  console.log(`ok ${n} - ${name}`);
};

ok("paths map to panel sections", () => {
  const cases = {
    "/step-up": null,
    "/step-up/methods": null,
    "/step-up/passkey/options": null,
    "/step-up/passkey": "system",
    "/step-up/methodsx": "system",
    "/overview": "overview",
    "/me/permissions": "overview",
    "/stats": "overview",
    "/staff": "staff",
    "/staff/abc/sections": "staff",
    "/make-admin/abc": "staff",
    "/remove-admin/abc": "staff",
    "/signup-stats": "signupStats",
    "/maintenance/windows/1/end": "maintenance",
    "/maintenance": "system",
    "/people/search": "people",
    "/reports/summary": "reports",
    "/reports/1/ban": "reports",
    "/promo-codes/x/redemptions": "promo",
    "/special-badges/a/grant": "specialBadges",
    "/special-badges/auto": "specialBadges",
    "/special-badges/auto/ekim29/run": "specialBadges",
    "/announcements/5": "announcements",
    "/popup/recent": "livepopup",
    "/broadcast": "livepopup",
    "/antibot/feed": "suspicious",
    "/feedback/1/reply": "feedback",
    "/audit": "audit",
    "/security-logs": "security",
    "/security-logs": "security",
    "/credits/update": "casino",
    "/descoin/grant": "casino",
    "/shop/gift": "casino",
    "/shop/items/3": "shop",
    "/users/u1/ban": "moderation",
    "/users/u1/timeout": "moderation",
    "/users/bulk": "moderation",
    "/moderation/history": "moderation",
    "/dm/conversations": "dmReview",
    "/dm/a::b/view": "dmReview",
    "/server-review/servers": "serverReview",
    "/server-review/servers/s1": "serverReview",
    "/server-review/servers/s1/channels/c1/view": "serverReview",
    "/server-review/servers/s1/invites/revoke-all": "serverReview",
    "/server-reviewx": "system",
    "/moderation/server-directory/s1": "moderation",
    "/activity/leaderboard": "topUsers",
    "/growth/retention": "retention",
    "/growth/economy": "economy",
    "/voice-quality": "voiceQuality",
    "/voice-quality?days=7": "voiceQuality",
    "/voice-qualityx": "system",
    "/activity/recent": "directory",
    "/users/u1/analytics": "analytics",
    "/analytics": "analytics",
    "/users": "directory",
    "/users/u1": "directory",
    "/directory": "directory",
    "/member-pulse": "directory",
    "/system": "system",
    "/ops": "ops",
    "/opsx": "system",
    "/desktop-migration": "ops",
    "/desktop-migration/kill": "ops",
    "/desktop-migration/allowlist": "ops",
    "/desktop-migration/preview": "ops",
    "/chat/freeze": "system",
    "/restart": "system",
    "/something-new": "system",
    "/premium/dashboard": "premium",
    "/premium/users/search": "premium",
    "/premium/users/u1/apply": "premium",
    "/premium/bulk": "premium",
    "/premium/campaigns/c1/stats": "premium",
    "/premiumx": "system",
  };
  for (const [path, want] of Object.entries(cases)) assert.strictEqual(perms.sectionForPath(path), want, path);
});

ok("removed legacy tools need no section (they answer 410 to any admin)", () => {
  for (const p of [
    "/messages",
    "/messages/m1",
    "/messages/user/u1",
    "/messages/m1/reactions",
    "/export/messages",
    "/friends/graph",
    "/permissions",
    "/errors",
    "/errors/stats",
    "/errors/e1",
    "/errors/bulk-delete",
    "/errors/export",
    "/dm/block",
    "/dm/unblock",
  ]) {
    assert.strictEqual(perms.sectionForPath(p), null, p);
    assert.ok(perms.LEGACY_REMOVED_PATH.test(p), `410 handler matches ${p}`);
    assert.deepStrictEqual(perms.sectionsForPath(p), [], p);
  }
  // Neighbours keep their sections.
  for (const [p, want] of [
    ["/error-groups", "errors"],
    ["/error-groups/abc/status", "errors"],
    ["/me/permissions", "overview"],
    ["/dm/conversations", "dmReview"],
    ["/dm/a::b/view", "dmReview"],
    ["/dm/blocked", "dmReview"],
    ["/friendsx", "system"],
    ["/messagesx", "system"],
  ]) {
    assert.strictEqual(perms.sectionForPath(p), want, p);
    assert.ok(!perms.LEGACY_REMOVED_PATH.test(p), `410 handler leaves ${p}`);
  }
});

ok("a ban / timeout from a report needs moderation as well as reports", () => {
  assert.deepStrictEqual(perms.sectionsForPath("/reports/r1/ban"), ["reports", "moderation"]);
  assert.deepStrictEqual(perms.sectionsForPath("/reports/r1/timeout"), ["reports", "moderation"]);
  assert.deepStrictEqual(perms.sectionsForPath("/reports/r1/ban/"), ["reports", "moderation"], "trailing slash");
  assert.deepStrictEqual(perms.sectionsForPath("/reports/r1/dismiss"), ["reports"]);
  assert.deepStrictEqual(perms.sectionsForPath("/reports/target/u1/notes"), ["reports"]);
  assert.deepStrictEqual(perms.sectionsForPath("/reports"), ["reports"]);
  assert.deepStrictEqual(perms.sectionsForPath("/users/u1/ban"), ["moderation"], "direct ban unchanged");
  assert.deepStrictEqual(perms.sectionsForPath("/step-up"), []);
});

ok("owner sees everything incl. staff; nobody else gets staff", () => {
  const owner = perms.sectionsFor({ username: "admin" }, { is_admin: true, admin_permissions: [] });
  assert(owner.includes("staff") && owner.includes("system") && owner.includes("overview"));
  const superRow = perms.sectionsFor({ username: "x" }, { is_admin: true, is_super_admin: true });
  assert(superRow.includes("staff"));
  const legacy = perms.sectionsFor({ username: "x" }, { is_admin: true, admin_permissions: null });
  assert(!legacy.includes("staff"));
  assert.deepStrictEqual(legacy, ["overview", ...perms.LEGACY_SECTIONS]);
  assert(!legacy.includes("dmReview"), "legacy admins never get DM inceleme by default");
  assert(perms.sectionsFor({ username: "x" }, { is_admin: true, admin_permissions: ["dmReview"] }).includes("dmReview"), "granted explicitly");
  assert(perms.sectionsFor({ username: "admin" }, { is_admin: true }).includes("dmReview"), "owner sees it");
  // Sunucu inceleme: sensitive like DM inceleme, only by an explicit grant.
  assert(perms.SENSITIVE_SECTIONS.includes("serverReview") && perms.GRANTABLE_SECTIONS.includes("serverReview"));
  assert(!legacy.includes("serverReview"), "legacy admins never get Sunucu inceleme by default");
  assert(perms.sectionsFor({ username: "x" }, { is_admin: true, admin_permissions: ["serverReview"] }).includes("serverReview"), "granted explicitly");
  assert(!perms.sectionsFor({ username: "x" }, { is_admin: true, admin_permissions: ["dmReview"] }).includes("serverReview"), "DM grant does not imply servers");
  assert(perms.sectionsFor({ username: "admin" }, { is_admin: true }).includes("serverReview"), "owner sees it");
  const tried = perms.sectionsFor({ username: "x" }, { is_admin: true, admin_permissions: ["staff", "reports"] });
  assert.deepStrictEqual(tried, ["overview", "reports"]);
});

ok("non-admins and the empty grant", () => {
  assert.deepStrictEqual(perms.sectionsFor({ username: "x" }, { is_admin: false }), []);
  assert.deepStrictEqual(perms.sectionsFor({ username: "x" }, null), []);
  assert.deepStrictEqual(perms.sectionsFor({ username: "x" }, { is_admin: true, admin_permissions: [] }), ["overview"]);
  assert.strictEqual(perms.canOpen({ username: "x" }, { is_admin: true, admin_permissions: [] }, null), true);
});

ok("normalizeSections keeps menu order and drops unknown ids", () => {
  assert.deepStrictEqual(perms.normalizeSections(["audit", "nope", "reports", "reports", "overview"]), ["reports", "audit"]);
  assert.deepStrictEqual(perms.normalizeSections("reports"), []);
});

async function main() {
  const rows = {
    owner: { id: "owner", username: "admin", is_admin: true },
    a: { id: "a", username: "alice", is_admin: true, admin_permissions: ["reports"] },
    b: { id: "b", username: "bob", is_admin: false },
  };
  perms.__setDbForTests({
    from: () => {
      const q = { id: null };
      const chain = {
        select: () => chain,
        eq: (_c, v) => {
          q.id = v;
          return chain;
        },
        maybeSingle: async () => ({ data: rows[q.id] ? { ...rows[q.id] } : null, error: null }),
      };
      return chain;
    },
  });
  const run = async (user, path) => {
    let status = 200;
    let nextCalled = false;
    const req = { user, path };
    const res = { status: (c) => ((status = c), res), json: () => res };
    await perms.requireAdminSection(req, res, () => {
      nextCalled = true;
    });
    return nextCalled ? 200 : status;
  };
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/reports"), 200);
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/overview"), 200);
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/system"), 403);
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/staff"), 403);
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/step-up"), 200);
  assert.strictEqual(await run({ id: "b", username: "bob" }, "/overview"), 403);
  assert.strictEqual(await run({ id: "owner", username: "admin" }, "/staff"), 200);
  // Report sanctions: "reports" alone opens the queue but not the ban / timeout.
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/reports/r1/dismiss"), 200);
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/reports/r1/ban"), 403);
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/reports/r1/timeout"), 403);
  // Removed legacy tools reach their 410 handler for any admin.
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/errors"), 200);
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/friends/graph"), 200);
  rows.a.admin_permissions = ["reports", "moderation"];
  perms.invalidate("a");
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/reports/r1/ban"), 200, "both sections: allowed");
  rows.a.admin_permissions = ["moderation"];
  perms.invalidate("a");
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/reports/r1/ban"), 403, "moderation alone does not open reports");
  rows.a.admin_permissions = ["reports"];
  perms.invalidate("a");
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/reports"), 200, "cache warmed with reports only");
  rows.a.admin_permissions = ["system"];
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/system"), 403, "cached for a moment");
  perms.invalidate("a");
  assert.strictEqual(await run({ id: "a", username: "alice" }, "/system"), 200, "invalidate takes effect");
  n += 1;
  console.log(`ok ${n} - requireAdminSection allows granted sections, blocks the rest, cache invalidates`);
  console.log(`\n${n} passed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
