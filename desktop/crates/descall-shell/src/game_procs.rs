//! Shell-side game detection for the update holds, and the order of `scanProcessDetails`.
//! Port of electron/gameProcessRules.cjs (Dec 2026, owner report: ping rose in games because
//! the app updated itself during play).
//!
//! The page's activity scan reports a running game (`game_set_busy`), but at a cold start the
//! page has not scanned yet: the startup check ran at once and could download a release while
//! a game was already open. The shell therefore recognises a game from its own process list:
//! - an Unreal Engine packaged binary (`<Game>-Win64-Shipping.exe`), the same rule as
//!   frontend/src/lib/activityPick.js;
//! - an anti-cheat service that runs only while a protected game is open;
//! - every game exe the page reported before (`known-games.json` in the app data folder).

use std::collections::HashSet;

/// Anti-cheat services that run only while a protected game is open (activityPick.js
/// GAME_HELPER_EXES; activityPick.selftest.mjs checks this file lists the same names).
pub const GAME_HELPER_EXES: &[&str] = &["easyanticheat.exe", "easyanticheat_eos.exe", "beservice.exe", "beservice_x64.exe"];

/// Most remembered game exes; the oldest go first.
pub const MAX_KNOWN_GAMES: usize = 200;
/// At most this many names per page report.
pub const MAX_REPORTED: usize = 16;
pub const KNOWN_GAMES_FILE: &str = "known-games.json";
/// The shell's own scan is reused this long (the download watcher asks every 2 s).
pub const SHELL_SCAN_TTL_MS: u64 = 5_000;

/// Lowercase `name.exe` (no path, no control characters, <= 128 chars) or None.
pub fn sanitize_exe(name: &str) -> Option<String> {
    let s = name.trim().to_lowercase();
    if s.is_empty() || s.chars().count() > 128 || !s.ends_with(".exe") {
        return None;
    }
    if s.chars().any(|c| c.is_control() || matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|')) {
        return None;
    }
    Some(s)
}

/// `<stem>-(win64|wingdk|win32)-shipping.exe` (activityPick.js SHIPPING_EXE_RE).
pub fn is_shipping_binary(lower: &str) -> bool {
    let Some(rest) = lower.strip_suffix("-shipping.exe") else { return false };
    ["-win64", "-wingdk", "-win32"].iter().any(|p| rest.strip_suffix(p).is_some_and(|stem| !stem.is_empty()))
}

/// One process says a game is open.
pub fn is_game_exe(name: &str, known: &HashSet<String>) -> bool {
    let Some(s) = sanitize_exe(name) else { return false };
    GAME_HELPER_EXES.contains(&s.as_str()) || is_shipping_binary(&s) || known.contains(&s)
}

/// The first running process that says a game is open.
pub fn find_running_game<I, S>(names: I, known: &HashSet<String>) -> Option<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    names.into_iter().find(|n| is_game_exe(n.as_ref(), known)).map(|n| n.as_ref().to_lowercase())
}

/// Previous list + newly reported names: unique, newest last, capped at [`MAX_KNOWN_GAMES`].
pub fn merge_known(previous: &[String], added: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for v in previous.iter().chain(added.iter().take(MAX_REPORTED)) {
        let Some(s) = sanitize_exe(v) else { continue };
        out.retain(|x| x != &s);
        out.push(s);
    }
    if out.len() > MAX_KNOWN_GAMES {
        out.drain(..out.len() - MAX_KNOWN_GAMES);
    }
    out
}

/// Whether a report adds a name the list did not have (only then is the file written).
pub fn adds_new(previous: &[String], added: &[String]) -> bool {
    added.iter().take(MAX_REPORTED).filter_map(|a| sanitize_exe(a)).any(|a| !previous.contains(&a))
}

/// known-games.json body -> list (anything malformed reads as empty).
pub fn parse_known(text: &str) -> Vec<String> {
    let games: Vec<String> = serde_json::from_str::<serde_json::Value>(text)
        .ok()
        .and_then(|v| v.get("games").and_then(|g| g.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()))
        .unwrap_or_default();
    let mut out: Vec<String> = Vec::new();
    for g in games {
        let Some(s) = sanitize_exe(&g) else { continue };
        out.retain(|x| x != &s);
        out.push(s);
    }
    if out.len() > MAX_KNOWN_GAMES {
        out.drain(..out.len() - MAX_KNOWN_GAMES);
    }
    out
}

pub fn serialize_known(list: &[String]) -> String {
    serde_json::json!({ "games": list }).to_string()
}

