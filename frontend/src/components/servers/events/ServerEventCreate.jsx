/**
 * Draft A create / edit flow in 3 steps: Yer (voice channel / stage / somewhere else; picking a
 * channel kind opens its channel list in the same card), Ayrıntılar (title, start, optional end,
 * repeat, description, cover) and Önizleme (the row and detail as members will see them).
 * The same window works as a full-height sheet on phones (1/3 progress in the header).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarPlus, Check, Clock, MapPin, Radio, Repeat, Upload, Volume2, X } from "../../ui/Icon.jsx";
import { useLocale } from "../../../context/LocaleContext";
import {
  COVER_PRESETS,
  coverFileError,
  detailsError,
  draftToBody,
  endFromInput,
  errorKey,
  fromInputs,
  placeError,
  toMs,
} from "../../../lib/serverEvents.js";
import ServerEventCover from "./ServerEventCover.jsx";
import { EventDetail, EventRow } from "./ServerEventsWindow.jsx";
import { weekdayName } from "./eventsUi.jsx";

const KINDS = [
  { id: "voice", icon: Volume2, label: "sev.kindVoice", sub: "sev.kindVoiceSub", empty: "sev.noVoiceChannels" },
  { id: "stage", icon: Radio, label: "sev.kindStage", sub: "sev.kindStageSub", empty: "sev.noStageChannels" },
  { id: "external", icon: MapPin, label: "sev.kindExternal", sub: "sev.kindExternalSub" },
];
const COVER_LABEL = { stage: "coverStage", cards: "coverCards", books: "coverBooks", film: "coverFilm", music: "coverMusic", games: "coverGames", party: "coverParty", night: "coverNight" };

function Stepper({ step, t }) {
  const steps = [t("sev.stepPlace"), t("sev.stepDetails"), t("sev.stepPreview")];
  return (
    <ol className="sev-stepper" aria-label={t("sev.stepCount", { n: step + 1 })}>
      {steps.map((label, i) => (
        <li key={label} className={`sev-step${i < step ? " is-done" : ""}${i === step ? " is-now" : ""}`} aria-current={i === step ? "step" : undefined}>
          <span className="sev-step-dot">{i < step ? <Check size={13} aria-hidden="true" /> : i + 1}</span>
          <span className="sev-step-label">{label}</span>
          {i < steps.length - 1 ? <span className="sev-step-line" aria-hidden="true" /> : null}
        </li>
      ))}
    </ol>
  );
}

function PlaceStep({ draft, set, channels, t }) {
  return (
    <div className="sev-place">
      <h3 className="sev-step-title">{t("sev.whereTitle")}</h3>
      <p className="sev-step-sub">{t("sev.whereSub")}</p>
      <div className="sev-kinds" role="radiogroup" aria-label={t("sev.whereTitle")}>
        {KINDS.map((k) => {
          const on = draft.locationKind === k.id;
          const list = k.id === "external" ? [] : channels.filter((c) => c.type === k.id && c.canConnect);
          const Icon = k.icon;
          return (
            <div key={k.id} className={`sev-kind${on ? " is-on" : ""}`}>
              <button
                type="button"
                role="radio"
                aria-checked={on}
                className="sev-kind-head"
                data-testid={`sev-kind-${k.id}`}
                onClick={() => set({ locationKind: k.id, channelId: on ? draft.channelId : list.length === 1 ? list[0].id : null })}
              >
                <span className="sev-kind-icon"><Icon size={20} aria-hidden="true" /></span>
                <span className="sev-kind-text">
                  <strong>{t(k.label)}</strong>
                  <span>{t(k.sub)}</span>
                </span>
                <span className="sev-radio" aria-hidden="true" />
              </button>
              {on && k.id !== "external" ? (
                list.length ? (
                  <div className="sev-kind-channels" role="listbox" aria-label={t(k.label)}>
                    {list.map((c) => {
                      const picked = draft.channelId === c.id;
                      return (
                        <button key={c.id} type="button" role="option" aria-selected={picked} className={`sev-kind-channel${picked ? " is-on" : ""}`} onClick={() => set({ channelId: c.id })}>
                          <Icon size={16} aria-hidden="true" />
                          <span>{c.name}</span>
                          {picked ? <Check size={15} aria-hidden="true" className="sev-kind-check" /> : null}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="sev-kind-empty">{t(k.empty)}</p>
                )
              ) : null}
              {on && k.id === "external" ? (
                <div className="sev-kind-channels">
                  <input
                    className="sev-input"
                    value={draft.locationText}
                    maxLength={100}
                    placeholder={t("sev.placePh")}
                    aria-label={t("sev.placePh")}
                    onChange={(e) => set({ locationText: e.target.value })}
                    data-testid="sev-place-text"
                  />
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DetailsStep({ draft, set, channels, t, locale, onChangePlace, fieldError, previewUrl }) {
  const fileRef = useRef(null);
  const ch = channels.find((c) => c.id === draft.channelId);
  const start = fromInputs(draft.date, draft.time);
  const day = Number.isFinite(start) ? weekdayName(start, locale) : "";
  const placeIcon = draft.locationKind === "external" ? MapPin : draft.locationKind === "stage" ? Radio : Volume2;
  const PlaceIco = placeIcon;
  return (
    <div className="sev-details">
      <div className="sev-place-line">
        <PlaceIco size={16} aria-hidden="true" />
        <span className="sev-dim">{t("sev.placeLine")}</span>
        <strong>{draft.locationKind === "external" ? draft.locationText : ch?.name || ""}</strong>
        {draft.locationKind !== "external" ? <span className="sev-dim">({t(draft.locationKind === "stage" ? "sev.kindStageShort" : "sev.kindVoiceShort")})</span> : null}
        <span className="sev-grow" />
        <button type="button" className="sev-link-btn" onClick={onChangePlace}>{t("sev.change")}</button>
      </div>
      <label className="sev-field">
        <span className="sev-label">{t("sev.fTitle")}</span>
        <input className={`sev-input${fieldError === "title" ? " is-bad" : ""}`} value={draft.title} maxLength={100} placeholder={t("sev.fTitlePh")} onChange={(e) => set({ title: e.target.value })} data-testid="sev-title" />
      </label>
      <div className="sev-field-row">
        <div className="sev-field">
          <span className="sev-label">{t("sev.fStart")}</span>
          <div className={`sev-input sev-datetime${fieldError === "startsAt" ? " is-bad" : ""}`}>
            <input type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} aria-label={t("sev.fDate")} data-testid="sev-date" />
            <input type="time" value={draft.time} onChange={(e) => set({ time: e.target.value })} aria-label={t("sev.fTime")} data-testid="sev-time" />
          </div>
        </div>
        <label className="sev-field">
          <span className="sev-label">{t("sev.fEnd")}</span>
          <span className={`sev-input sev-timeonly${fieldError === "endsAt" ? " is-bad" : ""}`}>
            <Clock size={16} aria-hidden="true" />
            <input type="time" value={draft.endTime} onChange={(e) => set({ endTime: e.target.value })} aria-label={t("sev.fEnd")} data-testid="sev-end" />
          </span>
        </label>
      </div>
      <div className="sev-field">
        <span className="sev-label">{t("sev.fRepeat")}</span>
        <div className="sev-seg" role="radiogroup" aria-label={t("sev.fRepeat")}>
          <button type="button" role="radio" aria-checked={draft.repeat !== "weekly"} className={`sev-seg-btn${draft.repeat !== "weekly" ? " is-on" : ""}`} onClick={() => set({ repeat: "none" })}>
            {t("sev.fOnce")}
          </button>
          <button type="button" role="radio" aria-checked={draft.repeat === "weekly"} className={`sev-seg-btn${draft.repeat === "weekly" ? " is-on" : ""}`} onClick={() => set({ repeat: "weekly" })}>
            <Repeat size={15} aria-hidden="true" />
            {t("sev.weekly", { day })}
          </button>
        </div>
      </div>
      <label className="sev-field">
        <span className="sev-label">{t("sev.fDesc")}</span>
        <textarea className={`sev-input sev-textarea${fieldError === "description" ? " is-bad" : ""}`} value={draft.description} maxLength={1000} rows={3} placeholder={t("sev.fDescPh")} onChange={(e) => set({ description: e.target.value })} />
      </label>
      <div className="sev-field">
        <span className="sev-label">{t("sev.fCover")}</span>
        <div className="sev-cover-box">
          <ServerEventCover preset={draft.coverPreset || "stage"} url={previewUrl || (draft.coverPreset ? null : draft.coverUrl || null)} className="sev-cover-big" />
          <div className="sev-cover-side">
            <div className="sev-cover-presets" role="radiogroup" aria-label={t("sev.coverPick")}>
              {COVER_PRESETS.map((p) => (
                <button key={p} type="button" role="radio" aria-checked={!draft.coverFile && draft.coverPreset === p} aria-label={t(`sev.${COVER_LABEL[p]}`)} title={t(`sev.${COVER_LABEL[p]}`)} className={`sev-cover-chip${!draft.coverFile && draft.coverPreset === p ? " is-on" : ""}`} onClick={() => set({ coverPreset: p, coverFile: null })}>
                  <ServerEventCover preset={p} url={null} />
                </button>
              ))}
            </div>
            <div className="sev-cover-upload">
              <span className="sev-dim">{draft.coverFile ? draft.coverFile.name : t("sev.fCoverHint")}</span>
              <span className="sev-grow" />
              {draft.coverFile ? (
                <button type="button" className="sev-btn is-ghost is-small" onClick={() => set({ coverFile: null, coverPreset: draft.coverPreset || "stage" })}>
                  <X size={14} aria-hidden="true" />
                  {t("sev.fRemove")}
                </button>
              ) : null}
              <button type="button" className="sev-btn is-ghost is-small" onClick={() => fileRef.current?.click()}>
                <Upload size={14} aria-hidden="true" />
                {t("sev.fUpload")}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  e.target.value = "";
                  if (f) set({ coverFile: f, coverPreset: null });
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The draft as an API-shaped event for the preview. */
function previewEvent(draft, { serverId, channels, me, editing, fileUrl }) {
  const start = fromInputs(draft.date, draft.time);
  const end = draft.endTime ? endFromInput(start, draft.endTime) : null;
  const ch = channels.find((c) => c.id === draft.channelId);
  const startIso = Number.isFinite(start) ? new Date(start).toISOString() : new Date().toISOString();
  const endIso = Number.isFinite(end) ? new Date(end).toISOString() : null;
  return {
    id: editing?.id || "preview",
    serverId,
    title: draft.title.trim(),
    description: draft.description.trim(),
    locationKind: draft.locationKind,
    channelId: draft.locationKind === "external" ? null : draft.channelId,
    channel: ch ? { id: ch.id, name: ch.name, type: ch.type } : null,
    locationText: draft.locationKind === "external" ? draft.locationText.trim() : null,
    coverUrl: fileUrl || (draft.coverPreset ? null : draft.coverUrl || null),
    coverPreset: draft.coverPreset,
    startsAt: startIso,
    endsAt: endIso,
    repeat: draft.repeat,
    status: "scheduled",
    occurrence: { start: startIso, end: endIso || new Date(toMs(startIso) + 2 * 3600e3).toISOString(), open: !endIso },
    nextStarts: [],
    creator: editing?.creator || (me ? { id: me.id, username: me.username, displayName: me.displayName || me.display_name || me.username, avatarUrl: me.avatarUrl || me.avatar_url || null } : null),
    interestedCount: editing?.interestedCount ?? 1,
    interested: true,
    notify: null,
    faces: editing?.faces || [],
    friendsInterested: 0,
    canEdit: true,
  };
}

