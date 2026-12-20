-- Geçici sesli odalar (owner pick draft A "Kanalın altında açılan odalar",
-- docs/design/temp-voice-rooms/). Additive only; the backend works before this is applied
-- (GET answers ready:false, writes 503 not_ready, voice channels behave as before).
--
-- A creator ("Oda oluştur") is a voice channel with temp_creator set (its config:
-- template, placement, categoryId, userLimit, emptyMode, perms). Joining it opens a room:
-- a voice channel with temp_room = true, owned by temp_owner_id, numbered per creator,
-- whose own overwrites are a copy of the creator's rules (written by the backend).
-- temp_locked / temp_hidden strip CONNECT / VIEW_CHANNEL for everyone except the owner,
-- the people in the room and temp_invited. temp_empty_since = the last seat left (after the
-- 45 s reconnect grace); the room is deleted after the creator's empty delay.
-- server_channels is read and written by the service role only (no anon / authenticated
-- grants are added here).

alter table public.server_channels
  add column if not exists temp_creator jsonb,
  add column if not exists temp_room boolean not null default false,
  add column if not exists temp_parent_id uuid references public.server_channels(id) on delete set null,
  add column if not exists temp_owner_id uuid references public.users(id) on delete set null,
  add column if not exists temp_number integer,
  add column if not exists temp_locked boolean not null default false,
  add column if not exists temp_hidden boolean not null default false,
  add column if not exists temp_invited uuid[] not null default '{}',
  add column if not exists temp_empty_since timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'server_channels_temp_creator_shape') then
    alter table public.server_channels
      add constraint server_channels_temp_creator_shape
      check (temp_creator is null or (jsonb_typeof(temp_creator) = 'object' and pg_column_size(temp_creator) <= 4096)) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'server_channels_temp_invited_size') then
    alter table public.server_channels
      add constraint server_channels_temp_invited_size
      check (coalesce(array_length(temp_invited, 1), 0) <= 25) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'server_channels_temp_number_range') then
    alter table public.server_channels
      add constraint server_channels_temp_number_range
      check (temp_number is null or (temp_number between 1 and 1000)) not valid;
  end if;
end $$;

-- Rooms of a server / of a creator, and the sweeper's scan.
create index if not exists idx_server_channels_temp_rooms
  on public.server_channels (server_id, temp_parent_id)
  where temp_room = true;

-- One owned room per person per server.
create index if not exists idx_server_channels_temp_owner
  on public.server_channels (server_id, temp_owner_id)
  where temp_room = true;

comment on column public.server_channels.temp_creator is 'Geçici odalar: creator config (template, placement, categoryId, userLimit, emptyMode, perms); null = not a creator.';
comment on column public.server_channels.temp_room is 'Geçici odalar: true for a temporary room opened from a creator.';
