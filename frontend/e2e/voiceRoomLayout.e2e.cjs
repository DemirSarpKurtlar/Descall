'use strict';

/**
 * Desktop server voice room under html.glass-desktop (owner report, Dec 2026):
 *   1. members panel docked + voice channel: the room must fill the whole main panel
 *      (no darker slab under it, no hard horizontal edge),
 *   2. camera / screen share tiles: no bright 1 px lines on the left / right edges,
 *   3. no lighter vertical strip along the left edge of the main panel.
 *
 * Real built app against the local mock backend (perf/mockBackend.cjs) plus a tiny
 * server voice relay (join / offer / answer / ice / media-state) so a second page can
 * join the same room with a fake camera. Every other URL is aborted, nothing leaves the
 * machine. Synthetic data only.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/voiceRoomLayout.e2e.cjs [--dist=dist-e2e] [--out=/tmp/voice-room-layout] [--sizes=1450x980,1920x1080] [--themes=dark,light] [--dpr=1.25]
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-voice-room-layout');
const PORT = Number(args.port || 5361);
const SIZES = String(args.sizes || '1450x980,1920x1080').split(',').map((s) => s.split('x').map(Number));
const THEMES = String(args.themes || 'dark,light').split(',');

function silenceWav(seconds, rate) {
  const n = seconds * rate; const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}
// Windows display scaling (1.25 / 1.5) is where sub-pixel tile edges show; screenshots stay 1x.
const DPR = Number(args.dpr || 1.25);
const SHOT_PREFIX = args.prefix ? `${args.prefix}-` : '';

const S = mock.SERVERS[1];
const TEXT = S.channels.find((c) => c.type === 'text');
const VOICE = S.channels.find((c) => c.type === 'voice');
const TOKENS = { 'e2e.fake.token': mock.ME, 'e2e.peer.token': mock.PEER };
const pub = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: null });

function voiceRelay() {
  const seats = new Map(); // channelId -> Map(userId -> { socket, state })
  return (socket) => {
    const me = TOKENS[socket.handshake?.auth?.token] || mock.ME;
    const room = (ch) => { if (!seats.has(ch)) seats.set(ch, new Map()); return seats.get(ch); };
    const toUser = (ch, uid, ev, payload) => { const s = room(ch).get(String(uid)); if (s) s.socket.emit(ev, payload); };
    const toOthers = (ch, ev, payload) => { for (const [uid, s] of room(ch)) if (uid !== String(me.id)) s.socket.emit(ev, payload); };
    socket.on('server:voice:join', ({ serverId, channelId } = {}) => {
      const r = room(channelId);
      const others = [...r.entries()].filter(([uid]) => uid !== String(me.id)).map(([, s]) => ({ ...s.user, ...s.state }));
      r.set(String(me.id), { socket, user: pub(me), state: { muted: false, deafened: false, cameraOn: false } });
      socket.emit('server:voice:joined', { channelId, serverId, channelName: VOICE.name, channelType: 'voice', participants: others, canSpeak: true, canStream: true });
      toOthers(channelId, 'server:voice:member-joined', { channelId, user: pub(me) });
    });
    socket.on('server:voice:leave', ({ channelId } = {}) => {
      room(channelId).delete(String(me.id));
      toOthers(channelId, 'server:voice:member-left', { channelId, userId: me.id });
    });
    for (const ev of ['offer', 'answer', 'ice']) {
      socket.on(`server:voice:${ev}`, (p = {}) => toUser(p.channelId, p.toUserId, `server:voice:${ev}`, { ...p, fromUserId: me.id, fromUser: pub(me) }));
    }
    socket.on('server:voice:media-state', (p = {}) => {
      const seat = room(p.channelId).get(String(me.id));
      if (seat) seat.state = { ...seat.state, muted: !!p.muted, cameraOn: !!p.cameraOn, deafened: !!p.deafened };
      toOthers(p.channelId, 'server:voice:media-state', { ...p, userId: me.id });
    });
    for (const ev of ['camera:start', 'camera:stop', 'screen:start', 'screen:stop']) {
      socket.on(`server:voice:${ev}`, (p = {}) => toOthers(p.channelId, `server:voice:${ev}`, { ...p, userId: me.id, fromUserId: me.id }));
    }
    socket.on('disconnect', () => { for (const [ch, r] of seats) if (r.get(String(me.id))?.socket === socket) { r.delete(String(me.id)); toOthers(ch, 'server:voice:member-left', { channelId: ch, userId: me.id }); } });
  };
}

const extraApi = (p) => {
  if (/\/webrtc\/media-config$/.test(p)) return { mode: 'mesh' };
  if (/\/webrtc\/ice-config$/.test(p)) return { iceServers: [] };
  return undefined;
};

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi, onSocket: voiceRelay() });
  const base = `http://127.0.0.1:${srv.port}`;
  // Silent fake microphone: Chrome's default fake mic beeps, which lights the (intended)
  // 3 px speaking ring on the tiles; the seam probe measures bare video edges.
  const silentWav = path.join(OUT, 'silence.wav');
  fs.writeFileSync(silentWav, silenceWav(2, 48000));
  const browser = await pw.chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${silentWav}`, '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--auto-select-desktop-capture-source=Entire screen', '--auto-accept-this-tab-capture'],
  });
  const fails = [];
  const notes = [];

  const newPage = async (theme, size, who) => {
    const user = who === 'peer' ? mock.PEER : mock.ME;
    const token = who === 'peer' ? 'e2e.peer.token' : 'e2e.fake.token';
    const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme === 'light' ? 'light' : 'dark', deviceScaleFactor: DPR, permissions: ['camera', 'microphone'] });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (/\/auth\/me$/.test(new URL(url, base).pathname) && url.startsWith(base)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user }) });
      if (/^(data|blob):/.test(url) || url.startsWith(base)) return r.continue();
      return r.abort();
    });
    await ctx.addInitScript(([api, me, tok, th]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', tok);
      localStorage.setItem('descall_user', JSON.stringify(me));
      localStorage.setItem('descall.serverMembersPanel.v1', '1');
    }, [base, user, token, theme]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => notes.push(`${who} pageerror: ${String(e.message || e).slice(0, 160)}`));
    return { ctx, page };
  };

  const noSplash = (page) => page.waitForFunction(() => !document.querySelector('#boot-splash, .boot-splash, [data-boot-splash]'), null, { timeout: 15000 }).catch(() => {});
  const setTheme = (page, theme) => page.evaluate((t) => {
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.classList.toggle('theme-light', t === 'light');
    document.documentElement.setAttribute('data-palette', t);
  }, theme);
  const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${SHOT_PREFIX}${name}.png`), scale: 'css' }).catch(() => {});

  // Geometry of the room inside the main panel: the room must reach the panel bottom
  // and nothing else may paint a band under it or a strip along its left edge.
  const measure = (page) => page.evaluate(() => {
    const main = document.querySelector('.main-panel');
    const room = document.querySelector('.server-voice-room');
    const shell = document.querySelector('.chat-panel-shell');
    const members = document.querySelector('.chat-panel-shell > .members-panel');
    const r = (el) => (el ? (({ x, y, width, height, bottom, right }) => ({ x, y, width, height, bottom, right }))(el.getBoundingClientRect()) : null);
    const kids = main ? [...main.children].map((c) => ({ cls: String(c.className).slice(0, 60), ...r(c) })) : [];
    return { theme: document.documentElement.dataset.theme, glass: document.documentElement.classList.contains('glass-desktop'), docked: shell?.classList.contains('is-members-docked'), main: r(main), room: r(room), members: r(members), membersVisible: members ? getComputedStyle(members).display !== 'none' : false, kids };
  });

  const checkLayout = (m, label) => {
    if (!m.glass) fails.push(`${label}: html.glass-desktop not set`);
    if (!m.main || !m.room) { fails.push(`${label}: no main panel / voice room`); return; }
    const gap = Math.round(m.main.bottom - m.room.bottom);
    if (gap > 1) fails.push(`${label}: voice room ends ${gap}px above the main panel bottom`);
    const left = Math.round(m.room.x - m.main.x);
    if (left > 1) fails.push(`${label}: voice room starts ${left}px right of the main panel edge`);
    const extra = m.kids.filter((k) => k.height > 4 && !/server-voice-room|chat-panel-bg|chat-top-chrome/.test(k.cls));
    if (extra.length) fails.push(`${label}: extra blocks in the main panel next to the room: ${JSON.stringify(extra)}`);
  };

  // Bug 3: luminance a few px inside the main panel's left edge vs 60 px in, on an empty
  // row of the room (85 % down, left of the dock). A lit strip reads brighter at the edge.
  const stripProbe = async (page, label) => {
    const m = await measure(page);
    if (!m.main) return;
    const y = Math.round(m.main.y + m.main.height * 0.85);
    const buf = await page.screenshot({ clip: { x: Math.round(m.main.x), y: y - 8, width: 120, height: 16 }, scale: 'css' });
    const res = await page.evaluate(async (b64) => {
      const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      const col = (x) => { let s = 0; for (let yy = 0; yy < c.height; yy++) { const i = (yy * c.width + x) * 4; s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; } return s / c.height; };
      let edge = 0; for (let x = 3; x <= 30; x++) edge = Math.max(edge, col(x));
      return { edge, inner: col(70) };
    }, buf.toString('base64'));
    const lift = Math.round((res.edge - res.inner) * 10) / 10;
    notes.push(`${label}: left strip lift +${lift} (edge ${Math.round(res.edge)}, 70px in ${Math.round(res.inner)})`);
    if (lift > 4) fails.push(`${label}: lighter strip along the main panel's left edge (+${lift})`);
  };

  // Bug 1: while the view switches text channel -> voice room (members panel leaving with
  // its exit animation), the main panel must keep the full height and the members panel
  // must never sit below it.
  const transitionProbe = async (page, label) => {
    const samples = await page.evaluate(() => new Promise((resolve) => {
      const out = []; const t0 = performance.now();
      const tick = () => {
        const main = document.querySelector('.main-panel'); const slot = document.querySelector('.chat-panel-shell');
        const aside = document.querySelector('.chat-panel-shell > .members-panel');
        if (main && slot) {
          const mb = main.getBoundingClientRect(); const sb = slot.getBoundingClientRect(); const ab = aside?.getBoundingClientRect();
          out.push({ t: Math.round(performance.now() - t0), mainH: Math.round(mb.height), shellH: Math.round(sb.height), asideTop: ab ? Math.round(ab.top) : null, mainBottom: Math.round(mb.bottom) });
        }
        if (performance.now() - t0 < 700) requestAnimationFrame(tick); else resolve(out);
      };
      requestAnimationFrame(tick);
    }));
    const bad = samples.filter((s) => s.mainH < s.shellH - 1 || (s.asideTop != null && s.asideTop >= s.mainBottom - 1));
    notes.push(`${label}: ${samples.length} frames sampled, ${bad.length} with a short main panel / members panel under it${bad[0] ? ` (first ${JSON.stringify(bad[0])})` : ''}`);
    if (bad.length) fails.push(`${label}: main panel shrank to ${bad[0].mainH}/${bad[0].shellH}px while the members panel left (members panel top ${bad[0].asideTop})`);
  };

  // Bug 2: sample the outermost pixel columns of every video tile over ~3 s. They must
  // never be brighter than the video interior next to them (a white seam).
  const seamProbe = async (page, label) => {
    const frames = 24;
    let worst = 0; let worstWhere = '';
    for (let f = 0; f < frames; f++) {
      const tiles = await page.evaluate(() => [...document.querySelectorAll('.server-voice-tile.has-video, .server-voice-screen')].map((el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, cls: el.className }; }));
      if (!tiles.length) { if (f === 0) fails.push(`${label}: no video tile to probe`); return; }
      for (const t of tiles) {
        const clip = { x: Math.floor(t.x) - 2, y: Math.round(t.y + t.h * 0.25), width: Math.ceil(t.w) + 4, height: Math.round(t.h * 0.5) };
        const buf = await page.screenshot({ clip, scale: 'device' });
        const dpr = await page.evaluate(() => window.devicePixelRatio);
        const res = await page.evaluate(async ([b64, dpr]) => {
          const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
          const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
          const g = c.getContext('2d'); g.drawImage(img, 0, 0);
          const d = g.getImageData(0, 0, c.width, c.height).data;
          const colMean = (x) => { let s = 0; for (let y = 0; y < c.height; y++) { const i = (y * c.width + x) * 4; s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; } return s / c.height; };
          const cols = []; for (let x = 0; x < c.width; x++) cols.push(colMean(x));
          // A seam = a column at the tile edge (first / last 5 px inside) brighter than the
          // video 6-10 px in AND brighter than the room outside the tile.
          const px = (n) => Math.round(n * dpr);
          const edge = (from, dir) => {
            let peak = 0;
            for (let k = 0; k < px(5); k++) {
              const x = from + dir * k; const inner = cols[from + dir * px(9)]; const outer = cols[from - dir * px(1)];
              if (x < 0 || x >= cols.length || inner == null || outer == null) continue;
              peak = Math.max(peak, cols[x] - Math.max(inner, outer));
            }
            return peak;
          };
          const prof = (from, dir) => Array.from({ length: px(12) }, (_, k) => Math.round(cols[from + dir * k] ?? -1));
          return { left: edge(px(2), 1), right: edge(c.width - 1 - px(2), -1), lp: prof(0, 1), rp: prof(c.width - 1, -1) };
        }, [buf.toString('base64'), dpr]);
        const v = Math.max(res.left, res.right);
        if (v > worst) { worst = v; worstWhere = `${t.cls.split(' ').slice(0, 3).join('.')} frame ${f} (${res.left > res.right ? 'left' : 'right'}) cols from outside ${(res.left > res.right ? res.lp : res.rp).join(',')}`; }
      }
      await page.waitForTimeout(110);
    }
    notes.push(`${label}: brightest edge seam +${Math.round(worst * 10) / 10} (${worstWhere})`);
    if (worst > 12) fails.push(`${label}: bright seam on a video tile edge (+${Math.round(worst)} at ${worstWhere})`);
  };

  try {
    for (const theme of THEMES) {
      for (const size of SIZES) {
        const tag = `${theme}-${size[0]}x${size[1]}`;
        const a = await newPage(theme, size, 'me');
        await a.page.goto(`${base}/servers/${S.id}/${TEXT.id}`, { waitUntil: 'load' });
        await a.page.locator('.header-right button[aria-label="Üyeler"]').first().waitFor({ timeout: 20000 }).catch(() => fails.push(`${tag}: app did not open the text channel`));
        await noSplash(a.page);
        await setTheme(a.page, theme);
        await a.page.waitForTimeout(800);
        // Text channel -> voice channel with the members panel docked.
        if (!(await a.page.locator('.chat-panel-shell.is-members-docked').count())) fails.push(`${tag}: members panel not docked in the text channel`);
        await shot(a.page, `${tag}-0-text-members`);
        const probe = transitionProbe(a.page, `${tag} text -> voice`);
        await a.page.locator('.app-sidebar, aside, nav').getByText(VOICE.name, { exact: true }).first().click().catch(() => fails.push(`${tag}: no voice channel ${VOICE.name} in the list`));
        // Inside the members panel's 200 ms exit: the frame the owner saw.
        await shot(a.page, `${tag}-0b-switch-frame`);
        await probe;
        await a.page.waitForSelector('.server-voice-room', { timeout: 10000 }).catch(() => fails.push(`${tag}: voice room did not open`));
        await a.page.waitForTimeout(900);
        let m = await measure(a.page);
        notes.push(`${tag} before join: ${JSON.stringify({ docked: m.docked, membersVisible: m.membersVisible, main: m.main, room: m.room, members: m.members })}`);
        checkLayout(m, `${tag} before join`);
        await stripProbe(a.page, `${tag} before join`);
        await shot(a.page, `${tag}-1-voice-before-join`);

        // Join, then a second member joins with the camera on.
        await a.page.locator('.server-voice-dock-btn.join').first().click().catch(() => fails.push(`${tag}: no join button`));
        await a.page.waitForSelector('.server-voice-dock-btn.leave', { timeout: 15000 }).catch(() => fails.push(`${tag}: join did not finish`));
        await a.page.waitForTimeout(700);
        m = await measure(a.page);
        checkLayout(m, `${tag} joined`);
        await stripProbe(a.page, `${tag} joined`);
        await shot(a.page, `${tag}-2-joined`);

        const b = await newPage(theme, [1280, 800], 'peer');
        await b.page.goto(`${base}/servers/${S.id}/${VOICE.id}`, { waitUntil: 'load' });
        await b.page.waitForSelector('.server-voice-dock-btn.join', { timeout: 20000 }).catch(() => fails.push(`${tag}: peer has no join button`));
        await noSplash(b.page);
        await b.page.locator('.server-voice-dock-btn.join').first().click().catch(() => {});
        await b.page.waitForSelector('.server-voice-dock-btn.leave', { timeout: 15000 }).catch(() => fails.push(`${tag}: peer join did not finish`));
        await b.page.waitForTimeout(800);
        // Camera on both sides (local preview tile + remote camera tile).
        const camBtn = (p) => p.locator('.server-voice-dock-btn[aria-label="Kamerayı Aç"]').first();
        await camBtn(b.page).evaluate((el) => el.click(), null, { timeout: 8000 }).catch(() => fails.push(`${tag}: peer camera button missing`));
        await camBtn(a.page).evaluate((el) => el.click(), null, { timeout: 8000 }).catch(() => fails.push(`${tag}: camera button missing`));
        await a.page.waitForFunction(() => document.querySelectorAll('.server-voice-tile.has-video').length >= 2, null, { timeout: 15000 })
          .catch(async () => notes.push(`${tag}: video tiles ${await a.page.locator('.server-voice-tile.has-video').count()}`));
        await a.page.waitForTimeout(1200);
        m = await measure(a.page);
        checkLayout(m, `${tag} camera`);
        await shot(a.page, `${tag}-3-camera`);
        await seamProbe(a.page, `${tag} camera`);
        // Toggle the members panel off and on in the room (resize of the main panel).
        await a.page.locator('.header-right button[aria-label="Üyeler"]').first().click().catch(() => {});
        await a.page.waitForTimeout(700);
        m = await measure(a.page);
        checkLayout(m, `${tag} members open`);
        await stripProbe(a.page, `${tag} members open`);
        await shot(a.page, `${tag}-4-members-open`);
        // Screen share from the peer (fake display capture): the share card + tile.
        await b.page.locator('.server-voice-dock-btn[aria-label="Ekranı Paylaş"]').first().evaluate((el) => el.click(), null, { timeout: 8000 }).catch(() => notes.push(`${tag}: peer share button missing`));
        // The quality window opens first; start from it.
        await b.page.getByText('Paylaşmaya başla', { exact: true }).first().evaluate((el) => el.closest('button')?.click(), null, { timeout: 5000 }).catch(() => {});
        const shared = await a.page.waitForSelector('.server-voice-screen video, .server-voice-tile.is-screen-share', { timeout: 12000 }).then(() => true, () => false);
        if (shared) {
          await a.page.waitForTimeout(1200);
          await shot(a.page, `${tag}-5-share`);
          await seamProbe(a.page, `${tag} share`);
        } else notes.push(`${tag}: screen share did not reach the room (fake capture unavailable)`);
        await a.page.locator('.header-right button[aria-label="Üyeler"]').first().click().catch(() => {});
        await a.page.waitForTimeout(700);
        await a.page.setViewportSize({ width: size[0] - 137, height: size[1] - 61 });
        await a.page.waitForTimeout(700);
        m = await measure(a.page);
        checkLayout(m, `${tag} resized`);
        await seamProbe(a.page, `${tag} resized`);
        await b.ctx.close();
        await a.ctx.close();
      }
    }
  } finally {
    await browser.close();
    srv.close();
  }
  for (const n of notes) console.log(`  . ${n}`);
  if (fails.length) {
    console.error(`voiceRoomLayout: ${fails.length} failure(s)`);
    for (const f of fails) console.error(`  x ${f}`);
    process.exit(1);
  }
  console.log(`voiceRoomLayout: ok (${OUT})`);
}

main().catch((e) => { console.error(e); process.exit(1); });
