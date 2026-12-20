'use strict';

/**
 * 19 Dec 2026, owner screenshot (iPhone, DM video call): the other person shared the screen with
 * the camera off and their tile turned into a black box with only the name, no photo. Camera
 * off in a DM is `track.enabled = false` on the sender, so the receiver's track stays live; the
 * screen share renegotiation offer said `callType: "video"` and useCall set the peer camera back
 * on over the call:media-state that had said "off" (lib/videoPresence.js hintedRemoteCameraOn).
 *
 * Real built app, two Chromium browsers with fake camera / mic / display capture, the DM relay of
 * shareFreeze.e2e.cjs. "me" (Demir) starts a video call, "peer" (Ayşe) accepts; Demir turns the
 * camera off, then shares the screen. At the viewer Demir's tile must show the avatar layer, its
 * video layer must not be shown, and the share must be on screen. The viewer runs on a desktop
 * window and on an iPhone-sized touch viewport.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/screenShareAudio/cameraOffShare.e2e.cjs [--dist=dist-e2e] [--shots=<dir>] [--viewer=desktop|iphone|all]
 * Env: PLAYWRIGHT_MODULE (default "playwright"), CHROME_PATH.
 */

const fs = require('fs');
const path = require('path');
const mock = require('../perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const DIST = path.resolve(args.dist || path.join(__dirname, '../../dist-e2e'));
const PORT = Number(args.port || 5361);
const SHOTS = args.shots ? path.resolve(String(args.shots)) : null;
const VIEWERS = String(args.viewer || 'all') === 'all' ? ['desktop', 'iphone'] : String(args.viewer).split(',');
const ME = mock.ME;
const PEER = mock.PEER;
const TOKENS = { 'e2e.fake.token': ME, 'e2e.peer.token': PEER };
const pub = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: null });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function relay(socket) {
  const me = TOKENS[socket.handshake?.auth?.token] || ME;
  socket.user = { id: me.id, username: me.username };
  socket.join(`user:${me.id}`);
  if (me.id !== ME.id) socket.emit('connected', { user: me, message: 'ok' });
  const toUser = (uid, ev, payload) => socket.nsp.to(`user:${uid}`).emit(ev, payload);
  socket.on('call:offer', ({ toUserId, offer, callType, renegotiate, screen } = {}, ack) => {
    if (typeof ack === 'function') ack({ ok: true });
    toUser(toUserId, 'call:offer', { fromUser: pub(me), offer, callType: callType || 'voice', callUuid: renegotiate ? undefined : `uuid-${Date.now()}`, renegotiate: Boolean(renegotiate), ...(screen ? { screen } : {}) });
  });
  socket.on('call:answer', ({ toUserId, answer } = {}, ack) => { if (typeof ack === 'function') ack({ ok: true }); toUser(toUserId, 'call:answer', { fromUserId: me.id, answer }); });
  socket.on('call:ice-candidate', ({ toUserId, candidate } = {}) => toUser(toUserId, 'call:ice-candidate', { fromUserId: me.id, candidate }));
  socket.on('call:end', ({ toUserId } = {}, ack) => { if (typeof ack === 'function') ack({ ok: true }); toUser(toUserId, 'call:ended', { fromUserId: me.id }); });
  socket.on('call:decline', ({ toUserId } = {}, ack) => { if (typeof ack === 'function') ack({ ok: true }); toUser(toUserId, 'call:declined', { fromUserId: me.id }); });
  socket.on('call:media-state', (p = {}) => toUser(p.toUserId, 'call:media-state', { fromUserId: me.id, muted: Boolean(p.muted), cameraOn: Boolean(p.cameraOn), deafened: Boolean(p.deafened), requestState: Boolean(p.requestState), ...(typeof p.sending === 'boolean' ? { sending: p.sending } : {}) }));
  socket.on('screen:share-start', ({ toUserId, screen } = {}) => toUser(toUserId, 'screen:share-start', { fromUserId: me.id, ...(screen ? { screen } : {}) }));
  socket.on('screen:share-stop', ({ toUserId } = {}) => toUser(toUserId, 'screen:share-stop', { fromUserId: me.id }));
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
};

