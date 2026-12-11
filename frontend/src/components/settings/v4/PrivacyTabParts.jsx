/**
 * Ayarlar › Gizlilik (Settings v4, draft B): small shared pieces of the tab.
 * Switches always sit vertically centred on the right of their row and never wrap
 * under the label (the row is a grid: icon | text | control).
 */
import { useRef } from "react";
import { useSegmentGlide } from "../../../hooks/useSegmentGlide";

/** iOS-style switch; `label` names it for assistive tech. */
export function S4gSwitch({ on, onChange, label, disabled = false, busy = false, testId }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(on)}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled}
      data-testid={testId}
      className={`s4g-tg${on ? " is-on" : ""}`}
      onClick={() => {
        if (!disabled) onChange?.(!on);
      }}
    >
      <span className="s4g-tg-knob" aria-hidden="true" />
    </button>
  );
}

/** One settings row: icon tile, title + description, control on the right. */
export function S4gRow({ icon: Icon, title, desc, children, testId, className = "", titleId }) {
  return (
    <div className={`s4g-row ${className}`.trim()} data-testid={testId}>
      {Icon ? (
        <span className="s4g-ri" aria-hidden="true">
          <Icon size={16} />
        </span>
      ) : null}
      <div className="s4g-rl">
        <b id={titleId}>{title}</b>
        {desc ? <small>{desc}</small> : null}
      </div>
      {children ? <div className="s4g-ctl">{children}</div> : null}
    </div>
  );
}

/** Segmented control (single choice, radio semantics). */
export function S4gSeg({ value, options, onChange, label, className = "", testId }) {
  const ref = useRef(null);
  useSegmentGlide(ref, value);
  const move = (e, index) => {
    const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
    if (!enabled.length) return;
    let at = enabled.indexOf(index);
    if (e.key === "ArrowRight" || e.key === "ArrowDown") at = (at + 1) % enabled.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") at = (at - 1 + enabled.length) % enabled.length;
    else return;
    e.preventDefault();
    const next = options[enabled[at]];
    onChange?.(next.value);
    const btn = e.currentTarget.parentElement?.querySelectorAll("button")[enabled[at]];
    btn?.focus();
  };
  return (
    <div ref={ref} className={`s4g-seg ${className}`.trim()} role="radiogroup" aria-label={label} data-testid={testId}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            disabled={o.disabled}
            title={o.title}
            className={on ? "is-on" : ""}
            data-value={o.value}
            onClick={() => {
              if (!o.disabled && !on) onChange?.(o.value);
            }}
            onKeyDown={(e) => move(e, i)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Section label with the hairline after it ("AKTİVİTE DURUMU ———"). */
export function S4gSectionLabel({ id, children }) {
  return (
    <h4 className="s4g-sl" id={id}>
      <span>{children}</span>
      <span className="s4g-sl-ln" aria-hidden="true" />
    </h4>
  );
}
