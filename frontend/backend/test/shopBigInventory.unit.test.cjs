/**
 * A big inventory (an account owning the whole catalogue) must come back whole: the item
 * lookup used to put every id in one `id=in.(...)` URL, which failed past a few hundred
 * ids and left the Envanter view empty (owner report, Dec 2026). Ids now go in chunks.
 * Run: NODE_ENV=test node test/shopBigInventory.unit.test.cjs
 */
const assert = require("assert");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const N = 400;
const items = Array.from({ length: N }, (_, i) => ({
  id: `item-${i}`, sku: `banner-${i}`, name: `Banner ${i}`, category: "banner",
  price_descoin: 100, active: true, rarity: "common", sort_order: i,
}));
const inv = items.map((it, i) => ({
  id: `inv-${i}`, user_id: "u-big", item_id: it.id, acquired_via: "gift",
  acquired_at: new Date(Date.UTC(2026, 11, 1, 0, 0, i)).toISOString(),
}));
const fake = createFakeSupabase({ users: [{ id: "u-big", username: "big" }], shop_items: items, user_inventory: inv });

// Record the size of every `in` filter on shop_items.
const inSizes = [];
const origFrom = fake.from.bind(fake);
fake.from = (table) => {
  const q = origFrom(table);
  if (table === "shop_items") {
    const origIn = q.in.bind(q);
    q.in = (col, vals) => { inSizes.push(vals.length); return origIn(col, vals); };
  }
  return q;
};

const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

(async () => {
  const shop = require("../lib/shop");
  const { inventory } = await shop.getUserInventoryWithRetired("u-big");
  assert.strictEqual(inventory.length, N, "every owned row comes back");
  assert.ok(inventory.every((r) => r.item && r.item.id === r.itemId), "every row carries its item");
  assert.ok(inSizes.length > 1, "the ids were split into several requests");
  assert.ok(Math.max(...inSizes) <= 150, `no request carries more than 150 ids (max ${Math.max(...inSizes)})`);
  console.log(`shopBigInventory ok (${N} rows, ${inSizes.length} item requests)`);
})().catch((err) => { console.error(err); process.exit(1); });
