/**
 * App-level host of the in-app stories (draft B "Tam ekran"). Mounted once in App (lazy, like
 * StoryShareHost). Opens the viewer on `descall:story-view` ({ userId?, storyId?, stories?, user? })
 * and the composer on `descall:story-compose` ({ kind?, peerId?, badgeId? }); a push link
 * `/?story=<id>` opens the viewer at that story once and drops the parameter from the URL.
 * Draws the upload card of a running / failed upload (progress, retry, cancel) on every screen,
 * so closing the composer never loses a story.
 */
import { lazy, Suspense, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useLocale } from "../../context/LocaleContext";
import { getUpload, onUpload, retryStoryUpload, cancelStoryUpload } from "../../lib/stories/upload.js";
import { refreshStories, takePendingStoryOpen } from "../../lib/stories/store.js";
import { isPhoneLayout, storyIdFromSearch } from "../../lib/stories/layout.js";
import { CLOSE_FRIENDS_OPEN_EVENT, takePendingCloseFriendsOpen } from "../../lib/closeFriends/store.js";
import { IcX, IcRetry, IcCheck, IcWarn } from "./storyIcons.jsx";
import "../../styles/story-viewer.css";
import "../../styles/story-editor.css";

const StoryViewer = lazy(() => import("./StoryViewer.jsx"));
const StoryComposer = lazy(() => import("./StoryComposer.jsx"));
const CloseFriendsWindow = lazy(() => import("../closeFriends/CloseFriendsWindow.jsx"));

export const STORY_VIEW_EVENT = "descall:story-view";
export const STORY_COMPOSE_EVENT = "descall:story-compose";

function takeDeepLink() {
  if (typeof window === "undefined") return null;
  const id = storyIdFromSearch(window.location.search);
  if (!id) return null;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("story");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  } catch {
    /* keep the URL */
  }
  return id;
}

function useUpload() {
  return useSyncExternalStore(onUpload, getUpload, getUpload);
}

function UploadRing({ progress, busy }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 44 44" aria-hidden="true">
      <circle cx="22" cy="22" r={r} fill="none" stroke="rgba(255,255,255,.14)" strokeWidth="2.5" />
      {busy ? (
        <circle cx="22" cy="22" r={r} fill="none" stroke="var(--stv-brand-hi)" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="6 7" />
      ) : (
        <circle cx="22" cy="22" r={r} fill="none" stroke="var(--stv-brand-hi)" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0, Math.min(1, progress)))} transform="rotate(-90 22 22)" />
      )}
    </svg>
  );
}

function UploadCard({ upload, t }) {
  const [phone, setPhone] = useState(isPhoneLayout);
  useEffect(() => {
    const on = () => setPhone(isPhoneLayout());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  if (!upload) return null;
  const { status, progress = 0, error, canRetry, mediaKind } = upload;
  const busy = status === "uploading" || status === "processing";
  const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
  let line = "";
  if (status === "uploading") line = t("stov.up.uploading", { p: pct });
  else if (status === "processing") line = mediaKind === "video" ? t("stov.up.processingVideo") : t("stov.up.processing");
  else if (status === "failed") line = t(`stov.err.${error || "failed"}`);
  const title = status === "done" ? t("stov.up.done") : status === "failed" ? t("stov.up.failed") : t("stov.up.title");
  return (
    <div
      className={`stv-up stv-glass${busy ? " is-busy" : ""}${phone ? " is-phone" : ""}`}
      role={status === "failed" ? "alert" : "status"}
      aria-live="polite"
      data-testid="stv-upload"
      data-status={status}
    >
      <div className="stv-up-av">
        {status === "done" ? <IcCheck size={20} weight="bold" /> : status === "failed" ? <IcWarn size={20} weight="fill" /> : <UploadRing progress={progress} busy={status === "processing"} />}
      </div>
      <div className={`stv-up-t${status === "failed" ? " err" : ""}`}>
        <b>{title}</b>
        {line ? <span>{line}</span> : null}
      </div>
      {status === "failed" && canRetry ? (
        <button type="button" className="stv-btn sm" onClick={() => retryStoryUpload()} data-testid="stv-upload-retry">
          <IcRetry size={14} weight="bold" />
          {t("stov.up.retry")}
        </button>
      ) : null}
      {status !== "done" ? (
        <button
          type="button"
          className="stv-up-x"
          onClick={() => cancelStoryUpload()}
          aria-label={status === "failed" ? t("stov.up.dismiss") : t("stov.up.cancel")}
          data-testid="stv-upload-cancel"
        >
          <IcX size={16} weight="bold" />
        </button>
      ) : null}
      {status === "uploading" ? <div className="stv-up-bar" aria-hidden="true"><i style={{ transform: `scaleX(${pct / 100})` }} /></div> : null}
    </div>
  );
}

export default function StoryHost({ me = null, friends = [], onNavigate = null }) {
  const { t } = useLocale();
  const [view, setView] = useState(null); // detail of descall:story-view
  const [compose, setCompose] = useState(null); // detail of descall:story-compose
  const [closeList, setCloseList] = useState(null); // detail of descall:close-friends-open
  const upload = useUpload();

  useEffect(() => {
    const onOpen = (e) => {
      takePendingCloseFriendsOpen();
      setCloseList({ ...(e?.detail || {}), at: Date.now() });
    };
    window.addEventListener(CLOSE_FRIENDS_OPEN_EVENT, onOpen);
    const early = takePendingCloseFriendsOpen();
    if (early) setCloseList({ ...early, at: Date.now() });
    return () => window.removeEventListener(CLOSE_FRIENDS_OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    const onView = (e) => {
      takePendingStoryOpen();
      setCompose(null);
      setView({ ...(e?.detail || {}), at: Date.now() });
    };
    const onCompose = (e) => {
      takePendingStoryOpen();
      setView(null);
      setCompose({ ...(e?.detail || {}), at: Date.now() });
    };
    window.addEventListener(STORY_VIEW_EVENT, onView);
    window.addEventListener(STORY_COMPOSE_EVENT, onCompose);
    const pending = takePendingStoryOpen();
    const deep = takeDeepLink();
    if (pending?.type === STORY_COMPOSE_EVENT) setCompose({ ...(pending.detail || {}), at: Date.now() });
    else if (pending) setView({ ...(pending.detail || {}), at: Date.now() });
    else if (deep) setView({ storyId: deep, at: Date.now() });
    return () => {
      window.removeEventListener(STORY_VIEW_EVENT, onView);
      window.removeEventListener(STORY_COMPOSE_EVENT, onCompose);
    };
  }, []);

  useEffect(() => {
    if (me?.id) refreshStories()?.catch?.(() => {});
  }, [me?.id]);

  const navigate = useCallback((to) => {
    if (typeof onNavigate === "function") onNavigate(to);
  }, [onNavigate]);

  if (!me?.id) return null;
  return (
    <>
      <Suspense fallback={null}>
        {view ? (
          <StoryViewer
            key={view.at}
            detail={view}
            me={me}
            onClose={() => setView(null)}
            onNavigate={navigate}
            onCompose={(d) => {
              setView(null);
              setCompose({ ...(d || {}), at: Date.now() });
            }}
          />
        ) : null}
        {compose ? (
          <StoryComposer key={compose.at} detail={compose} me={me} friends={friends} onClose={() => setCompose(null)} onNavigate={navigate} />
        ) : null}
        {closeList ? <CloseFriendsWindow key={closeList.at} initialTab={closeList.tab || "list"} onClose={() => setCloseList(null)} /> : null}
      </Suspense>
      {view || compose ? null : <UploadCard upload={upload} t={t} />}
    </>
  );
}
