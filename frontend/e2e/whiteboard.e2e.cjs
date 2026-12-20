'use strict';

/**
 * Ortak beyaz tahta (draft A "Sahnede tahta"): two browsers in the same server voice
 * channel draw on one board.
 *
 * Real built app against the local mock backend (perf/mockBackend.cjs) + a small server
 * voice relay. The whiteboard events go through the REAL backend handlers
 * (backend/socket/whiteboardHandlers.js + lib/whiteboard): only the seat lookup, the VIEW
 * check and the profile cache are stubbed, from the relay's own seats. Every other URL is
 * aborted, nothing leaves the machine. Synthetic data only.
 *
 * Checks: open from the dock, invite toast + Katıl on the other side, strokes and shapes
 * relayed both ways, the other person's cursor with their name, undo, eraser, Temizle,
 * "Sohbete gönder" (upload + server:channel:message with the image), the last-viewer
 * close dialog, the board closed for everyone, phone layout + share sheet.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/whiteboard.e2e.cjs [--dist=dist-e2e] [--shots=../docs/design/whiteboard] [--themes=dark,light]
 */

const fs = require('fs');
const path = require('path');
const Module = require('module');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const SHOTS = args.shots ? path.resolve(args.shots) : (process.env.DESCALL_E2E_SHOTS ? path.resolve(process.env.DESCALL_E2E_SHOTS) : null);
const PORT = Number(args.port || 5361);
const THEMES = String(args.themes || 'dark,light').split(',');

const S = mock.SERVERS[1];
const TEXT = S.channels.find((c) => c.type === 'text');
const VOICE = S.channels.find((c) => c.type === 'voice');
const TOKENS = { 'e2e.fake.token': mock.ME, 'e2e.peer.token': mock.PEER };
const pub = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: null });

/* ---- seats + stubs for the real whiteboard handlers ---- */
const seats = new Map(); // channelId -> Map(userId -> { socket, user, state })
const room = (ch) => { if (!seats.has(ch)) seats.set(ch, new Map()); return seats.get(ch); };
const sent = []; // chat messages the app sent
const backend = path.join(__dirname, '../backend');
function stub(rel, exports) {
  const file = require.resolve(path.join(backend, rel));
  const m = new Module(file);
  m.filename = file;
  m.loaded = true;
  m.exports = exports;
  require.cache[file] = m;
}
stub('lib/userProfile.js', { getCachedPublicUser: (id) => [mock.ME, mock.PEER].find((u) => String(u.id) === String(id)) || null });
stub('lib/channelViewers.js', { canViewChannel: async () => true });
stub('socket/serverVoiceHandlers.js', {
  findUserInChannel: (channelId, uid) => {
    const r = seats.get(String(channelId).toLowerCase()) || seats.get(String(channelId));
    if (!r || !r.has(String(uid))) return null;
    const participants = new Map([...r.entries()].map(([id]) => [id, { id }]));
    return { call: { serverId: S.id, participants } };
  },
});
const wbHandlers = require(path.join(backend, 'socket/whiteboardHandlers.js'));

function relay(socket) {
  const me = TOKENS[socket.handshake?.auth?.token] || mock.ME;
  socket.user = { id: me.id, username: me.username, display_name: me.displayName };
  socket.join(`user:${me.id}`);
  // The mock greets every socket as ME; tell the peer who it is.
  if (me !== mock.ME) socket.emit('connected', { user: me, message: 'ok' });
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
    wbHandlers.leftCall(socket.nsp, wbHandlers.serverKey ? wbHandlers.serverKey(channelId) : `server:${channelId}`, me.id);
  });
  for (const ev of ['offer', 'answer', 'ice']) {
    socket.on(`server:voice:${ev}`, (p = {}) => toUser(p.channelId, p.toUserId, `server:voice:${ev}`, { ...p, fromUserId: me.id, fromUser: pub(me) }));
  }
  socket.on('server:voice:media-state', (p = {}) => toOthers(p.channelId, 'server:voice:media-state', { ...p, userId: me.id }));
  for (const ev of ['camera:start', 'camera:stop', 'screen:start', 'screen:stop']) {
    socket.on(`server:voice:${ev}`, (p = {}) => toOthers(p.channelId, `server:voice:${ev}`, { ...p, userId: me.id, fromUserId: me.id }));
  }
  socket.on('server:channel:message', (p = {}) => sent.push({ from: me.id, ...p }));
  socket.on('disconnect', () => { for (const [ch, r] of seats) if (r.get(String(me.id))?.socket === socket) { r.delete(String(me.id)); toOthers(ch, 'server:voice:member-left', { channelId: ch, userId: me.id }); } });
  wbHandlers.registerWhiteboardHandlers(socket.nsp, socket);
}

