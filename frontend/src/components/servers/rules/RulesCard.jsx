import { useEffect, useMemo, useRef, useState } from "react";
import OverlayPortal from "../../ui/OverlayPortal";
import { BookOpen, Check, CheckCircle2, Lock, X } from "../../ui/Icon";
import { useT } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import useModalFocus from "../../../hooks/useModalFocus";
import useEscapeClose from "../../../hooks/useEscapeClose";
import { acceptServerRules } from "../../../api/servers";
import { serverDisplayName } from "../../../lib/serverL10n.js";
import { trDative, trGenitive } from "../../../lib/trSuffix.js";
import { getUser } from "../../../lib/storage";
import { resolveDisplayName } from "../../../lib/userProfile";
import "../../../styles/rules-screening.css";
import { RULES_ACCEPTED_EVENT, acceptedPatch, requestRulesCard, rulesExempt, serverRules } from "../../../lib/rulesScreening";

/**
 * Rules screening, owner pick draft A "Kapıda kabul" (docs/design/rules-screening/draft-a.*).
 * Card in the middle of the window right after joining (desktop / iPad), bottom sheet on
 * the iPhone; numbered rules, a checkbox, "Kabul ediyorum" and "Şimdilik sadece oku".
 *
 * Number badges: each badge is exactly as tall as one line of its title and sits in the
 * first grid row with align-self: start, so it lines up with the FIRST line of the title
 * whether the title wraps or not (the draft drew them a line low). Checked by the e2e
 * geometry test (e2e/rulesScreening.e2e.cjs).
 *
 * view: "gate" (must accept), "read" (accepted / staff: the rules only), "preview"
 * (owner's "Üye gibi önizle": the gate without any request).
 */

function ServerMark({ server, size = 56 }) {
  const url = server?.iconUrl || null;
  const name = String(serverDisplayName(server) || server?.name || "").trim();
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => Array.from(w)[0] || "")
    .join("")
    .toLocaleUpperCase();
  return (
    <span className="rsc-mark" style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} aria-hidden="true">
      {url ? <img src={url} alt="" draggable="false" /> : initials}
    </span>
  );
}

