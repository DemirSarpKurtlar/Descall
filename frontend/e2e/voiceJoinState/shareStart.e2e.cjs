'use strict';

/**
* Screen share start repro (owner 17 Dec 2026: "ekran paylaşma bazen aşırı uzun sürüyor, bazen tekrar basmam gerekiyor").
 * Based on the relay of (Dec 2026): does the call audio survive a screen share with
 * audio? Real built app, two Chromium browsers in one server voice channel (mesh) through a
 * small relay that behaves like backend/socket/serverVoiceHandlers.js for offer / answer /
 * ice / screen start + stop. Each browser has its own fake microphone (a voice-like signal),
 * the peer shares its screen with audio (Chromium fake display capture), then stops.
 *
 * Checked on both sides before, during and after the share, from getStats and the DOM:
 *   - the other member's MIC receiver keeps decoding audio (totalAudioEnergy grows);
 *   - the voice <audio> element of that member still plays the mic track (not the share);
 *   - the sharer's own mic sender keeps sending (bytesSent grows, track live + enabled);
 *   - Opus fmtp per audio m-line: the mic line stays voice (useinbandfec, mono).
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/screenShareAudio/serverVoice.e2e.cjs [--dist=dist-e2e]
 *
 * Dec 2026, 12 s start budget (owner pick "12 sn, sonra Tekrar dene"):
 *   --scenario=timeout-retry   desktop bridge stub (glass picker, Electron fast list without
 *                              thumbnails + progressive pictures), the first capture hangs 14 s:
 *                              the start card says "hazırlanıyor", fails at 12 s with Tekrar dene,
 *                              the late capture is stopped, Tekrar dene shares; screen:telemetry
 *                              timeout + ok (retry) reach the relay. Also checks the first mesh
 *                              join plays the join sound (it was handled as a rejoin).
 *   --shots=<dir>              card screenshots (desktop dark; --mobile = iPhone 393x852)
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const mock = require('../perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const DIST = path.resolve(args.dist || path.join(__dirname, '../../dist-e2e'));
const PORT = Number(args.port || 5361);
const S = mock.SERVERS[1];
const VOICE = S.channels.find((c) => c.type === 'voice');
const ANSWER_DELAY = Number(args['answer-delay'] || 0);
const LOG = [];
const TELEMETRY = [];
const T0 = { at: Date.now() };
const DESKTOP = args.scenario === 'timeout-retry';
const SHOTS = args.shots ? path.resolve(args.shots) : null;
const MOBILE = Boolean(args.mobile);
const TOKENS = { 'e2e.fake.token': mock.ME, 'e2e.peer.token': mock.PEER };
const pub = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: null });

/** Voice-like test signal: harmonics of f0 with formant weights, syllables at ~4 Hz, short pauses. */
function voiceWav(seconds, rate, f0) {
  const n = seconds * rate; const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  const formants = [[700, 130], [1200, 90], [2600, 160]];
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const vib = f0 * (1 + 0.03 * Math.sin(2 * Math.PI * 5 * t));
    let s = 0;
    for (let h = 1; h * f0 < 4000; h++) {
      const f = h * vib;
      let w = 0;
      for (const [fc, bw] of formants) w += 1 / (1 + ((f - fc) / bw) ** 2);
      s += w * Math.sin(2 * Math.PI * f * t + h);
    }
    const syl = Math.max(0, Math.sin(2 * Math.PI * 3.7 * t)) ** 0.6;
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, 0.18 * s * syl)) * 32000), 44 + i * 2);
  }
  return b;
}

