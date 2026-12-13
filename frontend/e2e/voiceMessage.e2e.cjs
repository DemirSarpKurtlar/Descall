'use strict';

/**
 * Voice message draft A "Dokun, kaydet, dinle, gönder" e2e (desktop web + iPhone web).
 *
 * Same harness as messagingPhase4.e2e.cjs: the built dist plus an in-process mock
 * API + Socket.IO server on 127.0.0.1; every other URL is aborted. Chromium's fake
 * microphone (--use-fake-device-for-media-stream) records a tone. Checks:
 *   - tap the mic: one capture even on a double tap, the bar records (timer / 5:00);
 *   - Durdur stops into the preview and sends nothing; play works; Devam et appends;
 *   - Gönder: the bar closes at once, the note uploads in its own bubble with a
 *     ring, then dm:send carries mediaType voice + a canonical "__voice__:N";
 *   - the sent bubble has the speed chip (1x -> 1,5x);
 *   - a failed upload keeps the note (Tekrar dene, "Kayıt bu cihazda saklandı") and
 *     the retry sends it;
 *   - under one second is dropped with a hint; Esc deletes; nothing is ever sent
 *     without Gönder;
 *   - a chat switch keeps the take with its chat (preview when coming back), and a
 *     note still uploading when the chat changes is delivered to the chat it was
 *     recorded in.
 * With DESCALL_E2E_SHOTS set it saves small screenshots (deviceScaleFactor 1).
 *
 * Run from frontend/ against a build that points at the mock:
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 \
 *     npx vite build --outDir dist-e2e
 *   node e2e/voiceMessage.e2e.cjs
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_SHOTS, DESCALL_E2E_DEVICES=desktop,iphone,
 *      DESCALL_E2E_THEME=dark|light.
 * Prints "[e2e-voice] OK" and exits 0, or "[e2e-voice] FAIL <reason>" and exits 1.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { Server } = require(require.resolve('socket.io', { paths: [path.join(__dirname, '../backend/node_modules'), __dirname] }));

const DIST = process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5361);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const THEME = process.env.DESCALL_E2E_THEME || 'dark';
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,iphone').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-voice]', ...a);

const ME = { id: '00000000-0000-4000-8000-0000000000e1', username: 'demir', displayName: 'Demir', display_name: 'Demir', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online' };
const AYSE = { id: '00000000-0000-4000-8000-0000000000e2', username: 'elif', displayName: 'Elif Kaya', display_name: 'Elif Kaya', status: 'online', avatarUrl: null, createdAt: '2025-02-22T10:00:00.000Z' };
const MERT = { id: '00000000-0000-4000-8000-0000000000e3', username: 'mert', displayName: 'Mert', display_name: 'Mert', status: 'online', avatarUrl: null, createdAt: '2025-03-01T10:00:00.000Z' };
const sender = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: null });
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();

let seq = 0;
const dm = (from, to, text, minAgo, extra = {}) => ({ id: `vm-m-${String(++seq).padStart(3, '0')}`, from: sender(from), to: { id: to.id }, text, mediaUrl: null, mediaType: null, timestamp: iso(minAgo), deliveredAt: iso(minAgo), readAt: null, editHistory: [], reactions: [], ...extra });
const LINES = ['Akşam maçtan sonra sese girer misin?', 'Olur, bir dakika anlatayım', 'Tamam, bekliyorum', 'Kısaca sesli anlatıyorum'];
function freshState() {
  seq = 0;
  const ayse = [];
  for (let i = 0; i < 8; i += 1) ayse.push(dm(i % 2 ? ME : AYSE, i % 2 ? AYSE : ME, LINES[i % LINES.length], 60 - i * 5));
  const mert = [];
  for (let i = 0; i < 6; i += 1) mert.push(dm(i % 2 ? ME : MERT, i % 2 ? MERT : ME, ['Selam', 'Naber', 'İyi, sen?', 'Turnuva yarın', 'Tamam', 'Görüşürüz'][i], 300 - i * 9));
  return { ayse, mert, events: [], uploads: [], files: new Map(), uploadMode: 'ok', uploadDelayMs: 0 };
}
let state = freshState();

function api(p, method) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/dm\/[^/]+\/messages$/.test(p)) {
    const peer = p.split('/').slice(-2)[0];
    return { withUserId: peer, messages: peer === MERT.id ? state.mert : state.ayse, hasMore: false };
  }
  if (/\/dm\/previews$/.test(p)) return { dmPreviewsByPeer: { [AYSE.id]: LINES[3], [MERT.id]: 'Görüşürüz' }, dmLastActivityByPeer: { [AYSE.id]: iso(25), [MERT.id]: iso(250) }, previews: {} };
  if (/\/friends(\/list)?$/.test(p)) return { friends: [AYSE, MERT] };
  if (/\/users\/[^/]+$/.test(p) || /profile/.test(p)) return { user: AYSE, ...AYSE };
  if (method === 'GET' && /\/api\/read-receipts$/.test(p)) return { enabled: true };
  const last = p.split('/').filter(Boolean).pop() || 'items';
  const out = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [], prefs: {} };
  out[last] = Array.isArray(out[last]) ? out[last] : [];
  return out;
}

/** The "file" part of a multipart body (enough for one file field). */
function filePart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType || '');
  if (!m) return null;
  const boundary = Buffer.from(`--${m[1] || m[2]}`);
  let at = 0;
  while ((at = buf.indexOf(boundary, at)) !== -1) {
    const headEnd = buf.indexOf('\r\n\r\n', at);
    if (headEnd === -1) break;
    const head = buf.slice(at, headEnd).toString('utf8');
    const next = buf.indexOf(boundary, headEnd);
    if (/name="file"/.test(head)) {
      const type = (/content-type:\s*([^\r\n]+)/i.exec(head) || [])[1] || 'application/octet-stream';
      const name = (/filename="([^"]+)"/.exec(head) || [])[1] || 'file';
      return { body: buf.slice(headEnd + 4, next - 2), type, name };
    }
    at = next;
  }
  return null;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm' };
