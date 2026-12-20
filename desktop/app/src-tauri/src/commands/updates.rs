//! electron-updater replacement: tauri-plugin-updater (minisign-verified) with the same
//! deferral rules as main.cjs + updateDeferral.cjs (descall_shell::deferral): download any
//! time except during a game (an automatic check waits until the game has been gone for
//! deferral::GAME_END_SETTLE_MS, a running download stops when one starts; 4.7.5); install only when no call, no typing / upload, and the user is away (post-call
//! grace elapsed, locked, idle 2 min, or 12 s in the background), or on an explicit
//! confirmed restart. Same page events: update:downloading, update:progress, update:ready,
//! update:installing, update:error, update:confirm-restart.

use std::sync::atomic::Ordering;
use std::sync::Mutex;
use std::time::Duration;

use descall_shell::deferral::{self, Action, Event};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_updater::UpdaterExt;

use crate::state::{self, now_ms, shell, to_main};

#[derive(Default)]
pub struct Updates {
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    deferral: deferral::State,
    version: Option<String>,
    staged: Option<(tauri_plugin_updater::Update, Vec<u8>)>,
    check_in_flight: bool,
    /// Version being downloaded right now (a check that finds one in flight reports it).
    downloading: Option<String>,
    install_started: bool,
    poll_running: bool,
    last_hold: Option<&'static str>,
    /// End of the cold-start gate (deferral::PRELAUNCH_CHECK_TIMEOUT_MS, extended for the
    /// download by deferral::prelaunch_found): an update staged before then installs at once,
    /// as main.cjs runPrelaunchUpdateGate did from the splash.
    prelaunch_until: Option<u64>,
    /// How this run started (None = shown): a gate install comes back the same way.
    start_mode: Option<descall_shell::launch::BackgroundMode>,
    /// Last check on blur / on minimize or hide (deferral::away_check_due).
    last_blur_check: Option<u64>,
    last_away_check: Option<u64>,
    /// Last moment a game / full-screen app was seen (deferral::download_hold).
    last_gaming_at: Option<u64>,
    /// Last hold reason logged, so a check every minute during a long game logs once.
    last_download_hold: Option<&'static str>,
}

/// The updater is usable only once a real minisign public key is configured.
pub fn configured<R: Runtime>(app: &AppHandle<R>) -> bool {
    let key = app.config().plugins.0.get("updater").and_then(|u| u.get("pubkey")).and_then(Value::as_str).unwrap_or("");
    !key.is_empty() && !key.starts_with("REPLACE")
}

fn enabled<R: Runtime>(app: &AppHandle<R>) -> bool {
    // A Microsoft Store install (MSIX) is updated by the Store; its folder is read only.
    !state::is_dev() && !crate::package::packaged() && configured(app)
}

pub fn is_ready<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.state::<Updates>().inner.lock().unwrap().deferral.update_ready
}

pub fn ready_version<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    let u = app.state::<Updates>();
    let i = u.inner.lock().unwrap();
    i.deferral.update_ready.then(|| i.version.clone()).flatten()
}

/// Busy with a live session: the page's flag or a visible voice overlay (isBusyWithLiveSession).
pub fn live_busy<R: Runtime>(app: &AppHandle<R>) -> bool {
    shell(app).voice_busy.load(Ordering::Acquire) || crate::commands::overlay::is_visible(app)
}

/// syncDeferralSignals, part 1: the current busy / presence readings. Never call it with the
/// Updates lock held: app_in_background asks the event loop (is_visible / is_minimized /
/// is_focused), and from any other thread that waits for the event loop, which takes the same
/// lock in voice_set_busy / activity_set_busy (typing in the composer) and the tray panel's
/// state. The install poll did exactly that every 5 s while an update was staged: the poll
/// waited for the event loop, the event loop waited for the lock, and the app froze ("not
/// responding", no panic, no crash file). descall_shell::deferral::Readings.
fn read_signals<R: Runtime>(app: &AppHandle<R>) -> deferral::Readings {
    deferral::Readings {
        voice_busy: live_busy(app),
        user_busy: shell(app).user_busy.load(Ordering::Acquire),
        app_in_background: state::app_in_background(app),
        system_idle_ms: crate::platform::system_idle_ms(),
        session_locked: crate::platform::session_locked(),
        // Folded in under the lock (fold_signals), from the gate kept in Inner.
        prelaunch: false,
        gaming: gaming_now(app),
    }
}

/// A game runs (the page's activity scan), Windows reports a full-screen app / game in front,
/// or the shell's own process scan sees one (shell_sees_game: before the page has scanned at a
/// cold start, and with every activity display switched off, when the page does not scan).
/// No event-loop call, so it is safe from any thread (the download watcher polls it).
fn gaming_now<R: Runtime>(app: &AppHandle<R>) -> bool {
    shell(app).game_busy.load(Ordering::Acquire) || crate::platform::fullscreen_app_in_front() || shell_sees_game(app)
}

