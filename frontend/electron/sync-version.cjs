#!/usr/bin/env node
/**
 * Write the same semver to all Descall package manifests (Electron + web app).
 * Usage: node sync-version.cjs 2.4.0
 */
const fs = require("fs");
const path = require("path");

const version = process.argv[2];
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  // Exactly three numbers: iOS CFBundleShortVersionString, Cargo / Tauri semver, electron-updater,
  // whatsNew notes and the Tauri update endpoint all refuse a fourth part (5.0.0.0) or a suffix.
  console.error("Usage: node sync-version.cjs <X.Y.Z>   e.g. 2.4.0 (exactly three numbers, no 4th part)");
  process.exit(1);
}

const targets = [
  path.join(__dirname, "package.json"),
  path.join(__dirname, "..", "package.json"),
  path.join(__dirname, "..", "..", "package.json"),
];

for (const file of targets) {
  if (!fs.existsSync(file)) continue;
  const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
  if (pkg.version === version) {
    console.log(`[sync-version] skip ${file} (already ${version})`);
    continue;
  }
  pkg.version = version;
  fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + "\n", "utf8");
  console.log(`[sync-version] ${file} → ${version}`);
}

// iOS (Capacitor) marketing version shown on the App Store.
const pbxproj = path.join(__dirname, "..", "ios", "App", "App.xcodeproj", "project.pbxproj");
if (fs.existsSync(pbxproj)) {
  const src = fs.readFileSync(pbxproj, "utf8");
  const next = src.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`);
  if (next !== src) {
    fs.writeFileSync(pbxproj, next, "utf8");
    console.log(`[sync-version] ${pbxproj} MARKETING_VERSION → ${version}`);
  }
}

// Rust desktop app (Tauri): tauri-release.yml refuses a release whose tauri.conf.json, app
// Cargo.toml or descall-setup Cargo.toml (and Cargo.lock) disagree with the requested version.
const desktop = path.join(__dirname, "..", "..", "desktop");
const rewrite = (file, fn) => {
  let src;
  try {
    src = fs.readFileSync(file, "utf8");
  } catch (err) {
    if (err && err.code === "ENOENT") return; // no desktop/ tree in this checkout
    throw err;
  }
  const next = fn(src);
  if (next !== src) {
    fs.writeFileSync(file, next, "utf8");
    console.log(`[sync-version] ${file} → ${version}`);
  }
};
rewrite(path.join(desktop, "app", "src-tauri", "tauri.conf.json"), (s) => s.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`));
for (const crate of [path.join(desktop, "app", "src-tauri", "Cargo.toml"), path.join(desktop, "crates", "descall-setup", "Cargo.toml")]) {
  rewrite(crate, (s) => s.replace(/^(version\s*=\s*")[^"]+(")/m, `$1${version}$2`));
}
rewrite(path.join(desktop, "Cargo.lock"), (s) =>
  s.replace(/(name = "(?:descall-desktop|descall-setup)"\nversion = ")[^"]+(")/g, `$1${version}$2`)
);
