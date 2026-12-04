// Run: node src/components/admin/adminFocus.selftest.mjs
// Owner report (Dec 2026): "in the admin menu the keyboard opens as soon as I enter a page".
// No admin surface may move focus into a text field on its own except through
// lib/focusPolicy.js: never on touch devices, and on desktop only for a field the person
// just asked for (a reason dialog they opened, Ctrl K). Passive navigation (opening a page,
// a feedback thread, a dossier, a report case, an error issue, switching tabs) never does.
//
// Scans every admin component for:
//  1. `autoFocus` on an <input> / <textarea> that is not `autoFocus={autoFocusText()}`
//     (or `{flag && autoFocusText()}`);
//  2. a `[data-autofocus]` lookup that calls .focus() itself (use focusInitial /
//     initialFocusTarget, or useModalFocus with ADMIN_MODAL_FOCUS);
//  3. useModalFocus / useModalFocusRef / <Modal> without ADMIN_MODAL_FOCUS;
//  4. `.focus()` on a text-field ref (input / search / textarea / reason / code / ...) outside
//     a Ctrl K / Cmd K handler, unless it goes through focusTextField (or the line carries a
//     `focus-ok:` comment saying why it is the person's own tap).
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(jsx|js)$/.test(name) && !/selftest|\.test\./.test(name)) out.push(p);
  }
  return out;
}

/** Text of every <tag ...> opening element (braces and strings aware). */
function openTags(src, tag) {
  const out = [];
  const re = new RegExp(`<${tag}\\b`, "g");
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length;
    let depth = 0;
    let quote = null;
    for (; i < src.length; i += 1) {
      const c = src[i];
      if (quote) {
        if (c === "\\") i += 1;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth += 1;
      else if (c === "}") depth -= 1;
      else if (c === ">" && depth === 0) break;
    }
    out.push({ text: src.slice(m.index, i + 1), line: src.slice(0, m.index).split("\n").length });
  }
  return out;
}

