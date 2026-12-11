// CSS variables outside their scope: overlays that portal to <body> (or shared primitives
// used outside their kit) must still see the tokens their classes read. Each case below
// was a real loss (no background / colour / focus ring); the tokens are defined on the
// portal roots by selector lists, so this checks those lists.
//   node src/styles/portalTokens.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..");
const css = (f) => readFileSync(join(here, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const jsx = (f) => readFileSync(join(src, f), "utf8");

/** Rules whose selector list has `sel` as one whole selector and that set `--var`. */
function defines(sheet, sel, name) {
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(sheet))) {
    const sels = m[1].split(",").map((s) => s.trim());
    if (sels.includes(sel) && new RegExp(`(^|[;\\s])${name.replace(/[-]/g, "\\-")}\\s*:`).test(m[2])) return true;
  }
  return false;
}

// a, b, c: admin drawers portaled to body (KVKK talepleri, notification bell, Hata kayıtları).
{
  const shell = css("admin-shell.css");
  for (const root of [".adm", ".prq-scrim", ".anf-scrim", ".aer-scrim"]) {
    for (const v of ["--adm-t1", "--adm-t2", "--adm-t3", "--adm-hair", "--adm-brand"]) assert.ok(defines(shell, root, v), `${root} defines ${v}`);
  }
  assert.match(shell, /\.adm \{\s*position: relative;/, "the .adm layout rule is separate from the tokens");
  const dossier = css("admin-dossier.css");
  for (const root of [".dsr", ".dsr-scrim", ".prq", ".prq-scrim"]) {
    for (const v of ["--dsr-t1", "--dsr-field", "--dsr-brand", "--dsr-t4"]) assert.ok(defines(dossier, root, v), `${root} defines ${v} (.dsr-input)`);
  }
  // The portal roots are still these (a renamed root would lose the tokens again).
  assert.ok(/<OverlayPortal>\s*<div className="prq-scrim"/.test(jsx("components/admin/privacy/PrivacyRequestsTab.jsx")), "KVKK drawer root");
  assert.ok(/<OverlayPortal>\s*<div className="anf-scrim"/.test(jsx("components/admin/notify/AdminNotifyBell.jsx")), "bell drawer root");
  assert.ok(/<OverlayPortal>\s*<div className="aer-scrim"/.test(jsx("components/admin/ErrorIssuesTab.jsx")), "error drawer root");
}

// d: maintenance (admin tab modal portaled to body, premium confirm modal, user screen, banner).
{
  const mt = css("maintenance.css");
  for (const root of [".mt-root", ".mt-modal-scrim", ".mt-screen", ".mt-banner"]) {
    for (const v of ["--mt-ink", "--mt-muted"]) assert.ok(defines(mt, root, v), `${root} defines ${v}`);
  }
}

// e: Server Settings danger zone buttons (.o3-btn) outside the transfer dialog.
{
  const o3 = css("ownership-transfer.css");
  for (const root of [".o3-transfer", ".o3-leave-sheet", ".o3-zone-wrap"]) {
    for (const v of ["--o3-t1", "--o3-brand", "--o3-fill"]) assert.ok(defines(o3, root, v), `${root} defines ${v}`);
  }
  assert.ok(/className="o3-zone-wrap"[\s\S]*className="o3-btn is-warn"/.test(jsx("components/servers/OwnershipTransfer.jsx")), "danger zone root");
}

// f: S3Toggle used outside .s3 (server invite modal, server menu): the focus ring keeps a colour.
{
  const s3 = css("settings-v3.css");
  assert.match(s3, /\.s3-tg:focus-visible \{ outline: 2px solid var\(--s3-link, var\(--g-brand-hi, #8fa6ff\)\)/);
}

console.log("portalTokens selftest ok");
