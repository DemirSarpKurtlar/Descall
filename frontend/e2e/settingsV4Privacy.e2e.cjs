'use strict';

/**
 * Ayarlar › Gizlilik (Settings v4, owner pick draft B). Real built app against the local mock
 * backend (perf/mockBackend.cjs); every non-local URL is aborted. Synthetic data only.
 *
 * Desktop app window 1280x820 and a narrow 900x700 window (desktop bridge stub, so the game /
 * app / browser switches and the "never share" list show) and iPhone 390x844 (mobile web),
 * dark and light. Checks:
 *   - every control of the draft is there; no horizontal overflow; every switch sits on its
 *     row, vertically centred on the right, never under its label
 *   - "Başkaları ne görüyor" follows the switches and the viewer (friend / server member /
 *     others) the way backend/lib/privacyRules.mjs says
 *   - saves: audience, typing indicator (PUT /api/privacy), never-share list (picker sheet),
 *     data export (password re-check), Engellenen kullanıcılar opens Güvenlik
 *   - no page errors
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/settingsV4Privacy.e2e.cjs [--dist=dist-e2e] [--out=DIR] [--shots-only]
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-settings-v4-privacy-e2e');
const SHOTS_ONLY = Boolean(args['shots-only']);
const PORT = Number(args.port || process.env.DESCALL_E2E_PORT || 5361);
const PROD = /^https:\/\/(des-call\.onrender\.com|api\.descall\.com|descall\.com)(\/.*)?$/;
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/** window.electronAPI stand-in (Windows desktop app): the process scan sees three apps. */
function installBridge() {
  const base = {
    isElectron: true,
    platform: 'win32',
    zoom: { get: () => 1, set() {} },
    getPrefersReducedTransparency: () => false,
    scanProcesses: () => Promise.resolve(['code.exe', 'figma.exe', 'notion.exe']),
    secureToken: { get: () => 'e2e.fake.token', set: () => true, clear() {} },
  };
  window.electronAPI = new Proxy(base, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k !== 'string') return undefined;
      if (/^on[A-Z]/.test(k)) return () => () => {};
      return () => Promise.resolve(null);
    },
  });
}

