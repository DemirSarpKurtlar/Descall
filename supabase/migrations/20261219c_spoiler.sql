-- Spoiler (owner pick draft A "Buzlu cam", docs/design/spoiler/).
-- Additive. NOT APPLIED yet. Text spoilers need nothing: they are plain `||words||` in the
-- message content. This adds one flag for spoiler pictures / videos:
--
--   media_spoiler  the picture or video is blurred under a SPOILER chip until the reader taps it
--
-- on the three message tables and on scheduled_messages (a scheduled attachment keeps it).
-- Before it the backend sends without the column (lib/spoiler.js: an insert / select that
-- names it is retried once without it and the column is left out for 10 minutes). DMs and
-- scheduled rows still keep the flag through the SPOILER_ file name prefix; group and server
-- rows carry it only on the live message until this is applied.
--
-- Plain boolean columns with a default: no new table, no policy, no grant change (the tables
-- keep their RLS and service-role-only access).

alter table public.dm_messages        add column if not exists media_spoiler boolean not null default false;
alter table public.group_messages     add column if not exists media_spoiler boolean not null default false;
alter table public.server_messages    add column if not exists media_spoiler boolean not null default false;
alter table public.scheduled_messages add column if not exists media_spoiler boolean not null default false;

comment on column public.dm_messages.media_spoiler is 'Spoiler picture / video: blurred until the reader taps it (draft A).';
comment on column public.group_messages.media_spoiler is 'Spoiler picture / video: blurred until the reader taps it (draft A).';
comment on column public.server_messages.media_spoiler is 'Spoiler picture / video: blurred until the reader taps it (draft A).';
comment on column public.scheduled_messages.media_spoiler is 'Spoiler attachment of a scheduled message (draft A).';
