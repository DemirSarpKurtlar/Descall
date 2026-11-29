'use strict';

/**
 * Browser voice stability e2e (28 Nov 2026). Chromium with fake media and a strict
 * autoplay policy (a real NotAllowedError until a user gesture).
 *
 * Part 1, lib harness (e2e/voiceStability/entry.js bundled with esbuild, real
 * RTCPeerConnection loopback, real <audio>, real getUserMedia):
 *   autoplay refusal -> blocked -> a click plays it; exact deviceId that is gone ->
 *   default; devicechange -> replaceTrack with no renegotiation; capture end seen;
 *   visibility / bfcache / Page Lifecycle freeze+resume -> audio resumed and the hooks
 *   woken; a peer sending digital silence flagged, a live one not; two tabs; worker timers.
 * Part 2, the built app (dist-e2e against perf/mockBackend.cjs, synthetic data, every
 * other URL aborted): a refused voice element shows the "Sesi aç" card (desktop + iPhone),
 * its button plays the audio and the card goes.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/voiceStability/run.cjs [--dist=dist-e2e] [--out=/tmp/descall-voice-stability]
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const { build } = require('esbuild');
const mock = require('../perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-voice-stability');
const PORT = Number(args.port || 5361);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const FLAGS = ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=document-user-activation-required'];

const fails = [];
function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== undefined ? ` ${JSON.stringify(detail)}` : ''}`);
  if (!ok) fails.push(name);
}

async function libHarness(browser) {
  const out = await build({ entryPoints: [path.join(__dirname, 'entry.js')], bundle: true, write: false, format: 'iife', define: { 'import.meta.env': '{}' }, logLevel: 'error' });
  const js = out.outputFiles[0].text;
  const srv = http.createServer((req, res) => {
    if (req.url === '/b.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(js); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html><title>voice</title><button id="tap">tap</button><script src="/b.js"></script>');
  }).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const origin = `http://127.0.0.1:${srv.address().port}`;
  const ctx = await browser.newContext({ permissions: ['microphone'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check('no page error', false, String(e)));
  const step1 = page.waitForEvent('console', { predicate: (m) => m.text().startsWith('STEP1 '), timeout: 20000 });
  await page.goto(origin);
  const s1 = JSON.parse((await step1).text().slice(6));
  check('autoplay: play() refused without a gesture -> blocked', s1.result === 'blocked' && s1.paused && s1.snapshot.blocked === 1 && s1.armed, s1);
  await page.click('#tap');
  const s2 = await page.evaluate(() => window.autoplayStep2());
  check('autoplay: the next click plays it, prompt state cleared', !s2.paused && s2.snapshot.blocked === 0 && !s2.armed, s2);
  check('autoplay: suspended AudioContext resumed on the gesture', s2.ctxState === 'running', s2.ctxState);

  const d = await page.evaluate(() => window.devices());
  check('devices: exact deviceId that is gone fails in Chromium', d.exactError === 'OverconstrainedError', d.exactError);
  check('devices: falls back to the default microphone', d.fellBack === true && d.liveAfterFallback === 'live', d);
  check('devices: devicechange swaps with replaceTrack, no renegotiation', d.devicechangeFired === 1 && d.replaced && d.senderTrackChanged && d.oldStopped === 'ended' && d.negotiations === 0 && d.signalingState === 'stable', d);
  check('devices: capture end reported by the loss watch', d.lossReported.includes('ended'), d.lossReported);

  const h = await page.evaluate(() => window.visibility('hide'));
  check('visibility: hidden pauses, no wake', h.paused && !h.wakes.includes('visible'), h);
  await new Promise((r) => setTimeout(r, 400));
  const v = await page.evaluate(() => window.visibility('show'));
  check('visibility: visible again -> audio resumed + wake', !v.paused && v.wakes.includes('visible'), v);
  await new Promise((r) => setTimeout(r, 400));
  const b = await page.evaluate(() => window.visibility('bfcache'));
  check('bfcache: pageshow persisted -> audio resumed + wake', !b.paused && b.wakes.includes('bfcache'), b);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Page.enable');
  // Chromium never freezes a page with a live RTCPeerConnection or audible audio (so a
  // voice tab is not frozen there); Edge sleeping tabs / Android can freeze other tabs.
  // A bare page with the guard checks the Page Lifecycle path itself.
  const bare = await ctx.newPage();
  await bare.goto(`${origin}/?bare=1`);
  const bcdp = await ctx.newCDPSession(bare);
  await bcdp.send('Page.enable');
  let freezeErr = null;
  await bcdp.send('Page.setWebLifecycleState', { state: 'frozen' }).catch((e) => { freezeErr = e.message; });
  await new Promise((r) => setTimeout(r, 600));
  await bcdp.send('Page.setWebLifecycleState', { state: 'active' }).catch((e) => { freezeErr = freezeErr || e.message; });
  await new Promise((r) => setTimeout(r, 600));
  let f = await bare.evaluate(() => ({ resumes: window.__resumes, wakes: [...window.__wakes] }));
  let how = 'cdp';
  if (!f.resumes) {
    // Headless Chromium keeps every page "visible" and does not freeze it over CDP:
    // send the Page Lifecycle "resume" event the browser fires after a freeze.
    how = 'simulated';
    f = await bare.evaluate(() => {
      document.dispatchEvent(new Event('resume'));
      return { resumes: window.__resumes, wakes: [...window.__wakes] };
    });
  }
  check(`freeze: a frozen tab that runs again wakes (Page Lifecycle resume, ${how})`, f.resumes >= 1 && f.wakes.includes('resume'), { ...f, freezeErr });
  await bare.close();
  const sil = await page.evaluate(() => window.silence());
  check('health: live peer never flagged', !sil.live.some((x) => x !== 'ok' && x !== 'wait'), sil.live);
  check('health: unmuted peer sending digital silence flagged', sil.silent.at(-1) === 'silent', sil.silent);

  const page2 = await ctx.newPage();
  await page2.goto(origin);
  await page.evaluate(() => window.tabLock('A'));
  await page2.evaluate(() => window.tabLock('B'));
  await page2.evaluate(() => window.claim('server'));
  await new Promise((r) => setTimeout(r, 300));
  check('two tabs: the other tab is told to end its voice', JSON.stringify(await page.evaluate(() => window.taken())) === '["server"]');
  check('two tabs: the claiming tab is not', (await page2.evaluate(() => window.taken())).length === 0);

  const wt = await page.evaluate(() => window.workerTimers());
  check('worker timers fire (CSP blob worker)', wt.worker && wt.ticks === 3, wt);
  await ctx.close();
  srv.close();
}

async function appHarness(browser) {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    check(`app build at ${DIST}`, false);
    return;
  }
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  const viewports = [
    { name: 'desktop', opts: { viewport: { width: 1280, height: 800 } } },
    { name: 'iphone', opts: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA } },
  ];
  try {
    for (const vp of viewports) {
      const ctx = await browser.newContext({ ...vp.opts, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark', permissions: ['microphone'] });
      await ctx.route('**/*', (r) => {
        const url = r.request().url();
        if (/^(data|blob):/.test(url) || url.startsWith(base)) return r.continue();
        return r.abort();
      });
      await ctx.addInitScript(([api, me]) => {
        window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
        localStorage.setItem('descall_language', 'tr');
        localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
        localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
        localStorage.setItem('descall_token', 'e2e.fake.token');
        localStorage.setItem('descall_user', JSON.stringify(me));
        localStorage.setItem('descall:voice-debug', '1');
      }, [base, mock.ME]);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      // Played by the page itself once the app is up: evaluate() would grant activation.
      await ctx.addInitScript(() => {
        const start = () => {
          if (!window.__descallVoiceDebug || !document.querySelector('#root, #app, body > div')) return setTimeout(start, 200);
          const ac = new AudioContext();
          const osc = ac.createOscillator();
          const dst = ac.createMediaStreamDestination();
          osc.connect(dst);
          osc.start();
          const el = document.createElement('audio');
          el.srcObject = dst.stream;
          document.body.appendChild(el);
          window.__testEl = el;
          window.__descallVoiceDebug.play(el, { source: 'server', peerId: 'e2e' }).then((r) => console.log(`APPPLAY ${r}`));
          return undefined;
        };
        window.addEventListener('load', () => setTimeout(start, 6000)); // after the boot splash
      });
      const played = page.waitForEvent('console', { predicate: (m) => m.text().startsWith('APPPLAY '), timeout: 45000 });
      await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
      const res = (await played).text().slice(8);
      check(`${vp.name}: app voice element refused -> blocked`, res === 'blocked', res);
      const card = page.locator('.vstab-card.is-accent');
      await card.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
      const visible = await card.isVisible();
      const text = visible ? await card.innerText() : '';
      check(`${vp.name}: "Sesi aç" card shown`, visible && /Sesi aç/.test(text) && /Ses bekliyor/.test(text), text);
      fs.mkdirSync(OUT, { recursive: true });
      await page.screenshot({ path: path.join(OUT, `sesi-ac-${vp.name}.png`) });
      const box = visible ? await card.locator('button').boundingBox() : null;
      check(`${vp.name}: button is a comfortable tap target`, Boolean(box && box.height >= 36), box);
      const onTop = box ? await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('.vstab-card')), [box.x + box.width / 2, box.y + box.height / 2]) : false;
      check(`${vp.name}: card is on top of the app (nothing covers the button)`, onTop);
      if (visible) {
        if (vp.opts.hasTouch) await card.locator('button').tap();
        else await card.locator('button').click();
      }
      await page.waitForTimeout(600);
      const after = await page.evaluate(() => ({ paused: window.__testEl.paused, snap: window.__descallVoiceDebug.snapshot() }));
      check(`${vp.name}: tapping "Sesi aç" plays the audio`, !after.paused && after.snap.blocked === 0, after);
      check(`${vp.name}: card gone after the tap`, !(await card.isVisible()));
      check(`${vp.name}: no page errors`, errors.length === 0, errors.slice(0, 3));
      await ctx.close();
    }
  } finally {
    await srv.close?.();
  }
}

(async () => {
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: FLAGS });
  try {
    await libHarness(browser);
    await appHarness(browser);
  } finally {
    await browser.close();
  }
  console.log(fails.length ? `\n${fails.length} FAILED: ${fails.join('; ')}` : '\nall voice stability checks passed');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
