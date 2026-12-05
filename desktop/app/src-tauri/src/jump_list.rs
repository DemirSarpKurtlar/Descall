//! Taskbar jump list. The Rust shell has no jump list (the shim leaves `setJumpList`,
//! `takeJumpListAction` and `onJumpListAction` undefined, so the page hides Settings >
//! Kisayollar). What is left to do is remove the list an Electron install wrote:
//! `app.setJumpList` (frontend/electron/jumpList.cjs) stored it under the same AppUserModelID
//! `com.descall.app`, and the in-place migration keeps the same exe path, so Windows kept
//! showing it. It carries "Yeni mesaj", status tasks and the names of up to five recent DM
//! partners (even after sign-out), and its `--descall-task=` entries do nothing here.
//!
//! `ICustomDestinationList::DeleteList` for the AUMID runs once per start on a short-lived
//! COM thread, best effort: any failure is logged and never stops the start-up.

/// Same id as platform::set_app_user_model_id, premium/toast.rs and Electron toastIdentity.cjs.
pub const APP_USER_MODEL_ID: &str = "com.descall.app";

/// Clears a stale jump list for the app's AUMID, off the UI thread. No-op off Windows.
pub fn clear_stale() {
    #[cfg(windows)]
    {
        let spawned = std::thread::Builder::new().name("descall-jumplist".into()).spawn(|| match delete_list() {
            Ok(()) => log::info!("[jumplist] stale taskbar jump list cleared"),
            Err(e) => log::warn!("[jumplist] could not clear the taskbar jump list: {e}"),
        });
        if let Err(e) = spawned {
            log::warn!("[jumplist] thread not started: {e}");
        }
    }
}

#[cfg(windows)]
fn delete_list() -> windows::core::Result<()> {
    use windows::core::HSTRING;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{DestinationList, ICustomDestinationList};
    unsafe {
        // S_FALSE (already initialized) is a success too; only a hard failure skips the uninit.
        let init = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let result = (|| {
            let list: ICustomDestinationList = CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
            list.DeleteList(&HSTRING::from(APP_USER_MODEL_ID))
        })();
        if init.is_ok() {
            CoUninitialize();
        }
        result
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn same_aumid_as_the_process_and_the_toasts() {
        let toast = include_str!("premium/toast.rs");
        assert!(toast.contains(&format!("APP_USER_MODEL_ID: &str = \"{}\"", super::APP_USER_MODEL_ID)), "toasts use the same AUMID");
        let platform = include_str!("platform.rs");
        assert!(platform.contains(&format!("w!(\"{}\")", super::APP_USER_MODEL_ID)), "platform.rs sets the same AppUserModelID");
        let electron = include_str!("../../../../frontend/electron/premium/toastIdentity.cjs");
        assert!(electron.contains(&format!("'{}'", super::APP_USER_MODEL_ID)), "Electron wrote its jump list under the same AUMID");
    }

    #[test]
    fn cleared_at_start_in_installed_builds() {
        let main = include_str!("main.rs");
        let gate = main.find("if !state::is_dev() {").expect("installed-build block");
        let call = main.find("jump_list::clear_stale()").expect("main.rs clears the stale jump list");
        assert!(call > gate, "only installed builds touch the AUMID's jump list");
    }
}
