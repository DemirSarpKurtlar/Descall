# UI shots: before / after screenshots

Workflow: `.github/workflows/ui-shots.yml`. Script: `frontend/e2e/shots/capture.e2e.cjs`.

The harness (workflow, script, e2e mock backend) always comes from the commit that triggered
the run. The **app** that gets photographed is built from another ref, so the same harness
photographs `main` (before) and a fix branch (after). Runs on GitHub Actions (Ubuntu, real
Chrome 15x via playwright-core, no browser download). Nothing in the run fails because of a
scene: a scene that cannot reach its state saves what it sees and writes a note.

## Which app ref

- Push to any branch named `shots/**`: the first non-comment line of
  `frontend/e2e/shots/ref.txt` in that commit (branch, tag or full 40-character SHA; a short
  SHA does not work). Empty or missing file = `main`.
  An optional line `scenes=signup-phone,chat-phone-keyboard` limits the scenes.
- `workflow_dispatch` with inputs `ref` and `scenes` (only once the workflow file is on
  `main`).

## Capture "after" for a branch (copy-paste)

Replace `claude/FIX-BRANCH` with the branch to photograph and `NAME` with a short label.

```bash
cd /path/to/Descall            # any clone; nothing here touches main
git fetch origin claude/shots claude/FIX-BRANCH
git switch -c shots/after-NAME origin/claude/shots    # the harness (or origin/main once merged)
printf '%s\n' 'claude/FIX-BRANCH' > frontend/e2e/shots/ref.txt
# optional, fewer scenes:  printf 'scenes=%s\n' 'signup-phone,apple-link-dialog-phone' >> frontend/e2e/shots/ref.txt
git commit -am "shots: after claude/FIX-BRANCH"
git push -u origin shots/after-NAME
```

Wait for the run and fetch the artifact:

```bash
R=DemirSarpKurtlar/Descall
B=shots/after-NAME
gh api "repos/$R/actions/runs?branch=$B&per_page=1" --jq '.workflow_runs[0] | "\(.id) \(.status) \(.conclusion) \(.html_url)"'
RUN=<id from above>                # poll until status = completed (about 6-8 minutes)
gh api "repos/$R/actions/runs/$RUN/artifacts" --jq '.artifacts[] | "\(.id) \(.name) \(.size_in_bytes)"'
ART=<artifact id>
mkdir -p /mnt/project-files/descall-report/fixes/after/NAME
gh api "repos/$R/actions/artifacts/$ART/zip" > /tmp/shots.zip
unzip -o /tmp/shots.zip -d /mnt/project-files/descall-report/fixes/after/NAME
```

The artifact download redirects to `*.blob.core.windows.net` (GitHub's artifact storage). If
that host is not reachable from where you run `gh`, download the zip from the run page in a
browser (Summary > Artifacts). Even without the zip, the run log's "Capture" step prints
`INDEX.md`: every file with a one-line description and its on-screen facts (overlays with
their buttons and boxes, headings, focus, watched elements), so a scene can be checked from
the log alone:

```bash
JOB=$(gh api repos/$R/actions/runs/$RUN/jobs --jq '.jobs[0].id')
gh api repos/$R/actions/jobs/$JOB/logs | sed -n '/# UI shots/,/Run command -v ffmpeg/p' | cut -c30-
```

Another "before": the same with `main` (or a full SHA) in `ref.txt` on a `shots/before-...`
branch. Run locally (needs a Chrome):

```bash
cd frontend
VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
node e2e/shots/capture.e2e.cjs --dist=dist-e2e --out=/tmp/ui-shots [--scenes=signup-phone]
```

Delete `shots/*` branches when done (`git push origin --delete shots/after-NAME`).

## What is in the artifact (`ui-shots-<ref>[-<sha7>]`)

Phone = iPhone app emulation (Capacitor iOS stub, iOS 26 app UA, touch, safe areas 59/34),
393 x 852 at 3x. Desktop = 1440 x 900. Keyboard = simulated (`__descallNativeKeyboard` +
viewport shrink, as `iosKeyboardLayout.e2e.cjs`); `*-keyboard-open.png` draws a grey block
where the keys would be, `*-viewport.png` is the web view alone.

| Scene | Files |
| --- | --- |
| signup-phone | `0-start`, `1-top`, `2-bottom` (terms box, "sıfır tolerans" note, Hesabı aç), `3-bottom-terms-ticked`, `4-passwordless-tab`, `5-passwordless-bottom`, `6-passwordless-full` |
| apple-link-dialog-phone | `1-row` (Apple Bağla), `2-dialog` (İptal / Devam), `3-dialog-keyboard`, `4-dialog-filled` |
| server-menu-desktop | `1-list`, `2-menu` (right-click, 3rd row), `3-menu-low` (lowest row) |
| server-menu-phone | `1-list`, `2-longpress-holding` (menu while the finger is down), `3-after-release` (touchend), `4-after-release-no-click` (touchcancel; only when 3 shows no menu) |
| chat-phone-keyboard | `1-rest`, `2-keyboard-open`, `2b-keyboard-open-viewport`, `3-keyboard-closed` |
| admin-agent-phone | `1-rest`, `2-keyboard-open`, `2b-keyboard-open-viewport`, `3-keyboard-closed` |
| chat-transition-phone | `seq-open-01..12`, `seq-back-01..12` (60 ms apart, from a CDP screencast), `strip-open`, `strip-back` (filmstrips), `anim-open.gif`, `anim-back.gif` (half speed) |
| desktop-chat, phone-chat-list | plain shots for README use |

Plus `INDEX.md` (descriptions + facts) and `manifest.json` (ref, SHA, Chrome version, notes).
