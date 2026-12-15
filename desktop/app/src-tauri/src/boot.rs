//! First-start import from Electron, the boot script (sync values the old preload gave the
//! page through ipcRenderer.sendSync), cold-start visibility, window state, navigation guard,
//! window events, the paint watchdog and the migrator health signal.

use std::collections::BTreeMap;
use std::path::PathBuf;

use serde::Serialize;
use serde_json::json;
use tauri::{AppHandle, Manager, Runtime, WebviewWindow, WindowEvent};

use descall_migrate::app::ImportMarker;
use descall_migrate::handoff::Handoff;

pub struct Imported {
    pub local_storage: BTreeMap<String, String>,
    /// ImportMarker::import_id of the import this came from (`__DESCALL_BOOT__.importId`).
    pub id: String,
}

pub struct InitialWindow {
    pub width: f64,
    pub height: f64,
    pub x: Option<f64>,
    pub y: Option<f64>,
    /// Top-left corner in physical pixels (window-state.json px/py, written by this shell).
    /// Wins over x/y: a logical point is ambiguous across monitors with different scaling.
    pub physical: Option<(i32, i32)>,
    pub maximized: bool,
    pub min_width: f64,
    pub min_height: f64,
}

fn migration_dir(app: &AppHandle) -> Option<PathBuf> {
    let d = app.path().app_data_dir().ok()?.join("migration");
    std::fs::create_dir_all(&d).ok()?;
    Some(d)
}

/// DescallMigrator's work folder (`%LOCALAPPDATA%\Descall-Migration`): the sealed handoff
/// (owner-only ACL, CREATE_NEW) waits there as `handoff.bin`.
#[cfg(windows)]
fn migration_work_dir(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().local_data_dir().ok()?.join(descall_migrate::paths::WORK_DIR_NAME))
}

/// Electron userData (%APPDATA%\Descall): the fallback source when there is no handoff.
#[cfg(windows)]
fn electron_user_data(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().data_dir().ok()?.join(descall_migrate::paths::ELECTRON_USER_DATA))
}

/// Secret-store key of the session the migration health check signs in with.
#[cfg(windows)]
fn session_key(h: &Handoff) -> Option<String> {
    if h.token.is_some() {
        Some(crate::secure_store::TOKEN.to_string())
    } else {
        h.accounts.first().map(|a| format!("account-{}", a.id))
    }
}

/// One-time import of the Electron session and settings (once per install, and once per
/// migration: see descall_migrate::app::should_import). The handoff is unsealed, validated
/// and shredded by descall_migrate::import::take; its secrets go straight into the DPAPI
/// secret store and never touch the disk in clear.
fn import_from_electron_once(app: &AppHandle) -> Option<Imported> {
    // Descall Dev never reads the Electron app's files: its users sign in on their own.
    if !descall_shell::channel::CURRENT.electron_migration {
        return None;
    }
    let marker = migration_dir(app)?.join("imported");
    let migration_id = crate::migration::migration_id();
    let previous = std::fs::read(&marker).ok();
    if !descall_migrate::app::should_import(previous.as_deref(), migration_id) {
        if migration_id.is_some() {
            // A relaunch within the same migration: the handoff was taken on the first start.
            let m = descall_migrate::app::ImportMarker::parse(previous.as_deref().unwrap_or_default());
            crate::migration::note_import(crate::migration::Import::Imported { session_key: m.session_key });
        }
        return None;
    }
    let now = descall_migrate::unix_now();
    let mut record = ImportMarker { migration_id: migration_id.unwrap_or_default().to_string(), at_unix: now, ..Default::default() };
    let mut result = None;
    #[cfg(windows)]
    {
        use crate::migration::{note_import, Import};
        match migration_work_dir(app).map(|dir| descall_migrate::import::take(&dir, now, migration_id)) {
            Some(Ok(Some(h))) => {
                apply_handoff(app, &h);
                record.has_session = h.has_session();
                record.session_key = session_key(&h);
                note_import(Import::Imported { session_key: record.session_key.clone() });
                result = Some(Imported { local_storage: h.local_storage.clone(), id: record.import_id() });
            }
            Some(Ok(None)) | None => note_import(Import::Missing),
            Some(Err(e)) => {
                log::warn!("[migration] handoff refused: {e}");
                note_import(Import::Invalid);
            }
        }
        if result.is_none() {
            // Fallback (website installer, missing or refused handoff): read Electron's own
            // files (descall_migrate::import::fallback_handoff, OSCrypt v10 / plain) into the
            // same handoff shape and apply it like the bridge's: main token, extra accounts,
            // app lock PIN record and the Descall+ settings files. localStorage (main window
            // and account partitions), window position and locale are not recovered here
            // (they default; the server profile still has the account settings).
            if let Some(h) = electron_user_data(app).and_then(|ud| descall_migrate::import::electron_fallback(&ud, now)) {
                log::info!(
                    "[migration] fallback import: session={} accounts={} appLock={} premiumFiles={}",
                    h.token.is_some(),
                    h.accounts.len(),
                    h.app_lock_record.is_some(),
                    h.premium_files.len()
                );
                apply_handoff(app, &h);
            }
        }
    }
    let _ = std::fs::write(marker, serde_json::to_vec(&record).unwrap_or_else(|_| b"1".to_vec()));
    result
}

struct PendingImport(std::sync::Mutex<Option<Imported>>);

/// Runs the one-time import during plugin setup: registered before the Descall+ plugin, so
/// its settings store (premium-settings.json, premium/*.json) opens on the imported files,
/// and before the app's own setup, so the UI locale is the imported one from the first frame.
pub fn import_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::<tauri::Wry>::new("descall-import")
        .setup(|app, _api| {
            let imported = import_from_electron_once(app);
            app.manage(PendingImport(std::sync::Mutex::new(imported)));
            Ok(())
        })
        .build()
}

/// The import result for the first boot script (taken once).
pub fn take_imported(app: &AppHandle) -> Option<Imported> {
    app.try_state::<PendingImport>().and_then(|p| p.0.lock().ok()?.take())
}

