'use strict';

/**
 * Desktop left navigation, draft A (docs/design/desktop-nav/draft-a.*): visual + functional
 * harness for the Tauri desktop app.
 *
 * Emulation = e2e/tauriScreens.e2e.cjs (the ELECTRON_BUILD served at https://tauri.localhost
 * with the shipped CSP, fake __TAURI_INTERNALS__ / __TAURI__, the shell init scripts from
 * desktop/app/shim, the Tauri drag-region script), so the page really runs "in Tauri" and the
 * new navigation turns on by itself (lib/deskNav.js), no localStorage override. The API is the
 * REAL servers router on a fake Supabase plus mocks, the socket is a Socket.IO stand-in; the
 * data mirrors the draft (e2e/deskNav/fixtures.cjs).
 *
 * Visual: 1440x900 DPR 1 windows -> built-dm.png (home, nothing open, first-day plan in the
 * main area), built-server.png (Kamp Ateşi, #genel), built-light.png (light theme, home), then
 * compare-<name>.png (draft | built) and compare-<name>-heat.png (per-pixel difference on a
 * dimmed copy of the built screen) and desknav-report.json with a difference score per region
 * (title bar, rail, column, user panel, main) and every check.
 *
 * Functional checks (each printed "ok -" / "FAIL -"; expected to fail until the UI lands):
 * rail items, server click -> channel column + /servers URL, home tile -> home column, folder
 * expand / collapse, server right click menu, Arkadaşlar row -> friends page (Etkinlik +
 * Aramalar tabs), Mağaza row -> Settings shop tab, merged list order, Alt+ArrowDown walks the
 * list, search "zey", nothing clickable under the title bar (tauriScreens audit), Başla row
 * (present on day 1, gone once the plan window ended), switch off -> old NavigationRail,
 * iPhone web 390x844 keeps the old phone shell, iPad landscape web 1180x820 (touch, no
 * override) renders the new nav, long press on a server tile / a conversation row opens the
 * menu, a tap on a server opens its column; scene "tablets": every tablet (iPad Safari with
 * both UAs, iPad app, Android tablet browser + app, landscape + portrait) turns it on by
 * itself and every phone keeps it off (no override anywhere); "callreturn:*": the minimised
 * call's "Aramaya dön" pill sits in the user panel, covers no header control of the main
 * area (home, DM, Arkadaşlar, server), clears the title bar and a real click brings the call
 * back. Harness self-checks ("harness:") prove the data reaches
 * the app with the switch off (old list shows the DMs, groups, servers).
 *
 * Run from frontend/ (the build is not made here):
 *   ELECTRON_BUILD=1 npx vite build --outDir dist-tauri-e2e
 *   PLAYWRIGHT_CORE=<path to playwright-core> CHROME_PATH=/usr/bin/google-chrome \
 *     node e2e/deskNav/run.cjs [--out=../docs/design/desktop-nav] [--dist=dist-tauri-e2e]
 * Env: DESCALL_E2E_TIME (page clock + fixture now; default today 21:41 Istanbul, "real" = wall clock),
 *      DESCALL_E2E_DIST, DESCALL_E2E_PORT (5381), DESCALL_E2E_SCENES=dark,light,off,ended,iphone,ipad,tablets, DESCALL_E2E_SHOTS (= --out, default
 *      /tmp/descall-desknav), DESCALL_E2E_ONLY=<check id,...>, DESCALL_E2E_DEBUG=1,
 *      DESCALL_E2E_VOICE=0 (skip joining the Akşam Ekibi call for the user panel),
 *      DESCALL_E2E_STRICT=1 (exit 1 when a check fails; default exit 0 unless the harness broke).
 * Scene `contrast` (not in the default list; DESCALL_E2E_SCENES=contrast): WCAG contrast of
 *      every text, placeholder, icon and presence dot on the home column + start page, a DM
 *      chat, a server channel + member list, the friends page, settings pages, the message
 *      author hover card, the new-chat sheet and the server menu, on EVERY theme
 *      (e2e/deskNav/contrast.cjs; DESCALL_E2E_THEMES=a,b limits the themes, DESCALL_E2E_STEPS=
 *      home,dm,... the surfaces, DESCALL_E2E_CONTRAST_SHOTS=<dir> keeps a screenshot per surface
 *      and theme). One check per theme (contrast:<theme>), <out>/contrast-report.json (worst
 *      element per theme, every failure), <out>/themes-contrast.png (contact sheet) and
 *      <out>/thumbs/. Theme shards run in parallel on their own DESCALL_E2E_PORT and merge with
 *      e2e/deskNav/contrastMerge.cjs.
 * Prints "[desknav] SUMMARY passed/total" and writes <out>/desknav-report.json.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

// ---------------------------------------------------------------------------------------------
// Selectors of the new navigation: change them here once the UI lands. Each entry is a list of
// CSS selectors tried in order; `*Label` entries are case-insensitive regexes matched against
// aria-label, title and the visible text of buttons inside the rail / column.
const SEL = {
  rail: ['.dnav-rail', '[data-dnav="rail"]', 'nav[aria-label*="Sunucu" i]'],
  homeColumn: ['.sidebar-secondary.dnav-home', '.dnav-home', '[data-dnav="home"]'],
  serverColumn: ['.dnav-server', '[data-dnav="server"]'],
  friendsPage: ['[data-testid="dnav-friends-page"]', '.dnav-page', '.dnav-friends'],
  oldRail: ['.nav-rail'],
  oldPhoneShell: ['.app-root.g-shell', '.g-tabbar', '.app-root.is-mobile'],
  railHomeLabel: '^(ana sayfa|mesajlar|direkt mesajlar|sohbetler|home|direct messages|descall)(,|$)',
  railAddLabel: '(sunucu (ekle|oluştur)|sunucu ekle|^ekle$|add a server|^oluştur)',
  railDiscoverLabel: '(keşfet|discover)',
  railAdminLabel: '(yönetici paneli|admin)',
  folderLabel: '^oyun( klasörü)?(,|$)',
  startRowLabel: '^başla(\\s|$)',
  friendsRowLabel: '^arkadaşlar(\\s|$)',
  shopRowLabel: '^mağaza(\\s|$)',
  // Looked up inside the home column.
  searchInput: ['input[type="search"]', 'input[placeholder*="Sohbet bul" i]', 'input[placeholder*="Ara" i]', 'input'],
  contextMenu: ['[role="menu"]', '.ctxm', '.context-menu', '[role="menuitem"]'],
  tabsLabel: { activity: '^etkinlik(\s|$)', calls: '^aramalar(\s|$)' },
};
// Draft regions in the 1440x900 window (x0, y0, x1, y1), end exclusive.
const DEFAULT_REGIONS = {
  titleBar: [0, 0, 1440, 40],
  rail: [8, 48, 80, 786],
  column: [88, 48, 384, 786],
  userPanel: [8, 794, 384, 892],
  main: [392, 48, 1432, 892],
};
// ---------------------------------------------------------------------------------------------

const FE = path.join(__dirname, '..', '..');
const BK = path.join(FE, 'backend');
const DESKTOP = path.join(FE, '..', 'desktop');
const DRAFTS = path.join(FE, '..', 'docs', 'design', 'desktop-nav');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const DIST = path.resolve(FE, argv.dist || process.env.DESCALL_E2E_DIST || 'dist-tauri-e2e');
const OUT = path.resolve(FE, argv.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-desknav');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5381);
const CHROME = process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '');
const ONLY = (process.env.DESCALL_E2E_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);
const DEBUG = !!process.env.DESCALL_E2E_DEBUG;
const VOICE = process.env.DESCALL_E2E_VOICE !== '0';
const STRICT = !!process.env.DESCALL_E2E_STRICT;
const contrast = require('./contrast.cjs');
const SCENES = (process.env.DESCALL_E2E_SCENES || 'dark,light,off,ended,iphone,ipad,tablets').split(',').map((x) => x.trim());
const scene = (name) => SCENES.includes(name);
/**
 * The page clock (Date only; timers keep running) and the fixture "now": today 21:41 in
 * Istanbul by default, so message times read like the draft (21:12 ... 21:40).
 * DESCALL_E2E_TIME=<ISO> picks another moment, "real" keeps the wall clock.
 */
