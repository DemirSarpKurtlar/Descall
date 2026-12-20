'use strict';

/**
 * "Sunucun hazır, ekibini getir" (InviteStrip, moment new_server) under the floating chat
 * header (owner report Dec 2026, screenshots: in a narrower desktop window the strip sat UNDER
 * the channel-name pill and the search / members / emoji / pin pills, blurred and cut).
 * Cause: the strip lived inside the scrolling list, the empty channel's start block is
 * min-height 100%, so the list overflowed by the strip's height and opened scrolled to the
 * bottom = the strip scrolled up under the header. Now the strip is a row of the panel.
 *
 * Real built app against the local mock backend (perf/mockBackend.cjs): a server I own with
 * 1 member and an empty text channel. Desktop web (html.glass-desktop, floating header),
 * widths 760 / 900 / 1024 / 1200 / 1400, members panel open and closed, dark and light:
 *   - the strip is visible, inside the main panel and below every header pill (no
 *     getBoundingClientRect overlap), its buttons are on top (elementFromPoint);
 *   - still true after the list is scrolled to the bottom and to the top;
 *   - narrow strips drop the link chip first, every button stays inside the strip.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/inviteStripHeader.e2e.cjs [--dist=dist-e2e] [--out=/tmp/istrip-e2e]
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-istrip-e2e');
const PORT = Number(args.port || 5361);
// 760 on the web is the phone layout (<= 768 px, no floating header); the desktop apps never
// go below 800 CSS px (smoothZoom.js FIT_CSS_WIDTH). Both are checked.
const WIDTHS = [760, 800, 900, 1024, 1200, 1400];

const ME = mock.ME;
const SID = 's-istrip-1';
const CAT = { id: `${SID}-cat`, serverId: SID, name: 'SOHBET', type: 'category', position: 0, parentId: null };
const GENEL = { id: `${SID}-genel`, serverId: SID, name: 'yetkili-sohbet', type: 'text', position: 1, parentId: CAT.id, topic: 'Yetkililer için özel koordinasyon.', slowmodeSeconds: 0, nsfw: false };
const SERVER = {
  id: SID, name: 'Ekip Sunucusu', iconUrl: null, ownerId: ME.id, isOwner: true, memberCount: 1, listPosition: 0, notificationLevel: 'all',
  channels: [CAT, GENEL],
  roles: [{ id: `${SID}-everyone`, name: '@everyone', isEveryone: true, permissions: '0', position: 0 }],
  myPermissions: { bits: '8', isOwner: true, flags: { ADMINISTRATOR: true, VIEW_CHANNEL: true, SEND_MESSAGES: true, MANAGE_CHANNELS: true, CREATE_INSTANT_INVITE: true } },
};
const SERVERS = [SERVER, ...mock.SERVERS.slice(1, 6)];

function extraApi(p) {
  if (/\/api\/servers\/my$/.test(p)) return { servers: SERVERS, ownedCount: 1, maxOwned: 100 };
  if (p === `/api/servers/${SID}`) return { server: SERVER };
  if (p === `/api/servers/${SID}/invites`) return { invites: [] };
  if (new RegExp(`^/api/servers/${SID}/members`).test(p)) return { members: [{ userId: ME.id, user: ME, username: ME.username, displayName: ME.displayName, roles: [] }], total: 1 };
  if (new RegExp(`^/api/servers/${SID}/channels/[^/]+/messages$`).test(p)) return { messages: [], hasMore: false, reactionsIncluded: true };
  return undefined;
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const errors = [];
  const check = (ok, label) => { if (!ok) fails.push(label); };
  const visible = (loc, timeout = 8000) => loc.first().waitFor({ state: 'visible', timeout }).then(() => true, () => false);

  const geometry = (page) => page.evaluate(() => {
    const r = (el) => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, width: b.width, height: b.height }; };
    const strip = document.querySelector('.main-panel .istrip');
    const panel = document.querySelector('.main-panel.is-floating-header') || document.querySelector('.main-panel');
    if (!strip || !panel) return { missing: !strip ? 'strip' : 'main panel' };
    const floating = panel.classList.contains('is-floating-header');
    const pills = Array.from(document.querySelectorAll('.main-panel > .chat-top-chrome .panel-header *, .chat-top-chrome .panel-header *'))
      .filter((el) => {
        const b = el.getBoundingClientRect();
        if (b.width < 2 || b.height < 2) return false;
        const cs = getComputedStyle(el);
        return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
      })
      .map((el) => ({ cls: String(el.className?.baseVal ?? el.className ?? el.tagName).slice(0, 60), ...r(el) }));
    const s = r(strip);
    const overlaps = pills.filter((p) => p.left < s.right - 0.5 && p.right > s.left + 0.5 && p.top < s.bottom - 0.5 && p.bottom > s.top + 0.5);
    const buttons = Array.from(strip.querySelectorAll('button')).filter((b) => b.getClientRects().length);
    const covered = buttons.filter((b) => {
      const bb = b.getBoundingClientRect();
      const hit = document.elementFromPoint(bb.left + bb.width / 2, bb.top + bb.height / 2);
      return !hit || !strip.contains(hit);
    }).map((b) => b.getAttribute('aria-label') || b.textContent.trim());
    const outside = buttons.filter((b) => { const bb = b.getBoundingClientRect(); return bb.left < s.left - 0.5 || bb.right > s.right + 0.5 || bb.bottom > s.bottom + 0.5; })
      .map((b) => b.getAttribute('aria-label') || b.textContent.trim());
    const link = strip.querySelector('.istrip-link');
    const inList = Boolean(strip.closest('.messages-container'));
    const p = r(panel);
    return {
      strip: s, panel: p, overlaps, covered, outside, inList, floating,
      insidePanel: s.left >= p.left - 0.5 && s.right <= p.right + 0.5 && s.top >= p.top - 0.5,
      pillsBottom: Math.max(0, ...pills.map((x) => x.bottom)),
      linkShown: Boolean(link && link.getClientRects().length && getComputedStyle(link).display !== 'none'),
    };
  });

  try {
    for (const theme of ['dark', 'light']) {
      const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme });
      await ctx.route('**/*', (rt) => {
        const url = rt.request().url();
        if (/^(data|blob):/.test(url) || url.startsWith(baseUrl)) return rt.continue();
        return rt.abort();
      });
      await ctx.addInitScript(([api, user, th]) => {
        window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
        localStorage.setItem('descall_language', 'tr');
        localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
        localStorage.setItem('descall_token', 'e2e.fake.token');
        localStorage.setItem('descall_user', JSON.stringify(user));
        localStorage.setItem('descall_theme', th);
      }, [baseUrl, ME, theme]);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(String(e.message || e)));
      await page.goto(`${baseUrl}/servers/${SID}/${GENEL.id}`, { waitUntil: 'load' });
      const ok = await visible(page.locator('.main-panel .istrip'), 25000);
      check(ok, `${theme}: the invite strip did not show`);
      await page.waitForFunction(() => !document.querySelector('#boot-splash, .boot-splash, [data-boot-splash]'), null, { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(900);
      if (!ok) { await page.screenshot({ path: path.join(OUT, `${theme}-fail.png`) }).catch(() => {}); await ctx.close(); continue; }
      await page.evaluate((th) => {
        const r = document.documentElement;
        r.setAttribute('data-theme', th);
        r.classList.toggle('theme-light', th === 'light');
      }, theme);
      check(await page.evaluate(() => document.documentElement.classList.contains('glass-desktop')), `${theme}: no html.glass-desktop`);
      const membersBtn = page.locator('.main-panel .panel-header button[aria-label="Üyeler"]').first();

      for (const members of [false, true]) {
        const pressed = (await membersBtn.getAttribute('aria-pressed').catch(() => null)) === 'true';
        if (pressed !== members) { await membersBtn.click().catch(() => {}); await page.waitForTimeout(450); }
        for (const width of WIDTHS) {
          const tag = `${theme} ${width}px members ${members ? 'open' : 'closed'}`;
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(450);
          for (const scroll of ['open', 'bottom', 'top']) {
            if (scroll !== 'open') {
              await page.evaluate((to) => {
                const list = document.querySelector('.main-panel > .messages-container');
                if (list) list.scrollTop = to === 'bottom' ? list.scrollHeight : 0;
              }, scroll);
              await page.waitForTimeout(150);
            }
            const g = await geometry(page);
            if (g.missing) { check(false, `${tag} (${scroll}): no ${g.missing}`); continue; }
            if (width >= 800) check(g.floating, `${tag}: no floating header at ${width}px`);
            if (g.floating) check(!g.inList, `${tag} (${scroll}): the strip is inside the scrolling list`);
            check(g.overlaps.length === 0, `${tag} (${scroll}): strip ${JSON.stringify(g.strip)} overlaps header pills ${g.overlaps.map((o) => `${o.cls}@${Math.round(o.top)}-${Math.round(o.bottom)}`).join(', ')}`);
            if (g.floating || scroll === 'open') check(g.strip.top >= g.pillsBottom - 0.5, `${tag} (${scroll}): strip top ${Math.round(g.strip.top)} above the header bottom ${Math.round(g.pillsBottom)}`);
            check(g.covered.length === 0, `${tag} (${scroll}): strip buttons covered: ${g.covered.join(', ')}`);
            check(g.outside.length === 0, `${tag} (${scroll}): buttons outside the strip: ${g.outside.join(', ')}`);
            check(g.insidePanel, `${tag} (${scroll}): the strip leaves the main panel`);
            if (g.strip.width < 700) check(!g.linkShown, `${tag}: the link chip still shows in a ${Math.round(g.strip.width)}px strip`);
          }
          await page.screenshot({ path: path.join(OUT, `${theme}-${width}-${members ? 'members' : 'nomembers'}.png`) }).catch(() => {});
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
  if (fails.length) {
    console.error(`inviteStripHeader e2e: ${fails.length} problem(s)\n - ${fails.slice(0, 40).join('\n - ')}`);
    process.exit(1);
  }
  console.log(`inviteStripHeader e2e ok (shots in ${OUT})`);
}

main().catch((err) => { console.error(err); process.exit(1); });
