/**
 * Doğrudan ses linki (owner pick draft A "Davet kartı", docs/design/voice-link/): the voice
 * channel's right-click menu (Sese katıl, Sohbeti aç, Davet et, Ses bağlantısını kopyala with
 * its side menu: Kopyala, Geçerlilik, Kullanım, Sessiz başlat) and the iPhone sheet a long
 * press opens (Sese katıl, Ses bağlantısını paylaş, Davet et, Sessize al).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BellOff,
  Bell,
  ChevronDown,
  ChevronRight,
  Copy,
  Link,
  Lock,
  MessageCircle,
  Settings,
  Trash2,
  UserPlus,
  Volume2,
  Radio,
  Hourglass,
} from "../../ui/Icon.jsx";
import OverlayPortal from "../../ui/OverlayPortal.jsx";
import useModalFocus from "../../../hooks/useModalFocus";
import { useT } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import { copyText } from "../../../lib/copyText";
import { channelDisplayName } from "../../../lib/serverL10n.js";
import { createVoiceLink } from "../../../api/voiceLinks.js";
import { DEFAULT_EXPIRY, EXPIRY_OPTIONS, USES_OPTIONS, displayVoiceLink, expiryLabel, usesLabel } from "../../../lib/voiceLink.js";
import { readVoiceLinkPrefs, writeVoiceLinkPrefs } from "./voiceLinkRoom.js";
import "../../../styles/voice-link.css";

function useLinkMaker({ serverId, channel }) {
  const t = useT();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const make = useCallback(
    async (prefs) => {
      if (!serverId || !channel?.id || busy) return null;
      setBusy(true);
      try {
        const res = await createVoiceLink(serverId, channel.id, prefs);
        return res?.link || null;
      } catch (err) {
        toast(t("vlk.toastFailed"), "error", { subtitle: err?.message || undefined });
        return null;
      } finally {
        setBusy(false);
      }
    },
    [serverId, channel?.id, busy, toast, t]
  );
  return { make, busy };
}

function expiryText(t, seconds) {
  const l = expiryLabel(seconds);
  return t(l.key, l.vars);
}

function usesText(t, uses) {
  const l = usesLabel(uses);
  return t(l.key, l.vars);
}

/** A value with a chevron; a transparent native select over it does the picking (keys, a11y). */
function OptionRow({ label, value, options, format, onChange, id }) {
  return (
    <label className="vlk-opt" htmlFor={id}>
      <span>{label}</span>
      <b>
        {format(value)}
        <ChevronDown size={14} aria-hidden="true" />
      </b>
      <select
        id={id}
        className="vlk-opt-select"
        value={String(value)}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {options.map((o) => (
          <option key={o} value={String(o)}>
            {format(o)}
          </option>
        ))}
      </select>
    </label>
  );
}

function Toggle({ on, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`vlk-tog${on ? " is-on" : ""}`}
      onClick={() => onChange(!on)}
    >
      <i />
    </button>
  );
}

/** The side menu of "Ses bağlantısını kopyala" (portaled, placed next to the parent row). */
function CopySubmenu({ anchorEl, menuEl, serverId, channel, onDone, onHoverInside }) {
  const t = useT();
  const { toast } = useToast();
  const ref = useRef(null);
  const [prefs, setPrefs] = useState(() => readVoiceLinkPrefs());
  const [pos, setPos] = useState({ top: 0, left: 0, ready: false });
  const { make, busy } = useLinkMaker({ serverId, channel });

  useLayoutEffect(() => {
    const a = anchorEl?.getBoundingClientRect?.();
    const m = menuEl?.getBoundingClientRect?.();
    const el = ref.current;
    if (!a || !m || !el) return;
    const w = el.offsetWidth || 266;
    const h = el.offsetHeight || 140;
    const pad = 8;
    let left = m.right + 6;
    if (left + w > window.innerWidth - pad) left = Math.max(pad, m.left - w - 6);
    let top = a.top - 6;
    if (top + h > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - pad - h);
    setPos({ top, left, ready: true });
  }, [anchorEl, menuEl]);

  const update = (patch) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      writeVoiceLinkPrefs(next);
      return next;
    });
  };

  const copy = useCallback(async () => {
    const link = await make(prefs);
    if (!link?.url) return;
    await copyText(link.url);
    const shown = displayVoiceLink(link.url);
    toast(t("vlk.toastCopied"), "success", {
      subtitle: prefs.maxAgeSeconds > 0
        ? t("vlk.toastCopiedSub", { url: shown, expiry: expiryText(t, prefs.maxAgeSeconds) })
        : t("vlk.toastCopiedSubNever", { url: shown }),
    });
    onDone?.();
  }, [make, prefs, toast, t, onDone]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "c" && !window.getSelection?.()?.toString()) {
        e.preventDefault();
        copy();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [copy]);

  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || "");
  return createPortal(
    <div
      ref={ref}
      className="server-channel-menu is-ported vlk-sub"
      role="menu"
      aria-label={t("vlk.menuCopyLink")}
      style={{ top: pos.top, left: pos.left, visibility: pos.ready ? "visible" : "hidden" }}
      onMouseEnter={onHoverInside}
      onContextMenu={(e) => e.preventDefault()}
    >
      <button type="button" role="menuitem" className="server-dropdown-item vlk-copy is-active" onClick={copy} disabled={busy}>
        <Link size={14} aria-hidden="true" />
        <span className="vlk-mi-label">{t("vlk.subCopy")}</span>
        <span className="vlk-kbd">{mac ? "Cmd C" : "Ctrl C"}</span>
      </button>
      <div className="vlk-msep" role="separator" />
      <OptionRow
        id={`vlk-exp-${channel.id}`}
        label={t("vlk.subExpiry")}
        value={prefs.maxAgeSeconds}
        options={EXPIRY_OPTIONS}
        format={(v) => expiryText(t, v)}
        onChange={(v) => update({ maxAgeSeconds: v })}
      />
      <OptionRow
        id={`vlk-use-${channel.id}`}
        label={t("vlk.subUses")}
        value={prefs.maxUses}
        options={USES_OPTIONS}
        format={(v) => usesText(t, v)}
        onChange={(v) => update({ maxUses: v })}
      />
      <div className="vlk-opt">
        <span>{t("vlk.subSilent")}</span>
        <Toggle on={prefs.silent} onChange={(v) => update({ silent: v })} label={t("vlk.subSilent")} />
      </div>
      <p className="vlk-sub-note">{t("vlk.subNote")}</p>
    </div>,
    document.body
  );
}

