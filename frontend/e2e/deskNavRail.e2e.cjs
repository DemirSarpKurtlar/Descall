'use strict';

/**
 * New desktop navigation, draft A (docs/design/desktop-nav/draft-a.*): the server rail and the
 * open server's column in the real built app against the local mock backend
 * (perf/mockBackend.cjs). Every other URL is aborted, so nothing leaves the machine.
 *
 * Desktop web 1440x900 with localStorage "descall:desknav" = "1", dark and light, and the
 * Tauri desktop app (window.electronAPI stand-in with isTauri, no override), dark and light:
 *   1. the rail sits on the far left: Descall home, divider, servers + a folder, +, Keşfet;
 *      the old NavigationRail is gone (only its status picker stays mounted)
 *   2. the open server's column: banner, name + chevron, "N çevrimiçi" / "N seste" chips,
 *      Etkinlikler with "1 bugün", sections, 34 px channel rows, voice members, CANLI
 *   3. the active server tile has the brand ring + 36 px pill; a mention on another server
 *      draws the red badge on its tile; a mention on a channel of the open server draws the
 *      red badge on its row and the unread pill; opening that channel clears both
 *   4. the name opens the server menu under the header (server menu v2)
 *   5. right click on a server tile = the server menu, on the folder = the folder menu;
 *      the folder opens and closes inline (remembered on this device)
 *   6. clicking another server opens its column; the home tile closes the column
 *   7. desktop app: nothing clickable under the 40 px title bar
 *   8. touch (tablet): a long press on a tile opens the server menu, no hover sticks
 *   9. "descall:desknav" = "0": the old NavigationRail renders, no rail
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   (the build talks to the port it was built with: pass the same --port)
 *   node e2e/deskNavRail.e2e.cjs [--dist=dist-e2e] [--out=/tmp/desk-nav-rail-e2e] [--shots=../docs/design/desktop-nav]
 * `--shots` also copies the reference screens as built-rail-*.png.
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-desk-nav-rail-e2e');
const SHOTS = args.shots ? path.resolve(args.shots) : null;
const PORT = Number(args.port || 5361);

/* ── Data: the draft's servers ── */
const base = mock.SERVERS[1];
const perms = { myPermissions: base.myPermissions, roles: base.roles, ownerId: mock.ME.id, isOwner: true, notificationLevel: 'all' };
const ch = (sid, id, name, type, position, parentId) => ({ id: `${sid}-${id}`, serverId: sid, name, type, position, parentId: parentId ? `${sid}-${parentId}` : null, topic: null, slowmodeSeconds: 0, nsfw: false });
const KAMP_ID = 's-kamp';
const KAMP = {
  id: KAMP_ID, name: 'Kamp Ateşi', iconUrl: null, memberCount: 64, listPosition: 1, ...perms,
  channels: [
    ch(KAMP_ID, 'c-info', 'Bilgi', 'category', 0),
    ch(KAMP_ID, 'duyurular', 'duyurular', 'announcement', 0, 'c-info'),
    ch(KAMP_ID, 'kurallar', 'kurallar', 'text', 1, 'c-info'),
    ch(KAMP_ID, 'c-chat', 'Sohbet', 'category', 1),
    ch(KAMP_ID, 'genel', 'genel', 'text', 0, 'c-chat'),
    ch(KAMP_ID, 'kamp-plani', 'kamp-planı', 'text', 1, 'c-chat'),
    ch(KAMP_ID, 'fotograflar', 'fotoğraflar', 'text', 2, 'c-chat'),
    ch(KAMP_ID, 'yemek', 'yemek-listesi', 'text', 3, 'c-chat'),
    ch(KAMP_ID, 'c-voice', 'Ses kanalları', 'category', 2),
    ch(KAMP_ID, 'ates', 'Ateş Başı', 'voice', 0, 'c-voice'),
    ch(KAMP_ID, 'muzik', 'Müzik köşesi', 'voice', 1, 'c-voice'),
  ],
};
const simple = (id, name, listPosition, folderId = null) => ({
  id, name, iconUrl: null, memberCount: 20 + listPosition, listPosition, folderId, ...perms,
  channels: [ch(id, 'cat', 'Sohbet', 'category', 0), ch(id, 'genel', 'genel', 'text', 0, 'cat'), ch(id, 'ses', 'Ses', 'voice', 1, 'cat')],
});
const FOLDER = { id: 'f-oyun', name: 'Oyun', position: 0 };
const SERVERS = [
  simple('s-topluluk', 'Descall Topluluk', 0),
  KAMP,
  simple('s-mc', 'Minecraft', 2, FOLDER.id),
  simple('s-ns', 'Nişancı', 3, FOLDER.id),
  simple('s-mo', 'Mobil Oyun', 4, FOLDER.id),
  simple('s-kod', 'Kod Kulübü', 5),
  simple('s-dk', 'Ders Kampı', 6),
  simple('s-mu', 'Müzik', 7),
];
const GENEL = `${KAMP_ID}-genel`;
const PLAN = `${KAMP_ID}-kamp-plani`;
const YEMEK = `${KAMP_ID}-yemek`;
const ATES = `${KAMP_ID}-ates`;
const MUZIK = `${KAMP_ID}-muzik`;
const ONLINE = mock.FRIENDS.filter((f, i) => i % 3 !== 2).slice(0, 37); // users:update says online / idle
const MEMBERS = [{ userId: mock.ME.id }, ...mock.FRIENDS.slice(0, 63).map((f) => ({ userId: f.id, username: f.username }))];
const face = (f, extra = {}) => ({ id: f.id, username: f.username, displayName: f.displayName, avatarUrl: null, muted: false, deafened: false, ...extra });
const VOICE_STATES = [
  { channelId: ATES, members: [face(mock.FRIENDS[10]), face(mock.FRIENDS[12], { isScreenSharing: true }), face(mock.FRIENDS[14])] },
  { channelId: MUZIK, members: [face(mock.FRIENDS[3]), face(mock.FRIENDS[4], { muted: true })] },
];
const MIN = 60000;
const now = Date.now();
// The page runs in Europe/Istanbul (UTC+3, no DST): "bugün" is the Istanbul day, not the runner's.
const IST = 3 * 60 * MIN;
const endOfDay = Math.floor((now + IST) / (24 * 60 * MIN)) * (24 * 60 * MIN) + 24 * 60 * MIN - IST - MIN;
const evStart = Math.max(now + 2 * MIN, Math.min(now + 40 * MIN, endOfDay - MIN));
const EVENTS = [{
  id: '00000000-0000-4000-8000-00000000e001', serverId: KAMP_ID, title: 'Gitar gecesi', description: '', locationKind: 'voice', channelId: ATES,
  channel: { id: ATES, name: 'Ateş Başı', type: 'voice' }, coverPreset: 'music', coverUrl: null, startsAt: new Date(evStart).toISOString(),
  endsAt: new Date(evStart + 90 * MIN).toISOString(), tz: 'Europe/Istanbul', repeat: 'none', status: 'scheduled',
  occurrence: { start: new Date(evStart).toISOString(), end: new Date(evStart + 90 * MIN).toISOString(), open: false },
  interestedCount: 6, interested: false, faces: [], friendsInterested: 0, creator: face(mock.FRIENDS[1]), canEdit: true,
}];

