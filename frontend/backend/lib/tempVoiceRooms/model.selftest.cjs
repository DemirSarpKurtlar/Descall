"use strict";
// node frontend/backend/lib/tempVoiceRooms/model.selftest.cjs
const assert = require("node:assert/strict");
const m = require("./model");
const { Permissions, toPgBigint, applyOverwrites, EVERYONE_DEFAULT } = require("../serverPermissions");

let n = 0;
const ok = (name, fn) => {
  fn();
  n += 1;
  void name;
};

ok("defaults", () => {
  const r = m.normalizeConfig({});
  assert.equal(r.ok, true);
  assert.deepEqual(r.config, { template: "{ad}'in odası", placement: "below", categoryId: null, userLimit: 0, emptyMode: "now", perms: { rename: true, limit: true, lock: true, kick: true, transfer: true, hide: false } });
});

ok("validation", () => {
  assert.equal(m.normalizeConfig({ template: "   " }).error, "template_required");
  assert.equal(m.normalizeConfig({ template: "Oda" }).error, "template_no_token");
  assert.equal(m.normalizeConfig({ template: "{ad} " + "x".repeat(80) }).error, "template_too_long");
  assert.equal(m.normalizeConfig({ placement: "elsewhere" }).error, "bad_placement");
  assert.equal(m.normalizeConfig({ placement: "category" }).error, "category_required");
  assert.equal(m.normalizeConfig({ userLimit: 100 }).error, "bad_limit");
  assert.equal(m.normalizeConfig({ userLimit: 2.5 }).error, "bad_limit");
  assert.equal(m.normalizeConfig({ emptyMode: "1h" }).error, "bad_empty_mode");
  const c = m.normalizeConfig({ placement: "category", categoryId: "cat", userLimit: "5", emptyMode: "30s", perms: { hide: true, kick: false } }).config;
  assert.equal(c.userLimit, 5);
  assert.equal(c.perms.hide, true);
  assert.equal(c.perms.kick, false);
  assert.equal(c.perms.rename, true);
});

ok("configOf / isTempRoom", () => {
  assert.equal(m.configOf({ temp_creator: null }), null);
  assert.equal(m.configOf({ temp_creator: { template: "{ad}" }, temp_room: true }), null);
  assert.equal(m.configOf({ temp_creator: { template: "{ad} odası" } }).template, "{ad} odası");
  assert.equal(m.configOf({ temp_creator: { template: 5 } }).template, "{ad}'in odası");
  assert.equal(m.isTempRoom({ temp_room: true }), true);
  assert.equal(m.isTempRoom({}), false);
});

ok("renderName: Turkish genitive, game, number", () => {
  assert.equal(m.renderName("{ad}'in odası", { name: "Deniz" }), "Deniz'in odası");
  assert.equal(m.renderName("{ad}'in odası", { name: "Kaan" }), "Kaan'ın odası");
  assert.equal(m.renderName("{ad}'in odası", { name: "Ayşe" }), "Ayşe'nin odası");
  assert.equal(m.renderName("{ad}'in odası", { name: "Mert" }), "Mert'in odası");
  assert.equal(m.renderName("{ad} · {oyun}", { name: "Zeynep", game: "Minecraft" }), "Zeynep · Minecraft");
  assert.equal(m.renderName("{ad} · {oyun}", { name: "Zeynep" }), "Zeynep");
  assert.equal(m.renderName("Oda {sayı}", { name: "x", number: 3 }), "Oda 3");
  assert.equal(m.renderName("{ad}'s room", { name: "" }), "Oda's room");
  assert.ok(m.renderName("{ad}", { name: "a".repeat(200) }).length <= 100);
});

