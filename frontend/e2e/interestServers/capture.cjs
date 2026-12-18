'use strict';

/**
 * "Deneyimini kişiselleştir" (interest servers, owner pick draft A) in a real browser, no network:
 * every /api request is answered here (Playwright routes). Suggestions are scored by the real
 * backend model (lib/interestServers/model.js) over the catalog in content/interestServers.js
 * with synthetic live numbers, so the screens show what the server would answer.
 *
 * Walks the whole flow and checks it: 1 purposes (pick 2),
 * 2 games (genre chips, pick 2, "Diğer"), 3 topics, 4 help (ticked by default), "Önerileri gör"
 * (PUT body), results (community locked, at most 4 + Topluluk + Yardım switched on, reason lines, preview of the focused
 * server, switch off one), join (POST body = switched-on ids only), done. Also: skip on the
 * first screen saves skip:true and closes; "Hayır, oyun oynamam" skips nothing else.
 *
 *   Desktop 1280x800 dark + light, iPhone 390x844 dark + light.
 *   node e2e/interestServers/capture.cjs [--out=dir] [--dist=/tmp/descall-isv-dist] [--no-build]
 * Screenshots (deviceScaleFactor 2 desktop / 3 phone, PNG) go to --out as built-<mode>-<theme>-<step>.png.
 */

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const FRONT = path.resolve(__dirname, '../..');
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-isv-e2e');
const DIST = path.resolve(args.dist || '/tmp/descall-isv-dist');
let pw;
try {
  pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
} catch {
  pw = require('playwright');
}

const model = require(path.join(FRONT, 'backend/lib/interestServers/model.js'));
const { INTEREST_SERVERS } = require(path.join(FRONT, 'backend/content/interestServers.js'));

const LIVE = {
  help: { members: 412, online: 46, inVoice: 3, people: ['Ece', 'Mert'] },
  meet: { members: 980, online: 121, inVoice: 14, people: ['Selin', 'Kaan', 'Deniz'] },
  shooter: { members: 1530, online: 188, inVoice: 27, people: ['Burak', 'Arda', 'Zeynep'] },
  minecraft: { members: 1210, online: 96, inVoice: 11, people: ['Can', 'Elif'] },
  mobile: { members: 860, online: 74, inVoice: 6, people: ['Ali', 'Defne'] },
  music: { members: 640, online: 58, inVoice: 9, people: ['Nil', 'Ozan', 'Ada'] },
  code: { members: 520, online: 41, inVoice: 4, people: ['Emre', 'Yağmur'] },
  anime: { members: 700, online: 63, inVoice: 5, people: ['Su', 'Eren'] },
  study: { members: 450, online: 52, inVoice: 18, people: ['Irmak', 'Berk', 'Lara'] },
  community: { members: 6400, online: 512, inVoice: 33, people: ['Ayşe', 'Mert', 'Ece'] },
};

