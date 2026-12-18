/**
 * Server list context menus (Dec 2026, owner: "Discord gibi detaylı menü"): the item
 * model for a server row, a folder header and a channel category, shared by the
 * desktop right-click menu (components/ui/ContextMenu.jsx) and the iPhone / iPad
 * long-press menu (components/servers/hub/menus.jsx).
 *
 * Pure: no React, no DOM. Every entry is
 *   { id, label, icon, vars?, hint?, hintVars?, danger?, disabled?, checked?, submenu? }
 * or the string "-" (separator). `label` / `hint` are i18n keys (catalog `srvmenu.*`),
 * `icon` a semantic name each UI maps to its own icon set.
 *
 * Every server item is gated by the permission of THAT server (myPermissions from
 * /servers/my), never the open server's flags; a server whose permissions did not load
 * gets the member-only items (fail closed, the owner still gets everything).
 */
import { serverHasPermission } from "./serverPermissions.js";
import { canOpenServerSettings } from "./serverSettingsNav.js";
import { serverEventsOn } from "./serverEventsEntry.js";
import { serverRules } from "./rulesScreening.js";

const same = (a, b) => a != null && b != null && String(a) === String(b);

/** Mute lengths offered by "Sessize al", in order (ms; null = until turned back on). */
export const SERVER_MUTE_OPTIONS = Object.freeze([
  Object.freeze({ id: "m15", ms: 15 * 60_000, label: "srvmenu.mute15m" }),
  Object.freeze({ id: "h1", ms: 3600_000, label: "srvmenu.mute1h" }),
  Object.freeze({ id: "h8", ms: 8 * 3600_000, label: "srvmenu.mute8h" }),
  Object.freeze({ id: "h24", ms: 24 * 3600_000, label: "srvmenu.mute24h" }),
  Object.freeze({ id: "forever", ms: null, label: "srvmenu.muteForever" }),
]);

export const NOTIFICATION_LEVELS = Object.freeze([
  Object.freeze({ id: "all", label: "srvmenu.lvlAll", icon: "bellRing" }),
  Object.freeze({ id: "mentions", label: "srvmenu.lvlMentions", icon: "at" }),
  Object.freeze({ id: "muted", label: "srvmenu.lvlNone", icon: "bellOff" }),
]);

/** "@everyone ve @here'ı bastır" / "Rol bahsetmelerini bastır" (server_members.suppress_*). */
export const MENTION_FILTERS = Object.freeze([
  Object.freeze({ id: "suppressEveryone", label: "snf.suppressEveryone", icon: "megaphone" }),
  Object.freeze({ id: "suppressRoles", label: "snf.suppressRoles", icon: "roles" }),
]);

/** The backend reported the account prefs for this server (20261218n). */
export function serverHasMentionFilters(server) {
  return Boolean(server && typeof server === "object" && "suppressEveryone" in server);
}

export function notificationLevelOf(server) {
  const lv = server?.notificationLevel;
  return lv === "mentions" || lv === "muted" ? lv : "all";
}

/**
 * What the viewer may do on `server` (its own myPermissions; owner = everything).
 * `settings` = the member can open at least one Server Settings page on `platform`
 * (lib/serverSettingsNav.js; a moderator with only BAN_MEMBERS gets settings with Yasaklar).
 */
export function serverMenuCaps(server, { platform = "desktop", eventsEnabled = serverEventsOn() } = {}) {
  const owner = Boolean(server?.isOwner || server?.myPermissions?.isOwner);
  const can = (key) => owner || serverHasPermission(server, key);
  return {
    owner,
    invite: can("CREATE_INSTANT_INVITE"),
    settings: Boolean(server) && canOpenServerSettings(server, platform),
    manageChannels: can("MANAGE_CHANNELS"),
    // "Etkinlik oluştur": only while server events are switched on (lib/serverEventsEntry.js).
    createEvent: Boolean(eventsEnabled) && (can("CREATE_EVENTS") || can("MANAGE_EVENTS")),
    // Your own nickname needs CHANGE_NICKNAME (backend: self → CHANGE_NICKNAME);
    // MANAGE_NICKNAMES also lets you set it.
    nickname: can("CHANGE_NICKNAME") || can("MANAGE_NICKNAMES"),
    // "Kurallar" (rules screening): every member reads the server's rules once there are any.
    rules: serverRules(server).length > 0,
    delete: owner,
  };
}

