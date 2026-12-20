use descall_shell::{clipboard, download, processes};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, Runtime, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;

/// secureToken.set / clear. get() is synchronous for the page: the shim answers it from the
/// boot snapshot (window.__DESCALL_BOOT__.token) plus its own in-memory cache. Accepted from
/// every owner-session window (bridge::is_owner_session). `trusted` (main + admin windows)
/// still gates the other system commands.
fn trusted<R: Runtime>(w: &WebviewWindow<R>) -> bool {
    matches!(w.label(), "main" | "admin" | "signup-stats")
}

/// Page event that keeps each owner window's synchronous secureToken.get() current.
pub const TOKEN_EVENT: &str = "secure-token:changed";


/// Electron read the token file on every secureToken.get(), so a sign-in or sign-out in one
/// window was seen by the others at once. The shim answers get() from a per-window cache:
/// tell the owner windows what the store now holds.
fn publish_token<R: Runtime>(app: &AppHandle<R>, token: Option<&str>) {
    use tauri::{Emitter, EventTarget};
    let _ = app.emit_filter(TOKEN_EVENT, json!({ "token": token }), |t| match t {
        EventTarget::Window { label } | EventTarget::Webview { label } | EventTarget::WebviewWindow { label } | EventTarget::AnyLabel { label } => descall_shell::bridge::is_owner_session(label),
        _ => false,
    });
}

#[tauri::command]
pub fn token_set<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>, token: String) -> bool {
    if token.len() > 16 * 1024 {
        return false;
    }
    // A Descall+ extra-account window stores its own session, never the owner's.
    if crate::premium::account_token(window.label(), Some(token.trim())) {
        return true;
    }
    // Every window on the owner's session, Descall+ pop-outs included (Electron trusted every
    // app page): a username change or a sign-in in a pop-out was refused and the new token
    // lived only in that window, so the next start came back with the old session.
    if !descall_shell::bridge::is_owner_session(window.label()) {
        return false;
    }
    let token = token.trim();
    let ok = crate::secure_store::set(&app, crate::secure_store::TOKEN, token);
    if ok {
        publish_token(&app, Some(token).filter(|t| !t.is_empty()));
    }
    ok
}

#[tauri::command]
pub fn token_clear<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>) -> bool {
    if crate::premium::account_token(window.label(), None) {
        return true;
    }
    if !descall_shell::bridge::is_owner_session(window.label()) {
        return false;
    }
    // Signed out: the Descall+ entitlement claim goes at once (main.cjs secure-token:clear
    // called premium.gate.reset()).
    crate::premium::signed_out();
    let ok = crate::secure_store::set(&app, crate::secure_store::TOKEN, "");
    if ok {
        publish_token(&app, None);
    }
    ok
}

/// clipboard:read-image: PNG bytes (raw IPC body, no base64), empty when there is none.
/// Async, read and encoded on the blocking pool: a sync command runs on the UI thread, and a
/// 4K screenshot (33 MB of RGBA) froze every window while it was converted and encoded.
#[tauri::command]
pub async fn clipboard_read_image<R: Runtime>(app: AppHandle<R>) -> tauri::ipc::Response {
    let bytes = tauri::async_runtime::spawn_blocking(move || match app.clipboard().read_image() {
        Ok(img) => clipboard::encode_png(img.width(), img.height(), img.rgba()),
        Err(_) => Vec::new(),
    })
    .await
    .unwrap_or_default();
    tauri::ipc::Response::new(bytes)
}

/// clipboard:write-text -> { ok } (never rejects).
#[tauri::command]
pub fn clipboard_write_text<R: Runtime>(app: AppHandle<R>, text: String) -> clipboard::WriteResult {
    if let Some(refused) = clipboard::check_text(&text) {
        return refused;
    }
    if app.clipboard().write_text(text).is_ok() {
        clipboard::write_ok()
    } else {
        clipboard::write_failed()
    }
}

