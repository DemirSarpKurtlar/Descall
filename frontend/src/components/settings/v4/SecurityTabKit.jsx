/**
 * Ayarlar v4 Hesabım + Güvenlik: the small pieces both tabs draw with (draft A kit):
 * card, row, tile, pill, switch (always centred on the right of its row), segmented
 * control, score ring. Styles: styles/settings-v4-security.css (s4s-).
 */
import { useId } from "react";

export function Card({ title, sub, icon: Icon, tone, action, className = "", children, labelledBy, testId }) {
  const id = useId();
  const hid = labelledBy || `${id}-h`;
  return (
    <section className={`s4s-card ${className}`.trim()} aria-labelledby={title ? hid : undefined} data-testid={testId}>
      {title ? (
        <div className="s4s-card-h">
          {Icon ? (
            <span className={`s4s-hi s4s-c-${tone || "brand"}`} aria-hidden="true">
              <Icon size={17} />
            </span>
          ) : null}
          <div className="s4s-hx">
            <h3 id={hid}>{title}</h3>
            {sub ? <small>{sub}</small> : null}
          </div>
          {action}
        </div>
      ) : null}
      <div className="s4s-card-b">{children}</div>
    </section>
  );
}

export function Row({ icon: Icon, iconTone = "soft", iconNode, title, sub, children, className = "", testId }) {
  return (
    <div className={`s4s-row ${className}`.trim()} data-testid={testId}>
      {iconNode || (Icon ? (
        <span className={`s4s-ri s4s-t-${iconTone}`} aria-hidden="true">
          <Icon size={16} />
        </span>
      ) : null)}
      <div className="s4s-rl">
        {title ? <b>{title}</b> : null}
        {sub ? <small>{sub}</small> : null}
      </div>
      {children ? <div className="s4s-acts">{children}</div> : null}
    </div>
  );
}

export function Pill({ tone = "mut", icon: Icon, children, title }) {
  return (
    <span className={`s4s-pill s4s-pill-${tone}`} title={title}>
      {Icon ? <Icon size={12} aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export function Btn({ kind = "sec", size = "sm", icon: Icon, children, className = "", ...rest }) {
  return (
    <button type="button" className={`s4s-btn s4s-btn-${kind} s4s-btn-${size} ${className}`.trim()} {...rest}>
      {Icon ? <Icon size={size === "sm" ? 14 : 15} aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

/** role=switch; vertically centred on the right of its row, never wraps under the label. */
export function Switch({ checked, onChange, label, disabled, testId }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      className={`s4s-sw${checked ? " is-on" : ""}`}
      onClick={() => !disabled && onChange?.(!checked)}
      data-testid={testId}
    />
  );
}

export function Seg({ value, options, onChange, label, disabled, testId }) {
  return (
    <div className="s4s-seg" role="radiogroup" aria-label={label} data-testid={testId}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? "is-on" : ""}
          disabled={disabled}
          onClick={() => onChange?.(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Score ring: `value` of `max` (3/4 or 86/100). */
export function Ring({ value, max, size = 64, stroke = 6, children, label, className = "" }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const share = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div className={`s4s-ring ${className}`.trim()} style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <defs>
          <linearGradient id={`s4s-ring-g-${size}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#8fa6ff" />
            <stop offset="100%" stopColor="#587af5" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" className="s4s-ring-track" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#s4s-ring-g-${size})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${c * share} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="s4s-ring-in">{children}</div>
    </div>
  );
}

export function Note({ icon: Icon, children, tone = "", role }) {
  return (
    <p className={`s4s-note ${tone ? `s4s-note-${tone}` : ""}`.trim()} role={role}>
      {Icon ? <Icon size={14} aria-hidden="true" /> : null}
      <span>{children}</span>
    </p>
  );
}
