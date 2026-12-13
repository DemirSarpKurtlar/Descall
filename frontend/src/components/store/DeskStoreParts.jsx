/**
 * Building blocks of the desktop Store (draft A "Vitrin rafları"): price, item card, shelf
 * row with arrow-key navigation, hero carousel, featured row, loading skeleton.
 * Rules live in lib/deskStore.js; styles in styles/desk-store.css (dst-).
 */
import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Hanger,
  Image as ImageIcon,
  Layers,
  Layout,
  MessageCircle,
  MessageSquarePlus,
  Mic,
  Palette,
  Phone,
  SmilePlus,
  Sparkles,
  Sun,
  Tag,
  Type,
  User,
  Volume2,
  Zap,
  Badge,
} from "../ui/Icon.jsx";
import Shop2Art, { useItemLabels, useItemName } from "../shop2/Shop2Art.jsx";
import { S2ChatMessage, S2ProfileCard, assetSrc } from "../shop2/Shop2Preview.jsx";
import { useLocale } from "../../context/LocaleContext";
import { formatNumber } from "../../i18n/format.js";
import { localText } from "../../lib/shop2Logic.js";
import { shelfKey, timeLeft } from "../../lib/deskStore.js";

export const CATEGORY_ICON = {
  banner: ImageIcon,
  avatar_effect: Sparkles,
  profile_color: Palette,
  profile_badge: Badge,
  theme: Layout,
  avatar_frame: User,
  profile_aura: Sun,
  chat_bubble: MessageCircle,
  name_effect: Type,
  presence_flare: Zap,
  typing_flare: MessageSquarePlus,
  reaction_burst: SmilePlus,
  call_overlay: Phone,
  voice_tile: Mic,
  join_sound: Volume2,
};
export const iconFor = (category) => CATEGORY_ICON[category] || Layers;

/** "6 gün 4 sa" / "3 sa 12 dk" / "8 dk" for a time left (null when unknown). */
export function useDuration() {
  const { t } = useLocale();
  return useCallback((endsAt, now = Date.now()) => {
    const tl = timeLeft(endsAt, now);
    if (!tl) return null;
    if (tl.days > 0) return t("dstore.dur.dh", { d: tl.days, h: tl.hours });
    if (tl.hours > 0) return t("dstore.dur.hm", { h: tl.hours, m: tl.minutes });
    return t("dstore.dur.m", { m: Math.max(1, tl.minutes) });
  }, [t]);
}

export function Coin({ lg = false }) {
  return <span className={`dst-coin${lg ? " is-lg" : ""}`} aria-hidden="true" />;
}

export function Price({ price, base = null, big = false, className = "" }) {
  const { locale } = useLocale();
  return (
    <span className={`dst-price${big ? " is-big" : ""}${className ? ` ${className}` : ""}`}>
      {base != null && price < base ? <s>{formatNumber(base, locale)}</s> : null}
      <Coin />
      <b>{formatNumber(price, locale)}</b>
    </span>
  );
}

/**
 * One item card. `why` = featured reason line, `showCategory` = category under the name
 * instead of the rarity (featured row). Enter / Space open the dialog; the hover buttons are
 * the mouse path (keyboard users get the same actions in the dialog).
 */
