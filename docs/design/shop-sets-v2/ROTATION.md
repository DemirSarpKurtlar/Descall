# Setler rotation: 2 sets every 3 weeks

Owner rule (Dec 2026): only 2 sets are on sale at a time and they change every 3 weeks. The
other sets are not shown in Setler and cannot be bought. Owned pieces stay in the inventory and
stay equippable. Layout: draft C "Büyük vitrin + sıra göstergesi" (`rotation.png`, `build-preview.cjs`).
Built screens: `rotation-built-desktop.png`, `rotation-built-desktop-light.png`, `rotation-built-iphone.png`.

## 1. Findings (before this change)

- Setler listed every live set (16 in the seed catalog) through a horizontal switcher (`SetSwitcher`,
  phone dots + "1 / 16"). Each set had its own `startsAt` / `endsAt` window, but nothing limited
  how many were live at once.
- A set piece could be bought on six paths, each with its own on-sale check: the set page
  (`purchases.buySet`), a single piece (`purchases.buyItem`), a storefront card (dealt by
  `storefrontService` from the whole s2 pool), the night market deck (`night.js`), gifts
  (`gifts.js`, set and item) and the classic shop (`/api/shop/purchase`, `lib/shop.js` listing with
  `direct_sale`). Hiding sets in the UI alone would have left five of them open.
- Search (`Shop2Search`) and the inventory "complete the set" hint linked straight to any set.
- `shop2_settings` (key/value, service role) already stores shop config with a version and an
  audit trail, and the shop2 scheduler already has `claimOnce` for one announcement per cluster.
  So the rotation needs no new table.
- The brief named "Monday 8 Dec 2026" as the start; 8 Dec 2026 is a Tuesday. The anchor is
  Monday 7 Dec 2026 00:00 Istanbul (6 Dec 21:00 UTC). Any time before the anchor counts as period 1,
  so the first pair is on sale from the deploy until 28 Dec 00:00.

## 2. Design

- Pure rules `frontend/backend/lib/shop2/rotation.js`: 21-day periods from the anchor, 2 sets per
  period, a stored order (default = new sets interleaved with existing ones, filtered to keys in the
  catalog), `skip` (never on sale), `pins` (max 1, on sale every period, then 1 rotating slot),
  `base { period, pos }` so an admin save keeps the current period number. `plan` / `scheduleAt` /
  `upcoming` give the exact pair of any period; one cycle = ceil(sets / slots) periods.
- Store `lib/shop2/rotationStore.js`: `shop2_settings` key `set_rotation` (15 s cache), `annotate`
  marks every set `inRotation` / `rotationEndsAt` inside `catalog.getSets()`, `snapshot(at).allowed(item)`
  answers "is this piece on sale now" for every path.
- Enforcement (410 `off_rotation`): set buy, piece buy, storefront cards (the deal pool is filtered;
  a dealt card whose set left shows `available: false`), night market deck and reveal, set and item
  gifts, classic purchase (and the classic listing drops `direct_sale` for those pieces). An open
  partial-price window does not reopen an off-rotation set (strict choice, see owner decisions).
- API: `GET /api/shop2/sets` returns only this period's sets in order, `ownedSets` (off-rotation
  sets the user owns pieces of, for the inventory) and `rotation { period, periods, startsAt, endsAt,
  perPeriod, periodDays }`. It never names a future set. `GET /sets/:key` of an off-rotation set is
  404 unless the user owns pieces of it. The catalog view adds `onSale` per item (search hides the rest).
- Live update: the shop2 scheduler notices a new period (`claimOnce('announce:rotation:<n>')`) and
  sends `shop2:storefront { reason: "rotation" }` to everyone; an admin save sends the same. The
  client reloads its sets; at zero the countdown also asks for a reload.
- Admin (Yönetici Paneli › Mağaza › Satış düzeni, section of the shop2 admin): current pair and its
  end, the editable order (up / down, pin, skip), the schedule of one cycle or a live preview of the
  edit, default order / discard, a reason (>= 3 chars) and save. `GET / POST preview / PUT
  /api/admin/shop2/rotation`; every save is audited as `shop2_rotation_update` (before / after pair).
- Client (draft C): `components/shop2/Shop2Rotation.jsx`: one big card per set of the period (banner
  art, name, "9 parça · %25 set indirimi", owned bar), picking the set shown below (tabs pattern,
  arrows / Home / End), period dots, "Dönem 1 / 8 · sıradaki setler sürpriz" and a countdown that
  is its own memoized leaf (30 s ticks, 1 s in the last day), so it never re-renders the shop. Phone:
  a snap carousel that keeps the picked card in view. Heavy glass in the shop2 language, opaque under
  gd-lite / a11y-solid / reduced transparency, no motion under reduced motion. Strings
  `shop2.rotation.*` and `adminShop2.rot.*` in all 7 languages.

## 3. Owner decisions to confirm

- Anchor Monday 7 Dec (8 Dec is a Tuesday); the first pair sells from the deploy to 28 Dec.
- When a new set (for example one of the 8 new keys) reaches the catalog, it joins its place in the
  order, so the pairs after it shift; if it lands in the current period, the current pair changes.
  The admin can move or skip it before publishing.
- A recalled set stays in the order: that period sells only 1 set unless the admin skips it.
- Strict: an open 7-day partial-price window does not let a user finish an off-rotation set.
- New gifts of off-rotation sets or pieces are refused; gifts already scheduled still deliver.
- At most 1 pinned set (the other slot keeps rotating).
- No migration: the config lives in `shop2_settings` (`set_rotation`).