function extraApi(p) {
  if (/\/api\/servers\/my$/.test(p)) return { servers: SERVERS, ownedCount: 3, maxOwned: 100 };
  if (/\/api\/servers\/me\/folders$/.test(p)) return { folders: [FOLDER] };
  let m = p.match(/^\/api\/servers\/([^/]+)\/members$/);
  if (m) return { members: m[1] === KAMP_ID ? MEMBERS : MEMBERS.slice(0, 8) };
  m = p.match(/^\/api\/servers\/([^/]+)\/events$/);
  if (m) return { ready: true, scope: 'upcoming', events: m[1] === KAMP_ID ? EVENTS : [], counts: { upcoming: 1, interested: 0, past: 0 }, can: { create: true, manage: true }, channels: [] };
  m = p.match(/^\/api\/servers\/([^/]+)$/);
  if (m) { const s = SERVERS.find((x) => x.id === m[1]); if (s) return { server: s }; }
  return undefined;
}

function onSocket(socket) {
  socket.on('server:voice:subscribe', ({ serverId } = {}) => {
    if (serverId === KAMP_ID) socket.emit('server:voice:states', { serverId, states: VOICE_STATES });
  });
  socket.emit('users:update', [mock.sender(mock.ME), ...ONLINE.map(mock.sender)].map((u) => ({ ...u, status: 'online' })));
}

