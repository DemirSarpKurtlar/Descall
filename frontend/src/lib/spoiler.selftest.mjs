// Spoiler (draft A "Buzlu cam"): parser parity with the backend, markdown tokens, plainText
// modes, reveal store, composer edits, media flags, previews / notifications never showing
// the hidden words. Run: node src/lib/spoiler.selftest.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import * as spo from "./spoiler.js";
import { plainText, tokenizeInline as tokenizeMessage } from "./messageMarkdown.js";

const require = createRequire(import.meta.url);
const back = require("../../backend/lib/spoiler.js");
const here = path.dirname(fileURLToPath(import.meta.url));
const rd = (rel) => readFileSync(path.join(here, rel), "utf8");

// 1. Parser: client and server agree on every case.
const CASES = [
  "İzledim! ||Jinx sonunda Vi'yi kurtarıyor|| ve ben hâlâ toparlanamadım.",
  "||a|| ve ||b||",
  "`||kod||` ve ||gizli||",
  "```\n||blok||\n```\n||dışarı||",
  "\\|\\|kaçış\\|\\| değil",
  "||  || boş çift",
  "**kalın ||içinde|| kalın**",
  "*italik ||gizli||*",
  "~~çizik ||gizli||~~",
  "||https://descall.com/x||",
  "tek | çizgi || yarım",
  "2*3*4 = ||24||",
  "||satır\nsatır||",
];
for (const c of CASES) {
  assert.deepEqual(spo.spoilerRanges(c), back.spoilerRanges(c), `ranges parity: ${c}`);
  assert.equal(spo.maskSpoilers(c), back.maskSpoilers(c), `mask parity: ${c}`);
  assert.equal(spo.hasSpoiler(c), back.hasSpoiler(c));
}
assert.equal(spo.maskSpoilers(CASES[0]), "İzledim! [spoiler] ve ben hâlâ toparlanamadım.");
assert.equal(spo.maskSpoilers("`||kod||` ve ||gizli||"), "`||kod||` ve [spoiler]", "code is never a spoiler");
assert.equal(spo.hasSpoiler("\\|\\|kaçış\\|\\| değil"), false, "escaped pipes stay text");
assert.equal(spo.hasSpoiler("||  || boş"), false, "an empty pair is not a spoiler");
assert.equal(spo.maskSpoilers("||satır\nsatır||"), "[spoiler]", "spans lines");
assert.equal(spo.withoutSpoilers("a ||b|| c"), "a   c");

// 2. Markdown tokens: spoiler with children, italic / strike, nothing nested in a spoiler.
const tok = tokenizeMessage("Bak ||**sır** ve https://a.com|| son");
const sp = tok.find((x) => x.type === "spoiler");
assert.ok(sp, "spoiler token");
assert.ok(sp.children.some((x) => x.type === "bold"), "bold inside a spoiler");
assert.ok(JSON.stringify(sp.children).includes("https://a.com"), "link stays inside the spoiler");
assert.ok(!tokenizeMessage("||a ||b|| c||").some((x) => x.type === "spoiler" && x.children.some((y) => y.type === "spoiler")), "no spoiler inside a spoiler");
assert.ok(tokenizeMessage("*eğik* ve ~~çizik~~").some((x) => x.type === "italic"));
assert.ok(tokenizeMessage("*eğik* ve ~~çizik~~").some((x) => x.type === "strike"));

// 3. plainText modes.
assert.equal(plainText("A ||b|| c"), "A [spoiler] c");
assert.equal(plainText("A ||b|| c", { mask: "[спойлер]" }), "A [спойлер] c");
assert.equal(plainText("A ||**b**|| c", { spoiler: "keep" }), "A ||b|| c");
assert.equal(plainText("A ||b|| c", { spoiler: "marks" }), `A ${"\uE012"}b${"\uE013"} c`);
assert.equal(spo.markedToMasked(plainText("A ||b|| c", { spoiler: "marks" })), "A [spoiler] c");

// 4. clipMarked never leaves hidden words open.
const marked = plainText("Kitabın sonunda ||dedektifin kendisi katil||, inanamadım.", { spoiler: "marks" });
const cut = spo.clipMarked(marked, 24);
assert.ok(cut.endsWith("\uE013…"), "a cut inside closes the part");
assert.ok(!spo.markedToMasked(cut).includes("dedektifin"));

// 5. Reveal store: per message, per session, hide again.
spo.__resetSpoilers();
const k = spo.spoilerKey("m1", 0);
assert.equal(spo.isRevealed(k), false);
spo.revealSpoiler(k);
spo.revealSpoiler(spo.spoilerKey("m1", "media"));
assert.equal(spo.isRevealed(k), true);
assert.equal(spo.hasRevealed("m1"), true);
assert.equal(spo.hasRevealed("m10"), false, "prefix is the whole id");
assert.equal(spo.hideSpoilers("m1"), true);
assert.equal(spo.isRevealed(k), false);
assert.equal(spo.isRevealed(spo.spoilerKey("m1", "media")), false, "media hides too");
assert.equal(spo.spoilerKey("", 0), "", "no scope: never remembered");

