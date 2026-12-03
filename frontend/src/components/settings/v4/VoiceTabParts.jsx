// Small controls of Settings > Ses ve Görüntü (VoiceTab.jsx). Owner pick: draft A
// (docs/design/settings-v4/voice/draft-a.html). Class prefix s4v-.
import { useId } from "react";
import { ChevronDown } from "../../ui/Icon.jsx";
import { meterSegments } from "../../../lib/voiceTabModel.js";

/** Coloured / soft icon square of a row or a tile. */
export function S4vTile({ icon: IconC, tone = "soft", size = 17 }) {
  return (
    <span className={`s4v-tile s4v-t-${tone}`} aria-hidden="true">
      {IconC ? <IconC size={size} /> : null}
    </span>
  );
}

/** On / off switch, always vertically centred on the right of its row. */
export function S4vSwitch({ checked, onChange, label, disabled = false, testId }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked ? "true" : "false"}
      aria-label={label}
      disabled={disabled}
      className={`s4v-sw${checked ? " is-on" : ""}`}
      data-testid={testId}
      onClick={() => onChange?.(!checked)}
    />
  );
}

/** Icon + title + description + control; the control never wraps under the text. */
export function S4vRow({ icon, tone = "soft", title, desc, children, className = "", id }) {
  return (
    <div className={`s4v-row${className ? ` ${className}` : ""}`} id={id}>
      {icon ? <S4vTile icon={icon} tone={tone} /> : null}
      <span className="s4v-lab">
        <b>{title}</b>
        {desc ? <small>{desc}</small> : null}
      </span>
      <span className="s4v-row-ctl">{children}</span>
    </div>
  );
}

/** Slider with its own track and thumb (never a bare range in a text-field style). */
export function S4vRange({ value, min = 0, max = 100, step = 1, onChange, label, valueText, disabled = false, testId }) {
  const pct = max > min ? ((Number(value) - min) / (max - min)) * 100 : 0;
  return (
    <span className={`s4v-rng${disabled ? " is-disabled" : ""}`}>
      <input
        type="range"
        className="s4v-range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={valueText}
        data-testid={testId}
        style={{ "--p": `${Math.max(0, Math.min(100, pct))}%` }}
        onChange={(e) => onChange?.(Number(e.target.value))}
      />
      <span className="s4v-rng-v" aria-hidden="true">{valueText}</span>
    </span>
  );
}

/**
 * Device picker drawn like the draft (icon, name, chevron) over a real <select>, so
 * the system list, keyboard and screen readers keep working on every platform.
 */
export function S4vSelect({ icon: IconC, value, onChange, options, label, display, testId, children }) {
  const id = useId();
  return (
    <span className="s4v-sel">
      {IconC ? <IconC size={17} className="s4v-sel-lead" aria-hidden="true" /> : null}
      <span className="s4v-sel-v" aria-hidden="true">{children || display}</span>
      <ChevronDown size={16} className="s4v-sel-chev" aria-hidden="true" />
      <select
        id={id}
        className="s4v-sel-native"
        value={value}
        aria-label={label}
        data-testid={testId}
        onChange={(e) => onChange?.(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value || "default"} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </span>
  );
}

/** Segmented level meter with the "you are speaking" line. */
export function S4vMeter({ fraction, threshold = null, count, label, small = false, valueNow }) {
  const segs = meterSegments(fraction, count);
  return (
    <div
      className={`s4v-lvl${small ? " is-small" : ""}`}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={valueNow ?? Math.round((Number(fraction) || 0) * 100)}
    >
      {segs.map((s, i) => (
        <span key={i} className={s} />
      ))}
      {threshold != null ? <i className="s4v-thr" style={{ left: `${Math.max(0, Math.min(100, threshold * 100))}%` }} aria-hidden="true" /> : null}
    </div>
  );
}

export function S4vChip({ tone = "", live = false, children, icon: IconC }) {
  return (
    <span className={`s4v-chip${tone ? ` is-${tone}` : ""}${live ? " is-live" : ""}`}>
      {IconC ? <IconC size={13} aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export function S4vKeyCaps({ caps }) {
  return (
    <span className="s4v-kc" aria-hidden="true">
      {caps.map((c, i) => (
        <span key={`${c}-${i}`} className="s4v-kc-i">
          {i ? <span className="s4v-kc-plus">+</span> : null}
          <kbd>{c}</kbd>
        </span>
      ))}
    </span>
  );
}

/** One card of the page (title row + body). */
export function S4vCard({ title, action, children, className = "", id, testId, labelledBy }) {
  const hid = useId();
  return (
    <section className={`s4v-card${className ? ` ${className}` : ""}`} id={id} data-testid={testId} aria-labelledby={labelledBy || hid}>
      <div className="s4v-ch">
        <h4 id={labelledBy || hid}>{title}</h4>
        {action}
      </div>
      {children}
    </section>
  );
}
