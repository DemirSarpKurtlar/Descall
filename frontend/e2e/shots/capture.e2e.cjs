'use strict';

/**
 * UI shots for reports (before / after a fix). Not a test: every scene is tried, a scene
 * that cannot reach its state saves what it sees plus a debug note, and the run exits 0.
 * Real built app against the local mock backend (e2e/perf/mockBackend.cjs); every other
 * URL is aborted, synthetic data only. Workflow: .github/workflows/ui-shots.yml.
 *
 * Phone = the iPhone app emulation the other e2e use (Capacitor iOS shell stub, iOS 26
 * app UA, touch, safe areas 59/34), iPhone 15 Pro size 393 x 852 at 3x. Desktop = 1440 x 900.
 * Keyboard (headless Chrome has none), --keyboard=auto|shrink|inset (or SHOTS_KEYBOARD):
 *   shrink = as iosKeyboardLayout.e2e.cjs on main: the Swift bridge call
 *            window.__descallNativeKeyboard(overlap, viewHeight) plus the viewport shrinking
 *            by the keyboard (iOS 26 resizes-content, the app before the Swift-driven fix).
 *   inset  = the Swift-driven keyboard: WebKit keeps the layout full height, only
 *            window.__descallNativeKeyboard(overlap, viewHeight, durationMs) is sent.
 *   auto   = inset when the app's __descallNativeKeyboard takes 3 arguments, else shrink
 *            (probed once per run on the signed-in phone app, then used for every scene).
 *
 * Scenes (--scenes=a,b or SHOTS_SCENES; default all):
 *   signup-phone, apple-link-dialog-phone, server-menu-desktop, server-menu-phone,
 *   chat-phone-keyboard, admin-agent-phone, chat-transition-phone, desktop-chat,
 *   phone-chat-list
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/shots/capture.e2e.cjs --dist=dist-e2e --out=/tmp/ui-shots [--scenes=signup-phone] [--keyboard=auto]
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mock = require('../perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-ui-shots');
const PORT = Number(args.port || 5361);
const ONLY = String(args.scenes || process.env.SHOTS_SCENES || '').split(',').map((s) => s.trim()).filter(Boolean);
const KB_MODE = String(args.keyboard || process.env.SHOTS_KEYBOARD || 'auto').trim().toLowerCase();
if (!['auto', 'shrink', 'inset'].includes(KB_MODE)) { console.error(`[shots] bad --keyboard=${KB_MODE} (auto|shrink|inset)`); process.exit(2); }
/** UIKit's usual keyboard slide, passed as the third argument in inset mode. */
const KB_ANIM_MS = 250;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const IOS_APP_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const PHONE = { W: 393, H: 852, DPR: 3, KB: 336, insets: { top: 59, bottom: 34, left: 0, right: 0 } };
const DESKTOP = { W: 1440, H: 900 };
const BREACHED = 'galatasaray1905';
const BREACHED_HASH = crypto.createHash('sha1').update(BREACHED).digest('hex').toUpperCase();

const ago = (ms) => new Date(Date.now() - ms).toISOString();
const D = 86400000;

/* ---------- mock answers on top of perf/mockBackend.cjs ---------- */
const SERVER = mock.SERVERS[1];
const MEMBERS = [mock.ME, ...mock.FRIENDS.slice(0, 30)].map((u, i) => ({
  userId: u.id, username: u.username, displayName: u.displayName, nickname: null, avatarUrl: null,
  roleIds: [], isOwner: i === 0, joinedAt: '2025-03-01T10:00:00.000Z',
}));

function securityOverview() {
  return {
    ready: true,
    prefs: { newDevice: true, failedAttempts: true, channel: 'both' },
    account: { createdAt: '2025-10-12T09:00:00.000Z', emailVerifiedAt: '2025-10-12T09:05:00.000Z', hasPassword: true, passwordChangedAt: ago(90 * D) },
    twoFactor: { method: 'totp', totpAvailable: true, totpEnabled: false, enabledAt: null, recoveryLeft: 0, emailOn: false, adminRequired: false },
    providers: { google: { linked: false, available: true }, apple: { linked: false, available: true } },
    trusted: { ready: true, currentAvailable: true, current: false, devices: [] },
  };
}

function extraApi(p) {
  if (/\/auth\/security\/overview$/.test(p)) return securityOverview();
  if (/\/auth\/sessions$/.test(p)) return { sessions: [{ id: 's-cur', device: 'Descall iPhone', userAgent: IOS_APP_UA, ip: '85.105.12.34', place: { country: 'TR', city: 'İzmir' }, createdAt: ago(5 * D), lastActiveAt: ago(60000), current: true, method: 'password' }] };
  if (/\/auth\/2fa\/status$/.test(p)) return { method: 'totp', totpAvailable: true, totpEnabled: false, recoveryLeft: 0, emailAvailable: true, adminRequired: false, hasPassword: true };
  if (/\/auth\/passkeys\/config$/.test(p)) return { enabled: true, ready: true, rpId: '127.0.0.1', android: false };
  if (/\/auth\/passkeys\/center$/.test(p)) return { passkeys: [], summary: { score: { value: 60, level: 'ok', methods: 1, checks: [] }, mix: { total: 0 } }, alerts: [], max: 20 };
  if (/\/friends\/blocked$/.test(p)) return { blocked: [] };
  if (p.endsWith(`/api/servers/${SERVER.id}/members`)) return { members: MEMBERS };
  if (p.endsWith(`/api/servers/${SERVER.id}/roles`)) return { roles: SERVER.roles };
  // Yönetici Paneli > Ajan (agentApi.js): switched on, a key, some budget left.
  if (/\/admin\/agent\/status$/.test(p)) return { ready: true, enabled: true, keyConfigured: true, tablesMissing: false, spentUsd: 1.42, budgetUsd: 20, owner: true, model: 'claude', scopes: {} };
  if (/\/admin\/agent\/threads$/.test(p)) return { threads: [] };
  if (/\/admin\/agent\/(prompts|tasks)$/.test(p)) return { prompts: [], tasks: [] };
  if (/\/admin\/agent\/plans$/.test(p)) return { plans: [], items: [] };
  return undefined;
}

/* ---------- browser helpers ---------- */
function installNativeShell(platform) {
  window.CapacitorCustomPlatform = { name: platform };
  window.Capacitor = {
    getPlatform: () => platform,
    isNativePlatform: () => true,
    PluginHeaders: [],
    nativePromise() { return Promise.reject(new Error('not implemented')); },
    nativeCallback() { return String(Math.random()); },
  };
}

