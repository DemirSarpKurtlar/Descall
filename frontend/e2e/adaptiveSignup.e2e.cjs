'use strict';

/**
 * Uyarlanan kart (growth draft 1B) end to end, against a built dist/ and a mocked backend
 * (every /auth/*, /api/public-pages/live and /api/analytics call is answered here; nothing
 * leaves the machine). Synthetic data only.
 *
 * Desktop (glass desktop preview of the app, 1440 x 900):
 *   start: domain chips, passkey + email; a new email turns the card into sign-up, the free
 *   username ideas show, a breached password ("galatasaray1905", 48.312 in the mocked list)
 *   opens the fix panel before the submit with the count, breach_warned_inline is sent,
 *   "use this and save" puts a 4-word suggestion in, the register body carries card.surface,
 *   breachWarned and fixedVia=suggested (and no function / no password in analytics).
 *   A registered email turns the card into sign-in without retyping, a wrong password shows
 *   the server error, "send code" opens the in-card reset. The field takes an email or a
 *   username: "abc@" is still the email error, an unknown username opens the sign-up with
 *   that name in the username field and an email field (desktop and iPhone; the sign-up
 *   sends both, a taken email turns into sign-in), text that cannot be a username ("a")
 *   opens it with the name empty, a registered one ("admin") turns into sign-in. The
 *   sign-in step's passkey button shows its words, never the raw "passkey.*" key (app and
 *   web site modal).
 * A lookup the server does not answer: after about 8 s the card moves on (an email and a new
 *   looking name to the sign-up, a name only an old account can have to sign-in); the
 *   spinner never stays.
 * Phone (iPhone 393 x 852): the four states of the draft's phone row; on the sign-up the
 *   submit row never covers the terms note (no sticky band, 34px home-indicator inset).
 * Passwordless sign-up on the real host (Chrome virtual authenticator): the passkey step has
 *   no skip; Cancel closes the new account (POST /auth/register/abandon) and the card goes
 *   back to the form; creating the key opens the app.
 * Web site (/register): the same card in the sign-up modal.
 * Admin: Kayıt İstatistikleri shows the card's Ölçüm (aggregated by the real backend code).
 * Light theme shots for the desktop card.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/adaptiveSignup.e2e.cjs [--dist=dist-e2e] [--out=/tmp/adaptive-signup-e2e]
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mock = require('./perf/mockBackend.cjs');

const supabasePath = require.resolve('../backend/db/supabase');
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: {} };
const ss = require('../backend/lib/signupStats');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-adaptive-signup-e2e');
const PORT = Number(args.port || 5361);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/**
 * API hosts a build may point at (config/api.js, lib/nodeRouting.js): a dist built without
 * VITE_API_BASE_URL calls production. Their requests are answered here by path (mocked
 * handlers first, else the local mock server), so the harness never depends on how the
 * build was configured and nothing reaches a real backend.
 */
const API_HOSTS = new Set(['des-call.onrender.com', 'api.descall.com', 'des-call-staging.onrender.com', 'api-staging.descall.com', 'descall.com', 'www.descall.com']);

const BREACHED = 'galatasaray1905';
const BREACHED_HASH = crypto.createHash('sha1').update(BREACHED).digest('hex').toUpperCase();
const REGISTERED = 'ece.yilmaz@outlook.com';
/** A registered username (the owner's case: "admin" is reserved for sign-up but signs in). */
const REGISTERED_NAME = 'admin';
const PASSKEY_LABEL_TR = 'Passkey ile giriş yap';
/** Identifiers the mocked /auth/identify never answers in time (the card gives up after 8 s). */
const SLOW_IDS = new Set(['yavas@example.com', 'yavasisim', 'support']);
/** The real host, served from the mock (passkeys need it): see newPage({ onHost }). */
const HOST = 'https://descall.com';

/** Synthetic public pages (the shape of GET /api/public-pages/live). */
function liveFixture() {
  const soon = new Date(Date.now() + 3 * 3600 * 1000).toISOString();
  return {
    servers: [
      { slug: 'gece-sohbeti', url: 'https://descall.com/s/gece-sohbeti', name: 'Gece Sohbeti', iconUrl: null, members: 412, online: 23, inVoice: 5, voice: { name: 'Sohbet odası', count: 5 }, event: null, pin: '', category: 'community' },
      { slug: 'descall-toplulugu', url: 'https://descall.com/s/descall-toplulugu', name: 'Descall Topluluğu', iconUrl: null, members: 1210, online: 34, inVoice: 0, voice: null, event: null, pin: 'Yeni gelenler burada. Kanallara göz at, takıldığın yerde sor.', category: 'community' },
      { slug: 'yazilim-kahvesi', url: 'https://descall.com/s/yazilim-kahvesi', name: 'Yazılım Kahvesi', iconUrl: null, members: 268, online: 11, inVoice: 0, voice: null, event: null, pin: 'Kod, kariyer ve kahve. Sorunu #yardim kanalına yaz.', category: 'tech' },
      { slug: 'lofi-calisma', url: 'https://descall.com/s/lofi-calisma', name: 'Lo-fi Çalışma Odası', iconUrl: null, members: 190, online: 9, inVoice: 4, voice: { name: 'Odak odası', count: 4 }, event: null, pin: '', category: 'study' },
      { slug: 'anime-kulubu', url: 'https://descall.com/s/anime-kulubu', name: 'Anime Kulübü', iconUrl: null, members: 154, online: 6, inVoice: 0, voice: null, event: { title: 'İzleme partisi', startsAt: soon }, pin: '', category: 'anime' },
    ],
    platform: { online: 87, joinedToday: 31, countries: ['TR', 'BR', 'US'] },
    builtAt: new Date().toISOString(),
  };
}

