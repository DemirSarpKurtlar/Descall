//! Windows 11 Snap layouts on the page's own maximize button.
//!
//! Windows shows the snap layout flyout when the pointer rests on a window's maximize
//! button, which it finds by asking WM_NCHITTEST for HTMAXBUTTON. The Descall windows are
//! frameless and their maximize button is page content inside WebView2, whose own child
//! windows (another process) answer that hit test, so the flyout never came. The shell puts a
//! small invisible child window of its own over the button (the same "drag bar" input sink
//! Windows Terminal uses): it answers HTMAXBUTTON, so Windows offers the snap layouts, and it
//! takes the button's clicks (maximize / restore), hover and press (sent back to the page so
//! the button still lights up) and right-click (the window menu).
//!
//! This module is the platform-free part: the rectangle the page reports, the hit test, the
//! pointer state machine and when the sink is used at all. app/src-tauri/src/snap.rs does the
//! Win32 side.

/// First Windows 11 build: Windows 10 has no snap layout flyout, so no input sink there.
pub const WINDOWS_11_BUILD: u32 = 22000;

/// Opt-in file in the app data folder (like devtools-enabled). Electron has no Snap layouts
/// flyout on its maximize button and the owner's rule for the Rust shell is "behave exactly
/// like Electron": the sink is OFF by default (the button keeps its own tooltip, as in
/// Electron) and only this file turns it on. The code stays for a later decision.
pub const ENABLE_FILE: &str = "snap-layouts-enabled";

/// Largest sink the shell accepts, in physical pixels. A caption button is 46 x 32 CSS px; at
/// 200 % zoom on a 300 % screen that is 276 x 192. Anything bigger is not a maximize button
/// and must not cover the page.
pub const MAX_W: i32 = 400;
pub const MAX_H: i32 = 260;

/// The button as the page measured it: CSS px from the top-left of the viewport and the
/// page's devicePixelRatio (screen scale times page zoom).
#[derive(Debug, Clone, Copy, PartialEq, serde::Deserialize)]
pub struct CssRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub dpr: f64,
}

/// Physical pixels in the window's client area (the webview fills it).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct PxRect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl PxRect {
    /// The hit test: is this client point on the button? Right and bottom edges are outside,
    /// like a Win32 RECT.
    pub fn contains(&self, x: i32, y: i32) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.width && y < self.y + self.height
    }
}

/// The page's rectangle in physical client pixels, or None when it cannot be a maximize
/// button in this window (not finite, empty, too large, outside the client area). Edges are
/// rounded outwards so the sink never leaves a sliver of the button to the page.
pub fn to_physical(r: &CssRect, client_w: i32, client_h: i32) -> Option<PxRect> {
    let vals = [r.x, r.y, r.width, r.height, r.dpr];
    if vals.iter().any(|v| !v.is_finite()) || r.dpr <= 0.0 || r.width <= 0.0 || r.height <= 0.0 {
        return None;
    }
    let left = (r.x * r.dpr).floor();
    let top = (r.y * r.dpr).floor();
    let right = ((r.x + r.width) * r.dpr).ceil();
    let bottom = ((r.y + r.height) * r.dpr).ceil();
    let px = PxRect { x: left as i32, y: top as i32, width: (right - left) as i32, height: (bottom - top) as i32 };
    if px.width <= 0 || px.height <= 0 || px.width > MAX_W || px.height > MAX_H {
        return None;
    }
    if px.x < 0 || px.y < 0 || client_w <= 0 || client_h <= 0 || px.x + px.width > client_w || px.y + px.height > client_h {
        return None;
    }
    Some(px)
}

/// The sink is used on Windows 11 only with the [`ENABLE_FILE`] opt-in (Electron: no flyout).
pub fn sink_enabled(windows_build: Option<u32>, enable_file: bool) -> bool {
    enable_file && windows_build.is_some_and(|b| b >= WINDOWS_11_BUILD)
}

