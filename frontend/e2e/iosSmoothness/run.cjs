'use strict';

/**
 * iPhone app smoothness + keyboard harness (measuring tool, not a pass / fail test).
 *
 * Boots a built app against an in-process mock API + Socket.IO server on
 * 127.0.0.1 (every other URL is aborted, nothing leaves the machine) as the
 * Capacitor iOS app (stub window.Capacitor, iPhone UA, 390x844 @3x, touch,
 * html.glass-ui path), throttles the CPU 4x over CDP and measures, every
 * scenario REPS times (default 3), reporting the median:
 *
 *   chatOpen / chatBack  open the DM from the list and go back with ‹: rAF frame
 *                        times, longest frame, frames > 50 ms, time until the new
 *                        screen is in place (target fully on screen, opaque, the
 *                        other one gone, no nav ghost), whether two screens are
 *                        still visible after 500 ms (per-frame DOM sample).
 *   tabs                 tap through every bottom tab: same frame numbers, settle
 *                        time, pages visible at once after 500 ms.
 *   keyboard.<mode>      focus the composer and drive the native keyboard the way
 *                        DescallBridgeViewController does: one
 *                        window.__descallNativeKeyboard(px, viewHeight, durationMs, true)
 *                        per change, plus what WebKit does to the viewport:
 *                          ios26    viewport shrinks by the keyboard 60 ms later
 *                                   (resizes-content), given back on close
 *                          overlay  viewport untouched (keyboard over the page)
 *                          stuck    like ios26, but on close WebKit keeps the
 *                                   short viewport for 1.2 s (WebKit 301857)
 *                        capsule bottom vs keyboard top while open (per frame and
 *                        settled), biggest one-frame capsule jump, gap under the
 *                        shell after close, window.scrollY, whether the document
 *                        can be panned, layout shift, what is painted at the
 *                        bottom edge after close.
 *   longPressKb          long press a message with the keyboard open, close the
 *                        menu: the emulated keyboard follows focus (blur = close,
 *                        focus = open, like the first responder); leftovers,
 *                        capsule position and shell height afterwards.
 *   flingMessages / flingList   fast touch fling (synthesizeScrollGesture) up and
 *                        down the message list and the conversation list.
 *   typing               20 characters into the composer with the keyboard open:
 *                        keydown -> next frame per key, Event Timing durations,
 *                        long tasks.
 *   idle                 10 s with the chat open: script / task ms per second,
 *                        style recalcs and layouts per second, running animations.
 *
 * Mock account: 20 conversations, a DM with 80 messages incl. images, voice
 * notes and a catalog chat bubble skin on the peer, 5 servers, 3 groups.
 *
 * Run from frontend/ against a build that points at the mock (never production):
 *   VITE_API_BASE_URL=http://127.0.0.1:5783 VITE_SOCKET_URL=http://127.0.0.1:5783 \
 *     npx vite build --outDir dist-e2e-smooth
 *   node e2e/iosSmoothness/run.cjs --dist=dist-e2e-smooth --out=/tmp/ios-smooth \
 *     [--port=<default: the port baked into the build>] [--reps=3] [--cpu=4] [--only=chat,tabs,keyboard,longpress,fling,typing,idletouch,idle] [--trace=<dir> [--trace-inval]] \
 *     [--compare=<old results.json>]
 *   node e2e/iosSmoothness/run.cjs --compare=<old.json> --new=<new.json>   (no run, table only)
 * Env: PLAYWRIGHT_CORE=<path to playwright-core>, CHROME_PATH (default /usr/bin/google-chrome).
 * Writes <out>/results.json, <out>/results.md and screenshots; prints the table
 * and the "findings" (numbers past the thresholds in FINDINGS below).
 * Numbers come from Chromium mobile emulation under a 4x CPU throttle on a
 * shared machine: compare runs of the same machine, not absolute device timings.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const { execSync } = require('child_process');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : true]; }));
const log = (...a) => console.log('[ios-smooth]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------
// Compare-only mode.
// ---------------------------------------------------------------------------------------------

function flatMedians(res) {
  const out = {};
  for (const [sc, v] of Object.entries(res.scenarios || {})) for (const [k, val] of Object.entries(v.median || {})) if (typeof val === 'number') out[`${sc}.${k}`] = val;
  return out;
}
function compareTable(oldRes, newRes) {
  const a = flatMedians(oldRes); const b = flatMedians(newRes);
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  const lines = ['| metric | before | after | change |', '|---|---:|---:|---:|'];
  for (const k of keys) {
    const x = a[k]; const y = b[k];
    let d = '';
    if (typeof x === 'number' && typeof y === 'number') {
      const diff = y - x;
      d = diff === 0 ? '0' : `${diff > 0 ? '+' : ''}${round(diff)}${x ? ` (${diff > 0 ? '+' : ''}${Math.round((diff / Math.abs(x)) * 100)}%)` : ''}`;
    }
    lines.push(`| ${k} | ${x ?? '-'} | ${y ?? '-'} | ${d} |`);
  }
  const fa = new Set((oldRes.findings || []).map((f) => f.id)); const fb = new Set((newRes.findings || []).map((f) => f.id));
  lines.push('', `Findings before: ${fa.size}, after: ${fb.size}.`);
  for (const f of oldRes.findings || []) if (!fb.has(f.id)) lines.push(`- gone: ${f.id} (${f.text})`);
  for (const f of newRes.findings || []) if (!fa.has(f.id)) lines.push(`- new: ${f.id} (${f.text})`);
  return lines.join('\n');
}
function round(n) { return Math.round(n * 10) / 10; }

if (args.compare && args.new) {
  const oldRes = JSON.parse(fs.readFileSync(path.resolve(String(args.compare)), 'utf8'));
  const newRes = JSON.parse(fs.readFileSync(path.resolve(String(args.new)), 'utf8'));
  console.log(compareTable(oldRes, newRes));
  process.exit(0);
}

// ---------------------------------------------------------------------------------------------
// Config.
// ---------------------------------------------------------------------------------------------

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { Server } = require(require.resolve('socket.io', { paths: [path.join(__dirname, '../../backend/node_modules'), __dirname] }));
const DIST = path.resolve(String(args.dist || path.join(__dirname, '../../dist-e2e-smooth')));
const OUT = path.resolve(String(args.out || '/tmp/descall-ios-smooth'));
// The build bakes its API origin in (VITE_API_BASE_URL wins over the runtime
// override on 127.0.0.1), so the mock must listen on exactly that port.
function builtPort(dist) {
  try {
    const dir = path.join(dist, 'assets');
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.js')) continue;
      const m = fs.readFileSync(path.join(dir, f), 'utf8').match(/http:\/\/127\.0\.0\.1:(\d{2,5})/);
      if (m) return Number(m[1]);
    }
  } catch { /* ignore */ }
  return 0;
}
const PORT = Number(args.port || builtPort(DIST) || 5783);
const REPS = Math.max(1, Number(args.reps || 3));
const CPU = Number(args.cpu || 4);
const ONLY = args.only ? String(args.only).split(',') : null;
const want = (k) => !ONLY || ONLY.includes(k);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const W = 390; const H = 844;
// Keyboard with the QuickType bar on a 390x844 iPhone (points of the web view it covers).
const KB = 336;
const KB_MS = 250;
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

// ---------------------------------------------------------------------------------------------
// Mock data + server.
// ---------------------------------------------------------------------------------------------