/** Text / announcement channels of `server` that have unread messages. */
export function unreadChannelsOf(server, channelUnread) {
  return (server?.channels || [])
    .filter((c) => (c.type === "text" || c.type === "announcement") && Number(channelUnread?.[c.id]) > 0)
    .map((c) => c.id);
}

/** Drop leading / trailing / doubled separators (after items were filtered out). */
export function tidySeparators(list) {
  const out = [];
  for (const it of list) {
    if (!it) continue;
    if (it === "-") {
      if (out.length && out[out.length - 1] !== "-") out.push("-");
      continue;
    }
    out.push(it);
  }
  while (out[out.length - 1] === "-") out.pop();
  return out;
}

/**
 * Server menu (server menu v2, owner pick draft A): the header menu under the server name
 * (desktop dropdown, iPad) and the right-click / long-press menu on a server row use the
 * SAME items in the SAME order. Administrative entries (roles, community, bans, audit log,
 * server icon, delete) live in Server Settings (lib/serverSettingsNav.js).
 *   server   the server (with myPermissions, folderId, notificationLevel)
 *   folders  the viewer's folders [{ id, name }]
 *   unread   unread message count (0 → "Okundu olarak işaretle" disabled)
 *   mute     getServerMute(server.id) → { until, prevLevel } | null
 *   platform "desktop" | "hub" (which Server Settings pages exist there)
 */
export function buildServerMenu({ server, folders = [], unread = 0, mute = null, platform = "desktop", eventsEnabled = serverEventsOn() } = {}) {
  if (!server) return [];
  const caps = serverMenuCaps(server, { platform, eventsEnabled });
  const level = notificationLevelOf(server);
  const folderId = server.folderId != null && server.folderId !== "" ? String(server.folderId) : null;
  const known = folderId && (folders || []).some((f) => same(f.id, folderId));
  const nick = String(server.nickname || "").trim();

  const muteItem = mute
    ? {
      id: "unmute",
      label: "srvmenu.unmute",
      icon: "bell",
      hint: mute.until == null ? "srvmenu.mutedForever" : "srvmenu.mutedUntil",
      hintVars: mute.until == null ? undefined : { until: Number(mute.until) },
    }
    : {
      id: "mute",
      label: "srvmenu.mute",
      icon: "bellOff",
      submenu: SERVER_MUTE_OPTIONS.map((o) => ({ id: `mute:${o.id}`, label: o.label, icon: o.ms == null ? "bellOff" : "clock", value: o.id })),
    };

  return tidySeparators([
    caps.invite ? { id: "invite", label: "srvmenu.invite", icon: "invite", accent: true } : null,
    caps.settings ? { id: "settings", label: "srvmenu.settings", icon: "settings" } : null,
    caps.manageChannels ? { id: "createChannel", label: "srvmenu.createChannel", icon: "channel" } : null,
    caps.manageChannels ? { id: "createCategory", label: "srvmenu.createCategory", icon: "category" } : null,
    caps.createEvent ? { id: "createEvent", label: "smv2.createEvent", icon: "event" } : null,
    caps.rules ? { id: "rules", label: "rsc.menu", icon: "rules" } : null,
    "-",
    {
      id: "notifications",
      label: "srvmenu.notifications",
      icon: "bell",
      hint: NOTIFICATION_LEVELS.find((l) => l.id === level)?.label,
      submenu: tidySeparators([
        ...NOTIFICATION_LEVELS.map((l) => ({ id: `level:${l.id}`, label: l.label, icon: l.icon, value: l.id, checked: l.id === level })),
        // Discord's mention filters, stored on the account (only when the backend has them;
        // pointless under "Hiçbiri", which already drops every mention).
        ...(serverHasMentionFilters(server) && level !== "muted"
          ? ["-", ...MENTION_FILTERS.map((f) => ({ id: `suppress:${f.id}`, label: f.label, icon: f.icon, value: f.id, checked: Boolean(server[f.id]) }))]
          : []),
      ]),
    },
    muteItem,
    caps.nickname ? { id: "nickname", label: "srvmenu.profile", icon: "profile", hint: nick ? undefined : "srvmenu.profileHint", hintText: nick || undefined } : null,
    {
      id: "moveToFolder",
      label: "srvmenu.moveToFolder",
      icon: "folder",
      submenu: tidySeparators([
        ...(folders || []).map((f) => ({ id: `folder:${f.id}`, text: f.name, icon: "folder", value: String(f.id), checked: same(f.id, folderId) })),
        { id: "folder:none", label: "srvmenu.unfiled", icon: "unfiled", value: null, checked: !known },
        "-",
        { id: "folder:new", label: "srvmenu.newFolder", icon: "folderPlus", value: "new" },
      ]),
    },
    "-",
    { id: "markRead", label: "srvmenu.markRead", icon: "markRead", disabled: !(Number(unread) > 0) },
    { id: "copyId", label: "srvmenu.copyId", icon: "copyId" },
    "-",
    { id: "leave", label: "srvmenu.leave", icon: "leave", danger: true },
  ]);
}

