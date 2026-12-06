//! Bad-release roll back around an update install (rules: descall_shell::rollback; Electron
//! counterpart: updateRecover.cjs and the `boot-ok` marker).
//!
//! In the app: [`prepare`] right before a relaunching install, [`write_boot_ok`] once the main
//! page has loaded, [`is_blocked`] in the update check, [`cleanup_on_start`].
//! As the watcher (`descall-update-watch.exe --descall-update-watch <pending>`, started by
//! [`prepare`], handled in main() before Tauri starts): [`run_watch`].

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use descall_shell::rollback::{self, Pending, Phase, Seen, Step};
use tauri::{AppHandle, Runtime};

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn stamp(p: &Path) -> Option<(u64, u64)> {
    let m = std::fs::metadata(p).ok()?;
    let mtime = m.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64;
    Some((m.len(), mtime))
}

/// Writes this build's version into `boot-ok` (main.cjs did it on every start).
pub fn write_boot_ok<R: Runtime>(app: &AppHandle<R>) {
    if let Some(dir) = crate::state::data_dir(app) {
        let _ = std::fs::write(dir.join(rollback::BOOT_OK_FILE), rollback::boot_ok_text(&app.package_info().version.to_string()));
    }
}

/// A version this install rolled back from is never offered again.
pub fn is_blocked<R: Runtime>(app: &AppHandle<R>, version: &str) -> bool {
    let Some(dir) = crate::state::data_dir(app) else { return false };
    let text = std::fs::read_to_string(dir.join(rollback::BLOCKED_FILE)).ok();
    rollback::is_blocked(text.as_deref(), version)
}

/// No watch in progress: the copies of an earlier update can go.
pub fn cleanup_on_start<R: Runtime>(app: &AppHandle<R>) {
    let Some(dir) = crate::state::data_dir(app) else { return };
    if dir.join(rollback::PENDING_FILE).exists() {
        return;
    }
    let backup = dir.join(rollback::BACKUP_DIR);
    if backup.exists() {
        // Fails harmlessly while a finishing watcher still runs from there.
        let _ = std::fs::remove_dir_all(&backup);
    }
}

/// Before a relaunching install: save the files the installer replaces, record the install
/// and start the watcher from the saved copy. Best effort: a failure here never blocks the
/// update (it only goes without the safety net), and is logged.
pub fn prepare<R: Runtime>(app: &AppHandle<R>, to: &str) {
    match prepare_inner(app, to) {
        Ok(()) => log::info!("[updater] roll back watch armed for v{to}"),
        Err(e) => log::warn!("[updater] roll back watch not armed: {e}"),
    }
}

/// The install did not start after all: the watcher stops at its next poll (its pending
/// record is gone) and the old build simply keeps running.
pub fn disarm<R: Runtime>(app: &AppHandle<R>) {
    if let Some(dir) = crate::state::data_dir(app) {
        let _ = std::fs::remove_file(dir.join(rollback::PENDING_FILE));
    }
}

