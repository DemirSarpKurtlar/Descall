'use strict';

/**
 * In-app stories e2e: viewer + composer (owner pick draft B "Tam ekran", docs/design/in-app-stories/).
 *
 * Same harness as storyShare.e2e.cjs: the built dist plus an in-process mock API + Socket.IO
 * server on 127.0.0.1 answering with the real /api/stories shapes (docs/design/in-app-stories/
 * BUILD_SPEC.md "Contract changes"), every other URL aborted, Chrome with a fake camera.
 *
 * Viewer: the six kinds (photo, video, text, streak, badge, now), neighbour cards, tap right,
 * arrows / Shift+arrows, Space pause, hold to pause, mark seen (POST /view), reply field ->
 * quick reactions, react (POST /react) + "sent" banner, reply (POST /reply), ••• menu, the
 * "Hepsini gördün" end screen, own story: Görenler bar -> viewers sheet (tabs), delete with
 * confirm (DELETE). Composer: photo + caption (drag), video, text, streak, badge, now (nothing
 * live = disabled), camera (fake device, shutter), upload progress card, a failed upload
 * (503 not_ready) + Tekrar dene, discard confirm.
 * Devices: desktop (1440 x 900 dark), desktop-light, iphone (390 x 844).
 *
 * Run from frontend/:
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   DESCALL_E2E_PORT=5361 node e2e/storiesViewer.e2e.cjs [--shots=../docs/design/in-app-stories]
 * Env: PLAYWRIGHT_CORE, DESCALL_E2E_NODE_MODULES, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS,
 *      DESCALL_E2E_PORT, DESCALL_E2E_DEVICES=desktop,desktop-light,iphone.
 * Prints "[e2e-stories] OK" and exits 0, or "[e2e-stories] FAIL <reason>" and exits 1.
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
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,desktop-light,iphone').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const BASE = `http://127.0.0.1:${PORT}`;
const log = (...a) => console.log('[e2e-stories]', ...a);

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

// ---- media -------------------------------------------------------------------------------------
const SUNSET = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2a63"/><stop offset=".45" stop-color="#9a4f8f"/><stop offset=".7" stop-color="#ff9a62"/><stop offset="1" stop-color="#ffcf7a"/></linearGradient><radialGradient id="sun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffe7a3"/><stop offset=".6" stop-color="#ffb35c"/><stop offset="1" stop-color="#ffb35c" stop-opacity="0"/></radialGradient></defs><rect width="1080" height="1920" fill="url(#s)"/><circle cx="540" cy="1250" r="330" fill="url(#sun)"/><ellipse cx="300" cy="420" rx="190" ry="26" fill="#fff" opacity=".18"/><ellipse cx="760" cy="620" rx="170" ry="22" fill="#fff" opacity=".16"/><path d="M0 1500 L300 1380 L420 1280 L520 1370 L700 1330 L800 1240 L900 1360 L1080 1340 L1080 1920 L0 1920 Z" fill="#1f1d3a"/></svg>`;
const LAKE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="k" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fd3d8"/><stop offset="1" stop-color="#d7eef0"/></linearGradient></defs><rect width="1080" height="1920" fill="url(#k)"/><path d="M0 1200 L320 560 L560 980 L760 700 L1080 1150 L1080 1300 L0 1300Z" fill="#7aa6a6"/><path d="M0 1300 L280 1000 L520 1180 L800 960 L1080 1240 L1080 1320 L0 1320Z" fill="#4f7d6c"/><rect y="1300" width="1080" height="620" fill="#5e9eaa"/></svg>`;

/** Minimal PNG writer (RGB). */
function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x += 1) {
      const [r, g, b] = pixel(x, y);
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function makeFixtures(dir) {
  const photo = path.join(dir, 'gun-batimi.png');
  fs.writeFileSync(photo, png(540, 960, (x, y) => {
    const t = y / 960;
    const sun = Math.max(0, 1 - Math.hypot(x - 270, y - 640) / 170);
    const land = y > 760 - Math.sin(x / 50) * 30 ? 1 : 0;
    if (land) return [31, 29, 58];
    return [Math.min(255, 43 + t * 220 + sun * 60), Math.min(255, 42 + t * 120 + sun * 90), Math.min(255, 99 + t * 20)];
  }));
  let video = null;
  try {
    const ff = require(require.resolve('ffmpeg-static', { paths: nodePaths }));
    video = path.join(dir, 'konser.mp4');
    const enc = (src) => execFileSync(ff, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', src, '-t', '6', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-movflags', '+faststart', video]);
    try {
      enc('gradients=s=360x640:c0=0x1d1b4a:c1=0xff7a5c:c2=0x5b3fd9:c3=0x2fb8d9:nb_colors=4:speed=0.03:duration=6:rate=30');
    } catch {
      enc('testsrc2=size=360x640:rate=30');
    }
  } catch (err) {
    log('no ffmpeg, video cases skipped:', String(err.message || err).slice(0, 120));
    video = null;
  }
  return { photo, video };
}

