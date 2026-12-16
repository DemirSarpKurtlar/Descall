/**
 * "Görenler" (draft B, docs/design/in-app-stories/draft-b-viewers.png): who saw the person's
 * own story, their reaction and whether they replied. Desktop: a glass sheet over the lower
 * part of the story card; phone: a bottom sheet. Tabs = everyone / reactions / replies; a row
 * (or its chat button) opens the DM. The story stays paused while it is open (StoryViewer).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import Avatar from "../ui/Avatar.jsx";
import { ageOf, reactionOf, viewerRows } from "../../lib/stories/viewerModel.js";
import { IcEye, IcHeart, IcChat, IcLock, REACTION_ICONS } from "./storyIcons.jsx";
import { EdIcon } from "./editor/editorIcons.jsx";
import { answerable, pollPercents } from "../../lib/stories/layers.js";

const nameOf = (u) => String(u?.displayName || u?.display_name || u?.username || "").trim();

export function agoText(t, iso, now = Date.now()) {
  const a = ageOf(iso, now);
  return a.unit === "now" ? t("stov.ago.now") : t(`stov.ago.${a.unit}`, { n: a.n });
}

/**
 * Story editor (draft A): the owner's answers to the story's interactive stickers (poll votes,
 * slider values, question answers, voice invite joins), with the person on every row.
 */
