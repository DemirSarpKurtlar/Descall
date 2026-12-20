# Sign-up drop: what happened (investigation, 20 Dec 2026)

Scope: why sign-ups fell from "30-40 a day" and whether Google shows Descall less.
This was an investigation only: no code was changed. All figures are aggregate counts
(no personal data). Days are Europe/Istanbul days. Admin accounts are excluded.

Sources: Supabase (`users`, `analytics_events`, `analytics_visitor_days`, `signup_attempts`,
`user_active_days`, `system_boots`), the admin API (`/api/admin/signup-stats`), Render logs
(`[signup-fail]`), `git log origin/main`, and live curl checks of descall.com.

## Short answer

1. **Nothing in the sign-up flow broke.** People who reach the site sign up at the same rate
   as before, and people who start the form finish it at the same rate (or better).
2. **The drop is at the top: half as many new people reach Descall.** New visitors from
   Turkey fell from ~64 a day to ~35 a day. Google *and* direct traffic fell by the same
   share (-44 % and -46 %).
3. **"30-40 a day" was a 3-week surge, not the normal level.** From 16 Nov to 6 Dec there
   were 32.6 sign-ups a day. Before it (1-15 Nov) there were 18.9 a day. After it (7-19 Dec)
   there were 16.9 a day, so the level is back to where it was before the surge. The last
   week is lower still, ~12 a day for 14-19 Dec.
4. **The site has no technical SEO fault today.** All 222 sitemap URLs return 200, are
   indexable and point to themselves as canonical. No page sends noindex and no redirect
   is broken. A noindex or redirect bug does not explain the Google drop.
5. **Google traffic did fall.** New Google-organic visitors went 28/day, then 16/day, then
   7-12/day in the last days. The 15 Dec rewrite of the top Turkish landing titles may be
   pushing it down further. This can only be confirmed with Search Console data, and the
   Search Console sync table (`seo_search_console_daily`) is **empty**: the sync was never
   set up.

## 1. Daily sign-ups

Note: the `users` table only has 1,484 accounts since 18 Apr 2026. Weeks before
mid-October have very few rows, so the 120-day view is shown weekly. `signup_platform`
is filled only from 5 Nov.

### Weekly, last 120 days (week starting Monday)

| Week | Total | web | electron | tauri | ios | google | apple | email |
|---|---|---|---|---|---|---|---|---|
| 17 Aug | 20 | - | - | - | - | 12 | 0 | 8 |
| 24 Aug | 14 | - | - | - | - | 8 | 0 | 6 |
| 31 Aug | 5 | - | - | - | - | 1 | 0 | 4 |
| 7 Sep | 4 | - | - | - | - | 0 | 0 | 4 |
| 14 Sep | 4 | - | - | - | - | 1 | 0 | 3 |
| 21 Sep | 3 | - | - | - | - | 1 | 0 | 2 |
| 28 Sep | 14 | - | - | - | - | 4 | 0 | 10 |
| 5 Oct | 25 | - | - | - | - | 6 | 1 | 18 |
| 12 Oct | 12 | - | - | - | - | 2 | 1 | 9 |
| 19 Oct | 58 | - | - | - | - | 9 | 6 | 43 |
| 26 Oct | 93 | - | - | - | - | 8 | 6 | 79 |
| 2 Nov | 133 | 49 | 23 | 0 | 0 | 27 | 23 | 83 |
| 9 Nov | 134 | 83 | 45 | 0 | 6 | 46 | 14 | 74 |
| **16 Nov** | **232** | 144 | 62 | 0 | 24 | 94 | 14 | 124 |
| **23 Nov** | **231** | 135 | 69 | 0 | 25 | 97 | 14 | 120 |
| **30 Nov** | **221** | 129 | 77 | 0 | 13 | 95 | 9 | 117 |
| 7 Dec | 139 | 76 | 38 | 5 | 16 | 55 | 15 | 69 |
| 14 Dec (to 20 Dec, 20th partial) | 90 | 46 | 3 | 32 | 9 | 33 | 6 | 51 |

No Android sign-ups at all: there is still no signed APK.

### Daily, 1 Nov - 20 Dec

