import { useEffect, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { formatDate, formatNumber, formatTime } from "../../i18n/format";
import { progressToNext, MILESTONES, MILESTONE_REWARDS, tierFor, nextMilestone, prevMilestone, TIERS } from "../../lib/dmStreakModel";
import { Avatar } from "../ui/Avatar";
import { resolveDisplayName } from "../../lib/userProfile";
import { Check, Info, ChevronDown } from "../ui/Icon.jsx";
import StreakRing from "./StreakRing.jsx";
import { StreakFlame, HourglassIcon } from "./StreakIcons.jsx";
import PokeButton from "./PokeButton.jsx";
import MilestoneCollection from "./MilestoneCollection.jsx";
import { dayNoon, last30Days, milestoneWindow, nameVars } from "./streakUi";
import { trLocativeTime } from "../../lib/trSuffix";
import "../../styles/dm-streak-surfaces.css";

const IST = { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" };

/**
 * Draft C streak card (the dashboard), opened from the header chip: big ring, "12 gün",
 * since when, time left today and the next reward; B's fire bridge between the two avatars
 * (lit when both wrote today) as today's status; C's milestone track; the milestone countdown
 * (B road); the last 30 days; stats; Dürt; the 15-card collection. Content only: StreakSheet
 * is the shell.
 */
export default function StreakCardPanel({
  view,
  peer = null,
  me = null,
  firsts = { me: null, peer: null },
  timeLeft = "",
  freeRestoresLeft = null,
  socket = null,
  pokeSeenAt = 0,
  now = Date.now(),
  onRestore,
  initialCollection = false,
}) {
  const { t, locale } = useLocale();
  const [showRules, setShowRules] = useState(false);
  const [showColl, setShowColl] = useState(initialCollection);
  const collRef = useRef(null);
  const collOpened = useRef(false);
  // Opened from the toggle at the bottom of the card: bring the cards into view (the sheet scrolls).
  useEffect(() => {
    if (!showColl || !collOpened.current) return;
    collOpened.current = false;
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    collRef.current?.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [showColl]);
  if (!view) return null;
  const peerName = peer ? resolveDisplayName(peer) : "";
  const names = nameVars(peerName, locale);
  const tr = String(locale).toLowerCase().startsWith("tr");
  const broken = view.status === "broken";
  const count = broken ? view.restore?.count || 0 : view.count;
  const tier = broken ? tierFor(count) : view.tier ?? tierFor(count);
  const meDone = Boolean(view.meToday || firsts.me);
  const peerDone = Boolean(view.peerToday || firsts.peer);
  const both = !broken && meDone && peerDone;
  const next = broken ? nextMilestone(count) : view.nextMilestone;
  const prev = prevMilestone(count);
  const reward = next ? MILESTONE_REWARDS[next] : 0;
  const toNext = next ? next - count : 0;
  const prog = progressToNext(count);
  const startNoon = dayNoon(view.startedOn);
  const statusLine = (done, at, mine) => {
    if (!done) return t("dms.card.waiting");
    if (!at) return mine ? t("dms.card.wroteMeToday") : t("dms.card.wrotePeerToday");
    const time = formatTime(at, locale, IST);
    const vars = { time, timeLoc: tr ? trLocativeTime(time) : time };
    return mine ? t("dms.card.wroteMe", vars) : t("dms.card.wrotePeer", vars);
  };
  const cells = last30Days(view, now);
  const track = milestoneWindow(count);
  const trackDone = track.filter((s) => s.state === "done").length;
  const trackPct = track.length > 1 ? Math.min(1, (Math.max(0, trackDone - 1) + (trackDone ? prog : 0)) / (track.length - 1)) : 0;

  return (
    <div className={`dms-card${broken ? " is-broken" : ""}`} style={{ "--tier": TIERS[tier].c[1], "--tier2": TIERS[tier].c[0] }}>
      <div className="dms-card-hero">
        <StreakRing tier={tier} progress={prog} size={116} stroke={7} risk={view.status === "risk"} burnt={broken} animate={!broken} />
        <div className="dms-card-hero-tx">
          <span className="dms-kicker">{t("dms.card.label", names)}</span>
          <h2 className={broken ? "is-struck" : ""}>{t("dms.days", { n: count })}</h2>
          {startNoon && !broken ? <p>{t("dms.card.since", { date: formatDate(startNoon, locale, { day: "numeric", month: "long", year: "numeric" }) })}</p> : null}
          <div className="dms-card-chips">
            {broken ? null : view.doneToday ? (
              <span className="dms-chip is-ok">
                <Check size={12} />
                {t("dms.card.doneToday")}
              </span>
            ) : (
              <span className="dms-chip is-warn">
                <HourglassIcon size={12} />
                {t("dms.card.left", { time: timeLeft })}
              </span>
            )}
            {next ? (
              <span className="dms-chip">
                <span className="dms-coin">
                  <i aria-hidden="true" />+{formatNumber(reward, locale)}
                </span>
                {t("dms.card.rewardAt", { milestone: next })}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {broken ? (
        <div className="dms-card-broken">
          <p>{t("dms.card.brokenNote", { ...names, n: count })}</p>
          <button type="button" className="dms-btn is-brand" onClick={onRestore}>
            {t("dms.card.restoreCta")}
          </button>
        </div>
      ) : null}

      <div className="dms-sect">{t("dms.card.today")}</div>
      <div className={`dms-duo${both ? " is-lit" : ""}`}>
        <div className="dms-duo-side">
          <Avatar user={me} name={me ? resolveDisplayName(me) : ""} size={40} animate="never" frame={false} />
          <b>{t("dms.card.you")}</b>
          <span className={`dms-duo-st${meDone ? " is-ok" : " is-wait"}`}>{statusLine(meDone, firsts.me, true)}</span>
        </div>
        <div className="dms-bridge" role="img" aria-label={both ? t("dms.card.bridgeLit") : t("dms.card.bridgeWait")}>
          <span className="dms-bridge-rail">
            <i style={{ width: both ? "100%" : meDone || peerDone ? "50%" : "0%", marginLeft: !meDone && peerDone ? "50%" : 0 }} />
          </span>
          {both ? (
            <span className="dms-bridge-fl">
              <StreakFlame tier={tier} size={26} animate />
            </span>
          ) : null}
        </div>
        <div className="dms-duo-side">
          <Avatar user={peer} name={peerName} size={40} animate="never" frame={false} />
          <b>{peerName}</b>
          <span className={`dms-duo-st${peerDone ? " is-ok" : " is-wait"}`}>{statusLine(peerDone, firsts.peer, false)}</span>
        </div>
      </div>

      <div className="dms-sect">{t("dms.card.milestones")}</div>
      <div className="dms-ms">
        <span className="dms-ms-rail" aria-hidden="true">
          <i style={{ width: `${Math.round(trackPct * 100)}%` }} />
        </span>
        {track.map((s) => {
          const ti = TIERS.findIndex((x) => x.d === s.m);
          return (
            <div key={s.m} className={`dms-ms-s is-${s.state}`}>
              <span className="dms-ms-o">{s.state === "done" ? <Check size={14} /> : <StreakFlame tier={ti} size={18} dim={s.state === "locked"} />}</span>
              <span>{t("dms.days", { n: s.m })}</span>
            </div>
          );
        })}
      </div>

      {next ? (
        <div className="dms-road">
          <StreakFlame tier={tierFor(prev)} size={22} />
          <span className="dms-road-tk" aria-hidden="true">
            <i style={{ width: `${Math.round(prog * 100)}%` }} />
            <b style={{ left: `${Math.round(prog * 100)}%` }} />
          </span>
          <StreakFlame tier={tierFor(next)} size={26} />
          <span className="dms-road-tx">
            <b>{t("dms.days", { n: next })}</b>
            <small>{t("dms.card.countdownLeft", { left: toNext })}</small>
          </span>
        </div>
      ) : null}

      <div className="dms-sect">{t("dms.card.last30")}</div>
      <div className="dms-hm" aria-hidden="true">
        {cells.map((c) => (
          <i key={c.day} className={`is-${c.s}`} />
        ))}
      </div>

      <div className="dms-stats">
        <div className="dms-stat">
          <span>{t("dms.card.stats.started")}</span>
          <b>{startNoon && !broken ? formatDate(startNoon, locale, { day: "numeric", month: "short" }) : "-"}</b>
        </div>
        <div className="dms-stat">
          <span>{t("dms.card.stats.best")}</span>
          <b>{t("dms.days", { n: Math.max(view.best || 0, count) })}</b>
        </div>
        <div className="dms-stat">
          <span>{t("dms.card.stats.restores")}</span>
          <b>{freeRestoresLeft == null ? "-" : t("dms.card.restoresValue", { n: freeRestoresLeft })}</b>
        </div>
        <div className="dms-stat">
          <span>{t("dms.card.stats.reward")}</span>
          <b>{next ? `+${formatNumber(reward, locale)}` : "-"}</b>
        </div>
      </div>

      <div className="dms-card-acts">
        {!broken && socket && peer?.id ? <PokeButton socket={socket} peerId={peer.id} peerName={peerName} variant="card" prominent seenAt={pokeSeenAt} /> : null}
        <button type="button" className="dms-btn is-ghost" onClick={() => setShowRules((v) => !v)} aria-expanded={showRules}>
          <Info size={15} />
          {t("dms.card.rules")}
        </button>
      </div>
      {showRules ? <p className="dms-rules">{t("dms.card.rulesBody")}</p> : null}

      <button type="button" className={`dms-coll-toggle${showColl ? " is-open" : ""}`} onClick={() => {
          collOpened.current = !showColl;
          setShowColl((v) => !v);
        }}
        aria-expanded={showColl}
      >
        <span>{t("dms.card.collection")}</span>
        <small>{t("dms.card.collectionCount", { open: MILESTONES.filter((m) => m <= Math.max(count, view.best || 0)).length, total: MILESTONES.length })}</small>
        <ChevronDown size={16} />
      </button>
      {showColl ? (
        <div ref={collRef} className="dms-coll-anchor">
          <MilestoneCollection count={count} best={view.best || 0} peerName={peerName} />
        </div>
      ) : null}
    </div>
  );
}

