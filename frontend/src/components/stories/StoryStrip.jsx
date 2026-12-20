/**
 * Stories strip (draft B "Tam ekran", docs/design/in-app-stories/draft-b-rings.png + draft-b-viewers.png).
 *
 *   variant "desk":  desktop home column, "HİKÂYELER · N yeni" header, 54 px balloons in 58 px cells
 *   variant "phone": iPhone / phone Sohbetler, under the search, 66 pt balloons in 70 pt cells, no header
 *
 * First balloon is always "Hikâyen" (no ring when you have none, your ring when you have some, a
 * dashed turning ring while one uploads), then friends: unseen first, then seen (dim label), muted
 * last. The brand "+" on Hikâyen is a real button: it opens the composer whether or not you
 * already have a story (the balloon itself opens your story when you have one). Nobody has a
 * story: "Henüz hikâye yok" next to Hikâyen, with a "Hikâye ekle" button while you have none
 * yourself, else "Arkadaşların paylaşınca burada görünür.". Not ready (no migration / feed
 * failed): renders nothing.
 * Close-friends draft A: a friend's unseen close-friends story draws the green ring and a green
 * name; the desk strip then shows the legend "Yakın arkadaşlar / Tüm arkadaşlar" under it.
 */
import { memo } from "react";
import { Plus } from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import { Avatar } from "../ui/Avatar";
import { resolveDisplayName } from "../../lib/userProfile";
import { STRIP_SIZE, personRingState, ringGeometry, ringOpensViewer, unseenCount } from "../../lib/stories/model";
import { openStoryComposer, openStoryViewer, useStoryFeed, useStoryRing } from "../../lib/stories/store";
import { RingSvg, PlusBadge } from "./StoryRing.jsx";
import { CloseLegend } from "../closeFriends/CloseFriendBits.jsx";
import { YearRingCell } from "../yearRecap/YearEntry.jsx";
import { entryState } from "../../lib/yearRecap/model.js";
import { useYearRecap } from "../../lib/yearRecap/store.js";

function firstName(user) {
  const full = String(resolveDisplayName(user) || user?.username || "").trim();
  return full.split(/\s+/)[0] || full;
}

const Balloon = memo(function Balloon({ user, size, label, state, onOpen, testId, ariaLabel, plus = true }) {
  const g = ringGeometry(size, { mode: "inset" });
  const seen = state === "seen";
  return (
    <button
      type="button"
      className={`sto-strip-it${seen ? " is-seen" : ""}${state === "close" ? " is-close" : ""}`}
      onClick={onOpen}
      aria-label={ariaLabel}
      data-testid={testId}
      data-story-ring={state}
    >
      <span className={`sto-ring is-${state} sto-ring--inset`} style={{ width: size, height: size }}>
        <Avatar user={user} name={resolveDisplayName(user)} size={g.inner} frame={false} />
        <RingSvg state={state} size={size} mode="inset" />
        {plus && state === "own-none" ? <PlusBadge size={size} mode="inset" /> : null}
      </span>
      <span className="sto-strip-lb">{label}</span>
    </button>
  );
});

function OwnBalloon({ me, size, state }) {
  const t = useT();
  const open = () => {
    if (ringOpensViewer(state)) openStoryViewer({ userId: me.id });
    else if (state !== "uploading") openStoryComposer();
  };
  const canAdd = state !== "uploading";
  return (
    <div role="listitem" className="sto-strip-cell sto-strip-own">
      <Balloon
        user={me}
        size={size}
        label={t("sto.strip.you")}
        state={state === "none" ? "own-none" : state}
        onOpen={open}
        testId="sto-strip-own"
        ariaLabel={state === "own" ? t("sto.strip.ownOpen") : state === "uploading" ? t("sto.upload.title") : t("sto.add")}
        plus={false}
      />
      {canAdd ? (
        // Sibling of the balloon (a button can not hold a button), laid over its corner.
        <span className="sto-strip-addpos" style={{ width: size, height: size }}>
          <PlusBadge size={size} mode="inset" onClick={() => openStoryComposer()} label={t("sto.add")} />
        </span>
      ) : null}
    </div>
  );
}

function StoryStrip({ variant = "desk", me }) {
  const t = useT();
  const feed = useStoryFeed();
  const ownState = useStoryRing(me?.id);
  const year = useYearRecap();
  const phone = variant === "phone";
  // Descall Yılın: the "Yılın" ring leads the phone strip (draft A phoneHome), even before stories exist.
  const yearRing = phone && entryState(year.view).ring;
  if (!me?.id) return null;
  if (!feed.ready) {
    if (!yearRing) return null;
    return (
      <section className="sto-strip is-phone is-empty" aria-label={t("dyr.brand")} data-testid="sto-strip-phone">
        <div className="sto-strip-row" role="list"><YearRingCell size={STRIP_SIZE.phone} /></div>
      </section>
    );
  }
  const size = phone ? STRIP_SIZE.phone : STRIP_SIZE.desk;
  const people = feed.people;
  const empty = people.length === 0;
  return (
    <section className={`sto-strip is-${variant}${empty ? " is-empty" : ""}`} aria-label={t("sto.strip.title")} data-testid={`sto-strip-${variant}`}>
      {phone ? null : (
        <div className="sto-strip-h">
          <span className="sto-strip-t">{t("sto.strip.title")}</span>
          {!empty && feed.newCount > 0 ? <span className="sto-strip-new">{t("sto.strip.new", { n: feed.newCount })}</span> : null}
        </div>
      )}
      <div className="sto-strip-row" role="list">
        {yearRing ? <YearRingCell size={size} /> : null}
        <OwnBalloon me={me} size={size} state={ownState} />
        {empty ? (
          <div className="sto-strip-empty" role="listitem">
            <b>{t("sto.strip.emptyTitle")}</b>
            {ownState === "none" || ownState === "own-none" ? (
              <button type="button" className="sto-strip-cta" onClick={() => openStoryComposer()} data-testid="sto-strip-add-cta">
                <Plus size={14} weight="bold" aria-hidden="true" />
                {t("sto.add")}
              </button>
            ) : (
              <span>{t("sto.strip.emptySub")}</span>
            )}
          </div>
        ) : (
          people.map((p) => {
            const n = unseenCount(p);
            const state = p.muted ? "seen" : personRingState(p);
            const name = firstName(p.user);
            return (
              <div role="listitem" className="sto-strip-cell" key={p.user.id}>
                <Balloon
                  user={p.user}
                  size={size}
                  label={name}
                  state={state}
                  onOpen={() => openStoryViewer({ userId: p.user.id })}
                  testId={`sto-strip-${p.user.id}`}
                  ariaLabel={state === "close" ? t("clf.ringLabel", { name: resolveDisplayName(p.user) }) : n > 0 ? t("sto.strip.openNew", { name: resolveDisplayName(p.user), n }) : t("sto.strip.openSeen", { name: resolveDisplayName(p.user) })}
                />
              </div>
            );
          })
        )}
      </div>
      {!phone && !empty && people.some((p) => !p.muted && personRingState(p) === "close") ? <CloseLegend className="sto-strip-legend" /> : null}
    </section>
  );
}

export default memo(StoryStrip);
