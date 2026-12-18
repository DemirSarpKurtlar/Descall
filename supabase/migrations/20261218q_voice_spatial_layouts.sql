-- 3D Ses (desktop spatial voice, Dec 2026): one saved layout per account, so the places a
-- user gave other people's voices follow them to every desktop they sign in on.
--
--   voice_spatial_layouts   one row per account: the layout JSON (version, on/off, 3D / 2D
--                           view, preset, listener head turn, room rotation, and per-person
--                           azimuth / height / distance). The backend validates and clamps
--                           it (frontend/backend/lib/voiceSpatial/model.js) before it is
--                           written; the row only ever holds the sanitized shape.
--
-- Service role only (RLS on, no policies, no anon / authenticated grants): the app reads and
-- writes it through routes/voiceSpatial.js with req.user.id, never from the client.
--
-- Additive and safe to re-run. Before it is applied GET /api/voice-spatial answers
-- { ready: false } and PUT answers 503 not_ready; the desktop keeps its local layout.

CREATE TABLE IF NOT EXISTS public.voice_spatial_layouts (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  layout jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.voice_spatial_layouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.voice_spatial_layouts FROM anon, authenticated;
GRANT ALL ON TABLE public.voice_spatial_layouts TO service_role;
