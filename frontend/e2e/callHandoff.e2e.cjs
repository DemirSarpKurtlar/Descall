'use strict';

/**
 * Aramayı devret, draft A "Cihaz değiştir" (docs/design/call-handoff/): a DM call moves from
 * one of alice's devices to another, and back, while bob stays in the call. Real built app,
 * one Chromium with three contexts: alice on a 1440x900 desktop, alice on a 393x852 iPhone
 * sized page (iPhone user agent, same account) and bob. The relay is the DM shape of
 * backend/socket/handlers.js (call:offer / answer / ice / end) with the REAL handoff module
 * (backend/lib/callHandoff registerCallHandoff) on top.
 *
 * Checked:
 *   - "Cihaz değiştir" lists the iPhone as a live device of the same account;
 *   - decline on the iPhone: the call stays on the desktop (toast, link untouched);
 *   - accept: the iPhone gets its own link to bob, the desktop shows "Buraya geri al",
 *     bob sees no end / ring / summary card and his call is never torn down;
 *   - "Buraya geri al" pulls it back to the desktop, the iPhone's call ends;
 *   - nobody else's call is touched (bob's peer connection count = one live link).
 * Screens (DESCALL_E2E_SHOTS=<dir>): desktop + iPhone, dark + light: menu, moving, ask,
 * received, away strip, iPhone move sheet.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5487 VITE_SOCKET_URL=http://127.0.0.1:5487 npx vite build --outDir dist-e2e
 *   node e2e/callHandoff.e2e.cjs [--dist=dist-e2e] [--themes=dark,light]
 * Env: PLAYWRIGHT_MODULE or PLAYWRIGHT_CORE (default "playwright-core"), CHROME_PATH,
 * DESCALL_E2E_SHOTS.
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'e2e-only-secret';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://placeholder.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'placeholder-key';
process.env.NODE_ENV = 'test';

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_MODULE || process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const PORT = Number(args.port || 5487);
const THEMES = String(args.themes || 'dark,light').split(',');
const SHOTS = process.env.DESCALL_E2E_SHOTS ? path.resolve(process.env.DESCALL_E2E_SHOTS) : null;
const ME = mock.ME;
const PEER = mock.PEER;
const TOKENS = { 'e2e.fake.token': ME, 'e2e.peer.token': PEER };
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const pub = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: null });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const backend = path.join(__dirname, '..', 'backend');
function stub(rel, exportsObj) {
  const resolved = require.resolve(path.join(backend, rel));
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: exportsObj };
}
const { createFakeSupabase } = require(path.join(backend, 'test', 'fakeSupabase.cjs'));
stub('db/supabase', createFakeSupabase({ users: [{ id: ME.id, username: ME.username }, { id: PEER.id, username: PEER.username }], device_push_tokens: [] }));
stub('lib/iosAlertPush', { sendIosAlertToUsers: async () => ({ ok: true }) });
const { registerCallHandoff } = require(path.join(backend, 'lib', 'callHandoff'));

// What bob was sent, to prove he never saw the call end or ring again.
const toBob = [];
function relays(io) {
  const emitToUser = (_io, uid, ev, payload) => {
    if (String(uid) === String(PEER.id)) toBob.push(ev);
    io.to(`user:${uid}`).emit(ev, payload);
  };
  return (socket) => {
    const me = TOKENS[socket.handshake?.auth?.token] || ME;
    socket.user = { id: me.id, username: me.username };
    socket.join(`user:${me.id}`);
    if (me.id !== ME.id) socket.emit('connected', { user: me, message: 'ok' });
    const toUser = (uid, ev, payload) => emitToUser(io, uid, ev, payload);
    socket.on('call:offer', ({ toUserId, offer, callType, renegotiate, screen } = {}, ack) => {
      if (typeof ack === 'function') ack({ ok: true });
      toUser(toUserId, 'call:offer', { fromUser: pub(me), offer, callType: callType || 'voice', callUuid: renegotiate ? undefined : `uuid-${Date.now()}`, renegotiate: Boolean(renegotiate), ...(screen ? { screen } : {}) });
    });
    socket.on('call:answer', ({ toUserId, answer } = {}, ack) => { if (typeof ack === 'function') ack({ ok: true }); toUser(toUserId, 'call:answer', { fromUserId: me.id, answer }); });
    socket.on('call:ice-candidate', ({ toUserId, candidate } = {}) => toUser(toUserId, 'call:ice-candidate', { fromUserId: me.id, candidate }));
    socket.on('call:end', ({ toUserId } = {}, ack) => {
      if (typeof ack === 'function') ack({ ok: true });
      toUser(toUserId, 'call:ended', { fromUserId: me.id });
      socket.to(`user:${me.id}`).emit('call:handoff:away-ended', { peerId: toUserId });
    });
    socket.on('call:decline', ({ toUserId } = {}, ack) => { if (typeof ack === 'function') ack({ ok: true }); toUser(toUserId, 'call:declined', { fromUserId: me.id }); });
    socket.on('call:media-state', (p = {}) => toUser(p.toUserId, 'call:media-state', { fromUserId: me.id, muted: Boolean(p.muted), cameraOn: Boolean(p.cameraOn), deafened: Boolean(p.deafened), requestState: Boolean(p.requestState) }));
    registerCallHandoff(socket, {
      io,
      myId: String(me.id),
      emitToUser,
      mayCallSignal: (id) => typeof id === 'string' && id !== String(me.id) && Object.values(TOKENS).some((u) => String(u.id) === id),
      getPendingCall: () => null,
      publicUser: (id) => { const u = Object.values(TOKENS).find((x) => String(x.id) === String(id)); return u ? pub(u) : null; },
    });
  };
}

const extraApi = (p) => {
  if (/\/webrtc\/media-config$/.test(p)) return { mode: 'mesh' };
  if (/\/webrtc\/ice-config$/.test(p)) return { iceServers: [] };
  return undefined;
};

const PROBE = () => {
  const Orig = window.RTCPeerConnection;
  window.__pcs = [];
  window.RTCPeerConnection = function (...a) { const pc = new Orig(...a); window.__pcs.push(pc); return pc; };
  window.RTCPeerConnection.prototype = Orig.prototype;
  Object.setPrototypeOf(window.RTCPeerConnection, Orig);
  window.__live = () => window.__pcs.filter((pc) => pc.connectionState === 'connected').length;
  window.__open = () => window.__pcs.filter((pc) => pc.connectionState !== 'closed').length;
  // "Bilgisayardan alındı" lives 3 s and a software-rendered page is slow: check it on the
  // spot (on top, not inert) and keep a still copy of it for the screen once React drops it.
  window.__recvTop = 'not seen';
  let copy = null;
  new MutationObserver(() => {
    const el = document.querySelector('[data-testid="chd-received"]:not([data-e2e-copy])');
    if (el && !copy) {
      // It is pointer-events: none, so not hit-testable: check it is above the call and live.
      const ov = document.querySelector('.call-overlay-root');
      const z = Number(getComputedStyle(el).zIndex) || 0;
      const oz = ov ? Number(getComputedStyle(ov).zIndex) || 0 : 0;
      window.__recvTop = el.closest('[inert]') ? 'inert' : z > oz ? 'top' : `under the call (z ${z} vs ${oz})`;
      copy = el.cloneNode(true);
      copy.setAttribute('data-e2e-copy', '1');
      copy.style.animation = 'none';
    } else if (!el && copy && !copy.isConnected) {
      document.body.appendChild(copy);
    }
  }).observe(document, { childList: true, subtree: true });
};

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  let io;
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi, onSocket: (s) => relays(io)(s) });
  io = srv.io;
  const base = `http://127.0.0.1:${srv.port}`;
  const launch = () => pw.chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  const fails = [];
  const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails.push(what); };

  const open = async (who, theme, { phone = false } = {}) => {
    const user = who === 'bob' ? PEER : ME;
    const token = who === 'bob' ? 'e2e.peer.token' : 'e2e.fake.token';
    const browser = await launch();
    const ctx = await browser.newContext({
      viewport: phone ? { width: 393, height: 852 } : { width: 1440, height: 900 },
      ...(phone ? { userAgent: IPHONE_UA, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
      locale: 'tr-TR',
      colorScheme: theme === 'light' ? 'light' : 'dark',
      permissions: ['camera', 'microphone'],
    });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (url.startsWith(base) && /\/auth\/me$/.test(new URL(url).pathname)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user }) });
      if (/^(data|blob):/.test(url) || url.startsWith(base)) return r.continue();
      return r.abort();
    });
    await ctx.addInitScript(([api, me, tok, dark]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      try { if (sessionStorage.getItem('__e2e')) return; sessionStorage.setItem('__e2e', '1'); } catch { return; }
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', tok);
      localStorage.setItem('descall_user', JSON.stringify(me));
      localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: dark, language: 'tr' }));
      localStorage.setItem('descall:glass-desktop-lite', '0');
    }, [base, user, token, theme !== 'light']);
    await ctx.addInitScript(PROBE);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log(`${who} pageerror: ${String(e.message || e).slice(0, 200)}`));
    return { ctx, page, who, browser };
  };
  const shot = async (P, name) => {
    if (!SHOTS) return;
    await sleep(450);
    await P.page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  };
  const click = (P, sel) => P.page.locator(sel).first().evaluate((el) => el.click());
  const waitSel = (P, sel, ms = 15000) => P.page.waitForSelector(sel, { state: 'attached', timeout: ms }).then(() => true, () => false);
  const live = (P) => P.page.evaluate(() => window.__live());

  for (const theme of THEMES) {
    toBob.length = 0;
    const desk = await open('alice', theme);
    const phone = await open('alice', theme, { phone: true });
    const bob = await open('bob', theme);
    try {
      await bob.page.goto(`${base}/direct`, { waitUntil: 'load' });
      await phone.page.goto(`${base}/direct`, { waitUntil: 'load' });
      await desk.page.goto(`${base}/direct/${PEER.username}`, { waitUntil: 'load' });
      await desk.page.waitForSelector('button[aria-label="Sesli Arama"]', { state: 'attached', timeout: 60000 });
      await sleep(1500);
      await click(desk, 'button[aria-label="Sesli Arama"]');
      check(await waitSel(bob, '.incoming-call-btn--accept'), `${theme}: bob is rung`);
      await click(bob, '.incoming-call-btn--accept');
      await desk.page.waitForFunction(() => window.__live() > 0, null, { timeout: 25000 }).catch(() => {});
      check(await live(desk) === 1, `${theme}: desktop call connected`);
      await sleep(1500);
      toBob.length = 0; // from here on bob must see no end, ring or new call

      // ---- the menu lists the iPhone
      check(await waitSel(desk, '[data-testid="chd-dock"]'), `${theme}: "Cihaz değiştir" in the dock`);
      await desk.page.locator('[data-testid="chd-dock"]').first().click({ timeout: 10000 });
      check(await waitSel(desk, '[data-testid="chd-pop"]'), `${theme}: device menu opens`);
      // The device list arrives a moment after the menu opens (presence of the user's other sessions).
      await desk.page.waitForFunction(
        () => [...document.querySelectorAll('[data-testid="chd-device"]')].some((e) => /iPhone/.test(e.textContent || '')),
        null, { timeout: 8000 },
      ).catch(() => {});
      const names = await desk.page.$$eval('[data-testid="chd-device"]', (els) => els.map((e) => e.textContent));
      check(names.some((n) => /iPhone/.test(n)), `${theme}: the iPhone is listed (${names.join(' | ')})`);
      await shot(desk, `built-desktop-menu-${theme}`);

      const pickPhone = async () => {
        // Real pointer clicks: the menu must be hit-testable over the full-screen call.
        await desk.page.locator('[data-testid="chd-device"]', { hasText: 'iPhone' }).first().click({ timeout: 10000 });
        await desk.page.locator('[data-testid="chd-move"]').first().click({ timeout: 10000 });
      };

      // ---- decline keeps the call where it was
      await pickPhone();
      check(await waitSel(phone, '[data-testid="chd-ask"]'), `${theme}: the iPhone asks full screen`);
      check(await waitSel(desk, '[data-testid="chd-moving"]'), `${theme}: the desktop shows the moving card`);
      await shot(desk, `built-desktop-moving-${theme}`);
      await shot(phone, `built-iphone-ask-${theme}`);
      await click(phone, '[data-testid="chd-decline"]');
      await desk.page.waitForSelector('[data-testid="chd-moving"]', { state: 'detached', timeout: 8000 }).catch(() => {});
      check(!(await desk.page.$('[data-testid="chd-moving"]')), `${theme}: decline closes the moving card`);
      check(await live(desk) === 1, `${theme}: after decline the call is still on the desktop`);

      // ---- accept moves the call
      await click(desk, '[data-testid="chd-dock"]');
      await waitSel(desk, '[data-testid="chd-pop"]');
      await pickPhone();
      check(await waitSel(phone, '[data-testid="chd-accept"]'), `${theme}: the iPhone asks again`);
      // The capsule lives 3 s: start looking for it at the tap.
      const receivedSeen = phone.page.waitForFunction(() => window.__recvTop !== 'not seen', null, { timeout: 25000 }).then(() => true, () => false);
      await phone.page.locator('[data-testid="chd-accept"]').first().tap({ timeout: 10000 });
      await phone.page.waitForFunction(() => window.__live() > 0, null, { timeout: 20000 }).catch(() => {});
      check(await live(phone) === 1, `${theme}: the iPhone has its own link to bob`);
      const seen = await receivedSeen;
      check(seen, `${theme}: the iPhone shows "Bilgisayardan alındı"`);
      const recvTop = await phone.page.evaluate(() => window.__recvTop);
      check(recvTop === 'top', `${theme}: the capsule is on top (${recvTop})`);
      if (SHOTS) {
        await phone.page.waitForSelector('[data-e2e-copy]', { state: 'attached', timeout: 10000 }).catch(() => {});
        await phone.page.screenshot({ path: path.join(SHOTS, `built-iphone-received-${theme}.png`) });
        await phone.page.evaluate(() => document.querySelector('[data-e2e-copy]')?.remove());
      }
      check(await waitSel(desk, '[data-testid="chd-away"]', 8000), `${theme}: the desktop shows "Buraya geri al"`);
      await sleep(800);
      check(await desk.page.evaluate(() => window.__open()) === 0, `${theme}: the desktop dropped its link`);
      check(await live(bob) === 1 && await bob.page.evaluate(() => window.__open()) === 1, `${theme}: bob has exactly one live link`);
      check(!toBob.some((e) => /call:ended|call:declined|call:offer/.test(e)), `${theme}: bob saw no end / ring (${toBob.join(',')})`);
      check(!(await bob.page.$('.call-summary-bubble, .incoming-call-btn--accept')), `${theme}: no summary card or ring at bob`);
      await shot(desk, `built-desktop-away-${theme}`);
      await shot(bob, `built-peer-moved-${theme}`);

      // ---- the iPhone's own "Cihaz değiştir" sheet
      const more = await phone.page.$('button[title="Diğer seçenekler"], button[aria-label="Diğer seçenekler"]');
      if (more) {
        await more.evaluate((el) => el.click());
        const item = phone.page.locator('button', { hasText: 'Aramayı taşı' }).first();
        if (await item.count()) {
          await item.evaluate((el) => el.click());
          check(await waitSel(phone, '[data-testid="chd-sheet"]', 5000), `${theme}: the iPhone move sheet opens`);
          await shot(phone, `built-iphone-sheet-${theme}`);
          await phone.page.keyboard.press('Escape');
          await phone.page.locator('[data-testid="chd-sheet-scrim"]').first().evaluate((el) => el.click()).catch(() => {});
          await sleep(400);
        } else check(false, `${theme}: "Cihaz değiştir" in the iPhone more menu`);
      } else check(false, `${theme}: the iPhone call has a more menu`);

      // ---- pull back to the desktop
      await click(desk, '[data-testid="chd-pull"]');
      await desk.page.waitForFunction(() => window.__live() > 0, null, { timeout: 20000 }).catch(() => {});
      check(await live(desk) === 1, `${theme}: "Buraya geri al" brings the call back`);
      await phone.page.waitForFunction(() => window.__open() === 0, null, { timeout: 8000 }).catch(() => {});
      check(await phone.page.evaluate(() => window.__open()) === 0, `${theme}: the iPhone dropped its link`);
      check(await desk.page.evaluate(() => !document.querySelector('[data-testid="chd-away"]')), `${theme}: the away strip is gone`);
      check(await live(bob) === 1, `${theme}: bob still in the call`);
      check(!toBob.some((e) => /call:ended|call:declined|call:offer/.test(e)), `${theme}: still no end / ring at bob`);
    } catch (e) {
      check(false, `${theme}: ${String(e.message || e).slice(0, 300)}`);
      if (SHOTS) for (const P of [desk, phone, bob]) await P.page.screenshot({ path: path.join(SHOTS, `debug-${P.who}${P === phone ? '-phone' : ''}-${theme}.png`) }).catch(() => {});
    } finally {
      for (const P of [desk, phone, bob]) await P.browser.close().catch(() => {});
    }
  }
  srv.close();
  if (fails.length) { console.log(`\ncallHandoff e2e: ${fails.length} failed`); process.exit(1); }
  console.log('\ncallHandoff e2e: ok');
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