fn apply_handoff(app: &AppHandle, h: &Handoff) {
    use crate::secure_store::{set, APP_LOCK, TOKEN};
    if let Some(t) = &h.token {
        set(app, TOKEN, &t.0);
    }
    for a in &h.accounts {
        set(app, &format!("account-{}", a.id), &a.token.0);
    }
    if let Some(r) = &h.app_lock_record {
        set(app, APP_LOCK, &r.0);
    }
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = std::fs::create_dir_all(dir.join("premium"));
        for (name, body) in &h.premium_files {
            // Descall+ settings in the layout src/premium reads (premium-settings.json and
            // premium/<n>.json); the bridge's names are mapped and checked by the crate.
            match descall_migrate::app::premium_file_target(name) {
                Some(rel) => {
                    let _ = std::fs::write(dir.join(rel), body);
                }
                None => log::warn!("[migration] premium file skipped: {name}"),
            }
        }
        // Each extra account's own saved settings, in that account's folder until its window
        // first opens (boot_script_for_premium_window); removed with the account. A file left
        // by an earlier migration goes first: an account without settings now writes none.
        for a in &h.accounts {
            if let Some(rel) = descall_migrate::app::account_local_storage_target(&a.id) {
                let _ = std::fs::remove_file(dir.join(rel));
            }
        }
        for (rel, body) in descall_migrate::app::account_local_storage_files(h) {
            let path = dir.join(rel);
            if let Some(parent) = path.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            if let Err(e) = std::fs::write(&path, body) {
                log::warn!("[migration] account settings not written: {e}");
            }
        }
        if let Some(ws) = &h.window_state {
            let _ = std::fs::write(dir.join("window-state.json"), serde_json::to_vec(ws).unwrap_or_default());
        }
        if let Some(id) = h.locale.as_deref().and_then(|l| descall_shell::i18n::match_locale(l, false)) {
            let _ = std::fs::write(dir.join("ui-locale.json"), descall_shell::i18n::saved_locale_json(&id));
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Boot<'a> {
    version: String,
    platform: &'static str,
    /// electronAPI.channel: "production" or "dev" (the page's DEV chip, descall_shell::channel).
    channel: &'static str,
    token: Option<String>,
    reduced_transparency: bool,
    locale: String,
    mode: &'static str,
    import_local_storage: Option<&'a BTreeMap<String, String>>,
    import_id: Option<&'a str>,
}

/// window.__DESCALL_BOOT__: the values the Electron preload answered synchronously.
pub fn boot_script<R: Runtime>(app: &AppHandle<R>, imported: Option<&Imported>) -> String {
    boot_script_with(app, imported, "main")
}

/// Boot values for a secondary window (`mode` "admin" selects adminPreload behaviour).
pub fn boot_script_for<R: Runtime>(app: &AppHandle<R>, mode: &'static str) -> String {
    boot_script_with(app, None, mode)
}

/// Boot values for a Descall+ app window (premium::set_boot_script_provider): pop-outs run
/// as the owner; an extra-account window (`acct-<id>`) gets that account's own token, never
/// the owner's, and the settings the account had in Electron (applied once by the shim,
/// guarded by `__descall_import_v1` in the account's own WebView2 profile).
pub fn boot_script_for_premium_window<R: Runtime>(app: &AppHandle<R>, label: &str) -> String {
    let (token_key, imported) = match label.strip_prefix("acct-") {
        Some(id) => (format!("account-{id}"), account_import(app, id)),
        None => (crate::secure_store::TOKEN.to_string(), None),
    };
    boot_script_token(app, imported.as_ref(), "main", crate::secure_store::get(app, &token_key))
}

/// The Electron settings of extra account `id` (written by the one-time import), if any.
fn account_import<R: Runtime>(app: &AppHandle<R>, id: &str) -> Option<Imported> {
    let rel = descall_migrate::app::account_local_storage_target(id)?;
    let dir = crate::state::data_dir(app)?;
    let bytes = std::fs::read(dir.join(rel)).ok()?;
    // Named after the import that wrote the file, so the account window applies a later
    // migration's settings too (the shim keeps one marker per import id).
    let marker = std::fs::read(dir.join("migration").join("imported")).ok();
    let import_id = ImportMarker::parse(marker.as_deref().unwrap_or_default()).import_id();
    descall_migrate::app::read_account_local_storage(&bytes).map(|local_storage| Imported { local_storage, id: import_id })
}

fn boot_script_with<R: Runtime>(app: &AppHandle<R>, imported: Option<&Imported>, mode: &'static str) -> String {
    boot_script_token(app, imported, mode, crate::secure_store::get(app, crate::secure_store::TOKEN))
}

fn boot_script_token<R: Runtime>(app: &AppHandle<R>, imported: Option<&Imported>, mode: &'static str, token: Option<String>) -> String {
    let boot = Boot {
        mode,
        version: app.package_info().version.to_string(),
        // electronAPI.platform (Electron's process.platform): "darwin" on the Mac app.
        platform: descall_shell::macos::current_platform(),
        channel: descall_shell::channel::CURRENT.channel,
        token,
        reduced_transparency: crate::platform::reduced_transparency(),
        locale: crate::state::locale(app),
        import_local_storage: imported.map(|i| &i.local_storage),
        import_id: imported.map(|i| i.id.as_str()),
    };
    // Top frame only: WebView2 also runs initialization scripts in iframes.
    descall_shell::bridge::boot_assignment(&serde_json::to_string(&boot).unwrap_or_else(|_| "{}".into()))
}

// ---- window state (Electron window-state.json, DIP = Tauri logical units) -------------------

const MIN_W: f64 = 1200.0;
const MIN_H: f64 = 700.0;

fn state_file<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    crate::state::data_dir(app).map(|d| d.join("window-state.json"))
}

pub fn initial_window_state<R: Runtime>(app: &AppHandle<R>) -> InitialWindow {
    let v = state_file(app).and_then(|p| std::fs::read_to_string(p).ok()).and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok()).unwrap_or_default();
    let n = |k: &str| v.get(k).and_then(|x| x.as_f64());
    // Fit the saved bounds into the monitor they were on (else the primary one): a monitor
    // that went away must not leave the window off screen (fitBoundsToWorkArea).
    let monitors = app.available_monitors().unwrap_or_default();
    let to_rect = |m: &tauri::Monitor| {
        let s = m.scale_factor();
        let wa = m.work_area();
        descall_shell::occlusion::Rect { x: wa.position.x as f64 / s, y: wa.position.y as f64 / s, width: wa.size.width as f64 / s, height: wa.size.height as f64 / s }
    };
    let maximized = v.get("maximized").and_then(|x| x.as_bool()).unwrap_or(false);
    // Saved by this shell: the physical corner finds its monitor exactly, whatever the scaling
    // of the others (a logical x/y from the 150 % screen also lands inside the 100 % one).
    let (mut sx, mut sy) = (n("x"), n("y"));
    if let (Some(px), Some(py)) = (v.get("px").and_then(|x| x.as_i64()), v.get("py").and_then(|x| x.as_i64())) {
        let screens: Vec<Screen> = monitors
            .iter()
            .map(|m| {
                let wa = m.work_area();
                Screen { x: wa.position.x, y: wa.position.y, width: wa.size.width, height: wa.size.height, scale: m.scale_factor() }
            })
            .collect();
        // The visible (inner) corner, saved since 4.5.1: the outer one includes the invisible
        // frame, and fitting it moved a window kept at the left edge 8 px right on every start.
        let inset = match (v.get("ix").and_then(|x| x.as_i64()), v.get("iy").and_then(|x| x.as_i64())) {
            (Some(ix), Some(iy)) => ((ix - px) as i32, (iy - py) as i32),
            _ => (0, 0),
        };
        if let Some((f, corner)) = restore_physical_inset(px as i32, py as i32, inset, n("width"), n("height"), &screens) {
            RESTORED_SAVED_STATE.store(true, std::sync::atomic::Ordering::Release);
            log::info!("[window] start: saved {px},{py} {}x{} -> corner {},{} {}x{} (logical){}", n("width").unwrap_or(0.0), n("height").unwrap_or(0.0), corner.0, corner.1, f.width, f.height, if maximized { ", maximized" } else { "" });
            return InitialWindow { width: f.width, height: f.height, x: None, y: None, physical: Some(corner), maximized, min_width: f.min_width, min_height: f.min_height };
        }
        log::info!("[window] start: the saved monitor is gone, centred on the primary one");
        // That monitor is gone: centre on the primary one (below).
        sx = None;
        sy = None;
    }
    let inside = |r: &descall_shell::occlusion::Rect| matches!((sx, sy), (Some(x), Some(y)) if x >= r.x - 8.0 && y >= r.y - 8.0 && x < r.x + r.width && y < r.y + r.height);
    let saved_monitor = monitors.iter().map(to_rect).find(|r| inside(r));
    let on_screen = saved_monitor.is_some();
    let work = saved_monitor.or_else(|| app.primary_monitor().ok().flatten().map(|m| to_rect(&m)));
    let f = descall_shell::occlusion::fit_bounds_to_work_area(sx.filter(|_| on_screen), sy.filter(|_| on_screen), n("width"), n("height"), work, MIN_W, MIN_H);
    if v.get("width").is_some() {
        RESTORED_SAVED_STATE.store(true, std::sync::atomic::Ordering::Release);
    }
    InitialWindow { width: f.width, height: f.height, x: f.x, y: f.y, physical: None, maximized, min_width: f.min_width, min_height: f.min_height }
}

