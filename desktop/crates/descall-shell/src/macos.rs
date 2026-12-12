//! macOS shell rules that need no Mac (docs/desktop/macos.md).
//!
//! The Mac app is the same Tauri shell. What differs is here so it is unit-tested on any host:
//! the platform name the page sees (`electronAPI.platform`, Electron's `process.platform`),
//! where the native traffic lights sit on the page's 40 px title bar
//! (frontend/src/styles/window-bar.css), and the app menu (ids and the shell catalog keys of
//! its labels, frontend/electron/i18n/<id>.json `macMenu`).

/// `process.platform` for a Rust target OS name (`std::env::consts::OS`).
pub fn platform_name(os: &str) -> &'static str {
    match os {
        "windows" => "win32",
        "macos" => "darwin",
        "linux" => "linux",
        _ => "unknown",
    }
}

/// `electronAPI.platform` of this build.
pub fn current_platform() -> &'static str {
    platform_name(std::env::consts::OS)
}

/// The page's window bar (window-bar.css `--wb-h`).
pub const TITLE_BAR_H: f64 = 40.0;
/// Height of a traffic light button (AppKit's standard window buttons, points).
pub const TRAFFIC_LIGHT_H: f64 = 14.0;
/// Left inset of the close button (the system default for a titled window).
pub const TRAFFIC_LIGHT_X: f64 = 14.0;
/// Width the page leaves free for the three buttons (window-bar.css
/// `--wb-traffic-lights-w`): inset + three buttons + gaps + breathing room.
pub const TRAFFIC_LIGHTS_W: f64 = 78.0;

/// Traffic light position (logical points from the window's top-left) that centres the
/// buttons vertically on the page's title bar.
pub fn traffic_light_position() -> (f64, f64) {
    (TRAFFIC_LIGHT_X, ((TITLE_BAR_H - TRAFFIC_LIGHT_H) / 2.0).round())
}

/// App menu items the shell handles itself (everything else is a predefined AppKit item).
pub const MENU_SETTINGS: &str = "app-menu-settings";
pub const MENU_QUIT: &str = "app-menu-quit";
pub const MENU_OPEN: &str = "app-menu-open";

/// What a click on one of the shell's own app menu items does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MenuAction {
    /// Show the window and open Settings in the page (tray action `openSettings`).
    Settings,
    /// The tray Quit path: a staged update asks first during a call, then installs and exits.
    Quit,
    /// Show the main window (Window > Descall).
    Open,
}

/// Menu ids are prefixed so a tray menu item ("quit", "open") never runs twice.
pub fn menu_action(id: &str) -> Option<MenuAction> {
    match id {
        MENU_SETTINGS => Some(MenuAction::Settings),
        MENU_QUIT => Some(MenuAction::Quit),
        MENU_OPEN => Some(MenuAction::Open),
        _ => None,
    }
}

/// Oldest macOS the app supports (tauri.macos.conf.json `minimumSystemVersion`): an extra
/// account window needs its own WebKit data store (WKWebsiteDataStore(forIdentifier:),
/// macOS 14); on older systems WebKit would hand it the main window's store, and the second
/// account would sign the first one out.
pub const MIN_MACOS: &str = "14.0";

/// The WebKit data store of an extra account window (`data_store_identifier`, a UUID's 16
/// bytes): derived from the account id so the same account finds its session again. Two
/// FNV-1a 64 halves (stable across Rust releases, unlike std's hasher), version 4 / variant
/// bits set so it is a well-formed UUID.
pub fn account_store_id(account_id: &str) -> [u8; 16] {
    fn fnv(seed: u64, data: &[u8]) -> u64 {
        data.iter().fold(seed, |h, b| (h ^ u64::from(*b)).wrapping_mul(0x0000_0100_0000_01b3))
    }
    let data = format!("descall-account-store/v1/{account_id}");
    let a = fnv(0xcbf2_9ce4_8422_2325, data.as_bytes());
    let b = fnv(a ^ 0x9e37_79b9_7f4a_7c15, data.as_bytes());
    let mut out = [0u8; 16];
    out[..8].copy_from_slice(&a.to_be_bytes());
    out[8..].copy_from_slice(&b.to_be_bytes());
    out[6] = (out[6] & 0x0f) | 0x40;
    out[8] = (out[8] & 0x3f) | 0x80;
    out
}

