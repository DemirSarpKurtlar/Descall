/**
 * Story editor, draft A "Sağ ray": the right card of the desktop editor (and the pieces the
 * phone's full-screen modes reuse): Hızlı başla, Yazı, Çıkartmalar (+ each sticker's own
 * settings), Çizim, Filtre, Kırp, Paylaşmadan önce. Pure presentation; StoryComposer owns the state.
 */
import { useMemo, useRef, useState } from "react";
import Avatar from "../../ui/Avatar.jsx";
import { SpecialBadgeIcon } from "../../badges/specialBadgeArt.jsx";
import { StreakFlame } from "../../streaks/StreakIcons.jsx";
import {
  ALIGNS, BRUSHES, BRUSH_SIZE, DECOS, FILTER_KEYS, FONTS, PALETTE, SLIDER_ICONS, STICKER_CATS, STYLED_KINDS, TEXT_BACKS,
  TEXT_MAX, WORD_COLORS, filterCss,
} from "../../../lib/stories/layers.js";
import { TEXT_BGS } from "../../../lib/stories/viewerModel.js";
import { EdIcon } from "./editorIcons.jsx";
import { keyCaps } from "../../../lib/shortcuts.js";

const nameOf = (u) => String(u?.displayName || u?.display_name || u?.username || "").trim();
const low = (s) => String(s || "").toLocaleLowerCase("tr");

export function Head({ title, right = null }) {
  return (
    <div className="ste-pn-h">
      <span>{title}</span>
      {right ? <small>{right}</small> : null}
    </div>
  );
}
export const Sub = ({ children, right = null }) => (
  <div className="ste-oh">
    <span>{children}</span>
    {right != null ? <small>{right}</small> : null}
  </div>
);
export const Note = ({ children }) => (
  <p className="ste-note">
    <EdIcon name="Info" size={14} />
    <span>{children}</span>
  </p>
);

