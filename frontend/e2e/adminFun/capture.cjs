'use strict';

/**
 * Eğlence Köşesi (Yönetici Paneli › Genel Bakış tab) evidence + smoke run (dev / e2e only).
 * Serves a build against the local mock backend (e2e/perf/mockBackend.cjs). /admin/overview/fun
 * is answered with the REAL backend composer (backend/lib/adminFun) over synthetic rows (the
 * heatmap shape is the 4-week user_activity_hours shape from analysis 14, names are made up),
 * so a shape change on either side breaks this run. Desktop 1440x900 + iPhone 393x852, dark.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:6610 VITE_SOCKET_URL=http://127.0.0.1:6610 npx vite build --outDir /dev/shm/afun-dist
 *   node e2e/adminFun/capture.cjs --dist=/dev/shm/afun-dist --out=<dir> [--port=6610]
 *   (PLAYWRIGHT_CORE=<playwright-core dir> CHROME_PATH=<chromium> when playwright is not installed)
 */

const fs = require('fs');
const path = require('path');
const mockBackend = require('../perf/mockBackend.cjs');
const M = require('../../backend/lib/adminFun/model');
const { compose } = require('../../backend/lib/adminFun/compose');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright');
const DIST = path.resolve(args.dist || path.join(__dirname, '../../dist-e2e'));
const OUT = path.resolve(args.out || path.join(__dirname, '../../../.shots/admin-fun'));
const PORT = Number(args.port || 6610);

// 4-week totals per weekday (Mon..Sun) x hour from analysis 14 (user_activity_hours, 28 Nov - 17 Dec).
const HEAT = [
  [71, 60, 31, 19, 19, 19, 14, 14, 15, 16, 17, 21, 25, 26, 36, 33, 44, 48, 63, 76, 83, 97, 86, 90],
  [74, 60, 36, 25, 18, 13, 7, 9, 12, 12, 12, 20, 21, 30, 35, 37, 44, 47, 62, 81, 88, 87, 103, 98],
  [82, 50, 35, 27, 21, 21, 17, 16, 17, 18, 18, 19, 18, 31, 33, 38, 37, 43, 45, 75, 85, 89, 98, 86],
  [91, 72, 43, 26, 31, 21, 22, 14, 22, 27, 19, 15, 21, 29, 27, 30, 38, 45, 65, 79, 88, 109, 105, 100],
  [97, 47, 24, 19, 12, 6, 7, 11, 12, 13, 9, 14, 13, 20, 24, 24, 27, 26, 37, 46, 62, 78, 101, 92],
  [84, 53, 0, 1, 1, 0, 0, 0, 0, 0, 7, 16, 13, 33, 32, 37, 45, 57, 55, 71, 89, 95, 119, 124],
  [112, 47, 36, 33, 28, 19, 20, 9, 7, 8, 15, 15, 29, 54, 64, 56, 69, 75, 73, 80, 72, 91, 101, 111],
];

