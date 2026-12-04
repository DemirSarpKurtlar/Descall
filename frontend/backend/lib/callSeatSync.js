"use strict";

/**
 * A call seat was written in place (join / leave / rejoin): publish the call to
 * the other nodes now instead of on the next replication watch tick (250 ms).
 * With the PC node live the other side of a call can sit on the other node, and
 * its signaling relay checks seats against its own copy of the call
 * (lib/signalSerial.js waitForSeat). See lib/cluster/replica.js `touch`.
 * Single node / KV away: nothing happens. Never throws.
 */
const cluster = require("./cluster");

function touchCall(name, key) {
  if (key === undefined || key === null) return;
  try {
    cluster.touch(name, key);
  } catch {
    /* replication is best effort; the watch tick still runs */
  }
}

module.exports = {
  groupCallSeatChanged: (groupId) => touchCall("groupCalls", groupId),
  serverVoiceSeatChanged: (channelId) => touchCall("serverCalls", channelId),
};
