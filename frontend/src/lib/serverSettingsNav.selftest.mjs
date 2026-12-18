// Server menu v2 (draft A): Server Settings nav per permission and platform, and the
// inventory walk: every entry the old header menu, right-click menu and hub list offered
// still has a home for exactly the members who could reach it before.
// Run: node src/lib/serverSettingsNav.selftest.mjs
import assert from "node:assert/strict";
import {
  SETTINGS_PAGES, SETTINGS_GROUPS, LEGACY_INVENTORY, HUB_MENU_ACTIONS, PLATFORMS, grants, settingsPagesFor, settingsGroupsFor,
  canOpenServerSettings, firstSettingsPage, resolveSettingsPage, desktopPaneOf, settingsPage,
} from "./serverSettingsNav.js";
import { buildServerMenu, menuIds } from "./serverContextMenu.js";

const flags = (...keys) => ({ myPermissions: { flags: Object.fromEntries(keys.map((k) => [k, true])) } });
const sv = (...keys) => ({ id: "s", name: "Descall Topluluk", ...flags(...keys) });
const ids = (list) => list.map((p) => p.id);

// Shape: unique ids, known groups, every page has a label + icon, a target somewhere.
const seen = new Set();
for (const p of SETTINGS_PAGES) {
  assert.ok(!seen.has(p.id), `duplicate page ${p.id}`);
  seen.add(p.id);
  assert.ok(SETTINGS_GROUPS.some((g) => g.id === p.group), `${p.id}: unknown group`);
  assert.ok(p.label.startsWith("smv2.") && p.icon, `${p.id}: label + icon`);
  assert.ok(p.desktop || p.hub, `${p.id}: reachable on some platform`);
  assert.ok(Array.isArray(p.perm) && p.perm.length, `${p.id}: has a permission gate`);
}

// Canonical order (README): Genel Bakış → … → Sahipliği devret, Sunucuyu sil.
const owner = { id: "o", name: "X", isOwner: true, myPermissions: null };
assert.deepEqual(ids(settingsPagesFor(owner, "desktop")), ["ov", "rl", "ex", "en", "cm", "ru", "dc", "pub", "va", "iv", "sec", "au", "bn", "tr", "del"]);
assert.deepEqual(ids(settingsPagesFor(owner, "hub")), ["ov", "rl", "ex", "ch", "en", "cm", "ru", "dc", "pub", "va", "mb", "iv", "sec", "au", "bn", "tr", "del"]);
assert.deepEqual(settingsGroupsFor(owner, "desktop").map((g) => g.id), ["server", "community", "people", "moderation", "danger"]);
assert.equal(settingsGroupsFor(owner).at(-1).pages.at(-1).id, "del", "Sunucuyu sil closes the nav");
assert.ok(settingsPage("del").danger);
assert.equal(firstSettingsPage(owner), "ov");

// A plain member: no settings at all (Üyeler / Emoji / Davetler do not count).
const member = sv("VIEW_CHANNEL", "SEND_MESSAGES", "CREATE_INSTANT_INVITE", "CHANGE_NICKNAME");
for (const pf of PLATFORMS) {
  assert.equal(canOpenServerSettings(member, pf), false, `${pf}: plain member`);
  assert.deepEqual(settingsGroupsFor(member, pf), []);
  assert.equal(firstSettingsPage(member, pf), null);
}
// Permissions not loaded: fail closed.
assert.equal(canOpenServerSettings({ id: "x", myPermissions: null }), false);
assert.equal(canOpenServerSettings(null), false);

// A moderator with only BAN_MEMBERS sees settings with only Moderasyon › Yasaklar (desktop).
const banner = sv("BAN_MEMBERS");
assert.deepEqual(ids(settingsPagesFor(banner, "desktop")), ["bn"]);
assert.deepEqual(settingsGroupsFor(banner).map((g) => g.id), ["moderation"]);
assert.equal(firstSettingsPage(banner), "bn");
// In the hub the every-member rows join once settings is open.
assert.deepEqual(ids(settingsPagesFor(banner, "hub")), ["ex", "mb", "bn"]);

