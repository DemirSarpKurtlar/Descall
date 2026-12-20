/**
 * Mağaza: the full-page desktop Store of the new desktop navigation (owner pick draft A
 * "Vitrin rafları", docs/design/desk-store/draft-a.*). Opens in the main area from the
 * column's Mağaza row (route /store, desk nav only; everywhere else Mağaza stays
 * /settings/shop).
 *
 * Owner rule (13 Dec 2026): the wide version of Ayarlar > Mağaza, the same system: the 2 sets of
 * this period, today's 4 storefront cards (4 different categories) and the night market while it
 * is open. Never a category shelf or "all products" (lib/deskStore.js). Envanter and Gece pazarı
 * open the very Market 2.0 tab of Ayarlar > Mağaza in place (ShopPanel marketOnly).
 *
 * Top bar (Mağaza, search with Ctrl K, wallet + bugün +N + Kazan, Envanter), chips (Tümü, Setler,
 * Gece pazarı while open) with the storefront refresh time, hero carousel of the rotation sets
 * (live profile card + chat line wearing the set), Günün ürünleri (4 cards), Gece pazarı.
 * Purchases and equips are optimistic with rollback; errors go through the shared toast.
 * Styles: styles/desk-store.css (dst-). Strings: dstore.* (7 locales).
 */
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Clock, Layers, Moon, Package, Plus, Search, Sparkles, Store, X } from "../ui/Icon.jsx";
import { useLocale } from "../../context/LocaleContext";
import { useToast } from "../../context/ToastContext";
import { formatNumber } from "../../i18n/format.js";
import shop2Api from "../../lib/shop2Api.js";
import {
  composeTryOnUser,
  idempotencyKey,
  localText,
  normalizeNightMarket,
  normalizeRotation,
  normalizeSet,
  normalizeSetSummary,
  normalizeStorefront,
} from "../../lib/shop2Logic.js";
import { SHOP2_EVENTS } from "../../hooks/useShop2.js";
import { requestShop2Focus } from "../../lib/shop2Look.js";
import { getMe } from "../../api/auth";
import { getToken, setUser } from "../../lib/storage";
import { normalizeUser } from "../../lib/userProfile";
import {
  buildHero,
  buildNightCards,
  buildOffer,
  buildSetBoards,
  buildToday,
  TODAY_SLOTS,
  markOwned,
  nightClosedInfo,
  nightSummary,
  purchasePlan,
  rotationEndsAt,
  searchOffer,
  searchSuggestions,
  setBoardsSummary,
  storeCategoryVisible,
  wearing,
} from "../../lib/deskStore.js";
import { CardGrid, Coin, Hero, LoadingBody, useDuration, useItemName, useItemLabels } from "./DeskStoreParts.jsx";
import DeskStoreDialog from "./DeskStoreDialog.jsx";
import { NightStrip, SetBoards } from "./DeskStoreBoards.jsx";
import { DailyWheelCard } from "./wheel/DailyWheelEntries.jsx";
import { couponPrice } from "../../lib/dailyWheel.js";
import { useDailyWheel } from "../../lib/dailyWheelStore.js";

// Envanter / Gece pazarı: the Market 2.0 tab of Ayarlar > Mağaza itself (same component).
const ShopPanel = lazy(() => import("../settings/ShopPanel.jsx"));
import "../../styles/shop2-ui.css";
import "../../styles/desk-store.css";

const arr = (v) => (Array.isArray(v) ? v : []);

/** ShopPanel's `equipped` ids from the signed-in user (same map as UserPanel). */
function equippedOf(me) {
  const id = (k) => me?.[k]?.id || null;
  return {
    bannerId: id("equippedBanner"),
    backgroundId: id("equippedBackground"),
    themeId: id("equippedTheme"),
    countryId: id("equippedCountry"),
    nameEffectId: id("equippedNameEffect"),
    avatarEffectId: id("equippedAvatarEffect"),
    chatBubbleId: id("equippedChatBubble"),
    presenceFlareId: id("equippedPresenceFlare"),
    profileAuraId: id("equippedProfileAura"),
    soundPackId: id("equippedSoundPack"),
    typingFlareId: id("equippedTypingFlare"),
    reactionBurstId: id("equippedReactionBurst"),
    callOverlayId: id("equippedCallOverlay"),
    profileColorId: id("equippedProfileColor"),
  };
}

