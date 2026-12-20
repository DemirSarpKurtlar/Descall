/**
 * The wheel of Günlük çark draft A: slice size = odds, outer tone band, icon + label per slice,
 * blue pointer, hub with the Descall mark. Rotation and the pointer tick are driven by refs
 * (DailyWheelDialog), never by a React state per frame.
 */
import { memo, useId } from "react";
import { Coins, Diamond, ShieldCheck, Ticket, TShirt } from "../../ui/Icon.jsx";
import { DescallMark } from "../../social/AdminBadge.jsx";
import { useLocale } from "../../../context/LocaleContext";
import { BY_ID, SLICES, SLICE_LABEL, arcPath, labelFlipped, point } from "../../../lib/dailyWheel.js";

export const REWARD_ICONS = { coins: Coins, ticket: Ticket, tshirt: TShirt, shield: ShieldCheck, diamond: Diamond };

/** Reward glyph circle (.rg in the draft). */
export function RewardGlyph({ id, size = 40, sq = false }) {
  const r = BY_ID[id] || BY_ID.c15;
  const Ic = REWARD_ICONS[r.icon] || Coins;
  return (
    <span className={`dwh-rg${sq ? " is-sq" : ""}`} style={{ "--t": r.tone, width: size, height: size }} aria-hidden="true">
      <Ic size={Math.round(size * 0.5)} weight="fill" />
    </span>
  );
}

export const WheelSvg = memo(function WheelSvg({ hi = null, turn = 0 }) {
  const { t } = useLocale();
  const id = `dwh-base-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg className="dwh-disc" viewBox="-200 -200 400 400" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={id} cx="50%" cy="45%" r="60%">
          <stop offset="0" stopColor="#2b3052" />
          <stop offset="1" stopColor="#151829" />
        </radialGradient>
      </defs>
      <circle r="198" fill="#0f1120" />
      <circle r="196" fill="none" stroke="rgba(255,255,255,.16)" strokeWidth="1.5" />
      <circle r="186" fill={`url(#${id})`} />
      {SLICES.map((sl, i) => {
        const tone = BY_ID[sl.id].tone;
        return (
          <g key={sl.id}>
            <path d={arcPath(sl.a0, sl.a1, 0.01, 186)} fill={`rgba(255,255,255,${i % 2 ? 0.035 : 0.075})`} />
            <path d={arcPath(sl.a0, sl.a1, 168, 186)} fill={`rgba(${tone},.62)`} />
            {hi === sl.id ? <path className="dwh-slice-hi" data-wheel-hi={sl.id} d={arcPath(sl.a0, sl.a1, 0.01, 186)} fill={`rgba(${tone},.30)`} stroke={`rgba(${tone},1)`} strokeWidth="2.5" /> : null}
          </g>
        );
      })}
      {SLICES.map((sl) => {
        const [x, y] = point(sl.a0, 186);
        return <line key={`l-${sl.id}`} x1="0" y1="0" x2={Math.round(x * 100) / 100} y2={Math.round(y * 100) / 100} stroke="rgba(255,255,255,.16)" strokeWidth="1.2" />;
      })}
      {SLICES.map((sl) => {
        const r = BY_ID[sl.id];
        const m = (sl.a0 + sl.a1) / 2;
        const small = sl.a1 - sl.a0 < 15;
        const sc = small ? 0.068 : 0.11;
        const rr = small ? 150 : 132;
        const col = r.kind === "coin" ? "#FFD98A" : `rgb(${r.tone})`;
        const Ic = REWARD_ICONS[r.icon];
        const raw = SLICE_LABEL[sl.id];
        const label = raw ? (raw.startsWith("dwh.") ? t(raw) : raw) : "";
        return (
          <g key={`g-${sl.id}`}>
            <g transform={`rotate(${m}) translate(0,-${rr}) scale(${sc}) translate(-128,-128)`} color={col}>
              <Ic size={256} weight="fill" color={col} />
            </g>
            {label ? (
              <text
                transform={`rotate(${m}) translate(0,-92)${labelFlipped(m, turn) ? " rotate(180)" : ""}`}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize="19"
                fontWeight="800"
                fill="rgba(255,255,255,.94)"
                letterSpacing="-.3"
                className="dwh-lbl"
              >
                {label}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
});

function Pointer({ ptrRef }) {
  const id = `dwh-pg-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg className="dwh-ptr" ref={ptrRef} viewBox="0 0 34 44" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9DB2FF" />
          <stop offset="1" stopColor="#587AF6" />
        </linearGradient>
      </defs>
      <path d="M17 43 L4 16 A14 14 0 1 1 30 16 Z" fill={`url(#${id})`} stroke="rgba(255,255,255,.6)" strokeWidth="1.2" />
      <circle cx="17" cy="13" r="4.5" fill="#fff" />
    </svg>
  );
}

/**
 * size in px; rot = resting rotation (degrees); turn = where a ref-driven wheel will rest
 * (labels read upright there; defaults to rot); hi = highlighted slice; dim = solid after the
 * result; lock = node drawn over the wheel (countdown).
 */
export default function WheelDisc({ size, rot = 0, turn = null, hi = null, dim = false, done = false, lock = null, rotRef = null, ptrRef = null, label = null, mini = false }) {
  return (
    <div
      className={`dwh-wheel${dim ? " is-dim" : ""}${done ? " is-done" : ""}${mini ? " is-mini" : ""}`}
      style={{ width: size, height: size }}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      data-wheel-size={size}
    >
      <div className="dwh-glow" />
      <Pointer ptrRef={ptrRef} />
      <div className="dwh-rot" ref={rotRef} style={{ transform: `rotate(${rot}deg)` }}>
        <WheelSvg hi={hi} turn={turn == null ? rot : turn} />
      </div>
      <div className="dwh-hub">
        <DescallMark size={Math.max(6, Math.round(size * 0.12 * 0.755))} className="dwh-mark" />
      </div>
      {lock ? <div className="dwh-lock">{lock}</div> : null}
    </div>
  );
}