let browser;
let base;
const manifest = { ref: process.env.SHOTS_REF || '', sha: process.env.SHOTS_SHA || '', at: new Date().toISOString(), keyboardArg: KB_MODE, scenes: {} };

async function routeCtx(ctx) {
  await ctx.route('**/*', async (r) => {
    const req = r.request();
    const url = req.url();
    if (/^(data|blob):/.test(url)) return r.continue();
    if (!url.startsWith(base)) return r.abort();
    const p = new URL(url).pathname;
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (req.resourceType() !== 'document') {
      if (p === '/api/public-pages/live') return json(200, { servers: [], platform: { online: 87, joinedToday: 31, countries: ['TR'] }, builtAt: new Date().toISOString() });
      if (/\/auth\/identify$/.test(p)) return json(200, { status: 'new' });
      const range = p.match(/\/auth\/password\/range\/([0-9A-Fa-f]{5})$/);
      if (range) {
        const text = range[1].toUpperCase() === BREACHED_HASH.slice(0, 5) ? `${BREACHED_HASH.slice(5)}:48312\n${'A'.repeat(35)}:2` : `${'B'.repeat(35)}:7`;
        return r.fulfill({ status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: text });
      }
      if (/\/auth\/username\/ideas$/.test(p)) {
        let body = {};
        try { body = JSON.parse(req.postData() || '{}'); } catch { /* ignore */ }
        return json(200, { free: (body.candidates || []).slice(0, 4) });
      }
      if (/\/auth\/username\/check$/.test(p)) return json(200, { available: true });
      if (/\/auth\/google\/config$/.test(p)) return json(200, { clientId: '' });
      if (/\/api\/analytics\/collect$/.test(p)) return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' }, body: '' });
    }
    return r.continue();
  });
}

async function newPhone({ signedIn = true, me = mock.ME } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: PHONE.W, height: PHONE.H }, screen: { width: PHONE.W, height: PHONE.H }, deviceScaleFactor: PHONE.DPR,
    isMobile: true, hasTouch: true, userAgent: IOS_APP_UA, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark',
  });
  await routeCtx(ctx);
  await ctx.addInitScript(installNativeShell, 'ios');
  await ctx.addInitScript(([api, me, signedIn]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    localStorage.setItem('descall_language', 'tr');
    localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
    localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
    if (signedIn) {
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
    }
  }, [base, me, signedIn]);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: PHONE.insets }).catch(() => {});
  return { ctx, page, cdp, errors: watchErrors(page) };
}

async function newDesktop({ me = mock.ME } = {}) {
  const ctx = await browser.newContext({ viewport: { width: DESKTOP.W, height: DESKTOP.H }, deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark' });
  await routeCtx(ctx);
  await ctx.addInitScript(([api, me]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    localStorage.setItem('descall_language', 'tr');
    localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
    localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
    localStorage.setItem('descall_token', 'e2e.fake.token');
    localStorage.setItem('descall_user', JSON.stringify(me));
  }, [base, me]);
  const page = await ctx.newPage();
  return { ctx, page, errors: watchErrors(page) };
}

function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => { const m = String(e.message || e); if (!/plugin is not implemented/.test(m)) errors.push(m.slice(0, 300)); });
  return errors;
}

async function waitFor(page, fn, arg, { timeout = 20000, step = 150 } = {}) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await page.evaluate(fn, arg).catch(() => false)) return true;
    await sleep(step);
  }
  return false;
}

const noSplash = (page) => waitFor(page, () => !document.querySelector('#boot-splash, .boot-splash, [data-boot-splash]'), null, { timeout: 20000 });

/** Point of the first visible element matching sel whose label/text matches re. */
function pointOf(page, sel, re = '.') {
  return page.evaluate(([sel, re]) => {
    const e = [...document.querySelectorAll(sel)].find((x) => {
      const b = x.getBoundingClientRect();
      return b.width > 0 && b.height > 0 && b.bottom > 0 && b.top < innerHeight && new RegExp(re).test(`${x.getAttribute('aria-label') || ''} ${x.textContent}`);
    });
    if (!e) return null;
    const b = e.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }, [sel, re]);
}

async function tap(page, sel, re) {
  const pt = await pointOf(page, sel, re);
  if (pt) await page.touchscreen.tap(pt.x, pt.y);
  return Boolean(pt);
}

/**
 * The keyboard simulation for the whole run (see the header). auto is settled once, before
 * the scenes, on the signed-in phone app: some screens (the admin panel) never load the hook
 * that defines __descallNativeKeyboard, but WebKit's resize behaviour belongs to the app
 * build, not to the screen.
 */
let kbMode = KB_MODE === 'auto' ? null : KB_MODE;
async function resolveKeyboardMode() {
  if (kbMode) return;
  const { ctx, page } = await newPhone();
  let arity = -1;
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, () => typeof window.__descallNativeKeyboard === 'function', null, { timeout: 30000 });
    arity = await page.evaluate(() => (typeof window.__descallNativeKeyboard === 'function' ? window.__descallNativeKeyboard.length : -1)).catch(() => -1);
  } catch { /* falls back to shrink */ } finally {
    await ctx.close().catch(() => {});
  }
  kbMode = arity >= 3 ? 'inset' : 'shrink';
  manifest.keyboardProbe = `__descallNativeKeyboard parameters: ${arity < 0 ? 'not found' : arity}`;
  console.log(`[shots] keyboard simulation: ${kbMode} (${manifest.keyboardProbe})`);
}
async function keyboardMode() {
  if (!kbMode) await resolveKeyboardMode();
  manifest.keyboard = kbMode;
  return kbMode;
}

async function keyboardOpen(page, focusSel) {
  if (focusSel) await page.focus(focusSel).catch(() => {});
  const mode = await keyboardMode();
  if (mode === 'inset') {
    // Swift-driven keyboard: the web view keeps its full height, only the inset is reported.
    await page.evaluate(([kb, h, ms]) => window.__descallNativeKeyboard?.(kb, h, ms), [PHONE.KB, PHONE.H, KB_ANIM_MS]);
    await sleep(900);
    return mode;
  }
  await page.evaluate(([kb, h]) => window.__descallNativeKeyboard?.(kb, h), [PHONE.KB, PHONE.H]);
  await sleep(60);
  await page.setViewportSize({ width: PHONE.W, height: PHONE.H - PHONE.KB });
  await page.evaluate(([kb, h]) => window.__descallNativeKeyboard?.(kb, h), [PHONE.KB, PHONE.H]);
  await sleep(800);
  return mode;
}

