// node src/lib/desktopRelease.selftest.mjs
// The download pages show the Mac option only for a notarized disk image the backend named
// (/api/app/latest-release macDownloadUrl, docs/desktop/macos.md); no build = no Mac option.
import assert from "node:assert/strict";
import { macDownloadFrom, DESKTOP_RELEASE_FALLBACK } from "./desktopRelease.js";

const url = "https://github.com/DemirSarpKurtlar/Descall/releases/download/desktop-latest/Descall-macOS.dmg";
assert.equal(macDownloadFrom({ macDownloadUrl: url }), url);
assert.equal(macDownloadFrom({ macDownloadUrl: `${url}?x=1` }), `${url}?x=1`);
assert.equal(macDownloadFrom({}), null, "older backend: no field");
assert.equal(macDownloadFrom(null), null);
assert.equal(macDownloadFrom({ macDownloadUrl: null }), null);
assert.equal(macDownloadFrom({ macDownloadUrl: "http://github.com/x/Descall-macOS.dmg" }), null, "https only");
assert.equal(macDownloadFrom({ macDownloadUrl: "https://github.com/x/Descall-Setup.exe" }), null, "only a disk image");
assert.equal(macDownloadFrom({ macDownloadUrl: "javascript:alert(1)//.dmg" }), null);
assert.equal(DESKTOP_RELEASE_FALLBACK.macDownloadUrl, null, "the offline fallback never shows the Mac option");
console.log("desktopRelease selftest ok");
