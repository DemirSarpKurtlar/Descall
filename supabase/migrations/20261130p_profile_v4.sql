-- Settings v4 "Profil" (owner pick draft A): profile links, per-field visibility, the
-- custom status timer and weekly profile views.
--
--   users.profile_links            jsonb  [{ "url": "https://…", "verifiedAt"?: ISO }], max 5,
--                                          https only (checked in lib/profileExtras.js);
--                                          verifiedAt only after a real rel="me" check
--   users.profile_visibility       jsonb  { bio|status|links|country|joined: "everyone"|"friends",
--                                            sharedServers: bool }; {} = everything on "Herkes"
--   users.custom_status_expires_at timestamptz  the server empties custom_status at this time
--                                          (lib/statusExpiry.js) and re-broadcasts the profile
--   public.profile_views           one row per viewer per profile per UTC day; the viewer is a
--                                  keyed hash (never the user id) and only counts are ever read
--
-- Additive and safe to re-run. Before it is applied the backend uses the defaults: nobody has
-- friends-only fields, links / visibility / timer saves answer 503 not_ready (the Profil tab
-- disables those controls) and views are not counted (the tile is hidden).

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS profile_links jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS profile_visibility jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS custom_status_expires_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_profile_links_array') THEN
    ALTER TABLE public.users ADD CONSTRAINT users_profile_links_array
      CHECK (jsonb_typeof(profile_links) = 'array' AND jsonb_array_length(profile_links) <= 5);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_profile_visibility_object') THEN
    ALTER TABLE public.users ADD CONSTRAINT users_profile_visibility_object
      CHECK (jsonb_typeof(profile_visibility) = 'object');
  END IF;
END $$;

-- The status sweep reads only the rows with a timer.
CREATE INDEX IF NOT EXISTS idx_users_custom_status_expires_at
  ON public.users (custom_status_expires_at)
  WHERE custom_status_expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.profile_views (
  profile_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  viewer_key text NOT NULL CHECK (char_length(viewer_key) = 32),
  day date NOT NULL,
  from_friend boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, viewer_key, day)
);

CREATE INDEX IF NOT EXISTS idx_profile_views_profile_day
  ON public.profile_views (profile_id, day DESC);
CREATE INDEX IF NOT EXISTS idx_profile_views_day
  ON public.profile_views (day);

ALTER TABLE public.profile_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.profile_views FROM anon, authenticated;
GRANT ALL ON TABLE public.profile_views TO service_role;
