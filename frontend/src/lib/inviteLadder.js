/**
 * Davet merdiveni (owner pick draft A, docs/design/invite-growth/draft-a.*): pure rules for the
 * invite page, the desk-nav "Davet et" row and its mini card. Every number comes from the
 * server (GET /api/invites/me, or ?summary=1 for the row): the referral rules version, the
 * person's own invite rows and the switched-on automatic badges. Nothing here is hard-coded:
 * a fifth step shows only when the rules have it. Strings are i18n keys + vars ("ivl.*").
 * Tested by inviteLadder.selftest.mjs.
 */

/** Short chip label per exclusive cosmetic category (the second item of a set). */
export const CATEGORY_KIND = Object.freeze({
  profile_badge: "badge",
  avatar_frame: "frame",
  banner: "banner",
  name_effect: "glow",
});

/** The chip / row icon of a reward ("coin" for DesCoin, "dost" for the special badge). */
export function rewardIcon(reward) {
  if (!reward) return "coin";
  if (reward.type === "badge") return "badge";
  return CATEGORY_KIND[reward.category] || "badge";
}

function localName(name, locale) {
  if (!name) return "";
  if (typeof name === "string") return name;
  const l = String(locale || "tr");
  return name[l] || name[l.split("-")[0]] || name.en || name.tr || Object.values(name)[0] || "";
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Steps of the ladder: step 1 is the per-friend reward (rules.inviterReward), then every
 * milestone of the rules version. Switched-on special badges (badgeSteps, today "dost" at
 * 10) join the milestone with the same count, else they are their own badge-only step.
 * Each step: { at, amount, perFriend, rewards[], state: done | now | next, left, isNew }.
 */
export function buildLadder(data, { locale = "tr" } = {}) {
  const ms = data?.milestones || {};
  const count = Math.max(0, Math.floor(num(ms.count)));
  const list = Array.isArray(ms.list) ? ms.list : [];
  const perFriend = num(data?.rules?.inviterReward);
  const byAt = new Map();
  for (const m of list) {
    const at = Math.floor(num(m?.at));
    if (at < 1 || byAt.has(at)) continue;
    const items = (Array.isArray(m.items) ? m.items : []).map((it) => ({
      type: "item",
      id: it.id || null,
      key: it.key || null,
      category: it.category || null,
      name: localName(it.name, locale),
    }));
    byAt.set(at, { at, amount: Math.max(0, num(m.amount)), perFriend: false, rewards: items, isNew: Boolean(m.isNew), reached: Boolean(m.reached) });
  }
  if (perFriend > 0 && !byAt.has(1)) byAt.set(1, { at: 1, amount: perFriend, perFriend: true, rewards: [], isNew: false, reached: false });
  for (const b of Array.isArray(data?.badgeSteps) ? data.badgeSteps : []) {
    const at = Math.floor(num(b?.at));
    if (!b?.id || at < 1) continue;
    const badge = { type: "badge", id: String(b.id), key: String(b.id), category: "special_badge", name: "" };
    const step = byAt.get(at);
    if (step) step.rewards.push(badge);
    else byAt.set(at, { at, amount: 0, perFriend: false, rewards: [badge], isNew: false, reached: false });
  }
  const steps = [...byAt.values()].sort((a, b) => a.at - b.at);
  let nowSeen = false;
  for (const s of steps) {
    const done = count >= s.at || (s.reached && !s.perFriend);
    if (done) s.state = "done";
    else if (!nowSeen) {
      s.state = "now";
      nowSeen = true;
    } else s.state = "next";
    s.left = Math.max(0, s.at - count);
  }
  const now = steps.find((s) => s.state === "now") || null;
  const nowIndex = now ? steps.indexOf(now) : -1;
  return {
    count,
    steps,
    nowIndex,
    next: now,
    nextAt: now ? now.at : null,
    nextLeft: now ? now.left : 0,
    allDone: steps.length > 0 && !now,
    progress: rowProgress(count, now),
    track: trackFill(steps, count),
  };
}

/** "2/3" and the small bar of the column row (count against the next step). */
export function rowProgress(count, next) {
  if (!next) return { count, target: null, pct: count > 0 ? 1 : 0 };
  return { count, target: next.at, pct: Math.max(0, Math.min(1, count / next.at)) };
}

/**
 * The horizontal track under the circles (fractions of the steps row, N equal columns):
 * from the first circle's centre to the "now" circle plus how far the count is between the
 * previous step and that one (70 % of the gap at most, so the line never touches the next
 * circle). Draft A with 2 friends on 1 - 3 - 5 - 10 - 25: left 10 %, fill 27 %.
 */
export function trackFill(steps, count) {
  const n = Array.isArray(steps) ? steps.length : 0;
  if (n < 2) return { left: 0.5, width: 0, fill: 0 };
  const gap = 1 / n;
  const first = gap / 2;
  const width = gap * (n - 1);
  const idx = steps.findIndex((s) => s.state === "now");
  if (idx < 0) return { left: first, width, fill: width };
  const center = first + idx * gap;
  const prevAt = idx > 0 ? steps[idx - 1].at : 0;
  const span = Math.max(1, steps[idx].at - prevAt);
  const frac = Math.max(0, Math.min(1, (num(count) - prevAt) / span));
  const end = idx === 0 ? first + (frac > 0 ? frac * 0.7 * gap : 0) : center + frac * 0.7 * gap;
  return { left: first, width, fill: Math.max(0, Math.min(width, end - first)) };
}

/** Item / badge rewards first, then the DesCoin chip: at most two chips under a step. */
export function stepChips(step) {
  const out = [];
  const rewards = Array.isArray(step?.rewards) ? step.rewards : [];
  const setLead = setNameOf(rewards);
  rewards.forEach((r, i) => {
    if (out.length >= 2) return;
    const shortKind = setLead && i > 0 && r.type === "item" ? CATEGORY_KIND[r.category] || null : null;
    out.push({ type: r.type, icon: rewardIcon(r), reward: r, short: shortKind });
  });
  if (out.length < 2 && num(step?.amount) > 0) out.push({ type: "coin", icon: "coin", amount: num(step.amount) });
  return out;
}

/**
 * "Halka seti": the items of one step share their first word (banner "Halka" + glow
 * "Halka Parıltısı"). null for a single reward or unrelated names.
 */
export function setNameOf(rewards) {
  const items = (Array.isArray(rewards) ? rewards : []).filter((r) => r.type === "item" && r.name);
  if (items.length < 2) return null;
  const lead = String(items[0].name).trim().split(/\s+/)[0];
  if (!lead) return null;
  return items.every((r) => String(r.name).trim().split(/\s+/)[0].toLocaleLowerCase("tr") === lead.toLocaleLowerCase("tr")) ? lead : null;
}

/**
 * The reward line of a step as parts the page translates:
 *  { coin: amount | 0, rewards: [{ kind: "item" | "badge" | "set", category, name, id }] }.
 * A set collapses into one { kind: "set", name }.
 */
export function stepRewardParts(step) {
  const rewards = Array.isArray(step?.rewards) ? step.rewards : [];
  const set = setNameOf(rewards);
  const parts = [];
  if (set) {
    parts.push({ kind: "set", name: set });
    for (const r of rewards) if (r.type !== "item") parts.push({ kind: "badge", id: r.id, name: r.name });
  } else {
    for (const r of rewards) parts.push(r.type === "item" ? { kind: "item", category: r.category, name: r.name, id: r.id } : { kind: "badge", id: r.id, name: r.name });
  }
  return { coin: num(step?.amount), parts };
}

/**
 * The step's line under the circle, as a translation recipe:
 *   per-friend step -> { key: "ivl.step.perFriend", vars: { amount } }
 *   else            -> { key: "ivl.step.line", coin, parts, long }
 * `long` = each reward with its noun ("Bağlantı rozeti"); short when there are 2+ rewards
 * ("750 DesCoin + Köprü + Dost"), as in the draft.
 */
export function stepLine(step) {
  if (step?.perFriend) return { key: "ivl.step.perFriend", vars: { amount: num(step.amount) } };
  const { coin, parts } = stepRewardParts(step);
  return { key: "ivl.step.line", coin, parts, long: parts.length <= 1 };
}

/** Friend row view: funnel colours, sub-line key, the right-hand action. */
export function friendRow(f, { elapsedMs = 0 } = {}) {
  const status = String(f?.status || "");
  const left = f?.countdownMs == null ? null : Math.max(0, num(f.countdownMs) - num(elapsedMs));
  let funnel = ["", "", "", ""];
  let sub = "ivl.fr.other";
  let action = { kind: "none" };
  if (status === "paid") {
    funnel = ["g", "g", "g", "g"];
    sub = "ivl.fr.paid";
    action = { kind: "coin", amount: num(f.reward) };
  } else if (status === "waiting_return") {
    funnel = ["g", "g", "a", ""];
    sub = "ivl.fr.waitReturn";
    action = { kind: "waiting" };
  } else if (status === "waiting_message") {
    funnel = ["g", "g", "", ""];
    sub = "ivl.fr.waitMessage";
    action = f?.canNudge ? { kind: "nudge" } : f?.nudgedAt ? { kind: "nudged" } : { kind: "none" };
  } else if (status === "reviewing") {
    funnel = ["g", "g", "g", "a"];
    sub = "ivl.fr.reviewing";
    action = { kind: "review" };
  } else if (status === "expired") {
    sub = "ivl.fr.expired";
  } else if (status === "revoked") {
    sub = "ivl.fr.revoked";
  } else if (status === "denied") {
    sub = "ivl.fr.denied";
  }
  return { id: String(f?.id || ""), status, funnel, sub, left, action, dim: ["expired", "revoked", "denied"].includes(status) };
}

/**
 * As drawn: furthest along first (paid, in review, waiting for the return, not written yet),
 * closed ones last; the list shows at most `max`.
 */
export function friendList(friends, max = 5) {
  const order = { paid: 0, reviewing: 1, waiting_return: 2, waiting_message: 3 };
  const list = (Array.isArray(friends) ? friends : []).slice();
  list.sort((a, b) => (order[a?.status] ?? 9) - (order[b?.status] ?? 9));
  return { shown: list.slice(0, max), more: Math.max(0, list.length - max), total: list.length };
}

// ---- rules, kısaca -------------------------------------------------------------------------

/** How the reward unlocks, as a key family: msgReturn | msg | return | signup. */
export function unlockMode(rules) {
  const msg = rules?.requireFirstMessage !== false;
  const ret = num(rules?.returnAfterHours) > 0;
  if (msg && ret) return "msgReturn";
  if (msg) return "msg";
  if (ret) return "return";
  return "signup";
}

/** The rule lines of "Kurallar, kısaca", every number from the rules version. */
export function ruleLines(data) {
  const r = data?.rules || {};
  const out = [];
  const mode = unlockMode(r);
  const hours = num(r.returnAfterHours);
  const windowDays = Math.max(1, Math.round(num(r.returnWindowHours, 72) / 24));
  out.push({ icon: "check", key: `ivl.rules.unlock.${mode}`, vars: { days: windowDays, hours, nextDay: hours === 24 ? "yes" : "no" } });
  const cap = num(r.monthlyCap);
  const age = data?.inviterAge || null;
  const minDays = num(age?.minDays ?? r.minInviterAgeDays);
  if (cap > 0 || minDays > 0) {
    let key = "ivl.rules.cap";
    if (minDays > 0 && cap > 0) key = age && age.ok === false ? "ivl.rules.capAgeWait" : "ivl.rules.capAge";
    else if (minDays > 0) key = age && age.ok === false ? "ivl.rules.ageWait" : "ivl.rules.age";
    out.push({ icon: "calendar", key, vars: { cap, days: minDays } });
  }
  if (r.sameDeviceReview) out.push({ icon: "eye", key: "ivl.rules.device", vars: {} });
  return out;
}

/** The hero's condition line (same unlock modes, shorter). */
export function conditionKey(rules, { short = false } = {}) {
  return `ivl.cond.${short ? "short." : ""}${unlockMode(rules)}`;
}

// ---- the share message ----------------------------------------------------------------------

export const SHARE_MAX = 280;

export function shareStoreKey(userId) {
  return `descall:ivl:msg:${String(userId || "anon")}`;
}

/** The person's own text (trimmed, capped), or "" to use the default. */
export function cleanShareBody(text) {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "")
    .trim()
    .slice(0, SHARE_MAX);
}

