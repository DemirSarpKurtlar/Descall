import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { adminFetch } from "../../../api/adminHttp";
import { useLocale } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import { formatDate, formatNumber, formatTime } from "../../../i18n/format.js";
import { APP_TIMEZONE, formatTimeAgo } from "../../../lib/datetime";
import { Camera, Clock, Coins, Crown, Gamepad2, Gift, Globe, Home, Mic, RefreshCw, Sparkle, Trophy, Users } from "../../ui/Icon.jsx";
import AdminErrorCard from "../AdminErrorCard.jsx";
import { SkeletonLine } from "../../ui/Skeleton";
import { FunHeatmap, FunStreaks, FunThermo, durationText } from "./FunWidgets.jsx";
import { FUN_CONFETTI_KEY, confettiDecision, itemName } from "./funModel.js";
import "../../../styles/admin-fun.css";

/**
 * Yönetici Paneli › Eğlence Köşesi (analysis 14, request 3; draft taslak-genel.png; owner
 * 18 Dec: its own page in the admin menu, Genel Bakış stays as it was). Menu page "fun"
 * (AdminPanel TABS, adminNav TAB_SECTION fun → "overview": whoever sees Genel Bakış sees it).
 * Three big widgets + small idea cards, all from GET /admin/overview/fun (aggregates, shared
 * 60 s / 5 min server caches). Refreshes once a minute while the window is visible; nothing
 * animates when idle (the confetti burst plays once per milestone and tab).
 */

const REFRESH_MS = 60 * 1000;

function istanbulDay(ms = Date.now()) {
  return new Date(ms + 3 * 3600000).toISOString().slice(0, 10);
}

function readSeen() {
  try {
    return sessionStorage.getItem(FUN_CONFETTI_KEY) || "";
  } catch {
    return "";
  }
}

function writeSeen(v) {
  try {
    sessionStorage.setItem(FUN_CONFETTI_KEY, v);
  } catch {
    /* private mode */
  }
}

function MiniCard({ id, icon: Icon, tone, title, sub, idea, tip, soon, t }) {
  return (
    <div className={`afun-mini${soon ? " is-soon" : ""}`} data-card={id} title={tip || undefined} data-testid="afun-mini">
      <span className={`afun-ico is-${tone}`} aria-hidden="true"><Icon size={17} /></span>
      <span className="afun-mini-tx">
        <b>{title}</b>
        <span>{sub}</span>
      </span>
      <em>{soon ? t("afun.cards.soon") : t("afun.cards.idea", { n: idea })}</em>
    </div>
  );
}

function buildCards(data, t, locale) {
  const c = data?.cards || {};
  const n = (v) => formatNumber(v || 0, locale);
  const none = t("afun.noData");
  const day = (d) => (d ? formatDate(`${d}T12:00:00Z`, locale, { day: "numeric", month: "short", timeZone: APP_TIMEZONE }) : "");
  const cards = [];

  const rec = c.records;
  cards.push({
    id: "records", icon: Crown, tone: "amber", idea: 4, title: t("afun.cards.records"),
    sub: rec?.peakOnline ? t("afun.cards.recordsSub", { n: n(rec.peakOnline.n) }) : none,
    tip: rec ? t("afun.cards.recordsTip", {
      n: rec.peakOnline ? n(rec.peakOnline.n) : "—",
      date: rec.peakOnline ? day(rec.peakOnline.day) : "—",
      s: rec.signupDay ? `${n(rec.signupDay.count)} (${day(rec.signupDay.day)})` : "—",
      call: rec.longestCallSec ? durationText(rec.longestCallSec * 1000, t) : "—",
    }) : null,
  });
  cards.push({
    id: "coins", icon: Coins, tone: "green", idea: 5, title: t("afun.cards.coins"),
    sub: c.coins ? t("afun.cards.coinsSub", { in: n(c.coins.in), out: n(c.coins.out) }) : none,
  });
  cards.push({
    id: "badges", icon: Sparkle, tone: "brand", idea: 9, title: t("afun.cards.badges"),
    sub: c.badges ? t("afun.cards.badgesSub", { n: n(c.badges.week) }) : none,
    tip: c.badges?.top ? t("afun.cards.badgesTip", { name: c.badges.top.name, n: n(c.badges.top.n) }) : null,
  });
  cards.push({
    id: "stories", icon: Camera, tone: "pink", idea: 10, title: t("afun.cards.stories"),
    sub: c.stories ? t("afun.cards.storiesSub", { n: n(c.stories.day), v: c.stories.views == null ? "—" : n(c.stories.views) }) : none,
  });
  cards.push({
    id: "welcome", icon: Users, tone: "brand", idea: 8, title: t("afun.cards.welcome"),
    sub: c.welcome ? t("afun.cards.welcomeSub", { n: n(c.welcome.day), l: n(c.welcome.lonely) }) : none,
    tip: c.welcome ? t("afun.cards.welcomeTip", { h: n(c.welcome.lastHour) }) : null,
  });
  const lastItem = c.market?.last?.item ? itemName(c.market.last.item, locale) : "";
  cards.push({
    id: "market", icon: Gift, tone: "orange", idea: 6, title: t("afun.cards.market"),
    sub: !c.market ? none : lastItem ? `${t("afun.cards.marketSub", { item: lastItem })} · ${formatTimeAgo(c.market.last.at, t, undefined, locale)}` : t("afun.cards.marketNone"),
    tip: c.market ? t("afun.cards.marketWeek", { n: n(c.market.week) }) : null,
  });
  // Sunucu Ağı is the owner's: the server sends the race only to the owner.
  if (c.race) {
    cards.push({
      id: "race", icon: Home, tone: "green", idea: 13, title: t("afun.cards.race"),
      sub: t("afun.cards.raceSub", { h: n(c.race.pcHours) }),
      tip: t("afun.cards.raceTip", { r: n(c.race.render), p: n(c.race.pc) }),
    });
  }
  cards.push({
    id: "time", icon: Clock, tone: "violet", idea: 15, title: t("afun.cards.time"),
    sub: c.timeMachine ? t("afun.cards.timeSub", { then: n(c.timeMachine.ago30), now: n(c.timeMachine.now) }) : none,
  });
  const map = c.signupMap;
  cards.push({
    id: "map", icon: Globe, tone: "teal", idea: 11, title: t("afun.cards.map"),
    sub: !map ? none : map.countries ? t("afun.cards.mapSub", { n: n(map.countries), top: map.top.map((x) => `${x.cc} ${n(x.n)}`).join(", ") }) : t("afun.cards.mapNone"),
  });
  const soonIcons = { guess: Gamepad2, voiceRooms: Mic, serverLeague: Trophy };
  const soonIdeas = { guess: 12, voiceRooms: 7, serverLeague: 14 };
  const soonTitles = { guess: "afun.cards.guess", voiceRooms: "afun.cards.voice", serverLeague: "afun.cards.league" };
  for (const id of data?.soon || []) {
    if (!soonIcons[id]) continue;
    cards.push({ id, icon: soonIcons[id], tone: "muted", idea: soonIdeas[id], title: t(soonTitles[id]), sub: t("afun.cards.soonSub"), soon: true });
  }
  return cards;
}

