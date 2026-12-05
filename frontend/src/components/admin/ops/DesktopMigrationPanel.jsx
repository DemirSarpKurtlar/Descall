/**
 * Operasyon › Masaüstü geçişi: the Electron -> Tauri rollout console (backend/routes/
 * adminDesktopMigration.js, lib/desktopMigration.js). Before this screen the five routes had
 * no UI.
 *   state      kill switch / signing key / artifacts / wave in one banner + KPI row
 *   rollout    kill switch (instant stop), wave percent, minimum Windows build, health
 *              timeout, plan lifetime, retry failed machines, migrator + setup artifacts
 *   allowlist  first wave by user (owner's own account first), add / remove one person
 *   preview    what one user's plan would say right now (decision, bucket vs threshold)
 *   results    funnel, success / rollback gate, failure codes and steps, recent reports
 * Every change opens ReasonDialog (short reason, shown in İşlem kaydı) and goes through
 * adminFetch (2FA step-up prompt). The server validates again; its codes map to copy.
 */
import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle, Download, Monitor, Pause, Play, Power, Save, Search, ShieldCheck, Trash2, UserPlus, Users, WindowsLogo, XCircle } from "../../ui/Icon.jsx";
import { Skel, Toggle } from "../tokens/TokenUi.jsx";
import { ReasonDialog } from "./OpsDialog.jsx";
import { opsApi } from "./opsApi.js";
import { LIMITS, agoLabel, decisionKey, draftOf, durationLabel, errorKey, eventKey, eventTone, funnelRows, migrationState, patchOf } from "./opsModel.js";

const STATE_TONE = { kill: "bad", unsigned: "warn", notConfigured: "warn", off: "mute", live: "ok", loading: "mute" };

/** A URL shape, not copy: the same in every language. */
const URL_EXAMPLE = "https://github.com/…";

function Field({ id, label, hint, error, children }) {
  return (
    <div className={`atk-field aop-field${error ? " is-bad" : ""}`}>
      <label htmlFor={id}>
        {label}
        {hint ? <em>{hint}</em> : null}
      </label>
      {children}
      {error ? <p className="aop-field-err">{error}</p> : null}
    </div>
  );
}

function ArtifactFields({ f, kind, value, onChange, errors, disabled }) {
  const { t } = f;
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  const err = (k) => (errors[`${kind}.${k}`] ? t(`aops.err.${errors[`${kind}.${k}`]}`) : null);
  return (
    <fieldset className="aop-artifact" disabled={disabled} data-testid={`aops-dm-${kind}`}>
      <legend>{t(`aops.dm.art.${kind}`)}</legend>
      <Field id={`aop-${kind}-url`} label={t("aops.dm.art.url")} hint={t("aops.dm.art.urlHint")} error={err("url")}>
        <input id={`aop-${kind}-url`} className="atk-inp aop-mono" value={value.url} onChange={set("url")} inputMode="url" spellCheck={false} placeholder={URL_EXAMPLE} />
      </Field>
      <Field id={`aop-${kind}-sha`} label={t("aops.dm.art.sha")} error={err("sha256")}>
        <input id={`aop-${kind}-sha`} className="atk-inp aop-mono" value={value.sha256} onChange={set("sha256")} spellCheck={false} maxLength={64} />
      </Field>
      <div className="aop-g2 is-tight">
        <Field id={`aop-${kind}-size`} label={t("aops.dm.art.size")} error={err("size")}>
          <input id={`aop-${kind}-size`} className="atk-inp tnum" value={value.size} onChange={set("size")} inputMode="numeric" />
        </Field>
        {kind === "setup" ? (
          <Field id="aop-setup-version" label={t("aops.dm.art.version")} error={err("version")}>
            <input id="aop-setup-version" className="atk-inp tnum" value={value.version} onChange={set("version")} placeholder="4.0.0" />
          </Field>
        ) : null}
      </div>
    </fieldset>
  );
}

export function DesktopMigrationSkeleton() {
  return (
    <div className="aop-dm" aria-hidden="true">
      <section className="atk-glass aop-card">
        <Skel w="40%" h={16} />
        <Skel h={12} />
      </section>
      <div className="aop-kpis">
        {[0, 1, 2, 3].map((k) => (
          <section key={k} className="atk-glass aop-kpi">
            <Skel w="50%" h={12} />
            <Skel w="40%" h={26} />
          </section>
        ))}
      </div>
    </div>
  );
}

