# Sürüm & merge iş akışı (standing rule)

> Owner kuralı (Ekim 2026). Her **anlamlı** değişiklik uçtan uca bitirilir: **branch → PR → CI yeşil → squash-merge main → sürüm**. App Store'a inceleme gönderimi yalnızca owner açıkça isteyince yapılır.
>
> **Masaüstü önce Descall Dev'e (owner kuralı, Aralık 2026, `docs/desktop/dev-channel.md`):** her masaüstü sürümü önce **Descall Dev** test uygulamasına çıkar (`tauri-release.yml` `channel=dev`). Production masaüstü (Rust/Tauri production + Electron köprüsü `release.yml`) **yalnızca owner "yayınla" deyince**, Dev'in çıkardığı aynı commit'ten çıkar (`desktop/tools/publish/promote.sh X.Y.Z`). iOS TestFlight, Android ve web / backend eskisi gibi devam eder; Dev kanalı onlara dokunmaz.

## 0. Kapsam — ne release gerektirir?
- **Release gerekir:** kullanıcıya giden kod/UI/davranış değişikliği (frontend, backend, electron, iOS, android).
- **Release GEREKMEZ (ama yine merge edilir):** sadece döküman, test, CI/altyapı, yorum. Bunlar PR + merge ile main'e girer, tag çıkmaz.

## 1. Branch'te bitir
- Oturumun feature branch'inde geliştir (ör. `claude/...`).
- Repro + doğrulama (selftest / görsel kanıt). İlgili `AGENTS.md` bölümünü oku, o özelliğin selftest'lerini çalıştır.
- Commit mesajı + atıf satırları session reminder'daki gibi.

## 2. Semver kararı
| Bump | Ne zaman | Örnek |
|------|----------|-------|
| **patch** | bug fix, küçük UI | `3.0.1 → 3.0.2` |
| **minor** | yeni özellik | `3.0.1 → 3.1.0` |
| **major** | kırıcı değişiklik | `3.0.1 → 4.0.0` |

## 3. Sürüm bump
```bash
node frontend/electron/sync-version.cjs <version>   # root + frontend + electron package.json + iOS MARKETING_VERSION
```
Sonra `frontend/package-lock.json` içindeki **yalnızca 2 kendi-versiyon alanını** elle güncelle (satır ~3 `"version"` ve satır ~9 `packages[""].version`) — dependency versiyonlarına dokunma.

Fallback installer URL'leri sabit `Descall-Setup.exe` (versiyonsuz) olduğu için release başına düzenleme gerekmez.

## 4. PR aç + squash-merge
- Feature branch'i push et, `main`'e PR aç.
- **CI yeşil** olunca `squash` ile merge et. Kırmızıyken asla merge etme; önce düzelt.
- PR açıklaması: Türkçe, değişiklik + doğrulama.

## 5. Release'i tetikle

### 5a. Masaüstü → önce Descall Dev
```bash
gh workflow run tauri-release.yml --ref main -f channel=dev -f version=X.Y.Z
```
`desktop-dev-vX.Y.Z` + `desktop-dev-latest` (Windows + Mac; Mac düşse de Windows çıkar). Production'a, `desktop-latest`'e, `vX.Y.Z`'ye, `releases/latest`'e dokunmaz. Owner'a raporda "Descall Dev'de" de; "yayınlandı" deme.

### 5b. Owner "yayınla" deyince → production masaüstü
```bash
desktop/tools/publish/promote.sh X.Y.Z
```
= `tauri-release.yml channel=production` + `release.yml` (Electron köprüsü), ikisi de `--ref desktop-dev-vX.Y.Z` (Dev'in build ettiği commit; başka commit'i preflight reddeder). Bu adımdan önce `release.yml`'i ayrıca çalıştırma.

### 5c. iOS TestFlight, Android, web / backend (değişmedi)

İki yol var:

**A. Cloud oturumu (tag push edilemez — tercih edilen):** `ios-testflight.yml` (ve `android-build.yml`) `workflow_dispatch` ile, tag'siz, `ref: main` ile tetiklenir. Sürüm boş bırakılırsa `frontend/package.json`'dan okunur. `release.yml` (Electron, `vX.Y.Z` tag'ini built commit'te kendisi oluşturur) artık 5b'nin parçası: owner "yayınla" demeden çalıştırma.

**B. Yerel (tag push yetkisi olan ortam):**
```bash
git fetch origin main && git checkout main && git pull --ff-only origin main
git tag vX.Y.Z && git push origin vX.Y.Z
```
- Tag push (B) `release.yml`'i de tetikler: bu yüzden B yolunu yalnızca production masaüstü ile birlikte ("yayınla") kullan.
- Workflow'lar:
  - `.github/workflows/release.yml` → Windows `Descall-Setup-X.Y.Z.exe` + blockmap + `latest.yml` (electron-updater, Rust uygulamasına geçiş köprüsü). Yalnızca production.
  - `.github/workflows/ios-testflight.yml` → Capacitor iOS build, ASC API key ile imza, **TestFlight**'a yükleme. `CFBundleShortVersionString = frontend/package.json`, `CFBundleVersion = UTC YYYYMMDD.HHMM` (her build daha yüksek).
- **CI yeşil olana kadar** sürümü "çıktı" diye raporlama.

## 6. Release notları (Türkçe, zorunlu)
GitHub release notlarında **ve** owner raporunda ayrıntılı kontrol listesi. Her değişiklik için: **ne**, **nerede**, **hangi platform** (Electron / web / iOS / Android), **adımlar**, **beklenen sonuç**.

## 7. App Store (owner-gated)
- Tag zaten TestFlight'a build gönderir — iç test otomatik.
- Apple'a **inceleme gönderimi** owner onayı ister. Owner "App Store'a gönder" dediğinde:
  1. `appstore-metadata.yml` `mode=verify` (read-only rapor).
  2. `mode=apply` (listing + build iliştir, submit etmez).
  3. `mode=submit` (verify temizse inceleme gönderir).
  4. Gerekirse `mode=release-auto` (owner tam build numarasını onaylayınca).
- App Privacy etiketleri ASC web UI'da owner tarafından; `appstore/metadata.json`, `age-rating.json`, `review-notes.txt`, screenshots commit'li kaynaktır (sürüm bump gerektirmez).

## Kırmızı çizgiler
- CI kırmızıyken merge/tag yok. Testi geçmek için test silme/devre dışı bırakma yok.
- Owner açıkça istemeden App Store'a submit yok.
- Download sayfasında yalnızca Windows + Android APK; macOS/Linux listelenmez.
- Desktop build'leri her zaman production API (`https://des-call.onrender.com`); Descall Dev de aynı sunucu ve hesapları kullanır.
- Owner "yayınla" demeden production masaüstü (`tauri-release.yml channel=production`, `release.yml`) yok. Android her sürümde hemen çıkar: `vX.Y.Z` yoksa APK kendi `android-vX.Y.Z` release'ine (`--latest=false`, `releases/latest` ve Electron güncelleyicisi kımıldamaz) eklenir (`docs/desktop/dev-channel.md`).
