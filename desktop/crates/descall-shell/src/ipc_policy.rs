//! Which app commands each window may invoke (least privilege for the shell's own pages).
//!
//! Tauri allows every registered app command from every local window unless the app ships an
//! ACL manifest, so a notification capsule could have called `screen_share_start`,
//! `clipboard_read_image` or `updates_restart`. Electron gave each of those windows its own
//! small preload (notifPreload, overlayPreload, hudPreload, launcherPreload, trayMenuPreload)
//! and nothing else. The invoke handler in app/src-tauri/src/main.rs asks [`allowed`] first: the shell's pages
//! get exactly the calls of their bridge, admin windows the adminPreload set, app windows
//! (main, Descall+ pop-outs and account windows) everything they had before (each command
//! still checks the caller where it matters). Plugin commands are limited in
//! app/src-tauri/capabilities/ (tests below).
//! Remote origins never reach app commands at all (Tauri rejects them before this check).

/// Window classes by label (the labels the shell creates).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WindowClass {
    /// main, popout-*, acct-* and any other app-origin window: the full electronAPI.
    App,
    /// admin, signup-stats (adminPreload.cjs).
    Admin,
    /// notif-* capsules (shell-notif.js).
    Notification,
    /// The voice overlay (shell-overlay.js).
    VoiceOverlay,
    /// Descall+ HUD, widget and quick drop windows (premium-hud-shim.js).
    Hud,
    /// The Descall+ quick launcher (premium-launcher-shim.js).
    Launcher,
    /// The tray panel (tray-menu-shim.js).
    TrayMenu,
    /// A label the shell never creates: no app command at all. Before, every unknown label
    /// fell through to `App` and got the whole electronAPI, so a window added later (or one
    /// a plugin creates) silently had screen capture, clipboard and update install.
    Unknown,
}

pub fn class_of(label: &str) -> WindowClass {
    match label {
        "admin" | "signup-stats" => WindowClass::Admin,
        "overlay" => WindowClass::VoiceOverlay,
        "launcher" => WindowClass::Launcher,
        "tray-menu" => WindowClass::TrayMenu,
        // The in-call mini card is overlay-<n> (a fresh label per window, commands/overlay.rs).
        l if l.starts_with("overlay-") => WindowClass::VoiceOverlay,
        l if l.starts_with("notif-") => WindowClass::Notification,
        l if l.starts_with("hud-") || l.starts_with("widget-") => WindowClass::Hud,
        // The app windows: main, Descall+ pop-outs (popout-<n>), extra account windows
        // (acct-<id>) and the call / sidebar portals (pip, sidebar: about:blank documents the
        // main page draws into).
        "main" | "pip" | "sidebar" => WindowClass::App,
        l if l.strip_prefix("popout-").is_some_and(|n| !n.is_empty()) || l.strip_prefix("acct-").is_some_and(|n| !n.is_empty()) => WindowClass::App,
        _ => WindowClass::Unknown,
    }
}

/// adminPreload.cjs: no capture, clipboard image, process list, downloads, overlay, tray,
/// Descall+ or update install.
const ADMIN: &[&str] = &[
    "app_version",
    "app_set_locale",
    "app_boot_retry",
    "app_boot_state",
    "app_reduced_transparency",
    "app_log",
    "voice_set_busy",
    "activity_set_busy",
    "game_set_busy",
    "window_minimize",
    "window_toggle_maximize",
    // Right-click on the title bar: the Windows window menu (T5); F12 with the support
    // opt-in only (T8, the command checks webview::devtools_allowed).
    "window_system_menu",
    // Windows 11 Snap layouts on the bar's maximize button (round 2, src-tauri/src/snap.rs).
    "window_snap_button",
    "window_toggle_devtools",
    "window_close",
    "window_content_box",
    "window_is_focused",
    "window_focus",
    "window_set_zoom",
    "updates_status",
    "notification_show",
    "notification_close",
    "clipboard_write_text",
    "token_set",
    "token_clear",
];
const NOTIFICATION: &[&str] = &["notif_action"];
const VOICE_OVERLAY: &[&str] = &["overlay_action"];
const HUD: &[&str] = &["premium_hud_action", "premium_blob_put"];
const LAUNCHER: &[&str] = &["premium_invoke"];
const TRAY_MENU: &[&str] = &["tray_menu_state", "tray_menu_act"];

/// The commands a window class may call; `None` means every registered command.
pub fn commands_for(class: WindowClass) -> Option<&'static [&'static str]> {
    match class {
        WindowClass::App => None,
        WindowClass::Admin => Some(ADMIN),
        WindowClass::Notification => Some(NOTIFICATION),
        WindowClass::VoiceOverlay => Some(VOICE_OVERLAY),
        WindowClass::Hud => Some(HUD),
        WindowClass::Launcher => Some(LAUNCHER),
        WindowClass::TrayMenu => Some(TRAY_MENU),
        WindowClass::Unknown => Some(&[]),
    }
}

pub fn allowed(label: &str, command: &str) -> bool {
    commands_for(class_of(label)).is_none_or(|list| list.contains(&command))
}

