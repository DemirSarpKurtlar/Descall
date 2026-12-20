/**
 * Descall Yılın player, draft A "Gece Işıkları" (docs/design/descall-year/draft-a.html): the
 * draft's own time-driven engine ported to the app. A 393 x 852 stage, 12 slides (or fewer: a
 * slide whose number is unknown or zero is not in deck.slides), each slide = aurora (three blobs,
 * stars, grain, a light sweep) + absolutely placed content at the draft's px positions. Every
 * frame is a pure function of (slide, t), so pause / hold / seek / Reduce Motion are exact.
 *
 * Motion is transform / opacity only: the draft's enter blur and exit brightness are replaced by
 * a dark veil's opacity (same look, no filter animation), the hour dial's SVG line lengths by
 * scaleX on rotated bars, bar heights by scaleY. Reduce Motion = every slide at its final state,
 * 220 ms opacity between slides.
 *
 * All text comes in ready (lib/yearRecap/model.js buildDeck: translated, names escaped).
 * The rAF loop runs only while a slide is playing; paused / held / hidden / at the end = no frames.
 */

import { ic, markGlyph, markTile } from "./yearArt.js";
import { PALETTES, STREAK_CHIPS, SLIDE_MS, esc, fmtNum } from "../../lib/yearRecap/model.js";
import { drawBadge } from "../../lib/storyRender.js";

export { ic, markGlyph, markTile };

export const STAGE_W = 393;
export const STAGE_H = 852;
export const CARD_W = 1080;
export const CARD_H = 1920;

/* ---- math (draft) ---------------------------------------------------------- */

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, p) => a + (b - a) * p;
const P = (t, s, d) => clamp((t - s) / d);
export const ease = {
  o3: (x) => 1 - Math.pow(1 - x, 3),
  o5: (x) => 1 - Math.pow(1 - x, 5),
  ox: (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x)),
  io: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  /* underdamped spring on a normalised 0..1 timeline (settles at 1) */
  sp: (x, z = 0.42, w = 13) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * x) * (Math.cos(wd * x) + ((z * w) / wd) * Math.sin(wd * x));
  },
};
const EP = (t, s, d, f = ease.o3) => f(P(t, s, d));

