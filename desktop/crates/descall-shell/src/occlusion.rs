//! How far the page's client rectangle extends past the display work area, and where a
//! restored window fits. Port of electron/windowOcclusion.cjs. All values are logical px
//! (DIP). 1-2 px is DPI rounding and ignored. Only a maximized / fullscreen window gets
//! insets: a restored window dragged under the taskbar overflows the screen like any other.

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Insets {
    pub bottom_inset: i64,
    pub top_inset: i64,
    pub left_inset: i64,
    pub right_inset: i64,
}

fn keep(v: f64) -> i64 {
    let r = v.round() as i64;
    if r > 2 {
        r
    } else {
        0
    }
}

pub fn occlusion_insets(bounds: Rect, work: Rect) -> Insets {
    Insets {
        bottom_inset: keep(bounds.y + bounds.height - (work.y + work.height)),
        top_inset: keep(work.y - bounds.y),
        left_inset: keep(work.x - bounds.x),
        right_inset: keep(bounds.x + bounds.width - (work.x + work.width)),
    }
}

/// window:content-box for the page. `pinned`: maximized or fullscreen.
pub fn measure(pinned: bool, client: Option<Rect>, work: Option<Rect>) -> Insets {
    match (pinned, client, work) {
        (true, Some(c), Some(w)) => occlusion_insets(c, w),
        _ => Insets::default(),
    }
}

pub fn fills_work_area(b: Rect, w: Rect) -> bool {
    let s = 2.0;
    (b.x - w.x).abs() <= s && (b.y - w.y).abs() <= s && (b.width - w.width).abs() <= s && (b.height - w.height).abs() <= s
}

