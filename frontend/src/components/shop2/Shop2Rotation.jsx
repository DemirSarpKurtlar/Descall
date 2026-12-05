// Setler › draft C "Büyük vitrin + sıra göstergesi" (owner rule, Dec 2026: 2 sets on sale at a
// time, the next 2 every 3 weeks). A big showcase card per set of this period (banner art,
// name, "9 parça · %15 set indirimi", owned progress) that also picks the set shown below,
// then the period dots, "Dönem 1 / N · sıradaki setler sürpriz" and a countdown to the next
// period. The countdown is its own leaf (own timer), so its ticks never re-render the shop;
// at zero it asks the shop to reload (the server's scheduler also pushes the change).
import { memo, useEffect, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { countdownParts, rotationDots } from "../../lib/shop2Logic.js";
import { SHOP2_EVENTS } from "../../hooks/useShop2.js";
import { keyStep } from "../../lib/shop2Swipe.js";
import { useS2 } from "./Shop2Context.js";
import { setGradient } from "./Shop2Vitrin.jsx";
import { Check, Clock, Layers } from "./shop2Icons.jsx";

const DAY = 86_400_000;

/** "New sets in 14 d 6 h 12 min" (seconds only in the last day). Ticks on its own. */
export const RotationCountdown = memo(function RotationCountdown({ endsAt }) {
  const { t } = useLocale();
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(false);
  const left = countdownParts(endsAt, now);
  const lastDay = left.total > 0 && left.total <= DAY;
  useEffect(() => {
    fired.current = false;
  }, [endsAt]);
  useEffect(() => {
    if (left.done) return undefined;
    // A minute is fine while days remain; the last day counts seconds.
    const step = lastDay ? 1000 : 30_000;
    const id = setInterval(() => setNow(Date.now()), step);
    return () => clearInterval(id);
  }, [lastDay, left.done]);
  useEffect(() => {
    if (!left.done || fired.current) return;
    fired.current = true;
    try {
      window.dispatchEvent(new CustomEvent(SHOP2_EVENTS.storefront, { detail: { reason: "rotation" } }));
    } catch {
      /* no window */
    }
  }, [left.done]);
  if (left.done) {
    return <span className="s2-rot-cd is-done" role="status"><Clock size={14} />{t("shop2.rotation.arriving")}</span>;
  }
  const time = lastDay ? left.text : t("shop2.rotation.dhm", { d: left.days, h: left.hoursLeft, m: left.m });
  return (
    <span className="s2-rot-cd" title={t("shop2.rotation.rule")}>
      <Clock size={14} />
      <span>{t("shop2.rotation.nextIn", { time })}</span>
    </span>
  );
});

function ShowCard({ set, on, onPick, tabIndex }) {
  const { t } = useLocale();
  const s2 = useS2();
  const art = set.cover?.preview_url || set.cover?.asset_url || null;
  const total = set.pieceCount || 0;
  const owned = Math.min(total, set.ownedCount || 0);
  return (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      tabIndex={tabIndex}
      className={`s2-rot-card${on ? " is-on" : ""}`}
      style={{ "--set-accent": set.palette?.[2], "--set-bg": setGradient(set.palette) }}
      onClick={() => onPick(set.key)}
      data-set={set.key}
    >
      <span className="s2-rot-art">
        {art ? <img src={art} alt="" loading="lazy" decoding="async" draggable="false" /> : null}
      </span>
      <span className="s2-rot-meta">
        <b>{s2.setName(set)}</b>
        <span className="s2-rot-sub">{t("shop2.rotation.cardMeta", { n: total, pct: set.discountPct })}</span>
        {set.complete || (total > 0 && owned >= total) ? (
          <small className="s2-rot-own is-done"><Check size={12} weight="bold" />{t("shop2.rotation.complete")}</small>
        ) : owned > 0 ? (
          <small className="s2-rot-own">
            <span>{t("shop2.rotation.ownedOf", { o: owned, n: total })}</span>
            <span className="s2-bar is-thin"><i style={{ width: `${Math.round((owned / Math.max(1, total)) * 100)}%` }} /></span>
          </small>
        ) : null}
      </span>
    </button>
  );
}

export default function RotationShowcase({ sets, rotation, active, onPick }) {
  const { t } = useLocale();
  const dots = rotationDots(rotation);
  const at = Math.max(0, sets.findIndex((x) => x.key === active));
  const stripRef = useRef(null);
  // Phone: the cards are a snap carousel; keep the picked one in view (the strip only, never
  // the page).
  useEffect(() => {
    const strip = stripRef.current;
    const card = strip?.querySelectorAll("[role='tab']")[at];
    if (!strip || !card || strip.scrollWidth <= strip.clientWidth + 1) return;
    const c = card.getBoundingClientRect();
    const s = strip.getBoundingClientRect();
    const left = strip.scrollLeft + (c.left - s.left) - (strip.clientWidth - c.width) / 2;
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    strip.scrollTo({ left: Math.max(0, left), behavior: reduce ? "auto" : "smooth" });
  }, [at]);
  // Left / Right / Home / End move between the cards (tabs pattern), focus follows the pick.
  const onKeyDown = (e) => {
    const k = keyStep(e.key, at, sets.length);
    if (k == null) return;
    e.preventDefault();
    const strip = e.currentTarget;
    onPick(sets[k].key);
    requestAnimationFrame(() => strip.querySelectorAll("[role='tab']")[k]?.focus({ preventScroll: true }));
  };
  return (
    <section className="s2-rot" aria-label={t("shop2.rotation.label")} data-testid="s2-rotation">
      <div className="s2-rot-head">
        <span className="s2-eyebrow is-set"><Layers size={13} />{t("shop2.rotation.label")}</span>
      </div>
      <div ref={stripRef} className={`s2-rot-cards is-n${Math.min(sets.length, 3)}`} role="tablist" aria-label={t("shop2.rotation.label")} onKeyDown={onKeyDown}>
        {sets.map((x, i) => <ShowCard key={x.key} set={x} on={x.key === active} onPick={onPick} tabIndex={i === at ? 0 : -1} />)}
      </div>
      {rotation ? (
        <div className="s2-rot-foot">
          <span className="s2-rot-dots" role="img" aria-label={t("shop2.rotation.period", { n: rotation.period, total: rotation.periods })}>
            {dots.map((d) => <i key={d.index} className={`is-${d.state}`} />)}
          </span>
          <span className="s2-rot-strip">{t("shop2.rotation.strip", { n: rotation.period, total: rotation.periods })}</span>
          <RotationCountdown endsAt={rotation.endsAt} />
        </div>
      ) : null}
    </section>
  );
}
