/**
 * Arkadaşlık yıl dönümü, draft A "Sohbet içi anı kartı" (docs/design/friend-anniversary/draft-a.*):
 * the pieces as plain views. Data comes from GET /api/friend-anniversary (lib/friendAnniversaryStore.js);
 * nothing here decides who may see what, the server already did.
 *   AnniversaryChip   "1 yıl" / "1 ay" next to a name (DM list, chat header)
 *   FanPair           the two photos with the gold handshake between them
 *   AnniversaryCard   the card after today's day separator (desktop and phone layout; lazy, AnniversaryCards.jsx)
 *   AnniversarySent   "Deniz yıl dönümünüzü kutladı" row (the Kutla token in the chat)
 *   FriendSinceLine   "19 Aralık 2025'ten beri arkadaşsınız" (hover card, profile)
 */
import { Suspense } from "react";
import { useLocale } from "../../context/LocaleContext";
import { formatDate, formatTime } from "../../i18n/format";
import { Avatar } from "../ui/Avatar";
import { HandHeart, Handshake } from "../ui/Icon";
import { resolveDisplayName } from "../../lib/userProfile";
import { trDative } from "../../lib/trSuffix";
import { elapsedLabel, milestoneLabel, sinceVars } from "../../lib/friendAnniversary";
import { preloadableLazy } from "../../lib/preloadableLazy.js";
import "../../styles/friend-anniversary.css";

const label = (t, x) => (x ? t(x.key, x.vars) : "");

export function AnniversaryChip({ item, className = "", onClick = null }) {
  const { t } = useLocale();
  if (!item?.key) return null;
  const text = label(t, milestoneLabel(item));
  const cls = `fan fan-chip${item.kind === "month" ? " is-month" : ""}${className ? ` ${className}` : ""}`;
  if (onClick) {
    return (
      <button type="button" className={cls} title={t("fan.cardLabel")} onClick={onClick} data-testid="fan-chip">
        {text}
      </button>
    );
  }
  return (
    <span className={cls} title={t("fan.cardLabel")} data-testid="fan-chip">
      {text}
    </span>
  );
}

export function FanPair({ me, peer, size = 54, icon = "handshake" }) {
  const Glyph = icon === "heart" ? HandHeart : Handshake;
  return (
    <div className="fan-pair" style={{ "--s": `${size}px` }} aria-hidden="true">
      <span className="fan-pav"><Avatar user={me} size={size} animate="never" frame={false} /></span>
      <span className="fan-pmid"><Glyph weight="fill" size={Math.round(size * 0.34)} /></span>
      <span className="fan-pav"><Avatar user={peer} size={size} animate="never" frame={false} /></span>
    </div>
  );
}

/** The card lives in AnniversaryCards.jsx (lazy); call this as soon as a card may show. */
const CardChunk = preloadableLazy(() => import("./AnniversaryCards.jsx"));
export const preloadAnniversaryCard = () => CardChunk.preload();

/** The card after today's day separator. It only shows once the anniversary detail has been fetched,
 *  and the chunk is preloaded when the anniversary is known, so the fallback is rarely seen. */
export function AnniversaryCard(props) {
  return (
    <Suspense fallback={null}>
      <CardChunk {...props} />
    </Suspense>
  );
}

/** The Kutla token as its own row: "Deniz yıl dönümünüzü kutladı / Nice yıllara · 18:46". */
export function AnniversarySent({ token, sender, me, peer, timestamp, phone = false }) {
  const { t, locale } = useLocale();
  if (!token) return null;
  const name = resolveDisplayName(sender) || sender?.username || "";
  const year = token.kind === "year";
  // Draft A: the same line on both sides, with the name of whoever pressed Kutla.
  const head = t(year ? "fan.sentYear" : "fan.sentMonth", { name });
  const time = timestamp ? formatTime(timestamp, locale) : "";
  return (
    <div className={`fan-sent-wrap${phone ? " is-phone" : ""}`} data-testid="fan-sent">
      <div className="fan fan-sent" role="note">
        <FanPair me={me} peer={peer} size={34} icon="heart" />
        <div>
          <b>{head}</b>
          <small>{t("fan.wish", { time })}</small>
        </div>
      </div>
    </div>
  );
}

/** "… beri arkadaşsınız" + "1 yıl 1 ay · sıradaki: 2 yıl" (hover) / "· yalnızca ikiniz görürsünüz" (profile). */
export function FriendSinceLine({ detail, variant = "hover" }) {
  const { t, locale } = useLocale();
  if (!detail?.since || !detail.profileLine) return null;
  const sv = sinceVars(detail.since, locale, formatDate);
  const elapsed = label(t, elapsedLabel(detail.elapsed));
  const small = variant === "hover"
    ? t("fan.elapsedNext", { elapsed, next: label(t, milestoneLabel(detail.next)) })
    : t("fan.elapsedPrivate", { elapsed });
  return (
    <div className={`fan fan-since${variant === "hover" ? "" : " is-block"}`} data-testid="fan-since">
      <Handshake size={variant === "hover" ? 20 : 24} />
      <div>
        <b>{t("fan.since", sv)}</b>
        <small>{small}</small>
      </div>
    </div>
  );
}

/** Settings preview names: Turkish dative ("Mert'e"), everyone else gets the plain name. */
export function previewMessageVars(name, locale) {
  return { name, nameDat: locale === "tr" ? trDative(name) : name };
}