export const StoreCard = memo(function StoreCard({ entry, me, why = null, showCategory = false, onOpen, onEquip, cardRef, onKeyNav, index }) {
  const { t } = useLocale();
  const nameOf = useItemName();
  const labels = useItemLabels()(entry.item);
  const name = nameOf(entry.item);
  const open = (mode) => onOpen?.(entry, mode);
  const stateLabel = entry.equipped ? t("dstore.card.equipped") : entry.owned ? t("dstore.card.owned") : null;
  return (
    <div
      ref={cardRef}
      className="dst-card"
      role="button"
      tabIndex={0}
      data-store-item={entry.id}
      data-store-source={entry.source}
      aria-label={stateLabel ? `${name}, ${stateLabel}` : name}
      onClick={() => open("buy")}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open("buy");
          return;
        }
        onKeyNav?.(e, index);
      }}
    >
      <div className="dst-thumb">
        <Shop2Art item={entry.item} size="card" me={me} />
        {!entry.owned && (entry.discountPct > 0 || entry.isNew) ? (
          <span className="dst-bdgs">
            {entry.discountPct > 0 ? <span className="dst-bdg is-sale">{t("dstore.card.sale", { n: entry.discountPct })}</span> : null}
            {entry.isNew ? <span className="dst-bdg is-new">{t("dstore.card.new")}</span> : null}
          </span>
        ) : null}
        {entry.equipped ? (
          <span className="dst-own is-eq"><Check size={12} weight="bold" />{t("dstore.card.equipped")}</span>
        ) : entry.owned ? (
          <span className="dst-own">{t("dstore.card.owned")}</span>
        ) : null}
        <span className="dst-hov" aria-hidden="true">
          <button type="button" tabIndex={-1} className="dst-btn is-glass" onClick={(e) => { e.stopPropagation(); open("preview"); }}>
            <Eye size={14} />{t("dstore.card.preview")}
          </button>
          {entry.owned ? (
            <button type="button" tabIndex={-1} className="dst-btn is-pri" onClick={(e) => { e.stopPropagation(); onEquip?.(entry, !entry.equipped); }}>
              {entry.equipped ? t("dstore.card.unequip") : t("dstore.card.equip")}
            </button>
          ) : (
            <button type="button" tabIndex={-1} className="dst-btn is-pri" onClick={(e) => { e.stopPropagation(); open("buy"); }}>
              {t("dstore.card.buy")}
            </button>
          )}
        </span>
      </div>
      {why ? <div className={`dst-why is-${why.tone}`}>{why.icon}{why.text}</div> : null}
      <div className="dst-nm">{name}</div>
      <div className="dst-meta">
        {showCategory ? (
          <span className="dst-catl">{labels.category}</span>
        ) : (
          <span className={`dst-rar is-${labels.rarityId}`}><i />{labels.rarity}</span>
        )}
        {entry.equipped ? (
          <span className="dst-state is-eq"><Check size={13} weight="bold" />{t("dstore.card.equipped")}</span>
        ) : entry.owned ? (
          <span className="dst-state">{t("dstore.card.ownedEquip")}</span>
        ) : (
          <Price price={entry.price} base={entry.base} />
        )}
      </div>
    </div>
  );
});

/** Arrow keys move between the cards of one row (Home / End jump); focus scrolls into view. */
export function useRowKeys(count) {
  const refs = useRef([]);
  const setRef = useCallback((i) => (el) => {
    refs.current[i] = el;
  }, []);
  const onKeyNav = useCallback((e, index) => {
    const next = shelfKey(index, count, e.key);
    if (next == null || next === index) {
      if (next === index) e.preventDefault();
      return;
    }
    e.preventDefault();
    const el = refs.current[next];
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
  }, [count]);
  return { setRef, onKeyNav };
}