/**
 * Items of a voice / stage channel's menu (rendered inside ChannelRow's own portaled
 * `.server-channel-menu`). Managers keep Kanal erişimi and Kanalı sil at the end.
 */
export function VoiceChannelMenuItems({
  serverId,
  channel,
  menuRef,
  muted,
  canInvite,
  canManage,
  canAccess,
  onJoin,
  onOpenChat,
  onInvite,
  onToggleMute,
  onEdit,
  onAccess,
  onDelete,
  onClose,
  // Geçici sesli odalar: "Geçici odalar" settings of a voice channel (managers, not on a room).
  onTempSettings = null,
}) {
  const t = useT();
  const { toast } = useToast();
  const copyRowRef = useRef(null);
  const [subOpen, setSubOpen] = useState(false);
  const leaveTimer = useRef(0);
  useEffect(() => () => clearTimeout(leaveTimer.current), []);
  const openSub = () => {
    clearTimeout(leaveTimer.current);
    setSubOpen(true);
  };
  const keepSub = () => clearTimeout(leaveTimer.current);
  const closeSoon = () => {
    clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(() => setSubOpen(false), 260);
  };
  const run = (fn) => () => {
    setSubOpen(false);
    fn?.();
  };
  return (
    <>
      <button type="button" role="menuitem" className="server-dropdown-item" onClick={run(onJoin)} onMouseEnter={closeSoon}>
        {channel.type === "stage" ? <Radio size={14} /> : <Volume2 size={14} />}
        {t("vlk.menuJoin")}
      </button>
      {onOpenChat ? (
        <button type="button" role="menuitem" className="server-dropdown-item" onClick={run(onOpenChat)} onMouseEnter={closeSoon}>
          <MessageCircle size={14} />
          {t("vlk.menuOpenChat")}
        </button>
      ) : null}
      {canInvite ? (
        <>
          <div className="vlk-msep" role="separator" />
          <button type="button" role="menuitem" className="server-dropdown-item" onClick={run(onInvite)} onMouseEnter={closeSoon}>
            <UserPlus size={14} />
            {t("vlk.menuInvite")}
          </button>
          <button
            ref={copyRowRef}
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={subOpen}
            className={`server-dropdown-item vlk-has-sub${subOpen ? " is-open" : ""}`}
            onMouseEnter={openSub}
            onMouseLeave={closeSoon}
            onFocus={openSub}
            onClick={() => setSubOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") {
                e.preventDefault();
                setSubOpen(true);
                requestAnimationFrame(() => document.querySelector(".vlk-sub .vlk-copy")?.focus());
              }
            }}
          >
            <Link size={14} />
            <span className="vlk-mi-label">{t("vlk.menuCopyLink")}</span>
            <ChevronRight size={14} className="vlk-mi-chev" aria-hidden="true" />
          </button>
        </>
      ) : null}
      <div className="vlk-msep" role="separator" />
      <button type="button" role="menuitem" className="server-dropdown-item" onClick={run(onToggleMute)} onMouseEnter={closeSoon}>
        {muted ? <Bell size={14} /> : <BellOff size={14} />}
        {muted ? t("vlk.menuUnmute") : t("vlk.menuMute")}
      </button>
      {canManage ? (
        <button type="button" role="menuitem" className="server-dropdown-item" onClick={run(onEdit)} onMouseEnter={closeSoon}>
          <Settings size={14} />
          {t("vlk.menuEdit")}
        </button>
      ) : null}
      {onTempSettings ? (
        <button type="button" role="menuitem" className="server-dropdown-item" data-testid="channel-menu-temp" onClick={run(onTempSettings)} onMouseEnter={closeSoon}>
          <Hourglass size={14} />
          {t("tvr.menu")}
        </button>
      ) : null}
      <button
        type="button"
        role="menuitem"
        className="server-dropdown-item"
        onMouseEnter={closeSoon}
        onClick={run(async () => {
          await copyText(String(channel.id));
          toast(t("vlk.toastIdCopied"), "success");
          onClose?.();
        })}
      >
        <Copy size={14} />
        {t("vlk.menuCopyId")}
      </button>
      {canAccess || canManage ? <div className="vlk-msep" role="separator" /> : null}
      {canAccess ? (
        <button type="button" role="menuitem" className="server-dropdown-item" onClick={run(onAccess)} onMouseEnter={closeSoon}>
          <Lock size={14} />
          {t("Channel access")}
        </button>
      ) : null}
      {canManage ? (
        <button type="button" role="menuitem" className="server-dropdown-item danger" onClick={run(onDelete)} onMouseEnter={closeSoon}>
          <Trash2 size={14} />
          {t("Delete channel")}
        </button>
      ) : null}
      {subOpen && canInvite ? (
        <CopySubmenu
          anchorEl={copyRowRef.current}
          menuEl={menuRef?.current}
          serverId={serverId}
          channel={channel}
          onHoverInside={keepSub}
          onDone={() => {
            setSubOpen(false);
            onClose?.();
          }}
        />
      ) : null}
    </>
  );
}

