// Help center (support.descall.com) selftest: URL table, sign-in handoff, device chips,
// release notes, generated icons, the seven sup.<locale>.js catalogs and the Pages worker
// helpers (public/support-site.js). Run: node src/support/support.selftest.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LOCALES, CATEGORIES, NOINDEX, parsePath, pathFor, pickLocale, switchLocalePath, localeOfSegment, codeFromHash } from "./routes.mjs";
import { describeDevice, deviceChips } from "./device.mjs";
import { PLATFORMS, buildReleases, latestSummary, parseReleaseFile, platformsOf, tagOf } from "./releaseNotes.mjs";
import { formatMessage, isWellFormedMessage } from "../i18n/message.js";
import * as site from "../../public/support-site.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");

/* ---------------- routes ---------------- */
assert.deepEqual(parsePath("/"), { locale: null, page: "root", param: null });
assert.deepEqual(parsePath("/tr"), { locale: "tr", page: "home", param: null });
assert.deepEqual(parsePath("/pt-br/c/calls"), { locale: "pt-BR", page: "category", param: "calls" });
assert.deepEqual(parsePath("/en/articles/forgot-password"), { locale: "en", page: "article", param: "forgot-password" });
assert.equal(parsePath("/en/c/nope").page, "notfound");
assert.equal(parsePath("/xx/status").page, "notfound");
assert.equal(parsePath("/de/requests/0f8fad5b-d9cb-469f-a165-70867728950e").page, "request-detail");
assert.equal(parsePath("/de/requests/not-an-id").page, "notfound");
for (const l of LOCALES) {
  for (const [page, param] of [["home"], ["status"], ["releases"], ["request"], ["requests"], ["signin"], ["search"], ["category", "apps"], ["article", "delete-account"]]) {
    const p = pathFor(l, page, param);
    const r = parsePath(p);
    assert.equal(r.locale, l, p);
    assert.equal(r.page, page, p);
    // The worker parses every URL exactly like the page.
    assert.deepEqual(site.parseSupportPath(p), r, `worker ${p}`);
    assert.equal(site.supportPath(l, page, param), p);
  }
}
assert.equal(localeOfSegment("PT-BR"), "pt-BR");
assert.equal(pickLocale(["de-AT", "en"]), "de");
assert.equal(pickLocale(["pt-PT"]), "pt-BR");
assert.equal(pickLocale(["ja"]), "en");
assert.equal(switchLocalePath(parsePath("/tr/articles/forgot-password"), "fr"), "/fr/articles/forgot-password");
assert.ok(NOINDEX.has("request") && NOINDEX.has("signin") && !NOINDEX.has("article"));
assert.deepEqual(site.LOCALES, LOCALES);
assert.deepEqual(site.CATEGORIES, CATEGORIES);

/* ---------------- sign-in code in the fragment ---------------- */
const jwtish = "eyJhbGciOiJIUzI1NiJ9.eyJzIjoxfQ.abc_DEF-123";
assert.equal(codeFromHash(`#code=${jwtish}`), jwtish);
assert.equal(codeFromHash(`#x=1&code=${jwtish}`), jwtish);
assert.equal(codeFromHash("#code=short"), null);
assert.equal(codeFromHash("#code=<script>alert(1)</script>xxxxxxxxxxxxxxxxx"), null);
assert.equal(codeFromHash(""), null);

/* ---------------- app side of the handoff (src/lib/supportHandoff.js, pure parts) ---------------- */
{
  const src = readFileSync(join(root, "src/lib/supportHandoff.js"), "utf8");
  // Load the pure helpers without the app's HTTP client.
  const pure = src.replace(/^import .*$/m, "const authedRequest = null;");
  const mod = await import(`data:text/javascript,${encodeURIComponent(pure)}`);
  assert.deepEqual(mod.parseSupportSignin("/app/support-signin", "?lang=pt-br"), { lang: "pt-br" });
  assert.deepEqual(mod.parseSupportSignin("/app/support-signin/", "?lang=xx"), { lang: "en" });
  assert.equal(mod.parseSupportSignin("/app/direct", ""), null);
  assert.equal(mod.supportReturnUrl("abc", "tr"), "https://support.descall.com/tr/signin#code=abc");
  assert.equal(mod.supportReturnUrl("abc", "tr", "https://evil.example"), "https://support.descall.com/tr/signin#code=abc");
  assert.equal(mod.supportReturnUrl("abc", "tr", "https://support.descall.com.evil.example"), "https://support.descall.com/tr/signin#code=abc");
  assert.equal(mod.supportReturnUrl("abc", "de", "http://localhost:5173/__support"), "http://localhost:5173/__support/de/signin#code=abc");
  const mem = new Map();
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  mod.rememberSupportSignin("fr", store);
  assert.equal(mod.takeSupportSignin(store).lang, "fr");
  assert.equal(mod.takeSupportSignin(store), null, "taken once");
  mod.rememberSupportSignin("fr", store);
  assert.equal(mod.takeSupportSignin(store, Date.now() + 11 * 60 * 1000), null, "expires after 10 minutes");
}

