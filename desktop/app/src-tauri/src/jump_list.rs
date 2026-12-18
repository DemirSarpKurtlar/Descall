//! Taskbar jump list, as Electron 4.2 (frontend/electron/jumpList.cjs + main.cjs
//! `jumplist:set` / `jumplist:take` / `jumplist:action`; rules in descall_shell::jump_list).
//!
//! The main page sends its state (electronAPI.setJumpList, debounced in
//! src/hooks/useNativeIntents.js); the list is written with ICustomDestinationList under the
//! AppUserModelID `com.descall.app` (the same id Electron's app.setJumpList used, so an older
//! Electron list is simply replaced). Signed out = Windows' own list (DeleteList), like
//! `app.setJumpList(null)`. A task starts Descall.exe with `--descall-task=...`: on a cold
//! start the page takes it once it runs ([`jumplist_take`]); a running app gets it from the
//! single-instance callback ([`deliver`], `jumplist:action` + take, so a task is run once).

use std::sync::mpsc::{channel, Sender};
use std::sync::{Mutex, OnceLock};

use descall_shell::jump_list::{self, Task};
use serde_json::Value;
use tauri::{AppHandle, Runtime, WebviewWindow};

use crate::state::{self, to_main};

/// Same id as platform::set_app_user_model_id, premium/toast.rs and Electron toastIdentity.cjs
/// (`com.descall.app`; Descall Dev has its own, descall_shell::channel).
pub const APP_USER_MODEL_ID: &str = descall_shell::channel::CURRENT.identifier;

static PENDING: Mutex<Option<Task>> = Mutex::new(None);
static LAST: Mutex<Option<jump_list::State>> = Mutex::new(None);
static WRITER: OnceLock<Mutex<Sender<Option<jump_list::List>>>> = OnceLock::new();

/// Cold start from a jump list entry: kept until the page takes it.
pub fn note_cold_start(argv: &[String]) {
    if let Some(task) = jump_list::parse_task(argv) {
        *PENDING.lock().unwrap() = Some(task);
    }
}

/// Second launch from a jump list entry (single-instance): the running page is told, and takes
/// it (the same task is never run twice: whoever takes it first gets it).
pub fn deliver<R: Runtime>(app: &AppHandle<R>, argv: &[String]) {
    if let Some(task) = jump_list::parse_task(argv) {
        *PENDING.lock().unwrap() = Some(task);
        to_main(app, "jumplist:action", ());
    }
}

/// `jumplist:take`: the pending task, once. Main window only.
#[tauri::command]
pub fn jumplist_take<R: Runtime>(window: WebviewWindow<R>) -> Option<Task> {
    if window.label() != state::MAIN {
        return None;
    }
    PENDING.lock().unwrap().take()
}

/// `jumplist:set` from the main page (Electron accepted it only from mainWindow).
#[tauri::command]
pub fn jumplist_set<R: Runtime>(window: WebviewWindow<R>, state: Value) {
    if window.label() != state::MAIN || state::is_dev() {
        return;
    }
    let next = jump_list::normalize(&state);
    {
        let mut last = LAST.lock().unwrap();
        if last.as_ref() == Some(&next) {
            return;
        }
        *last = Some(next.clone());
    }
    write(jump_list::build(&next));
}

/// Writes happen in order on one COM thread (never the UI thread).
fn write(list: Option<jump_list::List>) {
    let tx = WRITER.get_or_init(|| {
        let (tx, rx) = channel::<Option<jump_list::List>>();
        let _ = std::thread::Builder::new().name("descall-jumplist".into()).spawn(move || {
            #[cfg(windows)]
            let com = unsafe { windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_APARTMENTTHREADED) };
            while let Ok(mut list) = rx.recv() {
                // Only the newest state matters after a burst.
                while let Ok(newer) = rx.try_recv() {
                    list = newer;
                }
                #[cfg(windows)]
                match win::apply(list.as_ref()) {
                    Ok(()) => log::info!("[jumplist] {}", if list.is_some() { "updated" } else { "cleared" }),
                    Err(e) => log::warn!("[jumplist] could not update the taskbar jump list: {e}"),
                }
                #[cfg(not(windows))]
                let _ = list;
            }
            #[cfg(windows)]
            if com.is_ok() {
                unsafe { windows::Win32::System::Com::CoUninitialize() };
            }
        });
        Mutex::new(tx)
    });
    let _ = tx.lock().unwrap().send(list);
}

#[cfg(windows)]
mod win {
    use descall_shell::jump_list::{Item, List};
    use windows::core::{Interface, HSTRING, PCWSTR};
    use windows::Win32::Storage::EnhancedStorage::{PKEY_AppUserModel_IsDestListSeparator, PKEY_Title};
    use windows::Win32::System::Com::StructuredStorage::{PROPVARIANT, PROPVARIANT_0_0_0};
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    use windows::Win32::System::Variant::VT_LPWSTR;
    use windows::Win32::UI::Shell::Common::{IObjectArray, IObjectCollection};
    use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
    use windows::Win32::UI::Shell::{DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW, SHStrDupW, ShellLink};