Totals: 1 Nov 16, 2 Nov 20, 3 Nov 21, 4 Nov 20, 5 Nov 8, 6 Nov 17, 7 Nov 29, 8 Nov 18, 9 Nov 9,
10 Nov 23, 11 Nov 20, 12 Nov 13, 13 Nov 32, 14 Nov 20, 15 Nov 17, **16 Nov 42, 17 Nov 65**,
18 Nov 25, 19 Nov 30, 20 Nov 9, 21 Nov 14, 22 Nov 47, 23 Nov 48, 24 Nov 34, 25 Nov 15,
26 Nov 25, 27 Nov 28, 28 Nov 40, 29 Nov 41, 30 Nov 30, 1 Dec 31, 2 Dec 26, 3 Dec 28,
4 Dec 27, 5 Dec 45, 6 Dec 34, **7 Dec 18**, 8 Dec 16, 9 Dec 10, 10 Dec 20, 11 Dec 26,
12 Dec 22, 13 Dec 27, 14 Dec 17, 15 Dec 14, 16 Dec 5, 17 Dec 29, 18 Dec 11, 19 Dec 5,
20 Dec 9 (partial).

**The step is Sunday 6 Dec to Monday 7 Dec** (34 to 18). After it, weekends no longer
spike: Saturday/Sunday were 47/48, 40/41 and 45/34 in the surge, then 22/27 and 5/9.

### Per segment, sign-ups per day

A = 1-15 Nov, B = 16 Nov - 6 Dec (the surge), C = 7-19 Dec.

| Segment | A | B | C | C vs B |
|---|---|---|---|---|
| **Total** | 18.9 | 32.6 | 16.9 | **-48 %** |
| web | 8.8 | 19.4 | 9.3 | -52 % |
| electron + tauri | 4.5 | 9.9 | 5.4 | -45 % (Tauri replaced Electron from 13 Dec) |
| ios | 0.4 | 3.0 | 1.9 | -35 % |
| method email | 11.3 | 17.1 | 8.5 | -50 % |
| method google | 5.0 | 13.6 | 6.7 | -51 % |
| method apple | 2.5 | 1.8 | 1.6 | -8 % |
| source search / Google | 4.1 | 10.4 | 5.1 | -51 % |
| source app_direct (no referrer in an app) | 4.9 | 13.1 | 7.4 | -44 % |
| source invite | 1.1 | 3.4 | 2.2 | -36 % |
| source direct (web) | 3.0 | 3.0 | 0.8 | -75 % |
| source search / AI assistant | 0.5 | 1.1 | 0.5 | -58 % |
| source search / Bing | 0.0 | 0.4 | 0.5 | flat |

The fall is spread evenly across platforms, methods and sources. A broken page or a
broken flow would show up in one segment only, so this pattern points to fewer people
arriving.

Google sign-ups by landing page, per day (B vs C): `/tr` 6.1 vs 2.9,
`/tr/turk-sohbet-uygulamasi` 1.8 vs 0.6, `/tr/discord-alternatifi` 1.2 vs 0.3,
`/tr/download` 0.3 vs 0.1. Every Turkish entry page fell. `/tr` is mostly people
searching for "descall" by name, so name searches halved as well.

"How did you hear about us" answers: in B, Google 32 of 130 (25 %); in C, Google 5 of 39
(13 %). The AI assistant answers fell from 23 to 3.

## 2. Funnel

| | B (16 Nov - 6 Dec, 21 d) | C (7-19 Dec, 13 d) |
|---|---|---|
| New visitors from Turkey (first day seen), per day | 63.8 | 34.6 (-46 %) |
| of those, Google organic, per day | 28.4 | 15.9 (-44 %) |
| of those, direct, per day | 25.8 | 13.9 (-46 %) |
| Sign-ups per new visitor from Turkey | 0.52 | 0.49 (stable) |
| `signup_started`, per day | 38.6 | 19.3 |
| `signup_completed` / `signup_started` | 83 % | 88 % (better) |
| `signup_attempts` failed (validation + conflict) | 134 | 15 |
| `[signup-fail]` log lines | (logger added later) | 14 in 13-20 Dec, all ordinary client checks (breached password, terms box, date of birth), `dbWriteFailed=0` |

