/**
 * Doğum günü art (draft B "Kutlama kartı", docs/design/birthday/draft-b.html): confetti, balloons,
 * the gold avatar ring, the cake badge and the sparkle stars. Pure SVG, no animation loop; the
 * confetti is seeded so a card looks the same on every render.
 */
import { memo, useId, useMemo } from "react";
import { Cake } from "../ui/Icon.jsx";
import { seeded } from "../../lib/birthdays/model.js";

const CONFETTI = ["#FFE08A", "#FFB648", "#B98CFF", "#587AF6", "#7d97ff", "#3ECF8E", "#FF6FA8"];

/** Scattered confetti pieces (rects, dots, triangles, waves) like the draft. */
export const Confetti = memo(function Confetti({ width, height, count = 60, seed = 7, colors = CONFETTI, className = "bday-cf" }) {
  const pieces = useMemo(() => {
    const r = seeded(seed);
    const out = [];
    for (let i = 0; i < count; i += 1) {
      const x = +(r() * width).toFixed(1);
      const y = +(r() * height).toFixed(1);
      const rot = Math.round(r() * 360);
      const op = +(0.55 + r() * 0.45).toFixed(2);
      const c = colors[Math.floor(r() * colors.length)];
      const s = 2 + r() * 3;
      const kind = Math.floor(r() * 4);
      out.push({ x, y, rot, op, c, s, kind, k: i });
    }
    return out;
  }, [width, height, count, seed, colors]);
  return (
    <svg className={className} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">
      {pieces.map((p) => (
        <g key={p.k} transform={`translate(${p.x} ${p.y}) rotate(${p.rot})`} opacity={p.op}>
          {p.kind === 0 ? (
            <rect x={-p.s} y={-p.s * 0.4} width={p.s * 2} height={p.s * 0.84} rx="1" fill={p.c} />
          ) : p.kind === 1 ? (
            <circle r={(p.s * 0.75).toFixed(1)} fill={p.c} />
          ) : p.kind === 2 ? (
            <path d={`M0 -${p.s.toFixed(1)}L${p.s.toFixed(1)} ${(p.s * 0.84).toFixed(1)}L-${p.s.toFixed(1)} ${(p.s * 0.84).toFixed(1)}Z`} fill={p.c} />
          ) : (
            <path d={`M-${p.s.toFixed(1)} 0q${(p.s / 2).toFixed(1)} -${p.s.toFixed(1)} ${p.s.toFixed(1)} 0t${p.s.toFixed(1)} 0`} fill="none" stroke={p.c} strokeWidth="1.8" strokeLinecap="round" />
          )}
        </g>
      ))}
    </svg>
  );
});

const BALLOON = {
  gold: ["#FFD57A", "#F09A2E"],
  pink: ["#FF9CC3", "#E0457E"],
  blue: ["#9DB3FF", "#587AF6"],
};

/** One balloon (body radius rx, height = 2x body + string), at left / top px. */
export function Balloon({ tone = "gold", rx = 17.22, left, top, right }) {
  const id = useId().replace(/[:]/g, "");
  const ry = rx * (21 / 17.22);
  const w = rx * 2 + 4;
  const h = ry * 3.8;
  const cx = w / 2;
  const [a, b] = BALLOON[tone] || BALLOON.gold;
  const style = { left, top, right };
  return (
    <svg className="bday-bl" style={style} width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`b${id}`} cx=".35" cy=".3" r=".8">
          <stop offset="0" stopColor={a} />
          <stop offset="1" stopColor={b} />
        </radialGradient>
      </defs>
      <path d={`M${cx} ${ry * 2.06} q${-rx * 0.29} ${ry * 0.6} ${rx * 0.1} ${ry * 0.96} t${-rx * 0.15} ${ry * 0.76}`} fill="none" stroke="rgba(255,255,255,.35)" strokeWidth="1.2" />
      <ellipse cx={cx} cy={ry} rx={rx} ry={ry} fill={`url(#b${id})`} />
      <path d={`M${cx - 4} ${ry * 2 + 0.5}l4 0l-2 ${-ry * 0.14}z`} fill={b} />
      <ellipse cx={cx - rx * 0.36} cy={ry * 0.54} rx={rx * 0.195} ry={ry * 0.28} fill="rgba(255,255,255,.45)" transform={`rotate(-24 ${cx - rx * 0.36} ${ry * 0.54})`} />
    </svg>
  );
}

/** The draft's three balloons (gold, pink, blue), placed from the right edge of a card. */
export function Balloons({ scale = 1, at = "card" }) {
  if (at === "phone") {
    return (
      <>
        <Balloon tone="gold" rx={11 * scale} right={34} top={-4} />
        <Balloon tone="pink" rx={9 * scale} right={14} top={12} />
      </>
    );
  }
  if (at === "banner") {
    return (
      <>
        <Balloon tone="blue" rx={10} left={22} top={14} />
        <Balloon tone="gold" rx={13} right={46} top={8} />
        <Balloon tone="pink" rx={10} right={24} top={22} />
      </>
    );
  }
  return (
    <>
      <Balloon tone="gold" rx={17.22 * scale} right={60} top={-6} />
      <Balloon tone="pink" rx={13.94 * scale} right={26} top={18} />
      <Balloon tone="blue" rx={11.48 * scale} right={106} top={40} />
    </>
  );
}

/** Gold birthday ring around an avatar (outer box `outer`, stroke `stroke`). */
export function GoldRing({ outer, stroke = 2, children, className = "", label }) {
  const id = useId().replace(/[:]/g, "");
  const r = outer / 2 - stroke / 2;
  return (
    <span className={`bday-avr ${className}`.trim()} style={{ "--bday-o": `${outer}px` }} role={label ? "img" : undefined} aria-label={label || undefined}>
      <svg className="bday-rg" width={outer} height={outer} viewBox={`0 0 ${outer} ${outer}`} aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#FFE39A" />
            <stop offset="0.3333" stopColor="#FFB648" />
            <stop offset="0.6667" stopColor="#FF7A6B" />
            <stop offset="1" stopColor="#FFD36E" />
          </linearGradient>
        </defs>
        <circle className="bday-rg-glow" cx={outer / 2} cy={outer / 2} r={r} fill="none" stroke={`url(#g${id})`} strokeWidth={stroke} opacity=".28" style={{ filter: `blur(${stroke}px)` }} />
        <circle cx={outer / 2} cy={outer / 2} r={r} fill="none" stroke={`url(#g${id})`} strokeWidth={stroke} />
      </svg>
      {children}
    </span>
  );
}

/** The small cake badge on a friend's avatar on their birthday. */
export function CakeBadge() {
  return (
    <span className="bday-cbadge" aria-hidden="true">
      <Cake className="bday-cbadge-ic" />
    </span>
  );
}

/** Four-point stars around the owner page (fixed places, gold). */
export function Sparkles({ points }) {
  return (
    <svg className="bday-stars" aria-hidden="true" focusable="false">
      {points.map(([x, y, s], i) => (
        <path key={i} transform={`translate(${x} ${y}) scale(${s})`} d="M0 -6C.8 -1.6 1.6 -.8 6 0C1.6 .8 .8 1.6 0 6C-.8 1.6 -1.6 .8 -6 0C-1.6 -.8 -.8 -1.6 0 -6Z" fill="#FFE08A" />
      ))}
    </svg>
  );
}
