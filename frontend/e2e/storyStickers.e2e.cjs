'use strict';

/**
 * Story stickers polish e2e (owner pick 18 Dec 2026: draft A "Cam" look + draft C voice invite,
 * /mnt/project-files/descall-report/toplu-surum/04-hikaye-sistemi/). Same harness as
 * storiesViewer.e2e.cjs (built dist + in-process mock API / Socket.IO, every other URL aborted).
 *
 * Checks: stickers rise once (240 ms, staggered, no infinite animation) and only fade under
 * Reduce Motion; badge = tier + serial; a tap on a sticker body keeps the story; the slider
 * ignores a tap and sends ~600 ms after a drag; voice invite Katıl -> Katılıyorsun + reminder +
 * Vazgeç (DELETE) -> Katıl; a live invite offers "Şimdi canlı · Sese gir" also to someone who has
 * not joined and hands the owner to the app; an ended invite says so; the owner sees who comes +
 * Gör; countdown Hatırlat; poll bars grow with transform; question answer; mention opens the
 * profile; streak card faces fill their rings (also at 1920 px).
 *
 * Run from frontend/:
 *   VITE_API_BASE_URL=http://127.0.0.1:6201 VITE_SOCKET_URL=http://127.0.0.1:6201 npx vite build --outDir dist-e2e
 *   DESCALL_E2E_PORT=6201 node e2e/storyStickers.e2e.cjs [--shots=<dir>]
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_PORT,
 *      DESCALL_E2E_DEVICES=desktop,desktop-1920,iphone.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const nodePaths = [path.join(__dirname, '../backend/node_modules'), __dirname, ...(process.env.DESCALL_E2E_NODE_MODULES ? [process.env.DESCALL_E2E_NODE_MODULES] : [])];
const { Server } = require(require.resolve('socket.io', { paths: nodePaths }));

const DIST = process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5361);
const shotsArg = process.argv.find((a) => a.startsWith('--shots='));
const SHOTS = shotsArg ? path.resolve(shotsArg.slice(8)) : process.env.DESCALL_E2E_SHOTS || '';
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,desktop-1920,iphone').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const BASE = `http://127.0.0.1:${PORT}`;
const log = (...a) => console.log('[e2e-stickers]', ...a);

// ---- people ------------------------------------------------------------------------------------
const face = (a, b) => `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="25" r="11" fill="rgba(255,255,255,.82)"/><path d="M12 64c2-13 10-20 20-20s18 7 20 20z" fill="rgba(255,255,255,.82)"/></svg>`
)}`;
const person = (n, id, a, b) => ({ id, username: n.toLowerCase(), displayName: n, display_name: n, status: 'online', avatarUrl: face(a, b) });
const ME = { ...person('Demir', '00000000-0000-4000-8000-0000000000f1', '#8fc7d8', '#4b68d1'), birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], createdAt: '2025-01-02T10:00:00.000Z' };
const CAN = person('Can', '00000000-0000-4000-8000-00000000c001', '#7cc6a4', '#3a7d6b');
const ZEYNEP = person('Zeynep', '00000000-0000-4000-8000-00000000c002', '#f0a3c9', '#8a5cd6');
const AYSE = person('Ayşe', '00000000-0000-4000-8000-00000000c003', '#ffcf9e', '#e5787b');
const MERT = person('Mert', '00000000-0000-4000-8000-00000000c004', '#9fc2ff', '#5b6bd6');
const ELIF = person('Elif', '00000000-0000-4000-8000-00000000c005', '#ffd27a', '#c97b4a');
const FRIENDS = [CAN, ZEYNEP, AYSE, MERT, ELIF];

// ---- stories -----------------------------------------------------------------------------------
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const later = (min) => new Date(Date.now() + min * 60000).toISOString();
const st = (id, userId, kind, body, min, extra = {}) => ({ id, userId, kind, body, mediaUrl: null, thumbUrl: null, mediaType: null, width: null, height: null, durationMs: null, createdAt: ago(min), expiresAt: later(24 * 60 - min), seen: false, reaction: null, viewCount: 0, ...extra });
const SUNSET = '<svg xmlns="http://www.w3.org/2000/svg"/>';
const LAKE = SUNSET;
let FIX = { video: null };
const T0 = Date.now();
// Ayşe = the owner's screenshot story (draft A screen 1, iPhone): text "sa", slider, streak, voice, badge.
const A1 = [
  { id: 'tx1', type: 'text', text: 'sa', x: 0.5, y: 0.47, font: 'bold', size: 16, color: '#FFFFFF', bg: 'none', align: 'center', scale: 1.4, rotation: 0 },
  { id: 'sl1', type: 'sticker', kind: 'slider', question: 'Bu akşama ne kadar hazırsın?', icon: 'fire', style: 'color', x: 0.5, y: 0.17, scale: 1, rotation: 0 },
  { id: 'sk1', type: 'sticker', kind: 'streak', peerId: '00000000-0000-4000-8000-0000000000f1', count: 3, tier: 0, x: 0.78, y: 0.36, scale: 1, rotation: 0 },
  { id: 'vo1', type: 'sticker', kind: 'voice', title: 'Oyun gecesi', at: '21:00', startsAt: new Date(T0 + 2 * 3600e3).toISOString(), x: 0.5, y: 0.71, scale: 1, rotation: 0 },
  { id: 'bd1', type: 'sticker', kind: 'badge', badgeId: 'ilk100', name: 'İlk 100', tier: 'efsanevi', serial: 42, x: 0.72, y: 0.85, scale: 1, rotation: 0 },
];
// Can = draft A screen 3: poll, question, mention, countdown + a live voice invite.
const C1 = [
  { id: 'pq1', type: 'sticker', kind: 'poll', question: 'Bu akşam hangi oyun?', options: ['Minecraft', 'Valorant'], style: 'color', x: 0.5, y: 0.17, scale: 1, rotation: 0 },
  { id: 'vo2', type: 'sticker', kind: 'voice', title: 'Oyun gecesi', at: '21:00', startsAt: new Date(T0 - 10 * 60e3).toISOString(), x: 0.5, y: 0.42, scale: 1, rotation: 0 },
  { id: 'qq1', type: 'sticker', kind: 'question', prompt: 'Bu akşam ne oynayalım?', style: 'color', x: 0.5, y: 0.62, scale: 1, rotation: 0 },
  { id: 'mn1', type: 'sticker', kind: 'mention', userId: '00000000-0000-4000-8000-00000000c003', name: 'Ayşe', style: 'color', x: 0.33, y: 0.86, scale: 1, rotation: 0 },
  { id: 'dc1', type: 'sticker', kind: 'deco', icon: 'gamecontroller', color: '#30D158', x: 0.78, y: 0.86, scale: 0.7, rotation: -8 },
];
// Mert = the streak card (desktop, draft A screen 1) with a countdown in the corner.
const M1 = [{ id: 'cd1', type: 'sticker', kind: 'countdown', title: 'Oyun gecesi', style: 'color', endsAt: new Date(T0 + (10 * 24 * 60 + 8 * 60 + 42) * 60e3).toISOString(), x: 0.74, y: 0.86, scale: 0.62, rotation: 0 }];
// Elif = an invite that is over.
const E1 = [{ id: 'vo3', type: 'sticker', kind: 'voice', title: 'Dünkü turnuva', at: '18:00', startsAt: new Date(T0 - 3 * 3600e3).toISOString(), x: 0.5, y: 0.5, scale: 1, rotation: 0 }];
// Own story: the owner's view of an invite.
const O1 = [
  { id: 'tx2', type: 'text', text: 'Bu akşam oyun gecesi!', x: 0.5, y: 0.3, font: 'bold', size: 9, color: '#FFFFFF', bg: 'none', align: 'center', scale: 1, rotation: 0 },
  { id: 'vo9', type: 'sticker', kind: 'voice', title: 'Oyun gecesi', at: '21:00', startsAt: new Date(T0 + 2 * 3600e3).toISOString(), x: 0.5, y: 0.58, scale: 1, rotation: 0 },
];
function feed() {
  return {
    ready: true,
    me: { stories: [st('own1', ME.id, 'text', { text: 'Bu akşam oyun gecesi!', bg: 'night', font: 'bold', align: 'center', layers: O1 }, 30)] },
    people: [
      { user: AYSE, stories: [st('a1', AYSE.id, 'text', { text: 'sa', bg: 'violet', font: 'bold', align: 'center', layers: A1 }, 60)] },
      { user: MERT, stories: [st('m1', MERT.id, 'streak', { peerId: AYSE.id, count: 3, best: 3, tier: 0, startedOn: '2026-12-13', nextMilestone: 7, peer: AYSE, layers: M1 }, 15 * 60)] },
      { user: CAN, stories: [st('c1', CAN.id, 'text', { text: 'Oyun', bg: 'night', font: 'bold', align: 'center', layers: C1 }, 90)] },
      { user: ELIF, stories: [st('e1', ELIF.id, 'text', { text: 'Turnuva', bg: 'sunset', font: 'bold', align: 'center', layers: E1 }, 200)] },
    ].map((p, i) => ({ ...p, latestAt: ago(5 + i * 5), allSeen: false, muted: false })),
  };
}

// ---- sticker state (what the backend would keep) -------------------------------------------------
const calls = [];
const deleted = new Set();
let RES = {};
function resetRes() {
  RES = {
    a1: { sl1: { kind: 'slider', total: 8, average: 62 }, vo1: { kind: 'voice', total: 2, faces: [AYSE, MERT] } },
    m1: { cd1: { kind: 'countdown', mine: false } },
    c1: { pq1: { kind: 'poll', total: 9 }, vo2: { kind: 'voice', total: 3, faces: [ZEYNEP, MERT] }, qq1: { kind: 'question' } },
    e1: { vo3: { kind: 'voice', total: 5, mine: true } },
    own1: { vo9: { kind: 'voice', total: 4, people: [AYSE, CAN, MERT, ZEYNEP].map((u) => ({ user: u, at: ago(3) })) } },
  };
}
resetRes();
const FEATURES = { leave: true, remind: true };
async function storiesApi(req, res, url) {
  const p = url.pathname.replace(/^\/api\/stories/, '') || '/';
  const m = req.method;
  const buf = await readBody(req);
  const call = { m, p, at: Date.now() };
  let mm;
  if (m === 'GET' && p === '/feed') return json(res, 200, feed());
  if (m === 'GET' && (mm = p.match(/^\/user\/(.+)$/))) {
    const id = decodeURIComponent(mm[1]);
    const f = feed();
    if (id === ME.id) return json(res, 200, { ready: true, user: ME, stories: f.me.stories, muted: false });
    const pr = f.people.find((x) => x.user.id === id);
    return pr ? json(res, 200, { ready: true, user: pr.user, stories: pr.stories, muted: false }) : json(res, 404, { code: 'not_found' });
  }
  if (m === 'POST' && /\/view$/.test(p)) return json(res, 200, { ok: true, created: true });
  if (m === 'GET' && /\/viewers$/.test(p)) return json(res, 200, { count: 4, reactions: 0, replies: 0, viewers: [] });
  if (m === 'GET' && (mm = p.match(/^\/([^/]+)\/stickers$/))) {
    await new Promise((r) => setTimeout(r, 150));
    return json(res, 200, { ready: true, owner: mm[1] === 'own1', results: RES[mm[1]] || {}, features: FEATURES });
  }
  if ((m === 'POST' || m === 'DELETE') && (mm = p.match(/^\/([^/]+)\/stickers\/([^/]+)$/))) {
    const body = m === 'POST' ? JSON.parse(buf.toString() || '{}') : null;
    const [, sid, kid] = mm;
    calls.push({ ...call, kind: m === 'POST' ? 'answer' : 'undo', id: sid, sticker: kid, body });
    await new Promise((r) => setTimeout(r, 350));
    const cur = { ...((RES[sid] || {})[kid] || {}) };
    if (cur.kind === 'voice') {
      if (m === 'POST' && !cur.mine) { cur.mine = true; cur.total = (cur.total || 0) + 1; cur.faces = [ME, ...(cur.faces || [])].slice(0, 3); cur.remind = sid !== 'c1'; }
      if (m === 'DELETE' && cur.mine) { delete cur.mine; cur.total = Math.max(0, cur.total - 1); cur.faces = (cur.faces || []).filter((u) => u.id !== ME.id); cur.remind = false; }
    } else if (cur.kind === 'countdown') cur.mine = m === 'POST';
    else if (cur.kind === 'slider') { cur.mine = body.value; cur.total += 1; cur.average = Math.round((cur.average * (cur.total - 1) + body.value) / cur.total); }
    else if (cur.kind === 'poll') { cur.mine = body.choice; cur.total += 1; cur.counts = body.choice === 0 ? [6, 3] : [5, 4]; }
    else if (cur.kind === 'question') cur.mine = body.text;
    RES[sid] = { ...(RES[sid] || {}), [kid]: cur };
    return json(res, 200, { ok: true, stickerId: kid, result: cur, results: { [kid]: cur }, features: FEATURES });
  }
  return json(res, 404, { ok: false, error: 'not_found', code: 'not_found' });
}

function json(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve) => { const parts = []; req.on('data', (c) => parts.push(c)); req.on('end', () => resolve(Buffer.concat(parts))); });
}
function api(p) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/api\/dm-streaks$/.test(p)) return { ready: true, streaks: [{ peerId: MERT.id, count: 30, best: 30, status: 'alive', startedOn: '2026-11-15', doneToday: true, meToday: true, peerToday: true, tier: 4 }, { peerId: AYSE.id, count: 7, best: 9, status: 'alive', startedOn: '2026-12-08', tier: 2 }], best: 30, settings: {} };
  if (/\/api\/special-badges\/catalog$/.test(p)) return { badges: [{ id: 'ilk100', holders: 100, maxHolders: 100 }, { id: 'ekim29', holders: 12 }] };
  if (/\/api\/special-badges\/users\//.test(p)) return { badges: [{ id: 'ilk100', serial: 42, grantedAt: ago(5000) }, { id: 'ekim29', serial: 7, grantedAt: ago(70000) }], equipped: 'ilk100' };
  if (/\/api\/special-badges\/auto$/.test(p)) return { rules: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/friends(\/list)?$/.test(p)) return { friends: FRIENDS };
  const last = p.split('/').filter(Boolean).pop() || 'items';
  const out = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [], prefs: {} };
  out[last] = Array.isArray(out[last]) ? out[last] : [];
  return out;
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.webm': 'video/webm', '.mp4': 'video/mp4', '.wasm': 'application/wasm' };
const API_RE = /^\/(api|auth|friends|groups|servers|calls|media|dm|reports|reactions|admin|health|maintenance|users|notifications|activity|analytics|store|shop|push|me|settings|blocks|presence)(\/|$)/;
function serve(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', '*');
  res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (url.pathname === '/mock/sunset.svg' || url.pathname === '/mock/lake.svg') {
    res.writeHead(200, { 'content-type': 'image/svg+xml' });
    return res.end(url.pathname.endsWith('sunset.svg') ? SUNSET : LAKE);
  }
  if (url.pathname === '/mock/konser.mp4' && FIX.video) {
    const stat = fs.statSync(FIX.video);
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (range) {
      const start = Number(range[1]); const end = range[2] ? Number(range[2]) : stat.size - 1;
      res.writeHead(206, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${stat.size}`, 'content-length': end - start + 1 });
      return fs.createReadStream(FIX.video, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': stat.size });
    return fs.createReadStream(FIX.video).pipe(res);
  }
  if (url.pathname.startsWith('/api/stories')) { storiesApi(req, res, url).catch((e) => json(res, 500, { error: String(e) })); return undefined; }
  const file = path.join(DIST, decodeURIComponent(url.pathname));
  const accept = String(req.headers.accept || '');
  if (url.pathname !== '/' && file.startsWith(DIST) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    return fs.createReadStream(file).pipe(res);
  }
  if (API_RE.test(url.pathname) && !accept.startsWith('text/html')) {
    req.resume();
    req.on('end', () => json(res, 200, api(url.pathname)));
    return undefined;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  return fs.createReadStream(path.join(DIST, 'index.html')).pipe(res);
}
function startServer() {
  const server = http.createServer(serve);
  const io = new Server(server, { cors: { origin: '*' } });
  io.on('connection', (socket) => {
    socket.emit('connected', { user: ME, message: 'ok' });
    socket.emit('friend:list', FRIENDS.map((f) => ({ ...f, lastActivity: ago(30) })));
    socket.emit('friend:requests', []);
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io })));
}

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, light: false },
  'desktop-light': { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, light: true },
  iphone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: false, phone: true },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(page, label, fn, arg, timeoutMs = 12000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeoutMs) {
    try { last = await page.evaluate(fn, arg); } catch (err) { last = `ERR ${err.message}`; }
    if (last && last.ok) return last;
    await sleep(120);
  }
  throw new Error(`${label}: not reached (last ${JSON.stringify(last)})`);
}
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `built-b-${name}.png`) });
}
const lastCall = (kind) => [...calls].reverse().find((c) => c.kind === kind) || null;
async function waitCall(kind, pred = () => true, timeoutMs = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const c = [...calls].reverse().find((x) => x.kind === kind && pred(x));
    if (c) return c;
    await sleep(100);
  }
  return null;
}
const viewerState = () => {
  const r = document.querySelector('.stv-view');
  if (!r) return { ok: false };
  return {
    ok: true,
    id: r.dataset.storyId || null,
    playing: r.dataset.playing,
    phone: r.classList.contains('is-phone'),
    neighbours: r.querySelectorAll('.stv-nb').length,
    segments: r.querySelectorAll('.stv-prog > span').length,
    who: (r.querySelector('.stv-who-n') || {}).textContent || '',
    end: !!r.querySelector('.stv-end'),
    loading: !!r.querySelector('.stv-load'),
    failed: !!r.querySelector('.stv-err'),
    emoji: /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(r.textContent),
  };
};
/** Open the viewer; the story host mounts lazily, so ask again if it did not open. */
async function openView(page, detail) {
  for (let i = 0; i < 4; i += 1) {
    await page.evaluate((d) => window.dispatchEvent(new CustomEvent('descall:story-view', { detail: d })), detail);
    const t0 = Date.now();
    while (Date.now() - t0 < 2500) {
      if (await page.$('.stv-view')) return;
      await sleep(100);
    }
  }
}
const openCompose = (page, detail) => page.evaluate((d) => window.dispatchEvent(new CustomEvent('descall:story-compose', { detail: d })), detail);
/** The fill of every progress bar of the viewer (0..1, from the computed transform). */
function barScales() {
  return [...document.querySelectorAll('.stv-view .stv-prog > span > i')].map((i) => {
    const m = getComputedStyle(i).transform;
    if (!m || m === 'none') return 1;
    const a = Number((m.match(/matrix\(([^,]+)/) || [])[1]);
    return Number.isFinite(a) ? Math.round(a * 100) / 100 : -1;
  });
}

async function waitStory(page, id, label) {
  return waitFor(page, `${label || 'story'} ${id}`, (want) => {
    const s = document.querySelector('.stv-view');
    return { ok: !!s && s.dataset.storyId === want && !s.querySelector('.stv-load'), id: s && s.dataset.storyId };
  }, id);
}
async function closeViewer(page) {
  await page.keyboard.press('Escape');
  await waitFor(page, 'viewer closed', () => ({ ok: !document.querySelector('.stv-view') }));
}
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}
async function waitCall(kind, pred = () => true, timeoutMs = 6000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const c = [...calls].reverse().find((x) => x.kind === kind && pred(x));
    if (c) return c;
    await sleep(80);
  }
  return null;
}
const voiceState = (id) => {
  const el = document.querySelector(`.stv-view [data-layer="${id}"] [data-testid="ste-voice"]`);
  return el ? { ok: true, state: el.dataset.state, text: el.textContent, buttons: [...el.querySelectorAll('button')].map((b) => b.dataset.testid) } : { ok: false };
};
/** The viewer's own pause button, so the checks never race the story's auto-advance. */
async function hold(page, on) {
  await page.evaluate((want) => {
    const b = document.querySelector('.stv-view button.stv-tool[aria-pressed]');
    if (b && (b.getAttribute('aria-pressed') === 'true') !== want) b.click();
  }, on);
  await sleep(150);
}

