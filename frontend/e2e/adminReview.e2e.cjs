'use strict';

/**
 * Yönetici Paneli › DM inceleme / Gruplar / Sunucu inceleme (owner report, 28 Dec 2026): a reviewed
 * message shows what it really is, lists sort by message count, a conversation opens with one tap
 * on a ready reason, voice notes play. Real built app against the local mock backend
 * (e2e/perf/mockBackend.cjs); made-up people only, every other URL is aborted.
 *
 * Each conversation is checked twice: the payload of the server before this change ("today":
 * kind "file", text blanked) and the payload the new server makes (backend/lib/adminInsights.js
 * reviewMessageFields on the same rows), because the desktop app can be newer than the server.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/adminReview.e2e.cjs [--dist=dist-e2e] [--out=/tmp/admin-review] [--shots-only]
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');
const { reviewMessageFields } = require('../backend/lib/adminInsights.js');
const { buildDmCallSummary } = require('../backend/lib/callSummary.js');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-admin-review');
const PORT = Number(args.port || 5361);
const SHOTS_ONLY = Boolean(args['shots-only']);
const BASE = `http://127.0.0.1:${PORT}`;

/* ---------- made-up people, conversations and messages ---------- */
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P = (n, username, displayName) => ({ id: uid(n), username, displayName, avatar_url: null, isOnline: n % 2 === 0, is_admin: false });
const [ayse, burak, can, deniz, elif] = [P(1, 'ayse_test', 'Ayşe Test'), P(2, 'burak_test', 'Burak Test'), P(3, 'can_test', 'Can Test'), P(4, 'deniz_test', 'Deniz Test'), P(5, 'elif_test', 'Elif Test')];
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const DMS = [
  { key: `${ayse.id}::${burak.id}`, messageCount: 11, lastAt: ago(22), users: [ayse, burak] },
  { key: `${can.id}::${deniz.id}`, messageCount: 260, lastAt: ago(90), users: [can, deniz] },
  { key: `${ayse.id}::${elif.id}`, messageCount: 62, lastAt: ago(29), users: [ayse, elif] },
];
const GROUPS = [
  { key: uid(901), name: 'Deneme Ekibi', avatarUrl: null, memberCount: 3, memberIds: [ayse.id, burak.id, can.id], messageCount: 14, lastAt: ago(5), users: [ayse, burak, can] },
  { key: uid(902), name: 'Kalabalık Grup', avatarUrl: null, memberCount: 5, memberIds: [], messageCount: 180, lastAt: ago(300), users: [ayse] },
];
const media = (name) => `${BASE}/api/media/f/files/${name}?e=4102444800&s=test`;
const row = (n, from, content, extra = {}) => ({ id: `m${n}`, from, content, created_at: ago(60 - n), media_url: null, media_type: null, ...extra });
const summary = (over) => JSON.stringify(buildDmCallSummary({ callerId: ayse.id, startedAt: ago(100), endedAt: ago(55), ...over }, ayse.username));
const ROWS = [
  row(1, ayse, 'selam, dosyayı atıyorum'),
  row(2, ayse, summary({ status: 'completed', callType: 'video', durationSeconds: 2711 })),
  row(3, burak, summary({ status: 'missed', callType: 'voice' })),
  row(4, ayse, '', { media_type: 'poke' }),
  row(5, burak, '__voice__:3', { media_type: 'voice', media_url: media('1-ses.wav'), duration: 3, original_name: 'voice.wav' }),
  row(6, ayse, 'bu da ödev', { media_type: 'document', media_url: media('2-odev.pdf'), original_name: 'Matematik ödevi.pdf', file_size: 482133 }),
  row(7, burak, '', { media_type: 'gif', media_url: media('3-hareketli.svg') }),
  row(8, ayse, 'manzara', { media_type: 'image', media_url: media('4-foto.svg'), original_name: 'foto.png' }),
  row(9, burak, 'Poll: Nerede buluşalım?\n1. Park\n2. Kafe', { media_type: 'poll_v2' }),
  row(10, ayse, '', { reply_to: { story: { id: 's1', ownerId: burak.id, kind: 'photo', reaction: '🔥' } } }),
  row(11, burak, 'tamam görüşürüz'),
];
const base = (r) => ({ id: r.id, fromUserId: r.from.id, fromUsername: r.from.username, fromDisplayName: r.from.displayName, mediaUrl: r.media_url, mediaType: r.media_type, timestamp: r.created_at, editedAt: null, readAt: ago(1) });
/** What the server sent before this change (routes/admin.js @ 4.8.9). */
const today = (r) => {
  const isVoice = r.content.startsWith('__voice__:');
  const kind = isVoice ? 'voice' : r.media_type === 'image' ? 'image' : r.media_type || r.media_url ? 'file' : 'text';
  return { ...base(r), isVoice, kind, text: kind === 'text' || kind === 'image' ? r.content : '' };
};
const fresh = (r) => ({ ...reviewMessageFields(r), ...base(r) });
const state = { server: 'today', views: [], reports: true };
const thread = () => ROWS.map(state.server === 'today' ? today : fresh);

