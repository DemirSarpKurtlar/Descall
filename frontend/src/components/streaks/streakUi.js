/**
 * DM serisi, chat surfaces (owner pick: merge of drafts B + C, docs/design/dm-streak/). Pure
 * helpers shared by the header chip, the streak card, the today card, the risk strip and the
 * poke bubble. The server decides every count (lib/dmStreakModel.js re-reads a view at "now");
 * this file only derives what to draw from a view and the loaded messages.
 */
import { MILESTONES, nextMilestone, prevMilestone, RISK_HOUR, POKE_GAP_MS } from "../../lib/dmStreakModel.js";
import { trAccusative, trDative, trGenitive } from "../../lib/trSuffix.js";

const IST_OFFSET_MS = 3 * 3600000;
const DAY_MS = 86400000;

/** Istanbul calendar day number (days since epoch) of a timestamp. */
export function istDayNum(ms) {
  return Math.floor((Number(ms) + IST_OFFSET_MS) / DAY_MS);
}

/** Start of the Istanbul day that contains `now`, in ms. */
export function istDayStart(now = Date.now()) {
  return istDayNum(now) * DAY_MS - IST_OFFSET_MS;
}

/** "YYYY-MM-DD" (a view's lastDay / startedOn) to its Istanbul day number. */
export function dayNumOf(ymd) {
  const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return NaN;
  return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS);
}

/** Noon (Istanbul) of a "YYYY-MM-DD" day, safe to format as a calendar date in any zone. */
export function dayNoon(ymd) {
  const n = dayNumOf(ymd);
  return Number.isFinite(n) ? n * DAY_MS + 9 * 3600000 : null;
}

/** 0..1 position of a timestamp inside its Istanbul day (the today card's 00:00 to 24:00 track). */
export function dayFraction(ms) {
  const t = Number(ms);
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.min(1, (t - istDayStart(t)) / DAY_MS));
}

/** Where the risk zone starts on the day track (20:00 = 0.8333). */
export const RISK_FRACTION = RISK_HOUR / 24;

/** Rough rendered width (px) of a day-track label (--fs-11, tabular digits); a little generous. */
export function trackLabelWidth(text) {
  return Math.ceil(Array.from(String(text || "")).length * 6.4) + 4;
}

/**
 * The ruler under the today card's day track, laid out in pixels so nothing overlaps: the
 * first-write labels ("Elif · 09:10") win, two that would touch merge into one
 * ("Elif · 09:10 / Sen · 09:12"), every label stays inside the track, and a fixed 00:00 / 20:00 /
 * 24:00 that would collide with them is left out. `marks` = [{ k, pos (0..1), label }],
 * `width` = track width in px. Returns [{ k, text, x (left edge, px), cls }] in paint order.
 */
export function todayLabelLayout(marks, width, { gap = 8, measure = trackLabelWidth } = {}) {
  const W = Math.max(1, Number(width) || 0);
  const place = (text, center) => {
    const w = Math.min(W, measure(text));
    return { w, x: Math.max(0, Math.min(W - w, center - w / 2)) };
  };
  const people = (Array.isArray(marks) ? marks : [])
    .filter((m) => m && m.label)
    .map((m) => ({ k: m.k, text: m.label, pos: Math.max(0, Math.min(1, Number(m.pos) || 0)), cls: `is-${m.k}` }))
    .sort((a, b) => a.pos - b.pos);
  let placed = people.map((p) => ({ ...p, ...place(p.text, p.pos * W) }));
  for (let i = 0; i + 1 < placed.length; i += 1) {
    const a = placed[i];
    const b = placed[i + 1];
    if (a.x + a.w + gap > b.x) {
      const text = `${a.text} / ${b.text}`;
      const merged = { k: "both", text, pos: (a.pos + b.pos) / 2, cls: "is-both", ...place(text, ((a.pos + b.pos) / 2) * W) };
      placed = [...placed.slice(0, i), merged, ...placed.slice(i + 2)];
      i -= 1;
    }
  }
  const hits = (x, w) => placed.some((p) => x < p.x + p.w + gap && p.x < x + w + gap);
  const fixed = [];
  for (const f of [
    { k: "start", text: "00:00", at: () => 0 },
    { k: "risk", text: `${String(RISK_HOUR).padStart(2, "0")}:00`, cls: "is-risk", at: (w) => RISK_FRACTION * W - w / 2 },
    { k: "end", text: "24:00", at: (w) => W - w },
  ]) {
    const w = Math.min(W, measure(f.text));
    const x = Math.max(0, Math.min(W - w, f.at(w)));
    const clear = !hits(x, w) && !fixed.some((o) => x < o.x + o.w + 4 && o.x < x + w + 4);
    if (clear) fixed.push({ k: f.k, text: f.text, x, w, cls: f.cls || "" });
  }
  return [...fixed, ...placed].map(({ k, text, x, cls }) => ({ k, text, x: Math.round(x), cls }));
}