// Each gate unlocks its own pages.
assert.deepEqual(ids(settingsPagesFor(sv("MANAGE_ROLES"))), ["rl"]);
assert.deepEqual(ids(settingsPagesFor(sv("VIEW_AUDIT_LOG"))), ["au"]);
assert.deepEqual(ids(settingsPagesFor(sv("MANAGE_EMOJIS_AND_STICKERS"))), ["ex"]);
assert.deepEqual(ids(settingsPagesFor(sv("MANAGE_GUILD"))), ["ov", "ex", "en", "cm", "ru", "dc", "va", "iv", "sec"].filter((x) => x !== "ex"));
assert.ok(!ids(settingsPagesFor(sv("MANAGE_GUILD"))).includes("pub"), "Google'da göster: owner or ADMINISTRATOR");
assert.ok(ids(settingsPagesFor(sv("ADMINISTRATOR"))).includes("pub"));
assert.ok(!ids(settingsPagesFor(sv("ADMINISTRATOR"))).includes("del"), "delete / transfer stay owner-only");
assert.equal(canOpenServerSettings(sv("MANAGE_CHANNELS"), "desktop"), false, "desktop has no channels page");
assert.deepEqual(ids(settingsPagesFor(sv("MANAGE_CHANNELS"), "hub")), ["ex", "ch", "mb"]);

// grants tokens.
assert.equal(grants(member, ["member"]), true);
assert.equal(grants(sv("ADMINISTRATOR"), ["owner"]), false);
assert.equal(grants(sv("ADMINISTRATOR"), ["ownerOrAdmin"]), true);
assert.equal(grants(owner, ["BAN_MEMBERS"]), true);

// Older entry points land on their page, or the first allowed one.
assert.equal(resolveSettingsPage(owner, "roles"), "rl");
assert.equal(resolveSettingsPage(owner, "bans"), "bn");
assert.equal(resolveSettingsPage(owner, "audit"), "au");
assert.equal(resolveSettingsPage(owner, "community"), "cm");
assert.equal(resolveSettingsPage(owner, "settings"), "ov");
assert.equal(resolveSettingsPage(banner, "settings"), "bn");
assert.equal(resolveSettingsPage(banner, "roles"), "bn", "a page the member cannot open falls back");
// Pages that share a form share one pane (switching scrolls, drafts stay).
assert.equal(desktopPaneOf("ov"), desktopPaneOf("en"));
// Kurallar is the rules screening editor (components/servers/rules/RulesSettings.jsx), its own pane.
assert.equal(desktopPaneOf("ru"), "rules");
assert.equal(resolveSettingsPage(owner, "rules"), "ru");
assert.equal(resolveSettingsPage(sv("MANAGE_GUILD"), "rules"), "ru");
assert.equal(desktopPaneOf("cm"), desktopPaneOf("va"));
// ...but each Topluluk page shows only its own part of that form (owner report "burası kaymış").
{
  const sections = ["cm", "dc", "va", "sec"].map((id) => settingsPage(id).desktop.section);
  assert.deepEqual(sections, ["overview", "discovery", "vanity", "verification"]);
  for (const id of ["cm", "dc", "va", "sec"]) assert.equal(settingsPage(id).desktop.anchor, undefined, `${id} must not scroll a shared form`);
}
assert.notEqual(desktopPaneOf("au"), desktopPaneOf("bn"));
assert.equal(desktopPaneOf("pub"), "publicPage", "Google'da göster opens inside Server Settings");
assert.equal(desktopPaneOf("ex"), "expressions", "Emoji ve Çıkartmalar opens inside Server Settings");
assert.equal(desktopPaneOf("tr"), "transfer", "Sahipliği devret opens inside Server Settings");
assert.equal(desktopPaneOf("del"), "delete", "Sunucuyu sil opens inside Server Settings");
// Owner rule (Dec 2026): no desktop settings page opens another window or the side panel.
for (const p of SETTINGS_PAGES) assert.ok(!p.desktop?.action, `desktop page ${p.id} must open inside Server Settings, not as an action`);