// 6. Composer: wrap, empty pair, toggle off, spaces outside.
assert.deepEqual(spo.wrapSpoiler("Bence Mel ölmedi ama", 6, 16), { value: "Bence ||Mel ölmedi|| ama", start: 8, end: 18 });
assert.deepEqual(spo.wrapSpoiler("ab", 1, 1), { value: "a||  ||b", start: 4, end: 4 });
assert.deepEqual(spo.wrapSpoiler("x ||yz|| w", 4, 6), { value: "x yz w", start: 2, end: 4 }, "inside pipes toggles off");
assert.deepEqual(spo.wrapSpoiler("x ||yz|| w", 2, 8), { value: "x yz w", start: 2, end: 4 }, "pipes selected toggles off");
assert.equal(spo.wrapSpoiler("a b c", 1, 4).value, "a ||b|| c", "spaces stay outside");
assert.deepEqual(spo.wrapMark("a b c", 2, 3, "**"), { value: "a **b** c", start: 4, end: 5 });
assert.deepEqual(spo.wrapMark("a **b** c", 4, 5, "**"), { value: "a b c", start: 2, end: 3 });

// 7. Media flags.
assert.equal(spo.isSpoilerName("SPOILER_foto.png"), true);
assert.equal(spo.isSpoilerName("spoiler_foto.png"), true);
assert.equal(spo.spoilerName("foto.png"), "SPOILER_foto.png");
assert.equal(spo.spoilerName("SPOILER_foto.png"), "SPOILER_foto.png");
assert.equal(spo.isMediaSpoiler({ mediaUrl: "u", mediaType: "image", mediaSpoiler: true }), true);
assert.equal(spo.isMediaSpoiler({ media_url: "u", media_type: "video", media_spoiler: true }), true);
assert.equal(spo.isMediaSpoiler({ mediaUrl: "u", mediaType: "image", originalName: "SPOILER_x.jpg" }), true);
assert.equal(spo.isMediaSpoiler({ mediaUrl: "u", mediaType: "voice", mediaSpoiler: true }), false, "voice notes are never blurred");
assert.equal(spo.isMediaSpoiler({ mediaUrl: "u", mediaType: "document", originalName: "SPOILER_x.pdf" }), false);
assert.equal(back.isMediaSpoiler({ media_url: "u", original_name: "SPOILER_a.png" }), true);

// 8. Every preview / notification surface masks before its cut.
const notif = rd("./notificationService.js");
assert.match(notif, /function spoilerSafe\(text\)/);
for (const fn of ["async dm(", "async groupMessage(", "async mention(", "async serverMessage(", "async messageRequest("]) {
  const body = notif.slice(notif.indexOf(fn), notif.indexOf("\n  }\n", notif.indexOf(fn)));
  assert.match(body, /spoilerSafe\(/, `${fn} masks spoilers`);
}
assert.match(rd("./listPreview.js"), /spo\.mask/);
assert.match(rd("./linkPreview.js"), /withoutSpoilers/, "no link preview for a hidden link");
const fwd = rd("./forwardMessage.js");
assert.match(fwd, /out\.spoiler = true/, "a forward keeps the media spoiler");
const app = rd("../App.jsx");
assert.match(app, /spoiler: !isVoice && msg\.mediaSpoiler === true/, "every send path carries the media flag");
assert.equal((app.match(/spoiler: !isVoice && msg\.mediaSpoiler === true/g) || []).length, 3, "dm, group, server");
const search = rd("../components/chat/search/SearchResults.jsx");
assert.match(search, /spoiler: "marks"/, "search results keep spoilers frosted");

// 9. Components: hidden words not read, frosted reply quotes, menu row, attach switch.
const comp = rd("../components/chat/spoiler/Spoiler.jsx");
assert.match(comp, /aria-hidden="true">\{children\}/, "hidden words are aria-hidden");
assert.match(comp, /setAttribute\("inert", ""\)/, "links inside cannot be tabbed into");
assert.match(comp, /aria-label=\{t\("spo\.aria"\)\}/);
const list = rd("../components/chat/MessageList.jsx");
assert.match(list, /SpoilerPlain scope=\{reply\.id/, "reply quotes stay frosted");
assert.match(list, /menu-hide-spoiler/, "right click > Spoiler'ı gizle");
assert.match(list, /onHideSpoiler/, "iPhone menu > Spoiler'ı gizle");
const composer = rd("../components/chat/MessageComposer.jsx");
assert.match(composer, /spoiler-attach-switch/, "Spoiler olarak gönder");
assert.match(composer, /isSpoilerName\(file\.name\)/, "SPOILER_ names mark themselves");
assert.match(composer, /composerFormat\.onKeyDown\(e\)/);
const fmt = rd("../components/chat/spoiler/ComposerFormat.jsx");
// The bar itself is the lazy ComposerFormatLayer.jsx chunk.
const fmtLayer = rd("../components/chat/spoiler/ComposerFormatLayer.jsx");
assert.match(fmt, /import\("\.\/ComposerFormatLayer\.jsx"\)/, "format bar is a lazy chunk");
assert.match(fmtLayer, /createPortal\(/, "format bar renders in document.body");
assert.match(fmt, /descallSpoiler/, "iPhone edit menu bridge");
const swift = rd("../../ios/App/App/DescallBridgeViewController.swift");
assert.match(swift, /override func buildMenu\(with builder: UIMenuBuilder\)/);
assert.match(swift, /__descallSpoilerSelection/);

// 10. No emoji in the spoiler UI strings.
for (const id of ["en", "tr", "de", "es", "fr", "pt-BR", "ru"]) {
  const src = rd(`../i18n/locales/spo.${id}.js`);
  assert.ok(!/\p{Extended_Pictographic}/u.test(src), `no emoji in spo.${id}.js`);
}

console.log("spoiler.selftest: ok");
