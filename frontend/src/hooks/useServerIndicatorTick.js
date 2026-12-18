import { useEffect, useState, useSyncExternalStore } from "react";
import { serverMentionsVersion, subscribeServerMentions } from "../lib/serverMentions.js";
import { subscribeServerMutes } from "../components/servers/hub/serverMute.js";
import { subscribeChannelMutes } from "../lib/serverChannelMutes.js";

/**
 * A number that changes whenever a server indicator input outside React state changes:
 * mention counts (lib/serverMentions.js), server mutes (hub/serverMute.js, also when a timed
 * mute ends) and channel / category mutes (lib/serverChannelMutes.js). Put it in the deps of
 * a memo that calls lib/deskRail.js serverTileState / serversTabState.
 */
export function useServerIndicatorTick() {
  const mentions = useSyncExternalStore(subscribeServerMentions, serverMentionsVersion, serverMentionsVersion);
  const [mutes, setMutes] = useState(0);
  useEffect(() => {
    const bump = () => setMutes((n) => n + 1);
    const a = subscribeServerMutes(bump);
    const b = subscribeChannelMutes(bump);
    return () => {
      a();
      b();
    };
  }, []);
  return `${mentions}:${mutes}`;
}
