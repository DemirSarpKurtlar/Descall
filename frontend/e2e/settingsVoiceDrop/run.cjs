'use strict';

/**
 * "Ayarlar'a girdiğimde ses gidiyor" (Dec 2026, Windows desktop 4.7.1, voice call): does the call
 * audio survive Settings? Real built app, two Chromium browsers with their own fake microphone,
 * through the relays of screenShareAudio (server voice mesh, DM, real group handlers).
 *
 *   --scenario=walk (default): in the call, "me" opens Settings, walks every tab (Ses ve Görüntü:
 *     mic test, test sound, camera preview, closing with the test running), closes it, peeks again.
 *   --scenario=test-then-join (server voice): the mic test runs while idle, "me" joins the voice
 *     channel behind Settings, then closes Settings. Before the fix closing disposed the call's
 *     noise suppression session (the test released "the active session"): live but silent track.
 *
 * Checked from getStats and the DOM in both directions: the other side keeps decoding the mic
 * (totalAudioEnergy grows per 400 ms window), the voice <audio> element keeps playing, me's mic
 * sender stays live + enabled, the bottom-left user panel is not remounted.
 *   --mode=server|dm|group, --shell=web|tauri (Tauri emulation of e2e/tauriScreens.e2e.cjs for
 *   "me", build in --tdist, default dist-tauri-e2e), --preset=key=value,... (localStorage of "me").
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   PLAYWRIGHT_MODULE=<path> node e2e/settingsVoiceDrop/run.cjs [--dist=dist-e2e] [--port=5361] [--scenario=...]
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
const S = mock.SERVERS[1];
const VOICE = S.channels.find((c) => c.type === 'voice');
const ME = mock.ME;
const PEER = mock.PEER;
const GROUP_ID = '00000000-0000-4000-8000-000000009001';
const MODE = String(args.mode || 'server');
// --scenario=test-then-join (server voice): the mic test runs in Ses ve Görüntü while idle, then
// "me" joins the voice channel behind Settings and closes Settings with the test still running.
const SCENARIO = String(args.scenario || 'walk');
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

// Page-side probe: every RTCPeerConnection the app builds, and a snapshot of the audio.
const PROBE = () => {
  const Orig = window.RTCPeerConnection;
  window.__pcs = [];
  window.RTCPeerConnection = function (...a) { const pc = new Orig(...a); window.__pcs.push(pc); return pc; };
  window.RTCPeerConnection.prototype = Orig.prototype;
  Object.setPrototypeOf(window.RTCPeerConnection, Orig);
  window.__audioSnap = async () => {
    const pcs = window.__pcs.filter((pc) => pc.connectionState !== 'closed');
    const out = { pcs: [] };
    const els = [...document.querySelectorAll('audio')].map((el) => ({
      el,
      ids: (el.srcObject?.getAudioTracks?.() || []).map((t) => t.id),
      paused: el.paused, muted: el.muted, volume: el.volume, ready: el.readyState,
    }));
    for (const pc of pcs) {
      const stats = await pc.getStats();
      const inbound = []; const outbound = [];
      stats.forEach((s) => {
        if (s.type === 'inbound-rtp' && s.kind === 'audio') inbound.push({ mid: s.mid, energy: s.totalAudioEnergy || 0, level: s.audioLevel || 0, packets: s.packetsReceived || 0, trackIdentifier: s.trackIdentifier });
        if (s.type === 'outbound-rtp' && s.kind === 'audio') outbound.push({ mid: s.mid, bytes: s.bytesSent || 0 });
      });
      const tx = pc.getTransceivers().map((t) => ({
        mid: t.mid, dir: t.currentDirection, stopped: t.stopped,
        sendKind: t.sender.track?.kind || null, sendRole: t.sender.track?.__descallRole || null,
        sendState: t.sender.track ? `${t.sender.track.readyState}/${t.sender.track.enabled ? 'on' : 'off'}/${t.sender.track.muted ? 'muted' : 'live'}/${t.sender.track.contentHint || ''}` : null,
        recvKind: t.receiver.track?.kind, recvId: t.receiver.track?.id,
        // which <audio> elements carry this receiver's track
        inEls: els.filter((e) => e.ids.includes(t.receiver.track?.id)).map((e) => ({ paused: e.paused, muted: e.muted, volume: e.volume, n: e.ids.length })),
      }));
      const fmtp = (sdp) => {
        if (!sdp) return [];
        const res = []; let cur = null;
        for (const line of sdp.split(/\r?\n/)) {
          if (line.startsWith('m=')) { cur = { kind: line.slice(2).split(' ')[0], mid: null, opus: null }; res.push(cur); }
          else if (cur && line.startsWith('a=mid:')) cur.mid = line.slice(6);
          else if (cur && cur.kind === 'audio' && /^a=fmtp:\d+ .*useinbandfec/.test(line) && !cur.opus) cur.opus = line.replace(/^a=fmtp:\d+ /, '');
        }
        return res.filter((r) => r.kind === 'audio').map((r) => ({ mid: r.mid, opus: r.opus }));
      };
      out.pcs.push({ state: pc.connectionState, inbound, outbound, tx, local: fmtp(pc.localDescription?.sdp), remote: fmtp(pc.remoteDescription?.sdp) });
    }
    out.elements = els.map(({ el, ...rest }) => rest);
    return out;
  };
};

const SHELL = String(args.shell || 'web');
const TDIST = path.resolve(args.tdist || path.join(__dirname, '../../dist-tauri-e2e'));
const TAURI_ORIGIN = 'https://tauri.localhost';
const TAURI_API = 'https://des-call.onrender.com';
const tauri = SHELL === 'tauri' ? require('../tauriScreens.e2e.cjs') : null;
// --preset=key=value,key=value: localStorage for "me" before boot (e.g. descall:voice-deafened=1).
const PRESET = String(args.preset || '').split(',').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i), kv.slice(i + 1)]; });
const NAV = '.us-nav-item, .s3-side .s3-row[data-nav]';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-voice-'));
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
  const browsers = [await launch(130, 'me'), await launch(210, 'peer')];
  const fails = [];
  const log = [];
  const open = async (browser, who) => {
    const user = who === 'peer' ? mock.PEER : mock.ME;
    const token = who === 'peer' ? 'e2e.peer.token' : 'e2e.fake.token';
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'en-US', permissions: ['camera', 'microphone'] });
    const asTauri = SHELL === 'tauri' && who === 'me';
    if (asTauri) {
      // Tauri emulation (e2e/tauriScreens.e2e.cjs): the ELECTRON_BUILD at https://tauri.localhost
      // with the shipped CSP, fake __TAURI_INTERNALS__, the shell shims; API host -> the relay.
      await ctx.route('**/*', async (rt) => {
        const url = rt.request().url();
        if (/^(data|blob):/.test(url)) return rt.continue();
        const u = new URL(url);
        if (u.origin === TAURI_ORIGIN) {
          let key = decodeURIComponent(u.pathname).replace(/^\/+/, '');
          if (!key || !fs.existsSync(path.join(TDIST, key)) || fs.statSync(path.join(TDIST, key)).isDirectory()) {
            const segs = key.split('/').filter(Boolean);
            const ext = (segs[segs.length - 1] || '').split('.').slice(1).pop();
            let found = null;
            if (ext && !/^html?$/i.test(ext)) for (let i = 1; i < segs.length && !found; i++) if (fs.existsSync(path.join(TDIST, segs.slice(i).join('/')))) found = segs.slice(i).join('/');
            key = found || 'index.html';
          }
          const file = path.join(TDIST, key);
          const ext = path.extname(file);
          const body = fs.readFileSync(file);
          const headers = { 'content-type': tauri.MIME[ext] || 'application/octet-stream' };
          if (ext === '.html') headers['content-security-policy'] = tauri.cspHeader(body.toString('utf8'));
          return rt.fulfill({ status: 200, headers, body }).catch(() => {});
        }
        if (u.origin === TAURI_API) {
          if (/\/auth\/me$/.test(u.pathname)) return rt.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': TAURI_ORIGIN, 'access-control-allow-credentials': 'true' }, body: JSON.stringify({ user }) }).catch(() => {});
          try {
            const res = await rt.fetch({ url: `${base}${u.pathname}${u.search}`, headers: { ...rt.request().headers(), origin: TAURI_ORIGIN } });
            const h = { ...res.headers(), 'access-control-allow-origin': TAURI_ORIGIN, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
            return await rt.fulfill({ status: res.status(), headers: h, body: await res.body() });
          } catch {
            return rt.abort().catch(() => {});
          }
        }
        return rt.abort().catch(() => {});
      });
      await ctx.routeWebSocket(/^wss?:\/\//, (ws) => {
        const u = new URL(ws.url());
        if (u.host !== new URL(TAURI_API).host) return ws.close();
        ws.connectToServer(`ws://127.0.0.1:${srv.port}${u.pathname}${u.search}`);
      });
      await ctx.addInitScript(tauri.fakeTauri, token);
      for (const f of ['premium-shim.js', 'electron-api-shim.js', 'premium-hud-shim.js', 'premium-launcher-shim.js', 'shell-notif.js', 'shell-overlay.js', 'tray-menu-shim.js', 'native-screen-share.js']) {
        await ctx.addInitScript({ content: fs.readFileSync(path.join(__dirname, '../../../desktop/app/shim', f), 'utf8') });
      }
    } else {
      await ctx.route('**/*', (r) => {
        const url = r.request().url();
        if (url.startsWith(base) && /\/auth\/me$/.test(new URL(url).pathname)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user }) });
        if (/^(data|blob):/.test(url) || url.startsWith(base)) return r.continue();
        return r.abort();
      });
    }
    await ctx.addInitScript(([api, me, tok, web]) => {
      if (web) { window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api; }
      localStorage.setItem('descall_language', 'en');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', tok);
      localStorage.setItem('descall_user', JSON.stringify(me));
    }, [base, user, token, !asTauri]);
    for (const [k, v] of PRESET) await ctx.addInitScript(([key, val]) => { try { localStorage.setItem(key, val); } catch { /* */ } }, [k, v]);
    await ctx.addInitScript(PROBE);
    const page = await ctx.newPage();
    page.on('console', (m) => { const t = m.text(); if (/ServerVoice|NoiseSupp|failsafe|fallback|AudioOutput|VoiceGain|mic/i.test(t)) log.push(`${who}: ${t.slice(0, 200)}`); });
    page.on('pageerror', (e) => log.push(`${who} pageerror: ${String(e.message || e).slice(0, 200)}`));
    const origin = asTauri ? TAURI_ORIGIN : base;
    if (MODE === 'server') {
      await page.goto(`${origin}/servers/${S.id}/${VOICE.id}`, { waitUntil: 'load' });
      await page.waitForSelector('.server-voice-dock-btn.join', { timeout: 25000 }).catch(async (e) => {
        await page.screenshot({ path: path.join(tmp, `${who}-nojoin.png`) }).catch(() => {});
        console.log(`[${who}] join button missing, screenshot in ${tmp}, url ${page.url()}`);
        throw e;
      });
      if (!(SCENARIO === 'test-then-join' && who === 'me')) {
        await page.locator('.server-voice-dock-btn.join').first().click();
        await page.waitForSelector('.server-voice-dock-btn.leave', { timeout: 15000 });
      }
    } else if (who === 'peer') {
      await page.goto(`${origin}/direct`, { waitUntil: 'load' });
    } else {
      await page.goto(MODE === 'dm' ? `${origin}/direct/${PEER.username}` : `${origin}/groups/${GROUP_ID}`, { waitUntil: 'load' });
      await page.waitForSelector('button[aria-label="Voice Call"]', { timeout: 25000 });
      await sleep(1500);
    }
    return { ctx, page, who };
  };

  // Mic receiver = the audio transceiver the remote did not announce as the share:
  // read it from the sharer's side (its mic sender mid) so this check never trusts the app.
  const micMidOf = (snap) => snap.pcs[0]?.tx.find((t) => t.sendKind === 'audio' && t.sendRole !== 'screen-audio')?.mid ?? null;

  const measure = async (A, B, label) => {
    const a1 = await A.page.evaluate(() => window.__audioSnap());
    const b1 = await B.page.evaluate(() => window.__audioSnap());
    await sleep(2500);
    const a2 = await A.page.evaluate(() => window.__audioSnap());
    const b2 = await B.page.evaluate(() => window.__audioSnap());
    for (const [rx1, rx2, tx2, rxName, txName] of [[a1, a2, b2, A.who, B.who], [b1, b2, a2, B.who, A.who]]) {
      const mid = micMidOf(tx2);
      const pc1 = rx1.pcs[0]; const pc2 = rx2.pcs[0];
      if (!pc2) { fails.push(`${label}: ${rxName} has no peer connection`); continue; }
      const i1 = pc1?.inbound.find((x) => x.mid === mid); const i2 = pc2.inbound.find((x) => x.mid === mid);
      const dE = (i2?.energy || 0) - (i1?.energy || 0);
      const t = pc2.tx.find((x) => x.mid === mid);
      const el = t?.inEls?.[0];
      const playing = Boolean(el && !el.paused && !el.muted && el.volume > 0);
      const sender = tx2.pcs[0]?.tx.find((x) => x.mid === mid);
      log.push(`${label}: ${rxName} <- ${txName} mic mid ${mid}: energy +${dE.toFixed(4)} level ${(i2?.level || 0).toFixed(3)}, element ${el ? JSON.stringify(el) : 'NONE'}; ${txName} mic sender ${sender?.sendState}; ${rxName} local fmtp ${JSON.stringify(pc2.local)}`);
      if (!(dE > 0.0005)) fails.push(`${label}: ${rxName} decodes no voice from ${txName} (mic mid ${mid}, energy +${dE.toFixed(5)})`);
      if (!playing) fails.push(`${label}: ${rxName} plays no element with ${txName}'s mic track (${el ? JSON.stringify(el) : 'not bound to any <audio>'})`);
      const micLine = pc2.local.find((l) => l.mid === mid);
      if (micLine?.opus && /stereo=1/.test(micLine.opus)) fails.push(`${label}: ${rxName} asks for ${txName}'s mic as music (${micLine.opus})`);
    }
    return { a: a2, b: b2 };
  };

  // Per-window voice energy in both directions (mic mid only): shows a dip or a cut in time.
  const series = async (A, B, ms, label, during = null) => {
    const rows = { [`${A.who}<-${B.who}`]: [], [`${B.who}<-${A.who}`]: [] };
    let prev = null;
    const t0 = Date.now();
    let action = during;
    while (Date.now() - t0 < ms) {
      if (action && Date.now() - t0 > 1500) { const f = action; action = null; void f(); }
      const a = await A.page.evaluate(() => window.__audioSnap());
      const b = await B.page.evaluate(() => window.__audioSnap());
      const cur = {};
      for (const [rx, tx, key] of [[a, b, `${A.who}<-${B.who}`], [b, a, `${B.who}<-${A.who}`]]) {
        const mid = micMidOf(tx);
        cur[key] = rx.pcs[0]?.inbound.find((x) => x.mid === mid)?.energy || 0;
        if (prev) rows[key].push(Math.round((cur[key] - prev[key]) * 1000));
      }
      prev = cur;
      await sleep(400);
    }
    for (const [k, v] of Object.entries(rows)) log.push(`${label} ${k} energy/400ms (x1e-3): ${v.join(' ')}`);
    return rows;
  };


  // Sender health on "me": every connected link's mic sender (track id, live, enabled).
  const senderState = (P) => P.page.evaluate(() => window.__pcs
    .filter((pc) => pc.connectionState !== 'closed')
    .map((pc) => pc.getSenders().filter((s) => s.track?.kind === 'audio' && s.track.__descallRole !== 'screen-audio').map((s) => ({ id: s.track.id, state: s.track.readyState, enabled: s.track.enabled, muted: s.track.muted })))
    .flat());

  // The gear of the bottom-left user panel (classic .uvp-gear, desk nav .uvp-ibtn).
  const openSettings = async (page) => {
    const ok = await page.evaluate(() => {
      const btn = document.querySelector('.uvp-gear') || [...document.querySelectorAll('.uvp-ibtn')].pop();
      if (!btn) return false;
      btn.click();
      return true;
    });
    if (ok) return 'open Settings (gear)';
    await page.evaluate(() => { history.pushState({}, '', '/settings'); dispatchEvent(new PopStateEvent('popstate')); });
    return 'open Settings by route';
  };

  // Walk Settings like a user: open it from the bottom-left gear, every section, the voice tab
  // with its mic test / test sound / camera preview, leave it with the mic test still running,
  // then close Settings while the test runs again.
  const walkSettings = async (P) => {
    const page = P.page;
    const steps = [];
    const click = async (sel, label) => {
      const ok = await page.locator(sel).first().evaluate((el) => { el.click(); return true; }).catch(() => false);
      steps.push(`${label}${ok ? '' : ' (missing)'}`);
      return ok;
    };
    // The bottom-left user / voice panel must stay the same element: a remount
    // re-runs its "apply the idle deafen choice" effect.
    await page.evaluate(() => {
      window.__uvpEl = document.querySelector('.uvp');
      window.__uvpLost = 0;
      clearInterval(window.__uvpTimer);
      window.__uvpTimer = setInterval(() => {
        if (window.__uvpEl && !window.__uvpEl.isConnected) {
          window.__uvpLost += 1;
          window.__uvpEl = document.querySelector('.uvp');
        }
      }, 50);
    });
    steps.push(await openSettings(page));
    await page.waitForSelector(NAV, { timeout: 10000 }).catch(async (e) => {
      await page.screenshot({ path: path.join(tmp, `${P.who}-nosettings.png`) }).catch(() => {});
      log.push(`${P.who}: Settings did not open, screenshot in ${tmp}, url ${page.url()}, gear ${await page.locator('.uvp-gear').count()}`);
      throw e;
    });
    await sleep(800);
    const n = await page.locator(NAV).count();
    for (let i = 0; i < n; i++) {
      const label = await page.locator(NAV).nth(i).innerText().catch(() => `#${i}`);
      await page.locator(NAV).nth(i).evaluate((el) => el.click()).catch(() => {});
      steps.push(`tab ${label.split('\n')[0]}`);
      await sleep(700);
      if (await page.locator('[data-testid="voice-tab"]').count()) {
        await click('[data-testid="s4v-mic-start"]', 'mic test start');
        await sleep(1800);
        await click('[data-testid="s4v-mic-stop"]', 'mic test stop');
        await click('[data-testid="s4v-test-sound"]', 'test sound');
        await sleep(1200);
        await click('[data-testid="s4v-cam-start"]', 'camera preview');
        await sleep(1500);
        await click('[data-testid="s4v-cam-stop"]', 'camera stop');
        await click('[data-testid="s4v-mic-start"]', 'mic test start (left running)');
        await sleep(1200);
      }
    }
    // Back to the voice tab, start the test and close Settings while it runs.
    const voiceIdx = await page.locator(NAV).evaluateAll((els) => els.findIndex((el) => el.dataset.nav === 'voice' || el.dataset.tab === 'voice' || /Voice & Video|Ses ve G/.test(el.textContent || '')));
    if (voiceIdx >= 0) {
      await page.locator(NAV).nth(voiceIdx).evaluate((el) => el.click());
      await sleep(700);
      await click('[data-testid="s4v-mic-start"]', 'mic test start (closing Settings)');
      await sleep(1200);
    }
    await page.keyboard.press('Escape');
    steps.push('Escape');
    await page.waitForSelector(NAV, { state: 'detached', timeout: 6000 }).catch(async () => {
      steps.push('Settings still open after Escape');
    });
    await sleep(400);
    const uvp = await page.evaluate(() => ({ had: Boolean(window.__uvpEl), lost: window.__uvpLost || 0 }));
    steps.push(`user panel remounts: ${uvp.lost}${uvp.had ? '' : ' (no panel)'}`);
    log.push(`${P.who} walk: ${steps.join(' > ')}`);
    return uvp;
  };

  // Energy per 400 ms window in both directions while `action` runs (and 3 s after it).
  const watch = async (A, B, label, action) => {
    const rows = { [`${A.who}<-${B.who}`]: [], [`${B.who}<-${A.who}`]: [] };
    const elementRows = [];
    let prev = null;
    let done = false;
    const run = action().catch((e) => { fails.push(`${label}: walk failed: ${String(e.message || e).slice(0, 200)}`); }).finally(() => { done = true; });
    let doneAt = 0;
    while (!done || Date.now() - doneAt < 3000) {
      if (done && !doneAt) doneAt = Date.now();
      const a = await A.page.evaluate(() => window.__audioSnap());
      const b = await B.page.evaluate(() => window.__audioSnap());
      const cur = {};
      for (const [rx, tx, key] of [[a, b, `${A.who}<-${B.who}`], [b, a, `${B.who}<-${A.who}`]]) {
        const mid = micMidOf(tx);
        cur[key] = rx.pcs[0]?.inbound.find((x) => x.mid === mid)?.energy || 0;
        if (prev) rows[key].push(Math.round((cur[key] - prev[key]) * 1000));
        if (key === `${A.who}<-${B.who}`) {
          const t = rx.pcs[0]?.tx.find((x) => x.mid === mid);
          const el = t?.inEls?.[0];
          elementRows.push(el ? (!el.paused && !el.muted && el.volume > 0 ? 'p' : 'X') : '-');
        }
      }
      prev = cur;
      await sleep(400);
    }
    await run;
    for (const [k, v] of Object.entries(rows)) {
      log.push(`${label} ${k} energy/400ms (x1e-3): ${v.join(' ')}`);
      // Two windows in a row with no decoded voice = a cut the user hears.
      for (let i = 1; i < v.length; i++) {
        if (v[i] <= 0 && v[i - 1] <= 0) { fails.push(`${label}: ${k} voice cut (windows ${i - 1}-${i}: ${v.slice(Math.max(0, i - 3), i + 3).join(' ')})`); break; }
      }
    }
    log.push(`${label} ${A.who} element playing per window: ${elementRows.join('')}`);
    if (elementRows.some((x) => x !== 'p')) fails.push(`${label}: ${A.who}'s element for ${B.who} stopped playing (${elementRows.join('')})`);
  };

  try {
    const A = await open(browsers[0], 'me');
    const B = await open(browsers[1], 'peer');
    if (SCENARIO === 'test-then-join') {
      // Idle: Settings > Ses ve Görüntü, mic test on (its own capture + noise suppression session).
      const steps = [await openSettings(A.page)];
      await A.page.waitForSelector(NAV, { timeout: 10000 });
      await A.page.locator(NAV).evaluateAll((els) => els.find((el) => el.dataset.nav === 'voice')?.click());
      await A.page.waitForSelector('[data-testid="s4v-mic-start"]', { timeout: 10000 });
      await A.page.locator('[data-testid="s4v-mic-start"]').first().evaluate((el) => el.click());
      await sleep(1500);
      steps.push('mic test start (idle)');
      // Join the voice channel behind Settings (the dock button is still in the page).
      await A.page.locator('.server-voice-dock-btn.join').first().evaluate((el) => el.click());
      await A.page.waitForSelector('.server-voice-dock-btn.leave', { state: 'attached', timeout: 15000 });
      steps.push('joined voice behind Settings');
      await A.page.waitForFunction(() => window.__pcs.some((pc) => pc.connectionState === 'connected'), null, { timeout: 20000 }).catch(() => fails.push('no connection'));
      await sleep(3000);
      // The idle test ends by itself once the call has the microphone (no second capture).
      const testEnded = await A.page.waitForSelector('[data-testid="s4v-mic-stop"]', { state: 'detached', timeout: 4000 }).then(() => true).catch(() => false);
      steps.push(testEnded ? 'mic test ended by the join' : 'mic test still running in the call');
      if (!testEnded) fails.push('the idle mic test kept running next to the call');
      await measure(A, B, 'joined, test was running');
      await watch(A, B, 'close Settings after the idle test', async () => {
        await A.page.keyboard.press('Escape');
        await A.page.waitForSelector(NAV, { state: 'detached', timeout: 6000 }).catch(() => steps.push('Settings still open after Escape'));
        steps.push('Escape');
      });
      log.push(`me: ${steps.join(' > ')}`);
      await sleep(1000);
      await measure(A, B, 'after Settings closed');
      const after = await senderState(A);
      log.push(`me mic senders after: ${JSON.stringify(after)}`);
      for (const st of after) if (st.state !== 'live' || !st.enabled) fails.push(`me mic sender after Settings: ${JSON.stringify(st)}`);
    } else {
    if (MODE !== 'server') {
      await A.page.locator('button[aria-label="Voice Call"]').first().evaluate((el) => el.click());
      await B.page.waitForSelector('.incoming-call-btn--accept', { timeout: 15000 });
      await B.page.locator('.incoming-call-btn--accept').first().evaluate((el) => el.click());
    }
    await A.page.waitForFunction(() => window.__pcs.some((pc) => pc.connectionState === 'connected'), null, { timeout: 20000 }).catch(() => fails.push('no connection'));
    await sleep(3000);
    await measure(A, B, 'before Settings');
    const before = await senderState(A);
    log.push(`me mic senders before: ${JSON.stringify(before)}`);
    await watch(A, B, 'Settings walk', () => walkSettings(A));
    await sleep(1000);
    await measure(A, B, 'after Settings');
    const after = await senderState(A);
    log.push(`me mic senders after: ${JSON.stringify(after)}`);
    for (const s of after) {
      if (s.state !== 'live' || !s.enabled) fails.push(`me mic sender after Settings: ${JSON.stringify(s)}`);
    }
    if (before[0] && after[0] && before[0].id !== after[0].id) log.push('me mic sender track was replaced while Settings was open');
    // A second open / close round, quick, like a user peeking in.
    await watch(A, B, 'Settings peek', async () => {
      await openSettings(A.page);
      await A.page.waitForSelector(NAV, { timeout: 10000 });
      await sleep(1500);
      await A.page.keyboard.press('Escape');
    });
    await measure(A, B, 'after peek');
    }
  } finally {
    for (const b of browsers) await b.close().catch(() => {});
    srv.close();
  }
  for (const l of log) console.log(`  . ${l}`);
  if (fails.length) {
    console.error(`settingsVoiceDrop(${MODE}, ${SHELL}, ${SCENARIO}): ${fails.length} failure(s)`);
    for (const f of fails) console.error(`  x ${f}`);
    process.exit(1);
  }
  console.log(`settingsVoiceDrop(${MODE}, ${SHELL}, ${SCENARIO}): ok`);
}

main().catch((e) => { console.error(e); process.exit(1); });
