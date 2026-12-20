// Small controls of Settings > Ses ve Görüntü (VoiceTab.jsx). Owner pick: draft A
// (docs/design/settings-v4/voice/draft-a.html). Class prefix s4v-.
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "../../ui/Icon.jsx";
import { meterSegments } from "../../../lib/voiceTabModel.js";
import { pttBindingFromKeyEvent, pttBindingFromMouseEvent, pttModifierOfCode, pttUnusableKeyReason, pttUnusableMouseReason } from "../../../lib/voiceProfile.js";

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

/**
 * Push-to-talk key recorder (Settings > Ses ve Görüntü > Bas-konuş tuşu). Click, then press
 * any key, combination or the middle / side mouse buttons; a modifier pressed and let go on
 * its own binds that modifier key. Esc, a left click elsewhere or leaving the window cancels.
 * Listens in the capture phase and swallows what it records, so the app's push-to-talk
 * handler (App.jsx) and the side buttons' back / forward navigation never see it.
 * A key the browser cannot name (no physical code: some Fn / vendor keys) and a left / right
 * click on the box say why instead of doing nothing (`messages.unknown`, `messages.click`).
 * Only the pressed key's code is read; nothing is kept or sent anywhere.
 */
export function S4vKeyRecorder({ value, onChange, caps, label, prompt, testId, messages = {} }) {
  const [recording, setRecording] = useState(false);
  const [notice, setNotice] = useState("");
  const btnRef = useRef(null);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;

  useEffect(() => {
    if (!recording) return undefined;
    let pendingModifier = "";
    const swallow = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    // After a key or button is recorded, its own release is eaten too (no stray PTT "up",
    // no browser back / forward on a side button).
    const eatRelease = (binding) => {
      const mouse = binding.startsWith("Mouse");
      const type = mouse ? "mouseup" : "keyup";
      const code = binding.split("+").pop();
      let timer = 0;
      const done = () => {
        clearTimeout(timer);
        window.removeEventListener(type, onUp, true);
      };
      const onUp = (e) => {
        if (mouse ? pttBindingFromMouseEvent(e) !== code : e.code !== code) return;
        swallow(e);
        done();
        if (!mouse) return;
        // The side buttons' back / forward runs on release; auxclick follows mouseup.
        const onAux = (ev) => ev.preventDefault();
        window.addEventListener("auxclick", onAux, true);
        setTimeout(() => window.removeEventListener("auxclick", onAux, true), 500);
      };
      window.addEventListener(type, onUp, true);
      timer = setTimeout(done, 3000);
    };
    const finish = (binding, released = false) => {
      setRecording(false);
      setNotice("");
      if (!binding) return;
      if (!released) eatRelease(binding);
      if (binding !== value) changeRef.current?.(binding);
    };
    const onKeyDown = (e) => {
      swallow(e);
      if (e.repeat) return;
      const why = pttUnusableKeyReason(e);
      if (why === "cancel") {
        setRecording(false);
        setNotice("");
        return;
      }
      if (pttModifierOfCode(e.code)) {
        pendingModifier = e.code;
        return;
      }
      pendingModifier = "";
      if (why) {
        setNotice("unknown"); // keep recording: the next key may work
        return;
      }
      const binding = pttBindingFromKeyEvent(e);
      if (binding) finish(binding);
    };
    const onKeyUp = (e) => {
      swallow(e);
      if (pendingModifier && e.code === pendingModifier) finish(pttBindingFromKeyEvent(e), true);
    };
    const onMouseDown = (e) => {
      const binding = pttBindingFromMouseEvent(e);
      if (binding) {
        swallow(e);
        finish(binding);
        return;
      }
      const onBox = Boolean(btnRef.current?.contains(e.target));
      // Right click on the box: say it cannot be bound and keep recording.
      if (onBox && pttUnusableMouseReason(e) && e.button === 2) {
        swallow(e);
        setNotice("click");
        return;
      }
      if (e.button === 0 && !onBox) setRecording(false);
    };
    const onContextMenu = (e) => {
      if (btnRef.current?.contains(e.target)) e.preventDefault();
    };
    const onBlur = () => setRecording(false);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("contextmenu", onContextMenu, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("contextmenu", onContextMenu, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [recording, value]);

  // A message from the last attempt stays until the next recording starts.
  const start = () => {
    setNotice("");
    setRecording((r) => !r);
  };
  const noticeText = notice ? messages[notice] || "" : "";

  return (
    <span className="s4v-rec-wrap">
      <button
        ref={btnRef}
        type="button"
        className={`s4v-sel s4v-rec${recording ? " is-recording" : ""}`}
        onClick={start}
        aria-label={label}
        aria-pressed={recording}
        data-testid={testId}
        data-binding={value}
      >
        <span className="s4v-sel-v" aria-live="polite">
          {recording ? <span className="s4v-rec-prompt">{prompt}</span> : <S4vKeyCaps caps={caps} />}
        </span>
      </button>
      <span className="s4v-rec-note" role="status" aria-live="polite" data-testid={testId ? `${testId}-note` : undefined}>
        {noticeText}
      </span>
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