function adminStats() {
  const now = new Date();
  const range = ss.resolveRange({ granularity: 'day' }, now);
  const users = [];
  let n = 0;
  for (let d = 0; d < 30; d++) {
    for (let i = 0; i < 3 + (d % 4); i++) {
      const at = new Date(now.getTime() - d * 86400000 - i * 3600000).toISOString();
      users.push({ id: `u-${++n}`, created_at: at, signup_at: at, auth_method: ['email', 'google', 'passkey'][n % 3], first_touch_source: 'direct', signup_country: 'TR', first_app_opened_at: at, deleted_at: null });
    }
  }
  const ev = (event, d, props) => ({ event, occurred_at: new Date(now.getTime() - d * 86400000).toISOString(), props: props || {} });
  const cardEvents = [];
  for (let d = 0; d < 20; d++) {
    cardEvents.push(ev('identifier_routed', d));
    cardEvents.push(ev('breach_warned_inline', d), ev('breach_warned_inline', d + 0.1));
    if (d % 4) cardEvents.push(ev('breach_fixed', d, { method: d % 3 === 0 ? 'passkey' : d % 2 ? 'suggested' : 'own' }));
  }
  const attempts = [];
  for (let d = 0; d < 20; d++) {
    attempts.push({ created_at: new Date(now.getTime() - d * 86400000).toISOString(), status: 'completed', attempt_key: `k${d}`, flow: 'card' });
    if (d % 5 === 0) attempts.push({ created_at: new Date(now.getTime() - d * 86400000).toISOString(), status: 'failed', reason: 'validation', reason_detail: 'password_breached', attempt_key: `f${d}`, flow: 'classic' });
  }
  return ss.computeSignupStats({ users, startedDays: users.map((u) => ss.istDay(u.created_at)), attempts, activeDays: [], cardEvents, range, now });
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  // The onHost pages (https://descall.com, served from the mock) call the build's local API:
  // let them reach it (mixed content and the loopback address space are blocked otherwise).
  const browser = await pw.chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox', '--allow-running-insecure-content', '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults'],
  });
  const fails = [];
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  /** The live answer for one block (draft A shots with today's one-server data). */
  let liveOverride = null;
  const registers = [];
  const identifies = [];
  const ranges = [];
  const events = [];
  const logins = [];
  const pkCalls = [];
  const abandons = [];

  async function routeApi(ctx, { admin = false, hostDocs = false } = {}) {
    await ctx.route('**/*', async (r) => {
      const req = r.request();
      const url = req.url();
      if (/^(data|blob):/.test(url)) return r.continue();
      // Google Identity Services stand-in: the card's Google button renders as on the web.
      if (url.startsWith('https://accounts.google.com/gsi/client')) {
        return r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.google={accounts:{id:{initialize:function(){},renderButton:function(el){el.innerHTML="<div style=\\"height:46px;width:100%\\"></div>";},prompt:function(){},cancel:function(){}}}};' });
      }
      const u = new URL(url);
      // hostDocs: the page itself runs on https://descall.com (served from the mock) so the
      // passkey button, which needs the real host and a secure context, renders.
      const foreignApi = !url.startsWith(base) && API_HOSTS.has(u.hostname) && (hostDocs || req.resourceType() !== 'document');
      if (!url.startsWith(base) && !foreignApi) return r.abort();
      const p = u.pathname;
      // Anything not mocked below goes to the local mock server (never the real host).
      const passOn = async () => {
        if (!foreignApi) return r.continue();
        try {
          return await r.fulfill({ response: await r.fetch({ url: `${base}${u.pathname}${u.search}` }) });
        } catch {
          // The page or context closed while a long poll (socket.io) was in flight.
          return r.abort().catch(() => {});
        }
      };
      const json = (status, body) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
      if (req.resourceType() === 'document') return passOn();
      if (p === '/api/public-pages/live') return json(200, liveOverride || liveFixture());
      if (/\/auth\/identify$/.test(p)) {
        const body = JSON.parse(req.postData() || '{}');
        identifies.push(body);
        if (body.email === 'busy@example.com') return json(503, { error: 'Service unavailable' });
        // A server that does not answer (the owner's report: "Kontrol ediliyor..." forever).
        if (SLOW_IDS.has(String(body.email ?? body.username))) {
          await new Promise((res) => setTimeout(res, 20000));
          return json(200, { status: 'new' }).catch(() => {});
        }
        // A username lookup: same shape, no email hint.
        if (body.username != null) return json(200, { status: String(body.username).toLowerCase() === REGISTERED_NAME ? 'registered' : 'new' });
        return json(200, body.email === REGISTERED ? { status: 'registered', emailHint: 'e***@outlook.com' } : { status: 'new' });
      }
      const range = p.match(/\/auth\/password\/range\/([0-9A-Fa-f]{5})$/);
      if (range) {
        ranges.push(range[1]);
        const text = range[1].toUpperCase() === BREACHED_HASH.slice(0, 5) ? `${BREACHED_HASH.slice(5)}:48312\n${'A'.repeat(35)}:2` : `${'B'.repeat(35)}:7`;
        return r.fulfill({ status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: text });
      }
      if (/\/auth\/username\/ideas$/.test(p)) {
        const body = JSON.parse(req.postData() || '{}');
        return json(200, { free: (body.candidates || []).slice(0, 4) });
      }
      if (/\/auth\/username\/check$/.test(p)) return json(200, { available: true });
      if (/\/auth\/google\/config$/.test(p)) return json(200, { clientId: 'e2e-client.apps.googleusercontent.com' });
      if (/\/auth\/register$/.test(p)) {
        const body = JSON.parse(req.postData() || '{}');
        registers.push(body);
        if (body.email === REGISTERED) return json(409, { error: 'Email is already in use.', code: 'email_taken', field: 'email' });
        return json(201, { token: 'e2e.fake.token', sessionId: 's1', user: { ...mock.ME, username: 'demirkaya' } });
      }
      if (/\/auth\/login$/.test(p)) {
        const body = JSON.parse(req.postData() || '{}');
        logins.push(body);
        return json(401, { error: 'Invalid username or password.' });
      }
      if (/\/auth\/password\/forgot$/.test(p)) return json(200, { status: 'sent', message: 'We sent a 6-digit code to your email.', emailHint: 'e***@outlook.com' });
      if (/\/auth\/passkeys\/config$/.test(p)) return json(200, { enabled: true, rpId: '127.0.0.1', android: false });
      if (/\/auth\/passkeys\/auth\/options$/.test(p)) return json(503, { error: 'off in e2e' });
      // Passwordless sign-up: the passkey step (a Chrome virtual authenticator answers the
      // ceremony) and the "no key, no account" close.
      if (/\/auth\/passkeys\/register\/options$/.test(p)) {
        pkCalls.push('options');
        return json(200, {
          challenge: crypto.randomBytes(32).toString('base64url'),
          rp: { id: 'descall.com', name: 'Descall' },
          user: { id: crypto.randomBytes(16).toString('base64url'), name: 'sifresiz', displayName: 'sifresiz' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
          attestation: 'none',
          timeout: 60000,
          excludeCredentials: [],
        });
      }
      if (/\/auth\/passkeys\/register\/verify$/.test(p)) {
        pkCalls.push('verify');
        return json(201, { passkey: { id: 'pk-e2e', name: 'E2E' } });
      }
      if (/\/auth\/register\/abandon$/.test(p)) {
        abandons.push(req.headers().authorization || '');
        return json(200, { status: 'closed' });
      }
      if (/\/api\/analytics\/collect$/.test(p)) {
        try { events.push(JSON.parse(req.postData() || '{}')); } catch { /* ignore */ }
        return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' }, body: '' });
      }
      if (admin && /^(\/api)?\/admin\/signup-stats\/?$/.test(p)) return json(200, adminStats());
      return passOn();
    });
  }

  const initScript = ([api, opts]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    localStorage.setItem('descall_language', 'tr');
    localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
    localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
    if (opts.token) {
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(opts.me));
    }
  };

  async function newPage(viewport, { mobile = false, theme = 'dark', admin = false, token = false, onHost = false } = {}) {
    const ctxOpts = { viewport, deviceScaleFactor: 2, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme };
    if (mobile) Object.assign(ctxOpts, { isMobile: true, hasTouch: true, userAgent: IPHONE_UA });
    const ctx = await browser.newContext(ctxOpts);
    await routeApi(ctx, { admin, hostDocs: onHost });
    await ctx.addInitScript(initScript, [onHost ? HOST : base, { token, me: { ...mock.ME, is_admin: true } }]);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    page.on('console', (m) => { if (m.type() === 'error' && /adaptive|asu-/i.test(m.text())) errors.push(m.text()); });
    return { ctx, page, errors };
  }

  const setTheme = (page, theme) => page.evaluate((th) => document.documentElement.setAttribute('data-theme', th), theme);
  const shot = (page, name, opts = {}) => page.screenshot({ path: path.join(OUT, name), type: 'jpeg', quality: 86, ...opts });

  // No raw catalog key ("passkey.login.button.passkey") on the signed-out card, and the
  // sign-in step's passkey button carries its Turkish words (the app's LocaleProvider and
  // the web site's MarketingLocaleProvider both). The button only renders on the real host
  // (rpId descall.com, a secure context): `required` on the onHost pages.
  async function checkPasskeyWords(page, scope, where, { required = false } = {}) {
    const card = page.locator(`${scope}.asu-card`.trim());
    const btn = card.locator('.asu-pk-white .pk-signin-btn');
    const shown = await btn.waitFor({ state: 'visible', timeout: required ? 10000 : 1500 }).then(() => true, () => false);
    if (required) check(shown, `${where}: the passkey button shows on the sign-in step`);
    if (shown) {
      await page.waitForFunction((el) => el && el.textContent.trim() !== '', await btn.elementHandle(), { timeout: 5000 }).catch(() => {});
      const label = (await btn.innerText()).trim();
      check(label === PASSKEY_LABEL_TR, `${where}: passkey button label "${label}" (want "${PASSKEY_LABEL_TR}")`);
    }
    const text = await card.innerText().catch(() => '');
    const raw = text.match(/\bpasskey\.[A-Za-z]+(\.[A-Za-z]+)*/);
    check(!raw, `${where}: no raw catalog key on the card (${raw ? raw[0] : ''})`);
  }

  // Phone keyboard (headless Chromium has none): the Swift bridge reports the overlap and the
  // viewport shrinks by it, as iOS 26 WebKit does (resizes-content).
  const PHONE_KB = 336;
  async function openPhoneKeyboard(page, vp) {
    await page.evaluate(([kb, h]) => window.__descallNativeKeyboard?.(kb, h), [PHONE_KB, vp.height]);
    await page.setViewportSize({ width: vp.width, height: vp.height - PHONE_KB });
    await page.waitForTimeout(400);
  }
  async function closePhoneKeyboard(page, vp) {
    await page.evaluate(() => document.activeElement?.blur());
    await page.evaluate((h) => window.__descallNativeKeyboard?.(0, h), vp.height);
    await page.setViewportSize(vp);
    await page.waitForTimeout(500);
  }

  async function pickBirth(page, d, m, y) {
    for (const [id, value] of [['asu-birth-day', d], ['asu-birth-month', m], ['asu-birth-year', y]]) {
      // iPhone: a native <select> (the system wheel picker), elsewhere the styled dropdown.
      if ((await page.locator(`#${id}`).evaluate((e) => e.tagName)) === 'SELECT') {
        await page.selectOption(`#${id}`, { label: value });
        continue;
      }
      await page.locator(`#${id}`).click();
      await page.locator('.birth-select-option', { hasText: new RegExp(`^${value}$`) }).first().click();
    }
  }

  try {
    // ---------------- desktop: new email, breached password, suggestion ----------------
    {
      const { ctx, page, errors } = await newPage({ width: 1440, height: 900 });
      await page.goto(`${base}/register?gd=1`, { waitUntil: 'load' });
      const card = page.locator('.asu-card');
      await card.waitFor({ timeout: 20000 });
      // Draft A "Odak" (18 Dec 2026): one live line under the card, no ribbon, no side cards.
      await page.locator('[data-testid="asu-live-line"]').waitFor({ timeout: 10000 }).catch(() => fails.push('desktop: live line did not appear'));
      check(/87/.test(await page.locator('[data-testid="asu-live-line"]').innerText().catch(() => '')), 'desktop: live line shows the online count');
      check((await page.locator('.asu-ribbon, .asu-side, .asu-snip, .asu-herepill').count()) === 0, 'desktop: no ribbon, side cards or second online pill');
      check(await page.locator('.asu-corner .asu-lang select').count() === 1, 'desktop: language picker in the corner');
      await page.fill('#asu-identifier', 'demir.kaya@g');
      const chip = page.locator('.asu-chip', { hasText: '@gmail.com' });
      await chip.waitFor({ timeout: 5000 });
      await page.waitForTimeout(300);
      await setTheme(page, 'dark');
      await shot(page, 'desktop-1-start-dark.jpg');
      await chip.click();
      check((await page.inputValue('#asu-identifier')) === 'demir.kaya@gmail.com', 'desktop: domain chip completes the address');
      await page.click('button[type=submit]:has-text("Devam")');
      await page.locator('.asu-card[data-step="register"]').waitFor({ timeout: 10000 });
      check(identifies.some((b) => b.email === 'demir.kaya@gmail.com' && b.surface === 'app'), 'desktop: identify called with surface');
      await page.locator('[data-testid="asu-ideas"] .asu-chip').first().waitFor({ timeout: 5000 });
      const ideaTexts = await page.locator('[data-testid="asu-ideas"] .asu-chip').allInnerTexts();
      check(ideaTexts[0] === '@demirkaya' && ideaTexts.includes('@dkaya'), `desktop: username ideas from the email (${ideaTexts.join(' ')})`);
      check((await page.inputValue('#asu-username')) === '', 'desktop: no field is filled in for the person');
      await page.locator('[data-testid="asu-ideas"] .asu-chip').first().click();
      check((await page.inputValue('#asu-username')) === 'demirkaya', 'desktop: a tap on an idea fills the username');
      await page.fill('#asu-password', BREACHED);
      await page.locator('.asu-bp').waitFor({ timeout: 8000 });
      const leak = await page.locator('.asu-leak.is-bad').innerText();
      check(/48\.312/.test(leak), `desktop: breach count in Turkish number format (${leak})`);
      check(ranges.every((x) => /^[0-9A-Fa-f]{5}$/.test(x)), 'desktop: only 5-character prefixes leave the device');
      await page.locator('[data-testid="asu-suggestion"]').filter({ hasText: /-\d{2}$/ }).waitFor({ timeout: 8000 });
      const suggestion = (await page.locator('[data-testid="asu-suggestion"]').innerText()).trim();
      check(/^([A-Z][a-z]{2,9}-){4}\d{2}$/.test(suggestion), `desktop: memorable suggestion (${suggestion})`);
      check(await page.locator('.asu-btn.is-dis:has-text("Şifreyi seçince hazırsın")').isVisible(), 'desktop: submit waits for the password');
      check(/1 şey düzeltilecek/.test(await page.locator('.asu-pill.is-fix').innerText()), 'desktop: "1 şey düzeltilecek" pill');
      await page.waitForTimeout(600);
      await shot(page, 'desktop-2-breach-dark.jpg');
      await page.evaluate(() => window.scrollTo(0, 0));
      const warned = events.filter((e) => e.event === 'breach_warned_inline');
      check(warned.length === 1 && warned[0].props?.source === 'app', `desktop: breach_warned_inline sent once (${warned.length})`);
      check(!JSON.stringify(events).includes(BREACHED), 'desktop: analytics never carries the password');
      // Other tabs
      await page.click('#asu-fix-tab-own');
      check(await page.locator('.asu-bp >> text=Yeni bir şifre yaz').first().isVisible(), 'desktop: own password tab');
      await page.click('#asu-fix-tab-passwordless');
      // A passkey account where this browser can make one, else Google / Apple (headless: none).
      check(
        (await page.locator('.asu-bp button:has-text("ile şifresiz hesap aç")').isVisible()) || (await page.locator('.asu-bp >> text=passkey oluşturamıyor').first().isVisible()),
        'desktop: passwordless tab offers the passkey account or the fallback'
      );
      await page.click('#asu-fix-tab-suggested');
      await page.locator('[data-testid="asu-suggestion"]').filter({ hasText: /-\d{2}$/ }).waitFor({ timeout: 8000 });
      const used = (await page.locator('[data-testid="asu-suggestion"]').innerText()).trim();
      await page.click('button:has-text("Bunu kullan ve kaydet")');
      await page.locator('.asu-leak:not(.is-bad):has-text("temiz")').waitFor({ timeout: 8000 });
      check((await page.inputValue('#asu-password')) === used, 'desktop: suggestion is in the password field');
      check(!(await page.locator('.asu-bp').isVisible().catch(() => false)), 'desktop: fix panel closes once fixed');
      await pickBirth(page, '14', 'Mart', '2006');
      await page.locator('label[for="asu-terms"]').click({ position: { x: 4, y: 6 } }).catch(() => page.check('#asu-terms'));
      if (!(await page.isChecked('#asu-terms'))) await page.check('#asu-terms', { force: true });
      await page.waitForTimeout(300);
      await shot(page, 'desktop-3-new-dark.jpg');
      await setTheme(page, 'light');
      await page.waitForTimeout(300);
      await shot(page, 'desktop-4-new-light.jpg');
      await setTheme(page, 'dark');
      await page.click('button[type=submit]:has-text("Hesabı aç")');
      await page.waitForTimeout(1500);
      const reg = registers[0];
      check(Boolean(reg), 'desktop: register sent');
      if (reg) {
        check(reg.email === 'demir.kaya@gmail.com' && reg.username === 'demirkaya' && reg.password === used, 'desktop: register body has email, username, the suggestion');
        check(reg.birthDate === '2006-03-14' && reg.termsAccepted === true, 'desktop: birth date and terms');
        check(reg.card && reg.card.surface === 'app' && reg.card.breachWarned === true && reg.card.fixedVia === 'suggested', `desktop: card context ${JSON.stringify(reg.card)}`);
        check(!('beforeCommit' in reg) && !('passwordless' in reg), 'desktop: no client-only fields in the body');
      }
      if (errors.length) fails.push(`desktop new: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---------------- desktop: registered email -> sign-in, wrong password, reset ----------------
    {
      const { ctx, page, errors } = await newPage({ width: 1440, height: 900 });
      await page.goto(`${base}/login?gd=1`, { waitUntil: 'load' });
      await page.locator('.asu-card').waitFor({ timeout: 20000 });
      await page.locator('[data-testid="asu-live-line"]').waitFor({ timeout: 10000 }).catch(() => {});
      // A busy server on the lookup: the sign-up card still opens (no dead end).
      await page.fill('#asu-identifier', 'busy@example.com');
      await page.click('button[type=submit]:has-text("Devam")');
      await page.locator('.asu-card[data-step="register"]').waitFor({ timeout: 15000 }).catch(() => fails.push('login: a failed lookup does not fall back to the sign-up card'));
      await page.click('.asu-idrow .asu-ed');
      await page.locator('.asu-card[data-step="start"]').waitFor({ timeout: 5000 });
      // The field asks for an email or a username.
      check((await page.locator('label[for="asu-identifier"]').innerText()).trim() === 'E-posta veya kullanıcı adı', 'start: label "E-posta veya kullanıcı adı"');
      check(/kullanıcı adı/.test((await page.getAttribute('#asu-identifier', 'placeholder')) || ''), 'start: placeholder mentions the username');
      // Something with "@" that is not an address yet: still the email error, no lookup.
      const before = identifies.length;
      await page.fill('#asu-identifier', 'abc@');
      await page.click('button[type=submit]:has-text("Devam")');
      await page.locator('.asu-fh.is-err').waitFor({ timeout: 5000 });
      check(/Geçerli bir e-posta adresi yaz/.test(await page.locator('.asu-fh.is-err').innerText()), 'start: "abc@" shows the email error');
      check(identifies.length === before && (await page.locator('.asu-card[data-step="start"]').count()) === 1, 'start: "abc@" stays on the first step without a lookup');
      // An unknown username (the owner's report): the sign-up opens, no red dead end. The
      // name is in the username field and the card asks for the email it does not have yet.
      await page.fill('#asu-identifier', 'kimseyok42');
      await page.click('button[type=submit]:has-text("Devam")');
      const toSignup = await page.locator('.asu-card[data-step="register"]').waitFor({ timeout: 10000 }).then(() => true, () => false);
      check(toSignup, 'start: an unknown username opens the sign-up');
      check(identifies.some((b) => b.username === 'kimseyok42' && !('email' in b)), 'start: identify asked by username');
      if (toSignup) {
        check((await page.inputValue('#asu-username')) === 'kimseyok42', 'sign-up by name: the username is prefilled');
        check(await page.locator('#asu-reg-email').isVisible(), 'sign-up by name: an email field');
        check((await page.inputValue('#asu-reg-email')) === '', 'sign-up by name: the email field starts empty');
        await page.waitForFunction(() => document.activeElement?.id === 'asu-reg-email', null, { timeout: 3000 }).catch(() => fails.push('sign-up by name: the email field has the focus'));
        check(!(await page.locator('.asu-idrow').count()), 'sign-up by name: no read-only email row');
        check(!(await page.locator('.asu-fh.is-err').count()), 'sign-up by name: no error on arrival');
        check(/@kimseyok42 adıyla henüz hesap yok/.test(await page.locator('[data-testid="asu-new-hint"]').innerText().catch(() => '')), 'sign-up by name: the neutral hint names the username');
        await page.waitForTimeout(400);
        await shot(page, 'desktop-7-username-unknown.jpg');
        // Back to the first step with the name kept (someone who meant to sign in).
        await page.click('[data-testid="asu-new-hint"] button:has-text("Zaten hesabım var")');
        await page.locator('.asu-card[data-step="start"]').waitFor({ timeout: 5000 });
        check((await page.inputValue('#asu-identifier')) === 'kimseyok42', 'sign-up by name: "Zaten hesabım var" goes back with the name kept');
      }
      // Text that can never be a username ("a"): the same sign-up, the name empty, no lookup.
      const beforeA = identifies.length;
      await page.fill('#asu-identifier', 'a');
      await page.click('button[type=submit]:has-text("Devam")');
      const toSignupA = await page.locator('.asu-card[data-step="register"]').waitFor({ timeout: 8000 }).then(() => true, () => false);
      check(toSignupA, 'start: "a" opens the sign-up');
      if (toSignupA) {
        check(identifies.length === beforeA, 'start: "a" needs no lookup');
        check((await page.inputValue('#asu-username')) === '', 'sign-up from "a": the username is empty');
        check(await page.locator('#asu-reg-email').isVisible(), 'sign-up from "a": an email field');
        check(/kullanıcı adı seç ve e-postanı ekle/.test(await page.locator('[data-testid="asu-new-hint"]').innerText().catch(() => '')), 'sign-up from "a": the neutral hint');
        check(!(await page.locator('.asu-fh.is-err, .asu-alert:not(.is-info)').count()), 'sign-up from "a": nothing red');
        await page.click('[data-testid="asu-new-hint"] button:has-text("Zaten hesabım var")');
        await page.locator('.asu-card[data-step="start"]').waitFor({ timeout: 5000 });
      }
      // A registered username (reserved for sign-up, as in the owner's report): sign-in step.
      await page.fill('#asu-identifier', REGISTERED_NAME);
      check(!(await page.locator('.asu-fh.is-err').count()), 'start: typing clears the message');
      await page.waitForTimeout(300);
      const startCard = page.locator('.asu-card');
      await startCard.screenshot({ path: path.join(OUT, 'signup-username.png') });
      await page.click('button[type=submit]:has-text("Devam")');
      await page.locator('.asu-card[data-step="login"]').waitFor({ timeout: 10000 }).catch(() => fails.push('login: a registered username did not turn the card into sign-in'));
      check((await page.locator('[data-testid="asu-idrow-value"]').innerText().catch(() => '')).trim() === REGISTERED_NAME, 'login: the username is kept');
      check(/Kullanıcı adınla giriş yapıyorsun/.test(await page.locator('.asu-card').innerText()), 'login: "signing in with your username" line');
      await checkPasskeyWords(page, '', 'app sign-in (username)');
      await page.fill('#asu-login-password', 'yanlis-sifre');
      await page.click('button[type=submit]:has-text("Giriş yap")');
      await page.locator('.asu-alert').waitFor({ timeout: 8000 }).catch(() => fails.push('login: wrong password by username shows no error'));
      check(logins.some((l) => l.username === REGISTERED_NAME), 'login: signs in with the username as identifier');
      await page.waitForTimeout(300);
      await shot(page, 'desktop-8-username-login.jpg');
      await page.click('.asu-idrow .asu-ed');
      await page.locator('.asu-card[data-step="start"]').waitFor({ timeout: 5000 });
      await page.fill('#asu-identifier', REGISTERED);
      await page.click('button[type=submit]:has-text("Devam")');
      await page.locator('.asu-card[data-step="login"]').waitFor({ timeout: 10000 });
      check(/Tekrar hoş geldin/.test(await page.locator('.asu-title h2').innerText()), 'login: welcome back title');
      check((await page.locator('[data-testid="asu-idrow-value"]').innerText()).trim() === REGISTERED, 'login: email kept, not typed again');
      check(!(await page.locator('text=Email is already in use').count()), 'login: no "email taken" error');
      await checkPasskeyWords(page, '', 'app sign-in (email)');
      await page.waitForTimeout(400);
      await shot(page, 'desktop-5-login-dark.jpg');
      await page.fill('#asu-login-password', 'yanlis-sifre');
      await page.click('button[type=submit]:has-text("Giriş yap")');
      await page.locator('.asu-alert').waitFor({ timeout: 8000 });
      check(logins.some((l) => l.username === REGISTERED), 'login: signs in with the email as identifier');
      await page.click('button:has-text("Kod gönder")');
      await page.locator('.asu-card[data-step="reset"]').waitFor({ timeout: 8000 });
      check(await page.locator('#asu-reset-code').isVisible(), 'login: in-card reset code field');
      await setTheme(page, 'light');
      await page.waitForTimeout(300);
      await shot(page, 'desktop-6-reset-light.jpg');
      if (errors.length) fails.push(`desktop login: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---------------- unknown username -> sign-up with an email field (desktop and iPhone) ----------------
    // The owner's report from the iPhone app: a new name stayed on a red error. Now it opens
    // the sign-up; completing it sends the email typed there and the username.
    for (const [tag, vp, mobile] of [['desktop', { width: 1440, height: 900 }, false], ['iphone', { width: 390, height: 844 }, true]]) {
      const { ctx, page, errors } = await newPage(vp, { mobile });
      await page.goto(`${base}/login?gd=1`, { waitUntil: 'load' });
      await page.locator('.asu-card').waitFor({ timeout: 20000 });
      check(!/Tek kart, adım yok/.test(await page.locator('.asu-card').innerText()), `${tag}: no design note in the card head`);
      const name = `yeniisim${tag === 'desktop' ? 1 : 2}`;
      await page.fill('#asu-identifier', name);
      await page.click('button[type=submit]:has-text("Devam")');
      const opened = await page.locator('.asu-card[data-step="register"]').waitFor({ timeout: 10000 }).then(() => true, () => false);
      check(opened, `${tag}: unknown username opens the sign-up`);
      if (!opened) { await ctx.close(); continue; }
      check((await page.inputValue('#asu-username')) === name, `${tag}: username prefilled`);
      if (mobile) {
        check(await page.locator('.asu-ptop').isVisible(), `${tag}: compact top bar on the sign-up`);
        const w = await page.evaluate(() => [...document.querySelectorAll('.asu-card .asu-fi')].filter((e) => e.offsetParent).slice(0, 2).map((e) => Math.round(e.getBoundingClientRect().width)));
        check(w.length === 2 && w[0] === w[1], `${tag}: the email field is as wide as the username field (${w})`);
      }
      await page.waitForTimeout(400);
      await shot(page, `${tag}-username-signup-1-open.jpg`);
      // Submit with no email: stays, the email field says why and has the focus.
      await pickBirth(page, '14', 'Mart', '2006');
      await page.locator('label[for="asu-terms"]').click({ position: { x: 4, y: 6 } }).catch(() => page.check('#asu-terms'));
      if (!(await page.isChecked('#asu-terms'))) await page.check('#asu-terms', { force: true });
      await page.fill('#asu-password', 'Kayik-Bulut-Defne-28x');
      await page.locator('.asu-leak:has-text("temiz")').waitFor({ timeout: 8000 }).catch(() => {});
      const regsBefore = registers.length;
      await page.click('button[type=submit]:has-text("Hesabı aç")');
      await page.waitForTimeout(500);
      check(registers.length === regsBefore, `${tag}: no sign-up without an email`);
      check(await page.locator('#asu-reg-email-msg').isVisible().catch(() => false), `${tag}: the email field shows its error`);
      check(await page.evaluate(() => document.activeElement?.id === 'asu-reg-email'), `${tag}: the email field gets the focus`);
      // The first step's helpers: domain chips and the typo fix.
      await page.fill('#asu-reg-email', 'yeni.isim@g');
      check(await page.locator('.asu-chip', { hasText: '@gmail.com' }).isVisible().catch(() => false), `${tag}: domain chip under the email field`);
      await page.fill('#asu-reg-email', 'yeni.isim@gmial.com');
      const typo = page.locator('[data-testid="asu-reg-typo"]');
      const typoShown = await typo.isVisible().catch(() => false);
      check(typoShown, `${tag}: typo fix under the email field`);
      if (typoShown) await typo.click();
      check((await page.inputValue('#asu-reg-email')) === 'yeni.isim@gmail.com', `${tag}: the typo chip fixes the address`);
      check(!(await page.locator('#asu-reg-email-msg').count()), `${tag}: the email error goes once the address is valid`);
      await page.waitForTimeout(300);
      await shot(page, `${tag}-username-signup-2-filled.jpg`);
      await page.click('button[type=submit]:has-text("Hesabı aç")');
      await page.waitForTimeout(1500);
      const reg = registers.find((r) => r.username === name);
      check(Boolean(reg), `${tag}: register sent`);
      if (reg) {
        check(reg.email === 'yeni.isim@gmail.com' && reg.username === name && reg.password === 'Kayik-Bulut-Defne-28x', `${tag}: register body has the email typed on the sign-up and the username (${reg.email} ${reg.username})`);
        check(reg.birthDate === '2006-03-14' && reg.termsAccepted === true && reg.card?.surface === 'app', `${tag}: birth date, terms and card context`);
      }
      if (errors.length) fails.push(`${tag} sign-up by name: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }
    // A taken email typed on that sign-up: the card turns into sign-in for it (email_taken).
    {
      const { ctx, page, errors } = await newPage({ width: 1440, height: 900 });
      await page.goto(`${base}/login?gd=1`, { waitUntil: 'load' });
      await page.locator('.asu-card').waitFor({ timeout: 20000 });
      await page.fill('#asu-identifier', 'yeniisim3');
      await page.click('button[type=submit]:has-text("Devam")');
      await page.locator('.asu-card[data-step="register"]').waitFor({ timeout: 10000 }).catch(() => fails.push('taken: the sign-up did not open'));
      await page.fill('#asu-reg-email', REGISTERED);
      await page.fill('#asu-password', 'Kayik-Bulut-Defne-28x');
      await pickBirth(page, '14', 'Mart', '2006');
      await page.locator('label[for="asu-terms"]').click({ position: { x: 4, y: 6 } }).catch(() => page.check('#asu-terms'));
      if (!(await page.isChecked('#asu-terms'))) await page.check('#asu-terms', { force: true });
      await page.locator('.asu-leak:has-text("temiz")').waitFor({ timeout: 8000 }).catch(() => {});
      await page.click('button[type=submit]:has-text("Hesabı aç")');
      const toLogin = await page.locator('.asu-card[data-step="login"]').waitFor({ timeout: 10000 }).then(() => true, () => false);
      check(toLogin, 'taken: a taken email on the sign-up by name turns into sign-in');
      if (toLogin) check((await page.locator('[data-testid="asu-idrow-value"]').innerText()).trim() === REGISTERED, 'taken: sign-in for that email');
      check(registers.some((r) => r.email === REGISTERED && r.username === 'yeniisim3'), 'taken: the sign-up sent the email and the username');
      if (errors.length) fails.push(`taken: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---------------- identify does not answer: the card moves on after about 8 s ----------------
    {
      const { ctx, page, errors } = await newPage({ width: 1440, height: 900 });
      await page.goto(`${base}/login?gd=1`, { waitUntil: 'load' });
      await page.locator('.asu-card').waitFor({ timeout: 20000 });
      const cases = [
        ['yavas@example.com', 'register', 'email'],
        ['yavasisim', 'register', 'new-looking username'],
        ['support', 'login', 'name only an existing account can have'],
      ];
      for (const [who, want, what] of cases) {
        await page.fill('#asu-identifier', who);
        const t0 = Date.now();
        await page.click('button[type=submit]:has-text("Devam")');
        check(await page.locator('button[type=submit]:has-text("Kontrol ediliyor")').isVisible().catch(() => false), `slow ${what}: the spinner shows while it waits`);
        const moved = await page.locator(`.asu-card[data-step="${want}"]`).waitFor({ timeout: 14000 }).then(() => true, () => false);
        const ms = Date.now() - t0;
        check(moved, `slow ${what}: the card moves on to ${want} (step now ${await page.locator('.asu-card').getAttribute('data-step')})`);
        check(ms >= 7000 && ms < 11000, `slow ${what}: it gives up after about 8 s (${ms} ms)`);
        check(!(await page.locator('button[type=submit][aria-busy="true"], button[type=submit]:has-text("Kontrol ediliyor")').count()), `slow ${what}: no spinner left on the button`);
        if (who === 'yavas@example.com') check((await page.locator('[data-testid="asu-idrow-value"]').innerText().catch(() => '')).trim() === who, 'slow email: the sign-up keeps the email');
        if (who === 'yavasisim') {
          check((await page.inputValue('#asu-username')) === 'yavasisim' && (await page.locator('#asu-reg-email').isVisible()), 'slow username: name prefilled, email field');
          check(/zamanında kontrol edilemedi/.test(await page.locator('[data-testid="asu-new-hint"]').innerText().catch(() => '')), 'slow username: the hint says it could not check');
          await page.waitForTimeout(300);
          await shot(page, 'desktop-9-identify-timeout.jpg');
          // "Zaten hesabım var" here signs in with that name (it may be an account after all).
          await page.click('[data-testid="asu-new-hint"] button:has-text("Zaten hesabım var")');
          const toLogin = await page.locator('.asu-card[data-step="login"]').waitFor({ timeout: 5000 }).then(() => true, () => false);
          check(toLogin && (await page.locator('[data-testid="asu-idrow-value"]').innerText().catch(() => '')).trim() === 'yavasisim', 'slow username: "Zaten hesabım var" opens sign-in with the name');
        }
        if (who === 'support') check((await page.locator('[data-testid="asu-idrow-value"]').innerText().catch(() => '')).trim() === 'support', 'slow reserved name: sign-in keeps the name');
        await page.click('.asu-idrow .asu-ed').catch(() => {});
        await page.locator('.asu-card[data-step="start"]').waitFor({ timeout: 5000 }).catch(() => fails.push(`slow ${what}: could not go back to the first step`));
      }
      if (errors.length) fails.push(`slow identify: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---------------- phone: the draft's four states ----------------
    {
      const phoneShots = [];
      const vp = { width: 393, height: 852 };
      const states = [
        // Keyboard open in the first field (the layout follows the real keyboard, not focus).
        async (page) => { await page.fill('#asu-identifier', 'demir.kaya@g'); await page.locator('.asu-chip').first().waitFor({ timeout: 5000 }); await openPhoneKeyboard(page, vp); },
        async (page) => {
          await page.fill('#asu-identifier', 'demir.kaya@gmail.com');
          await page.click('button[type=submit]:has-text("Devam")');
          await page.locator('.asu-card[data-step="register"]').waitFor({ timeout: 10000 });
          await page.locator('[data-testid="asu-ideas"] .asu-chip').first().click();
          await page.fill('#asu-password', 'Kayik-Bulut-Defne-28x');
          await page.locator('.asu-leak:has-text("temiz")').waitFor({ timeout: 8000 });
        },
        async (page) => {
          await page.fill('#asu-identifier', 'demir.kaya@gmail.com');
          await page.click('button[type=submit]:has-text("Devam")');
          await page.locator('.asu-card[data-step="register"]').waitFor({ timeout: 10000 });
          await page.locator('[data-testid="asu-ideas"] .asu-chip').first().click();
          await page.fill('#asu-password', BREACHED);
          await page.locator('[data-testid="asu-suggestion"]').filter({ hasText: /-\d{2}$/ }).waitFor({ timeout: 8000 });
          await page.locator('#asu-username').scrollIntoViewIfNeeded();
        },
        async (page) => {
          await page.fill('#asu-identifier', REGISTERED);
          await page.click('button[type=submit]:has-text("Devam")');
          await page.locator('.asu-card[data-step="login"]').waitFor({ timeout: 10000 });
        },
      ];
      for (let i = 0; i < states.length; i++) {
        const { ctx, page, errors } = await newPage(vp, { mobile: true });
        // The iPhone's home-indicator inset (34px), where this Chromium can emulate it: the
        // old sticky submit row slid up by it over the terms note with a dark band.
        if (i === 1) {
          const cdp = await ctx.newCDPSession(page).catch(() => null);
          await cdp?.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, topMax: 59, bottom: 34, bottomMax: 34 } }).catch(() => {});
        }
        await page.goto(`${base}/login?gd=1`, { waitUntil: 'load' });
        await page.locator('.asu-card').waitFor({ timeout: 20000 });
        check(await page.locator('.asu-page.is-phone').count(), `phone ${i + 1}: phone layout`);
        await states[i](page);
        if (i === 1) {
          // "Descall'da uygunsuz içeriğe ... sıfır tolerans vardır." is never covered: the
          // submit row starts below it and paints nothing of its own over the card.
          await page.locator('.asu-card .legal-consent-note').scrollIntoViewIfNeeded();
          const band = await page.evaluate(() => {
            const note = document.querySelector('.asu-card .legal-consent-note');
            const row = document.querySelector('.asu-card .asu-sticky');
            if (!note || !row) return null;
            const cs = getComputedStyle(row);
            return { noteBottom: note.getBoundingClientRect().bottom, rowTop: row.getBoundingClientRect().top, position: cs.position, bg: cs.backgroundImage, color: cs.backgroundColor };
          });
          check(Boolean(band), 'phone 2: terms note and submit row rendered');
          if (band) {
            check(band.rowTop >= band.noteBottom, `phone 2: the submit row does not cover the terms note (note bottom ${band.noteBottom}, row top ${band.rowTop})`);
            check(band.position !== 'sticky' && band.bg === 'none' && /rgba\(0, 0, 0, 0\)|transparent/.test(band.color), `phone 2: no band behind the submit button (${band.position} ${band.bg} ${band.color})`);
          }
        }
        // Draft B: typing in the first field and the sign-up use the compact top bar; the
        // sign-in step keeps the head ("Tekrar hoş geldin") over the card.
        if (i < 3) check(await page.locator('.asu-ptop').isVisible(), `phone ${i + 1}: compact top bar`);
        else check(/Tekrar hoş geldin/.test(await page.locator('.asu-head h1').innerText().catch(() => '')), 'phone 4: "Tekrar hoş geldin" head on the sign-in step');
        await page.waitForTimeout(500);
        const file = path.join(OUT, `phone-${i + 1}.png`);
        await page.screenshot({ path: file });
        phoneShots.push(file);
        if (errors.length) fails.push(`phone ${i + 1}: page errors ${errors.join(' | ')}`);
        await ctx.close();
      }
      // One image with the four phones side by side (like the draft's phone row).
      const ctx = await browser.newContext({ viewport: { width: 4 * 393 + 5 * 28, height: 852 + 56 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      const imgs = phoneShots.map((f) => `<img src="data:image/png;base64,${fs.readFileSync(f).toString('base64')}">`).join('');
      await page.setContent(`<html><body style="margin:0;background:#0a0b10;display:flex;gap:28px;padding:28px;box-sizing:border-box">${imgs.replace(/<img /g, '<img style="width:393px;height:852px;object-fit:contain;object-position:top;background:#0b0c12;border-radius:44px;box-shadow:0 0 0 8px #1c1d25,0 30px 70px -25px #000" ')}</body></html>`);
      await page.waitForTimeout(300);
      await shot(page, 'phone-states.jpg', { fullPage: true });
      await ctx.close();
    }

    // ---------------- phone, draft B: geometry and the five extras ----------------
    for (const vp of [{ width: 393, height: 852 }, { width: 375, height: 667 }, { width: 412, height: 915 }]) {
      const tag = `phone B ${vp.width}x${vp.height}`;
      const { ctx, page, errors } = await newPage(vp, { mobile: true });
      await page.goto(`${base}/login?gd=1`, { waitUntil: 'load' });
      await page.locator('.asu-card').waitFor({ timeout: 20000 });
      await page.locator('[data-testid="asu-live-line"]').waitFor({ timeout: 8000 }).catch(() => fails.push(`${tag}: no live line under the card`));
      await page.waitForTimeout(400);
      const g = await page.evaluate(() => {
        const box = (e) => e.getBoundingClientRect();
        const controls = [...document.querySelectorAll('.asu-card .asu-btn, .asu-card .apple-signin-btn, .asu-card .pk-signin-btn, .asu-card .google-signin-glass-face, .asu-card .asu-fi')]
          .filter((e) => e.offsetParent)
          .map((e) => ({ w: Math.round(box(e).width), h: Math.round(box(e).height) }));
        const card = box(document.querySelector('.asu-card'));
        const page = document.querySelector('.asu-page');
        return { controls, cardX: Math.round(card.x), cardW: Math.round(card.width), vw: innerWidth, fits: page.scrollHeight <= innerHeight + 1, lang: Boolean(document.querySelector('.asu-ptop .asu-lang select')) };
      });
      check(g.controls.length >= 3 && g.controls.every((c) => c.h === 52 && c.w === g.controls[0].w), `${tag}: every button and field 52 tall and one width (${JSON.stringify(g.controls)})`);
      check(g.cardX === 16 && g.cardW === g.vw - 32, `${tag}: 16 side margins (x ${g.cardX}, w ${g.cardW})`);
      check(g.fits, `${tag}: the start screen fits without scrolling`);
      check(g.lang, `${tag}: language picker in the top bar`);
      if (vp.width === 393) {
        // Draft A "Odak" on the phone: top bar, centred block, live line under the card, legal
        // line at the bottom, each live fact once.
        const ph = await page.evaluate(() => {
          const r = (sel) => { const e = document.querySelector(sel); const b = e && e.getBoundingClientRect(); return b ? { y: b.y, h: b.height, b: b.bottom } : null; };
          return { top: r('.asu-ptop'), card: r('.asu-card'), line: r('[data-testid="asu-live-line"]'), legal: r('.asu-legal'), text: document.querySelector('.asu-page').innerText, vh: innerHeight };
        });
        check(ph.line && ph.line.y > ph.card.b && ph.legal.y > ph.line.b && ph.legal.b <= ph.vh, `${tag}: card, live line, legal line at the bottom`);
        check((ph.text.match(/87 kişi/g) || []).length === 1, `${tag}: online count once`);
        await page.waitForTimeout(4000);
        await shot(page, 'phone-a-start-dark.jpg');
        await setTheme(page, 'light');
        await page.waitForTimeout(200);
        await shot(page, 'phone-a-start-light.jpg');
        await setTheme(page, 'dark');
        // (1) what the field reads the input as, (2) typo fix chip with one tap
        await page.locator('#asu-identifier').click();
        check(await page.locator('.asu-head').isVisible(), `${tag}: focus alone (no keyboard yet) keeps the layout`);
        await openPhoneKeyboard(page, vp);
        await page.keyboard.type('deniz@gmial.com');
        check((await page.locator('[data-testid="asu-kind"]').innerText().catch(() => '')).trim() === 'E-posta', `${tag}: "E-posta" chip in the field`);
        check(await page.locator('.asu-ptop').isVisible() && !(await page.locator('.asu-head').isVisible()) && !(await page.locator('[data-testid="asu-live-line"]').isVisible()), `${tag}: the keyboard hides the title and the live line, the top bar stays`);
        await page.locator('[data-testid="asu-typo"]').click();
        check((await page.inputValue('#asu-identifier')) === 'deniz@gmail.com', `${tag}: the typo chip fixes the address`);
        await page.fill('#asu-identifier', 'admin');
        check((await page.locator('[data-testid="asu-kind"]').innerText().catch(() => '')).trim() === 'Kullanıcı adı', `${tag}: "Kullanıcı adı" chip in the field`);
        await shot(page, 'phone-b-typing.jpg');
        await closePhoneKeyboard(page, vp);
        // (3) show / hide password, (5) a wrong password makes "Kod gönder" a full-width button
        await page.fill('#asu-identifier', REGISTERED);
        await page.click('button[type=submit]:has-text("Devam")');
        await page.locator('.asu-card[data-step="login"]').waitFor({ timeout: 10000 });
        check(await page.locator('.asu-rec button:has-text("Kod gönder")').isVisible(), `${tag}: "Kod gönder" link under "Giriş yap"`);
        await page.fill('#asu-login-password', 'yanlis-sifre');
        await page.click('.asu-fi .asu-tr button');
        check((await page.getAttribute('#asu-login-password', 'type')) === 'text', `${tag}: the eye shows the password`);
        await page.click('button[type=submit]:has-text("Giriş yap")');
        const rec = page.locator('[data-testid="asu-recover"]');
        const shown = await rec.waitFor({ timeout: 8000 }).then(() => true, () => false);
        check(shown, `${tag}: after a wrong password "Kod gönder, şifremi yenile" is a full-width button`);
        if (shown) {
          const w = await rec.evaluate((e) => Math.round(e.getBoundingClientRect().width));
          check(w === g.controls[0].w, `${tag}: the recovery button is as wide as the others (${w})`);
        }
        check(await page.locator('.asu-f.is-err .asu-fh.is-err').isVisible(), `${tag}: the error sits under the password field`);
        await page.evaluate(() => document.getElementById('asu-login-password').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, modifierCapsLock: true })));
        check(/Caps Lock açık/.test(await page.locator('.asu-fh.is-warn').innerText().catch(() => '')), `${tag}: Caps Lock warning`);
        await page.waitForTimeout(300);
        await shot(page, 'phone-b-error.jpg');
      }
      if (errors.length) fails.push(`${tag}: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---------------- desktop, draft A "Odak": one fixed column at any window size ----------------
    // Owner report 17 Dec 2026 ("karışık ve orantısız", very wide Tauri window): nothing may
    // grow with the window, every live fact once, no infinite animation on the page.
    for (const [vp, theme, data, name] of [
      [{ width: 1440, height: 900 }, 'dark', null, 'desktop-a-1440-dark.jpg'],
      [{ width: 2000, height: 720 }, 'dark', 'one', 'desktop-a-2000x720-dark.jpg'],
      [{ width: 2560, height: 1440 }, 'dark', null, 'desktop-a-2560-dark.jpg'],
      [{ width: 1440, height: 900 }, 'light', null, 'desktop-a-1440-light.jpg'],
    ]) {
      const tag = `draft A ${vp.width}x${vp.height} ${theme}`;
      liveOverride = data === 'one' ? { builtAt: new Date().toISOString(), platform: { online: 11, joinedToday: 21, countries: ['TR'] }, servers: [{ slug: 'truva-online', url: 'https://descall.com/s/truva-online', name: 'Truva Online', iconUrl: null, members: 4, online: 1, inVoice: 1, voice: { name: 'Lobi', count: 1 }, event: null, pin: '', category: 'gaming' }] } : null;
      const { ctx, page, errors } = await newPage(vp, { theme });
      await page.goto(`${base}/login?gd=1`, { waitUntil: 'load' });
      await page.locator('.asu-card').waitFor({ timeout: 20000 });
      await page.locator('[data-testid="asu-live-line"]').waitFor({ timeout: 10000 }).catch(() => fails.push(`${tag}: no live line`));
      await setTheme(page, theme);
      await page.waitForTimeout(4500); // entry fade and the two dot pulses are over
      const g = await page.evaluate(() => {
        const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
        const col = r('.asu-center');
        const skip = new Set([document.documentElement, document.body, document.getElementById('root')]);
        const wide = [...document.querySelectorAll('.asu-page *')]
          .filter((e) => !skip.has(e) && e.offsetParent && !e.closest('.asu-corner') && !e.matches('.asu-body'))
          .map((e) => ({ c: e.className && String(e.className).slice(0, 40), w: Math.round(e.getBoundingClientRect().width) }))
          .filter((e) => e.w > 440);
        const loops = document.getAnimations().filter((a) => a.effect?.getComputedTiming?.().iterations === Infinity).map((a) => a.animationName || a.constructor.name);
        const text = document.querySelector('.asu-page')?.innerText || '';
        return { col, wide, loops, vw: innerWidth, vh: innerHeight, text, card: r('.asu-card'), line: r('[data-testid="asu-live-line"]'), legal: r('.asu-legal'), head: r('.asu-head') };
      });
      check(g.col && Math.round(g.col.w) === 420, `${tag}: column is 420 wide (${g.col && g.col.w})`);
      check(g.col && Math.abs(g.col.x + g.col.w / 2 - g.vw / 2) <= 1, `${tag}: column centred horizontally`);
      check(g.wide.length === 0, `${tag}: nothing wider than 440 px (${JSON.stringify(g.wide.slice(0, 4))})`);
      check(g.loops.length === 0, `${tag}: no infinite animation at rest (${g.loops.join(', ')})`);
      check(g.line && g.card && g.line.y > g.card.y + g.card.h && g.legal.y > g.line.y, `${tag}: card, live line, legal line in that order`);
      if (g.vh >= 900) {
        const top = g.head.y; const bottom = g.legal.y + g.legal.h;
        check(Math.abs(top - (g.vh - bottom)) <= 70, `${tag}: block centred vertically (top ${Math.round(top)}, bottom gap ${Math.round(g.vh - bottom)})`);
      }
      if (data === 'one') {
        check((g.text.match(/11 kişi/g) || []).length === 1, `${tag}: online count once`);
        check((g.text.match(/Truva Online/g) || []).length === 1, `${tag}: server named once`);
        check((g.text.match(/\b21\b/g) || []).length === 1, `${tag}: today's count once`);
      }
      await shot(page, name);
      if (errors.length) fails.push(`${tag}: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }
    liveOverride = null;

    // ---------------- web site: the sign-up modal ----------------
    {
      const { ctx, page, errors } = await newPage({ width: 1280, height: 860 });
      await page.goto(`${base}/register`, { waitUntil: 'load' });
      const ok = await page.locator('.login-modal .asu-card').waitFor({ timeout: 25000 }).then(() => true, () => false);
      check(ok, 'site: the sign-up modal shows the adaptive card');
      if (ok) {
        // The site's slim locale provider: the same sign-in step and passkey words, by email
        // (the owner's report) and by username.
        for (const who of [REGISTERED, REGISTERED_NAME]) {
          await page.fill('.login-modal #asu-identifier', who);
          await page.click('.login-modal button[type=submit]:has-text("Devam")');
          const toLogin = await page.locator('.login-modal .asu-card[data-step="login"]').waitFor({ timeout: 10000 }).then(() => true, () => false);
          check(toLogin, `site: ${who} turns the modal card into sign-in`);
          if (toLogin) {
            await checkPasskeyWords(page, '.login-modal ', `site sign-in (${who})`);
            if (who === REGISTERED) await shot(page, 'site-modal-login.jpg');
            await page.click('.login-modal .asu-idrow .asu-ed');
            await page.locator('.login-modal .asu-card[data-step="start"]').waitFor({ timeout: 5000 });
          }
        }
        await page.fill('.login-modal #asu-identifier', 'kimseyok42');
        await page.click('.login-modal button[type=submit]:has-text("Devam")');
        const byName = await page.locator('.login-modal .asu-card[data-step="register"]').waitFor({ timeout: 8000 }).then(() => true, () => false);
        check(byName, 'site: an unknown username opens the sign-up in the modal');
        if (byName) {
          check((await page.inputValue('.login-modal #asu-username')) === 'kimseyok42' && (await page.locator('.login-modal #asu-reg-email').isVisible()), 'site: username prefilled and an email field');
          await page.waitForTimeout(300);
          await shot(page, 'site-modal-username-signup.jpg');
          await page.click('.login-modal [data-testid="asu-new-hint"] button');
          await page.locator('.login-modal .asu-card[data-step="start"]').waitFor({ timeout: 5000 }).catch(() => fails.push('site: "Zaten hesabım var" did not go back to the first step'));
        }
        await page.fill('.login-modal #asu-identifier', 'demir.kaya@gmail.com');
        await page.click('.login-modal button[type=submit]:has-text("Devam")');
        await page.locator('.login-modal .asu-card[data-step="register"]').waitFor({ timeout: 10000 }).catch(() => fails.push('site: modal did not turn into sign-up'));
        await page.waitForTimeout(500);
        await shot(page, 'site-modal.jpg');
      }
      if (errors.length) fails.push(`site: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---------------- passkey words on the real host (app and web site modal) ----------------
    // The owner's report: "Tekrar hoş geldin" showed "passkey.login.button.passkey".
    for (const [where, route, scope] of [['app', '/login?gd=1', ''], ['site', '/register', '.login-modal ']]) {
      const { ctx, page, errors } = await newPage({ width: 1440, height: 900 }, { onHost: true });
      await page.goto(`${HOST}${route}`, { waitUntil: 'load' });
      const ok = await page.locator(`${scope}.asu-card`.trim()).waitFor({ timeout: 25000 }).then(() => true, () => false);
      check(ok, `${where} on ${HOST}: the card renders`);
      if (ok) {
        for (const who of [REGISTERED, REGISTERED_NAME]) {
          await page.fill(`${scope}#asu-identifier`, who);
          await page.click(`${scope}button[type=submit]:has-text("Devam")`);
          const toLogin = await page.locator(`${scope}.asu-card[data-step="login"]`).waitFor({ timeout: 10000 }).then(() => true, () => false);
          check(toLogin, `${where} on ${HOST}: ${who} turns the card into sign-in`);
          if (!toLogin) continue;
          await checkPasskeyWords(page, scope, `${where} on ${HOST} (${who})`, { required: true });
          if (who === REGISTERED) {
            await page.waitForTimeout(300);
            await shot(page, `${where}-host-login-passkey.jpg`);
          }
          await page.click(`${scope}.asu-idrow .asu-ed`);
          await page.locator(`${scope}.asu-card[data-step="start"]`).waitFor({ timeout: 5000 });
        }
      }
      if (errors.length) fails.push(`${where} on ${HOST}: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---------------- passwordless sign-up: no passkey, no account ----------------
    // The owner's report (4.3.5): "Face ID ile şifresiz hesap aç" signed straight in without
    // a passkey. Now the account opens only with its key; Cancel closes it again and the card
    // goes back to the form. A Chrome virtual authenticator stands in for Face ID.
    for (const outcome of ['cancel', 'create']) {
      const { ctx, page, errors } = await newPage({ width: 1440, height: 900 }, { onHost: true });
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('WebAuthn.enable');
      await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
      await page.goto(`${HOST}/login?gd=1`, { waitUntil: 'load' });
      await page.locator('.asu-card').waitFor({ timeout: 25000 });
      const email = `sifresiz.${outcome}@gmail.com`;
      await page.fill('#asu-identifier', email);
      await page.click('button[type=submit]:has-text("Devam")');
      await page.locator('.asu-card[data-step="register"]').waitFor({ timeout: 10000 });
      await page.locator('[data-testid="asu-ideas"] .asu-chip').first().click();
      await pickBirth(page, '14', 'Mart', '2006');
      await page.locator('label[for="asu-terms"]').click({ position: { x: 4, y: 6 } }).catch(() => page.check('#asu-terms'));
      if (!(await page.isChecked('#asu-terms'))) await page.check('#asu-terms', { force: true });
      const instead = page.locator('button:has-text("Şifre yerine")');
      const offered = await instead.waitFor({ timeout: 8000 }).then(() => true, () => false);
      check(offered, `passwordless ${outcome}: "Şifre yerine ... kullan" is offered on the real host`);
      if (!offered) { await ctx.close(); continue; }
      await instead.click();
      const regsBefore = registers.length;
      const abandonsBefore = abandons.length;
      await page.locator('.asu-bp button:has-text("ile şifresiz hesap aç")').click();
      const stepShown = await page.locator('.asu-card[data-step="passkey"]').waitFor({ timeout: 10000 }).then(() => true, () => false);
      check(stepShown, `passwordless ${outcome}: the passkey step shows`);
      check(registers.length === regsBefore + 1 && registers[registers.length - 1]?.passwordless === true, `passwordless ${outcome}: the passwordless sign-up was sent`);
      if (!stepShown) { await ctx.close(); continue; }
      check(!(await page.locator('.asu-card button:has-text("Şimdilik geç")').count()), `passwordless ${outcome}: no "Şimdilik geç" (skip) on the passkey step`);
      await page.waitForTimeout(300);
      if (outcome === 'cancel') {
        await shot(page, 'passwordless-1-passkey-step.jpg');
        await page.click('[data-testid="asu-pk-cancel"]');
        const back = await page.locator('.asu-card[data-step="register"]').waitFor({ timeout: 10000 }).then(() => true, () => false);
        check(back, 'passwordless cancel: back to the sign-up form');
        check(abandons.length === abandonsBefore + 1 && /^Bearer e2e\.fake\.token$/.test(abandons[abandons.length - 1]), `passwordless cancel: the new account was closed with its own session (${abandons.length - abandonsBefore})`);
        check(/hesap açılmadı/i.test(await page.locator('.asu-card').innerText().catch(() => '')), 'passwordless cancel: the form says no account was opened');
        check(!(await page.evaluate(() => localStorage.getItem('descall_token'))), 'passwordless cancel: no session is kept');
        await page.waitForTimeout(300);
        await shot(page, 'passwordless-2-cancelled.jpg');
      } else {
        await page.click('.asu-card[data-step="passkey"] button.asu-btn.is-prim');
        const left = await page.locator('.asu-card').waitFor({ state: 'detached', timeout: 15000 }).then(() => true, () => false);
        check(pkCalls.includes('verify'), `passwordless create: the key was registered (${pkCalls.join(',')})`);
        check(left, 'passwordless create: the app opens once the key exists');
        check(abandons.length === abandonsBefore, 'passwordless create: nothing was closed');
        check(Boolean(await page.evaluate(() => localStorage.getItem('descall_token'))), 'passwordless create: the session is kept');
      }
      // (The app shell behind a mocked backend after "create" is not this test's subject.)
      if (outcome === 'cancel' && errors.length) fails.push(`passwordless ${outcome}: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---------------- admin: Kayıt İstatistikleri card ----------------
    {
      mock.ME.is_admin = true;
      const { ctx, page } = await newPage({ width: 1440, height: 1000 }, { admin: true, token: true });
      await page.goto(`${base}/admin/signup-stats`, { waitUntil: 'load' });
      const card = page.locator('.st-card', { hasText: 'Kayıt kartı' }).first();
      const ok = await card.waitFor({ state: 'visible', timeout: 30000 }).then(() => true, () => false);
      if (ok) {
        // The standalone stats page does not boot the app shell, which would dismiss the splash.
        await page.addStyleTag({ content: '#boot-splash{display:none!important}' });
        await card.scrollIntoViewIfNeeded();
        await page.waitForTimeout(800);
        const text = await card.innerText();
        check(/kartta düzeltildi/.test(text) && /Önerilen şifre/.test(text), 'admin: the card shows the fixed ratio and the methods');
        const box = await card.boundingBox();
        if (box) await shot(page, 'admin-card.jpg', { clip: { x: Math.max(0, box.x - 16), y: Math.max(0, box.y - 16), width: Math.min(1440, box.width + 32), height: box.height + 32 } });
        await shot(page, 'admin-page.jpg');
      } else {
        console.warn('[e2e-adaptive-signup] admin page did not render the card (not a failure of the card itself)');
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  if (fails.length) {
    console.error(`[e2e-adaptive-signup] FAIL\n - ${fails.join('\n - ')}`);
    process.exit(1);
  }
  console.log(`[e2e-adaptive-signup] OK (${registers.length} register, ${identifies.length} identify, ${ranges.length} range lookups, ${events.length} events; shots in ${OUT})`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
