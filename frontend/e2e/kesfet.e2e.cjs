'use strict';

/**
 * Sunucuya katıl > Keşfet, owner pick draft A "Kart vitrini" (docs/design/kesfet/draft-a-*.png,
 * owner: "birebir aynısı olacak") in the real built app against the local mock backend
 * (perf/mockBackend.cjs). Every other URL is aborted, so nothing leaves the machine.
 *
 * Desktop 1280x820 (dark + light): the server list's "Sunucuya katıl" opens the modal, Keşfet tab:
 *   780 x 640 modal, title + tabs + X on one row, search with Ctrl K + Popüler / Yeni / Aktif,
 *   count line, two columns of cards (cover, icon over it, pills, name, 2-line description, members,
 *   Katıl / Aç on one line), the list scrolls inside a fixed height, first request asks sort=members,
 *   the loading skeleton has the loaded card's cover and icon place (every lazy stylesheet loaded),
 *   chips change the sort, Ctrl K focuses the search, an empty search says so and "Davet kodu gir"
 *   opens the invite tab, Katıl shows "Katılıyor…" then closes, "Daha fazla göster" loads page 2.
 * iPhone 390x844: Ekle > Sunucuya katıl > Keşfet = the same cards in one column.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/kesfet.e2e.cjs [--dist=dist-e2e] [--out=/tmp/kesfet-e2e] [--shots=../docs/design/kesfet]
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-kesfet-e2e');
const SHOTS = args.shots ? path.resolve(args.shots) : null;
const PORT = Number(args.port || 5361);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const svg = (body) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">${body}</svg>`)}`;
const grad = (c, a = 135) => `<defs><linearGradient id="g" gradientTransform="rotate(${a - 90} .5 .5)"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/>`;
const icon = (c, ini) => svg(`${grad(c)}<text x="100" y="124" font-family="Inter,Arial" font-weight="800" font-size="${ini.length > 1 ? 68 : 88}" fill="#fff" text-anchor="middle">${ini}</text>`);
const banner = (c) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="160" viewBox="0 0 600 160"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient><radialGradient id="r" cx=".8" cy=".2" r=".35"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><rect width="600" height="160" fill="url(#g)"/><rect width="600" height="160" fill="url(#r)"/></svg>`)}`;

/** The draft's servers (real public servers of 18 Dec 2026, placeholder art). */
const RAW = [
  ['top', 'Descall Topluluk', 1416, ['#4f6cf0', '#8a5cf6'], 'DT', true, true, true, "Descall'un resmi topluluk sunucusu. Yeni gelenler burada tanışır, soru sorar, oyun ve sohbet eder."],
  ['yar', 'Descall Yardım', 21, ['#1fa67a', '#3ccf9b'], 'DY', true, false, false, "Descall'da yeni misin, bir yerde takıldın ya da hata mı buldun? Burada sor, ekip ve gönüllüler yardım etsin."],
  ['lol', 'LOL TR', 11, ['#2b3340', '#56606f'], 'LT', false, true, false, ''],
  ['muz', 'Descall Müzik', 11, ['#e0457b', '#f59e5b'], 'DM', true, false, false, 'Dinleyen, çalan, üreten herkes: ne dinlediğini paylaş, kendi müziğini göster, birlikte dinle.'],
  ['yaz', 'Descall Yazılım', 8, ['#0e9fb5', '#5865f2'], 'DY', true, false, false, 'Kod öğrenen ve yazanlar: başlangıç soruları, web, oyun geliştirme, projeler, iş ve staj.'],
  ['tan', 'Descall Tanışma', 8, ['#f2994a', '#f2c94c'], 'DT', true, false, false, 'Yeni insanlarla tanışmak isteyenlerin sunucusu: kendini tanıt, günün sorusuna cevap ver, konuş.'],
  ['nis', 'Descall Nişancı', 6, ['#d64045', '#7a1f2b'], 'DN', true, false, false, 'FPS ve battle royale oyuncuları: Counter-Strike 2, Apex Legends, Rainbow Six Siege, Fortnite.'],
  ['hon', 'HonoredSkull Kingdom', 6, ['#6b5b95', '#a08bd6'], 'HK', false, false, false, 'Bir oyun topluluğu: takım arkadaşı bul, klip paylaş, sese katıl.'],
  ['ani', 'Descall Anime', 4, ['#ff6fa8', '#a66bff'], 'DA', true, false, false, 'Anime, manga, webtoon ve çizim: sezonun animeleri, öneriler, fan çizimleri, birlikte izle.'],
  ['tru', 'Truva Online', 4, ['#b8862b', '#5a3d12'], 'TO', true, false, false, 'Truva Online resmi topluluğu. Antik Mitolojik MMORPG.'],
  ['aff', 'Affetmez 53', 4, ['#3d4a3a', '#7d8c6a'], 'A5', false, false, true, '53 rize kader gülmedi bize'],
  ['ali', 'alican', 2, ['#7a5230', '#a0703f'], 'A', false, false, false, 'Bir oyun topluluğu: takım arkadaşı bul, klip paylaş, sese katıl.'],
];
const PUBLIC = RAW.map(([key, name, memberCount, c, ini, hasBanner, isMember, communityEnabled, description], i) => ({
  id: `00000000-0000-4000-8000-0000000ks${String(i).padStart(3, '0')}`.slice(-36),
  key, name, memberCount, iconUrl: icon(c, ini), bannerUrl: hasBanner ? banner(c) : null, splashUrl: null,
  description: description || null, isMember, communityEnabled, isPublic: true,
  createdAt: new Date(Date.UTC(2026, 11, 1 + i)).toISOString(), updatedAt: new Date(Date.UTC(2026, 11, 18, 12 - i)).toISOString(),
}));
const FILLER = Array.from({ length: 18 }, (_, i) => ({
  ...PUBLIC[11], id: `00000000-0000-4000-8000-00000000f${String(i).padStart(3, '0')}`.slice(-36), key: `f${i}`,
  name: `Oyun grubu ${i + 1}`, memberCount: 1, isMember: false, communityEnabled: false,
}));

