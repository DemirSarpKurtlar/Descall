'use strict';

/**
 * Davet merdiveni, draft A (docs/design/invite-growth/draft-a.*): functional + visual harness.
 *
 * Reuses the desk nav harness (e2e/deskNav/run.cjs: Tauri emulation, stand-in API, Socket.IO
 * stand-in, image diff). On top of it this file answers /api/invites/* the way the server does
 * (backend/lib/referrals: real default rules, real cosmetics, a real QR of the person's link):
 * 2 active friends, a Zeynep waiting for her return (14 sa), a Mert who has not written yet (Dürt).
 * The 5th step (5 = 400) is served only while `inv.fifth` is on, the Dost badge step at 10 while
 * `inv.dost` is on, exactly as the server's rules / switched-on auto badge rules would.
 *
 * Checks (each printed "ok -" / "FAIL -"):
 *   desk (Tauri, dark): "Davet et" row in the home column with 2/3 + bar, the mini card, the row
 *   opens /friends/invite in the main area (rail + column stay, row active), both rewards, the
 *   link, share tiles, server QR, ladder 1-3-5-10-25 with done / now / next, YENİ BASAMAK on 5,
 *   Dost chip on 10, fill at the draft's 27 % of the track, "Sıradaki: 3 arkadaş", the invited
 *   list in the draft order with funnel, countdown and Dürt, rules from the server (3 lines),
 *   message editor (edit, save, kept after reload, sent text = edited body + tagged link),
 *   "Nasıl çalışır" focuses the rules, Dürt (server call, DM draft written, opens the DM),
 *   celebration on invites:milestone (Hemen tak equips every item of the step through
 *   /api/shop/equip, then closes), no page errors.
 *   nofifth: rules without the 5th step and Dost off -> ladder 1-3-10-25, no Dost chip.
 *   light: the same page on the light theme (shot).
 *   web (classic desktop, no desk nav): /friends/invite -> /friends with the ladder window
 *   (scrim, focus inside, Esc closes), the friends board footer opens it too.
 *   iphone: /friends/invite -> phone page under the tab bar, vertical ladder, QR sheet.
 *
 * Visual: built-a-desktop.png, built-a-desktop-light.png, built-a-iphone.png (+ built-a-cel.png,
 * built-a-window.png) in --out (default docs/design/invite-growth), compare-a-desktop.png /
 * compare-a-iphone.png (draft | built, the 2x drafts scaled to 1x) and compare-*-heat.png,
 * inviteladder-report.json.
 *
 * Run from frontend/ (the build is not made here):
 *   ELECTRON_BUILD=1 npx vite build --outDir dist-tauri-e2e
 *   PLAYWRIGHT_CORE=<path to playwright-core> CHROME_PATH=/usr/bin/google-chrome \
 *     node e2e/inviteLadder.e2e.cjs [--dist=dist-tauri-e2e] [--out=../docs/design/invite-growth]
 * IVL_OLDPROD=1: answers like the server before the ladder backend (no ?summary branch, no
 *   inviteeItems / inviterAge / badgeSteps) and never answers the full request: the page must
 *   still open from the summary answer (3 checks of server-only fields fail by design).
 * Env: DESCALL_E2E_PORT (5383), DESCALL_E2E_STRICT=1 (exit 1 when a check fails),
 *      DESCALL_E2E_SCENES=desk,nofifth,light,web,iphone, DESCALL_E2E_DEBUG=1.
 */

const fs = require('fs');
const path = require('path');

process.env.DESCALL_E2E_PORT = process.env.DESCALL_E2E_PORT || '5383';
const dn = require('./deskNav/run.cjs');