const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ME = { id: uid(1), username: 'demir', displayName: 'Demir', display_name: 'Demir', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online' };
const NAMES = ['Ayşe', 'Mert', 'Zeynep', 'Can', 'Elif', 'Burak', 'Deniz', 'Ece', 'Emre', 'Selin', 'Kaan', 'İrem', 'Onur', 'Defne', 'Arda', 'Naz', 'Ozan', 'Pelin', 'Umut', 'Yasemin'];
// The peer wears a catalog chat bubble skin.
const BUBBLE = { id: 'bubble-arcade', category: 'chat_bubble', effect_key: 'arcade', name: 'Arcade' };
const FRIENDS = NAMES.map((n, i) => ({ id: uid(100 + i), username: `kisi${i}`, displayName: n, display_name: n, status: i % 3 === 2 ? 'offline' : 'online', avatarUrl: null, createdAt: '2025-02-22T10:00:00.000Z', ...(i === 0 ? { equippedChatBubble: BUBBLE } : {}) }));
const PEER = FRIENDS[0];
const sender = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: null, ...(u.equippedChatBubble ? { equippedChatBubble: u.equippedChatBubble } : {}) });
const LINES = [
  'Bu akşam oyun gecesine geliyor musun?', 'Tabii, saat kaçta?', "21:00'de, önce sesli kanalda toplanırız.", 'Tamam',
  'Mert ve Zeynep de gelecek. Bu sefer takımları ben kurayım, geçen sefer çok dengesizdi açıkçası', 'Süper!',
  'Geçen haftaki klibi gördün mü?', 'Gördüm, efsaneydi', '**Önemli:** yarın sunucu bakımda, `22:00` itibarıyla 1 saat kapalı.', 'Olur, sen kur.',
];
function dmRows(peer, n, base) {
  const rows = [];
  for (let i = 0; i < n; i++) {
    const from = i % 3 === 1 ? ME : peer;
    const at = new Date(Date.now() - (n - i) * 3 * 60000).toISOString();
    const row = { id: `${peer.username}-m-${String(i).padStart(3, '0')}`, from: sender(from), to: { id: (from === ME ? peer : ME).id }, text: LINES[i % LINES.length], mediaUrl: null, mediaType: null, timestamp: at, deliveredAt: at, readAt: at, editHistory: [], reactions: i % 9 === 0 ? [{ emoji: '❤️', count: 2, users: [peer.id, ME.id] }] : [] };
    if (peer === PEER && i % 13 === 5) Object.assign(row, { text: '', mediaUrl: `${base}/e2e-media/photo-${i % 4}.png`, mediaType: 'image', mediaWidth: 800, mediaHeight: 600, originalName: `foto-${i}.png` });
    if (peer === PEER && i % 11 === 7) Object.assign(row, { text: '__voice__:7', mediaUrl: `${base}/e2e-media/voice.wav`, mediaType: 'audio', duration: 7 });
    rows.push(row);
  }
  return rows;
}
const SERVERS = Array.from({ length: 5 }, (_, i) => {
  const id = `s-smooth-${i}`;
  const channels = [{ id: `${id}-cat`, serverId: id, name: 'Genel', type: 'category', position: 0, parentId: null }];
  for (let c = 0; c < 8; c++) channels.push({ id: `${id}-ch-${c}`, serverId: id, name: c % 4 === 3 ? `ses-${c}` : `kanal-${c}`, type: c % 4 === 3 ? 'voice' : 'text', position: c + 1, parentId: `${id}-cat`, topic: null, slowmodeSeconds: 0, nsfw: false });
  return { id, name: ['Oyun Gecesi', 'Kampüs', 'Müzik', 'Yazılım', 'Anime'][i], iconUrl: null, ownerId: ME.id, isOwner: true, memberCount: 12 + i, listPosition: i, notificationLevel: 'all', channels, roles: [{ id: `${id}-everyone`, name: '@everyone', isEveryone: true, permissions: '0', position: 0 }], myPermissions: { bits: '8', isOwner: true, flags: { ADMINISTRATOR: true, VIEW_CHANNEL: true, SEND_MESSAGES: true } } };
});
const GROUPS = Array.from({ length: 3 }, (_, i) => ({ id: `g-smooth-${i}`, name: `Grup ${i + 1}`, ownerId: ME.id, members: [sender(ME), sender(FRIENDS[i + 1]), sender(FRIENDS[i + 2])], memberIds: [ME.id, FRIENDS[i + 1].id, FRIENDS[i + 2].id], avatarUrl: null, createdAt: '2025-03-01T10:00:00.000Z', lastMessage: 'Görüşürüz', lastActivity: new Date(Date.now() - i * 3600000).toISOString() }));

// A real (decodable) gradient PNG, so image bubbles cost what a photo costs.
function png(w, h, hue) {
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = (x * 255 / w + hue) & 255; raw[o + 1] = (y * 255 / h) & 255; raw[o + 2] = ((x ^ y) + hue * 3) & 255;
    }
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function wav(sec) {
  const rate = 8000; const n = rate * sec; const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 9) * 6000 * Math.abs(Math.sin(i / 2400))), 44 + i * 2);
  return b;
}
const MEDIA = { 'voice.wav': ['audio/wav', wav(7)] };
for (let i = 0; i < 4; i++) MEDIA[`photo-${i}.png`] = ['image/png', png(800, 600, i * 60)];

