// Ayarlar v4 Hesabım + Güvenlik (backend/routes/accountSecurity.js, mounted under /api/auth).
import { authedRequest } from "./authedHttp";

export const getSecurityOverview = () => authedRequest("/api/auth/security/overview");
export const saveSecurityAlerts = (patch) => authedRequest("/api/auth/security/alerts", { method: "PUT", body: patch });
export const setTrustedDevice = (trust) => authedRequest("/api/auth/security/trusted-device", { method: "POST", body: { trust: Boolean(trust) } });
export const clearTrustedDevices = () => authedRequest("/api/auth/security/trusted-devices", { method: "DELETE" });
/** provider "google" { credential } | "apple" { identityToken, nonce } + { password } or { code }. */
export const linkProvider = (provider, body) => authedRequest(`/api/auth/security/link/${provider}`, { method: "POST", body });
export const unlinkProvider = (provider, body) => authedRequest(`/api/auth/security/unlink/${provider}`, { method: "POST", body });
export const freezeAccount = (body) => authedRequest("/api/auth/security/freeze", { method: "POST", body });
