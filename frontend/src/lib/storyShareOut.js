/**
 * Getting a finished story (video + PNG, lib/storyEncode.js) out of the app.
 *  - iPhone / iPad app and phone browsers: the system share sheet with the file (Instagram,
 *    TikTok, Save to Photos ...). WKWebView and mobile Safari / Chrome take files in
 *    navigator.share.
 *  - Android app: Android's WebView has no Web Share API, so the files go to the native
 *    DescallStoryShare plugin (android/.../DescallStorySharePlugin.java, system chooser).
 *  - Desktop web, Electron and Tauri: a normal download; Instagram / TikTok cannot take a story
 *    from a computer, so the window says to upload it from the phone.
 * Instagram's own "add to story" needs a Meta App ID (lib/storyShare.js INSTAGRAM_STORIES_APP_ID).
 */
import { preferShareSheet } from "./saveImageFile.js";
import { isNativeAndroid } from "./platform.js";

/** "sheet" (system share sheet), "android" (native chooser) or "download". */
export function shareMode({ nav = typeof navigator !== "undefined" ? navigator : null, win = typeof window !== "undefined" ? window : null } = {}) {
  if (isNativeAndroid() && androidPlugin(win)) return "android";
  if (preferShareSheet({ nav, win })) return "sheet";
  return "download";
}

/** True where "Diğer" can open a system share menu at all (desktop Chrome / Edge / Safari too). */
export function canShareFiles(files, nav = typeof navigator !== "undefined" ? navigator : null) {
  if (!nav || typeof nav.share !== "function" || typeof File !== "function") return false;
  try {
    return !nav.canShare || nav.canShare({ files });
  } catch {
    return false;
  }
}

function androidPlugin(win = typeof window !== "undefined" ? window : null) {
  const cap = win?.Capacitor;
  if (!cap?.isPluginAvailable?.("DescallStoryShare")) return null;
  return cap.registerPlugin ? cap.registerPlugin("DescallStoryShare") : cap.Plugins?.DescallStoryShare || null;
}

export function toFile(blob, name) {
  return new File([blob], name, { type: blob.type || "application/octet-stream" });
}

/** Plain download of one blob. */
export function downloadBlob(blob, name, doc = typeof document !== "undefined" ? document : null) {
  if (!blob || !doc) return false;
  const url = URL.createObjectURL(blob);
  const a = doc.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  a.style.display = "none";
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return true;
}

async function blobBase64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Hands files to the system share UI. Returns "shared" | "cancelled" | "needs-tap" | "unsupported".
 * `items`: [{ blob, name }].
 */
export async function shareFiles(items, { title = "", text = "" } = {}) {
  const list = items.filter((x) => x?.blob);
  if (!list.length) return "unsupported";
  const plugin = isNativeAndroid() ? androidPlugin() : null;
  if (plugin) {
    try {
      const files = await Promise.all(list.map(async (x) => ({ name: x.name, mime: x.blob.type, data: await blobBase64(x.blob) })));
      await plugin.share({ files, title });
      return "shared";
    } catch {
      return "unsupported";
    }
  }
  const files = list.map((x) => toFile(x.blob, x.name));
  if (!canShareFiles(files)) return "unsupported";
  try {
    await navigator.share(title || text ? { files, title, text } : { files });
    return "shared";
  } catch (err) {
    if (err?.name === "AbortError") return "cancelled";
    // The tap that started it was spent while the video was being made: one more tap shares.
    if (err?.name === "NotAllowedError") return "needs-tap";
    return "unsupported";
  }
}
