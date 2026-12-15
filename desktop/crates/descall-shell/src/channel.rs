//! Release channel of this build: `Descall` (production) or `Descall Dev` (the canary, like
//! Discord Canary). docs/desktop/dev-channel.md.
//!
//! The two are separate apps that can be installed and run side by side, signed in to the same
//! or to different accounts: every name Windows or macOS uses to tell apps apart comes from the
//! [`Identity`] below, never from a literal. Both talk to the same server (same API, same
//! accounts); only the app is separate.
//!
//! The channel is chosen at compile time with the `DESCALL_CHANNEL` environment variable
//! (`dev`, or `production` / unset). The Tauri config of the Dev app is `tauri.conf.json` with
//! `tauri.dev.conf.json` merged over it (`--config tauri.dev.conf.json`); the app's build.rs
//! merges it itself for a plain `cargo build` and refuses a build where the two disagree.
//! Production is exactly the build that existed before the channel switch: same identifier,
//! paths, registry values, scheme and updater endpoints (pinned by the tests below).

/// Everything that makes one channel a different app.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Identity {
    /// `production` or `dev` (electronAPI.channel in the page).
    pub channel: &'static str,
    /// productName: window title, tray tooltip, Start menu / desktop shortcut, install folder,
    /// Add / Remove Programs entry, the .app bundle name.
    pub product_name: &'static str,
    /// Bundle identifier = AppUserModelID = Run value name = single-instance lock name =
    /// `%APPDATA%` / `%LOCALAPPDATA%` / WebView2 profile folder = Library folders on macOS.
    pub identifier: &'static str,
    /// mainBinaryName (the .exe without extension; the macOS executable inside the bundle).
    pub binary_name: &'static str,
    /// The main executable on Windows.
    pub exe_name: &'static str,
    /// The capture helper next to the exe (descall-capture HELPER_EXE). Its own name per channel
    /// so one app's installer (taskkill by image name) never stops the other app's helper.
    pub capture_host_exe: &'static str,
    /// URL scheme registered for the app (HKCU\Software\Classes\<scheme>, CFBundleURLTypes).
    /// The page always gets `descall:` links: [`crate::deep_link`] rewrites the Dev scheme.
    pub scheme: &'static str,
    /// Start menu shortcut the installer creates (`<productName>.lnk`, directly in Programs).
    pub shortcut: &'static str,
    /// COM class Windows starts to deliver a toast reply after the app was closed.
    pub toast_clsid: &'static str,
    pub toast_clsid_u128: u128,
    /// macOS Keychain service of the secure store.
    pub keychain_service: &'static str,
    /// Updater endpoints (tauri.conf.json plugins.updater.endpoints): the backend first, the
    /// channel's GitHub prerelease second.
    pub updater_endpoints: [&'static str; 2],
    /// GitHub prerelease whose assets are the channel's stable URLs (latest.json, setup).
    pub channel_release: &'static str,
    /// Versioned GitHub prerelease tag prefix (`<prefix><version>`).
    pub version_tag_prefix: &'static str,
    /// Electron -> Tauri migration (DescallMigrator handshake, one-time Electron import, the
    /// `.legacy` clean-up, Electron's auto-start decision). Production only: the Dev app never
    /// receives a migration plan and never reads the Electron app's files.
    pub electron_migration: bool,
}

pub const PRODUCTION: Identity = Identity {
    channel: "production",
    product_name: "Descall",
    identifier: "com.descall.app",
    binary_name: "Descall",
    exe_name: "Descall.exe",
    capture_host_exe: "descall-capture-host.exe",
    scheme: "descall",
    shortcut: "Descall.lnk",
    toast_clsid: "{BCF5A315-F914-4A7E-95BD-313CBE4B661B}",
    toast_clsid_u128: 0xBCF5A315_F914_4A7E_95BD_313CBE4B661B,
    keychain_service: "com.descall.app.secure",
    updater_endpoints: [
        "https://api.descall.com/api/desktop/tauri/{{target}}/{{arch}}/{{current_version}}",
        "https://github.com/DemirSarpKurtlar/Descall/releases/download/desktop-latest/latest.json",
    ],
    channel_release: "desktop-latest",
    version_tag_prefix: "desktop-v",
    electron_migration: true,
};

