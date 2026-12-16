# Story editor, draft A "Sağ ray": build plan

Owner pick (15 Dec 2026): draft A of `docs/design/story-editor/` (branch `claude/story-editor-drafts`,
`edrafts.js` A, screens `shots/A-*.png`). Built on top of the in-app stories (`../in-app-stories/BUILD_SPEC.md`)
and the story fixes (movable text, `canvasDrag.js`).

## Data model (additive, inside `stories.body`)

Every kind (photo, video, text, streak, badge, now) may carry:

- `body.layers`: ordered array (first = bottom), at most 20 layers. Common fields
  `{ id, type, x, y, scale, rotation }`: centre `x`, `y` 0..1 of the story, `scale` 0.3..4,
  `rotation` -180..180.
  - `text`: `text` (1..120), `font` (`bold | clean | type | serif | neon | round` = Kalın, Sade,
    Daktilo, Klasik, Neon, Yumuşak), `color` (`#rrggbb`, palette or eyedropper), `bg`
    (`none | solid | soft` = Yok, Dolu, Yarı saydam), `align` (`left | center | right`), `size`
    (font size, 3..16 % of the story width).
  - `sticker`: `kind` + its fields, `style` (`color | white | dark`) where the draft shows it:
    `mention { userId, name }` (server: accepted friend who can see the story, name from the
    database), `question { prompt }`, `poll { question, options: [a, b] }`, `slider { question, icon }`,
    `countdown { title, endsAt }`, `voice { title, at }`, `now { act: "music" | "game", title, subtitle }` (`act`, not `type`, which is the layer type; server snapshot
    of the live activity), `streak { peerId }` (server snapshot: count, peer), `badge { badgeId }` (server
    snapshot), `clock {}` / `date {}` (drawn from the story's createdAt), `word { text, color }`,
    `deco { icon, color }` (Phosphor icons, list in `layers.js`).
  - `draw`: one drawing layer, `strokes: [{ brush: pen | marker | neon | eraser, color, size, pts }]`,
    `pts` = flat `[x, y, ...]` integers 0..1000 of the story (y scaled by 16/9 when drawn); at most
    80 strokes and 4000 points (the client decimates while drawing). Eraser strokes only erase the
    drawing (SVG mask), never the photo or the other layers.
- `body.media` (photo / video only): `{ filter (normal | sunset | cool | warm | bw | fade | vivid),
  intensity 0..100, adjust { brightness, contrast, saturation, warmth -100..100, vignette 0..100 },
  crop { zoom 1..4, x, y -1..1 (pan), rot 0 | 90 | 180 | 270, angle -45..45, mirror }, fit (fill | fit),
  bg ("blur" | #rrggbb) }`. Drawn with CSS filters / transforms over the original file (video too), so
  nothing is flattened on the server.
- Text stories keep `body.text` (first text layer, so older apps still show something) and `body.bg`.
  Photo / video stories with a text layer also get a server-made `body.caption` from the first text
  layer for older apps; new apps draw `layers` and skip `caption` when `layers` is there.
- Old stories (caption, `body.pos`, no layers) render exactly as before.

Limits: the server normalises every field (unknown keys dropped), caps the JSON at 48 KB (`413
too_complex`), the route's meta field at 64 KB. The migration widens the `stories.body` size check
from 8 KB to 64 KB; before it a large body answers `413 too_complex`.

## Interactive stickers

`story_sticker_responses (story_id, sticker_id, user_id, kind, choice, value, text, created_at,
updated_at)`, one row per person and sticker (`20261216a_story_stickers.sql`, service role only, RLS
on). Routes (`routes/stories.js`):

- `POST /api/stories/:id/stickers/:stickerId` `{ choice | value | text | join }`: poll (0 / 1, one vote,
  can change), slider (0..100), question (1..200 characters, one answer, can change), voice (join).
  Only people who can see the story (friends, the 404 rule), never the owner.
- `GET /api/stories/:id/stickers`: a viewer gets the totals of polls / sliders / joins (poll % only
  after their own vote) and their own answers; the owner gets totals plus the people (votes, slider
  values, answers, joins) for the Görenler sheet.
- Socket `story:sticker { storyId }` to the owner.

Mentions: on create, every mentioned friend (who can see the story) gets an in-app + push notice
(`story_mention`), once per story. Non-friends are dropped on the server.

## Files

- Pure: `frontend/src/lib/stories/layers.js` (+ selftest): limits, defaults, palettes, fonts, filters,
  normalise, snap math (centre guides, 0° angle, Shift 15°), hit test, trash zone, stroke decimation,
  undo / redo history, filter CSS, crop transform, payload size, legacy fallbacks.
- Render: `components/stories/layers/StoryLayers.jsx` (+ `StickerArt.jsx`, `DrawLayer.jsx`) used by the
  viewer, its side cards, the composer canvas and Önizle, so the preview is what friends see.
- Composer: `StoryComposer.jsx` (shell: header with undo / redo, canvas, right rail, right card, mode
  strip, audience + Paylaş; phone: camera, overlay rail, full-screen text / sticker / draw / crop
  modes), `components/stories/editor/*` (canvas editing, text, stickers, draw, filter / crop, quick
  start, share check).
- Viewer: `StoryViewer.jsx` draws layers above the tap layer so poll / slider / question / voice /
  countdown work; owner results in `StoryViewersSheet.jsx`.
- Server: `backend/lib/stories/layers.js` (normalise), `model.js`, `index.js` (snapshots, mentions,
  responses), `store.js`, `notify.js` (`onMention`), `routes/stories.js`.
- Strings `stoe.*` (`i18n/locales/stoe.<locale>.js`, 7 locales), styles `styles/story-editor.css`
  (`ste-`).

## Phases

1. Foundation: layers model (client + server), render component, backend normalise + migration +
   routes + API client.
2. Composer A: shell, rail, quick start, drop / paste, text tool (multi layer, handles, guides, trash,
   undo / redo, shortcuts), stickers, draw, filter, crop, preview, save.
3. Viewer: layers, interactive stickers, owner results, entry points (panel +, own viewer Yeni hikâye).
4. Tests: selftests, backend integration, render selftest, e2e updates; AGENTS.md entry.
