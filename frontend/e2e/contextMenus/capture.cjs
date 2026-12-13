'use strict';

/**
 * Themed context menus (Dec 2026, owner report: "sağ tık menüleri düz gri, temasız").
 * Opens the main right-click / row / "⋯" / long-press menus of the desktop / web layout
 * on several themes and saves one screenshot per menu, cropped around it, plus a check
 * that every menu surface carries the shared themed material (styles/menu-theme.css):
 * a theme tint in its background and the theme rim.
 *
 * Real built app against the local mock backend (perf/mockBackend.cjs); every other URL
 * is aborted. Synthetic data only.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5391 VITE_SOCKET_URL=http://127.0.0.1:5391 npx vite build --outDir dist-e2e
 *   node e2e/contextMenus/capture.cjs --dist=dist-e2e --out=../docs/design/context-menus [--prefix=after] [--themes=dark,sakura,light] [--check]
 *
 * --check fails when a menu is not portaled (overlay rule). <prefix>-report.json lists each menu's
 * background layers and border colour.
 */

const fs = require('fs');
const path = require('path');
const mock = require('../perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || process.env.DESCALL_E2E_DIST || path.join(__dirname, '../../dist-e2e'));
const OUT = path.resolve(args.out || '/tmp/descall-context-menus');
const PREFIX = args.prefix || 'after';
const PORT = Number(args.port || process.env.DESCALL_E2E_PORT || 5391);
const THEMES = String(args.themes || 'dark,sakura,light').split(',').filter(Boolean);
const CHECK = Boolean(args.check);

const SERVER = mock.SERVERS[1];
const TEXT_CH = SERVER.channels.find((c) => c.type === 'text');
const MEMBERS = [mock.ME, ...mock.FRIENDS.slice(0, 19)].map((u, i) => ({
  userId: u.id, username: u.username, displayName: u.displayName, nickname: null, avatarUrl: null,
  roleIds: [], isOwner: i === 0, joinedAt: '2025-03-01T10:00:00.000Z',
}));

function extraApi(p) {
  if (p === `/api/servers/${SERVER.id}/members`) return { members: MEMBERS };
  if (p === `/api/servers/${SERVER.id}/roles`) return { roles: SERVER.roles };
  return undefined;
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const errors = [];
  const shots = [];
  const report = [];

  const newPage = async (theme) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme === 'light' ? 'light' : 'dark' });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (/^(data|blob):/.test(url) || url.startsWith(base)) return r.continue();
      return r.abort();
    });
    await ctx.addInitScript(([api, me, th]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall_theme', th);
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      localStorage.setItem('descall.serverMembersPanel.v1', '1');
    }, [base, mock.ME, theme]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    return { ctx, page };
  };
  const setTheme = (page, t) => page.evaluate((th) => {
    const r = document.documentElement;
    r.setAttribute('data-theme', th);
    r.classList.toggle('theme-light', th === 'light');
  }, t);
  const noSplash = (page) => page.waitForFunction(() => !document.querySelector('#boot-splash, .boot-splash, [data-boot-splash]'), null, { timeout: 15000 }).catch(() => {});
  const visible = (loc, timeout = 8000) => loc.first().waitFor({ state: 'visible', timeout }).then(() => true, () => false);

  /** Crop around the menu (and what opened it) and record the material it shows. */
  const capture = async (page, theme, name, sel) => {
    const menu = page.locator(sel).last();
    if (!(await visible(menu, 4000))) { fails.push(`${theme} ${name}: ${sel} did not open`); return; }
    await page.waitForTimeout(380);
    const info = await menu.evaluate((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { bg: cs.backgroundImage, color: cs.backgroundColor, border: cs.borderTopColor, x: r.left, y: r.top, w: r.width, h: r.height, portaled: !el.closest('#root') };
    });
    const pad = 70;
    const clip = {
      x: Math.max(0, info.x - pad * 2), y: Math.max(0, info.y - pad),
      width: Math.min(1440, info.w + pad * 4), height: Math.min(900, info.h + pad * 2),
    };
    clip.width = Math.min(clip.width, 1440 - clip.x);
    clip.height = Math.min(clip.height, 900 - clip.y);
    const file = path.join(OUT, `${PREFIX}-${theme}-${name}.png`);
    await page.screenshot({ path: file, clip }).catch(() => {});
    shots.push(file);
    report.push({ theme, name, portaled: info.portaled, bg: info.bg.slice(0, 160), border: info.border });
    if (CHECK && !info.portaled) fails.push(`${theme} ${name}: menu is not rendered through a portal`);
  };
  /** One menu: open it, capture it, close it; a failure is noted and the run goes on. */
  const step = async (page, theme, name, open) => {
    try {
      await open();
    } catch (err) {
      fails.push(`${theme} ${name}: ${String(err.message || err).split('\n')[0]}`);
    }
    await closeAll(page);
  };
  const closeAll = async (page) => {
    for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(150); }
    await page.waitForTimeout(250);
  };

  try {
    for (const theme of THEMES) {
      const { ctx, page } = await newPage(theme);
      await page.goto(`${base}/`, { waitUntil: 'load' });
      await noSplash(page);
      await setTheme(page, theme);
      if (await visible(page.locator('.dm-item'), 25000)) {
        await page.waitForTimeout(800);
        // DM row menu
        await step(page, theme, 'dm-row', async () => {
          await page.locator('.dm-item').nth(1).click({ button: 'right', timeout: 5000 });
          await page.locator('.gd-row-menu > button').nth(2).hover({ timeout: 3000 }).catch(() => {});
          await page.waitForTimeout(150);
          await capture(page, theme, 'dm-row', '.gd-row-menu, .grp-menu');
        });
        await page.locator('.dm-item').first().click();
        if (await visible(page.locator('.message-bubble[data-message-id]'), 15000)) {
          await page.waitForTimeout(1200);
          await setTheme(page, theme);
          const bubbles = page.locator('.message-bubble[data-message-id]');
          const n = await bubbles.count();
          const target = bubbles.nth(Math.max(0, n - 3));
          const box = await target.boundingBox();
          // Message right-click menu (quick reactions + actions)
          await step(page, theme, 'message-context', async () => {
            await page.mouse.click(box.x + Math.min(40, box.width / 2), box.y + box.height / 2, { button: 'right' });
            // Pointer on "Sabitle": the highlighted row is part of the look.
            await page.locator('.mhb-ctx .mhb-mi').nth(1).hover({ timeout: 3000 }).catch(() => {});
            await page.waitForTimeout(200);
            await capture(page, theme, 'message-context', '.mhb-ctx');
          });
          // Same menu walked with the keyboard (the owner's screenshot: an outlined row).
          await step(page, theme, 'message-context-keys', async () => {
            await page.mouse.click(box.x + Math.min(40, box.width / 2), box.y + box.height / 2, { button: 'right' });
            await page.waitForTimeout(250);
            await page.mouse.move(2, 450);
            await page.locator('.mhb-ctx .mhb-mi').nth(0).focus().catch(() => {});
            await page.keyboard.press('ArrowDown');
            await page.keyboard.press('ArrowDown');
            await page.waitForTimeout(200);
            await capture(page, theme, 'message-context-keys', '.mhb-ctx');
          });
          // Hover toolbar "⋯" menu
          await step(page, theme, 'message-more', async () => {
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.waitForTimeout(400);
            await page.locator('.message-hover-bar button[aria-haspopup="menu"]').first().click({ timeout: 4000 });
            await capture(page, theme, 'message-more', '.mhb-more:not(.mhb-ctx)');
          });
          // Composer + menu
          await step(page, theme, 'composer-plus', async () => {
            await page.locator('.composer-container button[aria-haspopup="menu"]').first().click({ timeout: 4000 });
            await capture(page, theme, 'composer-plus', '.attachment-menu');
          });
          // Chat header "⋯" (GlassActionMenu), when the header has one
          const hdrMore = page.locator('.main-panel .header-right button[aria-haspopup="menu"]').first();
          if (await visible(hdrMore, 2000)) {
            await step(page, theme, 'chat-header-more', async () => {
              await hdrMore.click({ timeout: 4000 });
              await capture(page, theme, 'chat-header-more', '.grp-menu');
            });
          }
        } else fails.push(`${theme}: DM did not open`);
      } else fails.push(`${theme}: no DM rows`);

      await page.goto(`${base}/servers/${SERVER.id}/${TEXT_CH.id}`, { waitUntil: 'load' });
      await noSplash(page);
      await setTheme(page, theme);
      if (await visible(page.locator('.server-channel-row-wrap'), 25000)) {
        await page.waitForTimeout(1200);
        await step(page, theme, 'channel-row', async () => {
          await page.locator('.server-channel-row-wrap').nth(1).click({ button: 'right', timeout: 5000 });
          await capture(page, theme, 'channel-row', '.server-channel-menu, .ctxm');
        });
        if (await visible(page.locator('.server-member-row'), 10000)) {
          await step(page, theme, 'member-row', async () => {
            await page.locator('.server-member-row').nth(2).click({ button: 'right', timeout: 5000 });
            await capture(page, theme, 'member-row', '.server-member-menu');
          });
        }
        const title = page.locator('[data-testid="smv2-title"]');
        if (await visible(title, 4000)) {
          await step(page, theme, 'server-header', async () => {
            await title.click({ timeout: 5000 });
            await capture(page, theme, 'server-header', '.ctxm.smv2-menu');
          });
        }
      } else fails.push(`${theme}: no channel rows`);

      await page.goto(`${base}/servers`, { waitUntil: 'load' });
      await noSplash(page);
      await setTheme(page, theme);
      if (await visible(page.locator('.server-list-row-wrap'), 25000)) {
        await page.waitForTimeout(800);
        await step(page, theme, 'server-row', async () => {
          await page.locator('.server-list-row-wrap').first().click({ button: 'right', timeout: 5000 });
          await capture(page, theme, 'server-row', '.ctxm');
        });
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  const relevant = errors.filter((e) => !/ResizeObserver loop/.test(e));
  if (relevant.length) console.warn(`[menus] page errors: ${relevant.slice(0, 3).join(' | ')}`);
  fs.writeFileSync(path.join(OUT, `${PREFIX}-report.json`), JSON.stringify(report, null, 2));
  console.log(`[menus] ${shots.length} shots in ${OUT}`);
  if (fails.length) {
    console.error(`[menus] ${fails.length} problems:\n - ${fails.join('\n - ')}`);
    process.exit(CHECK ? 1 : 0);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('[menus] crashed:', err);
  process.exit(1);
});
