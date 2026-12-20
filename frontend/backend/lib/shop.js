"use strict";

/**
 * Shop cosmetics catalog: items, inventory (ownership), and equip state.
 * Backed by shop_items / user_inventory tables + equipped_* columns on users
 * (see db/shopMigration.sql). All access goes through this service-role
 * backend module, matching the rest of the app's data-access pattern.
 */

const crypto = require("crypto");
const supabase = require("../db/supabase");

/** Shop sound packs are retired. Equipped packs fall back to the default tones. */
/**
 * Avatar frames are removed (2.10.114). Owned rows and equipped ids stay in
 * the database untouched (no migration, no refunds); the API simply never
 * sells, equips, lists, or returns them.
 */
/**
 * Profile titles are retired (2.13.0, replaced by country flags). Same rule as
 * frames: owned rows and the backup of who had one equipped stay in the
 * database; the API never sells, equips, lists or returns them.
 */
/**
 * Shop profile badges ("Rozetler" tab) are removed (2026-10-26): buyers were refunded with
 * shop_refund and their inventory rows were deleted. Special badges (lib/specialBadges.js)
 * are a separate system and are not affected.
 */
// Profile backgrounds removed 2026-10-31 (owner, 3.7.12): buyers refunded, Kart Renkleri took the tab.
const REMOVED_COSMETIC_CATEGORIES = new Set(["avatar_frame", "profile_title", "profile_badge", "profile_background"]);
const RETIRED_SHOP_CATEGORIES = new Set(["sound_pack", ...REMOVED_COSMETIC_CATEGORIES]);

/**
 * Market 2.0 (owner, Nov 2026): avatar frames and profile badges come back ONLY for the new
 * catalog (sku prefix "s2-", frontend/backend/catalog/shop2/c1-art.js). Every older frame or
 * badge stays removed exactly as above (never sold, equipped, listed or returned). Titles and
 * backgrounds stay removed for every sku.
 */
const SHOP2_SKU_PREFIX = "s2-";
const SHOP2_REVIVED_CATEGORIES = new Set(["avatar_frame", "profile_badge"]);

function isShop2Sku(sku) {
  return typeof sku === "string" && sku.startsWith(SHOP2_SKU_PREFIX);
}

/** True when this row is a removed cosmetic (old frame / badge, any title / background). */
function isRemovedCosmeticItem(item) {
  if (!item || !REMOVED_COSMETIC_CATEGORIES.has(item.category)) return false;
  return !(SHOP2_REVIVED_CATEGORIES.has(item.category) && isShop2Sku(item.sku));
}

/** True when this row is never sold or listed (sound packs + removed cosmetics). */
function isRetiredShopItem(item) {
  if (!item) return false;
  return item.category === "sound_pack" || isRemovedCosmeticItem(item);
}

/** True when the whole category is closed (no sku can revive it). */
function isClosedCategory(category) {
  return RETIRED_SHOP_CATEGORIES.has(category) && !SHOP2_REVIVED_CATEGORIES.has(category);
}

const EQUIP_COLUMN_BY_CATEGORY = {
  banner: "equipped_banner_id",
  avatar_frame: "equipped_avatar_frame_id",
  profile_background: "equipped_background_id",
  theme: "equipped_theme_id",
  profile_badge: "equipped_badge_id",
  profile_title: "equipped_title_id",
  name_effect: "equipped_name_effect_id",
  avatar_effect: "equipped_avatar_effect_id",
  chat_bubble: "equipped_chat_bubble_id",
  presence_flare: "equipped_presence_flare_id",
  profile_aura: "equipped_profile_aura_id",
  sound_pack: "equipped_sound_pack_id",
  typing_flare: "equipped_typing_flare_id",
  reaction_burst: "equipped_reaction_burst_id",
  call_overlay: "equipped_call_overlay_id",
  countries: "equipped_country_id",
  profile_color: "equipped_profile_color_id",
  // Market 2.0 (C4): columns arrive with 20261116_shop2_catalog_seed.sql (lib/voiceCosmetics.js).
  voice_tile: "equipped_voice_tile_id",
  join_sound: "equipped_join_sound_id",
};

/** One flag per user: buying or equipping a country replaces the previous one. */
const COUNTRY_CATEGORY = "countries";

const ITEM_COLUMNS =
  "id, sku, name, description, category, asset_url, preview_url, price_cents, currency, price_descoin, theme_key, badge_icon, title_text, effect_key, active, rarity, sort_order, created_at, country_code, country_region, country_kind";

/** Browsers reject the non-standard `;utf8` data-URI parameter — normalize. */
function normalizeAssetUrl(url) {
  if (typeof url !== "string") return url;
  return url.replace(/^data:image\/svg\+xml;utf8,/i, "data:image/svg+xml;charset=utf-8,");
}

function normalizeItem(item) {
  if (!item) return item;
  return {
    ...item,
    asset_url: normalizeAssetUrl(item.asset_url),
    preview_url: normalizeAssetUrl(item.preview_url),
  };
}

/** Banner / frame / background cards are the only ones that paint an image URL. */
const IMAGE_ASSET_CATEGORIES = new Set(["banner", "avatar_frame", "profile_background", "profile_badge"]);