/**
 * Day bar dots (20 px circles): two writes minutes apart sat on top of each other. Dots closer
 * than `size + gap` px are spread around their midpoint to exactly that distance, kept inside
 * the track. `marks` = [{ k, pos (0..1) }], `width` = track width in px. Returns
 * [{ k, pos }] with the adjusted fractions, in the input order.
 */
export function todayMarkLayout(marks, width, { size = 20, gap = 4 } = {}) {
  const W = Math.max(1, Number(width) || 0);
  const list = (Array.isArray(marks) ? marks : []).map((m, i) => ({ i, k: m?.k, pos: Math.max(0, Math.min(1, Number(m?.pos) || 0)) }));
  if (list.length !== 2) return list.map(({ k, pos }) => ({ k, pos }));
  const minPx = size + gap;
  const [a, b] = [...list].sort((x, y) => x.pos - y.pos);
  if ((b.pos - a.pos) * W >= minPx || W < minPx + size) return list.map(({ k, pos }) => ({ k, pos }));
  const lo = size / 2;
  const hi = W - size / 2;
  let mid = ((a.pos + b.pos) / 2) * W;
  mid = Math.max(lo + minPx / 2, Math.min(hi - minPx / 2, mid));
  a.pos = (mid - minPx / 2) / W;
  b.pos = (mid + minPx / 2) / W;
  return list.sort((x, y) => x.i - y.i).map(({ k, pos }) => ({ k, pos }));
}

function msgTime(m) {
  const t = Date.parse(m?.timestamp || m?.created_at || m?.createdAt || "");
  return Number.isFinite(t) ? t : NaN;
}

function senderId(m) {
  return String(m?.from?.id ?? m?.sender?.id ?? m?.from_id ?? m?.sender_id ?? "");
}

/**
 * The first message each side wrote today (Istanbul day), from the loaded rows: { me, peer }
 * in ms or null. Failed and still-sending rows do not count.
 */
export function firstWritesToday(messages, meId, peerId, now = Date.now()) {
  const today = istDayNum(now);
  const out = { me: null, peer: null };
  if (!Array.isArray(messages)) return out;
  const me = String(meId || "");
  const peer = String(peerId || "");
  for (const m of messages) {
    if (!m || m.failed || m.sending) continue;
    const t = msgTime(m);
    if (!Number.isFinite(t) || istDayNum(t) !== today) continue;
    const from = senderId(m);
    if (me && from === me) out.me = out.me == null ? t : Math.min(out.me, t);
    else if (peer && from === peer) out.peer = out.peer == null ? t : Math.min(out.peer, t);
  }
  return out;
}

/** Newest poke I sent in the loaded rows (ms) or 0: a poke counts for the 5 minute gap. */
export function lastOwnPokeAt(messages, meId) {
  let last = 0;
  if (!Array.isArray(messages) || !meId) return last;
  for (const m of messages) {
    if (!m || (m.mediaType !== "poke" && m.media_type !== "poke")) continue;
    if (senderId(m) !== String(meId)) continue;
    const t = msgTime(m);
    if (Number.isFinite(t) && t > last) last = t;
  }
  return last;
}

/** Milliseconds left of the 5 minute poke gap after `lastAt`. */
export function pokeCooldownLeft(lastAt, now = Date.now()) {
  const t = Number(lastAt) || 0;
  if (!t) return 0;
  return Math.max(0, t + POKE_GAP_MS - now);
}

