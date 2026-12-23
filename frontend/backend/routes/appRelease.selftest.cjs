// node backend/routes/appRelease.selftest.cjs
// Screenshot 77 (Nov 2026): with the GitHub API rate-limited, /api/app/latest-release served
// the fallback with no version, so the download card read a bare "Latest release". The
// fallback now takes the tag from the releases/latest redirect, which has no API limit.
"use strict";
const assert = require("node:assert/strict");
const { _test } = require("./appRelease");
const { tagFromLocation, latestTagFromRedirect, fallbackWithTag, FALLBACK_RELEASE, pickMacDmgUrl, channelMacUrl, pickTauriSetupUrl, channelWindowsUrl, pickWindowsExeUrl } = _test;

const asset = (name) => ({ name, browser_download_url: `https://github.com/x/y/releases/download/t/${name}` });
// 4.5.0: the Rust (Tauri) setup wins; never the updater signature or the zip.
assert.equal(pickTauriSetupUrl({ assets: [asset("Descall-Desktop-4.5.0-x64-setup.exe.sig"), asset("Descall-4.5.0-x64.zip")] }), null);
assert.match(pickTauriSetupUrl({ assets: [asset("Descall-Desktop-4.5.0-x64-setup.exe")] }), /Descall-Desktop-4\.5\.0-x64-setup\.exe$/);
assert.match(pickTauriSetupUrl({ assets: [asset("Descall-Desktop-4.5.0-x64-setup.exe"), asset("Descall-Desktop-Setup.exe")] }), /Descall-Desktop-Setup\.exe$/, "stable name first");
// The v-release: stable Descall-Setup.exe (the Rust setup since 4.5.0) before the versioned Electron file.
assert.match(pickWindowsExeUrl({ assets: [asset("Descall-Setup-4.5.0.exe"), asset("Descall-Setup.exe")] }), /\/Descall-Setup\.exe$/);
assert.match(pickWindowsExeUrl({ assets: [asset("Descall-Setup-4.4.0.exe")] }), /Descall-Setup-4\.4\.0\.exe$/, "older releases keep working");
const { pickAndroidApkUrl, newestApk, recentApk, rememberApk, payloadFromRelease, resetApkMemo } = _test;

// macOS: only a notarized disk image is offered; none = no Mac button (graceful).
assert.equal(pickMacDmgUrl({ assets: [asset("Descall-Setup.exe"), asset("Descall-APK-v4.4.9.apk")] }), null, "no Mac asset");
assert.equal(pickMacDmgUrl(null), null);
assert.equal(pickMacDmgUrl({ assets: [asset("Descall-Desktop-4.5.0-macos-universal-UNSIGNED.dmg")] }), null, "ad-hoc CI builds are never offered");
assert.match(pickMacDmgUrl({ assets: [asset("Descall-Desktop-4.5.0-macos-universal.dmg"), asset("Descall-macOS.dmg")] }), /\/Descall-macOS\.dmg$/, "stable name first");
assert.match(pickMacDmgUrl({ assets: [asset("Descall-Desktop-4.5.0-macos-universal.dmg")] }), /universal\.dmg$/);
assert.equal(pickMacDmgUrl({ assets: [{ name: "Descall-macOS.dmg", browser_download_url: "http://evil.example/x.dmg" }] }), null, "https only");
assert.equal(FALLBACK_RELEASE.macDownloadUrl, null);

assert.equal(tagFromLocation("https://github.com/DemirSarpKurtlar/Descall/releases/tag/v4.1.4"), "v4.1.4");
assert.equal(tagFromLocation("https://github.com/x/y/releases/tag/4.2.0-beta.1"), "4.2.0-beta.1");
assert.equal(tagFromLocation("https://github.com/x/y/releases"), null, "no tag: plain releases page");
assert.equal(tagFromLocation("https://github.com/x/y/releases/tag/%3Cscript%3E"), null, "only version tags");
assert.equal(tagFromLocation(null), null);

