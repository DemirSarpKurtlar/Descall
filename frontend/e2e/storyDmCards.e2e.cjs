'use strict';

/**
 * Story DM cards e2e, owner pick draft A "Mini hikâye" (/mnt/project-files/descall-report/
 * toplu-surum/04-hikaye-sistemi/taslaklar/mesajlar/dm-a-*.png; components/stories/
 * StoryReplyCard.jsx, lib/stories/dmCard.js, backend lib/stories/dmCards.js).
 *
 * Same harness as storiesRings.e2e.cjs: the built dist + an in-process mock API / Socket.IO on
 * 127.0.0.1, every other URL aborted. Two DMs:
 *   Ayşe (screen 1): a reaction to her photo story (mini copy = the live thumbnail + caption,
 *     heart disc), a reply to her text story (her text on its colour, quote, then the message),
 *     her fire reaction folded ×3 on my badge story, an old-format reaction (no snapshot: a
 *     stand-in from the label); a live `dm:message:update` turns ×3 into ×4.
 *   Can (screen 2): a reply to an expired video story (blur + "Süresi doldu" + what it was),
 *     a mention card (Hikâyeyi gör / Teşekkür et -> POST /react heart, fallback text hidden),
 *     a question answer (question card + the answer as the message), a voice join (live
 *     "4 kişi katılıyor" from GET /stickers, fallback text hidden), and my own mention card on a
 *     badge story with a mention sticker ("Hikâyende Can'dan bahsettin", owner report Dec 2026).
 * Every mini copy is measured against its tile (miniGeometry: line boxes, ribbon, sticker, glass
 * blur and the time chip scale with the tile). Checks the story time chip, a tile click = descall:story-view, no page errors.
 * Devices: desktop (1440 x 900 dark), desktop-light, iphone (393 x 852), iphone-light.
 *
 * Run from frontend/:
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/storyDmCards.e2e.cjs
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_DEVICES,
 *      DESCALL_E2E_PORT, DESCALL_E2E_DPR (desktop device scale, default 1). Prints "[e2e-sdm] OK" and exits 0, or "[e2e-sdm] FAIL <reason>".
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const nodePaths = [path.join(__dirname, '../backend/node_modules'), __dirname];
const { Server } = require(require.resolve('socket.io', { paths: nodePaths }));
const sharp = require(require.resolve('sharp', { paths: nodePaths }));

const DIST = process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5361);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,desktop-light,iphone,iphone-light').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const DESKTOP_DPR = Number(process.env.DESCALL_E2E_DPR || 1); // sharper desktop close-ups for the docs
const log = (...a) => console.log('[e2e-sdm]', ...a);

const face = (a, b) => `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="25" r="11" fill="rgba(255,255,255,.82)"/><path d="M12 64c2-13 10-20 20-20s18 7 20 20z" fill="rgba(255,255,255,.82)"/></svg>`
)}`;
const SUNSET = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 640" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2a63"/><stop offset=".45" stop-color="#9a4f8f"/><stop offset=".7" stop-color="#ff9a62"/><stop offset="1" stop-color="#ffcf7a"/></linearGradient><radialGradient id="sun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffe7a3"/><stop offset=".6" stop-color="#ffb35c"/><stop offset="1" stop-color="#ffb35c" stop-opacity="0"/></radialGradient></defs><rect width="360" height="640" fill="url(#s)"/><circle cx="180" cy="420" r="110" fill="url(#sun)"/><path d="M0 500 L100 460 L140 427 L173 457 L233 443 L267 413 L300 453 L360 447 L360 640 L0 640 Z" fill="#1f1d3a"/></svg>';
const LAKE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 640" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="k" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fd3d8"/><stop offset="1" stop-color="#d7eef0"/></linearGradient></defs><rect width="360" height="640" fill="url(#k)"/><path d="M0 400 L107 187 L187 327 L253 233 L360 383 L360 433 L0 433Z" fill="#7aa6a6"/><path d="M0 433 L93 333 L173 393 L267 320 L360 413 L360 440 L0 440Z" fill="#4f7d6c"/><rect y="433" width="360" height="207" fill="#5e9eaa"/></svg>';
const KONSER = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 640"><defs><linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1030"/><stop offset="1" stop-color="#2a1430"/></linearGradient></defs><rect width="360" height="640" fill="url(#c)"/><circle cx="90" cy="200" r="40" fill="#ff4fa3" opacity=".6"/><circle cx="260" cy="160" r="50" fill="#587af5" opacity=".6"/><circle cx="200" cy="300" r="30" fill="#ffd27a" opacity=".55"/></svg>';
const svgUrl = (s) => `data:image/svg+xml;utf8,${encodeURIComponent(s)}`;
async function blurOf(svg) {
  const out = await sharp(Buffer.from(svg)).resize(12, 21, { fit: 'cover' }).webp({ quality: 50 }).toBuffer();
  return `data:image/webp;base64,${out.toString('base64')}`;
}

const ME = { id: '00000000-0000-4000-8000-0000000000f1', username: 'deniz', displayName: 'Deniz', display_name: 'Deniz', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online', avatarUrl: face('#ffb07a', '#c25a3a') };
const mk = (n, username, displayName, a, b) => ({ id: `00000000-0000-4000-8000-000000000f0${n}`, username, displayName, display_name: displayName, status: 'online', avatarUrl: face(a, b), createdAt: '2025-02-22T10:00:00.000Z' });
const AYSE = mk(1, 'ayse', 'Ayşe', '#f06292', '#8e244d');
const CAN = mk(2, 'can', 'Can', '#4dd0a1', '#1b6b52');
const MERT = mk(3, 'mert', 'Mert', '#5c8cff', '#27318f');
const FRIENDS = [AYSE, CAN, MERT];
const pub = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, avatarUrl: u.avatarUrl });
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
const exp = (minAgo) => new Date(Date.now() + (1440 - minAgo) * 60000).toISOString();

const S = {}; // story marks (filled in main: the blur needs sharp)
const thumbCalls = [];
const reactCalls = [];
const stickerCalls = [];
function dmMessages(peer) {
  const base = (i, from, to, text, minAgo, replyTo = null) => ({ id: `sdm-${peer === AYSE.id ? 'a' : 'c'}-${i}`, from: pub(from), to: { id: to.id }, text, mediaUrl: null, mediaType: null, timestamp: iso(minAgo), deliveredAt: iso(minAgo), readAt: null, editHistory: [], reactions: [], ...(replyTo ? { replyTo } : {}) });
  if (peer === AYSE.id) {
    return [
      base(0, AYSE, ME, '', 300, { story: { id: 'st-old', ownerId: ME.id, kind: 'now', label: 'Gece Mavisi', reaction: 'heart' } }),
      base(1, AYSE, ME, "Moda'daki fotoğrafı hikâyeme koydum, bakarsın.", 13),
      base(2, ME, AYSE, '', 12, { story: { ...S.photo, reaction: 'heart' } }),
      base(3, ME, AYSE, "Gelirim! Can'ı da çağırayım mı?", 11, { story: S.text }),
      base(4, AYSE, ME, '', 8, { story: { ...S.badge, reaction: 'fire', count: 3, reactions: ['fire', 'heart'], lastAt: iso(8) } }),
    ];
  }
  if (peer === CAN.id) {
    return [
      base(1, ME, CAN, 'Ses çok iyi çıkmış, hangi konserdi?', 26 * 60, { story: S.gone }),
      base(2, CAN, ME, 'Seni hikâyemde andım', 30, { story: S.mention }),
      base(3, CAN, ME, 'Minecraft, yeni sunucuda!', 20, { story: S.answer }),
      base(4, CAN, ME, 'Sesli sohbet davetine katılıyorum: Oyun gecesi', 18, { story: S.voice }),
      base(5, ME, CAN, 'Seni hikâyemde andım', 5, { story: S.mentionOut }),
    ];
  }
  return [];
}
function feed() {
  return { ready: true, me: { stories: [] }, people: [] };
}
function api(p, method, body) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/api\/stories\/feed$/.test(p)) return feed();
  if (/\/api\/stories\/settings$/.test(p)) return { ready: true, hideFrom: [], replies: 'friends', notifyReplies: true, notifyNew: false, muted: [] };
  let m;
  if ((m = p.match(/\/api\/stories\/([^/]+)\/thumb$/))) {
    thumbCalls.push(m[1]);
    if (m[1] === 'st-a-photo') return { url: svgUrl(SUNSET), kind: 'photo', expiresAt: S.photo.expiresAt };
    if (m[1] === 'st-c-lake') return { url: svgUrl(LAKE), kind: 'photo', expiresAt: S.mention.expiresAt };
    if (m[1] === 'st-me-voice') return { url: svgUrl(KONSER), kind: 'video', expiresAt: S.voice.expiresAt };
    if (m[1] === 'st-c-gone') return { __status: 404, ok: false, error: 'not_found', code: 'not_found' };
    return { url: null, kind: 'text', expiresAt: exp(60) };
  }
  if ((m = p.match(/\/api\/stories\/([^/]+)\/react$/)) && method === 'POST') { reactCalls.push({ id: m[1], body }); return { ok: true, reaction: body?.reaction, dm: true }; }
  if ((m = p.match(/\/api\/stories\/([^/]+)\/stickers$/))) {
    stickerCalls.push(m[1]);
    return { ready: true, owner: true, results: { v1: { kind: 'voice', total: 4, people: [AYSE, CAN, MERT].map((u) => ({ user: pub(u), at: iso(20) })) } } };
  }
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/dm\/[^/]+\/messages$/.test(p)) {
    const peer = p.split('/').slice(-2, -1)[0];
    return { withUserId: peer, messages: dmMessages(peer), hasMore: false };
  }
  if (/\/dm\/previews$/.test(p)) return { dmPreviewsByPeer: { [AYSE.id]: 'Hikâyene tepki verdi', [CAN.id]: 'Sesli sohbet davetine katılıyorum: Oyun gecesi' }, dmLastActivityByPeer: { [AYSE.id]: iso(8), [CAN.id]: iso(18) }, previews: {} };
  if (/\/friends(\/list)?$/.test(p)) return { friends: FRIENDS };
  const last = p.split('/').filter(Boolean).pop() || 'items';
  const out = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [], prefs: {} };
  out[last] = Array.isArray(out[last]) ? out[last] : [];
  return out;
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.webm': 'video/webm', '.mp4': 'video/mp4' };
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
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      let body = null;
      try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
      const out = api(url.pathname, req.method, body);
      const status = out && out.__status ? out.__status : 200;
      if (out && out.__status) delete out.__status;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out));
    });
    return undefined;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  return fs.createReadStream(path.join(DIST, 'index.html')).pipe(res);
}
let ioRef = null;
function startServer() {
  const server = http.createServer(serve);
  const io = new Server(server, { cors: { origin: '*' } });
  ioRef = io;
  io.on('connection', (socket) => {
    socket.emit('connected', { user: ME, message: 'ok' });
    socket.emit('friend:list', [{ ...AYSE, lastMessage: 'Hikâyene tepki verdi', lastActivity: iso(8) }, { ...CAN, lastMessage: 'Sesli sohbet davetine katılıyorum', lastActivity: iso(18) }, { ...MERT, lastMessage: 'Tamamdır', lastActivity: iso(90) }]);
    socket.emit('friend:requests', []);
    socket.emit('users:update', [ME, ...FRIENDS].map((u) => ({ ...pub(u), status: 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io, port: server.address().port })));
}

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: DESKTOP_DPR, isMobile: false, hasTouch: false, light: false },
  'desktop-light': { viewport: { width: 1440, height: 900 }, deviceScaleFactor: DESKTOP_DPR, isMobile: false, hasTouch: false, light: true },
  iphone: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: false },
  'iphone-light': { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: true },
};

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
async function shot(page, name, clip) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `built-${name}.png`), ...(clip ? { clip } : {}) });
}
async function dismissBanner(page) {
  await page.evaluate(() => { const b = document.querySelector('.app-notif-banner'); const btns = b ? b.querySelectorAll('button') : []; if (btns.length) btns[btns.length - 1].click(); });
  await sleep(300);
}
async function openDm(page, name, min) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const clicked = await page.evaluate((name) => {
      const rows = [...document.querySelectorAll('.dm-item, [data-conv-key], .conv-row, .conv-group-wrap')].filter((r) => r.getBoundingClientRect().width > 0 && (r.textContent || '').includes(name));
      if (!rows.length) {
        const back = document.querySelector('[data-mobile-back="1"]');
        if (back) back.click();
        return false;
      }
      const target = rows[0].querySelector('.dm-name, .dnav-row-name, b') || rows[0];
      target.click();
      return true;
    }, name);
    if (clicked) {
      const ok = await waitFor(page, `open ${name}`, (n) => ({ ok: document.querySelectorAll('[data-testid="sto-reply-card"]').length >= n && [...document.querySelectorAll('.header-title-text, .chat-header, .g-chat-title, header')].some((h) => true) }), min, 6000).then(() => true, () => false);
      if (ok) { await sleep(900); return; }
    }
    await sleep(600);
  }
  throw new Error(`could not open ${name}`);
}
const cardsState = () => {
  const cards = [...document.querySelectorAll('[data-testid="sto-reply-card"]')].filter((c) => c.getBoundingClientRect().width > 0);
  return {
    ok: true,
    cards: cards.map((c) => {
      const bubble = c.closest('.message-bubble');
      const img = c.querySelector('.sdm-mst img');
      return {
        id: bubble ? bubble.getAttribute('data-message-id') : '',
        role: c.getAttribute('data-role'),
        lab: (c.querySelector('.sdm-lab') || {}).textContent || '',
        mini: !!c.querySelector('.sdm-mst .stv-c'),
        imgOk: img ? img.complete && img.naturalWidth > 0 : null,
        tq: ((c.querySelector('.sdm-mst .stv-tq, .sdm-mst .stv-song, .sdm-mst .stv-bn, .sdm-mst .stv-cap') || {}).textContent || '').trim(),
        when: ((c.querySelector('.sdm-when') || {}).textContent || '').trim(),
        rx: c.getAttribute('data-reaction') || '',
        count: ((c.querySelector('[data-testid="sdm-count"]') || {}).textContent || '').trim(),
        gone: c.classList.contains('is-gone'),
        side: ((c.querySelector('.sdm-quote, .sdm-qcard, .sdm-vcard, .sdm-acts') || {}).textContent || '').replace(/\s+/g, ' ').trim(),
        frameless: bubble ? bubble.classList.contains('is-frameless') : false,
        text: bubble ? ((bubble.querySelector('.message-text, .msg-text') || {}).textContent || '').trim() : '',
        w: Math.round(c.querySelector('.sdm-mst').getBoundingClientRect().width),
        h: Math.round(c.querySelector('.sdm-mst').getBoundingClientRect().height),
      };
    }),
  };
};
/** Scroll a message into view under the floating header (and above the phone composer). */
async function scrollTo(page, id, block) {
  await page.evaluate(([id, block]) => {
    const b = document.querySelector(`.message-bubble[data-message-id="${id}"]`);
    if (!b) return;
    const row = b.closest('.message-group, .msg-group, [data-group-id]') || b;
    row.scrollIntoView({ block: block === 'bottom' ? 'end' : block });
    if (block === 'bottom') {
      let el = row.parentElement;
      while (el && el.scrollHeight <= el.clientHeight + 2) el = el.parentElement;
      if (el) el.scrollTop = el.scrollHeight;
      return;
    }
    if (block === 'start') {
      let el = row.parentElement;
      while (el && el.scrollHeight <= el.clientHeight + 2) el = el.parentElement;
      if (el) el.scrollTop -= 96;
    }
  }, [id, block]);
  await sleep(600);
}
/** Close-up of one card (the label + the mini tile), for the before / after strips. */
async function cardShot(page, id, name) {
  if (!SHOTS) return;
  const clip = await page.evaluate((id) => {
    const c = document.querySelector(`.message-bubble[data-message-id="${id}"] [data-testid="sto-reply-card"]`);
    if (!c) return null;
    const r = c.getBoundingClientRect();
    const x = Math.max(0, r.left - 16);
    const y = Math.max(0, r.top - 12);
    return { x, y, width: Math.min(window.innerWidth - x, r.width + 32), height: Math.min(window.innerHeight - y, r.height + 24) };
  }, id);
  if (clip) await shot(page, name, clip);
}
/**
 * The mini copy is the viewer's story drawn small: every line box, sticker, ribbon and blur scales
 * with the tile (owner report Dec 2026: the chat row's 21 px line-height made a badge story's
 * ribbon a tall pink block and its mention sticker a 27 px slab in a 72 px tile, the glass blur
 * stayed 18 px, the time chip 11 px). Ratios are of the tile width (the viewer story is ~400 px).
 */
