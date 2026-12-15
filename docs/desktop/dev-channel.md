# Descall Dev (masaüstü test kanalı)

## Kısa özet (owner için)

- **Descall Dev**, Discord Canary gibi ayrı bir masaüstü uygulamasıdır. Windows ve Mac onu
  Descall'dan **farklı bir uygulama** olarak görür: ayrı ad ("Descall Dev"), ayrı turuncu
  ikon, ayrı kurulum klasörü, ayrı Başlat menüsü kısayolu, ayrı "Uygulamalar ve özellikler"
  satırı, ayrı görev çubuğu simgesi, ayrı bildirim kimliği, ayrı veri klasörü. İkisi aynı
  anda kurulu ve açık olabilir; biri diğerini güncellemez, silmez, açmaz.
- Başlık çubuğunda logonun yanında küçük turuncu **DEV** etiketi var; pencere başlığı
  "Descall Dev".
- **Aynı sunucu, aynı hesaplar.** Dev'de giriş yaptığın hesap gerçek hesabın; mesajlar,
  sunucular, DesCoin aynı. Sadece masaüstü uygulamasının kodu daha yeni olabilir.
- **Her yeni masaüstü sürümü önce Descall Dev'e gider.** Gerçek Descall (production) sen
  "**yayınla**" deyince güncellenir ve o zaman Dev'deki **aynı build** (aynı commit)
  production'a çıkar.
- iPhone (TestFlight), Android ve web / sunucu bu kanaldan etkilenmez: eskisi gibi çıkar.
- Descall Dev'i indirmek: `https://github.com/DemirSarpKurtlar/Descall/releases/download/desktop-dev-latest/Descall-Dev-Setup.exe`
  (Mac: aynı yerde `Descall-Dev-macOS.dmg`, yalnızca imzalı + notarize build varsa). İndirme
  sayfasında görünmez; `/api/app/latest-release` cevabında `devWindowsDownloadUrl` /
  `devMacDownloadUrl` olarak durur.

### Senin yapacakların

1. İlk Dev sürümü çıkınca `Descall-Dev-Setup.exe`'yi kur, giriş yap, normal kullan.
2. Sorun yoksa "yayınla" de. O sürüm production'a (Descall + Electron köprüsü) çıkar.
3. Yeni bir anahtar / sertifika gerekmez: Dev aynı güncelleme imza anahtarını
   (`TAURI_SIGNING_PRIVATE_KEY`), aynı Authenticode sertifikasını (`WIN_CSC_LINK`) ve aynı
   Apple Developer ID'yi kullanır. Mac'te Dev uygulaması ayrı bir bundle id
   (`com.descall.app.dev`) olduğu için notarize ayrı yapılır ama aynı ASC anahtarıyla, otomatik.

## Kimlik tablosu

Tek kaynak: `desktop/crates/descall-shell/src/channel.rs` (`PRODUCTION`, `DEV`; testler iki
seti de sabitler). Derleme anında `DESCALL_CHANNEL=dev` + `tauri.dev.conf.json` seçer.

