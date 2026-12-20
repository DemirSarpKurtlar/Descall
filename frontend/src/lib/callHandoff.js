/**
 * Aramayı devret (call-handoff draft A "Cihaz değiştir", docs/design/call-handoff/): pure rules
 * shared by the call hook, the dock popover, the ask sheet, the away strip and the panel lines.
 * The server side is backend/lib/callHandoff (signed tickets, relay, device list).
 *
 * Roles: holder (device in the call), target (device that takes it), peer (the other person).
 *   holder  asking  -> moving (target accepted) -> released (target linked: mic off, 0.4 s fade)
 *   target  ask     -> linking (mic captured, held off the wire) -> active (on "done")
 *   peer    builds a second link to the target, swaps on "done", never sees a leave / join
 */
import { trGenitive } from "./trSuffix.js";
import { browserName, osName } from "./sessionDevice.js";

export const HANDOFF_ASK_MS = 30_000;
export const HANDOFF_LINK_MS = 20_000;
export const HANDOFF_FADE_MS = 400;
export const HANDOFF_RECEIVED_MS = 3_000;
export const HANDOFF_PULSE_MS = 1_400;

/** "iphone" | "ipad" | "android" | "computer": which word table names the device. */
export function deviceClass(device) {
  const os = String(device?.os || "");
  if (os === "iphone") return "iphone";
  if (os === "ipad") return "ipad";
  if (os === "android") return "android";
  if (device?.kind === "phone") return "android";
  if (device?.kind === "tablet") return "ipad";
  return "computer";
}

/** "phone" | "tablet" | "computer": the plain noun ("Telefon bağlı", "bu bilgisayar"). */
export function deviceKindOf(device) {
  const cls = deviceClass(device);
  if (cls === "iphone" || cls === "android") return "phone";
  if (cls === "ipad") return "tablet";
  return "computer";
}

/** Icon of a row / tile: "phone" | "tablet" | "desktop" | "browser". */
export function deviceIcon(device) {
  const kind = deviceKindOf(device);
  if (kind !== "computer") return kind;
  return device?.client === "descall" ? "desktop" : "browser";
}

/**
 * Upper-cases the first letter of every sentence ("Telefonun sesi bağlandı. Bilgisayarın …"),
 * so case forms can sit at the start of a sentence. A brand like "iPhone" / "iPad" stays as is.
 */
export function capFirst(text, locale = "tr") {
  const s = String(text || "");
  if (!s) return s;
  const tag = locale === "tr" ? "tr-TR" : locale;
  return s.replace(/(^|[.!?]\s+)(\p{Ll})(?![A-Z])/gu, (_, lead, ch) => lead + ch.toLocaleUpperCase(tag));
}

