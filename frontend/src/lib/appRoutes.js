const VIEW_PATHS = {
  chat: "/direct",
  groups: "/groups",
  servers: "/servers",
  friends: "/friends",
  calls: "/calls",
  activity: "/activity",
  // Full-page desktop Store (desk nav only; App.jsx sends every other layout to /settings/shop).
  store: "/store",
  // Davet merdiveni (desk nav only; App.jsx opens it over /friends in every other layout).
  invite: "/friends/invite",
};

// "/shop/look/..." is a Market 2.0 look link; App.jsx turns it into the shop at that set or item.
const APP_PREFIXES = ["/direct", "/groups", "/servers", "/friends", "/calls", "/activity", "/store", "/settings", "/shop/look"];

export function isAuthenticatedAppPath(pathname = "/") {
  if (String(pathname || "").replace(/\/+$/, "").toLowerCase() === "/app/whats-new") return true;
  return APP_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function parseAppRoute(pathname = "/") {
  const segments = pathname.split("/").filter(Boolean).map((value) => decodeURIComponent(value));
  const [section, target, extra] = segments;

  if (section === "direct") {
    return { view: "chat", username: target || null, call: extra === "call" ? segments[3] || null : null };
  }
  if (section === "groups") {
    return { view: "groups", groupId: target || null, joinCall: extra === "call" };
  }
  if (section === "servers") {
    // /servers/join/:code is an invite landing (serverInviteRoute.js), not server "join".
    // Read as a server id, the route guard sent it to /servers as soon as the list
    // loaded, and on a slow device that landed after the join's own navigation to the
    // new server (React Router commits the new location in a transition), so the user
    // was bounced off the server they had just joined.
    if (String(target || "").toLowerCase() === "join") {
      return { view: "servers", serverId: null, channelId: null, serverInvite: extra || "" };
    }
    return {
      view: "servers",
      serverId: target || null,
      channelId: extra && extra !== "call" ? extra : null,
    };
  }
  if (section === "settings") return { view: "chat", settingsTab: target || "overview" };
  // A pasted look link opens the shop (App.jsx handleShopLookPath focuses the set / item and
  // replaces the path); read as the shop here too so the route sync never sends it to /direct.
  if (section === "shop" && target === "look") return { view: "chat", settingsTab: "shop", look: true };
  // 3.0.1: landing target of the App Store in-app event (descall://whats-new,
  // https://descall.com/app/whats-new). App.jsx opens the 3.0 notes, then home.
  if (section === "app" && String(target || "").toLowerCase() === "whats-new") {
    return { view: "chat", whatsNew: true };
  }
  if (section === "friends" && String(target || "").toLowerCase() === "invite") return { view: "invite", settingsTab: null };
  if (section === "friends" || section === "calls" || section === "activity") {
    return { view: section, settingsTab: null };
  }
  if (section === "store") return { view: "store", settingsTab: null };
  return { view: "chat", unknown: true };
}

export function directPath(user) {
  const username = typeof user === "string" ? user : user?.username;
  return username ? `/direct/${encodeURIComponent(username)}` : "/direct";
}

export function groupPath(group) {
  const id = typeof group === "string" ? group : group?.id;
  return id ? `/groups/${encodeURIComponent(id)}` : "/groups";
}

export function serverPath(server, channel) {
  const id = typeof server === "string" ? server : server?.id;
  if (!id) return "/servers";
  const channelId = typeof channel === "string" ? channel : channel?.id;
  if (channelId) return `/servers/${encodeURIComponent(id)}/${encodeURIComponent(channelId)}`;
  return `/servers/${encodeURIComponent(id)}`;
}

export function appPathForView(view) {
  return VIEW_PATHS[view] || "/direct";
}

/**
 * Where closing User Settings goes: the screen it was opened from (a server channel, a
 * group, a DM), else the current view's root. Never back into /settings itself.
 */
export function settingsReturnPath(lastPath, view) {
  const p = typeof lastPath === "string" ? lastPath : "";
  if (p && isAuthenticatedAppPath(p) && !parseAppRoute(p).settingsTab && !parseAppRoute(p).unknown) return p;
  return appPathForView(view);
}
