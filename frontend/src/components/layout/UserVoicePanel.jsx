import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { ChevronUp, Gamepad2, Headphones, HeadphoneOff, Lock, Mic, MicOff, MonitorUp, PhoneOff, Settings } from "../ui/Icon.jsx";
import { Avatar } from "../ui/Avatar";
import { CallDeviceMenu } from "../call/DevicePicker";
import { STATUS_META } from "../../lib/presence";
import { getUser } from "../../lib/storage";
import { resolveAvatarUrl, resolveDisplayName } from "../../lib/userProfile";
import { useT } from "../../context/LocaleContext";
import { inputMenuGroups, outputMenuGroups } from "../../lib/callDeviceMenus";
import { readAudioPrefs, writeAudioPref } from "../../lib/callAudioDevices";
import { readLocalMute, writeLocalMute } from "../../lib/voiceProfile";
import { publishTray, setTrayHandler } from "../../lib/desktopTray";
import {
  activityGameName,
  deriveVoiceSession,
  matchVoiceShortcut,
  pingTone,
  readDeafenPref,
  sessionRoomLabel,
  smoothPing,
  statusSubline,
  writeDeafenPref,
  UVP_STATUS_EVENT,
} from "../../lib/userVoicePanel";
import useDeskNavActive from "../../hooks/useDeskNavActive";
import { DeskVoiceRow, DeskMeRow } from "./desknav/DeskUserPanelParts.jsx";
import { HandoffPanelLine } from "../calls/handoff/HandoffAwayStrip.jsx";
import { useHandoffState } from "../../lib/callHandoffStore";
import { callReturnSlotRef } from "../../lib/callReturnSlot";
import StoryRing, { OwnStoryAddLine, OwnStoryPlusButton, useOwnStoryAdd } from "../stories/StoryRing.jsx";
import { SelfSignalButton, useSelfSignal } from "../connectionBar/ConnectionBar.jsx";

const NARROW_MAX = 1000;
const COMPACT_PANEL_PX = 372;
const PING_EVERY_MS = 5000;

