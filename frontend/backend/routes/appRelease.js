"use strict";

const express = require("express");
const { createFeed } = require("../lib/desktopTauriUpdates");

const router = express.Router();

const GITHUB_REPO = process.env.GITHUB_RELEASE_REPO || "DemirSarpKurtlar/Descall";
const GITHUB_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;

/** Keep in sync with frontend/src/lib/desktopRelease.js when cutting releases.
 * Stable asset name uploaded beside the versioned Setup so this URL always
 * follows GitHub releases/latest. */
const LATEST_WINDOWS_SETUP_URL =
  `https://github.com/${GITHUB_REPO}/releases/latest/download/Descall-Setup.exe`;

/** Descall Dev channel (tauri-release.yml channel=dev): its own prerelease, never `releases/latest`. */
const DEV_CHANNEL_TAG = "desktop-dev-latest";
const DEV_WINDOWS_SETUP_URL =
  `https://github.com/${GITHUB_REPO}/releases/download/${DEV_CHANNEL_TAG}/Descall-Dev-Setup.exe`;

const FALLBACK_RELEASE = {
  tagName: "",
  version: "",
  name: "",
  publishedAt: new Date().toISOString(),
  htmlUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
  windowsDownloadUrl: LATEST_WINDOWS_SETUP_URL,
  // The Android APK filename is version-suffixed per release
  // (Descall-APK-vX.Y.Z.apk), so it cannot be guessed without a live asset
  // list. Send people to the releases page instead of a dead direct link.
  androidDownloadUrl: null,
  // No asset list without the API: the download page hides the Mac button (graceful).
  macDownloadUrl: null,
  // Descall Dev (docs/desktop/dev-channel.md): never on the public download page, only for
  // the owner's own links. The stable setup name on desktop-dev-latest always exists once a
  // Dev release went out.
  devWindowsDownloadUrl: DEV_WINDOWS_SETUP_URL,
  devMacDownloadUrl: null,
  repo: GITHUB_REPO,
  fallback: true,
};

/** The Tauri desktop channel (tauri-release.yml): a notarized Mac build is uploaded there as
 * a stable `Descall-macOS.dmg` (docs/desktop/macos.md). */
const DESKTOP_CHANNEL_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/tags/desktop-latest`;
const DEV_CHANNEL_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/tags/${DEV_CHANNEL_TAG}`;

let cache = { at: 0, payload: null };
const CACHE_MS = 5 * 60 * 1000;

function pickWindowsExeUrl(release) {
  if (!release?.assets?.length) return null;

  const exes = release.assets.filter((a) => {
    const n = (a.name || "").toLowerCase();
    return n.endsWith(".exe") && !n.includes("portable") && !n.includes("blockmap");
  });

  // Since 4.5.0 the stable Descall-Setup.exe is the Rust (Tauri) setup (release.yml /
  // tauri-release.yml swap it in); the versioned Descall-Setup-X.Y.Z.exe is the last Electron
  // build, kept only for the Electron updater (the migration bridge). Stable name first.
  const stable = exes.find((a) => (a.name || "").toLowerCase() === "descall-setup.exe");
  if (stable?.browser_download_url) return stable.browser_download_url;
  const setupExact = exes.find((a) => /descall-setup-\d+\.\d+\.\d+/i.test(a.name || ""))
    || exes.find((a) => {
      const n = (a.name || "").toLowerCase();
      return n.includes("setup");
    });
  if (setupExact?.browser_download_url) return setupExact.browser_download_url;

  const setupLoose = exes.find((a) => {
    const n = (a.name || "").toLowerCase();
    return n.includes("descall") && !n.includes("portable");
  });
  if (setupLoose?.browser_download_url) return setupLoose.browser_download_url;

  return exes[0]?.browser_download_url || null;
}

/** Android asset name is version-suffixed (Descall-APK-vX.Y.Z.apk) per the
 * release workflow, so it must be resolved from the live asset list. Debug / unsigned
 * builds are never offered (they cannot update to a signed install). */
function pickAndroidApkUrl(release) {
  if (!release?.assets?.length) return null;
  const apks = release.assets.filter((a) => {
    const n = (a.name || "").toLowerCase();
    return n.endsWith(".apk") && !/debug|unsigned/.test(n) && /^https:\/\//.test(a.browser_download_url || "");
  });
  const named = apks.find((a) => /^descall-apk-v?\d+\.\d+\.\d+/i.test(a.name || ""));
  return (named || apks[0])?.browser_download_url || null;
}

