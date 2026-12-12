//! Unread badge on the taskbar button, for every user (electron/taskbarBadge.cjs
//! createTaskbarBadge): the overlay icon from descall_shell::taskbar_badge, drawn at the main
//! window's scale factor. The count is the page's badgeCount from the tray state
//! (tray_menu::tray_set_state; 0 when the user turned the badge off or is signed out). This is
//! the one owner of the overlay icon: Descall+ taskbar_plus only adds the thumbnail buttons.
//! On macOS the same count is the Dock icon badge.

use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Mutex;

use descall_shell::taskbar_badge;
use tauri::{AppHandle, Runtime};

static COUNT: AtomicI64 = AtomicI64::new(0);
/// "<count>|<size>" last put on the button; None before the first one (or after a failure).
static LAST: Mutex<Option<String>> = Mutex::new(None);

/// New count from the page.
pub fn set_badge<R: Runtime>(app: &AppHandle<R>, count: u64) {
    let n = count.min(99_999) as i64;
    if COUNT.swap(n, Ordering::AcqRel) == n && LAST.lock().unwrap().is_some() {
        return;
    }
    apply(app, false);
}

/// Again on the current button: shown from the tray or a new taskbar button (the overlay goes
/// with the old one), or the window moved to a display with another scale factor (`force`
/// false: only redrawn when the size changes).
pub fn refresh<R: Runtime>(app: &AppHandle<R>, force: bool) {
    if COUNT.load(Ordering::Acquire) > 0 || force {
        apply(app, force);
    }
}

fn apply<R: Runtime>(app: &AppHandle<R>, force: bool) {
    let Some(w) = crate::state::main_window(app) else { return };
    let n = COUNT.load(Ordering::Acquire);
    let size = if n > 0 { taskbar_badge::badge_size(w.scale_factor().unwrap_or(1.0)) } else { 0 };
    let key = format!("{n}|{size}");
    {
        let mut last = LAST.lock().unwrap();
        if !force && last.as_deref() == Some(key.as_str()) {
            return;
        }
        *last = Some(key);
    }
    #[cfg(windows)]
    {
        // With the text a screen reader announces for the button (main.cjs
        // setOverlayIcon(img, et('tray.unread'))). Tauri's set_overlay_icon passes none.
        let description = if n > 0 { crate::state::et(app, "tray.unread", &[("count", &n.to_string())]) } else { String::new() };
        let rgba = taskbar_badge::render_rgba(n, size);
        let Some(hwnd) = w.hwnd().ok().map(|h| h.0 as isize) else {
            *LAST.lock().unwrap() = None;
            return;
        };
        // COM taskbar calls belong on the UI thread (as tao's own overlay call).
        let _ = app.run_on_main_thread(move || {
            if let Err(e) = overlay::set(hwnd, rgba.as_deref(), size, &description) {
                *LAST.lock().unwrap() = None;
                log::warn!("[taskbar] badge failed: {e}");
            }
        });
    }
    // macOS: the Dock tile badge, with the same text as the Windows overlay ("9+" above nine).
    #[cfg(target_os = "macos")]
    if let Err(e) = w.set_badge_label(if n > 0 { Some(taskbar_badge::badge_text(n)) } else { None }) {
        *LAST.lock().unwrap() = None;
        log::warn!("[taskbar] dock badge failed: {e}");
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    if let Err(e) = w.set_badge_count(if n > 0 { Some(n) } else { None }) {
        *LAST.lock().unwrap() = None;
        log::warn!("[taskbar] badge failed: {e}");
    }
}

/// ITaskbarList3::SetOverlayIcon with its accessibility description.
#[cfg(windows)]
mod overlay {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    use windows::Win32::UI::Shell::{ITaskbarList3, TaskbarList};
    use windows::Win32::UI::WindowsAndMessaging::{CreateIcon, DestroyIcon, HICON};
    use windows_core::HSTRING;

    /// `rgba`: straight RGBA, `size` x `size`, top-down; None clears the badge.
    pub fn set(hwnd: isize, rgba: Option<&[u8]>, size: u32, description: &str) -> windows_core::Result<()> {
        unsafe {
            let tb: ITaskbarList3 = CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)?;
            tb.HrInit()?;
            let hwnd = HWND(hwnd as *mut core::ffi::c_void);
            let Some(px) = rgba.filter(|p| p.len() == (size * size * 4) as usize) else {
                return tb.SetOverlayIcon(hwnd, HICON::default(), &HSTRING::new());
            };
            // 32 bpp colour bits are BGRA; the 1 bpp AND mask (word-aligned rows) stays clear,
            // so the alpha channel decides (what tao does for set_overlay_icon).
            let bgra: Vec<u8> = px.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], p[3]]).collect();
            let mask = vec![0u8; size.div_ceil(16) as usize * 2 * size as usize];
            let icon = CreateIcon(None, size as i32, size as i32, 1, 32, mask.as_ptr(), bgra.as_ptr())?;
            // The taskbar keeps its own copy of the icon.
            let r = tb.SetOverlayIcon(hwnd, icon, &HSTRING::from(description));
            let _ = DestroyIcon(icon);
            r
        }
    }
}
