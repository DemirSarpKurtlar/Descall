/**
 * "Rol veya üye ekle" search in Kanal erişimi (owner request 17 Dec 2026: "listede
 * arayabilelim kullanıcının adını"). Pure: the modal (ChannelPermissionsModal) and the iPhone
 * page (hub AddTargetPage) filter the same way.
 *
 * - Turkish-aware fold (foldTr): "ilker" finds "İlker", "isik" finds "IŞIK", "DISCORD" finds
 *   "discord" (toLocaleLowerCase("tr") turned it into "dıscord").
 * - Matches the shown name, nickname, display name and @username; a leading "@" is ignored.
 * - Order: names that start with the query, then words that start with it, then the rest;
 *   ties alphabetically (Turkish collation). Roles always come before members (Discord).
 * - The whole member list is already on the client (GET /servers/:id/members pages past 1000
 *   rows; the largest server has ~1.4k), so this filters locally; `limit` caps the rows drawn.
 */
import { foldTr } from "./friendFilter.js";

function rank(fields, q) {
  let best = 3;
  for (const v of fields) {
    if (!v) continue;
    const f = foldTr(v);
    if (f.startsWith(q)) return 0;
    if (f.split(/[\s._-]+/).some((w) => w.startsWith(q))) best = Math.min(best, 1);
    else if (f.includes(q)) best = Math.min(best, 2);
  }
  return best;
}

/**
 * @param {{ roles: object[], members: object[], query: string, nameOf: (m) => string, limit?: number }} p
 * @returns {{ roles: object[], members: object[], moreMembers: number, total: number }}
 */
export function searchPermTargets({ roles = [], members = [], query = "", nameOf = (m) => m?.username || "", limit = 50 } = {}) {
  const q = foldTr(String(query || "").trim().replace(/^@/, ""));
  const coll = new Intl.Collator("tr", { sensitivity: "base" });
  const pick = (list, fieldsOf, labelOf) => {
    const scored = [];
    for (const item of list) {
      const r = q ? rank(fieldsOf(item), q) : 0;
      if (r < 3) scored.push({ item, r, label: labelOf(item) });
    }
    scored.sort((a, b) => a.r - b.r || coll.compare(a.label, b.label));
    return scored.map((x) => x.item);
  };
  const roleHits = pick(roles, (r) => [r.name], (r) => String(r.name || ""));
  const memberHits = pick(
    members,
    (m) => [nameOf(m), m.nickname, m.displayName, m.display_name, m.username],
    (m) => String(nameOf(m) || m.username || "")
  );
  return {
    roles: roleHits,
    members: memberHits.slice(0, limit),
    moreMembers: Math.max(0, memberHits.length - limit),
    total: roleHits.length + memberHits.length,
  };
}
