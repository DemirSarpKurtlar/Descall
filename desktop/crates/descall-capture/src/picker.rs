//! Picker timing rules (portable, unit-tested).
//!
//! Before 4.2.15 the picker list (`screen_sources {thumbnails: true}`) captured a thumbnail of
//! every monitor and every window one after the other before the picker could open:
//! PrintWindow(PW_RENDERFULLCONTENT) renders a full-size copy of each window and waits for
//! the window's own thread, so 20-40 open windows (and one busy game or a hung app) kept the
//! user waiting for seconds. Now the list comes back without thumbnails, the page shows the
//! picker at once and asks for the tiles it shows (`screen_thumbnails`), which are captured
//! in parallel ([`par_map`], [`THUMB_WORKERS`]); a window that does not answer within
//! [`RESPOND_TIMEOUT_MS`] is skipped for that round instead of blocking the others.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

/// Thumbnails captured at the same time. GDI capture is mostly waiting on DWM and on the
/// windows themselves, so a few workers cut the wall time without loading the CPU.
pub const THUMB_WORKERS: usize = 4;

/// A window must answer WM_NULL within this before PrintWindow is asked to render it
/// (Chromium's IsWindowResponding uses the same idea). Hung or busy windows get no tile this
/// round; the live refresh asks again a second later.
pub const RESPOND_TIMEOUT_MS: u32 = 100;

/// Picker work that takes longer than this is logged (main.log) with its size.
pub const SLOW_LOG: Duration = Duration::from_millis(400);

/// `f` over `items` on up to `workers` threads, results in input order. One item or one
/// worker runs on the calling thread (no thread is started).
pub fn par_map<T: Sync, R: Send>(items: &[T], workers: usize, f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let workers = workers.clamp(1, items.len().max(1));
    if workers == 1 {
        return items.iter().map(&f).collect();
    }
    let next = AtomicUsize::new(0);
    let mut out: Vec<Option<R>> = (0..items.len()).map(|_| None).collect();
    let parts: Vec<Vec<(usize, R)>> = std::thread::scope(|s| {
        let handles: Vec<_> = (0..workers)
            .map(|_| {
                s.spawn(|| {
                    let mut got = Vec::new();
                    loop {
                        let i = next.fetch_add(1, Ordering::Relaxed);
                        if i >= items.len() {
                            break;
                        }
                        got.push((i, f(&items[i])));
                    }
                    got
                })
            })
            .collect();
        handles.into_iter().map(|h| h.join().unwrap_or_default()).collect()
    });
    for (i, r) in parts.into_iter().flatten() {
        out[i] = Some(r);
    }
    // A worker that panicked lost its items: run those again here so the order holds.
    out.into_iter().enumerate().map(|(i, r)| r.unwrap_or_else(|| f(&items[i]))).collect()
}

/// "12 sources, 840 ms" when picker work was slow enough to note, else None.
pub fn slow_note(what: &str, count: usize, took: Duration) -> Option<String> {
    (took >= SLOW_LOG).then(|| format!("screen share picker: {what} for {count} sources took {} ms", took.as_millis()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn keeps_order_and_runs_everything() {
        let items: Vec<u32> = (0..37).collect();
        let out = par_map(&items, THUMB_WORKERS, |x| x * 2);
        assert_eq!(out, items.iter().map(|x| x * 2).collect::<Vec<_>>());
        assert!(par_map(&Vec::<u32>::new(), 4, |x| *x).is_empty());
        assert_eq!(par_map(&[5u32], 4, |x| x + 1), vec![6]);
    }

    #[test]
    fn slow_items_overlap() {
        // 8 captures of 60 ms: serial would be 480 ms, four workers about 120 ms.
        let items: Vec<u32> = (0..8).collect();
        let t0 = Instant::now();
        let out = par_map(&items, 4, |x| {
            std::thread::sleep(Duration::from_millis(60));
            *x
        });
        let took = t0.elapsed();
        assert_eq!(out, items);
        assert!(took < Duration::from_millis(400), "ran in parallel ({took:?})");
    }

    #[test]
    fn slow_note_threshold() {
        assert!(slow_note("thumbnails", 3, Duration::from_millis(100)).is_none());
        let n = slow_note("thumbnails", 12, Duration::from_millis(840)).unwrap();
        assert!(n.contains("12 sources") && n.contains("840 ms"));
    }
}