const miniGeometry = (id) => {
  const m = document.querySelector(`.message-bubble[data-message-id="${id}"] .sdm-mst`);
  if (!m) return { ok: false, why: 'no tile' };
  const W = m.getBoundingClientRect().width;
  const bad = [];
  for (const el of m.querySelectorAll('.stv-c *, .ste-layers *')) {
    if (el instanceof SVGElement) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const cs = getComputedStyle(el);
    const fs = parseFloat(cs.fontSize);
    const lh = cs.lineHeight === 'normal' ? fs * 1.25 : parseFloat(cs.lineHeight);
    if (lh > fs * 1.6 + 0.5) bad.push(`${el.className}: line ${lh.toFixed(1)}px on a ${fs.toFixed(1)}px font`);
  }
  const box = (sel) => { const e = m.querySelector(sel); return e ? e.getBoundingClientRect() : null; };
  const rib = box('.stv-rib');
  if (rib && rib.height > W * 0.12) bad.push(`ribbon ${rib.width.toFixed(1)} x ${rib.height.toFixed(1)} on a ${W}px tile`);
  if (rib && rib.width < rib.height) bad.push(`ribbon taller than wide (${rib.width.toFixed(1)} x ${rib.height.toFixed(1)})`);
  const men = box('.ste-sk-men');
  if (men && men.height > W * 0.2) bad.push(`mention sticker ${men.height.toFixed(1)}px tall on a ${W}px tile`);
  for (const g of m.querySelectorAll('.ste-sk-men, .ste-sk-card, .ste-sk-voice, .ste-sk-streak')) {
    const r = /blur\(([\d.]+)px\)/.exec(getComputedStyle(g).backdropFilter || '');
    if (r && Number(r[1]) > W * 0.06) bad.push(`glass blur ${r[1]}px on a ${W}px tile`);
  }
  const when = m.querySelector('.sdm-when');
  const wfs = when ? parseFloat(getComputedStyle(when).fontSize) : 0;
  if (when && (wfs > Math.max(8, W * 0.13) + 0.1 || when.scrollWidth > when.clientWidth + 1)) bad.push(`time chip ${wfs}px on a ${W}px tile`);
  return { ok: !bad.length, w: W, men: men ? Math.round(men.height * 10) / 10 : null, rib: rib ? `${rib.width.toFixed(1)}x${rib.height.toFixed(1)}` : null, when: wfs, bad };
};
const panelClip = (page) => page.evaluate(() => {
  const p = document.querySelector('.main-panel') || document.querySelector('.chat-panel');
  if (!p) return null;
  const r = p.getBoundingClientRect();
  return { x: Math.max(0, r.left), y: Math.max(0, r.top), width: Math.min(r.width, window.innerWidth - r.left), height: Math.min(r.height, window.innerHeight - r.top) };
});

