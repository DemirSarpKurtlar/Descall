'use strict';

/**
 * Server indicators = Discord, phase 2 (owner ask 17 Dec 2026 "tamamen Discord gibi", draft A
 * "Birebir Discord", descall-report/toplu-surum/22-bildirim-noktalari/). The real built app
 * against the local mock backend (perf/mockBackend.cjs); every other URL is aborted.
 *
 * Desktop (Tauri-like new nav, 1440 x 900, dark):
 *   1. rail: unread = 8 px white pill, open server = 36 px blue pill + its other channels'
 *      mentions, red counts (1 / 9 / 99+), closed folder = sum, muted server = no pill but red
 *   2. column: unread channel = bold + pill, mentions red, muted channel + muted category dim
 *      with bell-slash, a muted category's unread channel shows no pill
 *   3. live: plain message in a muted server = nothing, a mention there = red
 *   4. another device mutes / unmutes a server (server:member:settings) and a category
 *      (server:channel:mute), and reads a channel (server:channel:read): the rail follows
 *   5. "Sessize al" from the menu goes to the account (PATCH mutedUntil, the level untouched);
 *      notification submenu shows the two Discord filters; category menu "Kategoriyi sustur"
 *   6. device-only mute from before (list has mutedUntil: null) is handed over once with
 *      restoreLevel
 * iPhone (393 x 852, glass): server list rows (pill, bold, red = mentions only, muted dim +
 *   bell-slash), the Sunucular tab = total mentions, then the server's channel list.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:<port> VITE_SOCKET_URL=http://127.0.0.1:<port> npx vite build --outDir dist-e2e
 *   node e2e/serverIndicators.e2e.cjs [--dist=dist-e2e] [--port=5361] [--out=/tmp/server-indicators-e2e]
 * PLAYWRIGHT_CORE / CHROME_PATH as in the other e2e scripts (or @sparticuz/chromium via CHROMIUM_PKG).
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || '/tmp/server-indicators-e2e');
const PORT = Number(args.port || 5361);
fs.mkdirSync(OUT, { recursive: true });
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const base = mock.SERVERS[1];
const ch = (sid, id, name, type, position, parentId) => ({ id: `${sid}-${id}`, serverId: sid, name, type, position, parentId: parentId ? `${sid}-${parentId}` : null, topic: null, slowmodeSeconds: 0, nsfw: false });
const basic = (sid) => [ch(sid, 'cat', 'Sohbet', 'category', 0), ch(sid, 'genel', 'genel', 'text', 1, 'cat'), ch(sid, 'duyuru', 'duyurular', 'announcement', 2, 'cat')];
const KA = 'ka';
const kaChannels = [
  ch(KA, 'bilgi', 'Bilgi', 'category', 0), ch(KA, 'duyurular', 'duyurular', 'announcement', 1, 'bilgi'), ch(KA, 'kurallar', 'kurallar', 'text', 2, 'bilgi'),
  ch(KA, 'sohbet', 'Sohbet', 'category', 3), ch(KA, 'genel', 'genel', 'text', 4, 'sohbet'), ch(KA, 'plan', 'kamp-planı', 'text', 5, 'sohbet'),
  ch(KA, 'foto', 'fotoğraflar', 'text', 6, 'sohbet'), ch(KA, 'yemek', 'yemek-listesi', 'text', 7, 'sohbet'), ch(KA, 'eski', 'eski-planlar', 'text', 8, 'sohbet'),
  ch(KA, 'arsiv', 'Arşiv', 'category', 9), ch(KA, 'eski2', 'geçen-yıl', 'text', 10, 'arsiv'),
  ch(KA, 'ses', 'Ses kanalları', 'category', 11), ch(KA, 'ates', 'Ateş Başı', 'voice', 12, 'ses'),
];
const mk = (id, name, listPosition, extra = {}) => ({
  id, name, iconUrl: null, memberCount: 30 + listPosition, listPosition, folderId: null, myPermissions: base.myPermissions, roles: base.roles,
  ownerId: 'x', isOwner: false, notificationLevel: 'all', mutedUntil: null, suppressEveryone: false, suppressRoles: false, channels: basic(id), ...extra,
});
const FOLDER = { id: 'f-oyun', name: 'Oyun', position: 0 };
function makeServers() {
  return [
    mk('dt', 'Descall Topluluk', 0, { memberCount: 1284 }),
    mk(KA, 'Kamp Ateşi', 1, { memberCount: 64, channels: kaChannels }),
    mk('kk', 'Kod Kulübü', 2, { memberCount: 212 }),
    mk('mc', 'Minecraft', 3, { folderId: FOLDER.id, memberCount: 88 }),
    mk('ns', 'Nişancı', 4, { folderId: FOLDER.id, memberCount: 140, notificationLevel: 'mentions' }),
    mk('mo', 'Mobil Oyun', 5, { folderId: FOLDER.id, memberCount: 51, mutedUntil: 'forever' }),
    mk('dk', 'Ders Kampı', 6, { memberCount: 37, mutedUntil: 'forever' }),
    mk('mz', 'Müzik', 7, { memberCount: 509, mutedUntil: 'forever' }),
    mk('vt', 'Valorant TR', 8, { memberCount: 4120 }),
    // Old backend shape (no account prefs): its device-only mute must keep working.
    (() => { const s = mk('kt', 'Kitap Kulübü', 9, { memberCount: 23 }); delete s.mutedUntil; delete s.suppressEveryone; delete s.suppressRoles; return s; })(),
    mk('hv', 'Eski Cihaz Susturması', 10, { memberCount: 12 }), // device mute to hand over
  ];
}
let SERVERS = makeServers();
const UNREAD = {
  'dt-genel': 14, [`${KA}-duyurular`]: 2, [`${KA}-plan`]: 7, [`${KA}-foto`]: 12, [`${KA}-yemek`]: 5, [`${KA}-eski2`]: 3,
  'kk-genel': 4, 'mc-genel': 6, 'ns-genel': 22, 'mo-genel': 40, 'dk-genel': 31, 'mz-genel': 57, 'vt-genel': 300, 'kt-genel': 9, 'hv-genel': 2,
};
const MENTIONS = { [`${KA}-plan`]: 3, 'kk-genel': 1, 'ns-genel': 9, 'dk-genel': 2, 'vt-genel': 120 };
const CHANNEL_MUTES = [`${KA}-yemek`, `${KA}-arsiv`];

function extraApi(p) {
  if (/\/api\/servers\/my$/.test(p)) return { servers: SERVERS, ownedCount: 0, maxOwned: 100 };
  if (/\/api\/servers\/me\/folders$/.test(p)) return { folders: [FOLDER] };
  if (/\/api\/servers\/me\/unread$/.test(p)) return { unread: UNREAD, mentions: MENTIONS };
  if (/\/api\/servers\/me\/channel-mutes$/.test(p)) return { channelIds: CHANNEL_MUTES };
  let m = p.match(/^\/api\/servers\/([^/]+)\/members$/); if (m) return { members: [{ userId: mock.ME.id }] };
  m = p.match(/^\/api\/servers\/([^/]+)\/events$/); if (m) return { ready: true, events: [], counts: {}, can: {}, channels: [] };
  m = p.match(/^\/api\/servers\/([^/]+)$/); if (m) { const s = SERVERS.find((x) => x.id === m[1]); if (s) return { server: s }; }
  return undefined;
}

async function launch() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return pw.chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'], headless: true });
  }
  const pkg = process.env.CHROMIUM_PKG || '/home/user/pwc/node_modules/@sparticuz/chromium/build/index.js';
  const sp = await import(pkg); const chromium = sp.default || sp;
  return pw.chromium.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--no-sandbox'], headless: true });
}

const problems = [];
// Screenshots on a busy machine: long timeout, never fail the run for a picture.
async function shot(page, name, extra = {}) {
  try {
    await page.screenshot({ path: path.join(OUT, name), timeout: 120000, animations: 'disabled', ...extra });
  } catch (e) {
    console.log(`(screenshot ${name} skipped: ${String(e.message || e).split('\n')[0]})`);
  }
}
const results = {};
const check = (cond, msg) => { if (!cond) { problems.push(msg); console.log(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); };

(async () => {
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const browser = await launch();
  const emit = (ev, p) => { for (const s of mock.state.sockets) s.emit(ev, p); };
  const fr = mock.FRIENDS[1];
  let n = 0;

  async function newCtx(dev) {
    const phone = dev === 'iphone';
    const ctx = await browser.newContext({
      viewport: phone ? { width: 393, height: 852 } : { width: 1440, height: 900 },
      deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone, ...(phone ? { userAgent: IPHONE_UA } : {}),
      locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark', permissions: ['notifications'],
    });
    const writes = [];
    await ctx.route('**/*', (r) => {
      const u = r.request().url();
      if (/^(data|blob):/.test(u) || u.startsWith(baseUrl)) return r.continue();
      return r.abort();
    });
    // Account prefs and channel mutes: record the body, answer like the new backend.
    await ctx.route(/\/api\/servers\/[^/]+\/me\/settings$/, async (r) => {
      const sid = r.request().url().match(/servers\/([^/]+)\/me/)[1];
      const body = JSON.parse(r.request().postData() || '{}');
      writes.push({ kind: 'settings', sid, body });
      const s = SERVERS.find((x) => x.id === sid);
      if (s && !('mutedUntil' in s) && body.mutedUntil !== undefined) return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'MUTE_SYNC_UNAVAILABLE', error: 'x' }) });
      const out = { serverId: sid, notificationLevel: body.notificationLevel || (body.restoreLevel && s?.notificationLevel === 'mentions' ? body.restoreLevel : s?.notificationLevel) || 'all',
        mutedUntil: body.mutedUntil !== undefined ? body.mutedUntil : s?.mutedUntil ?? null,
        suppressEveryone: body.suppressEveryone ?? s?.suppressEveryone ?? false, suppressRoles: body.suppressRoles ?? s?.suppressRoles ?? false };
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
    });
    await ctx.route(/\/api\/servers\/[^/]+\/channels\/[^/]+\/mute$/, async (r) => {
      const [, sid, cid] = r.request().url().match(/servers\/([^/]+)\/channels\/([^/]+)\/mute/);
      const body = JSON.parse(r.request().postData() || '{}');
      writes.push({ kind: 'mute', sid, cid, body });
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ serverId: sid, channelId: cid, muted: Boolean(body.muted) }) });
    });
    await ctx.addInitScript(([api, me, phoneDev]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      if (sessionStorage.getItem('si-init')) return;
      sessionStorage.setItem('si-init', '1');
      localStorage.setItem('descall_language', 'tr'); localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token'); localStorage.setItem('descall_user', JSON.stringify(me));
      if (!phoneDev) { localStorage.setItem('descall:glass-desktop', '1'); localStorage.setItem('descall:glass-desktop-lite', '0'); localStorage.setItem('descall:desknav', '1'); }
      localStorage.setItem('descall:desknav:folders-open', '[]');
      // kt: old backend, device-only mute. hv: device-only mute from before the sync (handed over).
      localStorage.setItem('descall.serverMutes.v1', JSON.stringify({ kt: { until: null, prevLevel: 'all' }, hv: { until: null, prevLevel: 'all' } }));
    }, [baseUrl, mock.ME, phone]);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e).slice(0, 300)));
    return { ctx, page, writes, errors };
  }

  // ───────────── Desktop ─────────────
  {
    const { ctx, page, writes, errors } = await newCtx('desktop');
    const slot = (sid) => page.locator(`[data-testid="dnav-rail"] .dnav-ri:has(> .dnav-server-tile[data-server-id="${sid}"])`);
    const tileState = async (sid) => slot(sid).evaluate((e) => ({
      dot: e.classList.contains('is-dot'), act: e.classList.contains('is-act'),
      badge: (e.querySelector('.dnav-bdg')?.textContent || '').trim() || null,
      pill: getComputedStyle(e, '::before').height,
    }));
    const chRow = (cid) => page.locator(`.dnav-chr[data-channel-id="${KA}-${cid}"]`);
    const rowState = async (cid) => chRow(cid).evaluate((e) => ({
      unread: e.classList.contains('is-unread'), muted: e.parentElement.classList.contains('is-muted'),
      badge: (e.querySelector('.dnav-cbdg')?.textContent || '').trim() || null, bell: Boolean(e.querySelector('.dnav-mut-ic')),
      color: getComputedStyle(e).color, weight: getComputedStyle(e).fontWeight,
    }));
    await page.goto(`${baseUrl}/servers/${KA}/${KA}-genel`, { waitUntil: 'load' });
    await page.locator('[data-testid="dnav-rail"]').waitFor({ timeout: 30000 });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="dnav-rail"] .dnav-ri.is-dot').length > 0 && document.querySelectorAll('.dnav-cbdg').length > 0, null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1500);

    // The pill grows in 0.18 s: let it finish before reading its height.
    await page.waitForFunction(() => {
      const e = document.querySelector('[data-testid="dnav-rail"] .dnav-ri.is-dot');
      return e && getComputedStyle(e, '::before').height === '8px';
    }, null, { timeout: 15000 }).catch(() => {});
    const st = {};
    for (const sid of ['dt', KA, 'kk', 'dk', 'mz', 'vt', 'kt', 'hv']) st[sid] = await tileState(sid);
    results.desktopStart = st;
    check(st.dt.dot && !st.dt.badge && st.dt.pill === '8px', 'DT: unread only = 8 px white pill, no red');
    check(st[KA].act && st[KA].pill === '36px' && st[KA].badge === '3', 'Kamp Ateşi open: 36 px pill + 3 mentions from kamp-planı');
    check(st.kk.dot && st.kk.badge === '1', 'Kod Kulübü: pill + 1');
    check(!st.dk.dot && st.dk.badge === '2', 'Ders Kampı muted (account): no pill, red 2 stays');
    check(!st.mz.dot && !st.mz.badge, 'Müzik muted, only messages: nothing');
    check(st.vt.badge === '99+', 'Valorant: 99+');
    check(!st.kt.dot, 'Kitap Kulübü: old-backend device mute still hides the pill');
    const fold = await page.locator('[data-testid="dnav-rail"] .dnav-fold-ri').evaluate((e) => ({ dot: e.classList.contains('is-dot'), badge: (e.querySelector('.dnav-bdg')?.textContent || '').trim() }));
    check(fold.dot && fold.badge === '9', `closed folder Oyun: pill + 9 (got ${JSON.stringify(fold)})`);
    const rows = {};
    for (const c of ['duyurular', 'kurallar', 'plan', 'foto', 'yemek', 'eski']) rows[c] = await rowState(c);
    results.desktopRows = rows;
    check(rows.duyurular.unread && !rows.duyurular.badge, 'duyurular: announcement unread kept (bold + pill)');
    check(rows.plan.unread && rows.plan.badge === '3', 'kamp-planı: pill + 3');
    check(rows.foto.unread && !rows.foto.badge, 'fotoğraflar: pill, no red');
    check(rows.yemek.muted && !rows.yemek.unread && rows.yemek.bell, 'yemek-listesi muted: no pill, bell-slash');
    check(!rows.eski.unread && !rows.kurallar.unread, 'read channels plain');
    const arsiv = await page.locator('.dnav-cat.is-muted').count();
    check(arsiv === 1, 'Arşiv category muted (bell-slash on the section)');
    await shot(page, 'desktop-dark.png');
    await shot(page, 'desktop-rail.png', { clip: { x: 0, y: 0, width: 400, height: 900 } });

    // Device-only mute handed over once (hv), level restore asked; kt (old backend) untouched.
    const hand = writes.filter((w) => w.kind === 'settings' && w.sid === 'hv');
    check(hand.length === 1 && hand[0].body.mutedUntil === 'forever' && hand[0].body.restoreLevel === 'all', `device mute handed over once (${JSON.stringify(hand.map((w) => w.body))})`);
    check(!writes.some((w) => w.sid === 'kt'), 'old backend server: no hand-over attempt');

    // Live: plain message in a muted server = nothing; mention there = red.
    emit('server:channel:notify', { serverId: 'mz', channelId: 'mz-genel', messageId: `p-${++n}`, senderId: fr.id, from: fr.username, text: 'selam', kind: 'text', serverName: 'Müzik', channelName: 'genel' });
    await page.waitForTimeout(700);
    check(!(await tileState('mz')).dot, 'live plain message in muted Müzik: no pill');
    emit('mention:received', { serverId: 'mz', channelId: 'mz-genel', messageId: `m-${++n}`, from: fr.username, fromId: fr.id, text: '@demir bak', serverName: 'Müzik', channelName: 'genel' });
    await page.waitForTimeout(700);
    check((await tileState('mz')).badge === '1', 'live mention in muted Müzik: red 1');

    // Another device mutes DT (server:member:settings) then unmutes it.
    emit('server:member:settings', { serverId: 'dt', notificationLevel: 'all', mutedUntil: 'forever', suppressEveryone: false, suppressRoles: false });
    await page.waitForTimeout(700);
    check(!(await tileState('dt')).dot, 'DT muted on another device: pill gone here at once');
    emit('server:member:settings', { serverId: 'dt', notificationLevel: 'all', mutedUntil: null, suppressEveryone: false, suppressRoles: false });
    await page.waitForTimeout(700);
    check((await tileState('dt')).dot, 'DT unmuted on another device: pill back');

    // Another device mutes the Sohbet category: its channels lose the pill, kamp-planı keeps 3.
    emit('server:channel:mute', { serverId: KA, channelId: `${KA}-sohbet`, muted: true });
    await page.waitForTimeout(700);
    const fotoMuted = await rowState('foto');
    const planMuted = await rowState('plan');
    check(fotoMuted.muted && !fotoMuted.unread, 'category muted elsewhere: fotoğraflar quiet');
    check(planMuted.badge === '3', 'category muted: kamp-planı keeps its 3 mentions');
    await shot(page, 'desktop-category-muted.png', { clip: { x: 0, y: 0, width: 420, height: 900 } });
    emit('server:channel:mute', { serverId: KA, channelId: `${KA}-sohbet`, muted: false });
    await page.waitForTimeout(500);

    // Read on another device: kamp-planı clears everywhere.
    emit('server:channel:read', { serverId: KA, channelId: `${KA}-plan` });
    await page.waitForTimeout(800);
    const planRead = await rowState('plan');
    check(!planRead.unread && !planRead.badge, 'read on another device: kamp-planı pill + red gone');
    check(!(await tileState(KA)).badge, 'Kamp Ateşi tile: red gone');

    // Server menu: notification submenu with the two filters; "Sessize al > 1 saat" goes to the account.
    await slot('kk').locator('.dnav-server-tile').click({ button: 'right' });
    await page.waitForTimeout(500);
    await page.getByText('Bildirim ayarları', { exact: false }).first().hover();
    await page.waitForTimeout(500);
    const subTexts = await page.locator('[role="menu"]').allInnerTexts();
    check(subTexts.join(' ').includes("@everyone ve @here'ı bastır") && subTexts.join(' ').includes('Rol bahsetmelerini bastır'), 'notification submenu: Discord mention filters');
    await shot(page, 'desktop-notif-submenu.png', { clip: { x: 0, y: 0, width: 900, height: 600 } });
    await page.getByText("@everyone ve @here'ı bastır").first().click();
    await page.waitForTimeout(800);
    const sup = writes.find((w) => w.kind === 'settings' && w.sid === 'kk' && 'suppressEveryone' in w.body);
    check(sup && sup.body.suppressEveryone === true, `suppress @everyone saved to the account (${JSON.stringify(sup?.body)})`);
    await page.keyboard.press('Escape');
    await slot('kk').locator('.dnav-server-tile').click({ button: 'right' });
    await page.waitForTimeout(400);
    await page.getByText('Sunucuyu sessize al', { exact: false }).first().hover();
    await page.waitForTimeout(400);
    await page.getByText('1 saat', { exact: false }).first().click();
    await page.waitForTimeout(900);
    const muteW = writes.find((w) => w.kind === 'settings' && w.sid === 'kk' && 'mutedUntil' in w.body);
    check(muteW && /T/.test(String(muteW.body.mutedUntil)) && muteW.body.notificationLevel === undefined, `"1 saat" mute stored on the account, level untouched (${JSON.stringify(muteW?.body)})`);
    const kkAfter = await tileState('kk');
    check(!kkAfter.dot && kkAfter.badge === '1', 'Kod Kulübü muted: pill gone, red 1 stays');

    // Category menu: "Kategoriyi sustur" (PUT on the category).
    await page.locator('.dnav-sec-row', { hasText: 'Bilgi' }).first().click({ button: 'right' });
    await page.waitForTimeout(400);
    await page.getByText('Kategoriyi sustur').first().click();
    await page.waitForTimeout(800);
    const catW = writes.find((w) => w.kind === 'mute' && w.cid === `${KA}-bilgi`);
    check(catW && catW.body.muted === true, 'Kategoriyi sustur: PUT on the category');
    check((await rowState('duyurular')).muted, 'Bilgi muted: duyurular quiet');
    check(errors.length === 0, `desktop: no page errors (${errors.join(' | ')})`);
    results.desktopWrites = writes;
    await ctx.close();
  }

  // ───────────── iPhone ─────────────
  {
    SERVERS = makeServers();
    const { ctx, page, errors } = await newCtx('iphone');
    await page.goto(`${baseUrl}/servers`, { waitUntil: 'load' });
    // The list, then the unread / mention counts (a slow machine needs more than a fixed wait).
    await page.waitForFunction(() => document.querySelectorAll('.server-list-item.has-unread').length > 0 && document.querySelectorAll('.server-list-item .server-unread-badge').length > 0, null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1200);
    const listRows = await page.locator('.server-list-item').evaluateAll((els) => els.map((e) => ({
      name: (e.querySelector('.server-list-name')?.textContent || '').trim(),
      unread: e.classList.contains('has-unread'), muted: e.classList.contains('is-muted'),
      badge: (e.querySelector('.server-unread-badge')?.textContent || '').trim() || null, bell: Boolean(e.querySelector('.server-list-mute-ic')),
    })));
    results.iphoneList = listRows;
    const row = (name) => listRows.find((r) => r.name === name) || {};
    check(listRows.length >= 8, `iPhone list has the servers (${listRows.length})`);
    check(row('Descall Topluluk').unread && !row('Descall Topluluk').badge, 'iPhone: Descall Topluluk bold + pill, no red number for 14 messages');
    check(row('Kamp Ateşi').badge === '3', 'iPhone: Kamp Ateşi red 3 (mentions only)');
    check(row('Ders Kampı').muted && row('Ders Kampı').bell && row('Ders Kampı').badge === '2' && !row('Ders Kampı').unread, 'iPhone: Ders Kampı muted dim + bell, red 2');
    check(row('Müzik').muted && !row('Müzik').badge, 'iPhone: Müzik muted, no badge');
    check(row('Valorant TR').badge === '99+', 'iPhone: Valorant 99+');
    const tab = await page.evaluate(() => {
      const el = [...document.querySelectorAll('.g-tab, .mobile-tab')].find((b) => /Sunucular/.test(b.textContent || ''));
      return el ? { badge: (el.querySelector('.g-dotb, .mobile-tab-badge')?.textContent || '').trim(), dot: Boolean(el.querySelector('.g-dotw, .mobile-tab-dot')) } : null;
    });
    results.iphoneTab = tab;
    check(tab && tab.badge === '99+', `Sunucular tab: total mentions 3+1+9+2+120 = 99+ (got ${JSON.stringify(tab)})`);
    await shot(page, 'iphone-list.png');
    await page.locator('.server-list-item', { hasText: 'Kamp Ateşi' }).first().click();
    await page.waitForTimeout(2500);
    const phoneRows = await page.locator('.server-channel-row-wrap').evaluateAll((els) => els.map((e) => ({
      name: (e.querySelector('.server-channel-row > span')?.textContent || '').trim(),
      unread: e.classList.contains('has-unread'), muted: e.classList.contains('is-muted-channel'),
      badge: (e.querySelector('.server-unread-badge')?.textContent || '').trim() || null,
    })));
    results.iphoneChannels = phoneRows;
    const prow = (name) => phoneRows.find((r) => r.name === name) || {};
    check(prow('kamp-planı').unread && prow('kamp-planı').badge === '3', 'iPhone channels: kamp-planı pill + 3');
    check(prow('fotoğraflar').unread && !prow('fotoğraflar').badge, 'iPhone channels: fotoğraflar pill, no red 12');
    check(prow('yemek-listesi').muted && !prow('yemek-listesi').unread, 'iPhone channels: yemek-listesi muted');
    const railBtns = await page.locator('.g-server-rail-btn').evaluateAll((els) => els.map((e) => ({
      label: e.getAttribute('aria-label') || '', dot: e.classList.contains('is-dot'), on: e.classList.contains('on'),
      badge: (e.querySelector('.g-server-rail-bdg')?.textContent || '').trim() || null, pill: getComputedStyle(e, '::before').height,
    })));
    results.iphoneRail = railBtns;
    const rb = (name) => railBtns.find((r) => r.label.startsWith(name)) || {};
    check(rb('Descall Topluluk').dot && rb('Descall Topluluk').pill === '8px', 'iPhone rail: Descall Topluluk 8 px pill');
    check(rb('Kamp Ateşi').on && rb('Kamp Ateşi').pill === '36px', 'iPhone rail: open server 36 px pill');
    check(rb('Valorant TR').badge === '99+' && rb('Ders Kampı').badge === '2' && !rb('Ders Kampı').dot, 'iPhone rail: red counts, muted server no pill');
    await shot(page, 'iphone-channels.png');
    // Hub › Bildirimler: the two Discord filters as switches (account prefs).
    const title = page.locator('[data-testid="smv2-title"]').first();
    if (await title.count()) {
      await title.click();
      await page.waitForTimeout(700);
      await page.locator('.smv2-act').nth(1).click();
      await page.waitForTimeout(900);
      const sw = await page.locator('.svh-row[role="switch"]').evaluateAll((els) => els.map((e) => (e.textContent || '').trim()));
      check(sw.some((x) => x.includes("@everyone ve @here'ı bastır")) && sw.some((x) => x.includes('Rol bahsetmelerini bastır')), `iPhone hub Bildirimler: filter switches (${JSON.stringify(sw)})`);
      await shot(page, 'iphone-notifications.png');
    } else {
      check(false, 'iPhone: server title for the hub sheet not found');
    }
    check(errors.length === 0, `iPhone: no page errors (${errors.join(' | ')})`);
    await ctx.close();
  }

  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ problems, results }, null, 2));
  await browser.close();
  srv.close?.();
  console.log(problems.length ? `\n${problems.length} problem(s)` : '\nserverIndicators e2e: all ok');
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