export default function ServerEventCreate({ server, channels, draft, setDraft, editing = null, busy = false, error = null, onClose, onSubmit, me = null, phone = false }) {
  const { t, locale } = useLocale();
  const [step, setStep] = useState(editing ? 1 : 0);
  const [problem, setProblem] = useState(null); // { code, field }
  const fileUrl = useMemo(() => (draft.coverFile && typeof URL !== "undefined" ? URL.createObjectURL(draft.coverFile) : null), [draft.coverFile]);
  useEffect(() => () => fileUrl && URL.revokeObjectURL(fileUrl), [fileUrl]);
  const set = (patch) => {
    setProblem(null);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const keepStart = editing ? toMs(editing.startsAt) : NaN;
  const shown = problem || error;
  const next = () => {
    if (step === 0) {
      const code = placeError(draft);
      if (code) return setProblem({ code });
      return setStep(1);
    }
    if (step === 1) {
      const err = detailsError(draft, Date.now(), { keepStart }) || (draft.coverFile ? (coverFileError(draft.coverFile) ? { code: coverFileError(draft.coverFile), field: "cover" } : null) : null);
      if (err) return setProblem(err);
      return setStep(2);
    }
    return onSubmit(draftToBody(draft));
  };
  const back = () => (step > 0 ? setStep(step - 1) : onClose());
  const ev = step === 2 ? previewEvent(draft, { serverId: server?.id, channels, me, editing, fileUrl }) : null;
  const now = Date.now();
  const hint = draft.locationKind && draft.locationKind !== "external" ? t("sev.footChannel") : t("sev.footAll");
  return (
    <div className={`sev-create${phone ? " is-phone" : ""}`} data-testid="sev-create-flow" data-step={step}>
      <header className="sev-head">
        {phone ? (
          <>
            <button type="button" className="sev-icon-btn" onClick={onClose} aria-label={t("sev.close")}>
              <X size={18} aria-hidden="true" />
            </button>
            <h2 className="sev-head-title is-center" id="sev-window-title">{t(editing ? "sev.editTitle" : "sev.create")}</h2>
            <span className="sev-head-count">{t("sev.stepCount", { n: step + 1 })}</span>
          </>
        ) : (
          <>
            <CalendarPlus size={22} aria-hidden="true" className="sev-head-icon" />
            <h2 className="sev-head-title" id="sev-window-title">{t(editing ? "sev.editTitle" : "sev.create")}</h2>
            <span className="sev-grow" />
            <button type="button" className="sev-icon-btn" onClick={onClose} aria-label={t("sev.close")}>
              <X size={18} aria-hidden="true" />
            </button>
          </>
        )}
      </header>
      {phone ? (
        <div className="sev-progress" aria-hidden="true">
          <span style={{ width: `${((step + 1) / 3) * 100}%` }} />
        </div>
      ) : (
        <Stepper step={step} t={t} />
      )}
      <div className="sev-create-body">
        {step === 0 ? <PlaceStep draft={draft} set={set} channels={channels} t={t} /> : null}
        {step === 1 ? <DetailsStep draft={draft} set={set} channels={channels} t={t} locale={locale} onChangePlace={() => setStep(0)} fieldError={problem?.field || error?.field} previewUrl={fileUrl} /> : null}
        {step === 2 && ev ? (
          <div className="sev-preview">
            <p className="sev-step-sub">{t("sev.previewSub")}</p>
            <EventRow ev={ev} now={now} t={t} locale={locale} actions={{}} preview />
            <div className="sev-preview-detail">
              <EventDetail ev={ev} now={now} t={t} locale={locale} actions={{}} preview />
            </div>
          </div>
        ) : null}
        {shown?.code ? (
          <p className="sev-error" role="alert" data-testid="sev-error">
            {t(errorKey(shown.code))}
          </p>
        ) : null}
      </div>
      <footer className="sev-foot">
        {!phone || step > 0 ? (
          <button type="button" className="sev-btn is-ghost" onClick={back} disabled={busy}>
            {t("sev.back")}
          </button>
        ) : null}
        <span className="sev-foot-hint">{step === 1 && !phone ? hint : ""}</span>
        <button type="button" className="sev-btn is-primary" onClick={next} disabled={busy} data-testid="sev-next">
          {step === 2 ? t(editing ? "sev.save" : "sev.publish") : t("sev.next")}
        </button>
      </footer>
    </div>
  );
}
