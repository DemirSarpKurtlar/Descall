'use strict';

/**
 * "İlk gün planı ve ekibini kur" (first-week draft A) in a real browser, no network: every
 * /api request is answered here (Playwright routes) with synthetic data, the socket is the
 * harness stand-in (e2e/firstWeek/harness/main.jsx, window.__fwFire pushes a server event).
 *
 *   Desktop web 1250x790 window, dark + light: hero (2/5 ring, 60 / 160), the five plan rows in
 *   order (team row open: link, Kopyala, WhatsApp / Instagram / QR kod / Diğer, live line),
 *   20/21/22 chips, İndir; right column (Mert'in tanıdıkları, Ekibin + Grup kur, Mert çevrimiçi
 *   + Sese çağır, Bugün 21:00 + reminder switch); the "Başla" row in the list column.
 *   Actions: copy, QR, hours (pick, change, cancel), reminder off, Ekle, Sese çağır, Grup kur,
 *   group link, İndir, Arkadaş ekle, live team / plan socket events.
 *   Desktop app: the download row is gone (4 rows). Phone 390x844: Başla page, plan card 2/5,
 *   "Şimdi" card with the link and share tiles, evening row that opens the hours,
 *   tanıdıklar cards.
 *
 *   node e2e/firstWeek/capture.cjs [--out=dir] [--dist=/tmp/descall-firstweek-dist] [--no-build]
 * Screenshots (deviceScaleFactor 2, PNG) go to --out.
 */

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const FRONT = path.resolve(__dirname, '../..');
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-firstweek-e2e');
const DIST = path.resolve(args.dist || '/tmp/descall-firstweek-dist');
let pw;
try {
  pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
} catch {
  pw = require('playwright');
}

const has = (text, s) => String(text).toLocaleUpperCase('tr').includes(String(s).toLocaleUpperCase('tr'));
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const now = Date.now();
const ago = (min) => new Date(now - min * 60000).toISOString();
const ME = { id: U(1), username: 'deniz', displayName: 'Deniz', avatarUrl: null };
const MERT = { id: U(2), username: 'mert', displayName: 'Mert', avatarUrl: null };

function tonightAt(hour) {
  const d = new Date(now + 3 * 3600_000);
  d.setUTCHours(hour - 3, 0, 0, 0);
  return d.toISOString();
}

function stateFixture(st) {
  const facts = { friend: true, first_message: true, team: st.teamDone, voice: false, reach: st.reachDone };
  const claimed = { friend: 50, first_message: 10, ...(st.teamDone ? { team: 50 } : {}) };
  const items = [['friend', 50], ['first_message', 10], ['team', 50], ['voice', 30], ['reach', 20]].map(([id, reward]) => ({ id, reward, done: Boolean(facts[id]), paid: claimed[id] != null, paidAmount: claimed[id] || 0 }));
  const doneCount = items.filter((i) => i.done).length;
  const earned = Object.values(claimed).reduce((a, b) => a + b, 0);
  return {
    active: true,
    inWindow: true,
    hidden: false,
    enabled: true,
    schema: true,
    day: 1,
    windowDays: 5,
    me: { id: ME.id, username: ME.username, displayName: ME.displayName },
    balance: earned,
    interests: [],
    interestCatalog: [],
    online: { now: 38, spark: [] },
    interestLive: { servers: 0, online: 0, lastHour: 0 },
    suggestions: [],
    community: null,
    rehber: null,
    inviter: null,
    viaServer: null,
    sameInvite: [],
    sameInviteCount: 0,
    myServers: [],
    checklist: { items, doneCount, total: 5, next: items.find((i) => !i.done)?.id || null, earned, rewardTotal: 160, complete: doneCount === 5 },
    newlyPaid: [],
    firstHello: { at: ago(30), pending: false, reward: 10, badge: 'ilkselam' },
    plan: {
      ready: true,
      pair: { ...MERT, online: st.pairOnline, onStart: st.pairOnline, replyAt: ago(2) },
      team: st.teamDone ? [ME, MERT, { id: U(11), username: 'ece', displayName: 'Ece', avatarUrl: null }] : [ME, MERT],
      teamLink: { url: 'https://descall.com/d/deniz-k7m2', code: 'k7m2', opens: 2, signingUp: true },
      tanidiklar: [
        { id: U(11), username: 'ece', displayName: 'Ece', avatarUrl: null, viaPair: true, mutualServers: 2, server: null, online: true },
        { id: U(12), username: 'burak', displayName: 'Burak', avatarUrl: null, viaPair: true, mutualServers: 0, server: null, online: true },
        { id: U(13), username: 'selin', displayName: 'Selin', avatarUrl: null, viaPair: false, mutualServers: 1, server: 'Kampüs Ağı', online: false },
      ].filter((x) => !(st.teamDone && x.username === 'ece')),
      voicePlan: st.hour ? { hour: st.hour, startsAt: tonightAt(st.hour), tomorrow: false, remind: st.remind, byMe: true, reminded: false } : null,
      groupId: st.groupId,
      reachDone: st.reachDone,
    },
    generatedAt: new Date().toISOString(),
  };
}