/// A monitor's work area in physical pixels and its scale factor.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Screen {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale: f64,
}

/// Restore from a saved physical corner: the monitor whose work area holds the visible corner
/// (outer corner + `inset`, the saved frame offset; a few pixels of slack), the bounds fitted
/// into that work area in its own logical units, and the outer corner back in physical
/// pixels (descall_shell::window_fit::restore_saved). None when no monitor holds it
/// (unplugged, resolution changed): the caller centres on the primary one.
pub fn restore_physical_inset(px: i32, py: i32, inset: (i32, i32), width: Option<f64>, height: Option<f64>, screens: &[Screen]) -> Option<(descall_shell::occlusion::Fitted, (i32, i32))> {
    use descall_shell::window_fit::{restore_saved, PxRect, Screen as FitScreen};
    let list: Vec<FitScreen> = screens.iter().map(|s| FitScreen { work: PxRect::new(s.x, s.y, s.width as i32, s.height as i32), scale: s.scale }).collect();
    restore_saved((px, py), inset, width, height, &list, MIN_W, MIN_H)
}

/// The window opened from a saved window-state.json (the shell put it back itself; the
/// Descall+ session restore leaves the main window alone then).
static RESTORED_SAVED_STATE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn restored_saved_state() -> bool {
    RESTORED_SAVED_STATE.load(std::sync::atomic::Ordering::Acquire)
}

fn save_window_state<R: Runtime>(w: &WebviewWindow<R>) {
    let Some(path) = state_file(w.app_handle()) else { return };
    if w.is_minimized().unwrap_or(false) {
        return;
    }
    let maximized = w.is_maximized().unwrap_or(false);
    let mut v = std::fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok()).unwrap_or(json!({}));
    if !maximized {
        let s = w.scale_factor().unwrap_or(1.0);
        // The size before a Snap (Electron getNormalBounds); the live rect elsewhere.
        let bounds = normal_placement(w).or_else(|| match (w.outer_position(), w.inner_size()) {
            (Ok(p), Ok(sz)) => Some((p.x, p.y, sz.width, sz.height)),
            _ => None,
        });
        if let Some((px, py, width, height)) = bounds {
            // Inner (visible) corner = outer corner + the frame offset (restore_saved).
            if let (Ok(o), Ok(i)) = (w.outer_position(), w.inner_position()) {
                v["ix"] = json!(px + (i.x - o.x));
                v["iy"] = json!(py + (i.y - o.y));
            }
            v["x"] = json!((px as f64 / s).round());
            v["y"] = json!((py as f64 / s).round());
            v["width"] = json!((width as f64 / s).round());
            v["height"] = json!((height as f64 / s).round());
            v["px"] = json!(px);
            v["py"] = json!(py);
        }
    }
    v["maximized"] = json!(maximized);
    // Flushed temp file + rename: a crash or power cut during the write left a truncated
    // window-state.json and the window came back at the default size and place.
    let _ = descall_shell::durable::replace(&path, v.to_string().as_bytes());
}

/// The window's normal rectangle from its placement (physical screen px, inner size): for a
/// window docked with Snap this is the size it had before, as Electron's getNormalBounds
/// (descall_shell::snap::normal_bounds). None off Windows or when Windows does not answer.
fn normal_placement<R: Runtime>(w: &WebviewWindow<R>) -> Option<(i32, i32, u32, u32)> {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromRect, MONITORINFO, MONITOR_DEFAULTTONEAREST};
        use windows::Win32::UI::WindowsAndMessaging::{GetWindowPlacement, WINDOWPLACEMENT};
        let hwnd = HWND(w.hwnd().ok()?.0 as *mut core::ffi::c_void);
        let mut wp = WINDOWPLACEMENT { length: std::mem::size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
        unsafe { GetWindowPlacement(hwnd, &mut wp).ok()? };
        let r = wp.rcNormalPosition;
        let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if !unsafe { GetMonitorInfoW(MonitorFromRect(&r, MONITOR_DEFAULTTONEAREST), &mut mi) }.as_bool() {
            return None;
        }
        let offset = (mi.rcWork.left - mi.rcMonitor.left, mi.rcWork.top - mi.rcMonitor.top);
        let (outer, inner) = (w.outer_size().ok()?, w.inner_size().ok()?);
        let frame = (outer.width as i32 - inner.width as i32, outer.height as i32 - inner.height as i32);
        descall_shell::snap::normal_bounds((r.left, r.top, r.right, r.bottom), offset, frame)
    }
    #[cfg(not(windows))]
    {
        let _ = w;
        None
    }
}

/// main.cjs saveWindowStateSoon: a drag or a resize fires Moved / Resized many times a second;
/// write window-state.json once the window has been still for 400 ms, not on every event (each
/// write read and rewrote the file on the UI thread while the user dragged the window).
static SAVE_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
pub const SAVE_STATE_DEBOUNCE_MS: u64 = 400;

fn save_window_state_soon<R: Runtime>(w: &WebviewWindow<R>) {
    use std::sync::atomic::Ordering;
    let gen = SAVE_GEN.fetch_add(1, Ordering::AcqRel) + 1;
    let w = w.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(SAVE_STATE_DEBOUNCE_MS)).await;
        if SAVE_GEN.load(Ordering::Acquire) == gen {
            save_window_state(&w);
        }
    });
}

// ---- cold start (launchVisibility.cjs) --------------------------------------------------------

pub(crate) const RELAUNCH_MARKER: &str = "updater-relaunch.json";

/// Written right before a restart the user asked for: the relaunched app comes back the way
/// the user left it (shown, tray or minimized), once, within 15 minutes.
pub fn write_relaunch_marker<R: Runtime>(app: &AppHandle<R>) {
    write_relaunch_marker_as(app, descall_shell::launch::Relaunch::AsLeft);
}

