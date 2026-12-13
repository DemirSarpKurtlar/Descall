//! Where the main window may be moved or resized by the shell, in physical pixels, and how
//! each change is written to main.log. Electron reference: main.cjs containRestoredWindow
//! (getContentBounds / setContentBounds) and fitMinimumToDisplay.
//!
//! Why physical pixels and the inner (client) rectangle (Dec 2026, owner report on 4.5.0:
//! "sometimes the window still shrinks and moves by itself"):
//!
//! - The main window is undecorated with tao's shadow: GetWindowRect (outer) is larger than
//!   the visible window by the invisible resize frame (left / right / bottom, ~8 px at 100 %,
//!   1 px on top on Windows 11). A window flush against a screen edge or docked with Snap has
//!   an outer rect 8 px past the work area, so the outer-rect check pulled every snapped or
//!   edge-flush window 8 px inwards on each restore from the taskbar.
//! - Tauri's set_size is tao's set_inner_size, but the size passed was the outer size: each
//!   pull made the window larger by the frame, so it overflowed again next time.
//! - Logical values were converted back with the window's scale factor, which is not the
//!   monitor's while a DPI change is in flight (dock / undock, a game switching resolution).
//!   Everything here stays in the monitor's physical pixels.
//!
//! Electron's content bounds are the visible window; [`contain_plan`] measures the same
//! rectangle (the inner one) and answers the outer corner + inner size to apply.
//!
//! Display changes (sleep, a monitor turned off, a game changing the resolution) are
//! transient: [`DisplayCalm`] waits until they settle and never acts while the session is
//! locked, and [`give_back`] returns the size and place a display change took away once the
//! old monitor layout is back.

use crate::occlusion::{fit_bounds_to_work_area, Rect};

/// A rectangle in physical screen pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PxRect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl PxRect {
    pub const fn new(x: i32, y: i32, width: i32, height: i32) -> Self {
        PxRect { x, y, width, height }
    }
    fn right(&self) -> i32 {
        self.x + self.width
    }
    fn bottom(&self) -> i32 {
        self.y + self.height
    }
    /// Inside `area`, with `slack` px of rounding allowed on every side.
    pub fn inside(&self, area: &PxRect, slack: i32) -> bool {
        self.x >= area.x - slack && self.y >= area.y - slack && self.right() <= area.right() + slack && self.bottom() <= area.bottom() + slack
    }
}

/// A monitor: its work area in physical pixels and its scale factor (1.5 = 150 %).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Screen {
    pub work: PxRect,
    pub scale: f64,
}

fn scale_or_one(s: f64) -> f64 {
    if s.is_finite() && s > 0.0 {
        s
    } else {
        1.0
    }
}

/// What the shell applies to pull a restored window back inside its work area: the outer
/// corner (set_position), the inner size (set_size is the inner size) and the minimum size
/// (logical, for apply_min_size), plus the visible rect it ends up with (for the log).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ContainPlan {
    pub outer_x: i32,
    pub outer_y: i32,
    pub inner_width: u32,
    pub inner_height: u32,
    pub min_width: f64,
    pub min_height: f64,
    pub visible: PxRect,
}

/// How far (logical px) the visible window hangs past the work area on its worst side.
pub fn overflow_dip(inner: PxRect, work: PxRect, scale: f64) -> f64 {
    let s = scale_or_one(scale);
    let worst = 0.max(work.x - inner.x).max(work.y - inner.y).max(inner.right() - work.right()).max(inner.bottom() - work.bottom());
    worst as f64 / s
}