const FIXED_NOW = (() => {
  const v = process.env.DESCALL_E2E_TIME || '';
  if (v === 'real') return null;
  if (v) return Date.parse(v);
  const d = new Date();
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return Date.parse(`${ymd}T21:41:00+03:00`);
})();
const nowMs = () => (FIXED_NOW == null ? Date.now() : FIXED_NOW);
const ORIGIN = 'https://tauri.localhost';
const API = 'https://des-call.onrender.com';
const log = (...a) => console.log('[desknav]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// tauriScreens sets the test env (JWT secret, placeholder Supabase, NODE_ENV=test) on load.
const tauri = require(path.join(FE, 'e2e', 'tauriScreens.e2e.cjs'));
const fixtures = require('./fixtures.cjs');

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD_UA = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
// iPadOS Safari "desktop website" (the default since iPadOS 13) and the iPad app's WKWebView:
// a Mac UA, told apart from a Mac only by navigator.maxTouchPoints (5 on every iPad, 0 on a Mac).
const IPADOS_DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const IPAD_APP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const ANDROID_TABLET_UA = 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ANDROID_PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

// ---- PNG (pngjs from the backend's node_modules; the browser canvas otherwise) --------------
let PNGJS = null;
try { PNGJS = require(require.resolve('pngjs', { paths: [BK, FE] })).PNG; } catch { PNGJS = null; }

// ---- backend ---------------------------------------------------------------------------------
/** A short DM with Mert for the contrast scene: text both ways, a reply, a reaction. */
function contrastDm() {
  const me = fixtures.ME; const mert = fixtures.PEOPLE.mert;
  const who = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName });
  const at = (min) => new Date(nowMs() - min * 60000).toISOString();
  const m = (i, mine, text, extra = {}) => ({ id: `c0000000-0000-4000-8000-${String(i).padStart(12, '0')}`, from: who(mine ? me : mert), to: { id: mine ? mert.id : me.id }, text, mediaUrl: null, mediaType: null, timestamp: at(40 - i * 3), deliveredAt: at(40 - i * 3), readAt: at(39 - i * 3), editHistory: [], reactions: [], ...extra });
  return [
    m(1, false, 'Akşam sesliye geliyor musun?'),
    m(2, true, 'Gelirim, 21:30 gibi.', { reactions: [{ emoji: '👍', count: 2, users: [mert.id, me.id] }] }),
    m(3, false, 'Tamam, kamp planına da bakarız. https://descall.com', { editedAt: at(20) }),
    m(4, true, 'Olur, listeyi hazırladım.'),
  ];
}

/** extraApi(app, state): routes answered before the servers router and the catch-all (deskStore e2e). */
function boot({ extraApi = null } = {}) {
  const state = { world: null, mentionsSent: false, unreadServedAt: 0, sockets: new Set(), apiHits: new Map() };
  const setWorld = (variant) => {
    state.world = fixtures.buildWorld({ now: nowMs(), variant, apiBase: API });
    const { createFakeSupabase } = require(path.join(BK, 'test/fakeSupabase.cjs'));
    const fake = createFakeSupabase(state.world.supabaseSeed, {});
    // The servers router required db/supabase once; keep the same object and swap its tables.
    const sbPath = require.resolve(path.join(BK, 'db/supabase'));
    const cached = require.cache[sbPath];
    if (cached && cached.exports && cached.exports.__deskNavFake) {
      Object.assign(cached.exports, fake, { __deskNavFake: true });
    } else {
      require.cache[sbPath] = { id: sbPath, filename: sbPath, loaded: true, exports: Object.assign(fake, { __deskNavFake: true }) };
    }
  };
  setWorld('first-day');
  const W = () => state.world;
  const hit = (k) => state.apiHits.set(k, (state.apiHits.get(k) || 0) + 1);

  const express = require(require.resolve('express', { paths: [BK] }));
  const { signToken } = require(path.join(BK, 'config/jwt'));
  const token = signToken({ id: fixtures.ME.id, username: fixtures.ME.username, sid: 's1' });
  const app = express();
  app.use((req, res, next) => {
    const origin = req.headers.origin || ORIGIN;
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('access-control-allow-credentials', 'true');
    res.setHeader('access-control-allow-headers', '*');
    res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    if (DEBUG && !/\.(png|svg|js|css)$/.test(req.path)) log('api', req.method, req.path);
    return next();
  });
  app.use(express.json({ limit: '2mb' }));
  app.set('io', { emit() {}, to: () => ({ emit() {} }), in: () => ({ emit() {}, fetchSockets: async () => [] }), sockets: { adapter: { rooms: new Map() }, sockets: new Map() } });
  if (typeof extraApi === 'function') extraApi(app, state);
  app.get('/e2e-media/:f', (req, res) => {
    const svg = W().art[req.params.f];
    if (svg) return res.type('image/svg+xml').send(svg);
    return res.status(404).end();
  });
  // Answered here before the real servers router.
  const unread = (req, res) => { hit('unread'); state.unreadServedAt = Date.now(); res.json({ unread: W().channelUnread(state.mentionsSent) }); };
  app.get('/api/servers/me/unread', unread);
  app.get('/servers/me/unread', unread);
  const events = (req, res) => res.json(W().serverEvents[req.params.id] || { ready: true, events: [], can: { create: false, manage: false }, channels: [], counts: { upcoming: 0, interested: 0, past: 0 } });
  app.get('/api/servers/:id/events', events);
  app.get('/servers/:id/events', events);
  const serversRouter = require(path.join(BK, 'routes/servers'));
  app.use('/api/servers', (req, res, next) => { hit('servers'); next(); }, serversRouter);
  app.use('/servers', serversRouter);
  app.use((req, res) => {
    const p = req.path;
    const w = W();
    if (/\/auth\/me$/.test(p)) return res.json({ user: w.me });
    if (/\/groups\/my$/.test(p)) { hit('groups'); return res.json({ groups: w.groups }); }
    if (/\/groups\/[^/]+\/messages$/.test(p)) return res.json({ messages: [], hasMore: false });
    if (/\/friends\/mutual\//.test(p)) return res.json({ mutualFriends: [], mutualServers: [] });
    if (/\/friends\/requests$/.test(p)) return res.json({ requests: w.requests });
    if (/\/friends(\/list)?$/.test(p)) return res.json({ friends: w.friends });
    if (/\/dm\/previews$/.test(p)) return res.json(w.previewsResponse);
    if (/\/dm\/prefs$/.test(p)) return res.json({ prefs: w.syncState.dmPrefs });
    if (/\/dm\/[^/]+\/messages$/.test(p)) return res.json({ messages: scene('contrast') ? contrastDm() : [], hasMore: false });
    if (/\/notify-prefs$/.test(p)) return res.json({ prefs: w.notifyPrefs });
    if (/\/dm-streaks\/settings$/.test(p)) return res.json({ ready: true, ...w.streaks.settings });
    if (/\/dm-streaks$/.test(p)) return res.json(w.streaks);
    if (/\/onboarding\/state$/.test(p)) return res.json(w.onboarding);
    if (/\/promo\//.test(p)) return res.json({ popup: null, codes: [], items: [], unseen: 0, count: 0 });
    if (/\/users\/[^/]+(\/profile)?$/.test(p)) return res.json({ user: w.me });
    const last = p.split('/').filter(Boolean).pop() || 'items';
    const out = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [], prefs: {}, inventory: [], announcements: [] };
    out[last] = Array.isArray(out[last]) ? out[last] : [];
    return res.json(out);
  });
  const server = http.createServer(app);
  const { Server } = require(require.resolve('socket.io', { paths: [BK] }));
  new Server(server, { cors: { origin: true, credentials: true }, transports: ['polling', 'websocket'] }).on('connection', (s) => {
    const w = W();
    state.sockets.add(s);
    const typingTimer = setInterval(() => { for (const t of W().typing) s.emit('typing:update', t); }, 2000);
    s.on('disconnect', () => { state.sockets.delete(s); clearInterval(typingTimer); });
    s.emit('connected', { user: w.me, message: 'ok' });
    s.emit('friend:list', w.friends);
    s.emit('friend:requests', w.requests);
    s.emit('friend:outgoing', []);
    s.emit('users:update', w.roster);
    s.emit('sync:state', w.syncState);
    setTimeout(() => {
      s.emit('group:call:active-banner', state.inGroupCall ? W().groupCallBannerJoined : W().groupCallBanner);
      for (const t of W().typing) s.emit('typing:update', t);
    }, 400);
    // Signalling round trip of the draft's "32 ms" (UserVoicePanel pings over app:ping).
    s.on('app:ping', (ack) => typeof ack === 'function' && setTimeout(() => ack(Date.now()), 31));
    s.on('server:voice:subscribe', ({ serverId } = {}) => s.emit('server:voice:states', { serverId, states: W().voiceStates(serverId) }));
    const banner = () => (state.inGroupCall ? W().groupCallBannerJoined : W().groupCallBanner);
    s.on('groups:rejoin', () => s.emit('group:call:active-banner', banner()));
    s.on('group:call:join', ({ groupId } = {}) => {
      state.inGroupCall = true;
      s.emit('group:call:banner-update', { groupId, banner: W().groupCallBannerJoined });
    });
    s.onAny((ev, ...args) => {
      const ack = args[args.length - 1];
      if (DEBUG) log('sock<-', ev);
      if (typeof ack === 'function' && ev !== 'app:ping') ack({ ok: true });
    });
  });
  const api = {
    server,
    token,
    state,
    setWorld,
    world: W,
    /** Before every page load: mentions are sent again once this page has its server list. */
    resetPage() { state.mentionsSent = false; state.unreadServedAt = 0; state.inGroupCall = false; },
    sendMentions() {
      if (state.mentionsSent) return false;
      for (const s of state.sockets) for (const m of W().mentions) s.emit('mention:received', m);
      state.mentionsSent = true;
      return true;
    },
  };
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve(api)));
}

