//! Descall desktop shell (Tauri 2). Replaces frontend/electron/main.cjs.
//!
//! The page (frontend/dist, unchanged) keeps calling `window.electronAPI.*`; the shim in
//! app/shim/electron-api-shim.js maps every preload.cjs member to a command below.
//! `window.descallPremium.invoke('premium:*')` goes to premium::premium_invoke (src/premium,
//! the Descall+ desktop features; its page bridge is app/shim/premium-shim.js).

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod admin;
#[cfg(target_os = "macos")]
mod app_menu;
mod assets;
mod boot;
mod commands;
mod errors;
mod jump_list;
mod logging;
mod migration;
mod package;
mod platform;
mod plugin_guard;
mod power;
mod premium;
mod premium_hooks;
#[cfg(windows)]
mod screenshare;
mod secure_store;
mod smoke;
mod snap;
mod state;
mod taskbar;
mod tls;
mod tray;
mod tray_menu;
mod update_watch;
mod webview;

use crate::platform::MacTitleBar;
use std::sync::OnceLock;

use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

/// Electron main.cjs appendSwitch list, as WebView2 browser arguments. Tauri's own defaults
/// (msWebOOUI,msPdfOOUI,msSmartScreenProtection) must be repeated when overriding, and every
/// window must pass the same string (one WebView2 environment).
/// SpareRendererForSitePerProcess (RAM, not in Electron): Chromium keeps one idle renderer
/// process warm for the next new window; the app is one origin with a handful of windows, so
/// that process (tens of MB) mostly waits. A new window (notification card, admin panel) starts
/// its renderer when it opens instead.
pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion,SpareRendererForSitePerProcess \
--autoplay-policy=no-user-gesture-required --disable-renderer-backgrounding \
--disable-background-timer-throttling --disable-backgrounding-occluded-windows";

/// The arguments every window of this run passes: BROWSER_ARGS, plus software rendering while
/// the GPU fallback is on (webview::init_gpu_mode, before the first window is built; WebView2
/// takes them once per environment, descall_shell::gpu_fallback).
static BROWSER_ARGS_RUN: OnceLock<String> = OnceLock::new();

pub fn browser_args() -> &'static str {
    BROWSER_ARGS_RUN.get().map(String::as_str).unwrap_or(BROWSER_ARGS)
}

/// Called once, before the main window is built.
pub fn set_browser_args(args: String) {
    let _ = BROWSER_ARGS_RUN.set(args);
}

pub const SHIM: &str = include_str!("../../shim/electron-api-shim.js");
const NATIVE_SHARE: &str = include_str!("../../shim/native-screen-share.js");

/// URL of a descall-shell:// page (served as https://descall-shell.localhost on Windows).
pub fn shell_url(page: &str) -> tauri::Url {
    tauri::Url::parse(&format!("{}://localhost/{page}", descall_shell::trust::SHELL_SCHEME)).expect("static shell url")
}

static APP: OnceLock<AppHandle> = OnceLock::new();

/// The app commands, behind the per-window policy (descall_shell::ipc_policy): the shell's own pages
/// (capsules, overlay, HUD, launcher, tray panel) reach their bridge's commands only.
fn guarded(inner: impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static) -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    move |invoke| {
        let label = invoke.message.webview_ref().label().to_string();
        if !descall_shell::ipc_policy::allowed(&label, invoke.message.command()) {
            log::warn!("[ipc] {label} may not call {}", invoke.message.command());
            invoke.resolver.reject("forbidden");
            return true;
        }
        // Tauri's local-origin test ignores the port: a page on <app host>:<port> (a local
        // server) must not reach app commands even if some navigation got there.
        if let Ok(url) = invoke.message.webview_ref().url() {
            if !descall_shell::ipc_policy::origin_allows_ipc(url.as_str(), state::is_dev()) {
                log::warn!("[ipc] {label}: refused {} from a page with a port", invoke.message.command());
                invoke.resolver.reject("forbidden");
                return true;
            }
        }
        // Breadcrumb for the main-thread hang watch (errors.rs): a sync command runs right here,
        // on the event loop, so a hang report names the command that never returned.
        errors::crumb(&format!("ipc {} ({label})", invoke.message.command()));
        let handled = inner(invoke);
        errors::crumb_done();
        handled
    }
}