/// "CurrentBuildNumber" from HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion.
pub fn parse_build(s: &str) -> Option<u32> {
    s.trim().parse().ok()
}

/// Height of the page's title bars in CSS px (electronViewport.js ELECTRON_TITLEBAR_H).
pub const TITLE_BAR_CSS_PX: f64 = 40.0;

/// Alt+Space: where the window menu opens, in screen pixels. A captioned window opens it under
/// its caption at the left edge; here the caption is the page's title bar.
pub fn keyboard_menu_point(window_top_left: (i32, i32), title_bar_px: i32) -> (i32, i32) {
    (window_top_left.0, window_top_left.1 + title_bar_px.max(0))
}

/// Window menu items whose state the shell sets when it shows the menu itself
/// (commands/window.rs track_system_menu).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MenuItem {
    Restore,
    Maximize,
    Move,
    Size,
}

/// While the menu is open: the items a captioned window enables in that state (Restore only
/// when maximized; Maximize, Move and Size only when not).
pub fn menu_items_open(maximized: bool) -> [(MenuItem, bool); 4] {
    [(MenuItem::Restore, maximized), (MenuItem::Maximize, !maximized), (MenuItem::Move, !maximized), (MenuItem::Size, !maximized)]
}

/// Once the menu is closed: every item enabled again. The states are written into the window's
/// own menu and stay there, and the default window handling can refuse a WM_SYSCOMMAND whose
/// window menu item is grayed: a Restore left grayed after the menu was opened on a normal
/// window could make the taskbar's SC_RESTORE do nothing once the window is minimized. Windows
/// sets these states itself only when it opens the menu, so all enabled is what a window whose
/// menu Windows never opened has (tao's undecorated main window).
pub fn menu_items_closed() -> [(MenuItem, bool); 4] {
    [(MenuItem::Restore, true), (MenuItem::Maximize, true), (MenuItem::Move, true), (MenuItem::Size, true)]
}

/// What the pointer did on the sink (non-client mouse messages).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pointer {
    /// WM_NCMOUSEMOVE
    Move,
    /// WM_NCMOUSELEAVE / WM_MOUSELEAVE
    Leave,
    /// WM_NCLBUTTONDOWN
    Down,
    /// WM_NCLBUTTONUP
    Up,
    /// WM_NCRBUTTONUP
    RightUp,
}

/// Visual state of the page's button, sent to the page as `window:snap-state`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Visual {
    #[default]
    None,
    Hover,
    Press,
}

impl Visual {
    pub fn as_str(self) -> &'static str {
        match self {
            Visual::None => "none",
            Visual::Hover => "hover",
            Visual::Press => "press",
        }
    }
}

/// What the sink does in answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    /// Maximize, or restore a maximized window (the button's click).
    ToggleMaximize,
    /// The window menu at the cursor (right-click on the title bar does the same).
    SystemMenu,
}

/// Pointer state of the sink: the visual to show and the action, if any. A click needs the
/// press on the button (a press that started elsewhere and was released here does nothing,
/// like a real caption button); leaving drops hover and press.
pub fn step(visual: Visual, ev: Pointer) -> (Visual, Option<Action>) {
    match ev {
        Pointer::Move => (if visual == Visual::Press { Visual::Press } else { Visual::Hover }, None),
        Pointer::Leave => (Visual::None, None),
        Pointer::Down => (Visual::Press, None),
        Pointer::Up => {
            if visual == Visual::Press {
                (Visual::Hover, Some(Action::ToggleMaximize))
            } else {
                (Visual::Hover, None)
            }
        }
        Pointer::RightUp => (Visual::None, Some(Action::SystemMenu)),
    }
}