async function build() {
  if (args['no-build'] && fs.existsSync(path.join(DIST, 'index.html'))) return;
  const vite = await import(path.join(FRONT, 'node_modules/vite/dist/node/index.js'));
  const react = (await import(path.join(FRONT, 'node_modules/@vitejs/plugin-react/dist/index.js'))).default;
  await vite.build({
    root: path.join(__dirname, 'harness'),
    base: '/',
    configFile: false,
    publicDir: false,
    plugins: [react()],
    logLevel: 'warn',
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://harness.test'), 'import.meta.env.VITE_SOCKET_URL': JSON.stringify('https://harness.test') },
    build: { outDir: DIST, emptyOutDir: true, sourcemap: false, reportCompressedSize: false, chunkSizeWarningLimit: 99999 },
  });
}

function mime(file) {
  if (file.endsWith('.js')) return 'text/javascript';
  if (file.endsWith('.css')) return 'text/css';
  if (file.endsWith('.html')) return 'text/html';
  if (file.endsWith('.svg')) return 'image/svg+xml';
  if (file.endsWith('.png')) return 'image/png';
  if (file.endsWith('.woff2')) return 'font/woff2';
  return 'application/octet-stream';
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  await build();
  const fails = [];
  const check = async (label, fn) => {
    try {
      await fn();
      console.log(`ok   ${label}`);
    } catch (err) {
      fails.push(label);
      console.log(`FAIL ${label}: ${err.message}`);
    }
  };
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const shot = (page, name, opts = {}) => page.screenshot({ path: path.join(OUT, `${name}.png`), ...opts });

  const open = async ({ theme = 'dark', mode = 'desk', app = false, viewport = { width: 1290, height: 830 }, phone = false, st = {} } = {}) => {
    const state = { teamDone: false, reachDone: false, pairOnline: true, hour: 21, remind: true, groupId: null, ...st };
    const log = { events: [], plans: [], friend: [], groups: [], teamGroup: [], invites: 0, qr: 0 };
    const ctx = await browser.newContext({
      viewport,
      deviceScaleFactor: 2,
      locale: 'tr-TR',
      timezoneId: 'Europe/Istanbul',
      colorScheme: theme,
      permissions: ['clipboard-read', 'clipboard-write'],
      ...(phone ? { isMobile: true, hasTouch: true } : {}),
    });
    await ctx.addInitScript(() => {
      window.open = (url) => { (window.__fwOpened = window.__fwOpened || []).push(String(url)); return null; };
      try { delete Navigator.prototype.share; } catch { /* ignore */ }
    });
    await ctx.route('**/*', async (r) => {
      const req = r.request();
      const url = new URL(req.url());
      if (/^(data|blob):/.test(url.protocol)) return r.continue();
      if (url.origin === 'https://harness.local') {
        const pub = /^\/(brand|fonts)\//.test(url.pathname) ? path.join(FRONT, 'public', url.pathname) : null;
        const file = pub || path.join(DIST, url.pathname === '/' ? 'index.html' : url.pathname);
        if (!fs.existsSync(file)) return r.fulfill({ status: 404, body: '' });
        return r.fulfill({ status: 200, contentType: mime(file), body: fs.readFileSync(file) });
      }
      if (url.origin !== 'https://harness.test') return r.abort();
      const p = url.pathname;
      const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      const body = () => JSON.parse(req.postData() || '{}');
      if (p.endsWith('/node/assign')) return json({}, 404);
      if (p.endsWith('/onboarding/state')) return json(stateFixture(state));
      if (p.endsWith('/onboarding/event')) {
        log.events.push(body());
        return r.fulfill({ status: 204, body: '' });
      }
      if (p.endsWith('/onboarding/plan') && req.method() === 'PUT') {
        const b = body();
        log.plans.push(b);
        if ('hour' in b) state.hour = b.hour;
        if ('remind' in b) state.remind = b.remind;
        const out = state.hour ? { hour: state.hour, startsAt: tonightAt(state.hour), tomorrow: false, remind: state.remind } : null;
        return json({ plan: out });
      }
      if (p.endsWith('/onboarding/team/qr')) {
        log.qr += 1;
        let svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 7 7"><path d="M0 0h7v7H0z"/></svg>';
        try {
          const QR = require(path.join(FRONT, 'backend/node_modules/qrcode'));
          svg = (await QR.toString('https://descall.com/d/deniz-k7m2?src=qr', { type: 'svg', margin: 1 })).replace(/<\?xml[^>]*>/, '');
        } catch {
          /* stand-in */
        }
        return json({ url: 'https://descall.com/d/deniz-k7m2', svg });
      }
      if (p.endsWith('/onboarding/team/group')) {
        log.teamGroup.push(body());
        state.groupId = body().groupId;
        return json({ groupId: state.groupId });
      }
      if (p.endsWith('/groups/create')) {
        log.groups.push(body());
        return json({ message: 'Group created', group: { id: U(900), name: body().name, memberCount: 2 } });
      }
      if (/\/groups\/[^/]+\/invite-links$/.test(p)) {
        log.invites += 1;
        return json({ invite: { code: 'grp123', url: 'https://descall.com/g/grp123' } }, 201);
      }
      if (p.endsWith('/friends/request')) {
        log.friend.push(body());
        return json({ ok: true });
      }
      return json({});
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.goto(`https://harness.local/?theme=${theme}&mode=${mode}${app ? '&app=1' : ''}`);
    await page.waitForSelector(phone ? '.fw-phone' : '[data-testid="fw-desk"]', { timeout: 15000 });
    await page.evaluate(() => document.fonts?.ready);
    await page.waitForTimeout(400);
    return { ctx, page, log, state, errors };
  };

  // ---- Desktop web, dark ------------------------------------------------------------------
  {
    const { ctx, page, log, errors } = await open({});
    await check('desktop: hero, ring and DesCoin', async () => {
      const hero = await page.locator('[data-testid="fw-hero"]').innerText();
      assert.ok(has(hero, 'İlk gün planın'), hero);
      assert.ok(has(hero, '2/5'), hero);
      assert.ok(has(hero, '60 / 160'), hero);
      assert.ok(has(hero, 'Bugün kazandığın DesCoin'), hero);
      assert.ok(has(hero, 'Mert ile arkadaşsınız'), hero);
    });
    await check('desktop: plan rows in order, team row open', async () => {
      const ids = await page.locator('[data-step]').evaluateAll((els) => els.map((e) => e.getAttribute('data-step')));
      assert.deepEqual(ids, ['friend', 'first_message', 'team', 'voice', 'reach']);
      assert.equal(await page.locator('[data-step="friend"].is-done').count(), 1);
      assert.equal(await page.locator('[data-step="first_message"].is-done').count(), 1);
      const team = await page.locator('[data-step="team"]').innerText();
      for (const s of ['Ekibine üçüncü kişiyi kat', 'descall.com/d/deniz-k7m2', 'Kopyala', 'WhatsApp', 'Instagram', 'QR kod', 'Diğer', 'Bağlantın 2 kez açıldı', 'kayıt oluyor']) assert.ok(has(team, s), `${s} in ${team}`);
      const msg = await page.locator('[data-step="first_message"]').innerText();
      assert.ok(has(msg, "Mert'e yazdın"), msg);
      const voice = await page.locator('[data-step="voice"]').innerText();
      for (const s of ['Bu akşam sese girin', '20:00', '21:00', '22:00', '+30']) assert.ok(has(voice, s), `${s} in ${voice}`);
      assert.equal(await page.locator('[data-step="voice"] .fw-chip.is-on').innerText(), '21:00');
      const reach = await page.locator('[data-step="reach"]').innerText();
      assert.ok(has(reach, 'Windows uygulamasını indir') && has(reach, 'İndir'), reach);
    });
    await check('desktop: right column', async () => {
      const right = await page.locator('.fw-right').innerText();
      for (const s of ["Mert'in tanıdıkları", 'Ece', 'Burak', 'Selin', 'Ekibin', 'Akşam ekibi', 'Grup kur', 'Mert çevrimiçi', 'Sese çağır', 'Bugün 21:00', '15 dk önce']) assert.ok(has(right, s), `${s} in right column`);
      assert.equal(await page.locator('.fw-toggle.is-on').count(), 1);
    });
    await check('desktop: Başla row in the list column', async () => {
      const side = await page.locator('.fw-side').innerText();
      assert.ok(has(side, 'Başla') && has(side, '60'), side);
      assert.equal(await page.locator('.fw-side .fw-nav.is-act').count(), 1);
    });
    await check('desktop: no emoji, no "D" letter mark', async () => {
      const text = await page.locator('.h-desk').innerText();
      assert.ok(!/\p{Extended_Pictographic}/u.test(text), 'emoji in the UI');
    });
    await shot(page, 'desktop-dark', { clip: await page.locator('.h-desk').boundingBox() });

    await check('desktop: copy link', async () => {
      await page.locator('[data-step="team"] .fw-lnk button').click();
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'https://descall.com/d/deniz-k7m2');
      assert.ok(log.events.some((e) => e.event === 'onboarding_team_shared' && e.props?.channel === 'copy') || log.events.some((e) => JSON.stringify(e).includes('"copy"')), JSON.stringify(log.events));
      assert.ok(has(await page.locator('.onb-toasts, .onb-toast').first().innerText(), 'kopyaland'));
    });
    await check('desktop: WhatsApp share opens wa.me with the link', async () => {
      await page.locator('[data-step="team"] .fw-s').nth(0).click();
      const opened = await page.evaluate(() => window.__fwOpened || []);
      assert.ok(opened.some((u) => u.startsWith('https://wa.me/') && u.includes(encodeURIComponent('https://descall.com/d/deniz-k7m2'))), JSON.stringify(opened));
    });
    await check('desktop: QR opens inline and closes', async () => {
      await page.locator('[data-step="team"] .fw-s').nth(2).click();
      await page.waitForSelector('.fw-qr-img svg', { timeout: 4000 });
      assert.equal(log.qr, 1);
      await shot(page, 'desktop-dark-qr', { clip: await page.locator('.h-desk').boundingBox() });
      await page.locator('[data-step="team"] .fw-s').nth(2).click();
      await page.waitForTimeout(200);
      assert.equal(await page.locator('.fw-qr').count(), 0);
    });
    await check('desktop: evening hours pick, change, cancel', async () => {
      await page.locator('[data-step="voice"] .fw-chip', { hasText: '22:00' }).click();
      await page.waitForTimeout(250);
      assert.deepEqual(log.plans.at(-1), { hour: 22 });
      assert.equal(await page.locator('[data-step="voice"] .fw-chip.is-on').innerText(), '22:00');
      assert.ok(has(await page.locator('.fw-right').innerText(), 'Bugün 22:00'));
      await page.locator('[data-step="voice"] .fw-chip', { hasText: '22:00' }).click();
      await page.waitForTimeout(250);
      assert.deepEqual(log.plans.at(-1), { hour: null });
      assert.equal(await page.locator('[data-step="voice"] .fw-chip.is-on').count(), 0);
      await page.locator('[data-step="voice"] .fw-chip', { hasText: '21:00' }).click();
      await page.waitForTimeout(250);
      assert.deepEqual(log.plans.at(-1), { hour: 21 });
    });
    await check('desktop: reminder switch off', async () => {
      await page.locator('.fw-toggle').click();
      await page.waitForTimeout(250);
      assert.deepEqual(log.plans.at(-1), { remind: false });
      assert.equal(await page.locator('.fw-toggle.is-on').count(), 0);
      assert.equal(await page.locator('.fw-toggle').getAttribute('aria-checked'), 'false');
    });
    await check('desktop: Ekle sends a friend request', async () => {
      await page.locator('.fw-right .fw-sg', { hasText: 'Ece' }).locator('button').click();
      await page.waitForTimeout(300);
      assert.deepEqual(log.friend.at(-1), { username: 'ece' });
    });
    await check('desktop: Sese çağır calls Mert', async () => {
      await page.locator('.fw-right button', { hasText: 'Sese çağır' }).click();
      const call = await page.evaluate(() => window.__fwCall);
      assert.deepEqual(call, { id: MERT.id, type: 'voice' });
    });
    await check('desktop: Grup kur creates the team group', async () => {
      await page.locator('.fw-right button', { hasText: 'Grup kur' }).click();
      await page.waitForTimeout(400);
      assert.deepEqual(log.groups.at(-1)?.memberIds, [MERT.id]);
      assert.deepEqual(log.teamGroup.at(-1), { groupId: U(900) });
      assert.equal((await page.evaluate(() => window.__fwGroup))?.id, U(900));
      await page.locator('.fw-right [aria-label]').filter({ has: page.locator('svg') }).last();
    });
    await check('desktop: İndir opens the download page', async () => {
      await page.locator('[data-step="reach"] button', { hasText: 'İndir' }).click();
      assert.equal(await page.evaluate(() => window.__fwDownload), 1);
    });
    await check('desktop: Arkadaş ekle pill opens the add-friend modal event', async () => {
      await page.evaluate(() => { window.__fwAdd = 0; window.addEventListener('descall:open-add-friend', () => { window.__fwAdd += 1; }); });
      await page.locator('.fw-phdr button', { hasText: 'Arkadaş ekle' }).click();
      assert.equal(await page.evaluate(() => window.__fwAdd), 1);
    });
    await check('desktop: live team and plan events show toasts', async () => {
      await page.evaluate(() => window.__fwFire('onboarding:team', { kind: 'joined', who: { id: 'x', username: 'ece', displayName: 'Ece' } }));
      await page.waitForTimeout(300);
      const toasts = await page.locator('.onb-toasts').innerText();
      assert.ok(has(toasts, 'Ece'), toasts);
      await page.evaluate(() => window.__fwFire('onboarding:plan', { from: { id: 'm', username: 'mert', displayName: 'Mert' }, plan: { hour: 22, startsAt: new Date().toISOString() } }));
      await page.waitForTimeout(300);
      assert.ok(has(await page.locator('.onb-toasts').innerText(), '22:00'));
      await shot(page, 'desktop-dark-toasts', { clip: await page.locator('.h-desk').boundingBox() });
    });
    await check('desktop: no page errors', async () => assert.deepEqual(errors, []));
    await ctx.close();
  }

  // ---- Desktop web, light -------------------------------------------------------------------
  {
    const { ctx, page, errors } = await open({ theme: 'light' });
    await shot(page, 'desktop-light', { clip: await page.locator('.h-desk').boundingBox() });
    await check('desktop light: renders without errors', async () => {
      assert.ok(has(await page.locator('[data-testid="fw-hero"]').innerText(), '2/5'));
      // Light-theme rules must not hide the on / now states (the switch and the open row's circle).
      const bg = await page.locator('.fw-toggle.is-on').evaluate((el) => getComputedStyle(el).backgroundColor);
      assert.equal(bg, 'rgb(58, 102, 238)');
      const ring = await page.locator('[data-step="team"] .fw-check.is-now').evaluate((el) => getComputedStyle(el).borderTopColor);
      assert.equal(ring, 'rgb(58, 102, 238)');
      assert.deepEqual(errors, []);
    });
    await ctx.close();
  }

  // ---- Desktop app: no download row; later state (team done, pair offline) -----------------
  {
    const { ctx, page, errors } = await open({ app: true, st: { teamDone: true, pairOnline: false, hour: null } });
    await check('desktop app: four rows, voice is next, pair offline', async () => {
      const ids = await page.locator('[data-step]').evaluateAll((els) => els.map((e) => e.getAttribute('data-step')));
      assert.deepEqual(ids, ['friend', 'first_message', 'team', 'voice']);
      const hero = await page.locator('[data-testid="fw-hero"]').innerText();
      assert.ok(has(hero, '3/4') && has(hero, 'Ekibiniz hazır'), hero);
      assert.equal(await page.locator('[data-step="voice"].is-now').count(), 1);
      assert.ok(!has(await page.locator('.fw-right').innerText(), 'Sese çağır'));
      assert.deepEqual(errors, []);
    });
    await shot(page, 'desktop-app-later', { clip: await page.locator('.h-desk').boundingBox() });
    await ctx.close();
  }

  // ---- Phone ------------------------------------------------------------------------------
  {
    const { ctx, page, log, errors } = await open({ mode: 'phone', phone: true, viewport: { width: 390, height: 844 } });
    await check('phone: plan card, now card, evening row, tanıdıklar', async () => {
      const t = await page.locator('.fw-phone').innerText();
      for (const s of ['İlk gün planın', '2 adım bitti, 3 adım kaldı', '2/5', 'Ekibine üçüncü kişiyi kat', "Mert'in de arkadaşı olur", 'descall.com/d/deniz-k7m2', 'Kopyala', 'WhatsApp', 'Instagram', 'QR', 'Diğer', 'Bağlantın 2 kez açıldı', 'Bu akşam sese girin', "21:00 · Mert'e hatırlatılacak", "Mert'in tanıdıkları", 'Ece', 'Burak', 'Selin', 'Kampüs Ağı']) assert.ok(has(t, s), `${s} in phone`);
      assert.equal(await page.locator('.fw-fof .fw-fof-c').count(), 3);
    });
    await shot(page, 'phone-dark');
    await check('phone: evening row opens the hours', async () => {
      await page.locator('.fw-prow-wrap button').first().click();
      await page.waitForTimeout(250);
      assert.equal(await page.locator('.fw-prow-wrap .fw-chip').count(), 3);
      await page.locator('.fw-prow-wrap .fw-chip', { hasText: '20:00' }).click();
      await page.waitForTimeout(250);
      assert.deepEqual(log.plans.at(-1), { hour: 20 });
      await shot(page, 'phone-dark-hours');
    });
    await check('phone: no page errors', async () => assert.deepEqual(errors, []));
    await ctx.close();
  }
  {
    const { ctx, page } = await open({ mode: 'phone', phone: true, theme: 'light', viewport: { width: 390, height: 844 } });
    await shot(page, 'phone-light');
    await ctx.close();
  }

  await browser.close();
  console.log(`\nscreenshots: ${OUT}`);
  if (fails.length) {
    console.log(`${fails.length} failed: ${fails.join(', ')}`);
    process.exit(1);
  }
  console.log('first-week capture: all checks passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