/** Folder header menu (desktop). */
export function buildFolderMenu({ folder, collapsed = false, anyUnread = false, allMuted = false, count = 0 } = {}) {
  if (!folder) return [];
  return tidySeparators([
    { id: "toggle", label: collapsed ? "srvmenu.expandFolder" : "srvmenu.collapseFolder", icon: collapsed ? "expand" : "collapse" },
    { id: "markAllRead", label: "srvmenu.markAllRead", icon: "markRead", disabled: !anyUnread },
    count > 0
      ? (allMuted ? { id: "unmuteAll", label: "srvmenu.unmuteAll", icon: "bell" } : { id: "muteAll", label: "srvmenu.muteAll", icon: "bellOff" })
      : null,
    { id: "rename", label: "srvmenu.renameFolder", icon: "rename" },
    "-",
    { id: "deleteFolder", label: "srvmenu.deleteFolder", icon: "delete", danger: true },
  ]);
}

/**
 * Category row menu (desktop, open server). `caps` = { manageChannels, manageRoles }
 * of the open server (a category is always in the open server).
 */
export function buildCategoryMenu({ category, caps = {}, collapsed = false, unread = 0, muted = false } = {}) {
  if (!category) return [];
  const mc = Boolean(caps.manageChannels);
  const mr = Boolean(caps.manageRoles);
  return tidySeparators([
    { id: "markRead", label: "srvmenu.markCategoryRead", icon: "markRead", disabled: !(Number(unread) > 0) },
    { id: "toggle", label: collapsed ? "srvmenu.expandCategory" : "srvmenu.collapseCategory", icon: collapsed ? "expand" : "collapse" },
    // Discord: a muted category hides its channels' white dots; mentions still count.
    muted ? { id: "unmuteCategory", label: "snf.unmuteCategory", icon: "bell" } : { id: "muteCategory", label: "snf.muteCategory", icon: "bellOff" },
    "-",
    mc ? { id: "createChannel", label: "srvmenu.createChannel", icon: "channel" } : null,
    mr ? { id: "access", label: "srvmenu.categoryAccess", icon: "lock" } : null,
    mc ? { id: "edit", label: "srvmenu.editCategory", icon: "settings" } : null,
    "-",
    mc ? { id: "deleteCategory", label: "srvmenu.deleteCategory", icon: "delete", danger: true } : null,
  ]);
}

/** Flat list of every entry id (submenus as "parent>child"), for tests and analytics-free checks. */
export function menuIds(list) {
  const out = [];
  for (const it of list || []) {
    if (it === "-") continue;
    out.push(it.id);
    for (const sub of it.submenu || []) if (sub !== "-") out.push(`${it.id}>${sub.id}`);
  }
  return out;
}
