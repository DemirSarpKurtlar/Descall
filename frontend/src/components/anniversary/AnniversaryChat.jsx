/**
 * ChatPanel glue for the friend anniversary (draft A) in a 1:1 DM with a friend:
 *   chip   "1 yıl" next to the peer's name in the chat header
 *   card   the anniversary card MessageList draws right after today's day separator
 *   menu   the card's "..." menu (Bugün gizle / Yıl dönümü ayarları)
 * Kutla sends `:ds-anniv-<key>:` through the normal DM send (ChatPanel onSendMessage), the chat
 * then shows it as the "kutladı" row (MessageList + AnniversarySent).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLocale } from "../../context/LocaleContext";
import ContextMenu from "../ui/ContextMenu.jsx";
import { EyeOff, Settings } from "../ui/Icon";
import { celebrateToken } from "../../lib/friendAnniversary";
import {
  hideAnniversaryCard,
  isAnniversaryCardHidden,
  refreshFriendAnniversary,
  requestAnniversarySettingsFocus,
  useAnniversaries,
  useAnniversaryToday,
  useFriendAnniversary,
} from "../../lib/friendAnniversaryStore";
import { AnniversaryCard, AnniversaryChip, preloadAnniversaryCard } from "./AnniversaryParts.jsx";

export function openAnniversaryStory(detail, peerId) {
  if (typeof window === "undefined" || !detail?.today) return;
  window.dispatchEvent(new CustomEvent("descall:story-share", {
    detail: { kind: "anniversary", peerId: String(peerId), key: detail.today.key, since: detail.since, day: detail.day },
  }));
}

export function useAnniversaryChat({ peer, me, friends, isMobile = false, onSendMessage }) {
  const { t } = useLocale();
  const navigate = useNavigate();
  const peerId = peer?.id ? String(peer.id) : null;
  const meId = me?.id ? String(me.id) : null;
  const isFriend = Boolean(peerId && peerId !== meId && (friends || []).some((f) => f && String(f.id) === peerId));
  const item = useAnniversaryToday(isFriend ? peerId : null);
  const detail = useFriendAnniversary(isFriend ? peerId : null, { enabled: Boolean(item) });
  const hasItem = Boolean(item);
  // The card code loads while the detail is fetched, so it is ready when the detail lands.
  useEffect(() => { if (hasItem) preloadAnniversaryCard(); }, [hasItem]);
  const snap = useAnniversaries();
  const [sent, setSent] = useState(null); // key sent from this view (optimistic "Kutladın")
  const [menu, setMenu] = useState(null);

  const day = detail?.day || snap.day;
  const hidden = Boolean(peerId && day && isAnniversaryCardHidden(peerId, day));

  const celebrate = useCallback(() => {
    const key = detail?.today?.key;
    const token = celebrateToken(key);
    if (!token || !onSendMessage) return;
    setSent(key);
    onSendMessage(token);
    // The server sees the row a moment later; ask again so "Kutladın" sticks after a reload too.
    setTimeout(() => { void refreshFriendAnniversary(peerId, { fresh: true }); }, 1500);
  }, [detail?.today?.key, onSendMessage, peerId]);

  const share = useCallback(() => openAnniversaryStory(detail, peerId), [detail, peerId]);

  const openMenu = useCallback((e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const keyboard = e.detail === 0;
    setMenu({ anchor: keyboard ? { x: r.left, y: r.bottom, rect: r } : { x: e.clientX, y: e.clientY } });
  }, []);

  const menuItems = useMemo(() => [
    { id: "hide", label: t("fan.hideToday"), icon: EyeOff, onSelect: () => hideAnniversaryCard(peerId, day) },
    { id: "settings", label: t("fan.openSettings"), icon: Settings, onSelect: () => { requestAnniversarySettingsFocus(); navigate("/settings/notifications"); } },
  ], [t, peerId, day, navigate]);

  const chip = isFriend && item ? <AnniversaryChip item={item} className={isMobile ? "is-end" : ""} /> : null;

  let card = null;
  if (isFriend && detail?.today && !hidden && item) {
    const shown = sent && sent === detail.today.key ? { ...detail, today: { ...detail.today, celebrated: true } } : detail;
    card = (
      <AnniversaryCard
        key={`fan-${peerId}-${detail.today.key}`}
        detail={shown}
        me={me}
        peer={peer}
        phone={isMobile}
        onCelebrate={celebrate}
        onShare={share}
        onMore={openMenu}
      />
    );
  }

  const overlay = menu ? (
    <ContextMenu anchor={menu.anchor} items={menuItems} ariaLabel={t("fan.cardLabel")} onClose={() => setMenu(null)} />
  ) : null;

  return { chip, card, overlay, detail, item };
}
