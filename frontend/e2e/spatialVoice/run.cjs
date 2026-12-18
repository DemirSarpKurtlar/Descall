'use strict';

/**
 * 3D Ses (draft A "Oda paneli", docs/design/3d-ses/): component harness e2e.
 *
 * Bundles e2e/spatialVoice/harness.jsx (SpatialRoom + the dock button + the real
 * lib/spatialVoice.js and lib/voiceGain.js) with esbuild, opens it in Chromium at the draft
 * size (1440 x 900) and checks, step by step, what the draft shows and what the owner asked:
 *   1. closed: dock button with "YENİ"; first click opens the room and turns the mode on
 *   2. opens as a circle (6 people, 2 m, nobody straight ahead / behind), Burak selected,
 *      Zeynep speaking (green glow), inspector: height slider at ear level, direction, distance
 *   3. drag + height: Burak to +1.4 m with the slider, Elif dragged out to ~5.2 m (volume 38 %),
 *      room turned 24° with a right-drag, head turned 20° (E + arrow on the dial)
 *   4. 2D view: same layout, height badges
 *   5. off / on (everyone back in the middle, plain voice), presets, Escape, reload keeps it
 *   6. Web Audio: a tagged voice element gets gain -> PannerNode (HRTF, inverse, ref 2 m) ->
 *      limiter, glides with the position, the listener follows the head turn; off = plain
 *   7. CPU: 25 and 50 voices through HRTF panners (OfflineAudioContext, 10 s of audio)
 *
 * Shots: built-a1.png ... built-a4.png (--out, default docs/design/3d-ses).
 * Run from frontend/:
 *   PLAYWRIGHT_CORE=<playwright-core dir> CHROME_PATH=<chrome> node e2e/spatialVoice/run.cjs [--out=dir]
 * Env: DESCALL_E2E_STRICT=1 (exit 1 on a failed check).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const FE = path.join(__dirname, '..', '..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const OUT = path.resolve(FE, argv.out || path.join(FE, '..', 'docs', 'design', '3d-ses'));
const STRICT = !!process.env.DESCALL_E2E_STRICT;
const log = (...a) => console.log('[3d-ses]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
}

async function build() {
  const esbuild = require(require.resolve('esbuild', { paths: [FE] }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv3d-'));
  await esbuild.build({
    entryPoints: [path.join(__dirname, 'harness.jsx')],
    bundle: true,
    outfile: path.join(dir, 'harness.bundle.js'),
    format: 'iife',
    jsx: 'automatic',
    loader: { '.js': 'jsx', '.svg': 'dataurl', '.png': 'dataurl', '.woff2': 'dataurl', '.webp': 'dataurl' },
    define: { 'import.meta.env': JSON.stringify({ MODE: 'test', DEV: false, PROD: true }), 'process.env.NODE_ENV': '"production"' },
    logLevel: 'error',
  });
  fs.copyFileSync(path.join(__dirname, 'harness.html'), path.join(dir, 'index.html'));
  const fonts = path.join(FE, 'node_modules', '@fontsource', 'inter', 'files');
  fs.mkdirSync(path.join(dir, 'fonts'));
  for (const w of [400, 600, 700, 800]) {
    for (const sub of ['latin', 'latin-ext']) {
      const f = `inter-${sub}-${w}-normal.woff2`;
      if (fs.existsSync(path.join(fonts, f))) fs.copyFileSync(path.join(fonts, f), path.join(dir, 'fonts', f));
    }
  }
  return dir;
}

async function launch() {
  const pwDir = process.env.PLAYWRIGHT_CORE;
  const { chromium } = require(pwDir ? pwDir : require.resolve('playwright-core', { paths: [FE, process.env.PWC || ''] }));
  let executablePath = process.env.CHROME_PATH;
  let args = [];
  if (!executablePath && process.env.PWC) {
    const sp = require(require.resolve('@sparticuz/chromium', { paths: [process.env.PWC] }));
    const spc = sp.default || sp;
    executablePath = await spc.executablePath();
    args = spc.args;
  }
  return chromium.launch({ executablePath, args: [...args, '--autoplay-policy=no-user-gesture-required', '--font-render-hinting=none'] });
}

(async () => {
  const dir = await build();
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { window.__TAURI_INTERNALS__ = {}; });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = `file://${dir}/index.html`;
  const state = () => page.evaluate(() => window.__sv.getSpatialState());
  const main = () => page.locator('[data-testid=main]').boundingBox();
  const shot = (name) => page.locator('.hx-desk').screenshot({ path: path.join(OUT, name) });

  // ── 1. closed ──
  await page.goto(`${url}?open=0`);
  await page.evaluate(() => {
    localStorage.clear();
    window.__sv.__setSpatialApi({ get: async () => ({ ready: false }), put: async () => ({ ready: false }) });
  });
  await page.reload();
  await page.evaluate(() => window.__sv.__setSpatialApi({ get: async () => ({ ready: false }), put: async () => ({ ready: false }) }));
  await page.evaluate(() => document.fonts.ready);
  check('dock button shown on Tauri', await page.locator('[data-testid=sv3d-dock]').count() === 1);
  check('"YENİ" badge before first use', (await page.locator('.sv3d-newdot').textContent()) === 'YENİ');
  check('mode off before first open', (await state()).enabled === false);
  await shot('built-a1.png');

  // ── 2. open: circle ──
  // the harness dock opens the panel; the app's dock also turns the mode on (ServerVoicePanel / CallOverlay toggleSpatial)
  await page.evaluate(() => window.__sv.setSpatialEnabled(true, ['u-mert', 'u-zeynep', 'u-elif', 'u-can', 'u-ece', 'u-burak']));
  await page.locator('[data-testid=sv3d-dock]').click();
  await page.waitForSelector('.sv3d');
  await sleep(900);
  check('badge gone after first use', await page.locator('.sv3d-newdot').count() === 0);
  let s = await state();
  const circle = { 'u-mert': 30, 'u-zeynep': 90, 'u-elif': 150, 'u-can': -150, 'u-ece': -90, 'u-burak': -30 };
  check('opens as a circle (draft angles, 2 m, ear level)', Object.entries(circle).every(([id, az]) => s.positions[id] && s.positions[id].az === az && s.positions[id].d === 2 && s.positions[id].h === 0), JSON.stringify(s.positions));
  check('preset chip Çember on', (await page.locator('.sv3d-chip.on').textContent()) === 'Çember');
  await page.evaluate(() => window.__speak('u-zeynep', true));
  // select Burak (click without moving)
  const burak = page.locator('.sv3d-av[aria-label^="Burak Tan"]');
  await burak.click();
  await sleep(700);
  check('inspector shows the selected person', (await page.locator('.sv3d-insp-name').first().textContent()) === 'Burak Tan');
  check('inspector: ear level, 2 m, volume 100 %', (await page.locator('.sv3d-insp').textContent()).includes('Kulak hizası') && (await page.locator('.sv3d-insp').textContent()).includes('Ses: %100'));
  check('speaking person glows', await page.locator('.sv3d-person.is-speaking').count() >= 1);
  await shot('built-a2.png');

  // ── 3. height, drag, rotate, head ──
  const track = await page.locator('.sv3d-vsl').boundingBox();
  // y for +1.4 m: 22 + 200 - ((1.4 + 1.2) / 3.7) * 200 from the top of the track
  const yH = track.y + 22 + 200 - ((1.4 + 1.2) / 3.7) * 200;
  await page.mouse.move(track.x + track.width / 2, yH);
  await page.mouse.down();
  await page.mouse.up();
  s = await state();
  check('height slider sets +1.4 m', Math.abs(s.positions['u-burak'].h - 1.4) < 0.06, String(s.positions['u-burak'].h));
  check('a move makes the layout "Serbest"', s.preset === 'free');
  // direction dial: Burak to -40 (draft frame 3) with the keyboard (5° steps)
  await page.locator('.sv3d-dial[aria-label="Yön"]').focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  s = await state();
  check('direction dial keys turn the person (-30 -> -40)', s.positions['u-burak'].az === -40, String(s.positions['u-burak'].az));
  // turn the room 24° with a right-drag on empty floor
  const m = await main();
  await page.mouse.move(m.x + 140, m.y + 260);
  await page.mouse.down({ button: 'right' });
  for (let i = 1; i <= 8; i += 1) await page.mouse.move(m.x + 140 - (68.57 * i) / 8, m.y + 260);
  await page.mouse.up({ button: 'right' });
  s = await state();
  check('right-drag turns the room', Math.abs(s.cam - 24) < 1, String(s.cam));
  // head: E (+15) then the dial's arrow (+5) = 20° right
  await page.locator('.sv3d-stage').click({ position: { x: 30, y: 400 } });
  await page.keyboard.press('e');
  await page.locator('.sv3d-head .sv3d-dial').focus();
  await page.keyboard.press('ArrowRight');
  s = await state();
  check('Q/E + dial turn the head (20°)', s.yaw === 20, String(s.yaw));
  check('head label "Sağa 20°"', (await page.locator('.sv3d-head').textContent()).includes('Sağa 20°'));
  await page.evaluate(() => window.__speak('u-can', true));
  // select Burak again (clicking empty floor deselected him)
  await page.locator('.sv3d-av[aria-label^="Burak Tan"]').click();
  // drag Elif out to about 28°, 5.2 m and hold (screenshot mid-drag)
  const target = await page.evaluate(({ w, h }) => {
    const st = window.__sv.getSpatialState();
    // same camera as the room (lib/spatialRoomView.js) through the module exposed by the bundle
    const v = window.__view;
    const c = v.camera({ w, h, yaw: st.cam, zoom: 1 });
    const q = v.polar(28, 5.2);
    return v.project(c, q.x, 0, q.z);
  }, { w: m.width, h: (await page.locator('.sv3d-stage').boundingBox()).height });
  const elif = await page.locator('.sv3d-av[aria-label^="Elif Şahin"]').boundingBox();
  const stage = await page.locator('.sv3d-stage').boundingBox();
  await page.mouse.move(elif.x + elif.width / 2, elif.y + elif.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 12; i += 1) {
    const x = elif.x + elif.width / 2 + ((stage.x + target.x) - (elif.x + elif.width / 2)) * (i / 12);
    const y = elif.y + elif.height / 2 + ((stage.y + target.y) - (elif.y + elif.height / 2)) * (i / 12);
    await page.mouse.move(x, y);
  }
  await sleep(350);
  s = await state();
  const e = s.positions['u-elif'];
  check('dragging Elif follows the floor (≈28°, ≈5.2 m)', Math.abs(e.az - 28) < 3 && Math.abs(e.d - 5.2) < 0.25, JSON.stringify(e));
  check('drag tip shows distance and volume', /5,\d m · Ses %3\d/.test((await page.locator('.sv3d-tip').textContent()) || ''), await page.locator('.sv3d-tip').textContent());
  await shot('built-a3.png');
  await page.mouse.up();
  await sleep(300);
  check('drag tip gone after release', await page.locator('.sv3d-tip').count() === 0);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('descall:spatialVoice')));
  check('release saves the layout', saved && Math.abs(saved.positions['u-elif'].d - 5.2) < 0.25);

  // ── 4. 2D ──
  await page.getByRole('button', { name: '2D' }).click();
  await sleep(600);
  check('2D view', (await state()).view === '2d' && await page.locator('.sv3d-stage.is-2d').count() === 1);
  check('2D height badge for Burak', (await page.locator('.sv3d-hbadge').allTextContents()).some((x) => x.includes('1,4')));
  await shot('built-a4.png');
  await page.getByRole('button', { name: '3D' }).first().click();

  // ── 5. off / on, presets, Escape, reload ──
  await page.locator('.sv3d-tog').click();
  await sleep(500);
  check('switch off: mode off, off card', (await state()).enabled === false && await page.locator('.sv3d-offcard').count() === 1);
  await page.locator('.sv3d-tog').click();
  await sleep(300);
  check('switch on again keeps the free layout', (await state()).enabled === true && Math.abs((await state()).positions['u-elif'].d - 5.2) < 0.25);
  await page.getByRole('button', { name: 'Yay' }).click();
  s = await state();
  check('Yay preset: front arc -70..70', s.preset === 'arc' && s.positions['u-mert'].az === -70 && s.positions['u-burak'].az === 70);
  await page.getByRole('button', { name: 'Sıra' }).click();
  s = await state();
  check('Sıra preset: a row in front', s.preset === 'row' && s.positions['u-mert'].az < 0 && s.positions['u-burak'].az > 0);
  await page.getByRole('button', { name: 'Çembere dön' }).click();
  s = await state();
  check('Çembere dön: circle again, heights back to 0', s.preset === 'circle' && s.positions['u-burak'].h === 0 && s.positions['u-mert'].az === 30);
  await page.locator('.sv3d-av[aria-label^="Mert Aydın"]').click();
  await page.keyboard.press('Escape');
  check('Escape deselects', await page.locator('.sv3d-insp').count() === 0);
  await page.keyboard.press('Escape');
  await sleep(200);
  check('second Escape closes the room', await page.locator('.sv3d').count() === 0);
  await page.reload();
  await page.evaluate(() => window.__sv.__setSpatialApi({ get: async () => ({ ready: false }), put: async () => ({ ready: false }) }));
  s = await state();
  check('reload keeps the mode and the layout', s.enabled === true && s.positions['u-mert'].az === 30 && s.yaw === 20);

  // ── 6. Web Audio graph ──
  const graph = await page.evaluate(async () => {
    const sv = window.__sv;
    const vg = window.__vg;
    const ac = new AudioContext();
    const osc = ac.createOscillator();
    const dest = ac.createMediaStreamDestination();
    osc.connect(dest);
    osc.start();
    const el = document.createElement('audio');
    el.srcObject = dest.stream;
    document.body.appendChild(el);
    sv.tagVoiceElement(el, 'u-ece');
    vg.applyPlaybackGain(el, 1);
    const g = vg.__playbackGraph(el);
    const out = {
      hasPanner: !!(g && g.panner && g.panner instanceof PannerNode),
      model: g && g.panner && g.panner.panningModel,
      distance: g && g.panner && g.panner.distanceModel,
      ref: g && g.panner && g.panner.refDistance,
      x: g && g.panner && g.panner.positionX.value,
      elMuted: el.muted,
    };
    sv.setPosition('u-ece', { az: 90, h: 1, d: 3 });
    await new Promise((r) => setTimeout(r, 400));
    out.x2 = g.panner.positionX.value;
    out.y2 = g.panner.positionY.value;
    out.fwdX = g.ctx.listener.forwardX ? g.ctx.listener.forwardX.value : null;
    sv.setSpatialEnabled(false);
    out.offGraph = vg.__playbackGraph(el) === null;
    out.offMuted = el.muted;
    sv.setSpatialEnabled(true, ['u-ece']);
    vg.releasePlaybackGain(el);
    return out;
  });
  check('tagged voice gets an HRTF PannerNode', graph.hasPanner && graph.model === 'HRTF' && graph.distance === 'inverse' && graph.ref === 2, JSON.stringify(graph));
  check('panner at the person (Ece left, x = -2)', Math.abs(graph.x + 2) < 0.01, String(graph.x));
  check('element muted while the graph plays', graph.elMuted === true);
  check('panner glides to a new spot (x 3, y 1)', Math.abs(graph.x2 - 3) < 0.05 && Math.abs(graph.y2 - 1) < 0.05, `${graph.x2},${graph.y2}`);
  check('listener follows the head turn (20° right)', graph.fwdX != null && Math.abs(graph.fwdX - Math.sin((20 * Math.PI) / 180)) < 0.05, String(graph.fwdX));
  check('mode off = plain element again', graph.offGraph && graph.offMuted === false);

  // ── 7. CPU ──
  const bench = await page.evaluate(async () => {
    async function run(n, model) {
      const sr = 48000;
      const secs = 10;
      const ctx = new OfflineAudioContext(2, sr * secs, sr);
      for (let i = 0; i < n; i += 1) {
        const o = ctx.createOscillator();
        o.frequency.value = 150 + i * 7;
        const g = ctx.createGain();
        g.gain.value = 0.02;
        const p = model === 'none' ? ctx.createGain() : ctx.createPanner();
        if (model === 'none') {
          const lim0 = ctx.createDynamicsCompressor();
          o.connect(g).connect(p).connect(lim0).connect(ctx.destination);
          o.start();
          continue;
        }
        p.panningModel = model;
        p.distanceModel = 'inverse';
        p.refDistance = 2;
        p.positionX.value = Math.sin(i) * 2;
        p.positionZ.value = -Math.cos(i) * 2;
        // one glide each, the way lib/voiceGain.js moves a panner (a short linear ramp that ends)
        p.positionX.setValueAtTime(p.positionX.value, 2);
        p.positionX.linearRampToValueAtTime(Math.sin(i + 1) * 3, 2.12);
        const lim = ctx.createDynamicsCompressor();
        o.connect(g).connect(p).connect(lim).connect(ctx.destination);
        o.start();
      }
      const t0 = performance.now();
      await ctx.startRendering();
      const ms = performance.now() - t0;
      return { n, model, ms: Math.round(ms), loadPct: Math.round((ms / (secs * 1000)) * 1000) / 10 };
    }
    return [await run(25, 'HRTF'), await run(50, 'HRTF'), await run(25, 'equalpower'), await run(25, 'none')];
  });
  for (const b of bench) log(`cpu ${b.n} voices ${b.model}: ${b.ms} ms for 10 s of audio = ${b.loadPct} % of one core`);
  // The panner's own cost = HRTF run minus the same graph without it (gain + limiter only).
  const extra = Math.round((bench[0].loadPct - bench[3].loadPct) * 10) / 10;
  log(`HRTF adds ${extra} % of one core for 25 voices`);
  check('25 HRTF voices render faster than real time on this machine', bench[0].loadPct < 100, `${bench[0].loadPct} %`);
  check('HRTF adds little over the plain graph for 25 voices (< 20 % of one core)', extra < 20, `${extra} %`);
  fs.writeFileSync(path.join(OUT, 'cpu.json'), JSON.stringify(bench, null, 2));

  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  log(`${results.length - failed.length}/${results.length} checks passed; shots in ${OUT}`);
  if (failed.length && STRICT) process.exit(1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