/// main.cjs containRestoredWindow on the content bounds: None while the visible (inner) window
/// is inside the work area (1 logical px of rounding allowed, like Electron), else where to
/// put it. `outer` is only used for the frame offset between the outer corner and the inner
/// one, so the inner rect lands exactly on the fitted rect and nothing grows.
pub fn contain_plan(inner: PxRect, outer: PxRect, work: PxRect, scale: f64, min_w: f64, min_h: f64) -> Option<ContainPlan> {
    if inner.width <= 0 || inner.height <= 0 || work.width <= 0 || work.height <= 0 {
        return None;
    }
    let s = scale_or_one(scale);
    let slack = s.ceil() as i32;
    if inner.inside(&work, slack) {
        return None;
    }
    // Fit in the monitor's own logical units (minimums are logical), relative to its origin
    // so large virtual-screen coordinates never round differently.
    let local = Rect { x: 0.0, y: 0.0, width: work.width as f64 / s, height: work.height as f64 / s };
    let f = fit_bounds_to_work_area(
        Some((inner.x - work.x) as f64 / s),
        Some((inner.y - work.y) as f64 / s),
        Some(inner.width as f64 / s),
        Some(inner.height as f64 / s),
        Some(local),
        min_w,
        min_h,
    );
    // Back to physical pixels with the MONITOR's scale, never larger than the work area.
    let width = ((f.width * s).round() as i32).min(work.width).max(1);
    let height = ((f.height * s).round() as i32).min(work.height).max(1);
    let x = (work.x + (f.x.unwrap_or(0.0) * s).round() as i32).clamp(work.x, work.right() - width);
    let y = (work.y + (f.y.unwrap_or(0.0) * s).round() as i32).clamp(work.y, work.bottom() - height);
    let visible = PxRect::new(x, y, width, height);
    if visible == inner {
        return None;
    }
    Some(ContainPlan {
        outer_x: x - (inner.x - outer.x),
        outer_y: y - (inner.y - outer.y),
        inner_width: width as u32,
        inner_height: height as u32,
        min_width: f.min_width,
        min_height: f.min_height,
        visible,
    })
}

/// Inner size for a wanted outer size (Descall+ window bounds are outer rects; Tauri's
/// set_size is the inner size, so passing the outer size grew the window by its frame).
pub fn inner_for_outer(outer_width: i32, outer_height: i32, outer: (u32, u32), inner: (u32, u32)) -> (u32, u32) {
    let fw = outer.0.saturating_sub(inner.0) as i32;
    let fh = outer.1.saturating_sub(inner.1) as i32;
    ((outer_width - fw).max(1) as u32, (outer_height - fh).max(1) as u32)
}

/// Where a saved window opens: `corner` is the saved outer corner (window-state.json px / py),
/// `inset` the inner corner minus the outer corner at save time (ix - px, iy - py; (0, 0) in
/// files written before 4.5.1). The visible window is fitted into the work area of the monitor
/// that holds it (16 px of slack), in that monitor's logical units; answers the fitted size and
/// the outer corner to give set_position. None when no monitor holds it (unplugged).
///
/// Fitting the outer corner moved a window kept flush against the left edge (outer x = -8,
/// the invisible frame) 8 px to the right on every start.
pub fn restore_saved(corner: (i32, i32), inset: (i32, i32), width: Option<f64>, height: Option<f64>, screens: &[Screen], min_w: f64, min_h: f64) -> Option<(crate::occlusion::Fitted, (i32, i32))> {
    let slack = 16;
    let (vx, vy) = (corner.0 + inset.0, corner.1 + inset.1);
    let sc = screens.iter().copied().find(|s| {
        let w = s.work;
        w.width > 0 && w.height > 0 && vx >= w.x - slack && vy >= w.y - slack && vx < w.right() && vy < w.bottom()
    })?;
    let s = scale_or_one(sc.scale);
    let w = sc.work;
    let local = Rect { x: 0.0, y: 0.0, width: w.width as f64 / s, height: w.height as f64 / s };
    let f = fit_bounds_to_work_area(Some((vx - w.x) as f64 / s), Some((vy - w.y) as f64 / s), width, height, Some(local), min_w, min_h);
    let visible = (w.x + (f.x.unwrap_or(0.0) * s).round() as i32, w.y + (f.y.unwrap_or(0.0) * s).round() as i32);
    Some((f, (visible.0 - inset.0, visible.1 - inset.1)))
}

// ---- display changes --------------------------------------------------------------------------

/// How long the monitor layout must stay still after a change (display added / removed /
/// rescaled, wake, unlock) before the shell fits the window to it. Monitors that wake from
/// standby, a dock that enumerates its outputs and a game switching resolution report several
/// layouts within a second or two; fitting to the first one shrank the window to it.
pub const DISPLAY_SETTLE_MS: u64 = 3_000;

