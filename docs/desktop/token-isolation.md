# Desktop session token isolation (Dec 2026)

Follow-up of the Electron trust boundary (AGENTS.md, Nov 2026): "move the JWT out of the
renderer; until then any script running in an app page can read the session token".

## Goal

In the desktop app, page scripts (the app's own bundle, and anything that manages to run in
an app page) can no longer read the long-lived session JWT. They hold an opaque *handle*.
The main process keeps the real token (already stored encrypted with safeStorage) and puts it
on the wire only for requests to the exact Descall API origins.

Out of scope: web, Android and iOS (iOS keeps its Keychain path, `src/lib/storage.js`
`hydrateSecureToken`). The Tauri app is unchanged for now (see "Tauri" below).

## What reads the token today (inventory, 4.4.9)

* `src/lib/storage.js` `getToken()` -> `electronAPI.secureToken.get()` (sendSync to main,
  which decrypts `auth-token.bin` on every call). 119 call sites in 66 files use it.
* Almost every one of them only builds `Authorization: Bearer <token>` for a request to
  `apiBase()` (Render `https://des-call.onrender.com` or the PC node `https://pc.descall.com`,
  `lib/nodeRouting.js` accepts nothing else): fetch, XHR (`lib/chatUpload.js` progress
  uploads), keepalive fetches (logout, analytics), `authedRequest` / `adminFetch`.
* Socket.IO (`src/socket.js`, admin panel window, `/world` in `src/world3d/net/worldSocket.js`):
  the token travels inside the Socket.IO `auth` payload (in-band, not a header). The Cloudflare
  edge hub (`wss://rt.descall.com`) takes it in the `jwt.<token>` WebSocket subprotocol.
* `src/lib/perf/rum.js` puts it in the beacon body (`tk`, sendBeacon cannot set headers).
* `src/premium/usePremium.js` hands it to main (`premium:entitlements`), used by main only as
  a fallback when `auth-token.bin` cannot be read.
* `src/components/admin/tokens/AdminTokens.jsx` `isTokenSession(getToken())` checks the
  `dsk_admin_` prefix of an admin-token session.
* Nothing in the renderer decodes the JWT, puts it in a URL (`?token=`), or gives it to an
  external browser (the passkey and support hand-offs use one-time codes).
* Mobile-only users of the raw token (APNs / FCM / CallKit / share extension / Android
  widgets) never run in the desktop app.
* Main itself (Descall+ `premium/index.cjs`, multi-account usernames, `migrationBridge.cjs`)
  reads the token files directly and calls the API with `net.fetch`; that stays as it is.

## Design (Electron)

### Handles

* `electron/tokenHandle.cjs` (pure, `tokenHandle.selftest.mjs`). A handle is
  `dsh1.<43 base64url chars>` (`dsh1a.` when the stored secret is an admin token, so
  `isTokenSession` still knows that session is limited). 256 random bits, made in main,
  never derived from the token, worthless outside this main process.
* One current handle per token file (the main session's `auth-token.bin`, and one per Descall+
  account partition). A new handle is made on every sign-in (`secure-token:set` with a new
  token), so code keyed by the token string (boot-diet friend hash) still sees "new login".
* `secure-token:get` returns the handle (never the JWT) when token isolation is on for the
  sender's session; `set` stores the JWT and answers `true` (the page then drops it);
  a handle passed to `set` is a no-op `true`; `clear` deletes the file and retires the handle.
* Main caches the decrypted token per file (re-read when the file's mtime / size changes or it
  disappears), so the sync `get` no longer decrypts on every call.

### Injection (`electron/tokenBroker.cjs`)

`session.webRequest.onBeforeSendHeaders` on the default session and on every account partition
(installed next to the `descall://` protocol handler, `registerAppProtocolOn`). The URL filter
lists only the API origins; inside, every request is checked again (`planRequestHeaders`):

1. The request origin must be exactly one of `https://des-call.onrender.com`,
   `https://pc.descall.com` or their `wss://` twins (parsed with `URL`, default ports,
   no credentials; never a substring or suffix test). Third-party requests are never touched.
2. `Authorization: Bearer <handle>`:
   * request initiated by an app page (`details.initiatorOrigin` is exactly `descall://app`,
     plus `http://localhost:5173` in a dev run; `appTrust.cjs`) and the handle belongs to the
     token file of this session -> replaced with `Bearer <jwt>`;
   * any other handle (unknown, from another account partition, initiated by a foreign frame
     or by main itself) -> the header is removed. The server never sees a handle while the
     hook runs.
3. No `Authorization` header, a request to `/socket.io/` initiated by an app page whose query
   has `dh=<handle of this session>` -> `Authorization: Bearer <jwt>` is added (the page cannot
   set headers on a WebSocket). The same goes for the polling transport: a header added in the
   hook does not turn a simple CORS request into a preflighted one (measured), so the polling
   requests stay exactly as before and the page needs no `extraHeaders`.
4. After a sign-out the cleared handle keeps resolving to the old token for 15 s
   (`RETIRE_GRACE_MS`): the logout keepalive request and the push-token DELETEs that are still
   in flight when `clearToken()` runs go out signed. Older handles of a file that was signed in
   again (username change mints a new JWT for the same session) map to the current token.
5. A real JWT in the header (raw fallback mode, main-process `net.fetch`) is left alone.

