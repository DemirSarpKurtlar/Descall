'use strict';
/**
 * Repro (owner report 17 Dec 2026, "sağırlaştırılmış / susturulmuş girince onların sesi geliyor"):
 * does a member who joins a server voice channel already deafened (idle deafen in the bottom-left
 * panel, localStorage descall:voice-deafened=1) or muted (descall:localMute=1) hear the room, or
 * send their mic, for a moment right after joining? Also a channel switch while deafened.
 *
 * Real build + mock relay (copied from e2e/screenShareAudio/serverVoice.e2e.cjs), mesh mode,
 * two Chromium browsers with their own fake mic. Samples every ~40 ms from the join click:
 *   - joiner: remote voice <audio> element state (muted / paused) + decoded energy from the peer
 *   - joiner: own mic track enabled + bytes sent; peer: decoded energy from the joiner
 *   - relay: every media-state the joiner sends (what the others see), with time
 *   node e2e/voiceJoinState/joinState.e2e.cjs --dist=dist-e2e [--port=5371] [--join-delay=150]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const mock = require('../perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const DIST = path.resolve(args.dist || path.join(__dirname, '../../dist-e2e'));
const PORT = Number(args.port || 5371);
const JOIN_DELAY = Number(args['join-delay'] ?? 150); // backend assertVoiceAccess (DB) before "joined"
const S = mock.SERVERS[1];
const VOICES = S.channels.filter((c) => c.type === 'voice');
const TOKENS = { 'e2e.fake.token': mock.ME, 'e2e.peer.token': mock.PEER };
const pub = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: null });
const T0 = { at: 0 };
const relayLog = [];
const SEATS = { ref: null };
const consoleLog = [];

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
    const who = String(me.id) === String(mock.PEER.id) ? 'peer' : 'me';
    const room = (ch) => { if (!seats.has(ch)) seats.set(ch, new Map()); return seats.get(ch); };
    const toUser = (ch, uid, ev, payload) => { const s = room(ch).get(String(uid)); if (s) s.socket.emit(ev, payload); };
    const toOthers = (ch, ev, payload) => { for (const [uid, s] of room(ch)) if (uid !== String(me.id)) { if (ev !== 'server:voice:media-state') relayLog.push({ t: Date.now() - T0.at, who, ev: `->${uid.slice(-3)} ${ev} connected=${s.socket.connected}` }); s.socket.emit(ev, payload); } };
    socket.on('server:voice:join', ({ serverId, channelId, muted, deafened } = {}) => {
      relayLog.push({ t: Date.now() - T0.at, who, ev: 'join', channelId });
      setTimeout(() => {
        for (const [ch, r] of seats) if (ch !== channelId && r.get(String(me.id))?.socket === socket) { r.delete(String(me.id)); toOthers(ch, 'server:voice:member-left', { channelId: ch, userId: me.id }); }
        const r = room(channelId);
        const others = [...r.entries()].filter(([uid]) => uid !== String(me.id)).map(([, s]) => ({ ...s.user, ...s.state }));
        // Like serverVoiceHandlers.js: a new seat starts muted:false deafened:false; with the
        // proposed fix it takes the join's own muted / deafened (old clients send neither).
        const state = { muted: muted === true || deafened === true, deafened: deafened === true, cameraOn: false };
        r.set(String(me.id), { socket, user: pub(me), state });
        socket.emit('server:voice:joined', { channelId, serverId, channelName: 'ses', channelType: 'voice', participants: others, canSpeak: true, canStream: true });
        toOthers(channelId, 'server:voice:member-joined', { channelId, user: { ...pub(me), ...state } });
      }, JOIN_DELAY);
    });
    socket.on('server:voice:leave', ({ channelId } = {}) => {
      room(channelId).delete(String(me.id));
      toOthers(channelId, 'server:voice:member-left', { channelId, userId: me.id });
    });
    for (const ev of ['offer', 'answer', 'ice']) {
      socket.on(`server:voice:${ev}`, (p = {}) => {
        if (ev !== 'ice') relayLog.push({ t: Date.now() - T0.at, who, ev });
        toUser(p.channelId, p.toUserId, `server:voice:${ev}`, { ...p, fromUserId: me.id, fromUser: pub(me) });
      });
    }
    socket.on('server:voice:media-state', (p = {}) => {
      relayLog.push({ t: Date.now() - T0.at, who, ev: 'media-state', muted: p.muted, deafened: p.deafened });
      const seat = room(p.channelId).get(String(me.id));
      // Like serverVoiceHandlers.js: no seat yet (join still being checked) = dropped.
      if (!seat) { relayLog.push({ t: Date.now() - T0.at, who, ev: 'media-state DROPPED (no seat yet)' }); return; }
      seat.state = { ...seat.state, muted: Boolean(p.muted), deafened: Boolean(p.deafened) };
      toOthers(p.channelId, 'server:voice:media-state', { ...p, userId: me.id });
    });
    socket.on('disconnect', () => { for (const [ch, r] of seats) if (r.get(String(me.id))?.socket === socket) { r.delete(String(me.id)); toOthers(ch, 'server:voice:member-left', { channelId: ch, userId: me.id }); } });
    SEATS.ref = seats;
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
  window.__snap = async () => {
    const pcs = window.__pcs.filter((pc) => pc.connectionState !== 'closed');
    let inE = 0; let outBytes = 0; let micOn = null; const states = [];
    for (const pc of pcs) {
      states.push(pc.connectionState);
      const st = await pc.getStats();
      st.forEach((s) => {
        if (s.type === 'inbound-rtp' && s.kind === 'audio') inE += s.totalAudioEnergy || 0;
        if (s.type === 'outbound-rtp' && s.kind === 'audio') outBytes += s.bytesSent || 0;
      });
      for (const t of pc.getTransceivers()) if (t.sender.track?.kind === 'audio' && micOn === null) micOn = t.sender.track.enabled;
    }
    const els = [...document.querySelectorAll('audio')].filter((e) => e.srcObject).map((e) => ({ muted: e.muted, paused: e.paused, vol: e.volume }));
    const deafBtn = document.querySelector('.server-voice-dock-btn[aria-pressed][class*="is-off"]');
    return { inE, outBytes, micOn, states, els, now: Date.now() };
  };
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'join-state-'));
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi, onSocket: voiceRelay() });
  const base = `http://127.0.0.1:${srv.port}`;
  const launch = (f0, name) => {
    const wav = path.join(tmp, `${name}.wav`);
    fs.writeFileSync(wav, voiceWav(4, 48000, f0));
    return pw.chromium.launch({
      executablePath: process.env.CHROME_PATH || undefined,
      args: ['--no-sandbox', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    });
  };
  const scenario = args.scenario || 'deafened';
  const browsers = [await launch(130, 'me'), await launch(210, 'peer')];
  const open = async (browser, who, store, channel) => {
    const user = who === 'peer' ? mock.PEER : mock.ME;
    const token = who === 'peer' ? 'e2e.peer.token' : 'e2e.fake.token';
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', permissions: ['camera', 'microphone'] });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (url.startsWith(base) && /\/auth\/me$/.test(new URL(url).pathname)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user }) });
      if (/^(data|blob):/.test(url) || url.startsWith(base)) return r.continue();
      return r.abort();
    });
    await ctx.addInitScript(([api, me, tok, st]) => {
      if (sessionStorage.getItem('__seeded')) return;
      sessionStorage.setItem('__seeded', '1');
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', tok);
      localStorage.setItem('descall_user', JSON.stringify(me));
      for (const [k, v] of Object.entries(st || {})) localStorage.setItem(k, v);
    }, [base, user, token, store]);
    await ctx.addInitScript(([api]) => { window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api; }, [base]);
    await ctx.addInitScript(PROBE);
    const page = await ctx.newPage();
    page.on('console', (m) => { const t = m.text(); if (/Voice|voice|mesh|offer|Ice|ICE/.test(t)) consoleLog.push(`${Date.now() - T0.at}ms ${who}: ${t.slice(0, 220)}`); });
    await page.goto(`${base}/servers/${S.id}/${channel.id}`, { waitUntil: 'load' });
    await page.waitForSelector('.server-voice-dock-btn.join', { timeout: 25000 });
    return { ctx, page, who };
  };
  const join = async (P) => {
    await P.page.locator('.server-voice-dock-btn.join').first().click();
    await P.page.waitForSelector('.server-voice-dock-btn.leave', { timeout: 15000 });
  };

  const sampleJoin = async (A, B, ms, act) => {
    const rows = [];
    T0.at = Date.now();
    const a0 = await A.page.evaluate(() => window.__snap());
    const b0 = await B.page.evaluate(() => window.__snap());
    const actP = act();
    let prevA = a0; let prevB = b0;
    while (Date.now() - T0.at < ms) {
      const [a, b] = await Promise.all([A.page.evaluate(() => window.__snap()), B.page.evaluate(() => window.__snap())]);
      rows.push({
        t: Date.now() - T0.at,
        aHearsE: +(a.inE - prevA.inE).toFixed(5), // energy the joiner decoded from the peer in this window
        aEl: a.els.map((e) => `${e.muted ? 'MUTED' : 'open'}${e.paused ? '/paused' : ''}`).join(',') || '-',
        aMicOn: a.micOn, aSentB: a.outBytes - prevA.outBytes,
        bHearsE: +(b.inE - prevB.inE).toFixed(5), // energy the peer decoded from the joiner
        aPc: a.states.join(','),
      });
      prevA = a; prevB = b;
      await sleep(40);
    }
    await actP;
    return rows;
  };

  const out = { scenario, joinDelayMs: JOIN_DELAY };
  try {
    if (scenario === 'switch') {
      // me: joins ses-4 alone, deafens with the room's own deafen button, then clicks ses-9 where peer talks.
      const B = await open(browsers[0], 'me', {}, VOICES[1]);
      await join(B);
      const A = await open(browsers[1], 'peer', { 'descall:voice-deafened': '0', 'descall:localMute': '0' }, VOICES[0]);
      await join(A);
      await sleep(800);
      // --via=panel: the bottom-left panel (its Ctrl+Shift+D shortcut, writes the saved pref);
      // --via=dock: the voice room's own headphones button (ServerVoicePanel, does not).
      const via = args.via || 'dock';
      if (via === 'panel') {
        await A.page.locator('.uvp-split-main').nth(1).click();
      } else {
        await A.page.locator('.server-voice-dock-btn[aria-pressed]').nth(1).evaluate((el) => el.click());
      }
      out.deafenedVia = via;
      out.deafenedBefore = await A.page.evaluate(() => [...document.querySelectorAll('.server-voice-dock-btn[aria-pressed]')].map((b) => b.getAttribute('aria-label') + '=' + b.getAttribute('aria-pressed')).join(' | '));
      await sleep(600);
      out.prefAfterDeafen = await A.page.evaluate(() => localStorage.getItem('descall:voice-deafened'));
      const rows = await sampleJoin(A, B, Number(args.ms || 10000), async () => {
        await A.page.getByText(VOICES[1].name, { exact: true }).first().click();
        await sleep(400);
        const btn = A.page.locator('.server-voice-dock-btn.join').first();
        if (await btn.count()) await btn.click().catch(() => {});
      });
      out.rows = rows;
    } else {
      const store = scenario === 'muted' ? { 'descall:localMute': '1', 'descall:voice-deafened': '0' } : { 'descall:voice-deafened': '1', 'descall:localMute': '0' };
      // The member already in the room is 'me' (lower id: offers, like the existing e2e);
      // the joiner with the saved state is 'peer'.
      const B = await open(browsers[0], 'me', {}, VOICES[0]);
      await join(B);
      const A = await open(browsers[1], 'peer', store, VOICES[0]);
      await sleep(1500);
      const rows = await sampleJoin(A, B, Number(args.ms || 10000), () => join(A));
      out.rows = rows;
      await sleep(1500);
    }
  } finally {
    out.relay = relayLog.filter((r) => r.t >= 0);
    out.roomSees = SEATS.ref ? Object.fromEntries([...SEATS.ref].map(([ch, r]) => [ch, Object.fromEntries([...r].map(([u, x]) => [u.slice(-3), x.state]))])) : null;
    out.console = consoleLog.filter((l) => !/^\d{10,}/.test(l));
    for (const b of browsers) await b.close().catch(() => {});
    srv.close();
  }
  const file = args.out || path.join(tmp, `${scenario}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 1));
  // Summary
  const r = out.rows || [];
  const firstHeard = r.find((x) => x.aHearsE > 0.0005 && /open/.test(x.aEl));
  const firstMuted = r.find((x) => /MUTED/.test(x.aEl));
  const heardMs = r.filter((x) => x.aHearsE > 0.0005 && /open/.test(x.aEl)).map((x) => x.t);
  const micLive = r.filter((x) => x.aMicOn === true).map((x) => x.t);
  const leaked = r.filter((x) => x.bHearsE > 0.0005).map((x) => x.t);
  console.log(JSON.stringify({ scenario, joinDelayMs: JOIN_DELAY, deafenedVia: out.deafenedVia, deafenedBefore: out.deafenedBefore, prefAfterDeafen: out.prefAfterDeafen,
    joinerHeardPeer_ms: heardMs.length ? [heardMs[0], heardMs[heardMs.length - 1]] : null,
    firstElementOpenWithAudio: firstHeard?.t ?? null, firstElementMuted: firstMuted?.t ?? null,
    joinerMicEnabled_ms: micLive.length ? [micLive[0], micLive[micLive.length - 1]] : null,
    peerHeardJoiner_ms: leaked.length ? [leaked[0], leaked[leaked.length - 1]] : null,
    relay: out.relay.filter((x) => x.who === 'peer').map((x) => `${x.t}ms ${x.ev}${x.ev === 'media-state' ? ` muted=${x.muted} deafened=${x.deafened}` : ''}`),
    roomSees: out.roomSees, file }, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
