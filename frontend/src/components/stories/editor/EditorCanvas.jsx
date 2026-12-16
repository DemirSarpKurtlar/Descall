/**
 * Story editor, draft A "Sağ ray": the editable canvas. Draws the story's background (passed in
 * as `base`) and its layers through the same components the viewer uses, and handles every
 * pointer on it:
 *
 *   layer      one pointer = move (centre guides #4FD1FF + "Ortada", drag to the trash at the
 *              bottom to delete), two pointers = pinch scale + turn (0° guide #FF4FA3,
 *              "%115 · -4°" chip), tap on a selected text = edit it
 *   handles    desktop: corner = scale, the knob above = turn (Shift = 15° steps)
 *   Çizim      strokes into the one drawing layer (Kalem, Fosforlu, Neon, Silgi)
 *   Kırp       drag = pan, two fingers / wheel = zoom
 *   damlalık   the next tap picks a colour from the story
 *
 * A gesture changes the document live and records one undo step when it ends.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { LayerArt, DrawArt, layerStyle } from "../layers/StoryLayers.jsx";
import {
  MAX_POINTS, MAX_STROKES, addPoint, canAdd, clamp, cornerScale, handleAngle, newDraw, overTrash, pinch,
  pointCount, removeLayer, snapMove, snapRotation, toUnits, updateLayer,
} from "../../../lib/stories/layers.js";
import { EdIcon } from "./editorIcons.jsx";

const TAP_SLOP = 6;
const buzz = (on) => {
  if (on && typeof navigator !== "undefined") {
    try {
      navigator.vibrate?.(8);
    } catch {
      /* no haptics */
    }
  }
};

