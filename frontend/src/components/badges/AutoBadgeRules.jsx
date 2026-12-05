// Yönetici Paneli → Özel Rozetler → Otomatik rozetler (lib/autoBadges on the server): one row per
// rule with its switch (every rule starts off), the dry-run numbers (would get / holding /
// taken back) and "Çalıştır". The rules themselves live in code; this block only turns them on,
// shows the counts and runs one now. Changes are audited server-side.
import { useCallback, useEffect, useState } from "react";
import { Zap, RefreshCw } from "../ui/Icon.jsx";
import { SpecialBadgeIcon } from "./specialBadgeArt.jsx";
import { useBadgeCopy } from "./SpecialBadge.jsx";
import { showBadgeToast } from "./BadgeToast.jsx";
import { adminAutoBadgeRules, adminRunAutoBadgeRule, adminSetAutoBadgeRule } from "../../api/specialBadges";
import { formatDate, formatTime } from "../../i18n/format";

function trtWhen(iso, locale) {
  const d = new Date(iso || "");
  if (Number.isNaN(d.getTime())) return "";
  const day = formatDate(d, locale, { day: "2-digit", month: "short", timeZone: "Europe/Istanbul" });
  const time = formatTime(d, locale, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Istanbul" });
  return `${day} ${time}`;
}

const codeOf = (err) => String(err?.serverText || err?.message || "");

function Switch({ on, label, disabled, onChange }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`mt-tg${on ? " on" : ""}`} onClick={() => onChange(!on)} />;
}

export default function AutoBadgeRules({ onChanged }) {
  const { t, locale, name, desc, num } = useBadgeCopy();
  const [data, setData] = useState(null);
  const [counted, setCounted] = useState(false);
  const [busy, setBusy] = useState(null);

  // Switches first (instant), then the dry-run counts (one shared read on the server, cached 5 min).
  const load = useCallback(({ fresh = false } = {}) => {
    setCounted(false);
    adminAutoBadgeRules().then(setData).catch(() => setData({ ready: false, rules: [], skipped: [] }));
    adminAutoBadgeRules({ counts: true, fresh }).then(setData).catch(() => {}).finally(() => setCounted(true));
  }, []);
  useEffect(() => { load(); }, [load]);

  const toggle = async (rule, enabled) => {
    if (busy) return;
    setBusy(rule.id);
    try {
      await adminSetAutoBadgeRule(rule.id, enabled);
      showBadgeToast({ id: rule.id, text: t(enabled ? "badges.autoOnOk" : "badges.autoOffOk", { name: name(rule.id) }) });
      setData((d) => (d ? { ...d, rules: d.rules.map((r) => (r.id === rule.id ? { ...r, enabled } : r)) } : d));
    } catch (err) {
      showBadgeToast({ text: t(codeOf(err) === "not_ready" ? "badges.autoNotReady" : "badges.err_generic"), tone: "err" });
    } finally {
      setBusy(null);
    }
  };

  const run = async (rule) => {
    if (busy) return;
    setBusy(rule.id);
    try {
      const r = await adminRunAutoBadgeRule(rule.id);
      const vars = { name: name(rule.id), n: num(r?.granted || 0), left: num(r?.remaining || 0) };
      showBadgeToast({ id: rule.id, text: t(r?.remaining > 0 ? "badges.autoRanMore" : "badges.autoRanOk", vars) });
      load({ fresh: true });
      onChanged?.();
    } catch (err) {
      const code = codeOf(err);
      const key = code === "rule_disabled" ? "badges.autoErrDisabled" : code === "not_ready" ? "badges.autoNotReady" : "badges.err_generic";
      showBadgeToast({ text: t(key), tone: "err" });
    } finally {
      setBusy(null);
    }
  };

  const rules = data?.rules || [];
  const count = (v) => (v == null ? (counted ? "–" : t("badges.autoCounting")) : num(v));
  return (
    <div className="mt-card sb-auto">
      <h3>
        <Zap size={16} /> {t("badges.autoTitle")}<span className="sub">{t("badges.autoSub")}</span>
        <button type="button" className="mt-btn ghost sm sb-auto-refresh" onClick={() => load({ fresh: true })} disabled={!counted}>
          <RefreshCw size={13} /> {t("badges.autoRefresh")}
        </button>
      </h3>
      {data && data.ready === false ? <p className="mt-muted sb-auto-warn">{t("badges.autoNotReady")}</p> : null}
      <div className="sb-auto-table" role="table" aria-label={t("badges.autoTitle")}>
        <div className="sb-auto-row sb-auto-head" role="row">
          <span role="columnheader">{t("badges.autoColBadge")}</span>
          <span role="columnheader">{t("badges.autoColRule")}</span>
          <span role="columnheader" className="num">{t("badges.autoColEligible")}</span>
          <span role="columnheader" className="num">{t("badges.autoColHolding")}</span>
          <span role="columnheader">{t("badges.autoColOn")}</span>
          <span role="columnheader" aria-hidden="true" />
        </div>
        {rules.map((rule) => (
          <div className={`sb-auto-row${rule.enabled ? " is-on" : ""}`} role="row" key={rule.id}>
            <span role="cell" className="sb-auto-badge"><SpecialBadgeIcon id={rule.id} size={30} /><b>{name(rule.id)}</b></span>
            <span role="cell" className="sb-auto-rule">
              <span>{desc(rule.id)}</span>
              <span className="mt-muted">
                {rule.lastRunAt ? t("badges.autoLast", { when: trtWhen(rule.lastRunAt, locale), n: num(rule.lastGranted) }) : t("badges.autoNever")}
                {rule.revoked ? ` · ${t("badges.autoRevoked", { n: num(rule.revoked) })}` : ""}
              </span>
            </span>
            <span role="cell" className="num tnum">{count(rule.eligible)}</span>
            <span role="cell" className="num tnum">{count(rule.holding)}</span>
            <span role="cell"><Switch on={rule.enabled} disabled={!data?.ready || busy === rule.id} label={t("badges.autoToggleAria", { name: name(rule.id) })} onChange={(v) => toggle(rule, v)} /></span>
            <span role="cell">
              <button type="button" className="mt-btn sm" disabled={!rule.enabled || busy === rule.id} aria-label={t("badges.autoRunAria", { name: name(rule.id) })} onClick={() => run(rule)}>
                {t("badges.autoRun")}
              </button>
            </span>
          </div>
        ))}
      </div>
      {data?.skipped?.length ? (
        <div className="sb-auto-skipped">
          <h4>{t("badges.autoSkippedTitle")}</h4>
          <ul>
            {data.skipped.map((s) => (
              <li key={s.id}><SpecialBadgeIcon id={s.id} size={20} /><b>{name(s.id)}</b><span className="mt-muted">{t(`badges.autoSkip_${s.why}`)}</span></li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