/// Shell catalog keys of the app menu labels (`macMenu.<key>`).
pub const MENU_KEYS: [&str; 19] = [
    "about", "settings", "services", "hide", "hideOthers", "showAll", "quit", "edit", "undo", "redo", "cut", "copy", "paste", "selectAll", "view", "fullscreen", "window", "minimize", "zoom",
];
/// `macMenu.close` and `macMenu.open` complete the Window menu.
pub const MENU_KEYS_WINDOW: [&str; 2] = ["close", "open"];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn account_stores_are_stable_and_distinct() {
        let a = account_store_id("acc-1");
        assert_eq!(a, account_store_id("acc-1"), "same account, same store");
        assert_ne!(a, account_store_id("acc-2"));
        assert_eq!(a[6] >> 4, 4, "UUID version 4");
        assert_eq!(a[8] >> 6, 0b10, "RFC 4122 variant");
        // Pinned: a change here would move every Mac account window to an empty store.
        let hex: String = account_store_id("x").iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(hex, "69bd29cf13f145e08d2a4e5f296dcd90");
    }

    #[test]
    fn minimum_macos_matches_the_bundle_config() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../../../app/src-tauri/tauri.macos.conf.json")).unwrap();
        assert_eq!(conf["bundle"]["macOS"]["minimumSystemVersion"], MIN_MACOS);
    }

    #[test]
    fn platform_names_match_node() {
        assert_eq!(platform_name("windows"), "win32");
        assert_eq!(platform_name("macos"), "darwin");
        assert_eq!(platform_name("linux"), "linux");
        assert_eq!(platform_name("freebsd"), "unknown");
        if cfg!(windows) {
            assert_eq!(current_platform(), "win32");
        }
        if cfg!(target_os = "macos") {
            assert_eq!(current_platform(), "darwin");
        }
    }

    /// The buttons sit in the middle of the page's bar, and the page leaves room for them.
    #[test]
    fn traffic_lights_fit_the_page_bar() {
        let (x, y) = traffic_light_position();
        assert_eq!((x, y), (14.0, 13.0));
        assert!((y + TRAFFIC_LIGHT_H / 2.0 - TITLE_BAR_H / 2.0).abs() <= 1.0, "centred");
        assert!(x + 3.0 * TRAFFIC_LIGHT_H + 2.0 * 6.0 < TRAFFIC_LIGHTS_W, "room for three buttons");
        let css = include_str!("../../../../frontend/src/styles/window-bar.css");
        assert!(css.contains(&format!("--wb-h: {}px;", TITLE_BAR_H as u32)), "bar height");
        assert!(css.contains(&format!("--wb-traffic-lights-w: {}px;", TRAFFIC_LIGHTS_W as u32)), "traffic light room");
        assert!(css.contains("html.platform-darwin"), "macOS rules are keyed on the platform class");
    }

    #[test]
    fn menu_ids_never_collide_with_the_tray() {
        assert_eq!(menu_action(MENU_QUIT), Some(MenuAction::Quit));
        assert_eq!(menu_action(MENU_SETTINGS), Some(MenuAction::Settings));
        assert_eq!(menu_action(MENU_OPEN), Some(MenuAction::Open));
        for tray_id in ["quit", "open", "autostart", "settings", ""] {
            assert_eq!(menu_action(tray_id), None, "{tray_id}");
        }
    }

    /// Every app menu label exists in every shell catalog (7 languages), with no placeholder.
    #[test]
    fn menu_labels_in_every_language() {
        for (id, text) in crate::i18n::CATALOGS {
            let v: serde_json::Value = serde_json::from_str(text).unwrap();
            for key in MENU_KEYS.iter().chain(MENU_KEYS_WINDOW.iter()) {
                let label = v["macMenu"][key].as_str().unwrap_or_else(|| panic!("{id}: macMenu.{key} missing"));
                assert!(!label.trim().is_empty(), "{id}: macMenu.{key} empty");
            }
            // About / Hide / Quit name the app.
            for key in ["about", "hide", "quit"] {
                assert!(v["macMenu"][key].as_str().unwrap().contains("{app}"), "{id}: macMenu.{key} names the app");
            }
        }
    }
}