/** Today (UTC, the browser runs in UTC) at h:m. */
function dayAt(h, m = 0) {
  const d = new Date();
  d.setUTCHours(h, m, 0, 0);
  return d.toISOString();
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  Object.assign(mock.ME, { username: 'admin', displayName: 'Admin', display_name: 'Admin', isAdmin: true, is_admin: true, status: 'online', email: 'admin@example.com' });
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const viewports = [
    { name: 'desktop', bridge: true, opts: { viewport: { width: 1280, height: 820 }, deviceScaleFactor: 1 } },
    { name: 'narrow', bridge: true, opts: { viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 } },
    { name: 'iphone', bridge: false, opts: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA } },
  ];
  try {
    for (const vp of viewports) {
      for (const theme of ['dark', 'light']) {
        const tag = `${vp.name}-${theme}`;
        const st = {
          settings: { privacy: 'friends', show_game_activity: true, show_app_activity: true, show_browser: false, show_descall_time: true, hidden_apps: ['Figma', 'Notion', 'Microsoft Excel'] },
          prefs: { typingIndicator: true, errorReports: true, ready: true },
          receipts: true,
          events: [],
        };
        const history = [
          { id: 'h1', app_name: 'Descall', app_type: 'app', display_name: 'Using Descall', started_at: dayAt(0, 0), ended_at: dayAt(1, 0), duration_sec: 3600, is_manual: false },
          { id: 'h2', app_name: 'Descall', app_type: 'app', display_name: 'Using Descall', started_at: dayAt(2, 0), ended_at: dayAt(3, 14), duration_sec: 4440, is_manual: false },
          { id: 'h3', app_name: 'Spotify', app_type: 'music', display_name: 'Listening to Spotify', started_at: dayAt(0, 10), ended_at: dayAt(0, 40), duration_sec: 1800, is_manual: false },
        ];
        const blocked = [
          { id: mock.FRIENDS[5].id, username: 'burak', displayName: 'Burak', avatarUrl: null },
          { id: mock.FRIENDS[6].id, username: 'kerem', displayName: 'Kerem', avatarUrl: null },
          { id: mock.FRIENDS[7].id, username: 'tolga', displayName: 'Tolga', avatarUrl: null },
        ];
        const ctx = await browser.newContext({ ...vp.opts, locale: 'tr-TR', timezoneId: 'UTC', colorScheme: theme, acceptDownloads: true });
        const json = (r, body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
        await ctx.route('**/*', async (r) => {
          const req = r.request();
          const url = req.url();
          if (/^(data|blob):/.test(url)) return r.continue();
          // The desktop app talks to the production API (src/config/api.js): answer it here.
          const prod = PROD.exec(url);
          if (!prod && !url.startsWith(base)) return r.abort();
          const p = new URL(url).pathname;
          const method = req.method();
          if (method === 'OPTIONS') {
            if (!prod) return r.continue();
            return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' } });
          }
          const body = (() => { try { return JSON.parse(req.postData() || '{}'); } catch { return {}; } })();
          if (p === '/api/activity/settings') {
            if (method === 'POST') { Object.assign(st.settings, body); st.events.push({ kind: 'activity', ...body }); return json(r, { success: true }); }
            return json(r, { settings: st.settings, ready: { hiddenApps: true, audienceServers: true } });
          }
          if (p === '/api/activity/history') return json(r, { history });
          if (p === '/api/privacy') {
            if (method === 'PUT') { Object.assign(st.prefs, body); st.events.push({ kind: 'privacy', ...body }); return json(r, { ok: true, typingIndicator: st.prefs.typingIndicator, errorReports: st.prefs.errorReports }); }
            return json(r, st.prefs);
          }
          if (p === '/api/read-receipts') {
            if (method === 'PUT') { st.receipts = body.enabled; st.events.push({ kind: 'receipts', ...body }); return json(r, { ok: true, enabled: body.enabled }); }
            return json(r, { enabled: st.receipts });
          }
          if (p === '/api/friends/blocked') return json(r, { blocked });
          if (p === '/api/auth/2fa/status') return json(r, { hasPassword: true, totpEnabled: false, emailAvailable: true, enabled: false });
          if (p === '/api/me/data-export') {
            st.events.push({ kind: 'export', ...body });
            if (body.password !== 'dogru-sifre') return json(r, { error: 'Wrong password.', code: 'bad_password' }, 403);
            return json(r, { format: 'descall-data-export', version: 1, account: { username: 'admin' } });
          }
          if (prod) {
            try {
              const res = await r.fetch({ url: base + (prod[2] || '/') });
              return r.fulfill({ response: res, headers: { ...res.headers(), 'access-control-allow-origin': '*' } });
            } catch {
              return r.abort();
            }
          }
          return r.continue();
        });
        if (vp.bridge) await ctx.addInitScript(installBridge);
        await ctx.addInitScript(([api, me]) => {
          window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
          localStorage.setItem('descall_language', 'tr');
          localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
          localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'accepted', at: new Date().toISOString() }));
          localStorage.setItem('descall_token', 'e2e.fake.token');
          localStorage.setItem('descall_user', JSON.stringify(me));
        }, [base, mock.ME]);
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e.message || e)));
        await page.goto(`${base}/settings/privacy`, { waitUntil: 'load' });
        await page.waitForFunction(() => !document.querySelector('#boot-splash, .boot-splash, [data-boot-splash]'), null, { timeout: 15000 }).catch(() => {});
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await page.addStyleTag({ content: '.app-notif-banner{display:none!important}' }).catch(() => {});
        if (!(await page.waitForSelector('[data-testid="s4g-privacy"]', { timeout: 15000 }).then(() => true).catch(() => false))) {
          // Phone menu first: open the Gizlilik row.
          await page.evaluate(() => document.querySelector('[data-nav="privacy"]')?.click());
          await page.waitForSelector('[data-testid="s4g-privacy"]', { timeout: 10000 }).catch(() => {});
        }
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        // The desktop scan runs right after boot; give it and the loads a moment.
        await page.waitForTimeout(2200);
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);

        // The pane scrolls inside the Settings window: one shot per screen of it.
        const scrollerTop = (y) => page.evaluate((top) => {
          const root = document.querySelector('[data-testid="s4g-privacy"]');
          let n = root && root.parentElement;
          while (n && !(/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight)) n = n.parentElement;
          const el = n || document.scrollingElement;
          if (top === 'max') return { h: el.scrollHeight, c: el.clientHeight };
          el.scrollTop = top;
          return { h: el.scrollHeight, c: el.clientHeight };
        }, y);
        const shot = async (name) => {
          const { h, c } = await scrollerTop('max');
          const step = Math.max(200, c - 90);
          let i = 0;
          for (let y = 0; i < 8; y += step) {
            await scrollerTop(y);
            await page.waitForTimeout(250);
            i += 1;
            await page.screenshot({ path: path.join(OUT, `${tag}${name ? `-${name}` : ''}-${i}.png`) });
            if (y + c >= h) break;
          }
          await scrollerTop(0);
          await page.waitForTimeout(200);
        };
        await page.screenshot({ path: path.join(OUT, `${tag}-viewport.png`) });
        await shot('');

        if (!SHOTS_ONLY) {
          const check = (ok, what) => { if (!ok) fails.push(`${tag}: ${what}`); };
          const layout = await page.evaluate(() => {
            const root = document.querySelector('[data-testid="s4g-privacy"]');
            const scroller = document.querySelector('.us-main-scroll');
            const rootBox = root.getBoundingClientRect();
            const switches = [...root.querySelectorAll('[role="switch"]')].map((sw) => {
              const row = sw.closest('.s4g-row');
              const label = row?.querySelector('.s4g-rl');
              const r = sw.getBoundingClientRect();
              const rr = row?.getBoundingClientRect();
              const lr = label?.getBoundingClientRect();
              return {
                name: sw.getAttribute('aria-label'),
                centred: rr ? Math.abs((r.top + r.bottom) / 2 - (rr.top + rr.bottom) / 2) <= 2 : false,
                right: rr ? rr.right - r.right <= 18 : false,
                beside: lr ? r.left >= lr.right - 1 && r.top < lr.bottom : false,
              };
            });
            const overflow = [...root.querySelectorAll('.s4g-card, .s4g-row, .s4g-seg, .s4g-xchips')]
              .filter((el) => el.getBoundingClientRect().right > rootBox.right + 1 && el.offsetParent)
              .map((el) => el.className);
            return {
              hScroll: scroller ? scroller.scrollWidth > scroller.clientWidth + 1 : document.documentElement.scrollWidth > window.innerWidth + 1,
              overflow,
              switches,
              twoCol: getComputedStyle(root.querySelector('.s4g-two')).display === 'grid',
              text: root.innerText,
            };
          });
          check(!layout.hScroll, 'horizontal scroll in the settings pane');
          check(!layout.overflow.length, `elements wider than the tab: ${layout.overflow.join(', ')}`);
          for (const s of layout.switches) {
            check(s.centred && s.right && s.beside, `switch "${s.name}" not on its row (centred ${s.centred}, right ${s.right}, beside ${s.beside})`);
          }
          if (vp.name === 'desktop') check(layout.twoCol, 'two columns at 1280');
          if (vp.name === 'iphone') check(!layout.twoCol, 'one column on the phone');
          const want = ['Aktiviteni kimler görsün', 'Descall kullanım süresi', 'Görüldü bilgisi', 'Yazıyor göstergesi', 'Ürün analitiğini paylaş', 'Hata raporlarını gönder', 'Verilerimi indir', 'Gizlilik Politikası', 'Kullanım Koşulları', 'Engellenen kullanıcılar', 'Başkaları ne görüyor', 'Burak, Kerem ve Tolga'];
          if (vp.bridge) want.push('Oyun aktivitesi', 'Uygulama aktivitesi', 'Tarayıcı aktivitesi', 'Asla paylaşılmayacak uygulamalar', 'Figma', 'Notion', 'Uygulama ekle');
          else want.push('Descall masaüstü uygulamasını');
          for (const w of want) check(layout.text.includes(w), `missing "${w}"`);
          check((await page.locator('[data-testid="s4g-audience"] [role="radio"]').count()) === 3, 'three audience choices');
          check((await page.locator('[data-testid="s4g-viewer"] [role="radio"]').count()) === 3, 'three viewer choices');
          check((await page.locator('[data-testid="read-receipts-row"] [role="switch"]').count()) === 1, 'read receipts switch kept its test id');

          const pv = (sel) => page.locator(`[data-testid="s4g-preview"] ${sel}`);
          const actState = () => pv('[data-testid="s4g-pv-activity"]').getAttribute('data-state');
          // Friend, defaults: activity (VS Code, Figma is on the never-share list), seen, typing.
          if (vp.bridge) {
            check((await actState()) === 'shown', `friend sees the activity (${await actState()})`);
            const actText = await pv('[data-testid="s4g-pv-activity"]').innerText();
            check(/VS Code/.test(actText) && !/Figma/.test(actText), `the shared app skips the never-share list (${actText.replace(/\s+/g, ' ')})`);
            check(/Descall'da bugün 2 sa 14 dk/.test(await pv('[data-testid="s4g-pv-handle"]').innerText()), 'usage today on the handle line');
          } else {
            check((await actState()) === 'usage', `phone: friend sees the Descall time block (${await actState()})`);
            check(/Bugün 2 sa 14 dk/.test(await pv('[data-testid="s4g-pv-activity"]').innerText()), 'today 2 sa 14 dk');
          }
          check((await pv('[data-testid="s4g-pv-seen"]').count()) === 1, 'friend sees Görüldü');
          check((await pv('[data-testid="s4g-pv-typing"]').count()) === 1, 'friend sees yazıyor');

          // Typing indicator off: saved, and the preview drops "yazıyor".
          await page.locator('[data-testid="s4g-typing"] [role="switch"]').click();
          await page.waitForTimeout(400);
          check(st.events.some((e) => e.kind === 'privacy' && e.typingIndicator === false), 'typing indicator off saved (PUT /api/privacy)');
          check((await pv('[data-testid="s4g-pv-typing"]').count()) === 0, 'preview drops yazıyor');
          check(await page.evaluate(() => localStorage.getItem('descall:typing-indicator') === '0'), 'client stops sending typing');
          await page.locator('[data-testid="s4g-typing"] [role="switch"]').click();
          await page.waitForTimeout(300);

          // Server member: no activity (friends audience), no Görüldü, still yazıyor.
          await pv('[data-testid="s4g-viewer"] [data-value="server"]').click();
          await page.waitForTimeout(200);
          check((await actState()) === 'hidden', `server member: activity hidden (${await actState()})`);
          check((await pv('[data-testid="s4g-pv-seen"]').count()) === 0, 'server member: no Görüldü');
          // Audience → Sunucu üyeleri: saved and the server member now sees it.
          await page.locator('[data-testid="s4g-audience"] [data-value="servers"]').click();
          await page.waitForTimeout(400);
          check(st.events.some((e) => e.kind === 'activity' && e.privacy === 'servers'), 'audience servers saved');
          check(['shown', 'usage'].includes(await actState()), `server member sees it with the servers audience (${await actState()})`);
          // Others: never.
          await pv('[data-testid="s4g-viewer"] [data-value="other"]').click();
          await page.waitForTimeout(200);
          check((await actState()) === 'hidden', 'others: hidden');
          check((await pv('[data-testid="s4g-pv-legend"] [data-visible="1"]').count()) === 0, 'others: every legend row hidden');
          if (vp.name === 'desktop') await page.screenshot({ path: path.join(OUT, `${tag}-others.png`) });
          await page.locator('[data-testid="s4g-audience"] [data-value="friends"]').click();
          await pv('[data-testid="s4g-viewer"] [data-value="friend"]').click();
          await page.waitForTimeout(300);

          // Never-share list: add Spotify from the picker (open now), remove Notion.
          if (vp.bridge) {
            await page.locator('[data-testid="s4g-never-add"]').click();
            const sheet = page.locator('[data-testid="s4g-apps-sheet"]');
            check(await sheet.waitFor({ timeout: 4000 }).then(() => true).catch(() => false), 'picker sheet opens');
            const onTop = await page.evaluate(() => {
              const s = document.querySelector('[data-testid="s4g-apps-sheet"]');
              if (!s) return false;
              const r = s.getBoundingClientRect();
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 30);
              return Boolean(hit && s.contains(hit));
            });
            check(onTop, 'picker sheet is above the Settings window');
            const running = await page.locator('[data-testid="s4g-apps-running"]').innerText().catch(() => '');
            check(/VS Code/.test(running) && !/Figma|Notion/.test(running), `open-now list (${running.replace(/\s+/g, ' ')})`);
            await page.locator('[data-testid="s4g-apps-search"]').fill('spot');
            await page.waitForTimeout(250);
            if (vp.name === 'desktop' && theme === 'dark') await page.screenshot({ path: path.join(OUT, `${tag}-picker.png`) });
            await page.locator('[data-testid="s4g-apps-sheet"] .s4g-pick-row', { hasText: 'Spotify' }).first().click();
            await page.waitForTimeout(400);
            check(st.events.some((e) => e.kind === 'activity' && Array.isArray(e.hidden_apps) && e.hidden_apps.includes('Spotify')), 'Spotify added to the never-share list');
            await page.keyboard.press('Escape');
            await page.waitForTimeout(400);
            check(await page.locator('[data-testid="s4g-privacy"]').isVisible(), 'Esc closes only the sheet');
            await page.locator('[data-testid="s4g-never-chip"]', { hasText: 'Notion' }).locator('button').click();
            await page.waitForTimeout(400);
            const last = [...st.events].reverse().find((e) => Array.isArray(e.hidden_apps));
            check(last && !last.hidden_apps.includes('Notion'), 'Notion removed');
          }

          // Data export: open state, wrong then right password.
          await page.locator('[data-testid="s4g-export-open"]').click();
          await page.locator('[data-testid="s4g-export-secret"]').waitFor({ timeout: 5000 }).catch(() => fails.push(`${tag}: export password field`));
          await page.locator('[data-testid="s4g-export-secret"]').fill('yanlis');
          if (vp.name !== 'narrow') {
            await page.locator('[data-testid="s4g-export-panel"]').scrollIntoViewIfNeeded().catch(() => {});
            await page.waitForTimeout(250);
            await page.screenshot({ path: path.join(OUT, `${tag}-export.png`) });
          }
          await page.locator('[data-testid="s4g-export-run"]').click();
          await page.waitForTimeout(500);
          check(await page.locator('[data-testid="s4g-export"] [role="alert"]').isVisible().catch(() => false), 'wrong password says so');
          await page.locator('[data-testid="s4g-export-secret"]').fill('dogru-sifre');
          const dl = page.waitForEvent('download', { timeout: 6000 }).catch(() => null);
          await page.locator('[data-testid="s4g-export-run"]').click();
          const file = await dl;
          check(st.events.some((e) => e.kind === 'export' && e.password === 'dogru-sifre'), 'export asks the server with the password');
          if (!vp.opts.isMobile) check(Boolean(file), 'the file is downloaded');

          // Engellenen kullanıcılar → Güvenlik.
          await page.locator('[data-testid="s4g-blocked-manage"]').click();
          await page.waitForTimeout(800);
          check(/\/settings\/security/.test(page.url()) || (await page.locator('[data-nav="security"].active, [data-nav="security"][aria-current]').count()) > 0, `Yönet opens Güvenlik (${page.url()})`);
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
  console.log(`settings v4 privacy e2e ok (shots in ${OUT})`);
}

main().catch((e) => { console.error(e); process.exit(1); });