function h(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

/** transform + opacity only (the draft's st() without its blur). */
function st(e, o) {
  if (!e) return;
  const x = o.x || 0;
  const y = o.y || 0;
  const s = o.s == null ? 1 : o.s;
  const r = o.r || 0;
  const sx = o.sx == null ? s : o.sx;
  const sy = o.sy == null ? s : o.sy;
  e.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) rotate(${r.toFixed(2)}deg) scale(${sx.toFixed(4)},${sy.toFixed(4)})`;
  if (o.o != null) e.style.opacity = clamp(o.o).toFixed(3);
}

/* ---- art ------------------------------------------------------------------- */

let UID = 0;
/** DM streak flame, "rose" tier (same paths as components/streaks/StreakIcons.jsx). */
export function flame(size) {
  const T = ["#ff7cb5", "#c4258c", "#ffd6ea"];
  UID += 1;
  const id = `dyrfl${UID}`;
  return `<svg class="flame" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="${id}" x1=".2" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="${T[0]}"/><stop offset="1" stop-color="${T[1]}"/></linearGradient></defs><g class="fl-b"><path d="M19.5 41.5C13 38 11.2 31.6 13.4 25.2C15.4 30.6 18.4 32.8 21 33.8Z" fill="url(#${id})" opacity=".9"/><path d="M44.5 41.5C51 38 52.8 31.6 50.6 25.2C48.6 30.6 45.6 32.8 43 33.8Z" fill="url(#${id})" opacity=".9"/><path d="M32 5C36.5 15.5 48.5 21.5 48.5 37.5C48.5 49.8 40.8 58.5 32 58.5C23.2 58.5 15.5 49.8 15.5 37.5C15.5 29.5 19.5 24.5 23.8 19.6C24.8 25.4 27 28.6 30 29.8C28.8 21.6 29.6 12.8 32 5Z" fill="url(#${id})"/><path d="M32 27.5C35.2 33.6 41.2 37.6 41.2 45C41.2 51 37.2 54.6 32 54.6C26.8 54.6 22.8 51 22.8 45C22.8 40 26.6 37 28.9 33.2C30 36.2 31 37.2 32.2 37.4C31.4 34.2 31.4 30.8 32 27.5Z" fill="${T[2]}" opacity=".92"/></g></svg>`;
}

/** Badge placeholder; paintBadges() draws the real special badge art (storyRender drawBadge) into it. */
export function badgeSlot(id, size) {
  return `<canvas class="bdg" data-badge="${esc(id)}" data-size="${size}" width="${size}" height="${size}" style="width:${size}px;height:${size}px" aria-hidden="true"></canvas>`;
}
export function paintBadges(root) {
  const dpr = Math.min(3, (typeof window !== "undefined" && window.devicePixelRatio) || 1);
  root.querySelectorAll("canvas.bdg[data-badge]").forEach((c) => {
    if (c.dataset.painted) return;
    const size = Number(c.dataset.size) || 54;
    // The card is drawn at 1080 px and scaled down; draw at the size it really gets on screen.
    const scale = Number(c.dataset.k || 1);
    const px = Math.max(8, Math.round(size * dpr * scale));
    c.width = px;
    c.height = px;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(px / 64, 0, 0, px / 64, 0, 0);
    try {
      drawBadge(ctx, c.dataset.badge);
      c.dataset.painted = "1";
    } catch {
      /* unknown badge: leave the slot empty */
    }
  });
}

/** Avatar: the photo when there is one (falls back to the initial), else gradient + initial. */
export function av(p, size, ring) {
  const name = String(p?.name || "?");
  const hue = Number.isFinite(p?.hue) ? p.hue : 220;
  const initial = esc(Array.from(name.trim())[0] || "?");
  const img = p?.url ? `<img src="${esc(p.url)}" alt="" draggable="false" referrerpolicy="no-referrer" crossorigin="anonymous">` : "";
  return `<span class="av" style="--h:${hue};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px${ring ? `;box-shadow:0 0 0 ${ring}` : ""}"><b>${initial}</b>${img}</span>`;
}
/** Reaction emoji are content (drawn by the system emoji font), never an icon. */
const rx = (e, size) => `<span class="rx" style="font-size:${size}px">${esc(e)}</span>`;

/* ---- kinetic words ------------------------------------------------------------ */

function kin(el, html) {
  // html may hold <b> tags: split on spaces outside tags, keep tags inside words.
  const words = String(html).split(/ (?![^<]*>)/);
  el.innerHTML = words.map((w) => `<span class="kw"><span>${w}</span></span>`).join(" ");
  return [...el.querySelectorAll(".kw>span")];
}
function kinUpd(spans, t, start, stag = 70, dur = 620, f = ease.o5, dist = 1.05) {
  spans.forEach((s, i) => {
    const p = f(P(t, start + i * stag, dur));
    s.style.transform = `translateY(${((1 - p) * dist * 100).toFixed(1)}%)`;
    s.style.opacity = p > 0 ? 1 : 0;
  });
}

/* ---- aurora ------------------------------------------------------------------- */

function aBase(root, pal) {
  root.innerHTML = `<div class="a-bg" style="background:${pal[3]}"><i class="ab b1" style="--c:${pal[0]}"></i><i class="ab b2" style="--c:${pal[1]}"></i><i class="ab b3" style="--c:${pal[2]}"></i><i class="a-stars"></i><i class="a-grain"></i><i class="a-sweep"></i></div><div class="a-c"></div>`;
  return { c: root.querySelector(".a-c"), b: [...root.querySelectorAll(".a-bg .ab")], sw: root.querySelector(".a-sweep") };
}
function aBg(B, t, S) {
  const tt = S.still ? 2000 : t;
  B.b.forEach((b, k) => st(b, { x: Math.sin(tt / 2300 + k * 2.1) * 50, y: Math.cos(tt / 2900 + k * 1.3) * 42, s: 1 + Math.sin(tt / 2600 + k) * 0.08 }));
  const p = S.still ? 1 : P(t, 120, 1400);
  st(B.sw, { x: lerp(-420, 520, ease.io(p)), o: Math.sin(p * Math.PI) * 0.9 });
}
const add = (c, cls, top, html, style = "") => {
  const e = h("div", cls, html);
  e.style.cssText = `top:${top}px;${style}`;
  e.dataset.top = String(top);
  c.appendChild(e);
  return e;
};
const fu = (e, t, s, d = 700, dist = 26) => {
  const p = EP(t, s, d, ease.o5);
  st(e, { y: (1 - p) * dist, o: p });
};

/**
 * Text is longer in some languages and with some names than in the draft: when a block would run
 * into the next one, the following blocks move down (never up), so nothing overlaps.
 */
export function reflow(c, gap = 10) {
  const kids = [...c.children].filter((e) => e.dataset.top != null).sort((a, b) => Number(a.dataset.top) - Number(b.dataset.top));
  let shift = 0;
  let prevBottom = -Infinity;
  for (const e of kids) {
    const top = Number(e.dataset.top) + shift;
    if (e.dataset.flow === "no") continue;
    if (top < prevBottom + gap && prevBottom > -Infinity) {
      const d = prevBottom + gap - top;
      shift += d;
    }
    const y = Number(e.dataset.top) + shift;
    e.style.top = `${y}px`;
    prevBottom = y + e.offsetHeight;
  }
}

/* ---- slides --------------------------------------------------------------------- */

const N = (deck) => (n) => fmtNum(Math.round(n), deck.locale);

function me(deck) {
  return { name: deck.meName || "?", url: deck.meAvatar || null, hue: 200 };
}

const BUILD = {
  intro(root, S, deck, T) {
    const B = aBase(root, PALETTES.intro);
    const c = B.c;
    const m = add(c, "", 228, markTile(70), "display:flex;justify-content:center");
    const k = add(c, "a-k", 330, T("dyr.brand"), "text-align:center");
    const yr = add(c, "a-yr", 360, String(deck.year).split("").map((d) => `<span>${d}</span>`).join(""));
    const ds = [...yr.children];
    const l = add(c, "a-h", 520, "", "text-align:center;font-size:27px");
    const w = kin(l, deck.L.introHello);
    const p = add(c, "a-p", 610, deck.L.introLede, "text-align:center");
    const tap = add(c, "a-tap", 760, `${ic("HandTap", 20)} ${deck.L.introTap}`);
    return (t) => {
      aBg(B, t, S);
      const ms = ease.sp(P(t, 100, 1100));
      st(m, { s: 0.4 + 0.6 * ms, o: P(t, 100, 300), r: (1 - ms) * -20 });
      fu(k, t, 350);
      ds.forEach((d, i) => {
        const q = ease.sp(P(t, 500 + i * 110, 1000), 0.5, 12);
        st(d, { y: (1 - q) * 120, o: P(t, 500 + i * 110, 200), r: (1 - q) * 12 });
      });
      kinUpd(w, t, 1250, 70);
      fu(p, t, 1800);
      fu(tap, t, 2400);
      if (!S.still && !S.reduced && t > 2400) tap.style.opacity = String(0.55 + 0.45 * Math.cos((t - 2400) / 380));
    };
  },

  first(root, S, deck, T) {
    const B = aBase(root, PALETTES.first);
    const c = B.c;
    const L = deck.L;
    const k = add(c, "a-k", 170, T("dyr.firstK"));
    const clk = add(c, "a-clock", 220, "");
    const date = add(c, "a-h", 340, L.firstDate, "font-size:26px;opacity:.85");
    const h1 = add(c, "a-h", 420, "");
    const w = kin(h1, L.firstTitle);
    const p = add(c, "a-p", 500, L.firstLine);
    const bub = add(c, "gl a-bub", 590, `${av(L.firstAvatar, 46)}<div><div class="dots"><i></i><i></i><i></i></div><small>${ic("Lock", 13)} ${L.firstLock}</small></div>`);
    const seq = L.firstClock;
    return (t) => {
      aBg(B, t, S);
      fu(k, t, 150);
      const idx = Math.min(seq.length - 1, Math.max(0, Math.floor((t - 400) / 210)));
      const sub = S.still ? 1 : clamp(((t - 400) % 210) / 210);
      clk.textContent = S.still || t > 400 + 210 * 6 ? seq[5] : seq[idx];
      st(clk, { o: P(t, 300, 200), y: idx < 5 && !S.still ? (1 - ease.o3(sub)) * -10 : 0, s: idx === 5 || S.still ? 1 + 0.06 * Math.sin(Math.PI * P(t, 1450, 400)) : 1 });
      fu(date, t, 1500);
      kinUpd(w, t, 1800);
      fu(p, t, 2300);
      fu(bub, t, 2700, 800, 40);
    };
  },

  voice(root, S, deck, T) {
    const B = aBase(root, PALETTES.voice);
    const c = B.c;
    const fmt = N(deck);
    const k = add(c, "a-k", 170, T("dyr.voiceK"));
    const big = add(c, "a-big", 200, "0", "font-size:104px");
    const hh = add(c, "a-h", 312, T("dyr.voiceUnit"));
    const eq = add(c, "a-eq", 390, Array.from({ length: 26 }, () => "<i></i>").join(""));
    const bars = [...eq.children];
    const mx = Math.max(1, ...deck.voiceMonths);
    const c1 = add(c, "gl a-chip", 548, `<span class="a-ico">${ic("Clock", 22)}</span><span>${deck.L.voiceChip1}</span>`);
    const c2 = deck.L.voiceChip2 ? add(c, "gl a-chip", 626, `<span class="a-ico">${ic("Trophy", 22)}</span><span>${deck.L.voiceChip2}</span>`) : null;
    return (t) => {
      aBg(B, t, S);
      fu(k, t, 150);
      const p = EP(t, 300, 1900, ease.ox);
      big.textContent = fmt(deck.minutes * p);
      st(big, { o: P(t, 300, 200), s: 0.94 + 0.06 * p });
      fu(hh, t, 700);
      const tt = S.still ? 1300 : t;
      bars.forEach((b, i) => {
        const base = deck.voiceMonths[i % 12] / mx;
        const live = 0.35 + 0.65 * Math.abs(Math.sin(tt / 260 + i * 0.7)) * (0.6 + 0.4 * base);
        const g = EP(t, 500 + i * 30, 600);
        b.style.transform = `scaleY(${((12 + 108 * live * g) / 120).toFixed(4)})`;
        b.style.opacity = String(0.35 + 0.65 * g);
      });
      fu(c1, t, 2400);
      if (c2) fu(c2, t, 2800);
    };
  },

  messages(root, S, deck, T) {
    const B = aBase(root, PALETTES.messages);
    const c = B.c;
    const fmt = N(deck);
    const mm = deck.msgMonths;
    const mx = Math.max(1, ...mm);
    const hi = mm.indexOf(mx);
    const k = add(c, "a-k", 170, T("dyr.msgK"));
    const big = add(c, "a-big", 200, "0", "font-size:104px");
    const hh = add(c, "a-h", 312, T("dyr.msgUnit"));
    const card = add(c, "gl", 390, `<div style="padding:18px 16px 14px"><div class="a-k" style="font-size:11px;margin:0 4px 14px">${T("dyr.msgMonths")}</div><div class="a-bars">${mm.map((v, i) => `<i class="${i === hi ? "hi" : ""}"></i>`).join("")}</div><div class="a-ml">${deck.monthLetters.map((m) => `<span>${m}</span>`).join("")}</div></div>`);
    const bs = [...card.querySelectorAll(".a-bars i")];
    const p = deck.L.msgBusy ? add(c, "a-p", 640, deck.L.msgBusy.replace(/<b>/g, "<b style='color:#fff'>")) : null;
    return (t) => {
      aBg(B, t, S);
      fu(k, t, 150);
      const q = EP(t, 300, 1800, ease.ox);
      big.textContent = fmt(deck.messages * q);
      st(big, { o: P(t, 300, 200) });
      fu(hh, t, 700);
      fu(card, t, 1100, 700, 40);
      bs.forEach((b, i) => {
        const g = ease.sp(P(t, 1400 + i * 70, 900), 0.55, 12);
        b.style.transform = `scaleY(${((mm[i] / mx) * g).toFixed(4)})`;
      });
      if (p) fu(p, t, 2600);
    };
  },

  friends(root, S, deck, T) {
    const B = aBase(root, PALETTES.friends);
    const c = B.c;
    const fmt = N(deck);
    const k = add(c, "a-k", 170, T("dyr.frK"));
    const hh = add(c, "a-h", 196, "");
    const w = kin(hh, T("dyr.frTitle"));
    const fr = deck.friends;
    const rows = fr.map((f, i) => add(c, `gl a-fr${i === 0 ? " top" : ""}`, 300 + i * 104, `<span class="rk">${i + 1}</span>${av({ name: f.raw, url: f.avatarUrl, hue: f.hue }, i === 0 ? 58 : 50)}<span class="fn"><b>${f.name}</b><small>${esc(f.sub || "")}</small></span><span class="mn"><em class="y-num">0</em><small>${T("dyr.frUnit")}</small></span>`));
    const nums = rows.map((r) => r.querySelector(".mn em"));
    const note = add(c, "a-p", 300 + Math.max(3, fr.length) * 104 + 28, `${ic("Lock", 15)} <span>${T("dyr.frNote")}</span>`, "font-size:13.5px;display:flex;gap:8px;align-items:flex-start;opacity:.8");
    const n = fr.length;
    return (t) => {
      aBg(B, t, S);
      fu(k, t, 150);
      kinUpd(w, t, 300);
      rows.forEach((r, i) => {
        const s0 = 900 + (n - 1 - i) * 260;
        const q = ease.sp(P(t, s0, 1000), 0.6, 12);
        st(r, { x: (1 - q) * 360, o: P(t, s0, 250) });
        nums[i].textContent = fmt(fr[i].minutes * EP(t, s0 + 200, 1300, ease.ox));
      });
      const o = EP(t, 2600, 700, ease.o5);
      st(note, { y: (1 - o) * 26, o: o * 0.8 });
    };
  },

  streak(root, S, deck, T) {
    const B = aBase(root, PALETTES.streak);
    const c = B.c;
    const L = deck.L;
    const glow = add(c, "a-glow", 150, "", "left:76px;right:auto;width:240px;height:240px;background:radial-gradient(closest-side,rgba(255,124,181,.65),transparent)");
    glow.dataset.flow = "no";
    const fl = add(c, "", 170, flame(190), "display:flex;justify-content:center");
    const big = add(c, "a-big", 370, "0", "text-align:center;font-size:120px");
    const hh = add(c, "a-h", 478, T("dyr.stUnit"), "text-align:center;font-size:24px");
    const pair = add(c, "a-pair", 530, `${av(me(deck), 44)}${L.streakWith ? av(L.streakWith, 44) : av({ name: "?", hue: 320 }, 44)}`);
    const p = add(c, "a-p", 590, L.streakLine, "text-align:center");
    const ms = add(c, "a-ms", 700, STREAK_CHIPS.map((m) => `<span>${flame(13)}${m}</span>`).join(""));
    const chips = [...ms.children];
    const n2 = L.streakNext ? add(c, "a-p", 744, L.streakNext, "text-align:center;font-size:13.5px;opacity:.75") : null;
    const fb = fl.querySelector(".fl-b");
    return (t) => {
      aBg(B, t, S);
      const g = ease.sp(P(t, 200, 1300), 0.38, 11);
      st(fl, { s: 0.3 + 0.7 * g, o: P(t, 200, 200), y: (1 - g) * 40 });
      if (fb) {
        fb.style.transformOrigin = "32px 58px";
        fb.style.transform = S.still || S.reduced ? "none" : `scale(${1 + 0.035 * Math.sin(t / 140)},${1 + 0.05 * Math.sin(t / 170 + 1)})`;
      }
      st(glow, { s: 0.8 + 0.25 * g + (S.still || S.reduced ? 0 : 0.05 * Math.sin(t / 300)), o: 0.9 * P(t, 200, 600) });
      const q = EP(t, 500, 2000, ease.o3);
      const n = Math.round(deck.streakDays * q);
      big.textContent = fmtNum(n, deck.locale);
      st(big, { o: P(t, 450, 200) });
      chips.forEach((ch, i) => ch.classList.toggle("on", n >= STREAK_CHIPS[i]));
      fu(hh, t, 1500);
      fu(pair, t, 1900);
      fu(p, t, 2200);
      fu(ms, t, 900);
      if (n2) {
        const o = EP(t, 2900, 700, ease.o5);
        st(n2, { y: (1 - o) * 26, o: o * 0.75 });
      }
    };
  },

  hour(root, S, deck, T) {
    const B = aBase(root, PALETTES.hour);
    const c = B.c;
    const R0 = 70;
    const R1 = 132;
    const ph = deck.peakHour;
    const k = add(c, "a-k", 160, T("dyr.hrK"));
    // Each hour bar is a rounded div from the inner circle outwards, rotated to its hour; its
    // length grows with scaleX (the draft animates an SVG line end).
    const bars = deck.hours.map((v, i) => {
      const deg = (i / 24) * 360 - 90;
      const hiB = i === ph;
      const cap = hiB ? 11 : 8;
      const len = (R1 - R0) * (v / 100) + cap;
      return `<i class="hb${hiB ? " hi" : ""}" style="transform:rotate(${deg}deg) translateX(${R0 - cap / 2}px)"><b data-cap="${(cap / len).toFixed(4)}" style="width:${len.toFixed(1)}px;height:${cap}px;margin-top:${-cap / 2}px;border-radius:${cap / 2}px"></b></i>`;
    }).join("");
    const labels = [0, 6, 12, 18].map((hh2) => {
      const a = (hh2 / 24) * Math.PI * 2 - Math.PI / 2;
      return `<span class="hl" style="left:${(160 + Math.cos(a) * 146).toFixed(1)}px;top:${(160 + Math.sin(a) * 146).toFixed(1)}px">${String(hh2).padStart(2, "0")}</span>`;
    }).join("");
    const dial = add(c, "a-dial", 186, `<div class="a-dw"><i class="a-dc" style="width:${(R0 - 8) * 2}px;height:${(R0 - 8) * 2}px"></i><div class="a-hb">${bars}</div>${labels}<span class="moon">${ic(ph >= 6 && ph < 18 ? "Sun" : "MoonStars", 56, "#fff")}</span></div>`);
    const lines = [...dial.querySelectorAll(".hb b")];
    const moon = dial.querySelector(".moon");
    const big = add(c, "a-clock", 500, `${String(ph).padStart(2, "0")}:00`, "font-size:96px");
    const p = add(c, "a-p", 600, deck.L.hourLine, "text-align:center");
    const wk = add(c, "a-wk", 690, deck.week.map((v, i) => `<div class="${i === deck.peakDay ? "hi" : ""}"><i></i>${deck.dayShort[i]}</div>`).join(""));
    const wb = [...wk.querySelectorAll("i")];
    return (t) => {
      aBg(B, t, S);
      fu(k, t, 150);
      lines.forEach((ln, i) => {
        const q = ease.sp(P(t, 300 + i * 45, 700), 0.55, 12);
        const c0 = Number(ln.dataset.cap) || 0;
        ln.style.transform = `scaleX(${(c0 + (1 - c0) * Math.max(0, q)).toFixed(4)})`;
      });
      const mq = ease.sp(P(t, 1400, 900));
      st(moon, { r: (1 - mq) * -40, s: 0.4 + 0.6 * mq, o: P(t, 1400, 200) });
      const bq = EP(t, 1700, 800, ease.o5);
      st(big, { y: (1 - bq) * 30, o: bq, s: 0.9 + 0.1 * bq });
      fu(p, t, 2100);
      fu(wk, t, 2500);
      wb.forEach((b, i) => {
        const q = ease.sp(P(t, 2600 + i * 60, 800), 0.6, 12);
        b.style.transform = `scaleY(${((deck.week[i] / 100) * q).toFixed(4)})`;
      });
    };
  },

  reaction(root, S, deck, T) {
    const B = aBase(root, PALETTES.reaction);
    const c = B.c;
    const fmt = N(deck);
    const R = deck.reaction;
    const fl = h("div", "a-float");
    c.appendChild(fl);
    const parts = Array.from({ length: 12 }, (_, i) => {
      const e = h("span", "", rx(R.e, 22 + (i % 3) * 8));
      e.style.cssText = "position:absolute;left:0;top:0;opacity:0";
      fl.appendChild(e);
      return e;
    });
    const k = add(c, "a-k", 170, T("dyr.rxK"), "text-align:center");
    const e = add(c, "", 200, rx(R.e, 168), "display:flex;justify-content:center");
    const big = add(c, "a-big", 420, "0", "text-align:center;font-size:100px");
    const hh = add(c, "a-h", 520, T("dyr.rxUnit"), "text-align:center;font-size:26px");
    const p = add(c, "a-p", 568, deck.L.rxLine, "text-align:center");
    const r2 = deck.reactions2;
    const ru = r2.length ? add(c, "gl", 650, `<div style="display:flex;justify-content:space-around;padding:16px 10px">${r2.map((x) => `<span style="display:flex;align-items:center;gap:10px;font-weight:800;font-size:22px">${rx(x.e, 30)}<span class="y-num">${fmt(x.n)}</span></span>`).join("")}</div>`) : null;
    return (t) => {
      aBg(B, t, S);
      fu(k, t, 150);
      const q = ease.sp(P(t, 250, 1100), 0.32, 13);
      st(e, { s: 0.2 + 0.8 * q, r: (1 - q) * -30 + (S.still || S.reduced ? 0 : Math.sin(t / 500) * 3), o: P(t, 250, 150) });
      parts.forEach((pp, i) => {
        const s0 = 900 + i * 260;
        const life = S.still || S.reduced ? -1 : ((t - s0) % 3000) / 3000;
        if (life < 0 || t < s0) {
          pp.style.opacity = "0";
          return;
        }
        const x = 30 + ((i * 73) % 300);
        st(pp, { x: x + Math.sin(life * 6 + i) * 14, y: 860 - life * 760, o: Math.sin(life * Math.PI) * 0.55, r: Math.sin(life * 4 + i) * 20 });
      });
      const n = EP(t, 700, 1600, ease.ox);
      big.textContent = fmt(R.n * n);
      st(big, { o: P(t, 700, 200) });
      fu(hh, t, 1200);
      fu(p, t, 1700);
      if (ru) fu(ru, t, 2300);
    };
  },

  servers(root, S, deck, T) {
    const B = aBase(root, PALETTES.servers);
    const c = B.c;
    const sv = deck.servers;
    const k = add(c, "a-k", 160, T("dyr.svK"), "text-align:center");
    const tiles = sv.tiles.map((x) => `<span class="tile" style="--h:${Number(x.hue) || 0}">${esc(x.letter || "?")}</span>`).join("");
    const orb = add(c, "a-orbit", 196, `<span class="nine">${fmtNum(sv.joined, deck.locale)}</span>${tiles}`);
    const ts = [...orb.querySelectorAll(".tile")];
    const nine = orb.querySelector(".nine");
    if (sv.joined >= 100) nine.style.fontSize = "110px";
    const hh = add(c, "a-h", 520, "", "text-align:center");
    const w = kin(hh, deck.L.svTitle);
    const top = sv.top;
    const card = top ? add(c, "gl a-chip", 590, `<span class="tile" style="width:46px;height:46px;border-radius:14px;display:grid;place-items:center;font-weight:800;font-size:18px;background:linear-gradient(145deg,hsl(${Number(top.hue) || 190} 60% 55%),hsl(${(Number(top.hue) || 190) + 30} 55% 35%));flex:none">${esc(top.letter || "?")}</span><span><b style="font-size:17px">${esc(top.name || "")}</b><br><span style="opacity:.75;font-size:14px">${deck.L.svTop}</span></span>`) : null;
    const p = add(c, "a-p", 700, T("dyr.svNote"), "text-align:center;font-size:13.5px;opacity:.7");
    const nT = ts.length || 1;
    return (t) => {
      aBg(B, t, S);
      fu(k, t, 150);
      const nq = ease.sp(P(t, 200, 1000), 0.4, 12);
      st(nine, { s: 0.3 + 0.7 * nq, o: P(t, 200, 150) });
      const rot = S.still || S.reduced ? 0 : t / 90;
      ts.forEach((e, i) => {
        const q = ease.sp(P(t, 700 + i * 70, 900), 0.55, 12);
        const a = (((i / nT) * 360 + rot) * Math.PI) / 180;
        const r = 128 * q;
        st(e, { x: Math.cos(a) * r, y: Math.sin(a) * r, s: 0.4 + 0.6 * q, o: P(t, 700 + i * 70, 200) });
      });
      kinUpd(w, t, 1600);
      if (card) fu(card, t, 2200);
      const o = EP(t, 2700, 700, ease.o5);
      st(p, { y: (1 - o) * 26, o: o * 0.7 });
    };
  },

  more(root, S, deck, T) {
    const B = aBase(root, PALETTES.more);
    const c = B.c;
    const fmt = N(deck);
    const k = add(c, "a-k", 170, T("dyr.moK"));
    const hh = add(c, "a-h", 196, "");
    const w = kin(hh, T("dyr.moTitle"));
    const rows = [];
    if (deck.badges.length) rows.push(`<div class="gl a-tile"><div><div class="v y-num">${fmt(deck.badges.length)}</div><small>${T("dyr.moBadges")}</small></div><div class="a-bd">${deck.badges.map((b) => `<span class="bdi">${badgeSlot(b, 54)}</span>`).join("")}</div></div>`);
    if (deck.coins) rows.push(`<div class="gl a-tile"><span class="a-coin">${ic("Coins", 26)}</span><div><div class="v y-num"><em class="cn">0</em></div><small>${T("dyr.moCoins")}</small></div></div>`);
    if (deck.stories) rows.push(`<div class="gl a-tile"><span class="a-sring"><i>${ic("ImageSquare", 22)}</i></span><div><div class="v y-num"><em class="sn">0</em></div><small>${deck.L.moStories}</small></div></div>`);
    const tl = add(c, "a-tiles", 270, rows.join(""));
    const tiles = [...tl.children];
    const bds = [...tl.querySelectorAll(".bdi")];
    const cn = tl.querySelector(".cn");
    const sn = tl.querySelector(".sn");
    const p = deck.L.moBadgeList ? add(c, "a-p", 640, deck.L.moBadgeList, "font-size:14px;opacity:.75") : null;
    paintBadges(tl);
    return (t) => {
      aBg(B, t, S);
      fu(k, t, 150);
      kinUpd(w, t, 300);
      tiles.forEach((e, i) => {
        const q = ease.sp(P(t, 800 + i * 350, 900), 0.6, 12);
        st(e, { y: (1 - q) * 60, o: P(t, 800 + i * 350, 250) });
      });
      bds.forEach((e, i) => {
        const q = ease.sp(P(t, 1100 + i * 120, 900), 0.35, 14);
        st(e, { s: 0.2 + 0.8 * q, r: (1 - q) * 40, o: P(t, 1100 + i * 120, 120) });
      });
      if (cn) cn.textContent = fmt(deck.coins * EP(t, 1300, 1400, ease.ox));
      if (sn) sn.textContent = fmt(deck.stories * EP(t, 1700, 1300, ease.ox));
      if (p) {
        const o = EP(t, 2800, 700, ease.o5);
        st(p, { y: (1 - o) * 26, o: o * 0.75 });
      }
    };
  },

  persona(root, S, deck, T) {
    const B = aBase(root, PALETTES.persona);
    const c = B.c;
    const L = deck.L;
    const k = add(c, "a-k", 166, T("dyr.peK"), "text-align:center");
    const emb = add(c, "a-emb", 210, `<i class="ring"></i><span class="core gl">${ic(deck.persona.icon, 92, "#fff")}</span>`);
    const ring = emb.querySelector(".ring");
    const core = emb.querySelector(".core");
    const pn = add(c, "a-pn", 450, Array.from(L.perName).map((ch) => `<span>${ch === " " ? "&nbsp;" : esc(ch)}</span>`).join(""));
    if (Array.from(L.perName).length > 12) pn.style.fontSize = "48px";
    const ls = [...pn.children];
    const p = add(c, "a-p", 532, L.perLine, "text-align:center");
    const icons = ["Clock", "CalendarBlank", "Microphone"];
    const tr = add(c, "a-tr", 650, L.perChips.map((x, i) => `<span>${ic(icons[i], 15)} ${x}</span>`).join(""));
    return (t) => {
      aBg(B, t, S);
      fu(k, t, 150);
      const q = ease.sp(P(t, 300, 1400), 0.4, 11);
      st(emb, { s: 0.5 + 0.5 * q, o: P(t, 300, 250) });
      st(ring, { r: S.still || S.reduced ? 0 : t / 30 });
      st(core, { r: (1 - q) * -90 });
      ls.forEach((l, i) => {
        const lq = ease.sp(P(t, 1200 + i * 55, 900), 0.45, 13);
        st(l, { y: (1 - lq) * 70, o: P(t, 1200 + i * 55, 150), r: (1 - lq) * 14 });
      });
      fu(p, t, 2100);
      fu(tr, t, 2600);
    };
  },

  summary(root, S, deck, T, api) {
    const B = aBase(root, PALETTES.summary);
    const c = B.c;
    const k = add(c, "a-k", 116, T("dyr.sumK"), "text-align:center");
    const card = createCardDom(api.scene());
    const box = add(c, "a-sum", 142, "");
    box.dataset.flow = "no";
    box.appendChild(scaled(card.el, CARD_W, CARD_H, 300 / CARD_W));
    const bt = add(c, "a-btns", 690, `<button type="button" class="pri" data-act="share">${ic("ShareNetwork", 18)} ${T("dyr.sumShare")}</button><button type="button" class="sc2" data-act="replay">${ic("ArrowClockwise", 18)} ${T("dyr.sumReplay")}</button>`);
    const n = add(c, "a-p", 752, T("dyr.sumNote"), "text-align:center;font-size:13px;opacity:.7");
    return (t) => {
      aBg(B, t, S);
      fu(k, t, 100);
      const q = ease.sp(P(t, 150, 1100), 0.6, 11);
      st(box, { y: (1 - q) * 80, s: 0.9 + 0.1 * q, o: P(t, 150, 250) });
      card.upd(S.still || S.reduced ? card.dur : Math.max(0, t - 200));
      fu(bt, t, 1400);
      const o = EP(t, 1700, 700, ease.o5);
      st(n, { y: (1 - o) * 26, o: o * 0.7 });
    };
  },
};

/* ---- share card, DOM (summary slide, share sheet preview) --------------------- */

export function scaled(el, w, hgt, scale) {
  const wrap = h("div", "scaled");
  wrap.style.width = `${w * scale}px`;
  wrap.style.height = `${hgt * scale}px`;
  el.style.transform = `scale(${scale})`;
  el.style.transformOrigin = "0 0";
  el.querySelectorAll("canvas.bdg").forEach((cv) => {
    cv.dataset.k = String(scale);
  });
  wrap.appendChild(el);
  paintBadges(wrap);
  return wrap;
}

function qrSvg(matrix, size, color = "#0b0d1c") {
  if (!matrix || !matrix.length) return "";
  const n = matrix.length;
  let d = "";
  for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) if (matrix[r][c]) d += `M${c} ${r}h1v1h-1z`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" aria-hidden="true"><path fill="${color}" d="${d}"/></svg>`;
}