pub const DEV: Identity = Identity {
    channel: "dev",
    product_name: "Descall Dev",
    identifier: "com.descall.app.dev",
    binary_name: "DescallDev",
    exe_name: "DescallDev.exe",
    capture_host_exe: "descall-dev-capture-host.exe",
    scheme: "descall-dev",
    shortcut: "Descall Dev.lnk",
    toast_clsid: "{12742E41-38FC-45F2-8504-B6A502C557A7}",
    toast_clsid_u128: 0x12742E41_38FC_45F2_8504_B6A502C557A7,
    keychain_service: "com.descall.app.dev.secure",
    updater_endpoints: [
        "https://api.descall.com/api/desktop/tauri-dev/{{target}}/{{arch}}/{{current_version}}",
        "https://github.com/DemirSarpKurtlar/Descall/releases/download/desktop-dev-latest/latest.json",
    ],
    channel_release: "desktop-dev-latest",
    version_tag_prefix: "desktop-dev-v",
    electron_migration: false,
};

const fn same(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    let mut i = 0;
    while i < a.len() {
        if a[i] != b[i] {
            return false;
        }
        i += 1;
    }
    true
}

/// `DESCALL_CHANNEL` at compile time -> the identity. Anything but `dev` / `production` / empty
/// stops the build (a typo must never produce a production-named Dev build or the reverse).
pub const fn from_env(value: Option<&str>) -> &'static Identity {
    match value {
        None => &PRODUCTION,
        Some(v) if same(v, "") || same(v, "production") => &PRODUCTION,
        Some(v) if same(v, "dev") => &DEV,
        Some(_) => panic!("DESCALL_CHANNEL must be `dev` or `production`"),
    }
}

/// The channel this binary was built for.
pub const CURRENT: &Identity = from_env(option_env!("DESCALL_CHANNEL"));

