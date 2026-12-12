/**
 * Hesap yönetimi (Dec 2026, owner pick draft A "Arama ve iki sütun", docs/design/account-manage):
 * pure rules for AdminAccounts.jsx. The server (routes/adminAccountManage.js /admin/accounts)
 * checks the same: owner only, the owner's username never changes, no temporary password for
 * the owner's own account (own password = current + new), passwords 8-72 characters.
 */

export const FILTERS = Object.freeze(["all", "noEmail", "unverified", "temp", "admins"]);
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

/** The one chip a list row shows, most important first. */
export function rowChips(item = {}) {
  const out = [];
  if (item.isSelf) out.push("self");
  if (item.isOwner) out.push("owner");
  else if (item.isAdmin) out.push("admin");
  if (item.tempPending) out.push("temp");
  else if (!item.hasEmail) out.push("noEmail");
  else if (!item.emailVerified) out.push("unverified");
  if (out.length === 0 && !item.hasPassword && item.google) out.push("google");
  if (out.length === 0 && !item.hasPassword && item.apple) out.push("apple");
  return out.slice(0, 2);
}

/** "" or an error key for a password typed by the owner. */
export function passwordProblem(pw) {
  const s = typeof pw === "string" ? pw : "";
  if (s.length < PASSWORD_MIN) return "acm.pwShort";
  if (s.length > PASSWORD_MAX) return "acm.pwLong";
  if (/^\s|\s$/.test(s)) return "acm.pwSpaces";
  return "";
}

/** Temporary passwords: never for the owner account (that is you), never for yourself. */
export function canTempPassword(account) {
  return Boolean(account && !account.isSelf && !account.isOwner);
}

export function canEditUsername(account) {
  return Boolean(account && !account.isOwner);
}

/** Form -> PATCH body (only what changed). */
export function formChanges(account, form) {
  const out = {};
  if (!account || !form) return out;
  const username = String(form.username || "").trim();
  if (canEditUsername(account) && username && username !== account.username) out.username = username;
  const name = String(form.displayName || "").trim();
  if (name !== (account.displayName || "")) out.displayName = name;
  const email = String(form.email || "").trim().toLowerCase();
  if (email && (email !== (account.email || "") || Boolean(form.emailVerified) !== Boolean(account.emailVerified))) {
    out.email = email;
    out.emailVerified = Boolean(form.emailVerified);
  }
  return out;
}

export function emptyForm(account) {
  return {
    username: account?.username || "",
    displayName: account?.displayName || "",
    email: account?.email || "",
    emailVerified: account?.email ? Boolean(account.emailVerified) : true,
  };
}

/** History row -> { key, vars } for the "Bu hesapta yapılanlar" card. */
export function historyText(entry = {}) {
  const actor = entry.actor || "";
  switch (entry.action) {
    case "admin_account_temp_password":
      return { key: entry.chosen ? "acm.hTempChosen" : "acm.hTemp", vars: { actor } };
    case "admin_account_own_password":
      return { key: "acm.hOwnPassword", vars: { actor } };
    case "admin_account_sessions_revoke":
      return { key: "acm.hSessions", vars: { actor, n: entry.sessions ?? 0 } };
    case "admin_account_2fa_reset":
      return { key: "acm.h2fa", vars: { actor } };
    case "admin_account_update":
      if (entry.toUsername) return { key: "acm.hUsername", vars: { actor, from: entry.fromUsername || "", to: entry.toUsername } };
      return { key: "acm.hUpdate", vars: { actor } };
    default:
      return { key: "acm.hOther", vars: { actor } };
  }
}

/** Server error code -> copy key. */
export function errorKey(code) {
  const map = {
    username_reserved: "acm.errReserved",
    display_name_reserved: "acm.errReserved",
    username_taken: "acm.errUsernameTaken",
    email_taken: "acm.errEmailTaken",
    owner_username_fixed: "acm.errOwnerUsername",
    wrong_password: "acm.errWrongPassword",
    same_password: "acm.errSamePassword",
    password_length: "acm.pwShort",
    password_spaces: "acm.pwSpaces",
    NOT_READY: "acm.errNotReady",
  };
  return map[code] || "";
}
