'use strict';

/**
 * Chat mini games e2e (owner pick draft A "Sohbet kartı", docs/design/chat-games/draft-a.html).
 *
 * Same harness as messageTranslate.e2e.cjs: the built dist plus an in-process mock API +
 * Socket.IO server on 127.0.0.1, every other URL aborted. The mock answers the
 * /api/chat-games routes like the real ones (status, games / messages by id, score, start,
 * move) and pushes `chatgame:update` after a move.
 * Checks (desktop 1440x900 web glass, iPhone 393x852 glass, dark + light):
 *   DM Mert: live XOX card "XOX · 3. el", "Sıra sende", vs row with "Sen" framed, timer bar,
 *     "Seri: Sen 4 – 3 Mert", Pes et; header chip "4 – 3 Skor"; "/oyun" opens the game list
 *     (4 rows, Enter on the open chat says there is already a game); a click on a square sends
 *     { cell } and the card updates in place to "Mert düşünüyor".
 *   DM Ayşe: finished Dört Bağla (gold "Ayşe kazandı", 4 gold cells, "Ayşe +3 puan · Sen 2 – 5
 *     Ayşe", Skor, Rövanş), the + menu › Oyun başlat picker (4 tiles), the score sheet.
 *   Group: word chain card with "Ç ile başlayan bir kelime"; quiz card in a second group.
 *   iPhone DM Ayşe: own finished XOX right aligned "Kazandın", "+3 puan · 5 – 3", Rövanş;
 *     the Dört Bağla invite with Reddet / Kabul et and the clock.
 * With DESCALL_E2E_SHOTS set it saves screenshots (docs/design/chat-games/built-*.png).
 *
 * Run from frontend/ against a build that points at the mock:
 *   VITE_API_BASE_URL=http://127.0.0.1:5419 VITE_SOCKET_URL=http://127.0.0.1:5419 \
 *     npx vite build --outDir dist-e2e
 *   node e2e/chatGames.e2e.cjs
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_PREFIX,
 *      DESCALL_E2E_DEVICES=desktop,desktop-light,iphone,iphone-light,chunk-fail, DESCALL_E2E_PORT.
 * Scene chunk-fail (desktop): the ChatGameCard chunk is refused; the chat must stay up, each
 *   card says "Oyun yüklenemedi" with "Tekrar dene", and once the chunk is allowed again the
 *   button draws the real card (before, the failure took the whole chat pane down).
 * Prints "[e2e-cgm] OK" and exits 0, or "[e2e-cgm] FAIL <reason>" and exits 1.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { Server } = require(require.resolve('socket.io', { paths: [path.join(__dirname, '../backend/node_modules'), __dirname] }));

const DIST = process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5419);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const PREFIX = process.env.DESCALL_E2E_PREFIX || 'built';
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,desktop-light,iphone,iphone-light,chunk-fail').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-cgm]', ...a);

const ME = { id: '00000000-0000-4000-8000-0000000000f1', username: 'demir', displayName: 'Demir', display_name: 'Demir', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online' };
const mk = (n, username, displayName) => ({ id: `00000000-0000-4000-8000-00000000f0${n}`, username, displayName, display_name: displayName, status: 'online', avatarUrl: null, createdAt: '2025-02-22T10:00:00.000Z' });
const MERT = mk(1, 'mert', 'Mert');
const AYSE = mk(2, 'ayse', 'Ayşe');
const CAN = mk(3, 'can', 'Can');
const ZEYNEP = mk(4, 'zeynep', 'Zeynep');
const ECE = mk(5, 'ece', 'Ece');
const PEOPLE = [MERT, AYSE, CAN, ZEYNEP, ECE];
const G1 = '00000000-0000-4000-8000-0000000000b1';
const G2 = '00000000-0000-4000-8000-0000000000b2';
const sender = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: u.avatarUrl });
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
const people = (...us) => Object.fromEntries(us.map((u) => [u.id, { username: u.username, displayName: u.displayName, avatarUrl: null }]));
const gid = (n) => `00000000-0000-4000-8000-0000000c0${String(n).padStart(3, '0')}`;
const token = (kind, id) => `__game__:${kind}:${id}`;

const state = { moves: [], starts: [], games: {} };

function seed() {
  const now = Date.now();
  const at = (min) => now - min * 60000;
  state.games = {
    xoxLive: {
      id: gid(1), messageId: 'm-x', version: 6, kind: 'xox', scope: 'dm', phase: 'active', creatorId: MERT.id, invited: [ME.id],
      players: [MERT.id, ME.id], lang: 'tr', createdAt: at(3), startedAt: at(3), endedAt: null, deadlineAt: now + 19000,
      game: { kind: 'xox', players: [MERT.id, ME.id], marks: ['o', 'x'], board: ['x', 'o', null, 'o', 'x', null, null, null, 'o'], turn: ME.id, last: 8, moves: [1, 0, 3, 4, 8], moveCount: 5, turnMs: 30000, deadlineAt: now + 19000, end: null },
      result: null, people: people(MERT, ME), score: { kind: 'xox', wins: { [ME.id]: 4, [MERT.id]: 3 }, draws: 1 },
    },
    c4Done: {
      id: gid(2), messageId: 'a-c4', version: 20, kind: 'c4', scope: 'dm', phase: 'ended', creatorId: AYSE.id, invited: [ME.id],
      players: [AYSE.id, ME.id], lang: 'tr', createdAt: at(40), startedAt: at(40), endedAt: at(40) + 160000, deadlineAt: null,
      game: (() => {
        const b = Array(42).fill(null);
        for (const i of [17, 23, 29, 35, 31, 38]) b[i] = 'o';
        for (const i of [24, 30, 36, 37, 39]) b[i] = 'x';
        return { kind: 'c4', cols: 7, rows: 6, players: [AYSE.id, ME.id], marks: ['o', 'x'], board: b, turn: null, last: 17, moves: [35, 36, 29, 30, 38, 37, 31, 24, 23, 39, 17], moveCount: 17, turnMs: 45000, deadlineAt: null, end: { winner: AYSE.id, draw: false, reason: 'line', line: [17, 23, 29, 35] } };
      })(),
      result: { outcome: 'win', winners: [AYSE.id], reason: 'line' }, people: people(AYSE, ME), score: { kind: 'c4', wins: { [ME.id]: 2, [AYSE.id]: 5 }, draws: 0 },
    },
    xoxWon: {
      id: gid(3), messageId: 'a-xox', version: 7, kind: 'xox', scope: 'dm', phase: 'ended', creatorId: ME.id, invited: [AYSE.id],
      players: [ME.id, AYSE.id], lang: 'tr', createdAt: at(12), startedAt: at(12), endedAt: at(11), deadlineAt: null,
      game: { kind: 'xox', players: [ME.id, AYSE.id], marks: ['x', 'o'], board: ['x', 'x', 'x', null, 'o', 'o', null, null, 'o'], turn: null, last: 2, moves: [0, 4, 1, 5, 2], moveCount: 5, turnMs: 30000, deadlineAt: null, end: { winner: ME.id, draw: false, reason: 'line', line: [0, 1, 2] } },
      result: { outcome: 'win', winners: [ME.id], reason: 'line' }, people: people(AYSE, ME), score: { kind: 'xox', wins: { [ME.id]: 5, [AYSE.id]: 3 }, draws: 0 },
    },
    c4Invite: {
      id: gid(4), messageId: 'a-inv', version: 1, kind: 'c4', scope: 'dm', phase: 'invite', creatorId: AYSE.id, invited: [ME.id],
      players: [AYSE.id], lang: 'tr', createdAt: now - 18000, inviteExpiresAt: now + 102000, startedAt: null, endedAt: null, deadlineAt: now + 102000,
      game: null, result: null, people: people(AYSE, ME), score: { kind: 'c4', wins: { [ME.id]: 2, [AYSE.id]: 5 }, draws: 0 },
    },
    words: {
      id: gid(5), messageId: 'g-w', version: 9, kind: 'words', scope: 'group', groupId: G1, phase: 'active', creatorId: CAN.id, invited: null,
      players: [CAN.id, ZEYNEP.id, MERT.id, ECE.id, ME.id], lang: 'tr', createdAt: at(4), startedAt: at(4), endedAt: null, deadlineAt: now + 12000,
      game: { kind: 'words', lang: 'tr', players: [CAN.id, ZEYNEP.id, MERT.id, ECE.id, ME.id], alive: [CAN.id, ZEYNEP.id, MERT.id, ECE.id, ME.id], turn: ME.id, words: [{ w: 'elma', by: CAN.id }, { w: 'ayva', by: ZEYNEP.id }, { w: 'armut', by: MERT.id }, { w: 'turunç', by: ECE.id }], need: 'ç', moveCount: 4, turnMs: 30000, deadlineAt: now + 12000, out: [], end: null },
      result: null, people: people(CAN, ZEYNEP, MERT, ECE, ME), score: null,
    },
    quiz: {
      id: gid(6), messageId: 'q-1', version: 4, kind: 'quiz', scope: 'group', groupId: G2, phase: 'active', creatorId: ZEYNEP.id, invited: null,
      players: [ZEYNEP.id, CAN.id, ME.id], lang: 'tr', createdAt: at(2), startedAt: at(2), endedAt: null, deadlineAt: now + 11000,
      game: { kind: 'quiz', lang: 'tr', players: [ZEYNEP.id, CAN.id, ME.id], left: [], index: 1, total: 5, phase: 'q', question: { id: 'q7', q: 'Türkiye\'nin en uzun nehri hangisidir?', options: ['Fırat', 'Kızılırmak', 'Sakarya', 'Dicle'] }, correct: null, answered: [CAN.id], picks: null, mine: null, scores: { [ZEYNEP.id]: 10, [CAN.id]: 0, [ME.id]: 10 }, phaseStartedAt: now - 4000, deadlineAt: now + 11000, turnMs: 15000, moveCount: 1, end: null },
      result: null, people: people(ZEYNEP, CAN, ME), score: null,
    },
  };
  state.seedVersion = Object.fromEntries(Object.values(state.games).map((g) => [g.id, g.version]));
}
// Open games keep their clock relative to the request (a slow page still shows the draft's seconds).
const LEFT = { [gid(1)]: 19000, [gid(4)]: 102000, [gid(5)]: 12500, [gid(6)]: 11000 };
const fresh = (g) => {
  if (!LEFT[g.id] || g.phase === 'ended' || g.version !== state.seedVersion[g.id]) return g;
  const at = Date.now() + LEFT[g.id];
  return { ...g, deadlineAt: at, game: g.game ? { ...g.game, deadlineAt: at } : g.game };
};
const byId = () => Object.fromEntries(Object.values(state.games).map((g) => [g.id, fresh(g)]));
const byMsg = () => Object.fromEntries(Object.values(state.games).map((g) => [g.messageId, fresh(g)]));

function dmRows(rows, peer) {
  return rows.map(([id, u, text, mediaType], i) => {
    const mine = u.id === ME.id;
    return { id, from: sender(u), to: { id: mine ? peer.id : ME.id }, text, mediaUrl: null, mediaType: mediaType || null, timestamp: iso(30 - i * 3), deliveredAt: iso(30 - i * 3), readAt: null, editHistory: [], reactions: [] };
  });
}
const DM_MERT = () => [
  ['m-1', MERT, 'Bir el atalım mı?'],
  ['m-2', ME, 'Olur, başlat'],
  ['m-x', MERT, token('xox', gid(1)), 'chat_game'],
];
const DM_AYSE = () => [
  ['a-c4', AYSE, token('c4', gid(2)), 'chat_game'],
  ['a-xox', ME, token('xox', gid(3)), 'chat_game'],
  ['a-1', AYSE, 'Tamam tamam, bu sefer başka oyun.'],
  ['a-inv', AYSE, token('c4', gid(4)), 'chat_game'],
];
function groupRows(groupId, rows) {
  return rows.map(([id, u, content, mediaType], i) => ({ id, group_id: groupId, sender_id: u.id, sender: sender(u), content, media_type: mediaType || null, mediaType: mediaType || null, created_at: iso(20 - i * 3), reactions: [] }));
}
const groups = () => [
  { id: G1, name: 'Hafta sonu ekibi', ownerId: CAN.id, owner_id: CAN.id, memberCount: 5, members: [ME, CAN, ZEYNEP, MERT, ECE].map((u) => ({ ...sender(u), role: 'member' })), memberIds: [ME, CAN, ZEYNEP, MERT, ECE].map((u) => u.id), lastMessage: token('words', gid(5)), lastActivity: iso(3) },
  { id: G2, name: 'Bilgi gecesi', ownerId: ZEYNEP.id, owner_id: ZEYNEP.id, memberCount: 3, members: [ME, ZEYNEP, CAN].map((u) => ({ ...sender(u), role: 'member' })), memberIds: [ME, ZEYNEP, CAN].map((u) => u.id), lastMessage: token('quiz', gid(6)), lastActivity: iso(5) },
];
const SCORE = { ready: true, total: { me: 12, them: 9, draws: 2, games: 23, mePoints: 38, themPoints: 29 }, byKind: { xox: { me: 4, them: 3, draws: 2, games: 9 }, c4: { me: 3, them: 2, draws: 0, games: 5 }, words: { me: 2, them: 3, draws: 0, games: 5 }, quiz: { me: 3, them: 1, draws: 0, games: 4 } }, recent: [{ kind: 'xox', r: 'w' }, { kind: 'c4', r: 'l' }, { kind: 'xox', r: 'w' }, { kind: 'quiz', r: 'd' }, { kind: 'words', r: 'w' }] };

function api(p, q) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/api\/chat-games\/status$/.test(p)) return { ready: true };
  if (/\/api\/chat-games\/games$/.test(p)) { const m = byId(); return { ready: true, games: String(q.get('ids') || '').split(',').map((i) => m[i]).filter(Boolean) }; }
  if (/\/api\/chat-games\/messages$/.test(p)) { const m = byMsg(); return { ready: true, games: String(q.get('ids') || '').split(',').map((i) => m[i]).filter(Boolean) }; }
  if (/\/api\/chat-games\/score\//.test(p)) return SCORE;
  if (/\/api\/translate\/status$/.test(p)) return { enabled: false, ready: false };
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (new RegExp(`/dm/${MERT.id}/messages$`).test(p)) return { withUserId: MERT.id, messages: dmRows(DM_MERT(), MERT), hasMore: false };
  if (new RegExp(`/dm/${AYSE.id}/messages$`).test(p)) return { withUserId: AYSE.id, messages: dmRows(DM_AYSE(), AYSE), hasMore: false };
  if (/\/dm\/previews$/.test(p)) return { dmPreviewsByPeer: { [MERT.id]: token('xox', gid(1)), [AYSE.id]: token('c4', gid(4)) }, dmLastActivityByPeer: { [MERT.id]: iso(2), [AYSE.id]: iso(4) }, previews: {} };
  if (/\/groups\/my$/.test(p)) return { groups: groups() };
  if (new RegExp(`/groups/${G1}/messages$`).test(p)) return { messages: groupRows(G1, [['g-1', CAN, 'Kelime zinciri, son harfle!'], ['g-w', CAN, token('words', gid(5)), 'chat_game']]), hasMore: false };
  if (new RegExp(`/groups/${G2}/messages$`).test(p)) return { messages: groupRows(G2, [['q-0', ZEYNEP, 'Beş soru, hızlı olun'], ['q-1', ZEYNEP, token('quiz', gid(6)), 'chat_game']]), hasMore: false };
  if (/\/api\/read-receipts\/groups\/[^/]+$/.test(p)) return { reads: [] };
  if (/\/friends(\/list)?$/.test(p)) return { friends: [MERT, AYSE] };
  const last = p.split('/').filter(Boolean).pop() || 'items';
  const out = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [], prefs: {} };
  out[last] = Array.isArray(out[last]) ? out[last] : [];
  return out;
}

let ioRef = null;
function post(p, body, res) {
  const send = (status, data) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
  if (p === '/api/chat-games/start') {
    state.starts.push(body);
    return send(409, { error: 'There is already a game in this chat.', code: 'GAME_OPEN' });
  }
  const m = p.match(/^\/api\/chat-games\/([^/]+)\/move$/);
  if (m) {
    state.moves.push({ id: m[1], ...body });
    const g = Object.values(state.games).find((x) => x.id === m[1]);
    if (!g || g.kind !== 'xox' || !Number.isInteger(body.cell)) return send(409, { code: 'BAD_CELL', game: g || null });
    const board = g.game.board.slice();
    board[body.cell] = 'x';
    const next = { ...g, version: g.version + 1, deadlineAt: Date.now() + 30000, game: { ...g.game, board, turn: MERT.id, last: body.cell, moves: [...g.game.moves, body.cell], moveCount: g.game.moveCount + 1, deadlineAt: Date.now() + 30000 } };
    state.games.xoxLive = next;
    setTimeout(() => { if (ioRef) ioRef.emit('chatgame:update', { game: next }); }, 50);
    return send(200, { ok: true, game: next });
  }
  return send(200, { ok: true });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.webm': 'video/webm', '.mp4': 'video/mp4' };
const API_RE = /^\/(api|auth|friends|groups|servers|calls|media|dm|reports|reactions|admin|health|maintenance|users|notifications|activity|analytics|store|shop|push|me|settings|blocks|presence)(\/|$)/;
function serve(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', '*');
  res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const file = path.join(DIST, decodeURIComponent(url.pathname));
  const accept = String(req.headers.accept || '');
  if (url.pathname !== '/' && file.startsWith(DIST) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    return fs.createReadStream(file).pipe(res);
  }
  if (API_RE.test(url.pathname) && !accept.startsWith('text/html')) {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.method === 'POST' && url.pathname.startsWith('/api/chat-games/')) {
        let body = {};
        try { body = JSON.parse(raw || '{}'); } catch { /* bad body */ }
        return post(url.pathname, body, res);
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(api(url.pathname, url.searchParams)));
    });
    return undefined;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  return fs.createReadStream(path.join(DIST, 'index.html')).pipe(res);
}
function startServer() {
  const server = http.createServer(serve);
  const io = new Server(server, { cors: { origin: '*' } });
  ioRef = io;
  io.on('connection', (socket) => {
    socket.emit('connected', { user: ME, message: 'ok' });
    socket.emit('friend:list', [{ ...MERT, lastMessage: token('xox', gid(1)), lastActivity: iso(2) }, { ...AYSE, lastMessage: token('c4', gid(4)), lastActivity: iso(4) }]);
    socket.emit('friend:requests', []);
    socket.emit('users:update', [ME, ...PEOPLE].map((u) => ({ ...sender(u), status: 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io, port: server.address().port })));
}

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: false },
  'desktop-light': { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: true },
  iphone: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: false },
  'iphone-light': { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: true },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(page, label, fn, arg, timeoutMs = 15000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeoutMs) {
    try { last = await page.evaluate(fn, arg); } catch (err) { last = `ERR ${err.message}`; }
    if (last && last.ok) return last;
    await sleep(120);
  }
  throw new Error(`${label}: not reached (last ${JSON.stringify(last)})`);
}
async function shot(page, name, clip) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${PREFIX}-${name}.png`), ...(clip ? { clip } : {}) });
}
async function dismissBanner(page) {
  await page.evaluate(() => { const b = document.querySelector('.app-notif-banner'); const btns = b ? b.querySelectorAll('button') : []; if (btns.length) btns[btns.length - 1].click(); });
  await sleep(300);
}
async function openChat(page, name, minCards) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await page.evaluate((name) => {
      const inList = [...document.querySelectorAll('.dm-name, .group-name')].some((e) => e.textContent.trim() === name && e.getBoundingClientRect().width > 0);
      if (inList) return;
      const want = /ekibi|gecesi/.test(name) ? 'Gruplar' : 'Sohbetler';
      const nav = [...document.querySelectorAll('button, a, [role="tab"]')].find((b) => (b.getAttribute('aria-label') || b.textContent || '').trim() === want && b.getBoundingClientRect().width > 0);
      if (nav) nav.click();
      else { const back = document.querySelector('[data-mobile-back="1"]'); if (back) back.click(); }
    }, name);
    await sleep(500);
    const clicked = await page.evaluate((name) => {
      const el = [...document.querySelectorAll('.dm-name, .group-name')].find((e) => e.textContent.trim() === name && e.getBoundingClientRect().width > 0);
      if (!el) return false;
      (el.closest('button, [role="button"], .dm-item, .group-item') || el).click();
      return true;
    }, name);
    if (clicked) {
      const ok = await waitFor(page, `open ${name}`, (min) => ({ ok: document.querySelectorAll('[data-testid="cgm-card"]:not(.is-loading)').length >= min }), minCards, 6000).then(() => true, () => false);
      if (ok) { await sleep(700); return; }
    }
    await sleep(600);
  }
  throw new Error(`could not open ${name}`);
}
const cardState = (id) => {
  const c = document.querySelector(`[data-testid="cgm-card"][data-game-id="${id}"]`);
  if (!c) return { ok: false };
  const txt = (sel) => { const e = c.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
  const r = c.getBoundingClientRect();
  const bub = c.closest('.message-bubble');
  const bs = bub ? getComputedStyle(bub) : null;
  return {
    ok: true,
    phase: c.getAttribute('data-phase'),
    title: txt('.cgm-tt b'),
    sub: txt('.cgm-tt span'),
    pill: txt('.cgm-pill'),
    foot: txt('.cgm-foot'),
    vsOn: txt('.cgm-p.is-on .cgm-nm'),
    cells: c.querySelectorAll('.cgm-xox > *').length,
    holes: c.querySelectorAll('.cgm-c4 > i').length,
    gold: c.querySelectorAll('.cgm-wl').length,
    hint: c.querySelectorAll('.cgm-hint').length,
    open: c.querySelectorAll('.cgm-xox > button').length,
    timer: !!c.querySelector('.cgm-timer i'),
    width: Math.round(r.width),
    left: Math.round(r.left),
    right: Math.round(window.innerWidth - r.right),
    bubbleBg: bs ? bs.backgroundColor + ' ' + bs.backgroundImage : '',
    text: c.textContent.replace(/\s+/g, ' ').trim(),
  };
};
const panelClip = (page) => page.evaluate(() => {
  const p = document.querySelector('.main-panel');
  if (!p) return null;
  const r = p.getBoundingClientRect();
  return { x: Math.max(0, r.left), y: Math.max(0, r.top), width: Math.min(r.width, window.innerWidth - r.left), height: Math.min(r.height, window.innerHeight - r.top) };
});

async function runChunkFail(browser, base) {
  seed();
  const dev = 'chunk-fail';
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark' });
  let blockCard = true;
  let refused = 0;
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (blockCard && /\/assets\/ChatGameCard-[^/]*\.(js|css)(\?|$)/.test(u)) { refused += 1; return r.abort(); }
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([api, me]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    if (!sessionStorage.getItem('cgm-init')) {
      sessionStorage.setItem('cgm-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
    }
  }, [base, ME]);
  const page = await ctx.newPage();
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(`${dev}: ${msg}`); else log(`${dev}: ok - ${msg}`); };
  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, 'chat list', () => ({ ok: [...document.querySelectorAll('.dm-name')].some((e) => e.textContent.trim() === 'Mert' && e.getBoundingClientRect().width > 0) }), null, 30000);
    await waitFor(page, 'splash gone', () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
    await dismissBanner(page);
    await page.evaluate(() => {
      const el = [...document.querySelectorAll('.dm-name')].find((e) => e.textContent.trim() === 'Mert' && e.getBoundingClientRect().width > 0);
      (el.closest('button, [role="button"], .dm-item') || el).click();
    });
    const failed = await waitFor(page, 'failed card', () => {
      const c = document.querySelector('[data-testid="cgm-card"].is-failed');
      const composer = document.querySelector('.composer-container textarea, .composer-container [contenteditable="true"]');
      const pane = document.querySelector('.main-panel');
      return { ok: !!c && !!composer, pane: pane ? pane.innerText.replace(/\s+/g, ' ').slice(0, 120) : 'no main panel', text: c ? c.textContent.replace(/\s+/g, ' ').trim() : '', retry: !!(c && c.querySelector('[data-testid="cgm-retry"]')), crash: /Bir şeyler ters gitti|Something went wrong/.test(document.body.innerText) };
    }, null, 15000).catch((e) => ({ ok: false, err: e.message }));
    check(failed.ok && refused > 0, `chunk refused (${refused}x), chat and composer still up${failed.err ? ` (${failed.err.slice(0, 200)})` : ''}`);
    check(/Oyun yüklenemedi/.test(failed.text || '') && failed.retry && !failed.crash, `card "${failed.text}", retry button, no crash screen`);
    blockCard = false;
    await page.click('[data-testid="cgm-card"].is-failed [data-testid="cgm-retry"]');
    const back = await waitFor(page, 'card after retry', () => {
      const c = document.querySelector('[data-testid="cgm-card"]:not(.is-loading)');
      return { ok: !!c, pill: c ? (c.querySelector('.cgm-pill') || {}).textContent : '' };
    }, null, 10000).catch((e) => ({ ok: false, err: e.message }));
    check(back.ok && /Sıra sende/.test(back.pill || ''), `retry draws the real card ("${back.pill || back.err}")`);
  } catch (err) {
    problems.push(`${dev}: ${err && err.message ? err.message : err}`);
  }
  await ctx.close();
  return problems;
}

async function runDevice(browser, base, dev) {
  if (dev === 'chunk-fail') return runChunkFail(browser, base);
  seed();
  const d = DEV[dev];
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: d.light ? 'light' : 'dark' });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([api, me, light]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 }); } catch { /* ignore */ }
    if (!sessionStorage.getItem('cgm-init')) {
      sessionStorage.setItem('cgm-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      if (light) localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: false }));
    }
  }, [base, ME, d.light]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(`${dev}: ${msg}`); else log(`${dev}: ok - ${msg}`); };
  const phone = dev.startsWith('iphone');
  const tag = d.light ? 'light' : 'dark';

  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} chat list`, () => ({ ok: [...document.querySelectorAll('.dm-name')].some((e) => e.textContent.trim() === 'Mert' && e.getBoundingClientRect().width > 0) }), null, 30000);
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
    await dismissBanner(page);
    // Chat list line: "XOX · sıra sende" / "Dört Bağla daveti".
    const pv = await waitFor(page, 'list line', () => {
      const t = document.body.innerText;
      return { ok: /XOX · sıra sende/.test(t) && /Dört Bağla daveti/.test(t), t: t.slice(0, 0) };
    }, null, 8000).then(() => true, () => false);
    check(pv, 'chat list lines "XOX · sıra sende" and "Dört Bağla daveti"');

    if (!phone) {
      await openChat(page, 'Mert', 1);
      const x = await waitFor(page, 'xox card', cardState, gid(1));
      check(x.title === 'XOX · 3. el' && /Mert başlattı/.test(x.sub), `header "${x.title}" / "${x.sub}"`);
      check(x.pill === 'Sıra sende' && x.vsOn.startsWith('Sen'), `pill "${x.pill}", framed "${x.vsOn}"`);
      check(x.cells === 9 && x.open === 4 && x.hint === 1 && x.timer, `board 9 squares, 4 open, 1 hint, timer (${x.cells}/${x.open}/${x.hint})`);
      check(/Seri: Sen 4 – 3 Mert/.test(x.foot) && /Pes et/.test(x.foot), `footer "${x.foot}"`);
      check(!/rgba\(\d+, \d+, \d+, 0\.[1-9]/.test(x.bubbleBg.split(' ')[0] || '') , `card is frameless (${x.bubbleBg.slice(0, 40)})`);
      const chip = (await waitFor(page, 'score chip', () => { const c = document.querySelector('[data-testid="cgm-score-chip"]'); return { ok: !!c, t: c ? c.textContent.replace(/\s+/g, ' ').trim() : '' }; }, null, 6000).catch(() => ({ t: '' }))).t;
      check(chip === '4 – 3Skor' || chip === '4 – 3 Skor', `header chip "${chip}"`);
      // "/oyun" list.
      const field = await page.$('textarea, [contenteditable="true"]');
      await field.click();
      await page.keyboard.type('/oyun ');
      const menu = await waitFor(page, 'game menu', () => {
        const m = document.querySelector('[data-testid="cgm-slash"]');
        return { ok: !!m && m.querySelectorAll('[role="option"]').length === 4, rows: m ? [...m.querySelectorAll('[role="option"] b')].map((b) => b.textContent.trim()) : [] };
      }, null, 5000);
      check(menu.rows[0] === '/oyun xox @kişi' && menu.rows[1] === '/oyun dörtbağla @kişi' && menu.rows[2] === '/oyun kelime', `menu rows ${JSON.stringify(menu.rows)}`);
      await sleep(400);
      await shot(page, `desktop-${tag}-dm`, await panelClip(page));
      await page.keyboard.press('Enter');
      const toast = await waitFor(page, 'game open toast', () => ({ ok: /zaten bir oyun var/.test(document.body.innerText) }), null, 5000).then(() => true, () => false);
      check(toast && state.starts.length === 1 && state.starts[0].kind === 'xox' && state.starts[0].scope === 'dm' && state.starts[0].peerId === MERT.id, `Enter starts xox in this DM (${JSON.stringify(state.starts[0] || {})}), refusal toasted`);
      // The refused command stays in the field (it used to be wiped before the answer came).
      const kept = await page.evaluate(() => { const f = document.querySelector('.composer-container textarea, .composer-container [contenteditable="true"]'); return f ? (f.value ?? f.innerText ?? '') : ''; });
      check(/^\/oyun/.test(kept.trim()), `refused command kept in the composer ("${kept.trim()}")`);
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
      await page.keyboard.press('Backspace');
      // Move: click the hint square.
      const hintCell = await page.evaluate((id) => { const b = document.querySelector(`[data-game-id="${id}"] .cgm-hint`); return b ? Number(b.getAttribute('data-cell')) : -1; }, gid(1));
      await page.click(`[data-game-id="${gid(1)}"] .cgm-hint`);
      const after = await waitFor(page, 'after move', (id) => { const s = window.__cgmState ? null : null; void s; const c = document.querySelector(`[data-game-id="${id}"]`); const p = c && c.querySelector('.cgm-pill'); return { ok: !!p && /düşünüyor/.test(p.textContent), pill: p && p.textContent }; }, gid(1), 5000);
      check(state.moves.length === 1 && state.moves[0].cell === hintCell && /Mert düşünüyor/.test(after.pill), `move sends { cell: ${hintCell} }, card shows "${after.pill}"`);

      // A finished card loaded from history never plays the gold win glow.
      await page.evaluate(() => {
        window.__cgmGlow = 0;
        new MutationObserver(() => { if (document.querySelector('.cgm-wl.is-glow')) window.__cgmGlow += 1; })
          .observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
      });
      await openChat(page, 'Ayşe', 3);
      const c4 = await waitFor(page, 'c4 card', cardState, gid(2));
      await sleep(900);
      check(await page.evaluate(() => window.__cgmGlow === 0), 'finished card from history has no win glow');
      check(c4.holes === 42 && c4.gold === 4 && c4.pill === 'Ayşe kazandı' && /Bitti · 17 hamle · 2 dk 40 sn/.test(c4.sub), `finished Dört Bağla: ${c4.gold} gold, "${c4.pill}", "${c4.sub}"`);
      check(/Ayşe \+3 puan · Sen 2 – 5 Ayşe/.test(c4.foot) && /Skor/.test(c4.foot) && /Rövanş/.test(c4.foot), `footer "${c4.foot}"`);
      const inv = await waitFor(page, 'invite card', cardState, gid(4));
      check(/Ayşe seni çağırıyor/.test(inv.sub) && /^\d:\d\d$/.test(inv.pill) && /Reddet/.test(inv.foot) && /Kabul et/.test(inv.foot), `invite "${inv.sub}" "${inv.pill}" "${inv.foot}"`);
      await page.evaluate(() => { const l = document.querySelector('.message-list, .messages-container'); if (l) l.scrollTop = 0; });
      await sleep(300);
      await shot(page, `desktop-${tag}-finished`, await panelClip(page));
      // + menu › Oyun başlat.
      await page.click('.composer-action-btn');
      await waitFor(page, 'attach menu', () => ({ ok: !!document.querySelector('[data-testid="attach-game"]') }), null, 4000);
      await page.click('[data-testid="attach-game"]');
      const pick = await waitFor(page, 'picker', () => {
        const p = document.querySelector('[data-testid="cgm-picker"]');
        return { ok: !!p && p.querySelectorAll('.cgm-opt').length === 4, opts: p ? [...p.querySelectorAll('.cgm-opt')].map((o) => o.textContent.replace(/\s+/g, ' ').trim()) : [] };
      }, null, 4000);
      check(/XOX.*2 kişi · 1 dk/.test(pick.opts[0]) && /Bilgi yarışması.*2-20 kişi · 2 dk/.test(pick.opts[3]), `picker ${JSON.stringify(pick.opts)}`);
      await sleep(400);
      await shot(page, `desktop-${tag}-picker`);
      await page.keyboard.press('Escape');
      await sleep(300);
      // Score sheet from the finished card.
      await page.evaluate((id) => { const b = [...document.querySelectorAll(`[data-game-id="${id}"] .cgm-btn`)].find((x) => x.textContent.trim() === 'Skor'); if (b) b.click(); }, gid(2));
      const sheet = await waitFor(page, 'score sheet', () => {
        const s = document.querySelector('.cgm-sheet');
        return { ok: !!s && /23 oyun/.test(s.textContent), t: s ? s.textContent.replace(/\s+/g, ' ') : '' };
      }, null, 5000);
      check(/Skor · Sen ve Ayşe/.test(sheet.t) && /Son 5 oyun/.test(sheet.t) && /Dört Bağla/.test(sheet.t), `score sheet "${sheet.t.slice(0, 80)}"`);
      await sleep(400);
      await shot(page, `desktop-${tag}-score`);
      await page.keyboard.press('Escape');
      const closed = await waitFor(page, 'sheet closed', () => ({ ok: !document.querySelector('.cgm-sheet') }), null, 3000).then(() => true, () => false);
      check(closed, 'Esc closes the score sheet');

      await openChat(page, 'Hafta sonu ekibi', 1);
      const w = await waitFor(page, 'words card', cardState, gid(5));
      check(w.title === 'Kelime zinciri' && /Son harfle başla · 5 oyuncu/.test(w.sub) && w.pill === 'Sıra sende', `words "${w.sub}" "${w.pill}"`);
      const ph = await page.evaluate(() => { const e = document.querySelector('.cgm-ginp-ph'); return e ? e.textContent.trim() : ''; });
      check(ph === 'Ç ile başlayan bir kelime' && /Elenen yok/.test(w.foot), `input "${ph}", footer "${w.foot}"`);
      await shot(page, `desktop-${tag}-group`, await panelClip(page));

      await openChat(page, 'Bilgi gecesi', 1);
      const qz = await waitFor(page, 'quiz card', cardState, gid(6));
      check(qz.title === 'Bilgi yarışması' && /Soru 2\/5/.test(qz.sub) && /Kızılırmak/.test(qz.text), `quiz "${qz.sub}"`);
      await shot(page, `desktop-${tag}-quiz`, await panelClip(page));
    } else {
      await openChat(page, 'Ayşe', 3);
      const won = await waitFor(page, 'won card', cardState, gid(3));
      check(won.pill === 'Kazandın' && won.gold === 3 && /\+3 puan · 5 – 3/.test(won.foot) && /Rövanş/.test(won.foot) && !/Skor/.test(won.foot), `own finished XOX "${won.pill}" "${won.foot}"`);
      check(won.width === 300 && won.right < won.left, `card 300 px, right aligned (w ${won.width}, l ${won.left}, r ${won.right})`);
      const inv = await waitFor(page, 'invite', cardState, gid(4));
      check(/Reddet/.test(inv.foot) && /Kabul et/.test(inv.foot) && /İlk hamle Ayşe/.test(inv.text), `invite "${inv.text.slice(0, 80)}"`);
      check(!(await page.$('[data-testid="cgm-score-chip"]')), 'no score chip in the iPhone header');
      await sleep(500);
      await shot(page, `iphone-${tag}`);
    }
  } catch (err) {
    await shot(page, `${dev}-fail`).catch(() => {});
    problems.push(`${dev}: ${err && err.message ? err.message : err}`);
  }
  if (errors.length) problems.push(`${dev}: page errors: ${errors.join(' | ')}`);
  await ctx.close();
  return problems;
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[e2e-cgm] FAIL no ${DIST}/index.html (build it first, see the header)`); process.exit(1); }
  const { server, io, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--lang=tr-TR', '--font-render-hinting=none'] });
  const problems = [];
  try {
    for (const dev of DEVICES) {
      state.moves = [];
      state.starts = [];
      try { problems.push(...await runDevice(browser, base, dev)); } catch (err) { problems.push(`${dev}: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' ') : err}`); }
    }
  } finally {
    await browser.close().catch(() => {});
    io.close(); server.close();
  }
  if (problems.length) { console.error(`[e2e-cgm] FAIL ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`); process.exit(1); }
  log('OK');
  process.exit(0);
})().catch((err) => { console.error('[e2e-cgm] FAIL', err && err.stack ? err.stack : err); process.exit(1); });