const state = { many: false, requests: [], joins: [], hold: false };
function discover(query) {
  const all = state.many ? [...PUBLIC, ...FILLER] : PUBLIC;
  const q = String(query.get('q') || '').toLowerCase();
  const sort = query.get('sort') || 'new';
  const limit = Number(query.get('limit') || 24);
  const offset = Number(query.get('offset') || 0);
  state.requests.push({ q, sort, offset });
  let rows = all.filter((s) => !q || s.name.toLowerCase().includes(q));
  if (sort === 'members') rows = [...rows].sort((a, b) => b.memberCount - a.memberCount);
  else if (sort === 'new') rows = [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  else rows = [...rows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const page = rows.slice(offset, offset + limit);
  return { servers: page, sort, offset, nextOffset: rows.length > offset + limit ? offset + limit : null };
}
function extraApi(p, method, query) {
  if (p === '/api/servers/discover' && method === 'GET') return discover(query);
  const m = p.match(/^\/api\/servers\/discover\/([^/]+)\/join$/);
  if (m && method === 'POST') {
    state.joins.push(m[1]);
    const s = PUBLIC.find((x) => x.id === m[1]);
    return { server: { ...s, isMember: true } };
  }
  return undefined;
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--font-render-hinting=none'] });
  const fails = [];
  const errors = [];

  const newCtx = async (opts, theme) => {
    const ctx = await browser.newContext({ ...opts, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (/\/api\/servers\/discover\/[^/]+\/join$/.test(url)) return new Promise((done) => setTimeout(() => done(r.continue()), 900));
      if (state.hold && /\/api\/servers\/discover\?/.test(url)) return undefined; // stays loading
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
  const shot = async (page, name, ref) => {
    await page.mouse.move(2, 2).catch(() => {});
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file }).catch(() => {});
    if (SHOTS && ref) fs.copyFileSync(file, path.join(SHOTS, `built-${ref}.png`));
  };
  const check = (ok, label) => { if (!ok) fails.push(label); };
  const visible = (loc, timeout = 8000) => loc.first().waitFor({ state: 'visible', timeout }).then(() => true, () => false);
  const settle = (page) => page.waitForFunction(() => {
    const k = document.querySelector('.ksf');
    return k && k.getAttribute('data-state') !== 'loading';
  }, null, { timeout: 10000 }).then(() => page.waitForTimeout(450), () => {});

  const openDesk = async (page, tag) => {
    await page.goto(`${baseUrl}/servers`, { waitUntil: 'load' });
    const btn = page.locator('button[aria-label="Sunucuya katıl"]');
    check(await visible(btn, 25000), `${tag}: no "Sunucuya katıl" button`);
    await page.waitForTimeout(800);
    await btn.first().click();
    const modal = page.locator('.server-join-modal.ksf-modal');
    check(await visible(modal), `${tag}: the modal did not open`);
    await modal.locator('.ksf-seg button', { hasText: 'Keşfet' }).click();
    await settle(page);
    return modal;
  };

  try {
    for (const theme of ['dark', 'light']) {
      const tag = `desktop-${theme}`;
      state.requests = []; state.joins = []; state.many = false;
      const { ctx, page } = await newCtx({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 1.5 }, theme);
      if (theme === 'light') await page.goto(`${baseUrl}/servers`).then(() => setTheme(page, 'light'));
      const modal = await openDesk(page, tag);
      if (theme === 'light') await setTheme(page, 'light');
      const box = await modal.boundingBox();
      check(box && Math.abs(box.width - 780) <= 1 && Math.abs(box.height - 640) <= 1, `${tag}: modal ${box?.width}x${box?.height}, draft 780x640`);
      check(state.requests[0]?.sort === 'members', `${tag}: first request sort=${state.requests[0]?.sort}, expected members (Popüler)`);
      const head = await modal.locator('.ksf-mh').boundingBox();
      const seg = await modal.locator('.ksf-seg').boundingBox();
      check(head && seg && seg.y >= head.y && seg.y + seg.height <= head.y + head.height + 1, `${tag}: tabs are not on the title row`);
      const names = await modal.locator('.ksf-card .ksf-name').allTextContents();
      check(names.slice(0, 6).join('|') === 'Descall Topluluk|Descall Yardım|LOL TR|Descall Müzik|Descall Yazılım|Descall Tanışma', `${tag}: order ${names.slice(0, 6).join('|')}`);
      const cards = await modal.locator('.ksf-card').evaluateAll((els) => els.slice(0, 4).map((e) => { const r = e.getBoundingClientRect(); const b = e.querySelector('.ksf-foot').getBoundingClientRect(); const d = e.querySelector('.ksf-desc').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, foot: b.y, desc: d.height }; }));
      check(cards.length === 4 && cards[0].y === cards[1].y && cards[1].x > cards[0].x, `${tag}: cards are not two per row`);
      check(cards.every((c) => Math.abs(c.desc - 36) < 0.6), `${tag}: description is not 2 lines tall (${cards.map((c) => c.desc)})`);
      check(cards[0].foot === cards[1].foot && cards[2].foot === cards[3].foot, `${tag}: buttons of a row are not on one line`);
      check(await modal.locator('.ksf-line').innerText().then((t) => /12 sunucu · en kalabalıktan aza/.test(t)), `${tag}: count line`);
      check(await modal.locator('.ksf-card').first().locator('.ksf-pill.is-mem').count() === 1, `${tag}: member pill missing on Descall Topluluk`);
      check(await modal.locator('.ksf-card').first().locator('.ksf-btn', { hasText: 'Aç' }).count() === 1, `${tag}: member card should offer Aç`);
      const scroll = await modal.locator('.ksf-scroll').evaluate((e) => ({ sh: e.scrollHeight, ch: e.clientHeight, ov: getComputedStyle(e).overflowY }));
      check(scroll.sh > scroll.ch && scroll.ov === 'auto', `${tag}: list should scroll inside the modal`);
      await shot(page, `${tag}-kesfet`, `a-masaustu-${theme}`);
      if (theme === 'light') { await ctx.close(); continue; }

      // sort chips
      await modal.locator('.ksf-chip[data-sort="new"]').click();
      await settle(page);
      check(state.requests.at(-1)?.sort === 'new', `${tag}: Yeni did not ask sort=new`);
      check(await modal.locator('.ksf-chip[data-sort="new"]').getAttribute('aria-checked') === 'true', `${tag}: Yeni chip not checked`);
      check(await modal.locator('.ksf-line').innerText().then((t) => /en yeniden eskiye/.test(t)), `${tag}: count line for Yeni`);
      await modal.locator('.ksf-chip[data-sort="members"]').click();
      await settle(page);

      // Ctrl K
      await modal.locator('.ksf-name').first().click();
      await page.keyboard.press('Control+k');
      check(await page.evaluate(() => document.activeElement?.closest('.ksf-search') != null), `${tag}: Ctrl K did not focus the search`);

      // no results
      await page.keyboard.type('minecraftt');
      await page.waitForTimeout(400);
      await settle(page);
      check(await visible(modal.locator('.ksf-empty-title', { hasText: '“minecraftt” için sunucu bulunamadı' }), 3000), `${tag}: no-results title`);
      check(await modal.locator('.ksf-line').innerText().then((t) => /0 sonuç/.test(t)), `${tag}: count line for an empty search`);
      await shot(page, `${tag}-bos-arama`, 'a-bos-arama');
      await modal.locator('.ksf-btn', { hasText: 'Davet kodu gir' }).click();
      check(await visible(modal.locator('.ksf-invite')), `${tag}: Davet kodu gir did not open the invite tab`);
      check(await modal.evaluate((e) => e.classList.contains('is-invite')), `${tag}: modal not in invite mode`);
      await shot(page, `${tag}-davet`, 'a-davet-kodu');
      await modal.locator('.ksf-seg button', { hasText: 'Keşfet' }).click();
      await settle(page);

      // join
      const yardim = modal.locator('.ksf-card', { hasText: 'Descall Yardım' });
      await yardim.locator('.ksf-btn', { hasText: 'Katıl' }).click();
      check(await visible(yardim.locator('.ksf-btn.is-busy', { hasText: 'Katılıyor' }), 2000), `${tag}: no Katılıyor… state`);
      await shot(page, `${tag}-katiliyor`, 'a-katiliyor');
      check(await modal.waitFor({ state: 'detached', timeout: 6000 }).then(() => true, () => false), `${tag}: modal did not close after joining`);
      check(state.joins.length === 1, `${tag}: join calls ${state.joins.length}`);
      await ctx.close();
    }

    // loading skeleton = the loaded card's layout, with every lazy stylesheet of the build loaded
    // (owner screenshot 19 Dec 2026: after the admin panel had been opened, admin-moddesk.css's bare
    // `.is-skel { display: flex }` turned the skeleton card into a row: no cover, icon on the top edge).
    {
      const tag = 'desktop-skeleton';
      const { ctx, page } = await newCtx({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 1.5 }, 'dark');
      const modal = await openDesk(page, tag);
      const loaded = await modal.locator('.ksf-card').first().evaluate((c) => {
        const r = c.getBoundingClientRect(); const b = c.querySelector('.ksf-ban').getBoundingClientRect(); const i = c.querySelector('.ksf-ico').getBoundingClientRect();
        return { w: r.width, banW: b.width, banH: b.height, icoTop: i.top - r.top, icoLeft: i.left - r.left };
      });
      const assets = path.join(DIST, 'assets');
      for (const f of fs.readdirSync(assets).filter((n) => n.endsWith('.css'))) await page.addStyleTag({ content: fs.readFileSync(path.join(assets, f), 'utf8') });
      state.hold = true;
      await modal.locator('.ksf-chip[data-sort="new"]').click();
      check(await visible(modal.locator('.ksf-card.is-skel'), 4000), `${tag}: no skeleton while loading`);
      const skel = await modal.locator('.ksf-card.is-skel').evaluateAll((els) => els.map((c) => {
        const r = c.getBoundingClientRect(); const b = c.querySelector('.ksf-ban').getBoundingClientRect(); const i = c.querySelector('.ksf-ico').getBoundingClientRect();
        return { w: r.width, banW: b.width, banH: b.height, icoTop: i.top - r.top, icoLeft: i.left - r.left, display: getComputedStyle(c).display };
      }));
      check(skel.length === 4, `${tag}: ${skel.length} skeleton cards, expected 4`);
      for (const [n, k] of skel.entries()) {
        check(k.display === 'block', `${tag}: skeleton card ${n} display ${k.display}, expected block`);
        check(Math.abs(k.banW - k.w) < 1 && Math.abs(k.banH - loaded.banH) < 1, `${tag}: skeleton card ${n} cover ${k.banW}x${k.banH}, loaded ${loaded.banW}x${loaded.banH}`);
        check(Math.abs(k.icoTop - loaded.icoTop) < 1 && Math.abs(k.icoLeft - loaded.icoLeft) < 1, `${tag}: skeleton card ${n} icon at ${k.icoLeft},${k.icoTop}, loaded card ${loaded.icoLeft},${loaded.icoTop}`);
      }
      await shot(page, `${tag}-yukleniyor`, 'a-yukleniyor');
      state.hold = false;
      await ctx.close();
    }

    // load more
    {
      const tag = 'desktop-more';
      state.requests = []; state.many = true;
      const { ctx, page } = await newCtx({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 1.5 }, 'dark');
      const modal = await openDesk(page, tag);
      check(await modal.locator('.ksf-line').innerText().then((t) => /24\+ sunucu/.test(t)), `${tag}: count line should say 24+`);
      const more = modal.locator('.ksf-more .ksf-btn');
      await modal.locator('.ksf-scroll').evaluate((e) => { e.scrollTop = e.scrollHeight; });
      check(await visible(more), `${tag}: no Daha fazla göster`);
      await page.waitForTimeout(300);
      await shot(page, `${tag}-sonu`, 'a-daha-fazla');
      await more.click();
      await page.waitForTimeout(700);
      check(await modal.locator('.ksf-card').count() === 30, `${tag}: after page 2 ${await modal.locator('.ksf-card').count()} cards, expected 30`);
      check(state.requests.at(-1)?.offset === 24, `${tag}: page 2 offset ${state.requests.at(-1)?.offset}`);
      check(await modal.locator('.ksf-more').count() === 0, `${tag}: Daha fazla göster still there at the end`);
      await ctx.close();
      state.many = false;
    }

    // iPhone
    {
      const tag = 'iphone';
      const { ctx, page } = await newCtx({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA }, 'dark');
      await page.goto(`${baseUrl}/servers`, { waitUntil: 'load' });
      await page.waitForTimeout(4000);
      const opened = await page.evaluate(() => {
        const btn = [...document.querySelectorAll('button[aria-label="Ekle"]')].find((b) => b.offsetParent);
        btn?.click();
        return Boolean(btn);
      });
      check(opened, `${tag}: no Ekle button`);
      await page.waitForTimeout(800);
      const joinRow = page.getByText('Sunucuya katıl', { exact: false }).last();
      check(await visible(joinRow, 4000), `${tag}: no Sunucuya katıl row`);
      await joinRow.click().catch(() => {});
      await page.waitForTimeout(800);
      const discRow = page.getByText('Keşfet', { exact: false }).last();
      if (await visible(discRow, 3000)) await discRow.click().catch(() => {});
      check(await visible(page.locator('.ksf.is-hub'), 6000), `${tag}: Keşfet page did not open`);
      await settle(page);
      await page.waitForTimeout(500);
      const w = await page.locator('.ksf.is-hub .ksf-card').first().boundingBox();
      check(w && w.width > 340, `${tag}: cards are not one column (${w?.width})`);
      await shot(page, `${tag}-kesfet`, 'a-telefon');
      await ctx.close();
    }
  } catch (err) {
    fails.push(`crash: ${err && err.stack || err}`);
  } finally {
    await browser.close();
    await srv.close?.();
  }
  const relevant = errors.filter((e) => !/ResizeObserver|Failed to fetch|NetworkError|aborted/i.test(e));
  if (relevant.length) fails.push(...relevant.map((e) => `page error: ${e}`));
  console.log(`shots in ${OUT}`);
  if (fails.length) {
    console.error(`kesfet.e2e: ${fails.length} failure(s)\n - ${fails.join('\n - ')}`);
    process.exit(1);
  }
  console.log('kesfet.e2e: ok');
  process.exit(0);
}

main();
