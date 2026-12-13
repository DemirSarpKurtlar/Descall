'use strict';

/**
 * Desktop nav home column e2e (owner pick draft A, docs/design/desktop-nav/draft-a.*).
 *
 * Built dist + an in-process mock API / Socket.IO server on 127.0.0.1 (every other URL is
 * aborted). localStorage "descall:desknav" = "1" turns the new navigation on in a desktop
 * glass layout. Seeded like the draft: Mert Aydın (pinned, 2 unread), Akşam Ekibi (group in a
 * call, 3/4), Zeynep Kaya (typing, 4-day streak), Ders Grubu 11-B (muted, 14 unread), Elif Şahin
 * (photo, 1 unread), Kampüs Ağı (5 unread), Can Demir (draft), Burak Tan, Ece Yıldız (voice note,
 * 31-day streak), Kamp Planı, Arda Koç. Checks:
 *   - one merged list of DMs and groups, in the draft's order;
 *   - unread badges (muted = grey), typing, draft, voice note, photo, call line, streak flames;
 *   - Başla (with the earned DesCoin), Arkadaşlar (request badge), Mağaza (YENİ until opened)
 *     and no Duyurular row without unread announcements;
 *   - right click on a DM and on a group opens the same menu as the old column;
 *   - long press (touch, 450 ms) opens the same menu;
 *   - search: Turkish-insensitive results, a friend without a conversation, a server,
 *     Enter opens the first result, Esc clears;
 *   - Alt+Down / Alt+Shift+Down walk the merged list;
 *   - Mağaza opens Ayarlar on the shop tab and the YENİ chip goes away;
 *   - with "descall:desknav" = "0" the old column renders.
 * Screenshots 1440x900 dark + light (DESCALL_E2E_SHOTS=dir -> <dir>/built-home-*.png).
 *
 * Run from frontend/:
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 \
 *     npx vite build --outDir dist-e2e
 *   node e2e/deskNavHome.e2e.cjs [--dist=dist-e2e]
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_PORT.
 * Prints "[e2e-dnav-home] OK" and exits 0, or "[e2e-dnav-home] FAIL <reasons>" and exits 1.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { Server } = require(require.resolve('socket.io', { paths: [path.join(__dirname, '../backend/node_modules'), __dirname] }));

const argDist = (process.argv.find((a) => a.startsWith('--dist=')) || '').slice(7);
const DIST = path.resolve(process.env.DESCALL_E2E_DIST || (argDist ? path.resolve(argDist) : path.join(__dirname, '../dist-e2e')));
const PORT = Number(process.env.DESCALL_E2E_PORT || 5361);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-dnav-home]', ...a);

const photo = (a, b) => `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="25" r="11" fill="rgba(255,255,255,.82)"/><path d="M12 64c2-13 10-20 20-20s18 7 20 20z" fill="rgba(255,255,255,.82)"/></svg>`
)}`;
const U = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const G = (n) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
const istDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());

const ME = { id: U(1), username: 'deniz', displayName: 'Deniz Yılmaz', display_name: 'Deniz Yılmaz', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online', createdAt: iso(60 * 24) };
const person = (n, username, displayName, status, avatarUrl = null) => ({ id: U(n), username, displayName, display_name: displayName, status, avatarUrl, createdAt: '2025-02-22T10:00:00.000Z' });
const MERT = person(2, 'mert', 'Mert Aydın', 'online', photo('#d7a37a', '#7a4b2e'));
const ZEYNEP = person(3, 'zeynep', 'Zeynep Kaya', 'online');
const ELIF = person(4, 'elif', 'Elif Şahin', 'idle');
const CAN = person(5, 'can', 'Can Demir', 'dnd');
const BURAK = person(6, 'burak', 'Burak Tan', 'offline');
const ECE = person(7, 'ece', 'Ece Yıldız', 'online');
const ARDA = person(8, 'arda', 'Arda Koç', 'online');
const IPEK = person(9, 'ipek', 'İpek Işık', 'online'); // friend whose DM is closed (search only)
const SELIN = person(10, 'selin', 'Selin Aksoy', 'online');
const ONUR = person(11, 'onur', 'Onur Çelik', 'online');
const FRIENDS = [MERT, ZEYNEP, ELIF, CAN, BURAK, ECE, ARDA, IPEK];
const REQUESTS = [person(20, 'kerem', 'Kerem', 'online'), person(21, 'aylin', 'Aylin', 'online')];

const DM_PREVIEW = {
  [MERT.id]: ['Akşam girelim mi?', 3],
  [ZEYNEP.id]: ['Tamam, birazdan geliyorum', 8],
  [ELIF.id]: ['\u{1F4F7} Photo', 20],
  [CAN.id]: ['Tamam', 40],
  [BURAK.id]: ['Tamam, yarın konuşuruz', 60],
  [ECE.id]: ['__voice__:24', 90],
  [ARDA.id]: ['Selam, sunucuda görmüştüm seni', 180],
  [IPEK.id]: ['Görüşürüz', 600],
};
const DM_UNREAD = { [MERT.id]: 2, [ELIF.id]: 1 };
const DM_PREFS = [
  { peerId: MERT.id, pinned: true, pinnedAt: iso(500) },
  { peerId: IPEK.id, hidden: true },
];

const member = (u, role = 'member') => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: u.avatarUrl, role });
const GROUPS = [
  { id: G(1), name: 'Akşam Ekibi', pinned: true, pinnedAt: iso(400), memberCount: 4, members: [member(ME, 'owner'), member(MERT), member(ZEYNEP), member(ECE)], lastMessage: 'Zeynep Kaya: Ben hazırım', lastActivity: iso(6), unreadCount: 0 },
  { id: G(2), name: 'Ders Grubu 11-B', memberCount: 6, members: [member(ME), member(SELIN), member(ELIF)], lastMessage: "Selin Aksoy: Yarın 10'da kütüphane", lastActivity: iso(12), unreadCount: 14 },
  { id: G(3), name: 'Kampüs Ağı', memberCount: 9, members: [member(ME), member(ONUR)], lastMessage: 'Onur Çelik: @Deniz anketi gördün mü?', lastActivity: iso(25), unreadCount: 5 },
  { id: G(4), name: 'Kamp Planı', memberCount: 5, members: [member(ME), member(ARDA)], lastMessage: 'Arda Koç: Çadırları kim getiriyor?', lastActivity: iso(120), unreadCount: 0 },
].map((g) => ({ ...g, ownerId: ME.id, owner_id: ME.id, memberIds: g.members.map((m) => m.id) }));
const SERVERS = [{ id: '00000000-0000-4000-8000-000000000301', name: 'Işık Atölyesi', ownerId: U(30), memberCount: 40, channels: [] }];

const EXPECTED_ORDER = ['Mert Aydın', 'Akşam Ekibi', 'Zeynep Kaya', 'Ders Grubu 11-B', 'Elif Şahin', 'Kampüs Ağı', 'Can Demir', 'Burak Tan', 'Ece Yıldız', 'Kamp Planı', 'Arda Koç'];

// Switched by the later contexts: the plan's window / hidden state and unread announcements.
const LIVE = { inWindow: true, hidden: false, announcements: 0 };

function onboardingState() {
  const items = [['friend', 50], ['first_message', 10], ['team', 50], ['voice', 30], ['reach', 20]].map(([id, reward], i) => ({ id, reward, done: i < 2, paid: i < 2, paidAmount: i < 2 ? reward : 0 }));
  return {
    active: LIVE.inWindow && !LIVE.hidden, inWindow: LIVE.inWindow, hidden: LIVE.hidden, enabled: true, schema: true, day: 1, windowDays: 5,
    me: { id: ME.id, username: ME.username, displayName: ME.displayName }, balance: 60,
    interests: [], interestCatalog: [], online: { now: 38, spark: [] }, interestLive: { servers: 0, online: 0, lastHour: 0 },
    suggestions: [], community: null, rehber: null, inviter: null, viaServer: null, sameInvite: [], sameInviteCount: 0, myServers: [],
    checklist: { items, doneCount: 2, total: 5, next: 'team', earned: 60, rewardTotal: 160, complete: false },
    newlyPaid: [], firstHello: { at: iso(30), pending: false, reward: 10, badge: 'ilkselam' },
    plan: {
      ready: true, pair: { ...MERT, online: true, onStart: true, replyAt: iso(2) }, team: [ME, MERT],
      teamLink: { url: 'https://descall.com/d/deniz-k7m2', code: 'k7m2', opens: 0, signingUp: false },
      tanidiklar: [], voicePlan: null, groupId: null, reachDone: false,
    },
    generatedAt: new Date().toISOString(),
  };
}

const STREAKS = [
  { peerId: ZEYNEP.id, count: 4, status: 'alive', doneToday: true, meToday: true, peerToday: true, lastDay: istDay(), tier: 1 },
  { peerId: ECE.id, count: 31, status: 'alive', doneToday: true, meToday: true, peerToday: true, lastDay: istDay(), tier: 5 },
];

function syncState() {
  return {
    dmUnreadByPeer: DM_UNREAD,
    dmPreviewsByPeer: Object.fromEntries(Object.entries(DM_PREVIEW).map(([k, v]) => [k, v[0]])),
    dmLastActivityByPeer: Object.fromEntries(Object.entries(DM_PREVIEW).map(([k, v]) => [k, iso(v[1])])),
    dmPrefs: DM_PREFS,
  };
}

function api(p) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/groups\/my$/.test(p)) return { groups: GROUPS };
  if (/\/groups\/[^/]+\/messages$/.test(p)) return { messages: [], hasMore: false };
  if (/\/dm\/[^/]+\/messages$/.test(p)) return { messages: [], hasMore: false };
  if (/\/api\/dm\/prefs$/.test(p)) return { prefs: DM_PREFS };
  if (/\/friends\/requests$/.test(p)) return { requests: REQUESTS };
  if (/\/dm\/previews$/.test(p)) return syncState();
  if (/\/api\/notify-prefs$/.test(p)) return { prefs: [{ convType: 'group', convId: G(2), level: 'none' }] };
  if (/\/api\/dm-streaks$/.test(p)) return { ready: true, streaks: STREAKS, best: 31, settings: {} };
  if (/\/onboarding\/state$/.test(p)) return onboardingState();
  if (/\/api\/announcements\/feed$/.test(p)) {
    return {
      lang: 'tr',
      announcements: Array.from({ length: LIVE.announcements }, (_, i) => ({ id: `ann-${i + 1}`, title: `Yenilik ${i + 1}`, body: 'Masaüstü gezinme yenilendi.', createdAt: iso(60 * (i + 1)), read: false, pinned: false })),
    };
  }
  if (/\/api\/announcements\/unread\/count$/.test(p)) return { count: LIVE.announcements };
  if (/\/servers(\/my)?$/.test(p)) return { servers: SERVERS };
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  const last = p.split('/').filter(Boolean).pop() || 'items';
  const out = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [], prefs: [] };
  out[last] = Array.isArray(out[last]) ? out[last] : [];
  return out;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.webm': 'video/webm', '.mp4': 'video/mp4' };
const API_RE = /^\/(api|auth|friends|groups|servers|calls|media|dm|reports|reactions|admin|health|maintenance|users|notifications|activity|analytics|store|shop|push|me|settings|blocks|presence|onboarding)(\/|$)/;
function serve(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', '*');
  res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const file = path.join(DIST, decodeURIComponent(url.pathname));
  const accept = String(req.headers.accept || '');
  if (url.pathname !== '/' && file.startsWith(DIST) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    return fs.createReadStream(file).pipe(res);
  }
  if (API_RE.test(url.pathname) && !accept.startsWith('text/html')) {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(api(url.pathname)));
    });
    return undefined;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  return fs.createReadStream(path.join(DIST, 'index.html')).pipe(res);
}

const sockets = new Set();
function startServer() {
  const server = http.createServer(serve);
  const io = new Server(server, { cors: { origin: '*' } });
  io.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('disconnect', () => sockets.delete(socket));
    socket.emit('connected', { user: ME, message: 'ok' });
    socket.emit('friend:list', FRIENDS.map((f) => ({ ...f, lastMessage: DM_PREVIEW[f.id][0], lastActivity: iso(DM_PREVIEW[f.id][1]) })));
    socket.emit('friend:requests', REQUESTS);
    socket.emit('users:update', [ME, ...FRIENDS].map((u) => ({ id: u.id, username: u.username, displayName: u.displayName, status: u.status })));
    socket.emit('sync:state', syncState());
    socket.on('sync:state', () => socket.emit('sync:state', syncState()));
    socket.on('groups:rejoin', () => {
      socket.emit('group:call:active-banner', { groupId: G(1), initiatorId: MERT.id, initiatorUsername: 'mert', callType: 'voice', participantCount: 3 });
    });
    if (process.env.DNAV_DEBUG) socket.onAny((ev) => { if (/group|rejoin/.test(ev)) log(`client -> ${ev}`); });
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  // The build's CSP names one port; another e2e may hold it for a while: wait for it.
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tryListen = () => server.listen(PORT, '127.0.0.1');
    server.on('listening', () => resolve({ server, io, port: server.address().port }));
    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE' && Date.now() - t0 < 300000) { setTimeout(tryListen, 2000); return; }
      reject(err);
    });
    tryListen();
  });
}
const emitAll = (ev, payload) => { for (const s of sockets) s.emit(ev, payload); };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(page, label, fn, arg, timeoutMs = 15000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeoutMs) {
    try { last = await page.evaluate(fn, arg); } catch (err) { last = `ERR ${err.message}`; }
    if (last && last.ok) return last;
    await sleep(120);
  }
  throw new Error(`${label}: not reached (last ${JSON.stringify(last)})`);
}

const readRows = () => [...document.querySelectorAll('.dnav-rows .dnav-row[data-conv-key]')].map((el) => ({
  key: el.getAttribute('data-conv-key'),
  name: (el.querySelector('.dnav-nm-t') || el.querySelector('.dnav-nm'))?.textContent.trim() || '',
  pv: el.querySelector('.dnav-pv')?.textContent.replace(/\s+/g, ' ').trim() || '',
  badge: el.querySelector('.dnav-bdg')?.textContent.trim() || '',
  badgeMuted: Boolean(el.querySelector('.dnav-bdg.is-muted')),
  call: el.classList.contains('is-call'),
  cn: el.querySelector('.dnav-cn')?.textContent.trim() || '',
  flame: el.querySelector('.dnav-flame')?.textContent.trim() || '',
  typing: Boolean(el.querySelector('.dnav-typing, .dnav-typing-t')),
  draft: Boolean(el.querySelector('.dnav-draft')),
  pin: Boolean(el.querySelector('.dnav-flag.is-pin, [data-flag="pin"]')),
  mute: Boolean(el.querySelector('.dnav-flag.is-mute, [data-flag="mute"]')),
  active: el.classList.contains('active'),
  status: el.querySelector('.dnav-st')?.className || '',
}));

async function newCtx(browser, base, { theme = 'dark', desknav = '1', touch = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, hasTouch: touch, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([api, me, light, dn, drafts]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 }); } catch { /* ignore */ }
    if (!sessionStorage.getItem('dn-init')) {
      sessionStorage.setItem('dn-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      localStorage.setItem('descall:desknav', dn);
      localStorage.setItem(`descall:drafts:v1:${me.id}`, JSON.stringify(drafts));
      if (light) localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: false }));
    }
  }, [base, ME, theme === 'light', desknav, { [`dm:${CAN.id}`]: { text: 'o linki atar mısın', at: Date.now() } }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  return { ctx, page, errors };
}