ok("renderName: tags inside a name or a game are text, never expanded", () => {
  assert.equal(m.renderName("{ad} · {oyun}", { name: "Ali {oyun}", game: "Minecraft" }), "Ali {oyun} · Minecraft");
  assert.equal(m.renderName("{ad}", { name: "Ali - {oyun}" }), "Ali - {oyun}");
  assert.equal(m.renderName("{ad} #{sayı}", { name: "Oda {sayı}", number: 4 }), "Oda {sayı} #4");
  assert.equal(m.renderName("{oyun} {sayı}", { name: "x", game: "{sayı}", number: 2 }), "{sayı} 2");
});

ok("nextNumber", () => {
  assert.equal(m.nextNumber([]), 1);
  assert.equal(m.nextNumber([1, 2, 4]), 3);
  assert.equal(m.nextNumber([null, "2"]), 1);
});

ok("pickNextOwner = longest in the room", () => {
  const ps = [{ id: "d", joinedAt: 100 }, { id: "e", joinedAt: 300 }, { id: "k", joinedAt: 200 }];
  assert.equal(m.pickNextOwner(ps, "d"), "k");
  assert.equal(m.pickNextOwner([{ id: "d", joinedAt: 1 }], "d"), null);
  assert.equal(m.pickNextOwner([{ id: "b" }, { id: "a" }], "x"), "a");
});

ok("closeDelayMs + ownerMay", () => {
  assert.equal(m.closeDelayMs({ emptyMode: "now" }), 600);
  assert.equal(m.closeDelayMs({ emptyMode: "30s" }), 30000);
  assert.equal(m.closeDelayMs({ emptyMode: "5m" }), 300000);
  assert.equal(m.closeDelayMs(null), 600);
  assert.equal(m.ownerMay({ perms: { kick: false } }, "kick"), false);
  assert.equal(m.ownerMay(null, "rename"), true);
  assert.equal(m.ownerMay(null, "hide"), false);
  assert.equal(m.ownerMay(null, "nuke"), false);
});

ok("accessRows: copy, lock, hide, allow list (Discord algorithm)", () => {
  const E = "role-every";
  const staff = "role-staff";
  const src = [
    { target_type: "role", target_id: staff, allow_permissions: toPgBigint(Permissions.VIEW_CHANNEL | Permissions.CONNECT), deny_permissions: "0" },
  ];
  const bitsFor = (rows, userId, roleIds = []) =>
    applyOverwrites(EVERYONE_DEFAULT, rows.map((r) => ({ ...r, allow_permissions: toPgBigint(r.allow), deny_permissions: toPgBigint(r.deny) })), {
      everyoneRoleId: E,
      memberRoleIds: new Set(roleIds),
      userId,
    });
  const open = m.accessRows({ sourceRows: src, everyoneRoleId: E, ownerId: "own" });
  assert.ok(open.some((r) => r.target_type === "role" && r.target_id === staff));
  assert.ok(bitsFor(open, "own") & Permissions.CONNECT);
  const locked = m.accessRows({ sourceRows: src, everyoneRoleId: E, ownerId: "own", allowIds: ["inv"], locked: true });
  assert.equal(bitsFor(locked, "x", [staff]) & Permissions.CONNECT, 0n, "a role allow no longer connects");
  assert.ok(bitsFor(locked, "x", [staff]) & Permissions.VIEW_CHANNEL, "locked rooms stay visible");
  assert.equal(bitsFor(locked, "x") & Permissions.CONNECT, 0n);
  assert.ok(bitsFor(locked, "own") & Permissions.CONNECT);
  assert.ok(bitsFor(locked, "inv") & Permissions.CONNECT);
  const hidden = m.accessRows({ sourceRows: src, everyoneRoleId: E, ownerId: "own", hidden: true });
  assert.equal(bitsFor(hidden, "x") & Permissions.VIEW_CHANNEL, 0n);
  assert.equal(bitsFor(hidden, "x", [staff]) & Permissions.VIEW_CHANNEL, 0n);
  assert.ok(bitsFor(hidden, "own") & Permissions.VIEW_CHANNEL);
  const rows = m.toOverrideRows("room", locked);
  assert.ok(rows.every((r) => r.channel_id === "room" && typeof r.allow_permissions === "string"));
});

