# Game priority and no updates while gaming (Dec 2026)

## 1. Activity: a game always wins

Root causes (before):
- `useActivity` `resolveActivity` took the first game in scanner order (Electron: tasklist order, Tauri: alphabetical), so with two candidates the winner was arbitrary, and nothing knew which window was in front or which process started last.
- Many Unreal games run as `<Game>-Win64-Shipping.exe`, which is not in the process database (and some titles may never be listed by name), so the game was not recognised and the next known app (music, browser, editor) won.
- Launcher entries typed `game` in the database (`minecraftlauncher.exe`, `arma3launcher.exe`, `ffxivlauncher.exe`, `black desert launcher.exe`, `albion online launcher.exe`) could beat the real game.

Now (`src/lib/activityPick.js`, pure, selftest `src/lib/activityPick.selftest.mjs`):
- Type order stays TYPE_PRIORITY (game first). Within one type: the foreground process, then the activity already shown (no flapping), then the most recently started process.
- Generic rule: `<stem>-(Win64|WinGDK|Win32)-Shipping.exe` is a game; it uses the database entry of `<stem>.exe` when there is one, otherwise the name comes from the process itself (never from our own copy).
- A database "game" whose exe name says launcher is demoted to launcher. Descall's own processes, crash reporters and CEF helpers are never an activity.
- Scanners: `scanProcessDetails()` (Electron `scan-processes {detail:true}`, Tauri `processes_scan {detail:true}`) returns `{ names (newest first), foreground }`; older shells fall back to `scanProcesses()`.
- `setGameBusy(busy, exes)` also passes the running game exes (max 16), which the shells keep in `known-games.json` (max 200) so they can recognise those games themselves at the next cold start.

## 2. No update download or install while a game runs

Root causes (before):
- Electron `autoUpdater.autoDownload = true`: every check (5 min interval, blur, minimize, splash gate) downloaded at once, game or not; only the install waited.
- Electron splash gate and the Tauri cold-start gate (`deferral::decide`) returned "install (prelaunch)" before looking at `gaming`.
- At a cold start the shell had no game knowledge of its own (the page had not scanned yet).
- The Electron to Tauri migration bridge downloads were not stopped when a game started.

Now:
- Electron (`electron/updateDeferral.cjs` `decideUpdateDownload` / `decidePrelaunchGate`, `main.cjs` `beginUpdateDownload`): `autoDownload = false`; a download starts only when no game runs (page report, Windows full-screen probe, or main's own process scan against the Unreal rule, anti-cheat services and known-games.json) and 2 minutes after the last game; a running download is cancelled (CancellationToken) when a game starts, and retried every 60 s. The splash gate skips (opens the app at once) when a game already runs. A user check from Settings still downloads; a locked session and explicit Restart / Update still install.
- Tauri (`descall_shell::deferral::gate_after_gaming`, `descall_shell::game_procs`, `commands/updates.rs` `shell_sees_game`): gaming is checked before prelaunch in `decide`; a game closes the cold-start gate; the shell's own Toolhelp scan (cached 5 s) counts as gaming.
- Migration bridge: `isQuietMoment` is async and refreshes the full-screen probe; `watchGaming` aborts the artifact downloads when a game starts (the attempt answers `wait`).

## Needs a real Windows check
- Electron tasklist order is assumed to be roughly start order (newest last); Tauri uses GetProcessTimes, which can fail on protected / anti-cheat processes (those sort last).
- Foreground detection while a game runs in exclusive full screen.
- electron-updater cancel during a real download (no error toast, resumes later).
- EasyAntiCheat / BattlEye service lifetime (they can outlive the game by a little).
- Name shown for an unknown Unreal game (from the exe stem).