fn prepare_inner<R: Runtime>(app: &AppHandle<R>, to: &str) -> Result<(), String> {
    let data = crate::state::data_dir(app).ok_or("no data folder")?;
    // A watcher from an install that never started leaves at its next poll once its record
    // is gone; its exe may still be locked, so every install saves into a folder of its own
    // (never a wait here: install() can run on the UI thread).
    let _ = std::fs::remove_file(data.join(rollback::PENDING_FILE));
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe_dir = exe.parent().ok_or("exe has no folder")?.to_path_buf();
    let root = data.join(rollback::BACKUP_DIR);
    if let Ok(old) = std::fs::read_dir(&root) {
        for e in old.flatten() {
            let _ = std::fs::remove_dir_all(e.path());
        }
    }
    let backup = root.join(format!("{}-{}", rollback::BACKUP_DIR, now_ms()));
    std::fs::create_dir_all(&backup).map_err(|e| e.to_string())?;
    let watch_exe = backup.join(rollback::WATCH_EXE);
    std::fs::copy(&exe, &watch_exe).map_err(|e| format!("copy exe: {e}"))?;
    for name in rollback::SIDE_FILES {
        let src = exe_dir.join(name);
        if src.exists() {
            std::fs::copy(&src, backup.join(name)).map_err(|e| format!("copy {name}: {e}"))?;
        }
    }
    let (exe_len, exe_mtime_ms) = stamp(&exe).ok_or("exe has no metadata")?;
    let pending = Pending {
        from: app.package_info().version.to_string(),
        to: to.to_string(),
        exe: exe.to_string_lossy().into_owned(),
        data_dir: data.to_string_lossy().into_owned(),
        backup_dir: backup.to_string_lossy().into_owned(),
        exe_len,
        exe_mtime_ms,
        relaunch_marker: std::fs::read_to_string(data.join(crate::boot::RELAUNCH_MARKER)).ok(),
        at_ms: now_ms(),
    };
    let pending_path = data.join(rollback::PENDING_FILE);
    std::fs::write(&pending_path, serde_json::to_string(&pending).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    spawn_watcher(&watch_exe, &pending_path).map_err(|e| {
        let _ = std::fs::remove_file(&pending_path);
        format!("start watcher: {e}")
    })
}

fn spawn_watcher(exe: &Path, pending: &Path) -> std::io::Result<()> {
    let mut cmd = std::process::Command::new(exe);
    cmd.arg(rollback::WATCH_ARG).arg(pending);
    if let Some(dir) = exe.parent() {
        cmd.current_dir(dir);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // DETACHED_PROCESS | CREATE_NO_WINDOW: outlives this process, never a console.
        cmd.creation_flags(0x0000_0008 | 0x0800_0000);
    }
    cmd.spawn().map(|_| ())
}

/// Watcher entry point (main() returns right after): follows descall_shell::rollback::step.
pub fn run_watch(pending_path: &str) {
    let path = PathBuf::from(pending_path);
    let Some(p) = std::fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str::<Pending>(&t).ok()) else {
        log::warn!("[update-watch] no readable pending record");
        return;
    };
    let data = PathBuf::from(&p.data_dir);
    let exe = PathBuf::from(&p.exe);
    let boot_ok = data.join(rollback::BOOT_OK_FILE);
    // The installing build wrote its own version at start: only a fresh line counts.
    let _ = std::fs::remove_file(&boot_ok);
    log::info!("[update-watch] v{} -> v{}: waiting for the install", p.from, p.to);
    let mut phase = rollback::start(now_ms());
    loop {
        std::thread::sleep(Duration::from_millis(rollback::POLL_MS));
        if !path.exists() && matches!(phase, Phase::AwaitInstall { .. }) {
            log::info!("[update-watch] install called off");
            return;
        }
        let text = std::fs::read_to_string(&boot_ok).unwrap_or_default();
        let seen = Seen {
            now: now_ms(),
            exe_changed: stamp(&exe).is_some_and(|s| s != (p.exe_len, p.exe_mtime_ms)),
            boot_ok_new: rollback::boot_ok_has(&text, &p.to),
            boot_ok_old: matches!(phase, Phase::AwaitRestored { .. }) && rollback::boot_ok_has(&text, &p.from),
            app_running: sys::running(&exe),
        };
        match rollback::step(&mut phase, seen) {
            Step::Wait => continue,
            Step::Updated => {
                log::info!("[update-watch] v{} is up", p.to);
                break;
            }
            Step::RollBack => {
                log::error!("[update-watch] v{} did not start within {} s: rolling back to v{}", p.to, rollback::BOOT_OK_WAIT_MS / 1000, p.from);
                roll_back(&p, &exe, &data);
            }
            Step::RelaunchOld => {
                log::warn!("[update-watch] the installer never replaced the app: starting v{} again", p.from);
                relaunch(&p, &exe, &data);
                break;
            }
            Step::Finished => break,
            Step::OpenDownload => {
                log::error!("[update-watch] v{} did not start either: opening the download page", p.from);
                sys::open_url(rollback::DOWNLOAD_URL);
                break;
            }
        }
    }
    let _ = std::fs::remove_file(&path);
    log::logger().flush();
}

fn roll_back(p: &Pending, exe: &Path, data: &Path) {
    let dir = exe.parent().map(Path::to_path_buf).unwrap_or_default();
    let backup = PathBuf::from(&p.backup_dir);
    sys::stop(exe);
    for name in rollback::SIDE_FILES {
        sys::stop(&dir.join(name));
    }
    let mut restored = copy_retry(&backup.join(rollback::WATCH_EXE), exe);
    for name in rollback::SIDE_FILES {
        let src = backup.join(name);
        if src.exists() {
            restored &= copy_retry(&src, &dir.join(name));
        }
    }
    let blocked = data.join(rollback::BLOCKED_FILE);
    let prev = std::fs::read_to_string(&blocked).ok();
    let _ = std::fs::write(&blocked, rollback::add_blocked(prev.as_deref(), &p.to));
    if !restored {
        log::error!("[update-watch] could not put v{} back", p.from);
    }
    let _ = std::fs::remove_file(data.join(rollback::BOOT_OK_FILE));
    relaunch(p, exe, data);
}

