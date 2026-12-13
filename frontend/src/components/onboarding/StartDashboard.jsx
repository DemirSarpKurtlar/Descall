/**
 * "İlk gün planı" desktop (first-week-v2 draft B "Ekip başlığın içinde"): the Chats home with
 * nothing open during the first days. One hero card (left: ring, title, copy, DesCoin earned;
 * right half: Ekibin · Akşam ekibi, seats, Grup kur + link), then one full-width step list
 * (the open step splits into "Bağlantın" (link, Kopyala, live line) and "Paylaş" (four tiles),
 * with "Arkadaş ekle" next to its reward; the voice step carries the hour segment), then the
 * pair's presence ("Sese çağır"), tonight's plan with its reminder switch and
 * "<pair>'in tanıdıkları" when there is something to show.
 * The page pads itself (24-32 px on both sides) and switches to one column by the width of
 * its own box (container query on .fw-desk), never by the window.
 * Source of truth: docs/design/first-week-v2/draft-b.html.
 */
import { Fragment } from "react";
import { useT } from "../../context/LocaleContext";
import { useOnboarding } from "./OnboardingContext";
import {
  FwCoin,
  FwRing,
  HeroTeam,
  HourChips,
  LinkBox,
  LiveLine,
  nameVars,
  PairCard,
  PlanCard,
  RowReward,
  ShareTiles,
  stepSubtitle,
  Tanidiklar,
} from "./FirstWeekParts";
import { nowStep, planCounts, visibleSteps } from "../../lib/firstWeek";
import { Check, Download, MessageCircle, Mic, UserPlus, Users } from "../ui/Icon.jsx";

const STEP_ICONS = {
  friend: UserPlus,
  first_message: MessageCircle,
  team: Users,
  voice: Mic,
  reach: Download,
};

function StepIcon({ item, now }) {
  const Icon = STEP_ICONS[item.id] || Check;
  return (
    <span className={`fw-ico${item.done ? " is-done" : now ? " is-now" : ""}`} aria-hidden="true">
      {item.done ? <Check size={16} weight="bold" /> : <Icon size={18} />}
    </span>
  );
}

/** The open step's body: link | share, side by side. */
function ShareSplit() {
  const t = useT();
  return (
    <div className="fw-split">
      <div className="fw-split-c">
        <div className="fw-cap">{t("fw.link.cap")}</div>
        <LinkBox />
        <LiveLine />
      </div>
      <div className="fw-split-c">
        <div className="fw-cap">{t("fw.share.cap")}</div>
        <ShareTiles />
      </div>
    </div>
  );
}

function StepRow({ item, now }) {
  const t = useT();
  const o = useOnboarding();
  const title = t(`fw.step.${item.id}.t`);
  const sub = stepSubtitle(t, o, item);
  const aria = `${title}${item.done ? `, ${t("fw.plan.doneAria")}` : ""}`;
  const split = now && (item.id === "team" || item.id === "friend");
  const write = now && item.id === "first_message" && o.pair;
  const head = (
    <>
      <StepIcon item={item} now={now} />
      <div className="fw-grow">
        <div className="fw-t">{title}</div>
        <div className="fw-d">{sub}</div>
      </div>
      {now && item.id === "friend" ? (
        <button type="button" className="fw-btn ghost sm" onClick={o.openAddFriend}>
          <UserPlus size={15} aria-hidden="true" />
          {t("fw.addFriend")}
        </button>
      ) : null}
      {write ? (
        <button type="button" className="fw-btn sm" onClick={() => o.openDm?.(o.pair)}>
          <MessageCircle size={15} aria-hidden="true" />
          {t("fw.step.first_message.write")}
        </button>
      ) : null}
      {item.id === "voice" && !item.done ? <HourChips seg /> : null}
      {item.id === "reach" && !item.done ? (
        <button type="button" className="fw-btn ghost sm" onClick={o.openDownload}>
          <Download size={14} aria-hidden="true" />
          {t("fw.step.reach.download")}
        </button>
      ) : null}
      <RowReward item={item} />
    </>
  );
  const cls = `fw-st${item.done ? " is-done" : ""}${now ? " is-now" : ""}${split ? " is-open" : ""}`;
  if (split) {
    return (
      <div className={cls} role="listitem" aria-label={aria} data-step={item.id}>
        <div className="fw-st-hdr">{head}</div>
        <ShareSplit />
      </div>
    );
  }
  return (
    <div className={cls} role="listitem" aria-label={aria} data-step={item.id}>
      {head}
    </div>
  );
}

export default function StartDashboard() {
  const t = useT();
  const o = useOnboarding();
  if (!o?.active) return null;
  const d = o.data || {};
  const cl = d.checklist || { items: [], earned: 0, rewardTotal: 160 };
  const rows = visibleSteps(cl.items, o.platform);
  const counts = planCounts(rows);
  const current = nowStep(rows);
  // The open step (link | share) is its own tinted box: no hairline next to it.
  const openId = current && (current.id === "team" || current.id === "friend") ? current.id : null;
  const teamDone = rows.some((r) => r.id === "team" && r.done);
  const hero =
    counts.done === counts.total && counts.total
      ? t("fw.plan.heroDone")
      : teamDone
        ? t("fw.plan.heroTeam")
        : o.pairName
          ? t("fw.plan.heroPair", nameVars(o.locale, o.pairName))
          : t("fw.plan.heroNoPair");
  const hasPair = Boolean(o.pair);
  const hasPlan = Boolean(o.plan?.voicePlan && o.pairName);
  return (
    <div className="fw fw-desk" data-testid="fw-desk">
      <div className="fw-dscroll">
        <div className="fw-wrap">
          <section className="fw-card fw-hero" data-testid="fw-hero">
            <div className="fw-hprog">
              <FwRing done={counts.done} total={counts.total} size={72} />
              <div className="fw-grow">
                <h2>{t("fw.plan.title")}</h2>
                <p>{hero}</p>
                <div className="fw-hmeta">
                  <span className="fw-coin is-big tnum">
                    <i aria-hidden="true" />
                    {cl.earned} / {cl.rewardTotal}
                  </span>
                  <span>{(d.day || 1) <= 1 ? t("fw.plan.earnedToday") : t("fw.plan.earned")}</span>
                </div>
              </div>
            </div>
            <HeroTeam />
          </section>
          <section className="fw-card fw-steps" role="list" aria-label={t("fw.plan.listAria")} data-testid="fw-steps">
            {rows.map((item, i) => (
              <Fragment key={item.id}>
                {i > 0 && item.id !== openId && rows[i - 1].id !== openId ? <div className="fw-sep" aria-hidden="true" /> : null}
                <StepRow item={item} now={current?.id === item.id} />
              </Fragment>
            ))}
          </section>
          {hasPair || hasPlan ? (
            <div className="fw-more" data-testid="fw-more">
              <PairCard />
              <PlanCard />
            </div>
          ) : null}
          <Tanidiklar />
        </div>
      </div>
    </div>
  );
}

export { FwCoin };
