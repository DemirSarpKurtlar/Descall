'use strict';

/**
 * "Ekran paylaştığım zaman sesim gitti ve ekranım dondu" (feedback 14 Dec 2026): does the
 * sharer's voice keep reaching the other side, and does the shared screen keep moving at
 * the viewer, while a share starts, runs, changes quality and stops? Real built app, two
 * Chromium browsers with their own fake microphone (a voice-like signal) and Chromium's
 * fake display capture, in a DM call, a group call or a server voice channel (mesh).
 *
 *   DM call:      a small relay shaped like backend/socket/handlers.js (call:offer / answer /
 *                 ice / media-state / screen:share-start|stop, fromUser on the offer).
 *   group call:   the REAL backend group handlers (socket/groupHandlers.js) on a fake database.
 *   server voice: the relay of serverVoice.e2e.cjs (shaped like serverVoiceHandlers.js).
 *
 * "me" calls / joins first and is always the sharer, "peer" watches. Every 500 ms both pages
 * are sampled (getStats + DOM):
 *   - voice: totalAudioEnergy of the viewer's receiver on the sharer's MIC m-line (the mid is
 *     read from the sharer's side: the audio sender whose track is not a display track);
 *   - video: framesDecoded / framesPerSecond / freezeCount of the viewer's receiver on the
 *     sharer's SCREEN m-line, and the frames the viewer's <video> really presents
 *     (requestVideoFrameCallback per element, keyed by track id);
 *   - main thread: long tasks (PerformanceObserver "longtask") on the sharer.
 * A freeze = the screen receiver decodes no new frame for more than 2 s while the sharer's
 * display track is live (after a 3 s warm-up of each share).
 *
 * Steps: baseline -> share with audio 20 s -> quality change mid-share (DM / group: the
 * ScreenShareQualityPanel restarts capture) -> stop -> share WITHOUT audio -> stop ->
 * mute, share, unmute while sharing, stop.
 *
 * What it caught (Dec 2026): a group call quality change ended the share for good (the
 * restart's start read the stale `isScreenSharing` of the render and aborted, "already
 * sharing"; screenShareQualityRestart.selftest), and on 4.4.10 a group member who shared
 * while muted stayed silent after unmuting (groupCallMuteRenegotiation.selftest, fixed in
 * 4.4.12). The server voice page renders few frames under SwiftShader while its glass
 * blur sits over the share (page rAF ~5 fps, video decoded at full rate): a software
 * compositor cost, not a freeze, so "presented fps" is logged but not checked.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/screenShareAudio/shareFreeze.e2e.cjs [--dist=dist-e2e] [--mode=dm|group|server|all]
 * Env: PLAYWRIGHT_MODULE (default "playwright"), CHROME_PATH, SHARE_SECONDS (default 20),
 * SKIP_QUALITY=1 (leave out the quality step). --json=<file> writes every phase.
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'e2e-only-secret';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://placeholder.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'placeholder-key';

const fs = require('fs');
const os = require('os');
const path = require('path');
const mock = require('../perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const DIST = path.resolve(args.dist || path.join(__dirname, '../../dist-e2e'));
const PORT = Number(args.port || 5361);
const MODES = String(args.mode || 'all') === 'all' ? ['dm', 'group', 'server'] : String(args.mode).split(',');
const SHARE_MS = Number(process.env.SHARE_SECONDS || 20) * 1000;
const S = mock.SERVERS[1];
const VOICE = S.channels.find((c) => c.type === 'voice');
const ME = mock.ME;
const PEER = mock.PEER;
const GROUP_ID = '00000000-0000-4000-8000-000000009001';
const TOKENS = { 'e2e.fake.token': ME, 'e2e.peer.token': PEER };
const pub = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: null });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the real group handlers on a fake database ------------------------------------------
const backend = path.join(__dirname, '..', '..', 'backend');
function stub(rel, exportsObj) {
  const resolved = require.resolve(path.join(backend, rel));
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: exportsObj };
}
const { createFakeSupabase } = require(path.join(backend, 'test', 'fakeSupabase.cjs'));
stub('db/supabase', createFakeSupabase({
  users: [{ id: ME.id, username: ME.username }, { id: PEER.id, username: PEER.username }],
  groups: [{ id: GROUP_ID, name: 'Share test' }],
  group_members: [{ group_id: GROUP_ID, user_id: ME.id }, { group_id: GROUP_ID, user_id: PEER.id }],
  group_calls: [],
  group_call_participants: [],
}));
stub('lib/webPush', new Proxy({}, { get: () => async () => ({ ok: true }) }));
const { registerGroupHandlers } = require(path.join(backend, 'socket', 'groupHandlers.js'));
const GROUP = { id: GROUP_ID, name: 'Share test', ownerId: ME.id, members: [pub(ME), pub(PEER)], memberIds: [ME.id, PEER.id], avatarUrl: null, createdAt: '2025-03-01T10:00:00.000Z', lastMessage: '', lastActivity: new Date().toISOString() };

/** Voice-like test signal: harmonics of f0 with formant weights, syllables at ~4 Hz. */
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
    const syl = Math.max(0.35, Math.sin(2 * Math.PI * 3.7 * t)) ** 0.6;
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, 0.18 * s * syl)) * 32000), 44 + i * 2);
  }
  return b;
}