const extraApi = (p, method) => {
  if (/\/webrtc\/media-config$/.test(p)) return { mode: 'mesh' };
  if (/\/webrtc\/ice-config$/.test(p)) return { iceServers: [] };
  if (/\/media\/upload$/.test(p) && method === 'POST') return { url: 'https://media.example.invalid/wb.png', mediaType: 'image', mimeType: 'image/png', size: 12345, originalName: 'descall-tahta.png' };
  return undefined;
};

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi, onSocket: relay });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  const fails = [];
  const notes = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); else notes.push(`ok: ${msg}`); };

  const newPage = async (theme, who, phone = false) => {
    const user = who === 'peer' ? mock.PEER : mock.ME;
    const token = who === 'peer' ? 'e2e.peer.token' : 'e2e.fake.token';
    const ctx = await browser.newContext({
      viewport: phone ? { width: 393, height: 852 } : { width: 1440, height: 900 },
      deviceScaleFactor: phone ? 2 : 1,
      isMobile: phone,
      hasTouch: phone,
      userAgent: phone ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' : undefined,
      locale: 'tr-TR',
      timezoneId: 'Europe/Istanbul',
      colorScheme: theme === 'light' ? 'light' : 'dark',
      permissions: ['camera', 'microphone'],
    });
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
    const page = await ctx.newPage();
    page.on('pageerror', (e) => notes.push(`${who} pageerror: ${String(e.message || e).slice(0, 200)}`));
    return { ctx, page };
  };
  const noSplash = (page) => page.waitForFunction(() => !document.querySelector('#boot-splash'), null, { timeout: 15000 }).catch(() => {});
  const setTheme = (page, theme) => page.evaluate((t) => {
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.classList.toggle('theme-light', t === 'light');
  }, theme);
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }).catch(() => {}); };
  // Painted pixels on the board canvas (alpha > 0).
  const ink = (page) => page.evaluate(() => {
    const c = document.querySelector('.wb-canvas');
    if (!c || !c.width) return -1;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 16) if (d[i] > 0) n += 1;
    return n;
  });
  const waitInk = (page, pred, ms = 5000) => page.waitForFunction((p) => {
    const c = document.querySelector('.wb-canvas');
    if (!c || !c.width) return false;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 16) if (d[i] > 0) n += 1;
    // eslint-disable-next-line no-new-func
    return new Function('n', `return ${p}`)(n);
  }, pred, { timeout: ms }).then(() => true).catch(() => false);
  const draw = async (page, pts, steps = 8) => {
    const box = await page.locator('.wb-canvas').boundingBox();
    const at = ([x, y]) => [box.x + box.width * x, box.y + box.height * y];
    await page.mouse.move(...at(pts[0]));
    await page.mouse.down();
    for (const p of pts.slice(1)) await page.mouse.move(...at(p), { steps });
    await page.mouse.up();
  };
  const join = async (page, who, user = null) => {
    await page.goto(`${base}/servers/${S.id}/${VOICE.id}`, { waitUntil: 'load' });
    await noSplash(page);
    await page.waitForSelector('.server-voice-dock-btn.join', { timeout: 20000 }).catch(() => fails.push(`${who}: no join button`));
    await page.locator('.server-voice-dock-btn.join').first().click().catch(() => {});
    await page.waitForSelector('.server-voice-dock-btn.leave', { timeout: 15000 }).catch(() => fails.push(`${who}: join did not finish`));
    // The dock shows Leave while the join is still on its way (mic, ICE config): wait for the
    // seat on the stand-in server, otherwise a board opened right now does not invite this person.
    if (user) {
      const until = Date.now() + 10000;
      while (Date.now() < until && !room(VOICE.id).has(String(user.id))) await page.waitForTimeout(100);
      if (!room(VOICE.id).has(String(user.id))) fails.push(`${who}: no seat on the server`);
    }
  };
  const drawScene = async (page) => {
    // A small plan like the draft: a box, an arrow, a pen loop, a text.
    await page.locator('[data-testid="wb-tool-shapes"]').click();
    await page.locator('.wb-flyout button').first().click();
    await draw(page, [[0.18, 0.3], [0.42, 0.55]], 6);
    await page.locator('.wb-tb[aria-label="Ok"]').click();
    await draw(page, [[0.45, 0.42], [0.6, 0.42]], 6);
    await page.locator('.wb-sw[title="Yeşil"]').click();
    await page.locator('[data-testid="wb-tool-pen"]').click();
    await draw(page, [[0.65, 0.35], [0.72, 0.28], [0.8, 0.35], [0.78, 0.5], [0.68, 0.52], [0.64, 0.4]], 10);
    await page.locator('.wb-sw[title="Sarı"]').click();
    await page.locator('.wb-tb[aria-label="Fosforlu kalem"]').click();
    await draw(page, [[0.2, 0.7], [0.55, 0.72]], 12);
    await page.locator('.wb-tb[aria-label="Metin"]').click();
    const box = await page.locator('.wb-canvas').boundingBox();
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.22);
    await page.keyboard.type('Bu akşamki plan');
    await page.keyboard.press('Enter');
    await page.locator('[data-testid="wb-tool-pen"]').click();
  };

  try {
    for (const theme of args.phoneOnly ? [] : THEMES) {
      const a = await newPage(theme, 'me');
      const b = await newPage(theme, 'peer');
      await join(a.page, `${theme} A`, mock.ME);
      await join(b.page, `${theme} B`, mock.PEER);
      await setTheme(a.page, theme);
      await setTheme(b.page, theme);
      await a.page.waitForTimeout(600);

      const dock = a.page.locator('[data-testid="wb-dock"]');
      await dock.waitFor({ timeout: 8000 }).catch(async () => { await shot(a.page, `debug-${theme}-nodock`); });
      check(await dock.count() > 0, `${theme}: Tahta button in the dock`);
      check(await a.page.locator('[data-testid="wb-dock"] .wb-new').count() > 0, `${theme}: YENİ badge before first use`);
      await shot(a.page, `built-desktop-${theme}-dock`);
      await dock.click();
      await a.page.waitForSelector('[data-testid="wb-board"]', { timeout: 8000 }).catch(() => fails.push(`${theme}: board did not open for A`));

      // B: invite toast "... tahta açtı · Katıl".
      const katil = b.page.getByRole('button', { name: 'Katıl' }).first();
      const toastSeen = await katil.waitFor({ timeout: 6000 }).then(() => true).catch(() => false);
      if (!toastSeen) {
        await shot(b.page, `debug-${theme}-no-toast`);
        notes.push(`toasts on B: ${JSON.stringify(await b.page.evaluate(() => [...document.querySelectorAll('.t2')].map((e) => e.textContent)))}`);
      }
      check(toastSeen, `${theme}: B gets the invite toast with Katıl`);
      if (toastSeen) await katil.click();
      else await b.page.locator('[data-testid="wb-dock"]').click().catch(() => {});
      await b.page.waitForSelector('[data-testid="wb-board"]', { timeout: 8000 }).catch(() => fails.push(`${theme}: board did not open for B`));
      await b.page.waitForTimeout(300);

      await drawScene(a.page);
      check(await waitInk(b.page, 'n > 300'), `${theme}: A's drawing reaches B`);
      const inkA = await ink(a.page);
      // B draws (pink) and hovers: A sees the cursor with B's name.
      await b.page.locator('.wb-sw[title="Pembe"]').click();
      await draw(b.page, [[0.25, 0.8], [0.35, 0.86], [0.45, 0.8]], 10);
      const bBox = await b.page.locator('.wb-canvas').boundingBox();
      await b.page.mouse.move(bBox.x + bBox.width * 0.5, bBox.y + bBox.height * 0.62, { steps: 6 });
      check(await waitInk(a.page, `n > ${inkA + 20}`), `${theme}: B's stroke reaches A`);
      const cur = await a.page.locator('.wb-cur span').first().textContent({ timeout: 4000 }).catch(() => '');
      check(Boolean(cur && cur.trim()), `${theme}: A sees B's cursor with a name (${cur})`);
      const people = await a.page.locator('.wb-ttl.is-people').textContent().catch(() => '');
      check(/2 kişi çiziyor/.test(people || ''), `${theme}: "2 kişi çiziyor" (${people})`);
      await a.page.waitForTimeout(300);
      await shot(a.page, `built-desktop-${theme}-board`);
      await shot(b.page, `built-desktop-${theme}-board-peer`);

      // Undo on B removes B's stroke on A.
      const before = await ink(a.page);
      await b.page.locator('[data-testid="wb-undo"]').click();
      check(await waitInk(a.page, `n < ${before - 10}`), `${theme}: B's undo removes the stroke on A`);
      // Redo brings it back.
      await b.page.locator('[data-testid="wb-redo"]').click();
      check(await waitInk(a.page, `n > ${before - 10}`), `${theme}: B's redo restores it on A`);

      // Eraser on A over the pen loop.
      const beforeErase = await ink(b.page);
      await a.page.locator('[data-testid="wb-tool-eraser"]').click();
      await draw(a.page, [[0.66, 0.36], [0.8, 0.36], [0.7, 0.5]], 14);
      check(await waitInk(b.page, `n < ${beforeErase - 10}`), `${theme}: eraser on A erases on B`);
      await a.page.locator('[data-testid="wb-undo"]').click();
      await a.page.locator('[data-testid="wb-tool-pen"]').click();

      // Sohbete gönder: dialog, upload, server:channel:message with the image.
      sent.length = 0;
      await a.page.locator('[data-testid="wb-send"]').click();
      await a.page.waitForSelector('[data-testid="wb-send-dialog"]', { timeout: 5000 }).catch(() => fails.push(`${theme}: send dialog did not open`));
      await a.page.waitForTimeout(250);
      await shot(a.page, `built-desktop-${theme}-send`);
      await a.page.locator('[data-testid="wb-send-go"]').click();
      // PNG export + upload can take a few seconds on a loaded runner (second round): wait up to 15 s.
      const delivered = await (async () => { for (let i = 0; i < 100; i++) { if (sent.some((m) => m.mediaUrl && m.mediaType === 'image')) return true; await a.page.waitForTimeout(150); } return false; })();
      check(delivered, `${theme}: board sent as an image message (${JSON.stringify(sent[0] || {}).slice(0, 160)})`);
      if (delivered) check(sent[0].serverId === S.id && sent[0].channelId === TEXT.id, `${theme}: sent to the server's text channel`);

      // Temizle on A clears B.
      await a.page.locator('[data-testid="wb-clear"]').click();
      check(await waitInk(b.page, 'n < 5'), `${theme}: Temizle clears the board for B`);
      await a.page.locator('[data-testid="wb-undo"]').click();
      check(await waitInk(b.page, 'n > 100'), `${theme}: undo of Temizle brings everything back`);

      // B closes (not last), then A closes as the last one: dialog, close without sending.
      await b.page.locator('[data-testid="wb-close"]').click();
      await b.page.waitForSelector('[data-testid="wb-board"]', { state: 'detached', timeout: 5000 }).catch(() => fails.push(`${theme}: B close did not close B's board`));
      await a.page.waitForFunction(() => /1 kişi/.test(document.querySelector('.wb-ttl.is-people')?.textContent || ''), null, { timeout: 4000 }).catch(() => {});
      await a.page.locator('[data-testid="wb-close"]').click();
      const lastDialog = await a.page.waitForSelector('[data-testid="wb-close-without"]', { timeout: 4000 }).then(() => true).catch(() => false);
      check(lastDialog, `${theme}: last viewer gets "Göndermeden kapat"`);
      if (lastDialog) {
        await shot(a.page, `built-desktop-${theme}-close`);
        await a.page.locator('[data-testid="wb-close-without"]').click();
      }
      await a.page.waitForSelector('[data-testid="wb-board"]', { state: 'detached', timeout: 5000 }).catch(() => fails.push(`${theme}: A's board did not close`));
      // Reopen: the board is empty again (not persistent).
      await b.page.waitForTimeout(400);
      await b.page.locator('[data-testid="wb-dock"]').click();
      await b.page.waitForSelector('[data-testid="wb-board"]', { timeout: 6000 }).catch(() => {});
      await b.page.waitForTimeout(400);
      check((await ink(b.page)) < 5, `${theme}: a new board starts empty`);
      await b.page.locator('[data-testid="wb-close"]').click().catch(() => {});

      await a.ctx.close();
      await b.ctx.close();
      seats.clear();
    }

    // Phone (393 x 852): board under a row of people, horizontal tools, share sheet.
    for (const theme of THEMES) {
      const a = await newPage(theme, 'me', true);
      const b = await newPage(theme, 'peer');
      await join(b.page, `${theme} phone B`, mock.PEER);
      await a.page.goto(`${base}/servers/${S.id}/${VOICE.id}`, { waitUntil: 'load' });
      await noSplash(a.page);
      await a.page.waitForSelector('.server-voice-dock-btn.join', { timeout: 20000 }).catch(async () => { fails.push(`${theme} phone: no join button`); await shot(a.page, `debug-${theme}-phone-nojoin`); });
      await a.page.locator('.server-voice-dock-btn.join').first().click().catch(() => {});
      await a.page.waitForSelector('.server-voice-dock-btn.leave', { timeout: 15000 }).catch(() => fails.push(`${theme} phone: join did not finish`));
      await setTheme(a.page, theme);
      await b.page.locator('[data-testid="wb-dock"]').click();
      await b.page.waitForSelector('[data-testid="wb-board"]', { timeout: 8000 }).catch(() => {});
      await drawScene(b.page);
      await a.page.locator('[data-testid="wb-dock"]').first().evaluate((el) => el.click()).catch(() => fails.push(`${theme} phone: no Tahta button`));
      await a.page.waitForSelector('[data-testid="wb-board"].is-phone', { timeout: 8000 }).catch(() => fails.push(`${theme} phone: phone board did not open`));
      check(await a.page.locator('.wb-htool').count() > 0, `${theme} phone: horizontal tool bar`);
      check(await waitInk(a.page, 'n > 100'), `${theme} phone: late joiner gets the current board`);
      await draw(a.page, [[0.3, 0.6], [0.6, 0.7]], 8);
      check(await waitInk(b.page, 'n > 300'), `${theme} phone: phone stroke reaches desktop`);
      await a.page.waitForTimeout(300);
      await shot(a.page, `built-iphone-${theme}-board`);
      await a.page.locator('[data-testid="wb-send"]').click();
      const sheet = await a.page.waitForSelector('[data-testid="wb-sheet"]', { timeout: 4000 }).then(() => true).catch(() => false);
      check(sheet, `${theme} phone: share sheet opens`);
      await a.page.waitForTimeout(350);
      await shot(a.page, `built-iphone-${theme}-share`);
      await a.ctx.close();
      await b.ctx.close();
      seats.clear();
    }
  } catch (err) {
    fails.push(`crashed: ${String(err?.message || err).split('\n')[0]}`);
  } finally {
    await browser.close().catch(() => {});
    srv.close();
  }
  for (const n of notes) console.log(n);
  if (fails.length) {
    console.error(`\nFAIL ${fails.length}:\n- ${fails.join('\n- ')}`);
    process.exit(1);
  }
  console.log(`\nwhiteboard e2e: all ${notes.filter((n) => n.startsWith('ok')).length} checks passed`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
