import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import TransientTopHint from "../ui/TransientTopHint.jsx";
import { MotionConfig, motion, useReducedMotion } from "framer-motion";
import { copyText } from "../../lib/copyText";
import { createPortal } from "react-dom";
import {
  HeadphoneOff,
  Headphones,
  Lock,
  LogIn,
  LogOut,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  MoreHorizontal,
  Radio,
  Users,
  Video,
  VideoOff,
  Volume2,
  Crown,
} from "../ui/Icon.jsx";
import { Avatar } from "../ui/Avatar";
import { useT } from "../../context/LocaleContext";
import { useToast } from "../../context/ToastContext";
import { resolveDisplayName } from "../../lib/userProfile";
import { serverHasPermission, serverPermissionsLoaded } from "../../lib/serverPermissions";
import { useChannelPerms, channelHasPermission, channelPermsKnown } from "../../lib/channelPermissions";
import useVoiceActivity from "../../hooks/useVoiceActivity";
import VoiceActivityMeter from "../../premium/ui/VoiceActivityMeter.jsx";
import { setPinnedVoiceUser } from "../../premium/audio/pinnedUser.js";
import useHeldSpeaking from "../../hooks/useHeldSpeaking";
import SpeakingRings from "../voice/SpeakingRings";
import { VoiceJoinChip, VoiceTileSkin, voiceTileHostClass, voiceTileHostStyle } from "../voice/VoiceCosmetics.jsx";
import { isNoiseSuppressionEnabled } from "../../lib/noiseSuppression";
import { participantVolumePercent } from "../../lib/voiceProfile";
import { nextShareSelection, visibleScreenStream } from "../../lib/screenShareTracks";
import { REDUCED_MOTION_FADE, SPRINGS, framerSpring } from "../../lib/fluid/springs";
import RemoteScreenAudioSink from "../call/RemoteScreenAudioSink";
import ShareFilmstrip from "../voice/ShareFilmstrip";
import { NetChip, NetTileExtras } from "../connectionBar/ConnectionBar.jsx";
import GlassVolumeSlider from "../ui/GlassVolumeSlider";
import VoiceMemberContextMenu from "./VoiceMemberContextMenu";
import ConversationStart, { VoiceSeats } from "../chat/ConversationStart";
import { DockDeviceSlot } from "../call/DevicePicker";
import { inputMenuGroups, outputMenuGroups } from "../../lib/callDeviceMenus";
import { screenShareUnavailableOnIos } from "../../lib/webrtcScreenShare";
import { useScreenShareCapability } from "../../lib/iosScreenBroadcast";
import { anchorFromRect } from "../../lib/iosScreenBroadcastModel";
import IosBroadcastShareChip from "../voice/IosBroadcastShareChip";
import ScreenShareQualityPanel from "../voice/ScreenShareQualityPanel";
import { useVideoPresence } from "../../hooks/useVideoPresence";
import { mirrorLocalPreview, shouldMirrorLocal, streamCameraTrack } from "../../lib/cameraFacing";
import useCameraMirrorPref from "../../hooks/useCameraMirrorPref";
import { World3DButton, World3DStage, useWorld3DAvailable } from "../../world3d/World3DLauncher.jsx";
import { subscribeActiveSpeakers } from "../../lib/activeSpeakers";
import { SOCKET_URL } from "../../config/api";
import { getToken } from "../../lib/storage";
import { bindLiveKitVideo } from "../../lib/liveKitVideoBinding";
import { mergeVoiceRoster } from "../../lib/voiceRoster";
import { VOICE_GRID_FIT_FROM, avatarSizeFor, fitVoiceGrid, gridBand, sameVoiceGridFit } from "../../lib/voiceGridLayout";
import { contextMenuPoint } from "../../lib/contextMenuPlacement";
import { useRumView } from "../../lib/perf/useRumTiming.js";
import { channelDisplayName, serverDisplayName } from "../../lib/serverL10n.js";
import InviteStrip from "../invites/InviteStrip.jsx";
import SpatialRoom from "../voice/spatial/SpatialRoom.jsx";
import SpatialDockButton from "../voice/spatial/SpatialDockButton.jsx";
import { getSpatialState, setSpatialEnabled, spatialSupported } from "../../lib/spatialVoice.js";
import { VOICE_ALONE_MS, isDismissed as inviteStripDismissed, voiceStripState } from "../../lib/inviteStrip.js";
import { isTempCreator, isTempRoom, requestTempRoomOpen } from "../../lib/tempVoiceRooms.js";
import { LazyWhiteboardStage as WhiteboardStage, WhiteboardDockButton, WhiteboardPersonTile } from "../whiteboard/WhiteboardDock.jsx";
import { useWhiteboard, useWhiteboardScope } from "../../lib/whiteboard/session.js";
import { useIsNarrowViewport } from "../../lib/useIsNarrowViewport";
import { shareTargets } from "../../lib/whiteboard/share.js";

/**
 * 10+ people: measure the room and pick equal tiles that fill it
 * (lib/voiceGridLayout.js). State only changes when the layout does.
 */
function useVoiceGridFit(gridEl, count, enabled) {
  const [fit, setFit] = useState(null);
  useEffect(() => {
    if (!enabled || !gridEl) {
      setFit(null);
      return undefined;
    }
    const measure = () => {
      const flow = gridEl.firstElementChild;
      const style = flow && typeof getComputedStyle === "function" ? getComputedStyle(flow) : null;
      const next = fitVoiceGrid({
        count,
        width: gridEl.clientWidth,
        height: gridEl.clientHeight,
        gap: style ? parseFloat(style.columnGap || style.gap) || 12 : 12,
        padding: style ? parseFloat(style.paddingLeft) || 16 : 16,
      });
      setFit((prev) => (sameVoiceGridFit(prev, next) ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(gridEl);
    return () => ro.disconnect();
  }, [gridEl, count, enabled]);
  return enabled ? fit : null;
}

/** Report this <video> to LiveKit adaptiveStream (size + on/off screen). */
function useLiveKitVideoBinding(ref, stream, remountKey) {
  useEffect(() => bindLiveKitVideo(ref.current, stream), [ref, stream, remountKey]);
}

function TileFullscreenVideo({ stream }) {
  const ref = useRef(null);
  useLiveKitVideoBinding(ref, stream);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.muted = true;
    if (el.srcObject !== stream) el.srcObject = stream || null;
    el.play?.().catch(() => {});
  }, [stream]);
  return <video ref={ref} className="server-voice-screen-video" autoPlay playsInline muted />;
}

function streamHasLiveVideo(stream) {
  return Boolean(
    stream?.getVideoTracks?.()?.some((t) => t && t.readyState === "live" && !t.muted)
  );
}

function streamHasLiveAudio(stream) {
  return Boolean(
    stream?.getAudioTracks?.()?.some((t) => t && t.readyState !== "ended")
  );
}

/** Touch screens (iPhone, iPad, touch laptops in tablet mode) say "tap", not "click". */
function isCoarsePointer() {
  try {
    return typeof window !== "undefined" && Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
  } catch {
    return false;
  }
}

/** Must run inside the click. Fullscreen requests outside the gesture are rejected. */
function presentScreenFullscreen(root, onFallback) {
  const video =
    root?.querySelector?.(".server-voice-screen-video") ||
    root?.querySelector?.(".server-voice-tile-video");
  // iPadOS reports a Macintosh user agent; touch points tell it apart from a Mac.
  const isiOS =
    typeof navigator !== "undefined" &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent || "") ||
      (/Macintosh/.test(navigator.userAgent || "") && (navigator.maxTouchPoints || 0) > 1));
  if (isiOS && typeof video?.webkitEnterFullscreen === "function") {
    try {
      video.webkitEnterFullscreen();
      return "video";
    } catch {
      /* page overlay below */
    }
  }
  const target = document.documentElement;
  if (typeof target?.requestFullscreen === "function" && !document.fullscreenElement && !document.webkitFullscreenElement) {
    target.requestFullscreen().catch(() => {});
  }
  onFallback?.();
}