/// Game exes the page reported before (known-games.json), read once.
fn known_games<R: Runtime>(app: &AppHandle<R>) -> Vec<String> {
    let sh = shell(app);
    let mut slot = sh.known_games.lock().unwrap();
    if slot.is_none() {
        let list = state::data_dir(app)
            .and_then(|d| std::fs::read_to_string(d.join(descall_shell::game_procs::KNOWN_GAMES_FILE)).ok())
            .map(|t| descall_shell::game_procs::parse_known(&t))
            .unwrap_or_default();
        *slot = Some(list);
    }
    slot.clone().unwrap_or_default()
}

/// The page saw these games running: remember them for the next cold start (written only when
/// a new name comes in, off the UI thread).
pub fn learn_games<R: Runtime>(app: &AppHandle<R>, exes: &[String]) {
    let before = known_games(app);
    if !descall_shell::game_procs::adds_new(&before, exes) {
        return;
    }
    let next = descall_shell::game_procs::merge_known(&before, exes);
    *shell(app).known_games.lock().unwrap() = Some(next.clone());
    // The fresh list counts at once for the shell's own scan.
    *shell(app).shell_game.lock().unwrap() = (0, false);
    let Some(dir) = state::data_dir(app) else { return };
    std::thread::spawn(move || {
        if let Err(e) = std::fs::write(dir.join(descall_shell::game_procs::KNOWN_GAMES_FILE), descall_shell::game_procs::serialize_known(&next)) {
            log::warn!("[updater] known games not saved: {e}");
        }
    });
}

/// A process list the page asked for (scanProcesses / scanProcessDetails): reuse it as the
/// shell's own game reading.
pub fn note_shell_scan<R: Runtime>(app: &AppHandle<R>, names: &[String]) {
    let known: std::collections::HashSet<String> = known_games(app).into_iter().collect();
    let found = descall_shell::game_procs::find_running_game(names, &known).is_some();
    *shell(app).shell_game.lock().unwrap() = (now_ms(), found);
}

/// The shell's own reading: one Toolhelp snapshot at most every game_procs::SHELL_SCAN_TTL_MS,
/// checked against the Unreal binary rule, anti-cheat services and known-games.json.
fn shell_sees_game<R: Runtime>(app: &AppHandle<R>) -> bool {
    let now = now_ms();
    {
        let (at, found) = *shell(app).shell_game.lock().unwrap();
        if at != 0 && now.saturating_sub(at) < descall_shell::game_procs::SHELL_SCAN_TTL_MS {
            return found;
        }
    }
    let known: std::collections::HashSet<String> = known_games(app).into_iter().collect();
    let found = descall_shell::game_procs::find_running_game(crate::platform::process_names(), &known);
    let seen = found.is_some();
    let sh = shell(app);
    let mut slot = sh.shell_game.lock().unwrap();
    if seen && !slot.1 {
        log::info!("[updater] game running (shell scan): {}", found.unwrap_or_default());
    }
    *slot = (now, seen);
    seen
}

/// The page just reported a game: an automatic download stops at the watcher's next tick and
/// the cold-start gate closes (deferral::gate_after_gaming).
pub fn note_game_started<R: Runtime>(app: &AppHandle<R>) {
    let u = app.state::<Updates>();
    let mut i = u.inner.lock().unwrap();
    i.last_gaming_at = Some(now_ms());
    if deferral::in_prelaunch(i.prelaunch_until, now_ms()) {
        log::info!("[updater] cold-start gate closed: a game is running");
    }
    i.prelaunch_until = deferral::gate_after_gaming(i.prelaunch_until, true);
}

/// Whether an automatic check / download has to wait for a game (deferral::download_hold), and
/// remembers when a game was last seen. `None` = go.
fn download_hold<R: Runtime>(app: &AppHandle<R>, user_asked: bool) -> Option<&'static str> {
    let gaming = gaming_now(app);
    let now = now_ms();
    let u = app.state::<Updates>();
    let mut i = u.inner.lock().unwrap();
    if gaming {
        i.last_gaming_at = Some(now);
        // A game at the cold start: no "install at once" gate (owner, 19 Dec 2026).
        i.prelaunch_until = deferral::gate_after_gaming(i.prelaunch_until, true);
    }
    deferral::download_hold(user_asked, gaming, i.last_gaming_at, now)
}

/// Resolves when a game shows up (polled every deferral::DOWNLOAD_GAME_WATCH_MS): stops an
/// automatic download that started just before the game (alt-tab into a launcher).
async fn game_started<R: Runtime>(app: AppHandle<R>) {
    loop {
        tokio::time::sleep(Duration::from_millis(deferral::DOWNLOAD_GAME_WATCH_MS)).await;
        if gaming_now(&app) {
            app.state::<Updates>().inner.lock().unwrap().last_gaming_at = Some(now_ms());
            return;
        }
    }
}

