import { useId } from "react";
import "../../styles/dm-streak.css";
import { TIERS } from "../../lib/dmStreakModel";

/**
 * DM serisi icons, drawn for Descall (docs/design/dm-streak, owner pick B + C): the flame in its
 * 16 looks (tier 0 = "kor", then one per milestone), the hourglass, the poking hand and the
 * 100 / 500 / 1000 medal. No emoji. Motion is CSS (styles/dm-streak.css): transform / opacity
 * only, a few runs and then still (never an infinite animation at rest), off for reduced motion.
 */

const SYM_PATH = "M67.58 62.5A27.25 27.25 0 1 1 37.5 32.42A5.75 5.75 0 0 1 38.76 43.85A15.75 15.75 0 1 0 56.15 61.24A5.75 5.75 0 0 1 67.58 62.5ZM32.42 37.5A27.25 27.25 0 1 1 62.5 67.58A5.75 5.75 0 0 1 61.24 56.15A15.75 15.75 0 1 0 43.85 38.76A5.75 5.75 0 0 1 32.42 37.5ZM44.25 50a5.75 5.75 0 1 0 11.5 0a5.75 5.75 0 1 0 -11.5 0Z";
const OUTER = "M32 5C36.5 15.5 48.5 21.5 48.5 37.5C48.5 49.8 40.8 58.5 32 58.5C23.2 58.5 15.5 49.8 15.5 37.5C15.5 29.5 19.5 24.5 23.8 19.6C24.8 25.4 27 28.6 30 29.8C28.8 21.6 29.6 12.8 32 5Z";
const CORE = "M32 27.5C35.2 33.6 41.2 37.6 41.2 45C41.2 51 37.2 54.6 32 54.6C26.8 54.6 22.8 51 22.8 45C22.8 40 26.6 37 28.9 33.2C30 36.2 31 37.2 32.2 37.4C31.4 34.2 31.4 30.8 32 27.5Z";
const TL = "M19.5 41.5C13 38 11.2 31.6 13.4 25.2C15.4 30.6 18.4 32.8 21 33.8Z";
const TR = "M44.5 41.5C51 38 52.8 31.6 50.6 25.2C48.6 30.6 45.6 32.8 43 33.8Z";

function star4(x, y, r) {
  return `M${x} ${y - r}L${x + r * 0.28} ${y - r * 0.28}L${x + r} ${y}L${x + r * 0.28} ${y + r * 0.28}L${x} ${y + r}L${x - r * 0.28} ${y + r * 0.28}L${x - r} ${y}L${x - r * 0.28} ${y - r * 0.28}Z`;
}

function stopsOf(T) {
  if (!T.multi) return [<stop key="0" offset="0" stopColor={T.c[1]} />, <stop key="1" offset="1" stopColor={T.c[0]} />];
  return T.c.map((c, i) => <stop key={i} offset={i / (T.c.length - 1)} stopColor={c} />);
}

/**
 * The flame. tier 0..15; size in px; dim = locked / burnt out (grey); burnt = smoke-grey with a
 * wisp (restore screen); animate = a few flickers (milestones, opening a card).
 */