async function keyboardClose(page) {
  const mode = await keyboardMode();
  await page.evaluate(() => document.activeElement?.blur());
  if (mode === 'inset') {
    await page.evaluate(([h, ms]) => window.__descallNativeKeyboard?.(0, h, ms), [PHONE.H, KB_ANIM_MS]);
    await sleep(900);
    return;
  }
  await page.evaluate((h) => window.__descallNativeKeyboard?.(0, h), PHONE.H);
  await page.setViewportSize({ width: PHONE.W, height: PHONE.H });
  await sleep(900);
}

/**
 * A full-phone picture with the keyboard drawn in, composed on a separate tiny page.
 * shrink: the page is PHONE.H - KB tall while the keyboard is "up", so the grey keyboard
 * block goes under it. inset: the page stays PHONE.H tall and the keys would cover its
 * bottom KB points, so the block is painted over that part.
 */
async function shotWithKeyboard(page, file) {
  const inset = (await keyboardMode()) === 'inset';
  const buf = await page.screenshot();
  const b64 = buf.toString('base64');
  const comp = await browser.newPage({ viewport: { width: PHONE.W, height: PHONE.H }, deviceScaleFactor: PHONE.DPR });
  const keys = `<div style="${inset ? 'position:absolute;left:0;right:0;bottom:0;' : ''}height:${PHONE.KB}px;background:linear-gradient(#3a3b40,#2b2c30);display:flex;align-items:center;justify-content:center;color:#9a9ba3;font:600 15px -apple-system,system-ui,sans-serif;letter-spacing:.04em">simulated keyboard ${PHONE.KB} pt</div>`;
  await comp.setContent(`<html><body style="margin:0;background:#000;width:${PHONE.W}px;height:${PHONE.H}px;overflow:hidden;position:relative">
    <img src="data:image/png;base64,${b64}" style="display:block;width:${PHONE.W}px;height:${inset ? PHONE.H : PHONE.H - PHONE.KB}px">
    ${keys}
  </body></html>`);
  await comp.waitForTimeout(150);
  await comp.screenshot({ path: file });
  await comp.close();
}

/* ---------- scene bookkeeping ---------- */
function sceneRec(name) {
  const rec = { files: [], notes: [], ok: true };
  manifest.scenes[name] = rec;
  return {
    rec,
    name,
    file: (n, desc) => { const f = path.join(OUT, `${name}-${n}.png`); rec.files.push({ file: path.basename(f), desc }); return f; },
    note: (msg) => { rec.notes.push(msg); console.log(`  [${name}] ${msg}`); },
    miss: (msg) => { rec.ok = false; rec.notes.push(`MISSING: ${msg}`); console.log(`  [${name}] MISSING: ${msg}`); },
    /** Selectors whose box / text go into every shot's facts (set per scene). */
    watch: [],
    /** Screenshot (kb: with the simulated keyboard drawn in) plus what is on screen, in words. */
    async shot(page, n, desc, { fullPage = false, kb = false, aboveKeyboard = false } = {}) {
      const f = path.join(OUT, `${name}-${n}.png`);
      const facts = await screenFacts(page, this.watch);
      if (kb) await shotWithKeyboard(page, f);
      // The part of the web view the keys leave visible (inset mode: the top H - KB points).
      else if (aboveKeyboard && (await keyboardMode()) === 'inset') await page.screenshot({ path: f, clip: { x: 0, y: 0, width: PHONE.W, height: PHONE.H - PHONE.KB } });
      else await page.screenshot({ path: f, fullPage });
      rec.files.push({ file: path.basename(f), desc, facts });
    },
  };
}

/** What a shot shows, in words: overlays with their buttons, headings, focus, watched boxes. */
function screenFacts(page, watch) {
  return page.evaluate((watch) => {
    const W = innerWidth; const H = innerHeight;
    const vis = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return b.width > 0 && b.height > 0 && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05 ? b : null; };
    const box = (b) => `${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)}${b.bottom > H + 1 || b.top < -1 || b.right > W + 1 || b.left < -1 ? ' (partly off-screen)' : ''}`;
    const txt = (e, n = 60) => (e.getAttribute('aria-label') || e.innerText || e.value || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const out = { vp: `${W}x${H}`, html: document.documentElement.className.split(/\s+/).filter((c) => /glass|native|kb-|mobile|theme|tabbar/.test(c)).join(' ') };
    out.headings = [...document.querySelectorAll('h1, h2, h3, [role="heading"]')].filter(vis).map((e) => txt(e, 50)).filter(Boolean).slice(0, 6);
    out.overlays = [...document.querySelectorAll('[role="dialog"], [role="menu"], [role="alertdialog"], .svh-menu, .server-dropdown, .gs-sheet, .modal, .s4s-modal')]
      .filter((e) => vis(e) && !e.parentElement?.closest('[role="dialog"], [role="menu"], .svh-menu'))
      .map((e) => ({ el: `${e.tagName.toLowerCase()}.${[...e.classList].slice(0, 2).join('.')}`, box: box(e.getBoundingClientRect()), buttons: [...e.querySelectorAll('button, [role="menuitem"]')].filter(vis).map((b) => `${txt(b, 28)}${b.disabled || b.getAttribute('aria-disabled') === 'true' ? ' (disabled)' : ''} @${box(b.getBoundingClientRect())}`).slice(0, 14) }))
      .slice(0, 4);
    const a = document.activeElement;
    out.focus = a && a !== document.body ? `${a.tagName.toLowerCase()}${a.id ? '#' + a.id : ''}.${[...a.classList].slice(0, 2).join('.')}` : null;
    out.watch = {};
    for (const sel of watch) {
      const els = [...document.querySelectorAll(sel)].filter(vis);
      out.watch[sel] = els.length ? els.slice(0, 2).map((e) => `${box(e.getBoundingClientRect())} "${txt(e, 70)}"`) : 'not visible';
    }
    return out;
  }, watch).catch((e) => ({ error: String(e).slice(0, 200) }));
}

/** Classes on <html> and a few visible landmarks, for a debug note when a step fails. */
async function domHint(page) {
  return page.evaluate(() => {
    const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
    const cls = new Map();
    for (const e of document.querySelectorAll('body *')) {
      if (!vis(e)) continue;
      for (const c of e.classList) if (c.length > 3 && !/^(css-|sc-)/.test(c)) cls.set(c, (cls.get(c) || 0) + 1);
    }
    return {
      url: location.pathname,
      html: document.documentElement.className,
      testids: [...document.querySelectorAll('[data-testid]')].filter(vis).map((e) => e.dataset.testid).slice(0, 40),
      classes: [...cls.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([c]) => c),
      buttons: [...document.querySelectorAll('button, [role="tab"]')].filter(vis).map((e) => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 30)).filter(Boolean).slice(0, 40),
    };
  }).catch((e) => ({ error: String(e) }));
}

