# Server menu v2: drafts (Dec 2026)

Owner ask (translated): "Make a completely new design for this part, it should look completely like Discord, and most of these headings should live inside Server Settings and be entered from there. Make many drafts."

"This part" is the menu that opens from the "..." (desktop) / chevron (glass iPhone) button next to the server name at the top of the channel list. Design drafts only. No app code was changed.

| File | Idea |
| --- | --- |
| `draft-a.html` / `.png` | **A: closest to Discord.** A narrow menu under the server name (the arrow turns into an X), label left and icon right, groups split by thin lines. All admin rows move into Server Settings, which gets a Discord-style grouped left nav. Notifications get their own small sheet. |
| `draft-b.html` / `.png` | **B: banner header and quick action tiles.** The menu is a server card that grows out of the header: banner, icon, online and member counts, boost progress, three large tiles (Davet et, Bildirimler, Ayarlar), then a short list. Server Settings uses coloured icon tiles and shows a live invite card preview. |
| `draft-c.html` / `.png` | **C: compact menu, settings with search.** A small menu with a search box on top (Ctrl K) that finds actions and settings fields. Notifications open in a side submenu. Server Settings opens with its own search, which filters the left nav and lists matching fields with their path. |
| `draft-d.html` / `.png` | **D: sectioned menu.** Three tabs: Sunucu / Bildirimler / Ben. Server Settings uses the same idea at a larger size: top groups Sunucu, Topluluk, Üyeler, Moderasyon, and the left column lists the pages of the selected group. |
| `draft-e.html` / `.png` | **E: "Sen ve Sunucu" with a Control Center.** A two-column popover. The left column holds personal settings (notification level as three buttons, mute, nickname, folder). The right column holds server actions (invite link, create, a live management summary). Server Settings opens on a status dashboard with suggestions and a danger zone. |
| `drafts.html` / `.png` | All five side by side, one line each. |

Each draft page shows: desktop dark (menu open), desktop light, four iPhone screens (bottom sheet, notification sheet or a tab, Server Settings list, a settings subpage), the desktop Server Settings window it implies, and a card listing what moved where.

Visual language: night indigo / violet heavy frosted glass, brand `#587AF6`, the real Descall mark (path copied unchanged from `public/brand/descall-mark.svg`), Phosphor-style inline SVG icons, no emoji, all copy in Turkish. The pages are standalone HTML with a strict CSP (`default-src 'none'`). They were rendered with Playwright at DPR 2, full page.

## Where the code is today

- Header menu: `frontend/src/components/servers/ServersSidebar.jsx` (the `menuOpen` block at ~L1195, `ServerMenuFrame` at ~L2170, `.server-dropdown*` in `styles/servers.css`). It is used on desktop, the web and the narrow web. It is also used for the glass iPhone layout when the hub is not in use.
- Server icon right-click menu: `frontend/src/lib/serverContextMenu.js` (`buildServerMenu`), rendered by `components/ui/ContextMenu.jsx`; actions are in `components/servers/serverMenuActions.js`.
- iPhone / iPad hub (already Discord-like): `components/servers/hub/` (`pagesHub.jsx` `RootPage` + `HubRows`, `routes.jsx`). Quick actions are Davet et / Bildirimler / Kanal ekle / Ara. Groups are Sunucu, Üyeler, Moderasyon and Senin için.
- Pages and modals reached today: `ServerSettingsModal.jsx` (name, description, icon, banner, AFK channel and timeout, system channel, welcome channel), `ServerCommunityModal.jsx` (community on/off, verification level, discovery listing, rules, vanity link, invite page image, entry to "Google'da göster"), `publicPage/` (the "Google'da göster" desk), `ServerRolesModal.jsx`, `ServerModerationModal.jsx` (bans and audit tabs), `ServerInviteModal.jsx`, `ServerRulesModal.jsx`, `expressions/ServerExpressionsPanel.jsx` (emoji and stickers), `OwnershipTransfer.jsx` (danger zone, owner leave sheet).