/// scan-processes: lowercase image names minus processScanner.cjs BLOCKLIST. With `detail`
/// (scanProcessDetails): `{ names, foreground }`, names in their own casing, newest started
/// first, and the foreground window's exe (frontend/src/lib/activityPick.js ranks the game in
/// front first). Either scan also refreshes the shell's own game reading.
#[tauri::command]
pub async fn processes_scan<R: Runtime>(app: AppHandle<R>, detail: Option<bool>) -> Value {
    let detail = detail.unwrap_or(false);
    let (names, foreground) = tauri::async_runtime::spawn_blocking(move || {
        if detail {
            let names = descall_shell::game_procs::order_newest_first(crate::platform::process_entries());
            (names, descall_shell::game_procs::foreground_for_page(crate::platform::foreground_exe()))
        } else {
            (processes::filter_names(crate::platform::process_names()), None)
        }
    })
    .await
    .unwrap_or_default();
    crate::commands::updates::note_shell_scan(&app, &names);
    if detail {
        json!({ "names": names, "foreground": foreground })
    } else {
        json!(names)
    }
}

/// download-file: http(s) only; a plain file name directly inside Downloads (safeDownload
/// rules), never overwriting an earlier file; shown in Explorer when done.
#[tauri::command]
pub async fn download_file<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>, url: String, filename: String) -> Value {
    if !trusted(&window) && !window.label().starts_with("popout-") {
        return json!({ "success": false, "error": "untrusted window" });
    }
    match fetch_to_downloads(&app, &url, &filename).await {
        Ok(path) => {
            use tauri_plugin_opener::OpenerExt;
            let _ = app.opener().reveal_item_in_dir(&path);
            json!({ "success": true, "path": path.to_string_lossy() })
        }
        Err(e) => {
            log::error!("[download] {e}");
            json!({ "success": false, "error": e })
        }
    }
}

async fn fetch_to_downloads<R: Runtime>(app: &AppHandle<R>, url: &str, filename: &str) -> Result<std::path::PathBuf, String> {
    use futures_util::StreamExt;
    use std::io::Write;
    if !download::is_downloadable_url(url) {
        return Err("download-file: only http(s) URLs".into());
    }
    let dir = app.path().download_dir().map_err(|e| e.to_string())?;
    let (_, safe) = download::resolve_download_path(&dir, filename).map_err(str::to_string)?;
    let target = download::unique_path(&dir, &safe, |p| p.exists());
    let client = crate::tls::client_builder().user_agent(concat!("Descall-Desktop/", env!("CARGO_PKG_VERSION"))).build().map_err(|e| e.to_string())?;
    let res = client.get(url).send().await.map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    if res.content_length().is_some_and(|l| l > download::MAX_DOWNLOAD_BYTES) {
        return Err("file too large".into());
    }
    let part = download::part_path(&target);
    // create_new: never write into a file that is already there (another download of the
    // same name, or anything else that appeared since unique_path looked).
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(&part).map_err(|e| e.to_string())?;
    let mut stream = res.bytes_stream();
    let mut total: u64 = 0;
    while let Some(chunk) = stream.next().await {
        let chunk = match chunk {
            Ok(c) => c,
            Err(e) => {
                drop(file);
                let _ = std::fs::remove_file(&part);
                return Err(e.to_string());
            }
        };
        total += chunk.len() as u64;
        if total > download::MAX_DOWNLOAD_BYTES {
            drop(file);
            let _ = std::fs::remove_file(&part);
            return Err("file too large".into());
        }
        if let Err(e) = file.write_all(&chunk) {
            drop(file);
            let _ = std::fs::remove_file(&part);
            return Err(e.to_string());
        }
    }
    drop(file);
    // rename replaces an existing file on Windows: a same-name download that finished first
    // keeps its file, this one takes the next free name.
    let target = if target.exists() { download::unique_path(&dir, &safe, |p| p.exists()) } else { target };
    if let Err(e) = std::fs::rename(&part, &target) {
        let _ = std::fs::remove_file(&part);
        return Err(e.to_string());
    }
    // Mark of the Web (Zone 3): a program or Office document from a chat opens with
    // SmartScreen / Protected View like any browser download. Not on FAT drives; ignored there.
    let mut stream = target.clone().into_os_string();
    stream.push(download::ZONE_STREAM);
    if let Err(e) = std::fs::write(&stream, download::zone_identifier(url)) {
        log::warn!("[download] no Zone.Identifier: {e}");
    }
    Ok(target)
}
