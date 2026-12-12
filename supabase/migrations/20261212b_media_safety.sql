-- Medya güvenliği (Dec 2026): automatic safety check of uploaded images and videos.
--
-- Every upload (chat attachments, avatars, banners, server icons / emoji / stickers, group
-- photos, scheduled attachments, feedback and help center screenshots) is classified by
-- frontend/backend/lib/mediaSafety before it is published. Only flagged results are stored
-- here (queue = published, waiting for a person; block = refused or taken down). A clean
-- upload writes nothing.
--
-- Stored: the sha256 of the bytes, uploader id, upload kind, the categories + confidences
-- the classifier returned, where the object is (quarantine folder of the private bucket for
-- taken-down files), a small blurred preview (never for sexual_minors) and the review.
-- Never the image itself, its text or a signed URL.
--
-- Additive and idempotent: one new table. Service role only (RLS on, no policies, nothing
-- granted to anon / authenticated). Before this migration uploads are still checked and
-- refused; verdicts are simply not stored (the backend logs once and retries in 10 minutes)
-- and the moderation desk Medya queue answers { ready: false }.

CREATE TABLE IF NOT EXISTS public.media_scans (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sha256        text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  user_id       uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  purpose       text NOT NULL DEFAULT 'public'
                CHECK (purpose IN ('message', 'public', 'feedback', 'avatar', 'banner', 'server_emoji', 'server_sticker', 'support')),
  mime          text NULL CHECK (mime IS NULL OR char_length(mime) <= 80),
  kind          text NULL CHECK (kind IS NULL OR kind IN ('image', 'animated', 'video')),
  -- strongest category (sexual_minors, sexual_explicit, gore, self_harm, hate_symbol, none)
  verdict       text NOT NULL DEFAULT 'none'
                CHECK (verdict IN ('sexual_minors', 'sexual_explicit', 'gore', 'self_harm', 'hate_symbol', 'none')),
  -- [{ "category": "...", "confidence": 0..1 }]
  categories    jsonb NOT NULL DEFAULT '[]'::jsonb,
  action        text NOT NULL CHECK (action IN ('queue', 'block')),
  -- where the object is now (quarantine/... in media-private once taken down)
  bucket        text NULL CHECK (bucket IS NULL OR bucket IN ('media', 'media-private')),
  object_path   text NULL CHECK (object_path IS NULL OR char_length(object_path) <= 300),
  -- where it was published (restored here when an admin approves it)
  origin_bucket text NULL CHECK (origin_bucket IS NULL OR origin_bucket IN ('media', 'media-private')),
  origin_path   text NULL CHECK (origin_path IS NULL OR char_length(origin_path) <= 300),
  origin_url    text NULL CHECK (origin_url IS NULL OR char_length(origin_url) <= 600),
  quarantined   boolean NOT NULL DEFAULT false,
  -- 64 px blurred JPEG data URI for the review list (null for sexual_minors)
  preview       text NULL CHECK (preview IS NULL OR char_length(preview) <= 16000),
  urgent        boolean NOT NULL DEFAULT false,
  -- upload = decided while uploading, async = background re-scan, cache = same bytes seen before
  source        text NOT NULL DEFAULT 'upload' CHECK (source IN ('upload', 'async', 'cache')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  reviewed_by   uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at   timestamptz NULL,
  review        text NULL CHECK (review IS NULL OR review IN ('approved', 'removed', 'sanctioned')),
  review_note   text NULL CHECK (review_note IS NULL OR char_length(review_note) <= 500)
);

CREATE INDEX IF NOT EXISTS media_scans_pending_idx
  ON public.media_scans (urgent DESC, created_at DESC)
  WHERE review IS NULL;
CREATE INDEX IF NOT EXISTS media_scans_decided_idx
  ON public.media_scans (reviewed_at DESC)
  WHERE review IS NOT NULL;
CREATE INDEX IF NOT EXISTS media_scans_sha_idx ON public.media_scans (sha256);
CREATE INDEX IF NOT EXISTS media_scans_user_idx ON public.media_scans (user_id, created_at DESC);

ALTER TABLE public.media_scans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.media_scans FROM PUBLIC;
REVOKE ALL ON public.media_scans FROM anon, authenticated;
GRANT ALL ON public.media_scans TO service_role;

COMMENT ON TABLE public.media_scans IS
  'Medya güvenliği: flagged upload verdicts (queue / block) and their review. Service role only. Written by frontend/backend/lib/mediaSafety.';