function isUsableAsset(url) {
  return typeof url === "string" && url.length > 0 && url !== "data:,";
}

/** Public, cacheable image route for catalog previews (see routes/shop.js). */
const ASSET_ROUTE_PATH = "/api/shop/assets";
const CATALOG_CACHE_TTL_MS = 60_000;
const ALLOWED_ASSET_TYPES = new Set([
  "image/svg+xml",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

/**
 * Decode a stored `data:` image URI into bytes. Returns null for anything that
 * is not an inline image (http(s) URLs, the `data:,` placeholder, garbage).
 */
function decodeDataImage(url) {
  if (!isUsableAsset(url) || !/^data:/i.test(url)) return null;
  const comma = url.indexOf(",");
  if (comma < 0) return null;
  const meta = url.slice(5, comma).split(";").map((part) => part.trim());
  const contentType = (meta[0] || "").toLowerCase();
  if (!ALLOWED_ASSET_TYPES.has(contentType)) return null;
  const isBase64 = meta.slice(1).some((part) => part.toLowerCase() === "base64");
  const payload = url.slice(comma + 1);
  let body;
  try {
    body = isBase64 ? Buffer.from(payload, "base64") : Buffer.from(decodeURIComponent(payload), "utf8");
  } catch {
    return null;
  }
  if (!body.length) return null;
  const version = crypto.createHash("sha1").update(url).digest("hex").slice(0, 12);
  return { contentType, body, version };
}

let catalogCache = null; // { at, items, assetsById }
let catalogLoading = null;

// Equipped-item rows by id (DB incident 29 Nov 2026): every profile / friend list / socket
// connect looked the same few rows up again, with their inline SVG assets (the heaviest
// shop_items columns). Same rows, same shape; dropped with the catalog on every item edit.
const ITEM_ROW_TTL_MS = 5 * 60_000;
const itemRowCache = new Map(); // id -> { at, item }

/** Drop the in-memory catalog so the next request re-reads shop_items. */
function invalidateCatalogCacheLocal() {
  catalogCache = null;
  itemRowCache.clear();
}
// Hybrid server: clearing this cache also clears it on the other nodes (no-op on a single node).
const invalidateCatalogCache = require("./cluster").linkInvalidate("shopCatalog", invalidateCatalogCacheLocal);

/**
 * Active, non-retired shop rows (normalized) plus decoded inline images keyed
 * by item id. Cached briefly: the catalog is the same for every user, and the
 * Render instance is small — re-reading ~600 rows with inline SVGs on every
 * shop open made each response slow.
 */
async function getActiveCatalog() {
  if (catalogCache && Date.now() - catalogCache.at < CATALOG_CACHE_TTL_MS) return catalogCache;
  if (catalogLoading) return catalogLoading;
  catalogLoading = (async () => {
    const { data, error } = await supabase
      .from("shop_items")
      .select(ITEM_COLUMNS)
      .eq("active", true)
      .order("sort_order", { ascending: true });
    if (error) throw error;
    let items = (data || [])
      .filter((item) => !isRetiredShopItem(item))
      .map(normalizeItem);
    // Limited stock / sale / availability columns (Mağaza remake). Read separately so the
    // catalog keeps working before 20261115_shop_desk.sql is applied.
    try {
      const merchStore = require("./shopMerchStore");
      const { byId } = await merchStore.loadMerchColumns(null);
      items = merchStore.withMerch(items, byId);
    } catch (err) {
      console.warn("[shop] merch columns unavailable:", err?.message || err);
    }
    // "Tüm ürünler" is browse only: direct_sale (20261116_shop_direct_sale.sql, read separately
    // for the same reason) plus the 7-language text and set key of s2- items.
    try {
      const directSale = require("./shopDirectSale");
      const [{ byId }, meta] = await Promise.all([directSale.loadColumn(null), directSale.shop2Meta()]);
      items = directSale.withShop2Meta(directSale.withColumn(items, byId), meta);
    } catch (err) {
      console.warn("[shop] direct sale column unavailable:", err?.message || err);
    }
    // Market 2.0 set rotation: a piece of a set outside the current period is never on direct sale.
    try {
      const rot = await require("./shop2/rotationStore").snapshot(Date.now());
      items = items.map((it) => (it.direct_sale && !rot.allowed(String(it.id)) ? { ...it, direct_sale: false } : it));
    } catch (err) {
      console.warn("[shop] set rotation unavailable:", err?.message || err);
    }
    const assetsById = new Map();
    for (const item of items) {
      if (!IMAGE_ASSET_CATEGORIES.has(item.category)) continue;
      const asset = decodeDataImage(item.asset_url);
      const preview =
        isUsableAsset(item.preview_url) && item.preview_url !== item.asset_url
          ? decodeDataImage(item.preview_url)
          : null;
      if (asset || preview) assetsById.set(String(item.id), { asset, preview });
    }
    catalogCache = { at: Date.now(), items, assetsById };
    return catalogCache;
  })();
  try {
    return await catalogLoading;
  } finally {
    catalogLoading = null;
  }
}

/** Image bytes for `GET /api/shop/assets/:id` (`kind` = "asset" | "preview"). */
async function getCatalogAsset(itemId, kind = "asset") {
  const { assetsById } = await getActiveCatalog();
  const entry = assetsById.get(String(itemId));
  if (!entry) return kind === "asset" ? getOwnedShop2Asset(itemId) : null;
  return (kind === "preview" ? entry.preview : entry.asset) || null;
}

// Market 2.0 frames / badges stay visible on their owners after they leave the storefront
// (inactive rows): serve those images too, never an old (pre-s2) row. Small bounded cache.
const shop2AssetCache = new Map();
async function getOwnedShop2Asset(itemId) {
  const key = String(itemId || "");
  if (!/^[0-9a-f-]{36}$/i.test(key)) return null;
  if (shop2AssetCache.has(key)) return shop2AssetCache.get(key);
  const { data, error } = await supabase.from("shop_items").select("id, sku, category, asset_url").eq("id", key).maybeSingle();
  if (error) return null;
  const image = data && isShop2Sku(data.sku) && SHOP2_REVIVED_CATEGORIES.has(data.category) ? decodeDataImage(normalizeAssetUrl(data.asset_url)) : null;
  if (shop2AssetCache.size > 500) shop2AssetCache.clear();
  shop2AssetCache.set(key, image);
  return image;
}

/**
 * Lean record for an equipped Market 2.0 frame / badge: these ride on every chat author and
 * member row, so they carry a short cacheable image path instead of the inline SVG.
 * The client prefixes the API origin (src/components/shop/Shop2Cosmetics.jsx).
 */
function leanShop2Cosmetic(item) {
  if (!item || !isShop2Sku(item.sku)) return null;
  const url = item.asset_url;
  let assetUrl = null;
  if (isUsableAsset(url)) {
    assetUrl = /^data:/i.test(url)
      ? `${ASSET_ROUTE_PATH}/${encodeURIComponent(item.id)}?v=${crypto.createHash("sha1").update(url).digest("hex").slice(0, 12)}`
      : url;
  }
  const lean = { id: item.id, sku: item.sku, category: item.category, rarity: item.rarity || null, name: item.name || null, asset_url: assetUrl };
  if (item.i18n?.name && typeof item.i18n.name === "object") lean.i18n = { name: item.i18n.name };
  return lean;
}

/**
 * Image URL for a catalog card. Inline `data:` images become a short,
 * cacheable `GET /api/shop/assets/:id?v=<hash>` URL on the API origin so the
 * catalog JSON stays small; real http(s) URLs pass through unchanged.
 * `decoded` is the pre-decoded entry from the catalog cache (if any).
 */
function catalogImageUrl(item, url, kind, assetBase, decoded) {
  if (!isUsableAsset(url)) return null;
  if (!/^data:/i.test(url)) return url;
  const image = decoded === undefined ? decodeDataImage(url) : decoded;
  if (!image) return null;
  const base = String(assetBase || "").replace(/\/+$/, "");
  const query = kind === "preview" ? `kind=preview&v=${image.version}` : `v=${image.version}`;
  return `${base}${ASSET_ROUTE_PATH}/${encodeURIComponent(item.id)}?${query}`;
}

/**
 * Catalog list payload. CSS cosmetics (bubbles, flares, themes, …) do not
 * need the stored SVG data URI. Image categories (banner, frame, background)
 * always carry a short image URL — never the inline SVG — so card previews
 * paint from the main catalog request alone. Shipping inline SVGs made the
 * per-category response ~280 KB, and when that one request failed on iOS
 * ("Load failed") every preview stayed an empty placeholder.
 */
function toCatalogItem(item, { assetBase = "", decoded = null, merchInfo = null } = {}) {
  const normalized = normalizeItem(item);
  if (!normalized) return normalized;
  const isImage = IMAGE_ASSET_CATEGORIES.has(normalized.category);
  const asset = isImage
    ? catalogImageUrl(normalized, normalized.asset_url, "asset", assetBase, decoded ? decoded.asset : undefined)
    : null;
  const preview =
    isImage && isUsableAsset(normalized.preview_url) && normalized.preview_url !== normalized.asset_url
      ? catalogImageUrl(normalized, normalized.preview_url, "preview", assetBase, decoded ? decoded.preview : undefined)
      : null;
  return {
    id: normalized.id,
    sku: normalized.sku,
    name: normalized.name,
    description: normalized.description,
    category: normalized.category,
    asset_url: asset,
    preview_url: preview,
    price_descoin: normalized.price_descoin,
    theme_key: normalized.theme_key,
    badge_icon: normalized.badge_icon,
    title_text: normalized.title_text,
    effect_key: normalized.effect_key,
    rarity: normalized.rarity,
    sort_order: normalized.sort_order,
    country_code: normalized.country_code || null,
    country_region: normalized.country_region || null,
    country_kind: normalized.country_kind || null,
    // Browse only unless an admin allowed it (lib/shopDirectSale.js); s2- items carry their
    // own text in 7 languages and the set they belong to.
    direct_sale: require("./shopDirectSale").directSaleAllowed(normalized),
    set_key: normalized.set_key || null,
    i18n: normalized.i18n || null,
    // Effective (sale) price in price_descoin, list price, stock and time limits.
    ...(merchInfo || {}),
  };
}

/**
 * Active catalog, optionally one category. `assetBase` is the public API
 * origin (e.g. https://des-call.onrender.com) used for image URLs — the native
 * apps load the UI from a custom scheme, so the URL must be absolute.
 * `includeAssets` is accepted for older clients and no longer changes the
 * payload: image URLs are always present.
 */
async function listActiveItems({ category = null, includeAssets = false, assetBase = "", now = Date.now(), campaigns = null } = {}) {
  void includeAssets;
  if (category && isClosedCategory(category)) return [];
  const merch = require("./shopMerch");
  const { items, assetsById } = await getActiveCatalog();
  let live = campaigns;
  if (!live) {
    try {
      live = (await require("./shopMerchStore").getContext()).campaigns;
    } catch {
      live = [];
    }
  }
  const out = [];
  for (const item of items) {
    if (category && item.category !== category) continue;
    // Hidden until its window opens, gone after it closes; sold out stays listed (disabled).
    const av = merch.availability(item, live, now);
    if (!merch.isListed(av)) continue;
    out.push(
      toCatalogItem(item, {
        assetBase,
        decoded: assetsById.get(String(item.id)) || null,
        merchInfo: merch.merchFields(item, live, now),
      })
    );
  }
  return out;
}

/**
 * Storefront for the user shop: listed items plus the admin-ordered sections and the recent
 * shop updates. Same for everyone (cacheable).
 */
async function getStorefront({ assetBase = "", now = Date.now() } = {}) {
  const merch = require("./shopMerch");
  const store = require("./shopMerchStore");
  let ctx = { campaigns: [], sections: [], updates: [] };
  try {
    ctx = await store.getContext();
  } catch {
    /* sections are optional */
  }
  const items = await listActiveItems({ assetBase, now, campaigns: ctx.campaigns });
  let sections = [];
  if (ctx.sections.length) {
    const { items: raw } = await getActiveCatalog();
    const listed = new Set(items.map((it) => String(it.id)));
    const forSections = raw
      .filter((it) => listed.has(String(it.id)))
      .map((it) => ({ ...it, ...merch.merchFields(it, ctx.campaigns, now) }));
    const sales = ctx.sections.some((s) => s.kind === "bestsellers") ? await store.salesByItem(7) : new Map();
    sections = merch.resolveSections(ctx.sections, forSections, { now, salesByItem: sales, campaigns: ctx.campaigns });
  }
  const updates = (ctx.updates || []).map((u) => ({ id: u.id, body: u.body, itemIds: u.item_ids || [], at: u.created_at }));
  return { items, sections, updates, serverTime: new Date(now).toISOString() };
}

/**
 * Turn off shop sound packs and clear anyone who still has one equipped.
 * Idempotent. Default audio is an empty equipped_sound_pack_id.
 */
/**
 * Insert any atelier chat-bubble SKUs that are not in shop_items yet.
 * Idempotent. Safe to call on every boot.
 */
async function ensureChatBubbleCatalog() {
  const { CHAT_BUBBLE_CATALOG } = require("./chatBubbleCatalog");
  const skus = CHAT_BUBBLE_CATALOG.map((item) => item.sku);
  const { data, error } = await supabase.from("shop_items").select("sku").in("sku", skus);
  if (error) throw error;
  const have = new Set((data || []).map((row) => row.sku));
  let created = 0;
  for (const item of CHAT_BUBBLE_CATALOG) {
    if (have.has(item.sku)) continue;
    const { error: insertError } = await supabase.from("shop_items").insert({
      sku: item.sku,
      name: item.name,
      description: item.description,
      category: "chat_bubble",
      asset_url: "data:,",
      preview_url: null,
      price_cents: 0,
      price_descoin: item.price_descoin,
      theme_key: null,
      badge_icon: null,
      title_text: null,
      effect_key: item.effect_key,
      rarity: item.rarity,
      sort_order: item.sort_order,
      active: true,
    });
    if (insertError) throw insertError;
    created += 1;
  }
  if (created) {
    invalidateCatalogCache();
    console.log(`[shop] chat bubble catalog inserted ${created}`);
  }
  return created;
}

/**
 * Insert any sigil name-effect SKUs that are not in shop_items yet.
 * Idempotent. Safe to call on every boot.
 */
async function ensureNameEffectCatalog() {
  const { NAME_EFFECT_CATALOG } = require("./nameEffectCatalog");
  const skus = NAME_EFFECT_CATALOG.map((item) => item.sku);
  const { data, error } = await supabase.from("shop_items").select("sku").in("sku", skus);
  if (error) throw error;
  const have = new Set((data || []).map((row) => row.sku));
  let created = 0;
  for (const item of NAME_EFFECT_CATALOG) {
    if (have.has(item.sku)) continue;
    const { error: insertError } = await supabase.from("shop_items").insert({
      sku: item.sku,
      name: item.name,
      description: item.description,
      category: "name_effect",
      asset_url: "data:,",
      preview_url: null,
      price_cents: 0,
      price_descoin: item.price_descoin,
      theme_key: null,
      badge_icon: null,
      title_text: null,
      effect_key: item.effect_key,
      rarity: item.rarity,
      sort_order: item.sort_order,
      active: true,
    });
    if (insertError) throw insertError;
    created += 1;
  }
  if (created) {
    invalidateCatalogCache();
    console.log(`[shop] name effect catalog inserted ${created}`);
  }
  return created;
}

/**
 * Insert scene-theme SKUs that are not in shop_items yet.
 * Idempotent. Does not update or delete existing rows.
 */
async function ensureGlassThemeCatalog() {
  const { GLASS_THEME_CATALOG } = require("./glassThemeCatalog");
  const skus = GLASS_THEME_CATALOG.map((item) => item.sku);
  const { data, error } = await supabase.from("shop_items").select("sku").in("sku", skus);
  if (error) throw error;
  const have = new Set((data || []).map((row) => row.sku));
  let created = 0;
  for (const item of GLASS_THEME_CATALOG) {
    if (have.has(item.sku)) continue;
    const { error: insertError } = await supabase.from("shop_items").insert({
      sku: item.sku,
      name: item.name,
      description: item.description,
      category: "theme",
      asset_url: "data:,",
      preview_url: null,
      price_cents: 0,
      price_descoin: item.price_descoin,
      theme_key: item.key,
      badge_icon: null,
      title_text: null,
      effect_key: null,
      rarity: item.rarity,
      sort_order: item.sort_order,
      active: true,
    });
    if (insertError) throw insertError;
    created += 1;
  }
  if (created) {
    invalidateCatalogCache();
    console.log(`[shop] glass theme catalog inserted ${created}`);
  }
  return created;
}

async function retireSoundPacks() {
  const { error: itemError } = await supabase
    .from("shop_items")
    .update({ active: false })
    .eq("category", "sound_pack")
    .eq("active", true);
  if (itemError) throw itemError;
  invalidateCatalogCache();

  const { error: userError } = await supabase
    .from("users")
    .update({ equipped_sound_pack_id: null })
    .not("equipped_sound_pack_id", "is", null);
  if (userError) throw userError;
}

async function listAllItems() {
  const { data, error } = await supabase
    .from("shop_items")
    .select(ITEM_COLUMNS)
    .order("sort_order", { ascending: true });
  if (error) throw error;
  return (data || []).map(normalizeItem);
}

async function getItemById(itemId) {
  if (!itemId) return null;
  const { data, error } = await supabase
    .from("shop_items")
    .select(ITEM_COLUMNS)
    .eq("id", itemId)
    .maybeSingle();
  if (error) throw error;
  return normalizeItem(data || null);
}

async function createItem(fields) {
  const payload = {
    ...fields,
    asset_url: normalizeAssetUrl(fields.asset_url),
    preview_url: normalizeAssetUrl(fields.preview_url),
  };
  const { data, error } = await supabase.from("shop_items").insert(payload).select(ITEM_COLUMNS).single();
  invalidateCatalogCache();
  if (error) throw error;
  return normalizeItem(data);
}

async function updateItem(itemId, fields) {
  const payload = { ...fields };
  if ("asset_url" in payload) payload.asset_url = normalizeAssetUrl(payload.asset_url);
  if ("preview_url" in payload) payload.preview_url = normalizeAssetUrl(payload.preview_url);
  const { data, error } = await supabase
    .from("shop_items")
    .update(payload)
    .eq("id", itemId)
    .select(ITEM_COLUMNS)
    .maybeSingle();
  invalidateCatalogCache();
  if (error) throw error;
  return normalizeItem(data);
}

async function getUserInventory(userId) {
  return (await getUserInventoryWithRetired(userId)).inventory;
}

/**
 * Inventory plus how many owned rows sit in retired categories (titles since
 * 2.13.0). Those rows stay in the table but are never shown or equipped; the
 * Envanter view only mentions how many there were.
 */
// A big inventory (an account that owns the whole catalogue, ~900 rows) put every item id
// in one `id=in.(...)` URL (~33 KB): the request failed and the Envanter view read as empty
// (owner report, Dec 2026). Ids go in chunks, rows are read page by page past PostgREST's
// 1000-row cap.
const INVENTORY_ID_CHUNK = 150;
const INVENTORY_PAGE = 1000;

async function getUserInventoryWithRetired(userId) {
  const rows = [];
  for (let from = 0; ; from += INVENTORY_PAGE) {
    const { data, error } = await supabase
      .from("user_inventory")
      .select("id, item_id, acquired_via, gifted_by, gift_message, acquired_at")
      .eq("user_id", userId)
      .order("acquired_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + INVENTORY_PAGE - 1);
    if (error) throw error;
    const page = data || [];
    rows.push(...page);
    if (page.length < INVENTORY_PAGE) break;
  }
  if (!rows.length) return { inventory: [], retiredTitles: 0 };

  // Two-step fetch (instead of a Postgrest embed) keeps this portable across
  // both the real supabase-js client and the lightweight fake used in tests.
  const itemIds = [...new Set(rows.map((r) => r.item_id))];
  const items = [];
  for (let i = 0; i < itemIds.length; i += INVENTORY_ID_CHUNK) {
    const { data: part, error: itemsError } = await supabase
      .from("shop_items")
      .select(ITEM_COLUMNS)
      .in("id", itemIds.slice(i, i + INVENTORY_ID_CHUNK));
    if (itemsError) throw itemsError;
    items.push(...(part || []));
  }
  let normalizedItems = items.map(normalizeItem);
  // Market 2.0 rows carry their name / description in 7 languages (shop_items.i18n), so the
  // inventory, the owned-theme list and the equip toasts are not English in every language.
  if (normalizedItems.some((i) => isShop2Sku(i.sku))) {
    try {
      const directSale = require("./shopDirectSale");
      normalizedItems = directSale.withShop2Meta(normalizedItems, await directSale.shop2Meta());
    } catch (err) {
      console.warn("[shop] inventory item text unavailable:", err?.message || err);
    }
  }
  const itemById = new Map(normalizedItems.map((i) => [i.id, i]));

  const retiredTitles = rows.filter((row) => itemById.get(row.item_id)?.category === "profile_title").length;
  const inventory = rows
    .filter((row) => !isRemovedCosmeticItem(itemById.get(row.item_id)))
    .map((row) => ({
    id: row.id,
    itemId: row.item_id,
    acquiredVia: row.acquired_via,
    giftedBy: row.gifted_by,
    giftMessage: row.gift_message,
    acquiredAt: row.acquired_at,
    item: itemById.get(row.item_id) || null,
  }));
  return { inventory, retiredTitles };
}

async function userOwnsItem(userId, itemId) {
  const { data, error } = await supabase
    .from("user_inventory")
    .select("id")
    .eq("user_id", userId)
    .eq("item_id", itemId)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

/**
 * Add an item to a user's inventory. Idempotent — re-granting an item the
 * user already owns (e.g. a duplicate webhook delivery) is a harmless no-op.
 */
async function grantItem(userId, itemId, { acquiredVia = "purchase", giftedBy = null, giftMessage = null } = {}) {
  // Gifts get notified_at = null so the recipient's next connect (whether
  // that's right now or days later) delivers the celebratory popup exactly
  // once. Purchases don't need it -- the buyer already sees a live toast.
  const notifiedAt = acquiredVia === "gift" ? null : new Date().toISOString();
  // A 24 h try-on from the daily wheel (acquired_via 'wheel_trial') is replaced by a real copy
  // (purchase, gift, ...): drop the trial row first so the upsert below inserts the real one and
  // the wheel sweeper never takes it off.
  if (acquiredVia !== "wheel_trial") {
    const { error: trialError } = await supabase.from("user_inventory").delete().eq("user_id", userId).eq("item_id", itemId).eq("acquired_via", "wheel_trial");
    if (trialError && !/does not exist|schema cache/i.test(String(trialError.message || ""))) throw trialError;
  }
  const { data, error } = await supabase
    .from("user_inventory")
    .upsert(
      {
        user_id: userId,
        item_id: itemId,
        acquired_via: acquiredVia,
        gifted_by: giftedBy,
        gift_message: giftMessage,
        notified_at: notifiedAt,
      },
      { onConflict: "user_id,item_id", ignoreDuplicates: true }
    )
    .select("id, item_id, acquired_via, gifted_by, gift_message, acquired_at")
    .maybeSingle();
  if (error) throw error;
  return data;
}

/**
 * Gifts granted while the recipient was offline (or gifts predating this
 * feature) that haven't been shown as a popup yet. Called on every socket
 * connect so the celebratory popup surfaces on the next login, not just
 * for admins gifting an already-online user.
 */
async function getUnnotifiedGifts(userId) {
  const { data, error } = await supabase
    .from("user_inventory")
    .select("id, item_id, gifted_by, gift_message, acquired_at")
    .eq("user_id", userId)
    .eq("acquired_via", "gift")
    .is("notified_at", null)
    .order("acquired_at", { ascending: true });
  if (error) throw error;
  const rows = data || [];
  if (!rows.length) return [];

  const itemIds = [...new Set(rows.map((r) => r.item_id))];
  const gifterIds = [...new Set(rows.map((r) => r.gifted_by).filter(Boolean))];
  const [{ data: items }, { data: gifters }] = await Promise.all([
    supabase.from("shop_items").select(ITEM_COLUMNS).in("id", itemIds),
    gifterIds.length
      ? supabase.from("users").select("id, username").in("id", gifterIds)
      : Promise.resolve({ data: [] }),
  ]);
  const itemById = new Map((items || []).map((i) => [i.id, i]));
  const gifterById = new Map((gifters || []).map((u) => [u.id, u]));

  return rows
    .filter((row) => !isRemovedCosmeticItem(itemById.get(row.item_id)))
    .map((row) => ({
    inventoryId: row.id,
    item: itemById.get(row.item_id) || null,
    message: row.gift_message || null,
    from: row.gifted_by ? gifterById.get(row.gifted_by) || null : null,
  }));
}

async function markGiftsNotified(inventoryIds) {
  if (!inventoryIds || !inventoryIds.length) return;
  const { error } = await supabase
    .from("user_inventory")
    .update({ notified_at: new Date().toISOString() })
    .in("id", inventoryIds);
  if (error) throw error;
}

async function equipItem(userId, category, itemId) {
  const column = EQUIP_COLUMN_BY_CATEGORY[category];
  if (!column) throw new Error(`Invalid shop category: ${category}`);
  const nextId = isClosedCategory(category) ? null : itemId || null;
  const { error } = await supabase
    .from("users")
    .update({ [column]: nextId })
    .eq("id", userId);
  if (error) throw error;
  if (category === "voice_tile" || category === "join_sound") require("./voiceCosmetics").resetAvailability();
}

const EQUIPPED_USER_COLUMNS =
  "equipped_avatar_frame_id, equipped_banner_id, equipped_background_id, equipped_theme_id, " +
  "equipped_badge_id, equipped_title_id, equipped_name_effect_id, equipped_avatar_effect_id, equipped_chat_bubble_id, " +
  "equipped_presence_flare_id, equipped_profile_aura_id, equipped_sound_pack_id, " +
  "equipped_typing_flare_id, equipped_reaction_burst_id, equipped_call_overlay_id, equipped_country_id, equipped_profile_color_id";

const EMPTY_EQUIPPED = {
  avatarFrame: null,
  banner: null,
  background: null,
  theme: null,
  badge: null,
  title: null,
  nameEffect: null,
  avatarEffect: null,
  chatBubble: null,
  presenceFlare: null,
  profileAura: null,
  soundPack: null,
  typingFlare: null,
  reactionBurst: null,
  callOverlay: null,
  country: null,
  profileColor: null,
  specialBadge: null,
  voiceTile: null,
  joinSound: null,
};

/** Resolves one user's equip slots (all cosmetic categories) into full item records. */
const EQUIPPED_ID_FIELDS = [
  "equipped_avatar_frame_id",
  "equipped_banner_id",
  "equipped_background_id",
  "equipped_theme_id",
  "equipped_badge_id",
  "equipped_title_id",
  "equipped_name_effect_id",
  "equipped_avatar_effect_id",
  "equipped_chat_bubble_id",
  "equipped_presence_flare_id",
  "equipped_profile_aura_id",
  "equipped_sound_pack_id",
  "equipped_typing_flare_id",
  "equipped_reaction_burst_id",
  "equipped_call_overlay_id",
  "equipped_country_id",
  "equipped_profile_color_id",
];

function equippedRecord(user, byId) {
  if (!user) return { ...EMPTY_EQUIPPED };
  const pick = (field) => {
    const id = user[field];
    return id ? byId.get(id) || null : null;
  };
  // Frames / badges resolve only for Market 2.0 rows; an old stored id is ignored.
  const pickShop2 = (field) => leanShop2Cosmetic(pick(field));
  return {
    avatarFrame: pickShop2("equipped_avatar_frame_id"), // old frames (2.10.114) stay ignored
    banner: pick("equipped_banner_id"),
    background: null, // profile backgrounds removed 2026-10-31; the stored id is ignored
    theme: pick("equipped_theme_id"),
    badge: pickShop2("equipped_badge_id"), // old badges (2026-10-26) stay ignored
    title: null, // titles retired in 2.13.0; the stored id is ignored
    nameEffect: pick("equipped_name_effect_id"),
    avatarEffect: pick("equipped_avatar_effect_id"),
    chatBubble: pick("equipped_chat_bubble_id"),
    presenceFlare: pick("equipped_presence_flare_id"),
    profileAura: pick("equipped_profile_aura_id"),
    soundPack: null,
    typingFlare: pick("equipped_typing_flare_id"),
    reactionBurst: pick("equipped_reaction_burst_id"),
    callOverlay: pick("equipped_call_overlay_id"),
    country: pick("equipped_country_id"),
    profileColor: pick("equipped_profile_color_id"),
  };
}

async function getEquippedCosmeticsForUser(userId) {
  const map = await getEquippedCosmeticsForUsers([userId]);
  return map.get(userId) || { ...EMPTY_EQUIPPED };
}

/** Two queries for every sender on a message page, not two queries per sender. */
async function getEquippedCosmeticsForUsers(userIds) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  const out = new Map();
  if (!ids.length) return out;
  const { data: users, error } = await supabase
    .from("users")
    .select(`id, ${EQUIPPED_USER_COLUMNS}`)
    .in("id", ids);
  if (error || !users) {
    for (const id of ids) out.set(id, { ...EMPTY_EQUIPPED });
    return out;
  }
  const itemIds = new Set();
  for (const user of users) {
    for (const field of EQUIPPED_ID_FIELDS) {
      if (user[field]) itemIds.add(user[field]);
    }
  }
  const byId = new Map();
  if (itemIds.size) {
    const now = Date.now();
    const missing = [];
    for (const id of itemIds) {
      const hit = itemRowCache.get(id);
      if (hit && now - hit.at < ITEM_ROW_TTL_MS) byId.set(id, { ...hit.item });
      else missing.push(id);
    }
    if (missing.length) {
      const { data: shopRows } = await supabase
        .from("shop_items")
        .select(ITEM_COLUMNS)
        .in("id", missing);
      for (const item of shopRows || []) {
        const normalized = normalizeItem(item);
        byId.set(item.id, normalized);
        itemRowCache.set(item.id, { at: now, item: { ...normalized } });
      }
      while (itemRowCache.size > 2000) itemRowCache.delete(itemRowCache.keys().next().value);
    }
    // Market 2.0 badges show their name as a tooltip: give the lean record the 7-language name.
    if ([...byId.values()].some((i) => i.category === "profile_badge" && isShop2Sku(i.sku))) {
      try {
        const meta = await require("./shopDirectSale").shop2Meta();
        for (const [id, item] of byId) {
          const m = item.category === "profile_badge" && isShop2Sku(item.sku) ? meta.get(String(id)) : null;
          if (m?.i18n?.name) byId.set(id, { ...item, i18n: { name: m.i18n.name } });
        }
      } catch {
        /* English row name stays the fallback */
      }
    }
  }
  // Special badge worn next to the country flag (tolerant: empty before its migration).
  const specialById = await require("./specialBadges").equippedForUsers(ids).catch(() => new Map());
  // Voice tile + join sound (Market 2.0; tolerant: empty before the seed migration).
  const voiceById = await require("./voiceCosmetics").loadVoiceEquipped(ids).catch(() => new Map());
  const seen = new Set();
  for (const user of users) {
    seen.add(user.id);
    const voice = voiceById.get(user.id);
    out.set(user.id, {
      ...equippedRecord(user, byId),
      specialBadge: specialById.get(user.id) || null,
      voiceTile: voice?.voiceTile || null,
      joinSound: voice?.joinSound || null,
    });
  }
  for (const id of ids) {
    if (!seen.has(id)) out.set(id, { ...EMPTY_EQUIPPED });
  }
  return out;
}

async function getEquippedForUsers(userIds) {
  if (!userIds || !userIds.length) return new Map();
  const { data, error } = await supabase
    .from("users")
    .select(`id, ${EQUIPPED_USER_COLUMNS}`)
    .in("id", userIds);
  if (error) throw error;
  // Frame / badge ids count only when they point at a Market 2.0 row.
  const revivedIds = [...new Set((data || []).flatMap((u) => [u.equipped_avatar_frame_id, u.equipped_badge_id]).filter(Boolean))];
  const shop2Ids = new Set();
  if (revivedIds.length) {
    const { data: rows } = await supabase.from("shop_items").select("id, sku").in("id", revivedIds);
    for (const row of rows || []) if (isShop2Sku(row.sku)) shop2Ids.add(row.id);
  }
  const revived = (id) => (id && shop2Ids.has(id) ? id : null);
  const map = new Map();
  (data || []).forEach((u) => {
    map.set(u.id, {
      avatarFrameId: revived(u.equipped_avatar_frame_id),
      bannerId: u.equipped_banner_id,
      backgroundId: null,
      themeId: u.equipped_theme_id,
      badgeId: revived(u.equipped_badge_id),
      titleId: null,
      nameEffectId: u.equipped_name_effect_id,
      avatarEffectId: u.equipped_avatar_effect_id,
      chatBubbleId: u.equipped_chat_bubble_id,
      presenceFlareId: u.equipped_presence_flare_id,
      profileAuraId: u.equipped_profile_aura_id,
      soundPackId: null,
      typingFlareId: u.equipped_typing_flare_id,
      reactionBurstId: u.equipped_reaction_burst_id,
      callOverlayId: u.equipped_call_overlay_id,
      countryId: u.equipped_country_id || null,
      profileColorId: u.equipped_profile_color_id || null,
    });
  });
  return map;
}

module.exports = {
  EQUIP_COLUMN_BY_CATEGORY,
  COUNTRY_CATEGORY,
  RETIRED_SHOP_CATEGORIES,
  REMOVED_COSMETIC_CATEGORIES,
  SHOP2_REVIVED_CATEGORIES,
  isShop2Sku,
  isRemovedCosmeticItem,
  isRetiredShopItem,
  isClosedCategory,
  leanShop2Cosmetic,
  IMAGE_ASSET_CATEGORIES,
  listActiveItems,
  getStorefront,
  getCatalogAsset,
  invalidateCatalogCache,
  decodeDataImage,
  ensureChatBubbleCatalog,
  ensureNameEffectCatalog,
  ensureGlassThemeCatalog,
  retireSoundPacks,
  listAllItems,
  getItemById,
  createItem,
  updateItem,
  getUserInventory,
  getUserInventoryWithRetired,
  userOwnsItem,
  grantItem,
  getUnnotifiedGifts,
  markGiftsNotified,
  equipItem,
  getEquippedCosmeticsForUser,
  getEquippedCosmeticsForUsers,
  getEquippedForUsers,
};
