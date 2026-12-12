# Descall for macOS (Tauri)

The Mac app is the same Rust / Tauri 2 shell as the Windows app (`desktop/app/src-tauri`), built
as one **universal** binary (Apple Silicon `arm64` + Intel `x86_64`) and shipped as a `.dmg`.
It loads the same `frontend/dist` (built with `ELECTRON_BUILD=1`) in WKWebView. Electron is not
used on the Mac at all.

Minimum system: **macOS 14 (Sonoma)** (`tauri.macos.conf.json`, `descall_shell::macos::MIN_MACOS`).
Reason: a Descall+ extra-account window needs its own WebKit data store
(`WKWebsiteDataStore(forIdentifier:)`, macOS 14+). On 12 / 13 WebKit would give it the main
window's store and the second account would sign the first one out.

## What differs from Windows

| Area | macOS behaviour | Where |
|---|---|---|
| App origin | `tauri://localhost` (WKWebView serves custom schemes as `<scheme>://localhost`; `use_https_scheme` is Windows only). Trusted by the navigation guard and allowed by the backend CORS list. | `descall_shell::trust` (`APP_ORIGIN_CUSTOM`, `is_app_url_on`), `frontend/backend/lib/corsOrigins.js` |
| Platform flag | `electronAPI.platform === "darwin"`; the page gets `html.platform-darwin` (shim and `TitleBar.jsx`). | `descall_shell::macos::current_platform`, `desktop/app/shim/electron-api-shim.js` |
| Title bar | Native traffic lights drawn over the page's 40 px bar (`TitleBarStyle::Overlay`, hidden title, buttons centred at 14,13). The page hides its own minimize / maximize / close and leaves 78 px free on the left. | `platform.rs` `MacTitleBar`, `styles/window-bar.css` (`html.platform-darwin`) |
| Menu bar | Descall (About, Settings Cmd+, , Services, Hide Cmd+H, Hide Others, Show All, Quit Cmd+Q), Edit (Undo, Redo, Cut, Copy, Paste, Select All), View (Enter Full Screen), Window (Minimize, Zoom, Close Cmd+W, Show Descall). Labels in all 7 languages (`macMenu.*` in `frontend/electron/i18n/*.json`), rebuilt when the UI language changes. Quit goes through the tray Quit path (pages unload, a staged update asks during a call). | `app_menu.rs`, `descall_shell::macos` |
| Menu bar icon | Template image of the Descall mark (`icons/tray-template.png`), tinted by the system; a click opens the menu (Open Descall, Descall+ items, Quit). No "Start with Windows" item, no unread dot on the icon. | `tray.rs` |
| Unread badge | Dock icon badge (same text as the Windows overlay: 1-9, then 9+). | `taskbar.rs` |
| Close / Dock | Cmd+W or the red button hides the window, the app keeps running (like the Windows tray); a click on the Dock icon brings it back (`RunEvent::Reopen`). | `main.rs` |
| `descall://` links | Registered from `Info.plist` (`CFBundleURLTypes`), delivered by the deep-link plugin's open-URL events into the same `deep_link_take` path. | `main.rs`, `Info.plist` |
| Session token | Login Keychain, generic password, service `com.descall.app.secure` (Windows: DPAPI files). | `secure_store.rs` |
| Logs | `~/Library/Logs/com.descall.app/main.log`. | `logging.rs` |
| Microphone / camera | `NSMicrophoneUsageDescription` / `NSCameraUsageDescription` in `Info.plist`, hardened-runtime entitlements `device.audio-input` / `device.camera`. macOS asks once, on the first call. | `Info.plist`, `macos/Entitlements.plist` |

### Windows-only features (off on macOS, by design)

These are `cfg(windows)` in the code and have a no-op on macOS: taskbar jump list, Snap layouts
flyout, native window occlusion switch, full-screen game probe (`fullscreen_app_in_front` answers
"no"), DescallSetup.exe / the migrator / the update rollback watcher (`--descall-update-watch`),
the capture host (`descall-capture-host.exe`) and the native screen picker, WebView2 memory targets,
Windows Hello passkeys (`webauthn.dll`), login auto-start (Run key) and the process scan for game
activity. Known gaps on the Mac today (follow-ups, not regressions):

- **Screen share**: the native capture path (capture host, source picker) is Windows-only. On the
  Mac only what WKWebView's own `getDisplayMedia` offers is left; not verified on a real Mac yet.
  A ScreenCaptureKit helper is the follow-up.
- **Passkeys**: no native passkey bridge yet (sign-in with password / Google / e-mail code works).
- **Start at login** and **game activity** detection: not offered.
- Descall+ hotkeys use the Windows key names (Ctrl, not Cmd).

## Builds and CI

- `.github/workflows/tauri-build.yml` job **macos** (every PR touching `desktop/**`): web build,
  `cargo test -p descall-shell`, `tauri build --target universal-apple-darwin --bundles app,dmg`
  (ad-hoc signed), checks `lipo` (arm64 + x86_64), `codesign --verify`, the Info.plist keys
  (microphone, camera, minimum macOS, `descall://`), then the **packaged boot smoke**: the app is
  started with `--descall-smoke-boot` and exits 0 only when React mounted, the page painted, the
  splash is gone, the inline boot scripts ran and no inline script was blocked by the CSP
  (`descall_shell::smoke`, glue `smoke.rs`; verdict also in `DESCALL_SMOKE_RESULT`). While the
  smoke holds the window (`DESCALL_SMOKE_HOLD_MS`) the job takes a `screencapture` screenshot.
  The artifact `descall-desktop-macos-unsigned-<sha>` has the `...-UNSIGNED.dmg`, the screenshot,
  the verdict and `main.log`.