/// Written right before an update install: a quiet one (the deferral's own choice) comes back
/// minimized or in the tray, never in front (main.cjs installQuietly); see
/// descall_shell::launch::relaunch_mode.
pub fn write_relaunch_marker_as<R: Runtime>(app: &AppHandle<R>, kind: descall_shell::launch::Relaunch) {
    use descall_shell::launch::{relaunch_mode, BackgroundMode};
    let Some(dir) = crate::state::data_dir(app) else { return };
    let (visible, minimized) = crate::state::main_window(app).map(|w| (w.is_visible().unwrap_or(true), w.is_minimized().unwrap_or(false))).unwrap_or((true, false));
    let mode = match relaunch_mode(kind, visible, minimized) {
        Some(BackgroundMode::Hidden) => "hidden",
        Some(BackgroundMode::Minimized) => "minimized",
        None => "shown",
    };
    let _ = std::fs::write(dir.join(RELAUNCH_MARKER), json!({ "mode": mode, "at": crate::state::now_ms() }).to_string());
}

/// The install did not start after all: a manual launch must not read the marker.
pub fn clear_relaunch_marker<R: Runtime>(app: &AppHandle<R>) {
    if let Some(dir) = crate::state::data_dir(app) {
        let _ = std::fs::remove_file(dir.join(RELAUNCH_MARKER));
    }
}

pub fn cold_start<R: Runtime>(app: &AppHandle<R>, argv: &[String]) -> descall_shell::launch::ColdStart {
    use descall_shell::launch::{decide_cold_start, is_fresh_relaunch_marker, BackgroundMode};
    let (mut mode, mut fresh) = (None, false);
    if let Some(p) = crate::state::data_dir(app).map(|d| d.join(RELAUNCH_MARKER)) {
        if let Ok(text) = std::fs::read_to_string(&p) {
            let v: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
            fresh = is_fresh_relaunch_marker(v.get("at").and_then(|a| a.as_i64()), crate::state::now_ms() as i64);
            mode = match v.get("mode").and_then(|m| m.as_str()) {
                Some("hidden") => Some(BackgroundMode::Hidden),
                Some("minimized") => Some(BackgroundMode::Minimized),
                _ => None,
            };
        }
        let _ = std::fs::remove_file(&p); // one-shot
    }
    decide_cold_start(argv, mode, fresh)
}

/// Same rule as electron/appTrust.cjs: only the app origin navigates in-app; everything
/// else opens in the default browser (the shim's link handler and on_new_window).
pub fn is_app_url(url: &tauri::Url) -> bool {
    descall_shell::trust::is_app_url(url.as_str(), crate::state::is_dev())
}

/// Main window will-navigate (main.cjs): only the app navigates in place. A web or mail link
/// the page navigates to by itself (location.assign, a form, a link the shim's click handler
/// did not see) opens in the default browser, as openExternalSafely did; it used to do nothing.
pub fn main_navigation<R: Runtime>(app: &AppHandle<R>, url: &tauri::Url) -> bool {
    if is_app_url(url) {
        return true;
    }
    if descall_shell::trust::is_safe_external_url(url.as_str()) {
        use tauri_plugin_opener::OpenerExt;
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    } else {
        // Redact before cutting: a token cut in half no longer looks like one.
        log::warn!("[nav] not opening will-navigate: {}", descall_shell::secrets::redact(url.as_str()).chars().take(120).collect::<String>());
    }
    false
}

