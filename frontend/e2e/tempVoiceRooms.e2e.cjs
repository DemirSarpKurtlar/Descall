'use strict';

/**
 * Temporary voice rooms, draft A "Discord gibi" (docs/design/temp-voice-rooms/draft-a.*) in the real
 * built app against the local mock backend (perf/mockBackend.cjs + the temp room routes below).
 * Every other URL is aborted, so nothing leaves the machine. Synthetic data only.
 *
 * Desktop web 1440x900, dark and light:
 *   1. channel list: "Oda oluştur" with its "+" tile and "3 oda", rooms indented under it with
 *      the branch line, crown next to each owner, lock + "3/5", the full and locked room folded
 *      into faces + "dolu · kilitli", an empty room struck through with "boş"
 *   2. "Geçici odalar" settings window (opened from the channel menu): switch, name template with
 *      tags, where rooms open, limit stepper, empty mode, owner rights, live preview, Kaydet;
 *      the left tabs (Genel bakış / İzinler / Kanalı sil / Geçici odalar) swap the right pane of the
 *      SAME window (same node and data-window-id, scrim never removed, no open animation replayed,
 *      no second dialog, focus stays on the pressed tab; owner report Dec 2026)
 *   3. the owner's room: header "Geçici oda · 3 / 5 · kilitli", crown button, the room popover
 *      (name, limit, Açık / Kilitli, people with Devret / remove, Davet et, Odayı kapat)
 *   4. a room I sat in closes: "... kapandı" card
 *   5. "Sese katıl" from the creator's right-click menu opens one room and never joins the
 *      creator itself (the server refuses that join with TEMP_CREATOR and the user saw an error)
 * iPhone 393x852: channel list, the settings page, the room sheet, "Oda artık senin" card.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/tempVoiceRooms.e2e.cjs [--dist=dist-e2e] [--out=/tmp/tvr-e2e] [--shots=../docs/design/temp-voice-rooms]
 * `--shots` also copies the reference screens as built-*.png.
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-tvr-e2e');
const SHOTS = args.shots ? path.resolve(args.shots) : null;
const PORT = Number(args.port || 5361);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/* ---------------- fixtures ---------------- */

