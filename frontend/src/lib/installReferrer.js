/**
 * Android app: read the Google Play install referrer once (native DescallInstallReferrer
 * plugin, android/app/src/main/java/com/descall/app/DescallInstallReferrerPlugin.java) and keep
 * it with the sign-up attribution (lib/attribution.js saveInstallReferrer). A Play campaign
 * link then names its campaign as the sign-up source instead of "direct". No-op everywhere
 * else and on older app builds without the plugin.
 */
import { saveInstallReferrer } from "./attribution.js";

const DONE_KEY = "descall:attribution:install:asked";

export async function captureInstallReferrer(win = typeof window !== "undefined" ? window : null) {
  try {
    const cap = win?.Capacitor;
    if (!cap || typeof cap.isNativePlatform !== "function" || !cap.isNativePlatform()) return false;
    if (typeof cap.getPlatform !== "function" || cap.getPlatform() !== "android") return false;
    const storage = win.localStorage;
    if (!storage || storage.getItem(DONE_KEY)) return false;
    const plugin = cap.Plugins?.DescallInstallReferrer;
    if (!plugin || typeof plugin.get !== "function") return false;
    storage.setItem(DONE_KEY, "1");
    const res = await plugin.get();
    const referrer = typeof res?.referrer === "string" ? res.referrer.trim() : "";
    if (!referrer) return false;
    saveInstallReferrer({ referrer }, storage);
    return true;
  } catch {
    return false;
  }
}