function relays() {
  const seats = new Map();
  return (socket) => {
    const me = TOKENS[socket.handshake?.auth?.token] || ME;
    socket.user = { id: me.id, username: me.username };
    socket.join(`user:${me.id}`);
    // mockBackend greets every socket as ME: the peer must know who it is (group calls
    // ignore a ring from "yourself").
    if (me.id !== ME.id) socket.emit('connected', { user: me, message: 'ok' });
    const toUser = (uid, ev, payload) => socket.nsp.to(`user:${uid}`).emit(ev, payload);
    // --- DM call (backend/socket/handlers.js shape)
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
    // --- group call: the real handlers
    registerGroupHandlers(socket.nsp.server, socket);
    // --- server voice (serverVoice.e2e.cjs relay)
    const room = (ch) => { if (!seats.has(ch)) seats.set(ch, new Map()); return seats.get(ch); };
    const toSeat = (ch, uid, ev, payload) => { const s = room(ch).get(String(uid)); if (s) s.socket.emit(ev, payload); };
    const toOthers = (ch, ev, payload) => { for (const [uid, s] of room(ch)) if (uid !== String(me.id)) s.socket.emit(ev, payload); };
    socket.on('server:voice:join', ({ serverId, channelId } = {}) => {
      const r = room(channelId);
      const others = [...r.entries()].filter(([uid]) => uid !== String(me.id)).map(([, s]) => ({ ...s.user, ...s.state }));
      r.set(String(me.id), { socket, user: pub(me), state: { muted: false, deafened: false, cameraOn: false } });
      socket.emit('server:voice:joined', { channelId, serverId, channelName: VOICE.name, channelType: 'voice', participants: others, canSpeak: true, canStream: true });
      toOthers(channelId, 'server:voice:member-joined', { channelId, user: pub(me) });
    });
    socket.on('server:voice:leave', ({ channelId } = {}) => { room(channelId).delete(String(me.id)); toOthers(channelId, 'server:voice:member-left', { channelId, userId: me.id }); });
    for (const ev of ['offer', 'answer', 'ice']) socket.on(`server:voice:${ev}`, (p = {}) => toSeat(p.channelId, p.toUserId, `server:voice:${ev}`, { ...p, fromUserId: me.id, fromUser: pub(me) }));
    socket.on('server:voice:media-state', (p = {}) => toOthers(p.channelId, 'server:voice:media-state', { ...p, userId: me.id }));
    socket.on('server:voice:screen:start', (p = {}) => setTimeout(() => toOthers(p.channelId, 'server:voice:screen:started', { channelId: p.channelId, fromUserId: String(me.id), fromUser: pub(me), ...(p.screen ? { screen: p.screen } : {}) }), 40));
    socket.on('server:voice:screen:stop', (p = {}) => toOthers(p.channelId, 'server:voice:screen:stopped', { channelId: p.channelId, fromUserId: String(me.id) }));
    socket.on('disconnect', () => { for (const [ch, r] of seats) if (r.get(String(me.id))?.socket === socket) { r.delete(String(me.id)); toOthers(ch, 'server:voice:member-left', { channelId: ch, userId: me.id }); } });
  };
}

