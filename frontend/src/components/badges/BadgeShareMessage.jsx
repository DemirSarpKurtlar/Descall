// Chat card for a shared badge (Rozet kazandın › Paylaş › Sohbete gönder, draft B2): the message
// text is the token `:ds-badge-<id>-<serial>:` (lib/badgeShare.js). The card shows only the badge
// name, tier and serial, and only when the sender really owns that badge with that serial (their
// public badge list); anything else keeps the plain text (`fallback`).
import { useEffect, useState } from "react";
import { useBadgeCopy } from "./SpecialBadge.jsx";
import { ART_BY_ID, SpecialBadgeIcon, tierPalette } from "./specialBadgeArt.jsx";
import { formatSerial, loadUserBadges, userBadgesState } from "../../lib/specialBadges";
import { parseBadgeShare } from "../../lib/badgeShare.js";
import "../../styles/badge-celebration.css";

function ownsShare(data, share) {
  return Boolean(share && data && (data.badges || []).some((b) => b.id === share.id && Number(b.serial) === share.serial));
}

function hexRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

export default function BadgeShareMessage({ text, authorId, fallback = null }) {
  const { t, name, tierLabel } = useBadgeCopy();
  const share = parseBadgeShare(text);
  const [data, setData] = useState(() => (authorId ? userBadgesState(authorId).data : null));
  useEffect(() => {
    if (!share || !authorId || !ART_BY_ID[share.id]) return undefined;
    let live = true;
    loadUserBadges(authorId)
      .then((d) => { if (live) setData(d || null); })
      .catch(() => { /* keep the plain text */ });
    return () => { live = false; };
  }, [authorId, share?.id, share?.serial]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!share || !ART_BY_ID[share.id] || !ownsShare(data, share)) return fallback;
  const palette = tierPalette(share.id);
  const rim = palette?.rim || [];
  const rgb = hexRgb(rim[rim.length > 2 ? 1 : rim.length - 1]) || undefined;
  const badgeName = name(share.id);
  return (
    <div className="bcel-chatcard" style={rgb ? { "--bcc-rgb": rgb } : undefined} data-testid="badge-share-card">
      <span><SpecialBadgeIcon id={share.id} size={54} label={badgeName} /></span>
      <span>
        <b>{t("bcel.chat.title", { name: badgeName })}</b>
        <small>{t("bcel.chat.sub", { tier: tierLabel(share.id), serial: formatSerial(share.serial) })}</small>
      </span>
    </div>
  );
}