function sameTile(prev, next) {
  if (
    prev.compact !== next.compact ||
    prev.isStage !== next.isStage ||
    prev.count !== next.count ||
    prev.youLabel !== next.youLabel ||
    prev.avatarSize !== next.avatarSize ||
    prev.onOpenMenu !== next.onOpenMenu ||
    prev.onExpandShare !== next.onExpandShare ||
    prev.roomOwner !== next.roomOwner
  ) {
    return false;
  }
  const a = prev.tile;
  const b = next.tile;
  if (a === b) return true;
  return (
    a?.id === b?.id &&
    a?.label === b?.label &&
    a?.muted === b?.muted &&
    a?.deafened === b?.deafened &&
    a?.sharing === b?.sharing &&
    a?.cameraOn === b?.cameraOn &&
    a?.cameraStream === b?.cameraStream &&
    a?.audioStream === b?.audioStream &&
    a?.isLocal === b?.isLocal &&
    a?.linkQuality === b?.linkQuality &&
    a?.member === b?.member &&
    a?.member?.stageRole === b?.member?.stageRole &&
    a?.member?.requestedToSpeak === b?.member?.requestedToSpeak
  );
}

const VoiceTile = memo(function VoiceTile({
  tile,
  compact = false,
  count = 1,
  avatarSize = 0,
  youLabel = "",
  isStage = false,
  onOpenMenu,
  onExpandShare,
  roomOwner = false,
}) {
  const t = useT();
  const mirrorPref = useCameraMirrorPref();
  const videoRef = useRef(null);
  const [tileEl, setTileEl] = useState(null);
  const cameraStream = tile.cameraStream || null;
  // Same detector as before; its level also feeds the Descall+ activity meter.
  const vad = useVoiceActivity(tile.audioStream, {
    muted: Boolean(tile.muted),
    observeEl: tileEl,
  });
  const speakingRaw = vad.speaking;
  // Hold the off-edge so VAD flapping can't blink the speaking state.
  const heldSpeaking = useHeldSpeaking(speakingRaw && !tile.muted);
  const speaking = tile.muted ? false : heldSpeaking;
  const name = tile.label || "User";
  // LiveKit camera mute keeps the track "live" but stops frames (muted):
  // show the avatar again instead of a black frame (lib/videoPresence.js).
  const presence = useVideoPresence(cameraStream, { cameraOn: tile.isLocal ? null : tile.member?.cameraOn === false ? false : null });
  // Remote video stays mounted while its track is not ended, even with no
  // frames: LiveKit pauses an off-screen tile (adaptiveStream), and an
  // unmounted <video> could never report it back on screen.
  const mountVideo = presence.mount && (tile.isLocal ? streamHasLiveVideo(cameraStream) : Boolean(cameraStream));
  const showVideo = mountVideo && presence.show;
  useLiveKitVideoBinding(videoRef, tile.isLocal ? null : cameraStream, mountVideo);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== cameraStream) el.srcObject = cameraStream || null;
    if (cameraStream && showVideo) el.play?.().catch(() => {});
  }, [cameraStream, showVideo, mountVideo]);

  const openMenu = (event) => {
    if (!tile.member) return;
    event.preventDefault();
    event.stopPropagation();
    onOpenMenu?.({
      user: tile.member,
      isSelf: Boolean(tile.isLocal),
      channelId: tile.channelId,
      sharing: Boolean(tile.sharing),
      ...contextMenuPoint(event),
    });
  };

  const canExpandShare = Boolean(!tile.isLocal && onExpandShare && (tile.sharing || showVideo));
  const expandShare = (event) => {
    if (!canExpandShare) return;
    if (event.target.closest("button, a, input, label")) return;
    onExpandShare(tile.id, event.currentTarget);
  };

  return (
    <article
      ref={setTileEl}
      className={`server-voice-tile${showVideo ? " has-video" : ""}${voiceTileHostClass(tile.member, { video: showVideo })}${speaking ? " is-speaking" : ""}${tile.muted ? " is-muted" : ""}${compact ? " is-compact" : ""}${canExpandShare ? " is-share-target" : ""}${tile.sharing ? " is-screen-share" : ""}`}
      style={voiceTileHostStyle(tile.member, { video: showVideo })}
      onContextMenu={openMenu}
      onClick={expandShare}
    >
      {showVideo ? null : <VoiceTileSkin user={tile.member} />}
      {tile.isLocal ? null : <VoiceJoinChip userId={tile.id} name={name} />}
      {mountVideo ? (
        <video
          ref={videoRef}
          className={`server-voice-tile-video tile-video-layer${showVideo ? " is-shown" : ""}${tile.isLocal && mirrorLocalPreview(shouldMirrorLocal(streamCameraTrack(cameraStream)), mirrorPref) ?" is-local-mirror" : ""}`}
          aria-hidden={showVideo ? undefined : "true"}
          autoPlay
          playsInline
          muted
        />
      ) : null}
      {showVideo ? null : (
        <div className="server-voice-tile-avatar tile-avatar-layer">
          {/* "Taslak 1": steady ring + back light, sized to the avatar (see SpeakingRings). */}
          <span className="server-voice-tile-avcore">
            <SpeakingRings speaking={speaking} level={vad.level} />
            <Avatar
              name={name}
              size={avatarSize || avatarSizeFor(count, compact)}
              user={tile.member}
              animate="speaking"
              isSpeaking={speaking}
            />
          </span>
        </div>
      )}
      <div className="server-voice-tile-meta">
        <VoiceActivityMeter level={vad.level} muted={Boolean(tile.muted)} />
        {roomOwner ? <span className="tvr-crown" role="img" aria-label={t("tvr.list.owner")}><Crown size={13} weight="fill" /></span> : null}
        <span className="server-voice-tile-name">{name}</span>
        {tile.isLocal ? <span className="server-voice-you">{youLabel}</span> : null}
        {isStage && tile.member?.stageRole === "speaker" ? (
          <span className="server-stage-speaker-badge">{t("Speaker")}</span>
        ) : null}
        {isStage && tile.member?.requestedToSpeak ? (
          <span className="server-stage-request-badge">{t("Requested")}</span>
        ) : null}
        {/* Draft A "Kutucuk rozeti": four bars on the tag, click = detail card. */}
        <NetChip userId={tile.id} self={Boolean(tile.isLocal)} name={name} user={tile.member} seatNet={tile.member?.net} />
        <span className="server-voice-tile-flags">
          {speaking ? (
            <span role="img" className="server-voice-flag is-speak" title={t("Speaking")} aria-label={t("Speaking")}>
              <Mic size={13} aria-hidden />
            </span>
          ) : null}
          {tile.muted ? (
            <span
              role="img"
              className={`server-voice-flag is-muted${tile.member?.serverMuted ? " is-server" : ""}`}
              title={tile.member?.serverMuted ? t("svoice.serverMuted") : t("Muted")}
              aria-label={tile.member?.serverMuted ? t("svoice.serverMuted") : t("Muted")}
            >
              <MicOff size={13} aria-hidden />
            </span>
          ) : null}
          {tile.deafened ? (
            <span
              role="img"
              className={`server-voice-flag is-deaf${tile.member?.serverDeafened ? " is-server" : ""}`}
              title={tile.member?.serverDeafened ? t("svoice.serverDeafened") : t("Deafened")}
              aria-label={tile.member?.serverDeafened ? t("svoice.serverDeafened") : t("Deafened")}
            >
              <HeadphoneOff size={13} aria-hidden />
            </span>
          ) : null}
          {tile.sharing ? (
            <span role="img" className="server-voice-flag is-share" title={t("Share Screen")} aria-label={t("Share Screen")}>
              <Monitor size={13} aria-hidden />
            </span>
          ) : null}
          {tile.cameraOn && !showVideo ? (
            <span role="img" className="server-voice-flag is-cam" title={t("Camera")} aria-label={t("Camera")}>
              <Video size={13} aria-hidden />
            </span>
          ) : null}
        </span>
        {!tile.isLocal ? (
          <button
            type="button"
            className="server-voice-tile-more"
            aria-label={t("More")}
            onClick={openMenu}
          >
            <MoreHorizontal size={14} />
          </button>
        ) : null}
      </div>
      <NetTileExtras userId={tile.id} self={Boolean(tile.isLocal)} seatNet={tile.member?.net} />
    </article>
  );
}, sameTile);