/// syncDeferralSignals, part 2: fold readings taken before the lock into the state.
fn fold_signals(inner: &mut Inner, r: deferral::Readings) {
    let now = now_ms();
    if r.gaming {
        inner.last_gaming_at = Some(now);
    }
    inner.prelaunch_until = deferral::gate_after_gaming(inner.prelaunch_until, r.gaming);
    let r = deferral::Readings { prelaunch: deferral::in_prelaunch(inner.prelaunch_until, now), ..r };
    inner.deferral = deferral::sync_readings(&inner.deferral, r, now);
}

/// voice:set-busy / activity:set-busy from the page.
pub fn note_busy<R: Runtime>(app: &AppHandle<R>) {
    let signals = read_signals(app);
    let ready = {
        let u = app.state::<Updates>();
        let mut i = u.inner.lock().unwrap();
        fold_signals(&mut i, signals);
        i.deferral.update_ready
    };
    if ready {
        evaluate(app, "busy-change");
    }
}

/// Page crash / reload: a call cannot survive it; post-call grace still applies.
pub fn reset_voice<R: Runtime>(app: &AppHandle<R>) {
    shell(app).voice_busy.store(false, Ordering::Release);
    shell(app).user_busy.store(false, Ordering::Release);
    let u = app.state::<Updates>();
    let mut i = u.inner.lock().unwrap();
    i.deferral = deferral::apply(&i.deferral, Event::ResetVoice, now_ms());
}

/// Install the staged update now. The plugin starts the NSIS installer (quiet: `/S /UPDATE /R`,
/// no setup window; tauri.conf.json plugins.updater.windows.installMode) and exits. A manual
/// install (the setup run without switches) keeps its full setup screen.
///
/// Electron's quitAndInstall / app.quit() closed the windows first, so every page ran its
/// pagehide / beforeunload (voice channel left at once instead of after the server's 45 s seat
/// grace, unsent draft saved, app time flushed). update.install() ends the process with
/// std::process::exit, so the pages get app:will-quit and a moment first
/// (state::after_unload). On quit that already happened (exit_after_unload): install at once.
fn install<R: Runtime>(app: &AppHandle<R>, reason: &str, allow_during_call: bool) -> bool {
    if !allow_during_call && live_busy(app) {
        log::info!("[updater] install blocked, voice session active ({reason})");
        return false;
    }
    let (update, bytes, version, start_mode) = {
        let u = app.state::<Updates>();
        let mut i = u.inner.lock().unwrap();
        if i.install_started {
            return true;
        }
        let Some((update, bytes)) = i.staged.take() else { return false };
        i.install_started = true;
        (update, bytes, i.version.clone(), i.start_mode)
    };
    log::info!("[updater] install ({reason}) -> v{}", version.clone().unwrap_or_default());
    to_main(app, "update:installing", json!({ "version": version }));
    let relaunch = relaunch_after_install(reason);
    let update = update.restart_after_install(relaunch);
    if !unloads_before_install(reason) {
        // Quit: the process is ending, nothing to save for a relaunch (relaunch is false).
        state::set_quitting(app);
        return run_install(app, update, bytes);
    }
    // Off the calling thread (production, 4.7.1: "main thread not responding for 20 s; last:
    // ipc updates_restart (main) (still running, started 15 s before)"). install() runs on the
    // UI thread from the page's Restart button, the tray and window events, and the roll back
    // watch copies Descall.exe and the capture host into the data folder and starts the
    // watcher copy (antivirus scans both): seconds, sometimes many, with the window frozen.
    let kind = descall_shell::launch::install_relaunch(reason, start_mode);
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if relaunch {
            // A quiet install comes back minimized / in the tray, never in front (installQuietly).
            crate::boot::write_relaunch_marker_as(&app, kind);
            // Bad-release safety net (update_watch.rs): if the new build never loads its page,
            // the previous one comes back and this version is not offered again.
            if let Some(v) = version.as_deref() {
                crate::update_watch::prepare(&app, v);
            }
        }
        state::after_unload(&app, move |app| {
            run_install(&app, update, bytes);
        });
    });
    true
}

/// The quit path (tray Quit, ExitRequested) already gave the pages their unload moment.
fn unloads_before_install(reason: &str) -> bool {
    reason != "quit"
}

fn run_install<R: Runtime>(app: &AppHandle<R>, update: tauri_plugin_updater::Update, bytes: Vec<u8>) -> bool {
    match update.install(&bytes) {
        Ok(()) => {
            app.exit(0);
            true
        }
        Err(e) => {
            log::error!("[updater] install failed: {e}");
            crate::boot::clear_relaunch_marker(app);
            crate::update_watch::disarm(app);
            let u = app.state::<Updates>();
            let mut i = u.inner.lock().unwrap();
            i.install_started = false;
            i.staged = Some((update.restart_after_install(true), bytes));
            drop(i);
            state::quit_cancelled(app);
            to_main(app, "update:error", error_payload(&e.to_string(), "install"));
            false
        }
    }
}

