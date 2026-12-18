/**
 * Sunucuya katıl > Keşfet (draft A "Kart vitrini", Dec 2026, docs/design/kesfet/).
 * Pure rules shared by the desktop modal (JoinServerModal) and the phone / tablet hub
 * page (hub/sheets.jsx DiscoverPage). Data = GET /api/servers/discover only.
 */

/** Sort chips, in order. `key` is the server's `sort` query value. */
export const KESFET_SORTS = Object.freeze([
  Object.freeze({ key: "members", label: "kesfet.sortPopular", sub: "kesfet.subPopular", icon: "flame" }),
  Object.freeze({ key: "new", label: "kesfet.sortNew", sub: "kesfet.subNew", icon: "sparkle" }),
  Object.freeze({ key: "active", label: "kesfet.sortActive", sub: "kesfet.subActive", icon: "lightning" }),
]);
export const KESFET_DEFAULT_SORT = "members";
export const KESFET_PAGE = 24;

export function normalizeSort(sort) {
  return KESFET_SORTS.some((s) => s.key === sort) ? sort : KESFET_DEFAULT_SORT;
}

/** "1.416" in tr, "1,416" in en. Falls back to the plain number. */
export function formatCount(n, locale = "tr") {
  const v = Math.max(0, Math.floor(Number(n) || 0));
  try {
    return new Intl.NumberFormat(locale || "tr").format(v);
  } catch {
    return String(v);
  }
}

/** Member count as the server sends it; a listed server always has its owner. */
export function memberCount(server) {
  const n = Math.floor(Number(server?.memberCount) || 0);
  return n > 0 ? n : 1;
}

/** Cover picture of a card: banner first, then the invite splash; null = neutral strip. */
export function coverUrl(server) {
  return server?.bannerUrl || server?.splashUrl || null;
}

/** Appends a page, keeping the first copy of a server that shows up twice. */
export function mergePage(prev, next) {
  const seen = new Set((prev || []).map((s) => String(s.id)));
  const out = [...(prev || [])];
  for (const s of next || []) {
    if (!s || seen.has(String(s.id))) continue;
    seen.add(String(s.id));
    out.push(s);
  }
  return out;
}

/**
 * The small line under the toolbar: { key, vars } for t().
 * loading -> "Yükleniyor…", a search -> "{n} sonuç", otherwise "{n} sunucu · <order>"
 * ("{n}+" while more pages exist).
 */
export function summaryLine({ loading, query, count, hasMore, sort }) {
  if (loading) return { key: "kesfet.loading", vars: {} };
  const n = Math.max(0, Number(count) || 0);
  const shown = hasMore ? `${n}+` : String(n);
  if (String(query || "").trim()) return { key: "kesfet.results", vars: { n: shown } };
  const s = KESFET_SORTS.find((x) => x.key === normalizeSort(sort));
  return { key: "kesfet.summary", vars: { n: shown }, subKey: s.sub };
}

/** Which body the pane shows. */
export function paneState({ loading, error, list, query }) {
  if (loading) return "loading";
  if (error && !(list || []).length) return "error";
  if (!(list || []).length) return String(query || "").trim() ? "no-results" : "empty";
  return "list";
}

/** Ctrl+K / Cmd+K focuses the search while the pane is open (not with Shift / Alt). */
export function isSearchShortcut(e) {
  if (!e || e.shiftKey || e.altKey) return false;
  return Boolean(e.ctrlKey || e.metaKey) && String(e.key || "").toLowerCase() === "k";
}
