'use strict';

/**
 * Email sign-up on phones, walked to the end (Dec 2026 sign-up drop: mobile web email
 * sign-ups fell from 22 to 2-4 a week after the adaptive card; Google was unchanged).
 * Built dist/ + a mocked backend (every /auth/* call is answered here; nothing leaves the
 * machine). Synthetic data only.
 *
 * Cases:
 *   1. iPhone Safari, descall.com /register sheet (390 x 844): the keyboard covers 336 px
 *      and, as in iOS WebKit, only the visual viewport shrinks (a fake visualViewport;
 *      headless Chromium has no keyboard). The sheet must follow the visible part, the
 *      focused field stays visible, a submit without a date of birth scrolls the date into
 *      view and says why, the terms box the same, and the blocked reasons are reported
 *      (POST /auth/register/blocked: closed codes, no email). Then the sign-up finishes.
 *   2. iPhone SE (375 x 667): the register sheet is taller than the screen; its top (the
 *      email row) must be reachable by scrolling (the old flex-end sheet cut it off).
 *   3. Android Chrome (412 x 915): the whole email sign-up finishes.
 *   4. iPhone web app card (/register?gd=1 is the desktop preview; /login on a phone
 *      viewport is the app's own card): the whole email sign-up finishes.
 *   5. Passwordless on descall.com's sheet, passkey cancelled: no account is kept
 *      (POST /auth/register/abandon), the password field and "Open my account" come back,
 *      and the same sheet finishes with a password.
 *   6. In-app browser (Instagram webview UA): no passwordless offer, password sign-up works.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/mobileEmailSignup.e2e.cjs [--dist=dist-e2e] [--port=5361] [--out=/tmp/descall-mobile-signup-e2e]
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-mobile-signup-e2e');
const PORT = Number(args.port || 5361);
/** The API origin the build was made with (VITE_API_BASE_URL): its calls are answered here. */
const BUILD_API = String(args.api || 'http://127.0.0.1:5361').replace(/\/$/, '');
const HOST = 'https://descall.com';
const API_HOSTS = new Set(['des-call.onrender.com', 'api.descall.com', 'descall.com', 'www.descall.com']);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const INSTAGRAM_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0.0 (iPhone15,2; iOS 18_0; tr_TR; tr; scale=3.00; 1179x2556; 0)';
const KB = 336;
const PASSWORD = ['Vapur', 'Simit', 'Kanat', 'Lodos', '47'].join('-');

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox', '--allow-running-insecure-content', '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults'],
  });
  const fails = [];
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  const registers = [];
  const blocked = [];
  const abandons = [];
  const events = [];

  async function routeApi(ctx, { hostDocs = false } = {}) {
    await ctx.route('**/*', async (r) => {
      const req = r.request();
      const url = req.url();
      if (/^(data|blob):/.test(url)) return r.continue();
      if (url.startsWith('https://accounts.google.com/gsi/client')) {
        return r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.google={accounts:{id:{initialize:function(){},renderButton:function(el){el.innerHTML="<div style=\\"height:46px;width:100%\\"></div>";},prompt:function(){},cancel:function(){}}}};' });
      }
      const u = new URL(url);
      const buildApi = url.startsWith(BUILD_API) && BUILD_API !== base;
      const foreignApi = buildApi || (!url.startsWith(base) && API_HOSTS.has(u.hostname) && (hostDocs || req.resourceType() !== 'document'));
      if (!url.startsWith(base) && !foreignApi) return r.abort();
      const p = u.pathname;
      const passOn = async () => {
        if (!foreignApi) return r.continue();
        try {
          const res = await r.fetch({ url: `${base}${u.pathname}${u.search}` });
          return await r.fulfill({ response: res, headers: { ...res.headers(), 'access-control-allow-origin': req.headers().origin || '*', 'access-control-allow-credentials': 'true' } });
        } catch {
          return r.abort().catch(() => {});
        }
      };
      const cors = { 'access-control-allow-origin': req.headers().origin || '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS' };
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors, body: '' });
      const json = (status, body) => r.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
      if (req.resourceType() === 'document') return passOn();
      if (p === '/api/public-pages/live') return json(200, { servers: [], platform: { online: 12, joinedToday: 3, countries: ['TR'] }, builtAt: new Date().toISOString() });
      if (/\/auth\/identify$/.test(p)) return json(200, { status: 'new' });
      if (/\/auth\/password\/range\/[0-9A-Fa-f]{5}$/.test(p)) return r.fulfill({ status: 200, contentType: 'text/plain', headers: cors, body: `${'B'.repeat(35)}:7` });
      if (/\/auth\/username\/ideas$/.test(p)) {
        const body = JSON.parse(req.postData() || '{}');
        return json(200, { free: (body.candidates || []).slice(0, 4) });
      }
      if (/\/auth\/username\/check$/.test(p)) return json(200, { available: true });
      if (/\/auth\/google\/config$/.test(p)) return json(200, { clientId: '' });
      if (/\/auth\/register\/blocked$/.test(p)) {
        blocked.push(JSON.parse(req.postData() || '{}'));
        return r.fulfill({ status: 204, headers: cors, body: '' });
      }
      if (/\/auth\/register\/abandon$/.test(p)) {
        abandons.push(req.headers().authorization || '');
        return json(200, { status: 'closed' });
      }
      if (/\/auth\/register$/.test(p)) {
        const body = JSON.parse(req.postData() || '{}');
        registers.push(body);
        return json(201, { token: 'e2e.fake.token', sessionId: 's1', user: { ...mock.ME, username: body.username || 'yeni' } });
      }
      if (/\/auth\/passkeys\/config$/.test(p)) return json(200, { enabled: true, rpId: 'descall.com', android: false });
      if (/\/auth\/passkeys\/auth\/options$/.test(p)) return json(503, { error: 'off in e2e' });
      if (/\/auth\/passkeys\/register\/options$/.test(p)) {
        return json(200, {
          challenge: crypto.randomBytes(32).toString('base64url'),
          rp: { id: 'descall.com', name: 'Descall' },
          user: { id: crypto.randomBytes(16).toString('base64url'), name: 'sifresiz', displayName: 'sifresiz' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
          attestation: 'none',
          timeout: 60000,
          excludeCredentials: [],
        });
      }
      if (/\/api\/analytics\/collect$/.test(p)) {
        try { events.push(JSON.parse(req.postData() || '{}')); } catch { /* ignore */ }
        return r.fulfill({ status: 204, headers: cors, body: '' });
      }
      return passOn();
    });
  }

  // iOS WebKit: the keyboard shrinks only the visual viewport (the layout viewport and a
  // fixed overlay keep their height). window.__kb(px) opens / closes a fake keyboard.
  const fakeKeyboard = () => {
    const et = new EventTarget();
    const vv = {
      get width() { return window.innerWidth; },
      height: window.innerHeight,
      offsetTop: 0,
      offsetLeft: 0,
      pageTop: 0,
      pageLeft: 0,
      scale: 1,
      addEventListener: (...a) => et.addEventListener(...a),
      removeEventListener: (...a) => et.removeEventListener(...a),
      dispatchEvent: (e) => et.dispatchEvent(e),
    };
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => vv });
    window.__kb = (px) => {
      vv.height = window.innerHeight - px;
      et.dispatchEvent(new Event('resize'));
    };
  };

  const initScript = ([api]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    localStorage.setItem('descall_language', 'tr');
    localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
    localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
  };

  async function newPage(viewport, { ua = IPHONE_UA, iosKeyboard = false, onHost = false } = {}) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark', isMobile: true, hasTouch: true, userAgent: ua });
    await routeApi(ctx, { hostDocs: onHost });
    await ctx.addInitScript(initScript, [onHost ? HOST : base]);
    if (iosKeyboard) await ctx.addInitScript(fakeKeyboard);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    return { ctx, page, errors };
  }

  const shot = (page, name) => page.screenshot({ path: path.join(OUT, name), type: 'jpeg', quality: 84 });

  async function pickBirth(page, d, m, y) {
    for (const [id, value] of [['asu-birth-day', d], ['asu-birth-month', m], ['asu-birth-year', y]]) {
      if ((await page.locator(`#${id}`).evaluate((e) => e.tagName)) === 'SELECT') {
        await page.selectOption(`#${id}`, { label: value });
        continue;
      }
      await page.locator(`#${id}`).click();
      await page.locator('.birth-select-option', { hasText: new RegExp(`^${value}$`) }).first().click();
    }
  }

  async function tickTerms(page) {
    await page.locator('label[for="asu-terms"]').click({ position: { x: 4, y: 6 } }).catch(() => {});
    if (!(await page.isChecked('#asu-terms'))) await page.check('#asu-terms', { force: true });
  }

  /** Rect of a selector relative to the visible area (layout px), or null. */
  const rectOf = (page, sel) => page.locator(sel).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    const vv = window.visualViewport;
    return { top: r.top, bottom: r.bottom, visTop: vv ? vv.offsetTop : 0, visBottom: vv ? vv.offsetTop + vv.height : window.innerHeight };
  }).catch(() => null);
  const inView = (r) => Boolean(r) && r.top >= r.visTop - 1 && r.bottom <= r.visBottom + 1;

  async function startEmail(page, email) {
    await page.locator('.asu-card').waitFor({ timeout: 25000 });
    await page.fill('#asu-identifier', email);
    await page.locator('.asu-card button[type=submit]').first().click();
    await page.locator('.asu-card[data-step="register"]').waitFor({ timeout: 10000 });
  }

  async function finishRegister(page, where, { email, username, scope = '' }) {
    const before = registers.length;
    await page.fill('#asu-username', username);
    if (await page.locator('#asu-password').count()) await page.fill('#asu-password', PASSWORD);
    await pickBirth(page, '14', 'Mart', '2006');
    await tickTerms(page);
    await page.locator(`${scope} .asu-sticky button[type=submit]`.trim()).click();
    const sent = await waitFor(() => registers.length > before, 8000);
    check(sent, `${where}: the sign-up reached POST /auth/register`);
    const body = registers[registers.length - 1] || {};
    check(body.email === email && body.username === username && body.termsAccepted === true && body.birthDate === '2006-03-14', `${where}: complete register body (${JSON.stringify({ email: body.email, username: body.username, terms: body.termsAccepted, birth: body.birthDate })})`);
    check(!body.passwordless && body.password === PASSWORD, `${where}: password sign-up`);
    const left = await page.waitForFunction(() => /\/(friends|direct|app|start)/.test(location.pathname) || !document.querySelector('.asu-card'), null, { timeout: 15000 }).then(() => true, () => false);
    check(left, `${where}: the app opens after the sign-up`);
  }

  async function waitFor(fn, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (fn()) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return fn();
  }

  try {
    // ---------------- 1. iPhone Safari sheet with the keyboard up ----------------
    {
      const vp = { width: 390, height: 844 };
      const { ctx, page, errors } = await newPage(vp, { iosKeyboard: true });
      await page.goto(`${base}/register`, { waitUntil: 'load' });
      await startEmail(page, 'deniz.ak@gmail.com');
      await page.fill('#asu-username', 'denizak');
      await page.click('#asu-password');
      await page.fill('#asu-password', PASSWORD);
      await page.evaluate((px) => window.__kb(px), KB);
      await page.waitForTimeout(300);
      const overlayH = await page.locator('.login-modal-overlay').evaluate((el) => el.style.height);
      check(overlayH === `${vp.height - KB}px`, `iPhone sheet: the overlay follows the visible screen (height ${overlayH})`);
      check(inView(await rectOf(page, '#asu-password')), 'iPhone sheet: the focused password field is above the keyboard');
      await shot(page, 'iphone-1-keyboard.jpg');
      // Go on the keyboard with no date of birth: the date comes into view with the reason.
      const before = registers.length;
      await page.press('#asu-password', 'Enter');
      await page.waitForTimeout(700);
      check(registers.length === before, 'iPhone sheet: nothing sent without a date of birth');
      check(inView(await rectOf(page, '.asu-birth')), 'iPhone sheet: the date of birth is scrolled into the visible part');
      check(/Doğum tarihini gir/.test(await page.locator('.asu-card').innerText()), 'iPhone sheet: says the date of birth is missing');
      check(blocked.some((b) => b.reason === 'birth_date_invalid' && b.surface === 'modal'), `iPhone sheet: blocked reason reported (${JSON.stringify(blocked)})`);
      check(blocked.every((b) => !JSON.stringify(b).includes('@')), 'iPhone sheet: no email in the blocked beacon');
      await shot(page, 'iphone-2-birth-missing.jpg');
      await page.evaluate(() => window.__kb(0));
      await pickBirth(page, '14', 'Mart', '2006');
      await page.locator('.asu-sticky button[type=submit]').click();
      await page.waitForTimeout(700);
      check(registers.length === before, 'iPhone sheet: nothing sent without the terms');
      check(inView(await rectOf(page, '.asu-terms')), 'iPhone sheet: the terms box is in view');
      check(blocked.some((b) => b.reason === 'terms_missing'), 'iPhone sheet: terms_missing reported');
      await tickTerms(page);
      // The submit row can be reached with the keyboard up (scroll inside the sheet).
      await page.click('#asu-username');
      await page.evaluate((px) => window.__kb(px), KB);
      // The sheet re-centres a field focused while the keys are up 320 ms later
      // (modalViewport.js onFocusIn); scroll to the button only after that, or the
      // re-centre lands after this scroll and the check races it (1 in 5 runs).
      await page.waitForTimeout(500);
      await page.locator('.asu-sticky button[type=submit]').scrollIntoViewIfNeeded();
      await page.waitForTimeout(100);
      check(inView(await rectOf(page, '.asu-sticky button[type=submit]')), 'iPhone sheet: "Open my account" can be scrolled above the keyboard');
      await shot(page, 'iphone-3-submit-reachable.jpg');
      await page.locator('.asu-sticky button[type=submit]').click();
      const sent = await waitFor(() => registers.length > before, 8000);
      check(sent, 'iPhone sheet: the sign-up is sent');
      const body = registers[registers.length - 1] || {};
      check(body.email === 'deniz.ak@gmail.com' && body.username === 'denizak' && body.birthDate === '2006-03-14' && body.termsAccepted === true, `iPhone sheet: register body ${JSON.stringify({ e: body.email, u: body.username, b: body.birthDate })}`);
      const started = events.filter((e) => e.event === 'signup_started');
      check(started.length === 1 && started[0].props?.method === 'email' && started[0].props?.platform === 'web' && started[0].props?.device === 'mobile', `iPhone sheet: signup_started with method + platform + device (${JSON.stringify(started.map((e) => e.props))})`);
      if (errors.length) fails.push(`iPhone sheet: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---------------- 2. iPhone SE: the top of a tall sheet is reachable ----------------
    {
      const { ctx, page, errors } = await newPage({ width: 375, height: 667 }, { iosKeyboard: true });
      await page.goto(`${base}/register`, { waitUntil: 'load' });
      await startEmail(page, 'mert.su@gmail.com');
      await page.evaluate((px) => window.__kb(px), KB);
      await page.waitForTimeout(250);
      await page.locator('.login-modal-overlay').evaluate((el) => { el.scrollTop = 0; });
      await page.waitForTimeout(150);
      const top = await page.locator('.login-modal').evaluate((el) => el.getBoundingClientRect().top);
      check(top >= -1, `iPhone SE: the sheet's top is reachable (top ${Math.round(top)})`);
      await page.evaluate(() => window.__kb(0));
      await page.waitForTimeout(250);
      await page.locator('.login-modal-overlay').evaluate((el) => { el.scrollTop = 0; });
      const top2 = await page.locator('.login-modal').evaluate((el) => el.getBoundingClientRect().top);
      check(top2 >= -1, `iPhone SE: no keyboard, the sheet's top is reachable (top ${Math.round(top2)})`);
      await shot(page, 'iphone-se-register.jpg');
      await finishRegister(page, 'iPhone SE', { email: 'mert.su@gmail.com', username: 'mertsu' });
      if (errors.length) fails.push(`iPhone SE: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---------------- 3. Android Chrome sheet ----------------
    {
      const { ctx, page, errors } = await newPage({ width: 412, height: 915 }, { ua: ANDROID_UA });
      await page.goto(`${base}/register`, { waitUntil: 'load' });
      await startEmail(page, 'ayse.kar@gmail.com');
      await shot(page, 'android-register.jpg');
      await finishRegister(page, 'Android sheet', { email: 'ayse.kar@gmail.com', username: 'aysekar' });
      if (errors.length) fails.push(`Android sheet: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---------------- 4. iPhone web app card ----------------
    {
      const { ctx, page, errors } = await newPage({ width: 393, height: 852 });
      await page.goto(`${base}/login`, { waitUntil: 'load' });
      await startEmail(page, 'can.oz@gmail.com');
      await finishRegister(page, 'iPhone app card', { email: 'can.oz@gmail.com', username: 'canoz' });
      if (errors.length) fails.push(`iPhone app card: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---------------- 5. descall.com sheet: passkey cancelled, then a password ----------------
    {
      const { ctx, page, errors } = await newPage({ width: 390, height: 844 }, { onHost: true });
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('WebAuthn.enable');
      // No authenticator answers (presence never given): the person cancels.
      await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: false } });
      await page.goto(`${HOST}/register`, { waitUntil: 'load' });
      await startEmail(page, 'sifresiz.mobil@gmail.com');
      await page.fill('#asu-username', 'sifresizmobil');
      await pickBirth(page, '14', 'Mart', '2006');
      await tickTerms(page);
      const instead = page.locator('button:has-text("Şifre yerine")');
      const offered = await instead.waitFor({ timeout: 8000 }).then(() => true, () => false);
      check(offered, 'site passkey: passwordless is offered on the real host');
      if (offered) {
        await instead.click();
        const regsBefore = registers.length;
        await page.locator('.asu-bp button:has-text("ile şifresiz hesap aç")').click();
        const step = await page.locator('.asu-card[data-step="passkey"]').waitFor({ timeout: 10000 }).then(() => true, () => false);
        check(step, 'site passkey: the passkey step shows');
        check(registers.length === regsBefore + 1 && registers[registers.length - 1]?.passwordless === true, 'site passkey: passwordless sign-up sent');
        if (step) {
          await page.click('[data-testid="asu-pk-cancel"]');
          const back = await page.locator('.asu-card[data-step="register"]').waitFor({ timeout: 10000 }).then(() => true, () => false);
          check(back, 'site passkey: back to the form');
          check(await waitFor(() => abandons.length >= 1, 5000), 'site passkey: the half-made account was closed (POST /auth/register/abandon)');
          check(!(await page.evaluate(() => localStorage.getItem('descall_token'))), 'site passkey: no session is kept');
          const pwVisible = await page.locator('#asu-password').isVisible().catch(() => false);
          const submitVisible = await page.locator('.asu-sticky button[type=submit]').isVisible().catch(() => false);
          check(pwVisible && submitVisible, `site passkey: the password field (${pwVisible}) and "Open my account" (${submitVisible}) are back`);
          await shot(page, 'site-passkey-cancelled.jpg');
          if (pwVisible) {
            await page.fill('#asu-password', PASSWORD);
            const n = registers.length;
            await page.locator('.asu-sticky button[type=submit]').click();
            check(await waitFor(() => registers.length > n, 8000), 'site passkey: the password sign-up is sent after the cancel');
            const body = registers[registers.length - 1] || {};
            check(!body.passwordless && body.password === PASSWORD && body.email === 'sifresiz.mobil@gmail.com', 'site passkey: second try is a password sign-up');
          }
        }
      }
      if (errors.length) fails.push(`site passkey: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---------------- 6. Instagram in-app browser: no passwordless offer ----------------
    {
      const { ctx, page, errors } = await newPage({ width: 390, height: 844 }, { ua: INSTAGRAM_UA, onHost: true });
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('WebAuthn.enable');
      await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
      await page.goto(`${HOST}/register`, { waitUntil: 'load' });
      await startEmail(page, 'insta.kisi@gmail.com');
      await page.waitForTimeout(1500);
      check(!(await page.locator('button:has-text("Şifre yerine")').count()), 'in-app browser: no passwordless offer');
      await finishRegister(page, 'in-app browser', { email: 'insta.kisi@gmail.com', username: 'instakisi' });
      if (errors.length) fails.push(`in-app browser: page errors ${errors.join(' | ')}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  if (fails.length) {
    console.error(`[e2e-mobile-signup] FAIL\n - ${fails.join('\n - ')}`);
    process.exit(1);
  }
  console.log(`[e2e-mobile-signup] OK (${registers.length} register, ${blocked.length} blocked beacons, ${abandons.length} abandons; shots in ${OUT})`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
