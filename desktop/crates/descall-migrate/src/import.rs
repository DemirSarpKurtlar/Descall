//! For the new app's first start: take the sealed handoff (once), or fall back to reading
//! Electron's own files with OSCrypt when there is no handoff (manual install from the
//! website, or a handoff older than 72 h).
//!
//! `take` always shreds the file after reading it, valid or not: a secret must not wait
//! on disk for a second reader.
//!
//! The fallback ([`fallback_handoff`]) builds the same [`Handoff`] the Electron bridge would
//! have sent (migrationBridge.cjs buildHandoff) from the files that bridge reads, so the app
//! applies it through the same code path: the main token (`auth-token.bin`), each Descall+
//! extra account's token (`premium/accounts/<id>/auth-token.bin`), the app lock PIN record
//! (`premium/app-lock.bin`, a salted scrypt hash, never the PIN) and the plain Descall+
//! settings (`premium-settings.json`, `premium/*.json`, the account list included).
//! The three secrets are Electron safeStorage files: OSCrypt "v10" (Electron 45's async
//! safeStorage writes the same format with the same DPAPI-wrapped key), or plain UTF-8 when
//! Electron had no key store (tokenCrypto.cjs encryptText).
//! Not recoverable on this path: the localStorage of the main window and of each extra
//! account's partition (Chromium LevelDB; app settings start at their defaults, the server
//! profile keeps the account's own), the window position and the UI locale; and any secret
//! Windows cannot unwrap (another Windows user, a reinstalled Windows: the DPAPI key is
//! gone), which then stays signed out / off, as before.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::handoff::{Account, Handoff, Secret};

pub fn handoff_path(work_dir: &Path) -> PathBuf {
    work_dir.join("handoff.bin")
}

/// Parse and validate decrypted handoff bytes. `expected_migration_id`: when the app was
/// started by the migrator (`--migrated`), the id from state.json must match.
pub fn parse(plain: &[u8], now_unix: u64, expected_migration_id: Option<&str>) -> crate::Result<Handoff> {
    let h: Handoff = serde_json::from_slice(plain)?;
    h.validate(now_unix)?;
    if let Some(id) = expected_migration_id {
        if !h.migration_id.is_empty() && h.migration_id != id {
            return Err(crate::MigrateError::Handoff("handoff belongs to another migration".into()));
        }
    }
    Ok(h)
}

/// Electron secret files to try with the OSCrypt fallback: (purpose, path).
pub fn electron_secret_files(user_data: &Path, account_ids: &[String]) -> Vec<(String, PathBuf)> {
    let mut v = vec![("token".to_string(), user_data.join("auth-token.bin")), ("appLock".to_string(), user_data.join("premium").join("app-lock.bin"))];
    for id in account_ids.iter().filter(|id| crate::handoff::is_account_id(id)) {
        v.push((format!("account:{id}"), user_data.join("premium").join("accounts").join(id).join("auth-token.bin")));
    }
    v
}

/// Windows: DPAPI-seal and store the handoff (owner-only, CREATE_NEW).
#[cfg(windows)]
pub fn seal_to(work_dir: &Path, h: &Handoff) -> crate::Result<()> {
    let plain = zeroize::Zeroizing::new(serde_json::to_vec(h)?);
    let sealed = crate::win::dpapi::protect(&plain, Some(crate::handoff::ENTROPY))?;
    crate::win::secure_file::create_owner_only_dir(work_dir)?;
    let path = handoff_path(work_dir);
    if path.exists() {
        crate::win::secure_file::shred(&path);
    }
    crate::win::secure_file::write_owner_only(&path, &sealed)?;
    Ok(())
}