const extraApi = (p) => {
  if (/\/webrtc\/media-config$/.test(p)) return { mode: 'mesh' };
  if (/\/webrtc\/ice-config$/.test(p)) return { iceServers: [] };
  if (/\/groups(\/my)?$/.test(p)) return { groups: [GROUP, ...mock.GROUPS] };
  if (new RegExp(`/groups/${GROUP_ID}$`).test(p)) return { group: GROUP };
  if (new RegExp(`/groups/${GROUP_ID}/members$`).test(p)) return { members: GROUP.members };
  return undefined;
};

// ---- page-side probe ------------------------------------------------------------------------
const PROBE = () => {
  const Orig = window.RTCPeerConnection;
  window.__pcs = [];
  window.RTCPeerConnection = function (...a) { const pc = new Orig(...a); window.__pcs.push(pc); return pc; };
  window.RTCPeerConnection.prototype = Orig.prototype;
  Object.setPrototypeOf(window.RTCPeerConnection, Orig);
  // Display tracks this page captured (to tell the mic sender from the share's audio).
  window.__screenIds = new Set();
  window.__stripShareAudio = false;
  const md = navigator.mediaDevices;
  if (md?.getDisplayMedia) {
    const gdm = md.getDisplayMedia.bind(md);
    md.getDisplayMedia = async (...a) => {
      const s = await gdm(...a);
      if (window.__stripShareAudio) for (const t of s.getAudioTracks()) { s.removeTrack(t); t.stop(); }
      for (const t of s.getTracks()) window.__screenIds.add(t.id);
      return s;
    };
  }
  // Long tasks on the main thread.
  window.__lt = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch { /* none */ }
  // Frames each <video> really presents, keyed by its video track id.
  window.__vf = {};
  const watched = new WeakSet();
  const watch = () => {
    for (const el of document.querySelectorAll('video')) {
      if (watched.has(el) || typeof el.requestVideoFrameCallback !== 'function') continue;
      watched.add(el);
      const tick = (now, meta) => {
        const id = el.srcObject?.getVideoTracks?.()[0]?.id || 'none';
        const rec = window.__vf[id] || (window.__vf[id] = { n: 0, last: 0, w: 0, h: 0 });
        rec.n += 1; rec.last = now; rec.w = meta.width; rec.h = meta.height; el.__n = (el.__n || 0) + 1;
        el.requestVideoFrameCallback(tick);
      };
      el.requestVideoFrameCallback(tick);
    }
  };
  setInterval(watch, 250);
  // Page frame rate (requestAnimationFrame), to tell a slow page from a slow video.
  window.__raf = 0;
  const raf = () => { window.__raf += 1; requestAnimationFrame(raf); };
  requestAnimationFrame(raf);
  window.__snap = async () => {
    const pcs = window.__pcs.filter((pc) => pc.connectionState !== 'closed');
    const out = { now: performance.now(), raf: window.__raf, pcs: [], vf: JSON.parse(JSON.stringify(window.__vf)), screenIds: [...window.__screenIds] };
    out.els = [...document.querySelectorAll('video')].map((el) => { const r = el.getBoundingClientRect(); return { track: el.srcObject?.getVideoTracks?.()[0]?.id || null, rw: Math.round(r.width), rh: Math.round(r.height), n: el.__n || 0, paused: el.paused, vis: getComputedStyle(el).visibility, cls: String(el.className).slice(0, 60), parent: String(el.parentElement?.className || '').slice(0, 60) }; });
    for (const pc of pcs) {
      const stats = await pc.getStats();
      const inA = []; const inV = []; const outA = []; const outV = [];
      stats.forEach((s) => {
        if (s.type === 'inbound-rtp' && s.kind === 'audio') inA.push({ mid: s.mid, energy: s.totalAudioEnergy || 0, packets: s.packetsReceived || 0, track: s.trackIdentifier });
        if (s.type === 'inbound-rtp' && s.kind === 'video') inV.push({ mid: s.mid, dec: s.framesDecoded || 0, fps: s.framesPerSecond || 0, freezes: s.freezeCount || 0, freezeS: s.totalFreezesDuration || 0, w: s.frameWidth || 0, track: s.trackIdentifier, kf: s.keyFramesDecoded || 0, pli: s.pliCount || 0 });
        if (s.type === 'outbound-rtp' && s.kind === 'audio') outA.push({ mid: s.mid, bytes: s.bytesSent || 0 });
        if (s.type === 'outbound-rtp' && s.kind === 'video') outV.push({ mid: s.mid, sent: s.framesSent || 0, enc: s.framesEncoded || 0, limit: s.qualityLimitationReason, w: s.frameWidth || 0, fps: s.framesPerSecond || 0, bytes: s.bytesSent || 0, encoder: s.encoderImplementation });
      });
      const tx = pc.getTransceivers().map((t) => ({
        mid: t.mid, stopped: t.stopped, dir: t.currentDirection,
        sk: t.sender.track?.kind || null, sid: t.sender.track?.id || null,
        sst: t.sender.track ? `${t.sender.track.readyState}/${t.sender.track.enabled ? 'on' : 'off'}/${t.sender.track.contentHint || ''}` : null,
        slabel: t.sender.track?.label || null,
        rid: t.receiver.track?.id || null,
      }));
      out.pcs.push({ state: pc.connectionState, sig: pc.signalingState, inA, inV, outA, outV, tx });
    }
    return out;
  };
};