function voiceRelay() {
  const seats = new Map();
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
      socket.on(`server:voice:${ev}`, (p = {}) => {
        const fwd = () => toUser(p.channelId, p.toUserId, `server:voice:${ev}`, { ...p, fromUserId: me.id, fromUser: pub(me) });
        if (ev !== 'ice') LOG.push(`${Date.now() - T0.at}ms ${String(me.id).slice(-3)} ${ev}${p.screen ? ' +screen' : ''}`);
        if (ev === 'answer' && ANSWER_DELAY) setTimeout(fwd, ANSWER_DELAY); else fwd();
      });
    }
    socket.on('screen:telemetry', (p = {}) => { TELEMETRY.push({ who: String(me.id).slice(-3), ...p }); });
    socket.on('server:voice:media-state', (p = {}) => {
      toOthers(p.channelId, 'server:voice:media-state', { ...p, userId: me.id });
    });
    // Like the backend: screen:start -> screen:started (after an async DB check), stop -> stopped.
    socket.on('server:voice:screen:start', (p = {}) => LOG.push(`${Date.now() - T0.at}ms ${String(me.id).slice(-3)} screen:start`) && setTimeout(() => toOthers(p.channelId, 'server:voice:screen:started', { channelId: p.channelId, fromUserId: String(me.id), fromUser: pub(me), ...(p.screen ? { screen: p.screen } : {}) }), Number(process.env.E2E_SCREEN_START_DELAY_MS || 40)));
    socket.on('server:voice:screen:stop', (p = {}) => toOthers(p.channelId, 'server:voice:screen:stopped', { channelId: p.channelId, fromUserId: String(me.id) }));
    socket.on('disconnect', () => { for (const [ch, r] of seats) if (r.get(String(me.id))?.socket === socket) { r.delete(String(me.id)); toOthers(ch, 'server:voice:member-left', { channelId: ch, userId: me.id }); } });
  };
}


const extraApi = (p) => {
  if (/\/webrtc\/media-config$/.test(p)) return { mode: 'mesh' };
  if (/\/webrtc\/ice-config$/.test(p)) return { iceServers: [] };
  return undefined;
};
const PROBE = () => {
  const Orig = window.RTCPeerConnection;
  window.__pcs = [];
  window.RTCPeerConnection = function (...a) { const pc = new Orig(...a); window.__pcs.push(pc); return pc; };
  window.RTCPeerConnection.prototype = Orig.prototype;
  Object.setPrototypeOf(window.RTCPeerConnection, Orig);
  window.__gdm = 0; window.__gdmLive = [];
  const md = navigator.mediaDevices; const og = md.getDisplayMedia.bind(md);
  // --scenario=card-web: a slow first applyConstraints (the "prepare" step) and a failing capture.
  const oac = MediaStreamTrack.prototype.applyConstraints;
  MediaStreamTrack.prototype.applyConstraints = async function (...a) { if (this.kind === 'video' && window.__slowApply) { const ms = window.__slowApply; window.__slowApply = 0; await new Promise((r) => setTimeout(r, ms)); } return oac.apply(this, a); };
  md.getDisplayMedia = async (c) => { if (window.__gdmFail) { const e = new Error('Could not start video source'); e.name = window.__gdmFail; throw e; } window.__gdm += 1; const d = (window.__gdmDelays && window.__gdmDelays.length) ? window.__gdmDelays.shift() : window.__gdmDelay; if (d) await new Promise((r) => setTimeout(r, d)); const s = await og(c); window.__gdmLive.push(s); return s; };
  // Sounds the app plays (audioManager elements): the first mesh join must play channel-join.
  window.__sounds = [];
  const op = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...a) { try { const src = this.currentSrc || this.src || ''; if (/\.mp3/.test(src)) window.__sounds.push(src.split('/').pop()); } catch { /* ignore */ } return op.apply(this, a); };
  window.__video = async () => {
    let frames = 0; let sig = [];
    for (const pc of window.__pcs.filter((p) => p.connectionState !== 'closed')) {
      sig.push(pc.signalingState);
      (await pc.getStats()).forEach((s) => { if (s.type === 'inbound-rtp' && s.kind === 'video') frames += s.framesDecoded || 0; });
    }
    const live = window.__gdmLive.reduce((n, s) => n + s.getVideoTracks().filter((t) => t.readyState === 'live').length, 0);
    return { frames, sig: sig.join(','), gdm: window.__gdm, liveCaptures: live, sharing: Boolean(document.querySelector('.server-voice-dock-btn.is-live[aria-label="Ekran paylaşımını durdur"]')) };
  };
};

