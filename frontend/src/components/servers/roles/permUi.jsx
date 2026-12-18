/* Shared bits of the roles v2 screens: switch, highlighted text, group heading, permission
   name / description block (role editor and channel overrides modal). */
import { highlightParts, NEW_KEYS, RISK_KEYS, permDesc, permName } from "../../../lib/permissionCatalog";
import * as Icons from "../../ui/Icon.jsx";

export function GroupIcon({ name, size = 14 }) {
  const C = Icons[name] || Icons.Info;
  return <C size={size} aria-hidden="true" />;
}

export function Hl({ text, query }) {
  const parts = highlightParts(text, query);
  if (parts.length === 1 && !parts[0].hit) return text;
  return parts.map((p, i) => (p.hit ? <mark key={i} className="rv2-hl">{p.s}</mark> : <span key={i}>{p.s}</span>));
}

/** Toggle switch (button role="switch"); `danger` = the red Yönetici one. */
export function Switch({ on, onChange, disabled, danger, label, testId }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(on)}
      aria-label={label}
      className={`rv2-sw${on ? " is-on" : ""}${danger ? " is-danger" : ""}`}
      disabled={disabled}
      onClick={() => onChange?.(!on)}
      data-testid={testId}
    >
      <span className="rv2-sw-knob" />
    </button>
  );
}

export function GroupHead({ t, group, count, total, showCount = true }) {
  return (
    <div className={`rv2-gh${group.id === "advanced" ? " is-advanced" : ""}`} role="heading" aria-level={4}>
      <GroupIcon name={group.icon} />
      <span>{t(`rperm.g.${group.id}`)}</span>
      {showCount && total ? <span className="rv2-gh-cnt">{t("rperm.ui.groupCount", { on: count, n: total })}</span> : null}
    </div>
  );
}

/** Name (+ shield, Yeni, Değişti) and description of one permission. */
export function PermText({ t, k, query, changed, children }) {
  const name = permName(t, k);
  const desc = permDesc(t, k);
  return (
    <div className="rv2-p-tx">
      <b className="rv2-p-name">
        <span><Hl text={name} query={query} /></span>
        {RISK_KEYS.has(k) ? (
          <span className="rv2-risk" role="img" title={t("rperm.ui.risk")} aria-label={t("rperm.ui.risk")}>
            <Icons.ShieldWarning size={15} weight="fill" />
          </span>
        ) : null}
        {NEW_KEYS.has(k) ? <span className="rv2-tag is-new">{t("rperm.ui.isNew")}</span> : null}
        {changed ? <span className="rv2-tag is-changed">{t("rperm.ui.changed")}</span> : null}
      </b>
      {desc ? <small className="rv2-p-desc"><Hl text={desc} query={query} /></small> : null}
      {children}
    </div>
  );
}