/** Compact mode follows the panel's own width (sidebar width varies with the window). */
function usePanelCompact(ref) {
  const [compact, setCompact] = useState(() => (typeof window !== "undefined" ? window.innerWidth < NARROW_MAX : false));
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([entry]) => {
      const w = entry?.contentRect?.width || el.clientWidth;
      setCompact(w < COMPACT_PANEL_PX || window.innerWidth < NARROW_MAX);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return compact;
}

/** Signalling RTT over the socket (app:ping ack), median of the last 3. */
function useSocketPing(socket, active) {
  const [ms, setMs] = useState(null);
  useEffect(() => {
    if (!active || !socket) {
      setMs(null);
      return undefined;
    }
    let alive = true;
    const samples = [];
    const probe = () => {
      if (!socket.connected || typeof socket.timeout !== "function") return;
      // Ping readout for the panel: not while the page is hidden (locked phone in voice).
      if (typeof document !== "undefined" && document.hidden) return;
      const t0 = performance.now();
      socket.timeout(4000).emit("app:ping", (err) => {
        if (!alive) return;
        if (err) return; // no ack: keep the last value rather than inventing one
        samples.push(performance.now() - t0);
        while (samples.length > 3) samples.shift();
        setMs(smoothPing(samples));
      });
    };
    probe();
    const id = setInterval(probe, PING_EVERY_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [socket, active]);
  return ms;
}

/** Device lists while idle (choices are saved and used on the next join). */
function useIdleDevices(enabled) {
  const [devices, setDevices] = useState({ input: [], output: [] });
  const [prefs, setPrefs] = useState(() => readAudioPrefs());
  const refresh = useCallback(async () => {
    try {
      const list = await navigator.mediaDevices?.enumerateDevices?.();
      if (!list) return;
      setDevices({
        input: list.filter((d) => d.kind === "audioinput"),
        output: list.filter((d) => d.kind === "audiooutput"),
      });
    } catch {
      /* unsupported */
    }
  }, []);
  useEffect(() => {
    if (!enabled) return undefined;
    refresh();
    const md = navigator.mediaDevices;
    md?.addEventListener?.("devicechange", refresh);
    return () => md?.removeEventListener?.("devicechange", refresh);
  }, [enabled, refresh]);
  return useMemo(
    () => ({
      audioInputDevices: devices.input,
      audioOutputDevices: devices.output,
      selectedAudioInput: prefs.input,
      selectedAudioOutput: prefs.output,
      setAudioInput: (id) => {
        writeAudioPref("input", id);
        setPrefs(readAudioPrefs());
      },
      setAudioOutput: (id) => {
        writeAudioPref("output", id);
        setPrefs(readAudioPrefs());
      },
      refresh,
    }),
    [devices, prefs, refresh]
  );
}

const SIGNAL_TONE = { excellent: "good", good: "good", fair: "warn", poor: "bad" };

/** Small lock on a mic / deafen button the server holds (moderator mute / deafen, AFK, no SPEAK). */
export function VoiceLockBadge({ className = "uvp-lock" }) {
  return (
    <span className={className} aria-hidden="true">
      <Lock size={9} weight="fill" />
    </span>
  );
}

function SplitControl({ off, locked = false, lockTip = "", open, icon, label, menuLabel, onToggle, onMenu, anchorRef, shortcut }) {
  // Locked by the server: the tooltip says why and that only a moderator can lift it.
  const tip = locked && lockTip ? lockTip : shortcut ? `${label} (${shortcut})` : label;
  return (
    <div ref={anchorRef} className={`uvp-split${off ? " is-off" : ""}${locked ? " is-locked" : ""}${open ? " is-open" : ""}`}>
      <button
        type="button"
        className="uvp-split-main"
        aria-pressed={off}
        aria-label={locked && lockTip ? `${label}. ${lockTip}` : label}
        title={tip}
        onClick={onToggle}
      >
        {icon}
        {locked ? <VoiceLockBadge /> : null}
      </button>
      <button
        type="button"
        className="uvp-split-chev"
        aria-label={menuLabel}
        title={menuLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onMenu}
      >
        <ChevronUp size={11} strokeWidth={2.6} aria-hidden />
      </button>
    </div>
  );
}

export default function UserVoicePanel({
  me,
  myStatus = "online",
  currentActivity,
  call,
  groupCall,
  serverVoice,
  groups,
  servers,
  socket,
  onOpenSettings,
  onOpenDm,
  onOpenGroup,
  onOpenServer,
}) {
  const t = useT();
  const handoffState = useHandoffState();
  const reduce = useReducedMotion();
  // New desktop navigation (draft A, lib/deskNav.js): the panel under the server rail and
  // the column is the draft's .uvp (voice row + me row). Off = the markup below, unchanged.
  const desk = useDeskNavActive();
  const panelRef = useRef(null);
  const narrow = usePanelCompact(panelRef);
  const session = deriveVoiceSession({ call, groupCall, serverVoice, groups, servers });
  const live = session.kind !== "none";
  const hook = session.kind === "server" ? serverVoice : session.kind === "group" ? groupCall : session.kind === "dm" ? call : null;

  // Idle mute/deafen are preferences the hooks honour on the next join.
  const [idleMuted, setIdleMuted] = useState(() => readLocalMute());
  const [idleDeafened, setIdleDeafened] = useState(() => readDeafenPref());
  const muted = live ? session.muted : idleMuted || idleDeafened;
  const deafened = live ? session.deafened : idleDeafened;
  // The user's own deafen choice (a server deafen is not theirs to save or undo).
  const selfDeafened = live ? Boolean(session.selfDeafened ?? session.deafened) : idleDeafened;
  const micLocked = live && Boolean(session.micLocked);
  const deafenLocked = live && Boolean(session.deafenLocked);
  const micLockTip = micLocked && session.micLockTipKey ? t(session.micLockTipKey) : "";
  const deafenLockTip = deafenLocked && session.deafenLockTipKey ? t(session.deafenLockTipKey) : "";

  // Apply an idle deafen choice once per session start.
  const appliedRef = useRef("");
  const sessionKey = live ? `${session.kind}:${session.title}:${session.subtitle}` : "";
  useEffect(() => {
    if (!live || session.phase !== "connected") {
      if (!live) appliedRef.current = "";
      return;
    }
    if (appliedRef.current === sessionKey) return;
    appliedRef.current = sessionKey;
    if (readDeafenPref() && !selfDeafened && !deafenLocked) hook?.toggleDeafen?.();
  }, [live, session.phase, sessionKey, selfDeafened, deafenLocked, hook]);

  const socketPing = useSocketPing(socket, live && session.phase === "connected");
  // Draft A "Kutucuk rozeti": four bars from my measured link (connection bar store),
  // the media / socket ping until a link reports.
  const selfSignal = useSelfSignal({ ping: session.mediaRtt ?? socketPing, connecting: session.phase === "connecting" });
  const ping = selfSignal.rtt;
  const tone = session.phase === "connecting" ? "warn" : SIGNAL_TONE[selfSignal.state] || pingTone(ping);

  const idleDevices = useIdleDevices(!live);
  const deviceHook = hook || idleDevices;
  const [menu, setMenu] = useState(null); // "in" | "out" | null
  const micRef = useRef(null);
  const outRef = useRef(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  const toggleMute = useCallback(() => {
    if (live) {
      // Locked by the server: the hook says why and nothing flips.
      if (micLocked) hook?.toggleMute?.();
      // Deafened + unmute: undeafen first (Discord behaviour), mic follows.
      else if (selfDeafened) hook?.toggleDeafen?.();
      else hook?.toggleMute?.();
      return;
    }
    if (idleDeafened) {
      setIdleDeafened(false);
      writeDeafenPref(false);
      setIdleMuted(false);
      writeLocalMute(false);
      return;
    }
    const next = !idleMuted;
    setIdleMuted(next);
    writeLocalMute(next);
  }, [live, micLocked, selfDeafened, hook, idleDeafened, idleMuted]);

  const toggleDeafen = useCallback(() => {
    if (live) {
      hook?.toggleDeafen?.();
      // A server deafen refuses the click (toast in the hook): the saved choice stays.
      if (!deafenLocked) writeDeafenPref(!selfDeafened);
      return;
    }
    const next = !idleDeafened;
    setIdleDeafened(next);
    writeDeafenPref(next);
  }, [live, hook, deafenLocked, selfDeafened, idleDeafened]);

  const toggleScreen = useCallback(async () => {
    if (!hook || !session.canScreenShare) return;
    try {
      if (session.screenSharing) await hook.stopScreenShare?.();
      else await hook.startScreenShare?.();
    } catch {
      /* hooks toast their own errors */
    }
  }, [hook, session.canScreenShare, session.screenSharing]);

  const disconnect = useCallback(() => {
    if (session.kind === "server") serverVoice?.leave?.();
    else if (session.kind === "group") groupCall?.leaveCall?.();
    else if (session.kind === "dm") call?.endCall?.(call?.peer?.id);
  }, [session.kind, serverVoice, groupCall, call]);

  const openRoom = useCallback(() => {
    if (session.kind === "dm" && call?.peer) onOpenDm?.(call.peer);
    else if (session.kind === "group") {
      const g = (groups || []).find((x) => String(x?.id) === String(groupCall?.activeGroupId));
      if (g) onOpenGroup?.(g);
    } else if (session.kind === "server") {
      const s = (servers || []).find((x) => String(x?.id) === String(serverVoice?.activeServerId));
      if (s) onOpenServer?.(s);
    }
  }, [session.kind, call, groups, groupCall, servers, serverVoice, onOpenDm, onOpenGroup, onOpenServer]);

  // Ctrl/⌘+Shift+M · Ctrl/⌘+Shift+D (not while typing in a field that wants them).
  useEffect(() => {
    const onKey = (e) => {
      const action = matchVoiceShortcut(e);
      if (!action) return;
      e.preventDefault();
      if (action === "mute") toggleMute();
      else toggleDeafen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleMute, toggleDeafen]);

  // Desktop tray panel: the same mic / deafen state and toggles as this panel (in a call
  // or as the preference for the next one).
  useEffect(() => {
    publishTray("voice", { inCall: live, micMuted: muted, deafened, micLocked, deafenLocked });
  }, [live, muted, deafened, micLocked, deafenLocked]);
  useEffect(() => () => publishTray("voice", null), []);
  useEffect(() => {
    const offs = [setTrayHandler("mute", toggleMute), setTrayHandler("deafen", toggleDeafen)];
    return () => offs.forEach((off) => off());
  }, [toggleMute, toggleDeafen]);

  // User row
  const stored = getUser();
  const user = me?.avatarUrl || me?.avatar_url ? me : stored && (!me?.id || stored.id === me.id) ? { ...me, ...stored } : me;
  const avatarUrl = resolveAvatarUrl(user) || resolveAvatarUrl(stored) || null;
  const displayName = resolveDisplayName(user) || t("You");
  const statusKey = STATUS_META[myStatus] ? myStatus : "online";
  const statusLabel = t(statusKey === "dnd" ? "Do Not Disturb" : STATUS_META[statusKey]?.label || "Online");
  const game = activityGameName(currentActivity);
  const sub = statusSubline({
    statusLabel,
    customStatus: me?.customStatus || me?.custom_status || "",
    game,
    narrow,
    t,
  });
  // Stories (draft B): "Hikâye ekle" + "+" on my avatar while I have no story, in place of
  // the plain status line (never over a game or a custom status).
  const ownStoryAdd = useOwnStoryAdd(user?.id) && !sub.hasGame && !(me?.customStatus || me?.custom_status);
  const avatarRef = useRef(null);
  const openStatus = () => {
    const r = avatarRef.current?.getBoundingClientRect();
    window.dispatchEvent(new CustomEvent(UVP_STATUS_EVENT, { detail: r ? { left: r.left, top: r.top, bottom: r.bottom, right: r.right } : null }));
  };

  const mod = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "") ? "⌘" : "Ctrl";
  const roomLabel = sessionRoomLabel(session, t);
  const transition = reduce ? { duration: 0.15 } : { type: "spring", bounce: 0, duration: 0.38 };

  const micIcon = muted ? <MicOff size={17} strokeWidth={2} /> : <Mic size={17} strokeWidth={2} />;
  const outIcon = deafened ? <HeadphoneOff size={17} strokeWidth={2} /> : <Headphones size={17} strokeWidth={2} />;

  const deviceMenus = (
    <>
      <CallDeviceMenu
        open={menu === "in"}
        anchorRef={micRef}
        alignRef={panelRef}
        title={t("Choose microphone")}
        groups={inputMenuGroups(deviceHook, t)}
        onClose={closeMenu}
        menuId="uvp-mic-menu"
      />
      <CallDeviceMenu
        open={menu === "out"}
        anchorRef={outRef}
        alignRef={panelRef}
        title={t("Choose speaker")}
        groups={outputMenuGroups(deviceHook, t)}
        onClose={closeMenu}
        menuId="uvp-out-menu"
      />
    </>
  );

  if (desk) {
    return (
      <section
        key="desk"
        ref={panelRef}
        className={`uvp is-desk${narrow ? " is-narrow" : ""}${live ? " is-live" : ""}`}
        aria-label={t("uvp.panel")}
        data-phase={session.phase}
      >
        {/* A minimised call's "Return to call" pill lands here (lib/callReturnSlot.js). */}
        <div ref={callReturnSlotRef} className="uvp-return-slot" />
        <AnimatePresence initial={false}>
          {live ? (
            <motion.div
              key="live"
              className="uvp-dv"
              initial={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
              animate={reduce ? { opacity: 1 } : { opacity: 1, height: "auto" }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
              transition={transition}
            >
              {handoffState.moving ? <HandoffPanelLine /> : <DeskVoiceRow
                connecting={session.phase === "connecting"}
                tone={tone}
                signalState={selfSignal.state}
                ping={session.phase === "connected" ? ping : null}
                roomLabel={roomLabel}
                onOpenRoom={openRoom}
                sharing={Boolean(session.screenSharing)}
                canShare={Boolean(session.canScreenShare)}
                onShare={toggleScreen}
                onLeave={disconnect}
              />}
            </motion.div>
          ) : handoffState.away ? (
            <motion.div
              key="away"
              className="uvp-dv"
              initial={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
              animate={reduce ? { opacity: 1 } : { opacity: 1, height: "auto" }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
              transition={transition}
            >
              <HandoffPanelLine />
            </motion.div>
          ) : null}
        </AnimatePresence>
        <DeskMeRow
          avatarRef={avatarRef}
          onOpenStatus={openStatus}
          displayName={displayName}
          user={user}
          avatarUrl={avatarUrl}
          statusKey={statusKey}
          sub={sub}
          ownStoryAdd={ownStoryAdd}
          mic={{
            anchorRef: micRef,
            off: muted,
            locked: micLocked,
            lockTip: micLockTip,
            open: menu === "in",
            icon: muted ? <MicOff size={18} strokeWidth={2} /> : <Mic size={18} strokeWidth={2} />,
            label: muted ? t("Unmute") : t("Mute"),
            menuLabel: t("Choose microphone"),
            shortcut: `${mod}+Shift+M`,
            onToggle: toggleMute,
            onMenu: () => setMenu((m) => (m === "in" ? null : "in")),
          }}
          out={{
            anchorRef: outRef,
            off: deafened,
            locked: deafenLocked,
            lockTip: deafenLockTip,
            open: menu === "out",
            icon: deafened ? <HeadphoneOff size={18} strokeWidth={2} /> : <Headphones size={18} strokeWidth={2} />,
            label: deafened ? t("Undeafen") : t("Deafen"),
            menuLabel: t("Choose speaker"),
            shortcut: `${mod}+Shift+D`,
            onToggle: toggleDeafen,
            onMenu: () => setMenu((m) => (m === "out" ? null : "out")),
          }}
          onOpenSettings={onOpenSettings}
        />
        {deviceMenus}
      </section>
    );
  }

  return (
    <section key="classic" ref={panelRef} className={`uvp${narrow ? " is-narrow" : ""}${live ? " is-live" : ""}`} aria-label={t("uvp.panel")} data-phase={session.phase}>
      {(handoffState.away && !live) || (handoffState.moving && live) ? (
        <div className="uvp-voice"><div className="uvp-voice-inner"><HandoffPanelLine /></div></div>
      ) : null}
      <AnimatePresence initial={false} mode="popLayout">
        {live ? (
          <motion.div
            key="live"
            className="uvp-voice"
            initial={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, height: "auto" }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={transition}
          >
            <div className="uvp-voice-inner">
              <div className="uvp-vtop">
                <span className="uvp-signal-wrap" title={ping != null ? t("uvp.pingTitle", { ms: ping }) : undefined}>
                  <SelfSignalButton state={selfSignal.state} rtt={ping} name={roomLabel} />
                </span>
                <button type="button" className="uvp-vtext" onClick={openRoom} title={roomLabel}>
                  <span className={`uvp-status ${session.phase === "connecting" ? "is-connecting" : ""}`}>
                    {session.phase === "connecting" ? t("uvp.connecting") : t("uvp.connected")}
                  </span>
                  <span className="uvp-room">
                    <span className="uvp-room-name">{roomLabel}</span>
                    {session.phase === "connected" && ping != null ? (
                      <span className={`uvp-ping tone-${tone}`}> · {ping} ms</span>
                    ) : null}
                  </span>
                </button>
                <button type="button" className="uvp-hang" onClick={disconnect} aria-label={t("Disconnect")} title={t("Disconnect")}>
                  <PhoneOff size={17} strokeWidth={2.1} />
                </button>
              </div>
              <div className="uvp-btns">
                <button
                  type="button"
                  className={`uvp-pill${session.screenSharing ? " is-on" : ""}`}
                  onClick={toggleScreen}
                  disabled={!session.canScreenShare}
                  aria-pressed={session.screenSharing}
                >
                  <MonitorUp size={16} strokeWidth={2} />
                  <span>{session.screenSharing ? t("uvp.stopShare") : narrow ? t("uvp.shareShort") : t("uvp.share")}</span>
                </button>
                <button
                  type="button"
                  className={`uvp-pill${muted ? " is-off" : ""}${micLocked ? " is-locked" : ""}`}
                  onClick={toggleMute}
                  aria-pressed={muted}
                  title={micLockTip || undefined}
                >
                  {micIcon}
                  <span>{micLocked ? t("svoice.serverMuted") : muted ? t("uvp.muted") : t("Microphone")}</span>
                  {micLocked ? <VoiceLockBadge className="uvp-lock is-inline" /> : null}
                </button>
                <button
                  type="button"
                  className={`uvp-pill${deafened ? " is-off" : ""}${deafenLocked ? " is-locked" : ""}`}
                  onClick={toggleDeafen}
                  aria-pressed={deafened}
                  title={deafenLockTip || undefined}
                >
                  {outIcon}
                  <span>{deafenLocked ? t("svoice.serverDeafened") : deafened ? t("uvp.deafened") : t("Deafen")}</span>
                  {deafenLocked ? <VoiceLockBadge className="uvp-lock is-inline" /> : null}
                </button>
              </div>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="idle"
            className="uvp-idle"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={reduce ? { duration: 0.12 } : { duration: 0.2 }}
          >
            <span className="uvp-dot" aria-hidden="true" />
            <span>{t("uvp.noVoice")}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="uvp-user">
        <button
          type="button"
          ref={avatarRef}
          data-uvp-avatar=""
          className="uvp-avatar"
          onClick={openStatus}
          aria-haspopup="menu"
          aria-label={`${displayName}, ${t("change status")}`}
        >
          <StoryRing userId={user?.id} size={narrow ? 36 : 40} own passive>
            <Avatar name={displayName} size={narrow ? 36 : 40} user={user} imageUrl={avatarUrl} animate="always" loading="eager" />
          </StoryRing>
          <span className={`uvp-status-dot status-${statusKey}`} />
        </button>
        <div className="uvp-name">
          <b>{displayName}</b>
          {ownStoryAdd ? <small><OwnStoryAddLine meId={user?.id} /></small> : sub.text ? (
            <small title={sub.title || sub.text}>
              {sub.hasGame ? <Gamepad2 size={13} strokeWidth={2} aria-hidden /> : null}
              <span>{sub.text}</span>
            </small>
          ) : null}
        </div>
        <OwnStoryPlusButton meId={user?.id} />
        <SplitControl
          anchorRef={micRef}
          off={muted}
          locked={micLocked}
          lockTip={micLockTip}
          open={menu === "in"}
          icon={micIcon}
          label={muted ? t("Unmute") : t("Mute")}
          menuLabel={t("Choose microphone")}
          shortcut={`${mod}+Shift+M`}
          onToggle={toggleMute}
          onMenu={() => setMenu((m) => (m === "in" ? null : "in"))}
        />
        <SplitControl
          anchorRef={outRef}
          off={deafened}
          locked={deafenLocked}
          lockTip={deafenLockTip}
          open={menu === "out"}
          icon={outIcon}
          label={deafened ? t("Undeafen") : t("Deafen")}
          menuLabel={t("Choose speaker")}
          shortcut={`${mod}+Shift+D`}
          onToggle={toggleDeafen}
          onMenu={() => setMenu((m) => (m === "out" ? null : "out"))}
        />
        <button type="button" className="uvp-gear" onClick={onOpenSettings} aria-label={t("settings.title")} title={t("settings.title")}>
          <Settings size={18} strokeWidth={1.9} />
        </button>
      </div>

      {deviceMenus}
    </section>
  );
}
