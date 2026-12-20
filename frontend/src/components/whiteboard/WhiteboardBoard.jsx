/**
 * Ortak beyaz tahta (owner pick draft A "Sahnede tahta", docs/design/whiteboard/).
 *
 * One board on the call stage: dotted canvas, title pills + actions on top, the vertical
 * tool bar on the left (desktop / tablet) or the horizontal bar under the board (phone),
 * other people's cursors with their names. Canvas 2D with pointer events (pen pressure,
 * touch); the canvas is redrawn in one scheduled frame per change, never in a loop.
 *
 * Data: lib/whiteboard/session.js (live board of the call), model.js (pure rules),
 * render.js (drawing + export).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../context/LocaleContext";
import { Avatar } from "../ui/Avatar";
import {
  ArrowUpRight,
  Chalkboard,
  CircleShape,
  Download,
  Eraser,
  Highlighter,
  MoreHorizontal,
  MousePointer,
  Pencil,
  RectShape,
  Redo2,
  RotateCcw,
  Send,
  Shapes,
  Trash2,
  Type,
  X,
} from "../ui/Icon.jsx";
import { COLORS, LIMITS, WIDTHS, cursorColor, hitTest } from "../../lib/whiteboard/model.js";
import { drawBoard, fitView, toScreen, toWorld } from "../../lib/whiteboard/render.js";
import { localOp, newItemId, sendCursor, useWhiteboard, whiteboardMeId } from "../../lib/whiteboard/session.js";

export const COLOR_KEYS = ["colorWhite", "colorBlue", "colorGreen", "colorYellow", "colorPink", "colorRed"];
/** Phone bar: the first four colours (draft iPhone frame). */
const PHONE_COLORS = 4;