New visitors from Turkey per day (Google | direct):
- 1-15 Nov: about 35 (14 | 14).
- 16-17 Nov: 88 and 107.
- Rest of the surge: 50-95.
- 7 Dec: 45 (24 | 17).
- 8-9 Dec: 27 and 18.
- 10-14 Dec: 32-55.
- 15-19 Dec: 25-35, with Google only 7-16.
- 20 Dec: 12 (partial day).

All visitors in `analytics_visitor_days` include large desktop "direct" bursts of
2,000-4,700 a day from abroad, which are bots. Those are left out above by counting
visitors from Turkey only.

**Verdict on the funnel:** the drop is at the top. Fewer new people visit; once they visit,
they convert as before. The sign-up form, the adaptive card and Google / Apple sign-in are
not the cause.

## 3. Changes around the dates

| Date | Commit | What | Effect |
|---|---|---|---|
| 13 Nov | 87d7b457 "SEO round 6" | 8 new Turkish landing pages (keyword map 13 Nov) | the surge starts 3 days later |
| 16 Nov | 366e3d11 / 885d197e | SEO audit: merged pages 301, titles at most 60, `/tr/turk-discord` 301; Market 2.0 launch (3.9.0) | **surge starts 16-17 Nov** (new TR visitors 88, 107; sign-ups 42, 65) |
| 27 Nov | adc0c658 | public server pages, `sitemap-servers.xml` (1 URL today) | none visible |
| 5 Dec | `system_boots` | backend down ~10 h, about 01:50 to 11:56 | Saturday still had 45 sign-ups |
| 6 Dec | af255dd8 (4.3.0) | 30 lines of `index.html` (inline script), 9 backend deploys that day | none on the site; HTML checked live |
| 7-8 Dec | 8a029289 / 71772941 | help center: `/support`, `/help`, `/yardim` 301 to support.descall.com; `_worker.js` support host | marketing routes unchanged; all sitemap URLs 200 today |
| 7-10 Dec | - | sign-ups 18/16/10/20; existing members active per day (joined more than 7 days ago) 43 then 18-19 | something outside sign-up also lowered activity those days |
| 11 Dec | d631f330 | DB load pass ("Supabase restart almost daily" before it) | - |
| 12 Dec | `system_boots` | backend down ~14 h overnight, about 01:00 to 15:22 | first sign-up of the day at 14:45 |
| 13 Dec | c21166a1 (4.5.0) | Tauri replaces Electron for new Windows installs | Electron and Tauri together ~5/day, same share as before |
| **15 Dec** | **3494a582** | **new titles and descriptions for the top Turkish landings and /download** | Google new visitors 7-16/day afterwards (were 20-29 on 10-14 Dec) |
| 20 Dec | d76206e7 | footer email form bot guard | after the period |

There were ~5-10 backend deploys a day through December. Each drops sockets, but none
shows in the sign-up gaps: the long gaps are overnight, as in November.

The 15 Dec title changes (from `seo/trMeta.js`):
- `/tr/discord-alternatifi`: "Türk Yapımı, Ücretsiz Discord Alternatifi (2026)" became
  "Yerli Discord Alternatifi: Ücretsiz, VPN'siz".
- `/tr/turk-sohbet-uygulamasi`: "Türk Sohbet Uygulaması: Türkiye'de Geliştirilen Descall"
  became "Türk Yapımı Discord Benzeri Sohbet Uygulaması".
- `/tr/sesli-sohbet-uygulamasi`: "...Arkadaşlarla Ücretsiz" became
  "Telefon ve PC'de Ücretsiz".
- `/tr/discord-acildi-mi`: the description now opens with "Kısa cevap: ... hayır".

The keyword map notes these pages ranked around position 4-6. When the main words of a
title change, ranking often swings for 1-3 weeks.

## 4. Live check of descall.com (20 Dec, with a Googlebot user agent)

- `/`, `/tr`, `/download`, `/features`, `/discord-alternative`, `/tr/discord-alternatifi`,
  `/faq`, `/compare/discord` and `/de` all give:
  - status 200 and no `x-robots-tag`;
  - `<meta name="robots" content="index,follow,...">`;
  - a self canonical, the right title and H1;
  - full prerendered text (77-97 KB).
- `robots.txt` (200) allows every marketing path, `/tr/` and the language folders, and
  lists `Sitemap: https://descall.com/sitemap.xml`. It blocks only app and API paths.