export function reducedMotion() {
  try {
    return document.documentElement.classList.contains("reduce-motion") || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** Shelf row: horizontal list with the back / forward buttons (page by the visible width). */
export function Shelf({ id, icon: Icon, title, count, onSeeAll, entries, me, onOpen, onEquip }) {
  const { t } = useLocale();
  const rowRef = useRef(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  const { setRef, onKeyNav } = useRowKeys(entries.length);
  const measure = useCallback(() => {
    const el = rowRef.current;
    if (!el) return;
    const start = el.scrollLeft <= 2;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
    setEdges((p) => (p.start === start && p.end === end ? p : { start, end }));
  }, []);
  useEffect(() => {
    measure();
    const el = rowRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, entries.length]);
  const page = (dir) => {
    const el = rowRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(200, el.clientWidth - 60), behavior: reducedMotion() ? "auto" : "smooth" });
  };
  const titleId = `dst-shelf-${id}`;
  return (
    <section aria-labelledby={titleId} data-store-shelf={id}>
      <div className="dst-head">
        <Icon size={18} className="dst-ic" />
        <h2 className="dst-h2" id={titleId}>{title}</h2>
        {count != null ? <span className="dst-cnt">{t("dstore.shelf.count", { n: count })}</span> : null}
        <span className="dst-grow" />
        {onSeeAll ? (
          <button type="button" className="dst-link" onClick={onSeeAll}>
            {t("dstore.shelf.seeAll")}<ChevronRight size={14} />
          </button>
        ) : null}
        <span className="dst-arrows">
          <button type="button" className="dst-ibtn" disabled={edges.start} onClick={() => page(-1)} aria-label={t("dstore.shelf.back")}><ChevronLeft size={15} /></button>
          <button type="button" className="dst-ibtn" disabled={edges.end} onClick={() => page(1)} aria-label={t("dstore.shelf.forward")}><ChevronRight size={15} /></button>
        </span>
      </div>
      <div className="dst-row" ref={rowRef} onScroll={measure} role="list" aria-labelledby={titleId}>
        {entries.map((e, i) => (
          <div role="listitem" key={e.key} style={{ display: "contents" }}>
            <StoreCard entry={e} me={me} onOpen={onOpen} onEquip={onEquip} cardRef={setRef(i)} onKeyNav={onKeyNav} index={i} />
          </div>
        ))}
      </div>
    </section>
  );
}

/** Grid of cards (category / featured / set / search views); arrows move by one card. */
export function CardGrid({ entries, me, onOpen, onEquip, whyOf = null, showCategory = false }) {
  const { setRef, onKeyNav } = useRowKeys(entries.length);
  return (
    <div className="dst-grid" role="list">
      {entries.map((e, i) => (
        <div role="listitem" key={e.key} style={{ display: "contents" }}>
          <StoreCard entry={e} me={me} why={whyOf ? whyOf(e) : null} showCategory={showCategory} onOpen={onOpen} onEquip={onEquip} cardRef={setRef(i)} onKeyNav={onKeyNav} index={i} />
        </div>
      ))}
    </div>
  );
}

/** Featured reason line: icon + text, tone sale / new / plain. */
export function useWhy() {
  const { t, locale } = useLocale();
  const dur = useDuration();
  return useCallback((e) => {
    if (!e?.why) return null;
    if (e.why === "sale") {
      const left = dur(e.endsAt);
      const key = e.source === "night" ? "dstore.feat.whySaleNight" : "dstore.feat.whySale";
      return { tone: "sale", icon: <Tag size={13} />, text: left ? t(key, { time: left }) : t("dstore.feat.sale") };
    }
    if (e.why === "new") {
      const setName = e.setName ? localText(e.setName, locale) : "";
      return { tone: "new", icon: <Sparkles size={13} />, text: setName ? t("dstore.feat.whyNewSet", { set: setName }) : t("dstore.feat.whyNew") };
    }
    return { tone: "plain", icon: <Clock size={13} />, text: t("dstore.feat.whyToday") };
  }, [t, locale, dur]);
}

/** Featured row (3 cards, sideways row at 1024 px) with the Tümü / Yeni / İndirimde filter. */
export function Featured({ entries, filter, onFilter, onSeeAll, me, onOpen, onEquip }) {
  const { t } = useLocale();
  const why = useWhy();
  const { setRef, onKeyNav } = useRowKeys(entries.length);
  const filters = [["all", t("dstore.all")], ["new", t("dstore.feat.new")], ["sale", t("dstore.feat.sale")]];
  return (
    <section aria-labelledby="dst-featured-h" data-store-featured="">
      <div className="dst-head">
        <Sparkles size={18} className="dst-ic" />
        <h2 className="dst-h2" id="dst-featured-h">{t("dstore.featured")}</h2>
        <span className="dst-seg" role="tablist" aria-label={t("dstore.featured")}>
          {filters.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={filter === id} className={`dst-seg-b${filter === id ? " is-on" : ""}`} onClick={() => onFilter(id)}>
              {label}
            </button>
          ))}
        </span>
        <span className="dst-grow" />
        <button type="button" className="dst-link" onClick={onSeeAll}>{t("dstore.feat.seeAll")}<ChevronRight size={14} /></button>
      </div>
      {entries.length ? (
        <div className="dst-feat" role="list">
          {entries.map((e, i) => (
            <div role="listitem" key={e.key} style={{ display: "contents" }}>
              <StoreCard entry={e} me={me} why={why(e)} showCategory onOpen={onOpen} onEquip={onEquip} cardRef={setRef(i)} onKeyNav={onKeyNav} index={i} />
            </div>
          ))}
        </div>
      ) : (
        <p className="dst-cnt">{t("dstore.feat.none")}</p>
      )}
    </section>
  );
}

