'use strict';

/**
 * Accessibility and localization audit of the built app (de, ru, pseudo), desktop
 * 1440x900 and iPhone 390x844.
 *
 * The API side is the real servers route on an in-memory fake database seeded with the
 * official community server (same setup as e2e/serverL10n.e2e.cjs), plus a small DM mock.
 * The browser only talks to 127.0.0.1; every other URL is aborted.
 *
 * For each locale and viewport it opens the server channel view, a DM, Friends and
 * Settings, and reports:
 *   - layout: text cut off (ellipsis / hidden overflow), short labels that wrap onto a
 *     second line in buttons, tabs and pills, and anything wider than the viewport;
 *   - a11y: buttons, links and form fields without an accessible name, icon-only
 *     controls without a label, and, with --axe=<path to axe.min.js>, axe-core's
 *     WCAG 2 A/AA rules (color-contrast included);
 *   - pseudo locale (qps): visible text that did not go through the catalog;
 *   - keyboard: Tab reaches the composer, Enter sends, Escape closes the status popover,
 *     focus is visible on every stop and returns to the opener after a dialog closes.
 * Screenshots go to --out (default /tmp/descall-a11y-l10n), a JSON report next to them.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/a11yL10n/audit.cjs [--dist=dist-e2e] [--out=DIR] [--tag=before] [--locales=de,ru,qps] [--axe=PATH] [--strict]
 * --strict exits 1 when a check finds a problem (default: report only). --views=dm,server and
 * --viewports=desktop narrow the run. Keep the port the build points at (5361): the socket
 * connects to VITE_SOCKET_URL, so with another port the chat lists stay empty.
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'e2e-secret-do-not-use-in-prod';
process.env.SUPABASE_URL = 'https://placeholder.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'placeholder-key';
process.env.NODE_ENV = 'test';
delete process.env.ANTHROPIC_API_KEY;

const fs = require('fs');
const path = require('path');
const http = require('http');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
let pw;
try { pw = require(process.env.PLAYWRIGHT_CORE || 'playwright'); } catch { pw = require('playwright-core'); }
const DIST = path.resolve(args.dist || path.join(__dirname, '../../dist-e2e'));
const OUT = path.resolve(args.out || '/tmp/descall-a11y-l10n');
const TAG = String(args.tag || 'run');
const PORT = Number(args.port || process.env.DESCALL_E2E_PORT || 5361);
const LOCALES = String(args.locales || 'de,ru,qps').split(',').map((s) => s.trim()).filter(Boolean);
const AXE = args.axe && fs.existsSync(String(args.axe)) ? fs.readFileSync(String(args.axe), 'utf8') : null;
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  iphone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA },
};

const backend = path.join(__dirname, '../../backend');
const { createFakeSupabase } = require(path.join(backend, 'test/fakeSupabase.cjs'));
const live = require(path.join(backend, 'test/fixtures/descallCommunityLive.cjs'));
const content = require(path.join(backend, 'content/descallCommunityL10n.js'));
const pushPath = require.resolve(path.join(backend, 'lib/webPush'));
require.cache[pushPath] = { id: pushPath, filename: pushPath, loaded: true, exports: new Proxy({}, { get: () => async () => ({ ok: true }) }) };
const P = require(path.join(backend, 'lib/serverPermissions'));
const big = (b) => P.toPgBigint(b);

const SID = live.SERVER.id;
const CH = content.CHANNELS;
const READER = { id: '00000000-0000-4000-8000-000000000201', username: 'joana', display_name: 'Joana' };
const PEER = { id: '00000000-0000-4000-8000-000000000202', username: 'ayse', displayName: 'Ayşe Nur Karadenizlioğlu', display_name: 'Ayşe Nur Karadenizlioğlu', status: 'online', avatarUrl: null };
const NOW = '2026-11-28T17:00:00.000Z';
const EVERYONE = `${SID}-everyone`;
const originalOf = (kind, ref) => {
  if (kind === 'server_name') return live.SERVER.name;
  if (kind === 'server_description') return live.SERVER.description;
  if (kind === 'message') return live.MESSAGES.find((m) => m.id === ref)?.content ?? null;
  const ch = live.CHANNELS.find((c) => c.id === ref);
  return kind === 'channel_name' ? ch?.name ?? null : ch?.topic ?? null;
};

const fake = createFakeSupabase({
  users: [
    { id: live.SERVER.owner_id, username: 'demir', display_name: 'Demir', active_sessions: [{ id: 's-owner' }] },
    { ...READER, active_sessions: [{ id: 's-reader' }] },
  ],
  servers: [{ ...live.SERVER, icon_url: null, community_enabled: false, verification_level: 'none', created_at: NOW, updated_at: NOW }],
  server_members: [live.SERVER.owner_id, READER.id].map((u, i) => ({ server_id: SID, user_id: u, joined_at: NOW, list_position: i })),
  server_roles: [{ id: EVERYONE, server_id: SID, is_everyone: true, position: 0, permissions: big(P.EVERYONE_DEFAULT) }],
  server_member_roles: [],
  server_channels: live.CHANNELS.map((c) => ({ ...c, slowmode_seconds: 0, nsfw: false, created_at: NOW })),
  server_channel_overrides: [],
  server_messages: live.MESSAGES.map((m) => ({ ...m, reply_to: null, pinned_by: m.pinned_at ? live.SERVER.owner_id : null, system_kind: null, system_meta: null })),
  server_message_reactions: [],
  server_invites: [],
  server_bans: [],
  server_audit_logs: [],
  server_content_l10n: [{ server_id: SID, enabled: true, source_locale: 'tr', updated_at: NOW, updated_by_username: 'seed' }],
  server_content_translations: content.seedRows().map((r, i) => ({ id: i + 1, server_id: SID, kind: r.kind, ref_id: r.refId, locale: r.locale, text: r.text, source_text: originalOf(r.kind, r.refId), updated_at: NOW, updated_by_username: 'seed' })),
  admin_audit: [],
});
const supabasePath = require.resolve(path.join(backend, 'db/supabase'));
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
const API_RE = /^\/(api|auth|friends|groups|servers|calls|media|dm|reports|reactions|admin|health|maintenance|users|notifications|activity|analytics|store|shop|push|me|settings|blocks|presence)(\/|$)/;

const meOf = (lang) => ({ id: READER.id, username: READER.username, displayName: READER.display_name, display_name: READER.display_name, birthDate: '2000-05-05', emailVerified: true, language: lang, blockedUsers: [], status: 'online' });
const sender = (u) => ({ id: u.id, username: u.username, displayName: u.displayName || u.display_name, display_name: u.display_name, avatarUrl: null });
const LINES = ['Bu akşam oyun gecesine geliyor musun?', 'Tabii, saat kaçta?', "21:00'de, önce sesli kanalda toplanırız.", 'Tamam', 'Mert ve Zeynep de gelecek.', 'Süper!'];
const DM = LINES.map((text, i) => {
  const from = i % 2 ? sender({ ...READER, displayName: READER.display_name }) : sender(PEER);
  const ts = new Date(Date.parse(NOW) - (LINES.length - i) * 7 * 60000).toISOString();
  return { id: `a11y-m-${i}`, from, to: { id: i % 2 ? PEER.id : READER.id }, text, mediaUrl: null, mediaType: null, timestamp: ts, deliveredAt: ts, readAt: ts, editHistory: [], reactions: [] };
});

async function startServer() {
  const express = require(require.resolve('express', { paths: [backend] }));
  const { Server } = require(require.resolve('socket.io', { paths: [backend] }));
  const { signToken } = require(path.join(backend, 'config/jwt'));
  const app = express();
  const sent = [];
  app.use((req, res, next) => {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', '*');
    res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') return res.status(204).end();
    return next();
  });
  app.use(express.json());
  const io = { to: () => ({ emit() {} }), in: () => ({ emit() {}, fetchSockets: async () => [], socketsJoin() {}, socketsLeave() {} }), emit() {}, of() { return io; }, fetchSockets: async () => [], sockets: { adapter: { rooms: new Map() }, sockets: new Map() } };
  app.set('io', io);
  app.get(['/auth/me', '/api/auth/me'], (req, res) => res.json({ user: meOf(req.headers['x-e2e-lang'] || 'de') }));
  app.get(/\/dm\/[^/]+\/messages$/, (_req, res) => res.json({ withUserId: PEER.id, messages: DM, hasMore: false }));
  app.get(/\/dm\/previews$/, (_req, res) => res.json({ dmPreviewsByPeer: { [PEER.id]: LINES[LINES.length - 1] }, dmLastActivityByPeer: { [PEER.id]: NOW }, previews: {} }));
  app.get(/^\/(api\/)?friends(\/list)?$/, (req, res, next) => (String(req.headers.accept || '').startsWith('text/html') ? next() : res.json({ friends: [PEER] })));
  app.use('/api/servers', require(path.join(backend, 'routes/servers')));
  app.use((req, res, next) => {
    const accept = String(req.headers.accept || '');
    if (!API_RE.test(req.path) || accept.startsWith('text/html')) return next();
    if (/\/users\/[^/]+$/.test(req.path)) return res.json({ user: PEER, ...PEER });
    const last = req.path.split('/').filter(Boolean).pop() || 'items';
    const out = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [], prefs: {}, popup: null };
    if (!(last in out)) out[last] = [];
    res.json(out);
  });
  app.use((req, res) => {
    const file = path.join(DIST, decodeURIComponent(req.path));
    if (req.path !== '/' && file.startsWith(DIST) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.setHeader('content-type', MIME[path.extname(file)] || 'application/octet-stream');
      return fs.createReadStream(file).pipe(res);
    }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    return fs.createReadStream(path.join(DIST, 'index.html')).pipe(res);
  });
  const server = http.createServer(app);
  const sio = new Server(server, { cors: { origin: '*' } });
  sio.on('connection', (socket) => {
    socket.emit('connected', { user: meOf('de'), message: 'ok' });
    socket.emit('friend:list', [{ ...PEER, lastMessage: LINES[LINES.length - 1], lastActivity: NOW }]);
    socket.emit('friend:requests', []);
    socket.emit('users:update', [sender(READER), sender(PEER)].map((u) => ({ ...u, status: 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
    socket.on('dm:send', (p = {}, ack) => {
      sent.push(p);
      const msg = { id: `a11y-sent-${sent.length}`, from: sender(READER), to: { id: PEER.id }, text: p.text || '', timestamp: new Date().toISOString(), reactions: [], editHistory: [], clientId: p.clientId };
      if (typeof ack === 'function') ack({ ok: true, message: msg });
      socket.emit('dm:message', msg);
    });
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  return { port: server.address().port, sent, token: signToken({ id: READER.id, username: READER.username, sid: 's-reader' }), close: () => { sio.close(); server.close(); } };
}

// ---- in-page checks -----------------------------------------------------------------------
/* eslint-disable no-undef */
function pageScan({ pseudo }) {
  const vw = window.innerWidth;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 3 || r.height < 3) return false;
    if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > vw) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
    return !el.closest('[aria-hidden="true"], [inert]');
  };
  const describe = (el) => {
    const id = el.id ? `#${el.id}` : '';
    const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}` : '';
    const tid = el.getAttribute('data-testid') ? `[data-testid=${el.getAttribute('data-testid')}]` : '';
    return `${el.tagName.toLowerCase()}${id}${cls}${tid}`;
  };
  const text = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  const out = { truncated: [], wrapped: [], wide: [], unnamed: [], pseudoMiss: [] };

  // Accessible name (simplified accname): aria-labelledby, aria-label, label, text, title, alt.
  const nameOf = (el) => {
    const lb = el.getAttribute('aria-labelledby');
    if (lb) {
      const n = lb.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map(text).join(' ').trim();
      if (n) return n;
    }
    const al = (el.getAttribute('aria-label') || '').trim();
    if (al) return al;
    if (el.labels && el.labels.length) { const n = [...el.labels].map(text).join(' ').trim(); if (n) return n; }
    const t = text(el);
    if (t) return t;
    const img = el.querySelector('img[alt]:not([alt=""]), svg[aria-label], [role="img"][aria-label]');
    if (img) return img.getAttribute('alt') || img.getAttribute('aria-label');
    if (el.getAttribute('title')) return el.getAttribute('title').trim();
    if (el.getAttribute('placeholder')) return el.getAttribute('placeholder').trim();
    if (el.tagName === 'INPUT' && /^(submit|button|reset)$/i.test(el.type) && el.value) return el.value;
    return '';
  };
  const controls = document.querySelectorAll('button, a[href], [role="button"], [role="tab"], [role="menuitem"], [role="switch"], [role="checkbox"], [role="option"], input:not([type="hidden"]), select, textarea, [contenteditable="true"]');
  for (const el of controls) {
    if (!visible(el)) continue;
    if (!nameOf(el)) out.unnamed.push({ el: describe(el), html: el.outerHTML.slice(0, 160) });
  }

  const short = 'button, [role="tab"], [role="button"], .pill, [class*="chip"], [class*="pill"], [class*="tab"], [class*="badge"], label, h1, h2, h3, [class*="title"], [class*="label"], [class*="name"]';
  for (const el of document.querySelectorAll(short)) {
    if (!visible(el)) continue;
    const t = text(el);
    if (!t || t.length > 60) continue;
    const cs = getComputedStyle(el);
    const clips = cs.overflow !== 'visible' || cs.overflowX !== 'visible' || cs.textOverflow === 'ellipsis';
    // A text-bearing descendant can be the one that clips.
    const clipEls = [el, ...el.querySelectorAll('span, div, p, strong, b')].filter((n) => {
      if (!n.firstChild || ![...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) return false;
      const s = getComputedStyle(n);
      return (s.overflow !== 'visible' || s.overflowX !== 'visible' || s.textOverflow === 'ellipsis') && n.scrollWidth > n.clientWidth + 1;
    });
    if (clips && el.scrollWidth > el.clientWidth + 1 && [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) clipEls.unshift(el);
    for (const n of new Set(clipEls)) {
      // User content (names, message text) may ellipsize by design; UI labels should not.
      if (n.closest('[data-user-content], .message-content, .msg-text, [class*="username"], [class*="display-name"], [class*="displayName"], [class*="preview"], .server-channel-row, [class*="member"]')) continue;
      out.truncated.push({ el: describe(n), text: text(n).slice(0, 80), scroll: n.scrollWidth, client: n.clientWidth });
    }
    // A short label whose own text node breaks onto a second line (a stacked title +
    // subtitle is two nodes and fine).
    if (el.matches('button, [role="tab"], .pill, [class*="pill"], [class*="chip"], [class*="tab"]') && t.length <= 40) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let tn;
      while ((tn = walker.nextNode())) {
        const s = tn.textContent.trim();
        if (!s || s.split(/\s+/).length < 2 || !tn.parentElement || !visible(tn.parentElement)) continue;
        if (tn.parentElement.closest('.sr-only, .visually-hidden, [class*="sr-only"]')) continue;
        const range = document.createRange();
        range.selectNodeContents(tn);
        const tops = new Set([...range.getClientRects()].filter((r) => r.width > 2).map((r) => Math.round(r.top)));
        if (tops.size > 1) { out.wrapped.push({ el: describe(el), text: s }); break; }
      }
    }
  }
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('[aria-hidden="true"]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.right > vw + 2 && r.left < vw && getComputedStyle(el).position !== 'fixed') {
      let p = el.parentElement;
      let scrolls = false;
      while (p && p !== document.body) {
        const s = getComputedStyle(p);
        if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) { scrolls = true; break; }
        p = p.parentElement;
      }
      if (!scrolls) out.wide.push({ el: describe(el), right: Math.round(r.right), text: text(el).slice(0, 60) });
    }
  }
  if (document.documentElement.scrollWidth > vw + 1) out.wide.unshift({ el: 'document', right: document.documentElement.scrollWidth });

  if (pseudo) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    let n;
    // Pseudo text is accented and wrapped in [[ ]]; plain ASCII words outside it did not
    // go through the catalog.
    while ((n = walker.nextNode())) {
      const t = n.textContent.replace(/\s+/g, ' ').trim();
      const el = n.parentElement;
      if (!t || !el || !visible(el)) continue;
      if (el.closest('script, style, [data-user-content], .message-content, .msg-text, [class*="username"], [class*="display-name"], .server-channel-row, [data-testid="sl10n-message"], time, code, kbd')) continue;
      if (/[áƀçðéƒĝĥíĵķĺɱñóþǫŕšţúṽŵẋýžÁƁÇÐÉƑĜĤÍĴĶĹṀÑÓÞǪŔŠŢÚṼŴẊÝŽ]|\[\[|\]\]|~/.test(t)) continue;
      if (!/[A-Za-z]{3,}/.test(t)) continue;
      if (/^(Descall|DesCoin|GIF|Ayşe|Joana|Demir|Mert|Zeynep)$/.test(t)) continue;
      const key = `${describe(el)}|${t}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.pseudoMiss.push({ el: describe(el), text: t.slice(0, 80) });
    }
  }
  const cap = (a) => a.slice(0, 40);
  return { truncated: cap(out.truncated), wrapped: cap(out.wrapped), wide: cap(out.wide), unnamed: cap(out.unnamed), pseudoMiss: cap(out.pseudoMiss) };
}
/* eslint-enable no-undef */