/// main.cjs containRestoredWindow: a restored (unmaximized / un-minimized) window hangs past
/// the work area of its monitor, more than 1 px of DPI rounding on any side.
pub fn overflows(b: Rect, w: Rect) -> bool {
    b.x < w.x - 1.0 || b.y < w.y - 1.0 || b.x + b.width > w.x + w.width + 1.0 || b.y + b.height > w.y + w.height + 1.0
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Fitted {
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub width: f64,
    pub height: f64,
    pub min_width: f64,
    pub min_height: f64,
}

/// Place a restored window inside the work area. Never expands; callers skip it while the
/// window is maximized.
pub fn fit_bounds_to_work_area(x: Option<f64>, y: Option<f64>, width: Option<f64>, height: Option<f64>, work: Option<Rect>, min_w: f64, min_h: f64) -> Fitted {
    let min_w = if min_w > 0.0 { min_w } else { 960.0 };
    let min_h = if min_h > 0.0 { min_h } else { 640.0 };
    let req_w = width.filter(|w| *w > 0.0).unwrap_or(1400.0).round();
    let req_h = height.filter(|h| *h > 0.0).unwrap_or(900.0).round();
    let Some(w) = work.filter(|w| w.width > 0.0 && w.height > 0.0) else {
        return Fitted { x: x.map(f64::round), y: y.map(f64::round), width: req_w, height: req_h, min_width: min_w, min_height: min_h };
    };
    let width = req_w.min(w.width.round()).max(320.0);
    let height = req_h.min(w.height.round()).max(240.0);
    let mut nx = x.unwrap_or(w.x + (w.width - width) / 2.0);
    let mut ny = y.unwrap_or(w.y + (w.height - height) / 2.0);
    let right = w.x + w.width;
    let bottom = w.y + w.height;
    if nx < w.x {
        nx = w.x;
    }
    if ny < w.y {
        ny = w.y;
    }
    if nx + width > right {
        nx = right - width;
    }
    if ny + height > bottom {
        ny = bottom - height;
    }
    Fitted { x: Some(nx.round()), y: Some(ny.round()), width, height, min_width: min_w.min(width), min_height: min_h.min(height) }
}

/// windowOcclusion.cjs minimumSizeForWorkArea: the app's floor, never larger than the work
/// area of the display the window is on (a 1080 px portrait monitor kept the 1200 px floor
/// and a snapped window hung off its left edge, owner report Dec 2026).
pub fn minimum_size_for_work_area(work: Option<Rect>, min_w: f64, min_h: f64) -> (f64, f64) {
    let min_w = if min_w > 0.0 { min_w } else { 960.0 };
    let min_h = if min_h > 0.0 { min_h } else { 640.0 };
    let Some(w) = work else { return (min_w, min_h) };
    let fw = if w.width > 0.0 { min_w.min(w.width.floor()).max(320.0) } else { min_w };
    let fh = if w.height > 0.0 { min_h.min(w.height.floor()).max(240.0) } else { min_h };
    (fw, fh)
}

/// How far (DIP) the bounds hang past the work area on the worst side; 0 inside.
/// main.cjs / windowOcclusion.cjs overflowBy.
pub fn overflow_by(b: Rect, w: Rect) -> f64 {
    0f64.max(w.x - b.x).max(w.y - b.y).max(b.x + b.width - (w.x + w.width)).max(b.y + b.height - (w.y + w.height))
}

/// Windows' invisible resize borders (7-8 px) plus DPI rounding: not a real overflow.
pub const MOVE_FIT_SLACK: f64 = 12.0;
/// Our own set_position / set_size fires Moved again; those echoes are ignored this long.
pub const SELF_MOVE_QUIET_MS: u64 = 1500;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MoveFit {
    /// A Moved echo of our own move.
    Skip,
    /// Only the minimum size follows the monitor; the window stays where it is.
    Minimum,
    /// Pull the window back inside the work area.
    Contain,
}

/// windowOcclusion.cjs moveFitPlan (4.4.3 owner report: the window slid left and right on its
/// own and snapped to full size). `moved`: the user moved / snapped it; then it is pulled back
/// only when it landed on another monitor and hangs past it by more than MOVE_FIT_SLACK.
pub fn move_fit_plan(moved: bool, monitor_changed: bool, overflow: f64, since_self_move_ms: u64) -> MoveFit {
    if moved && since_self_move_ms < SELF_MOVE_QUIET_MS {
        return MoveFit::Skip;
    }
    if overflow > MOVE_FIT_SLACK && (!moved || monitor_changed) {
        MoveFit::Contain
    } else {
        MoveFit::Minimum
    }
}

/// What to do with a new minimum size for the main window (Dec 2026, owner report on 4.4.8:
/// the window slid and grew on its own). Tauri's set_min_size is tao's set_min_inner_size,
/// which re-applies the current size to "re-check the bounds": it clears tao's maximized flag
/// (ShowWindow SW_RESTORE) and SetWindowPos-es the window to its old client size. Since 4.4.1
/// every Moved event called it (maximizing is a move too), so 400 ms after a maximize the
/// window was restored to its old spot at the maximized size, past the screen edge.
/// Electron's setMinimumSize never resizes, so only a real change is applied, and only to a
/// normal window; a maximized / minimized / full-screen one gets it on its next restore.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MinSizeStep {
    /// Already the window's minimum: nothing to call.
    Keep,
    /// A normal window with a different minimum: apply it now.
    Apply,
    /// Maximized, minimized or full screen: keep it for the next restore.
    Later,
}

pub fn min_size_step(applied: Option<(f64, f64)>, want: (f64, f64), maximized: bool, minimized: bool, fullscreen: bool) -> MinSizeStep {
    let same = applied.is_some_and(|(w, h)| (w - want.0).abs() < 0.5 && (h - want.1).abs() < 0.5);
    if same {
        MinSizeStep::Keep
    } else if maximized || minimized || fullscreen {
        MinSizeStep::Later
    } else {
        MinSizeStep::Apply
    }
}

