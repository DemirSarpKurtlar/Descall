'use strict';

/**
 * Doğrudan ses linki (owner pick draft A "Davet kartı", docs/design/voice-link/draft-a.*) in the
 * real built app against the local mock backend (perf/mockBackend.cjs); every other URL is
 * aborted. The voice-link API answers come from page routes (status codes included).
 *
 * Desktop web 1440x900, dark + light:
 *   1. right click on the voice channel "sohbet": Sese katıl, Sohbeti aç | Davet et,
 *      Ses bağlantısını kopyala › | Kanalı sessize al, Kanalı düzenle, Geçici odalar, Kanal ID'sini kopyala;
 *      the side menu: Kopyala (Ctrl C), Geçerlilik 7 gün, Kullanım Sınırsız, Sessiz başlat on
 *   2. Kopyala: POST .../voice-link with the menu's choices, the URL lands on the clipboard,
 *      toast "Ses bağlantısı kopyalandı" + "descall.com/v/k7Q2mX · 7 gün geçerli"
 *   3. signed out, /v/k7Q2mX: the invite card (eyebrow, channel, 4 kişi şu an seste, Ayşe
 *      konuşuyor, mic test meter lights only after the tap, Giriş yap ve sese katıl)
 *   4. error rows: expired link (red clock), signed-in non-member joins a closed channel
 *      (amber lock) and a full one (blue users)
 *   5. signed-in member: no card, straight to the channel and server:voice:join is sent
 * iPhone 393x852: long press (contextmenu) on the voice row opens the sheet; signed-out Safari
 * opens the phone card with "Uygulamada aç ve katıl".
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/voiceLink.e2e.cjs [--dist=dist-e2e] [--out=/tmp/voice-link-e2e] [--shots=../docs/design/voice-link]
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-voice-link-e2e');
const SHOTS = args.shots ? path.resolve(args.shots) : null;
const PORT = Number(args.port || 5361);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const uid = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
const P = ['Ayşe', 'Mert', 'Zeynep', 'Kerem', 'Selin'].map((name, i) => ({
  id: uid(500 + i), username: name.toLowerCase().replace('ş', 's'), displayName: name, display_name: name, avatarUrl: null,
}));
const SID = 's-aksam-ekibi';
const CH = { catText: 'c-cat-text', genel: 'c-genel', plan: 'c-oyun-plani', catVoice: 'c-cat-voice', sohbet: 'c-sohbet', oyun: 'c-oyun-odasi', muzik: 'c-muzik' };
const ch = (id, name, type, position, parentId = null) => ({ id, serverId: SID, name, type, position, parentId, topic: null, slowmodeSeconds: 0, nsfw: false });
const SERVER = {
  id: SID, name: 'Akşam Ekibi', iconUrl: null, ownerId: mock.ME.id, isOwner: true, memberCount: 41, listPosition: 0, notificationLevel: 'all',
  channels: [
    ch(CH.catText, 'Metin kanalları', 'category', 0), ch(CH.genel, 'genel', 'text', 1, CH.catText), ch(CH.plan, 'oyun-planı', 'text', 2, CH.catText),
    ch(CH.catVoice, 'Ses kanalları', 'category', 3), ch(CH.sohbet, 'sohbet', 'voice', 4, CH.catVoice), ch(CH.oyun, 'oyun odası', 'voice', 5, CH.catVoice), ch(CH.muzik, 'müzik', 'voice', 6, CH.catVoice),
  ],
  roles: [{ id: `${SID}-everyone`, name: '@everyone', isEveryone: true, permissions: '0', position: 0 }],
  myPermissions: { bits: '8', isOwner: true, flags: { ADMINISTRATOR: true, VIEW_CHANNEL: true, SEND_MESSAGES: true, MANAGE_CHANNELS: true, CREATE_INSTANT_INVITE: true } },
};
const SERVERS = [SERVER, ...mock.SERVERS.slice(1, 6)];
const sender = (p) => ({ id: p.id, username: p.username, displayName: p.displayName, display_name: p.displayName, avatarUrl: null });
const msg = (id, p, content, minAgo) => ({ id, server_id: SID, channel_id: CH.genel, sender_id: p.id, sender: sender(p), content, media_url: null, media_type: null, created_at: new Date(Date.now() - minAgo * 60000).toISOString(), reactions: [] });
const MESSAGES = [msg('vl-m1', P[1], 'Bu akşam kim var?', 11), msg('vl-m2', P[0], 'Ben sohbet kanalındayım, gelin.', 9), msg('vl-m3', P[2], 'Selin de gelsin, linki atar mısın?', 7)];
const VOICE_STATES = [{
  channelId: CH.sohbet,
  memberCount: 4,
  members: P.slice(0, 4).map((p, i) => ({ ...sender(p), selfMuted: false, selfDeafened: false, speaking: i === 0, isScreenSharing: false, cameraOn: false })),
}];

const CODE = 'k7Q2mX';
const LINK_URL = `https://descall.com/v/${CODE}`;
const preview = ({ isMember = false, banned = false, access = 'ok' } = {}) => ({
  link: { code: CODE, url: LINK_URL, expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(), silent: true, inviter: { name: 'Demir', avatarUrl: null } },
  server: { id: SID, name: 'Akşam Ekibi', iconUrl: null, bannerUrl: null, memberCount: 41, onlineCount: 12, isMember, banned },
  channel: { id: isMember ? CH.sohbet : undefined, name: 'sohbet', type: 'voice', userLimit: 10 },
  voice: {
    count: 4,
    members: P.slice(0, 4).map((p, i) => ({ name: p.displayName, avatarUrl: null, speaking: i === 0 })),
    speakingName: 'Ayşe',
    openSince: Date.now() - 72 * 60000,
  },
  access,
});

function extraApi(p) {
  if (/\/api\/servers\/my$/.test(p)) return { servers: SERVERS, ownedCount: 10, maxOwned: 100 };
  if (p === `/api/servers/${SID}`) return { server: SERVER };
  const m = p.match(new RegExp(`^/api/servers/${SID}/channels/([^/]+)/messages$`));
  if (m) return { messages: m[1] === CH.genel ? MESSAGES : [], hasMore: false, reactionsIncluded: true };
  return undefined;
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const joins = [];
  const srv = await mock.start({
    dist: DIST,
    port: PORT,
    extraApi,
    onSocket: (s) => {
      s.on('server:voice:subscribe', ({ serverId } = {}) => s.emit('server:voice:states', { serverId, states: serverId === SID ? VOICE_STATES : [] }));
      s.on('server:voice:join', (payload) => joins.push(payload));
    },
  });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  const fails = [];
  const errors = [];
  const shots = [];
  const created = [];

  const newCtx = async (opts, theme, { signedIn = true, api = {} } = {}) => {
    const ctx = await browser.newContext({ ...opts, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme, permissions: ['clipboard-read', 'clipboard-write', 'microphone'] });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (/^(data|blob):/.test(url) || url.startsWith(baseUrl)) return r.continue();
      return r.abort();
    });
    // Voice-link API (status codes the generic mock cannot send).
    await ctx.route(`${baseUrl}/api/servers/voice-links/**`, (r) => {
      const isJoin = r.request().method() === 'POST';
      const ans = (isJoin ? api.join : api.preview) || { status: 200, body: preview() };
      return r.fulfill({ status: ans.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(ans.body) });
    });
    await ctx.route(`${baseUrl}/api/servers/${SID}/channels/*/voice-link`, (r) => {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' } });
      created.push(JSON.parse(r.request().postData() || '{}'));
      return r.fulfill({ status: 201, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ link: { code: CODE, url: LINK_URL, channelId: CH.sohbet, maxUses: 0, maxAgeSeconds: 604800, expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(), silent: true } }) });
    });
    await ctx.addInitScript(([apiUrl, me, signed, theme]) => {
      window.__DESCALL_API_URL__ = apiUrl; window.__DESCALL_SOCKET_URL__ = apiUrl;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall:voiceLinkPrefs', JSON.stringify({ maxAgeSeconds: 604800, maxUses: 0, silent: true }));
      if (theme === 'light') localStorage.setItem('descall-theme', 'light');
      if (signed) {
        localStorage.setItem('descall_token', 'e2e.fake.token');
        localStorage.setItem('descall_user', JSON.stringify(me));
      }
    }, [baseUrl, mock.ME, signedIn, theme]);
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
  const shot = async (page, name, { keepMouse = false } = {}) => {
    if (!keepMouse) await page.mouse.move(2, 2).catch(() => {});
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file }).catch(() => {});
    shots.push(file);
    if (SHOTS) fs.copyFileSync(file, path.join(SHOTS, `built-${name}.png`));
  };
  const check = (ok, label) => { if (!ok) fails.push(label); };
  const visible = (loc, timeout = 8000) => loc.first().waitFor({ state: 'visible', timeout }).then(() => true, () => false);
  const voiceRow = (page) => page.locator(`[data-channel-id="${CH.sohbet}"]:visible`).first();
  // Read text through textContent of the menu that is on screen (innerText came back empty while the
  // menu was still in its open transition).
  const shownText = (page, sel) => page.evaluate((q) => [...document.querySelectorAll(q)]
    .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
    .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim()), sel);
  const menuTexts = (page) => shownText(page, '.server-channel-menu.is-ported:not(.vlk-sub) .server-dropdown-item');

  try {
    for (const theme of ['dark', 'light']) {
      const tag = `desktop-${theme}`;
      // ---- 1 + 2: menu, side menu, copy ----
      {
        const { ctx, page } = await newCtx({ viewport: { width: 1440, height: 900 } }, theme);
        await page.goto(`${baseUrl}/servers/${SID}/${CH.genel}`, { waitUntil: 'load' });
        const ok = await visible(voiceRow(page), 25000);
        check(ok, `${tag}: no voice row for sohbet (url ${page.url()})`);
        await noSplash(page);
        await setTheme(page, theme);
        await page.waitForTimeout(800);
        if (ok) {
          await voiceRow(page).click({ button: 'right' });
          check(await visible(page.locator('.server-channel-menu.is-ported')), `${tag} 1: right click opened no menu`);
          await page.waitForTimeout(300);
          const rows = (await menuTexts(page)).map((s) => s.trim());
          // "Geçici odalar" (temp voice rooms, managers only) sits right after "Kanalı düzenle".
          const want = ['Sese katıl', 'Sohbeti aç', 'Davet et', 'Ses bağlantısını kopyala', 'Kanalı sessize al', 'Kanalı düzenle', 'Geçici odalar', "Kanal ID'sini kopyala"];
          check(JSON.stringify(rows.slice(0, want.length)) === JSON.stringify(want), `${tag} 1: rows ${JSON.stringify(rows)}`);
          await page.locator('.vlk-has-sub:visible').first().hover();
          const sub = page.locator('.vlk-sub:visible');
          check(await visible(sub, 3000), `${tag} 1: no side menu`);
          await page.waitForTimeout(250);
          const subText = (await shownText(page, '.vlk-sub')).join(' ');
          for (const w of ['Kopyala', 'Geçerlilik', '7 gün', 'Kullanım', 'Sınırsız', 'Sessiz başlat']) check(subText.includes(w), `${tag} 1: side menu misses ${w}`);
          check(await sub.locator('.vlk-tog.is-on').count() === 1, `${tag} 1: Sessiz başlat is not on`);
          const mb = await page.locator('.server-channel-menu.is-ported:not(.vlk-sub):visible').first().boundingBox();
          const sb = await sub.first().boundingBox();
          check(mb && sb && sb.x >= mb.x + mb.width - 2, `${tag} 1: side menu is not right of the menu`);
          await page.locator('.vlk-sub:visible .vlk-copy').first().hover();
          await page.waitForTimeout(250);
          await shot(page, `${tag}-menu`, { keepMouse: true });
          await page.locator('.vlk-sub:visible .vlk-copy').first().click();
          const toast = page.locator('.t2').filter({ hasText: 'Ses bağlantısı kopyalandı' });
          check(await visible(toast, 5000), `${tag} 2: no "Ses bağlantısı kopyalandı" toast`);
          const toastText = await toast.first().innerText().catch(() => '');
          check(toastText.includes('descall.com/v/k7Q2mX') && toastText.includes('7 gün geçerli'), `${tag} 2: toast text ${JSON.stringify(toastText)}`);
          const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => '')).catch(() => '');
          check(clip === LINK_URL, `${tag} 2: clipboard ${JSON.stringify(clip)}`);
          check(created.length > 0 && created[created.length - 1].maxAgeSeconds === 604800 && created[created.length - 1].silent === true, `${tag} 2: create body ${JSON.stringify(created[created.length - 1])}`);
          check(!(await page.locator('.server-channel-menu.is-ported:visible').count()), `${tag} 2: the menu stayed open after Kopyala`);
          await page.waitForTimeout(400);
          await shot(page, `${tag}-copied`);
        }
        await ctx.close();
      }
      // ---- 3: signed-out card ----
      {
        const { ctx, page } = await newCtx({ viewport: { width: 1440, height: 900 } }, theme, { signedIn: false });
        await page.goto(`${baseUrl}/v/${CODE}`, { waitUntil: 'load' });
        const card = page.locator('[data-testid="vlk-card"]');
        check(await visible(card, 25000), `${tag} 3: no invite card`);
        await noSplash(page);
        await setTheme(page, theme);
        const txt = await card.innerText().catch(() => '');
        for (const w of ['DEMİR SENİ SESE ÇAĞIRIYOR', 'sohbet', 'Akşam Ekibi · 41 üye · ses kanalı', '4 kişi şu an seste', 'Ayşe konuşuyor', "1 sa 12 dk'dır açık", 'Mikrofonum kapalı girsin', 'Giriş yap ve sese katıl', 'Hesabım yok, aç ve katıl', 'Katılınca Akşam Ekibi sunucusuna üye olursun']) {
          check(txt.includes(w), `${tag} 3: card misses ${JSON.stringify(w)}`);
        }
        const litBefore = await page.locator('.vlk-meter i.on').count();
        check(litBefore === 0, `${tag} 3: the meter is lit before the tap (${litBefore})`);
        await page.locator('[data-testid="vlk-mic-test"]').click();
        // The fake microphone beeps about once a second: sample for up to 4 s.
        let litAfter = 0;
        for (let i = 0; i < 80 && litAfter === 0; i += 1) {
          await page.waitForTimeout(50);
          litAfter = await page.locator('.vlk-meter i.on').count();
        }
        check(litAfter > 0, `${tag} 3: the mic test did not light the meter`);
        await shot(page, `${tag}-landing`);
        await page.locator('[data-testid="vlk-login"]').click();
        await page.waitForTimeout(600);
        const pending = await page.evaluate(() => localStorage.getItem('descall:pendingVoiceLink') || sessionStorage.getItem('descall:pendingVoiceLink'));
        check(pending && pending.includes(CODE), `${tag} 3: the code is not kept for sign-in (${pending})`);
        await ctx.close();
      }
      // ---- 4: error rows ----
      if (theme === 'dark') {
        {
          const { ctx, page } = await newCtx({ viewport: { width: 1440, height: 900 } }, theme, { signedIn: false, api: { preview: { status: 410, body: { error: 'Invite invalid or expired.', code: 'INVITE_EXPIRED', inviter: { name: 'Demir' } } } } });
          await page.goto(`${baseUrl}/v/${CODE}`, { waitUntil: 'load' });
          check(await visible(page.locator('[data-testid="vlk-err-expired"]'), 25000), `${tag} 4: no expired row`);
          const t = await page.locator('[data-testid="vlk-err-expired"]').innerText().catch(() => '');
          check(t.includes("Demir'den yeni bir bağlantı iste."), `${tag} 4: expired row text ${JSON.stringify(t)}`);
          await noSplash(page);
          await shot(page, `${tag}-expired`);
          await ctx.close();
        }
        for (const [access, testid] of [['no_access', 'vlk-err-no_access'], ['full', 'vlk-err-full']]) {
          const joinBody = { joined: true, server: SERVER, channelId: null, voice: { access, silent: true, channel: access === 'full' ? { id: CH.sohbet, name: 'sohbet', type: 'voice', userLimit: 10 } : { id: CH.sohbet, name: 'sohbet', type: 'voice' } } };
          const pv = preview();
          if (access === 'full') pv.voice.count = 10;
          const { ctx, page } = await newCtx({ viewport: { width: 1440, height: 900 } }, theme, { api: { preview: { status: 200, body: pv }, join: { status: 201, body: joinBody } } });
          await page.goto(`${baseUrl}/v/${CODE}`, { waitUntil: 'load' });
          const btn = page.locator('[data-testid="vlk-join"]');
          check(await visible(btn, 25000), `${tag} 4 ${access}: no join button for a signed-in non-member`);
          await noSplash(page);
          await btn.click();
          check(await visible(page.locator(`[data-testid="${testid}"]`), 5000), `${tag} 4 ${access}: no error row`);
          const t = await page.locator(`[data-testid="${testid}"]`).innerText().catch(() => '');
          if (access === 'no_access') check(t.includes('Bu kanala girme iznin yok') && t.includes('sohbet kanalı rolün için kapalı'), `${tag} 4: no_access text ${JSON.stringify(t)}`);
          else check(t.includes('Kanal dolu (10/10)'), `${tag} 4: full text ${JSON.stringify(t)}`);
          await shot(page, `${tag}-err-${access.replace('_', '-')}`);
          await ctx.close();
        }
        // ---- 5: member, no card ----
        {
          const joinBody = { alreadyMember: true, server: SERVER, channelId: CH.sohbet, voice: { access: 'ok', silent: true, channel: { id: CH.sohbet, name: 'sohbet', type: 'voice', userLimit: 0 } } };
          const { ctx, page } = await newCtx({ viewport: { width: 1440, height: 900 } }, theme, { api: { preview: { status: 200, body: preview({ isMember: true }) }, join: { status: 200, body: joinBody } } });
          const before = joins.length;
          await page.goto(`${baseUrl}/v/${CODE}`, { waitUntil: 'load' });
          let moved = false;
          for (let i = 0; i < 60 && !moved; i += 1) {
            await page.waitForTimeout(250);
            moved = page.url().includes(`/servers/${SID}/${CH.sohbet}`);
          }
          check(moved, `${tag} 5: a member did not land on the channel (${page.url()})`);
          check(!(await page.locator('[data-testid="vlk-card"]').count()), `${tag} 5: a member saw the card`);
          let joined = false;
          for (let i = 0; i < 40 && !joined; i += 1) {
            await page.waitForTimeout(250);
            joined = joins.length > before;
          }
          check(joined, `${tag} 5: server:voice:join was not sent`);
          const muted = await page.evaluate(() => Object.keys(localStorage).filter((k) => /mute/i.test(k)).map((k) => `${k}=${localStorage.getItem(k)}`).join(','));
          check(/=1/.test(muted) || /true/.test(muted), `${tag} 5: silent link did not start muted (${muted})`);
          await ctx.close();
        }
      }
    }

    // ---- iPhone ----
    for (const theme of ['dark', 'light']) {
      const tag = `iphone-${theme}`;
      const phone = { viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: IPHONE_UA };
      {
        const { ctx, page } = await newCtx(phone, theme);
        await page.goto(`${baseUrl}/servers/${SID}`, { waitUntil: 'load' });
        const ok = await visible(voiceRow(page), 25000);
        check(ok, `${tag}: no voice row (url ${page.url()})`);
        await noSplash(page);
        await setTheme(page, theme);
        await page.waitForTimeout(800);
        if (ok) {
          await voiceRow(page).dispatchEvent('contextmenu');
          const sheet = page.locator('.vlk-sheet');
          check(await visible(sheet, 4000), `${tag}: long press opened no sheet`);
          const t = await sheet.innerText().catch(() => '');
          for (const w of ['sohbet', '4 kişi seste', 'Sese katıl', 'Ses bağlantısını paylaş', 'Davet et', 'Sessize al']) check(t.includes(w), `${tag}: sheet misses ${w}`);
          await page.waitForTimeout(450);
          await shot(page, `${tag}-sheet`);
        }
        await ctx.close();
      }
      {
        const { ctx, page } = await newCtx(phone, theme, { signedIn: false });
        await page.goto(`${baseUrl}/v/${CODE}`, { waitUntil: 'load' });
        check(await visible(page.locator('[data-testid="vlk-card"]'), 25000), `${tag}: no phone card`);
        await noSplash(page);
        await setTheme(page, theme);
        check(await visible(page.locator('[data-testid="vlk-open-app"]')), `${tag}: no "Uygulamada aç ve katıl"`);
        check(!(await page.locator('[data-testid="vlk-mic-test"]').count()), `${tag}: the phone card has a mic test`);
        const t = await page.locator('[data-testid="vlk-card"]').innerText().catch(() => '');
        check(t.includes('Kod 7 gün geçerli'), `${tag}: phone fine print ${JSON.stringify(t)}`);
        await page.waitForTimeout(300);
        await shot(page, `${tag}-landing`);
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    srv.close();
  }
  const real = errors.filter((e) => !/ResizeObserver|Failed to fetch|NetworkError|Load failed/i.test(e));
  if (real.length) fails.push(...real.map((e) => `page error: ${e}`));
  console.log(`voiceLink e2e: ${shots.length} screens in ${OUT}`);
  if (fails.length) {
    console.error(`voiceLink e2e FAILED (${fails.length}):\n - ${fails.join('\n - ')}`);
    process.exit(1);
  }
  console.log('voiceLink e2e OK');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
