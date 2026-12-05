import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "conv-rows.css"), "utf8");
const styles = readFileSync(join(here, "../styles.css"), "utf8");
const sidebar = readFileSync(join(here, "../components/layout/ServerSidebar.jsx"), "utf8");

assert.match(
  styles,
  /@import '\.\/styles\/activity-card\.css';\s*@import '\.\/styles\/conv-rows\.css';/
);
assert.match(css, /button\.dm-item,\s*button\.group-item/);
assert.match(css, /text-align:\s*start/);
assert.match(css, /\.conv-group-wrap\.is-desktop > \.conv-more-btn/);
assert.match(css, /position:\s*relative/);
assert.match(css, /transform:\s*none/);
assert.match(css, /align-self:\s*center/);
assert.doesNotMatch(sidebar, /paddingRight: !isMobile \? 40/);
assert.equal(css.includes("html.glass-ui"), false);

const layout = readFileSync(join(here, "app-layout.css"), "utf8");
const desktopChat = readFileSync(join(here, "glass-desktop/chat.css"), "utf8");
assert.match(
  layout,
  /\.conv-row-top \.dm-name,\s*\.conv-row-top \.group-name\s*\{[^}]*white-space:\s*nowrap;[^}]*overflow-wrap:\s*normal/
);
assert.doesNotMatch(layout, /DM list: show the full name/);
assert.match(
  desktopChat,
  /html\.glass-desktop \.conv-row-top \.dm-name,\s*html\.glass-desktop \.conv-row-top \.group-name\s*\{[^}]*min-width:\s*0;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap/
);

// Time column (night bug hunt): it grows with longer labels ("Yesterday", "21 de nov.",
// "Gestern") instead of a fixed 44 / 52px box that cut them to "Yesterd".
for (const rule of [
  css.match(/\n\.conv-row-meta \{[^}]*\}/)?.[0] || "",
  css.match(/html\.glass-desktop \.conv-row-meta \{[^}]*\}/)?.[0] || "",
]) {
  assert.ok(rule, "conv-row-meta rule present");
  assert.doesNotMatch(rule, /(?:^|[\s;{])width:\s*\d+px/, `fixed width: ${rule}`);
  const max = Number((rule.match(/max-width:\s*(\d+)px/) || [])[1]);
  assert.ok(max >= 80, `time column can grow to fit "Yesterday" (${max}px)`);
}

console.log("conv-rows.selftest ok");

// The hover / active ⋯ sits over the end of the preview line: the DM serisi capsule and the
// unread badge must move left of it (owner report: the capsule hid under the button).
assert.match(css, /:is\(:hover, :focus-within, \.menu-open\) \.conv-row-bottom \{\s*padding-right: 30px;/);
assert.match(css, /:is\(\.is-active-row, \.menu-open\) \.conv-row-bottom \{\s*padding-right: 30px;/);
console.log("conv-rows hover padding ok");