// ---- browser ---------------------------------------------------------------------------------
const exists = (k) => { const f = path.join(DIST, k); return f.startsWith(DIST) && fs.existsSync(f) && fs.statSync(f).isFile(); };

/** kind: "tauri" (shell emulation) | "web" (plain browser page, iPhone / iPad). */
async function makeContext(browser, b, { kind = 'tauri', theme = 'dark', viewport = { width: 1440, height: 900 }, device = null, deskNavOverride = null, native = null, appVersion = null } = {}) {
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    colorScheme: theme,
    reducedMotion: 'reduce',
    ...(device ? { isMobile: Boolean(device.isMobile), hasTouch: Boolean(device.hasTouch), userAgent: device.userAgent } : {}),
  });
  if (FIXED_NOW != null && ctx.clock) await ctx.clock.setFixedTime(new Date(FIXED_NOW));
  await ctx.route('**/*', async (rt) => {
    const url = rt.request().url();
    if (/^(data|blob):/.test(url)) return rt.continue();
    const u = new URL(url);
    if (u.origin === ORIGIN) {
      let key = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      if (!exists(key)) {
        const segs = key.split('/').filter(Boolean);
        const ext = (segs[segs.length - 1] || '').split('.').slice(1).pop();
        let found = null;
        if (ext && !/^html?$/i.test(ext)) for (let i = 1; i < segs.length && !found; i++) if (exists(segs.slice(i).join('/'))) found = segs.slice(i).join('/');
        key = found || 'index.html';
      }
      const file = path.join(DIST, key);
      const ext = path.extname(file);
      const body = fs.readFileSync(file);
      const headers = { 'content-type': tauri.MIME[ext] || 'application/octet-stream' };
      if (ext === '.html' && kind === 'tauri') headers['content-security-policy'] = tauri.cspHeader(body.toString('utf8'));
      // The page can close while a request is in flight (the test moved on); a late
      // fulfill then rejects with "Fetch response has been disposed". Swallow only that.
      return rt.fulfill({ status: 200, headers, body }).catch(() => {});
    }
    if (u.origin === API) {
      try {
        const res = await rt.fetch({ url: `http://127.0.0.1:${PORT}${u.pathname}${u.search}`, headers: { ...rt.request().headers(), origin: ORIGIN, host: 'des-call.onrender.com', 'x-forwarded-proto': 'https' } });
        if (DEBUG && res.status() >= 400) log('resp', res.status(), u.pathname, 'auth=' + String(rt.request().headers().authorization || '').slice(0, 30), (await res.text()).slice(0, 200));
        return await rt.fulfill({ response: res });
      } catch {
        return rt.abort().catch(() => {});
      }
    }
    return rt.abort().catch(() => {});
  });
  // The socket upgrades to a WebSocket proxied to the stand-in (polling through the route
  // handler is ~150 ms per round trip, the user panel shows the signalling ping).
  await ctx.routeWebSocket(/^wss?:\/\//, (ws) => {
    const u = new URL(ws.url());
    if (u.host !== new URL(API).host) return ws.close();
    // The Capacitor shells open the socket WebSocket-first (no polling handshake); the
    // proxied first WebSocket does not reach the stand-in, so they take the polling path.
    if (native) return ws.close();
    ws.connectToServer(`ws://127.0.0.1:${PORT}${u.pathname}${u.search}`);
  });
  // Capacitor app shell (iPad / Android tablet app): @capacitor/core reports this platform
  // (CapacitorCustomPlatform). The iOS Keychain plugin (lib/storage.js) answers from memory
  // like the native one; every other plugin without a web implementation rejects
  // (Unimplemented), as a missing native plugin would.
  if (native) {
    await ctx.addInitScript((platform) => {
      const keychain = new Map();
      window.CapacitorCustomPlatform = { name: platform };
      window.Capacitor = {
        getPlatform: () => platform,
        isNativePlatform: () => true,
        Plugins: {},
        PluginHeaders: platform === 'ios' ? [{ name: 'DescallKeychain', methods: ['get', 'set', 'remove'].map((name) => ({ name, rtype: 'promise' })) }] : [],
        nativePromise(plugin, method, opts = {}) {
          if (plugin !== 'DescallKeychain') return Promise.reject(new Error('UNIMPLEMENTED'));
          if (method === 'get') return Promise.resolve({ value: keychain.get(opts.key) ?? null });
          if (method === 'set') { keychain.set(opts.key, opts.value); return Promise.resolve({}); }
          if (method === 'remove') { keychain.delete(opts.key); return Promise.resolve({}); }
          return Promise.reject(new Error('UNIMPLEMENTED'));
        },
      };
    }, native);
  }
  if (kind === 'tauri') {
    await ctx.addInitScript(tauri.fakeTauri, appVersion ? { token: b.token, version: appVersion } : b.token);
    for (const s of ['premium-shim.js', 'electron-api-shim.js', 'premium-hud-shim.js', 'premium-launcher-shim.js', 'shell-notif.js', 'shell-overlay.js', 'tray-menu-shim.js', 'native-screen-share.js']) {
      await ctx.addInitScript({ content: fs.readFileSync(path.join(DESKTOP, 'app/shim', s), 'utf8') });
    }
    await ctx.addInitScript(tauri.tauriDragScript);
  }
  const w = b.world();
  await ctx.addInitScript(([me, token, dark, seed, override]) => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`));
    try {
      if (sessionStorage.getItem('__e2e')) return;
      sessionStorage.setItem('__e2e', '1');
    } catch { return; }
    localStorage.setItem('descall_language', 'tr');
    localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
    localStorage.setItem('descall_token', token);
    localStorage.setItem('descall_user', JSON.stringify(me));
    localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: dark, language: 'tr' }));
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    if (override != null) localStorage.setItem('descall:desknav', override);
  }, [w.me, b.token, theme !== 'light', w.localStorageSeed, deskNavOverride]);
  return ctx;
}

/** In-page helpers installed on every page (window.__dn). */
function pageHelpers() {
  const visible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.right < 0 || r.left > innerWidth || r.top > innerHeight) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
  };
  const first = (sels, root = document) => {
    for (const s of [].concat(sels || [])) {
      try {
        const el = [...root.querySelectorAll(s)].find(visible);
        if (el) return el;
      } catch { /* bad selector */ }
    }
    return null;
  };
  const labelOf = (el) => [el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('data-tooltip'), (el.innerText || el.textContent || '').trim()].filter(Boolean);
  const CLICKABLE = 'button, a[href], [role="button"], [role="tab"], [role="link"], [role="treeitem"], [role="option"], [tabindex]:not([tabindex="-1"]), [aria-label], [title]';
  /** A clickable in `root` whose label matches `re` (case-insensitive, trimmed). */
  const byLabel = (root, re) => {
    if (!root) return null;
    const rx = new RegExp(re, 'iu');
    const hits = [...root.querySelectorAll(CLICKABLE)].filter((el) => visible(el) && labelOf(el).some((l) => rx.test(l.trim())));
    // The innermost interactive match is the button itself, not its list wrapper.
    return hits.find((el) => !hits.some((o) => o !== el && el.contains(o))) || hits[0] || null;
  };
  /** The smallest visible element whose own text equals `text`. */
  const leafText = (root, text) => {
    if (!root) return null;
    const want = String(text).trim().toLocaleLowerCase('tr');
    const all = [...root.querySelectorAll('*')].filter((n) => (n.innerText || '').trim().toLocaleLowerCase('tr') === want && visible(n));
    return all.find((n) => !all.some((o) => o !== n && n.contains(o))) || null;
  };
  const centre = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  window.__dn = { visible, first, byLabel, leafText, centre, labelOf };
}

// ---- image diff ------------------------------------------------------------------------------
function readPng(file) {
  if (!PNGJS) return null;
  const png = PNGJS.sync.read(fs.readFileSync(file));
  return { width: png.width, height: png.height, data: png.data };
}
function writePng(file, img) {
  const png = new PNGJS({ width: img.width, height: img.height });
  img.data.copy ? img.data.copy(png.data) : png.data.set(img.data);
  fs.writeFileSync(file, PNGJS.sync.write(png));
}
/** Per-region scores: mean |delta| (0-100 % of full scale) and % of pixels off by more than 10 %. */
function diffImages(a, b, REGIONS = DEFAULT_REGIONS) {
  const W = Math.min(a.width, b.width);
  const H = Math.min(a.height, b.height);
  const heat = { width: W, height: H, data: Buffer.alloc(W * H * 4) };
  const delta = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ia = (y * a.width + x) * 4;
      const ib = (y * b.width + x) * 4;
      const d = (Math.abs(a.data[ia] - b.data[ib]) + Math.abs(a.data[ia + 1] - b.data[ib + 1]) + Math.abs(a.data[ia + 2] - b.data[ib + 2])) / (3 * 255);
      delta[y * W + x] = d;
      // Heat: built screen at 25 % grey, difference painted from yellow (small) to red (large).
      const g = Math.round(((b.data[ib] + b.data[ib + 1] + b.data[ib + 2]) / 3) * 0.25);
      const o = (y * W + x) * 4;
      if (d > 0.04) {
        const t = Math.min(1, d * 2);
        heat.data[o] = 255;
        heat.data[o + 1] = Math.round(230 * (1 - t));
        heat.data[o + 2] = 0;
      } else {
        heat.data[o] = g; heat.data[o + 1] = g; heat.data[o + 2] = g;
      }
      heat.data[o + 3] = 255;
    }
  }
  const regions = {};
  for (const [name, [x0, y0, x1, y1]] of Object.entries({ whole: [0, 0, W, H], ...REGIONS })) {
    let sum = 0; let off = 0; let n = 0;
    for (let y = y0; y < Math.min(y1, H); y++) for (let x = x0; x < Math.min(x1, W); x++) { const d = delta[y * W + x]; sum += d; if (d > 0.1) off++; n++; }
    regions[name] = { meanDelta: n ? +(100 * sum / n).toFixed(2) : null, pctPixelsOff: n ? +(100 * off / n).toFixed(2) : null };
  }
  // Region outlines on the heat map (cyan), so a score can be found at a glance.
  for (const [x0, y0, x1, y1] of Object.values(REGIONS)) {
    for (let x = x0; x < Math.min(x1, W); x++) for (const y of [y0, Math.min(y1, H) - 1]) { const o = (y * W + x) * 4; heat.data[o] = 0; heat.data[o + 1] = 220; heat.data[o + 2] = 255; }
    for (let y = y0; y < Math.min(y1, H); y++) for (const x of [x0, Math.min(x1, W) - 1]) { const o = (y * W + x) * 4; heat.data[o] = 0; heat.data[o + 1] = 220; heat.data[o + 2] = 255; }
  }
  const side = { width: W * 2 + 8, height: H, data: Buffer.alloc((W * 2 + 8) * H * 4, 0) };
  for (let y = 0; y < H; y++) {
    a.data.copy(side.data, (y * side.width) * 4, (y * a.width) * 4, (y * a.width + W) * 4);
    b.data.copy(side.data, (y * side.width + W + 8) * 4, (y * b.width) * 4, (y * b.width + W) * 4);
    for (let x = W; x < W + 8; x++) { const o = (y * side.width + x) * 4; side.data[o] = 88; side.data[o + 1] = 122; side.data[o + 2] = 246; side.data[o + 3] = 255; }
  }
  return { regions, heat, side };
}

// ---- main ------------------------------------------------------------------------------------
async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    log(`FAIL no build at ${DIST} (from frontend/: ELECTRON_BUILD=1 npx vite build --outDir dist-tauri-e2e)`);
    process.exit(2);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const b = await boot();
  let pw;
  try { pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core'); } catch { pw = require('playwright'); }
  const browser = await pw.chromium.launch({ ...(CHROME && fs.existsSync(CHROME) ? { executablePath: CHROME } : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=tr-TR', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--font-render-hinting=none'] });

  const results = [];
  const harnessErrors = [];
  const record = (id, pass, detail = '') => {
    results.push({ id, pass: Boolean(pass), detail: String(detail || '') });
    log(`${pass ? 'ok  ' : 'FAIL'} - ${id}${detail ? ` (${detail})` : ''}`);
  };
  const want = (id) => !ONLY.length || ONLY.some((o) => id === o || id.startsWith(`${o}:`) || id.startsWith(o));

  /** Opens a page of the given kind and waits until the shell and its lists are there. */
  const open = async (opts = {}) => {
    b.resetPage();
    const ctx = await makeContext(browser, b, opts);
    const page = await ctx.newPage();
    // Playwright's hasTouch reports navigator.maxTouchPoints = 1; a real iPad reports 5.
    if (opts.maxTouchPoints) await (await ctx.newCDPSession(page)).send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: opts.maxTouchPoints });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    if (DEBUG) page.on('console', (m) => { if (m.type() === 'error' || /auth|socket/i.test(m.text())) log('console', m.type(), m.text().slice(0, 200)); });
    if (DEBUG) page.on('response', (r) => { if (r.status() >= 400) log('resp', r.status(), r.request().method(), r.url().slice(0, 160)); });
    await page.addInitScript(pageHelpers);
    await page.goto(`${ORIGIN}${opts.path || '/index.html'}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const t0 = Date.now();
    let ready = false;
    while (Date.now() - t0 < 45000) {
      ready = await page.evaluate(() => !document.getElementById('boot-splash') && !!document.querySelector('.app-root') && !!window.__dn).catch(() => false);
      if (ready && b.state.unreadServedAt) break;
      await sleep(150);
    }
    if (!ready) throw new Error(`app shell did not appear (${opts.kind || 'tauri'} ${opts.theme || 'dark'})`);
    // Mentions arrive the way the app gets them: socket events once the server list is in.
    await sleep(900);
    b.sendMentions();
    await sleep(1200);
    return { ctx, page, errors };
  };
  const shot = async (page, name) => {
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file, type: 'png' });
    return file;
  };
  const evalIn = (page, fn, arg) => page.evaluate(fn, arg).catch((e) => `ERR ${String(e.message).split('\n')[0]}`);
  const waitFor = async (page, fn, arg, ms = 6000) => {
    const t0 = Date.now();
    let last;
    while (Date.now() - t0 < ms) {
      last = await evalIn(page, fn, arg);
      if (last === true) return true;
      await sleep(120);
    }
    return false;
  };
  const go = async (page, url) => {
    await page.evaluate((u) => { window.history.pushState({}, '', u); window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, url);
    await sleep(900);
  };
  /** Clicks an element found in the page by `finder(SEL, arg)` at its centre with the real mouse. */
  const clickFound = async (page, finder, arg, { button = 'left' } = {}) => {
    const c = await page.evaluate(([f, s, a]) => {
      // eslint-disable-next-line no-new-func
      const el = new Function('SEL', 'arg', `return (${f})(SEL, arg);`)(s, a);
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest' });
      return window.__dn.centre(el);
    }, [finder.toString(), SEL, arg]);
    if (!c) return false;
    await page.mouse.click(c.x, c.y, { button });
    return true;
  };
  const F = {
    rail: (S) => window.__dn.first(S.rail),
    home: (S) => window.__dn.first(S.homeColumn),
    server: (S) => window.__dn.first(S.serverColumn),
    railItem: (S, re) => window.__dn.byLabel(window.__dn.first(S.rail), re),
    homeItem: (S, re) => window.__dn.byLabel(window.__dn.first(S.homeColumn), re),
    homeLeaf: (S, text) => window.__dn.leafText(window.__dn.first(S.homeColumn), text),
  };
  const present = (page, key) => evalIn(page, (k) => !!window.__dn.first(window.__SEL[k]), key);
  const installSel = (page) => page.evaluate((s) => { window.__SEL = s; }, SEL);
  const menuOpen = (page) => evalIn(page, (s) => !!window.__dn.first(s.contextMenu), SEL);
  const pathName = (page) => evalIn(page, () => location.pathname);

  /**
   * The user is in the Akşam Ekibi call (user panel "Sese bağlı · Akşam Ekibi · 32 ms"): open
   * the group, press its voice button (joins the live call), minimise the call screen.
   * Returns [pass, detail].
   */
  const joinVoice = async (page) => {
    const gid = fixtures.GROUP_IDS.aksamEkibi;
    await go(page, `/groups/${gid}`);
    const joined = await clickFound(page, () => {
      const btns = [...document.querySelectorAll('button, [role="button"]')].filter((el) => window.__dn.visible(el));
      return btns.find((el) => /^(sesli ara(ma)?|sese katıl|katıl|aramaya katıl|voice call|join)$/iu.test((el.getAttribute('aria-label') || el.innerText || '').trim()));
    });
    await sleep(1800);
    for (let i = 0; i < 2; i++) {
      await clickFound(page, () => [...document.querySelectorAll('button, [role="button"]')].filter((el) => window.__dn.visible(el) && !el.closest('.titlebar')).find((el) => /^(küçült|minimize)$/iu.test(el.getAttribute('aria-label') || el.getAttribute('title') || '')));
      await sleep(500);
    }
    await go(page, '/direct');
    await sleep(2500); // a few app:ping samples for the panel's ping
    const inVoice = await evalIn(page, () => /Akşam Ekibi/.test(document.querySelector('.uvp')?.innerText || ''));
    return [inVoice === true, joined ? 'joined via the group voice button' : 'no voice button found'];
  };

  const visuals = {};
  const compare = (name, draftFile, builtFile) => {
    if (!PNGJS) { visuals[name] = { error: 'pngjs not available (frontend/backend/node_modules)' }; return; }
    if (!fs.existsSync(draftFile)) { visuals[name] = { error: `no draft ${draftFile}` }; return; }
    const d = diffImages(readPng(draftFile), readPng(builtFile));
    writePng(path.join(OUT, `compare-${name}.png`), d.side);
    writePng(path.join(OUT, `compare-${name}-heat.png`), d.heat);
    visuals[name] = { draft: path.relative(OUT, draftFile), built: path.basename(builtFile), regions: d.regions };
    log(`visual ${name}: ${Object.entries(d.regions).map(([k, v]) => `${k} ${v.meanDelta}%/${v.pctPixelsOff}%`).join(', ')}`);
  };

  try {
    // ===== 1. Tauri, dark, first day: home =====================================================
    if (scene('dark')) {
      const { ctx, page, errors } = await open({ kind: 'tauri', theme: 'dark' });
      // DESCALL_E2E_PROBE=<file.js>: evaluate a function body in the page and print its JSON (debugging).
      if (process.env.DESCALL_E2E_PROBE) {
        const body = fs.readFileSync(process.env.DESCALL_E2E_PROBE, 'utf8');
        // eslint-disable-next-line no-new-func
        const out = await page.evaluate((b) => new Function(b)(), body).catch((e) => `ERR ${e.message}`);
        log('probe', JSON.stringify(out, null, 1));
        if (process.env.DESCALL_E2E_PROBE_ONLY) { await ctx.close(); await browser.close(); b.close?.(); process.exit(0); }
      }
      await installSel(page);
      const on = await evalIn(page, () => document.documentElement.classList.contains('desknav'));
      const tauriSeen = await evalIn(page, () => Boolean(window.__TAURI_INTERNALS__));
      record('switch:tauri-on-by-itself', on === true, `html.desknav=${on}, tauri=${tauriSeen}, override=${await evalIn(page, () => localStorage.getItem('descall:desknav'))}`);
      if (VOICE) record('harness:user-in-group-voice', ...(await joinVoice(page)));
      await go(page, '/direct');
      await sleep(800);
      // Old switch probe (`-1` = no build support): the shot is taken whatever the state.
      compare('dm', path.join(DRAFTS, 'draft-a.png'), await shot(page, 'built-dm'));
      const audit = await evalIn(page, tauri.audit);
      record('titlebar:home', Array.isArray(audit) && audit.length === 0, Array.isArray(audit) ? audit.slice(0, 4).join(' | ') : audit);

      // -- minimised call: the "Aramaya dön" pill sits in the user + voice panel (in flow,
      //    lib/callReturnSlot.js), never over the main area's header strip, never under the
      //    title bar, and a real mouse click on it brings the call screen back.
      if (VOICE && want('callreturn')) {
        const probe = () => {
          const bar = document.querySelector('.call-return-bar');
          if (!bar) return { error: 'no return pill', overlay: Boolean(document.querySelector('.call-overlay-root')) };
          const r = bar.getBoundingClientRect();
          const main = document.querySelector('.app-main-slot');
          const mr = main ? main.getBoundingClientRect() : null;
          const tb = document.querySelector('.titlebar');
          const titlebarBottom = tb ? tb.getBoundingClientRect().bottom : 0;
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const hit = document.elementFromPoint(cx, cy);
          const meets = (q) => !(r.right <= q.left || r.left >= q.right || r.bottom <= q.top || r.top >= q.bottom);
          // Every control in the main area's header strip (its top 140 px) stays the topmost
          // element at its own centre.
          const CL = 'button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="searchbox"], [tabindex]:not([tabindex="-1"])';
          const ctrls = mr ? [...main.querySelectorAll(CL)].filter((el) => {
            const q = el.getBoundingClientRect();
            return window.__dn.visible(el) && q.top < mr.top + 140 && q.bottom > mr.top;
          }) : [];
          const covered = ctrls.filter((el) => {
            const q = el.getBoundingClientRect();
            const h = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
            return meets(q) || (h && bar.contains(h));
          }).map((el) => (el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.textContent || el.tagName).trim().slice(0, 30));
          return {
            docked: bar.classList.contains('is-docked'),
            inPanel: Boolean(bar.closest('.uvp.is-desk')),
            top: Math.round(r.top),
            titlebarBottom: Math.round(titlebarBottom),
            hitIsBar: Boolean(hit && bar.contains(hit)),
            overlapsMain: mr ? meets(mr) : null,
            headerControls: ctrls.length,
            covered,
            cx,
            cy,
          };
        };
        const pages = [
          ['home', async () => go(page, '/direct')],
          ['dm', async () => go(page, `/direct/${fixtures.PEOPLE.mert.username}`)],
          ['friends', async () => { await go(page, '/direct'); await clickFound(page, F.homeItem, SEL.friendsRowLabel).catch(() => false); await sleep(900); }],
          ['server', async () => { await clickFound(page, F.railItem, '^Kamp Ateşi(,|$)').catch(() => false); await sleep(1100); }],
        ];
        for (const [name, goTo] of pages) {
          await goTo();
          const g = await evalIn(page, probe);
          const ok = g && typeof g === 'object' && !g.error && g.docked && g.inPanel && g.hitIsBar && g.overlapsMain === false
            && g.top >= g.titlebarBottom && g.headerControls > 0 && g.covered.length === 0;
          record(`callreturn:${name}`, ok, JSON.stringify(g && typeof g === 'object' ? { ...g, cx: undefined, cy: undefined } : g));
        }
        await shot(page, 'built-call-return');
        // Real mouse click on the pill's centre -> the call screen is back.
        const g = await evalIn(page, probe);
        if (g && g.cx != null) {
          await page.mouse.click(g.cx, g.cy);
          const back = await waitFor(page, () => {
            const root = document.querySelector('.call-overlay-root');
            return Boolean(root) && Number(getComputedStyle(root).opacity) > 0.99 && !document.querySelector('.call-return-bar');
          }, undefined, 5000);
          record('callreturn:click-brings-call-back', back === true);
          // Minimise again: the rest of the run sees the call in the user panel, as before.
          for (let i = 0; i < 2 && !(await evalIn(page, () => Boolean(document.querySelector('.call-return-bar')))); i++) {
            await clickFound(page, () => [...document.querySelectorAll('button, [role="button"]')].filter((el) => window.__dn.visible(el) && !el.closest('.titlebar')).find((el) => /^(küçült|minimize)$/iu.test(el.getAttribute('aria-label') || el.getAttribute('title') || '')));
            await sleep(500);
          }
        } else record('callreturn:click-brings-call-back', false, JSON.stringify(g));
        await go(page, '/direct');
        await sleep(600);
      }

      // -- rail items
      if (want('rail')) {
        const rail = await present(page, 'rail');
        record('rail:present', rail === true);
        const items = await evalIn(page, (S) => {
          const rail = window.__dn.first(S.rail);
          if (!rail) return null;
          const by = (re) => Boolean(window.__dn.byLabel(rail, re));
          const servers = ['Descall Topluluk', 'Kamp Ateşi', 'Yazılım Atölyesi', 'Ders Kampı', 'Müzik Odası'].filter((n) => by(`^${n}(,|$)`));
          return { home: by(S.railHomeLabel), folder: by(S.folderLabel), add: by(S.railAddLabel), discover: by(S.railDiscoverLabel), admin: by(S.railAdminLabel), servers };
        }, SEL);
        const it = items && typeof items === 'object' ? items : {};
        record('rail:home', Boolean(it.home));
        record('rail:servers', (it.servers || []).length === 5, `found ${(it.servers || []).join(', ') || 'none'}`);
        record('rail:folder', Boolean(it.folder));
        record('rail:add', Boolean(it.add));
        record('rail:discover', Boolean(it.discover));
        record('rail:no-admin-for-member', items ? !it.admin : false, 'Deniz is not an admin');
      }

      // -- home column, Başla row, merged order, search
      if (want('home')) {
        record('home:column', (await present(page, 'homeColumn')) === true);
        const start = await evalIn(page, (S) => Boolean(window.__dn.byLabel(window.__dn.first(S.homeColumn), S.startRowLabel)), SEL);
        record('home:start-row-on-day-1', start === true);
        const order = await evalIn(page, ([S, names]) => {
          const col = window.__dn.first(S.homeColumn);
          if (!col) return { error: 'no home column' };
          const tops = names.map((n) => { const el = window.__dn.leafText(col, n); return el ? el.getBoundingClientRect().top : null; });
          return { tops, names };
        }, [SEL, b.world().expectedOrder]);
        if (order && order.tops) {
          const missing = order.names.filter((n, i) => order.tops[i] == null);
          const shown = order.names.map((n, i) => [n, order.tops[i]]).filter(([, t]) => t != null).sort((x, y) => x[1] - y[1]).map(([n]) => n);
          const expected = order.names.filter((n) => !missing.includes(n));
          record('home:merged-order', !missing.length && shown.join('|') === expected.join('|'), missing.length ? `missing ${missing.join(', ')}` : `shown ${shown.join(' > ')}`);
        } else record('home:merged-order', false, order && order.error);
        // Search "zey" -> Zeynep only (field and rows inside the home column).
        const input = await evalIn(page, (S) => {
          const col = window.__dn.first(S.homeColumn);
          const el = col && window.__dn.first(S.searchInput, col);
          if (!el) return null;
          el.focus();
          return true;
        }, SEL);
        if (input === true) {
          await page.keyboard.type('zey', { delay: 40 });
          await sleep(700);
          const res = await evalIn(page, (S) => {
            const col = window.__dn.first(S.homeColumn);
            return { zeynep: Boolean(window.__dn.leafText(col, 'Zeynep Kaya')), mert: Boolean(window.__dn.leafText(col, 'Mert Aydın')) };
          }, SEL);
          record('home:search-zey', res && res.zeynep && !res.mert, JSON.stringify(res));
          await page.keyboard.press('Control+A').catch(() => {});
          await page.keyboard.press('Backspace').catch(() => {});
          await page.keyboard.press('Escape').catch(() => {});
          await sleep(300);
        } else record('home:search-zey', false, 'no search field in the home column');
      }

      // -- Alt+ArrowDown walks the merged list
      if (want('keys')) {
        await go(page, '/direct');
        await page.mouse.click(1000, 500).catch(() => {});
        const seq = [];
        for (let i = 0; i < 3; i++) {
          await page.keyboard.press('Alt+ArrowDown');
          await sleep(600);
          seq.push(String(await pathName(page)).replace(/\/call$/, ''));
        }
        const w = b.world();
        const target = (name) => {
          const c = fixtures.CONVERSATIONS.find((x) => (x.kind === 'dm' ? fixtures.PEOPLE[x.who].displayName : x.name) === name);
          return c.kind === 'dm' ? `/direct/${fixtures.PEOPLE[c.who].username}` : `/groups/${c.id}`;
        };
        const expected = w.expectedOrder.slice(0, 3).map(target);
        record('keys:alt-down-walks-list', seq.join(' ') === expected.join(' '), `got ${seq.join(' ')} want ${expected.join(' ')}`);
        await go(page, '/direct');
      }

      // -- rail navigation: server -> channel column, home tile -> home column
      if (want('nav')) {
        const clicked = await clickFound(page, F.railItem, '^Kamp Ateşi(,|$)').catch(() => false);
        await sleep(900);
        const col = await present(page, 'serverColumn');
        const url = await pathName(page);
        record('nav:server-click-opens-column', clicked && col === true && /^\/servers\//.test(String(url)), `clicked=${clicked}, column=${col}, url=${url}`);
        const audit2 = await evalIn(page, tauri.audit);
        record('titlebar:server', Array.isArray(audit2) && audit2.length === 0, Array.isArray(audit2) ? audit2.slice(0, 4).join(' | ') : audit2);
        const homeClicked = await clickFound(page, F.railItem, SEL.railHomeLabel).catch(() => false);
        await sleep(800);
        const back = await present(page, 'homeColumn');
        record('nav:home-tile-opens-home', homeClicked && back === true, `clicked=${homeClicked}, home column=${back}, url=${await pathName(page)}`);
      }

      // -- folder expand / collapse
      if (want('folder')) {
        const count = () => evalIn(page, (S) => {
          const rail = window.__dn.first(S.rail);
          return ['Minecraft Ekibi', 'Nişancılar', 'Mobil Oyun'].filter((n) => window.__dn.byLabel(rail, `^${n}(,|$)`)).length;
        }, SEL);
        const before = await count();
        const c1 = await clickFound(page, F.railItem, SEL.folderLabel).catch(() => false);
        await sleep(600);
        const mid = await count();
        const c2 = await clickFound(page, F.railItem, SEL.folderLabel).catch(() => false);
        await sleep(600);
        const after = await count();
        record('folder:expand-collapse', c1 && c2 && typeof before === 'number' && before !== mid && after === before && Math.max(before, mid) === 3, `tiles ${before} -> ${mid} -> ${after}`);
      }

      // -- right click a server tile -> context menu
      if (want('menu')) {
        const c = await clickFound(page, F.railItem, '^Kamp Ateşi(,|$)', { button: 'right' }).catch(() => false);
        await sleep(500);
        const m = await menuOpen(page);
        record('menu:server-right-click', c && m === true, `clicked=${c}, menu=${m}`);
        await page.keyboard.press('Escape');
        await sleep(300);
      }

      // -- Arkadaşlar row -> friends page with Etkinlik / Aramalar
      if (want('friends')) {
        await go(page, '/direct');
        const c = await clickFound(page, F.homeItem, SEL.friendsRowLabel).catch(() => false);
        await sleep(900);
        const r = await evalIn(page, (S) => {
          const root = window.__dn.first(S.friendsPage) || document.querySelector('.main-panel, main') || document.body;
          const tab = (re) => Boolean(window.__dn.byLabel(root, re));
          return { page: Boolean(window.__dn.first(S.friendsPage)), activity: tab(S.tabsLabel.activity), calls: tab(S.tabsLabel.calls), url: location.pathname };
        }, SEL);
        record('friends:row-opens-page', c && r && r.page && r.activity && r.calls, JSON.stringify(r));
      }

      // -- Mağaza row -> Settings, shop tab
      if (want('shop')) {
        await go(page, '/direct');
        const c = await clickFound(page, F.homeItem, SEL.shopRowLabel).catch(() => false);
        await sleep(1200);
        // Since 4.5.1 the desk nav row opens the store page in the main area (deskStore.e2e covers it in depth).
        const r = await evalIn(page, () => ({ url: location.pathname, store: Boolean(document.querySelector('.dst')), column: Boolean(document.querySelector('.dnav')) }));
        record('shop:row-opens-store-page', c && r && r.url === '/store' && r.store && r.column, JSON.stringify(r));
      }

      // -- server screenshot: Kamp Ateşi, #genel
      await go(page, `/servers/${fixtures.SRV.kamp}/${fixtures.CH.genel}`);
      await sleep(1500);
      compare('server', path.join(DRAFTS, 'draft-a-server.png'), await shot(page, 'built-server'));

      // harness self-check: the data reached the app (whatever the navigation).
      const data = await evalIn(page, () => {
        const t = document.body.innerText;
        return { genel: /gitar akort edildi/.test(t), kamp: /Kamp Ateşi/.test(t) };
      });
      record('harness:server-data', data && data.genel && data.kamp, JSON.stringify(data));
      const csp = await evalIn(page, () => window.__cspViolations);
      if (Array.isArray(csp) && csp.length) harnessErrors.push(`CSP: ${csp.slice(0, 3).join(', ')}`);
      if (errors.length) harnessErrors.push(`page errors (tauri dark): ${errors.slice(0, 3).join(' | ')}`);
      await ctx.close();
    }

    // ===== 2. Tauri, light: home ==============================================================
    if (scene('light')) {
      const { ctx, page } = await open({ kind: 'tauri', theme: 'light' });
      if (VOICE) await joinVoice(page);
      await go(page, '/direct');
      await sleep(800);
      compare('light', path.join(DRAFTS, 'draft-a-light.png'), await shot(page, 'built-light'));
      await ctx.close();
    }

    // ===== 3. Switch off: old NavigationRail, and the data in the old list ====================
    if (scene('off')) {
      const { ctx, page, errors } = await open({ kind: 'tauri', theme: 'dark', deskNavOverride: '0' });
      const r = await evalIn(page, (S) => ({ old: Boolean(window.__dn.first(S.oldRail)), dnav: Boolean(window.__dn.first(S.rail)), cls: document.documentElement.classList.contains('desknav') }), SEL);
      record('switch:off-shows-old-rail', r && r.old && !r.dnav && !r.cls, JSON.stringify(r));
      await shot(page, 'built-switch-off');
      // harness: the old list really shows the fixture data.
      const listed = await evalIn(page, () => {
        const t = document.body.innerText;
        return ['Mert Aydın', 'Zeynep Kaya', 'Elif Şahin', 'Can Demir', 'Burak Tan', 'Ece Yıldız', 'Arda Koç'].filter((n) => !t.includes(n));
      });
      record('harness:old-list-shows-dms', Array.isArray(listed) && !listed.length, Array.isArray(listed) && listed.length ? `missing ${listed.join(', ')}` : '');
      const extra = await evalIn(page, () => ({
        draft: /o linki atar mısın/.test(document.body.innerText),
        unreadBadges: document.querySelectorAll('.unread-badge, .conv-unread, [class*="unread-badge"]').length,
      }));
      record('harness:old-list-draft-and-unread', extra && extra.draft && extra.unreadBadges > 0, JSON.stringify(extra));
      await go(page, '/groups');
      await sleep(800);
      const groups = await evalIn(page, () => ['Akşam Ekibi', 'Ders Grubu 11-B', 'Kampüs Ağı', 'Kamp Planı'].filter((n) => !document.body.innerText.includes(n)));
      record('harness:old-list-shows-groups', Array.isArray(groups) && !groups.length, Array.isArray(groups) && groups.length ? `missing ${groups.join(', ')}` : '');
      await go(page, '/servers');
      await sleep(800);
      const servers = await evalIn(page, () => ['Descall Topluluk', 'Kamp Ateşi', 'Yazılım Atölyesi', 'Ders Kampı', 'Müzik Odası', 'Oyun'].filter((n) => !document.body.innerText.includes(n)));
      record('harness:old-list-shows-servers', Array.isArray(servers) && !servers.length, Array.isArray(servers) && servers.length ? `missing ${servers.join(', ')}` : '');
      await shot(page, 'built-switch-off-servers');
      if (errors.length) harnessErrors.push(`page errors (switch off): ${errors.slice(0, 3).join(' | ')}`);
      await ctx.close();
    }

    // ===== 4. Plan window over: no Başla row ===================================================
    if (scene('ended')) {
      b.setWorld('ended');
      const { ctx, page } = await open({ kind: 'tauri', theme: 'dark' });
      await installSel(page);
      await go(page, '/direct');
      const r = await evalIn(page, (S) => {
        const col = window.__dn.first(S.homeColumn);
        return { column: Boolean(col), start: Boolean(col && window.__dn.byLabel(col, S.startRowLabel)) };
      }, SEL);
      record('home:no-start-row-after-plan-window', r && r.column && !r.start, JSON.stringify(r));
      await shot(page, 'built-dm-ended');
      await ctx.close();
      b.setWorld('first-day');
    }

    // ===== 5. iPhone web: old phone shell unchanged ============================================
    if (scene('iphone')) {
      const { ctx, page } = await open({ kind: 'web', theme: 'dark', viewport: { width: 390, height: 844 }, device: { isMobile: true, hasTouch: true, userAgent: IPHONE_UA } });
      const r = await evalIn(page, (S) => ({
        desknav: document.documentElement.classList.contains('desknav') || Boolean(document.querySelector('.desknav, .dnav-rail')),
        phoneShell: Boolean(window.__dn.first(S.oldPhoneShell)) || document.documentElement.classList.contains('glass-ui'),
        glassUi: document.documentElement.classList.contains('glass-ui'),
      }), SEL);
      record('iphone:old-phone-shell', r && !r.desknav && r.phoneShell, JSON.stringify(r));
      await shot(page, 'built-iphone');
      await ctx.close();
    }

    // ===== 6. iPad landscape web, touch, on by itself (no override) ===========================
    if (scene('ipad')) {
      const { ctx, page } = await open({ kind: 'web', theme: 'dark', viewport: { width: 1180, height: 820 }, device: { isMobile: true, hasTouch: true, userAgent: IPAD_UA } });
      await installSel(page);
      await go(page, '/direct');
      const r = await evalIn(page, (S) => ({ rail: Boolean(window.__dn.first(S.rail)), cls: document.documentElement.classList.contains('desknav'), glassDesktop: document.documentElement.classList.contains('glass-desktop') }), SEL);
      record('ipad:new-nav-renders', r && r.rail && r.cls, JSON.stringify(r));
      await shot(page, 'built-ipad');
      const cdp = await ctx.newCDPSession(page);
      const longPress = async (finder, arg) => {
        const c = await page.evaluate(([f, s, a]) => {
          // eslint-disable-next-line no-new-func
          const el = new Function('SEL', 'arg', `return (${f})(SEL, arg);`)(s, a);
          return el ? window.__dn.centre(el) : null;
        }, [finder.toString(), SEL, arg]);
        if (!c) return false;
        const pt = [{ x: c.x, y: c.y, radiusX: 4, radiusY: 4, force: 1, id: 1 }];
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
        await sleep(750);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await sleep(500);
        return true;
      };
      const tap = async (finder, arg) => {
        const c = await page.evaluate(([f, s, a]) => {
          // eslint-disable-next-line no-new-func
          const el = new Function('SEL', 'arg', `return (${f})(SEL, arg);`)(s, a);
          return el ? window.__dn.centre(el) : null;
        }, [finder.toString(), SEL, arg]);
        if (!c) return false;
        await page.touchscreen.tap(c.x, c.y);
        await sleep(900);
        return true;
      };
      const lp1 = await longPress(F.railItem, '^Kamp Ateşi(,|$)');
      const m1 = await menuOpen(page);
      record('ipad:long-press-server-menu', lp1 && m1 === true, `pressed=${lp1}, menu=${m1}, url=${await pathName(page)}`);
      await page.keyboard.press('Escape');
      // The server menu leaves with an exit animation: the next hold must not land on it.
      await page.waitForFunction((S) => !window.__dn.first(S.contextMenu) && !window.__dn.first(['.svh-mi']), SEL, { timeout: 3000 }).catch(() => {});
      await sleep(300);
      if (DEBUG) await page.evaluate(() => { window.__evlog = []; const t0 = performance.now(); for (const ty of ['pointerdown','pointerup','pointercancel','touchstart','touchend','mousedown','mouseup','click','contextmenu']) window.addEventListener(ty, (e) => window.__evlog.push([Math.round(performance.now() - t0), ty, e.pointerType || '', (e.target && (e.target.className || e.target.tagName) || '').toString().slice(0, 40), e.defaultPrevented]), true); });
      const lp2 = await longPress(F.homeLeaf, 'Mert Aydın');
      if (DEBUG) log('evlog', JSON.stringify(await page.evaluate(() => window.__evlog)));
      const m2 = await menuOpen(page);
      record('ipad:long-press-conversation-menu', lp2 && m2 === true, `pressed=${lp2}, menu=${m2}, url=${await pathName(page)}`);
      await page.keyboard.press('Escape');
      await sleep(300);
      const t = await tap(F.railItem, '^Kamp Ateşi(,|$)');
      const col = await present(page, 'serverColumn');
      record('ipad:tap-server-opens-column', t && col === true, `tapped=${t}, column=${col}, url=${await pathName(page)}`);
      await ctx.close();
    }

    // ===== contrast: every text / icon on every theme ========================================
    if (scene('contrast')) {
      const { ctx, page } = await open({ kind: 'tauri', theme: 'dark' });
      await installSel(page);
      const all = contrast.themeList(FE);
      const only = (process.env.DESCALL_E2E_THEMES || '').split(',').map((x) => x.trim()).filter(Boolean);
      const themes = only.length ? all.filter((t) => only.includes(t)) : all;
      const app = ['body'];
      const dots = '.dnav-st, .status-dot, .status-indicator, .presence-dot';
      // Popover steps measure only the popover: the page under it was measured by its own step,
      // and text under a menu's drop shadow is not what the reader is looking at.
      const steps = [
        { id: 'home', thumb: true, roots: app, dots, open: async (pg) => { await go(pg, '/direct'); } },
        { id: 'dm', roots: app, dots, open: async (pg) => { await go(pg, `/direct/${fixtures.PEOPLE.mert.username}`); await sleep(800); } },
        { id: 'server', roots: app, dots, open: async (pg) => { await go(pg, `/servers/${fixtures.SRV.kamp}/${fixtures.CH.genel}`); await sleep(900); } },
        { id: 'friends', roots: app, dots, open: async (pg) => { await go(pg, '/direct'); await clickFound(pg, F.homeItem, SEL.friendsRowLabel); await sleep(900); } },
        { id: 'settings-account', roots: app, dots, open: async (pg) => { await go(pg, '/settings/overview'); await sleep(900); } },
        { id: 'settings-appearance', roots: app, dots, open: async (pg) => { await go(pg, '/settings/appearance'); await sleep(900); } },
        { id: 'settings-voice', roots: app, dots, open: async (pg) => { await go(pg, '/settings/voice'); await sleep(900); } },
        { id: 'hover-card', roots: ['.user-hover-card'], dots, open: async (pg) => {
          await go(pg, `/direct/${fixtures.PEOPLE.mert.username}`); await sleep(800);
          const av = await pg.$('.message-swipe-wrap:not(.own) .message-avatar, .message-avatar');
          if (av) { const b = await av.boundingBox(); if (b) await pg.mouse.move(b.x + b.width / 2, b.y + b.height / 2); }
          await sleep(900);
        } },
        { id: 'new-chat', roots: ['.nc-sheet'], dots, open: async (pg) => {
          await go(pg, '/direct'); await sleep(500);
          const btn = await pg.$('.dnav-lsec .dnav-ibtn');
          if (btn) await btn.click();
          await sleep(800);
        } },
        { id: 'server-menu', roots: ['.ctxm'], dots, open: async (pg) => {
          await pg.keyboard.press('Escape'); await sleep(200); await pg.keyboard.press('Escape');
          await go(pg, '/direct'); await sleep(500);
          const hit = await clickFound(pg, F.railItem, '^Kamp Ateşi(,|$)', { button: 'right' }).catch(() => false);
          await sleep(700);
          const open = await pg.evaluate(() => Boolean(document.querySelector('.ctxm')));
          await sleep(900);
          const still = await pg.evaluate(() => Boolean(document.querySelector('.ctxm')));
          if (!open || !still) log(`contrast: server menu not up (tile found: ${hit}, opened: ${open}, still open: ${still})`);
        } },
      ];
      const onlySteps = (process.env.DESCALL_E2E_STEPS || '').split(',').map((x) => x.trim()).filter(Boolean);
      const runSteps = onlySteps.length ? steps.filter((st) => onlySteps.includes(st.id)) : steps;
      const res = await contrast.runContrast({ page, sleep, log, themes, steps: runSteps, shotsDir: process.env.DESCALL_E2E_CONTRAST_SHOTS || '', readPngBuffer: (buf) => { const png = PNGJS.sync.read(buf); return { width: png.width, height: png.height, data: png.data }; } });
      for (const theme of themes) {
        const t = res.perTheme[theme];
        const w = t && t.worst;
        record(`contrast:${theme}`, Boolean(t) && t.fails === 0, t ? `${t.measured} measured, ${t.fails} below target${w ? `; worst ${w.ratio}:1 < ${w.target} ${w.kind} "${w.text}" ${w.what} [${w.step}]` : ''}` : 'not measured');
      }
      const reportFile = path.join(OUT, 'contrast-report.json');
      const perTheme = Object.fromEntries(Object.entries(res.perTheme).map(([k, v]) => [k, { measured: v.measured, fails: v.fails, worst: v.worst, worstByKind: v.worstByKind }]));
      fs.writeFileSync(reportFile, `${JSON.stringify({ generatedAt: new Date().toISOString(), dist: DIST, targets: contrast.TARGET, themes, perTheme, failures: res.failures }, null, 1)}\n`);
      log(`contrast report ${reportFile}`);
      // Thumbnails for e2e/deskNav/contrastMerge.cjs (theme shards run in parallel).
      fs.mkdirSync(path.join(OUT, 'thumbs'), { recursive: true });
      for (const [id, buf] of Object.entries(res.thumbs)) fs.writeFileSync(path.join(OUT, 'thumbs', `${id}.png`), buf);
      const sheetPage = await ctx.newPage();
      await contrast.contactSheet(sheetPage, res.thumbs, res.perTheme, path.join(OUT, 'themes-contrast.png'));
      log(`contrast sheet ${path.join(OUT, 'themes-contrast.png')}`);
      await ctx.close();
    }

    // ===== 7. Tablets and phones turn the switch on / off by themselves ========================
    // Owner (4.5.0): iPad (app and Safari) and Android tablets get the new navigation, phones
    // never. No `descall:desknav` override anywhere here: lib/deskNav.js DESK_NAV_TABLETS.
    if (scene('tablets')) {
      const LAND = { width: 1180, height: 820 };
      const PORTRAIT = { width: 820, height: 1180 };
      const touch = (userAgent) => ({ isMobile: true, hasTouch: true, userAgent });
      const cases = [
        { id: 'ipad-safari-landscape', want: true, viewport: LAND, device: touch(IPAD_UA), maxTouchPoints: 5 },
        { id: 'ipad-safari-portrait', want: true, viewport: PORTRAIT, device: touch(IPAD_UA), maxTouchPoints: 5 },
        { id: 'ipados-desktop-ua-landscape', want: true, viewport: LAND, device: touch(IPADOS_DESKTOP_UA), maxTouchPoints: 5 },
        { id: 'ipados-desktop-ua-portrait', want: true, viewport: PORTRAIT, device: touch(IPADOS_DESKTOP_UA), maxTouchPoints: 5 },
        { id: 'ipad-app-landscape', want: true, viewport: LAND, device: touch(IPAD_APP_UA), maxTouchPoints: 5, native: 'ios' },
        { id: 'ipad-app-portrait', want: true, viewport: PORTRAIT, device: touch(IPAD_APP_UA), maxTouchPoints: 5, native: 'ios' },
        { id: 'android-tablet-browser', want: true, viewport: { width: 1280, height: 800 }, device: touch(ANDROID_TABLET_UA), maxTouchPoints: 10 },
        { id: 'android-tablet-app', want: true, viewport: { width: 1280, height: 800 }, device: touch(ANDROID_TABLET_UA), maxTouchPoints: 10, native: 'android' },
        { id: 'iphone-safari', want: false, viewport: { width: 390, height: 844 }, device: touch(IPHONE_UA), maxTouchPoints: 5 },
        { id: 'iphone-app', want: false, viewport: { width: 390, height: 844 }, device: touch(IPHONE_UA), maxTouchPoints: 5, native: 'ios' },
        { id: 'android-phone-app', want: false, viewport: { width: 412, height: 915 }, device: touch(ANDROID_PHONE_UA), maxTouchPoints: 10, native: 'android' },
        // iPad mini portrait (744 pt) is the phone layout by design (lib/deviceLayout.js).
        { id: 'ipad-mini-portrait', want: false, viewport: { width: 744, height: 1133 }, device: touch(IPAD_UA), maxTouchPoints: 5 },
      ];
      for (const c of cases) {
        if (!want(`tablet:${c.id}`)) continue;
        let ctx = null;
        try {
          const opened = await open({ kind: 'web', theme: 'dark', viewport: c.viewport, device: c.device, maxTouchPoints: c.maxTouchPoints, native: c.native || null });
          ctx = opened.ctx;
          const page = opened.page;
          await installSel(page);
          await waitFor(page, (w) => document.documentElement.classList.contains('desknav') === w, c.want, 4000);
          const r = await evalIn(page, (S) => ({
            desknav: document.documentElement.classList.contains('desknav'),
            rail: Boolean(window.__dn.first(S.rail)),
            glassDesktop: document.documentElement.classList.contains('glass-desktop'),
            glassUi: document.documentElement.classList.contains('glass-ui'),
            override: localStorage.getItem('descall:desknav'),
            platform: window.Capacitor && window.Capacitor.getPlatform ? window.Capacitor.getPlatform() : 'none',
            mtp: navigator.maxTouchPoints,
            root: (document.querySelector('.app-root') || {}).className || null,
          }), SEL);
          const pass = r && typeof r === 'object' && r.override == null && (c.want ? r.desknav && r.rail && r.glassDesktop : !r.desknav && !r.rail);
          record(`tablet:${c.id}`, pass, `want=${c.want} ${JSON.stringify(r)}`);
          if (!pass) await shot(page, `fail-${c.id}`);
          if (c.want && /landscape|tablet-app/.test(c.id)) await shot(page, `built-${c.id}`);
        } catch (err) {
          record(`tablet:${c.id}`, false, String(err && err.message || err).split('\n')[0]);
        } finally {
          if (ctx) await ctx.close().catch(() => {});
        }
      }
    }
  } catch (err) {
    harnessErrors.push(String(err && err.stack || err).split('\n').slice(0, 3).join(' '));
  }

  await browser.close().catch(() => {});
  b.server.close();
  const passed = results.filter((r) => r.pass).length;
  const report = {
    generatedAt: new Date().toISOString(),
    dist: DIST,
    regions: DEFAULT_REGIONS,
    visuals,
    checks: results,
    summary: { passed, total: results.length, harnessErrors },
  };
  fs.writeFileSync(path.join(OUT, 'desknav-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  log(`report ${path.join(OUT, 'desknav-report.json')}`);
  if (harnessErrors.length) log(`HARNESS ERRORS\n  - ${harnessErrors.join('\n  - ')}`);
  log(`SUMMARY ${passed}/${results.length} checks passed`);
  process.exit(harnessErrors.length ? 2 : STRICT && passed < results.length ? 1 : 0);
}

// e2e/deskStore.e2e.cjs reuses the stand-in backend, the Tauri context and the image diff.
module.exports = { boot, makeContext, pageHelpers, diffImages, readPng, writePng, fixtures, tauri, ORIGIN, API, IPHONE_UA, IPAD_UA, FIXED_NOW, PORT, DIST, hasPng: () => Boolean(PNGJS) };

if (require.main === module) {
  main().catch((err) => {
    log(`FAIL ${err && err.stack || err}`);
    process.exit(2);
  });
}
