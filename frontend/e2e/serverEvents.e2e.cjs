'use strict';

process.env.TZ = 'Europe/Istanbul'; // fixture times read like the browser's clock

/**
 * Server events, draft A (docs/design/server-events/draft-a.*) in the real built app against the
 * local mock backend (perf/mockBackend.cjs + the event routes below). Every other URL is aborted,
 * so nothing leaves the machine. Synthetic data only.
 *
 * Desktop web 1440x900, dark and light:
 *   1. channel list: "Etkinlikler" row with its count + red dot, the live card with faces and
 *      "Katıl", "CANLI" on the stage channel, the start time on a voice channel starting soon
 *   2. the events window: tabs, live row first with "Sahneye katıl", others with "İlgileniyorum"
 *   3. detail of an upcoming event: cover, time, place, host, interested people, reminder note
 *   4. create in 3 steps (opened by `descall:server-event-create`, the server menu's event):
 *      Yer (voice channel list expands in the card), Ayrıntılar, Önizleme, then Yayınla
 *   5. the in-app reminder card ("Kanala git" / "Etkinliği aç") from `server:event:reminder`
 * iPhone 390x844: channel list, the window as a sheet, the place step, the reminder banner.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/serverEvents.e2e.cjs [--dist=dist-e2e] [--out=/tmp/server-events-e2e] [--shots=../docs/design/server-events]
 * `--shots` also copies the reference screens as built-*.png.
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-server-events-e2e');
const SHOTS = args.shots ? path.resolve(args.shots) : null;
const PORT = Number(args.port || 5361);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/* ---------------- fixtures ---------------- */

const uuid = (n) => `5e5e5e5e-0000-4000-8000-${String(n).padStart(12, '0')}`;
const base = JSON.parse(JSON.stringify(mock.SERVERS[2]));
const SID = base.id;
const CAT = base.channels.find((c) => c.type === 'category');
const STAGE = { id: uuid(901), serverId: SID, name: 'ana-sahne', type: 'stage', position: 1, parentId: CAT.id, topic: null, slowmodeSeconds: 0, nsfw: false };
const VOICE = { id: uuid(902), serverId: SID, name: 'oyun-odasi', type: 'voice', position: 2, parentId: CAT.id, topic: null, slowmodeSeconds: 0, nsfw: false };
const LOUNGE = { id: uuid(903), serverId: SID, name: 'sohbet-salonu', type: 'voice', position: 3, parentId: CAT.id, topic: null, slowmodeSeconds: 0, nsfw: false };
const SERVER = { ...base, name: 'Gece Kuşları', channels: [base.channels[0], base.channels[1], STAGE, VOICE, LOUNGE, ...base.channels.slice(2).filter((c) => c.type !== 'voice')] };
const SERVERS = mock.SERVERS.map((s) => (s.id === SID ? SERVER : s));
const CHAT = SERVER.channels.find((c) => c.type === 'text');
const people = [mock.ME, ...mock.FRIENDS.slice(0, 7)];
const face = (i, friend = false) => ({ id: people[i].id, username: people[i].username, displayName: people[i].displayName, avatarUrl: null, friend });