Measured in Electron 45 (scratch harness, then `electron/e2e/tokenIsolation.e2e.cjs`): the hook
sees and can rewrite fetch, XHR, dedicated-worker fetch and WebSocket handshakes, with
`initiatorOrigin = descall://app`; CORS preflights are unchanged (the page already sends an
`Authorization` header). Rewriting `Sec-WebSocket-Protocol` does NOT take effect (Chromium adds
that header after the hook), so the edge hub cannot get the token that way: in handle mode the
app connects to Render / the PC node directly (`src/socket.js` skips `edgeUrl`).

### Server (frontend/backend)

* `lib/desktopTokenHandle.js`: the same handle shape.
* `middleware/socketAuth.js`: `auth.token` that is a handle is replaced by the bearer of the
  handshake `Authorization` header before anything else runs (admin tokens included), so the
  rest of the code sees the real token exactly as before. No header: `Desktop session handle
  was not resolved.` (not an "Authentication failed" text, so the client does not sign out).
* `middleware/auth.js` `requireAuth`: a handle bearer answers 401
  `{ code: "DESKTOP_HANDLE_UNRESOLVED" }` (only reachable when main's hook did not run).
* Everything else is unchanged; the handle is not a credential the server accepts.

### Renderer (frontend/src)

* `lib/desktopTokenHandle.js`: `isTokenHandle`, `socketHandleOptions(token)` (`query.dh`),
  `isUnresolvedHandleError`, `reportUnresolvedHandle`.
* `socket.js` and `worldSocket.js` add the handle options and skip the edge hub for handles.
* `perf/rum.js` leaves `tk` out for a handle (desktop RUM rows become anonymous).
* `App.jsx` boot check: `DESKTOP_HANDLE_UNRESOLVED` + `reportUnresolvedHandle()` -> reload
  instead of `clearToken()`.
* `admin/tokens/tokenModel.js` `isTokenSession` accepts the `dsh1a.` handle.
* Every other call site keeps `Bearer ${getToken()}`: no change needed.

### Fallback: nobody is locked out

* Static: if the hook cannot be installed on a session, `get` returns the raw token for that
  session, exactly as before.
* Existing sessions: the stored `auth-token.bin` is not touched; the first `get` after the
  update returns a handle for it. The localStorage fallback (a sign-in the store refused) keeps
  working as before (raw).
* Dynamic: if the boot `/auth/me` answers `DESKTOP_HANDLE_UNRESOLVED`, the page calls
  `secureToken.reportUnresolved()` before it would sign out. Main switches the whole app to raw
  mode (every window and partition) only when its hook has not resolved a single app request for that token file in this run
  (so a script in the page cannot use the call to get the JWT back once the hook is known to
  work), records it in `userData/token-isolation.json` for this app version (the next update
  tries again), and the page reloads. Otherwise the page signs out as before.

### What this does not cover (residual risk)

* A script running in an app page can still make authenticated requests while the page is open
  (it can call the app's own fetch helpers). It can no longer take the token away and use it
  elsewhere or later.
* A fresh token is in the response body of sign-in / 2FA / Google / Apple / passkey / sign-up
  and username change once, before the page hands it to main and drops it. Closing that needs
  the server to return the token in a response header that main strips (onHeadersReceived) for
  requests main marks; not done here.
* The admin step-up token, LiveKit tokens and the one-time hand-off codes are short-lived and
  scoped; they stay in the page.

## Multi-account, admin windows, PC node

* Each Descall+ account partition gets its own hook, its own token file (`hostHooks.cjs`
  `tokenFileForSession`) and its own handles; a handle of one partition is stripped on another.
* Yönetici Paneli and Kayıt İstatistikleri run on the default session: they read the same handle
  as the main window and their requests are resolved the same way.
* Node routing (`/api/node/assign`) only ever moves a tab between the two trusted origins.

## Tauri

Unchanged in this round: `secureToken.get()` in `desktop/app/shim/electron-api-shim.js` still
answers the raw token (it already keeps it off `window.__DESCALL_BOOT__`). The equivalent would
be WebView2 `AddWebResourceRequestedFilterWithRequestSourceKinds` + `WebResourceRequested`
header rewriting through `webview2-com`, but WebView2 does not raise that event for WebSocket
handshakes (the socket would need short-lived socket tickets or polling only), worker requests
need the source-kind filter, and none of it can be exercised from the Linux CI / this container
(only `cargo check --target x86_64-pc-windows-gnu`). Shipping header rewriting that was never run
on WebView2 risks signing every Tauri user out, so it waits for a Windows test pass. The shim
answers `secureToken.reportUnresolved()` with `false` so the key sets stay identical.

## Tests

* `node electron/tokenHandle.selftest.mjs`: handle shape, origin filter (exact origins,
  look-alikes, credentials, ports, schemes), header plans (replace, strip, add for sockets,
  initiator gate, partition isolation, grace after sign-out, admin tokens), vault rotation,
  downgrade rule, origin list parity with `src/config/api.js`, `nodeOrigins.js` and the backend
  / renderer handle regexes.
* `node electron/tokenBroker.selftest.mjs`: the broker with a fake session / safeStorage
  (cache, raw fallback, persisted switch-off per version).
* `node backend/lib/desktopTokenHandle.selftest.cjs`: `requireAuth` and `socketAuth` with
  handles.
* `node src/lib/desktopTokenHandle.selftest.mjs`.
* Electron e2e (real main.cjs + built dist + local HTTPS / Socket.IO server mapped onto the API
  hosts): `xvfb-run -a npx electron electron/e2e/tokenIsolation.e2e.cjs --no-sandbox`.
