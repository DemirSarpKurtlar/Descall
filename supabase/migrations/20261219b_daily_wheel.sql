-- Günlük çark (Dec 2026, owner pick draft A "Olasılık çarkı", docs/design/daily-wheel/). Additive only.
-- Code: frontend/backend/lib/dailyWheel/*.js, routes/dailyWheel.js, lib/shop2/purchases.js (coupon),
-- lib/dmStreaks/index.js (streak shield), lib/shop.js grantItem ('wheel' / 'wheel_trial').
--
-- One free spin per Europe/Istanbul day (a second with Descall+). The reward is drawn on the server
-- with crypto.randomInt and written here BEFORE it is shown; (user_id, day, seq) is unique, so a
-- repeated request answers the same row. Before this migration the backend answers ready:false and
-- every write 503 not_ready. Service role only (RLS on, no anon / authenticated grants).

CREATE TABLE IF NOT EXISTS public.daily_wheel_spins (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  day           date NOT NULL,
  seq           smallint NOT NULL CHECK (seq IN (1, 2)),
  reward        text NOT NULL CHECK (reward IN ('c15', 'c30', 'cpn', 'try', 'c60', 'shd', 'c150', 'rare')),
  odds_version  integer NOT NULL DEFAULT 1 CHECK (odds_version >= 1),
  plus          boolean NOT NULL DEFAULT false,
  amount        integer NOT NULL DEFAULT 0 CHECK (amount >= 0),
  item_id       uuid,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'ready', 'used', 'expired')),
  expires_at    timestamptz,
  used_at       timestamptz,
  trial_until   timestamptz,
  meta          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT daily_wheel_spins_user_day_seq UNIQUE (user_id, day, seq)
);

CREATE INDEX IF NOT EXISTS daily_wheel_spins_user_created ON public.daily_wheel_spins (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS daily_wheel_spins_open ON public.daily_wheel_spins (user_id, reward, expires_at) WHERE status = 'ready';
CREATE INDEX IF NOT EXISTS daily_wheel_spins_trials ON public.daily_wheel_spins (trial_until) WHERE reward = 'try' AND status = 'used';
CREATE INDEX IF NOT EXISTS daily_wheel_spins_day ON public.daily_wheel_spins (day, user_id);

-- "Hazır olunca bildir" (off by default) and the day it was last sent.
CREATE TABLE IF NOT EXISTS public.daily_wheel_users (
  user_id       uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  notify_ready  boolean NOT NULL DEFAULT false,
  notified_day  date,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS daily_wheel_users_notify ON public.daily_wheel_users (notified_day) WHERE notify_ready;

ALTER TABLE public.daily_wheel_spins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_wheel_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.daily_wheel_spins, public.daily_wheel_users FROM anon, authenticated;

-- user_inventory: 'wheel' (rare cosmetic won) and 'wheel_trial' (24 h try-on). Widen only.
ALTER TABLE public.user_inventory DROP CONSTRAINT IF EXISTS user_inventory_acquired_via_check;
ALTER TABLE public.user_inventory ADD CONSTRAINT user_inventory_acquired_via_check
  CHECK (acquired_via IN ('purchase', 'gift', 'voucher', 'promo', 'wheel', 'wheel_trial')) NOT VALID;
ALTER TABLE public.user_inventory VALIDATE CONSTRAINT user_inventory_acquired_via_check;

-- DesCoin ledger reason 'daily_wheel'. Widen only, the same reading as 20261204c_dm_streaks.sql
-- (ARRAY form, '{...}' literal form, reasons already in the ledger).
DO $$
DECLARE
  def text;
  reasons text[];
  lit text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint
   WHERE conname = 'descoin_ledger_reason_check' AND conrelid = 'public.descoin_ledger'::regclass;
  IF def IS NULL THEN
    RETURN;
  END IF;
  lit := (regexp_match(def, '''\{([^}]*)\}'''))[1];
  IF lit IS NOT NULL THEN
    reasons := string_to_array(replace(lit, '"', ''), ',');
  ELSE
    SELECT array_agg(DISTINCT m[1]) INTO reasons FROM regexp_matches(def, '''([a-z_]+)''', 'g') AS m;
  END IF;
  reasons := coalesce(reasons, ARRAY[]::text[]);
  IF reasons @> ARRAY['daily_wheel']::text[] THEN
    RETURN;
  END IF;
  SELECT array_agg(DISTINCT r ORDER BY r) INTO reasons FROM (
    SELECT unnest(reasons) AS r
    UNION SELECT 'daily_wheel'
    UNION SELECT DISTINCT reason FROM public.descoin_ledger WHERE reason IS NOT NULL
  ) s WHERE r ~ '^[a-z_]{2,40}$';
  ALTER TABLE public.descoin_ledger DROP CONSTRAINT descoin_ledger_reason_check;
  EXECUTE format(
    'ALTER TABLE public.descoin_ledger ADD CONSTRAINT descoin_ledger_reason_check CHECK (reason = ANY (%L::text[])) NOT VALID',
    reasons
  );
  ALTER TABLE public.descoin_ledger VALIDATE CONSTRAINT descoin_ledger_reason_check;
END $$;