// ── Inventory walk: nothing lost ────────────────────────────────────────────────
const PERMS = ["CREATE_INSTANT_INVITE", "KICK_MEMBERS", "BAN_MEMBERS", "MANAGE_CHANNELS", "MANAGE_GUILD", "VIEW_AUDIT_LOG",
  "CHANGE_NICKNAME", "MANAGE_NICKNAMES", "MANAGE_ROLES", "MANAGE_EMOJIS_AND_STICKERS", "MODERATE_MEMBERS", "ADMINISTRATOR"];
const profiles = [
  { id: "none", server: sv() },
  { id: "owner", server: owner },
  { id: "unloaded", server: { id: "u", myPermissions: null } },
  ...PERMS.map((p) => ({ id: p, server: sv(p) })),
  { id: "mod", server: sv("BAN_MEMBERS", "VIEW_AUDIT_LOG", "KICK_MEMBERS") },
  { id: "builder", server: sv("MANAGE_CHANNELS", "MANAGE_ROLES") },
  { id: "member+", server: member },
];
const homeOk = (home, server, platform) => {
  const [kind, rest] = [home.slice(0, home.indexOf(":")), home.slice(home.indexOf(":") + 1)];
  const menu = menuIds(buildServerMenu({ server, folders: [{ id: 1, name: "F" }], platform }));
  if (kind === "menu") return menu.includes(rest);
  if (kind === "settings") return menu.includes("settings") && settingsPagesFor(server, platform).some((p) => p.id === rest);
  if (kind === "chat") return rest === "expressions"; // chat header smiley: every member, unchanged
  if (kind === "hub") return platform === "hub" && HUB_MENU_ACTIONS.includes(rest);
  return false;
};
let walked = 0;
for (const entry of LEGACY_INVENTORY) {
  for (const platform of entry.platform ? [entry.platform] : PLATFORMS) {
    for (const prof of profiles) {
      if (!grants(prof.server, entry.old)) {
        // Fail closed: a member who could not reach it before does not get it now (settings pages).
        if (entry.home.startsWith("settings:") && !entry.manage) {
          const pageId = entry.home.slice(9);
          const page = settingsPage(pageId);
          if (page?.perm.every((k) => entry.old.includes(k) || k === "member")) {
            assert.ok(!settingsPagesFor(prof.server, platform).some((p) => p.id === pageId), `${entry.id} widened for ${prof.id} on ${platform}`);
          }
        }
        continue;
      }
      walked += 1;
      const ok = homeOk(entry.home, prof.server, platform)
        || (entry.manage && grants(prof.server, entry.manage.perm) && homeOk(entry.manage.home, prof.server, platform));
      assert.ok(ok, `${entry.id} (${entry.home}) lost for ${prof.id} on ${platform}`);
      if (entry.manage && grants(prof.server, entry.manage.perm)) {
        assert.ok(homeOk(entry.manage.home, prof.server, platform), `${entry.id} management home ${entry.manage.home} missing for ${prof.id} on ${platform}`);
      }
    }
  }
}
assert.ok(walked > 300, `walked ${walked} (entry x profile x platform) cases`);
// Every old header / context / hub entry is listed once.
const inv = new Set(LEGACY_INVENTORY.map((e) => e.id));
assert.equal(inv.size, LEGACY_INVENTORY.length);
for (const id of ["hdr.roles", "hdr.community", "hdr.publicPage", "hdr.serverIcon", "hdr.bans", "hdr.audit", "hdr.delete", "ctx.delete", "hub.notifications", "hub.folder"]) assert.ok(inv.has(id), id);
assert.deepEqual(HUB_MENU_ACTIONS, ["invite", "notifications", "settings", "search"]);

console.log(`serverSettingsNav selftest ok (${walked} inventory cases)`);