/// window.open / target=_blank from an app window (main, pop-outs, account windows, call and
/// sidebar portals) that is not a portal or an admin route: web and mail links go to the
/// default browser by the same rule everywhere (trust::main_window_open: http, https and
/// mailto, never the app or shell origin, never file:, javascript: or other schemes). Nothing
/// ever opens inside the app. Pop-outs and portals used to open any https URL (the app's own
/// pages included) and no mail link; account windows opened nothing at all.
pub fn open_external_window<R: Runtime>(app: &AppHandle<R>, url: &tauri::Url) {
    if descall_shell::trust::main_window_open(url.as_str()) == descall_shell::trust::WindowOpen::External {
        use tauri_plugin_opener::OpenerExt;
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}

// ---- window events ---------------------------------------------------------------------------

/// The main window's outer rect, inner (visible) rect and scale factor, physical pixels.
fn window_rects<R: Runtime>(w: &WebviewWindow<R>) -> Option<(descall_shell::window_fit::PxRect, descall_shell::window_fit::PxRect, f64)> {
    use descall_shell::window_fit::PxRect;
    let (o, os) = (w.outer_position().ok()?, w.outer_size().ok()?);
    let (i, is) = (w.inner_position().ok()?, w.inner_size().ok()?);
    Some((PxRect::new(o.x, o.y, os.width as i32, os.height as i32), PxRect::new(i.x, i.y, is.width as i32, is.height as i32), w.scale_factor().unwrap_or(1.0)))
}

/// Work area (physical) and scale of the monitor the window is on, and a key for it.
fn window_monitor<R: Runtime>(w: &WebviewWindow<R>) -> Option<(descall_shell::window_fit::PxRect, f64, String)> {
    let m = w.current_monitor().ok().flatten()?;
    let wa = m.work_area();
    let key = format!("{}:{}:{}", m.name().cloned().unwrap_or_default(), wa.position.x, wa.position.y);
    Some((descall_shell::window_fit::PxRect::new(wa.position.x, wa.position.y, wa.size.width as i32, wa.size.height as i32), m.scale_factor(), key))
}

/// One main.log line for every size / position change the shell makes to the main window
/// (descall_shell::window_fit::change_line): the reason, the outer rect before and the one
/// asked for (physical px) and the DPI. Owner reports ("the window shrank and moved by
/// itself") are read from these lines.
pub(crate) fn log_main_change<R: Runtime>(w: &WebviewWindow<R>, reason: &str, new_outer: Option<descall_shell::window_fit::PxRect>) {
    let rects = window_rects(w);
    let scale = rects.map(|r| r.2).unwrap_or_else(|| w.scale_factor().unwrap_or(1.0));
    log::info!("{}", descall_shell::window_fit::change_line(reason, rects.map(|r| r.0), new_outer, scale));
}

/// main.cjs containRestoredWindow (on 'unmaximize' and 'restore', and after a display change):
/// a restored window whose VISIBLE rect hangs past the work area of its monitor is pulled back
/// inside it, smaller if it must be (descall_shell::window_fit::contain_plan; physical pixels,
/// inner size). `display`: the pull comes from a display change, so the size and place it
/// takes away are kept and given back when that monitor layout returns (give_back).
fn contain_restored<R: Runtime>(w: &WebviewWindow<R>, reason: &str, display: bool) {
    use descall_shell::window_fit::{contain_plan, Kept, PxRect};
    if w.is_maximized().unwrap_or(false) || w.is_fullscreen().unwrap_or(false) || w.is_minimized().unwrap_or(false) || in_move_size_loop() {
        return;
    }
    let (Some((outer, inner, win_scale)), Some((work, scale, _))) = (window_rects(w), window_monitor(w)) else { return };
    let Some(p) = contain_plan(inner, outer, work, scale, MIN_W, MIN_H) else { return };
    if display {
        let mut kept = KEPT.lock().unwrap_or_else(|e| e.into_inner());
        // A second pull while one is kept keeps the first (the user's own) rect.
        if kept.is_none() {
            let s = if win_scale > 0.0 { win_scale } else { 1.0 };
            *kept = Some(Kept { before: inner, before_scale: scale, ours_dip: (p.inner_width as f64 / s, p.inner_height as f64 / s), at_ms: now_ms() });
        }
    }
    let new_outer = PxRect::new(p.outer_x, p.outer_y, p.inner_width as i32 + (outer.width - inner.width), p.inner_height as i32 + (outer.height - inner.height));
    log_main_change(w, reason, Some(new_outer));
    note_self_move();
    apply_min_size(w, p.min_width, p.min_height);
    let _ = w.set_size(tauri::PhysicalSize::new(p.inner_width, p.inner_height));
    let _ = w.set_position(tauri::PhysicalPosition::new(p.outer_x, p.outer_y));
}

/// The rect a display change took from the window (contain_restored with `display`).
static KEPT: std::sync::Mutex<Option<descall_shell::window_fit::Kept>> = std::sync::Mutex::new(None);

/// Display changes, wake and lock (descall_shell::window_fit::DisplayCalm).
static CALM: std::sync::Mutex<descall_shell::window_fit::DisplayCalm> = std::sync::Mutex::new(descall_shell::window_fit::DisplayCalm { last_change_ms: 0, locked: false });

/// Display-driven fits may run now (not locked, layout still for DISPLAY_SETTLE_MS). The
/// Descall+ window rescue asks this too.
pub fn displays_settled() -> bool {
    CALM.lock().unwrap_or_else(|e| e.into_inner()).ready(now_ms())
}

/// The session is locked (power watcher).
pub fn session_locked() -> bool {
    CALM.lock().unwrap_or_else(|e| e.into_inner()).locked
}

/// From the power watcher (descall_shell::power::window_note): a display change, wake, lock or
/// unlock. The main window is fitted once the layout has settled, never while locked.
pub fn note_window_event<R: Runtime>(app: &AppHandle<R>, note: descall_shell::power::WindowNote) {
    use descall_shell::power::WindowNote;
    {
        let mut calm = CALM.lock().unwrap_or_else(|e| e.into_inner());
        match note {
            WindowNote::DisplayChanged => calm.note_change(now_ms()),
            WindowNote::Locked => calm.set_locked(true, now_ms()),
            WindowNote::Unlocked => calm.set_locked(false, now_ms()),
        }
    }
    log::info!("[window] {note:?}: display-driven fits wait {} ms", descall_shell::window_fit::DISPLAY_SETTLE_MS);
    if note != WindowNote::Locked {
        if let Some(w) = crate::state::main_window(app) {
            fit_minimum_soon(&w, false);
        }
    }
}

/// A rect a display change took is given back once its monitor layout is there again
/// (descall_shell::window_fit::give_back). True when it was.
fn give_back_kept<R: Runtime>(w: &WebviewWindow<R>) -> bool {
    use descall_shell::window_fit::{give_back, GiveBack, PxRect, Screen};
    let Some(kept) = *KEPT.lock().unwrap_or_else(|e| e.into_inner()) else { return false };
    let Some((outer, inner, scale)) = window_rects(w) else { return false };
    let pinned = w.is_maximized().unwrap_or(false) || w.is_minimized().unwrap_or(false) || w.is_fullscreen().unwrap_or(false);
    let screens: Vec<Screen> = w
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let wa = m.work_area();
            Screen { work: PxRect::new(wa.position.x, wa.position.y, wa.size.width as i32, wa.size.height as i32), scale: m.scale_factor() }
        })
        .collect();
    match give_back(&kept, inner, scale, pinned, &screens, now_ms()) {
        GiveBack::Wait => false,
        GiveBack::Drop => {
            log::info!("[window] kept size from the last display change dropped (changed since)");
            *KEPT.lock().unwrap_or_else(|e| e.into_inner()) = None;
            false
        }
        GiveBack::Restore(r) => {
            *KEPT.lock().unwrap_or_else(|e| e.into_inner()) = None;
            // The frame at the target DPI may differ: set the outer corner from today's frame
            // and let the second pass of the fit correct a pixel if it must.
            let (fx, fy) = (inner.x - outer.x, inner.y - outer.y);
            let new_outer = PxRect::new(r.x - fx, r.y - fy, r.width + (outer.width - inner.width), r.height + (outer.height - inner.height));
            log_main_change(w, "display layout back: size and place before the display change", Some(new_outer));
            note_self_move();
            let _ = w.set_position(tauri::PhysicalPosition::new(r.x - fx, r.y - fy));
            let _ = w.set_size(tauri::PhysicalSize::new(r.width as u32, r.height as u32));
            true
        }
    }
}

/// The user dragged or sized the window: a kept rect is theirs no more.
fn forget_kept_on_user_move() {
    if in_move_size_loop() {
        let mut kept = KEPT.lock().unwrap_or_else(|e| e.into_inner());
        if kept.take().is_some() {
            log::info!("[window] kept size from the last display change dropped (the user moved the window)");
        }
    }
}

/// main.cjs fitMinimumToDisplay: the minimum size follows the monitor the window is on
/// (descall_shell::occlusion::minimum_size_for_work_area), then a window that now overflows
/// that monitor's work area is pulled back inside it. The 1200 px floor was fitted only to the
/// monitor the app started on: moved to a 1080 px portrait monitor and snapped, the window
/// stayed wider than the screen and hung off its left edge (owner report, Dec 2026).
///
/// `moved` = false is a display change (scale factor, monitor added / removed, wake, unlock):
/// it waits until the layout settled (DisplayCalm), gives back a rect an earlier display change
/// took, and only then contains.
fn fit_minimum_to_monitor<R: Runtime>(w: &WebviewWindow<R>, moved: bool) {
    use descall_shell::occlusion::{minimum_size_for_work_area, move_fit_plan, MoveFit, Rect};
    use descall_shell::window_fit::overflow_dip;
    // While the layout is changing (or locked) Windows itself is moving windows around: wait.
    let wait = CALM.lock().unwrap_or_else(|e| e.into_inner()).wait_ms(now_ms());
    match wait {
        None => return, // locked: the unlock schedules the fit
        Some(ms) if ms > 0 => {
            fit_minimum_later(w, moved, ms);
            return;
        }
        _ => {}
    }
    if !moved && give_back_kept(w) {
        return;
    }
    let (Some((_, inner, _)), Some((work, s, key))) = (window_rects(w), window_monitor(w)) else { return };
    // Same plan as Electron (windowOcclusion.cjs moveFitPlan): a moved window is pulled back
    // only when it landed on another monitor and hangs past it; our own move is not a move.
    let plan = {
        let mut last = LAST_FIT_MONITOR.lock().unwrap_or_else(|e| e.into_inner());
        let changed = last.as_ref().is_some_and(|k| *k != key);
        let plan = move_fit_plan(moved, changed, overflow_dip(inner, work, s), since_self_move_ms());
        if plan == MoveFit::Skip {
            return;
        }
        *last = Some(key);
        plan
    };
    let logical = Rect { x: work.x as f64 / s, y: work.y as f64 / s, width: work.width as f64 / s, height: work.height as f64 / s };
    let (mw, mh) = minimum_size_for_work_area(Some(logical), MIN_W, MIN_H);
    apply_min_size(w, mw, mh);
    if plan == MoveFit::Contain {
        if moved {
            contain_restored(w, "moved to another monitor past its work area", false);
        } else {
            contain_restored(w, "display change: past the work area", true);
        }
    }
}

