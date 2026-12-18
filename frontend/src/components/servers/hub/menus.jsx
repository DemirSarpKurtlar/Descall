/* 14 voice member menu, 23 folder long-press menu, 24 server long-press menu. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { liftMenuPlacement, safeInsets } from "../../../lib/liftMenuPlacement.js";
import { readVisibleArea, watchVisibleArea } from "../../../hooks/useMobileKeyboard";
import { isTextEntry } from "../../../lib/focusPolicy.js";
import { serverDisplayName } from "../../../lib/serverL10n.js";
import PopMotion from "../../ui/PopMotion.jsx";
import { Av, Dim, I, Layer, MenuBox, MenuItems, PRESENCE_DOT, Sheet, Sq } from "./kit";
import { useSvh } from "./useSvh";
import { useReducedMotionPref } from "./useHubMode";
import { SPRINGS } from "../../../lib/fluid/springs";
import { EASE, springTiming, tweenTiming } from "../../../lib/fluid/popAnimation";
import { FOLDER_COLORS, getFolderColor } from "./folderColors";
import { getServerMute } from "./serverMute";
import { formatDate, formatNumber } from "../../../i18n/format.js";
import { buildServerMenu } from "../../../lib/serverContextMenu";

// Pops run on the compositor (components/ui/PopMotion.jsx: Web Animations on
// transform + opacity), never framer's per-frame `scale` on the main thread.
// Same curve as framerSpring(SPRINGS.materialize); Reduce Motion = 200 ms fade.
const popT = (reduced) => (reduced ? tweenTiming(200, EASE.easeOut) : springTiming(SPRINGS.materialize));

/** Volume slider (0–200 %) on the kit track; pointer drag + keyboard. */
export function VolumeSlider({ value, onChange, label }) {
  const ref = useRef(null);
  const v = Math.max(0, Math.min(200, Number(value) || 0));
  const setFrom = (clientX) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || !r.width) return;
    const pct = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    onChange?.(Math.round(pct * 200));
  };
  return (
    <div ref={ref} className="svh-slider" style={{ "--v": `${v / 2}%`, touchAction: "none", cursor: "pointer" }} role="slider" tabIndex={0}
      aria-label={label} aria-valuemin={0} aria-valuemax={200} aria-valuenow={v}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); setFrom(e.clientX); }}
      onPointerMove={(e) => { if (e.buttons || e.pointerType === "touch") { if (e.currentTarget.hasPointerCapture?.(e.pointerId)) setFrom(e.clientX); } }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); onChange?.(Math.min(200, v + 5)); }
        if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); onChange?.(Math.max(0, v - 5)); }
      }}>
      <b style={{ width: `${v / 2}%` }} />
    </div>
  );
}