const MIN = 60000;
const now = Date.now();
const at = (ms) => new Date(ms).toISOString();
const round5 = (ms) => Math.round(ms / (5 * MIN)) * 5 * MIN;
const tomorrowAt = (h, m) => { const d = new Date(now + 86400000); d.setHours(h, m, 0, 0); return d.getTime(); };
const inDaysAt = (days, h, m) => { const d = new Date(now + days * 86400000); d.setHours(h, m, 0, 0); return d.getTime(); };
const ev = (o) => ({
  serverId: SID, description: '', channel: null, locationText: null, coverUrl: null, coverPreset: 'stage', endsAt: null, tz: 'Europe/Istanbul',
  repeat: 'none', repeatUntil: null, status: 'scheduled', nextStarts: [], startedAt: null, creator: face(1), interestedCount: 0, interested: false,
  notify: null, faces: [], friendsInterested: 0, canEdit: true, createdAt: at(now - 86400000), updatedAt: at(now - 86400000), ...o,
});
const liveStart = round5(now - 25 * MIN);
const soonStart = round5(now + 40 * MIN);
const state = {
  events: [
    ev({ id: uuid(1), title: 'Açık mikrofon gecesi', locationKind: 'stage', channelId: STAGE.id, channel: { id: STAGE.id, name: STAGE.name, type: 'stage' }, coverPreset: 'music', startsAt: at(liveStart), endsAt: at(liveStart + 120 * MIN), status: 'live', startedAt: at(liveStart), occurrence: { start: at(liveStart), end: at(liveStart + 120 * MIN), open: false }, interestedCount: 18, interested: true, notify: { before: true, start: true, skipThisTime: false }, faces: [face(2, true), face(3, true), face(4)], friendsInterested: 2, creator: face(0), description: 'Herkes bir şarkı, bir şiir ya da bir hikaye getiriyor. Sıra sahnede.' }),
    ev({ id: uuid(2), title: 'Valorant turnuvası', locationKind: 'voice', channelId: VOICE.id, channel: { id: VOICE.id, name: VOICE.name, type: 'voice' }, coverPreset: 'games', startsAt: at(soonStart), endsAt: at(soonStart + 150 * MIN), occurrence: { start: at(soonStart), end: at(soonStart + 150 * MIN), open: false }, interestedCount: 9, interested: false, faces: [face(5, true), face(6)], friendsInterested: 1, creator: face(2) }),
    ev({ id: uuid(3), title: 'Kitap kulübü: Tutunamayanlar', locationKind: 'voice', channelId: LOUNGE.id, channel: { id: LOUNGE.id, name: LOUNGE.name, type: 'voice' }, coverPreset: 'books', startsAt: at(tomorrowAt(21, 0)), endsAt: at(tomorrowAt(22, 30)), repeat: 'weekly', occurrence: { start: at(tomorrowAt(21, 0)), end: at(tomorrowAt(22, 30)), open: false }, interestedCount: 12, interested: true, notify: { before: true, start: true, skipThisTime: false }, faces: [face(3, true), face(4, true), face(6), face(7)], friendsInterested: 2, creator: face(3), description: 'Bu hafta ilk iki bölümü konuşuyoruz. Okumayan da gelsin, dinlemek serbest.' }),
    ev({ id: uuid(4), title: 'Yılbaşı buluşması', locationKind: 'external', locationText: 'Kadıköy, Moda sahili', coverPreset: 'party', startsAt: at(inDaysAt(5, 19, 30)), occurrence: { start: at(inDaysAt(5, 19, 30)), end: at(inDaysAt(5, 21, 30)), open: true }, interestedCount: 24, faces: [face(2, true), face(5)], friendsInterested: 1, creator: face(1) }),
  ],
  past: [ev({ id: uuid(5), title: 'Film gecesi: Yıldızlararası', locationKind: 'stage', channelId: STAGE.id, channel: { id: STAGE.id, name: STAGE.name, type: 'stage' }, coverPreset: 'film', status: 'ended', startsAt: at(now - 3 * 86400000), occurrence: { start: at(now - 3 * 86400000), end: at(now - 3 * 86400000 + 2 * 3600000), open: false }, interestedCount: 31 })],
  writes: [],
};
const CREATED_ID = uuid(10);
const createdEvent = () => {
  const s = tomorrowAt(20, 0);
  return ev({ id: CREATED_ID, title: 'Kutu oyunu akşamı', locationKind: 'voice', channelId: VOICE.id, channel: { id: VOICE.id, name: VOICE.name, type: 'voice' }, coverPreset: 'cards', startsAt: at(s), occurrence: { start: at(s), end: at(s + 2 * 3600000), open: true }, interestedCount: 1, interested: true, notify: { before: true, start: true, skipThisTime: false }, faces: [face(0)], creator: face(0) });
};
const counts = () => ({ upcoming: state.events.length, interested: state.events.filter((e) => e.interested).length, past: state.past.length });
const CHANNELS = [STAGE, VOICE, LOUNGE].map((c) => ({ id: c.id, name: c.name, type: c.type, canConnect: true }));