async function boot(page, base) {
  await page.goto(base + '/direct', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitFor(page, 'splash gone', () => ({ ok: !document.getElementById('boot-splash') }), null, 30000);
}

async function settle(page) {
  await page.evaluate(() => { const b = document.querySelector('.app-notif-banner'); const btns = b ? b.querySelectorAll('button') : []; if (btns.length) btns[btns.length - 1].click(); });
  await page.mouse.move(700, 880);
  await sleep(500);
}

async function shot(page, name, clip) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `built-home-${name}.png`), ...(clip ? { clip } : {}) });
}

async function menuItems(page) {
  return page.evaluate(() => [...document.querySelectorAll('.gd-row-menu [role="menuitem"], .gd-row-menu button, .grp-menu [role="menuitem"]')]
    .filter((b) => b.getBoundingClientRect().width > 0)
    .map((b) => b.textContent.replace(/\s+/g, ' ').trim())
    .filter(Boolean));
}
async function closeMenu(page) {
  await page.keyboard.press('Escape');
  await waitFor(page, 'menu closed', () => ({ ok: !document.querySelector('.gd-row-menu, .grp-menu') }), null, 3000).catch(() => {});
  await sleep(200);
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no ${DIST}/index.html (build it first, see the header)`);
  const { server, io, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--lang=tr-TR', '--font-render-hinting=none'] });
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(msg); else log(`ok - ${msg}`); };
  const oldMenus = {};
  try {
    // ---- old column (desknav "0"): renders as before; remember its menus ----
    {
      const { ctx, page, errors } = await newCtx(browser, base, { desknav: '0' });
      await boot(page, base);
      const old = await waitFor(page, 'old column', () => {
        const dm = [...document.querySelectorAll('.dm-item.conv-row')].filter((e) => e.getBoundingClientRect().width > 0);
        return { ok: dm.length >= 5 && !document.querySelector('.dnav-home'), dm: dm.length, rail: Boolean(document.querySelector('.navigation-rail, .nav-rail, [class*="navigation-rail"]')) };
      }, null, 30000).catch((e) => ({ ok: false, why: e.message }));
      check(old.ok, `desknav "0": the old DM list renders (${old.dm} rows) and no desk column`);
      await settle(page);
      for (const [label, sel] of [['dm', `.dm-item.conv-row`], ['group', `.group-item.conv-row`]]) {
        if (label === 'group') {
          const have = await page.locator(sel).count();
          if (!have) {
            const tabs = await page.evaluate(() => {
              const nav = [...document.querySelectorAll('button, a, [role="tab"]')].filter((b) => /grup/i.test(b.getAttribute('aria-label') || b.textContent || '') && b.getBoundingClientRect().width > 0);
              if (nav[0]) nav[0].click();
              return nav.map((b) => (b.getAttribute('aria-label') || b.textContent).trim()).slice(0, 4);
            });
            log(`old column: group tab candidates ${JSON.stringify(tabs)}`);
            await sleep(700);
          }
        }
        const el = page.locator(sel).filter({ hasText: label === 'dm' ? 'Mert Aydın' : 'Kampüs Ağı' }).first();
        if (await el.count()) {
          await el.click({ button: 'right' });
          await sleep(400);
          oldMenus[label] = await menuItems(page);
          await closeMenu(page);
        }
      }
      log(`old menus: dm=${JSON.stringify(oldMenus.dm)} group=${JSON.stringify(oldMenus.group)}`);
      if (errors.length) problems.push(`old column page errors: ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---- new column, dark ----
    {
      const { ctx, page, errors } = await newCtx(browser, base, { theme: 'dark' });
      await boot(page, base);
      await waitFor(page, 'desk rows up', () => ({ ok: document.querySelectorAll('.dnav-rows .dnav-row[data-conv-key]').length >= 8 }), null, 30000);
      // The call banner also arrives as an update (the server sends it to the group room on
      // every seat change); with the mock's instant REST the first banner can beat the app's
      // own listeners.
      emitAll('group:call:banner-update', { groupId: G(1), banner: { groupId: G(1), participantCount: 3, callType: 'voice' } });
      const r0 = await waitFor(page, 'desk column rows', (n) => {
        const rows = document.querySelectorAll('.dnav-rows .dnav-row[data-conv-key]');
        const call = document.querySelector('.dnav-row.is-call');
        const flame = document.querySelector('.dnav-flame');
        return { ok: rows.length >= n && Boolean(call) && Boolean(flame), rows: rows.length, call: Boolean(call), flame: Boolean(flame) };
      }, EXPECTED_ORDER.length, 30000);
      check(r0.ok, `desk column: ${r0.rows} rows`);
      check(await page.evaluate(() => !document.querySelector('.dm-item.conv-row')), 'the old DM rows are gone in desk mode');
      // Typing: Zeynep in her DM, then the list is read.
      emitAll('typing:update', { context: 'dm', fromUser: { id: ZEYNEP.id, username: 'zeynep', displayName: 'Zeynep Kaya' }, typing: true });
      await sleep(400);
      await settle(page);
      emitAll('typing:update', { context: 'dm', fromUser: { id: ZEYNEP.id, username: 'zeynep', displayName: 'Zeynep Kaya' }, typing: true });
      await sleep(250);
      const rows = await page.evaluate(readRows);
      const by = Object.fromEntries(rows.map((r) => [r.name, r]));
      check(JSON.stringify(rows.map((r) => r.name)) === JSON.stringify(EXPECTED_ORDER), `merged order: ${rows.map((r) => r.name).join(' | ')}`);
      check(by['Mert Aydın']?.badge === '2' && by['Mert Aydın']?.pin, 'Mert Aydın: pinned, badge 2');
      check(by['Akşam Ekibi']?.call && by['Akşam Ekibi']?.cn === '3/4' && /Seste · 3 kişi/.test(by['Akşam Ekibi']?.pv || ''), `Akşam Ekibi: in a call, "${by['Akşam Ekibi']?.pv}" ${by['Akşam Ekibi']?.cn}`);
      check(by['Zeynep Kaya']?.typing && /yazıyor/.test(by['Zeynep Kaya']?.pv || ''), `Zeynep Kaya: typing "${by['Zeynep Kaya']?.pv}"`);
      check(by['Zeynep Kaya']?.flame === '4', `Zeynep Kaya: streak flame ${by['Zeynep Kaya']?.flame}`);
      check(by['Ders Grubu 11-B']?.badge === '14' && by['Ders Grubu 11-B']?.badgeMuted && by['Ders Grubu 11-B']?.mute, 'Ders Grubu 11-B: muted, grey badge 14');
      check(/Selin Aksoy: Yarın 10'da kütüphane/.test(by['Ders Grubu 11-B']?.pv || ''), `group preview keeps the sender: "${by['Ders Grubu 11-B']?.pv}"`);
      check(by['Elif Şahin']?.badge === '1' && by['Elif Şahin']?.pv === 'Fotoğraf', `Elif Şahin: "${by['Elif Şahin']?.pv}", badge 1`);
      check(by['Kampüs Ağı']?.badge === '5' && !by['Kampüs Ağı']?.badgeMuted, 'Kampüs Ağı: badge 5');
      check(by['Can Demir']?.draft && /Taslak:\s*o linki atar mısın/.test(by['Can Demir']?.pv || ''), `Can Demir: draft "${by['Can Demir']?.pv}"`);
      check(/Sesli mesaj · 0:24/.test(by['Ece Yıldız']?.pv || '') && by['Ece Yıldız']?.flame === '31', `Ece Yıldız: "${by['Ece Yıldız']?.pv}", flame ${by['Ece Yıldız']?.flame}`);
      check(!by['Burak Tan']?.badge && !by['Burak Tan']?.flame, 'Burak Tan: nothing on the right');
      check(/is-dnd/.test(by['Can Demir']?.status || '') && /is-idle/.test(by['Elif Şahin']?.status || ''), `status dots: can=${by['Can Demir']?.status} elif=${by['Elif Şahin']?.status}`);
      const nav = await page.evaluate(() => ({
        start: document.querySelector('[data-testid="dnav-start"]')?.textContent.replace(/\s+/g, ' ').trim() || null,
        friends: document.querySelector('[data-testid="dnav-friends"]')?.textContent.replace(/\s+/g, ' ').trim() || null,
        shop: document.querySelector('[data-testid="dnav-shop"]')?.textContent.replace(/\s+/g, ' ').trim() || null,
        ann: Boolean(document.querySelector('[data-testid="dnav-announcements"]')),
        sec: document.querySelector('.dnav-lsec')?.textContent.trim() || '',
        placeholder: document.querySelector('[data-shortcut="desk-search"]')?.getAttribute('placeholder') || '',
      }));
      check(nav.start && /Başla/.test(nav.start) && /60/.test(nav.start), `Başla row with 60 DesCoin ("${nav.start}")`);
      check(nav.friends && /Arkadaşlar/.test(nav.friends) && /2/.test(nav.friends), `Arkadaşlar row with badge 2 ("${nav.friends}")`);
      check(nav.shop && /Mağaza/.test(nav.shop) && /YENİ/.test(nav.shop), `Mağaza row with YENİ ("${nav.shop}")`);
      check(!nav.ann, 'no Duyurular row without unread announcements');
      check(nav.placeholder === 'Sohbet bul veya başlat', `search placeholder "${nav.placeholder}"`);
      await shot(page, 'dark');
      await shot(page, 'dark-column', { x: 0, y: 0, width: 400, height: 900 });

      // Right click: the same menus as the old column.
      for (const [label, name] of [['dm', 'Mert Aydın'], ['group', 'Kampüs Ağı']]) {
        await page.locator('.dnav-rows .dnav-row', { hasText: name }).first().click({ button: 'right' });
        await sleep(400);
        const items = await menuItems(page);
        check(items.length > 2 && (!oldMenus[label] || JSON.stringify(items) === JSON.stringify(oldMenus[label])), `${label} right-click menu = old column (${items.join(', ')})`);
        check(await page.evaluate(() => Boolean(document.querySelector('.dnav-row.is-menu'))), `${label} row stays highlighted while its menu is open`);
        if (label === 'dm') await shot(page, 'dark-menu');
        await closeMenu(page);
      }
      // Keyboard menu key opens the menu too.
      await page.locator('.dnav-rows .dnav-row', { hasText: 'Burak Tan' }).first().focus();
      await page.keyboard.press('Shift+F10');
      await sleep(400);
      check((await menuItems(page)).length > 2, 'Shift+F10 on a focused row opens its menu');
      await closeMenu(page);

      // Search: Turkish-insensitive, conversations, friends without a DM, servers.
      const input = page.locator('[data-shortcut="desk-search"]');
      await input.click();
      await input.fill('isik');
      await sleep(350);
      await waitFor(page, 'results', () => ({ ok: document.querySelectorAll('.dnav-results [data-result]').length > 0 }), null, 3000).catch(() => {});
      const res1 = await page.evaluate(() => [...document.querySelectorAll('.dnav-results [data-result]')].map((b) => `${b.getAttribute('data-result')}:${b.textContent.replace(/\s+/g, ' ').trim()}`));
      check(res1.length === 2 && /^friend:/.test(res1[0]) && /İpek Işık/.test(res1[0]) && /^server:/.test(res1[1]) && /Işık Atölyesi/.test(res1[1]), `search "isik": ${res1.join(' | ')}`);
      const fieldLook = await page.evaluate(() => {
        const i = document.querySelector('[data-shortcut="desk-search"]');
        const cs = getComputedStyle(i);
        return { bg: cs.backgroundColor, shadow: cs.boxShadow, border: cs.borderRightWidth + ' ' + cs.borderRightStyle, outline: cs.outlineStyle, w: Math.round(i.getBoundingClientRect().width) };
      });
      check(fieldLook.shadow === 'none' && fieldLook.bg === 'rgba(0, 0, 0, 0)', `search input draws no box of its own inside the field (${fieldLook.shadow})`);
      await shot(page, 'dark-search', { x: 0, y: 0, width: 400, height: 900 });
      await input.fill('AKSAM');
      await sleep(300);
      const res2 = await page.evaluate(() => [...document.querySelectorAll('.dnav-results [data-result]')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()));
      check(res2.length >= 1 && /Akşam Ekibi/.test(res2[0]), `search "AKSAM": ${res2.join(' | ')}`);
      await input.press('Enter');
      const opened = await waitFor(page, 'Enter opens the group', () => ({ ok: /\/groups?\//.test(location.pathname) || Boolean(document.querySelector('.dnav-row.active[data-conv-key^="group:"]')), path: location.pathname }), null, 6000).catch((e) => ({ ok: false, why: e.message }));
      check(opened.ok, `Enter opens the first result (${opened.path || opened.why})`);
      const cleared = await page.evaluate(() => ({ v: document.querySelector('[data-shortcut="desk-search"]').value, list: Boolean(document.querySelector('.dnav-rows')) }));
      check(cleared.v === '' && cleared.list, 'after opening, the search is cleared and the list is back');
      await input.fill('zzzz');
      await input.press('Escape');
      check(await page.evaluate(() => document.querySelector('[data-shortcut="desk-search"]').value === '' && Boolean(document.querySelector('.dnav-rows'))), 'Esc clears the search');
      // Ctrl+Shift+F focuses the field.
      await page.locator('.dnav-rows .dnav-row', { hasText: 'Mert Aydın' }).first().click();
      await sleep(600);
      await page.mouse.click(1100, 450);
      await page.keyboard.press('Control+Shift+F');
      await sleep(250);
      check(await page.evaluate(() => document.activeElement?.getAttribute('data-shortcut') === 'desk-search'), 'Ctrl+Shift+F focuses the desk search field');
      await page.keyboard.press('Escape');

      // Alt+Down / Alt+Shift+Down over the merged list (Mert is open).
      await page.locator('.dnav-rows .dnav-row', { hasText: 'Mert Aydın' }).first().focus();
      await page.keyboard.press('Alt+ArrowDown');
      const a1 = await waitFor(page, 'Alt+Down', () => { const a = document.querySelector('.dnav-row.active'); return { ok: a?.getAttribute('data-conv-key')?.startsWith('group:'), key: a?.getAttribute('data-conv-key') }; }, null, 5000).catch((e) => ({ ok: false, why: e.message }));
      check(a1.ok && a1.key === `group:${G(1)}`, `Alt+Down: Mert Aydın -> Akşam Ekibi (${a1.key})`);
      await page.keyboard.press('Alt+Shift+ArrowDown');
      const a2 = await waitFor(page, 'Alt+Shift+Down', (k) => { const a = document.querySelector('.dnav-row.active'); return { ok: a?.getAttribute('data-conv-key') === k, key: a?.getAttribute('data-conv-key') }; }, `group:${G(2)}`, 5000).catch((e) => ({ ok: false, why: e.message }));
      check(a2.ok, `Alt+Shift+Down: next unread = Ders Grubu 11-B (${a2.key})`);
      await page.keyboard.press('Alt+ArrowUp');
      const a3 = await waitFor(page, 'Alt+Up', (k) => { const a = document.querySelector('.dnav-row.active'); return { ok: a?.getAttribute('data-conv-key') === k, key: a?.getAttribute('data-conv-key') }; }, `dm:${ZEYNEP.id}`, 5000).catch((e) => ({ ok: false, why: e.message }));
      check(a3.ok, `Alt+Up: Ders Grubu 11-B -> Zeynep Kaya (${a3.key})`);
      check(await page.evaluate(() => document.activeElement?.classList.contains('active') && document.activeElement?.classList.contains('dnav-row')), 'keyboard focus follows the open row');
      await settle(page);
      await shot(page, 'dark-open');

      // Mağaza: since 4.5.1 the desk nav opens the store page in the main area (deskStore.e2e covers it);
      // YENİ goes away for good. Back returns to the conversation list.
      await page.locator('[data-testid="dnav-shop"]').click();
      const shop = await waitFor(page, 'store page', () => ({ ok: location.pathname === '/store' && Boolean(document.querySelector('.dst')), path: location.pathname }), null, 8000).catch((e) => ({ ok: false, why: e.message }));
      check(shop.ok, `Mağaza opens the store page /store (${shop.path || shop.why})`);
      await page.goBack();
      await waitFor(page, 'back from the store', () => ({ ok: location.pathname !== '/store', path: location.pathname }), null, 5000).catch(() => null);
      await sleep(800);
      const chip = await page.evaluate(() => document.querySelector('[data-testid="dnav-shop"]')?.textContent || '');
      check(chip && !/YENİ/.test(chip), `YENİ chip gone after the shop was opened ("${chip.trim()}")`);

      // Typing clears itself.
      await sleep(3600);
      const after = await page.evaluate(readRows);
      check(!after.find((r) => r.name === 'Zeynep Kaya')?.typing, 'typing clears itself 3.5 s after the last event');
      if (errors.length) problems.push(`dark page errors: ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---- touch: long press opens the menu, no sticky hover ----
    {
      const { ctx, page, errors } = await newCtx(browser, base, { touch: true });
      await boot(page, base);
      await waitFor(page, 'rows (touch)', () => ({ ok: document.querySelectorAll('.dnav-rows .dnav-row').length >= 8 }), null, 30000);
      await settle(page);
      const box = await page.locator('.dnav-rows .dnav-row', { hasText: 'Kampüs Ağı' }).first().boundingBox();
      const cdp = await ctx.newCDPSession(page);
      const pt = { x: Math.round(box.x + 60), y: Math.round(box.y + box.height / 2) };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
      await sleep(650);
      const during = await menuItems(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(400);
      const stillOpen = await menuItems(page);
      check(during.length > 2 && stillOpen.length > 2 && (!oldMenus.group || JSON.stringify(during) === JSON.stringify(oldMenus.group)), `long press opens the group menu (${during.length} items)`);
      check(await page.evaluate(() => !/\/groups?\//.test(location.pathname)), 'the long press did not also open the chat');
      await closeMenu(page);
      if (errors.length) problems.push(`touch page errors: ${errors.join(' | ')}`);
      await ctx.close();
    }

    // ---- Başla only inside the plan's window; hidden plan = the row brings it back; Duyurular ----
    for (const st of [{ inWindow: false, hidden: false, announcements: 3 }, { inWindow: true, hidden: true, announcements: 0 }]) {
      Object.assign(LIVE, st);
      const { ctx, page, errors } = await newCtx(browser, base);
      await boot(page, base);
      await waitFor(page, 'rows (plan)', () => ({ ok: document.querySelectorAll('.dnav-rows .dnav-row').length >= 8 }), null, 30000);
      await sleep(1500);
      const nav = await page.evaluate(() => ({
        start: Boolean(document.querySelector('[data-testid="dnav-start"]')),
        ann: document.querySelector('[data-testid="dnav-announcements"]')?.textContent.replace(/\s+/g, ' ').trim() || null,
      }));
      if (!st.inWindow) {
        check(!nav.start, 'after the 5-day window there is no Başla row');
        check(nav.ann && /Duyurular/.test(nav.ann) && /3/.test(nav.ann), `Duyurular row with unread announcements ("${nav.ann}")`);
        if (nav.ann) {
          await page.locator('[data-testid="dnav-announcements"]').click();
          const sheet = await waitFor(page, 'announcements sheet', () => ({ ok: Boolean(document.querySelector('[role="dialog"]')) }), null, 5000).then(() => true, () => false);
          check(sheet, 'Duyurular opens the announcements window');
        }
      } else {
        check(nav.start, 'hidden plan inside the window: the Başla row stays');
        check(!nav.ann, 'no Duyurular row with nothing unread');
      }
      if (errors.length) problems.push(`plan page errors: ${errors.join(' | ')}`);
      await ctx.close();
    }
    Object.assign(LIVE, { inWindow: true, hidden: false, announcements: 0 });

    // ---- new column, light ----
    {
      const { ctx, page, errors } = await newCtx(browser, base, { theme: 'light' });
      await boot(page, base);
      await waitFor(page, 'rows (light) up', () => ({ ok: document.querySelectorAll('.dnav-rows .dnav-row').length >= 8 }), null, 30000);
      emitAll('group:call:banner-update', { groupId: G(1), banner: { groupId: G(1), participantCount: 3, callType: 'voice' } });
      await waitFor(page, 'rows (light)', () => ({ ok: document.querySelectorAll('.dnav-rows .dnav-row').length >= 8 && Boolean(document.querySelector('.dnav-row.is-call')), rows: document.querySelectorAll('.dnav-rows .dnav-row').length, home: Boolean(document.querySelector('.dnav-home')), cls: document.documentElement.className.slice(0, 200) }), null, 30000);
      await page.evaluate(() => {
        const r = document.documentElement;
        r.setAttribute('data-theme', 'light');
        r.classList.toggle('theme-light', true);
      });
      emitAll('typing:update', { context: 'dm', fromUser: { id: ZEYNEP.id, username: 'zeynep', displayName: 'Zeynep Kaya' }, typing: true });
      await settle(page);
      const light = await page.evaluate(() => getComputedStyle(document.querySelector('.dnav-row')).color);
      log(`light row ink ${light}`);
      await shot(page, 'light');
      await shot(page, 'light-column', { x: 0, y: 0, width: 400, height: 900 });
      if (errors.length) problems.push(`light page errors: ${errors.join(' | ')}`);
      await ctx.close();
    }
  } catch (err) {
    problems.push(String(err && err.stack ? err.stack : err).split('\n').slice(0, 2).join(' '));
  } finally {
    await browser.close().catch(() => {});
    io.close();
    server.close();
  }
  return problems;
}

main().then((problems) => {
  if (problems.length) {
    console.error(`[e2e-dnav-home] FAIL ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
  log('OK');
  process.exit(0);
}).catch((err) => { console.error('[e2e-dnav-home] FAIL', err && err.stack ? err.stack : err); process.exit(1); });
