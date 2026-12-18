/**
 * Davet merdiveni text: turns the pure recipes of lib/inviteLadder.js into the UI language.
 * Item names come from the server in every language; the Dost badge name from badges.names.
 */
import { CATEGORY_KIND, stepLine, stepRewardParts } from "../../../lib/inviteLadder.js";
import { trLocative } from "../../../lib/trSuffix.js";

export function badgeName(id, t) {
  const k = `badges.names.${id}`;
  const v = t(k);
  return v && v !== k ? v : String(id || "");
}

export function rewardName(r, t) {
  if (!r) return "";
  return r.type === "badge" || r.kind === "badge" ? badgeName(r.id, t) : r.name || "";
}

/** One reward part: "Bağlantı rozeti" (long) or "Bağlantı" (short); a set is "Halka seti". */
export function partLabel(part, t, long) {
  if (part.kind === "set") return t("ivl.noun.set", { name: part.name });
  if (part.kind === "badge") {
    const name = badgeName(part.id, t);
    return long ? t("ivl.noun.badge", { name }) : name;
  }
  const kind = CATEGORY_KIND[part.category] || "badge";
  return long ? t(`ivl.noun.${kind}`, { name: part.name }) : part.name;
}

/** The desk line under a step: "Her arkadaşa 100 DesCoin", "750 DesCoin + Köprü + Dost". */
export function stepText(step, t) {
  const line = stepLine(step);
  if (line.key === "ivl.step.perFriend") return t(line.key, line.vars);
  const bits = [];
  if (line.coin > 0) bits.push(t("ivl.coins", { amount: line.coin }));
  for (const p of line.parts) bits.push(partLabel(p, t, line.long));
  return bits.length ? bits.join(" + ") : t("ivl.step.coinOnly");
}

/** Phone row: "3 arkadaş · 250 DesCoin" over "Bağlantı rozeti · 1 arkadaş kaldı". */
export function phoneStepText(step, t) {
  const title = step.amount > 0 ? `${t("ivl.friends", { n: step.at })} · ${t("ivl.coins", { amount: step.amount })}` : t("ivl.friends", { n: step.at });
  let sub;
  if (step.perFriend) sub = t("ivl.step.perFriendPhone");
  else {
    const { parts } = stepRewardParts(step);
    sub = parts.length ? parts.map((p) => partLabel(p, t, true)).join(" + ") : step.isNew ? t("ivl.newStep") : t("ivl.step.coinOnly");
  }
  if (step.state === "now" && step.left > 0) sub = `${sub} · ${t("ivl.left", { n: step.left })}`;
  return { title, sub };
}

/** The mini card under the desk column: title + sub line for the next step. */
export function miniText(ladder, t, locale) {
  const count = ladder.count;
  if (ladder.allDone) return { title: t("ivl.mini.done"), sub: t("ivl.mini.doneSub", { n: count }) };
  const next = ladder.next;
  if (!next) return null;
  const { parts } = stepRewardParts(next);
  const n = next.left;
  let title;
  const first = parts[0];
  if (!first) title = t("ivl.mini.coin", { amount: next.amount, n });
  else if (first.kind === "set") title = t("ivl.mini.set", { name: first.name, n });
  else if (first.kind === "badge") title = t("ivl.mini.badge", { name: badgeName(first.id, t), n });
  else {
    const kind = CATEGORY_KIND[first.category];
    title = kind && kind !== "glow" ? t(`ivl.mini.${kind}`, { name: first.name, n }) : t("ivl.mini.reward", { n });
  }
  const tr = String(locale || "").toLowerCase().startsWith("tr");
  const atLoc = tr ? trLocative(String(next.at)) : String(next.at);
  const sub = count > 0 ? t("ivl.mini.sub", { n: count, at: next.at, atLoc, amount: next.amount }) : t("ivl.mini.subZero");
  return { title, sub };
}