    fn lpwstr(s: &str) -> windows::core::Result<PROPVARIANT> {
        let h = HSTRING::from(s);
        let p = unsafe { SHStrDupW(PCWSTR(h.as_ptr()))? };
        let mut v = PROPVARIANT::default();
        unsafe {
            let inner = &mut *v.Anonymous.Anonymous;
            inner.vt = VT_LPWSTR;
            inner.Anonymous = PROPVARIANT_0_0_0 { pwszVal: p };
        }
        Ok(v)
    }

    fn link(exe: &str, item: &Item) -> windows::core::Result<IShellLinkW> {
        unsafe {
            let l: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            let store: IPropertyStore = l.cast()?;
            match item {
                Item::Separator => {
                    store.SetValue(&PKEY_AppUserModel_IsDestListSeparator, &PROPVARIANT::from(true))?;
                }
                Item::Task { title, description, args } => {
                    l.SetPath(&HSTRING::from(exe))?;
                    l.SetArguments(&HSTRING::from(args.as_str()))?;
                    l.SetDescription(&HSTRING::from(description.as_str()))?;
                    l.SetIconLocation(&HSTRING::from(exe), 0)?;
                    store.SetValue(&PKEY_Title, &lpwstr(title)?)?;
                }
            }
            store.Commit()?;
            Ok(l)
        }
    }

    fn args_of(l: &IShellLinkW) -> String {
        let mut buf = [0u16; 1024];
        unsafe {
            if l.GetArguments(&mut buf).is_err() {
                return String::new();
            }
        }
        let n = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..n])
    }

    fn collection(exe: &str, items: &[Item], removed: &[String]) -> windows::core::Result<(IObjectArray, usize)> {
        unsafe {
            let c: IObjectCollection = CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
            let mut n = 0;
            for item in items {
                // An entry the user removed from the list must not come back (AppendCategory
                // fails with E_ACCESSDENIED otherwise; Electron skipped them the same way).
                if let Item::Task { args, .. } = item {
                    if removed.iter().any(|r| r == args) {
                        continue;
                    }
                }
                c.AddObject(&link(exe, item)?)?;
                n += 1;
            }
            Ok((c.cast()?, n))
        }
    }

    pub fn apply(list: Option<&List>) -> windows::core::Result<()> {
        unsafe {
            let dest: ICustomDestinationList = CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
            // APP_USER_MODEL_ID, or the package AUMID of a Microsoft Store install.
            let id = HSTRING::from(crate::package::app_user_model_id_or(super::APP_USER_MODEL_ID));
            let Some(list) = list else {
                return dest.DeleteList(&id);
            };
            dest.SetAppID(&id)?;
            let exe = std::env::current_exe().map_err(|_| windows::core::Error::from(windows::Win32::Foundation::E_FAIL))?;
            let exe = exe.to_string_lossy().into_owned();
            let mut slots = 0u32;
            let removed: IObjectArray = dest.BeginList(&mut slots)?;
            let mut gone = Vec::new();
            for i in 0..removed.GetCount().unwrap_or(0) {
                if let Ok(l) = removed.GetAt::<IShellLinkW>(i) {
                    gone.push(args_of(&l));
                }
            }
            let result = (|| {
                if let Some((name, items)) = &list.custom {
                    let (arr, n) = collection(&exe, items, &gone)?;
                    if n > 0 {
                        dest.AppendCategory(&HSTRING::from(name.as_str()), &arr)?;
                    }
                }
                let (tasks, _) = collection(&exe, &list.tasks, &[])?;
                dest.AddUserTasks(&tasks)?;
                dest.CommitList()
            })();
            if result.is_err() {
                let _ = dest.AbortList();
            }
            result
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn same_aumid_as_the_process_and_the_toasts() {
        let channel = descall_shell::channel::CURRENT;
        assert_eq!(super::APP_USER_MODEL_ID, channel.identifier);
        assert_eq!(descall_shell::launch::RUN_VALUE, channel.identifier, "the Run value is the AUMID");
        let toast = include_str!("premium/toast.rs");
        assert!(toast.contains("APP_USER_MODEL_ID: &str = descall_shell::channel::CURRENT.identifier;"), "toasts use the same AUMID");
        let platform = include_str!("platform.rs");
        assert!(platform.contains("SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(descall_shell::channel::CURRENT.identifier))"), "platform.rs sets the same AppUserModelID");
        // Production keeps Electron's id, so pins and the jump list carry over.
        let electron = include_str!("../../../../frontend/electron/premium/toastIdentity.cjs");
        assert!(electron.contains(&format!("'{}'", descall_shell::channel::PRODUCTION.identifier)), "Electron wrote its jump list under the same AUMID");
    }

    #[test]
    fn wired_like_main_cjs() {
        let main = include_str!("main.rs");
        assert!(main.contains("jump_list::note_cold_start(&argv)"), "cold start keeps the task");
        let si = &main[main.find("tauri_plugin_single_instance::init(").unwrap()..];
        assert!(si[..600].contains("jump_list::deliver(app, &argv)"), "second launch hands the task over");
        assert!(main.contains("jump_list::jumplist_set,") && main.contains("jump_list::jumplist_take,"));
        let src = include_str!("jump_list.rs");
        let set = &src[src.find("pub fn jumplist_set").unwrap()..];
        assert!(set[..200].contains("state::MAIN"), "only the main window sets the list (Electron: mainWindow only)");
        let take = &src[src.find("pub fn jumplist_take").unwrap()..];
        assert!(take[..200].contains("state::MAIN"));
    }
}
