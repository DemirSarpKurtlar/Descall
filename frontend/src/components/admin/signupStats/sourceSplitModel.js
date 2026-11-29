/**
 * Kayıt İstatistikleri › Kaynaklar: pure helpers for the "direct" split card
 * (SourceSplitCard.jsx, sourceSplitModel.selftest.mjs). Data: /admin/signup-stats
 * sourceSplit.first | .last (backend lib/signupDirectSplit.js). Text: srcx.* catalog.
 */
import { CHART, STATUS } from "../adminPalette.js";

/** Families in reading order; "none" (typed / no data) always last. */
export const FAMILY_ORDER = ["app", "invite", "in_app", "recovered", "said", "landing", "none"];

export const FAMILY_COLOR = {
  app: CHART[0],
  invite: CHART[1],
  in_app: CHART[4],
  recovered: CHART[5],
  said: CHART[3],
  landing: CHART[2],
  none: "rgba(255,255,255,.28)",
};

const SOURCE_KEYS = new Set([
  "direct", "google_organic", "google_ads", "bing_organic", "bing_ads", "yahoo", "yandex", "duckduckgo", "chatgptcom",
  "referral", "other", "unknown", "discord", "instagram", "reddit", "youtube", "twitter", "tiktok", "facebook",
]);
const SOURCE_COLOR = {
  direct: CHART[0],
  google_organic: CHART[5],
  google_ads: CHART[2],
  bing_organic: CHART[1],
  chatgptcom: CHART[3],
  referral: STATUS.ok,
  other: CHART[6],
  unknown: "rgba(255,255,255,.22)",
};
const PLATFORMS = new Set([
  "web_desktop", "web_mobile", "web_tablet", "electron_windows", "electron_macos", "electron_linux",
  "tauri_windows", "tauri_macos", "tauri_linux", "ios_app", "ipad_app", "android_app", "watch", "unknown",
]);
const HEARD = new Set(["google", "ai_assistant", "instagram", "tiktok", "youtube", "friend", "discord", "forum", "other"]);
const DETAIL_KEYS = new Set(["google_play", "ios_webview", "google_app"]);
const SUB_DESC = new Set(["internal_nav", "no_data", "download_page", "inapp_unknown"]);

export function sourceColor(key, i = 0) {
  return SOURCE_COLOR[key] || CHART[(i + 1) % (CHART.length - 1)];
}

/** "Google (organic)", "ChatGPT", or "Campaign: newsletter" for a utm slug we do not know. */
export function sourceName(key, t) {
  return SOURCE_KEYS.has(key) ? t(`srcx.src.${key}`) : t("srcx.src.campaignSlug", { slug: key });
}

export function subName(key, t) {
  if (key.startsWith("said_")) {
    const answer = key.slice(5);
    return t("srcx.said", { answer: t(`sgx.heard.option.${HEARD.has(answer) ? answer : "other"}`) });
  }
  return t(`srcx.sub.${key}`);
}

export function subDescription(sub, t) {
  return SUB_DESC.has(sub.key) ? t(`srcx.subDesc.${sub.key}`) : t(`srcx.familyDesc.${sub.family}`);
}

export const platformName = (key, t) => (PLATFORMS.has(key) ? t(`srcx.platform.${key}`) : key);
export const heardName = (key, t) => t(`sgx.heard.option.${HEARD.has(key) ? key : "other"}`);
/** Detail values are paths ("/tr/blog"), hosts ("steamcommunity.com") or a few known keys. */
export const detailName = (key, t) => (DETAIL_KEYS.has(key) ? t(`srcx.detail.${key}`) : key);

/**
 * Direct sub-sources grouped by family: [{ family, count, pctOfDirect, subs }], families in
 * FAMILY_ORDER by size, "none" last, empty families left out.
 */
export function groupByFamily(subs = [], directCount = 0) {
  const by = new Map();
  for (const s of subs) {
    const f = FAMILY_ORDER.includes(s.family) ? s.family : "none";
    if (!by.has(f)) by.set(f, { family: f, count: 0, subs: [] });
    const g = by.get(f);
    g.count += s.count;
    g.subs.push(s);
  }
  const out = [...by.values()].map((g) => ({
    ...g,
    pctOfDirect: directCount ? Math.round((g.count / directCount) * 1000) / 10 : 0,
    subs: g.subs.slice().sort((a, b) => b.count - a.count),
  }));
  return out.sort((a, b) => {
    if (a.family === "none") return 1;
    if (b.family === "none") return -1;
    return b.count - a.count || FAMILY_ORDER.indexOf(a.family) - FAMILY_ORDER.indexOf(b.family);
  });
}

/**
 * Segments of the top bar: every source by share, "direct" broken into its families so the
 * bar itself shows how much of "direct" is apps, invites and so on.
 */
export function mixSegments(split) {
  if (!split?.total) return [];
  const out = [];
  split.sources.forEach((s, i) => {
    if (s.key === "direct" && s.subs?.length) {
      for (const g of groupByFamily(s.subs, s.count)) {
        out.push({ key: `direct:${g.family}`, source: "direct", family: g.family, count: g.count, pct: (g.count / split.total) * 100, color: FAMILY_COLOR[g.family] });
      }
    } else out.push({ key: s.key, source: s.key, count: s.count, pct: (s.count / split.total) * 100, color: sourceColor(s.key, i) });
  });
  return out;
}

/** Sign-ups that began on a Descall page whose own source was not recorded (a capture gap). */
export function captureGap(split) {
  const direct = split?.sources?.find((s) => s.key === "direct");
  return direct?.subs?.find((s) => s.key === "internal_nav")?.count || 0;
}

/** The sub-source to show first: the largest one with a real source (not typed / no data). */
export function defaultSelection(split) {
  const direct = split?.sources?.find((s) => s.key === "direct");
  const pick = direct?.subs?.find((s) => s.family !== "none") || direct?.subs?.[0];
  return pick ? `direct:${pick.key}` : split?.sources?.[0] ? `src:${split.sources[0].key}` : "";
}

/** Selection id -> { kind: "sub" | "source", source, sub? }. */
export function resolveSelection(split, id) {
  if (!split || !id) return null;
  if (id.startsWith("direct:")) {
    const direct = split.sources.find((s) => s.key === "direct");
    const sub = direct?.subs?.find((s) => `direct:${s.key}` === id);
    return sub ? { kind: "sub", source: direct, sub } : null;
  }
  if (id.startsWith("src:")) {
    const source = split.sources.find((s) => `src:${s.key}` === id);
    return source ? { kind: "source", source } : null;
  }
  return null;
}

export function sourcesCsvPath(query, touch) {
  const p = new URLSearchParams({ granularity: query.granularity || "day", touch: touch === "last" ? "last" : "first" });
  if (query.from) p.set("from", query.from);
  if (query.to) p.set("to", query.to);
  return `/admin/signup-stats/sources.csv?${p.toString()}`;
}
