/**
 * Opens the Davet merdiveni page (draft A) from anywhere: the desk-nav row, the invite card,
 * Ayarlar, a toast, the /friends/invite link. InviteCenterHost listens: the new desktop
 * navigation shows it in the main area (/friends/invite), every other layout as a window
 * (desktop) or a full page under the tab bar (phones). An open asked for before the host is
 * mounted (a cold start on /friends/invite) waits for it.
 */
export const OPEN_INVITE_LADDER_EVENT = "descall:open-invite-ladder";
export const INVITE_LADDER_PATH = "/friends/invite";

let listening = 0;
let pending = false;

export function openInviteLadder() {
  if (!listening) pending = true;
  try {
    window.dispatchEvent(new CustomEvent(OPEN_INVITE_LADDER_EVENT));
  } catch {
    /* no window */
  }
}

/** The host registers itself; returns the open that waited for it (once). */
export function listenInviteLadder() {
  listening += 1;
  const was = pending;
  pending = false;
  return {
    pending: was,
    stop() {
      listening = Math.max(0, listening - 1);
    },
  };
}
