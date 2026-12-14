'use strict';

/**
 * Server header menu + Server Settings navigation, owner pick draft A ("closest to Discord",
 * docs/design/server-menu-v2/draft-a.*) in the real built app against the local mock backend
 * (perf/mockBackend.cjs). Every other URL is aborted, so nothing leaves the machine.
 *
 * Desktop web 1440x900, dark and light (owner of the server):
 *   1. the server name opens the narrow menu under the header: Davet et first, Sunucu ayarları,
 *      Kanal / Kategori oluştur, Bildirimler (submenu), Sessize al, Sunucu profilim, Klasöre taşı,
 *      Okundu, ID kopyala, Sunucudan ayrıl last; no Roller / Denetim / Sunucuyu sil rows
 *   2. Bildirim ayarları opens its own submenu: Tüm mesajlar / Sadece @bahsetmeler / Hiçbiri
 *   3. Sunucu ayarları opens the settings desk: grouped left menu, Genel Bakış pane, Roller page,
 *      Sunucuyu sil at the bottom of the menu; Esc closes it
 *   4. right-click on the server in the server list offers the same rows in the same order
 * iPhone 390x844: the server name opens the bottom sheet (hero + round actions + grouped rows),
 * Ayarlar opens the grouped settings list.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/serverMenuV2.e2e.cjs [--dist=dist-e2e] [--out=/tmp/server-menu-v2-e2e] [--shots=../docs/design/server-menu-v2]
 * `--shots` also copies the reference screens as built-*.png.
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-server-menu-v2-e2e');
const SHOTS = args.shots ? path.resolve(args.shots) : null;
const PORT = Number(args.port || 5361);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const base = JSON.parse(JSON.stringify(mock.SERVERS[1]));
const SID = base.id;
const SERVER = { ...base, name: 'Descall Topluluk', memberCount: 1284 };
const SERVERS = mock.SERVERS.map((s) => (s.id === SID ? SERVER : s));
const CHAT = SERVER.channels.find((c) => c.type === 'text');

/** The header menu, top to bottom, for the owner (SERVER_EVENTS_ENABLED is on; "rules" only shows when the server has rules). */
const MENU_ORDER = ['invite', 'settings', 'createChannel', 'createCategory', 'createEvent', 'notifications', 'mute', 'nickname', 'moveToFolder', 'markRead', 'copyId', 'leave'];

