/**
 * Server events glue, mounted once in App: the events window (list / detail / create), the
 * in-app reminder card (desktop bottom right, phone top banner) with a desktop notification when
 * the window is in the background, the notification buttons ("Kanala git", "Etkinliği aç",
 * "Bu kez sustur") and `?event=` links. Other code talks to it with window events:
 *   descall:server-events-open   { serverId, eventId?, tab? }
 *   descall:server-event-create  { serverId }       (lib/serverEventsEntry.js, server menu)
 *   descall:server-event-join    { serverId, channelId, channelName?, channelType? }
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, X } from "../../ui/Icon.jsx";
import OverlayPortal from "../../ui/OverlayPortal.jsx";
import useModalFocus from "../../../hooks/useModalFocus";
import { useMobile } from "../../../hooks/useMobile";
import { useLocale } from "../../../context/LocaleContext";
import "../../../styles/server-events.css";
import { useToast } from "../../../context/ToastContext";
import { confirmAction } from "../../../lib/glassConfirm";
import { copyText } from "../../../lib/copyText";
import { requestRulesCard } from "../../../lib/rulesScreening";
import notificationService from "../../../lib/notificationService";
import { serverPath } from "../../../lib/appRoutes";
import {
  attachServerEventsSocket,
  applyServerEvent,
  detachServerEventsSocket,
  loadServerEvents,
  serverEventsOf,
} from "../../../lib/serverEventsStore";
import {
  cancelServerEvent,
  createServerEvent,
  endServerEvent,
  getServerEvent,
  listServerEvents,
  removeServerEventInterest,
  setServerEventInterest,
  startServerEvent,
  updateServerEvent,
  uploadServerEventCover,
} from "../../../api/serverEvents";
import { draftOf, eventIdFromSearch, eventLink, newDraft, toMs } from "../../../lib/serverEvents.js";
import ServerEventCover from "./ServerEventCover.jsx";
import ServerEventCreate from "./ServerEventCreate.jsx";
import { EventDetail, EventsList, WINDOW_Z } from "./ServerEventsWindow.jsx";
import { useServerEventsTick, whenLine } from "./eventsUi.jsx";

const REMIND_KEYS = { pre15: "sev.remindPre15", start: "sev.remindStart", changed: "sev.remindChanged", cancelled: "sev.remindCancelled" };
const REMIND_MS = 20_000;

function sameId(a, b) {
  return String(a || "").toLowerCase() === String(b || "").toLowerCase();
}

function backgrounded() {
  if (typeof document === "undefined") return false;
  return document.visibilityState === "hidden" || (typeof document.hasFocus === "function" && !document.hasFocus());
}

function ReminderCard({ item, t, locale, phone, onGo, onOpen, onClose }) {
  const ev = {
    id: item.eventId,
    serverId: item.serverId,
    title: item.title,
    locationKind: item.locationKind,
    channelId: item.channelId,
    channel: item.channelName ? { id: item.channelId, name: item.channelName } : null,
    locationText: item.locationText,
    startsAt: item.occurrenceStart,
    occurrence: { start: item.occurrenceStart, end: null },
    coverPreset: item.coverPreset,
    coverUrl: item.coverUrl,
    status: "scheduled",
  };
  const place = item.locationKind === "external" ? item.locationText : item.channelName;
  const canGo = Boolean(item.channelId) && item.kind !== "cancelled";
  return (
    <div className={`sev-remind${phone ? " is-phone" : ""}`} role="status" aria-live="polite" data-testid="sev-remind">
      <div className="sev-remind-top">
        <ServerEventCover event={ev} className="sev-remind-cover" />
        <div className="sev-remind-text">
          <div className="sev-remind-from">
            <Bell size={13} aria-hidden="true" />
            <span>Descall · {item.serverName}</span>
            <span className="sev-grow" />
            <span className="sev-dim">{t("sev.now")}</span>
          </div>
          <strong className="sev-remind-title">{t(REMIND_KEYS[item.kind] || "sev.remindPre15", { title: item.title })}</strong>
          <span className="sev-remind-body">
            {whenLine(ev, Date.now(), locale, t, { caps: false })}
            {place ? ` · ${place}` : ""}
          </span>
          {item.kind === "pre15" || item.kind === "start" ? <span className="sev-remind-why">{t("sev.remindWhy")}</span> : null}
        </div>
        <button type="button" className="sev-icon-btn" onClick={onClose} aria-label={t("sev.close")}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="sev-remind-actions">
        {canGo ? (
          <button type="button" className="sev-btn is-primary is-small" onClick={onGo} data-testid="sev-remind-go">
            {t("sev.goChannel")}
          </button>
        ) : null}
        <button type="button" className="sev-btn is-ghost is-small" onClick={onOpen}>
          {t("sev.openEvent")}
        </button>
      </div>
    </div>
  );
}

export default function ServerEventsHost({ socket, serverVoice, navigate, servers = [], me = null }) {
  const { t, locale } = useLocale();
  const { toast } = useToast();
  const { isMobile } = useMobile();
  const now = Date.now();
  useServerEventsTick();

  const [win, setWin] = useState(null); // { serverId, view: list|detail|create, eventId, from }
  const [scope, setScope] = useState("upcoming");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState(null);
  const [draft, setDraft] = useState(null);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);
  const [reminders, setReminders] = useState([]);
  const panelRef = useRef(null);
  const voiceRef = useRef(serverVoice);
  voiceRef.current = serverVoice;
  const socketRef = useRef(socket);
  socketRef.current = socket;
  const navRef = useRef(navigate);
  navRef.current = navigate;
  const serversRef = useRef(servers);
  serversRef.current = servers;
  const winRef = useRef(win);
  winRef.current = win;

  const server = win ? (servers || []).find((s) => sameId(s.id, win.serverId)) || { id: win.serverId, name: "" } : null;
  const storeEntry = win ? serverEventsOf(win.serverId) : null;
  const channels = data?.channels || storeEntry?.channels || [];

  useModalFocus(Boolean(win), panelRef);

  useEffect(() => {
    if (!socket?.on) return undefined;
    attachServerEventsSocket(socket);
    return () => detachServerEventsSocket();
  }, [socket]);

  // ── list of the open window ────────────────────────────────────────────────────────────
  const reload = useCallback(async (serverId, sc) => {
    setLoading(true);
    try {
      const r = await listServerEvents(serverId, sc);
      if (winRef.current && sameId(winRef.current.serverId, serverId)) setData(r);
    } catch (err) {
      if (err?.status === 404 || err?.status === 403) setWin(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!win?.serverId) return;
    void reload(win.serverId, scope);
  }, [win?.serverId, scope, reload]);

  useEffect(() => {
    const onChanged = (e) => {
      const p = e?.detail || {};
      const w = winRef.current;
      if (!w || !sameId(p.serverId, w.serverId)) return;
      void reload(w.serverId, scope);
      if (w.view === "detail" && w.eventId && sameId(p.eventId, w.eventId)) {
        getServerEvent(w.serverId, w.eventId)
          .then((r) => r?.event && setDetail(r.event))
          .catch(() => {});
      }
    };
    window.addEventListener("descall:server-events-changed", onChanged);
    return () => window.removeEventListener("descall:server-events-changed", onChanged);
  }, [scope, reload]);

  const replaceEvent = useCallback((ev) => {
    if (!ev?.id) return;
    applyServerEvent(ev);
    setData((d) => (d ? { ...d, events: (d.events || []).map((x) => (x.id === ev.id ? ev : x)) } : d));
    setDetail((d) => (d && d.id === ev.id ? ev : d));
  }, []);

  // ── opening ────────────────────────────────────────────────────────────────────────────
  const openWindow = useCallback((serverId, { eventId = null, tab = null } = {}) => {
    if (!serverId) return;
    setFormError(null);
    setEditing(null);
    setDraft(null);
    if (tab && ["upcoming", "interested", "past"].includes(tab)) setScope(tab);
    if (eventId) {
      setDetail(null);
      setWin({ serverId, view: "detail", eventId, from: null });
      getServerEvent(serverId, eventId)
        .then((r) => {
          if (r?.event) setDetail(r.event);
        })
        .catch((err) => {
          toast(t(err?.status === 404 ? "sev.err.not_found" : "sev.err.generic"), "error");
          setWin({ serverId, view: "list", eventId: null, from: null });
        });
      return;
    }
    setWin({ serverId, view: "list", eventId: null, from: null });
  }, [t, toast]);

  const openCreate = useCallback((serverId, { from = null } = {}) => {
    if (!serverId) return;
    setFormError(null);
    setEditing(null);
    setDraft(newDraft(Date.now()));
    setWin({ serverId, view: "create", eventId: null, from });
    void loadServerEvents(serverId);
  }, []);

  const close = useCallback(() => {
    setWin(null);
    setDetail(null);
    setDraft(null);
    setEditing(null);
    setFormError(null);
  }, []);

  // ── joining ────────────────────────────────────────────────────────────────────────────
  const joinChannel = useCallback(async ({ serverId, channelId, channelName = null, channelType = null }) => {
    if (!serverId || !channelId) return;
    close();
    navRef.current?.(serverPath(serverId, channelId));
    const known = (serversRef.current || []).find((s) => sameId(s.id, serverId));
    const ch = (known?.channels || []).find((c) => sameId(c.id, channelId)) || serverEventsOf(serverId)?.channels?.find((c) => sameId(c.id, channelId));
    const channel = { id: channelId, name: ch?.name || channelName || "voice", type: ch?.type || channelType || "voice" };
    for (let i = 0; i < 20 && !socketRef.current?.connected; i += 1) await new Promise((r) => setTimeout(r, 250));
    try {
      const sv = voiceRef.current;
      if (sv?.activeChannelId && sameId(sv.activeChannelId, channelId)) return;
      await sv?.join?.(serverId, channel);
    } catch {
      /* the channel view shows the join error */
    }
  }, [close]);

  // ── window events from the rest of the app ─────────────────────────────────────────────
  useEffect(() => {
    const onOpen = (e) => {
      const d = e?.detail || {};
      openWindow(d.serverId, { eventId: d.eventId || null, tab: d.tab || null });
    };
    const onCreate = (e) => openCreate(e?.detail?.serverId);
    const onJoin = (e) => void joinChannel(e?.detail || {});
    window.addEventListener("descall:server-events-open", onOpen);
    window.addEventListener("descall:server-event-create", onCreate);
    window.addEventListener("descall:server-event-join", onJoin);
    return () => {
      window.removeEventListener("descall:server-events-open", onOpen);
      window.removeEventListener("descall:server-event-create", onCreate);
      window.removeEventListener("descall:server-event-join", onJoin);
    };
  }, [openWindow, openCreate, joinChannel]);

  // ── reminders ──────────────────────────────────────────────────────────────────────────
  const dismissReminder = useCallback((key) => setReminders((list) => list.filter((r) => r.key !== key)), []);

  useEffect(() => {
    if (!socket?.on) return undefined;
    const onReminder = (p = {}) => {
      if (!p.eventId || !p.serverId) return;
      const key = `${p.eventId}:${p.kind}:${p.occurrenceStart || ""}`;
      setReminders((list) => [...list.filter((r) => r.key !== key), { ...p, key, at: Date.now() }].slice(-3));
      window.setTimeout(() => dismissReminder(key), REMIND_MS);
      if (backgrounded()) {
        const place = p.locationKind === "external" ? p.locationText : p.channelName;
        notificationService.show({
          title: t(REMIND_KEYS[p.kind] || "sev.remindPre15", { title: p.title || "" }),
          body: [p.serverName, place].filter(Boolean).join(" · "),
          tag: `sev-${p.eventId}`,
          data: { type: "server-event", serverId: p.serverId, channelId: p.channelId || null, eventId: p.eventId, sevKind: p.kind },
        });
      }
    };
    socket.on("server:event:reminder", onReminder);
    return () => socket.off?.("server:event:reminder", onReminder);
  }, [socket, t, dismissReminder]);

  const muteOnce = useCallback(async (serverId, eventId) => {
    try {
      const r = await setServerEventInterest(serverId, eventId, { skipThisTime: true });
      if (r?.event) replaceEvent(r.event);
      toast(t("sev.skipped"), "info");
    } catch {
      toast(t("sev.err.generic"), "error");
    }
  }, [replaceEvent, t, toast]);

  // Notification taps: desktop card, web push, iOS push buttons (sev_go / sev_open / sev_mute).
  useEffect(() => {
    const onClick = (event) => {
      const d = event?.detail?.data && typeof event.detail.data === "object" ? event.detail.data : event?.detail || {};
      if (d.type !== "server-event" || !d.serverId) return;
      const action = d.action || d.actionIdentifier || "";
      if (action === "sev_mute" && d.eventId) {
        void muteOnce(d.serverId, d.eventId);
        return;
      }
      if (action === "sev_go" && d.channelId) {
        void joinChannel({ serverId: d.serverId, channelId: d.channelId });
        return;
      }
      navRef.current?.(serverPath(d.serverId, d.channelId || null));
      if (d.eventId) openWindow(d.serverId, { eventId: d.eventId });
    };
    window.addEventListener("descall:notification-click", onClick);
    return () => window.removeEventListener("descall:notification-click", onClick);
  }, [joinChannel, muteOnce, openWindow]);

  // A push / link opened the app: /servers/<id>[/<channel>]?event=<id>[&sevAction=sev_go]
  useEffect(() => {
    if (typeof window === "undefined") return;
    const eventId = eventIdFromSearch(window.location.search);
    const m = window.location.pathname.match(/^\/servers\/([^/?#]+)(?:\/([^/?#]+))?/);
    if (!eventId || !m) return;
    let params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      return;
    }
    const action = params.get("sevAction");
    params.delete("event");
    params.delete("sevAction");
    const rest = params.toString();
    try {
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
    } catch {
      /* keep the URL */
    }
    const serverId = decodeURIComponent(m[1]);
    const channelId = m[2] ? decodeURIComponent(m[2]) : null;
    const timer = window.setTimeout(() => {
      if (action === "sev_mute") void muteOnce(serverId, eventId);
      else if (action === "sev_go" && channelId) void joinChannel({ serverId, channelId });
      else openWindow(serverId, { eventId });
    }, 1200);
    return () => window.clearTimeout(timer);
    // Once per app start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── actions used by the list / detail ──────────────────────────────────────────────────
  const actions = {
    open: (ev) => {
      setDetail(ev);
      setWin((w) => (w ? { ...w, view: "detail", eventId: ev.id, from: "list" } : w));
    },
    join: (ev) => void joinChannel({ serverId: ev.serverId, channelId: ev.channelId, channelName: ev.channel?.name, channelType: ev.locationKind }),
    toggleInterest: async (ev) => {
      const on = !ev.interested;
      replaceEvent({ ...ev, interested: on, interestedCount: Math.max(0, (ev.interestedCount || 0) + (on ? 1 : -1)) });
      try {
        const r = on ? await setServerEventInterest(ev.serverId, ev.id, {}) : await removeServerEventInterest(ev.serverId, ev.id);
        if (r?.event) replaceEvent(r.event);
      } catch (err) {
        replaceEvent(ev);
        // Rules screening: a member who has not accepted the rules yet gets the rules card.
        if (err?.code === "RULES_REQUIRED") {
          requestRulesCard({ reason: "event", serverId: ev.serverId });
          toast(t("rsc.err.required"), "error");
          return;
        }
        toast(t(err?.code ? `sev.err.${err.code}` : "sev.err.generic"), "error");
      }
    },
    setNotify: async (ev, patch) => {
      const notify = { ...(ev.notify || {}) };
      if ("notifyBefore" in patch) notify.before = patch.notifyBefore;
      if ("notifyStart" in patch) notify.start = patch.notifyStart;
      if ("skipThisTime" in patch) notify.skipThisTime = patch.skipThisTime;
      replaceEvent({ ...ev, notify });
      try {
        const r = await setServerEventInterest(ev.serverId, ev.id, patch);
        if (r?.event) replaceEvent(r.event);
        if (patch.skipThisTime) toast(t("sev.skipped"), "info");
      } catch {
        replaceEvent(ev);
        toast(t("sev.err.generic"), "error");
      }
    },
    copyLink: async (ev) => {
      const ok = await copyText(eventLink(ev));
      toast(t(ok === false ? "sev.err.generic" : "sev.copied"), ok === false ? "error" : "info");
    },
    edit: (ev) => {
      setFormError(null);
      setEditing(ev);
      setDraft({ ...draftOf(ev), coverUrl: ev.coverUrl || null });
      setWin((w) => (w ? { ...w, view: "create", eventId: ev.id, from: w.view } : w));
    },
    start: async (ev) => {
      try {
        const r = await startServerEvent(ev.serverId, ev.id);
        if (r?.event) replaceEvent(r.event);
        toast(t("sev.started"), "info");
      } catch (err) {
        toast(t(err?.code ? `sev.err.${err.code}` : "sev.err.generic"), "error");
      }
    },
    end: async (ev) => {
      try {
        const r = await endServerEvent(ev.serverId, ev.id);
        if (r?.event) replaceEvent(r.event);
        toast(t("sev.ended"), "info");
      } catch (err) {
        toast(t(err?.code ? `sev.err.${err.code}` : "sev.err.generic"), "error");
      }
    },
    cancel: async (ev) => {
      const ok = await confirmAction({ title: t("sev.cancelTitle"), message: t("sev.cancelBody", { title: ev.title }), confirmLabel: t("sev.cancelYes"), cancelLabel: t("sev.keep"), danger: true });
      if (!ok) return;
      try {
        await cancelServerEvent(ev.serverId, ev.id);
        const gone = { ...ev, status: "cancelled" };
        applyServerEvent(gone);
        setData((d) => (d ? { ...d, events: (d.events || []).filter((x) => x.id !== ev.id) } : d));
        setDetail((d) => (d && d.id === ev.id ? gone : d));
        toast(t("sev.cancelled"), "info");
      } catch (err) {
        toast(t(err?.code ? `sev.err.${err.code}` : "sev.err.generic"), "error");
      }
    },
    create: () => openCreate(win?.serverId, { from: "list" }),
  };

  const submit = async (body) => {
    if (!win || busy) return;
    setBusy(true);
    setFormError(null);
    try {
      const file = draft?.coverFile || null;
      let r;
      if (editing) {
        const patch = { ...body };
        if (toMs(patch.startsAt) === toMs(editing.startsAt)) delete patch.startsAt;
        r = await updateServerEvent(win.serverId, editing.id, patch);
      } else {
        r = await createServerEvent(win.serverId, body);
      }
      let ev = r?.event;
      if (ev && file) {
        try {
          const up = await uploadServerEventCover(win.serverId, ev.id, file);
          if (up?.event) ev = up.event;
        } catch (err) {
          toast(t(err?.code ? `sev.err.${err.code}` : "sev.err.generic"), "error");
        }
      }
      if (ev) applyServerEvent(ev);
      void loadServerEvents(win.serverId, { force: true });
      toast(t(editing ? "sev.saved" : "sev.created"), "info");
      setDraft(null);
      setEditing(null);
      if (ev) {
        setDetail(ev);
        setWin((w) => (w ? { ...w, view: "detail", eventId: ev.id, from: "list" } : w));
      } else {
        setWin((w) => (w ? { ...w, view: "list" } : w));
      }
    } catch (err) {
      if (err?.code === "RULES_REQUIRED") requestRulesCard({ reason: "event", serverId: win.serverId });
      const field = err?.body?.field || null;
      setFormError({ code: err?.code || "generic", field });
    } finally {
      setBusy(false);
    }
  };

  const backFromCreate = () => {
    setFormError(null);
    if (!win) return;
    if (editing && win.from === "detail") {
      setEditing(null);
      setDraft(null);
      setWin({ ...win, view: "detail", eventId: editing.id });
      return;
    }
    if (win.from === "list") {
      setEditing(null);
      setDraft(null);
      setWin({ ...win, view: "list", eventId: null });
      return;
    }
    close();
  };

  useEffect(() => {
    if (!win) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector(".glass-action-menu, .gam-menu[data-open='true']")) return;
      e.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [win, close]);

  const list = (data?.events || []).filter(Boolean);
  const view = win?.view;
  const shownDetail = detail && win?.eventId && sameId(detail.id, win.eventId) ? detail : null;

  return (
    <>
      {win ? (
        <OverlayPortal>
          <div className="sev-scrim" style={{ zIndex: WINDOW_Z }} onMouseDown={(e) => e.target === e.currentTarget && close()} data-testid="sev-scrim">
            <div
              ref={panelRef}
              className={`sev-window is-${view}${isMobile ? " is-phone" : ""}`}
              role="dialog"
              aria-modal="true"
              aria-labelledby="sev-window-title"
              data-testid="sev-window"
            >
              {view === "list" ? (
                <EventsList server={server} data={data || storeEntry} scope={scope} setScope={setScope} list={list} loading={loading && !data} now={now} actions={actions} onClose={close} />
              ) : null}
              {view === "detail" ? (
                shownDetail ? (
                  <>
                    <h2 id="sev-window-title" className="sev-sr-only">{shownDetail.title}</h2>
                    <EventDetail
                      ev={shownDetail}
                      now={now}
                      t={t}
                      locale={locale}
                      actions={actions}
                      onClose={close}
                      onBack={() => setWin((w) => (w ? { ...w, view: "list", eventId: null } : w))}
                    />
                  </>
                ) : (
                  <p className="sev-empty" id="sev-window-title">{t("sev.loading")}</p>
                )
              ) : null}
              {view === "create" && draft ? (
                <ServerEventCreate
                  server={server}
                  channels={channels}
                  draft={draft}
                  setDraft={setDraft}
                  editing={editing}
                  busy={busy}
                  error={formError}
                  me={me}
                  phone={isMobile}
                  onClose={backFromCreate}
                  onSubmit={submit}
                />
              ) : null}
            </div>
          </div>
        </OverlayPortal>
      ) : null}
      {reminders.length ? (
        <OverlayPortal>
          <div className={`sev-remind-stack${isMobile ? " is-phone" : ""}`}>
            {reminders.map((r) => (
              <ReminderCard
                key={r.key}
                item={r}
                t={t}
                locale={locale}
                phone={isMobile}
                onClose={() => dismissReminder(r.key)}
                onGo={() => {
                  dismissReminder(r.key);
                  void joinChannel({ serverId: r.serverId, channelId: r.channelId, channelName: r.channelName, channelType: r.locationKind });
                }}
                onOpen={() => {
                  dismissReminder(r.key);
                  navRef.current?.(serverPath(r.serverId));
                  openWindow(r.serverId, { eventId: r.eventId });
                }}
              />
            ))}
          </div>
        </OverlayPortal>
      ) : null}
    </>
  );
}
