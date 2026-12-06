import { Capacitor, registerPlugin } from "@capacitor/core";
import { notificationTapAction } from "./callTap.js";
import { PushNotifications } from "@capacitor/push-notifications";
import { apiBase } from "./nodeRouting";
import { getToken } from "./storage";
import { getLocale, t } from "../i18n/runtime";
import { clearNotifyActionToken, refreshNotifyActionToken } from "./notifyActionToken.js";

/**
 * Native push (Capacitor @capacitor/push-notifications).
 *
 * - Android: FCM token. Permission is asked after login from the same
 *   explaining prompt as iOS (not at startup). Builds without Firebase
 *   (no google-services.json) skip register() instead of crashing.
 * - iOS: raw APNs device token, platform "ios" (backend lib/iosAlertPush.js).
 *   Permission is never asked at startup; the app asks after login
 *   (IosPushPermissionPrompt / notification settings). The token is uploaded
 *   with the app language so push text matches the app (TR / EN).
 *   "Message notifications" off in settings removes this iPhone's token.
 * - Notification taps are queued until the signed-in app is ready, so a tap
 *   that cold-starts the app still opens the right chat.
 */

const IS_NATIVE = typeof window !== "undefined" && Capacitor.isNativePlatform();
const IS_IOS = IS_NATIVE && Capacitor.getPlatform() === "ios";
const IOS_TOKEN_KEY = "descall.iosAlertToken";

function pushAllowedHere() {
  return IS_NATIVE;
}

let androidFirebaseReady = null;

/**
 * Android only: an APK built without app/google-services.json has no Firebase,
 * and @capacitor/push-notifications' register() then crashes the app natively.
 * DescallPushConfigPlugin.java reports whether Firebase is configured. APKs
 * older than the plugin keep the previous behaviour (always register).
 */
async function pushServiceReady() {
  if (IS_IOS) return true;
  if (androidFirebaseReady === null) {
    try {
      const res = await registerPlugin("DescallPushConfig").status();
      androidFirebaseReady = res?.firebase !== false;
    } catch {
      androidFirebaseReady = true;
    }
    if (!androidFirebaseReady) console.warn("[NativePush] Firebase is not configured in this build; push disabled");
  }
  return androidFirebaseReady;
}

/**
 * Android notification channels the backend targets (backend/lib/fcm.js
 * android.notification.channelId). A channel that does not exist on the
 * phone drops FCM into its "Miscellaneous" fallback at default importance:
 * no heads-up banner, and calls do not ring like calls. Creating an existing
 * channel again only renames it, so this runs on every start (and follows a
 * language change). Importance 4 = HIGH (heads-up), 5 = MAX.
 */
export const ANDROID_PUSH_CHANNELS = [
  { id: "descall_default", nameKey: "Message notifications", importance: 4, visibility: 0, vibration: true, lights: true, lightColor: "#587AF5" },
  { id: "incoming_calls", nameKey: "Calls", importance: 5, visibility: 1, vibration: true, lights: true, lightColor: "#587AF5" },
];

let androidChannelsLocale = "";

export async function ensureAndroidPushChannels() {
  if (!IS_NATIVE || IS_IOS) return false;
  const locale = getLocale() || "";
  if (androidChannelsLocale === locale) return true;
  try {
    for (const { nameKey, ...channel } of ANDROID_PUSH_CHANNELS) {
      await PushNotifications.createChannel({ ...channel, name: t(nameKey) || nameKey });
    }
    androidChannelsLocale = locale;
    return true;
  } catch (err) {
    console.warn("[NativePush] channel setup failed:", err?.message || err);
    return false;
  }
}

async function registerForPush() {
  if (!(await pushServiceReady())) return false;
  await ensureAndroidPushChannels();
  await PushNotifications.register();
  return true;
}

let listenersAttached = false;
let lastToken = null;
let uploadedFor = "";
let tapConsumerReady = false;
const pendingTaps = [];

