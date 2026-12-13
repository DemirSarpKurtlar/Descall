-- Server rules screening (owner pick draft A "Kapıda kabul", docs/design/rules-screening/).
-- Additive only: nothing is dropped or rewritten. Before this runs the backend keeps the old
-- community gate (community_enabled + rules_text + no rules_accepted_at) and the settings
-- save stores rules_text only (backend/lib/rulesScreening).
--
-- Only members who join while rules_screening is on get rules_pending = true (set by the
-- join insert); turning the switch on later never locks existing members. "Everyone accepts
-- again" bumps rules_version and marks the non-exempt members explicitly.

alter table public.servers
  add column if not exists rules_screening boolean not null default false,
  add column if not exists rules jsonb,
  add column if not exists rules_version integer not null default 0,
  add column if not exists rules_updated_at timestamptz;

alter table public.server_members
  add column if not exists rules_pending boolean not null default false,
  add column if not exists rules_accepted_at timestamptz,
  add column if not exists rules_accepted_version integer;

-- At most 15 rules; the shape ({ id, title, detail }) is checked by the backend.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'servers_rules_is_array') then
    alter table public.servers
      add constraint servers_rules_is_array
      check (rules is null or (jsonb_typeof(rules) = 'array' and jsonb_array_length(rules) <= 15)) not valid;
  end if;
end $$;

-- Acceptance list (Ayarlar > Kurallar "Kimler kabul etti"): pending newest first, accepted newest first.
create index if not exists server_members_rules_pending_idx
  on public.server_members (server_id, joined_at desc)
  where rules_pending;

create index if not exists server_members_rules_accepted_idx
  on public.server_members (server_id, rules_accepted_at desc)
  where rules_accepted_at is not null;
