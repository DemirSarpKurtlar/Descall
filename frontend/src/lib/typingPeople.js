/**
 * Typing strip (typing-avatars draft A "Yığın ve balon", Dec 2026): who is typing in
 * the open chat, as { id, name, avatarUrl } in the order they started, plus the
 * label ("Ayşe ve Mert yazıyor") and the stack overflow ("+N"). Pure: no React,
 * no storage; ChatPanel injects the name override and the lookup lists.
 *
 * Photo, first hit wins: the typer's own https avatarUrl from typing:update
 * (backend lib/typingUser.js), then the lookup lists in the order given
 * (recent message senders, group members, server member list, DM peer,
 * friends). No photo = null, and the Avatar shows the initials circle.
 *
 * Name: the override (your private nickname for them, then their server
 * nickname), then the typer's display name, then a list entry's display name,
 * then the username.
 */

/** Photos in the stack; the rest become one "+N" chip. */
export const TYPING_STACK_MAX = 3;

const idOf = (u) => {
  const id = u?.id ?? u?.userId ?? u?.user_id ?? null;
  return id == null || id === "" ? null : String(id);
};

const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : "");

function photoOf(u) {
  if (!u || typeof u !== "object") return "";
  return str(u.avatarUrl) || str(u.avatar_url) || "";
}

/** Only plain https photos from the wire (the server already filters; this is a second fence). */
export function safeTypingAvatar(url) {
  const v = str(url);
  return /^https:\/\/[^\s"'<>\\]+$/i.test(v) ? v : "";
}

function displayOf(u) {
  if (!u || typeof u !== "object") return "";
  return str(u.displayName) || str(u.display_name) || str(u.nickname) || "";
}

/**
 * @param {object[]} typers   users from the typing store (Map values / DM typer)
 * @param {{ sources?: object[][], override?: (id: string) => string|null|undefined }} [opts]
 * @returns {{ id: string, name: string, avatarUrl: string|null }[]}
 */
export function typingPeople(typers, { sources = [], override = null } = {}) {
  const list = Array.isArray(typers) ? typers : [];
  const lists = (Array.isArray(sources) ? sources : []).filter(Array.isArray);
  const seen = new Set();
  const out = [];
  for (const typer of list) {
    const id = idOf(typer);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const matches = [];
    for (const arr of lists) {
      for (const u of arr) {
        if (idOf(u) === id || idOf(u?.from) === id) matches.push(idOf(u) === id ? u : u.from);
      }
    }
    let avatarUrl = safeTypingAvatar(typer.avatarUrl);
    if (!avatarUrl) {
      for (const m of matches) {
        avatarUrl = photoOf(m);
        if (avatarUrl) break;
      }
    }
    let name = "";
    try {
      name = str(typeof override === "function" ? override(id) : "");
    } catch {
      name = "";
    }
    if (!name) name = displayOf(typer);
    if (!name) {
      for (const m of matches) {
        name = displayOf(m);
        if (name) break;
      }
    }
    if (!name) name = str(typer.username) || matches.map((m) => str(m?.username)).find(Boolean) || "?";
    out.push({ id, name, avatarUrl: avatarUrl || null });
  }
  return out;
}

/** Photos shown and the "+N" count. */
export function typingStack(people, max = TYPING_STACK_MAX) {
  const list = Array.isArray(people) ? people : [];
  const cap = Math.max(1, max | 0);
  return { shown: list.slice(0, cap), extra: Math.max(0, list.length - cap) };
}

/**
 * Catalog key + values of the sentence. 1 -> one, 2 -> two, 3 -> three,
 * 4+ -> the first two by name and "n more".
 * @returns {{ key: string, names: string[], n: number } | null}
 */
export function typingLabelSpec(people) {
  const names = (Array.isArray(people) ? people : []).map((p) => p?.name || "?");
  if (!names.length) return null;
  if (names.length === 1) return { key: "tya.one", names, n: 0 };
  if (names.length === 2) return { key: "tya.two", names, n: 0 };
  if (names.length === 3) return { key: "tya.three", names, n: 0 };
  return { key: "tya.more", names: names.slice(0, 2), n: names.length - 2 };
}

const OPEN = "\u0001";
const CLOSE = "\u0002";
const SLOTS = ["a", "b", "c"];

/**
 * The translated sentence split into plain and name parts, so names can be bold
 * whatever the word order of the language.
 * @param {(key: string, vars?: object) => string} t
 * @returns {{ text: string, parts: { text: string, name: boolean }[] }}
 */
export function typingLabelParts(t, people) {
  const spec = typingLabelSpec(people);
  if (!spec || typeof t !== "function") return { text: "", parts: [] };
  const marked = { n: spec.n };
  const plain = { n: spec.n };
  spec.names.forEach((name, i) => {
    marked[SLOTS[i]] = `${OPEN}${i}${CLOSE}`;
    plain[SLOTS[i]] = name;
  });
  const text = String(t(spec.key, plain) ?? "");
  const raw = String(t(spec.key, marked) ?? "");
  const parts = [];
  const re = new RegExp(`${OPEN}(\\d)${CLOSE}`, "g");
  let last = 0;
  let m;
  while ((m = re.exec(raw))) {
    if (m.index > last) parts.push({ text: raw.slice(last, m.index), name: false });
    parts.push({ text: spec.names[Number(m[1])] ?? "", name: true });
    last = m.index + m[0].length;
  }
  if (last < raw.length) parts.push({ text: raw.slice(last), name: false });
  return { text, parts };
}
