-- Server mute on the account + Discord's mention filters (owner, 18 Dec 2026: "susturulmuş
-- sunucuda bahsetme kırmızısı kalsın" + "susturma bütün cihazlarda ortak olsun").
--
-- Before this, a server mute lived only in one device's localStorage
-- (frontend/src/components/servers/hub/serverMute.js) and worked by lowering the server's
-- notification level to "mentions". A server muted on the iPhone was not muted on the desktop.
--
-- muted_until:        the server is muted until this time; 'infinity' = until turned back on;
--                     null = not muted. A muted server hides the white unread dot and sends no
--                     plain message pushes, but mentions still count and notify (Discord).
--                     The notification level is no longer changed by a mute.
-- suppress_everyone:  "@everyone ve @here'ı bastır": those pings neither count nor notify.
-- suppress_roles:     "Rol bahsetmelerini bastır": role pings neither count nor notify.
--
-- Category mute needs no column: a category's id goes into server_channel_mutes like a
-- channel's (the backend now accepts category and announcement channels there).
--
-- Additive and backward compatible: old app versions never read these columns, and the
-- backend keeps working (device-only mutes) while this migration has not run.

alter table public.server_members
  add column if not exists muted_until timestamptz null,
  add column if not exists suppress_everyone boolean not null default false,
  add column if not exists suppress_roles boolean not null default false;