| | Descall (production) | Descall Dev |
|---|---|---|
| Ürün adı / pencere başlığı | Descall | Descall Dev |
| identifier, AUMID, Run değeri, tek-örnek kilidi | `com.descall.app` | `com.descall.app.dev` |
| Exe | `Descall.exe` | `DescallDev.exe` |
| Ekran yakalama yardımcısı | `descall-capture-host.exe` | `descall-dev-capture-host.exe` |
| Kurulum klasörü (NSIS, kullanıcı başına) | `%LOCALAPPDATA%\Descall` | `%LOCALAPPDATA%\Descall Dev` |
| Başlat menüsü / masaüstü kısayolu | `Descall.lnk` | `Descall Dev.lnk` |
| Toast activator CLSID | `{BCF5A315-F914-4A7E-95BD-313CBE4B661B}` | `{12742E41-38FC-45F2-8504-B6A502C557A7}` |
| Veri klasörü (oturum, ayarlar, WebView2) | `%APPDATA%` / `%LOCALAPPDATA%` altında `com.descall.app` | aynı yerlerde `com.descall.app.dev` |
| Log (Windows / Mac) | `%LOCALAPPDATA%\com.descall.app\logs`, `~/Library/Logs/com.descall.app` | `%LOCALAPPDATA%\com.descall.app.dev\logs`, `~/Library/Logs/com.descall.app.dev` |
| Pencere durumu, rollback klasörü, update-blocked | veri klasörü içinde | Dev veri klasörü içinde |
| Keychain servisi (Mac) | `com.descall.app.secure` | `com.descall.app.dev.secure` |
| Derin bağlantı şeması | `descall://` | `descall-dev://` (sayfaya `descall:` olarak iletilir; `descall://`'i asla almaz) |
| İkon | `icons/icon.*` | `icons/dev/icon.*` (`desktop/tools/icons/make_dev_icons.py`) |
| Güncelleme uç noktası 1 | `https://api.descall.com/api/desktop/tauri/{target}/{arch}/{v}` | `https://api.descall.com/api/desktop/tauri-dev/{target}/{arch}/{v}` |
| Güncelleme uç noktası 2 (GitHub) | `desktop-latest/latest.json` | `desktop-dev-latest/latest.json` |
| Sürüm etiketi | `desktop-vX.Y.Z` | `desktop-dev-vX.Y.Z` |
| Kanal (sabit URL'ler) | `desktop-latest` | `desktop-dev-latest` |
| Sabit indirme adları | `Descall-Desktop-Setup.exe`, `Descall-macOS.dmg` (+ `vX.Y.Z/Descall-Setup.exe` takası) | `Descall-Dev-Setup.exe`, `Descall-Dev-macOS.dmg` |
| Electron'dan geçiş (migrator, oturum içe aktarma) | var | **yok** |
| DescallSetup.exe + manifest | var | **yok** |
| Başlık çubuğu | normal | turuncu **DEV** etiketi (`html.channel-dev`, `electronAPI.channel === "dev"`) |

Sunucu, hesaplar, API kökü, CSP, sürüm numarası: ikisinde aynı.

## Nasıl çalışıyor

- **Derleme:** `DESCALL_CHANNEL=dev` `descall_shell::channel::CURRENT`'ı `DEV` yapar (const;
  bilinmeyen değer derlemeyi durdurur). `build.rs` `tauri.dev.conf.json`'ı `tauri.conf.json`
  üstüne birleştirir (tauri-build ve `generate_context!` için); kanal ile config uyuşmazsa
  (Dev identifier'ı olmadan `DESCALL_CHANNEL=dev`, ya da tersi) derleme durur. `main.rs`
  `channel_checked` açılışta tekrar karşılaştırır. Mac'te bundler klasördeki `Info.plist`'i
  her zaman birleştirdiği için Dev build'inde `Info.dev.plist` onun üstüne kopyalanır.
- **NSIS:** `nsis/hooks.nsh` `${PRODUCTNAME}` ile dallanır: AUMID, toast CLSID, yakalama
  yardımcısı adı; kısayol `${PRODUCTNAME}.lnk`, toast LocalServer32 `${MAINBINARYNAME}.exe`.
- **Sayfa:** shim (`desktop/app/shim/electron-api-shim.js`) boot bloğundaki `channel`'ı
  `electronAPI.channel` (enumerable değil) ve `html.channel-dev` olarak verir;
  `src/lib/desktopShell.js` `desktopChannel()` yalnızca Tauri'de `"dev"` der; `TitleBar.jsx`
  DEV etiketini çizer (`styles/window-bar.css` `.titlebar-channel`).
- **Güncelleme:** `routes/desktopTauriUpdates.js` `.dev` = `/api/desktop/tauri-dev`
  (`lib/desktopTauriUpdates.js` `CHANNELS.dev`: `desktop-dev-latest`, `desktop-dev-v` etiketi,
  `DESKTOP_TAURI_DEV_LATEST_JSON_URL` ile değiştirilebilir). Her kanal yalnızca kendi
  etiketinin dosyalarını sunar: Dev build'i production uygulamalarına, production build'i Dev
  feed'inden asla gitmez. 204 / 503 / önbellek kuralları aynı.
- **İndirme bağlantıları:** `routes/appRelease.js` `devWindowsDownloadUrl` (her zaman dolu,
  GitHub cevap vermezse sabit `Descall-Dev-Setup.exe`), `devMacDownloadUrl` (yalnızca
  notarize Dev dmg); public Mac butonu bir `Descall-Dev-*` dosyasını asla seçmez.

## Sürüm çıkarma

Masaüstü sürüm numarası aynı kurallarla yükseltilir (`tauri.conf.json`, app ve
`descall-setup` `Cargo.toml`; tauri-release.yml preflight kontrol eder).

**1. Descall Dev'e (her masaüstü sürümü):**

```bash
gh workflow run tauri-release.yml --ref main -f channel=dev -f version=X.Y.Z
```

`channel` varsayılanı `dev`. Çıktı: `desktop-dev-vX.Y.Z` prerelease (Windows NSIS setup +
updater imzası, Mac dmg + updater arşivi, `latest.json`), `desktop-dev-latest` taşınır
(`latest.json`, `Descall-Dev-Setup.exe`, `Descall-Dev-macOS.dmg`). Mac job'ı düşerse Windows
yine yayınlanır. Dev çalışması `desktop-latest`, `desktop-vX.Y.Z`, `vX.Y.Z` ve
`releases/latest`'e **dokunmaz**; migrator / DescallSetup üretmez.

**2. Production'a (owner "yayınla" deyince):**

```bash
desktop/tools/publish/promote.sh X.Y.Z            # --dry-run: sadece göster; --no-electron: release.yml'i atla
```

Script `desktop-dev-vX.Y.Z` yayınlanmış mı, `desktop-vX.Y.Z` yok mu bakar, sonra iki
workflow'u **Dev etiketi üzerinde** başlatır (aynı commit):

```bash
gh workflow run tauri-release.yml --ref desktop-dev-vX.Y.Z -f channel=production -f version=X.Y.Z
gh workflow run release.yml       --ref desktop-dev-vX.Y.Z -f version=X.Y.Z
```

`tauri-release.yml` production preflight'ı `desktop-dev-vX.Y.Z` başka bir commit'teyse
durur (etiket yoksa uyarı verir: Dev'den geçmemiş bir production). `release.yml` (Electron
köprüsü: `latest.yml`, `vX.Y.Z`) yalnızca production ile birlikte çalışır.

**Android her sürümde hemen çıkar:** `android-build.yml` `release-apk` adımı, `vX.Y.Z` varsa
APK'yı oraya ekler (eskisi gibi); yoksa (masaüstü production henüz "yayınla" beklerken)
kendi release'ini açar: `android-vX.Y.Z` (taslak değil, prerelease değil, `--latest=false`) ve
`Descall-APK-vX.Y.Z.apk`'yı oraya koyar. `releases/latest` (indirme sayfasının sürümü,
Electron güncelleyicisi `releases/latest/download/`) hiç kımıldamaz; Tauri feed'leri yalnızca
`desktop-v` / `desktop-dev-v` etiketlerini okur; `/api/app/latest-release` Windows / Mac
seçimi `releases/latest` ve masaüstü kanallarından gelir; `promote.sh` ve production
preflight yalnızca `desktop-dev-v` / `desktop-v` / `v` etiketlerine bakar. İndirme
sayfasının Android bağlantısı (`newestApk`) `v*` ve `android-v*` release'lerinin en yeni
sürümünü seçer. Bir `v*` tag push'unda adım eskisi gibi `release.yml`'in açacağı `vX.Y.Z`'yi
bekler.

## Testler

- `cargo test -p descall-shell` (channel: iki kimlik sabit, hiçbir şey paylaşılmıyor,
  configler, plistler, NSIS dalları, release workflow adları), `DESCALL_CHANNEL=dev cargo test -p descall-shell -p descall-capture`
- `cargo clippy --workspace --tests --target x86_64-pc-windows-gnu` iki kanalda (tauri-build.yml Linux job'ı)
- `node desktop/app/shim/electron-api-shim.test.mjs`, `shell-notif.test.mjs` (kanal, AUMID, CLSID)
- `node frontend/backend/test/desktopTauriUpdates.integration.test.cjs` (Dev feed, çapraz ret, mount)
- `node frontend/backend/routes/appRelease.selftest.cjs` (Dev indirme bağlantıları)
- `node frontend/src/lib/desktopShell.selftest.mjs`, `node frontend/src/styles/windowBar.selftest.mjs` (DEV etiketi)
- `python3 -m unittest discover -s desktop/tools/publish` (`check-app-dir --channel dev`)
- Dev ikonları: `python3 desktop/tools/icons/make_dev_icons.py --check`