// Sharer side: mic mid = live audio sender whose track is not a display track;
// screen mid = live video sender whose track is a display track.
function sharerMids(snap) {
  const pc = snap.pcs[0];
  if (!pc) return {};
  const ids = new Set(snap.screenIds);
  const live = pc.tx.filter((t) => !t.stopped && t.sid && /^live/.test(t.sst || ''));
  const mic = live.filter((t) => t.sk === 'audio' && !ids.has(t.sid)).sort((a, b) => Number(a.mid) - Number(b.mid))[0];
  const scr = live.filter((t) => t.sk === 'video' && ids.has(t.sid)).sort((a, b) => Number(b.mid) - Number(a.mid))[0];
  return { mic: mic?.mid ?? null, micState: mic ? `${mic.sst} ${mic.slabel}` : null, screen: scr?.mid ?? null, screenTrackLive: Boolean(scr) };
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-freeze-'));
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi, onSocket: relays() });
  const base = `http://127.0.0.1:${srv.port}`;
  const launch = (f0, name) => {
    const wav = path.join(tmp, `${name}.wav`);
    fs.writeFileSync(wav, voiceWav(4, 48000, f0));
    return pw.chromium.launch({
      executablePath: process.env.CHROME_PATH || undefined,
      args: ['--no-sandbox', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--auto-select-desktop-capture-source=Entire screen', '--auto-accept-this-tab-capture'],
    });
  };
  const results = {};
  let failed = false;

  for (const mode of MODES) {
    const browsers = [await launch(130, 'me'), await launch(210, 'peer')];
    const fails = [];
    const log = [];
    const open = async (browser, who) => {
      const user = who === 'peer' ? PEER : ME;
      const token = who === 'peer' ? 'e2e.peer.token' : 'e2e.fake.token';
      const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'en-US', permissions: ['camera', 'microphone'] });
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
      page.on('console', (m) => { const t = m.text(); if (/ScreenShare\]|failsafe|fallback|negotiate failed|WebRTC\]|NoiseSupp|MicFailsafe|raw/i.test(t)) log.push(`${who} console: ${t.slice(0, 220)}`); });
      page.on('pageerror', (e) => log.push(`${who} pageerror: ${String(e.message || e).slice(0, 200)}`));
      return { ctx, page, who };
    };
    const A = await open(browsers[0], 'me');
    const B = await open(browsers[1], 'peer');
    const click = (P, sel) => P.page.locator(sel).first().evaluate((el) => el.click());

    try {
      // ---- connect
      if (mode === 'server') {
        for (const P of [A, B]) {
          await P.page.goto(`${base}/servers/${S.id}/${VOICE.id}`, { waitUntil: 'load' });
          await P.page.waitForSelector('.server-voice-dock-btn.join', { timeout: 25000 });
          await click(P, '.server-voice-dock-btn.join');
          await P.page.waitForSelector('.server-voice-dock-btn.leave', { timeout: 15000 });
        }
      } else {
        await B.page.goto(`${base}/direct`, { waitUntil: 'load' });
        const url = mode === 'dm' ? `${base}/direct/${PEER.username}` : `${base}/groups/${GROUP_ID}`;
        await A.page.goto(url, { waitUntil: 'load' });
        await A.page.waitForSelector('button[aria-label="Voice Call"]', { timeout: 25000 });
        await sleep(1500);
        await click(A, 'button[aria-label="Voice Call"]');
        await B.page.waitForSelector('.incoming-call-btn--accept', { timeout: 15000 });
        await click(B, '.incoming-call-btn--accept');
      }
      await A.page.waitForFunction(() => window.__pcs.some((pc) => pc.connectionState === 'connected'), null, { timeout: 25000 }).catch(() => fails.push('no connection'));
      await sleep(3000);

      // Share controls for this call type.
      const shareBtn = mode === 'server' ? '.server-voice-dock-btn[aria-label="Share Screen"]' : 'button[title="Present screen"]';
      const stopBtn = mode === 'server' ? '.server-voice-dock-btn[aria-label="Stop Screen Share"]' : 'button[title="Stop presenting"]';
      const muteBtn = mode === 'server' ? '.server-voice-dock-btn[aria-label="Mute"]' : 'button[title="Mute"]';
      const unmuteBtn = mode === 'server' ? '.server-voice-dock-btn[aria-label="Unmute"]' : 'button[title="Unmute"]';
      // A share that is no longer running (no stop button) is a failure, not a hang.
      const stopShare = (what) => async () => {
        const btn = await A.page.waitForSelector(stopBtn, { timeout: 3000 }).catch(() => null);
        if (!btn) { fails.push(`${mode} ${what}: the share was no longer running (no stop button)`); return; }
        await click(A, stopBtn);
      };
      const startShare = async () => {
        await click(A, shareBtn);
        await A.page.waitForSelector('.ssq-cta', { timeout: 5000 });
        await click(A, '.ssq-cta');
      };

      // ---- timeline sampler
      const phases = [];
      const sample = async (label, ms, during = null, { sharing = true } = {}) => {
        const rows = [];
        const t0 = Date.now();
        let action = during;
        let actionAt = null;
        const ltFrom = await A.page.evaluate(() => performance.now());
        while (Date.now() - t0 < ms) {
          if (action && Date.now() - t0 > 1000) { const f = action; action = null; actionAt = Date.now() - t0; await f(); }
          const [a, b] = await Promise.all([A.page.evaluate(() => window.__snap()), B.page.evaluate(() => window.__snap())]);
          rows.push({ t: Date.now() - t0, a, b });
          await sleep(500);
        }
        const ltTo = await A.page.evaluate(() => performance.now());
        const lts = (await A.page.evaluate(() => window.__lt)).filter(([s]) => s >= ltFrom && s <= ltTo);
        // voice (viewer <- sharer mic mid) per 1 s, and video progress at the viewer
        const voice = []; const dec = []; let lastInc = null; let maxGap = 0; let gapAt = null; const vfps = []; const encFps = [];
        let prev = null;
        for (const r of rows) {
          const m = sharerMids(r.a);
          const rxPc = r.b.pcs[0];
          const e = rxPc?.inA.find((x) => x.mid === m.mic)?.energy ?? null;
          const v = m.screen != null ? rxPc?.inV.find((x) => x.mid === m.screen) : null;
          const o = m.screen != null ? r.a.pcs[0]?.outV.find((x) => x.mid === m.screen) : null;
          const pres = v ? r.b.vf[v.track] : null;
          if (prev) {
            voice.push(e != null && prev.e != null ? Math.round((e - prev.e) * 1000 / ((r.t - prev.t) / 1000)) : null);
            if (v && prev.v && v.track === prev.v.track) dec.push(v.dec - prev.v.dec);
            if (pres && prev.pres && v.track === prev.v?.track) vfps.push(Math.round((pres.n - prev.pres.n) / ((r.t - prev.t) / 1000)));
            if (o && prev.o && o.mid === prev.o.mid) encFps.push(Math.round((o.sent - prev.o.sent) / ((r.t - prev.t) / 1000)));
          }
          if (sharing && m.screenTrackLive && v) {
            const key = v.track;
            if (!lastInc || lastInc.track !== key || v.dec > lastInc.dec) lastInc = { track: key, dec: v.dec, t: r.t, since: lastInc?.track === key ? lastInc.since : r.t };
            else if (r.t - lastInc.since > 3000) { const gap = r.t - lastInc.t; if (gap > maxGap) { maxGap = gap; gapAt = r.t; } }
          }
          prev = { t: r.t, e, v, o, pres };
        }
        const last = rows[rows.length - 1];
        const lm = sharerMids(last.a);
        const lv = lm.screen != null ? last.b.pcs[0]?.inV.find((x) => x.mid === lm.screen) : null;
        const lo = lm.screen != null ? last.a.pcs[0]?.outV.find((x) => x.mid === lm.screen) : null;
        const ph = { label, actionAt, voice, decodedPer500ms: dec, presentedFps: vfps, sentFps: encFps, maxVideoGapMs: maxGap, gapAt, longTasks: lts.length, longTaskMax: lts.reduce((m, [, d]) => Math.max(m, d), 0), longTaskTotal: lts.reduce((s, [, d]) => s + d, 0), mic: lm.mic, micState: lm.micState, screenMid: lm.screen, viewer: lv ? { fps: lv.fps, w: lv.w, freezes: lv.freezes, freezeS: Number(lv.freezeS.toFixed(2)), kf: lv.kf, pli: lv.pli } : null, sender: lo ? { fps: lo.fps, w: lo.w, limit: lo.limit, encoder: lo.encoder } : null, pcState: `${last.a.pcs[0]?.state}/${last.b.pcs[0]?.state}`, pcs: `${last.a.pcs.length}/${last.b.pcs.length}` };
        const secs = (last.t - rows[0].t) / 1000;
        ph.rafFps = { sharer: Math.round((last.a.raf - rows[0].a.raf) / secs), viewer: Math.round((last.b.raf - rows[0].b.raf) / secs) };
        ph.viewerEls = last.b.els.filter((e) => e.track && e.track === lv?.track).map((e) => { const p0 = rows[0].b.els.find((x) => x.track === e.track && x.cls === e.cls && x.parent === e.parent); return { ...e, fps: p0 ? Math.round((e.n - p0.n) / ((last.t - rows[0].t) / 1000)) : null }; });
        phases.push(ph);
        log.push(`${label}: voice/s(x1e-3) [${voice.join(' ')}] | viewer decoded/500ms [${dec.join(' ')}] | viewer presented fps [${vfps.join(' ')}] | sender fps [${encFps.join(' ')}] | max gap ${maxGap} ms | long tasks ${ph.longTasks} (max ${ph.longTaskMax} ms, sum ${ph.longTaskTotal} ms) | mic ${lm.mic} ${lm.micState} | viewer ${JSON.stringify(ph.viewer)} | sender ${JSON.stringify(ph.sender)} | page rAF fps ${JSON.stringify(ph.rafFps)} | pc ${ph.pcState} (${ph.pcs})${ph.viewerEls.length ? ` | viewer elements ${JSON.stringify(ph.viewerEls)}` : ''}`);
        return ph;
      };
      const voiceOk = (ph, from = 0, to = Infinity) => {
        const win = ph.voice.slice(from, to).filter((x) => x != null);
        return win.length > 0 && win.filter((x) => x > 1).length >= Math.ceil(win.length * 0.6);
      };
      const checkVoice = (ph, what, from, to) => { if (!voiceOk(ph, from, to)) fails.push(`${mode} ${what}: the viewer hears no voice from the sharer [${ph.voice.join(' ')}]`); };
      const checkVideo = (ph, what) => {
        if (ph.maxVideoGapMs > 2000) fails.push(`${mode} ${what}: the shared screen froze at the viewer for ${ph.maxVideoGapMs} ms (at ${ph.gapAt} ms)`);
        if (!ph.decodedPer500ms.some((x) => x > 0)) fails.push(`${mode} ${what}: the viewer decoded no share frames`);
      };
      const checkMain = (ph, what) => { if (ph.longTaskMax > 1000) fails.push(`${mode} ${what}: the sharer's main thread was blocked ${ph.longTaskMax} ms`); };

      const base0 = await sample('baseline', 4000, null, { sharing: false });
      checkVoice(base0, 'baseline');

      // ---- 1. share with audio, ~20 s
      const p1 = await sample('share with audio', SHARE_MS + 1500, startShare);
      checkVoice(p1, 'share with audio'); checkVideo(p1, 'share with audio'); checkMain(p1, 'share start');

      // ---- 2. quality change mid-share (DM / group: the panel restarts capture)
      if (mode !== 'server' && !process.env.SKIP_QUALITY) {
        await click(A, 'button[aria-label="Screen quality"]');
        await A.page.waitForSelector('.ssq-pop', { timeout: 5000 });
        const p2 = await sample('quality 720p mid-share', 12000, async () => {
          await A.page.locator('.ssq-pop .ssq-seg button', { hasText: '720p' }).first().evaluate((el) => el.click());
        });
        checkVoice(p2, 'quality change'); checkVideo(p2, 'quality change'); checkMain(p2, 'quality change');
        await A.page.keyboard.press('Escape').catch(() => {});
        await A.page.mouse.click(10, 10).catch(() => {});
      }

      // ---- 3. stop
      const p3 = await sample('stop', 6000, stopShare('stop after the quality change'), { sharing: false });
      checkVoice(p3, 'stop'); checkMain(p3, 'stop');

      // ---- 4. share without audio
      await A.page.evaluate(() => { window.__stripShareAudio = true; });
      const p4 = await sample('share without audio', 12000, startShare);
      checkVoice(p4, 'share without audio'); checkVideo(p4, 'share without audio'); checkMain(p4, 'share without audio');
      await sample('stop 2', 4000, stopShare('stop 2'), { sharing: false });
      await A.page.evaluate(() => { window.__stripShareAudio = false; });

      // ---- 5. muted, share, unmute while sharing
      await click(A, muteBtn);
      await sleep(1500);
      const p5 = await sample('share while muted', 8000, startShare);
      const loud = p5.voice.filter((x) => x != null && x > 5).length;
      if (loud > 2) fails.push(`${mode} share while muted: the viewer hears the muted sharer [${p5.voice.join(' ')}]`);
      checkVideo(p5, 'share while muted');
      const p6 = await sample('unmute while sharing', 8000, () => click(A, unmuteBtn));
      checkVoice(p6, 'unmute while sharing', 3);
      checkVideo(p6, 'unmute while sharing');
      await sample('stop 3', 5000, stopShare('stop 3'), { sharing: false }).then((ph) => checkVoice(ph, 'after the last stop'));
      results[mode] = phases;
    } catch (e) {
      fails.push(`${mode}: ${e.message.split('\n')[0]}`);
      await A.page.screenshot({ path: path.join(tmp, `${mode}-me.png`) }).catch(() => {});
      await B.page.screenshot({ path: path.join(tmp, `${mode}-peer.png`) }).catch(() => {});
      log.push(`screenshots in ${tmp}`);
    } finally {
      for (const b of browsers) await b.close().catch(() => {});
    }
    console.log(`=== ${mode}`);
    for (const l of log) console.log(`  . ${l}`);
    if (fails.length) { failed = true; for (const f of fails) console.error(`  x ${f}`); } else console.log(`  ${mode}: ok`);
  }
  srv.close();
  if (args.json) fs.writeFileSync(String(args.json), JSON.stringify(results, null, 1));
  if (failed) { console.error('shareFreeze: FAIL'); process.exit(1); }
  console.log('shareFreeze: ok');
}

main().catch((e) => { console.error(e); process.exit(1); });
