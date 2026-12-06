-- Server emoji and stickers, draft C extras (docs/design/server-emoji/draft-c.*).
-- Additive only: two new columns with defaults, three new tables, one function. Nothing is
-- dropped or rewritten; 20261204a_server_expressions.sql must run first.
--   server_emojis.use_count / server_stickers.use_count   "64 kullanım" / "23 gönderim" in the panel
--   server_expression_archive    a deleted emoji / sticker kept 7 days so "Geri al" can restore it
--                                (same id, same image; lib/serverExpressions/extras.js purges it)
--   server_expression_favorites  pinned emoji (picker start) and starred stickers, per account
--   server_emoji_request_state   what a manager did with a #emoji-istekleri message (added / dismissed)
--   server_expression_bump       +1 use for the ids a sent message carries (service role only)
-- Backend (service role) only, like the neighbouring server tables: RLS on with no policies,
-- no anon / authenticated access. The API answers ready:false / 503 not_ready before this runs.
-- Reverse:
--   drop function if exists public.server_expression_bump(text, uuid[]);
--   drop table if exists public.server_emoji_request_state;
--   drop table if exists public.server_expression_favorites;
--   drop table if exists public.server_expression_archive;
--   alter table public.server_stickers drop column if exists use_count;
--   alter table public.server_emojis drop column if exists use_count;

alter table public.server_emojis add column if not exists use_count bigint not null default 0;
alter table public.server_stickers add column if not exists use_count bigint not null default 0;

create table if not exists public.server_expression_archive (
  id uuid primary key,
  kind text not null check (kind in ('emoji', 'sticker')),
  server_id uuid not null references public.servers (id) on delete cascade,
  name text not null check (name ~ '^[A-Za-z0-9_]{2,32}$'),
  storage_path text not null check (char_length(storage_path) between 1 and 300),
  animated boolean not null default false,
  description text check (description is null or char_length(description) <= 100),
  use_count bigint not null default 0,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_by uuid references public.users (id) on delete set null,
  deleted_at timestamptz not null default now(),
  purge_after timestamptz not null default (now() + interval '7 days')
);

create index if not exists server_expression_archive_server_idx on public.server_expression_archive (server_id, deleted_at desc);
create index if not exists server_expression_archive_purge_idx on public.server_expression_archive (purge_after);

create table if not exists public.server_expression_favorites (
  user_id uuid not null references public.users (id) on delete cascade,
  kind text not null check (kind in ('emoji', 'sticker')),
  item_id uuid not null,
  server_id uuid not null references public.servers (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, kind, item_id)
);

create index if not exists server_expression_favorites_user_idx on public.server_expression_favorites (user_id, created_at);

create table if not exists public.server_emoji_request_state (
  server_id uuid not null references public.servers (id) on delete cascade,
  message_id uuid not null,
  state text not null check (state in ('added', 'dismissed')),
  item_kind text check (item_kind is null or item_kind in ('emoji', 'sticker')),
  item_id uuid,
  decided_by uuid references public.users (id) on delete set null,
  decided_at timestamptz not null default now(),
  primary key (server_id, message_id)
);

create or replace function public.server_expression_bump(p_kind text, p_ids uuid[])
returns void
language plpgsql
set search_path = public
as $$
begin
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return;
  end if;
  if p_kind = 'sticker' then
    update public.server_stickers set use_count = use_count + 1 where id = any (p_ids[1:20]);
  else
    update public.server_emojis set use_count = use_count + 1 where id = any (p_ids[1:20]);
  end if;
end;
$$;

alter table public.server_expression_archive enable row level security;
alter table public.server_expression_favorites enable row level security;
alter table public.server_emoji_request_state enable row level security;
revoke all on table public.server_expression_archive from anon, authenticated;
revoke all on table public.server_expression_favorites from anon, authenticated;
revoke all on table public.server_emoji_request_state from anon, authenticated;
grant all on table public.server_expression_archive to service_role;
grant all on table public.server_expression_favorites to service_role;
grant all on table public.server_emoji_request_state to service_role;
revoke all on function public.server_expression_bump(text, uuid[]) from public, anon, authenticated;
grant execute on function public.server_expression_bump(text, uuid[]) to service_role;