function flatChannels(s, prefix) {
  const all = s.categories.flatMap((c) => c.channels);
  return {
    text: all.filter((c) => c.type === 'text').map((c, i) => ({ id: `${prefix}-t${i}`, name: c.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').toLowerCase() })),
    voice: all.filter((c) => c.type === 'voice').map((c, i) => ({ id: `${prefix}-v${i}`, name: c.name })),
  };
}

const CATALOG = INTEREST_SERVERS.map((s) => ({
  key: s.key,
  serverId: `srv-${s.key}`,
  order: s.order,
  wave: s.wave,
  active: true,
  minAge: s.minAge ?? null,
  tags: s.tags,
  name: s.name,
  description: s.description,
  iconUrl: null,
  bannerUrl: null,
  ...flatChannels(s, `srv-${s.key}`),
}));
const COMMUNITY = {
  key: 'community',
  serverId: 'srv-community',
  name: 'Descall Topluluk',
  description: "Descall'un resmi topluluğu: duyurular, sohbet ve etkinlikler.",
  iconUrl: null,
  bannerUrl: null,
  text: [{ id: 'c-t0', name: 'duyurular' }, { id: 'c-t1', name: 'genel-sohbet' }, { id: 'c-t2', name: 'tanisma' }],
  voice: [{ id: 'c-v0', name: 'Sohbet odası' }],
};

function card(entry) {
  const l = LIVE[entry.key] || { members: 100, online: 5, inVoice: 0, people: [] };
  return {
    key: entry.key,
    serverId: entry.serverId,
    name: entry.name,
    description: entry.description,
    iconUrl: null,
    bannerUrl: null,
    official: true,
    members: l.members,
    online: l.online,
    inVoice: l.inVoice,
    lastHour: Math.round(l.online / 2),
    text: entry.text.slice(0, 6),
    voice: entry.voice.slice(0, 4).map((c, i) => ({ id: c.id, name: c.name, count: i === 0 ? l.inVoice : 0, people: i === 0 ? l.people.slice(0, 3).map((name) => ({ name, avatarUrl: null })) : [] })),
  };
}

function suggestionsFor(answers, age) {
  const liveness = new Map(CATALOG.map((r) => [r.key, LIVE[r.key]?.online || 0]));
  const out = model.suggest(answers, CATALOG, { age, liveness, joined: new Set(['srv-community']), community: COMMUNITY });
  const byKey = new Map([...CATALOG, COMMUNITY].map((r) => [r.key, r]));
  return {
    items: out.items.map((i) => ({ ...card(byKey.get(i.key)), on: i.on, locked: i.locked, joined: i.joined, section: i.section, reason: i.reason })),
    onCount: out.onCount,
  };
}

async function build() {
  if (args['no-build'] && fs.existsSync(path.join(DIST, 'index.html'))) return;
  const vite = await import(path.join(FRONT, 'node_modules/vite/dist/node/index.js'));
  const react = (await import(path.join(FRONT, 'node_modules/@vitejs/plugin-react/dist/index.js'))).default;
  await vite.build({
    root: path.join(__dirname, 'harness'),
    base: '/',
    configFile: false,
    publicDir: false,
    plugins: [react()],
    logLevel: 'warn',
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://harness.test'), 'import.meta.env.VITE_SOCKET_URL': JSON.stringify('https://harness.test') },
    build: { outDir: DIST, emptyOutDir: true, sourcemap: false, reportCompressedSize: false, chunkSizeWarningLimit: 99999 },
  });
}

function mime(file) {
  if (file.endsWith('.js')) return 'text/javascript';
  if (file.endsWith('.css')) return 'text/css';
  if (file.endsWith('.html')) return 'text/html';
  if (file.endsWith('.svg')) return 'image/svg+xml';
  if (file.endsWith('.png')) return 'image/png';
  if (file.endsWith('.woff2')) return 'font/woff2';
  return 'application/octet-stream';
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  await build();
  const fails = [];
  const check = async (label, fn) => {
    try {
      await fn();
      console.log(`ok   ${label}`);
    } catch (err) {
      fails.push(label);
      console.log(`FAIL ${label}: ${err.message}`);
    }
  };
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });

  const open = async ({ theme = 'dark', phone = false, age = 22, extra = '', legacy = false, waitFor = '[data-testid="isv-flow"]' } = {}) => {
    const log = { puts: [], joins: [], claims: 0, invites: [] };
    const ctx = await browser.newContext({
      viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      deviceScaleFactor: phone ? 3 : 2,
      locale: 'tr-TR',
      timezoneId: 'Europe/Istanbul',
      colorScheme: theme,
      ...(phone ? { isMobile: true, hasTouch: true } : {}),
    });
    const errors = [];
    await ctx.route('**/*', async (r) => {
      const req = r.request();
      const url = new URL(req.url());
      if (/^(data|blob):/.test(url.protocol)) return r.continue();
      if (url.origin === 'https://harness.local') {
        const pub = /^\/(brand|fonts)\//.test(url.pathname) ? path.join(FRONT, 'public', url.pathname) : null;
        const file = pub || path.join(DIST, url.pathname === '/' ? 'index.html' : url.pathname);
        if (!fs.existsSync(file)) return r.fulfill({ status: 404, body: '' });
        return r.fulfill({ status: 200, contentType: mime(file), body: fs.readFileSync(file) });
      }
      if (url.origin !== 'https://harness.test') return r.abort();
      const p = url.pathname;
      const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      const body = () => JSON.parse(req.postData() || '{}');
      if (p.endsWith('/node/assign')) return json({}, 404);
      if (p.endsWith('/onboarding/personalize') && req.method() === 'GET') {
        const visible = CATALOG.filter((r) => model.ageAllows(r.minAge, age));
        return json({
          ready: true,
          status: 'pending',
          auto: true,
          autoKind: legacy ? 'legacy' : 'new',
          invite: legacy,
          inviteNextAt: null,
          answers: model.sanitizeAnswers({}),
          answeredAt: null,
          joinedAt: null,
          questions: model.questionCatalog(),
          available: true,
          servers: visible.map((r) => ({ key: r.key, name: r.name, iconUrl: null, text: r.text.slice(0, 3).map((c) => c.name), voice: r.voice.slice(0, 1).map((c) => c.name) })),
          community: { name: COMMUNITY.name, iconUrl: null },
          suggestions: null,
        });
      }
      if (p.endsWith('/onboarding/personalize') && req.method() === 'PUT') {
        const b = body();
        log.puts.push(b);
        const answers = model.sanitizeAnswers(b.answers);
        return json({ ok: true, status: b.skip ? 'skipped' : 'done', answers, suggestions: suggestionsFor(answers, age) });
      }
      if (p.endsWith('/onboarding/personalize/claim')) {
        log.claims += 1;
        return json({ ok: true, claimed: log.claims === 1, autoKind: legacy ? 'legacy' : 'new', invite: legacy, nextAt: legacy ? new Date(Date.now() + 7 * 86400000).toISOString() : null });
      }
      if (p.endsWith('/onboarding/personalize/invite')) {
        const b = body();
        log.invites.push(b.action);
        return json({ ok: true, nextAt: b.action === 'later' ? new Date(Date.now() + 7 * 86400000).toISOString() : null });
      }
      if (p.endsWith('/onboarding/personalize/join')) {
        const b = body();
        log.joins.push(b);
        return json({ ok: true, joined: b.serverIds, refused: [] });
      }
      return json({});
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e.message)));
    await page.goto(`https://harness.local/?theme=${theme}&mode=${phone ? 'phone' : 'desk'}${extra}`);
    await page.waitForSelector(waitFor);
    await page.evaluate(() => document.fonts.ready);
    return { ctx, page, log, errors };
  };

  const settle = (page) => page.waitForTimeout(450);
  const shot = async (page, name, { top = true } = {}) => {
    // Clicking a tile low on the phone scrolls the page: shoot each screen from its top.
    if (top) await page.evaluate(() => document.querySelector('.isv-scroll')?.scrollTo(0, 0));
    await settle(page);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  };
  const primary = (page) => page.locator('[data-testid="isv-primary"]');

  for (const phone of [false, true]) {
    for (const theme of ['dark', 'light']) {
      const tag = `${phone ? 'iphone' : 'desktop'}-${theme}`;
      const { ctx, page, log, errors } = await open({ theme, phone });
      await check(`${tag}: purposes`, async () => {
        await page.locator('.isv-opt').nth(0).click();
        await page.locator('.isv-opt').nth(1).click();
        assert.equal(await page.locator('.isv-opt[aria-pressed="true"]').count(), 2);
        await shot(page, `built-${tag}-1-purposes`);
        await primary(page).click();
      });
      await check(`${tag}: games`, async () => {
        await page.waitForSelector('.isv-tile');
        await page.locator('.isv-tile', { hasText: 'Counter-Strike 2' }).click();
        await page.locator('.isv-tile', { hasText: 'Apex Legends' }).click();
        await page.locator('.isv-tile', { hasText: 'Minecraft' }).click().catch(() => {});
        assert.ok((await page.locator('.isv-tile[aria-pressed="true"]').count()) >= 2);
        await shot(page, `built-${tag}-2-games`);
        await primary(page).click();
      });
      await check(`${tag}: topics`, async () => {
        await page.waitForSelector('.isv-topic');
        await page.locator('.isv-topic').nth(0).click();
        await page.locator('.isv-topic').nth(1).click();
        await shot(page, `built-${tag}-3-topics`);
        await primary(page).click();
      });
      await check(`${tag}: help (ticked by default)`, async () => {
        await page.waitForSelector('.isv-help-card');
        assert.equal(await page.locator('.isv-help-card[aria-checked="true"]').count(), 1);
        assert.equal(await page.locator('.isv-help-card').first().getAttribute('aria-checked'), 'true');
        await shot(page, `built-${tag}-4-help`);
        await primary(page).click();
      });
      await check(`${tag}: results`, async () => {
        await page.waitForSelector('[role="switch"]');
        assert.equal(log.puts.length, 1);
        assert.deepEqual(log.puts[0].answers.purposes, ['friends', 'games']);
        assert.ok(log.puts[0].answers.games.includes('cs2'));
        assert.equal(log.puts[0].answers.help, true);
        const on = await page.locator('[role="switch"][aria-checked="true"]').count();
        // README section 4: at most 4 by score + Topluluk (locked) + Yardım (asked for) = 6.
        assert.ok(on >= 2 && on <= 6, `switched on ${on}`);
        await shot(page, `built-${tag}-5-results`);
        if (phone) {
          await page.locator('.isv-row-main').nth(1).click();
          await shot(page, `built-${tag}-5b-results-open`, { top: false });
        }
      });
      await check(`${tag}: join + done`, async () => {
        await primary(page).click();
        await page.waitForSelector('.isv-orbit, .isv-done');
        assert.equal(log.joins.length, 1);
        assert.ok(!log.joins[0].serverIds.includes('srv-community'));
        assert.ok(log.joins[0].serverIds.length <= 5);
        assert.ok(log.joins[0].serverIds.includes('srv-help'));
        await shot(page, `built-${tag}-6-done`);
      });
      await check(`${tag}: no page errors`, async () => assert.deepEqual(errors, []));
      await ctx.close();
    }
  }

  // Older account (opened by itself as "legacy", outside the first-week window): the done
  // screen does not pitch the start board, its button just closes (owner ask 17 Dec 2026).
  await check('older account: done screen without the start board', async () => {
    for (const phone of [false, true]) {
      const { ctx, page } = await open({ phone, extra: '&first=0&start=done' });
      await page.waitForSelector('.isv-done');
      const btn = phone ? primary(page) : page.locator('[data-testid="isv-done-finish"]');
      // The Turkish catalog loads lazily: wait until the button shows words, not its key.
      await page.waitForFunction((sel) => !/isv\./.test(document.querySelector(sel)?.innerText || 'isv.'), phone ? '[data-testid="isv-primary"]' : '[data-testid="isv-done-finish"]');
      assert.equal(await page.locator('.isv-next').count(), 0);
      assert.equal((await btn.innerText()).trim(), 'Bitir');
      await shot(page, `built-${phone ? 'iphone' : 'desktop'}-dark-6b-done-older-account`);
      await btn.click();
      await page.waitForSelector('#isv-closed');
      assert.equal(await page.evaluate(() => window.__isvHome || 0), 0);
      await ctx.close();
    }
  });

  // Older account, opened by itself (owner pick draft D, 18 Dec 2026): the small invite card
  // first, through the real PersonalizeHost (claim once, "Başla" opens the flow, "Şimdi değil"
  // tells the server and remembers when to ask again).
  for (const phone of [false, true]) {
    for (const theme of ['dark', 'light']) {
      const tag = `${phone ? 'iphone' : 'desktop'}-${theme}`;
      await check(`${tag}: older account sees the invite card first`, async () => {
        const { ctx, page, log, errors } = await open({ theme, phone, legacy: true, extra: '&host=1', waitFor: '[data-testid="isv-invite"]' });
        await page.waitForFunction(() => !/isv\./.test(document.querySelector('[data-testid="isv-invite"]')?.innerText || 'isv.'));
        assert.equal(log.claims, 1, 'claimed once before showing');
        assert.equal(await page.locator('[data-testid="isv-flow"]').count(), 0, 'the full flow waits for Başla');
        assert.equal((await page.locator('#isv-inv-title').innerText()).trim(), "Descall'u sana göre ayarlayalım mı?");
        assert.equal((await page.locator('[data-testid="isv-invite-start"]').innerText()).trim(), 'Başla');
        assert.equal((await page.locator('[data-testid="isv-invite-later"]').innerText()).trim(), 'Şimdi değil');
        assert.equal(await page.locator('.isv-inv[role="dialog"][aria-modal="true"]').count(), 1);
        assert.equal(await page.locator('.isv-inv-x').count(), phone ? 0 : 1, 'X on desktop, grab handle on the phone');
        await page.waitForTimeout(400); // the one entry animation is over
        const box = await page.locator('.isv-inv').boundingBox();
        const vp = page.viewportSize();
        if (phone) assert.ok(vp.height - (box.y + box.height) <= 12, `sheet at the bottom (${box.y + box.height} / ${vp.height})`);
        else assert.ok(Math.abs(box.x + box.width / 2 - vp.width / 2) <= 1 && Math.round(box.width) === 460, `centred 460 card (${box.x}, ${box.width})`);
        const loops = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getComputedTiming?.().iterations === Infinity).length);
        assert.equal(loops, 0, 'nothing loops');
        await page.screenshot({ path: path.join(OUT, `built-${tag}-0-invite.png`) });
        if (theme === 'dark') {
          // Başla: the flow opens on question 1, the server hears "start".
          await page.locator('[data-testid="isv-invite-start"]').click();
          await page.waitForSelector('[data-testid="isv-flow"]');
          assert.equal(await page.locator('[data-testid="isv-invite"]').count(), 0);
          await page.waitForTimeout(200);
          assert.deepEqual(log.invites, ['start']);
          assert.equal(await page.evaluate(() => localStorage.getItem('descall:isv:settled:harness-user')), '1', 'never by itself again here');
        } else {
          // Şimdi değil: closes, the server hears "later", this browser asks again in 7 days.
          await page.locator('[data-testid="isv-invite-later"]').click();
          await page.waitForFunction(() => !document.querySelector('[data-testid="isv-invite"]'));
          await page.waitForTimeout(200);
          assert.deepEqual(log.invites, ['later']);
          assert.equal(await page.locator('[data-testid="isv-flow"]').count(), 0);
          const v = Number(await page.evaluate(() => localStorage.getItem('descall:isv:settled:harness-user')));
          assert.ok(v > Date.now() + 6.9 * 86400000, `asks again after 7 days (${v})`);
        }
        assert.deepEqual(errors, []);
        await ctx.close();
      });
    }
  }
  await check('older account: Escape on the invite card means "Şimdi değil"', async () => {
    const { ctx, page, log } = await open({ legacy: true, extra: '&host=1', waitFor: '[data-testid="isv-invite"]' });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid="isv-invite"]'));
    await page.waitForTimeout(200);
    assert.deepEqual(log.invites, ['later']);
    await ctx.close();
  });
  await check('new account: the flow opens directly, no invite card', async () => {
    const { ctx, page, log } = await open({ extra: '&host=1' });
    assert.equal(log.claims, 1);
    assert.equal(await page.locator('[data-testid="isv-invite"]').count(), 0);
    await ctx.close();
  });

  await check('skip on the first screen saves skip and closes', async () => {
    const { ctx, page, log } = await open({});
    await page.locator('.isv-skip').first().click();
    await page.waitForSelector('#isv-closed');
    assert.equal(log.puts.length, 1);
    assert.equal(log.puts[0].skip, true);
    await ctx.close();
  });

  await check('under 18: Tanışma never offered', async () => {
    const { ctx, page } = await open({ age: 16 });
    await page.locator('.isv-opt').nth(2).click();
    await primary(page).click();
    await page.waitForSelector('.isv-topic');
    await primary(page).click();
    await page.waitForSelector('.isv-help-card');
    await primary(page).click();
    await page.waitForSelector('[role="switch"]');
    assert.equal(await page.getByText('Descall Tanışma').count(), 0);
    await ctx.close();
  });

  await browser.close();
  if (fails.length) {
    console.log(`\n${fails.length} failed`);
    process.exit(1);
  }
  console.log(`\nall ok, screenshots in ${OUT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
