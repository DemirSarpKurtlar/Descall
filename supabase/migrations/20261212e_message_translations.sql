-- Message translation (owner pick draft A "Yerinde çeviri", docs/design/message-translate/).
-- Additive. NOT APPLIED yet: before it the backend translates from its in-memory cache only
-- (lib/messageTranslate/store.js pauses the table 10 min with one warning) and sends
-- messages without `lang` (lib/messageTranslate/lang.js retries the insert without it).
--
-- 1. One shared translation per (kind, message, target language), tied to the sha256 of
--    the content it was made from. Service role only: RLS on, no policies, no grants.
-- 2. Edits and deletes drop the translations by trigger (every edit / delete path, also
--    the cascades of a deleted server, channel or group). 30-day retention is swept by the
--    backend leader (opsJobs "translationSweep", every 6 h).
-- 3. Nullable `lang` (base ISO code: tr en de es fr pt ru) on the three message tables,
--    written on save by a small offline detector; null = short or unsure.

create table if not exists public.message_translations (
  kind          text        not null check (kind in ('dm', 'group', 'server')),
  message_id    text        not null,
  target_lang   text        not null check (target_lang in ('en', 'tr', 'de', 'es', 'fr', 'pt-BR', 'ru')),
  source_lang   text        check (source_lang is null or source_lang ~ '^[a-z]{2,3}$'),
  content_hash  text        not null check (content_hash ~ '^[0-9a-f]{64}$'),
  text          text        not null check (char_length(text) <= 20000),
  truncated     boolean     not null default false,
  provider      text        not null default 'anthropic',
  created_at    timestamptz not null default now(),
  primary key (kind, message_id, target_lang)
);

create index if not exists message_translations_created_idx on public.message_translations (created_at);

alter table public.message_translations enable row level security;
revoke all on public.message_translations from anon, authenticated;

alter table public.dm_messages     add column if not exists lang text check (lang is null or lang ~ '^[a-z]{2,3}$');
alter table public.group_messages  add column if not exists lang text check (lang is null or lang ~ '^[a-z]{2,3}$');
alter table public.server_messages add column if not exists lang text check (lang is null or lang ~ '^[a-z]{2,3}$');

create or replace function public.message_translations_forget()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  k text := tg_argv[0];
begin
  if tg_op = 'DELETE' then
    delete from public.message_translations where kind = k and message_id = old.id::text;
    return old;
  end if;
  if new.content is distinct from old.content then
    delete from public.message_translations where kind = k and message_id = old.id::text;
  end if;
  return new;
end;
$$;

revoke all on function public.message_translations_forget() from public, anon, authenticated;

drop trigger if exists dm_messages_translations_forget on public.dm_messages;
create trigger dm_messages_translations_forget
  after delete or update of content on public.dm_messages
  for each row execute function public.message_translations_forget('dm');

drop trigger if exists group_messages_translations_forget on public.group_messages;
create trigger group_messages_translations_forget
  after delete or update of content on public.group_messages
  for each row execute function public.message_translations_forget('group');

drop trigger if exists server_messages_translations_forget on public.server_messages;
create trigger server_messages_translations_forget
  after delete or update of content on public.server_messages
  for each row execute function public.message_translations_forget('server');
