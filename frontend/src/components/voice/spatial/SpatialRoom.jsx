/**
 * 3D Ses room, draft A "Oda paneli" (owner pick 18 Dec 2026, docs/design/3d-ses/a*.png):
 * the voice stage turns into a room. The listener sits in the centre; people are dragged
 * around on the floor, the selected person's height is on the vertical slider of the
 * inspector, the room turns with a right-drag, the wheel zooms, Q / E turn the head.
 * 3D / 2D views, presets Çember / Yay / Sıra / Serbest, "Çembere dön". The call dock stays
 * under it. State: lib/spatialVoice.js; drawing math: lib/spatialRoomView.js.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Avatar } from "../../ui/Avatar";
import { Box, ChevronUp, CircleDashed, Crosshair, HandGrabbing, RefreshCw, RotateCcw, Waveform, X } from "../../ui/Icon.jsx";
import { useT } from "../../../context/LocaleContext";
import useVoiceActivity from "../../../hooks/useVoiceActivity";
import useHeldSpeaking from "../../../hooks/useHeldSpeaking";
import {
  CIRCLE_RADIUS,
  RANGES,
  applyPreset,
  directionKey,
  ensurePositions,
  fromFloor,
  getSpatialState,
  loadRemoteLayout,
  normalizePosition,
  presetPositions,
  saveNow,
  setCam,
  setPosition,
  setSpatialEnabled,
  setView,
  setYaw,
  subscribeSpatial,
  volumePercent,
  wrapDeg,
} from "../../../lib/spatialVoice.js";
import {
  FLOOR,
  ROOM_RINGS,
  avatarPx,
  camera,
  conePoints,
  polar,
  project,
  radarPoint,
  radarToPolar,
  ringPoints,
  unproject,
} from "../../../lib/spatialRoomView.js";
import "../../../styles/spatial-voice.css";

const PRESET_KEYS = [
  ["circle", "presetCircle"],
  ["arc", "presetArc"],
  ["row", "presetRow"],
  ["free", "presetFree"],
];
const HEAD_STEP = 15;
const fmt = (n) => String(Math.round(Number(n) * 10) / 10).replace(".", ",");
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || String(name || "");

function useSpatial() {
  return useSyncExternalStore(subscribeSpatial, getSpatialState, getSpatialState);
}

function useSize(ref) {
  const [size, setSize] = useState({ w: 1036, h: 760 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setSize({ w: Math.round(r.width), h: Math.round(r.height) });
    };
    read();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** Speaking state of one remote voice (same detector as the voice tiles). */
function useSpeaking(stream, muted) {
  const vad = useVoiceActivity(stream || null, { muted: Boolean(muted) });
  const held = useHeldSpeaking(Boolean(vad.speaking) && !muted);
  return { speaking: muted ? false : held, level: vad.level || 0 };
}

