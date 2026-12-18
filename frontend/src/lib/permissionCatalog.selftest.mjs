// Roles v2 permission catalog: one source for the role editor, the channel overrides modal and
// the iPhone hub. Every key the server lets an editor write is in exactly one group, has a
// translated name + description in all 7 locales, the client bits match the server, and the
// pure helpers (raw flags, Yönetici off, search, "Sonuç", member counts, leave guard) behave.
// Run: node src/lib/permissionCatalog.selftest.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const require = createRequire(import.meta.url);
const keysLib = require("../../backend/lib/permissionKeys.js");
const { Permissions, EVERYONE_PRIVILEGE_BITS } = require("../../backend/lib/serverPermissions.js");
const C = await import("./permissionCatalog.js");
const { PERM_BITS } = await import("./serverPermissions.js");
const guard = await import("./unsavedGuard.js");
const i18n = await import("../i18n/index.js");

// 1. every editable key (roles + every channel type, legacy and v2) is in exactly one group
const all = new Set([...keysLib.EDITABLE_PERMISSION_KEYS_V2, ...keysLib.EDITABLE_PERMISSION_KEYS]);
for (const table of [keysLib.CHANNEL_OVERRIDE_KEYS, keysLib.CHANNEL_OVERRIDE_KEYS_V2]) for (const list of Object.values(table)) list.forEach((k) => all.add(k));
const seen = new Map();
for (const g of C.PERM_GROUPS) for (const k of g.keys) {
  assert.ok(!seen.has(k), `${k} is in two groups (${seen.get(k)}, ${g.id})`);
  seen.set(k, g.id);
}
for (const k of all) assert.ok(seen.has(k), `${k} is editable on the server but not in the catalog`);
assert.deepEqual(C.groupKeys(["ADMINISTRATOR", "MANAGE_THREADS", "SEND_MESSAGES"]).map((g) => g.id), ["text", "other", "advanced"]);
assert.equal(C.humanizeKey("MANAGE_THREADS"), "Manage threads");

// 2. client bits = server bits; locked keys = server privilege bits
for (const k of seen.keys()) assert.equal(PERM_BITS[k], Permissions[k], `${k}: client bit differs from the server`);
const priv = Object.entries(Permissions).filter(([, b]) => (EVERYONE_PRIVILEGE_BITS & b) === b).map(([k]) => k).sort();
assert.deepEqual([...C.EVERYONE_LOCKED_KEYS].sort(), priv);
assert.deepEqual(C.LEGACY_ROLE_KEYS, keysLib.EDITABLE_PERMISSION_KEYS, "fallback list = the server's legacy list");

// 3. names + descriptions in all 7 locales (never the raw key, never English in tr)
const locales = ["en", "tr", "de", "es", "fr", "ru", "pt-BR"];
await i18n.ensureLocaleLoaded("en");
for (const loc of locales) {
  await i18n.ensureLocaleLoaded(loc);
  const t = (k, v) => i18n.translate(loc, k, v);
  for (const k of seen.keys()) {
    const name = C.permName(t, k);
    assert.ok(name && name !== k && !/^[A-Z_]+$/.test(name), `${loc}: ${k} has no name`);
    assert.ok(C.permDesc(t, k).length > 10, `${loc}: ${k} has no description`);
  }
  for (const g of [...C.PERM_GROUPS.map((x) => x.id), "other"]) {
    const v = t(`rperm.g.${g}`);
    assert.ok(v && v !== `rperm.g.${g}`, `${loc}: group ${g} has no name`);
  }
}
const tr = (k, v) => i18n.translate("tr", k, v);
assert.equal(C.permName(tr, "EMBED_LINKS"), "Bağlantı gönder", "EMBED_LINKS is named after what it does (H7)");
assert.match(C.permDesc(tr, "EMBED_LINKS"), /gitmez/);
assert.equal(C.permName(tr, "MANAGE_EMOJIS_AND_STICKERS"), "İfadeleri yönet");
assert.equal(C.permName(tr, "SEND_VOICE_MESSAGES"), "Sesli mesaj gönder");
assert.equal(tr("rperm.ui.unsavedPerms", { n: 2 }), "2 izin değişti");

// 4. search: Turkish fold, name + description, every word
const text = (k) => ({ name: C.permName(tr, k), desc: C.permDesc(tr, k) });
const keys = keysLib.EDITABLE_PERMISSION_KEYS_V2;
const hits = C.searchPermissionKeys(keys, "SUSTUR", text);
assert.ok(hits.includes("MUTE_MEMBERS") && hits.includes("MODERATE_MEMBERS"), `sustur: ${hits}`);
assert.ok(C.searchPermissionKeys(keys, "baglanti", text).includes("EMBED_LINKS"), "fold ğ/ı");
assert.deepEqual(C.searchPermissionKeys(keys, "  ", text), keys);
assert.deepEqual(C.searchPermissionKeys(keys, "zzzz", text), []);
const parts = C.highlightParts("Üyeleri sustur", "SUS");
assert.deepEqual(parts.filter((p) => p.hit).map((p) => p.s), ["sus"]);
assert.equal(parts.map((p) => p.s).join(""), "Üyeleri sustur");

