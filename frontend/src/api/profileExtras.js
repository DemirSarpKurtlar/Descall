// Settings v4 "Profil": own profile links, visibility, status timer and weekly views
// (backend routes/profileExtras.js, mounted at /api/me/profile).
import { authedRequest } from "./authedHttp";

export const getProfileExtras = () => authedRequest("/api/me/profile");

/** patch: { visibility?, links?: string[], customStatusExpiresAt?: ISO | null } */
export const saveProfileExtras = (patch) => authedRequest("/api/me/profile", { method: "PUT", body: patch });

export const getProfileViews = () => authedRequest("/api/me/profile/views");

export const verifyProfileLink = (url) => authedRequest("/api/me/profile/links/verify", { method: "POST", body: { url } });