/// Main-process errors reach the page (electronAPI.onMainError, scrubbed of paths) and the
/// log; a fatal panic (release builds abort) is forwarded on the next start (crate::errors).
fn install_panic_hook() {
    let default = std::panic::take_hook();
    // Crash file first: it is what reaches admin > Error logs and Sentry on the next start, and
    // the log line cannot be written when the panic came from inside the logger.
    std::panic::set_hook(Box::new(move |info| {
        errors::on_panic(info);
        log::error!("[main] panic: {info}");
        log::logger().flush();
        // A migrated first start that dies tells the migrator now (it rolls back at once).
        migration::fail(descall_migrate::app::codes::START_FAILED);
        default(info);
    }));
}

/// The compiled Tauri config belongs to this build's channel (descall_shell::channel): a binary
/// whose identifier and channel disagree would share data folders, the single-instance lock or
/// the updater feed with the other app. build.rs refuses such a build; this is the last guard.
fn channel_checked<R: tauri::Runtime>(ctx: tauri::Context<R>) -> tauri::Context<R> {
    let id = descall_shell::channel::CURRENT;
    assert_eq!(ctx.config().identifier, id.identifier, "Tauri identifier vs DESCALL_CHANNEL={}", id.channel);
    assert_eq!(ctx.config().product_name.as_deref(), Some(id.product_name), "Tauri productName vs DESCALL_CHANNEL={}", id.channel);
    ctx
}

