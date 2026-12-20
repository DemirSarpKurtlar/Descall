import { memo, useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo, useSyncExternalStore, useId } from "react";
import { createPortal } from "react-dom";
import { pastedImageFile } from "../../lib/clipboardImage";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import {
  Send, Check, Mic, Smile,
  Plus, ImagePlus, Paperclip, Image, FileText, X, Loader2, Reply,
  Pencil, Timer, CircleHelp, Clock, AlertCircle, Gamepad2,
} from "../ui/Icon.jsx";
import { SLASH_ICONS } from "../polls/slashIconsMap";
import PollCreateSheet from "../polls/PollCreateSheet";
import BanConfirm from "../polls/BanConfirm";
import { useCompact } from "../polls/dsxShared";
import { getServerMembers } from "../../api/servers";
import { getPresenceStatus } from "../../lib/presence";
import GiphyPicker from "./GiphyPicker";
import { getToken } from "../../lib/storage";
import { apiBase } from "../../lib/nodeRouting";
import useVoiceRecorder from "../../hooks/useVoiceRecorder";
import VoiceRecorderBar from "./VoiceRecorderBar";
import { canContinue as voiceCanContinue, voiceTarget } from "../../lib/voiceRecorderModel";
import { setVoiceSender, loadVoiceOutbox } from "../../lib/voiceOutbox";
import { isVoiceMicError, voiceMicErrorCopy, voiceMicErrorToast } from "../../lib/voiceMicError";
import { useToast } from "../../context/ToastContext";
import { useLocale } from "../../context/LocaleContext";
import { formatNumber } from "../../i18n/format";
import {
  getSlashCommandsForSurface, slashInsertText, searchSlashCommands, slashMenuSections, slashQueryOf,
  slashArgState, slashNameOf, findSlashCommand, foldTr, TIMEOUT_DURATIONS, PURGE_COUNTS,
} from "../../lib/slashCommands";
import SlashCommandMenu, { SLASH_CATEGORIES, UserPicker, DurationPicker, CountPicker, optionId } from "./SlashCommandMenu";
import { GameSlashMenu, LazyGamePicker as GamePicker, preloadGamePicker, gameChatOf, useGameStarter } from "./games/GameMenus";
import { useChatGamesReady } from "./games/useChatGame";
import { COMMAND_WORDS as GAME_COMMAND_WORDS, parseCommand as parseGameCommand, slashQuery as gameSlashQuery, commandsFor as gameCommandsFor } from "../../lib/chatGames/model";
import { hapticWarning } from "../../lib/fluid/haptics";
import { PERM_BITS } from "../../lib/serverPermissions";
import { useChannelPerms, channelHasPermission, channelPermsKnown } from "../../lib/channelPermissions";
import { displayText } from "../../lib/profanity";
import useGlassUi from "../../hooks/useGlassUi";
import { framerSpring, REDUCED_MOTION_FADE, SPRINGS } from "../../lib/fluid/springs";
import { hapticImpactLight } from "../../lib/fluid/haptics";
import { getComposerInput, registerComposerInput } from "../../lib/composerFocus";
import { composerDeviceClass, maxComposerHeight, composerHeight, shouldSendOnEnter, isImeEnter, shouldSendOnLineBreakInput, heldBoxHeight, growMeasureNeeded } from "../../lib/composerGrow";
import { setActivityFlag } from "../../lib/updateTiming";
import { EMOJI_CATEGORIES, searchEmojis } from "../../lib/emojiCatalog";
import { ExpressionSearch, ExpressionTabs, PickerFooter, ServerEmojiSections, StickerPacks } from "./expressions/ExpressionPicker";
import { DESCALL_EMOJI, DESCALL_STICKERS, HELLO_STICKER_TOKEN } from "../../lib/descallStickers";

const waveSticker = DESCALL_STICKERS.find((st) => st.token === HELLO_STICKER_TOKEN) || null;
import { draftKeyFor, readDraft, writeDraft, setDraftOwner } from "../../lib/messageDrafts";
import useComposerFormat from "./spoiler/ComposerFormat.jsx";
import { canSpoilerMedia, isSpoilerName } from "../../lib/spoiler.js";
import { channelDisplayName, serverDisplayName } from "../../lib/serverL10n.js";
import { CHAT_UPLOAD_MAX_MB, checkChatFile, uploadChatFile, uploadErrorKey } from "../../lib/chatUpload";
import { decodeRoleMentions, encodeRoleMentions, registerRoles, roleSuggestions } from "../../lib/roleMentions";
import {
  getScheduledSnapshot, openScheduleSheet, pendingFor, scheduleTarget, subscribeScheduled, SCHEDULE_SENT_EVENT,
} from "../../lib/scheduledMessages";



/** "5 min" / "5 dk." (Intl unit names in the UI language). */
/** Arrow keys in the emoji grid (roving tabindex): Left/Right step, Up/Down go to the
 * nearest button in the next / previous row, Home/End jump to the ends. */
function emojiGridStep(items, i, key) {
  if (key === "ArrowRight") return Math.min(items.length - 1, i + 1);
  if (key === "ArrowLeft") return Math.max(0, i - 1);
  if (key === "Home") return 0;
  if (key === "End") return items.length - 1;
  const r = items[i].getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const down = key === "ArrowDown";
  let best = -1;
  let bestDy = Infinity;
  let bestDx = Infinity;
  items.forEach((el, j) => {
    const b = el.getBoundingClientRect();
    const dy = down ? b.top - r.top : r.top - b.top;
    if (dy <= 2) return;
    const dx = Math.abs(b.left + b.width / 2 - cx);
    if (dy < bestDy - 2 || (Math.abs(dy - bestDy) <= 2 && dx < bestDx)) {
      best = j;
      bestDy = dy;
      bestDx = dx;
    }
  });
  return best < 0 ? i : best;
}

/** Popups opened from the keyboard (or on a desktop) take focus; a tap on a phone does not
 * (focusing a button there would close the on-screen keyboard). */
function popupTakesFocus(event) {
  if (event?.detail === 0) return true;
  try {
    return Boolean(window.matchMedia?.("(pointer: fine)").matches);
  } catch {
    return false;
  }
}

function formatSlowmode(seconds, locale) {
  const n = Math.max(0, Math.floor(Number(seconds) || 0));
  if (!n) return "";
  const unit = (value, u) => formatNumber(value, locale, { style: "unit", unit: u, unitDisplay: "short" });
  if (n >= 3600) return unit(Math.round(n / 3600), "hour");
  if (n >= 60) return unit(Math.round(n / 60), "minute");
  return unit(n, "second");
}

