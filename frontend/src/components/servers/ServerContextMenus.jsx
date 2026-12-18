/**
 * Server list right-click menus on desktop / web / Electron (and long-press on touch
 * screens without the iOS hub): server row, folder header, channel category.
 * Items come from lib/serverContextMenu.js, rendering from components/ui/ContextMenu.jsx;
 * the parent passes what each item does.
 */
import { useMemo } from "react";
import ContextMenu from "../ui/ContextMenu";
import {
  AtSign, Bell, BellOff, BellRing, BookOpen, Calendar, ChevronDown, ChevronRight, CircleSlash, Clock, Copy, Folder, FolderPlus,
  Hash, IdCard, Layers, LogOut, Lock, MailOpen, Megaphone, Pencil, Settings, Trash2, UserPlus, Users,
} from "../ui/Icon.jsx";
import { useLocale } from "../../context/LocaleContext";
import { formatDate } from "../../i18n/format.js";
import { userTextLang } from "../../lib/userTextLang";
import { buildCategoryMenu, buildFolderMenu, buildServerMenu } from "../../lib/serverContextMenu";
import { getServerMute } from "./hub/serverMute";
import "../../styles/server-menu-v2.css";

const ICONS = {
  markRead: MailOpen,
  bell: Bell,
  bellOff: BellOff,
  bellRing: BellRing,
  at: AtSign,
  clock: Clock,
  invite: UserPlus,
  settings: Settings,
  channel: Hash,
  category: Layers,
  event: Calendar,
  rules: BookOpen,
  profile: IdCard,
  folder: Folder,
  unfiled: CircleSlash,
  folderPlus: FolderPlus,
  copyId: Copy,
  leave: LogOut,
  delete: Trash2,
  expand: ChevronDown,
  collapse: ChevronRight,
  rename: Pencil,
  lock: Lock,
  megaphone: Megaphone,
  roles: Users,
};

/** Anchor for ContextMenu from a stored menu point ({x, y, anchorRect}) or a row rect (long-press). */
export function menuAnchorOf(menu) {
  if (!menu) return null;
  if (menu.x != null && menu.y != null) return { x: menu.x, y: menu.y, rect: menu.anchorRect || null };
  const r = menu.rect;
  if (!r) return null;
  // Long-press: hang under the pressed row, flip above it near the bottom.
  return { x: r.x, y: r.y + r.height, rect: { left: r.x, top: r.y, bottom: r.y + r.height }, keyboard: false };
}