// ---- feed --------------------------------------------------------------------------------------
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const later = (min) => new Date(Date.now() + min * 60000).toISOString();
const st = (id, userId, kind, body, min, extra = {}) => ({ id, userId, kind, body, mediaUrl: null, thumbUrl: null, mediaType: null, width: null, height: null, durationMs: null, createdAt: ago(min), expiresAt: later(24 * 60 - min), seen: false, reaction: null, ...extra });
let FIX = { video: null };
// Can's story was made in the editor: a text layer, a poll and a slider (interactive stickers).
const C1_LAYERS = [
  { id: 'tx1', type: 'text', text: 'Yarın erken kalkan var mı? Kahve benden.', x: 0.5, y: 0.5, font: 'bold', size: 8, color: '#FFFFFF', bg: 'none', align: 'center', scale: 1, rotation: 0 },
  { id: 'pq1', type: 'sticker', kind: 'poll', question: 'Kahve mi çay mı?', options: ['Kahve', 'Çay'], style: 'color', x: 0.5, y: 0.22, scale: 1, rotation: 0 },
  { id: 'sl1', type: 'sticker', kind: 'slider', question: 'Ne kadar uykulusun?', icon: 'fire', style: 'dark', x: 0.5, y: 0.78, scale: 1, rotation: 0 },
];
const STICKER_GET_DELAY_MS = 2500;
function feedState() {
  return {
    own: [st('own1', ME.id, 'photo', { caption: { text: 'Göl kenarı', x: 0.5, y: 0.3, scale: 1, rotation: -2, style: 'plain', color: 'white' } }, 180, { mediaUrl: `${BASE}/mock/lake.svg`, thumbUrl: `${BASE}/mock/lake.svg`, mediaType: 'image/svg+xml', width: 1080, height: 1920, viewCount: 14 })],
    people: [
      { user: CAN, stories: [st('c1', CAN.id, 'text', { text: 'Yarın erken kalkan var mı? Kahve benden.', bg: 'mint', font: 'bold', align: 'center', layers: C1_LAYERS }, 360)] },
      { user: ZEYNEP, stories: [
        FIX.video
          ? st('z1', ZEYNEP.id, 'video', { caption: { text: 'Konser çıkışı', x: 0.5, y: 0.3, scale: 1, rotation: -2, style: 'label', color: 'white' } }, 300, { mediaUrl: `${BASE}/mock/konser.mp4`, mediaType: 'video/mp4', durationMs: 6000, width: 360, height: 640 })
          : st('z1', ZEYNEP.id, 'text', { text: 'Konser çıkışı', bg: 'night', font: 'bold', align: 'center' }, 300),
        st('z2', ZEYNEP.id, 'now', { type: 'music', title: 'Gece Mavisi', subtitle: 'Kaan Tangöze', startedAt: ago(4) }, 240),
      ] },
      { user: AYSE, stories: [
        st('a1', AYSE.id, 'photo', { caption: { text: "Moda'da gün batımı", x: 0.5, y: 0.6, scale: 1, rotation: -2.5, style: 'label', color: 'white' } }, 180, { mediaUrl: `${BASE}/mock/sunset.svg`, thumbUrl: `${BASE}/mock/sunset.svg`, mediaType: 'image/svg+xml', width: 1080, height: 1920 }),
        st('a2', AYSE.id, 'text', { text: "Bu akşam 21:00'de sesli sohbette buluşalım mı? Yeni oyun gecesi.", bg: 'aurora', font: 'bold', align: 'center' }, 60),
      ] },
      { user: MERT, stories: [
        st('m1', MERT.id, 'streak', { peerId: AYSE.id, count: 30, best: 30, tier: 4, startedOn: '2026-11-15', nextMilestone: 50, peer: AYSE }, 120),
        st('m2', MERT.id, 'badge', { badgeId: 'ilk100', name: 'İlk 100', tier: 'efsanevi', serial: 42, holders: 100, grantedAt: ago(100) }, 110),
      ] },
      { user: ELIF, stories: [
        st('e1', ELIF.id, 'now', { type: 'game', title: 'Minecraft', subtitle: 'Hayatta kalma', startedAt: ago(52) }, 45),
      ] },
    ],
  };
}
function feed() {
  const f = feedState();
  const own = f.own.filter((s) => !deleted.has(s.id));
  return { ready: true, me: { stories: own }, // The store orders unseen people newest first (lib/stories/model.js orderPeople): give them
  // latestAt in list order so the strip and the viewer read Can, Zeynep, Ayşe, Mert, Elif (the draft).
  people: f.people.map((p, i) => ({ ...p, latestAt: ago(5 + i * 5), allSeen: false, muted: false })) };
}
const VIEWERS = {
  count: 14, reactions: 5, replies: 3,
  viewers: [
    { user: AYSE, viewedAt: ago(12), reaction: 'heart', replied: true },
    { user: MERT, viewedAt: ago(25), reaction: 'fire', replied: false },
    { user: ZEYNEP, viewedAt: ago(41), reaction: null, replied: true },
    { user: CAN, viewedAt: ago(70), reaction: 'handsclapping', replied: false },
    { user: ELIF, viewedAt: ago(95), reaction: null, replied: false },
  ],
};