fn main() {
    state::mark_main_thread();
    let argv: Vec<String> = std::env::args().collect();
    // The update roll back watcher (update_watch.rs): a copy of the previous build that only
    // watches the install, never a second app (no Tauri, no single-instance, no window).
    if let Some(pending) = descall_shell::rollback::watch_arg(&argv) {
        logging::init();
        update_watch::run_watch(&pending);
        return;
    }
    // Before any HTTP client exists (crash reports, the updater plugin, Descall+): reqwest is
    // built without a provider and panics if none is installed (crate::tls).
    tls::install_crypto_provider();
    logging::init();
    errors::init_early();
    // Microsoft Store install started at sign-in by its StartupTask: same as the Run value's
    // `--autostart --hidden` (package.rs).
    let argv = package::effective_argv(argv);
    if let Some(name) = package::package_full_name() {
        log::info!("[store] package {name}, AUMID {}", package::app_user_model_id());
    }
    // One taskbar button however Descall was started (before any window exists).
    platform::set_app_user_model_id();
    install_panic_hook();
    // Native crashes (no panic) leave the same crash file and a main.log line (errors.rs).
    errors::install_native_crash_filter();
    // Started by DescallMigrator (--migrated --migration-id <id>): health "started".
    migration::begin(&argv);
    // --descall-smoke-boot: CI's packaged boot check (smoke.rs), exits with the verdict.
    smoke::init(&argv);

    let app = tauri::Builder::default()
        // Second launch (shortcut, taskbar) raises the existing window: Electron second-instance.
        // A descall:// link in its argv goes to the running page (deep_link_take).
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(url) = descall_shell::deep_link::from_args(&argv) {
                state::deliver_deep_link(app, url);
            }
            jump_list::deliver(app, &argv); // taskbar jump list entry
            state::request_show(app);
        }))
        .plugin(plugin_guard::Guarded(tauri_plugin_deep_link::init()))
        .plugin(plugin_guard::Guarded(tauri_plugin_global_shortcut::Builder::new().build()))
        .plugin(plugin_guard::Guarded(tauri_plugin_notification::init()))
        .plugin(plugin_guard::Guarded(tauri_plugin_clipboard_manager::init()))
        .plugin(plugin_guard::Guarded(tauri_plugin_updater::Builder::new().build()))
        .plugin(plugin_guard::Guarded(tauri_plugin_opener::init()))
        // Descall+ (src/premium): after the import plugin, so its settings store opens on the
        // files the one-time Electron import just wrote.
        .plugin(boot::import_plugin())
        .plugin(premium::init())
        .manage(state::Shell::default())
        .manage(commands::notify::Notifications::default())
        .manage(commands::overlay::Overlay::default())
        .manage(commands::updates::Updates::default())
        .manage(commands::screen::ShareState::default())
        .manage(tray_menu::TrayMenu::default())
        .register_uri_scheme_protocol(descall_shell::trust::SHELL_SCHEME, |_ctx, req| {
            use tauri::http::{header, Response, StatusCode};
            let (status, mime, body) = match descall_shell::pages::serve(req.uri().path()) {
                Some((mime, body)) => (StatusCode::OK, mime, body),
                None => (StatusCode::NOT_FOUND, "text/plain", b"not found".to_vec()),
            };
            Response::builder()
                .status(status)
                .header(header::CONTENT_TYPE, mime)
                .header("Content-Security-Policy", descall_shell::pages::CSP)
                .header(header::CACHE_CONTROL, "no-store")
                .body(body)
                .unwrap_or_default()
        })
        .setup(move |app| {
            let handle = app.handle().clone();
            let _ = APP.set(handle.clone());
            errors::init(&handle);
            if let Some(url) = descall_shell::deep_link::from_args(&argv) {
                *state::shell(&handle).deep_link.lock().unwrap() = Some(url);
            }
            // Started from a taskbar jump list entry: the page takes the task once it runs.
            jump_list::note_cold_start(&argv);
            state::init_locale(&handle);
            tray_menu::load_snooze(&handle);
            // macOS: the menu bar's app / Edit / View / Window menus (Cmd+C / V / Q / H / W).
            #[cfg(target_os = "macos")]
            {
                app_menu::install(&handle);
                handle.on_menu_event(app_menu::on_menu);
                // descall:// links arrive as Apple Events, not as arguments (Info.plist
                // CFBundleURLTypes): the plugin re-emits them, the page takes them as on Windows.
                use tauri_plugin_deep_link::DeepLinkExt;
                let h = handle.clone();
                handle.deep_link().on_open_url(move |e| {
                    let urls: Vec<String> = e.urls().into_iter().map(|u| u.to_string()).collect();
                    if let Some(url) = urls.iter().find_map(|u| descall_shell::deep_link::accept(u)) {
                        state::deliver_deep_link(&h, url);
                        state::request_show(&h);
                    }
                });
                if let Ok(Some(urls)) = handle.deep_link().get_current() {
                    if let Some(url) = urls.iter().find_map(|u| descall_shell::deep_link::accept(u.as_str())) {
                        *state::shell(&handle).deep_link.lock().unwrap() = Some(url);
                    }
                }
            }

            // The one-time Electron import already ran in boot::import_plugin (before the
            // first page load, so the boot script carries the token and settings).
            let imported = boot::take_imported(&handle);
            let boot_js = boot::boot_script(&handle, imported.as_ref());
            let script = format!("{boot_js}\n{SHIM}\n{NATIVE_SHARE}");
            // Repeated GPU process crashes on an earlier run: software rendering for now.
            webview::init_gpu_mode(&handle);
            let launch = boot::cold_start(&handle, &argv);
            if launch.action == descall_shell::launch::StartAction::Show {
                state::shell(&handle).show_on_load.store(true, std::sync::atomic::Ordering::Release);
            }
            let ws = boot::initial_window_state(&handle);
            boot::note_min_size(ws.min_width, ws.min_height);

            let nav_app = handle.clone();
            let load_app = handle.clone();
            let w = WebviewWindowBuilder::new(app, state::MAIN, WebviewUrl::App("index.html".into()))
                .devtools(crate::webview::devtools_allowed(&handle)) // support opt-in only (webview.rs)
                // "Descall" ("Descall Dev" for the Dev channel: Alt+Tab, taskbar preview).
                .title(descall_shell::channel::CURRENT.product_name)
                .inner_size(ws.width, ws.height)
                .min_inner_size(ws.min_width, ws.min_height)
                .decorations(false)
                .mac_title_bar() // macOS: native traffic lights over the page bar (platform.rs)
                .visible(false)
                // The aurora base (#17181F, the title bar and window base in the page): what a
                // reload, a crash reload, the watchdog show and a resize show before the paint.
                .background_color(tauri::window::Color(23, 24, 31, 255))
                .use_https_scheme(true) // origin https://tauri.localhost: in the backend CORS list
                // HTML5 drag and drop (files into a chat, avatar / banner pickers, server and
                // folder reordering) like Electron. Tauri's own handler swallows every drop
                // on Windows and the page got no dragenter / drop at all.
                .disable_drag_drop_handler()
                // No browser autofill dropdown under the app's fields (search, username,
                // message composer); Electron never had one.
                .general_autofill_enabled(false)
                // <a download> / blob: exports: Downloads + Explorer, no Edge download bubble.
                .on_download(webview::on_download)
                .additional_browser_args(browser_args())
                .initialization_script(script)
                .on_navigation({
                    let app = handle.clone();
                    move |url| boot::main_navigation(&app, url)
                })
                .on_new_window(move |url, features| {
                    // Descall+ portal windows (call, sidebar: about:blank#descall-premium-<kind>).
                    if let Some(r) = premium::on_new_window(&nav_app, &url, features) {
                        return r;
                    }
                    // Admin routes get their own window; web and mail links open in the default
                    // browser; nothing else opens (setWindowOpenHandler: no in-app popups).
                    if admin::is_admin_url(&url) {
                        // Built after this handler returns, off the event loop (admin.rs).
                        admin::request_open(&nav_app, url);
                        return NewWindowResponse::Deny;
                    }
                    boot::open_external_window(&nav_app, &url);
                    NewWindowResponse::Deny
                })
                .on_page_load(move |w, p| match p.event() {
                    PageLoadEvent::Started => {
                        // A reload drops any live call; the update deferral treats it as "call ended".
                        commands::updates::reset_voice(&load_app);
                        // The mini call card goes with the call (Electron resetVoiceBusyFromLifecycle);
                        // a stale visible card also kept the update deferral "busy" for good.
                        commands::overlay::hide(&load_app);
                        commands::screen::stop_on_navigation(&load_app);
                        errors::detach();
                        boot::arm_paint_watchdog(&w);
                    }
                    PageLoadEvent::Finished => {
                        // This build is up (Electron's boot-ok, here once the page loaded): the
                        // update watcher of the install that started it stands down.
                        update_watch::write_boot_ok(&load_app);
                        if !state::shell(&load_app).boot.lock().unwrap().mounted && launch.action == descall_shell::launch::StartAction::Show && !w.is_visible().unwrap_or(false) {
                            state::show_main(&load_app);
                        }
                        // Loaded in the tray / minimized: the page learns it is out of sight.
                        boot::tell_page_if_away(&load_app);
                    }
                })
                .build()?;
            if let Some((x, y)) = ws.physical {
                let size = w.outer_size().map(|s| (s.width as i32, s.height as i32)).unwrap_or((0, 0));
                boot::log_main_change(&w, "start: saved place", Some(descall_shell::window_fit::PxRect::new(x, y, size.0, size.1)));
                let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
            } else if let (Some(x), Some(y)) = (ws.x, ws.y) {
                boot::log_main_change(&w, &format!("start: saved place {x},{y} (logical)"), None);
                let _ = w.set_position(tauri::LogicalPosition::new(x, y));
            }
            if ws.maximized {
                boot::log_main_change(&w, "start: maximized", None);
                let _ = w.maximize();
            }
            boot::bind_window_events(&w);
            webview::install_permission_handler(&w);
            webview::install_browser_guards(&w);
            webview::install_process_failed_handler(&w);
            tray::create(&handle);
            premium_hooks::install(&handle);

            use descall_shell::launch::StartAction;
            // A second launch that came in while the window was being built (request_show).
            let requested = state::shell(&handle).show_requested.swap(false, std::sync::atomic::Ordering::AcqRel);
            let launch = descall_shell::launch::with_show_request(launch, requested);
            if requested {
                state::show_main(&handle);
            }
            match launch.action {
                StartAction::Show => {
                    // ready-to-show fallback: show even if the page never finishes loading.
                    let h = handle.clone();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(std::time::Duration::from_millis(descall_shell::watchdog::READY_FALLBACK_MS)).await;
                        if state::main_window(&h).is_some_and(|w| !w.is_visible().unwrap_or(true)) {
                            state::show_main(&h);
                        }
                    });
                }
                StartAction::Minimize => platform::show_minimized_inactive(&w),
                StartAction::Hide => {
                    log::info!("[boot] {:?}: window stays in the tray", launch.reason);
                    // Start in the tray (Windows sign-in): no hide event ever comes, so the
                    // WebView2 memory target is evaluated here (low after LOW_AFTER_MS).
                    webview::update_main_memory(&handle);
                }
            }

            // Windows only: macOS registers descall:// from the bundle's Info.plist.
            if !state::is_dev() && cfg!(windows) && !package::packaged() {
                // A Microsoft Store install declares descall:// and its StartupTask in the
                // package manifest; HKCU writes would only land in the package's private hive.
                // descall:// opens this exe (HKCU\Software\Classes\descall), also after a
                // migration into another folder or a portable copy; the installer writes the same.
                {
                    use tauri_plugin_deep_link::DeepLinkExt;
                    if let Err(e) = handle.deep_link().register_all() {
                        log::warn!("[deep-link] scheme registration failed: {e}");
                    }
                }
                if let Some(dir) = state::data_dir(&handle) {
                    // Electron's own auto-start decision counts for the production app only.
                    let electron = descall_shell::channel::CURRENT
                        .electron_migration
                        .then(|| handle.path().data_dir().ok().map(|d| d.join(descall_migrate::paths::ELECTRON_USER_DATA)))
                        .flatten();
                    platform::ensure_autostart(&dir, electron.as_deref(), migration::migration_id().is_some());
                }
            }
            // A Microsoft Store install never came from Electron and never self-updates.
            if !package::packaged() {
                migration::cleanup_on_start(&handle);
                update_watch::cleanup_on_start(&handle);
            }
            boot::watch_reduced_transparency(&handle);
            commands::updates::schedule_background_checks(&handle, launch);
            // Wake / unlock update checks, lock = install moment, shutdown = page unload
            // (Electron powerMonitor + session-end).
            power::start(&handle);
            smoke::start(&handle);
            Ok(())
        })
        .invoke_handler(guarded(tauri::generate_handler![
            commands::app::app_version,
            commands::app::app_set_locale,
            commands::app::app_boot_retry,
            commands::app::app_boot_state,
            commands::app::app_reduced_transparency,
            commands::app::app_log,
            commands::app::app_smoke_probe,
            commands::app::voice_set_busy,
            commands::app::activity_set_busy,
            commands::app::game_set_busy,
            commands::app::deep_link_take,
            commands::window::window_minimize,
            commands::window::window_toggle_maximize,
            commands::window::window_toggle_devtools,
            commands::window::window_close,
            commands::window::window_content_box,
            commands::window::window_is_focused,
            commands::window::window_focus,
            commands::window::window_set_zoom,
            commands::window::window_system_menu,
            snap::window_snap_button,
            commands::updates::updates_check,
            commands::updates::updates_restart,
            commands::updates::updates_status,
            commands::notify::notification_show,
            commands::notify::notification_close,
            commands::notify::notif_action,
            commands::overlay::overlay_show,
            commands::overlay::overlay_hide,
            commands::overlay::overlay_update,
            commands::overlay::overlay_action,
            commands::screen::screen_sources,
            commands::screen::screen_thumbnails,
            commands::screen::screen_share_start,
            commands::screen::screen_share_stop,
            commands::screen::screen_share_update,
            commands::screen::screen_share_caps,
            commands::screen::screen_share_stats,
            commands::system::token_set,
            commands::system::token_clear,
            commands::system::clipboard_read_image,
            commands::system::clipboard_write_text,
            commands::system::processes_scan,
            commands::system::download_file,
            commands::passkey::passkey_available,
            commands::passkey::passkey_create,
            commands::passkey::passkey_get,
            commands::passkey::passkey_cancel,
            premium::premium_invoke,
            premium::premium_blob_put,
            premium::premium_blob_take,
            premium::premium_hud_action,
            tray_menu::tray_set_state,
            tray_menu::tray_menu_state,
            tray_menu::tray_menu_act,
            jump_list::jumplist_set,
            jump_list::jumplist_take,
        ]))
        .build(channel_checked(assets::with_nested_routes(tauri::generate_context!())))
        .expect("Descall failed to start");

    app.run(|app, event| match event {
        RunEvent::ExitRequested { .. } => {
            // autoInstallOnAppQuit: a staged update installs when the app really quits.
            state::set_quitting(app);
            commands::updates::install_on_quit(app);
        }
        // macOS: a click on the Dock icon brings the window back from hidden (Cmd+W / close
        // keeps the app running, as the tray does on Windows).
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => state::show_main(app),
        _ => {}
    });
}