/** Hero carousel of this period's sets: cover art, prices, live profile card + chat line. */
export function Hero({ slides, index, onIndex, me, tryOnUser, onInspect, onTry }) {
  const { t, locale } = useLocale();
  const dur = useDuration();
  const s = slides[index] || slides[0];
  if (!s) return null;
  const n = slides.length;
  const cover = s.cover ? assetSrc(s.cover, "asset") || assetSrc(s.cover) : null;
  const palette = s.palette?.length ? s.palette : ["#2B3470", "#141526"];
  const left = dur(s.endsAt);
  const name = localText(s.name, locale);
  const tagline = s.tagline ? localText(s.tagline, locale) : "";
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const onKey = (e) => {
    if (n < 2) return;
    if (e.key === "ArrowRight") onIndex((index + 1) % n);
    else if (e.key === "ArrowLeft") onIndex((index - 1 + n) % n);
  };
  return (
    <section className="dst-hero" aria-roledescription="carousel" aria-label={t("dstore.hero.label")} onKeyDown={onKey} data-store-hero={s.key}>
      <div className="dst-hero-slide" key={s.key} role="group" aria-roledescription="slide" aria-label={t("dstore.hero.slide", { i: index + 1, n })}>
        <div
          className="dst-hero-art"
          style={{ backgroundImage: [cover ? `url("${String(cover).replace(/"/g, "%22")}")` : null, `linear-gradient(135deg, ${palette[0]}, ${palette[palette.length - 1]})`].filter(Boolean).join(", ") }}
        />
        <div className="dst-hero-shade" />
        <div className="dst-hero-tx">
          <div className="dst-eyebrow">
            <span className="dst-bdg is-new">{t("dstore.hero.badge")}</span>
            {t("dstore.hero.eyebrow", { n: s.pieceCount })}
            {left ? <span className="dst-timer"><Clock size={12} />{left}</span> : null}
          </div>
          <h2>{name}</h2>
          {tagline ? <p>{tagline}</p> : null}
          <div className="dst-hero-buy">
            {s.complete ? (
              <span className="dst-hero-own"><Check size={16} weight="bold" />{t("dstore.hero.allOwned")}</span>
            ) : (
              <>
                <Price price={s.pay} base={s.sum} big />
                {s.discountPct > 0 ? <span className="dst-save">{t("dstore.hero.save", { n: s.discountPct })}</span> : null}
              </>
            )}
          </div>
          <div className="dst-hero-acts">
            <button type="button" className="dst-btn is-pri" onClick={() => onInspect(s)}><Layers size={16} />{t("dstore.hero.inspect")}</button>
            <button type="button" className="dst-btn is-glass" onClick={() => onTry(s)} disabled={!s.detailLoaded}><Hanger size={16} />{t("dstore.hero.try")}</button>
          </div>
        </div>
        {tryOnUser ? (
          <>
            <div className="dst-hero-look"><S2ProfileCard user={tryOnUser} compact about={false} /></div>
            <div className="dst-hero-chat"><S2ChatMessage user={tryOnUser} text={t("dstore.hero.chat")} time={time} /></div>
          </>
        ) : null}
      </div>
      {n > 1 ? (
        <div className="dst-hero-nav">
          <span className="dst-dots">
            {slides.map((x, i) => (
              <button key={x.key} type="button" className={i === index ? "is-on" : ""} aria-label={t("dstore.hero.slide", { i: i + 1, n })} aria-current={i === index ? "true" : undefined} onClick={() => onIndex(i)} />
            ))}
          </span>
          <button type="button" className="dst-round" aria-label={t("dstore.hero.prev")} onClick={() => onIndex((index - 1 + n) % n)}><ChevronLeft size={15} /></button>
          <button type="button" className="dst-round" aria-label={t("dstore.hero.next")} onClick={() => onIndex((index + 1) % n)}><ChevronRight size={15} /></button>
        </div>
      ) : null}
    </section>
  );
}

export function LoadingBody() {
  const { t } = useLocale();
  const card = (k) => (
    <div className="dst-skc" key={k}><div className="dst-sk" /><div className="dst-sk" /><div className="dst-sk" /></div>
  );
  return (
    <div className="dst-inner" role="status" aria-busy="true" aria-label={t("dstore.state.loading")} data-store-loading="">
      <div className="dst-sk dst-skhero" />
      <div><div className="dst-sk dst-skh" /><div className="dst-skrow">{[0, 1, 2, 3, 4, 5].map(card)}</div></div>
      <div><div className="dst-sk dst-skh" style={{ width: 120 }} /><div className="dst-skrow">{[0, 1, 2, 3, 4, 5].map(card)}</div></div>
    </div>
  );
}

export { useItemName, useItemLabels };
