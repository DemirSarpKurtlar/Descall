import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { attachDmStreakSocket, refreshDmStreaks, resetDmStreaks } from "./lib/dmStreakStore";
import { attachDailyWheelSocket, resetDailyWheel } from "./lib/dailyWheelStore";
import { attachAnniversarySocket, refreshAnniversaryToday, resetAnniversaries } from "./lib/friendAnniversaryStore";
import { bindChatGameSocket, setChatGamesMe } from "./lib/chatGames/store";
import { plainPreview as plainGamePreview } from "./lib/chatGames/model";
import { attachWhiteboardSocket } from "./lib/whiteboard/session.js";
import { noteTextChannel } from "./lib/whiteboard/share.js";
import { WhiteboardInviteHost } from "./components/whiteboard/WhiteboardDock.jsx";
import { attachStoriesSocket, openStoryViewer, resetStories } from "./lib/stories/store";
import { attachUnreadMarksSocket, clearUnreadMark, getUnreadMark, loadUnreadMarks, markUnread as markUnreadStore, noteUnreadMarkMessage, resetUnreadMarks, restoreUnreadMark, syncUnreadMarkLoaded, unreadMarksReady, useUnreadMarks } from "./lib/unreadMarksStore";
import { markKey as unreadMarkKey, overlayCounts as overlayUnreadMarks } from "./lib/unreadMarks";
import { attachBirthdaysSocket, resetBirthdays } from "./lib/birthdays/store.js";
import { attachCloseFriendsSocket, resetCloseFriends } from "./lib/closeFriends/store";
import { attachYearSocket } from "./lib/yearRecap/store";
import { storyIdFromSearch, storyNotificationTarget } from "./lib/stories/links";
import { pokePreviewToken, storyReactPreviewToken } from "./lib/listPreview";
import { maskSpoilers } from "./lib/spoiler.js";
import { notePokeRefused, clearPoke, confirmPoke, pendingPokePeer, _resetPokeState } from "./components/streaks/pokeState.js";
import { syncThemePalette } from "./lib/themeDocument";
import { mmss } from "./components/streaks/streakUi.js";
import ReengageBridge from "./components/reengage/ReengageBridge.jsx";
import VoiceStabilityLayer from "./components/voice/VoiceStabilityLayer.jsx";
import { isDesktopShell, isTauriShell, premiumBridge } from "./lib/desktopShell.js";
import { invalidateProfile, clearProfileCache } from "./lib/profileCache.js";
import { textI18n, localizeDeep, serverMessage } from "./i18n/serverText.js";
import { notificationNames, rememberServerList } from "./lib/serverL10n.js";
import { isTempCreator, requestTempRoomOpen } from "./lib/tempVoiceRooms.js";
import { registerServerChannels, setUnknownChannelLabel } from "./lib/channelMentions";
import { dismissBootSplashFromApp, reportBootPhase } from "./lib/bootSplashDirect.js";
import { pageHiddenFromUser } from "./lib/appVisibility.js";
import { mergeRestFriends } from "./lib/friendListMerge";
import { elapsedSeconds } from "./lib/callClock";
import { sortListItems, orderFriends, newestRequestsFirst, stampArrival } from "./lib/listOrder";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import AuthView from "./components/AuthView";
import AppLayoutView from "./components/layout/AppLayout";
import { memoStableProps } from "./lib/memoStableProps.js";
// Invite / vanity landings only render on their deep links: own chunks, so their
// public-page CSS (glass-public*.css) is not part of every cold start.
const GroupInviteLanding = lazy(() => import("./components/groups/GroupInviteLanding"));
const ServerVanityLanding = lazy(() => import("./components/servers/ServerVanityLanding"));
const ServerInviteLanding = lazy(() => import("./components/servers/ServerInviteLanding"));
const ServerEventsHost = lazy(() => import("./components/servers/events/ServerEventsHost.jsx"));
// Doğrudan ses linki (descall.com/v/<code>, voice-link draft A): landing + in-app prompt / room toast.
const VoiceLinkLanding = lazy(() => import("./components/servers/voiceLink/VoiceLinkLanding.jsx"));
const VoiceLinkHost = lazy(() => import("./components/servers/voiceLink/VoiceLinkHost.jsx"));
const TempRoomHost = lazy(() => import("./components/servers/tempRooms/TempRoomHost.jsx"));
import {
  parseServerInviteFromLocation,
  serverInvitePath,
  takePendingServerInvite,
  peekPendingServerInvite,
  clearPendingServerInvite,
  peekPendingLanding,
  takePendingLanding,
  clearPendingLanding,
  inviteLandingChannel,
} from "./lib/serverInviteRoute";
import { mergeFetchedServers, rememberLocalJoin } from "./lib/serverListMerge.js";
import { parseSupportSignin, rememberSupportSignin, takeSupportSignin, runSupportHandoff } from "./lib/supportHandoff.js";
import { forcedChangeFrom, takeForcedChange } from "./lib/forcedPasswordChange.js";
// Logged-out web only: the native app and signed-in boots never render it, so the
// marketing layout (JS + .mkt CSS) stays out of the App chunk's static graph.
const MarketingApp = lazy(() => import("./site/MarketingApp"));
// Temporary password from the Descall team: "Yeni şifreni belirle" before the first session.
const ForcedPasswordChangeSheet = lazy(() => import("./components/auth/ForcedPasswordChangeSheet.jsx"));
// Draft A (passkeys): after a password / Google / Apple sign-in, a polite card in the corner
// (phone: a bottom sheet) offers a passkey for this device. Loaded only when it may show.
const PasskeySuggestCard = lazy(() => import("./components/passkeys/PasskeySuggestCard.jsx"));
function notePasskeySuggestion(method) {
  try {
    import("./lib/passkeys/visual.js")
      .then((m) => {
        m.noteSignIn(window.localStorage, method);
        try {
          sessionStorage.setItem("descall.pk.lastMethod", method);
        } catch {
          /* ignore */
        }
        window.dispatchEvent(new Event("descall:passkey-suggest"));
      })
      .catch(() => {});
  } catch {
    /* storage off */
  }
}
import SeoHead from "./site/SeoHead";
import { abandonPasswordlessSignup, getMe, login, loginWithApple, loginWithGoogle, logout as logoutRequest, register, verify2faLogin } from "./api/auth";
import { PASSKEY_SIGNUP_CANCELLED, passkeySignupCancelledError, settleAbandonedSignup } from "./lib/passwordlessSignupFlow";
import AppBootSkeleton from "./components/boot/AppBootSkeleton";
import BootErrorScreen from "./components/boot/BootErrorScreen";
import { checkBootSession } from "./lib/bootSessionCheck";
import { isUnresolvedHandleError, reportUnresolvedHandle } from "./lib/desktopTokenHandle.js";
import { banStateFromError, banStateFromKick, isBanSocketMessage } from "./lib/banState.js";
import { socketAuthFailureKind, socketAuthFailureKey } from "./lib/socketAuthError.js";
import { getMyGroups, getGroupMessages } from "./api/groups";
import { getBlockedUsers, getFriendsList, getFriendRequestsList } from "./api/friends";
import { getDmPrefs, patchDmPref } from "./api/dmPrefs";
import { getDmMessages, getDmPreviews } from "./api/dm";
import {
  getMyServers,
  reorderMyServers,
  createServer,
  deleteServer,
  leaveServer,
  getServer,
  createChannel,
  updateChannel,
  deleteChannel,
  getChannelMessages,
  getMyChannelUnread,
  markChannelRead,
  getMyServerFolders,
  setServerFolder,
} from "./api/servers";
import { syncChannelMutesFromServer } from "./lib/serverChannelMutes";
import { applySignedOutAppearance, applyStoredAppearance, pullAccountAppearance } from "./lib/appearanceSync";
import { applyDmListPrefs, prefsMapFromList, mergePrefIntoMap, applyLocalPrefPatch } from "./lib/dmConversationPrefs";
import {
  hydrateChatCache,
  schedulePersistChatCache,
  reconcileHistoryWindow,
  isOptimistic,
  newestCursor,
  peekChatCache,
} from "./lib/chatCache";
import { emitRoomOnce, nextGroupRejoin } from "./lib/socketResubscribe";
import { createPrefetchQueue, planStartupPrefetch, requestChatPrefetch, startupPrefetchLimits, setChatPrefetchHandler } from "./lib/chatPrefetch";
import { createSocket, rememberBootFriendsHash, forgetBootHashes } from "./socket";
import { bindServerSocketHandlers } from "./socket/bindServerSocketHandlers";
import { apiBase, fallbackToPrimaryNode, isNodeDownStatus, isOnSecondaryNode } from "./lib/nodeRouting";
import { preloadIceServers, refreshIceServers } from "./lib/iceConfig";
import { optimisticSessionReady } from "./lib/bootSession";
import { mergeIncomingDmMessage, mergeIncomingChatMessage, shouldAcceptLiveMessage } from "./lib/liveMessageMerge";
import { isPushToTalkRelease, isTextEntryTarget, matchPushToTalkEvent, pttBindingTypesText, readVoiceProfile, writeLocalMute } from "./lib/voiceProfile";
import { parseVoiceLinkFromLocation, voiceLinkPath, voicePlan, errorRow } from "./lib/voiceLink.js";
import { createPttFocusGuard } from "./lib/pttFocusGuard.js";
import { useCall } from "./hooks/useCall";
import { useStableHandler } from "./hooks/useStableHandler";
import { afterFirstScreen } from "./lib/afterFirstScreen.js";
import { useIosCallKitBridge } from "./hooks/useIosCallKitBridge";
import { IOS_NATIVE, getIosVoipToken, unregisterIosVoipToken } from "./lib/iosCallKit";
import { signOutDevicePush } from "./lib/logoutPush";
import { hasHeardAboutPendingFlag, markHeardAboutPending } from "./lib/heardAbout";
import { useGroupCall } from "./hooks/useGroupCall";
import { useServerVoice } from "./hooks/useServerVoice";
import { useElectronOverlay } from "./hooks/useElectronOverlay";
import { attachPremiumSocket } from "./premium/usePremium.js";
import { usePremiumAudioBridge } from "./premium/usePremiumAudioBridge.js";
import { usePremiumAppSnapshot } from "./premium/desktop/usePremiumAppSnapshot.js";
import { useDesktopTray } from "./hooks/useDesktopTray.js";
import { useMobile } from "./hooks/useMobile";
import { useDeskNavDecision } from "./hooks/useDeskNav.js";
import { useNativeIntents } from "./hooks/useNativeIntents";
import useStoryVoiceEnter from "./hooks/useStoryVoiceEnter";
import { useAndroidWidgets } from "./hooks/useAndroidWidgets.js";
import { useNativeWidgets } from "./hooks/useNativeWidgets";
import { useNativeCallAsCall } from "./hooks/useNativeCallAsCall";
import { isPopoutWindow, applyPopoutMode } from "./premium/desktop/popout.js";
import { useElectronVoiceBusy } from "./hooks/useElectronVoiceBusy";
import { useVoiceSessionGuard } from "./hooks/useVoiceSessionGuard";
import { getVoiceBusy } from "./lib/voiceBusy";
import { shouldPlayDisconnectSound } from "./lib/connectionSound";
import {
  clearToken,
  clearUser,
  getToken,
  getUser,
  setToken,
  setUser,
} from "./lib/storage";
import {
  normalizeUser,
  patchUserInList,
  patchDmMessagesAvatar,
  patchGroupMessagesAvatar,
  resolveDisplayName,
} from "./lib/userProfile";
import audioManager, { initAudioManager, setEquippedSoundPack } from "./lib/audioManager";
import notificationService from "./lib/notificationService";
import { friendsWhoJustCameOnline, applyPresenceDelta, reuseUnchangedUsers } from "./lib/onlineRoster";
import { createEventBatch } from "./lib/socketBatch";
import { setTypingDm, setTypingGroups, setTypingChannels } from "./lib/typingStore";
import { fetchPublic, rememberEdgeApiBase } from "./lib/edgeApi";
import { chooseRealtimeUrl, rememberRealtimeAdvice, parkEdgeRealtime, createEdgeFailureCounter } from "./lib/edgeRealtime";
import { reportDiagnostic } from "./lib/sentry";
import { isCasinoSlash } from "./lib/casinoCommands";
import { isDmSlashCommand } from "./lib/slashCommands";
import { isNativeIOS } from "./lib/platform";
import { hapticError, hapticImpactMedium, hapticReceive, hapticSuccess } from "./lib/fluid/haptics";
import { EnvelopeSimple as MarkUnreadToastIcon } from "./components/ui/Icon.jsx";
import { resolveMessageDeleted, resolveMessageDeleteFailed } from "./lib/messageDeleteFeedback";
import { trackMessageEdit, resolveMessageEdited, resolveMessageEditFailed, cancelMessageEdit } from "./lib/messageEditFeedback";
import { GlassConfirmHost } from "./components/ui/GlassConfirm";
import { isCapacitorNativeShell } from "./lib/entryShell";
import BirthDateGate from "./components/auth/BirthDateGate";
import SignInMethodGate from "./components/auth/SignInMethodGate";
import { isChannelEffectivelyMuted, registerChannelParents } from "./lib/serverChannelMutes";
import { isServerMuted, syncServerMutesFromList, untilToAccount } from "./components/servers/hub/serverMute";
import { effectiveServerLevel } from "./lib/deskRail.js";
import { updateServerMemberSettings } from "./api/servers";
import { noteServerMention, seedServerMentions } from "./lib/serverMentions.js";
import { listenForPushSubscriptionChange, subscribeWebPush, unsubscribeWebPushForLogout } from "./lib/webPushSubscription";
import {
  getIosAlertToken,
  getNativePushToken,
  initNativePush,
  isNativePushPlatform,
  requestNativePushPermission,
  setNativeTapConsumerReady,
  syncNativePushToken,
  unregisterNativePushToken,
} from "./lib/nativePush";
import { useToast } from "./context/ToastContext";
import { useLocale } from "./context/LocaleContext";
import SpecialBadgeHostView from "./components/badges/SpecialBadgeHost.jsx";
import { useBadgeSecrets } from "./lib/badgeSecret.js";
import { noteEquipped as noteSpecialBadge } from "./lib/specialBadges";
import { t as tRuntime, getLocale as getRuntimeLocale } from "./i18n/runtime";
import { formatDate, formatTime } from "./i18n/format.js";
import { resolveInitialLocale } from "./i18n";
import { liveCallRoute, callUrlTarget } from "./lib/callRouteSync";
import { OnboardingProvider } from "./components/onboarding/OnboardingContext";
import { appPathForView, directPath, groupPath, serverPath, isAuthenticatedAppPath, parseAppRoute, settingsReturnPath } from "./lib/appRoutes";
import { openInviteLadder } from "./lib/inviteLadderBus";
import { handleShopLookPath, requestShop2Focus } from "./lib/shop2Look.js";
import { landingUsernameFromPath } from "./lib/inviteShare.js";
import { teamSlugFromPath } from "./lib/firstWeek.js";
import { canCommitChannelPayload, canCommitServerDetail } from "./lib/channelSelection";
import {
  applyPublicFeatures,
  remoteFlag,
  usePublicFeatures,
} from "./lib/publicFeatures";
import { applyRemoteGlassFlag } from "./lib/glassUi";
// Güvenlik Merkezi emergency lock info band (GET /api/features + `platform:notice`).
import { applyPlatformNotice } from "./lib/platformNotice";
import PlatformNoticeBanner from "./components/security/PlatformNoticeBanner";
import { applyRemoteGlassDesktopFlag, shouldPreviewDesktopAuth, syncGlassDesktop } from "./lib/glassDesktop";
import { parseAppDate } from "./lib/datetime";
import { preloadWhenIdle } from "./lib/preloadIdle";
import TitleBar from "./components/TitleBar";
import UpdateNotes, { openWhatsNew } from "./components/UpdateNotes";
import { startNativeDeepLinks } from "./lib/nativeDeepLinks";
import ElectronUpdateToast from "./components/ElectronUpdateToast";
import MessageList from "./components/chat/MessageList";
import { profanityMaskingActive, setExtraProfanityWords } from "./lib/profanity";
import { isBlockedByMe, setBlockedUserIds } from "./lib/blockedUsers";
import MessageComposer from "./components/chat/MessageComposer";
import { requestFeedbackNudge } from "./components/feedback/FeedbackNudgeBanner";
import { maybeRequestAppReview, noteAppOpen } from "./lib/appReview";
import { openFeedbackModal } from "./lib/feedbackNudge";
import { parseVoiceMeta, encodeVoiceContent } from "./lib/voiceMessage";
import { applyGroupAvatar } from "./lib/avatarFile";
import { applyGroupRename } from "./lib/groupRename";
import {
  applyGroupMemberAdded,
  upsertInvitedGroup,
  applyGroupMemberGone,
  applyGroupRole,
  markGroupRemoved,
} from "./lib/groupMembers";
import { dismissRemovedGroup } from "./api/groups";
import { segmentsText, memberEventSegments, memberEventFromMessage } from "./lib/groupMemberEvents";
import { readCachedDmPrefs, writeCachedDmPrefs, reconcileDmPrefs } from "./lib/dmPrefsCache";
import { mergeServerDetail } from "./lib/serverDetail";
import { isTextLikeChannel, useChannelPerms, channelHasPermission } from "./lib/channelPermissions";
// Ban notice (docs/design/ban-experience): only loaded when someone is actually banned.
const BanScreen = lazy(() => import("./components/ban/BanScreen.jsx"));
// Native iOS only, so the web bundle doesn't carry it.
const IosPushPermissionPrompt = lazy(() => import("./components/IosPushPermissionPrompt"));
const HeardAboutPrompt = lazy(() => import("./components/HeardAboutPrompt"));
// Descall+ desktop windows (mini mode, call window, sidebar): Electron main window only.
const PremiumDesktopHost = lazy(() => import("./premium/desktop/PremiumDesktopHost.jsx"));
// Descall+ pop-out window (Electron multi_window): conversation-only chrome, set before first render.
applyPopoutMode();
const premiumDesktopHost = typeof window !== "undefined" && Boolean(premiumBridge()) && !isPopoutWindow();
// Tauri "Yeni neler var" (4.6.0): release notes of the new version and every skipped one (lib/whatsNew.js).
const WhatsNewHost = lazy(() => import("./components/whatsNew/WhatsNewHost.jsx"));
const whatsNewHost = typeof window !== "undefined" && isTauriShell() && !isPopoutWindow();
const AdminPanel = lazy(() => import("./components/admin/AdminPanel"));
const ServerRestartStrip = lazy(() => import("./components/system/ServerRestartStrip.jsx"));
const MaintenanceGate = lazy(() => import("./components/maintenance/MaintenanceGate"));
const ShopGiftPopup = lazy(() => import("./components/shop/ShopGiftPopup"));
const DesCoinGiftPopup = lazy(() => import("./components/shop/DesCoinGiftPopup"));
// End-of-call DesCoin summary + wallet history drawer (owner pick: draft C + B receipt).
// Inline handlers from this file no longer re-render the whole layout (lib/memoStableProps.js).
const AppLayout = memoStableProps(AppLayoutView, "AppLayout");
const CallTapCard = memoStableProps(CallTapCardView, "CallTapCard");
const SpecialBadgeHost = memoStableProps(SpecialBadgeHostView, "SpecialBadgeHost");
const CallCoinSummaryHost = lazy(() => import("./components/descoin/CallCoinSummaryHost.jsx"));
const ConnectionCardHost = lazy(() => import("./components/connectionBar/ConnectionCardHost.jsx"));
// Screen share start card (hazırlanıyor / başarısız + Tekrar dene), DM, group and server voice.
const ScreenShareStartCard = lazy(() => import("./components/call/ScreenShareStartCard.jsx"));
const StreakCelebrationHost = lazy(() => import("./components/streaks/StreakCelebrationHost.jsx"));
const AnniversaryNoticeHost = lazy(() => import("./components/anniversary/AnniversaryNoticeHost.jsx"));
const StoryShareHost = lazy(() => import("./components/story/StoryShareHost.jsx"));
const StoryHost = lazy(() => import("./components/stories/StoryHost.jsx"));
const BirthdayHost = lazy(() => import("./components/birthdays/BirthdayHost.jsx"));
const DailyWheelHost = lazy(() => import("./components/store/wheel/DailyWheelHost.jsx"));
const YearHost = lazy(() => import("./components/yearRecap/YearHost.jsx"));
// Davet Merkezi (growth phase 4, 4A): dashboard host + the /r/<username> invite landing.
const InviteCenterHost = lazy(() => import("./components/invites/InviteCenterHost.jsx"));
const FriendInviteLanding = lazy(() => import("./components/invites/FriendInviteLanding.jsx"));
const TeamInviteLanding = lazy(() => import("./components/onboarding/TeamInviteLanding.jsx"));
const PromoHost = lazy(() => import("./components/promo/PromoHost"));
// Descall+ 2.0 (owner pick 5B): hub, server boosts, checkout, gifts; nothing sells until the admin turns it on.
const PlusHost = lazy(() => import("./plus2/PlusHost.jsx"));
// Duyurular (remake Nov 2026): live list, unread badges, toast for important ones, push deep link.
const AnnouncementLive = lazy(() => import("./components/announcements/AnnouncementLive.jsx"));
const AdminBroadcastPopup = lazy(() => import("./components/admin/AdminBroadcastPopup"));
const CallOverlay = lazy(() => import("./components/CallOverlay"));
const CallHandoffHost = lazy(() => import("./components/calls/handoff/CallHandoffHost.jsx"));
// Phone in-call pill "Ada": the minimized form of every call on a phone.
const AdaCallHost = lazy(() => import("./components/calls/AdaCallHost"));
import CallTapCardView from "./components/voice/CallTapCard";
import { isCallTap, resolveCallTap } from "./lib/callTap";
import { openAdminPanelWindow } from "./components/admin/adminNav.js";
import { isAdminPushType, tabForNotification } from "./components/admin/notify/adminNotifyModel.js";
import { setDraftOwner } from "./lib/messageDrafts";
import { typingIndicatorEnabled } from "./lib/privacyPrefs";
import ChatSheetsHost from "./components/chat/ChatSheetsHost";
import { allowNotify } from "./lib/notifyPrefs";
import { applyPeerRead } from "./lib/readReceipts";
import { FAILED_ACTION_EVENT, dmPeerId, newTempId as newFailedTempId, retryEmit } from "./lib/failedMessage";
import { markRequestRow, clearRequestPending } from "./lib/messageRequestThread";
import { applyPopupClose, applyPopupRecall, sendPopupReceipt } from "./lib/livePopupClient";
// Performans: app start = the signed-in chat list on screen (lib/perf/rum.js).
import { markAppStart } from "./lib/perf/rum.js";
const GroupCallIncomingModal = lazy(() => import("./components/GroupCallIncomingModal"));

function mergeById(existing, incoming) {
  const ids = new Set(existing.map((m) => m.id));
  const out = [...(incoming || []).filter((m) => m && !ids.has(m.id)), ...existing];
  return sortMessagesChronologically(out);
}

function sortMessagesChronologically(messages) {
  return [...messages].sort((a, b) => {
    const aTime = parseAppDate(a?.timestamp || a?.created_at)?.getTime() || 0;
    const bTime = parseAppDate(b?.timestamp || b?.created_at)?.getTime() || 0;
    return aTime - bTime;
  });
}

function normalizeGroups(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.groups)) return payload.groups;
  return [];
}

function parseServerVanityFromLocation() {
  try {
    const params = new URLSearchParams(window.location.search || "");
    const fromQuery = (params.get("sv") || params.get("server") || "").trim().toLowerCase();
    if (fromQuery && /^[a-z0-9][a-z0-9-]{2,31}$/.test(fromQuery)) return fromQuery;
    const path = window.location.pathname || "";
    const match = path.match(/^\/s\/([a-z0-9][a-z0-9-]{2,31})\/?$/i);
    return match?.[1]?.toLowerCase() || null;
  } catch {
    return null;
  }
}

function clearServerVanityPath() {
  try {
    const path = window.location.pathname || "";
    const params = new URLSearchParams(window.location.search || "");
    const hasQuery = params.has("sv") || params.has("server");
    const hasPath = /^\/s\//i.test(path);
    if (!hasQuery && !hasPath) return;
    window.history.replaceState({}, "", "/");
  } catch {
    /* ignore */
  }
}

function writeServerVanityPath(slug) {
  try {
    if (!slug) return;
    const next = `/?sv=${encodeURIComponent(slug)}`;
    if (`${window.location.pathname}${window.location.search}` !== next) {
      window.history.replaceState({}, "", next);
    }
  } catch {
    /* ignore */
  }
}

function parseInviteCodeFromLocation() {
  try {
    const params = new URLSearchParams(window.location.search || "");
    const fromQuery = (params.get("invite") || params.get("i") || "").trim();
    if (fromQuery) return fromQuery;
    const path = window.location.pathname || "";
    const match = path.match(/^\/(?:invite|i)\/([A-Za-z0-9_-]+)\/?$/i);
    return match?.[1] || null;
  } catch {
    return null;
  }
}

function clearInvitePath() {
  try {
    const path = window.location.pathname || "";
    const params = new URLSearchParams(window.location.search || "");
    const hasQueryInvite = params.has("invite") || params.has("i");
    const hasPathInvite = /^\/(?:invite|i)\//i.test(path);
    if (!hasQueryInvite && !hasPathInvite) return;
    window.history.replaceState({}, "", "/");
  } catch {
    /* ignore */
  }
}

function writeInvitePath(code) {
  try {
    if (!code) return;
    // Root query form, required because Vite builds with base "./" and
    // deep paths like /invite/:code break relative JS/CSS asset loading.
    const next = `/?invite=${encodeURIComponent(code)}`;
    if (`${window.location.pathname}${window.location.search}` !== next) {
      window.history.replaceState({}, "", next);
    }
  } catch {
    /* ignore */
  }
}

function normalizeGroupMessage(m) {
  if (!m) return null;

  // Persisted / API call summaries (message_type or type, content JSON or summary obj)
  const isCallSummary =
    m.message_type === "call_summary" ||
    m.type === "call_summary" ||
    (typeof m.content === "string" && m.content.includes('"call_summary"')) ||
    (typeof m.text === "string" && m.text.includes('"call_summary"'));

  if (isCallSummary) {
    let summary = m.summary;
    if (!summary) {
      const raw = typeof m.content === "string" ? m.content : typeof m.text === "string" ? m.text : null;
      if (raw) {
        try {
          summary = JSON.parse(raw);
        } catch {
          summary = null;
        }
      } else if (m.content && typeof m.content === "object") {
        summary = m.content;
      }
    }
    if (summary && (summary.type === "call_summary" || summary.callType || summary.durationSeconds !== undefined)) {
      return {
        ...summary,
        id: summary.id || m.id,
        timestamp:
          parseAppDate(m.created_at || summary.endedAt || m.timestamp)?.toISOString() ||
          new Date().toISOString(),
        type: "call_summary",
      };
    }
  }

  // Member removed / left (Oct 2026): centered system row; content is JSON
  // { actorId, actorName, targetId?, targetName? }, never a reason.
  if (m.message_type === "member_removed" || m.message_type === "member_left") {
    return {
      id: m.id,
      from: { id: m.sender?.id || m.sender_id, username: m.sender?.username || null },
      text: "",
      memberEvent: typeof m.content === "string" ? m.content : JSON.stringify(m.content || {}),
      timestamp: parseAppDate(m.created_at)?.toISOString() || new Date().toISOString(),
      type: m.message_type,
      groupId: m.group_id,
    };
  }
  if (m.sender_id === "game-bot" || m.message_type?.startsWith?.("game_")) {
    return {
      id: m.id,
      from: { id: "game-bot", username: "🎰 Casino Bot", avatarUrl: null },
      text: m.content || "",
      i18n: textI18n(m.i18n),
      timestamp: parseAppDate(m.created_at)?.toISOString() || new Date().toISOString(),
      type: m.message_type || "game_message",
      isGameMessage: true,
      gameData: null,
      groupId: m.group_id,
    };
  }
  const sender = normalizeUser(m.sender || {
    id: m.sender?.id || m.sender_id,
    username: m.sender?.username || tRuntime("Unknown"),
    display_name: m.sender?.display_name || m.sender?.displayName,
    avatar_url: m.sender?.avatar_url,
    updated_at: m.sender?.updated_at,
  });
  const voice = parseVoiceMeta(m.content, m.media_type);
  return {
    id: m.id,
    from: sender,
    username: sender?.username || tRuntime("Unknown"),
    displayName: sender?.displayName || null,
    avatarUrl: sender?.avatarUrl,
    text: voice.isVoice ? "" : (m.content || ""),
    i18n: textI18n(m.i18n),
    timestamp: parseAppDate(m.created_at)?.toISOString() || new Date().toISOString(),
    mediaUrl: m.media_url,
    mediaType: voice.isVoice ? "voice" : m.media_type,
    originalName: m.original_name,
    mediaSpoiler: m.media_spoiler === true || m.mediaSpoiler === true || undefined,
    size: m.file_size,
    duration: voice.duration ?? m.duration ?? null,
    reactions: Array.isArray(m.reactions) ? m.reactions : [],
    replyTo: m.replyTo || m.reply_to || null,
    editedAt: m.edited_at || m.editedAt || null,
    pinnedAt: m.pinned_at || m.pinnedAt || null,
    pinnedBy: m.pinned_by || m.pinnedBy || null,
    // Draft C: an official message of a localized server in the reader's language
    // (lib/serverL10n.js messageL10n; the original stays in `text`).
    ...(m.content_localized ? { contentLocalized: m.content_localized, l10n: m.l10n || null } : {}),
    // 2.12.0: a Descall Apps card someone shared into the channel ("Kanala paylaş").
    ...(m.media_type === "app_card" && m.system_meta?.embed
      ? { embed: m.system_meta.embed, appType: m.system_meta.appType || m.system_kind || null, text: "" }
      : {}),
    poll: m.poll || null,
  };
}

// DM serisi: a poke row has no text; the list shows "Seni dürttü" / "Dürttün" (lib/listPreview.js).
let previewViewerId = null;

function previewMediaBody(msg, t = (k) => k) {
  const pokeTok = pokePreviewToken(msg, previewViewerId);
  if (pokeTok) return pokeTok;
  const storyTok = storyReactPreviewToken(msg, previewViewerId);
  if (storyTok) return storyTok;
  const text = String(msg?.text || "").trim();
  if (msg?.type === "call_summary" || (text.startsWith("{") && text.includes('"call_summary"'))) {
    return t("📞 Call");
  }
  // Spoiler parts read "[spoiler]" in the list (draft A); masked before any cut. A typed
  // "__game__:xox:<id>" stays text: only a chat_game card row reads as a game (plainPreview).
  if (text) return plainGamePreview(maskSpoilers(text, t("spo.mask")), msg?.mediaType || msg?.media_type);
  if (msg?.mediaType === "image") return t("📷 Photo");
  if (msg?.mediaType === "voice" || msg?.mediaType === "audio") return t("🎤 Voice message");
  if (msg?.mediaUrl) return t("📎 Attachment");
  return "";
}

function previewSenderName(msg) {
  const name = (u) => String(u?.displayName || u?.display_name || "").trim();
  return name(msg?.from) || name(msg?.sender) || String(msg?.displayName || "").trim()
    || msg?.from?.username || msg?.username || msg?.sender?.username || null;
}

/** Sidebar preview text for a normalized group message ("Name: body", the
 *  display name the chat shows, else the username). */
function formatGroupPreviewFromMsg(msg, t = (k) => k, meId = null) {
  if (!msg) return null;
  if (msg.type === "member_removed" || msg.type === "member_left") {
    const ev = memberEventFromMessage(msg, { meId });
    return ev ? segmentsText(memberEventSegments(ev, t)).slice(0, 80) : null;
  }
  if (msg.type === "call_summary") {
    const who = previewSenderName(msg);
    const body = t("📞 Call");
    return (who ? `${who}: ${body}` : body).slice(0, 80);
  }
  const who = previewSenderName(msg);
  let body = null;
  const text = String(msg.text || "").trim();
  if (text) body = plainGamePreview(maskSpoilers(text, t("spo.mask")), msg.mediaType || msg.media_type);
  else if (msg.mediaType === "image") body = t("📷 Photo");
  else if (msg.mediaType === "voice" || msg.mediaType === "audio") body = t("🎤 Voice message");
  else if (msg.mediaUrl) body = t("📎 Attachment");
  if (!body) return null;
  return (who ? `${who}: ${body}` : body).slice(0, 80);
}

function normalizeIncomingDmMessages(messages) {
  return (messages ?? []).map((m) => {
    if (!m) return m;
    const voice = parseVoiceMeta(m.text, m.mediaType);
    if (!voice.isVoice) return m;
    return {
      ...m,
      text: "",
      mediaType: "voice",
      duration: m.duration ?? voice.duration ?? 0,
    };
  });
}

/** Merge REST/socket DM history into client maps without dropping live rows. */
function mergeDmHistory(setDmByUserId, setDmLastActivity, setDmPreviews, withUserId, messages, t, { incremental = false } = {}) {
  const normalized = normalizeIncomingDmMessages(messages);
  setDmByUserId((prev) => {
    const existing = prev[withUserId] ?? [];
    return { ...prev, [withUserId]: reconcileHistoryWindow(existing, normalized, { incremental }) };
  });
  const last = normalized.length > 0 ? normalized[normalized.length - 1] : null;
  if (last) {
    const ts = last.timestamp || last.created_at;
    if (ts) {
      setDmLastActivity((prev) => {
        if (prev[withUserId] && new Date(prev[withUserId]) >= new Date(ts)) return prev;
        return { ...prev, [withUserId]: ts };
      });
    }
    const previewText = previewMediaBody(last, t);
    if (previewText) {
      setDmPreviews((p) => {
        if (p[withUserId] === previewText) return p;
        return { ...p, [withUserId]: previewText };
      });
    }
  }
  return normalized;
}

async function fetchConversationReactions(type, conversationId) {
  if (!type || !conversationId) return {};
  try {
    const token = getToken();
    const res = await fetch(
      `${apiBase()}/api/reactions/conversation/${encodeURIComponent(type)}/${encodeURIComponent(conversationId)}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} }
    );
    if (!res.ok) return {};
    const data = await res.json();
    return data?.reactions && typeof data.reactions === "object" ? data.reactions : {};
  } catch {
    return {};
  }
}

function mergeReactionsIntoMessages(messages, reactionsByMessageId) {
  if (!Array.isArray(messages) || !reactionsByMessageId) return messages;
  return messages.map((m) => {
    const list = reactionsByMessageId[m.id];
    if (!list) return m;
    return { ...m, reactions: list };
  });
}

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  // Market 2.0 look links (/shop/look/set/<key>, /shop/look/item/<id>) open the shop there.
  useEffect(() => {
    handleShopLookPath(location.pathname, navigate);
  }, [location.pathname, navigate]);
  useEffect(() => {
    syncGlassDesktop();
  }, [location.pathname, location.search]);
  const requestedRoute = useMemo(() => parseAppRoute(location.pathname), [location.pathname]);
  const requestedRouteRef = useRef(requestedRoute);
  requestedRouteRef.current = requestedRoute;
  // The full-page Store (/store) lives only in the new desktop navigation (lib/deskNav.js);
  // every other layout opens Mağaza in Settings (/settings/shop), exactly as before.
  const { isMobile: appIsMobile } = useMobile();
  const deskNavOn = useDeskNavDecision(appIsMobile);
  // The last app screen that is not Settings: closing Settings goes back there.
  const lastAppPathRef = useRef(null);
  if (!requestedRoute.settingsTab && isAuthenticatedAppPath(location.pathname) && ((requestedRoute.view !== "store" && requestedRoute.view !== "invite") || deskNavOn)) {
    lastAppPathRef.current = location.pathname;
  }
  const publicFeatures = usePublicFeatures();
  const [authLoading, setAuthLoading] = useState(false);
  // The sign-up card's last step runs with the new account's token already stored (the
  // passkey of a passwordless account): keep the card on screen instead of the boot
  // skeleton a stored token shows on the apps, or it unmounts mid-step (4.3.5 bug: the
  // passwordless account opened without its passkey).
  const [signupStepOpen, setSignupStepOpen] = useState(false);
  // Account / device ban shown full screen instead of a one-line login error (lib/banState.js).
  const [banState, setBanState] = useState(null);
  // { changeToken, username } after a temporary password (lib/forcedPasswordChange.js); the
  // web site shell hands it over through sessionStorage (site/MarketingBoot.jsx).
  const [forcedPw, setForcedPw] = useState(() => takeForcedChange());
  const { toast } = useToast();
  const { t, locale, setLocale } = useLocale();
  const [authError, setAuthError] = useState("");
  // "How did you hear about us?" once after sign-up (lib/heardAbout.js); the prompt's
  // chunk only loads when a sign-up left the question waiting.
  const [heardAboutAsk, setHeardAboutAsk] = useState(() => hasHeardAboutPendingFlag());
  // Paint the app from the cached session; /auth/me revalidates in the background.
  const [sessionChecked, setSessionChecked] = useState(() =>
    optimisticSessionReady({ token: getToken(), cachedUser: normalizeUser(getUser()) })
  );
  const sessionEpochRef = useRef(0);
  const [bootError, setBootError] = useState(false);
  const [bootAttempt, setBootAttempt] = useState(0);
  // Hosts the first screen never shows (call coin summary, promo popup, live
  // announcements) mount once it is up: their chunks and fetches no longer
  // compete with the chat list on a cold start (lib/afterFirstScreen.js).
  const [afterBoot, setAfterBoot] = useState(false);
  useEffect(() => {
    let live = true;
    afterFirstScreen(() => {
      if (live) setAfterBoot(true);
    });
    return () => {
      live = false;
    };
  }, []);
  const [me, setMe] = useState(() => normalizeUser(getUser()));
  useEffect(() => {
    setChatGamesMe(me?.id || null);
  }, [me?.id]);
  // Gizli Geçit (hidden badge #71): Konami code / 7 taps on a Descall logo while signed in.
  useBadgeSecrets(Boolean(me?.id));
  // Sign-out or another account: profiles cached for the last session (profile window and hover
  // card, lib/profileCache.js) are dropped instead of painting instantly for the new one.
  const sessionUserId = me?.id ?? null;
  const lastSessionUserRef = useRef(sessionUserId);
  useEffect(() => {
    if (lastSessionUserRef.current === sessionUserId) return;
    lastSessionUserRef.current = sessionUserId;
    clearProfileCache();
  }, [sessionUserId]);
  const [inviteCode, setInviteCode] = useState(() => parseInviteCodeFromLocation());
  const [inviteAuthOpen, setInviteAuthOpen] = useState(false);
  const [serverVanitySlug, setServerVanitySlug] = useState(() => parseServerVanityFromLocation());
  const [serverVanityAuthOpen, setServerVanityAuthOpen] = useState(false);
  // 3.7.31: server invite links (/servers/join/:code). Kept in state (not
  // derived from the URL) so the app's own route effects can't drop it.
  const [serverInviteCode, setServerInviteCode] = useState(() => {
    try {
      return parseServerInviteFromLocation(window.location);
    } catch {
      return null;
    }
  });
  const [serverInviteAuthOpen, setServerInviteAuthOpen] = useState(false);
  // Doğrudan ses linki (/v/:code): same pattern as server invites, kept in state.
  const [voiceLinkCode, setVoiceLinkCode] = useState(() => {
    try {
      return parseVoiceLinkFromLocation(window.location);
    } catch {
      return null;
    }
  });
  const [voiceLinkAuthOpen, setVoiceLinkAuthOpen] = useState(false);
  // "Kanala geç?" while already in another voice channel ({ server, channel, other, micMuted }).
  const [voiceLinkSwitch, setVoiceLinkSwitch] = useState(null);
  // Nov 2026: the landing ({ kind: "server" | "vanity" | "group", value: code / slug }) resumed
  // right after the visitor signed up / logged in from it. That landing joins by itself, once.
  // Keyed by the code: another invite opened later in the app stays a click.
  const [landingAutoJoin, setLandingAutoJoin] = useState(null);
  const [activeTimeout, setActiveTimeout] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [myStatus, setMyStatus] = useState(() => {
    try {
      const saved = localStorage.getItem("descall:myStatus");
      if (["online", "idle", "dnd", "invisible"].includes(saved)) return saved;
    } catch {}
    return "online";
  });
  const [replyTo, setReplyTo] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [friends, setFriends] = useState([]);
  const [friendRequests, setFriendRequests] = useState([]);
  // Requests I sent that are still waiting (polish world-social-10).
  const [outgoingRequests, setOutgoingRequests] = useState([]);
  const [messageRequests, setMessageRequests] = useState([]);
  const [dmByUserId, setDmByUserId] = useState({});
  const dmByUserIdRef = useRef({});
  const groupMessagesRef = useRef({});
  const channelMessagesRef = useRef({});
  const chatCacheLiveRef = useRef(false);
  const [chatCacheEpoch, setChatCacheEpoch] = useState(0);
  const loadDmRestRef = useRef(null);
  const refreshGroupRestRef = useRef(null);
  const listCommitRef = useRef({ friends: false, groups: false, servers: false });
  const groupsFlightRef = useRef(null);
  const serversFlightRef = useRef(null);
  // When the group / server lists last loaded (ms), see the socket `connected` handler.
  const listsLoadedAtRef = useRef({ groups: 0, servers: 0 });
  // Servers joined on this device and when (lib/serverListMerge.js): a list request
  // that started before the join must not drop them.
  const localJoinsRef = useRef(new Map());
  const previewsFlightRef = useRef(null);
  const fetchGroupsRef = useRef(null);
  const fetchServersRef = useRef(null);
  const [dmUnread, setDmUnread] = useState({});
  // Pinned/hidden DMs from the local cache so the first paint already has pins on top.
  const [dmPrefs, setDmPrefs] = useState(() => readCachedDmPrefs(normalizeUser(getUser())?.id));
  const [groupUnread, setGroupUnread] = useState({});
  const [channelUnread, setChannelUnread] = useState({});
  // "Okunmadı olarak işaretle" (draft A): the user's marks laid over the unread counts for
  // every badge (lists, rail, tab bar, tray, widgets). The raw counts stay as they are.
  const unreadMarks = useUnreadMarks();
  const dmUnreadShown = useMemo(() => overlayUnreadMarks(dmUnread, unreadMarks, "dm"), [dmUnread, unreadMarks]);
  const groupUnreadShown = useMemo(() => overlayUnreadMarks(groupUnread, unreadMarks, "group"), [groupUnread, unreadMarks]);
  const channelUnreadShown = useMemo(() => overlayUnreadMarks(channelUnread, unreadMarks, "channel"), [channelUnread, unreadMarks]);
  const [dmLastActivity, setDmLastActivity] = useState({});
  const [groupLastActivity, setGroupLastActivity] = useState({});
  const [dmPreviews, setDmPreviews] = useState({});
  const [groupPreviews, setGroupPreviews] = useState({});
  const [notifications, setNotifications] = useState([]);
  const [activeDmUser, setActiveDmUser] = useState(null);
  const [activeGroup, setActiveGroup] = useState(null);
  const [activeView, setActiveView] = useState("chat");
  const [userPanelOpen, setUserPanelOpen] = useState(false);
  const [shopGift, setShopGift] = useState(null);
  const [descoinGift, setDescoinGift] = useState(null);
  const [adminPopupQueue, setAdminPopupQueue] = useState([]);
  const [friendsLoaded, setFriendsLoaded] = useState(false);
  // Native cold start: user id whose lists were fetched before getMe resolved.
  const earlyListsFetchRef = useRef(null);
  const [groupsLoaded, setGroupsLoaded] = useState(false);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [unreadMarker, setUnreadMarker] = useState(null); // { key, count, fromId? }
  const [friendNotice, setFriendNotice] = useState("");
  const [notifPermission, setNotifPermission] = useState(() => notificationService.getPermissionState());
  const [socketApi, setSocketApi] = useState(null);
  // Typing lives in lib/typingStore.js, not App state: only ChatPanel subscribes,
  // so a typing event re-renders the chat header, not App and the whole layout.
  // dm: user | null; group: groupId -> Map<userId, user>; channel: channelId -> Map.
  const setTypingDmUser = setTypingDm;
  const setTypingGroupUsers = setTypingGroups;
  const setTypingChannelUsers = setTypingChannels;
  // Every chat's typing (the store only follows the open chat, see typing:update).
  const typingGroupAllRef = useRef({});
  const typingChannelAllRef = useRef({});
  const [dmHasMore, setDmHasMore] = useState(true);
  const [loadingOlderDm, setLoadingOlderDm] = useState(false);
  const [reconnectState, setReconnectState] = useState("idle");
  const [adminOpen, setAdminOpen] = useState(false);
  // Yönetici bildirimleri: the section a tapped admin notice asked for ({ tab, nonce }).
  const [adminTabRequest, setAdminTabRequest] = useState(null);
  // 3.3.0: no moderator role; the panel is for admins, sections per admin come from /admin/me/permissions.
  const isFullAdmin = Boolean(me?.is_admin || me?.username === "admin");
  const [adminChanged, setAdminChanged] = useState(false);
  const [myGroups, setMyGroups] = useState([]);
  const [groupMessagesById, setGroupMessagesById] = useState({});
  const [myServers, setMyServers] = useState([]);
  const [serverFolders, setServerFolders] = useState([]);
  const [serversLoaded, setServersLoaded] = useState(false);
  // UI audit #60: a failed list request is an error, not "no servers yet".
  const [serversLoadError, setServersLoadError] = useState(false);
  const [activeServer, setActiveServer] = useState(null);
  const [activeChannel, setActiveChannel] = useState(null);
  // Notifications (outside React) read the localized server / channel names from here.
  useEffect(() => {
    rememberServerList(myServers);
    // `<#channelId>` mentions in messages read as "#kanal" (lib/channelMentions.js).
    registerServerChannels(myServers);
  }, [myServers]);
  useEffect(() => {
    setUnknownChannelLabel(t("msg5.channels.unknown"));
  }, [t]);
  useEffect(() => {
    setEditingMessage(null);
  }, [activeDmUser?.id, activeGroup?.id, activeChannel?.id]);
  const [channelMessagesById, setChannelMessagesById] = useState({});
  // 2.12.0: "Kapat" / shared on an invoker-only Descall Apps reply removes it locally.
  useEffect(() => {
    const onDismiss = (event) => {
      const id = event?.detail?.messageId;
      if (!id) return;
      const drop = (prev) => {
        let changed = false;
        const next = {};
        for (const [key, list] of Object.entries(prev)) {
          const kept = Array.isArray(list) ? list.filter((m) => m?.id !== id) : list;
          if (kept !== list && kept.length !== list.length) changed = true;
          next[key] = kept;
        }
        return changed ? next : prev;
      };
      setChannelMessagesById(drop);
      setGroupMessagesById(drop);
      setDmByUserId(drop);
    };
    window.addEventListener("descall:app-message-dismiss", onDismiss);
    return () => window.removeEventListener("descall:app-message-dismiss", onDismiss);
  }, []);
  // Polish messaging-20: "Tekrar gönder" / "Sil" on a message the server refused.
  useEffect(() => {
    const onFailed = (event) => {
      const { action, message, conversationType } = event?.detail || {};
      // A DM arrives as its pair key ("a::b"): the list and the socket use the peer id.
      const conversationId = conversationType === "dm"
        ? dmPeerId(event?.detail?.conversationId, myIdRef.current)
        : event?.detail?.conversationId;
      if (!message?.id || !conversationId || (conversationType !== "dm" && conversationType !== "group")) return;
      const setList = conversationType === "dm" ? setDmByUserId : setGroupMessagesById;
      if (action === "discard") {
        setList((prev) => {
          const cur = prev[conversationId];
          if (!cur?.some((m) => m.id === message.id)) return prev;
          return { ...prev, [conversationId]: cur.filter((m) => m.id !== message.id) };
        });
        return;
      }
      if (action !== "retry") return;
      const tempId = newFailedTempId();
      const emit = retryEmit(message, { conversationType, conversationId, tempId });
      if (!emit) return;
      setList((prev) => {
        const cur = prev[conversationId];
        if (!cur?.some((m) => m.id === message.id)) return prev;
        return {
          ...prev,
          [conversationId]: cur.map((m) => (m.id === message.id
            ? { ...m, id: tempId, failed: false, sending: true, timestamp: new Date().toISOString() }
            : m)),
        };
      });
      socketRef.current?.emit(emit[0], emit[1]);
    };
    window.addEventListener(FAILED_ACTION_EVENT, onFailed);
    return () => window.removeEventListener(FAILED_ACTION_EVENT, onFailed);
  }, []);
  const [ownedServerCount, setOwnedServerCount] = useState(0);
  const [maxOwnedServers, setMaxOwnedServers] = useState(10);
  // Electron update toast lives in <ElectronUpdateToast /> (charcoal, no focus steal).

  const socketRef = useRef(null);
  const serverSocketUnbindRef = useRef(null);
  const activeDmRef = useRef(null);
  // Polish messaging-03: a DM that got messages while the window was hidden is
  // marked read ("Görüldü") only once the window is visible again.
  const pendingDmReadRef = useRef(null);
  // The same for an open group: its unread count goes once the window is seen again.
  const pendingGroupReadRef = useRef(null);
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const flush = () => {
      if (pageHiddenFromUser()) return;
      const groupId = pendingGroupReadRef.current;
      pendingGroupReadRef.current = null;
      if (groupId && activeGroupRef.current?.id === groupId) {
        setGroupUnread((prev) => {
          if (!prev[groupId]) return prev;
          const n = { ...prev };
          delete n[groupId];
          return n;
        });
      }
      const peerId = pendingDmReadRef.current;
      if (!peerId) return;
      pendingDmReadRef.current = null;
      if (activeDmRef.current?.id !== peerId) return;
      setDmUnread((prev) => {
        if (!prev[peerId]) return prev;
        const n = { ...prev };
        delete n[peerId];
        return n;
      });
      socketRef.current?.emit("dm:mark_read", { withUserId: peerId });
    };
    // Desktop shells: back from the tray / minimized shows up as focus or the first input
    // (html.app-backgrounded is cleared by then, lib/appVisibility.js).
    const proof = ["focus", "pointerdown", "keydown"];
    document.addEventListener("visibilitychange", flush);
    for (const ev of proof) window.addEventListener(ev, flush, { passive: true });
    return () => {
      document.removeEventListener("visibilitychange", flush);
      for (const ev of proof) window.removeEventListener(ev, flush);
    };
  }, []);
  const activeGroupRef = useRef(null);
  const activeChannelRef = useRef(null);
  const activeServerRef = useRef(null);
  const serverDetailEpochRef = useRef(0);
  const channelHistoryEpochRef = useRef(0);
  const activeViewRef = useRef("chat");
  const myIdRef = useRef(null);
  const dmPrefsRef = useRef({});
  const myGroupsRef = useRef([]);
  const groupRejoinKeyRef = useRef("");
  const myServersRef = useRef([]);
  const friendsRef = useRef([]);
  const friendsFromSocketRef = useRef(false);
  const myStatusRef = useRef(myStatus);
  const transportFallbackStepRef = useRef(0);
  const prevOnlineUsersRef = useRef([]);
  const presenceBatchRef = useRef(null);
  /** First roster after connect is people already online, never toast that. */
  const onlineRosterReadyRef = useRef(false);
  const typingDmTimeoutRef = useRef(null);
  const typingGroupTimeoutsRef = useRef(new Map());
  const typingChannelTimeoutsRef = useRef(new Map());
  const channelUnreadBumpIdsRef = useRef(new Set());
  const callOccupancyRef = useRef({ dmMode: null, groupActive: false });
  const call = useCall(socketApi, callOccupancyRef);
  // Native iOS only (CallKit + VoIP push); a no-op everywhere else.
  useIosCallKitBridge({ call, socket: socketApi, meId: me?.id, friends });
  const groupCall = useGroupCall(socketApi, me?.id, callOccupancyRef);
  const [callUiReady, setCallUiReady] = useState(false);
  useEffect(
    () =>
      preloadWhenIdle(
        [
          () => import("./components/CallOverlay"),
          () => import("./components/GroupCallIncomingModal"),
        ],
        () => setCallUiReady(true)
      ),
    []
  );
  const serverVoice = useServerVoice(socketApi);
  // Ortak beyaz tahta: the live board of the call follows the current socket.
  useEffect(() => attachWhiteboardSocket(socketApi, me?.id ?? null), [socketApi, me?.id]);
  // "Sohbete gönder" from a voice channel board defaults to the last text channel opened there.
  useEffect(() => {
    if (activeView === "servers" && activeServer?.id && activeChannel?.id && isTextLikeChannel(activeChannel)) noteTextChannel(activeServer.id, activeChannel.id);
  }, [activeView, activeServer?.id, activeChannel]);
  // Electron always-on-top voice overlay, mirrors whichever surface (DM
  // call / group hangout / server voice) is currently active.
  useElectronOverlay({ call, groupCall, serverVoice });
  useElectronVoiceBusy({ call, groupCall, serverVoice });
  // One voice session per device: a voice channel and a DM / group call never run together.
  useVoiceSessionGuard({ call, groupCall, serverVoice });
  const callRef = useRef(call);
  const groupCallRef = useRef(groupCall);
  const serverVoiceRef = useRef(serverVoice);
  useEffect(() => {
    callRef.current = call;
  }, [call]);
  useEffect(() => {
    groupCallRef.current = groupCall;
  }, [groupCall]);
  useEffect(() => {
    serverVoiceRef.current = serverVoice;
  }, [serverVoice]);

  useEffect(() => {
    callOccupancyRef.current = {
      dmMode: call?.mode || null,
      groupActive: Boolean(groupCall?.isInCall || groupCall?.incomingCall),
    };
  }, [call?.mode, groupCall?.isInCall, groupCall?.incomingCall]);
  const wasDmInCallRef = useRef(false);
  const wasGroupInCallRef = useRef(false);
  // Last seen call timer ({ startedAt, stoppedAt }); the hooks clear theirs when the call ends.
  const lastDmCallTimerRef = useRef(null);
  const lastGroupCallTimerRef = useRef(null);

  // Reflect a live call in the address bar without treating a pasted call URL
  // as permission to start a microphone/camera session. Refreshing the URL
  // safely returns to its DM/group conversation instead.
  const callUrlKeyRef = useRef(null);
  useEffect(() => {
    if (!me?.id) return;
    const route = liveCallRoute(call, groupCall);
    if (route) {
      const target = callUrlTarget(route, location.pathname, callUrlKeyRef.current);
      callUrlKeyRef.current = route.key;
      if (target) navigate(target, { replace: true });
      return;
    }
    callUrlKeyRef.current = null;
    if (requestedRoute.call && call.mode == null) {
      navigate(directPath(requestedRoute.username), { replace: true });
    } else if (requestedRoute.joinCall && !groupCall.isInCall) {
      navigate(groupPath(requestedRoute.groupId), { replace: true });
    }
  }, [
    call.callType,
    call.mode,
    call.peer,
    groupCall.activeGroupId,
    groupCall.isInCall,
    location.pathname,
    me?.id,
    navigate,
    requestedRoute,
  ]);

  // In-app stories (lib/stories/store.js): one feed load per session, then story:* socket events.
  useEffect(() => {
    if (!socketApi || !me?.id) return undefined;
    return attachStoriesSocket(socketApi, me.id);
  }, [socketApi, me?.id]);
  // "Okunmadı olarak işaretle" (draft A, lib/unreadMarksStore.js): marks load once signed in,
  // stay live through unread:mark (other tabs / devices) and reload on every reconnect.
  useEffect(() => {
    if (!me?.id) return undefined;
    void loadUnreadMarks();
    if (!socketApi) return undefined;
    return attachUnreadMarksSocket(socketApi);
  }, [socketApi, me?.id]);
  // Birthdays (lib/birthdays/store.js): one feed load per session, then birthday:* socket events.
  useEffect(() => {
    if (!socketApi || !me?.id) return undefined;
    return attachBirthdaysSocket(socketApi, me.id);
  }, [socketApi, me?.id]);
  // Yakın arkadaşlar (lib/closeFriends/store.js): my own list, one load per session.
  useEffect(() => {
    if (!socketApi || !me?.id) return undefined;
    return attachCloseFriendsSocket(socketApi);
  }, [socketApi, me?.id]);
  // Descall Yılın (lib/yearRecap/store.js): one GET /api/year per account, again on `year:ready`.
  useEffect(() => {
    if (!socketApi || !me?.id) return undefined;
    return attachYearSocket(socketApi, me.id);
  }, [socketApi, me?.id]);
  // Push / web push / universal link `/?story=<id>` opens the viewer on that story (once signed in).
  useEffect(() => {
    if (!me?.id) return;
    const storyId = storyIdFromSearch(location.search);
    if (!storyId) return;
    const params = new URLSearchParams(location.search);
    params.delete("story");
    const rest = params.toString();
    navigate(`${location.pathname}${rest ? `?${rest}` : ""}${location.hash || ""}`, { replace: true });
    openStoryViewer({ storyId });
  }, [me?.id, location.search]); // eslint-disable-line react-hooks/exhaustive-deps

  const returnToCall = useCallback(() => {
    const route = liveCallRoute(call, groupCall);
    if (route && location.pathname !== route.callPath) navigate(route.callPath);
  }, [call, groupCall, location.pathname, navigate]);

  useEffect(() => {
    preloadIceServers().catch(() => {});
  }, []);

  // 3.0.1: descall:// and https://descall.com links opened on iOS and Android route here
  // (DescallDeepLinkPlugin). The route effect below does the rest.
  const deepLinkNavigateRef = useRef(navigate);
  deepLinkNavigateRef.current = navigate;
  useEffect(() => startNativeDeepLinks((path) => deepLinkNavigateRef.current(path)), []);

  useEffect(() => {
    // Releases a held key when the window loses focus (the keyup goes to the other app and
    // the mic stayed open), lib/pttFocusGuard.js.
    // Settings > Ses ve Görüntü > Bırakma gecikmesi: the "up" waits pttReleaseDelayMs.
    const guard = createPttFocusGuard((detail) => {
      window.dispatchEvent(new CustomEvent("descall:ptt", { detail }));
    }, { releaseDelayMs: () => readVoiceProfile().pttReleaseDelayMs });
    const onKey = (event) => {
      const profile = readVoiceProfile();
      if (!profile.pushToTalk) return;
      // Letting go of the letter or of a modifier first both end the hold.
      if (guard.held && isPushToTalkRelease(event, profile.pttAccelerator)) {
        if (matchPushToTalkEvent(event, profile.pttAccelerator)) event.preventDefault();
        guard.key(false);
        return;
      }
      if (!matchPushToTalkEvent(event, profile.pttAccelerator)) return;
      // A plain typing key (a letter, Space ...) is left to the text field while you write.
      if (!guard.held && isTextEntryTarget(event.target) && pttBindingTypesText(profile.pttAccelerator)) return;
      event.preventDefault();
      guard.key(event.type === "keydown");
    };
    // Middle / side mouse buttons as the push-to-talk key (Mouse3 / Mouse4 / Mouse5). The
    // side buttons would also go back / forward in the page, so a bound one never does.
    const onMouse = (event) => {
      const profile = readVoiceProfile();
      if (!profile.pushToTalk || !/^Mouse/.test(profile.pttAccelerator || "")) return;
      if (event.type === "auxclick") {
        if (matchPushToTalkEvent({ type: "mouseup", button: event.button }, profile.pttAccelerator)) event.preventDefault();
        return;
      }
      if (guard.held && isPushToTalkRelease(event, profile.pttAccelerator)) {
        event.preventDefault();
        guard.key(false);
        return;
      }
      if (event.type !== "mousedown" || !matchPushToTalkEvent(event, profile.pttAccelerator)) return;
      event.preventDefault();
      guard.key(true);
    };
    const onPtt = (event) => guard.observe(event.detail);
    const onBlur = () => guard.lostFocus();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") guard.lostFocus();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("mousedown", onMouse);
    window.addEventListener("mouseup", onMouse);
    window.addEventListener("auxclick", onMouse);
    window.addEventListener("descall:ptt", onPtt);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("mousedown", onMouse);
      window.removeEventListener("mouseup", onMouse);
      window.removeEventListener("auxclick", onMouse);
      window.removeEventListener("descall:ptt", onPtt);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      guard.dispose();
    };
  }, []);

  // Sync account language when user has no explicit local override
  useEffect(() => {
    if (!me?.language) return;
    try {
      if (!localStorage.getItem("descall_language")) {
        setLocale(me.language);
      }
    } catch {
      /* ignore */
    }
  }, [me?.language, setLocale]);

  // iOS app: remember the days the app is used, for the App Store rating request below.
  useEffect(() => {
    noteAppOpen();
  }, []);

  // After a call ends: the App Store rating sheet (iOS, a good long call, rarely),
  // otherwise the soft feedback nudge (≥45s).
  useEffect(() => {
    if (call?.isInCall) {
      wasDmInCallRef.current = true;
      lastDmCallTimerRef.current = { startedAt: call.durationStartedAt, stoppedAt: call.durationStoppedAt };
      return;
    }
    if (wasDmInCallRef.current) {
      wasDmInCallRef.current = false;
      const last = lastDmCallTimerRef.current;
      const secs = elapsedSeconds(last?.startedAt, last?.stoppedAt);
      lastDmCallTimerRef.current = null;
      if (!maybeRequestAppReview({ callMs: secs * 1000 })) requestFeedbackNudge({ trigger: "after_call", callDurationMs: secs * 1000 });
    }
  }, [call?.isInCall, call?.durationStartedAt, call?.durationStoppedAt]);

  useEffect(() => {
    if (groupCall?.isInCall) {
      wasGroupInCallRef.current = true;
      lastGroupCallTimerRef.current = { startedAt: groupCall.durationStartedAt, stoppedAt: groupCall.durationStoppedAt };
      return;
    }
    if (wasGroupInCallRef.current) {
      wasGroupInCallRef.current = false;
      const last = lastGroupCallTimerRef.current;
      const secs = elapsedSeconds(last?.startedAt, last?.stoppedAt);
      lastGroupCallTimerRef.current = null;
      if (!maybeRequestAppReview({ callMs: secs * 1000 })) requestFeedbackNudge({ trigger: "after_call", callDurationMs: secs * 1000 });
    }
  }, [groupCall?.isInCall, groupCall?.durationStartedAt, groupCall?.durationStoppedAt]);

  useEffect(() => {
    myIdRef.current = me?.id ?? null;
    previewViewerId = me?.id ?? null;
    // Drafts are per account (lib/messageDrafts): the list rows read them before any composer mounts.
    if (me?.id) setDraftOwner(me.id);
  }, [me?.id]);

  useEffect(() => {
    friendsRef.current = Array.isArray(friends) ? friends : [];
  }, [friends]);

  useEffect(() => {
    dmPrefsRef.current = dmPrefs;
  }, [dmPrefs]);

  useEffect(() => {
    if (!me?.id) {
      setDmPrefs({});
      return;
    }
    let cancelled = false;
    // Account switch: show this user's cached pins right away.
    setDmPrefs((prev) => (Object.keys(prev || {}).length ? prev : readCachedDmPrefs(me.id)));
    getDmPrefs()
      .then((data) => {
        // Reconcile without a re-sort when the server agrees with the cache.
        if (!cancelled) setDmPrefs((prev) => reconcileDmPrefs(prev, prefsMapFromList(data?.prefs)));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [me?.id]);

  useEffect(() => {
    if (me?.id) writeCachedDmPrefs(me.id, dmPrefs);
  }, [me?.id, dmPrefs]);

  useEffect(() => {
    myStatusRef.current = myStatus;
  }, [myStatus]);

  const isDnd = useCallback(() => myStatusRef.current === "dnd", []);

  const playUiSound = useCallback((name) => {
    // Match notificationService: mute social/message sounds under DND
    if (myStatusRef.current === "dnd" && name !== "incomingCall" && name !== "outgoingCall") {
      return;
    }
    audioManager.play(name);
  }, []);

  useEffect(() => {
    activeDmRef.current = activeDmUser;
  }, [activeDmUser]);

  useEffect(() => {
    activeGroupRef.current = activeGroup;
  }, [activeGroup]);

  useEffect(() => {
    activeChannelRef.current = activeChannel;
  }, [activeChannel]);

  // Opening a group / channel shows who is already typing there.
  useEffect(() => {
    setTypingGroupUsers(typingGroupAllRef.current);
  }, [activeGroup?.id]);
  useEffect(() => {
    setTypingChannelUsers(typingChannelAllRef.current);
  }, [activeChannel?.id]);

  useEffect(() => {
    activeServerRef.current = activeServer;
  }, [activeServer]);

  useEffect(() => {
    activeViewRef.current = activeView;
  }, [activeView]);

  useEffect(() => {
    myGroupsRef.current = myGroups;
  }, [myGroups]);

  useEffect(() => {
    myServersRef.current = myServers;
    // A muted category mutes its channels (lib/serverChannelMutes.js needs each parent).
    registerChannelParents(myServers);
  }, [myServers]);

  // Server mutes live on the account (owner, 18 Dec 2026: "susturma bütün cihazlarda ortak"):
  // the list's mutedUntil wins on this device; a device-only mute from before is handed over
  // once (its old level comes back, the mute now does that job). Old backends skip all this.
  const muteHandoverRef = useRef(new Set());
  useEffect(() => {
    if (!Array.isArray(myServers) || !myServers.length) return;
    const handover = syncServerMutesFromList(myServers);
    for (const m of handover) {
      const key = String(m.serverId);
      if (muteHandoverRef.current.has(key)) continue;
      muteHandoverRef.current.add(key);
      updateServerMemberSettings(m.serverId, { mutedUntil: untilToAccount(m.until), restoreLevel: m.prevLevel })
        .then((res) => {
          if (!res || !("mutedUntil" in res)) return;
          setMyServers((prev) => prev.map((sv) => (String(sv.id) === key
            ? { ...sv, mutedUntil: res.mutedUntil ?? null, notificationLevel: res.notificationLevel || sv.notificationLevel }
            : sv)));
        })
        .catch((err) => console.warn("[App] server mute hand-over failed:", err?.message || err));
    }
  }, [myServers]);

  const bumpChannelUnread = useCallback((channelId, eventId = null) => {
    // A muted channel or category: no white dot (Discord); mentions are counted elsewhere.
    if (!channelId || isChannelEffectivelyMuted(channelId)) return;
    if (activeChannelRef.current?.id === channelId) return;
    if (eventId) {
      const key = String(eventId);
      if (channelUnreadBumpIdsRef.current.has(key)) return;
      channelUnreadBumpIdsRef.current.add(key);
      window.setTimeout(() => channelUnreadBumpIdsRef.current.delete(key), 15000);
    }
    setChannelUnread((prev) => ({
      ...prev,
      [channelId]: (prev[channelId] || 0) + 1,
    }));
    noteUnreadMarkMessage(unreadMarkKey("channel", channelId));
  }, []);
  const bumpChannelUnreadRef = useRef(bumpChannelUnread);
  bumpChannelUnreadRef.current = bumpChannelUnread;

  const syncServerChannelMeta = useCallback(async (serverList = null) => {
    try {
      const [unreadRes, foldersRes] = await Promise.all([
        getMyChannelUnread(),
        getMyServerFolders(),
      ]);
      if (unreadRes?.unread && typeof unreadRes.unread === "object") {
        setChannelUnread(unreadRes.unread);
      }
      // Red mention counts kept by the server (survive a restart, same on every device).
      if (unreadRes?.mentions && typeof unreadRes.mentions === "object") {
        const serverOfChannel = new Map();
        for (const s of serverList || myServersRef.current || []) for (const c of s.channels || []) serverOfChannel.set(String(c.id), s.id);
        seedServerMentions(unreadRes.mentions, (cid) => serverOfChannel.get(String(cid)) ?? null);
      }
      setServerFolders(foldersRes?.folders || []);
    } catch (err) {
      console.warn("[App] server channel meta sync failed:", err?.message || err);
    }
    try {
      await syncChannelMutesFromServer();
    } catch (err) {
      console.warn("[App] channel mutes sync failed:", err?.message || err);
    }
  }, []);

  const fetchServers = useCallback(async () => {
    if (!getToken()) return;
    if (serversFlightRef.current) return serversFlightRef.current;
    const run = (async () => {
    try {
      const startedAt = Date.now();
      const data = await getMyServers();
      setMyServers((prev) => mergeFetchedServers(data?.servers, prev, localJoinsRef.current, startedAt));
      setOwnedServerCount(data?.ownedCount || 0);
      setMaxOwnedServers(data?.maxOwned || 10);
      listCommitRef.current.servers = true;
      listsLoadedAtRef.current.servers = Date.now();
      setServersLoadError(false);
      setServersLoaded(true);
      syncServerChannelMeta(data?.servers);
    } catch (err) {
      console.error("[App] load servers error:", err);
      listCommitRef.current.servers = true;
      setServersLoadError(true);
      setServersLoaded(true);
    }
    })();
    serversFlightRef.current = run;
    try {
      return await run;
    } finally {
      if (serversFlightRef.current === run) serversFlightRef.current = null;
    }
  }, [syncServerChannelMeta]);

  const fetchDmPreviews = useCallback(async () => {
    if (!getToken()) return;
    if (previewsFlightRef.current) return previewsFlightRef.current;
    const run = (async () => {
    try {
      const data = await getDmPreviews();
      const byPeer = { ...(data?.dmPreviewsByPeer || {}) };
      const lastByPeer = { ...(data?.dmLastActivityByPeer || {}) };
      if (data?.previews && typeof data.previews === "object") {
        for (const [peerId, entry] of Object.entries(data.previews)) {
          if (entry?.preview && !byPeer[peerId]) byPeer[peerId] = entry.preview;
          if (entry?.timestamp && !lastByPeer[peerId]) lastByPeer[peerId] = entry.timestamp;
        }
      }
      // Existing client previews win so live dm:message updates are not overwritten.
      setDmPreviews((prev) => ({ ...byPeer, ...prev }));
      setDmLastActivity((prev) => ({ ...lastByPeer, ...prev }));
      // First chat list painted: the cold start is over (once per page load).
      try {
        requestAnimationFrame(() => markAppStart());
      } catch {
        markAppStart();
      }
    } catch (err) {
      console.error("[DM] REST previews failed", err);
    }
    })();
    previewsFlightRef.current = run;
    try {
      return await run;
    } finally {
      if (previewsFlightRef.current === run) previewsFlightRef.current = null;
    }
  }, []);

  dmByUserIdRef.current = dmByUserId;
  groupMessagesRef.current = groupMessagesById;
  channelMessagesRef.current = channelMessagesById;

  // UI audit #59: a DM whose history never arrives shows an error with a
  // retry instead of an endless skeleton (REST failed and the socket
  // fallback is down or silent).
  const [dmLoadErrors, setDmLoadErrors] = useState({});
  const dmLoadErrorTimersRef = useRef({});
  const setDmLoadError = useCallback((peerId, failed) => {
    clearTimeout(dmLoadErrorTimersRef.current[peerId]);
    delete dmLoadErrorTimersRef.current[peerId];
    setDmLoadErrors((prev) => {
      if (Boolean(prev[peerId]) === failed) return prev;
      const next = { ...prev };
      if (failed) next[peerId] = true;
      else delete next[peerId];
      return next;
    });
  }, []);
  useEffect(() => () => {
    Object.values(dmLoadErrorTimersRef.current).forEach((id) => clearTimeout(id));
  }, []);

  const loadDmMessagesRest = useCallback((peerId) => {
    if (!peerId) return Promise.resolve();
    setDmLoadError(peerId, false);
    const cached = dmByUserIdRef.current?.[peerId];
    const since = Array.isArray(cached) && cached.length ? newestCursor(cached) : null;
    return getDmMessages(peerId, since ? { since, limit: 50 } : { limit: 50 })
      .then((res) => {
        const withUserId = res?.withUserId || peerId;
        const msgs = Array.isArray(res?.messages) ? res.messages : [];
        const incremental = Boolean(res?.incremental && since);
        const normalized = mergeDmHistory(
          setDmByUserId,
          setDmLastActivity,
          setDmPreviews,
          withUserId,
          msgs,
          t,
          { incremental },
        );
        // Stale responses from a previous DM must not flip the open chat's chrome.
        if (activeDmRef.current?.id !== withUserId) return;
        if (!incremental) {
          if (typeof res?.hasMore === "boolean") setDmHasMore(res.hasMore);
          else setDmHasMore((normalized?.length ?? 0) >= 50);
        }
      })
      .catch((err) => {
        console.error("[App] fetch DM messages error:", err);
        if (!socketRef.current?.connected) {
          if (dmByUserIdRef.current?.[peerId] === undefined) setDmLoadError(peerId, true);
          return;
        }
        socketRef.current.emit("dm:history", { withUserId: peerId });
        clearTimeout(dmLoadErrorTimersRef.current[peerId]);
        dmLoadErrorTimersRef.current[peerId] = setTimeout(() => {
          delete dmLoadErrorTimersRef.current[peerId];
          if (dmByUserIdRef.current?.[peerId] === undefined) setDmLoadError(peerId, true);
        }, 8000);
      })
      .finally(() => {
        if (activeDmRef.current?.id === peerId) setMessagesLoading(false);
      });
  }, [t, setDmLoadError]);
  loadDmRestRef.current = loadDmMessagesRest;
  const dmHistoryFailed = Boolean(
    activeDmUser?.id && dmByUserId[activeDmUser.id] === undefined && dmLoadErrors[activeDmUser.id]
  );

  /**
   * Discord-like per-server notification level: all | mentions | muted, as it acts now:
   * a muted server (account or device mute) behaves like "mentions" (no sound / card for
   * plain messages, mentions still notify); "muted" ("Hiçbiri") stays "muted".
   */
  const getServerNotificationLevel = useCallback((serverId) => {
    if (!serverId) return "all";
    const s = myServersRef.current?.find((x) => String(x.id) === String(serverId));
    return effectiveServerLevel(s?.notificationLevel, isServerMuted(serverId));
  }, []);

  const commitSessionUser = useCallback((user) => {
    const normalized = normalizeUser(user);
    setMe(normalized);
    if (normalized) setUser(normalized);
    else clearUser();
    return normalized;
  }, []);

  // People I blocked (profile popout, DM header, message list read this store).
  useEffect(() => {
    if (!me?.id) {
      setBlockedUserIds([]);
      return undefined;
    }
    if (Array.isArray(me.blockedUsers)) setBlockedUserIds(me.blockedUsers);
    let cancelled = false;
    getBlockedUsers()
      .then((res) => {
        if (!cancelled && Array.isArray(res?.blocked)) {
          setBlockedUserIds(res.blocked.map((u) => u?.id).filter(Boolean));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id]);

  // Identify restored sessions in PostHog (login/register paths already identify).
  useEffect(() => {
    if (!me?.id) return;
    import("./site/analytics")
      .then(({ identifyUser }) => identifyUser(me))
      .catch(() => {});
    import("./lib/firstPartyAnalytics.js")
      .then((mod) => mod.trackAppOpened())
      .catch(() => {});
  }, [me?.id]);

  // Apply the account's equipped premium theme (or the plain dark/light
  // choice) to the document as soon as we know it. Previously the only
  // place that ever set data-theme from the equipped theme lived inside
  // the Settings/Appearance panel's own effect, so a fresh login or page
  // reload kept showing the default dark theme, looking exactly like
  // nothing was equipped, until the user happened to open Settings,
  // which is what actually corrected it. Themes were never really lost;
  // they just weren't applied until something coincidentally mounted the
  // one component watching for them.
  useEffect(() => {
    if (!me) return; // don't clobber the boot-cached theme before we know who's logged in
    const themeKey = me?.equippedTheme?.theme_key || null;
    try {
      const raw =
        localStorage.getItem("descall_user_settings") ||
        localStorage.getItem("descall_settings") ||
        "{}";
      const settings = JSON.parse(raw);
      // Keep the boot-time pre-paint cache (see main.jsx) in sync so the
      // *next* page load/reload paints the right theme before React (and
      // this effect) even runs, instead of flashing dark first.
      const nextSettings = { ...settings, premiumThemeKey: themeKey };
      const json = JSON.stringify(nextSettings);
      localStorage.setItem("descall_user_settings", json);
      localStorage.setItem("descall_settings", json);
      const root = document.documentElement;
      const prev = root.getAttribute("data-theme");
      /* Settings is not mounted on the chat screen, so this is the path
         that actually applies an equipped theme. Clearing the inline accent
         here is what lets the theme color reach buttons and letter avatars.
         Without a shop theme: dark / light / auto + accent (appearanceSync). */
      const applied = applyStoredAppearance({ premium: themeKey });
      const nextTheme = applied?.theme || themeKey || "dark";
      if (prev !== nextTheme) {
        root.classList.add("theme-crossfade");
        window.setTimeout(() => root.classList.remove("theme-crossfade"), 320);
      }
    } catch {
      if (themeKey) {
        document.documentElement.setAttribute("data-theme", themeKey);
        syncThemePalette(document.documentElement, themeKey);
      }
    }
  }, [me, me?.equippedTheme?.theme_key]);

  // Signed out (sign-in / sign-up, session expired, maintenance kick): Descall's own
  // look. The effect above only runs with a user, so without this the last account's
  // colourful theme stayed on the sign-in screen.
  useEffect(() => {
    if (me || !sessionChecked) return;
    try {
      applySignedOutAppearance();
    } catch {
      /* best effort */
    }
  }, [me, sessionChecked]);

  // Settings › Görünüm lives on the account: pull on sign-in and when the
  // window comes back, so a change on another device shows up here.
  useEffect(() => {
    if (!me?.id) return undefined;
    pullAccountAppearance();
    const onVisible = () => {
      if (!document.hidden) pullAccountAppearance();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [me?.id]);

  useEffect(() => {
    const sync = () => {
      document.documentElement.classList.toggle("g-theme-paused", document.hidden);
    };
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      document.removeEventListener("visibilitychange", sync);
      document.documentElement.classList.remove("g-theme-paused");
    };
  }, []);

  // Shop sound packs are retired. Always play the default message and call tones.
  useEffect(() => {
    try {
      delete document.documentElement.dataset.soundPack;
    } catch {
      /* ignore */
    }
    setEquippedSoundPack(null);
  }, [me?.equippedSoundPack?.effect_key]);

  const applyProfileUpdate = useCallback((user) => {
    const normalized = normalizeUser(user);
    if (!normalized?.id) return;
    const { id } = normalized;
    // The worn special badge can go back to null; the merge below keeps old truthy values,
    // so the live badge store gets the raw value (only when the payload carries the key).
    if (user && Object.prototype.hasOwnProperty.call(user, "equippedSpecialBadge")) {
      noteSpecialBadge(id, user.equippedSpecialBadge ?? null);
    }
    const stored = getUser();
    const existingSelf = me?.id === id ? me : stored?.id === id ? stored : null;
    // Prefer incoming avatar, but never clear a known photo with an empty patch.
    const avatarUrl =
      normalized.avatarUrl ||
      normalized.avatar_url ||
      existingSelf?.avatarUrl ||
      existingSelf?.avatar_url ||
      null;

    const cosmeticPatch = {
      equippedAvatarFrame: normalized.equippedAvatarFrame,
      equippedBanner: normalized.equippedBanner,
      equippedBackground: normalized.equippedBackground,
      equippedTheme: normalized.equippedTheme,
      equippedBadge: normalized.equippedBadge,
      equippedTitle: normalized.equippedTitle,
      equippedCountry: normalized.equippedCountry,
      equippedSpecialBadge: normalized.equippedSpecialBadge,
      equippedNameEffect: normalized.equippedNameEffect,
      equippedAvatarEffect: normalized.equippedAvatarEffect,
      equippedChatBubble: normalized.equippedChatBubble,
      equippedPresenceFlare: normalized.equippedPresenceFlare,
      equippedProfileAura: normalized.equippedProfileAura,
      equippedSoundPack: normalized.equippedSoundPack,
      equippedTypingFlare: normalized.equippedTypingFlare,
      equippedReactionBurst: normalized.equippedReactionBurst,
      equippedCallOverlay: normalized.equippedCallOverlay,
      equippedProfileColor: normalized.equippedProfileColor,
      equippedVoiceTile: normalized.equippedVoiceTile,
      equippedJoinSound: normalized.equippedJoinSound,
    };

    const patch = {
      avatarUrl,
      avatar_url: avatarUrl,
      displayName: normalized.displayName,
      display_name: normalized.displayName,
      bio: normalized.bio,
      customStatus: normalized.customStatus,
      bannerUrl: normalized.bannerUrl,
      avatarVersion: normalized.avatarVersion,
      updated_at: normalized.updated_at,
      ...cosmeticPatch,
    };

    if (me?.id === id || stored?.id === id) {
      commitSessionUser({
        ...existingSelf,
        ...normalized,
        avatarUrl,
        avatar_url: avatarUrl,
        displayName: normalized.displayName,
        display_name: normalized.displayName,
      });
    }

    setFriends((prev) => patchUserInList(prev, id, patch));
    setFriendRequests((prev) => patchUserInList(prev, id, patch));
    prevOnlineUsersRef.current = patchUserInList(prevOnlineUsersRef.current || [], id, patch);
    setOnlineUsers((prev) => patchUserInList(prev, id, patch));
    setActiveDmUser((prev) => {
      if (prev?.id !== id) return prev;
      return normalizeUser({ ...prev, ...patch });
    });
    setNotifications((prev) => prev.map((n) => {
      const fromId = n.meta?.fromUserId || n.meta?.userId || n.fromUserId;
      if (fromId !== id) return n;
      return {
        ...n,
        avatarUrl: avatarUrl || n.avatarUrl,
        avatar_url: avatarUrl || n.avatar_url,
        displayName: normalized.displayName || n.displayName,
      };
    }));
    setDmByUserId((prev) => patchDmMessagesAvatar(prev, id, patch));
    setGroupMessagesById((prev) => patchGroupMessagesAvatar(prev, id, patch));
  }, [commitSessionUser, me]);

  useEffect(() => {
    setTypingDmUser(null);
  }, [activeDmUser?.id]);

  useEffect(() => {
    if (!activeDmUser?.id) return;
    const peerId = activeDmUser.id;
    const cached = dmByUserIdRef.current?.[peerId];
    if (!cached?.length) setMessagesLoading(true);
    else setMessagesLoading(false);
    loadDmMessagesRest(peerId);
  }, [activeDmUser?.id, loadDmMessagesRest]);

  // This member's per-channel bits (overwrites, announcement rule, timeouts; audit P2 / DF-4).
  const activeChannelPerms = useChannelPerms(socketRef.current, activeView === "servers" ? activeServer?.id : null);

  const dmMessages = useMemo(() => {
    if (activeView === "servers" && isTextLikeChannel(activeChannel)) {
      return channelMessagesById[activeChannel.id] ?? [];
    }
    if (activeGroup) {
      const msgs = groupMessagesById[activeGroup.id] ?? [];
      // call_summary items are already persisted to DB and loaded into msgs —
      // do NOT merge in-memory callSummaries to avoid duplicates.
      // Only inject the live active-call banner (not yet in DB).
      const banner = groupCall?.activeCallBanner;
      const activeBannerItem = (banner?.groupId === activeGroup.id)
        ? [{
            ...banner,
            startTime: banner.startTime || Date.now(),
            id: `active-call-${banner.groupId}`,
            type: "active_call",
            timestamp: new Date(banner.startTime || Date.now()).toISOString(),
          }]
        : [];
      const merged = activeBannerItem.length > 0 ? [...msgs, ...activeBannerItem] : [...msgs];
      return merged.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    }
    if (activeDmUser) {
      const msgs = dmByUserId[activeDmUser.id] ?? [];
      const dmLive =
        call?.peer?.id === activeDmUser.id &&
        (call.mode === "outgoing" || call.mode === "active" || call.mode === "incoming");
      const activeBannerItem = dmLive
        ? [{
            id: `active-call-dm-${activeDmUser.id}`,
            type: "active_call",
            timestamp: new Date(call.callAnchorAt || Date.now()).toISOString(),
            startTime: call.callAnchorAt || Date.now(),
            callType: call.callType || "voice",
            initiatorUsername:
              call.mode === "incoming"
                ? (call.peer?.username || call.peer?.displayName || t("User"))
                : (me?.username || t("You")),
            participantCount: call.mode === "active" ? 2 : 1,
            ringing: call.mode === "outgoing" || call.mode === "incoming",
            incoming: call.mode === "incoming",
            unreachable: call.mode === "outgoing" && call.connectionQuality === "failed",
            hideJoin: call.mode !== "incoming",
            dm: true,
          }]
        : [];
      return activeBannerItem.length ? [...msgs, ...activeBannerItem] : msgs;
    }
    return [];
  }, [
    activeView,
    activeChannel,
    activeDmUser,
    activeGroup,
    channelMessagesById,
    dmByUserId,
    groupMessagesById,
    groupCall?.activeCallBanner,
    call?.mode,
    call?.peer?.id,
    call?.callType,
    call?.callAnchorAt,
    call?.connectionQuality,
    me?.username,
  ]);

  // Message list handlers with fixed identities (the list and its bubbles are memoized;
  // inline arrows here re-rendered every bubble on each App state change).
  const listStartDm = useCallback((user) => setActiveDmUser(user), []);
  const listStartCall = useStableHandler((user, type = "voice") => {
    if (groupCall?.isInCall) return;
    if (user && call?.startCall) call.startCall(user, type);
  });
  const listReply = useStableHandler((msg) => {
    if (editingMessage?.id) cancelMessageEdit(editingMessage.id);
    setEditingMessage(null);
    setReplyTo(msg);
  });
  const listStartEdit = useCallback((payload) => {
    setReplyTo(null);
    setEditingMessage(payload);
  }, []);
  const listJoinActiveCall = useStableHandler(() => {
    if (call?.mode === "incoming" && call?.peer?.id && call.peer.id === activeDmUser?.id) {
      call.acceptIncoming?.();
      return;
    }
    if (!activeGroup || !groupCall?.activeCallBanner) return;
    groupCall.joinActiveCall(groupCall.activeCallBanner);
  });
  const listRetryLoad = useStableHandler(() => {
    if (activeDmUser?.id) loadDmMessagesRest(activeDmUser.id);
  });

  // Boot session check (2.11.5): every /auth/me attempt is capped and retried
  // (lib/bootSessionCheck.js). Nothing answering used to keep the skeleton up
  // forever. With no cached session we now show BootErrorScreen + "Tekrar dene".
  useEffect(() => {
    const token = getToken();
    const bootStatus = document.getElementById("boot-status");
    if (!token) {
      // descall.com / vercel.app have separate localStorage. A leftover
      // descall_user without a token left the UI "logged in" with empty
      // friends/groups because REST 401'd and the socket never connected.
      clearUser();
      setMe(null);
      if (bootStatus) bootStatus.textContent = tRuntime("Almost ready");
      setSessionChecked(true);
      return;
    }
    if (bootStatus) bootStatus.textContent = tRuntime("Signing in");
    let cancelled = false;
    const bootEpoch = sessionEpochRef.current;
    const current = () => !cancelled && sessionEpochRef.current === bootEpoch;
    setBootError(false);
    (async () => {
      const result = await checkBootSession({
        token,
        fetchMe: getMe,
        isCancelled: () => !current(),
      });
      if (!current()) return;
      if (result.status === "ok") {
        commitSessionUser(result.user);
        if (bootStatus) bootStatus.textContent = tRuntime("Welcome back");
      } else if (result.status === "auth") {
        // Desktop token isolation: the server got the page's handle, i.e. main's request hook
        // did not run. Main switches to raw tokens (only if the hook never worked this run) and
        // the page boots again signed in; otherwise this is a normal rejected session.
        if (isUnresolvedHandleError(result.error) && reportUnresolvedHandle()) {
          window.location.reload();
          return;
        }
        const ban = banStateFromError(result.error);
        if (ban) setBanState(ban);
        clearToken();
        clearUser();
        setMe(null);
        if (bootStatus) bootStatus.textContent = tRuntime("Almost ready");
      } else if (result.status === "network") {
        // Keep the token. A cached session is already on screen and the socket
        // / later requests revalidate it; without one, offer a retry instead of
        // an endless skeleton (or dumping an app deep-link to marketing).
        console.warn("[boot] /auth/me did not answer", result.error?.message || result.error);
        if (!normalizeUser(getUser())?.id) setBootError(true);
        if (bootStatus) bootStatus.textContent = tRuntime("Almost ready");
      }
      if (current()) setSessionChecked(true);
    })();
    return () => { cancelled = true; };
  }, [bootAttempt]);

  // Initialize audio manager and notification service on app startup
  useEffect(() => {
    initAudioManager().catch(() => {});
    notificationService.init().catch(() => {});
    setNotifPermission(notificationService.getPermissionState());
    // Both native apps only check here and ask after sign-in
    // (IosPushPermissionPrompt), never on the login screen.
    initNativePush()
      .then((permission) => {
        if (permission) setNotifPermission(permission);
      })
      .catch((error) => console.warn("[NativePush] Permission request failed:", error?.message || error));
    return () => { audioManager.destroy(); };
  }, []);

  const handleRequestNotifPermission = async () => {
    const nativePermission = await requestNativePushPermission();
    if (nativePermission) {
      setNotifPermission(nativePermission);
      if (nativePermission === "granted") {
        syncNativePushToken().catch(() => {});
      }
      // Native platforms still benefit from web-push when running as PWA/WebView hybrid.
      if (nativePermission === "granted" && !isNativePushPlatform()) {
        subscribeWebPush().catch(() => {});
      }
      return;
    }
    const result = await notificationService.requestPermission();
    if (result === "granted") subscribeWebPush().catch(() => {});
    setNotifPermission(result);
    if (result === "granted") {
      subscribeWebPush().catch((error) => {
        console.warn("[WebPush] Subscription failed:", error.message);
      });
    }
  };

  useEffect(() => {
    if (!me?.id || notifPermission !== "granted") return;
    if (isNativePushPlatform()) {
      syncNativePushToken().catch((error) => {
        console.warn("[NativePush] Token sync failed:", error?.message || error);
      });
      return;
    }
    subscribeWebPush().catch((error) => {
      console.warn("[WebPush] Subscription sync failed:", error.message);
    });
    return listenForPushSubscriptionChange();
  }, [me?.id, notifPermission]);

  useEffect(() => {
    let cancelled = false;
    fetchPublic("/api/features")
      .then((res) => {
        if (!res.ok) throw new Error(`features ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        if (!data || typeof data !== "object") {
          applyRemoteGlassDesktopFlag(undefined);
          return;
        }
        // S1: the server advertises the Cloudflare host once it is live.
        rememberEdgeApiBase(data.edgeApiBase);
        applyPublicFeatures(data);
        applyPlatformNotice(data.platformNotice || null);
        // Sistem page rollout rules (flagRules) are checked here with this user and platform.
        applyRemoteGlassFlag(remoteFlag(data, "iosGlass"));
        applyRemoteGlassDesktopFlag(remoteFlag(data, "desktopGlass"));
      })
      .catch((err) => {
        if (!cancelled) applyRemoteGlassDesktopFlag(undefined);
        console.warn("[features] load failed:", err?.message || err);
      });
    // Native iOS app masks bad words; merge the admin-managed extra words.
    if (profanityMaskingActive()) {
      fetch(`${apiBase()}/api/features/profanity`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && Array.isArray(data?.words)) setExtraProfanityWords(data.words);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, []);

  // Native shells connect the socket in parallel with the boot getMe() when a
  // cached session exists (JWT-only socket auth), so a pending call can be
  // resumed ~one round trip sooner after a cold launch / unlock. The gate stays
  // true when sessionChecked flips, so the socket is not torn down; an auth
  // failure clears `me`, which disconnects it via the cleanup below.
  const socketGateOpen = Boolean(me?.id) && (sessionChecked || isCapacitorNativeShell());
  useEffect(() => {
    const token = getToken();
    if (!token || !me || !socketGateOpen) return;
    connectSocket(token);
    return () => {
      serverSocketUnbindRef.current?.();
      serverSocketUnbindRef.current = null;
      socketRef.current?.resumeWatchdog?.dispose();
      socketRef.current?.disconnect();
    };
  }, [me?.id, socketGateOpen]);

  // Listen for user:updated event to refresh me
  useEffect(() => {
    if (!socketApi) return;
    
    const handleUserUpdated = (data) => {
      const token = getToken();
      if (!token) return;
      (async () => {
        try {
          const { user } = await getMe(token);
          if (user?.id != null) invalidateProfile(user.id);
          commitSessionUser(user);
        } catch {
          // Ignore error
        }
      })();
    };
    
    socketApi.on("user:updated", handleUserUpdated);
    const handleProfileUpdated = ({ user }) => {
      if (user?.id != null) invalidateProfile(user.id);
      if (user) applyProfileUpdate(user);
    };
    socketApi.on("user:profile:updated", handleProfileUpdated);
    return () => {
      socketApi.off("user:updated", handleUserUpdated);
      socketApi.off("user:profile:updated", handleProfileUpdated);
    };
  }, [socketApi, commitSessionUser, applyProfileUpdate]);

  // Refresh me when admin panel closes with changes
  useEffect(() => {
    if (!adminChanged) return;
    const token = getToken();
    if (!token) return;
    (async () => {
      try {
        const { user } = await getMe(token);
        commitSessionUser(user);
      } catch {
        // Ignore error
      } finally {
        setAdminChanged(false);
      }
    })();
  }, [adminChanged, commitSessionUser]);

  // Refresh user data from backend
  const refreshMe = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const { user } = await getMe(token);
      commitSessionUser(user);
      return user;
    } catch (err) {
    }
  }, []);

  const verifyBackendEndpoint = async () => {
    try {
      // Any HTTP response means the URL resolves, Render may return 503 during cold start.
      // Only a network-level failure (fetch throws) means the URL is wrong.
      // Bounded: a hanging network must not keep the sign-in spinner forever.
      // Owner report 17 Dec 2026 ("Descall'a ulaşılamıyor" while Render was fine): a tab pinned
      // to the PC node had no socket yet on this screen, so nothing ever moved it back to Render.
      // A failure or a gateway answer on the PC moves REST to Render and asks once more there.
      const probe = async () => {
        const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
        try {
          const res = await fetch(`${apiBase()}/health`, { method: "GET", ...(ctrl ? { signal: ctrl.signal } : {}) });
          if (isNodeDownStatus(res.status) && isOnSecondaryNode()) throw new Error(`node ${res.status}`);
        } finally {
          if (timer) clearTimeout(timer);
        }
      };
      try {
        await probe();
      } catch (err) {
        if (!isOnSecondaryNode()) throw err;
        fallbackToPrimaryNode("health");
        await probe();
      }
      return true;
    } catch {
      // User copy only: no backend URL or build setting names on the sign-in screen.
      throw new Error(t("authx.login.unreachable"));
    }
  };

  const emitDmActive = useCallback((socket, peerId) => {
    if (typeof peerId === "string") socket.emit("dm:set_active", { withUserId: peerId });
    else socket.emit("dm:set_active", { withUserId: null });
  }, []);

  const connectSocket = (token, options = {}) => {
    onlineRosterReadyRef.current = false;
    prevOnlineUsersRef.current = [];
    presenceBatchRef.current?.clear();
    if (socketRef.current) {
      serverSocketUnbindRef.current?.();
      serverSocketUnbindRef.current = null;
      socketRef.current.resumeWatchdog?.dispose();
      socketRef.current.disconnect();
      socketRef.current = null;
    }

    // 2.11.6: Cloudflare Hub when Render advised it and it has not failed lately.
    const edgeUrl = options.noEdge || options.transports ? null : chooseRealtimeUrl();
    const socket = createSocket(token, { ...options, edgeUrl });
    socketRef.current = socket;
    setSocketApi(socket);
    attachPremiumSocket(socket); // Descall+: "premium:updated" -> re-read /api/premium/me
    const edgeFailures = createEdgeFailureCounter();

    socket.on("edge:advice", (advice) => {
      const next = rememberRealtimeAdvice(advice);
      // Admin kill switch / bridge down: leave the edge right away.
      if (socket.edge && !next && socketRef.current === socket) {
        connectSocket(token, { noEdge: true });
      }
    });

    const rejoinGroups = () => {
      const ids = myGroupsRef.current.map((g) => g.id).filter(Boolean);
      const decision = nextGroupRejoin(ids, groupRejoinKeyRef.current);
      groupRejoinKeyRef.current = decision.key;
      if (!decision.emit) return;
      socket.emit("groups:rejoin", ids);
    };

    const rejoinServers = () => {
      const view = activeViewRef.current;
      const server = activeServerRef.current;
      if (view !== "servers" || !server?.id) return;
      emitRoomOnce(socket, "server:subscribe", { serverId: server.id });
      emitRoomOnce(socket, "server:voice:subscribe", { serverId: server.id });
      const textIds = (server.channels || [])
        .filter((c) => isTextLikeChannel(c) && c.id)
        .map((c) => c.id);
      if (textIds.length) emitRoomOnce(socket, "server:channels:rejoin", textIds);
      const voiceLike = activeChannelRef.current;
      if (
        voiceLike?.id &&
        (voiceLike.type === "voice" || voiceLike.type === "stage")
      ) {
        emitRoomOnce(socket, "server:voice:check", { channelId: voiceLike.id });
      }
    };

    socket.on("connect", () => {
      edgeFailures.reset();
      setIsConnected(true);
      setReconnectState("connected");
      // Reconnect (network change, wake): make sure TURN credentials are fresh for the next call.
      refreshIceServers({ ifStale: true }).catch(() => {});
      transportFallbackStepRef.current = 0;
      setAuthError("");
      emitDmActive(socket, activeDmRef.current?.id ?? null);
      rejoinGroups();
      rejoinServers();
    });

    socket.on("disconnect", (reason) => {
      groupRejoinKeyRef.current = "";
      setIsConnected(false);
      setReconnectState(reason === "io client disconnect" ? "idle" : "disconnected");
      // Only in a call / voice channel: idle drops (background resume, deploy) reconnect silently.
      if (shouldPlayDisconnectSound(reason, getVoiceBusy())) audioManager.play("disconnect");
    });

    socket.io.on("reconnect_attempt", (attempt) => {
      setReconnectState("reconnecting");
      setAuthError(t("core.app.reconnectAttempt", { attempt }));
    });

    socket.io.on("reconnect_failed", () => {
      setAuthError(t("core.app.socketReconnectFailed"));
    });

    socket.on("connect_error", (error) => {
      setIsConnected(false);
      const msg = error?.message || "Socket authentication failed";
      // Hybrid server: a draining PC node refused the socket; lib/nodeRouting.js already
      // reconnected it to Render, so no transport fallback or error text here.
      if (msg === "node draining") return;
      if (isBanSocketMessage(msg)) {
        // Banned or blocked: no transport retries. Ask the API for the details (it answers the
        // ban body for this token) so the ban screen, not a raw English error, is shown.
        socket.disconnect();
        const fallback = /blocked/i.test(msg) ? { kind: "access", access: {}, live: true } : { kind: "account", ban: {}, appeal: null, live: true };
        getMe(token)
          .then(() => setBanState(fallback))
          .catch((err) => setBanState(banStateFromError(err) || fallback))
          .finally(() => { clearToken(); clearUser(); setMe(null); });
        return;
      }
      if (socket.edge && !/authentication failed|authentication required/i.test(msg)) {
        // Edge trouble is never shown to the user: two misses → Render.
        if (edgeFailures.fail()) {
          parkEdgeRealtime();
          reportDiagnostic("edge_realtime_fallback", { area: "edge", reason: String(msg).slice(0, 80) });
          connectSocket(token, { noEdge: true });
        }
        return;
      }
      // A rejected session is not a transport problem: sign out at once with a
      // translated line instead of retrying transports and then showing the
      // server's English text ("Authentication failed: token has expired.").
      const authKind = socketAuthFailureKind(msg);
      if (authKind === "expired" || authKind === "ended") {
        socket.disconnect();
        clearToken(); clearUser(); setMe(null);
        setAuthError(t(socketAuthFailureKey(authKind)));
        return;
      }
      if (transportFallbackStepRef.current === 0) {
        transportFallbackStepRef.current = 1;
        setAuthError(t("core.app.retryPollingFirst"));
        connectSocket(token, { transports: ["polling", "websocket"] });
        return;
      }
      if (transportFallbackStepRef.current === 1) {
        transportFallbackStepRef.current = 2;
        setAuthError(t("core.app.retryPollingOnly"));
        connectSocket(token, { transports: ["polling"] });
        return;
      }
      if (authKind) {
        clearToken(); clearUser(); setMe(null); socket.disconnect();
        setAuthError(t(socketAuthFailureKey(authKind)));
        return;
      }
      // Network / transport trouble: never the raw English transport error.
      setAuthError(t("core.app.socketConnectFailed"));
    });

    let liveConnectedSeen = false;
    socket.on("connected", (payload) => {
      if (payload?.user) {
        // Merge, never let a thin socket payload wipe displayName / bio / banner.
        commitSessionUser({ ...(getUser() || me || {}), ...payload.user });
      }
      // socket.js fires a synthetic `connected` (no user) right away so the lists
      // load before the socket is up; the server's own `connected` follows a moment
      // later. Loading both again then cost 5 duplicate requests at every app open
      // (groups, servers, channel unread, folders, channel mutes). Skip that first
      // live one when the lists loaded in the last 15 s: rooms are restored by the
      // `connect` handler (rejoinGroups / rejoinServers). Every later reconnect refreshes.
      const firstLive = Boolean(payload?.user) && !liveConnectedSeen;
      if (payload?.user) liveConnectedSeen = true;
      const fresh = (at) => firstLive && at > 0 && Date.now() - at < 15000;
      if (!fresh(listsLoadedAtRef.current.groups)) fetchGroupsRef.current?.();
      // Refresh on connect, session bootstrap / handleRefresh already load via REST.
      if (!fresh(listsLoadedAtRef.current.servers)) fetchServersRef.current?.();
    });

    socket.on("status:current", ({ status } = {}) => {
      if (!["online", "idle", "dnd", "invisible"].includes(status)) return;
      setMyStatus(status);
      try { localStorage.setItem("descall:myStatus", status); } catch {}
    });

    socket.on("sync:state", (state) => {
      if (state?.dmUnreadByPeer && typeof state.dmUnreadByPeer === "object") {
        setDmUnread({ ...state.dmUnreadByPeer });
      }
      // Seed DM list previews from server memory (fills "No messages yet" on load).
      // Existing client previews win so live dm:message updates are not overwritten.
      if (state?.dmPreviewsByPeer && typeof state.dmPreviewsByPeer === "object") {
        setDmPreviews((prev) => ({ ...state.dmPreviewsByPeer, ...prev }));
      }
      if (state?.dmLastActivityByPeer && typeof state.dmLastActivityByPeer === "object") {
        setDmLastActivity((prev) => ({ ...state.dmLastActivityByPeer, ...prev }));
      }
      if (Array.isArray(state?.dmPrefs)) {
        setDmPrefs((prev) => reconcileDmPrefs(prev, prefsMapFromList(state.dmPrefs)));
      }
      if (Array.isArray(state?.notifications)) setNotifications(localizeDeep(state.notifications));
    });

    socket.on("dm:prefs:update", ({ pref } = {}) => {
      if (pref?.peerId) setDmPrefs((prev) => mergePrefIntoMap(prev, pref));
    });

    // Group / channel typing for every chat lives in refs; only a change in the open
    // chat is copied into state, so typing in chats that are not open does not
    // re-render App and the open chat (opening a chat syncs the snapshot, see below).
    const updateTyping = (allRef, setState, isOpen, id, change) => {
      const prev = allRef.current;
      const cur = prev[id];
      const map = cur instanceof Map ? new Map(cur) : new Map();
      change(map);
      const next = { ...prev, [id]: map };
      allRef.current = next;
      if (isOpen()) setState(next);
    };
    const isOpenGroup = (groupId) => () => activeGroupRef.current?.id === groupId;
    const isOpenChannel = (channelId) => () => activeChannelRef.current?.id === channelId;

    socket.on("typing:update", (payload = {}) => {
      const { context, fromUser, typing, groupId, channelId } = payload;
      if (!fromUser?.id || fromUser.id === myIdRef.current) return;
      // Never show someone I blocked typing (polish messaging-14).
      if (typing && isBlockedByMe(fromUser.id)) return;
      if (context === "dm") {
        const peer = activeDmRef.current;
        if (!peer || peer.id !== fromUser.id) {
          if (!typing) setTypingDmUser((cur) => (cur?.id === fromUser.id ? null : cur));
          return;
        }
        setTypingDmUser(typing ? fromUser : null);
        // Auto-clear stuck typing if peer disconnects without typing:stop
        if (typingDmTimeoutRef.current) clearTimeout(typingDmTimeoutRef.current);
        if (typing) {
          typingDmTimeoutRef.current = setTimeout(() => {
            setTypingDmUser((cur) => (cur?.id === fromUser.id ? null : cur));
          }, 3500);
        }
      } else if (context === "group" && groupId) {
        updateTyping(typingGroupAllRef, setTypingGroupUsers, isOpenGroup(groupId), groupId, (groupMap) => {
          if (typing) {
            groupMap.set(fromUser.id, fromUser);
          } else {
            groupMap.delete(fromUser.id);
          }
        });
        const key = `${groupId}:${fromUser.id}`;
        if (typingGroupTimeoutsRef.current.has(key)) {
          clearTimeout(typingGroupTimeoutsRef.current.get(key));
          typingGroupTimeoutsRef.current.delete(key);
        }
        if (typing) {
          const t = setTimeout(() => {
            updateTyping(typingGroupAllRef, setTypingGroupUsers, isOpenGroup(groupId), groupId, (groupMap) => {
              groupMap.delete(fromUser.id);
            });
            typingGroupTimeoutsRef.current.delete(key);
          }, 3500);
          typingGroupTimeoutsRef.current.set(key, t);
        }
      } else if (context === "server" && channelId) {
        updateTyping(typingChannelAllRef, setTypingChannelUsers, isOpenChannel(channelId), channelId, (channelMap) => {
          if (typing) {
            channelMap.set(fromUser.id, fromUser);
          } else {
            channelMap.delete(fromUser.id);
          }
        });
        const key = `${channelId}:${fromUser.id}`;
        if (typingChannelTimeoutsRef.current.has(key)) {
          clearTimeout(typingChannelTimeoutsRef.current.get(key));
          typingChannelTimeoutsRef.current.delete(key);
        }
        if (typing) {
          const t = setTimeout(() => {
            updateTyping(typingChannelAllRef, setTypingChannelUsers, isOpenChannel(channelId), channelId, (channelMap) => {
              channelMap.delete(fromUser.id);
            });
            typingChannelTimeoutsRef.current.delete(key);
          }, 3500);
          typingChannelTimeoutsRef.current.set(key, t);
        }
      }
    });

    const applyOnlineRoster = (incoming) => {
      // Unchanged people keep their object; an unchanged roster keeps the array
      // (no App render on a reconnect snapshot or a no-op delta).
      const newUsers = reuseUnchangedUsers(prevOnlineUsersRef.current, incoming);
      const { newcomers, hasBaseline } = friendsWhoJustCameOnline({
        previous: prevOnlineUsersRef.current,
        next: newUsers,
        friendIds: (friendsRef.current || []).map((f) => f.id),
        myId: myIdRef.current,
        hasBaseline: onlineRosterReadyRef.current,
      });
      onlineRosterReadyRef.current = hasBaseline;

      const first = newcomers[0];
      if (first) {
        playUiSound("notification");
        const name = resolveDisplayName(first);
        notificationService.friendOnline({ username: name, userId: first.id || null, avatarUrl: first.avatarUrl || first.avatar_url || null });
        toast(name, "presence", {
          user: first,
          name,
          subtitle: t("is now online"),
          dismissLabel: t("Close"),
          onOpen: () => navigate(directPath(first)),
        });
      }

      prevOnlineUsersRef.current = newUsers;
      setOnlineUsers(newUsers);
    };

    // Scoped roster (2.11.4): a snapshot of friends + shared server/group
    // members, then `presence:delta` changes merged into it.
    // presence:delta is applied once per PRESENCE_BATCH_MS window (lib/socketBatch.js):
    // each delta re-rendered App and everything under it (iPhone stutter, Dec 2026).
    const presenceBatch = createEventBatch((deltas) => {
      const prev = prevOnlineUsersRef.current || [];
      let next = prev;
      for (const delta of deltas) next = applyPresenceDelta(next, delta, normalizeUser);
      if (next !== prev) applyOnlineRoster(next);
    });
    presenceBatchRef.current = presenceBatch;

    socket.on("users:update", (users) => {
      // A full snapshot supersedes the deltas queued before it.
      presenceBatch.clear();
      applyOnlineRoster((users ?? []).map((u) => normalizeUser(u)));
    });

    socket.on("presence:delta", (delta) => {
      presenceBatch.push(delta);
    });

    // 2.11.7 boot diet: on reconnect the server says "same" when the friend list
    // we show is unchanged; remember the hash only once a list was applied.
    let friendListApplied = false;
    socket.on("boot:hash", ({ friends } = {}) => {
      if (friendListApplied) rememberBootFriendsHash(token, friends);
    });
    socket.on("friend:list:same", () => {
      friendListApplied = true;
      setFriendsLoaded(true);
    });
    socket.on("friend:list", (list) => {
      friendListApplied = true;
      const normalized = (list ?? []).map((u) => normalizeUser(u));
      friendsFromSocketRef.current = true;
      setFriends(normalized);
      setFriendsLoaded(true);
      // Server now attaches lastMessage/lastActivity from dmHistory, seed list previews.
      setDmPreviews((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const f of normalized) {
          if (f?.id && f.lastMessage && f.lastMessage !== next[f.id]) {
            next[f.id] = f.lastMessage;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      setDmLastActivity((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const f of normalized) {
          if (!f?.id || !f.lastActivity) continue;
          const prevTs = next[f.id] ? new Date(next[f.id]).getTime() : 0;
          const nextTs = new Date(f.lastActivity).getTime();
          if (!prevTs || nextTs >= prevTs) {
            if (next[f.id] !== f.lastActivity) {
              next[f.id] = f.lastActivity;
              changed = true;
            }
          }
        }
        return changed ? next : prev;
      });
    });
    socket.on("friend:requests", (list) => setFriendRequests((list ?? []).map((u) => normalizeUser(u))));
    socket.on("friend:outgoing", (list) => setOutgoingRequests((Array.isArray(list) ? list : []).map((u) => normalizeUser(u)).filter(Boolean)));
    socket.on("friend:request:incoming", ({ from }) => {
      if (!from) return;
      const normalized = stampArrival(normalizeUser(from), "requestedAt");
      setFriendRequests((prev) => prev.some((req) => req.id === normalized.id) ? prev : [normalized, ...prev]);
      // Notification for incoming friend request
      notificationService.friendRequest({ from: from.username, fromId: from.id });
    });
    socket.on("friend:accepted", ({ by } = {}) => {
      socket.emit("friend:list");
      // The requester's side carries the acceptor's name (socket/handlers.js friend:accept);
      // this was silent before (polish world-social-02).
      if (!by?.id || !by?.username || String(by.id) === String(myIdRef.current)) return;
      const accepted = normalizeUser(by);
      const name = resolveDisplayName(accepted);
      toast(name, "presence", {
        user: accepted,
        name,
        subtitle: t("accepted your friend request"),
        dismissLabel: t("Close"),
        onOpen: () => navigate(directPath(accepted)),
      });
    });
    // A block (either direction) removes the friendship server-side: re-pull lists.
    socket.on("friend:blocked", () => {
      socket.emit("friend:list");
    });
    socket.on("user:profile:updated", ({ user }) => {
      if (user?.id != null) invalidateProfile(user.id);
      if (user) applyProfileUpdate(user);
    });
    socket.on("friend:error", (payload = {}) => {
      hapticError();
      setFriendNotice(serverMessage(payload, "message") || t("Friend action failed."));
      setTimeout(() => setFriendNotice(""), 4000);
      // Restore pending list / friends after a failed accept/decline
      socket.emit("friend:list");
    });
    socket.on("friend:request:sent", ({ to } = {}) => {
      setFriendNotice(to ? t("Request sent to {to}", { to }) : t("Request sent."));
      setTimeout(() => setFriendNotice(""), 3000);
    });
    socket.on("dm:requests", (list) => {
      setMessageRequests((Array.isArray(list) ? list : []).map((row) => normalizeUser(row)).filter(Boolean));
    });
    socket.on("dm:request:incoming", ({ request } = {}) => {
      if (!request) return;
      const normalized = stampArrival(normalizeUser(request), "createdAt");
      if (!normalized?.id) return;
      setMessageRequests((prev) => (
        prev.some((row) => row.id === normalized.id)
          ? prev.map((row) => (row.id === normalized.id ? { ...row, ...normalized } : row))
          : [...prev, normalized]
      ));
      notificationService.messageRequest({
        from: normalized.username,
        fromId: normalized.id,
        preview: normalized.preview,
      });
    });
    socket.on("dm:request:sent", ({ toUserId, tempId, messageId, timestamp } = {}) => {
      if (tempId && toUserId) {
        // Keep what I wrote in the chat, marked as a message request (polish
        // messaging-15): it used to vanish. The server stores it and sends the id,
        // so the thread it hands over after the accept merges into this row.
        const peer = activeDmRef.current?.id === toUserId ? activeDmRef.current : null;
        const requestName = peer?.displayName || peer?.display_name || peer?.username || "";
        setDmByUserId((prev) => {
          const cur = prev[toUserId] ?? [];
          const next = markRequestRow(cur, tempId, { messageId, timestamp, requestName });
          return next === cur ? prev : { ...prev, [toUserId]: next };
        });
      }
      toast(t("Message request sent"), "info");
    });
    socket.on("dm:request:accepted", ({ byUserId } = {}) => {
      if (byUserId) {
        setDmByUserId((prev) => {
          const cur = prev[byUserId];
          const next = clearRequestPending(cur);
          return !cur || next === cur ? prev : { ...prev, [byUserId]: next };
        });
      }
      toast(t("Message request accepted"), "success");
      socket.emit("friend:list");
    });
    socket.on("dm:request:declined", () => {
      toast(t("Message request declined"), "info");
    });
    // Yönetici Paneli › Geri Bildirim: an admin answered this user's feedback.
    // 3.7.14: the toast opens the thread; an open feedback window refreshes live.
    socket.on("feedback:reply", ({ text, feedbackId } = {}) => {
      const clipped = String(text || "").slice(0, 140);
      try { window.dispatchEvent(new CustomEvent("descall:feedback-live", { detail: { feedbackId, kind: "reply" } })); } catch { /* ignore */ }
      toast(clipped ? t("Your feedback got a reply: {text}", { text: clipped }) : t("fbk.replyToast"), "info", {
        duration: 8000,
        onOpen: feedbackId ? () => openFeedbackModal({ feedbackId, source: "toast" }) : undefined,
      });
    });
    socket.on("feedback:update", ({ feedbackId, status } = {}) => {
      try { window.dispatchEvent(new CustomEvent("descall:feedback-live", { detail: { feedbackId, status, kind: "status" } })); } catch { /* ignore */ }
    });
    socket.on("dm:request:error", ({ message, fromUserId } = {}) => {
      if (fromUserId) {
        setMessageRequests((prev) => prev.filter((row) => row.id !== fromUserId));
      }
      if (message) toast(message, "error");
      socket.emit("dm:request:list");
    });

    socket.on("dm:history", ({ withUserId, messages }) => {
      if (!withUserId) return;
      // History is a recent DB window; never replace already loaded pages or
      // optimistic rows when the periodic refresh arrives.
      const normalized = mergeDmHistory(
        setDmByUserId,
        setDmLastActivity,
        setDmPreviews,
        withUserId,
        messages,
        t,
      );
      // Switching DMs races in-flight history, only the active peer owns chrome.
      if (activeDmRef.current?.id !== withUserId) return;
      setMessagesLoading(false);
      setDmHasMore((normalized?.length ?? 0) >= 50);
    });

    socket.on("dm:page", ({ withUserId, messages, hasMore } = {}) => {
      setLoadingOlderDm(false);
      if (!withUserId || !Array.isArray(messages)) return;
      setDmByUserId((prev) => {
        const cur = prev[withUserId] ?? [];
        return { ...prev, [withUserId]: mergeById(cur, messages) };
      });
      setDmHasMore(!!hasMore);
    });

    socket.on("dm:error", ({ message, tempId, toUserId, messageId, code, poke, retryAfterMs } = {}) => {
      // DM serisi "Dürt" refusals carry a code and no message (components/streaks/pokeState.js).
      // A refusal for a pending poke's tempId counts too (an older server may omit poke: true);
      // only POKE_RATE_LIMITED starts the 5 minute cooldown.
      if (poke || pendingPokePeer(tempId)) {
        toUserId = toUserId || pendingPokePeer(tempId);
        if (code === "POKE_RATE_LIMITED") {
          notePokeRefused(toUserId, retryAfterMs);
          toast(t("dms.poke.errRate", { time: mmss(retryAfterMs) }), "info");
        } else if (code === "NOT_FRIENDS") {
          clearPoke(toUserId);
          toast(t("dms.poke.errFriends"), "error");
        } else {
          clearPoke(toUserId);
          if (message) toast(message, "error");
          else toast(t("dms.poke.errOffline"), "error");
        }
        return;
      }
      if (tempId && toUserId) {
        setDmByUserId((prev) => {
          const cur = prev[toUserId] ?? [];
          if (!cur.some((m) => m.id === tempId)) return prev;
          return {
            ...prev,
            [toUserId]: cur.map((m) =>
              m.id === tempId ? { ...m, sending: false, failed: true } : m
            ),
          };
        });
      }
      const deleteFailed = messageId ? resolveMessageDeleteFailed(messageId) : false;
      const editFailed = messageId ? resolveMessageEditFailed(messageId) : false;
      if (message) {
        toast(message, "error");
        if (!deleteFailed && !editFailed) hapticError();
      }
    });

    socket.on("dm:message:edited", ({ messageId, newText, editedAt, withUserId } = {}) => {
      if (!messageId) return;
      const stamp = editedAt || new Date().toISOString();
      {
        // The chat list shows the newest text (polish messaging-11).
        const all = dmByUserIdRef.current || {};
        const peer = withUserId && all[withUserId] ? withUserId : Object.keys(all).find((k) => all[k]?.some?.((m) => m.id === messageId));
        const list = peer ? all[peer] : null;
        if (list?.length && list[list.length - 1]?.id === messageId) {
          const preview = previewMediaBody({ ...list[list.length - 1], text: newText }, t);
          setDmPreviews((prev) => ({ ...prev, [peer]: preview }));
        }
      }
      setDmByUserId((prev) => {
        const patch = (list) => list.map((m) => (
          m.id === messageId ? { ...m, text: newText, editedAt: stamp } : m
        ));
        if (withUserId && prev[withUserId]?.some((m) => m.id === messageId)) {
          return { ...prev, [withUserId]: patch(prev[withUserId]) };
        }
        let changed = false;
        const next = { ...prev };
        for (const [peerId, list] of Object.entries(prev)) {
          if (!list?.some((m) => m.id === messageId)) continue;
          changed = true;
          next[peerId] = patch(list);
        }
        return changed ? next : prev;
      });
      resolveMessageEdited(messageId);
    });

    socket.on("dm:message:deleted", ({ messageId, withUserId } = {}) => {
      if (!messageId || !withUserId) return;
      {
        // A deleted newest message must leave the chat list too (polish messaging-11).
        const list = dmByUserIdRef.current?.[withUserId];
        if (list?.length && list[list.length - 1]?.id === messageId) {
          const last = list.length > 1 ? list[list.length - 2] : null;
          setDmPreviews((prev) => ({ ...prev, [withUserId]: last ? previewMediaBody(last, t) : "" }));
        }
      }
      setDmByUserId((prev) => {
        const cur = prev[withUserId];
        if (!cur?.length) return prev;
        const next = cur.filter((m) => m.id !== messageId);
        if (next.length === cur.length) return prev;
        return { ...prev, [withUserId]: next };
      });
      resolveMessageDeleted(messageId);
    });

    socket.on("dm:message", (message) => {
      const convWith = message?.convWith;
      if (!convWith) return;
      const voice = parseVoiceMeta(message.text, message.mediaType);
      const normalizedMsg = voice.isVoice
        ? {
            ...message,
            text: "",
            mediaType: "voice",
            duration: message.duration ?? voice.duration ?? 0,
          }
        : message;
      const ts = normalizedMsg.timestamp || new Date().toISOString();
      // My poke was stored: only now does the 5 minute "Dürt" cooldown start.
      if (normalizedMsg.mediaType === "poke" || normalizedMsg.media_type === "poke") {
        const f = normalizedMsg.from;
        const fromId = String((f && typeof f === "object" ? f.id : f) || normalizedMsg.fromUserId || "");
        if (fromId && fromId === String(myIdRef.current || "")) confirmPoke(convWith, Date.parse(ts) || Date.now());
      }
      const previewText = previewMediaBody(normalizedMsg, t);
      setDmLastActivity((prev) => ({ ...prev, [convWith]: ts }));
      if (previewText) setDmPreviews((prev) => ({ ...prev, [convWith]: previewText }));

      setDmByUserId((prev) => {
        if (!shouldAcceptLiveMessage(normalizedMsg)) return prev;
        const cur = prev[convWith] ?? [];
        const next = mergeIncomingDmMessage(cur, normalizedMsg, myIdRef.current);
        if (next === cur) return prev;
        return { ...prev, [convWith]: next };
      });
      // Only notify for messages from others (not self)
      const currentUserId = myIdRef.current;
      const isFromOther = normalizedMsg.from?.id && normalizedMsg.from.id !== currentUserId;
      // A story reaction DM (no text) gets its own story_reaction notice, never a message card.
      const storyReactDm = Boolean(storyReactPreviewToken(normalizedMsg, currentUserId));
      if (isFromOther) {
        socket.emit("dm:delivered", { msgId: normalizedMsg.id, fromUserId: normalizedMsg.from.id });
        const pref = dmPrefsRef.current[convWith];
        if (pref?.hidden || pref?.markedUnread) {
          setDmPrefs((prev) => mergePrefIntoMap(prev, {
            ...prev[convWith],
            peerId: convWith,
            hidden: false,
            markedUnread: false,
          }));
        }
        if (activeDmRef.current?.id !== convWith) {
          // A marked chat (draft A) counts the new message too.
          noteUnreadMarkMessage(unreadMarkKey("dm", convWith));
          // "Sessiz gönder" (share sheet): unread, but no sound and no notification.
          if (normalizedMsg.type !== "call_summary" && !storyReactDm && !pref?.muted && allowNotify("dm", convWith) && !message?.silent) {
            playUiSound("message");
            notificationService.newMessage({
              from: normalizedMsg.from?.username || t("Someone"),
              text: normalizedMsg.text || (normalizedMsg.mediaType === "voice" ? t("🎤 Voice message") : ""),
              preview: message.text?.substring(0, 100),
              mediaType: normalizedMsg.mediaType || normalizedMsg.media_type || null,
              conversationId: convWith,
              fromId: normalizedMsg.from?.id || convWith,
              avatarUrl: normalizedMsg.from?.avatarUrl || normalizedMsg.from?.avatar_url || null,
            });
          }
        } else if (pageHiddenFromUser()) {
          // Open chat but the window is minimised / in the tray / a background tab:
          // count it as unread and keep "Görüldü" back until the window is seen again.
          pendingDmReadRef.current = convWith;
          setDmUnread((prev) => ({ ...prev, [convWith]: (prev[convWith] || 0) + 1 }));
          setUnreadMarker((prev) => (prev?.key === `dm:${convWith}` ? { ...prev, count: (prev.count || 0) + 1 } : { key: `dm:${convWith}`, count: 1 }));
          if (normalizedMsg.type !== "call_summary" && !storyReactDm && !pref?.muted) {
            notificationService.newMessage({
              from: normalizedMsg.from?.username || t("Someone"),
              text: normalizedMsg.text || (normalizedMsg.mediaType === "voice" ? t("🎤 Voice message") : ""),
              preview: message.text?.substring(0, 100),
              mediaType: normalizedMsg.mediaType || normalizedMsg.media_type || null,
              conversationId: convWith,
              fromId: normalizedMsg.from?.id || convWith,
              avatarUrl: normalizedMsg.from?.avatarUrl || normalizedMsg.from?.avatar_url || null,
            });
          }
        } else {
          setDmUnread((prev) => {
            if (!prev[convWith]) return prev;
            const n = { ...prev };
            delete n[convWith];
            return n;
          });
          socket.emit("dm:mark_read", { withUserId: convWith });
          // Open chat on screen: one soft tick (iPhone / Android app, throttled).
          if (normalizedMsg.type !== "call_summary" && !storyReactDm && !pref?.muted && !message?.silent) hapticReceive();
          // Open chat, visible but unfocused: still notify.
          // notificationService drops it while the window is focused.
          if (normalizedMsg.type !== "call_summary" && !storyReactDm && !pref?.muted) {
            notificationService.newMessage({
              from: normalizedMsg.from?.username || t("Someone"),
              text: normalizedMsg.text || (normalizedMsg.mediaType === "voice" ? t("🎤 Voice message") : ""),
              preview: message.text?.substring(0, 100),
              mediaType: normalizedMsg.mediaType || normalizedMsg.media_type || null,
              conversationId: convWith,
              fromId: normalizedMsg.from?.id || convWith,
              avatarUrl: normalizedMsg.from?.avatarUrl || normalizedMsg.from?.avatar_url || null,
            });
          }
        }
      }
    });

    // Add new group to list when invited or when you create one via socket broadcast
    socket.on("group:invited", ({ group } = {}) => {
      if (!group?.id) return;
      setMyGroups((prev) => upsertInvitedGroup(prev, group));
      // Into the group room for live messages / call banners (the server also
      // joins our sockets; this covers a reconnect race).
      socket.emit("groups:rejoin", [group.id]);
      // Re-added after a removal: pull what was said while I was out.
      if (groupMessagesRef.current?.[group.id]) refreshGroupRestRef.current?.(group.id);
    });

    // A member was added by anyone (this tab, another device, another member):
    // sidebar row, chat header count, members panel and info sheet update live.
    socket.on("group:member:added", ({ groupId, user, memberCount } = {}) => {
      if (!groupId || !user?.id) return;
      setMyGroups((prev) => applyGroupMemberAdded(prev, groupId, { user, memberCount }));
      setActiveGroup((cur) => (cur?.id === groupId ? applyGroupMemberAdded([cur], groupId, { user, memberCount })[0] : cur));
    });

    // Member removal / leave / roles (Oct 2026). System rows ride along so the
    // open chat shows "Demir, Can’ı gruptan çıkardı" without a refetch.
    const appendGroupSystemRow = (groupId, raw) => {
      const row = raw ? normalizeGroupMessage(raw) : null;
      if (!groupId || !row?.id) return;
      setGroupMessagesById((prev) => {
        const cur = prev[groupId];
        if (cur === undefined || cur.some((m) => m.id === row.id)) return prev;
        return { ...prev, [groupId]: sortMessagesChronologically([...cur, row]) };
      });
      setGroupLastActivity((prev) => ({ ...prev, [groupId]: row.timestamp }));
      const preview = formatGroupPreviewFromMsg(row, t, myIdRef.current);
      if (preview) setGroupPreviews((prev) => ({ ...prev, [groupId]: preview }));
    };
    const markRemovedHere = (groupId, info = {}) => {
      setMyGroups((prev) => prev.map((g) => (g?.id === groupId ? markGroupRemoved(applyGroupMemberGone([g], groupId, myIdRef.current)[0], info) : g)));
      setActiveGroup((cur) => (cur?.id === groupId ? markGroupRemoved(applyGroupMemberGone([cur], groupId, myIdRef.current)[0], info) : cur));
      // Out of a running call in that group (the server already dropped us).
      const gc = groupCallRef.current;
      if (gc?.isInCall && gc.activeGroupId === groupId) {
        try { gc.leaveCall?.(); } catch { /* ignore */ }
      }
    };
    socket.on("group:member:removed", ({ groupId, userId, by, message, memberCount } = {}) => {
      if (!groupId || !userId) return;
      if (userId === myIdRef.current) {
        markRemovedHere(groupId, { by, removedAt: message?.created_at, readUntil: message?.created_at });
      } else {
        setMyGroups((prev) => applyGroupMemberGone(prev, groupId, userId, { memberCount }));
        setActiveGroup((cur) => (cur?.id === groupId ? applyGroupMemberGone([cur], groupId, userId, { memberCount })[0] : cur));
      }
      appendGroupSystemRow(groupId, message);
    });
    // Only to the removed person's devices. No push, no toast (owner decision).
    socket.on("group:removed", ({ groupId, by, byUsername, byName, reason, removedAt, readUntil, message } = {}) => {
      if (!groupId) return;
      markRemovedHere(groupId, { by, byUsername, byName, reason, removedAt, readUntil });
      appendGroupSystemRow(groupId, message);
    });
    socket.on("group:member:left", ({ groupId, userId, message, memberCount, ownerId } = {}) => {
      if (!groupId || !userId || userId === myIdRef.current) return;
      setMyGroups((prev) => applyGroupMemberGone(prev, groupId, userId, { memberCount, ownerId }));
      setActiveGroup((cur) => (cur?.id === groupId ? applyGroupMemberGone([cur], groupId, userId, { memberCount, ownerId })[0] : cur));
      appendGroupSystemRow(groupId, message);
    });
    // I left / dropped the chat on another device.
    socket.on("group:left", ({ groupId } = {}) => {
      if (!groupId) return;
      setMyGroups((prev) => prev.filter((g) => g?.id !== groupId));
      setActiveGroup((cur) => (cur?.id === groupId ? null : cur));
    });
    socket.on("group:member:role", ({ groupId, userId, role } = {}) => {
      if (!groupId || !userId) return;
      setMyGroups((prev) => prev.map((g) => (g?.id === groupId ? applyGroupRole(g, userId, role) : g)));
      setActiveGroup((cur) => (cur?.id === groupId ? applyGroupRole(cur, userId, role) : cur));
    });

    // Group photo changed by any member (or removed).
    socket.on("group:avatar:updated", ({ groupId, avatarUrl } = {}) => {
      if (!groupId) return;
      setMyGroups((prev) => applyGroupAvatar(prev, groupId, avatarUrl));
      setActiveGroup((cur) => (cur?.id === groupId ? applyGroupAvatar([cur], groupId, avatarUrl)[0] : cur));
    });

    // Group renamed by any member: list row, chat header and info sheet update live.
    socket.on("group:renamed", ({ groupId, name } = {}) => {
      if (!groupId || typeof name !== "string" || !name) return;
      setMyGroups((prev) => applyGroupRename(prev, groupId, name));
      setActiveGroup((cur) => (cur?.id === groupId && cur.name !== name ? { ...cur, name } : cur));
    });

    // Group messages listener
    socket.on("group:message", ({ groupId, message, tempId }) => {
      if (!groupId || !message) return;

      const trimmedContent = (message.content || "").trim();
      const isGameCommand = Boolean(message.isGameCommand) || isCasinoSlash(trimmedContent);

      // Never insert /bj etc. as chat rows, casino UI uses game:* events
      if (isGameCommand) {
        if (tempId || message.id) {
          setGroupMessagesById((prev) => {
            const cur = prev[groupId] ?? [];
            return {
              ...prev,
              [groupId]: cur.filter(
                (m) =>
                  m.isGameMessage ||
                  (m.id !== tempId && m.id !== message.id)
              ),
            };
          });
        }
        return;
      }

      const sender = normalizeUser(message.sender || {
        id: message.sender_id,
        username: message.sender?.username || t("Unknown"),
        display_name: message.sender?.display_name || message.sender?.displayName,
        avatar_url: message.sender?.avatar_url,
        updated_at: message.sender?.updated_at,
      });
      const voice = parseVoiceMeta(message.content, message.media_type);
      const hasEmbed = Boolean(message.embed && typeof message.embed === "object");
      const isAppBot =
        Boolean(message.isAppMessage || message.isBot || sender?.isBot) ||
        sender?.id === "descall-apps";
      const normalized = {
        id: message.id,
        from: isAppBot ? { ...sender, isBot: true } : sender,
        username: sender?.username || t("Unknown"),
        displayName: sender?.displayName || null,
        avatarUrl: sender?.avatarUrl,
        text: voice.isVoice ? "" : hasEmbed ? "" : (message.content || ""),
        i18n: textI18n(message.i18n),
        timestamp: parseAppDate(message.created_at)?.toISOString() || new Date().toISOString(),
        mediaUrl: message.media_url,
        mediaType: voice.isVoice ? "voice" : message.media_type,
        originalName: message.original_name,
        mediaSpoiler: message.media_spoiler === true || message.mediaSpoiler === true || undefined,
        size: message.file_size,
        duration: voice.duration ?? message.duration ?? null,
        replyTo: message.replyTo || message.reply_to || null,
        embed: hasEmbed ? message.embed : null,
        appType: typeof message.type === "string" ? message.type : null,
        isAppMessage: isAppBot,
        poll: message.poll || null,
      };
      setGroupMessagesById((prev) => {
        if (!shouldAcceptLiveMessage(normalized)) return prev;
        const cur = prev[groupId] ?? [];
        const merged = mergeIncomingChatMessage(cur, normalized, tempId);
        if (merged === cur) return prev;
        return { ...prev, [groupId]: sortMessagesChronologically(merged) };
      });

      setGroupLastActivity((prev) => ({ ...prev, [groupId]: normalized.timestamp }));
      {
        const preview = formatGroupPreviewFromMsg(normalized);
        if (preview) {
          setGroupPreviews((prev) => ({ ...prev, [groupId]: preview }));
        }
      }

      // Notify for messages from others in non-active group
      const isFromMe = normalized.from.id === myIdRef.current;
      const isActiveGroup = activeGroupRef.current?.id === groupId;
      // No sound / notification for people I blocked (their messages are collapsed).
      if (!isFromMe && isBlockedByMe(normalized.from?.id)) return;
      if (!isFromMe && !isActiveGroup) {
        setGroupUnread((prev) => ({ ...prev, [groupId]: (prev[groupId] || 0) + 1 }));
        noteUnreadMarkMessage(unreadMarkKey("group", groupId));
        // "Sessiz gönder" (share sheet): counted as unread, no sound, no notification.
        if (message?.silent) return;
        if (allowNotify("group", groupId)) playUiSound("message");
        const grp = myGroupsRef.current.find((g) => g.id === groupId);
        notificationService.groupMessage({
          groupName: grp?.name || t("Group"),
          from: normalized.from.username,
          text: normalized.text,
          mediaType: normalized.mediaType || normalized.media_type || null,
          groupId,
          fromId: normalized.from?.id || null,
          avatarUrl: normalized.from?.avatarUrl || null,
        });
      } else if (!isFromMe) {
        // Open group but window hidden / in tray / unfocused: still notify. Out of sight
        // (minimized, in the tray, a hidden tab) it also counts as unread until seen, like a DM.
        if (pageHiddenFromUser()) {
          pendingGroupReadRef.current = groupId;
          setGroupUnread((prev) => ({ ...prev, [groupId]: (prev[groupId] || 0) + 1 }));
        }
        if (message?.silent) return;
        // Open group on screen: one soft tick (iPhone / Android app, throttled).
        if (!pageHiddenFromUser()) hapticReceive();
        const grp = myGroupsRef.current.find((g) => g.id === groupId);
        notificationService.groupMessage({
          groupName: grp?.name || t("Group"),
          from: normalized.from.username,
          text: normalized.text,
          mediaType: normalized.mediaType || normalized.media_type || null,
          groupId,
          fromId: normalized.from?.id || null,
          avatarUrl: normalized.from?.avatarUrl || null,
        });
      }
    });

    // Clear optimistic "/bj …" without inserting a chat row
    socket.on("group:message:ack", ({ groupId, tempId, suppress } = {}) => {
      if (!groupId || !tempId || !suppress) return;
      setGroupMessagesById((prev) => {
        const cur = prev[groupId] ?? [];
        return { ...prev, [groupId]: cur.filter((m) => m.id !== tempId) };
      });
    });

    socket.on("group:message:error", ({ groupId, tempId, message, messageId } = {}) => {
      if (groupId && tempId) {
        setGroupMessagesById((prev) => {
          const cur = prev[groupId] ?? [];
          if (!cur.some((m) => m.id === tempId)) return prev;
          return {
            ...prev,
            [groupId]: cur.map((m) =>
              m.id === tempId ? { ...m, sending: false, failed: true } : m
            ),
          };
        });
      }
      const deleteFailed = messageId ? resolveMessageDeleteFailed(messageId) : false;
      const editFailed = messageId ? resolveMessageEditFailed(messageId) : false;
      if (message) {
        toast(message, "error");
        if (!deleteFailed && !editFailed) hapticError();
      }
    });

    socket.on("group:message:edited", ({ groupId, messageId, newText, editedAt, editedBy } = {}) => {
      if (!messageId || !groupId || !editedBy) return;
      const stamp = editedAt || new Date().toISOString();
      {
        const list = groupMessagesRef.current?.[groupId];
        const lastMsg = list?.length ? list[list.length - 1] : null;
        if (lastMsg?.id === messageId && lastMsg.from?.id === editedBy) {
          const preview = formatGroupPreviewFromMsg({ ...lastMsg, text: newText }, t, myIdRef.current);
          if (preview) setGroupPreviews((prev) => ({ ...prev, [groupId]: preview }));
        }
      }
      setGroupMessagesById((prev) => {
        // Only this group, and only the message's own sender may rewrite it.
        const cur = prev[groupId];
        if (!cur?.some((m) => m.id === messageId && m.from?.id === editedBy)) return prev;
        return {
          ...prev,
          [groupId]: cur.map((m) => (
            m.id === messageId ? { ...m, text: newText, editedAt: stamp } : m
          )),
        };
      });
      resolveMessageEdited(messageId);
    });

    socket.on("group:message:deleted", ({ messageId, groupId } = {}) => {
      if (!messageId || !groupId) return;
      {
        const list = groupMessagesRef.current?.[groupId];
        if (list?.length && list[list.length - 1]?.id === messageId) {
          const last = list.length > 1 ? list[list.length - 2] : null;
          setGroupPreviews((prev) => ({ ...prev, [groupId]: (last && formatGroupPreviewFromMsg(last, t, myIdRef.current)) || "" }));
        }
      }
      setGroupMessagesById((prev) => {
        const cur = prev[groupId];
        if (!cur?.length) return prev;
        const next = cur.filter((m) => m.id !== messageId);
        if (next.length === cur.length) return prev;
        return { ...prev, [groupId]: next };
      });
      resolveMessageDeleted(messageId);
    });

    socket.on("mention:received", (payload = {}) => {
      const {
        groupId,
        dmConversationId,
        from,
        text,
        groupName,
        serverId,
        channelId,
        serverName,
        channelName,
        messageId,
      } = payload;
      if (payload.fromId && isBlockedByMe(payload.fromId)) return;
      // A group I am not in (polish messaging-19; the server now filters this too).
      if (groupId && myGroupsRef.current.length && !myGroupsRef.current.some((g) => g.id === groupId)) return;
      // Discord: a muted channel or a muted server still shows (and notifies) a mention;
      // only the "Hiçbiri" level (stored as "muted") drops it.
      if (serverId && getServerNotificationLevel(serverId) === "muted") return;
      if (
        channelId &&
        activeChannelRef.current?.id === channelId &&
        document.visibilityState === "visible" &&
        document.hasFocus()
      ) return;
      // Open channel: no unread bump, but still notify when the window is
      // hidden or unfocused (notificationService drops it while focused).
      if (channelId && serverId && activeChannelRef.current?.id !== channelId) {
        bumpChannelUnreadRef.current?.(channelId, messageId || `mention:${channelId}:${text}`);
        noteServerMention({ serverId, channelId, messageId });
      }
      // Localized servers (draft C): server / channel names in the reader's language.
      const shown = serverId ? notificationNames(null, { serverId, serverName, channelId, channelName }) : { serverName, channelName };
      notificationService.mention({
        groupId,
        dmConversationId,
        from,
        text,
        groupName,
        serverId,
        channelId,
        serverName: shown.serverName,
        channelName: shown.channelName,
      });
    });

    // Casino: one bubble per player (session id). Board never downgrades to lobby on stray clicks.
    const casinoLive = new Set([
      "playing",
      "dealer",
      "dealing",
      "finished",
      "calling",
      "flipping",
      "spinning",
    ]);
    const isCasinoBoard = (msg) => casinoLive.has(msg?.gameData?.status);
    const isCasinoBoardIncoming = (message) =>
      isCasinoBoard(message) ||
      ["game_start", "game_update", "game_end"].includes(message?.type);

    const upsertGameMessage = (roomId, message, { channelId = null, dmUserId = null } = {}) => {
      if (!roomId || !message) return;
      // Casino games are hidden in the native iOS app (App Store age rating).
      if (isNativeIOS()) return;
      const handId = message.gameData?.id;
      const ownerId =
        message.sessionOwnerId ||
        message.gameData?.sessionOwnerId ||
        message.gameData?.userId ||
        null;
      const stableId = ownerId
        ? `casino-session-${ownerId}`
        : handId
          ? `casino-hand-${handId}`
          : message.id;
      const gameMessage = {
        id: stableId,
        from: message.sender || { id: "game-bot", username: "Casino" },
        text: message.content || "",
        i18n: textI18n(message.i18n),
        type: message.type || "game_message",
        gameData: message.gameData ?? null,
        sessionOwnerId: ownerId,
        timestamp: message.timestamp || new Date().toISOString(),
        isGameMessage: true,
        groupId: channelId || dmUserId ? null : roomId,
        channelId: channelId || null,
        dmUserId: dmUserId || null,
      };

      const mergeInto = (prev, bagKey) => {
        const cur = prev[bagKey] ?? [];
        const idx = cur.findIndex((m) => {
          if (m.id === stableId || m.id === message.id) return true;
          if (handId && m.gameData?.id === handId) return true;
          if (
            ownerId &&
            m.isGameMessage &&
            (m.sessionOwnerId === ownerId ||
              m.gameData?.userId === ownerId ||
              m.gameData?.sessionOwnerId === ownerId ||
              m.id === `casino-session-${ownerId}` ||
              (handId && m.id === `casino-hand-${handId}`))
          ) {
            return true;
          }
          return false;
        });
        if (idx >= 0) {
          const prevMsg = cur[idx];
          const prevLive = casinoLive.has(prevMsg?.gameData?.status);
          if (prevLive && !isCasinoBoardIncoming(message)) {
            return prev;
          }
          const next = cur.slice();
          next[idx] = {
            ...prevMsg,
            ...gameMessage,
            id: ownerId ? `casino-session-${ownerId}` : prevMsg.id || stableId,
            gameData: message.gameData != null ? message.gameData : prevMsg.gameData,
            sessionOwnerId: ownerId || prevMsg.sessionOwnerId,
            isGameMessage: true,
          };
          return { ...prev, [bagKey]: next };
        }
        return { ...prev, [bagKey]: [...cur, gameMessage] };
      };

      if (dmUserId) {
        setDmByUserId((prev) => mergeInto(prev, dmUserId));
      } else if (channelId) {
        setChannelMessagesById((prev) => mergeInto(prev, channelId));
      } else {
        setGroupMessagesById((prev) => mergeInto(prev, roomId));
      }
    };

    // 1:1 DM games carry both participant ids; the bag is keyed by the other person.
    const routeGamePayload = ({ groupId, channelId, dmUserIds, message } = {}) => {
      if (Array.isArray(dmUserIds) && dmUserIds.length === 2) {
        const peer = dmUserIds.find((id) => id && id !== myIdRef.current);
        if (peer) upsertGameMessage(peer, message, { dmUserId: peer });
        return;
      }
      const roomId = channelId || groupId;
      upsertGameMessage(roomId, message, { channelId: channelId || null });
    };

    socket.on("game:message", routeGamePayload);
    socket.on("game:update", routeGamePayload);

    socket.on("game:notice", ({ text } = {}) => {
      if (!text || isNativeIOS()) return;
      toast(t(text), "info");
    });

    // replyTo: a story reaction folded into this DM (draft A "Mini hikâye", ×N; backend
    // lib/stories/dmCards.js). Only a story mark is taken, never any other reply_to.
    socket.on("dm:message:update", ({ msgId, convWith, deliveredAt, replyTo } = {}) => {
      if (!msgId || !convWith) return;
      const storyMark = replyTo && typeof replyTo === "object" && replyTo.story && typeof replyTo.story === "object" ? replyTo : null;
      setDmByUserId((prev) => {
        const cur = prev[convWith];
        if (!cur) return prev;
        return { ...prev, [convWith]: cur.map((m) => m.id === msgId ? { ...m, deliveredAt: deliveredAt ?? m.deliveredAt, ...(storyMark ? { replyTo: storyMark } : {}) } : m) };
      });
    });

    socket.on("reaction:update", ({ messageId, emoji, userId, username, conversationType, conversationId, removed } = {}) => {
      if (!messageId || !emoji || !userId) return;

      const patchList = (list) => {
        if (!Array.isArray(list)) return list;
        let changed = false;
        const next = list.map((m) => {
          if (m.id !== messageId) return m;
          changed = true;
          const reactions = Array.isArray(m.reactions) ? [...m.reactions] : [];
          if (removed) {
            return {
              ...m,
              reactions: reactions.filter((r) => !(r.emoji === emoji && r.userId === userId)),
            };
          }
          if (reactions.some((r) => r.emoji === emoji && r.userId === userId)) return m;
          return {
            ...m,
            reactions: [...reactions, { emoji, userId, username, messageId }],
          };
        });
        return changed ? next : list;
      };

      if (conversationType === "group" && conversationId) {
        setGroupMessagesById((prev) => {
          const cur = prev[conversationId];
          if (!cur) return prev;
          const next = patchList(cur);
          return next === cur ? prev : { ...prev, [conversationId]: next };
        });
        return;
      }

      if (conversationType === "server" && conversationId) {
        setChannelMessagesById((prev) => {
          const cur = prev[conversationId];
          if (!cur) return prev;
          const next = patchList(cur);
          return next === cur ? prev : { ...prev, [conversationId]: next };
        });
        return;
      }

      // DM: conversationId is "a::b", update the peer bucket
      const selfId = myIdRef.current;
      let peerId = null;
      if (typeof conversationId === "string" && conversationId.includes("::")) {
        peerId = conversationId.split("::").find((id) => id && id !== selfId) || null;
      } else if (conversationId && conversationId !== selfId) {
        peerId = conversationId;
      }

      setDmByUserId((prev) => {
        if (peerId && prev[peerId]) {
          const next = patchList(prev[peerId]);
          return next === prev[peerId] ? prev : { ...prev, [peerId]: next };
        }
        // Fallback: scan all DM threads for the message
        let any = false;
        const out = {};
        for (const [id, list] of Object.entries(prev)) {
          const next = patchList(list);
          out[id] = next;
          if (next !== list) any = true;
        }
        return any ? out : prev;
      });
    });

    const patchPinState = (messageId, pinnedAt, pinnedBy) => {
      const patchList = (list) => {
        if (!Array.isArray(list)) return list;
        let changed = false;
        const next = list.map((m) => {
          if (m.id !== messageId) return m;
          changed = true;
          return { ...m, pinnedAt: pinnedAt || null, pinnedBy: pinnedBy || null };
        });
        return changed ? next : list;
      };
      return patchList;
    };

    socket.on("dm:message:pinned", ({ messageId, pinnedAt, pinnedBy, toUserId } = {}) => {
      if (!messageId || !toUserId) return;
      const patchList = patchPinState(messageId, pinnedAt, pinnedBy);
      setDmByUserId((prev) => {
        const cur = prev[toUserId];
        if (!cur) return prev;
        const next = patchList(cur);
        return next === cur ? prev : { ...prev, [toUserId]: next };
      });
    });

    socket.on("dm:message:unpinned", ({ messageId, toUserId } = {}) => {
      if (!messageId || !toUserId) return;
      const patchList = patchPinState(messageId, null, null);
      setDmByUserId((prev) => {
        const cur = prev[toUserId];
        if (!cur) return prev;
        const next = patchList(cur);
        return next === cur ? prev : { ...prev, [toUserId]: next };
      });
    });

    socket.on("group:message:pinned", ({ messageId, groupId, pinnedAt, pinnedBy } = {}) => {
      if (!messageId || !groupId) return;
      const patchList = patchPinState(messageId, pinnedAt, pinnedBy);
      setGroupMessagesById((prev) => {
        const cur = prev[groupId];
        if (!cur) return prev;
        const next = patchList(cur);
        return next === cur ? prev : { ...prev, [groupId]: next };
      });
    });

    socket.on("group:message:unpinned", ({ messageId, groupId } = {}) => {
      if (!messageId || !groupId) return;
      const patchList = patchPinState(messageId, null, null);
      setGroupMessagesById((prev) => {
        const cur = prev[groupId];
        if (!cur) return prev;
        const next = patchList(cur);
        return next === cur ? prev : { ...prev, [groupId]: next };
      });
    });

    socket.on("shop:gift:received", (payload = {}) => {
      if (!payload?.item) return;
      setShopGift(payload);
      playUiSound("notification");
    });

    // Mağaza remake: sale / stock / storefront changes and gift take-backs reach an open shop live.
    socket.on("shop:catalog:changed", (payload = {}) => {
      try { window.dispatchEvent(new CustomEvent("descall:shop-catalog-changed", { detail: payload })); } catch { /* ignore */ }
    });
    socket.on("shop:inventory:changed", (payload = {}) => {
      try { window.dispatchEvent(new CustomEvent("descall:shop-inventory-changed", { detail: payload })); } catch { /* ignore */ }
    });
    // Passkeys added / removed / suspended on another device: Settings > Security reloads its list.
    socket.on("passkeys:changed", (payload = {}) => {
      try { window.dispatchEvent(new CustomEvent("descall:passkeys-changed", { detail: payload })); } catch { /* ignore */ }
    });
    // Market 2.0: daily storefront reset / refresh and received gifts reach an open shop live.
    socket.on("shop2:storefront", (payload = {}) => {
      try { window.dispatchEvent(new CustomEvent("descall:shop2-storefront", { detail: payload })); } catch { /* ignore */ }
    });
    socket.on("shop2:gift", (payload = {}) => {
      try { window.dispatchEvent(new CustomEvent("descall:shop2-gift", { detail: payload })); } catch { /* ignore */ }
      // A friend's gift arrived: tell the user wherever they are; the toast opens Hediyeler.
      if (payload?.kind === "received" && payload.gift) {
        const from = payload.gift.from;
        const name = from ? from.displayName || from.username || "" : "";
        toast(name ? t("shop2.gifts.notif", { name }) : t("shop2.gifts.notifAnon"), "success", {
          duration: 9000,
          actionLabel: t("shop2.gifts.openPackage"),
          onOpen: () => {
            requestShop2Focus({ kind: "tab", ref: "gifts" });
            navigate("/settings/shop");
          },
        });
        playUiSound("notification");
      }
    });
    // Night market reminder (10 min before opening); the in-app notification itself comes from the server.
    socket.on("shop2:night_reminder", (payload = {}) => {
      try { window.dispatchEvent(new CustomEvent("descall:shop2-night-reminder", { detail: payload })); } catch { /* ignore */ }
    });

    socket.on("platform:notice", (payload) => {
      applyPlatformNotice(payload || null);
    });

    socket.on("features:updated", (payload) => {
      applyPublicFeatures(payload);
      applyRemoteGlassFlag(remoteFlag(payload, "iosGlass"));
      applyRemoteGlassDesktopFlag(remoteFlag(payload, "desktopGlass"));
    });

    socket.on("admin:popup", (payload = {}) => {
      if (!payload?.id || !payload?.body) return;
      sendPopupReceipt(socket, payload, "delivered");
      setAdminPopupQueue((prev) => {
        if (prev.some((row) => row.id === payload.id)) return prev;
        return [...prev, payload].slice(-6);
      });
      playUiSound("notification");
    });

    // Canlı popup: an admin took it back (optional short correction) / closed on my other device.
    socket.on("admin:popup:recall", (payload = {}) => {
      setAdminPopupQueue((prev) =>
        applyPopupRecall(prev, payload, (p) => ({ id: `${p.id}:note`, kind: "correction", title: "", body: p.note, severity: "info", icon: "chat", requireAck: false, track: false }))
      );
    });
    socket.on("admin:popup:close", (payload = {}) => {
      setAdminPopupQueue((prev) => applyPopupClose(prev, payload));
    });

    socket.on("descoin:balance", ({ balance } = {}) => {
      if (typeof balance !== "number") return;
      setMe((prev) => (prev ? { ...prev, descoinBalance: balance } : prev));
    });

    // DM serisi (lib/dmStreakStore.js): views per friend, milestones, restores.
    attachDmStreakSocket(socket);
    void refreshDmStreaks({ force: true });
    // Günlük çark (lib/dailyWheelStore.js): status refresh on wheel:updated / reconnect.
    attachDailyWheelSocket(socket);
    // Arkadaşlık yıl dönümü (lib/friendAnniversaryStore.js): today's list + the 09:00 notice.
    attachAnniversarySocket(socket);
    void refreshAnniversaryToday({ force: true });
    // Chat mini games (lib/chatGames/store.js): live cards and chat list lines.
    bindChatGameSocket(socket);

    // Message DesCoin cap reached: one notice per window (backend lib/descoinMessageReward.js).
    socket.on("descoin:cap", ({ kind, scope, limit, resetAt } = {}) => {
      if (kind !== "message" || !["hour", "day", "global"].includes(scope)) return;
      const time = resetAt ? formatTime(resetAt, getRuntimeLocale()) : "";
      toast(tRuntime(`coinpop.cap.${scope}`, { n: Number(limit) || 0, time }), "info");
    });

    socket.on("descoin:gift", (payload = {}) => {
      if (!payload || typeof payload.amount !== "number") return;
      setDescoinGift(payload);
      playUiSound("notification");
    });

    socket.on("dm:unread:sync", ({ peerId, count } = {}) => {
      if (!peerId) return;
      // The server zeroes an open chat; while the window is hidden it stays unread here.
      if (count === 0 && pendingDmReadRef.current === peerId) return;
      setDmUnread((prev) => { const n = { ...prev }; if (count === 0) delete n[peerId]; else n[peerId] = count; return n; });
    });

    socket.on("dm:peer_read", ({ peerId, at } = {}) => {
      if (!peerId) return;
      setDmByUserId((prev) => {
        const cur = prev[peerId];
        if (!cur) return prev;
        const next = applyPeerRead(cur, myIdRef.current, at);
        return next === cur ? prev : { ...prev, [peerId]: next };
      });
    });

    socket.on("notification:new", ({ notification } = {}) => {
      if (!notification) return;
      setNotifications((prev) => [localizeDeep(notification), ...prev].slice(0, 100));
      // In-app stories: a reaction / a friend's new story (opt-in) shows as a card with an action
      // (a reply already arrives as a DM). Title / body come ready in the recipient's language.
      if (notification.type === "story_reaction" || notification.type === "story_new" || notification.type === "story_mention" || notification.type === "story_voice") {
        const isNew = notification.type === "story_new" || notification.type === "story_mention" || notification.type === "story_voice";
        toast(String(notification.title || ""), "info", {
          subtitle: notification.body ? String(notification.body) : undefined,
          actionLabel: isNew ? t("sto.see") : t("sto.notif.openChat"),
          onOpen: () => window.dispatchEvent(new CustomEvent("descall:notification-click", { detail: { ...notification, ...(notification.meta || {}), type: notification.type } })),
        });
      }
    });

    socket.on("notifications:sync", ({ notifications: list } = {}) => {
      if (Array.isArray(list)) setNotifications(localizeDeep(list));
    });

    socket.on("chat:error", (payload = {}) => {
      setFriendNotice(serverMessage(payload, "message") || t("Chat error."));
      setTimeout(() => setFriendNotice(""), 5000);
    });

    const unbindServerSocketHandlers = bindServerSocketHandlers(socket, {
      setChannelMessagesById,
      setFriendNotice,
      setMyServers,
      setActiveServer,
      setActiveChannel,
      activeViewRef,
      activeServerRef,
      activeChannelRef,
      myIdRef,
      bumpChannelUnreadRef,
      serverVoiceRef,
      toast,
      t,
      navigate,
      getServerNotificationLevel,
      playUiSound,
    });
    serverSocketUnbindRef.current = unbindServerSocketHandlers;

    socket.on("system:kick", (payload = {}) => {
      const ban = banStateFromKick(payload);
      if (ban) {
        setAuthError("");
        setBanState(ban);
      } else {
        const detail = [payload.message, payload.reason].filter((v, i, a) => v && a.indexOf(v) === i).join(", ");
        const prefix = t("Removed by moderator");
        setAuthError(detail ? `${prefix}: ${detail}` : prefix);
      }
      clearToken();
      clearUser();
      setMe(null);
      setActiveTimeout(null);
      socket.disconnect();
    });
    socket.on("system:timeout", (payload = {}) => {
      setActiveTimeout(payload?.timedOut ? payload : payload?.until ? { timedOut: true, ...payload } : null);
    });
    socket.on("system:timeout:cleared", () => setActiveTimeout(null));
    socket.on("system:maintenance", () => { clearToken(); clearUser(); setMe(null); socket.disconnect(); });

    socket.on("group:call:summary", ({ groupId, summary } = {}) => {
      if (!groupId || !summary) return;
      const item = {
        ...summary,
        id: summary.id || `call-summary-${Date.now()}`,
        timestamp: summary.endedAt ?? new Date().toISOString(),
        type: "call_summary",
      };
      setGroupMessagesById((prev) => {
        const cur = prev[groupId] ?? [];
        if (cur.some((m) => m.id === item.id)) return prev;
        return { ...prev, [groupId]: [...cur, item] };
      });
    });

    socket.connect();
  };

  // A ban opens the ban screen (reason, dates, appeal); anything else stays a one-line error.
  const showAuthFailure = (error) => {
    const ban = banStateFromError(error);
    if (ban) {
      setAuthError("");
      setBanState(ban);
      return;
    }
    setAuthError(formatBanAuthError(error));
  };

  const formatBanAuthError = (error) => {
    if (error?.code === "ACCOUNT_BANNED" || error?.ban) {
      const ban = error.ban || {};
      const parts = [t("You are banned")];
      if (ban.reason || ban.category) parts.push(ban.reason || ban.category);
      if (ban.message) parts.push(ban.message);
      if (ban.expiresAt) {
        try {
          parts.push(`${t("Until")}: ${formatDate(ban.expiresAt, locale, { dateStyle: "medium", timeStyle: "short" })}`);
        } catch {
          /* ignore */
        }
      } else {
        parts.push(t("Permanent"));
      }
      return parts.filter(Boolean).join(", ");
    }
    // Server messages are English; the catalogs translate the known ones (api.tr.js etc.).
    return error?.message ? t(error.message) : t("Something went wrong");
  };

  const handleLogin = async (payload) => {
    try {
      setAuthLoading(true);
      setAuthError("");
      await verifyBackendEndpoint();
      const data = await login(payload);
      // Temporary password from the Descall team: a new password first, no session yet.
      const forced = forcedChangeFrom(data);
      if (forced) {
        setForcedPw(forced);
        return { passwordChangeRequired: true };
      }
      // Accounts with 2FA enabled don't get a session token from /auth/login —
      // the server instead emails a one-time code and expects a follow-up
      // call to /auth/2fa/verify-login. Previously nothing surfaced this to
      // the UI: handleLogin just kept going and called setToken(undefined),
      // so the login screen looked like it silently did nothing.
      if (data.requires2fa) {
        return { requires2fa: true, pendingToken: data.pendingToken, emailHint: data.emailHint, method: data.method || "email", recoveryAvailable: Boolean(data.recoveryAvailable) };
      }
      transportFallbackStepRef.current = 0;
      notePasskeySuggestion("password");
      setToken(data.token);
      commitSessionUser(data.user);
      try {
        const { Funnel, identifyUser } = await import("./site/analytics");
        identifyUser(data.user);
        Funnel.loginComplete({ method: "password" });
      } catch {
        /* analytics optional */
      }
      return null;
    } catch (error) {
      showAuthFailure(error);
      throw error;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerify2fa = async (pendingToken, code) => {
    try {
      setAuthLoading(true);
      setAuthError("");
      const data = await verify2faLogin(pendingToken, code);
      transportFallbackStepRef.current = 0;
      notePasskeySuggestion("2fa");
      setToken(data.token);
      commitSessionUser(data.user);
      try {
        const { Funnel, identifyUser } = await import("./site/analytics");
        identifyUser(data.user);
        Funnel.loginComplete({ method: "2fa" });
      } catch {
        /* analytics optional */
      }
    } catch (error) {
      showAuthFailure(error);
      throw error;
    } finally {
      setAuthLoading(false);
    }
  };

  // After "Yeni şifreni belirle" (and its two-factor code, if any): the usual sign-in body.
  const handleForcedPasswordDone = async (data) => {
    if (!data?.token) return;
    setForcedPw(null);
    setAuthError("");
    transportFallbackStepRef.current = 0;
    setToken(data.token);
    commitSessionUser(data.user);
    try {
      const { Funnel, identifyUser } = await import("./site/analytics");
      identifyUser(data.user);
      Funnel.loginComplete({ method: "password" });
    } catch {
      /* analytics optional */
    }
  };

  // Passkey sign-in (components/passkeys/PasskeySignInButton.jsx, web autofill): the server
  // body is the same as POST /login; AuthView handles requires2fa itself.
  const handlePasskeyLogin = async (data) => {
    if (!data?.token) return;
    setAuthError("");
    transportFallbackStepRef.current = 0;
    setToken(data.token);
    commitSessionUser(data.user);
    try {
      const { Funnel, identifyUser } = await import("./site/analytics");
      identifyUser(data.user);
      Funnel.loginComplete({ method: "passkey" });
    } catch {
      /* analytics optional */
    }
  };

  const handleGoogleLogin = (credential, extra = {}) => handleSocialLogin("google", credential, extra);
  const handleAppleLogin = (apple, extra = {}) => handleSocialLogin("apple", apple, extra);

  const handleSocialLogin = async (method, credential, extra = {}) => {
    try {
      setAuthLoading(true);
      setAuthError("");
      await verifyBackendEndpoint();
      const { peekInviteRef, consumeInviteRef } = await import("./lib/referral");
      const invitedBy = extra?.invitedBy || peekInviteRef() || "";
      const socialLogin = method === "apple" ? loginWithApple : loginWithGoogle;
      const data = await socialLogin(credential, {
        invitedBy: invitedBy || undefined,
        termsAccepted: extra?.termsAccepted,
        birthDate: extra?.birthDate,
        username: extra?.username,
      });
      if (invitedBy) consumeInviteRef();
      // Existing account with two-factor (3.2.0): finish with a code, no session yet.
      if (data.requires2fa) {
        return { requires2fa: true, pendingToken: data.pendingToken, emailHint: data.emailHint, method: data.method || "email", recoveryAvailable: Boolean(data.recoveryAvailable) };
      }
      transportFallbackStepRef.current = 0;
      if (!data.isNewUser) notePasskeySuggestion(method);
      setToken(data.token);
      commitSessionUser(data.user);
      try {
        const { Funnel, identifyUser } = await import("./site/analytics");
        identifyUser(data.user);
        if (data.isNewUser) {
          try {
            sessionStorage.setItem("descall:justRegistered", "1");
          } catch {
            /* ignore */
          }
          markHeardAboutPending(data.user?.id);
          setHeardAboutAsk(true);
          Funnel.registerComplete({
            method,
            has_invite: Boolean(data.inviteLinked || invitedBy),
            invited_by: data.invitedBy || invitedBy || undefined,
          });
          if (data.inviteLinked || invitedBy) {
            Funnel.inviteRegisterComplete({
              invited_by: data.invitedBy || invitedBy,
              method,
            });
          }
        } else {
          Funnel.loginComplete({ method });
        }
      } catch {
        /* analytics optional */
      }
    } catch (error) {
      // New Apple / Google account: AuthView shows the Terms + date-of-birth step instead of an error.
      if (error?.code === "apple_signup_required" || error?.code === "apple_username_required" || error?.code === "google_signup_required" || (method === "apple" && error?.code === "username_taken")) throw error;
      showAuthFailure(error);
      throw error;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async (rawPayload) => {
    // Uyarlanan kart (growth 1B): beforeCommit(reg) runs once the account exists and before
    // the app opens (the passkey of a passwordless account, saving the new password).
    const { beforeCommit, ...payload } = rawPayload || {};
    try {
      setAuthLoading(true);
      setAuthError("");
      const { peekInviteRef, consumeInviteRef } = await import("./lib/referral");
      const invitedBy = payload?.invitedBy || peekInviteRef() || "";
      const reg = await register({
        ...payload,
        ...(invitedBy ? { invitedBy } : {}),
      });
      // Passwordless: no account may stay without its passkey (lib/passwordlessSignupFlow.js).
      let noWayIn = false;
      if (typeof beforeCommit === "function" && reg?.token) {
        setSignupStepOpen(true);
        setToken(reg.token);
        setAuthLoading(false);
        try {
          await beforeCommit(reg);
        } catch (stepError) {
          if (payload.passwordless) {
            const outcome = await settleAbandonedSignup(reg.token, { abandon: abandonPasswordlessSignup });
            if (outcome === "closed") {
              clearToken();
              throw passkeySignupCancelledError(stepError);
            }
            // "failed": it opens, and the "Passkey ekle" step asks for a way in first.
            noWayIn = outcome === "failed";
          }
          /* password sign-up: saving the password to the device is optional */
        }
        setAuthLoading(true);
      }
      if (invitedBy) consumeInviteRef();
      try {
        sessionStorage.setItem("descall:justRegistered", "1");
      } catch {
        /* ignore */
      }
      markHeardAboutPending(reg?.user?.id);
      setHeardAboutAsk(true);
      if (reg?.token && reg?.user) {
        transportFallbackStepRef.current = 0;
        setToken(reg.token);
        commitSessionUser(noWayIn ? { ...reg.user, needsSignInMethod: true } : reg.user);
        try {
          const { Funnel, identifyUser } = await import("./site/analytics");
          identifyUser(reg.user);
          Funnel.registerComplete({
            method: "password",
            has_invite: Boolean(reg?.inviteLinked || invitedBy),
            invited_by: reg?.invitedBy || invitedBy || undefined,
          });
          if (reg?.inviteLinked || invitedBy) {
            Funnel.inviteRegisterComplete({
              invited_by: reg?.invitedBy || invitedBy,
              method: "password",
            });
          }
        } catch {
          /* analytics optional */
        }
        return;
      }
      try {
        const { Funnel } = await import("./site/analytics");
        Funnel.registerComplete({
          method: "password",
          has_invite: Boolean(reg?.inviteLinked || invitedBy),
          invited_by: reg?.invitedBy || invitedBy || undefined,
        });
        if (reg?.inviteLinked || invitedBy) {
          Funnel.inviteRegisterComplete({
            invited_by: reg?.invitedBy || invitedBy,
            method: "password",
          });
        }
      } catch {
        /* analytics optional */
      }
      if (!payload.password) throw new Error("Registration succeeded but sign-in did not. Please log in.");
      await handleLogin({ username: payload.username, password: payload.password });
    } catch (error) {
      // The passwordless sign-up ended without an account: the card says so itself.
      if (error?.code === PASSKEY_SIGNUP_CANCELLED) throw error;
      // An access ban on the sign-up answers ACCESS_BANNED: the ban screen (with its
      // appeal form) instead of a one-line error, like sign-in.
      showAuthFailure(error);
      throw error;
    } finally {
      setSignupStepOpen(false);
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    chatCacheLiveRef.current = false;
    resetDmStreaks();
    resetDailyWheel();
    resetAnniversaries();
    resetStories();
    resetUnreadMarks();
    resetBirthdays();
    resetCloseFriends();
    _resetPokeState();
    // Bump epoch so any in-flight getMe/socket reconnect cannot restore the session.
    sessionEpochRef.current += 1;
    const epoch = sessionEpochRef.current;
    const token = getToken();
    // This device stops getting the account's notifications before the session ends
    // (lib/logoutPush.js): APNs alert / FCM, PushKit VoIP and web push are removed
    // with the session token still valid, then POST /auth/logout carries the same list
    // so the server drops them (and every row this session registered) itself.
    const nativePush = isNativePushPlatform();
    let markLogoutSent = () => {};
    const logoutSent = new Promise((resolve) => {
      markLogoutSent = resolve;
    });
    signOutDevicePush(token, {
      collect: async () => ({
        tokens: [nativePush ? getNativePushToken() : "", IOS_NATIVE ? getIosVoipToken() : ""],
        endpoints: nativePush ? [] : [await unsubscribeWebPushForLogout()],
      }),
      unregister: (auth) =>
        Promise.allSettled([
          IOS_NATIVE ? unregisterIosVoipToken(auth) : null,
          nativePush ? unregisterNativePushToken(auth) : null,
        ]),
      logout: (auth, body) => logoutRequest(auth, body),
      onSent: () => markLogoutSent(),
    }).finally(() => markLogoutSent());
    try {
      call.cleanup();
    } catch {
      /* ignore */
    }
    try {
      socketRef.current?.emit("dm:set_active", { withUserId: null });
      socketRef.current?.resumeWatchdog?.dispose();
      socketRef.current?.disconnect();
    } catch {
      /* ignore */
    }
    presenceBatchRef.current?.clear();
    socketRef.current = null;
    setSocketApi(null);
    import("./site/analytics")
      .then(({ resetAnalyticsUser }) => resetAnalyticsUser())
      .catch(() => {});
    clearToken();
    clearUser();
    // The sign-in page uses Descall's own look, not this account's shop theme or
    // accent; the cache drops them too so a cold start paints the same.
    try {
      applySignedOutAppearance({ forget: true });
    } catch {
      /* best effort */
    }
    const isElectronDesktop = isDesktopShell();
    // Web/PWA: hard-navigate so iOS Safari never lazy-loads marketing chunks
    // inside the authenticated App (that throws "Importing a module script failed").
    // Electron must NOT hard-navigate: file:// + location.replace("/") leaves
    // index.html and paints a blank white screen. Soft-clear like native.
    if (!Capacitor.isNativePlatform() && !isElectronDesktop) {
      const home = resolveInitialLocale() === "tr" ? "/tr" : "/";
      // Leave once the logout request (with this browser's push endpoint) is on the
      // wire: it is keepalive, so the navigation cannot cancel it. Bounded wait.
      const leave = () => {
        try {
          window.location.replace(home);
        } catch {
          window.location.href = home;
        }
      };
      Promise.race([logoutSent, new Promise((resolve) => setTimeout(resolve, 1500))]).then(leave, leave);
      return;
    }
    setMe(null);
    setSessionChecked(true);
    setActiveTimeout(null);
    setIsConnected(false); setOnlineUsers([]); setFriends([]); setFriendRequests([]); setOutgoingRequests([]); setMessageRequests([]);
    forgetBootHashes();
    friendsFromSocketRef.current = false;
    setFriendsLoaded(false);
    setGroupsLoaded(false);
    setServersLoaded(false);
    setServersLoadError(false);
    setDmByUserId({}); setDmUnread({}); setDmPrefs({}); setGroupUnread({}); setChannelUnread({}); setDmLastActivity({}); setGroupLastActivity({}); setDmPreviews({}); setGroupPreviews({}); setNotifications([]);
    setActiveDmUser(null); setActiveGroup(null); setActiveServer(null); setActiveChannel(null);
    setActiveView("chat");
    setAuthError(""); setTypingDmUser(null); setDmHasMore(true);
    setMyGroups([]);
    setMyServers([]);
    try {
      // Web "/" is the marketing site. Electron stays on the glass sign-in
      // sheet at this path (shouldEnableGlassDesktop ignores the marketing gate).
      if (location.pathname !== "/") navigate("/", { replace: true });
    } catch {
      /* ignore */
    }
    // Defensive: if something re-hydrated during the same tick, wipe again.
    if (sessionEpochRef.current === epoch) {
      clearToken();
      clearUser();
      setMe(null);
    }
  };

  const fetchFriends = useCallback(async ({ force = false } = {}) => {
    if (!getToken()) return;
    try {
      const [listRes, reqRes] = await Promise.all([
        getFriendsList(),
        getFriendRequestsList().catch(() => ({ requests: [] })),
      ]);
      const list = Array.isArray(listRes?.friends) ? listRes.friends : [];
      const requests = Array.isArray(reqRes?.requests) ? reqRes.requests : [];
      // Socket payload includes presence + DM previews, don't clobber it.
      if (!friendsFromSocketRef.current) {
        setFriends(list.map((u) => normalizeUser(u)));
        listCommitRef.current.friends = true;
        setFriendsLoaded(true);
      } else if (force) {
        // Pulled refresh: the database decides who is a friend (a socket
        // event may have been missed), live presence/previews are kept.
        setFriends((prev) => mergeRestFriends(prev, list.map((u) => normalizeUser(u))));
      }
      setFriendRequests(requests.map((u) => normalizeUser(u)));
    } catch (err) {
      console.error("[friends] REST bootstrap failed", err);
      // Don't mark loaded on auth failure, socket friend:list may still arrive.
      const msg = String(err?.message || "");
      const authFail = /authorization|token|401|unauthorized/i.test(msg);
      if (!friendsFromSocketRef.current && !authFail) {
        listCommitRef.current.friends = true;
        setFriendsLoaded(true);
      }
    }
  }, []);

  const fetchGroups = useCallback(async () => {
    if (!getToken()) return;
    if (groupsFlightRef.current) return groupsFlightRef.current;
    const run = (async () => {
    try {
      const raw = await getMyGroups();
      const groups = normalizeGroups(raw);
      listsLoadedAtRef.current.groups = Date.now();
      setMyGroups(groups);
      // Server unread counts (polish messaging-10): messages that came while I was away.
      setGroupUnread((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const g of groups) {
          if (!g?.id || typeof g.unreadCount !== "number") continue;
          const n = activeGroupRef.current?.id === g.id ? 0 : g.unreadCount;
          if ((next[g.id] || 0) === n) continue;
          changed = true;
          if (n > 0) next[g.id] = n;
          else delete next[g.id];
        }
        return changed ? next : prev;
      });
      setGroupPreviews((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const g of groups) {
          if (g?.id && g.lastMessage && g.lastMessage !== next[g.id]) {
            next[g.id] = g.lastMessage;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      setGroupLastActivity((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const g of groups) {
          if (!g?.id || !g.lastActivity) continue;
          const prevTs = next[g.id] ? new Date(next[g.id]).getTime() : 0;
          const nextTs = new Date(g.lastActivity).getTime();
          if (!prevTs || nextTs >= prevTs) {
            if (next[g.id] !== g.lastActivity) {
              next[g.id] = g.lastActivity;
              changed = true;
            }
          }
        }
        return changed ? next : prev;
      });
      const ids = groups.map((g) => g.id).filter(Boolean);
      const decision = nextGroupRejoin(ids, groupRejoinKeyRef.current);
      if (socketRef.current?.connected) {
        groupRejoinKeyRef.current = decision.key;
        if (decision.emit) socketRef.current.emit("groups:rejoin", ids);
      }
    } catch (err) {
      // Keep previous list, a transient API failure should not wipe the sidebar
      console.error("[groups] fetch failed", err);
    } finally {
      listCommitRef.current.groups = true;
      setGroupsLoaded(true);
    }
    })();
    groupsFlightRef.current = run;
    try {
      return await run;
    } finally {
      if (groupsFlightRef.current === run) groupsFlightRef.current = null;
    }
  }, []);
  fetchGroupsRef.current = fetchGroups;
  fetchServersRef.current = fetchServers;

  const refreshGroupMessages = useCallback((groupId, { showLoading = false } = {}) => {
    if (!groupId) return Promise.resolve();
    const cached = groupMessagesRef.current?.[groupId];
    const since = Array.isArray(cached) && cached.length ? newestCursor(cached) : null;
    if (showLoading && !cached?.length) setMessagesLoading(true);
    return getGroupMessages(groupId, since ? { since, limit: 50 } : { limit: 50 })
      .then(async (res) => {
        const msgs = Array.isArray(res?.messages) ? res.messages : Array.isArray(res) ? res : [];
        let normalized = msgs.map(normalizeGroupMessage).filter(Boolean);
        if (!res?.reactionsIncluded) {
          const rx = await fetchConversationReactions("group", groupId);
          normalized = mergeReactionsIntoMessages(normalized, rx);
        }
        const incremental = Boolean(res?.incremental && since);
        setGroupMessagesById((prev) => ({
          ...prev,
          [groupId]: reconcileHistoryWindow(prev[groupId] || [], normalized, { incremental }),
        }));
        const last = normalized[normalized.length - 1];
        const preview = formatGroupPreviewFromMsg(last, t, myIdRef.current);
        if (preview) setGroupPreviews((prev) => ({ ...prev, [groupId]: preview }));
        if (last?.timestamp) {
          setGroupLastActivity((prev) => ({ ...prev, [groupId]: last.timestamp }));
        }
      })
      .catch((err) => console.error("[App] fetch group messages error:", err))
      .finally(() => {
        if (activeGroupRef.current?.id === groupId) setMessagesLoading(false);
      });
  }, [t]);
  refreshGroupRestRef.current = refreshGroupMessages;

  // Resolves when the server has answered (REST lists + the socket
  // friend:list round trip, capped), so pull-to-refresh can hold its spinner.
  // `force`: a pulled refresh, REST friend membership overrides socket state.
  const handleRefresh = useCallback((opts) => {
    const force = opts?.force === true;
    const s = socketRef.current;

    // Always refresh durable lists over REST, works even if socket is down.
    const work = [fetchGroups(), fetchFriends({ force }), fetchServers(), fetchDmPreviews()];

    const dmPeer = activeDmRef.current;
    if (dmPeer?.id) {
      loadDmMessagesRest(dmPeer.id);
    }

    if (!s?.connected) return Promise.allSettled(work);

    // Friends & global state (socket, presence + DM previews)
    work.push(
      new Promise((resolve) => {
        let timer = 0;
        const done = () => {
          clearTimeout(timer);
          s.off("friend:list", done);
          resolve();
        };
        timer = setTimeout(done, 4000);
        s.once("friend:list", done);
      }),
    );
    s.emit("friend:list");
    s.emit("sync:state");

    // Active DM
    if (dmPeer) {
      s.emit("dm:unread:sync");
    }

    // Active group messages
    const grp = activeGroupRef.current;
    if (grp?.id) {
      s.emit("group:join", grp.id);
      refreshGroupMessages(grp.id);
    }
    return Promise.allSettled(work);
  }, [fetchGroups, fetchFriends, fetchServers, fetchDmPreviews, loadDmMessagesRest, refreshGroupMessages]);

  // Prefer socket live updates. Catch up on reconnect/focus.
  // Conservative REST fallback only when the socket is down (no 30s full refresh).
  useEffect(() => {
    const onReconnect = () => handleRefresh();
    const onFocusOrVisible = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      const sock = socketRef.current;
      if (!sock?.connected) {
        // connect() is a no-op while a reconnect backoff timer is pending;
        // the watchdog reconnects immediately instead.
        try {
          if (!sock?.resumeWatchdog?.ensureFresh("focus")) sock?.connect?.();
        } catch { /* ignore */ }
        handleRefresh();
        return;
      }
      try { sock.emit("sync:state"); } catch { /* ignore */ }
    };
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (socketRef.current?.connected) return;
      handleRefresh();
    }, 120000);
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    const sock = socketRef.current;
    sock?.io?.on?.("reconnect", onReconnect);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
      sock?.io?.off?.("reconnect", onReconnect);
    };
  }, [handleRefresh]);

  // Fetch group messages when activeGroup changes. Cached rows paint first.
  useEffect(() => {
    if (!activeGroup?.id) return;
    const cached = groupMessagesRef.current?.[activeGroup.id];
    if (!cached?.length) setMessagesLoading(true);
    else setMessagesLoading(false);
    refreshGroupMessages(activeGroup.id);
  }, [activeGroup?.id, refreshGroupMessages]);

  // Live structure/member events for the open server.
  useEffect(() => {
    if (activeView !== "servers" || !activeServer?.id) return undefined;
    const serverId = activeServer.id;
    socketRef.current?.emit("server:subscribe", { serverId });
    return () => {
      socketRef.current?.emit("server:unsubscribe", { serverId });
    };
  }, [activeView, activeServer?.id]);

  // Stay joined to every text channel in the open server so unread can bump
  // without a DB unread sync. Leave rooms when leaving the server shell.
  useEffect(() => {
    if (activeView !== "servers" || !activeServer?.id) return undefined;
    const textIds = (activeServer.channels || [])
      .filter((c) => isTextLikeChannel(c) && c.id)
      .map((c) => c.id);
    if (textIds.length) {
      socketRef.current?.emit("server:channels:rejoin", textIds);
    }
    return () => {
      for (const id of textIds) {
        socketRef.current?.emit("server:channel:leave", id);
      }
    };
  }, [
    activeView,
    activeServer?.id,
    // Rejoin when channel set changes (create/delete)
    (activeServer?.channels || [])
      .filter((c) => isTextLikeChannel(c))
      .map((c) => c.id)
      .join(","),
  ]);

  // Fetch messages for the active text channel (room join handled above).
  // Older responses must not clear loading or fill a channel the user left.
  useEffect(() => {
    if (activeView !== "servers" || !activeServer?.id || !activeChannel?.id) return undefined;
    if (!isTextLikeChannel(activeChannel)) {
      setMessagesLoading(false);
      return undefined;
    }
    const channelId = activeChannel.id;
    const serverId = activeServer.id;
    const cachedChannel = channelMessagesRef.current?.[channelId];
    if (cachedChannel?.length) setMessagesLoading(false);
    const token = ++channelHistoryEpochRef.current;
    let cancelled = false;
    const still = () =>
      !cancelled &&
      canCommitChannelPayload({
        token,
        epoch: channelHistoryEpochRef.current,
        requestedChannelId: channelId,
        activeChannelId: activeChannelRef.current?.id,
      });
    if (!cachedChannel?.length) setMessagesLoading(true);
    const since = cachedChannel?.length ? newestCursor(cachedChannel) : null;
    getChannelMessages(serverId, channelId, since ? { since, limit: 50 } : { limit: 50 })
      .then((res) => {
        if (!still()) return;
        const msgs = Array.isArray(res?.messages) ? res.messages : [];
        const normalized = msgs.map(normalizeGroupMessage).filter(Boolean);
        const incremental = Boolean(res?.incremental && since);
        setChannelMessagesById((prev) => ({
          ...prev,
          [channelId]: reconcileHistoryWindow(prev[channelId] || [], normalized, { incremental }),
        }));
      })
      .catch((err) => {
        if (!still()) return;
        console.error("[App] fetch channel messages error:", err);
      })
      .finally(() => {
        if (!still()) return;
        setMessagesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeView, activeServer?.id, activeChannel?.id, activeChannel?.type]);

  // "Okunmadı olarak işaretle" (draft A "Çizgi taşınır", lib/unreadMarksStore.js).
  // The open chat as a mark target, and its mark while it has one.
  const activeMarkTarget = useMemo(() => {
    if (activeDmUser?.id) return { kind: "dm", id: String(activeDmUser.id) };
    if (activeGroup?.id) return { kind: "group", id: String(activeGroup.id) };
    if (activeView === "servers" && activeChannel?.id && activeServer?.id && isTextLikeChannel(activeChannel)) {
      return { kind: "channel", id: String(activeChannel.id), serverId: String(activeServer.id) };
    }
    return null;
  }, [activeDmUser?.id, activeGroup?.id, activeView, activeChannel?.id, activeChannel?.type, activeServer?.id]);
  const activeMarkKey = activeMarkTarget ? unreadMarkKey(activeMarkTarget.kind, activeMarkTarget.id) : null;
  const activeMark = activeMarkKey ? unreadMarks[activeMarkKey] || null : null;
  const activeMarkTargetRef = useRef(null);
  activeMarkTargetRef.current = activeMarkTarget;
  // Entering a marked chat reads it the normal way: the line stays above the marked
  // message for this visit and the mark goes (on every device). A mark made while the
  // chat is open stays until the chat is left and entered again, or "Okundu işaretle".
  const enteredMarkKeyRef = useRef(null);
  useEffect(() => {
    if (enteredMarkKeyRef.current === activeMarkKey) return;
    enteredMarkKeyRef.current = activeMarkKey;
    if (!activeMarkKey) return;
    const m = getUnreadMark(activeMarkKey);
    if (!m) return;
    setUnreadMarker((prev) => ({
      key: activeMarkKey,
      count: Math.max(m.count || 1, prev?.key === activeMarkKey ? prev.count || 0 : 0),
      fromId: m.fromId,
      fromAt: m.fromAt,
    }));
    void clearUnreadMark({ kind: m.kind, id: m.id, serverId: m.serverId });
  }, [activeMarkKey]);
  // The open marked chat's badge follows its loaded messages.
  const activeMarkMessages = !activeMarkTarget
    ? null
    : activeMarkTarget.kind === "dm"
      ? dmByUserId[activeMarkTarget.id]
      : activeMarkTarget.kind === "group"
        ? groupMessagesById[activeMarkTarget.id]
        : channelMessagesById[activeMarkTarget.id];
  useEffect(() => {
    if (!activeMarkKey || !activeMark || !Array.isArray(activeMarkMessages)) return;
    syncUnreadMarkLoaded(activeMarkKey, activeMarkMessages, myIdRef.current);
  }, [activeMarkKey, activeMark?.fromId, activeMarkMessages]);
  const markMsgsRef = useRef({});
  markMsgsRef.current = { dm: dmByUserId, group: groupMessagesById, channel: channelMessagesById };
  /** Mark a chat unread from `message` (null = the whole chat). Phones get the draft's banner. */
  const markChatUnread = useCallback(async (target, message = null) => {
    if (!target) return { ok: false };
    const messages = markMsgsRef.current[target.kind]?.[target.id];
    const res = await markUnreadStore(target, { message, messages, myId: myIdRef.current });
    if (!res.ok) {
      if (res.code !== "not_ready") { hapticError(); toast(t("mku.failed"), "error"); }
      return res;
    }
    hapticSuccess();
    if (appIsMobile) {
      toast(t("mku.doneTitle"), "info", {
        subtitle: t("mku.doneSub"),
        icon: MarkUnreadToastIcon,
        className: "mku-toast",
        actionLabel: t("mku.undo"),
        action: "undo",
        testId: "mku-toast",
        onOpen: () => { void restoreUnreadMark(target, res.prev); },
      });
    }
    return res;
  }, [appIsMobile, t, toast]);
  const markActiveMessageUnread = useCallback((message) => {
    void markChatUnread(activeMarkTargetRef.current, message);
  }, [markChatUnread]);
  const markActiveChatRead = useCallback(() => {
    const target = activeMarkTargetRef.current;
    if (target) void clearUnreadMark(target);
    setUnreadMarker(null);
  }, []);
  // List rows (DM / group / channel): mark the whole chat, or read a marked one.
  useEffect(() => {
    const onMark = (e) => {
      const d = e?.detail || {};
      if (!d.kind || !d.id) return;
      const target = { kind: d.kind, id: String(d.id), serverId: d.serverId ? String(d.serverId) : null };
      if (d.read) {
        void clearUnreadMark(target);
        if (activeMarkTargetRef.current && unreadMarkKey(target.kind, target.id) === unreadMarkKey(activeMarkTargetRef.current.kind, activeMarkTargetRef.current.id)) setUnreadMarker(null);
        if (target.kind === "group") setGroupUnread((u) => { if (!u[target.id]) return u; const n = { ...u }; delete n[target.id]; return n; });
        if (target.kind === "channel") window.dispatchEvent(new CustomEvent("descall:server-mark-read", { detail: { channelIds: [target.id] } }));
        return;
      }
      void markChatUnread(target, null);
    };
    window.addEventListener("descall:mark-unread", onMark);
    return () => window.removeEventListener("descall:mark-unread", onMark);
  }, [markChatUnread]);

  // A5: "Okundu olarak işaretle" from the server/folder long-press menus.
  useEffect(() => {
    const onMarkRead = (e) => {
      const ids = (e?.detail?.channelIds || []).map(String);
      if (!ids.length) return;
      setChannelUnread((prev) => {
        if (!ids.some((id) => prev[id])) return prev;
        const next = { ...prev };
        for (const id of ids) delete next[id];
        return next;
      });
    };
    window.addEventListener("descall:server-mark-read", onMarkRead);
    return () => window.removeEventListener("descall:server-mark-read", onMarkRead);
  }, []);

  // Clear unread when opening a channel + persist read state
  useEffect(() => {
    if (!activeChannel?.id || !isTextLikeChannel(activeChannel) || !activeServer?.id) return;
    setChannelUnread((prev) => {
      if (!prev[activeChannel.id]) return prev;
      const next = { ...prev };
      delete next[activeChannel.id];
      return next;
    });
    const msgs = channelMessagesById[activeChannel.id];
    let lastMsg = null;
    if (Array.isArray(msgs)) {
      for (let i = msgs.length - 1; i >= 0; i -= 1) {
        if (msgs[i]?.id && !isOptimistic(msgs[i])) {
          lastMsg = msgs[i];
          break;
        }
      }
    }
    markChannelRead(activeServer.id, activeChannel.id, {
      lastReadMessageId: lastMsg?.id || null,
    }).catch((err) => console.warn("[App] mark channel read failed:", err?.message || err));
  }, [activeChannel?.id, activeChannel?.type, activeServer?.id, channelMessagesById]);

  // Sync the "ongoing call" banner for whichever group is currently open.
  // The live push (group:call:banner-update) only reaches clients that were
  // already connected and viewing that group when it fired, this catches
  // everyone else (just opened the group, reconnected, missed the push).
  useEffect(() => {
    groupCall.setViewingGroupId(activeGroup?.id || null);
  }, [activeGroup?.id, groupCall.setViewingGroupId]);

  useEffect(() => {
    if (activeView === "servers" && activeServer?.id) {
      serverVoice.subscribeServer?.(activeServer.id);
    }
  }, [activeView, activeServer?.id, serverVoice.subscribeServer]);

  useEffect(() => {
    if (
      activeView === "servers" &&
      (activeChannel?.type === "voice" || activeChannel?.type === "stage") &&
      activeChannel?.id
    ) {
      serverVoice.checkChannel?.(activeChannel.id);
    }
  }, [activeView, activeChannel?.id, activeChannel?.type, serverVoice.checkChannel]);

  useEffect(() => {
    if (!me?.id) {
      chatCacheLiveRef.current = false;
      listCommitRef.current = { friends: false, groups: false, servers: false };
      return undefined;
    }
    let cancelled = false;
    const userId = String(me.id);
    const applySnap = (snap) => {
      if (cancelled || !snap || snap.userId !== userId) return;
      const committed = listCommitRef.current;
      if (!committed.servers && Array.isArray(snap.servers) && snap.servers.length) {
        setMyServers((prev) => (prev.length ? prev : snap.servers));
        setOwnedServerCount((n) => n || snap.ownedCount || 0);
        setMaxOwnedServers((n) => n || snap.maxOwned || 10);
        setServersLoaded(true);
      }
      if (!committed.groups && Array.isArray(snap.groups) && snap.groups.length) {
        setMyGroups((prev) => (prev.length ? prev : snap.groups));
        setGroupPreviews((prev) => ({ ...(snap.groupPreviews || {}), ...prev }));
        setGroupLastActivity((prev) => ({ ...(snap.groupLastActivity || {}), ...prev }));
        setGroupsLoaded(true);
      }
      if (!committed.friends && Array.isArray(snap.friends) && snap.friends.length && !friendsFromSocketRef.current) {
        setFriends((prev) => (prev.length ? prev : snap.friends.map((user) => normalizeUser(user))));
        setFriendsLoaded(true);
      }
      setDmPreviews((prev) => ({ ...(snap.dmPreviews || {}), ...prev }));
      setDmLastActivity((prev) => ({ ...(snap.dmLastActivity || {}), ...prev }));
      setDmUnread((prev) => ({ ...(snap.dmUnread || {}), ...prev }));
      setGroupUnread((prev) => ({ ...(snap.groupUnread || {}), ...prev }));
      setChannelUnread((prev) => ({ ...(snap.channelUnread || {}), ...prev }));
      const dm = snap.messages?.dm || {};
      const groups = snap.messages?.group || {};
      const channels = snap.messages?.channel || {};
      setDmByUserId((prev) => ({ ...dm, ...prev }));
      setGroupMessagesById((prev) => ({ ...groups, ...prev }));
      setChannelMessagesById((prev) => ({ ...channels, ...prev }));
      const openDm = activeDmRef.current?.id;
      if (openDm && dm[openDm]?.length) setMessagesLoading(false);
      const openGroup = activeGroupRef.current?.id;
      if (openGroup && groups[openGroup]?.length) setMessagesLoading(false);
    };
    const memorySnap = peekChatCache(userId);
    if (memorySnap) applySnap(memorySnap);
    hydrateChatCache(userId).then((snap) => {
      applySnap(snap);
      if (cancelled) return;
      chatCacheLiveRef.current = true;
      // The persist effect bails until this flips. Bump state so the lists
      // already on screen are written even when IndexedDB had nothing.
      setChatCacheEpoch((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [me?.id]);

  useEffect(() => {
    if (!me?.id || !chatCacheLiveRef.current) return undefined;
    schedulePersistChatCache(me.id, {
      servers: myServers,
      ownedCount: ownedServerCount,
      maxOwned: maxOwnedServers,
      groups: myGroups,
      friends,
      friendRequests,
      dmPreviews,
      dmLastActivity,
      groupPreviews,
      groupLastActivity,
      dmUnread,
      groupUnread,
      channelUnread,
      dmByUserId,
      groupMessagesById,
      channelMessagesById,
    });
    return undefined;
  }, [
    me?.id,
    myServers,
    ownedServerCount,
    maxOwnedServers,
    myGroups,
    friends,
    friendRequests,
    dmPreviews,
    dmLastActivity,
    groupPreviews,
    groupLastActivity,
    dmUnread,
    groupUnread,
    channelUnread,
    dmByUserId,
    groupMessagesById,
    channelMessagesById,
    chatCacheEpoch,
  ]);

  useEffect(() => {
    // Wait for session validation so we never fire authed REST calls with a
    // stale cached user and a missing/expired token (common on descall.com
    // after an old tab, while descall.vercel.app still had a fresh login).
    // Native app cold start: the token + cached user live in the app's own
    // storage, so load the lists in parallel with getMe instead of after it
    // (saves a full API round trip before the chat list leaves its skeleton).
    // A bad token just 401s these calls; getMe then signs the user out.
    if (!me?.id) {
      earlyListsFetchRef.current = null;
      return;
    }
    const earlyNative = !sessionChecked && isCapacitorNativeShell();
    if ((!sessionChecked && !earlyNative) || !getToken()) return;
    if (earlyNative) {
      earlyListsFetchRef.current = String(me.id);
    } else if (earlyListsFetchRef.current) {
      const alreadyFetched = earlyListsFetchRef.current === String(me.id);
      earlyListsFetchRef.current = null;
      if (alreadyFetched) return;
    }
    friendsFromSocketRef.current = false;
    fetchGroups();
    fetchFriends();
    fetchServers();
    fetchDmPreviews();
  }, [sessionChecked, me?.id, fetchGroups, fetchFriends, fetchServers, fetchDmPreviews]);

  // URL is authoritative for an existing browser entry. Only friends and
  // current group members can resolve a conversation route; invalid targets
  // fall back to their safe list view without ever loading private history.
  useEffect(() => {
    if (!me?.id || !sessionChecked) return;

    // Fresh signups land on Friends with invite CTA, better than an empty DM list.
    // Skip when a group invite deep-link is pending.
    try {
      const justRegistered = sessionStorage.getItem("descall:justRegistered") === "1";
      const pendingGroupInvite =
        Boolean(inviteCode) ||
        Boolean(peekPendingLanding("group")) ||
        Boolean(serverInviteCode) ||
        Boolean(voiceLinkCode) ||
        Boolean(peekPendingLanding("voice")) ||
        Boolean(serverVanitySlug) ||
        Boolean(peekPendingLanding("vanity")) ||
        Boolean(peekPendingServerInvite());
      if (justRegistered && !pendingGroupInvite) {
        sessionStorage.removeItem("descall:justRegistered");
        navigate("/friends", { replace: true });
        setActiveView("friends");
        return;
      }
    } catch {
      /* ignore */
    }

    if (requestedRoute.whatsNew) {
      // 3.0.1 deep link target (in-app event): show the 3.0 notes over home.
      openWhatsNew();
      navigate("/direct", { replace: true });
      return;
    }

    if (requestedRoute.unknown) {
      navigate("/direct", { replace: true });
      return;
    }

    // Settings opens OVER the current screen: keep the server / group / DM that was open
    // underneath. /settings used to read as the chat view, so opening User Settings from a
    // server channel cleared the server and closing Settings landed on the chats list.
    if (requestedRoute.settingsTab) {
      setUserPanelOpen(true);
      return;
    }

    if (requestedRoute.view === "store" && !deskNavOn) {
      navigate("/settings/shop", { replace: true });
      return;
    }
    // Davet merdiveni is a page only in the new desktop navigation; every other layout opens
    // it over the friends screen (InviteCenterHost: window on desktop, full page on phones).
    if (requestedRoute.view === "invite" && !deskNavOn) {
      navigate("/friends", { replace: true });
      openInviteLadder();
      return;
    }

    setActiveView(requestedRoute.view);
    setUserPanelOpen(false);

    if (requestedRoute.view === "chat") {
      setActiveGroup(null);
      setActiveServer(null);
      if (!requestedRoute.username) {
        setActiveDmUser(null);
        return;
      }
      if (!friendsLoaded) return;
      const friend = friends.find(
        (item) => item?.username?.toLowerCase() === requestedRoute.username.toLowerCase()
      );
      if (!friend) {
        setActiveDmUser(null);
        navigate("/direct", { replace: true });
        return;
      }
      if (activeDmRef.current?.id !== friend.id) handleOpenDm(friend);
      return;
    }

    if (requestedRoute.view === "groups") {
      setActiveDmUser(null);
      setActiveServer(null);
      if (!requestedRoute.groupId) {
        setActiveGroup(null);
        return;
      }
      if (!groupsLoaded) return;
      const group = myGroups.find((item) => item?.id === requestedRoute.groupId);
      if (!group) {
        setActiveGroup(null);
        navigate("/groups", { replace: true });
        return;
      }
      if (activeGroupRef.current?.id !== group.id) {
        setActiveGroup(group);
        socketRef.current?.emit("group:join", group.id);
      }
      return;
    }

    if (requestedRoute.view === "servers") {
      // The invite landing owns /servers/join/:code (it joins, then navigates to the
      // server). This effect can still run with that path after the join navigated away
      // (the new location is committed in a transition), so it must not touch the
      // selection or redirect here.
      if (requestedRoute.serverInvite != null) return;
      setActiveDmUser(null);
      setActiveGroup(null);
      if (!requestedRoute.serverId) {
        setActiveServer(null);
        setActiveChannel(null);
        return;
      }
      if (!serversLoaded) return;
      const server = myServers.find((item) => item?.id === requestedRoute.serverId);
      if (!server) {
        setActiveServer(null);
        setActiveChannel(null);
        navigate("/servers", { replace: true });
        return;
      }
      if (activeServer?.id !== server.id) {
        setActiveServer(server);
      }
      // Always re-fetch so VIEW_CHANNEL filtering is current. Do not open a
      // channel from the thin list payload, that can briefly show a private channel.
      // Only the latest selection may commit; a slower response for A must not
      // replace the channel the user already moved to.
      const token = ++serverDetailEpochRef.current;
      const routeServerId = requestedRoute.serverId;
      const routeChannelId = requestedRoute.channelId || null;
      let cancelled = false;
      const still = () =>
        !cancelled &&
        canCommitServerDetail({
          token,
          epoch: serverDetailEpochRef.current,
          expected: { serverId: routeServerId, channelId: routeChannelId },
          live: {
            view: requestedRouteRef.current?.view,
            serverId: requestedRouteRef.current?.serverId,
            channelId: requestedRouteRef.current?.channelId || null,
          },
        });
      getServer(server.id)
        .then((data) => {
          if (!still()) return;
          if (!data?.server || String(data.server.id) !== String(routeServerId)) return;
          const fresh = data.server;
          // Keep the old objects when nothing changed: activeServer and
          // myServers are deps of this effect, so a new object every time
          // re-ran it and re-fetched this server in an endless loop.
          setActiveServer((prev) =>
            !prev || String(prev.id) !== String(fresh.id)
              ? prev
              : mergeServerDetail(prev, fresh)
          );
          setMyServers((prev) => {
            let changed = false;
            const next = prev.map((s) => {
              if (String(s.id) !== String(fresh.id)) return s;
              const merged = mergeServerDetail(s, fresh);
              if (merged !== s) changed = true;
              return merged;
            });
            return changed ? next : prev;
          });
          if (routeChannelId) {
            const channel = (fresh.channels || []).find(
              (c) => c.id === routeChannelId && c.type !== "category"
            );
            if (!channel) {
              setActiveChannel(null);
              navigate(serverPath(server), { replace: true });
              return;
            }
            setActiveChannel((prev) => (prev?.id === channel.id ? prev : channel));
          } else {
            setActiveChannel(null);
          }
        })
        .catch((err) => {
          if (!still()) return;
          console.error("[App] fetch server error:", err);
        });
      if (!routeChannelId) {
        setActiveChannel((prev) => (prev ? null : prev));
      }
      return () => {
        cancelled = true;
      };
    }

    setActiveDmUser(null);
    setActiveGroup(null);
    setActiveServer(null);
    setActiveChannel(null);
  }, [
    activeChannel,
    activeServer,
    deskNavOn,
    friends,
    friendsLoaded,
    groupsLoaded,
    inviteCode,
    location.pathname,
    me?.id,
    myGroups,
    myServers,
    navigate,
    publicFeatures,
    requestedRoute,
    serversLoaded,
    sessionChecked,
  ]);

  const persistDmPref = useCallback(async (peerId, patch) => {
    setDmPrefs((prev) =>
      mergePrefIntoMap(prev, applyLocalPrefPatch(prev[peerId], { ...patch, peerId })),
    );
    try {
      const data = await patchDmPref(peerId, patch);
      if (data?.pref) setDmPrefs((prev) => mergePrefIntoMap(prev, data.pref));
      return data?.pref;
    } catch (err) {
      try {
        const fresh = await getDmPrefs();
        setDmPrefs((prev) => reconcileDmPrefs(prev, prefsMapFromList(fresh?.prefs)));
      } catch { /* keep optimistic */ }
      throw err;
    }
  }, []);

  const revealDmPref = useCallback((peerId) => {
    if (!peerId) return;
    const cur = dmPrefsRef.current[peerId];
    if (!cur?.hidden && !cur?.markedUnread) return;
    persistDmPref(peerId, { hidden: false, markedUnread: false }).catch(() => {});
  }, [persistDmPref]);

  const handleDmPrefAction = useCallback(async (dm, action) => {
    if (!dm?.id) return;
    if (action === "pin") {
      hapticImpactMedium();
      await persistDmPref(dm.id, { pinned: !dm.pinned });
      return;
    }
    if (action === "mute") {
      await persistDmPref(dm.id, { muted: !dm.muted });
      return;
    }
    if (action === "unread") {
      const unread = dm.unreadCount || 0;
      const markTarget = { kind: "dm", id: String(dm.id) };
      // Draft A: a marked chat reads again; an unread one is marked through the marks API
      // (badge 1, line above the newest message, the open chat stays open).
      if (getUnreadMark(unreadMarkKey("dm", dm.id))) {
        void clearUnreadMark(markTarget);
        if (activeDmRef.current?.id === dm.id) setUnreadMarker(null);
        if (!(dmUnread[dm.id] > 0) && !dmPrefsRef.current[dm.id]?.markedUnread) return;
      }
      if (unread <= 0 && unreadMarksReady()) {
        const res = await markChatUnread(markTarget, null);
        if (res.ok || res.code !== "not_ready") return;
      }
      if (unread > 0) {
        setDmUnread((u) => {
          const n = { ...u };
          delete n[dm.id];
          return n;
        });
        socketRef.current?.emit("dm:mark_read", { withUserId: dm.id });
        await persistDmPref(dm.id, { markedUnread: false });
      } else {
        setDmUnread((u) => ({ ...u, [dm.id]: 1 }));
        socketRef.current?.emit("dm:mark_unread", { withUserId: dm.id });
        await persistDmPref(dm.id, { markedUnread: true });
        if (activeDmRef.current?.id === dm.id) {
          setActiveDmUser(null);
          setUnreadMarker(null);
          socketRef.current?.emit("dm:set_active", { withUserId: null });
        }
      }
      return;
    }
    if (action === "close") {
      await persistDmPref(dm.id, { hidden: true });
      if (activeDmRef.current?.id === dm.id) {
        setActiveDmUser(null);
        setUnreadMarker(null);
        setMessagesLoading(false);
        socketRef.current?.emit("dm:set_active", { withUserId: null });
        if (location.pathname.startsWith("/direct/")) navigate("/direct");
      }
    }
  }, [persistDmPref, location.pathname, navigate, markChatUnread, dmUnread]);

  const handleOpenDm = (friend) => {
    if (!friend || !friend.id) {
      // Close DM (null friend)
      setActiveDmUser(null);
      setUnreadMarker(null);
      setMessagesLoading(false);
      socketRef.current?.emit("dm:set_active", { withUserId: null });
      return;
    }
    const nextPath = directPath(friend);
    if (location.pathname !== nextPath) navigate(nextPath);
    revealDmPref(friend.id);
    const unread = dmUnread[friend.id] || 0;
    setUnreadMarker(unread > 0 ? { key: `dm:${friend.id}`, count: unread } : null);
    setActiveGroup(null);
    setActiveDmUser(friend);
    if (!dmByUserId[friend.id]) setMessagesLoading(true);
    setDmUnread((u) => { const n = { ...u }; delete n[friend.id]; return n; });
    socketRef.current?.emit("dm:mark_read", { withUserId: friend.id });
    socketRef.current?.emit("dm:set_active", { withUserId: friend.id });
  };

  // 3.0.0 (C3): call notification body taps (lib/callTap.js).
  const [callTapCard, setCallTapCard] = useState(null);
  const pendingCallTapRef = useRef(null); // { peerId, callUuid, callType, timer }
  const clearPendingCallTap = useCallback(() => {
    const p = pendingCallTapRef.current;
    if (p?.timer) clearTimeout(p.timer);
    pendingCallTapRef.current = null;
  }, []);
  const applyCallTapRef = useRef(null);
  // A5 (#31): who is in the call, since when, and the mic default for the presets.
  const groupJoinCard = (r) => {
    const gc = groupCallRef.current;
    const live = [gc?.incomingCall, gc?.activeCallBanner].find((x) => x && String(x.groupId) === String(r.groupId)) || null;
    const banner = gc?.activeCallBanner && String(gc.activeCallBanner.groupId) === String(r.groupId) ? gc.activeCallBanner : null;
    const group = myGroups.find((g) => String(g.id) === String(r.groupId)) || null;
    const people = [...(group?.members || []), ...friendsRef.current];
    const ids = (banner?.participants || (live?.fromUser?.id ? [live.fromUser.id] : [])).filter((id) => String(id) !== String(me?.id));
    const participants = ids.map((id) => people.find((u) => String(u?.id) === String(id)) || (String(live?.fromUser?.id) === String(id) ? live.fromUser : null)).filter(Boolean);
    return {
      kind: "group-join", groupId: r.groupId, groupName: r.groupName || group?.name || "", callType: r.callType,
      participants, startTime: banner?.startTime || null, micOn: !gc?.isMuted,
    };
  };
  applyCallTapRef.current = (r, data) => {
    const friendFor = (peerId) =>
      friendsRef.current.find((f) => f.id === peerId) || { id: peerId, username: data.from || t("User") };
    const endedCard = (peerId) => {
      const friend = friendFor(peerId);
      setCallTapCard({
        kind: "ended",
        peerId,
        peer: friend,
        peerName: resolveDisplayName(friend) || friend.username || "",
        callType: r.callType,
        reason: "missed",
        startedAt: Number(data?.startedAt) || null,
      });
    };
    switch (r.action) {
      case "accept":
        setCallTapCard(null);
        callRef.current?.acceptIncoming?.({ entry: "notification" });
        return;
      case "ended":
        endedCard(r.peerId);
        return;
      case "await-ring": {
        // Cold start / asleep socket: the offer is on its way (or replayed by
        // the server). Accept as soon as it shows up; otherwise it ended.
        clearPendingCallTap();
        const timer = setTimeout(() => {
          if (pendingCallTapRef.current?.peerId !== r.peerId) return;
          pendingCallTapRef.current = null;
          if (callRef.current?.mode == null || callRef.current?.mode === "idle") endedCard(r.peerId);
        }, 8_000);
        pendingCallTapRef.current = { peerId: r.peerId, callUuid: r.callUuid, callType: r.callType, timer };
        const sock = socketRef.current;
        if (sock?.connected) sock.emit("call:ring-status", { fromUserId: r.peerId, callUuid: r.callUuid || null });
        return;
      }
      case "group-join":
        setCallTapCard(groupJoinCard(r));
        return;
      case "group-await":
        window.setTimeout(() => {
          const again = resolveCallTap({
            data: { ...data, startedAt: 1 },
            now: Date.now(),
            groupBanner: groupCallRef.current?.activeCallBanner || null,
            groupIncoming: groupCallRef.current?.incomingCall || null,
          });
          if (again.action === "group-join") applyCallTapRef.current?.(again, data);
          else setCallTapCard({ kind: "ended", groupId: r.groupId, groupName: r.groupName, callType: r.callType });
        }, 2_500);
        return;
      case "group-ended":
        setCallTapCard({ kind: "ended", groupId: r.groupId, groupName: r.groupName, callType: r.callType });
        return;
      default:
    }
  };

  // A5 (#32): after a connected DM call ends, touch devices get the "Arama sona erdi" screen.
  const endedCallRef = useRef(null);
  useEffect(() => {
    const ending = call?.ending;
    if (ending && call?.mode === "active" && call?.peer?.id && !endedCallRef.current) {
      const peer = call.peer;
      endedCallRef.current = {
        kind: "ended", peerId: peer.id, peer, peerName: resolveDisplayName(peer) || peer.username || "",
        callType: call.callType, duration: elapsedSeconds(call.durationStartedAt, call.durationStoppedAt || ending.at || Date.now()), endedAt: ending.at || Date.now(),
        reason: ending.reason === "remote" ? "remote" : ending.reason === "local" ? "local" : "drop",
      };
    } else if (!ending && !call?.mode && endedCallRef.current) {
      const card = endedCallRef.current;
      endedCallRef.current = null;
      let touch = false;
      try { touch = Boolean(window.matchMedia?.("(hover: none) and (pointer: coarse)").matches); } catch { touch = false; }
      if (touch && card.duration > 0) setCallTapCard(card);
    }
  }, [call?.ending, call?.mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // A tapped DM ring whose offer arrives after the tap connects directly.
  useEffect(() => {
    const p = pendingCallTapRef.current;
    if (!p || call?.mode !== "incoming" || String(call?.peer?.id || "") !== String(p.peerId)) return;
    clearPendingCallTap();
    call.acceptIncoming?.({ entry: "notification" });
  }, [call?.mode, call?.peer?.id, clearPendingCallTap]); // eslint-disable-line react-hooks/exhaustive-deps

  // The server says the tapped ring is over → "Arama sona erdi".
  useEffect(() => {
    const sock = socketApi;
    if (!sock?.on) return undefined;
    const onStatus = ({ fromUserId, state } = {}) => {
      const p = pendingCallTapRef.current;
      if (!p || String(fromUserId || "") !== String(p.peerId) || state !== "ended") return;
      if (callRef.current?.mode === "incoming") return;
      clearPendingCallTap();
      applyCallTapRef.current?.({ action: "ended", peerId: p.peerId, callType: p.callType }, {});
    };
    sock.on("call:ring-status:result", onStatus);
    return () => sock.off("call:ring-status:result", onStatus);
  }, [socketApi, clearPendingCallTap]);

  // Desktop/web notification click → open the related DM or group
  useEffect(() => {
    const onNotifClick = (event) => {
      const detail = event?.detail;
      // Electron sends { title, body, tag, data }; web Notification sends data directly
      const data = detail?.data && typeof detail.data === "object" ? detail.data : detail;
      if (!data || typeof data !== "object") return;
      const type = data.type;

      // A call push that arrived in the foreground: the socket ring handles it.
      if ((type === "call" || type === "group-call") && data.action === "received") return;

      // 3.0.0 (C3): body tap on a call notification → resolveCallTap.
      if (isCallTap(data)) {
        const r = resolveCallTap({
          data,
          now: Date.now(),
          dm: {
            mode: callRef.current?.mode || null,
            peerId: callRef.current?.peer?.id || null,
            callUuid: callRef.current?.callUuid || null,
          },
          groupBanner: groupCallRef.current?.activeCallBanner || null,
          groupIncoming: groupCallRef.current?.incomingCall || null,
        });
        if (r.action === "none") return;
        onNotifClick({ detail: { ...data, action: "open" } });
        applyCallTapRef.current?.(r, data);
        return;
      }

      // In-app stories: a new story opens the viewer, a reply / reaction opens the DM with that person.
      const storyGo = storyNotificationTarget(data);
      if (storyGo) {
        if (storyGo.kind === "viewer") {
          openStoryViewer({ userId: storyGo.userId, storyId: storyGo.storyId });
        } else {
          const friend =
            friendsRef.current.find((f) => String(f.id) === storyGo.peerId) ||
            { id: storyGo.peerId, username: data.from || t("User") };
          handleOpenDm(friend);
        }
        return;
      }

      // Growth 3B: a friend calling you back / a streak nudge opens the DM with them ("Yanıtla");
      // "Gel" on a call opens the server where your friends are.
      const rgPerson = (type === "friend-call" && data.action !== "rg_come") || type === "streak-nudge";
      // "friend-wave": a friend waved from a widget; the tap opens the DM with them.
      if (type === "dm" || type === "missed-call" || type === "call" || type === "friend-wave" || rgPerson) {
        const peerId = data.conversationId || data.fromId;
        if (!peerId) return;
        const friend =
          friendsRef.current.find((f) => f.id === peerId) ||
          { id: peerId, username: data.from || t("User") };
        handleOpenDm(friend);
        return;
      }

      if (type === "group" || type === "group-call" || (type === "mention" && data.groupId)) {
        const groupId = data.groupId;
        if (!groupId) return;
        const group =
          myGroupsRef.current.find((g) => g.id === groupId) ||
          { id: groupId, name: data.groupName || t("Group") };
        setReplyTo(null);
        setActiveDmUser(null);
        setActiveServer(null);
        setActiveChannel(null);
        setActiveGroup(group);
        const route = requestedRouteRef.current;
        if (route?.view !== "groups" || String(route?.groupId || "") !== String(groupId)) {
          navigate(groupPath(group));
        }
        socketRef.current?.emit("dm:set_active", { withUserId: null });
        setGroupUnread((u) => {
          if (!u[groupId]) return u;
          const n = { ...u };
          delete n[groupId];
          return n;
        });
        socketRef.current?.emit("group:join", groupId);
        if (type === "group-call" && (data.action === "join" || data.action === "answer" || data.action === "accept")) {
          window.setTimeout(() => {
            const banner = groupCallRef.current?.activeCallBanner;
            if (banner?.groupId === groupId) {
              groupCallRef.current?.joinActiveCall?.(banner);
            }
          }, 400);
        }
        return;
      }

      // Yönetici bildirimleri: an admin push (iPhone, web, desktop) or in-app notice opens the
      // Yönetici Paneli on its section; the desktop app opens its own admin window.
      if (isAdminPushType(type) || type === "admin_notify") {
        const tab = tabForNotification(data);
        if (!tab) return;
        if (!openAdminPanelWindow(tab)) {
          setAdminTabRequest({ tab, nonce: Date.now() });
          setAdminOpen(true);
        }
        return;
      }

      if (type === "feedback-reply" && data.feedbackId) {
        openFeedbackModal({ feedbackId: data.feedbackId, source: "push" });
        return;
      }

      // Growth 3B: "Gel" on a friend's call / a console message with a server opens that server.
      if ((type === "friend-call" || type === "rg-campaign") && data.serverId && !data.channelId) {
        onNotifClick({ detail: { ...data, type: "server-owner" } });
        return;
      }
      if ((type === "friend-voice" || type === "mention" || type === "server-message" || type === "server-owner") && data.serverId) {
        const serverId = data.serverId;
        const channelId = data.channelId || null;
        setReplyTo(null);
        setActiveDmUser(null);
        setActiveGroup(null);
        setActiveView("servers");
        const server =
          myServersRef.current?.find((s) => s.id === serverId) ||
          { id: serverId, name: data.serverName || t("core.app.serverFallback") };
        setActiveServer(server);
        if (channelId) {
          const channel =
            (server.channels || []).find((c) => c.id === channelId) ||
            // "Friend is in voice" opens the voice channel preview (joining stays a tap away).
            { id: channelId, name: data.channelName || "channel", type: type === "friend-voice" ? "voice" : "text" };
          setActiveChannel(channel);
          navigate(serverPath(server, channel));
          if (type !== "friend-voice") socketRef.current?.emit("server:channel:join", channelId);
        } else {
          setActiveChannel(null);
          navigate(serverPath(server));
        }
        const token = ++serverDetailEpochRef.current;
        getServer(serverId)
          .then((res) => {
            if (token !== serverDetailEpochRef.current) return;
            if (String(requestedRouteRef.current?.serverId || "") !== String(serverId)) return;
            if (!res?.server) return;
            setActiveServer(res.server);
            setMyServers((prev) =>
              prev.map((s) => (s.id === res.server.id ? { ...s, ...res.server } : s))
            );
            if (channelId && String(requestedRouteRef.current?.channelId || "") === String(channelId)) {
              const ch = (res.server.channels || []).find((c) => c.id === channelId);
              if (ch) setActiveChannel(ch);
              else {
                setActiveChannel(null);
                navigate(serverPath(res.server), { replace: true });
              }
            }
          })
          .catch((err) => {
            if (token !== serverDetailEpochRef.current) return;
            console.error("[App] open mentioned channel error:", err);
          });
        return;
      }

      if (type === "mention" && data.dmConversationId) {
        const peerId = data.dmConversationId;
        const friend =
          friendsRef.current.find((f) => f.id === peerId) ||
          { id: peerId, username: data.from || t("User") };
        handleOpenDm(friend);
        return;
      }

      if (type === "friend-request" || type === "message-request") {
        setActiveView("friends");
        return;
      }
      // Growth 3B console messages without a server: their own in-app link.
      if (type === "rg-campaign" && typeof data.deepLink === "string" && data.deepLink.startsWith("/") && !data.deepLink.startsWith("//")) {
        navigate(data.deepLink);
        return;
      }
    };

    const onCallAction = (event) => {
      const detail = event?.detail || {};
      const action = detail.action;
      if (action === "accept" || action === "answer") {
        if (detail.groupId) {
          const ic = groupCallRef.current?.incomingCall;
          if (ic?.groupId === detail.groupId) {
            groupCallRef.current?.acceptGroupCall?.(ic.groupId, ic.callType, ic.fromUser);
            return;
          }
          const banner = groupCallRef.current?.activeCallBanner;
          if (banner?.groupId === detail.groupId) {
            groupCallRef.current?.joinActiveCall?.(banner);
          }
          return;
        }
        callRef.current?.acceptIncoming?.();
        return;
      }
      if (action === "decline") {
        if (detail.groupId) {
          const ic = groupCallRef.current?.incomingCall;
          if (ic) {
            groupCallRef.current?.declineCall?.(ic.groupId, ic.fromUser?.id, ic.fromUser, ic.callType);
          }
          return;
        }
        callRef.current?.declineIncoming?.();
      }
    };

    const onSwMessage = (event) => {
      const data = event?.data;
      if (!data || data.type !== "descall:notification-click") return;
      window.dispatchEvent(new CustomEvent("descall:notification-click", { detail: data }));
      if (data.action === "answer" || data.action === "accept" || data.action === "join" || data.action === "decline") {
        window.dispatchEvent(
          new CustomEvent("descall:call-action", {
            detail: {
              ...data,
              action: data.action === "decline" ? "decline" : "accept",
            },
          })
        );
      }
    };

    window.addEventListener("descall:notification-click", onNotifClick);
    window.addEventListener("descall:call-action", onCallAction);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onSwMessage);
    }
    return () => {
      window.removeEventListener("descall:notification-click", onNotifClick);
      window.removeEventListener("descall:call-action", onCallAction);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      }
    };
    // handleOpenDm closes over dmUnread/dmByUserId, rebind when those change
  }, [dmUnread, dmByUserId]);

  // Native push taps that arrived before sign-in finished (cold start from a
  // notification) are replayed once the app can open the chat.
  useEffect(() => {
    if (!me?.id || !sessionChecked) return undefined;
    const timer = window.setTimeout(() => setNativeTapConsumerReady(true), 400);
    return () => {
      window.clearTimeout(timer);
      setNativeTapConsumerReady(false);
    };
  }, [me?.id, sessionChecked]);

  // Native iOS: tell the server which chat is on screen and whether the app is
  // in the foreground, so no system banner is shown for the chat being read.
  const iosPushChat = useMemo(() => {
    if (!IOS_NATIVE) return null;
    const path = location.pathname || "";
    if (path.startsWith("/direct/") && activeDmUser?.id) return { kind: "dm", id: activeDmUser.id };
    if (path.startsWith("/groups/") && activeGroup?.id) return { kind: "group", id: activeGroup.id };
    if (path.startsWith("/servers/") && activeView === "servers" && activeChannel?.id && isTextLikeChannel(activeChannel)) {
      return { kind: "channel", id: activeChannel.id };
    }
    return null;
  }, [location.pathname, activeDmUser?.id, activeGroup?.id, activeView, activeChannel?.id, activeChannel?.type]);
  const iosPushChatRef = useRef(null);
  iosPushChatRef.current = iosPushChat;
  const reportIosPushContext = useCallback(() => {
    if (!IOS_NATIVE) return;
    const socket = socketRef.current;
    const token = getIosAlertToken();
    if (!socket?.connected || !token) return;
    const foreground = typeof document === "undefined" || document.visibilityState === "visible";
    socket.emit("push:ios-context", { token, foreground, chat: foreground ? iosPushChatRef.current : null });
  }, []);
  useEffect(() => {
    reportIosPushContext();
  }, [reportIosPushContext, iosPushChat, isConnected, me?.id]);
  useEffect(() => {
    if (!IOS_NATIVE) return undefined;
    const onVisibility = () => reportIosPushContext();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("descall:ios-push-token", onVisibility);
    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === "visible") reportIosPushContext();
    }, 15_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("descall:ios-push-token", onVisibility);
      window.clearInterval(heartbeat);
    };
  }, [reportIosPushContext]);

  const handleSendDm = (toUserId, text) => {
    socketRef.current?.emit("dm:send", { toUserId, text });
  };

  const handleSendDmMedia = (toUserId, mediaInfo) => {
    socketRef.current?.emit("dm:send", {
      toUserId,
      text: "",
      mediaUrl: mediaInfo.url,
      mediaType: mediaInfo.mediaType,
      mimeType: mediaInfo.mimeType,
      size: mediaInfo.size,
      originalName: mediaInfo.originalName,
    });
  };

  const handleSendFriendRequest = (toUsername) => {
    socketRef.current?.emit("friend:request", { toUsername });
  };

  const handleAcceptFriend = (fromUserId) => {
    const id = String(fromUserId || "").trim();
    if (!id) return;
    const socket = socketRef.current;
    // Optimistic remove, restored via friend:error → friend:list if it fails
    setFriendRequests((prev) => prev.filter((r) => r.id !== id));
    if (socket?.connected) {
      socket.emit("friend:accept", { fromUserId: id });
      hapticSuccess();
      return;
    }
    // HTTP fallback when socket is down
    const token = getToken();
    fetch(`${apiBase()}/friends/accept`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ fromUserId: id }),
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || t("core.app.acceptFailed"));
        setFriendNotice(t("Friend request accepted"));
        hapticSuccess();
        setTimeout(() => setFriendNotice(""), 3000);
        socketRef.current?.emit("friend:list");
      })
      .catch((err) => {
        setFriendNotice(err.message || t("Friend action failed."));
        hapticError();
        setTimeout(() => setFriendNotice(""), 4000);
        socketRef.current?.emit("friend:list");
      });
  };

  const handleAcceptMessageRequest = (fromUserId) => {
    const id = String(fromUserId || "").trim();
    if (!id) return;
    setMessageRequests((prev) => prev.filter((row) => row.id !== id));
    socketRef.current?.emit("dm:request:accept", { fromUserId: id });
    hapticSuccess();
  };

  const handleDeclineMessageRequest = (fromUserId) => {
    const id = String(fromUserId || "").trim();
    if (!id) return;
    setMessageRequests((prev) => prev.filter((row) => row.id !== id));
    socketRef.current?.emit("dm:request:decline", { fromUserId: id });
  };

  // Take back a request I sent; the server answers with the new friend:outgoing list.
  const handleCancelFriendRequest = (toUserId) => {
    const id = String(toUserId || "").trim();
    if (!id) return;
    setOutgoingRequests((prev) => prev.filter((r) => String(r.id) !== id));
    const socket = socketRef.current;
    if (socket?.connected) {
      socket.emit("friend:cancel", { toUserId: id });
      return;
    }
    const token = getToken();
    fetch(`${apiBase()}/friends/remove`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ friendId: id }),
    }).catch(() => {});
  };

  const handleDeclineFriend = (fromUserId) => {
    const id = String(fromUserId || "").trim();
    if (!id) return;
    const socket = socketRef.current;
    setFriendRequests((prev) => prev.filter((r) => r.id !== id));
    if (socket?.connected) {
      socket.emit("friend:decline", { fromUserId: id });
      return;
    }
    const token = getToken();
    fetch(`${apiBase()}/friends/decline`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ fromUserId: id }),
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || t("core.app.declineFailed"));
        socketRef.current?.emit("friend:list");
      })
      .catch((err) => {
        setFriendNotice(err.message || t("Friend action failed."));
        setTimeout(() => setFriendNotice(""), 4000);
        socketRef.current?.emit("friend:list");
      });
  };

  const handleRemoveFriend = (friendId) => {
    socketRef.current?.emit("friend:remove", { friendId });
    setActiveDmUser((cur) => (cur?.id === friendId ? null : cur));
    setDmByUserId((prev) => { const n = { ...prev }; delete n[friendId]; return n; });
  };

  const handleStatusChange = (status) => {
    if (!["online", "idle", "dnd", "invisible"].includes(status)) return;
    setMyStatus(status);
    try { localStorage.setItem("descall:myStatus", status); } catch {}
    socketRef.current?.emit("status:set", { status });
  };

  // Descall+ hotkeys, push-to-talk, quick launcher, tray, quick reply, audio and
  // notification features. No-op without a membership.
  usePremiumAudioBridge({
    call,
    groupCall,
    serverVoice,
    friends,
    groups: myGroups,
    servers: myServers,
    dmByUserId,
    onOpenDm: handleOpenDm,
    onOpenSettings: () => setUserPanelOpen(true),
    onStatusChange: handleStatusChange,
  });

  // Typing emitters: stable functions (they only read socketRef). New ones every
  // App render broke MessageComposer's memo, so every received message, presence
  // change or typing indicator re-rendered the composer too.
  const emitTypingDmStart = useCallback((toUserId) => {
    if (!typingIndicatorEnabled()) return; // Ayarlar › Gizlilik › "Yazıyor göstergesi"
    socketRef.current?.emit("typing:start", { context: "dm", toUserId });
  }, []);
  const emitTypingChannelStart = useCallback((channelId) => {
    if (!channelId) return;
    if (!typingIndicatorEnabled()) return; // Ayarlar › Gizlilik › "Yazıyor göstergesi"
    socketRef.current?.emit("typing:start", { context: "server", channelId });
  }, []);
  const emitTypingChannelStop = useCallback((channelId) => {
    if (!channelId) return;
    socketRef.current?.emit("typing:stop", { context: "server", channelId });
  }, []);
  const emitTypingDmStop = useCallback((toUserId) => {
    socketRef.current?.emit("typing:stop", { context: "dm", toUserId });
  }, []);
  const emitTypingGroupStart = useCallback((groupId) => {
    if (!typingIndicatorEnabled()) return; // Ayarlar › Gizlilik › "Yazıyor göstergesi"
    socketRef.current?.emit("typing:start", { context: "group", groupId });
  }, []);
  const emitTypingGroupStop = useCallback((groupId) => {
    socketRef.current?.emit("typing:stop", { context: "group", groupId });
  }, []);

  const loadOlderDm = () => {
    const s = socketRef.current;
    const peer = activeDmUser;
    if (!s || !peer || loadingOlderDm || !dmHasMore) return;
    const list = dmByUserId[peer.id] ?? [];
    const oldest = list[0]?.timestamp;
    if (!oldest) return;
    setLoadingOlderDm(true);
    s.emit("dm:fetch", { withUserId: peer.id, before: oldest, limit: 50 });
  };

  const handleNotificationRead = (id) => {
    socketRef.current?.emit("notification:read", { id });
  };

  const handleNotificationReadAll = () => {
    socketRef.current?.emit("notification:read_all");
  };

  const connectionLabel = useMemo(() => {
    if (!isConnected) {
      if (reconnectState === "reconnecting") return t("Reconnecting…");
      return t("Offline");
    }
    return t("Online");
  }, [isConnected, reconnectState, t]);

  const sortedDms = useMemo(() => {
    const list = (friends || []).map((f) => {
      const cached = dmByUserId?.[f.id];
      const lastCached =
        Array.isArray(cached) && cached.length > 0 ? cached[cached.length - 1] : null;
      const cachedPreview = lastCached
        ? lastCached.text
          || (lastCached.mediaType === "image"
            ? t("📷 Photo")
            : lastCached.mediaType === "voice" || lastCached.mediaType === "audio"
              ? t("🎤 Voice message")
              : lastCached.mediaUrl
                ? t("📎 Attachment")
                : null)
        : null;
      const cachedActivity = lastCached?.timestamp || lastCached?.created_at || null;
      return {
        ...f,
        // "" = the newest message was deleted and none is left (polish messaging-11).
        lastMessage: dmPreviews[f.id] === "" ? null : (dmPreviews[f.id] || f.lastMessage || cachedPreview || null),
        lastActivity: dmLastActivity[f.id] || f.lastActivity || cachedActivity || null,
        unreadCount: dmUnreadShown[f.id] || 0,
        unreadMarked: Boolean(unreadMarks[unreadMarkKey("dm", f.id)]),
      };
    });
    return applyDmListPrefs(list, dmPrefs);
  }, [friends, dmLastActivity, dmPreviews, dmUnreadShown, unreadMarks, dmByUserId, dmPrefs, t]);

  const sortedGroups = useMemo(() => {
    const list = (myGroups || []).map((g) => {
      const cached = groupMessagesById[g.id];
      const lastCached =
        Array.isArray(cached) && cached.length > 0 ? cached[cached.length - 1] : null;
      const cachedPreview = formatGroupPreviewFromMsg(lastCached, t, myIdRef.current);
      const cachedActivity = lastCached?.timestamp || lastCached?.created_at || null;
      return {
        ...g,
        lastMessage: groupPreviews[g.id] === "" ? null : (groupPreviews[g.id] || g.lastMessage || cachedPreview || null),
        lastActivity:
          groupLastActivity[g.id] || g.lastActivity || cachedActivity || g.updated_at || g.created_at || null,
        unreadCount: groupUnreadShown[g.id] || 0,
        unreadMarked: Boolean(unreadMarks[unreadMarkKey("group", g.id)]),
      };
    });
    // Pinned first, then latest of last message / created / I joined.
    return sortListItems(list);
  }, [myGroups, groupLastActivity, groupPreviews, groupUnreadShown, unreadMarks, groupMessagesById, t]);

  // Friends tab and requests: same Discord order as the chats.
  const orderedFriends = useMemo(
    () => orderFriends(friends, dmPrefs, dmLastActivity),
    [friends, dmPrefs, dmLastActivity],
  );
  const orderedFriendRequests = useMemo(() => newestRequestsFirst(friendRequests), [friendRequests]);
  const orderedMessageRequests = useMemo(() => newestRequestsFirst(messageRequests), [messageRequests]);

  useEffect(() => {
    if (!me?.id || !getToken()) return undefined;
    const queue = createPrefetchQueue(2);
    const prefetchChannel = (serverId, channelId) => {
      const cached = channelMessagesRef.current?.[channelId];
      const since = cached?.length ? newestCursor(cached) : null;
      return getChannelMessages(serverId, channelId, since ? { since, limit: 50 } : { limit: 50 })
        .then((res) => {
          const msgs = Array.isArray(res?.messages) ? res.messages : [];
          const normalized = msgs.map(normalizeGroupMessage).filter(Boolean);
          const incremental = Boolean(res?.incremental && since);
          setChannelMessagesById((prev) => ({
            ...prev,
            [channelId]: reconcileHistoryWindow(prev[channelId] || [], normalized, { incremental }),
          }));
        })
        .catch((err) => console.warn("[App] prefetch channel failed:", err?.message || err));
    };
    const clear = setChatPrefetchHandler((kind, id) => {
      if (kind === "dm") queue.enqueue(`dm:${id}`, () => loadDmRestRef.current?.(id));
      else if (kind === "group") queue.enqueue(`group:${id}`, () => refreshGroupRestRef.current?.(id));
      else if (kind === "channel") {
        const [serverId, channelId] = String(id).split(":");
        if (serverId && channelId) queue.enqueue(`channel:${channelId}`, () => prefetchChannel(serverId, channelId));
      }
    });
    return () => clear();
  }, [me?.id]);

  useEffect(() => {
    if (!me?.id || !friendsLoaded || !groupsLoaded || !serversLoaded) return undefined;
    const plan = planStartupPrefetch({ dms: sortedDms, groups: sortedGroups, servers: myServers, ...startupPrefetchLimits() });
    for (const id of plan.dmIds) requestChatPrefetch("dm", id);
    for (const id of plan.groupIds) requestChatPrefetch("group", id);
    for (const channel of plan.channels) {
      requestChatPrefetch("channel", `${channel.serverId}:${channel.channelId}`);
    }
    return undefined;
  }, [me?.id, friendsLoaded, groupsLoaded, serversLoaded, sortedDms, sortedGroups, myServers]);

  // HTML boot splash covers first paint only. Dismiss as soon as App mounts
  // (skeleton is already painted), never wait for getMe / sessionChecked
  // (that caused an 8–10s "STARTING" wall on hard nav).
  useEffect(() => {
    // React's own mount removes the splash even when index.html's inline boot
    // scripts never ran (CSP mismatch, 2.11.11) and reports to Electron main.
    reportBootPhase("app-mounted");
    const stopDismiss = dismissBootSplashFromApp({ minMs: 450, maxMs: 1800 });
    // A boot without an HTML splash (or one already removed) still tells main it is up.
    const timer = window.setTimeout(() => {
      if (!document.getElementById("boot-splash")) reportBootPhase("painted");
    }, 2500);
    return () => {
      stopDismiss();
      window.clearTimeout(timer);
    };
  }, []);

  // In-app navigation to a voice link (deep link → navigate, a link in chat).
  useEffect(() => {
    const code = parseVoiceLinkFromLocation(location);
    if (code) {
      setVoiceLinkCode((prev) => (prev === code ? prev : code));
      setVoiceLinkAuthOpen(false);
    }
  }, [location.pathname]);

  // In-app navigation to an invite URL (iOS deep link → navigate, chat links).
  useEffect(() => {
    const code = parseServerInviteFromLocation(location);
    if (code) {
      setServerInviteCode((prev) => (prev === code ? prev : code));
      setServerInviteAuthOpen(false);
    }
  }, [location.pathname, location.search]);

  // Same for group invites (/invite/:code, /i/:code) and server vanity URLs
  // (/s/:slug): their state is read from the URL only at mount, and an Android
  // App Link reaches the running app as a navigate (nativeDeepLinks.js).
  useEffect(() => {
    const path = location.pathname || "";
    const group = path.match(/^\/(?:invite|i)\/([A-Za-z0-9_-]+)\/?$/i);
    if (group && group[1].toLowerCase() !== "s") {
      const code = group[1];
      setInviteCode((prev) => (prev === code ? prev : code));
      setInviteAuthOpen(false);
      return;
    }
    const vanity = path.match(/^\/s\/([a-z0-9][a-z0-9-]{2,31})\/?$/i);
    if (vanity) {
      const slug = vanity[1].toLowerCase();
      setServerVanitySlug((prev) => (prev === slug ? prev : slug));
      setServerVanityAuthOpen(false);
    }
  }, [location.pathname]);

  // Help center sign-in (support.descall.com -> /app/support-signin): keep the request
  // across a sign-in, then hand a one-time code to the help site (lib/supportHandoff.js).
  useEffect(() => {
    const hit = parseSupportSignin(location.pathname, location.search);
    if (hit) rememberSupportSignin(hit.lang);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!me?.id) return;
    const pending = takeSupportSignin();
    if (!pending) return;
    runSupportHandoff(pending).then((left) => {
      if (!left) navigate("/direct", { replace: true });
    });
  }, [me?.id, location.pathname]);

  // After login, resume a pending group invite or server vanity link
  useEffect(() => {
    if (!me?.id) return;
    try {
      const pendingServerInvite = takePendingServerInvite();
      if (pendingServerInvite) {
        setServerInviteCode(pendingServerInvite);
        setServerInviteAuthOpen(false);
        setLandingAutoJoin({ kind: "server", value: pendingServerInvite });
        const nextPath = serverInvitePath(pendingServerInvite);
        if (nextPath && location.pathname !== nextPath) navigate(nextPath, { replace: true });
        return;
      }
      const pendingVoice = takePendingLanding("voice");
      if (pendingVoice) {
        setVoiceLinkCode(pendingVoice);
        setVoiceLinkAuthOpen(false);
        setLandingAutoJoin({ kind: "voice", value: pendingVoice });
        const nextPath = voiceLinkPath(pendingVoice);
        if (nextPath && location.pathname !== nextPath) navigate(nextPath, { replace: true });
        return;
      }
      const pendingVanity = takePendingLanding("vanity");
      if (pendingVanity) {
        setServerVanitySlug(pendingVanity);
        setServerVanityAuthOpen(false);
        setLandingAutoJoin({ kind: "vanity", value: pendingVanity });
        writeServerVanityPath(pendingVanity);
        return;
      }
      const pending = takePendingLanding("group");
      if (!pending) return;
      setInviteCode(pending);
      setInviteAuthOpen(false);
      setLandingAutoJoin({ kind: "group", value: pending });
      writeInvitePath(pending);
    } catch {
      /* ignore */
    }
  }, [me?.id]);

  const handleServerVanityJoined = useCallback(
    (server) => {
      if (server?.id) {
        setMyServers((prev) => {
          const list = Array.isArray(prev) ? prev : [];
          if (list.some((s) => s.id === server.id)) {
            return list.map((s) => (s.id === server.id ? { ...s, ...server } : s));
          }
          return [...list, server];
        });
        setActiveDmUser(null);
        setActiveGroup(null);
        setActiveServer(server);
        setActiveChannel(null);
        setActiveView("servers");
        try {
          const nextPath = serverPath(server);
          if (location.pathname !== nextPath) navigate(nextPath);
        } catch {
          /* ignore */
        }
      }
      clearPendingLanding("vanity");
      clearServerVanityPath();
      setServerVanitySlug(null);
      setServerVanityAuthOpen(false);
      setLandingAutoJoin(null);
    },
    [location.pathname, navigate]
  );

  const handleInviteJoined = useCallback((group) => {
    if (group?.id) {
      setMyGroups((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        if (list.some((g) => g.id === group.id)) return list;
        return [group, ...list];
      });
      setReplyTo(null);
      setActiveDmUser(null);
      setActiveGroup(group);
      setUnreadMarker(null);
      if (socketRef.current?.connected) {
        socketRef.current.emit("groups:rejoin", [group.id]);
        socketRef.current.emit("dm:set_active", { withUserId: null });
      }
    }
    clearPendingLanding("group");
    clearInvitePath();
    setInviteCode(null);
    setInviteAuthOpen(false);
    setLandingAutoJoin(null);
  }, []);

  // In-chat Discord-style invite embeds → join / open group or server
  useEffect(() => {
    const openServerFromInvite = (server, channelId) => {
      if (!server?.id) return;
      const landingChannel = inviteLandingChannel(server, channelId);
      setMyServers((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        if (list.some((s) => s.id === server.id)) {
          return list.map((s) => (s.id === server.id ? { ...s, ...server } : s));
        }
        return [...list, server];
      });
      setActiveDmUser(null);
      setActiveGroup(null);
      setActiveServer(server);
      setActiveChannel(landingChannel);
      setActiveView("servers");
      try {
        const nextPath = serverPath(server, landingChannel);
        if (location.pathname !== nextPath) navigate(nextPath);
      } catch {
        /* ignore */
      }
    };

    const onJoinedGroup = (event) => {
      handleInviteJoined(event?.detail?.group);
    };
    const onJoinedServer = (event) => {
      openServerFromInvite(event?.detail?.server, event?.detail?.channelId);
    };
    const onOpenInviteTarget = (event) => {
      const detail = event?.detail || {};
      if (detail.kind === "group" && detail.group) {
        handleInviteJoined(detail.group);
        return;
      }
      if (detail.kind === "server" && detail.server) {
        openServerFromInvite(detail.server, detail.channelId);
      }
    };

    window.addEventListener("descall:joined-group", onJoinedGroup);
    window.addEventListener("descall:joined-server", onJoinedServer);
    window.addEventListener("descall:open-invite-target", onOpenInviteTarget);
    return () => {
      window.removeEventListener("descall:joined-group", onJoinedGroup);
      window.removeEventListener("descall:joined-server", onJoinedServer);
      window.removeEventListener("descall:open-invite-target", onOpenInviteTarget);
    };
  }, [handleInviteJoined, location.pathname, navigate]);

  const finishServerInvite = useCallback(() => {
    clearPendingServerInvite();
    setServerInviteCode(null);
    setServerInviteAuthOpen(false);
    setLandingAutoJoin(null);
  }, []);

  const handleServerInviteJoined = useCallback(
    (server, res) => {
      finishServerInvite();
      // 3.7.32: a channel-bound invite opens its channel (text only).
      const landingChannel = inviteLandingChannel(server, res?.channelId);
      if (!server?.id) {
        navigate("/servers", { replace: true });
        return;
      }
      rememberLocalJoin(localJoinsRef.current, server.id);
      setMyServers((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        if (list.some((s) => s.id === server.id)) {
          return list.map((s) => (s.id === server.id ? { ...s, ...server } : s));
        }
        return [...list, server];
      });
      setActiveDmUser(null);
      setActiveGroup(null);
      setActiveServer(server);
      setActiveChannel(landingChannel);
      setActiveView("servers");
      try {
        navigate(serverPath(server, landingChannel), { replace: true });
      } catch {
        /* ignore */
      }
    },
    [finishServerInvite, navigate]
  );

  // Voice link joined (or a member's direct join): open the server on that channel and enter
  // voice, or ask first when the user already sits in another voice channel.
  const voiceLinkLive = useRef({});
  voiceLinkLive.current = { serverVoice, toast, t, socket: socketApi };
  const enterVoiceFromLink = useCallback((serverId, channel, micMuted) => {
    if (!serverId || !channel?.id) return;
    if (typeof micMuted === "boolean") writeLocalMute(micMuted);
    const startedAt = Date.now();
    // Right after a sign-in the socket may still be connecting: wait for it (8 s at most).
    const tryJoin = () => {
      const L = voiceLinkLive.current;
      const sv = L.serverVoice;
      if (sv?.activeChannelId && String(sv.activeChannelId) === String(channel.id)) return;
      if (L.socket?.connected && sv?.join) {
        Promise.resolve(sv.join(serverId, channel)).catch(() => L.toast?.(L.t("vlk.errOther"), "error"));
        return;
      }
      if (Date.now() - startedAt < 8000) setTimeout(tryJoin, 500);
      else L.toast?.(L.t("vlk.errNetwork"), "error");
    };
    tryJoin();
  }, []);

  const finishVoiceLink = useCallback(() => {
    clearPendingLanding("voice");
    setVoiceLinkCode(null);
    setVoiceLinkAuthOpen(false);
    setLandingAutoJoin(null);
  }, []);

  const handleVoiceLinkJoined = useCallback(
    (res, opts = {}) => {
      finishVoiceLink();
      const server = res?.server;
      if (!server?.id) {
        navigate("/servers", { replace: true });
        return;
      }
      rememberLocalJoin(localJoinsRef.current, server.id);
      setMyServers((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        if (list.some((s) => s.id === server.id)) return list.map((s) => (s.id === server.id ? { ...s, ...server } : s));
        return [...list, server];
      });
      const voice = res?.voice || null;
      const vc = voice?.channel || null;
      const channel = vc ? (server.channels || []).find((c) => String(c.id) === String(vc.id)) || vc : null;
      setActiveDmUser(null);
      setActiveGroup(null);
      setActiveServer(server);
      setActiveChannel(channel);
      setActiveView("servers");
      try {
        navigate(serverPath(server, channel), { replace: true });
      } catch {
        /* ignore */
      }
      const sv = voiceLinkLive.current.serverVoice;
      const otherId = sv?.activeChannelId || null;
      let otherName = "";
      if (otherId) {
        for (const s of myServersRef.current || []) {
          const hit = (s?.channels || []).find((c) => String(c.id) === String(otherId));
          if (hit) {
            otherName = hit.name || "";
            break;
          }
        }
      }
      const plan = voicePlan(voice, { activeChannelId: otherId, activeChannelName: otherName });
      // The card's switch; a member who skipped the card gets the link's own setting.
      const micMuted = typeof opts.micMuted === "boolean" ? opts.micMuted : voice?.silent ? true : undefined;
      if (plan.kind === "enter") enterVoiceFromLink(server.id, channel, micMuted);
      else if (plan.kind === "switch") setVoiceLinkSwitch({ serverId: server.id, channel, other: plan.other, micMuted });
      else if (plan.kind === "refused" && !opts.quiet) {
        const row = errorRow(plan.reason);
        if (row) toast(t(row.title, { n: 0, max: Number(vc?.userLimit) || 0 }), "warning", { subtitle: row.sub === "vlk.errNoAccessSub" ? t("vlk.errNoAccessSubHidden") : t(row.sub) });
      }
    },
    [finishVoiceLink, navigate, enterVoiceFromLink, toast, t]
  );

  const dismissVoiceLink = useCallback(() => {
    finishVoiceLink();
    navigate(me ? "/servers" : "/", { replace: true });
  }, [finishVoiceLink, navigate, me]);

  const voiceLinkToInvite = useCallback(
    (inviteCode) => {
      finishVoiceLink();
      const path = serverInvitePath(inviteCode);
      if (path) {
        setServerInviteCode(inviteCode);
        navigate(path, { replace: true });
      }
    },
    [finishVoiceLink, navigate]
  );

  const dismissServerInvite = useCallback(() => {
    finishServerInvite();
    navigate(me ? "/servers" : "/", { replace: true });
  }, [finishServerInvite, navigate, me]);

  // 3.7.32: vanity and group landings use the same flow as server invites:
  // the value waits in its pending slot and the web opens /login or /register
  // instead of falling through to the marketing home page.
  // Davet Merkezi: descall.com/r/<username> (personal invite landing). The sign-up buttons
  // hand off to the normal auth flow with the invite ref already stored (lib/inviteShare.js).
  const friendInviteUser = landingUsernameFromPath(location.pathname);
  // "İlk gün planı" team link (descall.com/d/<handle>-<code>): the same landing and sign-up,
  // the team code waits for /team/attach after the sign-up (components/onboarding/TeamInviteLanding).
  const teamInviteSlug = teamSlugFromPath(location.pathname);
  const [friendInviteAuth, setFriendInviteAuth] = useState(false);
  const openFriendInviteAuth = useCallback(
    (mode, refUser) => {
      setFriendInviteAuth(true);
      if (!Capacitor.isNativePlatform() && !isDesktopShell()) {
        const refName = refUser || friendInviteUser;
        const ref = refName ? `?ref=${encodeURIComponent(refName)}` : "";
        navigate(mode === "login" ? "/login" : `/register${ref}`);
      }
    },
    [navigate, friendInviteUser]
  );
  const openLandingAuth = useCallback(
    (kind, mode) => {
      if (kind === "vanity") setServerVanityAuthOpen(true);
      else if (kind === "group") setInviteAuthOpen(true);
      else if (kind === "voice") setVoiceLinkAuthOpen(true);
      else setServerInviteAuthOpen(true);
      const isElectronDesktop = isDesktopShell();
      // Native / desktop render AuthView directly; the web site opens its
      // login / sign-up dialog from the route. The code waits in the pending slot.
      if (!Capacitor.isNativePlatform() && !isElectronDesktop) {
        navigate(mode === "register" ? "/register" : "/login");
      }
    },
    [navigate]
  );
  const openServerInviteAuth = useCallback((mode) => openLandingAuth("server", mode), [openLandingAuth]);

  const dismissServerVanity = useCallback(() => {
    clearPendingLanding("vanity");
    clearServerVanityPath();
    setServerVanitySlug(null);
    setServerVanityAuthOpen(false);
    setLandingAutoJoin(null);
  }, []);

  const dismissInvite = useCallback(() => {
    clearPendingLanding("group");
    clearInvitePath();
    setInviteCode(null);
    setInviteAuthOpen(false);
    setLandingAutoJoin(null);
  }, []);

  // Descall+ desktop windows (Electron): unread, friends, DMs, status. Before the early returns.
  usePremiumAppSnapshot({ me, friends, onlineUsers, dmUnread: dmUnreadShown, groupUnread: groupUnreadShown, dmLastActivity, myStatus, navigate, setStatus: handleStatusChange });
  // Desktop tray panel (draft B): profile, status, badges, voice; runs the panel's app actions.
  useDesktopTray({ me, myStatus, dmUnread: dmUnreadShown, groupUnread: groupUnreadShown, friendRequests, navigate, setStatus: handleStatusChange });
  // iOS call answered on CallKit / the lock screen: it runs in Swift while useCall stays
  // idle. As a useCall-shaped value it gets the full-screen call, the phone pill, the Live
  // Activity and Siri like any DM call (lib/nativeCallAdapter.js). `call` stays the web
  // hook everywhere else (URL sync, ringing, call back).
  const nativeAsCall = useNativeCallAsCall(friends);
  const uiCall = call?.mode ? call : nativeAsCall || call;
  // The phone pill host stays mounted after the first call so the "ended" pill
  // (duration + call back) can outlive the call it shows.
  const anyVoiceLive = Boolean((uiCall?.mode && uiCall.mode !== "idle") || groupCall?.isInCall || serverVoice?.isInVoice || serverVoice?.connecting);
  const [adaHostSeen, setAdaHostSeen] = useState(false);
  useEffect(() => {
    if (anyVoiceLive) setAdaHostSeen(true);
  }, [anyVoiceLive]);
  // 4.2: Siri / Shortcuts / Spotlight (iOS), launcher shortcuts (Android), jump list (Windows).
  useNativeIntents({
    me,
    call: uiCall,
    groupCall,
    serverVoice,
    socket: socketApi,
    navigate,
    setStatus: handleStatusChange,
    myStatus,
    friends,
    dmLastActivity,
    locale,
    pathname: location.pathname,
    t,
  });
  // Android home screen widgets + the ongoing call notification (draft B "Yuzler").
  useAndroidWidgets({
    me,
    socket: socketApi,
    call,
    groupCall,
    serverVoice,
    friends,
    servers: myServers,
    groups: myGroups,
  });

  // Stories: "Sese gir" on a live voice invite sticker (owner's voice channel, else a call).
  useStoryVoiceEnter({ call, groupCall, serverVoice, servers: myServers, friends, navigate, toast, t });

  // Widgets draft B: favourite faces, timeline reloads, the call's Live Activity, waves.
  useNativeWidgets({
    me,
    friends,
    call: uiCall,
    groupCall,
    serverVoice,
    socket: socketApi,
    servers: myServers,
    groups: myGroups,
    dmUnread: dmUnreadShown,
    groupUnread: groupUnreadShown,
    toast,
    onOpenDm: (user) => navigate(directPath(user)),
    t,
  });

  // Draft C: localized servers answer in the UI language, so a language switch refetches
  // the list (and merges it into the open server and channel). These hooks must stay above
  // the early returns below (boot error, session check, invites, sign-in): hooks after them
  // run only once signed in, and React then throws "rendered more hooks" (#310) on sign-in.
  const refreshServersRef = useRef(null);
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onLocale = () => {
      if (getToken()) void refreshServersRef.current?.();
    };
    window.addEventListener("descall:locale", onLocale);
    return () => window.removeEventListener("descall:locale", onLocale);
  }, []);

  if (bootError && !me) {
    return (
      <>
        <TitleBar />
        <BootErrorScreen
          onRetry={() => {
            setBootError(false);
            setSessionChecked(false);
            setBootAttempt((n) => n + 1);
          }}
        />
      </>
    );
  }

  if (!sessionChecked) {
    return (
      <>
        <TitleBar />
        <AppBootSkeleton />
      </>
    );
  }

  // Voice link landing (/v/:code): the invite card, or straight into voice for a member.
  if (voiceLinkCode && !(voiceLinkAuthOpen && !me)) {
    return (
      <>
        <SeoHead forceNoindex title={t("vlk.seoTitle")} description={t("vlk.seoDesc")} />
        <TitleBar />
        <Suspense fallback={<AppBootSkeleton />}>
          <VoiceLinkLanding
            code={voiceLinkCode}
            me={me}
            autoJoin={landingAutoJoin?.kind === "voice" && landingAutoJoin.value === voiceLinkCode}
            onJoined={handleVoiceLinkJoined}
            onNeedAuth={(mode) => openLandingAuth("voice", mode)}
            onPlainInvite={voiceLinkToInvite}
            onDismiss={dismissVoiceLink}
          />
        </Suspense>
      </>
    );
  }

  // Server invite landing (/servers/join/:code): preview + join, logged in or out.
  if (serverInviteCode && !(serverInviteAuthOpen && !me)) {
    return (
      <>
        <SeoHead forceNoindex title={t("core.seo.serverInviteTitle")} description={t("core.seo.serverInviteDesc")} />
        <TitleBar />
        <Suspense fallback={<AppBootSkeleton />}>
          <ServerInviteLanding
            code={serverInviteCode}
            me={me}
            autoJoin={landingAutoJoin?.kind === "server" && landingAutoJoin.value === serverInviteCode}
            onJoined={handleServerInviteJoined}
            onNeedAuth={openServerInviteAuth}
            onDismiss={dismissServerInvite}
          />
        </Suspense>
      </>
    );
  }

  // Server vanity URL landing (/s/:slug)
  if (serverVanitySlug && !(serverVanityAuthOpen && !me)) {
    return (
      <>
        <SeoHead forceNoindex title={t("core.seo.serverInviteTitle")} description={t("core.seo.serverInviteDesc")} />
        <TitleBar />
        <Suspense fallback={<AppBootSkeleton />}>
          <ServerVanityLanding
            slug={serverVanitySlug}
            me={me}
            autoJoin={landingAutoJoin?.kind === "vanity" && landingAutoJoin.value === serverVanitySlug}
            onJoined={handleServerVanityJoined}
            onNeedLogin={(mode) => openLandingAuth("vanity", mode)}
            onDismiss={dismissServerVanity}
          />
        </Suspense>
      </>
    );
  }

  // Personal friend invite landing (/r/<username>): logged out shows the invite and sign-up,
  // logged in a short "you are already here" card.
  if (friendInviteUser && !(friendInviteAuth && !me)) {
    return (
      <>
        <SeoHead forceNoindex title={t("dvt.land.personal")} description={t("dvt.land.tagline")} />
        <TitleBar />
        <Suspense fallback={<AppBootSkeleton />}>
          <FriendInviteLanding
            username={friendInviteUser}
            search={location.search}
            me={me}
            appleAvailable={!Capacitor.isNativePlatform() || Capacitor.getPlatform() === "ios"}
            onSignup={() => openFriendInviteAuth("register")}
            onLogin={() => openFriendInviteAuth("login")}
            onDismiss={() => navigate("/", { replace: true })}
          />
        </Suspense>
      </>
    );
  }

  if (teamInviteSlug && !(friendInviteAuth && !me)) {
    return (
      <>
        <SeoHead forceNoindex title={t("dvt.land.personal")} description={t("dvt.land.tagline")} />
        <TitleBar />
        <Suspense fallback={<AppBootSkeleton />}>
          <TeamInviteLanding
            slug={teamInviteSlug}
            search={location.search}
            me={me}
            appleAvailable={!Capacitor.isNativePlatform() || Capacitor.getPlatform() === "ios"}
            onSignup={(username) => openFriendInviteAuth("register", username)}
            onLogin={(username) => openFriendInviteAuth("login", username)}
            onDismiss={() => navigate("/", { replace: true })}
          />
        </Suspense>
      </>
    );
  }

  // Discord-style invite landing (works logged out + logged in)
  if (inviteCode && !(inviteAuthOpen && !me)) {
    return (
      <>
        <SeoHead forceNoindex title={t("core.seo.groupInviteTitle")} description={t("core.seo.groupInviteDesc")} />
        <TitleBar />
        <Suspense fallback={<AppBootSkeleton />}>
          <GroupInviteLanding
            code={inviteCode}
            me={me}
            autoJoin={landingAutoJoin?.kind === "group" && landingAutoJoin.value === inviteCode}
            onJoined={handleInviteJoined}
            onNeedLogin={(mode) => openLandingAuth("group", mode)}
            onDismiss={dismissInvite}
          />
        </Suspense>
      </>
    );
  }

  const banLayer = banState ? (
    <Suspense fallback={null}>
      <BanScreen state={banState} onClose={() => setBanState(null)} />
    </Suspense>
  ) : null;
  const forcedPwLayer = forcedPw && !me ? (
    <Suspense fallback={null}>
      <ForcedPasswordChangeSheet
        changeToken={forcedPw.changeToken}
        username={forcedPw.username}
        onSignedIn={handleForcedPasswordDone}
        onClose={() => setForcedPw(null)}
      />
    </Suspense>
  ) : null;

  // Public marketing site for logged-out users (real SEO routes)
  if (!me) {
    const isElectronDesktop = isDesktopShell();
    const nativeOrDesktop = Capacitor.isNativePlatform() || isElectronDesktop;
    // Token still present on an app deep-link (e.g. /friends): never dump to
    // marketing, keep the boot skeleton. Hard refresh used to Navigate → "/"
    // while descall_token remained, which looked like a session drop.
    // The phone apps and the desktop shells start on "/", not an app path: with a stored
    // token they used to paint AuthView until /auth/me answered, the native launch splash
    // took that paint as "app is up" and faded out onto the old sign-in screen, then the app
    // replaced it (owner report Dec 2026, iPhone + Android). A token means a session check is
    // running (lib/bootSessionCheck.js: 401/403 clears the token and AuthView follows, a
    // network failure shows BootErrorScreen), so keep the boot skeleton until it answers.
    if (getToken() && !signupStepOpen && (isAuthenticatedAppPath(location.pathname) || nativeOrDesktop)) {
      return (
        <>
          <TitleBar />
          <AppBootSkeleton />
          {banLayer}
        </>
      );
    }
    // Electron/native: paint AuthView immediately even if the URL is still
    // /direct or /settings. A <Navigate to="/"> first frame is blank white
    // in HashRouter + file:// (the logout white-screen).
    let previewAuth = false;
    try {
      previewAuth = shouldPreviewDesktopAuth({
        pathname: location.pathname,
        search: location.search,
        override: window.localStorage?.getItem("descall:glass-desktop"),
      });
    } catch {
      previewAuth = false;
    }
    if (nativeOrDesktop || previewAuth) {
      return (
        <>
          <TitleBar />
          <AuthView
            onLogin={handleLogin}
            onRegister={handleRegister}
            onGoogleLogin={handleGoogleLogin}
            onAppleLogin={handleAppleLogin}
            onVerify2fa={handleVerify2fa}
            onPasskeyLogin={handlePasskeyLogin}
            onPasskeyError={showAuthFailure}
            loading={authLoading}
            error={authError}
          />
          {banLayer}
          {forcedPwLayer}
        </>
      );
    }
    if (isAuthenticatedAppPath(location.pathname)) {
      return <Navigate to="/" replace />;
    }
    return (
      <>
        <TitleBar />
        <Suspense fallback={<AppBootSkeleton />}>
          <MarketingApp
            onLogin={handleLogin}
            onRegister={handleRegister}
            onGoogleLogin={handleGoogleLogin}
            onVerify2fa={handleVerify2fa}
            onPasskeyLogin={handlePasskeyLogin}
            onPasskeyError={showAuthFailure}
            authLoading={authLoading}
            authError={authError}
          />
        </Suspense>
        {banLayer}
        {forcedPwLayer}
      </>
    );
  }

  const patchServerChannels = (serverId, updater) => {
    setMyServers((prev) =>
      prev.map((s) => {
        if (s.id !== serverId) return s;
        const channels = typeof updater === "function" ? updater(s.channels || []) : updater;
        return { ...s, channels };
      })
    );
    setActiveServer((prev) => {
      if (!prev || prev.id !== serverId) return prev;
      const channels = typeof updater === "function" ? updater(prev.channels || []) : updater;
      return { ...prev, channels };
    });
  };

  const handleRefreshServers = async () => {
    try {
      const startedAt = Date.now();
      const data = await getMyServers();
      setMyServers((prev) => mergeFetchedServers(data?.servers, prev, localJoinsRef.current, startedAt));
      setOwnedServerCount(data?.ownedCount || 0);
      setMaxOwnedServers(data?.maxOwned || 10);
      setServersLoadError(false);
      setServersLoaded(true);
      await syncServerChannelMeta();
      if (activeServer?.id) {
        const updated = (data?.servers || []).find((s) => s.id === activeServer.id);
        if (!updated) {
          setActiveServer(null);
          setActiveChannel(null);
        } else {
          // Merge so richer fields (roles, etc.) from the open server aren't wiped
          // when the list payload is thinner.
          setActiveServer((prev) =>
            prev && String(prev.id) === String(updated.id)
              ? { ...prev, ...updated, myPermissions: updated.myPermissions || prev.myPermissions }
              : updated
          );
          if (activeChannel?.id) {
            const nextCh = (updated.channels || []).find((c) => c.id === activeChannel.id);
            setActiveChannel(nextCh || null);
          }
        }
      }
    } catch (err) {
      console.error("[App] refresh servers error:", err);
      setServersLoadError(true);
      setFriendNotice(err.message || t("Failed to load servers"));
      setTimeout(() => setFriendNotice(""), 4000);
    }
  };

  // Draft C: the language-switch refetch is wired up above the early returns (hooks there);
  // this keeps its ref pointing at the current handler.
  refreshServersRef.current = handleRefreshServers;

  const handleCreateServer = async ({ name, iconUrl, templateId, starterLocale }) => {
    const { server, ownedCount, maxOwned } = await createServer({ name, iconUrl, templateId, starterLocale });
    if (server) {
      rememberLocalJoin(localJoinsRef.current, server.id);
      setMyServers((prev) => (prev.some((s) => s.id === server.id) ? prev : [...prev, server]));
      setOwnedServerCount(ownedCount ?? ((ownedServerCount || 0) + 1));
      if (maxOwned) setMaxOwnedServers(maxOwned);
      setActiveServer(server);
      // Stay on server shell (channel list), don't jump into a channel view.
      setActiveChannel(null);
      setActiveView("servers");
      const nextPath = serverPath(server);
      if (location.pathname !== nextPath) navigate(nextPath);
    }
  };

  const handleJoinServer = (server) => {
    if (!server?.id) return;
    setMyServers((prev) => {
      if (prev.some((s) => s.id === server.id)) {
        return prev.map((s) => (s.id === server.id ? { ...s, ...server } : s));
      }
      return [...prev, server];
    });
    setActiveDmUser(null);
    setActiveGroup(null);
    setActiveServer(server);
    setActiveChannel(null);
    setActiveView("servers");
    const nextPath = serverPath(server);
    if (location.pathname !== nextPath) navigate(nextPath);
    const token = ++serverDetailEpochRef.current;
    const serverId = server.id;
    getServer(serverId)
      .then((data) => {
        if (token !== serverDetailEpochRef.current) return;
        if (String(activeServerRef.current?.id || "") !== String(serverId)) return;
        if (data?.server) {
          setActiveServer(data.server);
          setMyServers((prev) =>
            prev.map((s) => (s.id === data.server.id ? { ...s, ...data.server } : s))
          );
        }
      })
      .catch((err) => {
        if (token !== serverDetailEpochRef.current) return;
        console.error("[App] load joined server error:", err);
      });
  };

  const handleServerUpdated = (server) => {
    if (!server?.id) return;
    setActiveServer((prev) => (prev?.id === server.id ? { ...prev, ...server } : prev));
    setMyServers((prev) => prev.map((s) => (s.id === server.id ? { ...s, ...server } : s)));
  };

  const handleDeleteServer = async (serverId, confirmName, password) => {
    await deleteServer(serverId, confirmName, password);
    setMyServers((prev) => prev.filter((s) => s.id !== serverId));
    setOwnedServerCount((c) => Math.max(0, (c || 1) - 1));
    if (activeServer?.id === serverId) {
      setActiveServer(null);
      setActiveChannel(null);
      navigate("/servers");
    }
  };

  const handleLeaveServer = async (serverId, confirmName, password) => {
    const result = await leaveServer(serverId, confirmName, password);
    setMyServers((prev) => prev.filter((s) => s.id !== serverId));
    if (result?.deleted) setOwnedServerCount((c) => Math.max(0, (c || 1) - 1));
    if (activeServer?.id === serverId) {
      setActiveServer(null);
      setActiveChannel(null);
      navigate("/servers");
    }
  };

  const handleServerSelect = (server) => {
    if (!server?.id) return;
    setActiveDmUser(null);
    setActiveGroup(null);
    setActiveServer(server);
    // Enter server shell only, channel opens when the user taps one (mobile UX).
    setActiveChannel(null);
    setActiveView("servers");
    const nextPath = serverPath(server);
    if (location.pathname !== nextPath) navigate(nextPath);
    const token = ++serverDetailEpochRef.current;
    const serverId = server.id;
    getServer(serverId)
      .then((data) => {
        if (token !== serverDetailEpochRef.current) return;
        if (String(activeServerRef.current?.id || "") !== String(serverId)) return;
        if (String(requestedRouteRef.current?.serverId || "") !== String(serverId)) return;
        if (data?.server) {
          setActiveServer((prev) =>
            prev && String(prev.id) === String(serverId) ? { ...prev, ...data.server } : prev
          );
          setMyServers((prev) =>
            prev.map((s) => (s.id === data.server.id ? { ...s, ...data.server } : s))
          );
        }
      })
      .catch((err) => {
        if (token !== serverDetailEpochRef.current) return;
        console.error("[App] load selected server error:", err);
      });
  };

  const handleChannelSelect = (channel) => {
    if (!activeServer?.id || !channel?.id || channel.type === "category") return;
    // "Oda oluştur": nobody sits there; the caller's own room opens and they join it
    // (components/servers/tempRooms/TempRoomHost.jsx).
    if (isTempCreator(channel)) {
      requestTempRoomOpen(activeServer.id, channel);
      return;
    }
    serverDetailEpochRef.current += 1;
    channelHistoryEpochRef.current += 1;
    setActiveChannel(channel);
    const nextPath = serverPath(activeServer, channel);
    if (location.pathname !== nextPath) navigate(nextPath);
  };

  // A temporary room was opened (or reused): list it, open it, the host joins the voice.
  const handleTempRoomReady = (serverId, room) => {
    if (!serverId || !room?.id) return;
    patchServerChannels(serverId, (channels) =>
      channels.some((c) => String(c.id) === String(room.id))
        ? channels.map((c) => (String(c.id) === String(room.id) ? { ...c, ...room } : c))
        : [...channels, room]
    );
    const server = (myServers || []).find((x) => String(x.id) === String(serverId)) || activeServer;
    if (server && activeServer && String(activeServer.id) === String(serverId)) {
      serverDetailEpochRef.current += 1;
      channelHistoryEpochRef.current += 1;
      setActiveChannel(room);
      const nextPath = serverPath(server, room);
      if (location.pathname !== nextPath) navigate(nextPath);
    } else if (server) {
      navigate(serverPath(server, room));
    }
  };

  const handleChannelBack = () => {
    if (!activeServer?.id) return;
    serverDetailEpochRef.current += 1;
    channelHistoryEpochRef.current += 1;
    setActiveChannel(null);
    const nextPath = serverPath(activeServer);
    if (location.pathname !== nextPath) navigate(nextPath);
  };

  const handleCreateChannel = async ({ name, type, parentId, topic, slowmodeSeconds, userLimit, nsfw, beforeOpen, private: isPrivate }) => {
    if (!activeServer?.id) return;
    // isPrivate: the server writes the private rules in the same request (audit P3 / CA-3).
    const { channel } = await createChannel(activeServer.id, {
      name,
      type,
      parentId,
      topic,
      slowmodeSeconds,
      // Voice / stage user limit (0 = none, server audit V12).
      ...(Number(userLimit) > 0 ? { userLimit: Number(userLimit) } : {}),
      ...(isPrivate ? { private: true } : {}),
      ...(nsfw ? { nsfw: true } : {}),
    });
    if (!channel) return;
    // The live "server:channel:created" event may have added it already: never list it twice.
    patchServerChannels(activeServer.id, (channels) =>
      channels.some((c) => String(c.id) === String(channel.id))
        ? channels.map((c) => (String(c.id) === String(channel.id) ? { ...c, ...channel } : c))
        : [...channels, channel]
    );
    // A5: e.g. "Özel kanal" writes its overwrites before the channel opens.
    if (beforeOpen) await beforeOpen(channel);
    if (channel.type !== "category") {
      setActiveChannel(channel);
      navigate(serverPath(activeServer, channel));
    }
    return channel;
  };

  const handleUpdateChannel = async (channelId, patch) => {
    if (!activeServer?.id) return;
    const res = await updateChannel(activeServer.id, channelId, patch);
    const channel = res?.channel;
    if (!channel) return res;
    patchServerChannels(activeServer.id, (channels) =>
      channels.map((c) => (c.id === channel.id ? { ...c, ...channel } : c))
    );
    if (activeChannel?.id === channel.id) setActiveChannel(channel);
    // { channel, permissionsSynced?, needsSyncChoice? }: the move UI reads the sync answer (P8).
    return res;
  };

  const handleReorderServers = async (orderedServers) => {
    if (!Array.isArray(orderedServers) || orderedServers.length === 0) return;
    const previous = myServers;
    setMyServers(orderedServers);
    try {
      await reorderMyServers(orderedServers.map((s) => s.id));
    } catch (err) {
      setMyServers(previous);
      throw err;
    }
  };

  const handleMoveServerToFolder = async (serverId, folderId) => {
    await setServerFolder(serverId, folderId);
    setMyServers((prev) =>
      prev.map((s) => (String(s.id) === String(serverId) ? { ...s, folderId: folderId || null } : s))
    );
    if (activeServer?.id && String(activeServer.id) === String(serverId)) {
      setActiveServer((prev) => (prev ? { ...prev, folderId: folderId || null } : prev));
    }
  };

  const handleDeleteChannel = async (channelId) => {
    if (!activeServer?.id) return;
    await deleteChannel(activeServer.id, channelId);
    const remaining = (activeServer.channels || []).filter((c) => c.id !== channelId);
    const cleaned = remaining.map((c) =>
      c.parentId === channelId ? { ...c, parentId: null } : c
    );
    patchServerChannels(activeServer.id, cleaned);
    if (activeChannel?.id === channelId) {
      setActiveChannel(null);
      navigate(serverPath(activeServer));
    }
  };

  const handleRolesChanged = async (roles) => {
    if (!activeServer?.id) return;
    setActiveServer((prev) => (prev ? { ...prev, roles: roles || [] } : prev));
    setMyServers((prev) =>
      prev.map((s) => (s.id === activeServer.id ? { ...s, roles: roles || [] } : s))
    );
    const token = ++serverDetailEpochRef.current;
    const serverId = activeServer.id;
    try {
      const data = await getServer(serverId);
      if (token !== serverDetailEpochRef.current) return;
      if (String(activeServerRef.current?.id || "") !== String(serverId)) return;
      if (data?.server) {
        setActiveServer(data.server);
        setMyServers((prev) =>
          prev.map((s) => (s.id === data.server.id ? { ...s, ...data.server } : s))
        );
        if (activeChannelRef.current?.id) {
          const stillThere = (data.server.channels || []).find(
            (c) => c.id === activeChannelRef.current.id && c.type !== "category"
          );
          setActiveChannel(stillThere || null);
          if (!stillThere) navigate(serverPath(data.server), { replace: true });
        }
      }
    } catch (err) {
      if (token !== serverDetailEpochRef.current) return;
      console.error("[App] refresh server permissions error:", err);
    }
  };

  const handleServerBack = () => {
    setActiveServer(null);
    setActiveChannel(null);
    if (location.pathname.startsWith("/servers/")) navigate("/servers");
  };

  return (
    <>
    {/* Authenticated app shell, never index private UI */}
    <SeoHead forceNoindex title="Descall" description={t("core.seo.appDesc")} path="/app" />
    <TitleBar />
    <UpdateNotes />
    {whatsNewHost ? (
      <Suspense fallback={null}>
        <WhatsNewHost />
      </Suspense>
    ) : null}
    {premiumDesktopHost ? (
      <Suspense fallback={null}>
        <PremiumDesktopHost />
      </Suspense>
    ) : null}
    <div className="app-container">
        <ElectronUpdateToast />
        <BirthDateGate
          me={me}
          onBirthDateSaved={(birthDate) => {
            if (me) commitSessionUser({ ...me, birthDate });
          }}
          onLogout={handleLogout}
        />
        {/* A passwordless account with no passkey (GET /auth/me needsSignInMethod): "Passkey ekle" first. */}
        <SignInMethodGate
          me={me}
          onDone={() => {
            if (me) commitSessionUser({ ...me, needsSignInMethod: false });
          }}
          onLogout={handleLogout}
        />
        <Suspense fallback={null}>
          <MaintenanceGate socket={socketApi} isAdmin={Boolean(me?.is_admin || me?.username === "admin")} />
          {/* Sistem › Güvenli yeniden başlat: countdown strip, then "reconnecting" until the socket is back. */}
          <ServerRestartStrip socket={socketApi} />
        </Suspense>
        {isFullAdmin && adminOpen && (
          <Suspense fallback={null}>
            <AdminPanel socket={socketApi} viewerUsername={me?.username} requestTab={adminTabRequest} onClose={() => { setAdminOpen(false); setAdminTabRequest(null); }} onAdminChanged={() => setAdminChanged(true)} />
          </Suspense>
        )}

        {shopGift && (
          <Suspense fallback={null}>
            <ShopGiftPopup
              gift={shopGift}
              onDismiss={() => setShopGift(null)}
              onEquipped={async () => {
                try {
                  const token = getToken();
                  const { user } = await getMe(token);
                  applyProfileUpdate(user);
                } catch { /* best-effort */ }
                setShopGift(null);
              }}
            />
          </Suspense>
        )}

        {descoinGift && (
          <Suspense fallback={null}>
            <DesCoinGiftPopup gift={descoinGift} onDismiss={() => setDescoinGift(null)} />
          </Suspense>
        )}

        <SpecialBadgeHost
          socket={socketApi}
          meId={me?.id || null}
          meUsername={me?.username || null}
          meDisplayName={me?.displayName || me?.display_name || null}
          meCreatedAt={me?.createdAt || me?.created_at || null}
          meAvatarUrl={me?.avatarUrl || me?.avatar_url || null}
        />

        {me?.id && afterBoot ? (
          <Suspense fallback={null}>
            <CallCoinSummaryHost socket={socketApi} meId={me.id} onNavigate={navigate} />
          </Suspense>
        ) : null}

        {/* Connection bar (draft A): one detail card / sheet, opened from a name tag. */}
        {me?.id ? (
          <Suspense fallback={null}>
            <ConnectionCardHost />
          </Suspense>
        ) : null}

        {me?.id && afterBoot ? (
          <Suspense fallback={null}>
            <ScreenShareStartCard />
          </Suspense>
        ) : null}

        {me?.id ? (
          <WhiteboardInviteHost nameOf={(id) => { const f = friends.find((u) => String(u?.id) === String(id)); return f ? resolveDisplayName(f) || f.username : ""; }} />
        ) : null}
        {me?.id && afterBoot ? (
          <Suspense fallback={null}>
            <StreakCelebrationHost friends={friends} onNavigate={navigate} />
            <AnniversaryNoticeHost friends={friends} me={me} onNavigate={navigate} />
            <StoryShareHost friends={friends} me={me} />
            <StoryHost friends={friends} me={me} onNavigate={navigate} />
            <BirthdayHost me={me} onNavigate={navigate} />
            <DailyWheelHost me={me} onNavigate={navigate} />
            <YearHost me={me} />
          </Suspense>
        ) : null}

        {me?.id && afterBoot ? (
          <Suspense fallback={null}>
            <InviteCenterHost socket={socketApi} meId={me.id} me={me} onNavigate={navigate} deskNav={deskNavOn} />
            <PlusHost socket={socketApi} me={me} />
          </Suspense>
        ) : null}

        {afterBoot ? (
        <Suspense fallback={null}>
          <PromoHost
            socket={socketApi}
            enabled={Boolean(me?.id)}
            onOpenShop={() => navigate("/settings/shop")}
            onOpenProfile={() => navigate("/settings/profile")}
            onBalance={(balance) => setMe((prev) => (prev ? { ...prev, descoinBalance: balance } : prev))}
          />
        </Suspense>
        ) : null}

        {me?.id && afterBoot ? (
          <Suspense fallback={null}>
            <AnnouncementLive socket={socketApi} enabled={Boolean(me?.id)} navigate={navigate} />
          </Suspense>
        ) : null}

        <PlatformNoticeBanner enabled={Boolean(me?.id)} />

        {me?.id && afterBoot ? (
          <Suspense fallback={null}>
            <PasskeySuggestCard me={me} onOpenSettings={() => navigate("/settings/security?passkeys=1")} />
          </Suspense>
        ) : null}

        {adminPopupQueue[0] && (
          <Suspense fallback={null}>
            <AdminBroadcastPopup
              popup={adminPopupQueue[0]}
              socket={socketApi}
              onDismiss={() => setAdminPopupQueue((prev) => prev.slice(1))}
            />
          </Suspense>
        )}

        {/* NEW MODULAR LAYOUT SYSTEM */}
        <OnboardingProvider
          me={me}
          socket={socketApi}
          servers={myServers}
          onServerJoined={(server) => {
            if (!server?.id) return;
            rememberLocalJoin(localJoinsRef.current, server.id);
            setMyServers((prev) => (prev.some((s) => s.id === server.id) ? prev : [...prev, server]));
          }}
          onOpenChannel={(serverId, channelId) => {
            if (!serverId) return;
            setActiveView("servers");
            const nextPath = serverPath(serverId, channelId || undefined);
            if (location.pathname !== nextPath) navigate(nextPath);
          }}
          onLeaveServer={(serverId) => handleLeaveServer(serverId)}
          onOpenDm={(user) => {
            if (!user?.username) return;
            setActiveView("chat");
            const nextPath = directPath(user);
            if (location.pathname !== nextPath) navigate(nextPath);
          }}
          onJoinedFromDiscover={handleJoinServer}
          onRefreshServers={handleRefreshServers}
          onCallUser={(user, type) => listStartCall(user, type)}
          onOpenGroup={(group) => {
            if (!group?.id) return;
            const full = myGroupsRef.current.find((g) => String(g.id) === String(group.id)) || group;
            setMyGroups((prev) => (prev.some((g) => String(g.id) === String(group.id)) ? prev : [...prev, full]));
            setReplyTo(null);
            setActiveDmUser(null);
            setActiveServer(null);
            setActiveChannel(null);
            setActiveView("groups");
            setActiveGroup(full);
            const nextPath = groupPath(full);
            if (location.pathname !== nextPath) navigate(nextPath);
          }}
          onOpenHome={() => {
            setActiveView("chat");
            setActiveDmUser(null);
            setActiveGroup(null);
            socketRef.current?.emit("dm:set_active", { withUserId: null });
            if (location.pathname !== "/direct") navigate("/direct");
          }}
        >
        <AppLayout
          me={me}
          socket={socketApi}
          activeTimeout={activeTimeout}
          onLogout={handleLogout}
          onProfileUpdated={applyProfileUpdate}
          activeDmUser={activeDmUser}
          activeGroup={activeGroup}
          activeView={activeView}
          onActiveViewChange={(view) => {
            setActiveView(view);

            // Single navigate owner, clear conversation state here without
            // calling onDmSelect(null)/onGroupSelect(null)/onServerBack, which
            // would navigate to /direct|/groups|/servers and race this path.
            if (view === "chat") {
              setActiveServer(null);
              setActiveChannel(null);
              // Restore the kept DM instead of dumping to /direct.
              const dm = activeDmRef.current;
              const nextPath = dm?.username ? directPath(dm) : appPathForView("chat");
              if (location.pathname !== nextPath) navigate(nextPath);
              return;
            }

            if (view === "groups") {
              setActiveDmUser(null);
              setActiveServer(null);
              setActiveChannel(null);
              setUnreadMarker(null);
              setMessagesLoading(false);
              socketRef.current?.emit("dm:set_active", { withUserId: null });
              const nextPath = appPathForView("groups");
              if (location.pathname !== nextPath) navigate(nextPath);
              return;
            }

            if (view === "servers") {
              setActiveDmUser(null);
              setActiveGroup(null);
              setUnreadMarker(null);
              setMessagesLoading(false);
              socketRef.current?.emit("dm:set_active", { withUserId: null });
              const nextPath = activeServer?.id
                ? serverPath(activeServer, activeChannel)
                : "/servers";
              if (location.pathname !== nextPath) navigate(nextPath);
              return;
            }

            // friends / calls / activity
            setActiveDmUser(null);
            setActiveGroup(null);
            setActiveServer(null);
            setActiveChannel(null);
            setUnreadMarker(null);
            setMessagesLoading(false);
            socketRef.current?.emit("dm:set_active", { withUserId: null });
            const nextPath = appPathForView(view);
            if (location.pathname !== nextPath) navigate(nextPath);
          }}
          userPanelOpen={userPanelOpen}
          settingsTab={requestedRoute.settingsTab}
          onUserPanelOpenChange={(open) => {
            setUserPanelOpen(open);
            const nextPath = open ? "/settings" : settingsReturnPath(lastAppPathRef.current, activeView);
            if (location.pathname !== nextPath) navigate(nextPath);
          }}
          onSettingsTabChange={(tab, opts) => {
            const nextPath = tab && tab !== "overview" ? `/settings/${encodeURIComponent(tab)}` : "/settings";
            // replace: an unknown /settings/<tab> is corrected in place (no extra history step).
            if (location.pathname !== nextPath) navigate(nextPath, opts?.replace ? { replace: true } : undefined);
          }}
          groups={sortedGroups}
          dms={sortedDms}
          friends={orderedFriends}
          friendsLoaded={friendsLoaded}
          groupsLoaded={groupsLoaded}
          historyLoadError={dmHistoryFailed}
          servers={myServers}
          serversLoaded={serversLoaded}
          serversLoadError={serversLoadError}
          serverFolders={serverFolders}
          onServerFoldersChange={setServerFolders}
          onMoveServerToFolder={handleMoveServerToFolder}
          activeServer={activeServer}
          activeChannel={activeChannel}
          channelUnread={channelUnreadShown}
          ownedServerCount={ownedServerCount}
          maxOwnedServers={maxOwnedServers}
          onServerSelect={handleServerSelect}
          onChannelSelect={handleChannelSelect}
          onServerBack={handleServerBack}
          onChannelBack={handleChannelBack}
          onCreateServer={handleCreateServer}
          onJoinServer={handleJoinServer}
          onServerUpdated={handleServerUpdated}
          onLeaveServer={handleLeaveServer}
          onDeleteServer={handleDeleteServer}
          onCreateChannel={handleCreateChannel}
          onUpdateChannel={handleUpdateChannel}
          onDeleteChannel={handleDeleteChannel}
          onRolesChanged={handleRolesChanged}
          onReorderServers={handleReorderServers}
          onRefreshServers={handleRefreshServers}
          serverVoice={serverVoice}
          call={call}
          groupCall={groupCall}
          onlineUsers={onlineUsers}
          myStatus={myStatus}
          onStatusChange={handleStatusChange}
          onAdminClick={() => { if (!openAdminPanelWindow()) setAdminOpen(true); }}
          isAdmin={isFullAdmin}
          onDmSelect={(dm) => {
            setReplyTo(null);
            if (!dm) {
              setActiveDmUser(null);
              setUnreadMarker(null);
              setMessagesLoading(false);
              socketRef.current?.emit("dm:set_active", { withUserId: null });
              if (location.pathname.startsWith("/direct/")) navigate("/direct");
              return;
            }
            const nextPath = directPath(dm);
            if (location.pathname !== nextPath) navigate(nextPath);
            revealDmPref(dm.id);
            const unread = dmUnread[dm.id] || 0;
            setUnreadMarker(unread > 0 ? { key: `dm:${dm.id}`, count: unread } : null);
            setActiveGroup(null);
            setActiveServer(null);
            setActiveChannel(null);
            setActiveDmUser(dm);
            if (dmByUserId[dm.id] === undefined) setMessagesLoading(true);
            setDmUnread((u) => { const n = { ...u }; delete n[dm.id]; return n; });
            socketRef.current?.emit("dm:mark_read", { withUserId: dm.id });
            socketRef.current?.emit("dm:set_active", { withUserId: dm.id });
          }}
          onDmPrefAction={handleDmPrefAction}
          onGroupSelect={(group) => {
            setReplyTo(null);
            setActiveDmUser(null);
            setActiveServer(null);
            setActiveChannel(null);
            if (!group?.id) {
              setActiveGroup(null);
              setUnreadMarker(null);
              setMessagesLoading(false);
              socketRef.current?.emit("dm:set_active", { withUserId: null });
              if (location.pathname.startsWith("/groups/")) navigate("/groups");
              return;
            }
            const nextPath = groupPath(group);
            if (location.pathname !== nextPath) navigate(nextPath);
            const unread = groupUnread[group.id] || 0;
            setUnreadMarker(unread > 0 ? { key: `group:${group.id}`, count: unread } : null);
            setActiveGroup(group);
            if (groupMessagesById[group.id] === undefined) setMessagesLoading(true);
            socketRef.current?.emit("dm:set_active", { withUserId: null });
            setGroupUnread((u) => { const n = { ...u }; delete n[group.id]; return n; });
            socketRef.current?.emit("group:join", group.id);
          }}
          dmUnread={dmUnreadShown}
          groupUnread={groupUnreadShown}
          friendNotice={friendNotice}
          onRefreshGroups={fetchGroups}
          onRefresh={handleRefresh}
          onGroupCreated={(group) => {
            setMyGroups((prev) => prev.some((g) => g.id === group.id) ? prev : [stampArrival(group, "joinedAt"), ...prev]);
          }}
          onGroupLeft={(groupId) => {
            setMyGroups((prev) => prev.filter((g) => g.id !== groupId));
            setActiveGroup((cur) => (cur?.id === groupId ? null : cur));
          }}
          onGroupAvatarChanged={(groupId, avatarUrl) => {
            setMyGroups((prev) => applyGroupAvatar(prev, groupId, avatarUrl));
            setActiveGroup((cur) => (cur?.id === groupId ? applyGroupAvatar([cur], groupId, avatarUrl)[0] : cur));
          }}
          onGroupRenamed={(groupId, newName) => {
            setMyGroups((prev) => applyGroupRename(prev, groupId, newName));
            setActiveGroup((cur) => (cur?.id === groupId ? { ...cur, name: newName } : cur));
          }}
          onGroupMemberAdded={(groupId, payload) => {
            if (!groupId) return;
            setMyGroups((prev) => applyGroupMemberAdded(prev, groupId, payload));
            setActiveGroup((cur) => (cur?.id === groupId ? applyGroupMemberAdded([cur], groupId, payload)[0] : cur));
          }}
          onGroupMemberRemoved={(groupId, userId, res = {}) => {
            if (!groupId || !userId) return;
            setMyGroups((prev) => applyGroupMemberGone(prev, groupId, userId, { memberCount: res.memberCount }));
            setActiveGroup((cur) => (cur?.id === groupId ? applyGroupMemberGone([cur], groupId, userId, { memberCount: res.memberCount })[0] : cur));
            const row = res.systemMessage ? normalizeGroupMessage(res.systemMessage) : null;
            if (row?.id) {
              setGroupMessagesById((prev) => {
                const cur = prev[groupId];
                if (cur === undefined || cur.some((m) => m.id === row.id)) return prev;
                return { ...prev, [groupId]: sortMessagesChronologically([...cur, row]) };
              });
            }
          }}
          onGroupRoleChanged={(groupId, userId, role) => {
            setMyGroups((prev) => prev.map((g) => (g?.id === groupId ? applyGroupRole(g, userId, role) : g)));
            setActiveGroup((cur) => (cur?.id === groupId ? applyGroupRole(cur, userId, role) : cur));
          }}
          onRemovedGroupDismiss={async (groupId) => {
            try {
              await dismissRemovedGroup(groupId);
              setMyGroups((prev) => prev.filter((g) => g?.id !== groupId));
              setActiveGroup((cur) => (cur?.id === groupId ? null : cur));
            } catch {
              toast(t("gk.errDismiss"), "error");
            }
          }}
          friendRequests={orderedFriendRequests}
          messageRequests={orderedMessageRequests}
          onAcceptFriend={handleAcceptFriend}
          onDeclineFriend={handleDeclineFriend}
          outgoingRequests={outgoingRequests}
          onCancelFriendRequest={handleCancelFriendRequest}
          onAcceptMessageRequest={handleAcceptMessageRequest}
          onDeclineMessageRequest={handleDeclineMessageRequest}
          replyTo={replyTo}
          onClearReply={() => setReplyTo(null)}
          editingMessage={editingMessage}
          onCancelEdit={() => {
            if (editingMessage?.id) cancelMessageEdit(editingMessage.id);
            setEditingMessage(null);
          }}
          onSaveEdit={(payload) => {
            const id = payload?.id;
            const next = String(payload?.newText || "").trim();
            if (!id || !next) return;
            trackMessageEdit(id, {
              onSuccess: () => setEditingMessage((cur) => (cur?.id === id ? null : cur)),
            });
            const sock = socketRef.current;
            if (payload.conversationType === "server") {
              sock?.emit("server:channel:message:edit", {
                serverId: payload.serverId,
                channelId: payload.conversationId,
                messageId: id,
                newText: next,
              });
            } else if (payload.conversationType === "group") {
              sock?.emit("group:message:edit", {
                messageId: id,
                newText: next,
                groupId: payload.conversationId,
              });
            } else {
              sock?.emit("dm:message:edit", {
                messageId: id,
                newText: next,
                toUserId: payload.toUserId,
              });
            }
          }}
          onSendMessage={(msg) => {
            const isObj = msg && typeof msg === "object";
            const isMediaObject = isObj && (msg.type === "gif" || msg.type === "media");
            // 2.13.8: text typed with an attachment is its caption (one message, one bubble).
            const mediaCaption = isMediaObject && typeof msg.text === "string" ? msg.text.trim().slice(0, 4000) : "";
            const textPayload = isObj && msg.type === "text" ? msg.text : (!isObj ? msg : "");
            const replyMeta = isObj ? msg.replyTo : null;

            // 2.12.0: a poll from the create sheet. The server stores it and
            // echoes the message (with its tempId), so no optimistic row.
            if (isObj && msg.type === "poll" && msg.poll) {
              const tempId = `poll-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
              if (activeDmUser) {
                socketRef.current?.emit("dm:send", { toUserId: activeDmUser.id, tempId, text: "", poll: msg.poll });
              } else if (activeGroup) {
                socketRef.current?.emit("group:message", { groupId: activeGroup.id, tempId, content: "", poll: msg.poll });
              } else if (activeView === "servers" && isTextLikeChannel(activeChannel) && activeServer?.id) {
                socketRef.current?.emit("server:channel:message", {
                  serverId: activeServer.id,
                  channelId: activeChannel.id,
                  tempId,
                  content: "",
                  poll: msg.poll,
                });
              } else {
                return;
              }
              hapticSuccess();
              setReplyTo(null);
              return;
            }

            // Voice note (draft A): the outbox (lib/voiceOutbox.js) sends a note to
            // the chat it was recorded in, which may no longer be the open one when
            // the upload finishes. The composer already cleared the reply and gave
            // the haptic when Gönder was tapped, so the sends below leave the reply
            // the person may have picked since then alone.
            const voiceTgt = isMediaObject && msg.target && typeof msg.target === "object" ? msg.target : null;
            const voiceTgtOpen = !voiceTgt || (
              (voiceTgt.kind === "dm" && activeDmUser && String(activeDmUser.id) === String(voiceTgt.id)) ||
              (voiceTgt.kind === "group" && !activeDmUser && activeGroup && String(activeGroup.id) === String(voiceTgt.id)) ||
              (voiceTgt.kind === "channel" && !activeDmUser && !activeGroup && activeView === "servers" &&
                activeChannel && String(activeChannel.id) === String(voiceTgt.id))
            );
            if (voiceTgt && !voiceTgtOpen) {
              const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
              const timestamp = new Date().toISOString();
              const voiceContent = encodeVoiceContent(msg.duration || 0);
              const optimistic = {
                id: tempId,
                from: normalizeUser({
                  id: me?.id,
                  username: me?.username,
                  displayName: me?.displayName || me?.display_name,
                  avatarUrl: me?.avatarUrl || me?.avatar_url,
                  updated_at: me?.updated_at || me?.avatarVersion,
                }),
                text: voiceContent,
                mediaUrl: msg.mediaUrl,
                mediaType: "voice",
                originalName: msg.originalName,
                size: msg.size,
                duration: msg.duration,
                replyTo: replyMeta || undefined,
                timestamp,
                sending: true,
              };
              // Only append to a history that is already loaded: an empty key must
              // still load its history when the chat is opened (the echo fills it).
              const appendTo = (setter, id) => setter((prev) => (
                Array.isArray(prev[id]) ? { ...prev, [id]: [...prev[id], optimistic] } : prev
              ));
              if (voiceTgt.kind === "dm") {
                optimistic.to = { id: voiceTgt.id };
                appendTo(setDmByUserId, voiceTgt.id);
                setDmLastActivity((prev) => ({ ...prev, [voiceTgt.id]: timestamp }));
                setDmPreviews((prev) => ({ ...prev, [voiceTgt.id]: previewMediaBody({ ...optimistic, text: "" }, t) }));
                socketRef.current?.emit("dm:send", {
                  toUserId: voiceTgt.id,
                  tempId,
                  text: voiceContent,
                  mediaUrl: msg.mediaUrl,
                  mediaType: "voice",
                  mimeType: msg.mimeType,
                  size: msg.size,
                  originalName: msg.originalName,
                  duration: msg.duration,
                  replyTo: replyMeta || undefined,
                });
              } else if (voiceTgt.kind === "group") {
                appendTo(setGroupMessagesById, voiceTgt.id);
                setGroupLastActivity((prev) => ({ ...prev, [voiceTgt.id]: timestamp }));
                socketRef.current?.emit("group:message", {
                  groupId: voiceTgt.id,
                  tempId,
                  content: voiceContent,
                  mediaUrl: msg.mediaUrl,
                  mediaType: "voice",
                  duration: msg.duration,
                  replyTo: replyMeta || undefined,
                });
              } else if (voiceTgt.kind === "channel" && voiceTgt.serverId) {
                appendTo(setChannelMessagesById, voiceTgt.id);
                socketRef.current?.emit("server:channel:message", {
                  serverId: voiceTgt.serverId,
                  channelId: voiceTgt.id,
                  tempId,
                  content: voiceContent,
                  mediaUrl: msg.mediaUrl,
                  mediaType: "voice",
                  duration: msg.duration,
                  replyTo: replyMeta || undefined,
                });
              }
              return;
            }

            if (activeDmUser) {
              // Slash commands in a DM (games, /help, /user, /avatar, /poll): the
              // server answers with game/app cards, so no optimistic chat row.
              const dmSlash = isMediaObject ? "" : String(textPayload || "").trim();
              if (dmSlash && isDmSlashCommand(dmSlash)) {
                if (isNativeIOS() && isCasinoSlash(dmSlash)) {
                  toast(t("Casino games are not available in the iOS app."), "info");
                  return;
                }
                socketRef.current?.emit("dm:send", {
                  toUserId: activeDmUser.id,
                  tempId: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  text: dmSlash,
                });
                hapticSuccess();
                setReplyTo(null);
                return;
              }
              const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
              const optimisticMessage = {
                id: tempId,
                from: normalizeUser({
                  id: me?.id,
                  username: me?.username,
                  displayName: me?.displayName || me?.display_name,
                  avatarUrl: me?.avatarUrl || me?.avatar_url,
                  updated_at: me?.updated_at || me?.avatarVersion,
                }),
                to: { id: activeDmUser.id },
                text: isMediaObject ? mediaCaption : textPayload,
                mediaUrl: isMediaObject ? msg.mediaUrl : undefined,
                mediaType: isMediaObject ? msg.mediaType : undefined,
                originalName: isMediaObject ? msg.originalName : undefined,
                mediaSpoiler: isMediaObject && msg.mediaSpoiler === true ? true : undefined,
                size: isMediaObject ? msg.size : undefined,
                duration: isMediaObject ? msg.duration : undefined,
                replyTo: replyMeta || undefined,
                timestamp: new Date().toISOString(),
                sending: true,
              };
              setDmByUserId((prev) => ({
                ...prev,
                [activeDmUser.id]: [...(prev[activeDmUser.id] ?? []), optimisticMessage],
              }));
              setDmLastActivity((prev) => ({ ...prev, [activeDmUser.id]: optimisticMessage.timestamp }));
              setDmPreviews((prev) => ({
                ...prev,
                [activeDmUser.id]: isMediaObject
                  ? previewMediaBody(msg, t)
                  : maskSpoilers(String(textPayload), t("spo.mask")).slice(0, 80),
              }));
              if (isMediaObject) {
                const isVoice = msg.mediaType === "voice" || msg.mediaType === "audio";
                socketRef.current?.emit("dm:send", {
                  toUserId: activeDmUser.id,
                  tempId,
                  text: isVoice ? encodeVoiceContent(msg.duration || 0) : mediaCaption,
                  mediaUrl: msg.mediaUrl,
                  mediaType: isVoice ? "voice" : msg.mediaType,
                  spoiler: !isVoice && msg.mediaSpoiler === true ? true : undefined,
                  mimeType: msg.mimeType,
                  size: msg.size,
                  originalName: msg.originalName,
                  duration: msg.duration,
                  replyTo: replyMeta || undefined,
                });
              } else {
                socketRef.current?.emit("dm:send", {
                  toUserId: activeDmUser.id,
                  tempId,
                  text: textPayload,
                  replyTo: replyMeta || undefined,
                });
              }
              if (!voiceTgt) {
                hapticSuccess();
                setReplyTo(null);
              }
            } else if (activeGroup) {
              const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
              const textStr = isMediaObject ? "" : String(textPayload || "");
              if (isNativeIOS() && isCasinoSlash(textStr)) {
                toast(t("Casino games are not available in the iOS app."), "info");
                return;
              }
              const isCasinoCmd = isCasinoSlash(textStr);
              const optimistic = {
                id: tempId,
                from: normalizeUser({
                  id: me?.id,
                  username: me?.username,
                  displayName: me?.displayName || me?.display_name,
                  avatarUrl: me?.avatarUrl || me?.avatar_url,
                  updated_at: me?.updated_at || me?.avatarVersion,
                }),
                text: isMediaObject ? mediaCaption : textStr,
                mediaUrl: isMediaObject ? msg.mediaUrl : undefined,
                mediaType: isMediaObject ? msg.mediaType : undefined,
                originalName: isMediaObject ? msg.originalName : undefined,
                mediaSpoiler: isMediaObject && msg.mediaSpoiler === true ? true : undefined,
                size: isMediaObject ? msg.size : undefined,
                duration: isMediaObject ? msg.duration : undefined,
                replyTo: replyMeta || undefined,
                timestamp: new Date().toISOString(),
                sending: true,
              };
              // Don't flash "/bj 100" as a chat row, casino board arrives via game:*
              if (!isCasinoCmd) {
                setGroupMessagesById((prev) => ({
                  ...prev,
                  [activeGroup.id]: [...(prev[activeGroup.id] ?? []), optimistic],
                }));
                setGroupLastActivity((prev) => ({ ...prev, [activeGroup.id]: optimistic.timestamp }));
              } else {
                setGroupLastActivity((prev) => ({ ...prev, [activeGroup.id]: optimistic.timestamp }));
              }
              setGroupPreviews((prev) => ({
                ...prev,
                [activeGroup.id]: formatGroupPreviewFromMsg(
                  {
                    from: { username: me?.username || t("You"), displayName: me?.displayName || me?.display_name || null },
                    text: isMediaObject ? mediaCaption : textStr,
                    mediaType: isMediaObject ? msg.mediaType : undefined,
                    mediaUrl: isMediaObject ? msg.mediaUrl : undefined,
                  },
                  t
                ) || `${me?.username || t("You")}: ${maskSpoilers(String(textStr), t("spo.mask")).slice(0, 60)}`,
              }));
              if (isMediaObject) {
                const isVoice = msg.mediaType === "voice" || msg.mediaType === "audio";
                socketRef.current?.emit("group:message", {
                  groupId: activeGroup.id,
                  tempId,
                  content: isVoice ? encodeVoiceContent(msg.duration || 0) : mediaCaption,
                  mediaUrl: msg.mediaUrl,
                  mediaType: isVoice ? "voice" : msg.mediaType,
                  spoiler: !isVoice && msg.mediaSpoiler === true ? true : undefined,
                  duration: msg.duration,
                  replyTo: replyMeta || undefined,
                });
              } else {
                socketRef.current?.emit("group:message", {
                  groupId: activeGroup.id,
                  tempId,
                  content: textStr,
                  replyTo: replyMeta || undefined,
                });
              }
              if (!voiceTgt) {
                hapticSuccess();
                setReplyTo(null);
              }
            } else if (activeView === "servers" && isTextLikeChannel(activeChannel) && activeServer?.id) {
              const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
              const textStr = isMediaObject ? "" : String(textPayload || "");
              if (isNativeIOS() && isCasinoSlash(textStr)) {
                toast(t("Casino games are not available in the iOS app."), "info");
                return;
              }
              const isCasinoCmd = !isMediaObject && isCasinoSlash(textStr);
              if (!isCasinoCmd) {
                const optimistic = {
                  id: tempId,
                  from: normalizeUser({
                    id: me?.id,
                    username: me?.username,
                    displayName: me?.displayName || me?.display_name,
                    avatarUrl: me?.avatarUrl || me?.avatar_url,
                    updated_at: me?.updated_at || me?.avatarVersion,
                  }),
                  text: isMediaObject ? mediaCaption : textStr,
                  mediaUrl: isMediaObject ? msg.mediaUrl : undefined,
                  mediaType: isMediaObject ? msg.mediaType : undefined,
                  originalName: isMediaObject ? msg.originalName : undefined,
                mediaSpoiler: isMediaObject && msg.mediaSpoiler === true ? true : undefined,
                  size: isMediaObject ? msg.size : undefined,
                  duration: isMediaObject ? msg.duration : undefined,
                  replyTo: replyMeta || undefined,
                  timestamp: new Date().toISOString(),
                  sending: true,
                };
                setChannelMessagesById((prev) => ({
                  ...prev,
                  [activeChannel.id]: [...(prev[activeChannel.id] ?? []), optimistic],
                }));
              }
              if (isMediaObject) {
                const isVoice = msg.mediaType === "voice" || msg.mediaType === "audio";
                socketRef.current?.emit("server:channel:message", {
                  serverId: activeServer.id,
                  channelId: activeChannel.id,
                  tempId,
                  content: isVoice ? encodeVoiceContent(msg.duration || 0) : mediaCaption,
                  mediaUrl: msg.mediaUrl,
                  mediaType: isVoice ? "voice" : msg.mediaType,
                  spoiler: !isVoice && msg.mediaSpoiler === true ? true : undefined,
                  duration: msg.duration,
                  replyTo: replyMeta || undefined,
                });
              } else {
                socketRef.current?.emit("server:channel:message", {
                  serverId: activeServer.id,
                  channelId: activeChannel.id,
                  tempId,
                  content: textStr,
                  replyTo: replyMeta || undefined,
                });
              }
              if (!voiceTgt) {
                hapticSuccess();
                setReplyTo(null);
              }
            }
          }}
          onVoiceCall={() => {
            if (groupCall?.isInCall) return;
            // Only hijack when the banner is for the currently open group chat.
            if (
              activeGroup &&
              groupCall?.activeCallBanner?.groupId === activeGroup.id
            ) {
              groupCall.joinActiveCall(groupCall.activeCallBanner);
              return;
            }
            if (activeDmUser && call?.startCall) call.startCall(activeDmUser, "voice");
          }}
          onVideoCall={() => {
            if (groupCall?.isInCall) return;
            if (
              activeGroup &&
              groupCall?.activeCallBanner?.groupId === activeGroup.id
            ) {
              groupCall.joinActiveCall(groupCall.activeCallBanner);
              return;
            }
            if (activeDmUser && call?.startCall) call.startCall(activeDmUser, "video");
          }}
          onStartCall={(user, type = "voice") => {
            if (groupCall?.isInCall) return;
            if (user && call?.startCall) call.startCall(user, type);
          }}
          onStartGroupCallFromCalls={(group, type = "voice") => {
            if (!group?.id || !groupCall) return;
            if (groupCall.isInCall) return;
            const banner = groupCall.activeCallBanner;
            if (banner?.groupId === group.id) {
              groupCall.joinActiveCall(banner);
              return;
            }
            const full = sortedGroups.find((g) => g.id === group.id) || group;
            const memberIds = full.memberIds || full.members?.map((m) => m.id) || [];
            groupCall.startGroupCall(full.id, type, memberIds);
          }}
          onGroupVoiceCall={() => {
            if (!activeGroup || !groupCall) return;
            if (groupCall.isInCall && groupCall.activeGroupId === activeGroup.id) return;
            const banner = groupCall.activeCallBanner;
            if (banner?.groupId === activeGroup.id) {
              groupCall.joinActiveCall(banner);
              return;
            }
            const memberIds = activeGroup.memberIds || activeGroup.members?.map((m) => m.id) || [];
            groupCall.startGroupCall(activeGroup.id, "voice", memberIds);
          }}
          onGroupVideoCall={() => {
            if (!activeGroup || !groupCall) return;
            if (groupCall.isInCall && groupCall.activeGroupId === activeGroup.id) return;
            const banner = groupCall.activeCallBanner;
            if (banner?.groupId === activeGroup.id) {
              groupCall.joinActiveCall(banner);
            } else {
              const memberIds = activeGroup.memberIds || activeGroup.members?.map((m) => m.id) || [];
              groupCall.startGroupCall(activeGroup.id, "video", memberIds);
            }
          }}
          activeCallBanner={groupCall?.activeCallBanner}
          isInGroupVoiceRoom={Boolean(
            groupCall?.isInCall && activeGroup && groupCall.activeGroupId === activeGroup.id
          )}
          onLeaveVoiceRoom={() => groupCall?.leaveCall?.()}
          onJoinActiveCall={() => {
            if (call?.mode === "incoming" && call?.peer?.id && call.peer.id === activeDmUser?.id) {
              call.acceptIncoming?.();
              return;
            }
            if (!activeGroup || !groupCall?.activeCallBanner) return;
            groupCall.joinActiveCall(groupCall.activeCallBanner);
          }}
          onDismissActiveBanner={groupCall?.dismissActiveBanner}
          notifPermission={notifPermission}
          onRequestNotifPermission={handleRequestNotifPermission}
          socketConnected={isConnected}
          onTypingDmStart={emitTypingDmStart}
          onTypingDmStop={emitTypingDmStop}
          onTypingGroupStart={emitTypingGroupStart}
          onTypingGroupStop={emitTypingGroupStop}
          onTypingChannelStart={emitTypingChannelStart}
          onTypingChannelStop={emitTypingChannelStop}
        >
          <MessageList
            messages={dmMessages}
            currentUser={me}
            me={me}
            friends={friends}
            onlineUsers={onlineUsers}
            onStartDm={listStartDm}
            onStartCall={listStartCall}
            onReply={listReply}
            editingMessageId={editingMessage?.id || null}
            onStartEdit={listStartEdit}
            onJoinActiveCall={listJoinActiveCall}
            onDismissActiveBanner={groupCall?.dismissActiveBanner}
            socket={socketRef.current}
            activeGroup={activeGroup}
            activeDmUser={activeDmUser}
            activeChannel={activeView === "servers" ? activeChannel : null}
            activeServer={activeView === "servers" ? activeServer : null}
            canManageMessages={
              activeView === "servers" &&
              Boolean(activeServer) &&
              (activeServer.isOwner ||
                channelHasPermission(activeServer, activeChannel?.id, "MANAGE_MESSAGES", activeChannelPerms))
            }
            loading={Boolean(
              (activeDmUser && dmByUserId[activeDmUser.id] === undefined) ||
                (activeGroup && groupMessagesById[activeGroup.id] === undefined) ||
                (activeView === "servers" &&
                  isTextLikeChannel(activeChannel) &&
                  channelMessagesById[activeChannel.id] === undefined)
            )}
            loadError={dmHistoryFailed}
            onRetryLoad={listRetryLoad}
            unreadCount={
              activeMark
                ? activeMark.count
                : unreadMarker && activeMarkKey && unreadMarker.key === activeMarkKey
                  ? unreadMarker.count
                  : 0
            }
            unreadFromId={
              activeMark
                ? activeMark.fromId
                : unreadMarker && activeMarkKey && unreadMarker.key === activeMarkKey
                  ? unreadMarker.fromId || null
                  : null
            }
            unreadMarked={Boolean(activeMark)}
            unreadSince={activeMark?.fromAt || null}
            onMarkRead={markActiveChatRead}
            onMarkUnread={activeMarkTarget ? markActiveMessageUnread : null}
          />
        </AppLayout>
        </OnboardingProvider>
        {(callUiReady || (uiCall?.mode && uiCall.mode !== "idle") || groupCall?.isInCall || groupCall?.incomingCall) ? (
          <Suspense fallback={null}>
            <CallOverlay call={uiCall} groupCall={groupCall} me={me} groupName={activeGroup?.name || ""} onReturnToCall={returnToCall} socket={socketApi} />
            <GroupCallIncomingModal
              incomingCall={groupCall?.incomingCall}
              onAccept={(groupId, callType, fromUser) => groupCall?.acceptGroupCall(groupId, callType, fromUser)}
              onDecline={(groupId, fromUserId, fromUser, callType) => groupCall?.declineCall(groupId, fromUserId, fromUser, callType)}
            />
          </Suspense>
        ) : null}
        {call?.handoff?.incoming || call?.handoff?.received ? (
          <Suspense fallback={null}>
            <CallHandoffHost call={call} />
          </Suspense>
        ) : null}
        <CallTapCard
          card={callTapCard}
          onClose={() => setCallTapCard(null)}
          onJoin={async (presets) => {
            const card = callTapCard;
            setCallTapCard(null);
            if (!card?.groupId) return;
            // #31 presets: applied once the call is up (the hook primes mic/camera from the call type).
            const applyPresets = () => window.setTimeout(() => {
              const gc = groupCallRef.current;
              if (!gc?.isInCall || !presets) return;
              if (presets.micOn === Boolean(gc.isMuted)) gc.toggleMute?.();
              if (presets.cameraOn !== Boolean(gc.isCameraOn)) gc.toggleCamera?.();
            }, 400);
            const ic = groupCallRef.current?.incomingCall;
            if (ic?.groupId === card.groupId) {
              await groupCallRef.current?.acceptGroupCall?.(ic.groupId, ic.callType, ic.fromUser);
              applyPresets();
              return;
            }
            const banner = groupCallRef.current?.activeCallBanner;
            if (banner?.groupId === card.groupId) {
              await groupCallRef.current?.joinActiveCall?.(banner);
              applyPresets();
            } else setCallTapCard({ ...card, kind: "ended", reason: "group" });
          }}
          onMessage={() => {
            const card = callTapCard;
            setCallTapCard(null);
            if (card?.peerId) {
              const friend = friendsRef.current.find((f) => f.id === card.peerId) || card.peer || { id: card.peerId, username: card.peerName || t("User") };
              handleOpenDm(friend);
            } else if (card?.groupId) navigate(groupPath(card.groupId));
          }}
          onCallBack={() => {
            const card = callTapCard;
            setCallTapCard(null);
            if (!card?.peerId) return;
            const friend =
              friendsRef.current.find((f) => f.id === card.peerId) || { id: card.peerId, username: card.peerName || t("User") };
            callRef.current?.startCall?.(friend, card.callType === "video" ? "video" : "voice");
          }}
        />
        {me?.id && (anyVoiceLive || adaHostSeen) ? (
          <Suspense fallback={null}>
            <AdaCallHost
              call={uiCall}
              groupCall={groupCall}
              serverVoice={serverVoice}
              me={me}
              groups={myGroups}
              servers={myServers}
              pathname={location.pathname}
              navigate={navigate}
              onReturnToCall={returnToCall}
              onCallBack={(peer, callType) => {
                if (!peer?.id) return;
                const friend = friendsRef.current.find((f) => String(f.id) === String(peer.id)) || peer;
                callRef.current?.startCall?.(friend, callType === "video" ? "video" : "voice");
              }}
            />
          </Suspense>
        ) : null}
        <GlassConfirmHost />
        {me?.id ? (
          <ChatSheetsHost
            getSocket={() => socketRef.current}
            friends={friends}
            groups={sortedGroups}
            activeServer={activeView === "servers" ? activeServer : null}
          />
        ) : null}
        {(IOS_NATIVE || isNativePushPlatform()) && me?.id ? (
          <Suspense fallback={null}>
            <IosPushPermissionPrompt enabled onAllow={handleRequestNotifPermission} />
          </Suspense>
        ) : null}
        {me?.id ? <ReengageBridge socket={socketApi} serverVoice={serverVoice} /> : null}
        {/* Doğrudan ses linki: "Kanala geç?" + "Selin bağlantıyla katıldı" (components/servers/voiceLink). */}
        {me?.id ? (
          <Suspense fallback={null}>
            <VoiceLinkHost
              socket={socketApi}
              serverVoice={serverVoice}
              meId={me.id}
              prompt={voiceLinkSwitch}
              onSwitch={() => {
                const p = voiceLinkSwitch;
                setVoiceLinkSwitch(null);
                if (p?.channel) enterVoiceFromLink(p.serverId, p.channel, p.micMuted);
              }}
              onStay={() => setVoiceLinkSwitch(null)}
            />
          </Suspense>
        ) : null}
        {/* Server events: window, reminder cards, notification buttons (components/servers/events). */}
        {me?.id ? (
          <Suspense fallback={null}>
            <ServerEventsHost socket={socketApi} serverVoice={serverVoice} navigate={navigate} servers={myServers} me={me} />
          </Suspense>
        ) : null}
        {/* Geçici sesli odalar: opening, the owner's room settings, room cards (components/servers/tempRooms). */}
        {me?.id ? (
          <Suspense fallback={null}>
            <TempRoomHost socket={socketApi} serverVoice={serverVoice} servers={myServers} me={me} onRoomReady={handleTempRoomReady} />
          </Suspense>
        ) : null}
        {/* Browser voice layer: "Sesi aç", mic lost, other tab, peer health (lib/voicePlayback.js). */}
        {me?.id ? <VoiceStabilityLayer call={call} groupCall={groupCall} serverVoice={serverVoice} socket={socketApi} /> : null}
        {me?.id && heardAboutAsk ? (
          <Suspense fallback={null}>
            <HeardAboutPrompt userId={me.id} />
          </Suspense>
        ) : null}
      </div>
    </>
  );
}
