export const LATEST_WINDOWS_SETUP_URL =
  "https://github.com/DemirSarpKurtlar/Descall/releases/latest/download/Descall-Setup.exe";

/** Descall in the Microsoft Store (live since 21 Dec 2026, docs/desktop/microsoft-store.md). */
export const MICROSOFT_STORE_ID = "9P0RB0CH834V";
export const MICROSOFT_STORE_URL = `https://apps.microsoft.com/detail/${MICROSOFT_STORE_ID}`;

export const DESKTOP_RELEASE_FALLBACK = {
  tagName: "",
  version: "",
  name: "",
  htmlUrl: "https://github.com/DemirSarpKurtlar/Descall/releases/latest",
  windowsDownloadUrl: LATEST_WINDOWS_SETUP_URL,
  macDownloadUrl: null,
  repo: "DemirSarpKurtlar/Descall",
  fallback: true,
};

/**
 * The Mac disk image from /api/app/latest-release, or null. The backend only names a
 * notarized build; anything else (no build yet, not https, not a .dmg) hides the Mac option.
 */
export function macDownloadFrom(data) {
  const url = String(data?.macDownloadUrl || "");
  return /^https:\/\/[^\s]+\.dmg(?:[?#]|$)/i.test(url) ? url : null;
}