#[cfg(test)]
mod tests {
    //! windowOcclusion.unit.test.cjs.
    use super::*;
    const WORK: Rect = Rect { x: 0.0, y: 0.0, width: 1920.0, height: 1040.0 };
    const fn r(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect { x, y, width, height }
    }

    #[test]
    fn a_restored_window_past_the_work_area_overflows() {
        assert!(!overflows(r(100.0, 100.0, 1400.0, 900.0), WORK));
        assert!(!overflows(r(-1.0, 0.0, 1921.0, 1041.0), WORK), "1 px DPI slop");
        assert!(overflows(r(0.0, 0.0, 1920.0, 1080.0), WORK), "under the taskbar");
        assert!(overflows(r(800.0, 100.0, 1400.0, 900.0), WORK), "past the right edge");
        assert!(overflows(r(100.0, -40.0, 1400.0, 900.0), WORK), "title bar above the screen");
        // fit_bounds_to_work_area then pulls it back inside.
        let f = fit_bounds_to_work_area(Some(800.0), Some(100.0), Some(1400.0), Some(900.0), Some(WORK), 1200.0, 700.0);
        assert!(!overflows(r(f.x.unwrap(), f.y.unwrap(), f.width, f.height), WORK));
    }

    #[test]
    fn min_size_is_applied_only_when_it_changes_on_a_normal_window() {
        let a = Some((1200.0, 700.0));
        assert_eq!(min_size_step(a, (1200.0, 700.0), false, false, false), MinSizeStep::Keep);
        assert_eq!(min_size_step(a, (1200.2, 699.8), false, false, false), MinSizeStep::Keep, "DPI rounding");
        assert_eq!(min_size_step(a, (1200.0, 700.0), true, false, false), MinSizeStep::Keep, "a maximized window is never touched");
        assert_eq!(min_size_step(a, (1080.0, 700.0), false, false, false), MinSizeStep::Apply);
        assert_eq!(min_size_step(a, (1080.0, 700.0), true, false, false), MinSizeStep::Later, "maximized: SW_RESTORE would un-maximize it");
        assert_eq!(min_size_step(a, (1080.0, 700.0), false, true, false), MinSizeStep::Later);
        assert_eq!(min_size_step(a, (1080.0, 700.0), false, false, true), MinSizeStep::Later);
        assert_eq!(min_size_step(None, (1200.0, 700.0), false, false, false), MinSizeStep::Apply);
    }

    #[test]
    fn the_main_window_sets_its_minimum_size_in_one_guarded_place() {
        // A bare set_min_size on the main window un-maximizes it (min_size_step above).
        let boot = include_str!("../../../app/src-tauri/src/boot.rs");
        assert_eq!(boot.matches(".set_min_size(").count(), 1, "boot.rs: only apply_min_size may call set_min_size");
        assert!(boot.contains("fn apply_min_size"));
    }

    #[test]
    fn insets() {
        assert_eq!(occlusion_insets(r(0.0, 0.0, 1920.0, 1040.0), WORK), Insets::default());
        assert_eq!(occlusion_insets(r(0.0, 0.0, 1920.0, 1080.0), WORK).bottom_inset, 40);
        let top = r(0.0, 48.0, 1920.0, 1032.0);
        assert_eq!(occlusion_insets(top, top), Insets::default());
        let covering = occlusion_insets(r(0.0, 0.0, 1920.0, 1080.0), top);
        assert_eq!((covering.top_inset, covering.bottom_inset), (48, 0));
        assert_eq!(occlusion_insets(r(-1.0, -1.0, 1922.0, 1042.0), WORK), Insets::default(), "2px DPI slop");
    }

    #[test]
    fn restored_windows_are_never_squeezed() {
        assert_eq!(measure(false, Some(r(20.0, 390.0, 1400.0, 900.0)), Some(WORK)), Insets::default());
        assert_eq!(measure(true, Some(r(0.0, 0.0, 1920.0, 1080.0)), Some(WORK)).bottom_inset, 40);
    }