export function StreakFlame({ tier = 0, size = 20, dim = false, burnt = false, animate = false, className = "", title = null }) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, "");
  const id = `fl${raw}`;
  const T = TIERS[Math.max(0, Math.min(TIERS.length - 1, Number(tier) || 0))];
  const grey = dim || burnt;
  const big = size >= 30;
  const glow = T.multi ? T.c[1] : T.c[0];
  const cls = ["dms-flame", animate ? "is-anim" : "", grey ? "is-dim" : "", burnt ? "is-burnt" : "", className].filter(Boolean).join(" ");
  return (
    <svg className={cls} width={size} height={size} viewBox="0 0 64 64" role={title ? "img" : undefined} aria-label={title || undefined} aria-hidden={title ? undefined : true} focusable="false">
      <defs>
        {grey ? (
          <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#3a3f55" />
            <stop offset="1" stopColor="#565c75" />
          </linearGradient>
        ) : (
          <linearGradient id={`${id}g`} x1="0.2" y1="0" x2="0.6" y2="1">{stopsOf(T)}</linearGradient>
        )}
        <radialGradient id={`${id}h`}>
          <stop offset="0" stopColor={glow} stopOpacity=".55" />
          <stop offset="1" stopColor={glow} stopOpacity="0" />
        </radialGradient>
      </defs>
      {T.halo && !grey ? <circle className="dms-fl-halo" cx="32" cy="36" r="30" fill={`url(#${id}h)`} /> : null}
      {T.rays && !grey && big ? (
        <g className="dms-fl-rays" stroke={T.c[0]} strokeWidth="2" strokeLinecap="round" opacity=".7">
          {Array.from({ length: 12 }, (_, i) => {
            const a = (i * 30 * Math.PI) / 180;
            return <path key={i} d={`M${(32 + Math.cos(a) * 27).toFixed(1)} ${(35 + Math.sin(a) * 27).toFixed(1)}L${(32 + Math.cos(a) * 31).toFixed(1)} ${(35 + Math.sin(a) * 31).toFixed(1)}`} />;
          })}
        </g>
      ) : null}
      {T.orbit && !grey && big ? (
        <g className="dms-fl-orbit">
          <ellipse cx="32" cy="40" rx="26" ry="8.5" fill="none" stroke={T.c[0]} strokeOpacity=".55" strokeWidth="1.6" />
          {T.orbit > 1 ? <ellipse cx="32" cy="40" rx="26" ry="8.5" fill="none" stroke={T.c[2] || T.c[0]} strokeOpacity=".45" strokeWidth="1.4" transform="rotate(-24 32 40)" /> : null}
          <circle cx="58" cy="40" r="2.2" fill={T.core} />
        </g>
      ) : null}
      {/* The ember scale sits on its own group: .dms-fl-body carries a CSS transform-origin (for the
          flicker), and a CSS origin also shifts an SVG transform attribute, which pushed the small
          flame right and down inside its ring. */}
      <g transform={tier === 0 || burnt ? "translate(32 32) scale(.82) translate(-32 -32)" : undefined}>
      <g className="dms-fl-body">
        {T.tongues ? (
          <>
            <path d={TL} fill={`url(#${id}g)`} opacity=".9" />
            <path d={TR} fill={`url(#${id}g)`} opacity=".9" />
          </>
        ) : T.lick ? (
          <path d={TR} fill={`url(#${id}g)`} opacity=".85" />
        ) : null}
        <path d={OUTER} fill={`url(#${id}g)`} />
        <path className="dms-fl-core" d={CORE} fill={grey ? "#6b718a" : T.core} opacity={grey ? 0.5 : 0.92} />
        {T.mark && !grey ? (
          <g transform="translate(24.6 38.6) scale(.196) translate(-12.25 -12.25)">
            <path d={SYM_PATH} fill="#5b6cf0" />
          </g>
        ) : null}
      </g>
      </g>
      {burnt ? (
        <g className="dms-fl-smoke" fill="none" stroke="#8a90a8" strokeWidth="2.2" strokeLinecap="round" opacity=".6">
          <path d="M30 14c-3-3 3-5 0-9" />
          <path d="M36 18c-2-2.5 2.5-4 0-7" opacity=".7" />
        </g>
      ) : null}
      {T.crown && !grey && big ? (
        <g className="dms-fl-crown" fill={T.core}>
          <path d={star4(32, 3.5, 3.4)} />
          <path d={star4(22.5, 9, 2.2)} />
          <path d={star4(41.5, 9, 2.2)} />
        </g>
      ) : null}
      {T.sparks && !grey && big ? (
        <g className="dms-fl-sparks" fill={T.c[0]}>
          <path className="sp1" d={star4(9, 20, 3)} />
          <path className="sp2" d={star4(56, 16, 2.4)} />
          <path className="sp3" d={star4(55, 50, 2)} />
          <path className="sp1" d={star4(8, 48, 2)} />
        </g>
      ) : null}
    </svg>
  );
}