/// Whether display-driven fits may run now.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct DisplayCalm {
    /// Time (ms) of the last display change, wake or unlock; 0 = none yet.
    pub last_change_ms: u64,
    /// The session is locked: the screens may be off and their layout is not the user's.
    pub locked: bool,
}

impl DisplayCalm {
    pub fn note_change(&mut self, now_ms: u64) {
        self.last_change_ms = now_ms;
    }
    pub fn set_locked(&mut self, locked: bool, now_ms: u64) {
        self.locked = locked;
        // Unlocking is a change too: the monitors come back from standby after it.
        self.last_change_ms = now_ms;
    }
    /// Display-driven fits may run (never while locked, never within the settle time).
    pub fn ready(&self, now_ms: u64) -> bool {
        !self.locked && (self.last_change_ms == 0 || now_ms.saturating_sub(self.last_change_ms) >= DISPLAY_SETTLE_MS)
    }
    /// Milliseconds until [`ready`](Self::ready) could be true (None while locked).
    pub fn wait_ms(&self, now_ms: u64) -> Option<u64> {
        if self.locked {
            return None;
        }
        if self.last_change_ms == 0 {
            return Some(0);
        }
        Some(DISPLAY_SETTLE_MS.saturating_sub(now_ms.saturating_sub(self.last_change_ms)))
    }
}

/// The window's own size and place from before a display change made the shell pull it
/// inside a smaller work area: given back when that monitor layout returns, unless the user
/// resized the window in between.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Kept {
    /// Visible (inner) rect before the pull, physical px.
    pub before: PxRect,
    /// Scale factor of the monitor it was on.
    pub before_scale: f64,
    /// Logical inner size the shell gave the window (the user changed it if it differs).
    pub ours_dip: (f64, f64),
    /// Time of the pull.
    pub at_ms: u64,
}

/// Kept rects are forgotten after this long (a monitor that never comes back).
pub const KEPT_MAX_AGE_MS: u64 = 7 * 24 * 3600 * 1000;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum GiveBack {
    /// Put the window back at this visible (inner) rect.
    Restore(PxRect),
    /// Not yet (that layout is not back, or the window is maximized / minimized).
    Wait,
    /// Forget it (the user resized the window since, or it is too old).
    Drop,
}

/// `current`: the visible rect now and the window's scale factor. `pinned`: maximized,
/// minimized or full screen.
pub fn give_back(kept: &Kept, current: PxRect, current_scale: f64, pinned: bool, screens: &[Screen], now_ms: u64) -> GiveBack {
    if now_ms.saturating_sub(kept.at_ms) > KEPT_MAX_AGE_MS {
        return GiveBack::Drop;
    }
    if pinned {
        return GiveBack::Wait;
    }
    // A DPI change keeps the logical size (tao), so only the user changes it.
    let s = scale_or_one(current_scale);
    let (w, h) = (current.width as f64 / s, current.height as f64 / s);
    if (w - kept.ours_dip.0).abs() > 2.0 || (h - kept.ours_dip.1).abs() > 2.0 {
        return GiveBack::Drop;
    }
    if current == kept.before {
        return GiveBack::Drop;
    }
    let home = screens.iter().find(|sc| (scale_or_one(sc.scale) - scale_or_one(kept.before_scale)).abs() < 0.01 && kept.before.inside(&sc.work, scale_or_one(sc.scale).ceil() as i32));
    match home {
        Some(_) => GiveBack::Restore(kept.before),
        None => GiveBack::Wait,
    }
}

// ---- main.log --------------------------------------------------------------------------------

