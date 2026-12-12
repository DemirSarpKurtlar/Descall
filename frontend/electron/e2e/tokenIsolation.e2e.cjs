'use strict';

/**
 * Electron end-to-end check of desktop session token isolation
 * (docs/desktop/token-isolation.md, electron/tokenBroker.cjs).
 *
 * Boots the real main process (electron/main.cjs) against the built dist/, signed in with a
 * token file written the way earlier versions wrote it, and points the API hosts
 * (des-call.onrender.com, pc.descall.com) and a foreign host (evil.example) at a local HTTPS
 * + Socket.IO server (host-resolver-rules, self-signed certificate). Then:
 *   1. the page reads a handle, never the token; the boot GET /auth/me reaches the server
 *      with the real token (an existing session survives the update);
 *   2. the app's own Socket.IO connection reaches the server with the real token in the
 *      handshake Authorization header (the page only put the handle in the query);
 *   3. a page request to the PC node origin is signed too; a forged handle is stripped;
 *   4. a stolen handle used from a data: page or from a foreign https page is stripped;
 *   5. the admin window gets the same handle and its requests are signed;
 *   6. once the hook has worked, reportUnresolved() cannot switch isolation off;
 *   7. sign-in with a new token gives a new handle, sign-out keeps the old one signed for the
 *      logout keepalive only;
 *   8. the server never saw a handle in an Authorization header.
 *
 * Run from frontend/ after an Electron build (ELECTRON_BUILD=1 npx vite build):
 *   xvfb-run -a npx electron electron/e2e/tokenIsolation.e2e.cjs --no-sandbox
 * Needs openssl on PATH. Prints "[e2e-token] OK" and exits 0, or "[e2e-token] FAIL <reason>".
 */

const electron = require('electron');
const { app, BrowserWindow, safeStorage } = electron;
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { execFileSync } = require('child_process');

const FRONTEND = path.join(__dirname, '..', '..');
const TOTAL_TIMEOUT_MS = 150000;
const HANDLE_RE = /^dsh1\.[A-Za-z0-9_-]{43}$/;

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'descall-e2e-token-'));
const userData = path.join(work, 'userData');
fs.mkdirSync(userData);
app.setPath('userData', userData);

// Self-signed certificate for the mapped hosts (Chromium is told to accept it below).
const keyFile = path.join(work, 'key.pem');
const certFile = path.join(work, 'cert.pem');
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', certFile, '-days', '1', '-subj', '/CN=des-call.onrender.com'], { stdio: 'ignore' });

const log = (...a) => console.log('[e2e-token]', ...a);
let failed = false;
function fail(reason) {
  if (failed) return;
  failed = true;
  console.error(`[e2e-token] FAIL ${reason}`);
  console.error('[e2e-token] server saw', JSON.stringify(seen.slice(0, 40)), 'sockets', JSON.stringify(sockets));
  setTimeout(() => app.exit(1), 200);
}
setTimeout(() => fail(`timed out after ${TOTAL_TIMEOUT_MS}ms`), TOTAL_TIMEOUT_MS).unref();
electron.shell.openExternal = async () => {};

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwtFor = (sid) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ id: 'u-e2e', sub: 'u-e2e', username: 'e2e', sid, exp: 4102444800 })}.c2lnLWUyZQ`;
const TOKEN = jwtFor('sid-1');
const TOKEN2 = jwtFor('sid-2');
const USER = {
  id: 'u-e2e', username: 'e2e', displayName: 'E2E', display_name: 'E2E', avatarUrl: null,
  isAdmin: true, descoinBalance: 0, language: 'tr', createdAt: '2025-01-01T00:00:00Z',
  emailVerified: true, birthDate: '2000-01-01', blockedUsers: [],
};

// ---- local API ------------------------------------------------------------------------
const seen = []; // { host, method, path, auth }
const sockets = []; // { host, auth, dh, token }
function emptyFor(pathname) {
  const last = pathname.split('/').filter(Boolean).pop() || 'items';
  const body = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [] };
  body[last] = [];
  return body;
}
const server = https.createServer({ key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) }, (req, res) => {
  if (req.url.startsWith('/socket.io/')) return; // Socket.IO answers these
  const host = String(req.headers.host || '').split(':')[0];
  const url = new URL(req.url, `https://${host}`);
  res.setHeader('access-control-allow-origin', req.headers.origin || '*');
  res.setHeader('access-control-allow-credentials', 'true');
  res.setHeader('access-control-allow-headers', req.headers['access-control-request-headers'] || '*');
  res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  seen.push({ host, method: req.method, path: url.pathname, auth: req.headers.authorization || null, tag: url.searchParams.get('tag') });
  if (host === 'evil.example') {
    res.setHeader('content-type', 'text/html');
    return res.end('<!doctype html><title>foreign</title><p>foreign page</p>');
  }
  res.setHeader('content-type', 'application/json');
  if (url.pathname === '/auth/me') {
    const auth = req.headers.authorization || '';
    if (auth === `Bearer ${TOKEN}` || auth === `Bearer ${TOKEN2}`) return res.end(JSON.stringify({ user: USER }));
    res.statusCode = 401;
    return res.end(JSON.stringify({ error: 'Invalid token.' }));
  }
  if (url.pathname === '/api/node/assign') { res.statusCode = 404; return res.end('{}'); }
  return res.end(JSON.stringify(emptyFor(url.pathname)));
});
const { Server } = require(path.join(FRONTEND, 'backend', 'node_modules', 'socket.io'));
const io = new Server(server, { cors: { origin: true, credentials: true } });
io.use((socket, next) => {
  sockets.push({
    host: String(socket.handshake.headers.host || '').split(':')[0],
    auth: socket.handshake.headers.authorization || null,
    dh: socket.handshake.query?.dh || null,
    token: socket.handshake.auth?.token || null,
  });
  next();
});