/** Segmented control (Yok / Dolu / Yarı saydam, Renkli / Beyaz / Koyu, ...). */
export function Seg({ items, value, onPick, label, full = true, testid }) {
  return (
    <div className={`ste-seg${full ? " full" : ""}`} role="radiogroup" aria-label={label} data-testid={testid}>
      {items.map((it) => (
        <button key={it.key} type="button" role="radio" aria-checked={value === it.key} className={value === it.key ? "on" : ""} onClick={() => onPick(it.key)} aria-label={it.aria || undefined} title={it.aria || undefined}>
          {it.icon ? <EdIcon name={it.icon} size={16} /> : null}
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** Palette: eyedropper + the 9 draft colours (or `colors`). */
export function Palette({ value, onPick, onEye, eyeOn = false, colors = PALETTE, t, label, ov = false }) {
  const cur = String(value || "").toUpperCase();
  return (
    <div className={`ste-pal${ov ? " ov" : ""}`} role="radiogroup" aria-label={label || t("stoe.color")}>
      {onEye ? (
        <button type="button" className={`ste-eye${eyeOn ? " on" : ""}`} onClick={onEye} aria-pressed={eyeOn} aria-label={t("stoe.eyedropper")} title={t("stoe.eyedropper")} data-testid="ste-eyedropper">
          <EdIcon name="Eyedropper" size={16} weight={eyeOn ? "fill" : "regular"} />
        </button>
      ) : null}
      {colors.map((c, i) => (
        <button key={c} type="button" role="radio" aria-checked={cur === c.toUpperCase()} aria-label={`${t("stoe.color")} ${i + 1}`} className={`ste-sw${cur === c.toUpperCase() ? " on" : ""}`} style={{ background: c }} onClick={() => onPick(c)} />
      ))}
      {cur && !colors.some((c) => c.toUpperCase() === cur) ? <span className="ste-sw on picked" style={{ background: cur }} role="img" aria-label={t("stoe.pickedColor")} /> : null}
    </div>
  );
}

/** Horizontal slider with label + value; live while it moves, one undo step when let go. */
export function Slider({ label, value, min, max, step = 1, onLive, onCommit, fmt = (v) => String(v), mid = false, testid }) {
  const pct = ((value - min) / (max - min || 1)) * 100;
  const midPct = ((0 - min) / (max - min || 1)) * 100;
  const fill = mid ? (pct >= midPct ? { left: `${midPct}%`, width: `${pct - midPct}%` } : { left: `${pct}%`, width: `${midPct - pct}%` }) : { width: `${pct}%` };
  return (
    <label className={`ste-sld${mid ? " mid" : ""}`}>
      {label ? <b>{label}</b> : null}
      <span className="ste-sld-tr">
        <i style={fill} />
        <input
          type="range"
          className="ste-range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onLive(Number(e.target.value))}
          onPointerUp={() => onCommit?.()}
          onKeyUp={() => onCommit?.()}
          onBlur={() => onCommit?.()}
          aria-label={label || undefined}
          data-testid={testid}
        />
      </span>
      <em>{fmt(value)}</em>
    </label>
  );
}

/** Vertical size slider at the left of the canvas (Aa, bubble with the size). */
export function VSlider({ value, min, max, onLive, onCommit, label, style, className = "" }) {
  const pct = 100 - ((value - min) / (max - min || 1)) * 100;
  return (
    <div className={`ste-vsl ${className}`} style={style}>
      <EdIcon name="TextAa" size={16} />
      <div className="ste-vsl-tk">
        <u style={{ top: `${pct}%` }} />
        <span className="ste-vsl-bub" style={{ top: `calc(${pct}% - 11px)` }}>{Math.round(value * 4)}</span>
        <input
          type="range"
          className="ste-range v"
          min={min}
          max={max}
          step="0.1"
          value={value}
          onChange={(e) => onLive(Number(e.target.value))}
          onPointerUp={() => onCommit?.()}
          onKeyUp={() => onCommit?.()}
          onBlur={() => onCommit?.()}
          aria-label={label}
          aria-orientation="vertical"
          data-testid="ste-size"
        />
      </div>
    </div>
  );
}

// ---- Hızlı başla ---------------------------------------------------------------------------------

const QUICK = [
  ["text", "TextAa", "linear-gradient(160deg, #5B3FD9 0%, #587AF5 55%, #2FB8D9 100%)"],
  ["streak", "Fire", "linear-gradient(135deg, #d94a2b, #a3163a)"],
  ["badge", "Medal", "linear-gradient(135deg, #c98a1b, #7a4f0c)"],
  ["now", "MusicNotes", "linear-gradient(135deg, #6a33c4, #c0397f)"],
  ["voice", "Microphone", "linear-gradient(135deg, #25a85a, #1a6e44)"],
];

export function QuickStart({ onPick, subs, t }) {
  return (
    <>
      <Head title={t("stoe.quick.title")} />
      <div className="ste-quick">
        {QUICK.map(([k, icon, bg]) => (
          <button key={k} type="button" className="ste-chk" onClick={() => onPick(k)} data-testid={`ste-quick-${k}`}>
            <span className="ste-chk-ic" style={{ background: bg }}><EdIcon name={icon} size={20} weight="fill" /></span>
            <span className="ste-chk-t">
              <b>{t(`stoe.quick.${k}`)}</b>
              <span>{subs?.[k] || t(`stoe.quick.${k}Sub`)}</span>
            </span>
            <EdIcon name="CaretRight" size={16} />
          </button>
        ))}
      </div>
      <Note>{t("stoe.quick.note")}</Note>
    </>
  );
}

// ---- Yazı ------------------------------------------------------------------------------------------

export function LayerActions({ onDup, onFwd, onDel, t, canDup = true }) {
  return (
    <span className="ste-acts">
      <button type="button" className="ste-rb sm" onClick={onDup} disabled={!canDup} aria-label={t("stoe.dup")} title={`${t("stoe.dup")} (${keyCaps({ mod: true, key: "d" }).join(" ")})`} data-testid="ste-dup"><EdIcon name="Copy" size={17} /></button>
      <button type="button" className="ste-rb sm" onClick={onFwd} aria-label={t("stoe.forward")} title={t("stoe.forward")} data-testid="ste-fwd"><EdIcon name="ArrowLineUp" size={17} /></button>
      <button type="button" className="ste-rb sm" onClick={onDel} aria-label={t("stoe.delete")} title={`${t("stoe.delete")} (Del)`} data-testid="ste-del"><EdIcon name="Trash" size={17} /></button>
    </span>
  );
}

export function fontLabel(t, f) {
  return t(`stoe.font.${f}`);
}

export function FontChips({ value, onPick, t, ov = false }) {
  return (
    <div className={`ste-fonts${ov ? " ov" : ""}`} role="radiogroup" aria-label={t("stoe.fontHead")}>
      {FONTS.map((f) => (
        <button key={f} type="button" role="radio" aria-checked={value === f} className={`ff-${f}${value === f ? " on" : ""}`} onClick={() => onPick(f)} data-testid={`ste-font-${f}`}>
          {fontLabel(t, f)}
        </button>
      ))}
    </div>
  );
}

export function TextPanel({ layer, index, count, onText, onPatch, onAdd, onDup, onFwd, onDel, canAdd, eye, mode, bg, setBg, inputRef, t }) {
  if (!layer) {
    return (
      <>
        <Head title={t("stoe.text.title")} right={count ? t("stoe.layerCount", { n: count }) : null} />
        <button type="button" className="ste-btn pri wide" onClick={onAdd} disabled={!canAdd} data-testid="ste-add-text">
          <EdIcon name="Plus" size={16} weight="bold" />
          {t("stoe.text.add")}
        </button>
        {!canAdd ? <Note>{t("stoe.err.full")}</Note> : <Note>{t("stoe.text.hint")}</Note>}
        {mode === "text" ? <BgDots value={bg} onPick={setBg} t={t} /> : null}
      </>
    );
  }
  return (
    <>
      <Head title={t("stoe.text.title")} right={t("stoe.layerOf", { n: index + 1, total: count })} />
      <Sub right={`${Array.from(layer.text || "").length}/${TEXT_MAX}`}>{t("stoe.text.field")}</Sub>
      <textarea
        ref={inputRef}
        className="ste-fld"
        rows={2}
        value={layer.text}
        maxLength={TEXT_MAX}
        placeholder={t("stoe.text.ph")}
        onChange={(e) => onText(e.target.value)}
        aria-label={t("stoe.text.field")}
        data-testid="stv-text-input"
      />
      <Sub>{t("stoe.fontHead")}</Sub>
      <FontChips value={layer.font} onPick={(font) => onPatch({ font })} t={t} />
      <Sub>{t("stoe.color")}</Sub>
      <Palette value={layer.color} onPick={(color) => onPatch({ color })} onEye={eye.toggle} eyeOn={eye.on} t={t} />
      <Sub>{t("stoe.text.bg")}</Sub>
      <Seg items={TEXT_BACKS.map((k) => ({ key: k, label: t(`stoe.text.bg_${k}`) }))} value={layer.bg} onPick={(v) => onPatch({ bg: v })} label={t("stoe.text.bg")} testid="ste-text-bg" />
      <Sub>{t("stoe.text.alignLayer")}</Sub>
      <div className="ste-row">
        <Seg full={false} items={ALIGNS.map((a) => ({ key: a, icon: a === "left" ? "TextAlignLeft" : a === "right" ? "TextAlignRight" : "TextAlignCenter", aria: t(`stoe.align.${a}`) }))} value={layer.align} onPick={(align) => onPatch({ align })} label={t("stoe.text.align")} />
        <i className="ste-grow" />
        <LayerActions onDup={onDup} onFwd={onFwd} onDel={onDel} canDup={canAdd} t={t} />
      </div>
      {mode === "text" ? <BgDots value={bg} onPick={setBg} t={t} /> : null}
    </>
  );
}

/** Zemin (text story background). */
export function BgDots({ value, onPick, t, ov = false }) {
  return (
    <>
      {ov ? null : <Sub>{t("stoe.text.ground")}</Sub>}
      <div className={`stv-dots big ste-bgs${ov ? " ov" : ""}`} role="radiogroup" aria-label={t("stoe.text.ground")}>
        {TEXT_BGS.map((b, i) => (
          <button key={b.key} type="button" role="radio" aria-checked={value === b.key} aria-label={`${t("stoe.text.ground")} ${i + 1}`} className={`stv-dot${value === b.key ? " on" : ""}`} style={{ background: b.css }} onClick={() => onPick(b.key)} data-testid={`ste-ground-${b.key}`} />
        ))}
      </div>
    </>
  );
}

// ---- Çıkartmalar -------------------------------------------------------------------------------

/** Small picker art (ekit.js MA). */
function TileArt({ kind, deco = null, t }) {
  switch (kind) {
    case "mention": return <span className="ste-ma ma-men"><EdIcon name="At" size={13} weight="bold" />{t("stoe.stk.tile.men")}</span>;
    case "question": return <span className="ste-ma ma-card"><i className="mq">{t("stoe.stk.tile.q")}</i><i className="mi2" /></span>;
    case "poll": return <span className="ste-ma ma-card"><i className="mq">{t("stoe.stk.poll")}</i><i className="mo" /><i className="mo" /></span>;
    case "slider": return <span className="ste-ma ma-card"><i className="mq">{t("stoe.stk.tile.slide")}</i><i className="mr"><b><EdIcon name="Fire" size={11} weight="fill" /></b></i></span>;
    case "countdown": return <span className="ste-ma ma-count"><i>02</i><i>18</i></span>;
    case "voice": return <span className="ste-ma ma-voice"><b><EdIcon name="Microphone" size={13} weight="fill" /></b>{t("stoe.stk.join")}</span>;
    case "now": return <span className="ste-ma ma-now"><EdIcon name="MusicNotes" size={18} weight="fill" /></span>;
    case "streak": return <span className="ste-ma ma-streak"><StreakFlame tier={4} size={20} />30</span>;
    case "badge": return <span className="ste-ma"><EdIcon name="Medal" size={30} weight="fill" className="ma-medal" /></span>;
    case "clock": return <span className="ste-ma ma-time">18:42</span>;
    case "date": return <span className="ste-ma ma-date"><i>{t("stoe.stk.tile.month")}</i>15</span>;
    case "word": return <span className="ste-ma ma-word">{t("stoe.stk.tile.word")}</span>;
    case "deco": return <span className="ste-ma ma-shape" style={{ color: deco[2] }}><EdIcon name={deco[1]} size={24} weight="fill" /></span>;
    default: return null;
  }
}

/**
 * The sticker shelf: search, Hepsi / Etkileşim / Descall / Süs, tiles. avail = { now, streak,
 * badge } (false greys the tile out with its reason).
 */
export function StickerShelf({ onAdd, avail = {}, t, dark = false }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const words = low(q).trim();
  const match = (label) => !words || low(label).includes(words);
  const inter = STICKER_CATS.inter.filter((k) => match(t(`stoe.stk.${k}`)));
  const desc = STICKER_CATS.descall.filter((k) => match(t(`stoe.stk.${k}`)));
  const decos = DECOS.filter(([k]) => match(t(`stoe.deco.${k}`)) || match(t("stoe.cat.deco")));
  const show = (c) => cat === "all" || cat === c;
  const tile = (k) => {
    const off = avail[k] === false;
    return (
      <button key={k} type="button" className={`ste-tile${dark ? " dk" : ""}`} onClick={() => onAdd(k)} disabled={off} title={off ? t(`stoe.stk.off.${k}`) : undefined} data-testid={`ste-stk-${k}`}>
        <span className="ste-tile-art"><TileArt kind={k} t={t} /></span>
        <span>{t(`stoe.stk.${k}`)}</span>
      </button>
    );
  };
  return (
    <div className="ste-shelf">
      <label className="ste-srch">
        <EdIcon name="MagnifyingGlass" size={15} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("stoe.stk.search")} aria-label={t("stoe.stk.search")} data-testid="ste-stk-search" />
      </label>
      <div className="ste-cat" role="tablist">
        {["all", "inter", "descall", "deco"].map((c) => (
          <button key={c} type="button" role="tab" aria-selected={cat === c} className={cat === c ? "on" : ""} onClick={() => setCat(c)}>{t(`stoe.cat.${c}`)}</button>
        ))}
      </div>
      {show("inter") && inter.length ? (
        <>
          <div className="ste-sh-sec">{t("stoe.cat.inter")}</div>
          <div className="ste-grid">{inter.map(tile)}</div>
        </>
      ) : null}
      {show("descall") && desc.length ? (
        <>
          <div className="ste-sh-sec">{t("stoe.cat.descall")}</div>
          <div className="ste-grid">{desc.map(tile)}</div>
        </>
      ) : null}
      {show("deco") && decos.length ? (
        <>
          <div className="ste-sh-sec">{t("stoe.cat.deco")}</div>
          <div className="ste-grid six">
            {decos.map((d) => (
              <button key={d[0]} type="button" className={`ste-tile sm${dark ? " dk" : ""}`} onClick={() => onAdd("deco", { icon: d[0], color: d[2] })} aria-label={t(`stoe.deco.${d[0]}`)} title={t(`stoe.deco.${d[0]}`)} data-testid={`ste-deco-${d[0]}`}>
                <TileArt kind="deco" deco={d} t={t} />
              </button>
            ))}
          </div>
        </>
      ) : null}
      {words && !inter.length && !desc.length && !decos.length ? <p className="ste-note">{t("stoe.stk.noMatch")}</p> : null}
    </div>
  );
}

function StyleSeg({ layer, onPatch, t }) {
  if (!STYLED_KINDS.includes(layer.kind)) return null;
  return (
    <>
      <Sub>{t("stoe.stk.style")}</Sub>
      <Seg items={["color", "white", "dark"].map((k) => ({ key: k, label: t(`stoe.stk.style_${k}`) }))} value={layer.style || "color"} onPick={(style) => onPatch({ style })} label={t("stoe.stk.style")} testid="ste-stk-style" />
    </>
  );
}

/** Bahset: type to filter friends (name or username), Enter picks the first. Friends only. */
function MentionEdit({ layer, onPatch, friends, t }) {
  const [q, setQ] = useState(layer.userId ? "" : "");
  const list = useMemo(() => {
    const w = low(q.replace(/^@/, "")).trim();
    return (friends || [])
      .filter((u) => u && u.id)
      .filter((u) => !w || low(nameOf(u)).includes(w) || low(u.username).includes(w))
      .slice(0, 8);
  }, [friends, q]);
  const pick = (u) => {
    onPatch({ userId: String(u.id).toLowerCase(), name: nameOf(u) || u.username || "" });
    setQ("");
  };
  return (
    <>
      <input
        className="ste-fld one"
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && list[0]) {
            e.preventDefault();
            pick(list[0]);
          }
        }}
        placeholder={layer.name ? `@${layer.name}` : "@"}
        aria-label={t("stoe.stk.mentionSearch")}
        data-testid="ste-mention-input"
      />
      <Sub>{t("stoe.stk.friends")}</Sub>
      <div className="ste-frs" role="listbox" aria-label={t("stoe.stk.friends")}>
        {list.length ? list.map((u, i) => (
          <button key={u.id} type="button" role="option" aria-selected={layer.userId === String(u.id).toLowerCase()} className={`ste-fr${layer.userId === String(u.id).toLowerCase() || (q && i === 0) ? " on" : ""}`} onClick={() => pick(u)} data-testid="ste-mention-friend">
            <Avatar user={u} name={nameOf(u)} size={30} frame={false} animate="never" />
            <b>{nameOf(u)}</b>
            {u.username ? <span>@{u.username}</span> : null}
            {q && i === 0 ? <i>{keyCaps({ key: "Enter" })[0]}</i> : null}
          </button>
        )) : <p className="ste-note">{t("stoe.stk.noFriends")}</p>}
      </div>
      <StyleSeg layer={layer} onPatch={onPatch} t={t} />
      <Note>{t("stoe.stk.mentionNote", { name: layer.name || t("stoe.stk.mentionWho") })}</Note>
    </>
  );
}

function toLocalInput(iso) {
  const d = new Date(Date.parse(iso || "") || Date.now());
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** The selected sticker's own settings (where it has any). */
export function StickerEdit({ layer, onPatch, onText, friends, streakItems, badges, onDup, onFwd, onDel, canAdd, t }) {
  const k = layer.kind;
  let body = null;
  if (k === "mention") body = <MentionEdit layer={layer} onPatch={onPatch} friends={friends} t={t} />;
  else if (k === "question") {
    body = (
      <>
        <Sub>{t("stoe.stk.prompt")}</Sub>
        <input className="ste-fld one" autoFocus maxLength={80} value={layer.prompt} placeholder={t("stoe.stk.sample.question")} onChange={(e) => onText({ prompt: e.target.value })} data-testid="ste-q-prompt" />
        <StyleSeg layer={layer} onPatch={onPatch} t={t} />
        <Note>{t("stoe.stk.questionNote")}</Note>
      </>
    );
  } else if (k === "poll") {
    body = (
      <>
        <Sub>{t("stoe.stk.prompt")}</Sub>
        <input className="ste-fld one" autoFocus maxLength={80} value={layer.question} placeholder={t("stoe.stk.sample.poll")} onChange={(e) => onText({ question: e.target.value })} data-testid="ste-poll-q" />
        <Sub>{t("stoe.stk.options")}</Sub>
        {[0, 1].map((i) => (
          <input key={i} className="ste-fld one" maxLength={30} value={layer.options?.[i] || ""} placeholder={t(i ? "stoe.stk.sample.no" : "stoe.stk.sample.yes")} onChange={(e) => {
            const o = [...(layer.options || ["", ""])];
            o[i] = e.target.value;
            onText({ options: o }, `opt${i}`);
          }} data-testid={`ste-poll-o${i}`} style={{ marginTop: i ? 8 : 0 }} />
        ))}
        <StyleSeg layer={layer} onPatch={onPatch} t={t} />
        <Note>{t("stoe.stk.pollNote")}</Note>
      </>
    );
  } else if (k === "slider") {
    body = (
      <>
        <Sub>{t("stoe.stk.prompt")}</Sub>
        <input className="ste-fld one" autoFocus maxLength={80} value={layer.question} placeholder={t("stoe.stk.sample.slider")} onChange={(e) => onText({ question: e.target.value })} data-testid="ste-slider-q" />
        <Sub>{t("stoe.stk.icon")}</Sub>
        <div className="ste-ics">
          {SLIDER_ICONS.map((ic) => (
            <button key={ic} type="button" className={layer.icon === ic ? "on" : ""} onClick={() => onPatch({ icon: ic })} aria-label={t(`stoe.deco.${ic}`)} aria-pressed={layer.icon === ic}>
              <EdIcon name={{ fire: "Fire", heart: "Heart", star: "Star", sparkle: "Sparkle", smiley: "Smiley", lightning: "Lightning" }[ic]} size={18} weight="fill" />
            </button>
          ))}
        </div>
        <StyleSeg layer={layer} onPatch={onPatch} t={t} />
      </>
    );
  } else if (k === "countdown") {
    body = (
      <>
        <Sub>{t("stoe.stk.cdTitle")}</Sub>
        <input className="ste-fld one" autoFocus maxLength={40} value={layer.title} placeholder={t("stoe.stk.sample.countdown")} onChange={(e) => onText({ title: e.target.value })} data-testid="ste-cd-title" />
        <Sub>{t("stoe.stk.cdEnd")}</Sub>
        <input
          className="ste-fld one"
          type="datetime-local"
          value={toLocalInput(layer.endsAt)}
          min={toLocalInput(new Date(Date.now() + 60000).toISOString())}
          onChange={(e) => {
            const ms = Date.parse(e.target.value);
            if (Number.isFinite(ms)) onPatch({ endsAt: new Date(ms).toISOString() });
          }}
          data-testid="ste-cd-end"
        />
        <StyleSeg layer={layer} onPatch={onPatch} t={t} />
        <Note>{t("stoe.stk.cdNote")}</Note>
      </>
    );
  } else if (k === "voice") {
    body = (
      <>
        <Sub>{t("stoe.stk.voiceTitle")}</Sub>
        <input className="ste-fld one" autoFocus maxLength={40} value={layer.title} placeholder={t("stoe.stk.sample.voiceTitle")} onChange={(e) => onText({ title: e.target.value })} data-testid="ste-voice-title" />
        <Sub>{t("stoe.stk.voiceAt")}</Sub>
        <input className="ste-fld one" type="time" value={layer.at || ""} onChange={(e) => onPatch({ at: e.target.value })} data-testid="ste-voice-at" />
        <Note>{t("stoe.stk.voiceNote")}</Note>
      </>
    );
  } else if (k === "word") {
    body = (
      <>
        <Sub>{t("stoe.stk.wordText")}</Sub>
        <input className="ste-fld one" autoFocus maxLength={24} value={layer.text} placeholder={t("stoe.stk.tile.word")} onChange={(e) => onText({ text: e.target.value })} data-testid="ste-word-text" />
        <Sub>{t("stoe.color")}</Sub>
        <Palette value={layer.color} onPick={(color) => onPatch({ color })} colors={WORD_COLORS} t={t} />
      </>
    );
  } else if (k === "deco") {
    body = (
      <>
        <Sub>{t("stoe.stk.icon")}</Sub>
        <div className="ste-ics wrap">
          {DECOS.map(([key, name, color]) => (
            <button key={key} type="button" className={layer.icon === key ? "on" : ""} style={{ color }} onClick={() => onPatch({ icon: key, color })} aria-label={t(`stoe.deco.${key}`)} aria-pressed={layer.icon === key}>
              <EdIcon name={name} size={20} weight="fill" />
            </button>
          ))}
        </div>
        <Sub>{t("stoe.color")}</Sub>
        <Palette value={layer.color} onPick={(color) => onPatch({ color })} t={t} />
      </>
    );
  } else if (k === "streak") {
    body = (
      <>
        <Sub>{t("stoe.stk.streakPick")}</Sub>
        <div className="ste-frs">
          {(streakItems || []).map((it) => (
            <button key={it.peerId} type="button" className={`ste-fr${layer.peerId === it.peerId ? " on" : ""}`} onClick={() => onPatch({ peerId: it.peerId, count: it.count, tier: it.tier, peerName: nameOf(it.peer) })}>
              <Avatar user={it.peer} name={nameOf(it.peer)} size={30} frame={false} animate="never" />
              <b>{nameOf(it.peer)}</b>
              <span><StreakFlame tier={it.tier} size={14} /> {it.count}</span>
            </button>
          ))}
        </div>
        <Note>{t("stoe.stk.liveNote")}</Note>
      </>
    );
  } else if (k === "badge") {
    body = (
      <>
        <Sub>{t("stoe.stk.badgePick")}</Sub>
        <div className="ste-ics wrap">
          {(badges || []).map((b) => (
            <button key={b.id} type="button" className={`big${layer.badgeId === b.id ? " on" : ""}`} onClick={() => onPatch({ badgeId: b.id })} aria-pressed={layer.badgeId === b.id} aria-label={b.id}>
              <SpecialBadgeIcon id={b.id} size={36} />
            </button>
          ))}
        </div>
        <Note>{t("stoe.stk.liveNote")}</Note>
      </>
    );
  } else if (k === "now") body = <Note>{t("stoe.stk.nowNote")}</Note>;
  else body = <StyleSeg layer={layer} onPatch={onPatch} t={t} />;
  return (
    <>
      <Head title={t(`stoe.stk.${k}`)} right={k === "mention" ? t("stoe.stk.friendsOnly") : null} />
      {body}
      <div className="ste-row" style={{ marginTop: 14 }}>
        <i className="ste-grow" />
        <LayerActions onDup={onDup} onFwd={onFwd} onDel={onDel} canDup={canAdd && !["mention", "now", "streak", "badge"].includes(k)} t={t} />
      </div>
    </>
  );
}

// ---- Çizim -----------------------------------------------------------------------------------------

const BRUSH_ART = {
  pen: <path d="M4 14 C14 4 24 20 42 8" stroke="currentColor" strokeWidth="2.6" fill="none" strokeLinecap="round" />,
  marker: <path d="M4 12 C14 6 26 16 42 10" stroke="currentColor" strokeWidth="9" fill="none" opacity=".5" />,
  neon: (
    <>
      <path d="M4 14 C14 4 24 20 42 8" stroke="#2FC1FF" strokeWidth="6" fill="none" strokeLinecap="round" opacity=".55" />
      <path d="M4 14 C14 4 24 20 42 8" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
    </>
  ),
  eraser: (
    <>
      <rect x="12" y="4" width="22" height="14" rx="3" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path d="M12 13h22" stroke="currentColor" strokeWidth="2.2" />
    </>
  ),
};
export const BRUSH_ICON = { pen: "Pen", marker: "Highlighter", neon: "Sparkle", eraser: "Eraser" };

export function BrushPick({ value, onPick, t }) {
  return (
    <div className="ste-brs" role="radiogroup" aria-label={t("stoe.draw.brush")}>
      {BRUSHES.map((b) => (
        <button key={b} type="button" role="radio" aria-checked={value === b} className={`ste-brc${value === b ? " on" : ""}`} onClick={() => onPick(b)} data-testid={`ste-brush-${b}`}>
          <svg viewBox="0 0 46 22" aria-hidden="true">{BRUSH_ART[b]}</svg>
          {t(`stoe.draw.${b}`)}
        </button>
      ))}
    </div>
  );
}

export function DrawPanel({ brush, setBrush, commitBrush, onUndo, canUndo, onClear, hasDrawing, onDone, eye, t }) {
  return (
    <>
      <Head title={t("stoe.draw.title")} right={t("stoe.draw.layer")} />
      <Sub>{t("stoe.draw.brush")}</Sub>
      <BrushPick value={brush.brush} onPick={(b) => setBrush({ ...brush, brush: b })} t={t} />
      <Sub>{t("stoe.draw.size")}</Sub>
      <Slider value={brush.size} min={BRUSH_SIZE.min} max={BRUSH_SIZE.max} onLive={(size) => setBrush({ ...brush, size })} onCommit={commitBrush} fmt={(v) => `${v} px`} testid="ste-brush-size" />
      {brush.brush !== "eraser" ? (
        <>
          <Sub>{t("stoe.color")}</Sub>
          <Palette value={brush.color} onPick={(color) => setBrush({ ...brush, color })} onEye={eye.toggle} eyeOn={eye.on} t={t} />
        </>
      ) : null}
      <div className="ste-row" style={{ marginTop: 16 }}>
        <button type="button" className="ste-btn gh sm" onClick={onUndo} disabled={!canUndo}><EdIcon name="ArrowUUpLeft" size={15} weight="bold" />{t("stoe.undo")}</button>
        <button type="button" className="ste-btn gh sm" onClick={onClear} disabled={!hasDrawing} data-testid="ste-draw-clear">{t("stoe.draw.clear")}</button>
        <i className="ste-grow" />
        <button type="button" className="ste-btn pri sm" onClick={onDone} data-testid="ste-draw-done">{t("stoe.done")}</button>
      </div>
      <Note>{t("stoe.draw.note")}</Note>
    </>
  );
}

// ---- Filtre -----------------------------------------------------------------------------------------

export function FilterThumbs({ media, value, onPick, thumb, t, ov = false }) {
  return (
    <div className={`ste-fts${ov ? " ov" : ""}`} role="radiogroup" aria-label={t("stoe.filter.title")}>
      {FILTER_KEYS.map((k) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={`ste-ft${value === k ? " on" : ""}`} onClick={() => onPick(k)} data-testid={`ste-filter-${k}`}>
          <span className="ste-ft-im" style={{ filter: filterCss({ ...media, filter: k, intensity: 100, adjust: {} }) }}>{thumb}</span>
          {t(`stoe.filter.${k}`)}
        </button>
      ))}
    </div>
  );
}

export function FilterPanel({ media, onLive, onCommit, onPick, thumb, t }) {
  const a = media.adjust;
  const sign = (v) => (v > 0 ? `+${v}` : String(v));
  return (
    <>
      <Head title={t("stoe.filter.title")} right={t("stoe.filter.layer")} />
      <FilterThumbs media={media} value={media.filter} onPick={onPick} thumb={thumb} t={t} />
      <div style={{ marginTop: 12 }}>
        <Slider label={t("stoe.filter.intensity")} value={media.intensity} min={0} max={100} onLive={(v) => onLive({ intensity: v })} onCommit={onCommit} testid="ste-intensity" />
      </div>
      <Sub>{t("stoe.filter.adjust")}</Sub>
      {["brightness", "contrast", "saturation", "warmth"].map((k) => (
        <Slider key={k} mid label={t(`stoe.adj.${k}`)} value={a[k]} min={-100} max={100} onLive={(v) => onLive({ adjust: { ...a, [k]: v } })} onCommit={onCommit} fmt={sign} testid={`ste-adj-${k}`} />
      ))}
      <Slider label={t("stoe.adj.vignette")} value={a.vignette} min={0} max={100} onLive={(v) => onLive({ adjust: { ...a, vignette: v } })} onCommit={onCommit} testid="ste-adj-vignette" />
      <Note>{t("stoe.filter.note")}</Note>
    </>
  );
}

// ---- Kırp ---------------------------------------------------------------------------------------------

export function CropPanel({ media, onLive, onCommit, onSet, eye, t }) {
  const c = media.crop;
  const BG = ["#000000", "#FFFFFF", "#587AF5", "#FF4FA3"];
  return (
    <>
      <Head title={t("stoe.crop.title")} />
      <Seg items={[{ key: "fill", label: t("stoe.crop.fill") }, { key: "fit", label: t("stoe.crop.fit") }]} value={media.fit} onPick={(fit) => onSet({ fit })} label={t("stoe.crop.title")} testid="ste-fit" />
      <div style={{ marginTop: 12 }}>
        <Slider label={t("stoe.crop.zoom")} value={c.zoom} min={1} max={4} step={0.01} onLive={(zoom) => onLive({ crop: { ...c, zoom } })} onCommit={onCommit} fmt={(v) => `%${Math.round(v * 100)}`} testid="ste-zoom" />
        <Slider mid label={t("stoe.crop.angle")} value={c.angle} min={-45} max={45} step={0.5} onLive={(angle) => onLive({ crop: { ...c, angle } })} onCommit={onCommit} fmt={(v) => `${v}°`} testid="ste-angle" />
      </div>
      <div className="ste-row" style={{ marginTop: 10 }}>
        <button type="button" className="ste-btn gh sm" onClick={() => onSet({ crop: { ...c, rot: (c.rot + 90) % 360 } })} data-testid="ste-rot90"><EdIcon name="ArrowClockwise" size={15} />{t("stoe.crop.rotate")}</button>
        <button type="button" className={`ste-btn gh sm${c.mirror ? " on" : ""}`} onClick={() => onSet({ crop: { ...c, mirror: !c.mirror } })} aria-pressed={c.mirror} data-testid="ste-mirror"><EdIcon name="FlipHorizontal" size={15} />{t("stoe.crop.mirror")}</button>
        <i className="ste-grow" />
        <button type="button" className="ste-btn gh sm" onClick={() => onSet({ crop: { zoom: 1, x: 0, y: 0, rot: 0, angle: 0, mirror: false }, fit: "fill" })}>{t("stoe.crop.reset")}</button>
      </div>
      <Sub>{t("stoe.crop.bg")}</Sub>
      <div className="ste-row">
        <button type="button" className={`ste-btn gh sm${media.bg === "blur" ? " on" : ""}`} onClick={() => onSet({ bg: "blur" })} aria-pressed={media.bg === "blur"}>{t("stoe.crop.blur")}</button>
        <Palette value={media.bg === "blur" ? "" : media.bg} onPick={(bg) => onSet({ bg })} onEye={eye.toggle} eyeOn={eye.on} colors={BG} t={t} />
      </div>
      <Note>{t("stoe.crop.note")}</Note>
    </>
  );
}

// ---- Paylaşmadan önce ------------------------------------------------------------------------------

export function ShareCheck({ mentions, onShare, onBack, canShare, saveCopy, setSaveCopy, canSave, t }) {
  return (
    <>
      <Head title={t("stoe.check.title")} />
      <div className="ste-chk static">
        <span className="ste-ci"><EdIcon name="Users" size={16} /></span>
        <span className="ste-chk-t"><b>{t("stov.c.audience")}</b><span>{t("stoe.check.audienceSub")}</span></span>
        <EdIcon name="LockSimple" size={16} className="ste-dim" />
      </div>
      <div className="ste-chk static">
        <span className="ste-ci"><EdIcon name="Clock" size={16} /></span>
        <span className="ste-chk-t"><b>{t("stoe.check.hours")}</b><span>{t("stoe.check.hoursSub")}</span></span>
      </div>
      {mentions.length ? (
        <div className="ste-chk static" data-testid="ste-check-mentions">
          <span className="ste-ci"><EdIcon name="At" size={16} /></span>
          <span className="ste-chk-t"><b>{t("stoe.check.notify", { names: mentions.join(", ") })}</b><span>{t("stoe.check.notifySub")}</span></span>
        </div>
      ) : null}
      <div className="ste-chk static">
        <span className="ste-ci"><EdIcon name="ChartBar" size={16} /></span>
        <span className="ste-chk-t"><b>{t("stoe.check.replies")}</b><span>{t("stoe.check.repliesSub")}</span></span>
      </div>
      {canSave ? (
        <button type="button" role="switch" aria-checked={saveCopy} className="ste-chk static is-btn" onClick={() => setSaveCopy(!saveCopy)} data-testid="ste-save-copy">
          <span className="ste-ci"><EdIcon name="DownloadSimple" size={16} /></span>
          <span className="ste-chk-t"><b>{t("stoe.check.save")}</b><span>{t("stoe.check.saveSub")}</span></span>
          <span className={`ste-sw-in${saveCopy ? " on" : ""}`} aria-hidden="true"><i /></span>
        </button>
      ) : null}
      <button type="button" className="ste-btn pri big wide" onClick={onShare} disabled={!canShare} data-testid="ste-share-now">
        <EdIcon name="PaperPlaneRight" size={16} weight="fill" />
        {t("stoe.check.share")}
      </button>
      <button type="button" className="ste-btn gh wide" onClick={onBack} style={{ marginTop: 8 }}>{t("stoe.check.back")}</button>
    </>
  );
}

export function useFocusLater() {
  const ref = useRef(null);
  const focus = () => window.setTimeout(() => ref.current?.focus?.({ preventScroll: true }), 30);
  return [ref, focus];
}