/**
 * The text that goes out: the body with the link (as people read it) swapped for the tagged
 * URL of that channel; a body without the link gets the URL at the end, so the link is never
 * lost to an edit.
 */
export function composeShareText(body, displayLink, url) {
  const b = cleanShareBody(body);
  const shown = String(displayLink || "");
  if (!b) return String(url || "");
  if (shown && b.includes(shown)) return b.replace(shown, String(url || shown));
  return `${b} ${url || shown}`.trim();
}

export function readShareBody(userId, storage = safeStorage()) {
  try {
    return cleanShareBody(storage?.getItem(shareStoreKey(userId)) || "");
  } catch {
    return "";
  }
}

export function writeShareBody(userId, text, storage = safeStorage()) {
  const clean = cleanShareBody(text);
  try {
    if (!storage) return clean;
    if (clean) storage.setItem(shareStoreKey(userId), clean);
    else storage.removeItem(shareStoreKey(userId));
  } catch {
    /* quota / blocked */
  }
  return clean;
}

function safeStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

// ---- the celebration --------------------------------------------------------------------------

/** One step passed (socket invites:milestone): what the card shows and what "Hemen tak" equips. */
export function celebrationOf(payload, { locale = "tr" } = {}) {
  const at = Math.floor(num(payload?.at));
  if (at < 1) return null;
  const items = (Array.isArray(payload?.items) ? payload.items : [])
    .filter((it) => it && it.id && it.category)
    .map((it) => ({ id: String(it.id), key: it.key || null, category: String(it.category), name: localName(it.name, locale) }));
  return { at, amount: Math.max(0, num(payload?.amount)), items, wearable: items.length > 0 };
}
