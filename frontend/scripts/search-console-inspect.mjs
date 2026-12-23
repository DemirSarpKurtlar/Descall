#!/usr/bin/env node
/**
 * Asks Google (URL Inspection API) what it holds for our main pages: indexed or not, why,
 * last crawl, and the canonical Google picked. Read only, prints one line per page.
 * Run by .github/workflows/search-console-sync.yml with "inspect" ticked (same secret and
 * variable as search-console-sync.mjs, see docs/ops/search-console-sync.md).
 */
import { pathToFileURL } from "node:url";
import { fetchAccessToken, parseServiceAccount } from "./search-console-sync.mjs";

const INSPECT_URL = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const SITE = "https://descall.com";

export const PAGES = [
  "/", "/tr", "/download", "/tr/download", "/features", "/faq", "/discord-alternative", "/apps-like-discord",
  "/blog", "/blog/best-discord-alternatives-2026", "/blog/discord-vs-descall", "/blog/screen-share-with-friends",
  "/blog/online-study-group-voice-chat", "/blog/set-up-a-community-server", "/tr/discord-alternatifi",
  "/tr/discord-alternatifleri", "/tr/turk-sohbet-uygulamasi", "/tr/sesli-sohbet-uygulamasi",
  "/tr/sesli-sohbet-programi", "/tr/discord-acildi-mi", "/tr/cs2-sesli-sohbet", "/es/apps-like-discord",
  "/pt-br/apps-like-discord", "/fr",
];

/** One readable line for one inspection answer. */
export function describe(path, result) {
  const r = result?.indexStatusResult || {};
  const short = (v) => String(v || "-").replace(SITE, "") || "/";
  return [
    path, r.verdict || "?", r.coverageState || "?", `crawled ${String(r.lastCrawlTime || "never").slice(0, 16)}`,
    `robots ${r.robotsTxtState || "?"}`, `indexing ${r.indexingState || "?"}`, `fetch ${r.pageFetchState || "?"}`,
    `google-canonical ${short(r.googleCanonical)}`, `as ${r.crawledAs || "?"}`,
  ].join(" | ");
}

export async function inspect(env = process.env, { fetchImpl = fetch, log = console.log, pages = PAGES } = {}) {
  const raw = String(env.GSC_SERVICE_ACCOUNT_JSON || "").trim();
  if (!raw) return [];
  const token = await fetchAccessToken(parseServiceAccount(raw), { fetchImpl });
  if (env.GITHUB_ACTIONS) log(`::add-mask::${token}`);
  const one = async (path) => {
    const res = await fetchImpl(INSPECT_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ inspectionUrl: SITE + path, siteUrl: env.GSC_SITE_URL, languageCode: "en-US" }),
    });
    const json = await res.json().catch(() => ({}));
    return res.ok ? describe(path, json.inspectionResult) : `${path} | HTTP ${res.status} ${json?.error?.message || ""}`;
  };
  const lines = [];
  for (let i = 0; i < pages.length; i += 6) lines.push(...(await Promise.all(pages.slice(i, i + 6).map(one))));
  lines.forEach((l) => log(l));
  return lines;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  inspect().catch(() => {
    // No error text: it can carry parts of the key. The sync step before this one uses the
    // same key and explains a sign-in problem.
    console.error("::error::Index status check failed (sign-in or network).");
    process.exit(1);
  });
}
