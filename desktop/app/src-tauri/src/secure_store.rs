//! Secrets at rest: DPAPI (CurrentUser) with a per-purpose entropy, in
//! %APPDATA%\com.descall.app\secure\*.bin. Same protection class as Electron's safeStorage on
//! Windows (Chromium OSCrypt wraps its key with DPAPI too), without the Local State key file.
//! Windows Credential Manager was considered: its 2.5 KB blob limit (CRED_MAX_CREDENTIAL_BLOB_SIZE)
//! is too small for the multi-account list and the app-lock record, so it is not used.
//!
//! macOS: the login Keychain (generic password, service `com.descall.app.secure`, account =
//! the secret's name), the same store Electron's safeStorage uses there. Other platforms
//! (Linux, never shipped) keep nothing: the session lives for the run only.

#[cfg(windows)]
use std::path::PathBuf;
#[cfg(windows)]
use tauri::Manager;
use tauri::{AppHandle, Runtime};

pub const TOKEN: &str = "auth-token";
pub const APP_LOCK: &str = "app-lock";
#[cfg(windows)]
const ENTROPY_PREFIX: &str = "descall/secure-store/v1/";

#[cfg(windows)]
fn path<R: Runtime>(app: &AppHandle<R>, name: &str) -> Option<PathBuf> {
    let dir = app.path().app_data_dir().ok()?.join("secure");
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join(format!("{name}.bin")))
}

#[cfg(windows)]
pub fn get<R: Runtime>(app: &AppHandle<R>, name: &str) -> Option<String> {
    let sealed = std::fs::read(path(app, name)?).ok()?;
    let entropy = format!("{ENTROPY_PREFIX}{name}");
    let plain = descall_migrate::win::dpapi::unprotect(&sealed, Some(entropy.as_bytes())).ok()?;
    String::from_utf8(plain).ok()
}

#[cfg(windows)]
pub fn set<R: Runtime>(app: &AppHandle<R>, name: &str, value: &str) -> bool {
    let Some(p) = path(app, name) else { return false };
    if value.is_empty() {
        // Nothing stored is the same as removed (token_clear after a sign-out without token
        // answered false and never told the other windows). A delete Windows keeps refusing
        // (the file open in a scanner) empties the file instead: get() reads that as no token,
        // where the signed-out token used to come back at the next start.
        return descall_shell::durable::remove(&p);
    }
    let entropy = format!("{ENTROPY_PREFIX}{name}");
    match descall_migrate::win::dpapi::protect(value.as_bytes(), Some(entropy.as_bytes())) {
        // Flushed temp file + rename (MoveFileEx REPLACE_EXISTING), retried while the target is
        // locked, else written in place (descall_shell::durable): a crash never leaves a
        // half-written token, and a refused rename never leaves the PREVIOUS session in the
        // store (the next start signed in with it, the server refused it: signed out).
        Ok(sealed) => descall_shell::durable::replace(&p, &sealed),
        Err(_) => false,
    }
}

#[cfg(target_os = "macos")]
const KEYCHAIN_SERVICE: &str = descall_shell::channel::CURRENT.keychain_service;

#[cfg(target_os = "macos")]
pub fn get<R: Runtime>(_app: &AppHandle<R>, name: &str) -> Option<String> {
    let bytes = security_framework::passwords::get_generic_password(KEYCHAIN_SERVICE, name).ok()?;
    String::from_utf8(bytes).ok().filter(|s| !s.is_empty())
}

#[cfg(target_os = "macos")]
pub fn set<R: Runtime>(_app: &AppHandle<R>, name: &str, value: &str) -> bool {
    use security_framework::passwords::{delete_generic_password, set_generic_password};
    if value.is_empty() {
        // Removed = nothing stored; an item that was never there is not an error.
        return match delete_generic_password(KEYCHAIN_SERVICE, name) {
            Ok(()) => true,
            Err(e) => e.code() == security_framework_sys::base::errSecItemNotFound,
        };
    }
    // set_generic_password updates an existing item in place (SecItemUpdate).
    set_generic_password(KEYCHAIN_SERVICE, name, value.as_bytes()).is_ok()
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn get<R: Runtime>(_app: &AppHandle<R>, _name: &str) -> Option<String> {
    None
}
#[cfg(not(any(windows, target_os = "macos")))]
pub fn set<R: Runtime>(_app: &AppHandle<R>, _name: &str, _value: &str) -> bool {
    false
}
