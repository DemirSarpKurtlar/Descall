-- DB load tuning (11 Dec 2026, "Supabase needs a restart almost every day").
-- Additive and reversible: only indexes, one storage parameter, RLS policy rewrites and
-- function search_path. No data changes. Undo statements are at the bottom.

-- 1) users: indexes for filters that ran as full table scans (pg_stat_statements:
--    created_at >= ... ~99k counts, joined_via_invite_code / referred_by ~25k).
create index if not exists users_created_at_idx on public.users (created_at);
create index if not exists users_joined_via_invite_code_idx on public.users (joined_via_invite_code)
  where joined_via_invite_code is not null;
create index if not exists users_referred_by_idx on public.users (referred_by)
  where referred_by is not null;

-- 2) users: let last_seen / descoin_balance updates stay HOT (no index rewrite per update).
--    users_last_seen_idx made every last_seen write touch all ~20 users indexes; the reads it
--    served scan a ~1.3k row table in about a millisecond without it.
drop index if exists public.users_last_seen_idx;
drop index if exists public.idx_users_username;            -- same as unique users_username_key
drop index if exists public.idx_users_online_status;       -- never used
drop index if exists public.users_signup_invite_code_idx;  -- never used
alter table public.users set (fillfactor = 85);

-- 3) Exact duplicate indexes (Supabase advisor 0009).
drop index if exists public.idx_announcements_active;   -- = idx_announcements_is_active
drop index if exists public.idx_friendships_friend;     -- = idx_friendships_friend_id
drop index if exists public.idx_friendships_user;       -- = idx_friendships_user_id
drop index if exists public.idx_error_logs_timestamp;   -- = idx_error_logs_time

-- 4) RLS (advisors 0003 / 0006). The app talks to the database only through the backend's
--    service_role, which bypasses RLS, and anon has no table grants, so these policies do not
--    change what the app can do. Rewritten so auth.uid() is evaluated once per statement, and the
--    always-true reaction policies that made the others meaningless are dropped.
drop policy if exists "Admins can create announcements" on public.announcements;
create policy "Admins can create announcements" on public.announcements for insert to authenticated
  with check (exists (select 1 from public.users u where u.id = (select auth.uid()) and (u.is_admin = true or u.username = 'admin')));
drop policy if exists "Admins can update announcements" on public.announcements;
create policy "Admins can update announcements" on public.announcements for update to authenticated
  using (exists (select 1 from public.users u where u.id = (select auth.uid()) and (u.is_admin = true or u.username = 'admin')));
drop policy if exists "Admins can delete announcements" on public.announcements;
create policy "Admins can delete announcements" on public.announcements for delete to authenticated
  using (exists (select 1 from public.users u where u.id = (select auth.uid()) and (u.is_admin = true or u.username = 'admin')));

drop policy if exists "Users can create own friendships" on public.friendships;
create policy "Users can create own friendships" on public.friendships for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists "Users can delete own friendships" on public.friendships;
create policy "Users can delete own friendships" on public.friendships for delete to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "Users can view own friendships" on public.friendships;
create policy "Users can view own friendships" on public.friendships for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists message_replies_insert on public.message_replies;
create policy message_replies_insert on public.message_replies for insert
  with check (sender_id = (select auth.uid()));
drop policy if exists message_replies_select_dm on public.message_replies;
drop policy if exists message_replies_select_group on public.message_replies;
drop policy if exists message_replies_select on public.message_replies;
create policy message_replies_select on public.message_replies for select using (
  (conversation_type = 'dm' and (conversation_id like ((select auth.uid())::text || '-%') or conversation_id like ('%-' || (select auth.uid())::text)))
  or (conversation_type = 'group' and exists (select 1 from public.group_members gm
        where gm.group_id = (message_replies.conversation_id)::uuid and gm.user_id = (select auth.uid())))
);

drop policy if exists reactions_delete_own on public.reactions;   -- was: using (true)
drop policy if exists reactions_insert_own on public.reactions;   -- was: with check (true)
drop policy if exists reactions_select_all on public.reactions;   -- was: using (true)
drop policy if exists reactions_update_own on public.reactions;   -- was: using (true)
drop policy if exists reactions_delete on public.reactions;
create policy reactions_delete on public.reactions for delete using (user_id = (select auth.uid()));
drop policy if exists reactions_insert on public.reactions;
create policy reactions_insert on public.reactions for insert with check (user_id = (select auth.uid()));
drop policy if exists reactions_select_dm on public.reactions;
drop policy if exists reactions_select_group on public.reactions;
drop policy if exists reactions_select on public.reactions;
create policy reactions_select on public.reactions for select using (
  (conversation_type = 'dm' and (conversation_id like ((select auth.uid())::text || '-%') or conversation_id like ('%-' || (select auth.uid())::text)))
  or (conversation_type = 'group' and exists (select 1 from public.group_members gm
        where gm.group_id = (reactions.conversation_id)::uuid and gm.user_id = (select auth.uid())))
);

do $$ begin
  if to_regclass('public.subscription_events') is not null then
    drop policy if exists subscription_events_select_own on public.subscription_events;
    create policy subscription_events_select_own on public.subscription_events for select to authenticated
      using (user_id = (select auth.uid()));
  end if;
  if to_regclass('public.user_subscriptions') is not null then
    drop policy if exists user_subscriptions_select_own on public.user_subscriptions;
    create policy user_subscriptions_select_own on public.user_subscriptions for select to authenticated
      using (user_id = (select auth.uid()));
  end if;
end $$;

-- 5) Advisor 0011: fixed search_path.
do $$ begin
  if to_regprocedure('public.dm_streak_milestone_list()') is not null then
    alter function public.dm_streak_milestone_list() set search_path = public, pg_temp;
  end if;
  if to_regprocedure('public.dm_streak_restore_deadline(date)') is not null then
    alter function public.dm_streak_restore_deadline(date) set search_path = public, pg_temp;
  end if;
end $$;

-- Undo (only if needed):
--   create index users_last_seen_idx on public.users (last_seen desc) where last_seen is not null;
--   create index idx_users_username on public.users (username);
--   create index idx_users_online_status on public.users (online_status) where online_status = 'online';
--   create index users_signup_invite_code_idx on public.users (signup_invite_kind, signup_invite_code) where signup_invite_code is not null;
--   alter table public.users reset (fillfactor);
--   drop index users_created_at_idx; drop index users_joined_via_invite_code_idx; drop index users_referred_by_idx;