/**
 * "v4.4.15" or "android-v4.4.15" -> [4, 4, 15]; anything else -> null. android-v<version> is
 * the Android build's own release (android-build.yml) when the v<version> release does not
 * exist yet (desktop production waits for the owner's "yayınla", docs/desktop/dev-channel.md);
 * it is never a prerelease and never "latest". Desktop tags (desktop-v, desktop-dev-v) and the
 * channel releases never match.
 */
function semverOf(tag) {
  const m = String(tag || "").match(/^(?:android-)?v?(\d+)\.(\d+)\.(\d+)/i);
  return m ? m.slice(1).map(Number) : null;
}

function compareSemver(a, b) {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/**
 * The newest APK across a list of releases (GET /releases): published, not a draft or a
 * prerelease, highest version that carries a signed APK. The Android build attaches the APK
 * after the Windows release is out (and only when the keystore secrets exist), so the latest
 * release often has none yet: the newest older one is still a working direct download
 * (androidDownloadUrl was null on every release until Dec 2026). v<version> and
 * android-v<version> releases count alike; the highest version wins. Returns { url, tag } or null.
 */
function newestApk(releases) {
  let best = null;
  for (const r of Array.isArray(releases) ? releases : []) {
    if (!r || r.draft || r.prerelease) continue;
    const ver = semverOf(r.tag_name);
    const url = pickAndroidApkUrl(r);
    if (!ver || !url) continue;
    if (!best || compareSemver(ver, best.ver) > 0) best = { ver, url, tag: r.tag_name };
  }
  return best ? { url: best.url, tag: best.tag } : null;
}

const RELEASES_LIST_API = `https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=30`;

/** Last APK found, kept for the rate-limited fallback (the URL is permanent). */
let lastKnownApk = null;

async function recentApk(fetchImpl = fetch) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetchImpl(RELEASES_LIST_API, { headers: githubHeaders(), signal: controller.signal });
    if (!res.ok) return null;
    return newestApk(await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function rememberApk(found) {
  if (found?.url) lastKnownApk = { url: found.url, tag: found.tag || "" };
  return found;
}

/**
 * The macOS disk image (one universal build, Apple Silicon and Intel), or null. Only a
 * notarized build: tauri-release.yml names an ad-hoc signed CI build "...-UNSIGNED.dmg", and
 * Gatekeeper would refuse that one on a normal Mac, so it is never offered here.
 */
function pickMacDmgUrl(release, { dev = false } = {}) {
  if (!release?.assets?.length) return null;
  const dmgs = release.assets.filter((a) => {
    const n = (a.name || "").toLowerCase();
    // Descall Dev images (descall-dev-*) are only ever the Dev app's, never the public one.
    if (n.startsWith("descall-dev-") !== dev) return false;
    return n.endsWith(".dmg") && !n.includes("unsigned") && /^https:\/\//.test(a.browser_download_url || "");
  });
  const stable = dmgs.find((a) => (a.name || "").toLowerCase() === "descall-macos.dmg");
  const pick = stable || dmgs.find((a) => /universal/i.test(a.name || "")) || dmgs[0];
  return pick?.browser_download_url || null;
}

/**
 * The Rust (Tauri) Windows setup of the desktop channel: the stable Descall-Desktop-Setup.exe
 * (tauri-release.yml copies the NSIS setup there), else a versioned
 * Descall-Desktop-X.Y.Z-x64-setup.exe. Never the updater signature or an archive.
 */
function pickTauriSetupUrl(release) {
  if (!release?.assets?.length) return null;
  const ok = (a) => /^https:\/\//.test(a.browser_download_url || "");
  const stable = release.assets.find((a) => (a.name || "").toLowerCase() === "descall-desktop-setup.exe" && ok(a));
  if (stable) return stable.browser_download_url;
  const versioned = release.assets.find((a) => /^descall-desktop-\d+\.\d+\.\d+-x64-setup\.exe$/i.test(a.name || "") && ok(a));
  return versioned?.browser_download_url || null;
}

/**
 * The Descall Dev Windows setup: the stable Descall-Dev-Setup.exe, else a versioned
 * Descall-Dev-Desktop-X.Y.Z-x64-setup.exe. Never a production asset (the Dev release
 * carries none, but a hand-uploaded one must not be picked up as the Dev app).
 */
function pickDevSetupUrl(release) {
  if (!release?.assets?.length) return null;
  const ok = (a) => /^https:\/\//.test(a.browser_download_url || "");
  const stable = release.assets.find((a) => (a.name || "").toLowerCase() === "descall-dev-setup.exe" && ok(a));
  if (stable) return stable.browser_download_url;
  const versioned = release.assets.find((a) => /^descall-dev-desktop-\d+\.\d+\.\d+-x64-setup\.exe$/i.test(a.name || "") && ok(a));
  return versioned?.browser_download_url || null;
}

/** The Descall Dev disk image: notarized only, like the production one; Dev names only. */
function pickDevMacDmgUrl(release) {
  if (!release?.assets?.length) return null;
  const stable = release.assets.find((a) => (a.name || "").toLowerCase() === "descall-dev-macos.dmg" && /^https:\/\//.test(a.browser_download_url || ""));
  return stable?.browser_download_url || pickMacDmgUrl(release, { dev: true });
}

/** The desktop channel release (desktop-latest, or desktop-dev-latest), or null. */
async function fetchDesktopChannel(fetchImpl = fetch, api = DESKTOP_CHANNEL_API) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetchImpl(api, { headers: githubHeaders(), signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/** The Mac download from the desktop channel release, when the Electron release has none. */
async function channelMacUrl(fetchImpl = fetch) {
  return pickMacDmgUrl(await fetchDesktopChannel(fetchImpl));
}

/** The Windows download since 4.5.0: the Rust app from the desktop channel. */
async function channelWindowsUrl(fetchImpl = fetch) {
  return pickTauriSetupUrl(await fetchDesktopChannel(fetchImpl));
}

/** Descall Dev downloads from desktop-dev-latest (stable Windows URL when GitHub says nothing). */
async function devDownloads(fetchImpl = fetch) {
  const release = await fetchDesktopChannel(fetchImpl, DEV_CHANNEL_API);
  return {
    devWindowsDownloadUrl: pickDevSetupUrl(release) || DEV_WINDOWS_SETUP_URL,
    devMacDownloadUrl: pickDevMacDmgUrl(release),
  };
}

/**
 * The latest tag without the REST API: github.com/<repo>/releases/latest answers with a
 * redirect to /releases/tag/<tag>. That page is not under the API's 60 requests/hour
 * limit, so a rate-limited server still shows "v4.1.4" instead of a bare "Latest release"
 * (screenshot 77, Nov 2026: production served the fallback with no version for days).
 */
function tagFromLocation(location) {
  const m = String(location || "").match(/\/releases\/tag\/([^/?#]+)/);
  if (!m) return null;
  const tag = decodeURIComponent(m[1]);
  return /^v?\d+\.\d+\.\d+[\w.-]*$/i.test(tag) ? tag : null;
}

async function latestTagFromRedirect(fetchImpl = fetch) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetchImpl(`https://github.com/${GITHUB_REPO}/releases/latest`, {
      method: "HEAD",
      redirect: "manual",
      headers: { "User-Agent": "Descall-Server" },
      signal: controller.signal,
    });
    return tagFromLocation(res.headers.get("location"));
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/** The fallback payload, with the version when the redirect gives it. */
function fallbackWithTag(tag) {
  const android = lastKnownApk?.url ? { androidDownloadUrl: lastKnownApk.url } : {};
  if (!tag) return lastKnownApk?.url ? { ...FALLBACK_RELEASE, ...android } : FALLBACK_RELEASE;
  return {
    ...FALLBACK_RELEASE,
    ...android,
    tagName: tag,
    version: tag.replace(/^v/i, ""),
    htmlUrl: `https://github.com/${GITHUB_REPO}/releases/tag/${encodeURIComponent(tag)}`,
  };
}

/**
 * The version people actually get. `releases/latest` is the last Electron release (v4.7.1, the
 * migration bridge) while the Windows / Mac downloads are the Rust app on the desktop channel, so
 * the download page kept saying "v4.7.1" for weeks. The channel's own latest.json names the
 * version; it is a plain release asset, so it works without the REST API and its rate limit.
 */
const desktopFeed = createFeed({ channel: "production" });

function withDesktopVersion(payload, manifest) {
  const version = String(manifest?.version || "");
  if (!/^\d+\.\d+\.\d+$/.test(version)) return payload;
  const shown = semverOf(payload.version);
  if (shown && compareSemver(shown, semverOf(version)) >= 0) return payload;
  return {
    ...payload,
    tagName: `v${version}`,
    version,
    publishedAt: manifest.pub_date || payload.publishedAt,
    htmlUrl: `https://github.com/${GITHUB_REPO}/releases/tag/desktop-v${version}`,
  };
}

async function desktopVersioned(payload, feed = desktopFeed) {
  try {
    return withDesktopVersion(payload, await feed.latest());
  } catch {
    return payload;
  }
}

function githubHeaders() {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "Descall-Server",
  };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_RELEASE_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function payloadFromRelease(release) {
  return {
    tagName: release.tag_name,
    version: String(release.tag_name || "").replace(/^v/i, ""),
    name: release.name,
    publishedAt: release.published_at,
    htmlUrl: release.html_url,
    windowsDownloadUrl: pickWindowsExeUrl(release),
    androidDownloadUrl: pickAndroidApkUrl(release),
    macDownloadUrl: pickMacDmgUrl(release),
    devWindowsDownloadUrl: DEV_WINDOWS_SETUP_URL,
    devMacDownloadUrl: null,
    repo: GITHUB_REPO,
    fallback: false,
  };
}

/** Public — used by landing page to avoid browser CORS to GitHub */
router.get("/latest-release", async (_req, res) => {
  try {
    if (cache.payload && Date.now() - cache.at < CACHE_MS) {
      res.set("Cache-Control", "public, max-age=120");
      return res.json(cache.payload);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let ghRes;
    try {
      ghRes = await fetch(GITHUB_API, { headers: githubHeaders(), signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }

    if (ghRes.ok) {
      const release = await ghRes.json();
      const payload = payloadFromRelease(release);
      if (!payload.windowsDownloadUrl) {
        payload.windowsDownloadUrl = FALLBACK_RELEASE.windowsDownloadUrl;
        payload.fallback = true;
      }
      // 4.5.0: Windows downloads are the Rust app (desktop channel); the v-release stable
      // Descall-Setup.exe (also the Rust setup once swapped) stays the fallback.
      const [channel, dev] = await Promise.all([fetchDesktopChannel(), devDownloads()]);
      Object.assign(payload, dev);
      const tauriSetup = pickTauriSetupUrl(channel);
      if (tauriSetup) {
        payload.windowsDownloadUrl = tauriSetup;
        payload.fallback = false;
      }
      if (!payload.macDownloadUrl) payload.macDownloadUrl = pickMacDmgUrl(channel);
      if (payload.androidDownloadUrl) rememberApk({ url: payload.androidDownloadUrl, tag: payload.tagName });
      else payload.androidDownloadUrl = rememberApk(await recentApk())?.url || lastKnownApk?.url || null;
      const shown = await desktopVersioned(payload);
      cache = { at: Date.now(), payload: shown };
      res.set("Cache-Control", "public, max-age=120");
      return res.json(shown);
    }

    // Rate limit / outage: still serve a working Setup download for Windows
    const rateRemaining = ghRes.headers.get("x-ratelimit-remaining");
    const bodyText = await ghRes.text().catch(() => "");
    console.warn(
      "[latest-release] GitHub API failed:",
      ghRes.status,
      rateRemaining !== null ? `rateRemaining=${rateRemaining}` : "",
      "— serving fallback",
      FALLBACK_RELEASE.tagName,
      bodyText.slice(0, 300)
    );
    if (!process.env.GITHUB_TOKEN && !process.env.GH_TOKEN && !process.env.GITHUB_RELEASE_TOKEN) {
      console.warn(
        "[latest-release] No GITHUB_TOKEN/GH_TOKEN/GITHUB_RELEASE_TOKEN set — unauthenticated " +
        "GitHub API calls share a 60 req/hr limit across Render's egress IP pool and can be " +
        "exhausted by unrelated traffic. Set one of those env vars to raise it to 5000 req/hr."
      );
    }
    // Cached under the same CACHE_MS window as a successful lookup, so a
    // rate-limited GitHub API is retried at most once every 5 minutes.
    const fallback = await desktopVersioned(fallbackWithTag(await latestTagFromRedirect()));
    cache = { at: Date.now(), payload: fallback };
    res.set("Cache-Control", "public, max-age=60");
    return res.json(fallback);
  } catch (err) {
    console.warn("[latest-release] error:", err.message, "— serving fallback");
    const fallback = await desktopVersioned(fallbackWithTag(await latestTagFromRedirect()));
    res.set("Cache-Control", "public, max-age=60");
    return res.json(fallback);
  }
});

module.exports = router;
module.exports._test = {
  tagFromLocation,
  latestTagFromRedirect,
  fallbackWithTag,
  withDesktopVersion,
  desktopVersioned,
  FALLBACK_RELEASE,
  pickMacDmgUrl,
  channelMacUrl,
  pickAndroidApkUrl,
  newestApk,
  recentApk,
  rememberApk,
  payloadFromRelease,
  pickWindowsExeUrl,
  pickTauriSetupUrl,
  channelWindowsUrl,
  pickDevSetupUrl,
  pickDevMacDmgUrl,
  devDownloads,
  DEV_WINDOWS_SETUP_URL,
  resetApkMemo: () => { lastKnownApk = null; },
};
