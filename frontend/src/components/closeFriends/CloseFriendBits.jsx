/**
 * Small pieces of the close-friends draft A ("Instagram gibi", docs/design/close-friends/):
 *
 *   <CloseChip userId />            green "Yakın arkadaş" chip next to a name (hover card). Shown
 *                                   only while I can see a close-friends story of that person:
 *                                   the list itself is never sent to anyone, so this is exactly
 *                                   what the green ring already says.
 *   <ClosePill size />              solid green "Yakın arkadaşlar" pill (viewer header, composer)
 *   <CloseLegend />                 "● Yakın arkadaşlar  ● Tüm arkadaşlar" under the desk strip
 *   <CloseFriendsButton />          green "Yakın arkadaşlar" button (Arkadaşlar page header)
 *   <CloseHoverActions user />      hover card: green "Hikâyeyi gör", "Mesaj", "…" menu, the
 *                                   "Seni yakın arkadaşı yaptı" line
 *   closeFriendMenuItem(user, t)    ContextMenu row "Yakın arkadaşlara ekle / çıkar" (green highlight)
 *   <CloseFriendMenuRow user />     the same row for the classic inline-styled row menus
 *   useHasCloseStory(userId)        a live close-friends story of that person is in my feed
 */
import { useState, useRef } from "react";
import { useLocale } from "../../context/LocaleContext";
import ContextMenu from "../ui/ContextMenu.jsx";
import { isCloseStory } from "../../lib/stories/model";
import { muteStories, openStoryViewer, personOf, unmuteStories, useStoryPerson } from "../../lib/stories/store";
import { addToCloseFriends, closeFriendFlagOf, openCloseFriends, removeFromCloseFriends, useCloseFriendFlag } from "../../lib/closeFriends/store";
import { copyText } from "../../lib/copyText";
import { showToast } from "../../lib/toastBus";
import { CfChat, CfCopy, CfDots, CfEyeOff, CfPlay, CfStar, CfUser, StarFill } from "./cfIcons.jsx";
import "../../styles/close-friends.css";

export function useHasCloseStory(userId) {
  const person = useStoryPerson(userId);
  return Boolean(person && !person.muted && (person.stories || []).some(isCloseStory));
}

export function CloseChip({ userId, className = "" }) {
  const { t } = useLocale();
  if (!useHasCloseStory(userId)) return null;
  return (
    <span className={`clf-chip ${className}`.trim()} data-testid="clf-chip">
      <StarFill size={12} />
      {t("clf.chip")}
    </span>
  );
}

export function ClosePill({ size = 12, className = "" }) {
  const { t } = useLocale();
  return (
    <span className={`clf-pill ${className}`.trim()} data-testid="clf-pill">
      <StarFill size={size} />
      {t("clf.title")}
    </span>
  );
}

export function CloseLegend({ className = "" }) {
  const { t } = useLocale();
  return (
    <div className={`clf-legend ${className}`.trim()} data-testid="clf-legend">
      <span><i className="g" aria-hidden="true" />{t("clf.legend.close")}</span>
      <span><i className="r" aria-hidden="true" />{t("clf.legend.all")}</span>
    </div>
  );
}

export function CloseFriendsButton({ className = "" }) {
  const { t } = useLocale();
  return (
    <button type="button" className={`clf-btn grn sm ${className}`.trim()} onClick={() => openCloseFriends()} data-testid="clf-open">
      <StarFill size={14} />
      {t("clf.open")}
    </button>
  );
}

/** ContextMenu item (components/ui/ContextMenu.jsx), or null when the person cannot be listed. */
export function closeFriendMenuItem(user, t) {
  if (!user?.id) return null;
  const f = closeFriendFlagOf(user.id);
  if (!f.canList) return null;
  return {
    id: "close-friend",
    label: f.onList ? t("clf.menu.remove") : t("clf.menu.add"),
    icon: f.onList ? StarFill : CfStar,
    tone: "green",
    onSelect: () => {
      if (f.onList) void removeFromCloseFriends(user);
      else void addToCloseFriends(user);
    },
  };
}

