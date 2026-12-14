// Owner report (Dec 2026): sometimes only Genel Bakış loaded in the admin panel. One failed
// /me/permissions left the menu at ["overview"] for good. Guards the retry in
// useAdminPermissions (AdminPanel.jsx) and the 503 the server answers on a failed read.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const panel = readFileSync(join(here, "AdminPanel.jsx"), "utf8");
const route = readFileSync(join(here, "../../../backend/routes/adminStaff.js"), "utf8");
const perms = readFileSync(join(here, "../../../backend/lib/adminPermissions.js"), "utf8");

let failed = 0;
const check = (cond, msg) => {
  if (cond) console.log(`ok - ${msg}`);
  else { failed += 1; console.error(`not ok - ${msg}`); }
};

const hook = panel.slice(panel.indexOf("function useAdminPermissions"), panel.indexOf("function readAdminLayout"));
check(hook.length > 0, "useAdminPermissions found");
const onFail = hook.slice(hook.indexOf(".catch("));
check(/setTimeout\([^)]*load/.test(onFail) || /setTimeout\(\(\) => loadRef\.current/.test(onFail), "a failed request schedules another one");
check(/permissionRetryDelay\(/.test(onFail), "the retry backs off");
check(/addEventListener\("focus"/.test(hook) && /addEventListener\("online"/.test(hook), "focus and back online ask again");
check(/socket\.on\("connect"/.test(hook), "a socket reconnect asks again");
check(/sessionStorage\.setItem\(PERM_CACHE_KEY/.test(hook), "the last good list is kept for the session");
check(/clearTimeout\(timer\.current\)/.test(hook), "the retry timer is cleared on unmount");

const delays = [...panel.matchAll(/PERM_RETRY_MS = \[([^\]]+)\]/g)].map((m) => m[1].split(",").map((x) => Number(x.trim())));
check(delays.length === 1 && delays[0].every((n, i, a) => i === 0 || n >= a[i - 1]) && delays[0].at(-1) <= 60000, "retry delays grow and stay under a minute");

check(/PERMISSIONS_UNAVAILABLE/.test(route) && /status\(503\)/.test(route), "/me/permissions answers 503 on a failed read");
check(/PERMISSIONS_UNAVAILABLE/.test(perms), "the section check answers 503 on a failed read, not 403");

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("adminPermissionsRetry selftest: ok");
