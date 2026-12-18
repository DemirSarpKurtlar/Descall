// Guards the toast lifetime wiring in ToastContext.jsx ("takılı bildirim", Dec 2026).
// The card creates its countdown in one effect and starts / pauses it in a layout
// effect. React runs every layout effect before any passive one, so when the countdown
// was made in a useEffect the start effect found nothing on mount (and the old, already
// stopped countdown after a duplicate refresh): the newest toast never left the screen.
// The countdown must be created in a useLayoutEffect declared BEFORE the start effect.
// Run: node src/context/toastLifetime.selftest.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, "ToastContext.jsx"), "utf8");
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) fails += 1; };

const card = src.slice(src.indexOf("const ToastCard"), src.indexOf("export function ToastProvider"));
check(card.length > 0, "ToastCard found");
const create = card.indexOf("createCountdown(");
const start = card.indexOf("cur.cd.start()");
check(create > 0 && start > 0, "countdown is created and started inside ToastCard");
const hookBefore = (at) => {
  const head = card.slice(0, at);
  const m = [...head.matchAll(/\b(useEffect|useLayoutEffect)\s*\(/g)].pop();
  return m ? m[1] : null;
};
check(hookBefore(create) === "useLayoutEffect", `the countdown is made in a useLayoutEffect (found ${hookBefore(create)})`);
check(hookBefore(start) === "useLayoutEffect", `the countdown is started in a useLayoutEffect (found ${hookBefore(start)})`);
check(create < start, "the effect that makes the countdown is declared before the one that starts it");

if (fails) { console.error(`toastLifetime.selftest: ${fails} failure(s)`); process.exit(1); }
console.log("toastLifetime.selftest: OK");
