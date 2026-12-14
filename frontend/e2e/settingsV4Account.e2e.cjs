'use strict';

/**
 * Settings v4 Hesabım + Güvenlik (draft A). Real built app against the local mock backend
 * (perf/mockBackend.cjs, synthetic data, every non-local URL aborted).
 * Desktop 1280x820 + a narrow 900x700 window + iPhone 390x844, dark and light:
 *   - no horizontal overflow, no console errors
 *   - every draft section is there (tiles, details, checkup, sessions, methods, management;
 *     score card, tiles, sign-in details, two-step, passkeys, sessions, alerts, linked accounts,
 *     trusted devices, blocked users, danger zone)
 *   - every switch sits on the right of its row, vertically centred, never under its label
 *   - real actions: alert switch PUTs, session "Çıkış yap" POSTs the revoke, the password flow
 *     shows the 6-box code input, the status menu opens, the blocked list failure has "Tekrar dene"
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/settingsV4Account.e2e.cjs [--dist=dist-e2e] [--out=DIR]
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-settings-v4-account');
const PORT = Number(args.port || 5361);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const H = 3600 * 1000;
const D = 24 * H;

const UA = {
  electron: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Descall/4.2.1 Chrome/156.0 Electron/45.2.3 Safari/537.36',
  iosApp: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  chromeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  firefoxWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
};

function sessions() {
  return [
    { id: 's-cur', device: 'Descall Desktop', userAgent: UA.electron, ip: '85.105.12.34', place: { country: 'TR', city: 'İstanbul' }, createdAt: ago(5 * D), lastActiveAt: ago(60 * 1000), current: true, method: 'password' },
    { id: 's-ios', device: 'Safari on iOS', userAgent: UA.iosApp, ip: '176.88.1.2', place: { country: 'TR', city: 'Ankara' }, createdAt: ago(20 * D), lastActiveAt: ago(3 * H), method: 'passkey' },
    { id: 's-mac', device: 'Chrome on macOS', userAgent: UA.chromeMac, ip: '95.10.3.4', place: { country: 'TR', city: 'İzmir' }, createdAt: ago(30 * D), lastActiveAt: ago(2 * D) },
    { id: 's-old', device: 'Firefox on Windows', userAgent: UA.firefoxWin, ip: '78.180.5.6', place: { country: 'TR', city: 'Bursa' }, createdAt: ago(40 * D), lastActiveAt: ago(12 * D) },
  ];
}

function overview() {
  return {
    ready: true,
    prefs: { newDevice: true, failedAttempts: true, channel: 'both' },
    account: { createdAt: '2025-10-12T09:00:00.000Z', emailVerifiedAt: '2025-10-12T09:05:00.000Z', hasPassword: true, passwordChangedAt: ago(90 * D) },
    twoFactor: { method: 'totp', totpAvailable: true, totpEnabled: true, enabledAt: '2026-09-02T10:00:00.000Z', recoveryLeft: 2, emailOn: false, adminRequired: true },
    providers: { google: { linked: true, available: true }, apple: { linked: false, available: true } },
    trusted: { ready: true, currentAvailable: true, current: true, devices: [{ label: 'Descall · Windows', createdAt: ago(3 * D), expiresAt: new Date(Date.now() + 27 * D).toISOString(), lastUsedAt: ago(D), current: true }, { label: 'Descall · iPhone', createdAt: ago(9 * D), expiresAt: new Date(Date.now() + 21 * D).toISOString(), lastUsedAt: null, current: false }] },
  };
}

const PASSKEYS = {
  passkeys: [
    { id: 'pk-1', name: 'Windows Hello', createdAt: '2026-10-03T10:00:00.000Z', lastUsedAt: ago(2 * H), credentialId: 'cred-1', kind: 'windows' },
    { id: 'pk-2', name: 'iPhone · iCloud Anahtar Zinciri', createdAt: '2026-10-21T10:00:00.000Z', lastUsedAt: ago(D), credentialId: 'cred-2', kind: 'ios' },
  ],
  summary: { score: { value: 90, level: 'good', methods: 3, checks: [] }, mix: { total: 0 } },
  alerts: [],
  max: 20,
};

const BLOCKED = [
  { id: 'b1', username: 'kerem.y', displayName: 'Kerem Yıldız' },
  { id: 'b2', username: 'spam_hesap_42', displayName: 'spam_hesap_42' },
  { id: 'b3', username: 'eceaydin', displayName: 'Ece Aydın' },
];

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const calls = [];
  let blockedFail = false;
  const extraApi = (p, method) => {
    if (/\/auth\/security\/overview$/.test(p)) return overview();
    if (/\/auth\/security\/alerts$/.test(p)) { calls.push(`${method} alerts`); return { prefs: { newDevice: false, failedAttempts: true, channel: 'both' } }; }
    if (/\/auth\/sessions\/[^/]+\/revoke$/.test(p)) { calls.push(`${method} revoke ${p.split('/').slice(-2)[0]}`); return { message: 'Session ended.', sessions: sessions().filter((s) => s.id !== p.split('/').slice(-2)[0]) }; }
    if (/\/auth\/sessions$/.test(p)) return { sessions: sessions() };
    if (/\/auth\/password\/request$/.test(p)) { calls.push(`${method} password-request`); return { status: 'sent', emailHint: 'de•••@example.com', message: 'We sent a 6-digit code to your email.' }; }
    if (/\/auth\/2fa\/status$/.test(p)) return { method: 'totp', totpAvailable: true, totpEnabled: true, enabledAt: '2026-09-02T10:00:00.000Z', recoveryLeft: 2, emailAvailable: true, adminRequired: true, hasPassword: true };
    if (/\/auth\/passkeys\/config$/.test(p)) return { enabled: true, ready: true, rpId: '127.0.0.1', android: false };
    if (/\/auth\/passkeys\/center$/.test(p)) return PASSKEYS;
    if (/\/friends\/blocked$/.test(p)) return blockedFail ? undefined : { blocked: BLOCKED };
    return undefined;
  };
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi });
  const base = `http://127.0.0.1:${srv.port}`;
  Object.assign(mock.ME, {
    username: 'admin', displayName: 'Admin', display_name: 'Admin', isAdmin: true, is_admin: true,
    email: 'ornek@descall.com', emailVerified: true, createdAt: '2025-10-12T09:00:00.000Z', id: '8f3c2a71-4b9e-4d2a-9c61-2f7e5b0d13a4',
    status: 'online', customStatus: '',
  });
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
        const ctx = await browser.newContext({ ...vp.opts, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme });
        await ctx.route('**/*', async (r) => {
          const url = r.request().url();
          if (/^(data|blob):/.test(url)) return r.continue();
          if (!url.startsWith(base)) return r.abort();
          if (blockedFail && /\/friends\/blocked$/.test(new URL(url).pathname)) return r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"e2e"}' });
          return r.continue();
        });
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|favicon|status of 500/i.test(m.text())) errors.push(m.text()); });
        await page.addInitScript(([api, me]) => {
          window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
          localStorage.setItem('descall_language', 'tr');
          localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
          localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
          localStorage.setItem('descall_token', 'e2e.fake.token');
          localStorage.setItem('descall_user', JSON.stringify(me));
        }, [base, mock.ME]);
        const settle = async () => {
          await page.waitForFunction(() => !document.querySelector('#boot-splash, .boot-splash, [data-boot-splash]'), null, { timeout: 15000 }).catch(() => {});
          await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
          await page.addStyleTag({ content: '.app-notif-banner{display:none!important}' }).catch(() => {});
        };

        /* ---------- Hesabım ---------- */
        await page.goto(`${base}/settings/overview`, { waitUntil: 'load' });
        await settle();
        if (vp.name === 'iphone') await openFromMenu(page, 'Hesabım');
        const accOk = await page.waitForSelector('[data-testid="s4a-root"]', { timeout: 20000 }).then(() => true).catch(() => false);
        if (!accOk) {
          fails.push(`${tag}: Hesabım did not render (${errors.slice(0, 3).join(' | ')}) nav=${await page.locator('[data-nav="overview"]').count()} root=${await page.locator('[data-testid="s4a-root"]').count()} url=${page.url()}`);
          await page.screenshot({ path: path.join(OUT, `${tag}-account-missing.png`) });
          await ctx.close();
          continue;
        }
        await page.waitForSelector('[data-testid="s4a-session"]', { timeout: 10000 }).catch(() => fails.push(`${tag}: sessions not shown`));
        await page.waitForTimeout(700);
        for (const id of ['s4a-kpi-security', 's4a-kpi-sessions', 's4a-kpi-member', 's4a-details', 's4a-checkup', 's4a-sessions', 's4a-methods', 's4a-manage', 's4a-alert-switch', 's4a-copy-id', 's4a-status-change', 's4-provider-google', 's4-provider-apple', 's4a-mg-export', 's4a-mg-freeze', 's4a-mg-delete']) {
          if (!(await page.locator(`[data-testid="${id}"]`).count())) fails.push(`${tag}: Hesabım missing ${id}`);
        }
        if (vp.name !== 'iphone' && !(await page.locator('[data-testid="s4a-kpi-status"]').count())) fails.push(`${tag}: status tile missing`);
        if (vp.name === 'iphone' && !(await page.locator('[data-testid="s4a-logout"]').count())) fails.push(`${tag}: phone Çıkış yap missing`);
        const acc = await page.evaluate(() => {
          const root = document.querySelector('[data-testid="s4a-root"]');
          const ring = document.querySelector('[data-testid="s4a-kpi-security"]')?.textContent || '';
          return {
            overflow: Math.round(root.scrollWidth - root.clientWidth),
            ring,
            member: document.querySelector('[data-testid="s4a-kpi-member"]')?.textContent || '',
            devices: document.querySelector('[data-testid="s4a-kpi-sessions"]')?.textContent || '',
            pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        });
        if (acc.overflow > 1) fails.push(`${tag}: Hesabım overflows by ${acc.overflow}px`);
        if (acc.pageOverflow > 1) fails.push(`${tag}: page overflows by ${acc.pageOverflow}px`);
        if (!/3\/4/.test(acc.ring)) fails.push(`${tag}: security tile reads "${acc.ring}", want 3/4`);
        if (!/Bir adım kaldı/.test(acc.ring)) fails.push(`${tag}: security tile has no "Bir adım kaldı"`);
        if (!/yıl/.test(acc.member) || !/12 Ekim 2025/.test(acc.member)) fails.push(`${tag}: membership tile "${acc.member}"`);
        if (!/4 cihaz/.test(acc.devices)) fails.push(`${tag}: sessions tile "${acc.devices}"`);
        await checkSwitches(page, '[data-testid="s4a-root"]', tag, fails);
        await shoot(page, '[data-testid="s4a-root"]', path.join(OUT, `${tag}-account.png`));

        if (theme === 'dark') {
          // New-sign-in switch saves through PUT /security/alerts.
          const before = calls.length;
          await page.locator('[data-testid="s4a-alert-switch"]').click();
          await page.waitForTimeout(400);
          if (!calls.slice(before).some((c) => /PUT alerts/.test(c))) fails.push(`${tag}: alert switch did not save`);
          // A session's "Çıkış yap" revokes it.
          const b2 = calls.length;
          await page.locator('[data-testid="s4a-session"]').nth(1).getByRole('button', { name: 'Çıkış yap' }).click();
          await page.waitForTimeout(400);
          if (!calls.slice(b2).some((c) => /POST revoke s-/.test(c))) fails.push(`${tag}: session sign-out did not revoke`);
          // Status menu opens.
          await page.locator('[data-testid="s4a-status-change"]').click();
          if (!(await page.locator('[data-testid="s4a-status-menu"]').waitFor({ timeout: 3000 }).then(() => true).catch(() => false))) fails.push(`${tag}: status menu did not open`);
          // Owner report: the menu opened behind the Settings window (only the row below the
          // window showed). Every row must be the top-most element at its own centre.
          await page.waitForTimeout(250);
          const hidden = await page.evaluate(() => {
            const menu = document.querySelector('[data-testid="s4a-status-menu"]');
            if (!menu) return ['no menu'];
            return [...menu.querySelectorAll('[role="menuitem"]')].filter((el) => {
              const r = el.getBoundingClientRect();
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              return !(hit && menu.contains(hit));
            }).map((el) => el.textContent.trim());
          });
          if (hidden.length) fails.push(`${tag}: status menu rows covered by another layer: ${hidden.join(', ')}`);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(300);
        }

        /* ---------- Güvenlik ---------- */
        blockedFail = theme === 'light' && vp.name === 'desktop';
        await page.goto(`${base}/settings/security`, { waitUntil: 'load' });
        await settle();
        if (vp.name === 'iphone') await openFromMenu(page, 'Güvenlik');
        const secOk = await page.waitForSelector('[data-testid="s4s-root"]', { timeout: 20000 }).then(() => true).catch(() => false);
        if (!secOk) {
          fails.push(`${tag}: Güvenlik did not render`);
          await page.screenshot({ path: path.join(OUT, `${tag}-security-missing.png`) });
          await ctx.close();
          continue;
        }
        await page.waitForSelector('[data-testid="s4s-session"]', { timeout: 10000 }).catch(() => fails.push(`${tag}: security sessions not shown`));
        await page.waitForTimeout(900);
        const want = ['s4s-score', 's4s-tile-methods', 's4s-tile-sessions', 's4s-tile-passkeys', 's4s-tile-codes', 's4s-login', 's4s-2fa', 's4s-passkeys', 's4s-sessions', 's4s-alerts', 's4s-linked', 's4s-trusted', 's4s-blocked', 's4s-danger', 's4s-run-check', 's4s-alert-channel', 's4s-trust-this', 's4s-email2fa', 's4s-delete'];
        for (const id of want) if (!(await page.locator(`[data-testid="${id}"]`).count())) fails.push(`${tag}: Güvenlik missing ${id}`);
        const sec = await page.evaluate(() => {
          const root = document.querySelector('[data-testid="s4s-root"]');
          return {
            overflow: Math.round(root.scrollWidth - root.clientWidth),
            score: document.querySelector('[data-testid="s4s-score"]')?.textContent || '',
            suggestions: document.querySelectorAll('[data-testid^="s4s-suggest-"]').length,
            sessions: document.querySelectorAll('[data-testid="s4s-session"]').length,
            stale: /12 gündür kullanılmıyor/.test(document.querySelector('[data-testid="s4s-sessions"]')?.textContent || ''),
            masked: /85\.105\.•••\.•••/.test(document.querySelector('[data-testid="s4s-sessions"]')?.textContent || ''),
            blocked: document.querySelectorAll('[data-testid="s4s-blocked-user"]').length,
          };
        });
        if (sec.overflow > 1) fails.push(`${tag}: Güvenlik overflows by ${sec.overflow}px`);
        if (!/80/.test(sec.score) || !/100/.test(sec.score)) fails.push(`${tag}: score card "${sec.score.slice(0, 80)}"`);
        if (sec.suggestions !== 2) fails.push(`${tag}: ${sec.suggestions} suggestions, want 2`);
        if (sec.sessions !== 4) fails.push(`${tag}: ${sec.sessions} sessions, want 4`);
        if (!sec.stale) fails.push(`${tag}: stale session pill missing`);
        if (!sec.masked) fails.push(`${tag}: masked IP missing`);
        if (!blockedFail && sec.blocked !== 3) fails.push(`${tag}: ${sec.blocked} blocked users, want 3`);
        await checkSwitches(page, '[data-testid="s4s-root"]', tag, fails);
        await shoot(page, '[data-testid="s4s-root"]', path.join(OUT, `${tag}-security.png`));

        if (blockedFail) {
          const failed = page.locator('.s4s-empty[role="alert"]', { hasText: 'Engellediğin kişilerin listesi yüklenemedi.' });
          if (!(await failed.waitFor({ timeout: 8000 }).then(() => true).catch(() => false))) fails.push(`${tag}: blocked list failure not shown`);
          else {
            blockedFail = false;
            await failed.getByRole('button', { name: 'Tekrar dene' }).click();
            await page.waitForSelector('[data-testid="s4s-blocked-user"]', { timeout: 6000 }).catch(() => fails.push(`${tag}: "Tekrar dene" did not reload the blocked list`));
          }
        }
        if (theme === 'dark') {
          // Password change asks for a code and shows the six boxes.
          const b3 = calls.length;
          await page.locator('[data-testid="s4s-password-start"]').click();
          await page.waitForSelector('[data-testid="s4s-password-flow"]', { timeout: 5000 }).catch(() => fails.push(`${tag}: password flow did not open`));
          if (!calls.slice(b3).some((c) => /password-request/.test(c))) fails.push(`${tag}: password code not requested`);
          const boxes = await page.locator('[data-testid="s4s-pw-code"] .s4s-code6-box').count();
          if (boxes !== 6) fails.push(`${tag}: ${boxes} code boxes`);
          await page.locator('[data-testid="s4s-pw-code"] input').fill('482113');
          await page.locator('[data-testid="s4s-pw-new"]').fill('YeniSifre!2026');
          await page.locator('[data-testid="s4s-pw-confirm"]').fill('YeniSifre!2026');
          await page.waitForTimeout(200);
          const flowText = await page.locator('[data-testid="s4s-password-flow"]').textContent();
          if (!/Eşleşiyor/.test(flowText) || !/Güçlü şifre/.test(flowText)) fails.push(`${tag}: password flow strength/match "${flowText.slice(0, 120)}"`);
          await page.locator('[data-testid="s4s-password-flow"]').scrollIntoViewIfNeeded();
          await page.locator('[data-testid="s4s-login"]').screenshot({ path: path.join(OUT, `${tag}-security-password.png`) });
        }
        if (errors.length) fails.push(`${tag} page errors: ${errors.slice(0, 4).join(' | ')}`);
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    await srv.close?.();
  }
  if (fails.length) { console.error('FAIL\n' + fails.map((f) => ' - ' + f).join('\n')); process.exit(1); }
  console.log(`settings v4 Hesabım + Güvenlik e2e ok (shots in ${OUT})`);
}

