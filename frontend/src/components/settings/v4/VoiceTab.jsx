// Settings > Ses ve Görüntü (tab id "voice"), Settings v4, owner pick draft A
// (docs/design/settings-v4/voice/draft-a.html + draft-a-phone.html).
//
// Nothing captures on its own: the microphone opens only on "Testi başlat", the camera
// only on "Önizlemeyi aç" (lib/micStartup.selftest.mjs). Leaving the tab, going back to
// the phone menu or closing Settings stops every stream this tab started.
import "../../../styles/settings-v4-voice.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  Bluetooth,
  Camera,
  CameraOff,
  Check,
  Gauge,
  Headphones,
  Keyboard,
  LogIn,
  Mic,
  MicOff,
  Phone,
  Play,
  RefreshCw,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Timer,
  Video,
  Volume2,
  Waveform,
  Waves,
  ArrowRightLeft,
  ChevronRight,
} from "../../ui/Icon.jsx";
import { useLocale } from "../../../context/localeContextInstance.js";
import { useToast } from "../../../context/ToastContext";
import { IOS_NATIVE } from "../../../lib/iosCallKit";
import {
  hasLiveVoiceCapture,
  isNativeIosShell,
  liveVoiceCaptureTrack,
  micTestInterrupted,
  micTestPlan,
  micTestRelease,
  shouldProbeMicForLabels,
} from "../../../lib/voiceCaptureRegistry";
import { PTT_RELEASE_DELAY_MAX_MS, defaultVoiceProfile } from "../../../lib/voiceProfile";
import { getNoiseSuppressionDiagnostics, getNoiseSuppressionEngine } from "../../../lib/noiseSuppression";
import { readOutputVolume, subscribeOutputVolume, writeOutputVolume } from "../../../lib/outputVolume";
import {
  cameraVideoConstraints,
  mirrorLocalPreview,
  shouldMirrorLocal,
  streamCameraTrack,
  tagCameraTrack,
  writeMirrorPreference,
} from "../../../lib/cameraFacing";
import useCameraMirrorPref from "../../../hooks/useCameraMirrorPref";
import useKeyboardLayout from "../../../hooks/useKeyboardLayout";
import { readJoinSoundPrefs, subscribeJoinSoundPrefs, writeJoinSoundPrefs } from "../../../lib/joinSoundPrefs";
import { previewJoinSound } from "../../../lib/joinSounds";
import { soundAssetUrl } from "../../../lib/audioManager";
import { useIosAudioRoute } from "../../../hooks/useIosAudioRoute";
import { readIosCallAudioPreference, writeIosCallAudioPreference } from "../../../lib/iosAudioRoute";
import { iosOutputFieldModel } from "../../../lib/iosOutputField";
import { confirmAction } from "../../../lib/glassConfirm";
import { isMicPermissionError, voiceMicErrorToast } from "../../../lib/voiceMicError";
import {
  METER_SEGMENTS,
  METER_SEGMENTS_SMALL,
  NOISE_MODES,
  acceleratorCaps,
  bufferRms,
  dbLabelValue,
  dbToFraction,
  deviceStatus,
  frameRateValue,
  iosRouteIcon,
  isAboveThreshold,
  noiseStatus,
  processingFootKey,
  resolutionLabel,
  rmsToDb,
  selectedDeviceName,
  shortDeviceId,
  thresholdFraction,
  voiceTabDefaults,
} from "../../../lib/voiceTabModel";
import { S4vCard, S4vChip, S4vKeyRecorder, S4vMeter, S4vRange, S4vRow, S4vSelect, S4vSwitch, S4vTile } from "./VoiceTabParts.jsx";

const JOIN_SAMPLE = { effect_key: "js-cam-can", category: "join_sound", sku: "s2-join_sound-cam-can" };
const NOISE_ICON = { off: MicOff, on: Waveform, strong: Sparkles };
const ROUTE_ICON = { auto: Settings2, earpiece: Smartphone, speaker: Volume2, bluetooth: Bluetooth, headset: Headphones };

function iosWebOrNative() {
  if (IOS_NATIVE) return true;
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && Number(navigator.maxTouchPoints) > 1);
}

function isMacPlatform() {
  if (typeof navigator === "undefined") return false;
  return /Mac/i.test(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || "");
}

/** Scroll a card into view and move focus to its first control. */
function goToCard(id) {
  if (typeof document === "undefined") return;
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  el.scrollIntoView?.({ block: "start", behavior: reduce ? "auto" : "smooth" });
  const target = el.querySelector("select, button, input");
  try {
    target?.focus?.({ preventScroll: true });
  } catch {
    /* ignore */
  }
}

/**
 * Release what a mic test opened (lib/voiceCaptureRegistry.js micTestRelease): its own
 * noise suppression session only while that is still the active one, else just its
 * orphaned raw capture. Never a call's session.
 */
function releaseTestSession(ns, { ownsSession, testSession, testRaw }) {
  const plan = micTestRelease({
    ownsSession,
    testSession,
    activeSession: ns.getNoiseSuppressionSessionId(),
    testRaw,
    activeRaw: ns.getNoiseSuppressionRawTrack(),
  });
  if (plan.disposeSession) ns.disposeNoiseSuppressionSession({ stopRaw: true });
  for (const track of plan.stopTracks) {
    try { track.stop(); } catch { /* ignore */ }
  }
}