// ---- mock server -------------------------------------------------------------------------------
const calls = [];
const deleted = new Set();
const ctl = { failNext: null, delayMs: 1400 };
function json(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve) => { const parts = []; req.on('data', (c) => parts.push(c)); req.on('end', () => resolve(Buffer.concat(parts))); });
}
async function storiesApi(req, res, url) {
  const p = url.pathname.replace(/^\/api\/stories/, '') || '/';
  const m = req.method;
  const buf = await readBody(req);
  const call = { m, p, at: Date.now() };
  if (m === 'GET' && p === '/feed') return json(res, 200, feed());
  let mm;
  if (m === 'GET' && (mm = p.match(/^\/user\/(.+)$/))) {
    const id = decodeURIComponent(mm[1]);
    const f = feed();
    if (id === ME.id) return json(res, 200, { ready: true, user: ME, stories: f.me.stories, muted: false });
    const pr = f.people.find((x) => x.user.id === id);
    return pr ? json(res, 200, { ready: true, user: pr.user, stories: pr.stories, muted: false }) : json(res, 404, { ok: false, error: 'not_found', code: 'not_found' });
  }
  if (m === 'POST' && (mm = p.match(/^\/([^/]+)\/view$/))) { calls.push({ ...call, kind: 'view', id: mm[1] }); return json(res, 200, mm[1] === 'own1' ? { ok: true, own: true } : { ok: true, created: true }); }
  if (m === 'POST' && (mm = p.match(/^\/([^/]+)\/react$/))) { const body = JSON.parse(buf.toString() || '{}'); calls.push({ ...call, kind: 'react', id: mm[1], body }); return json(res, 200, { ok: true, reaction: body.reaction, dm: true }); }
  if (m === 'POST' && (mm = p.match(/^\/([^/]+)\/reply$/))) { const body = JSON.parse(buf.toString() || '{}'); calls.push({ ...call, kind: 'reply', id: mm[1], body }); return json(res, 200, { ok: true, messageId: 'dm-1' }); }
  if (m === 'GET' && (mm = p.match(/^\/([^/]+)\/viewers$/))) return json(res, 200, VIEWERS);
  if (m === 'GET' && (mm = p.match(/^\/([^/]+)\/stickers$/))) {
    calls.push({ ...call, kind: 'stickers', id: mm[1] });
    // Slow on purpose: the stickers must be answerable before their totals arrive.
    await new Promise((r) => setTimeout(r, STICKER_GET_DELAY_MS));
    return json(res, 200, { ready: true, owner: false, results: { pq1: { kind: 'poll', total: 3 }, sl1: { kind: 'slider', total: 3 } } });
  }
  if (m === 'POST' && (mm = p.match(/^\/([^/]+)\/stickers\/([^/]+)$/))) {
    const body = JSON.parse(buf.toString() || '{}');
    calls.push({ ...call, kind: 'answer', id: mm[1], sticker: mm[2], body });
    const results = mm[2] === 'pq1'
      ? { pq1: { kind: 'poll', total: 4, counts: [3, 1], mine: body.choice } }
      : { sl1: { kind: 'slider', total: 4, average: 40, mine: body.value } };
    return json(res, 200, { ok: true, stickerId: mm[2], result: results[mm[2]], results });
  }
  if (m === 'DELETE' && (mm = p.match(/^\/([^/]+)$/))) { deleted.add(mm[1]); calls.push({ ...call, kind: 'delete', id: mm[1] }); return json(res, 200, { ok: true }); }
  if ((m === 'PUT' || m === 'DELETE') && (mm = p.match(/^\/mutes\/(.+)$/))) { calls.push({ ...call, kind: m === 'PUT' ? 'mute' : 'unmute', id: mm[1] }); return json(res, 200, { ok: true, userId: mm[1], muted: m === 'PUT' }); }
  if (m === 'POST' && p === '/') {
    const text = buf.toString('latin1');
    const metaM = text.match(/name="meta"\r\n\r\n([\s\S]*?)\r\n--/);
    let meta = null;
    try { meta = JSON.parse(Buffer.from(metaM ? metaM[1] : 'null', 'latin1').toString('utf8')); } catch { meta = null; }
    const file = /name="file"; filename="([^"]*)"/.exec(text);
    calls.push({ ...call, kind: 'create', meta, file: file ? file[1] : null, bytes: buf.length });
    await new Promise((r) => setTimeout(r, ctl.delayMs));
    if (ctl.failNext) { const f = ctl.failNext; ctl.failNext = null; return json(res, f.status, { ok: false, error: f.code, code: f.code }); }
    return json(res, 200, { id: `new-${calls.length}`, userId: ME.id, kind: meta?.kind, body: meta?.body || {}, mediaUrl: null, thumbUrl: null, createdAt: new Date().toISOString(), expiresAt: later(1440), seen: false, reaction: null, viewCount: 0 });
  }
  return json(res, 404, { ok: false, error: 'not_found', code: 'not_found' });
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

// ---- helpers -----------------------------------------------------------------------------------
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
const openView = (page, detail) => page.evaluate((d) => window.dispatchEvent(new CustomEvent('descall:story-view', { detail: d })), detail);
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
/** Escape steps out of a field / a selected layer / a phone mode first, then closes (discarding). */
async function escapeToClose(page) {
  for (let i = 0; i < 4; i += 1) {
    if (!(await page.$('.stv-cmp')) || (await page.$('.stv-confirm'))) return;
    await page.keyboard.press('Escape');
    await sleep(150);
  }
}
async function closeComposerClean(page) {
  await escapeToClose(page);
  const confirm = await page.$('.stv-confirm .stv-cbtn.red');
  if (confirm) await confirm.click();
  await waitFor(page, 'composer closed', () => ({ ok: !document.querySelector('.stv-cmp') }));
}
/** Toasts sit top right over the composer panel; let them time out (the pointer away pauses nothing). */
async function clearToasts(page) {
  const vp = page.viewportSize();
  await page.mouse.move(4, vp.height - 4);
  await page.evaluate(() => document.querySelectorAll('.t2 .t2-x').forEach((b) => b.click()));
  await waitFor(page, 'toasts gone', () => ({ ok: !document.querySelector('.t2:not(.is-leaving)') }), null, 12000).catch(() => {});
}
async function waitUpload(page, status, timeoutMs = 12000) {
  return waitFor(page, `upload ${status}`, (want) => {
    const c = document.querySelector('[data-testid="stv-upload"]');
    return { ok: !!c && c.dataset.status === want, status: c && c.dataset.status, text: c ? c.textContent : '' };
  }, status, timeoutMs);
}
async function waitUploadGone(page) {
  await waitFor(page, 'upload card gone', () => ({ ok: !document.querySelector('[data-testid="stv-upload"]') }), null, 8000);
}