/** "4:05" for a cooldown. */
export function mmss(ms) {
  const s = Math.ceil(Math.max(0, Number(ms) || 0) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * The segmented bar of the header chip: one segment per day from the last milestone reached to
 * the next (at most 14, longer spans are scaled), how many are lit, and whether the next
 * segment is today's (outlined while today is open).
 */
export function chipSegments(view, maxSegments = 14) {
  const count = Number(view?.count) || 0;
  const next = nextMilestone(count);
  if (!next) return { total: maxSegments, lit: maxSegments, pending: false };
  const prev = prevMilestone(count);
  const span = next - prev;
  const total = Math.min(maxSegments, span);
  const lit = Math.max(0, Math.min(total, Math.round(((count - prev) / span) * total)));
  const pending = !view?.doneToday && lit < total;
  return { total, lit, pending };
}

/**
 * The last 30 Istanbul days for the streak card: "done" (a chain day), "today" (open),
 * "todayDone", "broken" (the day the chain broke, still restorable), "restore" (today
 * after a break) or "none". Chains are contiguous, so a view's count and lastDay say it all.
 */
export function last30Days(view, now = Date.now(), n = 30) {
  const today = istDayNum(now);
  const cells = [];
  const last = dayNumOf(view?.lastDay);
  const broken = view?.status === "broken";
  const count = broken ? Number(view?.restore?.count) || 0 : Number(view?.count) || 0;
  const first = Number.isFinite(last) ? last - count + 1 : NaN;
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = today - i;
    let s = "none";
    if (Number.isFinite(last) && d >= first && d <= last) s = "done";
    if (d === today) {
      if (broken) s = "restore";
      else if (view?.doneToday) s = "todayDone";
      else s = "today";
    } else if (broken && Number.isFinite(last) && d === last + 1) s = "broken";
    cells.push({ day: d, s });
  }
  return cells;
}

/** The milestone track of the streak card: a window of 6 around the next milestone. */
export function milestoneWindow(count, size = 6) {
  const n = Number(count) || 0;
  const nextIdx = MILESTONES.findIndex((m) => m > n);
  const idx = nextIdx < 0 ? MILESTONES.length - 1 : nextIdx;
  let start = Math.max(0, idx - 2);
  start = Math.min(start, MILESTONES.length - size);
  return MILESTONES.slice(start, start + size).map((m) => ({ m, state: m <= n ? "done" : m === MILESTONES[idx] && nextIdx >= 0 ? "next" : "locked" }));
}

/** Turkish dative of a milestone number, read aloud: 3'e, 7'ye, 14'e, 30'a, 50'ye, 100'e, 1000'e. */
export function trMilestoneDative(n) {
  const v = Number(n) || 0;
  const unit = v % 10;
  const tens = Math.floor((v % 100) / 10);
  let sfx = "'e";
  if (unit) sfx = ["", "'e", "'ye", "'e", "'e", "'e", "'ya", "'ye", "'e", "'a"][unit];
  else if (tens) sfx = ["", "'a", "'ye", "'a", "'a", "'ye", "'a", "'e", "'e", "'a"][tens];
  return `${v}${sfx}`;
}

/** A name with its Turkish case forms ({name}, {nameAcc}, {nameDat}, {nameGen}); other languages get the name. */
export function nameVars(name, locale) {
  const n = String(name || "");
  const tr = String(locale || "").toLowerCase().startsWith("tr");
  return { name: n, nameAcc: tr ? trAccusative(n) : n, nameDat: tr ? trDative(n) : n, nameGen: tr ? trGenitive(n) : n };
}

/** { milestone, milestoneDat } for a milestone number. */
export function milestoneVars(m, locale) {
  const tr = String(locale || "").toLowerCase().startsWith("tr");
  return { milestone: m, milestoneDat: tr ? trMilestoneDative(m) : String(m) };
}

/** Day key for "hide the today card for today" (per peer, Istanbul day). */
export function todayDismissKey(peerId, now = Date.now()) {
  return `descall:dms-today-hidden:${peerId}:${istDayNum(now)}`;
}

/** A "+N" reward / balance with the UI locale's grouping is done by the caller (formatNumber). */
export const STREAK_COUNT = MILESTONES.length;