/// A fit once the monitor layout has been still long enough (one pending per kind).
static FIT_LATER_GEN: [std::sync::atomic::AtomicU64; 2] = [std::sync::atomic::AtomicU64::new(0), std::sync::atomic::AtomicU64::new(0)];

fn fit_minimum_later<R: Runtime>(w: &WebviewWindow<R>, moved: bool, ms: u64) {
    use std::sync::atomic::Ordering;
    let slot = &FIT_LATER_GEN[moved as usize];
    let gen = slot.fetch_add(1, Ordering::AcqRel) + 1;
    let w = w.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(ms)).await;
        if FIT_LATER_GEN[moved as usize].load(Ordering::Acquire) != gen {
            return;
        }
        let target = w.clone();
        let _ = w.run_on_main_thread(move || {
            if FIT_LATER_GEN[moved as usize].load(Ordering::Acquire) == gen {
                fit_minimum_to_monitor(&target, moved);
            }
        });
    });
}

static LAST_FIT_MONITOR: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

/// The minimum size the main window has now, and one waiting for the window to be restored.
static MIN_APPLIED: std::sync::Mutex<Option<(f64, f64)>> = std::sync::Mutex::new(None);
static MIN_PENDING: std::sync::Mutex<Option<(f64, f64)>> = std::sync::Mutex::new(None);

/// The builder's min_inner_size (main.rs): the minimum the window was created with.
pub fn note_min_size(width: f64, height: f64) {
    *MIN_APPLIED.lock().unwrap_or_else(|e| e.into_inner()) = Some((width, height));
}

/// The only set_min_size of the main window (descall_shell::occlusion::min_size_step): tao
/// re-applies the size and un-maximizes on every call, so it runs only for a real change on a
/// normal window; otherwise the value waits for the next unmaximize / restore.
fn apply_min_size<R: Runtime>(w: &WebviewWindow<R>, width: f64, height: f64) {
    use descall_shell::occlusion::{min_size_step, MinSizeStep};
    // Read before the guards below (no window getter while a mutex is held: lock_scope.rs).
    let (rect, scale) = window_rects(w).map(|r| (Some(r.0), r.2)).unwrap_or((None, 1.0));
    let mut applied = MIN_APPLIED.lock().unwrap_or_else(|e| e.into_inner());
    let step = min_size_step(
        *applied,
        (width, height),
        w.is_maximized().unwrap_or(false),
        w.is_minimized().unwrap_or(false),
        w.is_fullscreen().unwrap_or(false),
    );
    let mut pending = MIN_PENDING.lock().unwrap_or_else(|e| e.into_inner());
    match step {
        MinSizeStep::Keep => *pending = None,
        MinSizeStep::Later => *pending = Some((width, height)),
        MinSizeStep::Apply => {
            *pending = None;
            *applied = Some((width, height));
            // tao re-applies the size with it (set_min_inner_size): logged like a size change.
            log::info!("{}", descall_shell::window_fit::change_line(&format!("minimum size {width}x{height} (logical)"), rect, rect, scale));
            let _ = w.set_min_size(Some(tauri::LogicalSize::new(width, height)));
        }
    }
}

/// A minimum that arrived while the window was maximized or minimized, now that it is not.
fn apply_pending_min_size<R: Runtime>(w: &WebviewWindow<R>) {
    let pending = *MIN_PENDING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((width, height)) = pending {
        apply_min_size(w, width, height);
    }
}
static LAST_SELF_MOVE_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn note_self_move() {
    LAST_SELF_MOVE_MS.store(now_ms(), std::sync::atomic::Ordering::Release);
}

fn since_self_move_ms() -> u64 {
    let at = LAST_SELF_MOVE_MS.load(std::sync::atomic::Ordering::Acquire);
    if at == 0 { u64::MAX } else { now_ms().saturating_sub(at) }
}

/// Moved fires many times while the window is dragged: fit once it has been still for 400 ms
/// and the drag (move / size loop) is over, like Electron's 'moved' at the end of a move.
/// One pending fit per kind (moved / display): a Moved while a display fit waits (Windows
/// relocating the window) must not cancel it.
static FIT_GEN: [std::sync::atomic::AtomicU64; 2] = [std::sync::atomic::AtomicU64::new(0), std::sync::atomic::AtomicU64::new(0)];

fn fit_minimum_soon<R: Runtime>(w: &WebviewWindow<R>, moved: bool) {
    use std::sync::atomic::Ordering;
    let gen = FIT_GEN[moved as usize].fetch_add(1, Ordering::AcqRel) + 1;
    let w = w.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(SAVE_STATE_DEBOUNCE_MS)).await;
        if FIT_GEN[moved as usize].load(Ordering::Acquire) != gen {
            return;
        }
        // GetGUIThreadInfo (in_move_size_loop) and the window calls belong on the UI thread.
        let target = w.clone();
        let _ = w.run_on_main_thread(move || {
            if FIT_GEN[moved as usize].load(Ordering::Acquire) != gen {
                return;
            }
            if in_move_size_loop() {
                fit_minimum_soon(&target, moved); // still dragging: try again once it is still
            } else {
                fit_minimum_to_monitor(&target, moved);
            }
        });
    });
}

/// The user is dragging or sizing the window (a maximized window dragged off its title bar is
/// restored inside that loop): moving it then would fight the drag; the drag ends where the
/// user puts it.
fn in_move_size_loop() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::System::Threading::GetCurrentThreadId;
        use windows::Win32::UI::WindowsAndMessaging::{GetGUIThreadInfo, GUITHREADINFO, GUI_INMOVESIZE};
        let mut info = GUITHREADINFO { cbSize: std::mem::size_of::<GUITHREADINFO>() as u32, ..Default::default() };
        GetGUIThreadInfo(GetCurrentThreadId(), &mut info).is_ok() && (info.flags.0 & GUI_INMOVESIZE.0) != 0
    }
    #[cfg(not(windows))]
    false
}

fn publish_content_box<R: Runtime>(w: &WebviewWindow<R>) {
    crate::state::to_main(w.app_handle(), "window:content-box", crate::commands::window::content_box(w));
}

fn visibility<R: Runtime>(w: &WebviewWindow<R>, backgrounded: bool) {
    crate::state::to_main(w.app_handle(), "app:visibility", json!({ "backgrounded": backgrounded }));
    // Tray / minimized for a while without a call: WebView2 memory target low (webview.rs).
    crate::webview::update_main_memory(w.app_handle());
}

/// The page loaded while the window is in the tray or minimized (sign-in autostart with
/// --hidden, a reload while hidden): no hide / minimize event follows for it, so the page took
/// itself for on screen (Electron the same): its animations ran in the tray and a DM in an open
/// chat was marked read while nobody looked. Told twice, once the page had time to listen; a
/// window shown meanwhile is left alone (show_main sends backgrounded:false).
pub fn tell_page_if_away<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        for wait_ms in [2_000u64, 6_000] {
            tokio::time::sleep(std::time::Duration::from_millis(wait_ms)).await;
            let Some(w) = crate::state::main_window(&app) else { return };
            let away = !w.is_visible().unwrap_or(true) || w.is_minimized().unwrap_or(false);
            if !away {
                return;
            }
            visibility(&w, true);
        }
    });
}