/// One main.log line for a size / position change the shell makes to the main window:
/// `[window] <reason>: x,y WxH -> x,y WxH px, scale 150 % (dpi 144)`. Rects are the outer
/// window rect in physical pixels (what GetWindowRect reports), `None` = not known.
pub fn change_line(reason: &str, old: Option<PxRect>, new: Option<PxRect>, scale: f64) -> String {
    let s = scale_or_one(scale);
    let fmt = |r: Option<PxRect>| match r {
        Some(r) => format!("{},{} {}x{}", r.x, r.y, r.width, r.height),
        None => "?".to_string(),
    };
    format!("[window] {reason}: {} -> {} px, scale {} % (dpi {})", fmt(old), fmt(new), (s * 100.0).round() as i64, (s * 96.0).round() as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 1920 x 1080 at 100 %, taskbar 40 px; tao's frame on an undecorated window with shadow:
    /// 8 px left / right / bottom, 1 px top (Windows 11).
    const WORK: PxRect = PxRect::new(0, 0, 1920, 1040);
    const FRAME: (i32, i32, i32, i32) = (8, 1, 8, 8);

    fn outer_of(inner: PxRect) -> PxRect {
        PxRect::new(inner.x - FRAME.0, inner.y - FRAME.1, inner.width + FRAME.0 + FRAME.2, inner.height + FRAME.1 + FRAME.3)
    }

    /// What tao does with the plan: set_position = outer corner, set_size = inner size; the
    /// frame stays the same. Returns the new inner rect.
    fn apply(p: &ContainPlan) -> PxRect {
        PxRect::new(p.outer_x + FRAME.0, p.outer_y + FRAME.1, p.inner_width as i32, p.inner_height as i32)
    }

    #[test]
    fn a_snapped_or_edge_flush_window_is_left_alone() {
        // Win+Left: the visible window fills the left half, the outer rect hangs 8 px past
        // the left, bottom and top edges. The old outer-rect check pulled it 8 px in on every
        // restore from the taskbar.
        let snapped = PxRect::new(0, 0, 960, 1040);
        assert!(outer_of(snapped).x < WORK.x, "the outer rect is past the edge");
        assert_eq!(contain_plan(snapped, outer_of(snapped), WORK, 1.0, 1200.0, 700.0), None);
        let flush_right = PxRect::new(1920 - 1400, 100, 1400, 900);
        assert_eq!(contain_plan(flush_right, outer_of(flush_right), WORK, 1.0, 1200.0, 700.0), None);
        // Same at 150 % (frame 11 px).
        let work = PxRect::new(0, 0, 2880, 1560);
        let half = PxRect::new(0, 0, 1440, 1560);
        let outer = PxRect::new(-11, -2, 1462, 1573);
        assert_eq!(contain_plan(half, outer, work, 1.5, 1200.0, 700.0), None);
    }

    /// The 4.5.0 path, kept as the reproduction: overflow measured on the outer rect, fitted
    /// size handed to set_size (the inner size). A snapped window was moved and grew by the
    /// frame on every restore from the taskbar.
    #[test]
    fn the_old_outer_rect_contain_moved_and_grew_a_snapped_window() {
        use crate::occlusion::{fit_bounds_to_work_area as fit, overflows, Rect};
        let snapped = PxRect::new(0, 0, 960, 1040);
        let o = outer_of(snapped);
        let outer = Rect { x: o.x as f64, y: o.y as f64, width: o.width as f64, height: o.height as f64 };
        let work = Rect { x: 0.0, y: 0.0, width: 1920.0, height: 1040.0 };
        assert!(overflows(outer, work), "4.5.0 saw a snapped window as hanging off the screen");
        let f = fit(Some(outer.x), Some(outer.y), Some(outer.width), Some(outer.height), Some(work), 1200.0, 700.0);
        // set_position(outer corner) + set_size(fitted OUTER size as the inner size):
        let after = PxRect::new(f.x.unwrap() as i32 + FRAME.0, f.y.unwrap() as i32 + FRAME.1, f.width as i32, f.height as i32);
        assert_ne!(after, snapped, "moved");
        assert!(after.width > snapped.width, "and grown by the frame");
        // The new rule leaves it alone.
        assert_eq!(contain_plan(snapped, o, WORK, 1.0, 1200.0, 700.0), None);
    }

    #[test]
    fn containing_never_grows_the_window_and_is_idempotent() {
        // Hangs 300 px past the right edge: moved left, same size.
        let inner = PxRect::new(820, 100, 1400, 900);
        let p = contain_plan(inner, outer_of(inner), WORK, 1.0, 1200.0, 700.0).expect("overflows");
        let after = apply(&p);
        assert_eq!(after, PxRect::new(520, 100, 1400, 900), "moved inside, not grown by the frame");
        assert_eq!(p.visible, after);
        assert_eq!(contain_plan(after, outer_of(after), WORK, 1.0, 1200.0, 700.0), None, "a second pass changes nothing");
    }

    #[test]
    fn a_window_larger_than_the_work_area_shrinks_to_it_exactly() {
        let inner = PxRect::new(-20, 0, 2000, 1100);
        let p = contain_plan(inner, outer_of(inner), WORK, 1.0, 1200.0, 700.0).unwrap();
        assert_eq!(apply(&p), WORK);
        assert_eq!((p.min_width, p.min_height), (1200.0, 700.0));
    }

    #[test]
    fn the_monitor_scale_is_used_not_the_window_scale() {
        // 4K at 150 % to the right of the laptop: inner rect in physical px of that monitor.
        let work = PxRect::new(1920, 0, 3840, 2100);
        let inner = PxRect::new(1920 + 3000, 300, 2100, 1350); // 1400 x 900 logical
        let p = contain_plan(inner, PxRect::new(inner.x - 11, inner.y - 2, 2122, 1363), work, 1.5, 1200.0, 700.0).unwrap();
        // Same physical size (1400 x 900 logical at 150 %), pulled left inside the 4K screen.
        assert_eq!((p.inner_width, p.inner_height), (2100, 1350));
        assert_eq!(p.visible.x + p.visible.width, work.x + work.width);
        assert_eq!(p.outer_x, p.visible.x - 11);
    }

    #[test]
    fn overflow_is_measured_on_the_visible_window() {
        let snapped = PxRect::new(0, 0, 960, 1040);
        assert_eq!(overflow_dip(snapped, WORK, 1.0), 0.0);
        assert_eq!(overflow_dip(PxRect::new(1800, 0, 300, 300), WORK, 1.0), 180.0);
        assert_eq!(overflow_dip(PxRect::new(2700, 0, 450, 300), PxRect::new(0, 0, 2880, 1560), 1.5), 180.0);
    }

    #[test]
    fn descall_plus_bounds_keep_their_outer_size() {
        // wins::bounds is the outer rect; setting it back must not add the frame again.
        assert_eq!(inner_for_outer(1416, 909, (1416, 909), (1400, 900)), (1400, 900));
        assert_eq!(inner_for_outer(816, 609, (1416, 909), (1400, 900)), (800, 600));
        assert_eq!(inner_for_outer(5, 5, (1416, 909), (1400, 900)), (1, 1));
    }

    #[test]
    fn display_changes_settle_before_the_window_is_fitted() {
        let mut c = DisplayCalm::default();
        assert!(c.ready(1_000), "nothing happened yet");
        c.note_change(10_000);
        assert!(!c.ready(10_500), "monitor layout still changing");
        assert!(!c.ready(12_999));
        assert!(c.ready(13_000));
        assert_eq!(c.wait_ms(11_000), Some(2_000));
        // Locked (screens off, standby): never, until unlock + settle.
        c.set_locked(true, 20_000);
        assert!(!c.ready(99_000));
        assert_eq!(c.wait_ms(99_000), None);
        c.set_locked(false, 100_000);
        assert!(!c.ready(101_000), "monitors come back after the unlock");
        assert!(c.ready(103_000));
    }

    #[test]
    fn a_window_shrunk_by_a_display_change_gets_its_size_back() {
        // On the 4K monitor at 150 %: 2100 x 1350 at (2400, 300). The monitor sleeps, Windows
        // moves the window to the 1366 x 728 laptop and the shell shrinks it to fit.
        let big = Screen { work: PxRect::new(1366, 0, 3840, 2100), scale: 1.5 };
        let laptop = Screen { work: PxRect::new(0, 0, 1366, 728), scale: 1.0 };
        let kept = Kept { before: PxRect::new(2400, 300, 2100, 1350), before_scale: 1.5, ours_dip: (1366.0, 728.0), at_ms: 0 };
        let now = PxRect::new(0, 0, 1366, 728);
        assert_eq!(give_back(&kept, now, 1.0, false, &[laptop], 1_000), GiveBack::Wait, "4K monitor still off");
        assert_eq!(give_back(&kept, now, 1.0, false, &[laptop, big], 9_000), GiveBack::Restore(kept.before));
        assert_eq!(give_back(&kept, now, 1.0, true, &[laptop, big], 9_000), GiveBack::Wait, "maximized: later");
        // The user resized it meanwhile: theirs now.
        assert_eq!(give_back(&kept, PxRect::new(0, 0, 1200, 700), 1.0, false, &[laptop, big], 9_000), GiveBack::Drop);
        // The 4K monitor came back at another scale: not the same layout.
        let other = Screen { scale: 1.25, ..big };
        assert_eq!(give_back(&kept, now, 1.0, false, &[laptop, other], 9_000), GiveBack::Wait);
        // A DPI change of the window itself keeps its logical size: still ours.
        let rescaled = PxRect::new(0, 0, 2049, 1092);
        assert_eq!(give_back(&kept, rescaled, 1.5, false, &[laptop, big], 9_000), GiveBack::Restore(kept.before));
        assert_eq!(give_back(&kept, now, 1.0, false, &[laptop, big], KEPT_MAX_AGE_MS + 1), GiveBack::Drop);
    }

    #[test]
    fn a_game_resolution_switch_is_undone() {
        // 2560 x 1440 at 100 %; a game switches to 1280 x 720 and the shell fits the window.
        let desk = Screen { work: PxRect::new(0, 0, 2560, 1400), scale: 1.0 };
        let game = Screen { work: PxRect::new(0, 0, 1280, 680), scale: 1.0 };
        let before = PxRect::new(400, 200, 1600, 1000);
        let p = contain_plan(before, before, game.work, 1.0, 1200.0, 700.0).unwrap();
        assert_eq!(p.visible, game.work);
        let kept = Kept { before, before_scale: 1.0, ours_dip: (p.visible.width as f64, p.visible.height as f64), at_ms: 0 };
        assert_eq!(give_back(&kept, p.visible, 1.0, false, &[game], 1), GiveBack::Wait);
        assert_eq!(give_back(&kept, p.visible, 1.0, false, &[desk], 2), GiveBack::Restore(before));
    }

    #[test]
    fn a_window_kept_at_the_left_edge_opens_there_again() {
        let laptop = Screen { work: PxRect::new(0, 0, 1920, 1040), scale: 1.0 };
        // Visible window flush left: outer corner (-8, -1), inner corner (0, 0).
        let (f, corner) = restore_saved((-8, -1), (8, 1), Some(1400.0), Some(900.0), &[laptop], 1200.0, 700.0).unwrap();
        assert_eq!(corner, (-8, -1), "not moved 8 px to the right");
        assert_eq!((f.width, f.height), (1400.0, 900.0));
        // Older files (no inner corner): the corner itself is fitted, as before.
        let (_, corner) = restore_saved((-8, -8), (0, 0), Some(1400.0), Some(900.0), &[laptop], 1200.0, 700.0).unwrap();
        assert_eq!(corner, (0, 0));
        // On a 150 % monitor right of it, fitted in that monitor's units.
        let big = Screen { work: PxRect::new(1920, 0, 3840, 2100), scale: 1.5 };
        let (f, corner) = restore_saved((5000, 1500), (11, 2), Some(1400.0), Some(900.0), &[laptop, big], 1200.0, 700.0).unwrap();
        assert_eq!((f.width, f.height), (1400.0, 900.0));
        assert_eq!(corner.0 + 11 + 2100, 1920 + 3840, "pulled in until the visible right edge meets the screen edge");
        assert!(restore_saved((9000, 0), (8, 1), None, None, &[laptop, big], 1200.0, 700.0).is_none());
    }

    #[test]
    fn log_lines_name_the_reason_the_rects_and_the_dpi() {
        let l = change_line("restored past the work area", Some(PxRect::new(812, 99, 1416, 909)), Some(PxRect::new(512, 99, 1416, 909)), 1.5);
        assert_eq!(l, "[window] restored past the work area: 812,99 1416x909 -> 512,99 1416x909 px, scale 150 % (dpi 144)");
        assert_eq!(change_line("x", None, None, 0.0), "[window] x: ? -> ? px, scale 100 % (dpi 96)");
    }
}