/** iPhone: long press on a voice row opens this sheet instead of the dropdown. */
export function VoiceChannelSheet({ serverId, serverName, channel, inVoice = 0, muted, canInvite, onJoin, onInvite, onToggleMute, onClose }) {
  const t = useT();
  const { toast } = useToast();
  const ref = useRef(null);
  const { make, busy } = useLinkMaker({ serverId, channel });
  useModalFocus(true, ref, { allowTextFocus: false, initialFocus: ref });
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const name = channelDisplayName(channel);
  const share = async () => {
    const link = await make({ maxAgeSeconds: DEFAULT_EXPIRY, maxUses: 0, silent: true });
    if (!link?.url) return;
    const text = t("vlk.shareText", { channel: name, server: serverName || "" });
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({ title: name, text, url: link.url });
      } else {
        await copyText(link.url);
        toast(t("vlk.toastCopied"), "success", {
          subtitle: t("vlk.toastCopiedSub", { url: displayVoiceLink(link.url), expiry: expiryText(t, DEFAULT_EXPIRY) }),
        });
      }
    } catch {
      /* share sheet dismissed */
    }
    onClose?.();
  };
  return (
    <OverlayPortal>
      <div className="vlk-sheet-scrim" onClick={onClose} role="presentation">
        <div
          ref={ref}
          className="vlk-sheet"
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={name}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="vlk-grab" aria-hidden="true" />
          <div className="vlk-sheet-head">
            {channel.type === "stage" ? <Radio size={20} aria-hidden="true" /> : <Volume2 size={20} aria-hidden="true" />}
            <div>
              <b>{name}</b>
              <small>{inVoice > 0 ? t("vlk.sheetInVoice", { n: inVoice }) : t("vlk.sheetEmpty")}</small>
            </div>
          </div>
          <div className="vlk-sheet-rows">
            <button type="button" className="vlk-sheet-row" onClick={() => { onClose?.(); onJoin?.(); }}>
              <Volume2 size={18} aria-hidden="true" />
              {t("vlk.menuJoin")}
            </button>
            {canInvite ? (
              <button type="button" className="vlk-sheet-row is-primary" onClick={share} disabled={busy}>
                <Link size={18} aria-hidden="true" />
                {t("vlk.sheetShare")}
              </button>
            ) : null}
            {canInvite ? (
              <button type="button" className="vlk-sheet-row" onClick={() => { onClose?.(); onInvite?.(); }}>
                <UserPlus size={18} aria-hidden="true" />
                {t("vlk.menuInvite")}
              </button>
            ) : null}
            <button type="button" className="vlk-sheet-row" onClick={() => { onToggleMute?.(); onClose?.(); }}>
              {muted ? <Bell size={18} aria-hidden="true" /> : <BellOff size={18} aria-hidden="true" />}
              {muted ? t("vlk.sheetUnmute") : t("vlk.sheetMute")}
            </button>
          </div>
          {canInvite ? <p className="vlk-sheet-foot">{t("vlk.sheetFoot")}</p> : null}
        </div>
      </div>
    </OverlayPortal>
  );
}

