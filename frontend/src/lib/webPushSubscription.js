import { apiBase } from "./nodeRouting";
import { getToken } from "./storage";

function urlBase64ToUint8Array(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const bytes = atob(padded);
  return Uint8Array.from(bytes, (character) => character.charCodeAt(0));
}

export async function subscribeWebPush() {
  const publicKey = import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY;
  const token = getToken();
  if (
    !publicKey ||
    !token ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    Notification.permission !== "granted"
  ) {
    return false;
  }

  const registration = await navigator.serviceWorker.register("/sw.js");
  const subscription = await registration.pushManager.getSubscription()
    || await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });

  const response = await fetch(`${apiBase()}/api/web-push/subscription`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(subscription),
  });
  if (!response.ok) throw new Error(`Push subscription failed (${response.status})`);
  return true;
}

/**
 * Logout: this browser's push endpoint (so the server drops it with the session),
 * and the browser subscription itself is cancelled, so a signed-out account gets
 * nothing here even if the server call fails. Signing in again subscribes afresh
 * (App.jsx calls subscribeWebPush once `me` is set). Never throws; "" when none.
 */
export async function unsubscribeWebPushForLogout() {
  try {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator) || typeof window === "undefined" || !("PushManager" in window)) {
      return "";
    }
    const registration = (await navigator.serviceWorker.getRegistration("/sw.js").catch(() => null))
      || (await navigator.serviceWorker.getRegistration().catch(() => null));
    const subscription = registration?.pushManager ? await registration.pushManager.getSubscription().catch(() => null) : null;
    if (!subscription) return "";
    const endpoint = String(subscription.endpoint || "");
    subscription.unsubscribe().catch(() => {});
    return endpoint;
  } catch {
    return "";
  }
}

/** Re-subscribe when the browser rotates the push endpoint (common on iOS PWA). */
export function listenForPushSubscriptionChange() {
  if (!("serviceWorker" in navigator)) return () => {};
  const onMessage = (event) => {
    if (event?.data?.type !== "descall:pushsubscriptionchange") return;
    subscribeWebPush().catch((error) => {
      console.warn("[WebPush] Resubscribe after endpoint change failed:", error?.message || error);
    });
  };
  navigator.serviceWorker.addEventListener("message", onMessage);
  return () => navigator.serviceWorker.removeEventListener("message", onMessage);
}