const API_RE = /^\/(api|auth|friends|groups|servers|calls|media|dm|reports|reactions|admin|health|maintenance|users|notifications|activity|analytics|store|shop|push|me|settings|blocks|presence)(\/|$)/;
function serve(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', '*');
  res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  // Uploaded voice notes (what the bubbles play).
  if (url.pathname.startsWith('/voice-files/')) {
    const f = state.files.get(url.pathname.slice('/voice-files/'.length));
    if (!f) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': f.type, 'content-length': f.body.length, 'accept-ranges': 'none' });
    return res.end(f.body);
  }
  if (req.method === 'POST' && url.pathname === '/api/media/upload') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const part = filePart(Buffer.concat(chunks), req.headers['content-type']);
      const finish = () => {
        if (state.uploadMode === 'fail' || !part) {
          res.writeHead(500, { 'content-type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Upload failed.' }));
        }
        const base = part.type.split(';')[0];
        const ext = /wav/.test(base) ? 'wav' : /mp4|m4a/.test(base) ? 'm4a' : /ogg/.test(base) ? 'ogg' : 'webm';
        const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        state.files.set(name, { body: part.body, type: base });
        state.uploads.push({ name, type: part.type, size: part.body.length, at: Date.now(), file: part.name });
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ url: `http://127.0.0.1:${PORT}/voice-files/${name}`, mediaType: 'audio', mimeType: base, size: part.body.length, originalName: part.name }));
      };
      setTimeout(finish, state.uploadDelayMs);
    });
    return undefined;
  }
  const file = path.join(DIST, decodeURIComponent(url.pathname));
  const accept = String(req.headers.accept || '');
  if (url.pathname !== '/' && file.startsWith(DIST) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    return fs.createReadStream(file).pipe(res);
  }
  if (API_RE.test(url.pathname) && !accept.startsWith('text/html')) {
    req.on('data', () => {});
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(api(url.pathname, req.method)));
    });
    return undefined;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  return fs.createReadStream(path.join(DIST, 'index.html')).pipe(res);
}

