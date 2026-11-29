//! Lock discipline of the shell's event-loop code, checked on the source (the Tauri app crate
//! only builds and runs its tests on Windows; these run on any host).
//!
//! The rule: a `std::sync::Mutex` guard is never held across a call that waits for the event
//! loop. Window and monitor getters (`is_visible`, `outer_position`, `current_monitor`, ...)
//! called from any thread but the event loop's post a message to the event loop and block
//! until it answers. If the event loop meanwhile takes the same mutex (in a synchronous IPC
//! command, a window event or a page-load handler), each waits for the other forever: the
//! window freezes, Windows calls it "not responding", and no panic hook or exception filter
//! ever runs, so no crash file and no Error logs row.

/// Calls that wait for the event loop when made off it (tauri-runtime-wry getters, monitor
/// queries) and the shell's helpers built on them.
pub const EVENT_LOOP_WAITS: &[&str] = &[
    "read_signals(",
    "sync(app",
    "app_in_background(",
    "main_in_front(",
    "anchor_area(",
    "ease_to(",
    "outer_position(",
    "inner_position(",
    "outer_size(",
    "inner_size(",
    "is_visible(",
    "is_minimized(",
    "is_maximized(",
    "is_focused(",
    "scale_factor(",
    "current_monitor(",
    "primary_monitor(",
    "monitor_from_point(",
    "cursor_position(",
];

/// The source text a guard taken at each `marker` (e.g. `.inner.lock()`) is alive for: to the
/// end of the enclosing block for a `let` binding of the guard itself, to the end of the
/// statement for a temporary (`x.lock().unwrap().field`), and up to a `drop(<name>)`.
pub fn lock_scopes<'a>(src: &'a str, marker: &str) -> Vec<&'a str> {
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(rel) = src[from..].find(marker) {
        let at = from + rel;
        from = at + marker.len();
        let line_start = src[..at].rfind('\n').map_or(0, |i| i + 1);
        let line = src[line_start..at].trim_start();
        let after = &src[from..];
        let stmt_end = after.find(';').unwrap_or(after.len());
        let rest_of_stmt = after[..stmt_end].trim();
        // `let g = x.lock().unwrap();` (or unwrap_or_else(..)): the guard is the binding.
        let binds_guard = line.starts_with("let ") && (rest_of_stmt == ".unwrap()" || rest_of_stmt.starts_with(".unwrap_or_else(") || rest_of_stmt.is_empty());
        if !binds_guard {
            out.push(&src[at..from + stmt_end]);
            continue;
        }
        let name = line.trim_start_matches("let ").trim_start_matches("mut ").split(|c: char| !(c.is_alphanumeric() || c == '_')).next().unwrap_or("");
        let mut depth = 0i32;
        let mut end = src.len();
        for (i, c) in src[from..].char_indices() {
            match c {
                '{' => depth += 1,
                '}' if depth == 0 => {
                    end = from + i;
                    break;
                }
                '}' => depth -= 1,
                _ => {}
            }
        }
        if !name.is_empty() {
            if let Some(d) = src[from..end].find(&format!("drop({name})")) {
                end = from + d;
            }
        }
        out.push(&src[at..end]);
    }
    out
}

/// The event-loop waits found inside the guards of `marker` in `src` (empty: the rule holds).
pub fn waits_under_lock(src: &str, marker: &str) -> Vec<String> {
    let mut found = Vec::new();
    for scope in lock_scopes(src, marker) {
        for w in EVENT_LOOP_WAITS {
            if scope.contains(w) {
                let first = scope.lines().next().unwrap_or_default().trim();
                found.push(format!("{w} under `{first}`"));
            }
        }
    }
    found
}

/// The shipped part of a source file (before its `#[cfg(test)]` module).
pub fn shipped(src: &str) -> &str {
    &src[..src.find("#[cfg(test)]").unwrap_or(src.len())]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scopes_follow_rust_guard_lifetimes() {
        let src = "fn a() {\n    let i = s.inner.lock().unwrap();\n    if x { y(); }\n    w.is_visible();\n}\nfn b() {\n    let v = s.inner.lock().unwrap().flag;\n    w.is_visible();\n}\nfn c() {\n    {\n        let mut i = s.inner.lock().unwrap();\n        i.x = 1;\n    }\n    w.is_visible();\n}\nfn d() {\n    let i = s.inner.lock().unwrap();\n    drop(i);\n    w.is_visible();\n}\n";
        let scopes = lock_scopes(src, ".inner.lock()");
        assert_eq!(scopes.len(), 4);
        assert!(scopes[0].contains("is_visible("), "bound guard lives to the end of the block");
        assert!(!scopes[1].contains("is_visible("), "a temporary ends with its statement");
        assert!(!scopes[2].contains("is_visible("), "the inner block ends the guard");
        assert!(!scopes[3].contains("is_visible("), "drop(i) ends the guard");
        assert_eq!(waits_under_lock(src, ".inner.lock()"), vec!["is_visible( under `.inner.lock().unwrap();`".to_string()]);
    }

    /// The deadlock behind the frozen app: the updater's install poll (every 5 s while an
    /// update is staged) held the Updates lock while it asked the event loop whether the
    /// window is in the background; the event loop took that lock in voice_set_busy /
    /// activity_set_busy and the tray state. Readings are now taken before the lock.
    #[test]
    fn the_updater_never_waits_for_the_event_loop_under_its_lock() {
        let src = shipped(include_str!("../../../app/src-tauri/src/commands/updates.rs"));
        assert!(src.matches(".inner.lock()").count() >= 8, "the scan sees the updater's locks");
        let found = waits_under_lock(src, ".inner.lock()");
        assert!(found.is_empty(), "updater lock held across an event-loop wait: {found:?}");
        // The readings are still taken where the old in-lock sync was.
        for f in ["pub fn note_busy", "pub fn evaluate", "async fn check_and_stage"] {
            let at = src.find(f).unwrap_or_else(|| panic!("{f}"));
            let body = &src[at..at + src[at..].find("\n}\n").unwrap()];
            assert!(body.contains("read_signals(app)") && body.contains("fold_signals(&mut i,"), "{f} folds fresh readings");
        }
    }

    /// Same rule for the notification capsules: reposition_all (timers, blocking tasks) held the
    /// capsule list while it read the main window, its monitor and each capsule's position; the
    /// event loop takes the list when a capsule page has loaded.
    #[test]
    fn notification_capsules_never_wait_for_the_event_loop_under_the_list_lock() {
        let src = shipped(include_str!("../../../app/src-tauri/src/commands/notify.rs"));
        let found = waits_under_lock(src, ".list.lock()");
        assert!(found.is_empty(), "capsule list held across an event-loop wait: {found:?}");
        let found = waits_under_lock(src, ".by_tag.lock()");
        assert!(found.is_empty(), "{found:?}");
    }
}
