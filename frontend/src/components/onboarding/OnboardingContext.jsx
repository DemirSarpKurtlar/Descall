/**
 * "Başla panosu" state for the whole app (growth phase 2A). App.jsx mounts one provider
 * with the few app hooks it needs (join a server quietly, open a channel, leave, open a DM);
 * the dashboard, the sidebar block, the preview panel / sheet, the friends card and the
 * "joined" banner read it with useOnboarding(). Without a provider (old accounts, tests of
 * other screens) useOnboarding() returns null and nothing changes.
 */
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  getOnboardingState,
  saveOnboardingInterests,
  getServerPreview,
  trackFirstMessage,
  sendOnboardingEvent,
  setOnboardingHidden,
  undoOnboardingJoin,
  attachTeam,
  getTeamQr,
  setVoicePlan,
  rememberTeamGroup,
} from "../../api/onboarding";
import { joinPublicServer } from "../../api/servers";
import { sendFriendRequest } from "../../api/friends";
import { createGroup, createGroupInviteLink } from "../../api/groups";
import { introSentence, isKnownInactive, rememberInactive, toggleInterest, undoLeft, UNDO_SECONDS } from "../../lib/onboarding";
import { clearTeamCode, hourLabel, peekTeamCode, planPlatform, whatsappShareUrl } from "../../lib/firstWeek";
import { isDesktopShell } from "../../lib/desktopShell";
import { trLocativeTime } from "../../lib/trSuffix";
import { copyText as copyTextToClipboard } from "../../lib/copyText";
import { useT, useLocale } from "../../context/LocaleContext";
import { showOnbToast } from "./parts";
import { useMobile } from "../../hooks/useMobile";
import PersonalizeHost from "./personalize/PersonalizeHost";

const OnboardingContext = createContext(null);
const DirectoryDiscoverModal = lazy(() => import("../servers/DirectoryDiscoverModal"));

export function useOnboarding() {
  return useContext(OnboardingContext);
}

const STATE_POLL_MS = 60_000;
const STATE_REST_POLL_MS = 5 * 60_000;
const VIS_REFRESH_MIN_MS = 10_000;
/** 80-120 % of `ms`. */
function jitter(ms) {
  return Math.round(ms * (0.8 + Math.random() * 0.4));
}
const PREVIEW_POLL_MS = 8_000;
const TRACK_POLL_MS = 6_000;
const TRACK_FOR_MS = 5 * 60_000;
const SEND_TIMEOUT_MS = 9_000;

