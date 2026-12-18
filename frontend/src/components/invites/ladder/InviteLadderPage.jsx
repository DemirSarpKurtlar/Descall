/**
 * Davet merdiveni (owner pick draft A, docs/design/invite-growth/draft-a.*): one page with
 * both sides' rewards, the link with one-tap sharing and the QR, the ladder of steps from the
 * live referral rules, the people you invited (Dürt with the time left) and the rules with the
 * editable share message. Layouts: "desk" (main area of the new desktop navigation),
 * "window" (classic desktop / web overlay), "phone" (full page under the tab bar).
 * Rules: lib/inviteLadder.js; text: ./ladderText.js; styles: styles/invite-ladder.css (ivl-).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLocale, useT } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import { nudgeInvitee } from "../../../api/invites.js";
import { copyText } from "../../../lib/copyText.js";
import { draftKeyFor, writeDraft } from "../../../lib/messageDrafts";
import { directPath } from "../../../lib/appRoutes.js";
import { APP_OPEN_URL, displayInviteUrl, inviteShortUrl } from "../../../lib/inviteShare.js";
import {
  buildLadder,
  composeShareText,
  conditionKey,
  friendList,
  friendRow,
  readShareBody,
  ruleLines,
  stepChips,
  writeShareBody,
  SHARE_MAX,
} from "../../../lib/inviteLadder.js";
import { saveImageFile } from "../../../lib/saveImageFile.js";
import { Avatar } from "../../ui/Avatar";
import OverlayPortal from "../../ui/OverlayPortal.jsx";
import {
  Badge,
  Calendar,
  Check,
  ChevronLeft,
  Clock,
  Coins,
  Copy,
  Download,
  Eye,
  Gift,
  HandMetal,
  ImageIcon,
  Info,
  MoreHorizontal,
  Pencil,
  QrCode,
  Share,
  ShieldCheck,
  Sparkle,
  Target,
  Trophy,
  Users,
  X,
} from "../../ui/Icon.jsx";
import { Brand } from "../ui.jsx";
import { fmtCountdown, fmtNum } from "../format.js";
import { svgToPng } from "../qrPng.js";
import { useInviteLadder } from "./ladderData.js";
import { badgeName, partLabel, phoneStepText, stepText } from "./ladderText.js";
import "../../../styles/invite-ladder.css";
import useModalFocus from "../../../hooks/useModalFocus.js";

const CHIP_ICON = { badge: Badge, frame: Target, banner: ImageIcon, glow: Sparkle };
const RULE_ICON = { check: Check, calendar: Calendar, eye: Eye };

function openUrl(url) {
  try {
    window.open(url, "_blank", "noopener,noreferrer");
  } catch {
    /* shell may block */
  }
}

function openCenter() {
  try {
    window.dispatchEvent(new CustomEvent("descall:open-invites"));
  } catch {
    /* no window */
  }
}

/** Phone hero: two lines broken after the first comma, as drawn ("Arkadaşını getir, / ikiniz de kazanın"). */
function heroLines(text) {
  const i = String(text).indexOf(", ");
  if (i < 1) return text;
  return (
    <>
      {text.slice(0, i + 1)}
      <br />
      {text.slice(i + 2)}
    </>
  );
}

/** Ticks once a minute so countdowns stay true while the page is open. */
function useMinute() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function CoinDot({ size = 16 }) {
  return <i className="ivl-coin" style={{ width: size, height: size }} aria-hidden="true" />;
}

function ChipIcon({ icon, size = 12 }) {
  if (icon === "coin") return <CoinDot size={size} />;
  const C = CHIP_ICON[icon] || Badge;
  return <C size={size} aria-hidden="true" />;
}

