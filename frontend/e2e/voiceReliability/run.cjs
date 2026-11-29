'use strict';

/**
 * Two-peer voice reliability e2e (voice reliability pass, 28 Nov 2026).
 *
 * Two Chromium pages with fake microphones (--use-fake-device-for-media-stream,
 * --use-fake-ui-for-media-stream) call each other through the REAL backend
 * group-call signaling (socket/groupHandlers.js on a local Socket.IO server,
 * database faked) with the REAL client engine modules (lib/webrtcPeerFactory,
 * webrtcNegotiation, callConnectionMachine, meshLinkWatchdog). Checks:
 *   1. audio flows both ways;
 *   2. a lost answer (the old "never connects, never retried" case) is healed
 *      by the link watchdog;
 *   3. a forced ICE restart (network change) gets new ICE credentials and the
 *      audio keeps flowing both ways;
 *   4. a socket drop during the restart: the restart is held, sent on reconnect,
 *      and the audio flows both ways again.
 *
 * Media goes through a local TURN relay (node-turn on 127.0.0.1) with the
 * relay-only policy forced (localStorage "descall:ice-relay" = "1", read by
 * lib/iceConfig.js): the path people behind carrier / campus NAT depend on,
 * and the only path that works in sandboxes where Chromium-to-Chromium UDP is
 * not delivered.
 *
 * Run from frontend/:  node e2e/voiceReliability/run.cjs
 * Env: PLAYWRIGHT_MODULE (default "playwright"), TURN_MODULE (default "node-turn",
 * e.g. a path to a local install), E2E_TURN_PORT (default 34780). Prints
 * "[e2e-voice] OK" or "[e2e-voice] FAIL <reason>" and exits 0 / 1.
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'e2e-only-secret';
process.env.SUPABASE_URL = 'https://placeholder.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'placeholder-key';

const http = require('http');
const path = require('path');

const backend = path.join(__dirname, '..', '..', 'backend');
const { createFakeSupabase } = require(path.join(backend, 'test', 'fakeSupabase.cjs'));
function stub(rel, exportsObj) {
  const resolved = require.resolve(path.join(backend, rel));
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: exportsObj };
}
stub('db/supabase', createFakeSupabase({
  users: [{ id: 'alice', username: 'alice' }, { id: 'bob', username: 'bob' }],
  groups: [{ id: 'g1', name: 'Squad' }],
  group_members: [{ group_id: 'g1', user_id: 'alice' }, { group_id: 'g1', user_id: 'bob' }],
  group_calls: [],
  group_call_participants: [],
}));
stub('lib/webPush', new Proxy({}, { get: () => async () => ({ ok: true }) }));

const { Server } = require(path.join(backend, 'node_modules', 'socket.io'));
const { registerGroupHandlers } = require(path.join(backend, 'socket', 'groupHandlers.js'));
const { build } = require(path.join(__dirname, '..', '..', 'node_modules', 'esbuild'));
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const Turn = require(process.env.TURN_MODULE || 'node-turn');
const TURN_PORT = Number(process.env.E2E_TURN_PORT) || 34780;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function fail(msg) {
  console.log(`[e2e-voice] FAIL ${msg}`);
  process.exit(1);
}

async function main() {
  const bundle = await build({
    entryPoints: [path.join(__dirname, 'entry.js')],
    bundle: true,
    write: false,
    format: 'iife',
    define: { 'import.meta.env': '{}' },
    logLevel: 'error',
  });
  const js = bundle.outputFiles[0].text;
  const turn = new Turn({
    authMech: 'long-term',
    credentials: { e2e: 'e2e-pass' },
    listeningIps: ['127.0.0.1'],
    relayIps: ['127.0.0.1'],
    listeningPort: TURN_PORT,
    debugLevel: 'OFF',
  });
  turn.start();
  const iceServers = [{ urls: `turn:127.0.0.1:${TURN_PORT}?transport=udp`, username: 'e2e', credential: 'e2e-pass' }];
  const server = http.createServer((req, res) => {
    if (req.url === '/b.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(js); }
    if (req.url.startsWith('/api/')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"iceServers":[]}'); }
    res.writeHead(200, { 'content-type': 'text/html' });
    return res.end('<!doctype html><title>voice e2e</title><script src="/b.js"></script>');
  });
  const io = new Server(server, { cors: { origin: '*' } });
  io.use((socket, next) => {
    const id = String(socket.handshake.auth?.userId || '');
    if (!/^(alice|bob)$/.test(id)) return next(new Error('auth'));
    socket.user = { id, username: id };
    return next();
  });
  io.on('connection', (socket) => {
    socket.join(`user:${socket.user.id}`);
    registerGroupHandlers(io, socket);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const browser = await chromium.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--disable-features=WebRtcHideLocalIpsWithMdns'],
  });
  const pages = {};
  for (const who of ['alice', 'bob']) {
    const ctx = await browser.newContext({ permissions: ['microphone'] });
    await ctx.addInitScript(() => localStorage.setItem('descall:ice-relay', '1'));
    const page = await ctx.newPage();
    page.on('console', (m) => { if (/watchdog|test:|WebRTC/.test(m.text())) console.log(`  ${m.text()}`); });
    page.on('pageerror', (e) => console.log(`  [${who} pageerror] ${e.message}`));
    await page.goto(origin);
    pages[who] = page;
  }
  const info = (who) => pages[who].evaluate(() => window.linkInfo());

  /** Both sides receive audio packets with energy, growing over `ms`. */
  async function flowsBothWays(label, { within = 15000 } = {}) {
    const deadline = Date.now() + within;
    let last = null;
    while (Date.now() < deadline) {
      const a0 = await info('alice'); const b0 = await info('bob');
      await sleep(1200);
      const a1 = await info('alice'); const b1 = await info('bob');
      last = { a1, b1 };
      const ok = a1.state === 'connected' && b1.state === 'connected' &&
        a1.received - a0.received > 20 && b1.received - b0.received > 20 &&
        a1.energy > a0.energy && b1.energy > b0.energy;
      if (ok) {
        if (a1.pair !== 'relay/relay' || b1.pair !== 'relay/relay') fail(`${label}: expected the TURN relay path, got ${a1.pair} / ${b1.pair}`);
        console.log(`  ${label}: audio both ways over TURN (alice +${a1.received - a0.received} pkts, bob +${b1.received - b0.received} pkts)`);
        return { a: a1, b: b1 };
      }
    }
    fail(`${label}: no two-way audio within ${within} ms: ${JSON.stringify({ alice: strip(last?.a1), bob: strip(last?.b1) })}`);
    return null;
  }
  const strip = (x) => (x ? { ufrag: x.ufrag, pair: x.pair, state: x.state, signaling: x.signaling, received: x.received, sent: x.sent, restarts: x.restarts, socket: x.socket } : x);

  // --- 1 + 2: start the call; bob's first answer is lost on the way.
  await pages.bob.evaluate((ice) => window.startPeer({ me: 'bob', peer: 'alice', groupId: 'g1', initiator: false, iceServers: ice }), iceServers);
  await pages.bob.evaluate(() => window.testDrop({ answers: 1 }));
  await pages.alice.evaluate((ice) => window.startPeer({ me: 'alice', peer: 'bob', groupId: 'g1', initiator: true, iceServers: ice }), iceServers);
  await sleep(300);
  await pages.bob.evaluate(() => window.peerAccept({ groupId: 'g1', toUserId: 'alice' }));
  await sleep(3000);
  const stuck = await info('alice');
  if (stuck.signaling !== 'have-local-offer' || stuck.state === 'connected') fail(`expected a stuck offer after the lost answer, got ${JSON.stringify(strip(stuck))}`);
  console.log('  lost answer: alice is stuck in have-local-offer (as before the fix)');
  const first = await flowsBothWays('after the lost answer (watchdog)', { within: 25000 });
  const watchdogReport = first.a.reports.find((r) => r.linkFail === 'answer-timeout');
  if (!watchdogReport) fail(`no answer-timeout link report: ${JSON.stringify(first.a.reports)}`);
  if (JSON.stringify(first.a.reports).match(/alice|bob|127\.0\.0\.1/)) fail('a link report carries an id or an address');

  // --- 3: forced ICE restart (Wi-Fi <-> cellular).
  const before = await info('alice');
  await pages.alice.evaluate(() => window.forceNetworkChange());
  await sleep(2500);
  const after = await info('alice');
  if (after.ufrag === before.ufrag) fail(`forced restart did not renegotiate new ICE credentials: ${JSON.stringify({ before: strip(before), after: strip(after) })}`);
  console.log('  forced ICE restart: new ICE credentials');
  await flowsBothWays('after the forced ICE restart');

  // --- 4: socket drop during the restart: held, then sent on reconnect.
  const ufragBeforeDrop = (await info('alice')).ufrag;
  await pages.alice.evaluate(() => window.socketDown());
  await sleep(300);
  await pages.alice.evaluate(() => window.forceNetworkChange());
  await sleep(1500);
  if ((await info('alice')).ufrag !== ufragBeforeDrop) fail('restart was sent while the socket was down');
  await pages.alice.evaluate(() => window.socketUp());
  await sleep(2500);
  if ((await info('alice')).ufrag === ufragBeforeDrop) fail('held restart was not sent after the socket came back');
  console.log('  socket drop: restart held, sent on reconnect');
  await flowsBothWays('after the socket drop');

  // --- 5: every TURN URL form the backend hands out is accepted by Chromium
  // (turns:...?transport=tcp used to become "?transport=tcp&transport=udp" and
  // the RTCPeerConnection constructor threw).
  const { expandTurnUrls } = require(path.join(backend, 'lib', 'turnUrls.js'));
  const forms = [
    'turns:turn.example.com:443?transport=tcp',
    'turns:turn.example.com:5349',
    'turn:turn.example.com:3478?transport=udp',
    'turn:turn.example.com:80?transport=tcp',
  ];
  const parse = await pages.alice.evaluate((urls) => {
    try {
      const pc = new RTCPeerConnection({ iceServers: [{ urls, username: 'u', credential: 'c' }] });
      pc.close();
      return 'ok';
    } catch (e) {
      return `${e.name}: ${e.message}`;
    }
  }, expandTurnUrls(forms));
  if (parse !== 'ok') fail(`backend TURN URLs refused by Chromium: ${parse}`);
  console.log('  backend TURN URL forms: accepted by Chromium');

  await browser.close();
  io.close();
  server.close();
  turn.stop();
  console.log('[e2e-voice] OK');
  process.exit(0);
}

main().catch((err) => fail(err?.stack || err));
