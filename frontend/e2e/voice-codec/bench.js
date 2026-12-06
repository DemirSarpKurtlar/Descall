// Local-only Opus / playback bench (never production). A deterministic
// speech-like signal with pauses (the pauses carry quiet room noise, like the
// soft gate's floor in our processed mic) goes A -> B over a local
// RTCPeerConnection pair negotiated with the app's own SDP / codec helpers.
// Optional packet loss and jitter are applied on the receiver with an encoded
// transform (it sees the RED / Opus payload before NetEq, so RED and in-band
// FEC recovery stay real). Reports inbound / outbound stats and an envelope
// check of what B decodes against what A sent.
import { opusOptionsForSenders, preferVoiceCodecs, tuneOpusSdp } from "../../src/lib/voiceProfile.js";
import { opusPlanForPeer, tuneOpusSdpPlan } from "../../src/lib/opusSdpPlan.js";

const q = new URLSearchParams(location.search);
const SECONDS = Number(q.get("seconds") || 16);
const LOSS = Number(q.get("loss") || 0);
const JITTER_MS = Number(q.get("jitter") || 0);
const DTX = q.get("dtx") || "app";
const PLAN = q.get("plan") || "app";
const SCREEN = q.get("screen") === "1";
const MAXBR = Number(q.get("maxbr") || 0);
const BOOST = q.get("boost") === "1";
const QUIET = Number(q.get("quiet") || 0); // dB to lower the speech by (a quiet talker)
const FLOOR = Number(q.get("floor") || -58); // room noise after the gate, dBFS RMS
const LOSS_SEED = Number(q.get("seed") || 11);
const RATE = 48000;

function speechBuffer(ctx) {
  // Cycle: 0.9 s voiced (3 syllables, the middle one 6 dB lower, each fading
  // into the floor) + 0.6 s pause. Room noise at -58 dBFS all the time.
  const len = SECONDS * RATE;
  const buf = ctx.createBuffer(1, len, RATE);
  const d = buf.getChannelData(0);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  const cycle = 1.5 * RATE;
  const noiseAmp = Math.pow(10, FLOOR / 20) * Math.sqrt(3);
  const gain = 0.18 * Math.pow(10, -QUIET / 20);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i % cycle;
    const voiced = t < 0.9 * RATE;
    const syl = Math.floor(t / (0.3 * RATE));
    const st = (t % (0.3 * RATE)) / (0.3 * RATE);
    const env = voiced ? Math.sin(Math.PI * st) ** 0.6 * (syl === 1 ? 0.5 : 1) : 0;
    const f0 = 130 + 25 * Math.sin(((2 * Math.PI * i) / RATE) * 3) + syl * 15;
    phase += (2 * Math.PI * f0) / RATE;
    let v = 0;
    for (let k = 1; k <= 14; k++) {
      const f = k * f0;
      const formant =
        Math.exp(-(((f - 650) / 220) ** 2)) * 1.6 + Math.exp(-(((f - 1250) / 300) ** 2)) + Math.exp(-(((f - 2600) / 500) ** 2)) * 0.5;
      v += (Math.sin(k * phase) * (0.15 + formant)) / k;
    }
    d[i] = v * gain * env + rnd() * noiseAmp;
  }
  const ref = [];
  for (let f = 0; f + 480 <= len; f += 480) {
    let s = 0;
    for (let i = f; i < f + 480; i++) s += d[i] * d[i];
    ref.push(Math.sqrt(s / 480));
  }
  return { buf, ref };
}

function musicBuffer(ctx) {
  const len = SECONDS * RATE;
  const buf = ctx.createBuffer(2, len, RATE);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) {
      const t = i / RATE;
      // Two different tones per channel + a quiet passage every other second.
      const quiet = Math.floor(t) % 2 ? 0.02 : 1;
      d[i] = quiet * (0.12 * Math.sin(2 * Math.PI * (c ? 330 : 220) * t) + 0.04 * Math.sin(2 * Math.PI * (c ? 5100 : 7300) * t));
    }
  }
  return buf;
}

