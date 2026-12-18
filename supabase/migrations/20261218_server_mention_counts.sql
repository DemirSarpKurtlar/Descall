-- Server mention counts that survive a restart (owner ask 17 Dec 2026: Discord-style server
-- indicators, "bahsetme varsa kırmızı işaret ... okununca simgesi gitsin").
--
-- Before this, the red mention count on a server tile / channel row lived only in the
-- client's memory (frontend/src/lib/serverMentions.js): closing the app, another device or
-- a reload lost it, while the white unread dot came back from server_channel_reads.
--
-- mention_count: pings of this member in this channel since it was last read
-- (@username, a role they hold, @everyone / @here, a reply to their message).
-- Reset to 0 by every "mark read" write, together with unread_count.
--
-- bump_channel_mentions(channel, users): +1 mention_count for each user, creating the row
-- when missing (unread_count 0: bump_channel_unread adds the unread on its own).
-- Only the backend (service role) calls it. The backend skips it while it does not exist.

alter table public.server_channel_reads
  add column if not exists mention_count integer not null default 0;

create or replace function public.bump_channel_mentions(p_channel_id uuid, p_user_ids uuid[])
returns integer
language sql
security definer
set search_path = ''
as $$
  with bumped as (
    insert into public.server_channel_reads as r (user_id, channel_id, unread_count, mention_count)
    select distinct u.user_id, p_channel_id, 0, 1
    from unnest(p_user_ids) as u(user_id)
    where u.user_id is not null and p_channel_id is not null
    on conflict (user_id, channel_id)
    do update set mention_count = greatest(r.mention_count, 0) + 1
    returning 1
  )
  select count(*)::integer from bumped;
$$;

revoke all on function public.bump_channel_mentions(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.bump_channel_mentions(uuid, uuid[]) to service_role;