/// The user quit Descall (tray Quit, ExitRequested) with an update staged: install it but do
/// not start the app again, as electron main.cjs before-quit (startUpdateInstall forceRun
/// false). The plugin's default (/R) brought the app back right after the user quit it.
/// Every other install (quiet moment, Restart now, confirmed restart) relaunches.
fn relaunch_after_install(reason: &str) -> bool {
    reason != "quit"
}

/// evaluatePendingUpdate: decide, re-check right before installing.
pub fn evaluate<R: Runtime>(app: &AppHandle<R>, why: &str) {
    if !is_ready(app) {
        return;
    }
    let first = read_signals(app);
    {
        let u = app.state::<Updates>();
        let mut i = u.inner.lock().unwrap();
        if !i.deferral.update_ready || i.install_started {
            return;
        }
        fold_signals(&mut i, first);
        let d = deferral::decide(&i.deferral, now_ms(), false);
        if d.action != Action::Install {
            if i.last_hold != Some(d.reason) {
                log::info!("[updater] holding staged update ({})", d.reason);
                i.last_hold = Some(d.reason);
            }
            return;
        }
    }
    // Re-checked right before installing, with fresh readings (taken without the lock).
    let again_signals = read_signals(app);
    let decision = {
        let u = app.state::<Updates>();
        let mut i = u.inner.lock().unwrap();
        if !i.deferral.update_ready || i.install_started {
            return;
        }
        fold_signals(&mut i, again_signals);
        let again = deferral::decide(&i.deferral, now_ms(), false);
        if again.action != Action::Install {
            i.last_hold = Some(again.reason);
            return;
        }
        i.last_hold = None;
        again
    };
    log::info!("[updater] applying staged update ({} via {why})", decision.reason);
    install(app, decision.reason, false);
}

fn start_poll<R: Runtime>(app: &AppHandle<R>) {
    {
        let u = app.state::<Updates>();
        let mut i = u.inner.lock().unwrap();
        if i.poll_running {
            return;
        }
        i.poll_running = true;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_millis(deferral::UPDATE_INSTALL_POLL_MS)).await;
            if !is_ready(&app) {
                break;
            }
            evaluate(&app, "poll");
        }
        app.state::<Updates>().inner.lock().unwrap().poll_running = false;
    });
}

/// checkForAppUpdates: check, download (with progress), stage, start the install poll.
pub async fn check<R: Runtime>(app: AppHandle<R>, reason: &str) -> Result<Value, String> {
    if !enabled(&app) {
        return Ok(json!({ "success": true, "skipped": true, "store": crate::package::packaged() }));
    }
    let user_asked = deferral::is_user_check(reason);
    {
        let u = app.state::<Updates>();
        let i = u.inner.lock().unwrap();
        if i.deferral.update_ready || i.check_in_flight {
            // Settings > Desktop app "Check" during a download used to read "up to date".
            return Ok(in_flight_result(i.deferral.update_ready, i.version.clone(), i.downloading.clone()));
        }
    }
    // A game in front (or just closed): no automatic check, so nothing downloads under the
    // player (owner report 18 Dec 2026). The background loop comes back sooner meanwhile.
    if let Some(hold) = download_hold(&app, user_asked) {
        let u = app.state::<Updates>();
        let mut i = u.inner.lock().unwrap();
        if i.last_download_hold != Some(hold) {
            log::info!("[updater] check ({reason}) waits: {hold}");
            i.last_download_hold = Some(hold);
        }
        return Ok(held_result(hold));
    }
    {
        let u = app.state::<Updates>();
        let mut i = u.inner.lock().unwrap();
        if i.deferral.update_ready || i.check_in_flight {
            return Ok(in_flight_result(i.deferral.update_ready, i.version.clone(), i.downloading.clone()));
        }
        i.check_in_flight = true;
        i.last_download_hold = None;
    }
    log::info!("[updater] checking ({reason}), current {}", app.package_info().version);
    let result = check_and_stage(&app, user_asked).await;
    {
        let u = app.state::<Updates>();
        let mut i = u.inner.lock().unwrap();
        i.check_in_flight = false;
        i.downloading = None;
    }
    match result {
        Ok(Staged::Held(hold)) => Ok(held_result(hold)),
        Ok(Staged::Done(version)) => {
            let (ready, v) = {
                let u = app.state::<Updates>();
                let i = u.inner.lock().unwrap();
                (i.deferral.update_ready, i.version.clone())
            };
            Ok(check_result(version, ready, v))
        }
        Err((phase, e)) => {
            let message = error_message(&e);
            log::warn!("[updater] {phase} failed ({reason}): {message}");
            to_main(&app, "update:error", error_payload(&e, phase));
            Err(message)
        }
    }
}

/// check-for-updates answer, as main.cjs: `available` tells the update card whether anything
/// newer exists (ElectronUpdateToast.jsx drops the card when it is false); a staged one counts.
fn check_result(version: Option<String>, ready: bool, ready_version: Option<String>) -> Value {
    json!({
        "success": true,
        "available": version.is_some() || ready,
        "updateInfo": version.map(|v| json!({ "version": v })),
        "updateReady": ready,
        "updateVersion": ready_version,
    })
}

