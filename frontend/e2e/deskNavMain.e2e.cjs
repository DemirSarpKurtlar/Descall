'use strict';

/**
 * New desktop navigation, draft A (docs/design/desktop-nav/draft-a.*): the Arkadaşlar page
 * in the main area and the bottom-left user + voice panel.
 *
 * Real built app against the local mock backend (perf/mockBackend.cjs) with a small
 * synthetic account (8 friends, 2 friend requests, 1 message request, 1 sent request,
 * 2 servers, one with a voice channel) and a tiny server voice relay so the panel can be
 * seen connected. localStorage "descall:desknav" = "1" before load. Every other URL is
 * aborted, nothing leaves the machine. Checks:
 *   - /friends opens the page: pill + Arkadaşlar / Etkinlik / Aramalar tabs, requests,
 *     sent requests, friends (online first, presence dots, custom status, message + call
 *     always visible), invite card, quick add; search filters (Turkish-insensitive);
 *   - accept / decline / message-request accept / cancel reach the socket and the rows go;
 *   - right click and a touch long press on a friend open the row menu;
 *   - "Arkadaş ekle" opens the add sheet; Etkinlik / Aramalar switch the body and the URL;
 *   - user panel: idle = me row only (36 px avatar, mic / headphones / settings 32 px),
 *     right click on the mic opens the device menu, joined = "Sese bağlı" voice row with
 *     share + hang-up, hang-up leaves;
 *   - "descall:desknav" = "0": the old panel (.uvp-user) and no page.
 * Screenshots (1440x900, dark + light) go to docs/design/desktop-nav/built-main-*.png.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 \
 *     npx vite build --outDir dist-e2e-dnav-main
 *   node e2e/deskNavMain.e2e.cjs --dist=dist-e2e-dnav-main [--out=../docs/design/desktop-nav] [--themes=dark,light]
 * Env: PLAYWRIGHT_CORE, CHROME_PATH. Prints "deskNavMain: ok" or the failures and exits 1.
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e-dnav-main'));
const OUT = path.resolve(args.out || path.join(__dirname, '../../docs/design/desktop-nav'));
const PORT = Number(args.port || 5361);
const THEMES = String(args.themes || 'dark,light').split(',');
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';

const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ME = { ...mock.ME, displayName: 'Deniz', display_name: 'Deniz', username: 'deniz' };
const person = (n, displayName, username, extra = {}) => ({ id: uid(n), username, displayName, display_name: displayName, avatarUrl: null, createdAt: '2025-02-22T10:00:00.000Z', ...extra });
const FRIENDS = [
  person(201, 'Mert Aydın', 'mert', { customStatus: 'Akşam girelim mi?' }),
  person(202, 'Zeynep Kaya', 'zeynep'),
  person(203, 'Elif Şahin', 'elif', { customStatus: 'Ders çalışıyorum' }),
  person(204, 'Can Demir', 'can'),
  person(205, 'Ece Yıldız', 'ece'),
  person(206, 'Burak Tan', 'burak'),
  person(207, 'Arda Koç', 'arda'),
  person(208, 'İrem Öz', 'irem'),
];
const STATUS = { 201: 'online', 202: 'online', 203: 'idle', 204: 'dnd', 205: 'online' };
const REQUESTS = [person(301, 'Onur Çelik', 'onur'), person(302, 'Selin Ak', 'selin')];
const MSG_REQUESTS = [{ ...person(303, 'Defne Yalın', 'defne'), preview: 'Selam, sunucuda görmüştüm seni' }];
const OUTGOING = [person(304, 'Kaan Er', 'kaan')];

const sv = (id, name, channels) => ({
  id, name, iconUrl: null, ownerId: ME.id, isOwner: true, memberCount: 24, listPosition: 0, notificationLevel: 'all',
  channels: channels.map((c, i) => ({ serverId: id, position: i, parentId: null, topic: null, slowmodeSeconds: 0, nsfw: false, ...c })),
  roles: [{ id: `${id}-everyone`, name: '@everyone', isEveryone: true, permissions: '0', position: 0 }],
  myPermissions: { bits: '8', isOwner: true, flags: { ADMINISTRATOR: true, VIEW_CHANNEL: true, SEND_MESSAGES: true, CONNECT: true, SPEAK: true } },
});
const SERVERS = [
  sv('s-dnav-1', 'Akşam Ekibi', [{ id: 's-dnav-1-t', name: 'genel', type: 'text' }, { id: 's-dnav-1-v', name: 'Sohbet', type: 'voice' }]),
  sv('s-dnav-2', 'Müzik', [{ id: 's-dnav-2-t', name: 'genel', type: 'text' }]),
];
const VOICE = { server: SERVERS[0], channel: SERVERS[0].channels[1] };

const received = [];
function onSocket(socket) {
  socket.emit('connected', { user: ME, message: 'ok' });
  socket.emit('friend:list', FRIENDS.map((f, i) => ({ ...f, lastMessage: 'Görüşürüz', lastActivity: new Date(Date.now() - i * 600000).toISOString() })));
  socket.emit('friend:requests', REQUESTS);
  socket.emit('friend:outgoing', OUTGOING);
  socket.emit('dm:requests', MSG_REQUESTS);
  socket.emit('users:update', [mock.sender(ME), ...FRIENDS.map(mock.sender)].map((u) => {
    const n = Number(u.id.slice(-3));
    return { ...u, status: u.id === ME.id ? 'online' : STATUS[n] || 'offline' };
  }).filter((u) => u.status !== 'offline'));
  for (const ev of ['friend:accept', 'friend:decline', 'friend:cancel', 'dm:request:accept', 'dm:request:decline', 'friend:request']) {
    socket.on(ev, (p) => received.push({ ev, p }));
  }
  socket.on('server:voice:join', ({ serverId, channelId } = {}) => {
    socket.emit('server:voice:joined', { channelId, serverId, channelName: VOICE.channel.name, channelType: 'voice', participants: [], canSpeak: true, canStream: true });
  });
  socket.on('server:voice:leave', () => {});
}
const extraApi = (p) => {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/friends\/requests$/.test(p)) return { requests: REQUESTS };
  if (/\/friends(\/list)?$/.test(p)) return { friends: FRIENDS };
  if (/\/dm\/previews$/.test(p)) return { dmPreviewsByPeer: {}, dmLastActivityByPeer: {}, previews: {} };
  if (/\/api\/servers\/my$/.test(p)) return { servers: SERVERS, ownedCount: 2, maxOwned: 100 };
  const m = p.match(/\/api\/servers\/([^/]+)$/);
  if (m) { const s = SERVERS.find((x) => x.id === m[1]); if (s) return { server: s }; }
  if (/\/groups(\/my)?$/.test(p)) return { groups: [] };
  if (/\/webrtc\/media-config$/.test(p)) return { mode: 'mesh' };
  if (/\/webrtc\/ice-config$/.test(p)) return { iceServers: [] };
  if (/\/calls(\/history)?$/.test(p)) return { calls: [] };
  return undefined;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST} (see the header)`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi, onSocket });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--lang=tr-TR', '--font-render-hinting=none', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  const fails = [];
  const ok = (cond, msg) => { if (cond) console.log(`  ok - ${msg}`); else { fails.push(msg); console.log(`  FAIL - ${msg}`); } };

  const open = async ({ theme = 'dark', desknav = '1', touch = false, route = '/friends' } = {}) => {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, hasTouch: touch,
      locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme === 'light' ? 'light' : 'dark',
      permissions: ['microphone'],
    });
    await ctx.route('**/*', (r) => {
      const u = r.request().url();
      if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
      return r.abort();
    });
    await ctx.addInitScript(([api, me, light, dn]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      if (sessionStorage.getItem('dnav-init')) return;
      sessionStorage.setItem('dnav-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      localStorage.setItem('descall:desknav', dn);
      if (light) localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: false }));
    }, [base, ME, theme === 'light', desknav]);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e).slice(0, 200)));
    await page.goto(base + route, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => !document.getElementById('boot-splash'), null, { timeout: 20000 }).catch(() => {});
    await page.waitForSelector('.uvp', { timeout: 20000 }).catch(() => {});
    await sleep(600);
    await page.evaluate(() => { const b = document.querySelector('.app-notif-banner'); const btns = b ? b.querySelectorAll('button') : []; if (btns.length) btns[btns.length - 1].click(); });
    return { ctx, page, errors };
  };
  const go = (page, route) => page.evaluate((r) => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, route);
  const shot = (page, name, clip) => page.screenshot({ path: path.join(OUT, `built-main-${name}.png`), ...(clip ? { clip } : {}) });
  const uvpClip = (page) => page.evaluate(() => {
    const r = document.querySelector('.uvp')?.getBoundingClientRect();
    return r ? { x: Math.max(0, r.left - 8), y: Math.max(0, r.top - 8), width: r.width + 16, height: r.height + 16 } : null;
  });

  try {
    for (const theme of THEMES) {
      console.log(`[${theme}] desknav on`);
      const { ctx, page, errors } = await open({ theme });
      ok(await page.evaluate(() => document.documentElement.classList.contains('desknav')), `${theme}: html.desknav is on`);
      await page.waitForSelector('[data-testid="dnav-friends-page"]', { timeout: 15000 }).catch(() => {});
      const head = await page.evaluate(() => {
        const p = document.querySelector('[data-testid="dnav-friends-page"]');
        const top = p?.querySelector('.dnav-top');
        return {
          page: !!p,
          topH: top ? Math.round(top.getBoundingClientRect().height) : 0,
          pill: p?.querySelector('.dnav-pill')?.textContent.trim(),
          tabs: [...(p?.querySelectorAll('.dnav-seg-btn') || [])].map((b) => b.textContent.trim()),
          selected: p?.querySelector('.dnav-seg-btn[aria-selected="true"]')?.textContent.trim(),
          add: p?.querySelector('[data-testid="dnav-add-friend"]')?.textContent.trim(),
          oldTitle: !!document.querySelector('.main-panel .chat-top-chrome'),
        };
      });
      ok(head.page && head.topH === 60, `${theme}: page with a 60 px header (${head.topH})`);
      ok(head.pill === 'Arkadaşlar', `${theme}: pill "${head.pill}"`);
      ok(head.tabs.join('|') === 'Arkadaşlar3|Etkinlik|Aramalar', `${theme}: tabs ${head.tabs.join(' / ')} (badge 3 on Arkadaşlar)`);
      ok(head.add === 'Arkadaş ekle', `${theme}: "${head.add}" button`);
      const body = await page.evaluate(() => {
        const names = (sel) => [...document.querySelectorAll(`${sel} .dnav-row-name`)].map((e) => e.textContent.trim());
        const rows = [...document.querySelectorAll('[data-testid="dnav-friends"] .dnav-row')];
        return {
          requests: names('[data-testid="dnav-requests"]'),
          sent: names('[data-testid="dnav-sent"]'),
          friends: rows.map((r) => r.querySelector('.dnav-row-name').textContent.trim()),
          dots: rows.map((r) => (r.querySelector('.dnav-dot')?.className || '').replace('dnav-dot status-', '')),
          subs: rows.map((r) => r.querySelector('.dnav-row-sub').textContent.trim()),
          actions: rows.map((r) => [...r.querySelectorAll('.dnav-row-act .dnav-ibtn')].filter((b) => getComputedStyle(b).opacity !== '0' && b.getBoundingClientRect().width >= 32).length),
          secs: [...document.querySelectorAll('[data-testid="dnav-friends"] .dnav-sec')].map((e) => e.textContent.trim()),
          invite: !!document.querySelector('.dnav-invite .invite-board, .dnav-invite > *'),
          quick: document.querySelector('.dnav-quick b')?.textContent.trim(),
        };
      });
      ok(body.requests.join('|') === 'Onur Çelik|Selin Ak|Defne Yalın', `${theme}: requests ${body.requests.join(', ')}`);
      ok(body.sent.join('|') === 'Kaan Er', `${theme}: sent ${body.sent.join(', ')}`);
      ok(body.friends.slice(0, 5).every((n) => ['Mert Aydın', 'Zeynep Kaya', 'Elif Şahin', 'Can Demir', 'Ece Yıldız'].includes(n)) && body.friends.length === 8, `${theme}: online first (${body.friends.join(', ')})`);
      ok(body.dots.slice(0, 5).every((d) => ['online', 'idle', 'dnd'].includes(d)) && body.dots.slice(5).every((d) => d === 'offline'), `${theme}: dots ${body.dots.join(',')}`);
      ok(body.subs[0] === 'Akşam girelim mi?', `${theme}: custom status as subtitle ("${body.subs[0]}")`);
      ok(body.actions.every((n) => n === 2), `${theme}: message + call visible on every row without hover`);
      ok(/ÇEVRİMİÇİ|Çevrimiçi/i.test(body.secs[0] || '') && body.secs.length === 2, `${theme}: sections ${body.secs.join(' / ')}`);
      ok(body.invite && body.quick, `${theme}: invite card + quick add ("${body.quick}")`);
      await page.mouse.move(5, 5);
      await sleep(300);
      await shot(page, `friends-${theme}`);
      await shot(page, `uvp-idle-${theme}`, await uvpClip(page));

      // User panel, idle.
      const idle = await page.evaluate(() => {
        const u = document.querySelector('.uvp');
        const r = u.getBoundingClientRect();
        const av = u.querySelector('.uvp-avatar')?.getBoundingClientRect();
        return {
          desk: u.classList.contains('is-desk'),
          count: document.querySelectorAll('.uvp').length,
          oldCls: (() => { const o = u.querySelector('.uvp-user, .uvp-idle'); return o ? `${o.tagName}.${o.className} < ${o.parentElement?.className}` : ''; })(),
          voiceRow: !!u.querySelector('.uvp-dvrow'),
          old: !!u.querySelector('.uvp-user, .uvp-idle'),
          radius: getComputedStyle(u).borderTopLeftRadius,
          pad: getComputedStyle(u).padding,
          avatar: av ? Math.round(av.width) : 0,
          btns: [...u.querySelectorAll('.uvp-me > .uvp-dbtn > .uvp-ibtn, .uvp-me > .uvp-ibtn')].map((b) => Math.round(b.getBoundingClientRect().width)),
          name: u.querySelector('.uvp-me-tx b')?.textContent.trim(),
          sub: u.querySelector('.uvp-me-tx small')?.textContent.trim(),
          width: Math.round(r.width),
        };
      });
      ok(idle.desk && !idle.voiceRow && !idle.old, `${theme}: panel is the draft panel (no voice row, no old rows) ${JSON.stringify({ d: idle.desk, v: idle.voiceRow, o: idle.old, n: idle.count, oc: idle.oldCls })}`);
      ok(idle.radius === '22px' && idle.pad === '10px 12px', `${theme}: radius ${idle.radius}, padding ${idle.pad}`);
      ok(idle.avatar === 36 && idle.btns.join(',') === '32,32,32', `${theme}: 36 px avatar, buttons ${idle.btns.join(',')}`);
      ok(idle.name === 'Deniz' && idle.sub === 'Çevrimiçi', `${theme}: "${idle.name}" / "${idle.sub}"`);

      if (theme === THEMES[0]) {
        // Device menu from a right click on the mic.
        await page.locator('.uvp-me .uvp-dbtn').first().click({ button: 'right' });
        await sleep(300);
        ok(await page.evaluate(() => !!document.getElementById('uvp-mic-menu')), 'right click on the mic opens the device menu');
        await page.keyboard.press('Escape');
        await sleep(200);
        // Mute turns red.
        await page.locator('.uvp-me .uvp-dbtn .uvp-ibtn').first().click();
        await sleep(200);
        ok(await page.evaluate(() => document.querySelector('.uvp-me .uvp-dbtn')?.classList.contains('is-off')), 'mute = red mic');
        await page.locator('.uvp-me .uvp-dbtn .uvp-ibtn').first().click();

        // Search filters, Turkish-insensitive.
        await page.locator('.dnav-top .dnav-ibtn').click();
        await page.locator('.dnav-page .dnav-find input').fill('irem');
        await sleep(200);
        const found = await page.evaluate(() => [...document.querySelectorAll('[data-testid="dnav-friends"] .dnav-row-name')].map((e) => e.textContent.trim()));
        ok(found.join('|') === 'İrem Öz', `search "irem" finds ${found.join(', ')}`);
        await page.locator('.dnav-page .dnav-find input').press('Escape');
        await sleep(150);

        // Row menu: right click.
        await page.locator('[data-testid="dnav-friends"] .dnav-row').first().click({ button: 'right' });
        await sleep(300);
        const menu = await page.evaluate(() => [...document.querySelectorAll('.dnav-menu .ctxm-item')].map((e) => e.textContent.trim()));
        ok(menu.length === 4 && menu[0] === 'Mesaj Gönder', `right click opens the row menu (${menu.join(' / ')})`);
        await page.keyboard.press('Escape');
        await sleep(200);

        // Accept / decline / message request / cancel reach the socket.
        const before = received.length;
        await page.locator('[data-request-kind="friend"][data-request-id="' + REQUESTS[0].id + '"] .dnav-btn.pri').click();
        await page.locator('[data-request-kind="friend"][data-request-id="' + REQUESTS[1].id + '"] .dnav-btn.gho').click();
        await page.locator('[data-request-kind="message"] .dnav-btn.pri').click();
        await page.locator('[data-request-kind="sent"] .dnav-btn').click();
        await sleep(500);
        const evs = received.slice(before).map((r) => r.ev);
        ok(['friend:accept', 'friend:decline', 'dm:request:accept', 'friend:cancel'].every((e) => evs.includes(e)), `accept / decline / message request / cancel sent (${evs.join(', ')})`);
        ok(await page.evaluate(() => !document.querySelector('[data-testid="dnav-requests"] [data-request-kind="friend"]')), 'answered requests leave the list');

        // Arkadaş ekle opens the add sheet.
        await page.locator('[data-testid="dnav-add-friend"]').click();
        await page.waitForSelector('.nc-sheet', { timeout: 5000 }).catch(() => {});
        ok(await page.evaluate(() => !!document.querySelector('.nc-sheet')), '"Arkadaş ekle" opens the add sheet');
        await page.keyboard.press('Escape');
        await sleep(400);
      }

      // Tabs.
      await page.locator('.dnav-seg-btn', { hasText: 'Etkinlik' }).click();
      await sleep(600);
      const act = await page.evaluate(() => ({ path: location.pathname, sel: document.querySelector('.dnav-seg-btn[aria-selected="true"]')?.textContent.trim(), view: !!document.querySelector('.dnav-body > .activity-view') }));
      ok(act.path === '/activity' && act.sel === 'Etkinlik' && act.view, `${theme}: Etkinlik tab (${act.path}, activity view ${act.view})`);
      await shot(page, `activity-${theme}`);
      await page.locator('.dnav-seg-btn', { hasText: 'Aramalar' }).click();
      await sleep(600);
      const calls = await page.evaluate(() => ({ path: location.pathname, view: !!document.querySelector('.dnav-body > .calls-view'), hero: [...document.querySelectorAll('.dnav-body .calls-hero')].some((h) => h.getClientRects().length > 0) }));
      ok(calls.path === '/calls' && calls.view && !calls.hero, `${theme}: Aramalar tab (${calls.path}, calls view ${calls.view}, no second title)`);
      await shot(page, `calls-${theme}`);
      await page.locator('.dnav-seg-btn', { hasText: 'Arkadaşlar' }).click();
      await sleep(400);

      // Voice: join the server voice channel, the panel shows the voice row.
      await go(page, `/servers/${VOICE.server.id}/${VOICE.channel.id}`);
      await page.waitForSelector('.server-voice-dock-btn.join', { timeout: 15000 }).catch(() => {});
      await page.locator('.server-voice-dock-btn.join').first().click().catch(() => fails.push(`${theme}: no join button`));
      await page.waitForSelector('.uvp-dvrow', { timeout: 15000 }).catch(() => {});
      await page.waitForFunction(() => /Sese bağlı/.test(document.querySelector('.uvp-dvrow')?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
      await go(page, '/friends');
      await sleep(1200);
      const live = await page.evaluate(() => {
        const row = document.querySelector('.uvp-dvrow');
        const ic = row?.querySelector('.uvp-dv-ic')?.getBoundingClientRect();
        return {
          row: !!row,
          text: row?.querySelector('.uvp-dv-tx b')?.textContent.trim(),
          room: row?.querySelector('.uvp-dv-tx small')?.textContent.trim(),
          ic: ic ? Math.round(ic.width) : 0,
          btns: row ? row.querySelectorAll('.uvp-ibtn').length : 0,
          hang: !!row?.querySelector('.uvp-ibtn.is-hang'),
        };
      });
      ok(live.row && live.text === 'Sese bağlı' && live.ic === 30 && live.btns === 2 && live.hang, `${theme}: voice row "${live.text}" / "${live.room}", tile ${live.ic}, ${live.btns} buttons`);
      await page.mouse.move(5, 5);
      await sleep(300);
      await shot(page, `friends-voice-${theme}`);
      await shot(page, `uvp-voice-${theme}`, await uvpClip(page));
      await page.locator('.uvp-dvrow .uvp-ibtn.is-hang').click().catch(() => {});
      await sleep(800);
      await page.waitForFunction(() => !document.querySelector('.uvp-dvrow'), null, { timeout: 5000 }).catch(() => {});
      const after = await page.evaluate(() => ({ row: !!document.querySelector('.uvp-dvrow'), phase: document.querySelector('.uvp')?.dataset.phase, hidden: document.hidden, cls: document.documentElement.className, dv: document.querySelector('.uvp-dv')?.getAttribute('style') }));
      ok(!after.row, `${theme}: hang-up leaves (voice row gone) ${JSON.stringify(after)}`);
      ok(errors.length === 0, `${theme}: no page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // Touch: long press on a friend opens the same menu, the device menu too.
    {
      console.log('[touch] long press');
      const { ctx, page, errors } = await open({ touch: true });
      await page.waitForSelector('[data-testid="dnav-friends"] .dnav-row', { timeout: 15000 }).catch(() => {});
      const cdp = await ctx.newCDPSession(page);
      const press = async (sel) => {
        const box = await page.locator(sel).first().boundingBox();
        const x = box.x + 40; const y = box.y + box.height / 2;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await sleep(700);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await sleep(300);
      };
      await press('[data-testid="dnav-friends"] .dnav-row');
      const items = await page.evaluate(() => document.querySelectorAll('.dnav-menu .ctxm-item').length);
      ok(items === 4, `long press on a friend opens the row menu (${items} items)`);
      ok(await page.evaluate(() => /^\/friends/.test(location.pathname)), 'the press did not also open the chat');
      await page.keyboard.press('Escape');
      await sleep(200);
      await press('.uvp-me .uvp-dbtn');
      ok(await page.evaluate(() => !!document.getElementById('uvp-mic-menu')), 'long press on the mic opens the device menu');
      ok(errors.length === 0, `touch: no page errors ${errors.join(' | ')}`);
      await ctx.close();
    }

    // Switch off: the old panel and no page.
    {
      console.log('[off] descall:desknav = 0');
      const { ctx, page, errors } = await open({ desknav: '0' });
      await sleep(800);
      const off = await page.evaluate(() => ({
        desknav: document.documentElement.classList.contains('desknav'),
        page: !!document.querySelector('[data-testid="dnav-friends-page"]'),
        oldPanel: !!document.querySelector('.uvp:not(.is-desk) .uvp-user'),
        desk: !!document.querySelector('.uvp.is-desk'),
      }));
      ok(!off.desknav && !off.page && off.oldPanel && !off.desk, `off: old panel, no page (${JSON.stringify(off)})`);
      await shot(page, 'off-dark');
      ok(errors.length === 0, `off: no page errors ${errors.join(' | ')}`);
      await ctx.close();
    }
  } finally {
    await browser.close().catch(() => {});
    srv.close();
  }
  if (fails.length) {
    console.error(`deskNavMain: ${fails.length} failure(s)\n  - ${fails.join('\n  - ')}`);
    process.exit(1);
  }
  console.log(`deskNavMain: ok (${OUT})`);
}

main().catch((err) => { console.error('deskNavMain: FAIL', err && err.stack ? err.stack : err); process.exit(1); });