// 5. raw flags: Yönetici does not switch the rest on; off = clear (default) or keep
const adminOnly = String(Permissions.ADMINISTRATOR | Permissions.KICK_MEMBERS);
const f = C.rawFlagMap(adminOnly, keys);
assert.equal(f.ADMINISTRATOR, true);
assert.equal(f.KICK_MEMBERS, true);
assert.equal(f.BAN_MEMBERS, false);
const cleared = C.flagsAfterAdminOff(f, keys, "clear");
assert.equal(C.countOn(keys, cleared), 0);
const kept = C.flagsAfterAdminOff(f, keys, "keep");
assert.equal(kept.ADMINISTRATOR, false);
assert.equal(kept.KICK_MEMBERS, true);
assert.equal(C.keptAfterAdmin(f, keys), 1);
const lockedClear = C.flagsAfterAdminOff(f, keys, "clear", (k) => k === "KICK_MEMBERS");
assert.equal(lockedClear.KICK_MEMBERS, true, "a key the actor cannot change is left alone");
assert.deepEqual(C.changedKeys({ A: true, B: false }, { A: false, B: false }, ["A", "B"]), ["A"]);

// 6. @everyone hints and warning
const everyone = { id: "e", isEveryone: true, permissions: String(Permissions.SEND_MESSAGES | Permissions.VIEW_CHANNEL) };
const mod = { id: "m", permissions: String(Permissions.KICK_MEMBERS) };
const fe = C.fromEveryoneKeys(mod, C.rawFlagMap(mod.permissions, keys), everyone, keys);
assert.ok(fe.has("SEND_MESSAGES") && fe.has("VIEW_CHANNEL") && !fe.has("KICK_MEMBERS"));
assert.equal(C.fromEveryoneKeys(everyone, {}, everyone, keys).size, 0);
assert.equal(C.everyoneMentionWarning(everyone, { MENTION_EVERYONE: true }), true);
assert.equal(C.everyoneMentionWarning(mod, { MENTION_EVERYONE: true }), false);

// 7. member counts: server counts first, then the member list
assert.equal(C.roleMemberCount(mod, { memberCounts: { m: 6 }, members: [] }), 6);
assert.equal(C.roleMemberCount(mod, { members: [{ roleIds: ["m"] }, { roleIds: [] }] }), 1);
assert.equal(C.roleMemberCount(everyone, { memberCount: 1284 }), 1284);
assert.equal(C.rolePermCount({ permissions: String(Permissions.KICK_MEMBERS | Permissions.ADMINISTRATOR) }, keys), 1);

// 8. "Sonuç": Discord order (base -> @everyone -> roles together -> member)
const roles = [everyone, mod, { id: "r2", permissions: "0" }, { id: "adm", permissions: String(Permissions.ADMINISTRATOR) }];
const members = [{ userId: "u1", roleIds: ["m", "r2"] }, { userId: "u2", roleIds: ["adm"] }, { userId: "own", roleIds: [], isOwner: true }];
const ov = [
  { targetType: "role", targetId: "e", allow: {}, deny: { SEND_MESSAGES: true } },
  { targetType: "role", targetId: "m", allow: { SEND_MESSAGES: true }, deny: {} },
  { targetType: "role", targetId: "r2", allow: {}, deny: { SEND_MESSAGES: true } },
];
const eff = (key, target, draft) => C.effectiveOverride({ key, target, roles, members, overrides: ov, draft });
assert.deepEqual(eff("SEND_MESSAGES", { kind: "role", id: "e", role: everyone }), { allowed: false, source: "channel" });
assert.deepEqual(eff("VIEW_CHANNEL", { kind: "role", id: "e", role: everyone }), { allowed: true, source: "role" });
assert.deepEqual(eff("SEND_MESSAGES", { kind: "member", id: "u1" }), { allowed: true, source: "channel" }, "any role allow beats a role deny");
assert.deepEqual(eff("SEND_MESSAGES", { kind: "member", id: "u1" }, { SEND_MESSAGES: "deny" }), { allowed: false, source: "channel" }, "member override last");
assert.deepEqual(eff("SEND_MESSAGES", { kind: "member", id: "u2" }), { allowed: true, source: "admin" });
assert.deepEqual(eff("ATTACH_FILES", { kind: "member", id: "own" }), { allowed: true, source: "admin" });
assert.deepEqual(eff("SEND_MESSAGES", { kind: "role", id: "m", role: mod }, { SEND_MESSAGES: "inherit" }), { allowed: false, source: "channel" }, "draft replaces the stored override");
assert.deepEqual(C.draftToPermissions({ A: "allow", B: "inherit", C: "deny" }), { A: "allow", C: "deny" });
assert.deepEqual(C.overrideKeysFromResponse({ editableKeys: ["A"], editableKeysV2: ["A", "B"] }), { keys: ["A", "B"], v2: true });
assert.deepEqual(C.overrideKeysFromResponse({ editableKeys: ["A"] }), { keys: ["A"], v2: false });
assert.equal(C.roleKeysFromResponse({}).keys.length, 30, "old backend: legacy list");

// 9. leave guard
assert.equal(guard.leaveBlocked(), false);
let shook = 0;
const off = guard.addLeaveGuard(() => { shook += 1; return true; });
assert.equal(guard.leaveBlocked("page"), true);
assert.equal(shook, 1);
off();
assert.equal(guard.leaveBlocked(), false);
const broken = guard.addLeaveGuard(() => { throw new Error("x"); });
assert.equal(guard.leaveBlocked(), false, "a broken guard never traps the user");
broken();

console.log(`permissionCatalog selftest ok (${seen.size} keys x ${locales.length} locales)`);