const RoomPerson = memo(function RoomPerson({ p, pos, cam, view, radar, selected, dragging, off, onPointerDown, t }) {
  const { speaking, level } = useSpeaking(p.stream, p.muted);
  let s;
  let f;
  let size;
  if (view === "2d") {
    const pt = radarPoint(radar.size, radar.px, pos.az, pos.d);
    s = { x: radar.left + pt.x, y: radar.top + pt.y, depth: 0 };
    f = s;
    size = 44;
  } else {
    const q = polar(pos.az, pos.d);
    s = project(cam, q.x, pos.h, q.z);
    f = project(cam, q.x, FLOOR, q.z);
    size = avatarPx(s.k);
  }
  const far = !off && pos.d > 3.6;
  const z = Math.round(1000 - s.depth * 40);
  const stem = view === "3d" && !off ? Math.hypot(s.x - f.x, s.y - f.y) : 0;
  const stemAngle = Math.atan2(f.y - s.y, f.x - s.x) * (180 / Math.PI);
  const glow = speaking ? 0.55 + Math.min(0.45, level * 2.5) : 0;
  const dirLabel = t(`sv3d.dir.${directionKey(pos.az)}`);
  return (
    <div className={`sv3d-person${selected ? " is-sel" : ""}${speaking ? " is-speaking" : ""}${dragging ? " is-drag" : ""}${far ? " is-far" : ""}`} style={{ zIndex: z }}>
      {view === "3d" ? (
        <span className="sv3d-shadow" style={{ left: f.x, top: f.y, width: size * 0.84, height: size * 0.28 }} aria-hidden />
      ) : null}
      {stem > 2 ? (
        <span className="sv3d-stem" style={{ left: s.x, top: s.y, width: stem, transform: `rotate(${stemAngle}deg)` }} aria-hidden />
      ) : null}
      {glow ? (
        <span className="sv3d-glow" style={{ left: s.x, top: s.y, width: size * 1.6, height: size * 1.6, opacity: glow }} aria-hidden />
      ) : null}
      <button
        type="button"
        className="sv3d-av"
        style={{ left: s.x - size / 2, top: s.y - size / 2, width: size, height: size }}
        onPointerDown={(e) => onPointerDown(e, p.id, pos)}
        aria-label={t("sv3d.personLabel", { name: p.name, dir: dirLabel, d: fmt(pos.d) })}
        aria-pressed={selected}
      >
        <Avatar user={p.user} name={p.name} size={Math.round(size)} frame={false} animate="never" />
      </button>
      {view === "3d" || view === "2d" ? (
        <span className="sv3d-name" style={{ left: s.x, top: s.y + size / 2 + (view === "2d" ? 4 : 6) }}>
          {speaking ? <Waveform size={12} weight="bold" className="sv3d-name-wave" aria-hidden /> : null}
          {firstName(p.name)}
          {view === "3d" && !off ? (
            <span className="sv3d-name-meta">
              {" "}· {t("sv3d.meters", { n: fmt(pos.d) })}
              {pos.h ? ` · ${pos.h > 0 ? "↑" : "↓"}${fmt(Math.abs(pos.h))} m` : ""}
            </span>
          ) : null}
        </span>
      ) : null}
      {view === "2d" && pos.h ? (
        <span className={`sv3d-hbadge${pos.h > 0 ? "" : " is-down"}`} style={{ left: s.x + 14, top: s.y - 30 }}>
          {pos.h > 0 ? "↑" : "↓"} {fmt(Math.abs(pos.h))} m
        </span>
      ) : null}
    </div>
  );
});

