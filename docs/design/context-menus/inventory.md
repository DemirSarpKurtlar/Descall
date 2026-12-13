# Context menus: inventory and themed material (Dec 2026)

Owner report: right-click / long-press menus were flat grey and ignored the theme (on a
pink theme the message menu was a dark #1e1f23-like card with a pink outlined focus row).

Root causes

1. `styles/frost.css` paints every floating surface with one neutral base
   (`rgba(22, 22, 28, .86)` dark / `rgba(245, 245, 250, .88)` light; opaque
   `rgb(22, 22, 28)` in the desktop apps through `desktop-opaque.css`). Menus inherited
   it, so every theme got the same grey card.
2. Rows were coloured with fixed inks (`#f4f6fb`, `--text-1`) and a grey hover
   (`--surface-3`, white 6-8 %). Keyboard focus showed the generic
   `html.glass-desktop :focus-visible` ring (2 px `--gd-brand-hi`), which is the pink
   outlined row of the report.
3. Some menus drew their own surface inline (DM row menu `rgba(40, 40, 44, .92)`).

Fix: `frontend/src/styles/menu-theme.css` (one material for every menu of the web,
desktop and tablet layouts; the iPhone glass layout keeps its own native-style menus).
Surface = frost sheen + theme brand wash + base (theme `--g-solid-heavy` on the dark
glass themes, frost base elsewhere, opaque in the desktop apps), brand-tinted rim.
Rows = theme ink, muted icons, highlight = solid brand fill with the theme's on-brand ink
(dark ink on light brands such as sakura), danger = red fill, no outline ring (Windows
High Contrast keeps one). Opaque under `a11y-solid`, `gd-lite`, reduced transparency and
without backdrop-filter. Guard: `frontend/src/styles/menuTheme.selftest.mjs`.

Legend: Portal = rendered with `createPortal(…, document.body)`. "Grey" = the neutral
frost base or a fixed grey, no theme colour in the surface.

## Theme-following menus (`MENU-SURFACES`)

| Menu | Class | Component / file | Before | After | Portal |
| --- | --- | --- | --- | --- | --- |
| Server / folder / category right-click, server header menu (v2), desk nav rail and Arkadaşlar page menus | `.ctxm` (`.smv2-menu`, `.dnav-menu`) | `components/ui/ContextMenu.jsx` via `servers/ServerContextMenus.jsx`, `layout/desknav/DeskServerRail.jsx`, `DeskFriendsPage.jsx` | Grey frost; v2 header menu had a brand-filled active row | Themed | yes |
| Message right-click (quick reactions + Yanıtla … Sil) | `.mhb-more.mhb-ctx` | `components/chat/MessageList.jsx` `MessageContextMenu` | Grey frost, `#f4f6fb` rows, outlined focus row | Themed, reaction strip inside the same surface | yes |
| Message hover "⋯" | `.mhb-more` | `components/chat/MessageList.jsx` | Grey frost, rendered INSIDE the hover bar | Themed | now yes (`is-ported`, fixed, placed from the button) |
| DM row menu (sidebar + desk home column) | `.gd-row-menu` | `layout/ServerSidebar.jsx` `DmContextMenu` (also `desknav/DeskHomeColumn.jsx`) | Inline `rgba(40,40,44,.92)`, inline grey hover | Themed (inline surface and hover removed) | yes |
| Group row menu, chat header "⋯", profile "⋯", desk rail, report case assignee, security / profile settings menus, event window menu | `.grp-menu` (`GlassActionMenu`) | `layout/ServerSidebar.jsx` `GroupContextMenu`, `ui/GlassActionMenu.jsx` (UserProfileModal, ChatPanel, DeskServerRail, admin ReportCase, SecurityTabFlows, ProfileTabParts, ServerEventsWindow, ServersSidebar) | Grey frost | Themed | yes |
| Member list right-click (server + group) | `.server-member-menu` | `servers/ServerMembersPanel.jsx`, `groups/GroupMemberRemoval.jsx` | Grey frost | Themed | yes |
| Voice user menu (server voice, call people) | `.server-voice-member-menu` | `servers/VoiceMemberContextMenu.jsx` | Grey frost | Themed | yes |
| Channel row menu | `.server-channel-menu` | `servers/ServersSidebar.jsx` | Grey frost | Themed | yes |
| Dropdowns (sidebar, channel permissions, members panel) | `.server-dropdown` | `ServersSidebar.jsx`, `ChannelPermissionsModal.jsx`, `ServerMembersPanel.jsx` | `--surface-*` slab / grey frost | Themed | yes |
| Composer "+" attachment menu | `.attachment-menu` | `chat/MessageComposer.jsx` | Grey frost, rendered in place | Themed | now yes on desktop / web (`is-ported`); iPhone glass keeps its in-place sheet |
| Call device picker | `.call-device-menu` | `call/DevicePicker.jsx` | Grey frost | Themed | yes |
| Status picker | `.status-picker` | `layout/NavigationRail.jsx` | Grey frost | Themed | yes |
| Activity privacy menu | `.activity-privacy-menu` | `activity/ActivityView.jsx` | Grey frost | Themed | yes |
| Badge vault sort menu | `.bp-sort-menu` | `badges/BadgeVault.jsx` | Grey frost | Themed | yes |

## Always-dark surfaces (`MENU-SURFACES-DARK`)

Menus inside the Yönetici Paneli (always dark) and the Mağaza inventory: brand tint and
brand rows over a dark opaque base, never light.

| Menu | Class | Component | Before | After | Portal |
| --- | --- | --- | --- | --- | --- |
| User dossier row / quick menu | `.dsr-menu` | `admin/dossier/DossierMenu.jsx` | Dark grey | Themed (dark) | yes |
| Audit console row menu | `.alg-menu` | `admin/audit/AuditUi.jsx` | Dark grey | Themed (dark) | yes |
| Duyurular, canlı popup, Mağaza yönetimi menus | `.an-menu`, `.lp-menu`, `.as2-pop` | `admin/announcements/ui.jsx`, `admin/livepopup/ui.jsx`, `admin/shop2/ui.jsx` | Dark grey | Themed (dark) | yes |
| Kayıt İstatistikleri menu | `.st-menu` | `SignupStatsWindow` | Dark grey | Themed (dark) | no: in place, styles scoped under `.st3` |
| Geri bildirim row menu | `.fb3-menu` | `AdminFeedbackV3` | Dark grey | Themed (dark) | no: in place, styles scoped under `.fb3` |
| Agent plan menu | `.ago-menu` | `AgentPlan` | Dark grey | Themed (dark) | no: in place, scoped |
| Mağaza inventory item menu | `.s2-iv-pop` | `Shop2InvParts` `Menu` | Dark grey | Themed (dark) | no: in place, needs `.s2-root` variables |

The four in-place menus above keep their placement because their stylesheets read
variables / layout from their own root; moving them to `document.body` needs those
roots' variables copied to the portal (follow-up).

## Left out on purpose

| Surface | Why |
| --- | --- |
| iPhone glass menus: `.g-menu`, `.g-call-menu`, `.g-status-menu`, `.g-react-bar`, `.g-toolbar-menu` under `html.glass-ui`, `.g-action-menu--ios`, hub `.svh-menu` | Native-style iPhone design (long-press lift, action sheets), unchanged |
| `.shs-menu` | Phone share sheet with its own design |
| `.slash-command-menu`, mention / emoji pickers, search listboxes | Autocomplete / pickers, not action menus |
| `-pop` forms (`.sdk-pop`, `.rg-pop`, `.asx-pop`, `.sx-pop`, `.pi-pop`, `.an-pop`), `.msg-role-pop` | Form popovers / tooltips |
| `.mdk-ctx`, `.msr-ctx`, `.ccs-ctx` | Content blocks, not menus |
| Image viewer (`MessageMediaLightbox`) | Has no menu ("mediaViewerMenus" is an Electron e2e about composer menu layering) |
| `.admin-menu` | Legacy CSS, no component renders it |
| `.server-folder-move-menu`, `.server-voice-device-menu` | Legacy classes with no current component; still in the theme list (and in frost.css) so a return is themed |

## Counts

- Rendered menu surfaces found: 22 classes (13 theme-following, 9 always-dark) + iPhone /
  phone-sheet menus left as designed (2 more legacy classes are covered by the list).
- Themed before: 0 surfaces carried the theme colour (only the server header menu v2 had
  a brand-filled active row).
- Themed after: 22 of 22.
- Portaled before: 16 of 22 (hover "⋯" and composer "+" rendered in place, plus the four
  admin / shop menus). After: 18 of 22.

## Screens

`compare-dark.png`, `compare-sakura.png`, `compare-light.png`: before (left) and after
(right) for the message menu (pointer and keyboard), hover "⋯", DM row, composer "+",
channel row, member row, server header menu and server list right-click. Single shots
`after-<theme>-<menu>.png`, `before-<theme>-message-context*.png`, `before-<theme>-dm-row.png`;
`*-report.json` = surface background layers, rim colour and portal state per menu.

Harness: `node frontend/e2e/contextMenus/capture.cjs --dist=dist-e2e --out=../docs/design/context-menus [--prefix=after] [--themes=dark,sakura,light] [--check]`
(build with `VITE_API_BASE_URL=http://127.0.0.1:5391 VITE_SOCKET_URL=http://127.0.0.1:5391`).