function startServer(dist, port) {
  // Media URLs are relative to the page origin, whatever port the server ends up on.
  const base = '';
  const dms = new Map(FRIENDS.map((f, i) => [f.id, dmRows(f, f === PEER ? 80 : 6 + (i % 5), base)]));
  const chMsgs = (srv, ch) => Array.from({ length: 30 }, (_, i) => { const u = FRIENDS[(i * 7) % FRIENDS.length]; const at = new Date(Date.now() - (30 - i) * 5 * 60000).toISOString(); return { id: `${ch}-m-${i}`, channelId: ch, serverId: srv, authorId: u.id, author: sender(u), from: sender(u), content: LINES[i % LINES.length], text: LINES[i % LINES.length], timestamp: at, createdAt: at, reactions: [] }; });
  const api = (p, q) => {
    if (/\/auth\/me$/.test(p)) return { user: ME };
    if (/\/promo\/popup$/.test(p)) return { popup: null };
    let m = p.match(/\/dm\/([^/]+)\/messages$/);
    if (m) { const rows = dms.get(m[1]) || []; const lim = Number(q.get('limit')) || rows.length; return { withUserId: m[1], messages: rows.slice(-lim), hasMore: false }; }
    if (/\/dm\/previews$/.test(p)) {
      const byPeer = {}; const act = {};
      FRIENDS.forEach((f, i) => { const rows = dms.get(f.id); byPeer[f.id] = rows[rows.length - 1].text || 'Fotoğraf'; act[f.id] = new Date(Date.now() - i * 600000).toISOString(); });
      return { dmPreviewsByPeer: byPeer, dmLastActivityByPeer: act, previews: {} };
    }
    if (/\/friends\/mutual\//.test(p)) return { mutualFriends: FRIENDS.slice(1, 4).map(sender), mutualServers: SERVERS.slice(0, 2).map((s) => ({ id: s.id, name: s.name, iconUrl: null })) };
    if (/\/friends(\/list)?$/.test(p)) return { friends: FRIENDS };
    if (/\/api\/servers\/my$/.test(p)) return { servers: SERVERS, ownedCount: 5, maxOwned: 100 };
    m = p.match(/\/api\/servers\/([^/]+)\/channels\/([^/]+)\/messages$/);
    if (m) return { messages: chMsgs(m[1], m[2]), hasMore: false };
    m = p.match(/\/api\/servers\/([^/]+)$/);
    if (m) { const s = SERVERS.find((x) => x.id === m[1]); if (s) return { server: s }; }
    if (/\/groups$/.test(p)) return { groups: GROUPS };
    if (/\/users\/[^/]+$/.test(p) || /profile/.test(p)) return { user: PEER, ...PEER };
    const last = p.split('/').filter(Boolean).pop() || 'items';
    const out = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [], prefs: {} };
    out[last] = Array.isArray(out[last]) ? out[last] : [];
    return out;
  };
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm' };
  const API_RE = /^\/(api|auth|friends|groups|servers|calls|media|dm|reports|reactions|admin|health|maintenance|users|notifications|activity|analytics|store|shop|push|me|settings|blocks|presence|onboarding|translate|search)(\/|$)/;
  const serve = (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', '*');
    res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    const media = url.pathname.match(/^\/e2e-media\/([\w.-]+)$/);
    if (media && MEDIA[media[1]]) { res.writeHead(200, { 'content-type': MEDIA[media[1]][0], 'cache-control': 'max-age=3600' }); return res.end(MEDIA[media[1]][1]); }
    const file = path.join(dist, decodeURIComponent(url.pathname));
    const accept = String(req.headers.accept || '');
    if (url.pathname !== '/' && file.startsWith(dist) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
      return fs.createReadStream(file).pipe(res);
    }
    if (API_RE.test(url.pathname) && !accept.startsWith('text/html')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(api(url.pathname, url.searchParams)));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    fs.createReadStream(path.join(dist, 'index.html')).pipe(res);
  };
  const server = http.createServer(serve);
  const io = new Server(server, { cors: { origin: '*' } });
  io.on('connection', (socket) => {
    socket.emit('connected', { user: ME, message: 'ok' });
    socket.emit('friend:list', FRIENDS.map((f) => { const rows = dms.get(f.id); const last = rows[rows.length - 1]; return { ...f, lastMessage: last.text || 'Fotoğraf', lastActivity: last.timestamp }; }));
    socket.emit('friend:requests', []);
    socket.emit('users:update', [sender(ME), ...FRIENDS.map(sender)].map((u, i) => ({ ...u, status: i % 3 === 2 ? 'offline' : 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
    socket.on('dm:send', (p = {}) => { const at = new Date().toISOString(); socket.emit('dm:message', { id: `sent-${Date.now()}`, tempId: p.tempId, from: sender(ME), to: { id: PEER.id }, text: p.text || '', timestamp: at, deliveredAt: at, editHistory: [], reactions: [], convWith: PEER.id }); });
  });
  return new Promise((resolve, reject) => {
    const done = () => { const p = server.address().port; resolve({ base: `http://127.0.0.1:${p}`, port: p, close: () => { io.close(); server.close(); } }); };
    server.once('error', (e) => reject(e.code === 'EADDRINUSE' ? new Error(`port ${port} is busy (the build talks to it): stop the other server or rebuild with another VITE_API_BASE_URL port`) : e));
    server.listen(port, '127.0.0.1', done);
  });
}

// ---------------------------------------------------------------------------------------------
// In-page probe (installed before the app boots).
// ---------------------------------------------------------------------------------------------

function installPage([api, me]) {
  window.CapacitorCustomPlatform = { name: 'ios' };
  window.Capacitor = {
    getPlatform: () => 'ios', isNativePlatform: () => true, PluginHeaders: [],
    nativePromise() { return Promise.reject(new Error('not implemented')); },
    nativeCallback() { return String(Math.random()); },
  };
  window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
  try {
    localStorage.setItem('descall_language', 'tr');
    localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
    localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
    localStorage.setItem('descall_token', 'e2e.fake.token');
    localStorage.setItem('descall_user', JSON.stringify(me));
    localStorage.setItem('descall:glass', '1');
  } catch { /* ignore */ }

  const S = { on: false, frames: [], samples: [], sampler: null, longtasks: [], shifts: [], events: [], keys: [], lastTouch: 0 };
  window.__sm = S;
  const po = (type, fn, extra = {}) => { try { new PerformanceObserver((l) => l.getEntries().forEach(fn)).observe({ type, buffered: false, ...extra }); } catch { /* unsupported */ } };
  po('longtask', (e) => S.longtasks.push({ t: e.startTime, d: e.duration }));
  po('layout-shift', (e) => { if (!e.hadRecentInput) S.shifts.push({ t: e.startTime, v: e.value }); });
  po('event', (e) => S.events.push({ name: e.name, t: e.startTime, d: e.duration }), { durationThreshold: 16 });
  document.addEventListener('touchstart', () => { S.lastTouch = performance.now(); }, true);
  // keydown -> first frame after its input event.
  document.addEventListener('keydown', (e) => { S.keys.push({ down: performance.now(), frame: 0 }); void e; }, true);
  document.addEventListener('input', () => {
    const k = S.keys[S.keys.length - 1];
    // performance.now() in the callback, not the rAF timestamp (that is the frame's start, which can be before the key).
    if (k && !k.frame) requestAnimationFrame(() => { k.frame = performance.now(); });
  }, true);
  const tick = (t) => {
    if (!S.on) return;
    S.frames.push(t);
    if (S.sampler) { try { S.samples.push({ t, ...S.sampler() }); } catch (err) { S.samples.push({ t, err: String(err) }); } }
    requestAnimationFrame(tick);
  };
  S.start = (sampler) => {
    S.on = true; S.frames = []; S.samples = []; S.longtasks = []; S.shifts = []; S.events = []; S.keys = []; S.t0 = performance.now();
    S.sampler = sampler ? window.__smSamplers[sampler] : null;
    requestAnimationFrame(tick);
  };
  S.stop = () => {
    S.on = false;
    const t1 = performance.now();
    return { t0: S.t0, t1, tap: S.lastTouch, frames: S.frames, samples: S.samples, longtasks: S.longtasks, shifts: S.shifts, events: S.events, keys: S.keys };
  };

  // ---- samplers: read once per frame ----
  const vis = (el) => {
    const area = innerWidth * innerHeight;
    if (!el || !el.isConnected) return { f: 0, o: 0, x: null, l: 0, t: 0, r: 0, b: 0 };
    const r = el.getBoundingClientRect();
    const ix = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    const iy = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    let o = 1;
    for (let e = el, i = 0; e && i < 6; e = e.parentElement, i++) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden') { o = 0; break; }
      o *= Number(cs.opacity);
    }
    return { f: Math.round((ix * iy / area) * 1000) / 1000, o: Math.round(o * 100) / 100, x: Math.round(r.left), l: Math.round(Math.max(0, r.left)), t: Math.round(Math.max(0, r.top)), r: Math.round(Math.min(innerWidth, r.right)), b: Math.round(Math.min(innerHeight, r.bottom)) };
  };
  const listPage = () => document.querySelector('.app-sidebar-shell > .sidebar-secondary, .app-sidebar-shell > .activity-sidebar') || document.querySelector('.app-sidebar-shell');
  const chatPanel = () => document.querySelector('.app-main-slot .main-panel') || document.querySelector('.app-main-slot');
  window.__smSamplers = {
    screens: () => {
      const list = vis(listPage());
      const chat = vis(chatPanel());
      const inConv = Boolean(document.querySelector('.app-root.in-conversation'));
      const ready = document.querySelectorAll('.message-bubble[data-message-id]').length > 5 && Boolean(document.querySelector('.composer-input'));
      const g = document.querySelector('.nav-ghost');
      // What is on top, on a 3x3 grid: l = list page, c = chat (main slot), g = nav ghost, o = other.
      const lp = listPage(); const slot = document.querySelector('.app-main-slot');
      let hits = '';
      for (const y of [0.25, 0.5, 0.75]) for (const x of [0.08, 0.5, 0.92]) {
        const e = document.elementFromPoint(innerWidth * x, innerHeight * y);
        hits += !e ? '-' : e.closest('.nav-ghost') ? 'g' : lp && lp.contains(e) ? 'l' : slot && slot.contains(e) ? 'c' : 'o';
      }
      const mid = document.elementFromPoint(innerWidth * 0.08, innerHeight * 0.5);
      const oc = mid && hits[3] === 'o' ? `${mid.tagName.toLowerCase()}.${[...mid.classList].slice(0, 2).join('.')}<${mid.parentElement ? [...mid.parentElement.classList].slice(0, 1).join('.') : ''}` : '';
      return { list, chat, inConv, ready, hits, oc, ghost: document.querySelectorAll('.nav-ghost').length, ghostV: g ? vis(g) : null };
    },
    tabs: () => {
      const pages = [...document.querySelectorAll('.app-sidebar-shell > :not(.nav-rail), .nav-ghost')].map((e) => ({ c: String(e.className).split(/\s+/)[0], ...vis(e) })).filter((p) => p.f * p.o > 0.05);
      const on = document.querySelector('.g-tabbar .g-tab.on .g-tab-label');
      return { pages, ghost: document.querySelectorAll('.nav-ghost').length, anims: document.getAnimations().filter((a) => a.playState === 'running').length, tab: on ? on.textContent : '' };
    },
    keyboard: () => {
      const comp = document.querySelector('.composer-container');
      const r = comp ? comp.getBoundingClientRect() : null;
      const app = document.querySelector('.app-root');
      const ar = app ? app.getBoundingClientRect() : null;
      return { cb: r ? Math.round(r.bottom) : null, ct: r ? Math.round(r.top) : null, app: ar ? Math.round(ar.bottom) : null, sy: Math.round(window.scrollY), ih: innerHeight, vvh: Math.round(window.visualViewport?.height || 0), vvo: Math.round(window.visualViewport?.offsetTop || 0), kb: document.documentElement.classList.contains('kb-open') };
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Stats.
// ---------------------------------------------------------------------------------------------

const median = (xs) => { const v = xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const pct = (xs, p) => { const v = [...xs].sort((a, b) => a - b); if (!v.length) return null; return v[Math.min(v.length - 1, Math.floor(p * v.length))]; };
function frameStats(r, from = r.t0, to = r.t1) {
  const f = r.frames.filter((t) => t >= from && t <= to);
  const d = []; for (let i = 1; i < f.length; i++) d.push(f[i] - f[i - 1]);
  const lt = r.longtasks.filter((x) => x.t + x.d >= from && x.t <= to);
  // Dropped vsyncs: a 33 ms gap = 1 missed frame.
  const dropped = d.reduce((s, x) => s + Math.max(0, Math.round(x / 16.67) - 1), 0);
  return {
    frames: f.length,
    longestFrameMs: d.length ? round(Math.max(...d)) : null,
    p95FrameMs: d.length ? round(pct(d, 0.95)) : null,
    framesOver50: d.filter((x) => x > 50).length,
    droppedPct: d.length ? round((dropped / (d.length + dropped)) * 100) : null,
    longTasks: lt.length,
    longTaskMs: round(lt.reduce((s, x) => s + x.d, 0)),
    layoutShift: Math.round(r.shifts.filter((x) => x.t >= from && x.t <= to).reduce((s, x) => s + x.v, 0) * 1000) / 1000,
  };
}
function summarize(reps) {
  const keys = [...new Set(reps.flatMap((r) => Object.keys(r)))];
  const med = {};
  for (const k of keys) {
    const vals = reps.map((r) => r[k]);
    if (vals.every((v) => typeof v === 'boolean')) med[k] = vals.filter(Boolean).length; // count of reps where true
    else if (vals.some((v) => typeof v === 'number')) med[k] = round(median(vals));
  }
  return { reps, median: med };
}

// ---------------------------------------------------------------------------------------------
// Driver.
// ---------------------------------------------------------------------------------------------

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[ios-smooth] no ${DIST}/index.html (build first, see the header)`); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const started = Date.now();
  const srv = await startServer(DIST, PORT);
  const browser = await pw.chromium.launch({ headless: true, executablePath: fs.existsSync(CHROME) ? CHROME : undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, screen: { width: W, height: H }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark' });
  await ctx.route('**/*', (r) => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(srv.base) ? r.continue() : r.abort()));
  await ctx.addInitScript(installPage, [srv.base, ME]);
  const page = await ctx.newPage();
  const errors = [];
  // The stub bridge has no native plugins; those rejections are expected.
  page.on('pageerror', (e) => { const m = String(e && e.message || e).slice(0, 200); if (!/plugin is not implemented|not implemented/.test(m)) errors.push(m); });
  const cdp = await ctx.newCDPSession(page);
  // CSS-pixel screenshots (390 wide): small enough to keep in the repo.
  const shot = (f) => page.screenshot({ path: path.join(OUT, `${f}.png`), scale: 'css' }).catch(() => {});
  const scenarios = {};
  const findings = [];
  const find = (id, text, data) => { findings.push({ id, text, ...(data ? { data } : {}) }); };

  // --- helpers ---
  const ev = (fn, a) => page.evaluate(fn, a);
  const center = (sel, pick = 'first') => ev(([sel, pick]) => {
    const els = [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight; });
    const e = pick === 'last' ? els[els.length - 1] : els[0];
    if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left + Math.min(r.width / 2, 40)), y: Math.round(r.top + r.height / 2) };
  }, [sel, pick]);
  const tap = async (pt) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y }] }); await sleep(40); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
  const longPress = async (pt, ms = 650) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y }] }); await sleep(ms); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
  // --trace=<dir>: a Chromium trace per measured window (style recalcs with element counts,
  // layouts, script by call site; --trace-inval adds the invalidation reasons). Analyse with
  // e2e/iosSmoothness/traceSummary.cjs. Tracing itself costs time: compare traced runs only.
  const TRACE = args.trace ? path.resolve(String(args.trace)) : null;
  let traceBuf = null; let traceN = 0; let traceName = '';
  if (TRACE) { fs.mkdirSync(TRACE, { recursive: true }); cdp.on('Tracing.dataCollected', (e) => { if (traceBuf) traceBuf.push(...e.value); }); }
  const CATS = ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.stack', 'blink.user_timing', 'v8.execute', ...(args['trace-inval'] ? ['disabled-by-default-devtools.timeline.invalidationTracking'] : [])];
  const start = async (sampler, name) => {
    if (TRACE) { traceBuf = []; traceName = name || sampler || 'window'; await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: CATS } }); }
    return ev((s) => window.__sm.start(s), sampler || null);
  };
  const stop = async () => {
    const r = await ev(() => window.__sm.stop());
    if (TRACE && traceBuf) {
      const done = new Promise((res) => cdp.once('Tracing.tracingComplete', res));
      await cdp.send('Tracing.end'); await done;
      fs.writeFileSync(path.join(TRACE, `${String(++traceN).padStart(2, '0')}-${traceName}.json`), JSON.stringify({ traceEvents: traceBuf }));
      traceBuf = null;
    }
    return r;
  };
  const nativeKb = (px, ms = KB_MS) => ev(([px, h, ms]) => window.__descallNativeKeyboard?.(px, h, ms, true), [px, H, ms]);
  const setVp = (h) => page.setViewportSize({ width: W, height: h });
  const focused = () => ev(() => { const a = document.activeElement; return Boolean(a && (a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName))); });
  const kbOpen = async (mode) => { await nativeKb(KB); if (mode !== 'overlay') { await sleep(60); await setVp(H - KB); } };
  const kbClose = async (mode, during) => { await nativeKb(0); if (mode === 'stuck') { await sleep(500); if (during) await during(); await sleep(500); } if (mode !== 'overlay') await setVp(H); };
  const inChat = () => ev(() => Boolean(document.querySelector('.app-root.in-conversation')) && document.querySelectorAll('.message-bubble[data-message-id]').length > 5);
  const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(120); } return false; };
  const backToList = async () => {
    for (let i = 0; i < 4 && await inChat(); i++) { const b = await center('.app-root.in-conversation .mobile-nav-btn'); if (b) await tap(b); else await ev(() => history.back()); await sleep(900); }
  };
  const gotoTab = async (re) => { const pt = await ev((re) => { const e = [...document.querySelectorAll('.g-tabbar .g-tab')].find((x) => new RegExp(re, 'i').test(x.textContent)); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, re); if (pt) { await tap(pt); await sleep(900); } return Boolean(pt); };
  const openPeer = async () => {
    const pt = await ev((name) => { const e = [...document.querySelectorAll('.dm-item')].find((x) => x.textContent.includes(name) && x.getBoundingClientRect().height > 0); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, PEER.displayName);
    if (!pt) return false; await tap(pt); return waitFor(inChat, 8000);
  };
  const capsuleRest = async () => ev(() => { const r = document.querySelector('.composer-container')?.getBoundingClientRect(); return r ? Math.round(r.bottom) : null; });

  // --- boot (unthrottled) ---
  await page.goto(srv.base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  const booted = await waitFor(() => ev(() => document.querySelectorAll('.dm-item').length > 0 && !document.getElementById('boot-splash')), 60000);
  if (!booted) { await shot('boot-failed'); throw new Error('app did not boot (no .dm-item)'); }
  await sleep(1500);
  const env = await ev(() => ({ glassUi: document.documentElement.classList.contains('glass-ui'), gShell: Boolean(document.querySelector('.app-root.g-shell')), tabbar: Boolean(document.querySelector('.g-tabbar')), conversations: document.querySelectorAll('.dm-item').length, htmlClass: document.documentElement.className }));
  log('env', JSON.stringify(env));
  if (!env.glassUi) find('env.noGlass', 'html.glass-ui is not set: the run did not take the iPhone glass path');
  // Warm the chat once (first open loads chunks) and check the fixtures.
  await openPeer(); await sleep(1500);
  const fixtures = await ev(() => ({ bubbles: document.querySelectorAll('.message-bubble[data-message-id]').length, images: document.querySelectorAll('.message-bubble img.message-image, .message-bubble .message-media-trigger').length, voice: document.querySelectorAll('.message-bubble .voice-message-bubble').length, skin: document.querySelectorAll('.message-bubble.cosmetic-chat-bubble').length }));
  log('fixtures', JSON.stringify(fixtures));
  const REST = await capsuleRest();
  await shot('00-chat-rest');
  await backToList();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  await sleep(800);

  // ---------------- 1. chat open / back ----------------
  if (want('chat')) {
    const open = []; const back = [];
    const timeline = (r, name) => {
      const tap0 = r.tap > r.t0 ? r.tap : r.t0;
      const rows = r.samples.map((x) => [Math.round(x.t - tap0), x.list && x.list.x, x.list && x.list.o, x.chat && x.chat.x, x.chat && x.chat.o, x.ghost, x.ghostV ? x.ghostV.x : null, x.ready ? 1 : 0, x.hits || '', x.oc || '']);
      fs.writeFileSync(path.join(OUT, `timeline-${name}.json`), JSON.stringify({ columns: ['ms after tap', 'list x', 'list opacity', 'chat x', 'chat opacity', 'nav ghosts', 'ghost x', 'chat ready', 'top layer on a 3x3 grid (l list, c chat, g ghost, o other)'], frames: r.frames.map((t) => Math.round(t - tap0)), longtasks: r.longtasks.map((x) => [Math.round(x.t - tap0), Math.round(x.d)]), rows }));
    };
    const screenStats = (r, target) => {
      const tap0 = r.tap > r.t0 ? r.tap : r.t0;
      const s = r.samples.filter((x) => x.t >= tap0);
      const other = target === 'chat' ? 'list' : 'chat';
      // What the eye sees: the chat panel paints over the list (main slot after the
      // sidebar shell), so the list only shows where the chat does not cover it
      // (or everywhere when the chat is see-through).
      // Split = both screens partly on screen side by side (the push / pop is
      // still visibly running). A screen stacked exactly under the other one is
      // not split (it is counted as underlayStillPainted instead). Hit-testing
      // cannot decide this: the underlay is pointer-events:none while it moves.
      const split = (x) => {
        const on = (v, g) => v && v.f > 0.02 && v.o > 0.05;
        const parts = [x.list, x.chat, x.ghostV].filter((v) => on(v));
        return parts.length > 1 && parts.some((v) => v.l > 1 || v.r < W - 1);
      };
      const done = (x) => x[target].f > 0.97 && x[target].o > 0.97 && Math.abs(x[target].x || 0) <= 1 && !split(x) && !x.ghost && (target === 'list' || x.ready);
      let settled = null;
      for (let i = 0; i < s.length; i++) if (done(s[i]) && s.slice(i).every(done)) { settled = s[i].t - tap0; break; }
      const both = s.filter(split);
      // Tap -> first frame where a screen is part-way (the push / pop has visibly started).
      const moving = s.find((x) => (x.chat.x > 1 && x.chat.x < W - 1) || (x.list.x < -1 && x.list.x > -W + 1) || (x.ghostV && x.ghostV.x > 1 && x.ghostV.x < W - 1));
      const late = both.filter((x) => x.t - tap0 > 500);
      const last = s[s.length - 1];
      return {
        // The screen it left is still laid out and painted (under the other one, or see-through) at the end.
        underlayStillPainted: Boolean(last && last[other].f * last[other].o > 0.05),
        motionStartMs: moving ? Math.round(moving.t - tap0) : null,
        // Measured from the first moving frame instead of the tap.
        settledAfterMotionMs: moving && settled != null ? Math.round(settled - (moving.t - tap0)) : null,
        splitAfterMotionMs: moving && both.length ? Math.round(both[both.length - 1].t - moving.t) : 0,
        // Tap until the screen is in place (or the end of the window).
        ...frameStats(r, tap0, settled != null ? tap0 + settled : r.t1),
        // Only the moving part (first moving frame -> in place): how smooth the slide itself is.
        ...(() => { if (!moving) return {}; const m = frameStats(r, moving.t, settled != null ? tap0 + settled : r.t1); return { motionLongestFrameMs: m.longestFrameMs, motionFramesOver50: m.framesOver50, motionDroppedPct: m.droppedPct }; })(),
        settledMs: settled == null ? null : Math.round(settled),
        notSettled: settled == null,
        bothVisibleMs: both.length ? Math.round(both[both.length - 1].t - tap0) : 0,
        bothVisibleAfter500: late.length > 0,
      };
    };
    for (let i = 0; i < REPS; i++) {
      await start('screens');
      const ok = await openPeer();
      await sleep(1200);
      const r1 = await stop();
      if (!ok) { find('chat.openFailed', `rep ${i + 1}: the DM did not open`); continue; }
      open.push(screenStats(r1, 'chat'));
      if (i === 0) timeline(r1, 'chatOpen');
      await sleep(400);
      const b = await center('.app-root.in-conversation .mobile-nav-btn');
      await start('screens');
      if (b) await tap(b);
      await sleep(1400);
      const r2 = await stop();
      back.push(screenStats(r2, 'list'));
      if (i === 0) timeline(r2, 'chatBack');
      await sleep(400);
    }
    scenarios.chatOpen = summarize(open);
    scenarios.chatBack = summarize(back);
    // Screenshots mid-transition (separate pass, the screenshot itself costs frames).
    const pt = await ev((name) => { const e = [...document.querySelectorAll('.dm-item')].find((x) => x.textContent.includes(name)); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, PEER.displayName);
    await tap(pt); await sleep(120); await shot('10-chat-open-mid'); await sleep(1500); await shot('11-chat-open-end');
    const bb = await center('.app-root.in-conversation .mobile-nav-btn');
    if (bb) { await tap(bb); await sleep(120); await shot('12-chat-back-mid'); await sleep(1500); await shot('13-chat-back-end'); }
    log('chat open', JSON.stringify(scenarios.chatOpen.median));
    log('chat back', JSON.stringify(scenarios.chatBack.median));
  }

  // ---------------- 2. bottom tabs ----------------
  if (want('tabs')) {
    await backToList();
    const tabs = await ev(() => [...document.querySelectorAll('.g-tabbar .g-tab')].map((e) => (e.querySelector('.g-tab-label')?.textContent || e.getAttribute('aria-label') || '').trim()));
    log('tabs', tabs.join(' | '));
    const rows = [];
    for (let rep = 0; rep < REPS; rep++) {
      const order = [...tabs.slice(1), tabs[0]];
      for (const name of order) {
        const pt = await ev((name) => { const e = [...document.querySelectorAll('.g-tabbar .g-tab')].find((x) => (x.querySelector('.g-tab-label')?.textContent || x.getAttribute('aria-label') || '').trim() === name); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, name);
        if (!pt) { find(`tabs.missing.${name}`, `tab ${name} not found`); continue; }
        await start('tabs');
        await tap(pt);
        await sleep(1000);
        const r = await stop();
        const tap0 = r.tap > r.t0 ? r.tap : r.t0;
        const s = r.samples.filter((x) => x.t >= tap0);
        const quiet = (x) => !x.ghost && x.anims === 0 && x.pages.length <= 1;
        let settled = null;
        for (let i = 0; i < s.length; i++) if (quiet(s[i]) && s.slice(i).every(quiet)) { settled = s[i].t - tap0; break; }
        const multi = s.filter((x) => x.pages.length > 1 || x.ghost > 0);
        const late = multi.filter((x) => x.t - tap0 > 500);
        rows.push({ tab: name, ...frameStats(r, tap0, settled != null ? tap0 + settled : r.t1), settledMs: settled == null ? null : Math.round(settled), notSettled: settled == null, twoPagesMs: multi.length ? Math.round(multi[multi.length - 1].t - tap0) : 0, twoPagesAfter500: late.length > 0, maxPages: Math.max(0, ...s.map((x) => x.pages.length)) });
        if (rep === 0 && name === order[0]) { /* nothing */ }
      }
    }
    // One mid-fade screenshot.
    if (tabs[1]) { await gotoTab(`^${tabs[0]}`); const pt = await ev(() => { const e = document.querySelectorAll('.g-tabbar .g-tab')[1]; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await tap(pt); await sleep(100); await shot('20-tab-mid'); await sleep(1000); }
    const perTab = {};
    for (const r of rows) (perTab[r.tab] ||= []).push(r);
    scenarios.tabs = summarize(rows);
    scenarios.tabs.perTab = Object.fromEntries(Object.entries(perTab).map(([k, v]) => [k, summarize(v).median]));
    log('tabs', JSON.stringify(scenarios.tabs.median));
    await gotoTab(`^${tabs[0]}`);
  }

  // ---------------- 3. keyboard ----------------
  const kbRun = async (mode, shotName) => {
    await sleep(300);
    const restCb = await capsuleRest();
    const c = await center('.composer-input');
    await start('keyboard', `kb-${mode}`);
    await tap(c);
    await ev(() => document.querySelector('.composer-input')?.focus());
    const tOpen = await ev(() => performance.now());
    await kbOpen(mode);
    await sleep(900);
    const pan = await ev(() => { const y0 = window.scrollY; window.scrollTo(0, 400); const y1 = window.scrollY; window.scrollTo(0, y0); return y1; });
    if (shotName) await shot(`${shotName}-open`);
    const tClose = await ev(() => performance.now());
    await ev(() => document.activeElement?.blur());
    await kbClose(mode, shotName ? () => shot(`${shotName}-stuck-viewport`) : null);
    await sleep(900);
    if (shotName) await shot(`${shotName}-closed`);
    const bottomHit = await ev(([w, h]) => { const e = document.elementFromPoint(w / 2, h - 3); return e ? `${e.tagName.toLowerCase()}.${[...e.classList].slice(0, 2).join('.')}` : null; }, [W, H]);
    const r = await stop();
    const s = r.samples;
    if (shotName) fs.writeFileSync(path.join(OUT, `timeline-keyboard-${mode}.json`), JSON.stringify({ columns: ['ms after focus', 'capsule top', 'capsule bottom', 'shell bottom', 'scrollY', 'innerHeight', 'visualViewport height', 'html.kb-open'], openAt: 0, closeAt: Math.round(tClose - tOpen), longtasks: r.longtasks.map((x) => [Math.round(x.t - tOpen), Math.round(x.d)]), rows: s.map((x) => [Math.round(x.t - tOpen), x.ct, x.cb, x.app, x.sy, x.ih, x.vvh, x.kb ? 1 : 0]) }));
    const kbTop = H - KB; // overlay or resized, the keyboard's top edge is at H - KB on screen
    const openPhase = s.filter((x) => x.t >= tOpen && x.t < tClose);
    const settledOpen = openPhase.filter((x) => x.t >= tOpen + 600);
    const so = settledOpen[settledOpen.length - 1] || openPhase[openPhase.length - 1] || {};
    let jump = 0; for (let i = 1; i < openPhase.length; i++) if (openPhase[i].cb != null && openPhase[i - 1].cb != null) jump = Math.max(jump, Math.abs(openPhase[i].cb - openPhase[i - 1].cb));
    const aboveKb = openPhase.filter((x) => x.t >= tOpen + 400 && x.cb != null).map((x) => kbTop - x.cb);
    const closePhase = s.filter((x) => x.t >= tClose);
    const sc = closePhase[closePhase.length - 1] || {};
    let cJump = 0; for (let i = 1; i < closePhase.length; i++) if (closePhase[i].cb != null && closePhase[i - 1].cb != null) cJump = Math.max(cJump, Math.abs(closePhase[i].cb - closePhase[i - 1].cb));
    // While WebKit still holds the short viewport (stuck mode, first 1.2 s after close).
    const stuck = mode === 'stuck' ? closePhase.filter((x) => x.t >= tClose + 600 && x.t < tClose + 950) : [];
    const st = stuck[stuck.length - 1] || null;
    return {
      ...frameStats(r, tOpen, r.t1),
      openCapsuleGapToKb: so.cb == null ? null : kbTop - so.cb,
      openCapsuleMaxOffKb: aboveKb.length ? Math.max(...aboveKb.map((v) => Math.abs(v - 8))) : null,
      openCapsuleMinY: openPhase.length ? Math.min(...openPhase.filter((x) => x.ct != null).map((x) => x.ct)) : null,
      openBiggestJumpPx: jump,
      // How far above its final place the capsule went while the keyboard came up (double lift / overshoot).
      openOvershootPx: so.ct == null || !openPhase.length ? null : Math.max(0, so.ct - Math.min(...openPhase.filter((x) => x.ct != null).map((x) => x.ct))),
      openShellBottom: so.app ?? null,
      openScrollY: so.sy ?? null,
      openVvOffset: so.vvo ?? null,
      openKbClass: Boolean(so.kb),
      documentPannable: pan > 0,
      closedCapsuleVsRest: sc.cb == null || restCb == null ? null : sc.cb - restCb,
      closedGapBelowShell: sc.app == null ? null : H - sc.app,
      closedScrollY: sc.sy ?? null,
      closedKbClass: Boolean(sc.kb),
      closeBiggestJumpPx: cJump,
      // While WebKit holds the short viewport: where the capsule is, and how much of the screen is outside the page (the dark block).
      ...(st ? { stuckCapsuleVsRest: restCb == null || st.cb == null ? null : st.cb - restCb, stuckBlankBelowPage: H - Math.min(st.ih, st.app ?? st.ih) } : {}),
      bottomEdgeElement: bottomHit,
    };
  };
  if (want('keyboard')) {
    await backToList();
    await openPeer(); await sleep(900);
    for (const mode of ['ios26', 'overlay', 'stuck']) {
      const reps = [];
      for (let i = 0; i < REPS; i++) reps.push(await kbRun(mode, i === 0 ? `30-kb-${mode}` : null));
      scenarios[`keyboard_${mode}`] = summarize(reps);
      scenarios[`keyboard_${mode}`].bottomEdgeElement = reps.map((r) => r.bottomEdgeElement);
      log(`keyboard ${mode}`, JSON.stringify(scenarios[`keyboard_${mode}`].median));
    }
  }

  // ---------------- 4. long press with the keyboard open ----------------
  if (want('longpress')) {
    if (!await inChat()) { await backToList(); await openPeer(); await sleep(900); }
    const reps = [];
    for (let i = 0; i < REPS; i++) {
      await sleep(300);
      const restCb = await capsuleRest();
      const c = await center('.composer-input');
      await tap(c); await ev(() => document.querySelector('.composer-input')?.focus());
      await kbOpen('ios26'); await sleep(800);
      await start('keyboard');
      const bubble = await ev(() => { const bs = [...document.querySelectorAll('.message-bubble[data-message-id]')].filter((b) => { const r = b.getBoundingClientRect(); return r.top > 120 && r.bottom < innerHeight - 90 && !b.querySelector('img, audio, .voice-message'); }); const b = bs[bs.length - 1]; if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.left + Math.min(30, r.width / 2)), y: Math.round(r.top + r.height / 2) }; });
      if (!bubble) { await stop(); find('longpress.noBubble', 'no bubble above the keyboard to long press'); break; }
      await longPress(bubble);
      await sleep(600);
      const menu = await ev(() => {
        const boxes = [...document.querySelectorAll('.g-menu, .g-react-bar, [role="menu"]')].map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0);
        const cap = document.querySelector('.composer-container')?.getBoundingClientRect();
        return { pop: document.querySelectorAll('.g-msg-pop').length, menu: boxes.length, bottom: boxes.length ? Math.round(Math.max(...boxes.map((r) => r.bottom))) : null, top: boxes.length ? Math.round(Math.min(...boxes.map((r) => r.top))) : null, cb: cap ? Math.round(cap.bottom) : null, ih: innerHeight };
      });
      const focusDuringMenu = await focused();
      if (i === 0) await shot('40-longpress-menu');
      // The keyboard follows the first responder.
      let kbClosedByMenu = false;
      if (!focusDuringMenu) { kbClosedByMenu = true; await kbClose('ios26'); await sleep(400); }
      // Close the menu: tap the scrim near the top, Escape as a fallback.
      await tap({ x: Math.round(W / 2), y: 70 });
      await sleep(700);
      if (await ev(() => document.querySelectorAll('.g-msg-pop').length)) { await page.keyboard.press('Escape'); await sleep(600); }
      const focusAfter = await focused();
      if (focusAfter && kbClosedByMenu) { await kbOpen('ios26'); }
      if (!focusAfter && !kbClosedByMenu) { await kbClose('ios26'); }
      await sleep(900);
      if (i === 0) await shot('41-longpress-after');
      const after = await ev(() => {
        const r = document.querySelector('.composer-container')?.getBoundingClientRect();
        const app = document.querySelector('.app-root')?.getBoundingClientRect();
        return { cb: r ? Math.round(r.bottom) : null, app: app ? Math.round(app.bottom) : null, sy: Math.round(scrollY), kb: document.documentElement.classList.contains('kb-open'), pop: document.querySelectorAll('.g-msg-pop').length, bodyStyle: document.body.getAttribute('style') || '', htmlStyle: document.documentElement.getAttribute('style')?.slice(0, 300) || '', ih: innerHeight, inert: document.querySelectorAll('[inert]').length };
      });
      const r = await stop();
      const expectBottom = focusAfter ? H - KB - 8 : restCb;
      reps.push({
        ...frameStats(r),
        menuOpened: menu.pop + menu.menu > 0,
        // > 0: part of the menu sits under the (still open) keyboard.
        menuBelowKbTopPx: menu.bottom == null || !focusDuringMenu ? null : menu.bottom - (H - KB),
        menuTopY: menu.top,
        keptFocusDuringMenu: focusDuringMenu,
        focusAfterClose: focusAfter,
        capsuleOffAfterClose: after.cb == null || expectBottom == null ? null : after.cb - expectBottom,
        gapBelowShellAfter: after.app == null ? null : (focusAfter ? H - KB : H) - after.app,
        scrollYAfter: after.sy,
        kbClassAfter: after.kb,
        kbClassMismatch: after.kb !== focusAfter,
        menuLeftovers: after.pop,
        inertLeft: after.inert,
        bodyStyleLeft: Boolean(after.bodyStyle && /position|overflow|top/.test(after.bodyStyle)),
      });
      if (i === 0) log('longpress after', JSON.stringify(after));
      await ev(() => document.activeElement?.blur());
      if (await ev(() => document.documentElement.classList.contains('kb-open')) || (await page.viewportSize()).height !== H) await kbClose('ios26');
      await sleep(600);
    }
    scenarios.longPressKb = summarize(reps);
    log('long press', JSON.stringify(scenarios.longPressKb.median));
  }

  // ---------------- 5. fling ----------------
  const fling = async (sel) => {
    const box = await ev((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), h: Math.round(r.height) }; }, sel);
    if (!box) return null;
    await start(null);
    const t0 = await ev(() => performance.now());
    await cdp.send('Input.synthesizeScrollGesture', { x: box.x, y: box.y, yDistance: Math.min(box.h - 40, 500) * 4, speed: 4000, gestureSourceType: 'touch', repeatCount: 0 }).catch(() => {});
    await sleep(400);
    await cdp.send('Input.synthesizeScrollGesture', { x: box.x, y: box.y, yDistance: -Math.min(box.h - 40, 500) * 4, speed: 4000, gestureSourceType: 'touch', repeatCount: 0 }).catch(() => {});
    await sleep(600);
    const r = await stop();
    return frameStats(r, t0, r.t1);
  };
  if (want('fling')) {
    if (!await inChat()) { await backToList(); await openPeer(); await sleep(900); }
    const msgs = []; for (let i = 0; i < REPS; i++) { const x = await fling('.messages-container'); if (x) msgs.push(x); }
    scenarios.flingMessages = summarize(msgs);
    await backToList();
    const list = []; for (let i = 0; i < REPS; i++) { const x = await fling('.app-sidebar-shell .dm-list, .app-sidebar-shell [class*="dm-list"], .app-sidebar-shell .sidebar-secondary'); if (x) list.push(x); }
    scenarios.flingList = summarize(list);
    log('fling messages', JSON.stringify(scenarios.flingMessages.median));
    log('fling list', JSON.stringify(scenarios.flingList.median));
  }

  // ---------------- 6. typing ----------------
  if (want('typing')) {
    if (!await inChat()) { await backToList(); await openPeer(); await sleep(900); }
    const reps = [];
    const TEXT = 'Merhaba nasilsin ok!'; // 20 characters
    for (let i = 0; i < REPS; i++) {
      const c = await center('.composer-input');
      await tap(c); await ev(() => document.querySelector('.composer-input')?.focus());
      await kbOpen('ios26'); await sleep(700);
      await start(null);
      for (const ch of TEXT) { await page.keyboard.type(ch); await sleep(70); }
      await sleep(400);
      const r = await stop();
      const lat = r.keys.filter((k) => k.frame).map((k) => k.frame - k.down);
      const evd = r.events.filter((e) => /key|input|beforeinput/.test(e.name)).map((e) => e.d);
      reps.push({ ...frameStats(r), keys: r.keys.length, keyToFrameMedianMs: round(median(lat)), keyToFrameMaxMs: lat.length ? round(Math.max(...lat)) : null, eventTimingMaxMs: evd.length ? Math.max(...evd) : 0, slowKeyEvents: evd.filter((d) => d > 50).length });
      await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace');
      await ev(() => { const e = document.querySelector('.composer-input'); if (e && e.value) { const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(e, ''); e.dispatchEvent(new Event('input', { bubbles: true })); } });
      await ev(() => document.activeElement?.blur());
      await kbClose('ios26'); await sleep(600);
    }
    scenarios.typing = summarize(reps);
    log('typing', JSON.stringify(scenarios.typing.median));
  }

  // ---------------- 6b. first touch after idle ----------------
  // html.app-idle goes on after 15 s without input (lib/appVisibility.js); the first touch
  // takes it off. The class is put on directly (same as the idle timer does), then a fling
  // of the message list: long tasks / frames of that first gesture.
  if (want('idletouch')) {
    if (!await inChat()) { await backToList(); await openPeer(); await sleep(900); }
    const reps = [];
    for (let i = 0; i < REPS; i++) {
      await sleep(400);
      await start(null, 'idle-on');
      await ev(() => document.documentElement.classList.add('app-idle'));
      await sleep(800);
      const on = await stop();
      const onStats = frameStats(on, on.t0, on.t1);
      const box = await ev(() => { const e = document.querySelector('.messages-container'); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), h: Math.round(r.height) }; });
      await start(null, 'idle-touch');
      const t0 = await ev(() => performance.now());
      await cdp.send('Input.synthesizeScrollGesture', { x: box.x, y: box.y, yDistance: Math.min(box.h - 40, 500) * 2, speed: 3000, gestureSourceType: 'touch', repeatCount: 0 }).catch(() => {});
      await sleep(700);
      const r = await stop();
      const firstMs = frameStats(r, t0, t0 + 400);
      const stillIdle = await ev(() => document.documentElement.classList.contains('app-idle'));
      await sleep(1500);
      const idleAfter = await ev(() => document.documentElement.classList.contains('app-idle'));
      reps.push({ idleOnLongTaskMs: onStats.longTaskMs, idleOnLongestFrameMs: onStats.longestFrameMs, first400LongTaskMs: firstMs.longTaskMs, first400LongestFrameMs: firstMs.longestFrameMs, gestureLongTaskMs: frameStats(r, t0, r.t1).longTaskMs, gestureFramesOver50: frameStats(r, t0, r.t1).framesOver50, idleRightAfterGesture: stillIdle, idle1500msAfter: idleAfter });
    }
    scenarios.idleTouch = summarize(reps);
    log('idle touch', JSON.stringify(scenarios.idleTouch.median));
  }

  // ---------------- 7. idle ----------------
  if (want('idle')) {
    if (!await inChat()) { await backToList(); await openPeer(); }
    await sleep(1500);
    await cdp.send('Performance.enable');
    const reps = [];
    const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    for (let i = 0; i < REPS; i++) {
      await start(null);
      const a = await metric(); await sleep(10000); const b = await metric();
      const r = await stop();
      const sec = (b.Timestamp - a.Timestamp) || 10;
      const anims = await ev(() => document.getAnimations().filter((x) => x.playState === 'running').map((x) => { const t = x.effect && x.effect.target; return t ? `${t.tagName.toLowerCase()}.${[...t.classList].slice(0, 2).join('.')}:${x.animationName || x.transitionProperty || 'waapi'}` : 'doc'; }));
      reps.push({ scriptMsPerSec: round(((b.ScriptDuration - a.ScriptDuration) * 1000) / sec), taskMsPerSec: round(((b.TaskDuration - a.TaskDuration) * 1000) / sec), styleRecalcsPerSec: round((b.RecalcStyleCount - a.RecalcStyleCount) / sec), layoutsPerSec: round((b.LayoutCount - a.LayoutCount) / sec), runningAnimations: anims.length, longTasks: r.longtasks.length });
      if (i === 0 && anims.length) log('idle running animations', anims.slice(0, 10).join(', '));
    }
    scenarios.idle = summarize(reps);
    log('idle', JSON.stringify(scenarios.idle.median));
  }

  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {});
  await browser.close(); srv.close();

  // ---------------- findings ----------------
  const M = (k) => scenarios[k]?.median || {};
  const FINDINGS = [
    ['chatOpen', (m) => m.bothVisibleAfter500 > 0, 'chat open: list and chat both on screen (split) later than 500 ms after the tap'],
    ['chatBack', (m) => m.bothVisibleAfter500 > 0, 'chat back: list and chat both on screen (split) later than 500 ms after the tap'],
    ['chatOpen', (m) => m.splitAfterMotionMs > 600, 'chat open: the push runs longer than 600 ms once it starts'],
    ['chatBack', (m) => m.splitAfterMotionMs > 600, 'chat back: the pop runs longer than 600 ms once it starts'],
    ['chatOpen', (m) => m.notSettled > 0, 'chat open: screen never settled (fully on, other gone) within 1.2 s'],
    ['chatBack', (m) => m.notSettled > 0, 'chat back: screen never settled within 1.4 s'],
    ['chatOpen', (m) => m.framesOver50 > 0, 'chat open: frames over 50 ms during the push'],
    ['chatBack', (m) => m.framesOver50 > 0, 'chat back: frames over 50 ms during the pop'],
    ['tabs', (m) => m.framesOver50 > 0, 'tab switch: frames over 50 ms'],
    ['tabs', (m) => m.twoPagesAfter500 > 0, 'tab switch: two pages (or a ghost) still visible after 500 ms'],
    ['longPressKb', (m) => m.menuLeftovers > 0 || m.inertLeft > 0 || m.bodyStyleLeft > 0, 'long press with keyboard: menu layer / inert / body style left behind after closing'],
    ['longPressKb', (m) => m.capsuleOffAfterClose != null && Math.abs(m.capsuleOffAfterClose) > 4, 'long press with keyboard: capsule not where it belongs after closing the menu'],
    ['longPressKb', (m) => m.gapBelowShellAfter != null && Math.abs(m.gapBelowShellAfter) > 2, 'long press with keyboard: shell height wrong after closing the menu'],
    ['longPressKb', (m) => m.menuBelowKbTopPx != null && m.menuBelowKbTopPx > 0, 'long press with keyboard: the menu reaches under the keyboard'],
    ['longPressKb', (m) => m.keptFocusDuringMenu > 0 && m.focusAfterClose === 0, 'long press with keyboard: closing the menu drops the composer focus (the keyboard goes away)'],
    ['chatOpen', (m) => m.motionStartMs > 200, 'chat open: the push starts more than 200 ms after the tap'],
    ['longPressKb', (m) => m.kbClassMismatch > 0, 'long press with keyboard: html.kb-open does not match the focus after closing'],
    ['longPressKb', (m) => m.framesOver50 > 0, 'long press with keyboard: frames over 50 ms'],
    ['flingMessages', (m) => m.framesOver50 > 0, 'message list fling: frames over 50 ms'],
    ['flingList', (m) => m.framesOver50 > 0, 'conversation list fling: frames over 50 ms'],
    ['typing', (m) => m.keyToFrameMaxMs > 50 || m.slowKeyEvents > 0, 'typing: a keystroke took more than 50 ms to reach a frame'],
    ['idle', (m) => m.scriptMsPerSec > 5, 'idle chat: more than 5 ms of script per second'],
    ['idle', (m) => m.runningAnimations > 0, 'idle chat: animations still running at rest'],
  ];
  for (const mode of ['ios26', 'overlay', 'stuck']) {
    const k = `keyboard_${mode}`;
    FINDINGS.push(
      [k, (m) => m.openCapsuleGapToKb != null && (m.openCapsuleGapToKb < 0 || m.openCapsuleGapToKb > 16), `keyboard ${mode}: capsule not resting on the keyboard (gap to keyboard top should be ~8 px)`],
      [k, (m) => m.openCapsuleMaxOffKb != null && m.openCapsuleMaxOffKb > 24, `keyboard ${mode}: capsule strayed from the keyboard top while it was up`],
      [k, (m) => m.openOvershootPx > 8, `keyboard ${mode}: capsule shot past its place above the keyboard while opening (double lift)`],
      [k, (m) => m.openBiggestJumpPx > 120, `keyboard ${mode}: capsule jumped more than 120 px in one frame while opening`],
      [k, (m) => m.openScrollY > 0 || m.closedScrollY > 0, `keyboard ${mode}: the document is scrolled (window.scrollY != 0)`],
      [k, (m) => m.closedGapBelowShell != null && Math.abs(m.closedGapBelowShell) > 2, `keyboard ${mode}: gap under the shell after the keyboard closed`],
      [k, (m) => m.closedCapsuleVsRest != null && Math.abs(m.closedCapsuleVsRest) > 2, `keyboard ${mode}: capsule not back at its resting place after close`],
      [k, (m) => m.closedKbClass > 0, `keyboard ${mode}: html.kb-open still set after close`],
      [k, (m) => m.stuckBlankBelowPage != null && m.stuckBlankBelowPage > 2, `keyboard ${mode}: part of the screen is outside the page (dark block) while WebKit keeps the short viewport`],
      [k, (m) => m.stuckCapsuleVsRest != null && Math.abs(m.stuckCapsuleVsRest) > 2, `keyboard ${mode}: capsule hangs at the keyboard height while WebKit keeps the short viewport`],
      [k, (m) => m.framesOver50 > 0, `keyboard ${mode}: frames over 50 ms`],
      [k, (m) => m.documentPannable > 0, `keyboard ${mode}: the document can be scrolled (WebKit can pan the page under the header)`],
    );
  }
  for (const [k, test, text] of FINDINGS) {
    const m = M(k);
    if (scenarios[k] && test(m)) find(`${k}.${text.replace(/^.*?: /, '').replace(/[^a-z0-9]+/gi, '_').slice(0, 48)}`, text, Object.fromEntries(Object.entries(m).slice(0, 30)));
  }
  if (errors.length) find('page.errors', `${errors.length} page errors`, { first: errors.slice(0, 5) });

  let commit = '';
  try { commit = execSync('git rev-parse --short HEAD', { cwd: __dirname }).toString().trim(); } catch { /* ignore */ }
  const res = { meta: { date: new Date().toISOString(), commit, dist: path.basename(DIST), viewport: `${W}x${H}@3x`, keyboard: KB, cpuThrottle: CPU, reps: REPS, env, fixtures, composerRestBottom: REST, runtimeSec: Math.round((Date.now() - started) / 1000) }, scenarios, findings };
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(res, null, 2));
  const md = renderMd(res);
  fs.writeFileSync(path.join(OUT, 'results.md'), md);
  console.log(md);
  if (args.compare) {
    const oldRes = JSON.parse(fs.readFileSync(path.resolve(String(args.compare)), 'utf8'));
    const cmp = compareTable(oldRes, res);
    fs.writeFileSync(path.join(OUT, 'compare.md'), cmp);
    console.log('\n## Before / after\n'); console.log(cmp);
  }
  log(`done in ${res.meta.runtimeSec}s -> ${OUT}`);
}

function renderMd(res) {
  const L = [];
  const m = res.meta;
  L.push(`# iPhone smoothness run (${m.commit || 'unknown commit'}, ${m.date.slice(0, 16)})`, '');
  L.push(`Viewport ${m.viewport}, CPU throttle ${m.cpuThrottle}x, keyboard ${m.keyboard} px, ${m.reps} reps (median, booleans = reps where true). glass-ui: ${m.env.glassUi}, fixtures: ${JSON.stringify(m.fixtures)}, composer at rest ends at y=${m.composerRestBottom}. Runtime ${m.runtimeSec} s.`, '');
  for (const [name, sc] of Object.entries(res.scenarios)) {
    L.push(`## ${name}`, '', '| metric | median | reps |', '|---|---:|---|');
    for (const [k, v] of Object.entries(sc.median)) L.push(`| ${k} | ${v} | ${sc.reps.map((r) => (typeof r[k] === 'boolean' ? (r[k] ? 'yes' : 'no') : r[k] ?? '-')).join(', ')} |`);
    if (sc.perTab) { L.push('', '| tab | longest frame ms | frames > 50 ms | settled ms | max pages |', '|---|---:|---:|---:|---:|'); for (const [t, v] of Object.entries(sc.perTab)) L.push(`| ${t} | ${v.longestFrameMs} | ${v.framesOver50} | ${v.settledMs} | ${v.maxPages} |`); }
    if (sc.bottomEdgeElement) L.push('', `Painted at the bottom edge after close: ${[...new Set(sc.bottomEdgeElement)].join(', ')}`);
    L.push('');
  }
  L.push('## Findings', '');
  if (!res.findings.length) L.push('None past the thresholds.');
  for (const f of res.findings) L.push(`- **${f.id}**: ${f.text}`);
  return L.join('\n');
}

main().catch((e) => { console.error(e); process.exit(1); });