/**
 * The 1080 x 1920 card as DOM (draft cardA). scene = model.cardScene(); scene.qr = qrMatrix of
 * the invite link. upd(ms) = the 6 s timeline (same as the exported video).
 */
export function createCardDom(scene) {
  const el = h("div", "ac");
  if (!scene) return { el, dur: 6000, upd() {} };
  const fmt = (n) => fmtNum(Math.round(n), scene.locale);
  const tile = (x) => {
    if (x.kind === "num") return `<div class="gl ac-t"><div class="v"><em data-n="${x.n}">0</em></div><div class="l">${esc(x.label)}</div></div>`;
    if (x.kind === "streak") return `<div class="gl ac-t"><div class="v">${flame(70)}<em data-n="${x.n}">0</em><small>${esc(x.unit)}</small></div><div class="l">${esc(x.label)}</div></div>`;
    if (x.kind === "rx") return `<div class="gl ac-t"><div class="v">${rx(x.e, 70)}<em data-n="${x.n}">0</em></div><div class="l">${esc(x.label)}</div></div>`;
    if (x.kind === "badges") return `<div class="gl ac-t"><div class="v" style="gap:6px">${x.ids.length ? x.ids.map((b) => badgeSlot(b, 64)).join("") : `<span class="a-coin" style="width:64px;height:64px">${ic("Coins", 34)}</span>`}</div><div class="l">${esc(x.label)}</div></div>`;
    return `<div class="gl ac-t"><div class="v">${esc(x.text)}</div><div class="l">${esc(x.label)}</div></div>`;
  };
  el.innerHTML = `<div class="a-bg" style="background:#0a0b22"><i class="ab b1" style="--c:#587AF6"></i><i class="ab b2" style="--c:#9a7bff"></i><i class="ab b3" style="--c:#ff7cb5"></i><i class="a-stars" style="transform:scale(2.75);transform-origin:0 0"></i></div>
  <div class="ac-in">
    <div class="ac-hd">${markTile(64)}<b>${esc(scene.texts.brand)}</b><em>${scene.year}</em><span>${esc(scene.handle)}</span></div>
    <div class="ac-per"><div class="a-emb"><i class="ring"></i><span class="core gl">${ic(scene.persona.icon, 118, "#fff")}</span></div><div><div class="k">${esc(scene.texts.kicker)}</div><div class="n">${esc(scene.persona.name)}</div><div class="l">${esc(scene.persona.line)}</div></div></div>
    <div class="ac-grid">${scene.tiles.map(tile).join("")}</div>
    ${scene.friends.length ? `<div class="gl ac-fr"><div class="k">${esc(scene.texts.friends).replace(" ", "<br>")}</div>${scene.friends.map((f) => `<div class="p">${av({ name: f.name || f.initial, url: f.avatarUrl, hue: f.hue }, 64)}<span>${esc(f.name)}<small>${esc(f.minText)}</small></span></div>`).join("")}</div>` : ""}
    <div class="ac-inv"><span class="qr">${qrSvg(scene.qr, 84)}</span><div><b>${esc(scene.texts.invite)}</b><span>${esc(scene.invite.label)}</span></div></div>
  </div>`;
  const B = { b: [...el.querySelectorAll(".ab")] };
  const parts = [el.querySelector(".ac-hd"), el.querySelector(".ac-per"), ...el.querySelectorAll(".ac-t"), el.querySelector(".ac-fr"), el.querySelector(".ac-inv")].filter(Boolean);
  const nums = [...el.querySelectorAll("[data-n]")];
  const ring = el.querySelector(".ring");
  // Fewer tiles than six = the friends card and the invite move up by the missing rows.
  const rows = Math.ceil(scene.tiles.length / 2);
  const lift = (3 - rows) * 202;
  if (lift > 0) {
    const fr = el.querySelector(".ac-fr");
    const inv = el.querySelector(".ac-inv");
    if (fr) fr.style.top = `${1350 - lift}px`;
    if (inv) inv.style.top = `${(fr ? 1490 : 1350) - lift}px`;
  } else if (!el.querySelector(".ac-fr")) {
    el.querySelector(".ac-inv").style.top = "1350px";
  }
  const dur = 6000;
  return {
    el,
    dur,
    upd(t) {
      B.b.forEach((b, k) => st(b, { x: Math.sin(t / 1800 + k * 2) * 120, y: Math.cos(t / 2300 + k) * 90 }));
      parts.forEach((p, i) => {
        const q = ease.sp(P(t, 150 + i * 180, 1000), 0.6, 11);
        st(p, { y: (1 - q) * 80, o: P(t, 150 + i * 180, 250) });
      });
      nums.forEach((n, i) => {
        n.textContent = fmt(Number(n.dataset.n) * EP(t, 700 + i * 200, 1500, ease.ox));
      });
      st(ring, { r: t / 25 });
    },
  };
}