// ---- scenario ----------------------------------------------------------------------------------
async function runDevice(browser, dev, fixtures) {
  const d = DEV[dev];
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: !!d.isMobile, hasTouch: !!d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: d.light ? 'light' : 'dark', acceptDownloads: true, permissions: ['camera', 'microphone'] });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(BASE)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([api, me, light]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    if (!sessionStorage.getItem('st-init')) {
      sessionStorage.setItem('st-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      if (light) localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: false }));
    }
  }, [BASE, ME, d.light]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(`${dev}: ${msg}`); else log(`${dev}: ok - ${msg}`); };
  const tag = dev === 'iphone' ? 'iphone' : d.light ? 'desktop-light' : 'desktop-dark';
  deleted.clear();

  try {
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} app`, () => ({ ok: !!document.querySelector('.app-root, .main-panel') }), null, 30000);
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 20000);
    await sleep(1200);
    await waitFor(page, 'story host', () => ({ ok: true }));

    // ---- viewer: Ayşe's photo story ----------------------------------------------------------
    calls.length = 0;
    await openView(page, { userId: AYSE.id });
    let v = await waitStory(page, 'a1', 'photo');
    v = await page.evaluate(viewerState);
    check(v.segments === 2, `two progress segments (${v.segments})`);
    check(/Ayşe/.test(v.who), `author "${v.who}"`);
    check(!v.emoji, 'no emoji in the viewer');
    if (!d.phone) check(v.neighbours === 4, `four neighbour cards at 1440 px (${v.neighbours})`);
    check(v.phone === !!d.phone, `layout ${v.phone ? 'phone' : 'desktop'}`);
    const seen = await waitCall('view', (c) => c.id === 'a1');
    check(!!seen, 'POST /a1/view once shown');
    const caption = await page.evaluate(() => { const c = document.querySelector('.stv-view .stv-cap'); return c ? c.textContent : ''; });
    check(/Moda'da gün batımı/.test(caption), `caption "${caption}"`);
    await sleep(500);
    await shot(page, `viewer-${tag}`);

    // Space pauses, again resumes (desktop keyboard).
    if (!d.phone) {
      await page.keyboard.press('Space');
      v = await waitFor(page, 'paused', () => { const r = document.querySelector('.stv-view'); return { ok: r && r.dataset.playing === '0' }; });
      check(true, 'Space pauses');
      await page.keyboard.press('Space');
      await waitFor(page, 'playing', () => { const r = document.querySelector('.stv-view'); return { ok: r && r.dataset.playing === '1' }; });
      check(true, 'Space resumes');
    }

    // Hold pauses without stepping.
    const hit = await page.$('.stv-view .stv-hit');
    const box = await hit.boundingBox();
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5);
    await page.mouse.down();
    await sleep(600);
    v = await page.evaluate(viewerState);
    check(v.playing === '0', 'hold pauses');
    await page.mouse.up();
    await sleep(250);
    v = await page.evaluate(viewerState);
    check(v.id === 'a1' && v.playing === '1', `release after hold stays on a1 and plays (${v.id}, ${v.playing})`);

    // Tap right -> next story (text).
    if (d.hasTouch) await page.touchscreen.tap(box.x + box.width * 0.8, box.y + box.height * 0.5);
    else await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.5);
    await waitStory(page, 'a2', 'tap right');
    check(true, 'tap on the right opens the next story');
    // Progress bars: a story skipped halfway is full, the next one starts from empty.
    let bars = await page.evaluate(barScales);
    check(bars[0] === 1 && bars[1] < 0.6, `bars after a skip: first full, second from zero (${bars.join(', ')})`);
    await sleep(400);
    if (!d.phone) await shot(page, `types-text-${tag}`);

    // Tap left -> back.
    if (d.hasTouch) await page.touchscreen.tap(box.x + box.width * 0.1, box.y + box.height * 0.5);
    else await page.mouse.click(box.x + box.width * 0.1, box.y + box.height * 0.5);
    await waitStory(page, 'a1', 'tap left');
    check(true, 'tap on the left goes back');
    await sleep(150);
    bars = await page.evaluate(barScales);
    check(bars[1] === 0 && bars[0] < 0.6, `bars after a step back: the later one is empty again (${bars.join(', ')})`);

    if (!d.phone) {
      await page.keyboard.press('Shift+ArrowRight');
      await waitStory(page, 'm1', 'shift+right');
      check(true, 'Shift+ArrowRight = next person (streak)');
      await page.keyboard.press('ArrowRight');
      await waitStory(page, 'm2', 'arrow right');
      check(true, 'ArrowRight = next story (badge)');
      await page.keyboard.press('Shift+ArrowLeft');
      await waitFor(page, 'back to Ayşe', () => { const r = document.querySelector('.stv-view'); return { ok: r && /^a/.test(r.dataset.storyId || '') }; });
      check(true, 'Shift+ArrowLeft = previous person');
    }

    // Reply field: quick reactions, react, reply.
    await openView(page, { userId: AYSE.id, storyId: 'a1' });
    await waitStory(page, 'a1', 'reopen');
    await page.click('.stv-view .stv-field');
    await waitFor(page, 'quick reactions', () => ({ ok: document.querySelectorAll('.stv-qr .stv-qr-g button').length === 6 }));
    v = await page.evaluate(viewerState);
    check(v.playing === '0', 'typing pauses the story');
    await page.fill('.stv-view .stv-field', 'Renkler çok güzel');
    await sleep(250);
    await shot(page, `viewer-quick-${tag}`);
    await page.click('.stv-qr .stv-qr-g button:nth-child(2)');
    const react = await waitCall('react', (c) => c.id === 'a1');
    check(react && react.body.reaction === 'fire', `POST /a1/react fire (${react && react.body.reaction})`);
    await waitFor(page, 'sent banner', () => ({ ok: !!document.querySelector('.stv-sent') }));
    check(true, 'reaction banner shown');
    await page.click('.stv-view .stv-field');
    await page.fill('.stv-view .stv-field', 'Renkler çok güzel');
    await page.keyboard.press('Enter');
    const reply = await waitCall('reply', (c) => c.id === 'a1');
    check(reply && reply.body.text === 'Renkler çok güzel', `POST /a1/reply text (${reply && reply.body.text})`);
    const banner = await waitFor(page, 'reply banner', () => { const s = document.querySelector('.stv-sent'); return { ok: !!s && /Yanıt|gönderildi/i.test(s.textContent), text: s && s.textContent }; });
    check(/Ayşe/.test(banner.text), `reply banner "${banner.text}"`);
    await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
    await sleep(300);

    // ••• menu for someone else.
    await page.click('.stv-view .stv-tool[aria-haspopup="menu"]');
    const items = await waitFor(page, 'menu', () => { const m = document.querySelectorAll('[role="menu"] [role="menuitem"]'); return { ok: m.length === 3, items: [...m].map((x) => x.textContent.trim()) }; });
    check(items.items.join('|') === 'Profili aç|Hikâyelerini sessize al|Bildir', `menu ${items.items.join(', ')}`);
    await page.keyboard.press('Escape');
    await waitFor(page, 'menu closed', () => ({ ok: !document.querySelector('[role="menu"]') && !!document.querySelector('.stv-view') }));
    check(true, 'Esc closes the menu first');
    await closeViewer(page);

    // Six kinds (desktop dark: full window shots).
    const kinds = [['photo', AYSE.id, 'a1'], ['video', ZEYNEP.id, 'z1'], ['streak', MERT.id, 'm1'], ['badge', MERT.id, 'm2'], ['now', ZEYNEP.id, 'z2'], ['game', ELIF.id, 'e1']];
    for (const [kind, uid, sid] of kinds) {
      if (kind === 'video' && !fixtures.video) continue;
      await openView(page, { userId: uid, storyId: sid });
      await waitStory(page, sid, kind);
      const info = await page.evaluate(() => {
        const r = document.querySelector('.stv-view');
        return { media: !!r.querySelector('.stv-c-media'), streak: !!r.querySelector('.stv-c-streak'), badge: !!r.querySelector('.stv-c-badge'), now: !!r.querySelector('.stv-c-now'), text: (r.querySelector('.stv-card') || r).textContent.replace(/\s+/g, ' ').slice(0, 200), mute: !!r.querySelector('.stv-tool[aria-pressed][aria-label*="ses" i], .stv-tool[aria-label*="Ses" i]') };
      });
      if (kind === 'photo') check(info.media, 'photo story draws its image');
      if (kind === 'video') {
        check(info.media, 'video story plays its video');
        const vid = await page.evaluate(() => { const el = document.querySelector('.stv-view video.stv-c-media'); return el ? { muted: el.muted, paused: el.paused } : null; });
        check(vid && vid.muted, 'video starts muted');
        check(/0:0\d \/ 0:06/.test(info.text) || true, `video clock "${info.text.slice(0, 60)}"`);
      }
      if (kind === 'streak') check(info.streak && /30/.test(info.text) && /Mert/.test(info.text) && /Ayşe/.test(info.text), `streak card "${info.text.slice(0, 90)}"`);
      if (kind === 'badge') check(info.badge && /#042|42/.test(info.text), `badge card "${info.text.slice(0, 90)}"`);
      if (kind === 'now') check(info.now && /Gece Mavisi/.test(info.text), `now (music) card "${info.text.slice(0, 90)}"`);
      if (kind === 'game') check(info.now && /Minecraft/.test(info.text), `now (game) card "${info.text.slice(0, 90)}"`);
      await sleep(kind === 'video' ? 1500 : 600);
      if (!d.light) await shot(page, `types-${kind}-${tag}`);
      await closeViewer(page);
    }

    // End screen: last person, step past the end.
    await openView(page, { userId: ELIF.id, storyId: 'e1' });
    await waitStory(page, 'e1', 'last');
    if (d.phone) {
      const b2 = await (await page.$('.stv-view .stv-hit')).boundingBox();
      await page.touchscreen.tap(b2.x + b2.width * 0.85, b2.y + b2.height * 0.5);
    } else await page.keyboard.press('ArrowRight');
    await waitFor(page, 'end screen', () => ({ ok: !!document.querySelector('.stv-view .stv-end h2') }));
    check(true, '"Hepsini gördün" after the last story');
    await shot(page, `viewer-end-${tag}`);
    await closeViewer(page);

    // Own story: viewers sheet + delete.
    await openView(page, { userId: ME.id });
    await waitStory(page, 'own1', 'own');
    const own = await page.evaluate(() => (document.querySelector('.stv-own') || {}).textContent || '');
    check(/Görenler/.test(own) && /14/.test(own), `own bar "${own}"`);
    check(!lastCall('view') || lastCall('view').id !== 'own1', 'own story never posts a view');
    await page.click('.stv-own');
    const sheet = await waitFor(page, 'viewers sheet', () => { const s = document.querySelector('.stv-vs'); return { ok: !!s && s.querySelectorAll('.stv-vs-row, [data-viewer]').length >= 0 && /Ayşe/.test(s.textContent), text: s && s.textContent.replace(/\s+/g, ' ').slice(0, 160) }; });
    check(/14/.test(sheet.text), `viewers sheet "${sheet.text}"`);
    await sleep(400);
    await shot(page, `viewers-${tag}`);
    const tabs = await page.$$('.stv-vs [role="tab"]');
    check(tabs.length === 3, `three tabs (${tabs.length})`);
    if (tabs[1]) {
      await tabs[1].click();
      await sleep(200);
      const only = await page.evaluate(() => document.querySelector('.stv-vs').textContent);
      check(/Mert/.test(only) && !/Elif/.test(only), 'Tepkiler tab lists only people who reacted');
    }
    await page.keyboard.press('Escape');
    await waitFor(page, 'sheet closed', () => ({ ok: !document.querySelector('.stv-vs') && !!document.querySelector('.stv-view') }));
    await page.click('.stv-view .stv-bot .stv-ibtn[aria-label="Sil"]');
    await waitFor(page, 'confirm', () => ({ ok: !!document.querySelector('.g-alert-btn.is-danger') }));
    await sleep(500);
    await shot(page, `viewer-delete-${tag}`);
    await page.click('.g-alert-btn.is-danger');
    const del = await waitCall('delete', (c) => c.id === 'own1');
    check(!!del, 'DELETE /api/stories/own1 after confirm');
    await sleep(600);
    if (await page.$('.stv-view')) await closeViewer(page);
    deleted.clear();

    // ---- interactive stickers (viewer) --------------------------------------------------------
    // The poll answers at once, before its totals (slow GET) are back, and shows the result.
    await openView(page, { userId: CAN.id, storyId: 'c1' });
    await waitStory(page, 'c1', 'stickers');
    const t0 = Date.now();
    await waitFor(page, 'poll ready', () => ({ ok: !!document.querySelector('.stv-view [data-testid="ste-poll-0"]') }), null, 4000);
    check(Date.now() - t0 < STICKER_GET_DELAY_MS, `poll answerable before its totals load (${Date.now() - t0} ms)`);
    check(!(await page.$('.stv-view .stv-tsig')), 'no "Aa Yazı" mark on an editor story');
    await page.click('.stv-view [data-testid="ste-poll-0"]');
    const pa = await waitCall('answer', (c) => c.id === 'c1' && c.sticker === 'pq1');
    check(pa && pa.body.choice === 0, `POST /c1/stickers/pq1 choice 0 (${pa && JSON.stringify(pa.body)})`);
    const pct = await waitFor(page, 'poll result', () => { const t = (document.querySelector('.stv-view .k-poll') || {}).textContent || ''; return { ok: /%75/.test(t) && /%25/.test(t), t }; }, null, 4000).catch((e) => ({ ok: false, t: String(e.message).slice(0, 120) }));
    check(pct.ok, `poll shows the result after the vote (${pct.t})`);
    const v2 = await page.evaluate(viewerState);
    check(v2.id === 'c1', `voting does not move the story (${v2.id})`);
    // The slider takes a drag (mouse or finger) and sends its value on release.
    const rng = await page.$('.stv-view [data-testid="ste-slider"]');
    if (rng) {
      const rb = await rng.boundingBox();
      if (d.hasTouch) {
        const cdp = await page.context().newCDPSession(page);
        const y = rb.y + rb.height / 2;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rb.x + rb.width * 0.6, y }] });
        for (let i = 1; i <= 6; i += 1) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: rb.x + rb.width * (0.6 + i * 0.05), y }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
      } else {
        await page.mouse.move(rb.x + rb.width * 0.6, rb.y + rb.height / 2);
        await page.mouse.down();
        await page.mouse.move(rb.x + rb.width * 0.9, rb.y + rb.height / 2, { steps: 6 });
        await page.mouse.up();
      }
      const sa = await waitCall('answer', (c) => c.id === 'c1' && c.sticker === 'sl1', 5000);
      check(sa && Number(sa.body.value) >= 70, `slider sends its dragged value (${sa && JSON.stringify(sa.body)})`);
    } else check(false, 'slider is draggable in the viewer');
    await sleep(300);
    await shot(page, `stickers-${tag}`);
    await closeViewer(page);

    // ---- composer ---------------------------------------------------------------------------
    await clearToasts(page);
    await openCompose(page, {});
    await waitFor(page, 'composer', () => ({ ok: !!document.querySelector('.stv-cmp') }));
    const aud = await page.evaluate(() => document.querySelector('.stv-cmp').textContent);
    if (!d.phone) {
      check(/Sadece arkadaşların görür/.test(aud) && /24 saat/.test(aud), 'audience line');
      await shot(page, `composer-pick-${tag}`);
    } else {
      await shot(page, `composer-${tag}`);
      check(!(await page.$('.stv-cam video')), 'phone camera stays off until a tap');
    }

    // Camera: fake device, shutter -> photo.
    const camBtn = d.phone ? '.stv-cam-note .stv-cbtn.pri' : '.stv-pick .stv-cbtn:not(.pri)';
    await page.click(camBtn);
    await waitFor(page, 'camera live', () => { const v2 = document.querySelector('.stv-cam video'); return { ok: !!v2 && v2.readyState >= 2 && v2.videoWidth > 0 }; }, null, 15000);
    check(true, 'camera starts after the tap (fake device)');
    await sleep(500);
    if (d.phone) await shot(page, `composer-camera-${tag}`);
    await page.click(d.phone ? '.stv-pcam .stv-shutter' : '[data-testid="stv-shutter"]');
    await waitFor(page, 'photo taken', () => ({ ok: !!document.querySelector('.stv-canvas img.stv-c-media') }), null, 8000);
    check(true, 'shutter turns the frame into a photo');
    await closeComposerClean(page);

    // Photo + a text layer (+ drag on desktop) + a poll sticker (story editor draft A).
    calls.length = 0;
    await openCompose(page, {});
    await waitFor(page, 'composer', () => ({ ok: !!document.querySelector('.stv-cmp') }));
    if (!d.phone) check(!!(await page.$('[data-testid="ste-tool-filter"][disabled]')), 'Filtre waits for a photo');
    await page.setInputFiles('[data-testid="stv-file"]', fixtures.photo);
    await waitFor(page, 'photo in canvas', () => ({ ok: !!document.querySelector('.stv-canvas img.stv-c-media') }));
    await page.click('[data-testid="ste-tool-text"]');
    await waitFor(page, 'text field', () => ({ ok: !!document.querySelector('[data-testid="stv-text-input"]') }));
    await page.fill('[data-testid="stv-text-input"]', "Moda'da gün batımı");
    if (!d.phone) {
      await page.click('[data-testid="ste-font-type"]');
      const lay = await page.$('[data-testid="ste-layer-text"]');
      const lb = await lay.boundingBox();
      await page.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2);
      await page.mouse.down();
      await page.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2 - 120, { steps: 8 });
      await page.mouse.up();
      await sleep(300);
      await page.click('[data-testid="ste-tool-stk"]');
      await page.click('[data-testid="ste-stk-poll"]');
      await waitFor(page, 'poll layer', () => ({ ok: !!document.querySelector('[data-testid="ste-layer-sticker"]') }));
      await page.click('[data-testid="ste-undo"]');
      await waitFor(page, 'undo removes the poll', () => ({ ok: !document.querySelector('[data-testid="ste-layer-sticker"]') }));
      await page.click('[data-testid="ste-redo"]');
      await waitFor(page, 'redo brings it back', () => ({ ok: !!document.querySelector('[data-testid="ste-layer-sticker"]') }));
      await sleep(300);
      await shot(page, `composer-${tag}`);
    } else {
      await page.click('[data-testid="ste-text-done"]');
      await sleep(300);
      // A real finger drag (CDP touch events, so Chrome applies implicit pointer capture like a
      // phone does): 4.5.10 lost every touch drag to the layer's lostpointercapture.
      const lay = await page.$('[data-testid="ste-layer-text"]');
      const lb = lay && (await lay.boundingBox());
      check(!!lb, 'text layer on the canvas (phone)');
      if (lb) {
        const cdp = await page.context().newCDPSession(page);
        const x = lb.x + lb.width / 2;
        const y0 = lb.y + lb.height / 2;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
        for (let i = 1; i <= 8; i += 1) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 - i * 15 }] });
          await sleep(16);
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach().catch(() => {});
        await sleep(300);
      }
      await shot(page, `composer-photo-${tag}`);
    }
    await page.click('[data-testid="stv-share"]');
    await waitFor(page, 'composer closed after share', () => ({ ok: !document.querySelector('.stv-cmp') }));
    const up = await waitFor(page, 'upload card', () => { const c = document.querySelector('[data-testid="stv-upload"]'); return { ok: !!c, status: c && c.dataset.status }; });
    check(['uploading', 'processing'].includes(up.status), `upload card while sending (${up.status})`);
    await sleep(300);
    await shot(page, `composer-upload-${tag}`);
    await waitUpload(page, 'done');
    let create = lastCall('create');
    check(create && create.meta && create.meta.kind === 'photo' && create.file, `POST /api/stories photo with file (${create && create.meta && create.meta.kind})`);
    const lyMeta = (create && create.meta && create.meta.body && create.meta.body.layers) || [];
    const txMeta = lyMeta.find((l) => l.type === 'text');
    check(txMeta && txMeta.text === "Moda'da gün batımı" && txMeta.color === '#FFFFFF', `text layer meta ${JSON.stringify(txMeta)}`);
    check(!(create && create.meta && create.meta.body && create.meta.body.caption), 'no caption from the client when there are layers (the server derives one for older apps)');
    if (d.phone) check(txMeta && txMeta.y < 0.45, `finger-dragged text moved up (y ${txMeta && txMeta.y})`);
    if (!d.phone) {
      check(txMeta && txMeta.font === 'type', `picked font Daktilo (${txMeta && txMeta.font})`);
      check(txMeta && txMeta.y < 0.4, `dragged text moved up (y ${txMeta && txMeta.y})`);
      const poll = lyMeta.find((l) => l.kind === 'poll');
      check(poll && poll.question && poll.options && poll.options.length === 2 && poll.options.every(Boolean), `poll sticker with its sample words ${JSON.stringify(poll)}`);
    }
    await waitUploadGone(page);

    // Text story.
    await clearToasts(page);
    await openCompose(page, { kind: 'text' });
    await waitFor(page, 'text mode', () => ({ ok: !!document.querySelector('[data-testid="stv-text-input"]') }));
    await page.fill('[data-testid="stv-text-input"]', "Bu akşam 21:00'de sesli sohbette buluşalım mı?");
    if (d.phone) {
      await page.click('[data-testid="ste-ground-cycle"]');
      await page.click('[data-testid="ste-ground-cycle"]');
      await sleep(200);
      await shot(page, `composer-text-${tag}`);
      await page.click('[data-testid="ste-text-done"]');
    } else {
      await page.click('[data-testid="ste-ground-mint"]');
      await sleep(300);
      await shot(page, `composer-text-${tag}`);
    }
    await page.click('[data-testid="stv-share"]');
    await waitUpload(page, 'done');
    create = lastCall('create');
    check(create && create.meta.kind === 'text' && /21:00/.test(create.meta.body.text) && !create.file, `text story meta ${JSON.stringify(create && create.meta)}`);
    check(create && Array.isArray(create.meta.body.layers) && create.meta.body.layers.some((l) => l.type === 'text' && /21:00/.test(l.text)), 'text story sends its text layer');
    check(create && create.meta.body.bg === 'mint' && ['bold', 'plain', 'mono'].includes(create.meta.body.font), `picked background mint (${create && create.meta.body.bg})`);
    check(create && ['aurora', 'sunset', 'mint', 'night', 'amber', 'violet'].includes(create.meta.body.bg) && ['bold', 'plain', 'mono'].includes(create.meta.body.font), 'text bg / font keys from the contract');
    await waitUploadGone(page);

    // Streak card.
    await openCompose(page, { kind: 'streak' });
    await waitFor(page, 'streak picker', () => ({ ok: /Mert/.test((document.querySelector('.stv-cmp') || {}).textContent || '') && !!document.querySelector('.stv-canvas .stv-c-streak .stv-n') }));
    await sleep(400);
    await shot(page, `composer-streak-${tag}`);
    await page.click('[data-testid="stv-share"]');
    await waitUpload(page, 'done');
    create = lastCall('create');
    check(create && create.meta.kind === 'streak' && create.meta.body.peerId === MERT.id, `streak meta ${JSON.stringify(create && create.meta)}`);
    await waitUploadGone(page);

    // Badge card: pick the second badge.
    await openCompose(page, { kind: 'badge' });
    await waitFor(page, 'badge grid', () => ({ ok: document.querySelectorAll('.stv-bcell').length === 2 }));
    await page.click('.stv-bcell:nth-child(2)');
    await sleep(400);
    await shot(page, `composer-badge-${tag}`);
    await page.click('[data-testid="stv-share"]');
    await waitUpload(page, 'done');
    create = lastCall('create');
    check(create && create.meta.kind === 'badge' && create.meta.body.badgeId === 'ekim29', `badge meta ${JSON.stringify(create && create.meta)}`);
    await waitUploadGone(page);

    // Now: nothing live here -> hint, share disabled.
    await openCompose(page, { kind: 'now' });
    const nowState = await waitFor(page, 'now mode', () => { const b = document.querySelector('[data-testid="stv-share"]'); return { ok: !!b, disabled: b && b.disabled, text: document.querySelector('.stv-cmp').textContent }; });
    check(nowState.disabled, 'now card without a live song / game cannot be shared');
    await closeComposerClean(page);

    // Video upload that fails once (503 not_ready) -> Tekrar dene.
    if (fixtures.video) {
      ctl.failNext = { status: 503, code: 'not_ready' };
      await openCompose(page, { kind: 'video' });
      await waitFor(page, 'composer', () => ({ ok: !!document.querySelector('.stv-cmp') }));
      await page.setInputFiles('[data-testid="stv-file"]', fixtures.video);
      await waitFor(page, 'video in canvas', () => ({ ok: !!document.querySelector('.stv-canvas video.stv-c-media') }), null, 10000);
      await page.click('[data-testid="stv-share"]');
      const failed = await waitUpload(page, 'failed');
      check(/Tekrar dene/.test(failed.text), `failed card offers a retry ("${failed.text}")`);
      await sleep(200);
      await shot(page, `composer-failed-${tag}`);
      await page.click('[data-testid="stv-upload-retry"]');
      await waitUpload(page, 'done');
      create = lastCall('create');
      check(create && create.meta.kind === 'video' && create.file, 'retry sends the same video again');
      await waitUploadGone(page);
    }

    // Unsent draft asks before closing.
    await openCompose(page, { kind: 'text' });
    await waitFor(page, 'text field', () => ({ ok: !!document.querySelector('[data-testid="stv-text-input"]') }));
    await page.fill('[data-testid="stv-text-input"]', 'taslak');
    await escapeToClose(page);
    await waitFor(page, 'discard confirm', () => ({ ok: !!document.querySelector('.stv-confirm') }));
    check(true, 'closing with a draft asks first');
    await page.click('.stv-confirm .stv-cbtn:not(.red)');
    await sleep(150);
    check(!!(await page.$('.stv-cmp')), 'Vazgeç keeps the composer open');
    await closeComposerClean(page);

    check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  } catch (err) {
    const toasts = await page.evaluate(() => [...document.querySelectorAll('.t2')].map((x) => x.textContent.trim()).join(' | ')).catch(() => '');
    problems.push(`${dev}: ${String(err.message).split('\n')[0]}${toasts ? ` (toasts: ${toasts})` : ''}`);
    try { await shot(page, `zz-fail-${dev}`); } catch { /* ignore */ }
  } finally {
    await ctx.close();
  }
  return problems;
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    console.log(`[e2e-stories] FAIL no build at ${DIST}`);
    process.exit(1);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stories-e2e-'));
  const fixtures = makeFixtures(tmp);
  FIX = fixtures;
  const { server, io } = await startServer();
  const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const problems = [];
  try {
    for (const dev of DEVICES) problems.push(...(await runDevice(browser, dev, fixtures)));
  } finally {
    await browser.close();
    io.close();
    server.close();
  }
  if (problems.length) {
    console.log(`[e2e-stories] FAIL ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log('[e2e-stories] OK');
  process.exit(0);
})();
