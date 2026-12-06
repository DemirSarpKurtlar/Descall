"use strict";
// node backend/lib/voiceNote.selftest.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { VOICE_MAX_SECONDS, parseVoiceSeconds, voiceNoteSeconds, voiceNoteContent } = require("./voiceNote");

assert.equal(VOICE_MAX_SECONDS, 360);

// parse: only the exact shape.
assert.equal(parseVoiceSeconds("__voice__:12"), 12);
assert.equal(parseVoiceSeconds(" __voice__:3.5 "), 3.5);
assert.equal(parseVoiceSeconds("__voice__:"), null);
assert.equal(parseVoiceSeconds("__voice__:abc"), null);
assert.equal(parseVoiceSeconds("__voice__:12 hello"), null);
assert.equal(parseVoiceSeconds("__voice__:1e9"), null);
assert.equal(parseVoiceSeconds("__voice__:-4"), null);
assert.equal(parseVoiceSeconds("hello"), null);
assert.equal(parseVoiceSeconds(null), null);

// seconds: duration first, then the text, else 1; always 1..360.
assert.equal(voiceNoteSeconds({ duration: 7, text: "__voice__:9" }), 7);
assert.equal(voiceNoteSeconds({ duration: 7.6 }), 8);
assert.equal(voiceNoteSeconds({ duration: 0.2 }), 1);
assert.equal(voiceNoteSeconds({ duration: 0, text: "__voice__:9" }), 9);
assert.equal(voiceNoteSeconds({ duration: "x", text: "__voice__:9" }), 9);
assert.equal(voiceNoteSeconds({ duration: -5, text: "junk" }), 1);
assert.equal(voiceNoteSeconds({ duration: Infinity }), 1);
assert.equal(voiceNoteSeconds({ duration: 99999 }), 360);
assert.equal(voiceNoteSeconds({ text: "__voice__:4000" }), 360);
assert.equal(voiceNoteSeconds({}), 1);
assert.equal(voiceNoteSeconds(), 1);

// content: canonical, never the client's string.
assert.equal(voiceNoteContent({ duration: 12 }), "__voice__:12");
assert.equal(voiceNoteContent({ text: "__voice__:abc<script>" }), "__voice__:1");
assert.equal(voiceNoteContent({ duration: 1e9, text: "__voice__:1e9" }), "__voice__:360");
assert.match(voiceNoteContent({ duration: 3.4 }), /^__voice__:\d+$/);

// All three send paths store the canonical content.
const root = path.join(__dirname, "..", "socket");
for (const file of ["handlers.js", "groupHandlers.js", "serverChannelHandlers.js"]) {
  const src = fs.readFileSync(path.join(root, file), "utf8");
  assert.ok(/require\("\.\.\/lib\/voiceNote"\)/.test(src), `${file} uses lib/voiceNote`);
  assert.ok(/voiceNoteContent\(/.test(src), `${file} stores voiceNoteContent`);
  assert.ok(!/startsWith\("__voice__:"\) \? text/.test(src), `${file} never stores the client's voice text`);
}

console.log("voiceNote selftest ok");