function extraApi(p) {
  if (/\/api\/servers\/my$/.test(p)) return { servers: SERVERS, ownedCount: 10, maxOwned: 100 };
  if (p === `/api/servers/${SID}`) return { server: SERVER };
  return undefined;
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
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
  const shot = async (page, name, ref, { keepMouse = false } = {}) => {
    if (!keepMouse) await page.mouse.move(2, 2).catch(() => {});
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file }).catch(() => {});
    shots.push(file);
    if (SHOTS && ref) fs.copyFileSync(file, path.join(SHOTS, `built-${ref}.png`));
  };
  const check = (ok, label) => { if (!ok) fails.push(label); };
  const visible = (loc, timeout = 8000) => loc.first().waitFor({ state: 'visible', timeout }).then(() => true, () => false);
  const menuIds = (page, sel) => page.locator(`${sel} > [data-ctxm-id], ${sel} .ctxm-list > [data-ctxm-id], ${sel} [role="menuitem"][data-ctxm-id]`).evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('data-ctxm-id')))]);
  const openChannel = async (page, label, phone = false) => {
    // Phone: the channel list (server header) is its own screen; desktop opens a text channel.
    await page.goto(phone ? `${baseUrl}/servers/${SID}` : `${baseUrl}/servers/${SID}/${CHAT.id}`, { waitUntil: 'load' });
    const ok = await visible(page.locator('[data-testid="smv2-title"]'), 25000);
    check(ok, `${label}: no server name button in the header (url ${page.url()})`);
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
        // 1. header menu
        await page.locator('[data-testid="smv2-title"]').click();
        const menu = page.locator('.ctxm.smv2-menu').first();
        check(await visible(menu), `${tag} 1: the server name did not open the menu`);
        const ids = await menuIds(page, '.ctxm.smv2-menu');
        check(JSON.stringify(ids) === JSON.stringify(MENU_ORDER), `${tag} 1: menu rows ${JSON.stringify(ids)}, expected ${JSON.stringify(MENU_ORDER)}`);
        for (const gone of ['delete', 'roles', 'audit', 'bans', 'community', 'changeIcon']) {
          check(!ids.includes(gone), `${tag} 1: menu still offers ${gone}`);
        }
        const head = await page.locator('.server-shell-header').first().boundingBox();
        const box = await menu.boundingBox();
        check(head && box && box.y >= head.y + head.height - 2 && box.y <= head.y + head.height + 16, `${tag} 1: menu is not right under the header (${JSON.stringify(head)} / ${JSON.stringify(box)})`);
        check(box && box.width <= 260, `${tag} 1: menu is ${box?.width}px wide, expected a narrow Discord menu`);
        const label = await menu.locator('[data-ctxm-id="settings"] .ctxm-label').first().boundingBox();
        const icon = await menu.locator('[data-ctxm-id="settings"] .ctxm-ic').first().boundingBox();
        check(label && icon && icon.x > label.x, `${tag} 1: icon must sit right of the label`);
        check(await page.locator('.server-shell-header.is-menu-open').count() === 1, `${tag} 1: header does not show the open state`);
        await page.waitForTimeout(300);
        await shot(page, `${tag}-menu`, theme === 'dark' ? 'desktop-dark-menu' : 'desktop-light-menu');

        // 2. notifications submenu
        await menu.locator('[data-ctxm-id="notifications"]').hover();
        const sub = page.locator('.ctxm.is-sub').first();
        if (!(await visible(sub, 2500))) await menu.locator('[data-ctxm-id="notifications"]').click().catch(() => {});
        check(await visible(sub), `${tag} 2: Bildirim ayarları did not open its submenu`);
        const subIds = await sub.locator('[data-ctxm-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-ctxm-id')));
        check(subIds.length === 3, `${tag} 2: submenu rows ${JSON.stringify(subIds)}`);
        await page.waitForTimeout(250);
        if (theme === 'dark') await shot(page, `${tag}-notifications`, 'desktop-dark-notifications', { keepMouse: true });
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);

        // 3. settings desk
        if (!(await page.locator('.ctxm.smv2-menu').count())) await page.locator('[data-testid="smv2-title"]').click();
        await page.locator('.ctxm.smv2-menu [data-ctxm-id="settings"]').first().click();
        const desk = page.locator('[data-testid="smv2-desk"]');
        check(await visible(desk), `${tag} 3: Sunucu ayarları did not open the settings desk`);
        const groups = await desk.locator('.smv2-nav-group').count();
        check(groups >= 4, `${tag} 3: settings menu has ${groups} groups`);
        const pages = await desk.locator('[data-smv2-page]').evaluateAll((els) => els.map((e) => e.getAttribute('data-smv2-page')));
        for (const want of ['ov', 'rl', 'ex', 'cm', 'iv', 'au', 'bn', 'del']) check(pages.includes(want), `${tag} 3: settings menu misses ${want} (${pages.join(',')})`);
        check(pages[pages.length - 1] === 'del', `${tag} 3: Sunucuyu sil is not the last row`);
        check(await desk.locator('[data-smv2-page="ov"].is-on').count() === 1, `${tag} 3: Genel Bakış is not selected`);
        check(await visible(desk.locator('.smv2-pane .server-modal.is-embedded')), `${tag} 3: Genel Bakış pane is empty`);
        await page.waitForTimeout(400);
        await shot(page, `${tag}-settings`, theme === 'dark' ? 'desktop-dark-settings' : 'desktop-light-settings');
        await desk.locator('[data-smv2-page="rl"]').click();
        check(await desk.locator('[data-smv2-page="rl"].is-on').count() === 1, `${tag} 3: Roller did not become the selected page`);
        await page.waitForTimeout(500);
        if (theme === 'dark') await shot(page, `${tag}-settings-roles`, 'desktop-dark-settings-roles');
        // Emoji ve Çıkartmalar opens inside the desk (owner report: it closed the desk and
        // opened the side panel next to the chat).
        await desk.locator('[data-smv2-page="ex"]').click();
        await page.waitForTimeout(500);
        check(await visible(desk), `${tag} 3: Emoji ve Çıkartmalar closed the settings desk`);
        check(await desk.locator('[data-smv2-page="ex"].is-on').count() === 1, `${tag} 3: Emoji ve Çıkartmalar did not become the selected page`);
        check(await visible(desk.locator('.smv2-pane .sxp-body.is-embedded')), `${tag} 3: emoji pane is not inside Server Settings`);
        check(!(await page.locator('.sxp-dock').count()), `${tag} 3: the side emoji panel opened next to the chat`);
        if (theme === 'dark') await shot(page, `${tag}-settings-emoji`, 'desktop-dark-settings-emoji');
        // Every other page stays inside the desk too: no extra window (owner rule, Dec 2026).
        for (const [id, sel] of [['pub', '.ppd-embedded'], ['tr', '.o3-transfer.is-embedded'], ['del', '[data-testid="smv2-delete-pane"]']]) {
          await desk.locator(`[data-smv2-page="${id}"]`).click();
          await page.waitForTimeout(600);
          check(await visible(desk), `${tag} 3: ${id} closed the settings desk`);
          check(await desk.locator(`[data-smv2-page="${id}"].is-on`).count() === 1, `${tag} 3: ${id} did not become the selected page`);
          check(await visible(desk.locator(`.smv2-pane ${sel}`)), `${tag} 3: ${id} pane is not inside Server Settings`);
          check(!(await page.locator('.ppd-overlay, .o3-scrim, .g-alert-scrim').count()), `${tag} 3: ${id} opened another window`);
          if (theme === 'dark') await shot(page, `${tag}-settings-${id}`, `desktop-dark-settings-${id}`);
        }
        await page.keyboard.press('Escape');
        // The desk fades out (0.2 s exit) and is removed after it; a loaded runner can take
        // longer than one fixed 400 ms wait, so poll until it is gone (3 s at most).
        let deskGone = false;
        for (let i = 0; i < 30 && !deskGone; i += 1) {
          await page.waitForTimeout(100);
          deskGone = !(await desk.isVisible().catch(() => false));
        }
        check(deskGone, `${tag} 3: Esc did not close the settings desk`);

        // 4. right-click the server in the server list: same rows, same order
        if (theme === 'dark') {
          await page.goto(`${baseUrl}/servers`, { waitUntil: 'load' });
          await noSplash(page);
          const row = page.locator('.server-list-item').filter({ hasText: SERVER.name }).first();
          if (await visible(row, 12000)) {
            await row.click({ button: 'right' });
            const ctxm = page.locator('.ctxm.ctxm-server').first();
            check(await visible(ctxm), `${tag} 4: right-click did not open the server menu`);
            const rowIds = await ctxm.locator('[data-ctxm-id]').evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('data-ctxm-id')))]);
            const shared = rowIds.filter((id) => MENU_ORDER.includes(id));
            const want = MENU_ORDER.filter((id) => rowIds.includes(id));
            check(JSON.stringify(shared) === JSON.stringify(want), `${tag} 4: right-click order ${JSON.stringify(rowIds)}`);
            check(MENU_ORDER.every((id) => rowIds.includes(id)), `${tag} 4: right-click misses rows of the header menu (${JSON.stringify(rowIds)})`);
            await page.waitForTimeout(250);
            await shot(page, `${tag}-rightclick`, null);
            await page.keyboard.press('Escape');
          } else {
            fails.push(`${tag} 4: server "${SERVER.name}" not in the server list`);
          }
        }
      }
      await ctx.close();
    }

    // iPhone
    for (const theme of ['dark', 'light']) {
      const tag = `iphone-${theme}`;
      const { ctx, page } = await newCtx({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA }, theme);
      if (await openChannel(page, tag, true)) {
        await setTheme(page, theme);
        await page.locator('[data-testid="smv2-title"]').first().click();
        const sheet = page.locator('[data-testid="smv2-sheet"]');
        check(await visible(sheet), `${tag}: the server name did not open the sheet`);
        check(await visible(page.locator('.smv2-act')), `${tag}: no round actions in the sheet`);
        check(await page.locator('.smv2-root-list').getByText('Sunucuyu sil').count() === 0, `${tag}: the sheet still offers Sunucuyu sil`);
        await page.waitForTimeout(500);
        await shot(page, `${tag}-sheet`, theme === 'dark' ? 'iphone-sheet' : 'iphone-light-sheet');
        await page.locator('[data-testid="smv2-sheet-settings"]').click();
        const list = page.locator('.smv2-sthead');
        check(await visible(list), `${tag}: Ayarlar did not open the grouped settings list`);
        await page.waitForTimeout(500);
        await shot(page, `${tag}-settings`, theme === 'dark' ? 'iphone-settings' : null);
      }
      // Long press on a server in the server list (owner report, Dec 2026: the menu went up
      // under the status bar and over the pressed server). Short window = taller than both gaps.
      if (theme === 'dark') {
        await page.setViewportSize({ width: 390, height: 620 });
        await page.goto(`${baseUrl}/servers`, { waitUntil: 'load' });
        await noSplash(page);
        const row = page.locator('.server-list-item').filter({ hasText: SERVER.name }).first();
        if (await visible(row, 12000)) {
          await row.dispatchEvent('contextmenu');
          const menu = page.locator('.svh-lift ~ div .svh-menu, .svh-lift + div [role="menu"]').first();
          if (await visible(page.locator('.svh-lift'), 4000)) {
            await page.waitForTimeout(500);
            const geo = await page.evaluate(() => {
              const lift = document.querySelector('.svh-lift').getBoundingClientRect();
              const box = document.querySelector('.svh-lift').nextElementSibling.getBoundingClientRect();
              return { lift: { top: lift.top, bottom: lift.bottom }, box: { top: box.top, bottom: box.bottom }, H: innerHeight };
            });
            check(geo.box.top >= 12 && geo.box.bottom <= geo.H - 12 + 0.5, `${tag} long press: menu off screen ${JSON.stringify(geo)}`);
            check(geo.box.bottom <= geo.lift.top + 1 || geo.box.top >= geo.lift.bottom - 1, `${tag} long press: menu covers the pressed server ${JSON.stringify(geo)}`);
            await shot(page, `${tag}-longpress`, null);
          } else {
            fails.push(`${tag} long press: no lifted row / menu`);
          }
          void menu;
        } else {
          fails.push(`${tag} long press: server "${SERVER.name}" not in the server list`);
        }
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
    console.error(`serverMenuV2 e2e: ${fails.length} problem(s)\n - ${fails.join('\n - ')}`);
    process.exit(1);
  }
  console.log('serverMenuV2 e2e ok');
}

main().catch((err) => { console.error(err); process.exit(1); });