function ShareTile({ ch, label, onClick, testid }) {
  let glyph;
  if (ch === "wa" || ch === "ig" || ch === "tt") glyph = <Brand name={ch} className="ivl-brand" />;
  else if (ch === "link") glyph = <Copy size={24} aria-hidden="true" />;
  else if (ch === "qr") glyph = <QrCode size={24} aria-hidden="true" />;
  else glyph = ch === "share" ? <Share size={22} aria-hidden="true" /> : <MoreHorizontal size={24} aria-hidden="true" />;
  return (
    <button type="button" className="ivl-sh" onClick={onClick} data-testid={testid}>
      <span className={`ivl-sh-t is-${ch}`}>{glyph}</span>
      <span className="ivl-sh-l">{label}</span>
    </button>
  );
}

export default function InviteLadderPage({ layout = "desk", me = null, onClose = null, initialData = null }) {
  const t = useT();
  const { locale } = useLocale();
  const { toast } = useToast();
  const navigate = useNavigate();
  const live = useInviteLadder("full", { enabled: !initialData });
  const data = initialData || live.data;
  const fetchedAt = live.at || Date.now();
  const now = useMinute();
  const phone = layout === "phone";
  const rulesRef = useRef(null);
  const [copied, setCopied] = useState(false);
  const [nudging, setNudging] = useState(null);
  const [nudged, setNudged] = useState(() => new Set());
  const [qrOpen, setQrOpen] = useState(false);
  const qrRef = useRef(null);
  // The QR sheet keeps Tab inside and hands focus back to the QR button when it closes.
  useModalFocus(qrOpen, qrRef);
  const meId = me?.id || data?.username || "";
  const [body, setBody] = useState(() => readShareBody(meId));
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    setBody(readShareBody(meId));
  }, [meId]);

  const ladder = useMemo(() => buildLadder(data, { locale }), [data, locale]);
  const rules = data?.rules || {};
  const username = data?.username || me?.username || "";
  const shownLink = username ? displayInviteUrl(username) : "";
  const defaultBody = t("ivl.msg.default", { amount: fmtNum(rules.inviteeReward, locale), link: shownLink });
  const messageBody = body || defaultBody;
  const whenText = Number(rules.returnAfterHours) === 24 ? t("ivl.when.nextDay") : t("ivl.when.hours", { n: Number(rules.returnAfterHours) || 0 });
  const inviteeItem = Array.isArray(data?.inviteeItems) ? data.inviteeItems[0] : null;
  const inviteeName = inviteeItem?.name ? inviteeItem.name[locale] || inviteeItem.name[String(locale).split("-")[0]] || inviteeItem.name.en || inviteeItem.name.tr || "" : "";
  const inviteeItemName = inviteeName ? partLabel({ kind: "item", category: inviteeItem.category, name: inviteeName }, t, true) : "";

  // Esc closes the window / phone page (the QR sheet and the message editor first).
  useEffect(() => {
    if (!onClose) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (qrOpen) setQrOpen(false);
      else if (editing) setEditing(false);
      else onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, qrOpen, editing]);

  const showRules = () => {
    const el = rulesRef.current;
    if (!el) return;
    try {
      el.scrollIntoView({ block: "nearest", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "auto" : "smooth" });
    } catch {
      el.scrollIntoView();
    }
    el.focus({ preventScroll: true });
  };

  const copyLink = async () => {
    if (!username) return;
    const ok = await copyText(inviteShortUrl(username));
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } else toast(t("dvt.link.copyFailed"), "error");
  };

  const share = async (ch) => {
    if (!username) return;
    if (ch === "qr") {
      setQrOpen(true);
      return;
    }
    const url = inviteShortUrl(username, ch);
    const text = composeShareText(messageBody, shownLink, url);
    if (ch === "wa") {
      openUrl(`https://wa.me/?text=${encodeURIComponent(text)}`);
      return;
    }
    if (typeof navigator !== "undefined" && typeof navigator.share === "function" && (phone || ch === "other")) {
      try {
        await navigator.share({ title: t("dvt.share.title"), text });
        return;
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
    }
    const ok = await copyText(text);
    if (!ok) {
      toast(t("dvt.link.copyFailed"), "error");
      return;
    }
    if (ch === "ig" || ch === "tt") {
      toast(t("dvt.share.copiedFor", { app: t(`dvt.ch.${ch}`) }), "success");
      openUrl(APP_OPEN_URL[ch]);
    } else toast(t("dvt.link.copied"), "success");
  };

  const saveQr = async () => {
    if (!data?.qrSvg) return;
    try {
      const png = await svgToPng(data.qrSvg, 768);
      await saveImageFile(png, `descall-davet-${username}.png`, { title: t("ivl.qrTitle") });
    } catch {
      toast(t("dvt.link.copyFailed"), "error");
    }
  };

  const nudge = async (f) => {
    if (nudging) return;
    setNudging(f.id);
    try {
      const out = await nudgeInvitee(f.id, { lang: locale });
      const friend = out?.friend || f.user;
      if (out?.text && friend?.id) writeDraft(draftKeyFor({ dmUserId: friend.id }), out.text);
      setNudged((s) => new Set(s).add(f.id));
      live.setData((d) => ({ ...d, friends: (d.friends || []).map((x) => (x.id === f.id ? { ...x, canNudge: false, nudgedAt: new Date().toISOString() } : x)) }));
      toast(t("dvt.nudgeDone"), "success");
      if (friend?.username) {
        onClose?.();
        navigate(directPath(friend));
      }
    } catch (err) {
      toast(err?.code === "NUDGE_LIMIT" ? t("dvt.nudgeLimit") : t("dvt.nudgeFail"), "error");
    } finally {
      setNudging(null);
    }
  };

  const startEdit = () => {
    setDraft(messageBody);
    setEditing(true);
  };
  const saveEdit = () => {
    const clean = draft.trim() === defaultBody.trim() ? "" : draft;
    setBody(writeShareBody(meId, clean));
    setEditing(false);
    toast(t("ivl.msg.saved"), "success");
  };
  const resetEdit = () => {
    setBody(writeShareBody(meId, ""));
    setDraft(defaultBody);
    setEditing(false);
  };

  // ---------------------------------------------------------------- pieces
  const loading = !data && !live.error;
  const failed = !data && live.error;

  const linkRow = data?.paused ? (
    <div className="ivl-paused" role="status">{t("ivl.paused")}</div>
  ) : (
    <div className="ivl-linkrow">
      <span className="ivl-u" title={inviteShortUrl(username)} data-testid="ivl-link">
        {shownLink.replace(/[^/]+$/, "")}
        <b>{username}</b>
      </span>
      <button type="button" className="ivl-btn sm pri" onClick={copyLink} data-testid="ivl-copy">
        {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        {copied ? t("ivl.copied") : t("ivl.copy")}
      </button>
    </div>
  );

  const shareRow = data?.paused ? null : (
    <div className={phone ? "ivl-psh" : "ivl-shrow"} role="group" aria-label={t("dvt.share.title")}>
      <ShareTile ch="wa" label={t("dvt.ch.wa")} onClick={() => void share("wa")} testid="ivl-share-wa" />
      <ShareTile ch="ig" label={t("dvt.ch.ig")} onClick={() => void share("ig")} testid="ivl-share-ig" />
      <ShareTile ch="tt" label={t("dvt.ch.tt")} onClick={() => void share("tt")} testid="ivl-share-tt" />
      {phone ? (
        <ShareTile ch="qr" label={t("ivl.qr")} onClick={() => void share("qr")} testid="ivl-share-qr" />
      ) : (
        <ShareTile ch="link" label={t("ivl.copy")} onClick={() => void share("link")} testid="ivl-share-copy" />
      )}
      <ShareTile ch={phone ? "share" : "other"} label={t("ivl.other")} onClick={() => void share("other")} testid="ivl-share-other" />
    </div>
  );

  const friendReward = inviteeItemName
    ? t("ivl.coinPlus", { amount: fmtNum(rules.inviteeReward, locale), reward: inviteeItemName })
    : t("ivl.coins", { amount: fmtNum(rules.inviteeReward, locale) });

  const hero = phone ? (
    <div className="ivl-phero" data-testid="ivl-hero">
      <h2>{heroLines(t("ivl.hero"))}</h2>
      <div className="ivl-prw">
        <div className="ivl-prw-t">
          <span className="ivl-k">{t("ivl.youShort")}</span>
          <b><CoinDot />{fmtNum(rules.inviterReward, locale)}</b>
          <small>DesCoin</small>
        </div>
        <div className="ivl-prw-t">
          <span className="ivl-k">{t("ivl.friendShort")}</span>
          <b><CoinDot />{fmtNum(rules.inviteeReward, locale)}</b>
          <small>{inviteeItemName ? t("ivl.plusReward", { reward: inviteeItemName }) : "DesCoin"}</small>
        </div>
      </div>
      <div className="ivl-pcond"><Clock size={14} aria-hidden="true" />{t(conditionKey(rules, { short: true }), { when: whenText })}</div>
      {linkRow}
      {shareRow}
    </div>
  ) : (
    <div className="ivl-card ivl-hero" data-testid="ivl-hero">
      <div className="ivl-hero-l">
        <h2>{t("ivl.hero")}</h2>
        <div className="ivl-rw">
          <div className="ivl-rw-t">
            <span className="ivl-gl is-coin"><CoinDot size={22} /></span>
            <div><span className="ivl-k">{t("ivl.youGet")}</span><b data-testid="ivl-you-get">{t("ivl.coins", { amount: fmtNum(rules.inviterReward, locale) })}</b></div>
          </div>
          <div className="ivl-rw-t">
            <span className="ivl-gl is-brand"><Badge size={22} aria-hidden="true" /></span>
            <div><span className="ivl-k">{t("ivl.friendGets")}</span><b data-testid="ivl-friend-gets">{friendReward}</b></div>
          </div>
        </div>
        <div className="ivl-cond"><Clock size={15} aria-hidden="true" />{t(conditionKey(rules), { when: whenText })}</div>
        {linkRow}
        {shareRow}
      </div>
      {data?.qrSvg && !data?.paused ? (
        <div className="ivl-qrc">
          {/* Server-made SVG of the person's own link (referrals/views.js qrSvg), never user text. */}
          <span className="ivl-q" role="img" aria-label={t("ivl.qrTitle")} dangerouslySetInnerHTML={{ __html: data.qrSvg }} />
          <small>{t("ivl.qrHint")}</small>
          <button type="button" className="ivl-btn sm" onClick={() => void saveQr()} data-testid="ivl-qr-save">
            <Download size={14} aria-hidden="true" />{t("ivl.qrSave")}
          </button>
        </div>
      ) : null}
    </div>
  );

  const fillStyle = { left: `${ladder.track.left * 100}%`, width: `${ladder.track.fill * 100}%` };
  const trackStyle = { left: `${ladder.track.left * 100}%`, width: `${ladder.track.width * 100}%` };

  const ladderCard = phone ? (
    <div className="ivl-pcard" data-testid="ivl-ladder">
      <h3><Trophy size={18} aria-hidden="true" />{t("ivl.ladder")}<span className="ivl-end ivl-pill ok">{t("ivl.activeShort", { n: ladder.count })}</span></h3>
      <ol className="ivl-vl">
        {ladder.steps.map((s) => {
          const tx = phoneStepText(s, t);
          const chips = stepChips(s);
          const lead = chips[0]?.icon === "coin" ? null : chips[0]?.icon;
          return (
            <li key={s.at} className={`ivl-vs is-${s.state}`} data-step={s.at} data-state={s.state} aria-current={s.state === "now" ? "step" : undefined}>
              <span className="ivl-n">{s.state === "done" ? <Check size={16} aria-label={t("ivl.state.done")} /> : s.at}</span>
              <div className="ivl-tx"><b>{tx.title}</b><small>{tx.sub}</small></div>
              <span className="ivl-vs-ic" aria-hidden="true">{lead ? <ChipIcon icon={lead} size={18} /> : <Coins size={18} />}</span>
            </li>
          );
        })}
      </ol>
    </div>
  ) : (
    <div className="ivl-card ivl-ladder" data-testid="ivl-ladder">
      <div className="ivl-lh">
        <Trophy size={20} aria-hidden="true" />
        <h3>{t("ivl.ladder")}</h3>
        <span className="ivl-pill ok" data-testid="ivl-active">{t("ivl.active", { n: ladder.count })}</span>
        <span className="ivl-end ivl-pill brand">{ladder.nextAt ? t("ivl.nextPill", { n: ladder.nextAt }) : t("ivl.allDone")}</span>
      </div>
      <ol className="ivl-steps" style={{ "--ivl-n": ladder.steps.length || 1 }}>
        <span className="ivl-track" style={trackStyle} aria-hidden="true" />
        <span className="ivl-fill" style={fillStyle} aria-hidden="true" data-testid="ivl-fill" />
        {ladder.steps.map((s) => {
          const line = stepText(s, t);
          return (
            <li key={s.at} className={`ivl-st is-${s.state}`} data-step={s.at} data-state={s.state} aria-current={s.state === "now" ? "step" : undefined} aria-label={`${t("ivl.stepAria", { at: s.at, reward: line })}, ${t(`ivl.state.${s.state}`)}`}>
              <span className="ivl-n" aria-hidden="true">{s.state === "done" ? <Check size={20} /> : s.at}</span>
              <b aria-hidden="true">{t("ivl.friends", { n: s.at })}</b>
              <small aria-hidden="true">{line}</small>
              <span className="ivl-cz" aria-hidden="true">
                {stepChips(s).map((c, i) => (
                  <span key={i}>
                    <ChipIcon icon={c.icon} />
                    {c.type === "coin" ? fmtNum(c.amount, locale) : c.short ? t(`ivl.kind.${c.short}`) : c.reward.type === "badge" ? badgeName(c.reward.id, t) : c.reward.name}
                  </span>
                ))}
              </span>
              {s.isNew ? <span className="ivl-new">{t("ivl.newStep")}</span> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );

  const fl = friendList(data?.friends, phone ? 6 : 4);
  const elapsed = Math.max(0, now - fetchedAt);
  const listCard = (
    <div className={phone ? "ivl-pcard ivl-lst" : "ivl-card ivl-lst"} data-testid="ivl-friends">
      <h3><Users size={18} aria-hidden="true" />{t("ivl.invited")}<span className="ivl-end ivl-pill">{fl.total}</span></h3>
      {fl.total === 0 ? <p className="ivl-empty">{t("ivl.empty")}</p> : null}
      <ul className="ivl-frs">
        {fl.shown.map((f) => {
          const row = friendRow(f, { elapsedMs: elapsed });
          const name = f.user?.displayName || f.user?.username || "?";
          let sub = t(row.sub);
          if (row.left != null && row.left > 0 && (row.status === "waiting_return" || row.status === "waiting_message")) {
            const time = fmtCountdown(row.left, t);
            sub = `${sub} · ${row.status === "waiting_message" ? t("ivl.fr.left", { time }) : time}`;
          }
          const action = nudged.has(row.id) && row.action.kind === "nudge" ? { kind: "nudged" } : row.action;
          return (
            <li key={row.id} className={`ivl-fr${row.dim ? " is-dim" : ""}`} data-status={row.status} data-testid="ivl-friend">
              <Avatar name={name} size={36} user={f.user ? { ...f.user, display_name: name, avatar_url: f.user.avatarUrl || null } : null} imageUrl={f.user?.avatarUrl || undefined} frame={false} />
              <div className="ivl-tx">
                <b>{name}</b>
                <small>{sub}</small>
                <span className="ivl-funnel" role="img" aria-label={t("ivl.fr.funnelAria")}>
                  {row.funnel.map((c, i) => <i key={i} className={c} />)}
                </span>
              </div>
              {action.kind === "coin" ? <span className="ivl-pill coin">+{fmtNum(action.amount, locale)}</span> : null}
              {action.kind === "waiting" ? <span className="ivl-pill warn"><Clock size={12} aria-hidden="true" />{t("ivl.fr.waiting")}</span> : null}
              {action.kind === "review" ? <span className="ivl-pill warn">{t("ivl.fr.review")}</span> : null}
              {action.kind === "nudged" ? <span className="ivl-pill"><Check size={12} aria-hidden="true" />{t("ivl.fr.nudged")}</span> : null}
              {action.kind === "nudge" ? (
                <button type="button" className="ivl-btn sm" disabled={nudging === row.id} aria-busy={nudging === row.id || undefined} aria-label={t("ivl.fr.nudgeAria", { name })} onClick={() => void nudge(f)} data-testid="ivl-nudge">
                  <HandMetal size={14} aria-hidden="true" />{t("dvt.nudge")}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {fl.more > 0 ? (
        <button type="button" className="ivl-more" onClick={openCenter}>{t("ivl.more", { n: fl.total })}</button>
      ) : null}
    </div>
  );

  const ruleList = ruleLines(data);
  const rulesCard = (
    <div className={phone ? "ivl-pcard ivl-rules" : "ivl-card ivl-rules"} data-testid="ivl-rules">
      <h3 ref={rulesRef} tabIndex={-1}><ShieldCheck size={18} aria-hidden="true" />{t("ivl.rules.title")}</h3>
      <ul className="ivl-rls">
        {ruleList.map((r) => {
          const I = RULE_ICON[r.icon] || Check;
          return (
            <li key={r.key} className="ivl-rl" data-rule={r.key}>
              <I size={15} aria-hidden="true" />
              <span>{t(r.key, { ...r.vars, when: whenText })}</span>
            </li>
          );
        })}
      </ul>
      <div className="ivl-msg" data-testid="ivl-msg">
        <div className="ivl-msg-k">
          <Pencil size={13} aria-hidden="true" />
          <span>{t("ivl.msg.label")} · </span>
          {editing ? <span>{t("ivl.msg.edit")}</span> : (
            <button type="button" className="ivl-msg-edit" onClick={startEdit} aria-label={t("ivl.msg.editAria")} data-testid="ivl-msg-edit">{t("ivl.msg.edit")}</button>
          )}
        </div>
        {editing ? (
          <>
            <textarea
              className="ivl-msg-ta"
              value={draft}
              maxLength={SHARE_MAX}
              rows={3}
              onChange={(e) => setDraft(e.target.value)}
              aria-label={t("ivl.msg.label")}
              data-testid="ivl-msg-input"
              autoFocus={!phone}
            />
            <div className="ivl-msg-act">
              <small>{t("ivl.msg.hint")} <span className="ivl-tnum">{t("ivl.msg.count", { n: draft.length, max: SHARE_MAX })}</span></small>
              <span className="ivl-msg-btns">
                <button type="button" className="ivl-btn sm ghost" onClick={resetEdit}>{t("ivl.msg.reset")}</button>
                <button type="button" className="ivl-btn sm" onClick={() => setEditing(false)}>{t("ivl.msg.cancel")}</button>
                <button type="button" className="ivl-btn sm pri" onClick={saveEdit} data-testid="ivl-msg-save">{t("ivl.msg.save")}</button>
              </span>
            </div>
          </>
        ) : (
          <p data-testid="ivl-msg-text">{messageBody}</p>
        )}
      </div>
    </div>
  );

  const earned = Number(data?.totals?.earned) || 0;
  const qrSheet = qrOpen ? (
    <OverlayPortal>
    <div className="ivl-qrlayer ivl-layer" role="presentation">
      <div className="ivl-scrim" onClick={() => setQrOpen(false)} aria-hidden="true" />
      <div ref={qrRef} className="ivl ivl-qrsheet" role="dialog" aria-modal="true" aria-label={t("ivl.qrTitle")} data-testid="ivl-qr-sheet">
        <button type="button" className="ivl-x" onClick={() => setQrOpen(false)} aria-label={t("ivl.close")}><X size={18} aria-hidden="true" /></button>
        {/* Server-made SVG of the person's own link, never user text. */}
        <span className="ivl-q big" role="img" aria-label={t("ivl.qrTitle")} dangerouslySetInnerHTML={{ __html: data?.qrSvg || "" }} />
        <small>{t("ivl.qrHint")}</small>
        <button type="button" className="ivl-btn pri" onClick={() => void saveQr()}><Download size={15} aria-hidden="true" />{t("ivl.qrSave")}</button>
      </div>
    </div>
    </OverlayPortal>
  ) : null;

  const status = loading ? (
    <div className="ivl-state" role="status" aria-live="polite">{t("ivl.loading")}</div>
  ) : failed ? (
    <div className="ivl-state" role="alert">
      <span>{t("ivl.error")}</span>
      <button type="button" className="ivl-btn sm" onClick={() => void live.refresh(true)}>{t("ivl.retry")}</button>
    </div>
  ) : null;

  if (phone) {
    return (
      <section className="ivl is-phone" data-testid="invite-ladder" aria-labelledby="ivl-ptitle">
        <div className="ivl-ptool">
          <button type="button" className="ivl-gbtn" onClick={() => onClose?.()} aria-label={t("ivl.back")} data-testid="ivl-back"><ChevronLeft size={18} aria-hidden="true" /></button>
          <button type="button" className="ivl-gbtn" onClick={showRules} aria-label={t("ivl.how")} data-testid="ivl-how"><Info size={19} aria-hidden="true" /></button>
        </div>
        <h1 className="ivl-ptitle" id="ivl-ptitle">{t("ivl.phoneTitle")}</h1>
        <div className="ivl-pscroll">
          {status || (
            <>
              {hero}
              {ladderCard}
              {listCard}
              {rulesCard}
            </>
          )}
        </div>
        {qrSheet}
      </section>
    );
  }

  return (
    <section className={`ivl is-${layout}`} data-testid="invite-ladder" aria-labelledby="ivl-title">
      <header className="ivl-head">
        <Gift size={24} aria-hidden="true" />
        <div className="ivl-head-tx">
          <h1 id="ivl-title">{t("ivl.title")}</h1>
          <p>{t("ivl.sub")}</p>
        </div>
        <div className="ivl-end ivl-head-end">
          <button type="button" className="ivl-btn sm" onClick={showRules} data-testid="ivl-how"><Info size={15} aria-hidden="true" />{t("ivl.how")}</button>
          <button type="button" className="ivl-btn sm" onClick={openCenter} aria-label={t("ivl.earnedAria", { n: earned })} data-testid="ivl-earned">
            <Coins size={15} aria-hidden="true" />{t("ivl.earned")} <b className="ivl-tnum ivl-gold">{fmtNum(earned, locale)}</b>
          </button>
          {layout === "window" && onClose ? (
            <button type="button" className="ivl-x" onClick={onClose} aria-label={t("ivl.close")} data-testid="ivl-close"><X size={18} aria-hidden="true" /></button>
          ) : null}
        </div>
      </header>
      <div className="ivl-body">
        {status || (
          <div className="ivl-grid">
            {hero}
            {ladderCard}
            {listCard}
            {rulesCard}
          </div>
        )}
      </div>
    </section>
  );
}