## Inventory: every current item and where it goes

### Header menu ("..." next to the server name)

| Today (section, permission) | New home (all drafts unless noted) |
| --- | --- |
| YÖNETİM · Kanal oluştur (MANAGE_CHANNELS) | Stays in the menu (A list, B list, C list, D "Sunucu" tab tile, E right column "Oluştur"). |
| YÖNETİM · Kategori oluştur (MANAGE_CHANNELS) | Stays in the menu, next to Kanal oluştur. |
| YÖNETİM · Roller (MANAGE_ROLES) | **Moves** to Server Settings › Sunucu › Roller. |
| YÖNETİM · Kişi davet et (CREATE_INSTANT_INVITE) | Stays, promoted: brand-coloured row (A), primary tile (B), first row (C), inline invite link with Copy (D, E). |
| YÖNETİM · Sunucu Ayarları (MANAGE_GUILD) | Stays as the single entry point: "Ayarlar" quick action (A, B), row with Ctrl , (C, E), "Sunucu Ayarları" row (D). Shown when the member can open at least one settings page (see permissions below). |
| YÖNETİM · Topluluk ve Keşif (MANAGE_GUILD) | **Moves** to Server Settings › Topluluk › Topluluk Genel Bakışı (community on/off). Its sub-parts get their own rows: Kurallar, Keşif (directory listing, invite page image), Özel davet bağlantısı (vanity). Verification level goes to Moderasyon › Güvenlik ayarları. |
| YÖNETİM · Google'da göster (owner or ADMINISTRATOR) | **Moves** to Server Settings › Topluluk › Google'da göster. It still opens the large public page desk, and its permission stays the same. |
| YÖNETİM · Sunucu ikonunu değiştir (MANAGE_GUILD) | **Moves** to Server Settings › Genel Bakış (icon uploader next to the name, with the existing cropper). |
| BİLDİRİM AYARLARI · Tüm mesajlar / Sadece @bahsetmeler / Hiçbiri | **Moves out of the main list** into its own notification sheet: A = "Bildirim Ayarları" page, B = Bildirimler tile with option cards, C = side submenu, D = "Bildirimler" tab, E = three buttons on the first row of the left column. Same API as today (`updateServerNotificationLevel`). |
| MODERASYON · Yasaklar (BAN_MEMBERS) | **Moves** to Server Settings › Moderasyon › Yasaklar. |
| MODERASYON · Denetim kaydı (VIEW_AUDIT_LOG) | **Moves** to Server Settings › Moderasyon › Denetim Kaydı (D shows the page). |
| Sunucudan ayrıl | Stays at the bottom of the menu, in red. An owner still gets `OwnerLeaveSheet` (transfer first or delete), as today. |
| Sunucuyu sil (owner) | **Moves** to the bottom of Server Settings › Genel Bakış ("Tehlikeli bölge") and the end of the settings nav, next to "Sahipliği devret". It is no longer in the menu. |

### Right-click menu on a server icon (`buildServerMenu`) and the hub "Senin için" rows

These personal items now also appear in the header menu, like Discord:

| Today | New home |
| --- | --- |
| Okundu olarak işaretle | Header menu (all drafts). |
| Sessize al (15 dk / 1 sa / 8 sa / 24 sa / Ben açana kadar) | Notification sheet (A, B, D) or submenu (C), and the "Sessize al" row in E. |
| Bildirimler submenu | Same notification sheet as above. |
| Davet et, Sunucu ayarları, Kanal / Kategori oluştur | Header menu (see above). |
| Sunucu profili (takma ad, CHANGE_NICKNAME / MANAGE_NICKNAMES) | Header menu "Sunucu profilini düzenle" (A, B), "Sunucu profili" (C), "Ben" tab (D), left column (E). |
| Klasöre taşı | iPhone sheet in every draft; desktop header menu in C, D and E. The right-click menu keeps it everywhere. |
| ID'yi kopyala | Header menu (all drafts). |
| Ayrıl / Sil | Ayrıl stays in the menu; Sil moves into Server Settings (above). |
| Hub "Klasör" and "Bildirimler" rows | Leave the settings list (they are personal, not server settings) and live in the menu / notification sheet. |
| Hub quick action "Ara" (channels and members) | C makes search the core of the menu; the other drafts keep it in the iPhone hub. |