/* ───────────────────────── 14 Ses üyesi ───────────────────────── */
export function VoiceMemberMenu({ mode, menu, presence, channels, canMute, canDeafen, canMove, volume, onVolume, onToggleLocalMute,
  screen, onProfile, onMessage, onServerMute, onDeafen, onMove, onDisconnect, onStage, onClose }) {
  const { s, f, locale } = useSvh();
  const reduced = useReducedMotionPref();
  const [moving, setMoving] = useState(false);
  const menuRef = useRef(null);
  const [pos, setPos] = useState(null);
  const user = menu?.user;
  const isSelf = Boolean(menu?.isSelf);
  const current = channels.find((c) => String(c.id) === String(menu?.channelId));
  const others = channels.filter((c) => String(c.id) !== String(menu?.channelId));
  const micOff = Boolean(user?.muted || user?.serverMuted || user?.selfMuted);
  const name = user?.displayName || user?.username || "";
  const tablet = mode === "tablet";
  const pctLabel = formatNumber((Number(volume) || 0) / 100, locale, { style: "percent", maximumFractionDigits: 0 });

  useLayoutEffect(() => {
    if (!tablet) return;
    const el = menuRef.current;
    if (!el) return;
    const W = window.innerWidth, H = window.innerHeight, w = el.offsetWidth, h = el.offsetHeight;
    const left = Math.max(12, Math.min((menu?.x || 12) + 4, W - w - 12));
    let top = (menu?.y || 12) + 10;
    // #14: when it doesn't fit below, keep the menu beside the pressed member (iOS-style shift) instead of flipping to the top edge.
    if (top + h > H - 12) top = Math.max(12, Math.min((menu?.y || H) - Math.round(h * 0.35), H - h - 12));
    setPos({ left, top });
  }, [tablet, menu?.x, menu?.y, moving]);

  const items = moving
    ? [{ t: s.vMoveTo, i: "chevl", onClick: () => setMoving(false), key: "back" }, ...others.map((c) => ({ key: c.id, t: c.name, i: "volume", onClick: () => { onMove?.(c); onClose(); } }))]
    : [
      !isSelf && onToggleLocalMute ? { t: volume <= 0 ? s.vUnmuteForMe : s.vMuteForMe, i: "micoff", onClick: onToggleLocalMute } : null,
      onProfile ? { t: s.vProfile, i: "user", onClick: () => { onProfile(); onClose(); } } : null,
      !isSelf && onMessage ? { t: s.vMessage, i: "msg", onClick: () => { onMessage(); onClose(); } } : null,
      canMute || canDeafen || canMove ? "-" : null,
      // Checked while the server lock is on (Discord: "Server Mute" with a tick).
      canMute ? { t: user?.serverMuted ? s.vServerUnmute : s.vServerMute, i: "micoff", check: Boolean(user?.serverMuted), onClick: () => { onServerMute?.(); onClose(); } } : null,
      canDeafen ? { t: user?.serverDeafened ? s.vUndeafen : s.vDeafen, i: "headoff", check: Boolean(user?.serverDeafened), onClick: () => { onDeafen?.(); onClose(); } } : null,
      canMove && current?.type === "stage" ? { t: user?.stageRole === "speaker" ? s.vAudience : s.vSpeak, i: "mega", onClick: () => { onStage?.(); onClose(); } } : null,
      canMove && others.length ? { t: s.vMove, i: "move", sub: others.map((c) => c.name).join(" · "), onClick: () => setMoving(true) } : null,
      canMove ? "-" : null,
      canMove && !isSelf ? { t: s.vDisconnect, i: "unplug", red: true, onClick: () => { onDisconnect?.(); onClose(); } } : null,
    ].filter(Boolean).filter((it, i, arr) => it !== "-" || (i > 0 && i < arr.length - 1 && arr[i - 1] !== "-"));

  const head = (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "16px 16px 12px" }}>
        <Av user={user} s={46} dot={PRESENCE_DOT[presence] || null} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 17, fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</div>
          <div style={{ fontSize: 13, color: "var(--svh-t3)" }}>{f(micOff ? "vInChannelMuted" : "vInChannel", { channel: current?.name || "" })}</div>
        </div>
      </div>
      {!isSelf && onVolume ? (
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "4px 18px 16px", color: "var(--svh-t2)" }}>
          <I n="volume" s={18} />
          <VolumeSlider value={volume} onChange={onVolume} label={s.vVolume} />
          <span style={{ fontSize: 14, width: 44, textAlign: "right" }}>{pctLabel}</span>
        </div>
      ) : null}
      {!isSelf && screen?.show ? (
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "0 18px 16px", color: "var(--svh-t2)" }}>
          <I n="win" s={18} />
          <VolumeSlider value={screen.value} onChange={screen.onChange} label={s.vScreen} />
          <span style={{ fontSize: 14, width: 44, textAlign: "right" }}>{formatNumber((Number(screen.value) || 0) / 100, locale, { style: "percent", maximumFractionDigits: 0 })}</span>
        </div>
      ) : null}
    </>
  );

  if (!tablet) {
    return (
      <Sheet onClose={onClose} medium h={600} label={name}>
        {head}
        <div className="svh-menu" role="menu" style={{ position: "relative", width: "auto", margin: "0 12px", background: "rgba(255,255,255,.06)", boxShadow: "none", borderRadius: 16 }}>
          <MenuItems items={items} />
        </div>
      </Sheet>
    );
  }
  return (
    <Layer onClose={onClose} z={10060} label={name}>
      <Dim onClick={onClose} style={{ background: "rgba(6,7,12,.25)" }} />
      <PopMotion ref={menuRef} className="svh-menu svh-heavy" role="dialog" aria-label={name}
        style={{ width: 300, padding: 0, left: pos?.left ?? -9999, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden" }}
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }} exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94 }} timing={popT(reduced)}>
        {head}
        <div style={{ height: 0.5, background: "rgba(255,255,255,.1)" }} />
        <div role="menu" style={{ padding: "5px 0" }}><MenuItems items={items} /></div>
      </PopMotion>
    </Layer>
  );
}

