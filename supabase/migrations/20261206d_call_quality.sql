-- Ses kalitesi (Dec 2026, admin gap analysis item 10, voice half): hourly call quality counters
-- for the Yönetici Paneli section "voiceQuality".
--
-- Clients send one aggregate `call:telemetry` summary per DM call setup, group / server voice
-- session and failed peer link (whitelisted fields, no ids). The backend adds them up in memory
-- per (hour, kind, platform) (frontend/backend/lib/callQuality) and once a minute writes the
-- counters with ONE call to call_quality_add, which ADDS them to the stored row. Every node can
-- flush its own share; nothing is written per event.
--
-- Stored: hour, kind, platform and counts. Never user ids, IPs, names or device data.
-- Additive and idempotent: one new table, three new functions. Service role only (RLS on, no
-- policies, nothing granted to anon / authenticated). Before this migration the admin endpoint
-- answers { ready: false } and the counters are dropped after a 10 minute pause.

CREATE TABLE IF NOT EXISTS public.call_quality_hourly (
  hour            timestamptz NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('dm', 'group', 'server')),
  platform        text NOT NULL CHECK (platform IN ('web', 'electron', 'tauri', 'ios', 'android', 'other')),
  -- DM call setups and group / server voice sessions
  sessions        bigint NOT NULL DEFAULT 0 CHECK (sessions >= 0),
  setup_ok        bigint NOT NULL DEFAULT 0 CHECK (setup_ok >= 0),
  setup_failed    bigint NOT NULL DEFAULT 0 CHECK (setup_failed >= 0),
  -- session length in seconds (server voice and group calls report it)
  talk_seconds    bigint NOT NULL DEFAULT 0 CHECK (talk_seconds >= 0),
  -- peer links that should carry audio / did carry audio / failed link episodes
  link_attempts   bigint NOT NULL DEFAULT 0 CHECK (link_attempts >= 0),
  link_ok         bigint NOT NULL DEFAULT 0 CHECK (link_ok >= 0),
  link_failed     bigint NOT NULL DEFAULT 0 CHECK (link_failed >= 0),
  -- server voice link health sums
  sock_drops      bigint NOT NULL DEFAULT 0 CHECK (sock_drops >= 0),
  pc_failed       bigint NOT NULL DEFAULT 0 CHECK (pc_failed >= 0),
  ice_restarts    bigint NOT NULL DEFAULT 0 CHECK (ice_restarts >= 0),
  rebuilds        bigint NOT NULL DEFAULT 0 CHECK (rebuilds >= 0),
  -- sessions with a known candidate pair / of those over a TURN relay
  pair_known      bigint NOT NULL DEFAULT 0 CHECK (pair_known >= 0),
  pair_relay      bigint NOT NULL DEFAULT 0 CHECK (pair_relay >= 0),
  -- noise suppression: sessions that reported it / render underruns / sessions that struggled
  ns_sessions     bigint NOT NULL DEFAULT 0 CHECK (ns_sessions >= 0),
  ns_underruns    bigint NOT NULL DEFAULT 0 CHECK (ns_underruns >= 0),
  ns_bad_sessions bigint NOT NULL DEFAULT 0 CHECK (ns_bad_sessions >= 0),
  -- mean opinion score estimate (E-model from RTT and uplink loss): sum and sample count
  mos_sum         double precision NOT NULL DEFAULT 0 CHECK (mos_sum >= 0),
  mos_n           bigint NOT NULL DEFAULT 0 CHECK (mos_n >= 0),
  -- token -> count maps (result, drop reason, link failure reason, noise suppression engine)
  results         jsonb NOT NULL DEFAULT '{}'::jsonb,
  drop_reasons    jsonb NOT NULL DEFAULT '{}'::jsonb,
  link_fail       jsonb NOT NULL DEFAULT '{}'::jsonb,
  ns_engines      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (hour, kind, platform)
);

ALTER TABLE public.call_quality_hourly ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.call_quality_hourly FROM anon, authenticated;
GRANT ALL ON public.call_quality_hourly TO service_role;

-- Non-negative whole number of a JSON field (anything else = 0).
CREATE OR REPLACE FUNCTION public.call_quality_num(p_row jsonb, p_key text)
RETURNS bigint
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN jsonb_typeof(p_row -> p_key) = 'number'
      THEN greatest(0, least(floor((p_row ->> p_key)::numeric), 1000000000000))::bigint
    ELSE 0::bigint
  END;
$$;

