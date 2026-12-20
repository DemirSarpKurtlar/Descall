'use strict';

/**
 * Connection bar, draft A "Kutucuk rozeti" (docs/design/connection-bar/draft-a.html).
 * Real built app against the local mock backend (perf/mockBackend.cjs) with a small
 * server voice relay: "Akşam Ekibi / sohbet" with five synthetic members whose shared
 * quality reports arrive over `server:voice:quality` (the same event the real server
 * relays), and their seat summaries in `server:voice:channel-state`.
 *
 * Checks: four bars on every name tag, ms only on Orta / Zayıf (never on the phone),
 * the red edge + "Zayıf bağlantı" chip on the weak member, bars + glass tip in the
 * channel list, the detail card (desktop popover under the tile, iPhone bottom sheet)
 * with ping / loss / jitter / path / 60 s graph, Esc closes it.
 * Nothing leaves the machine; synthetic data only.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/connectionBar.e2e.cjs [--dist=dist-e2e] [--out=../docs/design/connection-bar] [--themes=dark,light] [--port=5361]
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-connection-bar');
const PORT = Number(args.port || 5361);
const THEMES = String(args.themes || 'dark,light').split(',');
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const person = (n, name, username) => ({ id: uid(n), username, displayName: name, display_name: name, avatarUrl: null, status: 'online' });
const AYSE = person(901, 'Ayşe', 'ayse');
const MERT = person(902, 'Mert', 'mert');
const ZEYNEP = person(903, 'Zeynep', 'zeynep');
const KEREM = person(904, 'Kerem', 'kerem');
const ELIF = person(905, 'Elif', 'elif');
const MEMBERS = [AYSE, MERT, ZEYNEP, KEREM, ELIF];
// Wire summaries (l = level 4..1, r = ms, p = loss x10, j = jitter ms, d = relayed).
const NET = {
  [AYSE.id]: { l: 4, r: 38, p: 0, j: 4, d: 0 },
  [MERT.id]: { l: 1, r: 412, p: 92, j: 48, d: 1 },
  [ZEYNEP.id]: { l: 3, r: 146, p: 4, j: 9, d: 0 },
  [KEREM.id]: { l: 2, r: 236, p: 20, j: 22, d: 0 },
  [ELIF.id]: { l: 4, r: 52, p: 0, j: 6, d: 0 },
};
const MUTED = new Set([ZEYNEP.id]);

const SID = 's-aksam';
const CH = (id, name, type, position, parentId = null) => ({ id: `${SID}-${id}`, serverId: SID, name, type, position, parentId, topic: null, slowmodeSeconds: 0, nsfw: false });
const CHANNELS = [
  CH('cat-text', 'Metin kanalları', 'category', 0),
  CH('genel', 'genel', 'text', 1, `${SID}-cat-text`),
  CH('oyun-plani', 'oyun-planı', 'text', 2, `${SID}-cat-text`),
  CH('ekran', 'ekran-görüntüleri', 'text', 3, `${SID}-cat-text`),
  CH('cat-voice', 'Ses kanalları', 'category', 4),
  CH('sohbet', 'sohbet', 'voice', 5, `${SID}-cat-voice`),
  CH('oyun-odasi', 'oyun odası', 'voice', 6, `${SID}-cat-voice`),
  CH('muzik', 'müzik', 'voice', 7, `${SID}-cat-voice`),
];
const VOICE = CHANNELS.find((c) => c.name === 'sohbet');
const SERVER = {
  id: SID, name: 'Akşam Ekibi', iconUrl: null, ownerId: mock.ME.id, isOwner: true, memberCount: 41, listPosition: 0, notificationLevel: 'all', channels: CHANNELS,
  roles: [{ id: `${SID}-everyone`, name: '@everyone', isEveryone: true, permissions: '0', position: 0 }],
  myPermissions: { bits: '8', isOwner: true, flags: { ADMINISTRATOR: true, VIEW_CHANNEL: true, SEND_MESSAGES: true, MANAGE_CHANNELS: true, CONNECT: true, SPEAK: true } },
};

const extraApi = (p) => {
  if (/\/webrtc\/media-config$/.test(p)) return { mode: 'mesh' };
  if (/\/webrtc\/ice-config$/.test(p)) return { iceServers: [] };
  if (/\/api\/servers\/my$/.test(p)) return { servers: [SERVER, ...mock.SERVERS.slice(1, 3)], ownedCount: 3, maxOwned: 100 };
  if (new RegExp(`/api/servers/${SID}$`).test(p)) return { server: SERVER };
  if (new RegExp(`/api/servers/${SID}/members`).test(p)) return { members: [mock.ME, ...MEMBERS].map((u) => ({ ...u, user: u, roles: [] })) };
  return undefined;
};

function voiceRelay() {
  return (socket) => {
    const me = mock.ME;
    const timers = new Set();
    // Signalling RTT of my own row (alone in a mesh room the app pings the socket).
    socket.removeAllListeners('app:ping');
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') setTimeout(() => ack(Date.now()), 26); });
    const seat = (u) => ({ ...u, muted: MUTED.has(u.id), deafened: false, cameraOn: false, isScreenSharing: false, stageRole: 'speaker', net: NET[u.id] });
    const report = (round) => {
      for (const u of MEMBERS) {
        const q = { ...NET[u.id] };
        // A little movement so the 60 s graph has a shape (Mert climbs, like the draft).
        const wobble = [0, 6, -4, 10, -8, 14, 2, 18, -2, 22, 8, 12][round % 12];
        q.r = Math.max(5, q.r + (u === MERT ? Math.round(wobble * 4) - 40 + Math.min(round, 30) * 2 : Math.round(wobble / 3)));
        socket.emit('server:voice:quality', { channelId: VOICE.id, fromUserId: u.id, q });
      }
    };
    socket.on('server:voice:join', ({ serverId, channelId } = {}) => {
      if (channelId !== VOICE.id) return;
      socket.emit('server:voice:joined', { channelId, serverId, channelName: VOICE.name, channelType: 'voice', participants: MEMBERS.map(seat), canSpeak: true, canStream: true });
      const members = [{ ...seat(me), net: { l: 4, r: 28, p: 0, j: 3, d: 0 } }, ...MEMBERS.map(seat)];
      socket.emit('server:voice:channel-state', { serverId: SID, channelId, members, memberCount: members.length });
      let round = 0;
      report(round++);
      const t = setInterval(() => report(round++), 1500);
      timers.add(t);
    });
    socket.on('server:voice:leave', () => { for (const t of timers) clearInterval(t); timers.clear(); });
    socket.on('disconnect', () => { for (const t of timers) clearInterval(t); });
  };
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi, onSocket: voiceRelay() });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  const fails = [];
  const notes = [];
  const expect = (ok, msg) => { if (!ok) { fails.push(msg); console.log(`  x ${msg}`); } };

  const newPage = async (theme, phone) => {
    const ctx = await browser.newContext({
      viewport: phone ? { width: 393, height: 852 } : { width: 1440, height: 900 },
      deviceScaleFactor: phone ? 2 : 1, isMobile: Boolean(phone), hasTouch: Boolean(phone), ...(phone ? { userAgent: IPHONE_UA } : {}),
      locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme === 'light' ? 'light' : 'dark', permissions: ['camera', 'microphone'],
    });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (/^(data|blob):/.test(url) || url.startsWith(base)) return r.continue();
      return r.abort();
    });
    await ctx.addInitScript(([api, me]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
    }, [base, mock.ME]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => notes.push(`pageerror: ${String(e.message || e).slice(0, 160)}`));
    page.on('crash', () => console.log('  ! page crashed'));
    page.on('console', (m) => { if (m.type() === 'error') console.log('  console:', m.text().slice(0, 160)); });
    return { ctx, page };
  };
  const noSplash = (page) => page.waitForFunction(() => !document.querySelector('#boot-splash'), null, { timeout: 15000 }).catch(() => {});
  const setTheme = (page, theme) => page.evaluate((t) => {
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.classList.toggle('theme-light', t === 'light');
    document.documentElement.setAttribute('data-palette', t);
  }, theme);
  const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), scale: 'css' }).catch(() => {});
  const tileOf = (page, name) => page.locator('.server-voice-tile').filter({ has: page.locator('.server-voice-tile-name', { hasText: new RegExp(`^${name}$`) }) }).first();

  const joinRoom = async (page, tag) => {
    await page.goto(`${base}/servers/${SID}/${VOICE.id}`, { waitUntil: 'load' });
    await noSplash(page);
    const join = page.locator('.server-voice-dock-btn.join, .server-voice-join-btn, button:has-text("Katıl")').first();
    await join.waitFor({ timeout: 20000 }).catch(() => fails.push(`${tag}: no join button`));
    await join.click().catch(() => {});
    await page.waitForSelector('.server-voice-tile', { timeout: 15000 }).catch(() => fails.push(`${tag}: no voice tiles`));
    // Three report rounds: levels in, graph has points.
    await page.waitForFunction(() => document.querySelectorAll('.cbar-chip[data-cbar-state="poor"]').length >= 1, null, { timeout: 15000 }).catch(() => fails.push(`${tag}: no weak chip`));
    const fill = Number(process.env.CBAR_FILL_MS || 6000);
    for (let waited = 0; waited < fill; waited += 5000) {
      await page.waitForTimeout(Math.min(5000, fill - waited));
      const heap = await page.evaluate(() => Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576)).catch(() => -1);
      console.log(`  . ${tag}: +${waited + 5000} ms heap ${heap} MB`);
    }
  };

  const checkTags = async (page, tag, phone) => {
    const chips = await page.locator('.server-voice-tile .cbar-chip').count();
    expect(chips === 6, `${tag}: ${chips} name tags with bars (want 6)`);
    // Only what is drawn (a hidden ms reads through innerText too).
    const msText = (name) => tileOf(page, name).locator('.cbar-ms').evaluateAll((els) => els.filter((e) => e.getClientRects().length && getComputedStyle(e).display !== 'none').map((e) => e.textContent).join(' ').trim()).catch(() => '');
    const mert = await msText('Mert');
    const kerem = await msText('Kerem');
    const ayse = await msText('Ayşe');
    if (phone) {
      expect(!mert && !kerem, `${tag}: phone tags show ms ("${mert}" / "${kerem}")`);
    } else {
      expect(/^\d+ ms$/.test(mert), `${tag}: Mert tag ms "${mert}"`);
      expect(/^\d+ ms$/.test(kerem), `${tag}: Kerem tag ms "${kerem}"`);
      expect(!ayse, `${tag}: Ayşe (Mükemmel) shows ms at rest "${ayse}"`);
    }
    const mertTile = tileOf(page, 'Mert');
    expect(await mertTile.locator('.cbar-edge').count() === 1, `${tag}: Mert has no red edge`);
    const bad = await mertTile.locator('.cbar-badchip').innerText().catch(() => '');
    expect(bad.trim() === (phone ? 'Zayıf' : 'Zayıf bağlantı'), `${tag}: weak chip "${bad}"`);
    expect(await tileOf(page, 'Ayşe').locator('.cbar-edge').count() === 0, `${tag}: Ayşe has a red edge`);
    const bars = await tileOf(page, 'Mert').locator('.cbar-sig i.on').count();
    expect(bars === 1, `${tag}: Mert ${bars} bars on (want 1)`);
  };

  const checkCard = async (page, tag, phone) => {
    const sel = phone ? '.cbar-sheet' : '.cbar-pop';
    await page.waitForSelector(sel, { timeout: 5000 }).catch(() => fails.push(`${tag}: card did not open`));
    await page.waitForTimeout(500); // open animation
    const text = await page.locator(sel).innerText().catch(() => '');
    expect(/Mert ile bağlantın/.test(text), `${tag}: card title missing`);
    expect(/\d+ ms/.test(text), `${tag}: card has no ping`);
    expect(/%9,2/.test(text), `${tag}: card loss "%9,2" missing`);
    expect(/48 ms/.test(text), `${tag}: card jitter missing`);
    expect(/Aktarmalı/.test(text), `${tag}: card path missing`);
    expect(/Bağlantıyı yenile/.test(text), `${tag}: refresh button missing`);
    expect(await page.locator(`${sel} .cbar-spark-line`).count() === 1, `${tag}: no 60 s graph line`);
    if (!phone) {
      const g = await page.evaluate(() => {
        const pop = document.querySelector('.cbar-pop').getBoundingClientRect();
        const tile = [...document.querySelectorAll('.server-voice-tile')].find((t) => t.querySelector('.server-voice-tile-name')?.textContent === 'Mert').getBoundingClientRect();
        return { popTop: pop.top, popLeft: pop.left, popW: pop.width, tileBottom: tile.bottom, tileLeft: tile.left };
      });
      notes.push(`${tag}: card ${JSON.stringify(g)}`);
      expect(Math.round(g.popW) === 330, `${tag}: card width ${g.popW}`);
      const tagBottom = await tileOf(page, 'Mert').locator('.server-voice-tile-meta').evaluate((el) => el.getBoundingClientRect().bottom);
      expect(g.popTop >= tagBottom, `${tag}: card covers the name tag`);
    } else {
      const g = await page.evaluate(() => { const r = document.querySelector('.cbar-sheet').getBoundingClientRect(); return { bottom: r.bottom, left: r.left, w: r.width, vh: innerHeight, vw: innerWidth }; });
      expect(Math.abs(g.bottom - g.vh) <= 1 && g.left === 0 && Math.abs(g.w - g.vw) <= 1, `${tag}: sheet not at the bottom edge ${JSON.stringify(g)}`);
    }
  };

  try {
    for (const theme of THEMES) {
      // Desktop 1440 x 900.
      {
        const tag = `desktop-${theme}`;
        const { ctx, page } = await newPage(theme, false);
        await joinRoom(page, tag);
        await setTheme(page, theme);
        await page.waitForTimeout(400);
        await checkTags(page, tag, false);
        const rows = await page.locator('.cbar-rowbars').count();
        expect(rows === 6, `${tag}: ${rows} channel list rows with bars (want 6)`);
        await shot(page, `built-desktop-${theme}-room`);
        await tileOf(page, 'Mert').locator('.cbar-chip').click();
        await checkCard(page, tag, false);
        // Glass tip on the Ayşe row of the channel list (draft shows both at once).
        const row = page.locator('.server-voice-user, .dnav-vu').filter({ has: page.locator('.cbar-rowbars') }).nth(1);
        const labels = await page.locator('.cbar-rowbars').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
        notes.push(`${tag}: row labels ${JSON.stringify(labels)}`);
        await row.hover().catch((e) => fails.push(`${tag}: no Ayşe row bars (${String(e.message).slice(0, 120)})`));
        await page.waitForTimeout(250);
        const tip = await page.locator('.cbar-tip').innerText().catch(() => '');
        expect(/^Ayşe · \d+ ms · Doğrudan$/.test(tip.trim()), `${tag}: row tip "${tip}"`);
        await shot(page, `built-desktop-${theme}`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
        expect(await page.locator('.cbar-pop').count() === 0, `${tag}: Esc did not close the card`);
        // Uvp: four bars + ping.
        const uvp = await page.locator('.uvp .cbar-selfbtn .cbar-sig i').count();
        expect(uvp === 4, `${tag}: bottom-left panel bars ${uvp}`);
        await ctx.close();
      }
      // iPhone 393 x 852.
      {
        const tag = `iphone-${theme}`;
        const { ctx, page } = await newPage(theme, true);
        await joinRoom(page, tag);
        await setTheme(page, theme);
        await page.waitForTimeout(400);
        const glass = await page.evaluate(() => document.documentElement.classList.contains('glass-ui'));
        notes.push(`${tag}: glass-ui ${glass}`);
        await checkTags(page, tag, true);
        await shot(page, `built-iphone-${theme}-room`);
        await tileOf(page, 'Mert').locator('.cbar-chip').tap().catch(() => fails.push(`${tag}: could not tap Mert tag`));
        await checkCard(page, tag, true);
        await page.waitForTimeout(350);
        await shot(page, `built-iphone-${theme}-sheet`);
        await page.locator('.cbar-scrim').click({ position: { x: 20, y: 40 } }).catch(() => {});
        await page.waitForTimeout(250);
        expect(await page.locator('.cbar-sheet').count() === 0, `${tag}: scrim tap did not close the sheet`);
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    srv.close();
  }
  for (const n of notes) console.log(`  . ${n}`);
  if (fails.length) {
    console.error(`connectionBar e2e: ${fails.length} failure(s)`);
    for (const f of fails) console.error(`  x ${f}`);
    process.exit(1);
  }
  console.log(`connectionBar e2e: ok (${OUT})`);
}

main().catch((e) => { console.error(e); process.exit(1); });
