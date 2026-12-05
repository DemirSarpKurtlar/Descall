/**
 * Vitrin ve Setler › Satış düzeni (owner rule, Dec 2026): 2 sets on sale at a time, the next 2
 * every 3 weeks on Monday 00:00 Istanbul. The admin edits the queue (move up / down), pins one
 * set to every period or skips sets, sees the schedule the edit gives (POST /rotation/preview,
 * the same pure rules the shop applies) and saves it with a reason (audited
 * shop2_rotation_update, open shops reload at once). Users never see this schedule.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "../../../context/LocaleContext";
import { Calendar, ChevronDown, ChevronUp, Clock, Eye, EyeOff, Layers, Pin, PinOff, RotateCcw, Save } from "../../ui/Icon.jsx";
import { shop2Api } from "./adminShop2Api.js";
import { ReasonField, Skel, Pill, fdt } from "./ui.jsx";
import { nameOf } from "./shop2Model.js";
import { draftDiffers, firstPeriodOf, moveKey, rotationDraft } from "./rotationModel.js";

const DAY = 86_400_000;

function Swatch({ set }) {
  const p = set?.palette || [];
  return <span className="as2-rot-sw" style={{ background: `linear-gradient(135deg, ${p[0] || "#1b1f33"}, ${p[2] || "#587af5"} 60%, ${p[3] || p[2] || "#9db1ff"})` }} aria-hidden="true" />;
}

export default function RotationView({ now, notify, fail, onChanged }) {
  const { t, locale } = useLocale();
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(null);
  const [preview, setPreview] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const previewSeq = useRef(0);

  const load = useCallback(async () => {
    try {
      const r = await shop2Api.rotation();
      setData(r);
      setDraft(rotationDraft(r));
      setPreview(null);
    } catch (e) {
      setData((d) => d || { error: true });
      fail(e);
    }
  }, [fail]);
  useEffect(() => {
    load();
  }, [load]);

  const dirty = Boolean(data && draft && draftDiffers(data, draft));
  // The schedule of an unsaved edit, read from the server (same rules as the shop), debounced.
  useEffect(() => {
    if (!dirty) {
      setPreview(null);
      return undefined;
    }
    const seq = ++previewSeq.current;
    const id = setTimeout(async () => {
      try {
        const r = await shop2Api.previewRotation({ order: draft.order, skip: [...draft.skip], pins: [...draft.pins] });
        if (seq === previewSeq.current) setPreview(r?.schedule || null);
      } catch (e) {
        if (seq === previewSeq.current) setPreview(null);
        fail(e);
      }
    }, 300);
    return () => clearTimeout(id);
  }, [dirty, draft, fail]);

  const setsByKey = useMemo(() => new Map((data?.sets || []).map((s) => [s.key, s])), [data]);
  const schedule = (dirty ? preview : null) || data?.schedule || [];
  const name = (key) => nameOf(setsByKey.get(key) || { name: key }, locale);
  const date = (iso) => fdt(iso, locale, { day: "numeric", month: "short" });

  if (!data || !draft) return <section className="as2-card as2-rot" data-testid="as2-rotation"><Skel h={320} r={12} /></section>;
  if (data.error) return <section className="as2-card as2-rot" data-testid="as2-rotation"><p className="as2-empty">{t("adminShop2.err.generic")}</p></section>;

  const cur = data.current;
  const daysLeft = cur ? Math.max(0, Math.ceil((Date.parse(cur.endsAt) - now) / DAY)) : 0;
  const pinFull = draft.pins.size >= Math.max(1, (data.perPeriod || 2) - 1);
  const nowAfter = dirty && preview?.[0] ? preview[0].keys : null;
  const changesNow = nowAfter && cur && nowAfter.join() !== cur.keys.join();

  const toggle = (field, key) =>
    setDraft((d) => {
      const next = new Set(d[field]);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      const other = field === "pins" ? "skip" : "pins";
      const o = new Set(d[other]);
      o.delete(key);
      return { ...d, [field]: next, [other]: o };
    });

  const save = async () => {
    setBusy(true);
    try {
      const r = await shop2Api.saveRotation({ order: draft.order, skip: [...draft.skip], pins: [...draft.pins] }, reason.trim());
      notify(t("adminShop2.rot.saved", { sets: (r?.after || []).map(name).join(", ") }));
      setReason("");
      if (r?.rotation) {
        setData(r.rotation);
        setDraft(rotationDraft(r.rotation));
        setPreview(null);
      } else load();
      onChanged?.();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="as2-card as2-rot" data-testid="as2-rotation">
      <header className="as2-ch">
        <h2>
          <Layers size={17} />
          {t("adminShop2.rot.title")}
        </h2>
        {dirty ? <Pill tone="amber">{t("adminShop2.rot.changed")}</Pill> : null}
      </header>
      <p className="as2-hint">{t("adminShop2.rot.subtitle", { per: data.perPeriod || 2, days: data.periodDays || 21 })}</p>

      {cur ? (
        <div className="as2-rot-now" data-testid="as2-rot-now">
          <span className="as2-cap">{t("adminShop2.rot.now")}</span>
          <div className="as2-rot-now-sets">
            {cur.keys.map((k) => (
              <span key={k} className="as2-rot-now-set">
                <Swatch set={setsByKey.get(k)} />
                <b>{name(k)}</b>
              </span>
            ))}
          </div>
          <span className="as2-rot-now-meta">
            <span><Calendar size={14} />{t("adminShop2.rot.period", { n: cur.number, total: cur.count })}</span>
            <span><Clock size={14} />{t("adminShop2.rot.until", { date: fdt(cur.endsAt, locale, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) })} · {t("adminShop2.rot.daysLeft", { d: daysLeft })}</span>
          </span>
        </div>
      ) : null}

      <div className="as2-rot-grid">
        <div className="as2-rot-col">
          <div className="as2-rot-colh">
            <span className="as2-cap">{t("adminShop2.rot.order")}</span>
            <span className="as2-muted as2-rot-small">{t("adminShop2.rot.orderHint")}</span>
          </div>
          {!draft.order.length ? <p className="as2-empty">{t("adminShop2.rot.empty")}</p> : (
            <ol className="as2-rot-list" data-testid="as2-rot-list">
              {draft.order.map((k, i) => {
                const pinned = draft.pins.has(k);
                const skipped = draft.skip.has(k);
                const first = pinned || skipped ? null : firstPeriodOf(schedule, k);
                return (
                  <li key={k} className={`as2-rot-row${pinned ? " is-pin" : ""}${skipped ? " is-skip" : ""}`} data-key={k}>
                    <span className="as2-rot-pos tnum">{i + 1}</span>
                    <Swatch set={setsByKey.get(k)} />
                    <span className="as2-rot-t">
                      <b>{name(k)}</b>
                      <small className="as2-muted">
                        {pinned ? t("adminShop2.rot.pinned") : skipped ? t("adminShop2.rot.skipped") : first ? t("adminShop2.rot.first", { n: first.number, date: date(first.startsAt) }) : t("adminShop2.rot.later")}
                      </small>
                    </span>
                    <span className="as2-rot-act">
                      <button type="button" className="as2-ibtn" onClick={() => setDraft((d) => ({ ...d, order: moveKey(d.order, k, -1) }))} disabled={i === 0} aria-label={t("adminShop2.rot.up", { name: name(k) })} title={t("adminShop2.rot.up", { name: name(k) })}><ChevronUp size={15} /></button>
                      <button type="button" className="as2-ibtn" onClick={() => setDraft((d) => ({ ...d, order: moveKey(d.order, k, 1) }))} disabled={i === draft.order.length - 1} aria-label={t("adminShop2.rot.down", { name: name(k) })} title={t("adminShop2.rot.down", { name: name(k) })}><ChevronDown size={15} /></button>
                      <button type="button" className={`as2-ibtn${pinned ? " is-on" : ""}`} aria-pressed={pinned} onClick={() => toggle("pins", k)} disabled={!pinned && pinFull} aria-label={pinned ? t("adminShop2.rot.unpin") : t("adminShop2.rot.pin")} title={!pinned && pinFull ? t("adminShop2.rot.pinMax") : pinned ? t("adminShop2.rot.unpin") : t("adminShop2.rot.pin")}>{pinned ? <PinOff size={15} /> : <Pin size={15} />}</button>
                      <button type="button" className={`as2-ibtn${skipped ? " is-on" : ""}`} aria-pressed={skipped} onClick={() => toggle("skip", k)} aria-label={skipped ? t("adminShop2.rot.unskip") : t("adminShop2.rot.skip")} title={skipped ? t("adminShop2.rot.unskip") : t("adminShop2.rot.skip")}>{skipped ? <Eye size={15} /> : <EyeOff size={15} />}</button>
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <div className="as2-rot-col">
          <div className="as2-rot-colh">
            <span className="as2-cap">{dirty ? t("adminShop2.rot.preview") : t("adminShop2.rot.schedule")}</span>
            <span className="as2-muted as2-rot-small">{t("adminShop2.rot.cycle", { n: schedule[0]?.count || 0 })}</span>
          </div>
          <ol className="as2-rot-sched" data-testid="as2-rot-sched">
            {schedule.map((p, i) => (
              <li key={`${p.index}-${i}`} className={i === 0 ? "is-now" : ""}>
                <span className="as2-rot-when">
                  <b className="tnum">{t("adminShop2.rot.period", { n: p.number, total: p.count })}</b>
                  <small className="as2-muted tnum">{date(p.startsAt)} – {date(Date.parse(p.endsAt) - DAY)}</small>
                </span>
                <span className="as2-rot-pair">
                  {p.keys.map((k) => (
                    <span key={k}><Swatch set={setsByKey.get(k)} />{name(k)}</span>
                  ))}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <footer className="as2-rot-foot">
        <p className="as2-hint">
          {data.stored && data.updatedAt ? t("adminShop2.rot.lastBy", { date: fdt(data.updatedAt, locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) }) : t("adminShop2.rot.never")}
        </p>
        {changesNow ? <p className="as2-hint is-amber" role="status">{t("adminShop2.rot.nowChanges", { sets: nowAfter.map(name).join(", ") })}</p> : null}
        <div className="as2-rot-btns">
          <button type="button" className="as2-btn is-sm" onClick={() => setDraft({ order: [...(data.defaultOrder || draft.order)], skip: new Set(), pins: new Set() })}>
            <RotateCcw size={14} />
            {t("adminShop2.rot.default")}
          </button>
          <button type="button" className="as2-btn is-sm" disabled={!dirty} onClick={() => setDraft(rotationDraft(data))}>
            {t("adminShop2.rot.reset")}
          </button>
        </div>
        {dirty ? (
          <div className="as2-rot-save">
            <ReasonField value={reason} onChange={setReason} min={3} testId="as2-rot-reason" />
            <button type="button" className="as2-btn is-p" disabled={busy || reason.trim().length < 3} onClick={save} data-testid="as2-rot-save">
              <Save size={15} />
              {t("adminShop2.rot.save")}
            </button>
          </div>
        ) : null}
      </footer>
    </section>
  );
}
