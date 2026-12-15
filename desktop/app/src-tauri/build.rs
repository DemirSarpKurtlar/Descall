//! Tauri build script plus the release channel switch (descall_shell::channel,
//! docs/desktop/dev-channel.md).
//!
//! `DESCALL_CHANNEL=dev` builds Descall Dev: tauri.dev.conf.json is merged over tauri.conf.json
//! for tauri-build (exe resources, icon, manifest) and for `tauri::generate_context!`
//! (identifier, product name, deep-link scheme, updater endpoints), whether the build comes from
//! `tauri build --config tauri.dev.conf.json` (tauri-cli already put it in TAURI_CONFIG; the
//! merge is idempotent) or from a plain `cargo build`. A config that names the Dev identifier
//! without `DESCALL_CHANNEL=dev` (or the reverse) stops the build: the crates read the channel
//! from that variable, so the two can never disagree in a shipped binary.

use serde_json::Value;

const DEV_OVERLAY: &str = "tauri.dev.conf.json";
const DEV_IDENTIFIER: &str = "com.descall.app.dev";

/// JSON merge patch (RFC 7396), as tauri-cli applies `--config`.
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

fn main() {
    println!("cargo:rerun-if-env-changed=DESCALL_CHANNEL");
    println!("cargo:rerun-if-env-changed=TAURI_CONFIG");
    println!("cargo:rerun-if-changed={DEV_OVERLAY}");
    let channel = std::env::var("DESCALL_CHANNEL").unwrap_or_default();
    let inline: Option<Value> = std::env::var("TAURI_CONFIG").ok().filter(|s| !s.trim().is_empty()).map(|s| serde_json::from_str(&s).expect("TAURI_CONFIG is not JSON"));
    let inline_id = inline.as_ref().and_then(|c| c.get("identifier")).and_then(Value::as_str).map(str::to_string);
    match channel.trim() {
        "" | "production" => {
            if inline_id.as_deref() == Some(DEV_IDENTIFIER) {
                panic!("the Tauri config is Descall Dev ({DEV_OVERLAY}) but DESCALL_CHANNEL is not `dev`: set DESCALL_CHANNEL=dev");
            }
        }
        "dev" => {
            if let Some(id) = inline_id.as_deref().filter(|id| *id != DEV_IDENTIFIER) {
                panic!("DESCALL_CHANNEL=dev but the Tauri config sets identifier {id}");
            }
            // Under tauri-cli the bundler (installer name, shortcuts, .app) reads only its own
            // config: without `--config tauri.dev.conf.json` it would package this Dev binary
            // as Descall. (tauri-cli sets TAURI_ENV_TARGET_TRIPLE for the cargo build.)
            println!("cargo:rerun-if-env-changed=TAURI_ENV_TARGET_TRIPLE");
            if std::env::var_os("TAURI_ENV_TARGET_TRIPLE").is_some() && inline_id.as_deref() != Some(DEV_IDENTIFIER) {
                panic!("DESCALL_CHANNEL=dev under tauri-cli needs `--config tauri.dev.conf.json` too");
            }
            let overlay: Value = serde_json::from_str(&std::fs::read_to_string(DEV_OVERLAY).expect("tauri.dev.conf.json")).expect("tauri.dev.conf.json is not JSON");
            // The overlay first, then what the caller passed (release signing, externalBin).
            let mut merged = overlay;
            if let Some(extra) = &inline {
                merge(&mut merged, extra);
            }
            let json = serde_json::to_string(&merged).expect("config JSON");
            // tauri-build reads it from this process; generate_context! from the compiler's env.
            std::env::set_var("TAURI_CONFIG", &json);
            println!("cargo:rustc-env=TAURI_CONFIG={json}");
        }
        other => panic!("DESCALL_CHANNEL must be `dev` or `production`, not `{other}`"),
    }
    tauri_build::build()
}
