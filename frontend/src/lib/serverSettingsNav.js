/**
 * Server Settings navigation (server menu v2, owner pick draft A "Discord'a en yakın",
 * docs/design/server-menu-v2/). One grouped page list shared by the desktop Server
 * Settings window (components/servers/settings/ServerSettingsDesk.jsx) and the iPhone /
 * iPad hub list (components/servers/hub/pagesHub.jsx). Pure: no React, no DOM.
 *
 * Every page keeps the permission it had before the move:
 *   perm     any of these flags opens it (owner and ADMINISTRATOR pass, like
 *            serverHasPermission); "owner" = owner only, "ownerOrAdmin" = owner or
 *            ADMINISTRATOR, "member" = every member.
 *   hubPerm  the hub list keeps its older, wider gate for a few rows (Üyeler, Emoji,
 *            Davetler were open to every member there).
 *   counts   the page alone makes "Sunucu Ayarları" visible. Pages every member can
 *            open (Üyeler, Emoji, Davetler) do not: a member who can manage nothing does
 *            not see the settings entry (they keep those through the menu, the chat
 *            header and the hub search).
 *   desktop  { embed, anchor?, section? } = an existing server form shown in the right
 *            pane; anchor scrolls to that part of the form, section shows ONLY that part
 *            (Topluluk / Keşif / Özel davet bağlantısı / Güvenlik: owner report 17 Dec 2026
 *            "burası kaymış", one page showed every other page under it), { action } = runs
 *            something (opens a panel / desk / dialog); null = not a desktop page
 *            (channels are managed in the channel list, members in the members panel).
 *   hub      { route, tab? } = hub route, { action } as above; null = not in the hub.
 */
import { serverHasPermission, serverIsOwner } from "./serverPermissions.js";

export const SETTINGS_GROUPS = Object.freeze([
  Object.freeze({ id: "server", label: "smv2.grpServer" }),
  Object.freeze({ id: "community", label: "smv2.grpCommunity" }),
  Object.freeze({ id: "people", label: "smv2.grpPeople" }),
  Object.freeze({ id: "moderation", label: "smv2.grpModeration" }),
  Object.freeze({ id: "danger", label: null }),
]);

const page = (p) => Object.freeze(p);