/* ---------------- device chips ---------------- */
{
  const win = describeDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36");
  assert.equal(win.os, "Windows");
  assert.equal(win.kind, "desktop");
  const ip = describeDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1", { touch: true });
  assert.equal(ip.kind, "phone");
  assert.ok(deviceChips(ip).length >= 2);
  const and = describeDevice("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36");
  assert.equal(and.os, "Android");
}

/* ---------------- release notes ---------------- */
{
  assert.deepEqual(PLATFORMS, ["windows", "iphone", "android", "web"]);
  assert.ok(platformsOf("Windows ve iPhone").includes("windows"));
  assert.equal(tagOf("Düzeltildi: ses kesiliyordu"), "fix");
  const dir = join(root, "..", "docs", "release-notes");
  const files = readdirSync(dir).filter((n) => n.endsWith(".md")).map((n) => ({ name: n, text: readFileSync(join(dir, n), "utf8") }));
  const releases = buildReleases(files);
  assert.ok(releases.length > 0, "release notes parsed");
  for (const r of releases) {
    assert.match(r.version, /^\d+\.\d+\.\d+$/);
    assert.ok(r.sections.length && r.sections.every((x) => x.items.length && x.platforms.every((pl) => PLATFORMS.includes(pl))), r.version);
  }
  const latest = latestSummary(releases, 3);
  assert.ok(latest && latest.items.length <= 3);
  assert.equal(parseReleaseFile("notes.md", "nothing"), null);
  // A lead-in line ("... vardı:") keeps its sub-items, so the home card never shows it cut off.
  const lead = parseReleaseFile("v9.9.8.md", "## Avatarlar\n- Üç neden vardı:\n  - Birinci neden.\n  - İkinci neden.\n- Sonraki madde.\n");
  assert.deepEqual(lead.sections[0].items, ["Üç neden vardı: Birinci neden. İkinci neden.", "Sonraki madde."]);
  const one = parseReleaseFile("v9.9.9.md", "# x\n## Düzeltmeler\n- Ses kesilmesi giderildi\n  - Nerede: Windows, iPhone\n");
  assert.equal(one.version, "9.9.9");
  assert.deepEqual(one.sections[0].platforms, ["windows", "iphone"]);
  assert.equal(one.sections[0].tag, "fix");
}

/* ---------------- generated icons ---------------- */
execFileSync(process.execPath, [join(root, "scripts/gen-support-icons.mjs"), "--check"], { stdio: "pipe" });

/* ---------------- catalogs ---------------- */
const catalogs = {};
for (const l of LOCALES) catalogs[l] = (await import(`../i18n/locales/sup.${l}.js`)).default;
const enKeys = Object.keys(catalogs.en).sort();
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{FE0F}]/u;
const RETIRED = new RegExp(["val" + "orant", "ri" + "ot", "l" + "fg"].join("|"), "i");
for (const l of LOCALES) {
  assert.deepEqual(Object.keys(catalogs[l]).sort(), enKeys, `sup.${l}.js has the same keys as English`);
  for (const [k, v] of Object.entries(catalogs[l])) {
    assert.equal(typeof v, "string", `${l} ${k}`);
    assert.ok(v.trim(), `${l} ${k} empty`);
    assert.ok(isWellFormedMessage(v), `${l} ${k} malformed`);
    assert.ok(!EMOJI.test(v), `${l} ${k} has an emoji`);
    assert.ok(!RETIRED.test(v), `${l} ${k} names a retired feature`);
    // Same placeholders as English.
    const vars = (s) => [...new Set([...s.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]))].sort().join(",");
    assert.equal(vars(v), vars(catalogs.en[k]), `${l} ${k} placeholders`);
  }
}
assert.equal(formatMessage(catalogs.ru["count.articles"], { n: 3 }, "ru").includes("3"), true);

