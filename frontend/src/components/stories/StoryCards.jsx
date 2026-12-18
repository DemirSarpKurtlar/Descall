/**
 * What a story shows (draft B "İçerik türleri"): photo / video with the caption, text on its
 * colour, the streak card (the 4.5.7 card without QR), the badge card and "Şu an" (song /
 * game). The viewer, its side cards and the composer's canvas all draw through StoryContent,
 * so a story looks the same while it is made and while it is watched. Sizes are cqw / cqh of
 * the story (the parent is a size container).
 */
import { useEffect, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { formatDate, upper } from "../../i18n/format";
import { trLocative } from "../../lib/trSuffix.js";
import { TIERS as STREAK_TIERS, tierFor as streakTierIndex } from "../../lib/dmStreakModel.js";
import { streakChips, badgeLook, storySerial } from "../../lib/storyShare.js";
import { ART_BY_ID } from "../badges/specialBadgeArt.jsx";
import { SpecialBadgeIcon } from "../badges/specialBadgeArt.jsx";
import { useBadgeCopy } from "../badges/SpecialBadge.jsx";
import { StreakFlame } from "../streaks/StreakIcons.jsx";
import Avatar from "../ui/Avatar.jsx";
import { motionReduced } from "../../lib/listMotion.js";
import { inkOn, normalizeCaption, normalizeTextPos, textBg, textFont, captionColor, fmtClock } from "../../lib/stories/viewerModel.js";
import { IcFilm, IcText, IcMusic, IcGame, IcChat } from "./storyIcons.jsx";
import MediaFrame from "./layers/MediaFrame.jsx";
import StoryLayers from "./layers/StoryLayers.jsx";

/** Story editor (draft A): the story carries layers (then the old caption / centred text is not drawn). */
const hasLayers = (body) => Array.isArray(body?.layers) && body.layers.length > 0;

const nameOf = (u) => String(u?.displayName || u?.display_name || u?.username || "").trim();

/** The caption sticker (label = solid colour, plain = dark glass). */
export function StoryCaption({ caption, style: extra = null, className = "" }) {
  const c = normalizeCaption(caption);
  if (!c) return null;
  const hex = captionColor(c.color).hex;
  const style = c.style === "label"
    ? { background: hex, color: inkOn(hex) }
    : c.style === "accent"
      ? { color: hex, "--cap-glow": inkOn(hex) === "#ffffff" ? "rgba(255,255,255,.55)" : "rgba(0,0,0,.55)" }
      : { color: hex };
  return (
    <div
      className={`stv-cap${c.style === "label" ? "" : ` ${c.style}`}${className ? ` ${className}` : ""}`}
      style={{
        left: `${c.x * 100}%`,
        top: `${c.y * 100}%`,
        transform: `translate(-50%, -50%) rotate(${c.rotation}deg) scale(${c.scale})`,
        ...style,
        ...(extra || {}),
      }}
    >
      {c.text}
    </div>
  );
}

function VideoChip({ video }) {
  const [clock, setClock] = useState({ cur: 0, total: 0 });
  useEffect(() => {
    const el = video;
    if (!el) return undefined;
    const tick = () => setClock({ cur: (el.currentTime || 0) * 1000, total: Number.isFinite(el.duration) ? el.duration * 1000 : 0 });
    tick();
    el.addEventListener("timeupdate", tick);
    el.addEventListener("loadedmetadata", tick);
    return () => {
      el.removeEventListener("timeupdate", tick);
      el.removeEventListener("loadedmetadata", tick);
    };
  }, [video]);
  if (!clock.total) return null;
  return (
    <div className="stv-vchip">
      <IcFilm weight="fill" />
      <span>{`${fmtClock(clock.cur)} / ${fmtClock(clock.total)}`}</span>
    </div>
  );
}

function MediaStory({ story, mediaRef, muted, onReady, onError, showChip, still }) {
  const [videoEl, setVideoEl] = useState(null);
  const setVideo = (el) => {
    setVideoEl(el);
    if (typeof mediaRef === "function") mediaRef(el);
    else if (mediaRef) mediaRef.current = el;
  };
  const body = story?.body || {};
  const caption = hasLayers(body) ? null : body.caption || null;
  const src = story?.mediaUrl || "";
  const poster = story?.thumbUrl || undefined;
  const video = story.kind === "video" && !still;
  return (
    <>
      <MediaFrame
        kind={story.kind}
        src={src}
        poster={poster}
        edit={body.media || null}
        mediaRef={video ? setVideo : null}
        muted={muted}
        onReady={onReady}
        onError={onError}
        still={still}
      />
      {video && showChip ? <VideoChip video={videoEl} /> : null}
      <StoryCaption caption={caption} />
    </>
  );
}

function textSize(text) {
  const n = String(text || "").length;
  if (n > 140) return " xlong";
  if (n > 70) return " long";
  return "";
}

/** Position of the text box of a text story (centre x / y, rotation, scale); the composer uses the same. */
export function textPosStyle(pos) {
  const p = normalizeTextPos(pos);
  return { left: `${p.x * 100}%`, top: `${p.y * 100}%`, transform: `translate(-50%, -50%) rotate(${p.rotation}deg) scale(${p.scale})` };
}

export function TextStory({ body, t, children = null }) {
  const bg = textBg(body?.bg);
  // A story made in the editor (layers) is the person's own design: no "Aa Yazı" mark on it,
  // it read as a leftover empty text box (Instagram shows none either). Old text stories keep it.
  const layered = hasLayers(body);
  return (
    <div className="stv-c stv-c-text" style={{ background: bg.css }}>
      {children || layered ? children : (
        <div className="stv-tbox" style={textPosStyle(body?.pos)}>
          <div className={`stv-tq f-${textFont(body?.font)}${textSize(body?.text)}`}>{String(body?.text || "")}</div>
        </div>
      )}
      {layered || children ? null : (
        <div className="stv-tsig">
          <IcText />
          <span>{t("stov.textSig")}</span>
        </div>
      )}
    </div>
  );
}

function dayOf(ymd) {
  const s = String(ymd || "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(`${s}T12:00:00Z`);
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t) : null;
}

export function StreakStory({ body, owner, t, locale, still = false }) {
  const count = Math.max(0, Math.floor(Number(body?.count) || 0));
  const byKey = typeof body?.tier === "string" ? STREAK_TIERS.findIndex((x) => x.key === body.tier) : -1;
  const tierIdx = byKey >= 0
    ? byKey
    : body?.tier != null && Number.isFinite(Number(body.tier))
      ? Math.max(0, Math.min(STREAK_TIERS.length - 1, Number(body.tier)))
      : streakTierIndex(count);
  const tier = STREAK_TIERS[tierIdx] || STREAK_TIERS[0];
  const peer = body?.peer || { id: body?.peerId };
  const started = dayOf(body?.startedOn);
  const date = started ? formatDate(started, locale, { day: "numeric", month: "long", timeZone: "UTC" }) : "";
  const dateAbl = locale === "tr" && date ? `${trLocative(date)}n` : date;
  const chips = streakChips(count);
  // A GIF avatar plays while the story plays (its first frame is often dark); still / thumb
  // mode and Reduce Motion (system or html.reduce-motion) hold the first frame.
  const anim = still || motionReduced() ? "never" : "always";
  return (
    <div className="stv-c stv-c-card stv-c-streak">
      <div className="stv-k">{upper(t("sts.cardLabel"), locale)}</div>
      <div className="stv-ringrow">
        <div className="stv-cav l"><Avatar user={owner} name={nameOf(owner)} size={64} frame={false} animate={anim} /></div>
        <div className="stv-fl"><StreakFlame tier={tierIdx} size={96} /></div>
        <div className="stv-cav r"><Avatar user={peer} name={nameOf(peer)} size={64} frame={false} animate={anim} /></div>
      </div>
      <div className="stv-n">{count}</div>
      <div className="stv-names">{t("sts.cardNames", { a: nameOf(owner), b: nameOf(peer) })}</div>
      {date ? <div className="stv-csub">{t("sts.cardSince", { date, dateAbl })}</div> : null}
      <div className="stv-chips" aria-hidden="true">
        {chips.map((c) => <span key={c.m} className={c.lit ? "on" : ""}>{c.m}</span>)}
      </div>
      <div className="stv-tier">
        <StreakFlame tier={tierIdx} size={14} />
        <span>{t("stov.card.tierLine", { tier: t(`dms.tier.${tier.key}`), n: tierIdx })}</span>
      </div>
    </div>
  );
}

const RAY = { efsanevi: "rgba(255,211,107,.13)", tekil: "rgba(255,196,239,.14)", epik: "rgba(201,164,255,.13)", nadir: "rgba(159,194,255,.13)" };

export function BadgeStory({ body, story, t, locale }) {
  const copy = useBadgeCopy();
  const id = String(body?.badgeId || "");
  const tier = ART_BY_ID[id]?.tier || body?.tier || "nadir";
  const look = badgeLook(tier);
  const name = body?.name && !ART_BY_ID[id] ? String(body.name) : copy.name(id);
  const granted = body?.grantedAt ? Date.parse(body.grantedAt) : NaN;
  const createdAt = Date.parse(story?.createdAt || "") || Date.now();
  const fresh = Number.isFinite(granted) && createdAt - granted < 14 * 864e5;
  const holders = Number(body?.holders) || 0;
  const serial = Number(body?.serial) > 0 ? storySerial(body.serial) : "";
  const serialLine = serial && holders > 0 ? t("stov.card.serialOf", { serial, n: holders }) : serial;
  const desc = copy.desc(id);
  const date = Number.isFinite(granted) ? formatDate(granted, locale, { day: "numeric", month: "long", year: "numeric" }) : "";
  const sub = [desc, date].filter(Boolean).join(" · ");
  return (
    <div
      className={`stv-c stv-c-card stv-c-badge t-${tier}`}
      style={{ "--ray": RAY[tier] || RAY.nadir, "--rib-a": look.ribbon[0], "--rib-b": look.ribbon[1], "--rib-ink": look.ribbonInk, "--ser": look.back, "--glow": `${look.glow}59` }}
    >
      <div className="stv-rays" />
      <div className="stv-k gold" style={{ color: look.ray }}>{upper(t(fresh ? "stov.card.badgeNew" : "stov.card.badge"), locale)}</div>
      <div className="stv-bd"><SpecialBadgeIcon id={id} size={160} /></div>
      <div className="stv-bn">{name}</div>
      <div className="stv-rib">{upper(copy.tierLabel(id || tier), locale)}</div>
      {serialLine ? <div className="stv-ser">{serialLine}</div> : null}
      {sub ? <div className="stv-csub">{sub}</div> : null}
    </div>
  );
}

function playedFor(startedAt, at, t) {
  const s = Date.parse(startedAt || "");
  if (!Number.isFinite(s)) return "";
  const min = Math.floor(Math.max(0, (at || Date.now()) - s) / 60000);
  if (min < 1) return "";
  const h = Math.floor(min / 60);
  return h > 0 ? t("dms.dur.hm", { h, m: min % 60 }) : t("dms.dur.m", { m: min });
}

const EQ = [38, 70, 52, 92, 60, 80, 44, 66, 30, 74];

export function NowStory({ body, story, t, locale, onAsk = null, own = false }) {
  const game = body?.type === "game";
  const at = Date.parse(story?.createdAt || "") || Date.now();
  const played = game ? playedFor(body?.startedAt, at, t) : "";
  const line = game ? [played, body?.subtitle].filter(Boolean).join(" · ") : String(body?.subtitle || "");
  const Icon = game ? IcGame : IcMusic;
  return (
    <div className={`stv-c stv-c-card stv-c-now${game ? " game" : ""}`}>
      <div className="stv-now-bg" />
      <div className="stv-k">{upper(t(game ? "stov.card.nowGame" : "stov.card.nowMusic"), locale)}</div>
      <div className="stv-cover"><Icon weight="fill" /></div>
      <div className="stv-song">{String(body?.title || "")}</div>
      {line ? <div className="stv-art">{line}</div> : null}
      {!game ? (
        <div className="stv-eq" aria-hidden="true">
          {EQ.map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}
        </div>
      ) : null}
      {!own && onAsk ? (
        <button
          type="button"
          className="stv-act-chip"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onAsk(t(game ? "stov.card.askGame" : "stov.card.askMusic"));
          }}
        >
          <IcChat weight="fill" />
          <span>{t(game ? "stov.card.askGame" : "stov.card.askMusic")}</span>
        </button>
      ) : null}
    </div>
  );
}

