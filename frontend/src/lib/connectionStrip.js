/**
 * Connection pill above the composer (components/chat/ConnectionStrip.jsx).
 * Phases: "ok" (nothing shown), "lost" (offline / reconnecting), "back"
 * ("Reconnected" for CONN_BACK_MS, then "ok").
 */

/** A drop shorter than this shows nothing (mobile network hand-overs, deploys). */
export const CONN_LOST_DELAY_MS = 1500;
/** How long "Reconnected" stays after a drop that was shown. */
export const CONN_BACK_MS = 1800;

/** Next phase when the connection is checked (`up`: socket connected and the device online). */
export function connectionStripPhase(prev, { up }) {
  if (!up) return "lost";
  if (prev === "lost") return "back";
  return prev === "back" ? "back" : "ok";
}
