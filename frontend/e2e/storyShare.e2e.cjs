'use strict';

/**
 * "Seri ve rozet hikâyesi" e2e (owner pick draft A "Gece camı", docs/design/story-share/).
 *
 * Same harness as typingStrip.e2e.cjs: the built dist plus an in-process mock API + Socket.IO
 * server on 127.0.0.1, every other URL aborted. Per device:
 *   - streak: the socket sends dm:streak:milestone (30 days with Mert, whose photo is kept out
 *     of shares) -> one toast "Hikâyende paylaş" -> the share window: title, privacy notice,
 *     live preview, Video / Görsel switch, Kaydet; the downloaded MP4 is checked (ftyp box,
 *     5 s, 150 frames, 1080 x 1920, a keyframe every second) and so is the PNG (1080 x 1920),
 *     whose QR is decoded with jsQR (= descall.com/r/demir);
 *   - the toast is shown once per pair + milestone on this device (a second event: no toast);
 *   - badge: special-badge:granted (ilk100, serial 42) -> "Rozet kazandın" -> Paylaş opens the
 *     same window with the badge story and "Sohbete gönder";
 *   - desktop-recorder: WebCodecs removed -> MediaRecorder path; desktop-image: no encoder at all
 *     -> image only, the window says so.
 * With DESCALL_E2E_SHOTS set it saves screenshots (docs/design/story-share/built-a-*.png), the
 * final frames and a side-by-side compare with the draft.
 *
 * Run from frontend/ (any free port):
 *   VITE_API_BASE_URL=http://127.0.0.1:5391 VITE_SOCKET_URL=http://127.0.0.1:5391 npx vite build --outDir dist-e2e
 *   DESCALL_E2E_PORT=5391 node e2e/storyShare.e2e.cjs
 * Env: PLAYWRIGHT_CORE, DESCALL_E2E_NODE_MODULES (a node_modules with socket.io when backend/ has none), CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_PORT,
 *      DESCALL_E2E_DEVICES=desktop,desktop-light,iphone,desktop-recorder,desktop-image.
 * Prints "[e2e-story] OK" and exits 0, or "[e2e-story] FAIL <reason>" and exits 1.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { Server } = require(require.resolve('socket.io', { paths: [path.join(__dirname, '../backend/node_modules'), __dirname, ...(process.env.DESCALL_E2E_NODE_MODULES ? [process.env.DESCALL_E2E_NODE_MODULES] : [])] }));
const jsQR = require('jsqr');

const DIST = process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5391);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const DRAFTS = path.join(__dirname, '../../docs/design/story-share');
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,desktop-light,iphone,desktop-recorder,desktop-image').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-story]', ...a);

const photo = (a, b) => `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="25" r="11" fill="rgba(255,255,255,.82)"/><path d="M12 64c2-13 10-20 20-20s18 7 20 20z" fill="rgba(255,255,255,.82)"/></svg>`
)}`;

const ME = { id: '00000000-0000-4000-8000-0000000000f1', username: 'demir', displayName: 'Ayşe', display_name: 'Ayşe', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online', avatarUrl: photo('#8fc7d8', '#e58f7b'), createdAt: '2025-01-02T10:00:00.000Z' };
const MERT = { id: '00000000-0000-4000-8000-00000000f002', username: 'mert', displayName: 'Mert', display_name: 'Mert', status: 'online', avatarUrl: 'https://media.descall.test/mert.png', profileHidden: ['avatar'], createdAt: '2025-02-22T10:00:00.000Z' };
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
const STREAK = { peerId: MERT.id, count: 30, best: 30, status: 'alive', startedOn: '2026-11-15', doneToday: true, meToday: true, peerToday: true, tier: 4 };

function api(p) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/api\/dm-streaks$/.test(p)) return { ready: true, streaks: [STREAK], best: 30, settings: {} };
  if (/\/api\/special-badges\/catalog$/.test(p)) return { badges: [{ id: 'ilk100', holders: 100, maxHolders: 100 }, { id: 'ekim29', holders: 12 }] };
  if (/\/api\/special-badges\/users\//.test(p)) return { badges: [], equipped: null };
  if (/\/api\/special-badges\/auto$/.test(p)) return { rules: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/dm\/previews$/.test(p)) return { dmPreviewsByPeer: { [MERT.id]: 'Yarın da yazarız' }, dmLastActivityByPeer: { [MERT.id]: iso(20) }, previews: {} };
  if (/\/friends(\/list)?$/.test(p)) return { friends: [MERT] };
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
    socket.emit('friend:list', [{ ...MERT, lastMessage: 'Yarın da yazarız', lastActivity: iso(20) }]);
    socket.emit('friend:requests', []);
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io, port: server.address().port })));
}
const emitAll = (ev, payload) => { for (const s of sockets) s.emit(ev, payload); };

// ---- file checks --------------------------------------------------------------------------------
/** Minimal PNG decoder (8-bit RGB / RGBA, not interlaced: what canvas.toBlob writes). */
function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let off = 8; let w = 0; let h = 0; let ct = 0; const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off); const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; if (data[8] !== 8 || data[12] !== 0) throw new Error('unsupported PNG'); }
    if (type === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : 0;
  if (!bpp) throw new Error(`PNG colour type ${ct}`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp; const out = new Uint8ClampedArray(w * h * 4); const prev = Buffer.alloc(stride); const cur = Buffer.alloc(stride);
  for (let y = 0; y < h; y += 1) {
    const f = raw[y * (stride + 1)];
    raw.copy(cur, 0, y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i += 1) {
      const a = i >= bpp ? cur[i - bpp] : 0; const b = prev[i]; const c = i >= bpp ? prev[i - bpp] : 0;
      let v = cur[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 255;
    }
    for (let x = 0; x < w; x += 1) {
      const o = (y * w + x) * 4; const s = x * bpp;
      out[o] = cur[s]; out[o + 1] = cur[s + 1]; out[o + 2] = cur[s + 2]; out[o + 3] = bpp === 4 ? cur[s + 3] : 255;
    }
    cur.copy(prev);
  }
  return { width: w, height: h, data: out };
}
/** MP4 boxes: ftyp brand, duration, track size, sample + keyframe counts (plain or fragmented MP4). */
function inspectMp4(buf) {
  const info = { ftyp: null, duration: 0, width: 0, height: 0, samples: 0, keyframes: 0, fragmented: false };
  let mvhd = 0; let mdhdScale = 0; let fragUnits = 0; let fragSamples = 0; let defDur = 0;
  const walk = (start, end) => {
    let off = start;
    while (off + 8 <= end) {
      let size = buf.readUInt32BE(off); const type = buf.toString('ascii', off + 4, off + 8); let head = 8;
      if (size === 1) { size = Number(buf.readBigUInt64BE(off + 8)); head = 16; }
      if (size === 0) size = end - off;
      if (size < 8) break;
      const body = off + head;
      if (type === 'ftyp') info.ftyp = buf.toString('ascii', body, body + 4);
      if (type === 'mvhd') { const v = buf[body]; const ts = v === 1 ? buf.readUInt32BE(body + 20) : buf.readUInt32BE(body + 12); const d = v === 1 ? Number(buf.readBigUInt64BE(body + 24)) : buf.readUInt32BE(body + 16); mvhd = ts ? d / ts : 0; }
      if (type === 'mdhd') { const v = buf[body]; mdhdScale = v === 1 ? buf.readUInt32BE(body + 20) : buf.readUInt32BE(body + 12); }
      if (type === 'tkhd') { const v = buf[body]; const p = body + (v === 1 ? 88 : 76); info.width = buf.readUInt32BE(p) / 65536; info.height = buf.readUInt32BE(p + 4) / 65536; }
      if (type === 'stsz') info.samples = buf.readUInt32BE(body + 8);
      if (type === 'stss') info.keyframes = buf.readUInt32BE(body + 4);
      if (type === 'tfhd') {
        const flags = buf.readUInt32BE(body) & 0xffffff; let p = body + 8;
        if (flags & 0x1) p += 8; if (flags & 0x2) p += 4;
        defDur = flags & 0x8 ? buf.readUInt32BE(p) : defDur;
      }
      if (type === 'trun') {
        info.fragmented = true;
        const flags = buf.readUInt32BE(body) & 0xffffff; const n = buf.readUInt32BE(body + 4); let p = body + 8;
        if (flags & 0x1) p += 4; if (flags & 0x4) p += 4;
        const per = ((flags & 0x100) ? 4 : 0) + ((flags & 0x200) ? 4 : 0) + ((flags & 0x400) ? 4 : 0) + ((flags & 0x800) ? 4 : 0);
        for (let i = 0; i < n; i += 1) { fragUnits += flags & 0x100 ? buf.readUInt32BE(p) : defDur; p += per; }
        fragSamples += n;
      }
      if (['moov', 'trak', 'mdia', 'minf', 'stbl', 'moof', 'traf'].includes(type)) walk(body, off + size);
      off += size;
    }
  };
  walk(0, buf.length);
  info.duration = mvhd > 0 ? mvhd : mdhdScale ? fragUnits / mdhdScale : 0;
  if (!info.samples) info.samples = fragSamples;
  return info;
}

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, light: false, badge: true },
  'desktop-light': { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, light: true, badge: false },
  iphone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: false, badge: true },
  'desktop-recorder': { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, light: false, noWebCodecs: true },
  'desktop-image': { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, light: false, noWebCodecs: true, noRecorder: true },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(page, label, fn, arg, timeoutMs = 15000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeoutMs) {
    try { last = await page.evaluate(fn, arg); } catch (err) { last = `ERR ${err.message}`; }
    if (last && last.ok) return last;
    await sleep(150);
  }
  throw new Error(`${label}: not reached (last ${JSON.stringify(last)})`);
}
async function shot(page, name, opts = {}) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `built-a-${name}.png`), ...opts });
}
async function dismissBanner(page) {
  await page.evaluate(() => { const b = document.querySelector('.app-notif-banner'); const btns = b ? b.querySelectorAll('button') : []; if (btns.length) btns[btns.length - 1].click(); });
  await sleep(300);
}
const windowState = () => {
  const w = document.querySelector('[data-testid="story-share"] .sts-win');
  if (!w) return { ok: false };
  const seg = [...w.querySelectorAll('.sts-seg [role="radio"]')].map((b) => ({ label: b.textContent.trim(), on: b.getAttribute('aria-checked') === 'true', disabled: b.disabled }));
  return {
    ok: true,
    kind: w.dataset.kind,
    path: w.dataset.path,
    phone: w.classList.contains('is-phone'),
    title: (w.querySelector('#sts-title') || {}).textContent || '',
    sub: (w.querySelector('.sts-sub') || {}).textContent || '',
    privacy: (w.querySelector('.sts-priv') || {}).textContent || '',
    acts: [...w.querySelectorAll('[data-act]')].map((b) => b.dataset.act),
    subs: [...w.querySelectorAll('.sts-act-t small')].map((s) => s.textContent),
    seg,
    url: (w.querySelector('.sts-url') || {}).textContent || '',
    status: (w.querySelector('.sts-status') || {}).textContent || '',
    canvas: (() => { const c = w.querySelector('canvas.sts-canvas'); return c ? { w: c.width, h: c.height } : null; })(),
    emoji: /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(w.textContent),
  };
};