function MessageComposer({
  onSend,
  disabled = false,
  activeDmUser,
  activeGroup,
  activeChannel = null,
  activeServer = null,
  onTypingDmStart,
  onTypingDmStop,
  onTypingGroupStart,
  onTypingGroupStop,
  onTypingChannelStart,
  onTypingChannelStop,
  replyTo = null,
  onClearReply,
  editingMessage = null,
  onCancelEdit,
  onSaveEdit,
  me = null,
  onlineUsers = [],
  recentMessages = [],
  // Emoji panel "Dürt" quick button: (onSent) => element, only for a 1:1 friend DM (ChatPanel).
  pokeQuick = null,
  giftAction = null,
}) {
  const { t, locale } = useLocale();
  const { toast } = useToast();
  const glass = useGlassUi();
  const reduceMotion = useReducedMotion();
  // Critically damped spring (ζ = 1, response 0.35s). Reduced motion is a fade.
  const replyStripTransition = !glass
    ? { duration: 0.16 }
    : (reduceMotion ? REDUCED_MOTION_FADE : framerSpring(SPRINGS.default));
  // Cancel sits outside the field. preventDefault keeps the textarea focused
  // so the iOS keyboard stays up while the strip springs out.
  const keepComposerFocus = (event) => {
    event.preventDefault();
  };
  const [message, setMessage] = useState("");
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  // Picker tabs (server emoji draft C): Emoji / Çıkartma, one search field, hovered item footer.
  const [pickerTab, setPickerTab] = useState("emoji");
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerHover, setPickerHover] = useState(null);
  useEffect(() => {
    if (showEmojiPicker) return;
    setPickerQuery("");
    setPickerHover(null);
  }, [showEmojiPicker]);
  const exprServerId = activeChannel?.id ? activeServer?.id || activeChannel?.serverId || null : null;
  const exprServerName = exprServerId && activeServer ? serverDisplayName(activeServer) : "";
  const [showAttachmentMenu, setShowAttachmentMenu] = useState(false);
  const gamesOnRef = useRef(false);
  const [showGiphy, setShowGiphy] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const slashMenuRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [pendingAttach, setPendingAttach] = useState(null);
  // Upload in flight (polish messaging-21): { name, progress 0..1 }, cancelled through the controller.
  const [uploadInfo, setUploadInfo] = useState(null);
  const uploadAbortRef = useRef(null);
  const uploadErrorTimerRef = useRef(0);
  const [dragOver, setDragOver] = useState(false);
  // Whole-chat drop zone (polish messaging-13): the open chat's rect while files are dragged over it.
  const [panelDrop, setPanelDrop] = useState(null);
  // Smart update timing (2.11.0): unsent text, a recording or an upload holds any restart/reload.
  const activityKeyRef = useRef(`composer:${Math.random().toString(36).slice(2, 9)}`);
  // Voice note (draft A): lib/voiceRecorderModel.js + hooks/useVoiceRecorder.js. A take is
  // kept per chat (and per account) when the chat changes; the outbox sends it.
  const voiceStashKey = (() => {
    const key = draftKeyFor({ dmUserId: activeDmUser?.id, groupId: activeGroup?.id, channelId: activeChannel?.id });
    return key ? `${me?.id || "anon"}|${key}` : null;
  })();
  const onVoiceMicErrorRef = useRef(null);
  const voice = useVoiceRecorder({
    stashKey: voiceStashKey,
    onMicError: (err, opts) => onVoiceMicErrorRef.current?.(err, opts),
  });
  const voicePhase = voice.state.phase;
  const voiceOn = voicePhase !== "idle";
  const composerBusy = Boolean(message.trim()) || uploading || voiceOn || Boolean(pendingAttach);
  useEffect(() => {
    setActivityFlag(activityKeyRef.current, composerBusy);
  }, [composerBusy]);
  useEffect(() => () => setActivityFlag(activityKeyRef.current, false), []);
  const [sendFlash, setSendFlash] = useState(false);
  const [slowmodeUntil, setSlowmodeUntil] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const slowmodeSeconds = Math.max(0, Math.floor(Number(activeChannel?.slowmodeSeconds) || 0));
  const slowmodeLabel = formatSlowmode(slowmodeSeconds, locale);
  // Channel-level bits (overwrites), not the server-wide flags (server audit P2 / DF-4).
  const inServerChannel = Boolean(activeChannel?.id && activeServer);
  const chanPerms = useChannelPerms(null, inServerChannel ? activeServer?.id : null);
  const chanCan = (key) => channelHasPermission(activeServer, activeChannel?.id, key, chanPerms);
  const bypassSlowmode = inServerChannel && Boolean(activeServer?.isOwner || chanCan("MANAGE_MESSAGES"));
  const canAttachHere = !inServerChannel || chanCan("ATTACH_FILES");
  const canVoiceHere = !inServerChannel || chanCan("SEND_VOICE_MESSAGES");
  const channelFlagsKnown = inServerChannel && channelPermsKnown(chanPerms, activeChannel?.id);
  const slowmodeRemaining = Math.max(0, Math.ceil((slowmodeUntil - nowTick) / 1000));
  const slowmodeBlocked = Boolean(activeChannel?.id) && !bypassSlowmode && slowmodeRemaining > 0;
  const inputRef = useRef(null);
  const messageRef = useRef("");
  // Messaging phase 5: roles picked from the @ list, "@Rol adı" in the field, `<@&id>` on the wire.
  const pickedRolesRef = useRef(new Map());
  const editStashRef = useRef(null);
  const editIdRef = useRef(null);
  const fileInputRef = useRef(null);
  const imageInputRef = useRef(null);
  const typingTimerRef = useRef(null);
  const isTypingRef = useRef(false);
  const attachBtnRef = useRef(null);
  const emojiBtnRef = useRef(null);
  const emojiPickerRef = useRef(null);
  const attachMenuRef = useRef(null);
  const popupFocusRef = useRef(false);
  const popupIds = useId();
  const emojiPopupId = `${popupIds}-emoji`;
  const attachPopupId = `${popupIds}-attach`;
  const suggestId = `${popupIds}-suggest`;
  const sendingRef = useRef(false);

  messageRef.current = message;

  // Drafts (messaging phase 4): one per conversation, kept across chat
  // switches, reloads and restarts (lib/messageDrafts). Edit mode never
  // saves: the field then holds the message being edited, the draft waits
  // in editStashRef.
  const draftKey = draftKeyFor({ dmUserId: activeDmUser?.id, groupId: activeGroup?.id, channelId: activeChannel?.id });
  const draftKeyRef = useRef(null);
  const draftTimerRef = useRef(0);
  const flushDraft = useCallback(() => {
    clearTimeout(draftTimerRef.current);
    draftTimerRef.current = 0;
    const key = draftKeyRef.current;
    if (!key || editIdRef.current) return;
    writeDraft(key, messageRef.current);
  }, []);
  const pendingAttachRef = useRef(null);
  pendingAttachRef.current = pendingAttach;
  const resetStagedForChatSwitch = () => {
    const staged = pendingAttachRef.current;
    if (staged?.previewUrl) URL.revokeObjectURL(staged.previewUrl);
    setPendingAttach(null);
    try { uploadAbortRef.current?.abort(); } catch { /* ignore */ }
    uploadAbortRef.current = null;
    setUploading(false);
    setUploadInfo(null);
    clearTimeout(uploadErrorTimerRef.current);
    setUploadError("");
    // A voice note being recorded or previewed stays with the chat we left
    // (useVoiceRecorder parks it); it is never sent to the next chat.
  };
  const showUploadError = (text) => {
    clearTimeout(uploadErrorTimerRef.current);
    setUploadError(text);
    uploadErrorTimerRef.current = window.setTimeout(() => setUploadError(""), 6000);
  };
  useLayoutEffect(() => {
    if (me?.id) setDraftOwner(me.id);
    const prev = draftKeyRef.current;
    if (prev === draftKey) return;
    clearTimeout(draftTimerRef.current);
    draftTimerRef.current = 0;
    if (prev) {
      writeDraft(prev, editIdRef.current ? editStashRef.current ?? "" : messageRef.current);
      // The edit (if any) belongs to the chat we leave: do not restore its stash here.
      editStashRef.current = null;
      // A staged or uploading file belongs to the chat we leave (polish messaging-01):
      // it used to stay and went to the next chat on Enter.
      resetStagedForChatSwitch();
    }
    draftKeyRef.current = draftKey;
    setMessage(readDraft(draftKey));
  }, [draftKey, me?.id]);
  useEffect(() => {
    if (editIdRef.current || !draftKeyRef.current) return undefined;
    clearTimeout(draftTimerRef.current);
    draftTimerRef.current = window.setTimeout(flushDraft, 250);
    return undefined;
  }, [message, flushDraft]);
  // Scheduled sending (messaging phase 4): this chat's pending count, the
  // sheet (from the + menu or a long press / right click on Send), and
  // clearing the field once its text was scheduled.
  const schedTarget = scheduleTarget({ activeDmUser, activeGroup, activeChannel, activeServer });
  // Screen readers name the field after the conversation ("Message Ayşe", "Message #general");
  // the placeholder alone is not read once there is text.
  const composerTarget = activeDmUser
    ? activeDmUser.displayName || activeDmUser.display_name || activeDmUser.username || ""
    : activeGroup
      ? activeGroup.name || ""
      : activeChannel?.name
        ? `#${channelDisplayName(activeChannel)}`
        : "";
  const composerLabel = composerTarget ? t("a11y.chat.composerTo", { name: composerTarget }) : t("Message");
  const scheduledAll = useSyncExternalStore(subscribeScheduled, getScheduledSnapshot, getScheduledSnapshot);
  const scheduledHere = schedTarget ? pendingFor(scheduledAll, schedTarget.convType, schedTarget.convId).length : 0;
  const openSchedule = useCallback((mode = "new") => {
    if (!schedTarget) return;
    setShowAttachmentMenu(false);
    const isNew = mode === "new";
    // Messaging phase 5: an attachment already staged here goes with the schedule (image or file, not voice).
    const staged = isNew && pendingAttach?.mediaUrl && ["image", "video", "document", "file"].includes(pendingAttach.mediaType)
      ? { url: pendingAttach.mediaUrl, name: pendingAttach.originalName || "", size: pendingAttach.size || 0, mediaType: pendingAttach.mediaType, previewUrl: pendingAttach.previewUrl || null, ...(pendingAttach.mediaSpoiler ? { spoiler: true } : {}) }
      : null;
    openScheduleSheet({
      mode,
      target: schedTarget,
      text: isNew ? messageRef.current : "",
      fromComposer: isNew,
      draftKey: draftKeyRef.current,
      attachment: staged,
      rolePicks: isNew ? [...pickedRolesRef.current] : [],
    });
  }, [schedTarget, pendingAttach]);
  useEffect(() => {
    const onSent = (e) => {
      if (e?.detail?.draftKey && e.detail.draftKey === draftKeyRef.current) setMessage("");
      // Messaging phase 5: the staged attachment went with the schedule.
      if (e?.detail?.attachment && e.detail.draftKey === draftKeyRef.current) {
        setPendingAttach((cur) => {
          if (cur?.previewUrl) URL.revokeObjectURL(cur.previewUrl);
          return null;
        });
      }
    };
    window.addEventListener(SCHEDULE_SENT_EVENT, onSent);
    return () => window.removeEventListener(SCHEDULE_SENT_EVENT, onSent);
  }, []);
  const sendHoldRef = useRef(0);
  const sendHeldRef = useRef(false);

  useEffect(() => {
    const onHide = () => flushDraft();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      flushDraft();
    };
  }, [flushDraft]);

  useEffect(() => {
    if (!glass) return undefined;
    const id = editingMessage?.id || null;
    if (id && editIdRef.current !== id) {
      if (editIdRef.current == null) editStashRef.current = messageRef.current;
      editIdRef.current = id;
      // Role mentions read "@Rol adı" while editing (messaging phase 5).
      const decoded = decodeRoleMentions(editingMessage.text || "");
      for (const [name, roleId] of decoded.picked) pickedRolesRef.current.set(name, roleId);
      const text = decoded.text;
      setMessage(text);
      let timer = 0;
      const place = () => {
        const el = inputRef.current;
        if (!el) return;
        el.focus({ preventScroll: true });
        const end = el.value.length;
        try { el.setSelectionRange(end, end); } catch { /* ignore */ }
      };
      const frame = requestAnimationFrame(place);
      timer = window.setTimeout(place, 60);
      return () => {
        cancelAnimationFrame(frame);
        window.clearTimeout(timer);
      };
    }
    if (!id && editIdRef.current) {
      editIdRef.current = null;
      const stash = editStashRef.current;
      editStashRef.current = null;
      if (stash != null) setMessage(stash);
      const frame = requestAnimationFrame(() => {
        inputRef.current?.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
  }, [glass, editingMessage]);

  // 3.0.0 (A2 §4.5): no autofocus when a chat opens, on any device. Only
  // "Yanıtla" focuses the field; MessageList does that inside the tap
  // (focusComposerForReply) so iOS opens the keyboard. This effect is the
  // fallback for replies started from a keyboard shortcut / desktop menu.
  useEffect(() => {
    if (!replyTo?.id) return;
    const el = inputRef.current;
    if (!el || document.activeElement === el) return;
    try { el.focus({ preventScroll: true }); } catch { /* ignore */ }
  }, [replyTo?.id]);

  // Reply focus registry (lib/composerFocus).
  // Latest keydown handler and the last Enter keydown, for the soft-keyboard
  // newline path below (the listener is native, attached once per textarea).
  const keyDownRef = useRef(null);
  const lastEnterRef = useRef(null);
  const lineBreakCleanupRef = useRef(null);
  // Spoiler (draft A): format bar / keys / right-click menu need the element itself.
  const [formatEl, setFormatEl] = useState(null);
  const composerFormat = useComposerFormat({ inputEl: formatEl, setMessage, disabled: Boolean(disabled) });
  const setInputEl = useCallback((el) => {
    lineBreakCleanupRef.current?.();
    lineBreakCleanupRef.current = null;
    inputRef.current = el;
    setFormatEl(el);
    if (!el) return;
    registerComposerInput(el);
    // Samsung Keyboard / composing Gboard commit the send key as "\n" text
    // (keydown 229), which skipped Enter-to-send and grew the field instead.
    const onBeforeInput = (event) => {
      let coarse = false;
      try { coarse = window.matchMedia("(pointer: coarse)").matches; } catch { /* old engine */ }
      if (!shouldSendOnLineBreakInput(event.inputType, { lastEnter: lastEnterRef.current, now: Date.now(), coarse })) return;
      let prevented = false;
      composingRef.current = false;
      keyDownRef.current?.({
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        shiftKey: false,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        isComposing: false,
        nativeEvent: { isComposing: false, keyCode: 13 },
        target: el,
        currentTarget: el,
        preventDefault: () => { prevented = true; },
        stopPropagation: () => {},
      });
      if (prevented) event.preventDefault();
    };
    el.addEventListener("beforeinput", onBeforeInput);
    lineBreakCleanupRef.current = () => el.removeEventListener("beforeinput", onBeforeInput);
  }, []);

  // IME composition (Japanese/Chinese/Korean, dead keys): Enter commits the
  // candidate and must never send.
  const composingRef = useRef(false);

  // 3.0.0 (A2 §4.4): auto-grow to 5 lines (iPhone) / 8 (iPad) / 120 px
  // (desktop), then scroll inside. The extra height is published as
  // --composer-grow so the floating glass list keeps its last line visible.
  const composerDevice = useMemo(() => {
    let coarse = false;
    try { coarse = Boolean(window.matchMedia?.("(any-pointer: coarse)").matches); } catch { /* ignore */ }
    return composerDeviceClass({ glass, coarse });
  }, [glass]);
  const growRef = useRef({ host: null, value: null });
  const growMeasuredRef = useRef(null); // { text, scroll, device, width } of the last full measure
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el || typeof window === "undefined") return;
    // Typing at the end of a field that still fits (same width, so the lines
    // wrap the same): one layout read instead of the collapse-and-measure
    // below (lib/composerGrow growMeasureNeeded).
    const lastMeasure = growMeasuredRef.current;
    if (!growMeasureNeeded({ prev: lastMeasure, text: message, device: composerDevice }) && el.clientWidth === lastMeasure.width && el.scrollHeight <= el.clientHeight) {
      growMeasuredRef.current = { ...lastMeasure, text: message };
      return;
    }
    const cs = window.getComputedStyle(el);
    const lineHeight = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 16) * 1.5;
    const paddingY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const borderY = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    const minHeight = parseFloat(cs.minHeight) || 0;
    const maxHeight = maxComposerHeight({ device: composerDevice, lineHeight, paddingY, borderY });
    const prevScroll = el.scrollTop;
    // Measuring collapses the field to one line for a forced layout. Hold its
    // box at the current height meanwhile: where the composer is in the flow
    // (iPad, desktop), the chat list above would grow for that layout and the
    // browser would clamp its scrollTop, leaving the newest message under the
    // composer and the list unpinned after the next keystroke (Nov 2026).
    const box = el.parentElement;
    const heldMin = box ? box.style.minHeight : "";
    if (box) box.style.minHeight = `${heldBoxHeight(box.getBoundingClientRect().height, window.getComputedStyle(box))}px`;
    el.style.height = "auto";
    const { height, scroll } = composerHeight({ scrollHeight: el.scrollHeight, minHeight, maxHeight, borderY });
    const measuredWidth = el.clientWidth; // same layout as the read above
    el.style.height = `${height}px`;
    if (box) box.style.minHeight = heldMin;
    el.style.maxHeight = `${maxHeight}px`;
    el.style.overflowY = scroll ? "auto" : "hidden";
    growMeasuredRef.current = { text: typeof message === "string" ? message : "", scroll, device: composerDevice, width: measuredWidth };
    if (scroll) {
      // Keep the caret in view when it sits at the end (typing / paste).
      const atEnd = el.selectionEnd == null || el.selectionEnd >= el.value.length;
      el.scrollTop = atEnd ? el.scrollHeight : prevScroll;
    } else if (el.scrollTop) {
      el.scrollTop = 0;
    }
    const oneLine = Math.max(minHeight, lineHeight + paddingY + borderY);
    const grow = Math.max(0, Math.round(height - oneLine));
    // A3: published on the chat's own .main-panel (the only reader is its
    // .messages-container), not on <html>, and only when it changes. A custom
    // property on the root re-styles every element of the app (40 ms desktop,
    // 110 ms iPhone profile, unthrottled) and this runs on every keystroke.
    const host = el.closest(".main-panel") || document.documentElement;
    const prev = growRef.current;
    if (prev.host !== host || prev.value !== grow) {
      if (prev.host && prev.host !== host) prev.host.style.removeProperty("--composer-grow");
      host.style.setProperty("--composer-grow", `${grow}px`);
      growRef.current = { host, value: grow };
    }
  }, [message, composerDevice]);
  useEffect(() => () => {
    try { growRef.current.host?.style.removeProperty("--composer-grow"); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return undefined;
    const onBlur = () => {
      // After keyboard dismiss animation (~280ms), avoid mid-slide scroll jumps.
      window.setTimeout(() => {
        try {
          window.scrollTo(0, 0);
          document.documentElement.scrollTop = 0;
          document.body.scrollTop = 0;
        } catch { /* ignore */ }
      }, 280);
    };
    el.addEventListener("blur", onBlur);
    return () => el.removeEventListener("blur", onBlur);
  }, []);

  useEffect(() => {
    const handleClick = (e) => {
      if (!e.target.closest(".emoji-picker") && !e.target.closest(".composer-action-btn")) {
        setShowEmojiPicker(false);
      }
      if (!e.target.closest(".attachment-menu") && !e.target.closest(".composer-action-btn")) {
        setShowAttachmentMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  useEffect(() => {
    if (!showEmojiPicker) return undefined;
    const body = emojiPickerRef.current?.querySelector(".emoji-picker-body");
    if (!body) return undefined;
    const items = [...body.querySelectorAll("button:not(:disabled)")];
    items.forEach((b, i) => { b.tabIndex = i === 0 ? 0 : -1; });
    if (!popupFocusRef.current) return undefined;
    popupFocusRef.current = false;
    const id = requestAnimationFrame(() => items[0]?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  }, [showEmojiPicker]);
  // Desktop / web: the + menu renders in document.body (overlay rule, Dec 2026), its
  // bottom-left corner 8 px above the + button. The iPhone glass composer keeps it in place.
  const [attachPos, setAttachPos] = useState(null);
  useLayoutEffect(() => {
    if (!showAttachmentMenu || glass) { setAttachPos(null); return undefined; }
    const place = () => {
      const r = attachBtnRef.current?.getBoundingClientRect?.();
      if (!r) return;
      const w = attachMenuRef.current?.offsetWidth || 240;
      setAttachPos({
        left: Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8))),
        bottom: Math.round(Math.max(8, window.innerHeight - r.top + 8)),
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [showAttachmentMenu, glass]);

  // "Oyun başlat" sits in the + menu: fetch the lazy game picker while the menu is open.
  useEffect(() => {
    if (showAttachmentMenu && gamesOnRef.current) void preloadGamePicker();
  }, [showAttachmentMenu]);
  useEffect(() => {
    if (!showAttachmentMenu || !popupFocusRef.current) return undefined;
    popupFocusRef.current = false;
    const id = requestAnimationFrame(() => attachMenuRef.current?.querySelector('[role="menuitem"]')?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  }, [showAttachmentMenu]);
  const closeEmojiPicker = () => {
    setShowEmojiPicker(false);
    emojiBtnRef.current?.focus({ preventScroll: true });
  };
  const closeAttachMenu = () => {
    setShowAttachmentMenu(false);
    attachBtnRef.current?.focus({ preventScroll: true });
  };
  const onEmojiPickerKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeEmojiPicker();
      return;
    }
    if (!["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    const body = e.currentTarget.querySelector(".emoji-picker-body");
    if (!body?.contains(e.target)) return;
    const items = [...body.querySelectorAll("button:not(:disabled)")];
    const i = items.indexOf(e.target);
    if (i < 0) return;
    e.preventDefault();
    const next = items[emojiGridStep(items, i, e.key)];
    if (!next || next === e.target) return;
    e.target.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  };
  const onAttachMenuKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeAttachMenu();
      return;
    }
    const items = [...e.currentTarget.querySelectorAll('[role="menuitem"]')];
    const i = items.indexOf(document.activeElement);
    let next = -1;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") next = (i + 1) % items.length;
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") next = (i - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    if (next < 0 || !items.length) return;
    e.preventDefault();
    items[next].focus();
  };
  const onPopupToggleKeyDown = (open, close) => (e) => {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };

  const emitTypingStop = useCallback(() => {
    if (!isTypingRef.current) return;
    isTypingRef.current = false;
    if (activeDmUser) onTypingDmStop?.(activeDmUser.id);
    else if (activeGroup) onTypingGroupStop?.(activeGroup.id);
    else if (activeChannel?.id) onTypingChannelStop?.(activeChannel.id);
  }, [
    activeDmUser,
    activeGroup,
    activeChannel?.id,
    onTypingDmStop,
    onTypingGroupStop,
    onTypingChannelStop,
  ]);

  const emitTypingStart = useCallback(() => {
    if (!isTypingRef.current) {
      isTypingRef.current = true;
      if (activeDmUser) onTypingDmStart?.(activeDmUser.id);
      else if (activeGroup) onTypingGroupStart?.(activeGroup.id);
      else if (activeChannel?.id) onTypingChannelStart?.(activeChannel.id);
    }
    clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(emitTypingStop, 3000);
  }, [
    activeDmUser,
    activeGroup,
    activeChannel?.id,
    onTypingDmStart,
    onTypingGroupStart,
    onTypingChannelStart,
    emitTypingStop,
  ]);

  useEffect(() => {
    return () => {
      clearTimeout(typingTimerRef.current);
      emitTypingStop();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDmUser?.id, activeGroup?.id, activeChannel?.id]);

  const slashCommands = useMemo(
    () =>
      getSlashCommandsForSurface({
        activeChannel,
        activeGroup,
        activeDmUser,
        permissionFlags: channelFlagsKnown
          ? Object.fromEntries(Object.keys(PERM_BITS).map((k) => [k, channelHasPermission(activeServer, activeChannel?.id, k, chanPerms)]))
          : activeServer?.myPermissions?.flags || {},
        isOwner: Boolean(activeServer?.isOwner),
      }).map((cmd) => ({
        ...cmd,
        Icon: SLASH_ICONS[cmd.name] || CircleHelp,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeChannel, activeGroup, activeDmUser, activeServer?.isOwner, activeServer?.myPermissions?.flags, channelFlagsKnown, chanPerms]
  );

  // Chat mini games (draft A "Sohbet kartı"): "/oyun" opens the game list instead of the
  // command menu; Enter starts the highlighted game. Hidden until the feature is live.
  const gamesOn = useChatGamesReady() === true;
  gamesOnRef.current = gamesOn;
  const gameChat = useMemo(
    () => gameChatOf({ activeDmUser, activeGroup, activeChannel, activeServer }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeDmUser?.id, activeGroup?.id, activeChannel?.id, activeServer?.id, activeChannel?.serverId]
  );
  const startGame = useGameStarter(gameChat);
  const [gameIndex, setGameIndex] = useState(0);
  const [gameDismissedFor, setGameDismissedFor] = useState(null);
  const [showGamePicker, setShowGamePicker] = useState(false);
  const gameQ = useMemo(() => {
    if (!gamesOn || !gameChat || (glass && editingMessage) || !message.startsWith("/")) return null;
    if (gameDismissedFor !== null && gameDismissedFor === message) return null;
    const head = String(message.slice(1).split(/\s/)[0] || "").toLocaleLowerCase("tr-TR");
    if (!GAME_COMMAND_WORDS.includes(head)) return null;
    const q = gameSlashQuery(message);
    return q && q.kinds.length ? q : null;
  }, [gamesOn, gameChat, glass, editingMessage, message, gameDismissedFor]);
  const gameMenuOpen = Boolean(gameQ);
  useEffect(() => {
    setGameIndex(0);
  }, [gameQ?.kinds?.length]);
  const runGameStart = useCallback(
    async (kind, username = null) => {
      // The typed "/oyun xox @x" stays until the server says the game started: a refusal
      // (toast from useGameStarter) leaves it in the field to fix or retry.
      const typed = messageRef.current;
      const started = await startGame(kind, { username });
      if (started && messageRef.current === typed) setMessage("");
      inputRef.current?.focus?.({ preventScroll: true });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [startGame]
  );

  // Esc closes the menu for the text typed so far; typing again reopens it.
  const [slashDismissedFor, setSlashDismissedFor] = useState(null);
  const [slashCategory, setSlashCategory] = useState("all");
  const slashQuery = slashDismissedFor !== null && slashDismissedFor === message ? null : slashQueryOf(message);
  const slashMenuOpen = !gameMenuOpen && slashQuery !== null && slashCommands.length > 0;
  const slashSearch = useMemo(
    () => (slashMenuOpen ? searchSlashCommands(slashCommands, slashQuery) : []),
    [slashMenuOpen, slashCommands, slashQuery]
  );
  const slashSections = useMemo(
    () => slashMenuSections(slashSearch, { query: slashQuery || "", category: slashCategory }),
    [slashSearch, slashQuery, slashCategory]
  );
  const slashMatches = useMemo(() => slashSections.flatMap((sec) => sec.items), [slashSections]);
  const compactUi = useCompact(720);
  const [wideMenu, setWideMenu] = useState(() => typeof window !== "undefined" && window.innerWidth >= 1100);
  useEffect(() => {
    const onResize = () => setWideMenu(window.innerWidth >= 1100);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!slashMenuOpen) setSlashCategory("all");
  }, [slashMenuOpen]);

  useEffect(() => {
    setSlashIndex(0);
  }, [slashMatches.length, message, slashCategory]);

  // 2.12.0 poll create sheet and the /ban confirm.
  const [pollSheetOpen, setPollSheetOpen] = useState(false);
  const [banConfirm, setBanConfirm] = useState(null);

  const focusInputAt = useCallback((pos) => {
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      const p = pos ?? el.value.length;
      el.selectionStart = el.selectionEnd = p;
    });
  }, []);

  const openPollSheet = useCallback(() => {
    setMessage("");
    setSlashIndex(0);
    setPollSheetOpen(true);
  }, []);

  const applySlashCommand = useCallback((cmd) => {
    if (!cmd) return;
    if (cmd.locked) {
      hapticWarning();
      return;
    }
    if (cmd.name === "poll") {
      openPollSheet();
      return;
    }
    const insert = slashInsertText(cmd);
    setMessage(insert);
    setSlashIndex(0);
    focusInputAt(insert.length);
  }, [openPollSheet, focusInputAt]);

  // Error card suggestions ("Bunu mu demek istedin?") put a command in the composer.
  useEffect(() => {
    const onInsert = (event) => {
      const text = String(event?.detail?.text || "");
      if (!text) return;
      setMessage(text);
      focusInputAt(text.length);
    };
    window.addEventListener("descall:composer-insert", onInsert);
    return () => window.removeEventListener("descall:composer-insert", onInsert);
  }, [focusInputAt]);

  /* ---------- role mentions (messaging phase 5) ---------- */
  useEffect(() => {
    pickedRolesRef.current = new Map();
  }, [activeChannel?.id]);
  useEffect(() => {
    if (activeServer?.id && Array.isArray(activeServer.roles)) registerRoles(activeServer.roles, activeServer.id);
  }, [activeServer?.id, activeServer?.roles]);
  const encodeMentions = useCallback(
    (text) => (activeChannel?.id ? encodeRoleMentions(text, pickedRolesRef.current) : text),
    [activeChannel?.id]
  );

  /* ---------- argument pickers (user / duration / count) ---------- */
  const [pickerIndex, setPickerIndex] = useState(0);
  const [pickerDismissedFor, setPickerDismissedFor] = useState(null);
  const [serverMembers, setServerMembers] = useState({ serverId: null, list: null });
  const argState = useMemo(() => {
    if (slashMenuOpen || (pickerDismissedFor !== null && pickerDismissedFor === message)) return null;
    const st = slashArgState(message);
    if (!st) return null;
    const available = slashCommands.find((c) => c.name === st.cmd.name);
    if (!available || available.locked) return null;
    return st;
  }, [message, slashMenuOpen, pickerDismissedFor, slashCommands]);
  // "@name" anywhere in a normal message (not a slash command): suggest people to tag, like
  // the slash user picker. Tab / Enter replaces the typed "@na" with "@username ".
  const [caretPos, setCaretPos] = useState(0);
  const mentionState = useMemo(() => {
    if (argState || slashMenuOpen || message.startsWith("/")) return null;
    if (pickerDismissedFor !== null && pickerDismissedFor === message) return null;
    const caret = Math.min(caretPos, message.length);
    const m = /(^|\s)@([\p{L}\p{N}_.\-]{0,32})$/u.exec(message.slice(0, caret));
    if (!m) return null;
    return { start: caret - m[2].length - 1, end: caret, query: m[2] };
  }, [argState, slashMenuOpen, message, caretPos, pickerDismissedFor]);
  const pickerKind = !argState
    ? (mentionState ? "user" : null)
    : argState.cmd.userArg && argState.argIndex === 0
      ? "user"
      : argState.cmd.durationArg && argState.argIndex === 1
        ? "duration"
        : argState.cmd.countArg && argState.argIndex === 0 && /^\d{0,3}$/.test(argState.argText)
          ? "count"
          : null;

  const serverIdForPicker = activeChannel?.id ? activeServer?.id || activeChannel?.serverId : null;
  useEffect(() => {
    if (pickerKind !== "user" || !serverIdForPicker) return;
    if (serverMembers.serverId === serverIdForPicker && serverMembers.list) return;
    let cancelled = false;
    getServerMembers(serverIdForPicker)
      .then((data) => !cancelled && setServerMembers({ serverId: serverIdForPicker, list: data?.members || [] }))
      .catch(() => !cancelled && setServerMembers({ serverId: serverIdForPicker, list: [] }));
    return () => {
      cancelled = true;
    };
  }, [pickerKind, serverIdForPicker, serverMembers.serverId, serverMembers.list]);

  const pickerUserSections = useMemo(() => {
    if (pickerKind !== "user") return [];
    const q = foldTr(String(argState ? argState.argText || "" : mentionState?.query || "").replace(/^@/, ""));
    const selfId = me?.id || null;
    const excludeSelf = argState ? !["user", "avatar"].includes(argState.cmd.name) : true;
    const roles = Array.isArray(activeServer?.roles) ? activeServer.roles : [];
    const roleInfo = (roleIds) => {
      const ids = new Set((roleIds || []).map(String));
      const top = roles
        .filter((r) => !r.isEveryone && ids.has(String(r.id)))
        .sort((a, b) => (b.position || 0) - (a.position || 0))[0];
      if (!top) return { roleName: null, roleColor: null };
      const n = Number(top.color) || 0;
      return { roleName: top.name, roleColor: n ? `#${n.toString(16).padStart(6, "0")}` : null };
    };
    const norm = (u) => ({
      id: u.userId || u.id,
      username: u.username,
      displayName: u.displayName || u.display_name || null,
      nickname: u.nickname || null,
      avatarUrl: u.avatarUrl || u.avatar_url || null,
      roleIds: u.roleIds || [],
    });
    const matches = (u) => !q || [u.username, u.displayName, u.nickname].some((v) => v && foldTr(v).includes(q));
    const ok = (u) => u?.id && u.username && matches(u) && !(excludeSelf && selfId && String(u.id) === String(selfId));
    let pool = [];
    if (serverIdForPicker) pool = (serverMembers.serverId === serverIdForPicker ? serverMembers.list || [] : []).map(norm);
    else if (activeGroup) pool = (activeGroup.members || []).map(norm);
    else if (activeDmUser) pool = [norm(activeDmUser), ...(me ? [norm(me)] : [])];
    const byId = new Map(pool.map((u) => [String(u.id), u]));
    const recentIds = [];
    for (let i = (recentMessages || []).length - 1; i >= 0 && recentIds.length < 12; i -= 1) {
      const m = recentMessages[i];
      const sid = m?.sender?.id || m?.from?.id || m?.senderId || m?.sender_id;
      if (sid && !recentIds.includes(String(sid)) && byId.has(String(sid))) recentIds.push(String(sid));
    }
    const decorate = (u) => {
      const presence = getPresenceStatus(onlineUsers, u.id);
      const live = (onlineUsers || []).find((x) => String(x.id) === String(u.id));
      const custom = live?.customStatus?.text || (typeof live?.customStatus === "string" ? live.customStatus : null);
      return { user: u, presence, status: custom || null, ...(serverIdForPicker ? roleInfo(u.roleIds) : {}) };
    };
    const here = recentIds.map((id) => byId.get(id)).filter(ok).slice(0, 4);
    const hereIds = new Set(here.map((u) => String(u.id)));
    const rest = pool
      .filter((u) => !hereIds.has(String(u.id)) && ok(u))
      .sort((a, b) => {
        const qa = foldTr(a.username).startsWith(q) ? 0 : 1;
        const qb = foldTr(b.username).startsWith(q) ? 0 : 1;
        return qa - qb || String(a.username).localeCompare(String(b.username), "tr");
      })
      .slice(0, 8);
    const out = [];
    if (here.length) out.push({ id: "here", label: t(activeChannel?.id ? "slash.mention.hereChannel" : "slash.mention.hereChat"), items: here.map(decorate) });
    if (rest.length) out.push({ id: "all", label: t(activeChannel?.id ? "slash.mention.server" : activeGroup ? "slash.mention.group" : "slash.mention.chat"), items: rest.map(decorate) });
    // Messaging phase 5: roles (and @everyone / @here for admins) after the people, @ mentions only.
    if (mentionState && serverIdForPicker) {
      const roleItems = roleSuggestions(activeServer, mentionState.query || "");
      if (roleItems.length) out.push({ id: "roles", label: t("msg5.roles.section"), items: roleItems });
    }
    return out;
  }, [pickerKind, argState, mentionState, me, activeServer, serverIdForPicker, serverMembers, activeGroup, activeDmUser, recentMessages, onlineUsers, activeChannel?.id, t]);
  const pickerUsers = useMemo(() => pickerUserSections.flatMap((s) => s.items), [pickerUserSections]);

  const timeoutTarget = useMemo(() => {
    if (pickerKind !== "duration") return null;
    const handle = String(argState.before[0] || "").replace(/^@/, "");
    const list = serverMembers.list || [];
    const hit = list.find((m) => foldTr(m.username || "") === foldTr(handle));
    return hit ? { ...hit, id: hit.userId } : handle ? { username: handle } : null;
  }, [pickerKind, argState, serverMembers.list]);

  const pickerCount = pickerKind === "user" ? pickerUsers.length : pickerKind === "duration" ? TIMEOUT_DURATIONS.length : pickerKind === "count" ? PURGE_COUNTS.length : 0;
  // The textarea is the combobox of the mention / slash suggestion list (WCAG 4.1.2).
  const suggestOpen = gameMenuOpen || slashMenuOpen
    || (pickerKind === "user" && Boolean(argState || pickerUsers.length > 0))
    || pickerKind === "duration"
    || pickerKind === "count";
  const suggestActive = !suggestOpen ? -1 : gameMenuOpen ? gameIndex : slashMenuOpen ? (slashMatches.length > 0 ? slashIndex : -1) : (pickerCount > 0 ? pickerIndex : -1);
  useEffect(() => {
    if (pickerKind === "duration") setPickerIndex(1);
    else setPickerIndex(0);
  }, [pickerKind, argState?.argText, mentionState?.query]);

  const fillArg = useCallback((value) => {
    const first = message.split(" ")[0];
    const before = argState?.before || [];
    const next = `${first} ${[...before, value].join(" ")} `;
    setMessage(next);
    focusInputAt(next.length);
  }, [message, argState, focusInputAt]);

  const insertMention = useCallback((username, role = null) => {
    if (!mentionState) return;
    if (role?.id && role?.name) pickedRolesRef.current.set(role.name, role.id);
    const tag = `@${role?.name || username} `;
    const next = message.slice(0, mentionState.start) + tag + message.slice(mentionState.end).replace(/^ /, "");
    setMessage(next);
    const pos = mentionState.start + tag.length;
    setCaretPos(pos);
    focusInputAt(pos);
  }, [mentionState, message, focusInputAt]);

  const pickMentionItem = useCallback((it) => {
    if (!it) return;
    if (it.kind === "role") insertMention(null, it.role);
    else if (it.kind === "mass") insertMention(it.mass);
    else if (mentionState) insertMention(it.user.username);
    else fillArg(`@${it.user.username}`);
  }, [insertMention, mentionState, fillArg]);

  const pickFromPicker = useCallback((index = pickerIndex) => {
    if (pickerKind === "user") {
      const it = pickerUsers[index];
      pickMentionItem(it);
      return Boolean(it);
    }
    if (pickerKind === "duration") {
      const d = TIMEOUT_DURATIONS[index];
      if (d) fillArg(d.token);
      return Boolean(d);
    }
    if (pickerKind === "count") {
      const c = PURGE_COUNTS[index];
      if (c) {
        const first = message.split(" ")[0];
        const next = `${first} ${c}`;
        setMessage(next);
        focusInputAt(next.length);
      }
      return Boolean(c);
    }
    return false;
  }, [pickerKind, pickerUsers, pickerIndex, fillArg, message, focusInputAt, pickMentionItem]);

  const withReply = (payload) => {
    if (!replyTo) return payload;
    const replyMeta = {
      id: replyTo.id,
      text: replyTo.text || "",
      mediaType: replyTo.mediaType,
      from: replyTo.from || { username: replyTo.username },
    };
    if (typeof payload === "string") {
      return { type: "text", text: payload, replyTo: replyMeta };
    }
    return { ...payload, replyTo: replyMeta };
  };

  useEffect(() => {
    setSlowmodeUntil(0);
  }, [activeChannel?.id, slowmodeSeconds]);

  useEffect(() => {
    if (!slowmodeUntil) return undefined;
    const id = window.setInterval(() => setNowTick(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [slowmodeUntil]);

  useEffect(() => {
    const onSlowmode = (event) => {
      const detail = event?.detail || {};
      if (!activeChannel?.id || String(detail.channelId) !== String(activeChannel.id)) return;
      const wait = Math.max(1, Math.ceil(Number(detail.retryAfterSeconds) || 1));
      setSlowmodeUntil(Date.now() + wait * 1000);
      setNowTick(Date.now());
    };
    window.addEventListener("descall:slowmode", onSlowmode);
    return () => window.removeEventListener("descall:slowmode", onSlowmode);
  }, [activeChannel?.id]);

  const armLocalSlowmode = () => {
    if (!activeChannel?.id || !slowmodeSeconds || bypassSlowmode) return;
    setSlowmodeUntil(Date.now() + slowmodeSeconds * 1000);
    setNowTick(Date.now());
  };

  const handleSend = () => {
    if (glass && editingMessage) {
      const next = encodeMentions(message.trim());
      const original = String(editingMessage.text || "").trim();
      if (!next || next === original || disabled) return;
      onSaveEdit?.({ ...editingMessage, newText: next });
      return;
    }
    // A file still uploading becomes this message's attachment; wait for it.
    if (disabled || slowmodeBlocked || sendingRef.current || uploading) return;
    sendingRef.current = true;
    window.setTimeout(() => {
      sendingRef.current = false;
    }, 450);
    clearTimeout(typingTimerRef.current);
    emitTypingStop();

    const flash = () => {
      setSendFlash(true);
      window.setTimeout(() => setSendFlash(false), 480);
    };

    if (pendingAttach) {
      // Typed text goes with the attachment as its caption (one message).
      const caption = encodeMentions(message.trim());
      onSend?.(withReply(caption ? { ...pendingAttach, text: caption } : { ...pendingAttach }));
      if (caption) setMessage("");
      setPendingAttach(null);
      if (pendingAttach.previewUrl) URL.revokeObjectURL(pendingAttach.previewUrl);
      onClearReply?.();
      armLocalSlowmode();
      flash();
      return;
    }

    if (!message.trim()) return;
    const text = message.trim();
    // "/oyun xox @ayse": starts the game, never sent as text.
    const gameCmd = gamesOn && gameChat ? parseGameCommand(text) : null;
    if (gameCmd) {
      if (gameCmd.kind) runGameStart(gameCmd.kind, gameCmd.mention || null);
      return;
    }
    const typedName = slashNameOf(text);
    const typedCmd = typedName ? findSlashCommand(typedName) : null;
    // "/poll" alone opens the create sheet; "/poll Soru | A | B" stays the quick path.
    if (typedCmd?.name === "poll" && !/\s/.test(text)) {
      const allowed = slashCommands.find((c) => c.name === "poll");
      if (allowed && !allowed.locked) {
        openPollSheet();
        return;
      }
    }
    // "/ban @x sebep" asks first.
    if (typedCmd?.name === "ban" && activeChannel?.id && !banConfirm) {
      const parts = text.split(/\s+/);
      const handle = String(parts[1] || "").replace(/^@/, "");
      if (handle) {
        const hit = (serverMembers.list || []).find((m) => foldTr(m.username || "") === foldTr(handle));
        setBanConfirm({
          first: parts[0],
          handle,
          targetName: hit?.nickname || hit?.displayName || handle,
          reason: parts.slice(2).join(" "),
        });
        return;
      }
    }
    onSend?.(withReply(typedCmd ? text : encodeMentions(text)));
    setMessage("");
    onClearReply?.();
    armLocalSlowmode();
    flash();
  };

  // A sticker goes out on its own as one token message (lib/descallStickers), like a reply would.
  const sendSticker = (st) => {
    if (disabled || slowmodeBlocked || !st?.token) return;
    hapticImpactLight();
    onSend?.(withReply(st.token));
    onClearReply?.();
    armLocalSlowmode();
    setShowEmojiPicker(false);
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") lastEnterRef.current = { shift: Boolean(e.shiftKey), at: Date.now() };
    // Spoiler / bold / italic keys (draft A): Ctrl Shift S, Ctrl B, Ctrl I.
    if (!composingRef.current && composerFormat.onKeyDown(e)) return;
    // Enter inside an IME composition commits the candidate; never send.
    if (e.key === "Enter" && (composingRef.current || isImeEnter(e))) return;
    if (gameMenuOpen) {
      const n = gameQ.kinds.length;
      if (e.key === "Escape") {
        e.preventDefault();
        setGameDismissedFor(message);
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setGameIndex((i) => (i + 1) % n);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setGameIndex((i) => (i - 1 + n) % n);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        const kind = gameQ.kinds[Math.min(gameIndex, n - 1)];
        if (e.key === "Tab") {
          const c = gameCommandsFor(t);
          const next = `/${c.cmd} ${c[kind]} `;
          setMessage(next);
          focusInputAt(next.length);
          return;
        }
        runGameStart(kind, gameQ.mention || null);
        return;
      }
    }
    if (slashMenuOpen) {
      if ((e.metaKey || e.ctrlKey) && /^[1-5]$/.test(e.key)) {
        e.preventDefault();
        setSlashCategory(SLASH_CATEGORIES[Number(e.key) - 1]?.id || "all");
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSlashDismissedFor(message);
        return;
      }
    }
    if (slashMenuOpen && slashMatches.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % slashMatches.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + slashMatches.length) % slashMatches.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        const cmd = slashMatches[slashIndex] || slashMatches[0];
        const typed = message.trim().slice(1).toLocaleLowerCase("tr");
        const exact = cmd && (cmd.name === typed || (cmd.aliases || []).includes(typed));
        // "/help" + Enter runs it; picking only completes when there is more to type.
        if (e.key === "Enter" && exact && cmd.name !== "poll" && !slashInsertText(cmd).endsWith(" ")) {
          e.preventDefault();
          handleSend();
          return;
        }
        e.preventDefault();
        applySlashCommand(cmd);
        return;
      }
    }
    if (pickerKind && pickerCount > 0) {
      const horizontal = pickerKind !== "user";
      const nextKey = horizontal ? ["ArrowRight", "ArrowDown"] : ["ArrowDown"];
      const prevKey = horizontal ? ["ArrowLeft", "ArrowUp"] : ["ArrowUp"];
      if (nextKey.includes(e.key)) {
        e.preventDefault();
        setPickerIndex((i) => (i + 1) % pickerCount);
        return;
      }
      if (prevKey.includes(e.key)) {
        e.preventDefault();
        setPickerIndex((i) => (i - 1 + pickerCount) % pickerCount);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setPickerDismissedFor(message);
        return;
      }
      const typedArg = argState?.argText || "";
      const optionalUser = pickerKind === "user" && argState?.cmd.args?.[0]?.optional && !typedArg;
      const typedCount = pickerKind === "count" && /^\d+$/.test(typedArg) && Number(typedArg) >= 1 && Number(typedArg) <= 100;
      const typedDuration = pickerKind === "duration" && TIMEOUT_DURATIONS.some((d) => d.token === typedArg);
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && !optionalUser && !typedCount && !typedDuration)) {
        e.preventDefault();
        pickFromPicker();
        return;
      }
    }
    // Enter sends (iPhone keyboard "Gönder" too); Shift+Enter is a newline.
    if (shouldSendOnEnter(e, { composing: composingRef.current })) {
      e.preventDefault();
      handleSend();
    }
    if (e.key === "Escape" && glass && editingMessage) {
      e.preventDefault();
      onCancelEdit?.();
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    if (e.key === "Escape" && replyTo) {
      onClearReply?.();
    }
  };

  keyDownRef.current = handleKeyDown;

  // Android: a tap on Send moved focus to the button, so the keyboard dropped
  // after every message and the whole chat jumped down and back up. Keep the
  // caret in the field (iOS WebKit never focuses a tapped button).
  const keepFocusOnSend = (e) => {
    if (e.button > 0) return;
    const el = inputRef.current;
    if (el && typeof document !== "undefined" && document.activeElement === el) e.preventDefault();
  };

  // The textarea is swapped for the "Uploading..." bar while a file uploads, so it loses
  // focus. Put the caret back afterwards: Enter then sends without a click, or you just type.
  const refocusAfterUploadRef = useRef(false);
  useEffect(() => {
    if (uploading || !refocusAfterUploadRef.current) return;
    refocusAfterUploadRef.current = false;
    focusInputAt();
  }, [uploading, focusInputAt]);

  const stageFile = async (file) => {
    if (!file) return;
    // Refused before the upload: the server would reject the message and leave an orphan file.
    if (!canAttachHere) {
      showUploadError(t("chperm.noAttachments"));
      return;
    }
    const pre = checkChatFile(file);
    if (pre) {
      showUploadError(t(uploadErrorKey(pre), { max: CHAT_UPLOAD_MAX_MB }));
      return;
    }
    try { uploadAbortRef.current?.abort(); } catch { /* ignore */ }
    const ctrl = new AbortController();
    uploadAbortRef.current = ctrl;
    const key = draftKeyRef.current;
    refocusAfterUploadRef.current = true;
    setUploading(true);
    setUploadInfo({ name: file.name || t("Attachment"), progress: 0 });
    clearTimeout(uploadErrorTimerRef.current);
    setUploadError("");
    try {
      const data = await uploadChatFile(file, {
        base: apiBase(),
        token: getToken(),
        signal: ctrl.signal,
        onProgress: (progress) => {
          if (uploadAbortRef.current === ctrl) setUploadInfo((cur) => (cur ? { ...cur, progress } : cur));
        },
      });
      // Finished after a chat switch or a cancel: never stage it into another chat.
      if (ctrl.signal.aborted || draftKeyRef.current !== key) return;
      const previewUrl =
        data.mediaType === "image" || file.type.startsWith("image/")
          ? URL.createObjectURL(file)
          : null;
      setPendingAttach({
        type: "media",
        mediaUrl: data.url,
        mediaType: data.mediaType,
        originalName: data.originalName || file.name,
        mimeType: data.mimeType || file.type,
        size: data.size || file.size,
        previewUrl,
        // A SPOILER_ file name marks it by itself (draft A; Discord habit).
        ...(canSpoilerMedia(data.mediaType) && isSpoilerName(file.name) ? { mediaSpoiler: true } : {}),
      });
    } catch (err) {
      if (err?.code === "ABORTED" || ctrl.signal.aborted || draftKeyRef.current !== key) return;
      console.warn("Upload failed:", err?.code || err);
      showUploadError(t(uploadErrorKey(err?.code), { max: CHAT_UPLOAD_MAX_MB }));
    } finally {
      if (uploadAbortRef.current === ctrl) {
        uploadAbortRef.current = null;
        setUploading(false);
        setUploadInfo(null);
      }
    }
  };

  const cancelUpload = () => {
    try { uploadAbortRef.current?.abort(); } catch { /* ignore */ }
    uploadAbortRef.current = null;
    setUploading(false);
    setUploadInfo(null);
  };

  // Ctrl+V / Cmd+V: clipboard images (screenshots, copied images, copied image
  // files) are staged as an attachment; text paste is left to the textarea.
  const onPaste = async (e) => {
    const file = pastedImageFile(e.clipboardData);
    if (file) {
      e.preventDefault();
      await stageFile(file);
      return;
    }
    const hasText = Boolean(e.clipboardData?.getData?.("text/plain"));
    if (hasText || typeof window === "undefined" || !window.electronAPI?.readClipboardImage) return;
    // Electron: some sources (e.g. Snipping Tool, copied file in Explorer) give
    // the paste event no File; read the clipboard image in the main process.
    try {
      const png = await window.electronAPI.readClipboardImage();
      if (png && png.byteLength) {
        e.preventDefault?.();
        await stageFile(new File([png], `pasted-${Date.now()}.png`, { type: "image/png" }));
      }
    } catch {
      /* clipboard read is best effort */
    }
  };

  const stageFileRef = useRef(stageFile);
  stageFileRef.current = stageFile;
  const dropDisabledRef = useRef(false);
  dropDisabledRef.current = Boolean(disabled) || !canAttachHere;
  // Files dropped anywhere on the open chat are attached; dropped anywhere else they
  // never navigate the page away (web: Chrome used to open the file in the tab).
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    let hideTimer = 0;
    const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes("Files");
    const panelOf = (e) => (e.target?.closest ? e.target.closest(".main-panel") : null);
    const onOver = (e) => {
      if (!hasFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      const panel = panelOf(e);
      if (panel && !dropDisabledRef.current) {
        e.dataTransfer.dropEffect = "copy";
        const r = panel.getBoundingClientRect();
        setPanelDrop((cur) => (cur && cur.left === r.left && cur.top === r.top && cur.width === r.width && cur.height === r.height
          ? cur
          : { left: r.left, top: r.top, width: r.width, height: r.height }));
      } else {
        e.dataTransfer.dropEffect = "none";
        setPanelDrop(null);
      }
      clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => setPanelDrop(null), 160);
    };
    const onDrop = (e) => {
      if (!hasFiles(e)) return;
      clearTimeout(hideTimer);
      setPanelDrop(null);
      if (e.defaultPrevented) return; // the composer bar or another drop zone took it
      e.preventDefault();
      if (!panelOf(e) || dropDisabledRef.current) return;
      const file = e.dataTransfer?.files?.[0];
      if (file) stageFileRef.current(file);
    };
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    return () => {
      clearTimeout(hideTimer);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);
  useEffect(() => {
    const onDocPaste = (e) => {
      const input = inputRef.current;
      if (!input || getComposerInput() !== input || e.defaultPrevented) return;
      const target = e.target;
      const editable = target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || ""));
      if (editable) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const file = pastedImageFile(e.clipboardData);
      if (file) {
        e.preventDefault();
        stageFileRef.current(file);
        return;
      }
      const text = e.clipboardData?.getData?.("text/plain") || "";
      if (!text) return;
      e.preventDefault();
      setMessage((prev) => {
        const next = prev + text;
        focusInputAt(next.length);
        return next;
      });
    };
    document.addEventListener("paste", onDocPaste);
    return () => document.removeEventListener("paste", onDocPaste);
  }, [focusInputAt]);

  const uploadFile = async (e) => {
    const file = e.target.files?.[0];
    await stageFile(file);
    e.target.value = "";
  };

  const onDrop = async (e) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) await stageFile(file);
  };

  // ── Voice note (draft A "Dokun, kaydet, dinle, gönder") ──
  // Stopping never sends; Gönder is always a tap (or Enter). The outbox uploads it.
  const replyToRef = useRef(replyTo);
  replyToRef.current = replyTo;
  const onClearReplyRef = useRef(onClearReply);
  onClearReplyRef.current = onClearReply;
  useEffect(() => { setVoiceSender(onSend); });
  useEffect(() => { if (me?.id) loadVoiceOutbox(me.id); }, [me?.id]);

  onVoiceMicErrorRef.current = (err, opts) => {
    if (opts?.recorder) {
      // The microphone was granted: this is the recorder, not a permission problem.
      console.error("Recording failed:", err);
      showUploadError(t("Recording failed."));
      return;
    }
    console.error("Recording failed:", err?.name || err);
    // A refused microphone: "Allow" asks again and starts recording (iOS: Open
    // Settings). Other capture errors say what is wrong with the device.
    if (isVoiceMicError(err) || err?.name === "OverconstrainedError") {
      if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError") {
        voiceMicErrorToast(err, { toast, t, askMessage: "Microphone permission required", retry: () => startRecordingRef.current?.() });
      } else {
        showUploadError(t(voiceMicErrorCopy(err)));
      }
    } else {
      showUploadError(t("Could not access the microphone."));
    }
  };

  const voiceGate = () => ({
    allowed: canVoiceHere,
    disabled,
    editing: Boolean(glass && editingMessage),
    uploading,
    slowmode: slowmodeBlocked,
  });
  // Called from the Mic button's tap (and the permission toast's retry): the
  // capture and the AudioContext start inside that gesture.
  const startRecording = () => {
    if (voice.start(voiceGate())) hapticImpactLight();
  };
  const startRecordingRef = useRef(startRecording);
  startRecordingRef.current = startRecording;
  const continueRecording = () => {
    voice.continueRecording(voiceGate());
  };

  const sendVoice = () => {
    voice.send({
      ctx: { slowmode: slowmodeBlocked },
      convKey: draftKeyRef.current,
      target: voiceTarget({
        dmUserId: activeDmUser?.id,
        groupId: activeGroup?.id,
        channelId: activeChannel?.id,
        serverId: activeServer?.id,
      }),
      ownerId: me?.id,
      // Read when Gönder is tapped (the reply can change while recording).
      getReply: () => {
        const r = replyToRef.current;
        return r ? { id: r.id, text: r.text || "", mediaType: r.mediaType, from: r.from || { username: r.username } } : null;
      },
      onQueued: () => {
        onClearReplyRef.current?.();
        armLocalSlowmode();
        hapticImpactLight();
      },
    });
  };

  // Notices from the recorder (too short, limit, refused gate) use the composer's error chip.
  useEffect(() => {
    const n = voice.state.notice;
    if (!n) return;
    const text = {
      tooShort: t("vrec.tooShort"),
      limitSoon: t("vrec.limitSoon"),
      limitReached: t("vrec.limitReached"),
      recorderFailed: t("vrec.recorderFailed"),
      cannotContinue: t("vrec.cannotContinue"),
      noPermission: t("chperm.noVoiceMessages"),
      uploading: t("vrec.waitUpload"),
      editing: t("vrec.finishEdit"),
      slowmode: t("Slowmode: wait {time}", { time: formatSlowmode(Math.max(1, slowmodeRemaining), locale) }),
    }[n];
    if (text) showUploadError(text);
    voice.clearNotice();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.state.notice]);

  const insertEmoji = (emoji) => {
    const el = inputRef.current;
    if (!el) { setMessage((m) => m + emoji); return; }
    const start = el.selectionStart || 0;
    const end = el.selectionEnd || 0;
    const before = message.slice(0, start);
    const after = message.slice(end);
    const next = before + emoji + after;
    setMessage(next);
    requestAnimationFrame(() => {
      el.selectionStart = el.selectionEnd = start + emoji.length;
      el.focus();
    });
  };

  const handleGifSelect = (gif) => {
    onSend?.(withReply({ type: "gif", mediaUrl: gif.url, mediaType: "gif", title: gif.title }));
    setShowGiphy(false);
    onClearReply?.();
  };

  const editing = Boolean(glass && editingMessage);
  const editOriginal = String(editingMessage?.text || "").trim();
  const canSaveEdit = editing && Boolean(message.trim()) && message.trim() !== editOriginal;
  const canSend = editing
    ? canSaveEdit
    : Boolean(message.trim() || pendingAttach) && !slowmodeBlocked && !uploading;

  return (
    <div
      className={`message-composer${pendingAttach?.mediaSpoiler ? " has-spoiler-attach" : ""}${dragOver ? " is-dragover" : ""}${sendFlash ? " is-sending" : ""}${voiceOn ? " is-voice" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
    >
      {composerFormat.layer}
      {panelDrop && typeof document !== "undefined" && createPortal(
        <div
          className="chat-drop-overlay"
          data-testid="chat-drop-overlay"
          style={{ left: panelDrop.left, top: panelDrop.top, width: panelDrop.width, height: panelDrop.height }}
          aria-hidden="true"
        >
          <div className="chat-drop-card">
            <ImagePlus size={28} />
            <strong>{t("msg5.upload.dropTitle")}</strong>
            <span>{t("msg5.upload.dropHint", { max: CHAT_UPLOAD_MAX_MB })}</span>
          </div>
        </div>,
        document.body,
      )}
      <GiphyPicker
        isOpen={showGiphy}
        onClose={() => setShowGiphy(false)}
        onSelectGif={handleGifSelect}
        anchorRef={attachBtnRef}
      />

      <AnimatePresence>
        {slowmodeLabel && !replyTo && (
          <motion.div
            className="composer-slowmode-hint"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
          >
            <Timer size={13} />
            <span>
              {slowmodeBlocked
                ? t("Slowmode: wait {time}", { time: formatSlowmode(slowmodeRemaining, locale) })
                : t("Slowmode is on: {time} between messages", { time: slowmodeLabel })}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {scheduledHere > 0 && !replyTo && !editing && !slowmodeLabel && (
          <motion.button
            type="button"
            key="sched-hint"
            className="composer-slowmode-hint ms-sched-hint"
            data-testid="composer-scheduled"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            onClick={() => openSchedule("list")}
          >
            <Clock size={13} />
            <span>{t("msg4.schedule.pending", { count: scheduledHere })}</span>
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {replyTo && !editing && (
          <motion.div
            className="composer-reply-bar"
            initial={glass
              ? (reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8, height: 0 })
              : { opacity: 0, height: 0 }}
            animate={glass
              ? (reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, height: "auto" })
              : { opacity: 1, height: "auto" }}
            exit={glass
              ? (reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, height: 0 })
              : { opacity: 0, height: 0 }}
            transition={replyStripTransition}
          >
            <Reply size={14} />
            <div className="composer-reply-meta">
              <strong>{t("counts.replyingTo", { name: replyTo.from?.displayName || replyTo.from?.display_name || replyTo.from?.username || t("message") })}</strong>
              <span>
                {replyTo.text
                  ? displayText(String(replyTo.text).slice(0, 100))
                  : replyTo.mediaType
                  ? `📎 ${replyTo.mediaType}`
                  : t("Message")}
              </span>
            </div>
            <button
              type="button"
              className="composer-reply-clear"
              onPointerDown={keepComposerFocus}
              onMouseDown={keepComposerFocus}
              onClick={() => {
                onClearReply?.();
                inputRef.current?.focus({ preventScroll: true });
              }}
              aria-label={t("Cancel reply")}
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editing && (
          <motion.div
            className="composer-reply-bar composer-edit-bar"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8, height: 0 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, height: "auto" }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, height: 0 }}
            transition={replyStripTransition}
          >
            <Pencil size={14} />
            <div className="composer-reply-meta">
              <strong>{t("Edit message")}</strong>
              <span>
                {displayText(String(editingMessage.text || "").replace(/\s+/g, " ").slice(0, 100))}
              </span>
            </div>
            <button
              type="button"
              className="composer-reply-clear"
              onPointerDown={keepComposerFocus}
              onMouseDown={keepComposerFocus}
              onClick={() => {
                onCancelEdit?.();
                inputRef.current?.focus({ preventScroll: true });
              }}
              aria-label={t("Cancel edit")}
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {uploadInfo && (
          <motion.div
            key="upload"
            className="composer-attach-preview composer-upload-chip"
            data-testid="composer-upload"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
          >
            <div className="composer-attach-file">
              <Loader2 size={18} className="spin" style={{ animation: "spin 1s linear infinite" }} />
            </div>
            <div className="composer-attach-meta">
              <strong>{t("msg5.upload.uploading", { name: uploadInfo.name })}</strong>
              <span className="tnum">{formatNumber(Math.round((uploadInfo.progress || 0) * 100))}%</span>
            </div>
            <span className="composer-upload-bar" aria-hidden="true">
              <span style={{ transform: `scaleX(${Math.max(0.02, uploadInfo.progress || 0)})` }} />
            </span>
            <button
              type="button"
              className="composer-reply-clear"
              onClick={cancelUpload}
              aria-label={t("msg5.upload.cancel")}
              title={t("msg5.upload.cancel")}
              onPointerDown={keepComposerFocus}
              onMouseDown={keepComposerFocus}
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
        {uploadError && !uploadInfo && (
          <motion.div
            key="upload-error"
            className="composer-attach-preview composer-upload-error"
            role="alert"
            data-testid="composer-upload-error"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
          >
            <div className="composer-attach-file">
              <AlertCircle size={18} />
            </div>
            <div className="composer-attach-meta">
              <strong>{uploadError}</strong>
            </div>
            <button
              type="button"
              className="composer-reply-clear"
              onClick={() => { clearTimeout(uploadErrorTimerRef.current); setUploadError(""); }}
              aria-label={t("msg5.upload.dismiss")}
              onPointerDown={keepComposerFocus}
              onMouseDown={keepComposerFocus}
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {pendingAttach && (
          <motion.div
            className="composer-attach-preview"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
          >
            {pendingAttach.previewUrl ? (
              <img src={pendingAttach.previewUrl} alt="" className={`composer-attach-thumb${pendingAttach.mediaSpoiler ? " is-spoiler" : ""}`} />
            ) : (
              <div className="composer-attach-file">
                <FileText size={18} />
              </div>
            )}
            <div className="composer-attach-meta">
              <strong>{pendingAttach.originalName || t("Attachment")}</strong>
              <span>{pendingAttach.mediaType}</span>
            </div>
            {canSpoilerMedia(pendingAttach.mediaType) ? (
              <label className="spo-attach" data-testid="spoiler-attach-switch">
                <span>{t("spo.sendAs")}</span>
                <button
                  type="button"
                  role="switch"
                  className={`spo-switch${pendingAttach.mediaSpoiler === true ? " is-on" : ""}`}
                  aria-checked={pendingAttach.mediaSpoiler === true}
                  aria-label={t("spo.sendAs")}
                  onClick={() => {
                    setPendingAttach((cur) => (cur ? { ...cur, mediaSpoiler: cur.mediaSpoiler !== true } : cur));
                  }}
                  onPointerDown={keepComposerFocus}
                  onMouseDown={keepComposerFocus}
                />
              </label>
            ) : null}
            <button
              type="button"
              className="composer-reply-clear"
              onClick={() => {
                if (pendingAttach.previewUrl) URL.revokeObjectURL(pendingAttach.previewUrl);
                setPendingAttach(null);
              }}
              aria-label={t("Remove attachment")}
              onPointerDown={keepComposerFocus}
              onMouseDown={keepComposerFocus}
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {gameMenuOpen ? (
          <GameSlashMenu
            key="game-menu"
            menuRef={slashMenuRef}
            listId={suggestId}
            kinds={gameQ.kinds}
            activeIndex={gameIndex}
            onHover={setGameIndex}
            onPick={(kind) => runGameStart(kind, gameQ.mention || null)}
            compact={compactUi}
          />
        ) : slashMenuOpen ? (
          <SlashCommandMenu
            key="slash-menu"
            menuRef={slashMenuRef}
            listId={suggestId}
            sections={slashSections}
            flat={slashMatches}
            activeIndex={slashIndex}
            onHover={setSlashIndex}
            onPick={applySlashCommand}
            query={slashQuery || ""}
            category={slashCategory}
            onCategory={setSlashCategory}
            compact={compactUi}
            showDetail={wideMenu}
            allCommands={slashCommands}
            onPickFrequent={applySlashCommand}
          />
        ) : pickerKind === "user" && (argState || pickerUsers.length > 0) ? (
          <UserPicker
            key="slash-user"
            menuRef={slashMenuRef}
            listId={suggestId}
            query={String(argState ? argState.argText || "" : mentionState?.query || "").replace(/^@/, "")}
            sections={pickerUserSections}
            activeIndex={pickerIndex}
            onHover={setPickerIndex}
            onPick={pickMentionItem}
            compact={compactUi}
            self={argState?.cmd.args?.[0]?.optional ? me : null}
          />
        ) : pickerKind === "duration" ? (
          <DurationPicker
            key="slash-duration"
            menuRef={slashMenuRef}
            listId={suggestId}
            durations={TIMEOUT_DURATIONS}
            activeIndex={pickerIndex}
            onHover={setPickerIndex}
            onPick={(d) => fillArg(d.token)}
            target={timeoutTarget}
            compact={compactUi}
          />
        ) : pickerKind === "count" ? (
          <CountPicker
            key="slash-count"
            menuRef={slashMenuRef}
            listId={suggestId}
            counts={PURGE_COUNTS}
            activeIndex={pickerIndex}
            onHover={setPickerIndex}
            onPick={(c) => {
              const next = `${message.split(" ")[0]} ${c}`;
              setMessage(next);
              focusInputAt(next.length);
            }}
            compact={compactUi}
          />
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {pollSheetOpen ? (
          <PollCreateSheet
            key="poll-create"
            compact={compactUi}
            targetLabel={
              activeChannel?.id
                ? t("polls.create.targetChannel", { name: activeChannel.name || t("polls.create.channelFallback") })
                : activeGroup
                  ? t("polls.create.targetGroup", { name: activeGroup.name || t("polls.create.groupFallback") })
                  : activeDmUser
                    ? t("polls.create.targetDm", { name: activeDmUser.displayName || activeDmUser.display_name || activeDmUser.username })
                    : ""
            }
            onClose={() => {
              setPollSheetOpen(false);
              focusInputAt(0);
            }}
            onSubmit={async (poll) => {
              onSend?.(withReply({ type: "poll", poll }));
              onClearReply?.();
              return { ok: true };
            }}
          />
        ) : null}
        {banConfirm ? (
          <BanConfirm
            key="ban-confirm"
            targetName={banConfirm.targetName}
            reason={banConfirm.reason}
            onCancel={() => {
              setBanConfirm(null);
              focusInputAt();
            }}
            onConfirm={(reason) => {
              const text = `${banConfirm.first} @${banConfirm.handle}${reason ? ` ${reason}` : ""}`;
              setBanConfirm(null);
              onSend?.(withReply(text));
              setMessage("");
              onClearReply?.();
            }}
          />
        ) : null}
      </AnimatePresence>

      {glass && showAttachmentMenu && (
        <button
          type="button"
          className="g-attach-scrim"
          aria-label={t("Close")}
          onClick={() => setShowAttachmentMenu(false)}
        />
      )}
      {(() => {
        const attachMenu = (
      <AnimatePresence>
        {showAttachmentMenu && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className={glass ? "attachment-menu g-open" : "attachment-menu is-ported"}
            style={glass ? undefined : (attachPos || { visibility: "hidden" })}
            ref={attachMenuRef}
            id={attachPopupId}
            role="menu"
            aria-label={t("Add Attachment")}
            onKeyDown={onAttachMenuKeyDown}
          >
            <button type="button" role="menuitem" className="attachment-item" onClick={() => { imageInputRef.current?.click(); setShowAttachmentMenu(false); }}>
              <div className="attachment-icon"><ImagePlus size={22} /></div>
              <span className="attachment-label">{t("Upload Image")}</span>
            </button>
            <button type="button" role="menuitem" className="attachment-item" onClick={() => { fileInputRef.current?.click(); setShowAttachmentMenu(false); }}>
              <div className="attachment-icon"><Paperclip size={22} /></div>
              <span className="attachment-label">{t("Upload File")}</span>
            </button>
            <button type="button" role="menuitem" className="attachment-item" onClick={() => { hapticImpactLight(); setShowGiphy(true); setShowAttachmentMenu(false); }}>
              <div className="attachment-icon"><span className="attachment-gif-badge" aria-hidden="true">GIF</span></div>
              <span className="attachment-label">{t("Send GIF")}</span>
            </button>
            {gamesOn && gameChat && !editing ? (
              <button type="button" role="menuitem" className="attachment-item" data-testid="attach-game" onClick={() => { hapticImpactLight(); setShowAttachmentMenu(false); setShowGamePicker(true); }}>
                <div className="attachment-icon"><Gamepad2 size={22} /></div>
                <span className="attachment-label">{t("cgm.start")}</span>
              </button>
            ) : null}
            {schedTarget && !editing ? (
              <button type="button" role="menuitem" className="attachment-item" data-testid="attach-schedule" onClick={() => openSchedule("new")}>
                <div className="attachment-icon"><Clock size={22} /></div>
                <span className="attachment-label">{t("msg4.schedule.menu")}</span>
              </button>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>
        );
        return glass || typeof document === "undefined" ? attachMenu : createPortal(attachMenu, document.body);
      })()}

      {showGamePicker && gameChat ? (
        <GamePicker
          anchorRef={attachBtnRef}
          scope={gameChat.scope}
          glass={glass}
          onClose={() => setShowGamePicker(false)}
          onStart={(kind) => {
            setShowGamePicker(false);
            runGameStart(kind, null);
          }}
          onPickPerson={(kind) => {
            setShowGamePicker(false);
            const c = gameCommandsFor(t);
            const next = `/${c.cmd} ${c[kind]} @`;
            setMessage(next);
            focusInputAt(next.length);
          }}
        />
      ) : null}

      <AnimatePresence>
        {showEmojiPicker && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.95 }}
            className="emoji-picker"
            ref={emojiPickerRef}
            id={emojiPopupId}
            role="dialog"
            aria-label={t("Emojis")}
            onKeyDown={onEmojiPickerKeyDown}
          >
            <ExpressionTabs
              tab={pickerTab}
              onTab={(next) => { setPickerTab(next); setPickerHover(null); }}
              onGif={editing ? null : () => { setShowEmojiPicker(false); setShowGiphy(true); }}
              onClose={closeEmojiPicker}
            />
            <ExpressionSearch kind={pickerTab} value={pickerQuery} onChange={setPickerQuery} />
            {pickerTab === "sticker" ? (
              <div className="emoji-picker-body sxp-sticker-body">
                <StickerPacks
                  serverId={exprServerId}
                  serverName={exprServerName}
                  query={pickerQuery}
                  builtin={DESCALL_STICKERS}
                  disabled={disabled || slowmodeBlocked || Boolean(editing)}
                  onSend={(token) => sendSticker({ token })}
                  onHover={setPickerHover}
                />
              </div>
            ) : (
            <div className="emoji-picker-body">
              <ServerEmojiSections
                serverId={exprServerId}
                serverName={exprServerName}
                query={pickerQuery}
                onPick={(it) => insertEmoji(`${it.token} `)}
                onHover={setPickerHover}
              />
              {pickerQuery.trim() ? (
                <div className="emoji-category">
                  <div className="emoji-grid">
                    {searchEmojis(pickerQuery).map((em) => (
                      <button key={em} type="button" className="emoji-btn" onClick={() => insertEmoji(em)}>{em}</button>
                    ))}
                  </div>
                </div>
              ) : (
              <>
              {/* Descall logo emoji (inserted as text) and stickers (sent at once), messaging phase 4. */}
              <div className="emoji-category ds-picker" data-testid="ds-picker">
                {/* Quick row (owner pick B): Dürt (1:1 friend DM only, counts for the streak) and Selam ver. */}
                <div className={`ds-quick${pokeQuick ? "" : " is-single"}`} data-testid="ds-quick">
                  {pokeQuick ? pokeQuick(() => setShowEmojiPicker(false)) : null}
                  {waveSticker ? (
                    <button type="button" className="ds-quick-btn is-wave" onClick={() => sendSticker(waveSticker)} disabled={disabled || slowmodeBlocked || Boolean(editing)} title={t("msg4.stickers.sayHi")} aria-label={t("msg4.stickers.sayHi")} data-testid="ds-quick-wave">
                      <img src={waveSticker.src} alt="" draggable={false} />
                      <span className="ds-quick-l">{t("msg4.stickers.sayHi")}</span>
                    </button>
                  ) : null}
                </div>
                <span className="emoji-category-name">{t("msg4.stickers.emojiTitle")}</span>
                <div className="emoji-grid">
                  {DESCALL_EMOJI.map((em) => (
                    <button key={em.id} type="button" className="emoji-btn ds-emoji-btn" onClick={() => insertEmoji(`${em.token} `)} title={t(em.label)} aria-label={t(em.label)} data-testid={`ds-emoji-${em.id}`}>
                      <img src={em.src} alt="" draggable={false} />
                    </button>
                  ))}
                </div>
                <span className="emoji-category-name">{t("msg4.stickers.stickerTitle")}</span>
                <div className="ds-sticker-grid">
                  {DESCALL_STICKERS.map((st) => (
                    <button key={st.id} type="button" className="ds-sticker-btn" onClick={() => sendSticker(st)} disabled={disabled || slowmodeBlocked || Boolean(editing)} title={t(st.label)} aria-label={t(st.label)} data-testid={`ds-sticker-${st.id}`}>
                      <img src={st.src} alt="" draggable={false} />
                    </button>
                  ))}
                </div>
              </div>
              {EMOJI_CATEGORIES.map((cat) => (
                <div key={cat.nameKey} className="emoji-category">
                  <span className="emoji-category-name">{t(cat.nameKey)}</span>
                  <div className="emoji-grid">
                    {cat.emojis.map((em) => (
                      <button key={em} type="button" className="emoji-btn" onClick={() => insertEmoji(em)}>{em}</button>
                    ))}
                  </div>
                </div>
              ))}
              </>
              )}
            </div>
            )}
            <PickerFooter item={pickerHover} kind={pickerTab === "sticker" ? "sticker" : "emoji"} />
          </motion.div>
        )}
      </AnimatePresence>

      <input ref={imageInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,video/x-m4v,.mov,.m4v" style={{ display: "none" }} onChange={uploadFile} />
      <input ref={fileInputRef} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rar,.json" style={{ display: "none" }} onChange={uploadFile} />

      <div className="composer-row">
      <div className="composer-left">
        <motion.button
          ref={attachBtnRef}
          className={`composer-action-btn${glass && showAttachmentMenu ? " is-open" : ""}`}
          disabled={voiceOn}
          onClick={(e) => {
            if (!showAttachmentMenu) {
              hapticImpactLight();
              popupFocusRef.current = popupTakesFocus(e);
            }
            setShowAttachmentMenu(!showAttachmentMenu);
          }}
          onKeyDown={onPopupToggleKeyDown(showAttachmentMenu, closeAttachMenu)}
          aria-haspopup="menu"
          aria-expanded={showAttachmentMenu}
          aria-controls={showAttachmentMenu ? attachPopupId : undefined}
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.9 }}
          title={t("Add Attachment")}
          aria-label={t("Add Attachment")}
        >
          <Plus size={24} />
        </motion.button>
      </div>

      {voiceOn ? (
        <VoiceRecorderBar
          voice={voice}
          canSend={!slowmodeBlocked && !disabled}
          canContinue={voiceCanContinue(voice.state)}
          sendHint={slowmodeBlocked ? t("Slowmode: wait {time}", { time: formatSlowmode(slowmodeRemaining, locale) }) : ""}
          onDelete={voice.remove}
          onStop={voice.stop}
          onContinue={continueRecording}
          onSend={sendVoice}
        />
      ) : (
      <>
      <div className="composer-input-wrapper">
          <textarea
            ref={setInputEl}
            onPaste={onPaste}
            value={message}
            onSelect={(e) => setCaretPos(e.currentTarget.selectionStart ?? 0)}
            onChange={(e) => {
              setCaretPos(e.target.selectionStart ?? e.target.value.length);
              setMessage(e.target.value);
              if (e.target.value) emitTypingStart();
              else emitTypingStop();
            }}
            onCompositionStart={() => { composingRef.current = true; }}
            onCompositionEnd={() => { composingRef.current = false; }}
            onKeyDown={handleKeyDown}
            onContextMenu={composerFormat.onContextMenu}
            role="combobox"
            aria-autocomplete="list"
            aria-haspopup="listbox"
            aria-expanded={suggestOpen}
            aria-controls={suggestOpen ? suggestId : undefined}
            aria-activedescendant={suggestActive >= 0 ? optionId(suggestId, suggestActive) : undefined}
            enterKeyHint="send"
            aria-label={composerLabel}
            placeholder={dragOver ? t("Drop file to attach…") : (glass && activeChannel?.name && !activeDmUser && !activeGroup ? t("Message #{name}…", { name: channelDisplayName(activeChannel) }) : t("Message…"))}
            className="composer-input"
            rows={1}
            style={{ minHeight: "44px", resize: "none" }}
          />
      </div>

      <div className="composer-right">
        {giftAction}
        <motion.button ref={emojiBtnRef} className="composer-action-btn" onClick={(e) => {
          if (!showEmojiPicker) {
            hapticImpactLight();
            popupFocusRef.current = popupTakesFocus(e);
          }
          setShowEmojiPicker(!showEmojiPicker);
        }} onKeyDown={onPopupToggleKeyDown(showEmojiPicker, closeEmojiPicker)} whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }} title={t("Emoji")} aria-label={t("Emoji")}
          aria-haspopup="dialog" aria-expanded={showEmojiPicker} aria-controls={showEmojiPicker ? emojiPopupId : undefined}>
          <Smile size={24} />
        </motion.button>

          <motion.button
            className={`composer-action-btn${canVoiceHere && !uploading && !slowmodeBlocked ? "" : " is-disabled"}`}
            data-testid="composer-mic"
            onClick={() => {
              if (!canVoiceHere) {
                showUploadError(t("chperm.noVoiceMessages"));
                return;
              }
              startRecording();
            }}
            aria-disabled={canVoiceHere && !uploading && !slowmodeBlocked ? undefined : true}
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            title={canVoiceHere ? t("Voice Message") : t("chperm.noVoiceMessages")}
            aria-label={t("Voice Message")}
          >
            <Mic size={24} />
          </motion.button>

        <motion.button
          className={`composer-send-btn ${canSend ? "active" : ""}${sendFlash ? " is-flashing" : ""}`}
          onClick={() => {
            if (sendHeldRef.current) { sendHeldRef.current = false; return; }
            handleSend();
          }}
          // Right click / long press on Send: send later (messaging phase 4).
          onContextMenu={(e) => {
            if (editing || !schedTarget || !message.trim() || pendingAttach) return;
            e.preventDefault();
            openSchedule("new");
          }}
          onMouseDown={keepFocusOnSend}
          onPointerDown={(e) => {
            keepFocusOnSend(e);
            if (e.pointerType === "mouse" || editing || !schedTarget || !message.trim() || pendingAttach) return;
            clearTimeout(sendHoldRef.current);
            sendHoldRef.current = window.setTimeout(() => {
              sendHeldRef.current = true;
              hapticImpactLight();
              openSchedule("new");
            }, 520);
          }}
          onPointerUp={() => clearTimeout(sendHoldRef.current)}
          onPointerCancel={() => clearTimeout(sendHoldRef.current)}
          onPointerLeave={() => clearTimeout(sendHoldRef.current)}
          disabled={!canSend || disabled}
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          title={editing ? t("Save") : t("Send Message")}
          aria-label={editing ? t("Save") : t("Send Message")}
        >
          <span className="composer-send-flash" aria-hidden />
          {editing ? <Check size={20} /> : <Send size={20} />}
        </motion.button>
      </div>
      </>
      )}
      </div>
    </div>
  );
}

// Memoized: ChatPanel re-renders on its own for typing indicators (lib/typingStore)
// and its other local state; the composer's props are unchanged then, so it skips.
export default memo(MessageComposer);