const AUTOFOCUS_ATTR = /(?<=\s)autoFocus(?:=\{[^}]*\(\)\}|=\{[^}]*\})?(?=[\s/>])/g;
const AUTOFOCUS_OK = /^autoFocus=\{(?:[\w.!]+\s*&&\s*)?autoFocusText\(\)\}$/;
const TEXT_REF = /\b((?:\w*(?:input|search|text|field|msg|message|reason|note|code|query|name|ta)\w*Ref|ta))(?:\.current)?\??\.focus\??\.?\(/i;
const CTRL_K = /(ctrlKey|metaKey)[\s\S]*["']k["']|["']k["'][\s\S]*(ctrlKey|metaKey)/;

const problems = [];
const files = walk(here);
assert.ok(files.length > 50, "admin components found");

for (const file of files) {
  const src = readFileSync(file, "utf8");
  const rel = relative(here, file);
  const lines = src.split("\n");

  // 1. raw autoFocus on text fields
  for (const tag of ["input", "textarea"]) {
    for (const el of openTags(src, tag)) {
      if (/type=["'](checkbox|radio|range|color|file|button|submit|hidden)["']/.test(el.text)) continue;
      for (const a of el.text.match(AUTOFOCUS_ATTR) || []) {
        if (!AUTOFOCUS_OK.test(a)) problems.push(`${rel}:${el.line} <${tag}> ${a} (use autoFocus={autoFocusText()})`);
      }
    }
  }

  // 2. [data-autofocus] focused by hand
  lines.forEach((line, i) => {
    if (/data-autofocus\]/.test(line) && /\.focus\??\.?\(/.test(line) && !/initialFocus:/.test(line)) {
      problems.push(`${rel}:${i + 1} [data-autofocus] focused directly (use focusInitial)`);
    }
    const v = line.match(/const (\w+) = [^;]*\[data-autofocus\]/);
    if (v && new RegExp(`\\b${v[1]}\\b[^\\n]*\\.focus`).test(lines[i + 1] || "")) {
      problems.push(`${rel}:${i + 1} [data-autofocus] focused directly (use focusInitial)`);
    }
    if (/initialFocus:\s*\(\)\s*=>[^\n]*data-autofocus/.test(line) && !/ADMIN_MODAL_FOCUS/.test(line)) {
      problems.push(`${rel}:${i + 1} initialFocus without ADMIN_MODAL_FOCUS`);
    }
  });

  // 3. modal focus hooks / Modal without the admin policy
  for (const m of src.matchAll(/\buseModalFocus(Ref)?\(([^;]*?)\);/g)) {
    if (!/ADMIN_MODAL_FOCUS/.test(m[2])) problems.push(`${rel}: ${m[0].slice(0, 80)} without ADMIN_MODAL_FOCUS`);
  }
  for (const el of /from\s+["'][^"']*ui\/Modal(\.jsx)?["']/.test(src) ? openTags(src, "Modal") : []) {
    if (!/focusOptions=\{ADMIN_MODAL_FOCUS\}/.test(el.text)) problems.push(`${rel}:${el.line} <Modal> without focusOptions={ADMIN_MODAL_FOCUS}`);
  }

  // 4. .focus() on a text-field ref
  lines.forEach((line, i) => {
    if (!TEXT_REF.test(line)) return;
    if (/focus-ok:/.test(line) || /focus-ok:/.test(lines[i - 1] || "")) return;
    const before = lines.slice(Math.max(0, i - 8), i + 1).join("\n");
    if (CTRL_K.test(before)) return;
    problems.push(`${rel}:${i + 1} ${line.trim().slice(0, 90)} (use focusTextField, or Ctrl K only)`);
  });
}

assert.deepEqual(problems, [], `admin text-field focus outside lib/focusPolicy.js:\n  ${problems.join("\n  ")}`);

// Passive navigation never focuses a text field (owner list): page search, feedback thread,
// dossier, report case, error issue.
const read = (p) => readFileSync(join(here, p), "utf8");
assert.doesNotMatch(read("AdminPeople.jsx"), /\bautoFocus\b/, "Kullanıcılar: the search is not focused on page open");
assert.doesNotMatch(read("feedback3/AdminFeedbackV3.jsx"), /\bta\.current\?*\.focus\(/, "feedback thread: reply box only through focusTextField");
for (const p of ["ReportCase.jsx", "ErrorIssuesTab.jsx", "AdminUserDossier.jsx", "dossier/DossierDialog.jsx"]) {
  assert.doesNotMatch(read(p), /\bautoFocus(?!=\{autoFocusText\(\)\})|data-autofocus\][^\n]*\.focus/, `${p}: no automatic text focus`);
}
assert.match(read("AdminStepUpHost.jsx"), /focusOptions=\{ADMIN_MODAL_FOCUS\}/, "step-up prompt follows the admin focus policy");

// The scanner itself catches what it is meant to.
assert.ok(!AUTOFOCUS_OK.test("autoFocus"));
assert.ok(!AUTOFOCUS_OK.test("autoFocus={true}"));
assert.ok(!AUTOFOCUS_OK.test("autoFocus={!selectedUserId}"));
assert.ok(AUTOFOCUS_OK.test("autoFocus={autoFocusText()}"));
assert.ok(AUTOFOCUS_OK.test("autoFocus={autoFocus && autoFocusText()}"));
assert.ok(TEXT_REF.test("inputRef.current?.focus();"));
assert.ok(TEXT_REF.test("ta.current?.focus();"));
assert.ok(!TEXT_REF.test("focusTextField(inputRef.current);"));
assert.ok(!TEXT_REF.test("anchorRef?.current?.focus?.();"));
assert.equal(openTags('<input a={() => x > 1} autoFocus />', "input")[0].text, '<input a={() => x > 1} autoFocus />');

const attrs = (tag) => tag.match(AUTOFOCUS_ATTR) || [];
assert.deepEqual(attrs('<input a={() => x > 1} autoFocus />'), ["autoFocus"]);
assert.deepEqual(attrs('<textarea\n  autoFocus\n  value={v} />'), ["autoFocus"]);
assert.deepEqual(attrs('<input autoFocus={!open} />'), ["autoFocus={!open}"]);
assert.deepEqual(attrs('<input autoFocus={autoFocusText()} />'), ["autoFocus={autoFocusText()}"]);
assert.deepEqual(attrs('<input data-autofocus={autoFocus ? "" : undefined} />'), []);

console.log("adminFocus.selftest: ok", files.length, "files");