/** Same row for the classic inline-styled menus (DM row menu, server member menu). */
export function CloseFriendMenuRow({ user, onClose, className = "", itemStyle, iconColor = "var(--text-muted)", testPrefix = "sto-menu" }) {
  const { t } = useLocale();
  const f = useCloseFriendFlag(user?.id);
  if (!user?.id || !f.canList) return null;
  return (
    <button
      type="button"
      role="menuitem"
      className={`clf-menu-row ${className}`.trim()}
      style={itemStyle}
      data-testid={`${testPrefix}-close`}
      onClick={() => {
        onClose?.();
        if (f.onList) void removeFromCloseFriends(user);
        else void addToCloseFriends(user);
      }}
    >
      {f.onList ? <StarFill size={14} style={{ color: iconColor }} /> : <CfStar size={14} style={{ color: iconColor }} />}
      {f.onList ? t("clf.menu.remove") : t("clf.menu.add")}
    </button>
  );
}

/**
 * Hover card actions of the draft: [Hikâyeyi gör] [Mesaj] […] and, while a close-friends story
 * of that person is visible to me, the line "Seni yakın arkadaşı yaptı: …". The "…" menu is the
 * draft's: Profili aç, Hikâyeyi aç, Yakın arkadaşlara ekle / çıkar, Hikâyelerini sessize al,
 * ID kopyala. Only for friends (the list holds friends only); nothing for anyone else.
 */
export function CloseHoverActions({ user, onOpenProfile, onMessage, onClose }) {
  const { t } = useLocale();
  const f = useCloseFriendFlag(user?.id);
  const person = useStoryPerson(user?.id);
  const close = useHasCloseStory(user?.id);
  const [menu, setMenu] = useState(null);
  const moreRef = useRef(null);
  if (!user?.id || !f.canList) return null;
  const hasStory = Boolean(person && (person.stories || []).length);
  const open = () => {
    onClose?.();
    openStoryViewer({ userId: user.id });
  };
  const items = () => {
    const p = personOf(user.id);
    const story = Boolean(p && (p.stories || []).length);
    const out = [
      { id: "profile", label: t("clf.hover.profile"), icon: CfUser, onSelect: () => onOpenProfile?.(user) },
    ];
    if (story) out.push({ id: "story-open", label: t("sto.menu.open"), icon: CfPlay, onSelect: open });
    const cf = closeFriendMenuItem(user, t);
    if (cf) out.push(cf);
    if (story) {
      out.push({
        id: "story-mute",
        label: p.muted ? t("sto.menu.unmute") : t("sto.menu.mute"),
        icon: CfEyeOff,
        onSelect: () => (p.muted ? unmuteStories(user.id) : muteStories(user, { icon: CfEyeOff })),
      });
    }
    out.push({
      id: "copy-id",
      label: t("clf.hover.copyId"),
      icon: CfCopy,
      onSelect: () => {
        void copyText(String(user.id)).then(() => showToast(t("clf.hover.copied"), "success"));
      },
    });
    return out;
  };
  return (
    <div className="clf-hc" data-testid="clf-hover">
      <div className="clf-hc-act">
        {hasStory ? (
          <button type="button" className={`clf-btn ${close ? "grn" : "pri"}`} onClick={open} data-testid="clf-hover-see">
            <CfPlay size={14} weight="fill" />
            {t("clf.hover.see")}
          </button>
        ) : null}
        <button type="button" className="clf-btn ghost" onClick={() => onMessage?.(user)} data-testid="clf-hover-msg">
          <CfChat size={15} />
          {t("clf.hover.message")}
        </button>
        <button
          ref={moreRef}
          type="button"
          className="clf-btn ghost icon"
          aria-label={t("clf.hover.more")}
          aria-haspopup="menu"
          aria-expanded={Boolean(menu)}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.right + 8, y: r.top, rect: null });
          }}
          data-testid="clf-hover-more"
        >
          <CfDots size={18} weight="bold" />
        </button>
      </div>
      {close ? (
        <div className="clf-hc-rw">
          <StarFill size={15} />
          <span>{t("clf.hover.line")}</span>
        </div>
      ) : null}
      {menu ? <ContextMenu anchor={menu} items={items()} onClose={() => setMenu(null)} className="clf-hc-menu" /> : null}
    </div>
  );
}
