import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Compass, Folder, FolderPlus, LogIn, Plus, ShieldCheck, Sparkles } from "../../ui/Icon.jsx";
import DescallBrand from "../../brand/DescallBrand";
import { ServerIcon } from "../../servers/ServerIcon";
import GlassActionMenu from "../../ui/GlassActionMenu";
import { serverDisplayName } from "../../../lib/serverL10n.js";
import { badgeText } from "../../../lib/deskRail.js";
import BumpBadge from "../../ui/BumpBadge.jsx";
import { usePlus } from "../../../plus2/plusStore.js";
import { openPlus } from "../../../plus2/openPlus.js";
import { usePremium } from "../../../premium/usePremium.js";
import "../../../styles/desk-nav-rail.css";

/**
 * Server rail of the new desktop navigation (owner pick draft A, docs/design/desktop-nav/
 * draft-a.*). Rendered by ServersSidebar, which owns every server menu, modal and handler:
 * this component only draws and reports. Top to bottom: the Descall mark (home: messages),
 * a divider, the servers and folders (own order, folders open inline), "+" (create / join /
 * new folder), Keşfet, then pinned at the bottom Descall+ and Yönetici Paneli.
 *
 * Mouse, keyboard (ArrowUp / ArrowDown / Home / End move along the rail) and touch (long
 * press = the same menu as a right click; hover styles only on a real hover pointer).
 */

function canUseHoverTooltips() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

