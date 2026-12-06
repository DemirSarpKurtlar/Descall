'use strict';

/**
 * Server emoji and stickers, draft C ("Sohbetin içinden: yan panel ve hızlı seçici",
 * docs/design/server-emoji/draft-c.*) in the real built app against the local mock backend
 * (perf/mockBackend.cjs + the expression routes below). Every other URL is aborted, so nothing
 * leaves the machine. Synthetic data and images only.
 *
 * Desktop web 1440x900, dark and light:
 *   1. a text channel of "Gece Kuşları": message with server emoji + a server emoji reaction draw as images
 *   2. header smiley opens the docked panel: ladder 50 / 100 / 150 / 250 + 60, recent rows, requests with votes
 *   3. delete a row: it goes to the archive banner with "Geri al"; restore brings it back
 *   4. drag a chat image onto the panel: the "Görselden ekle" card with a suggested name, add it
 *   5. composer picker: Emoji / Çıkartma / GIF tabs, Favoriler, this server, other server (Descall+)
 * iPhone 390x844: picker sticker tab with packs; the panel as a bottom sheet.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/serverEmoji.e2e.cjs [--dist=dist-e2e] [--out=/tmp/server-emoji-e2e] [--shots=../docs/design/server-emoji]
 * `--shots` also copies the reference screens as built-*.png.
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');
const extras = require('../backend/lib/serverExpressions/extras');
const model = require('../backend/lib/serverExpressions/model');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-server-emoji-e2e');
const SHOTS = args.shots ? path.resolve(args.shots) : null;
const PORT = Number(args.port || 5361);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const CHAT_IMAGE_MIME = 'application/x-descall-chat-image';

/* ---------------- fixtures ---------------- */

