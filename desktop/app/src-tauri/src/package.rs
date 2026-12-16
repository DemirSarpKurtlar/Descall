//! Microsoft Store (MSIX) install: the same Descall.exe, started with package identity.
//! docs/desktop/microsoft-store.md.
//!
//! The Store build is not a separate binary: CI packs the production Descall.exe and its
//! capture helper into an MSIX (desktop/tools/msix). Whether this run has package identity is
//! read at run time (GetCurrentPackageFullName), and everything Windows gives a packaged app
//! itself is skipped here:
//!  - updates come from the Store: no updater checks, no quiet NSIS install, no roll-back
//!    watcher (the install folder under WindowsApps is read only);
//!  - no Electron migration and no machine clean-up (that one asks for UAC);
//!  - descall:// is declared in the package manifest (windows.protocol), not written to HKCU;
//!  - login auto-start is the manifest's StartupTask (`DescallStartup`), not the Run value;
//!  - the AppUserModelID is the package's (`<PackageFamilyName>!App`), so toasts, the jump list
//!    and the taskbar button use it and the process id is never overridden.
//!
//! A normal (NSIS) install answers `false` everywhere and behaves exactly as before.

use std::sync::OnceLock;

/// The StartupTask id in AppxManifest.xml (desktop/tools/msix/AppxManifest.xml.in).
pub const STARTUP_TASK_ID: &str = "DescallStartup";

/// Package identity of this process (an MSIX install from the Store or a sideloaded test).
pub fn packaged() -> bool {
    package_full_name().is_some()
}

/// `Name_Version_Arch__PublisherId`, None for an unpackaged run.
pub fn package_full_name() -> Option<&'static str> {
    static NAME: OnceLock<Option<String>> = OnceLock::new();
    NAME.get_or_init(read_full_name).as_deref()
}

/// The AppUserModelID Windows gives this process: `<PackageFamilyName>!App` when packaged,
/// the channel identifier (com.descall.app) otherwise.
pub fn app_user_model_id() -> &'static str {
    static ID: OnceLock<String> = OnceLock::new();
    ID.get_or_init(|| read_aumid().unwrap_or_else(|| descall_shell::channel::CURRENT.identifier.to_string()))
}