-- {"a": 1} + {"a": 2, "b": 1} = {"a": 3, "b": 1}. Keys longer than 32 characters and
-- non-numeric values are dropped.
CREATE OR REPLACE FUNCTION public.call_quality_jsonb_add(a jsonb, b jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
  FROM (
    SELECT k, sum(n)::bigint AS v
    FROM (
      SELECT e.key AS k, greatest(0, floor((e.value #>> '{}')::numeric)) AS n
        FROM jsonb_each(CASE WHEN jsonb_typeof(a) = 'object' THEN a ELSE '{}'::jsonb END) e
       WHERE jsonb_typeof(e.value) = 'number'
      UNION ALL
      SELECT e.key, greatest(0, floor((e.value #>> '{}')::numeric))
        FROM jsonb_each(CASE WHEN jsonb_typeof(b) = 'object' THEN b ELSE '{}'::jsonb END) e
       WHERE jsonb_typeof(e.value) = 'number'
    ) s
    WHERE length(k) BETWEEN 1 AND 32
    GROUP BY k
  ) t;
$$;

-- Add a batch of counter rows: [{ hour, kind, platform, sessions, ..., results: {...}, ... }].
-- Rows with an unknown kind / platform or no hour are skipped. Returns the rows written.
CREATE OR REPLACE FUNCTION public.call_quality_add(p_rows jsonb)
RETURNS integer
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  r jsonb;
  v_hour timestamptz;
  v_n integer := 0;
BEGIN
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RETURN 0;
  END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    CONTINUE WHEN jsonb_typeof(r) <> 'object';
    CONTINUE WHEN coalesce(r ->> 'kind', '') NOT IN ('dm', 'group', 'server');
    CONTINUE WHEN coalesce(r ->> 'platform', '') NOT IN ('web', 'electron', 'tauri', 'ios', 'android', 'other');
    BEGIN
      v_hour := date_trunc('hour', (r ->> 'hour')::timestamptz AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    EXCEPTION WHEN others THEN
      v_hour := NULL;
    END;
    CONTINUE WHEN v_hour IS NULL;

    INSERT INTO public.call_quality_hourly AS t (
      hour, kind, platform,
      sessions, setup_ok, setup_failed, talk_seconds,
      link_attempts, link_ok, link_failed,
      sock_drops, pc_failed, ice_restarts, rebuilds,
      pair_known, pair_relay,
      ns_sessions, ns_underruns, ns_bad_sessions,
      mos_sum, mos_n,
      results, drop_reasons, link_fail, ns_engines,
      updated_at
    ) VALUES (
      v_hour, r ->> 'kind', r ->> 'platform',
      public.call_quality_num(r, 'sessions'), public.call_quality_num(r, 'setup_ok'),
      public.call_quality_num(r, 'setup_failed'), public.call_quality_num(r, 'talk_seconds'),
      public.call_quality_num(r, 'link_attempts'), public.call_quality_num(r, 'link_ok'),
      public.call_quality_num(r, 'link_failed'),
      public.call_quality_num(r, 'sock_drops'), public.call_quality_num(r, 'pc_failed'),
      public.call_quality_num(r, 'ice_restarts'), public.call_quality_num(r, 'rebuilds'),
      public.call_quality_num(r, 'pair_known'), public.call_quality_num(r, 'pair_relay'),
      public.call_quality_num(r, 'ns_sessions'), public.call_quality_num(r, 'ns_underruns'),
      public.call_quality_num(r, 'ns_bad_sessions'),
      CASE WHEN jsonb_typeof(r -> 'mos_sum') = 'number' THEN greatest(0, (r ->> 'mos_sum')::double precision) ELSE 0 END,
      public.call_quality_num(r, 'mos_n'),
      public.call_quality_jsonb_add('{}'::jsonb, r -> 'results'),
      public.call_quality_jsonb_add('{}'::jsonb, r -> 'drop_reasons'),
      public.call_quality_jsonb_add('{}'::jsonb, r -> 'link_fail'),
      public.call_quality_jsonb_add('{}'::jsonb, r -> 'ns_engines'),
      now()
    )
    ON CONFLICT (hour, kind, platform) DO UPDATE SET
      sessions        = t.sessions + excluded.sessions,
      setup_ok        = t.setup_ok + excluded.setup_ok,
      setup_failed    = t.setup_failed + excluded.setup_failed,
      talk_seconds    = t.talk_seconds + excluded.talk_seconds,
      link_attempts   = t.link_attempts + excluded.link_attempts,
      link_ok         = t.link_ok + excluded.link_ok,
      link_failed     = t.link_failed + excluded.link_failed,
      sock_drops      = t.sock_drops + excluded.sock_drops,
      pc_failed       = t.pc_failed + excluded.pc_failed,
      ice_restarts    = t.ice_restarts + excluded.ice_restarts,
      rebuilds        = t.rebuilds + excluded.rebuilds,
      pair_known      = t.pair_known + excluded.pair_known,
      pair_relay      = t.pair_relay + excluded.pair_relay,
      ns_sessions     = t.ns_sessions + excluded.ns_sessions,
      ns_underruns    = t.ns_underruns + excluded.ns_underruns,
      ns_bad_sessions = t.ns_bad_sessions + excluded.ns_bad_sessions,
      mos_sum         = t.mos_sum + excluded.mos_sum,
      mos_n           = t.mos_n + excluded.mos_n,
      results         = public.call_quality_jsonb_add(t.results, excluded.results),
      drop_reasons    = public.call_quality_jsonb_add(t.drop_reasons, excluded.drop_reasons),
      link_fail       = public.call_quality_jsonb_add(t.link_fail, excluded.link_fail),
      ns_engines      = public.call_quality_jsonb_add(t.ns_engines, excluded.ns_engines),
      updated_at      = now();
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION public.call_quality_num(jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.call_quality_jsonb_add(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.call_quality_add(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.call_quality_num(jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.call_quality_jsonb_add(jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.call_quality_add(jsonb) TO service_role;

COMMENT ON TABLE public.call_quality_hourly IS
  'Ses kalitesi: hourly call quality counters per kind and platform (aggregate call telemetry, counts only). Written by call_quality_add.';