function Inspector({ person, pos, t, ids, onDeselect }) {
  const { speaking } = useSpeaking(person.stream, person.muted);
  const trackRef = useRef(null);
  const dialRef = useRef(null);
  const distRef = useRef(null);
  const hLen = 200;
  const yOf = (v) => 22 + hLen - ((v - RANGES.h[0]) / (RANGES.h[1] - RANGES.h[0])) * hLen;
  const dragWith = (ref, fromEvent) => (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = ref.current;
    if (!el) return;
    el.setPointerCapture?.(e.pointerId);
    const move = (ev) => {
      const next = fromEvent(ev, el.getBoundingClientRect());
      if (next) setPosition(person.id, next, { save: false });
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      saveNow();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    move(e);
  };
  const onHeight = dragWith(trackRef, (ev, r) => {
    const y = ev.clientY - r.top;
    const v = RANGES.h[0] + ((22 + hLen - y) / hLen) * (RANGES.h[1] - RANGES.h[0]);
    const h = Math.abs(v) < 0.08 ? 0 : v; // snaps to ear level
    return { ...pos, h };
  });
  const onDial = dragWith(dialRef, (ev, r) => {
    const dx = ev.clientX - (r.left + r.width / 2);
    const dy = ev.clientY - (r.top + r.height / 2);
    if (Math.hypot(dx, dy) < 4) return null;
    return { ...pos, az: Math.round(Math.atan2(dx, -dy) * (180 / Math.PI)) };
  });
  const onDist = dragWith(distRef, (ev, r) => {
    const x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
    return { ...pos, d: Math.max(RANGES.d[0], Math.round(x * RANGES.d[1] * 10) / 10) };
  });
  const keyStep = (field, step) => (e) => {
    const k = e.key;
    let delta = 0;
    if (k === "ArrowUp" || k === "ArrowRight") delta = step;
    else if (k === "ArrowDown" || k === "ArrowLeft") delta = -step;
    else return;
    e.preventDefault();
    e.stopPropagation();
    const next = { ...pos, [field]: field === "az" ? wrapDeg(pos.az + delta) : pos[field] + delta };
    setPosition(person.id, next);
  };
  const azR = (pos.az * Math.PI) / 180;
  const knob = { x: 28 + 22 * Math.sin(azR), y: 28 - 22 * Math.cos(azR) };
  const dPct = (pos.d / RANGES.d[1]) * 100;
  return (
    <aside className="sv3d-insp sv3d-glass" aria-label={person.name}>
      <div className="sv3d-insp-head">
        <span className="sv3d-insp-av">
          <Avatar user={person.user} name={person.name} size={40} frame={false} animate="never" />
        </span>
        <div className="sv3d-insp-who">
          <div className="sv3d-insp-name">{person.name}</div>
          <div className="sv3d-mini">{speaking ? <span className="sv3d-ok">{t("sv3d.speaking")}</span> : t("sv3d.silent")}</div>
        </div>
        <button type="button" className="sv3d-icon-btn" onClick={onDeselect} aria-label={t("sv3d.deselect")}>
          <X size={16} />
        </button>
      </div>
      <div className="sv3d-insp-body">
        <div className="sv3d-hcol">
          <span className="sv3d-lbl">{t("sv3d.height")}</span>
          <div
            ref={trackRef}
            className="sv3d-vsl"
            style={{ height: hLen + 44 }}
            role="slider"
            tabIndex={0}
            aria-label={t("sv3d.height")}
            aria-valuemin={RANGES.h[0]}
            aria-valuemax={RANGES.h[1]}
            aria-valuenow={pos.h}
            onPointerDown={onHeight}
            onKeyDown={keyStep("h", 0.1)}
          >
            <span className="sv3d-vsl-zero" style={{ top: yOf(0) }} />
            <span className="sv3d-vsl-fill" style={{ top: Math.min(yOf(pos.h), yOf(0)), height: Math.abs(yOf(pos.h) - yOf(0)) }} />
            <span className="sv3d-vsl-knob" style={{ top: yOf(pos.h) - 14 }} />
          </div>
          <span className="sv3d-val">{pos.h ? `${pos.h > 0 ? "+" : "−"}${fmt(Math.abs(pos.h))} m` : t("sv3d.earLevel")}</span>
        </div>
        <div className="sv3d-rcol">
          <div>
            <div className="sv3d-lbl">{t("sv3d.direction")}</div>
            <div className="sv3d-dirrow">
              <svg
                ref={dialRef}
                width="56"
                height="56"
                viewBox="0 0 56 56"
                className="sv3d-dial"
                role="slider"
                tabIndex={0}
                aria-label={t("sv3d.direction")}
                aria-valuemin={-180}
                aria-valuemax={180}
                aria-valuenow={Math.round(pos.az)}
                onPointerDown={onDial}
                onKeyDown={keyStep("az", 5)}
              >
                <circle cx="28" cy="28" r="25" fill="rgba(0,0,0,.3)" stroke="rgba(255,255,255,.15)" />
                <line x1="28" y1="28" x2={knob.x} y2={knob.y} stroke="#8ea5ff" strokeWidth="3" strokeLinecap="round" />
                <circle cx={knob.x} cy={knob.y} r="5" fill="#fff" />
                <text x="28" y="11" fill="rgba(255,255,255,.5)" fontSize="8" fontWeight="800" textAnchor="middle">
                  {t("sv3d.front")}
                </text>
              </svg>
              <span className="sv3d-val">
                {t(`sv3d.dir.${directionKey(pos.az)}`)}
                <br />
                <span className="sv3d-mini">{Math.round(wrapDeg(pos.az))}°</span>
              </span>
            </div>
          </div>
          <div>
            <div className="sv3d-lbl">{t("sv3d.distance")}</div>
            <div className="sv3d-val sv3d-mt6">{t("sv3d.meters", { n: fmt(pos.d) })}</div>
            <div
              ref={distRef}
              className="sv3d-hsl"
              role="slider"
              tabIndex={0}
              aria-label={t("sv3d.distance")}
              aria-valuemin={RANGES.d[0]}
              aria-valuemax={RANGES.d[1]}
              aria-valuenow={pos.d}
              onPointerDown={onDist}
              onKeyDown={keyStep("d", 0.1)}
            >
              <span className="sv3d-hsl-fill" style={{ width: `${dPct}%` }} />
              <span className="sv3d-hsl-knob" style={{ left: `${dPct}%` }} />
            </div>
            <div className="sv3d-mini sv3d-mt8">{t("sv3d.volume", { n: volumePercent(pos.d) })}</div>
          </div>
        </div>
      </div>
      <div className="sv3d-insp-actions">
        <button
          type="button"
          className="sv3d-btn"
          onClick={() => setPosition(person.id, { az: 0, h: 0, d: RANGES.d[0] })}
        >
          <Crosshair size={15} /> {t("sv3d.center")}
        </button>
        <button
          type="button"
          className="sv3d-btn"
          onClick={() => {
            const slots = presetPositions("circle", ids);
            setPosition(person.id, slots[person.id] || { az: 0, h: 0, d: CIRCLE_RADIUS });
          }}
        >
          <RotateCcw size={15} /> {t("sv3d.reset")}
        </button>
      </div>
    </aside>
  );
}

function HeadDial({ yaw, t }) {
  const ref = useRef(null);
  const a1 = ((yaw - 30) * Math.PI) / 180;
  const a2 = ((yaw + 30) * Math.PI) / 180;
  const onDown = (e) => {
    if (e.button !== 0) return;
    const el = ref.current;
    if (!el) return;
    e.preventDefault();
    el.setPointerCapture?.(e.pointerId);
    const move = (ev) => {
      const r = el.getBoundingClientRect();
      const dx = ev.clientX - (r.left + r.width / 2);
      const dy = ev.clientY - (r.top + r.height / 2);
      if (Math.hypot(dx, dy) < 4) return;
      setYaw(Math.round(Math.atan2(dx, -dy) * (180 / Math.PI)), { save: false });
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      saveNow();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    move(e);
  };
  const label = yaw ? (yaw > 0 ? t("sv3d.headRight", { n: Math.abs(Math.round(yaw)) }) : t("sv3d.headLeft", { n: Math.abs(Math.round(yaw)) })) : t("sv3d.headStraight");
  return (
    <div className="sv3d-head sv3d-glass">
      <svg
        ref={ref}
        width="62"
        height="62"
        viewBox="0 0 62 62"
        className="sv3d-dial"
        role="slider"
        tabIndex={0}
        aria-label={t("sv3d.headTitle")}
        aria-valuemin={-180}
        aria-valuemax={180}
        aria-valuenow={Math.round(yaw)}
        onPointerDown={onDown}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") setYaw(yaw + 5);
          else if (e.key === "ArrowLeft") setYaw(yaw - 5);
          else return;
          e.preventDefault();
        }}
      >
        <circle cx="31" cy="31" r="28" fill="rgba(0,0,0,.3)" stroke="rgba(255,255,255,.15)" />
        <path
          d={`M31 31 L${31 + 26 * Math.sin(a1)} ${31 - 26 * Math.cos(a1)} A26 26 0 0 1 ${31 + 26 * Math.sin(a2)} ${31 - 26 * Math.cos(a2)} Z`}
          fill="rgba(111,140,255,.45)"
        />
        <circle cx="31" cy="31" r="9" fill="#2d6b5d" stroke="#fff" strokeWidth="2" />
      </svg>
      <div>
        <div className="sv3d-lbl">{t("sv3d.headTitle")}</div>
        <div className="sv3d-val sv3d-mt3">{label}</div>
        <div className="sv3d-mini sv3d-mt3">
          <span className="sv3d-kbd">Q</span>
          <span className="sv3d-kbd">E</span> {t("sv3d.headKeys")}
        </div>
      </div>
    </div>
  );
}