// ---- harness --------------------------------------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const js = (win, code) => win.webContents.executeJavaScript(code, true);
async function waitFor(label, fn, timeoutMs = 30000) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    try { last = await fn(); } catch (err) { last = `ERR ${err.message}`; }
    if (last && last.ok) return last;
    await sleep(200);
  }
  throw new Error(`${label}: not reached in ${timeoutMs}ms (last ${JSON.stringify(last)})`);
}
function expect(cond, what, detail) {
  if (!cond) throw new Error(`${what}${detail === undefined ? '' : ` (got ${JSON.stringify(detail)})`}`);
  log('ok', what);
}
/** fetch from a window with an Authorization header; resolves to the server's record. */
async function probe(win, { origin = 'https://des-call.onrender.com', auth, tag }) {
  await js(win, `fetch(${JSON.stringify(`${origin}/e2e/probe?tag=${tag}`)}, { headers: { Authorization: ${JSON.stringify(auth)} } }).then(() => 1, () => 0)`);
  const rec = await waitFor(`server record ${tag}`, async () => {
    const r = seen.find((s) => s.tag === tag);
    return r ? { ok: true, r } : null;
  }, 10000);
  return rec.r;
}

let started = false;
let port = 0;
app.commandLine.appendSwitch('ignore-certificate-errors');
// Straight to the local server (a CI / sandbox HTTPS proxy from the environment would take the
// mapped hosts elsewhere).
app.commandLine.appendSwitch('no-proxy-server');

app.whenReady().then(() => {
  // Token file exactly as earlier versions wrote it (async safeStorage, tokenCrypto.cjs).
  const tokenFile = path.join(userData, 'auth-token.bin');
  safeStorage.isAsyncEncryptionAvailable()
    .then((ok) => (ok ? safeStorage.encryptStringAsync(TOKEN) : Buffer.from(TOKEN, 'utf8')))
    .then((buf) => fs.writeFileSync(tokenFile, buf))
    .catch((err) => fail(`token file: ${err.message}`));
});

app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', () => {
    if (started || !/^descall:\/\/app\//.test(win.webContents.getURL())) return;
    started = true;
    run(win).catch((err) => fail(err && err.stack ? err.stack : String(err)));
  });
});