    #[test]
    fn fitting() {
        let f = fit_bounds_to_work_area(None, None, Some(1400.0), Some(900.0), Some(WORK), 1200.0, 700.0);
        assert_eq!((f.width, f.height, f.x, f.y, f.min_width, f.min_height), (1400.0, 900.0, Some(260.0), Some(70.0), 1200.0, 700.0));
        let laptop = r(0.0, 0.0, 1536.0, 824.0);
        let f = fit_bounds_to_work_area(None, None, Some(1400.0), Some(900.0), Some(laptop), 1200.0, 700.0);
        assert_eq!((f.width, f.height, f.y, f.min_height), (1400.0, 824.0, Some(0.0), 700.0));
        let f = fit_bounds_to_work_area(Some(100.0), Some(400.0), Some(1400.0), Some(800.0), Some(WORK), 1200.0, 700.0);
        assert_eq!((f.height, f.y), (800.0, Some(240.0)));
        let short = r(10.0, 20.0, 1100.0, 640.0);
        let f = fit_bounds_to_work_area(None, None, Some(1400.0), Some(900.0), Some(short), 1200.0, 700.0);
        assert_eq!((f.width, f.height, f.x, f.y, f.min_width, f.min_height), (1100.0, 640.0, Some(10.0), Some(20.0), 1100.0, 640.0));
        assert!(fills_work_area(r(0.0, 1.0, 1921.0, 1039.0), WORK));
        assert!(!fills_work_area(r(100.0, 100.0, 1400.0, 900.0), WORK));
    }

    #[test]
    fn minimum_size_follows_the_display() {
        assert_eq!(minimum_size_for_work_area(Some(WORK), 1200.0, 700.0), (1200.0, 700.0));
        assert_eq!(minimum_size_for_work_area(Some(r(1920.0, 0.0, 1080.0, 1872.0)), 1200.0, 700.0), (1080.0, 700.0));
        assert_eq!(minimum_size_for_work_area(Some(r(1920.0, 0.0, 864.0, 1497.0)), 1200.0, 700.0), (864.0, 700.0));
        assert_eq!(minimum_size_for_work_area(Some(r(1920.0, 0.0, 720.0, 1248.0)), 1200.0, 700.0), (720.0, 700.0));
        assert_eq!(minimum_size_for_work_area(Some(r(0.0, 0.0, 1280.0, 672.0)), 1200.0, 700.0), (1200.0, 672.0));
        assert_eq!(minimum_size_for_work_area(None, 1200.0, 700.0), (1200.0, 700.0));
    }

    #[test]
    fn moved_window_is_not_pulled_back_by_its_borders() {
        let work = Rect { x: 0.0, y: 0.0, width: 1920.0, height: 1032.0 };
        let flush = Rect { x: -7.0, y: 0.0, width: 1934.0, height: 1039.0 };
        assert_eq!(overflow_by(flush, work), 7.0);
        assert_eq!(move_fit_plan(true, false, overflow_by(flush, work), u64::MAX), MoveFit::Minimum);
        assert_eq!(move_fit_plan(true, true, 7.0, u64::MAX), MoveFit::Minimum);
        assert_eq!(move_fit_plan(true, false, 400.0, u64::MAX), MoveFit::Minimum);
        assert_eq!(move_fit_plan(true, true, 400.0, u64::MAX), MoveFit::Contain);
        assert_eq!(move_fit_plan(true, true, 400.0, 200), MoveFit::Skip);
        assert_eq!(move_fit_plan(false, false, 400.0, u64::MAX), MoveFit::Contain);
        assert_eq!(move_fit_plan(false, false, 8.0, u64::MAX), MoveFit::Minimum);
        assert_eq!(overflow_by(Rect { x: 10.0, y: 10.0, width: 800.0, height: 600.0 }, work), 0.0);
    }
}
