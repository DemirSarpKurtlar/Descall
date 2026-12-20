/**
 * Arkadaşlık yıl dönümü, draft A "Sohbet içi anı kartı" (docs/design/friend-anniversary/draft-a.*):
 * the pieces as plain views. Data comes from GET /api/friend-anniversary (lib/friendAnniversaryStore.js);
 * nothing here decides who may see what, the server already did.
 *   AnniversaryChip   "1 yıl" / "1 ay" next to a name (DM list, chat header)
 *   FanPair           the two photos with the gold handshake between them
 *   AnniversaryCard   the card after today's day separator (desktop and phone layout)
 *   AnniversarySent   "Deniz yıl dönümünüzü kutladı" row (the Kutla token in the chat)
 *   FriendSinceLine   "19 Aralık 2025'ten beri arkadaşsınız" (hover card, profile)
 */
import { memo } from "react";
import { useLocale } from "../../context/LocaleContext";
import { formatDate, formatNumber, formatTime } from "../../i18n/format";
import { Avatar } from "../ui/Avatar";
import { CirclesThree, HandHeart, Handshake, MoreHorizontal, Quotes } from "../ui/Icon";
import { resolveDisplayName } from "../../lib/userProfile";
import { trDative } from "../../lib/trSuffix";
import { elapsedLabel, milestoneLabel, sinceVars, voiceValue } from "../../lib/friendAnniversary";
import { CONFETTI_MARKUP } from "./confetti.js";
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

function firstKindText(t, kind) {
  switch (kind) {
    case "photo": return t("fan.firstPhoto");
    case "video": return t("fan.firstVideo");
    case "voice": return t("fan.firstVoice");
    case "poke": return t("fan.firstPoke");
    case "file": return t("fan.firstFile");
    default: return "";
  }
}

/** Card copy (pure; selftest renders it). */
export function cardCopy({ t, locale, detail, me, peer, phone = false }) {
  const card = detail?.today;
  if (!card) return null;
  const peerName = resolveDisplayName(peer) || peer?.username || "";
  const sv = sinceVars(detail.since, locale, formatDate);
  const big = label(t, milestoneLabel(card));
  const title = t(card.kind === "year" ? "fan.cardTitleYear" : "fan.cardTitleMonth", { name: peerName, n: card.n });
  const since = t(phone ? "fan.sinceShort" : "fan.since", sv);
  let stats = null;
  if (card.stats) {
    const s = card.stats;
    stats = [
      { id: "messages", value: formatNumber(s.messages, locale), label: t("fan.statMessages") },
      { id: "voice", value: label(t, voiceValue(s.voiceSeconds, { short: phone })), label: t(phone ? "fan.statVoiceShort" : "fan.statVoice") },
      { id: "streak", value: t("fan.days", { n: s.longestStreak }), label: t(phone ? "fan.statStreakShort" : "fan.statStreak") },
    ];
    if (!phone) stats.push({ id: "servers", value: formatNumber(s.sharedServers, locale), label: t("fan.statServers") });
  }
  let first = null;
  if (card.first && card.first.kind !== "empty") {
    const f = card.first;
    const who = f.fromId && me?.id && String(f.fromId) === String(me.id) ? resolveDisplayName(me) || me?.username || "" : peerName;
    const at = f.at ? `${formatDate(f.at, locale, { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" })} ${formatTime(f.at, locale, { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" })}` : "";
    first = {
      head: phone ? t("fan.firstTitleShort") : t("fan.firstTitle", { name: who, date: at }),
      text: f.kind === "text" ? f.text : firstKindText(t, f.kind),
      isKind: f.kind !== "text",
    };
  }
  return { big, title, since, stats, first };
}

export const AnniversaryCard = memo(function AnniversaryCard({ detail, me, peer, phone = false, busy = false, onCelebrate, onShare, onMore }) {
  const { t, locale } = useLocale();
  const card = detail?.today;
  const copy = cardCopy({ t, locale, detail, me, peer, phone });
  if (!card || !copy) return null;
  const celebrated = Boolean(card.celebrated);
  return (
    <section className={`fan fan-card${phone ? " is-phone" : ""}`} aria-label={t("fan.cardLabel")} data-testid="fan-card">
      {!phone ? (
        <svg className="fan-cf" width="640" height="200" viewBox="0 0 640 200" aria-hidden="true" dangerouslySetInnerHTML={{ __html: CONFETTI_MARKUP }} />
      ) : null}
      <div className="fan-tp">
        <FanPair me={me} peer={peer} size={phone ? 40 : 54} />
        <div className="fan-tp-text">
          <div className="fan-big">{copy.big}</div>
          {!phone ? (
            <>
              <h3 className="fan-h3">{copy.title}</h3>
              <div className="fan-s">{copy.since}</div>
            </>
          ) : null}
        </div>
      </div>
      {phone ? (
        <>
          <h3 className="fan-h3">{copy.title}</h3>
          <div className="fan-s">{copy.since}</div>
        </>
      ) : null}
      {copy.stats ? (
        <div className="fan-stats">
          {copy.stats.map((s) => (
            <div key={s.id} className="fan-stat" data-stat={s.id}>
              <b>{s.value}</b>
              <small>{s.label}</small>
            </div>
          ))}
        </div>
      ) : null}
      {copy.first ? (
        <div className="fan-first">
          <Quotes weight="fill" size={phone ? 17 : 19} />
          <div className="fan-first-t">
            <b>{copy.first.head}</b>
            <p className={copy.first.isKind ? "is-kind" : undefined}>{copy.first.text}</p>
          </div>
        </div>
      ) : null}
      <div className="fan-ac">
        <button
          type="button"
          className={`fan-btn is-gold${phone ? " is-grow" : ""}`}
          disabled={celebrated || busy}
          aria-pressed={celebrated}
          onClick={onCelebrate}
          data-testid="fan-celebrate"
        >
          {!phone ? <HandHeart size={17} /> : null}
          {celebrated ? t("fan.celebrated") : t("fan.celebrate")}
        </button>
        <button type="button" className={`fan-btn${phone ? " is-grow" : ""}`} onClick={onShare} data-testid="fan-share">
          <CirclesThree size={17} />
          {phone ? t("fan.shareShort") : t("fan.share")}
        </button>
        {!phone ? (
          <button type="button" className="fan-btn is-icon" aria-label={t("fan.more")} title={t("fan.more")} aria-haspopup="menu" onClick={onMore} data-testid="fan-more">
            <MoreHorizontal size={19} />
          </button>
        ) : null}
      </div>
    </section>
  );
});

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