### New items (not in the app today)

| Item | Notes |
| --- | --- |
| Sunucu Takviyesi (menu row in A, progress block in B, chip in C / D / E) | Uses the existing Descall+ boost levels (`lib/plus/config.js`, `BoostGoalBar`). |
| Etkinlik oluştur | Server events do not exist yet (`docs/design/server-events/` is empty). Hide the row until the feature ships. |
| Sessize alınanları gizle (toggle) | This replaces Discord's "Show All Channels". Descall never sends channels the viewer cannot see, so the useful toggle is hiding muted channels. It is client-only per server, like `serverChannelMutes`. |
| @everyone ve @here'i bastır, Rol bahsetmelerini bastır, Etkinlik hatırlatmaları | These are new per-server notification preferences. The backend would need fields next to `notificationLevel`, and `serverMentions.js` would need to honour them. |
| Kanal geçersiz kılmaları (n kanal) | A list of channels with their own mute or level (`serverChannelMutes`), linked from the notification sheet. |
| Search in the menu and in settings (C) | A client-side index of page titles and field labels. It folds Turkish case, and ı / i. Pages the member cannot open are left out. |
| Control Center dashboard and suggestions (E) | Built from data the hub already loads (members, invites, bans, roles, boost). The suggestions are simple rules, for example "system channel not set" or "community on but no rules". |
| Etkileşim page | Takes the system channel, welcome channel, AFK channel and timeout, and default notifications out of today's settings form (Discord's "Engagement"). |

## Server Settings navigation (canonical, used by A, B, C and E; D groups the same pages under top tabs)

```
DESCALL TOPLULUK (server name)
  Genel Bakış            name, icon, banner, description; danger zone at the bottom
  Roller                 MANAGE_ROLES
  Emoji ve Çıkartmalar   MANAGE_EMOJIS_AND_STICKERS (opens today's panel / sheet)
  Kanallar               MANAGE_CHANNELS (order, access; hub "ch" page)
  Etkileşim              system, welcome and AFK channels, default notifications
  Sunucu Takviyesi       level, boosts, perks
TOPLULUK
  Topluluk Genel Bakışı  community on/off
  Kurallar
  Keşif                  directory listing, invite page image
  Google'da göster       owner / ADMINISTRATOR
  Özel davet bağlantısı  vanity
KULLANICI YÖNETİMİ
  Üyeler
  Davetler               CREATE_INSTANT_INVITE / MANAGE_GUILD
MODERASYON
  Güvenlik ayarları      verification level
  Denetim Kaydı          VIEW_AUDIT_LOG
  Yasaklar               BAN_MEMBERS
---
  Sahipliği devret       owner
  Sunucuyu sil           owner (red)
```

Every page keeps its own permission gate (`usePerms` in `hub/pagesHub.jsx`). A member who can open none of the pages does not see the settings entry. A moderator with only BAN_MEMBERS sees settings with only Moderasyon › Yasaklar in it.

Left out on purpose: Discord's "Integrations" and "Webhooks" pages. The owner rule forbids channel webhooks and feeds. The server translation editor also stays out, because it is a Yönetici Paneli tool (`srvLoc.*`), not a server owner setting.

## Next step

The owner picks a draft (or a mix). Then: one menu model (pure, like `serverContextMenu.js`) shared by the header menu, the right-click menu and the iPhone sheet; a desktop Server Settings window built on the existing hub pages (`hub/routes.jsx` already has most of the pages); and the strings in all 7 locales.