export function HourglassIcon({ size = 14, className = "", animate = false }) {
  return (
    <svg className={`dms-hg${animate ? " is-anim" : ""} ${className}`} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g className="dms-hg-rot">
        <path d="M3.6 1.8h8.8M3.6 14.2h8.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        <path d="M4.8 1.8c0 3 3.2 3.8 3.2 6.2s-3.2 3.2-3.2 6.2M11.2 1.8c0 3-3.2 3.8-3.2 6.2s3.2 3.2 3.2 6.2" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        <path d="M6 4.3h4c-.4 1.2-1.3 1.9-2 2.5-.7-.6-1.6-1.3-2-2.5z" fill="currentColor" />
        <path d="M5.9 13.1h4.2c-.3-1.1-1.1-1.8-2.1-2.4-1 .6-1.8 1.3-2.1 2.4z" fill="currentColor" />
        <path d="M8 8.4v2" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
      </g>
    </svg>
  );
}

export function PokeHandIcon({ size = 20, className = "", animate = false }) {
  return (
    <svg className={`dms-poke${animate ? " is-anim" : ""} ${className}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <g className="dms-poke-arcs">
        <path d="M8.2 3.4a4.6 4.6 0 0 1 6 .2" />
        <path d="M6.4 1.6a7.2 7.2 0 0 1 9.6.4" opacity=".55" />
      </g>
      <g className="dms-poke-hand">
        <path d="M10 13.6V6.4a1.6 1.6 0 0 1 3.2 0v5" />
        <path d="M13.2 11.2V10a1.6 1.6 0 0 1 3.2 0v1.6" />
        <path d="M16.4 11.6v-.4a1.6 1.6 0 0 1 3.2 0v4c0 3.6-2.5 6.3-6.1 6.3h-1.2c-2 0-3.4-.8-4.6-2.3l-3-3.8a1.6 1.6 0 0 1 2.4-2.1l2.9 2.6" />
      </g>
    </svg>
  );
}

/** Milestone medal (100 / 500 / 1000): rounded hexagon, tier flame, the day count. */
export function StreakMedal({ milestone = 100, size = 40, className = "" }) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, "");
  const id = `md${raw}`;
  const tier = TIERS.findIndex((t) => t.d === Number(milestone));
  const T = TIERS[tier > 0 ? tier : 6];
  return (
    <svg className={`dms-medal ${className}`} width={size} height={(size * 46) / 48} viewBox="0 0 48 46" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          {T.multi ? T.c.map((c, i) => <stop key={i} offset={i / (T.c.length - 1)} stopColor={c} />) : [<stop key="0" offset="0" stopColor={T.c[0]} />, <stop key="1" offset="1" stopColor={T.c[1]} />]}
        </linearGradient>
      </defs>
      <path d="M24 2.5l17.5 9.6v19.8L24 41.5 6.5 31.9V12.1z" fill={`url(#${id})`} stroke="rgba(255,255,255,.45)" strokeWidth="1" strokeLinejoin="round" />
      <path d="M24 6.6l14 7.7v15.9L24 37.9 10 30.2V14.3z" fill="#141726" opacity=".88" />
      <g transform="translate(14.5 7.5) scale(.3)">
        <path d={OUTER} fill={`url(#${id})`} />
      </g>
      <text x="24" y="32.6" textAnchor="middle" fontSize={T.d >= 1000 ? 8.2 : 9.5} fontWeight="800" fill="#fff" fontFamily="Inter,system-ui,sans-serif">
        {T.d}
      </text>
    </svg>
  );
}
