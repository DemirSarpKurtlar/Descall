/**
 * Lightweight self-test for sitemap helpers (no HTTP / DB).
 * Run: node frontend/backend/routes/sitemap.selftest.cjs
 */
const assert = require("assert");

function xmlEscape(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

assert.strictEqual(xmlEscape(`a&b<"'>`), "a&amp;b&lt;&quot;&apos;&gt;");

const { staticPages, catalogEntries, siteOrigin } = require("./sitemap.js");

const ORIGIN = "https://descall.com";

async function main() {
// Published sitemaps use the shared catalog. staticPages is only the
// sync fallback (home, download, sitemap.html) if that catalog cannot load.
const fallback = staticPages(ORIGIN).map((p) => p.loc);
assert.deepStrictEqual(fallback.sort(), [
  `${ORIGIN}/`,
  `${ORIGIN}/download`,
  `${ORIGIN}/sitemap.html`,
].sort());

const pages = await catalogEntries(ORIGIN);
const locs = pages.map((p) => p.loc);

assert.ok(locs.includes(`${ORIGIN}/`));
assert.ok(locs.includes(`${ORIGIN}/download`));
assert.ok(locs.includes(`${ORIGIN}/faq`));
assert.ok(locs.includes(`${ORIGIN}/privacy`));
assert.ok(locs.includes(`${ORIGIN}/compare/discord`));
assert.ok(locs.includes(`${ORIGIN}/discord-alternative`));
assert.ok(locs.includes(`${ORIGIN}/alternatives`));
assert.ok(locs.includes(`${ORIGIN}/best-discord-alternative-for-gamers`));
// /discord-alternative-turkey now 301s to /tr/discord-alternatifi (2.10.x), so it must not be listed.
assert.ok(!locs.includes(`${ORIGIN}/discord-alternative-turkey`));
assert.ok(locs.includes(`${ORIGIN}/blog`));
assert.ok(locs.includes(`${ORIGIN}/blog/discord-competitors`));
assert.ok(locs.includes(`${ORIGIN}/apps-like-discord`));
assert.ok(locs.includes(`${ORIGIN}/discord-replacement`));
assert.ok(!locs.some((l) => /lfg|valorant|riot/i.test(l)), "retired gaming pages stay out of the sitemap");

// No invite spam / locale alternates
assert.ok(!pages.some((p) => p.alternates?.length));
assert.ok(!locs.some((l) => l.includes("invite=") || l.includes("announcement=")));

// Every entry carries its site language (one child sitemap per language).
const byLang = (l) => pages.filter((p) => String(p.lang).toLowerCase() === l).map((p) => p.loc);
assert.ok(byLang("en").includes(`${ORIGIN}/features`));
assert.ok(byLang("tr").includes(`${ORIGIN}/gizlilik`), "Turkish-only pages are Turkish");
assert.ok(byLang("de").every((l) => l.startsWith(`${ORIGIN}/de`)));
assert.ok(byLang("pt-br").every((l) => l.startsWith(`${ORIGIN}/pt-br`)));
assert.strictEqual(["en", "tr", "de", "es", "fr", "pt-br", "ru"].reduce((n, l) => n + byLang(l).length, 0), pages.length, "each page in exactly one language");
// Noindex mirror languages (SITE_NOINDEX_LOCALES, 20 Dec 2026) are in no sitemap.
for (const l of ["de", "es", "fr", "pt-br", "ru"]) assert.strictEqual(byLang(l).length, 0, `${l}: noindex mirrors left out`);
assert.ok(!locs.some((l) => /^https:\/\/descall\.com\/(de|es|fr|pt-br|ru)(\/|$)/.test(l)), "no noindex mirror URL");

// Hard SEO invariants
assert.ok(pages.length >= 28);
assert.ok(locs.every((l) => l.startsWith("https://descall.com")));
assert.ok(!locs.some((l) => l.startsWith("http://")));
assert.ok(!locs.some((l) => /onrender\.com|vercel\.app|localhost/i.test(l)));

// siteOrigin ignores request host — always canonical HTTPS apex
const fakeReq = {
  protocol: "http",
  get: (h) => {
    if (h === "host") return "des-call.onrender.com";
    if (h === "x-forwarded-proto") return "http";
    if (h === "x-forwarded-host") return "des-call.onrender.com";
    return null;
  },
};
assert.strictEqual(siteOrigin(fakeReq), "https://descall.com");

// Bad env must not win
const prev = process.env.PUBLIC_APP_URL;
process.env.PUBLIC_APP_URL = "http://des-call.onrender.com";
assert.strictEqual(siteOrigin(fakeReq), "https://descall.com");
process.env.PUBLIC_APP_URL = prev;

// Content dates follow the copy (sitemap lastmod was frozen at 2026-11-13 after the
// 27 Nov and 13 Dec copy changes): home and download carry their real dates.
const lastmodOf = (loc) => pages.find((p) => p.loc === loc)?.lastmod || "";
assert.ok(lastmodOf(`${ORIGIN}/`).startsWith("2026-11-27") || lastmodOf(`${ORIGIN}/`) > "2026-11-27", `home lastmod ${lastmodOf(`${ORIGIN}/`)}`);
assert.ok(lastmodOf(`${ORIGIN}/download`) >= "2026-12-13", `download lastmod ${lastmodOf(`${ORIGIN}/download`)}`);

// The index gives each child its newest content date, never the request time.
{
  const router = require("./sitemap.js").sitemapRouter;
  const layer = router.stack.find((l) => l.route?.path === "/sitemap.xml");
  let body = "";
  await new Promise((resolve, reject) => {
    const res = {
      set() { return res; },
      status() { return res; },
      type() { return res; },
      send(b) { body = String(b); resolve(); return res; },
    };
    Promise.resolve(layer.route.stack[0].handle({ headers: {} }, res)).catch(reject);
  });
  const mods = [...body.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1]);
  // One child per indexed language (en, tr); the noindex mirrors have no child.
  const children = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepStrictEqual(children, [`${ORIGIN}/sitemap-en.xml`, `${ORIGIN}/sitemap-tr.xml`], `children: ${children.join(", ")}`);
  assert.strictEqual(mods.length, children.length, "one lastmod per child");
  // Content dates are YYYY-MM-DD; the request time would be a full ISO timestamp.
  assert.ok(mods.every((m) => /^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/.test(m)), `no request-time lastmod: ${mods.join(", ")}`);
}

console.log("sitemap.selftest.cjs: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