function visible() {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

function safeStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * @param {object} props
 * @param {object} props.me
 * @param {object} props.socket                    socket.io client (on / off / emit)
 * @param {(server: object) => void} props.onServerJoined   add a joined server to the list, no navigation
 * @param {(serverId: string, channelId?: string) => void} props.onOpenChannel
 * @param {(serverId: string) => Promise<void>} props.onLeaveServer
 * @param {(user: object) => void} props.onOpenDm
 * @param {(server: object) => void} props.onJoinedFromDiscover  a server joined in Keşfet (opens it)
 * @param {object[]} props.servers                  my servers (Keşfet marks them)
 * @param {() => void} props.onRefreshServers
 * @param {object} [props.api]                     test seam: replaces the network calls
 */
export function OnboardingProvider({
  me,
  socket,
  onServerJoined,
  onOpenChannel,
  onLeaveServer,
  onOpenDm,
  onJoinedFromDiscover,
  servers = [],
  onRefreshServers,
  onCallUser,
  onOpenGroup,
  onOpenHome,
  onOpenDownload,
  isMobile: isMobileProp,
  desktopApp: desktopAppProp,
  api: apiOverride,
  children,
}) {
  const t = useT();
  const { locale } = useLocale();
  const mobileInfo = useMobile();
  const isMobile = typeof isMobileProp === "boolean" ? isMobileProp : Boolean(mobileInfo?.isMobile);
  const api = useMemo(
    () => ({
      getState: getOnboardingState,
      saveInterests: saveOnboardingInterests,
      preview: getServerPreview,
      track: trackFirstMessage,
      event: sendOnboardingEvent,
      hide: setOnboardingHidden,
      undo: undoOnboardingJoin,
      join: joinPublicServer,
      friend: sendFriendRequest,
      attachTeam,
      teamQr: getTeamQr,
      setPlan: setVoicePlan,
      rememberGroup: rememberTeamGroup,
      createGroup,
      groupLink: createGroupInviteLink,
      ...(apiOverride || {}),
    }),
    [apiOverride]
  );
  const meId = me?.id ? String(me.id) : null;
  const myName = me?.displayName || me?.display_name || me?.username || "";
  const desktopApp = typeof desktopAppProp === "boolean" ? desktopAppProp : isDesktopShell();
  const platform = planPlatform({ isMobile, desktopApp });

  const [data, setData] = useState(null);
  const [status, setStatus] = useState("idle"); // idle | loading | ready | error | off
  const [interests, setInterests] = useState([]);
  const [previewTarget, setPreviewTarget] = useState(null); // { id, name, iconUrl, slot, category }
  const [preview, setPreview] = useState(null);
  const [previewState, setPreviewState] = useState("idle"); // idle | loading | ready | error
  const [previewChannel, setPreviewChannel] = useState(null);
  const [draft, setDraft] = useState("");
  const [draftEdited, setDraftEdited] = useState(false);
  const [send, setSend] = useState({ phase: "idle" }); // idle | joining | sending | sent | error | undone
  const [track, setTrack] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [joinedIds, setJoinedIds] = useState(() => new Set());
  const [friendReq, setFriendReq] = useState({});
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const saveTimer = useRef(null);
  const sendRef = useRef(send);
  sendRef.current = send;

  // Shared toast stack (draft A "Cam kart"); parts.jsx showOnbToast picks icon and copy.
  const tRef = useRef(t);
  tRef.current = t;
  const pushToast = useCallback((toast) => showOnbToast(tRef.current, toast), []);

  // ---- state
  // `load` must keep one identity per account: App passes a new onRefreshServers on every
  // render, and a `load` that followed it re-ran the mount effect below on every App render
  // (one /onboarding/state per render, ~19 a minute per user; DB incident 4-5 Dec 2026).
  const refreshServersRef = useRef(onRefreshServers);
  refreshServersRef.current = onRefreshServers;
  const loadFlight = useRef(null);
  const load = useCallback(
    async ({ quiet = false } = {}) => {
      if (!meId) return null;
      if (!quiet) setStatus((s) => (s === "ready" ? s : "loading"));
      if (loadFlight.current) return loadFlight.current;
      const run = loadState();
      loadFlight.current = run;
      try {
        return await run;
      } finally {
        if (loadFlight.current === run) loadFlight.current = null;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, meId]
  );
  async function loadState() {
    try {
      const res = await api.getState();
      if (!res?.inWindow && res?.inWindow !== undefined) {
        const store = safeStorage();
        if (store) rememberInactive(store, meId);
      }
      setData(res);
      setInterests(Array.isArray(res?.interests) ? res.interests : []);
      setStatus(res?.inWindow === false ? "off" : "ready");
      if (res?.community?.joinedNow) refreshServersRef.current?.();
      for (const p of res?.newlyPaid || []) pushToast({ kind: "reward", step: p.step, amount: p.amount });
      return res;
    } catch (err) {
      setStatus((s) => (s === "ready" ? s : "error"));
      return null;
    }
  }

  useEffect(() => {
    if (!meId) return undefined;
    const store = safeStorage();
    if (store && isKnownInactive(store, meId)) {
      setStatus("off");
      return undefined;
    }
    void load();
    return undefined;
  }, [meId, load]);

  const live = status === "ready" && Boolean(data?.inWindow);
  // DB incident 29 Nov 2026: a hidden or finished dashboard polls every 5 min, and every
  // wait is jittered, so the polls of all new accounts never line up.
  const resting = live && data?.active === false;
  useEffect(() => {
    if (!live) return undefined;
    let timer = null;
    let lastLoad = Date.now();
    const pollMs = resting ? STATE_REST_POLL_MS : STATE_POLL_MS;
    const quietLoad = () => {
      lastLoad = Date.now();
      void load({ quiet: true });
    };
    const schedule = () => {
      timer = setTimeout(() => {
        if (visible()) quietLoad();
        schedule();
      }, jitter(pollMs));
    };
    schedule();
    const onVis = () => {
      // Back on screen: refresh, unless the last load is only seconds old.
      if (visible() && Date.now() - lastLoad > VIS_REFRESH_MIN_MS) quietLoad();
    };
    document.addEventListener?.("visibilitychange", onVis);
    return () => {
      clearTimeout(timer);
      document.removeEventListener?.("visibilitychange", onVis);
    };
  }, [live, resting, load]);

  // ---- socket: rewards and the first-hello celebration
  useEffect(() => {
    if (!socket?.on || !live) return undefined;
    const onReward = (p) => {
      if (!p?.step || p.step === "first_message") return;
      pushToast({ kind: "reward", step: p.step, amount: Number(p.amount) || 0, capped: p.capped || null });
      void load({ quiet: true });
    };
    const onHello = (p) => {
      setSend((s) => (s.phase === "sent" ? { ...s, rewarded: true, rewardAmount: Number(p?.amount) || 0, badge: p?.badge || null } : s));
      pushToast({ kind: "badge", amount: Number(p?.amount) || 0, ms: 6000 });
      void load({ quiet: true });
    };
    socket.on("onboarding:reward", onReward);
    socket.on("onboarding:first-hello", onHello);
    return () => {
      socket.off?.("onboarding:reward", onReward);
      socket.off?.("onboarding:first-hello", onHello);
    };
  }, [socket, live, load, pushToast]);

  // ---- interests (optimistic, saved after a short pause)
  const chooseInterest = useCallback(
    (id) => {
      setInterests((prev) => {
        const next = toggleInterest(prev, id);
        clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(async () => {
          try {
            const res = await api.saveInterests(next);
            if (res?.paid) pushToast({ kind: "reward", step: res.paid.step, amount: res.paid.amount });
            void load({ quiet: true });
          } catch {
            pushToast({ kind: "error", text: t("onb.err.save") });
          }
        }, 450);
        return next;
      });
    },
    [api, load, pushToast, t]
  );
  useEffect(() => () => clearTimeout(saveTimer.current), []);

  // ---- preview
  const openPreview = useCallback(
    (target, { slot = "card", text = null } = {}) => {
      if (!target?.id) return;
      setPreviewTarget({ ...target, slot });
      setPreviewChannel(null);
      setPreviewState("loading");
      setPreview(null);
      if (sendRef.current.phase !== "sent") setSend({ phase: "idle" });
      if (text) {
        setDraft(text);
        setDraftEdited(true);
      } else {
        setDraftEdited(false);
      }
    },
    []
  );
  const closePreview = useCallback(() => {
    setPreviewTarget(null);
    setPreview(null);
    setPreviewState("idle");
  }, []);

  const previewId = previewTarget?.id || null;
  useEffect(() => {
    if (!previewId) return undefined;
    let alive = true;
    const fetchIt = async (first) => {
      try {
        const res = await api.preview(previewId, previewChannel);
        if (!alive) return;
        setPreview(res);
        setPreviewState("ready");
      } catch (err) {
        if (!alive) return;
        if (first) setPreviewState("error");
      }
    };
    void fetchIt(true);
    const id = setInterval(() => {
      if (visible()) void fetchIt(false);
    }, PREVIEW_POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [api, previewId, previewChannel]);

  // Ready sentence follows the previewed server until the user edits it.
  useEffect(() => {
    if (!previewTarget || draftEdited) return;
    setDraft(introSentence(t, { name: myName, category: previewTarget.category, interests }));
  }, [previewTarget, draftEdited, interests, myName, t]);

  const editDraft = useCallback((text) => {
    setDraft(String(text || "").slice(0, 300));
    setDraftEdited(true);
  }, []);

  // ---- join and send
  const emitMessage = useCallback(
    (serverId, channelId, content) =>
      new Promise((resolve, reject) => {
        if (!socket?.emit || socket.connected === false) {
          reject(Object.assign(new Error("offline"), { code: "OFFLINE" }));
          return;
        }
        const tempId = `onb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        let done = false;
        const finish = (fn, v) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          socket.off?.("server:channel:message", onMsg);
          socket.off?.("server:channel:message:error", onErr);
          fn(v);
        };
        const onMsg = (p) => {
          if (p?.tempId === tempId && p?.message?.id) finish(resolve, p.message);
        };
        const onErr = (p) => {
          if (p?.tempId === tempId) finish(reject, Object.assign(new Error(p?.message || "send failed"), { code: p?.code || "SEND_FAILED" }));
        };
        const timer = setTimeout(() => finish(reject, Object.assign(new Error("timeout"), { code: "TIMEOUT" })), SEND_TIMEOUT_MS);
        socket.on("server:channel:message", onMsg);
        socket.on("server:channel:message:error", onErr);
        socket.emit("server:channel:message", { serverId, channelId, tempId, content });
      }),
    [socket]
  );

  const join = useCallback(
    async ({ withText }) => {
      const target = previewTarget;
      if (!target?.id || ["joining", "sending"].includes(sendRef.current.phase)) return;
      const serverId = String(target.id);
      const text = String(withText || "").trim();
      const slot = target.slot || "card";
      setSend({ phase: "joining", serverId });
      void api.event("onboarding_joined", { server: serverId, slot, interest: interests.join(",") });
      let server = null;
      const alreadyMember = (data?.myServers || []).some((s) => String(s.id) === serverId) || joinedIds.has(serverId);
      // What this send can still earn: the join step (once) and the first message (once).
      const joinStep = (data?.checklist?.items || []).find((i) => i.id === "join");
      const joinBonus = !alreadyMember && joinStep && !joinStep.done ? joinStep.reward : 0;
      const helloBefore = Boolean(data?.firstHello?.at);
      try {
        if (!alreadyMember) {
          const res = await api.join(serverId);
          server = res?.server || null;
          if (server) onServerJoined?.(server);
          setJoinedIds((prev) => new Set(prev).add(serverId));
        }
      } catch (err) {
        setSend({ phase: "error", serverId, code: err?.code || null, text: err?.message || "" });
        return;
      }
      const channel = preview?.introChannel || null;
      if (!text || !channel) {
        setSend({ phase: "sent", serverId, joinedOnly: true, alreadyMember, server, startedAt: Date.now(), name: target.name, channelId: channel?.id || null, joinBonus, helloBefore });
        void load({ quiet: true });
        return;
      }
      setSend({ phase: "sending", serverId, server, alreadyMember });
      try {
        const message = await emitMessage(serverId, channel.id, text);
        const next = {
          phase: "sent",
          serverId,
          server,
          alreadyMember,
          channelId: channel.id,
          channelName: channel.name,
          messageId: String(message.id),
          text,
          startedAt: Date.now(),
          name: target.name,
          joinBonus,
          helloBefore,
        };
        setSend(next);
        // Follow the conversation where the message went (the preview polls it live).
        setPreviewChannel(channel.id);
        setTrack({ replies: 0, reactions: 0, repliers: [] });
        void load({ quiet: true });
        if (isMobile) onOpenChannel?.(serverId, channel.id);
      } catch (err) {
        setSend({ phase: "error", serverId, server, alreadyMember, code: err?.code || null, text: err?.message || "" });
      }
    },
    [api, data, emitMessage, interests, isMobile, joinedIds, load, onOpenChannel, onServerJoined, preview, previewTarget]
  );

  // countdown + tracking after a send
  useEffect(() => {
    if (send.phase !== "sent") return undefined;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [send.phase]);
  useEffect(() => {
    if (send.phase !== "sent" || !send.messageId) return undefined;
    let alive = true;
    const poll = async () => {
      if (!visible()) return;
      if (Date.now() - send.startedAt > TRACK_FOR_MS) return;
      try {
        const r = await api.track({ serverId: send.serverId, channelId: send.channelId, messageId: send.messageId });
        if (alive && r) setTrack(r);
      } catch {
        /* keep the last numbers */
      }
    };
    const first = setTimeout(poll, 2500);
    const id = setInterval(poll, TRACK_POLL_MS);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(id);
    };
  }, [api, send.phase, send.messageId, send.serverId, send.channelId, send.startedAt]);

  const undoSecondsLeft = send.phase === "sent" ? undoLeft(send.startedAt, now, UNDO_SECONDS) : 0;

  const undo = useCallback(async () => {
    const s = sendRef.current;
    if (s.phase !== "sent" || undoLeft(s.startedAt, Date.now(), UNDO_SECONDS) <= 0) return false;
    setSend({ ...s, phase: "undoing" });
    try {
      if (s.messageId && socket?.emit) socket.emit("server:channel:message:delete", { serverId: s.serverId, channelId: s.channelId, messageId: s.messageId });
      await api.undo({ messageId: s.messageId || null, serverId: s.serverId });
      if (!s.alreadyMember) await onLeaveServer?.(s.serverId);
      setJoinedIds((prev) => {
        const n = new Set(prev);
        n.delete(String(s.serverId));
        return n;
      });
      setSend({ phase: "undone", serverId: s.serverId, name: s.name });
      setTrack(null);
      void load({ quiet: true });
      return true;
    } catch {
      setSend({ ...s, phase: "sent" });
      pushToast({ kind: "error", text: t("onb.err.undo") });
      return false;
    }
  }, [api, load, onLeaveServer, pushToast, socket, t]);

  const dismissSend = useCallback(() => setSend({ phase: "idle" }), []);

  // ---- hide / reopen
  const setHidden = useCallback(
    async (hidden) => {
      setData((d) => (d ? { ...d, hidden, active: hidden ? false : d.active } : d));
      try {
        await api.hide(hidden);
      } finally {
        void load({ quiet: true });
      }
    },
    [api, load]
  );

  // ---- friends
  const addFriend = useCallback(
    async (user) => {
      if (!user?.username) return;
      setFriendReq((m) => ({ ...m, [user.id]: "sending" }));
      try {
        await api.friend(user.username);
        setFriendReq((m) => ({ ...m, [user.id]: "requested" }));
      } catch (err) {
        setFriendReq((m) => ({ ...m, [user.id]: "error" }));
        pushToast({ kind: "error", text: err?.message || t("onb.err.friend") });
      }
    },
    [api, pushToast, t]
  );

  const greet = useCallback(
    (user, text) =>
      new Promise((resolve) => {
        if (!user?.id || !socket?.emit || socket.connected === false) {
          pushToast({ kind: "error", text: t("onb.preview.offline") });
          resolve(false);
          return;
        }
        socket.emit("dm:send", { toUserId: user.id, text: String(text || "").trim().slice(0, 300) });
        void api.event("onboarding_greeted_inviter", { slot: "invite" });
        resolve(true);
      }),
    [api, pushToast, socket, t]
  );

  // ---- "İlk gün planı" (first-week draft A) ------------------------------------------
  const plan = data?.plan || null;
  const pair = plan?.pair || null;
  const pairName = pair ? pair.displayName || pair.username || "" : "";
  const [qr, setQr] = useState(null); // null | { state: "loading" } | { state: "ready", svg, url } | { state: "error" }
  const [busy, setBusy] = useState({}); // action -> true while it runs
  const run = useCallback(async (key, fn) => {
    setBusy((b) => (b[key] ? b : { ...b, [key]: true }));
    try {
      return await fn();
    } finally {
      setBusy((b) => {
        const n = { ...b };
        delete n[key];
        return n;
      });
    }
  }, []);

  // A sign-up that came through a team link (descall.com/d/...): befriend the pair too, once.
  const attachTried = useRef(false);
  useEffect(() => {
    if (!meId || attachTried.current || status !== "ready") return;
    const store = safeStorage();
    const kept = peekTeamCode(store);
    if (!kept) return;
    attachTried.current = true;
    (async () => {
      try {
        await api.attachTeam(kept.code);
        clearTeamCode(store);
        void load({ quiet: true });
      } catch (err) {
        // A refusal (own link, too late, another invite) is final; offline / 503 tries next boot.
        const s = Number(err?.status) || 0;
        if (s >= 400 && s < 500 && s !== 429) clearTeamCode(store);
      }
    })();
  }, [api, load, meId, status]);

  // Live team-link and evening-plan events.
  useEffect(() => {
    if (!socket?.on || !live) return undefined;
    const nameOf = (u) => u?.displayName || u?.username || "";
    const onTeam = (p) => {
      if (p?.kind === "joined") pushToast({ kind: "info", icon: "team", text: t("fw.toast.joined", { name: nameOf(p.who) }), ms: 6000 });
      else if (p?.kind === "signing_up") pushToast({ kind: "info", icon: "live", text: t("fw.toast.signingUp") });
      void load({ quiet: true });
    };
    const onPlan = (p) => {
      const name = nameOf(p?.from);
      if (p?.plan?.startsAt) pushToast({ kind: "info", icon: "plan", text: t("fw.toast.planFrom", { name, time: hourLabel(p.plan.hour) }) });
      else pushToast({ kind: "info", icon: "plan", text: t("fw.toast.planCancelled", { name }) });
      void load({ quiet: true });
    };
    const onReminder = (p) => {
      const time = String(p?.time || "");
      pushToast({ kind: "info", icon: "plan", text: t("fw.toast.reminder", { name: nameOf(p?.with), time, timeLoc: trLocativeTime(time) }), ms: 9000 });
    };
    socket.on("onboarding:team", onTeam);
    socket.on("onboarding:plan", onPlan);
    socket.on("onboarding:plan-reminder", onReminder);
    return () => {
      socket.off?.("onboarding:team", onTeam);
      socket.off?.("onboarding:plan", onPlan);
      socket.off?.("onboarding:plan-reminder", onReminder);
    };
  }, [socket, live, load, pushToast, t]);

  const patchPlan = useCallback((fn) => setData((d) => (d?.plan ? { ...d, plan: fn(d.plan) } : d)), []);

  // The one copy path (lib/copyText.js: web API, desktop app IPC, textarea fallback).
  const copyText = useCallback((text) => copyTextToClipboard(text), []);

  const teamUrl = plan?.teamLink?.url || "";
  const shareTeam = useCallback(
    async (channel) => {
      if (!teamUrl) return;
      void api.event("onboarding_team_shared", { channel });
      const text = t("fw.share.text");
      if (channel === "copy") {
        const ok = await copyText(teamUrl);
        pushToast(ok ? { kind: "info", icon: "copy", text: t("fw.toast.copied"), ms: 2600 } : { kind: "error", text: t("fw.err.copy") });
        return;
      }
      if (channel === "wa") {
        window.open(whatsappShareUrl(text, teamUrl), "_blank", "noopener,noreferrer");
        return;
      }
      if (channel === "ig") {
        const ok = await copyText(teamUrl);
        pushToast(ok ? { kind: "info", icon: "copy", text: t("fw.share.igHint"), ms: 4200 } : { kind: "error", text: t("fw.err.copy") });
        window.open("https://www.instagram.com/direct/inbox/", "_blank", "noopener,noreferrer");
        return;
      }
      if (channel === "qr") {
        if (qr) {
          setQr(null);
          return;
        }
        setQr({ state: "loading" });
        try {
          const res = await api.teamQr();
          setQr(res?.svg ? { state: "ready", svg: res.svg, url: res.url } : { state: "error" });
        } catch {
          setQr({ state: "error" });
        }
        return;
      }
      // "Diğer": the system share sheet where there is one, else copy.
      try {
        if (navigator?.share) {
          await navigator.share({ title: "Descall", text, url: teamUrl });
          return;
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
      const ok = await copyText(teamUrl);
      pushToast(ok ? { kind: "info", icon: "copy", text: t("fw.toast.copied"), ms: 2600 } : { kind: "error", text: t("fw.err.copy") });
    },
    [api, copyText, pushToast, qr, t, teamUrl]
  );

  const setPlanHour = useCallback(
    (hour) =>
      run("plan", async () => {
        if (!pair) {
          pushToast({ kind: "error", text: t("fw.err.noPair") });
          return;
        }
        const current = plan?.voicePlan?.hour ?? null;
        const next = current === hour ? null : hour;
        patchPlan((p) => ({ ...p, voicePlan: next == null ? null : { ...(p.voicePlan || { remind: true, byMe: true }), hour: next } }));
        try {
          const res = await api.setPlan({ hour: next });
          patchPlan((p) => ({ ...p, voicePlan: res?.plan ? { remind: true, ...p.voicePlan, ...res.plan } : null }));
        } catch {
          pushToast({ kind: "error", text: t("fw.err.plan") });
          void load({ quiet: true });
        }
      }),
    [api, load, pair, patchPlan, plan, pushToast, run, t]
  );

  const toggleRemind = useCallback(
    () =>
      run("remind", async () => {
        const vp = plan?.voicePlan;
        if (!vp) return;
        const remind = !vp.remind;
        patchPlan((p) => ({ ...p, voicePlan: p.voicePlan ? { ...p.voicePlan, remind } : p.voicePlan }));
        try {
          await api.setPlan({ remind });
        } catch {
          pushToast({ kind: "error", text: t("fw.err.plan") });
          void load({ quiet: true });
        }
      }),
    [api, load, patchPlan, plan, pushToast, run, t]
  );

  const createTeamGroup = useCallback(
    () =>
      run("group", async () => {
        if (plan?.groupId) {
          onOpenGroup?.({ id: plan.groupId });
          return;
        }
        const memberIds = (plan?.team || []).map((p) => String(p.id)).filter((id) => id && id !== meId);
        if (!memberIds.length) {
          pushToast({ kind: "error", text: t("fw.err.noPair") });
          return;
        }
        try {
          const res = await api.createGroup({ name: t("fw.team.name"), memberIds });
          const group = res?.group || res;
          if (!group?.id) throw new Error("no group");
          await api.rememberGroup(group.id).catch(() => null);
          patchPlan((p) => ({ ...p, groupId: String(group.id) }));
          pushToast({ kind: "info", icon: "team", text: t("fw.toast.groupCreated") });
          onOpenGroup?.(group);
        } catch {
          pushToast({ kind: "error", text: t("fw.err.group") });
        }
      }),
    [api, meId, onOpenGroup, patchPlan, plan, pushToast, run, t]
  );

  const copyTeamGroupLink = useCallback(
    () =>
      run("groupLink", async () => {
        if (!plan?.groupId) {
          await shareTeam("copy");
          return;
        }
        try {
          const res = await api.groupLink(plan.groupId);
          const url = res?.invite?.url;
          if (!url) throw new Error("no url");
          const ok = await copyText(url);
          pushToast(ok ? { kind: "info", icon: "copy", text: t("fw.team.groupLinkCopied"), ms: 2600 } : { kind: "error", text: t("fw.err.copy") });
        } catch {
          pushToast({ kind: "error", text: t("fw.err.generic") });
        }
      }),
    [api, copyText, plan, pushToast, run, shareTeam, t]
  );

  const callPair = useCallback(() => {
    if (!pair?.id) return;
    void api.event("onboarding_call_pair", { slot: pair.online ? "online" : "offline" });
    if (pair.online && onCallUser) onCallUser(pair, "voice");
    else onOpenDm?.(pair);
  }, [api, onCallUser, onOpenDm, pair]);

  const addKnown = useCallback(
    (user) => {
      void api.event("onboarding_fof_added", { slot: user?.viaPair ? "pair" : "server" });
      return addFriend(user);
    },
    [addFriend, api]
  );

  const openAddFriend = useCallback(() => {
    try {
      window.dispatchEvent(new Event("descall:open-add-friend"));
    } catch {
      /* ignore */
    }
  }, []);

  const openDownload = useCallback(() => {
    void api.event("onboarding_download", { slot: platform });
    if (onOpenDownload) onOpenDownload();
    else window.open("/download", "_blank", "noopener");
  }, [api, onOpenDownload, platform]);

  const value = useMemo(
    () => ({
      data,
      status,
      active: status === "ready" && Boolean(data?.active),
      inWindow: Boolean(data?.inWindow),
      hidden: Boolean(data?.hidden),
      interests,
      chooseInterest,
      refresh: load,
      previewTarget,
      preview,
      previewState,
      previewChannel,
      setPreviewChannel,
      openPreview,
      closePreview,
      draft,
      editDraft,
      draftEdited,
      send,
      track,
      undoSecondsLeft,
      joinAndSend: () => join({ withText: draft }),
      joinOnly: () => join({ withText: "" }),
      undo,
      dismissSend,
      setHidden,
      addFriend,
      friendReq,
      greet,
      pushToast,
      event: api.event,
      openChannel: onOpenChannel,
      openDm: onOpenDm,
      openDiscover: () => setDiscoverOpen(true),
      leaveServer: onLeaveServer,
      me,
      myName,
      isMobile,
      locale,
      platform,
      plan,
      pair,
      pairName,
      qr,
      closeQr: () => setQr(null),
      busy,
      shareTeam,
      setPlanHour,
      toggleRemind,
      createTeamGroup,
      copyTeamGroupLink,
      callPair,
      addKnown,
      openAddFriend,
      openDownload,
      openHome: onOpenHome,
    }),
    [
      data, status, interests, chooseInterest, load, previewTarget, preview, previewState, previewChannel, openPreview, closePreview,
      draft, editDraft, draftEdited, send, track, undoSecondsLeft, join, undo, dismissSend, setHidden, addFriend, friendReq, greet,
      pushToast, api, onOpenChannel, onOpenDm, onLeaveServer, me, myName, isMobile,
      locale, platform, plan, pair, pairName, qr, busy, shareTeam, setPlanHour, toggleRemind, createTeamGroup, copyTeamGroupLink,
      callPair, addKnown, openAddFriend, openDownload, onOpenHome,
    ]
  );

  return (
    <OnboardingContext.Provider value={value}>
      {children}
      <PersonalizeHost
        meId={meId}
        ready={status === "ready" || status === "off"}
        inWindow={status === "ready" && Boolean(data?.inWindow)}
        isMobile={isMobile}
        onJoined={() => {
          onRefreshServers?.();
          void load({ quiet: true });
        }}
        onHome={onOpenHome}
      />
      {discoverOpen ? (
        <Suspense fallback={null}>
          <DirectoryDiscoverModal
            myServers={servers}
            onClose={() => setDiscoverOpen(false)}
            onJoined={(server) => {
              setDiscoverOpen(false);
              onJoinedFromDiscover?.(server);
              void load({ quiet: true });
            }}
          />
        </Suspense>
      ) : null}
    </OnboardingContext.Provider>
  );
}

export default OnboardingContext;