async function openDmPhone(page) {
  await waitFor(page, () => document.querySelectorAll('.dm-item, .conv-row').length > 0 && !document.getElementById('boot-splash'), null, { timeout: 45000 });
  for (let attempt = 0; attempt < 6; attempt++) {
    await page.evaluate(() => { const el = [...document.querySelectorAll('.dm-item')].find((e) => e.getBoundingClientRect().width > 0); el?.click(); });
    const ok = await waitFor(page, () => {
      const r = document.querySelector('.composer-input')?.getBoundingClientRect();
      return document.querySelectorAll('.message-bubble[data-message-id]').length > 5 && r && r.width > 0 && r.bottom <= innerHeight;
    }, null, { timeout: 6000 });
    if (ok) { await sleep(1000); return true; }
  }
  return false;
}

/* ---------- scenes ---------- */
const SCENES = {};

// 1. Sign-up card on the phone, scrolled to the bottom: terms box, the "sıfır tolerans"
//    note and the bottom button; then the Şifresiz tab of the password fix panel.
SCENES['signup-phone'] = async (s) => {
  s.watch = ['.asu-card', '.asu-title h2', '.legal-consent', '.legal-consent-note', '.asu-sticky', '.asu-sticky .asu-btn', '#asu-fix-tab-passwordless', '#asu-fix-panel', '.asu-pfoot'];
  const { ctx, page, errors } = await newPhone({ signedIn: false });
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await noSplash(page);
    const card = await waitFor(page, () => Boolean(document.querySelector('.asu-card #asu-identifier')), null, { timeout: 30000 });
    if (!card) { s.miss('sign-in card'); s.note(JSON.stringify(await domHint(page))); await s.shot(page, '0-start', 'what the signed-out app shows'); return; }
    await sleep(600);
    await s.shot(page, '0-start', 'signed-out start card (iPhone app)');
    await page.fill('#asu-identifier', 'demir.kaya@gmail.com');
    await page.locator('.asu-card button[type=submit]').first().click();
    const reg = await waitFor(page, () => Boolean(document.querySelector('.asu-card[data-step="register"]')), null, { timeout: 12000 });
    if (!reg) { s.miss('register step'); s.note(JSON.stringify(await domHint(page))); return; }
    await page.fill('#asu-username', 'demirkaya').catch(() => {});
    await page.evaluate(() => document.activeElement?.blur());
    await sleep(700);
    await s.shot(page, '1-top', '"Hesabını oluştur" card, top');
    const toBottom = () => page.evaluate(() => {
      for (const e of document.querySelectorAll('*')) {
        if (e.scrollHeight > e.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)) e.scrollTop = e.scrollHeight;
      }
      window.scrollTo(0, document.documentElement.scrollHeight);
      document.querySelector('.asu-card .asu-sticky')?.scrollIntoView({ block: 'end' });
    });
    await toBottom();
    await sleep(600);
    await s.shot(page, '2-bottom', 'scrolled to the bottom: terms box, zero-tolerance note, "Hesabımı aç" button');
    // Terms ticked.
    await page.locator('label[for="asu-terms"]').click({ position: { x: 4, y: 6 } }).catch(() => {});
    if (!(await page.isChecked('#asu-terms').catch(() => true))) await page.check('#asu-terms', { force: true }).catch(() => {});
    await toBottom();
    await sleep(400);
    await s.shot(page, '3-bottom-terms-ticked', 'same, terms box ticked');
    // Breached password -> fix panel -> Şifresiz tab.
    await page.fill('#asu-password', BREACHED).catch(() => {});
    const fix = await waitFor(page, () => Boolean(document.querySelector('#asu-fix-tab-passwordless')), null, { timeout: 10000 });
    if (!fix) { s.miss('password fix panel (Şifresiz tab)'); return; }
    await page.evaluate(() => document.activeElement?.blur());
    await page.locator('#asu-fix-tab-passwordless').click().catch(() => {});
    await sleep(700);
    await page.locator('#asu-fix-panel').scrollIntoViewIfNeeded().catch(() => {});
    await sleep(300);
    await s.shot(page, '4-passwordless-tab', 'Şifresiz tab of the password fix panel');
    await toBottom();
    await sleep(500);
    await s.shot(page, '5-passwordless-bottom', 'Şifresiz tab selected, scrolled to the bottom (terms, note, button area)');
    await s.shot(page, '6-passwordless-full', 'Şifresiz tab, full page', { fullPage: true });
  } finally {
    if (errors.length) s.note(`page errors: ${errors.slice(0, 3).join(' | ')}`);
    await ctx.close();
  }
};

// 2. Settings > Hesabım (iPhone app): Apple "Bağla" row and the link dialog (İptal / Devam).
SCENES['apple-link-dialog-phone'] = async (s) => {
  s.watch = ['[data-testid="s4-provider-apple"]', '[data-testid="s4-link-apple"]', '[data-testid="s4s-link-dialog"]', '[data-testid="s4s-link-dialog"] input', '.s4s-dlg-ft', '.s4s-dlg-ft button'];
  Object.assign(mock.ME, { email: 'demir@example.com', emailVerified: true, createdAt: '2025-10-12T09:00:00.000Z' });
  const { ctx, page, errors } = await newPhone();
  try {
    let found = false;
    for (const [route, nav, root] of [['/settings/overview', 'overview', 's4a-root'], ['/settings/security', 'security', 's4s-root']]) {
      await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await noSplash(page);
      await sleep(1500);
      if (!(await page.locator(`[data-testid="${root}"]`).isVisible().catch(() => false))) {
        await page.locator(`[data-nav="${nav}"]`).first().click({ timeout: 8000 }).catch(() => {});
        await sleep(1200);
      }
      found = await waitFor(page, () => Boolean(document.querySelector('[data-testid="s4-link-apple"]')), null, { timeout: 10000 });
      if (found) { s.note(`Apple row on ${route}`); break; }
      s.note(`no Apple "Bağla" on ${route}: ${JSON.stringify(await domHint(page))}`);
      await s.shot(page, `debug-${nav}`, `what ${route} shows (no Apple link button)`);
    }
    if (!found) { s.miss('Apple Bağla button'); return; }
    await page.locator('[data-testid="s4-provider-apple"]').scrollIntoViewIfNeeded().catch(() => {});
    await page.evaluate(() => document.querySelector('[data-testid="s4-provider-apple"]')?.scrollIntoView({ block: 'center' }));
    await sleep(500);
    await s.shot(page, '1-row', 'Google / Apple rows with the Apple "Bağla" button');
    await page.locator('[data-testid="s4-link-apple"]').click();
    const dlg = await waitFor(page, () => Boolean(document.querySelector('[data-testid="s4s-link-dialog"]')), null, { timeout: 8000 });
    if (!dlg) { s.miss('link dialog'); return; }
    await sleep(900);
    await s.shot(page, '2-dialog', '"Apple bağla" dialog open, İptal / Devam');
    const input = page.locator('[data-testid="s4s-link-dialog"] input').first();
    if (await input.count()) {
      await input.fill('ornek-sifre-123').catch(() => {});
      await sleep(300);
      await keyboardOpen(page, '[data-testid="s4s-link-dialog"] input');
      await s.shot(page, '3-dialog-keyboard', 'dialog with the password typed and the keyboard up', { kb: true });
      await keyboardClose(page);
      await s.shot(page, '4-dialog-filled', 'dialog with the password typed, keyboard down (Devam enabled)');
    } else s.note('dialog has no input (step-up not needed)');
  } finally {
    if (errors.length) s.note(`page errors: ${errors.slice(0, 3).join(' | ')}`);
    await ctx.close();
  }
};