function useMenuText() {
  const { t, locale } = useLocale();
  return useMemo(() => {
    const hintOf = (e) => {
      if (e.hintText) return e.hintText;
      if (!e.hint) return undefined;
      if (e.hintVars?.until != null) {
        const d = new Date(e.hintVars.until);
        const sameDay = d.toDateString() === new Date().toDateString();
        const time = formatDate(d, locale, sameDay ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
        return t(e.hint, { time });
      }
      return t(e.hint);
    };
    /** Model entries → ContextMenu items; `on(entry, parent)` runs a pick. */
    const toItems = (entries, on, parent = null) =>
      entries.map((e) => {
        if (e === "-") return "-";
        return {
          id: e.id,
          label: e.text ?? t(e.label),
          icon: ICONS[e.icon] || null,
          hint: hintOf(e),
          danger: e.danger,
          accent: e.accent,
          disabled: e.disabled,
          checked: e.checked,
          submenu: e.submenu ? toItems(e.submenu, on, e) : undefined,
          onSelect: e.submenu ? undefined : () => on(e, parent),
        };
      });
    return { t, toItems };
  }, [t, locale]);
}

function Head({ title, sub, lead = null }) {
  return (
    <>
      {lead}
      <span className="ctxm-head-title" lang={userTextLang(title)}>
        {title}
        {sub ? <span className="ctxm-head-sub">{sub}</span> : null}
      </span>
    </>
  );
}

/** Model → ContextMenu items for a server (right-click row menu and header menu share it). */
function useServerMenuItems({ server, folders, unread, on, platform }) {
  const { toItems } = useMenuText();
  return useMemo(() => {
    if (!server) return [];
    const model = buildServerMenu({ server, folders, unread, mute: getServerMute(server.id), platform });
    return toItems(model, (e, parent) => {
      const id = parent ? parent.id : e.id;
      if (id === "mute") return on.mute?.(server, e.value);
      if (id === "notifications") {
        if (String(e.id || "").startsWith("suppress:")) return on.suppress?.(server, e.value);
        return on.level?.(server, e.value);
      }
      if (id === "moveToFolder") {
        if (e.value === "new") return on.newFolder?.(server);
        return on.moveToFolder?.(server, e.value);
      }
      return on[id]?.(server);
    });
  }, [server, folders, unread, on, toItems, platform]);
}

/**
 * Server row. `on` = { markRead, mute(optionId), unmute, level(level), invite, settings,
 * createChannel, createCategory, createEvent, rules, nickname, moveToFolder(folderId|null),
 * newFolder, copyId, leave } (each gets the server).
 */
export function ServerRowContextMenu({ menu, title, avatar, folders, unread, onClose, on, platform = "desktop" }) {
  const { t } = useMenuText();
  const server = menu?.server;
  const anchor = menuAnchorOf(menu);
  const items = useServerMenuItems({ server, folders, unread, on, platform });
  if (!server || !anchor) return null;
  return (
    <ContextMenu
      anchor={anchor}
      items={items}
      ariaLabel={t("srvmenu.menuLabel")}
      className="ctxm-server"
      header={<Head lead={avatar} title={title} sub={t("srvmenu.members", { count: server.memberCount || 1 })} />}
      onClose={onClose}
    />
  );
}

/** Anchor under the server header: 8 px in from its left edge, 4 px below it. */
export function headerMenuAnchor(rect) {
  if (!rect) return null;
  const left = Math.round(rect.left + 8);
  const top = Math.round(rect.bottom + 4);
  return { x: left, y: top, rect: { left, top: rect.top, bottom: top }, keyboard: false };
}

/**
 * Server header menu (server menu v2, draft A "Discord'a en yakın"): a narrow menu that
 * hangs under the server name, label left and icon right, the SAME items and order as the
 * right-click menu above. `anchorRect` = the header's rect (the menu lines up with its
 * left edge, 8 px in); `point` = a right-click on the header (menu at the pointer).
 */
export function ServerHeaderMenu({ server, anchorRect, point = null, folders, unread, onClose, on, platform = "desktop" }) {
  const { t } = useLocale();
  const items = useServerMenuItems({ server, folders, unread, on, platform });
  const anchor = useMemo(() => (point
    ? { x: point.x, y: point.y, rect: point.anchorRect || null, keyboard: false }
    : headerMenuAnchor(anchorRect)), [anchorRect, point]);
  if (!server || !anchor) return null;
  return (
    <ContextMenu
      anchor={anchor}
      items={items}
      ariaLabel={t("srvmenu.menuLabel")}
      className="ctxm-server smv2-menu"
      onClose={onClose}
    />
  );
}

/** Folder header. `on` = { toggle, markAllRead, muteAll, unmuteAll, rename, deleteFolder } (each gets the folder). */
export function FolderContextMenu({ menu, collapsed, count, anyUnread, allMuted, onClose, on }) {
  const { t, toItems } = useMenuText();
  const folder = menu?.folder;
  const anchor = menuAnchorOf(menu);
  const items = useMemo(
    () => (folder ? toItems(buildFolderMenu({ folder, collapsed, count, anyUnread, allMuted }), (e) => on[e.id]?.(folder)) : []),
    [folder, collapsed, count, anyUnread, allMuted, on, toItems]
  );
  if (!folder || !anchor) return null;
  return (
    <ContextMenu
      anchor={anchor}
      items={items}
      ariaLabel={folder.name}
      className="ctxm-folder"
      header={<Head lead={<Folder size={16} aria-hidden="true" />} title={folder.name} />}
      onClose={onClose}
    />
  );
}

/** Category row. `on` = { markRead, toggle, createChannel, access, edit, deleteCategory } (each gets the category). */
export function CategoryContextMenu({ menu, title, caps, collapsed, unread, muted = false, onClose, on }) {
  const { toItems } = useMenuText();
  const category = menu?.node;
  const anchor = menuAnchorOf(menu);
  const items = useMemo(
    () => (category ? toItems(buildCategoryMenu({ category, caps, collapsed, unread, muted }), (e) => on[e.id]?.(category)) : []),
    [category, caps, collapsed, unread, muted, on, toItems]
  );
  if (!category || !anchor) return null;
  return (
    <ContextMenu
      anchor={anchor}
      items={items}
      ariaLabel={title}
      className="ctxm-category"
      header={<Head title={title} />}
      onClose={onClose}
    />
  );
}
