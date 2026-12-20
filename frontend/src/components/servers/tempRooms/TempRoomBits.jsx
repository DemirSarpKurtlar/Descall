/**
 * Small shared pieces of the temporary voice rooms (draft A): the "+" tile of a creator, the
 * gold crown after the owner, the "3/5" count, the stepper, the segmented control, the switch.
 */
import { Crown, Minus, Plus } from "../../ui/Icon.jsx";
import { useT } from "../../../context/LocaleContext";
import { clampLimit } from "../../../lib/tempVoiceRooms.js";

export function CreatorTile({ size = 19 }) {
  return (
    <span className="tvr-tile" style={{ width: size, height: size }} aria-hidden="true">
      <Plus size={Math.round(size * 0.7)} weight="bold" />
    </span>
  );
}

export function OwnerCrown({ size = 14, label = "" }) {
  return (
    <span className="tvr-crown" title={label || undefined} role={label ? "img" : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : "true"}>
      <Crown size={size} weight="fill" />
    </span>
  );
}

export function RoomCount({ count, limit }) {
  return (
    <span className="tvr-count">
      {count}
      {limit > 0 ? <span className="tvr-dim">{`/${limit}`}</span> : null}
    </span>
  );
}

export function LimitStepper({ value, onChange, disabled = false, compact = false, unlimitedLabel = "" }) {
  const t = useT();
  const v = clampLimit(value);
  return (
    <div className={`tvr-stepper${compact ? " is-compact" : ""}`} role="group" aria-label={t("tvr.set.limitShort")}>
      <button type="button" aria-label={t("tvr.set.limitDown")} disabled={disabled || v <= 0} onClick={() => onChange?.(clampLimit(v - 1))}>
        <Minus size={16} weight="bold" />
      </button>
      <b aria-live="polite">{v > 0 ? v : unlimitedLabel || "0"}</b>
      <button type="button" aria-label={t("tvr.set.limitUp")} disabled={disabled || v >= 99} onClick={() => onChange?.(clampLimit(v + 1))}>
        <Plus size={16} weight="bold" />
      </button>
    </div>
  );
}

export function Seg({ options, value, onChange, disabled = false, label }) {
  return (
    <div className="tvr-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={value === o.value ? "is-on" : ""}
          disabled={disabled}
          onClick={() => onChange?.(o.value)}
        >
          {o.icon || null}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      className={`tvr-tgl${checked ? " is-on" : ""}`}
      onClick={(e) => {
        e.stopPropagation();
        onChange?.(!checked);
      }}
    />
  );
}