function extraApi(p, method, q) {
  if (/\/api\/servers\/my$/.test(p)) return { servers: SERVERS, ownedCount: 10, maxOwned: 100 };
  if (p === `/api/servers/${SID}`) return { server: SERVER };
  if (p === `/api/servers/${SID}/events`) {
    if (method === 'POST') {
      state.writes.push('create');
      const e = createdEvent();
      state.events.push(e);
      return { event: e };
    }
    const scope = q.get('scope') || 'upcoming';
    const events = scope === 'past' ? state.past : scope === 'interested' ? state.events.filter((e) => e.interested) : state.events;
    return { ready: true, scope, events, counts: counts(), badge: { live: 1, upcoming: state.events.length - 1 }, can: { create: true, manage: true }, channels: CHANNELS };
  }
  let m = p.match(new RegExp(`^/api/servers/${SID}/events/([0-9a-f-]{36})/interest$`));
  if (m) {
    const e = state.events.find((x) => x.id === m[1]);
    if (!e) return { error: 'not_found', code: 'not_found' };
    state.writes.push(`interest ${method}`);
    if (method === 'PUT' && !e.interested) Object.assign(e, { interested: true, interestedCount: e.interestedCount + 1, notify: { before: true, start: true, skipThisTime: false } });
    if (method === 'DELETE' && e.interested) Object.assign(e, { interested: false, interestedCount: e.interestedCount - 1, notify: null });
    return { event: e };
  }
  m = p.match(new RegExp(`^/api/servers/${SID}/events/([0-9a-f-]{36})$`));
  if (m) {
    const e = [...state.events, ...state.past].find((x) => x.id === m[1]);
    return e ? { event: e, can: { create: true, manage: true } } : { error: 'not_found', code: 'not_found' };
  }
  m = p.match(new RegExp(`^/api/servers/${SID}/channels/([^/]+)/messages$`));
  if (m) return { messages: [], hasMore: false, reactionsIncluded: true };
  return undefined;
}

function onSocket(socket) {
  socket.on('server:voice:subscribe', ({ serverId } = {}) => {
    if (serverId !== SID) return;
    const members = [2, 3, 4, 5].map((i) => ({ id: people[i].id, username: people[i].username, displayName: people[i].displayName, avatarUrl: null }));
    socket.emit('server:voice:states', { serverId: SID, states: [{ channelId: STAGE.id, members, memberCount: members.length }] });
  });
}

const reminder = (kind) => ({
  kind, serverId: SID, serverName: SERVER.name, eventId: uuid(2), title: 'Valorant turnuvası', locationKind: 'voice', channelId: VOICE.id,
  channelName: VOICE.name, locationText: null, occurrenceStart: at(soonStart), coverPreset: 'games', coverUrl: null,
});