// 3a. Desktop: right-click on a server row in the servers list.
SCENES['server-menu-desktop'] = async (s) => {
  s.watch = ['.server-list-item'];
  const { ctx, page, errors } = await newDesktop();
  try {
    await page.goto(`${base}/servers`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await noSplash(page);
    let ok = await waitFor(page, () => [...document.querySelectorAll('.server-list-item')].some((e) => e.getBoundingClientRect().width > 0), null, { timeout: 25000 });
    if (!ok) {
      await page.locator('[aria-label="Sunucular"], [data-view="servers"]').first().click({ timeout: 4000 }).catch(() => {});
      ok = await waitFor(page, () => [...document.querySelectorAll('.server-list-item')].some((e) => e.getBoundingClientRect().width > 0), null, { timeout: 10000 });
    }
    if (!ok) { s.miss('server list rows'); s.note(JSON.stringify(await domHint(page))); await s.shot(page, 'debug', 'what /servers shows'); return; }
    await sleep(800);
    await s.shot(page, '1-list', 'servers list');
    const pt = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.server-list-item')].filter((e) => e.getBoundingClientRect().width > 0);
      const e = rows[Math.min(2, rows.length - 1)];
      const b = e.getBoundingClientRect();
      return { x: b.left + Math.min(120, b.width / 2), y: b.top + b.height / 2 };
    });
    await page.mouse.move(pt.x, pt.y);
    await page.mouse.click(pt.x, pt.y, { button: 'right' });
    await sleep(700);
    const menu = await page.evaluate(() => Boolean([...document.querySelectorAll('[role="menu"], .server-dropdown, .svh-menu')].find((e) => e.getBoundingClientRect().width > 4)));
    if (!menu) s.miss('context menu after right-click');
    await s.shot(page, '2-menu', 'right-click on the 3rd server row: context menu');
    // A row near the bottom of the window too.
    await page.keyboard.press('Escape');
    await sleep(400);
    await page.keyboard.press('Escape');
    await sleep(500);
    const low = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.server-list-item')].filter((e) => {
        const b = e.getBoundingClientRect();
        if (!(b.width > 0 && b.bottom < innerHeight - 4)) return false;
        const hit = document.elementFromPoint(b.left + Math.min(120, b.width / 2), b.top + b.height / 2);
        return Boolean(hit && e.contains(hit));
      });
      const e = rows[rows.length - 1];
      if (!e) return null;
      const b = e.getBoundingClientRect();
      return { x: b.left + Math.min(120, b.width / 2), y: b.top + b.height / 2 };
    });
    if (low) {
      await page.mouse.click(low.x, low.y, { button: 'right' });
      await sleep(700);
      const up = await page.evaluate(() => Boolean([...document.querySelectorAll('[role="menu"], .server-dropdown, .server-channel-menu')].find((e) => e.getBoundingClientRect().width > 4)));
      if (!up) s.miss(`no menu after right-click on the lowest row (${Math.round(low.x)},${Math.round(low.y)})`);
      await s.shot(page, '3-menu-low', 'right-click on the lowest visible server row: menu placement near the bottom edge');
    }
  } finally {
    if (errors.length) s.note(`page errors: ${errors.slice(0, 3).join(' | ')}`);
    await ctx.close();
  }
};

// 3b. Phone: long-press on a server row.
SCENES['server-menu-phone'] = async (s) => {
  s.watch = ['.svh-menu', '.server-list-item'];
  const { ctx, page, cdp, errors } = await newPhone();
  try {
    await page.goto(`${base}/servers`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await noSplash(page);
    let ok = await waitFor(page, () => [...document.querySelectorAll('.server-list-item')].some((e) => e.getBoundingClientRect().width > 0), null, { timeout: 20000 });
    if (!ok) {
      await tap(page, '.g-tab, .g-tabbar button', 'Sunucu');
      ok = await waitFor(page, () => [...document.querySelectorAll('.server-list-item')].some((e) => e.getBoundingClientRect().width > 0), null, { timeout: 10000 });
    }
    if (!ok) { s.miss('server list rows'); s.note(JSON.stringify(await domHint(page))); await s.shot(page, 'debug', 'what the phone shows'); return; }
    await sleep(900);
    await s.shot(page, '1-list', 'servers list (iPhone app)');
    const pt = await pointOf(page, '.server-list-item');
    const all = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.server-list-item')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.top > 120 && b.bottom < innerHeight - 120; });
      const e = rows[Math.min(2, rows.length - 1)];
      if (!e) return null;
      const b = e.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    });
    const at = all || pt;
    const menuUp = () => page.evaluate(() => Boolean([...document.querySelectorAll('[role="menu"], .server-dropdown, .svh-menu')].find((e) => e.getBoundingClientRect().width > 4)));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] });
    await sleep(900);
    s.note(`menu while the finger is still down: ${await menuUp()}`);
    await s.shot(page, '2-longpress-holding', 'long-press on a server row, finger still down (0.9 s)');
    const holding = await menuUp();
    if (!holding) s.miss('menu while holding the long-press');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(900);
    s.note(`menu still open after the finger lifts (touchend): ${await menuUp()}`);
    await s.shot(page, '3-after-release', 'after the finger lifts (touchend; Chrome then sends a tap/click at that point)');
    // Same long-press released with touchcancel (no tap/click at the release point), to tell a
    // menu that closes on its own from one closed by the emulated release tap.
    if (!(await menuUp())) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] });
      await sleep(900);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await sleep(900);
      s.note(`menu open after a long-press released with touchcancel (no click): ${await menuUp()}`);
      await s.shot(page, '4-after-release-no-click', 'long-press released with touchcancel (no click at the release point)');
    }
  } finally {
    if (errors.length) s.note(`page errors: ${errors.slice(0, 3).join(' | ')}`);
    await ctx.close();
  }
};