function payload({ owner, names, goal = 50, now = Date.now() }) {
  const today = M.istDay(now);
  const todayStart = M.istDayStart(today);
  const yStart = M.istDayStart(M.addDays(today, -1));
  const sinceMidnight = Math.max(3600000, now - todayStart);
  // today: 31 sign-ups spread over the day so far; yesterday 27 (22 before this time)
  const recent = [];
  for (let i = 0; i < 31; i += 1) recent.push({ id: `n${i}`, created_at: new Date(todayStart + Math.round(((i + 1) / 32) * sinceMidnight)).toISOString(), signup_source_group: i % 3 === 0 ? 'invite' : 'search', signup_country: i % 7 === 0 ? 'DE' : i % 11 === 0 ? 'AZ' : 'TR' });
  for (let i = 0; i < 22; i += 1) recent.push({ id: `y${i}`, created_at: new Date(yStart + Math.round(((i + 1) / 23) * sinceMidnight)).toISOString() });
  for (let i = 0; i < 5; i += 1) recent.push({ id: `z${i}`, created_at: new Date(yStart + sinceMidnight + (i + 1) * 600000).toISOString() });
  // history: 1462 accounts, record 65 on 17 Nov
  const users = [];
  for (let i = 0; i < 65; i += 1) users.push({ created_at: `2026-11-17T${String(8 + (i % 12)).padStart(2, '0')}:00:00Z` });
  for (let d = 1; d <= 60; d += 1) for (let i = 0; i < 22; i += 1) users.push({ created_at: new Date(now - d * 86400000 - i * 2400000).toISOString() });
  const history = M.signupHistory(users.concat(recent), { now });
  // heatmap rows: HEAT / 4 per week, the 4 full weeks before today
  const hours = [];
  for (let w = 1; w <= 4; w += 1) {
    for (let back = 1; back <= 7; back += 1) {
      const day = M.addDays(today, -(back + (w - 1) * 7));
      const dow = M.weekdayOf(day);
      HEAT[dow].forEach((total, h) => { for (let k = 0; k < Math.round(total / 4); k += 1) hours.push({ day, hour: h }); });
    }
  }
  const nowHour = M.istHour(now);
  for (let k = 0; k < Math.round((HEAT[M.weekdayOf(today)][nowHour] / 4) * 0.9); k += 1) hours.push({ day: today, hour: nowHour });
  const heat = M.heatmap(hours, { now });
  const S = (a, b, count, last, extra = {}) => ({ user_a: a, user_b: b, count, best: count, last_day: last, ...extra });
  const y = M.addDays(today, -1);
  const rows = [S('p1', 'p2', 10, today, { best: 14 }), S('p3', 'p4', 9, y), S('p5', 'p6', 8, today), S('p7', 'p8', 7, y), S('p9', 'p10', 7, today, { best: 9 })];
  for (let i = 0; i < 115; i += 1) rows.push(S(`q${i}`, `r${i}`, 1 + (i % 5), i % 10 === 0 ? y : today, i < 6 ? { started_on: today } : {}));
  for (let i = 0; i < 4; i += 1) rows.push(S(`b${i}`, `c${i}`, 0, M.addDays(today, -2), { broken_count: 3 }));
  const league = M.streakLeague(rows, { now });
  const people = Object.fromEntries([['p1', 'Ece'], ['p2', 'Mert'], ['p3', 'Zeynep'], ['p4', 'Kaan'], ['p5', 'Elif'], ['p6', 'Burak'], ['p7', 'Deniz'], ['p8', 'Selin'], ['p9', 'Arda'], ['p10', 'Cem']].map(([id, n]) => [id, { username: n.toLowerCase(), display_name: n }]));
  const fast = {
    at: now, recent, league, people, friends: new Set(['n1', 'n2', 'n3', 'n5', 'n8']),
    stories: { day: 4, views: 37 },
    market: { week: 3, today: 0, last: { at: new Date(now - 26 * 3600000).toISOString(), item: { name: 'Jellyfish', names: { tr: 'Denizanası', en: 'Jellyfish' } } } },
    race: { month: '2026-12', pcHours: 159, nodes: 2, render: 21, pc: 11 },
  };
  const slow = {
    at: now, history: { ...history, perDay: undefined }, heat,
    records: { peakOnline: { n: 57, day: '2026-11-24' }, longestCallSec: 53922 },
    coins: { in: 4868, out: 1370, net: 3498, topReason: 'message_activity' },
    badges: { week: 32, kinds: 5, top: { id: 'yil1', name: '1. yıl', n: 18 } },
    timeMachine: { now: 1462, ago30: 905, ago7: 1320 },
  };
  return compose({ fast, slow, goal, canNames: names, isOwner: owner, now });
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  mockBackend.ME.is_admin = true;
  mockBackend.ME.username = 'admin';
  const srv = await mockBackend.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  const launch = { args: ['--no-sandbox'] };
  if (process.env.CHROME_PATH) launch.executablePath = process.env.CHROME_PATH;
  const browser = await pw.chromium.launch(launch);
  const fails = [];
  const checks = [];
  try {
    for (const vp of [
      { name: 'desktop', viewport: { width: 1440, height: 900 }, scale: 2, mobile: false },
      { name: 'iphone', viewport: { width: 393, height: 852 }, scale: 3, mobile: true },
    ]) {
      let owner = true;
      let goal = 50;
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
        if (/^(\/api)?\/admin\/me\/permissions$/.test(url.pathname)) return json(200, { sections: owner ? ['overview', 'directory', 'people', 'signupStats', 'audit', 'system'] : ['overview'], owner, grantable: [] });
        if (/^(\/api)?\/admin\/overview\/fun\/goal$/.test(url.pathname) && req.method() === 'PUT') {
          let body = {};
          try { body = req.postDataJSON() || {}; } catch { body = {}; }
          if (!owner) return json(403, { error: 'Only the owner account can change the goal.', code: 'OWNER_ONLY' });
          goal = Number(body.goal) || goal;
          return json(200, { ok: true, goal });
        }
        if (/^(\/api)?\/admin\/overview\/fun$/.test(url.pathname)) {
          return json(200, payload({ owner, names: owner, goal }));
        }
        if (/^(\/api)?\/admin\/overview$/.test(url.pathname)) {
          return json(200, { generatedAt: new Date().toISOString(), health: { level: 'ok', alerts: [] }, live: { connected: 31, visible: 27, invisible: 4, statusCounts: { online: 22, idle: 6, dnd: 3 }, people: [] }, product: { signupsToday: 31, sparkline: [20, 25, 31, 27, 22, 40, 31], newFeedback: 2, feedbackInProgress: 1 }, safety: { openReports: 1, uniqueTargets: 1, bans: 4, timeouts: 1 }, system: { uptime: { seconds: 500000 }, rssMb: 210 }, newlyJoined: [], recentlyActive: [], recentAudit: [] });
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
      const shot = async (name, opts = {}) => { await page.waitForTimeout(450); await page.screenshot({ path: path.join(OUT, `${name}-${vp.name}.png`), fullPage: false, ...opts }); };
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

      await step('open', async () => {
        await page.goto(`${base}/admin/panel`, { waitUntil: 'load' });
        await page.locator('.adm').first().waitFor({ timeout: 30000 });
        await page.locator('[data-testid="aov-tab-fun"]').waitFor({ timeout: 15000 });
        const isNew = await page.locator('[data-testid="aov-tab-fun"] .aov-tab-new').count();
        checks.push(`${vp.name}: "Yeni" pill before first open = ${isNew === 1}`);
        await page.locator('[data-testid="aov-tab-fun"]').click();
        await page.locator('[data-testid="afun-thermo"] .afun-big').waitFor({ timeout: 15000 });
        await page.waitForTimeout(1800); // fill + one confetti burst
        const cells = await page.locator('.afun-hm i[role="gridcell"]').count();
        const now = await page.locator('.afun-hm i.is-now').count();
        const rows = await page.locator('[data-testid="afun-streak-row"]').count();
        const minis = await page.locator('[data-testid="afun-mini"]').count();
        checks.push(`${vp.name}: heat cells ${cells} (168), now cell ${now} (1), streak rows ${rows} (5), small cards ${minis} (12 owner)`);
        if (cells !== 168 || now !== 1 || rows !== 5 || minis !== 12) throw new Error('fun corner content mismatch');
        await shot('01-eglence-kosesi');
      });

      if (vp.mobile) {
        await step('phone-scroll', async () => {
          const top = (sel) => page.locator(sel).first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
          await top('[data-testid="afun-heat"]');
          await shot('02-nabiz');
          await top('[data-testid="afun-streaks"]');
          await shot('03-seri-ligi');
          await top('.afun-minis');
          await shot('04-kartlar');
        });
      } else {
        await step('full', async () => {
          await page.locator('.afun-minis').scrollIntoViewIfNeeded();
          await shot('02-kartlar');
        });
      }

      await step('goal-edit', async () => {
        await page.locator('[data-testid="afun-thermo"]').scrollIntoViewIfNeeded();
        await page.locator('[data-testid="afun-goal-edit"]').click();
        await page.locator('[data-testid="afun-goal-input"]').fill('60');
        await shot('05-hedef-duzenle');
        await page.locator('[data-testid="afun-goal-save"]').click();
        await stepUp();
        await page.locator('[data-testid="afun-thermo"] .afun-big small', { hasText: '60' }).waitFor({ timeout: 8000 });
        checks.push(`${vp.name}: goal saved -> thermometer shows / 60`);
      });

      await step('non-owner', async () => {
        owner = false;
        await page.reload({ waitUntil: 'load' });
        await page.locator('[data-testid="afun-thermo"] .afun-big').waitFor({ timeout: 15000 });
        await page.waitForFunction(() => !document.getElementById('boot-splash'), null, { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1200);
        const edit = await page.locator('[data-testid="afun-goal-edit"]').count();
        const masked = await page.locator('[data-testid="afun-streak-row"] .afun-names b', { hasText: 'Ece' }).count();
        const race = await page.locator('[data-card="race"]').count();
        const tabStays = await page.locator('[data-testid="aov-tab-fun"][aria-selected="true"]').count();
        checks.push(`${vp.name}: non-owner edit button ${edit} (0), names shown ${masked} (0), race card ${race} (0), fun tab remembered ${tabStays} (1)`);
        if (edit || masked || race || !tabStays) throw new Error('non-owner gates wrong');
        await page.locator('[data-testid="afun-streaks"]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
        await shot('06-yetkisiz-seri-ligi');
      });

      if (errors.length) fails.push(`${vp.name} page errors: ${errors.join(' | ')}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(checks.join('\n'));
  if (fails.length) {
    console.error(`FAIL\n${fails.join('\n')}`);
    process.exit(1);
  }
  console.log(`adminFun capture ok -> ${OUT}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
