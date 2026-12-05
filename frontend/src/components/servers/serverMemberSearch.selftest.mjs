// Member list search, role assignment search and audit log search fold Turkish letters
// (foldTr): String.toLowerCase() turned "İlker" into "i̇lker" (i + combining dot), so
// "ilker" found nobody, and "isik" never matched "IŞIK".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { foldTr } from "../../lib/friendFilter.js";

const here = dirname(fileURLToPath(import.meta.url));

assert.equal("İlker".toLowerCase().includes("ilker"), false, "the old fold missed İlker");
assert.ok(foldTr("İlker").includes(foldTr("ilker")));
assert.ok(foldTr("IŞIK").includes(foldTr("isik")));
assert.ok(foldTr("Çağrı Öztürk").includes(foldTr("cagri oz")));

for (const f of ["ServerMembersPanel.jsx", "ServerMemberRoleAssign.jsx", "ServerModerationModal.jsx"]) {
  const src = readFileSync(join(here, f), "utf8");
  assert.match(src, /import \{ foldTr \} from "..\/..\/lib\/friendFilter.js";/, `${f} imports foldTr`);
  assert.equal(/(query|addQuery|auditSearch)\.trim\(\)\.toLowerCase\(\)/.test(src), false, `${f}: search query still uses toLowerCase()`);
  assert.equal(/\.toLowerCase\(\)\.includes\(q\)/.test(src), false, `${f}: search field still uses toLowerCase()`);
}
// Server list search (iPhone large-title search): tr lowercasing turned "DISCORD" into
// "dıscord", so an English query missed it.
assert.equal("DISCORD".toLocaleLowerCase("tr").includes("discord"), false);
assert.ok(foldTr("DISCORD Fans").includes(foldTr("discord")));
assert.match(readFileSync(join(here, "ServersSidebar.jsx"), "utf8"), /const q = foldTr\(serverQuery\.trim\(\)\);/, "server list search folds with foldTr");
console.log("serverMemberSearch.selftest ok");