export const SETTINGS_PAGES = Object.freeze([
  page({ id: "ov", group: "server", label: "smv2.pgOverview", icon: "settings", hubIcon: "gear", c: "gray", perm: ["MANAGE_GUILD"], counts: true,
    desktop: { embed: "overview" }, hub: { route: "ov" } }),
  page({ id: "rl", group: "server", label: "smv2.pgRoles", icon: "roles", hubIcon: "shield", c: "yellow", perm: ["MANAGE_ROLES"], counts: true,
    desktop: { embed: "roles" }, hub: { route: "rl" } }),
  page({ id: "ex", group: "server", label: "smv2.pgEmoji", icon: "emoji", hubIcon: "smile", c: "yellow", perm: ["MANAGE_EMOJIS_AND_STICKERS"], hubPerm: ["member"], counts: true,
    desktop: { embed: "expressions" }, hub: { action: "expressions" } }),
  page({ id: "ch", group: "server", label: "smv2.pgChannels", icon: "channel", hubIcon: "hash", c: "brand", perm: ["MANAGE_CHANNELS"], counts: true,
    desktop: null, hub: { route: "ch" } }),
  page({ id: "en", group: "server", label: "smv2.pgEngagement", icon: "engagement", hubIcon: "bolt", c: "teal", perm: ["MANAGE_GUILD"], counts: true,
    desktop: { embed: "overview", anchor: "engagement" }, hub: { route: "ov" } }),
  page({ id: "cm", group: "community", label: "smv2.pgCommunity", icon: "globe", hubIcon: "globe", c: "green", perm: ["MANAGE_GUILD"], counts: true,
    desktop: { embed: "community", section: "overview" }, hub: { route: "cm" } }),
  page({ id: "ru", group: "community", label: "smv2.pgRules", icon: "rules", hubIcon: "book", c: "teal", perm: ["MANAGE_GUILD"], counts: true,
    desktop: { embed: "rules" }, hub: { route: "ru" } }),
  page({ id: "dc", group: "community", label: "smv2.pgDiscovery", icon: "compass", hubIcon: "eye", c: "blue", perm: ["MANAGE_GUILD"], counts: true,
    desktop: { embed: "community", section: "discovery" }, hub: { route: "cm" } }),
  page({ id: "pub", group: "community", label: "smv2.pgPublicPage", icon: "search", hubIcon: "search", c: "indigo", perm: ["ownerOrAdmin"], counts: true,
    desktop: { embed: "publicPage" }, hub: { route: "pub" } }),
  page({ id: "va", group: "community", label: "smv2.pgVanity", icon: "link", hubIcon: "link", c: "brand", perm: ["MANAGE_GUILD"], counts: true,
    desktop: { embed: "community", section: "vanity" }, hub: { route: "cm" } }),
  page({ id: "mb", group: "people", label: "smv2.pgMembers", icon: "members", hubIcon: "users", c: "orange", perm: ["member"], counts: false,
    desktop: null, hub: { route: "mb" } }),
  page({ id: "iv", group: "people", label: "smv2.pgInvites", icon: "invite", hubIcon: "link", c: "blue", perm: ["MANAGE_GUILD"], hubPerm: ["CREATE_INSTANT_INVITE"], counts: false,
    desktop: { embed: "invites" }, hub: { route: "iv" } }),
  page({ id: "sec", group: "moderation", label: "smv2.pgSafety", icon: "shieldCheck", hubIcon: "lock", c: "green", perm: ["MANAGE_GUILD"], counts: true,
    desktop: { embed: "community", section: "verification" }, hub: { route: "cm" } }),
  page({ id: "au", group: "moderation", label: "smv2.pgAudit", icon: "audit", hubIcon: "list", c: "indigo", perm: ["VIEW_AUDIT_LOG"], counts: true,
    desktop: { embed: "moderation", tab: "audit" }, hub: { route: "mod", tab: "audit" } }),
  page({ id: "bn", group: "moderation", label: "smv2.pgBans", icon: "ban", hubIcon: "ban", c: "red", perm: ["BAN_MEMBERS"], counts: true,
    desktop: { embed: "moderation", tab: "bans" }, hub: { route: "mod", tab: "bans" } }),
  page({ id: "tr", group: "danger", label: "smv2.pgTransfer", icon: "transfer", perm: ["owner"], counts: true,
    desktop: { embed: "transfer" }, hub: { route: "tr" } }),
  page({ id: "del", group: "danger", label: "smv2.pgDelete", icon: "delete", perm: ["owner"], counts: true, danger: true,
    desktop: { embed: "delete" }, hub: { action: "delete" } }),
]);

export const PLATFORMS = Object.freeze(["desktop", "hub"]);

/** True when `server` grants any entry of `list` (see the header for the tokens). */
export function grants(server, list) {
  if (!server) return false;
  for (const key of list || []) {
    if (key === "member") return true;
    if (key === "owner") { if (serverIsOwner(server)) return true; continue; }
    if (key === "ownerOrAdmin") { if (serverIsOwner(server) || serverHasPermission(server, "ADMINISTRATOR")) return true; continue; }
    if (serverHasPermission(server, key)) return true;
  }
  return false;
}

const targetOf = (p, platform) => (platform === "hub" ? p.hub : p.desktop);
const permOf = (p, platform) => (platform === "hub" && p.hubPerm ? p.hubPerm : p.perm);

/** Pages `server`'s member may open on `platform` ("desktop" | "hub"), in nav order. */
export function settingsPagesFor(server, platform = "desktop") {
  if (!server) return [];
  return SETTINGS_PAGES.filter((p) => targetOf(p, platform) && grants(server, permOf(p, platform)));
}

/**
 * Whether "Sunucu Ayarları" shows at all: at least one page that counts, under its own
 * management gate (the hub's wider every-member gates never open settings by themselves).
 */
