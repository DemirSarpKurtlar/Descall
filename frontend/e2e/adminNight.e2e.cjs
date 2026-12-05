'use strict';

/**
 * Yönetici Paneli night bug hunt (Dec 2026): real-browser checks for the fixes, against the
 * local mock backend (e2e/perf/mockBackend.cjs). No real data, nothing leaves the machine.
 *
 *  1. Kullanıcı dosyası: switching from account A to account B while A's summary is still
 *     loading showed A's dossier (and its ban / timeout buttons acted on A) under B's selection.
 *  2. Raporlar: handled reports printed the raw server state ("actioned", "dismissed").
 *  3. İşlem kaydı: a failed /audit/summary left the five KPI tiles shimmering for good.
 *  4. Sunucu inceleme: a failed list kept the KPI skeletons and said "no servers found".
 *  5. Phone (390 px, touch): no "Ctrl K" hint in İşlem kaydı and Oyunlar / Kredi.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5363 VITE_SOCKET_URL=http://127.0.0.1:5363 npx vite build --outDir dist-e2e
 *   node e2e/adminNight.e2e.cjs [--dist=dist-e2e] [--out=/tmp/admin-night]
 */

const fs = require('fs');
const path = require('path');
const mockBackend = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
function loadPlaywright() {
  for (const id of [process.env.PLAYWRIGHT_MODULE, 'playwright', 'playwright-core', '/opt/node22/lib/node_modules/playwright'].filter(Boolean)) {
    try { return require(id); } catch { /* next */ }
  }
  throw new Error('playwright not found (set PLAYWRIGHT_MODULE)');
}
const pw = loadPlaywright();
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = args.out ? path.resolve(args.out) : null;
const PORT = Number(args.port || 5363);

const A = { id: 'night-user-a', username: 'ayse_a', displayName: 'Ayşe Alpha' };
const B = { id: 'night-user-b', username: 'burak_b', displayName: 'Burak Beta' };
const dossierOf = (u) => ({
  identity: { id: u.id, username: u.username, displayName: u.displayName, presence: { status: 'offline' }, accountAgeDays: 40 },
  stats: {}, risk: { score: 0, level: 'low', reasons: [] }, moderation: {}, reports: { against: [], openCount: 0 }, notes: { ready: true, latest: [] },
});
const REPORT_GROUP = {
  targetId: B.id, targetUsername: B.username, targetDisplayName: B.displayName, openCount: 0, totalCount: 2,
  reports: [
    { id: 'r-1', status: 'actioned', reporterUsername: 'mert', reasonLabel: 'Spam', createdAt: new Date().toISOString() },
    { id: 'r-2', status: 'dismissed', reporterUsername: 'elif', reasonLabel: 'Spam', createdAt: new Date().toISOString() },
  ],
};
const OPEN_GROUP = {
  targetId: 'night-user-c', targetUsername: 'can_c', targetDisplayName: 'Can Charlie', openCount: 1, totalCount: 1,
  reports: [{ id: 'r-3', status: 'open', reporterUsername: 'deniz', reasonLabel: 'Spam', createdAt: new Date().toISOString() }],
};

