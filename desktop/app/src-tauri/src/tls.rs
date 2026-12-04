//! One rustls crypto provider for the whole process.
//!
//! reqwest 0.13 is built with `rustls-no-provider` (here and in tauri-plugin-updater), so
//! `ClientBuilder::build()` PANICS ("No rustls crypto provider is configured") when no process
//! default is installed; it never falls back on its own. Every call site used to install ring
//! itself right before building, and the one that did not (the Descall+ gate, premium/mod.rs)
//! took the app down on a tokio worker (4.2.3 / 4.2.4 crash reports). `main()` now installs
//! the provider before anything else runs, and every client in this crate is built through
//! [`client_builder`], which installs it again if needed (tests, a future early caller).

/// Installs rustls' ring provider as the process default. Idempotent and race-safe: a second
/// install (or one that lost a race with another thread) returns an error that is ignored,
/// because some provider is then in place, which is all reqwest needs.
pub fn install_crypto_provider() {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
}

/// The only way this crate builds an HTTP client: the provider is in place first.
pub fn client_builder() -> reqwest::ClientBuilder {
    install_crypto_provider();
    reqwest::Client::builder()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_is_idempotent_and_leaves_a_provider() {
        install_crypto_provider();
        install_crypto_provider();
        assert!(rustls::crypto::CryptoProvider::get_default().is_some());
    }

    /// The crash path: building a reqwest client (as premium's gate check does) must not panic.
    #[test]
    fn client_builds_without_panicking() {
        let built = std::panic::catch_unwind(|| client_builder().timeout(std::time::Duration::from_secs(1)).build());
        assert!(matches!(built, Ok(Ok(_))), "client_builder().build() must succeed");
    }

    /// Guard: no client may be built around client_builder (the 4.2.4 panic was one such site),
    /// and main() installs the provider before the Tauri builder (the updater plugin builds its
    /// own clients).
    #[test]
    fn every_client_goes_through_client_builder() {
        let sources: &[(&str, &str)] = &[
            ("errors.rs", include_str!("errors.rs")),
            ("migration.rs", include_str!("migration.rs")),
            ("premium/mod.rs", include_str!("premium/mod.rs")),
            ("commands/system.rs", include_str!("commands/system.rs")),
            ("main.rs", include_str!("main.rs")),
        ];
        for (name, src) in sources {
            for banned in ["reqwest::Client::builder(", "reqwest::Client::new(", "reqwest::ClientBuilder::new(", "reqwest::get("] {
                assert!(!src.contains(banned), "{name} builds a client with {banned}; use crate::tls::client_builder()");
            }
        }
        let main = include_str!("main.rs");
        let main_fn = &main[main.find("fn main()").unwrap()..];
        let install = main_fn.find("tls::install_crypto_provider()").expect("main() installs the crypto provider");
        assert!(install < main_fn.find("tauri::Builder::default()").unwrap(), "before the Tauri builder and its plugins");
    }
}