// 4. DM chat on the phone: at rest, keyboard up (composer focused), keyboard closed.
SCENES['chat-phone-keyboard'] = async (s) => {
  s.watch = ['.composer-container', '.composer-input', '.messages-container', '.g-tabbar'];
  const { ctx, page, errors } = await newPhone();
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    if (!(await openDmPhone(page))) { s.miss('DM chat'); s.note(JSON.stringify(await domHint(page))); await s.shot(page, 'debug', 'what the phone shows'); return; }
    await s.shot(page, '1-rest', 'DM chat, keyboard down');
    await page.locator('.composer-input').first().click().catch(() => {});
    await keyboardOpen(page, '.composer-input');
    await page.keyboard.type('Akşam 9 gibi giriyorum', { delay: 10 }).catch(() => {});
    await sleep(500);
    await s.shot(page, '2-keyboard-open', 'composer focused, text typed, simulated keyboard up', { kb: true });
    await s.shot(page, '2b-keyboard-open-viewport', 'same, only the visible web view above the keyboard', { aboveKeyboard: true });
    await keyboardClose(page);
    await s.shot(page, '3-keyboard-closed', 'after the keyboard closes');
  } finally {
    if (errors.length) s.note(`page errors: ${errors.slice(0, 3).join(' | ')}`);
    await ctx.close();
  }
};

// 5. Yönetici Paneli > Ajan on the phone, keyboard up then down.
SCENES['admin-agent-phone'] = async (s) => {
  s.watch = ['.adm-topbar', '.ago-chat', '.ago-chat textarea', '.ago-chat-list', '.ago-right'];
  const saved = { ...mock.ME };
  Object.assign(mock.ME, { is_admin: true, isAdmin: true, username: 'admin' });
  const { ctx, page, errors } = await newPhone({ me: { ...mock.ME } });
  try {
    await page.goto(`${base}/admin/panel`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await noSplash(page);
    const adm = await waitFor(page, () => Boolean(document.querySelector('.adm')), null, { timeout: 30000 });
    if (!adm) { s.miss('admin panel'); s.note(JSON.stringify(await domHint(page))); await s.shot(page, 'debug', 'what /admin/panel shows'); return; }
    await sleep(800);
    const menuBtn = page.locator('.adm-topbar .adm-icon-btn').first();
    if (await menuBtn.isVisible().catch(() => false)) { await menuBtn.click().catch(() => {}); await sleep(600); }
    await page.locator('.adm-nav-item[data-tab="agent"]:visible').first().click({ timeout: 10000 }).catch(() => {});
    const chat = await waitFor(page, () => Boolean([...document.querySelectorAll('.ago-chat textarea, .ago textarea, textarea')].find((e) => e.getBoundingClientRect().width > 0)), null, { timeout: 15000 });
    await sleep(1000);
    if (!chat) { s.miss('Ajan chat box'); s.note(JSON.stringify(await domHint(page))); await s.shot(page, 'debug', 'what Ajan shows'); return; }
    await s.shot(page, '1-rest', 'Ajan screen, keyboard down');
    const sel = '.ago-chat textarea';
    await page.locator(sel).first().click().catch(() => {});
    await keyboardOpen(page, sel);
    await page.keyboard.type('Bugün kaç yeni kayıt var?', { delay: 10 }).catch(() => {});
    await sleep(500);
    await s.shot(page, '2-keyboard-open', 'Ajan chat box focused, simulated keyboard up', { kb: true });
    await s.shot(page, '2b-keyboard-open-viewport', 'same, only the visible web view above the keyboard', { aboveKeyboard: true });
    await keyboardClose(page);
    await s.shot(page, '3-keyboard-closed', 'after the keyboard closes');
  } finally {
    if (errors.length) s.note(`page errors: ${errors.slice(0, 3).join(' | ')}`);
    await ctx.close();
    for (const k of Object.keys(mock.ME)) delete mock.ME[k];
    Object.assign(mock.ME, saved);
  }
};

/**
 * Animated GIF from PNG frames (base64), no dependency: a page decodes and scales each frame
 * on a canvas, then a small encoder in the page (one 256-colour palette built from all
 * frames, LZW) writes the GIF89a. Played at `delayCs` hundredths of a second per frame; the
 * first and last frame hold 0.6 s so the loop reads.
 */
async function makeGif(framesB64, file, { width = PHONE.W, height = PHONE.H, delayCs = 12 } = {}) {
  const page = await browser.newPage({ viewport: { width: 200, height: 200 }, deviceScaleFactor: 1 });
  try {
    const b64 = await page.evaluate(async ([frames, W, H, delay]) => {
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const cx = cv.getContext('2d', { willReadFrequently: true });
      cx.imageSmoothingQuality = 'high';
      const pix = [];
      for (const f of frames) {
        const img = new Image();
        img.src = `data:image/png;base64,${f}`;
        await img.decode();
        cx.drawImage(img, 0, 0, W, H);
        pix.push(cx.getImageData(0, 0, W, H).data);
      }
      // Palette: the 256 most used 15-bit colours (averaged), nearest-colour cache per key.
      const cnt = new Uint32Array(32768); const sr = new Float64Array(32768); const sg = new Float64Array(32768); const sb = new Float64Array(32768);
      for (const d of pix) for (let i = 0; i < d.length; i += 4) { const k = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3); cnt[k]++; sr[k] += d[i]; sg[k] += d[i + 1]; sb[k] += d[i + 2]; }
      const keys = [...cnt.keys()].filter((k) => cnt[k]).sort((a, b) => cnt[b] - cnt[a]).slice(0, 256);
      const pal = keys.map((k) => [Math.round(sr[k] / cnt[k]), Math.round(sg[k] / cnt[k]), Math.round(sb[k] / cnt[k])]);
      while (pal.length < 256) pal.push([0, 0, 0]);
      const near = new Int16Array(32768).fill(-1);
      const idxOf = (r, g, b) => {
        const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        if (near[k] >= 0) return near[k];
        let best = 0; let bd = Infinity;
        for (let j = 0; j < 256; j++) { const p = pal[j]; const dd = (p[0] - r) ** 2 * 3 + (p[1] - g) ** 2 * 4 + (p[2] - b) ** 2 * 2; if (dd < bd) { bd = dd; best = j; } }
        near[k] = best; return best;
      };
      const out = [];
      const u8 = (...a) => { for (const x of a) out.push(x & 255); };
      const u16 = (v) => u8(v, v >> 8);
      for (const ch of 'GIF89a') out.push(ch.charCodeAt(0));
      u16(W); u16(H); u8(0xf7, 0, 0);
      for (const p of pal) u8(p[0], p[1], p[2]);
      u8(0x21, 0xff, 11); for (const ch of 'NETSCAPE2.0') out.push(ch.charCodeAt(0)); u8(3, 1, 0, 0, 0);
      pix.forEach((d, fi) => {
        const hold = fi === 0 || fi === pix.length - 1 ? 60 : delay;
        u8(0x21, 0xf9, 4, 0x04); u16(hold); u8(0, 0);
        u8(0x2c); u16(0); u16(0); u16(W); u16(H); u8(0);
        const n = W * H; const ix = new Uint8Array(n);
        for (let i = 0, j = 0; j < n; i += 4, j++) ix[j] = idxOf(d[i], d[i + 1], d[i + 2]);
        // LZW (min code size 8), as omggif's GifWriterOutputLZWCodeStream.
        const min = 8; const clear = 256; const eoi = 257;
        let size = min + 1; let next = eoi + 1; let table = new Map();
        const bytes = []; let cur = 0; let bits = 0;
        const emit = (c) => { cur |= c << bits; bits += size; while (bits >= 8) { bytes.push(cur & 255); cur >>>= 8; bits -= 8; } };
        emit(clear);
        let code = ix[0];
        for (let i = 1; i < n; i++) {
          const k = ix[i]; const key = (code << 8) | k; const hit = table.get(key);
          if (hit !== undefined) { code = hit; continue; }
          emit(code);
          if (next === 4096) { emit(clear); next = eoi + 1; size = min + 1; table = new Map(); }
          else { if (next >= (1 << size)) size++; table.set(key, next++); }
          code = k;
        }
        emit(code); emit(eoi);
        if (bits > 0) bytes.push(cur & 255);
        u8(min);
        for (let i = 0; i < bytes.length; i += 255) { const part = bytes.slice(i, i + 255); u8(part.length); for (const x of part) out.push(x); }
        u8(0);
      });
      u8(0x3b);
      let str = ''; const a = new Uint8Array(out);
      for (let i = 0; i < a.length; i += 0x8000) str += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
      return btoa(str);
    }, [framesB64, width, height, delayCs]);
    fs.writeFileSync(file, Buffer.from(b64, 'base64'));
    return true;
  } finally {
    await page.close();
  }
}