// Viewer side: the tile that carries the sharer's name (not the share stage) and what it shows.
const readTile = (name) => {
  const tiles = [...document.querySelectorAll('.participant-tile')].filter((el) => !el.closest('.ss-stage, .call-ss-stage') && (el.textContent || '').includes(name));
  return tiles.map((el) => {
    const video = el.querySelector('video.tile-video-layer');
    const avatar = el.querySelector('.tile-avatar-layer');
    const r = el.getBoundingClientRect();
    return {
      cls: String(el.className).slice(0, 120),
      videoShown: Boolean(video && video.classList.contains('is-shown')),
      avatar: Boolean(avatar && getComputedStyle(avatar).opacity !== '0' && avatar.getBoundingClientRect().width > 0),
      avatarOnly: el.classList.contains('participant-tile--avatar-only'),
      w: Math.round(r.width), h: Math.round(r.height),
    };
  }).filter((t) => t.w > 0 && t.h > 0);
};
// The share on the stage: a playing <video> outside the participant tiles that shows frames.
const shareOnScreen = () => {
  const vids = [...document.querySelectorAll('video')].filter((v) => !v.closest('.participant-tile'));
  return vids.some((v) => {
    const tr = v.srcObject?.getVideoTracks?.()[0];
    const r = v.getBoundingClientRect();
    const q = v.getVideoPlaybackQuality?.();
    return tr && tr.readyState === 'live' && r.width > 200 && r.height > 100 && v.videoWidth > 0 && !v.paused && (!q || q.totalVideoFrames > 0);
  });
};
const stageInfo = () => [...document.querySelectorAll('video')].filter((v) => !v.closest('.participant-tile')).map((v) => {
  const r = v.getBoundingClientRect();
  const tr = v.srcObject?.getVideoTracks?.()[0];
  return { w: Math.round(r.width), h: Math.round(r.height), vw: v.videoWidth, paused: v.paused, track: tr ? `${tr.readyState}/${tr.muted ? 'muted' : 'on'}` : null, frames: v.getVideoPlaybackQuality?.().totalVideoFrames ?? null, cls: String(v.className).slice(0, 60) };
});

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi, onSocket: relay });
  const base = `http://127.0.0.1:${srv.port}`;
  const launch = () => pw.chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--auto-select-desktop-capture-source=Entire screen', '--auto-accept-this-tab-capture'],
  });
  const fails = [];
  for (const viewer of VIEWERS) {
    const browsers = [await launch(), await launch()];
    const open = async (browser, who) => {
      const user = who === 'peer' ? PEER : ME;
      const token = who === 'peer' ? 'e2e.peer.token' : 'e2e.fake.token';
      const phone = who === 'peer' && viewer === 'iphone';
      const ctx = await browser.newContext({
        viewport: phone ? { width: 390, height: 844 } : { width: 1400, height: 900 },
        ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1' } : {}),
        locale: 'en-US', permissions: ['camera', 'microphone'],
      });
      await ctx.route('**/*', (r) => {
        const url = r.request().url();
        if (url.startsWith(base) && /\/auth\/me$/.test(new URL(url).pathname)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user }) });
        if (/^(data|blob):/.test(url) || url.startsWith(base)) return r.continue();
        return r.abort();
      });
      await ctx.addInitScript(([api, me, tok]) => {
        window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
        localStorage.setItem('descall_language', 'en');
        localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
        localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
        localStorage.setItem('descall_token', tok);
        localStorage.setItem('descall_user', JSON.stringify(me));
      }, [base, user, token]);
      await ctx.addInitScript(PROBE);
      const page = await ctx.newPage();
      return { ctx, page };
    };
    const A = await open(browsers[0], 'me');
    const B = await open(browsers[1], 'peer');
    const click = (P, sel) => P.page.locator(sel).first().evaluate((el) => el.click());
    const tag = `${viewer}:`;
    try {
      await B.page.goto(`${base}/direct`, { waitUntil: 'load' });
      await A.page.goto(`${base}/direct/${PEER.username}`, { waitUntil: 'load' });
      await A.page.waitForSelector('button[aria-label="Video Call"]', { timeout: 60000 });
      await sleep(1500);
      await click(A, 'button[aria-label="Video Call"]');
      await B.page.waitForSelector('.incoming-call-btn--accept', { timeout: 15000 });
      await click(B, '.incoming-call-btn--accept');
      await A.page.waitForFunction(() => window.__pcs.some((pc) => pc.connectionState === 'connected'), null, { timeout: 25000 });
      await sleep(2500);

      const camOn = await B.page.evaluate(readTile, ME.displayName);
      if (!camOn.some((t) => t.videoShown)) fails.push(`${tag} camera on: Demir's tile shows no video (${JSON.stringify(camOn)})`);

      await click(A, 'button[title="Turn off camera"]');
      await sleep(2000);
      const camOff = await B.page.evaluate(readTile, ME.displayName);
      if (!camOff.length || camOff.some((t) => t.videoShown) || !camOff.some((t) => t.avatar)) fails.push(`${tag} camera off: Demir's tile is not the avatar (${JSON.stringify(camOff)})`);

      await click(A, 'button[title="Present screen"]');
      await A.page.waitForSelector('.ssq-cta', { timeout: 20000 });
      await click(A, '.ssq-cta');
      await B.page.waitForFunction(shareOnScreen, null, { timeout: 20000 }).catch(async () => fails.push(`${tag} the share never reached the viewer's stage (${JSON.stringify(await B.page.evaluate(stageInfo))})`));
      await sleep(3000);
      const sharing = await B.page.evaluate(readTile, ME.displayName);
      if (!sharing.length) fails.push(`${tag} sharing: Demir's camera tile is gone at the viewer`);
      else if (sharing.some((t) => t.videoShown) || !sharing.some((t) => t.avatar)) fails.push(`${tag} sharing with the camera off: Demir's tile is a black video box, not the avatar (${JSON.stringify(sharing)})`);
      if (SHOTS) await B.page.screenshot({ path: path.join(SHOTS, `camera-off-share-${viewer}.png`) });
      console.log(`${tag} camera on ${JSON.stringify(camOn)} | off ${JSON.stringify(camOff)} | sharing ${JSON.stringify(sharing)}`);
    } catch (e) {
      fails.push(`${tag} ${e.message}`);
      if (SHOTS) await B.page.screenshot({ path: path.join(SHOTS, `camera-off-share-${viewer}-error.png`) }).catch(() => {});
    }
    for (const b of browsers) await b.close();
  }
  await srv.close?.();
  if (fails.length) { console.error(`cameraOffShare e2e FAILED:\n - ${fails.join('\n - ')}`); process.exit(1); }
  console.log('cameraOffShare e2e: ok');
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
