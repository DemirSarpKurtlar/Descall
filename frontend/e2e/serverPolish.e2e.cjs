'use strict';

/**
 * Server and voice UI polish (Nov 2026) in the real built app, desktop 1440x900 and
 * iPhone 390x844. The API side is the real backend routes/servers.js on the in-memory
 * fake database (same setup as serverL10n.e2e.cjs); the socket sends synthetic voice
 * states. Every non-127.0.0.1 URL is aborted. Synthetic users only.
 *
 * Desktop:
 *   1. channel list: a member sharing the screen shows the LIVE pill ("Canlı"), a camera
 *      icon for camera on; a plain unread channel is marked unread without a number and read out in Turkish ("okunmamış mesaj var")
 *   2. member list: the hoisted role group reads "Moderatör, 2"
 *   3. member menu: two group dividers; Kick asks for an optional reason with a danger
 *      button and sends the reason with the request
 *   4. audit log: every row has a Turkish label (no raw ACTION_KEY), targets by name
 *      (#ekip-sohbet, Moderatör, Ece), a deleted account reads "Silinmiş kullanıcı"
 * iPhone:
 *   5. voice room: the "In voice" pill is not under the floating header, and on every
 *      tile the avatar ends above the name pill
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/serverPolish.e2e.cjs [--dist=dist-e2e] [--out=/tmp/descall-server-polish-e2e] [--port=5361]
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
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-server-polish-e2e');
const PORT = Number(args.port || 5361);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const backend = path.join(__dirname, '../backend');
const { createFakeSupabase } = require(path.join(backend, 'test/fakeSupabase.cjs'));
const live = require(path.join(backend, 'test/fixtures/descallCommunityLive.cjs'));
const pushPath = require.resolve(path.join(backend, 'lib/webPush'));
require.cache[pushPath] = { id: pushPath, filename: pushPath, loaded: true, exports: new Proxy({}, { get: () => async () => ({ ok: true }) }) };
const P = require(path.join(backend, 'lib/serverPermissions'));
const big = (b) => P.toPgBigint(b);

const SID = live.SERVER.id;
const NOW = '2026-11-28T17:00:00.000Z';
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OWNER = { id: live.SERVER.owner_id, username: 'demir', display_name: 'Demir' };
const NAMES = ['Ayşe Kaya', 'Mert', 'Zeynep', 'Can Yıldız', 'Elif', 'Burak', 'Deniz', 'Ece'];
const USERS = NAMES.map((n, i) => ({ id: uid(300 + i), username: `u${i}`, display_name: n }));
const ALL = [OWNER, ...USERS];
const EVERYONE = `${SID}-everyone`;
const CHN = Object.fromEntries(live.CHANNELS.map((c) => [c.name, c.id]));
const R_MOD = 'r-mod';

const fake = createFakeSupabase({
  users: ALL.map((u) => ({ ...u, avatar_url: null, active_sessions: [{ id: `s-${u.id}` }] })),
  servers: [{ ...live.SERVER, icon_url: null, community_enabled: false, verification_level: 'none', created_at: NOW, updated_at: NOW }],
  server_members: ALL.map((u) => ({ server_id: SID, user_id: u.id, joined_at: NOW, list_position: 0, nickname: null })),
  server_roles: [
    { id: EVERYONE, server_id: SID, name: '@everyone', is_everyone: true, position: 0, permissions: big(P.EVERYONE_DEFAULT), color: 0 },
    { id: R_MOD, server_id: SID, name: 'Moderatör', color: 0xf25f5c, position: 1, permissions: big(P.Permissions.KICK_MEMBERS | P.EVERYONE_DEFAULT), is_everyone: false, hoist: true, mentionable: true, created_at: NOW },
  ],
  server_member_roles: [USERS[0], USERS[1]].map((u) => ({ server_id: SID, user_id: u.id, role_id: R_MOD })),
  server_channels: live.CHANNELS.map((c) => ({ ...c, slowmode_seconds: 0, nsfw: false, created_at: NOW })),
  server_channel_overrides: [],
  server_messages: live.MESSAGES.map((m) => ({ ...m, reply_to: null, pinned_by: null, system_kind: null, system_meta: null })),
  server_message_reactions: [],
  server_channel_reads: [{ user_id: OWNER.id, channel_id: CHN.oyun, unread_count: 3 }],
  server_channel_mutes: [],
  server_invites: [],
  server_bans: [],
  server_audit_logs: [
    { id: 'al1', server_id: SID, actor_id: OWNER.id, action: 'MEMBER_BAN', target_type: 'member', target_id: uid(399), changes: {}, reason: 'Spam', created_at: NOW },
    { id: 'al2', server_id: SID, actor_id: OWNER.id, action: 'ROLE_UPDATE', target_type: 'role', target_id: R_MOD, changes: { color: 1 }, reason: null, created_at: '2026-11-28T15:00:00.000Z' },
    { id: 'al3', server_id: SID, actor_id: OWNER.id, action: 'CHANNEL_OVERRIDE_SET', target_type: 'channel', target_id: CHN['ekip-sohbet'], changes: { targetType: 'role', targetId: EVERYONE }, reason: null, created_at: '2026-11-27T11:00:00.000Z' },
    { id: 'al4', server_id: SID, actor_id: USERS[1].id, action: 'MEMBER_TIMEOUT', target_type: 'member', target_id: USERS[7].id, changes: {}, reason: 'Flood', created_at: '2026-11-27T10:00:00.000Z' },
    { id: 'al5', server_id: SID, actor_id: OWNER.id, action: 'ROLE_REORDER', target_type: 'server', target_id: SID, changes: {}, reason: null, created_at: '2026-11-26T10:00:00.000Z' },
  ],
  server_content_l10n: [],
  server_content_translations: [],
  admin_audit: [],
});
const supabasePath = require.resolve(path.join(backend, 'db/supabase'));
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
const API_RE = /^\/(api|auth|friends|groups|servers|calls|media|dm|reports|reactions|admin|health|maintenance|users|notifications|activity|analytics|store|shop|push|me|settings|blocks|presence)(\/|$)/;
const meOf = (u) => ({ id: u.id, username: u.username, displayName: u.display_name, display_name: u.display_name, birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online' });
const kicks = [];

async function startServer() {
  const express = require(require.resolve('express', { paths: [backend] }));
  const { Server } = require(require.resolve('socket.io', { paths: [backend] }));
  const { signToken } = require(path.join(backend, 'config/jwt'));
  const app = express();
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
  app.get(['/auth/me', '/api/auth/me'], (_req, res) => res.json({ user: meOf(OWNER) }));
  app.delete('/api/servers/:id/members/:userId', (req, _res, next) => { kicks.push({ userId: req.params.userId, reason: req.body?.reason ?? null }); next(); });
  app.use('/api/servers', require(path.join(backend, 'routes/servers')));
  app.use((req, res, next) => {
    const accept = String(req.headers.accept || '');
    if (!API_RE.test(req.path) || accept.startsWith('text/html')) return next();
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
  const vm = (u, extra = {}) => ({ id: u.id, username: u.username, displayName: u.display_name, avatarUrl: null, muted: false, deafened: false, ...extra });
  const states = [{ channelId: CHN.Lobi, memberCount: 4, members: [vm(USERS[0]), vm(USERS[1], { muted: true, cameraOn: true }), vm(USERS[2], { deafened: true }), vm(USERS[3], { isScreenSharing: true })] }];
  sio.on('connection', (socket) => {
    socket.emit('connected', { user: meOf(OWNER), message: 'ok' });
    socket.emit('friend:list', []);
    socket.emit('friend:requests', []);
    socket.emit('users:update', ALL.map((u) => ({ id: u.id, username: u.username, displayName: u.display_name, status: 'online' })));
    const send = () => socket.emit('server:voice:states', { serverId: SID, states });
    setTimeout(send, 300);
    setTimeout(send, 2500);
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  return { port: server.address().port, token: signToken({ id: OWNER.id, username: OWNER.username, sid: `s-${OWNER.id}` }), close: () => { sio.close(); server.close(); } };
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await startServer();
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const errors = [];
  const expect = (cond, msg) => { if (!cond) fails.push(msg); };

  const newCtx = async (opts) => {
    const ctx = await browser.newContext({ ...opts, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark' });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (/^(data|blob):/.test(url) || url.startsWith(base)) return r.continue();
      return r.abort();
    });
    await ctx.addInitScript(([api, me, token]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', token);
      localStorage.setItem('descall_user', JSON.stringify(me));
    }, [base, meOf(OWNER), srv.token]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    return { ctx, page };
  };
  const noSplash = (page) => page.waitForFunction(() => !document.querySelector('#boot-splash, .boot-splash, [data-boot-splash]'), null, { timeout: 12000 }).catch(() => {});
  const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) }).catch(() => {});

  try {
    // ---------------- desktop ----------------
    {
      const { ctx, page } = await newCtx({ viewport: { width: 1440, height: 900 } });
      await page.goto(`${base}/servers/${SID}/${CHN.genel}`, { waitUntil: 'load' });
      await noSplash(page);
      const liveOk = await page.locator('.server-voice-user-live').first().waitFor({ timeout: 20000 }).then(() => true, () => false);
      expect(liveOk, '1: no LIVE pill on the screen-sharing voice member');
      if (liveOk) {
        const row = page.locator('.server-voice-user').filter({ has: page.locator('.server-voice-user-live') }).first();
        expect((await row.innerText()).includes('Can Yıldız'), `1: LIVE pill on "${await row.innerText()}"`);
        expect((await page.locator('.server-voice-user-live').first().textContent()).trim() === 'Canlı', '1: LIVE pill text is not Turkish');
        const camRows = await page.locator('.server-voice-user').filter({ has: page.locator('.server-voice-user-cam') }).allInnerTexts();
        expect(camRows.length === 1 && camRows[0].includes('Mert'), `1: camera icon rows ${JSON.stringify(camRows)}`);
      }
      // 4.7.0 (Discord rules, AGENTS.md "Server indicators"): plain unread = bold row + white
      // pill, no number (red counts are mentions only); the row reads "okunmamış mesaj var".
      const oyunRow = page.locator(`.server-channel-row[data-channel-id="${CHN.oyun}"]`).first();
      const unreadWrap = await page.locator(`.server-channel-row-wrap.has-unread .server-channel-row[data-channel-id="${CHN.oyun}"]`).count();
      expect(unreadWrap === 1, `1: unread channel row not marked has-unread (${unreadWrap})`);
      const badgeCount = await oyunRow.locator('.server-unread-badge').count();
      expect(badgeCount === 0, `1: plain unread shows a number badge (${badgeCount}); red counts are mentions only`);
      const srText = ((await oyunRow.locator('.a11y-sr').first().textContent().catch(() => '')) || '').trim();
      expect(srText.includes('okunmamış mesaj var'), `1: unread row read out as ${JSON.stringify(srText)}`);
      await shot(page, 'desktop-1-channel-list');

      // 2. member list
      await page.locator('.header-right button[aria-label="Üyeler"]').first().click();
      const head = page.locator('aside.server-members-panel .members-section-label').first();
      await head.waitFor({ timeout: 10000 }).catch(() => {});
      const headText = (await head.innerText().catch(() => '')).trim();
      expect(/^moderatör, 2$/i.test(headText), `2: hoisted role header "${headText}"`);

      // 3. member menu + kick with a reason
      const mert = page.locator('aside.server-members-panel .server-member-row, aside.server-members-panel [class*="member-row"]').filter({ hasText: 'Mert' }).first();
      await mert.click({ button: 'right' });
      const menu = page.locator('.server-member-menu');
      const menuOk = await menu.waitFor({ timeout: 5000 }).then(() => true, () => false);
      expect(menuOk, '3: member menu did not open');
      if (menuOk) {
        expect(await menu.locator('.server-dropdown-divider').count() === 2, `3: ${await menu.locator('.server-dropdown-divider').count()} dividers in the member menu`);
        await shot(page, 'desktop-3-member-menu');
        await menu.locator('.server-dropdown-item.danger').filter({ hasText: /^\s*At\s*$/ }).first().click();
        const input = page.locator('#g-alert-input');
        const promptOk = await input.waitFor({ timeout: 5000 }).then(() => true, () => false);
        expect(promptOk, '3: kick did not ask for a reason');
        if (promptOk) {
          expect(await page.locator('.g-alert-btn.is-danger').count() === 1, '3: kick confirm is not a danger button');
          await input.fill('Kurallara uymadı');
          await shot(page, 'desktop-3-kick-reason');
          await page.locator('.g-alert-btn.is-danger').click();
          await page.waitForTimeout(1200);
          const k = kicks.find((x) => x.userId === USERS[1].id);
          expect(k && k.reason === 'Kurallara uymadı', `3: kick request ${JSON.stringify(kicks)}`);
        }
      }

      // 4. audit log
      await page.keyboard.press('Escape').catch(() => {});
      await page.locator('.g-server-menu-btn').first().click();
      // Server menu v2: the audit log lives in Server Settings (left menu, Moderasyon group).
      await page.locator('.smv2-menu [data-ctxm-id="settings"]').first().click({ timeout: 5000 });
      await page.locator('.smv2-desk [data-smv2-page="au"]').first().click({ timeout: 5000 });
      const rows = page.locator('.server-audit-row');
      await rows.first().waitFor({ timeout: 10000 }).catch(() => {});
      const texts = (await rows.allInnerTexts()).map((x) => x.replace(/\s+/g, ' '));
      expect(texts.length >= 5, `4: ${texts.length} audit rows`);
      expect(!texts.some((x) => /\b[A-Z]+_[A-Z_]+\b/.test(x)), `4: raw action key in ${JSON.stringify(texts)}`);
      for (const want of ['Kanal izinleri değişti', '#ekip-sohbet', 'Üye susturuldu', 'Ece', 'Rollerin sırası değişti', 'Moderatör', 'Silinmiş kullanıcı']) {
        expect(texts.some((x) => x.includes(want)), `4: no "${want}" in ${JSON.stringify(texts)}`);
      }
      const box = async (sel) => page.locator(sel).first().boundingBox();
      const [sel, search] = [await box('.server-audit-filter select'), await box('.server-audit-search')];
      expect(sel && search && Math.abs(sel.height - search.height) <= 2, `4: filter ${sel?.height} vs search ${search?.height}`);
      await shot(page, 'desktop-4-audit');
      await ctx.close();
    }

    // ---------------- iPhone ----------------
    {
      const { ctx, page } = await newCtx({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA });
      await page.goto(`${base}/servers/${SID}/${CHN.Lobi}`, { waitUntil: 'load' });
      await noSplash(page);
      const tilesOk = await page.locator('.server-voice-tile').nth(3).waitFor({ timeout: 20000 }).then(() => true, () => false);
      expect(tilesOk, '5: four voice tiles did not render');
      await page.waitForTimeout(800);
      const geo = await page.evaluate(() => {
        const pill = document.querySelector('.server-voice-count-pill');
        let pillVisible = false;
        if (pill) {
          const r = pill.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          pillVisible = Boolean(hit && pill.contains(hit));
        }
        // The top-edge frost ignores pointers, so hit-testing alone cannot see it: compare stacking too.
        const edge = document.querySelector('.g-edge-conv');
        const head = document.querySelector('.server-voice-room-head');
        if (edge && head && pillVisible) {
          const z = (el) => Number(getComputedStyle(el).zIndex) || 0;
          const er = edge.getBoundingClientRect();
          const pr = pill.getBoundingClientRect();
          if (pr.top < er.bottom && z(head) <= z(edge)) pillVisible = false;
        }
        const header = document.querySelector('.panel-header');
        const overlap = pill && header ? pill.getBoundingClientRect().top < header.getBoundingClientRect().bottom : null;
        const tiles = [...document.querySelectorAll('.server-voice-tile')].map((t) => {
          const a = t.querySelector('.ui-avatar');
          const m = t.querySelector('.server-voice-tile-meta');
          return a && m ? Math.round(m.getBoundingClientRect().top - a.getBoundingClientRect().bottom) : null;
        });
        return { hasPill: Boolean(pill), pillVisible, overlap, tiles };
      });
      expect(geo.hasPill && geo.pillVisible && geo.overlap === false, `5: voice count pill hidden ${JSON.stringify(geo)}`);
      expect(geo.tiles.length >= 4 && geo.tiles.every((g) => g != null && g >= 6), `5: avatar to name pill gaps ${JSON.stringify(geo.tiles)}`);
      await shot(page, 'iphone-5-voice-room');
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  const relevant = errors.filter((e) => !/ResizeObserver|AbortError|Failed to fetch|NetworkError|Load failed/i.test(e));
  if (relevant.length) fails.push(`page errors: ${relevant.join(' | ')}`);
  if (fails.length) {
    console.error(`serverPolish e2e FAILED (${fails.length})\n - ${fails.join('\n - ')}\nshots: ${OUT}`);
    process.exit(1);
  }
  console.log(`serverPolish e2e ok (desktop + iPhone), shots: ${OUT}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
