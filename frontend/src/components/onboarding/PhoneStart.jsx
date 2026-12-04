/**
 * "İlk gün planı" on the phone (first-week draft A, phone frame): on the Chats tab during the
 * first days. Plan card with the progress bar, the open step as one card (team link, share
 * tiles, opens), the evening voice row (tap for the hours) and "<pair>'in tanıdıkları" as
 * three cards. The Windows download row is a desktop-web row and is left out here.
 * Source of truth: docs/design/first-week/draft-a.html.
 */
import { useState } from "react";
import { useT } from "../../context/LocaleContext";
import { useOnboarding } from "./OnboardingContext";
import { Toasts } from "./parts";
import { FwCheck, FwCoin, HourChips, LinkBox, LiveLine, ShareTiles, stepSubtitle, Tanidiklar } from "./FirstWeekParts";
import { nowStep, planCounts, rowReward, visibleSteps } from "../../lib/firstWeek";
import { ChevronRight, MessageCircle, UserPlus } from "../ui/Icon.jsx";

function NowCard({ item }) {
  const t = useT();
  const o = useOnboarding();
  return (
    <section className="fw-glass fw-pnow" data-testid="fw-now" data-step={item.id}>
      <div className="fw-row">
        <FwCheck state="now" />
        <div className="fw-grow">
          <div className="fw-pt">{t(`fw.step.${item.id}.t`)}</div>
          <div className="fw-muted fw-small">{stepSubtitle(t, o, item, { phone: true })}</div>
        </div>
        <FwCoin n={rowReward(item)} />
      </div>
      {item.id === "team" || item.id === "friend" ? (
        <>
          <LinkBox compact />
          <ShareTiles phone />
          <LiveLine phone />
          {item.id === "friend" ? (
            <button type="button" className="fw-btn ghost" onClick={o.openAddFriend}>
              <UserPlus size={16} aria-hidden="true" />
              {t("fw.addFriend")}
            </button>
          ) : null}
        </>
      ) : null}
      {item.id === "first_message" && o.pair ? (
        <button type="button" className="fw-btn" onClick={() => o.openDm?.(o.pair)}>
          <MessageCircle size={16} aria-hidden="true" />
          {t("fw.step.first_message.write")}
        </button>
      ) : null}
      {item.id === "voice" ? <HourChips /> : null}
    </section>
  );
}

function VoiceRow({ item }) {
  const t = useT();
  const o = useOnboarding();
  const [open, setOpen] = useState(false);
  return (
    <section className="fw-glass fw-prow-wrap" data-testid="fw-voice-row">
      <button type="button" className="fw-pst" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
        <FwCheck state={item.done ? "done" : ""} />
        <span className="fw-grow">
          <span className="fw-t">{t("fw.step.voice.t")}</span>
          <span className="fw-d">{stepSubtitle(t, o, item, { phone: true })}</span>
        </span>
        <ChevronRight size={16} aria-hidden="true" className={open ? "fw-rot" : undefined} />
      </button>
      {open && !item.done ? (
        <div className="fw-prow-body">
          <HourChips />
          <FwCoin n={rowReward(item)} />
        </div>
      ) : null}
    </section>
  );
}

export default function PhoneStart({ withTitle = true }) {
  const t = useT();
  const o = useOnboarding();
  if (!o?.active) return null;
  const cl = o.data?.checklist || { items: [] };
  const rows = visibleSteps(cl.items, "phone");
  // The card counts the whole plan (2/5 like the desktop); the download row itself is not shown.
  const counts = planCounts(visibleSteps(cl.items, "desktop-web"));
  const current = nowStep(rows);
  const voice = rows.find((r) => r.id === "voice");
  return (
    <div className="fw fw-phone" data-testid="fw-phone">
      {withTitle ? <h1 className="fw-ptitle">{t("onb.title")}</h1> : null}
      <section className="fw-glass fw-tint fw-pplan" data-testid="fw-pplan">
        <div className="fw-row">
          <div className="fw-grow">
            <div className="fw-pplan-t">{t("fw.plan.title")}</div>
            <div className="fw-muted fw-small" style={{ marginTop: 2 }}>
              {counts.done < counts.total ? t("fw.plan.progress", { done: counts.done, left: counts.total - counts.done }) : t("fw.plan.allDone")}
            </div>
          </div>
          <b className="fw-pplan-n tnum" role="img" aria-label={t("fw.plan.ringAria", { done: counts.done, total: counts.total })}>
            {counts.done}/{counts.total}
          </b>
        </div>
        <div className="fw-prog" aria-hidden="true">
          <i style={{ width: `${counts.percent}%` }} />
        </div>
      </section>
      {current ? <NowCard item={current} /> : null}
      {voice && current?.id !== "voice" && !voice.done ? <VoiceRow item={voice} /> : null}
      <Tanidiklar phone />
      <Toasts toasts={o.toasts} />
    </div>
  );
}