/// Same file name as main.cjs (userData/background-notice-shown).
const BACKGROUND_NOTICE: &str = "background-notice-shown";

/// True the first time only: writes the marker in `dir` and answers whether it was new.
/// A marker that cannot be written still answers true once per run of the caller.
pub fn background_notice_due(dir: &std::path::Path) -> bool {
    let marker = dir.join(BACKGROUND_NOTICE);
    if marker.exists() {
        return false;
    }
    let _ = std::fs::write(&marker, crate::state::now_ms().to_string());
    true
}

/// First close to the tray: "Descall keeps running in the background" (main.cjs showed it
/// once; the Tauri shell hid the window without a word). Off the event-loop thread, since
/// the capsule is a new window.
fn background_notice_once<R: Runtime>(app: &AppHandle<R>) {
    let Some(dir) = crate::state::data_dir(app) else { return };
    // A user moved over from Electron already saw it there (same marker in %APPDATA%\Descall).
    // (Descall Dev is its own app: it tells its own users once.)
    let seen_in_electron = descall_shell::channel::CURRENT.electron_migration
        && app.path().data_dir().ok().is_some_and(|d| d.join(descall_migrate::paths::ELECTRON_USER_DATA).join(BACKGROUND_NOTICE).exists());
    if !background_notice_due(&dir) || seen_in_electron {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let body = crate::state::et(&app, "notice.background", &[]);
        let _ = crate::commands::notify::show_capsule(&app, descall_shell::channel::CURRENT.product_name, &json!({ "body": body, "tag": "descall-background", "data": { "type": "announcement" } }));
    });
}

pub fn bind_window_events<R: Runtime>(w: &WebviewWindow<R>) {
    let win = w.clone();
    // Electron sent backgrounded:false on 'show' and 'restore' as well as 'focus'. Tauri only
    // had Focused(true): a window restored without activation (Win+D twice, a taskbar
    // thumbnail) kept html.app-backgrounded, every CSS animation stayed paused at frame 0
    // and Settings > Magaza showed an empty body (its cards fade in).
    w.on_window_event(move |e| {
        // Breadcrumb for the main-thread hang watch (errors.rs).
        crate::errors::crumb(window_event_label(e));
        on_main_window_event(&win, e);
        crate::errors::crumb_done();
    });
}

fn on_main_window_event<R: Runtime>(win: &WebviewWindow<R>, e: &WindowEvent) {
    let app = win.app_handle();
    {
        match e {
            WindowEvent::CloseRequested { api, .. } => {
                if crate::state::shell(app).quitting.load(std::sync::atomic::Ordering::Acquire) {
                    return;
                }
                // Close hides to the tray (main.cjs 'close'); without a tray it minimizes.
                api.prevent_close();
                save_window_state(&win);
                if crate::state::shell(app).has_tray.load(std::sync::atomic::Ordering::Acquire) {
                    let _ = win.hide();
                    background_notice_once(app);
                } else {
                    let _ = win.minimize();
                }
                visibility(&win, true);
                // mainWindow 'hide' / 'minimize': check for an update (tryBackgroundCheck).
                crate::commands::updates::on_window_away(app, descall_shell::deferral::AwayTrigger::Hide);
            }
            WindowEvent::Resized(_) => {
                let maximized = win.is_maximized().unwrap_or(false);
                let changed = {
                    let sh = crate::state::shell(app);
                    let mut last = sh.last_maximized.lock().unwrap();
                    let changed = *last != Some(maximized);
                    *last = Some(maximized);
                    changed
                };
                if changed {
                    crate::state::to_main(app, "window:maximized", maximized);
                    if !maximized {
                        apply_pending_min_size(&win);
                        contain_restored(&win, "unmaximized past the work area", false); // mainWindow 'unmaximize'
                    }
                }
                let minimized = win.is_minimized().unwrap_or(false);
                let was_minimized = crate::state::shell(app).minimized.swap(minimized, std::sync::atomic::Ordering::AcqRel);
                if minimized {
                    if !was_minimized {
                        visibility(&win, true); // mainWindow 'minimize'
                        crate::commands::updates::on_window_away(app, descall_shell::deferral::AwayTrigger::Minimize);
                    }
                } else {
                    // mainWindow 'restore' sent app:visibility false on its own, focus or not:
                    // a restore without the focus (foreground lock) kept the page's animations
                    // paused. Not for a window restored while hidden to the tray.
                    if was_minimized && win.is_visible().unwrap_or(false) {
                        visibility(&win, false);
                    }
                    if was_minimized {
                        apply_pending_min_size(&win);
                        contain_restored(&win, "restored past the work area", false); // mainWindow 'restore'
                    }
                    forget_kept_on_user_move();
                    publish_content_box(&win);
                    save_window_state_soon(&win);
                }
            }
            WindowEvent::Moved(_) => {
                publish_content_box(&win);
                save_window_state_soon(&win);
                forget_kept_on_user_move();
                fit_minimum_soon(&win, true); // mainWindow 'moved': the minimum size of this monitor
            }
            WindowEvent::Focused(true) => {
                visibility(&win, false);
                // Shown again from the tray: a new taskbar button, without the overlay badge.
                crate::taskbar::refresh(app, true);
            }
            // mainWindow 'blur': an update check, at most every 15 minutes.
            WindowEvent::Focused(false) => crate::commands::updates::on_window_away(app, descall_shell::deferral::AwayTrigger::Blur),
            WindowEvent::ScaleFactorChanged { scale_factor, .. } => {
                log::info!("[window] scale factor now {} % (dpi {})", (scale_factor * 100.0).round(), (scale_factor * 96.0).round());
                // A DPI change is a display change: the fit waits for the layout to settle. Not
                // when the user drags the window onto a monitor with another scale.
                if !in_move_size_loop() {
                    CALM.lock().unwrap_or_else(|e| e.into_inner()).note_change(now_ms());
                }
                publish_content_box(&win);
                fit_minimum_soon(&win, false); // screen 'display-metrics-changed'
                crate::taskbar::refresh(app, false); // badge redrawn at the new scale factor
            }
            _ => {}
        }
    }
}

/// Breadcrumb names (after the handler: the shim tests read the handler's arms in order).
fn window_event_label(e: &WindowEvent) -> &'static str {
    match e {
        WindowEvent::Focused(true) => "main window: focused",
        WindowEvent::Focused(false) => "main window: blurred",
        WindowEvent::Resized(..) => "main window: resized",
        WindowEvent::Moved(..) => "main window: moved",
        WindowEvent::CloseRequested { .. } => "main window: close requested",
        WindowEvent::ScaleFactorChanged { .. } => "main window: scale factor changed",
        _ => "main window: event",
    }
}

// ---- paint watchdog (bootWatchdog.cjs) -------------------------------------------------------