function startServer() {
  const server = http.createServer(serve);
  const io = new Server(server, { cors: { origin: '*' }, maxHttpBufferSize: 1e7 });
  io.on('connection', (socket) => {
    socket.emit('connected', { user: ME, message: 'ok' });
    socket.emit('friend:list', [
      { ...AYSE, lastMessage: LINES[3], lastActivity: iso(25) },
      { ...MERT, lastMessage: 'Görüşürüz', lastActivity: iso(250) },
    ]);
    socket.emit('friend:requests', []);
    socket.emit('users:update', [sender(ME), sender(AYSE), sender(MERT)].map((u) => ({ ...u, status: 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
    socket.on('dm:send', (p = {}) => {
      state.events.push({ kind: 'dm:send', ...p });
      const peer = p.toUserId === MERT.id ? MERT : AYSE;
      const m = { ...dm(ME, peer, p.text || '', 0), tempId: p.tempId, convWith: peer.id, mediaUrl: p.mediaUrl || null, mediaType: p.mediaType || null, duration: p.duration ?? null, replyTo: p.replyTo || null };
      (peer === MERT ? state.mert : state.ayse).push(m);
      socket.emit('dm:message', m);
    });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io, port: server.address().port })));
}

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  desktop: { viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, clip: { x: 300, y: 430, width: 980, height: 330 } },
  iphone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, clip: { x: 0, y: 444, width: 390, height: 400 } },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(page, label, fn, arg, timeoutMs = 15000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeoutMs) {
    try { last = await page.evaluate(fn, arg); } catch (err) { last = `ERR ${err.message}`; }
    if (last && last.ok) return last;
    await sleep(100);
  }
  throw new Error(`${label}: not reached (last ${JSON.stringify(last)})`);
}
async function shot(page, dev, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const file = path.join(SHOTS, `built-${dev === 'desktop' ? '' : `${dev}-`}${name}${THEME === 'light' ? '-light' : ''}.png`);
  await page.screenshot({ path: file, clip: DEV[dev].clip });
}
async function dismissBanner(page) {
  await page.evaluate(() => { const b = document.querySelector('.app-notif-banner'); const btns = b ? b.querySelectorAll('button') : []; if (btns.length) btns[btns.length - 1].click(); });
  await sleep(250);
}
async function openChat(page, name) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await page.evaluate(() => {
      const inList = [...document.querySelectorAll('.dm-name')].some((e) => e.getBoundingClientRect().width > 0);
      if (inList) return;
      const back = document.querySelector('[data-mobile-back="1"]');
      if (back) back.click();
    });
    await sleep(400);
    const clicked = await page.evaluate((name) => {
      const el = [...document.querySelectorAll('.dm-name')].find((e) => e.textContent.trim() === name && e.getBoundingClientRect().width > 0);
      if (!el) return false;
      (el.closest('button, [role="button"], .dm-item') || el).click();
      return true;
    }, name);
    if (clicked) {
      const ok = await waitFor(page, `open ${name}`, (n) => {
        const title = document.querySelector('.panel-header');
        return { ok: !!title && title.textContent.includes(n) && document.querySelectorAll('.message-bubble[data-message-id]').length >= 3 && !!document.querySelector('[data-testid="composer-mic"], [data-testid="vrec-bar"]') };
      }, name, 6000).then(() => true, () => false);
      if (ok) { await sleep(400); return; }
    }
    await sleep(500);
  }
  throw new Error(`could not open ${name}`);
}
const phase = (page) => page.evaluate(() => (document.querySelector('[data-testid="vrec-bar"]') || {}).dataset?.phase || 'idle');
const waitPhase = (page, want, ms = 8000) => waitFor(page, `phase ${want}`, (w) => {
  const bar = document.querySelector('[data-testid="vrec-bar"]');
  const p = bar ? bar.dataset.phase : 'idle';
  return { ok: p === w, p };
}, want, ms);
const sends = () => state.events.filter((e) => e.kind === 'dm:send');
const errorChip = (page) => page.evaluate(() => {
  const el = [...document.querySelectorAll('.composer-upload-error, .composer-error, [role="alert"]')].find((e) => e.getBoundingClientRect().width > 0 && e.textContent.trim());
  return el ? el.textContent.trim() : '';
});