/** Light board ("paper") on the light theme. */
export function usePaperBoard() {
  const read = () => typeof document !== "undefined" && document.documentElement.getAttribute("data-theme") === "light";
  const [paper, setPaper] = useState(read);
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return undefined;
    const obs = new MutationObserver(() => setPaper(read()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);
  return paper;
}

function pressureOf(e) {
  if (e.pointerType === "pen" && e.pressure > 0) return e.pressure;
  if (e.pointerType === "touch" && e.pressure > 0 && e.pressure !== 0.5) return e.pressure;
  return 0.5;
}

const round = (v) => Math.round(v * 10) / 10;

function ToolButton({ label, on, onClick, children, dot, disabled, testId }) {
  return (
    <button
      type="button"
      className={`wb-tb${on ? " is-on" : ""}`}
      aria-label={label}
      title={label}
      aria-pressed={on === undefined ? undefined : Boolean(on)}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
    >
      {children}
      {dot ? <i className="wb-tb-dot" style={{ background: dot }} aria-hidden /> : null}
    </button>
  );
}

/**
 * @param people  [{ id, name, avatarUrl, user }] everyone in the call (names for cursors)
 * @param phone   phone layout (horizontal bar under the board, compact head)
 * @param onSend  open "Sohbete gönder"; onSave download PNG; onClose close on this device
 * @param onMore  phone "..." sheet
 */
export default function WhiteboardBoard({ people = [], phone = false, onSend, onSave, onClose, onMore }) {
  const t = useT();
  const wb = useWhiteboard();
  const paper = usePaperBoard();
  const boxRef = useRef(null);
  const canvasRef = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tool, setTool] = useState("pen");
  const [shape, setShape] = useState("rect");
  const [shapesOpen, setShapesOpen] = useState(false);
  const [color, setColor] = useState(COLORS[1]);
  const [text, setText] = useState(null); // { x, y, value } world coords
  const gesture = useRef(null);
  const frame = useRef(0);
  const pending = useRef([]);
  const meId = whiteboardMeId();

  const byId = useMemo(() => {
    const m = new Map();
    for (const p of people) if (p?.id != null) m.set(String(p.id), p);
    return m;
  }, [people]);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize((s) => (Math.abs(s.w - r.width) < 0.5 && Math.abs(s.h - r.height) < 0.5 ? s : { w: r.width, h: r.height }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The frame fits below the title row and right of the tool bar (desktop).
  const view = useMemo(
    () => (phone ? fitView(size.w, size.h, { margin: 12, top: 40 }) : fitView(size.w, size.h, { margin: 18, top: 44, left: 52 })),
    [size.w, size.h, phone]
  );

  // Draw once per change in the next frame (no loop).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size.w || !size.h) return undefined;
    const dpr = Math.min(3, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
    const W = Math.round(size.w * dpr);
    const H = Math.round(size.h * dpr);
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    const id = requestAnimationFrame(() => drawBoard(canvas, wb.board.items, view, { dpr, paper }));
    return () => cancelAnimationFrame(id);
  }, [wb.version, wb.board, view, size.w, size.h, paper]);

  const flushPending = useCallback(() => {
    frame.current = 0;
    const g = gesture.current;
    const pts = pending.current;
    pending.current = [];
    if (!g || !pts.length) return;
    if (g.kind === "stroke") {
      // Keep each add op under the batch cap.
      for (let i = 0; i < pts.length; i += LIMITS.batchPoints * 3) localOp({ t: "add", id: g.id, pts: pts.slice(i, i + LIMITS.batchPoints * 3) });
    }
  }, []);

  const pointAt = (e) => {
    const r = boxRef.current.getBoundingClientRect();
    return toWorld(view, e.clientX - r.left, e.clientY - r.top);
  };

  const eraseAt = (p) => {
    const g = gesture.current;
    const ids = hitTest(wb.board.items, p.x, p.y, 14 / view.scale).filter((id) => !g.erased.has(id));
    if (!ids.length) return;
    for (const id of ids) g.erased.add(id);
    localOp({ t: "erase", ids: ids.slice(0, LIMITS.idsPerErase) });
  };

  const onPointerDown = (e) => {
    if (e.button != null && e.button !== 0 && e.pointerType === "mouse") return;
    if (gesture.current) return;
    setShapesOpen(false);
    const p = pointAt(e);
    if (tool === "select") return;
    if (tool === "text") {
      e.preventDefault();
      setText({ x: round(p.x), y: round(p.y), value: "" });
      return;
    }
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (tool === "eraser") {
      gesture.current = { kind: "erase", pointerId: e.pointerId, erased: new Set() };
      eraseAt(p);
      return;
    }
    const id = newItemId();
    if (tool === "pen" || tool === "marker") {
      gesture.current = { kind: "stroke", id, pointerId: e.pointerId, count: 1 };
      localOp({ t: "begin", id, tool, color, w: WIDTHS[tool].def, pts: [round(p.x), round(p.y), Math.round(pressureOf(e) * 100) / 100] });
      return;
    }
    const kind = tool === "shapes" ? shape : tool;
    gesture.current = { kind: "shape", id, pointerId: e.pointerId, x0: round(p.x), y0: round(p.y) };
    localOp({ t: "begin", id, tool: kind, color, w: WIDTHS[kind].def, pts: [round(p.x), round(p.y), round(p.x), round(p.y)] });
  };

  const onPointerMove = (e) => {
    const p = pointAt(e);
    sendCursor(round(p.x), round(p.y));
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    if (g.kind === "erase") {
      eraseAt(p);
      return;
    }
    if (g.kind === "shape") {
      localOp({ t: "set", id: g.id, pts: [g.x0, g.y0, round(p.x), round(p.y)] });
      return;
    }
    const samples = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
    const list = samples.length ? samples : [e];
    for (const s of list) {
      if (g.count >= LIMITS.strokePoints) break;
      const q = pointAt(s);
      pending.current.push(round(q.x), round(q.y), Math.round(pressureOf(s) * 100) / 100);
      g.count += 1;
    }
    if (!frame.current) frame.current = requestAnimationFrame(flushPending);
  };

  const endGesture = (e) => {
    const g = gesture.current;
    if (!g || (e && g.pointerId !== e.pointerId)) return;
    if (frame.current) {
      cancelAnimationFrame(frame.current);
      flushPending();
    }
    gesture.current = null;
    if (g.kind === "stroke" || g.kind === "shape") localOp({ t: "end", id: g.id });
  };

  useEffect(() => () => {
    if (frame.current) cancelAnimationFrame(frame.current);
  }, []);

  const commitText = () => {
    const cur = text;
    setText(null);
    const value = String(cur?.value || "").trim().slice(0, LIMITS.textLength);
    if (!value) return;
    const id = newItemId();
    localOp({ t: "begin", id, tool: "text", color, w: WIDTHS.text.def, pts: [cur.x, cur.y], text: value });
    localOp({ t: "end", id });
  };

  // Ctrl / Cmd + Z, Shift + Ctrl + Z / Ctrl + Y while the board is on screen.
  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = String(e.key).toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        localOp({ t: "undo" });
      } else if ((k === "z" && e.shiftKey) || k === "y") {
        e.preventDefault();
        localOp({ t: "redo" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const viewers = (wb.meta?.viewers || []).map(String);
  const starter = wb.meta?.startedBy;
  const starterName = starter?.id != null && String(starter.id) === String(meId) ? t("wb.you") : byId.get(String(starter?.id))?.name || starter?.name || "";
  const stack = viewers.slice(0, 3).map((id) => byId.get(id) || { id, name: "" });
  const pickTool = (next) => {
    setShapesOpen(false);
    setText(null);
    setTool(next);
  };

  const cursors = [];
  if (size.w) {
    for (const [uid, c] of wb.cursors) {
      if (uid === String(meId)) continue;
      const s = toScreen(view, c.x, c.y);
      if (s.x < -20 || s.y < -20 || s.x > size.w + 20 || s.y > size.h + 20) continue;
      const person = byId.get(uid);
      cursors.push({ uid, x: s.x, y: s.y, name: person?.name || "", color: cursorColor(uid) });
    }
  }
  const textPos = text ? toScreen(view, text.x, text.y) : null;
  const canUndo = wb.hist?.u > 0;
  const canRedo = wb.hist?.r > 0;
  const swatches = phone ? COLORS.slice(0, PHONE_COLORS) : COLORS;
  const shapeOn = tool === "shapes";

  const colorButtons = swatches.map((c, i) => (
    <button
      key={c}
      type="button"
      className={`wb-sw${c === color ? " is-on" : ""}`}
      style={{ background: c }}
      aria-label={t("wb.colorLabel", { name: t(`wb.${COLOR_KEYS[i]}`) })}
      title={t(`wb.${COLOR_KEYS[i]}`)}
      aria-pressed={c === color}
      onClick={() => {
        setColor(c);
        if (tool === "select" || tool === "eraser") setTool("pen");
      }}
    />
  ));

  const board = (
    <div
      ref={boxRef}
      className={`wb-board${paper ? " is-paper" : ""}${phone ? " is-phone" : ""} is-tool-${tool}`}
      data-testid="wb-board"
    >
      <canvas
        ref={canvasRef}
        className="wb-canvas"
        role="img"
        aria-label={t("wb.canvasLabel")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") sendCursor(null);
        }}
      />
      <div className="wb-cursors" aria-hidden>
        {cursors.map((c) => (
          <div key={c.uid} className="wb-cur" style={{ transform: `translate(${c.x}px, ${c.y}px)`, "--wb-cur": c.color }}>
            <svg width="18" height="20" viewBox="0 0 18 20">
              <path d="M1.5 1.5 L16 9.2 L9.4 10.6 L6.2 17.5 Z" fill={c.color} stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
            {c.name ? <span>{c.name}</span> : null}
          </div>
        ))}
      </div>
      {text && textPos ? (
        <input
          className="wb-text-input"
          style={{ left: textPos.x, top: textPos.y - (WIDTHS.text.def * view.scale) / 2, color, fontSize: Math.max(12, WIDTHS.text.def * view.scale) }}
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          maxLength={LIMITS.textLength}
          value={text.value}
          placeholder={t("wb.textPlaceholder")}
          aria-label={t("wb.toolText")}
          onChange={(e) => setText((cur) => (cur ? { ...cur, value: e.target.value } : cur))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitText();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setText(null);
            }
          }}
          onBlur={commitText}
        />
      ) : null}

      <div className="wb-head">
        <div className="wb-ttl">
          <Chalkboard size={phone ? 15 : 17} weight="fill" />
          <span>{t("wb.title")}</span>
          {!phone && starterName ? <small>· {t("wb.startedBy", { name: starterName })}</small> : null}
        </div>
        {!phone && viewers.length ? (
          <div className="wb-ttl is-people">
            <span className="wb-stack" aria-hidden>
              {stack.map((p) => (
                <span key={p.id} className="wb-stack-av">
                  <Avatar size={22} name={p.name} imageUrl={p.avatarUrl} user={p.user} animate={false} frame={false} />
                </span>
              ))}
            </span>
            <span>{t("wb.drawing", { n: viewers.length })}</span>
          </div>
        ) : null}
        <span className="wb-spacer" />
        {phone ? (
          <>
            <button type="button" className="wb-sbtn is-ico" onClick={onSend} aria-label={t("wb.send")} title={t("wb.send")} data-testid="wb-send">
              <Send size={15} />
            </button>
            <button type="button" className="wb-sbtn is-ico" onClick={onMore} aria-label={t("wb.more")} title={t("wb.more")}>
              <MoreHorizontal size={16} />
            </button>
          </>
        ) : (
          <>
            <button type="button" className="wb-sbtn" onClick={() => localOp({ t: "clear" })} disabled={!wb.board.items.size} data-testid="wb-clear">
              <Trash2 size={16} />
              {t("wb.clear")}
            </button>
            <button type="button" className="wb-sbtn" onClick={onSave} title={t("wb.pngTip")} data-testid="wb-png">
              <Download size={16} />
              {t("wb.png")}
            </button>
            <button type="button" className="wb-sbtn is-pri" onClick={onSend} data-testid="wb-send">
              <Send size={16} />
              {t("wb.send")}
            </button>
            <button type="button" className="wb-sbtn is-ico" onClick={onClose} aria-label={t("wb.close")} title={t("wb.close")} data-testid="wb-close">
              <X size={17} />
            </button>
          </>
        )}
      </div>

      {!phone ? (
        <div className="wb-vtool" role="toolbar" aria-orientation="vertical" aria-label={t("wb.tools")}>
          <ToolButton label={t("wb.toolSelect")} on={tool === "select"} onClick={() => pickTool("select")}><MousePointer size={19} /></ToolButton>
          <ToolButton label={t("wb.toolPen")} on={tool === "pen"} onClick={() => pickTool("pen")} dot={tool === "pen" ? color : null} testId="wb-tool-pen"><Pencil size={19} /></ToolButton>
          <ToolButton label={t("wb.toolMarker")} on={tool === "marker"} onClick={() => pickTool("marker")} dot={tool === "marker" ? color : null}><Highlighter size={19} /></ToolButton>
          <ToolButton label={t("wb.toolEraser")} on={tool === "eraser"} onClick={() => pickTool("eraser")} testId="wb-tool-eraser"><Eraser size={19} /></ToolButton>
          <span className="wb-tb-wrap">
            <ToolButton
              label={t("wb.toolShapes")}
              on={shapeOn}
              dot={shapeOn ? color : null}
              onClick={() => {
                setText(null);
                if (!shapeOn) setTool("shapes");
                setShapesOpen((v) => !v);
              }}
              testId="wb-tool-shapes"
            >
              {shapeOn ? (shape === "ellipse" ? <CircleShape size={19} /> : <RectShape size={19} />) : <Shapes size={19} />}
            </ToolButton>
            {shapesOpen ? (
              <span className="wb-flyout" role="group" aria-label={t("wb.toolShapes")}>
                <ToolButton label={t("wb.toolRect")} on={shapeOn && shape === "rect"} onClick={() => { setShape("rect"); setTool("shapes"); setShapesOpen(false); }}><RectShape size={19} /></ToolButton>
                <ToolButton label={t("wb.toolEllipse")} on={shapeOn && shape === "ellipse"} onClick={() => { setShape("ellipse"); setTool("shapes"); setShapesOpen(false); }}><CircleShape size={19} /></ToolButton>
              </span>
            ) : null}
          </span>
          <ToolButton label={t("wb.toolArrow")} on={tool === "arrow"} onClick={() => pickTool("arrow")} dot={tool === "arrow" ? color : null}><ArrowUpRight size={19} /></ToolButton>
          <ToolButton label={t("wb.toolText")} on={tool === "text"} onClick={() => pickTool("text")} dot={tool === "text" ? color : null}><Type size={19} /></ToolButton>
          <i className="wb-tsep" aria-hidden />
          {colorButtons}
          <i className="wb-tsep" aria-hidden />
          <ToolButton label={t("wb.undo")} onClick={() => localOp({ t: "undo" })} disabled={!canUndo} testId="wb-undo"><RotateCcw size={19} /></ToolButton>
          <ToolButton label={t("wb.redo")} onClick={() => localOp({ t: "redo" })} disabled={!canRedo} testId="wb-redo"><Redo2 size={19} /></ToolButton>
        </div>
      ) : null}
    </div>
  );

  if (!phone) return board;
  return (
    <div className="wb-phone">
      {board}
      <div className="wb-htool" role="toolbar" aria-label={t("wb.tools")}>
        <span className="wb-hgroup">
          <ToolButton label={t("wb.toolSelect")} on={tool === "select"} onClick={() => pickTool("select")}><MousePointer size={19} /></ToolButton>
          <ToolButton label={t("wb.toolPen")} on={tool === "pen"} onClick={() => pickTool("pen")} dot={tool === "pen" ? color : null} testId="wb-tool-pen"><Pencil size={19} /></ToolButton>
          <ToolButton label={t("wb.toolMarker")} on={tool === "marker"} onClick={() => pickTool("marker")} dot={tool === "marker" ? color : null}><Highlighter size={19} /></ToolButton>
          <ToolButton label={t("wb.toolEraser")} on={tool === "eraser"} onClick={() => pickTool("eraser")}><Eraser size={19} /></ToolButton>
        </span>
        <span className="wb-hgroup is-colors">{colorButtons}</span>
        <ToolButton label={t("wb.undo")} onClick={() => localOp({ t: "undo" })} disabled={!canUndo}><RotateCcw size={19} /></ToolButton>
      </div>
    </div>
  );
}
