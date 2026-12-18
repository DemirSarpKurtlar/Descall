import { isDesktopShell, isTauriShell } from "../../lib/desktopShell.js";
/**
 * Yönetici Paneli sol menüsü (3.1): every section is listed with its icon,
 * grouped, never cut to "+N bölüm daha". AdminShell renders it on desktop,
 * iPad and in the phone drawer; Electron opens the whole panel in its own
 * window (/admin/panel). Pure helpers, tested by adminNav.selftest.mjs.
 */

/** Group key → section ids, in menu order. Unknown ids fall into "system". */
export const ADMIN_NAV_GROUPS = [
  ["general", ["overview", "maintenance", "fun", "agent", "analytics", "signupStats", "retention", "reengage", "economy", "invites", "topUsers"]],
  ["people", ["directory", "accounts", "people", "reports", "feedback", "moderation", "appeals", "dmReview", "serverReview", "suspicious", "accessBans", "privacyRequests"]],
  // Premium Yönetimi (Descall+ / Ultra, phase 1): nine pages, one grantable section "premium".
  ["premium", [
    "premiumWorkspace", "premiumDashboard", "premiumUsers", "premiumBulk", "premiumHistory", "premiumAnalytics",
    "premiumFinance", "premiumCampaigns", "premiumAudit", "premiumPlans",
  ]],
  ["content", ["shop", "shop2", "promo", "specialBadges", "announcements", "serverTranslations", "helpCenter", "livepopup", "casino"]],
  // Admin Token (owner only) sits under Güvenlik, like the draft's breadcrumb.
  // Sunucu Ağı (owner only) sits right after Sistem.
  ["system", ["system", "nodes", "ops", "security", "adminToken", "errors", "voiceQuality", "perf", "audit", "staff"]],
];

const GROUP_LABEL = {
  general: "admin.navGroupGeneral",
  people: "admin.navGroupPeople",
  premium: "premiumAdmin.navGroup",
  content: "admin.navGroupContent",
  system: "admin.navGroupSystem",
};

/**
 * Menu pages that share one permission section (the owner grants "premium" once,
 * every Premium Yönetimi page follows it; the server maps /admin/premium/* to it;
 * İtirazlar follows "moderation", like /admin/appeals on the server).
 */
export const TAB_SECTION = Object.freeze({
  // Eğlence Köşesi (Dec 2026, owner 18 Dec: its own page, Genel Bakış unchanged): read-only
  // aggregates for whoever sees Genel Bakış, like /admin/overview/fun on the server.
  fun: "overview",
  // İtirazlar (ban experience): read and decided by whoever holds "moderation".
  appeals: "moderation",
  // Yeniden kazanma (growth 3B) follows Elde tutma, like /admin/growth/reengage on the server.
  reengage: "retention",
  // Vitrin ve Setler (Market 2.0) follows the shop permission, like /admin/shop2 on the server.
  shop2: "shop",
  // Topluluk çevirileri (draft C) follows Duyurular, like /admin/server-translations on the server.
  serverTranslations: "announcements",
  premiumWorkspace: "premium",
  premiumDashboard: "premium",
  premiumUsers: "premium",
  premiumBulk: "premium",
  premiumHistory: "premium",
  premiumAnalytics: "premium",
  premiumFinance: "premium",
  premiumCampaigns: "premium",
  premiumAudit: "premium",
  premiumPlans: "premium",
});

/** Label of a section that is not a page of its own (Yöneticiler screen). */
export const SECTION_LABEL = Object.freeze({ premium: "premiumAdmin.navGroup" });

/**
 * Pages only the owner sees, whatever the server lists: Admin Token (bot tokens that act as
 * the owner account; the server checks userIsSuperAdmin on every /admin/tokens call) and
 * Sunucu Ağı (hybrid server; every /admin/nodes call is owner only too) and Hesap yönetimi
 * (sign-in details of any account; /admin/accounts is owner only on the server).
 */
export const OWNER_ONLY_TABS = Object.freeze(["adminToken", "nodes", "accounts"]);

/** The sections a viewer may open: the server's list, plus the owner-only pages for the owner. */
export function withOwnerTabs(sections, owner) {
  const list = (Array.isArray(sections) ? sections : ["overview"]).filter((s) => !OWNER_ONLY_TABS.includes(s));
  return owner ? [...list, ...OWNER_ONLY_TABS] : list;
}

/**
 * "?tab=<id>" in the panel URL (the Descall Node tray app opens /admin/panel?tab=nodes):
 * the page id when it is a known menu page, else null. Permission is checked by the panel.
 */
export function initialTabFromQuery(search) {
  try {
    const id = new URLSearchParams(String(search || "")).get("tab");
    if (!id || !/^[A-Za-z0-9]{2,40}$/.test(id)) return null;
    return ADMIN_NAV_GROUPS.some(([, ids]) => ids.includes(id)) ? id : null;
  } catch {
    return null;
  }
}

/** Permission section of a menu page (its own id unless listed in TAB_SECTION). */
export function sectionOfTab(id) {
  return TAB_SECTION[id] || id;
}

/** Permission sections in menu order (pages sharing a section listed once). */
export function menuSections() {
  return [...new Set(ADMIN_NAV_GROUPS.flatMap(([, ids]) => ids.map(sectionOfTab)))];
}

function fold(text) {
  return String(text || "")
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i");
}

/**
 * @param {{id: string, label: string}[]} tabs the sections this viewer may open
 * @param {(key: string) => string} t
 * @param {string} [query]
 * @returns {{key: string, label: string, items: {id: string, label: string}[]}[]}
 */
export function groupAdminTabs(tabs, t, query = "") {
  const q = fold(query).trim();
  const byId = new Map(tabs.map((tab) => [tab.id, tab]));
  const placed = new Set();
  const groups = ADMIN_NAV_GROUPS.map(([key, ids]) => {
    const items = ids.filter((id) => byId.has(id)).map((id) => byId.get(id));
    items.forEach((x) => placed.add(x.id));
    return { key, items };
  });
  const rest = tabs.filter((tab) => !placed.has(tab.id));
  if (rest.length) groups[groups.length - 1].items.push(...rest);
  return groups
    .map((g) => ({
      key: g.key,
      label: t(GROUP_LABEL[g.key]),
      items: q ? g.items.filter((x) => fold(t(x.label)).includes(q) || fold(x.id).includes(q)) : g.items,
    }))
    .filter((g) => g.items.length);
}

export const ADMIN_PANEL_PATH = "/admin/panel";

/**
 * Electron desktop: open the admin panel in its own window (main.cjs allows and
 * focuses exactly one). Returns false when the caller should show the in-app panel
 * (web, iOS, Android, or a blocked window.open).
 */
export function openAdminPanelWindow(tab = null) {
  if (typeof window === "undefined" || !isDesktopShell()) return false;
  try {
    // Yönetici bildirimleri: a tapped admin notice opens the window on its section (?tab=).
    const path = typeof tab === "string" && /^[A-Za-z0-9]{2,40}$/.test(tab) ? `${ADMIN_PANEL_PATH}?tab=${tab}` : ADMIN_PANEL_PATH;
    const win = window.open(path, "descall-admin");
    // Tauri: the shell opens the admin window natively (src-tauri/src/admin.rs) and denies the
    // page's window.open, which then returns null although the window did open.
    if (!win && isTauriShell()) return true;
    return Boolean(win);
  } catch {
    return false;
  }
}
