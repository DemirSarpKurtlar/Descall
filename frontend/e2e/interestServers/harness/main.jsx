/* "Deneyimini kişiselleştir" harness (interest servers, draft A). The real PersonalizeFlow over a
   plain stand-in backdrop; every /api request is answered by capture.cjs (Playwright routes)
   with synthetic data scored by the real backend model. */
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../../src/styles/design-tokens.css";
import "../../../src/styles/interest-servers.css";
import { LocaleProvider } from "../../../src/context/LocaleContext.jsx";
import { setToken } from "../../../src/lib/storage.js";
import { getPersonalize } from "../../../src/api/interestServers.js";
import PersonalizeFlow from "../../../src/components/onboarding/personalize/PersonalizeFlow.jsx";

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

createRoot(document.getElementById("root")).render(
  <LocaleProvider>
    <App />
  </LocaleProvider>,
);