/* ---------------- run ---------------- */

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

  const newCtx = async (opts, theme) => {
    const ctx = await browser.newContext({ ...opts, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (/^(data|blob):/.test(url) || url.startsWith(baseUrl)) return r.continue();
      return r.abort();
    });
    await ctx.addInitScript(([api, me]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
    }, [baseUrl, mock.ME]);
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
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file }).catch(() => {});
    shots.push(file);
    if (SHOTS && ref) fs.copyFileSync(file, path.join(SHOTS, `built-${ref}.png`));
  };
  const check = (ok, label) => { if (!ok) fails.push(label); };
  const visible = (loc, timeout = 8000) => loc.first().waitFor({ state: 'visible', timeout }).then(() => true, () => false);
  const openServer = async (page, label) => {
    await page.goto(`${baseUrl}/servers/${SID}/${CHAT.id}`, { waitUntil: 'load' });
    const ok = await visible(page.locator('[data-testid="sev-entry"]'), 25000);
    check(ok, `${label}: no "Etkinlikler" row in the channel list (url ${page.url()})`);
    await noSplash(page);
    await page.waitForTimeout(800);
    return ok;
  };
  const closeWindow = async (page) => {
    await page.keyboard.press('Escape').catch(() => {});
    await page.locator('[data-testid="sev-window"]').first().waitFor({ state: 'detached', timeout: 4000 }).catch(() => {});
  };

  try {
    const initial = JSON.stringify(state.events);
    for (const theme of ['dark', 'light']) {
      const tag = `desktop-${theme}`;
      state.events = JSON.parse(initial);
      const { ctx, page } = await newCtx({ viewport: { width: 1440, height: 900 } }, theme);
      if (await openServer(page, tag)) {
        await setTheme(page, theme);
        // 1. channel list
        const count = await page.locator('.sev-entry-count').first().textContent().catch(() => '');
        check(count?.trim() === String(state.events.length), `${tag} 1: entry count is "${count}", expected ${state.events.length}`);
        check(await visible(page.locator('.sev-entry-dot')), `${tag} 1: no red dot while an event is live`);
        check(await visible(page.locator('[data-testid="sev-live-card"]')), `${tag} 1: no live card`);
        check(await visible(page.locator('[data-testid="sev-live-card"] .sev-faces .sev-face')), `${tag} 1: the live card has no faces from the channel`);
        check(await visible(page.locator(`[data-channel-id="${STAGE.id}"] [data-testid="sev-channel-live"]`)), `${tag} 1: no CANLI chip on the stage channel`);
        check(await visible(page.locator(`[data-channel-id="${VOICE.id}"] [data-testid="sev-channel-soon"]`)), `${tag} 1: no start time chip on the voice channel`);
        await page.waitForTimeout(300);
        await shot(page, `${tag}-channels`, `${tag}-channels`);

        // 2. list window
        await page.locator('.sev-entry-row').click();
        check(await visible(page.locator('[data-testid="sev-window"]')), `${tag} 2: the events window did not open`);
        const rows = page.locator('[data-testid="sev-row"]');
        check(await visible(rows), `${tag} 2: no event rows`);
        const n = await rows.count();
        check(n === state.events.length, `${tag} 2: ${n} rows, expected ${state.events.length}`);
        check(await rows.first().locator('[data-testid="sev-join"]').count() === 1, `${tag} 2: the live row is not first with a join button`);
        check(await rows.nth(1).locator('[data-testid="sev-interest"]').count() === 1, `${tag} 2: an upcoming row has no "İlgileniyorum"`);
        await page.waitForTimeout(350);
        await shot(page, `${tag}-list`, `${tag}-list`);

        // interest toggle (row 2 is not interested yet)
        await rows.nth(1).locator('[data-testid="sev-interest"]').click();
        await page.waitForTimeout(300);
        check(state.writes.includes('interest PUT'), `${tag} 2: "İlgileniyorum" sent no request`);
        check((await rows.nth(1).locator('[data-testid="sev-interest"]').getAttribute('aria-pressed')) === 'true', `${tag} 2: the button did not switch on`);

        // 3. detail
        await rows.nth(2).locator('.sev-row-open').click();
        check(await visible(page.locator('[data-testid="sev-detail"]')), `${tag} 3: detail did not open`);
        check(await visible(page.locator('.sev-detail-title', { hasText: 'Kitap kulübü' })), `${tag} 3: wrong detail`);
        check(await page.locator('.sev-switch-row[role="switch"]').count() === 3, `${tag} 3: no reminder switches for an interested event`);
        await page.waitForTimeout(350);
        await shot(page, `${tag}-detail`, `${tag}-detail`);
        // live detail
        await page.locator('.sev-detail-cover-top .sev-icon-btn').first().click();
        await rows.first().locator('.sev-row-open').click();
        check(await visible(page.locator('.sev-detail-title', { hasText: 'Açık mikrofon' })), `${tag} 3: live detail did not open`);
        check(await visible(page.locator('[data-testid="sev-detail"] [data-testid="sev-join"]')), `${tag} 3: live detail has no "Sahneye katıl"`);
        await page.waitForTimeout(300);
        await shot(page, `${tag}-live`, `${tag}-live`);
        await closeWindow(page);

        // 4. create flow, opened by the server menu's event
        await page.evaluate((sid) => window.dispatchEvent(new CustomEvent('descall:server-event-create', { detail: { serverId: sid } })), SID);
        check(await visible(page.locator('[data-testid="sev-create-flow"][data-step="0"]')), `${tag} 4: descall:server-event-create did not open the create flow`);
        await page.locator('[data-testid="sev-next"]').click();
        check(await visible(page.locator('[data-testid="sev-error"]')), `${tag} 4: "İleri" without a place shows no error`);
        await page.locator('[data-testid="sev-kind-voice"]').click();
        const opts = page.locator('.sev-kind-channel');
        check(await visible(opts), `${tag} 4: picking "Ses kanalı" did not open the channel list`);
        await opts.first().click();
        await page.waitForTimeout(250);
        await shot(page, `${tag}-create-place`, `${tag}-create-place`);
        await page.locator('[data-testid="sev-next"]').click();
        check(await visible(page.locator('[data-testid="sev-create-flow"][data-step="1"]')), `${tag} 4: did not move to Ayrıntılar`);
        await page.locator('[data-testid="sev-next"]').click();
        check(await visible(page.locator('[data-testid="sev-error"]')), `${tag} 4: an empty title shows no error`);
        await page.locator('[data-testid="sev-title"]').fill('Kutu oyunu akşamı');
        await page.locator('[data-testid="sev-date"]').fill(new Date(tomorrowAt(20, 0)).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }));
        await page.locator('[data-testid="sev-time"]').fill('20:00');
        await page.locator('.sev-seg-btn').nth(1).click();
        await page.locator('.sev-cover-chip').nth(1).click();
        await page.locator('.sev-textarea').fill('Catan, Codenames ve bol kahkaha. Kamera açmak serbest.');
        await page.waitForTimeout(250);
        await shot(page, `${tag}-create-details`, `${tag}-create-details`);
        await page.locator('[data-testid="sev-next"]').click();
        check(await visible(page.locator('[data-testid="sev-create-flow"][data-step="2"]')), `${tag} 4: did not move to Önizleme`);
        check(await visible(page.locator('.sev-preview [data-testid="sev-row"]')), `${tag} 4: preview has no row`);
        await page.waitForTimeout(250);
        await shot(page, `${tag}-create-preview`, `${tag}-create-preview`);
        await page.locator('[data-testid="sev-next"]').click();
        check(await visible(page.locator('[data-testid="sev-detail"] .sev-detail-title', { hasText: 'Kutu oyunu' })), `${tag} 4: publishing did not open the new event`);
        check(state.writes.includes('create'), `${tag} 4: no create request`);
        await closeWindow(page);
        state.events = state.events.filter((e) => e.id !== CREATED_ID);

        // 5. reminder card
        srv.io.emit('server:event:reminder', reminder('pre15'));
        const card = page.locator('[data-testid="sev-remind"]');
        check(await visible(card), `${tag} 5: no reminder card`);
        check(await visible(page.locator('[data-testid="sev-remind-go"]')), `${tag} 5: no "Kanala git" on the reminder`);
        await page.waitForTimeout(400);
        await shot(page, `${tag}-reminder`, `${tag}-reminder`);
        await card.locator('.sev-btn.is-ghost').click();
        check(await visible(page.locator('[data-testid="sev-detail"] .sev-detail-title', { hasText: 'Valorant' })), `${tag} 5: "Etkinliği aç" did not open the event`);
        await closeWindow(page);
      }
      await ctx.close();
    }

    // iPhone
    {
      state.events = JSON.parse(initial);
      const tag = 'iphone';
      const { ctx, page } = await newCtx({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA }, 'dark');
      await page.goto(`${baseUrl}/servers/${SID}`, { waitUntil: 'load' });
      const ok = await visible(page.locator('[data-testid="sev-entry"]'), 25000);
      check(ok, `${tag}: no "Etkinlikler" row (url ${page.url()})`);
      if (ok) {
        await noSplash(page);
        await page.waitForTimeout(800);
        await shot(page, `${tag}-channels`, 'iphone-channels');
        await page.locator('.sev-entry-row').click();
        check(await visible(page.locator('.sev-window.is-phone')), `${tag}: the window is not a phone sheet`);
        await page.waitForTimeout(450);
        await shot(page, `${tag}-list`, 'iphone-list');
        await page.locator('[data-testid="sev-row"]').nth(2).locator('.sev-row-open').click();
        await page.waitForTimeout(400);
        await shot(page, `${tag}-detail`, 'iphone-detail');
        await closeWindow(page);
        await page.evaluate((sid) => window.dispatchEvent(new CustomEvent('descall:server-event-create', { detail: { serverId: sid } })), SID);
        await page.locator('[data-testid="sev-kind-voice"]').click().catch(() => fails.push(`${tag}: no place step`));
        await page.locator('.sev-kind-channel').nth(1).click().catch(() => {});
        await page.waitForTimeout(350);
        await shot(page, `${tag}-create-place`, 'iphone-create-place');
        await page.locator('[data-testid="sev-next"]').click();
        await page.locator('[data-testid="sev-title"]').fill('Kutu oyunu akşamı').catch(() => {});
        await page.waitForTimeout(300);
        await shot(page, `${tag}-create-details`, 'iphone-create-details');
        await closeWindow(page);
        srv.io.emit('server:event:reminder', reminder('start'));
        check(await visible(page.locator('.sev-remind.is-phone')), `${tag}: no reminder banner`);
        await page.waitForTimeout(400);
        await shot(page, `${tag}-reminder`, 'iphone-reminder');
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }

  const relevant = errors.filter((e) => !/ResizeObserver|Failed to fetch|NetworkError|Load failed/i.test(e));
  if (relevant.length) fails.push(...relevant.map((e) => `page error: ${e}`));
  console.log(`shots: ${shots.join(', ')}`);
  if (fails.length) {
    console.error(`serverEvents e2e: ${fails.length} problem(s)\n - ${fails.join('\n - ')}`);
    process.exit(1);
  }
  console.log('serverEvents e2e ok');
}

main().catch((err) => { console.error(err); process.exit(1); });