async function run(win) {
  // 1. Boot: handle in the page, token on the wire.
  await waitFor('bridge', async () => ({ ok: await js(win, `Boolean(window.electronAPI && window.electronAPI.secureToken)`) }));
  const handle = await js(win, `window.electronAPI.secureToken.get()`);
  expect(HANDLE_RE.test(String(handle)), 'the page reads a handle', handle);
  const leak = await js(win, `JSON.stringify(Object.assign({}, localStorage)).includes(${JSON.stringify(TOKEN.split('.')[1])})`);
  expect(leak === false, 'the token is not in localStorage either');
  await waitFor('boot /auth/me with the token', async () => ({ ok: seen.some((s) => s.path === '/auth/me' && s.auth === `Bearer ${TOKEN}`) }));
  log('ok', 'boot /auth/me reached the server with the real token');

  // 2. The app's own socket.
  const sock = await waitFor('app socket handshake', async () => {
    const s = sockets.find((x) => x.dh === handle);
    return s ? { ok: true, s } : null;
  }, 40000);
  expect(sock.s.auth === `Bearer ${TOKEN}`, 'socket handshake carries the real token in Authorization', sock.s);
  expect(sock.s.token === handle && sock.s.host === 'des-call.onrender.com', 'the page itself only sent the handle, to Render (no edge hub)', sock.s);

  // 3. Page requests.
  let r = await probe(win, { origin: 'https://pc.descall.com', auth: `Bearer ${handle}`, tag: 'pc' });
  expect(r.host === 'pc.descall.com' && r.auth === `Bearer ${TOKEN}`, 'PC node origin is signed', r);
  r = await probe(win, { auth: `Bearer dsh1.${'Q'.repeat(43)}`, tag: 'forged' });
  expect(r.auth === null, 'a forged handle is stripped', r);

  // 4. Stolen handle used elsewhere.
  const stray = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, sandbox: true } });
  await stray.loadURL('data:text/html,<p>stray</p>');
  r = await probe(stray, { auth: `Bearer ${handle}`, tag: 'data' });
  expect(r.auth === null, 'data: page: stolen handle stripped', r);
  await stray.loadURL(`https://evil.example:${port}/`);
  r = await probe(stray, { auth: `Bearer ${handle}`, tag: 'foreign' });
  expect(r.auth === null, 'foreign https page: stolen handle stripped', r);
  stray.destroy();

  // 5. Admin window: same session, same handle, signed requests.
  const created = new Promise((resolve) => app.once('browser-window-created', (_e, w) => resolve(w)));
  await js(win, `window.open('/admin/panel', 'descall-admin-panel'); true`);
  const adminWin = await Promise.race([created, sleep(10000).then(() => null)]);
  expect(Boolean(adminWin), 'admin window opened');
  await waitFor('admin bridge', async () => ({ ok: await js(adminWin, `Boolean(window.electronAPI && window.electronAPI.secureToken)`) }), 20000);
  expect((await js(adminWin, `window.electronAPI.secureToken.get()`)) === handle, 'admin window reads the same handle');
  r = await probe(adminWin, { auth: `Bearer ${handle}`, tag: 'admin' });
  expect(r.auth === `Bearer ${TOKEN}`, 'admin window requests are signed', r);
  adminWin.destroy();

  // 6. No way back to the token once the hook worked.
  expect((await js(win, `window.electronAPI.secureToken.reportUnresolved()`)) === false, 'reportUnresolved refused after the hook resolved requests');
  expect(!fs.existsSync(path.join(userData, 'token-isolation.json')), 'isolation stays on');

  // 7. New sign-in, then sign-out.
  expect((await js(win, `window.electronAPI.secureToken.set(${JSON.stringify(TOKEN2)})`)) === true, 'new token stored');
  const handle2 = await js(win, `window.electronAPI.secureToken.get()`);
  expect(HANDLE_RE.test(String(handle2)) && handle2 !== handle, 'new sign-in, new handle', handle2);
  r = await probe(win, { auth: `Bearer ${handle2}`, tag: 'new' });
  expect(r.auth === `Bearer ${TOKEN2}`, 'new handle signs with the new token', r);
  expect((await js(win, `window.electronAPI.secureToken.clear()`)) === true, 'signed out');
  expect((await js(win, `window.electronAPI.secureToken.get()`)) === null, 'no handle after sign-out');
  r = await probe(win, { auth: `Bearer ${handle2}`, tag: 'grace' });
  expect(r.auth === `Bearer ${TOKEN2}`, 'logout keepalive right after the sign-out is still signed', r);

  // 8. Never a handle on the wire.
  const handleSeen = seen.filter((s) => /dsh1a?\./.test(String(s.auth || ''))).concat(sockets.filter((s) => /dsh1a?\./.test(String(s.auth || ''))));
  expect(handleSeen.length === 0, 'the server never received a handle as a credential', handleSeen);
  const tokenToForeign = seen.filter((s) => s.host === 'evil.example' && s.auth);
  expect(tokenToForeign.length === 0, 'nothing was sent to the foreign host with credentials', tokenToForeign);

  console.log('[e2e-token] OK');
  setTimeout(() => app.exit(0), 200);
}

server.listen(0, '127.0.0.1', () => {
  port = server.address().port;
  app.commandLine.appendSwitch('host-resolver-rules', [
    `MAP des-call.onrender.com 127.0.0.1:${port}`,
    `MAP pc.descall.com 127.0.0.1:${port}`,
    `MAP evil.example 127.0.0.1:${port}`,
    'MAP * ~NOTFOUND',
  ].join(', '));
  require('../main.cjs');
});