export function canOpenServerSettings(server, platform = "desktop") {
  if (!server) return false;
  return SETTINGS_PAGES.some((p) => p.counts && targetOf(p, platform) && grants(server, p.perm));
}

/** Grouped nav: [{ id, label, pages }] without empty groups. Empty when settings is closed to the member. */
export function settingsGroupsFor(server, platform = "desktop") {
  if (!canOpenServerSettings(server, platform)) return [];
  const pages = settingsPagesFor(server, platform);
  return SETTINGS_GROUPS
    .map((g) => ({ id: g.id, label: g.label, pages: pages.filter((p) => p.group === g.id) }))
    .filter((g) => g.pages.length);
}

/** First page the window opens on (a page with its own content, never an action). */
export function firstSettingsPage(server, platform = "desktop") {
  if (!canOpenServerSettings(server, platform)) return null;
  const pages = settingsPagesFor(server, platform).filter((p) => p.counts && grants(server, p.perm));
  const content = pages.find((p) => !targetOf(p, platform)?.action);
  return (content || pages[0] || null)?.id || null;
}

export function settingsPage(id) {
  return SETTINGS_PAGES.find((p) => p.id === id) || null;
}

/**
 * Page an older entry point asked for (sidebar flags, Apps cards, the public page desk):
 * "settings" | "overview" | "roles" | "community" | "rules" | "bans" | "audit" | "invites".
 * Falls back to the first allowed page when the member cannot open that one.
 */
export function resolveSettingsPage(server, kind, platform = "desktop") {
  const want = {
    settings: null, overview: "ov", roles: "rl", community: "cm", rules: "ru", discovery: "dc",
    vanity: "va", bans: "bn", audit: "au", invites: "iv", engagement: "en", safety: "sec",
  }[kind];
  const pages = settingsPagesFor(server, platform);
  if (want && pages.some((p) => p.id === want && !targetOf(p, platform)?.action)) return want;
  return firstSettingsPage(server, platform);
}

/** Desktop pane key: pages that show the same form share it (switching only scrolls). */
export function desktopPaneOf(id) {
  const d = settingsPage(id)?.desktop;
  if (!d || d.action) return null;
  return d.tab ? `${d.embed}:${d.tab}` : d.embed;
}

/**
 * Old inventory (before v2) and where each entry lives now. Used by the selftest to
 * prove nothing was lost: `old` = the gate the entry had, `home` = the new place
 * ("menu:<id>", "settings:<pageId>", "chat:<where>").
 */