/// A new main-frame document started loading: arm the paint watchdog for it.
pub fn arm_paint_watchdog<R: Runtime>(w: &WebviewWindow<R>) {
    use descall_shell::watchdog::{paint_watchdog_step, PaintStep};
    let app = w.app_handle().clone();
    let gen = {
        let sh = crate::state::shell(&app);
        let mut b = sh.boot.lock().unwrap();
        b.generation += 1;
        b.started_ms = crate::state::now_ms();
        b.painted = false;
        b.asked = false;
        b.generation
    };
    let win = w.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            let (step, elapsed, painted) = {
                let sh = crate::state::shell(&app);
                let b = sh.boot.lock().unwrap();
                if b.generation != gen {
                    return;
                }
                let elapsed = crate::state::now_ms().saturating_sub(b.started_ms);
                (paint_watchdog_step(b.painted, elapsed, b.reloads, b.asked), elapsed, b.painted)
            };
            match step {
                PaintStep::None if painted => return,
                PaintStep::None => {}
                PaintStep::Nudge => {
                    // Force a fresh frame (webContents.invalidate in Electron).
                    let _ = win.eval("requestAnimationFrame(function(){document.documentElement.style.transform='translateZ(0)';requestAnimationFrame(function(){document.documentElement.style.transform='';});});");
                }
                PaintStep::Reload => {
                    log::warn!("[boot] no paint after {elapsed} ms: clean reload");
                    crate::state::shell(&app).boot.lock().unwrap().reloads += 1;
                    crate::webview::clear_and_reload(&win, "paint-watchdog");
                    return;
                }
                PaintStep::Ask => {
                    crate::state::shell(&app).boot.lock().unwrap().asked = true;
                    // Hidden in the tray (Windows login auto-start): no "could not open" box out
                    // of nowhere at sign-in; main.cjs returned here too (!win.isVisible()).
                    if !win.is_visible().unwrap_or(false) {
                        log::warn!("[boot] no paint after {elapsed} ms while hidden: not asking");
                        return;
                    }
                    let title = crate::state::et(&app, "dialog.openFailed", &[]);
                    let detail = crate::state::et(&app, "dialog.openFailedDetail", &[]);
                    let retry = tauri::async_runtime::spawn_blocking(move || crate::webview::ask_retry(&title, &detail)).await.unwrap_or(false);
                    if retry {
                        crate::webview::clear_and_reload(&win, "user-retry");
                    } else {
                        crate::state::set_quitting(&app);
                        app.exit(0);
                    }
                    return;
                }
            }
        }
    });
}

/// Windows "Transparency effects" switch: tell the page when it flips. The thread waits for
/// a registry change notification (Electron: nativeTheme 'updated'); it polled every 3 s
/// before, waking the CPU for the whole run.
pub fn watch_reduced_transparency<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    std::thread::spawn(move || {
        let mut last = crate::platform::reduced_transparency();
        loop {
            if !crate::platform::wait_personalize_change() {
                std::thread::sleep(std::time::Duration::from_secs(3));
            }
            let now = crate::platform::reduced_transparency();
            if now != last {
                last = now;
                // Every window, as nativeTheme 'updated' did (BrowserWindow.getAllWindows): the
                // admin and Descall+ windows follow the switch too.
                use tauri::Emitter;
                let _ = app.emit("native-theme:reduced-transparency-changed", now);
            }
        }
    });
}

#[cfg(test)]
mod window_state_tests {
    use super::{restore_physical_inset, Screen};

    fn restore_physical(px: i32, py: i32, w: Option<f64>, h: Option<f64>, screens: &[Screen]) -> Option<(descall_shell::occlusion::Fitted, (i32, i32))> {
        restore_physical_inset(px, py, (0, 0), w, h, screens)
    }

    // Laptop 1920x1080 at 100 % (taskbar 40 px), external 3840x2160 at 150 % on its right.
    const LAPTOP: Screen = Screen { x: 0, y: 0, width: 1920, height: 1040, scale: 1.0 };
    const EXTERNAL: Screen = Screen { x: 1920, y: 0, width: 3840, height: 2100, scale: 1.5 };

    #[test]
    fn the_window_comes_back_on_the_scaled_monitor_it_was_on() {
        // Saved at physical (2400, 300) on the external screen. As a logical point (1600, 200)
        // that also lies inside the laptop's work area, which is where it used to reopen.
        let (f, corner) = restore_physical(2400, 300, Some(1400.0), Some(900.0), &[LAPTOP, EXTERNAL]).expect("on the external screen");
        assert_eq!(corner, (2400, 300));
        assert_eq!((f.width, f.height), (1400.0, 900.0));
    }

    #[test]
    fn a_window_hanging_off_the_work_area_is_pulled_back() {
        let (f, corner) = restore_physical(100, 900, Some(1400.0), Some(900.0), &[LAPTOP, EXTERNAL]).expect("on the laptop");
        assert_eq!(corner, (100, 140));
        assert_eq!((f.width, f.height), (1400.0, 900.0));
        // Bigger than the screen: shrinks to the work area, and so does the minimum size.
        let small = Screen { x: 0, y: 0, width: 1366, height: 728, scale: 1.0 };
        let (f, corner) = restore_physical(0, 0, Some(1600.0), Some(1000.0), &[small]).expect("on screen");
        assert_eq!((f.width, f.height, corner), (1366.0, 728.0, (0, 0)));
        assert!(f.min_width <= 1366.0 && f.min_height <= 728.0);
    }

    #[test]
    fn the_resize_border_corner_still_counts_as_on_screen() {
        let (_, corner) = restore_physical(-8, -8, Some(1400.0), Some(900.0), &[LAPTOP, EXTERNAL]).expect("slack for the border");
        assert_eq!(corner, (0, 0));
        // Same on the scaled screen: its border is 12 physical px.
        let top = Screen { x: 0, y: -2100, width: 3840, height: 2100, scale: 1.5 };
        let (_, corner) = restore_physical(-12, -2112, Some(1400.0), Some(900.0), &[LAPTOP, top]).expect("slack on the upper screen");
        assert_eq!(corner, (0, -2100));
    }

    #[test]
    fn the_background_notice_is_not_repeated_after_the_move() {
        let src = include_str!("boot.rs");
        let f = &src[src.find("fn background_notice_once").unwrap()..];
        let f = &f[..f.find("show_capsule").unwrap()];
        assert!(f.contains("ELECTRON_USER_DATA).join(BACKGROUND_NOTICE).exists()") && f.contains("|| seen_in_electron"));
    }

    #[test]
    fn the_background_notice_shows_once() {
        let dir = std::env::temp_dir().join(format!("descall-bg-notice-{}-{}", std::process::id(), crate::state::now_ms()));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(super::background_notice_due(&dir), "first close to the tray");
        assert!(!super::background_notice_due(&dir), "never again");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_window_at_the_left_edge_opens_there_again() {
        // Saved with its inner corner (4.5.1): the visible window starts at x = 0, the outer
        // corner 8 px left of it. It used to be moved 8 px right on every start.
        let (_, corner) = restore_physical_inset(-8, 0, (8, 0), Some(1400.0), Some(900.0), &[LAPTOP, EXTERNAL]).expect("on the laptop");
        assert_eq!(corner, (-8, 0));
    }

    #[test]
    fn an_unplugged_monitor_gives_none() {
        assert!(restore_physical(6000, 300, Some(1400.0), Some(900.0), &[LAPTOP, EXTERNAL]).is_none());
        assert!(restore_physical(-3000, 0, None, None, &[LAPTOP]).is_none());
        assert!(restore_physical(10, 10, None, None, &[]).is_none());
    }
}