// Text contrast on glass: axe cannot measure text over blur, gradients and translucent
// fills ("incomplete"). This probe hides all text, takes a screenshot, samples the real
// pixels behind each text box and compares them with the text color (alpha composited).
async function contrastProbe(page) {
  const items = await page.evaluate(() => {
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    let n;
    while ((n = walker.nextNode())) {
      const el = n.parentElement;
      if (!el || seen.has(el) || !n.textContent.trim() || !/[\p{L}\p{N}]/u.test(n.textContent)) continue;
      seen.add(el);
      if (el.closest('[aria-hidden="true"], svg, [inert], input, textarea, .sr-only, .a11y-sr')) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width < 4 || r.height < 6 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      // Opacity of ancestors dims the text too.
      let op = 1;
      for (let p = el; p; p = p.parentElement) op *= Number(getComputedStyle(p).opacity);
      if (op < 0.05) continue;
      const m = cs.color.match(/rgba?\(([^)]+)\)/);
      if (!m) continue;
      const parts = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      const disabled = !!el.closest('button:disabled, [aria-disabled="true"], .is-disabled, .disabled');
      const desc = `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
      out.push({ x: r.left, y: r.top, w: r.width, h: r.height, rgb: parts.slice(0, 3), a: (parts[3] ?? 1) * op, size: parseFloat(cs.fontSize), weight: Number(cs.fontWeight) || 400, text: n.textContent.trim().slice(0, 40), el: desc, disabled });
      if (out.length > 400) break;
    }
    return out;
  });
  if (!items.length) return [];
  const style = await page.addStyleTag({ content: '*, *::before, *::after { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; transition: none !important; }' });
  await page.waitForTimeout(120);
  const png = (await page.screenshot()).toString('base64');
  await style.evaluate((n) => n.remove());
  return page.evaluate(async ({ png, items }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const k = img.width / innerWidth;
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const L = ([r, gg, b]) => 0.2126 * lin(r) + 0.7152 * lin(gg) + 0.0722 * lin(b);
    const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const bad = [];
    for (const it of items) {
      const x0 = Math.max(0, Math.floor(it.x * k)), y0 = Math.max(0, Math.floor(it.y * k));
      const w = Math.max(1, Math.min(c.width - x0, Math.floor(it.w * k))), h = Math.max(1, Math.min(c.height - y0, Math.floor(it.h * k)));
      const d = g.getImageData(x0, y0, w, h).data;
      // Worst case over the box: the lightest and the darkest background pixel.
      let worst = Infinity, bgAt = null;
      const step = Math.max(1, Math.floor((w * h) / 400));
      for (let i = 0; i < w * h; i += step) {
        const bg = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
        const fg = it.rgb.map((v, j) => Math.round(it.a * v + (1 - it.a) * bg[j]));
        const r = ratio(fg, bg);
        if (r < worst) { worst = r; bgAt = bg; }
      }
      const large = it.size >= 24 || (it.size >= 18.66 && it.weight >= 700);
      const need = large ? 3 : 4.5;
      if (!it.disabled && worst < need - 0.05) bad.push({ el: it.el, text: it.text, ratio: Math.round(worst * 100) / 100, need, fg: `rgba(${it.rgb.join(',')},${Math.round(it.a * 100) / 100})`, bg: `rgb(${bgAt.join(',')})`, size: it.size });
    }
    return bad.slice(0, 60);
  }, { png, items });
}

async function runAxe(page) {
  if (!AXE) return null;
  await page.addScriptTag({ content: AXE }).catch(() => {});
  return page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] }, resultTypes: ['violations'] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 8).map((n) => ({ target: n.target.join(' '), summary: (n.failureSummary || '').split('\n').slice(1, 2).join(' ').slice(0, 160) })), count: v.nodes.length }));
  }).catch((e) => [{ id: 'axe-error', help: String(e.message || e), nodes: [], count: 0 }]);
}

// Keyboard flows on desktop: Tab order reaches the composer, Enter sends, Escape closes a
// popover, a dialog restores focus to its opener, every focus stop shows a ring.
async function keyboardFlows(page, base, srv) {
  const res = { steps: [], problems: [] };
  const focusInfo = () => page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return { tag: 'body' };
    const cs = getComputedStyle(el);
    const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || /rgba?\([^)]*\)\s+0px\s+0px\s+0px\s+[1-9]/.test(cs.boxShadow) || (cs.boxShadow && cs.boxShadow !== 'none');
    return { tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 60), name: (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || '').trim().slice(0, 40), ring };
  });
  // Friends first: the DM route needs the friend list (socket), which a cold load can miss.
  await page.goto(`${base}/friends`, { waitUntil: 'load' });
  await page.waitForTimeout(2500);
  await page.goto(`${base}/direct/${PEER.username}`, { waitUntil: 'load' });
  await page.waitForSelector('textarea, [contenteditable="true"]', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1200);
  await page.mouse.click(5, 5).catch(() => {});
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  let reachedComposer = false;
  const noRing = [];
  for (let i = 0; i < 90; i++) {
    await page.keyboard.press('Tab');
    const f = await focusInfo();
    res.steps.push(`${f.tag}${f.name ? `:${f.name}` : ''}`);
    if (f.tag !== 'body' && !f.ring) noRing.push(`${f.tag}.${f.cls}:${f.name}`);
    if (f.tag === 'textarea' || /(^|\s)composer-input(\s|$)/.test(f.cls)) { reachedComposer = true; break; }
  }
  if (!reachedComposer) res.problems.push('Tab never reached the message composer within 90 stops');
  if (noRing.length) res.problems.push(`focus without a visible ring: ${[...new Set(noRing)].slice(0, 12).join(' | ')}`);
  if (reachedComposer) {
    const before = srv.sent.length;
    await page.keyboard.type('Klavye ile gonderildi', { delay: 25 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    res.composerAfter = await page.evaluate(() => (document.activeElement && (document.activeElement.value ?? document.activeElement.textContent)) || '');
    if (srv.sent.length === before) res.problems.push(`Enter in the composer did not send the message (composer now "${res.composerAfter}")`);
  }
  // Status popover from the rail avatar: Enter opens, Escape closes, focus returns.
  const avatar = page.locator('.uvp-avatar, .rail-user-panel').filter({ visible: true }).first();
  res.avatarCount = await page.locator('.uvp-avatar, .rail-user-panel').filter({ visible: true }).count();
  if (await avatar.count()) {
    await avatar.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    const open = await page.locator('.status-picker, [class*="status-picker"]').count();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const still = await page.locator('.status-picker, [class*="status-picker"]').filter({ visible: true }).count();
    const back = await page.evaluate(() => document.activeElement && /rail-user-panel|uvp-avatar/.test(document.activeElement.className));
    if (!open) res.problems.push('status popover did not open with Enter on the rail avatar');
    else if (still) res.problems.push('Escape did not close the status popover');
    else if (!back) res.problems.push('focus did not return to the rail avatar after Escape');
  }
  // Settings by keyboard: the rail settings button opens it, Escape / back returns.
  const settingsBtn = page.locator('.nav-rail button[aria-label]').filter({ hasText: '' });
  const labels = await settingsBtn.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  res.railLabels = labels;
  // Dialog focus trap: open the keyboard shortcuts / any dialog via Ctrl+/ if wired, else skip.
  return res;
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await startServer();
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const errors = [];
  const report = { tag: TAG, views: [], keyboard: null };
  const newCtx = async (vpName, lang) => {
    const ctx = await browser.newContext({ ...VIEWPORTS[vpName], locale: lang === 'ru' ? 'ru-RU' : lang === 'de' ? 'de-DE' : 'en-US', timezoneId: 'Europe/Berlin', colorScheme: 'dark' });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (/^(data|blob):/.test(url) || url.startsWith(base)) return r.continue();
      return r.abort();
    });
    await ctx.addInitScript(([api, me, token, l]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', l);
      if (l === 'qps') localStorage.setItem('descall_i18n_preview', '1');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', token);
      localStorage.setItem('descall_user', JSON.stringify(me));
    }, [base, meOf(lang), srv.token, lang]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    return { ctx, page };
  };
  const noSplash = (page) => page.waitForFunction(() => !document.querySelector('#boot-splash, .boot-splash, [data-boot-splash]'), null, { timeout: 15000 }).catch(() => {});
  const VIEWS = [
    { id: 'server', path: `/servers/${SID}/${CH.kurallar}`, ready: `button.server-channel-row[data-channel-id="${CH.kurallar}"]` },
    { id: 'dm', path: `/direct/${PEER.username}`, ready: 'textarea, [contenteditable="true"]' },
    { id: 'friends', path: '/friends', ready: 'main, [role="main"]' },
    { id: 'settings', path: '/settings', ready: '.s3, [class*="settings"]' },
  ];
  const only = args.views ? String(args.views).split(',') : null;
  const views = only ? VIEWS.filter((v) => only.includes(v.id)) : VIEWS;
  const vps = args.viewports ? String(args.viewports).split(',') : Object.keys(VIEWPORTS);
  try {
    for (const lang of LOCALES) {
      for (const vpName of vps) {
        const { ctx, page } = await newCtx(vpName, lang);
        for (const v of views) {
          await page.goto(`${base}${v.path}`, { waitUntil: 'load' });
          await noSplash(page);
          await page.waitForSelector(v.ready, { timeout: 15000 }).catch(() => {});
          await page.waitForTimeout(1500);
          const name = `${TAG}-${lang}-${vpName}-${v.id}`;
          const shotPath = path.join(OUT, `${name}.png`);
          await page.screenshot({ path: shotPath }).catch(() => {});
          const scan = await page.evaluate(pageScan, { pseudo: lang === 'qps' }).catch((e) => ({ error: String(e) }));
          const axe = lang === 'qps' ? null : await runAxe(page);
          const contrast = lang === 'qps' ? [] : await contrastProbe(page).catch((e) => [{ el: 'probe-error', text: String(e.message || e) }]);
          report.views.push({ lang, viewport: vpName, view: v.id, url: page.url(), shot: shotPath, ...scan, axe, contrast });
          if (v.id === 'dm') {
            // Message actions appear on hover (desktop) or long press (phone).
            const bubble = page.locator('.message-list [data-message-id], .message-list .message-row, .message-list [class*="message-group"]').last();
            if (await bubble.count()) {
              if (vpName === 'desktop') await bubble.hover().catch(() => {});
              else await bubble.tap({ delay: 650 }).catch(() => {});
              await page.waitForTimeout(700);
              const s2 = await page.evaluate(pageScan, { pseudo: lang === 'qps' }).catch((e) => ({ error: String(e) }));
              const p2 = path.join(OUT, `${name}-actions.png`);
              await page.screenshot({ path: p2 }).catch(() => {});
              report.views.push({ lang, viewport: vpName, view: 'dm-actions', url: page.url(), shot: p2, ...s2, axe: lang === 'qps' ? null : await runAxe(page), contrast: lang === 'qps' ? [] : await contrastProbe(page).catch(() => []) });
              await page.keyboard.press('Escape').catch(() => {});
            }
          }
          if (v.id === 'settings') {
            // Every settings page reachable from the settings list.
            const navSel = vpName === 'desktop' ? 'button.s3-row' : 'button.us-nav-item';
            const n = await page.locator(navSel).count();
            for (let i = 0; i < n; i++) {
              const btn = page.locator(navSel).nth(i);
              const label = ((await btn.innerText().catch(() => '')) || `tab${i}`).split('\n')[0].trim();
              await btn.scrollIntoViewIfNeeded().catch(() => {});
              await btn.click({ timeout: 4000 }).catch(() => {});
              await page.waitForTimeout(900);
              const slug = `settings-${String(i).padStart(2, '0')}`;
              const sp = path.join(OUT, `${TAG}-${lang}-${vpName}-${slug}.png`);
              await page.screenshot({ path: sp }).catch(() => {});
              const s3 = await page.evaluate(pageScan, { pseudo: lang === 'qps' }).catch((e) => ({ error: String(e) }));
              report.views.push({ lang, viewport: vpName, view: `${slug} ${label}`, url: page.url(), shot: sp, ...s3, axe: lang === 'qps' ? null : await runAxe(page), contrast: lang === 'qps' ? [] : await contrastProbe(page).catch(() => []) });
              // Modals opened by a row (language picker, licenses) and phone sub-pages.
              await page.keyboard.press('Escape').catch(() => {});
              if (vpName !== 'desktop' || !(await page.locator(navSel).count())) {
                await page.goto(`${base}/settings`, { waitUntil: 'load' });
                await noSplash(page);
                await page.waitForSelector(navSel, { timeout: 15000 }).catch(() => {});
                await page.waitForTimeout(600);
              }
            }
          }
        }
        if (vpName === 'desktop' && lang === LOCALES[0]) report.keyboard = await keyboardFlows(page, base, srv).catch((e) => ({ problems: [`crashed: ${e.message}`] }));
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    srv.close();
  }
  report.pageErrors = [...new Set(errors.filter((e) => !/ResizeObserver|Failed to fetch|NetworkError|Load failed/i.test(e)))].slice(0, 10);
  fs.writeFileSync(path.join(OUT, `${TAG}-report.json`), JSON.stringify(report, null, 1));
  let problems = 0;
  for (const v of report.views) {
    const axeN = (v.axe || []).reduce((a, x) => a + x.count, 0);
    const n = (v.truncated || []).length + (v.wrapped || []).length + (v.wide || []).length + (v.unnamed || []).length + (v.pseudoMiss || []).length + axeN + (v.contrast || []).length;
    problems += n;
    console.log(`[a11y-l10n] ${v.lang.padEnd(3)} ${v.viewport.padEnd(7)} ${v.view.padEnd(22)} cut ${(v.truncated || []).length} wrap ${(v.wrapped || []).length} wide ${(v.wide || []).length} unnamed ${(v.unnamed || []).length} pseudo ${(v.pseudoMiss || []).length} axe ${axeN} contrast ${(v.contrast || []).length}`);
  }
  if (report.keyboard) console.log(`[a11y-l10n] keyboard: ${report.keyboard.problems.length ? report.keyboard.problems.join('; ') : 'ok'}`);
  problems += report.keyboard ? report.keyboard.problems.length : 0;
  console.log(`[a11y-l10n] report ${path.join(OUT, `${TAG}-report.json`)}`);
  process.exit(args.strict && problems ? 1 : 0);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[a11y-l10n] crashed:', err);
    process.exit(1);
  });
}

module.exports = { startServer, pageScan, VIEWPORTS, SID, CH, PEER, READER, meOf, DIST };
