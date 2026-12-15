/**
 * New desktop left navigation (owner pick draft A, docs/design/desktop-nav/draft-a.*):
 * a server rail on the far left (Descall mark = home, servers and folders, add, Keşfet,
 * Descall+, Yönetici Paneli) and one column next to it (search, Başla, Arkadaşlar, Mağaza and
 * ONE list of DMs and groups), or the open server's channel list.
 *
 * Owner rule (Dec 2026): first only in the Tauri desktop app ("şimdilik sadece tauri'de
 * publishliyeceğiz denemek için"); phones never change. Every other surface keeps the old
 * NavigationRail + list exactly as before.
 *
 * Switch: on when the page runs in the Tauri shell, the window uses the desktop layout
 * (not the phone layout) and the glass desktop theme is on (html.glass-desktop).
 * localStorage "descall:desknav": "0" turns it off anywhere, "1" turns it on in any desktop
 * layout with glass (test builds, e2e, web preview). Pure rules here; the hook lives in
 * hooks/useDeskNav.js.
 */

export const DESK_NAV_KEY = "descall:desknav";
/**
 * Owner (Dec 2026): tablets get the same navigation ("tabletler için de öyle olsun"): the iPad /
 * Android tablet apps and touch tablets in the desktop layout. On since the 4.5.0 rollout
 * (owner: "onaylıyorum" equivalent, 13 Dec 2026); `descall:desknav` = off still opts out.
 */
export const DESK_NAV_TABLETS = true;
export const DESK_NAV_CLASS = "desknav";

/** "on" | "off" | "" from the stored override. */
export function readDeskNavOverride(storage) {
  try {
    const v = storage?.getItem?.(DESK_NAV_KEY);
    if (v === "1" || v === "on") return "on";
    if (v === "0" || v === "off") return "off";
  } catch {
    /* storage blocked */
  }
  return "";
}

/**
 * The decision. { tauri, tablet, isMobile, glassDesktop, override } -> boolean.
 * Phones (isMobile) never get it, whatever the override says.
 */
export function deskNavEnabled({ tauri = false, tablet = false, isMobile = false, glassDesktop = false, override = "", tabletsOn = DESK_NAV_TABLETS } = {}) {
  if (isMobile) return false;
  if (!glassDesktop) return false;
  if (override === "off") return false;
  if (override === "on") return true;
  if (tablet) return Boolean(tabletsOn);
  return Boolean(tauri);
}

/**
 * Which column sits next to the server rail.
 * "server": the open server's channel list (a server is open in the servers view).
 * "home": search, Başla / Arkadaşlar / Mağaza and the single conversation list.
 */
export function deskNavColumn({ activeView, activeServer } = {}) {
  return activeView === "servers" && activeServer && activeServer.id != null ? "server" : "home";
}

/**
 * The highlighted row of the home column for a view.
 * "start": Başla (Chats home with nothing open while the first-day plan is on),
 * "friends": Arkadaşlar (friends, Etkinlik and Aramalar are its tabs),
 * "store": Mağaza (the full-page Store in the main area),
 * "invite": Davet et (the Davet merdiveni page in the main area),
 * "" otherwise (a conversation is open, or plain Chats home).
 */
export function deskNavHomeRow({ activeView, conversationOpen = false, startOn = false } = {}) {
  // Mağaza: the full-page Store (route /store) highlights its own row.
  if (activeView === "store") return "store";
  // Davet et: the Davet merdiveni page (route /friends/invite) highlights its own row.
  if (activeView === "invite") return "invite";
  if (activeView === "friends" || activeView === "activity" || activeView === "calls") {
    return conversationOpen ? "" : "friends";
  }
  if ((activeView === "chat" || activeView === "dms" || activeView === "groups") && !conversationOpen && startOn) {
    return "start";
  }
  return "";
}