/** window.electronAPI stand-in for the Tauri desktop app (Windows). */
function installTauriBridge() {
  const b = { isElectron: true, isTauri: true, platform: 'win32', zoom: { get: () => 1, set() {} }, getPrefersReducedTransparency: () => false, scanProcesses: () => Promise.resolve([]) };
  window.electronAPI = new Proxy(b, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k !== 'string') return undefined;
      if (/^on[A-Z]/.test(k)) return () => () => {};
      return () => Promise.resolve(null);
    },
  });
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi, onSocket });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const errors = [];
  const shots = [];

  const newCtx = async ({ theme = 'dark', desknav = '1', app = false, touch = false } = {}) => {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme,
      permissions: ['notifications'],
      ...(touch ? { hasTouch: true } : {}),
    });
    await ctx.route('**/*', async (r) => {
      const url = r.request().url();
      if (/^(data|blob):/.test(url) || url.startsWith(baseUrl)) return r.continue();
      // The desktop app always talks to the production API (config/api.js): answer it from
      // the mock (Socket.IO falls back to long polling, which goes through here too).
      const u = new URL(url);
      if (app && /^(des-call\.onrender\.com|pc\.descall\.com)$/.test(u.hostname)) {
        try {
          const res = await r.fetch({ url: `${baseUrl}${u.pathname}${u.search}` });
          return r.fulfill({ response: res });
        } catch {
          return r.abort();
        }
      }
      return r.abort();
    });
    if (app) {
      await ctx.routeWebSocket(/^wss?:\/\//, (ws) => ws.close());
      await ctx.addInitScript(installTauriBridge);
    }
    await ctx.addInitScript(([api, me, dn, th]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      localStorage.setItem('descall:glass-desktop', '1');
      localStorage.setItem('descall:glass-desktop-lite', '0');
      if (dn) localStorage.setItem('descall:desknav', dn);
      else localStorage.removeItem('descall:desknav');
      if (!sessionStorage.getItem('dnav-e2e-boot')) {
        sessionStorage.setItem('dnav-e2e-boot', '1');
        localStorage.removeItem('descall:desknav:folders-open');
      }
      localStorage.setItem('descall_theme', th);
    }, [baseUrl, mock.ME, desknav, theme]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    return { ctx, page };
  };
  const setTheme = (page, theme) => page.evaluate((t) => {
    const r = document.documentElement;
    r.setAttribute('data-theme', t);
    r.classList.toggle('theme-light', t === 'light');
    r.setAttribute('data-palette', t);
  }, theme);
  const noSplash = (page) => page.waitForFunction(() => !document.querySelector('#boot-splash, .boot-splash, [data-boot-splash]'), null, { timeout: 15000 }).catch(() => {});
  const shot = async (page, name, ref) => {
    await page.mouse.move(1430, 890).catch(() => {});
    await page.waitForTimeout(250);
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file }).catch(() => {});
    shots.push(file);
    if (SHOTS && ref) fs.copyFileSync(file, path.join(SHOTS, `built-rail-${ref}.png`));
  };
  const check = (ok, label) => { if (!ok) fails.push(label); };
  const visible = (loc, timeout = 8000) => loc.first().waitFor({ state: 'visible', timeout }).then(() => true, () => false);
  const tile = (page, sid) => page.locator(`[data-testid="dnav-rail"] .dnav-server-tile[data-server-id="${sid}"]`);
  const slot = (page, sid) => page.locator(`[data-testid="dnav-rail"] .dnav-ri:has(> .dnav-server-tile[data-server-id="${sid}"])`);
  const emitAll = (event, payload) => { for (const s of mock.state.sockets) s.emit(event, payload); };
  const mention = (serverId, channelId, n) => emitAll('mention:received', {
    serverId, channelId, messageId: `m-${serverId}-${channelId}-${n}`, from: mock.sender(mock.FRIENDS[1]), fromId: mock.FRIENDS[1].id,
    text: '@demir bak', serverName: 'x', channelName: 'y',
  });

  const openKamp = async (page, label, channelId = GENEL) => {
    await page.goto(`${baseUrl}/servers/${KAMP_ID}/${channelId}`, { waitUntil: 'load' });
    const ok = await visible(page.locator('[data-testid="dnav-server"]'), 25000);
    check(ok, `${label}: the server column did not render (url ${page.url()})`);
    await noSplash(page);
    await page.waitForTimeout(900);
    return ok;
  };

  try {
    /* ── Desktop web (override) and the Tauri app, dark and light ── */
    for (const app of [false, true]) {
      for (const theme of ['dark', 'light']) {
        const tag = `${app ? 'app' : 'web'}-${theme}`;
        const { ctx, page } = await newCtx({ theme, app, desknav: app ? '' : '1' });
        if (!(await openKamp(page, tag))) { await ctx.close(); continue; }
        await setTheme(page, theme);

        // 1. rail on the far left, old rail gone
        const rail = await page.locator('[data-testid="dnav-rail"]').boundingBox();
        check(rail && rail.x < 24 && rail.width >= 70 && rail.width <= 74, `${tag} 1: rail box ${JSON.stringify(rail)}`);
        check(await page.locator('[data-testid="dnav-home"]').count() === 1, `${tag} 1: no home tile`);
        check(await page.locator('[data-testid="dnav-rail"] .dnav-server-tile').count() === SERVERS.length - 3, `${tag} 1: loose server tiles ${await page.locator('[data-testid="dnav-rail"] .dnav-server-tile').count()}`);
        check(await page.locator(`[data-testid="dnav-rail"] .dnav-fold-group[data-folder-id="${FOLDER.id}"]`).count() === 1, `${tag} 1: no folder tile`);
        check(await page.locator('[data-testid="dnav-add"]').count() === 1 && await page.locator('[data-testid="dnav-discover"]').count() === 1, `${tag} 1: + or Keşfet missing`);
        const oldRail = await page.locator('.nav-rail').evaluateAll((els) => els.filter((e) => e.offsetParent !== null && e.getBoundingClientRect().width > 0).length);
        check(oldRail === 0, `${tag} 1: the old NavigationRail is still visible (${oldRail})`);
        // order: home, divider, servers in their own order
        const order = await page.locator('[data-testid="dnav-rail-scroll"] > .dnav-ri > .dnav-server-tile, [data-testid="dnav-rail-scroll"] > .dnav-fold-group').evaluateAll((els) => els.map((e) => e.getAttribute('data-server-id') || `f:${e.getAttribute('data-folder-id')}`));
        check(JSON.stringify(order) === JSON.stringify(['s-topluluk', KAMP_ID, `f:${FOLDER.id}`, 's-kod', 's-dk', 's-mu']), `${tag} 1: rail order ${JSON.stringify(order)}`);
        // tile geometry
        const tb = await tile(page, 's-topluluk').boundingBox();
        check(tb && Math.round(tb.width) === 48 && Math.round(tb.height) === 48, `${tag} 1: tile ${JSON.stringify(tb)}`);

        // 2. server column
        const col = await page.locator('[data-testid="dnav-server"]').boundingBox();
        check(col && rail && col.x > rail.x + rail.width && col.x - (rail.x + rail.width) < 16, `${tag} 2: column ${JSON.stringify(col)} not next to the rail`);
        const banner = await page.locator('[data-testid="dnav-server"] .dnav-banner').boundingBox();
        check(banner && Math.round(banner.height) === 96, `${tag} 2: banner ${JSON.stringify(banner)}`);
        check((await page.locator('[data-testid="dnav-server"] .dnav-sv-name').innerText()).trim() === 'Kamp Ateşi', `${tag} 2: header name`);
        const online = await page.locator('[data-testid="dnav-online"]').first().innerText().catch(() => '');
        check(/^\d+ çevrimiçi$/.test(online.trim()), `${tag} 2: online chip "${online}"`);
        const inVoice = await page.locator('[data-testid="dnav-invoice"]').first().innerText().catch(() => '');
        check(inVoice.trim() === '5 seste', `${tag} 2: voice chip "${inVoice}"`);
        const ev = await page.locator('[data-testid="dnav-server"] .dnav-ev-row').innerText().catch(() => '');
        check(/Etkinlikler/.test(ev) && /1 bugün/.test(ev), `${tag} 2: events row "${ev}"`);
        const secs = await page.locator('[data-testid="dnav-server"] .dnav-sec').allInnerTexts();
        check(secs.length === 3, `${tag} 2: sections ${JSON.stringify(secs)}`);
        const rowH = await page.locator(`[data-testid="dnav-server"] .dnav-chr[data-channel-id="${GENEL}"]`).boundingBox();
        check(rowH && Math.round(rowH.height) === 34, `${tag} 2: channel row ${JSON.stringify(rowH)}`);
        check(await page.locator(`[data-testid="dnav-server"] .dnav-chr.is-act[data-channel-id="${GENEL}"]`).count() === 1, `${tag} 2: genel is not active`);
        check(await page.locator('[data-testid="dnav-server"] .dnav-vu').count() === 5, `${tag} 2: voice members ${await page.locator('[data-testid="dnav-server"] .dnav-vu').count()}`);
        check(await page.locator('[data-testid="dnav-server"] .dnav-live').count() === 1, `${tag} 2: no CANLI on the sharer`);
        const cnt = await page.locator(`[data-testid="dnav-server"] .dnav-chr[data-channel-id="${ATES}"] .dnav-cnt`).innerText().catch(() => '');
        check(cnt.trim() === '3', `${tag} 2: voice count "${cnt}"`);
        check(await page.locator('[data-testid="dnav-server"] .server-shell-header, [data-testid="dnav-server"] .server-back-btn').count() === 0, `${tag} 2: old header / back button in the desk column`);

        // 3. active tile + mentions
        check(await slot(page, KAMP_ID).evaluate((e) => e.classList.contains('is-act')), `${tag} 3: Kamp tile not active`);
        const ring = await tile(page, KAMP_ID).evaluate((e) => getComputedStyle(e).boxShadow);
        check(ring && ring !== 'none' && /0px 0px 0px 2px/.test(ring), `${tag} 3: active ring missing (${ring})`);
        const pillH = await slot(page, KAMP_ID).evaluate((e) => parseFloat(getComputedStyle(e, '::before').height));
        check(Math.round(pillH) === 36, `${tag} 3: active pill ${pillH}`);
        mention('s-kod', 's-kod-genel', 1);
        mention('s-kod', 's-kod-genel', 2);
        mention('s-kod', 's-kod-genel', 2); // same message again: counted once
        mention(KAMP_ID, PLAN, 3);
        mention(KAMP_ID, PLAN, 4);
        mention(KAMP_ID, PLAN, 5);
        await page.waitForTimeout(500);
        const kodBadge = await slot(page, 's-kod').locator('.dnav-bdg').innerText().catch(() => '');
        check(kodBadge.trim() === '2', `${tag} 3: server mention badge "${kodBadge}"`);
        check(await slot(page, 's-kod').evaluate((e) => e.classList.contains('is-dot')), `${tag} 3: unread pill missing on the mentioned server`);
        const kodBdg = await slot(page, 's-kod').locator('.dnav-bdg').boundingBox();
        const kodTile = await tile(page, 's-kod').boundingBox();
        check(kodBdg && kodTile && kodBdg.y + kodBdg.height > kodTile.y + kodTile.height - 1 && kodBdg.x + kodBdg.width <= kodTile.x + kodTile.width + 12, `${tag} 3: badge not at the bottom right (${JSON.stringify(kodBdg)})`);
        const planBadge = await page.locator(`[data-testid="dnav-server"] .dnav-chr[data-channel-id="${PLAN}"] .dnav-cbdg`).innerText().catch(() => '');
        check(planBadge.trim() === '3', `${tag} 3: channel mention badge "${planBadge}"`);
        check(await page.locator(`[data-testid="dnav-server"] .dnav-chr.is-unread[data-channel-id="${PLAN}"]`).count() === 1, `${tag} 3: kamp-planı not bold / no pill`);
        await shot(page, `${tag}-server`, `${theme}-server${app ? '-app' : ''}`);
        // reading the channel clears its badge
        await page.locator(`[data-testid="dnav-server"] .dnav-chr[data-channel-id="${PLAN}"]`).click();
        await page.waitForTimeout(500);
        check(await page.locator(`[data-testid="dnav-server"] .dnav-chr[data-channel-id="${PLAN}"] .dnav-cbdg`).count() === 0, `${tag} 3: channel badge stayed after opening the channel`);
        await page.locator(`[data-testid="dnav-server"] .dnav-chr[data-channel-id="${GENEL}"]`).click();
        await page.waitForTimeout(300);

        // 4. server menu from the name
        await page.locator('[data-testid="dnav-server"] [data-testid="smv2-title"]').click();
        const menu = page.locator('.ctxm.smv2-menu').first();
        check(await visible(menu), `${tag} 4: the server name did not open the menu`);
        const head = await page.locator('[data-testid="dnav-server"] .dnav-sv-head').boundingBox();
        const mbox = await menu.boundingBox();
        check(head && mbox && mbox.y >= head.y + head.height - 2 && mbox.y <= head.y + head.height + 16, `${tag} 4: menu not under the header (${JSON.stringify(head)} / ${JSON.stringify(mbox)})`);
        if (theme === 'dark' && !app) await shot(page, `${tag}-menu`, 'dark-server-menu');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        check(await page.locator('.ctxm.smv2-menu').count() === 0, `${tag} 4: Esc did not close the menu`);

        // 5. right click: server menu, folder menu; folder opens inline
        await tile(page, 's-dk').click({ button: 'right' });
        const smenu = page.locator('.ctxm').first();
        check(await visible(smenu), `${tag} 5: right click on a tile opened no menu`);
        const sids = await page.locator('.ctxm [data-ctxm-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-ctxm-id')));
        check(sids.includes('invite') && sids.includes('leave'), `${tag} 5: server menu rows ${JSON.stringify(sids)}`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
        const fold = page.locator(`[data-testid="dnav-rail"] .dnav-fold-group[data-folder-id="${FOLDER.id}"] .dnav-fold`);
        await fold.click({ button: 'right' });
        check(await visible(page.locator('.ctxm').first()), `${tag} 5: right click on the folder opened no menu`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
        check(await page.locator('[data-testid="dnav-rail"] .dnav-server-tile[data-server-id="s-mc"]').count() === 0, `${tag} 5: folder starts open`);
        await fold.click();
        await page.waitForTimeout(250);
        check(await page.locator('[data-testid="dnav-rail"] .dnav-server-tile[data-server-id="s-mc"]').count() === 1, `${tag} 5: folder did not open`);
        check(await fold.getAttribute('aria-expanded') === 'true', `${tag} 5: folder aria-expanded`);
        const stored = await page.evaluate(() => localStorage.getItem('descall:desknav:folders-open'));
        check(/f-oyun/.test(stored || ''), `${tag} 5: open folder not remembered (${stored})`);
        if (!app) await shot(page, `${tag}-folder`, `${theme}-folder-open`);
        await fold.click();
        await page.waitForTimeout(250);
        check(await page.locator('[data-testid="dnav-rail"] .dnav-server-tile[data-server-id="s-mc"]').count() === 0, `${tag} 5: folder did not close`);

        // 6. other server, then home
        await tile(page, 's-topluluk').click();
        check(await visible(page.locator('[data-testid="dnav-server"] .dnav-sv-name:text("Descall Topluluk")')), `${tag} 6: clicking a tile did not open that server`);
        check(await slot(page, 's-topluluk').evaluate((e) => e.classList.contains('is-act')), `${tag} 6: new tile not active`);
        await page.locator('[data-testid="dnav-home"]').click();
        await page.waitForTimeout(700);
        check(await page.locator('[data-testid="dnav-server"]').count() === 0, `${tag} 6: home did not close the server column`);
        check(await page.locator('[data-testid="dnav-home"]').getAttribute('aria-current') === 'page', `${tag} 6: home tile not current`);
        check(await page.locator('[data-testid="dnav-rail"] .dnav-ri.is-act').count() === 1, `${tag} 6: more than one active rail item`);
        await shot(page, `${tag}-home`, `${theme}-home${app ? '-app' : ''}`);

        // 7. desktop app: nothing clickable under the 40 px title bar
        if (app) {
          const hits = await page.evaluate(() => {
            const bad = [];
            for (let x = 4; x < 380; x += 12) {
              for (let y = 2; y < 40; y += 6) {
                const el = document.elementFromPoint(x, y);
                if (el && el.closest('.dnav-rail, .dnav-server, .sidebar-secondary')) bad.push([x, y, el.className]);
              }
            }
            return bad.slice(0, 5);
          });
          check(hits.length === 0, `${tag} 7: rail / column under the title bar at ${JSON.stringify(hits)}`);
          const railTop = (await page.locator('[data-testid="dnav-rail"]').boundingBox())?.y;
          check(railTop >= 40, `${tag} 7: rail starts at ${railTop}, under the title bar`);
        }
        await ctx.close();
      }
    }

    /* ── Drag a server onto the folder (mouse) ── */
    {
      const tag = 'web-dark-drag';
      const { ctx, page } = await newCtx({ theme: 'dark' });
      if (await openKamp(page, tag)) {
        const puts = [];
        page.on('request', (r) => { if (/\/api\/servers\/(me\/)?(order|reorder|positions|folders?)/.test(r.url()) || /\/folder$/.test(r.url())) puts.push(`${r.method()} ${new URL(r.url()).pathname}`); });
        await tile(page, 's-mu').dragTo(tile(page, 's-topluluk'));
        await page.waitForTimeout(600);
        const order = await page.locator('[data-testid="dnav-rail-scroll"] > .dnav-ri > .dnav-server-tile').evaluateAll((els) => els.map((e) => e.getAttribute('data-server-id')));
        check(order[0] === 's-mu', `${tag}: drag did not move Müzik to the top (${JSON.stringify(order)}; requests ${JSON.stringify(puts)})`);
      }
      await ctx.close();
    }

    /* ── Touch tablet: long press opens the server menu, no stuck hover ── */
    {
      const tag = 'touch';
      const { ctx, page } = await newCtx({ theme: 'dark', touch: true });
      if (await openKamp(page, tag)) {
        const b = await tile(page, 's-dk').boundingBox();
        const cdp = await ctx.newCDPSession(page);
        const pt = [{ x: b.x + 24, y: b.y + 24 }];
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
        await page.waitForTimeout(700);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        // Touch-only screens run the hub (tablet) menus: lifted tile + menu under a dim.
        const menu = page.locator('.ctxm, .svh-lift').first();
        check(await visible(menu, 3000), `${tag}: long press opened no server menu`);
        await page.waitForTimeout(600);
        check(await menu.isVisible().catch(() => false), `${tag}: the release click closed the long-press menu`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        if (await page.locator('.svh-dim').count()) await page.locator('.svh-dim').first().click({ force: true }).catch(() => {});
        await page.waitForTimeout(300);
        // a tap on a tile opens it and leaves no tooltip / hover radius behind
        const b2 = await tile(page, 's-kod').boundingBox();
        await page.touchscreen.tap(b2.x + 24, b2.y + 24);
        await page.waitForTimeout(600);
        check(await page.locator('.dnav-tip').count() === 0, `${tag}: a tap left a tooltip`);
        check(await slot(page, 's-kod').evaluate((e) => e.classList.contains('is-act')), `${tag}: a tap did not open the server`);
      }
      await ctx.close();
    }

    /* ── Switch off: the old NavigationRail ── */
    {
      const tag = 'off';
      const { ctx, page } = await newCtx({ theme: 'dark', desknav: '0' });
      await page.goto(`${baseUrl}/servers/${KAMP_ID}/${GENEL}`, { waitUntil: 'load' });
      check(await visible(page.locator('.nav-rail'), 25000), `${tag}: the old NavigationRail did not render`);
      await noSplash(page);
      check(await page.locator('[data-testid="dnav-rail"]').count() === 0, `${tag}: the new rail renders while switched off`);
      check(await page.locator('[data-testid="dnav-server"]').count() === 0, `${tag}: the desk column renders while switched off`);
      check(await visible(page.locator('.server-shell-header')), `${tag}: the old server header is missing`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }

  const realErrors = errors.filter((e) => !/ResizeObserver|Failed to fetch|NetworkError|Load failed|aborted/i.test(e));
  for (const e of realErrors) fails.push(`page error: ${e}`);
  console.log(`[desk-nav-rail] screenshots:\n  ${shots.join('\n  ')}`);
  if (fails.length) {
    console.error(`[desk-nav-rail] FAIL (${fails.length}):\n  - ${fails.join('\n  - ')}`);
    process.exit(1);
  }
  console.log('[desk-nav-rail] ok');
}

main().catch((err) => { console.error(err); process.exit(1); });