export function RuleList({ rules, compact = false }) {
  return (
    <ol className={`rsc-rules${compact ? " is-compact" : ""}`} data-testid="rsc-rules">
      {rules.map((r, i) => (
        <li key={r.id || i} className="rsc-rule">
          <span className="rsc-num" aria-hidden="true">{i + 1}</span>
          <div className="rsc-rule-body">
            <div className="rsc-rule-title">{r.title}</div>
            {r.detail ? <div className="rsc-rule-detail">{r.detail}</div> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Desktop toast body: "Hoş geldin, Ayşe" + where the rules live. */
function AcceptedToast({ title, body }) {
  return (
    <span className="rsc-toast">
      <b>{title}</b>
      <span>{body}</span>
    </span>
  );
}

export default function RulesCard({ server, mode = "card", view = "gate", onClose, onAccepted, onRulesChanged }) {
  const t = useT();
  const { toast } = useToast();
  const cardRef = useRef(null);
  const checkRef = useRef(null);
  const closeRef = useRef(null);
  const [rules, setRules] = useState(() => serverRules(server));
  const [version, setVersion] = useState(() => server?.rulesVersion ?? null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const sheet = mode === "sheet";
  const gate = view === "gate" || view === "preview";

  // A rules update while the card is open (server:updated): show the new list, ask again.
  const liveKey = `${server?.rulesVersion ?? ""}|${JSON.stringify(server?.rules || server?.rulesText || "")}`;
  const firstKey = useRef(liveKey);
  useEffect(() => {
    if (liveKey === firstKey.current) return;
    firstKey.current = liveKey;
    setRules(serverRules(server));
    setVersion(server?.rulesVersion ?? null);
    if (gate && view !== "preview") {
      setChecked(false);
      setChanged(true);
    }
  }, [liveKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => {
    if (busy) return;
    onClose?.();
  };
  // Esc = "Şimdilik sadece oku" (gate) / close (read).
  useEscapeClose(close, { enabled: !busy });
  // Focus lands on the checkbox (gate) or the close button, never a text field.
  // On the phone sheet the dialog itself takes focus (no ring on a control the thumb never touched).
  useModalFocus(true, cardRef, { initialFocus: sheet ? cardRef : gate ? checkRef : closeRef, allowTextFocus: false });

  const name = serverDisplayName(server) || server?.name || "";
  const title = gate
    ? t("rsc.card.welcome", { server: name, serverDat: trDative(name) })
    : t("rsc.card.viewTitle", { server: name, serverGen: trGenitive(name) });
  const lead = gate
    ? t(sheet ? "rsc.card.leadPhone" : "rsc.card.lead", { n: rules.length })
    : rulesExempt(server)
      ? t("rsc.card.viewLeadStaff")
      : t("rsc.card.viewLead");

  const accept = async () => {
    if (!checked || busy || !server?.id) return;
    if (view === "preview") {
      onClose?.();
      return;
    }
    setBusy(true);
    try {
      const r = await acceptServerRules(server.id, version);
      const patch = { rulesAcceptedAt: r?.rulesAcceptedAt, rulesAcceptedVersion: r?.rulesAcceptedVersion ?? version };
      try {
        window.dispatchEvent(new CustomEvent(RULES_ACCEPTED_EVENT, { detail: { serverId: String(server.id), remote: false } }));
      } catch {
        /* ignore */
      }
      const me = getUser();
      const who = resolveDisplayName(me) || me?.username || "";
      if (sheet) toast(t("rsc.done.short"), "success");
      else toast(<AcceptedToast title={t("rsc.done.title", { name: who })} body={t("rsc.done.body")} />, "success", { icon: CheckCircle2, duration: 6000 });
      onAccepted?.(acceptedPatch(server, patch), patch);
    } catch (err) {
      if (err?.code === "RULES_CHANGED" && err.body) {
        // The owner saved new rules while this member was reading: show them, ask again.
        const fresh = { rules: err.body.rules, rulesText: err.body.rulesText };
        setRules(serverRules(fresh));
        setVersion(err.body.version ?? null);
        setChecked(false);
        setChanged(true);
        onRulesChanged?.({
          rules: err.body.rules,
          rulesText: err.body.rulesText,
          rulesVersion: err.body.version,
          rulesScreening: err.body.screening,
        });
      } else {
        toast(err?.message || t("Something went wrong."), "error");
      }
    } finally {
      setBusy(false);
    }
  };

  const titleId = `rsc-title-${server?.id || "x"}`;
  return (
    <OverlayPortal>
      <div
        className={`rsc-scrim${sheet ? " is-sheet" : ""}`}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div
          ref={cardRef}
          className={`rsc-card${sheet ? " is-sheet" : ""}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          data-testid="rsc-card"
        >
          {sheet ? <span className="rsc-grabber" aria-hidden="true" /> : null}
          {view === "preview" ? (
            <div className="rsc-preview-badge">{t("rsc.card.preview")}</div>
          ) : null}
          <div className="rsc-card-head">
            <ServerMark server={server} size={sheet ? 50 : 56} />
            <div className="rsc-card-titles">
              <h2 id={titleId}>{title}</h2>
              <p>{lead}</p>
            </div>
            {!gate ? (
              <button ref={closeRef} type="button" className="rsc-x" onClick={close} aria-label={t("rsc.card.close")}>
                <X size={16} />
              </button>
            ) : null}
          </div>
          {changed ? (
            <div className="rsc-changed" role="status">
              <BookOpen size={15} aria-hidden="true" />
              <span>{t("rsc.card.changed")}</span>
            </div>
          ) : null}
          <div className="rsc-card-scroll">
            {rules.length ? <RuleList rules={rules} /> : <p className="rsc-empty">{t("rsc.card.empty")}</p>}
          </div>
          {gate ? (
            <>
              <button
                ref={checkRef}
                type="button"
                role="checkbox"
                aria-checked={checked}
                className={`rsc-check${checked ? " is-on" : ""}`}
                onClick={() => setChecked((v) => !v)}
                disabled={busy || !rules.length}
                data-testid="rsc-check"
              >
                <span className="rsc-box" aria-hidden="true">{checked ? <Check size={14} weight="bold" /> : null}</span>
                <span>{t("rsc.card.agree")}</span>
              </button>
              <div className={`rsc-actions${sheet ? " is-sheet" : ""}`}>
                {!sheet ? (
                  <button type="button" className="rsc-btn is-ghost is-lg" onClick={close} disabled={busy} data-testid="rsc-later">
                    {t("rsc.card.later")}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="rsc-btn is-lg"
                  onClick={accept}
                  disabled={!checked || busy}
                  aria-busy={busy || undefined}
                  data-testid="rsc-accept"
                >
                  {!sheet ? <Check size={16} weight="bold" aria-hidden="true" /> : null}
                  {t("rsc.card.accept")}
                </button>
                {sheet ? (
                  <button type="button" className="rsc-textbtn" onClick={close} disabled={busy} data-testid="rsc-later">
                    {t("rsc.card.later")}
                  </button>
                ) : null}
              </div>
              {!sheet ? <p className="rsc-foot">{t("rsc.card.foot")}</p> : null}
            </>
          ) : (
            <div className="rsc-actions is-read">
              <button type="button" className="rsc-btn is-ghost is-lg" onClick={close}>
                {t("rsc.card.close")}
              </button>
            </div>
          )}
        </div>
      </div>
    </OverlayPortal>
  );
}

/** Locked composer: "Yazmak için kuralları kabul et." + "Kuralları aç" (iPhone: capsule). */
export function RulesLockBar({ compact = false }) {
  const t = useT();
  return (
    <div className={`composer-container rsc-lockwrap${compact ? " is-compact" : ""}`} data-testid="rsc-lockbar">
      <div className="rsc-lockbar" role="status">
        <span className="rsc-lock-ic" aria-hidden="true"><Lock size={16} /></span>
        {compact ? (
          <span className="rsc-lock-text"><b>{t("rsc.lock.capsule")}</b></span>
        ) : (
          <span className="rsc-lock-text">
            <b>{t("rsc.lock.barStrong")}</b> {t("rsc.lock.barRest")}
          </span>
        )}
        <button type="button" className="rsc-btn" onClick={() => requestRulesCard({ reason: "composer" })} data-testid="rsc-open">
          {!compact ? <BookOpen size={15} aria-hidden="true" /> : null}
          {t("rsc.lock.open")}
        </button>
      </div>
    </div>
  );
}

/** Header pill "Kurallar · onay bekliyor" (desktop). */
export function RulesPill() {
  const t = useT();
  return (
    <button type="button" className="rsc-pill" onClick={() => requestRulesCard({ reason: "pill" })} data-testid="rsc-pill">
      <BookOpen size={14} aria-hidden="true" />
      <span>{t("rsc.lock.pill")}</span>
    </button>
  );
}

/** Local line after accepting ("Sadece sen görüyorsun"). */
export function RulesAcceptedLine({ compact = false }) {
  const t = useT();
  return (
    <div className="rsc-done-line" role="status" data-testid="rsc-done-line">
      <CheckCircle2 size={16} aria-hidden="true" />
      <span>
        {t(compact ? "rsc.done.lineShort" : "rsc.done.line")} <span className="rsc-only">{t("rsc.done.onlyYou")}</span>
      </span>
    </div>
  );
}

/** Small hint under a locked voice row: "Sese katılmak için önce kuralları kabul et." */
export function VoiceLockHint({ onOpen }) {
  const t = useT();
  return (
    <div className="rsc-hint" role="status" data-testid="rsc-voice-hint">
      <Lock size={15} aria-hidden="true" />
      <div>
        <div>{t("rsc.lock.voice")}</div>
        <button type="button" className="rsc-link" onClick={onOpen}>{t("rsc.lock.open")}</button>
      </div>
    </div>
  );
}

/** Rules list re-used where only the rules are shown (iPhone hub read view). */
export function useServerRules(server) {
  return useMemo(() => serverRules(server), [server]);
}