/// Second check for the commands of the plugins the app registers (app/src-tauri/src/
/// plugin_guard.rs wraps them): Tauri checks plugin commands against the capabilities only
/// (window label + "local origin", which ignores the port), never through the app's own
/// guard. This is the same grant as capabilities/default.json, per window class: the app and
/// admin windows may use web notifications and open links (opener `open_url`); the shell's
/// pages and unknown windows none; nobody reaches the clipboard, global shortcut, updater or
/// deep link plugins from a page (the shell drives those natively). Tauri's core plugins
/// (events, window buttons, dragging) are built in and cannot be wrapped: capabilities only.
pub fn plugin_allowed(label: &str, plugin: &str, command: &str) -> bool {
    match class_of(label) {
        WindowClass::App | WindowClass::Admin => match plugin {
            "notification" => true,
            "opener" => command == "open_url",
            _ => false,
        },
        _ => false,
    }
}

/// Navigation guard of the shell's own pages (notification capsules, voice overlay): they
/// never leave descall-shell (a link in a notification must not load a web page in an
/// always-on-top, frameless window).
pub fn is_shell_page(url: &str) -> bool {
    let Ok(u) = url::Url::parse(url) else { return false };
    match u.scheme() {
        s if s == crate::trust::SHELL_SCHEME => true,
        "http" | "https" => crate::trust::is_shell_url(url) || (u.host_str() == Some("descall-shell.localhost") && u.username().is_empty() && u.password().is_none() && u.port().is_none()),
        _ => false,
    }
}

/// Navigation guard of the Descall+ HUD / widget / quick drop windows: their page is
/// `http://descallhud.localhost/<kind>` (premium/overlay.rs) and nothing else.
///
/// Scheme, host and port are all checked. Tauri decides "local origin, may use IPC" from the
/// scheme and the `<protocol>.localhost` host only, not the port, and Chromium resolves every
/// `*.localhost` name to 127.0.0.1: `http://descallhud.localhost:8080/` is a page of whatever
/// listens on that port, yet it would get the HUD's IPC. The old guard compared the host only.
pub fn is_hud_page(url: &str) -> bool {
    // macOS (WKWebView): the same page is descallhud://localhost/<kind>.
    if crate::trust::CUSTOM_SCHEME_ORIGINS && crate::trust::is_custom_scheme_url(url, "descallhud") {
        return true;
    }
    let Ok(u) = url::Url::parse(url) else { return false };
    matches!(u.scheme(), "http" | "https") && u.host_str() == Some(HUD_HOST) && u.port().is_none() && u.username().is_empty() && u.password().is_none()
}

/// Second check in front of every app command (main.rs guarded), on the calling webview's
/// current URL: an http(s) page must be exactly one of the shell's own origins (the dev server
/// in a dev run too). Tauri's own local-origin test compares scheme and host only, so a
/// webview that ever reached `https://tauri.localhost:<port>` or `http://tauri.localhost` (the
/// app is served on https only: that is whatever listens on 127.0.0.1:80) would still get every
/// app command through a navigation a guard missed. about:blank (the portals) and non-http
/// custom schemes are left to Tauri's own check, as is a URL that does not parse.
pub fn origin_allows_ipc(url: &str, is_dev: bool) -> bool {
    let Ok(u) = url::Url::parse(url) else { return true };
    if !matches!(u.scheme(), "http" | "https") {
        return true;
    }
    match crate::trust::origin_of(url) {
        Some(o) => IPC_ORIGINS.contains(&o.as_str()) || (is_dev && o == crate::trust::DEV_ORIGIN),
        None => false,
    }
}

/// The http(s) origins of every page the shell loads: the app (use_https_scheme), the shell
/// pages and the HUD (served on http, the https form for safety).
pub const IPC_ORIGINS: &[&str] = &[crate::trust::APP_ORIGIN, crate::trust::SHELL_ORIGIN, "http://descallhud.localhost", "https://descallhud.localhost"];

/// Host of the `descallhud` URI scheme on Windows (WebView2 serves custom schemes as
/// `http(s)://<scheme>.localhost`).
pub const HUD_HOST: &str = "descallhud.localhost";

#[cfg(test)]
mod tests {
    use super::*;

    const MAIN_RS: &str = include_str!("../../../app/src-tauri/src/main.rs");

    /// Command names an app shim can invoke: `invoke("x"`, `invoke('x'`, `call("premium:...")` aside.
    fn invoked(src: &str) -> Vec<String> {
        let mut out = Vec::new();
        for pat in ["invoke(\"", "invoke('", "winCmd(\"", "fire(\""] {
            let mut rest = src;
            while let Some(i) = rest.find(pat) {
                rest = &rest[i + pat.len()..];
                let end = rest.find(['"', '\'']).unwrap_or(0);
                let name = &rest[..end];
                if !name.is_empty() && !name.starts_with("plugin:") && name.chars().all(|c| c.is_ascii_lowercase() || c == '_') {
                    out.push(name.to_string());
                }
            }
        }
        out.sort();
        out.dedup();
        out
    }

    fn registered() -> Vec<String> {
        let start = MAIN_RS.find("generate_handler![").expect("generate_handler! in main.rs");
        let body = &MAIN_RS[start..start + MAIN_RS[start..].find(']').unwrap()];
        body.split(',').filter_map(|p| p.trim().rsplit("::").next()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty() && !s.contains('[')).collect()
    }