/// A background check that waited for a game (nothing was checked or downloaded). `held` tells
/// the background loop to come back sooner (deferral::next_check_delay_ms).
fn held_result(hold: &'static str) -> Value {
    json!({ "success": true, "available": false, "updateInfo": null, "updateReady": false, "updateVersion": null, "held": hold })
}

/// What check_and_stage ended with: a staged / no release, or a download stopped by a game.
enum Staged {
    Done(Option<String>),
    Held(&'static str),
}

/// check-for-updates while a check / download already runs or an update is staged.
fn in_flight_result(ready: bool, ready_version: Option<String>, downloading: Option<String>) -> Value {
    json!({
        "success": true,
        "available": ready || downloading.is_some(),
        "updateInfo": downloading.map(|v| json!({ "version": v })),
        "updateReady": ready,
        "updateVersion": ready_version,
    })
}

/// update:error text: no local paths or user names (temp file errors), at most 200 chars.
pub fn error_message(e: &str) -> String {
    descall_shell::main_errors::scrub_paths(e).chars().take(200).collect()
}

/// update:error, as main.cjs: the scrubbed message and the phase. 'download' = a visible
/// download failed (the card offers retry); 'check' = a quiet background check, which the
/// page does not surface; 'install' = the staged installer did not start.
fn error_payload(message: &str, phase: &'static str) -> Value {
    json!({ "message": error_message(message), "phase": phase })
}

/// No request may hang: reqwest has no timeout by default, so one stalled connection to the
/// first endpoint (or a half-open download) kept `check_in_flight` set forever and the app never
/// checked again until restarted. Connect / read-gap limits, not a total limit, so a slow but
/// moving download of the installer still finishes.
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
pub const READ_TIMEOUT: Duration = Duration::from_secs(45);

fn updater_for<R: Runtime>(app: &AppHandle<R>) -> tauri_plugin_updater::Result<tauri_plugin_updater::Updater> {
    let handle = app.clone();
    app.updater_builder()
        .configure_client(|b| b.connect_timeout(CONNECT_TIMEOUT).read_timeout(READ_TIMEOUT))
        // install() ends the process with std::process::exit right after starting the
        // installer, so RunEvent::Exit never runs: drop the tray icon (no ghost icon in the
        // notification area until hovered), hide the windows and flush the log first.
        .on_before_exit(move || {
            log::info!("[updater] installer starting, app exits");
            log::logger().flush();
            handle.cleanup_before_exit();
        })
        .build()
}

async fn check_and_stage<R: Runtime>(app: &AppHandle<R>, user_asked: bool) -> Result<Staged, (&'static str, String)> {
    let updater = updater_for(app).map_err(|e| ("check", e.to_string()))?;
    let Some(update) = updater.check().await.map_err(|e| ("check", e.to_string()))? else { return Ok(Staged::Done(None)) };
    let version = update.version.clone();
    if crate::update_watch::is_blocked(app, &version) {
        // Rolled back from this version once (update_watch.rs): wait for a newer release.
        log::info!("[updater] v{version} was rolled back on this device, skipped");
        return Ok(Staged::Done(None));
    }
    // The game may have started while the check ran.
    if let Some(hold) = download_hold(app, user_asked) {
        log::info!("[updater] v{version} found, download waits: {hold}");
        return Ok(Staged::Held(hold));
    }
    {
        let u = app.state::<Updates>();
        let mut i = u.inner.lock().unwrap();
        i.downloading = Some(version.clone());
        // Found by the startup check: keep the gate open for the download, as Electron's
        // splash waited for it (deferral::prelaunch_found).
        i.prelaunch_until = deferral::prelaunch_found(i.prelaunch_until, now_ms());
    }
    to_main(app, "update:downloading", json!({ "version": version }));
    let app_p = app.clone();
    let (mut got, mut last_emit, started) = (0u64, 0u64, now_ms());
    let ver_p = version.clone();
    let download = update.download(
        move |chunk, total| {
                got += chunk as u64;
                let now = now_ms();
                if now.saturating_sub(last_emit) < 250 && Some(got) != total {
                    return;
                }
                last_emit = now;
                let elapsed = (now.saturating_sub(started)).max(1) as f64 / 1000.0;
                let percent = total.map(|t| got as f64 * 100.0 / t.max(1) as f64).unwrap_or(0.0);
                to_main(&app_p, "update:progress", json!({ "percent": percent, "bytesPerSecond": (got as f64 / elapsed).round(), "transferred": got, "total": total, "version": ver_p }));
        },
        || {},
    );
    // An automatic download stops as soon as a game starts (alt-tab into a launcher right after
    // the check): dropping the request ends the transfer, the next check after the game starts
    // it again. The user's own Check runs to the end.
    let bytes = if user_asked {
        download.await
    } else {
        use futures_util::future::{select, Either};
        let watch = game_started(app.clone());
        match select(std::pin::pin!(download), std::pin::pin!(watch)).await {
            Either::Left((bytes, _)) => bytes,
            Either::Right(((), _)) => {
                log::info!("[updater] v{version} download stopped: a game started");
                // 'held' (not 'download' / 'check'): the page drops its download card quietly
                // (desktopUpdateState.js toastStateAfterError / statusFromEvent).
                to_main(app, "update:error", json!({ "message": "", "phase": "held" }));
                return Ok(Staged::Held("gaming"));
            }
        }
    }
    .map_err(|e| ("download", e.to_string()))?;
    let busy = live_busy(app);
    let signals = read_signals(app);
    let starting = {
        let u = app.state::<Updates>();
        let mut i = u.inner.lock().unwrap();
        fold_signals(&mut i, signals);
        i.deferral = deferral::apply(&i.deferral, Event::UpdateReady, now_ms());
        i.version = Some(version.clone());
        i.staged = Some((update, bytes));
        i.deferral.prelaunch
    };
    log::info!("[updater] update downloaded: {version}");
    to_main(app, "update:ready", json!({ "version": version, "deferred": busy }));
    to_main(app, "update-downloaded", json!({ "version": version }));
    crate::tray::rebuild(app);
    // Still starting: it installs in a moment (main.cjs showed no notice from the splash either).
    // During a game the notice would pop over it (the capsule is a top-most window): the
    // update chip in the app says it instead.
    if (!starting || busy) && !gaming_now(app) {
        let key = if busy { "update.downloadedDeferred" } else { "update.downloaded" };
        let body = state::et(app, key, &[("version", &version)]);
        // 8 s, as main.cjs update-downloaded (a message capsule stays 5 s).
        let options = json!({ "body": body, "tag": "descall-update", "data": { "type": "announcement" } });
        let _ = crate::commands::notify::show_capsule_timed(app, descall_shell::channel::CURRENT.product_name, &options, descall_shell::notif::UPDATE_READY_DURATION_MS);
    }
    start_poll(app);
    evaluate(app, "staged");
    Ok(Staged::Done(Some(version)))
}

/// Background checks, as main.cjs: on a cold start at once (runPrelaunchUpdateGate checked
/// from the splash; an update found within deferral::PRELAUNCH_CHECK_TIMEOUT_MS and downloaded
/// within deferral::PRELAUNCH_DOWNLOAD_TIMEOUT_MS installs right away),
/// 45 s after an updater relaunch, then every 5 minutes (incl. tray), and when the window
/// goes out of sight (on_window_away).
pub fn schedule_background_checks<R: Runtime>(app: &AppHandle<R>, launch: descall_shell::launch::ColdStart) {
    if !enabled(app) {
        log::info!("[updater] background checks off (debug build or no updater key)");
        return;
    }
    let relaunch = launch.reason == descall_shell::launch::StartReason::UpdaterRelaunch;
    {
        let u = app.state::<Updates>();
        let mut i = u.inner.lock().unwrap();
        i.prelaunch_until = deferral::prelaunch_until(now_ms(), relaunch);
        i.start_mode = descall_shell::launch::start_mode(launch.action);
    }
    let prune = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(deferral::RELAUNCH_FIRST_CHECK_MS)).await;
        // By now the installer that relaunched us has finished.
        let name = prune.package_info().name.clone();
        let _ = tauri::async_runtime::spawn_blocking(move || prune_old_installers(&std::env::temp_dir(), &name)).await;
    });
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(deferral::first_check_delay_ms(relaunch))).await;
        let mut reason = if relaunch { "interval" } else { "startup" };
        loop {
            let held = check(app.clone(), reason).await.ok().is_some_and(|v| v.get("held").is_some());
            reason = "interval";
            tokio::time::sleep(Duration::from_millis(deferral::next_check_delay_ms(held))).await;
        }
    });
}

