import { useId } from "react";

/**
 * Event covers: an uploaded picture, or one of the ready-made drawings (no upload needed).
 * Drawings follow docs/design/server-events/draft-a.html (400x160, slice); original art,
 * flat shapes only, no text.
 */
function Art({ preset, uid }) {
  const g = (n) => `${uid}-${n}`;
  const url = (n) => `url(#${g(n)})`;
  switch (preset) {
    case "cards":
      return (
        <>
          <defs>
            <linearGradient id={g("bg")} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1c2a6e" /><stop offset="1" stopColor="#46207a" /></linearGradient>
            <radialGradient id={g("glow")} cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#ffd9a0" stopOpacity=".9" /><stop offset="1" stopColor="#ffd9a0" stopOpacity="0" /></radialGradient>
          </defs>
          <rect width="400" height="160" fill={url("bg")} />
          <ellipse cx="200" cy="190" rx="260" ry="90" fill="#1a6b5a" opacity=".55" />
          <ellipse cx="200" cy="190" rx="230" ry="74" fill="#22806a" opacity=".5" />
          <g transform="translate(92 62) rotate(-4)">
            {["#e24a5a", "#3d63e0", "#1d1f2c", "#e5a72e", "#e24a5a", "#3d63e0"].map((c, i) => (
              <g key={i}>
                <rect x={i * 34} y="0" width="30" height="42" rx="5" fill="#f3efe4" />
                <circle cx={i * 34 + 15} cy="17" r="6" fill={c} />
              </g>
            ))}
            <rect x="-6" y="44" width="212" height="10" rx="4" fill="#7a4a2a" />
          </g>
          <circle cx="340" cy="34" r="40" fill={url("glow")} opacity=".35" />
        </>
      );
    case "film":
      return (
        <>
          <defs>
            <linearGradient id={g("bg")} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#0f1640" /><stop offset="1" stopColor="#3c1b5e" /></linearGradient>
            <linearGradient id={g("beam")} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#9fb2ff" stopOpacity=".55" /><stop offset="1" stopColor="#9fb2ff" stopOpacity="0" /></linearGradient>
          </defs>
          <rect width="400" height="160" fill={url("bg")} />
          <circle cx="320" cy="42" r="22" fill="#ffe7b6" opacity=".9" />
          <circle cx="330" cy="36" r="20" fill="#1c1848" />
          <g fill="#fff" opacity=".7"><circle cx="40" cy="30" r="1.5" /><circle cx="110" cy="18" r="1.2" /><circle cx="250" cy="24" r="1.4" /><circle cx="370" cy="96" r="1.2" /><circle cx="180" cy="40" r="1" /></g>
          <polygon points="60,96 400,30 400,150" fill={url("beam")} />
          <rect x="20" y="78" width="56" height="40" rx="8" fill="#2b2f5a" />
          <circle cx="76" cy="98" r="10" fill="#c9d4ff" />
          <g transform="translate(130 112) rotate(-6)">
            <rect width="260" height="34" fill="#161833" />
            <g fill="#0b0c1e">{[8, 38, 68, 98, 128, 158, 188, 218].map((x) => <rect key={x} x={x} y="4" width="10" height="6" rx="1.5" />)}</g>
            <g fill="#5b6dd6" opacity=".55">{[8, 66, 124, 182].map((x) => <rect key={x} x={x} y="13" width="50" height="14" />)}</g>
          </g>
        </>
      );
    case "books":
      return (
        <>
          <defs>
            <linearGradient id={g("bg")} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2a2f6e" /><stop offset=".62" stopColor="#5a3e86" /><stop offset=".62" stopColor="#1b3466" /><stop offset="1" stopColor="#14204a" /></linearGradient>
          </defs>
          <rect width="400" height="160" fill={url("bg")} />
          <circle cx="300" cy="99" r="34" fill="#ffc48a" opacity=".75" />
          <rect x="0" y="99" width="400" height="61" fill="#172a5a" />
          <g stroke="#8fb0ff" strokeOpacity=".35" strokeWidth="2"><line x1="230" y1="110" x2="370" y2="110" /><line x1="250" y1="120" x2="350" y2="120" /><line x1="270" y1="130" x2="330" y2="130" /></g>
          <g transform="translate(70 66)">
            <rect x="0" y="54" width="120" height="16" rx="3" fill="#e57d5a" />
            <rect x="8" y="38" width="104" height="16" rx="3" fill="#6d8cff" />
            <rect x="2" y="22" width="112" height="16" rx="3" fill="#e9c46a" />
            <rect x="14" y="6" width="90" height="16" rx="3" fill="#b18cff" />
            <rect x="108" y="24" width="14" height="46" rx="3" fill="#3ecf8e" transform="rotate(12 115 47)" />
          </g>
        </>
      );
    case "music":
      return (
        <>
          <defs>
            <linearGradient id={g("bg")} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#14245a" /><stop offset="1" stopColor="#4a1a5e" /></linearGradient>
          </defs>
          <rect width="400" height="160" fill={url("bg")} />
          <circle cx="200" cy="84" r="58" fill="#0d0f24" />
          <circle cx="200" cy="84" r="44" fill="none" stroke="#2a2f55" strokeWidth="2" />
          <circle cx="200" cy="84" r="30" fill="none" stroke="#2a2f55" strokeWidth="2" />
          <circle cx="200" cy="84" r="14" fill="#ff6a84" />
          <circle cx="200" cy="84" r="3" fill="#0d0f24" />
          <g fill="#8aa2ff" opacity=".85">{[40, 54, 68, 82, 96].map((x, i) => <rect key={x} x={x} y={88 - [12, 26, 18, 32, 10][i]} width="7" height={[12, 26, 18, 32, 10][i] * 2} rx="3.5" />)}</g>
          <g fill="#ff8aa0" opacity=".85">{[298, 312, 326, 340, 354].map((x, i) => <rect key={x} x={x} y={88 - [16, 30, 12, 24, 14][i]} width="7" height={[16, 30, 12, 24, 14][i] * 2} rx="3.5" />)}</g>
        </>
      );
    case "games":
      return (
        <>
          <defs>
            <linearGradient id={g("bg")} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#102a5c" /><stop offset="1" stopColor="#2f1866" /></linearGradient>
          </defs>
          <rect width="400" height="160" fill={url("bg")} />
          <g transform="translate(130 46)">
            <path d="M30 6h80a30 30 0 0 1 29 22l9 36a16 16 0 0 1-27 15l-16-17H35L19 79A16 16 0 0 1-8 64l9-36A30 30 0 0 1 30 6z" fill="#d9defc" />
            <rect x="24" y="28" width="22" height="7" rx="3" fill="#2b2f5a" />
            <rect x="31.5" y="20.5" width="7" height="22" rx="3" fill="#2b2f5a" />
            <circle cx="104" cy="26" r="6" fill="#ff6a84" />
            <circle cx="116" cy="38" r="6" fill="#3ecf8e" />
            <circle cx="92" cy="38" r="6" fill="#e9c46a" />
            <circle cx="104" cy="50" r="6" fill="#587af6" />
          </g>
          <g fill="#fff" opacity=".6"><circle cx="40" cy="30" r="1.5" /><circle cx="350" cy="26" r="1.4" /><circle cx="370" cy="120" r="1.2" /><circle cx="60" cy="128" r="1.2" /></g>
        </>
      );
    case "party":
      return (
        <>
          <defs>
            <linearGradient id={g("bg")} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#0d1236" /><stop offset="1" stopColor="#2d1452" /></linearGradient>
          </defs>
          <rect width="400" height="160" fill={url("bg")} />
          <g stroke="#ffcf7a" strokeWidth="2.5" strokeLinecap="round" opacity=".85">
            {[[300, 14], [322, 26], [326, 46], [314, 64], [286, 64], [274, 46], [278, 26]].map(([x, y]) => <line key={`${x}-${y}`} x1="300" y1="40" x2={x} y2={y} />)}
          </g>
          <g stroke="#ff8aa0" strokeWidth="2" strokeLinecap="round" opacity=".8">
            {[[90, 38], [106, 48], [104, 68], [76, 68], [74, 48]].map(([x, y]) => <line key={`${x}-${y}`} x1="90" y1="56" x2={x} y2={y} />)}
          </g>
          <g stroke="#8aa2ff" strokeWidth="2" strokeLinecap="round" opacity=".8">
            {[[200, 84], [214, 92], [212, 110], [188, 110], [186, 92]].map(([x, y]) => <line key={`${x}-${y}`} x1="200" y1="100" x2={x} y2={y} />)}
          </g>
          <g fill="#fff" opacity=".7"><circle cx="40" cy="20" r="1.4" /><circle cx="150" cy="30" r="1.2" /><circle cx="220" cy="14" r="1.6" /><circle cx="360" cy="90" r="1.2" /><circle cx="30" cy="120" r="1.2" /></g>
          <rect x="0" y="138" width="400" height="22" fill="#0a0c24" opacity=".8" />
        </>
      );
    case "night":
      return (
        <>
          <defs>
            <linearGradient id={g("bg")} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0b1033" /><stop offset="1" stopColor="#3a1f6b" /></linearGradient>
          </defs>
          <rect width="400" height="160" fill={url("bg")} />
          <circle cx="90" cy="48" r="24" fill="#ffe7b6" opacity=".9" />
          <circle cx="100" cy="42" r="22" fill="#0e1338" />
          <g fill="#fff" opacity=".75"><circle cx="160" cy="26" r="1.5" /><circle cx="230" cy="40" r="1.2" /><circle cx="300" cy="18" r="1.6" /><circle cx="360" cy="52" r="1.2" /><circle cx="40" cy="96" r="1" /><circle cx="270" cy="70" r="1" /></g>
          <path d="M0 132 L60 104 L110 122 L170 92 L230 118 L290 96 L350 116 L400 100 V160 H0 Z" fill="#17143e" />
          <path d="M0 146 L80 126 L150 140 L230 120 L310 138 L400 124 V160 H0 Z" fill="#0c0b26" />
        </>
      );
    case "stage":
    default:
      return (
        <>
          <defs>
            <linearGradient id={g("bg")} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2c1656" /><stop offset="1" stopColor="#142458" /></linearGradient>
            <linearGradient id={g("spot")} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c9b8ff" stopOpacity=".55" /><stop offset="1" stopColor="#c9b8ff" stopOpacity="0" /></linearGradient>
          </defs>
          <rect width="400" height="160" fill={url("bg")} />
          <polygon points="90,0 130,0 230,160 20,160" fill={url("spot")} opacity=".75" />
          <polygon points="290,0 320,0 390,160 190,160" fill={url("spot")} opacity=".5" />
          <rect x="0" y="128" width="400" height="32" fill="#120c2c" />
          <g transform="translate(176 46)">
            <rect x="12" y="0" width="24" height="44" rx="12" fill="#d9defc" />
            <path d="M4,30a20,20,0,0,0,40,0" fill="none" stroke="#d9defc" strokeWidth="4" />
            <rect x="22" y="50" width="4" height="32" fill="#d9defc" />
            <rect x="10" y="80" width="28" height="4" rx="2" fill="#d9defc" />
          </g>
          <g fill="#ff6a84" opacity=".85">{[[250, 70, 30], [262, 58, 54], [274, 74, 22], [286, 64, 42], [298, 78, 14]].map(([x, y, h]) => <rect key={x} x={x} y={y} width="6" height={h} rx="3" />)}</g>
          <g fill="#8aa2ff" opacity=".85">{[[96, 74, 22], [108, 62, 46], [120, 70, 30], [132, 78, 14]].map(([x, y, h]) => <rect key={x} x={x} y={y} width="6" height={h} rx="3" />)}</g>
        </>
      );
  }
}

export default function ServerEventCover({ event, preset, url, className = "", alt = "" }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const src = url ?? event?.coverUrl ?? null;
  const p = preset ?? event?.coverPreset ?? "stage";
  return (
    <div className={`sev-cover ${className}`}>
      {src ? (
        <img src={src} alt={alt} loading="lazy" draggable={false} />
      ) : (
        <svg viewBox="0 0 400 160" preserveAspectRatio="xMidYMid slice" role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true} focusable="false">
          <Art preset={p} uid={uid} />
        </svg>
      )}
    </div>
  );
}