/** Call clock "12:04" / "1:02:09" from a duration in ms. */
export function formatClock(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** Case forms of a device for a message: { dev, devDat, devLoc, devPoss, devAbl } (prefix renames). */
export function devVars(t, device, prefix = "dev") {
  const cls = deviceClass(device);
  const get = (form) => t(`chd.dev.${cls}.${form}`);
  return {
    [prefix]: get("nom"),
    [`${prefix}Dat`]: get("dat"),
    [`${prefix}Loc`]: get("loc"),
    [`${prefix}Poss`]: get("poss"),
    [`${prefix}Abl`]: get("abl"),
  };
}

/** Case forms of a device kind: { target, targetGen, targetAbl, targetLoc } (prefix renames). */
export function kindVars(t, kindOrDevice, prefix = "kind") {
  const kind = typeof kindOrDevice === "string" ? kindOrDevice : deviceKindOf(kindOrDevice);
  const k = kind === "phone" || kind === "tablet" ? kind : "computer";
  const get = (form) => t(`chd.kind.${k}.${form}`);
  return {
    [prefix]: get("nom"),
    [`${prefix}Gen`]: get("gen"),
    [`${prefix}Abl`]: get("abl"),
    [`${prefix}Loc`]: get("loc"),
  };
}

/** Row title: "Deniz'in iPhone'u", "Chrome · Windows", "Descall Masaüstü", "iPad". */
export function deviceTitle(t, device, ownerName = "") {
  const cls = deviceClass(device);
  const client = String(device?.client || "browser");
  const os = osName(device?.os) || "";
  if (client !== "descall" && cls === "computer") {
    const browser = browserName(client);
    if (browser && os) return t("chd.name.web", { browser, os });
    if (os) return t("chd.name.webAny", { os });
    return browser || t("chd.name.webBare");
  }
  if (cls === "iphone") {
    if (client !== "descall") return t("chd.name.web", { browser: browserName(client) || "Safari", os: "iPhone" });
    const owner = String(ownerName || "").trim();
    return owner ? t("chd.name.iphone", { owner, ownerGen: trGenitive(owner) }) : "iPhone";
  }
  if (cls === "ipad") return t("chd.name.ipad");
  if (cls === "android") return t("chd.name.android");
  return t("chd.name.desktop");
}

/** Short "3 dk önce" / "şimdi" without the Intl dependency of the caller. */
export function agoText(t, lastActiveAt, { now = Date.now(), relative } = {}) {
  const at = Number(lastActiveAt) || Date.parse(lastActiveAt || "") || 0;
  if (!at || now - at < 60_000) return t("chd.sub.now");
  return typeof relative === "function" ? relative(at) : t("chd.sub.now");
}

/** Row sub-line: "Uygulama açık · şimdi", "descall.com · 3 dk önce", "Uykuda · bildirimle uyandırılır". */
export function deviceSub(t, device, opts = {}) {
  if (device?.sleeping) return t("chd.sub.sleep");
  const ago = agoText(t, device?.lastActiveAt, opts);
  return device?.client === "descall" ? t("chd.sub.open", { ago }) : t("chd.sub.web", { ago });
}

/** The live dot of a row: only an app that is open right now. */
export function deviceLive(device, now = Date.now()) {
  if (!device || device.sleeping) return false;
  const at = Number(device.lastActiveAt) || Date.parse(device.lastActiveAt || "") || 0;
  return device.client === "descall" && (!at || now - at < 5 * 60_000);
}

/** First row selected: an open app first (the server orders the list the same way). */
export function defaultPick(devices = []) {
  const list = Array.isArray(devices) ? devices : [];
  return (list.find((d) => d && !d.sleeping && d.client === "descall") || list.find((d) => d && !d.sleeping) || list[0] || null)?.id || null;
}

/**
 * This device, as the server would describe it (for "bu bilgisayar" / "Bilgisayardan alındı").
 * env: { userAgent, desktopShell, nativeIos, nativeAndroid, phoneLayout }
 */
export function selfDevice(env = {}) {
  const ua = String(env.userAgent || "");
  let os = "other";
  if (/iPad/i.test(ua)) os = "ipad";
  else if (/iPhone|iPod/i.test(ua)) os = "iphone";
  else if (/Android/i.test(ua)) os = "android";
  else if (/Windows/i.test(ua)) os = "windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = env.nativeIos ? "ipad" : "macos";
  else if (/Linux/i.test(ua)) os = "linux";
  if (env.nativeIos && os !== "ipad") os = env.phoneLayout === false ? "ipad" : "iphone";
  if (env.nativeAndroid) os = "android";
  const client = env.desktopShell || env.nativeIos || env.nativeAndroid ? "descall" : "browser";
  const kind = os === "iphone" || os === "android" ? "phone" : os === "ipad" ? "tablet" : client === "descall" ? "desktop" : "browser";
  return { os, client, kind };
}

/**
 * Holder-side state ("out"): null | { phase: "asking" | "moving" | "linked", hid, device }.
 * actions: start {hid, device}, accepted {hid}, done {hid}, ended {hid}, reset.
 */
export function outReducer(state, action = {}) {
  const hid = action.hid || null;
  switch (action.type) {
    case "start":
      return hid ? { phase: "asking", hid, device: action.device || null, at: action.at || 0 } : state;
    case "accepted":
      return state && state.hid === hid && state.phase === "asking" ? { ...state, phase: "moving" } : state;
    case "done":
      return state && state.hid === hid ? { ...state, phase: "linked" } : state;
    case "ended":
      return state && state.hid === hid ? null : state;
    case "reset":
      return null;
    default:
      return state;
  }
}

/** Which toast an ended handoff shows on the holder ("declined", "timeout", other = "failed"). */
export function endedToast(reason) {
  if (reason === "declined" || reason === "cancelled") return "chd.toast.declined";
  if (reason === "timeout") return "chd.toast.timeout";
  return "chd.toast.failed";
}

/**
 * What a `call:handoff:done` means for this device.
 *   "adopt"   this socket is the new holder
 *   "release" this device holds the call and hands it over
 *   "away"    another device of the account: show "<device>'da aramada" + "Buraya geri al"
 */
export function doneRole({ targetSocketId, mySocketId, holdingPeerId, peerId }) {
  if (targetSocketId && mySocketId && String(targetSocketId) === String(mySocketId)) return "adopt";
  if (holdingPeerId && String(holdingPeerId) === String(peerId)) return "release";
  return "away";
}

/** The away strip / panel line only for a call that is still running somewhere else. */
export function awayFromDone(payload = {}, now = Date.now()) {
  const peerId = payload.peerId ? String(payload.peerId) : "";
  if (!peerId) return null;
  const connectedAt = Number(payload.connectedAt) || now;
  return {
    peerId,
    peer: payload.peer && typeof payload.peer === "object" ? payload.peer : { id: peerId },
    device: payload.device && typeof payload.device === "object" ? payload.device : { kind: "phone", os: "iphone", client: "descall" },
    connectedAt: Math.min(connectedAt, now),
    since: now,
  };
}

/**
 * The iPhone / iPad lock-screen notice (push type "call-handoff", category CALL_HANDOFF) opened
 * the app: the ask it carries, or null. Buttons: chd_take ("Burada sürdür") takes the call at
 * once, chd_decline ("Vazgeç") declines, a plain tap shows the full-screen ask. A notice
 * older than the 30 s ask is dropped (the ticket would be refused anyway).
 */
export const HANDOFF_PUSH_ACTIONS = Object.freeze({ take: "chd_take", decline: "chd_decline" });
export function incomingFromPush(data = {}, { now = Date.now(), shownAt = null } = {}) {
  if (!data || data.type !== "call-handoff") return null;
  const hid = typeof data.hid === "string" ? data.hid : "";
  const ticket = typeof data.ticket === "string" ? data.ticket : "";
  const peerId = data.peerId != null ? String(data.peerId) : "";
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(hid) || !ticket || ticket.length > 2048 || !/^[A-Za-z0-9_-]{1,64}$/.test(peerId)) return null;
  if (shownAt != null && now - Number(shownAt) > HANDOFF_ASK_MS) return null;
  const name = typeof data.peerName === "string" ? data.peerName.slice(0, 48) : "";
  const connectedAt = Number(data.connectedAt);
  const action = String(data.action || "");
  return {
    hid,
    ticket,
    peer: { id: peerId, displayName: name || undefined, username: name || undefined },
    callType: data.callType === "video" ? "video" : "voice",
    connectedAt: Number.isFinite(connectedAt) && connectedAt > 0 ? Math.min(connectedAt, now) : now,
    from: { kind: ["desktop", "browser", "phone", "tablet"].includes(data.fromKind) ? data.fromKind : "desktop", os: "", client: "" },
    viaPush: true,
    act: action === HANDOFF_PUSH_ACTIONS.take ? "take" : action === HANDOFF_PUSH_ACTIONS.decline ? "decline" : "ask",
  };
}
