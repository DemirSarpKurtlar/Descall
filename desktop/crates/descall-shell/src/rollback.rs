//! Bad-release safety net for update installs: the Tauri counterpart of Electron's
//! updateRecover.cjs + the `boot-ok` marker main.cjs writes on every start.
//!
//! Electron: before a relaunching install a detached wscript waited for the installer, then
//! polled `userData/boot-ok` for the new version for 45 s; without it, it ran one clean
//! reinstall and finally opened the download page. A clean reinstall does not help when the
//! release itself is broken, so Descall goes one step further and puts the previous build back:
//!
//! 1. before a relaunching install (never on Quit, like Electron's quiet quit) the app copies
//!    its own `Descall.exe` and `descall-capture-host.exe` to `<data>/update-rollback/`
//!    (the exe under [`WATCH_EXE`], a name the NSIS installer does not stop), writes
//!    [`PENDING_FILE`] and starts that copy with [`WATCH_ARG`];
//! 2. the watcher deletes `boot-ok`, waits for the installer to replace `Descall.exe`, then for
//!    the new build to write its version into `boot-ok` (the main page loaded);
//! 3. no `boot-ok` within [`BOOT_OK_WAIT_MS`] of the install: the new build is stopped, the
//!    saved files go back, the version goes on the block list ([`BLOCKED_FILE`]) so the updater
//!    never offers it again (no install / roll back loop; a newer release is offered as usual),
//!    and the previous build starts the way the user left it;
//! 4. the restored build does not come up either: the download page opens (Electron's last
//!    step too).
//!
//! The installer never replaced the exe within [`INSTALL_TIMEOUT_MS`] (it failed to start or
//! was refused): the old build is still in place and starts again unless it already runs.

use serde::{Deserialize, Serialize};

pub const WATCH_ARG: &str = "--descall-update-watch";
pub const WATCH_EXE: &str = "descall-update-watch.exe";
pub const BACKUP_DIR: &str = "update-rollback";
pub const PENDING_FILE: &str = "update-pending.json";
pub const BLOCKED_FILE: &str = "update-blocked.json";
/// Same file and line format as Electron (`userData/boot-ok`, the version).
pub const BOOT_OK_FILE: &str = "boot-ok";
/// The other file the payload carries (descall-setup layout.rs CAPTURE_HOST).
pub const SIDE_FILES: &[&str] = &[crate::channel::CURRENT.capture_host_exe];
/// Where the page that explains a manual reinstall lives (updateRecover.cjs opened the setup).
pub const DOWNLOAD_URL: &str = "https://descall.com/download";

/// Electron polled 45 s after its installer returned; this clock starts when the installer
/// replaced the exe, so it also covers the rest of the install and the relaunch.
pub const BOOT_OK_WAIT_MS: u64 = 75 * 1000;
/// The restored build gets Electron's 45 s.
pub const RESTORED_BOOT_WAIT_MS: u64 = 45 * 1000;
/// The installer has this long to replace the exe (a slow disk, an antivirus scan).
pub const INSTALL_TIMEOUT_MS: u64 = 10 * 60 * 1000;
pub const POLL_MS: u64 = 1000;
/// Versions kept on the block list.
pub const MAX_BLOCKED: usize = 10;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Pending {
    /// Version that installs the update (rolled back to).
    pub from: String,
    /// Version being installed.
    pub to: String,
    /// Installed `Descall.exe`.
    pub exe: String,
    /// App data folder holding `boot-ok`, the block list and the relaunch marker.
    pub data_dir: String,
    /// Copies of the files being replaced.
    pub backup_dir: String,
    /// Size and modification time (ms since the epoch) of the installed exe at backup time:
    /// a change means the installer wrote it.
    pub exe_len: u64,
    pub exe_mtime_ms: u64,
    /// Relaunch marker body to rewrite before starting the restored build (the app's own
    /// one-shot `updater-relaunch.json`, so it comes back shown / minimized / in the tray).
    #[serde(default)]
    pub relaunch_marker: Option<String>,
    pub at_ms: u64,
}

/// `WATCH_ARG <path>` or `WATCH_ARG=<path>` in argv: the pending file to watch.
pub fn watch_arg(argv: &[String]) -> Option<String> {
    let mut it = argv.iter().skip(1);
    while let Some(a) = it.next() {
        if a == WATCH_ARG {
            return it.next().filter(|p| !p.is_empty()).cloned();
        }
        if let Some(p) = a.strip_prefix(WATCH_ARG).and_then(|r| r.strip_prefix('=')) {
            return (!p.is_empty()).then(|| p.to_string());
        }
    }
    None
}

/// Electron's BootOk(): any line equal to the version.
pub fn boot_ok_has(text: &str, version: &str) -> bool {
    let v = version.trim();
    !v.is_empty() && text.lines().any(|l| l.trim() == v)
}

/// What the app writes on start: its version (Electron wrote only the version too).
pub fn boot_ok_text(version: &str) -> String {
    version.trim().to_string()
}