function extraApi(p, method, q) {
  if (/\/admin\/people\/search$/.test(p)) {
    const s = String(q.get('q') || '').toLowerCase();
    return { users: [A, B].filter((u) => u.username.includes(s) || u.displayName.toLowerCase().includes(s)) };
  }
  const m = p.match(/\/admin\/people\/([^/]+)\/dossier$/);
  if (m) return dossierOf(m[1] === A.id ? A : B);
  if (/\/admin\/people\/[^/]+\/(dossier\/\w+|notes)$/.test(p)) return { items: [], notes: [], ready: true };
  if (/\/admin\/reports$/.test(p)) return { groups: q.get('status') === 'open' ? [OPEN_GROUP] : [REPORT_GROUP], openCount: 1 };
  return undefined;
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  mockBackend.ME.is_admin = true;
  mockBackend.ME.username = 'admin';
  const srv = await mockBackend.start({ dist: DIST, port: PORT, extraApi });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch();
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };
  const shot = async (page, name) => { if (OUT) await page.screenshot({ path: path.join(OUT, `${name}.png`) }); };

  const openPanel = async (vp) => {
    const ctx = await browser.newContext({ viewport: vp.viewport, deviceScaleFactor: 1, isMobile: vp.mobile, hasTouch: vp.mobile, locale: 'tr-TR', colorScheme: 'dark' });
    await ctx.addInitScript(([api, me]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
    }, [base, mockBackend.ME]);
    // A's dossier answers late; the audit summary and the server review list fail.
    await ctx.route(/\/admin\/people\/night-user-a\/dossier$/, async (r) => { await new Promise((res) => setTimeout(res, 1800)); r.continue(); });
    await ctx.route(/\/admin\/audit\/summary/, (r) => r.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: 'nope' }) }));
    await ctx.route(/\/admin\/server-review\/servers/, (r) => r.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: 'nope' }) }));
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    await page.goto(`${base}/admin/panel`, { waitUntil: 'load' });
    await page.locator('.adm').first().waitFor({ timeout: 30000 });
    const open = async (id) => {
      const menuBtn = page.locator('.adm-topbar .adm-icon-btn').first();
      if (await menuBtn.isVisible().catch(() => false)) await menuBtn.click();
      await page.locator(`.adm-nav-item[data-tab="${id}"]:visible`).first().click({ timeout: 10000 });
      await page.waitForTimeout(900);
    };
    return { ctx, page, open, errors };
  };

  try {
    // ---- desktop 1440x900
    const d = await openPanel({ viewport: { width: 1440, height: 900 }, mobile: false });
    // 1. dossier race
    await d.open('people');
    const search = d.page.locator('.dsr-search input');
    await search.fill('ayse');
    await d.page.locator('.dsr-hit', { hasText: A.displayName }).first().click();
    await d.page.waitForTimeout(150);
    await search.fill('burak');
    await d.page.locator('.dsr-hit', { hasText: B.displayName }).first().click();
    await d.page.locator('[data-testid="dsr-hero"]').waitFor({ timeout: 8000 });
    await d.page.waitForTimeout(2600); // A's late answer has arrived by now
    const hero = await d.page.locator('[data-testid="dsr-hero"]').innerText();
    check(hero.includes(B.displayName) && !hero.includes(A.displayName), `dossier shows the selected account (B), hero="${hero.split('\n').slice(0, 2).join(' / ')}"`);
    await shot(d.page, 'desktop-dossier-race');

    // 2. report states
    await d.open('reports');
    await d.page.locator('.report-actions .dossier-act').first().waitFor({ timeout: 8000 });
    // Reddet / Sustur / Yasakla / Dosyayı aç are real buttons, the avatar initials are not the grey count line.
    const look = await d.page.evaluate(() => {
      const btn = document.querySelector('.report-actions .dossier-act');
      const open = document.querySelector('.report-group header .dossier-act');
      const letter = document.querySelector('.report-group-id .ui-avatar-letter');
      const cs = (el) => (el ? getComputedStyle(el) : null);
      return {
        btnPad: cs(btn)?.paddingLeft, btnBg: cs(btn)?.backgroundColor, btnH: btn?.getBoundingClientRect().height,
        openBg: cs(open)?.backgroundColor, letterColor: cs(letter)?.color, letterDisplay: cs(letter)?.display,
      };
    });
    check(look.btnPad !== '0px' && look.btnBg !== 'rgba(0, 0, 0, 0)' && look.btnH >= 28 && look.openBg !== 'rgba(0, 0, 0, 0)', `report buttons are styled (${JSON.stringify(look)})`);
    check(look.letterColor !== 'rgba(244, 246, 251, 0.55)' && look.letterDisplay !== 'block', 'report avatar initials keep the avatar style');
    await shot(d.page, 'desktop-reports-open');
    await d.page.locator('.mod-panel-tab', { hasText: 'Tümü' }).click();
    await d.page.locator('.report-group').first().waitFor({ timeout: 8000 });
    const states = await d.page.locator('.report-group .st').allTextContents();
    check(states.length === 2 && states.join('|') === 'İşlendi|Reddedildi', `report states are translated (${states.join('|')})`);
    await shot(d.page, 'desktop-reports-states');

    // 3. audit summary failure
    await d.open('audit');
    await d.page.waitForTimeout(800);
    const busyTiles = await d.page.locator('.alg-kpis[aria-busy="true"]').count();
    const errText = await d.page.locator('.alg-kpis-err').innerText().catch(() => '');
    check(busyTiles === 0 && /Özet yüklenemedi/.test(errText), `audit KPI row reports a failed summary (busy=${busyTiles}, "${errText.replace(/\n/g, ' ')}")`);
    await shot(d.page, 'desktop-audit-summary-failed');

    // 4. server review list failure
    await d.open('serverReview');
    await d.page.waitForTimeout(600);
    const skel = await d.page.locator('.asr-kpis .asr-skel').count();
    const empty = await d.page.locator('.asr-list-pane .asr-empty').count();
    const err = await d.page.locator('.asr-err').count();
    check(skel === 0 && empty === 0 && err === 1, `server review failure: no endless skeleton / no "not found" (skel=${skel}, empty=${empty}, err=${err})`);
    await shot(d.page, 'desktop-server-review-failed');
    check(!d.errors.length, `desktop: no page errors (${d.errors.join(' | ')})`);
    await d.ctx.close();

    // ---- phone 390x844, touch
    const p = await openPanel({ viewport: { width: 390, height: 844 }, mobile: true });
    await p.open('audit');
    const auditKbd = await p.page.locator('.alg-kbd').isVisible().catch(() => false);
    check(!auditKbd, 'phone: no Ctrl K hint in İşlem kaydı');
    await shot(p.page, 'phone-audit');
    await p.open('casino');
    const gamesKbd = await p.page.locator('.agm-search kbd').isVisible().catch(() => false);
    check(!gamesKbd, 'phone: no Ctrl K hint in Oyunlar / Kredi');
    await shot(p.page, 'phone-games');
    check(!p.errors.length, `phone: no page errors (${p.errors.join(' | ')})`);
    await p.ctx.close();
  } finally {
    await browser.close();
    srv.close();
  }
  if (fails.length) {
    console.error(`adminNight.e2e: ${fails.length} failed`);
    process.exit(1);
  }
  console.log('adminNight.e2e: ok');
}

main().catch((e) => { console.error(e); process.exit(1); });