// Desktop bridge stub (Electron / Tauri glass picker path): every unknown member is a no-op.
const DESKTOP_STUB = () => {
  const thumb = (c) => { const cv = document.createElement('canvas'); cv.width = 32; cv.height = 20; const x = cv.getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 32, 20); x.fillStyle = '#fff'; x.fillRect(4, 4, 24, 3); return cv.toDataURL('image/png'); };
  window.__srcCalls = [];
  const list = (withThumbs) => [
    { id: 'screen:1:0', name: 'Ekran 1', thumbnailDataURL: withThumbs ? thumb('#2b3a7a') : '', appIconDataURL: null },
    { id: 'window:42:0', name: 'Oyun', thumbnailDataURL: withThumbs ? thumb('#7a2b4a') : '', appIconDataURL: withThumbs ? thumb('#f5a524') : null },
  ];
  const base = {
    isElectron: true,
    platform: 'win32',
    zoom: { get: () => 1, set() {} },
    getPrefersReducedTransparency: () => false,
    scanProcesses: () => Promise.resolve([]),
    getScreenSources: async (o) => { window.__srcCalls.push(o || null); const fast = o && o.thumbnails === false; if (!fast) await new Promise((r) => setTimeout(r, Number(window.__thumbDelay || 0))); return list(!fast); },
    selectDisplaySource: async () => ({ ok: true, audio: 'exclude-self' }),
  };
  // Same stand-in as e2e/callReturnBar.e2e.cjs: every other member answers.
  window.electronAPI = new Proxy(base, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k !== 'string') return undefined;
      if (/^on[A-Z]/.test(k)) return () => () => {};
      return () => Promise.resolve(null);
    },
  });
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'share-start-'));
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi, onSocket: voiceRelay() });
  const base = `http://127.0.0.1:${srv.port}`;
  const launch = (f0, name) => { const wav = path.join(tmp, `${name}.wav`); fs.writeFileSync(wav, voiceWav(4, 48000, f0));
    return pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--auto-select-desktop-capture-source=Entire screen', '--auto-accept-this-tab-capture'] }); };
  const browsers = [await launch(130, 'me'), await launch(210, 'peer')];
  const open = async (browser, who) => {
    const user = who === 'peer' ? mock.PEER : mock.ME; const token = who === 'peer' ? 'e2e.peer.token' : 'e2e.fake.token';
    const phone = MOBILE && who === 'peer';
    const ctx = await browser.newContext({ viewport: phone ? { width: 393, height: 852 } : { width: 1400, height: 900 }, deviceScaleFactor: phone ? 3 : 1, colorScheme: 'dark', locale: 'tr-TR', timezoneId: 'Europe/Istanbul', permissions: ['camera', 'microphone'] });
    // The desktop bridge makes the app talk to the production host: answer it from the mock.
    const PROD = /^https:\/\/(des-call\.onrender\.com|api\.descall\.com|descall\.com)(\/.*)?$/;
    await ctx.route('**/*', async (r) => { const url = r.request().url();
      const prod = PROD.exec(url);
      if (prod) {
        if (/\/auth\/me$/.test(prod[2] || '')) return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' }, body: JSON.stringify({ user }) });
        try { const res = await r.fetch({ url: base + (prod[2] || '/') }); return r.fulfill({ response: res, headers: { ...res.headers(), 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' } }); } catch { return r.abort(); }
      }
      if (url.startsWith(base) && /\/auth\/me$/.test(new URL(url).pathname)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user }) });
      if (/^(data|blob):/.test(url) || url.startsWith(base)) return r.continue(); return r.abort(); });
    await ctx.addInitScript(([api, me, tok]) => { window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr'); localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', tok); localStorage.setItem('descall_user', JSON.stringify(me)); }, [base, user, token]);
    await ctx.addInitScript(PROBE);
    if (DESKTOP && who === 'peer') {
      await ctx.addInitScript(DESKTOP_STUB);
      await ctx.addInitScript((d) => { window.__gdmDelays = d; window.__thumbDelay = 700; }, [Number(args['first-gdm-delay'] || 14000)]);
    }
    await ctx.addInitScript((d) => { window.__gdmDelay = d; }, Number(args['gdm-delay'] || 0));
    const page = await ctx.newPage();
    await page.goto(`${base}/servers/${S.id}/${VOICE.id}`, { waitUntil: 'load' });
    await page.waitForSelector('.server-voice-dock-btn.join', { timeout: 25000 });
    await page.locator('.server-voice-dock-btn.join').first().click();
    await page.waitForSelector('.server-voice-dock-btn.leave', { timeout: 15000 });
    return { page, who };
  };
  const shareBtn = (P) => P.page.locator('.server-voice-dock-btn[aria-label="Ekranı Paylaş"], .server-voice-dock-btn[aria-label="Ekran paylaşımını durdur"]').first();
  const clickShare = async (P) => { await shareBtn(P).evaluate((el) => el.click()); };
  const clickStart = async (P) => { await P.page.getByText('Paylaşmaya başla', { exact: true }).first().evaluate((el) => el.closest('button')?.click(), null, { timeout: 5000 }).catch(() => LOG.push('no start button')); };
  const result = { scenario: args.scenario || 'normal', answerDelay: ANSWER_DELAY };
  try {
    const A = await open(browsers[0], 'me');
    const B = await open(browsers[1], 'peer');
    await A.page.waitForFunction(() => window.__pcs.some((pc) => pc.connectionState === 'connected'), null, { timeout: 25000 });
    await sleep(2500);
    const timeline = [];
    const watch = async (ms) => { const t1 = Date.now(); let last = null;
      while (Date.now() - t1 < ms) { const [a, b] = await Promise.all([A.page.evaluate(() => window.__video()), B.page.evaluate(() => window.__video())]);
        const row = { t: Date.now() - T0.at, viewerFrames: a.frames, viewerSig: a.sig, sharerSig: b.sig, sharerUiSharing: b.sharing, gdmCalls: b.gdm, liveCaptures: b.liveCaptures };
        const key = JSON.stringify({ ...row, t: 0, viewerFrames: row.viewerFrames > 0 });
        if (key !== last) { timeline.push(row); last = key; }
        await sleep(100); } };
    const sc = result.scenario;
    // First mesh join plays the join sound (it was handled as a rejoin: report 07 side finding).
    result.joinSounds = { me: await A.page.evaluate(() => window.__sounds.filter((x) => /channel-join/.test(x)).length), peer: await B.page.evaluate(() => window.__sounds.filter((x) => /channel-join/.test(x)).length) };
    T0.at = Date.now();
    if (sc === 'normal') {
      await clickShare(B); await clickStart(B); await watch(8000);
    } else if (sc === 'double') {
      // Impatient user: the share does not appear at once, so the button is pressed again.
      await clickShare(B); await clickStart(B); await sleep(150); await clickShare(B); await clickStart(B); await watch(8000);
    } else if (sc === 'double-uvp') {
      // Bottom-left panel share button (no quality window), pressed twice 120 ms apart.
      const pill = B.page.locator('.uvp-pill').first();
      await pill.evaluate((el, gap) => { el.click(); setTimeout(() => el.click(), gap); }, Number(args.gap || 120));
      await watch(9000);
    } else if (sc === 'timeout-retry') {
      const shot = async (name) => { if (SHOTS) { await B.page.screenshot({ path: path.join(SHOTS, `${name}${MOBILE ? '-iphone' : '-desktop'}.png`) }); } };
      const pickTile = async () => {
        await B.page.waitForSelector('.electron-screen-picker-item', { timeout: 8000 });
        result.pickerFirstTileLoading = await B.page.evaluate(() => Boolean(document.querySelector('.electron-screen-picker-item.is-loading')));
        if (result.pickerFirstTileLoading && !result.pickerLoadingShot) { result.pickerLoadingShot = true; await sleep(300); await shot('picker-loading'); }
        await B.page.waitForFunction(() => !document.querySelector('.electron-screen-picker-item.is-loading'), null, { timeout: 5000 });
        result.pickerThumbsFilled = true;
        await shot('picker');
        await B.page.locator('.electron-screen-picker-item').first().click();
      };
      await clickShare(B); await clickStart(B); await pickTile();
      const t1 = Date.now();
      await B.page.waitForSelector('.sss-card.is-preparing', { timeout: 4000 });
      result.cardPreparingMs = Date.now() - t1;
      await sleep(2600);
      result.preparingText = await B.page.locator('.sss-card').innerText();
      result.dockPending = await B.page.evaluate(() => Boolean(document.querySelector('.server-voice-dock-btn.is-pending[aria-busy="true"]')));
      await shot('card-preparing');
      // A second press while it prepares starts nothing.
      await clickShare(B);
      await B.page.waitForSelector('.sss-card.is-failed', { timeout: 14000 });
      result.failedAfterMs = Date.now() - t1;
      result.failedText = await B.page.locator('.sss-card').innerText();
      await shot('card-failed');
      await sleep(2500); // the hung capture lands at ~14 s and must be stopped at once
      result.afterLate = await B.page.evaluate(() => window.__video());
      result.telemetryAfterFail = TELEMETRY.map((x) => ({ ...x }));
      await B.page.getByRole('button', { name: 'Tekrar dene' }).click();
      await pickTile();
      await watch(7000);
      result.final = await B.page.evaluate(() => window.__video());
      result.srcCalls = await B.page.evaluate(() => window.__srcCalls);
      result.telemetry = TELEMETRY.map((x) => ({ ...x }));
    } else if (sc === 'card-web') {
      // Browser / phone path: the budget starts at the stream; a slow prepare shows the card,
      // a capture that fails shows the failure card with Tekrar dene, Kapat closes it.
      const shot = async (name) => { if (SHOTS) await B.page.screenshot({ path: path.join(SHOTS, `${name}${MOBILE ? '-iphone' : '-web'}.png`) }); };
      await B.page.evaluate(() => { window.__slowApply = 4000; });
      await clickShare(B); await clickStart(B);
      await B.page.waitForSelector('.sss-card.is-preparing', { timeout: 6000 });
      await sleep(1600);
      result.preparingText = await B.page.locator('.sss-card').innerText();
      await shot('card-preparing');
      await B.page.waitForSelector('.sss-card', { state: 'detached', timeout: 8000 });
      await watch(3000);
      result.sharedAfterSlowPrepare = (await B.page.evaluate(() => window.__video())).sharing;
      await clickShare(B); await sleep(800); // stop
      await B.page.evaluate(() => { window.__gdmFail = 'NotReadableError'; });
      await clickShare(B); await clickStart(B);
      await B.page.waitForSelector('.sss-card.is-failed', { timeout: 6000 });
      await sleep(400);
      result.failedText = await B.page.locator('.sss-card').innerText();
      await shot('card-failed');
      await B.page.getByRole('button', { name: 'Kapat' }).click();
      await sleep(400);
      result.cardClosed = (await B.page.locator('.sss-card').count()) === 0;
      result.telemetry = TELEMETRY.map((x) => ({ ...x }));
    } else if (sc === 'restart') {
      // Share, stop, and share again right away (quality change, or a second try).
      await clickShare(B); await clickStart(B); await watch(5000);
      LOG.push(`${Date.now() - T0.at}ms --- stop + start again ---`);
      await clickShare(B); await sleep(Number(args.gap || 300)); await clickShare(B); await clickStart(B); await watch(9000);
    }
    result.timeline = timeline;
    const firstFrames = timeline.find((r) => r.viewerFrames > 0);
    result.firstViewerFrameMs = firstFrames ? firstFrames.t : null;
  } finally { for (const b of browsers) await b.close().catch(() => {}); srv.close(); }
  result.log = LOG;
  if (!result.telemetry) result.telemetry = TELEMETRY;
  console.log(JSON.stringify(result, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
