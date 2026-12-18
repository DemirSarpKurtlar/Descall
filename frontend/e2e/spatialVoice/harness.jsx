/**
 * 3D Ses component harness (draft A frames, docs/design/3d-ses/). Bundled by run.cjs with
 * esbuild; renders SpatialRoom with six people (the draft's names) inside a 1440 x 900 window
 * that mirrors the draft frame (rail, channel column, main area, call dock under the room).
 */
import { createRoot } from "react-dom/client";
import { useMemo, useState } from "react";
import "../../src/styles/design-tokens.css";
import "../../src/styles/avatar.css";
import { LocaleContext } from "../../src/context/localeContextInstance";
import { SV3D_TR } from "../../src/i18n/locales/sv3d.tr.js";
import SpatialRoom from "../../src/components/voice/spatial/SpatialRoom.jsx";
import SpatialDockButton from "../../src/components/voice/spatial/SpatialDockButton.jsx";
import * as sv from "../../src/lib/spatialVoice.js";
import * as vg from "../../src/lib/voiceGain.js";
import * as view from "../../src/lib/spatialRoomView.js";

function t(key, vars) {
  const path = String(key).replace(/^sv3d\./, "").split(".");
  let v = SV3D_TR;
  for (const p of path) v = v && typeof v === "object" ? v[p] : undefined;
  let s = typeof v === "string" ? v : String(key);
  if (vars) for (const [k, val] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(val));
  return s;
}

const PEOPLE = [
  { id: "u-mert", name: "Mert Aydın" },
  { id: "u-zeynep", name: "Zeynep Kaya" },
  { id: "u-elif", name: "Elif Şahin" },
  { id: "u-can", name: "Can Demir" },
  { id: "u-ece", name: "Ece Yıldız" },
  { id: "u-burak", name: "Burak Tan" },
];
const ME = { id: "u-demir", username: "demir", displayName: "Demir" };

// Speaking voices: an oscillator per "speaking" person (Zeynep, and Can in frame 3).
const audio = { ctx: null, streams: new Map() };
function voiceStream(id) {
  if (!audio.ctx) audio.ctx = new AudioContext();
  if (audio.streams.has(id)) return audio.streams.get(id);
  const osc = audio.ctx.createOscillator();
  osc.frequency.value = 220;
  const g = audio.ctx.createGain();
  g.gain.value = 0;
  const dest = audio.ctx.createMediaStreamDestination();
  osc.connect(g).connect(dest);
  osc.start();
  const entry = { stream: dest.stream, gain: g };
  audio.streams.set(id, entry);
  return entry;
}

window.__sv = sv;
window.__vg = vg;
window.__view = view;
window.__speak = (id, on) => {
  const e = voiceStream(id);
  e.gain.gain.value = on ? 0.6 : 0;
};

function Dock({ open, onToggle }) {
  return (
    <div className="hx-dock">
      {["mic", "head", "cam", "share"].map((k) => (
        <span key={k} className="hx-cb" />
      ))}
      <SpatialDockButton className="hx-cb hx-cb-btn" open={open} onToggle={onToggle} size={22} />
      <span className="hx-cb is-red" />
    </div>
  );
}

function App() {
  const params = new URLSearchParams(location.search);
  const people = useMemo(
    () => PEOPLE.map((p) => ({ ...p, user: { id: p.id, username: p.name, displayName: p.name }, stream: voiceStream(p.id).stream, muted: false })),
    []
  );
  const [open, setOpen] = useState(params.get("open") !== "0");
  return (
    <LocaleContext.Provider value={{ locale: "tr", t, setLocale: () => {}, locales: [] }}>
      <div className="hx-desk">
        <div className="hx-tbar">descall</div>
        <div className="hx-rail" />
        <div className="hx-side" />
        <div className="hx-dockl" />
        <div className="hx-main" data-testid="main">
          {open ? <SpatialRoom people={people} me={ME} onClose={() => setOpen(false)} /> : <div className="hx-grid" />}
          <Dock open={open} onToggle={() => setOpen((v) => !v)} />
        </div>
      </div>
    </LocaleContext.Provider>
  );
}

createRoot(document.getElementById("root")).render(<App />);
