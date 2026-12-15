/**
 * Stories strip (draft B "Tam ekran", docs/design/in-app-stories/draft-b-rings.png + draft-b-viewers.png).
 *
 *   variant "desk":  desktop home column, "HİKÂYELER · N yeni" header, 54 px balloons in 58 px cells
 *   variant "phone": iPhone / phone Sohbetler, under the search, 66 pt balloons in 70 pt cells, no header
 *
 * First balloon is always "Hikâyen" (+ when you have none, your ring when you have some, a dashed
 * turning ring while one uploads), then friends: unseen first, then seen (dim label), muted last.
 * Nobody has a story: "Henüz hikâye yok · Arkadaşların paylaşınca burada görünür." next to
 * Hikâyen. Not ready (no migration / feed failed): renders nothing.
 */
import { memo } from "react";
import { useT } from "../../context/LocaleContext";
import { Avatar } from "../ui/Avatar";
import { resolveDisplayName } from "../../lib/userProfile";
import { STRIP_SIZE, ringGeometry, ringOpensViewer, unseenCount } from "../../lib/stories/model";
import { openStoryComposer, openStoryViewer, useStoryFeed, useStoryRing } from "../../lib/stories/store";
import { RingSvg, PlusBadge } from "./StoryRing.jsx";

function firstName(user) {
  const full = String(resolveDisplayName(user) || user?.username || "").trim();
  return full.split(/\s+/)[0] || full;
}

const Balloon = memo(function Balloon({ user, size, label, state, onOpen, testId, ariaLabel }) {
  const g = ringGeometry(size, { mode: "inset" });
  const seen = state === "seen";
  return (
    <button
      type="button"
      className={`sto-strip-it${seen ? " is-seen" : ""}`}
      onClick={onOpen}
      aria-label={ariaLabel}
      data-testid={testId}
      data-story-ring={state}
    >
      <span className={`sto-ring is-${state} sto-ring--inset`} style={{ width: size, height: size }}>
        <Avatar user={user} name={resolveDisplayName(user)} size={g.inner} frame={false} />
        <RingSvg state={state} size={size} mode="inset" />
        {state === "own-none" ? <PlusBadge size={size} mode="inset" /> : null}
      </span>
      <span className="sto-strip-lb">{label}</span>
    </button>
  );
});

function OwnBalloon({ me, size }) {
  const t = useT();
  const state = useStoryRing(me?.id);
  const open = () => {
    if (ringOpensViewer(state)) openStoryViewer({ userId: me.id });
    else if (state !== "uploading") openStoryComposer();
  };
  return (
    <Balloon
      user={me}
      size={size}
      label={t("sto.strip.you")}
      state={state === "none" ? "own-none" : state}
      onOpen={open}
      testId="sto-strip-own"
      ariaLabel={state === "own" ? t("sto.strip.ownOpen") : state === "uploading" ? t("sto.upload.title") : t("sto.add")}
    />
  );
}

function StoryStrip({ variant = "desk", me }) {
  const t = useT();
  const feed = useStoryFeed();
  if (!feed.ready || !me?.id) return null;
  const phone = variant === "phone";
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
        <div role="listitem" className="sto-strip-cell">
          <OwnBalloon me={me} size={size} />
        </div>
        {empty ? (
          <div className="sto-strip-empty" role="listitem">
            <b>{t("sto.strip.emptyTitle")}</b>
            <span>{t("sto.strip.emptySub")}</span>
          </div>
        ) : (
          people.map((p) => {
            const n = unseenCount(p);
            const state = p.muted ? "seen" : n > 0 ? "unseen" : "seen";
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
                  ariaLabel={n > 0 ? t("sto.strip.openNew", { name: resolveDisplayName(p.user), n }) : t("sto.strip.openSeen", { name: resolveDisplayName(p.user) })}
                />
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}

export default memo(StoryStrip);