/// The main window was minimized, hidden to the tray or lost the focus (main.cjs
/// tryBackgroundCheck): look for a release now, so the quiet install moment that just began is
/// not missed until the next 5-minute tick. Blur at most every 15 minutes.
pub fn on_window_away<R: Runtime>(app: &AppHandle<R>, trigger: deferral::AwayTrigger) {
    use deferral::AwayTrigger;
    if !enabled(app) {
        return;
    }
    {
        let u = app.state::<Updates>();
        let mut i = u.inner.lock().unwrap();
        let now = now_ms();
        let last = if trigger == AwayTrigger::Blur { &mut i.last_blur_check } else { &mut i.last_away_check };
        if !deferral::away_check_due(trigger, *last, now) {
            return;
        }
        *last = Some(now);
    }
    let reason = match trigger {
        AwayTrigger::Minimize => "minimize",
        AwayTrigger::Hide => "hide",
        AwayTrigger::Blur => "blur",
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        // Alt-tab into a launcher: the game shows up in a few seconds and the check then waits.
        tokio::time::sleep(Duration::from_millis(deferral::AWAY_CHECK_DELAY_MS)).await;
        let _ = check(app, reason).await;
    });
}

/// Deletes the installers earlier updates left in %TEMP% (deferral::is_stale_updater_dir).
fn prune_old_installers(temp: &std::path::Path, app_name: &str) -> usize {
    let Ok(entries) = std::fs::read_dir(temp) else { return 0 };
    let mut removed = 0;
    for e in entries.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if e.file_type().is_ok_and(|t| t.is_dir()) && deferral::is_stale_updater_dir(&name, app_name) && std::fs::remove_dir_all(e.path()).is_ok() {
            removed += 1;
        }
    }
    if removed > 0 {
        log::info!("[updater] removed {removed} old installer folder(s) from %TEMP%");
    }
    removed
}

