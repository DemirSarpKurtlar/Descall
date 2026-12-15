//! `descall://` links opened from Windows (browser, chat, shortcut). The installer registers
//! the scheme (tauri.conf.json plugins.deep-link.desktop.schemes), so Windows starts
//! `Descall.exe "descall://dm/ayse"`: a cold start carries it in argv, a second launch while
//! Descall runs hands its argv to the single-instance callback. The shell only picks the URL
//! out of argv; the page resolves it (frontend/src/lib/deepLinks.js, the same rules as iOS and
//! Android) and routes in-app.
//!
//! Descall Dev (crate::channel) registers `descall-dev://` instead, so it never takes the
//! production app's links: it accepts only its own scheme and hands the page the same
//! `descall:` link (deepLinks.js stays one parser).

/// The scheme this build registers and accepts (`descall`, `descall-dev` for Descall Dev).
pub const SCHEME: &str = crate::channel::CURRENT.scheme;
/// The scheme of every link the page gets (deepLinks.js).
pub const PAGE_SCHEME: &str = "descall";
/// Longer links are not ours (deepLinks.js paths are short; invite codes are 6-32 chars).
pub const MAX_LEN: usize = 2048;

/// The first link of this build's scheme in argv (argv[0], the exe, is skipped). None when
/// there is none or it is malformed (control characters, too long). `descall://app/<path>` is
/// a link too: deepLinks.js reads the `app` host as an alias of the app root.
pub fn from_args<S: AsRef<str>>(argv: &[S]) -> Option<String> {
    argv.iter().skip(1).map(|a| a.as_ref().trim()).find_map(accept)
}

/// A single candidate: this build's scheme (any case), sane length, printable.
pub fn accept(raw: &str) -> Option<String> {
    accept_for(SCHEME, raw)
}

/// [`accept`] for a given registered scheme; the result always reads `descall:<rest>`.
pub fn accept_for(scheme: &str, raw: &str) -> Option<String> {
    let raw = raw.trim().trim_matches('"');
    if raw.len() <= scheme.len() + 1 || raw.len() > MAX_LEN {
        return None;
    }
    let head = raw.get(..scheme.len() + 1)?;
    let rest = &raw[scheme.len() + 1..];
    if !head.eq_ignore_ascii_case(&format!("{scheme}:")) {
        return None;
    }
    if raw.chars().any(|c| c.is_control()) {
        return None;
    }
    Some(format!("{PAGE_SCHEME}:{rest}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    const EXE: &str = r"C:\Users\D\AppData\Local\Descall\Descall.exe";

    /// `l("dm/ayse")` = this build's link (`descall://dm/ayse`, `descall-dev://dm/ayse` in Dev).
    fn l(rest: &str) -> String {
        format!("{SCHEME}://{rest}")
    }

    #[test]
    fn picks_the_link_out_of_argv() {
        assert_eq!(from_args(&[EXE, &l("dm/ayse")]).as_deref(), Some("descall://dm/ayse"));
        assert_eq!(from_args(&[EXE, "--autostart", &l("invite/AbC123").to_uppercase().replace("ABC123", "AbC123")]).as_deref(), Some("descall://INVITE/AbC123"));
        assert_eq!(from_args(&[EXE, &format!("\"{}\"", l("server/1/2"))]).as_deref(), Some("descall://server/1/2"));
        assert_eq!(from_args(&[EXE, &format!("{SCHEME}:whats-new")]).as_deref(), Some("descall:whats-new"));
    }

    #[test]
    fn ignores_everything_else() {
        assert_eq!(from_args(&[EXE]), None);
        assert_eq!(from_args(&[l("dm/x").as_str()]), None, "argv[0] is the exe");
        assert_eq!(from_args(&[EXE, "--hidden", "-Embedding", "--migrated", "--migration-id", "m-1"]), None);
        assert_eq!(from_args(&[EXE, "https://descall.com/dm/x"]), None);
        assert_eq!(from_args(&[EXE, &format!("{SCHEME}:")]), None);
        assert_eq!(from_args(&[EXE, &format!("{SCHEME}x://dm/x")]), None);
        assert_eq!(from_args(&[EXE, &l("dm/x\u{0}y")]), None);
        assert_eq!(from_args(&[EXE, &l(&format!("dm/{}", "a".repeat(MAX_LEN)))]), None);
        assert_eq!(from_args(&[EXE, &format!("{}://APP/settings", SCHEME.to_uppercase())]).as_deref(), Some("descall://APP/settings"), "deepLinks.js resolves the app host");
        assert_eq!(from_args(&[EXE, "çağrı://dm/x"]), None, "multi-byte prefix does not panic");
    }

    /// Production takes only descall:, Descall Dev only descall-dev:, and the page gets the
    /// same descall: link from both.
    #[test]
    fn each_channel_takes_its_own_scheme() {
        use crate::channel::{DEV, PRODUCTION};
        assert_eq!(accept_for(PRODUCTION.scheme, "descall://dm/ayse").as_deref(), Some("descall://dm/ayse"));
        assert_eq!(accept_for(PRODUCTION.scheme, "descall-dev://dm/ayse"), None);
        assert_eq!(accept_for(DEV.scheme, "descall-dev://dm/ayse").as_deref(), Some("descall://dm/ayse"));
        assert_eq!(accept_for(DEV.scheme, "DESCALL-DEV://invite/AbC123").as_deref(), Some("descall://invite/AbC123"));
        assert_eq!(accept_for(DEV.scheme, "descall://dm/ayse"), None, "Dev never takes a production link");
        assert_eq!(accept_for(DEV.scheme, "descall-dev:"), None);
        assert_eq!(accept_for(DEV.scheme, "descall-dev://dm/x\u{7}"), None);
        assert_eq!(SCHEME, crate::channel::CURRENT.scheme);
    }
}