/** Market 2.0 data of the current offer (storefront, rotation sets + pieces, night market). */
async function loadOfferData() {
  const [sf, st, nm] = await Promise.allSettled([shop2Api.storefront(), shop2Api.sets(), shop2Api.nightMarket()]);
  if (sf.status === "rejected" && st.status === "rejected") throw sf.reason || st.reason;
  const storefront = sf.status === "fulfilled" ? normalizeStorefront(sf.value) : null;
  const sets = st.status === "fulfilled" ? arr(st.value?.sets).map(normalizeSetSummary).filter((s) => s && s.inRotation !== false) : [];
  const rotation = st.status === "fulfilled" ? normalizeRotation(st.value?.rotation) : null;
  const night = nm.status === "fulfilled" ? normalizeNightMarket(nm.value) : null;
  const details = await Promise.allSettled(sets.map((s) => shop2Api.set(s.key)));
  const setDetails = {};
  details.forEach((d, i) => {
    if (d.status === "fulfilled") {
      const n = normalizeSet(d.value);
      if (n) setDetails[sets[i].key] = n;
    }
  });
  return { storefront, sets, rotation, night, setDetails };
}

function inventoryChanged() {
  try {
    window.dispatchEvent(new CustomEvent(SHOP2_EVENTS.inventory, { detail: { source: "dstore" } }));
  } catch {
    /* no window */
  }
}