/* ───────────────────────── 23 / 24 Basılı tutma ───────────────────────── */
const LIFT_SCALE = Object.freeze({ scale: 1.03 });
/** Blurred dim + the pressed row lifted at its own rect + the menu under (or above) it. */
function LiftMenu({ rect, lift, items, children, onClose, label }) {
  const reduced = useReducedMotionPref();
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  // Opened while a text field (the list search) has the keyboard up: leave the field
  // focused and the keys where they are; taps inside the menu must not blur it.
  const [keepTyping] = useState(() => typeof document !== "undefined" && isTextEntry(document.activeElement));
  const [area, setArea] = useState(() => readVisibleArea());
  useEffect(() => watchVisibleArea(() => {
    setArea((prev) => {
      const next = readVisibleArea();
      return prev && prev.top === next.top && prev.bottom === next.bottom ? prev : next;
    });
  }), []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !rect) return;
    // Below / above the lifted row, never under the status bar, the keyboard or over the
    // row itself; taller than both gaps (the full server menu on an iPhone) = the larger
    // gap with its own scroll. The bottom edge is what is visible (keyboard taken off).
    const inset = safeInsets();
    const h = Math.max(el.offsetHeight, el.scrollHeight);
    setPos(liftMenuPlacement({ rect, W: window.innerWidth, H: area.bottom, h, insetTop: inset.top, insetBottom: area.keyboard ? 0 : inset.bottom }));
  }, [rect, items, area]);
  const keep = keepTyping ? (e) => e.preventDefault() : undefined;
  return (
    <Layer onClose={onClose} z={10060} label={label} keepTyping={keepTyping}>
      <Dim blur onClick={onClose} onMouseDown={keep} style={{ background: "rgba(6,7,12,.38)" }} />
      <PopMotion className="svh-lift svh-heavy" aria-hidden="true"
        style={{ left: rect.x - 6, top: rect.y - 6, width: rect.width + 12, height: rect.height + 12, display: "flex", alignItems: "center", padding: "0 14px" }}
        initial={reduced ? { opacity: 0 } : { scale: 1 }} animate={reduced ? null : LIFT_SCALE} exit={reduced ? { opacity: 0 } : { scale: 1, opacity: 0 }} timing={popT(reduced)}>
        {lift}
      </PopMotion>
      <PopMotion onMouseDown={keep} style={{ position: "absolute", left: pos?.left ?? -9999, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden", transformOrigin: pos?.origin || "top left" }}
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.6 }} exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.85 }} timing={popT(reduced)}>
        <MenuBox menuRef={ref} items={items} style={{ position: "relative", maxHeight: pos?.maxH || undefined, overflowY: pos?.maxH ? "auto" : undefined, overscrollBehavior: "contain" }}>{children}</MenuBox>
      </PopMotion>
    </Layer>
  );
}

/* Long-press item icons (kit set) for the shared server menu model (lib/serverContextMenu.js). */
const LP_ICONS = {
  markRead: "read", bell: "bell", bellOff: "belloff", bellRing: "bell", at: "msg", clock: "clock", invite: "user",
  settings: "gear", channel: "hash", category: "list", event: "cal", rules: "book", profile: "tag", folder: "folder", unfiled: "minus",
  folderPlus: "plus", copyId: "copy", leave: "out", delete: "trash", megaphone: "mega", roles: "users",
};

/**
 * 24: same items as the desktop right-click menu (Dec 2026), each gated by THIS server's
 * permissions; a submenu (mute / notifications / folder) swaps in place with a back row.
 * `on` = { markRead, mute(id), unmute, level(lv), invite, settings, createChannel,
 * createCategory, createEvent, rules, nickname, moveToFolder(fid), newFolder, copyId, leave }.
 */