    #[test]
    fn labels_map_to_classes() {
        assert_eq!(class_of("main"), WindowClass::App);
        assert_eq!(class_of("popout-3"), WindowClass::App);
        assert_eq!(class_of("acct-u1"), WindowClass::App);
        assert_eq!(class_of("admin"), WindowClass::Admin);
        assert_eq!(class_of("signup-stats"), WindowClass::Admin);
        assert_eq!(class_of("notif-12"), WindowClass::Notification);
        assert_eq!(class_of("overlay"), WindowClass::VoiceOverlay);
        assert_eq!(class_of("overlay-4"), WindowClass::VoiceOverlay);
        assert_eq!(class_of("hud-voice_hud"), WindowClass::Hud);
        assert_eq!(class_of("widget-cpu"), WindowClass::Hud);
        assert_eq!(class_of("launcher"), WindowClass::Launcher);
        assert_eq!(class_of("tray-menu"), WindowClass::TrayMenu);
    }

    /// Every label the shell creates (src/**/*.rs) has a class; anything else gets nothing.
    #[test]
    fn unknown_labels_get_no_command() {
        for label in ["", "x", "devtools", "popout-", "acct-", "mainx", "main-2", "pip2", "Main", "settings", "tauri-window", "webview-1"] {
            assert_eq!(class_of(label), WindowClass::Unknown, "{label}");
            for cmd in registered() {
                assert!(!allowed(label, &cmd), "{label} must not call {cmd}");
            }
        }
        for label in ["main", "pip", "sidebar", "popout-1", "acct-0123456789ab"] {
            assert_eq!(class_of(label), WindowClass::App, "{label}");
        }
    }

    /// The labels the window builders use, read from the sources: none falls into Unknown.
    #[test]
    fn every_built_window_has_a_class() {
        let srcs = [
            include_str!("../../../app/src-tauri/src/main.rs"),
            include_str!("../../../app/src-tauri/src/admin.rs"),
            include_str!("../../../app/src-tauri/src/tray_menu.rs"),
            include_str!("../../../app/src-tauri/src/commands/notify.rs"),
            include_str!("../../../app/src-tauri/src/commands/overlay.rs"),
            include_str!("../../../app/src-tauri/src/premium/overlay.rs"),
            include_str!("../../../app/src-tauri/src/premium/wins.rs"),
            include_str!("../../../app/src-tauri/src/premium/features/multi_window.rs"),
            include_str!("../../../app/src-tauri/src/premium/features/multi_account.rs"),
            include_str!("../../../app/src-tauri/src/premium/features/quick_launcher.rs"),
        ];
        let builders: usize = srcs.iter().map(|s| s.matches("WebviewWindowBuilder::new(").count()).sum();
        assert_eq!(builders, 10, "a window builder was added or removed: give its label a class here and in class_of");
        // Label sources of those builders (state::MAIN, admin spec, LABEL consts, format! prefixes).
        let labels = ["main", "admin", "signup-stats", "tray-menu", "notif-7", "overlay-3", "hud-voice_hud", "widget-cpu", "pip", "sidebar", "popout-2", "acct-0123456789ab", "launcher"];
        for l in labels {
            assert_ne!(class_of(l), WindowClass::Unknown, "{l}");
        }
        for prefix in ["\"notif-{", "\"popout-{", "\"acct-{", "\"widget-{", "\"hud-{"] {
            assert!(srcs.iter().any(|s| s.contains(prefix)), "label prefix {prefix} no longer used: update the list above");
        }
    }

    #[test]
    fn ipc_needs_a_portless_origin() {
        for u in [
            "https://tauri.localhost/index.html",
            "https://tauri.localhost:443/settings",
            "https://descall-shell.localhost/notif.html",
            "http://descallhud.localhost/voice",
            "about:blank",
            "about:blank#descall-premium-call",
        ] {
            assert!(origin_allows_ipc(u, false), "{u}");
        }
        for u in ["https://tauri.localhost:8443/", "http://tauri.localhost:80/", "http://tauri.localhost/", "http://descall-shell.localhost/notif.html", "https://evil.example/", "http://descallhud.localhost:8080/voice", "https://descall-shell.localhost:1/notif.html", "https://x@tauri.localhost/", "http://localhost:5173/"] {
            assert!(!origin_allows_ipc(u, false), "{u}");
        }
        assert!(origin_allows_ipc("http://localhost:5173/settings", true), "the dev server in a dev run");
        assert!(!origin_allows_ipc("http://localhost:5174/", true));
        let main = include_str!("../../../app/src-tauri/src/main.rs");
        let g = &main[main.find("fn guarded(").unwrap()..];
        let g = &g[..g.find("\n}\n").unwrap()];
        assert!(g.contains("origin_allows_ipc(url.as_str(), state::is_dev())"), "guarded() checks the caller's URL");
        assert!(g.find("origin_allows_ipc").unwrap() < g.find("inner(invoke)").unwrap());
    }

