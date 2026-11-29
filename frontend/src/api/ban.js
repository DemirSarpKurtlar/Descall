/**
 * Ban screen calls (docs/design/ban-experience/CONTRACT.md sections 3 and 4). A banned user has
 * no session; the account endpoints take the short-lived ban ticket the server returned with
 * the ban, the access appeal needs no token at all.
 */
import { httpRequest } from "./http";

const withTicket = (ticket) => ({ Authorization: `Bearer ${ticket}` });

export function getBanStatus(ticket, { signal } = {}) {
  return httpRequest("/auth/ban/status", { method: "GET", headers: withTicket(ticket), ...(signal ? { signal } : {}) });
}

export function sendBanAppeal(ticket, text) {
  return httpRequest("/auth/ban/appeal", { method: "POST", headers: withTicket(ticket), body: JSON.stringify({ text }) });
}

/** `proof` is { password } or { code } (the e-mail code of sendBanReauthCode, or the authenticator code). */
const proofBody = (proof) => ({
  ...(typeof proof?.password === "string" && proof.password ? { password: proof.password } : {}),
  ...(typeof proof?.code === "string" && proof.code ? { code: proof.code } : {}),
});

export function sendBanReauthCode(ticket) {
  return httpRequest("/auth/ban/reauth-code", { method: "POST", headers: withTicket(ticket), body: "{}" });
}

export function exportBannedAccount(ticket, proof) {
  return httpRequest("/auth/ban/export", { method: "POST", headers: withTicket(ticket), body: JSON.stringify(proofBody(proof)) });
}

export function deleteBannedAccount(ticket, proof) {
  return httpRequest("/auth/ban/delete", { method: "POST", headers: withTicket(ticket), body: JSON.stringify({ confirm: "DELETE", ...proofBody(proof) }) });
}

export function sendAccessAppeal({ code, email, text }) {
  return httpRequest("/auth/access-appeal", { method: "POST", body: JSON.stringify({ code, email, text }) });
}