const FE = path.join(__dirname, '..');
const BK = path.join(FE, 'backend');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const DRAFTS = path.join(FE, '..', 'docs', 'design', 'invite-growth');
const OUT = path.resolve(FE, argv.out || process.env.DESCALL_E2E_SHOTS || DRAFTS);
const CHROME = process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '');
const STRICT = !!process.env.DESCALL_E2E_STRICT;
const DEBUG = !!process.env.DESCALL_E2E_DEBUG;
const SCENES = (process.env.DESCALL_E2E_SCENES || 'desk,nofifth,light,web,iphone').split(',').map((x) => x.trim());
const scene = (n) => SCENES.includes(n);
const { ORIGIN, IPHONE_UA, fixtures } = dn;
const log = (...a) => console.log('[inviteladder]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowMs = () => (dn.FIXED_NOW == null ? Date.now() : dn.FIXED_NOW);
const HOUR = 3600000;

// Regions of the 1440 x 900 draft (1x), end exclusive.
const REGIONS = {
  titleBar: [0, 0, 1440, 40],
  nav: [8, 40, 390, 892],
  header: [398, 40, 1430, 110],
  hero: [418, 122, 1408, 420],
  ladder: [418, 430, 1408, 634],
  lists: [418, 644, 1408, 892],
};
const REGIONS_PHONE = { top: [0, 0, 390, 120], hero: [0, 120, 390, 470], ladder: [0, 470, 390, 780] };

// ---- the server's answers ------------------------------------------------------------------
const { DEFAULT_RULES } = require(path.join(BK, 'lib/referrals/rules.js'));
const cosmetics = require(path.join(BK, 'lib/referrals/cosmetics.js'));
const QRCode = require(require.resolve('qrcode', { paths: [BK] }));
const AYSE = { id: '00000000-0000-4000-8000-000000000201', username: 'ayse.k', displayName: 'Ayşe', avatarUrl: null };
const brief = (p) => ({ id: p.id, username: p.username, displayName: p.displayName.split(' ')[0], avatarUrl: null });
const RID = (n) => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function inviteState() {
  return { fifth: true, dost: true, nudged: false, calls: [], qr: null };
}

function dashboard(inv) {
  const now = nowMs();
  const rules = JSON.parse(JSON.stringify(DEFAULT_RULES));
  if (inv.fifth) {
    rules.milestones.push({ at: 5, amount: 400, kind: 'badge', itemIds: [] });
    rules.milestones.sort((a, b) => a.at - b.at);
  }
  const count = 2;
  const list = rules.milestones.map((m) => ({
    at: m.at,
    amount: m.amount,
    kind: m.kind,
    reached: count >= m.at,
    claimed: false,
    left: Math.max(0, m.at - count),
    items: cosmetics.describe(m.itemIds),
    isNew: inv.fifth && m.at === 5,
  }));
  const next = list.find((m) => !m.reached);
  const ago = (h) => new Date(now - h * HOUR).toISOString();
  const friends = [
    // The server lists newest first; the page puts them in the draft order itself.
    { id: RID(3), user: brief(fixtures.PEOPLE.mert), online: true, channel: 'wa', signupAt: ago(22), stage: 'signup', waiting: 'message', status: 'waiting_message', why: 'first_message', countdownMs: 50 * HOUR, reward: 100, rewardPaid: false, canNudge: !inv.nudged, nudgedAt: inv.nudged ? new Date(now).toISOString() : null, legacy: false },
    { id: RID(2), user: brief(fixtures.PEOPLE.zeynep), online: true, channel: 'link', signupAt: ago(10), stage: 'message', waiting: 'return', status: 'waiting_return', why: 'next_day', countdownMs: 14 * HOUR, reward: 100, rewardPaid: false, canNudge: false, nudgedAt: null, legacy: false },
    { id: RID(1), user: AYSE, online: true, channel: 'ig', signupAt: ago(80), stage: 'paid', waiting: null, status: 'paid', why: null, countdownMs: null, reward: 100, rewardPaid: true, canNudge: false, nudgedAt: null, legacy: false },
  ];
  return {
    username: fixtures.ME.username,
    displayName: fixtures.ME.displayName,
    link: `https://descall.com/r/${fixtures.ME.username}`,
    qrSvg: inv.qr,
    paused: false,
    totals: { earned: 200, pending: 200 },
    funnel: {},
    channels: [],
    milestones: { count, next: next ? next.at : null, list },
    friends,
    anonymous: { opens: 0, byChannel: {} },
    wallet: [],
    month: { paid: 2, cap: rules.monthlyCap },
    rules: {
      version: inv.fifth ? 2 : 1,
      inviterReward: rules.inviterReward,
      inviteeReward: rules.inviteeReward,
      returnAfterHours: rules.returnAfterHours,
      returnWindowHours: rules.returnWindowHours,
      monthlyCap: rules.monthlyCap,
      requireFirstMessage: rules.requireFirstMessage,
      minInviterAgeDays: rules.minInviterAgeDays,
      sameDeviceReview: true,
    },
    inviteeItems: cosmetics.describe(rules.inviteeItemIds),
    inviterAge: { minDays: rules.minInviterAgeDays, ok: true, from: null },
    badgeSteps: inv.dost ? [{ id: 'dost', at: 10 }] : [],
    notices: [],
  };
}

function inviteApi(inv) {
  return (app) => {
    const r = (p) => new RegExp(`^(/api)?/invites${p}$`);
    app.get(r('/me'), (req, res) => {
      inv.calls.push({ kind: req.query.summary ? 'summary' : 'me' });
      const d = dashboard(inv);
      res.set('Cache-Control', 'no-store');
      if (process.env.IVL_OLDPROD) {
        const o = { ...d, rules: { ...d.rules } };
        delete o.inviteeItems; delete o.inviterAge; delete o.badgeSteps; delete o.rules.minInviterAgeDays; delete o.rules.sameDeviceReview;
        if (!req.query.summary) return; // the full request never answers
        return res.json(o);
      }
      if (req.query.summary) return res.json({ summary: true, milestones: d.milestones, badgeSteps: d.badgeSteps, rules: { version: d.rules.version, inviterReward: d.rules.inviterReward, inviteeReward: d.rules.inviteeReward } });
      return res.json(d);
    });
    app.get(r('/art/([a-z]+)(\\.svg)?'), (req, res) => {
      const key = req.path.split('/').pop().replace(/\.svg$/, '');
      const svg = cosmetics.art(key);
      if (!svg) return res.status(404).end();
      return res.type('image/svg+xml').send(svg);
    });
    app.post(r('/nudge/([^/]+)'), (req, res) => {
      const id = req.path.split('/').pop();
      inv.calls.push({ kind: 'nudge', id, body: req.body });
      if (id !== RID(3)) return res.status(409).json({ error: 'Your friend already wrote.', code: 'NUDGE_NOT_NEEDED' });
      inv.nudged = true;
      const m = fixtures.PEOPLE.mert;
      return res.json({ text: 'Mert, Descall\'da seni bekliyoruz. Bir selam yazman yeter.', friend: { id: m.id, username: m.username, displayName: m.displayName, avatarUrl: null } });
    });
    app.get(r('/welcome'), (req, res) => res.json({ welcome: null }));
    app.post(/^(\/api)?\/shop\/equip$/, (req, res) => {
      inv.calls.push({ kind: 'equip', body: req.body });
      res.json({ ok: true });
    });
  };
}

/** Halves a 2x PNG (box average), so the drafts compare with the 1x screens. */
function half(img) {
  const W = Math.floor(img.width / 2);
  const H = Math.floor(img.height / 2);
  const data = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      for (let c = 0; c < 4; c++) {
        let s = 0;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) s += img.data[((y * 2 + dy) * img.width + (x * 2 + dx)) * 4 + c];
        data[(y * W + x) * 4 + c] = Math.round(s / 4);
      }
    }
  }
  return { width: W, height: H, data };
}

