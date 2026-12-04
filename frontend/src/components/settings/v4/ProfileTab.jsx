// Settings v4 "Profil" (owner pick draft A, docs/design/settings-v4/profile/draft-a*.html).
// The live profile card (real banner, avatar with its effect, name effect, Descall+, badges,
// staff badge), the four summary tiles, Kimlik, Bağlantılar, Kimler ne görür and one save bar.
// Text drafts (name, bio, status) stay in UserPanel (its close guard reads them); links,
// visibility and the status timer are drafted here and saved through /api/me/profile.
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useT, useLocale } from "../../../context/LocaleContext";
import { Avatar } from "../../ui/Avatar";
import AdminBadge from "../../social/AdminBadge";
import PremiumBadge from "../../../premium/PremiumBadge.jsx";
import { ProfileBadgeRow } from "../../badges/BadgeVault";
import { NameEffectText } from "../../ui/Cosmetics";
import {
  Eye, Share2, Trash2, Image as ImageIcon, Camera, Upload, Lock, AtSign, Type, List, MessageSquare, Clock, Check,
  User, RefreshCw, AlertTriangle, Smile,
} from "../../ui/Icon.jsx";
import { artUrl } from "../../../lib/stillArt.js";
import { cssUrl } from "../../../lib/cssUrl";
import { fallbackBanner } from "../../../lib/settingsProfileCard";
import { STATUS_EMOJIS, splitStatusEmoji } from "../../../lib/statusPresets";
import { copyText } from "../../../lib/copyText";
import { inviteShortUrl } from "../../../lib/inviteShare";
import { confirmAction, promptAction } from "../../../lib/glassConfirm";
import { isUserAdmin } from "../../../lib/userProfile";
import {
  completeness, normalizeVisibility, visibilitySummary, sameVisibility, sameLinks, upsertLink, moveLink,
  CLEAR_OPTIONS, expiryFor, toLocalInputValue, MAX_TIMER_MS,
} from "../../../lib/profileV4.js";
import { getProfileExtras, saveProfileExtras, getProfileViews, verifyProfileLink } from "../../../api/profileExtras.js";
import { ProfileTiles, LinksCard, VisibilityCard, S4pSelect, useTimerLabel } from "./ProfileTabParts.jsx";
import "../../../styles/settings-v4-profile.css";

const ProfileGifNote = lazy(() => import("../../../plus2/ProfileGifNote.jsx"));
const UserProfileModal = lazy(() => import("../../social/UserProfileModal"));

const LINK_ERRORS = new Set(["link_empty", "link_invalid", "link_https_only", "link_too_long", "links_too_many", "link_duplicate", "links_invalid"]);

function linksFromServer(list) {
  return (Array.isArray(list) ? list : []).map((l) => ({ url: l.url, kind: l.kind, label: l.label, verified: Boolean(l.verified) }));
}

