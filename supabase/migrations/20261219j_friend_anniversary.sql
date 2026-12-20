-- Arkadaşlık yıl dönümü (owner pick draft A "Sohbet içi anı kartı", docs/design/friend-anniversary/).
-- Additive only, service role only (RLS on, no anon / authenticated grants).
-- Before this migration the backend uses the default settings (GET answers ready:false, PUT 503
-- not_ready) and sends no morning notice (nothing can be claimed); the chat card, the DM list chip
-- and the "... beri arkadaşsınız" line work from friendships.created_at already.

-- 1) Per person: Ayarlar › Bildirimler › Arkadaşlık yıl dönümleri.
CREATE TABLE IF NOT EXISTS public.friend_anniversary_settings (
  user_id       uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  cards         boolean NOT NULL DEFAULT true,   -- "Yıl dönümlerini kutla"
  which         text NOT NULL DEFAULT 'month' CHECK (which IN ('month', 'half', 'year')), -- "Hangi günler"
  notify        boolean NOT NULL DEFAULT true,   -- "Sabah bildirimi"
  show_stats    boolean NOT NULL DEFAULT true,   -- "Kartta sayıları göster" (both sides must keep it on)
  show_first    boolean NOT NULL DEFAULT true,   -- "İlk mesajı göster" (both sides must keep it on)
  profile_line  boolean NOT NULL DEFAULT true,   -- "Profilde arkadaşsınız satırı" (both sides)
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- 2) One morning notice per pair per milestone (user_a < user_b), claimed by the leader's sweep.
CREATE TABLE IF NOT EXISTS public.friend_anniversary_notices (
  user_a      uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  user_b      uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  key         text NOT NULL CHECK (key ~ '^(y[1-9][0-9]?|m1|m6)$'),
  day         date NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_a, user_b, key),
  CHECK (user_a < user_b)
);
CREATE INDEX IF NOT EXISTS friend_anniversary_notices_day ON public.friend_anniversary_notices (day);

-- 3) The daily scan reads accepted friendships in created_at order.
CREATE INDEX IF NOT EXISTS friendships_accepted_created ON public.friendships (created_at) WHERE status = 'accepted';

ALTER TABLE public.friend_anniversary_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friend_anniversary_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.friend_anniversary_settings, public.friend_anniversary_notices FROM anon, authenticated;