#[cfg(test)]
mod config_tests {
    /// An uninstall run with /UPDATE (WiX migration path in tauri-bundler 2.10, every update in
    /// older templates) must not delete the login auto-start (Run value) or the toast activator,
    /// or the update turns "Start with Windows" off. $UpdateMode is the template's variable.
    #[test]
    fn update_keeps_autostart_and_toast_activator() {
        let hooks = include_str!("../nsis/hooks.nsh");
        let at = hooks.find("!macro NSIS_HOOK_POSTUNINSTALL").expect("post-uninstall hook");
        let body = &hooks[at..at + hooks[at..].find("!macroend").expect("macro end")];
        let guard = body.find("${If} $UpdateMode <> 1").expect("deletions guarded by $UpdateMode");
        for line in body.lines().filter(|l| l.trim_start().starts_with("Delete")) {
            let pos = body.find(line).unwrap();
            assert!(pos > guard && pos < body.find("${EndIf}").unwrap(), "unguarded: {line}");
        }
        assert!(body.contains(r#"CurrentVersion\Run" "${DESCALL_AUMID}""#), "a real uninstall still removes auto-start");
        assert_eq!(launch_value_name(), descall_shell::launch::RUN_VALUE, "hook removes the Run value the app writes");
    }

    /// An app installed by DescallSetup.exe and updated by the Tauri updater must be updated
    /// in its own folder, not installed a second time at the template default.
    #[test]
    fn update_adopts_the_descall_setup_folder() {
        let hooks = include_str!("../nsis/hooks.nsh");
        let pre = &hooks[hooks.find("!macro NSIS_HOOK_PREINSTALL").unwrap()..];
        assert!(pre[..pre.find("!macroend").unwrap()].contains("!insertmacro DESCALL_ADOPT_SETUP_FOLDER"));
        let m = &hooks[hooks.find("!macro DESCALL_ADOPT_SETUP_FOLDER").unwrap()..];
        let m = &m[..m.find("!macroend").unwrap()];
        assert!(m.trim_start_matches("!macro DESCALL_ADOPT_SETUP_FOLDER").trim_start().starts_with("${If} $UpdateMode = 1"), "update mode only");
        // The exact entry descall-setup writes (win/shell.rs register_uninstall).
        let setup_shell = include_str!("../../../crates/descall-setup/src/win/shell.rs");
        assert!(setup_shell.contains(r#"k.set_string("UninstallString", format!("\"{}\" --uninstall", un.display()))?;"#));
        assert!(setup_shell.contains(r#"k.set_string("InstallLocation", e.dir.display().to_string())?;"#));
        assert!(m.contains(r#"${AndIf} $1 == '"$0\uninstall.exe" --uninstall'"#));
        assert!(m.contains("StrCpy $INSTDIR $0") && m.contains("SetOutPath $INSTDIR"));
    }

    /// The AUMID the hooks define for this build's channel (descall_shell::channel picks the
    /// branch by product name; both branches are checked there).
    fn launch_value_name() -> &'static str {
        let hooks = include_str!("../nsis/hooks.nsh");
        let id = descall_shell::channel::CURRENT.identifier;
        assert!(hooks.contains(&format!("!define DESCALL_AUMID \"{id}\"")), "hooks define {id}");
        id
    }

    /// Single instance before every other plugin (Tauri requires it first so a second launch
    /// exits before touching anything), and its argv reaches the deep-link handoff.
    #[test]
    fn second_launch_focuses_and_forwards_links() {
        let main = include_str!("main.rs");
        let builder = &main[main.find("tauri::Builder::default()").unwrap()..];
        let first_plugin = builder.find(".plugin(").unwrap();
        assert!(builder[first_plugin..].starts_with(".plugin(tauri_plugin_single_instance::init("), "single instance is the first plugin");
        let cb = &builder[first_plugin..first_plugin + 400];
        assert!(cb.contains("deep_link::from_args(&argv)") && cb.contains("state::request_show(app)"));
        // A request that arrives while the main window is still being built is kept and
        // honoured once the window exists (round 2: the second click did nothing then).
        let state = include_str!("state.rs");
        let req = &state[state.find("pub fn request_show").unwrap()..];
        assert!(req[..400].contains("show_requested.store(true"));
        assert!(main.contains("show_requested.swap(false") && main.contains("with_show_request(launch, requested)"));
        assert!(main.contains("commands::app::deep_link_take,"));
        // Any other show (descall:// link, toast click) before the window exists is kept the
        // same way (an auto-started hidden app opened during boot stayed hidden), and taken
        // once, before the start mode is applied.
        assert!(state.contains("let Some(w) = main_window(app) else {\n        shell(app).show_requested.store(true"));
        let shipped = &main[..main.find("#[cfg(test)]").unwrap()];
        assert_eq!(shipped.matches("show_requested.swap(false").count(), 1);
    }
    /// The config compiled into this binary is the channel's: tauri.conf.json for production,
    /// with tauri.dev.conf.json merged over it for Descall Dev (build.rs).
    #[test]
    fn compiled_config_is_this_channel() {
        let id = descall_shell::channel::CURRENT;
        let compiled = option_env!("TAURI_CONFIG");
        if descall_shell::channel::is_dev() {
            let c: serde_json::Value = serde_json::from_str(compiled.expect("build.rs passes the Dev overlay")).unwrap();
            assert_eq!(c["identifier"], id.identifier);
            assert_eq!(c["productName"], id.product_name);
            assert_eq!(c["mainBinaryName"], id.binary_name);
        } else {
            assert!(compiled.is_none_or(|c| !c.contains(descall_shell::channel::DEV.identifier)), "no Dev config in a production build");
        }
        let main = include_str!("main.rs");
        assert!(main.contains(".build(channel_checked(assets::with_nested_routes(tauri::generate_context!())))"));
    }

    /// The web build (ELECTRON_BUILD=1, IIFE) ships no .css file: every stylesheet is a
    /// <style> element its JS adds at start-up. If Tauri adds hashes/nonces to style-src,
    /// 'unsafe-inline' stops counting and all of those are blocked: the app opens as bare,
    /// unstyled HTML (owner's PC, desktop-v4.0.0). style-src must stay unmodified.
    #[test]
    fn style_src_is_not_modified_by_tauri() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).expect("tauri.conf.json");
        let sec = &conf["app"]["security"];
        let style = sec["csp"]["style-src"].as_str().unwrap_or_default();
        assert!(style.contains("'unsafe-inline'"), "style-src needs 'unsafe-inline' for the runtime <style> elements");
        let off = &sec["dangerousDisableAssetCspModification"];
        let disabled = off.as_bool() == Some(true) || off.as_array().is_some_and(|a| a.iter().any(|v| v == "style-src"));
        assert!(disabled, "dangerousDisableAssetCspModification must include style-src");
    }
}