/**
 * Frames of a transition: a CDP screencast runs while `act` happens; afterwards the newest
 * painted frame at each 60 ms tick (0..660 ms after the act) is saved as <prefix>-NN.png,
 * plus a filmstrip of all of them.
 */
async function recordTransition(page, cdp, s, prefix, desc, act, { ticks = 12, every = 60 } = {}) {
  const frames = [];
  const onFrame = (f) => {
    frames.push({ t: f.metadata && f.metadata.timestamp ? f.metadata.timestamp * 1000 : Date.now(), data: f.data });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  };
  cdp.on('Page.screencastFrame', onFrame);
  await cdp.send('Page.startScreencast', { format: 'png', maxWidth: PHONE.W * PHONE.DPR, maxHeight: PHONE.H * PHONE.DPR, everyNthFrame: 1 });
  await sleep(300);
  const t0 = Date.now();
  const samples = [];
  let sampling = true;
  const sampler = (async () => {
    while (sampling) {
      const v = await page.evaluate(() => {
        const one = (sel) => { const e = [...document.querySelectorAll(sel)].find((x) => x.getBoundingClientRect().width > 0); if (!e) return '-'; const b = e.getBoundingClientRect(); return `x${Math.round(b.left)} o${Number(getComputedStyle(e).opacity).toFixed(2)}`; };
        return { conv: Boolean(document.querySelector('.app-root.in-conversation')), composer: one('.composer-container'), row: one('.dm-item') };
      }).catch(() => null);
      if (v) samples.push({ t: Date.now() - t0, ...v });
      await sleep(25);
    }
  })();
  await act();
  await sleep(ticks * every + 500);
  sampling = false;
  await sampler;
  s.note(`${prefix} DOM samples (ms: in-conversation, composer, first list row): ${samples.filter((x, i, a) => i === 0 || JSON.stringify({ ...x, t: 0 }) !== JSON.stringify({ ...a[i - 1], t: 0 })).map((x) => `${x.t}: ${x.conv ? 'chat' : 'list'} c[${x.composer}] r[${x.row}]`).join(' | ').slice(0, 1400)}`);
  await cdp.send('Page.stopScreencast').catch(() => {});
  cdp.off('Page.screencastFrame', onFrame);
  s.note(`${prefix}: ${frames.length} screencast frames`);
  if (!frames.length) return [];
  const picked = [];
  for (let i = 0; i < ticks; i++) {
    const at = t0 + i * every;
    let f = frames[0];
    for (const x of frames) if (x.t <= at + 8) f = x;
    picked.push(f);
  }
  s.note(`${prefix} frame sizes (bytes, equal sizes = same picture): ${picked.map((f) => f.data.length).join(' ')}`);
  const files = [];
  picked.forEach((f, i) => {
    const name = `${prefix}-${String(i + 1).padStart(2, '0')}`;
    const file = s.file(name, `${desc}, +${i * every} ms`);
    fs.writeFileSync(file, Buffer.from(f.data, 'base64'));
    files.push(file);
  });
  // Filmstrip: two rows of six, each frame labelled with its time.
  const comp = await browser.newPage({ viewport: { width: 1800, height: 900 }, deviceScaleFactor: 1 });
  const cells = picked.map((f, i) => `<figure style="margin:0;display:flex;flex-direction:column;align-items:center;gap:4px">
    <img src="data:image/png;base64,${f.data}" style="width:280px;height:auto;border-radius:10px;border:1px solid #333">
    <figcaption style="color:#ddd;font:600 14px system-ui">+${i * every} ms</figcaption></figure>`).join('');
  await comp.setContent(`<html><body style="margin:0;background:#111;padding:12px;display:grid;grid-template-columns:repeat(6,280px);gap:12px">${cells}</body></html>`);
  await comp.waitForTimeout(300);
  await comp.screenshot({ path: s.file(prefix.replace(/^seq-/, 'strip-'), `${desc}: filmstrip of ${ticks} frames, ${every} ms apart`), fullPage: true });
  await comp.close();
  try {
    const gif = path.join(OUT, `${s.name}-${prefix.replace(/^seq-/, 'anim-')}.gif`);
    await makeGif(picked.map((f) => f.data), gif, { delayCs: 12 });
    s.rec.files.push({ file: path.basename(gif), desc: `${desc}: animated GIF of the ${ticks} frames (played at half speed, 120 ms per frame)` });
  } catch (e) {
    s.note(`GIF failed: ${String(e).slice(0, 200)}`);
  }
  return files;
}

