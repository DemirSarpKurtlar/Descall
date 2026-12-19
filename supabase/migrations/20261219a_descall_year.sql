-- Descall Yılın (yearly recap), owner pick draft A "Gece Işıkları" (docs/design/descall-year/).
-- Period 1 January - 14 December 2026 (Europe/Istanbul), shown until 31 January 2027.
--
-- Additive and re-runnable. Four tables and five functions, service role only (RLS on, no
-- policies, no anon / authenticated grants). Nothing here reads or returns message text: the
-- facts function counts rows and reads timestamps, ids and emoji only (content is looked at
-- solely to leave DM call-summary rows out of the message count, never returned).
--
-- Code: frontend/backend/lib/yearRecap/* (model, persona, store, batch, notify),
-- routes/yearRecap.js under /api/year, admin trigger under /admin/year-recap (owner only).
-- Before this migration: GET /api/year answers ready:false (no card, ring or notice anywhere),
-- writes answer 503 not_ready, the batch job skips with not_ready.
--
-- Reverse: drop function public.year_recap_rank(int); drop function public.year_recap_facts(uuid, timestamptz, timestamptz);
--          drop function public.year_recap_candidates(date, date, uuid, int, int);
--          drop function public.year_recap_note_story(uuid, int, int, timestamptz);
--          drop table public.year_recap_runs; drop table public.year_recap_prefs;
--          drop table public.story_year_counts; drop table public.user_year_recap;

-- 1) One summary row per person and year. data = the normalised recap (lib/yearRecap/model.js
--    buildRecap): numbers, dates, hours, emoji, badge ids, friend / server ids (names are looked
--    up live on every read, so a deleted friend or server never shows). status 'skipped' = the
--    account had fewer than 10 active days (no recap, nothing shown).
CREATE TABLE IF NOT EXISTS public.user_year_recap (
  user_id       uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  year          integer NOT NULL CHECK (year BETWEEN 2026 AND 2100),
  status        text NOT NULL CHECK (status IN ('ready', 'skipped')),
  data          jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(data) = 'object' AND pg_column_size(data) <= 32768),
  computed_at   timestamptz NOT NULL DEFAULT now(),
  notify_at     timestamptz,
  notified_at   timestamptz,
  seen_at       timestamptz,
  dismissed_at  timestamptz,
  shared_at     timestamptz,
  PRIMARY KEY (user_id, year)
);
CREATE INDEX IF NOT EXISTS user_year_recap_notify ON public.user_year_recap (year, notify_at)
  WHERE status = 'ready' AND notified_at IS NULL;

-- 2) Stories are deleted 24 hours after they are posted, so the year keeps its own count:
--    stories posted, the most views one story had (counted by the sweeper before it removes the
--    row) and when that story was posted.
CREATE TABLE IF NOT EXISTS public.story_year_counts (
  user_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  year        integer NOT NULL CHECK (year BETWEEN 2026 AND 2100),
  stories     integer NOT NULL DEFAULT 0 CHECK (stories >= 0),
  best_views  integer NOT NULL DEFAULT 0 CHECK (best_views >= 0),
  best_at     timestamptz,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, year)
);

-- 3) "Arkadaşlarımın Yılın'ında görünme": other people's recaps write "Bir arkadaşın" instead of
--    this person's name and photo.
CREATE TABLE IF NOT EXISTS public.year_recap_prefs (
  user_id     uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  hide_me     boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- 4) Batch progress (one row per year): the cursor survives a restart, finished_at stops the job.
CREATE TABLE IF NOT EXISTS public.year_recap_runs (
  year         integer PRIMARY KEY CHECK (year BETWEEN 2026 AND 2100),
  cursor_id    uuid,
  users_done   integer NOT NULL DEFAULT 0 CHECK (users_done >= 0),
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  ranked_at    timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_year_recap ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_year_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.year_recap_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.year_recap_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_year_recap FROM anon, authenticated;
REVOKE ALL ON TABLE public.story_year_counts FROM anon, authenticated;
REVOKE ALL ON TABLE public.year_recap_prefs FROM anon, authenticated;
REVOKE ALL ON TABLE public.year_recap_runs FROM anon, authenticated;
GRANT ALL ON TABLE public.user_year_recap TO service_role;
GRANT ALL ON TABLE public.story_year_counts TO service_role;
GRANT ALL ON TABLE public.year_recap_prefs TO service_role;
GRANT ALL ON TABLE public.year_recap_runs TO service_role;

-- 5) Who gets a recap: real accounts (not deleted, not banned, not admin) with at least p_min_days
--    active days in the period, paged by id after p_after.
CREATE OR REPLACE FUNCTION public.year_recap_candidates(p_from date, p_to date, p_after uuid DEFAULT NULL, p_limit integer DEFAULT 25, p_min_days integer DEFAULT 10)
RETURNS TABLE (user_id uuid, active_days integer)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT u.id, d.n::integer
    FROM public.users u
    JOIN LATERAL (
      SELECT count(*) AS n FROM public.user_active_days a
       WHERE a.user_id = u.id AND a.day >= p_from AND a.day <= p_to
    ) d ON true
   WHERE (p_after IS NULL OR u.id > p_after)
     AND d.n >= greatest(1, coalesce(p_min_days, 10))
     AND u.deleted_at IS NULL
     AND coalesce(u.is_banned, false) = false
     AND coalesce(u.is_admin, false) = false
     AND lower(coalesce(u.username, '')) <> 'admin'
   ORDER BY u.id
   LIMIT greatest(1, least(coalesce(p_limit, 25), 200));
$$;

-- 6) The raw facts of one person in [p_from, p_to) (VOLATILE: it fills two temp tables). Every
--    time is Istanbul wall clock. Voice rows
--    are capped at 12 hours (same rule as auto_badge_voice_sessions). Returns jsonb:
--    { activeDays, msg: { total, months[12], hours[24], week[7], busyDay, busyCount, first },
--      voice: { seconds, months[12], hours[24], week[7], longest },
--      peers: [{ id, dm, dmCalls, longest, group }], servers: { joined, ids[], top: { id, seconds } },
--      reactions: [{ e, n }], badges: [ids], coins, streak: {...}, stories: { count, bestViews, bestAt } }
CREATE OR REPLACE FUNCTION public.year_recap_facts(p_user uuid, p_from timestamptz, p_to timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
SET timezone = 'UTC'
AS $$
DECLARE
  v_from_day date := (p_from AT TIME ZONE 'Europe/Istanbul')::date;
  v_to_day date := ((p_to - interval '1 second') AT TIME ZONE 'Europe/Istanbul')::date;
  v_year integer := extract(year FROM (p_from AT TIME ZONE 'Europe/Istanbul'))::integer;
  v_active integer;
  v_msg jsonb;
  v_first jsonb;
  v_voice jsonb;
  v_peers jsonb;
  v_servers jsonb;
  v_reactions jsonb;
  v_badges jsonb;
  v_coins bigint;
  v_streak jsonb;
  v_stories jsonb;
BEGIN
  SELECT count(*) INTO v_active FROM public.user_active_days a
   WHERE a.user_id = p_user AND a.day >= v_from_day AND a.day <= v_to_day;

  -- Messages the person SENT (DM, group, server channel): local timestamps only.
  CREATE TEMP TABLE IF NOT EXISTS yr_msgs (at timestamp, kind text, peer uuid, group_id uuid) ON COMMIT DROP;
  TRUNCATE yr_msgs;
  INSERT INTO yr_msgs
    SELECT d.created_at::timestamptz AT TIME ZONE 'Europe/Istanbul', 'dm', d.to_user_id, NULL
      FROM public.dm_messages d
     WHERE d.from_user_id = p_user AND d.created_at::timestamptz >= p_from AND d.created_at::timestamptz < p_to
       AND (d.media_type IS NULL OR d.media_type NOT IN ('poke', 'poll_end'))
       AND (d.content IS NULL OR left(d.content, 1) <> '{' OR position('"call_summary"' IN d.content) = 0);
  INSERT INTO yr_msgs
    SELECT g.created_at::timestamptz AT TIME ZONE 'Europe/Istanbul', 'group', NULL, g.group_id
      FROM public.group_messages g
     WHERE g.sender_id = p_user AND g.created_at::timestamptz >= p_from AND g.created_at::timestamptz < p_to
       AND coalesce(g.message_type, 'text') NOT IN ('call_summary', 'system');
  INSERT INTO yr_msgs
    SELECT s.created_at::timestamptz AT TIME ZONE 'Europe/Istanbul', 'server', NULL, NULL
      FROM public.server_messages s
     WHERE s.sender_id = p_user AND s.created_at::timestamptz >= p_from AND s.created_at::timestamptz < p_to
       AND coalesce(s.message_type, 'text') = 'text';

  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM yr_msgs),
    'months', (SELECT jsonb_agg(coalesce(c.n, 0) ORDER BY m.m) FROM generate_series(1, 12) m(m)
                 LEFT JOIN (SELECT extract(month FROM at)::int AS mm, count(*) AS n FROM yr_msgs GROUP BY 1) c ON c.mm = m.m),
    'hours', (SELECT jsonb_agg(coalesce(c.n, 0) ORDER BY hh.h) FROM generate_series(0, 23) hh(h)
                 LEFT JOIN (SELECT extract(hour FROM at)::int AS h, count(*) AS n FROM yr_msgs GROUP BY 1) c ON c.h = hh.h),
    'week', (SELECT jsonb_agg(coalesce(c.n, 0) ORDER BY w.w) FROM generate_series(1, 7) w(w)
                 LEFT JOIN (SELECT extract(isodow FROM at)::int AS dw, count(*) AS n FROM yr_msgs GROUP BY 1) c ON c.dw = w.w),
    'busy', (SELECT jsonb_build_object('day', to_char(x.d, 'YYYY-MM-DD'), 'n', x.n) FROM (
                 SELECT at::date AS d, count(*) AS n FROM yr_msgs GROUP BY 1 ORDER BY 2 DESC, 1 ASC LIMIT 1) x)
  ) INTO v_msg;

  SELECT jsonb_build_object('at', to_char(m.at, 'YYYY-MM-DD"T"HH24:MI'), 'kind', m.kind, 'peer', m.peer, 'group', m.group_id,
                            'groupName', (SELECT gr.name FROM public.groups gr WHERE gr.id = m.group_id))
    INTO v_first
    FROM yr_msgs m ORDER BY m.at ASC LIMIT 1;

  -- Voice: DM calls (both sides), group call seats (calls with 2+ people), server voice.
  CREATE TEMP TABLE IF NOT EXISTS yr_voice (s timestamp, e timestamp, secs integer, kind text, peer uuid, call_id uuid, server_id uuid) ON COMMIT DROP;
  TRUNCATE yr_voice;
  INSERT INTO yr_voice
    SELECT c.started_at::timestamptz AT TIME ZONE 'Europe/Istanbul',
           least(coalesce(c.ended_at, c.started_at + make_interval(secs => c.duration_seconds)), c.started_at + interval '12 hours')::timestamptz AT TIME ZONE 'Europe/Istanbul',
           least(43200, greatest(0, c.duration_seconds))::integer, 'dm',
           CASE WHEN c.caller_id = p_user THEN c.callee_id ELSE c.caller_id END, NULL, NULL
      FROM public.dm_calls c
     WHERE (c.caller_id = p_user OR c.callee_id = p_user)
       AND c.status = 'completed' AND c.duration_seconds > 0 AND c.started_at IS NOT NULL
       AND c.started_at::timestamptz >= p_from AND c.started_at::timestamptz < p_to;
  INSERT INTO yr_voice
    SELECT p.joined_at::timestamptz AT TIME ZONE 'Europe/Istanbul',
           least(p.left_at, p.joined_at + interval '12 hours')::timestamptz AT TIME ZONE 'Europe/Istanbul',
           least(43200, greatest(0, extract(epoch FROM (p.left_at::timestamptz - p.joined_at::timestamptz))))::integer, 'group', NULL, p.call_id, NULL
      FROM public.group_call_participants p
      JOIN public.group_calls g ON g.id = p.call_id AND g.participant_count >= 2
     WHERE p.user_id = p_user AND p.joined_at IS NOT NULL AND p.left_at > p.joined_at
       AND p.joined_at::timestamptz >= p_from AND p.joined_at::timestamptz < p_to;
  INSERT INTO yr_voice
    SELECT v.joined_at::timestamptz AT TIME ZONE 'Europe/Istanbul',
           least(v.left_at::timestamptz, v.joined_at::timestamptz + interval '12 hours') AT TIME ZONE 'Europe/Istanbul',
           least(43200, greatest(0, coalesce(v.duration_seconds, extract(epoch FROM (v.left_at::timestamptz - v.joined_at::timestamptz)))::integer))::integer,
           'server', NULL, NULL, v.server_id
      FROM public.server_voice_sessions v
     WHERE v.user_id = p_user AND v.joined_at IS NOT NULL AND v.left_at > v.joined_at
       AND v.joined_at::timestamptz >= p_from AND v.joined_at::timestamptz < p_to;

  SELECT jsonb_build_object(
    'seconds', (SELECT coalesce(sum(secs), 0) FROM yr_voice),
    'months', (SELECT jsonb_agg(coalesce(c.n, 0) ORDER BY m.m) FROM generate_series(1, 12) m(m)
                 LEFT JOIN (SELECT extract(month FROM s)::int AS mm, sum(secs) AS n FROM yr_voice GROUP BY 1) c ON c.mm = m.m),
    'hours', (SELECT jsonb_agg(coalesce(c.n, 0) ORDER BY hh.h) FROM generate_series(0, 23) hh(h)
                 LEFT JOIN (SELECT extract(hour FROM s)::int AS h, sum(secs) AS n FROM yr_voice GROUP BY 1) c ON c.h = hh.h),
    'week', (SELECT jsonb_agg(coalesce(c.n, 0) ORDER BY w.w) FROM generate_series(1, 7) w(w)
                 LEFT JOIN (SELECT extract(isodow FROM s)::int AS dw, sum(secs) AS n FROM yr_voice GROUP BY 1) c ON c.dw = w.w),
    'longest', (SELECT coalesce(max(secs), 0) FROM yr_voice)
  ) INTO v_voice;

  -- People: DM messages both ways, DM call seconds + longest DM call, shared group call seconds.
  WITH dm AS (
    SELECT CASE WHEN d.from_user_id = p_user THEN d.to_user_id ELSE d.from_user_id END AS peer, count(*) AS n
      FROM public.dm_messages d
     WHERE (d.from_user_id = p_user OR d.to_user_id = p_user)
       AND d.created_at::timestamptz >= p_from AND d.created_at::timestamptz < p_to
       AND (d.media_type IS NULL OR d.media_type NOT IN ('poke', 'poll_end'))
     GROUP BY 1
  ), calls AS (
    SELECT peer, sum(secs) AS secs, max(secs) AS longest FROM yr_voice WHERE kind = 'dm' AND peer IS NOT NULL GROUP BY 1
  ), grp AS (
    SELECT q.user_id AS peer,
           sum(least(43200, greatest(0, extract(epoch FROM (least(p.left_at, q.left_at)::timestamptz - greatest(p.joined_at, q.joined_at)::timestamptz))))) AS secs
      FROM public.group_call_participants p
      JOIN public.group_call_participants q ON q.call_id = p.call_id AND q.user_id <> p.user_id
     WHERE p.user_id = p_user AND p.joined_at IS NOT NULL AND p.left_at > p.joined_at
       AND q.joined_at IS NOT NULL AND q.left_at > q.joined_at
       AND p.joined_at::timestamptz >= p_from AND p.joined_at::timestamptz < p_to
     GROUP BY 1
  ), ids AS (
    SELECT peer FROM dm UNION SELECT peer FROM calls UNION SELECT peer FROM grp
  ), fr AS (
    SELECT f.friend_id AS peer FROM public.friendships f WHERE f.user_id = p_user AND f.status = 'accepted'
    UNION SELECT f.user_id FROM public.friendships f WHERE f.friend_id = p_user AND f.status = 'accepted'
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.peer, 'dm', x.dm, 'dmCalls', x.dmc, 'longest', x.lg, 'group', x.gs)
                            ORDER BY (x.dmc + x.gs) DESC, x.dm DESC), '[]'::jsonb)
    INTO v_peers
    FROM (
      SELECT i.peer, coalesce(dm.n, 0) AS dm, coalesce(c.secs, 0)::bigint AS dmc, coalesce(c.longest, 0)::bigint AS lg,
             coalesce(grp.secs, 0)::bigint AS gs
        FROM ids i
        JOIN fr ON fr.peer = i.peer
        LEFT JOIN dm ON dm.peer = i.peer
        LEFT JOIN calls c ON c.peer = i.peer
        LEFT JOIN grp ON grp.peer = i.peer
       WHERE i.peer IS NOT NULL AND i.peer <> p_user
       ORDER BY (coalesce(c.secs, 0) + coalesce(grp.secs, 0)) DESC, coalesce(dm.n, 0) DESC
       LIMIT 12
    ) x;

  -- Servers joined in the period, and the one with the most voice time.
  SELECT jsonb_build_object(
    'joined', (SELECT count(*) FROM public.server_members m WHERE m.user_id = p_user AND m.joined_at >= p_from AND m.joined_at < p_to),
    'ids', (SELECT coalesce(jsonb_agg(z.server_id ORDER BY z.joined_at), '[]'::jsonb) FROM (
              SELECT m.server_id, m.joined_at FROM public.server_members m
               WHERE m.user_id = p_user AND m.joined_at >= p_from AND m.joined_at < p_to
               ORDER BY m.joined_at LIMIT 9) z),
    'top', (SELECT jsonb_build_object('id', t.server_id, 'seconds', t.secs) FROM (
              SELECT server_id, sum(secs) AS secs FROM yr_voice WHERE kind = 'server' AND server_id IS NOT NULL
               GROUP BY 1 ORDER BY 2 DESC LIMIT 1) t)
  ) INTO v_servers;

  -- Reactions the person left (emoji only).
  SELECT coalesce(jsonb_agg(jsonb_build_object('e', r.emoji, 'n', r.n) ORDER BY r.n DESC, r.emoji), '[]'::jsonb)
    INTO v_reactions
    FROM (SELECT emoji, count(*) AS n FROM public.reactions
           WHERE user_id = p_user AND created_at >= p_from AND created_at < p_to AND emoji IS NOT NULL
           GROUP BY emoji ORDER BY count(*) DESC, emoji LIMIT 8) r;

  -- Special badges given in the period and still held.
  SELECT coalesce(jsonb_agg(b.badge_id ORDER BY b.granted_at), '[]'::jsonb) INTO v_badges
    FROM public.user_special_badges b
   WHERE b.user_id = p_user AND b.revoked_at IS NULL AND b.granted_at >= p_from AND b.granted_at < p_to;

  -- DesCoin earned: positive ledger rows, admin grants / revokes and refunds left out.
  SELECT coalesce(sum(l.amount), 0) INTO v_coins
    FROM public.descoin_ledger l
   WHERE l.user_id = p_user AND l.amount > 0 AND l.created_at >= p_from AND l.created_at < p_to
     AND l.reason NOT IN ('admin_grant', 'admin_revoke', 'shop_refund') AND l.reason NOT LIKE '%refund%';

  -- Longest DM streak and the friend it was with; the pair row gives its dates when it is the
  -- live chain or the last broken one.
  SELECT jsonb_build_object('best', su.best, 'with', su.best_with, 'show', su.show_best,
           'pair', (SELECT jsonb_build_object('count', st.count, 'best', st.best, 'startedOn', st.started_on, 'lastDay', st.last_day,
                                              'brokenStartedOn', st.broken_started_on, 'brokenLastDay', st.broken_last_day)
                      FROM public.shared_streaks st
                     WHERE st.user_a = least(p_user, su.best_with) AND st.user_b = greatest(p_user, su.best_with)))
    INTO v_streak
    FROM public.dm_streak_users su WHERE su.user_id = p_user;

  -- Stories: the year counter plus what is still in the table (stories live 24 hours).
  SELECT jsonb_build_object(
    'counted', coalesce((SELECT c.stories FROM public.story_year_counts c WHERE c.user_id = p_user AND c.year = v_year), 0),
    'live', (SELECT count(*) FROM public.stories s WHERE s.user_id = p_user AND s.created_at >= p_from AND s.created_at < p_to),
    'bestViews', greatest(
      coalesce((SELECT c.best_views FROM public.story_year_counts c WHERE c.user_id = p_user AND c.year = v_year), 0),
      coalesce((SELECT max(n) FROM (SELECT count(*) AS n FROM public.story_views w JOIN public.stories s ON s.id = w.story_id
                                     WHERE s.user_id = p_user AND s.created_at >= p_from AND s.created_at < p_to GROUP BY w.story_id) vv), 0)),
    'bestAt', (SELECT to_char(c.best_at AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') FROM public.story_year_counts c WHERE c.user_id = p_user AND c.year = v_year)
  ) INTO v_stories;

  RETURN jsonb_build_object(
    'activeDays', v_active,
    'msg', v_msg || jsonb_build_object('first', v_first),
    'voice', v_voice,
    'peers', v_peers,
    'servers', v_servers,
    'reactions', v_reactions,
    'badges', v_badges,
    'coins', v_coins,
    'streak', v_streak,
    'stories', v_stories
  );
END;
$$;

-- 7) Percentile ranks once the pass is done: topPct = share of recaps (in %) at or above this
--    person's voice minutes / messages (rank 1 of 100 = top 1 %). Null when the number is 0.
CREATE OR REPLACE FUNCTION public.year_recap_rank(p_year integer)
RETURNS integer
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_n integer;
BEGIN
  WITH base AS (
    SELECT r.user_id,
           coalesce((r.data -> 'voice' ->> 'minutes')::numeric, 0) AS vm,
           coalesce((r.data -> 'msg' ->> 'total')::numeric, 0) AS mt
      FROM public.user_year_recap r WHERE r.year = p_year AND r.status = 'ready'
  ), ranked AS (
    SELECT user_id, vm, mt,
           rank() OVER (ORDER BY vm DESC) AS vr, rank() OVER (ORDER BY mt DESC) AS mr, count(*) OVER () AS n
      FROM base
  )
  UPDATE public.user_year_recap r
     SET data = r.data || jsonb_build_object('ranks', jsonb_build_object(
                 'voicePct', CASE WHEN x.vm > 0 THEN greatest(1, ceil(100.0 * x.vr / x.n))::int END,
                 'msgPct', CASE WHEN x.mt > 0 THEN greatest(1, ceil(100.0 * x.mr / x.n))::int END,
                 'of', x.n))
    FROM ranked x
   WHERE r.user_id = x.user_id AND r.year = p_year;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  UPDATE public.year_recap_runs SET ranked_at = now(), updated_at = now() WHERE year = p_year;
  RETURN v_n;
END;
$$;

-- 8) A story was posted (p_views null) or is about to be swept with p_views views: one atomic
--    upsert of the year counter.
CREATE OR REPLACE FUNCTION public.year_recap_note_story(p_user uuid, p_year integer, p_views integer DEFAULT NULL, p_at timestamptz DEFAULT now())
RETURNS void
LANGUAGE sql
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.story_year_counts AS c (user_id, year, stories, best_views, best_at, updated_at)
  VALUES (p_user, p_year, CASE WHEN p_views IS NULL THEN 1 ELSE 0 END, greatest(0, coalesce(p_views, 0)),
          CASE WHEN coalesce(p_views, 0) > 0 THEN p_at END, now())
  ON CONFLICT (user_id, year) DO UPDATE SET
    stories = c.stories + CASE WHEN p_views IS NULL THEN 1 ELSE 0 END,
    best_at = CASE WHEN coalesce(p_views, 0) > c.best_views THEN p_at ELSE c.best_at END,
    best_views = greatest(c.best_views, coalesce(p_views, 0)),
    updated_at = now();
$$;

REVOKE ALL ON FUNCTION public.year_recap_candidates(date, date, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.year_recap_facts(uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.year_recap_rank(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.year_recap_note_story(uuid, integer, integer, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.year_recap_candidates(date, date, uuid, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.year_recap_facts(uuid, timestamptz, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.year_recap_rank(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.year_recap_note_story(uuid, integer, integer, timestamptz) TO service_role;