// ---- main ------------------------------------------------------------------------------------
async function main() {
  if (!fs.existsSync(path.join(dn.DIST, 'index.html'))) {
    log(`FAIL no build at ${dn.DIST} (from frontend/: ELECTRON_BUILD=1 npx vite build --outDir dist-tauri-e2e)`);
    process.exit(2);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const inv = inviteState();
  inv.qr = (await QRCode.toString(`https://descall.com/r/${fixtures.ME.username}?k=qr`, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, color: { dark: '#0b0c12ff', light: '#ffffffff' } })).replace(/<\?xml[^>]*>/, '').trim();
  const b = await dn.boot({ extraApi: inviteApi(inv) });
  let pw;
  try { pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core'); } catch { pw = require('playwright'); }
  const browser = await pw.chromium.launch({ ...(CHROME && fs.existsSync(CHROME) ? { executablePath: CHROME } : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=tr-TR', '--font-render-hinting=none'] });

  const results = [];
  const harnessErrors = [];
  const visuals = {};
  const record = (id, pass, detail = '') => {
    results.push({ id, pass: Boolean(pass), detail: String(detail || '') });
    log(`${pass ? 'ok  ' : 'FAIL'} - ${id}${detail ? ` (${detail})` : ''}`);
  };
  const open = async (opts = {}) => {
    b.resetPage();
    const ctx = await dn.makeContext(browser, b, opts);
    // No "add to Home Screen" / notification permission cards over the phone page.
    await ctx.grantPermissions(['notifications'], { origin: ORIGIN }).catch(() => {});
    await ctx.addInitScript(() => { try { localStorage.setItem('descall:ios-pwa-install-dismissed', '1'); } catch { /* ignore */ } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    if (DEBUG) page.on('console', (m) => { if (m.type() === 'error') log('console', m.text().slice(0, 200)); });
    await page.addInitScript(dn.pageHelpers);
    // Clipboard and window.open are recorded (headless Chrome has no clipboard to read back).
    await page.addInitScript(() => {
      window.__copied = [];
      window.__opened = [];
      try {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied.push(String(t)); }, readText: async () => '' } });
      } catch { /* ignore */ }
      const o = window.open;
      window.open = (u, ...rest) => { window.__opened.push(String(u)); return o && /^https?:\/\/(127\.0\.0\.1|tauri\.localhost)/.test(String(u)) ? o.call(window, u, ...rest) : null; };
    });
    await page.goto(`${ORIGIN}${opts.path || '/index.html'}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const t0 = Date.now();
    let ready = false;
    while (Date.now() - t0 < 45000) {
      ready = await page.evaluate(() => !document.getElementById('boot-splash') && !!document.querySelector('.app-root') && !!window.__dn).catch(() => false);
      if (ready && b.state.unreadServedAt) break;
      await sleep(150);
    }
    if (!ready) throw new Error(`app shell did not appear (${opts.kind || 'tauri'} ${opts.theme || 'dark'})`);
    await sleep(900);
    b.sendMentions();
    await sleep(1000);
    return { ctx, page, errors };
  };
  const evalIn = (page, fn, arg) => page.evaluate(fn, arg).catch((e) => `ERR ${String(e.message).split('\n')[0]}`);
  const waitFor = async (page, fn, arg, ms = 8000) => {
    const t0 = Date.now();
    let last;
    while (Date.now() - t0 < ms) {
      last = await evalIn(page, fn, arg);
      if (last === true) return true;
      await sleep(120);
    }
    return false;
  };
  const go = async (page, url) => {
    await page.evaluate((u) => { window.history.pushState({}, '', u); window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, url);
    await sleep(900);
  };
  const shot = async (page, name) => {
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file, type: 'png' });
    return file;
  };
  /** Clicks the visible element matching `sel` with the real mouse. */
  const click = async (page, sel) => {
    const c = await evalIn(page, (s) => {
      const el = [...document.querySelectorAll(s)].find((e) => window.__dn.visible(e));
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest' });
      return window.__dn.centre(el);
    }, sel);
    if (!c || typeof c !== 'object') return false;
    await page.mouse.click(c.x, c.y);
    return true;
  };
  const compare = (name, draft, built, regions) => {
    if (!dn.hasPng()) { visuals[name] = { error: 'pngjs not available' }; return; }
    const draftFile = path.join(DRAFTS, draft);
    if (!fs.existsSync(draftFile)) { visuals[name] = { error: `no draft ${draft}` }; return; }
    let d0 = dn.readPng(draftFile);
    const b0 = dn.readPng(built);
    if (d0.width >= b0.width * 2 - 2) d0 = half(d0);
    const d = dn.diffImages(d0, b0, regions);
    dn.writePng(path.join(OUT, `compare-${name}.png`), d.side);
    dn.writePng(path.join(OUT, `compare-${name}-heat.png`), d.heat);
    visuals[name] = { draft, built: path.basename(built), regions: d.regions };
    log(`visual ${name}: ${Object.entries(d.regions).map(([k, v]) => `${k} ${v.meanDelta}%/${v.pctPixelsOff}%`).join(', ')}`);
  };
  const pageReady = (page, sel = '[data-testid="invite-ladder"] .ivl-steps, [data-testid="invite-ladder"] .ivl-vl') => waitFor(page, (s) => !!document.querySelector(s) && !document.querySelector('[data-testid="invite-ladder"] [aria-busy="true"].ivl-loading'), sel, 10000);
  const steps = (page) => evalIn(page, () => [...document.querySelectorAll('[data-testid="invite-ladder"] [data-step]')].filter((e) => window.__dn.visible(e)).map((e) => ({ at: Number(e.getAttribute('data-step')), state: e.getAttribute('data-state'), text: (e.innerText || '').replace(/\s+/g, ' ').trim() })));

  try {
    // ===== 1. desk nav (Tauri, dark) =============================================================
    if (scene('desk')) {
      const { ctx, page, errors } = await open({ kind: 'tauri', theme: 'dark' });
      await go(page, '/direct');
      const row = await waitFor(page, () => !!document.querySelector('[data-testid="dnav-invite"]'));
      const rowInfo = await evalIn(page, () => {
        const r = document.querySelector('[data-testid="dnav-invite"]');
        const mini = document.querySelector('[data-testid="dnav-invite-mini"]');
        const store = [...document.querySelectorAll('.dnav .dnav-nv')].find((e) => /Mağaza/.test(e.innerText || ''));
        return { text: (r?.innerText || '').replace(/\s+/g, ' ').trim(), afterStore: Boolean(store && r && store.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING), mini: (mini?.innerText || '').replace(/\s+/g, ' ').trim() };
      });
      record('desk:row', row && /Davet et/.test(rowInfo.text) && /2\/3/.test(rowInfo.text) && rowInfo.afterStore, JSON.stringify(rowInfo));
      record('desk:mini', /1 arkadaş kaldı/.test(rowInfo.mini) && /250/.test(rowInfo.mini), rowInfo.mini);
      await click(page, '[data-testid="dnav-invite"]');
      const ready = await pageReady(page);
      const where = await evalIn(page, () => ({
        url: location.pathname,
        inMain: Boolean(document.querySelector('[data-testid="invite-ladder"]')?.closest('.main-panel, .app-main-slot, .chat-panel-shell')),
        rail: Boolean(document.querySelector('.dnav-rail')),
        column: Boolean(document.querySelector('.dnav [data-testid="dnav-invite"]')),
        active: document.querySelector('[data-testid="dnav-invite"]')?.className || '',
      }));
      record('desk:opens-page', ready && where.url === '/friends/invite' && where.inMain && where.rail && where.column, JSON.stringify(where));
      record('desk:row-active', /is-act/.test(where.active), where.active);
      await sleep(600);
      const hero = await evalIn(page, () => {
        const h = document.querySelector('[data-testid="ivl-hero"]');
        return {
          text: (h?.innerText || '').replace(/\s+/g, ' '),
          link: document.querySelector('[data-testid="ivl-link"]')?.innerText || '',
          tiles: ['wa', 'ig', 'tt', 'copy'].map((k) => Boolean(document.querySelector(`[data-testid="ivl-share-${k}"]`))),
          qr: Boolean(h && h.querySelector('.ivl-q svg')),
        };
      });
      record('desk:rewards', /100/.test(hero.text) && /50 DesCoin/.test(hero.text) && /Davetli/.test(hero.text), hero.text.slice(0, 160));
      record('desk:link-share-qr', /descall\.com\/r\/deniz/.test(hero.link) && hero.tiles.every(Boolean) && hero.qr, JSON.stringify({ link: hero.link, tiles: hero.tiles, qr: hero.qr }));
      const st = await steps(page);
      record('desk:ladder-5', Array.isArray(st) && st.map((s) => s.at).join() === '1,3,5,10,25' && st.map((s) => s.state).join() === 'done,now,next,next,next', JSON.stringify(st && st.map && st.map((s) => `${s.at}:${s.state}`)));
      const s5 = Array.isArray(st) ? st.find((s) => s.at === 5) : null;
      const s10 = Array.isArray(st) ? st.find((s) => s.at === 10) : null;
      const s25 = Array.isArray(st) ? st.find((s) => s.at === 25) : null;
      record('desk:step-5-new', s5 && /400/.test(s5.text) && /YENİ BASAMAK/i.test(s5.text), s5 && s5.text);
      record('desk:step-10-dost', s10 && /750/.test(s10.text) && /Köprü/.test(s10.text) && /Dost/.test(s10.text), s10 && s10.text);
      record('desk:step-25-set', s25 && /2000|2\.000/.test(s25.text) && /Halka/.test(s25.text), s25 && s25.text);
      const fill = await evalIn(page, () => {
        const f = document.querySelector('[data-testid="ivl-fill"]');
        const track = f && f.parentElement;
        if (!f || !track) return null;
        const a = f.getBoundingClientRect();
        const t = track.getBoundingClientRect();
        return { left: (a.left - t.left) / t.width, width: a.width / t.width };
      });
      record('desk:fill-27pct', fill && Math.abs(fill.width - 0.27) < 0.02 && Math.abs(fill.left - 0.1) < 0.02, JSON.stringify(fill));
      const head = await evalIn(page, () => (document.querySelector('[data-testid="ivl-ladder"]')?.innerText || '').replace(/\s+/g, ' '));
      record('desk:next-pill', /Sıradaki: 3 arkadaş/.test(head) && /2 aktif arkadaş/.test(head), head.slice(0, 120));
      const fr = await evalIn(page, () => [...document.querySelectorAll('[data-testid="ivl-friend"]')].map((e) => ({ status: e.getAttribute('data-status'), text: (e.innerText || '').replace(/\s+/g, ' ').trim(), funnel: e.querySelectorAll('.ivl-fun i, .ivl-fun span').length })));
      record('desk:friends-order', Array.isArray(fr) && fr.map((f) => f.status).join() === 'paid,waiting_return,waiting_message', JSON.stringify(fr && fr.map && fr.map((f) => f.status)));
      record('desk:friend-states', Array.isArray(fr) && /\+100/.test(fr[0]?.text) && /14 sa/.test(fr[1]?.text) && /Bekliyor/.test(fr[1]?.text) && /Dürt/.test(fr[2]?.text), JSON.stringify(fr && fr.map && fr.map((f) => f.text)));
      const rules = await evalIn(page, () => [...document.querySelectorAll('[data-testid="ivl-rules"] [data-rule]')].map((e) => (e.innerText || '').trim()));
      record('desk:rules', Array.isArray(rules) && rules.length === 3 && /3 gün/.test(rules[0]) && /20/.test(rules[1]) && /7 gün/.test(rules[1]) && /cihaz/.test(rules[2]), JSON.stringify(rules));
      const shotFile = await shot(page, 'built-a-desktop');
      compare('a-desktop', 'draft-a-desktop.png', shotFile, REGIONS);

      // "Nasıl çalışır" moves focus to the rules.
      await click(page, '[data-testid="ivl-how"]');
      await sleep(400);
      const howFocus = await evalIn(page, () => Boolean(document.activeElement && document.activeElement.closest('[data-testid="ivl-rules"]')));
      record('desk:how-focuses-rules', howFocus === true, String(howFocus));

      // Share message: edit, save, the copied text = the body + the tagged link, kept after reload.
      await click(page, '[data-testid="ivl-msg-edit"]');
      const editing = await waitFor(page, () => !!document.querySelector('[data-testid="ivl-msg-input"]'), null, 3000);
      if (editing) {
        await page.click('[data-testid="ivl-msg-input"]', { clickCount: 3 });
        await page.keyboard.press('Control+A');
        await page.keyboard.type('Akşam sesteyiz, gel');
        await click(page, '[data-testid="ivl-msg-save"]');
        await sleep(400);
      }
      const saved = await evalIn(page, () => document.querySelector('[data-testid="ivl-msg-text"]')?.innerText || '');
      record('desk:msg-edit', editing && /^Akşam sesteyiz, gel/.test(saved.trim()), saved);
      await click(page, '[data-testid="ivl-share-copy"]');
      await sleep(400);
      const copied = await evalIn(page, () => window.__copied.slice(-1)[0] || '');
      record('desk:msg-shared', /^Akşam sesteyiz, gel/.test(copied) && /https:\/\/descall\.com\/r\/deniz/.test(copied), copied);
      await click(page, '[data-testid="ivl-share-wa"]');
      await sleep(300);
      const opened = await evalIn(page, () => window.__opened.slice(-1)[0] || '');
      record('desk:share-wa', /^https:\/\/wa\.me\/\?text=/.test(opened) && /Ak%C5%9Fam%20sesteyiz/.test(opened), opened.slice(0, 120));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await pageReady(page);
      await sleep(600);
      const kept = await evalIn(page, () => document.querySelector('[data-testid="ivl-msg-text"]')?.innerText || '');
      record('desk:msg-kept', /^Akşam sesteyiz, gel/.test(kept.trim()), kept);

      // Dürt: server call, DM draft written, the DM opens.
      const nudgeBefore = inv.calls.filter((c) => c.kind === 'nudge').length;
      await click(page, '[data-testid="ivl-nudge"]');
      await sleep(1400);
      const after = await evalIn(page, (mid) => ({
        url: location.pathname,
        draft: Object.keys(localStorage).filter((k) => /draft/i.test(k)).map((k) => localStorage.getItem(k)).join(' | '),
        mid,
      }), fixtures.PEOPLE.mert.id);
      const nudgeCalls = inv.calls.filter((c) => c.kind === 'nudge');
      record('desk:nudge', nudgeCalls.length === nudgeBefore + 1 && nudgeCalls[nudgeCalls.length - 1].id === RID(3) && /^\/direct\//.test(after.url) && /seni bekliyoruz/.test(after.draft), JSON.stringify({ url: after.url, draft: after.draft.slice(0, 120) }));

      // Celebration: invites:milestone for step 3 with its badge.
      await go(page, '/friends/invite');
      await pageReady(page);
      const items = cosmetics.describe(DEFAULT_RULES.milestones.find((m) => m.at === 3).itemIds);
      for (const s of b.state.sockets) s.emit('invites:milestone', { at: 3, amount: 250, items });
      const cel = await waitFor(page, () => !!document.querySelector('[data-testid="invite-step-celebration"]'), null, 5000);
      const celText = await evalIn(page, () => (document.querySelector('[data-testid="invite-step-celebration"]')?.innerText || '').replace(/\s+/g, ' '));
      record('desk:celebration', cel && /250/.test(celText) && /Bağlantı/.test(celText), celText.slice(0, 160));
      await shot(page, 'built-a-cel');
      const eqBefore = inv.calls.filter((c) => c.kind === 'equip').length;
      await click(page, '[data-testid="ivl-cel-wear"]');
      const closed = await waitFor(page, () => !document.querySelector('[data-testid="invite-step-celebration"]'), null, 5000);
      const eq = inv.calls.filter((c) => c.kind === 'equip').slice(eqBefore);
      record('desk:celebration-wear', closed && eq.length === items.length && eq.every((c, i) => c.body && c.body.itemId === items[i].id && c.body.category === items[i].category), JSON.stringify(eq.map((c) => c.body)));
      record('desk:no-page-errors', !errors.length, errors.join(' | '));
      await ctx.close();
      inv.nudged = false;
    }

    // ===== 2. rules without the 5th step, Dost off ===============================================
    if (scene('nofifth')) {
      inv.fifth = false;
      inv.dost = false;
      const { ctx, page } = await open({ kind: 'tauri', theme: 'dark' });
      await go(page, '/friends/invite');
      await pageReady(page);
      const st = await steps(page);
      const s10 = Array.isArray(st) ? st.find((s) => s.at === 10) : null;
      record('nofifth:ladder-4', Array.isArray(st) && st.map((s) => s.at).join() === '1,3,10,25' && !/YENİ BASAMAK/i.test(st.map((s) => s.text).join(' ')), JSON.stringify(st && st.map && st.map((s) => `${s.at}:${s.state}`)));
      record('nofifth:no-dost', s10 && /Köprü/.test(s10.text) && !/Dost/.test(s10.text), s10 && s10.text);
      await shot(page, 'built-a-desktop-nofifth');
      await ctx.close();
      inv.fifth = true;
      inv.dost = true;
    }

    // ===== 3. light theme ========================================================================
    if (scene('light')) {
      const { ctx, page, errors } = await open({ kind: 'tauri', theme: 'light' });
      await go(page, '/friends/invite');
      const ready = await pageReady(page);
      await sleep(700);
      const light = await evalIn(page, () => {
        const card = document.querySelector('[data-testid="ivl-hero"]');
        const bg = card ? getComputedStyle(card).backgroundColor + getComputedStyle(card).backgroundImage : '';
        return { lightRoot: document.documentElement.getAttribute('data-theme') || document.documentElement.className, bg: bg.slice(0, 120) };
      });
      record('light:page', ready && !errors.length, JSON.stringify(light));
      await shot(page, 'built-a-desktop-light');
      await ctx.close();
    }

    // ===== 4. classic web desktop: window over /friends ===========================================
    if (scene('web')) {
      const { ctx, page, errors } = await open({ kind: 'web', theme: 'dark' });
      await go(page, '/friends/invite');
      const win = await waitFor(page, () => !!document.querySelector('.ivl-window [data-testid="invite-ladder"]'), null, 8000);
      const w = await evalIn(page, () => ({ url: location.pathname, desknav: document.documentElement.classList.contains('desknav'), scrim: Boolean(document.querySelector('.ivl-scrim')), focusIn: Boolean(document.activeElement && document.activeElement.closest('.ivl-window')) }));
      record('web:window', win && w.url === '/friends' && !w.desknav && w.scrim, JSON.stringify(w));
      record('web:focus-inside', w.focusIn === true, String(w.focusIn));
      await pageReady(page);
      await sleep(500);
      await shot(page, 'built-a-window');
      await page.keyboard.press('Escape');
      const gone = await waitFor(page, () => !document.querySelector('.ivl-window'), null, 3000);
      record('web:esc-closes', gone, '');
      // The friends board footer (where the invite card is today) opens the same window.
      const footer = await evalIn(page, () => {
        const btn = [...document.querySelectorAll('button')].find((e) => window.__dn.visible(e) && /^Davet merdiveni$/.test((e.innerText || '').trim()));
        if (!btn) return null;
        btn.scrollIntoView({ block: 'nearest' });
        return window.__dn.centre(btn);
      });
      if (footer && typeof footer === 'object') {
        await page.mouse.click(footer.x, footer.y);
        const again = await waitFor(page, () => !!document.querySelector('.ivl-window [data-testid="invite-ladder"]'), null, 5000);
        record('web:board-footer-opens', again, '');
      } else {
        record('web:board-footer-opens', false, 'no "Davet merdiveni" button on /friends');
      }
      record('web:no-page-errors', !errors.length, errors.join(' | '));
      await ctx.close();
    }

    // ===== 5. iPhone =============================================================================
    if (scene('iphone')) {
      const { ctx, page, errors } = await open({ kind: 'web', theme: 'dark', viewport: { width: 390, height: 844 }, device: { isMobile: true, hasTouch: true, userAgent: IPHONE_UA } });
      await go(page, '/friends/invite');
      const phone = await waitFor(page, () => !!document.querySelector('.ivl-layer.is-phone [data-testid="invite-ladder"]'), null, 8000);
      await pageReady(page);
      await sleep(700);
      const p = await evalIn(page, () => {
        const layer = document.querySelector('.ivl-layer.is-phone');
        const tab = document.querySelector('.g-tabbar');
        const tr = tab && tab.getBoundingClientRect();
        const hit = tr && document.elementFromPoint(tr.left + tr.width / 2, tr.top + tr.height / 2);
        const vl = [...document.querySelectorAll('[data-testid="invite-ladder"] .ivl-vl [data-step]')].map((e) => Number(e.getAttribute('data-step')));
        return {
          url: location.pathname,
          vl,
          zLayer: layer ? Number(getComputedStyle(layer).zIndex) : null,
          zTab: tab ? Number(getComputedStyle(tab).zIndex) : null,
          overflow: document.documentElement.scrollWidth > innerWidth + 1,
          tabOnTop: Boolean(tab && hit && tab.contains(hit)),
        };
      });
      record('iphone:page', phone && p.url === '/friends' && p.vl.join() === '1,3,5,10,25', JSON.stringify(p));
      record('iphone:under-tab-bar', p.tabOnTop === true, JSON.stringify({ zLayer: p.zLayer, zTab: p.zTab, tabOnTop: p.tabOnTop }));
      record('iphone:no-overflow', p.overflow === false, String(p.overflow));
      const shotFile = await shot(page, 'built-a-iphone');
      compare('a-iphone', 'draft-a-iphone.png', shotFile, REGIONS_PHONE);
      const qrTile = await evalIn(page, () => {
        const el = document.querySelector('[data-testid="ivl-share-qr"]');
        if (!el) return null;
        el.scrollIntoView({ block: 'center' });
        return window.__dn.centre(el);
      });
      if (qrTile && typeof qrTile === 'object') await page.touchscreen.tap(qrTile.x, qrTile.y);
      const sheet = await waitFor(page, () => !!document.querySelector('[data-testid="ivl-qr-sheet"] svg'), null, 4000);
      record('iphone:qr-sheet', sheet, '');
      await shot(page, 'built-a-iphone-qr');
      record('iphone:no-page-errors', !errors.length, errors.join(' | '));
      await ctx.close();
    }
  } catch (err) {
    harnessErrors.push(String(err && err.stack || err).split('\n').slice(0, 3).join(' '));
  }

  await browser.close().catch(() => {});
  b.server.close();
  const passed = results.filter((r) => r.pass).length;
  const report = { generatedAt: new Date().toISOString(), dist: path.relative(FE, dn.DIST), regions: REGIONS, visuals, checks: results, summary: { passed, total: results.length, harnessErrors } };
  fs.writeFileSync(path.join(OUT, 'inviteladder-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  if (harnessErrors.length) log(`HARNESS ERRORS\n  - ${harnessErrors.join('\n  - ')}`);
  log(`SUMMARY ${passed}/${results.length} checks passed`);
  process.exit(harnessErrors.length ? 2 : STRICT && passed < results.length ? 1 : 0);
}

main().catch((err) => {
  log(`FAIL ${err && err.stack || err}`);
  process.exit(2);
});