async function saveFromWindow(page, dir, tag, expectVideo) {
  const want = expectVideo ? 2 : 1;
  const got = [];
  const onDl = (d) => got.push(d);
  page.on('download', onDl);
  await page.evaluate(() => document.querySelector('.sts-win [data-act="save"]').click());
  const t0 = Date.now();
  while (got.length < want && Date.now() - t0 < 20000) await sleep(150);
  page.off('download', onDl);
  const files = {};
  for (const d of got) {
    const name = d.suggestedFilename();
    const p = path.join(dir, `${tag}-${name}`);
    await d.saveAs(p);
    files[path.extname(name).slice(1)] = p;
  }
  return files;
}

function checkPng(file, check, label) {
  const png = decodePng(fs.readFileSync(file));
  check(png.width === 1080 && png.height === 1920, `${label}: PNG is 1080 x 1920 (${png.width} x ${png.height})`);
  const qr = jsQR(png.data, png.width, png.height);
  check(qr && qr.data === 'https://descall.com/r/demir', `${label}: QR on the final frame decodes to ${qr ? qr.data : 'nothing'}`);
  return png;
}

async function runDevice(browser, base, dev, tmp) {
  const d = DEV[dev];
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: !!d.isMobile, hasTouch: !!d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: d.light ? 'light' : 'dark', acceptDownloads: true });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([api, me, light, noWebCodecs, noRecorder]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    if (noWebCodecs) { try { delete window.VideoEncoder; } catch { window.VideoEncoder = undefined; } }
    if (noRecorder) { try { delete window.MediaRecorder; } catch { window.MediaRecorder = undefined; } }
    if (!sessionStorage.getItem('st-init')) {
      sessionStorage.setItem('st-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      if (light) localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: false }));
    }
  }, [base, ME, d.light, !!d.noWebCodecs, !!d.noRecorder]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(`${dev}: ${msg}`); else log(`${dev}: ok - ${msg}`); };

  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} app`, () => ({ ok: !!document.querySelector('.app-root, .main-panel') }), null, 30000);
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 20000);
    await sleep(1500);
    await dismissBanner(page);

    // ---- streak: milestone -> toast -> window ----------------------------------------------------
    emitAll('dm:streak', { peerId: MERT.id, view: STREAK });
    emitAll('dm:streak:milestone', { peerId: MERT.id, milestone: 30, count: 30, reward: 50 });
    const toast = await waitFor(page, 'story toast', () => {
      const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Hikâyende paylaş' && b.closest('.t2'));
      const card = btn && btn.closest('.t2');
      return { ok: !!btn, text: card ? card.textContent.replace(/\s+/g, ' ').trim().slice(0, 140) : '' };
    }, null, 15000);
    check(/Mert/.test(toast.text) && /30/.test(toast.text), `toast "${toast.text}"`);
    await sleep(500);
    if (dev === 'desktop') await shot(page, 'toast', { clip: { x: 760, y: 0, width: 520, height: 260 } });
    // The celebration sheet (dms) opens too; its own "Hikâyende paylaş" also opens the window.
    await page.evaluate(() => [...document.querySelectorAll('.t2 button')].find((b) => b.textContent.trim() === 'Hikâyende paylaş').click());
    let st = await waitFor(page, 'share window', windowState, null, 10000);
    check(st.kind === 'streak' && st.title === '30 günlük seriyi paylaş' || (st.phone && st.title === 'Seriyi paylaş'), `title "${st.title}"`);
    check(/Ayşe ve Mert/.test(st.sub), `sub "${st.sub}"`);
    check(/Mert profil fotoğrafını paylaşıma kapatmış/.test(st.privacy), 'privacy notice for the hidden photo');
    check(st.url === 'descall.com/r/demir', `invite link ${st.url}`);
    check(['instagram', 'tiktok', 'save', 'other'].every((a) => st.acts.includes(a)) && !st.acts.includes('chat'), `actions ${st.acts.join(',')}`);
    check(!st.emoji, 'no emoji in the window');
    // Live preview: the canvas is drawn at the preview size (device pixels).
    check(st.canvas && st.canvas.w >= 150 && Math.abs(st.canvas.h / st.canvas.w - 1920 / 1080) < 0.02, `preview canvas ${JSON.stringify(st.canvas)}`);
    await sleep(1600);
    await shot(page, `${dev}-streak-playing`);
    st = await waitFor(page, 'files made', () => { const s = document.querySelector('.sts-win'); return { ok: s && s.dataset.path !== 'pending', path: s && s.dataset.path }; }, null, 60000);
    const expectPath = d.noRecorder ? 'image' : d.noWebCodecs ? 'recorder-mp4' : 'webcodecs';
    check(st.path === expectPath, `encoder path ${st.path} (want ${expectPath})`);
    await sleep(3800);
    st = await page.evaluate(windowState);
    await shot(page, `${dev}-streak`);
    if (d.noRecorder) {
      check(/yalnızca görsel/.test(st.status), `image-only notice "${st.status}"`);
      check(!/video/i.test(st.sub), `no video promise in the sub line "${st.sub}"`);
      check(st.seg.find((s) => s.label === 'Video')?.disabled, 'Video switch disabled without an encoder');
    } else {
      // Video / Görsel switch changes what the actions hand out.
      await page.evaluate(() => [...document.querySelectorAll('.sts-seg [role="radio"]')][1].click());
      await sleep(200);
      const img = await page.evaluate(windowState);
      check(img.seg[1].on && !img.seg[0].on, 'Görsel selected');
      if (!img.phone) check(img.subs[0] === 'Görsel hikâyene eklenir', `image action copy "${img.subs[0]}"`);
      await page.evaluate(() => [...document.querySelectorAll('.sts-seg [role="radio"]')][0].click());
      await sleep(200);
      const vid = await page.evaluate(windowState);
      check(vid.seg[0].on, 'Video selected again');
      if (!vid.phone) check(vid.subs[2] === 'Video (MP4) ve görsel (PNG)', `save copy "${vid.subs[2]}"`);
    }
    // Kaydet: video + PNG (one PNG without an encoder).
    const files = await saveFromWindow(page, tmp, dev, !d.noRecorder);
    if (!d.noRecorder) {
      check(!!files.mp4, `MP4 downloaded (${Object.keys(files).join(', ')})`);
      if (files.mp4) {
        const mp4 = inspectMp4(fs.readFileSync(files.mp4));
        check(mp4.ftyp && /^(isom|mp4|iso|avc)/.test(mp4.ftyp), `ftyp box "${mp4.ftyp}"`);
        check(mp4.width === 1080 && mp4.height === 1920, `video 1080 x 1920 (${mp4.width} x ${mp4.height})`);
        check(Math.abs(mp4.duration - 5) < 0.12, `video ~5 s (${mp4.duration.toFixed(3)} s)`);
        if (expectPath === 'webcodecs') {
          check(mp4.samples === 150, `150 frames (${mp4.samples})`);
          check(mp4.keyframes === 5, `a keyframe every second (${mp4.keyframes})`);
        }
        if (dev === 'desktop' && SHOTS) fs.copyFileSync(files.mp4, path.join(SHOTS, 'built-a-streak.mp4'));
      }
    }
    check(!!files.png, 'PNG downloaded');
    if (files.png) {
      checkPng(files.png, check, 'streak');
      if (dev === 'desktop' && SHOTS) fs.copyFileSync(files.png, path.join(SHOTS, 'built-a-streak-final.png'));
    }
    await sleep(300);
    st = await page.evaluate(windowState);
    check(/kaydedildi/.test(st.status), `saved notice "${st.status}"`);
    if (!st.phone && !d.noRecorder) {
      // Instagram on a computer: the video is saved, honest "from the phone" help.
      const before = await page.evaluate(() => 0);
      void before;
      const dl = page.waitForEvent('download', { timeout: 15000 });
      await page.evaluate(() => document.querySelector('.sts-win [data-act="instagram"]').click());
      await (await dl).path();
      await sleep(300);
      const ig = await page.evaluate(windowState);
      check(/Telefonundan Instagram/.test(ig.status), `Instagram help "${ig.status}"`);
      await shot(page, `${dev}-instagram-help`);
    }
    // Escape closes.
    await page.keyboard.press('Escape');
    await waitFor(page, 'window closed', () => ({ ok: !document.querySelector('[data-testid="story-share"]') }), null, 5000);
    check(true, 'Escape closes the window');
    // Once per pair + milestone on this device.
    await page.evaluate(() => document.querySelectorAll('.t2 button[aria-label]').forEach((b) => { if (/Kapat|Close/.test(b.getAttribute('aria-label'))) b.click(); }));
    await sleep(600);
    emitAll('dm:streak:milestone', { peerId: MERT.id, milestone: 30, count: 30, reward: 50 });
    await sleep(1500);
    const again = await page.evaluate(() => [...document.querySelectorAll('.t2 button')].filter((b) => b.textContent.trim() === 'Hikâyende paylaş').length);
    check(again === 0, `no second toast for the same pair + milestone (${again})`);

    // ---- badge: "Rozet kazandın" -> Paylaş -> the same window --------------------------------------
    if (d.badge) {
      await page.evaluate(() => document.querySelectorAll('.dms-btn').forEach((b) => { if (/Geri|Tamam|Kapat/.test(b.textContent)) b.click(); }));
      await page.evaluate(() => { const s = document.querySelector('.dms-sheet .dms-x, [aria-label="Kapat"]'); if (s) s.click(); });
      await sleep(400);
      emitAll('special-badge:granted', { id: 'ilk100', badgeId: 'ilk100', serial: 42, via: 'auto', grantedAt: new Date().toISOString(), reason: { key: 'badges.auto.ilk100', vars: {} } });
      await waitFor(page, 'badge popup', () => ({ ok: !!document.querySelector('[data-testid="badge-celebration"]') }), null, 15000);
      await sleep(2500);
      const shared = await waitFor(page, 'Paylaş', () => {
        const b = [...document.querySelectorAll('[data-testid="badge-celebration"] button')].find((x) => x.textContent.trim() === 'Paylaş');
        if (b) b.click();
        return { ok: !!b };
      }, null, 8000);
      void shared;
      const bw = await waitFor(page, 'badge window', () => { const s = document.querySelector('.sts-win'); return { ok: !!s && s.dataset.kind === 'badge', title: s && s.querySelector('#sts-title').textContent, acts: s ? [...s.querySelectorAll('[data-act]')].map((x) => x.dataset.act) : [] }; }, null, 10000);
      check(bw.title === 'Rozetini paylaş' || bw.title === 'Rozeti paylaş', `badge window "${bw.title}"`);
      check(bw.acts.includes('chat'), 'badge window keeps "Sohbete gönder"');
      await waitFor(page, 'badge files', () => { const s = document.querySelector('.sts-win'); return { ok: s && s.dataset.path !== 'pending' }; }, null, 60000);
      await sleep(4200);
      await shot(page, `${dev}-badge`);
      const bf = await saveFromWindow(page, tmp, `${dev}-badge`, true);
      check(!!bf.mp4 && !!bf.png, `badge files ${Object.keys(bf).join(', ')}`);
      if (bf.png) {
        checkPng(bf.png, check, 'badge');
        if (dev === 'desktop' && SHOTS) fs.copyFileSync(bf.png, path.join(SHOTS, 'built-a-badge-final.png'));
      }
      if (bf.mp4) {
        const mp4 = inspectMp4(fs.readFileSync(bf.mp4));
        check(mp4.width === 1080 && mp4.height === 1920 && Math.abs(mp4.duration - 5) < 0.12, `badge video ${mp4.width} x ${mp4.height}, ${mp4.duration.toFixed(2)} s`);
      }
      await page.keyboard.press('Escape');
      await waitFor(page, 'back to the popup', () => ({ ok: !document.querySelector('.sts-win') && !!document.querySelector('[data-testid="badge-celebration"]') }), null, 5000);
      check(true, 'closing the window returns to the badge popup');
    }
  } catch (err) {
    await shot(page, `${dev}-fail`).catch(() => {});
    problems.push(`${dev}: ${err && err.message ? err.message : err}`);
  }
  if (errors.length) problems.push(`${dev}: page errors: ${errors.join(' | ')}`);
  await ctx.close();
  return problems;
}

/** Draft A next to the built final frames (docs/design/story-share/built-a-compare.png). */
async function compare(browser) {
  if (!SHOTS) return;
  const pics = [['draft-a-streak.png', 'Taslak'], ['built-a-streak-final.png', 'Uygulama'], ['draft-a-badge.png', 'Taslak'], ['built-a-badge-final.png', 'Uygulama']]
    .map(([f, l]) => [path.join(f.startsWith('draft') ? DRAFTS : SHOTS, f), l]).filter(([f]) => fs.existsSync(f));
  if (pics.length < 2) return;
  const imgs = pics.map(([f, l]) => `<figure><img src="data:image/png;base64,${fs.readFileSync(f).toString('base64')}"><figcaption>${l}</figcaption></figure>`).join('');
  const page = await browser.newPage({ viewport: { width: 4 * 540 + 5 * 24, height: 960 + 80 } });
  await page.setContent(`<body style="margin:0;background:#0b0d18;display:flex;gap:24px;padding:24px;font:600 22px system-ui;color:#c9d0ea">${imgs.replace(/<img /g, '<img style="width:540px;height:960px;display:block;border-radius:18px" ')}</body>`);
  await page.screenshot({ path: path.join(SHOTS, 'built-a-compare.png'), fullPage: true });
  await page.close();
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[e2e-story] FAIL no ${DIST}/index.html (build it first, see the header)`); process.exit(1); }
  const { server, io, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'story-e2e-'));
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--lang=tr-TR', '--font-render-hinting=none', '--autoplay-policy=no-user-gesture-required'] });
  const problems = [];
  try {
    for (const dev of DEVICES) {
      try { problems.push(...await runDevice(browser, base, dev, tmp)); } catch (err) { problems.push(`${dev}: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' ') : err}`); }
    }
    await compare(browser);
  } finally {
    await browser.close().catch(() => {});
    io.close(); server.close();
  }
  if (problems.length) { console.error(`[e2e-story] FAIL ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`); process.exit(1); }
  log('OK');
  process.exit(0);
})().catch((err) => { console.error('[e2e-story] FAIL', err && err.stack ? err.stack : err); process.exit(1); });