/**
 * Multi-sharer screen stage, same UX as group/DM CallOverlay:
 * switch screens, volume, click-to-fullscreen.
 */
function ScreenShareCard({ sharer, label, volume, onVolumeChange, onOpen }) {
  const t = useT();
  const videoRef = useRef(null);
  const stream = sharer?.stream || null;
  useLiveKitVideoBinding(videoRef, sharer?.isLocal ? null : stream);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = true;
    if (el.srcObject !== stream) el.srcObject = stream || null;
    if (stream) el.play?.().catch(() => {});
  }, [stream]);

  return (
    <div className="server-voice-screen server-voice-screen-card" data-sharer-id={sharer.id}>
      <video ref={videoRef} className="server-voice-screen-video" autoPlay playsInline muted />
      {!streamHasLiveVideo(stream) && (
        <div className="server-voice-screen-waiting">{t("Waiting for screen…")}</div>
      )}
      <button
        type="button"
        className="server-voice-screen-hit"
        aria-label={label}
        onClick={(event) => {
          const root = event.currentTarget.closest(".server-voice-screen");
          if (presentScreenFullscreen(root) !== "video") onOpen?.();
        }}
      />
      <button
        type="button"
        className="server-voice-screen-badge is-button"
        onClick={(event) => {
          const root = event.currentTarget.closest(".server-voice-screen");
          if (presentScreenFullscreen(root) !== "video") onOpen?.();
        }}
      >
        <Monitor size={12} />
        <span>{label}</span>
      </button>
      {!sharer.isLocal && (
        <div
          className="server-voice-screen-volume g-vol-chip"
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <GlassVolumeSlider
            compact
            min={0}
            max={200}
            step={1}
            value={volume}
            label={t("Screen share volume")}
            onChange={(next) => onVolumeChange?.(next)}
          />
        </div>
      )}
    </div>
  );
}