/// requestExplicitInstall: tray "Update and quit", the page's Restart button.
pub fn request_explicit_install<R: Runtime>(app: &AppHandle<R>, reason: &str) -> Value {
    if !is_ready(app) {
        state::restart(app);
        return json!({ "installing": false, "relaunch": true });
    }
    if live_busy(app) {
        state::show_main(app);
        to_main(app, "update:confirm-restart", json!({ "version": ready_version(app), "reason": reason }));
        return json!({ "needsConfirm": true, "installing": false });
    }
    let installing = install(app, reason, false);
    json!({ "installing": installing, "needsConfirm": false })
}

/// On quit with a staged update (autoInstallOnAppQuit).
pub fn install_on_quit<R: Runtime>(app: &AppHandle<R>) {
    if is_ready(app) && !crate::package::packaged() {
        let _ = install(app, "quit", true);
    }
}

#[tauri::command]
pub async fn updates_check<R: Runtime>(app: AppHandle<R>) -> Value {
    match check(app, "ipc").await {
        Ok(v) => v,
        Err(e) => json!({ "success": false, "error": e }),
    }
}

/// restart-app (confirmed = false) / restart-app-confirmed (true). Async (on the runtime, not
/// the UI thread): a sync command runs on the event loop, and everything it starts there
/// froze the window until it returned.
#[tauri::command]
pub async fn updates_restart<R: Runtime>(app: AppHandle<R>, confirmed: bool) -> Value {
    if !confirmed {
        return request_explicit_install(&app, "ipc");
    }
    if !is_ready(&app) {
        state::restart(&app);
        return json!({ "installing": false, "relaunch": true });
    }
    // The user explicitly chose to end the call and restart.
    let ok = {
        let u = app.state::<Updates>();
        let i = u.inner.lock().unwrap();
        deferral::decide(&i.deferral, now_ms(), true).reason == "user-confirmed"
    };
    let installing = ok && install(&app, "user-confirmed", true);
    json!({ "installing": installing })
}