fn blocked_list(json: Option<&str>) -> Vec<String> {
    json.and_then(|t| serde_json::from_str::<Vec<String>>(t).ok()).unwrap_or_default()
}

/// The update to `version` rolled back once: never offered again.
pub fn is_blocked(json: Option<&str>, version: &str) -> bool {
    let v = version.trim().trim_start_matches('v');
    blocked_list(json).iter().any(|b| b.trim().trim_start_matches('v') == v)
}

pub fn add_blocked(json: Option<&str>, version: &str) -> String {
    let v = version.trim().trim_start_matches('v').to_string();
    let mut list: Vec<String> = blocked_list(json).into_iter().filter(|b| b.trim_start_matches('v') != v).collect();
    list.push(v);
    let skip = list.len().saturating_sub(MAX_BLOCKED);
    serde_json::to_string(&list[skip..]).unwrap_or_else(|_| "[]".into())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Phase {
    /// Waiting for the installer to replace the exe.
    AwaitInstall { since: u64 },
    /// The exe changed: waiting for the new build's boot-ok.
    AwaitBoot { since: u64 },
    /// Rolled back: waiting for the previous build's boot-ok.
    AwaitRestored { since: u64 },
    Done,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Seen {
    pub now: u64,
    pub exe_changed: bool,
    /// `boot-ok` holds the new version.
    pub boot_ok_new: bool,
    /// `boot-ok` holds the previous version (only read after a roll back).
    pub boot_ok_old: bool,
    /// Some process runs the installed exe.
    pub app_running: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    Wait,
    /// The new build is up: clean up, nothing else.
    Updated,
    /// Stop the new build, put the saved files back, block the version, start the old build.
    RollBack,
    /// The installer never ran: start the old build again (it is still installed).
    RelaunchOld,
    /// Nothing more to do (the old build already runs, or it came back after a roll back).
    Finished,
    /// Even the restored build did not come up: open the download page.
    OpenDownload,
}

pub fn start(now: u64) -> Phase {
    Phase::AwaitInstall { since: now }
}

pub fn step(phase: &mut Phase, s: Seen) -> Step {
    match *phase {
        Phase::AwaitInstall { since } => {
            if s.boot_ok_new {
                *phase = Phase::Done;
                return Step::Updated;
            }
            if s.exe_changed {
                *phase = Phase::AwaitBoot { since: s.now };
                return Step::Wait;
            }
            if s.now.saturating_sub(since) >= INSTALL_TIMEOUT_MS {
                *phase = Phase::Done;
                return if s.app_running { Step::Finished } else { Step::RelaunchOld };
            }
            Step::Wait
        }
        Phase::AwaitBoot { since } => {
            if s.boot_ok_new {
                *phase = Phase::Done;
                return Step::Updated;
            }
            if s.now.saturating_sub(since) >= BOOT_OK_WAIT_MS {
                *phase = Phase::AwaitRestored { since: s.now };
                return Step::RollBack;
            }
            Step::Wait
        }
        Phase::AwaitRestored { since } => {
            if s.boot_ok_old {
                *phase = Phase::Done;
                return Step::Finished;
            }
            if s.now.saturating_sub(since) >= RESTORED_BOOT_WAIT_MS {
                *phase = Phase::Done;
                return Step::OpenDownload;
            }
            Step::Wait
        }
        Phase::Done => Step::Finished,
    }
}

/// Only a relaunching install is watched (Electron's quiet quit trusted the installer exit
/// code and did not poll): the user quit, so nothing is expected to start.
pub fn watches_install(relaunch: bool) -> bool {
    relaunch
}

/// Relaunch marker the restored build reads (`{"mode": .., "at": now}`): the saved one with a
/// fresh time, so it is still within launch::is_fresh_relaunch_marker's window.
pub fn refreshed_marker(saved: Option<&str>, now_ms: u64) -> Option<String> {
    let mut v: serde_json::Value = serde_json::from_str(saved?).ok()?;
    let obj = v.as_object_mut()?;
    obj.insert("at".into(), serde_json::json!(now_ms));
    Some(v.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seen(now: u64) -> Seen {
        Seen { now, ..Default::default() }
    }

    #[test]
    fn watch_argument_forms() {
        let a = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(watch_arg(&a(&["x.exe", WATCH_ARG, "C:\\d\\update-pending.json"])), Some("C:\\d\\update-pending.json".into()));
        assert_eq!(watch_arg(&a(&["x.exe", "--descall-update-watch=C:\\p.json"])), Some("C:\\p.json".into()));
        assert_eq!(watch_arg(&a(&["x.exe", WATCH_ARG])), None);
        assert_eq!(watch_arg(&a(&["x.exe", "--hidden"])), None);
        // argv[0] is never an option
        assert_eq!(watch_arg(&a(&[WATCH_ARG, "--hidden"])), None);
    }

    #[test]
    fn boot_ok_like_electron() {
        assert!(boot_ok_has("4.3.2", "4.3.2"));
        assert!(boot_ok_has("4.3.1\r\n4.3.2\r\n", "4.3.2"));
        assert!(!boot_ok_has("4.3.20", "4.3.2"));
        assert!(!boot_ok_has("", "4.3.2"));
        assert!(!boot_ok_has("4.3.2", ""));
        assert_eq!(boot_ok_text(" 4.3.2\n"), "4.3.2");
    }

    #[test]
    fn block_list_has_no_loop_and_stays_small() {
        assert!(!is_blocked(None, "4.3.2"));
        let one = add_blocked(None, "4.3.2");
        assert!(is_blocked(Some(&one), "4.3.2"));
        assert!(is_blocked(Some(&one), "v4.3.2"));
        assert!(!is_blocked(Some(&one), "4.3.3"), "a newer release is offered as usual");
        let again = add_blocked(Some(&one), "4.3.2");
        assert_eq!(again, one, "no duplicates");
        let mut j = String::new();
        for i in 0..20 {
            j = add_blocked(Some(&j), &format!("4.4.{i}"));
        }
        let list: Vec<String> = serde_json::from_str(&j).unwrap();
        assert_eq!(list.len(), MAX_BLOCKED);
        assert!(is_blocked(Some(&j), "4.4.19"));
        assert!(!is_blocked(Some(&j), "4.4.0"));
        assert!(!is_blocked(Some("garbage"), "4.3.2"));
    }

    #[test]
    fn healthy_update_just_finishes() {
        let mut p = start(0);
        assert_eq!(step(&mut p, seen(1000)), Step::Wait);
        assert_eq!(step(&mut p, Seen { exe_changed: true, ..seen(20_000) }), Step::Wait);
        assert_eq!(p, Phase::AwaitBoot { since: 20_000 });
        assert_eq!(step(&mut p, Seen { exe_changed: true, boot_ok_new: true, ..seen(30_000) }), Step::Updated);
        assert_eq!(p, Phase::Done);
    }

    #[test]
    fn broken_release_rolls_back_once() {
        let mut p = start(0);
        step(&mut p, Seen { exe_changed: true, ..seen(10_000) });
        assert_eq!(step(&mut p, Seen { exe_changed: true, app_running: true, ..seen(10_000 + BOOT_OK_WAIT_MS - 1) }), Step::Wait);
        assert_eq!(step(&mut p, Seen { exe_changed: true, ..seen(10_000 + BOOT_OK_WAIT_MS) }), Step::RollBack);
        let t = 10_000 + BOOT_OK_WAIT_MS;
        assert_eq!(step(&mut p, seen(t + 5000)), Step::Wait);
        assert_eq!(step(&mut p, Seen { boot_ok_old: true, ..seen(t + 6000) }), Step::Finished);
        assert_eq!(step(&mut p, seen(t + 10 * BOOT_OK_WAIT_MS)), Step::Finished, "never a second roll back");
    }

    #[test]
    fn restored_build_down_too_opens_the_download_page() {
        let mut p = Phase::AwaitRestored { since: 0 };
        assert_eq!(step(&mut p, seen(RESTORED_BOOT_WAIT_MS - 1)), Step::Wait);
        assert_eq!(step(&mut p, seen(RESTORED_BOOT_WAIT_MS)), Step::OpenDownload);
        assert_eq!(step(&mut p, seen(RESTORED_BOOT_WAIT_MS * 2)), Step::Finished);
    }

    #[test]
    fn installer_that_never_ran_brings_the_old_build_back() {
        let mut p = start(0);
        assert_eq!(step(&mut p, seen(INSTALL_TIMEOUT_MS - 1)), Step::Wait);
        assert_eq!(step(&mut p, seen(INSTALL_TIMEOUT_MS)), Step::RelaunchOld);
        let mut p = start(0);
        assert_eq!(step(&mut p, Seen { app_running: true, ..seen(INSTALL_TIMEOUT_MS) }), Step::Finished, "the user already started it");
    }

    #[test]
    fn quit_install_is_not_watched() {
        assert!(watches_install(true));
        assert!(!watches_install(false));
    }

    #[test]
    fn marker_is_refreshed_for_the_restored_build() {
        let m = refreshed_marker(Some(r#"{"mode":"hidden","at":1}"#), 99).unwrap();
        let v: serde_json::Value = serde_json::from_str(&m).unwrap();
        assert_eq!(v["mode"], "hidden");
        assert_eq!(v["at"], 99);
        assert_eq!(refreshed_marker(None, 1), None);
        assert_eq!(refreshed_marker(Some("nope"), 1), None);
    }

    #[test]
    fn pending_round_trips() {
        let p = Pending { from: "4.3.1".into(), to: "4.3.2".into(), exe: "C:\\A\\Descall.exe".into(), data_dir: "C:\\D".into(), backup_dir: "C:\\D\\update-rollback".into(), exe_len: 5, exe_mtime_ms: 6, relaunch_marker: None, at_ms: 7 };
        let j = serde_json::to_string(&p).unwrap();
        assert_eq!(serde_json::from_str::<Pending>(&j).unwrap(), p);
    }
}
