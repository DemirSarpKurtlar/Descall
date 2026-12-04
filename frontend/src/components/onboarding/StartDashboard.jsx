/**
 * "İlk gün planı" desktop (first-week draft A): the Chats home with nothing open during the
 * first days. Header pills (Başla, Arkadaş ekle), the plan hero (ring, copy, DesCoin earned),
 * the plan rows (the first open row expands: team link + share, evening hours, message,
 * add friend) and the right column ("<pair>'in tanıdıkları", Ekibin, the pair's presence
 * with "Sese çağır", tonight's plan with its reminder switch).
 * Source of truth: docs/design/first-week/draft-a.html.
 */
import { useT } from "../../context/LocaleContext";
import { useOnboarding } from "./OnboardingContext";
import { Toasts } from "./parts";
import {
  FwCheck,
  FwCoin,
  FwRing,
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
  TeamCard,
} from "./FirstWeekParts";
import { nowStep, planCounts, visibleSteps } from "../../lib/firstWeek";
import { Download, MessageCircle, Sparkles, UserPlus } from "../ui/Icon.jsx";

/** The expanded body of the "now" row. */
function NowBody({ item }) {
  const t = useT();
  const o = useOnboarding();
  if (item.id === "team" || item.id === "friend") {
    return (
      <>
        <div className="fw-row" style={{ gap: 12, alignItems: "stretch" }}>
          <div className="fw-grow">
            <LinkBox />
          </div>
          {item.id === "friend" ? (
            <button type="button" className="fw-btn ghost" onClick={o.openAddFriend}>
              <UserPlus size={16} aria-hidden="true" />
              {t("fw.addFriend")}
            </button>
          ) : null}
        </div>
        <ShareTiles />
        <LiveLine />
      </>
    );
  }
  if (item.id === "first_message" && o.pair) {
    return (
      <div className="fw-row">
        <button type="button" className="fw-btn" onClick={() => o.openDm?.(o.pair)}>
          <MessageCircle size={16} aria-hidden="true" />
          {t("fw.step.first_message.write")}
        </button>
      </div>
    );
  }
  return null;
}

function StepRow({ item, now }) {
  const t = useT();
  const o = useOnboarding();
  const state = item.done ? "done" : now ? "now" : "";
  const title = t(`fw.step.${item.id}.t`);
  const sub = stepSubtitle(t, o, item);
  const expanded = now && (item.id === "team" || item.id === "friend" || (item.id === "first_message" && o.pair));
  const aria = `${title}${item.done ? `, ${t("fw.plan.doneAria")}` : ""}`;
  if (expanded) {
    return (
      <div className="fw-st is-now" role="listitem" aria-label={aria} data-step={item.id}>
        <FwCheck state="now" />
        <div className="fw-grow fw-col">
          <div className="fw-row">
            <div className="fw-grow">
              <div className="fw-t">{title}</div>
              <div className="fw-d">{sub}</div>
            </div>
            <RowReward item={item} />
          </div>
          <NowBody item={item} />
        </div>
      </div>
    );
  }
  return (
    <div className={`fw-st${item.done ? " is-done" : ""}${now ? " is-now is-flat" : ""}`} role="listitem" aria-label={aria} data-step={item.id}>
      <FwCheck state={state} />
      <div className="fw-grow">
        <div className="fw-t">{title}</div>
        <div className="fw-d">{sub}</div>
      </div>
      {item.id === "voice" && !item.done ? <HourChips /> : null}
      {item.id === "reach" && !item.done ? (
        <button type="button" className="fw-btn ghost sm" onClick={o.openDownload}>
          <Download size={14} aria-hidden="true" />
          {t("fw.step.reach.download")}
        </button>
      ) : null}
      <span style={{ marginLeft: item.id === "voice" && !item.done ? 6 : 0 }}>
        <RowReward item={item} />
      </span>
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
  const v = nameVars(o.locale, o.pairName);
  const teamDone = rows.some((r) => r.id === "team" && r.done);
  const hero =
    counts.done === counts.total && counts.total
      ? t("fw.plan.heroDone")
      : teamDone
        ? t("fw.plan.heroTeam")
        : o.pairName
          ? t("fw.plan.heroPair", v)
          : t("fw.plan.heroNoPair");
  return (
    <div className="fw fw-desk" data-testid="fw-desk">
      <div className="fw-main">
        <div className="fw-phdr">
          <span className="fw-pill">
            <Sparkles size={16} aria-hidden="true" />
            {t("onb.title")}
          </span>
          <button type="button" className="fw-pill fw-pill-btn" onClick={o.openAddFriend} style={{ marginLeft: "auto" }}>
            <UserPlus size={16} aria-hidden="true" />
            {t("fw.addFriend")}
          </button>
        </div>
        <section className="fw-glass fw-tint fw-hero" data-testid="fw-hero">
          <FwRing done={counts.done} total={counts.total} />
          <div className="fw-grow">
            <h2>{t("fw.plan.title")}</h2>
            <p>{hero}</p>
          </div>
          <div className="fw-hero-r">
            <span className="fw-coin is-big tnum">
              <i aria-hidden="true" />
              {cl.earned} / {cl.rewardTotal}
            </span>
            <div className="fw-dim fw-small" style={{ marginTop: 4 }}>{(d.day || 1) <= 1 ? t("fw.plan.earnedToday") : t("fw.plan.earned")}</div>
          </div>
        </section>
        <section className="fw-glass fw-steps" role="list" aria-label={t("fw.plan.listAria")} data-testid="fw-steps">
          {rows.map((item) => (
            <StepRow key={item.id} item={item} now={current?.id === item.id} />
          ))}
        </section>
      </div>
      <aside className="fw-right">
        <Tanidiklar />
        <TeamCard />
        <PairCard />
        <PlanCard />
      </aside>
      <Toasts toasts={o.toasts} />
    </div>
  );
}

export { FwCoin };
