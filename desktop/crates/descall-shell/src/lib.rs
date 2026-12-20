//! Rules of the Descall desktop shell that do not need Windows or a webview.
//!
//! Each module is a port of a pure `frontend/electron/*.cjs` module, and its tests are the
//! matching `*.selftest.mjs` / `*.unit.test.cjs` assertions. The Electron files stay the
//! reference until the Electron line is retired: when one changes, change the port too.
//!
//! | module            | Electron source                         | selftest ported                       |
//! |-------------------|-----------------------------------------|---------------------------------------|
//! | `deferral`        | updateDeferral.cjs                      | updateDeferral.selftest.mjs           |
//! | `launch`          | launchVisibility.cjs                    | launchVisibility.selftest.mjs         |
//! | `trust`           | appTrust.cjs (origin rules, Tauri origin)| appTrust.selftest.mjs                |
//! | `download`        | safeDownload.cjs                        | safeDownload.selftest.mjs             |
//! | `i18n`            | mainI18n.cjs + electron/i18n/*.json     | mainI18n.selftest.mjs                 |
//! | `notif`           | notificationStack.cjs, cardHeightFor    | notificationCallCard.selftest.mjs (6, 7) |
//! | `occlusion`       | windowOcclusion.cjs                     | windowOcclusion.unit.test.cjs         |
//! | `watchdog`        | bootWatchdog.cjs                        | bootWatchdog.selftest.mjs             |
//! | `processes`       | processScanner.cjs BLOCKLIST            | (new)                                 |
//! | `game_procs`      | gameProcessRules.cjs (game for updates) | known games, Unreal binaries, order   |
//! | `clipboard`       | clipboardText.cjs, clipboardImage.cjs   | clipboardText.selftest.mjs            |
//! | `csp` (tests only)  | cspPolicy.cjs vs tauri.conf.json        | CSP source lists                      |
//! | `pages`             | notificationCard/overlayHtml runtime    | node check of the bundled modules     |
//! | `tray_panel`        | trayMenuModel.cjs                       | trayMenu.selftest.mjs (1-4)           |
//! | `dist_path`         | appProtocolPath.cjs resolveDistFile     | (nested ./assets URLs)                |
//! | `crash`             | (new) panic text for the page           | no paths, no source locations         |
//! | `logfile`           | electron-log main.log (layout, 1 MB)    | line format, filter, rotation         |
//! | `ipc_policy`        | per-window preloads (notif, overlay...) | commands per window, capabilities     |
//! | `window_keys`       | windowKeys.cjs devToolsAllowed          | (DevTools opt-in file)                |
//! | `bridge`            | main.cjs per-sender IPC rules           | shim commands vs generate_handler!    |
//! | `main_errors`       | mainErrors.cjs (+ crash file)           | mainErrors.selftest.mjs               |
//! | `deep_link`         | (new: descall:// from argv)             | (new)                                 |
//! | `secrets`           | (new) tokens out of main.log / reports  | (new)                                 |
//! | `durable`           | (new) token file replace / remove       | locked target never leaves a stale token |
//! | `taskbar_badge`     | taskbarBadge.cjs (unread overlay raster)| taskbarBadge.selftest.mjs (checksums) |
//! | `app_lock`          | premium/features/app_lock.cjs (windows) | launch lock, windows opened while locked |
//! | `jump_list`         | jumpList.cjs (taskbar jump list)        | jumpList.selftest.mjs                 |
//! | `rollback`          | updateRecover.cjs + boot-ok marker      | bad release goes back to the previous build |
//! | `power`             | main.cjs powerMonitor resume / lock / unlock, session-end | wake + unlock checks, shutdown unload |
//! | `smoke`             | bootSmoke.cjs (packaged boot smoke)     | bootSmoke.selftest.mjs + macOS CI run |
//! | `macos`             | (new) macOS shell constants             | platform name, traffic lights, menu ids |
//! | `window_fit`        | main.cjs containRestoredWindow (content bounds) | no drift: inner rect, physical px, settle, give back |
//! | `channel`           | (new) Descall / Descall Dev identities  | production pinned, nothing shared, configs |
//! | `gpu_fallback`      | gpuCrashPolicy.cjs (WebView2 GPU crashes) | gpuCrashPolicy.selftest.mjs + runtime key |

pub mod app_lock;
pub mod bridge;
pub mod channel;
pub mod clipboard;
pub mod crash;
pub mod csp;
pub mod deep_link;
pub mod deferral;
pub mod dist_path;
pub mod download;
pub mod durable;
pub mod game_procs;
pub mod gpu_fallback;
pub mod i18n;
pub mod ipc_policy;
pub mod jump_list;
pub mod launch;
pub mod lock_scope;
pub mod logfile;
pub mod macos;
pub mod main_errors;
pub mod memory_target;
pub mod notif;
pub mod occlusion;
pub mod pages;
pub mod power;
pub mod processes;
pub mod rollback;
pub mod secrets;
pub mod smoke;
pub mod snap;
pub mod taskbar_badge;
pub mod tray_panel;
pub mod trust;
pub mod watchdog;
pub mod window_fit;
pub mod window_keys;