export default function VoiceTab({
  active = true,
  desktopApp = false,
  displayName = "",
  selectedAudioIn,
  setSelectedAudioIn,
  selectedAudioOut,
  setSelectedAudioOut,
  selectedVideoIn,
  setSelectedVideoIn,
  voiceProfile,
  patchVoice,
  noiseEngine,
  msgSounds,
  callSounds,
  onMsgSounds,
  onCallSounds,
}) {
  const { t } = useLocale();
  const { toast } = useToast();
  const iosDevice = useMemo(() => iosWebOrNative(), []);
  const mac = useMemo(() => isMacPlatform(), []);
  const pct = useCallback((n) => t("s4v.pct", { n: Math.round(n) }), [t]);

  // ── Push-to-talk key names ───────────────────────────────────────────
  // The key caps show the character the user's own layout prints ("Ö" for the Comma key on a
  // Turkish keyboard), read from navigator.keyboard.getLayoutMap when the shell has it.
  const keyNames = useMemo(
    () => ({ left: t("s4v.keyLeft"), right: t("s4v.keyRight"), mouse3: t("s4v.keyMouse3"), mouse4: t("s4v.keyMouse4"), mouse5: t("s4v.keyMouse5"), menu: t("s4v.keyMenu") }),
    [t],
  );
  const keyLayout = useKeyboardLayout(Boolean(desktopApp && active));

  // ── Devices ──────────────────────────────────────────────────────────
  const [audioInputs, setAudioInputs] = useState([]);
  const [audioOutputs, setAudioOutputs] = useState([]);
  const [videoInputs, setVideoInputs] = useState([]);
  const [refreshing, setRefreshing] = useState(false);

  const refreshDevices = useCallback(async () => {
    try {
      let devices = await navigator.mediaDevices.enumerateDevices();
      // Unlock device labels with a throwaway capture only when nothing else is
      // using the microphone: during a call (and always in the iOS app) a
      // second capture interrupts the call's mic and the others stop hearing you.
      if (
        navigator.mediaDevices?.getUserMedia &&
        shouldProbeMicForLabels({
          devices,
          nativeIos: isNativeIosShell(),
          liveCapture: hasLiveVoiceCapture(),
        })
      ) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((tr) => tr.stop());
          devices = await navigator.mediaDevices.enumerateDevices();
        } catch {
          /* permission denied or no input device, keep the list we have */
        }
      }
      setAudioInputs(devices.filter((d) => d.kind === "audioinput"));
      setAudioOutputs(devices.filter((d) => d.kind === "audiooutput"));
      setVideoInputs(devices.filter((d) => d.kind === "videoinput"));
    } catch (err) {
      console.warn("Device enumeration failed:", err?.message || err);
    }
  }, []);

  const onRefreshClick = async () => {
    setRefreshing(true);
    await refreshDevices();
    setRefreshing(false);
  };

  // ── Mic test ─────────────────────────────────────────────────────────
  const [micTesting, setMicTesting] = useState(false);
  const [micDb, setMicDb] = useState(null);
  const [micRms, setMicRms] = useState(0);
  const [micError, setMicError] = useState("");
  const [hearYourself, setHearYourself] = useState(false);
  const micStreamRef = useRef(null);
  const micCtxRef = useRef(null);
  const micAnalyserRef = useRef(null);
  const micRafRef = useRef(null);
  const micTestOwnsSessionRef = useRef(false);
  // The noise suppression session the test opened (its id and raw capture), and the
  // module, so stopping the test never touches a call's session.
  const micTestSessionRef = useRef(null);
  const micTestRawRef = useRef(null);
  const nsModuleRef = useRef(null);
  const activeRef = useRef(active);
  activeRef.current = active;

  const startMicTest = useCallback(async () => {
    if (micStreamRef.current) return;
    setMicError("");
    try {
      const ns = await import("../../../lib/noiseSuppression");
      nsModuleRef.current = ns;
      const { acquireVoiceMicStream, getNoiseSuppressionOutputTrack, getNoiseSuppressionRawTrack, getNoiseSuppressionSessionId } = ns;
      const callTrack = getNoiseSuppressionOutputTrack() || liveVoiceCaptureTrack();
      const plan = micTestPlan({ callTrack });
      let stream;
      if (plan.mode === "clone") {
        // In a call: meter a copy of the call's own track. Opening a new
        // capture would replace the call's noise suppression session (and on
        // iOS interrupt the call's microphone).
        stream = new MediaStream([callTrack.clone()]);
      } else {
        stream = await acquireVoiceMicStream({
          ...(selectedAudioIn ? { audio: { deviceId: { exact: selectedAudioIn } } } : {}),
          video: false,
          applyStoredMute: false,
          voiceCapture: false,
        });
      }
      // The session this test opened (none in clone mode, none with suppression off).
      const own = stream.getAudioTracks?.()[0] || null;
      const mine = plan.ownsSession && own && getNoiseSuppressionOutputTrack() === own;
      const testSession = mine ? getNoiseSuppressionSessionId() : null;
      const testRaw = mine ? getNoiseSuppressionRawTrack() : plan.ownsSession ? own : null;
      if (!activeRef.current) {
        // The tab was left while the capture was opening.
        stream.getTracks().forEach((tr) => tr.stop());
        releaseTestSession(ns, { ownsSession: plan.ownsSession, testSession, testRaw });
        return;
      }
      micTestOwnsSessionRef.current = plan.ownsSession;
      micTestSessionRef.current = testSession;
      micTestRawRef.current = testRaw;
      micStreamRef.current = stream;
      setMicTesting(true);
      const AC = window.AudioContext || window.webkitAudioContext;
      const audioCtx = new AC();
      micCtxRef.current = audioCtx;
      const src = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      src.connect(analyser);
      micAnalyserRef.current = analyser;
      const buf = new Float32Array(analyser.fftSize);
      let lastDb = null;
      let lastRms = -1;
      let frames = 0;
      const tick = () => {
        // A call took the microphone while the test ran (joined or answered behind
        // Settings): end the test so it never sits next to the call's capture.
        frames += 1;
        if (
          frames % 15 === 0 &&
          micTestInterrupted({
            ownsSession: micTestOwnsSessionRef.current,
            testSession: micTestSessionRef.current,
            activeSession: getNoiseSuppressionSessionId(),
            callCapture: liveVoiceCaptureTrack(),
          })
        ) {
          micRafRef.current = null;
          stopMicTestRef.current?.();
          return;
        }
        analyser.getFloatTimeDomainData(buf);
        const rms = bufferRms(buf);
        const db = dbLabelValue(rmsToDb(rms));
        if (db !== lastDb) {
          lastDb = db;
          setMicDb(db);
        }
        if (Math.abs(rms - lastRms) > 0.0015) {
          lastRms = rms;
          setMicRms(rms);
        }
        micRafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch (err) {
      setMicTesting(false);
      if (isMicPermissionError(err)) {
        voiceMicErrorToast(err, { toast, t, MicOffIcon: MicOff, askMessage: "Microphone permission required" });
      }
      setMicError(t("s4v.micError"));
    }
  }, [selectedAudioIn, t, toast]);

  const stopMicTest = useCallback(() => {
    if (micRafRef.current) cancelAnimationFrame(micRafRef.current);
    micRafRef.current = null;
    const hadTest = Boolean(micStreamRef.current);
    const ownsSession = micTestOwnsSessionRef.current;
    const testSession = micTestSessionRef.current;
    const testRaw = micTestRawRef.current;
    micTestOwnsSessionRef.current = false;
    micTestSessionRef.current = null;
    micTestRawRef.current = null;
    micStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    micStreamRef.current = null;
    micAnalyserRef.current = null;
    try { micCtxRef.current?.close(); } catch { /* ignore */ }
    micCtxRef.current = null;
    setMicDb(null);
    setMicRms(0);
    setMicTesting(false);
    // Only tear down the noise suppression session the test itself opened, and only
    // while it is still the active one. Closing Settings or leaving the voice tab
    // used to dispose the call's session too, and the call went silent (also when
    // a call started while the test ran: its session had replaced the test's).
    if (!hadTest || !ownsSession) return;
    const release = (ns) => releaseTestSession(ns, { ownsSession, testSession, testRaw });
    if (nsModuleRef.current) release(nsModuleRef.current);
    else import("../../../lib/noiseSuppression").then(release).catch(() => {});
  }, []);
  const stopMicTestRef = useRef(stopMicTest);
  stopMicTestRef.current = stopMicTest;

  // Hear yourself: the analysed signal back to the chosen speaker while the test runs.
  useEffect(() => {
    const ctx = micCtxRef.current;
    const analyser = micAnalyserRef.current;
    if (!micTesting || !hearYourself || !ctx || !analyser) return undefined;
    const gain = ctx.createGain();
    gain.gain.value = 0.35;
    analyser.connect(gain);
    gain.connect(ctx.destination);
    if (selectedAudioOut && typeof ctx.setSinkId === "function") ctx.setSinkId(selectedAudioOut).catch(() => {});
    return () => {
      try { gain.disconnect(); } catch { /* ignore */ }
    };
  }, [hearYourself, micTesting, selectedAudioOut]);

  // A new microphone picked mid-test: the running test was for the old one.
  const testedInRef = useRef(selectedAudioIn);
  useEffect(() => {
    if (testedInRef.current !== selectedAudioIn) {
      testedInRef.current = selectedAudioIn;
      stopMicTest();
    }
  }, [selectedAudioIn, stopMicTest]);

  // ── Speaker ──────────────────────────────────────────────────────────
  const [outputVolume, setOutputVolumeState] = useState(() => readOutputVolume());
  useEffect(() => subscribeOutputVolume(setOutputVolumeState), []);
  const [testPlaying, setTestPlaying] = useState(false);
  const testAudioRef = useRef(null);

  const stopTestSound = useCallback(() => {
    const el = testAudioRef.current;
    testAudioRef.current = null;
    if (el) {
      try { el.pause(); } catch { /* ignore */ }
      el.onended = null;
      el.onerror = null;
    }
    setTestPlaying(false);
  }, []);

  const playTestSound = async () => {
    if (testAudioRef.current) return;
    const el = new Audio(soundAssetUrl("call-accept.mp3"));
    testAudioRef.current = el;
    setTestPlaying(true);
    const done = () => {
      if (testAudioRef.current === el) stopTestSound();
    };
    el.onended = done;
    el.onerror = () => {
      done();
      toast(t("s4v.testFailed"), "error");
    };
    try {
      el.volume = Math.max(0, Math.min(1, readOutputVolume() / 100));
      // The speaker picked above (setSinkId where the engine has it; iOS routes natively).
      if (!IOS_NATIVE && selectedAudioOut && typeof el.setSinkId === "function") {
        await el.setSinkId(selectedAudioOut).catch(() => {});
      }
      await el.play();
    } catch {
      done();
      toast(t("s4v.testFailed"), "error");
    }
  };

  // iPhone app: native output routes instead of the speaker select.
  const { iosAudioRoute, selectIosRoute } = useIosAudioRoute(Boolean(IOS_NATIVE && active));
  const [iosPref, setIosPref] = useState(() => (IOS_NATIVE ? readIosCallAudioPreference() : ""));
  const iosModel = IOS_NATIVE
    ? iosOutputFieldModel(iosAudioRoute, iosPref, { speaker: "", receiver: "", systemDefault: "", now: "" })
    : null;
  const iosOptions = useMemo(() => {
    if (!IOS_NATIVE) return [];
    if (iosModel?.live) {
      return (iosAudioRoute?.routes || []).map((r) => ({
        id: r.id,
        icon: iosRouteIcon(r.id, r.kind),
        label: r.kind === "speaker" ? t("s4v.outSpeaker") : r.kind === "receiver" ? t("s4v.outEarpiece") : r.name || r.kind,
      }));
    }
    return [
      { id: "receiver", icon: "earpiece", label: t("s4v.outEarpiece") },
      { id: "speaker", icon: "speaker", label: t("s4v.outSpeaker") },
      { id: "", icon: "auto", label: t("s4v.outAuto") },
    ];
  }, [iosAudioRoute, iosModel?.live, t]);
  const pickIosOutput = (id) => {
    if (id === "receiver" || id === "speaker" || id === "") {
      setIosPref(id);
      void writeIosCallAudioPreference(id);
    }
    if (iosModel?.live && id) selectIosRoute(id);
  };

  // ── Camera preview ───────────────────────────────────────────────────
  const [camStream, setCamStream] = useState(null);
  const [camStarting, setCamStarting] = useState(false);
  const [camError, setCamError] = useState("");
  const camStreamRef = useRef(null);
  const camVideoRef = useRef(null);
  const mirrorPref = useCameraMirrorPref();

  const stopCamera = useCallback(() => {
    camStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    camStreamRef.current = null;
    setCamStream(null);
    setCamStarting(false);
  }, []);

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError(t("s4v.camError"));
      return;
    }
    setCamError("");
    setCamStarting(true);
    camStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    camStreamRef.current = null;
    const ask = (deviceId) => navigator.mediaDevices.getUserMedia({ audio: false, video: cameraVideoConstraints({ deviceId }) });
    try {
      let stream;
      try {
        stream = await ask(selectedVideoIn || "");
      } catch (err) {
        // A saved camera that is gone: the system default instead.
        if (!selectedVideoIn || (err?.name !== "OverconstrainedError" && err?.name !== "NotFoundError")) throw err;
        stream = await ask("");
      }
      const track = streamCameraTrack(stream);
      if (track && !selectedVideoIn) tagCameraTrack(track, "user");
      if (!activeRef.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        setCamStarting(false);
        return;
      }
      camStreamRef.current = stream;
      setCamStream(stream);
      setCamStarting(false);
      // Labels are readable now that the camera was allowed.
      void refreshDevices();
    } catch (err) {
      setCamStarting(false);
      setCamError(err?.name === "NotFoundError" ? t("s4v.camNone") : t("s4v.camError"));
    }
  }, [refreshDevices, selectedVideoIn, t]);

  useEffect(() => {
    const el = camVideoRef.current;
    if (!el) return;
    if (el.srcObject !== camStream) el.srcObject = camStream || null;
    if (camStream) el.play?.().catch(() => {});
  }, [camStream]);

  // Another camera picked while the preview runs: follow it.
  const camDeviceRef = useRef(selectedVideoIn);
  useEffect(() => {
    if (camDeviceRef.current === selectedVideoIn) return;
    camDeviceRef.current = selectedVideoIn;
    if (camStreamRef.current) void startCamera();
  }, [selectedVideoIn, startCamera]);

  const camTrack = streamCameraTrack(camStream);
  const camSettings = (() => {
    try {
      return camTrack?.getSettings?.() || {};
    } catch {
      return {};
    }
  })();
  const camRes = resolutionLabel(camSettings);
  const camFps = frameRateValue(camSettings);
  const camResText = camRes ? (camFps ? t("s4v.camRes", { res: camRes, fps: camFps }) : camRes) : "";
  const camMirrored = mirrorLocalPreview(shouldMirrorLocal(camTrack), mirrorPref);

  // ── Join sounds ──────────────────────────────────────────────────────
  const [joinPrefs, setJoinPrefs] = useState(() => readJoinSoundPrefs());
  useEffect(() => subscribeJoinSoundPrefs(setJoinPrefs), []);
  const joinPct = Math.round(joinPrefs.volume * 100);

  // ── Lifecycle: devices while the tab is shown; every stream stops when it is not ──
  useEffect(() => {
    if (!active) {
      stopMicTest();
      stopCamera();
      stopTestSound();
      return undefined;
    }
    refreshDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", refreshDevices);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", refreshDevices);
  }, [active, refreshDevices, stopMicTest, stopCamera, stopTestSound]);

  useEffect(() => () => {
    stopMicTest();
    stopCamera();
    stopTestSound();
  }, [stopMicTest, stopCamera, stopTestSound]);

  // The camera light goes off when the app is hidden.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden") stopCamera();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [stopCamera]);

  // ── Noise suppression status ─────────────────────────────────────────
  const [nsTick, setNsTick] = useState(0);
  useEffect(() => {
    const bump = () => setNsTick((n) => n + 1);
    window.addEventListener("descall:mic-fallback", bump);
    window.addEventListener("descall:noise-suppression-changed", bump);
    return () => {
      window.removeEventListener("descall:mic-fallback", bump);
      window.removeEventListener("descall:noise-suppression-changed", bump);
    };
  }, []);
  const nsDiag = useMemo(() => {
    try {
      return getNoiseSuppressionDiagnostics();
    } catch {
      return {};
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nsTick, micTesting, voiceProfile.noiseMode]);
  const nsState = noiseStatus({
    mode: voiceProfile.noiseMode,
    fallback: nsDiag?.fallback || null,
    sessionActive: Boolean(nsDiag?.engine && nsDiag.engine !== "off" && nsDiag.engine !== "raw-fallback") || micTesting,
  });
  const engineTitle = noiseEngine && noiseEngine !== "off" ? noiseEngine : getNoiseSuppressionEngine();

  // ── Reset ────────────────────────────────────────────────────────────
  const resetAll = async () => {
    const ok = await confirmAction({
      title: t("s4v.resetTitle"),
      message: t("s4v.resetBody"),
      confirmLabel: t("s4v.resetConfirm"),
      cancelLabel: t("s4v.cancel"),
      danger: true,
    });
    if (!ok) return;
    const d = voiceTabDefaults();
    stopMicTest();
    patchVoice(d.profile);
    setSelectedAudioIn(d.audioIn);
    setSelectedAudioOut(d.audioOut);
    setSelectedVideoIn(d.videoIn);
    writeOutputVolume(d.outputVolume);
    writeMirrorPreference(d.mirror);
    writeJoinSoundPrefs(d.joinSounds);
    onMsgSounds(d.msgSounds);
    onCallSounds(d.callSounds);
    setHearYourself(d.hearYourself);
    if (IOS_NATIVE) {
      setIosPref(d.iosOutput);
      void writeIosCallAudioPreference(d.iosOutput);
    }
    toast(t("s4v.resetDone"), "success");
  };

  // ── Derived labels ───────────────────────────────────────────────────
  const devName = (selected, list, kindKey) =>
    selectedDeviceName(selected, list, {
      systemDefault: t("s4v.systemDefault"),
      notConnected: t("s4v.notConnected"),
      fallback: (d) => t(kindKey, { id: shortDeviceId(d.deviceId) }),
    });
  const optionsFor = (list, selected, kindKey) => {
    const opts = [{ value: "", label: t("s4v.systemDefault") }];
    for (const d of list) {
      if (!d.deviceId || d.deviceId === "default" || d.deviceId === "communications") continue;
      opts.push({ value: d.deviceId, label: d.label || t(kindKey, { id: shortDeviceId(d.deviceId) }) });
    }
    if (selected && !opts.some((o) => o.value === selected)) opts.push({ value: selected, label: t("s4v.notConnected") });
    return opts;
  };
  const micName = devName(selectedAudioIn, audioInputs, "s4v.micN");
  const speakerName = devName(selectedAudioOut, audioOutputs, "s4v.speakerN");
  const camName = devName(selectedVideoIn, videoInputs, "s4v.cameraN");
  const micStatus = deviceStatus(selectedAudioIn, audioInputs);
  const outStatus = deviceStatus(selectedAudioOut, audioOutputs);
  const camStatus = deviceStatus(selectedVideoIn, videoInputs);
  const threshold = thresholdFraction(voiceProfile.inputSensitivity);
  const micFraction = micTesting ? dbToFraction(rmsToDb(micRms)) : 0;
  const speaking = micTesting && isAboveThreshold(micRms, voiceProfile.inputSensitivity);
  const showSpeakerVolume = !iosDevice;
  const showPtt = Boolean(desktopApp);
  const caps = acceleratorCaps(voiceProfile.pttAccelerator, { mac, spaceLabel: t("s4v.keySpace"), names: keyNames, layout: keyLayout });
  const defaultPtt = defaultVoiceProfile().pttAccelerator;
  const pttIsDefault = acceleratorCaps(voiceProfile.pttAccelerator).join("+") === acceleratorCaps(defaultPtt).join("+");
  const iosCurrent = IOS_NATIVE ? iosOptions.find((o) => o.id === (iosModel?.value ?? "")) : null;
  const releaseMs = Number(voiceProfile.pttReleaseDelayMs) || 0;
  const chipFor = (status, okKey = "s4v.chipReady") =>
    status === "missing" || status === "none" ? (
      <S4vChip tone="warn">{t("s4v.chipMissing")}</S4vChip>
    ) : (
      <S4vChip tone="brand">{t(okKey)}</S4vChip>
    );

  const resetButton = (extra = "") => (
    <button type="button" className={`s4v-btn${extra}`} onClick={resetAll} data-testid="s4v-reset">
      <RotateCcw size={16} aria-hidden="true" />
      {t("s4v.reset")}
    </button>
  );

  // Even card count on the wide grid: the last one fills the row when they are odd.
  const lowerCards = (showPtt ? 1 : 0) + 3;

  return (
    <div className="s4v" data-testid="voice-tab">
      <div className="s4v-ph">
        <p className="s4v-lead">{t("s4v.lead")}</p>
        {resetButton(" s4v-reset-top")}
      </div>

      <div className="s4v-sum">
        <button type="button" className={`s4v-st${micTesting ? " is-hi" : ""}`} onClick={() => goToCard("s4v-mic-test")} data-testid="s4v-tile-mic">
          <span className="s4v-st-t">
            <S4vTile icon={Mic} tone="green" />
            <span className="s4v-st-n">{t("s4v.tileMic")}</span>
            <ChevronRight size={16} className="s4v-st-chev" aria-hidden="true" />
          </span>
          <span className="s4v-st-v">{micName}</span>
          <span className="s4v-st-f">
            {micTesting ? (
              <>
                <S4vMeter small fraction={micFraction} count={METER_SEGMENTS_SMALL} label={t("s4v.inputLevel")} />
                <S4vChip tone="ok">{t("s4v.chipWorking")}</S4vChip>
              </>
            ) : (
              <>
                <S4vMeter small fraction={0} count={METER_SEGMENTS_SMALL} label={t("s4v.micIdle")} />
                {chipFor(micStatus)}
              </>
            )}
          </span>
        </button>
        <button type="button" className="s4v-st" onClick={() => goToCard("s4v-devices")} data-testid="s4v-tile-speaker">
          <span className="s4v-st-t">
            <S4vTile icon={IOS_NATIVE ? Volume2 : Headphones} tone="blue" />
            <span className="s4v-st-n">{IOS_NATIVE ? t("s4v.tileOutput") : t("s4v.tileSpeaker")}</span>
            <ChevronRight size={16} className="s4v-st-chev" aria-hidden="true" />
          </span>
          <span className="s4v-st-v">{IOS_NATIVE ? iosCurrent?.label || t("s4v.outAuto") : speakerName}</span>
          <span className="s4v-st-f">
            <small className="s4v-opt">{showSpeakerVolume ? t("s4v.speakerLevel", { n: outputVolume }) : t("s4v.speakerFixed")}</small>
            {IOS_NATIVE ? <S4vChip tone="brand">{t("s4v.chipConnected")}</S4vChip> : chipFor(outStatus, "s4v.chipConnected")}
          </span>
        </button>
        <button type="button" className="s4v-st" onClick={() => goToCard("s4v-camera")} data-testid="s4v-tile-camera">
          <span className="s4v-st-t">
            <S4vTile icon={Video} tone="purple" />
            <span className="s4v-st-n">{t("s4v.tileCamera")}</span>
            <ChevronRight size={16} className="s4v-st-chev" aria-hidden="true" />
          </span>
          <span className="s4v-st-v">{camName}</span>
          <span className="s4v-st-f">
            {camStream ? (
              <>
                <small>{camResText}</small>
                <span className="s4v-opt">
                  <S4vChip tone="ok">{t("s4v.chipWorking")}</S4vChip>
                </span>
              </>
            ) : (
              <>
                <small className="s4v-opt">{t("s4v.camOff")}</small>
                {chipFor(camStatus)}
              </>
            )}
          </span>
        </button>
        <button type="button" className="s4v-st" onClick={() => goToCard("s4v-processing")} data-testid="s4v-tile-noise">
          <span className="s4v-st-t">
            <S4vTile icon={Sparkles} tone="teal" />
            <span className="s4v-st-n">{t("s4v.tileNoise")}</span>
            <ChevronRight size={16} className="s4v-st-chev" aria-hidden="true" />
          </span>
          <span className="s4v-st-v">{t(`s4v.mode${voiceProfile.noiseMode === "off" ? "Off" : voiceProfile.noiseMode === "strong" ? "Strong" : "On"}`)}</span>
          <span className="s4v-st-f">
            <small className="s4v-opt">{t(processingFootKey(voiceProfile))}</small>
            {voiceProfile.noiseMode !== "off" ? <S4vChip tone="brand">{t("s4v.ai")}</S4vChip> : <S4vChip>{t("s4v.chipOff")}</S4vChip>}
          </span>
        </button>
      </div>

      <div className="s4v-grid">
        <S4vCard
          id="s4v-devices"
          testId="s4v-devices"
          title={t("s4v.devices")}
          action={
            <button type="button" className="s4v-btn is-sm" onClick={onRefreshClick} disabled={refreshing}>
              <RefreshCw size={15} aria-hidden="true" className={refreshing ? "s4v-spin" : undefined} />
              <span className="s4v-wide-only">{t("s4v.refresh")}</span>
              <span className="s4v-narrow-only">{t("s4v.refreshShort")}</span>
            </button>
          }
        >
          <div className="s4v-cb">
            <div className="s4v-fld">
              <span className="s4v-fld-l"><Mic size={14} aria-hidden="true" />{t("s4v.mic")}</span>
              <S4vSelect
                icon={Mic}
                value={selectedAudioIn}
                onChange={setSelectedAudioIn}
                options={optionsFor(audioInputs, selectedAudioIn, "s4v.micN")}
                label={t("s4v.mic")}
                display={micName}
                testId="s4v-mic-select"
              />
            </div>
            {IOS_NATIVE ? (
              <div className="s4v-fld">
                <span className="s4v-fld-l"><Volume2 size={14} aria-hidden="true" />{t("s4v.callOutput")}</span>
                <div className="s4v-seg3" role="radiogroup" aria-label={t("s4v.callOutput")} data-testid="s4v-ios-output">
                  {iosOptions.map((o) => {
                    const IconC = ROUTE_ICON[o.icon] || Headphones;
                    const on = (iosModel?.value ?? "") === o.id;
                    return (
                      <button key={o.id || "auto"} type="button" role="radio" aria-checked={on ? "true" : "false"} className="s4v-seg3-o" onClick={() => pickIosOutput(o.id)}>
                        <IconC size={19} aria-hidden="true" />
                        <span>{o.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="s4v-fld">
                <span className="s4v-fld-l"><Headphones size={14} aria-hidden="true" />{t("s4v.speaker")}</span>
                <S4vSelect
                  icon={Headphones}
                  value={selectedAudioOut}
                  onChange={setSelectedAudioOut}
                  options={optionsFor(audioOutputs, selectedAudioOut, "s4v.speakerN")}
                  label={t("s4v.speaker")}
                  display={speakerName}
                  testId="s4v-speaker-select"
                />
              </div>
            )}
            <div className="s4v-fld">
              <span className="s4v-fld-l"><Video size={14} aria-hidden="true" />{t("s4v.camera")}</span>
              <S4vSelect
                icon={Video}
                value={selectedVideoIn}
                onChange={setSelectedVideoIn}
                options={optionsFor(videoInputs, selectedVideoIn, "s4v.cameraN")}
                label={t("s4v.camera")}
                display={camName}
                testId="s4v-camera-select"
              />
            </div>
            <div className="s4v-sep" />
            {showSpeakerVolume ? (
              <div className="s4v-fld s4v-fld-last">
                <span className="s4v-fld-l"><Volume2 size={14} aria-hidden="true" />{t("s4v.outputVolume")}</span>
                <div className="s4v-out">
                  <S4vRange
                    value={outputVolume}
                    onChange={(v) => setOutputVolumeState(writeOutputVolume(v))}
                    label={t("s4v.outputVolume")}
                    valueText={pct(outputVolume)}
                    testId="s4v-output-volume"
                  />
                  <button type="button" className="s4v-btn is-sm" onClick={playTestSound} disabled={testPlaying} data-testid="s4v-test-sound">
                    <Play size={13} weight="fill" aria-hidden="true" />
                    {testPlaying ? t("s4v.testPlaying") : t("s4v.testSound")}
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className="s4v-btn is-block" onClick={playTestSound} disabled={testPlaying} data-testid="s4v-test-sound">
                <Play size={13} weight="fill" aria-hidden="true" />
                {testPlaying ? t("s4v.testPlaying") : t("s4v.testSound")}
              </button>
            )}
          </div>
        </S4vCard>

        <S4vCard
          id="s4v-mic-test"
          testId="s4v-mic-test"
          className="s4v-mic-card"
          title={t("s4v.micTest")}
          action={micTesting ? <S4vChip tone="ok" live>{t("s4v.testRunning")}</S4vChip> : null}
        >
          <div className="s4v-cb">
            <div className="s4v-meterbox">
              <div className="s4v-mb-top">
                <span>{t("s4v.inputLevel")}</span>
                <b>{micTesting && micDb !== null ? t("s4v.db", { n: micDb }) : ""}</b>
              </div>
              <S4vMeter fraction={micFraction} threshold={threshold} count={METER_SEGMENTS} label={t("s4v.inputLevel")} />
              <div className="s4v-mb-leg">
                <i aria-hidden="true" />
                {micTesting ? t("s4v.meterLegend") : t("s4v.meterIdle")}
              </div>
            </div>
            <div className="s4v-fld s4v-fld-gap">
              <span className="s4v-fld-l"><SlidersHorizontal size={14} aria-hidden="true" />{t("s4v.sensitivity")}</span>
              <S4vRange
                value={Number(voiceProfile.inputSensitivity) || 0}
                onChange={(v) => patchVoice({ inputSensitivity: Math.round(v) })}
                label={t("s4v.sensitivity")}
                valueText={pct(Number(voiceProfile.inputSensitivity) || 0)}
                testId="s4v-sensitivity"
              />
            </div>
            <p className="s4v-hint">{t("s4v.sensitivityHint")}</p>
            <S4vRow icon={Headphones} title={t("s4v.hear")} desc={t("s4v.hearDesc")} className="s4v-row-top">
              <S4vSwitch checked={hearYourself} onChange={setHearYourself} label={t("s4v.hear")} testId="s4v-hear" />
            </S4vRow>
            {micError ? <p className="s4v-err" role="alert">{micError}</p> : null}
          </div>
          <div className="s4v-cfoot">
            {!micTesting ? (
              <button type="button" className="s4v-btn is-primary" onClick={startMicTest} data-testid="s4v-mic-start">
                <Mic size={15} aria-hidden="true" />
                {t("s4v.startTest")}
              </button>
            ) : (
              <button type="button" className="s4v-btn" onClick={stopMicTest} data-testid="s4v-mic-stop">
                <Square size={14} aria-hidden="true" />
                {t("s4v.stopTest")}
              </button>
            )}
          </div>
        </S4vCard>

        <S4vCard
          id="s4v-processing"
          testId="s4v-processing"
          className="s4v-span2"
          title={t("s4v.processing")}
          action={
            nsState === "off" ? (
              <S4vChip>{t("s4v.nsOff")}</S4vChip>
            ) : nsState === "raw" ? (
              <S4vChip tone="warn">{t("s4v.nsRaw")}</S4vChip>
            ) : (
              <span title={engineTitle || undefined}>
                <S4vChip tone="ok" icon={Check}>{t("s4v.nsOn")}</S4vChip>
              </span>
            )
          }
        >
          <div className="s4v-cb">
            <div className="s4v-ns" role="radiogroup" aria-label={t("s4v.processing")}>
              {NOISE_MODES.map((mode) => {
                const on = voiceProfile.noiseMode === mode;
                const name = mode === "off" ? "Off" : mode === "strong" ? "Strong" : "On";
                const IconC = NOISE_ICON[mode];
                return (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={on ? "true" : "false"}
                    className="s4v-nso"
                    data-testid={`s4v-noise-${mode}`}
                    onClick={() => patchVoice({ noiseMode: mode })}
                  >
                    <S4vTile icon={IconC} tone={on ? "brandfill" : "soft"} />
                    <span className="s4v-nso-txt">
                      <b>{t(`s4v.mode${name}`)}</b>
                      <small>{t(`s4v.mode${name}Desc`)}</small>
                    </span>
                    <span className="s4v-rad" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
            <div className="s4v-two">
              <S4vRow icon={Waves} title={t("s4v.echo")} desc={t("s4v.echoDesc")}>
                <S4vSwitch checked={voiceProfile.echoCancellation !== false} onChange={(v) => patchVoice({ echoCancellation: v })} label={t("s4v.echo")} testId="s4v-echo" />
              </S4vRow>
              <S4vRow icon={Gauge} title={t("s4v.agc")} desc={t("s4v.agcDesc")}>
                <S4vSwitch checked={voiceProfile.autoGainControl !== false} onChange={(v) => patchVoice({ autoGainControl: v })} label={t("s4v.agc")} testId="s4v-agc" />
              </S4vRow>
            </div>
          </div>
        </S4vCard>

        {showPtt ? (
          <S4vCard id="s4v-ptt" testId="s4v-ptt" title={t("s4v.ptt")} action={<S4vChip>{t("s4v.desktopOnly")}</S4vChip>}>
            <div className="s4v-cb">
              <S4vRow icon={Keyboard} title={t("s4v.ptt")} desc={t("s4v.pttDesc")} className="s4v-row-first">
                <S4vSwitch checked={Boolean(voiceProfile.pushToTalk)} onChange={(v) => patchVoice({ pushToTalk: v })} label={t("s4v.ptt")} testId="s4v-ptt-switch" />
              </S4vRow>
              <div className={`s4v-fld${voiceProfile.pushToTalk ? "" : " is-dim"}`}>
                <span className="s4v-fld-l">{t("s4v.pttKey")}</span>
                <span className="s4v-rec-row">
                  <S4vKeyRecorder
                    value={voiceProfile.pttAccelerator}
                    onChange={(v) => patchVoice({ pttAccelerator: v })}
                    caps={caps}
                    label={`${t("s4v.pttKey")}: ${caps.join(" + ")}. ${t("s4v.pttChange")}`}
                    prompt={t("s4v.pttRecord")}
                    messages={{ unknown: t("s4v.pttCantUse"), click: t("s4v.pttNoClick") }}
                    testId="s4v-ptt-key"
                  />
                  {pttIsDefault ? null : (
                    <button
                      type="button"
                      className="s4v-btn is-sm s4v-rec-reset"
                      onClick={() => patchVoice({ pttAccelerator: defaultPtt })}
                      aria-label={t("s4v.pttDefaultKey")}
                      title={t("s4v.pttDefaultKey")}
                      data-testid="s4v-ptt-key-default"
                    >
                      <RotateCcw size={15} aria-hidden="true" />
                    </button>
                  )}
                </span>
              </div>
              <p className="s4v-hint s4v-hint-key">{t("s4v.pttKeyHint")}</p>
              <div className={`s4v-fld s4v-fld-last${voiceProfile.pushToTalk ? "" : " is-dim"}`}>
                <span className="s4v-fld-l"><Timer size={14} aria-hidden="true" />{t("s4v.release")}</span>
                <S4vRange
                  value={releaseMs}
                  min={0}
                  max={PTT_RELEASE_DELAY_MAX_MS}
                  step={10}
                  onChange={(v) => patchVoice({ pttReleaseDelayMs: v })}
                  label={t("s4v.release")}
                  valueText={t("s4v.ms", { n: releaseMs })}
                  testId="s4v-ptt-release"
                />
              </div>
              <p className="s4v-hint">{t("s4v.releaseHint")}</p>
            </div>
          </S4vCard>
        ) : null}

        <S4vCard
          id="s4v-camera"
          testId="s4v-camera"
          title={t("s4v.camPreview")}
          action={
            camStream ? (
              <button type="button" className="s4v-btn is-sm" onClick={stopCamera} data-testid="s4v-cam-stop">
                <CameraOff size={15} aria-hidden="true" />
                {t("s4v.camClose")}
              </button>
            ) : (
              <button type="button" className="s4v-btn is-sm" onClick={startCamera} disabled={camStarting} data-testid="s4v-cam-start">
                <Camera size={15} aria-hidden="true" />
                {t("s4v.camOpen")}
              </button>
            )
          }
        >
          <div className="s4v-camwrap">
            <div className={`s4v-camv${camStream ? " is-live" : ""}${speaking && camStream ? " is-speaking" : ""}`}>
              {camStream ? (
                <>
                  <video
                    ref={camVideoRef}
                    className={`s4v-cam-video${camMirrored ? " is-mirrored" : ""}`}
                    autoPlay
                    muted
                    playsInline
                    data-testid="s4v-cam-video"
                  />
                  {camResText ? <span className="s4v-cam-res">{camResText}</span> : null}
                  {displayName ? (
                    <span className="s4v-cam-tag">
                      <Mic size={13} aria-hidden="true" />
                      {displayName}
                    </span>
                  ) : null}
                </>
              ) : (
                <div className="s4v-cam-idle">
                  <S4vTile icon={camError ? CameraOff : Video} tone="soft" size={20} />
                  <p>{camError || t("s4v.camIdle")}</p>
                </div>
              )}
            </div>
          </div>
          <div className="s4v-cb s4v-cb-tight">
            <S4vRow icon={ArrowRightLeft} title={t("s4v.mirror")} desc={t("s4v.mirrorDesc")}>
              <S4vSwitch checked={mirrorPref} onChange={(v) => writeMirrorPreference(v)} label={t("s4v.mirror")} testId="s4v-mirror" />
            </S4vRow>
          </div>
        </S4vCard>

        <S4vCard id="s4v-join" testId="s4v-join" title={t("s4v.join")}>
          <div className="s4v-cb">
            <S4vRow icon={LogIn} title={t("s4v.joinPlay")} desc={t("s4v.joinDesc")} className="s4v-row-first">
              <S4vSwitch checked={joinPrefs.enabled} onChange={(v) => writeJoinSoundPrefs({ enabled: Boolean(v) })} label={t("s4v.joinPlay")} testId="s4v-join-switch" />
            </S4vRow>
            <div className={`s4v-fld s4v-fld-last${joinPrefs.enabled ? "" : " is-dim"}`}>
              <span className="s4v-fld-l"><Volume2 size={14} aria-hidden="true" />{t("s4v.volume")}</span>
              <div className="s4v-out">
                <S4vRange
                  value={joinPct}
                  onChange={(v) => writeJoinSoundPrefs({ volume: Math.round(v) / 100 })}
                  label={t("s4v.volume")}
                  valueText={pct(joinPct)}
                  testId="s4v-join-volume"
                />
                <button
                  type="button"
                  className="s4v-btn is-sm"
                  disabled={!joinPrefs.enabled || joinPct === 0}
                  onClick={() => {
                    void previewJoinSound(JOIN_SAMPLE);
                  }}
                  data-testid="s4v-join-try"
                >
                  <Play size={13} weight="fill" aria-hidden="true" />
                  {t("s4v.tryIt")}
                </button>
              </div>
            </div>
            <p className="s4v-hint">{t("s4v.joinHint")}</p>
          </div>
        </S4vCard>

        <S4vCard id="s4v-app-sounds" testId="voice-app-sounds" className={lowerCards % 2 ? "s4v-span2" : ""} title={t("s4v.appSounds")}>
          <div className="s4v-cb">
            <S4vRow icon={Bell} title={t("s4v.msgSounds")} desc={t("s4v.msgDesc")} className="s4v-row-first">
              <S4vSwitch checked={msgSounds} onChange={onMsgSounds} label={t("s4v.msgSounds")} testId="s4v-msg-sounds" />
            </S4vRow>
            <S4vRow icon={Phone} title={t("s4v.callSounds")} desc={t("s4v.callDesc")}>
              <S4vSwitch checked={callSounds} onChange={onCallSounds} label={t("s4v.callSounds")} testId="s4v-call-sounds" />
            </S4vRow>
          </div>
        </S4vCard>
      </div>

      <div className="s4v-reset-bottom">{resetButton(" is-block")}</div>
    </div>
  );
}