/// Windows: read, unseal, validate and shred the handoff. `Ok(None)` when there is none.
#[cfg(windows)]
pub fn take(work_dir: &Path, now_unix: u64, expected_migration_id: Option<&str>) -> crate::Result<Option<Handoff>> {
    let path = handoff_path(work_dir);
    let sealed = match std::fs::read(&path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    let result = crate::win::dpapi::unprotect(&sealed, Some(crate::handoff::ENTROPY)).map(zeroize::Zeroizing::new);
    crate::win::secure_file::shred(&path);
    let plain = result?;
    parse(&plain, now_unix, expected_migration_id).map(Some)
}

/// The text of one Electron safeStorage file: a "v10" blob goes to `decrypt_v10` (OSCrypt with
/// the unwrapped key); anything else is the plain UTF-8 copy Electron wrote when it had no
/// key store. The caller checks the shape (JWT, JSON object), as tokenCrypto.cjs does.
pub fn secret_text(blob: &[u8], decrypt_v10: &dyn Fn(&[u8]) -> Option<String>) -> Option<String> {
    if blob.starts_with(crate::oscrypt::V10) {
        return decrypt_v10(blob);
    }
    String::from_utf8(blob.to_vec()).ok()
}

/// Ids of the Descall+ extra accounts that have a token file, sorted, capped like the handoff.
pub fn electron_account_ids(user_data: &Path) -> Vec<String> {
    let dir = user_data.join("premium").join("accounts");
    let mut ids: Vec<String> = std::fs::read_dir(&dir)
        .map(|rd| rd.filter_map(|e| e.ok()).filter_map(|e| e.file_name().into_string().ok()).filter(|id| crate::handoff::is_account_id(id)).collect())
        .unwrap_or_default();
    ids.retain(|id| dir.join(id).join("auth-token.bin").is_file());
    ids.sort();
    ids.truncate(crate::handoff::MAX_ACCOUNTS);
    ids
}

/// Most premium files the bridge sends (migrationBridge.cjs readPremiumFiles).
const BRIDGE_PREMIUM_FILES: usize = 60;

/// `premium-settings.json` and `premium/<n>.json` under the bridge's names
/// (`premium.<n>.json`), files up to 1 MiB, only names [`crate::app::premium_file_target`]
/// accepts. The account list (`premium/accounts.json`) is one of them.
pub fn electron_premium_files(user_data: &Path) -> BTreeMap<String, String> {
    let read = |path: &Path| -> Option<String> {
        let meta = std::fs::metadata(path).ok()?;
        if !meta.is_file() || meta.len() > crate::handoff::MAX_PREMIUM_FILE_BYTES as u64 {
            return None;
        }
        std::fs::read_to_string(path).ok()
    };
    let mut out = BTreeMap::new();
    if let Some(body) = read(&user_data.join("premium-settings.json")) {
        out.insert("premium-settings.json".to_string(), body);
    }
    let mut names: Vec<String> = std::fs::read_dir(user_data.join("premium"))
        .map(|rd| rd.filter_map(|e| e.ok()).filter_map(|e| e.file_name().into_string().ok()).collect())
        .unwrap_or_default();
    names.sort();
    for n in names {
        if out.len() >= BRIDGE_PREMIUM_FILES {
            break;
        }
        let name = format!("premium.{n}");
        if crate::app::premium_file_target(&name).is_none() {
            continue;
        }
        if let Some(body) = read(&user_data.join("premium").join(&n)) {
            out.insert(name, body);
        }
    }
    out
}

/// The fallback handoff from Electron's own userData (see the module docs). `decrypt_v10`
/// opens a safeStorage "v10" blob (None when it cannot). Each part is checked like the bridge
/// checks it; a part that does not pass is left out, never the whole import. None when there
/// is nothing at all to carry over.
pub fn fallback_handoff(user_data: &Path, now_unix: u64, decrypt_v10: &dyn Fn(&[u8]) -> Option<String>) -> Option<Handoff> {
    let secret = |path: PathBuf| -> Option<String> { secret_text(&std::fs::read(path).ok()?, decrypt_v10) };
    let jwt = |path: PathBuf| secret(path).filter(|t| crate::handoff::looks_like_jwt(t)).map(Secret);
    let token = jwt(user_data.join("auth-token.bin"));
    let accounts: Vec<Account> = electron_account_ids(user_data)
        .into_iter()
        .filter_map(|id| {
            let token = jwt(user_data.join("premium").join("accounts").join(&id).join("auth-token.bin"))?;
            Some(Account { id, token, ..Default::default() })
        })
        .collect();
    let app_lock_record = secret(user_data.join("premium").join("app-lock.bin")).filter(|r| crate::handoff::is_app_lock_record(r)).map(Secret);
    let premium_files = electron_premium_files(user_data);
    if token.is_none() && accounts.is_empty() && app_lock_record.is_none() && premium_files.is_empty() {
        return None;
    }
    let h = Handoff { version: crate::handoff::VERSION, created_at_unix: now_unix, token, accounts, app_lock_record, premium_files, ..Default::default() };
    match h.validate(now_unix) {
        Ok(()) => Some(h),
        // Not reachable with the checks above; keep at least the session if it ever is.
        Err(_) => h.token.clone().map(|token| Handoff { version: crate::handoff::VERSION, created_at_unix: now_unix, token: Some(token), ..Default::default() }),
    }
}

/// Windows: [`fallback_handoff`] with Electron's OSCrypt key (Local State, unwrapped with DPAPI
/// once). Without a usable key only plain (unencrypted) files and the settings come over.
#[cfg(windows)]
pub fn electron_fallback(user_data: &Path, now_unix: u64) -> Option<Handoff> {
    let key = crate::oscrypt::electron_key(user_data).ok();
    fallback_handoff(user_data, now_unix, &|blob| key.as_ref().and_then(|k| crate::oscrypt::decrypt_v10(k, blob).ok()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_checks_the_migration_id() {
        let h = serde_json::json!({ "version": 1, "createdAtUnix": 1000, "migrationId": "mig-1234-x", "token": "eyJhbGciOi.eyJzdWIiOiIx.c2ln" });
        let b = serde_json::to_vec(&h).unwrap();
        assert!(parse(&b, 1001, Some("mig-1234-x")).is_ok());
        assert!(parse(&b, 1001, None).is_ok());
        assert!(parse(&b, 1001, Some("mig-other-1")).is_err());
        assert!(parse(b"garbage", 1001, None).is_err());
    }

    #[test]
    fn fallback_file_list_skips_bad_ids() {
        let files = electron_secret_files(Path::new("/u"), &["0123456789ab".into(), "../x".into()]);
        assert_eq!(files.len(), 3);
        assert!(files[2].1.ends_with("premium/accounts/0123456789ab/auth-token.bin"));
    }

    const KEY: [u8; 32] = [7u8; 32];
    const JWT_MAIN: &str = "eyJhbGciOi.eyJzdWIiOiIx.c2ln";
    const JWT_ACCT: &str = "eyJhbGciOi.eyJzdWIiOiIy.c2ln";
    const LOCK: &str = r#"{"v":1,"salt":"c2FsdA","hash":"aGFzaA","n":16384}"#;

    fn seal(text: &str) -> Vec<u8> {
        use aes_gcm::aead::{Aead, KeyInit};
        let cipher = aes_gcm::Aes256Gcm::new_from_slice(&KEY).unwrap();
        let nonce = [3u8; 12];
        let mut blob = crate::oscrypt::V10.to_vec();
        blob.extend_from_slice(&nonce);
        blob.extend_from_slice(&cipher.encrypt(aes_gcm::Nonce::from_slice(&nonce), text.as_bytes()).unwrap());
        blob
    }
    fn open_with(key: [u8; 32]) -> impl Fn(&[u8]) -> Option<String> {
        move |blob| crate::oscrypt::decrypt_v10(&key, blob).ok()
    }
    fn write(path: &Path, bytes: &[u8]) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }

    /// An Electron 4.x userData as the website installer finds it (no handoff).
    fn electron_user_data() -> tempfile::TempDir {
        let t = tempfile::tempdir().unwrap();
        let ud = t.path();
        write(&ud.join("auth-token.bin"), &seal(JWT_MAIN));
        let acct = ud.join("premium").join("accounts");
        write(&acct.join("0123456789ab").join("auth-token.bin"), &seal(JWT_ACCT));
        // Written while Electron had no key store: plain UTF-8 (tokenCrypto.cjs encryptText).
        write(&acct.join("aaaaaaaaaaaa").join("auth-token.bin"), JWT_ACCT.as_bytes());
        write(&acct.join("bbbbbbbbbbbb").join("other.txt"), b"no token here");
        write(&acct.join("not-an-id").join("auth-token.bin"), &seal(JWT_ACCT));
        write(&acct.join("cccccccccccc").join("auth-token.bin"), &seal("not a jwt"));
        write(&ud.join("premium").join("app-lock.bin"), &seal(LOCK));
        write(&ud.join("premium-settings.json"), br#"{"app_lock":{"enabled":true},"global_ptt":{"key":"F8"}}"#);
        write(&ud.join("premium").join("accounts.json"), br#"{"accounts":[{"id":"0123456789ab"},{"id":"aaaaaaaaaaaa"}]}"#);
        write(&ud.join("premium").join("hud.json"), br#"{"x":1}"#);
        write(&ud.join("premium").join("notes.txt"), b"not a settings file");
        write(&ud.join("premium").join("big.json"), &vec![b' '; crate::handoff::MAX_PREMIUM_FILE_BYTES + 1]);
        t
    }

    #[test]
    fn fallback_carries_lock_accounts_and_premium_settings() {
        let t = electron_user_data();
        let h = fallback_handoff(t.path(), 5000, &open_with(KEY)).expect("something to import");
        h.validate(5000).expect("a valid handoff, applied like the bridge's");
        assert_eq!(h.token.as_ref().map(|s| s.0.as_str()), Some(JWT_MAIN));
        let ids: Vec<&str> = h.accounts.iter().map(|a| a.id.as_str()).collect();
        assert_eq!(ids, ["0123456789ab", "aaaaaaaaaaaa"], "encrypted and plain account tokens; no bad id, no token-less or non-JWT account");
        assert!(h.accounts.iter().all(|a| a.token.0 == JWT_ACCT && a.local_storage.is_empty()));
        assert_eq!(h.app_lock_record.as_ref().map(|s| s.0.as_str()), Some(LOCK), "the PIN record (salted hash) comes over");
        let names: Vec<&str> = h.premium_files.keys().map(String::as_str).collect();
        assert_eq!(names, ["premium-settings.json", "premium.accounts.json", "premium.hud.json"], "settings and account list; no .txt, no oversized file");
        for n in &names {
            assert!(crate::app::premium_file_target(n).is_some(), "{n} lands where src/premium reads it");
        }
        assert_eq!(crate::app::premium_file_target("premium.accounts.json").unwrap(), Path::new("premium").join("accounts.json"));
        assert!(h.has_session());
        assert!(h.local_storage.is_empty() && h.window_state.is_none() && h.locale.is_none(), "nothing this path cannot read");
    }

    #[test]
    fn fallback_without_the_key_keeps_plain_files_and_settings() {
        // Another Windows user / a reinstalled Windows: DPAPI cannot unwrap Electron's key.
        let t = electron_user_data();
        let h = fallback_handoff(t.path(), 5000, &|_| None).unwrap();
        assert!(h.token.is_none() && h.app_lock_record.is_none(), "encrypted secrets stay behind");
        assert_eq!(h.accounts.len(), 1, "only the plain account token");
        assert_eq!(h.premium_files.len(), 3);
        let wrong = fallback_handoff(t.path(), 5000, &open_with([1u8; 32])).unwrap();
        assert!(wrong.token.is_none() && wrong.app_lock_record.is_none());
    }

    #[test]
    fn fallback_rejects_bad_secret_shapes() {
        let t = tempfile::tempdir().unwrap();
        write(&t.path().join("auth-token.bin"), &seal("{\"not\":\"a jwt\"}"));
        write(&t.path().join("premium").join("app-lock.bin"), &seal("[1,2,3]"));
        assert!(fallback_handoff(t.path(), 5000, &open_with(KEY)).is_none(), "no JWT, no JSON object, no settings: nothing to import");
        let empty = tempfile::tempdir().unwrap();
        assert!(fallback_handoff(empty.path(), 5000, &open_with(KEY)).is_none());
        assert!(fallback_handoff(&empty.path().join("missing"), 5000, &open_with(KEY)).is_none());
    }

    #[test]
    fn secret_text_reads_v10_or_plain() {
        assert_eq!(secret_text(&seal(JWT_MAIN), &open_with(KEY)).as_deref(), Some(JWT_MAIN));
        assert_eq!(secret_text(JWT_MAIN.as_bytes(), &|_| panic!("plain text is not decrypted")).as_deref(), Some(JWT_MAIN));
        assert_eq!(secret_text(&seal(JWT_MAIN), &|_| None), None);
        assert_eq!(secret_text(&[0xff, 0xfe], &|_| None), None);
    }

    #[test]
    fn account_ids_are_capped_and_sorted() {
        let t = tempfile::tempdir().unwrap();
        for i in 0..(crate::handoff::MAX_ACCOUNTS + 3) {
            write(&t.path().join("premium").join("accounts").join(format!("{:012x}", 100 - i)).join("auth-token.bin"), b"x");
        }
        let ids = electron_account_ids(t.path());
        assert_eq!(ids.len(), crate::handoff::MAX_ACCOUNTS);
        assert!(ids.windows(2).all(|w| w[0] < w[1]));
    }
}