/** Phones open the settings list first: tap the row. */
async function openFromMenu(page, label) {
  if (await page.locator(label === 'Hesabım' ? '[data-testid="s4a-root"]' : '[data-testid="s4s-root"]').isVisible().catch(() => false)) return;
  await page.locator(`[data-nav="${label === 'Hesabım' ? 'overview' : 'security'}"]`).first().click({ timeout: 5000 }).catch((e) => console.log('menu click', e.message.split('\n')[0]));
  await page.waitForTimeout(900);
}

/**
 * A viewport shot, then the pane page by page: the scrolling column is scrolled one screen
 * at a time and each part is saved as <name>-p<n>.png (the sheet is shorter than the pane).
 */
async function shoot(page, sel, file) {
  await page.screenshot({ path: file.replace(/\.png$/, '-view.png') });
  const pages = await page.evaluate((s) => {
    const el = document.querySelector(s);
    let sc = el && el.parentElement;
    while (sc && sc !== document.body && !(sc.scrollHeight > sc.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
    if (!sc || sc === document.body) return 0;
    sc.setAttribute('data-e2e-scroller', '1');
    return Math.ceil(sc.scrollHeight / sc.clientHeight);
  }, sel);
  for (let i = 0; i < Math.min(pages, 8); i += 1) {
    await page.evaluate((n) => { const sc = document.querySelector('[data-e2e-scroller]'); sc.scrollTop = n * (sc.clientHeight - 60); }, i);
    await page.waitForTimeout(250);
    await page.locator('[data-e2e-scroller]').screenshot({ path: file.replace(/\.png$/, `-p${i + 1}.png`) });
  }
  await page.evaluate(() => { const sc = document.querySelector('[data-e2e-scroller]'); if (sc) { sc.scrollTop = 0; sc.removeAttribute('data-e2e-scroller'); } });
}

/** Every switch: right end of its row, vertically centred, not below its label. */
async function checkSwitches(page, rootSel, tag, fails) {
  const bad = await page.evaluate((sel) => {
    const out = [];
    for (const sw of document.querySelectorAll(`${sel} [role="switch"]`)) {
      const row = sw.closest('.s4s-row');
      if (!row) continue;
      const r = row.getBoundingClientRect();
      const s = sw.getBoundingClientRect();
      const label = row.querySelector('.s4s-rl')?.getBoundingClientRect();
      const midGap = Math.abs((s.top + s.height / 2) - (r.top + r.height / 2));
      if (r.right - s.right > 24) out.push(`${sw.getAttribute('aria-label')}: not at the right (${Math.round(r.right - s.right)}px)`);
      if (midGap > 4) out.push(`${sw.getAttribute('aria-label')}: off-centre by ${Math.round(midGap)}px`);
      if (label && s.top >= label.bottom - 1) out.push(`${sw.getAttribute('aria-label')}: wrapped under its label`);
    }
    return out;
  }, rootSel);
  for (const b of bad) fails.push(`${tag}: switch ${b}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
