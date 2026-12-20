'use strict';

/**
 * Settings v4 > Ses ve Görüntü (components/settings/v4/VoiceTab.jsx). Real built app against
 * the local mock backend (perf/mockBackend.cjs); every non-local URL is aborted. Chromium's
 * fake microphone / camera stand in for real devices. Synthetic data only.
 *
 * Variants: desktop web 1280x820, a narrow 900x700 window, the desktop app (Electron bridge
 * stand-in: push to talk card) and iPhone 390x844; dark and light. For each:
 *   - screenshots of the whole page (scrolled in steps)
 *   - no horizontal overflow, every switch vertically centred on the right of its row
 *   - every control of the page is there; nothing captures before a click
 * Dark runs also check behaviour: the mic test lights the meter, the camera preview plays and
 * mirrors, the speaker volume and the release delay persist, push to talk waits for the delay,
 * "Varsayılanlara dön" asks first and resets, and leaving the tab stops every stream.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/settingsV4Voice.e2e.cjs [--dist=dist-e2e] [--out=DIR] [--port=5361]
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-settings-v4-voice');
const PORT = Number(args.port || process.env.DESCALL_E2E_PORT || 5361);
// The desktop app's API host (src/config/api.js PRODUCTION_URL); the e2e answers it from the mock.
const PROD_API = 'https://des-call.onrender.com/';
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/** window.electronAPI stand-in so the desktop-app parts (push to talk) render. */
function installBridge() {
  const base = {
    isElectron: true,
    platform: 'win32',
    zoom: { get: () => 1, set() {} },
    getPrefersReducedTransparency: () => false,
    scanProcesses: () => Promise.resolve([]),
    secureToken: { get: () => localStorage.getItem('descall_token'), set: () => false, clear() {} },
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

/** Records every capture so the test can prove nothing ran before a click and all of it stopped. */
function installCaptureSpy() {
  window.__captures = [];
  const md = navigator.mediaDevices;
  if (!md || !md.getUserMedia) return;
  const orig = md.getUserMedia.bind(md);
  md.getUserMedia = async (c) => {
    const s = await orig(c);
    window.__captures.push({ at: Date.now(), video: Boolean(c && c.video), stream: s });
    return s;
  };
}

const VARIANTS = [
  { name: 'desktop', opts: { viewport: { width: 1280, height: 820 }, deviceScaleFactor: 1 } },
  { name: 'narrow', opts: { viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 } },
  { name: 'app', bridge: true, opts: { viewport: { width: 1280, height: 820 }, deviceScaleFactor: 1 } },
  { name: 'iphone', phone: true, opts: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA } },
];

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  Object.assign(mock.ME, { username: 'admin', displayName: 'Admin', display_name: 'Admin', isAdmin: true, is_admin: true, status: 'online' });
  const browser = await pw.chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  const fails = [];
  const shots = [];
  try {
    for (const vp of VARIANTS.filter((v) => !args.only || String(args.only).split(',').includes(v.name))) {
      for (const theme of ['dark', 'light']) {
        const tag = `${vp.name}-${theme}`;
        const ctx = await browser.newContext({ ...vp.opts, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme, permissions: ['microphone', 'camera'] });
        await ctx.route('**/*', async (r) => {
          const url = r.request().url();
          if (/^(data|blob):/.test(url)) return r.continue();
          // The desktop app talks to the production API host: answer it from the mock.
          if (vp.bridge && url.startsWith(PROD_API)) {
            const u = new URL(url);
            try {
              const resp = await r.fetch({ url: base + u.pathname + u.search });
              return r.fulfill({ response: resp, headers: { ...resp.headers(), 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*' } });
            } catch {
              return r.abort().catch(() => {});
            }
          }
          if (!url.startsWith(base)) return r.abort();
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
        if (vp.bridge) await ctx.addInitScript(installBridge);
        await ctx.addInitScript(installCaptureSpy);
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e.message || e)));
        page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|net::|WebSocket connection to 'wss:\/\/des-call/i.test(m.text())) errors.push(`console: ${m.text()}`); });
        await page.goto(`${base}/settings/voice`, { waitUntil: 'load' });
        await page.waitForFunction(() => !document.querySelector('#boot-splash, .boot-splash, [data-boot-splash]'), null, { timeout: 15000 }).catch(() => {});
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await page.addStyleTag({ content: '.app-notif-banner{display:none!important}' }).catch(() => {});
        if (vp.phone) {
          // Phone: /settings/voice opens the section page.
          const row = page.locator('.s3-row', { hasText: 'Ses ve Görüntü' }).first();
          if (!(await page.locator('.s4v').isVisible().catch(() => false)) && (await row.count())) await row.click();
        }
        const shown = await page.locator('.s4v').first().waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
        if (!shown) {
          fails.push(`${tag}: voice tab not shown`);
          await page.screenshot({ path: path.join(OUT, `${tag}-missing.png`) });
          await ctx.close();
          continue;
        }
        await page.waitForTimeout(1200);
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);

        // Nothing captured before a click (the web label probe may run when labels are empty:
        // with permissions granted Chromium already lists labels, so there must be none).
        const early = await page.evaluate(() => (window.__captures || []).length);
        if (early) fails.push(`${tag}: ${early} capture(s) before any click`);

        // ---- layout checks ----
        if (!(await page.locator('.s4v').count())) {
          fails.push(`${tag}: voice tab went away (url ${page.url()})`);
          await page.screenshot({ path: path.join(OUT, `${tag}-gone.png`) });
          await ctx.close();
          continue;
        }
        const layout = await page.evaluate(() => {
          const out = { overflow: [], rows: [], missing: [] };
          const root = document.querySelector('.s4v');
          const scroller = root.closest('.us-main-scroll') || root.parentElement;
          if (root.scrollWidth > root.clientWidth + 1) out.overflow.push(`s4v ${root.scrollWidth}>${root.clientWidth}`);
          if (scroller.scrollWidth > scroller.clientWidth + 1) out.overflow.push(`scroller ${scroller.scrollWidth}>${scroller.clientWidth}`);
          const rr = root.getBoundingClientRect();
          for (const el of root.querySelectorAll('*')) {
            const r = el.getBoundingClientRect();
            if (r.width && (r.right > rr.right + 1 || r.left < rr.left - 1) && !el.closest('.s4v-sel-native')) {
              out.overflow.push(`${el.className || el.tagName} ${Math.round(r.left)}..${Math.round(r.right)} vs ${Math.round(rr.left)}..${Math.round(rr.right)}`);
              break;
            }
          }
          for (const sw of root.querySelectorAll('.s4v-row .s4v-sw')) {
            const row = sw.closest('.s4v-row');
            const lab = row.querySelector('.s4v-lab');
            const a = sw.getBoundingClientRect();
            const rowR = row.getBoundingClientRect();
            const l = lab.getBoundingClientRect();
            const centred = Math.abs((a.top + a.bottom) / 2 - (l.top + l.bottom) / 2) <= 3;
            const right = a.left >= l.right - 0.5 && rowR.right - a.right <= 2;
            if (!centred || !right) out.rows.push(`${sw.getAttribute('aria-label')}: centred ${centred}, right ${right}`);
          }
          const need = ['[data-testid=s4v-tile-mic]', '[data-testid=s4v-tile-speaker]', '[data-testid=s4v-tile-camera]', '[data-testid=s4v-tile-noise]',
            '[data-testid=s4v-mic-select]', '[data-testid=s4v-camera-select]', '[data-testid=s4v-test-sound]', '[data-testid=s4v-noise-off]',
            '[data-testid=s4v-noise-on]', '[data-testid=s4v-noise-strong]', '[data-testid=s4v-echo]', '[data-testid=s4v-agc]',
            '[data-testid=s4v-sensitivity]', '[data-testid=s4v-hear]', '[data-testid=s4v-mic-start]', '[data-testid=s4v-cam-start]',
            '[data-testid=s4v-mirror]', '[data-testid=s4v-join-switch]', '[data-testid=s4v-join-volume]', '[data-testid=s4v-join-try]',
            '[data-testid=s4v-msg-sounds]', '[data-testid=s4v-call-sounds]', '[data-testid=voice-app-sounds]', '[data-testid=s4v-reset]'];
          for (const s of need) if (!root.querySelector(s)) out.missing.push(s);
          out.speakerSelect = Boolean(root.querySelector('[data-testid=s4v-speaker-select]'));
          out.outputVolume = Boolean(root.querySelector('[data-testid=s4v-output-volume]'));
          out.ptt = Boolean(root.querySelector('[data-testid=s4v-ptt]'));
          out.resetVisible = [...root.querySelectorAll('[data-testid=s4v-reset]')].filter((b) => b.offsetParent).length;
          return out;
        });
        if (layout.overflow.length) fails.push(`${tag}: horizontal overflow ${layout.overflow.join(' | ')}`);
        if (layout.rows.length) fails.push(`${tag}: switch rows ${layout.rows.join(' | ')}`);
        if (layout.missing.length) fails.push(`${tag}: missing ${layout.missing.join(', ')}`);
        if (!layout.speakerSelect) fails.push(`${tag}: no speaker select`);
        if (vp.phone ? layout.outputVolume : !layout.outputVolume) fails.push(`${tag}: speaker volume ${layout.outputVolume ? 'shown on iPhone' : 'missing'}`);
        if (vp.bridge ? !layout.ptt : layout.ptt) fails.push(`${tag}: push-to-talk card ${layout.ptt ? 'shown outside the desktop app' : 'missing in the desktop app'}`);
        if (layout.resetVisible !== 1) fails.push(`${tag}: ${layout.resetVisible} visible reset buttons`);

        // ---- screenshots (scrolled in steps) ----
        const takeAll = async (suffix) => {
          const steps = await page.evaluate(() => {
            const sc = document.querySelector('.s4v').closest('.us-main-scroll');
            sc.scrollTop = 0;
            return Math.max(1, Math.ceil(sc.scrollHeight / Math.max(1, sc.clientHeight - 80)));
          });
          for (let i = 0; i < steps; i += 1) {
            await page.evaluate((n) => {
              const sc = document.querySelector('.s4v').closest('.us-main-scroll');
              sc.scrollTop = n * (sc.clientHeight - 80);
            }, i);
            await page.waitForTimeout(250);
            const file = path.join(OUT, `${tag}${suffix}-${i + 1}.png`);
            await page.screenshot({ path: file });
            shots.push(file);
          }
          await page.evaluate(() => { document.querySelector('.s4v').closest('.us-main-scroll').scrollTop = 0; });
        };
        await takeAll('');

        if (theme === 'dark') {
          // Mic test: the meter lights up, the tile shows "Çalışıyor".
          await page.click('[data-testid=s4v-mic-start]');
          const lit = await page.waitForFunction(() => document.querySelectorAll('#s4v-mic-test .s4v-lvl > span.on').length > 0, null, { timeout: 8000 }).then(() => true).catch(() => false);
          if (!lit) fails.push(`${tag}: mic test meter never lit`);
          if (!(await page.locator('#s4v-mic-test .s4v-chip', { hasText: 'Test sürüyor' }).count())) fails.push(`${tag}: no "Test sürüyor" chip`);
          if (!(await page.locator('[data-testid=s4v-tile-mic] .s4v-chip', { hasText: 'Çalışıyor' }).count())) fails.push(`${tag}: mic tile not "Çalışıyor"`);

          // Camera preview: plays, mirrored by default, the switch turns the mirror off.
          await page.click('[data-testid=s4v-cam-start]');
          const playing = await page.waitForFunction(() => { const v = document.querySelector('[data-testid=s4v-cam-video]'); return v && v.videoWidth > 0; }, null, { timeout: 8000 }).then(() => true).catch(() => false);
          if (!playing) fails.push(`${tag}: camera preview not playing`);
          if (!(await page.locator('[data-testid=s4v-cam-video].is-mirrored').count())) fails.push(`${tag}: front preview not mirrored by default`);
          await page.click('[data-testid=s4v-mirror]');
          if (await page.locator('[data-testid=s4v-cam-video].is-mirrored').count()) fails.push(`${tag}: mirror switch did not unmirror`);
          if ((await page.evaluate(() => localStorage.getItem('descall:cameraMirror'))) !== '0') fails.push(`${tag}: mirror choice not stored`);
          await page.click('[data-testid=s4v-mirror]');
          await page.locator('#s4v-mic-test').scrollIntoViewIfNeeded();
          await page.waitForTimeout(400);
          await takeAll('-live');

          // Speaker volume persists (not on iPhone).
          if (!vp.phone) {
            await page.locator('[data-testid=s4v-output-volume]').evaluate((el) => {
              const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
              set.call(el, '55');
              el.dispatchEvent(new Event('input', { bubbles: true }));
            });
            if ((await page.evaluate(() => localStorage.getItem('descall:outputVolume'))) !== '55') fails.push(`${tag}: speaker volume not stored`);
          }

          // Push to talk with a release delay (desktop app).
          if (vp.bridge) {
            await page.click('[data-testid=s4v-ptt-switch]');
            await page.locator('[data-testid=s4v-ptt-release]').evaluate((el) => {
              const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
              set.call(el, '300');
              el.dispatchEvent(new Event('input', { bubbles: true }));
            });
            const prof = await page.evaluate(() => JSON.parse(localStorage.getItem('descall:voiceProfile') || '{}'));
            if (!prof.pushToTalk || prof.pttReleaseDelayMs !== 300) fails.push(`${tag}: push to talk profile ${JSON.stringify(prof)}`);
            const timing = await page.evaluate(async () => {
              const ev = [];
              const on = (e) => ev.push({ down: e.detail?.down, at: performance.now() });
              window.addEventListener('descall:ptt', on);
              document.body.focus();
              const opts = { code: 'KeyM', key: 'M', ctrlKey: true, shiftKey: true, bubbles: true };
              window.dispatchEvent(new KeyboardEvent('keydown', opts));
              const upAt = performance.now();
              window.dispatchEvent(new KeyboardEvent('keyup', opts));
              await new Promise((r) => setTimeout(r, 500));
              window.removeEventListener('descall:ptt', on);
              const up = ev.find((x) => x.down === false);
              return { n: ev.length, wait: up ? up.at - upAt : -1 };
            });
            if (timing.n < 2 || timing.wait < 250) fails.push(`${tag}: push-to-talk release came after ${Math.round(timing.wait)} ms (want >= 300)`);

            // 4.6.x: the push-to-talk key is recorded, any key / combination / mouse side button.
            const binding = () => page.evaluate(() => JSON.parse(localStorage.getItem('descall:voiceProfile') || '{}').pttAccelerator);
            const capsText = () => page.locator('[data-testid=s4v-ptt-key]').innerText();
            await page.locator('#s4v-ptt').scrollIntoViewIfNeeded();
            await page.click('[data-testid=s4v-ptt-key]');
            if ((await page.getAttribute('[data-testid=s4v-ptt-key]', 'aria-pressed')) !== 'true') fails.push(`${tag}: recorder did not start`);
            await page.keyboard.press('Escape');
            if ((await binding()) !== 'mod+shift+m') fails.push(`${tag}: Esc changed the binding to ${await binding()}`);
            if ((await page.getAttribute('[data-testid=s4v-ptt-key]', 'aria-pressed')) !== 'false') fails.push(`${tag}: Esc did not stop recording`);
            await page.click('[data-testid=s4v-ptt-key]');
            await page.keyboard.press('CapsLock');
            if ((await binding()) !== 'CapsLock') fails.push(`${tag}: CapsLock recorded as ${await binding()}`);
            if (!/Caps Lock/.test(await capsText())) fails.push(`${tag}: caps show "${await capsText()}" for CapsLock`);
            await page.click('[data-testid=s4v-ptt-key]');
            await page.keyboard.down('Control');
            await page.keyboard.press('KeyB');
            await page.keyboard.up('Control');
            if ((await binding()) !== 'mod+KeyB') fails.push(`${tag}: Ctrl+B recorded as ${await binding()}`);
            await page.click('[data-testid=s4v-ptt-key]');
            await page.keyboard.down('Alt');
            await page.keyboard.up('Alt');
            if ((await binding()) !== 'AltLeft') fails.push(`${tag}: Alt alone recorded as ${await binding()}`);
            await page.click('[data-testid=s4v-ptt-key]');
            await page.evaluate(() => {
              const t = document.querySelector('.s4v-hint') || document.body;
              t.dispatchEvent(new MouseEvent('mousedown', { button: 3, bubbles: true, cancelable: true }));
              t.dispatchEvent(new MouseEvent('mouseup', { button: 3, bubbles: true, cancelable: true }));
            });
            if ((await binding()) !== 'Mouse4') fails.push(`${tag}: mouse back button recorded as ${await binding()}`);
            if (!/Mouse 4|Fare geri|Mouse back/.test(await capsText())) fails.push(`${tag}: caps show "${await capsText()}" for Mouse4`);
            const mouseTalk = await page.evaluate(async () => {
              const ev = [];
              const on = (e) => ev.push(e.detail?.down);
              window.addEventListener('descall:ptt', on);
              const down = new MouseEvent('mousedown', { button: 3, bubbles: true, cancelable: true });
              document.body.dispatchEvent(down);
              const up = new MouseEvent('mouseup', { button: 3, bubbles: true, cancelable: true });
              document.body.dispatchEvent(up);
              await new Promise((r) => setTimeout(r, 450));
              window.removeEventListener('descall:ptt', on);
              return { ev, downPrevented: down.defaultPrevented, upPrevented: up.defaultPrevented };
            });
            if (mouseTalk.ev[0] !== true || !mouseTalk.ev.includes(false)) fails.push(`${tag}: Mouse4 push to talk events ${JSON.stringify(mouseTalk.ev)}`);
            if (!mouseTalk.upPrevented) fails.push(`${tag}: Mouse4 release not kept from going back a page`);
            // A plain letter binding leaves text fields alone.
            await page.click('[data-testid=s4v-ptt-key]');
            await page.keyboard.press('KeyV');
            if ((await binding()) !== 'KeyV') fails.push(`${tag}: V recorded as ${await binding()}`);
            const typing = await page.evaluate(async () => {
              const ev = [];
              const on = (e) => ev.push(e.detail?.down);
              window.addEventListener('descall:ptt', on);
              const input = document.createElement('input');
              document.body.appendChild(input);
              input.focus();
              const k = new KeyboardEvent('keydown', { code: 'KeyV', key: 'v', bubbles: true, cancelable: true });
              input.dispatchEvent(k);
              input.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyV', key: 'v', bubbles: true }));
              const inField = ev.length;
              input.remove();
              document.body.focus();
              window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV', key: 'v', bubbles: true }));
              window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyV', key: 'v', bubbles: true }));
              await new Promise((r) => setTimeout(r, 450));
              window.removeEventListener('descall:ptt', on);
              return { inField, prevented: k.defaultPrevented, outside: ev.length };
            });
            if (typing.inField !== 0 || typing.prevented) fails.push(`${tag}: V push to talk fired while typing in a field ${JSON.stringify(typing)}`);
            if (typing.outside < 2) fails.push(`${tag}: V push to talk did not fire outside a field ${JSON.stringify(typing)}`);
            // AltGr (right Alt on Turkish keyboards; Windows sends Ctrl with it) records as Right Alt.
            await page.click('[data-testid=s4v-ptt-key]');
            await page.keyboard.down('Control');
            await page.keyboard.down('AltRight');
            await page.keyboard.up('Control');
            await page.keyboard.up('AltRight');
            if ((await binding()) !== 'AltRight') fails.push(`${tag}: AltGr recorded as ${await binding()}`);
            // Right click on the box: an honest message, recording goes on; Esc ends it.
            await page.click('[data-testid=s4v-ptt-key]');
            await page.click('[data-testid=s4v-ptt-key]', { button: 'right' });
            const note = (await page.locator('[data-testid=s4v-ptt-key-note]').innerText()).trim();
            if (!note) fails.push(`${tag}: no message for a right click`);
            if ((await page.getAttribute('[data-testid=s4v-ptt-key]', 'aria-pressed')) !== 'true') fails.push(`${tag}: right click stopped recording`);
            await page.keyboard.press('Escape');
            if ((await binding()) !== 'AltRight') fails.push(`${tag}: right click changed the binding to ${await binding()}`);
            // Back to the default key.
            await page.click('[data-testid=s4v-ptt-key-default]');
            if ((await binding()) !== 'mod+shift+m') fails.push(`${tag}: default key button left ${await binding()}`);
            if (await page.locator('[data-testid=s4v-ptt-key-default]').count()) fails.push(`${tag}: default key button still shown on the default key`);
            await page.click('[data-testid=s4v-ptt-key]');
            await page.waitForTimeout(250);
            const rf = path.join(OUT, `${tag}-ptt-recording.png`);
            await page.screenshot({ path: rf });
            shots.push(rf);
            await page.keyboard.down('Control');
            await page.keyboard.down('Shift');
            await page.keyboard.press('KeyM');
            await page.keyboard.up('Shift');
            await page.keyboard.up('Control');
            if ((await binding()) !== 'mod+shift+KeyM') fails.push(`${tag}: Ctrl+Shift+M recorded as ${await binding()}`);
            await page.locator('#s4v-ptt').scrollIntoViewIfNeeded();
            await page.waitForTimeout(300);
            const f = path.join(OUT, `${tag}-ptt.png`);
            await page.screenshot({ path: f });
            shots.push(f);
          }

          // Reset: asks first, cancel keeps the values, confirm resets them.
          await page.locator('[data-testid=s4v-reset]:visible').first().click();
          const dialog = page.locator('.g-alert');
          if (!(await dialog.waitFor({ timeout: 5000 }).then(() => true).catch(() => false))) {
            fails.push(`${tag}: reset did not ask first`);
          } else {
            await page.waitForTimeout(500);
            const f = path.join(OUT, `${tag}-reset-dialog.png`);
            await page.screenshot({ path: f });
            shots.push(f);
            await dialog.getByRole('button', { name: 'Varsayılanlara dön' }).click();
            await page.waitForTimeout(500);
            const after = await page.evaluate(() => ({
              vol: localStorage.getItem('descall:outputVolume'),
              mirror: localStorage.getItem('descall:cameraMirror'),
              prof: JSON.parse(localStorage.getItem('descall:voiceProfile') || '{}'),
            }));
            if (after.vol !== '100' || after.mirror !== '1' || after.prof.pushToTalk || after.prof.pttReleaseDelayMs !== 0 || after.prof.noiseMode !== 'on') {
              fails.push(`${tag}: reset left ${JSON.stringify(after)}`);
            }
          }

          // Leave the tab: every stream the tab started stops.
          if (vp.phone) {
            await page.locator('.s3-back, .us-text-back').first().click().catch(() => {});
          } else {
            await page.locator('.s3-row', { hasText: 'Görünüm' }).first().click();
          }
          await page.waitForTimeout(800);
          const live = await page.evaluate(() => (window.__captures || []).flatMap((c) => c.stream.getTracks()).filter((t) => t.readyState === 'live').length);
          if (live) fails.push(`${tag}: ${live} track(s) still live after leaving the tab`);
        }

        if (errors.length) fails.push(`${tag} page errors: ${[...new Set(errors)].join(' | ')}`);
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    await srv.close?.();
  }
  if (fails.length) { console.error('FAIL\n' + fails.map((f) => ' - ' + f).join('\n')); process.exit(1); }
  console.log(`settings v4 voice e2e ok (${shots.length} shots in ${OUT})`);
}

main().catch((e) => { console.error(e); process.exit(1); });
