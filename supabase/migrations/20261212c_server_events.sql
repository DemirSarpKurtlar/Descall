-- Server events with reminders (docs/design/server-events/, owner pick draft A). Additive only:
-- three new tables, no change to existing tables.
--   server_events            one row per event (a weekly event is ONE row; the next occurrence is
--                            computed in the creator's time zone and kept in next_start_at)
--   server_event_interest    "İlgileniyorum" per member (the series, not one week)
--   server_event_reminders   claim table: one row per (event, occurrence, kind) so a reminder or a
--                            notice goes out once, even with several nodes
-- Covers live in the public `media` bucket under server-events/<server>/<event>.webp (cover_path);
-- lib/serverDeletion.js removes the folder. Written and read by the backend (service role) only,
-- like the neighbouring server tables: RLS on with no policies, no anon / authenticated access.
-- Rows go with their server (on delete cascade).
-- Before this migration the API answers lists with ready:false and writes with 503 not_ready.
-- Reverse: drop table public.server_event_reminders; drop table public.server_event_interest;
--          drop table public.server_events;

create table if not exists public.server_events (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers (id) on delete cascade,
  creator_id uuid references public.users (id) on delete set null,
  title text not null check (char_length(title) between 1 and 100),
  description text not null default '' check (char_length(description) <= 1000),
  location_kind text not null check (location_kind in ('voice', 'stage', 'external')),
  channel_id uuid references public.server_channels (id) on delete set null,
  location_text text check (location_text is null or char_length(location_text) <= 100),
  cover_path text check (cover_path is null or char_length(cover_path) between 1 and 300),
  cover_preset text check (cover_preset is null or cover_preset ~ '^[a-z]{2,16}$'),
  starts_at timestamptz not null,
  ends_at timestamptz,
  tz text not null default 'Europe/Istanbul' check (char_length(tz) between 1 and 64),
  repeat text not null default 'none' check (repeat in ('none', 'weekly')),
  repeat_until timestamptz,
  status text not null default 'scheduled' check (status in ('scheduled', 'live', 'ended', 'cancelled')),
  -- Start of the current / next occurrence (= starts_at for a one-off event).
  next_start_at timestamptz not null,
  -- When starts_at was last set: a reminder whose time was already past then is skipped.
  starts_set_at timestamptz not null default now(),
  -- Early start / early end of the current occurrence ("Etkinliği başlat" / "Etkinliği bitir").
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint server_events_location_check check (
    (location_kind = 'external' and channel_id is null and location_text is not null)
    or (location_kind in ('voice', 'stage'))
  ),
  constraint server_events_ends_check check (ends_at is null or ends_at > starts_at)
);

create index if not exists server_events_server_next_idx on public.server_events (server_id, next_start_at);
create index if not exists server_events_due_idx on public.server_events (next_start_at) where status in ('scheduled', 'live');
create index if not exists server_events_channel_idx on public.server_events (channel_id);
create index if not exists server_events_creator_idx on public.server_events (creator_id);

create table if not exists public.server_event_interest (
  event_id uuid not null references public.server_events (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  notify_before boolean not null default true,
  notify_start boolean not null default true,
  -- "Bu kez sustur": the occurrence (its start) this person skips.
  skip_occurrence timestamptz,
  primary key (event_id, user_id)
);

create index if not exists server_event_interest_user_idx on public.server_event_interest (user_id);

create table if not exists public.server_event_reminders (
  event_id uuid not null references public.server_events (id) on delete cascade,
  occurrence_start timestamptz not null,
  kind text not null check (kind in ('pre15', 'start', 'changed', 'cancelled')),
  claimed_at timestamptz not null default now(),
  sent integer not null default 0,
  primary key (event_id, occurrence_start, kind)
);

alter table public.server_events enable row level security;
alter table public.server_event_interest enable row level security;
alter table public.server_event_reminders enable row level security;
revoke all on table public.server_events from anon, authenticated;
revoke all on table public.server_event_interest from anon, authenticated;
revoke all on table public.server_event_reminders from anon, authenticated;
grant all on table public.server_events to service_role;
grant all on table public.server_event_interest to service_role;
grant all on table public.server_event_reminders to service_role;