const REPORT = { id: 'ab12cd34-0000-4000-8000-000000000001', status: 'open', reason: 'harassment', targetId: burak.id, targetUsername: burak.username, reporterId: ayse.id, reporterUsername: ayse.username, contextType: 'dm', createdAt: ago(200) };
const SERVER_ROW = (n, name, d7) => ({
  id: uid(700 + n), name, iconUrl: null, createdAt: ago(90000), isPublic: false, communityEnabled: false, owner: { ...can, avatarUrl: null, isAdmin: false }, members: 40 + n, joins7d: 1, channels: 2,
  messages: { d7, d30: d7 * 3, lastAt: ago(9) }, invites: { active: 1, uses: 2 }, directory: { listed: false, hidden: false }, reports: { server: 0, members: 1 }, modEvents7d: 0, risk: { score: 5, factors: [], level: 'low' },
});
const SERVERS = [SERVER_ROW(1, 'Sakin Oda', 4), SERVER_ROW(2, 'Kahve Sohbeti', 310)];
const CHANNEL = { id: uid(801), name: 'genel', type: 'text', parentId: null, position: 0, nsfw: false, messages: 3, lastAt: ago(9) };
const srvMsg = (n, over) => ({ id: `s${n}`, authorId: ayse.id, authorUsername: ayse.username, authorDisplayName: ayse.displayName, authorAvatarUrl: null, timestamp: ago(30 - n), editedAt: null, edits: [], pinnedAt: null, kind: 'text', text: '', mediaUrl: null, mediaType: null, voiceSeconds: null, ...over });

function extraApi(p, method, q) {
  if (p === '/admin/dm/conversations') return { conversations: DMS };
  if (p === '/admin/dm/groups') return { conversations: GROUPS };
  if (p === '/admin/reports') return { reports: state.reports ? [REPORT] : [], groups: [], openCount: 1 };
  if (/^\/admin\/dm\/groups\/[^/]+\/view$/.test(p) && method === 'POST') return { key: GROUPS[0].key, name: GROUPS[0].name, users: GROUPS[0].users, messages: thread(), viewedAt: ago(0) };
  if (/^\/admin\/dm\/[^/]+\/view$/.test(p) && method === 'POST') return { key: DMS[0].key, users: DMS[0].users, messages: thread(), viewedAt: ago(0) };
  if (p === '/admin/server-review/servers') {
    const rows = q.get('sort') === 'messages' ? [...SERVERS].sort((a, b) => b.messages.d7 - a.messages.d7) : SERVERS;
    return { servers: rows, total: 2, page: 1, pages: 1, summary: { total: 2, listed: 0, reported: 1, highRisk: 0, new7d: 0 } };
  }
  if (/\/server-review\/servers\/[^/]+$/.test(p)) {
    return {
      server: SERVERS[1], owner: SERVERS[1].owner, staff: [], roles: [], everyoneDangerous: [], channels: { loose: [CHANNEL], categories: [] }, invites: [], audit: [], directory: { available: false },
      stats: { members: 42, joins7d: 1, channels: 1, messages7d: 310, messages30d: 930, invitesActive: 0, openReports: 1, bans: 0 },
      reports: [{ id: REPORT.id, about: 'member', reason: 'spam', status: 'open', createdAt: ago(300), target: { id: burak.id, username: burak.username }, reporter: { id: can.id, username: can.username } }],
    };
  }
  if (/\/channels\/[^/]+\/view$/.test(p) && method === 'POST') {
    return {
      server: { id: SERVERS[1].id, name: SERVERS[1].name }, channel: CHANNEL, viewedAt: ago(0), direction: 'latest', hasMore: false,
      messages: [srvMsg(1, { text: 'kanala hoş geldin' }), srvMsg(2, { kind: 'voice', mediaType: 'voice', mediaUrl: media('1-ses.wav'), voiceSeconds: 3 }), srvMsg(3, { kind: 'file', mediaType: 'document', mediaUrl: media('2-odev.pdf') })],
    };
  }
  return undefined;
}