export function ServerLongPressMenu({ rect, server, unread, mentions = 0, online, folders, onClose, on }) {
  const { s, f, t, locale } = useSvh();
  const [sub, setSub] = useState(null); // submenu parent id
  const model = buildServerMenu({ server, folders, unread, mute: getServerMute(server?.id), platform: "hub" });
  const run = (fn) => () => { onClose(); fn?.(); };
  const hintOf = (e) => {
    if (e.hintText) return e.hintText;
    if (!e.hint) return undefined;
    if (e.hintVars?.until != null) {
      const d = new Date(e.hintVars.until);
      const sameDay = d.toDateString() === new Date().toDateString();
      return t(e.hint, { time: formatDate(d, locale, sameDay ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) });
    }
    return t(e.hint);
  };
  const label = (e) => e.text ?? t(e.label);
  const pick = (parentId, e) => {
    if (parentId === "mute") return on.mute?.(e.value);
    if (parentId === "notifications") return String(e.id || "").startsWith("suppress:") ? on.suppress?.(e.value) : on.level?.(e.value);
    if (parentId === "moveToFolder") return e.value === "new" ? on.newFolder?.() : on.moveToFolder?.(e.value);
    return on[e.id]?.();
  };
  let items;
  const parent = sub ? model.find((e) => e !== "-" && e.id === sub) : null;
  if (parent?.submenu) {
    items = [
      { key: "back", t: label(parent), i: "chevl", onClick: () => setSub(null) },
      ...parent.submenu.map((e, i) => (e === "-" ? "-" : {
        key: e.id || i, t: label(e), i: LP_ICONS[e.icon], check: Boolean(e.checked), disabled: e.disabled,
        onClick: run(() => pick(parent.id, e)),
      })),
    ];
  } else {
    items = model.map((e) => (e === "-" ? "-" : {
      key: e.id,
      t: label(e),
      i: LP_ICONS[e.icon],
      sub: hintOf(e),
      red: Boolean(e.danger),
      disabled: e.disabled,
      onClick: e.submenu ? () => setSub(e.id) : run(() => pick(null, e)),
    }));
  }
  const lift = (
    <div style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", minWidth: 0 }}>
      <Sq server={server} s={40} />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 650, fontSize: 16, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{serverDisplayName(server)}</div>
        <div style={{ fontSize: 13, color: "var(--svh-t3)" }}>{online == null ? f("listMetaNoOnline", { members: server?.memberCount || 1 }) : f("listMeta", { members: server?.memberCount || 1, online })}</div>
      </div>
      {/* Discord: red = mentions only (a plain unread message is the white dot on the row). */}
      {mentions > 0 ? <span className="svh-badge" style={{ marginLeft: "auto", background: "#FF453A", color: "#fff" }}>{mentions > 99 ? "99+" : mentions}</span> : null}
    </div>
  );
  return <LiftMenu rect={rect} lift={lift} items={items} onClose={onClose} label={serverDisplayName(server) || s.server} />;
}

export function FolderLongPressMenu({ rect, folder, count, allMuted, anyUnread, onClose, onRename, onColor, onMarkAllRead, onMuteAll, onUnmuteAll, onUngroup, onDelete }) {
  const { s, f } = useSvh();
  const [colors, setColors] = useState(false);
  const color = getFolderColor(folder?.id);
  const run = (fn) => () => { onClose(); fn?.(); };
  const items = [
    { t: s.rename, i: "pen", onClick: run(onRename) },
    { t: s.folderColor, i: "palette", onClick: () => setColors((v) => !v) },
    { t: s.markAllRead, i: "read", onClick: run(onMarkAllRead), disabled: !anyUnread },
    allMuted ? { t: s.unmuteAll, i: "bell", onClick: run(onUnmuteAll) } : { t: s.muteAll, i: "belloff", onClick: run(onMuteAll) },
    "-",
    { t: s.ungroup, i: "ungroup", sub: s.ungroupSub, onClick: run(onUngroup) },
    { t: s.deleteFolder, i: "trash", red: true, onClick: run(onDelete) },
  ];
  const palette = colors ? (
    <div style={{ display: "flex", gap: 8, padding: "8px 16px 10px", flexWrap: "wrap" }} role="radiogroup" aria-label={s.folderColor}>
      {FOLDER_COLORS.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={color === c} className="svh-tap" data-press-scale="0.9" onClick={() => { onColor?.(c); onClose(); }}
          style={{ width: 26, height: 26, borderRadius: 13, background: c, boxShadow: color === c ? "0 0 0 2px rgba(20,21,32,1), 0 0 0 4px #fff" : "none" }} aria-label={c} />
      ))}
    </div>
  ) : null;
  const lift = (
    <div style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", fontWeight: 650, fontSize: 15 }}>
      <span style={{ color: color || undefined, display: "flex" }}><I n="folder" s={18} /></span>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{folder?.name}</span>
      <span className="svh-badge" style={{ marginLeft: "auto" }}>{f("nServers", { n: count })}</span>
    </div>
  );
  const shown = [...items.slice(0, 2), palette ? { key: "palette", node: palette } : null, ...items.slice(2)].filter(Boolean);
  return <LiftMenu rect={rect} lift={lift} onClose={onClose} label={folder?.name} items={shown} />;
}