/// The exe can stay locked for a moment after its process ended (antivirus, the loader).
fn copy_retry(src: &Path, dst: &Path) -> bool {
    for _ in 0..20 {
        if std::fs::copy(src, dst).is_ok() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    false
}

fn relaunch(p: &Pending, exe: &Path, data: &Path) {
    if let Some(marker) = rollback::refreshed_marker(p.relaunch_marker.as_deref(), now_ms()) {
        let _ = std::fs::write(data.join(crate::boot::RELAUNCH_MARKER), marker);
    }
    let mut cmd = std::process::Command::new(exe);
    if let Some(dir) = exe.parent() {
        cmd.current_dir(dir);
    }
    if let Err(e) = cmd.spawn() {
        log::error!("[update-watch] could not start Descall: {e}");
    }
}

#[cfg(windows)]
mod sys {
    use std::path::Path;

    use windows::core::{HSTRING, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, MAX_PATH};
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, TerminateProcess, WaitForSingleObject, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    fn same(a: &Path, b: &str) -> bool {
        a.to_string_lossy().eq_ignore_ascii_case(b)
    }

    /// Process ids whose image is exactly `exe` (by full path: the watcher itself runs another file).
    fn pids(exe: &Path) -> Vec<u32> {
        let mut out = Vec::new();
        let me = std::process::id();
        unsafe {
            let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return out };
            let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
            if Process32FirstW(snap, &mut e).is_ok() {
                loop {
                    if e.th32ProcessID != me {
                        if let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, e.th32ProcessID) {
                            let mut buf = [0u16; MAX_PATH as usize * 4];
                            let mut len = buf.len() as u32;
                            if QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok() && same(exe, &String::from_utf16_lossy(&buf[..len as usize])) {
                                out.push(e.th32ProcessID);
                            }
                            let _ = CloseHandle(h);
                        }
                    }
                    if Process32NextW(snap, &mut e).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snap);
        }
        out
    }

    pub fn running(exe: &Path) -> bool {
        !pids(exe).is_empty()
    }

    /// Ends every process of `exe` (a build that hangs before its page loads).
    pub fn stop(exe: &Path) {
        for pid in pids(exe) {
            unsafe {
                if let Ok(h) = OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, false, pid) {
                    let _ = TerminateProcess(h, 1);
                    let _ = WaitForSingleObject(h, 5000);
                    let _ = CloseHandle(h);
                }
            }
        }
    }

    pub fn open_url(url: &str) {
        unsafe {
            ShellExecuteW(None, &HSTRING::from("open"), &HSTRING::from(url), None, None, SW_SHOWNORMAL);
        }
    }
}

#[cfg(not(windows))]
mod sys {
    use std::path::Path;
    pub fn running(_exe: &Path) -> bool {
        false
    }
    pub fn stop(_exe: &Path) {}
    pub fn open_url(_url: &str) {}
}

#[cfg(test)]
mod tests {
    #[test]
    fn wired_into_the_app() {
        let main = include_str!("main.rs");
        let watch = main.find("rollback::watch_arg(&argv)").expect("main() handles the watcher mode");
        let builder = main.find("tauri::Builder::default()").unwrap();
        assert!(watch < builder, "the watcher returns before Tauri (no single-instance, no window)");
        assert!(main.contains("update_watch::write_boot_ok("), "boot-ok is written once the main page loads");
        assert!(main.contains("update_watch::cleanup_on_start("));
        let updates = include_str!("commands/updates.rs");
        assert!(updates.contains("update_watch::is_blocked("), "a rolled back version is never offered again");
        let install = &updates[updates.find("fn install<R").unwrap()..updates.find("fn unloads_before_install").unwrap()];
        let marker = install.find("write_relaunch_marker_as").unwrap();
        let prep = install.find("update_watch::prepare(").expect("relaunching installs arm the watch");
        assert!(marker < prep, "the relaunch marker exists before the watch saves it");
        assert!(install[..prep].contains("if relaunch"), "the quit install is not watched (Electron's quiet quit)");
    }
}