    #[test]
    fn hud_pages_are_exact() {
        assert!(is_hud_page("http://descallhud.localhost/voice"));
        assert!(is_hud_page("https://descallhud.localhost/widget"));
        for u in [
            "http://descallhud.localhost:8080/voice",
            "https://descallhud.localhost:443x/voice",
            "http://descallhud.localhost:1/",
            "http://u:p@descallhud.localhost/voice",
            "ws://descallhud.localhost/voice",
            "file://descallhud.localhost/C:/x",
            "http://descallhud.localhost.evil.example/",
            "http://evil.example/descallhud.localhost",
            "descallhud://localhost:8080/voice",
            "descallhud://evil.example/voice",
            "about:blank",
            "",
        ] {
            assert!(!is_hud_page(u), "{u} is not a HUD page");
        }
        // macOS (WKWebView) serves the scheme as descallhud://localhost: that form only there.
        assert_eq!(is_hud_page("descallhud://localhost/voice"), crate::trust::CUSTOM_SCHEME_ORIGINS);
        let overlay = include_str!("../../../app/src-tauri/src/premium/overlay.rs");
        assert!(overlay.contains(".on_navigation(|u| descall_shell::ipc_policy::is_hud_page(u.as_str()))"), "the HUD windows use the exact guard");
        assert!(overlay.contains("\"http://{SCHEME}.localhost/{}\"") && HUD_HOST == "descallhud.localhost");
    }

    /// Every navigation guard compares the whole origin (scheme, host and port), because Tauri's
    /// own local-origin check ignores the port.
    #[test]
    fn navigation_guards_compare_the_port() {
        assert!(!is_shell_page("https://descall-shell.localhost:8443/notif.html"));
        assert!(!crate::trust::is_app_url("https://tauri.localhost:8443/", false));
        assert!(!crate::trust::is_app_url("http://tauri.localhost:80/", false));
    }

    #[test]
    fn shell_pages_get_only_their_bridge() {
        for cmd in ["screen_share_start", "screen_sources", "clipboard_read_image", "processes_scan", "download_file", "updates_restart", "token_set", "premium_invoke", "premium_blob_take", "overlay_show", "tray_set_state"] {
            for label in ["notif-1", "overlay", "overlay-2", "hud-voice_hud", "widget-x", "tray-menu"] {
                assert!(!allowed(label, cmd), "{label} must not call {cmd}");
            }
        }
        assert!(allowed("notif-1", "notif_action"));
        assert!(!allowed("notif-1", "overlay_action"));
        assert!(allowed("overlay", "overlay_action"));
        assert!(allowed("hud-x", "premium_hud_action") && allowed("widget-x", "premium_blob_put"));
        assert!(allowed("launcher", "premium_invoke") && !allowed("launcher", "screen_share_start"));
        assert!(allowed("tray-menu", "tray_menu_act") && !allowed("tray-menu", "tray_set_state"));
    }

    #[test]
    fn admin_windows_get_the_admin_preload_set() {
        for cmd in ["screen_share_start", "screen_sources", "screen_thumbnails", "clipboard_read_image", "processes_scan", "download_file", "updates_restart", "updates_check", "overlay_show", "premium_invoke", "tray_set_state"] {
            assert!(!allowed("admin", cmd), "admin must not call {cmd}");
        }
        for cmd in ADMIN {
            assert!(allowed("signup-stats", cmd));
        }
    }

    /// descall:// links (T6) belong to the app windows only: the shim answers null in admin
    /// windows and no shell page may take the link meant for the main page.
    #[test]
    fn deep_links_are_for_app_windows_only() {
        assert!(allowed("main", "deep_link_take"));
        for label in ["admin", "signup-stats", "notif-1", "overlay", "overlay-2", "hud-x", "widget-x", "launcher", "tray-menu"] {
            assert!(!allowed(label, "deep_link_take"), "{label} must not take the deep link");
        }
    }

    #[test]
    fn app_windows_keep_every_command() {
        for cmd in registered() {
            assert!(allowed("main", &cmd), "main calls {cmd}");
            assert!(allowed("popout-1", &cmd));
        }
    }

    /// Every list names registered commands only, and each shell bridge can reach every
    /// command it invokes (a missing entry would break that window in the field).
    #[test]
    fn lists_match_main_rs_and_the_shims() {
        let reg = registered();
        assert!(reg.len() > 30, "generate_handler! parsed: {reg:?}");
        for class in [WindowClass::Admin, WindowClass::Notification, WindowClass::VoiceOverlay, WindowClass::Hud, WindowClass::Launcher, WindowClass::TrayMenu] {
            for cmd in commands_for(class).unwrap() {
                assert!(reg.iter().any(|r| r == cmd), "{class:?}: {cmd} is not registered in main.rs");
            }
        }
        let shims: [(&str, &str); 5] = [
            ("notif-1", include_str!("../../../app/shim/shell-notif.js")),
            ("overlay", include_str!("../../../app/shim/shell-overlay.js")),
            ("hud-x", include_str!("../../../app/shim/premium-hud-shim.js")),
            ("launcher", include_str!("../../../app/shim/premium-launcher-shim.js")),
            ("tray-menu", include_str!("../../../app/shim/tray-menu-shim.js")),
        ];
        for (label, src) in shims {
            let calls = invoked(src);
            assert!(!calls.is_empty(), "{label}: no invoke found in its shim");
            for cmd in calls {
                assert!(allowed(label, &cmd), "{label} shim calls {cmd}, which the policy refuses");
            }
        }
        // Admin mode of electron-api-shim.js: every command it can still reach is allowed.
        let shim = include_str!("../../../app/shim/electron-api-shim.js");
        for cmd in invoked(shim) {
            if !["clipboard_read_image", "updates_check", "updates_restart", "download_file", "screen_sources", "processes_scan", "overlay_show", "overlay_hide", "overlay_update", "tray_set_state", "screen_share_stop", "deep_link_take", "jumplist_set", "jumplist_take", "passkey_available", "passkey_create", "passkey_get", "passkey_cancel"].contains(&cmd.as_str()) {
                assert!(allowed("admin", &cmd), "admin shim calls {cmd}");
            }
        }
    }

