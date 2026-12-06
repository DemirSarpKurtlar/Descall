"use strict";

/**
 * DescallSetup manifest mirror (default URL compiled into desktop/crates/descall-setup
 * layout.rs when no DESCALL_SETUP_MANIFEST_URL is given):
 *   GET /api/desktop/setup/win-x64/manifest.json
 *   GET /api/desktop/setup/win-x64/manifest.json.minisig
 *
 * Before this route existed both answered 404, so a DescallSetup built without the release
 * workflow's URL could never install. The files come from the GitHub `desktop-latest` channel
 * (tauri-release.yml "Move the desktop-latest channel") and are served byte for byte: the
 * setup checks the minisign signature over the exact manifest bytes against the key compiled
 * into it, so this server cannot change what gets installed, only whether it is reachable.
 *
 * The two files are fetched together and cached as one pair (fresh FRESH_MS, last good pair
 * served up to STALE_MS while GitHub fails), so the manifest and its signature always come
 * from the same release. Shape checks before a pair is accepted: the manifest parses, names a
 * version, a payload with parts, and a GitHub mirror on `desktop-v<version>` (the tag the
 * release workflow publishes); the signature looks like a minisign file. Anything else = 503.
 */

const FRESH_MS = 5 * 60 * 1000;
const STALE_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const MAX_MANIFEST_BYTES = 256 * 1024;
const MAX_SIG_BYTES = 4 * 1024;
const PLATFORMS = new Set(["win-x64"]);

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

function channelBase(env = process.env) {
  if (env.DESKTOP_SETUP_CHANNEL_URL) return env.DESKTOP_SETUP_CHANNEL_URL.replace(/\/+$/, "");
  const repo = env.GITHUB_RELEASE_REPO || "DemirSarpKurtlar/Descall";
  return `https://github.com/${repo}/releases/download/desktop-latest`;
}

/** The manifest the setup can use and that belongs to its own release; null otherwise. */
function validSetupManifest(text) {
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  if (m.product !== "Descall" || typeof m.version !== "string" || !SEMVER_RE.test(m.version)) return null;
  if (m.arch !== undefined && m.arch !== "x64") return null;
  const p = m.payload;
  if (!p || typeof p !== "object" || typeof p.file !== "string" || !SHA256_RE.test(String(p.sha256 || ""))) return null;
  if (!Array.isArray(p.parts) || !p.parts.length || !p.parts.every((h) => SHA256_RE.test(String(h)))) return null;
  if (!Array.isArray(m.mirrors) || !m.mirrors.length) return null;
  const tag = `/releases/download/desktop-v${m.version}/`;
  const onTag = m.mirrors.some((mi) => {
    try {
      const u = new URL(String(mi && mi.base));
      return u.protocol === "https:" && u.hostname === "github.com" && u.pathname.endsWith(tag);
    } catch {
      return false;
    }
  });
  if (!onTag) return null;
  return m;
}

function validMinisig(text) {
  const lines = String(text || "").replace(/\r\n/g, "\n").trim().split("\n");
  return lines.length >= 4 && lines[0].startsWith("untrusted comment:") && lines[2].startsWith("trusted comment:");
}

function createSetupFeed({ fetchImpl = globalThis.fetch, now = Date.now, base = channelBase(), freshMs = FRESH_MS, staleMs = STALE_MS, timeoutMs = FETCH_TIMEOUT_MS, log = console } = {}) {
  let cache = null; // { at, manifest: string, minisig: string, version }
  let inflight = null;

  async function get(url, max, controller) {
    const res = await fetchImpl(url, { headers: { "User-Agent": "Descall-Server" }, redirect: "follow", signal: controller.signal });
    if (!res.ok) throw new Error(`${url.split("/").pop()} HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > max) throw new Error(`${url.split("/").pop()} too large`);
    return text;
  }

  async function fetchPair() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const [manifest, minisig] = await Promise.all([
        get(`${base}/manifest.json`, MAX_MANIFEST_BYTES, controller),
        get(`${base}/manifest.json.minisig`, MAX_SIG_BYTES, controller),
      ]);
      const parsed = validSetupManifest(manifest);
      if (!parsed) throw new Error("manifest.json is not a usable setup manifest for its desktop-v tag");
      if (!validMinisig(minisig)) throw new Error("manifest.json.minisig is not a minisign signature");
      return { at: now(), manifest, minisig, version: parsed.version };
    } finally {
      clearTimeout(timer);
    }
  }

  async function latest() {
    if (cache && now() - cache.at < freshMs) return cache;
    if (!inflight) {
      inflight = fetchPair()
        .then((pair) => {
          cache = pair;
          return pair;
        })
        .catch((e) => {
          log.warn?.(`[desktop-setup] manifest fetch failed: ${e && e.message ? e.message : e}`);
          return null;
        })
        .finally(() => {
          inflight = null;
        });
    }
    const fetched = await inflight;
    if (fetched) return fetched;
    if (cache && now() - cache.at < staleMs) return cache;
    return null;
  }

  return { latest };
}

/** { status: 200, body, type } | { status: 404 | 503 } */
async function answerSetup(feed, { platform, file }) {
  if (!PLATFORMS.has(platform)) return { status: 404 };
  if (file !== "manifest.json" && file !== "manifest.json.minisig") return { status: 404 };
  const pair = await feed.latest();
  if (!pair) return { status: 503 };
  if (file === "manifest.json") return { status: 200, body: pair.manifest, type: "application/json; charset=utf-8" };
  return { status: 200, body: pair.minisig, type: "text/plain; charset=utf-8" };
}

module.exports = { createSetupFeed, answerSetup, validSetupManifest, validMinisig, channelBase, FRESH_MS, STALE_MS };