export default function AdminFunCorner() {
  const { t, locale } = useLocale();
  const { toast } = useToast();
  const osReduce = useReducedMotion();
  const reduceMotion = osReduce || (typeof document !== "undefined" && document.documentElement.classList.contains("reduce-motion"));
  const [data, setData] = useState(null);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [burst, setBurst] = useState(false);
  const burstTimer = useRef(0);

  const load = useCallback(async () => {
    try {
      const body = await adminFetch("/overview/fun");
      setData(body);
      setFetchedAt(Date.now());
      setError(null);
    } catch (err) {
      setError(err || new Error("load"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      load();
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => () => clearTimeout(burstTimer.current), []);

  // One confetti burst per milestone per day and tab (sessionStorage), never with Reduce Motion.
  const decision = useMemo(() => confettiDecision(data?.thermo, readSeen(), istanbulDay()), [data]);
  useEffect(() => {
    if (!decision.fire) return;
    writeSeen(decision.store);
    if (reduceMotion) return;
    setBurst(true);
    clearTimeout(burstTimer.current);
    burstTimer.current = setTimeout(() => setBurst(false), 1900);
  }, [decision, reduceMotion]);

  const saveGoal = useCallback(async (goal) => {
    try {
      const res = await adminFetch("/overview/fun/goal", { method: "PUT", body: JSON.stringify({ goal }) });
      toast(t("afun.thermo.saved", { n: formatNumber(res?.goal ?? goal, locale) }), "success");
      await load();
      return true;
    } catch (err) {
      toast(err?.message || t("afun.thermo.saveFailed"), "error");
      return false;
    }
  }, [load, t, locale, toast]);

  const cards = useMemo(() => (data ? buildCards(data, t, locale) : []), [data, t, locale]);
  const refresh = () => {
    setLoading(true);
    load();
  };

  const head = (
    <header className="afun-head">
      <div>
        <h1>{t("afun.nav")}</h1>
        <p>{t("afun.sub")}</p>
      </div>
      <button type="button" className="afun-btn" onClick={refresh} disabled={loading} data-testid="afun-refresh">
        <RefreshCw size={16} className={loading ? "spin" : ""} aria-hidden="true" />
        {t("common.refresh")}
      </button>
    </header>
  );

  if (!data && error) {
    const notDeployed = error?.status === 404;
    return (
      <section className="afun" data-testid="admin-fun">
        {head}
        <AdminErrorCard
          title={t("afun.loadError")}
          body={notDeployed ? t("afun.notDeployed") : error?.message || ""}
          onRetry={refresh}
          retryLabel={t("afun.retry")}
          busy={loading}
        />
      </section>
    );
  }

  if (!data) {
    return (
      <section className="afun" data-testid="admin-fun" aria-busy="true">
        {head}
        <div className="afun-grid">
          {[0, 1, 2].map((i) => (
            <div key={i} className="afun-card">
              <SkeletonLine width="55%" />
              <SkeletonLine width="35%" />
              <SkeletonLine width="90%" height={180} />
            </div>
          ))}
        </div>
      </section>
    );
  }

  const confetti = decision.level > 0;
  const updated = fetchedAt ? formatTime(fetchedAt, locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: APP_TIMEZONE }) : "";

  return (
    <section className="afun" data-testid="admin-fun">
      {head}
      {error ? <p className="admin-stale-note">{t("afun.stale")}</p> : null}
      <div className="afun-grid">
        <FunThermo thermo={data.thermo} goal={data.goal} t={t} locale={locale} confetti={confetti} burst={burst} onSaveGoal={saveGoal} />
        <FunHeatmap heat={data.heat} t={t} locale={locale} />
        <FunStreaks streaks={data.streaks} t={t} locale={locale} fetchedAt={fetchedAt} />
      </div>
      <div className="afun-minis">
        {cards.map((c) => <MiniCard key={c.id} {...c} t={t} />)}
      </div>
      <p className="afun-foot">{t("afun.updated", { time: updated })}</p>
    </section>
  );
}