#[tauri::command]
pub fn updates_status<R: Runtime>(app: AppHandle<R>) -> Value {
    json!({ "updateReady": is_ready(&app), "updateVersion": ready_version(&app), "store": crate::package::packaged() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quitting_installs_without_relaunch() {
        assert!(!relaunch_after_install("quit"));
        for reason in ["ipc", "user-confirmed", "idle", "background", "locked", "post-call-grace"] {
            assert!(relaunch_after_install(reason), "{reason}");
        }
        let src = include_str!("updates.rs");
        assert!(src.contains("install(app, \"quit\", true)"), "install_on_quit passes the quit reason");
    }

    /// Restart now / a quiet install / Update and quit: the pages run their unload handlers
    /// (voice left at once, draft saved) before the installer ends the process. Quit already
    /// did that in exit_after_unload.
    #[test]
    fn installs_unload_the_pages_first() {
        assert!(!unloads_before_install("quit"));
        for reason in ["ipc", "tray", "user-confirmed", "system-idle", "background-quiet", "session-locked", "call-grace-elapsed", "prelaunch"] {
            assert!(unloads_before_install(reason), "{reason}");
        }
        let src = include_str!("updates.rs");
        let body = &src[src.find("fn install<R").unwrap()..src.find("fn unloads_before_install").unwrap()];
        assert!(body.contains("state::after_unload(&app, move |app|"), "installs wait for the unload");
        // The roll back copy (exe + capture host, scanned by antivirus) never runs on the
        // caller's thread, which is the UI thread for the page's Restart and the tray.
        let blocking = body.find("spawn_blocking(move ||").expect("install work runs off the caller's thread");
        assert!(body.find("update_watch::prepare(&app").unwrap() > blocking, "roll back copy inside the blocking task");
        assert!(body.find("write_relaunch_marker_as(&app").unwrap() > blocking);
        assert!(src.contains("pub async fn updates_restart<R: Runtime>"), "updates_restart never runs on the event loop");
        assert!(!body.contains("update.install(&bytes)"), "no install without the unload step");
        // A restart without a staged update goes through state::restart (after_unload as well).
        assert!(!src.contains(concat!("app.", "restart()")));
    }

    #[test]
    fn old_installers_are_pruned() {
        let t = std::env::temp_dir().join(format!("descall-prune-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&t);
        std::fs::create_dir_all(t.join("Descall-4.1.1-updater-Ab12")).unwrap();
        std::fs::write(t.join("Descall-4.1.1-updater-Ab12").join("Descall-4.1.1-installer.exe"), b"MZ").unwrap();
        std::fs::create_dir_all(t.join("Descall-Setup")).unwrap();
        std::fs::write(t.join("Descall-4.1.1-updater-file"), b"x").unwrap();
        assert_eq!(prune_old_installers(&t, "Descall"), 1);
        assert!(t.join("Descall-Setup").is_dir() && t.join("Descall-4.1.1-updater-file").is_file());
        let _ = std::fs::remove_dir_all(&t);
    }

    /// A stalled endpoint must fail the check (and free check_in_flight), not hang it.
    #[test]
    fn update_requests_have_timeouts() {
        let src = include_str!("updates.rs");
        let check = &src[src.find("async fn check_and_stage").unwrap()..];
        assert!(check[..300].contains("updater_for(app)"), "checks use the configured updater");
        assert!(src.contains(".connect_timeout(CONNECT_TIMEOUT).read_timeout(READ_TIMEOUT)"));
        assert!(CONNECT_TIMEOUT.as_secs() <= 30 && READ_TIMEOUT.as_secs() <= 60);
        assert!(src.contains("handle.cleanup_before_exit()"), "tray icon removed before the process exits");
    }

    /// 4.7.5, owner report "oyundayken hala indirme başlatıyo her sürüm": the game hold sits in
    /// front of every automatic check and download, not only in front of the install.
    #[test]
    fn games_hold_the_download_too() {
        let src = include_str!("updates.rs");
        let check_fn = &src[src.find("pub async fn check<R").unwrap()..src.find("fn check_result").unwrap()];
        let hold = check_fn.find("download_hold(&app, user_asked)").expect("check asks download_hold");
        assert!(hold < check_fn.find("i.check_in_flight = true").unwrap(), "the hold comes before the check starts");
        assert!(check_fn.contains("deferral::is_user_check(reason)"), "only the user's Check skips it");
        let stage = &src[src.find("async fn check_and_stage").unwrap()..src.find("pub fn schedule_background_checks").unwrap()];
        assert!(stage.find("download_hold(app, user_asked)").unwrap() < stage.find("update:downloading").unwrap(), "a game that started during the check stops the download before it begins");
        assert!(stage.contains("game_started(app.clone())"), "a running automatic download stops when a game starts");
        assert!(stage.contains("\"phase\": \"held\""), "the page drops its card quietly");
        assert!(stage.contains("&& !gaming_now(app)"), "no update capsule over a game");
        let bg = &src[src.find("pub fn schedule_background_checks").unwrap()..src.find("fn prune_old_installers").unwrap()];
        assert!(bg.contains("deferral::next_check_delay_ms(held)"), "the loop comes back sooner after a held check");
        assert!(bg.contains("deferral::AWAY_CHECK_DELAY_MS"), "alt-tab checks wait for the game to show up");
        let r = held_result("gaming");
        assert_eq!(r["held"], json!("gaming"));
        assert_eq!(r["available"], json!(false));
        assert_eq!(r["updateReady"], json!(false));
    }

    #[test]
    fn update_errors_carry_no_user_paths() {
        let m = super::error_message(r"failed to write C:\Users\demir\AppData\Local\Temp\Descall_4.1.0_x64-setup.exe: disk full");
        assert!(!m.contains("demir") && m.contains("disk full"), "{m}");
        assert!(super::error_message(&"x".repeat(500)).chars().count() == 200);
        assert!(!error_payload(r"open C:\Users\demir\x.exe failed", "install")["message"].as_str().unwrap().contains("demir"));
    }

    /// ElectronUpdateToast.jsx reads `available` (retry card) and update:error `phase`.
    #[test]
    fn answers_match_main_cjs() {
        let none = check_result(None, false, None);
        assert_eq!(none["available"], json!(false));
        assert_eq!(none["success"], json!(true));
        let found = check_result(Some("4.2.0".into()), true, Some("4.2.0".into()));
        assert_eq!(found["available"], json!(true));
        assert_eq!(found["updateInfo"]["version"], json!("4.2.0"));
        assert_eq!(found["updateReady"], json!(true));
        // A second Check while 4.2.0 downloads: available, not "up to date".
        let busy = in_flight_result(false, None, Some("4.2.0".into()));
        assert_eq!(busy["available"], json!(true));
        assert_eq!(busy["updateInfo"]["version"], json!("4.2.0"));
        assert_eq!(in_flight_result(false, None, None)["available"], json!(false));
        assert_eq!(in_flight_result(true, Some("4.2.0".into()), None)["updateReady"], json!(true));
        let long = "x".repeat(500);
        let e = error_payload(&long, "download");
        assert_eq!(e["phase"], json!("download"));
        assert_eq!(e["message"].as_str().unwrap().chars().count(), 200);
    }
}