export default function DeskStorePage({ me, onProfileUpdated, onOpenSettingsTab }) {
  const { t, locale } = useLocale();
  const { toast } = useToast();
  const nameOf = useItemName();
  const labelsOf = useItemLabels();
  const dur = useDuration();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [ownedLocal, setOwnedLocal] = useState(() => new Set());
  const [balance, setBalance] = useState(null);
  const [view, setView] = useState({ kind: "home" });
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [heroIndex, setHeroIndex] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const searchRef = useRef(null);
  const scrollRef = useRef(null);
  const meRef = useRef(me);
  meRef.current = me;

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setError(null);
    try {
      const next = await loadOfferData();
      setData(next);
      setOwnedLocal(new Set());
      if (next.storefront?.balance != null) setBalance(next.storefront.balance);
      setError(null);
    } catch (err) {
      if (!quiet) setError(err || new Error("load"));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Live: a new storefront day, a gift, or a purchase made in Ayarlar > Mağaza reloads quietly.
  useEffect(() => {
    let timer = null;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => load({ quiet: true }), 300);
    };
    const onInv = (e) => {
      if (e?.detail?.source === "dstore") return;
      soon();
    };
    window.addEventListener(SHOP2_EVENTS.storefront, soon);
    window.addEventListener(SHOP2_EVENTS.inventory, onInv);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(SHOP2_EVENTS.storefront, soon);
      window.removeEventListener(SHOP2_EVENTS.inventory, onInv);
    };
  }, [load]);

  // Countdowns move once a minute (no animation loop); the storefront reloads when it turns over.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const resetsAt = data?.storefront?.resetsAt ?? null;
  useEffect(() => {
    if (resetsAt != null && now >= resetsAt + 2000) load({ quiet: true });
  }, [now, resetsAt, load]);
  const nightOpensAt = data?.night && !data.night.open ? data.night.nextOpensAt : null;
  // The night market opening while the page is up: reload so the strip becomes the open section.
  useEffect(() => {
    if (nightOpensAt != null && now >= nightOpensAt + 2000) load({ quiet: true });
  }, [now, nightOpensAt, load]);

  // Balance falls back to the profile when the storefront did not send one.
  const wallet = balance != null ? balance : Number.isFinite(Number(me?.descoinBalance)) ? Number(me.descoinBalance) : null;

  const offer = useMemo(() => {
    if (!data) return [];
    const base = buildOffer({ ...data, me });
    return ownedLocal.size ? markOwned(base, [...ownedLocal]) : base;
  }, [data, me, ownedLocal]);
  const wheelCoupon = useDailyWheel().status?.coupon || null;
  // Günlük çark coupon: 15 % off one of today's cards, applied by the server on the purchase.
  const today = useMemo(() => {
    const list = buildToday(offer, data?.storefront);
    if (!wheelCoupon) return list;
    return list.map((e) => (e.owned || !(e.price > 0) ? e : { ...e, base: Math.max(e.base ?? e.price, e.price), price: couponPrice(e.price), coupon: wheelCoupon.pct }));
  }, [offer, data, wheelCoupon]);
  // "4 farklı kategoriden" only when it is true: someone who owns every other category gets
  // cards of one category (the server deals repeats only then), and the line must not lie.
  const todayDiverse = useMemo(() => new Set(today.map((e) => e.category)).size === TODAY_SLOTS, [today]);
  const nightCards = useMemo(() => buildNightCards(offer, data?.night), [offer, data]);
  const night = useMemo(() => nightSummary(data?.night), [data]);
  const slides = useMemo(() => (data ? buildHero(data) : []), [data]);
  // Home "Bu dönemin setleri" (desk-store-fill draft A): both sets as panels, closed night strip.
  const boards = useMemo(() => buildSetBoards(slides, offer, data?.setDetails), [slides, offer, data]);
  const boardsSummary = useMemo(() => setBoardsSummary(boards), [boards]);
  const setsEndAt = rotationEndsAt(data?.rotation, slides);
  const nightClosed = useMemo(() => nightClosedInfo(data?.night, now), [data, now]);
  const heroAt = Math.min(heroIndex, Math.max(0, slides.length - 1));
  const heroSlide = slides[heroAt] || null;
  const heroTryOn = useMemo(() => {
    const d = heroSlide ? data?.setDetails?.[heroSlide.key] : null;
    if (!d) return null;
    const map = {};
    for (const p of arr(d.pieces)) if (p?.item && storeCategoryVisible(p.item.category)) map[p.item.category] = p.item;
    return composeTryOnUser(me, map);
  }, [heroSlide, data, me]);

  const searchOpts = useMemo(() => ({
    nameOf,
    categoryOf: (c) => labelsOf({ category: c }).category,
    setNameOf: (n) => localText(n, locale),
  }), [nameOf, labelsOf, t, locale]);
  const q = query.trim();
  const results = useMemo(() => (q ? searchOffer(offer, q, searchOpts) : []), [offer, q, searchOpts]);
  const suggestions = useMemo(() => (q && !results.length ? searchSuggestions(offer, q, { nameOf }) : []), [offer, q, results.length, nameOf]);

  // Ctrl K / Cmd K focuses the store search (opens it on a narrow window).
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || String(e.key).toLowerCase() !== "k") return;
      if (dialog) return;
      e.preventDefault();
      setSearchOpen(true);
      requestAnimationFrame(() => searchRef.current?.focus());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog]);

  const viewRef = useRef(view);
  viewRef.current = view;
  const go = useCallback((next) => {
    // Back from Envanter / Gece pazarı: purchases and equips made there show in the store.
    const prev = viewRef.current.kind;
    if ((prev === "inventory" || prev === "night") && next.kind !== prev) load({ quiet: true });
    setView(next);
    setQuery("");
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [load]);

  const refreshMe = useCallback(async () => {
    try {
      const { user } = await getMe(getToken());
      const normalized = normalizeUser(user);
      setUser(normalized);
      onProfileUpdated?.(normalized);
    } catch {
      /* the next /auth/me brings it */
    }
  }, [onProfileUpdated]);

  const openDialog = useCallback((entry, mode = "buy") => {
    setDialog({ kind: "item", entry, mode, key: `${entry.key}:${Date.now()}` });
  }, []);
  const openSet = useCallback((slide) => {
    setDialog({ kind: "set", slide, detail: data?.setDetails?.[slide.key] || null, key: `set:${slide.key}:${Date.now()}` });
  }, [data]);

  const equip = useCallback(async (entry, on) => {
    const before = meRef.current;
    const item = entry.item;
    onProfileUpdated?.(wearing(before, item.category, on ? item : null));
    setBusy(true);
    try {
      if (on) await shop2Api.equip([item.id]);
      else await shop2Api.look({ [item.category]: null }, "single");
      toast(t(on ? "dstore.toast.equipped" : "dstore.toast.unequipped", { name: nameOf(item) }), "success");
      setDialog(null);
      inventoryChanged();
      refreshMe();
    } catch (err) {
      onProfileUpdated?.(before);
      toast(err?.message || t("dstore.toast.equipFailed"), "error");
    } finally {
      setBusy(false);
    }
  }, [onProfileUpdated, toast, t, nameOf, refreshMe]);

  const buy = useCallback(async (target, { equip: wear = false } = {}) => {
    if (busy) return;
    const plan = purchasePlan(target.kind === "set" ? { kind: "set", setKey: target.slide.key } : target.entry);
    const beforeMe = meRef.current;
    const beforeBalance = balance;
    const pieces = target.kind === "set" ? arr(target.detail?.pieces).filter((p) => p?.item && !p.owned).map((p) => p.item) : [target.entry.item];
    const price = target.kind === "set" ? target.slide.pay : target.entry.price;
    const ids = pieces.map((it) => String(it.id));
    // Optimistic: owned (+ worn), balance down. Rolled back below when the server says no.
    setBusy(true);
    setOwnedLocal((prev) => new Set([...prev, ...ids]));
    if (beforeBalance != null) setBalance(beforeBalance - price);
    if (wear) {
      let next = beforeMe;
      for (const it of pieces) if (storeCategoryVisible(it.category)) next = wearing(next, it.category, it);
      onProfileUpdated?.(next);
    }
    try {
      let res;
      if (plan.kind === "set") {
        res = await shop2Api.buySet(plan.setKey, { holdToken: idempotencyKey("dstore-set"), expectedPrice: price, equip: wear ? "all" : null });
      } else if (plan.kind === "night") {
        res = await shop2Api.buyNight(plan.cardIndex, { holdToken: idempotencyKey("dstore-night"), price });
        if (wear) await shop2Api.equip([target.entry.item.id]).catch(() => null);
      } else {
        res = await shop2Api.buyItem(target.entry.item.id, { holdToken: idempotencyKey("dstore-item"), price, equip: wear, source: plan.source });
      }
      if (res && Number.isFinite(Number(res.balance))) {
        setBalance(Number(res.balance));
        onProfileUpdated?.({ ...(wear ? meRef.current : beforeMe), descoinBalance: Number(res.balance) });
      }
      const name = target.kind === "set" ? localText(target.slide.name, locale) : nameOf(target.entry.item);
      toast(t(target.kind === "set" ? "dstore.toast.setBought" : wear ? "dstore.toast.boughtEquipped" : "dstore.toast.bought", { name }), "success");
      setDialog(null);
      inventoryChanged();
      refreshMe();
      load({ quiet: true });
    } catch (err) {
      setOwnedLocal((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
      setBalance(beforeBalance);
      if (wear) onProfileUpdated?.(beforeMe);
      toast(err?.message || t("dstore.toast.buyFailed"), "error");
      // A changed price or a card that left the shop: show the store as it is now.
      if (err?.status === 409 || err?.status === 410 || err?.status === 402) load({ quiet: true });
    } finally {
      setBusy(false);
    }
  }, [busy, balance, onProfileUpdated, toast, t, locale, nameOf, refreshMe, load]);

  const gift = useCallback((target) => {
    if (target.kind === "set") requestShop2Focus({ kind: "gift", ref: target.slide.key, target: { setKey: target.slide.key } });
    else {
      const e = target.entry;
      requestShop2Focus({ kind: "gift", ref: e.id, target: { item: e.item, price: e.price, ...(e.source === "night" ? { nightCardIndex: e.cardIndex } : {}) } });
    }
    setDialog(null);
    onOpenSettingsTab?.("shop");
  }, [onOpenSettingsTab]);

  // Envanter opens in the store itself (owner rule 13 Dec), not in Ayarlar > Mağaza.
  const openInventory = useCallback(() => go({ kind: "inventory" }), [go]);
  // A link inside Envanter / Gece pazarı to another Market 2.0 tab comes back here.
  const onMarketLeave = useCallback((tab, setKey) => {
    if (tab === "sets") go(setKey ? { kind: "set", key: setKey } : { kind: "sets" });
    else if (tab === "night") go({ kind: "night" });
    else if (tab === "inventory") go({ kind: "inventory" });
    else go({ kind: "home" });
  }, [go]);
  const marketPanel = (only) => (
    <div className="dst-inner dst-market" data-store-view={only}>
      <Suspense fallback={<LoadingBody />}>
        <ShopPanel
          me={me}
          equipped={equippedOf(me)}
          balance={wallet ?? 0}
          onBalanceChange={(next) => {
            if (typeof next === "number") {
              setBalance(next);
              onProfileUpdated?.({ ...(meRef.current || {}), descoinBalance: next });
            }
          }}
          onEquippedChange={refreshMe}
          marketOnly={only}
          onMarketLeave={onMarketLeave}
        />
      </Suspense>
    </div>
  );
  const openWallet = useCallback(() => {
    setDialog(null);
    onOpenSettingsTab?.("wallet");
  }, [onOpenSettingsTab]);

  const refreshLeft = dur(resetsAt, now);
  const earned = data?.storefront?.earnedToday || 0;

  // ── body by view ──────────────────────────────────────────────
  let body;
  if (view.kind === "inventory" || view.kind === "night") {
    body = marketPanel(view.kind);
  } else if (error && !data) {
    body = (
      <div className="dst-inner">
        <div className="dst-boxed"><div className="dst-empty" data-store-error="">
          <span className="dst-empty-ic"><Store size={28} /></span>
          <h3>{t("dstore.state.errorTitle")}</h3>
          <p>{t("dstore.state.errorBody")}</p>
          <div className="dst-empty-acts"><button type="button" className="dst-btn is-pri" onClick={() => load()}>{t("dstore.state.retry")}</button></div>
        </div></div>
      </div>
    );
  } else if (!data) {
    body = <LoadingBody />;
  } else if (q) {
    body = (
      <div className="dst-inner" data-store-view="search">
        {results.length ? (
          <>
            <div className="dst-res"><b>{t("dstore.state.results", { n: results.length, q })}</b><span className="dst-grow" /><span className="dst-cnt">{t("dstore.state.searched")}</span></div>
            <CardGrid entries={results} me={me} onOpen={openDialog} onEquip={equip} showCategory />
          </>
        ) : (
          <>
            <div className="dst-res"><b>{t("dstore.state.noResult", { q })}</b><span className="dst-grow" /><span className="dst-cnt">{t("dstore.state.searched")}</span></div>
            <div className="dst-boxed"><div className="dst-empty" data-store-empty="">
              <span className="dst-empty-ic"><Search size={28} /></span>
              <h3>{t("dstore.state.noMatchTitle")}</h3>
              <p>{t("dstore.state.noMatchBody")}</p>
              <div className="dst-empty-acts">
                {suggestions.map((s) => (
                  <button type="button" key={s} className="dst-chip" onClick={() => setQuery(s)}><Search size={13} className="dst-ic" />{s}</button>
                ))}
                <button type="button" className="dst-btn is-gho" onClick={() => { setQuery(""); searchRef.current?.focus(); }}><X size={14} />{t("dstore.clearSearch")}</button>
              </div>
            </div></div>
            {today.length ? (
              <section aria-label={t("dstore.state.suggest")}>
                <div className="dst-head"><Sparkles size={18} className="dst-ic" /><h2 className="dst-h2">{t("dstore.state.suggest")}</h2></div>
                <CardGrid entries={today} me={me} onOpen={openDialog} onEquip={equip} showCategory />
              </section>
            ) : null}
          </>
        )}
      </div>
    );
  } else if (!offer.length && !slides.length) {
    body = (
      <div className="dst-inner">
        <div className="dst-boxed"><div className="dst-empty" data-store-empty-offer="">
          <span className="dst-empty-ic"><Store size={28} /></span>
          <h3>{t("dstore.state.emptyTitle")}</h3>
          {refreshLeft ? <p>{t("dstore.state.emptyBody", { time: refreshLeft })}</p> : null}
        </div></div>
      </div>
    );
  } else if (view.kind === "sets" || view.kind === "set") {
    const list = view.kind === "set" ? slides.filter((s) => s.key === view.key) : slides;
    body = (
      <div className="dst-inner" data-store-view={view.kind === "set" ? `set:${view.key}` : "sets"}>
        {list.map((s) => {
          const pieces = offer.filter((e) => e.setKey === s.key);
          return (
            <section key={s.key} aria-label={t("dstore.view.setTitle", { name: localText(s.name, locale) })}>
              <div className="dst-head">
                <Layers size={18} className="dst-ic" />
                <h2 className="dst-h2">{t("dstore.view.setTitle", { name: localText(s.name, locale) })}</h2>
                <span className="dst-cnt">{t("dstore.view.setPieces")}</span>
                <span className="dst-grow" />
                {!s.complete ? (
                  <button type="button" className="dst-btn is-pri" onClick={() => openSet(s)} disabled={!s.detailLoaded}>
                    {t("dstore.view.buySet")} · <Coin /> {formatNumber(s.pay, locale)}
                  </button>
                ) : null}
              </div>
              <CardGrid entries={pieces} me={me} onOpen={openDialog} onEquip={equip} />
            </section>
          );
        })}
      </div>
    );
  } else {
    body = (
      <div className="dst-inner" data-store-view="home">
        <div className="dwh-herorow">
          {slides.length ? (
            <Hero
              slides={slides}
              index={heroAt}
              onIndex={setHeroIndex}
              me={me}
              tryOnUser={heroTryOn}
              onInspect={(s) => go({ kind: "set", key: s.key })}
              onTry={openSet}
            />
          ) : null}
          <DailyWheelCard variant="desk" />
        </div>
        <section aria-labelledby="dst-today-h" data-store-today="">
          <div className="dst-head">
            <Sparkles size={18} className="dst-ic" />
            <h2 className="dst-h2" id="dst-today-h">{t("dstore.todayTitle")}</h2>
            <span className="dst-cnt" data-store-today-sub="">{t(todayDiverse ? "dstore.todaySub" : "dstore.todaySubMine")}</span>
            <span className="dst-grow" />
            {refreshLeft ? <span className="dst-cnt" data-store-today-refresh=""><Clock size={13} className="dst-ic" /> {t("dstore.refresh", { time: refreshLeft })}</span> : null}
          </div>
          {today.length ? (
            <div className="dst-today">
              <CardGrid entries={today} me={me} onOpen={openDialog} onEquip={equip} showCategory />
            </div>
          ) : (
            <p className="dst-cnt">{refreshLeft ? t("dstore.state.emptyBody", { time: refreshLeft }) : t("dstore.state.emptyTitle")}</p>
          )}
        </section>
        <SetBoards
          boards={boards}
          summary={boardsSummary}
          endsAt={setsEndAt}
          now={now}
          me={me}
          onOpen={openDialog}
          onInspect={(s) => go({ kind: "set", key: s.key })}
          onTry={openSet}
        />
        {night ? null : <NightStrip info={nightClosed} now={now} />}
        {night ? (
          <section aria-labelledby="dst-night-h" data-store-night="">
            <div className="dst-head">
              <Moon size={18} className="dst-ic" />
              <h2 className="dst-h2" id="dst-night-h">{t("dstore.night.title")}</h2>
              <span className="dst-cnt">{t("dstore.night.sub", { turned: night.turned, total: night.total })}</span>
              <span className="dst-grow" />
              {dur(night.closesAt, now) ? <span className="dst-cnt"><Clock size={13} className="dst-ic" /> {t("dstore.night.closes", { time: dur(night.closesAt, now) })}</span> : null}
              <button type="button" className="dst-link" onClick={() => go({ kind: "night" })} data-store-night-enter="">
                {t("dstore.night.enter")}<ChevronRight size={14} />
              </button>
            </div>
            {nightCards.length ? (
              <CardGrid entries={nightCards} me={me} onOpen={openDialog} onEquip={equip} showCategory />
            ) : (
              <p className="dst-cnt">{t("dstore.night.none")}</p>
            )}
          </section>
        ) : null}
      </div>
    );
  }

  const chipOn = (kind, id) => !q && view.kind === kind && (id == null || view.id === id);
  const narrowSearch = searchOpen || Boolean(query);

  return (
    <div className="dst" data-testid="desk-store">
      <header className="dst-top">
        <span className="dst-pill"><Store size={18} className="dst-ic" /><h1>{t("dstore.title")}</h1></span>
        {view.kind !== "home" && !q ? (
          <button type="button" className="dst-ibtn is-box" onClick={() => go({ kind: "home" })} aria-label={t("dstore.view.home")} title={t("dstore.view.home")} data-store-back="">
            <ChevronLeft size={17} />
          </button>
        ) : null}
        <span className="dst-grow" />
        <div className={`dst-search${query ? " has-q" : ""}${narrowSearch ? " is-open" : ""}`} role="search">
          <Search size={16} className="dst-ic" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            placeholder={t("dstore.search")}
            aria-label={t("dstore.searchLabel")}
            onChange={(e) => setQuery(e.target.value)}
            onBlur={() => { if (!query) setSearchOpen(false); }}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              if (query) {
                e.preventDefault();
                e.stopPropagation();
                setQuery("");
              } else {
                e.currentTarget.blur();
              }
            }}
            data-store-search=""
          />
          {query ? (
            <button type="button" className="dst-x" onClick={() => { setQuery(""); searchRef.current?.focus(); }} aria-label={t("dstore.clearSearch")}><X size={12} /></button>
          ) : (
            <span className="dst-kbd" aria-hidden="true">{t("dstore.kbd")}</span>
          )}
        </div>
        <button
          type="button"
          className={`dst-ibtn is-box dst-searchbtn${narrowSearch ? " is-hidden" : ""}`}
          aria-label={t("dstore.searchLabel")}
          onClick={() => { setSearchOpen(true); requestAnimationFrame(() => searchRef.current?.focus()); }}
        >
          <Search size={17} />
        </button>
        <div className="dst-wallet" title={t("dstore.walletTitle")} data-store-wallet={wallet ?? ""}>
          <Coin lg />
          <b>{wallet != null ? formatNumber(wallet, locale) : "–"}</b>
          {earned > 0 ? <small>{t("dstore.today", { n: formatNumber(earned, locale) })}</small> : null}
          <button type="button" className="dst-earn" onClick={openWallet} title={t("dstore.earnTitle")}><Plus size={13} weight="bold" /><span>{t("dstore.earn")}</span></button>
        </div>
        <button type="button" className={`dst-btn is-gho dst-inv${view.kind === "inventory" ? " is-on" : ""}`} onClick={openInventory} aria-label={t("dstore.inventory")} aria-pressed={view.kind === "inventory"} data-store-inventory="">
          <Package size={16} /><span>{t("dstore.inventory")}</span>
        </button>
      </header>

      <div className="dst-cats">
        <div className="dst-cats-row" role="tablist" aria-label={t("dstore.title")}>
          <button type="button" role="tab" aria-selected={chipOn("home")} className={`dst-chip${chipOn("home") ? " is-on" : ""}`} onClick={() => go({ kind: "home" })}>{t("dstore.all")}</button>
          {slides.length ? (
            <button type="button" role="tab" aria-selected={chipOn("sets")} className={`dst-chip${chipOn("sets") ? " is-on" : ""}`} onClick={() => go({ kind: "sets" })}><Layers size={14} className="dst-ic" />{t("dstore.sets")}<span className="dst-n">{slides.length}</span></button>
          ) : null}
          {night ? (
            <button type="button" role="tab" aria-selected={chipOn("night")} className={`dst-chip${chipOn("night") ? " is-on" : ""}`} onClick={() => go({ kind: "night" })} data-store-chip="night"><Moon size={14} className="dst-ic" />{t("dstore.night.title")}<span className="dst-n">{t("dstore.night.open")}</span></button>
          ) : null}
        </div>
        {refreshLeft ? (
          <span className="dst-refresh" title={t("dstore.refreshTitle")} data-store-refresh=""><Clock size={14} className="dst-ic" /><span className="dst-refresh-l">{t("dstore.refresh", { time: refreshLeft })}</span><span className="dst-refresh-s">{refreshLeft}</span></span>
        ) : null}
      </div>

      <div className="dst-scroll" ref={scrollRef}>{body}</div>

      {dialog ? (
        <DeskStoreDialog
          key={dialog.key}
          target={dialog}
          me={me}
          balance={wallet}
          busy={busy}
          refundMinutes={dialog.kind === "set" ? (dialog.detail?.refundMinutes || 10) : 10}
          onClose={() => setDialog(null)}
          onBuy={buy}
          onEquip={equip}
          onGift={gift}
          onEarn={openWallet}
        />
      ) : null}
    </div>
  );
}