const workerSrc = `
let seed = 0;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
onrtctransform = (e) => {
  const { loss, jitter } = e.transformer.options;
  seed = e.transformer.options.seed;
  const writer = e.transformer.writable.getWriter();
  e.transformer.readable.pipeTo(new WritableStream({
    write(frame) {
      if (loss > 0 && rnd() < loss) return;
      if (jitter > 0) setTimeout(() => writer.write(frame), rnd() * jitter);
      else writer.write(frame);
    },
  }));
};
`;

function withDtx(options) {
  if (DTX === "on") return { ...options, dtx: true };
  if (DTX === "off") return { ...options, dtx: false };
  return options;
}

function tune(pc, sdp) {
  if (PLAN === "legacy") return tuneOpusSdp(sdp, withDtx(opusOptionsForSenders(pc.getSenders())));
  const plan = opusPlanForPeer(pc);
  return tuneOpusSdpPlan(sdp, { ...plan, voice: withDtx(plan.voice) });
}

async function commit(pc, desc) {
  await pc.setLocalDescription({ type: desc.type, sdp: tune(pc, desc.sdp) });
}

async function envelopeRecorder(ctx, track) {
  await ctx.audioWorklet.addModule(
    URL.createObjectURL(
      new Blob(
        [
          `class Rec extends AudioWorkletProcessor {
            constructor() { super(); this.acc = 0; this.n = 0; }
            process(inputs) {
              const ch = inputs[0][0];
              if (ch) for (let i = 0; i < ch.length; i++) { this.acc += ch[i] * ch[i]; this.n++; if (this.n === 480) { this.port.postMessage(Math.sqrt(this.acc / 480)); this.acc = 0; this.n = 0; } }
              return true;
            }
          }
          registerProcessor("rec", Rec);`,
        ],
        { type: "text/javascript" }
      )
    )
  );
  const rec = new AudioWorkletNode(ctx, "rec");
  const got = [];
  rec.port.onmessage = (m) => got.push(m.data);
  ctx.createMediaStreamSource(new MediaStream([track])).connect(rec);
  rec.connect(ctx.destination);
  return got;
}

