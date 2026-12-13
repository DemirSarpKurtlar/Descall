'use strict';

/**
 * "ekran paylaşınca ses gidiyo" (Dec 2026): does the call audio survive a screen share with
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
      socket.on(`server:voice:${ev}`, (p = {}) => toUser(p.channelId, p.toUserId, `server:voice:${ev}`, { ...p, fromUserId: me.id, fromUser: pub(me) }));
    }
    socket.on('server:voice:media-state', (p = {}) => {
      toOthers(p.channelId, 'server:voice:media-state', { ...p, userId: me.id });
    });
    // Like the backend: screen:start -> screen:started (after an async DB check), stop -> stopped.
    socket.on('server:voice:screen:start', (p = {}) => setTimeout(() => toOthers(p.channelId, 'server:voice:screen:started', { channelId: p.channelId, fromUserId: String(me.id), fromUser: pub(me), ...(p.screen ? { screen: p.screen } : {}) }), Number(process.env.E2E_SCREEN_START_DELAY_MS || 40)));
    socket.on('server:voice:screen:stop', (p = {}) => toOthers(p.channelId, 'server:voice:screen:stopped', { channelId: p.channelId, fromUserId: String(me.id) }));
    socket.on('disconnect', () => { for (const [ch, r] of seats) if (r.get(String(me.id))?.socket === socket) { r.delete(String(me.id)); toOthers(ch, 'server:voice:member-left', { channelId: ch, userId: me.id }); } });
  };
}

const extraApi = (p) => {
  if (/\/webrtc\/media-config$/.test(p)) return { mode: 'mesh' };
  if (/\/webrtc\/ice-config$/.test(p)) return { iceServers: [] };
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-audio-'));
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi, onSocket: voiceRelay() });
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
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', permissions: ['camera', 'microphone'] });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (url.startsWith(base) && /\/auth\/me$/.test(new URL(url).pathname)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user }) });
      if (/^(data|blob):/.test(url) || url.startsWith(base)) return r.continue();
      return r.abort();
    });
    await ctx.addInitScript(([api, me, tok]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', tok);
      localStorage.setItem('descall_user', JSON.stringify(me));
    }, [base, user, token]);
    await ctx.addInitScript(PROBE);
    const page = await ctx.newPage();
    page.on('console', (m) => { const t = m.text(); if (/ServerVoice|ScreenShare|NoiseSupp|failsafe|fallback/i.test(t)) log.push(`${who}: ${t.slice(0, 200)}`); });
    page.on('pageerror', (e) => log.push(`${who} pageerror: ${String(e.message || e).slice(0, 200)}`));
    await page.goto(`${base}/servers/${S.id}/${VOICE.id}`, { waitUntil: 'load' });
    await page.waitForSelector('.server-voice-dock-btn.join', { timeout: 25000 }).catch(async (e) => {
      await page.screenshot({ path: path.join(tmp, `${who}-nojoin.png`) }).catch(() => {});
      console.log(`[${who}] join button missing, screenshot in ${tmp}, url ${page.url()}`);
      throw e;
    });
    await page.locator('.server-voice-dock-btn.join').first().click();
    await page.waitForSelector('.server-voice-dock-btn.leave', { timeout: 15000 });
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

  try {
    const A = await open(browsers[0], 'me');
    const B = await open(browsers[1], 'peer');
    await A.page.waitForFunction(() => window.__pcs.some((pc) => pc.connectionState === 'connected'), null, { timeout: 20000 }).catch(() => fails.push('no connection'));
    await sleep(3000);
    await measure(A, B, 'before share');

    // Peer shares the screen with audio (started 1.5 s into a 9 s energy series).
    await series(A, B, 9000, 'share start', async () => {
      await B.page.locator('.server-voice-dock-btn[aria-label="Ekranı Paylaş"]').first().evaluate((el) => el.click());
      await B.page.getByText('Paylaşmaya başla', { exact: true }).first().evaluate((el) => el.closest('button')?.click(), null, { timeout: 5000 }).catch(() => {});
    });
    const shared = await A.page.waitForSelector('.server-voice-screen video, .server-voice-tile.is-screen-share', { timeout: 15000 }).then(() => true, () => false);
    if (!shared) fails.push('the share did not reach the other member');
    await sleep(2500);
    const during = await measure(A, B, 'during share');
    const shareAudio = during.b.pcs[0]?.tx.find((t) => t.sendRole === 'screen-audio');
    log.push(`during share: sharer screen-audio sender ${shareAudio ? `${shareAudio.mid} ${shareAudio.sendState}` : 'NONE'}`);
    if (!shareAudio) fails.push('the share went out without its audio (fake display audio expected)');
    else {
      const rx = during.a.pcs[0]?.tx.find((t) => t.mid === shareAudio.mid);
      log.push(`during share: viewer share-audio receiver in elements ${JSON.stringify(rx?.inEls)}`);
    }

    // A second member shares too: the viewer is also the sharer.
    await A.page.locator('.server-voice-dock-btn[aria-label="Ekranı Paylaş"]').first().evaluate((el) => el.click()).catch(() => log.push('me: no share button'));
    await A.page.getByText('Paylaşmaya başla', { exact: true }).first().evaluate((el) => el.closest('button')?.click(), null, { timeout: 5000 }).catch(() => {});
    await sleep(4000);
    await measure(A, B, 'both sharing');

    // Stop both shares.
    const stop = (P) => P.page.locator('.server-voice-dock-btn[aria-label="Ekran paylaşımını durdur"]').first().evaluate((el) => el.click()).catch(() => log.push(`${P.who}: no stop button`));
    await series(A, B, 6000, 'peer stops', () => stop(B));
    await series(A, B, 6000, 'me stops', () => stop(A));
    await measure(A, B, 'after share');
  } finally {
    for (const b of browsers) await b.close().catch(() => {});
    srv.close();
  }
  for (const l of log) console.log(`  . ${l}`);
  if (fails.length) {
    console.error(`screenShareAudio(serverVoice): ${fails.length} failure(s)`);
    for (const f of fails) console.error(`  x ${f}`);
    process.exit(1);
  }
  console.log('screenShareAudio(serverVoice): ok');
}

main().catch((e) => { console.error(e); process.exit(1); });
