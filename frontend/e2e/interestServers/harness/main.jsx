/* "Deneyimini kişiselleştir" harness (interest servers, draft A). The real PersonalizeFlow over a
   plain stand-in backdrop; every /api request is answered by capture.cjs (Playwright routes)
   with synthetic data scored by the real backend model. */
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../../src/styles/design-tokens.css";
import "../../../src/styles/overlay.css";
import "../../../src/styles/frost.css";
import "../../../src/styles/interest-servers.css";
import { LocaleProvider } from "../../../src/context/LocaleContext.jsx";
import { setToken } from "../../../src/lib/storage.js";
import { getPersonalize } from "../../../src/api/interestServers.js";
import PersonalizeFlow from "../../../src/components/onboarding/personalize/PersonalizeFlow.jsx";
import PersonalizeHost from "../../../src/components/onboarding/personalize/PersonalizeHost.jsx";

const q = new URLSearchParams(location.search);
try {
  localStorage.setItem("descall_language", q.get("lang") || "tr");
} catch {
  /* ignore */
}
setToken("harness-token");
const theme = q.get("theme") === "light" ? "light" : "dark";
const phone = q.get("mode") === "phone";
document.documentElement.setAttribute("data-theme", theme);
if (q.get("solid") === "1") document.documentElement.classList.add("a11y-solid");
document.body.style.margin = "0";
document.body.style.fontFamily = 'Inter, "Segoe UI", system-ui, sans-serif';
document.body.style.background = theme === "light" ? "#e9ecf5" : "#07080f";
document.body.style.color = theme === "light" ? "#14161c" : "#eef1fb";

/** ?host=1: the real PersonalizeHost (automatic open, claim, the older accounts' invite card). */
function Host() {
  const [closed, setClosed] = useState(null);
  return (
    <>
      <div className="isv-harness-app" aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <i key={i} />
        ))}
      </div>
      {closed ? <div id="isv-closed">{JSON.stringify(closed)}</div> : null}
      <PersonalizeHost meId="harness-user" ready inWindow={false} isMobile={phone} legacyDelayMs={Number(q.get("delay") || 0)} onClosed={(r) => setClosed(r || {})} />
    </>
  );
}

function App() {
  const [initial, setInitial] = useState(null);
  const [closed, setClosed] = useState(null);
  useEffect(() => {
    getPersonalize({ suggestions: false }).then(setInitial, (err) => setInitial({ error: String(err?.message || err) }));
  }, []);
  if (closed) return <div id="isv-closed">{JSON.stringify(closed)}</div>;
  if (!initial || initial.error) return <div id="isv-wait">{initial?.error || "..."}</div>;
  return (
    <PersonalizeFlow
      initial={initial}
      isMobile={phone}
      startAt={q.get("start") || null}
      firstWeek={q.get("first") !== "0"}
      onClose={(r) => setClosed(r || {})}
      onJoined={(ids) => { window.__isvJoined = ids; }}
      onHome={() => { window.__isvHome = (window.__isvHome || 0) + 1; }}
    />
  );
}

if (q.get("host") === "1") {
  const st = document.createElement("style");
  st.textContent = `.isv-harness-app{display:flex;flex-direction:column;gap:14px;padding:24px}.isv-harness-app i{display:block;height:54px;max-width:760px;border-radius:14px;background:${theme === "light" ? "rgba(18,19,26,.07)" : "rgba(255,255,255,.05)"}}`;
  document.head.appendChild(st);
}

createRoot(document.getElementById("root")).render(
  <LocaleProvider>
    {q.get("host") === "1" ? <Host /> : <App />}
  </LocaleProvider>,
);
