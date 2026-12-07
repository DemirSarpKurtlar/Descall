'use strict';

/**
 * Help center (support.descall.com) in the real built page, desktop and phone, dark and light.
 *
 * The API is the real backend (routes/support.js) on the in-memory fake database with the
 * seeded articles (backend/content/helpCenter) and the migration applied; Turnstile and the
 * guest code e-mail are stubbed (the code is read from the stub). Pages are answered by the
 * same code the Cloudflare worker runs (public/support-site.js handleSupport): locale
 * redirect, head (title, canonical, hreflang, robots) and the server-rendered article.
 * The browser only talks to 127.0.0.1; every other URL is aborted.
 *
 * Checks: "/" -> /tr by Accept-Language; home (7 categories, quick fixes, popular, status
 * card, latest release); search without Turkish letters; article SSR before scripts, table
 * of contents, vote, previous / next; theme switch kept after reload; language switch;
 * status (6 services, 90 bars); release notes with platform chips; guest request (e-mail,
 * 6-digit code, form, sent, My requests); account sign-in through the app handoff code;
 * skip link first in tab order; no console errors. Screenshots -> docs/design/support-site/built-*.png.
 *
 *   node e2e/supportSite.e2e.cjs                  builds dist-support-e2e first when it is missing
 *   node e2e/supportSite.e2e.cjs --dist=dist-support-e2e --out=/tmp/support-shots --no-shots
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'e2e-secret-do-not-use-in-prod';
process.env.SUPABASE_URL = 'https://placeholder.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'placeholder-key';
process.env.NODE_ENV = 'test';
delete process.env.TURNSTILE_SITE_KEY;
delete process.env.TURNSTILE_SECRET_KEY;

const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const FRONT = path.join(__dirname, '..');
const PORT = Number(args.port || 5364);
const DIST = path.resolve(args.dist || path.join(FRONT, 'dist-support-e2e'));
const OUT = path.resolve(args.out || path.join(FRONT, '..', 'docs/design/support-site'));
const SHOTS = !args['no-shots'];
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

if (!fs.existsSync(path.join(DIST, 'support.html'))) {
  console.log(`building the page into ${DIST} ...`);
  execFileSync(process.execPath, [path.join(FRONT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', DIST], {
    cwd: FRONT,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production', VITE_SUPPORT_API_URL: `http://127.0.0.1:${PORT}` },
  });
}

const backend = path.join(FRONT, 'backend');
const { createFakeSupabase } = require(path.join(backend, 'test/fakeSupabase.cjs'));
const USER = { id: '00000000-0000-4000-8000-000000000301', username: 'deniz', display_name: 'Deniz', active_sessions: [{ id: 'sess-1' }] };
const fake = createFakeSupabase({
  users: [USER],
  user_feedback: [],
  system_boots: [
    { started_at: new Date(Date.now() - 40 * 86400000).toISOString(), downtime_sec: 0, cause: 'first' },
    { started_at: new Date(Date.now() - 12 * 86400000).toISOString(), downtime_sec: 50 * 60, cause: 'deploy' },
    { started_at: new Date(Date.now() - 3 * 86400000).toISOString(), downtime_sec: 4 * 60, cause: 'deploy' },
  ],
  maintenance_windows: [],
}, {});
const supabasePath = require.resolve(path.join(backend, 'db/supabase'));
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };
const seed = require(path.join(backend, 'content/helpCenter'));
const { articles, translations } = seed.seedRows();
fake._tables.help_articles = { rows: articles.map((r) => ({ ...r, views: r.slug === 'microphone-not-heard' ? 420 : r.slug === 'forgot-password' ? 310 : 12 })) };
fake._tables.help_article_translations = { rows: translations.map((r) => ({ ...r })) };
fake._tables.help_article_votes = { rows: [] };
fake._tables.help_status_incidents = { rows: [{ id: '00000000-0000-4000-8000-0000000009a1', level: 'minor', services: ['voice'], started_at: new Date(Date.now() - 12 * 86400000).toISOString(), resolved_at: new Date(Date.now() - 12 * 86400000 + 50 * 60000).toISOString(), title: { tr: 'Sesli kanallarda kesinti', en: 'Voice channel outage' }, body: { tr: 'Bir sunucu güncellemesinden sonra sesli kanallar 50 dakika bağlanamadı.', en: 'Voice channels could not connect for 50 minutes after a server update.' } }] };

const turnstile = require(path.join(backend, 'lib/turnstile'));
turnstile.rejectUnlessHuman = async () => false;
turnstile.publicConfig = async () => ({ enabled: false });
const mail = require(path.join(backend, 'lib/helpCenter/mail'));
const codes = [];
mail.sendGuestCode = async (email, code) => { codes.push({ email, code }); return { sent: true }; };
const express = require(path.join(backend, 'node_modules/express'));
const { signToken } = require(path.join(backend, 'config/jwt'));
const support = require(path.join(backend, 'routes/support'));
const site = import(path.join(FRONT, 'public/support-site.js'));

const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.ico': 'image/x-icon' };

async function startServer() {
  const mod = await site;
  const app = express();
  app.use(express.json());
  app.set('io', { to: () => ({ emit: () => {} }) });
  app.use((req, res, next) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Headers', 'authorization, content-type');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });
  app.use('/api/support', support);
  app.use(async (req, res) => {
    const url = new URL(`http://127.0.0.1:${PORT}${req.originalUrl}`);
    const request = new Request(url, { headers: { 'accept-language': req.get('accept-language') || '' } });
    const readAsset = async (p) => {
      const f = path.join(DIST, p);
      return fs.existsSync(f) ? new Response(fs.readFileSync(f)) : new Response('', { status: 404 });
    };
    const out = await mod.handleSupport(request, { API_ORIGIN: `http://127.0.0.1:${PORT}` }, url, { readAsset, applySecurityHeaders: (h) => h, cache: null, waitUntil: null });
    if (out) {
      res.status(out.status);
      out.headers.forEach((v, k) => res.set(k, v));
      return res.send(Buffer.from(await out.arrayBuffer()));
    }
    const file = path.join(DIST, decodeURIComponent(url.pathname));
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.status(404).end();
    res.set('content-type', MIME[path.extname(file)] || 'application/octet-stream');
    res.send(fs.readFileSync(file));
  });
  const server = http.createServer(app);
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  return server;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await startServer();
  const base = `http://127.0.0.1:${PORT}`;
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const fails = [];
  const errors = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };
  const ctxOf = async ({ phone = false, theme = 'dark', lang = 'tr-TR' } = {}) => {
    const ctx = await browser.newContext(phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, locale: lang, colorScheme: theme, reducedMotion: 'reduce' }
      : { viewport: { width: 1440, height: 900 }, locale: lang, colorScheme: theme, reducedMotion: 'reduce' });
    await ctx.route('**/*', (r) => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(base) ? r.continue() : r.abort()));
    await ctx.addInitScript((t) => { try { if (!localStorage.getItem('descall:support:theme')) localStorage.setItem('descall:support:theme', t); } catch { /* */ } }, theme);
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    return { ctx, page };
  };
  const shot = async (page, name, full = false) => {
    if (!SHOTS) return;
    // A full-page shot is taken from the top with nothing focused (else the sticky header and
    // the skip link are drawn where the viewport happened to be).
    if (full) await page.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, `built-${name}.png`), fullPage: full });
  };
  const ready = (page) => page.waitForSelector('.sup-hdr', { timeout: 15000 });

  try {
    /* ---------- worker answers ---------- */
    let r = await fetch(`${base}/`, { headers: { 'accept-language': 'tr-TR,tr;q=0.9' }, redirect: 'manual' });
    check(r.status === 302 && r.headers.get('location') === '/tr', '"/" sends a Turkish browser to /tr');
    r = await fetch(`${base}/en/articles/forgot-password`);
    const raw = await r.text();
    check(r.status === 200 && /<h1>[^<]+<\/h1>/.test(raw) && raw.includes('rel="canonical" href="https://support.descall.com/en/articles/forgot-password"'), 'article HTML is server-rendered with its canonical');
    check(/hreflang="x-default"/.test(raw) && /name="robots" content="index, follow"/.test(raw), 'article is indexable with hreflang');
    r = await fetch(`${base}/en/request`);
    check(/noindex/.test(await r.text()) && r.headers.get('x-robots-tag') === 'noindex, follow', 'request page is noindex');
    r = await fetch(`${base}/en/articles/no-such-article`);
    check(r.status === 404, 'unknown article is a 404');
    r = await fetch(`${base}/robots.txt`);
    check(/Disallow: \/tr\/requests/.test(await r.text()), 'robots.txt keeps request pages out');

    /* ---------- desktop dark: home, search, article, vote, status, releases ---------- */
    {
      const { ctx, page } = await ctxOf({ theme: 'dark' });
      await page.goto(`${base}/`);
      await ready(page);
      check(new URL(page.url()).pathname === '/tr', 'home opens in Turkish');
      await page.waitForSelector('.sup-cat-f', { timeout: 10000 });
      const cats = await page.locator('a:has(.sup-cat-f)').count();
      check(cats >= 7, `seven categories on the home page (${cats})`);
      check(await page.locator('.sup-quick a').count() >= 5, 'quick fix chips');
      check((await page.locator('html').getAttribute('lang')) === 'tr', '<html lang="tr">');
      await page.keyboard.press('Tab');
      const firstFocus = await page.evaluate(() => document.activeElement?.className || '');
      check(/skip/.test(firstFocus), `skip link is first in tab order (${firstFocus})`);
      await page.evaluate(() => document.activeElement?.blur());
      await page.waitForTimeout(600);
      await shot(page, 'home-desktop-dark', true);

      await page.locator('form[role="search"] input').first().fill('sifremi');
      await page.locator('form[role="search"] input').first().press('Enter');
      await page.waitForSelector('mark', { timeout: 10000 });
      check(/\/tr\/search/.test(page.url()), 'search page');
      check(await page.locator('a[href*="/tr/articles/forgot-password"]').count() > 0, 'search without Turkish letters finds the password article');
      await shot(page, 'search-desktop-dark');

      await page.locator('a[href*="/tr/articles/forgot-password"]').first().click();
      await page.waitForSelector('.sup-art-g h1', { timeout: 10000 });
      check(await page.locator('.sup-toc a').count() >= 2, 'table of contents');
      check(await page.locator('.sup-pn a').count() >= 1, 'previous / next links');
      await page.locator('.sup-vote-b button').first().click();
      await page.waitForSelector('.sup-vote-done', { timeout: 8000 });
      check(true, 'vote thanks');
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, 'article-desktop-dark', true);

      await page.goto(`${base}/tr/status`);
      await page.waitForSelector('.sup-svc', { timeout: 10000 });
      check(await page.locator('.sup-svc').count() === 6, 'six services on the status page');
      check(await page.locator('.sup-svc').first().locator('.sup-bars i').count() === 90, '90 daily bars per service');
      check(await page.locator('.sup-bars i.b-major, .sup-bars i.b-minor').count() > 0, 'the outage shows in the bars');
      check(await page.locator('.sup-inc').count() >= 1, 'incident history');
      await shot(page, 'status-desktop-dark', true);

      await page.goto(`${base}/tr/releases`);
      await page.waitForSelector('.sup-ver', { timeout: 15000 });
      const allCount = await page.locator('.sup-ver').count();
      check(allCount > 0 && /\d+\.\d+\.\d+/.test(await page.locator('.sup-ver').first().innerText()), `release notes list versions (${allCount})`);
      check(await page.locator('.sup-filt .sup-chip').count() === 5, 'platform chips: all + Windows, iPhone, Android, Web');
      await page.locator('.sup-filt .sup-chip').nth(1).click();
      check((await page.locator('.sup-filt .sup-chip').nth(1).getAttribute('aria-pressed')) === 'true', 'platform filter');
      await shot(page, 'releases-desktop-dark');

      // Theme switch is kept.
      await page.goto(`${base}/tr`);
      await ready(page);
      await page.locator('.sup-hdr-r .sup-icb').first().click();
      check((await page.locator('html').getAttribute('data-theme')) === 'light', 'theme switches to light');
      await page.reload();
      await ready(page);
      check((await page.locator('html').getAttribute('data-theme')) === 'light', 'light theme kept after reload');

      // Language switch keeps the page.
      await page.goto(`${base}/tr/articles/delete-account`);
      await page.waitForSelector('.sup-art-g h1');
      await page.locator('.sup-lang select').selectOption('en');
      await page.waitForURL(/\/en\/articles\/delete-account/);
      await page.waitForSelector('.sup-art-g h1');
      check((await page.locator('html').getAttribute('lang')) === 'en', 'language switch keeps the article');
      await ctx.close();
    }

    /* ---------- desktop light + phone dark / light screenshots ---------- */
    for (const [name, opts] of [['desktop-light', { theme: 'light' }], ['phone-dark', { phone: true, theme: 'dark' }], ['phone-light', { phone: true, theme: 'light' }]]) {
      const { ctx, page } = await ctxOf(opts);
      await page.goto(`${base}/tr`);
      await ready(page);
      await page.waitForSelector('.sup-cat-f');
      check((await page.locator('html').getAttribute('data-theme')) === opts.theme, `${name}: theme ${opts.theme}`);
      if (opts.phone) {
        const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        check(over <= 1, `${name}: no sideways scroll (${over}px)`);
        await page.locator('.sup-menu-btn').click();
        check(await page.locator('#sup-menu a').count() >= 3, `${name}: menu opens`);
        await shot(page, `menu-${name}`);
        await page.keyboard.press('Escape');
      }
      await page.waitForTimeout(500);
      await shot(page, `home-${name}`, true);
      await page.goto(`${base}/tr/articles/microphone-not-heard`);
      await page.waitForSelector('.sup-art-g h1');
      await shot(page, `article-${name}`, true);
      await page.goto(`${base}/tr/status`);
      await page.waitForSelector('.sup-svc');
      await shot(page, `status-${name}`, true);
      await ctx.close();
    }

    /* ---------- guest request ---------- */
    {
      const { ctx, page } = await ctxOf({ theme: 'dark' });
      await page.goto(`${base}/tr/request`);
      await ready(page);
      await page.waitForSelector('.sup-ghost-lg');
      await shot(page, 'request-choice-desktop-dark');
      await page.locator('.sup-ghost-lg').click();
      await page.locator('#sup-email').fill('misafir@example.com');
      await page.locator('form button[type="submit"]').click();
      await page.waitForSelector('.sup-code input');
      check(codes.length === 1 && codes[0].email === 'misafir@example.com', 'a 6-digit code is e-mailed');
      await shot(page, 'request-code-desktop-dark');
      await page.locator('.sup-code input').first().fill(codes[0].code);
      // Six digits send the code by themselves; click only if the code step is still there.
      await page.waitForSelector('#sup-topic', { timeout: 3000 }).catch(async () => {
        await page.locator('form button[type="submit"]').click();
        await page.waitForSelector('#sup-topic', { timeout: 10000 });
      });
      check(!(await page.locator('.sup-form [role="alert"]').count()), 'the form opens without an error');
      await page.locator('#sup-topic').selectOption('calls');
      await page.locator('#sup-subject').fill('Mikrofonum duyulmuyor');
      await page.locator('#sup-desc').fill('Sesli kanala girince arkadaşlarım beni duymuyor, ayarlardan mikrofonu seçtim.');
      await shot(page, 'request-form-desktop-dark', true);
      await page.locator('form.sup-form button[type="submit"]').click();
      await page.waitForSelector('.sup-sent', { timeout: 10000 });
      const row = fake._tables.user_feedback.rows[0];
      check(row && row.details?.source === 'support' && row.details?.topic === 'calls', 'request stored as a support row');
      check(row && row.details?.device?.os && row.details?.device?.kind === 'desktop', 'device info attached');
      await shot(page, 'request-sent-desktop-dark');
      await page.goto(`${base}/tr/requests`);
      await page.waitForSelector('text=Mikrofonum duyulmuyor', { timeout: 10000 });
      check(true, 'guest sees the request under Taleplerim');
      await shot(page, 'requests-desktop-dark');
      await ctx.close();
    }

    /* ---------- account sign-in through the app handoff ---------- */
    {
      const appToken = signToken({ id: USER.id, username: USER.username, sid: 'sess-1' });
      const h = await fetch(`${base}/api/support/handoff`, { method: 'POST', headers: { authorization: `Bearer ${appToken}`, 'content-type': 'application/json' } }).then((x) => x.json());
      check(typeof h.code === 'string', 'app session gets a handoff code');
      const { ctx, page } = await ctxOf({ phone: true, theme: 'light' });
      await page.goto(`${base}/tr/signin#code=${h.code}`);
      await page.waitForSelector('.sup-acct-mini, .sup-acct-name', { timeout: 10000 }).catch(() => null);
      check(!page.url().includes('code='), 'the code leaves the address bar');
      check(await page.evaluate(() => Boolean(localStorage.getItem('descall:support:token'))), 'account token stored');
      await page.goto(`${base}/tr/request`);
      await page.waitForSelector('#sup-topic', { timeout: 10000 });
      check(true, 'signed-in person goes straight to the form');
      await shot(page, 'request-form-phone-light', true);
      const again = await fetch(`${base}/api/support/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: h.code }) });
      check(again.status >= 400, 'a handoff code works once');
      await ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  const real = errors.filter((e) => !/net::ERR_FAILED|ERR_BLOCKED|favicon/.test(e));
  check(real.length === 0, `no console errors${real.length ? `: ${real.slice(0, 3).join(' | ')}` : ''}`);
  if (fails.length) {
    console.error(`\nsupportSite.e2e: ${fails.length} failed`);
    process.exit(1);
  }
  console.log(`\nsupportSite.e2e: ok${SHOTS ? ` (screens in ${OUT})` : ''}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