async function record(page, ms) {
  await page.click('[data-testid="composer-mic"]');
  await waitPhase(page, 'recording');
  await sleep(ms);
}

async function runDevice(browser, base, dev) {
  state = freshState();
  const d = DEV[dev];
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: THEME, reducedMotion: 'reduce', permissions: ['microphone'] });
  const outside = [];
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    outside.push(u);
    return r.abort();
  });
  await ctx.addInitScript(([api, me, theme]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 }); } catch { /* ignore */ }
    if (!sessionStorage.getItem('vm-init')) {
      sessionStorage.setItem('vm-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: theme !== 'light', language: 'tr' }));
    }
    // Count captures (a double tap must start one).
    window.__gum = 0;
    const md = navigator.mediaDevices;
    if (md && md.getUserMedia) {
      const orig = md.getUserMedia.bind(md);
      md.getUserMedia = (c) => { window.__gum += 1; (window.__gumStacks = window.__gumStacks || []).push(String(new Error().stack).split('\n').slice(1, 4).join(' / ')); return orig(c); };
    }
  }, [base, ME, THEME]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(`${dev}: ${msg}`); else log(`${dev}: ok - ${msg}`); if (process.env.VM_TRACE) log(`  t=${Date.now()} uploads=${state.uploads.map((u) => u.at + ":" + u.file).join(",")}`); };

  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, 'chat list', () => ({ ok: [...document.querySelectorAll('.dm-name')].some((e) => e.textContent.trim() === 'Elif Kaya' && e.getBoundingClientRect().width > 0) }), null, 30000);
    await dismissBanner(page);
    await openChat(page, 'Elif Kaya');

    // 1. Double tap: one capture, one recording.
    await page.evaluate(() => { const b = document.querySelector('[data-testid="composer-mic"]'); b.click(); b.click(); });
    await waitPhase(page, 'recording');
    const gum1 = await page.evaluate(() => window.__gum);
    check(gum1 === 1, `a double tap on the mic starts one capture (${gum1} ${gum1 === 1 ? '' : JSON.stringify(await page.evaluate(() => window.__gumStacks))})`);
    await sleep(2300);
    const t = await page.evaluate(() => (document.querySelector('[data-testid="vrec-time"]') || {}).textContent || '');
    check(/^0:0[2-3]/.test(t) && (dev !== 'desktop' || /5:00/.test(t)), `the timer runs (${t})`);
    await shot(page, dev, 'recording');
    // The bar holds focus for its keys but draws no ring around the whole box.
    const ring = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="vrec-bar"]')).outlineStyle);
    check(ring === 'none', `no focus ring around the bar (${ring})`);

    // 2. Durdur: preview, nothing sent.
    await page.click('[data-testid="vrec-stop"]');
    await waitPhase(page, 'preview');
    check(sends().length === 0, 'Durdur never sends');
    const p1 = await page.evaluate(() => (document.querySelector('[data-testid="vrec-preview-time"]') || {}).textContent || '');
    check(/0:0[2-3]/.test(p1), `the preview shows the length (${p1})`);
    await page.click('[data-testid="vrec-play"]');
    const playing = await waitFor(page, 'preview plays', () => {
      const a = document.querySelector('[data-testid="vrec-bar"] audio');
      return { ok: !!a && !a.paused && a.currentTime > 0.1, t: a && a.currentTime };
    }, null, 5000).then(() => true, () => false);
    check(playing, 'the preview plays');
    await sleep(500);
    await shot(page, dev, 'preview');
    await page.click('[data-testid="vrec-play"]');

    // 3. Devam et appends a take.
    const cont = await page.$('[data-testid="vrec-continue"]');
    check(!!cont, 'Devam et is offered');
    if (cont) {
      await cont.click();
      await waitPhase(page, 'recording');
      await sleep(1500);
      await page.click('[data-testid="vrec-stop"]');
      await waitPhase(page, 'preview');
      const p2 = await page.evaluate(() => (document.querySelector('[data-testid="vrec-preview-time"]') || {}).textContent || '');
      check(/0:0[3-5]/.test(p2.split('/').pop() || p2), `Devam et adds to the take (${p2})`);
    }
    check(sends().length === 0, 'still nothing sent before Gönder');

    // 4. Gönder: uploads in its own bubble, then dm:send with a canonical duration.
    state.uploadDelayMs = 2500;
    await page.click('[data-testid="vrec-send"]');
    await waitPhase(page, 'idle', 3000);
    const up = await waitFor(page, 'uploading bubble', () => {
      const r = document.querySelector('[data-testid="vob-row"]');
      return { ok: !!r && r.getBoundingClientRect().height > 0, s: r && r.dataset.status };
    }, null, 3000).then((v) => v, () => null);
    check(!!up, 'the note shows in the chat while it uploads, the composer is free');
    await sleep(300);
    await shot(page, dev, 'uploading');
    await waitFor(page, 'sent', () => ({ ok: !document.querySelector('[data-testid="vob-row"]') }), null, 8000);
    const s1 = sends().slice(-1)[0] || {};
    check(s1.mediaType === 'voice' && /^__voice__:\d+$/.test(s1.text || '') && s1.toUserId === AYSE.id, `dm:send carries the voice note (${s1.text}, ${s1.mediaType})`);
    check(Number(s1.duration) >= 3 && Number(s1.duration) <= 6, `the duration is the real length (${s1.duration} s)`);
    check(state.uploads.length === 1, `one upload per note (${state.uploads.length}${state.uploads.length === 1 ? '' : ' ' + JSON.stringify(state.uploads) + ' sends ' + sends().length})`);
    const chip = await waitFor(page, 'speed chip', () => {
      const all = document.querySelectorAll('[data-testid="voice-speed"]');
      const c = all[all.length - 1];
      return { ok: !!c, t: c && c.textContent };
    }, null, 5000).then((v) => v, () => null);
    check(chip && chip.t === '1x', `the sent bubble has the speed chip (${chip && chip.t})`);
    if (chip) {
      await page.evaluate(() => { const all = document.querySelectorAll('[data-testid="voice-speed"]'); all[all.length - 1].click(); });
      const next = await page.evaluate(() => { const all = document.querySelectorAll('[data-testid="voice-speed"]'); return all[all.length - 1].textContent; });
      check(next === '1,5x', `the chip cycles to 1,5x (${next})`);
      // Play once so the real peaks are measured.
      await page.evaluate(() => { const all = document.querySelectorAll('.voice-message-bubble .voice-play-btn'); all[all.length - 1].click(); });
      const peaks = await waitFor(page, 'real peaks', () => {
        const all = document.querySelectorAll('.voice-message-bubble');
        const b = all[all.length - 1];
        return { ok: !!b && b.classList.contains('has-peaks') };
      }, null, 6000).then(() => true, () => false);
      check(peaks, 'the sent bubble shows the real waveform');
      await sleep(800);
      await shot(page, dev, 'sent');
      await page.evaluate(() => { const all = document.querySelectorAll('.voice-message-bubble .voice-play-btn'); all[all.length - 1].click(); });
    }

    // 5. Failed upload keeps the note; Tekrar dene sends it.
    state.uploadDelayMs = 0;
    state.uploadMode = 'fail';
    await record(page, 1500);
    await page.click('[data-testid="vrec-stop"]');
    await waitPhase(page, 'preview');
    const before = sends().length;
    await page.click('[data-testid="vrec-send"]');
    const failed = await waitFor(page, 'failed note', () => {
      const r = document.querySelector('[data-testid="vob-row"][data-status="failed"]');
      return { ok: !!r && !!r.querySelector('[data-testid="vob-retry"]'), text: r && r.textContent };
    }, null, 8000).then((v) => v, () => null);
    check(!!failed && /saklandı/.test(failed.text || ''), `a failed note stays with Tekrar dene and "saklandı" (${failed && failed.text})`);
    await sleep(200);
    await shot(page, dev, 'failed');
    state.uploadMode = 'ok';
    await page.click('[data-testid="vob-retry"]');
    await waitFor(page, 'retry sent', () => ({ ok: !document.querySelector('[data-testid="vob-row"]') }), null, 8000);
    // The row leaves when the client emits dm:send; the mock server sees it a few ms later.
    for (let i = 0; i < 40 && sends().length < before + 1; i += 1) await sleep(50);
    await sleep(500);
    check(sends().length === before + 1, `Tekrar dene sends it once (${sends().length - before})`);

    // 6. Too short.
    await page.click('[data-testid="composer-mic"]');
    await waitPhase(page, 'recording');
    await sleep(250);
    await page.click('[data-testid="vrec-stop"]');
    await waitPhase(page, 'idle');
    const hint = await waitFor(page, 'too short hint', () => {
      const t = document.querySelector('.message-composer')?.parentElement?.textContent || '';
      return { ok: /Çok kısa/.test(t) };
    }, null, 3000).then(() => true, () => false);
    check(hint, 'under one second is dropped with "Çok kısa"');

    // 7. Esc deletes while recording (desktop keyboard).
    if (dev === 'desktop') {
      const n = sends().length;
      await record(page, 1200);
      await page.keyboard.press('Escape');
      await waitPhase(page, 'idle');
      await sleep(600);
      check(sends().length === n, 'Esc deletes the recording, nothing is sent');
    }

    // 8. Chat switch while recording: the take waits in its chat as a preview.
    await record(page, 1500);
    await openChat(page, 'Mert');
    check(await phase(page) === 'idle', 'the next chat opens with a free composer');
    const gumNow = await page.evaluate(() => window.__gum);
    await openChat(page, 'Elif Kaya');
    const back = await waitPhase(page, 'preview', 5000).then(() => true, () => false);
    check(back, 'coming back shows that chat\'s take as a preview');
    check(await page.evaluate(() => window.__gum) === gumNow, 'switching chats captures nothing');

    // 9. Chat switch while uploading: delivered to the chat it was recorded in.
    state.uploadDelayMs = 2500;
    if (back) {
      const n0 = sends().length;
      const u0 = state.uploads.length;
      await page.click('[data-testid="vrec-send"]');
      await waitPhase(page, 'idle', 3000);
      await openChat(page, 'Mert');
      // Still uploading: the bubble belongs to Elif's chat, never this one.
      check(state.uploads.length === u0, 'the upload is still running after the switch');
      const leak = await page.evaluate(() => document.querySelectorAll('[data-testid="vob-row"]').length);
      check(leak === 0, 'the other chat never shows it');
      const t0 = Date.now();
      while (Date.now() - t0 < 10000 && sends().length === n0) await sleep(150);
      const last = sends().length > n0 ? sends().slice(-1)[0] : {};
      check(last.mediaType === 'voice' && last.toUserId === AYSE.id, `a note uploading during a chat switch goes to its own chat (${last.toUserId === AYSE.id ? 'Elif' : last.toUserId || 'not sent'})`);
      check(sends().length === n0 + 1 && state.uploads.length === u0 + 1, 'sent once');
      const shown = await page.evaluate(() => document.querySelectorAll('.voice-message-bubble').length);
      check(shown === 0, "Mert's chat gets no bubble for it");
    }
  } catch (err) {
    await shot(page, dev, 'fail').catch(() => {});
    problems.push(`${dev}: ${err && err.message ? err.message : err}`);
  }
  if (errors.length) problems.push(`${dev}: page errors: ${errors.join(' | ')}`);
  await ctx.close();
  return problems;
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[e2e-voice] FAIL no ${DIST}/index.html (build it first, see the header)`); process.exit(1); }
  const { server, io, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const browser = await pw.chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--lang=tr-TR', '--font-render-hinting=none', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  const problems = [];
  try {
    for (const dev of DEVICES) {
      try { problems.push(...await runDevice(browser, base, dev)); } catch (err) { problems.push(`${dev}: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' ') : err}`); }
    }
  } finally {
    await browser.close().catch(() => {});
    io.close(); server.close();
  }
  if (problems.length) { console.error(`[e2e-voice] FAIL ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`); process.exit(1); }
  log('OK');
  process.exit(0);
})().catch((err) => { console.error('[e2e-voice] FAIL', err && err.stack ? err.stack : err); process.exit(1); });
