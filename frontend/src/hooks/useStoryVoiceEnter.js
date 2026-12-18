/**
 * Story stickers polish (owner pick 18 Dec 2026, draft C voice invite): "Sese gir" on a live
 * invite. The story viewer closes and sends `descall:story-voice-enter` { user: owner }; here the
 * app takes you to the owner (lib/stories/voiceInvite.js voiceEnterPlan):
 *   - the owner is in a server voice channel you can see -> open it and join;
 *   - otherwise -> open the DM with the owner and ring them (voice);
 *   - already with them -> nothing; in another call -> a toast (never drops your call).
 * Mic permission is asked by the join / call itself, after this tap (never at load).
 */
import { useEffect, useRef } from "react";
import { voiceEnterPlan } from "../lib/stories/voiceInvite.js";
import { directPath } from "../lib/appRoutes.js";

export default function useStoryVoiceEnter({ call, groupCall, serverVoice, servers, friends, navigate, toast, t }) {
  const live = useRef({});
  live.current = { call, groupCall, serverVoice, servers, friends, navigate, toast, t };
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const on = (e) => {
      const user = e?.detail?.user;
      if (!user?.id) return;
      const L = live.current;
      const plan = voiceEnterPlan(user.id, {
        voiceStatesByServer: L.serverVoice?.voiceStatesByServer,
        servers: L.servers,
        callMode: L.call?.mode || "idle",
        callPeerId: L.call?.peer?.id || null,
        inGroupCall: Boolean(L.groupCall?.isInCall),
        activeChannelId: L.serverVoice?.activeChannelId || null,
      });
      if (plan.kind === "here" || plan.kind === "none") return;
      if (plan.kind === "busy") {
        L.toast?.(L.t("stkp.voice.busy"), "info");
        return;
      }
      if (plan.kind === "channel") {
        L.navigate?.(`/servers/${encodeURIComponent(plan.serverId)}/${encodeURIComponent(plan.channel.id)}`);
        Promise.resolve(L.serverVoice?.join?.(plan.serverId, plan.channel)).catch(() => L.toast?.(L.t("stkp.voice.noCall"), "error"));
        return;
      }
      const friend = (L.friends || []).find((f) => f && String(f.id) === String(user.id)) || user;
      if (typeof L.call?.startCall !== "function") {
        L.toast?.(L.t("stkp.voice.noCall"), "error");
        return;
      }
      if (friend.username) L.navigate?.(directPath(friend));
      Promise.resolve(L.call.startCall(friend, "voice")).catch(() => L.toast?.(L.t("stkp.voice.noCall"), "error"));
    };
    window.addEventListener("descall:story-voice-enter", on);
    return () => window.removeEventListener("descall:story-voice-enter", on);
  }, []);
}