/* ---- player ----------------------------------------------------------------------------- */

/**
 * createYearPlayer(screen, opts) mounts the story into `screen` (a 393 x 852 box; the host scales
 * it). opts: { deck, t, reduced, scene() -> card scene, onClose, onShare, onSlide(i, key),
 * onEnd }. Returns { next, prev, toggle, restart, pause(v), setReduced, destroy, state }.
 */
export function createYearPlayer(screen, opts) {
  const { deck, t: T } = opts;
  const keys = deck.slides.filter((k) => BUILD[k]);
  const slides = keys.map((k) => ({ key: k, dur: SLIDE_MS[k] }));
  const NS = slides.length;
  const S = { reduced: Boolean(opts.reduced), i: 0, t: 0, paused: false, held: false, hidden: false, ended: false };
  const stage = h("div", "stage");
  screen.appendChild(stage);
  const chrome = h("div", "chrome");
  const prog = h("div", "prog");
  const bars = slides.map(() => {
    const i = h("i");
    const b = h("b");
    i.appendChild(b);
    prog.appendChild(i);
    return b;
  });
  chrome.appendChild(prog);
  const head = h("div", "phd", `<span class="phd-l">${markTile(22)}<b>${T("dyr.brand")}</b><em>${deck.year}</em></span><span class="phd-chap"></span><button type="button" class="phd-b" data-act="pause" aria-label="${esc(T("dyr.pause"))}">${ic("Pause", 18)}</button><button type="button" class="phd-b" data-act="close" aria-label="${esc(T("dyr.close"))}">${ic("X", 18)}</button>`);
  chrome.appendChild(head);
  const held = h("div", "heldtag", `${ic("Pause", 14)} ${T("dyr.paused")}`);
  chrome.appendChild(held);
  screen.appendChild(chrome);
  const pauseBtn = head.querySelector('[data-act="pause"]');
  let cur = null;
  let prev = null;
  let destroyed = false;

  const api = { scene: () => opts.scene?.() || null };

  function mount(i) {
    const root = h("div", "slide");
    root.dataset.slide = slides[i].key;
    const veil = h("i", "veil");
    stage.appendChild(root);
    const upd = BUILD[slides[i].key](root, S, deck, T, api) || (() => {});
    root.appendChild(veil);
    const c = root.querySelector(".a-c");
    if (c) reflow(c);
    root.addEventListener("error", (e) => {
      if (e.target?.tagName === "IMG") e.target.remove();
    }, true);
    return { i, root, upd, veil };
  }

  function go(j) {
    if (j < 0 || j >= NS || destroyed) return;
    if (prev) prev.root.remove();
    prev = cur;
    S.i = j;
    S.t = 0;
    S.ended = false;
    cur = mount(j);
    opts.onSlide?.(j, slides[j].key);
    render();
    kick();
  }

  let pausedIcon = null;
  function render() {
    const sl = slides[S.i];
    const T0 = S.reduced ? sl.dur : S.t;
    cur.upd(T0, S);
    const ENTER = S.reduced ? 220 : 640;
    const pe = clamp(S.t / ENTER);
    if (S.reduced) {
      cur.root.style.opacity = String(pe);
      cur.root.style.transform = "none";
      cur.veil.style.opacity = "0";
    } else {
      // Enter: opacity + scale 1.08 -> 1 (the draft's blur is left out: transform / opacity only).
      const q = ease.o5(pe);
      cur.root.style.opacity = String(q);
      cur.root.style.transform = `scale(${lerp(1.08, 1, q)})`;
      cur.veil.style.opacity = "0";
    }
    if (prev) {
      if (pe >= 1) {
        prev.root.remove();
        prev = null;
      } else {
        prev.root.style.zIndex = "0";
        cur.root.style.zIndex = "1";
        if (S.reduced) prev.root.style.opacity = "1";
        else {
          // Exit: scale 1 -> .92 and darker (brightness 1 -> .4 = a black veil at .6).
          prev.upd(slides[prev.i].dur, S);
          const q = ease.o3(pe);
          prev.root.style.opacity = "1";
          prev.root.style.transform = `scale(${lerp(1, 0.92, q)})`;
          prev.veil.style.opacity = String(0.6 * q);
        }
      }
    }
    bars.forEach((b, k) => {
      b.style.transform = `scaleX(${k < S.i ? 1 : k > S.i ? 0 : clamp(S.t / sl.dur)})`;
    });
    const pz = S.paused;
    if (pausedIcon !== pz) {
      pausedIcon = pz;
      pauseBtn.innerHTML = ic(pz ? "Play" : "Pause", 18);
      pauseBtn.setAttribute("aria-label", T(pz ? "dyr.play" : "dyr.pause"));
    }
    chrome.classList.toggle("is-held", S.held);
  }

  let raf = 0;
  let last = 0;
  const running = () => !destroyed && !S.paused && !S.held && !S.hidden && !(S.ended && !prev);
  function loop(now) {
    raf = 0;
    const dt = Math.min(50, now - last);
    last = now;
    if (running()) {
      S.t += dt;
      const d = slides[S.i].dur;
      if (S.t >= d) {
        if (S.i < NS - 1) {
          go(S.i + 1);
          return;
        }
        S.t = d;
        if (!S.ended) {
          S.ended = true;
          opts.onEnd?.();
        }
      }
    }
    render();
    if (running()) raf = requestAnimationFrame(loop);
  }
  function kick() {
    if (raf || !running()) return;
    last = performance.now();
    raf = requestAnimationFrame(loop);
  }

  /* tap / hold (draft: left 30 % = back, else next; hold 220 ms = pause) */
  let downAt = 0;
  let holdT = 0;
  let didHold = false;
  const onDown = (e) => {
    if (e.button != null && e.button > 0) return;
    if (e.target.closest("button,a,[data-notap]")) return;
    downAt = performance.now();
    didHold = false;
    clearTimeout(holdT);
    holdT = setTimeout(() => {
      S.held = true;
      didHold = true;
      render();
    }, 220);
  };
  const onUp = (e) => {
    clearTimeout(holdT);
    if (e.target.closest("button,a,[data-notap]")) return;
    if (didHold) {
      S.held = false;
      didHold = false;
      render();
      kick();
      return;
    }
    if (!downAt) return;
    downAt = 0;
    const r = screen.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    if (x < 0.3) {
      if (S.t > 900 || S.i === 0) {
        S.t = 0;
        S.ended = false;
        render();
        kick();
      } else go(S.i - 1);
    } else if (S.i < NS - 1) go(S.i + 1);
  };
  const onLeave = () => {
    clearTimeout(holdT);
    downAt = 0;
    if (S.held) {
      S.held = false;
      didHold = false;
      render();
      kick();
    }
  };
  const onClick = (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const a = b.dataset.act;
    if (a === "pause") ctl.toggle();
    if (a === "close") opts.onClose?.();
    if (a === "replay") ctl.restart();
    if (a === "share") opts.onShare?.();
  };
  const onVis = () => {
    S.hidden = document.visibilityState === "hidden";
    if (!S.hidden) kick();
  };
  screen.addEventListener("pointerdown", onDown);
  screen.addEventListener("pointerup", onUp);
  screen.addEventListener("pointerleave", onLeave);
  screen.addEventListener("pointercancel", onLeave);
  screen.addEventListener("click", onClick);
  document.addEventListener("visibilitychange", onVis);

  const ctl = {
    get state() {
      return { i: S.i, t: S.t, key: slides[S.i]?.key, paused: S.paused, reduced: S.reduced, count: NS };
    },
    next: () => {
      if (S.i < NS - 1) go(S.i + 1);
    },
    prev: () => {
      if (S.i > 0) go(S.i - 1);
      else {
        S.t = 0;
        render();
        kick();
      }
    },
    toggle: () => {
      S.paused = !S.paused;
      if (S.ended && !S.paused) ctl.restart();
      render();
      kick();
    },
    pause: (v) => {
      S.paused = Boolean(v);
      render();
      kick();
    },
    restart: () => {
      S.paused = false;
      go(0);
    },
    setReduced: (v) => {
      S.reduced = Boolean(v);
      if (cur) cur.root.remove();
      if (prev) {
        prev.root.remove();
        prev = null;
      }
      cur = mount(S.i);
      render();
      kick();
    },
    /** Test / screenshot hook: freeze slide i at t ms. */
    seek: (i, t) => {
      S.paused = true;
      if (prev) {
        prev.root.remove();
        prev = null;
      }
      if (cur) cur.root.remove();
      S.i = clamp(i, 0, NS - 1);
      S.t = t;
      cur = mount(S.i);
      render();
    },
    destroy: () => {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(holdT);
      screen.removeEventListener("pointerdown", onDown);
      screen.removeEventListener("pointerup", onUp);
      screen.removeEventListener("pointerleave", onLeave);
      screen.removeEventListener("pointercancel", onLeave);
      screen.removeEventListener("click", onClick);
      document.removeEventListener("visibilitychange", onVis);
      screen.innerHTML = "";
    },
  };

  if (!NS) return ctl;
  cur = mount(0);
  opts.onSlide?.(0, slides[0].key);
  render();
  kick();
  return ctl;
}

/* ---- entry points (draft themeA ring / banners / notice) ---------------------------- */

export function ringHtml(size, label) {
  return `<i class="dyr-ring" style="width:${size}px;height:${size}px"><b>${esc(label)}</b></i>`;
}