- `sitemap.xml` (200) lists 7 language sitemaps (lastmod 15 Dec) and `sitemap-servers.xml`
  (1 URL).
- **All 222 sitemap URLs: 200, no x-robots, meta robots index, self canonical. 0 problems.**
- All 73 internal links on `/`, `/tr`, `/tr/discord-alternatifi` and `/download` give 200.
- Redirects behave:
  - `http://`, `www.`, trailing slash and `/index.html` give one 301/308 to the canonical
    URL;
  - all 48 permanent redirects in `_worker.js` give 301.
- Only the app shell (`/app`, `/s/...`) sends `noindex, follow`, as intended. Unknown URLs
  get 404 + noindex (for example `/tr/indir`, which is not linked anywhere).
- Windows download: the 25 MB installer downloads.
- `/api/app/latest-release` answers `fallback: true` with
  `releases/latest/download/Descall-Setup.exe` (version 4.7.1). AGENTS.md says it should
  point at the desktop channel. This is a minor point and not the cause.

Nothing here would make Google drop the site.

## 5. Verdict, ranked

1. **The surge ended and the inflow went back to its earlier level.** Confidence: high.
   - Evidence: new visitors from Turkey 35/day, then 64/day (16 Nov - 6 Dec), then 35/day.
     Sign-ups 19, then 33, then 17 per day. The conversion rate is flat (0.52 vs 0.49), and
     the fall is equal across Google, direct, apps and invites.
   - The surge began on 16-17 Nov, right after the 13-16 Nov SEO round (8 new Turkish pages,
     merged URLs, new titles) and the Market 2.0 launch. New pages often get a short boost
     in Google that settles after 2-3 weeks, and name searches fall with it.
   - Fix: there is no bug to fix. Growth needs a lasting source: links from the Turkish
     "best Discord alternatives" lists named in `docs/seo/keyword-map-tr.md`, TikTok /
     YouTube clips (TikTok was 11 answers in B), invite rewards, and an Android APK
     (0 Android sign-ups).
2. **Google search traffic is still falling, and the 15 Dec title rewrite may be adding to
   it.** Confidence: medium; it needs Search Console to confirm.
   - Evidence: Google new visitors 28, then 16, then 7-12 per day on 15-19 Dec. All Turkish
     landings fell; the four top pages got new titles on 15 Dec.
   - Fixes:
     - Set up the Search Console sync (`docs/ops/search-console-sync.md`; the table is
       empty).
     - Compare clicks, impressions and position by query and page for 16 Nov - 6 Dec vs
       7-19 Dec, and before vs after 15 Dec.
     - If impressions or position for `/tr/discord-alternatifi`,
       `/tr/turk-sohbet-uygulamasi` or `/tr/sesli-sohbet-uygulamasi` fell after 15-17 Dec,
       put back their previous titles (commit 3494a582), which kept the query words
       "Ücretsiz Discord Alternatifi" and "Türk Sohbet Uygulaması".
     - Check Search Console for manual actions and the indexed page count.
3. **A drop in interest from outside, from the "Discord in Turkey" news cycle.** Confidence:
   low; not verified.
   - Evidence: name searches (`/tr`) and direct visits fell as much as category searches.
     Activity of existing members dipped on 7-10 Dec. December news covered whether Discord
     would reopen in Turkey ("Discord çöktü mü / erişim engeli kalktı mı", 14 Dec; the
     minister said it would probably reopen), but no lifting of the ban was confirmed.
   - Fix: keep `/tr/discord-acildi-mi` current. Put the date answer in the title only if
     that page's click rate improves.
4. **Backend outages.** Confidence: high that they happened, low that they caused the
   trend.
   - Evidence: ~10 h on 5 Dec and ~14 h on 12 Dec, both overnight (`system_boots`
     downtime 36,488 s and 51,567 s). They cost some sign-ups on those days but do not
     explain two weeks of lower inflow.
   - Fix: keep the DB load work going; the health watch digest is already in place.

Ruled out, with evidence:
- noindex, robots, sitemap, canonical or redirect errors (section 4);
- sign-up form failures (failures went down, completion went up, `[signup-fail]` is
  normal);
- the help center redirects (marketing routes untouched);
- the Tauri switch (same share of desktop sign-ups before and after).