async function run() {
  const ctx = new AudioContext({ sampleRate: RATE });
  await ctx.resume();
  const { buf, ref } = speechBuffer(ctx);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const dest = ctx.createMediaStreamDestination();
  dest.channelCount = 1;
  src.connect(dest);
  const mic = dest.stream.getAudioTracks()[0];
  mic.contentHint = "speech";

  const a = new RTCPeerConnection({ bundlePolicy: "max-bundle" });
  const b = new RTCPeerConnection({ bundlePolicy: "max-bundle" });
  a.onicecandidate = (e) => e.candidate && b.addIceCandidate(e.candidate).catch(() => {});
  b.onicecandidate = (e) => e.candidate && a.addIceCandidate(e.candidate).catch(() => {});
  const sender = a.addTrack(mic, new MediaStream([mic]));
  a.getTransceivers().forEach((t) => preferVoiceCodecs(t));
  // B sends a (silent) voice track too: both sides run the same app.
  const bctx = new AudioContext({ sampleRate: RATE });
  const bmic = bctx.createMediaStreamDestination().stream.getAudioTracks()[0];
  b.addTrack(bmic, new MediaStream([bmic]));

  const remote = [];
  const worker = new Worker(URL.createObjectURL(new Blob([workerSrc], { type: "text/javascript" })));
  b.ontrack = (e) => {
    if (LOSS > 0 || JITTER_MS > 0) e.receiver.transform = new RTCRtpScriptTransform(worker, { loss: LOSS, jitter: JITTER_MS, seed: LOSS_SEED });
    remote.push(e);
  };

  async function negotiate(from, to, opts) {
    const offer = await from.createOffer(opts);
    await commit(from, offer);
    await to.setRemoteDescription(from.localDescription);
    to.getTransceivers().forEach((t) => {
      if (!t.mid || t.sender.track?.contentHint !== "music") preferVoiceCodecs(t);
    });
    const answer = await to.createAnswer();
    await commit(to, answer);
    await from.setRemoteDescription(to.localDescription);
  }

  await negotiate(a, b);
  let musicSender = null;
  let msrc = null;
  if (SCREEN) {
    // Screen share starts later: a dedicated sendonly transceiver + re-offer, like the app.
    msrc = ctx.createBufferSource();
    msrc.buffer = musicBuffer(ctx);
    const mdest = ctx.createMediaStreamDestination();
    mdest.channelCount = 2;
    msrc.connect(mdest);
    const music = mdest.stream.getAudioTracks()[0];
    music.contentHint = "music";
    music.__descallRole = "screen-audio";
    musicSender = a.addTransceiver(music, { direction: "sendonly", streams: [mdest.stream] }).sender;
    await negotiate(a, b);
  }
  if (q.get("reoffer") === "1") await negotiate(b, a, { iceRestart: true });
  if (MAXBR) {
    const p = sender.getParameters();
    p.encodings[0].maxBitrate = MAXBR;
    p.encodings[0].priority = "high";
    p.encodings[0].networkPriority = "high";
    await sender.setParameters(p);
  }
  if (musicSender) {
    const p = musicSender.getParameters();
    p.encodings[0].maxBitrate = 96000;
    await musicSender.setParameters(p);
  }
  await new Promise((r) => {
    const t = setInterval(() => {
      if (remote.length && b.connectionState === "connected") {
        clearInterval(t);
        r();
      }
    }, 50);
  });

  const micRemote = remote.find((e) => e.transceiver.mid === a.getTransceivers()[0].mid)?.track || remote[0].track;
  const el = new Audio();
  el.srcObject = new MediaStream([micRemote]);
  await el.play().catch(() => {});
  const rctx = new AudioContext({ sampleRate: RATE });
  await rctx.resume();
  const got = await envelopeRecorder(rctx, micRemote);

  let boost = null;
  if (BOOST) {
    // voiceGain.js desktop path: createMediaElementSource(el) -> gain 1.5 -> limiter.
    const gctx = new AudioContext();
    await gctx.resume();
    const s = gctx.createMediaElementSource(el);
    const g = gctx.createGain();
    g.gain.value = 1.5;
    const an = gctx.createAnalyser();
    s.connect(g).connect(an).connect(gctx.destination);
    const data = new Float32Array(an.fftSize);
    boost = { peaks: [] };
    const t = setInterval(() => {
      an.getFloatTimeDomainData(data);
      let m = 0;
      for (const x of data) m = Math.max(m, Math.abs(x));
      boost.peaks.push(m);
    }, 200);
    boost.stop = () => clearInterval(t);
  }

  const base = new Map();
  (await b.getStats()).forEach((s) => { if (s.type === "inbound-rtp" && s.kind === "audio") base.set(s.id, s); });
  got.length = 0;
  src.start();
  msrc?.start();
  await new Promise((r) => setTimeout(r, SECONDS * 1000 + 600));
  if (boost) boost.stop();
  const stats = await b.getStats();
  const out = await a.getStats();
  const byId = (report, id) => {
    let c = null;
    report.forEach((s) => {
      if (s.id === id) c = s;
    });
    return c;
  };
  const inbound = [];
  stats.forEach((s) => {
    if (s.type !== "inbound-rtp" || s.kind !== "audio") return;
    const c = byId(stats, s.codecId);
    const b0 = base.get(s.id) || {};
    const d = (k) => Number(s[k] || 0) - Number(b0[k] || 0);
    inbound.push({
      mid: s.mid,
      codec: c?.mimeType,
      channels: c?.channels,
      kbps: Math.round((d("bytesReceived") * 8) / SECONDS / 100) / 10,
      packets: d("packetsReceived"),
      fecPackets: d("fecPacketsReceived"),
      concealedPct: Math.round((1000 * d("concealedSamples")) / Math.max(1, d("totalSamplesReceived"))) / 10,
      silentConcealedPct: Math.round((1000 * d("silentConcealedSamples")) / Math.max(1, d("totalSamplesReceived"))) / 10,
      concealmentEvents: d("concealmentEvents"),
      accelMs: Math.round((1000 * d("removedSamplesForAcceleration")) / RATE),
      decelMs: Math.round((1000 * d("insertedSamplesForDeceleration")) / RATE),
      jbMs: Math.round((1000 * d("jitterBufferDelay")) / Math.max(1, d("jitterBufferEmittedCount"))),
    });
  });
  const outbound = [];
  out.forEach((s) => {
    if (s.type !== "outbound-rtp" || s.kind !== "audio") return;
    const c = byId(out, s.codecId);
    outbound.push({ mid: s.mid, codec: c?.mimeType, fmtp: c?.sdpFmtpLine, kbps: Math.round((s.bytesSent * 8) / SECONDS / 100) / 10, packets: s.packetsSent });
  });
  const toDb = (x) => 20 * Math.log10(Math.max(1e-7, x));
  let bestLag = 0;
  let bestScore = -Infinity;
  const L = Math.min(ref.length, 600);
  for (let lag = 0; lag < Math.min(100, got.length - L); lag++) {
    let s = 0;
    for (let i = 0; i < L; i++) s += ref[i] * got[i + lag];
    if (s > bestScore) {
      bestScore = s;
      bestLag = lag;
    }
  }
  const onset = [];
  const voiced = [];
  const tail = [];
  let dropouts = 0;
  let voicedFrames = 0;
  for (let i = 1; i < ref.length && i + bestLag < got.length; i++) {
    const r = toDb(ref[i]);
    const g = toDb(got[i + bestLag]);
    if (r > -45) {
      voicedFrames++;
      voiced.push(Math.abs(g - r));
      if (g - r < -10) dropouts++;
    }
    if (r > -45 && toDb(ref[i - 1]) <= -45) {
      for (let k = 0; k < 6 && i + k + bestLag < got.length; k++) onset.push(toDb(got[i + k + bestLag]) - toDb(ref[i + k]));
    }
    if (r <= -45 && r > -54) tail.push(g - r); // word endings fading into the floor
  }
  const mean = (xs) => (xs.length ? Math.round((10 * xs.reduce((x, y) => x + y, 0)) / xs.length) / 10 : null);
  const pause = [];
  for (let i = 0; i < ref.length && i + bestLag < got.length; i++) if (toDb(ref[i]) < -55) pause.push(toDb(got[i + bestLag]));
  const fmtps = (sdp) => (sdp.match(/a=fmtp:\d+ [^\r\n]*useinbandfec[^\r\n]*/g) || []).map((l) => l.replace(/(maxplaybackrate|minptime|ptime|sprop-maxcapturerate|cbr)=\d+;?/g, ""));
  window.__result = {
    params: { floor: FLOOR, seed: LOSS_SEED, loss: LOSS, jitter: JITTER_MS, dtx: DTX, plan: PLAN, screen: SCREEN, maxbr: MAXBR, quiet: QUIET, reoffer: q.get("reoffer") === "1" },
    bAnswerFmtp: fmtps(b.localDescription.sdp),
    inbound,
    outbound,
    lagMs: bestLag * 10,
    onsetDb: mean(onset),
    voicedAbsErrDb: mean(voiced),
    tailDb: mean(tail),
    dropoutPct: Math.round((1000 * dropouts) / Math.max(1, voicedFrames)) / 10,
    pauseDb: mean(pause),
    boostPeak: boost ? Math.round(1000 * Math.max(0, ...boost.peaks)) / 1000 : undefined,
  };
}

window.__run = run;
window.__ready = true;
