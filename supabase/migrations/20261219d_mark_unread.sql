-- "Okunmadı olarak işaretle" (owner pick draft A "Çizgi taşınır", docs/design/mark-unread/).
-- Additive only.
--
-- One row per (user, conversation) that the user marked unread:
--   kind            'dm' | 'group' | 'channel'
--   conv_id         DM peer id, group id or server channel id
--   server_id       the channel's server (channel rows only)
--   from_message_id the message the "Yeni mesajlar" line sits above: it and every
--                   later message of the others count as unread (at least 1)
--   from_at         that message's created_at (the count is read from it)
--
-- The mark is the reader's own: it never touches dm_messages.read_at or
-- group_read_state (the other people's "Görüldü" stays as it is) and nothing about
-- it is ever sent to anyone else. Opening the chat again or "Okundu işaretle"
-- deletes the row. Before this runs GET /api/unread-marks answers ready:false and
-- writes answer 503 not_ready (the app keeps the old whole-chat mark for DMs).

create table if not exists public.conversation_unread_marks (
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null check (kind in ('dm', 'group', 'channel')),
  conv_id uuid not null,
  server_id uuid,
  from_message_id uuid not null,
  from_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, conv_id),
  check ((kind = 'channel') = (server_id is not null))
);

create index if not exists conversation_unread_marks_user_idx
  on public.conversation_unread_marks (user_id, updated_at desc);

-- The backend uses the service role; nothing reads this table with a user key.
alter table public.conversation_unread_marks enable row level security;
revoke all on public.conversation_unread_marks from anon, authenticated;