export default function DesktopMigrationPanel({ f, data, now, onChanged, notify }) {
  const { t, L } = f;
  const config = data?.config || null;
  const baseDraft = useMemo(() => draftOf(config), [config]);
  const [draft, setDraft] = useState(null);
  const cur = draft || baseDraft;
  const { patch, errors, changed } = useMemo(() => patchOf(config, cur), [config, cur]);
  const hasErrors = Object.keys(errors).length > 0;
  const [dlg, setDlg] = useState(null); // { kind: "save" | "kill" | "resume" | "add" | "remove", user? }
  const [addUser, setAddUser] = useState("");
  const [preview, setPreview] = useState({ user: "", build: "22631", busy: false, result: null, error: null });
  const state = migrationState(data);

  if (!config) return <DesktopMigrationSkeleton />;

  const summary = data.summary || {};
  const funnel = funnelRows(summary.funnel);
  const patchSet = (k) => (e) => setDraft({ ...cur, [k]: e.target.value });

  const fieldLabel = (k) => t(`aops.dm.field.${k}`);
  const show = (k, v) => {
    if (v == null) return t("aops.dash");
    if (k === "percent") return t("aops.pct", { n: f.n(v) });
    if (k === "retryFailed") return t(v ? "aops.on" : "aops.off");
    if (k === "migrator" || k === "setup") return v ? `${v.version ? `${v.version} · ` : ""}${String(v.sha256 || "").slice(0, 12)}` : t("aops.dm.art.none");
    return f.n(v);
  };
  const diffRows = changed.map((k) => ({ label: fieldLabel(k), from: show(k, config[k]), to: show(k, patch[k]) }));

  const done = async (promise, toastKey) => {
    await promise;
    setDlg(null);
    notify(t(toastKey));
    await onChanged();
  };

  const runPreview = async (e) => {
    e?.preventDefault?.();
    const user = preview.user.trim();
    if (!user) return;
    setPreview((p) => ({ ...p, busy: true, error: null }));
    try {
      const r = await opsApi.preview(user, Number(preview.build) || undefined);
      setPreview((p) => ({ ...p, busy: false, result: r }));
    } catch (err) {
      setPreview((p) => ({ ...p, busy: false, result: null, error: errorKey(err) }));
    }
  };

  const gate = summary.gate || {};
  const gateTone = (v) => (v === true ? "ok" : v === false ? "bad" : "mute");
  const gateText = (v) => t(v === true ? "aops.dm.gate.pass" : v === false ? "aops.dm.gate.fail" : "aops.dm.gate.wait");

  return (
    <div className="aop-dm" data-testid="aops-dm" data-state={state}>
      <section className={`atk-glass aop-banner is-${STATE_TONE[state]}`} data-testid="aops-dm-state">
        <span className={`aop-banner-ic is-${STATE_TONE[state]}`} aria-hidden="true">
          {state === "kill" ? <Pause size={18} /> : state === "live" ? <Play size={18} /> : state === "off" ? <Power size={18} /> : <AlertTriangle size={18} />}
        </span>
        <div className="aop-banner-t">
          <b>{t(`aops.dm.state.${state}`)}</b>
          <span>{t(`aops.dm.stateBody.${state}`)}</span>
        </div>
        {config.killSwitch ? (
          <button type="button" className="atk-btn is-pri" onClick={() => setDlg({ kind: "resume" })} data-testid="aops-dm-resume">
            <Play size={14} />
            {t("aops.dm.resume")}
          </button>
        ) : (
          <button type="button" className="atk-btn is-dan" onClick={() => setDlg({ kind: "kill" })} data-testid="aops-dm-kill">
            <Pause size={14} />
            {t("aops.dm.kill")}
          </button>
        )}
      </section>

      {!data.persisted || data.storage?.configTable === false ? (
        <p className="atk-warnbox is-flat" data-testid="aops-dm-memory">
          <AlertTriangle size={14} aria-hidden="true" />
          {t("aops.dm.memoryOnly")}
        </p>
      ) : null}

      <div className="aop-kpis is-4">
        <section className="atk-glass aop-kpi is-acc">
          <span className="aop-l">
            <Users size={13} aria-hidden="true" />
            {t("aops.dm.kpi.wave")}
          </span>
          <span className="aop-v tnum">{t("aops.pct", { n: f.n(config.percent) })}</span>
          <p className="aop-s">{t("aops.dm.kpi.waveSub", { n: f.n(config.allowlist.length) })}</p>
        </section>
        <section className={`atk-glass aop-kpi is-${gateTone(gate.successOk)}`}>
          <span className="aop-l">
            <CheckCircle size={13} aria-hidden="true" />
            {t("aops.dm.kpi.success")}
          </span>
          <span className="aop-v tnum">{summary.successRate != null ? t("aops.pct", { n: f.n(summary.successRate) }) : t("aops.dash")}</span>
          <p className="aop-s">{t("aops.dm.kpi.successSub", { gate: gateText(gate.successOk), n: f.n(gate.sample || 0) })}</p>
        </section>
        <section className={`atk-glass aop-kpi is-${gateTone(gate.rollbackOk)}`}>
          <span className="aop-l">
            <ShieldCheck size={13} aria-hidden="true" />
            {t("aops.dm.kpi.rollback")}
          </span>
          <span className="aop-v tnum">{summary.rollbackSuccessRate != null ? t("aops.pct", { n: f.n(summary.rollbackSuccessRate) }) : t("aops.dash")}</span>
          <p className="aop-s">{gateText(gate.rollbackOk)}</p>
        </section>
        <section className="atk-glass aop-kpi">
          <span className="aop-l">
            <Monitor size={13} aria-hidden="true" />
            {t("aops.dm.kpi.today")}
          </span>
          <span className="aop-v tnum">{f.n(summary.last24h?.done || 0)}</span>
          <p className="aop-s">{t("aops.dm.kpi.todaySub", { offered: f.n(summary.last24h?.offered || 0), median: L(durationLabel(summary.medianDoneMs)) })}</p>
        </section>
      </div>

      <div className="aop-g2 is-top">
        <section className="atk-glass aop-card" data-testid="aops-dm-rollout">
          <div className="aop-card-h">
            <h3>
              <WindowsLogo size={15} aria-hidden="true" />
              {t("aops.dm.rollout")}
            </h3>
            <span className={`aop-pill is-${data.signing?.configured ? "ok" : "warn"}`} title={data.signing?.keyId || undefined}>
              {t(data.signing?.configured ? "aops.dm.signed" : "aops.dm.unsignedShort")}
            </span>
          </div>
          <p className="aop-sub">{t("aops.dm.rolloutLead")}</p>
          <Field id="aop-percent" label={fieldLabel("percent")} hint={t("aops.dm.percentHint")} error={errors.percent ? t(`aops.err.${errors.percent}`) : null}>
            <div className="aop-range">
              <input
                type="range"
                min={LIMITS.percent[0]}
                max={LIMITS.percent[1]}
                step={0.5}
                value={Number(cur.percent) || 0}
                onChange={patchSet("percent")}
                aria-label={fieldLabel("percent")}
                data-testid="aops-dm-percent-range"
              />
              <input id="aop-percent" className="atk-inp tnum aop-num-inp" value={cur.percent} onChange={patchSet("percent")} inputMode="decimal" data-testid="aops-dm-percent" />
            </div>
          </Field>
          <div className="aop-g3">
            <Field id="aop-build" label={fieldLabel("minWinBuild")} hint={t("aops.dm.buildHint")} error={errors.minWinBuild ? t(`aops.err.${errors.minWinBuild}`) : null}>
              <input id="aop-build" className="atk-inp tnum" value={cur.minWinBuild} onChange={patchSet("minWinBuild")} inputMode="numeric" />
            </Field>
            <Field id="aop-health" label={fieldLabel("healthTimeoutSec")} hint={t("aops.dm.secHint")} error={errors.healthTimeoutSec ? t(`aops.err.${errors.healthTimeoutSec}`) : null}>
              <input id="aop-health" className="atk-inp tnum" value={cur.healthTimeoutSec} onChange={patchSet("healthTimeoutSec")} inputMode="numeric" />
            </Field>
            <Field id="aop-ttl" label={fieldLabel("planTtlSec")} hint={t("aops.dm.secHint")} error={errors.planTtlSec ? t(`aops.err.${errors.planTtlSec}`) : null}>
              <input id="aop-ttl" className="atk-inp tnum" value={cur.planTtlSec} onChange={patchSet("planTtlSec")} inputMode="numeric" />
            </Field>
          </div>
          <div className="aop-toggle-row">
            <div>
              <b>{fieldLabel("retryFailed")}</b>
              <span>{t("aops.dm.retryHint")}</span>
            </div>
            <Toggle checked={Boolean(cur.retryFailed)} onChange={(v) => setDraft({ ...cur, retryFailed: v })} label={fieldLabel("retryFailed")} testId="aops-dm-retry" />
          </div>
          <ArtifactFields f={f} kind="migrator" value={cur.migrator} onChange={(v) => setDraft({ ...cur, migrator: v })} errors={errors} />
          <ArtifactFields f={f} kind="setup" value={cur.setup} onChange={(v) => setDraft({ ...cur, setup: v })} errors={errors} />
          <div className="aop-actbar">
            <span className="aop-dim">{changed.length ? t("aops.dm.changed", { n: f.n(changed.length) }) : t("aops.dm.noChanges")}</span>
            <button type="button" className="atk-btn" onClick={() => setDraft(null)} disabled={!draft}>
              {t("aops.dm.reset")}
            </button>
            <button type="button" className="atk-btn is-pri" onClick={() => setDlg({ kind: "save" })} disabled={!changed.length || hasErrors} data-testid="aops-dm-save">
              <Save size={14} />
              {t("aops.dm.save")}
            </button>
          </div>
        </section>

        <div className="aop-side">
          <section className="atk-glass aop-card" data-testid="aops-dm-allowlist">
            <div className="aop-card-h">
              <h3>
                <Users size={15} aria-hidden="true" />
                {t("aops.dm.allow.title")}
              </h3>
              <span className="aop-dim tnum">{t("aops.dm.allow.count", { n: f.n(config.allowlist.length), max: f.n(200) })}</span>
            </div>
            <p className="aop-sub">{t("aops.dm.allow.lead")}</p>
            <form
              className="aop-inline"
              onSubmit={(e) => {
                e.preventDefault();
                if (addUser.trim()) setDlg({ kind: "add", user: addUser.trim() });
              }}
            >
              <label className="aop-sr" htmlFor="aop-allow-add">
                {t("aops.dm.allow.placeholder")}
              </label>
              <input id="aop-allow-add" className="atk-inp" value={addUser} onChange={(e) => setAddUser(e.target.value)} placeholder={t("aops.dm.allow.placeholder")} spellCheck={false} data-testid="aops-dm-allow-input" />
              <button type="submit" className="atk-btn" disabled={!addUser.trim()} data-testid="aops-dm-allow-add">
                <UserPlus size={14} />
                {t("aops.dm.allow.add")}
              </button>
            </form>
            {!data.allowlistUsers?.length ? (
              <p className="aop-empty">{t("aops.dm.allow.empty")}</p>
            ) : (
              <ul className="aop-people">
                {data.allowlistUsers.map((u) => (
                  <li key={u.id} data-testid="aops-dm-allow-row">
                    <span className="aop-av" aria-hidden="true">
                      {String(u.username || "?").slice(0, 1).toUpperCase()}
                    </span>
                    <div>
                      <b>{u.username ? `@${u.username}` : t("aops.dm.allow.unknown")}</b>
                      <code className="aop-code">{u.id}</code>
                    </div>
                    <button type="button" className="atk-btn is-sm is-ghost" onClick={() => setDlg({ kind: "remove", user: u.id, name: u.username })} aria-label={t("aops.dm.allow.remove", { name: u.username || u.id })}>
                      <Trash2 size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="atk-glass aop-card" data-testid="aops-dm-preview">
            <div className="aop-card-h">
              <h3>
                <Search size={15} aria-hidden="true" />
                {t("aops.dm.preview.title")}
              </h3>
            </div>
            <p className="aop-sub">{t("aops.dm.preview.lead")}</p>
            <form className="aop-inline" onSubmit={runPreview}>
              <label className="aop-sr" htmlFor="aop-prev-user">
                {t("aops.dm.allow.placeholder")}
              </label>
              <input id="aop-prev-user" className="atk-inp" value={preview.user} onChange={(e) => setPreview((p) => ({ ...p, user: e.target.value }))} placeholder={t("aops.dm.allow.placeholder")} spellCheck={false} data-testid="aops-dm-preview-user" />
              <label className="aop-sr" htmlFor="aop-prev-build">
                {t("aops.dm.preview.build")}
              </label>
              <input id="aop-prev-build" className="atk-inp tnum aop-build-inp" value={preview.build} onChange={(e) => setPreview((p) => ({ ...p, build: e.target.value }))} inputMode="numeric" title={t("aops.dm.preview.build")} />
              <button type="submit" className="atk-btn" disabled={!preview.user.trim() || preview.busy} data-testid="aops-dm-preview-run">
                {t("aops.dm.preview.run")}
              </button>
            </form>
            {preview.error ? <p className="atk-err">{t(preview.error)}</p> : null}
            {preview.result ? (
              <div className={`aop-decision is-${preview.result.decision?.action === "migrate" ? "ok" : "mute"}`} data-testid="aops-dm-preview-result">
                {preview.result.decision?.action === "migrate" ? <CheckCircle size={16} aria-hidden="true" /> : <XCircle size={16} aria-hidden="true" />}
                <div>
                  <b>
                    {t(preview.result.decision?.action === "migrate" ? "aops.dm.preview.migrate" : "aops.dm.preview.stay", { name: preview.result.user?.username || preview.result.user?.id })}
                  </b>
                  <span>{t(decisionKey(preview.result.decision?.reason))}</span>
                  <small className="tnum">{t("aops.dm.preview.bucket", { bucket: f.n(preview.result.bucket ?? 0), threshold: f.n(preview.result.threshold ?? 0) })}</small>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      </div>

      <div className="aop-g2 is-top">
        <section className="atk-glass aop-card" data-testid="aops-dm-funnel">
          <div className="aop-card-h">
            <h3>
              <Download size={15} aria-hidden="true" />
              {t("aops.dm.funnel.title")}
            </h3>
          </div>
          <ul className="aop-funnel">
            {funnel.map((row) => (
              <li key={row.key}>
                <span>{t(`aops.dm.funnel.${row.key}`)}</span>
                <span className="aop-bar" aria-hidden="true">
                  <i style={{ width: `${Math.min(100, row.pct)}%` }} />
                </span>
                <b className="tnum">{f.n(row.n)}</b>
              </li>
            ))}
          </ul>
          <div className="aop-g2 is-tight">
            <div>
              <h4 className="aop-h4">{t("aops.dm.codes")}</h4>
              {summary.topCodes?.length ? (
                <ul className="aop-chips">
                  {summary.topCodes.map((c) => (
                    <li key={c.key}>
                      <code className="aop-code">{c.key}</code>
                      <b className="tnum">{f.n(c.count)}</b>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="aop-empty is-ok">{t("aops.dm.noFailures")}</p>
              )}
            </div>
            <div>
              <h4 className="aop-h4">{t("aops.dm.steps")}</h4>
              {summary.failedSteps?.length ? (
                <ul className="aop-chips">
                  {summary.failedSteps.map((c) => (
                    <li key={c.key}>
                      <code className="aop-code">{c.key}</code>
                      <b className="tnum">{f.n(c.count)}</b>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="aop-empty is-ok">{t("aops.dm.noFailures")}</p>
              )}
            </div>
          </div>
        </section>

        <section className="atk-glass aop-card" data-testid="aops-dm-recent">
          <div className="aop-card-h">
            <h3>
              <Monitor size={15} aria-hidden="true" />
              {t("aops.dm.recent.title")}
            </h3>
            <span className="aop-dim">{t(`aops.dm.recent.source.${data.storage?.reports === "memory" ? "memory" : "db"}`)}</span>
          </div>
          {!data.recent?.length ? (
            <p className="aop-empty">{t("aops.dm.recent.empty")}</p>
          ) : (
            <div className="aop-table-wrap is-scroll">
              <table className="aop-table">
                <thead>
                  <tr>
                    <th scope="col">{t("aops.dm.recent.when")}</th>
                    <th scope="col">{t("aops.dm.recent.event")}</th>
                    <th scope="col" className="aop-hide-s">{t("aops.dm.recent.step")}</th>
                    <th scope="col" className="aop-hide-s">{t("aops.dm.recent.build")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((r, i) => {
                    const ek = eventKey(r.event);
                    return (
                      <tr key={`${r.at}-${i}`} data-testid="aops-dm-recent-row">
                        <td className="aop-mu" title={r.at ? f.dt(r.at) : undefined}>
                          {L(agoLabel(r.at, now))}
                        </td>
                        <td>
                          <span className={`aop-pill is-${eventTone(r.event)}`}>{ek ? t(ek) : r.event}</span>
                          {r.code ? <code className="aop-code aop-ml">{r.code}</code> : null}
                        </td>
                        <td className="aop-hide-s">{r.step ? <code className="aop-code">{r.step}</code> : <span className="aop-dim">{t("aops.dash")}</span>}</td>
                        <td className="aop-hide-s aop-mu tnum">{r.winBuild || t("aops.dash")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="aop-dim aop-legend">{t("aops.dm.recent.legend")}</p>
        </section>
      </div>

      <ReasonDialog
        open={dlg?.kind === "save"}
        onClose={() => setDlg(null)}
        icon={Save}
        title={t("aops.dm.dlg.saveTitle")}
        subtitle={t("aops.dm.dlg.saveSub")}
        confirmLabel={t("aops.dm.save")}
        rows={diffRows}
        note={patch.percent != null && patch.percent > Number(config.percent || 0) ? t("aops.dm.dlg.widenNote") : null}
        testId="aops-dlg-save"
        onConfirm={(reason) =>
          done(
            opsApi.saveMigration(patch, reason).then(() => setDraft(null)),
            "aops.toast.saved"
          )
        }
      />
      <ReasonDialog
        open={dlg?.kind === "kill"}
        onClose={() => setDlg(null)}
        icon={Pause}
        tone="red"
        danger
        title={t("aops.dm.dlg.killTitle")}
        subtitle={t("aops.dm.dlg.killSub")}
        confirmLabel={t("aops.dm.kill")}
        testId="aops-dlg-kill"
        onConfirm={(reason) => done(opsApi.killSwitch(true, reason), "aops.toast.killed")}
      />
      <ReasonDialog
        open={dlg?.kind === "resume"}
        onClose={() => setDlg(null)}
        icon={Play}
        title={t("aops.dm.dlg.resumeTitle")}
        subtitle={t("aops.dm.dlg.resumeSub", { pct: f.n(config.percent), n: f.n(config.allowlist.length) })}
        confirmLabel={t("aops.dm.resume")}
        testId="aops-dlg-resume"
        onConfirm={(reason) => done(opsApi.killSwitch(false, reason), "aops.toast.resumed")}
      />
      <ReasonDialog
        open={dlg?.kind === "add"}
        onClose={() => setDlg(null)}
        icon={UserPlus}
        title={t("aops.dm.dlg.addTitle")}
        subtitle={t("aops.dm.dlg.addSub", { name: dlg?.user || "" })}
        confirmLabel={t("aops.dm.allow.add")}
        testId="aops-dlg-add"
        onConfirm={(reason) =>
          done(
            opsApi.allowlist(dlg.user, "add", reason).then(() => setAddUser("")),
            "aops.toast.added"
          )
        }
      />
      <ReasonDialog
        open={dlg?.kind === "remove"}
        onClose={() => setDlg(null)}
        icon={Trash2}
        tone="red"
        danger
        title={t("aops.dm.dlg.removeTitle")}
        subtitle={t("aops.dm.dlg.removeSub", { name: dlg?.name ? `@${dlg.name}` : dlg?.user || "" })}
        confirmLabel={t("aops.dm.dlg.removeConfirm")}
        testId="aops-dlg-remove"
        onConfirm={(reason) => done(opsApi.allowlist(dlg.user, "remove", reason), "aops.toast.removed")}
      />
    </div>
  );
}