/// Window state for a snapped window (Electron windowState.cjs saved `getNormalBounds()`).
///
/// A window docked with Snap (Win+Left, drag to an edge, a snap layout) is "normal" to the
/// shell, so the window's current rectangle is the docked one, and the next start opened at
/// half the screen. Windows keeps the size before the snap as the placement's normal rect
/// (GetWindowPlacement rcNormalPosition), which is what Electron's getNormalBounds returned.
/// That rect is in workspace coordinates (relative to the monitor's work area, so a taskbar on
/// the left or at the top shifts it): `work_offset` = work area minus monitor origin.
/// `frame` = outer size minus inner size (the saved width / height are the inner size).
/// Returns (x, y, inner width, inner height) in physical screen pixels, None for an empty rect.
pub fn normal_bounds(normal: (i32, i32, i32, i32), work_offset: (i32, i32), frame: (i32, i32)) -> Option<(i32, i32, u32, u32)> {
    let (l, t, r, b) = normal;
    let (w, h) = (r - l - frame.0, b - t - frame.1);
    if w <= 0 || h <= 0 {
        return None;
    }
    Some((l + work_offset.0, t + work_offset.1, w as u32, h as u32))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn css(x: f64, y: f64, w: f64, h: f64, dpr: f64) -> CssRect {
        CssRect { x, y, width: w, height: h, dpr }
    }

    #[test]
    fn the_button_scales_with_the_screen_and_the_zoom() {
        // 1400 px wide window, maximize button 46 x 32 at the right, second from the right.
        let at100 = to_physical(&css(1308.0, 0.0, 46.0, 32.0, 1.0), 1400, 900).unwrap();
        assert_eq!(at100, PxRect { x: 1308, y: 0, width: 46, height: 32 });
        let at150 = to_physical(&css(1308.0, 0.0, 46.0, 32.0, 1.5), 2100, 1350).unwrap();
        assert_eq!(at150, PxRect { x: 1962, y: 0, width: 69, height: 48 });
        // Fractional edges round outwards.
        let frac = to_physical(&css(10.3, 0.4, 20.2, 10.1, 1.25), 400, 200).unwrap();
        assert_eq!(frac, PxRect { x: 12, y: 0, width: 27, height: 14 });
    }

    #[test]
    fn nonsense_never_covers_the_page() {
        assert_eq!(to_physical(&css(f64::NAN, 0.0, 46.0, 32.0, 1.0), 1400, 900), None);
        assert_eq!(to_physical(&css(0.0, 0.0, 46.0, 32.0, 0.0), 1400, 900), None);
        assert_eq!(to_physical(&css(0.0, 0.0, 0.0, 32.0, 1.0), 1400, 900), None);
        assert_eq!(to_physical(&css(0.0, 0.0, 900.0, 600.0, 1.0), 1400, 900), None, "far too big for a button");
        assert_eq!(to_physical(&css(1380.0, 0.0, 46.0, 32.0, 1.0), 1400, 900), None, "past the right edge");
        assert_eq!(to_physical(&css(-5.0, 0.0, 46.0, 32.0, 1.0), 1400, 900), None);
        assert_eq!(to_physical(&css(0.0, 0.0, 46.0, 32.0, 1.0), 0, 0), None, "minimized: no client area");
    }

    #[test]
    fn hit_test_is_half_open() {
        let r = PxRect { x: 100, y: 0, width: 46, height: 32 };
        assert!(r.contains(100, 0));
        assert!(r.contains(145, 31));
        assert!(!r.contains(146, 10), "right edge belongs to the close button");
        assert!(!r.contains(120, 32));
        assert!(!r.contains(99, 10));
    }

    #[test]
    fn off_by_default_like_electron_and_windows_11_only() {
        assert!(!sink_enabled(Some(22000), false), "Electron has no Snap flyout: off by default");
        assert!(!sink_enabled(Some(26100), false));
        assert!(sink_enabled(Some(22000), true), "opt-in file");
        assert!(sink_enabled(Some(26100), true));
        assert!(!sink_enabled(Some(19045), true), "Windows 10 has no flyout");
        assert!(!sink_enabled(None, true), "unknown build: leave the button to the page");
        assert_eq!(parse_build(" 26100 "), Some(26100));
        assert_eq!(parse_build("x"), None);
    }

    #[test]
    fn alt_space_opens_the_menu_under_the_title_bar() {
        assert_eq!(keyboard_menu_point((100, 50), 48), (100, 98));
        assert_eq!(keyboard_menu_point((-1920, 0), 32), (-1920, 32), "left monitor");
        assert_eq!(keyboard_menu_point((0, 0), -5), (0, 0));
    }

    #[test]
    fn press_then_release_on_the_button_clicks() {
        let (v, a) = step(Visual::None, Pointer::Move);
        assert_eq!((v, a), (Visual::Hover, None));
        let (v, a) = step(v, Pointer::Down);
        assert_eq!((v, a), (Visual::Press, None));
        let (v, a) = step(v, Pointer::Move);
        assert_eq!((v, a), (Visual::Press, None), "moving while pressed stays pressed");
        let (v, a) = step(v, Pointer::Up);
        assert_eq!((v, a), (Visual::Hover, Some(Action::ToggleMaximize)));
    }

    #[test]
    fn leaving_cancels_and_a_stray_release_does_nothing() {
        let (v, _) = step(Visual::Press, Pointer::Leave);
        assert_eq!(v, Visual::None);
        assert_eq!(step(v, Pointer::Up), (Visual::Hover, None), "press began elsewhere");
        assert_eq!(step(Visual::Hover, Pointer::RightUp), (Visual::None, Some(Action::SystemMenu)));
        assert_eq!(Visual::Press.as_str(), "press");
    }

    fn state(items: [(MenuItem, bool); 4], item: MenuItem) -> bool {
        items.iter().find(|(i, _)| *i == item).map(|(_, on)| *on).unwrap()
    }

    #[test]
    fn the_open_menu_matches_a_captioned_window() {
        let normal = menu_items_open(false);
        assert!(!state(normal, MenuItem::Restore) && state(normal, MenuItem::Maximize) && state(normal, MenuItem::Move) && state(normal, MenuItem::Size));
        let max = menu_items_open(true);
        assert!(state(max, MenuItem::Restore) && !state(max, MenuItem::Maximize) && !state(max, MenuItem::Move) && !state(max, MenuItem::Size));
    }

    /// Owner report (4.1.1 / 4.1.2): minimized with the title bar button, the window did not
    /// come back from the taskbar. The menu opened on a normal window left Restore grayed in
    /// the window's menu for the rest of the run.
    #[test]
    fn a_closed_menu_leaves_no_command_grayed() {
        for maximized in [false, true] {
            let _ = menu_items_open(maximized);
            for (item, on) in menu_items_closed() {
                assert!(on, "{item:?} left grayed after the menu (maximized {maximized})");
            }
        }
        let closed: Vec<MenuItem> = menu_items_closed().iter().map(|(i, _)| *i).collect();
        let opened: Vec<MenuItem> = menu_items_open(false).iter().map(|(i, _)| *i).collect();
        assert_eq!(closed, opened, "every item the open menu sets is reset");
    }

    #[test]
    fn snapped_window_saves_the_size_before_the_snap() {
        // Taskbar at the bottom: workspace = screen.
        assert_eq!(normal_bounds((100, 80, 1380, 880), (0, 0), (0, 0)), Some((100, 80, 1280, 800)));
        // Taskbar on the left (48 px): rcNormalPosition is relative to the work area.
        assert_eq!(normal_bounds((100, 80, 1380, 880), (48, 0), (0, 0)), Some((148, 80, 1280, 800)));
        // Outer frame (resize borders) is not part of the saved inner size.
        assert_eq!(normal_bounds((0, 0, 1296, 808), (0, 0), (16, 8)), Some((0, 0, 1280, 800)));
        assert_eq!(normal_bounds((10, 10, 10, 50), (0, 0), (0, 0)), None);
    }
}