    #[test]
    fn shell_page_navigation_stays_on_the_shell() {
        let ok = is_shell_page;
        assert!(ok("descall-shell://localhost/notif.html"));
        assert!(ok("https://descall-shell.localhost/notif.html"));
        assert!(ok("http://descall-shell.localhost/overlay.html"));
        for u in ["https://descall.com/", "https://descall-shell.localhost.evil.example/x", "https://evil.example/?descall-shell.localhost", "file:///C:/x.html", "https://tauri.localhost/", "javascript:alert(1)", "https://u@descall-shell.localhost/x"] {
            assert!(!ok(u), "{u} is not a shell page");
        }
    }
}

#[cfg(test)]
mod capability_tests {
    //! Least privilege for plugin commands (capabilities/*.json). App commands: the policy above.
    use serde_json::Value;

    const CAPS: [&str; 3] = [include_str!("../../../app/src-tauri/capabilities/default.json"), include_str!("../../../app/src-tauri/capabilities/shell.json"), include_str!("../../../app/src-tauri/capabilities/tray-menu.json")];
    const SHELL_ONLY: [&str; 3] = ["core:event:allow-listen", "core:event:allow-unlisten", "core:window:allow-start-dragging"];

    fn caps() -> Vec<Value> {
        CAPS.iter().map(|c| serde_json::from_str(c).expect("capability json")).collect()
    }
    fn matches(pattern: &str, label: &str) -> bool {
        match pattern.strip_suffix('*') {
            Some(prefix) => label.starts_with(prefix),
            None => pattern == label,
        }
    }
    /// `"x:allow-y"` or `{ "identifier": "x:allow-y", "allow": [...] }` (a scoped grant).
    fn permission_id(p: &Value) -> Option<String> {
        p.as_str().or_else(|| p["identifier"].as_str()).map(str::to_string)
    }
    /// Every permission any capability grants to window `label`.
    fn granted(label: &str) -> Vec<String> {
        let mut out = Vec::new();
        for c in caps() {
            let windows = c["windows"].as_array().cloned().unwrap_or_default();
            if windows.iter().filter_map(Value::as_str).any(|p| matches(p, label)) {
                out.extend(c["permissions"].as_array().cloned().unwrap_or_default().iter().filter_map(permission_id));
            }
        }
        out
    }
    /// `plugin:<p>|<cmd>` -> the permission that allows it.
    fn permission_for(plugin: &str, cmd: &str) -> String {
        let cmd = cmd.replace('_', "-");
        if ["window", "event", "webview", "app"].contains(&plugin) {
            format!("core:{plugin}:allow-{cmd}")
        } else {
            format!("{plugin}:allow-{cmd}")
        }
    }

    #[test]
    fn no_remote_origin_and_no_broad_sets() {
        for c in caps() {
            assert!(c.get("remote").is_none(), "{}: remote origins never get IPC", c["identifier"]);
            for p in c["permissions"].as_array().unwrap().iter().filter_map(permission_id) {
                let p = p.as_str();
                let banned = p == "core:default"
                    || p.ends_with(":allow-emit")
                    || p.ends_with(":allow-emit-to")
                    || p == "core:event:default"
                    || p.starts_with("core:menu")
                    || p.starts_with("core:tray")
                    || p.starts_with("core:path")
                    || p.starts_with("core:resources")
                    || p.contains("devtools")
                    || p.starts_with("updater:")
                    || p.starts_with("global-shortcut:")
                    || p.starts_with("clipboard-manager:")
                    || p.starts_with("deep-link:")
                    || p == "opener:default"
                    || p == "opener:allow-default-urls"
                    || p == "opener:allow-open-path"
                    || p == "opener:allow-reveal-item-in-dir";
                assert!(!banned, "{}: {p} is broader than any page needs", c["identifier"]);
            }
        }
    }

    /// opener:allow-open-url is scoped to exactly what trust::is_safe_external_url sends to the
    /// OS (http, https, mailto). opener:allow-default-urls also allowed tel:, and an unscoped
    /// grant would allow nothing (or, with a broad global scope, file: and custom schemes).
    #[test]
    fn opener_scope_is_web_and_mail_only() {
        let mut scopes = Vec::new();
        for c in caps() {
            for p in c["permissions"].as_array().unwrap() {
                if permission_id(p).as_deref() == Some("opener:allow-open-url") {
                    let allow = p["allow"].as_array().expect("opener:allow-open-url carries its own scope");
                    scopes.extend(allow.iter().map(|e| e["url"].as_str().expect("url entries only").to_string()));
                    assert!(p.get("deny").is_none() || p["deny"].as_array().is_some());
                }
            }
        }
        scopes.sort();
        assert_eq!(scopes, ["http://*", "https://*", "mailto:*"]);
        for (url, os) in [("https://descall.com/x", true), ("http://example.com", true), ("mailto:a@b.c", true), ("tel:+90", false), ("file:///C:/x.exe", false), ("ms-settings:privacy", false), ("javascript:alert(1)", false)] {
            let scoped = scopes.iter().any(|g| url.starts_with(g.trim_end_matches('*')));
            assert_eq!(scoped, os, "{url}");
            assert_eq!(crate::trust::is_safe_external_url(url), os, "{url}: shell rule and opener scope agree");
        }
    }

