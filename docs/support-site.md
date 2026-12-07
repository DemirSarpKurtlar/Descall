# Help center (support.descall.com)

Approved design: `docs/design/support-site/draft-a.*` ("Taslak A · Gece camı"), plus a light / dark switch, previous / next article links and quick-fix chips on the home page. Built screens: `docs/design/support-site/built-*.png` (written by the e2e).

## Pieces

| Part | Where |
| --- | --- |
| Web app (own Vite entry, never in the app or marketing bundles) | `frontend/support.html`, `frontend/src/support/` (styles `support.css`, icons `icons.generated.js` from `scripts/gen-support-icons.mjs`, release notes `releaseNotes.mjs` built from `docs/release-notes/*.md`) |
| Site strings (7 locales) | `frontend/src/i18n/locales/sup.<locale>.js` |
| Hosting | `frontend/public/_worker.js` -> `frontend/public/support-site.js` (`isSupportHost` branch runs first) |
| API | `frontend/backend/routes/support.js` (`/api/support/*`), `backend/lib/helpCenter/` (model, markdown, store, status, session, mail, text) |
| Seed content (15 articles x 7 locales) | `frontend/backend/content/helpCenter/` -> `supabase/migrations/20261207b_help_center_seed.sql` |
| Admin section `helpCenter` | `frontend/src/components/admin/helpCenter/` (strings `hlpa.*`), `backend/routes/adminHelpCenter.js` |
| App side of sign-in | `frontend/src/lib/supportHandoff.js` (`/app/support-signin`) |

## Hosting (Cloudflare Pages, same project)

The worker answers every request whose host is `support.descall.com` before anything else:

- `/robots.txt` (support rules), `/sitemap.xml` (proxied from `GET /api/support/sitemap.xml`, articles with hreflang).
- Built assets are served as usual.
- `/` -> 302 to the language from Accept-Language; trailing slash / uppercase language -> 301.
- Pages get `support.html` with the head written per route (title, description, canonical, hreflang for the languages that exist, Open Graph) and, for articles, the article HTML (`GET /api/support/articles/:slug?view=0`, 2.5 s, edge cache) so crawlers see the text.
- Articles, categories, status and releases are indexed; search, request, requests, sign-in and unknown pages are `noindex, follow` (unknown pages 404).
- descall.com `/support`, `/help`, `/yardim` 301 to the help center (`_worker.js`, `_redirects`, `vercel.json`).

## Sign-in

- **Descall account:** "Sign in" opens `descall.com/app/support-signin?lang=<seg>`. The app (after its own sign-in if needed) asks `POST /api/support/handoff` for a 2-minute single-use code and sends the browser to `support.descall.com/<seg>/signin#code=<code>`. The code rides in the URL fragment (no server log, no Referer); the site trades it once for its own help-center token (`POST /api/support/session`), bound to that app session. The app JWT never leaves descall.com.
- **Guest:** e-mail -> 6-digit code (Turnstile, limits per IP and per e-mail) -> a guest token for that address. Replies go by e-mail and show under Taleplerim.
- Requests are `user_feedback` rows with `details.source = "support"`; signed-in people also see them in the app (Geri bildirimlerim, "Yardım merkezi" chip).

## Local development

```bash
cd frontend
npm run dev            # Vite on :5173
# separate shell: the backend on :3000 (see README)
```

Open `http://localhost:5173/__support/tr` (any language segment). The dev server maps `/__support/*` to `support.html`; the site keeps the prefix in its links.

- `VITE_SUPPORT_API_URL` points the site at another API (default: `http://localhost:3000` on localhost, production otherwise).
- `VITE_SUPPORT_SITE_URL=http://localhost:5173/__support` makes the app's sign-in handoff return to the local site (only localhost / 127.0.0.1 or `https://support.descall.com` are accepted).
- Backend env (optional): `SUPPORT_PUBLIC_URL` (links in e-mails and the sitemap), `SUPPORT_CODE_SECRET` (defaults to a key derived from `JWT_SECRET`), Turnstile `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` / `TURNSTILE_HOSTNAMES` / `TURNSTILE_ENFORCE`.

Before the migrations are applied the API answers `ready: false` (lists empty) and writes answer 503 `not_ready`.

## Tests

```bash
cd frontend
node src/support/support.selftest.mjs
node src/components/admin/helpCenter/helpCenter.selftest.mjs
node backend/lib/helpCenter/helpCenter.selftest.cjs
node backend/test/helpCenter.integration.test.cjs
node e2e/supportSite.e2e.cjs     # builds dist-support-e2e if missing; Playwright + Chromium
```

The e2e runs the real support routes on the fake Supabase with the seed, a stubbed Turnstile and mail, behind a local server that uses the same `handleSupport` as the Pages worker, and writes `docs/design/support-site/built-*.png` (desktop + phone, dark + light).

## Owner steps (not done by code)

1. Cloudflare Pages: add the custom domain `support.descall.com` to the existing Pages project (DNS CNAME to the project).
2. Turnstile: add `support.descall.com` to the widget's hostnames (or `TURNSTILE_HOSTNAMES`).
3. Apply `supabase/migrations/20261207a_help_center.sql`, then `20261207b_help_center_seed.sql`.
4. Grant the admin section "Yardım merkezi" (`helpCenter`, sensitive: owner only) to the people who edit articles.