const uuid = (n) => `7e7e7e7e-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ME = mock.ME;
const person = (n, displayName) => ({ id: uuid(500 + n), username: displayName.toLowerCase().replace(/[^a-z]/g, ''), displayName, avatarUrl: null });
const P = {
  elif: person(1, 'Elif'), kaan: person(2, 'Kaan'), mert: person(3, 'Mert'), ayse: person(4, 'Ayse'),
  zeynep: person(5, 'Zeynep'), can: person(6, 'Can'), selin: person(7, 'Selin'), onur: person(8, 'Onur'), arda: person(9, 'Arda'),
};
const me = { id: ME.id, username: ME.username, displayName: ME.displayName, avatarUrl: null };
const base = JSON.parse(JSON.stringify(mock.SERVERS[3]));
const SID = base.id;
const ch = (n, o) => ({ id: uuid(n), serverId: SID, topic: null, slowmodeSeconds: 0, nsfw: false, userLimit: 0, ...o });
const CAT_CHAT = ch(1, { name: 'SOHBET', type: 'category', position: 0, parentId: null });
const GENEL = ch(2, { name: 'genel', type: 'text', position: 1, parentId: CAT_CHAT.id });
const PLAN = ch(3, { name: 'kamp-plani', type: 'text', position: 2, parentId: CAT_CHAT.id });
const CAT_VOICE = ch(4, { name: 'SES KANALLARI', type: 'category', position: 3, parentId: null });
const ATES = ch(5, { name: 'Ateş Başı', type: 'voice', position: 4, parentId: CAT_VOICE.id });
const CAT_ROOMS = ch(6, { name: 'ODALAR', type: 'category', position: 5, parentId: null });
const PERMS = { rename: true, limit: true, lock: true, kick: true, transfer: true, hide: false };
const CREATOR = ch(7, { name: 'Oda oluştur', type: 'voice', position: 6, parentId: CAT_ROOMS.id, tempCreator: { template: "{ad}'in odası", placement: 'below', categoryId: null, userLimit: 5, emptyMode: 'now', perms: PERMS } });
const room = (n, o, temp) => ch(n, { type: 'voice', parentId: CAT_ROOMS.id, ...o, temp: { parentId: CREATOR.id, locked: false, hidden: false, emptySince: null, number: n - 7, ...temp } });
const MINE = room(8, { name: "Demir'in odası", position: 7, userLimit: 5 }, { ownerId: ME.id, locked: true });
const MERT = room(9, { name: "Mert'in odası", position: 8 }, { ownerId: P.mert.id });
const ZEYNEP = room(10, { name: 'Zeynep · Minecraft', position: 9, userLimit: 4 }, { ownerId: P.zeynep.id, locked: true });
const CAN = room(11, { name: "Can'ın odası", position: 10, userLimit: 5 }, { ownerId: P.can.id });
const SERVER = { ...base, name: 'Kamp Ateşi', channels: [CAT_CHAT, GENEL, PLAN, CAT_VOICE, ATES, CAT_ROOMS, CREATOR, MINE, MERT, ZEYNEP, CAN] };
const SERVERS = mock.SERVERS.map((s) => (s.id === SID ? SERVER : s));
const voice = {
  [ATES.id]: [P.onur],
  [MINE.id]: [me, P.elif, P.kaan],
  [MERT.id]: [P.mert, P.ayse],
  [ZEYNEP.id]: [P.zeynep, P.can, P.arda, P.selin],
  [CAN.id]: [P.can],
};
const writes = [];
const creatorCfg = { enabled: true, ready: true, maxRooms: 20, config: CREATOR.tempCreator };

function extraApi(p, method) {
  if (/\/api\/servers\/my$/.test(p)) return { servers: SERVERS, ownedCount: 10, maxOwned: 100 };
  if (p === `/api/servers/${SID}`) return { server: SERVER };
  if (p === `/api/servers/${SID}/channels/${CREATOR.id}/temp-creator`) {
    if (method === 'PUT') { writes.push('creator PUT'); return { ...creatorCfg, channel: CREATOR }; }
    return creatorCfg;
  }
  if (p === '/api/webrtc/ice-config') return { iceServers: [{ urls: 'turn:127.0.0.1:3478', username: 'e2e', credential: 'e2e' }], ttl: 3600 };
  if (p === `/api/servers/${SID}/temp-rooms` && method === 'POST') { writes.push('room open'); return { channel: MINE, reused: true }; }
  // The invite list asks which members an invite would take: Onur cannot see the creator.
  if (new RegExp(`^/api/servers/${SID}/temp-rooms/[0-9a-f-]{36}/invitable$`).test(p)) {
    writes.push('room invitable');
    return { invitable: Object.values(P).filter((u) => u.id !== P.onur.id).map((u) => u.id), refused: [P.onur.id] };
  }
  const m = p.match(new RegExp(`^/api/servers/${SID}/temp-rooms/([0-9a-f-]{36})(/\\w+)?$`));
  if (m) { writes.push(`room ${method}${m[2] || ''}`); return { channel: MINE }; }
  if (new RegExp(`^/api/servers/${SID}/members`).test(p)) return { members: Object.values(P).map((u) => ({ userId: u.id, user: u, username: u.username, displayName: u.displayName, roles: [] })), total: 9 };
  if (new RegExp(`^/api/servers/${SID}/channels/[^/]+/messages$`).test(p)) return { messages: [], hasMore: false, reactionsIncluded: true };
  return undefined;
}

const statesNow = () => Object.entries(voice).map(([channelId, members]) => ({ channelId, members, memberCount: members.length }));
const voiceJoins = [];
function onSocket(socket) {
  socket.on('server:voice:join', ({ channelId } = {}) => voiceJoins.push(String(channelId)));
  socket.on('server:voice:subscribe', ({ serverId } = {}) => {
    if (serverId !== SID) return;
    socket.emit('server:voice:states', { serverId: SID, states: statesNow() });
  });
}

/* ---------------- run ---------------- */

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi, onSocket });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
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
    await ctx.addInitScript(([api, user]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(user));
    }, [baseUrl, ME]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${e.message || e}${process.env.TVR_DEBUG ? `\n${String(e.stack || '').slice(0, 900)}` : ''}`));
    if (process.env.TVR_DEBUG) page.on('console', (m) => { if (/error|warn/i.test(m.type())) console.log('[console]', m.text().slice(0, 300)); });
    if (process.env.TVR_DEBUG) page.on('request', (r) => { if (/\/api\/servers/.test(r.url())) console.log('[req]', r.method(), r.url().slice(0, 160)); });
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
  const row = (page, c) => page.locator(`[data-channel-id="${c.id}"]`).first();
  const openAt = async (page, c, label) => {
    await page.goto(`${baseUrl}/servers/${SID}/${c.id}`, { waitUntil: 'load' });
    const ok = await visible(page.locator('.tvr-creator'), 25000);
    check(ok, `${label}: no "Oda oluştur" row (url ${page.url()})`);
    if (!ok) await shot(page, `${label}-fail`);
    await noSplash(page);
    await page.waitForTimeout(900);
    return ok;
  };
  const reveal = (page, c, block = 'start') => page.evaluate(([id, b]) => {
    const el = document.querySelector(`[data-channel-id="${id}"]`);
    const wrap = el?.closest('.tvr-creator, .tvr-room') || el;
    wrap?.scrollIntoView({ block: b });
  }, [c.id, block]).then(() => page.waitForTimeout(250));
  const listChecks = async (page, tag) => {
    check(await visible(page.locator('.tvr-creator .tvr-tile')), `${tag} list: the creator has no "+" tile`);
    check(/4 oda/.test((await page.locator('.tvr-creator').first().textContent()) || ''), `${tag} list: creator does not say "4 oda"`);
    check(await page.locator('.tvr-room.is-nested').count() >= 4, `${tag} list: rooms are not nested under the creator`);
    check(await visible(page.locator('.tvr-crown')), `${tag} list: no owner crown`);
    check(/3\/5/.test((await row(page, MINE).textContent()) || ''), `${tag} list: my room has no 3/5`);
    check(await visible(page.locator('.tvr-fold')), `${tag} list: the full locked room is not folded`);
  };
  const emptyCan = async (page) => {
    // Can leaves his room: it is struck through, then the server closes it.
    voice[CAN.id] = [];
    const since = new Date().toISOString();
    CAN.temp.emptySince = since; // the server row too: a channel refetch must not undo it
    srv.io.emit('server:channel:updated', { serverId: SID, channel: { ...CAN, temp: { ...CAN.temp } } });
    srv.io.emit('server:voice:states', { serverId: SID, states: statesNow() });
    await page.waitForTimeout(150);
  };

  try {
    for (const theme of ['dark', 'light']) {
      const tag = `desktop-${theme}`;
      voice[CAN.id] = [P.can];
      CAN.temp.emptySince = null;
      const { ctx, page } = await newCtx({ viewport: { width: 1440, height: 900 } }, theme);
      if (await openAt(page, GENEL, tag)) {
        await setTheme(page, theme);
        await page.waitForTimeout(300);
        await listChecks(page, tag);
        await reveal(page, CREATOR);
        await shot(page, `${tag}-list`, `${tag}-list`);

        // 2. settings window from the channel menu
        await page.evaluate(([sid, cid]) => window.dispatchEvent(new CustomEvent('descall:temp-creator-settings', { detail: { serverId: sid, channelId: cid } })), [SID, CREATOR.id]);
        const win = page.locator('.tvr-window');
        check(await visible(win), `${tag} 2: the settings window did not open`);
        check(await visible(page.locator('.tvr-window .tvr-preview')), `${tag} 2: no live preview`);
        check(await page.locator('.tvr-window .tvr-tok').count() >= 3, `${tag} 2: no template tags`);
        await page.waitForTimeout(400);
        await shot(page, `${tag}-settings`, `${tag}-settings`);

        // 2b. tabs stay in one window
        await page.evaluate(() => {
          window.__tvrRemoved = 0;
          window.__tvrObs = new MutationObserver((list) => {
            for (const m of list) for (const n of m.removedNodes) {
              if (n.nodeType === 1 && (n.matches?.('.tvr-scrim, .tvr-window') || n.querySelector?.('.tvr-scrim, .tvr-window'))) window.__tvrRemoved += 1;
            }
          });
          window.__tvrObs.observe(document.body, { childList: true, subtree: true });
        });
        const winHandle = await win.first().elementHandle();
        const winId = await win.first().getAttribute('data-window-id');
        check(Boolean(winId), `${tag} 2b: the window has no data-window-id`);
        for (const [tab, pane] of [['overview', '[data-testid="channel-overview-pane"]'], ['perms', '[data-testid="channel-perms-v2"]'], ['delete', '[data-testid="channel-delete-pane"]'], ['temp', '.tvr-preview']]) {
          const btn = page.locator(`.tvr-window .tvr-nav[data-tab="${tab}"]`);
          await btn.click().catch(() => {});
          check(await visible(page.locator(`.tvr-window ${pane}`), 4000), `${tag} 2b ${tab}: the pane did not show inside the window`);
          await page.waitForTimeout(120);
          const st = await page.evaluate(([el, id, t]) => ({
            same: el.isConnected && document.querySelector('.tvr-window') === el,
            id: document.querySelector('.tvr-window')?.getAttribute('data-window-id') === id,
            windows: document.querySelectorAll('.tvr-window').length,
            scrims: document.querySelectorAll('.tvr-scrim').length,
            others: document.querySelectorAll('.server-modal-overlay, .g-alert-scrim').length,
            removed: window.__tvrRemoved,
            anims: [document.querySelector('.tvr-scrim'), el].flatMap((n) => (n ? n.getAnimations() : [])).filter((a) => a.playState === 'running').length,
            current: el.querySelector('.tvr-nav.is-act')?.getAttribute('data-tab'),
            focusOnTab: document.activeElement?.getAttribute?.('data-tab') === t,
          }), [winHandle, winId, tab]);
          check(st.same && st.id, `${tag} 2b ${tab}: the window was replaced`);
          check(st.windows === 1 && st.scrims === 1, `${tag} 2b ${tab}: ${st.windows} windows / ${st.scrims} scrims`);
          check(st.others === 0, `${tag} 2b ${tab}: another dialog opened`);
          check(st.removed === 0, `${tag} 2b ${tab}: the scrim or window left the DOM`);
          check(st.anims === 0, `${tag} 2b ${tab}: the window replays an animation`);
          check(st.current === tab, `${tag} 2b ${tab}: the menu marks ${st.current}`);
          check(st.focusOnTab, `${tag} 2b ${tab}: focus left the pressed tab`);
          if (tab !== 'temp') await shot(page, `${tag}-tab-${tab}`);
        }
        await page.evaluate(() => window.__tvrObs?.disconnect());
        await page.locator('.tvr-wfoot .tvr-btn.is-pri, .tvr-wfoot .tvr-btn').last().click().catch(() => {});
        await page.waitForTimeout(400);
        check(writes.includes('creator PUT'), `${tag} 2: Kaydet sent no request`);
        await page.keyboard.press('Escape').catch(() => {});
        await page.waitForTimeout(300);

        // 3. my room, crown popover
        await page.goto(`${baseUrl}/servers/${SID}/${MINE.id}`, { waitUntil: 'load' });
        await visible(page.locator('.tvr-creator'), 25000);
        await noSplash(page);
        await setTheme(page, theme);
        await page.waitForTimeout(1200);
        const crown = page.locator('[data-tvr-owner-btn]');
        check(await visible(crown), `${tag} 3: no crown button in my room's header`);
        const sub = (await page.locator('.main-panel').first().textContent().catch(() => '')) || '';
        check(/Geçici oda/.test(sub), `${tag} 3: header does not say "Geçici oda"`);
        await crown.first().click().catch(() => {});
        const pop = page.locator('.tvr-pop');
        check(await visible(pop), `${tag} 3: the room popover did not open`);
        check(await pop.locator('.tvr-person').count() >= 3, `${tag} 3: the popover lists fewer than 3 people`);
        await page.waitForTimeout(400);
        await shot(page, `${tag}-room`, `${tag}-room`);
        // 3b. Davet et: people the invite would refuse are greyed, with the reason, no button.
        await pop.locator('button', { hasText: 'Davet et' }).first().click().catch(() => {});
        const onur = pop.locator('[data-testid="tvr-invite-person"][data-refused="1"]');
        check(await visible(onur, 6000), `${tag} 3b: Onur is not marked as not invitable`);
        if (await onur.count()) {
          check(/Onur/.test(await onur.first().textContent()) && /erişimi yok/.test(await onur.first().textContent()), `${tag} 3b: the refused row lacks the name or the reason`);
          check(await onur.first().locator('button').isDisabled(), `${tag} 3b: the refused row can still be invited`);
        }
        const okRows = pop.locator('[data-testid="tvr-invite-person"]:not([data-refused])');
        check((await okRows.count()) >= 1 && !(await okRows.first().locator('button').isDisabled()), `${tag} 3b: invitable people lost their button`);
        check(writes.includes('room invitable'), `${tag} 3b: the list never asked /invitable`);
        await page.keyboard.press('Escape').catch(() => {});
        await page.waitForTimeout(250);

        // 4. a room I sat in empties and closes
        voice[CAN.id] = [P.can, me];
        srv.io.emit('server:voice:states', { serverId: SID, states: statesNow() });
        await page.waitForTimeout(250);
        await row(page, GENEL).click().catch(() => {});
        voice[CAN.id] = [P.can];
        srv.io.emit('server:voice:states', { serverId: SID, states: statesNow() });
        await page.waitForTimeout(200);
        await emptyCan(page);
        check(await visible(row(page, CAN).locator('s')), `${tag} 4: the empty room is not struck through`);
        await reveal(page, CREATOR);
        await shot(page, `${tag}-closing`, `${tag}-closing`);
        srv.io.emit('server:channel:deleted', { serverId: SID, channelId: CAN.id, temp: { closed: true, reason: 'empty', name: CAN.name } });
        check(await visible(page.locator('[data-testid="tvr-closed-toast"], .tvr-toast.is-closed')), `${tag} 4: no "kapandı" card`);
        await page.waitForTimeout(500);
        await shot(page, `${tag}-closed`, `${tag}-closed`);

        // 5. "Sese katıl" on the creator: one room, never a join of the creator
        if (theme === 'dark') {
          const opensBefore = writes.filter((w) => w === 'room open').length;
          voiceJoins.length = 0;
          // A slow network (phone, Render cold path): the room answer comes after the mic is up.
          await page.route(`${baseUrl}/api/servers/${SID}/temp-rooms`, async (r) => { await new Promise((res) => setTimeout(res, 1500)); return r.continue(); });
          await reveal(page, CREATOR);
          // "Sohbeti aç" on a creator must not drop the user into voice (it opened a room, mic on).
          await row(page, CREATOR).click({ button: 'right' }).catch(() => {});
          const chatItem = page.locator('.server-channel-menu [role="menuitem"]').filter({ hasText: 'Sohbeti aç' });
          if (await visible(chatItem, 2000)) {
            await chatItem.first().click().catch(() => {});
            await page.waitForTimeout(2500);
          } else await page.keyboard.press('Escape').catch(() => {});
          check(writes.filter((w) => w === 'room open').length === opensBefore && !voiceJoins.length, `${tag} 5: "Sohbeti aç" on the creator opened a room / joined voice (joins: ${voiceJoins.join(', ') || 'none'})`);
          await page.waitForTimeout(300);
          const joinsFrom = writes.filter((w) => w === 'room open').length;
          voiceJoins.length = 0;
          await row(page, CREATOR).click({ button: 'right' }).catch(() => {});
          const joinItem = page.locator('.server-channel-menu [role="menuitem"]').filter({ hasText: 'Sese katıl' });
          check(await visible(joinItem), `${tag} 5: the creator menu has no "Sese katıl"`);
          await joinItem.first().click().catch(() => {});
          await page.waitForTimeout(4000);
          const opens = writes.filter((w) => w === 'room open').length - joinsFrom;
          if (process.env.TVR_DEBUG) console.log("[tvr5] joins", voiceJoins, "opens", opens);
          check(opens === 1, `${tag} 5: "Sese katıl" opened ${opens} rooms (want 1)`);
          check(!voiceJoins.includes(CREATOR.id), `${tag} 5: the app tried to join the creator itself (joins: ${voiceJoins.join(', ') || 'none'})`);
          check(voiceJoins.includes(MINE.id), `${tag} 5: the app did not join the opened room (joins: ${voiceJoins.join(', ') || 'none'})`);
        }
      }
      await ctx.close();
    }

    // iPhone
    for (const theme of ['dark', 'light']) {
      const tag = `iphone-${theme}`;
      voice[CAN.id] = [P.can];
      CAN.temp.emptySince = null;
      const { ctx, page } = await newCtx({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA }, theme);
      await page.goto(`${baseUrl}/servers/${SID}`, { waitUntil: 'load' });
      let ok = await visible(page.locator('.tvr-creator'), 25000);
      if (!ok) {
        await page.reload({ waitUntil: 'load' });
        ok = await visible(page.locator('.tvr-creator'), 25000);
      }
      check(ok, `${tag}: no "Oda oluştur" row (url ${page.url()})`);
      if (ok) {
        await noSplash(page);
        await setTheme(page, theme);
        await page.waitForTimeout(900);
        await reveal(page, CREATOR);
        await shot(page, `${tag}-list`, `${tag}-list`);
        await page.evaluate(([sid, cid]) => window.dispatchEvent(new CustomEvent('descall:temp-creator-settings', { detail: { serverId: sid, channelId: cid } })), [SID, CREATOR.id]);
        check(await visible(page.locator('.tvr-page')), `${tag}: settings are not a phone page`);
        await page.waitForTimeout(450);
        await shot(page, `${tag}-settings`, `${tag}-settings`);
        await page.keyboard.press('Escape').catch(() => {});
        await page.locator('.tvr-page').first().waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
        await page.evaluate(([sid, rid]) => window.dispatchEvent(new CustomEvent('descall:temp-room-settings', { detail: { serverId: sid, roomId: rid } })), [SID, MINE.id]);
        check(await visible(page.locator('.tvr-sheet')), `${tag}: the room settings are not a sheet`);
        await page.waitForTimeout(450);
        await shot(page, `${tag}-sheet`, `${tag}-sheet`);
        await page.keyboard.press('Escape').catch(() => {});
        await page.waitForTimeout(300);
        srv.io.emit('server:temp-room:owner', { serverId: SID, channelId: MINE.id, name: MINE.name, previousOwnerName: 'Mert', reason: 'owner_left' });
        check(await visible(page.locator('[data-testid="tvr-owner-toast"], .tvr-toast.is-owner')), `${tag}: no "Oda artık senin" card`);
        await page.waitForTimeout(500);
        await shot(page, `${tag}-owner`, `${tag}-owner`);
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
    console.error(`tempVoiceRooms e2e: ${fails.length} problem(s)\n - ${fails.join('\n - ')}`);
    process.exit(1);
  }
  console.log('tempVoiceRooms e2e ok');
}

main().catch((err) => { console.error(err); process.exit(1); });