/// `scanProcessDetails` names: blocklist removed (processes::BLOCKLIST), deduplicated
/// case-insensitively, each process's own casing kept, newest start first (processes with no
/// readable start time last, in snapshot order). activityPick.js ranks games with this order.
pub fn order_newest_first(entries: Vec<(String, Option<u64>)>) -> Vec<String> {
    let mut indexed: Vec<(usize, String, Option<u64>)> = Vec::new();
    // Newest copy of each name wins (a game's second process started later than the first).
    let mut by_name: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for (i, (name, started)) in entries.into_iter().enumerate() {
        let trimmed = name.trim().to_string();
        let lower = trimmed.to_lowercase();
        if lower.is_empty() || crate::processes::BLOCKLIST.contains(&lower.as_str()) {
            continue;
        }
        if let Some(&at) = by_name.get(&lower) {
            if started > indexed[at].2 {
                indexed[at].2 = started;
            }
            continue;
        }
        by_name.insert(lower, indexed.len());
        indexed.push((i, trimmed, started));
    }
    indexed.sort_by(|a, b| match (a.2, b.2) {
        (Some(x), Some(y)) => y.cmp(&x).then(a.0.cmp(&b.0)),
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (None, None) => a.0.cmp(&b.0),
    });
    indexed.into_iter().map(|(_, n, _)| n).collect()
}

/// The foreground window's exe for the page, unless it is filtered (system / Descall).
pub fn foreground_for_page(name: Option<String>) -> Option<String> {
    let n = name?.trim().to_string();
    let lower = n.to_lowercase();
    if lower.is_empty() || crate::processes::BLOCKLIST.contains(&lower.as_str()) {
        return None;
    }
    Some(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(v: &[&str]) -> HashSet<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn unreal_binaries_and_anti_cheat_say_a_game_runs() {
        let none = HashSet::new();
        assert!(is_game_exe("StarStrike-Win64-Shipping.exe", &none));
        assert!(is_game_exe("mygame-wingdk-shipping.exe", &none));
        assert!(is_game_exe("EasyAntiCheat_EOS.exe", &none));
        assert!(is_game_exe("BEService.exe", &none));
        assert!(!is_game_exe("-win64-shipping.exe", &none), "no stem");
        assert!(!is_game_exe("x-win64-debug.exe", &none));
        assert!(!is_game_exe("spotify.exe", &none));
        assert!(!is_game_exe("chrome.exe", &none));
        assert!(is_game_exe("cs2.exe", &set(&["cs2.exe"])), "a game the page reported before");
        assert_eq!(find_running_game(["chrome.exe", "Spotify.exe", "CS2.exe"], &set(&["cs2.exe"])), Some("cs2.exe".into()));
        assert_eq!(find_running_game(["chrome.exe"], &set(&["cs2.exe"])), None);
    }

    #[test]
    fn the_known_list_is_clean_bounded_and_newest_last() {
        let a = merge_known(&[], &["CS2.exe".into(), "C:\\x\\y.exe".into(), "../a.exe".into(), "x.dll".into(), "".into()]);
        assert_eq!(a, vec!["cs2.exe"]);
        let b = merge_known(&a, &["gta5.exe".into(), "cs2.exe".into()]);
        assert_eq!(b, vec!["gta5.exe", "cs2.exe"], "a game reported again moves to the end");
        assert!(adds_new(&a, &["gta5.exe".into()]));
        assert!(!adds_new(&b, &["CS2.exe".into()]));
        let many: Vec<String> = (0..300).map(|i| format!("g{i}.exe")).collect();
        let mut acc = Vec::new();
        for chunk in many.chunks(16) {
            acc = merge_known(&acc, chunk);
        }
        assert_eq!(acc.len(), MAX_KNOWN_GAMES);
        assert_eq!(acc.last().unwrap(), "g299.exe");
        let too_many: Vec<String> = (0..40).map(|i| format!("h{i}.exe")).collect();
        assert_eq!(merge_known(&[], &too_many).len(), MAX_REPORTED);
        assert_eq!(parse_known(&serialize_known(&b)), b);
        assert!(parse_known("not json").is_empty());
        assert_eq!(parse_known(r#"{"games":["A.exe",3,"a.exe","b.txt"]}"#), vec!["a.exe"]);
    }

    #[test]
    fn details_list_newest_first_with_own_casing() {
        let got = order_newest_first(vec![
            ("svchost.exe".into(), Some(9)),
            ("Spotify.exe".into(), Some(100)),
            ("cs2.exe".into(), Some(500)),
            ("chrome.exe".into(), Some(300)),
            ("Chrome.exe".into(), Some(700)),
            ("odd.exe".into(), None),
            ("GTA5.exe".into(), Some(400)),
        ]);
        assert_eq!(got, vec!["chrome.exe", "cs2.exe", "GTA5.exe", "Spotify.exe", "odd.exe"]);
        assert_eq!(foreground_for_page(Some("explorer.exe".into())), None);
        assert_eq!(foreground_for_page(Some("CS2.exe".into())), Some("CS2.exe".into()));
        assert_eq!(foreground_for_page(None), None);
    }

    #[test]
    fn same_rules_as_the_electron_main_process() {
        let src = include_str!("../../../../frontend/electron/gameProcessRules.cjs");
        for h in GAME_HELPER_EXES {
            assert!(src.contains(&format!("'{h}'")), "{h} in gameProcessRules.cjs");
        }
        assert!(src.contains("/^(.+?)-(win64|wingdk|win32)-shipping\\.exe$/"));
        assert!(src.contains(&format!("MAX_KNOWN_GAMES = {MAX_KNOWN_GAMES};")));
        assert!(src.contains(&format!("KNOWN_GAMES_FILE = '{KNOWN_GAMES_FILE}'")));
    }
}
