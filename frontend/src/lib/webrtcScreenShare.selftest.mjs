/**
 * Lightweight regression checks for group screen-share classification / glare helpers.
 * Run: node frontend/src/lib/webrtcScreenShare.selftest.mjs
 */
import {
  isRemoteScreenVideoTrack,
  buildDisplayMediaConstraints,
  liveMeshScreenLinks,
  retuneMeshScreenSenders,
} from "./webrtcScreenShare.js";
import { MESH_COPY_FLOOR, screenMaxBitrate } from "./screenShareCodec.js";
import { applyRemoteOffer, isPolitePeer } from "./webrtcNegotiation.js";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const videoScreen = { kind: "video", label: "screen:0:0" };
const videoCam = { kind: "video", label: "Integrated Camera" };

assert(isRemoteScreenVideoTrack(videoScreen, {}), "screen label");
assert(!isRemoteScreenVideoTrack(videoCam, {}), "camera not screen by default");
assert(
  isRemoteScreenVideoTrack(
    { kind: "video", label: "Visual Studio Code", getSettings: () => ({ displaySurface: "window" }) },
    {}
  ),
  "displaySurface marks a window capture"
);
assert(
  !isRemoteScreenVideoTrack(videoCam, {
    announcement: { streamId: "screen-1", videoMid: "v", audioMid: null },
  }),
  "expecting a share does not classify the camera as the screen"
);
assert(
  isRemoteScreenVideoTrack(videoCam, {
    streamId: "screen-1",
    announcement: { streamId: "screen-1", videoMid: "v", audioMid: null },
  }),
  "signaled stream id marks the display track"
);
assert(
  !isRemoteScreenVideoTrack(videoCam, { rawStream: null }),
  "missing rawStream must not imply screen"
);

const main = {
  id: "main",
  getVideoTracks: () => [videoCam],
  getAudioTracks: () => [{ kind: "audio" }],
};
const micOnly = {
  id: "mic",
  getVideoTracks: () => [],
  getAudioTracks: () => [{ kind: "audio" }],
};
const cameraMs = {
  id: "cam",
  getVideoTracks: () => [videoCam],
  getAudioTracks: () => [],
};
const screenMs = {
  id: "screen",
  getVideoTracks: () => [videoScreen],
  getAudioTracks: () => [],
};
assert(
  !isRemoteScreenVideoTrack(videoCam, {
    rawStream: cameraMs,
    announcement: { streamId: "screen", videoMid: "v", audioMid: null },
  }),
  "camera on its own stream is not a screen"
);
assert(
  isRemoteScreenVideoTrack(videoScreen, {
    rawStream: screenMs,
    mainRemoteStream: main,
  }),
  "screen label still wins on a distinct stream"
);
assert(
  isRemoteScreenVideoTrack(
    { kind: "video", label: "FaceTime", getSettings: () => ({ displaySurface: "monitor" }) },
    { rawStream: cameraMs, mainRemoteStream: micOnly }
  ),
  "displaySurface marks a capture"
);

assert(isPolitePeer("a", "b") === true, "polite lower id");
assert(isPolitePeer("b", "a") === false, "impolite higher id");

const constraints = buildDisplayMediaConstraints({ width: 1280, height: 720, fps: 20 });
assert(!("displaySurface" in (constraints.video || {})), "desktop default omits displaySurface (full picker)");
assert(constraints.preferCurrentTab === false, "preferCurrentTab false (survives background)");
assert(!("max" in (constraints.video.width || {})), "no hard max width");
assert(constraints.audio && typeof constraints.audio === "object", "request display audio constraints");
assert(constraints.systemAudio === "include", "allow system audio selection");

const tabFirst = buildDisplayMediaConstraints({
  width: 1280,
  height: 720,
  fps: 20,
  preferTab: true,
});
assert(tabFirst.video.displaySurface === "browser", "preferTab true → browser");

const monitorFirst = buildDisplayMediaConstraints({
  width: 1280,
  height: 720,
  fps: 20,
  preferTab: false,
});
assert(!("displaySurface" in (monitorFirst.video || {})), "preferTab false → omit surface (full picker)");
assert(monitorFirst.preferCurrentTab === false, "never lock current tab");

// ---- every mesh copy is re-capped when a viewer joins or leaves (one uplink for all)
{
  const makeSender = (height = 1080) => {
    let params = { encodings: [{}] };
    const track = { kind: "video", readyState: "live", contentHint: "motion", getSettings: () => ({ height, width: Math.round(height * 16 / 9) }) };
    return {
      track,
      getParameters: () => JSON.parse(JSON.stringify(params)),
      setParameters: async (next) => {
        params = next;
      },
      enc: () => params.encodings[0],
    };
  };
  const peer = (sender, state = "connected") => ({ pc: { connectionState: state, signalingState: "stable", getTransceivers: () => [] }, screenSender: sender });
  const a = makeSender();
  const b = makeSender();
  const c = makeSender();
  const closed = makeSender();
  const ended = makeSender();
  ended.track.readyState = "ended";
  const peers = [peer(a), peer(b), peer(c), peer(closed, "closed"), peer(ended), { pc: {} }, null];
  assert(liveMeshScreenLinks(peers).length === 3, "only live copies count");
  await retuneMeshScreenSenders(peers);
  const three = screenMaxBitrate({ resolution: "1080p", fps: 30, peerCount: 3, transport: "mesh" });
  for (const s of [a, b, c]) {
    assert(s.enc().maxBitrate === three, `3 copies: each capped at ${three}, got ${s.enc().maxBitrate}`);
    assert(s.enc().scaleResolutionDownBy === 1.5, "3 copies of 1080p are drawn at 720p");
    assert(s.enc().priority === "high", "screen copy keeps its priority");
    assert(!s.enc().scalabilityMode, "mesh copy: no SVC mode");
  }
  assert(closed.enc().maxBitrate === undefined, "a closed link is left alone");
  // One viewer leaves: the two left get the uplink share back and their full size.
  await retuneMeshScreenSenders([peer(a), peer(b)]);
  const two = screenMaxBitrate({ resolution: "1080p", fps: 30, peerCount: 2, transport: "mesh" });
  assert(a.enc().maxBitrate === two && b.enc().maxBitrate === two, "2 copies: re-capped upward");
  assert(a.enc().scaleResolutionDownBy === 1, "2 copies: back to the picked size");
  assert(two * 2 <= screenMaxBitrate({ resolution: "1080p", fps: 30, peerCount: 1 }) + 1000, "2 copies together stay within one stream");
  assert(three >= MESH_COPY_FLOOR, "floor respected");
}

console.log("webrtcScreenShare.selftest.mjs: ok");