async function runDevice(browser, base, dev) {
  const d = DEV[dev];
  thumbCalls.length = 0;
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: d.light ? 'light' : 'dark' });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([api, me, light, phone]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 }); } catch { /* ignore */ }
    window.__storyEvents = [];
    window.addEventListener('descall:story-view', (e) => window.__storyEvents.push({ type: 'view', ...e.detail }));
    if (!sessionStorage.getItem('sdm-init')) {
      sessionStorage.setItem('sdm-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      if (!phone) localStorage.setItem('descall:desknav', 'on');
      if (light) localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: false }));
    }
  }, [base, ME, d.light, d.isMobile]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(`${dev}: ${msg}`); else log(`${dev}: ok - ${msg}`); };

  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} chat list`, () => ({ ok: [...document.querySelectorAll('.dm-name, .dnav-row-name, .dnav-nm, b')].some((e) => e.textContent.trim().startsWith('Ayşe') && e.getBoundingClientRect().width > 0) }), null, 30000);
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
    await dismissBanner(page);

    // ---- screen 1: Ayşe
    await openDm(page, 'Ayşe', 4);
    const s1 = await waitFor(page, 'screen 1 cards', (src) => {
      const st = (new Function(`return (${src})`))()();
      const photo = st.cards.find((c) => c.id === 'sdm-a-2');
      const text = st.cards.find((c) => c.id === 'sdm-a-3');
      return { ...st, ok: st.cards.length >= 4 && photo && photo.mini && photo.imgOk && text && text.mini };
    }, cardsState.toString(), 12000).catch((e) => ({ ok: false, cards: [], why: e.message }));
    const by = (id) => (s1.cards || []).find((c) => c.id === id) || {};
    const ph = by('sdm-a-2');
    check(ph.role === 'reaction' && /Ayşe'nin hikâyesine tepki verdin/.test(ph.lab) && ph.rx === 'heart' && ph.frameless && ph.imgOk && /Moda'da gün batımı/.test(ph.tq), `reaction card: ${JSON.stringify(ph)}`);
    check(/^(dün )?\d{2}:\d{2}$/.test(ph.when), `story time chip "${ph.when}" (story time, not the message time)`);
    check(ph.w === 84 && Math.abs(ph.h - 149) <= 1, `reaction tile 84 x 149 (${ph.w} x ${ph.h})`);
    const tx = by('sdm-a-3');
    check(tx.role === 'reply' && /Ayşe'nin hikâyesine yanıt verdin/.test(tx.lab) && /21:00'de sesli sohbet/.test(tx.tq) && /21:00'de sesli sohbet/.test(tx.side) && /Yazı/.test(tx.side) && /Can'ı da çağırayım/.test(tx.text), `reply card: ${JSON.stringify(tx)}`);
    check(tx.w === 64, `reply tile 64 px (${tx.w})`);
    const bd = by('sdm-a-4');
    check(bd.role === 'reaction' && /Hikâyene tepki verdi/.test(bd.lab) && bd.rx === 'fire' && bd.count === '×3' && /İlk 100/.test(bd.tq), `folded reaction ×3 on my badge story: ${JSON.stringify(bd)}`);
    for (const id of ['sdm-a-4', 'sdm-a-2', 'sdm-a-3']) {
      const g = await page.evaluate(miniGeometry, id);
      check(g.ok, `${id} mini copy scales with its tile: ${JSON.stringify(g)}`);
    }
    const old = by('sdm-a-0');
    check(old.role === 'reaction' && old.mini && /Gece Mavisi/.test(old.tq), `old-format reaction (no snapshot) draws a stand-in: ${JSON.stringify(old)}`);
    await scrollTo(page, d.isMobile ? 'sdm-a-2' : 'sdm-a-4', d.isMobile ? 'start' : 'bottom');
    await shot(page, `${dev}-1`, d.isMobile ? undefined : await panelClip(page));

    // A live fold: dm:message:update with replyTo count 4.
    ioRef.emit('dm:message:update', { msgId: 'sdm-a-4', convWith: AYSE.id, replyTo: { story: { ...S.badge, reaction: 'heart', count: 4, reactions: ['heart', 'fire'], lastAt: new Date().toISOString() } } });
    const live = await waitFor(page, 'live ×4', () => {
      const c = document.querySelector('.message-bubble[data-message-id="sdm-a-4"] [data-testid="sto-reply-card"]');
      return { ok: !!c && c.getAttribute('data-count') === '4' && c.getAttribute('data-reaction') === 'heart', count: c && c.getAttribute('data-count'), grew: !!(c && c.querySelector('.sdm-cnt.is-grew')) };
    }, null, 5000).catch((e) => ({ ok: false, why: e.message }));
    check(live.ok && live.grew, `dm:message:update folds the next reaction in place (×${live.count}, counter rolls: ${live.grew})`);

    // A tile click opens the story.
    const n0 = await page.evaluate(() => window.__storyEvents.length);
    await page.evaluate(() => { const t = document.querySelector('.message-bubble[data-message-id="sdm-a-2"] .sdm-tile'); t.click(); });
    await sleep(300);
    const ev = await page.evaluate((n) => window.__storyEvents.slice(n), n0);
    check(ev.some((e) => e.storyId === 'st-a-photo' && e.userId === AYSE.id), 'tile click dispatches descall:story-view { userId, storyId }');
    for (let i = 0; i < 4 && (await page.$('.stv-root')); i += 1) { await page.keyboard.press('Escape'); await sleep(250); }

    // ---- screen 2: Can (expired, mention, answer, voice)
    await openDm(page, 'Can', 4);
    const s2 = await waitFor(page, 'screen 2 cards', (src) => {
      const st = (new Function(`return (${src})`))()();
      const v = st.cards.find((c) => c.id === 'sdm-c-4');
      return { ...st, ok: st.cards.length >= 4 && v && /4 kişi/.test(v.side) };
    }, cardsState.toString(), 12000).catch((e) => ({ ok: false, cards: [], why: e.message }));
    const by2 = (id) => (s2.cards || []).find((c) => c.id === id) || {};
    const gone = by2('sdm-c-1');
    check(gone.gone && /Süresi doldu/.test(await page.evaluate(() => (document.querySelector('.message-bubble[data-message-id="sdm-c-1"] .sdm-gone') || {}).textContent || '')) && /Hikâye 24 saati doldurdu/.test(gone.side) && /Konser çıkışı/.test(gone.side) && /Video/.test(gone.side) && /hangi konserdi/.test(gone.text), `expired reply: ${JSON.stringify(gone)}`);
    const goneBg = await page.evaluate(() => { const b = document.querySelector('.message-bubble[data-message-id="sdm-c-1"] .sdm-gone-bg'); return b ? getComputedStyle(b).backgroundImage : ''; });
    check(/data:image\/webp/.test(goneBg), 'expired tile keeps the blurred colours (stored blur)');
    const men = by2('sdm-c-2');
    check(men.role === 'mention' && /Hikâyesinde senden bahsetti/.test(men.lab) && /Hikâyeyi gör/.test(men.side) && /Teşekkür et/.test(men.side) && men.frameless && !men.text, `mention card (fallback text hidden): ${JSON.stringify(men)}`);
    const ans = by2('sdm-c-3');
    check(ans.role === 'answer' && /Hikâyendeki soruya yanıt verdi/.test(ans.lab) && /Bu akşam ne oynayalım/.test(ans.side) && /Minecraft, yeni sunucuda/.test(ans.text), `answer card: ${JSON.stringify(ans)}`);
    const vo = by2('sdm-c-4');
    check(vo.role === 'voice' && /Sesli sohbet davetine katılıyor/.test(vo.lab) && /Oyun gecesi · 21:00/.test(vo.side) && /4 kişi katılıyor/.test(vo.side) && !vo.text, `voice card: ${JSON.stringify(vo)}`);
    check(thumbCalls.filter((x) => x === 'st-a-photo').length === 1, `one /thumb request per story (${thumbCalls.join(',')})`);
    await scrollTo(page, d.isMobile ? 'sdm-c-4' : 'sdm-c-2', d.isMobile ? 'bottom' : 'start');
    await shot(page, `${dev}-2`, d.isMobile ? undefined : await panelClip(page));
    const mo = by2('sdm-c-5');
    check(mo.role === 'mention' && /Hikâyende Can'dan bahsettin/.test(mo.lab) && mo.mini && /#001/.test(mo.tq) && !mo.text && !mo.side, `my mention card names Can, badge story mini: ${JSON.stringify(mo)}`);
    for (const id of ['sdm-c-5', 'sdm-c-2', 'sdm-c-4']) {
      const g = await page.evaluate(miniGeometry, id);
      check(g.ok, `${id} mini copy scales with its tile: ${JSON.stringify(g)}`);
    }
    await scrollTo(page, 'sdm-c-5', 'center');
    await cardShot(page, 'sdm-c-5', `${dev}-mention-badge`);
    await scrollTo(page, 'sdm-c-1', 'center');
    await shot(page, `${dev}-2-expired`, d.isMobile ? undefined : await panelClip(page));
    // Teşekkür et = a heart reaction to that story.
    await page.evaluate(() => document.querySelector('.message-bubble[data-message-id="sdm-c-2"] [data-testid="sdm-thank"]').click());
    const th = await waitFor(page, 'thanked', () => {
      const b = document.querySelector('.message-bubble[data-message-id="sdm-c-2"] [data-testid="sdm-thank"]');
      return { ok: !!b && /Teşekkür ettin/.test(b.textContent), t: b && b.textContent };
    }, null, 5000).catch((e) => ({ ok: false, why: e.message }));
    check(th.ok && reactCalls.some((c) => c.id === 'st-c-lake' && c.body && c.body.reaction === 'heart'), `Teşekkür et -> POST /react heart, button "${th.t}"`);
  } catch (err) {
    await shot(page, `${dev}-fail`).catch(() => {});
    problems.push(`${dev}: ${err && err.message ? err.message : err}`);
  }
  if (errors.length) problems.push(`${dev}: page errors: ${errors.join(' | ')}`);
  await ctx.close();
  return problems;
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[e2e-sdm] FAIL no ${DIST}/index.html (build it first, see the header)`); process.exit(1); }
  const blurs = { sunset: await blurOf(SUNSET), lake: await blurOf(LAKE), konser: await blurOf(KONSER) };
  Object.assign(S, {
    photo: { id: 'st-a-photo', ownerId: AYSE.id, kind: 'photo', label: "Moda'da gün batımı", createdAt: iso(180), expiresAt: exp(180), blur: blurs.sunset, snap: { caption: { text: "Moda'da gün batımı", x: 0.5, y: 0.62, scale: 1, rotation: -2.5, style: 'label', color: 'white' } } },
    text: { id: 'st-a-text', ownerId: AYSE.id, kind: 'text', label: "21:00'de sesli sohbet? Yeni oyun gecesi", createdAt: iso(120), expiresAt: exp(120), snap: { text: "21:00'de sesli sohbet? Yeni oyun gecesi", bg: 'aurora', font: 'bold', align: 'center' } },
    badge: { id: 'st-me-badge', ownerId: ME.id, kind: 'badge', label: 'İlk 100', createdAt: iso(300), expiresAt: exp(300), snap: { badgeId: 'ilk100', name: 'İlk 100', tier: 'efsanevi', serial: 42, holders: 100, grantedAt: iso(9000) } },
    gone: { id: 'st-c-gone', ownerId: CAN.id, kind: 'video', label: 'Konser çıkışı', createdAt: iso(30 * 60), expiresAt: iso(6 * 60), blur: blurs.konser, snap: { caption: { text: 'Konser çıkışı', x: 0.5, y: 0.3, scale: 1, rotation: -2, style: 'label', color: 'white' } } },
    mention: { id: 'st-c-lake', ownerId: CAN.id, kind: 'photo', label: 'Göl kenarı', createdAt: iso(60), expiresAt: exp(60), blur: blurs.lake, event: 'mention', snap: { layers: [{ id: 'm1', type: 'sticker', kind: 'mention', userId: ME.id, name: 'Deniz', style: 'color', x: 0.5, y: 0.62, scale: 1, rotation: -4 }] } },
    answer: { id: 'st-me-q', ownerId: ME.id, kind: 'text', label: 'Bu akşam ne oynayalım?', createdAt: iso(240), expiresAt: exp(240), event: 'answer', sticker: { id: 'q1', kind: 'question', prompt: 'Bu akşam ne oynayalım?' }, snap: { text: '', bg: 'sunset', font: 'bold', layers: [{ id: 'q1', type: 'sticker', kind: 'question', prompt: 'Bu akşam ne oynayalım?', style: 'color', x: 0.5, y: 0.48, scale: 1, rotation: 0 }] } },
    // Owner report (Dec 2026): my badge story with a mention sticker, the card I sent to Can.
    mentionOut: { id: 'st-me-badge1', ownerId: ME.id, kind: 'badge', label: '#001', createdAt: iso(10), expiresAt: exp(10), event: 'mention', snap: { badgeId: 'no001', name: '#001', tier: 'tekil', serial: 1, holders: 1, grantedAt: iso(20), layers: [{ id: 'm2', type: 'sticker', kind: 'mention', userId: CAN.id, name: 'Can', style: 'color', x: 0.5, y: 0.6, scale: 1, rotation: -4 }] } },
    voice: { id: 'st-me-voice', ownerId: ME.id, kind: 'video', label: 'Konser çıkışı', createdAt: iso(360), expiresAt: exp(360), blur: blurs.konser, event: 'voice', sticker: { id: 'v1', kind: 'voice', title: 'Oyun gecesi', at: '21:00' }, snap: { layers: [{ id: 'v1', type: 'sticker', kind: 'voice', title: 'Oyun gecesi', at: '21:00', x: 0.5, y: 0.66, scale: 1, rotation: 0 }] } },
  });
  const { server, io, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--lang=tr-TR', '--font-render-hinting=none'] });
  const problems = [];
  try {
    for (const dev of DEVICES) {
      try {
        const ctxProblems = await runDevice(browser, base, dev);
        problems.push(...ctxProblems);
      } catch (err) { problems.push(`${dev}: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' ') : err}`); }
    }
  } finally {
    await browser.close().catch(() => {});
    io.close(); server.close();
  }
  if (problems.length) { console.error(`[e2e-sdm] FAIL ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`); process.exit(1); }
  log('OK');
  process.exit(0);
})().catch((err) => { console.error('[e2e-sdm] FAIL', err && err.stack ? err.stack : err); process.exit(1); });