/**
 * @param {{ people: Array<{id:string,name:string,user?:object,stream?:MediaStream,muted?:boolean}>, me?: object, onClose: () => void }} props
 */
export default function SpatialRoom({ people = [], me = null, onClose }) {
  const t = useT();
  const st = useSpatial();
  const rootRef = useRef(null);
  const stageRef = useRef(null);
  const size = useSize(stageRef);
  const [selected, setSelected] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [drag, setDrag] = useState(null); // { id, from:{az,h,d} }
  const [opened, setOpened] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [settled, setSettled] = useState(false);
  const ids = useMemo(() => people.map((p) => String(p.id)), [people]);
  const idsKey = ids.join(",");

  useEffect(() => {
    void loadRemoteLayout();
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setOpened(true)));
    const done = setTimeout(() => setSettled(true), 650);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(done);
    };
  }, []);
  useEffect(() => {
    if (st.enabled) ensurePositions(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.enabled, idsKey]);
  useEffect(() => {
    if (selected && !ids.includes(selected)) setSelected(null);
  }, [ids, selected]);

  const view = st.view === "2d" ? "2d" : "3d";
  const off = !st.enabled;
  const cam = useMemo(() => camera({ w: size.w, h: size.h, yaw: st.cam, zoom }), [size.w, size.h, st.cam, zoom]);
  const radar = useMemo(() => {
    const avail = Math.max(260, Math.min(size.w - 330, size.h - 110));
    return { size: avail, px: avail / 11, left: Math.max(16, ((size.w - 290) - avail) / 2), top: 84 + Math.max(0, (size.h - 84 - avail) / 2) };
  }, [size.w, size.h]);

  // Off, or the first frame of the opening animation: everyone gathered in the middle.
  const posOf = useCallback(
    (id, k) => {
      const saved = st.positions[id];
      if (off || !opened || !saved) {
        const n = Math.max(1, ids.length);
        return { az: (360 * k) / n, h: 0, d: 0.55 };
      }
      return saved;
    },
    [st.positions, off, opened, ids.length]
  );

  // Q / E turn the head while the room is open (not while typing).
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target?.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || e.target?.isContentEditable) return;
      const k = e.key.toLowerCase();
      if (k === "q") setYaw(getSpatialState().yaw - HEAD_STEP);
      else if (k === "e") setYaw(getSpatialState().yaw + HEAD_STEP);
      else if (k === "escape") {
        if (selected) setSelected(null);
        else onClose?.();
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, onClose]);

  const localPoint = (e) => {
    const r = stageRef.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPersonDown = (e, id, pos) => {
    if (e.button !== 0 || off) return;
    e.preventDefault();
    e.stopPropagation();
    const target = stageRef.current;
    target.setPointerCapture?.(e.pointerId);
    const from = { ...pos };
    let moved = false;
    const move = (ev) => {
      const pt = localPoint(ev);
      let next = null;
      if (view === "2d") {
        const pol = radarToPolar(radar.size, radar.px, pt.x - radar.left, pt.y - radar.top);
        next = normalizePosition({ az: pol.az, h: from.h, d: Math.max(RANGES.d[0], Math.min(RANGES.d[1], pol.d)) });
      } else {
        const w = unproject(cam, pt.x, pt.y, from.h);
        if (!w) return;
        const d = Math.hypot(w.x, w.z);
        const k = d > RANGES.d[1] ? RANGES.d[1] / d : 1;
        next = fromFloor(w.x * k, w.z * k, from.h);
      }
      if (!next) return;
      if (!moved) {
        moved = true;
        setDrag({ id, from });
      }
      setPosition(id, next, { save: false });
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      setDrag(null);
      if (moved) saveNow();
      else setSelected(id); // a click (no move) selects; a drag keeps the current selection (draft A frame 3)
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  const onStageDown = (e) => {
    if (view !== "3d") return;
    if (e.button === 0 && e.target === e.currentTarget) setSelected(null);
    if (e.button !== 2) return;
    e.preventDefault();
    const target = stageRef.current;
    target.setPointerCapture?.(e.pointerId);
    const startX = e.clientX;
    const startCam = getSpatialState().cam;
    setRotating(true);
    const move = (ev) => setCam(startCam - (ev.clientX - startX) * 0.35, { save: false });
    const up = () => {
      setRotating(false);
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      saveNow();
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  const onWheel = (e) => {
    if (view !== "3d") return;
    setZoom((z) => Math.min(1.6, Math.max(0.7, z * (e.deltaY > 0 ? 0.92 : 1.08))));
  };

  const selPerson = selected ? people.find((p) => String(p.id) === selected) : null;
  const selPos = selPerson ? st.positions[selected] : null;
  const dragFrom = drag ? drag.from : null;
  const dragPos = drag ? st.positions[drag.id] : null;

  // floor + cone + rings (3D)
  let floor = null;
  if (view === "3d") {
    const disc = ringPoints(cam, ROOM_RINGS + 0.4, 6);
    const front = (() => {
      const q = polar(0, ROOM_RINGS + 0.25);
      return project(cam, q.x, FLOOR, q.z);
    })();
    const labels = [1, 2, 3].map((r) => {
      const q = polar(180 - st.cam + 8, r);
      const s = project(cam, q.x, FLOOR, q.z);
      return (
        <text key={r} x={s.x} y={s.y + 4} className="sv3d-ringlabel" textAnchor="middle">
          {t("sv3d.meters", { n: r })}
        </text>
      );
    });
    const spokes = [];
    for (let a = 0; a < 360; a += 30) {
      const q1 = polar(a, 0.6);
      const q2 = polar(a, ROOM_RINGS);
      const s1 = project(cam, q1.x, FLOOR, q1.z);
      const s2 = project(cam, q2.x, FLOOR, q2.z);
      spokes.push(<line key={a} x1={s1.x} y1={s1.y} x2={s2.x} y2={s2.y} className="sv3d-spoke" />);
    }
    floor = (
      <svg className="sv3d-floor" width={size.w} height={size.h} aria-hidden>
        <defs>
          <radialGradient id="sv3d-fl" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#6f8cff" stopOpacity=".22" />
            <stop offset=".7" stopColor="#3a4790" stopOpacity=".12" />
            <stop offset="1" stopColor="#1b1f45" stopOpacity="0" />
          </radialGradient>
        </defs>
        <polygon points={disc} fill="url(#sv3d-fl)" />
        {Array.from({ length: ROOM_RINGS }, (_, i) => i + 1).map((r) => (
          <polyline key={r} points={ringPoints(cam, r)} className={r === 2 ? "sv3d-ring is-main" : "sv3d-ring"} />
        ))}
        {spokes}
        {labels}
        <text x={front.x} y={front.y} className="sv3d-front" textAnchor="middle">
          {t("sv3d.front")}
        </text>
        <polygon points={conePoints(cam, st.yaw)} className="sv3d-cone" />
        {drag && dragFrom && dragPos
          ? (() => {
              const a = polar(dragFrom.az, dragFrom.d);
              const b = polar(dragPos.az, dragPos.d);
              const s1 = project(cam, a.x, dragFrom.h, a.z);
              const s2 = project(cam, b.x, dragPos.h, b.z);
              const r = avatarPx(s1.k) * 0.4;
              return (
                <g>
                  <path
                    d={`M${s1.x},${s1.y} Q${(s1.x + s2.x) / 2},${Math.min(s1.y, s2.y) - 40} ${s2.x},${s2.y}`}
                    className="sv3d-trail"
                  />
                  <circle cx={s1.x} cy={s1.y} r={r} className="sv3d-ghost" />
                </g>
              );
            })()
          : null}
      </svg>
    );
  } else {
    const R = 5;
    const S = radar.size;
    const px = radar.px;
    const cone = [`${S / 2},${S / 2}`];
    for (let a = st.yaw - 32; a <= st.yaw + 32; a += 4) {
      const q = radarPoint(S, px, a, 2.6);
      cone.push(`${q.x},${q.y}`);
    }
    floor = (
      <svg className="sv3d-floor" width={S} height={S} style={{ left: radar.left, top: radar.top }} aria-hidden>
        {Array.from({ length: R }, (_, i) => R - i).map((r) => (
          <circle
            key={r}
            cx={S / 2}
            cy={S / 2}
            r={r * px}
            className={r === 2 ? "sv3d-ring is-main" : "sv3d-ring"}
            fill={r === R ? "rgba(111,140,255,.06)" : "none"}
          />
        ))}
        {Array.from({ length: R }, (_, i) => i + 1).map((r) => (
          <text key={r} x={S / 2 + 6} y={S / 2 - r * px - 4} className="sv3d-ringlabel">
            {t("sv3d.meters", { n: r })}
          </text>
        ))}
        {Array.from({ length: 12 }, (_, i) => i * 30).map((a) => {
          const q = radarPoint(S, px, a, R);
          return <line key={a} x1={S / 2} y1={S / 2} x2={q.x} y2={q.y} className="sv3d-spoke" />;
        })}
        <polygon points={cone.join(" ")} className="sv3d-cone" />
        <text x={S / 2 - 40} y={S / 2 - R * px - 8} className="sv3d-front" textAnchor="middle">
          {t("sv3d.front")}
        </text>
      </svg>
    );
  }

  // listener in the centre
  const meSize = view === "2d" ? 52 : avatarPx(project(cam, 0, 0, 0).k, true);
  const mePt = view === "2d" ? { x: radar.left + radar.size / 2, y: radar.top + radar.size / 2 } : project(cam, 0, 0, 0);
  const meFloor = view === "2d" ? null : project(cam, 0, FLOOR, 0);
  const meDepth = view === "2d" ? 0 : project(cam, 0, 0, 0).depth;

  return (
    <section ref={rootRef} className={`sv3d${opened ? " is-open" : ""}${off ? " is-off" : ""}${drag ? " is-dragging" : ""}${rotating ? " is-rotating" : ""}${settled ? " is-settled" : ""}`} aria-label={t("sv3d.roomLabel")}>
      <div
        ref={stageRef}
        className={`sv3d-stage is-${view}`}
        onPointerDown={onStageDown}
        onContextMenu={(e) => e.preventDefault()}
        onWheel={onWheel}
      >
        {floor}
        {meFloor ? (
          <span className="sv3d-shadow" style={{ left: meFloor.x, top: meFloor.y, width: meSize * 0.84, height: meSize * 0.28, zIndex: Math.round(1000 - meDepth * 40) }} aria-hidden />
        ) : null}
        <div className="sv3d-person is-me" style={{ zIndex: Math.round(1000 - meDepth * 40) }}>
          <span className="sv3d-av is-me" style={{ left: mePt.x - meSize / 2, top: mePt.y - meSize / 2, width: meSize, height: meSize }}>
            <Avatar user={me} size={Math.round(meSize)} frame={false} animate="never" />
            {view === "3d" ? <ChevronUp size={16} weight="fill" className="sv3d-me-caret" aria-hidden /> : null}
          </span>
          {view === "3d" ? (
            <span className="sv3d-name" style={{ left: mePt.x, top: mePt.y + meSize / 2 + 6 }}>
              {t("sv3d.you")}
            </span>
          ) : null}
        </div>
        {people.map((p, k) => {
          const id = String(p.id);
          return (
            <RoomPerson
              key={id}
              p={{ ...p, id }}
              pos={posOf(id, k)}
              cam={cam}
              view={view}
              radar={radar}
              selected={selected === id}
              dragging={drag?.id === id}
              off={off}
              onPointerDown={onPersonDown}
              t={t}
            />
          );
        })}
        {drag && dragPos ? (
          (() => {
            const pt =
              view === "2d"
                ? (() => {
                    const q = radarPoint(radar.size, radar.px, dragPos.az, dragPos.d);
                    return { x: radar.left + q.x, y: radar.top + q.y, size: 44 };
                  })()
                : (() => {
                    const q = polar(dragPos.az, dragPos.d);
                    const s = project(cam, q.x, dragPos.h, q.z);
                    return { x: s.x, y: s.y, size: avatarPx(s.k) };
                  })();
            return (
              <>
                <span className="sv3d-grab" style={{ left: pt.x + pt.size * 0.18, top: pt.y + pt.size * 0.05 }} aria-hidden>
                  <HandGrabbing size={30} weight="fill" />
                </span>
                <span className="sv3d-tip sv3d-callout" style={{ left: pt.x + pt.size / 2 + 14, top: pt.y - 26 }} role="status">
                  <HandGrabbing size={13} aria-hidden /> {t("sv3d.dragTip", { d: fmt(dragPos.d), v: volumePercent(dragPos.d) })}
                </span>
              </>
            );
          })()
        ) : null}
        {off ? (
          <div className="sv3d-offcard sv3d-glass" role="status">
            <div className="sv3d-insp-name">{t("sv3d.offTitle")}</div>
            <div className="sv3d-mini sv3d-mt3">{t("sv3d.offBody")}</div>
            <button type="button" className="sv3d-btn is-pri sv3d-mt8" onClick={() => setSpatialEnabled(true, ids)}>
              {t("sv3d.turnOn")}
            </button>
          </div>
        ) : null}
        {!people.length ? <div className="sv3d-alone sv3d-mini">{t("sv3d.alone")}</div> : null}
      </div>

      <div className="sv3d-toolbar sv3d-glass" role="toolbar" aria-label={t("sv3d.title")}>
        <span className="sv3d-title">
          <Box size={22} weight="bold" aria-hidden /> {t("sv3d.title")}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={!off}
          aria-label={t("sv3d.toggleLabel")}
          className={`sv3d-tog${off ? " is-off" : ""}`}
          onClick={() => setSpatialEnabled(off, ids)}
        />
        <span className="sv3d-seg" role="group" aria-label={t("sv3d.viewLabel")}>
          <button type="button" className={view === "3d" ? "on" : ""} aria-pressed={view === "3d"} onClick={() => setView("3d")}>
            <Box size={15} aria-hidden /> {t("sv3d.view3d")}
          </button>
          <button type="button" className={view === "2d" ? "on" : ""} aria-pressed={view === "2d"} onClick={() => setView("2d")}>
            <CircleDashed size={15} aria-hidden /> {t("sv3d.view2d")}
          </button>
        </span>
        <span className="sv3d-chips" role="group" aria-label={t("sv3d.presetLabel")}>
          {PRESET_KEYS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`sv3d-chip${st.preset === key ? " on" : ""}`}
              aria-pressed={st.preset === key}
              disabled={off}
              onClick={() => applyPreset(key, ids)}
            >
              {t(`sv3d.${label}`)}
            </button>
          ))}
        </span>
        <span className="sv3d-toolbar-end">
          <button type="button" className="sv3d-btn" disabled={off} onClick={() => applyPreset("circle", ids)}>
            <RotateCcw size={15} aria-hidden /> {t("sv3d.backToCircle")}
          </button>
          <button type="button" className="sv3d-btn" onClick={() => onClose?.()} aria-label={t("sv3d.close")}>
            <X size={15} aria-hidden />
          </button>
        </span>
      </div>

      {view === "3d" ? (
        <div className="sv3d-hint is-top">
          <HandGrabbing size={16} aria-hidden /> {t("sv3d.hintDrag")} · <RefreshCw size={16} aria-hidden /> {t("sv3d.hintRotate")} · {t("sv3d.hintZoom")}
        </div>
      ) : (
        <div className="sv3d-hint is-bottom">
          <HandGrabbing size={16} aria-hidden /> {t("sv3d.hint2d")}
        </div>
      )}

      {selPerson && selPos && !off ? (
        <Inspector person={{ ...selPerson, id: selected }} pos={selPos} t={t} ids={ids} onDeselect={() => setSelected(null)} />
      ) : !off && people.length ? (
        <div className="sv3d-pick sv3d-glass sv3d-mini">{t("sv3d.pickHint")}</div>
      ) : null}

      <HeadDial yaw={st.yaw} t={t} />
    </section>
  );
}