/** Three seconds of a quiet 440 Hz tone. */
function wav() {
  const rate = 8000; const n = rate * 3; const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) b.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 3000), 44 + i * 2);
  return b;
}
const picture = (a, b, label) => `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="480" height="270" fill="url(#g)"/><text x="240" y="146" font-family="Arial" font-size="30" fill="#fff" text-anchor="middle">${label}</text></svg>`;

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  mock.ME.is_admin = true;
  mock.ME.username = 'admin';
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi });
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--autoplay-policy=no-user-gesture-required'] });
  const fails = [];
  const check = (ok, msg) => {
    if (SHOTS_ONLY) return;
    if (!ok) fails.push(msg);
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  };

  const open = async ({ theme = 'dark', viewport = { width: 1440, height: 1000 }, mobile = false } = {}) => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1.5, isMobile: mobile, hasTouch: mobile, locale: 'tr-TR', colorScheme: theme });
    await ctx.addInitScript(([api, me]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
    }, [BASE, mock.ME]);
    const sound = wav();
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (/^(data|blob):/.test(url)) return r.continue();
      if (!url.startsWith(BASE)) return r.abort();
      if (url.includes('/api/media/f/')) {
        if (url.includes('.wav')) return r.fulfill({ status: 200, contentType: 'audio/wav', headers: { 'accept-ranges': 'none', 'access-control-allow-origin': '*' }, body: sound });
        if (url.includes('hareketli')) return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: picture('#1fae74', '#1d4f8f', 'örnek GIF') });
        if (url.includes('foto')) return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: picture('#ff9a6b', '#5b3fd9', 'örnek fotoğraf') });
        return r.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4' });
      }
      if (r.request().method() === 'POST' && /\/view$/.test(new URL(url).pathname)) state.views.push(JSON.parse(r.request().postData() || '{}'));
      return r.continue();
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    await page.goto(`${BASE}/admin/panel`, { waitUntil: 'load' });
    await page.locator('.adm').first().waitFor({ timeout: 30000 });
    if (theme === 'light') await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    const tab = async (id) => {
      const menuBtn = page.locator('.adm-topbar .adm-icon-btn').first();
      if (await menuBtn.isVisible().catch(() => false)) await menuBtn.click();
      await page.locator(`.adm-nav-item[data-tab="${id}"]:visible`).first().click({ timeout: 10000 });
    };
    return { ctx, page, tab, errors };
  };
  const shot = (page, name, sel) => (sel ? page.locator(sel).first() : page).screenshot({ path: path.join(OUT, `${name}.png`) });
  const titles = (page) => page.locator('.admin-dm-item strong').allInnerTexts();

  /** Opens the first conversation; the before build has no ready reasons, so it types one. */
  const openFirst = async (page) => {
    await page.locator('.admin-dm-item', { hasText: /Ayşe Test.*Burak Test|Deneme Ekibi/ }).first().click();
    await page.locator('.adm-dmv-card').waitFor();
    const chip = page.locator('.arvw-chips button').first();
    if (await chip.isVisible().catch(() => false)) await chip.click();
    else await page.locator('#adm-dmv-reason').fill('Deneme verisiyle ekran görüntüsü');
    await page.locator('.adm-dmv-go').click();
    await page.locator('.admin-dm-bubble').first().waitFor();
    await page.waitForTimeout(900);
  };
  /** The whole thread in one picture. */
  const fullThread = (page) => page.addStyleTag({ content: '.admin-dm-messages,.admin-dm-list ul{max-height:none!important}' });

  try {
    /* ---------- desktop, dark: DM ---------- */
    const d = await open();
    await d.tab('dmReview');
    await d.page.locator('.admin-dm-item').first().waitFor();
    if (SHOTS_ONLY) {
      await d.page.locator('.admin-dm-item', { hasText: 'Burak Test' }).first().click();
      await d.page.waitForTimeout(400);
      await shot(d.page, 'dialog', '.adm-dmv-card');
      await d.page.locator('.adm-dmv-cancel').click();
      await openFirst(d.page);
      await fullThread(d.page);
      await shot(d.page, 'dm', '.admin-dm-layout');
      return;
    }
    check((await titles(d.page))[0].includes('Burak'), 'DM list opens on the latest message');
    await d.page.locator('.arvw-sort select').selectOption('messages');
    check(/Can Test.*Deniz Test/.test((await titles(d.page))[0]), 'DM list: most messages first');
    await shot(d.page, 'dm-list-most-messages', '.admin-dm-list');

    await d.page.locator('.admin-dm-item', { hasText: 'Burak Test' }).first().click();
    const card = d.page.locator('.adm-dmv-card');
    await card.waitFor();
    check(await card.locator('.adm-dmv-go').isDisabled(), 'nothing is picked in advance: Aç ve kaydet is off');
    check((await card.locator('.arvw-chips button[aria-pressed="true"]').count()) === 0, 'no ready reason is on at first');
    check((await card.locator('.arvw-chips button').first().innerText()).includes('@burak_test'), 'the open report between them is the first reason');
    await card.locator('.arvw-chips button', { hasText: 'Tehdit' }).click();
    check(await card.locator('.adm-dmv-go').isEnabled(), 'one tap is enough to open');
    await card.locator('.adm-dmv-purposes button').nth(1).click();
    check((await card.locator('textarea').inputValue()) === '' && (await card.locator('.adm-dmv-go').isDisabled()), 'another purpose drops the old ready reason');
    await card.locator('textarea').fill('Kendi yazdığım gerekçe');
    await card.locator('.adm-dmv-purposes button').first().click();
    check((await card.locator('textarea').inputValue()) === 'Kendi yazdığım gerekçe', 'own words stay when the purpose changes');
    await card.locator('.arvw-chips button').first().click();
    await shot(d.page, 'dm-dialog', '.adm-dmv-card');
    await card.locator('.adm-dmv-go').click();
    await d.page.locator('.admin-dm-bubble').first().waitFor();
    await d.page.waitForTimeout(900);
    const sent = state.views.at(-1);
    check(sent.purpose === 'report' && sent.reason.includes('#ab12cd34') && sent.reason.includes('@burak_test'), `the log gets the purpose and the report (${sent.reason})`);

    const thr = d.page.locator('.admin-dm-messages');
    const verify = async (label) => {
      const text = await thr.innerText();
      check(!/call_summary|\{"/.test(text), `${label}: no raw call data`);
      check((await thr.locator('.call-summary-card').count()) === 2 && /Cevapsız|Yanıtsız|Kaçırıl/i.test(text), `${label}: both calls are cards, the missed one says so`);
      check(text.includes('Dürttü') && text.includes('Anket'), `${label}: poke and poll are named`);
      check((await thr.locator('a.arvw-media img').count()) === 2, `${label}: the photo and the GIF are drawn`);
      check((await thr.locator('.arvw-badge').count()) === 1, `${label}: the GIF is marked`);
      check((await thr.locator('.arvw-file[href*="2-odev.pdf"]').count()) === 1, `${label}: the file opens`);
      const play = thr.locator('.voice-play-btn');
      await play.click();
      await d.page.waitForTimeout(700);
      const a = await thr.locator('audio').evaluate((el) => ({ paused: el.paused, t: el.currentTime, err: el.error?.code || 0, len: el.duration }));
      check(!a.paused && a.t > 0 && !a.err && Math.round(a.len) === 3, `${label}: the voice note plays (${JSON.stringify(a)})`);
      check(/0:0[0-3]/.test(await thr.locator('.voice-message-bubble').innerText()), `${label}: the voice note shows its length`);
      await play.click();
      return text;
    };
    const t1 = await verify('today\'s server');
    check(t1.includes('PDF dosyası'), "today's server: a file without a name says its type");
    state.server = 'fresh';
    await d.page.locator('.adm-dmv-banner button').click();
    await d.page.waitForTimeout(1200);
    const t2 = await verify('new server');
    check(t2.includes('Matematik ödevi.pdf') && t2.includes('bu da ödev'), 'new server: file name and caption');
    check(t2.includes('Nerede buluşalım?') && t2.includes('🔥'), 'new server: poll question and story reaction');
    const sortNow = () => d.page.locator('.arvw-sort select').inputValue();
    const beforeShot = await sortNow();
    await d.page.evaluate(() => {
      window.__log = [];
      const note = (w) => window.__log.push(`${w} ${innerWidth}x${innerHeight} layout=${document.querySelector('.adm')?.dataset.layout} tab=${document.querySelector('.adm-main')?.dataset.tab} glass=${document.documentElement.classList.contains('glass-ui')}`);
      ['resize', 'focus', 'blur', 'online'].forEach((e) => window.addEventListener(e, () => note(e), true));
      const box = document.querySelector('.admin-dm-inbox');
      new MutationObserver(() => { if (!box.isConnected && !window.__gone) { window.__gone = 1; const up = []; let n = document.querySelector('.admin-dm-inbox'); while (n && up.length < 6) { up.push(n.className); n = n.parentElement; } note(`inbox replaced [${up.join(' < ')}]`); } }).observe(document.documentElement, { childList: true, subtree: true });
      note('start');
    });
    await fullThread(d.page);
    await shot(d.page, 'dm-thread', '.admin-dm-layout');
    const afterShot = await sortNow();
    console.log('sort before log: ' + (await d.page.evaluate(() => window.__log)).join(' | '));
    console.log(`sort before the picture: ${beforeShot}, after: ${afterShot}, thread still open: ${await d.page.locator('.admin-dm-bubble').count()}`);

    /* ---------- groups ---------- */
    await d.page.locator('.adm-dmv-modes button').nth(1).click();
    await d.page.locator('.admin-dm-item', { hasText: 'Kalabalık Grup' }).waitFor();
    const kept = await d.page.locator('.arvw-sort select').inputValue();
    const order = await titles(d.page);
    check(kept === 'messages' && order[0] === 'Kalabalık Grup', `the chosen sort carries over to groups (${kept}: ${order.join(', ')})`);
    await d.page.locator('.arvw-sort select').selectOption('recent');
    check((await titles(d.page))[0] === 'Deneme Ekibi', 'group list: latest first');
    check((await d.page.locator('.arvw-sort option').count()) === 4, 'groups also sort by members');
    await openFirst(d.page);
    check((await d.page.locator('.admin-dm-messages .call-summary-card').count()) === 2, 'group thread: calls are cards');
    await shot(d.page, 'group-thread', '.admin-dm-layout');

    /* ---------- servers ---------- */
    await d.tab('serverReview');
    await d.page.locator('.asr-row').first().waitFor();
    await d.page.locator('.asr-sort select').selectOption('messages');
    await d.page.waitForTimeout(500);
    check((await d.page.locator('.asr-row-title').first().innerText()) === 'Kahve Sohbeti', 'server list: most messages first');
    await shot(d.page, 'server-list', '.asr');
    await d.page.locator('.asr-row').first().click();
    await d.page.locator('.asr-ch .asr-btn').first().click();
    await d.page.locator('.asr-dialog').waitFor();
    check(await d.page.locator('.asr-dialog button[type="submit"]').isDisabled(), 'server channel: nothing is picked in advance');
    check((await d.page.locator('.arvw-chips button').first().innerText()).includes('@burak_test'), 'server channel: the open report comes first');
    await d.page.locator('.arvw-chips button').first().click();
    await shot(d.page, 'server-dialog', '.asr-dialog');
    await d.page.locator('.asr-dialog button[type="submit"]').click();
    await d.page.locator('.asr-msg').first().waitFor();
    const played = await d.page.locator('.asr-voice audio').evaluate(async (el) => { await el.play(); await new Promise((r) => setTimeout(r, 500)); const t = el.currentTime; el.pause(); return t; });
    check(played > 0, 'server channel: the voice note plays');
    await shot(d.page, 'server-channel', '.asr-drawer');
    check(d.errors.length === 0, `no page errors (${d.errors.join(' | ')})`);
    await d.ctx.close();

    /* ---------- light + phone ---------- */
    for (const v of [{ name: 'light', theme: 'light' }, { name: 'phone', viewport: { width: 390, height: 844 }, mobile: true }]) {
      const p = await open(v);
      await p.tab('dmReview');
      await p.page.locator('.admin-dm-item', { hasText: 'Burak Test' }).first().click();
      await p.page.locator('.arvw-chips button').first().waitFor();
      await p.page.waitForTimeout(400);
      await shot(p.page, `${v.name}-dialog`, '.adm-dmv-card');
      const fit = await p.page.evaluate(() => { const c = document.querySelector('.adm-dmv-card'); return c.scrollWidth <= c.clientWidth + 1; });
      check(fit, `${v.name}: the dialog has no sideways scroll`);
      await p.page.locator('.adm-dmv-cancel').click();
      await openFirst(p.page);
      const over = await p.page.evaluate(() => [...document.querySelectorAll('.admin-dm-bubble')].filter((b) => b.scrollWidth > b.clientWidth + 1).length);
      check(over === 0, `${v.name}: nothing sticks out of a bubble`);
      await fullThread(p.page);
      await shot(p.page, `${v.name}-thread`, '.admin-dm-thread');
      check(p.errors.length === 0, `${v.name}: no page errors (${p.errors.join(' | ')})`);
      await p.ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  if (fails.length) { console.error(`\n${fails.length} failed`); process.exitCode = 1; } else if (!SHOTS_ONLY) console.log('\nadminReview.e2e: ok');
}

main().catch((e) => { console.error(e); process.exit(1); });