// Every key the site reads exists: static tx("...") plus the dynamic families.
const files = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(jsx?|mjs)$/.test(n) && !n.includes("selftest")) files.push(p);
  }
})(here);
const used = new Set();
for (const f of files) {
  const s = readFileSync(f, "utf8");
  for (const m of s.matchAll(/\btx\(\s*"([^"]+)"/g)) used.add(m[1]);
  for (const m of s.matchAll(/key:\s*"([a-z]+\.[\w.]+)"/g)) used.add(m[1]);
  // No user-visible English in the site's own code: copy lives in the catalogs.
  assert.ok(!EMOJI.test(s), `${f} has an emoji`);
}
const families = {
  cat: [...CATEGORIES, "other"],
  "cat.desc": CATEGORIES,
  dev: ["desktop", "phone", "tablet"],
  "guest.step": ["email", "verify", "request"],
  "rel.plat": PLATFORMS,
  "rel.tag": ["new", "imp", "fix"],
  st: ["new", "in_progress", "resolved", "closed"],
  "status.svc": ["messaging", "voice", "login", "notifications", "web", "desktop"],
  "status.state": ["ok", "minor", "major", "maint", "none"],
  "status.legend": ["ok", "minor", "major", "maint", "none"],
  err: ["generic", "network", "rate"],
};
for (const [fam, ids] of Object.entries(families)) {
  for (const id of ids) used.add(fam === "cat.desc" ? `cat.${id}.desc` : `${fam}.${id}`);
}
const missing = [...used].filter((k) => !(k in catalogs.en));
assert.deepEqual(missing, [], "keys the site reads are in sup.en.js");

/* ---------------- worker head copy = catalogs ---------------- */
for (const l of LOCALES) {
  const c = site.HEAD_COPY[l];
  const s = catalogs[l];
  assert.ok(c, `HEAD_COPY.${l}`);
  assert.equal(c.title, s["meta.title"], `${l} title`);
  assert.equal(c.description, s["meta.description"], `${l} description`);
  assert.equal(c.status, s["status.title"], `${l} status`);
  assert.equal(c.releases, s["rel.title"], `${l} releases`);
  assert.equal(c.request, s["req.title"], `${l} request`);
  assert.equal(c.requests, s["mine.title"], `${l} requests`);
  assert.equal(c.search, s["search.title"], `${l} search`);
  assert.equal(c.notfound, s["nf.title"], `${l} notfound`);
  for (const id of CATEGORIES) {
    assert.equal(c.cat[id][0], s[`cat.${id}`], `${l} cat.${id}`);
    assert.equal(c.cat[id][1], s[`cat.${id}.desc`], `${l} cat.${id}.desc`);
  }
}

/* ---------------- worker helpers ---------------- */
assert.ok(site.isSupportHost("support.descall.com") && site.isSupportHost("SUPPORT.descall.com"));
assert.ok(!site.isSupportHost("descall.com") && !site.isSupportHost("support.descall.com.evil.example"));
assert.equal(site.localeFromAcceptLanguage("de-DE,de;q=0.9,en;q=0.8"), "de");
assert.equal(site.localeFromAcceptLanguage("pt-PT"), "pt-BR");
assert.equal(site.localeFromAcceptLanguage("ja, tr;q=0.5"), "tr");
assert.equal(site.localeFromAcceptLanguage(""), "en");
assert.ok(site.isSupportAsset("/assets/support-abc.js") && site.isSupportAsset("/support-theme.js") && !site.isSupportAsset("/tr/status"));
const robots = site.robotsTxt();
assert.match(robots, /Disallow: \/tr\/request\n/);
assert.match(robots, /Disallow: \/pt-br\/signin/);
assert.match(robots, /Sitemap: https:\/\/support\.descall\.com\/sitemap\.xml/);
{
  const shell = readFileSync(join(root, "support.html"), "utf8");
  assert.ok(shell.includes("<!--support-head-->") && shell.includes("<!--support-ssr-->"), "support.html markers");
  assert.ok(!/<script>(?!<\/script>)/.test(shell.replace(/<script[^>]*src=[^>]*><\/script>/g, "")), "no inline script in support.html (site CSP)");
  const article = { slug: "forgot-password", locale: "tr", locales: ["tr", "en"], category: "account", title: "A <b>", summary: "S \"q\"", html: "<p>x</p>" };
  const html = site.renderSupportShell(shell, { locale: "tr", page: "article", param: "forgot-password" }, { article });
  assert.match(html, /<html lang="tr"/);
  assert.match(html, /<title>A &lt;b&gt; \| Descall Yardım Merkezi<\/title>/);
  assert.equal((html.match(/<title>/g) || []).length, 1, "one title");
  assert.equal((html.match(/name="description"/g) || []).length, 1, "one description");
  assert.match(html, /rel="canonical" href="https:\/\/support\.descall\.com\/tr\/articles\/forgot-password"/);
  assert.match(html, /hreflang="en"/);
  assert.ok(!/hreflang="de"/.test(html), "hreflang only for languages the article has");
  assert.match(html, /<h1>A &lt;b&gt;<\/h1>/);
  assert.ok(!html.includes("<p>S &quot;q&quot;</p>"), "a body that opens with a paragraph is its own lead (summary not repeated)");
  const noLead = site.articleSsrHtml({ ...article, html: "<h2>x</h2>" }, { locale: "tr" });
  assert.ok(noLead.includes("<p>S &quot;q&quot;</p>"), "the summary leads a body without an opening paragraph");
  const req = site.renderSupportShell(shell, { locale: "en", page: "request", param: null });
  assert.match(req, /name="robots" content="noindex, follow"/);
  assert.ok(!/rel="canonical"/.test(req), "no canonical on noindex pages");
  const home = site.renderSupportShell(shell, { locale: "fr", page: "home", param: null });
  assert.equal((home.match(/hreflang=/g) || []).length, LOCALES.length + 1, "hreflang for every locale + x-default");
}

/* ---------------- worker request handling ---------------- */
{
  const shell = readFileSync(join(root, "support.html"), "utf8");
  const deps = { readAsset: async (p) => (p === "/support.html" ? new Response(shell) : new Response("", { status: 404 })), applySecurityHeaders: (h) => h, cache: null, waitUntil: null };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    if (String(u).includes("/api/support/articles/known-article")) {
      assert.match(String(u), /view=0/, "the worker read does not count a view");
      return new Response(JSON.stringify({ article: { slug: "known-article", locale: "en", locales: ["en"], category: "calls", title: "Known", summary: "", html: "<p>hi</p>" } }), { status: 200 });
    }
    if (String(u).includes("/api/support/articles/")) return new Response("{}", { status: 404 });
    if (String(u).includes("/api/support/sitemap.xml")) return new Response("<urlset></urlset>", { status: 200 });
    return new Response("", { status: 500 });
  };
  const go = async (path, headers = {}) => {
    const url = new URL(`https://support.descall.com${path}`);
    return site.handleSupport(new Request(url, { headers }), {}, url, deps);
  };
  try {
    let r = await go("/", { "accept-language": "ru-RU,ru;q=0.9" });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get("location"), "/ru");
    r = await go("/tr/");
    assert.equal(r.status, 301);
    assert.equal(r.headers.get("location"), "/tr");
    r = await go("/PT-BR/status");
    assert.equal(r.headers.get("location"), "/pt-br/status");
    r = await go("/en/articles/known-article");
    assert.equal(r.status, 200);
    assert.match(await r.text(), /<h1>Known<\/h1><p>hi<\/p>/);
    r = await go("/en/articles/missing-article");
    assert.equal(r.status, 404);
    assert.equal(r.headers.get("x-robots-tag"), "noindex, follow");
    r = await go("/en/requests");
    assert.equal(r.headers.get("x-robots-tag"), "noindex, follow");
    r = await go("/robots.txt");
    assert.match(await r.text(), /Sitemap:/);
    r = await go("/sitemap.xml");
    assert.match(r.headers.get("content-type"), /xml/);
    assert.equal(await go("/assets/support-x.js"), null, "assets go to the normal path");
  } finally {
    globalThis.fetch = realFetch;
  }
}

/* ---------------- descall.com hands the old paths to the help center ---------------- */
{
  const worker = readFileSync(join(root, "public/_worker.js"), "utf8");
  const redirects = readFileSync(join(root, "public/_redirects"), "utf8");
  const vercel = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
  assert.match(worker, /isSupportHost\(url\.hostname\)/);
  for (const p of ["/support", "/help", "/yardim"]) {
    assert.ok(worker.includes(`"${p}": "https://support.descall.com/"`), `_worker.js ${p}`);
    if (p !== "/support") assert.ok(redirects.includes(`${p} https://support.descall.com/ 301`), `_redirects ${p}`);
    assert.ok(vercel.redirects.some((r) => r.source === p && r.destination === "https://support.descall.com/"), `vercel.json ${p}`);
  }
  // The support host reads its shell through ASSETS.fetch("/support.html") -> "/support", and Pages
  // applies _redirects to that read: a rule for either path served the app shell on support.descall.com.
  for (const line of redirects.split("\n")) {
    assert.ok(!/^\/support(\.html)?\s/.test(line.trim()), `_redirects must not redirect ${line.trim()}`);
  }
}

console.log(`support.selftest: ok (${enKeys.length} keys x ${LOCALES.length} locales, ${used.size} used)`);
