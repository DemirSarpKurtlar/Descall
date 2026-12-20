/**
 * Arkadaşlık yıl dönümü, draft A: the anniversary card itself (AnniversaryCard + its copy and the
 * confetti). Loaded on demand by AnniversaryParts.jsx (preloaded as soon as a friend's anniversary
 * is known), so the App chunk carries only the chip, pair, sent row and since line.
 */
import { memo } from "react";
import { useLocale } from "../../context/LocaleContext";
import { formatDate, formatNumber, formatTime } from "../../i18n/format";
import { CirclesThree, HandHeart, MoreHorizontal, Quotes } from "../ui/Icon";
import { resolveDisplayName } from "../../lib/userProfile";
import { milestoneLabel, sinceVars, voiceValue } from "../../lib/friendAnniversary";
import { CONFETTI_MARKUP } from "./confetti.js";
import { FanPair } from "./AnniversaryParts.jsx";
import "../../styles/friend-anniversary-card.css";

const label = (t, x) => (x ? t(x.key, x.vars) : "");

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

const AnniversaryCard = memo(function AnniversaryCard({ detail, me, peer, phone = false, busy = false, onCelebrate, onShare, onMore }) {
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

export default AnniversaryCard;