export const LEGACY_INVENTORY = Object.freeze([
  { id: "hdr.createChannel", old: ["MANAGE_CHANNELS"], home: "menu:createChannel" },
  { id: "hdr.createCategory", old: ["MANAGE_CHANNELS"], home: "menu:createCategory" },
  { id: "hdr.roles", old: ["MANAGE_ROLES"], home: "settings:rl" },
  { id: "hdr.invite", old: ["CREATE_INSTANT_INVITE"], home: "menu:invite" },
  { id: "hdr.settings", old: ["MANAGE_GUILD"], home: "settings:ov" },
  { id: "hdr.community", old: ["MANAGE_GUILD"], home: "settings:cm" },
  { id: "hdr.publicPage", old: ["ownerOrAdmin"], home: "settings:pub" },
  { id: "hdr.serverIcon", old: ["MANAGE_GUILD"], home: "settings:ov" },
  { id: "hdr.notifAll", old: ["member"], home: "menu:notifications>level:all" },
  { id: "hdr.notifMentions", old: ["member"], home: "menu:notifications>level:mentions" },
  { id: "hdr.notifNone", old: ["member"], home: "menu:notifications>level:muted" },
  { id: "hdr.bans", old: ["BAN_MEMBERS"], home: "settings:bn" },
  { id: "hdr.audit", old: ["VIEW_AUDIT_LOG"], home: "settings:au" },
  { id: "hdr.leave", old: ["member"], home: "menu:leave" },
  { id: "hdr.delete", old: ["owner"], home: "settings:del" },
  { id: "ctx.markRead", old: ["member"], home: "menu:markRead" },
  { id: "ctx.mute", old: ["member"], home: "menu:mute" },
  { id: "ctx.notifications", old: ["member"], home: "menu:notifications" },
  { id: "ctx.invite", old: ["CREATE_INSTANT_INVITE"], home: "menu:invite" },
  { id: "ctx.settings", old: ["MANAGE_GUILD"], home: "menu:settings" },
  { id: "ctx.createChannel", old: ["MANAGE_CHANNELS"], home: "menu:createChannel" },
  { id: "ctx.createCategory", old: ["MANAGE_CHANNELS"], home: "menu:createCategory" },
  { id: "ctx.nickname", old: ["CHANGE_NICKNAME", "MANAGE_NICKNAMES"], home: "menu:nickname" },
  { id: "ctx.moveToFolder", old: ["member"], home: "menu:moveToFolder" },
  { id: "ctx.copyId", old: ["member"], home: "menu:copyId" },
  { id: "ctx.leave", old: ["member"], home: "menu:leave" },
  { id: "ctx.delete", old: ["owner"], home: "settings:del" },
  // iPhone / iPad hub list rows.
  { id: "hub.overview", old: ["MANAGE_GUILD"], home: "settings:ov", platform: "hub" },
  { id: "hub.channels", old: ["MANAGE_CHANNELS"], home: "settings:ch", platform: "hub" },
  { id: "hub.community", old: ["MANAGE_GUILD"], home: "settings:cm", platform: "hub" },
  { id: "hub.rules", old: ["MANAGE_GUILD"], home: "settings:ru", platform: "hub" },
  // Every member: management needs MANAGE_EMOJIS_AND_STICKERS (settings), viewing stays in the chat header.
  { id: "hub.emoji", old: ["member"], home: "chat:expressions", manage: { perm: ["MANAGE_EMOJIS_AND_STICKERS"], home: "settings:ex" } },
  // Every member: the member list stays in the hub search (members + their page) and the members panel.
  { id: "hub.members", old: ["member"], home: "hub:search", manage: { perm: ["MANAGE_GUILD", "MANAGE_ROLES", "BAN_MEMBERS", "VIEW_AUDIT_LOG", "MANAGE_CHANNELS"], home: "settings:mb" }, platform: "hub" },
  { id: "hub.roles", old: ["MANAGE_ROLES"], home: "settings:rl", platform: "hub" },
  { id: "hub.invites", old: ["CREATE_INSTANT_INVITE"], home: "menu:invite", platform: "hub" },
  { id: "hub.bans", old: ["BAN_MEMBERS"], home: "settings:bn", platform: "hub" },
  { id: "hub.audit", old: ["VIEW_AUDIT_LOG"], home: "settings:au", platform: "hub" },
  { id: "hub.notifications", old: ["member"], home: "menu:notifications", platform: "hub" },
  { id: "hub.folder", old: ["member"], home: "menu:moveToFolder", platform: "hub" },
  { id: "hub.transfer", old: ["owner"], home: "settings:tr", platform: "hub" },
  { id: "hub.leave", old: ["member"], home: "menu:leave", platform: "hub" },
  { id: "hub.delete", old: ["owner"], home: "settings:del", platform: "hub" },
  { id: "hub.quickInvite", old: ["CREATE_INSTANT_INVITE"], home: "menu:invite", platform: "hub" },
  { id: "hub.quickNotif", old: ["member"], home: "menu:notifications", platform: "hub" },
  { id: "hub.quickAddChannel", old: ["MANAGE_CHANNELS"], home: "menu:createChannel", platform: "hub" },
  { id: "hub.quickSearch", old: ["member"], home: "hub:search", platform: "hub" },
]);

/** Quick actions on top of the iPhone server sheet (draft A: round buttons), in order. */
export const HUB_MENU_ACTIONS = Object.freeze(["invite", "notifications", "settings", "search"]);