/** Hover / focus label beside a rail item (same portal + material as NavigationRail's). */
function useRailTip() {
  const [tip, setTip] = useState(null);
  useEffect(() => {
    if (!tip) return undefined;
    const hide = () => setTip(null);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    window.addEventListener("blur", hide);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
      window.removeEventListener("blur", hide);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [tip]);
  const show = (el, label) => {
    // Touch synthesizes mouseenter after a tap and never mouseleave: only real hover pointers.
    if (!canUseHoverTooltips() || !el || !label) return;
    const r = el.getBoundingClientRect();
    setTip({ label, top: r.top + r.height / 2, left: r.right + 12 });
  };
  const hide = () => setTip(null);
  const props = (label) => ({
    onMouseEnter: (e) => show(e.currentTarget, label),
    onMouseLeave: hide,
    onFocus: (e) => {
      if (e.currentTarget.matches?.(":focus-visible")) show(e.currentTarget, label);
    },
    onBlur: hide,
  });
  const node =
    tip && typeof document !== "undefined"
      ? createPortal(
          <div className="rail-tooltip-slot dnav-tip-slot" style={{ top: tip.top, left: tip.left }}>
            <div className="rail-tooltip dnav-tip" role="tooltip">{tip.label}</div>
          </div>,
          document.body
        )
      : null;
  return { props, hide, node };
}

function MiniIcon({ server }) {
  return <ServerIcon server={server} className="dnav-mini" fallbackClassName="dnav-mini-fb" aria-hidden="true" />;
}

export default function DeskServerRail({
  t,
  rail = {},
  items = [],
  activeServerId = null,
  stateOf,
  folderStateOf,
  openFolders,
  onToggleFolder,
  onSelectServer,
  onServerContextMenu,
  serverPress,
  onFolderContextMenu,
  folderPress,
  draggable = false,
  dragKey = null,
  dragOverKey = null,
  onDragStartServer,
  onDragOverKey,
  onDropOn,
  onDragEnd,
  canCreate = true,
  maxOwned = 10,
  onCreate,
  onJoin,
  onNewFolder,
  onDiscover,
}) {
  const navRef = useRef(null);
  const addRef = useRef(null);
  const [addOpen, setAddOpen] = useState(false);
  const tip = useRailTip();
  const plusState = usePlus({ load: "offer" });
  const { plan: premiumPlanNow } = usePremium();
  // Same rule as NavigationRail: on sale here, or a member (their boosts and gifts live there).
  const showPlus = Boolean(plusState.offer?.salesOn || (premiumPlanNow && plusState.offer?.boostsOn));

  const homeActive = Boolean(rail.homeActive);
  const homeBadge = homeActive ? 0 : Number(rail.homeBadge) || 0;
  const activeId = activeServerId != null && !homeActive ? String(activeServerId) : "";

  /** Every rail button, in order, for arrow-key focus moves. */
  const onKeyDown = (e) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const nav = navRef.current;
    if (!nav || !nav.contains(document.activeElement)) return;
    const list = [...nav.querySelectorAll("[data-dnav-item]")].filter((el) => el.offsetParent !== null);
    if (!list.length) return;
    e.preventDefault();
    const i = list.indexOf(document.activeElement);
    let next = 0;
    if (e.key === "Home") next = 0;
    else if (e.key === "End") next = list.length - 1;
    else if (e.key === "ArrowDown") next = i < 0 ? 0 : Math.min(list.length - 1, i + 1);
    else next = i <= 0 ? 0 : i - 1;
    list[next]?.focus();
    list[next]?.scrollIntoView?.({ block: "nearest" });
  };

  const press = (fn) => (e) => {
    tip.hide();
    // A mouse click leaves no focus ring behind; the keyboard keeps its place.
    if (e.detail > 0) e.currentTarget.blur();
    fn?.(e);
  };

  const ariaOf = (name, { unread = false, mentions = 0 } = {}) => {
    const parts = [name];
    if (mentions > 0) parts.push(t("dnr.mentions", { n: mentions }));
    else if (unread) parts.push(t("dnr.unread"));
    return parts.join(", ");
  };

  const dragProps = (key, target, server) =>
    draggable
      ? {
          draggable: true,
          // Drag to reorder is for the mouse: a finger or pen press on a tablet is a long
          // press (the server menu), never a native drag that would swallow it.
          onPointerDownCapture: (e) => {
            if (server) e.currentTarget.draggable = e.pointerType === "mouse";
          },
          onDragStart: (e) => {
            if (!server) return;
            tip.hide();
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", String(server.id));
            onDragStartServer?.(server);
          },
          onDragOver: (e) => {
            if (!dragKey) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (dragOverKey !== key) onDragOverKey?.(key);
          },
          onDrop: (e) => {
            if (!dragKey) return;
            e.preventDefault();
            onDropOn?.(target);
          },
          onDragEnd: () => onDragEnd?.(),
        }
      : {};

  const renderServer = (server, { inFolder = false } = {}) => {
    const sid = String(server.id);
    const st = stateOf?.(server) || {};
    const act = sid === activeId;
    const name = serverDisplayName(server);
    const key = `s:${sid}`;
    return (
      <div
        key={key}
        data-lm-key={sid}
        className={`dnav-ri${act ? " is-act" : st.unread ? " is-dot" : ""}${inFolder ? " in-folder" : ""}${
          dragKey === key ? " is-dragging" : ""
        }${dragOverKey === key && dragKey !== key ? " is-drag-over" : ""}`}
        {...dragProps(key, { kind: "server", serverId: server.id }, server)}
        onContextMenu={(e) => onServerContextMenu?.(e, server)}
        {...(serverPress ? serverPress(server) : {})}
      >
        <button
          type="button"
          className="dnav-tile dnav-server-tile"
          data-dnav-item=""
          data-server-id={sid}
          aria-label={ariaOf(name, st)}
          aria-current={act ? "page" : undefined}
          onClick={press(() => {
            if (dragKey) return;
            if (act) return; // the open server again: nothing to do
            onSelectServer?.(server);
          })}
          {...tip.props(name)}
        >
          <ServerIcon server={server} className="dnav-srv" fallbackClassName="dnav-srv-fb" aria-hidden="true" />
        </button>
        {st.mentions > 0 ? (
          <BumpBadge className="dnav-bdg" value={badgeText(st.mentions)} />
        ) : null}
      </div>
    );
  };

  const renderFolder = (item) => {
    const { folder, servers } = item;
    const fid = String(folder.id);
    const open = Boolean(openFolders?.has?.(fid));
    const st = folderStateOf?.(servers) || {};
    const holdsActive = servers.some((s) => String(s.id) === activeId);
    const name = folder.name || t("dnr.folderUnnamed");
    const key = `f:${fid}`;
    const label = `${t("dnr.folder", { name })}, ${t("dnr.folderServers", { n: servers.length })}`;
    const closedState = open ? {} : st;
    const minis = servers.slice(0, 4);
    return (
      <div key={key} className={`dnav-fold-group${open ? " is-open" : ""}`} data-folder-id={fid}>
        <div
          className={`dnav-ri dnav-fold-ri${!open && holdsActive ? " is-act" : !open && st.unread ? " is-dot" : ""}${
            dragOverKey === key ? " is-drag-over" : ""
          }`}
          {...dragProps(key, { kind: "folder", folderId: folder.id }, null)}
          draggable={false}
          onContextMenu={(e) => onFolderContextMenu?.(e, folder)}
          {...(folderPress ? folderPress(folder) : {})}
        >
          <button
            type="button"
            className={`dnav-tile dnav-fold${open ? " is-open" : ""}`}
            data-dnav-item=""
            aria-expanded={open}
            aria-label={ariaOf(label, closedState)}
            onClick={press(() => onToggleFolder?.(folder))}
            {...tip.props(name)}
          >
            {open ? (
              <Folder size={22} weight="fill" className="dnav-fold-glyph" aria-hidden="true" />
            ) : (
              <>
                {minis.map((s) => <MiniIcon key={s.id} server={s} />)}
                {Array.from({ length: Math.max(0, 4 - minis.length) }, (_, i) => (
                  <span key={`e${i}`} className="dnav-mini dnav-mini-empty" aria-hidden="true" />
                ))}
              </>
            )}
          </button>
          {!open && closedState.mentions > 0 ? (
            <BumpBadge className="dnav-bdg" value={badgeText(closedState.mentions)} />
          ) : null}
        </div>
        {open ? servers.map((s) => renderServer(s, { inFolder: true })) : null}
      </div>
    );
  };

  return (
    <nav
      ref={navRef}
      className="dnav-rail"
      aria-label={t("Servers")}
      onKeyDown={onKeyDown}
      data-testid="dnav-rail"
    >
      <div className="dnav-rail-top">
        <div className={`dnav-ri${homeActive ? " is-act" : ""}`}>
          <button
            type="button"
            className="dnav-tile dnav-home-tile"
            data-dnav-item=""
            data-testid="dnav-home"
            aria-label={homeBadge > 0 ? `${t("dnr.home")}, ${t("dnr.homeUnread", { n: homeBadge })}` : t("dnr.home")}
            aria-current={homeActive ? "page" : undefined}
            onClick={press(() => rail.onHome?.())}
            {...tip.props(t("dnr.home"))}
          >
            <DescallBrand compact />
          </button>
          {homeBadge > 0 ? <BumpBadge className="dnav-bdg" value={badgeText(homeBadge)} /> : null}
        </div>
        <span className="dnav-rdiv" role="separator" aria-hidden="true" />
      </div>

      <div className="dnav-rail-scroll" data-testid="dnav-rail-scroll">
        {items.map((item) => (item.kind === "folder" ? renderFolder(item) : renderServer(item.server)))}
        <div className="dnav-ri">
          <button
            ref={addRef}
            type="button"
            className="dnav-tile dnav-rbtn is-plus"
            data-dnav-item=""
            data-testid="dnav-add"
            aria-label={t("dnr.add")}
            aria-haspopup="menu"
            aria-expanded={addOpen}
            onClick={press(() => setAddOpen((v) => !v))}
            {...tip.props(t("dnr.add"))}
          >
            <Plus size={22} aria-hidden="true" />
          </button>
        </div>
        <div className="dnav-ri">
          <button
            type="button"
            className="dnav-tile dnav-rbtn is-discover"
            data-dnav-item=""
            data-testid="dnav-discover"
            aria-label={t("dnr.discover")}
            onClick={press(() => onDiscover?.())}
            {...tip.props(t("dnr.discover"))}
          >
            <Compass size={22} aria-hidden="true" />
          </button>
        </div>
      </div>

      {showPlus || rail.isAdmin ? (
        <div className="dnav-rail-bot">
          {showPlus ? (
            <div className="dnav-ri">
              <button
                type="button"
                className="dnav-tile dnav-rbtn is-plus2"
                data-dnav-item=""
                data-testid="dnav-plus"
                aria-label={t("plus2.rail")}
                onClick={press(() => openPlus({ view: "hub" }))}
                {...tip.props(t("plus2.rail"))}
              >
                <Sparkles size={21} aria-hidden="true" />
              </button>
            </div>
          ) : null}
          {rail.isAdmin ? (
            <div className="dnav-ri">
              <button
                type="button"
                className="dnav-tile dnav-rbtn is-admin"
                data-dnav-item=""
                data-testid="dnav-admin"
                aria-label={t("admin.title")}
                onClick={press(() => rail.onAdminClick?.())}
                {...tip.props(t("admin.title"))}
              >
                <ShieldCheck size={21} aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <GlassActionMenu
        open={addOpen}
        anchorRef={addRef}
        onClose={() => setAddOpen(false)}
        ariaLabel={t("dnr.add")}
        testId="dnav-add-menu"
        align="left"
        offset={{ x: 60, y: -54 }}
        sections={[
          [
            {
              id: "create",
              icon: Plus,
              label: canCreate ? t("Create server") : t("Own limit reached ({max})", { max: maxOwned }),
              onSelect: () => onCreate?.(),
            },
            { id: "join", icon: LogIn, label: t("Join Server"), onSelect: () => onJoin?.() },
          ],
          [{ id: "folder", icon: FolderPlus, label: t("New folder"), onSelect: () => onNewFolder?.() }],
        ]}
      />
      {tip.node}
    </nav>
  );
}
