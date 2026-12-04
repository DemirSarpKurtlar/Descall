-- Server emoji and stickers (feature gaps #2, Descall+ level slots 100 / 150 / 250, stickers at
-- level 3). Additive only: two new tables, no change to existing tables.
--   server_emojis     one row per custom emoji of a server   (message token <:name:id> / <a:name:id>)
--   server_stickers   one row per sticker of a server         (whole-message token <sticker:name:id>)
-- Images live in the existing public `media` bucket under server-expressions/<server>/<kind>/<id>.webp
-- (storage_path); the API builds the public URL. Written and read by the backend (service role)
-- only, like the neighbouring server tables: RLS on with no policies, no anon / authenticated access.
-- Names: 2-32 of A-Z a-z 0-9 _, unique per server (the API also refuses a case-only clash).
-- Rows go with their server (on delete cascade); lib/serverDeletion.js removes the images.
-- Reverse: drop table public.server_stickers; drop table public.server_emojis;

create table if not exists public.server_emojis (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers (id) on delete cascade,
  name text not null check (name ~ '^[A-Za-z0-9_]{2,32}$'),
  storage_path text not null check (char_length(storage_path) between 1 and 300),
  animated boolean not null default false,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint server_emojis_server_name_key unique (server_id, name)
);

create table if not exists public.server_stickers (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers (id) on delete cascade,
  name text not null check (name ~ '^[A-Za-z0-9_]{2,32}$'),
  storage_path text not null check (char_length(storage_path) between 1 and 300),
  animated boolean not null default false,
  description text check (description is null or char_length(description) <= 100),
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint server_stickers_server_name_key unique (server_id, name)
);

create index if not exists server_emojis_server_created_idx on public.server_emojis (server_id, created_at);
create index if not exists server_stickers_server_created_idx on public.server_stickers (server_id, created_at);
create index if not exists server_emojis_created_by_idx on public.server_emojis (created_by);
create index if not exists server_stickers_created_by_idx on public.server_stickers (created_by);

alter table public.server_emojis enable row level security;
alter table public.server_stickers enable row level security;
revoke all on table public.server_emojis from anon, authenticated;
revoke all on table public.server_stickers from anon, authenticated;
grant all on table public.server_emojis to service_role;
grant all on table public.server_stickers to service_role;