function StickerResults({ layers, results, ready, onMessage, t }) {
  const list = answerable(layers);
  if (!ready) return <div className="stv-vs-empty"><span className="stv-spin" style={{ display: "inline-block" }} /></div>;
  return (
    <div className="ste-res" data-testid="ste-results">
      {list.map((l) => {
        const r = results?.[l.id] || { total: 0, people: [] };
        const people = Array.isArray(r.people) ? r.people : [];
        const title = l.question || l.prompt || l.title || t(`stoe.stk.${l.kind}`);
        const pct = l.kind === "poll" ? pollPercents(r.counts) : null;
        const opts = l.kind === "poll" ? (l.options || []).map((o, i) => o || t(i ? "stoe.stk.sample.no" : "stoe.stk.sample.yes")) : [];
        return (
          <section key={l.id} className="ste-res-b">
            <h3>
              <EdIcon name={{ poll: "ChartBar", slider: "Sliders", question: "Question", voice: "Microphone" }[l.kind]} weight="bold" />
              <span>{title}</span>
            </h3>
            {l.kind === "poll" ? (
              <div className="ste-res-poll">
                {opts.map((o, i) => (
                  <div key={i} className="ste-res-opt"><i style={{ width: `${pct[i]}%` }} /><span>{o}</span><b>{`%${pct[i]} · ${(r.counts || [0, 0])[i] || 0}`}</b></div>
                ))}
              </div>
            ) : null}
            {l.kind === "slider" && r.average != null ? <p className="ste-res-sum">{t("stoe.res.average", { n: r.average })}</p> : null}
            {people.length ? (
              people.map((p) => {
                const name = nameOf(p.user);
                let what = "";
                if (l.kind === "poll") what = opts[p.choice] || "";
                else if (l.kind === "slider") what = `%${p.value}`;
                else if (l.kind === "question") what = p.text || "";
                else if (l.kind === "voice") what = t("stoe.stk.joined");
                return (
                  <div className="stv-vrow" key={`${l.id}-${p.user.id}`}>
                    <button type="button" className="stv-vrow-who" onClick={() => onMessage(p.user)}>
                      <Avatar user={p.user} name={name} size={36} frame={false} animate="never" />
                      <span className="stv-vrow-t">
                        <b>{name}</b>
                        <span className={l.kind === "question" ? "ste-res-ans" : ""}>{what}</span>
                      </span>
                    </button>
                    <button type="button" className="stv-vrow-msg" onClick={() => onMessage(p.user)} aria-label={t("stov.vs.message", { name })}>
                      <IcChat size={17} />
                    </button>
                  </div>
                );
              })
            ) : (
              <p className="ste-res-sum">{t("stoe.res.none")}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

export default function StoryViewersSheet({ data, error, onClose, onMessage, onRetry, phone = false, stickers = null, initialTab = "all" }) {
  const { t } = useLocale();
  const [tab, setTab] = useState(initialTab === "stickers" && stickers && answerable(stickers.layers).length ? "stickers" : "all");
  const ref = useRef(null);
  const list = data?.viewers || [];
  const rows = useMemo(() => viewerRows(list, tab), [list, tab]);
  const count = Number(data?.count ?? list.length) || 0;
  const reactions = Number(data?.reactions ?? viewerRows(list, "reactions").length) || 0;
  const replies = Number(data?.replies ?? viewerRows(list, "replies").length) || 0;
  const hasStickers = Boolean(stickers && answerable(stickers.layers).length);

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);

  // Swipe the grab handle down to close (touch).
  const drag = useRef(null);
  const onGrabDown = (e) => {
    drag.current = { y: e.clientY, id: e.pointerId };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onGrabMove = (e) => {
    if (!drag.current || !ref.current) return;
    const dy = Math.max(0, e.clientY - drag.current.y);
    ref.current.style.transform = dy ? `translateY(${dy}px)` : "";
  };
  const onGrabUp = (e) => {
    if (!drag.current) return;
    const dy = e.clientY - drag.current.y;
    drag.current = null;
    if (ref.current) ref.current.style.transform = "";
    if (dy > 80) onClose();
  };

  const empty = tab === "reactions" ? t("stov.vs.emptyReactions") : tab === "replies" ? t("stov.vs.emptyReplies") : t("stov.vs.emptyAll");

  return (
    <section
      ref={ref}
      className="stv-vs stv-glass"
      role="dialog"
      aria-label={t("stov.vs.title")}
      tabIndex={-1}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      data-phone={phone ? "1" : undefined}
    >
      <div
        className="stv-vs-grab"
        aria-hidden="true"
        onPointerDown={onGrabDown}
        onPointerMove={onGrabMove}
        onPointerUp={onGrabUp}
        onPointerCancel={onGrabUp}
        style={{ touchAction: "none", cursor: "grab" }}
      />
      <div className="stv-vs-h">
        <h2>{t("stov.vs.title")}</h2>
        <span className="stv-pill">{count}</span>
        <div className="stv-seg" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "all"} className={tab === "all" ? "on" : ""} onClick={() => setTab("all")} aria-label={t("stov.vs.all")}>
            <IcEye size={13} weight="fill" />
            {count}
          </button>
          <button type="button" role="tab" aria-selected={tab === "reactions"} className={tab === "reactions" ? "on" : ""} onClick={() => setTab("reactions")} aria-label={t("stov.vs.reactions")}>
            <IcHeart size={13} weight="fill" />
            {reactions}
          </button>
          <button type="button" role="tab" aria-selected={tab === "replies"} className={tab === "replies" ? "on" : ""} onClick={() => setTab("replies")} aria-label={t("stov.vs.replies")}>
            <IcChat size={13} weight="fill" />
            {replies}
          </button>
          {hasStickers ? (
            <button type="button" role="tab" aria-selected={tab === "stickers"} className={tab === "stickers" ? "on" : ""} onClick={() => setTab("stickers")} aria-label={t("stoe.res.tab")} data-testid="ste-results-tab">
              <EdIcon name="Sticker" weight="fill" size={13} />
              {t("stoe.res.tabShort")}
            </button>
          ) : null}
        </div>
      </div>
      <div className="stv-vs-list" role="tabpanel">
        {tab === "stickers" && hasStickers ? (
          <StickerResults layers={stickers.layers} results={stickers.results} ready={stickers.ready} onMessage={onMessage} t={t} />
        ) : error ? (
          <div className="stv-vs-empty">
            <div>{t("stov.vs.loadFailed")}</div>
            <button type="button" className="stv-btn sm ghost" style={{ marginTop: 10 }} onClick={onRetry}>{t("stov.retry")}</button>
          </div>
        ) : !data ? (
          <div className="stv-vs-empty"><span className="stv-spin" style={{ display: "inline-block" }} /></div>
        ) : rows.length ? (
          rows.map((r) => {
            const re = reactionOf(r.reaction);
            const Ic = re ? REACTION_ICONS[re.key] : null;
            const name = nameOf(r.user);
            return (
              <div className="stv-vrow" key={r.user.id}>
                <button type="button" className="stv-vrow-who" onClick={() => onMessage(r.user)}>
                  <Avatar user={r.user} name={name} size={40} frame={false} animate="never" />
                  <span className="stv-vrow-t">
                    <b>{name}</b>
                    <span>{agoText(t, r.viewedAt)}</span>
                  </span>
                </button>
                {Ic ? <Ic size={18} weight="fill" color={re.color} aria-label={t(`stov.reaction.${re.key}`)} /> : null}
                <button type="button" className="stv-vrow-msg" onClick={() => onMessage(r.user)} aria-label={t("stov.vs.message", { name })}>
                  <IcChat size={17} />
                </button>
              </div>
            );
          })
        ) : (
          <div className="stv-vs-empty">{empty}</div>
        )}
      </div>
      <div className="stv-vs-foot">
        <IcLock size={12} weight="fill" />
        <span>{t("stov.vs.foot")}</span>
      </div>
    </section>
  );
}
