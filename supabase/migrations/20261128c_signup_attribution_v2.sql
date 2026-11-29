-- Privacy-safe first / last touch for new accounts (Kayıt İstatistikleri, "direct" split).
-- Purely additive: one nullable jsonb column. No existing row is read or rewritten; older
-- rows are split at read time from the columns they already have (lib/signupDirectSplit.js).
--
-- Shape (backend/lib/signupTouch.js buildSignupAttribution), written once at sign-up:
--   { "v": 2,
--     "first": { "ref_host", "landing_path", "entry_path", "utm": {...}, "click_ids": [...], "in_app", "hop", "at" },
--     "last":  { same keys, only when it differs from first },
--     "platform": "web_desktop" | "ios_app" | "android_app" | "electron_windows" | "tauri_windows" | ...,
--     "in_app": "instagram" | "tiktok" | "whatsapp" | "facebook" | "x" | "snapchat" | "discord" | "telegram" | ... | "webview",
--     "install": { "store": "google_play", "organic", "source", "medium", "campaign", "click_ids" } }
-- Referrer host only, landing path with ids / codes / names masked as ":id", click id names
-- only (never their value). No IP address, user agent or full URL.
-- Service role only, like the rest of public.users (no new policy).

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS signup_attribution JSONB;

COMMENT ON COLUMN public.users.signup_attribution IS
  'Privacy-safe sign-up touch (v2): referrer host, masked landing path, utm, click id names, in-app browser, platform, Play install referrer. Written once at sign-up.';
