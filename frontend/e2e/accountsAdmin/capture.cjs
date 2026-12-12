'use strict';

/**
 * Hesap yönetimi (owner pick draft A) evidence + smoke run (dev / e2e only). Serves a build
 * against the local mock backend (e2e/perf/mockBackend.cjs) and answers /admin/accounts* and
 * /admin/me/permissions from an in-memory mock; every other origin is aborted. Desktop
 * (1440x900) and phone: list + filters, a member (random and own-choice temporary password),
 * an admin, your own account (password with the current one), close sessions, reset 2FA.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir /dev/shm/acm-dist
 *   node e2e/accountsAdmin/capture.cjs --dist=/dev/shm/acm-dist --out=<dir>
 */

const fs = require('fs');
const path = require('path');
const mockBackend = require('../perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright');
const DIST = path.resolve(args.dist || path.join(__dirname, '../../dist-e2e'));
const OUT = path.resolve(args.out || path.join(__dirname, '../../../.shots/accounts'));
const PORT = Number(args.port || 5361);

function createMock(meId) {
  const now = Date.now();
  const iso = (ms) => new Date(now - ms).toISOString();
  const people = [
    { id: meId, username: 'admin', displayName: 'Demir', email: 'demir@example.com', emailVerified: true, hasPassword: true, isAdmin: true, isOwner: true, totp: true, sessions: 3 },
    { id: 'u-emre', username: 'emre', displayName: 'Emre Yıldız', email: 'emre@example.com', emailVerified: true, hasPassword: false, google: true, isAdmin: true, totp: true, sessions: 2 },
    { id: 'u-mert', username: 'mert.k', displayName: 'Mert Kaya', email: null, emailVerified: false, hasPassword: true, sessions: 2 },
    { id: 'u-ayse', username: 'ayse', displayName: 'Ayşe Demir', email: 'ayse@example.com', emailVerified: true, hasPassword: true, tempActive: true, sessions: 1 },
    { id: 'u-zeynep', username: 'zeynep', displayName: 'Zeynep Ak', email: 'zeynep@example.com', emailVerified: false, hasPassword: false, google: true, sessions: 1 },
  ];
  const history = { 'u-mert': [{ id: 'h1', at: iso(120000), actor: 'admin', action: 'admin_account_update', fromUsername: 'mertkaya', toUsername: 'mert.k' }] };
  const view = (p) => ({
    id: p.id, username: p.username, displayName: p.displayName, avatarUrl: null, email: p.email, emailVerified: p.emailVerified,
    hasPassword: p.hasPassword, google: Boolean(p.google), apple: false,
    tempPassword: { ready: true, active: Boolean(p.tempActive), expired: false, expiresAt: p.tempActive ? iso(-20 * 3600000) : null },
    isAdmin: Boolean(p.isAdmin), isOwner: Boolean(p.isOwner), isSelf: p.id === meId, createdAt: '2026-10-14T10:00:00.000Z', lastSeen: iso(9 * 86400000),
    sessions: p.sessions, totp: Boolean(p.totp), emailTwoFactor: false, history: history[p.id] || [],
  });
  const item = (p) => ({ id: p.id, username: p.username, displayName: p.displayName, avatarUrl: null, hasEmail: Boolean(p.email), emailVerified: p.emailVerified, hasPassword: p.hasPassword, google: Boolean(p.google), apple: false, isAdmin: Boolean(p.isAdmin), isOwner: Boolean(p.isOwner), isSelf: p.id === meId, tempPending: Boolean(p.tempActive) });
  const log = (id, action, extra = {}) => { (history[id] ||= []).unshift({ id: `h${Math.random()}`, at: new Date().toISOString(), actor: 'admin', action, ...extra }); };
  return {
    handle(method, sub, query, body) {
      if (method === 'GET' && !sub) {
        const q = String(query.q || '').toLowerCase().replace(/^@/, '');
        const f = query.filter || 'all';
        let list = people.filter((p) => !q || p.username.includes(q) || p.displayName.toLowerCase().includes(q));
        if (f === 'noEmail') list = list.filter((p) => !p.email);
        if (f === 'unverified') list = list.filter((p) => p.email && !p.emailVerified);
        if (f === 'temp') list = list.filter((p) => p.tempActive);
        if (f === 'admins') list = list.filter((p) => p.isAdmin || p.isOwner);
        return { status: 200, body: { items: list.map(item), filter: f, counts: { noEmail: 41, unverified: 12, temp: people.filter((p) => p.tempActive).length, admins: 3 } } };
      }
      if (sub === '/me/password') {
        if (body.current !== 'eski-sifre') return { status: 400, body: { error: 'The current password is wrong.', code: 'wrong_password' } };
        log(meId, 'admin_account_own_password', { sessions: 2 });
        return { status: 200, body: { ok: true, closedSessions: 2 } };
      }
      const m = sub.match(/^\/([^/]+)(\/.*)?$/);
      const p = people.find((x) => x.id === m[1]);
      if (!p) return { status: 404, body: { error: 'User not found.' } };
      const rest = m[2] || '';
      if (method === 'GET' && !rest) return { status: 200, body: { account: view(p) } };
      if (method === 'PATCH') {
        if (p.isOwner && body.username && body.username !== p.username) return { status: 400, body: { error: 'x', code: 'owner_username_fixed' } };
        if (body.username) { log(p.id, 'admin_account_update', { fromUsername: p.username, toUsername: body.username }); p.username = body.username; }
        if (body.displayName !== undefined) p.displayName = body.displayName;
        if (body.email) { p.email = body.email; p.emailVerified = body.emailVerified; }
        return { status: 200, body: { ok: true, account: view(p) } };
      }
      if (rest === '/temp-password') {
        const chosen = Boolean(body.password);
        p.tempActive = true;
        log(p.id, 'admin_account_temp_password', { chosen });
        return { status: 200, body: { ok: true, chosen, password: chosen ? body.password : 'K7q4-MX2p-9TRa', expiresAt: new Date(now + 24 * 3600000).toISOString(), username: p.username } };
      }
      if (rest === '/sessions/revoke-all') { const n = p.id === meId ? p.sessions - 1 : p.sessions; p.sessions -= n; log(p.id, 'admin_account_sessions_revoke', { sessions: n }); return { status: 200, body: { ok: true, removed: n } }; }
      if (rest === '/two-factor/reset') { p.totp = false; log(p.id, 'admin_account_2fa_reset'); return { status: 200, body: { ok: true } }; }
      return { status: 404, body: {} };
    },
  };
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  mockBackend.ME.is_admin = true;
  mockBackend.ME.username = 'admin';
  const srv = await mockBackend.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ args: ['--no-sandbox'] });
  const fails = [];
  try {
    for (const vp of [
      { name: 'desktop', viewport: { width: 1440, height: 900 }, scale: 2, mobile: false },
      { name: 'phone', viewport: { width: 390, height: 844 }, scale: 2, mobile: true },
    ]) {
      const mock = createMock(mockBackend.ME.id);
      const ctx = await browser.newContext({ viewport: vp.viewport, deviceScaleFactor: vp.scale, isMobile: vp.mobile, hasTouch: vp.mobile, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark' });
      await ctx.route('**/*', async (r) => {
        const req = r.request();
        const url = new URL(req.url());
        if (/^(data|blob):/.test(req.url())) return r.continue();
        if (url.origin !== base) return r.abort();
        const headers = { 'access-control-allow-origin': '*' };
        const json = (status, body) => r.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify(body) });
        if (req.resourceType() === 'document') return r.continue();
        if (/^(\/api)?\/admin\/step-up$/.test(url.pathname) && req.method() === 'POST') return json(200, { token: 'e2e-step-up', expiresInSec: 900 });
        if (/^(\/api)?\/admin\/me\/permissions$/.test(url.pathname)) return json(200, { sections: ['overview', 'directory', 'people', 'staff', 'accounts', 'audit', 'system'], owner: true, grantable: [] });
        const m = url.pathname.match(/^(?:\/api)?\/admin\/accounts(\/.*)?$/);
        if (m) {
          let body = {};
          try { body = req.postDataJSON() || {}; } catch { body = {}; }
          const out = mock.handle(req.method(), m[1] || '', Object.fromEntries(url.searchParams), body);
          return json(out.status, out.body);
        }
        if (/^(\/api)?\/admin\//.test(url.pathname)) return json(200, {});
        return r.continue();
      });
      await ctx.addInitScript(([api, me]) => {
        window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
        localStorage.setItem('descall_language', 'tr');
        localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
        localStorage.setItem('descall_token', 'e2e.fake.token');
        localStorage.setItem('descall_user', JSON.stringify(me));
      }, [base, mockBackend.ME]);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e.message || e)));
      const shot = async (name) => { await page.waitForTimeout(350); await page.screenshot({ path: path.join(OUT, `${name}-${vp.name}.png`), fullPage: false }); };
      const step = async (label, fn) => {
        try { await fn(); } catch (err) {
          fails.push(`${vp.name} ${label}: ${String(err.message || err).split('\n')[0]}`);
          await page.screenshot({ path: path.join(OUT, `fail-${label}-${vp.name}.png`) }).catch(() => {});
        }
      };
      const stepUp = async () => {
        const code = page.locator('input.tfa-code');
        if (await code.waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false)) {
          await code.fill('123456');
          await page.keyboard.press('Enter');
          await code.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
        }
      };
      const pick = async (name) => {
        await page.locator('[data-testid="acm-row"]', { hasText: name }).first().click();
        await page.locator('[data-testid="acm-detail"] h2', { hasText: name }).waitFor({ timeout: 8000 });
      };
      const scrollTo = async (sel) => page.locator(sel).first().scrollIntoViewIfNeeded();

      await step('open', async () => {
        await page.goto(`${base}/admin/panel`, { waitUntil: 'load' });
        await page.locator('.adm').first().waitFor({ timeout: 30000 });
        const menuBtn = page.locator('.adm-topbar .adm-icon-btn').first();
        if (await menuBtn.isVisible().catch(() => false)) await menuBtn.click();
        await page.locator('.adm-nav-item[data-tab="accounts"]:visible').first().click({ timeout: 10000 });
        await page.locator('[data-testid="admin-accounts"]').waitFor({ timeout: 15000 });
        await page.locator('[data-testid="acm-row"]').first().waitFor({ timeout: 8000 });
        await shot('01-liste');
      });
      await step('member-random', async () => {
        await pick('Mert Kaya');
        await shot('02-uye');
        await page.locator('[data-testid="acm-temp-create"]').click();
        await page.locator('[data-testid="acm-temp-confirm"]').click();
        await stepUp();
        await page.locator('[data-testid="acm-temp-result"]').waitFor({ timeout: 8000 });
        await scrollTo('[data-testid="acm-temp-result"]');
        await shot('03-rastgele-gecici-sifre');
      });
      await step('member-own', async () => {
        await page.locator('[data-testid="acm-mode-own"]').click();
        await page.locator('[data-testid="acm-own-input"]').fill('kisa');
        await shot('04-kendi-sifren-kisa');
        await page.locator('[data-testid="acm-own-input"]').fill('Mert-2026!');
        await page.locator('[data-testid="acm-temp-create"]').click();
        await page.locator('[data-testid="acm-temp-confirm"]').click();
        await stepUp();
        await page.locator('[data-testid="acm-temp-result"]', { hasText: 'Mert-2026!' }).waitFor({ timeout: 8000 });
        await scrollTo('[data-testid="acm-temp-result"]');
        await shot('05-kendi-yazdigin-sifre');
      });
      await step('admin', async () => {
        await pick('Emre Yıldız');
        await page.locator('[data-testid="acm-2fa"]').click();
        await shot('06-yonetici-2fa-onay');
        await page.locator('[data-testid="acm-2fa-confirm"]').click();
        await stepUp();
        await page.locator('[data-testid="acm-no2fa"]').waitFor({ timeout: 8000 });
        await page.locator('[data-testid="acm-revoke"]').click();
        await page.locator('[data-testid="acm-revoke-confirm"]').click();
        await stepUp();
        await page.waitForTimeout(500);
        await shot('07-yonetici-sonra');
      });
      await step('self', async () => {
        await page.locator('[data-testid="acm-search"]').fill('admin');
        await pick('Demir');
        await shot('08-kendi-hesabin');
        await page.locator('[data-testid="acm-cur"]').fill('yanlis');
        await page.locator('[data-testid="acm-next"]').fill('yeni-sifre-1');
        await page.locator('.acm-temp input[type=password]').nth(2).fill('yeni-sifre-1');
        await page.locator('[data-testid="acm-own-save"]').click();
        await stepUp();
        await page.locator('.acm-temp .acm-err[role=alert]').waitFor({ timeout: 8000 });
        await shot('09-kendi-sifre-yanlis');
        await page.locator('[data-testid="acm-cur"]').fill('eski-sifre');
        await page.locator('[data-testid="acm-own-save"]').click();
        await page.locator('[data-testid="acm-own-save"]', { hasText: 'Şifre değişti' }).waitFor({ timeout: 8000 });
        await shot('10-kendi-sifre-degisti');
      });
      await step('filter', async () => {
        await page.locator('[data-testid="acm-search"]').fill('');
        await page.locator('.acm-filter.is-admins').click();
        await page.waitForTimeout(300);
        await page.locator('.acm-list').scrollIntoViewIfNeeded();
        await shot('11-filtre-yoneticiler');
      });
      if (errors.length) fails.push(`${vp.name} page errors: ${errors.slice(0, 3).join(' | ')}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    await srv.close?.();
  }
  if (fails.length) { console.error('[acm-capture] FAIL\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('[acm-capture] OK', OUT);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