const fb = fallbackWithTag("v4.1.4");
assert.equal(fb.tagName, "v4.1.4");
assert.equal(fb.version, "4.1.4");
assert.equal(fb.fallback, true);
assert.equal(fb.windowsDownloadUrl, FALLBACK_RELEASE.windowsDownloadUrl, "the stable Setup link keeps working");
assert.match(fb.htmlUrl, /\/releases\/tag\/v4\.1\.4$/);
assert.equal(fallbackWithTag(null), FALLBACK_RELEASE);

(async () => {
  const seen = [];
  const fake = async (url, init) => {
    seen.push({ url, init });
    return { headers: { get: (h) => (h.toLowerCase() === "location" ? "https://github.com/DemirSarpKurtlar/Descall/releases/tag/v9.9.9" : null) } };
  };
  assert.equal(await latestTagFromRedirect(fake), "v9.9.9");
  assert.equal(seen[0].init.redirect, "manual", "reads the redirect, does not follow it");
  assert.match(seen[0].url, /\/releases\/latest$/);
  assert.equal(await latestTagFromRedirect(async () => { throw new Error("offline"); }), null, "network error: no tag, no throw");
  assert.match(await channelMacUrl(async (url) => {
    assert.match(url, /\/releases\/tags\/desktop-latest$/);
    return { ok: true, json: async () => ({ assets: [asset("Descall-macOS.dmg")] }) };
  }), /Descall-macOS\.dmg$/);
  assert.equal(await channelMacUrl(async () => ({ ok: false, status: 404 })), null, "no channel release yet");
  assert.equal(await channelMacUrl(async () => { throw new Error("offline"); }), null);
  // 4.5.0: Windows downloads are the Rust app from the desktop channel.
  assert.match(await channelWindowsUrl(async () => ({ ok: true, json: async () => ({ assets: [asset("latest.json"), asset("Descall-Desktop-Setup.exe")] }) })), /Descall-Desktop-Setup\.exe$/);
  assert.equal(await channelWindowsUrl(async () => ({ ok: false, status: 404 })), null);

  // Android (Dec 2026: androidDownloadUrl was null because no release had an APK and only the
  // latest one was read): the newest signed APK across recent releases, never debug builds.
  const rel = (tag, names, extra = {}) => ({ tag_name: tag, assets: names.map(asset), ...extra });
  assert.equal(pickAndroidApkUrl(rel("v1.0.0", ["Descall-Setup.exe"])), null);
  assert.equal(pickAndroidApkUrl(rel("v1.0.0", ["app-debug.apk"])), null, "debug APK never offered");
  assert.equal(pickAndroidApkUrl(rel("v1.0.0", ["Descall-unsigned.apk"])), null);
  assert.match(pickAndroidApkUrl(rel("v1.0.0", ["other.apk", "Descall-APK-v1.0.0.apk"])), /Descall-APK-v1\.0\.0\.apk$/, "the release workflow's name first");
  assert.equal(pickAndroidApkUrl({ assets: [{ name: "Descall-APK-v1.0.0.apk", browser_download_url: "http://x/y.apk" }] }), null, "https only");
  const list = [
    rel("v4.4.15", ["Descall-Setup-4.4.15.exe", "Descall-Setup.exe", "latest.yml"]),
    rel("v4.4.14", ["Descall-APK-v4.4.14.apk"], { prerelease: true }),
    rel("v4.4.13", ["Descall-APK-v4.4.13.apk"], { draft: true }),
    rel("v4.4.9", ["Descall-APK-v4.4.9.apk"]),
    rel("v4.4.12", ["Descall-APK-v4.4.12.apk"]),
    rel("desktop-latest", ["Descall-macOS.dmg", "x.apk"]),
  ];
  const found = newestApk(list);
  assert.equal(found.tag, "v4.4.12", "highest version with an APK, drafts / prereleases / non-version tags skipped");
  assert.match(found.url, /Descall-APK-v4\.4\.12\.apk$/);
  assert.equal(newestApk([rel("v4.4.15", ["Descall-Setup.exe"])]), null, "none anywhere: null (releases page)");
  assert.equal(newestApk(null), null);
  assert.equal((await recentApk(async (url) => {
    assert.match(url, /\/releases\?per_page=30$/);
    return { ok: true, json: async () => list };
  })).tag, "v4.4.12");
  assert.equal(await recentApk(async () => ({ ok: false, status: 403 })), null, "rate limited: null");
  assert.equal(await recentApk(async () => { throw new Error("offline"); }), null);
  // Windows / Mac picking is untouched by the Android change.
  const latest = payloadFromRelease(list[0]);
  assert.match(latest.windowsDownloadUrl, /\/Descall-Setup\.exe$/, "stable name first (the Rust setup since 4.5.0)");
  assert.equal(latest.androidDownloadUrl, null, "the latest release itself has none");
  // The rate-limited fallback keeps the last APK it saw.
  resetApkMemo();
  assert.equal(fallbackWithTag("v4.4.15").androidDownloadUrl, null);
  rememberApk(found);
  assert.match(fallbackWithTag("v4.4.15").androidDownloadUrl, /Descall-APK-v4\.4\.12\.apk$/);
  assert.match(fallbackWithTag(null).androidDownloadUrl, /Descall-APK-v4\.4\.12\.apk$/);
  assert.equal(fallbackWithTag("v4.4.15").windowsDownloadUrl, FALLBACK_RELEASE.windowsDownloadUrl);
  resetApkMemo();

  // Android ships at once on its own android-v<version> release while v<version> waits for the
  // desktop production release (android-build.yml): newest version across both tag kinds.
  const androidList = [
    rel("v4.5.8", ["Descall-Setup.exe", "Descall-APK-v4.5.8.apk"]),
    rel("android-v4.5.9", ["Descall-APK-v4.5.9.apk"]),
    rel("android-v4.5.10", ["Descall-APK-v4.5.10.apk"], { prerelease: true }),
    rel("android-v4.6.0", ["Descall-APK-v4.6.0.apk"], { draft: true }),
    rel("android-v4.5.11", ["app-debug.apk", "Descall-unsigned.apk"]),
    rel("desktop-v4.7.0", ["Descall-APK-v4.7.0.apk"]),
    rel("desktop-dev-v4.7.0", ["Descall-APK-v4.7.0.apk"]),
    rel("desktop-dev-latest", ["Descall-APK-v9.9.9.apk"]),
  ];
  assert.equal(newestApk(androidList).tag, "android-v4.5.9", "android-v counts; drafts, prereleases, unsigned and desktop tags never");
  assert.match(newestApk(androidList).url, /Descall-APK-v4\.5\.9\.apk$/);
  assert.equal(newestApk([...androidList, rel("v4.5.12", ["Descall-APK-v4.5.12.apk"])]).tag, "v4.5.12", "a newer v release wins");
  assert.equal(newestApk([{ tag_name: "android-v4.5.9", assets: [{ name: "Descall-APK-v4.5.9.apk", browser_download_url: "http://x/y.apk" }] }]), null, "https only");
  assert.equal(newestApk([rel("android-v4.5.9", ["Descall-Setup.exe", "Descall-macOS.dmg"])]), null);
  // An android-v release never feeds the desktop downloads.
  const androidRel = rel("android-v4.5.9", ["Descall-APK-v4.5.9.apk"]);
  assert.equal(pickWindowsExeUrl(androidRel), null);
  assert.equal(pickMacDmgUrl(androidRel), null);
  assert.equal(pickTauriSetupUrl(androidRel), null);

  // Descall Dev (docs/desktop/dev-channel.md): its own prerelease, never on the public page.
  const { pickDevSetupUrl, pickDevMacDmgUrl, devDownloads, DEV_WINDOWS_SETUP_URL } = _test;
  assert.match(DEV_WINDOWS_SETUP_URL, /\/releases\/download\/desktop-dev-latest\/Descall-Dev-Setup\.exe$/);
  assert.equal(FALLBACK_RELEASE.devWindowsDownloadUrl, DEV_WINDOWS_SETUP_URL);
  assert.equal(FALLBACK_RELEASE.devMacDownloadUrl, null);
  const devRel = { assets: [asset("latest.json"), asset("Descall-Dev-Desktop-4.6.0-x64-setup.exe"), asset("Descall-Dev-Setup.exe"), asset("Descall-Dev-macOS.dmg"), asset("Descall-Dev-Desktop-4.6.0-macos-universal.dmg")] };
  assert.match(pickDevSetupUrl(devRel), /\/Descall-Dev-Setup\.exe$/, "stable Dev name first");
  assert.match(pickDevSetupUrl({ assets: [asset("Descall-Dev-Desktop-4.6.0-x64-setup.exe")] }), /4\.6\.0-x64-setup\.exe$/);
  assert.equal(pickDevSetupUrl({ assets: [asset("Descall-Desktop-Setup.exe"), asset("Descall-Setup.exe")] }), null, "a production setup is never the Dev app");
  assert.match(pickDevMacDmgUrl(devRel), /\/Descall-Dev-macOS\.dmg$/);
  assert.equal(pickDevMacDmgUrl({ assets: [asset("Descall-Dev-Desktop-4.6.0-macos-universal-UNSIGNED.dmg")] }), null, "unsigned Dev dmg not offered");
  assert.equal(pickDevMacDmgUrl({ assets: [asset("Descall-macOS.dmg")] }), null, "a production dmg is never the Dev app");
  assert.equal(pickMacDmgUrl({ assets: [asset("Descall-Dev-macOS.dmg")] }), null, "a Dev dmg never reaches the public download");
  assert.match(pickMacDmgUrl({ assets: [asset("Descall-Dev-macOS.dmg"), asset("Descall-macOS.dmg")] }), /\/Descall-macOS\.dmg$/);
  assert.deepEqual(await devDownloads(async (url) => {
    assert.match(url, /\/releases\/tags\/desktop-dev-latest$/);
    return { ok: true, json: async () => devRel };
  }), { devWindowsDownloadUrl: asset("Descall-Dev-Setup.exe").browser_download_url, devMacDownloadUrl: asset("Descall-Dev-macOS.dmg").browser_download_url });
  assert.deepEqual(await devDownloads(async () => ({ ok: false, status: 404 })), { devWindowsDownloadUrl: DEV_WINDOWS_SETUP_URL, devMacDownloadUrl: null }, "no Dev release yet");
  const pub = payloadFromRelease(list[0]);
  assert.equal(pub.devWindowsDownloadUrl, DEV_WINDOWS_SETUP_URL);
  assert.notEqual(pub.windowsDownloadUrl, pub.devWindowsDownloadUrl);

  // The shown version is the desktop channel's, not the last Electron release (Dec 2026: the
  // download page said v4.7.1 while the downloads were 4.8.7).
  const { withDesktopVersion, desktopVersioned } = _test;
  const old = fallbackWithTag("v4.7.1");
  const now = withDesktopVersion(old, { version: "4.8.7", pub_date: "2026-12-20T22:18:30Z" });
  assert.equal(now.tagName, "v4.8.7");
  assert.equal(now.version, "4.8.7");
  assert.match(now.htmlUrl, /\/releases\/tag\/desktop-v4\.8\.7$/);
  assert.equal(now.publishedAt, "2026-12-20T22:18:30Z");
  assert.equal(now.windowsDownloadUrl, old.windowsDownloadUrl, "links stay as they were");
  assert.equal(withDesktopVersion(fallbackWithTag(null), { version: "4.8.7" }).tagName, "v4.8.7", "no tag at all: the channel still names it");
  assert.equal(withDesktopVersion(fallbackWithTag("v4.9.0"), { version: "4.8.7" }).tagName, "v4.9.0", "never an older version");
  for (const bad of [null, {}, { version: "x" }, { version: "4.8" }]) assert.equal(withDesktopVersion(old, bad), old);
  assert.equal((await desktopVersioned(old, { latest: async () => ({ version: "4.8.7" }) })).tagName, "v4.8.7");
  assert.equal(await desktopVersioned(old, { latest: async () => { throw new Error("down"); } }), old);
  console.log("appRelease selftest ok");
})().catch((e) => { console.error(e); process.exit(1); });