const uuid = (n) => `5e5e5e5e-0000-4000-8000-${String(n).padStart(12, '0')}`;
const base = JSON.parse(JSON.stringify(mock.SERVERS[1]));
const SID = base.id;
const REQ_CH = { id: `${SID}-ch-req`, serverId: SID, name: 'emoji-istekleri', type: 'text', position: 99, parentId: base.channels[0].id, topic: null, slowmodeSeconds: 0, nsfw: false };
const SERVER = { ...base, name: 'Gece Kuşları', channels: [...base.channels, REQ_CH] };
const SERVERS = mock.SERVERS.map((s) => (s.id === SID ? SERVER : s));
const CHAT = SERVER.channels.find((c) => c.type === 'text');
const LEVELS = [{ boosts: 2, emojiSlots: 100 }, { boosts: 5, emojiSlots: 150 }, { boosts: 10, emojiSlots: 250, stickers: true }];
const BOOSTS = 11;
const IMG = '/__e2e-sxp';
const HUES = { gecekusu: 232, tac: 45, geri_sayim: 12, kahve: 28, ay: 260, yildiz: 50, alkis: 150, kalp: 345, ates: 18, roket: 200, zar: 300, kupa: 40, uyku: 210, selam: 120, gg: 190 };
const SHAPES = {
  circle: '<circle cx="64" cy="64" r="26" fill="#fff" fill-opacity=".92"/>',
  star: '<path d="M64 30l9 22 24 2-18 15 6 24-21-13-21 13 6-24-18-15 24-2z" fill="#fff" fill-opacity=".92"/>',
  moon: '<path d="M78 34a32 32 0 1 0 16 52 26 26 0 1 1-16-52z" fill="#fff" fill-opacity=".92"/>',
  heart: '<path d="M64 96L36 68a16 16 0 0 1 28-20 16 16 0 0 1 28 20z" fill="#fff" fill-opacity=".92"/>',
  crown: '<path d="M32 86l6-38 16 16 10-22 10 22 16-16 6 38z" fill="#fff" fill-opacity=".92"/>',
  bolt: '<path d="M70 26L40 70h20l-6 32 32-46H66z" fill="#fff" fill-opacity=".92"/>',
};
const shapeOf = (name) => {
  const keys = Object.keys(SHAPES);
  return SHAPES[keys[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % keys.length]];
};
const emojiSvg = (name) => {
  const h = HUES[name] ?? ([...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h} 80% 62%)"/><stop offset="1" stop-color="hsl(${(h + 40) % 360} 75% 45%)"/></linearGradient></defs><rect x="8" y="8" width="112" height="112" rx="36" fill="url(#g)"/>${shapeOf(name)}</svg>`;
};
const stickerSvg = (name, label) => {
  const h = HUES[name] ?? 220;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><rect x="16" y="16" width="288" height="288" rx="64" fill="hsl(${h} 70% 55%)"/><rect x="16" y="16" width="288" height="288" rx="64" fill="none" stroke="#fff" stroke-width="12"/><g transform="translate(32 8) scale(2)">${shapeOf(name)}</g><text x="160" y="282" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="${label.length > 8 ? 30 : 44}" fill="#fff">${label}</text></svg>`;
};
const chatImageSvg = () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2f6b"/><stop offset="1" stop-color="#7a5ac8"/></linearGradient></defs><rect width="480" height="320" fill="url(#s)"/><circle cx="360" cy="90" r="40" fill="#ffe7a3"/><path d="M0 250l90-70 80 50 110-90 200 140v40H0z" fill="#1b1d3a"/><rect x="170" y="150" width="90" height="70" rx="12" fill="#c98b5a"/><path d="M260 165h18a16 16 0 0 1 0 32h-18" fill="none" stroke="#c98b5a" stroke-width="10"/></svg>';

const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
const people = [mock.ME, mock.FRIENDS[0], mock.FRIENDS[1], mock.FRIENDS[2]];
const by = (i) => ({ id: people[i].id, username: people[i].username, displayName: people[i].displayName, avatarUrl: null });
const EMOJI_NAMES = ['tac', 'geri_sayim', 'gecekusu', 'kahve', 'ay', 'yildiz', 'alkis', 'kalp', 'ates', 'roket', 'zar', 'uyku'];
const state = {
  emojis: EMOJI_NAMES.map((name, i) => ({ id: uuid(100 + i), serverId: SID, kind: 'emoji', name, animated: name === 'tac', url: `${IMG}/e-${name}.svg`, createdAt: ago(2 + i * 20), createdBy: by(i % 4), useCount: 340 - i * 23 })),
  stickers: [
    { id: uuid(200), serverId: SID, kind: 'sticker', name: 'gg_kupa', animated: false, url: `${IMG}/s-kupa.svg`, description: 'GG', createdAt: ago(30), createdBy: by(1), useCount: 88 },
    { id: uuid(201), serverId: SID, kind: 'sticker', name: 'iyi_geceler', animated: false, url: `${IMG}/s-uyku.svg`, description: 'İyi geceler', createdAt: ago(200), createdBy: by(2), useCount: 41 },
    { id: uuid(202), serverId: SID, kind: 'sticker', name: 'selam_ver', animated: false, url: `${IMG}/s-selam.svg`, description: 'Selam', createdAt: ago(320), createdBy: by(0), useCount: 19 },
  ],
  archive: [{ id: uuid(150), serverId: SID, kind: 'emoji', name: 'eski_logo', animated: false, url: `${IMG}/e-eski_logo.svg`, deletedAt: ago(26), purgeAfter: new Date(Date.now() + 6 * 86400000 - 3600000).toISOString(), daysLeft: 6 }],
  requests: [
    { messageId: `req-1`, name: 'pizza_saati', imageUrl: `${IMG}/e-pizza_saati.svg`, votes: 14, author: { id: people[1].id, username: people[1].username, displayName: people[1].displayName } },
    { messageId: `req-2`, name: 'uykusuz', imageUrl: `${IMG}/e-uykusuz.svg`, votes: 9, author: { id: people[2].id, username: people[2].username, displayName: people[2].displayName } },
  ],
  favorites: [{ kind: 'emoji', id: uuid(100), serverId: SID }, { kind: 'emoji', id: uuid(300), serverId: 's-e2e-other' }, { kind: 'sticker', id: uuid(200), serverId: SID }],
  writes: [],
};
const OTHER = {
  id: 's-e2e-other',
  name: 'Piksel Atölye',
  iconUrl: null,
  emojis: ['elmas', 'pixel', 'dalga', 'kedi'].map((name, i) => ({ id: uuid(300 + i), serverId: 's-e2e-other', kind: 'emoji', name, animated: false, url: `${IMG}/e-${name}.svg` })),
  stickers: [{ id: uuid(310), serverId: 's-e2e-other', kind: 'sticker', name: 'bravo', animated: false, url: `${IMG}/s-bravo.svg` }],
};

function writeImages() {
  const dir = path.join(DIST, IMG);
  fs.mkdirSync(dir, { recursive: true });
  for (const n of [...EMOJI_NAMES, 'eski_logo', 'pizza_saati', 'uykusuz', 'elmas', 'pixel', 'dalga', 'kedi']) fs.writeFileSync(path.join(dir, `e-${n}.svg`), emojiSvg(n));
  fs.writeFileSync(path.join(dir, 's-kupa.svg'), stickerSvg('kupa', 'GG'));
  fs.writeFileSync(path.join(dir, 's-uyku.svg'), stickerSvg('uyku', 'İYİ GECELER'));
  fs.writeFileSync(path.join(dir, 's-selam.svg'), stickerSvg('selam', 'SELAM'));
  fs.writeFileSync(path.join(dir, 's-bravo.svg'), stickerSvg('gg', 'BRAVO'));
  fs.writeFileSync(path.join(dir, 'kahve_vakti.svg'), chatImageSvg());
}

const limits = (kind, manage = true) => {
  const now = model.slotLimits({ levels: LEVELS, boostCount: BOOSTS });
  const ladder = extras.ladderSteps({ levels: LEVELS, boostCount: BOOSTS });
  const used = kind === 'sticker' ? state.stickers.length : state.emojis.length + 229;
  return {
    level: now.level, boostCount: BOOSTS, slots: model.slotsFor(kind, now), used,
    emojiSlots: now.emojiSlots, stickerSlots: now.stickerSlots, stickersUnlocked: now.stickers, canManage: manage,
    ladder: ladder.map((s) => ({ level: s.level, boosts: s.boosts, emojiSlots: s.emojiSlots, stickerSlots: s.stickerSlots, reached: s.reached, current: s.current })),
  };
};

const sender = (i) => ({ id: people[i].id, username: people[i].username, display_name: people[i].displayName, displayName: people[i].displayName, avatar_url: null });
const msg = (id, i, content, minAgo, extra = {}) => ({ id, server_id: SID, channel_id: CHAT.id, sender_id: people[i].id, sender: sender(i), content, media_url: null, media_type: null, created_at: new Date(Date.now() - minAgo * 60000).toISOString(), reactions: [], ...extra });
const tok = (name) => { const e = state.emojis.find((x) => x.name === name); return e ? model.emojiToken(e) : `:${name}:`; };
const messages = () => [
  msg('sxp-m1', 1, 'Bu akşam turnuva var, herkes hazır mı?', 42),
  msg('sxp-m2', 2, `Hazırım ${tok('gecekusu')} ${tok('tac')}`, 38, { reactions: [[tok('gecekusu'), 0], [tok('gecekusu'), 1], [tok('gecekusu'), 3], [tok('alkis'), 3]].map(([emoji, i]) => ({ emoji, userId: people[i].id, username: people[i].username, messageId: 'sxp-m2' })) }),
  msg('sxp-m3', 3, '', 30, { media_url: `${IMG}/kahve_vakti.svg`, media_type: 'image', original_name: 'kahve vakti.png' }),
  msg('sxp-m4', 1, 'Bunu emoji yapalım bence', 28),
  msg('sxp-m5', 2, model.stickerToken(state.stickers[0]), 20),
];

const reArchive = (kind, id) => {
  const list = kind === 'sticker' ? state.stickers : state.emojis;
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return null;
  const [item] = list.splice(i, 1);
  const archived = { id: item.id, serverId: SID, kind, name: item.name, animated: item.animated, url: item.url, deletedAt: new Date().toISOString(), purgeAfter: new Date(Date.now() + 7 * 86400000).toISOString(), daysLeft: 7 };
  state.archive.unshift(archived);
  return archived;
};

function extraApi(p, method, q) {
  const k = (s) => (s === 'stickers' ? 'sticker' : 'emoji');
  if (/\/api\/servers\/my$/.test(p)) return { servers: SERVERS, ownedCount: 10, maxOwned: 100 };
  if (p === `/api/servers/${SID}`) return { server: SERVER };
  if (p === '/api/servers/expressions/mine') return { ready: true, plus: true, servers: [OTHER] };
  if (p === '/api/servers/expressions/favorites') {
    if (method === 'PUT') { state.writes.push(`fav ${method}`); return { ready: true, items: state.favorites, max: 50 }; }
    return { ready: true, items: state.favorites, max: 50 };
  }
  let m = p.match(new RegExp(`^/api/servers/${SID}/(emojis|stickers)$`));
  if (m) return m[1] === 'stickers' ? { ready: true, stickers: state.stickers, limits: limits('sticker') } : { ready: true, emojis: state.emojis, limits: limits('emoji') };
  if (p === `/api/servers/${SID}/emojis/requests`) return { ready: true, channel: { id: REQ_CH.id, name: REQ_CH.name }, items: state.requests, canManage: true };
  m = p.match(new RegExp(`^/api/servers/${SID}/(emojis|stickers)/archive$`));
  if (m) return { ready: true, days: 7, items: state.archive.filter((a) => a.kind === k(m[1])) };
  m = p.match(new RegExp(`^/api/servers/${SID}/(emojis|stickers)/archive/([^/]+)/restore$`));
  if (m && method === 'POST') {
    const i = state.archive.findIndex((a) => a.id === m[2]);
    if (i < 0) return { error: 'not_found', code: 'not_found' };
    const [a] = state.archive.splice(i, 1);
    const item = { id: a.id, serverId: SID, kind: a.kind, name: a.name, animated: a.animated, url: a.url, createdAt: new Date().toISOString(), createdBy: by(0), useCount: 0 };
    (a.kind === 'sticker' ? state.stickers : state.emojis).push(item);
    state.writes.push(`restore ${a.name}`);
    return { ok: true, [a.kind]: item };
  }
  m = p.match(new RegExp(`^/api/servers/${SID}/(emojis|stickers)/from-message$`));
  if (m && method === 'POST') {
    state.writes.push(`from-message ${k(m[1])}`);
    const item = { id: uuid(400 + state.writes.length), serverId: SID, kind: k(m[1]), name: 'kahve_vakti', animated: false, url: `${IMG}/kahve_vakti.svg`, createdAt: new Date().toISOString(), createdBy: by(0), useCount: 0 };
    (m[1] === 'stickers' ? state.stickers : state.emojis).push(item);
    return { [k(m[1])]: item, limits: limits(k(m[1])) };
  }
  m = p.match(new RegExp(`^/api/servers/${SID}/(emojis|stickers)/([0-9a-f-]{36})$`));
  if (m && method === 'DELETE') {
    state.writes.push(`delete ${m[2]}`);
    return { ok: true, archivedItem: reArchive(k(m[1]), m[2]) };
  }
  m = p.match(new RegExp(`^/api/servers/${SID}/channels/([^/]+)/messages$`));
  if (m) return { messages: m[1] === CHAT.id ? messages() : [], hasMore: false, reactionsIncluded: true };
  void q;
  return undefined;
}

/* ---------------- run ---------------- */

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  writeImages();
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi });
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
  const openChannel = async (page, label) => {
    await page.goto(`${baseUrl}/servers/${SID}/${CHAT.id}`, { waitUntil: 'load' });
    const ok = await visible(page.locator('[data-testid="sxp-open"]'), 25000);
    check(ok, `${label}: no expressions button in the channel header (url ${page.url()})`);
    await noSplash(page);
    await page.waitForTimeout(700);
    return ok;
  };

  try {
    for (const theme of ['dark', 'light']) {
      const tag = `desktop-${theme}`;
      const { ctx, page } = await newCtx({ viewport: { width: 1440, height: 900 } }, theme);
      if (await openChannel(page, tag)) {
        await setTheme(page, theme);
        // 1. server emoji in text and reactions
        check(await visible(page.locator('img.reaction-server-emoji')), `${tag} 1: a server emoji reaction is not drawn as an image`);
        check(await page.locator('img[alt=":gecekusu:"], img[alt="gecekusu"], img[title=":gecekusu:"]').count() > 0 || await page.locator('.message-content img').count() > 0, `${tag} 1: the server emoji in the message text is not drawn`);
        await page.locator('img.reaction-server-emoji').first().scrollIntoViewIfNeeded().catch(() => {});

        // 2. docked panel
        await page.locator('[data-testid="sxp-open"]').click();
        const dock = page.locator('.sxp-dock');
        check(await visible(dock), `${tag} 2: the panel did not dock next to the chat`);
        check(await visible(page.locator('[data-testid="sxp-ladder"]')), `${tag} 2: no boost ladder`);
        const steps = await page.locator('[data-testid="sxp-ladder"] .sxp-step').count();
        check(steps === 4, `${tag} 2: ladder has ${steps} steps, expected 4`);
        check(await visible(page.locator('[data-testid="sxp-row-tac"]')), `${tag} 2: newest emoji row missing`);
        check(await visible(page.locator('[data-testid="sxp-req-pizza_saati"]')), `${tag} 2: request with votes missing`);
        check(await visible(page.locator('[data-testid="sxp-arch-eski_logo"]')), `${tag} 2: archive banner missing`);
        await page.waitForTimeout(400);
        await shot(page, `${tag}-panel`, theme === 'dark' ? 'desktop-dark' : 'desktop-light');

        // 3. delete -> archive -> restore
        if (theme === 'dark') {
          await page.locator('[data-testid="sxp-del-tac"]').click();
          check(await visible(page.locator('[data-testid="sxp-arch-tac"]')), `${tag} 3: deleting did not leave an undo banner`);
          await shot(page, `${tag}-undo`, 'desktop-dark-undo');
          await page.locator('[data-testid="sxp-restore-tac"]').click();
          check(await visible(page.locator('[data-testid="sxp-row-tac"]')), `${tag} 3: restore did not bring the emoji back`);
          check(await page.locator('[data-testid="sxp-arch-tac"]').count() === 0, `${tag} 3: restored item still in the archive`);
          const drawn = await page.locator('.message-text img[alt=":tac:"]').first().waitFor({ state: 'attached', timeout: 5000 }).then(() => true, () => false);
          if (!drawn) {
            const html = await page.locator('.message-text', { hasText: 'Hazırım' }).first().innerHTML().catch(() => '');
            fails.push(`${tag} 3: the restored emoji is not drawn in the message again (${html.slice(0, 400)})`);
          }

          // 4. drag a chat image onto the panel
          const img = page.locator('.message-media-trigger').first();
          check(await visible(img), `${tag} 4: no chat image to drag`);
          const draggable = await img.getAttribute('draggable').catch(() => null);
          check(draggable === 'true', `${tag} 4: chat image is not draggable (draggable=${draggable})`);
          await page.evaluate(([mime, payload]) => {
            const target = document.querySelector('.sxp-body');
            const dt = new DataTransfer();
            dt.setData(mime, payload);
            target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
            target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
          }, [CHAT_IMAGE_MIME, JSON.stringify({ serverId: SID, channelId: CHAT.id, messageId: 'sxp-m3', url: `${baseUrl}${IMG}/kahve_vakti.svg`, name: 'kahve vakti.png' })]);
          const nameField = page.locator('[data-testid="sxp-drop-name"]');
          check(await visible(nameField), `${tag} 4: dropping a chat image did not open the add card`);
          check((await nameField.inputValue().catch(() => '')) === 'kahve_vakti', `${tag} 4: suggested name is not kahve_vakti`);
          await shot(page, `${tag}-drop`, 'desktop-dark-drop');
          await page.locator('[data-testid="sxp-drop-add"]').click();
          check(await visible(page.locator('[data-testid="sxp-row-kahve_vakti"]')), `${tag} 4: the new emoji is not listed`);
          check(state.writes.includes('from-message emoji'), `${tag} 4: no from-message request`);
        }

        // 5. composer picker
        await page.locator('[data-testid="sxp-close"]').click().catch(() => {});
        await page.locator('.composer-right .composer-action-btn').first().click();
        const picker = page.locator('.emoji-picker');
        check(await visible(picker), `${tag} 5: composer picker did not open`);
        check(await visible(page.locator('[data-testid="sxp-tab-sticker"]')), `${tag} 5: no Çıkartma tab`);
        check(await visible(page.locator('[data-testid="sxp-emoji-sections"]')), `${tag} 5: no server emoji sections`);
        check(await visible(page.locator('[data-testid="sxp-emoji-elmas"]')), `${tag} 5: no other-server emoji for Descall+`);
        await page.locator('[data-testid="sxp-emoji-gecekusu"]').first().hover().catch(() => {});
        await page.waitForTimeout(300);
        await shot(page, `${tag}-picker`, `${tag}-picker`);
        await page.locator('[data-testid="sxp-tab-sticker"]').click();
        check(await visible(page.locator('[data-testid="sxp-sticker-gg_kupa"]')), `${tag} 5: no starred sticker under Favoriler`);
        await page.locator('[data-testid="sxp-pack-server"]').click().catch(() => fails.push(`${tag} 5: no server sticker pack`));
        check(await visible(page.locator('[data-testid="sxp-sticker-selam_ver"]')), `${tag} 5: the server pack does not list its stickers`);
        await shot(page, `${tag}-stickers`, theme === 'dark' ? 'desktop-dark-stickers' : null);
      }
      await ctx.close();
    }

    // iPhone
    {
      const tag = 'iphone';
      const { ctx, page } = await newCtx({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA }, 'dark');
      if (await openChannel(page, tag)) {
        await page.locator('.composer-right .composer-action-btn').first().click().catch(() => {});
        if (await visible(page.locator('[data-testid="sxp-tab-sticker"]'))) {
          await page.locator('[data-testid="sxp-tab-sticker"]').click();
          check(await visible(page.locator('[data-testid="sxp-pack-server"]')), `${tag}: sticker packs missing`);
          await page.locator('[data-testid="sxp-pack-server"]').click().catch(() => {});
          await page.waitForTimeout(300);
          await shot(page, `${tag}-stickers`, 'iphone-stickers');
          await page.keyboard.press('Escape').catch(() => {});
          await page.locator('.composer-right .composer-action-btn').first().click().catch(() => {});
        } else {
          fails.push(`${tag}: composer picker did not open`);
        }
        await page.locator('[data-testid="sxp-open"]').click();
        const sheet = page.locator('.sxp-sheet');
        check(await visible(sheet), `${tag}: the panel did not open as a sheet`);
        check(await sheet.getAttribute('aria-modal').catch(() => null) === 'true', `${tag}: sheet is not aria-modal`);
        await page.waitForTimeout(500);
        await shot(page, `${tag}-sheet`, 'iphone-sheet');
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
    console.error(`serverEmoji e2e: ${fails.length} problem(s)\n - ${fails.join('\n - ')}`);
    process.exit(1);
  }
  console.log('serverEmoji e2e ok');
}

main().catch((err) => { console.error(err); process.exit(1); });