DEV['desktop-1920'] = { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, light: false };
DEV.iphone.viewport = { width: 393, height: 852 };
DEV.iphone.deviceScaleFactor = 3;

async function runDevice(browser, dev, { reduced = false } = {}) {
  const d = DEV[dev];
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: !!d.isMobile, hasTouch: !!d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark', reducedMotion: reduced ? 'reduce' : 'no-preference' });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(BASE)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([api, me]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    window.__events = [];
    for (const ev of ['descall:story-voice-enter', 'descall:open-profile']) {
      window.addEventListener(ev, (e) => {
        window.__events.push({ ev, id: e.detail && e.detail.user && e.detail.user.id });
        // The app would ring the owner here (useStoryVoiceEnter, covered by voiceInvite.selftest);
        // a real call in headless Chrome stops its frames, so the e2e records the hand-off only.
        if (ev === 'descall:story-voice-enter') e.stopImmediatePropagation();
      });
    }
    if (!sessionStorage.getItem('st-init')) {
      sessionStorage.setItem('st-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
    }
  }, [BASE, ME]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const problems = [];
  const tag = `${dev}${reduced ? '-reduced' : ''}`;
  const check = (cond, msg) => { if (!cond) problems.push(`${tag}: ${msg}`); else log(`${tag}: ok - ${msg}`); };
  resetRes();
  calls.length = 0;
  try {
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} app`, () => ({ ok: !!document.querySelector('.app-root, .main-panel') }), null, 30000);
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 20000);
    await sleep(1200);

    // ---- Ayşe: slider + streak + voice + badge -------------------------------------------------
    await openView(page, { userId: AYSE.id });
    await waitStory(page, 'a1', 'mixed');
    if (!reduced) await hold(page, true);
    if (reduced) {
      const m = await page.evaluate(() => { const el = document.querySelector('.stv-view .ste-layers.is-enter > .ste-ly > *'); const cs = el && getComputedStyle(el); return cs ? { name: cs.animationName, dur: cs.animationDuration, delay: cs.animationDelay } : null; });
      check(m && m.name === 'ste-fade' && parseFloat(m.dur) <= 0.12 && parseFloat(m.delay) === 0, `Reduce Motion: stickers only fade in 120 ms (${JSON.stringify(m)})`);
      await closeViewer(page);
      return problems;
    }
    const anim = await page.evaluate(() => [...document.querySelectorAll('.stv-view .ste-layers.is-enter > .ste-ly > *')].map((el) => { const cs = getComputedStyle(el); return [cs.animationName, cs.animationDuration, cs.animationIterationCount, cs.animationDelay]; }));
    check(anim.length >= 4 && anim.every((a) => a[0] === 'ste-rise' && a[1] === '0.24s' && a[2] === '1'), `stickers rise once in 240 ms (${JSON.stringify(anim.slice(0, 3))})`);
    check(anim.length > 2 && parseFloat(anim[2][3]) > parseFloat(anim[1][3]), 'staggered 60 ms apart');
    const infinite = await page.evaluate(() => [...document.querySelectorAll('.stv-view .ste-layers *')].filter((el) => getComputedStyle(el).animationIterationCount === 'infinite').length);
    check(infinite === 0, `no infinite animation on stickers (${infinite})`);
    const badge = await page.evaluate(() => (document.querySelector('.stv-view [data-layer="bd1"]') || {}).textContent || '');
    check(/EFSANEVİ · #0042/.test(badge) && !/İlk 100/.test(badge), `badge says tier + serial once ("${badge}")`);
    let vs = await waitFor(page, 'voice idle', voiceState, 'vo1');
    check(vs.state === 'idle' && vs.buttons.includes('ste-voice-join'), `voice idle with Katıl (${vs.state})`);
    await hold(page, false);
    await sleep(500);
    await shot(page, `built-a-${dev}-1-before`);
    await hold(page, true);

    // A tap on a sticker body (not a button) keeps the story.
    const body = await page.$('.stv-view [data-layer="vo1"] .ste-vb');
    const bb = await body.boundingBox();
    if (d.hasTouch) await page.touchscreen.tap(bb.x + 10, bb.y + bb.height / 2); else await page.mouse.click(bb.x + 10, bb.y + bb.height / 2);
    await sleep(700);
    let id = await page.evaluate(() => document.querySelector('.stv-view').dataset.storyId);
    check(id === 'a1', `tapping a sticker body does not turn the page (${id})`);

    // Slider: a tap without a drag sends nothing; a drag sends ~600 ms after release.
    const rng = await page.$('.stv-view [data-testid="ste-slider"]');
    const rb = await rng.boundingBox();
    const y = rb.y + rb.height / 2;
    const drag = async (fromK, toK) => {
      if (d.hasTouch) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rb.x + rb.width * fromK, y }] });
        for (let i = 1; i <= 6; i += 1) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: rb.x + rb.width * (fromK + ((toK - fromK) * i) / 6), y }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
      } else {
        await page.mouse.move(rb.x + rb.width * fromK, y);
        await page.mouse.down();
        if (toK !== fromK) await page.mouse.move(rb.x + rb.width * toK, y, { steps: 6 });
        await page.mouse.up();
      }
    };
    await drag(0.2, 0.2);
    await sleep(1100);
    check(!calls.some((c) => c.kind === 'answer' && c.sticker === 'sl1'), 'slider: a tap is not an answer');
    const released = Date.now();
    await drag(0.5, 0.86);
    const sa = await waitCall('answer', (c) => c.sticker === 'sl1');
    check(sa && sa.body.value >= 75 && sa.at - released >= 500, `slider sends after the release (${sa && sa.body.value}, ${sa && sa.at - released} ms)`);
    await waitFor(page, 'slider result', () => { const t = (document.querySelector('.stv-view [data-testid="ste-slider-meta"]') || {}).textContent || ''; return { ok: /Sen %\d+ · ortalama %\d+ · 9 kişi/.test(t), t }; });

    // Voice: Katıl -> Katılıyorsun + Vazgeç (optimistic) -> Vazgeç -> Katıl again.
    await page.click('.stv-view [data-testid="ste-voice-join"]');
    vs = await waitFor(page, 'joined at once', (sid) => { const el = document.querySelector(`.stv-view [data-layer="${sid}"] [data-testid="ste-voice"]`); return { ok: !!el && el.dataset.state === 'joined', state: el && el.dataset.state }; }, 'vo1', 300);
    check(vs.ok, 'Katıl turns into Katılıyorsun at once');
    const ja = await waitCall('answer', (c) => c.sticker === 'vo1');
    check(ja && ja.body.join === true && typeof ja.body.startsAt === 'string', `POST join with startsAt (${ja && JSON.stringify(ja.body)})`);
    vs = await waitFor(page, 'joined + remind', (sid) => { const el = document.querySelector(`.stv-view [data-layer="${sid}"] [data-testid="ste-voice"]`); const t = el ? el.textContent : ''; return { ok: /Katılıyorsun/.test(t) && /hatırlatacağız/.test(t) && !!el.querySelector('[data-testid="ste-voice-leave"]'), t }; }, 'vo1');
    check(vs.ok, `joined: reminder line + Vazgeç (${vs.t})`);
    await hold(page, false);
    await sleep(700);
    await shot(page, `built-a-${dev}-1-after`);
    await hold(page, true);
    await page.click('.stv-view [data-testid="ste-voice-leave"]');
    const und = await waitCall('undo', (c) => c.sticker === 'vo1');
    check(!!und, 'Vazgeç sends DELETE');
    vs = await waitFor(page, 'left', (sid) => { const el = document.querySelector(`.stv-view [data-layer="${sid}"] [data-testid="ste-voice"]`); return { ok: !!el && el.dataset.state === 'idle' }; }, 'vo1');
    check(vs.ok, 'back to Katıl after Vazgeç (never stuck)');
    id = await page.evaluate(() => document.querySelector('.stv-view').dataset.storyId);
    check(id === 'a1', 'answering never moves the story');
    await closeViewer(page);

    // ---- Mert: streak card avatars + countdown Hatırlat ---------------------------------------------
    await openView(page, { userId: MERT.id });
    await waitStory(page, 'm1', 'streak');
    await hold(page, true);
    await sleep(400);
    const av = await page.evaluate(() => [...document.querySelectorAll('.stv-view .stv-card .stv-cav')].map((c) => { const a = c.querySelector('.ui-avatar'); const r1 = c.getBoundingClientRect(); const r2 = a.getBoundingClientRect(); return [Math.round(r1.width), Math.round(r2.width), Math.round(r2.left - r1.left)]; }));
    check(av.length === 2 && av.every(([ring, face, off]) => Math.abs(ring - face) <= 1 && Math.abs(off) <= 1), `streak faces fill their rings (${JSON.stringify(av)})`);
    await page.click('.stv-view [data-testid="ste-countdown-remind"]');
    const ra = await waitCall('answer', (c) => c.sticker === 'cd1');
    check(ra && ra.body.remind === true, 'countdown Hatırlat sends remind');
    await waitFor(page, 'reminder on', () => ({ ok: /Hatırlatıcı açık/.test((document.querySelector('.stv-view [data-layer="cd1"]') || {}).textContent || '') }));
    await hold(page, false);
    await sleep(500);
    await shot(page, `built-a-${dev}-2-streak-countdown`);
    await closeViewer(page);

    // ---- Can: live invite, poll, question, mention -------------------------------------------
    await openView(page, { userId: CAN.id });
    await waitStory(page, 'c1', 'live');
    await hold(page, true);
    vs = await waitFor(page, 'live', voiceState, 'vo2');
    check(vs.state === 'live' && /Şimdi canlı/.test(vs.text) && vs.buttons.includes('ste-voice-enter'), `live: "Şimdi canlı" + Sese gir for someone who has not joined (${vs.state})`);
    await page.click('.stv-view [data-testid="ste-poll-0"]');
    await waitFor(page, 'poll result', () => { const t = (document.querySelector('.stv-view [data-layer="pq1"]') || {}).textContent || ''; return { ok: /%67/.test(t) && /%33/.test(t), t }; }, null, 4000);
    const grow = await page.evaluate(() => [...document.querySelectorAll('.stv-view [data-layer="pq1"] .ste-bar')].map((b) => getComputedStyle(b).transform));
    check(grow.every((x) => x.startsWith('matrix(')), `poll bars drawn with transform (${grow.join(' | ')})`);
    await page.click('.stv-view [data-testid="ste-question-open"]');
    await page.fill('.stv-view [data-testid="ste-question-input"]', 'Minecraft, yeni sunucu');
    await page.keyboard.press('Enter');
    await waitFor(page, 'question sent', () => ({ ok: /Yanıtın gitti/.test((document.querySelector('.stv-view [data-layer="qq1"]') || {}).textContent || '') }));
    await hold(page, false);
    await sleep(600);
    await shot(page, `built-a-${dev}-3-live-poll-question`);
    await hold(page, true);
    await page.click('.stv-view [data-testid="ste-voice-enter"]');
    const jl = await waitCall('answer', (c) => c.sticker === 'vo2');
    check(jl && jl.body.join === true, 'Sese gir joins first');
    await waitFor(page, 'viewer closed for voice', () => ({ ok: !document.querySelector('.stv-view') }));
    const ev = await page.evaluate(() => window.__events.find((e) => e.ev === 'descall:story-voice-enter'));
    check(ev && ev.id === CAN_ID, `Sese gir hands the owner to the app (${JSON.stringify(ev)})`);
    await clearAll(page);

    // Mention opens the profile.
    await openView(page, { userId: CAN.id });
    await waitStory(page, 'c1', 'mention');
    await hold(page, true);
    await page.click('.stv-view [data-testid="ste-mention"]');
    await waitFor(page, 'viewer closed for profile', () => ({ ok: !document.querySelector('.stv-view') }));
    await sleep(200);
    const evs = await page.evaluate(() => window.__events.slice());
    const pe = evs.find((e) => e.ev === 'descall:open-profile');
    check(pe && pe.id === AYSE.id, `mention opens that profile (${JSON.stringify(evs)})`);
    await clearAll(page);

    // ---- Elif: an invite that is over --------------------------------------------------------
    await openView(page, { userId: ELIF.id });
    await waitStory(page, 'e1', 'ended');
    vs = await waitFor(page, 'ended', voiceState, 'vo3');
    check(vs.state === 'ended' && vs.buttons.length === 0 && /sona erdi/.test(vs.text), `ended: says so, no button (${vs.text})`);
    await closeViewer(page);

    // ---- own story: the owner's view ----------------------------------------------------------
    await openView(page, { userId: ME.id });
    await waitStory(page, 'own1', 'own');
    await hold(page, true);
    vs = await waitFor(page, 'owner', (sid) => { const el = document.querySelector(`.stv-view [data-layer="${sid}"] [data-testid="ste-voice"]`); return el && /katılıyor/.test(el.textContent) ? { ok: true, state: el.dataset.state, text: el.textContent, buttons: [...el.querySelectorAll('button')].map((b) => b.dataset.testid) } : { ok: false }; }, 'vo9');
    check(vs.state === 'owner' && /4 kişi katılıyor/.test(vs.text) && vs.buttons.includes('ste-voice-see'), `owner: who comes + Gör (${vs.text})`);
    await hold(page, false);
    await sleep(300);
    await shot(page, `built-a-${dev}-4-own`);
    await hold(page, true);
    await page.click('.stv-view [data-testid="ste-voice-see"]');
    await waitFor(page, 'sticker answers sheet', () => ({ ok: !!document.querySelector('.stv-view .stv-vs, .stv-view .stv-psheet, .stv-view [role="tablist"]') }));
    check(true, 'Gör opens the answers sheet');
    await closeViewer(page).catch(async () => { await page.keyboard.press('Escape'); await closeViewer(page); });

    check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  } catch (err) {
    problems.push(`${tag}: ${String(err.message).split('\n')[0]}`);
    try { await shot(page, `zz-fail-${tag}`); } catch { /* ignore */ }
  } finally {
    await ctx.close();
  }
  return problems;
}
const CAN_ID = CAN.id;
async function clearAll(page) {
  await page.evaluate(() => { window.__events.length = 0; });
  await sleep(300);
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    console.log(`[e2e-stickers] FAIL no build at ${DIST}`);
    process.exit(1);
  }
  const { server, io } = await startServer();
  const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.env.CHROME_ARGS ? process.env.CHROME_ARGS.split(' ') : [])] });
  const problems = [];
  try {
    for (const dev of DEVICES) problems.push(...(await runDevice(browser, dev)));
    problems.push(...(await runDevice(browser, DEVICES[0], { reduced: true })));
  } finally {
    await browser.close();
    io.close();
    server.close();
  }
  if (problems.length) {
    console.log(`[e2e-stickers] FAIL ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log('[e2e-stickers] OK');
  process.exit(0);
})();
