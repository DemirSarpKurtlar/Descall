-- Minimal copy of the production tables the Descall Yılın migration reads
-- (supabase/migrations/20261219a_descall_year.sql), for test/yearRecap.db.test.cjs.
-- Column names and types follow the real schema (dm_calls / group_call_participants keep UTC
-- "timestamp without time zone", everything else timestamptz).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.users (id uuid PRIMARY KEY, username text, display_name text, is_admin boolean DEFAULT false, is_banned boolean DEFAULT false, deleted_at timestamptz);
CREATE TABLE IF NOT EXISTS public.user_active_days (user_id uuid REFERENCES public.users(id) ON DELETE CASCADE, day date, PRIMARY KEY (user_id, day));
CREATE TABLE IF NOT EXISTS public.dm_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), from_user_id uuid, to_user_id uuid, content text, media_type text, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS public.groups (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text);
CREATE TABLE IF NOT EXISTS public.group_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), group_id uuid, sender_id uuid, content text, media_type text, message_type text DEFAULT 'text', created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS public.server_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), server_id uuid, channel_id uuid, sender_id uuid, content text, media_type text, message_type text DEFAULT 'text', created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS public.dm_calls (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), caller_id uuid, callee_id uuid, status text, started_at timestamp, ended_at timestamp, duration_seconds integer);
CREATE TABLE IF NOT EXISTS public.group_calls (id uuid PRIMARY KEY, participant_count integer);
CREATE TABLE IF NOT EXISTS public.group_call_participants (call_id uuid, user_id uuid, joined_at timestamp, left_at timestamp);
CREATE TABLE IF NOT EXISTS public.server_voice_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), server_id uuid, channel_id uuid, user_id uuid, joined_at timestamptz, left_at timestamptz, duration_seconds integer);
CREATE TABLE IF NOT EXISTS public.friendships (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, friend_id uuid, status text);
CREATE TABLE IF NOT EXISTS public.server_members (server_id uuid, user_id uuid, joined_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.reactions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), message_id text, user_id uuid, emoji text, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS public.user_special_badges (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, badge_id text, granted_at timestamptz DEFAULT now(), revoked_at timestamptz);
CREATE TABLE IF NOT EXISTS public.descoin_ledger (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, amount integer, reason text, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS public.dm_streak_users (user_id uuid PRIMARY KEY, best integer DEFAULT 0, best_with uuid, show_best boolean DEFAULT true);
CREATE TABLE IF NOT EXISTS public.shared_streaks (user_a uuid, user_b uuid, status text, count integer, best integer, last_day date, started_on date, broken_started_on date, broken_last_day date);
CREATE TABLE IF NOT EXISTS public.stories (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS public.story_views (story_id uuid, viewer_id uuid);