    #[test]
    fn shell_windows_only_listen_and_drag() {
        for label in ["notif-1", "overlay", "overlay-3", "hud-voice_hud", "widget-cpu", "launcher", "tray-menu"] {
            let g = granted(label);
            assert!(!g.is_empty(), "{label} is in a capability (it listens for its state)");
            for p in g {
                assert!(SHELL_ONLY.contains(&p.as_str()), "{label} must not get {p}");
            }
        }
    }

    #[test]
    fn app_windows_get_every_plugin_call_their_shims_make() {
        let shim = include_str!("../../../app/shim/electron-api-shim.js");
        let premium = include_str!("../../../app/shim/premium-shim.js");
        let mut needed: Vec<(String, String)> = Vec::new();
        for src in [shim, premium] {
            let mut rest = src;
            while let Some(i) = rest.find("plugin:") {
                rest = &rest[i + 7..];
                let end = rest.find(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '|')).unwrap_or(rest.len());
                if let Some((p, c)) = rest[..end].split_once('|') {
                    if !c.is_empty() {
                        needed.push((p.to_string(), c.to_string()));
                    }
                }
            }
        }
        // winCmd("window_x", "<core command>"): the plugin:window fallbacks.
        let mut rest = shim;
        while let Some(i) = rest.find("winCmd(\"") {
            rest = &rest[i + 8..];
            // Only inside this call's parentheses: a comment after it may hold commas too.
            let call = rest.split(')').next().unwrap_or_default();
            let second = call.split(',').nth(1).unwrap_or_default().trim().trim_matches('"').to_string();
            if !second.is_empty() && !second.contains('(') {
                needed.push(("window".into(), second));
            }
        }
        // Tauri's own data-tauri-drag-region script.
        needed.push(("window".into(), "start_dragging".into()));
        needed.push(("window".into(), "internal_toggle_maximize".into()));
        assert!(needed.iter().any(|(p, c)| p == "opener" && c == "open_url"), "parsed: {needed:?}");
        assert!(needed.iter().any(|(p, c)| p == "window" && c == "toggle_maximize"), "parsed: {needed:?}");
        for label in ["main", "popout-1", "acct-u1", "admin", "signup-stats"] {
            let g = granted(label);
            for (p, c) in &needed {
                let perm = permission_for(p, c);
                assert!(g.contains(&perm), "{label} needs {perm} (plugin:{p}|{c})");
            }
        }
    }

    /// The app's own second check on plugin commands (plugin_guard.rs) grants exactly what the
    /// capabilities grant for the wrappable plugins, and every plugin with commands is wrapped.
    #[test]
    fn plugin_guard_matches_the_capabilities() {
        use super::plugin_allowed;
        let labels = ["main", "popout-1", "acct-u1", "pip", "sidebar", "admin", "signup-stats", "notif-1", "overlay", "overlay-2", "hud-voice_hud", "widget-cpu", "launcher", "tray-menu", "devtools", "evil"];
        let cases: [(&str, &str); 9] = [
            ("notification", "notify"),
            ("notification", "is_permission_granted"),
            ("opener", "open_url"),
            ("opener", "open_path"),
            ("opener", "reveal_item_in_dir"),
            ("clipboard-manager", "read_text"),
            ("global-shortcut", "register"),
            ("updater", "check"),
            ("deep-link", "get_current"),
        ];
        for label in labels {
            let g = granted(label);
            for (plugin, cmd) in cases {
                let caps_allow = match plugin {
                    // notification:default = the plugin's whole default set.
                    "notification" => g.iter().any(|p| p == "notification:default"),
                    _ => g.contains(&permission_for(plugin, cmd)),
                };
                assert_eq!(plugin_allowed(label, plugin, cmd), caps_allow, "{label}: plugin:{plugin}|{cmd}");
            }
        }
        let main = include_str!("../../../app/src-tauri/src/main.rs");
        for p in ["tauri_plugin_notification::init()", "tauri_plugin_opener::init()", "tauri_plugin_clipboard_manager::init()", "tauri_plugin_global_shortcut::Builder::new().build()", "tauri_plugin_updater::Builder::new().build()", "tauri_plugin_deep_link::init()"] {
            assert!(main.contains(&format!("plugin_guard::Guarded({p})")), "{p} goes through plugin_guard::Guarded");
        }
        let guard = include_str!("../../../app/src-tauri/src/plugin_guard.rs");
        let ext = &guard[guard.find("fn extend_api").expect("extend_api")..];
        let check = ext.find("plugin_allowed(").expect("policy check");
        let origin = ext.find("origin_allows_ipc(").expect("origin check");
        let inner = ext.find("self.0.extend_api(invoke)").expect("inner handler");
        assert!(check < inner && origin < inner, "both checks run before the plugin");
    }

    /// Every window that runs the app (main, admin, pop-outs, account windows) gets the native
    /// browser guards (no WebView2 menu, no Reload / Back / Print / Save accelerators).
    #[test]
    fn app_windows_get_the_browser_guards() {
        for (file, src) in [
            ("main.rs", include_str!("../../../app/src-tauri/src/main.rs")),
            ("admin.rs", include_str!("../../../app/src-tauri/src/admin.rs")),
            ("multi_window.rs", include_str!("../../../app/src-tauri/src/premium/features/multi_window.rs")),
            ("multi_account.rs", include_str!("../../../app/src-tauri/src/premium/features/multi_account.rs")),
        ] {
            assert!(src.contains("install_browser_guards(&"), "{file} creates an app window without the browser guards");
        }
    }

    /// window.open from any app window follows one rule (boot::open_external_window, i.e.
    /// trust::main_window_open): pop-outs and portals opened every https URL and no mail link,
    /// account windows nothing.
    #[test]
    fn app_windows_open_links_by_one_rule() {
        for (file, src) in [
            ("main.rs", include_str!("../../../app/src-tauri/src/main.rs")),
            ("premium/wins.rs", include_str!("../../../app/src-tauri/src/premium/wins.rs")),
            ("multi_window.rs", include_str!("../../../app/src-tauri/src/premium/features/multi_window.rs")),
            ("multi_account.rs", include_str!("../../../app/src-tauri/src/premium/features/multi_account.rs")),
        ] {
            assert!(src.contains("boot::open_external_window(&"), "{file}: window.open without the shared external-link rule");
            assert!(!src.contains("u.scheme() == \"https\""), "{file}: own scheme check instead of trust::main_window_open");
        }
        let boot = include_str!("../../../app/src-tauri/src/boot.rs");
        let f = &boot[boot.find("pub fn open_external_window").expect("boot::open_external_window")..];
        assert!(f[..f.find("\n}").unwrap()].contains("trust::main_window_open(url.as_str()) == descall_shell::trust::WindowOpen::External"));
    }

    /// Page downloads in every app window go through webview::on_download (a sanitized free
    /// name in Downloads); pop-outs and account windows had WebView2's own download bubble.
    #[test]
    fn app_windows_route_downloads() {
        for (file, src) in [
            ("main.rs", include_str!("../../../app/src-tauri/src/main.rs")),
            ("admin.rs", include_str!("../../../app/src-tauri/src/admin.rs")),
            ("multi_window.rs", include_str!("../../../app/src-tauri/src/premium/features/multi_window.rs")),
            ("multi_account.rs", include_str!("../../../app/src-tauri/src/premium/features/multi_account.rs")),
        ] {
            assert!(src.contains("on_download(webview::on_download)") || src.contains("on_download(crate::webview::on_download)"), "{file}: downloads without the shell's handler");
        }
    }

    /// WebView2 browser arguments: one string for every window (a shared user data folder
    /// refuses a second environment with other arguments), Tauri's own defaults kept, and no
    /// switch that weakens the browser (debug port, web security, sandbox, certificates, file
    /// access). Portal windows reuse the opener's environment (window_features) instead.
    #[test]
    fn browser_args_are_shared_and_safe() {
        let main = include_str!("../../../app/src-tauri/src/main.rs");
        let start = main.find("pub const BROWSER_ARGS: &str = \"").expect("BROWSER_ARGS") + "pub const BROWSER_ARGS: &str = \"".len();
        let args = main[start..start + main[start..].find("\";").unwrap()].replace("\\\n", " ");
        for flag in ["remote-debugging", "disable-web-security", "no-sandbox", "ignore-certificate-errors", "allow-file-access", "allow-running-insecure-content", "disable-site-isolation", "user-data-dir", "load-extension", "enable-automation", "js-flags", "unsafely-treat-insecure-origin"] {
            assert!(!args.contains(flag), "BROWSER_ARGS must not carry --{flag}");
        }
        for keep in ["msWebOOUI", "msPdfOOUI", "msSmartScreenProtection"] {
            assert!(args.contains(keep), "Tauri's default --disable-features={keep} is repeated");
        }
        // RAM: no idle spare renderer kept warm, no occlusion tracking (one --disable-features
        // switch: a second one would replace the first).
        assert_eq!(args.matches("--disable-features=").count(), 1);
        // The run's arguments are BROWSER_ARGS, plus the GPU fallback's (no second
        // --disable-features either).
        assert!(main.contains("BROWSER_ARGS_RUN.get().map(String::as_str).unwrap_or(BROWSER_ARGS)"));
        assert_eq!(crate::gpu_fallback::browser_args(&args, true).matches("--disable-features=").count(), 1);
        for flag in ["remote-debugging", "disable-web-security", "no-sandbox"] {
            assert!(!crate::gpu_fallback::SAFE_GPU_ARGS.contains(flag));
        }
        for off in ["CalculateNativeWinOcclusion", "SpareRendererForSitePerProcess"] {
            assert!(args.contains(off), "--disable-features carries {off}");
        }
        for (file, src) in [
            ("main.rs", main),
            ("admin.rs", include_str!("../../../app/src-tauri/src/admin.rs")),
            ("tray_menu.rs", include_str!("../../../app/src-tauri/src/tray_menu.rs")),
            ("commands/notify.rs", include_str!("../../../app/src-tauri/src/commands/notify.rs")),
            ("commands/overlay.rs", include_str!("../../../app/src-tauri/src/commands/overlay.rs")),
            ("premium/overlay.rs", include_str!("../../../app/src-tauri/src/premium/overlay.rs")),
            ("premium/wins.rs", include_str!("../../../app/src-tauri/src/premium/wins.rs")),
            ("multi_window.rs", include_str!("../../../app/src-tauri/src/premium/features/multi_window.rs")),
            ("multi_account.rs", include_str!("../../../app/src-tauri/src/premium/features/multi_account.rs")),
            ("quick_launcher.rs", include_str!("../../../app/src-tauri/src/premium/features/quick_launcher.rs")),
        ] {
            let mut rest = src;
            while let Some(i) = rest.find("WebviewWindowBuilder::new(") {
                let chain = &rest[i..];
                let chain = &chain[..chain.find(".build()").unwrap_or(chain.len())];
                assert!(chain.contains("browser_args())") || chain.contains(".window_features("), "{file}: a window builder with WebView2's default arguments");
                assert!(!chain.contains("(crate::BROWSER_ARGS)") && !chain.contains("(BROWSER_ARGS)"), "{file}: the run's arguments (browser_args(), GPU fallback included), never the bare constant");
                assert!(chain.contains(".on_navigation("), "{file}: a window builder without a navigation guard");
                // IPC_ORIGINS (origin_allows_ipc) expects https pages, the HUD's http page aside.
                assert!(chain.contains(".use_https_scheme(true)") || (file == "premium/overlay.rs" && src.contains("http://{SCHEME}.localhost")), "{file}: a page origin outside IPC_ORIGINS");
                assert!(chain.contains(".on_new_window("), "{file}: a window builder that lets window.open create raw WebView2 popups");
                rest = &rest[i + 1..];
            }
        }
    }

    /// Windows that take HTML5 drops (chat files, server reordering, the quick drop zone) keep
    /// WebView2's own drag and drop: Tauri's handler swallows every drop on Windows.
    #[test]
    fn drop_targets_keep_html5_drag_and_drop() {
        for (file, src) in [
            ("main.rs", include_str!("../../../app/src-tauri/src/main.rs")),
            ("admin.rs", include_str!("../../../app/src-tauri/src/admin.rs")),
            ("multi_window.rs", include_str!("../../../app/src-tauri/src/premium/features/multi_window.rs")),
            ("multi_account.rs", include_str!("../../../app/src-tauri/src/premium/features/multi_account.rs")),
            ("premium/overlay.rs", include_str!("../../../app/src-tauri/src/premium/overlay.rs")),
        ] {
            assert!(src.contains(".disable_drag_drop_handler()"), "{file}: HTML5 drops would never reach the page");
        }
    }

    /// The tauri `devtools` feature is on for the support opt-in (T8, webview::devtools_allowed);
    /// without `.devtools(..)` a builder would default to an open inspector in release. So every
    /// window builder sets it from the gate, and the gate is off in release without the opt-in.
    #[test]
    fn devtools_stay_off_in_release() {
        let cargo = include_str!("../../../app/src-tauri/Cargo.toml");
        let tauri_line = cargo.lines().find(|l| l.starts_with("tauri =")).expect("tauri dependency");
        if !tauri_line.contains("devtools") {
            return;
        }
        for (file, src) in [
            ("main.rs", include_str!("../../../app/src-tauri/src/main.rs")),
            ("admin.rs", include_str!("../../../app/src-tauri/src/admin.rs")),
            ("tray_menu.rs", include_str!("../../../app/src-tauri/src/tray_menu.rs")),
            ("commands/notify.rs", include_str!("../../../app/src-tauri/src/commands/notify.rs")),
            ("commands/overlay.rs", include_str!("../../../app/src-tauri/src/commands/overlay.rs")),
            ("premium/overlay.rs", include_str!("../../../app/src-tauri/src/premium/overlay.rs")),
            ("premium/wins.rs", include_str!("../../../app/src-tauri/src/premium/wins.rs")),
            ("multi_window.rs", include_str!("../../../app/src-tauri/src/premium/features/multi_window.rs")),
            ("multi_account.rs", include_str!("../../../app/src-tauri/src/premium/features/multi_account.rs")),
            ("quick_launcher.rs", include_str!("../../../app/src-tauri/src/premium/features/quick_launcher.rs")),
        ] {
            let mut rest = src;
            while let Some(i) = rest.find("WebviewWindowBuilder::new(") {
                let chain = &rest[i..];
                let chain = &chain[..chain.find(".build()").unwrap_or(chain.len())];
                assert!(chain.contains(".devtools(") && chain.contains("devtools_allowed("), "{file}: a window builder without .devtools(devtools_allowed(..)) opens the inspector in release builds");
                rest = &rest[i + 1..];
            }
        }
        let gate = include_str!("../../../app/src-tauri/src/webview.rs");
        assert!(gate.contains("descall_shell::window_keys::devtools_allowed(cfg!(debug_assertions)"), "the gate is the window_keys rule");
        assert!(!crate::window_keys::devtools_allowed(false, None, |_| true), "release build without a data folder: off");
        assert!(!crate::window_keys::devtools_allowed(false, Some(std::path::Path::new("C:/data")), |_| false), "release build without the opt-in file: off");
    }
}