// 6. Opening a chat from the list and going back with ‹ (motion frames).
SCENES['chat-transition-phone'] = async (s) => {
  const { ctx, page, cdp, errors } = await newPhone();
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const list = await waitFor(page, () => document.querySelectorAll('.dm-item').length > 0 && !document.getElementById('boot-splash'), null, { timeout: 45000 });
    if (!list) { s.miss('chat list'); s.note(JSON.stringify(await domHint(page))); return; }
    // Warm the DM once (first open loads the messages; the recorded open is the usual one).
    await openDmPhone(page);
    await page.locator('.mobile-nav-btn[data-mobile-back="1"]').first().click().catch(() => {});
    await waitFor(page, () => !document.querySelector('.app-root.in-conversation'), null, { timeout: 6000 });
    await sleep(1500);
    const row = await pointOf(page, '.dm-item');
    if (!row) { s.miss('DM row'); return; }
    await recordTransition(page, cdp, s, 'seq-open', 'open a chat from the list', () => page.touchscreen.tap(row.x, row.y));
    await sleep(800);
    const inConv = await page.evaluate(() => Boolean(document.querySelector('.app-root.in-conversation')));
    if (!inConv) { s.miss('chat did not open'); return; }
    const back = await pointOf(page, '.mobile-nav-btn[data-mobile-back="1"], .app-root.in-conversation .mobile-nav-btn');
    if (!back) { s.miss('‹ back button'); s.note(JSON.stringify(await domHint(page))); return; }
    await recordTransition(page, cdp, s, 'seq-back', 'press ‹ back to the list', () => page.touchscreen.tap(back.x, back.y));
  } finally {
    if (errors.length) s.note(`page errors: ${errors.slice(0, 3).join(' | ')}`);
    await ctx.close();
  }
};

// 7a. Desktop chat (README).
SCENES['desktop-chat'] = async (s) => {
  s.watch = ['.composer-container', '.message-bubble[data-message-id]'];
  const { ctx, page, errors } = await newDesktop();
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await noSplash(page);
    const list = await waitFor(page, () => [...document.querySelectorAll('.dm-item')].some((e) => e.getBoundingClientRect().width > 0), null, { timeout: 45000 });
    if (!list) { s.miss('DM list'); s.note(JSON.stringify(await domHint(page))); await s.shot(page, 'debug', 'what desktop shows'); return; }
    await page.evaluate(() => [...document.querySelectorAll('.dm-item')].find((e) => e.getBoundingClientRect().width > 0)?.click());
    const ok = await waitFor(page, () => document.querySelectorAll('.message-bubble[data-message-id]').length > 5, null, { timeout: 15000 });
    if (!ok) s.miss('messages');
    await sleep(1500);
    await s.shot(page, '1', 'desktop 1440x900, DM chat open');
  } finally {
    if (errors.length) s.note(`page errors: ${errors.slice(0, 3).join(' | ')}`);
    await ctx.close();
  }
};

// 7b. Phone chat list (README).
SCENES['phone-chat-list'] = async (s) => {
  s.watch = ['.dm-item', '.g-tabbar'];
  const { ctx, page, errors } = await newPhone();
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const list = await waitFor(page, () => document.querySelectorAll('.dm-item, .conv-row').length > 0 && !document.getElementById('boot-splash'), null, { timeout: 45000 });
    if (!list) { s.miss('chat list'); s.note(JSON.stringify(await domHint(page))); }
    await sleep(1500);
    await s.shot(page, '1', 'iPhone app, chat list');
  } finally {
    if (errors.length) s.note(`page errors: ${errors.slice(0, 3).join(' | ')}`);
    await ctx.close();
  }
};

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[shots] no ${DIST}/index.html`); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi });
  base = `http://127.0.0.1:${srv.port}`;
  browser = await pw.chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  manifest.browser = browser.version();
  const names = Object.keys(SCENES).filter((n) => !ONLY.length || ONLY.includes(n));
  const KB_SCENES = ['apple-link-dialog-phone', 'chat-phone-keyboard', 'admin-agent-phone'];
  if (names.some((n) => KB_SCENES.includes(n))) await keyboardMode().catch((e) => console.log(`[shots] keyboard probe failed: ${e}`));
  for (const n of names) {
    console.log(`[shots] ${n}`);
    const s = sceneRec(n);
    const t = Date.now();
    try {
      await Promise.race([SCENES[n](s), sleep(150000).then(() => { throw new Error('scene timed out (150 s)'); })]);
    } catch (e) {
      s.miss(`crashed: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' / ')}`);
    }
    s.rec.ms = Date.now() - t;
  }
  await browser.close().catch(() => {});
  srv.close();
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
  const kbUsed = manifest.keyboard ? `${manifest.keyboard} (--keyboard=${KB_MODE}${manifest.keyboardProbe ? `; ${manifest.keyboardProbe}` : ''})` : 'not used';
  const lines = [`# UI shots: ${manifest.ref} ${manifest.sha}`, '', `Chrome ${manifest.browser}, ${manifest.at}`, `Keyboard simulation: ${kbUsed}`, ''];
  for (const [n, r] of Object.entries(manifest.scenes)) {
    lines.push(`## ${n} ${r.ok ? '' : '(incomplete)'}`.trim());
    for (const f of r.files) { lines.push(`- ${f.file}: ${f.desc}`); if (f.facts) lines.push(`  facts: ${JSON.stringify(f.facts)}`); }
    for (const x of r.notes) lines.push(`- note: ${x.slice(0, 1500)}`);
    lines.push('');
  }
  fs.writeFileSync(path.join(OUT, 'INDEX.md'), lines.join('\n'));
  console.log(lines.join('\n'));
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