function ServerScreenShareStage({
  sharers,
  volumes = {},
  onVolumeChange,
  sinkId = "",
  deafened = false,
  expandToken = 0,
  expandSharerId = null,
}) {
  const t = useT();
  const expandHint = isCoarsePointer() ? t("svoice.tapToExpand") : t("Click to expand");
  const [activeId, setActiveId] = useState(null);
  const [pinnedId, setPinnedId] = useState(null);
  // Descall+ Ultra per-user volume hotkeys act on the pinned participant.
  useEffect(() => {
    setPinnedVoiceUser(pinnedId);
    return () => setPinnedVoiceUser(null);
  }, [pinnedId]);
  const [shareLayout, setShareLayout] = useState("stage");
  const [expanded, setExpanded] = useState(false);
  const [aspectKey, setAspectKey] = useState("0x0");
  const prevIdsRef = useRef([]);
  const normalVideoRef = useRef(null);
  const expandedVideoRef = useRef(null);
  const sharersRef = useRef(sharers);
  sharersRef.current = sharers;
  const sharerKey = sharers.map((sharer) => String(sharer.id)).join("|");

  useEffect(() => {
    const ids = sharerKey ? sharerKey.split("|") : [];
    const next = nextShareSelection({
      ids,
      activeId,
      pinnedId,
      previousIds: prevIdsRef.current,
    });
    prevIdsRef.current = ids;
    if (next.activeId !== (activeId == null ? null : String(activeId))) setActiveId(next.activeId);
    if (next.pinnedId !== (pinnedId == null ? null : String(pinnedId))) setPinnedId(next.pinnedId);
    if (!ids.length) {
      setExpanded(false);
      if (shareLayout !== "stage") setShareLayout("stage");
      if (activeId != null) setActiveId(null);
      if (pinnedId != null) setPinnedId(null);
    }
  }, [sharerKey, activeId, pinnedId, shareLayout]);

  const active = sharers.find((sharer) => String(sharer.id) === String(activeId)) || sharers[0] || null;
  const screenStream = active?.stream || null;
  const remoteScreenStream = active?.isLocal ? null : screenStream;
  useLiveKitVideoBinding(normalVideoRef, remoteScreenStream, `${active?.id}-${aspectKey}-${shareLayout}-${expanded}`);
  useLiveKitVideoBinding(expandedVideoRef, expanded ? remoteScreenStream : null, `${active?.id}-${aspectKey}`);

  useEffect(() => {
    const track = screenStream?.getVideoTracks?.()[0];
    const settings = track?.getSettings?.() || {};
    const w = settings.width || 0;
    const h = settings.height || 0;
    if (w && h) setAspectKey(`${w}x${h}`);
  }, [screenStream]);

  const attachStream = useCallback((el, stream) => {
    if (!el) return;
    el.muted = true;
    if (!stream) {
      if (el.srcObject) el.srcObject = null;
      return;
    }
    if (el.srcObject !== stream) el.srcObject = stream;
    const playWhenReady = () => el.play().catch(() => {});
    const videoTracks = stream.getVideoTracks?.() || [];
    if (videoTracks.some((tr) => tr.muted || tr.readyState !== "live")) {
      videoTracks.forEach((tr) => {
        const prev = tr.onunmute;
        tr.onunmute = (ev) => {
          try {
            if (typeof prev === "function") prev.call(tr, ev);
          } catch {
            /* ignore */
          }
          playWhenReady();
        };
      });
    }
    playWhenReady();
  }, []);

  const normalVideoCallbackRef = useCallback(
    (el) => {
      normalVideoRef.current = el;
      if (el) attachStream(el, screenStream);
    },
    [screenStream, attachStream]
  );

  const expandedVideoCallbackRef = useCallback(
    (el) => {
      expandedVideoRef.current = el;
      if (el) attachStream(el, screenStream);
    },
    [screenStream, attachStream]
  );

  useEffect(() => {
    if (!expandToken || expandSharerId == null) return;
    const list = sharersRef.current || [];
    const index = list.findIndex((item) => String(item.id) === String(expandSharerId));
    if (index < 0) return;
    setActiveId(list[index].id);
    setExpanded(true);
  }, [expandToken, expandSharerId]);

  useEffect(() => {
    if (!expanded) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      setExpanded(false);
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  const closeExpanded = () => {
    setExpanded(false);
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const openExpanded = (event) => {
    const root = event.currentTarget.closest(".server-voice-screen");
    presentScreenFullscreen(root, () => setExpanded(true));
  };

  if (!sharers.length || !active) return null;

  const labelFor = (sharer) =>
    sharer?.isLocal
      ? t("Your Screen")
      : t("{name}'s Screen", { name: sharer?.username || t("Member") });
  const volumeFor = (sharer) => {
    const stored = volumes?.[String(sharer?.id)];
    return stored == null ? 100 : stored;
  };
  const label = labelFor(active);

  const audioSinks = sharers
    .filter((s) => !s.isLocal && s.stream)
    .map((s) => (
      <RemoteScreenAudioSink
        key={`screen-audio-${s.id}`}
        stream={s.stream}
        volume={volumeFor(s)}
        deafened={deafened}
        sinkId={sinkId}
      />
    ));

  if (shareLayout === "grid" && sharers.length > 1 && !expanded) {
    return (
      <div className="server-voice-screen-stage is-multi">
        {audioSinks}
        <div className="server-voice-screen-grid">
          {sharers.map((sharer) => (
            <ScreenShareCard
              key={sharer.id}
              sharer={sharer}
              label={labelFor(sharer)}
              volume={volumeFor(sharer)}
              onVolumeChange={(value) => onVolumeChange?.(sharer.id, value)}
              onOpen={() => {
                setActiveId(sharer.id);
                setShareLayout("stage");
              }}
            />
          ))}
        </div>
        <ShareFilmstrip
          sharers={sharers.map((sharer) => ({ ...sharer, label: labelFor(sharer) }))}
          activeId={active?.id}
          pinnedId={pinnedId}
          layout={shareLayout}
          onSelect={(id) => {
            setActiveId(id);
            setShareLayout("stage");
          }}
          onTogglePin={(id) => {
            setPinnedId((current) => (String(current) === String(id) ? null : id));
            setActiveId(id);
          }}
          onToggleLayout={() => setShareLayout("stage")}
        />
      </div>
    );
  }

  const fullscreen = expanded
    ? createPortal(
        <div
          className="server-voice-screen-expanded"
          onClick={closeExpanded}
        >
          <video
            key={`exp-${active.id}-${aspectKey}`}
            ref={expandedVideoCallbackRef}
            className="server-voice-screen-video"
            autoPlay
            playsInline
            muted
          />
          <div className="server-voice-screen-badge">
            <Monitor size={14} />
            <span>{label}</span>
          </div>
          {!active.isLocal && (
            <div
              className="server-voice-screen-volume is-expanded g-vol-chip"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <GlassVolumeSlider
                compact
                min={0}
                max={200}
                step={1}
                value={volumeFor(active)}
                label={t("Screen share volume")}
                onChange={(next) => onVolumeChange?.(active.id, next)}
              />
            </div>
          )}
          <TransientTopHint className="server-voice-screen-hint is-expanded">
            {t("Click anywhere to exit fullscreen")}
          </TransientTopHint>
        </div>,
        document.body
      )
    : null;

  return (
    <>
    <div className="server-voice-screen-stage">
      {audioSinks}

      <div className="server-voice-screen" data-sharer-id={active.id}>
        <video
          key={`${active.id}-${aspectKey}`}
          ref={normalVideoCallbackRef}
          className="server-voice-screen-video"
          autoPlay
          playsInline
          muted
        />

        {!streamHasLiveVideo(screenStream) && (
          <div className="server-voice-screen-waiting">{t("Waiting for screen…")}</div>
        )}

        <button
          type="button"
          className="server-voice-screen-hit"
          aria-label={expandHint}
          onClick={openExpanded}
        />

        <div className="server-voice-screen-badge">
          <Monitor size={12} />
          <span>{label}</span>
        </div>

        {!active.isLocal && (
          <div
            className="server-voice-screen-volume g-vol-chip"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <GlassVolumeSlider
              compact
              min={0}
              max={200}
              step={1}
              value={volumeFor(active)}
              label={t("Screen share volume")}
              onChange={(next) => onVolumeChange?.(active.id, next)}
            />
          </div>
        )}

        <TransientTopHint key={active.id} className="server-voice-screen-hint">{expandHint}</TransientTopHint>
      </div>

      {/* One share: the stage already shows it, a filmstrip would only repeat it. */}
      {sharers.length > 1 ? (
        <ShareFilmstrip
          sharers={sharers.map((sharer) => ({ ...sharer, label: labelFor(sharer) }))}
          activeId={active?.id}
          pinnedId={pinnedId}
          layout={shareLayout}
          onSelect={(id) => {
            setActiveId(id);
            if (shareLayout === "grid") setShareLayout("stage");
          }}
          onTogglePin={(id) => {
            setPinnedId((current) => (String(current) === String(id) ? null : id));
            setActiveId(id);
          }}
          onToggleLayout={() => setShareLayout((current) => (current === "grid" ? "stage" : "grid"))}
        />
      ) : null}
    </div>
    {fullscreen}
    </>
  );
}

/**
 * Server voice channel room.
 * Screen share keeps the group/DM controls: multi-sharer switch, volume, fullscreen.
 */
export default function ServerVoicePanel({
  channel,
  server,
  me,
  serverVoice,
}) {
  // Performans: samples taken here belong to "app/ses" (lib/perf/useRumTiming.js).
  useRumView("app/ses");
  const t = useT();
  const { toast } = useToast();
  const inThis =
    serverVoice?.isInVoice &&
    serverVoice.activeChannelId === channel?.id;
  // serverVoice.channelType is the channel you are connected to: it only speaks for this
  // view while you are in it (connected to a stage and looking at a voice room = voice).
  const isStage = channel?.type === "stage" || Boolean(inThis && serverVoice?.channelType === "stage");
  const isStageSpeaker = !isStage || serverVoice?.stageRole === "speaker";
  const state =
    serverVoice?.voiceStatesByServer?.[server?.id]?.[channel?.id] || null;
  // Live participants carry media; the server's seat list carries the real profile
  // (name, avatar, voice tile skin), also for seats with no media yet (lib/voiceRoster.js).
  const remoteMembers = useMemo(
    () => (inThis ? mergeVoiceRoster(serverVoice.participants || [], state?.members, { selfId: me?.id }) : state?.members || []),
    [inThis, serverVoice?.participants, state?.members, me?.id]
  );
  const count = inThis
    ? remoteMembers.length + 1
    : state?.memberCount || 0;
  // Temporary room (draft A): the owner's tile carries the crown.
  const tempOwnerId = isTempRoom(channel) ? channel.temp.ownerId : null;

  // This channel's bits (overwrites) once known, else the server-wide flags (server audit P2).
  const chanPerms = useChannelPerms(null, server?.id);
  const chanKnown = channelPermsKnown(chanPerms, channel?.id);
  const voicePermissionsReady =
    chanKnown || serverPermissionsLoaded(server) || Boolean(server?.isOwner);
  const chanCan = (key) =>
    chanKnown ? channelHasPermission(server, channel?.id, key, chanPerms) : serverHasPermission(server, key);
  const canConnect = voicePermissionsReady && chanCan("CONNECT");
  const canStream = voicePermissionsReady && chanCan("STREAM");
  const canPublishMedia = Boolean(serverVoice?.canSpeak && isStageSpeaker);
  const canVideo = Boolean(canStream && serverVoice?.canStream && canPublishMedia);

  const screenSharers = useMemo(() => {
    if (!inThis) return [];
    const list = [];
    if (
      serverVoice?.isScreenSharing &&
      (streamHasLiveVideo(serverVoice.screenStream) || streamHasLiveAudio(serverVoice.screenStream))
    ) {
      list.push({
        id: "local",
        username: resolveDisplayName(me) || me?.username || t("You"),
        stream: serverVoice.screenStream,
        isLocal: true,
      });
    }
    for (const p of serverVoice?.participants || []) {
      const stream = visibleScreenStream(p);
      if (!stream) continue;
      const live =
        p.isScreenSharing ||
        streamHasLiveVideo(stream) ||
        streamHasLiveAudio(stream);
      if (!live) continue;
      list.push({
        id: p.id,
        username: resolveDisplayName(p) || p.username || "Member",
        stream,
        isLocal: false,
      });
    }
    return list;
  }, [
    inThis,
    me,
    serverVoice?.isScreenSharing,
    serverVoice?.screenStream,
    serverVoice?.participants,
    t,
  ]);

  const [memberMenu, setMemberMenu] = useState(null);
  // 3D world (phase 1, staff preview): a mode of this voice channel. Voice keeps running.
  const worldAvailable = useWorld3DAvailable(me);
  const [worldOpen, setWorldOpen] = useState(false);
  // 3D Ses (draft A "Oda paneli"): the stage becomes the room while open (Tauri only).
  const [spatialOpen, setSpatialOpen] = useState(false);
  const [lkSpeakers, setLkSpeakers] = useState(null);
  useEffect(() => {
    if (!inThis || isStage) setWorldOpen(false);
  }, [inThis, isStage]);
  useEffect(() => {
    if (!worldOpen) return undefined;
    return subscribeActiveSpeakers(({ scope, ids }) => {
      setLkSpeakers(scope === String(channel?.id) ? new Set(ids) : null);
    });
  }, [worldOpen, channel?.id]);
  const [screenExpand, setScreenExpand] = useState({ token: 0, id: null });
  const [tileFullscreen, setTileFullscreen] = useState(null);
  const tilesRef = useRef([]);
  const closeTileFullscreen = useCallback(() => {
    setTileFullscreen(null);
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);
  const expandShare = useCallback((id, tileEl) => {
    const escaped = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(String(id)) : String(id);
    const stageRoot = document.querySelector(`.server-voice-screen[data-sharer-id="${escaped}"]`);
    const root = stageRoot || tileEl || null;
    if (presentScreenFullscreen(root) === "video") return;
    if (stageRoot) {
      setTileFullscreen(null);
      setScreenExpand((prev) => ({ token: prev.token + 1, id }));
      return;
    }
    const tile = tilesRef.current.find((item) => String(item.id) === String(id));
    const stream = tile?.cameraStream || null;
    if (!streamHasLiveVideo(stream)) return;
    setTileFullscreen({
      id,
      stream,
      label: tile?.sharing
        ? t("{name}'s Screen", { name: tile.label || t("Member") })
        : tile?.label || "",
    });
  }, [t]);
  const voiceChannels = useMemo(
    () => (server?.channels || []).filter((c) => c?.type === "voice" || c?.type === "stage"),
    [server?.channels]
  );
  const canMoveMembers = voicePermissionsReady && chanCan("MOVE_MEMBERS");
  const canMuteMembers = voicePermissionsReady && chanCan("MUTE_MEMBERS");
  const canDeafenMembers = voicePermissionsReady && chanCan("DEAFEN_MEMBERS");

  // Ortak beyaz tahta (draft A): the board takes the stage while it is open on this device.
  const boardScope = inThis && !isStage && server?.id && channel?.id ? { kind: "server", serverId: String(server.id), channelId: String(channel.id) } : null;
  useWhiteboardScope(boardScope);
  const wbSnap = useWhiteboard();
  const boardOn = Boolean(boardScope && wbSnap.viewing && wbSnap.scope?.kind === "server");

  const tiles = useMemo(() => {
    const list = [];
    const meId = me?.id != null ? String(me.id) : "";
    if (inThis && me) {
      list.push({
        id: meId || "local",
        channelId: channel?.id,
        member: {
          ...me,
          serverMuted: Boolean(serverVoice?.serverMuted),
          serverDeafened: Boolean(serverVoice?.serverDeafened),
        },
        label: resolveDisplayName(me) || me.username || t("You"),
        isLocal: true,
        audioStream: serverVoice?.localStream || null,
        cameraStream: serverVoice?.isCameraOn ? serverVoice.cameraStream : null,
        cameraOn: Boolean(serverVoice?.isCameraOn),
        muted: Boolean(serverVoice?.muted || serverVoice?.serverMuted),
        deafened: Boolean(serverVoice?.serverDeafened || serverVoice?.deafened),
        sharing: Boolean(serverVoice?.isScreenSharing),
        linkQuality: serverVoice?.linkQualityByUser?.[meId] || "",
      });
    }
    for (const member of remoteMembers) {
      if (!member?.id) continue;
      if (inThis && meId && String(member.id) === meId) continue;
      const audioStream = inThis
        ? member.stream || serverVoice?.remoteStreams?.get?.(member.id) || null
        : null;
      const promoted = inThis ? visibleScreenStream(member) : null;
      const cameraIsScreen = Boolean(promoted && promoted === member.cameraStream);
      list.push({
        id: String(member.id),
        channelId: channel?.id,
        member,
        label: resolveDisplayName(member) || member.username || "Member",
        isLocal: false,
        audioStream,
        cameraStream: inThis && !cameraIsScreen ? member.cameraStream || null : null,
        cameraOn: Boolean(member.cameraOn || (member.cameraStream && !cameraIsScreen)),
        muted: Boolean(member.muted || member.serverMuted),
        deafened: Boolean(member.serverDeafened || member.deafened),
        sharing: Boolean(member.isScreenSharing || member.screenStream || cameraIsScreen),
        linkQuality: serverVoice?.linkQualityByUser?.[String(member.id)] || "",
      });
    }
    return list;
  }, [
    channel?.id,
    inThis,
    me,
    remoteMembers,
    serverVoice?.cameraStream,
    serverVoice?.isCameraOn,
    serverVoice?.isScreenSharing,
    serverVoice?.localStream,
    serverVoice?.muted,
    serverVoice?.remoteStreams,
    serverVoice?.serverDeafened,
    serverVoice?.deafened,
    serverVoice?.serverMuted,
    serverVoice?.linkQualityByUser,
    t,
  ]);
  tilesRef.current = tiles;

  useEffect(() => {
    if (!tileFullscreen) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") closeTileFullscreen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tileFullscreen, closeTileFullscreen]);

  const sharing = screenSharers.length > 0;
  const boardPhone = useIsNarrowViewport(768);
  const boardPeople = useMemo(
    () => tiles.map((tile) => ({ id: tile.id, name: tile.label, avatarUrl: tile.member?.avatarUrl || tile.member?.avatar_url || null, user: tile.member })),
    [tiles]
  );
  const boardTargets = useMemo(
    () =>
      boardOn
        ? shareTargets({
            scope: boardScope,
            server: { channels: (server?.channels || []).map((c) => ({ ...c, label: channelDisplayName(c) || c.name })) },
            canSend: (c) => channelHasPermission(server, c.id, "SEND_MESSAGES", chanPerms),
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [boardOn, server, chanPerms]
  );
  const [gridEl, setGridEl] = useState(null);
  const gridFit = useVoiceGridFit(gridEl, tiles.length, !sharing && tiles.length >= VOICE_GRID_FIT_FROM);
  const fittedAvatar = gridFit ? avatarSizeFor(tiles.length, false, gridFit.tileWidth) : 0;
  // Declared after `sharing`: its dependency array is read during render,
  // so above the const it threw "Cannot access before initialization" (2.10.114).
  useEffect(() => {
    if (sharing) return;
    setScreenExpand({ token: 0, id: null });
    setTileFullscreen(null);
  }, [sharing]);
  const reduceMotion = useReducedMotion();
  const shareEpochRef = useRef(0);
  const prevSharingRef = useRef(false);
  if (prevSharingRef.current && !sharing) shareEpochRef.current += 1;
  prevSharingRef.current = sharing;
  const returningFromShare = !sharing && shareEpochRef.current > 0;
  const link = serverVoice?.liveKitLink;
  let statusLabel = "";
  let statusTone = "idle";
  if (serverVoice?.error) {
    statusLabel = t(serverVoice.error);
    statusTone = "bad";
  } else if (serverVoice?.connecting || (inThis && link === "connecting")) {
    statusLabel = t("Connecting…");
    statusTone = "wait";
  } else if (inThis && link === "reconnecting") {
    statusLabel = t("Reconnecting…");
    statusTone = "wait";
  } else if (inThis && link === "disconnected") {
    statusLabel = t("Disconnected");
    statusTone = "bad";
  } else if (inThis) {
    statusLabel = t("Connected");
    statusTone = "ok";
  }

  // Native iOS app: whole-screen ReplayKit broadcast when this build ships the
  // extension; builds without it keep the Share Screen button hidden.
  const shareCapability = useScreenShareCapability();
  const screenShareHidden = screenShareUnavailableOnIos() && shareCapability !== "broadcast";
  const nativeSharePhase = serverVoice?.nativeScreenShare?.phase || "idle";
  // Desktop / web: the shared quality window picks what to share before capture
  // (server-voice-21). The iOS app keeps the ReplayKit system picker.
  const [shareQualityOpen, setShareQualityOpen] = useState(false);
  const shareQualityAnchorRef = useRef(null);
  const qualityWindowAvailable = shareCapability !== "broadcast" && typeof serverVoice?.setScreenQuality === "function";

  const countLabel = isStage
    ? t("{count} in stage", { count })
    : t("{count} in voice", { count });

  const onToggleScreen = async (event) => {
    if (!canVideo) return;
    if (!serverVoice?.isScreenSharing && screenShareHidden) return;
    // A start is still running (picker, native capture, publish): a second press used to
    // start a second capture. The button shows it is busy instead.
    if (serverVoice?.screenStarting) return;
    if (serverVoice?.isScreenSharing || nativeSharePhase !== "idle") {
      setShareQualityOpen(false);
      await serverVoice.stopScreenShare?.();
    } else if (qualityWindowAvailable) {
      setShareQualityOpen((v) => !v);
    } else {
      // iPhone / iPad: the system broadcast picker (on iPad a popover from this button).
      const rect = event?.currentTarget?.getBoundingClientRect?.();
      await serverVoice.startScreenShare?.({ anchor: anchorFromRect(rect) });
    }
  };

  const onToggleCamera = async () => {
    if (!canVideo) return;
    await serverVoice?.toggleCamera?.();
  };

  const openMemberMenu = useCallback((next) => setMemberMenu(next), []);

  // Davet şeridi (owner pick B): alone in a voice room for 20 s -> invite strip (lib/inviteStrip.js).
  const othersInRoom = inThis ? remoteMembers.length : 0;
  const [aloneSince, setAloneSince] = useState(null);
  useEffect(() => {
    if (inThis && othersInRoom === 0) setAloneSince((v) => v ?? Date.now());
    else setAloneSince(null);
  }, [inThis, othersInRoom, channel?.id]);
  const [stripHidden, setStripHidden] = useState(() => {
    try {
      return inviteStripDismissed(typeof localStorage !== "undefined" ? localStorage : null, "voice_alone");
    } catch {
      return false;
    }
  });
  const [, setStripTick] = useState(0);
  const stripState = voiceStripState({
    inThis,
    othersCount: othersInRoom,
    isStage,
    sharing,
    worldOpen,
    aloneSince,
    hasUsername: Boolean(me?.username),
    dismissed: stripHidden,
  });
  // One re-render when the 20 s are up (keyed on the start, not on every render's waitMs).
  useEffect(() => {
    if (aloneSince == null || stripHidden) return undefined;
    const left = VOICE_ALONE_MS - (Date.now() - aloneSince);
    if (left <= 0) return undefined;
    const id = window.setTimeout(() => setStripTick((n) => n + 1), left + 50);
    return () => window.clearTimeout(id);
  }, [aloneSince, stripHidden]);

  const joinButton = (
    <button
      type="button"
      className="server-voice-dock-btn join"
      disabled={!canConnect || serverVoice?.connecting}
      onClick={() => (isTempCreator(channel) ? requestTempRoomOpen(server.id, channel) : serverVoice.join?.(server.id, channel))}
      aria-label={t("Join Voice")}
    >
      <LogIn size={18} />
      {serverVoice?.connecting ? t("Please wait...") : t("Join Voice")}
    </button>
  );
  // Nobody in the room and you are not in it: the join button sits in the empty
  // composition instead of alone at the bottom of a blank stage.
  const joinInEmptyRoom = !inThis && tiles.length === 0 && !sharing;
  const spatialPeople = useMemo(
    () =>
      tiles
        .filter((tile) => !tile.isLocal)
        .map((tile) => ({ id: String(tile.id), name: tile.label, user: tile.member, stream: tile.audioStream, muted: tile.muted })),
    [tiles]
  );
  const showSpatial = spatialOpen && inThis && spatialSupported();
  useEffect(() => {
    if (!inThis && spatialOpen) setSpatialOpen(false);
  }, [inThis, spatialOpen]);
  const toggleSpatial = useCallback(() => {
    if (spatialOpen) {
      setSpatialOpen(false);
      return;
    }
    if (!getSpatialState().enabled) setSpatialEnabled(true, spatialPeople.map((p) => p.id));
    setSpatialOpen(true);
  }, [spatialOpen, spatialPeople]);

  return (
    <MotionConfig reducedMotion="user">
    <div className="server-voice-panel server-voice-room" style={worldOpen ? { position: "relative" } : undefined}>
      {worldOpen ? (
        <World3DStage
          kind="voice"
          roomId={channel?.id}
          title={channelDisplayName(channel) || t("Voice channel")}
          me={me}
          members={tiles.map((tile) => ({
            id: String(tile.id === "local" ? me?.id : tile.id),
            name: tile.label,
            avatarUrl: tile.member?.avatarUrl || tile.member?.avatar_url || null,
            stream: tile.audioStream,
            muted: tile.muted,
          }))}
          voice={{
            muted: Boolean(serverVoice?.muted),
            deafened: Boolean(serverVoice?.deafened),
            toggleMute: () => serverVoice?.toggleMute?.(),
            toggleDeafen: () => serverVoice?.toggleDeafen?.(),
            isScreenSharing: Boolean(serverVoice?.isScreenSharing),
            toggleScreen: screenShareHidden ? null : onToggleScreen,
            isCameraOn: Boolean(serverVoice?.isCameraOn),
            toggleCamera: onToggleCamera,
            canVideo,
          }}
          activeSpeakerIds={lkSpeakers}
          socketUrl={SOCKET_URL}
          token={getToken()}
          onExit={() => setWorldOpen(false)}
          onFallback={(reason) => {
            setWorldOpen(false);
            toast(t(`world3d.fallback.${reason === "software" || reason === "no_webgl2" ? reason : "engine"}`), "info");
          }}
        />
      ) : null}
      {tileFullscreen
        ? createPortal(
            <div className="server-voice-screen-expanded" onClick={closeTileFullscreen}>
              <TileFullscreenVideo stream={tileFullscreen.stream} />
              <div className="server-voice-screen-badge">
                <Monitor size={14} />
                <span>{tileFullscreen.label}</span>
              </div>
              <TransientTopHint className="server-voice-screen-hint is-expanded">
                {t("Click anywhere to exit fullscreen")}
              </TransientTopHint>
            </div>,
            document.body
          )
        : null}
      {showSpatial ? (
        <SpatialRoom people={spatialPeople} me={me} onClose={() => setSpatialOpen(false)} />
      ) : (
      <>
      <header className="server-voice-room-head">
        {/* UI audit #114: the chat header above already shows the channel name and
            "Ses kanalı", so the room head keeps only status and actions. */}
        <div className="server-voice-room-meta">
          {worldAvailable && inThis && !isStage ? (
            <World3DButton label={t("world3d.enter")} hint={t("world3d.enterHint")} onClick={() => setWorldOpen(true)} />
          ) : null}
          {statusLabel ? (
            <span className={`server-voice-status is-${statusTone}`} role="status">
              <i aria-hidden />
              {statusLabel}
            </span>
          ) : null}
          {inThis && server?.afkChannelId && String(server.afkChannelId) === String(channel?.id) ? (
            <span className="server-voice-afk-pill" role="note">
              <MicOff size={13} aria-hidden />
              {t("svoice.afkChannel")}
            </span>
          ) : null}
          {count > 0 ? (
            <span className="server-voice-count-pill">
              <Users size={13} aria-hidden />
              {countLabel}
            </span>
          ) : null}
        </div>
      </header>

      {serverVoice?.error ? <p className="server-modal-error server-voice-room-error">{t(serverVoice.error)}</p> : null}

      {stripState.show ? <InviteStrip moment="voice_alone" me={me} onDismiss={() => setStripHidden(true)} /> : null}

      {boardOn ? (
      <motion.div
        key="board"
        className="server-voice-room-stage is-board"
        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.985 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={reduceMotion ? REDUCED_MOTION_FADE : framerSpring(SPRINGS.move)}
      >
        <WhiteboardStage
          people={boardPeople}
          phone={boardPhone}
          targets={boardTargets}
          share={sharing ? (
              <ServerScreenShareStage
                sharers={screenSharers}
                volumes={serverVoice?.screenVolumes || {}}
                onVolumeChange={(id, value) => serverVoice?.setScreenShareVolume?.(id, value)}
                sinkId={serverVoice?.selectedAudioOutput || ""}
                deafened={Boolean(serverVoice?.deafened || serverVoice?.serverDeafened)}
                expandToken={screenExpand.token}
                expandSharerId={screenExpand.id}
              />
          ) : null}
          film={tiles.length && boardPhone ? (
            boardPeople.map((p, i) => (
              <WhiteboardPersonTile key={p.id} person={p} you={tiles[i]?.isLocal} youLabel={t("wb.you").toLocaleUpperCase()} />
            ))
          ) : tiles.length ? (
            <div className="server-voice-grid is-rail" role="group" aria-label={t("In this channel")}>
              <div className="server-voice-grid-flow">
                {tiles.map((tile) => (
                  <VoiceTile
                    key={tile.id}
                    tile={tile}
                    compact
                    count={tiles.length}
                    avatarSize={fittedAvatar}
                    youLabel={t("You")}
                    isStage={isStage}
                    onOpenMenu={openMemberMenu}
                    onExpandShare={expandShare}
                  />
                ))}
              </div>
            </div>
          ) : null}
        />
      </motion.div>
      ) : (
      <motion.div
        key={sharing ? "share" : `voice-grid-${shareEpochRef.current}`}
        className={`server-voice-room-stage${sharing ? " is-sharing" : ""}`}
        initial={
          returningFromShare
            ? (reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98 })
            : false
        }
        animate={{ opacity: 1, scale: 1 }}
        transition={reduceMotion ? REDUCED_MOTION_FADE : framerSpring(SPRINGS.move)}
      >
        {sharing ? (
          <ServerScreenShareStage
            sharers={screenSharers}
            volumes={serverVoice?.screenVolumes || {}}
            onVolumeChange={(id, value) => serverVoice?.setScreenShareVolume?.(id, value)}
            sinkId={serverVoice?.selectedAudioOutput || ""}
            deafened={Boolean(serverVoice?.deafened || serverVoice?.serverDeafened)}
            expandToken={screenExpand.token}
            expandSharerId={screenExpand.id}
          />
        ) : null}
        {tiles.length > 0 ? (
          <div
            role="group"
            ref={setGridEl}
            className={`server-voice-grid ${gridBand(tiles.length)}${sharing ? " is-rail" : ""}${gridFit ? " is-fit" : ""}`}
            style={gridFit ? { "--vg-tile-w": `${gridFit.tileWidth}px`, "--vg-flow-w": `${gridFit.flowWidth}px` } : undefined}
            aria-label={t("In this channel")}
          >
            <div className="server-voice-grid-flow">
              {tiles.map((tile) => (
                <VoiceTile
                  key={tile.id}
                  tile={tile}
                  compact={sharing}
                  count={tiles.length}
                  avatarSize={fittedAvatar}
                  youLabel={t("You")}
                  isStage={isStage}
                  onOpenMenu={openMemberMenu}
                  onExpandShare={expandShare}
                  roomOwner={Boolean(tempOwnerId) && String(tile.id === "local" ? me?.id : tile.id).toLowerCase() === String(tempOwnerId).toLowerCase()}
                />
              ))}
            </div>
          </div>
        ) : (
          /* 2026-11 owner request: an empty room is one centred composition (the
             channel's speaker in a soft ring with the empty seats people fill),
             the channel name, the hint and, until you are in, the join button. */
          <div className="server-voice-empty">
            <ConversationStart
              variant="voice"
              media={<VoiceSeats icon={isStage ? Radio : Volume2} />}
              title={channelDisplayName(channel) || t("Voice channel")}
              handle={t("Nobody here yet")}
              body={isStage
                ? t("Join as audience, then request to speak.")
                : t("Join to talk, no ringing, drop in anytime.")}
            >
              {joinInEmptyRoom ? <div className="conv-start-actions">{joinButton}</div> : null}
            </ConversationStart>
          </div>
        )}
      </motion.div>
      )}
      </>
      )}

      {joinInEmptyRoom ? null : (
      <footer className="server-voice-dock">
        {inThis ? (
          <>
            <IosBroadcastShareChip
              share={serverVoice?.nativeScreenShare}
              onStop={() => serverVoice?.stopScreenShare?.()}
            />
            <div className="server-voice-dock-group" role="group" aria-label={t("Voice channel")}>
              {/* Mic → input menu, deafen → output menu (chevron, long press, right click). */}
              <DockDeviceSlot
                onOpen={() => serverVoice.refreshMediaDevices?.()}
                menuLabel={t("Choose microphone")}
                groups={inputMenuGroups(serverVoice, t)}
              >
                <button
                  type="button"
                  className={`server-voice-dock-btn${serverVoice.muted ? " is-off" : ""}${serverVoice.micLocked ? " is-locked" : ""}`}
                  onClick={() => serverVoice.toggleMute?.()}
                  disabled={!serverVoice.canSpeak && !serverVoice.micLocked}
                  aria-pressed={Boolean(serverVoice.muted)}
                  aria-label={
                    serverVoice.micLocked && serverVoice.micLockTipKey
                      ? t(serverVoice.micLockTipKey)
                      : serverVoice.muted
                        ? t("Unmute")
                        : t("Mute")
                  }
                  title={
                    serverVoice.micLocked && serverVoice.micLockTipKey
                      ? t(serverVoice.micLockTipKey)
                      : !serverVoice.canSpeak
                        ? t("You need to be invited to speak first.")
                        : serverVoice.muted
                          ? t("Unmute")
                          : t("Mute")
                  }
                >
                  {serverVoice.muted ? <MicOff size={18} /> : <Mic size={18} />}
                  {serverVoice.micLocked ? (
                    <span className="server-voice-dock-lock" aria-hidden="true">
                      <Lock size={10} weight="fill" />
                    </span>
                  ) : null}
                </button>
              </DockDeviceSlot>
              <DockDeviceSlot
                onOpen={() => serverVoice.refreshMediaDevices?.()}
                menuLabel={t("Choose speaker")}
                groups={outputMenuGroups(serverVoice, t)}
              >
                <button
                  type="button"
                  className={`server-voice-dock-btn${serverVoice.deafened ? " is-off" : ""}${serverVoice.deafenLocked ? " is-locked" : ""}`}
                  onClick={() => serverVoice.toggleDeafen?.()}
                  aria-pressed={Boolean(serverVoice.deafened)}
                  aria-label={
                    serverVoice.deafenLocked && serverVoice.deafenLockTipKey
                      ? t(serverVoice.deafenLockTipKey)
                      : serverVoice.deafened
                        ? t("Undeafen")
                        : t("Deafen")
                  }
                  title={
                    serverVoice.deafenLocked && serverVoice.deafenLockTipKey
                      ? t(serverVoice.deafenLockTipKey)
                      : serverVoice.deafened
                        ? t("Undeafen")
                        : t("Deafen")
                  }
                >
                  {serverVoice.deafened ? <HeadphoneOff size={18} /> : <Headphones size={18} />}
                  {serverVoice.deafenLocked ? (
                    <span className="server-voice-dock-lock" aria-hidden="true">
                      <Lock size={10} weight="fill" />
                    </span>
                  ) : null}
                </button>
              </DockDeviceSlot>
              {isNoiseSuppressionEnabled() ? (
                <span className="server-voice-ns-badge" title={t("AI noise suppression")}>
                  {t("callui.voice.nsBadge")}
                </span>
              ) : null}
              {isStage && serverVoice.stageRole !== "speaker" ? (
                <button
                  type="button"
                  className={`server-voice-dock-btn${serverVoice.requestedToSpeak ? " is-live" : ""}`}
                  onClick={() => serverVoice.requestToSpeak?.()}
                  disabled={!serverVoice.canRequestToSpeak || serverVoice.requestedToSpeak}
                  aria-label={serverVoice.requestedToSpeak ? t("Requested") : t("Request to Speak")}
                  title={!serverVoice.canRequestToSpeak ? t("Permission denied") : t("Request to Speak")}
                >
                  <Radio size={18} />
                </button>
              ) : null}
              <DockDeviceSlot
                onOpen={() => serverVoice.refreshMediaDevices?.()}
                menuLabel={t("Camera")}
                sections={[
                  {
                    id: "cam",
                    label: t("Camera"),
                    devices: serverVoice.videoInputDevices || [],
                    selectedId: serverVoice.selectedVideoInput || "",
                    onSelect: (deviceId) => serverVoice.setVideoInput?.(deviceId),
                  },
                ]}
              >
                <button
                  type="button"
                  className={`server-voice-dock-btn${serverVoice.isCameraOn ? " is-live" : ""}`}
                  onClick={onToggleCamera}
                  disabled={!canVideo}
                  aria-pressed={Boolean(serverVoice.isCameraOn)}
                  aria-label={serverVoice.isCameraOn ? t("Turn Camera Off") : t("Turn Camera On")}
                  title={!canVideo ? t("Permission denied") : serverVoice.isCameraOn ? t("Turn Camera Off") : t("Turn Camera On")}
                >
                  {serverVoice.isCameraOn ? <VideoOff size={18} /> : <Video size={18} />}
                </button>
              </DockDeviceSlot>
              {/* iPhone / iPad app: shown only when the broadcast extension ships (whole-screen share). */}
              {!screenShareHidden && (
              <span ref={shareQualityAnchorRef} className="server-voice-share-anchor">
              <button
                type="button"
                className={`server-voice-dock-btn${serverVoice.isScreenSharing ? " is-live" : ""}${nativeSharePhase === "preparing" || nativeSharePhase === "picker" || serverVoice.screenStarting ? " is-pending" : ""}`}
                aria-busy={serverVoice.screenStarting ? true : undefined}
                aria-expanded={qualityWindowAvailable && !serverVoice.isScreenSharing ? shareQualityOpen : undefined}
                onClick={onToggleScreen}
                disabled={!canVideo || nativeSharePhase === "stopping"}
                aria-pressed={Boolean(serverVoice.isScreenSharing)}
                aria-label={serverVoice.isScreenSharing ? t("Stop Screen Share") : t("Share Screen")}
                title={
                  !canVideo
                    ? t("Permission denied")
                    : serverVoice.isScreenSharing
                      ? t("Stop Screen Share")
                      : t("Share Screen")
                }
              >
                {serverVoice.isScreenSharing ? <MonitorOff size={18} /> : <Monitor size={18} />}
              </button>
              {qualityWindowAvailable ? (
                <ScreenShareQualityPanel
                  open={shareQualityOpen && !serverVoice.isScreenSharing}
                  onClose={() => setShareQualityOpen(false)}
                  anchorRef={shareQualityAnchorRef}
                  isGroupCall={serverVoice?.mediaMode !== "sfu"}
                  participantCount={(serverVoice?.participants?.length ?? 0) + 1}
                  screenQuality={serverVoice.screenQuality}
                  setScreenQuality={serverVoice.setScreenQuality}
                  isScreenSharing={Boolean(serverVoice.isScreenSharing)}
                  onStartWithQuality={async (quality) => {
                    setShareQualityOpen(false);
                    await serverVoice.startScreenShare?.({ quality });
                  }}
                  onRestartWithQuality={serverVoice.restartScreenShareWithQuality}
                  serverId={server?.id || null}
                  serverName={serverDisplayName(server)}
                />
              ) : null}
              </span>
              )}
              {boardScope ? <WhiteboardDockButton className="server-voice-dock-btn" /> : null}
              <SpatialDockButton className="server-voice-dock-btn" open={showSpatial} onToggle={toggleSpatial} />
            </div>
            <button
              type="button"
              className="server-voice-dock-btn leave"
              onClick={() => serverVoice.leave?.()}
              aria-label={t("Leave")}
              title={t("Leave")}
            >
              <LogOut size={18} />
              {t("Leave")}
            </button>
          </>
        ) : joinButton}
      </footer>
      )}

      <VoiceMemberContextMenu
        menu={memberMenu}
        canMove={canMoveMembers}
        canMute={canMuteMembers}
        canDeafen={canDeafenMembers}
        voiceChannels={voiceChannels}
        serverId={server?.id}
        serverVoice={serverVoice}
        voiceVolume={participantVolumePercent(
          serverVoice?.participantVolumes?.[String(memberMenu?.user?.id)],
          memberMenu?.user?.id
        )}
        onVoiceVolume={(value) => serverVoice?.setParticipantVolume?.(memberMenu?.user?.id, value / 100)}
        onToggleVoiceMute={() => serverVoice?.toggleParticipantMute?.(memberMenu?.user?.id)}
        showScreenVolume={Boolean(memberMenu?.sharing || memberMenu?.user?.isScreenSharing || memberMenu?.user?.screenStream)}
        screenVolume={serverVoice?.screenVolumes?.[String(memberMenu?.user?.id)] ?? 100}
        onScreenVolume={(value) => serverVoice?.setScreenShareVolume?.(memberMenu?.user?.id, value)}
        onViewProfile={() => {
          const user = memberMenu?.user;
          if (!user?.id) return;
          window.dispatchEvent(new CustomEvent("descall:open-profile", { detail: { user } }));
          setMemberMenu(null);
        }}
        onCopyId={() => {
          const id = memberMenu?.user?.id;
          if (id == null) return;
          copyText(String(id)).then((ok) => (ok ? toast(t("Copied"), "success") : toast(t("Could not copy to clipboard"), "error")));
          setMemberMenu(null);
        }}
        onClose={() => setMemberMenu(null)}
      />
    </div>
    </MotionConfig>
  );
}
