'use strict';

/**
 * Settings v4 "Profil" (owner pick draft A). Real built app against the local mock backend
 * (perf/mockBackend.cjs); the profile endpoints are answered here with state, every non-local
 * URL is aborted. Synthetic data only.
 *
 * Desktop 1280x820 and 900x700, iPhone 390x844; dark and light:
 *   - the profile card shows the user's banner, avatar, name, @handle + Kilitli, badges, about + status
 *   - four tiles (completion, weekly views with 7 bars, status duration, visibility)
 *   - Kimlik fields, Bağlantılar (3 links, one verified), Kimler ne görür (5 selects + switch)
 *   - switches sit on the right of their row, vertically centred; no horizontal overflow
 *   - desktop dark: edit → save bar → Kaydet sends PUT /api/user/profile + PUT /api/me/profile,
 *     add a link through the dialog, Profili önizle opens the public preview, copy link
 *   - iPhone: the nav bar carries "Önizle"
 *   - no page errors
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/settingsV4Profile.e2e.cjs [--dist=dist-e2e] [--out=DIR]
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-settings-v4-profile');
const PORT = Number(args.port || 5361);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const AVATAR_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><defs><radialGradient id="a" cx=".32" cy=".28"><stop offset="0" stop-color="#9fb4ff"/><stop offset=".45" stop-color="#5b7cf6"/><stop offset="1" stop-color="#2a2470"/></radialGradient></defs><rect width="256" height="256" fill="url(#a)"/><circle cx="128" cy="104" r="44" fill="#fff" opacity=".9"/><rect x="60" y="164" width="136" height="70" rx="35" fill="#fff" opacity=".9"/></svg>';
const BANNER_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="320"><defs><linearGradient id="g" x2="1" y2=".4"><stop offset="0" stop-color="#22328f"/><stop offset=".34" stop-color="#4a68ea"/><stop offset=".62" stop-color="#7a6cf0"/><stop offset=".86" stop-color="#b46ad8"/><stop offset="1" stop-color="#e27fb9"/></linearGradient></defs><rect width="960" height="320" fill="url(#g)"/></svg>';

const FUTURE = () => new Date(Date.now() + (3 * 60 + 40) * 60 * 1000).toISOString();
const DAYS = () => Array.from({ length: 7 }, (_, i) => ({ day: new Date(Date.now() - (6 - i) * 864e5).toISOString().slice(0, 10), count: [3, 5, 4, 7, 6, 9, 14][i] }));

function freshExtras() {
  return {
    ready: true,
    visibility: { bio: 'everyone', status: 'everyone', links: 'friends', country: 'everyone', joined: 'friends', sharedServers: true },
    links: [
      { url: 'https://descall.com/', kind: 'website', label: 'descall.com', verified: true },
      { url: 'https://github.com/descall', kind: 'github', label: 'github.com/descall', verified: false },
      { url: 'https://youtube.com/@descall', kind: 'youtube', label: 'youtube.com/@descall', verified: false },
    ],
    customStatusExpiresAt: FUTURE(),
    profileUrl: 'https://descall.com/r/admin',
  };
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  Object.assign(mock.ME, {
    username: 'admin', displayName: 'Admin', display_name: 'Admin', isAdmin: true, is_admin: true,
    avatarUrl: `${base}/e2e-assets/avatar`, bannerUrl: `${base}/e2e-assets/banner`,
    bio: "Descall'ı geliştiren ekipteyim. Geri bildirimlerini her zaman okurum, istediğin zaman yazabilirsin.",
    customStatus: 'Yeni sürüm üzerinde çalışıyorum', custom_status: 'Yeni sürüm üzerinde çalışıyorum',
    equippedAvatarEffect: { effect_key: 'holoring' }, equippedCountry: 'TR', premium_plan: 'plus', status: 'online', email: 'admin@example.com',
  });
  const ME0 = { ...mock.ME };
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const viewports = [
    { name: 'desktop', opts: { viewport: { width: 1280, height: 820 }, deviceScaleFactor: 1 } },
    { name: 'narrow', opts: { viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 } },
    { name: 'iphone', opts: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA } },
  ];
  try {
    for (const vp of viewports) {
      for (const theme of ['dark', 'light']) {
        const tag = `${vp.name}-${theme}`;
        Object.assign(mock.ME, ME0);
        let extras = freshExtras();
        const puts = { profile: [], extras: [] };
        const ctx = await browser.newContext({ ...vp.opts, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme });
        await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base }).catch(() => {});
        await ctx.route('**/*', async (r) => {
          const req = r.request();
          const url = req.url();
          if (/^(data|blob):/.test(url)) return r.continue();
          if (!url.startsWith(base)) return r.abort();
          const u = new URL(url);
          const p = u.pathname;
          const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
          if (p.startsWith('/e2e-assets/')) return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: p.endsWith('avatar') ? AVATAR_SVG : BANNER_SVG });
          if (p === '/api/me/profile' && req.method() === 'GET') return json(extras);
          if (p === '/api/me/profile' && req.method() === 'PUT') {
            const body = JSON.parse(req.postData() || '{}');
            puts.extras.push(body);
            if (body.visibility) extras.visibility = { ...extras.visibility, ...body.visibility };
            if (body.links) extras.links = body.links.map((link) => {
              const prev = extras.links.find((l) => l.url === link);
              const host = new URL(link).hostname.replace(/^www\./, '');
              return prev || { url: link, kind: host === 'twitch.tv' ? 'twitch' : 'website', label: `${host}${new URL(link).pathname.replace(/\/$/, '')}`, verified: false };
            });
            if ('customStatusExpiresAt' in body) extras.customStatusExpiresAt = body.customStatusExpiresAt;
            return json(extras);
          }
          if (p === '/api/me/profile/views') return json({ ready: true, days: DAYS(), total: 48, fromFriends: 31, previous: 41, change: 17 });
          if (p === '/api/user/profile' && req.method() === 'PUT') {
            const body = JSON.parse(req.postData() || '{}');
            puts.profile.push(body);
            Object.assign(mock.ME, { displayName: body.displayName, display_name: body.displayName, bio: body.bio, customStatus: body.customStatus, custom_status: body.customStatus });
            return json({ success: true, user: { ...mock.ME } });
          }
          if (p === `/auth/users/${mock.ME.id}`) {
            const pub = u.searchParams.get('as') === 'public';
            return json({ user: { ...mock.ME, bio: pub && extras.visibility.bio === 'friends' ? null : mock.ME.bio, createdAt: pub ? null : '2025-01-01T00:00:00Z', profileLinks: pub ? [] : extras.links, profileHidden: pub ? ['links', 'joined'] : [], profilePreview: pub || undefined } });
          }
          return r.continue();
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
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e.message || e)));
        page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|WebSocket|socket\.io/i.test(m.text())) errors.push(`console: ${m.text().slice(0, 200)}`); });
        await page.goto(`${base}/settings/profile`, { waitUntil: 'load' });
        await page.waitForFunction(() => !document.querySelector('#boot-splash'), null, { timeout: 15000 }).catch(() => {});
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await page.addStyleTag({ content: '.app-notif-banner{display:none!important} *{animation-play-state:paused!important; caret-color: transparent !important}' }).catch(() => {});
        const root = page.locator('[data-testid="s4p-root"]');
        if (!(await root.waitFor({ timeout: 15000 }).then(() => true).catch(() => false))) {
          if (vp.name === 'iphone') {
            const row = page.locator('[data-nav="profile"]').first();
            if (await row.isVisible().catch(() => false)) await row.click();
          }
        }
        if (!(await root.waitFor({ timeout: 10000 }).then(() => true).catch(() => false))) {
          fails.push(`${tag}: profile tab did not open`);
          await page.screenshot({ path: path.join(OUT, `${tag}-missing.png`) });
          await ctx.close();
          continue;
        }
        await page.waitForSelector('[data-testid="s4p-tile-views"] .s4p-spark i', { timeout: 8000 }).catch(() => fails.push(`${tag}: views tile not rendered`));
        await page.waitForTimeout(900);
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await page.waitForTimeout(200);

        const info = await page.evaluate(() => {
          const q = (s) => document.querySelector(s);
          const all = (s) => [...document.querySelectorAll(s)];
          const rootEl = q('[data-testid="s4p-root"]');
          const scroller = rootEl.closest('.us-main-scroll') || rootEl.parentElement;
          const overflowEls = all('[data-testid="s4p-root"] *').filter((el) => {
            const r = el.getBoundingClientRect();
            const rr = rootEl.getBoundingClientRect();
            return r.width > 0 && (r.right > rr.right + 1.5 || r.left < rr.left - 1.5) && !el.closest('.s4p-ban, .cosmetic-avatar-effect, .s4p-avw, .bp-tip');
          }).slice(0, 3).map((el) => `${el.tagName}.${String(el.className).slice(0, 40)}`);
          const sw = all('.s4p-row .s4p-tg').map((tg) => {
            const row = tg.closest('.s4p-row');
            const lab = row.querySelector('.s4p-rl');
            const a = tg.getBoundingClientRect();
            const b = row.getBoundingClientRect();
            const l = lab.getBoundingClientRect();
            return { centred: Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) < 2, right: a.left >= l.right - 0.5 && b.right - a.right < 24 };
          });
          const selects = all('.s4p-vis .s4p-row .s4p-sel').map((s) => {
            const row = s.closest('.s4p-row');
            const a = s.getBoundingClientRect();
            const b = row.getBoundingClientRect();
            return Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) < 2;
          });
          return {
            docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            scrollerOverflow: scroller ? scroller.scrollWidth > scroller.clientWidth + 1 : false,
            overflowEls,
            sw,
            selects,
            banner: getComputedStyle(q('[data-testid="s4p-banner"]')).backgroundImage,
            name: q('[data-testid="s4p-name"]')?.innerText || '',
            heroText: q('[data-testid="s4p-hero"]')?.innerText || '',
            tiles: all('[data-testid^="s4p-tile-"]').length,
            bars: all('[data-testid="s4p-tile-views"] .s4p-spark i').length,
            links: all('[data-testid="s4p-link-row"]').length,
            verified: all('[data-testid="s4p-link-verified"]').length,
            visSelects: all('.s4p-vis select').length,
            timerLeft: q('[data-testid="s4p-timer-left"]')?.innerText || '',
            fields: ['s4p-display-name', 's4p-bio', 's4p-status', 's4p-clear'].filter((id) => !q(`[data-testid="${id}"]`)),
            avatarEffect: Boolean(q('[data-testid="s4p-hero"] .cosmetic-avatar-effect')),
            pageTitleHidden: !all('.us-page-title').some((h) => h.offsetParent),
            navPreview: Boolean(q('[data-testid="s4p-nav-preview"]')),
            h1: Boolean(q('.s4p-h1')?.offsetParent),
          };
        });
        if (info.docOverflow || info.scrollerOverflow) fails.push(`${tag}: horizontal overflow`);
        if (info.overflowEls.length) fails.push(`${tag}: elements outside the pane: ${info.overflowEls.join(', ')}`);
        if (!info.sw.length || info.sw.some((s) => !s.centred || !s.right)) fails.push(`${tag}: switch not centred on the right of its row ${JSON.stringify(info.sw)}`);
        if (info.selects.length !== 5 || info.selects.some((x) => !x)) fails.push(`${tag}: visibility selects not centred on their rows ${JSON.stringify(info.selects)}`);
        if (!info.banner.includes('e2e-assets/banner')) fails.push(`${tag}: banner is not the user's banner`);
        if (!info.name.includes('Admin')) fails.push(`${tag}: name missing`);
        for (const want of ['@admin', 'Kilitli', 'Hakkında', 'Yeni sürüm üzerinde çalışıyorum']) if (!info.heroText.toLocaleLowerCase('tr').includes(want.toLocaleLowerCase('tr'))) fails.push(`${tag}: hero misses "${want}"`);
        if (info.tiles !== 4) fails.push(`${tag}: ${info.tiles} tiles, want 4`);
        if (info.bars !== 7) fails.push(`${tag}: ${info.bars} chart bars, want 7`);
        if (info.links !== 3 || info.verified !== 1) fails.push(`${tag}: links ${info.links} / verified ${info.verified}`);
        if (info.visSelects !== 5) fails.push(`${tag}: ${info.visSelects} visibility selects`);
        if (!/sa\s*\d+\s*dk|dk/.test(info.timerLeft)) fails.push(`${tag}: timer tile "${info.timerLeft}"`);
        if (info.fields.length) fails.push(`${tag}: missing fields ${info.fields.join(', ')}`);
        if (!info.avatarEffect) fails.push(`${tag}: avatar effect missing`);
        if (vp.name !== 'iphone' && !info.h1) fails.push(`${tag}: no "Profil" title`);
        if (vp.name !== 'iphone' && !info.pageTitleHidden) fails.push(`${tag}: old page title still shows above the tab header`);

        await page.screenshot({ path: path.join(OUT, `${tag}.png`), fullPage: false });
        // The rest of the pane, one viewport at a time.
        for (const [i, sel] of [['2', '[data-testid="s4p-tiles"]'], ['3', '.s4p-grid2'], ['4', '[data-testid="s4p-visibility"]']]) {
          await page.evaluate((q) => document.querySelector(q)?.scrollIntoView({ block: 'start' }), sel);
          await page.waitForTimeout(250);
          await page.screenshot({ path: path.join(OUT, `${tag}-p${i}.png`) });
        }
        await page.evaluate(() => document.querySelector('[data-testid="s4p-hero"]')?.scrollIntoView({ block: 'start' }));

        if (vp.name === 'iphone' && !info.navPreview && (await page.evaluate(() => document.documentElement.classList.contains('glass-ui')))) fails.push(`${tag}: glass nav bar has no Önizle`);

        if (theme === 'dark' && vp.name !== 'narrow') {
          // Edit → save bar → save.
          await page.fill('[data-testid="s4p-bio"]', 'Yeni biyografi');
          await page.selectOption('[data-testid="s4p-vis-bio"]', 'friends');
          const bar = page.locator('[data-testid="s4p-savebar"]');
          if (!(await bar.isVisible().catch(() => false))) fails.push(`${tag}: save bar not shown after an edit`);
          else if (!(await bar.innerText()).match(/Kaydedilme/)) fails.push(`${tag}: save bar text "${await bar.innerText()}"`);
          await page.screenshot({ path: path.join(OUT, `${tag}-dirty.png`) });
          await page.click('[data-testid="s4p-save"]');
          await page.waitForTimeout(900);
          if (!puts.profile.some((b) => b.bio === 'Yeni biyografi')) fails.push(`${tag}: PUT /api/user/profile did not carry the bio`);
          if (!puts.extras.some((b) => b.visibility && b.visibility.bio === 'friends')) fails.push(`${tag}: PUT /api/me/profile did not carry the visibility`);

          // Add a link through the dialog.
          await page.click('[data-testid="s4p-link-add"]');
          const input = page.locator('#g-alert-input');
          if (!(await input.waitFor({ timeout: 4000 }).then(() => true).catch(() => false))) fails.push(`${tag}: link dialog did not open`);
          else {
            await input.fill('http://twitch.tv/descall');
            await page.click('.g-alert-btn.is-action');
            // The refused dialog fades out while a new one opens with the reason. On a slow runner
            // both are still there after a fixed wait, so wait until only the new one is left.
            const refused = await page.waitForFunction(() => {
              const open = document.querySelectorAll('.g-alert');
              return open.length === 1 && /https:\/\//.test(open[0].innerText);
            }, null, { timeout: 6000 }).then(() => true).catch(() => false);
            if (!refused) fails.push(`${tag}: http link not refused in the dialog`);
            await page.fill('#g-alert-input', 'twitch.tv/descall');
            await page.click('.g-alert-btn.is-action');
            await page.waitForTimeout(500);
            if ((await page.locator('[data-testid="s4p-link-row"]').count()) !== 4) fails.push(`${tag}: link not added`);
            await page.click('[data-testid="s4p-save"]');
            await page.waitForTimeout(800);
            if (!puts.extras.some((b) => Array.isArray(b.links) && b.links.includes('https://twitch.tv/descall'))) fails.push(`${tag}: new link not saved`);
          }

          // Copy link.
          if (vp.name === 'desktop') {
            await page.click('[data-testid="s4p-copy-link"]');
            await page.waitForTimeout(300);
            const label = await page.locator('[data-testid="s4p-copy-link"]').innerText();
            if (!/kopyalandı/i.test(label)) fails.push(`${tag}: copy link label "${label}"`);
            const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => '')).catch(() => '');
            if (clip && clip !== 'https://descall.com/r/admin') fails.push(`${tag}: copied "${clip}"`);
          }

          // Public preview.
          const opener = vp.name === 'iphone' && info.navPreview ? '[data-testid="s4p-nav-preview"]' : '[data-testid="s4p-preview"]';
          if (await page.locator(opener).isVisible().catch(() => false)) {
            await page.click(opener);
            const note = page.locator('[data-testid="profile-preview-note"]');
            if (!(await note.waitFor({ timeout: 6000 }).then(() => true).catch(() => false))) fails.push(`${tag}: preview did not open`);
            else {
              await page.waitForTimeout(600);
              await page.screenshot({ path: path.join(OUT, `${tag}-preview.png`) });
              await page.keyboard.press('Escape');
            }
          } else fails.push(`${tag}: no preview button`);
        }
        if (errors.length) fails.push(`${tag} page errors: ${errors.join(' | ')}`);
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    await srv.close?.();
  }
  if (fails.length) { console.error('FAIL\n' + fails.map((f) => ' - ' + f).join('\n')); process.exit(1); }
  console.log(`settings v4 profile e2e ok (shots in ${OUT})`);
}

main().catch((e) => { console.error(e); process.exit(1); });
