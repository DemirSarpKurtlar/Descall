/**
 * Bottom-left user + voice panel of the new desktop navigation (draft A,
 * docs/design/desktop-nav/draft-a.*: .uvp, .vrow, .me). Render only: every state and
 * handler stays in UserVoicePanel.jsx, which renders these while html.desknav is on.
 *
 * Voice row (in voice): 30 px green tile with signal bars, "Sese bağlı" + "<room> · 32 ms",
 * screen share and the red hang-up button. Me row: 36 px avatar with the status dot (opens
 * the status menu), name + status, mic, headphones and settings as 32 px icon buttons.
 * The device menus open from right click, a touch long press (tablets) or the small
 * chevron that shows on hover / keyboard focus.
 */
import { useMemo } from "react";
import { ChevronUp, Gamepad2, Lock, Settings } from "../../ui/Icon.jsx";
import { Avatar } from "../../ui/Avatar";
import { useT } from "../../../context/LocaleContext";
import { touchLongPressHandlers } from "../../../lib/touchLongPress.js";
import StoryRing, { OwnStoryAddLine, OwnStoryPlusButton } from "../../stories/StoryRing.jsx";

/** Same lock as UserVoicePanel's VoiceLockBadge (no import back into that file). */
function LockBadge() {
  return (
    <span className="uvp-lock" aria-hidden="true">
      <Lock size={9} weight="fill" />
    </span>
  );
}

/** Signal bars of the draft (stroke glyph), coloured by the link tone. */
function SignalGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 19v-3" />
      <path d="M9.6 19v-6" />
      <path d="M14.2 19v-9" />
      <path d="M18.8 19V7" />
    </svg>
  );
}

function ShareGlyph() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="12.4" rx="2" />
      <path d="M8 20.2h8M12 16.4v3.8" />
      <path d="M12 13V7.6M9.6 10l2.4-2.4 2.4 2.4" />
    </svg>
  );
}

function HangGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.3 14.2c4.9-4.6 12.5-4.6 17.4 0l-2 2.6-3.3-1.3-.3-2.5a10.5 10.5 0 0 0-6.2 0l-.3 2.5-3.3 1.3z" />
    </svg>
  );
}

export function DeskVoiceRow({ connecting, tone, ping, roomLabel, onOpenRoom, sharing, canShare, onShare, onLeave }) {
  const t = useT();
  const shareLabel = sharing ? t("uvp.stopShare") : t("uvp.share");
  return (
    <div className="uvp-dvrow">
      <span
        className={`uvp-dv-ic tone-${connecting ? "warn" : tone}${connecting ? " is-connecting" : ""}`}
        title={ping != null ? t("uvp.pingTitle", { ms: ping }) : undefined}
      >
        <SignalGlyph />
      </span>
      <button type="button" className="uvp-dv-tx" onClick={onOpenRoom} title={roomLabel}>
        <b className={connecting ? "is-connecting" : undefined}>{connecting ? t("uvp.connecting") : t("dnavm.uvpConnected")}</b>
        <small>
          <span className="uvp-room-name">{roomLabel}</span>
          {ping != null ? <span className="uvp-dv-ping"> · {ping} ms</span> : null}
        </small>
      </button>
      <button
        type="button"
        className={`uvp-ibtn${sharing ? " is-on" : ""}`}
        onClick={onShare}
        disabled={!canShare}
        aria-pressed={sharing}
        aria-label={shareLabel}
        title={shareLabel}
      >
        <ShareGlyph />
      </button>
      <button type="button" className="uvp-ibtn is-hang" onClick={onLeave} aria-label={t("Disconnect")} title={t("Disconnect")}>
        <HangGlyph />
      </button>
    </div>
  );
}

/** Mic / headphones: one 32 px button; right click, long press or the chevron pick the device. */
function DeviceButton({ anchorRef, off, locked, lockTip, open, icon, label, menuLabel, shortcut, onToggle, onMenu }) {
  const tip = locked && lockTip ? lockTip : shortcut ? `${label} (${shortcut})` : label;
  const press = useMemo(() => touchLongPressHandlers(() => onMenu?.()), [onMenu]);
  return (
    <div
      ref={anchorRef}
      className={`uvp-dbtn${off ? " is-off" : ""}${locked ? " is-locked" : ""}${open ? " is-open" : ""}`}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu?.();
      }}
    >
      <button
        type="button"
        className="uvp-ibtn"
        aria-pressed={off}
        aria-label={locked && lockTip ? `${label}. ${lockTip}` : label}
        title={tip}
        onClick={onToggle}
        {...press}
      >
        {icon}
        {locked ? <LockBadge /> : null}
      </button>
      <button
        type="button"
        className="uvp-dbtn-chev"
        aria-label={menuLabel}
        title={menuLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onMenu}
      >
        <ChevronUp size={9} strokeWidth={3} aria-hidden />
      </button>
    </div>
  );
}

export function DeskMeRow({ avatarRef, onOpenStatus, displayName, user, avatarUrl, statusKey, sub, mic, out, onOpenSettings, ownStoryAdd = false }) {
  const t = useT();
  return (
    <div className="uvp-me">
      <button
        type="button"
        ref={avatarRef}
        data-uvp-avatar=""
        className="uvp-avatar"
        onClick={onOpenStatus}
        aria-haspopup="menu"
        aria-label={`${displayName}, ${t("change status")}`}
      >
        <StoryRing userId={user?.id} size={36} own passive>
          <Avatar name={displayName} size={36} user={user} imageUrl={avatarUrl} animate="always" loading="eager" />
        </StoryRing>
        <span className={`uvp-status-dot status-${statusKey}`} />
      </button>
      <div className="uvp-me-tx">
        <b>{displayName}</b>
        {ownStoryAdd ? <small><OwnStoryAddLine meId={user?.id} /></small> : sub.text ? (
          <small title={sub.title || sub.text}>
            {sub.hasGame ? <Gamepad2 size={12} strokeWidth={2} aria-hidden /> : null}
            <span>{sub.text}</span>
          </small>
        ) : null}
      </div>
      <OwnStoryPlusButton meId={user?.id} />
      <DeviceButton {...mic} />
      <DeviceButton {...out} />
      <button type="button" className="uvp-ibtn" onClick={onOpenSettings} aria-label={t("settings.title")} title={t("settings.title")}>
        <Settings size={18} strokeWidth={1.9} />
      </button>
    </div>
  );
}
