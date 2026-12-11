'use strict';
/**
 * Electron e2e (Dec 2026, owner report: a portrait monitor, the window snapped to its top
 * half). A 1080 px portrait screen at 150 % scaling gives a 720 DIP wide window, which at
 * 100 % zoom fell into the phone layout (<= 768 CSS px). src/lib/smoothZoom.js zooms such a
 * window out just enough to keep 800 CSS px (the desktop layout), and back to the user's own
 * zoom once the window is wide again; the fitting is never saved as the user's zoom.
 *
 * Real Electron window with the same zoom bridge as electron/preload.cjs (webFrame) and the
 * real smoothZoom module (bundled with esbuild):
 *   720 x 900  -> zoom 0.90, page 800 CSS px wide
 *   1200 x 800 -> zoom 1.00, page 1200
 *   864 x 740  -> zoom 1.00 (125 % portrait keeps 100 %)
 *   600 x 900  -> zoom 0.75, page 800
 *   a stored own zoom of 1.10 comes back on a wide window and is never overwritten
 *
 *   xvfb-run -a -s "-screen 0 1400x900x24" npx electron electron/e2e/narrowWindowFit.e2e.cjs --no-sandbox
 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const FE = path.join(__dirname, '..', '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (r) => { console.log(`[e2e-narrow-fit] FAIL ${r}`); app.exit(1); };
const log = (...a) => console.log('[e2e-narrow-fit]', ...a);

function bundle() {
  const out = path.join(os.tmpdir(), `descall-smoothzoom-${process.pid}.js`);
  execFileSync('npx', ['esbuild', path.join(FE, 'src/lib/smoothZoom.js'), '--bundle', '--format=iife', '--global-name=DescallZoom', `--outfile=${out}`, '--log-level=error'], { cwd: FE, stdio: 'inherit' });
  return fs.readFileSync(out, 'utf8');
}

function preloadFile() {
  const p = path.join(os.tmpdir(), `descall-zoom-preload-${process.pid}.cjs`);
  // Same zoom bridge as electron/preload.cjs (contextIsolation off: test page only).
  fs.writeFileSync(p, `const { webFrame } = require('electron');
window.electronAPI = { zoom: { get: () => webFrame.getZoomFactor(), set: (factor) => { const f = Number(factor); if (Number.isFinite(f) && f >= 0.5 && f <= 2) webFrame.setZoomFactor(f); } } };`);
  return p;
}

const PAGE = '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#15161d}</style><body></body>';

async function run(storedZoom) {
  const win = new BrowserWindow({
    width: 720, height: 900, useContentSize: true, frame: false, show: true,
    webPreferences: { preload: preloadFile(), contextIsolation: false, sandbox: false, nodeIntegration: false },
  });
  win.setMinimumSize(320, 240);
  // A file page, not data: (an opaque origin has no localStorage).
  const pageFile = path.join(os.tmpdir(), `descall-zoom-page-${process.pid}-${storedZoom || "none"}.html`);
  fs.writeFileSync(pageFile, PAGE);
  await win.loadFile(pageFile);
  const code = bundle();
  await win.webContents.executeJavaScript(`(() => {
    try { localStorage.clear(); } catch {}
    ${storedZoom ? `try { localStorage.setItem('descall:zoom', '${storedZoom}'); } catch {}` : ''}
    ${code}
    window.__uninstall = DescallZoom.installSmoothZoom(window.electronAPI.zoom);
  })()`);
  const probe = () => win.webContents.executeJavaScript(`({ zoom: window.electronAPI.zoom.get(), iw: innerWidth, stored: localStorage.getItem('descall:zoom') })`);
  const settle = async () => { await wait(1300); return probe(); };
  const size = async (w, h) => { win.setContentSize(w, h); return settle(); };
  return { win, probe, settle, size };
}

// The first case closes its window before the second opens: do not quit in between.
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  try {
    // 1. No own zoom stored.
    {
      const { win, settle, size } = await run(null);
      let p = await settle();
      log(`720x900: zoom ${p.zoom.toFixed(2)} page ${p.iw}`);
      if (Math.abs(p.zoom - 0.9) > 0.011) return fail(`720 DIP: zoom ${p.zoom}, want 0.90`);
      if (p.iw <= 768) return fail(`720 DIP: page ${p.iw} CSS px is still the phone layout`);
      p = await size(1200, 800);
      log(`1200x800: zoom ${p.zoom.toFixed(2)} page ${p.iw}`);
      if (Math.abs(p.zoom - 1) > 0.011) return fail(`1200 DIP: zoom ${p.zoom}, want back to 1.00`);
      p = await size(864, 740);
      log(`864x740: zoom ${p.zoom.toFixed(2)} page ${p.iw}`);
      if (Math.abs(p.zoom - 1) > 0.011) return fail(`864 DIP: zoom ${p.zoom}, want 1.00`);
      p = await size(600, 900);
      log(`600x900: zoom ${p.zoom.toFixed(2)} page ${p.iw}`);
      if (Math.abs(p.zoom - 0.75) > 0.011) return fail(`600 DIP: zoom ${p.zoom}, want 0.75`);
      if (p.iw <= 768) return fail(`600 DIP: page ${p.iw} CSS px is the phone layout`);
      if (p.stored !== null) return fail(`the window fitting itself was saved as the user's zoom (${p.stored})`);
      win.destroy();
    }
    // 2. Own zoom 1.10: narrow fits, wide brings 1.10 back, the stored value never changes.
    {
      const { win, settle, size } = await run('1.1');
      let p = await settle();
      log(`own 1.10 at 720x900: zoom ${p.zoom.toFixed(2)} page ${p.iw}`);
      if (Math.abs(p.zoom - 0.9) > 0.011) return fail(`own 1.10, 720 DIP: zoom ${p.zoom}, want 0.90`);
      p = await size(1400, 860);
      log(`own 1.10 at 1400x860: zoom ${p.zoom.toFixed(2)} page ${p.iw}`);
      if (Math.abs(p.zoom - 1.1) > 0.011) return fail(`own 1.10, 1400 DIP: zoom ${p.zoom}, want 1.10 back`);
      if (p.stored !== '1.1') return fail(`own zoom overwritten: ${p.stored}`);
      win.destroy();
    }
    log('OK');
    app.exit(0);
  } catch (e) {
    fail(e && e.message);
  }
});