export default function EditorCanvas({
  doc, ed, sel, setSel, tool, phone, canvasRef, base, story, owner, brush, picking, hidden = null, onPick, onEditText, onEmptyTap, onFull, t,
}) {
  const stageRef = useRef(null);
  const g = useRef(null);
  const pointers = useRef(new Map());
  const docRef = useRef(doc);
  docRef.current = doc;
  const [guides, setGuides] = useState(null); // { v, h, angle, chip, chipKind, x, y }
  const [drag, setDrag] = useState(null); // { hot } while a layer is dragged
  const [ring, setRing] = useState(null); // brush cursor (desktop)

  const rect = () => (canvasRef.current || stageRef.current)?.getBoundingClientRect() || { left: 0, top: 0, width: 1, height: 1 };
  const layerOf = (id) => docRef.current.layers.find((l) => l.id === id) || null;
  const centreOf = (l, r) => ({ x: r.left + l.x * r.width, y: r.top + l.y * r.height });
  const chipFor = (l) => `%${Math.round(l.scale * 100)} · ${Math.round(l.rotation)}°`;

  const clear = () => {
    g.current = null;
    pointers.current.clear();
    setGuides(null);
    setDrag(null);
  };

  // ---- drawing -----------------------------------------------------------------------------------
  const startStroke = (e) => {
    const d = docRef.current;
    const r = rect();
    const [x, y] = toUnits(e.clientX - r.left, e.clientY - r.top, r.width, r.height);
    let layers = d.layers;
    let draw = layers.find((l) => l.type === "draw");
    if (!draw) {
      if (brush.brush === "eraser") return false;
      if (!canAdd(layers)) {
        onFull?.();
        return false;
      }
      draw = newDraw();
      layers = [...layers, draw];
    }
    if (draw.strokes.length >= MAX_STROKES || pointCount(layers) >= MAX_POINTS) {
      onFull?.("draw");
      return false;
    }
    const stroke = { brush: brush.brush, color: brush.color, size: brush.size, pts: [x, y] };
    ed.live({ ...d, layers: layers.map((l) => (l.id === draw.id ? { ...l, strokes: [...l.strokes, stroke] } : l)) });
    g.current = { mode: "draw", id: draw.id };
    return true;
  };
  const moveStroke = (e) => {
    const r = rect();
    const [x, y] = toUnits(e.clientX - r.left, e.clientY - r.top, r.width, r.height);
    const id = g.current.id;
    ed.live((d) => {
      if (pointCount(d.layers) >= MAX_POINTS) return d;
      return {
        ...d,
        layers: d.layers.map((l) => {
          if (l.id !== id) return l;
          const strokes = l.strokes.slice();
          const last = strokes[strokes.length - 1];
          if (!last) return l;
          const pts = addPoint(last.pts, x, y, 4);
          if (pts === last.pts) return l;
          strokes[strokes.length - 1] = { ...last, pts };
          return { ...l, strokes };
        }),
      };
    });
  };

  // ---- eyedropper fallback (no EyeDropper API): sample the picture / background under the tap --
  const sampleAt = useCallback((clientX, clientY) => {
    const r = rect();
    const root = canvasRef.current;
    const el = root?.querySelector("video.stv-c-media, img.stv-c-media");
    const px = clientX - r.left;
    const py = clientY - r.top;
    if (el) {
      try {
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(r.width));
        c.height = Math.max(1, Math.round(r.height));
        const ctx = c.getContext("2d", { willReadFrequently: true });
        const iw = el.videoWidth || el.naturalWidth || r.width;
        const ih = el.videoHeight || el.naturalHeight || r.height;
        const s = Math.max(r.width / iw, r.height / ih);
        ctx.drawImage(el, (r.width - iw * s) / 2, (r.height - ih * s) / 2, iw * s, ih * s);
        const [R, G, B] = ctx.getImageData(Math.round(clamp(px, 0, r.width - 1)), Math.round(clamp(py, 0, r.height - 1)), 1, 1).data;
        return `#${[R, G, B].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
      } catch {
        /* fall through */
      }
    }
    // A coloured background: the gradient's colour at that height.
    const bgEl = root?.querySelector(".stv-c-text");
    const css = bgEl ? getComputedStyle(bgEl).backgroundImage : "";
    const hexes = css.match(/rgba?\([^)]+\)/g) || [];
    if (hexes.length) {
      const k = clamp(py / r.height, 0, 1);
      const pick = hexes[Math.min(hexes.length - 1, Math.round(k * (hexes.length - 1)))];
      const n = pick.match(/[\d.]+/g).map(Number);
      return `#${n.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
    }
    return null;
  }, [canvasRef]);

  // ---- pointer -------------------------------------------------------------------------------------
  const onDown = (e) => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
    if (tool === "preview") return;
    if (picking) {
      e.preventDefault();
      const hex = sampleAt(e.clientX, e.clientY);
      onPick?.(hex);
      return;
    }
    if (e.pointerType === "mouse") pointers.current.clear();
    try {
      stageRef.current?.setPointerCapture?.(e.pointerId);
    } catch {
      /* gone */
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];

    if (tool === "draw") {
      if (pts.length === 1) startStroke(e);
      return;
    }
    if (tool === "crop") {
      const m = docRef.current.media;
      g.current = { mode: pts.length >= 2 ? "cpinch" : "pan", crop: { ...m.crop }, pts: pts.map((p) => ({ ...p })), down: { x: e.clientX, y: e.clientY } };
      return;
    }

    // Second finger: pinch the layer the gesture started on (or the selected one).
    if (pts.length >= 2) {
      const id = g.current?.id || sel;
      const l = id ? layerOf(id) : null;
      if (l && l.type !== "draw") {
        g.current = { mode: "pinch", id, start: { ...l }, pts: pts.slice(0, 2).map((p) => ({ ...p })), moved: true };
        setDrag(null);
      }
      return;
    }

    const handle = e.target.closest?.("[data-handle]");
    const ly = e.target.closest?.("[data-ely]");
    if (handle && sel) {
      e.stopPropagation();
      const l = layerOf(sel);
      if (!l) return;
      const r = rect();
      g.current = { mode: handle.dataset.handle === "rotate" ? "rotate" : "scale", id: sel, start: { ...l }, c: centreOf(l, r), down: { x: e.clientX, y: e.clientY }, moved: true };
      return;
    }
    if (ly) {
      const id = ly.dataset.ely;
      const l = layerOf(id);
      if (!l) return;
      const wasSel = sel === id;
      setSel(id);
      g.current = { mode: "move", id, start: { ...l }, down: { x: e.clientX, y: e.clientY }, moved: false, wasSel };
      return;
    }
    g.current = { mode: "empty", down: { x: e.clientX, y: e.clientY }, moved: false };
  };

  const onMove = (e) => {
    if (tool === "draw" && e.pointerType === "mouse") {
      const r = rect();
      setRing({ x: e.clientX - r.left, y: e.clientY - r.top });
    }
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const st = g.current;
    if (!st) return;
    const r = rect();
    if (st.mode === "draw") {
      moveStroke(e);
      return;
    }
    if (st.mode === "pan") {
      const z = st.crop.zoom || 1;
      if (z <= 1) return;
      const dx = (e.clientX - st.down.x) / (r.width * 0.5 * (z - 1));
      const dy = (e.clientY - st.down.y) / (r.height * 0.5 * (z - 1));
      ed.live((d) => ({ ...d, media: { ...d.media, crop: { ...d.media.crop, x: clamp(st.crop.x + dx, -1, 1), y: clamp(st.crop.y + dy, -1, 1) } } }));
      return;
    }
    if (st.mode === "cpinch") {
      const pts = [...pointers.current.values()];
      if (pts.length < 2) return;
      const [a0, b0] = st.pts;
      const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
      const d1 = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      ed.live((d) => ({ ...d, media: { ...d.media, crop: { ...d.media.crop, zoom: clamp(st.crop.zoom * (d1 / d0), 1, 4) } } }));
      return;
    }
    if (st.mode === "empty") {
      if (Math.hypot(e.clientX - st.down.x, e.clientY - st.down.y) > TAP_SLOP) st.moved = true;
      return;
    }
    if (st.mode === "move") {
      const dist = Math.hypot(e.clientX - st.down.x, e.clientY - st.down.y);
      if (!st.moved && dist <= TAP_SLOP) return;
      st.moved = true;
      const raw = { x: st.start.x + (e.clientX - st.down.x) / r.width, y: st.start.y + (e.clientY - st.down.y) / r.height };
      const sn = snapMove(raw.x, raw.y, { off: e.altKey });
      const hot = overTrash(e.clientX, e.clientY, r);
      if (sn.v !== Boolean(guides?.v) || sn.h !== Boolean(guides?.h)) buzz(phone && (sn.v || sn.h));
      setGuides({ v: sn.v, h: sn.h, chip: sn.v ? t("stoe.guide.centre") : null, chipKind: "cyan", x: sn.x, y: sn.y });
      setDrag({ hot });
      ed.live((d) => ({ ...d, layers: updateLayer(d.layers, st.id, { x: sn.x, y: sn.y }) }));
      return;
    }
    if (st.mode === "pinch") {
      const pts = [...pointers.current.values()];
      if (pts.length < 2) return;
      const [a0, b0] = st.pts;
      const p = pinch(st.start, a0, b0, pts[0], pts[1]);
      const rot = snapRotation(p.rotation);
      const mx = ((pts[0].x + pts[1].x) / 2 - (a0.x + b0.x) / 2) / r.width;
      const my = ((pts[0].y + pts[1].y) / 2 - (a0.y + b0.y) / 2) / r.height;
      const sn = snapMove(st.start.x + mx, st.start.y + my);
      const next = { x: sn.x, y: sn.y, scale: p.scale, rotation: rot.rotation };
      setGuides({ v: sn.v, h: sn.h, angle: rot.snapped, chip: chipFor(next), chipKind: rot.snapped ? "pink" : "dark", x: sn.x, y: sn.y });
      ed.live((d) => ({ ...d, layers: updateLayer(d.layers, st.id, next) }));
      return;
    }
    if (st.mode === "scale") {
      const scale = cornerScale(st.start, st.c, st.down, { x: e.clientX, y: e.clientY });
      setGuides({ chip: chipFor({ ...st.start, scale }), chipKind: "dark", x: st.start.x, y: st.start.y });
      ed.live((d) => ({ ...d, layers: updateLayer(d.layers, st.id, { scale }) }));
      return;
    }
    if (st.mode === "rotate") {
      const rot = snapRotation(handleAngle(st.c, { x: e.clientX, y: e.clientY }), { shift: e.shiftKey });
      setGuides({ angle: rot.snapped, chip: rot.snapped ? t("stoe.guide.level") : chipFor({ ...st.start, rotation: rot.rotation }), chipKind: rot.snapped ? "pink" : "dark", x: st.start.x, y: st.start.y });
      ed.live((d) => ({ ...d, layers: updateLayer(d.layers, st.id, { rotation: rot.rotation }) }));
    }
  };

  const onUp = (e, cancelled = false) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const st = g.current;
    if (!st) {
      if (!pointers.current.size) clear();
      return;
    }
    if (st.mode === "pinch" && pointers.current.size === 1) {
      // One finger left: go on moving from where it is.
      const [p] = [...pointers.current.values()];
      const l = layerOf(st.id);
      if (l) g.current = { mode: "move", id: st.id, start: { ...l }, down: { ...p }, moved: true };
      return;
    }
    if (pointers.current.size) return;
    if (st.mode === "move" && st.moved && !cancelled && overTrash(e.clientX, e.clientY, rect())) {
      ed.live((d) => ({ ...d, layers: removeLayer(d.layers, st.id) }));
      ed.commit();
      setSel(null);
      buzz(phone);
      clear();
      return;
    }
    if (["draw", "move", "pinch", "scale", "rotate", "pan", "cpinch"].includes(st.mode)) ed.commit();
    if (!cancelled && st.mode === "move" && !st.moved) {
      const l = layerOf(st.id);
      if (l && l.type === "text" && st.wasSel) onEditText?.(st.id);
      else if (l && l.type === "sticker" && st.wasSel) onEditText?.(st.id);
    }
    if (!cancelled && st.mode === "empty" && !st.moved) onEmptyTap?.();
    clear();
  };

  // Wheel = zoom while cropping (desktop).
  useEffect(() => {
    const el = stageRef.current;
    if (!el || tool !== "crop") return undefined;
    const on = (e) => {
      e.preventDefault();
      ed.live((d) => ({ ...d, media: { ...d.media, crop: { ...d.media.crop, zoom: clamp((d.media.crop.zoom || 1) * (e.deltaY < 0 ? 1.06 : 1 / 1.06), 1, 4) } } }));
      window.clearTimeout(on.tm);
      on.tm = window.setTimeout(() => ed.commit(), 280);
    };
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, [tool, ed]);

  useEffect(() => {
    if (tool !== "draw") setRing(null);
  }, [tool]);

  const editing = tool !== "preview";
  const layers = doc.layers || [];
  const ringPx = brush ? Math.max(6, (brush.size / 360) * (rect().width || 360) * (brush.brush === "marker" ? 1.8 : brush.brush === "eraser" ? 1.6 : 1)) : 0;

  return (
    <>
      {base}
      <div
        ref={stageRef}
        className={`ste-layers ste-edit${editing ? " is-on" : ""}${tool === "draw" ? " is-draw" : ""}${tool === "crop" ? " is-crop" : ""}${picking ? " is-pick" : ""}`}
        onPointerDown={editing ? onDown : undefined}
        onPointerMove={editing ? onMove : undefined}
        onPointerUp={editing ? (e) => onUp(e, false) : undefined}
        onPointerCancel={editing ? (e) => onUp(e, true) : undefined}
        // Only the stage's own capture counts: a touch starts captured to the layer under the finger,
        // and moving the capture to the stage fires lostpointercapture on that layer, which bubbles here.
        onLostPointerCapture={editing ? (e) => { if (e.target === e.currentTarget) onUp(e, true); } : undefined}
        onPointerLeave={() => setRing(null)}
        onDoubleClick={(e) => {
          const ly = e.target.closest?.("[data-ely]");
          if (editing && ly && tool !== "draw" && tool !== "crop") onEditText?.(ly.dataset.ely);
        }}
        data-testid="ste-stage"
      >
        {layers.map((l) => {
          if (l.type === "draw") return <DrawArt key={l.id} layer={l} />;
          if (l.id === hidden) return null;
          const on = editing && sel === l.id;
          const empty = l.type === "text" && !String(l.text || "").trim();
          if (empty && !on) return null;
          const art = empty ? { ...l, text: t("stoe.text.ph") } : l;
          return (
            <div
              key={l.id}
              className={`ste-ly ste-ely t-${l.type}${l.kind ? ` k-${l.kind}` : ""}${on ? " is-sel" : ""}${drag && on ? (drag.hot ? " is-trash" : " is-drag") : ""}${empty ? " is-empty" : ""}`}
              style={{ ...layerStyle(l), "--inv": 1 / (l.scale || 1) }}
              data-ely={l.id}
              data-testid={`ste-layer-${l.type}`}
            >
              <LayerArt layer={art} story={story} owner={owner} sample />
              {on && !phone && tool !== "draw" && tool !== "crop" ? (
                <div className="ste-sel">
                  <i className="h tl" data-handle="scale" />
                  <i className="h tr" data-handle="scale" />
                  <i className="h bl" data-handle="scale" />
                  <i className="h br" data-handle="scale" />
                  <i className="rot" data-handle="rotate" title={t("stoe.rotate")} />
                </div>
              ) : on ? <div className="ste-sel soft" aria-hidden="true" /> : null}
            </div>
          );
        })}
      </div>
      {guides?.v ? <div className="ste-gd v" style={{ left: "50%" }} /> : null}
      {guides?.h ? <div className="ste-gd h" style={{ top: "50%" }} /> : null}
      {guides?.angle ? <div className="ste-gd v pink" style={{ left: `${(guides.x ?? 0.5) * 100}%` }} /> : null}
      {guides?.chip ? (
        <div className={`ste-gchip ${guides.chipKind || ""}`} style={{ left: `${(guides.x ?? 0.5) * 100}%`, top: `${clamp((guides.y ?? 0.5) * 100 - 12, 4, 92)}%` }}>{guides.chip}</div>
      ) : null}
      {drag ? (
        <div className={`ste-trash${drag.hot ? " hot" : ""}`} aria-hidden="true">
          <span><EdIcon name="Trash" weight={drag.hot ? "fill" : "regular"} /></span>
          <b>{drag.hot ? t("stoe.trash.hot") : t("stoe.trash.drag")}</b>
        </div>
      ) : null}
      {tool === "crop" ? (
        <div className="ste-crop" aria-hidden="true"><div className="g" /><i className="c1" /><i className="c2" /><i className="c3" /><i className="c4" /></div>
      ) : null}
      {ring && tool === "draw" ? <div className="ste-ring" style={{ left: ring.x, top: ring.y, width: ringPx, height: ringPx }} aria-hidden="true" /> : null}
    </>
  );
}