function readStoredIosToken() {
  try {
    return window.localStorage?.getItem(IOS_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

function storeIosToken(value) {
  try {
    if (value) window.localStorage?.setItem(IOS_TOKEN_KEY, value);
    else window.localStorage?.removeItem(IOS_TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

function messageNotificationsEnabled() {
  try {
    const raw =
      localStorage.getItem("descall_user_settings") || localStorage.getItem("descall_settings") || "{}";
    return JSON.parse(raw)?.msgNotifications !== false;
  } catch {
    return true;
  }
}

function emitNotificationAction(detail) {
  window.dispatchEvent(new CustomEvent("descall:notification-click", { detail }));
  if (detail.action === "answer" || detail.action === "accept" || detail.action === "join") {
    window.dispatchEvent(new CustomEvent("descall:call-action", { detail: { ...detail, action: "accept" } }));
  }
  if (detail.action === "decline") {
    window.dispatchEvent(new CustomEvent("descall:call-action", { detail: { ...detail, action: "decline" } }));
  }
}

function dispatchNotificationAction(payload = {}) {
  const data = payload.data && typeof payload.data === "object" ? payload.data : {};
  const pick = (key) => payload[key] ?? data[key];
  const detail = {
    ...data,
    ...payload,
    type: pick("type") || "call",
    action: pick("action") || "open",
    fromId: pick("fromId") || pick("conversationId"),
    from: pick("from"),
    conversationId: pick("conversationId") || pick("fromId"),
    dmConversationId: pick("dmConversationId"),
    groupId: pick("groupId"),
    groupName: pick("groupName"),
    serverId: pick("serverId"),
    channelId: pick("channelId"),
    serverName: pick("serverName"),
    channelName: pick("channelName"),
    callType: pick("callType") || "voice",
    deepLink: pick("deepLink"),
  };
  delete detail.data;
  delete detail.aps;
  if (!tapConsumerReady) {
    pendingTaps.push(detail);
    if (pendingTaps.length > 5) pendingTaps.shift();
    return;
  }
  emitNotificationAction(detail);
}

/** The signed-in app can route taps now (flushes taps that arrived earlier). */
export function setNativeTapConsumerReady(ready) {
  tapConsumerReady = Boolean(ready);
  if (!tapConsumerReady) return;
  const queued = pendingTaps.splice(0, pendingTaps.length);
  queued.forEach((detail) => emitNotificationAction(detail));
}

async function deleteServerToken(authToken, token) {
  if (!authToken || !token) return;
  try {
    await fetch(`${apiBase()}/api/web-push/fcm-token`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${authToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
  } catch {
    /* best effort */
  }
}

async function uploadFcmToken(token) {
  const auth = getToken();
  if (!auth || !token) return false;
  lastToken = token;
  if (IS_IOS) storeIosToken(token);
  if (IS_IOS && !messageNotificationsEnabled()) {
    // Settings → Notifications → Message notifications is off on this iPhone.
    uploadedFor = "";
    await deleteServerToken(auth, token);
    return false;
  }
  const platform = Capacitor.getPlatform?.() || "android";
  // The UI locale id (server keeps only registered ids and falls back to Turkish).
  const locale = IS_IOS ? getLocale() : undefined;
  const key = `${auth}|${token}|${locale || ""}`;
  if (uploadedFor === key) return true;
  const response = await fetch(`${apiBase()}/api/web-push/fcm-token`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ token, platform, ...(locale ? { locale } : {}) }),
  });
  if (!response.ok) throw new Error(`FCM token upload failed (${response.status})`);
  uploadedFor = key;
  if (IS_IOS) {
    window.dispatchEvent(new CustomEvent("descall:ios-push-token", { detail: { token } }));
    // 3.0.0 (A4): quick reply / reactions from the notification itself.
    refreshNotifyActionToken(auth).catch(() => {});
  }
  return true;
}

function ensureListeners() {
  if (listenersAttached || !IS_NATIVE) return;
  listenersAttached = true;

  PushNotifications.addListener("registration", (token) => {
    const value = token?.value || token;
    if (!value) return;
    uploadFcmToken(value).catch((err) => {
      console.warn("[NativePush] token upload failed:", err?.message || err);
    });
  });

  PushNotifications.addListener("registrationError", (error) => {
    console.warn("[NativePush] registration error:", error?.error || error);
  });

  PushNotifications.addListener("pushNotificationReceived", (notification) => {
    // Foreground delivery, route into in-app handlers when it's a call.
    const data = notification?.data || {};
    // Never "answer" here: the payload's default action must not accept a
    // call nobody tapped (3.0.0, C3). The app only refreshes the ring.
    if (data.type === "call" || data.type === "group-call") {
      dispatchNotificationAction({ ...data, action: "received" });
    }
  });

  PushNotifications.addListener("pushNotificationActionPerformed", (event) => {
    const data = event?.notification?.data || {};
    // 3.0.0 (C3): a body tap on a call push is "call-tap" (App resolves it:
    // a DM ring connects, a group call opens the join card, an old one shows
    // "Arama sona erdi"); only the Answer / Join buttons accept directly.
    const action = notificationTapAction({ actionId: event?.actionId, data, ios: IS_IOS });
    dispatchNotificationAction({ ...data, action });
  });

  if (!IS_IOS) {
    // Channel names in Android's notification settings follow the app language.
    window.addEventListener("descall:locale", () => {
      ensureAndroidPushChannels().catch(() => {});
    });
  }

  if (IS_IOS) {
    // Push text follows the app language: re-upload when it changes.
    window.addEventListener("descall:locale", () => {
      if (lastToken) uploadFcmToken(lastToken).catch(() => {});
    });
    // The notification token lives 72 h; refresh it (at most every 12 h) on resume.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      const auth = getToken();
      if (auth) refreshNotifyActionToken(auth).catch(() => {});
    });
  }
}

function normalizePermission(receive) {
  if (receive === "granted" || receive === "denied") return receive;
  return "prompt";
}

/** Current OS permission: "granted" | "denied" | "prompt" (null off-native). */
export async function getNativePushPermission() {
  if (!pushAllowedHere()) return null;
  try {
    const permission = await PushNotifications.checkPermissions();
    return normalizePermission(permission?.receive);
  } catch {
    return null;
  }
}

/** Ask for permission (shows the OS dialog when not decided yet), then register. */
export async function requestNativePushPermission() {
  if (!pushAllowedHere()) return null;
  ensureListeners();
  let permission = await PushNotifications.checkPermissions();
  if (permission.receive === "prompt" || permission.receive === "prompt-with-rationale") {
    permission = await PushNotifications.requestPermissions();
  }
  if (permission.receive !== "granted") return normalizePermission(permission.receive);
  await registerForPush();
  return "granted";
}

/**
 * App startup. Never shows the OS dialog: both apps only attach listeners (so
 * a tap that launched the app is not lost) and register when the user already
 * allowed notifications. The ask comes after sign-in from the explaining
 * prompt (IosPushPermissionPrompt, iPhone and Android) or notification
 * settings; on Android 13+ two cold "Don't allow" taps block the dialog for good.
 * Android 12 and older report "granted" and register right away.
 */
export async function initNativePush() {
  if (!pushAllowedHere()) return null;
  ensureListeners();
  const permission = await getNativePushPermission();
  if (permission === "granted" && getToken()) {
    if (IS_IOS) {
      PushNotifications.register().catch(() => {});
      refreshNotifyActionToken(getToken()).catch(() => {});
    } else {
      registerForPush().catch(() => {});
    }
  }
  return permission;
}

/** Re-upload last/known token after login. */
export async function syncNativePushToken() {
  if (!pushAllowedHere()) return false;
  ensureListeners();
  try {
    const permission = await PushNotifications.checkPermissions();
    if (permission.receive !== "granted") return false;
    if (!(await registerForPush())) return false;
    if (lastToken) await uploadFcmToken(lastToken);
    return true;
  } catch (err) {
    console.warn("[NativePush] sync failed:", err?.message || err);
    return false;
  }
}

/** On logout: stop notifications on this device for the account being signed out. */
export async function unregisterNativePushToken(authToken) {
  if (!pushAllowedHere()) return;
  const token = lastToken || (IS_IOS ? readStoredIosToken() : "");
  uploadedFor = "";
  if (IS_IOS) await clearNotifyActionToken();
  if (!authToken || !token) return;
  await deleteServerToken(authToken, token);
}

/** This device's native push token (APNs alert on iOS, FCM on Android), for logout. */
export function getNativePushToken() {
  if (!pushAllowedHere()) return "";
  return lastToken || (IS_IOS ? readStoredIosToken() : "");
}

/** This iPhone's APNs alert token (empty until registered). */
export function getIosAlertToken() {
  if (!IS_IOS) return "";
  return lastToken || readStoredIosToken();
}

export function isNativePushPlatform() {
  return pushAllowedHere();
}

export function isNativeIosPush() {
  return IS_IOS;
}