ok("publicTempFields", () => {
  assert.deepEqual(m.publicTempFields({ type: "text", temp_creator: {} }), {});
  assert.deepEqual(m.publicTempFields({ type: "voice" }), {});
  assert.equal(m.publicTempFields({ type: "voice", temp_creator: { template: "{ad}" } }).tempCreator.template, "{ad}");
  const r = m.publicTempFields({ type: "voice", temp_room: true, temp_parent_id: "c", temp_owner_id: "u", temp_locked: true });
  assert.deepEqual(r.temp, { parentId: "c", ownerId: "u", locked: true, hidden: false, emptySince: null, number: null });
});

ok("sweepVerdict", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  const old = { created_at: "2026-12-19T11:00:00Z" };
  assert.equal(m.sweepVerdict({ room: old, seated: true, now }), "keep");
  assert.equal(m.sweepVerdict({ room: { created_at: "2026-12-19T11:59:40Z" }, now }), "wait");
  assert.equal(m.sweepVerdict({ room: old, now }), "wait");
  assert.equal(m.sweepVerdict({ room: old, now, seenEmptyBefore: true }), "close");
  assert.equal(m.sweepVerdict({ room: { ...old, temp_empty_since: "2026-12-19T11:58:00Z" }, now, delayMs: 30000 }), "close");
});


ok("templates and tags in every app language", () => {
  const locales = require("../../../src/i18n/locales.json");
  const live = (Array.isArray(locales) ? locales : locales.locales || []).filter((l) => l.status === "live").map((l) => l.id);
  assert.deepEqual(Object.keys(m.LOCALE_TAGS).sort(), [...live].sort(), "a tag set for every live locale");
  const expect = { tr: "Deniz'in odası", en: "Deniz's room", de: "Raum von Deniz", es: "Sala de Deniz", fr: "Salon de Deniz", "pt-BR": "Sala de Deniz", ru: "Комната: Deniz" };
  for (const [lang, tags] of Object.entries(m.LOCALE_TAGS)) {
    assert.equal(m.renderName(tags.template, { name: "Deniz" }), expect[lang], lang);
    assert.equal(m.renderName(`${tags.name} · ${tags.game}`, { name: "Ece" }), "Ece", `${lang} game gap`);
    assert.equal(m.renderName(`${tags.name} · ${tags.game}`, { name: "Ece", game: "Satranç" }), "Ece · Satranç", `${lang} game`);
    assert.equal(m.renderName(`${tags.name} #${tags.number}`, { name: "Ece", number: 3 }), "Ece #3", `${lang} number`);
    assert.equal(m.normalizeConfig({ template: tags.template }).ok, true, `${lang} template accepted`);
    assert.equal(m.normalizeConfig({ template: `x ${tags.number}` }).ok, true, `${lang} number tag accepted`);
    assert.equal(m.normalizeConfig({}, { lang }).config.template, tags.template, `${lang} default`);
    assert.ok(tags.template.length <= m.LIMITS.templateMax);
  }
  assert.equal(m.defaultTemplateFor("xx"), "{ad}'in odası");
  assert.equal(m.defaultTemplateFor("pt"), "{ad}'in odası");
  // Turkish genitive only after the Turkish tag; English "'s" stays text.
  assert.equal(m.renderName("{name}'in", { name: "Kaan" }), "Kaan'in");
  assert.equal(m.renderName("{ad}'in", { name: "Kaan" }), "Kaan'ın");
  // One pass: a tag of any language inside a name or a game stays text.
  assert.equal(m.renderName("{name} · {jeu}", { name: "Ali {spiel}", game: "{nummer}" }), "Ali {spiel} · {nummer}");
  assert.equal(m.renderName("{oyun} {número}", { name: "x", game: "{имя}", number: 2 }), "{имя} 2");
});

console.log(`tempVoiceRooms model.selftest: ${n} checks passed`);