/**
 * One story. owner = the author ({ id, username, displayName, avatarUrl }).
 * mediaRef gets the <video>; onReady fires once the picture / first frame is there.
 */
export function StoryContent({ story, owner, mediaRef = null, muted = true, onReady, onError, showChip = true, still = false, onAsk = null, own = false, noLayers = false }) {
  const base = <StoryBase story={story} owner={owner} mediaRef={mediaRef} muted={muted} onReady={onReady} onError={onError} showChip={showChip} still={still} onAsk={onAsk} own={own} />;
  if (noLayers || !hasLayers(story?.body)) return base;
  return (
    <>
      {base}
      <StoryLayers layers={story.body.layers} story={story} owner={owner} />
    </>
  );
}

function StoryBase({ story, owner, mediaRef, muted, onReady, onError, showChip, still, onAsk, own }) {
  const { t, locale } = useLocale();
  const readyOnce = useRef(false);
  useEffect(() => {
    readyOnce.current = false;
  }, [story?.id]);
  useEffect(() => {
    // Cards and text have nothing to load.
    if (story && !["photo", "video"].includes(story.kind) && onReady && !readyOnce.current) {
      readyOnce.current = true;
      onReady();
    }
  }, [story, onReady]);
  if (!story) return null;
  const body = story.body || {};
  switch (story.kind) {
    case "photo":
    case "video":
      return (
        <div className="stv-c">
          <MediaStory story={story} mediaRef={mediaRef} muted={muted} onReady={onReady} onError={onError} showChip={showChip} still={still} />
        </div>
      );
    case "text":
      return <TextStory body={body} t={t} />;
    case "streak":
      return <StreakStory body={body} owner={owner} t={t} locale={locale} still={still} />;
    case "badge":
      return <BadgeStory body={body} story={story} t={t} locale={locale} />;
    case "now":
      return <NowStory body={body} story={story} t={t} locale={locale} onAsk={onAsk} own={own} />;
    default:
      return <div className="stv-c" style={{ background: "#11131c" }} />;
  }
}

/**
 * The blurred colour behind the desktop viewer. Photo / video: the picture itself (the theme
 * dim lies over it). Every card kind (text, streak, badge, now) and a picture that is not
 * there yet: the app theme's own window colours (story-viewer.css .stv-bg-theme), never a
 * colour of the card, so the window around a story matches the theme the person picked.
 */
export function StoryBackdrop({ story }) {
  if (!story) return null;
  if (story.kind === "photo" || story.kind === "video") {
    const src = story.thumbUrl || (story.kind === "photo" ? story.mediaUrl : "");
    if (src) return <img src={src} alt="" draggable={false} />;
  }
  return <div className="stv-bg-theme" data-kind={story.kind} />;
}