/// `unpackaged` (the channel AUMID constant of the caller) for a normal install, the package
/// AUMID for a Microsoft Store install.
pub fn app_user_model_id_or(unpackaged: &'static str) -> &'static str {
    if packaged() {
        app_user_model_id()
    } else {
        unpackaged
    }
}

#[cfg(windows)]
fn read_wide(f: impl Fn(&mut u32, Option<windows::core::PWSTR>) -> windows::Win32::Foundation::WIN32_ERROR) -> Option<String> {
    use windows::Win32::Foundation::{ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS};
    let mut len = 0u32;
    // APPMODEL_ERROR_NO_PACKAGE (15700) for an unpackaged process.
    if f(&mut len, None) != ERROR_INSUFFICIENT_BUFFER || len == 0 {
        return None;
    }
    let mut buf = vec![0u16; len as usize];
    if f(&mut len, Some(windows::core::PWSTR(buf.as_mut_ptr()))) != ERROR_SUCCESS {
        return None;
    }
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    let s = String::from_utf16_lossy(&buf[..end]);
    (!s.is_empty()).then_some(s)
}

#[cfg(windows)]
fn read_full_name() -> Option<String> {
    use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFullName;
    read_wide(|len, buf| unsafe { GetCurrentPackageFullName(len, buf) })
}

#[cfg(windows)]
fn read_aumid() -> Option<String> {
    use windows::Win32::Storage::Packaging::Appx::GetCurrentApplicationUserModelId;
    read_wide(|len, buf| unsafe { GetCurrentApplicationUserModelId(len, buf) })
}

#[cfg(not(windows))]
fn read_full_name() -> Option<String> {
    None
}

#[cfg(not(windows))]
fn read_aumid() -> Option<String> {
    None
}

/// Started by Windows at sign-in through the StartupTask (the manifest cannot pass arguments):
/// the cold start then behaves like the Run value's `--autostart --hidden`.
pub fn started_by_startup_task() -> bool {
    #[cfg(windows)]
    {
        if !packaged() {
            return false;
        }
        use windows::ApplicationModel::Activation::ActivationKind;
        use windows::ApplicationModel::AppInstance;
        AppInstance::GetActivatedEventArgs().and_then(|a| a.Kind()).map(|k| k == ActivationKind::StartupTask).unwrap_or(false)
    }
    #[cfg(not(windows))]
    false
}

/// argv as the rest of the shell reads it: a StartupTask start gets the auto-start arguments.
pub fn effective_argv(mut argv: Vec<String>) -> Vec<String> {
    if started_by_startup_task() {
        log::info!("[store] started by the StartupTask: --autostart --hidden");
        argv.extend(descall_shell::launch::AUTOSTART_ARGS.iter().map(|s| s.to_string()));
    }
    argv
}

#[cfg(windows)]
fn startup_task() -> Option<windows::ApplicationModel::StartupTask> {
    use windows::ApplicationModel::StartupTask;
    StartupTask::GetAsync(&windows::core::HSTRING::from(STARTUP_TASK_ID)).and_then(|op| op.join()).map_err(|e| log::warn!("[store] StartupTask {STARTUP_TASK_ID}: {e}")).ok()
}

/// Packaged login auto-start is on (StartupTask Enabled or EnabledByPolicy).
pub fn startup_task_enabled() -> bool {
    #[cfg(windows)]
    {
        use windows::ApplicationModel::StartupTaskState;
        startup_task().and_then(|t| t.State().ok()).is_some_and(|s| s == StartupTaskState::Enabled || s == StartupTaskState::EnabledByPolicy)
    }
    #[cfg(not(windows))]
    false
}

/// Turns the StartupTask on or off. A task the user turned off in Task Manager / Settings >
/// Apps > Startup (DisabledByUser) cannot be turned back on by the app: Windows answers with
/// that state and the tray check mark stays off. Returns the new "on" state.
pub fn set_startup_task(enabled: bool) -> bool {
    #[cfg(windows)]
    {
        use windows::ApplicationModel::StartupTaskState;
        let Some(task) = startup_task() else { return false };
        if enabled {
            let state = task.RequestEnableAsync().and_then(|op| op.join());
            log::info!("[store] StartupTask enable: {:?}", state.as_ref().map(|s| s.0));
            matches!(state, Ok(s) if s == StartupTaskState::Enabled || s == StartupTaskState::EnabledByPolicy)
        } else {
            let _ = task.Disable();
            false
        }
    }
    #[cfg(not(windows))]
    {
        let _ = enabled;
        false
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn unpackaged_test_run_keeps_the_channel_identity() {
        // cargo test never runs with package identity.
        assert!(!super::packaged());
        assert_eq!(super::app_user_model_id(), descall_shell::channel::CURRENT.identifier);
        assert_eq!(super::effective_argv(vec!["Descall.exe".into()]), vec!["Descall.exe".to_string()]);
    }

    #[test]
    fn manifest_names_the_same_startup_task_and_protocol() {
        let manifest = include_str!("../../../tools/msix/AppxManifest.xml.in");
        assert!(manifest.contains(&format!("TaskId=\"{}\"", super::STARTUP_TASK_ID)));
        assert!(manifest.contains(&format!("uap:Protocol Name=\"{}\"", descall_shell::channel::PRODUCTION.scheme)));
        assert!(manifest.contains(descall_shell::channel::PRODUCTION.toast_clsid.trim_matches(|c| c == '{' || c == '}')));
        assert!(manifest.contains(&format!("Executable=\"{}\"", descall_shell::channel::PRODUCTION.exe_name)));
        assert!(manifest.contains("Arguments=\"--toast-activated\""));
        assert!(manifest.contains("<rescap:Capability Name=\"runFullTrust\" />"));
    }
}