pub const fn is_dev() -> bool {
    same(CURRENT.channel, DEV.channel)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    /// Production stays what shipped before the channel switch (4.5.8 and earlier): installs,
    /// pins, toasts, Run values, sessions and the updater feed of every user depend on these.
    #[test]
    fn production_identity_is_unchanged() {
        assert_eq!(PRODUCTION.channel, "production");
        assert_eq!(PRODUCTION.product_name, "Descall");
        assert_eq!(PRODUCTION.identifier, "com.descall.app");
        assert_eq!(PRODUCTION.binary_name, "Descall");
        assert_eq!(PRODUCTION.exe_name, "Descall.exe");
        assert_eq!(PRODUCTION.capture_host_exe, "descall-capture-host.exe");
        assert_eq!(PRODUCTION.scheme, "descall");
        assert_eq!(PRODUCTION.shortcut, "Descall.lnk");
        assert_eq!(PRODUCTION.toast_clsid, "{BCF5A315-F914-4A7E-95BD-313CBE4B661B}");
        assert_eq!(PRODUCTION.keychain_service, "com.descall.app.secure");
        assert_eq!(PRODUCTION.updater_endpoints[0], "https://api.descall.com/api/desktop/tauri/{{target}}/{{arch}}/{{current_version}}");
        assert_eq!(PRODUCTION.updater_endpoints[1], "https://github.com/DemirSarpKurtlar/Descall/releases/download/desktop-latest/latest.json");
        assert_eq!(PRODUCTION.channel_release, "desktop-latest");
        assert_eq!(PRODUCTION.version_tag_prefix, "desktop-v");
        assert!(PRODUCTION.electron_migration);
    }

    #[test]
    fn dev_identity() {
        assert_eq!(DEV.channel, "dev");
        assert_eq!(DEV.product_name, "Descall Dev");
        assert_eq!(DEV.identifier, "com.descall.app.dev");
        assert_eq!(DEV.binary_name, "DescallDev");
        assert_eq!(DEV.exe_name, "DescallDev.exe");
        assert_eq!(DEV.capture_host_exe, "descall-dev-capture-host.exe");
        assert_eq!(DEV.scheme, "descall-dev");
        assert_eq!(DEV.shortcut, "Descall Dev.lnk");
        assert_eq!(DEV.toast_clsid, "{12742E41-38FC-45F2-8504-B6A502C557A7}");
        assert_eq!(DEV.keychain_service, "com.descall.app.dev.secure");
        assert_eq!(DEV.updater_endpoints[0], "https://api.descall.com/api/desktop/tauri-dev/{{target}}/{{arch}}/{{current_version}}");
        assert_eq!(DEV.updater_endpoints[1], "https://github.com/DemirSarpKurtlar/Descall/releases/download/desktop-dev-latest/latest.json");
        assert_eq!(DEV.channel_release, "desktop-dev-latest");
        assert_eq!(DEV.version_tag_prefix, "desktop-dev-v");
        assert!(!DEV.electron_migration);
    }

    /// Two apps, not one: nothing Windows or macOS keys an app on may be shared.
    #[test]
    fn nothing_is_shared() {
        let pairs = [
            (PRODUCTION.product_name, DEV.product_name),
            (PRODUCTION.identifier, DEV.identifier),
            (PRODUCTION.binary_name, DEV.binary_name),
            (PRODUCTION.exe_name, DEV.exe_name),
            (PRODUCTION.capture_host_exe, DEV.capture_host_exe),
            (PRODUCTION.scheme, DEV.scheme),
            (PRODUCTION.shortcut, DEV.shortcut),
            (PRODUCTION.toast_clsid, DEV.toast_clsid),
            (PRODUCTION.keychain_service, DEV.keychain_service),
            (PRODUCTION.updater_endpoints[0], DEV.updater_endpoints[0]),
            (PRODUCTION.updater_endpoints[1], DEV.updater_endpoints[1]),
            (PRODUCTION.channel_release, DEV.channel_release),
            (PRODUCTION.version_tag_prefix, DEV.version_tag_prefix),
        ];
        for (p, d) in pairs {
            assert_ne!(p, d);
            assert!(!d.eq_ignore_ascii_case(p), "{d} vs {p}: Windows compares these without case");
        }
        assert_ne!(PRODUCTION.toast_clsid_u128, DEV.toast_clsid_u128);
        // The production tag prefix must not swallow Dev tags (desktop-v* vs desktop-dev-v*).
        assert!(!DEV.version_tag_prefix.starts_with(PRODUCTION.version_tag_prefix));
        // A Dev link never reads as a production one: "descall-dev:" does not start with "descall:".
        assert!(!format!("{}:", DEV.scheme).starts_with(&format!("{}:", PRODUCTION.scheme)));
    }

    #[test]
    fn clsid_text_and_number_agree() {
        for id in [PRODUCTION, DEV] {
            let hex: String = id.toast_clsid.chars().filter(|c| c.is_ascii_hexdigit()).collect();
            assert_eq!(u128::from_str_radix(&hex, 16).unwrap(), id.toast_clsid_u128, "{}", id.channel);
            assert!(id.toast_clsid.starts_with('{') && id.toast_clsid.ends_with('}') && id.toast_clsid.len() == 38);
        }
    }

    #[test]
    fn env_selects_the_channel() {
        assert_eq!(from_env(None), &PRODUCTION);
        assert_eq!(from_env(Some("")), &PRODUCTION);
        assert_eq!(from_env(Some("production")), &PRODUCTION);
        assert_eq!(from_env(Some("dev")), &DEV);
        let current = match option_env!("DESCALL_CHANNEL") {
            Some("dev") => &DEV,
            _ => &PRODUCTION,
        };
        assert_eq!(CURRENT, current);
        assert_eq!(is_dev(), current == &DEV);
    }

    #[test]
    #[should_panic(expected = "DESCALL_CHANNEL")]
    fn unknown_channel_is_refused() {
        let _ = from_env(Some("canary"));
    }

    /// JSON merge patch (RFC 7396), what tauri-cli does with `--config`.
    fn merge(base: &mut Value, patch: &Value) {
        match (base, patch) {
            (Value::Object(b), Value::Object(p)) => {
                for (k, v) in p {
                    if v.is_null() {
                        b.remove(k);
                    } else {
                        merge(b.entry(k.clone()).or_insert(Value::Null), v);
                    }
                }
            }
            (b, p) => *b = p.clone(),
        }
    }

    fn assert_config(conf: &Value, id: &Identity) {
        assert_eq!(conf["productName"], id.product_name);
        assert_eq!(conf["mainBinaryName"], id.binary_name);
        assert_eq!(conf["identifier"], id.identifier);
        assert_eq!(conf["plugins"]["deep-link"]["desktop"]["schemes"], serde_json::json!([id.scheme]));
        assert_eq!(conf["plugins"]["updater"]["endpoints"], serde_json::json!(id.updater_endpoints));
    }

    /// tauri.conf.json is the production app; with tauri.dev.conf.json merged it is the Dev app.
    #[test]
    fn tauri_configs_match_the_identities() {
        let base: Value = serde_json::from_str(include_str!("../../../app/src-tauri/tauri.conf.json")).unwrap();
        assert_config(&base, &PRODUCTION);
        let overlay: Value = serde_json::from_str(include_str!("../../../app/src-tauri/tauri.dev.conf.json")).unwrap();
        let mut dev = base.clone();
        merge(&mut dev, &overlay);
        assert_config(&dev, &DEV);
        // The Dev icons (desktop/tools/icons/make_dev_icons.py), for Windows and macOS.
        let icons: Vec<&str> = dev["bundle"]["icon"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
        for ext in [".ico", ".icns", ".png"] {
            assert!(icons.iter().any(|i| i.starts_with("icons/dev/") && i.ends_with(ext)), "dev icon {ext}");
        }
        assert!(icons.iter().all(|i| i.starts_with("icons/dev/")), "no production icon in the Dev app");
        assert_eq!(dev["bundle"]["windows"]["nsis"]["installerIcon"], "icons/dev/icon.ico");
        // Everything else (CSP, NSIS options, version, publisher) is the production app's.
        assert_eq!(dev["app"], base["app"]);
        assert_eq!(dev["version"], base["version"]);
        assert_eq!(dev["bundle"]["publisher"], base["bundle"]["publisher"]);
        assert_eq!(dev["bundle"]["windows"]["nsis"]["installMode"], base["bundle"]["windows"]["nsis"]["installMode"]);
        assert_eq!(dev["plugins"]["updater"]["windows"], base["plugins"]["updater"]["windows"]);
        // The overlay touches only identity keys.
        let keys: Vec<&String> = overlay.as_object().unwrap().keys().collect();
        assert_eq!(keys, vec!["$schema", "bundle", "identifier", "mainBinaryName", "plugins", "productName"]);
    }

    /// The macOS bundle plist registers the channel's own scheme (Info.dev.plist replaces
    /// Info.plist in a Dev build, tauri-release.yml), never `descall` for the Dev app.
    #[test]
    fn mac_plists_register_their_own_scheme() {
        let prod = include_str!("../../../app/src-tauri/Info.plist");
        let dev = include_str!("../../../app/src-tauri/Info.dev.plist");
        let scheme = |plist: &str| -> (String, String) {
            let urls = &plist[plist.find("<key>CFBundleURLTypes</key>").unwrap()..];
            let name = urls.split("<key>CFBundleURLName</key>").nth(1).unwrap();
            let name = name[name.find("<string>").unwrap() + 8..name.find("</string>").unwrap()].to_string();
            let schemes = urls.split("<key>CFBundleURLSchemes</key>").nth(1).unwrap();
            let s = schemes[schemes.find("<string>").unwrap() + 8..schemes.find("</string>").unwrap()].to_string();
            (name, s)
        };
        assert_eq!(scheme(prod), (PRODUCTION.identifier.to_string(), PRODUCTION.scheme.to_string()));
        assert_eq!(scheme(dev), (DEV.identifier.to_string(), DEV.scheme.to_string()));
        // Same usage strings and keys otherwise.
        let strip = |s: &str| s.replace(DEV.identifier, "ID").replace(PRODUCTION.identifier, "ID").replace(&format!("<string>{}</string>", DEV.scheme), "S").replace(&format!("<string>{}</string>", PRODUCTION.scheme), "S");
        let body = |s: &str| s[s.find("<dict>").unwrap()..].to_string();
        assert_eq!(strip(&body(prod)), strip(&body(dev)));
    }

    /// The NSIS hooks pick the same AUMID / toast CLSID as the app, per product name.
    #[test]
    fn nsis_hooks_follow_the_channel() {
        let hooks = include_str!("../../../app/src-tauri/nsis/hooks.nsh");
        let dev_branch = &hooks[hooks.find(&format!("!if \"${{PRODUCTNAME}}\" == \"{}\"", DEV.product_name)).expect("dev branch")..];
        let else_at = dev_branch.find("!else").unwrap();
        let end_at = dev_branch.find("!endif").unwrap();
        let (dev, prod) = (&dev_branch[..else_at], &dev_branch[else_at..end_at]);
        for (part, id) in [(dev, DEV), (prod, PRODUCTION)] {
            assert!(part.contains(&format!("!define DESCALL_AUMID \"{}\"", id.identifier)), "{}", id.channel);
            assert!(part.contains(&format!("!define DESCALL_TOAST_CLSID \"{}\"", id.toast_clsid)), "{}", id.channel);
            assert!(part.contains(&format!("!define DESCALL_CAPTURE_HOST \"{}\"", id.capture_host_exe)), "{}", id.channel);
        }
        // Shortcut and exe by the template's own names, never a literal Descall.lnk / Descall.exe.
        assert!(hooks.contains("\"$SMPROGRAMS\\${PRODUCTNAME}.lnk\""));
        assert!(hooks.contains("'\"$INSTDIR\\${MAINBINARYNAME}.exe\" --toast-activated'"));
        assert!(!hooks.contains("$SMPROGRAMS\\Descall.lnk") && !hooks.contains("$INSTDIR\\Descall.exe"));
    }

    /// The release workflow uses this module's names for each channel, and a Dev run never
    /// writes to the production release names (desktop-latest, Descall-Setup.exe, v<version>).
    #[test]
    fn release_workflow_follows_the_channels() {
        let wf = include_str!("../../../../.github/workflows/tauri-release.yml");
        let backend = include_str!("../../../../frontend/backend/lib/desktopTauriUpdates.js");
        for id in [PRODUCTION, DEV] {
            let prefix = id.version_tag_prefix.trim_end_matches('v');
            assert!(wf.contains(&format!("tag=\"{}$v\"", id.version_tag_prefix)), "{}", id.channel);
            assert!(wf.contains(&format!("channel_release={}", id.channel_release)), "{}", id.channel);
            assert!(backend.contains(&format!("release: \"{}\", tagPrefix: \"{}\"", id.channel_release, id.version_tag_prefix)), "{}", id.channel);
            assert!(prefix.starts_with("desktop-"));
            assert!(wf.contains(&format!("'{}'", id.capture_host_exe.trim_end_matches(".exe"))), "{}", id.channel);
            assert!(wf.contains(&format!("'{}'", id.identifier)), "{}", id.channel);
            let app = format!("'{}'", id.product_name);
            assert!(wf.contains(&app), "{}", id.channel);
            let bin = format!("'{}'", id.binary_name);
            assert!(wf.contains(&bin), "{}", id.channel);
        }
        // The Dev publish step only names Dev files and desktop-dev-latest.
        let dev_step = &wf[wf.find("- name: Move the desktop-dev-latest channel").unwrap()..wf.find("- name: Move the desktop-latest channel").unwrap()];
        for prod_only in ["desktop-latest ", "Descall-Setup.exe", "Descall-Desktop-Setup.exe", "Descall-macOS.dmg", "\"v$VERSION\"", "releases/latest"] {
            assert!(!dev_step.contains(prod_only), "{prod_only}");
        }
        assert!(dev_step.contains("gh release upload desktop-dev-latest"));
        let prod_step = &wf[wf.find("- name: Move the desktop-latest channel").unwrap()..];
        assert!(prod_step.contains("if: inputs.promote && needs.preflight.outputs.channel == 'production'"));
        // No migrator / DescallSetup for Dev, the Dev Info.plist and overlay on the Dev path.
        assert!(wf.contains("if: env.CHANNEL == 'production'\n        working-directory: desktop"));
        assert!(wf.contains("cp Info.dev.plist Info.plist"));
        assert!(wf.contains("--config', 'tauri.dev.conf.json'") && wf.contains("--config tauri.dev.conf.json"));
    }
}