- `.github/workflows/tauri-release.yml` job **macos**: same build, signed and notarized when the
  secrets below exist, then the same smoke. Assets on the `desktop-vX.Y.Z` prerelease:
  - notarized: `Descall-Desktop-X.Y.Z-macos-universal.dmg`, and with the updater key
    `...-macos-universal.app.tar.gz` + `.sig` (added to `latest.json` as `darwin-aarch64` and
    `darwin-x86_64` by `desktop_release.py latest-json-add`); `promote` also uploads
    `Descall-macOS.dmg` to the `desktop-latest` channel;
  - not notarized: `Descall-Desktop-X.Y.Z-macos-universal-UNSIGNED.dmg` only. Never on the
    download page, never in `latest.json`, never on the channel. A failed Mac job does not hold
    the Windows release back (the summary says the Mac files are missing).
- Download page: `/api/app/latest-release` returns `macDownloadUrl` (a non-UNSIGNED `.dmg` of the
  Electron release, else `Descall-macOS.dmg` of the `desktop-latest` channel, else `null`). The
  marketing `/download` page and the in-app download page show the macOS option ("Apple Silicon
  and Intel") only when it is set.
- Updater feed: `/api/desktop/tauri/darwin/{aarch64|x86_64}/<version>` answers 204 while a
  release has no Mac entry (`frontend/backend/lib/desktopTauriUpdates.js`).

Local checks without a Mac: `cargo test -p descall-shell`,
`cargo check -p descall-desktop --target aarch64-apple-darwin` (and `x86_64-apple-darwin`; from
Linux this needs a C compiler wrapper for the few `cc` build scripts, the Rust code type-checks).

## Signing status and owner steps

Today **no Developer ID certificate exists in the repo secrets**, so every Mac build is ad-hoc
signed and labelled UNSIGNED. The App Store Connect API key the iOS workflow already uses
(`ASC_KEY_P8`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, plus `APPLE_TEAM_ID`) is enough for notarization;
only the certificate is missing.

### Sahip adımları (bir kez, yaklaşık 15 dakika)

1. Apple Developer hesabında (Account Holder rolü gerekir) **Certificates, Identifiers & Profiles
   > Certificates > +** ile **Developer ID Application** sertifikası oluştur (G2 Sub-CA).
   Bir Mac'te Anahtar Zinciri Erişimi > Sertifika Yardımcısı > "Bir Sertifika Yetkilisinden
   Sertifika İste" ile CSR üret, yükle, indirdiğin `.cer` dosyasına çift tıkla.
   (Apple Development / Apple Distribution sertifikaları olmaz: App Store dışı dağıtım için
   yalnızca "Developer ID Application" geçerlidir.)
2. Anahtar Zinciri Erişimi > Oturum Aç > Sertifikalarım: "Developer ID Application: ... (TAKIM)"
   satırını özel anahtarıyla birlikte seç, sağ tık > **Dışa Aktar** > `.p12`, güçlü bir parola ver.
   Dosyayı repo dışında tut; kimseyle, hiçbir sohbette paylaşma.
3. GitHub secret'larını ekle (Terminal, repo kökünde):

   ```sh
   base64 -i ~/Desktop/DescallDeveloperID.p12 | gh secret set APPLE_DEVELOPER_ID_P12
   gh secret set APPLE_DEVELOPER_ID_P12_PASSWORD   # parolayı sorar, ekrana yazmaz
   rm ~/Desktop/DescallDeveloperID.p12             # yedeğin parola yöneticisinde dursun
   ```

   `APPLE_TEAM_ID`, `ASC_KEY_P8`, `ASC_KEY_ID`, `ASC_ISSUER_ID` zaten var (iOS iş akışı). App Store
   Connect anahtarının rolü en az **Developer** olmalı (noter onayı için yeterli).
4. Sonraki `tauri-release.yml` çalıştırması Mac sürümünü imzalar, Apple'a noter onayına gönderir
   (`notarytool`, birkaç dakika), `.app` ve `.dmg` dosyalarına bileti zımbalar ve özet tablosunda
   "Developer ID signed + notarized" yazar. Sertifika başka bir takıma aitse ya da `.p12` parolası
   yanlışsa iş, uzun derlemeden önce açık bir hata ile durur.
5. İlk imzalı sürümden sonra bir Mac'te `.dmg` dosyasını indirip aç: uyarısız açılmalı,
   Ayarlar > Gizlilik ve Güvenlik altında bir şey onaylamak gerekmemeli.

Sertifika 5 yılda bir yenilenir; yenisinde yalnızca 2. ve 3. adımlar tekrarlanır.

## Testing an UNSIGNED build on your own Mac

Download the `...-UNSIGNED.dmg` artifact, copy Descall to Applications, then once:
`xattr -dr com.apple.quarantine /Applications/Descall.app`. Do not hand such builds to users.