export default function ProfileTab({
  me,
  avatarUrl,
  bannerUrl,
  effectiveBannerUrl,
  displayName,
  setDisplayName,
  bio,
  setBio,
  customStatus,
  setCustomStatus,
  statusEmojiOpen,
  setStatusEmojiOpen,
  avatarUploading,
  bannerUploading,
  openPicker,
  onRemoveAvatar,
  onRemoveBanner,
  onSaveProfile,
  onCancelProfile,
  savingProfile,
  profileError,
  usernameLocked,
  onChangeUsername,
  usernameFlash,
  phoneGlass = false,
  previewOpen = false,
  onPreviewChange,
  onExtrasDirtyChange,
  fileInputs = null,
  myStatus = "online",
  isMobile = false,
}) {
  const t = useT();
  const { locale } = useLocale();
  const timerLabel = useTimerLabel();

  /* ── Extras (links, visibility, status timer) ── */
  const [extras, setExtras] = useState({ loaded: false, ready: true, visibility: normalizeVisibility(me?.profileVisibility), links: linksFromServer(me?.profileLinks), expiresAt: me?.customStatusExpiresAt || null });
  const [links, setLinks] = useState(() => linksFromServer(me?.profileLinks));
  const [visibility, setVisibility] = useState(() => normalizeVisibility(me?.profileVisibility));
  const initialClear = extras.expiresAt ? "keep" : "never";
  const [clearOpt, setClearOpt] = useState(initialClear);
  const [customAt, setCustomAt] = useState("");
  const [views, setViews] = useState(null);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [verifying, setVerifying] = useState("");
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const applyExtras = useCallback((data) => {
    const next = {
      loaded: true,
      ready: data?.ready !== false,
      visibility: normalizeVisibility(data?.visibility),
      links: linksFromServer(data?.links),
      expiresAt: data?.customStatusExpiresAt || null,
    };
    setExtras(next);
    setLinks(next.links);
    setVisibility(next.visibility);
    setClearOpt(next.expiresAt ? "keep" : "never");
    setCustomAt("");
    return next;
  }, []);

  useEffect(() => {
    let live = true;
    getProfileExtras().then((d) => { if (live) applyExtras(d); }).catch(() => { if (live) setExtras((e) => ({ ...e, loaded: true })); });
    getProfileViews().then((d) => { if (live) setViews(d && d.ready ? d : { ready: false }); }).catch(() => { if (live) setViews({ ready: false }); });
    return () => { live = false; };
  }, [applyExtras]);

  // The remaining time of the status timer ticks while the tab is open.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  /* ── Dirty state ── */
  const savedName = me?.displayName || me?.display_name || me?.username || "";
  const savedStatus = me?.customStatus || me?.custom_status || "";
  const textDirty = (displayName || "") !== savedName || (bio || "") !== (me?.bio || "") || (customStatus || "") !== savedStatus;
  const statusText = (customStatus || "").trim();
  const timerDirty = extras.ready && Boolean(statusText) && clearOpt !== initialClear;
  const extrasDirty = extras.ready && (!sameLinks(links, extras.links) || !sameVisibility(visibility, extras.visibility) || timerDirty);
  const dirty = textDirty || extrasDirty;

  useEffect(() => {
    onExtrasDirtyChange?.(extrasDirty);
  }, [extrasDirty, onExtrasDirtyChange]);
  useEffect(() => () => onExtrasDirtyChange?.(false), [onExtrasDirtyChange]);

  /* ── Refs for "Tamamla", "Süreyi değiştir", "Ayarla" ── */
  const nameRef = useRef(null);
  const bioRef = useRef(null);
  const statusRef = useRef(null);
  const clearRef = useRef(null);
  const visCardRef = useRef(null);
  const visFirstRef = useRef(null);

  const focusEl = (el) => {
    if (!el) return;
    el.scrollIntoView?.({ block: "center", behavior: "smooth" });
    setTimeout(() => el.focus?.({ preventScroll: true }), 220);
  };

  const shopBanner = Boolean(me?.equippedBanner?.asset_url);
  const hasOwnAvatar = Boolean(avatarUrl || me?.avatarUrl || me?.avatar_url);
  const shownName = (displayName || "").trim() || me?.username || t("User");
  const handle = String(me?.username || "user").toLowerCase();
  const complete = completeness({
    avatarUrl: avatarUrl || me?.avatarUrl,
    bannerUrl: effectiveBannerUrl,
    displayName,
    username: me?.username,
    nameSet: Boolean(me?.displayName || me?.display_name),
    bio,
    customStatus,
    links: extras.ready ? links : [{ url: "-" }],
  });
  const stepLabel = (s) => t(`s4p.step_${s}`);
  const visSummary = visibilitySummary(visibility);
  const { emoji: statusEmoji, text: statusOnly } = splitStatusEmoji(customStatus);

  /* ── Links ── */
  const linkError = (code) => (LINK_ERRORS.has(code) ? t(`s4p.err_${code}`) : t("s4p.err_link_invalid"));
  const editLink = async (index = -1) => {
    let value = index >= 0 ? links[index]?.url || "" : "";
    let message = t("s4p.linkDialogHint");
    for (;;) {
      const raw = await promptAction({
        title: index >= 0 ? t("s4p.linkEditTitle") : t("s4p.linkAddTitle"),
        message,
        defaultValue: value,
        placeholder: t("s4p.linkPlaceholder"),
        confirmLabel: index >= 0 ? t("Save") : t("s4p.linkAddConfirm"),
        cancelLabel: t("Cancel"),
      });
      if (raw == null) return;
      const res = upsertLink(links, raw, index);
      if (res.ok) {
        setLinks(res.links);
        return;
      }
      value = String(raw);
      message = linkError(res.error);
    }
  };
  const removeLink = (index) => setLinks((l) => l.filter((_, i) => i !== index));
  const moveLinkAt = (index, delta) => setLinks((l) => moveLink(l, index, delta));
  const verifyLink = async (index) => {
    const link = links[index];
    if (!link) return;
    if (!extras.links.some((l) => l.url === link.url) || extrasDirty) {
      setNotice(t("s4p.verifySaveFirst"));
      return;
    }
    const snippet = `<a rel="me" href="${inviteShortUrl(me?.username)}">Descall</a>`;
    const copiedOk = await copyText(snippet);
    const go = await confirmAction({
      title: t("s4p.verifyTitle"),
      message: `${t("s4p.verifyBody")}\n\n${snippet}\n\n${copiedOk ? t("s4p.verifyCopied") : ""}`.trim(),
      confirmLabel: t("s4p.verifyCheck"),
      cancelLabel: t("Cancel"),
      danger: false,
    });
    if (!go) return;
    setVerifying(link.url);
    setNotice("");
    try {
      const res = await verifyProfileLink(link.url);
      applyExtras(res);
      setNotice(res?.verified ? t("s4p.verifyOk") : res?.reason === "no_rel_me" ? t("s4p.verifyNoRelMe") : t("s4p.verifyUnreachable"));
    } catch (err) {
      setNotice(err?.status === 429 ? err.message : t("s4p.verifyUnreachable"));
    } finally {
      setVerifying("");
    }
  };

  /* ── Save / cancel ── */
  const save = async () => {
    if (saving || savingProfile) return;
    setError("");
    setNotice("");
    let patch = null;
    if (extras.ready) {
      patch = {};
      if (!sameLinks(links, extras.links)) patch.links = links.map((l) => l.url);
      if (!sameVisibility(visibility, extras.visibility)) patch.visibility = visibility;
      if (!statusText) {
        if (extras.expiresAt) patch.customStatusExpiresAt = null;
      } else if (clearOpt !== initialClear || (textDirty && customStatus !== savedStatus && clearOpt !== "keep" && clearOpt !== "never")) {
        const ex = expiryFor(clearOpt, { custom: customAt, saved: extras.expiresAt });
        if (!ex.ok) {
          setError(t(`s4p.err_${ex.error}`));
          focusEl(clearRef.current);
          return;
        }
        if (ex.value !== extras.expiresAt) patch.customStatusExpiresAt = ex.value;
      }
      if (!Object.keys(patch).length) patch = null;
    }
    setSaving(true);
    try {
      if (textDirty) {
        const ok = await onSaveProfile?.();
        if (ok === false) return;
      }
      if (patch) {
        try {
          applyExtras(await saveProfileExtras(patch));
        } catch (err) {
          const code = err?.serverText;
          setError(LINK_ERRORS.has(code) ? linkError(code) : code === "not_ready" ? t("s4p.notReady") : t("s4p.extrasFailed"));
          return;
        }
      }
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
    } finally {
      setSaving(false);
    }
  };
  const cancel = () => {
    onCancelProfile?.();
    setLinks(extras.links);
    setVisibility(extras.visibility);
    setClearOpt(initialClear);
    setCustomAt("");
    setError("");
    setNotice("");
  };

  const copyLink = async () => {
    const ok = await copyText(inviteShortUrl(me?.username));
    setCopied(ok ? "ok" : "fail");
    setTimeout(() => setCopied(false), 2000);
  };

  const runComplete = () => {
    const step = complete.missing[0];
    if (step === "avatar") openPicker("avatar");
    else if (step === "banner") openPicker("banner");
    else if (step === "name") focusEl(nameRef.current);
    else if (step === "bio") focusEl(bioRef.current);
    else if (step === "status") focusEl(statusRef.current);
    else if (step === "links") editLink(-1);
  };

  const clearOptions = useMemo(() => {
    const list = [];
    if (extras.expiresAt) list.push({ value: "keep", label: timerLabel(extras.expiresAt, now) });
    for (const o of CLEAR_OPTIONS) list.push({ value: o, label: t(`s4p.clear_${o}`) });
    return list;
  }, [extras.expiresAt, now, t, timerLabel]);

  const saveBusy = saving || savingProfile;
  const showSavebar = dirty || savedFlash || saveBusy;
  const bannerStyle = effectiveBannerUrl
    ? { background: `${cssUrl(artUrl(effectiveBannerUrl))} center/cover no-repeat` }
    : { background: fallbackBanner(me?.username) };
  const statusPill = statusText ? (
    <span className="s4p-pill" data-testid="s4p-status-pill">
      {statusEmoji ? <span className="em" aria-hidden="true">{statusEmoji}</span> : <MessageSquare size={14} aria-hidden="true" />}
      <span className="tx">{statusOnly}</span>
    </span>
  ) : null;

  return (
    <div className={`s4p-root${phoneGlass ? " is-phone-glass" : ""}${isMobile ? " is-mobile" : ""}`} data-testid="s4p-root">
      <div className="s4p-wrap">
        {!phoneGlass ? (
          <header className="s4p-hdr">
            <div className="s4p-hdr-t">
              <h2 className="s4p-h1">{t("settings.profile")}</h2>
              <p className="s4p-lead">{t("s4p.lead")}</p>
            </div>
            <div className="s4p-hdr-acts">
              <button type="button" className="s4p-btn sec" onClick={() => onPreviewChange?.(true)} data-testid="s4p-preview"><Eye size={16} />{t("s4p.preview")}</button>
              <button type="button" className="s4p-btn sec" onClick={copyLink} data-testid="s4p-copy-link">
                {copied === "ok" ? <Check size={16} /> : <Share2 size={16} />}
                {copied === "ok" ? t("s4p.linkCopied") : copied === "fail" ? t("Could not copy to clipboard") : t("s4p.copyLink")}
              </button>
            </div>
          </header>
        ) : null}
        <span className="s4p-sr" aria-live="polite">{copied === "ok" ? t("s4p.linkCopied") : ""}</span>

        {/* Profile card */}
        <section className="s4p-card s4p-hero" aria-label={t("s4p.cardAria")} data-testid="s4p-hero">
          <div className="s4p-ban" style={bannerStyle} data-testid="s4p-banner">
            <div className="s4p-ban-acts">
              {bannerUrl && !shopBanner ? (
                <button type="button" className="s4p-gch icon" onClick={onRemoveBanner} disabled={bannerUploading} aria-label={t("s4p.bannerRemove")} title={t("s4p.bannerRemove")} data-testid="s4p-banner-remove">
                  <Trash2 size={15} />
                </button>
              ) : null}
              <button type="button" className="s4p-gch" onClick={() => !bannerUploading && openPicker("banner")} disabled={bannerUploading} data-testid="s4p-banner-change">
                {bannerUploading ? <RefreshCw size={15} className="us-spin" /> : <ImageIcon size={15} />}
                <span className="w">{effectiveBannerUrl ? t("s4p.bannerChange") : t("s4p.bannerAdd")}</span>
                <span className="n">{t("s4p.bannerShort")}</span>
              </button>
            </div>
          </div>
          <div className="s4p-body">
            <div className="s4p-avw">
              <Avatar name={shownName} size={104} user={{ ...me, avatarUrl: avatarUrl || me?.avatarUrl }} animate="always" loading="eager" />
              <button type="button" className="s4p-cam" onClick={() => !avatarUploading && openPicker("avatar")} disabled={avatarUploading} aria-label={t("s4p.photoChange")} data-testid="s4p-avatar-cam">
                {avatarUploading ? <RefreshCw size={15} className="us-spin" /> : <Camera size={15} />}
              </button>
            </div>
            <div className="s4p-who">
              <div className="s4p-nm" data-testid="s4p-name">
                <NameEffectText user={me}>{shownName}</NameEffectText>
                <PremiumBadge user={me} variant="inline" />
              </div>
              <div className="s4p-hd">
                <span>@{handle}</span>
                {usernameLocked ? (
                  <span className="s4p-lockpill" title={t("This account's username is tied to admin access and can't be changed.")}><Lock size={11} />{t("Locked")}</span>
                ) : usernameFlash ? (
                  <span className="s4p-lockpill ok">{t("Updated")}</span>
                ) : null}
              </div>
              <div className="s4p-bd">
                <ProfileBadgeRow user={me} me={me} size={phoneGlass ? "ios" : "md"} />
                {isUserAdmin(me) ? <AdminBadge user={me} variant="chip" /> : null}
              </div>
              <div className="s4p-pill-phone">{statusPill}</div>
            </div>
            <div className="s4p-acts">
              <div className="r">
                {hasOwnAvatar ? (
                  <button type="button" className="s4p-btn ghost" onClick={onRemoveAvatar} disabled={avatarUploading} data-testid="s4p-photo-remove">
                    <Trash2 size={15} /><span className="w">{t("Remove photo")}</span><span className="n">{t("s4p.removeShort")}</span>
                  </button>
                ) : null}
                <button type="button" className="s4p-btn pri" onClick={() => !avatarUploading && openPicker("avatar")} disabled={avatarUploading} data-testid="s4p-photo-change">
                  <Upload size={15} />
                  <span className="w">{avatarUploading ? t("Uploading…") : hasOwnAvatar ? t("Change photo") : t("Upload photo")}</span>
                  <span className="n">{avatarUploading ? t("Uploading…") : t("s4p.changeShort")}</span>
                </button>
              </div>
              <span className="s4p-hint">{t("JPG, PNG, WebP or GIF, up to 8 MB. GIFs stay animated.")}</span>
              <Suspense fallback={null}><ProfileGifNote avatarUrl={avatarUrl} bannerUrl={bannerUrl} /></Suspense>
            </div>
          </div>
          <div className="s4p-about">
            <div>
              <h4>{t("s4p.about")}</h4>
              <p className={bio.trim() ? "" : "mut"}>{bio.trim() || t("s4p.noBio")}</p>
            </div>
            <div className="s4p-about-st">
              <h4>{t("s4p.status")}</h4>
              {statusPill || <p className="mut">{t("s4p.noStatus")}</p>}
            </div>
          </div>
        </section>
        {fileInputs}

        {profileError || error ? (
          <div className="s4p-alert" role="alert"><AlertTriangle size={15} /><span>{error || profileError}</span></div>
        ) : null}
        {notice ? <div className="s4p-note" role="status">{notice}</div> : null}

        <ProfileTiles
          complete={complete}
          onComplete={runComplete}
          stepLabel={stepLabel}
          views={views}
          statusText={(me?.customStatus || me?.custom_status || "").trim()}
          expiresAt={extras.expiresAt}
          now={now}
          onTimer={() => focusEl(clearRef.current)}
          onAddStatus={() => focusEl(statusRef.current)}
          visSummary={visibilitySummary(extras.visibility)}
          onVisibility={() => { visCardRef.current?.scrollIntoView?.({ block: "start", behavior: "smooth" }); focusEl(visFirstRef.current); }}
          extrasReady={extras.ready}
        />

        <div className="s4p-grid2">
          <section className="s4p-group" aria-labelledby="s4p-id-h">
            <div className="s4p-gh" aria-hidden="true">{t("Identity")}</div>
            <div className="s4p-card s4p-ident">
              <div className="s4p-card-h">
                <span className="s4p-hi c-blue"><User size={16} /></span>
                <h3 id="s4p-id-h">{t("Identity")}</h3>
              </div>
              <div className="s4p-form">
                <div className="s4p-field">
                  <label htmlFor="s4p-dn"><Type size={13} aria-hidden="true" />{t("Display name")}</label>
                  <div className="s4p-inp">
                    <input id="s4p-dn" ref={nameRef} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder={t("Your display name")} maxLength={32} data-testid="s4p-display-name" />
                    <span className="cnt tnum" aria-hidden="true">{(displayName || "").length}/32</span>
                  </div>
                </div>
                <div className="s4p-field">
                  <span className="lab" id="s4p-un-l"><AtSign size={13} aria-hidden="true" />{t("Username")}</span>
                  <div className="s4p-lockrow" aria-labelledby="s4p-un-l">
                    <span className="g">@{handle}</span>
                    {usernameLocked ? (
                      <span className="s4p-lockpill"><Lock size={11} />{t("Locked")}</span>
                    ) : (
                      <button type="button" className="s4p-btn sm ghost" onClick={onChangeUsername}><AtSign size={13} />{t("Change")}</button>
                    )}
                  </div>
                  {usernameLocked ? <span className="s4p-hint w">{t("This account's username is tied to admin access and can't be changed.")}</span> : null}
                </div>
                <div className="s4p-field">
                  <label htmlFor="s4p-bio"><List size={13} aria-hidden="true" />{t("Bio")}</label>
                  <div className="s4p-ta-wrap">
                    <textarea id="s4p-bio" ref={bioRef} className="s4p-ta" value={bio} onChange={(e) => setBio(e.target.value)} placeholder={t("Tell others about yourself…")} rows={3} maxLength={190} data-testid="s4p-bio" />
                    <span className="cnt tnum" aria-hidden="true">{bio.length}/190</span>
                  </div>
                </div>
                <div className="s4p-field">
                  <label htmlFor="s4p-st"><MessageSquare size={13} aria-hidden="true" />{t("Custom status")}</label>
                  <div className="s4p-st-row">
                    <button
                      type="button"
                      className="s4p-st-icon"
                      onClick={() => setStatusEmojiOpen((v) => !v)}
                      aria-label={t("s4p.statusSymbol")}
                      aria-expanded={statusEmojiOpen}
                      data-testid="s4p-status-symbol"
                    >
                      {statusEmoji ? <span className="em">{statusEmoji}</span> : <Smile size={18} />}
                    </button>
                    <div className="s4p-inp">
                      <input
                        id="s4p-st"
                        ref={statusRef}
                        value={statusOnly}
                        onChange={(e) => {
                          const next = e.target.value;
                          setCustomStatus(statusEmoji ? `${statusEmoji} ${next}`.trim() : next);
                        }}
                        placeholder={t("What's on your mind?")}
                        maxLength={60}
                        data-testid="s4p-status"
                      />
                      <span className="cnt cnt-st tnum" aria-hidden="true">{statusOnly.length}/60</span>
                    </div>
                  </div>
                  {statusEmojiOpen ? (
                    <div className="s4p-emoji-grid" role="listbox" aria-label={t("s4p.statusSymbol")}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={!statusEmoji}
                        className={`s4p-emoji${!statusEmoji ? " on" : ""}`}
                        onClick={() => { setCustomStatus(statusOnly); setStatusEmojiOpen(false); }}
                        aria-label={t("None")}
                      >
                        <MessageSquare size={16} aria-hidden="true" />
                      </button>
                      {STATUS_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          role="option"
                          aria-selected={statusEmoji === em}
                          className={`s4p-emoji${statusEmoji === em ? " on" : ""}`}
                          onClick={() => { setCustomStatus(`${em} ${statusOnly}`.trim()); setStatusEmojiOpen(false); }}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {extras.ready ? (
                    <div className="s4p-st-sub">
                      <label className="l" htmlFor="s4p-clear"><Clock size={13} aria-hidden="true" />{t("s4p.clearLabel")}</label>
                      <S4pSelect
                        id="s4p-clear"
                        selectRef={clearRef}
                        value={clearOpt}
                        onChange={(v) => {
                          setClearOpt(v);
                          if (v === "custom" && !customAt) setCustomAt(toLocalInputValue(Date.now() + 2 * 60 * 60 * 1000));
                        }}
                        options={clearOptions}
                        label={t("s4p.clearLabel")}
                        disabled={!statusText}
                        testId="s4p-clear"
                      />
                    </div>
                  ) : null}
                  {extras.ready && clearOpt === "custom" && statusText ? (
                    <div className="s4p-st-sub">
                      <label className="l" htmlFor="s4p-clear-at">{t("s4p.clearAtLabel")}</label>
                      <input
                        id="s4p-clear-at"
                        type="datetime-local"
                        className="s4p-dt"
                        value={customAt}
                        min={toLocalInputValue(Date.now() + 60 * 1000)}
                        max={toLocalInputValue(Date.now() + MAX_TIMER_MS)}
                        onChange={(e) => setCustomAt(e.target.value)}
                        data-testid="s4p-clear-at"
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </section>

          {extras.ready ? (
            <div className="s4p-side">
              <LinksCard links={links} onAdd={() => editLink(-1)} onEdit={editLink} onRemove={removeLink} onMove={moveLinkAt} onVerify={verifyLink} verifying={verifying} />
              <VisibilityCard visibility={visibility} onChange={setVisibility} cardRef={visCardRef} firstSelectRef={visFirstRef} />
            </div>
          ) : null}
        </div>

        {showSavebar ? (
          <div className="s4p-savewrap">
            <div className={`s4p-savebar${dirty ? " dirty" : ""}`} data-testid="s4p-savebar">
              <span className="msg">
                {dirty ? <i aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
                <span className="w">{savedFlash && !dirty ? t("Saved") : dirty ? t("s4p.unsaved") : t("Saving…")}</span>
                <span className="n">{savedFlash && !dirty ? t("Saved") : dirty ? t("s4p.unsavedShort") : t("Saving…")}</span>
              </span>
              {dirty ? <button type="button" className="s4p-btn ghost" onClick={cancel} disabled={saveBusy} data-testid="s4p-cancel">{t("s4p.discard")}</button> : null}
              <button type="button" className="s4p-btn pri" onClick={save} disabled={saveBusy || !dirty} data-testid="s4p-save">
                <Check size={16} />{saveBusy ? t("Saving…") : savedFlash && !dirty ? t("Saved") : t("Save")}
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {previewOpen ? (
        <Suspense fallback={null}>
          <UserProfileModal
            open
            previewPublic
            onClose={() => onPreviewChange?.(false)}
            userId={me?.id}
            username={me?.username}
            displayName={me?.displayName || me?.display_name}
            avatarUrl={me?.avatarUrl || me?.avatar_url}
            me={me}
            friends={[]}
            onlineUsers={[{ id: me?.id, status: myStatus }]}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
