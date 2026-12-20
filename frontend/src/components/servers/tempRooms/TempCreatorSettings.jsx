/**
 * "Geçici odalar" channel settings (draft A, section 1): desktop = the 1080 x 720 channel
 * settings window (left menu Genel bakış / İzinler / Geçici odalar / Kanalı sil, form + live
 * channel list preview); phone = a full page with grouped rows. Saves through
 * PUT /servers/:id/channels/:channelId/temp-creator (MANAGE_CHANNELS on the server side).
 *
 * One window for every tab (Dec 2026, owner report "sekme değişince başka pencere açılıp diğeri
 * kapanıyor"): with `renderPane` the left menu only swaps the right pane (Genel bakış = the channel
 * form, İzinler = the channel permissions, Kanalı sil = the delete pane, all `embedded`); the scrim
 * and the window stay mounted, so nothing plays its open / close animation again and the focus
 * stays on the menu button that was pressed. A pane with unsaved edits registers a guard in
 * `guardRef` (return false = stay, e.g. the permissions pane shakes its unsaved bar). The pure
 * tab rules live in lib/channelSettingsTabs.js.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import OverlayPortal from "../../ui/OverlayPortal.jsx";
import GlassCheckbox from "../../ui/GlassCheckbox.jsx";
import useModalFocus from "../../../hooks/useModalFocus";
import useEscapeClose from "../../../hooks/useEscapeClose";
import { useT } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import { getTempCreator, saveTempCreator } from "../../../api/servers";
import { channelDisplayName } from "../../../lib/serverL10n.js";
import {
  Check, ChevronDown, ChevronLeft, ChevronRight, Hourglass, Info, Lock, Pencil, Settings2, Shield, Trash2,
  UserX, ArrowRightLeft, EyeOff, Users, Volume2, X,
} from "../../ui/Icon.jsx";
import {
  ROOMS_PER_SERVER, configFrom, errorKeyFor, localDefaultTemplate, localTags, previewName, splitTemplate, templateError,
} from "../../../lib/tempVoiceRooms.js";
import { CreatorTile, LimitStepper, OwnerCrown, RoomCount, Seg, Switch } from "./TempRoomBits.jsx";
import { CHANNEL_SETTINGS_TABS, nextChannelSettingsTab } from "../../../lib/channelSettingsTabs.js";

// Sample people of the preview (names, not copy: the same in every language).
const SAMPLE = ["Deniz", "Elif", "Mert"];
const PERMS = [
  ["rename", "permRename", "permRename", Pencil],
  ["limit", "permLimit", "permLimitShort", Users],
  ["lock", "permLock", "permLockShort", Lock],
  ["kick", "permKick", "permKickShort", UserX],
  ["transfer", "permTransfer", "permTransferShort", ArrowRightLeft],
  ["hide", "permHide", "permHideShort", EyeOff],
];

/** The template as chips: tags (of any language) drawn as brand chips, the rest as text. */
function TemplateView({ template }) {
  return (
    <>
      {splitTemplate(template).map((p, i) => (
        <span key={i} className={p.tag ? "tvr-tok" : undefined}>{p.text}</span>
      ))}
    </>
  );
}

function Preview({ t, template, limit, categoryName, creatorName }) {
  const shownLimit = limit > 0 ? limit : 0;
  return (
    <div className="tvr-preview" aria-hidden="true">
      <div className="tvr-pv-cat"><ChevronDown size={11} weight="bold" />{categoryName}</div>
      <div className="tvr-pv-ch is-creator">
        <CreatorTile />
        <span className="tvr-ellip">{creatorName}</span>
        <span className="tvr-end"><span className="tvr-tag is-mut">{t("tvr.list.rooms", { n: 2 })}</span></span>
      </div>
      <div className="tvr-branch">
        <div className="tvr-pv-ch is-room">
          <Volume2 size={18} />
          <span className="tvr-ellip">{previewName(template, { name: SAMPLE[0] })}</span>
          <span className="tvr-end"><RoomCount count={2} limit={shownLimit} /></span>
        </div>
        <div className="tvr-pv-vm"><span className="tvr-av" style={{ "--h": 175 }}>{SAMPLE[0][0]}</span><span>{SAMPLE[0]}</span><OwnerCrown /></div>
        <div className="tvr-pv-vm"><span className="tvr-av" style={{ "--h": 330 }}>{SAMPLE[1][0]}</span><span>{SAMPLE[1]}</span></div>
        <div className="tvr-pv-ch is-room">
          <Volume2 size={18} />
          <span className="tvr-ellip">{previewName(template, { name: SAMPLE[2], number: 2 })}</span>
          <span className="tvr-end"><RoomCount count={1} limit={shownLimit} /></span>
        </div>
        <div className="tvr-pv-vm"><span className="tvr-av" style={{ "--h": 262 }}>{SAMPLE[2][0]}</span><span>{SAMPLE[2]}</span><OwnerCrown /></div>
      </div>
    </div>
  );
}

const NAV_ICONS = { overview: Settings2, perms: Shield, temp: Hourglass, delete: Trash2 };
const NAV_LABELS = { overview: "tvr.nav.overview", perms: "tvr.nav.perms", temp: "tvr.nav.temp", delete: "tvr.nav.delete" };

let windowSerial = 0;

export default function TempCreatorSettings({
  server, channel, phone = false, onClose, onSaved, onOverview, onPermissions, onDelete,
  renderPane = null, initialTab = "temp",
}) {
  const t = useT();
  const { toast } = useToast();
  const ref = useRef(null);
  const nameRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(true);
  const [enabled, setEnabled] = useState(Boolean(channel?.tempCreator));
  const defaultTemplate = localDefaultTemplate(t);
  const [cfg, setCfg] = useState(() => configFrom(channel, { defaultTemplate }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [editName, setEditName] = useState(false);
  const [maxRooms, setMaxRooms] = useState(ROOMS_PER_SERVER);
  // Desktop window tabs (one window, the right pane swaps; lib/channelSettingsTabs.js).
  const [tab, setTab] = useState(() => (renderPane && CHANNEL_SETTINGS_TABS.includes(initialTab) ? initialTab : "temp"));
  const backTabRef = useRef("temp");
  const guardRef = useRef(null);
  const windowIdRef = useRef(null);
  if (windowIdRef.current == null) windowIdRef.current = `tvr-w${(windowSerial += 1)}`;
  const canLeave = () => (typeof guardRef.current === "function" ? guardRef.current() !== false : true);
  const closeWindow = () => {
    if (!canLeave()) return;
    onClose?.();
  };
  const goTab = (next) => {
    const to = nextChannelSettingsTab(tab, next, { canLeave });
    if (to === tab) return;
    guardRef.current = null;
    backTabRef.current = tab;
    setTab(to);
  };
  const goBack = () => goTab(backTabRef.current && backTabRef.current !== tab ? backTabRef.current : "temp");
  // Focus the surface itself: no ring on the first control, no keyboard on phones.
  useModalFocus(true, ref, { allowTextFocus: false, initialFocus: () => ref.current });
  useEscapeClose(closeWindow);

  useEffect(() => {
    let alive = true;
    getTempCreator(server.id, channel.id)
      .then((r) => {
        if (!alive) return;
        setReady(r?.ready !== false);
        if (r?.enabled != null) setEnabled(Boolean(r.enabled));
        // Not set up yet: the default room name in the reader's language, not the server's.
        if (r?.config) setCfg(configFrom({ tempCreator: r.enabled === false ? { ...r.config, template: "" } : r.config }, { defaultTemplate }));
        if (r?.maxRooms) setMaxRooms(r.maxRooms);
      })
      .catch((e) => {
        if (!alive) return;
        if (e?.code === "not_ready" || e?.status === 503) setReady(false);
      })
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [server.id, channel.id]);

  const categories = useMemo(
    () => (server?.channels || []).filter((c) => c.type === "category").sort((a, b) => a.position - b.position),
    [server?.channels]
  );
  const parentCat = categories.find((c) => String(c.id) === String(cfg.placement === "category" ? cfg.categoryId : channel?.parentId));
  const creatorName = channelDisplayName(channel) || channel?.name || "";
  const tplError = templateError(cfg.template);
  const off = !enabled || !ready || loading;
  const set = (patch) => { setCfg((c) => ({ ...c, ...patch })); setError(""); };
  const setPerm = (key, v) => setCfg((c) => ({ ...c, perms: { ...c.perms, [key]: v } }));

  const save = async () => {
    if (saving || !ready) return;
    if (enabled && tplError) { setError(t(errorKeyFor(tplError))); return; }
    if (enabled && cfg.placement === "category" && !cfg.categoryId) { setError(t("tvr.err.categoryRequired")); return; }
    setSaving(true);
    try {
      const res = await saveTempCreator(server.id, channel.id, { enabled, config: enabled ? cfg : undefined });
      if (res?.channel) onSaved?.(res.channel);
      toast(t("tvr.set.saved"), "success");
      onClose?.();
    } catch (e) {
      setError(t(errorKeyFor(e?.code || e?.body?.error)));
    } finally {
      setSaving(false);
    }
  };

  const nameField = (
    <div className={`tvr-inp${editName ? " is-focus" : ""}`} onClick={() => !off && setEditName(true)}>
      {editName ? (
        <input
          ref={nameRef}
          autoFocus
          value={cfg.template}
          maxLength={60}
          aria-label={t("tvr.set.name")}
          onChange={(e) => set({ template: e.target.value })}
          onBlur={() => setEditName(false)}
          onKeyDown={(e) => { if (e.key === "Enter") setEditName(false); }}
        />
      ) : (
        <span className="tvr-inp-view"><TemplateView template={cfg.template || defaultTemplate} /></span>
      )}
      <button type="button" className="tvr-inp-end" aria-label={t("tvr.set.nameEdit")} disabled={off} onClick={(e) => { e.stopPropagation(); setEditName((v) => !v); }}>
        {editName ? <Check size={16} weight="bold" /> : <Pencil size={16} />}
      </button>
    </div>
  );

  const emptyOptions = [
    { value: "now", label: t("tvr.set.emptyNow") },
    { value: "30s", label: t("tvr.set.empty30s") },
    { value: "5m", label: t("tvr.set.empty5m") },
  ];

  if (phone) {
    return (
      <OverlayPortal>
        <div className="tvr-scrim is-page" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
          <div ref={ref} tabIndex={-1} className="tvr-page" role="dialog" aria-modal="true" aria-label={t("tvr.set.title")}>
            <div className="tvr-ptop">
              <button type="button" className="tvr-cbtn" aria-label={t("tvr.set.back")} onClick={onClose}><ChevronLeft size={20} /></button>
              <span className="tvr-ptitle">{creatorName}</span>
              <button type="button" className="tvr-btn is-pill" disabled={saving || !ready || loading} onClick={save}>{saving ? t("tvr.set.saving") : t("tvr.set.save")}</button>
            </div>
            <div className="tvr-pscroll">
              <div className="tvr-psub">{t("tvr.set.crumb")}{" › "}{t("tvr.set.title")}</div>
              {!ready && !loading ? <p className="tvr-note">{t("tvr.set.notReady")}</p> : null}
              <div className="tvr-grp">
                <div className="tvr-gi">
                  <span className="tvr-ico"><Hourglass size={18} /></span>
                  <div className="tvr-grow">{t("tvr.set.toggle")}<small>{t("tvr.set.phoneToggleSub")}</small></div>
                  <Switch checked={enabled} disabled={!ready || loading} label={t("tvr.set.toggle")} onChange={setEnabled} />
                </div>
              </div>
              <div className="tvr-pcat">{t("tvr.set.section")}</div>
              <div className={`tvr-grp${off ? " is-off" : ""}`}>
                <div className="tvr-gi">
                  <div className="tvr-grow">{t("tvr.set.name")}<small>{editName ? null : <TemplateView template={cfg.template} />}</small>
                    {editName ? <input className="tvr-gi-input" autoFocus value={cfg.template} maxLength={60} aria-label={t("tvr.set.name")} onChange={(e) => set({ template: e.target.value })} onBlur={() => setEditName(false)} /> : null}
                  </div>
                  <button type="button" className="tvr-gi-end" aria-label={t("tvr.set.nameEdit")} disabled={off} onClick={() => setEditName((v) => !v)}><ChevronRight size={18} /></button>
                </div>
                <div className="tvr-gi">
                  <div className="tvr-grow">{t("tvr.set.whereShort")}</div>
                  <button type="button" className="tvr-gi-end" disabled={off} onClick={() => set({ placement: cfg.placement === "below" ? "category" : "below", categoryId: cfg.placement === "below" ? cfg.categoryId || categories[0]?.id || null : null })}>
                    {cfg.placement === "below" ? t("tvr.set.belowShort") : (channelDisplayName(parentCat) || t("tvr.set.categoryShort"))}<ChevronRight size={18} />
                  </button>
                </div>
                <div className="tvr-gi">
                  <div className="tvr-grow">{t("tvr.set.limitShort")}</div>
                  <LimitStepper compact value={cfg.userLimit} disabled={off} unlimitedLabel={t("tvr.set.unlimited")} onChange={(v) => set({ userLimit: v })} />
                </div>
                <div className="tvr-gi">
                  <div className="tvr-grow">{t("tvr.set.empty")}</div>
                  <button type="button" className="tvr-gi-end" disabled={off} aria-label={`${t("tvr.set.empty")}: ${emptyOptions.find((o) => o.value === cfg.emptyMode)?.label || ""}`} onClick={() => { const i = emptyOptions.findIndex((o) => o.value === cfg.emptyMode); set({ emptyMode: emptyOptions[(i + 1) % emptyOptions.length].value }); }}>
                    {emptyOptions.find((o) => o.value === cfg.emptyMode)?.label}<ChevronRight size={18} />
                  </button>
                </div>
              </div>
              <div className="tvr-pcat">{t("tvr.set.permsShort")}</div>
              <div className={`tvr-grp${off ? " is-off" : ""}`}>
                {PERMS.map(([key, , short, Ico]) => (
                  <div key={key} className="tvr-gi is-tight">
                    <span className="tvr-ico"><Ico size={17} /></span>
                    <div className="tvr-grow">{t(`tvr.set.${short}`)}</div>
                    <Switch checked={cfg.perms[key]} disabled={off} label={t(`tvr.set.${short}`)} onChange={(v) => setPerm(key, v)} />
                  </div>
                ))}
              </div>
              {error ? <p className="tvr-error" role="alert">{error}</p> : null}
              <div className="tvr-pnote">{t("tvr.set.phoneFoot", { max: maxRooms })}</div>
            </div>
          </div>
        </div>
      </OverlayPortal>
    );
  }

  const navFor = (id) => {
    const Ico = NAV_ICONS[id];
    const active = tab === id;
    const legacy = { overview: onOverview, perms: onPermissions, delete: onDelete }[id];
    const onClick = renderPane ? () => goTab(id) : active ? undefined : legacy;
    return (
      <button
        key={id}
        type="button"
        className={`tvr-nav${active ? " is-act" : ""}${id === "delete" ? " is-danger" : ""}`}
        aria-current={active ? "page" : undefined}
        data-tab={id}
        onClick={onClick}
      >
        <Ico size={19} /><span>{t(NAV_LABELS[id])}</span>
        {id === "temp" ? <span className="tvr-end"><span className="tvr-tag">{t("tvr.nav.fresh")}</span></span> : null}
      </button>
    );
  };

  const tempPane = (
    <>
            <div className="tvr-whead">
              <div className="tvr-grow">
                <h2 className="tvr-wtitle">{t("tvr.set.title")}</h2>
                <p className="tvr-wsub">{t("tvr.set.sub")}</p>
              </div>
              <button type="button" className="tvr-btn is-ghost is-icon is-sm" aria-label={t("tvr.set.close")} onClick={onClose}><X size={16} /></button>
            </div>
            <div className="tvr-wbody">
              <div className="tvr-col">
                {!ready && !loading ? <p className="tvr-note">{t("tvr.set.notReady")}</p> : null}
                <div className="tvr-hl">
                  <div className="tvr-grow">
                    <div className="tvr-hl-t">{t("tvr.set.toggle")}</div>
                    <div className="tvr-hl-s">{t("tvr.set.toggleSub")}</div>
                  </div>
                  <Switch checked={enabled} disabled={!ready || loading} label={t("tvr.set.toggle")} onChange={setEnabled} />
                </div>
                <fieldset className="tvr-fields" disabled={off}>
                  <div className="tvr-fld">
                    <span className="tvr-lab">{t("tvr.set.name")}</span>
                    {nameField}
                    <div className="tvr-hint">
                      {(() => {
                        const [pre, post = ""] = String(t("tvr.set.nameExample", { example: "\u0001" })).split("\u0001");
                        return <>{pre}<b>{previewName(cfg.template, { name: SAMPLE[0] })}</b>{post}</>;
                      })()}{" "}{t("tvr.set.tokens")}{" "}
                      {localTags(t).map((tok) => <span key={tok} className="tvr-tok is-sm">{tok}</span>)}
                    </div>
                  </div>
                  <div className="tvr-fld" role="radiogroup" aria-label={t("tvr.set.where")}>
                    <span className="tvr-lab">{t("tvr.set.where")}</span>
                    <label className="tvr-opt">
                      <input type="radio" name="tvr-where" checked={cfg.placement === "below"} onChange={() => set({ placement: "below", categoryId: null })} />
                      <span className="tvr-radio" aria-hidden="true" />{t("tvr.set.below")}<span className="tvr-dim tvr-opt-end">{t("tvr.set.suggested")}</span>
                    </label>
                    <label className="tvr-opt">
                      <input type="radio" name="tvr-where" checked={cfg.placement === "category"} onChange={() => set({ placement: "category", categoryId: cfg.categoryId || channel?.parentId || categories[0]?.id || null })} />
                      <span className="tvr-radio" aria-hidden="true" />{t("tvr.set.category")}
                      <span className="tvr-select tvr-opt-end">
                        <select
                          aria-label={t("tvr.set.pickCategory")}
                          value={cfg.categoryId || (cfg.placement === "below" ? channel?.parentId || "" : "")}
                          onChange={(e) => set({ placement: "category", categoryId: e.target.value || null })}
                        >
                          <option value="">{t("tvr.set.pickCategory")}</option>
                          {categories.map((c) => <option key={c.id} value={c.id}>{channelDisplayName(c)}</option>)}
                        </select>
                        <ChevronDown size={14} aria-hidden="true" />
                      </span>
                    </label>
                  </div>
                  <div className="tvr-row2">
                    <div className="tvr-fld">
                      <span className="tvr-lab">{t("tvr.set.limit")}</span>
                      <div className="tvr-row">
                        <LimitStepper value={cfg.userLimit} disabled={off} unlimitedLabel="0" onChange={(v) => set({ userLimit: v })} />
                        <button type="button" className={`tvr-chip${cfg.userLimit === 0 ? " is-on" : ""}`} aria-pressed={cfg.userLimit === 0} onClick={() => set({ userLimit: cfg.userLimit === 0 ? 5 : 0 })}>{t("tvr.set.unlimited")}</button>
                      </div>
                    </div>
                    <div className="tvr-fld tvr-grow">
                      <span className="tvr-lab">{t("tvr.set.empty")}</span>
                      <Seg label={t("tvr.set.empty")} value={cfg.emptyMode} disabled={off} onChange={(v) => set({ emptyMode: v })} options={emptyOptions} />
                    </div>
                  </div>
                  <div className="tvr-fld">
                    <span className="tvr-lab">{t("tvr.set.perms")}</span>
                    <div className="tvr-perms">
                      {PERMS.map(([key, long]) => (
                        <label key={key} className="tvr-perm">
                          <GlassCheckbox checked={Boolean(cfg.perms[key])} onChange={(e) => setPerm(key, e.target.checked)} />
                          {t(`tvr.set.${long}`)}
                        </label>
                      ))}
                    </div>
                  </div>
                </fieldset>
                {error ? <p className="tvr-error" role="alert">{error}</p> : null}
              </div>
              <div className="tvr-col is-side">
                <div className="tvr-sec-t">{t("tvr.set.preview")}</div>
                <Preview t={t} template={cfg.template} limit={cfg.userLimit} categoryName={channelDisplayName(parentCat) || creatorName} creatorName={creatorName} />
                <div className="tvr-info"><Info size={16} /><span>{t("tvr.set.info", { max: maxRooms })}</span></div>
              </div>
            </div>
            <div className="tvr-wfoot">
              <span className="tvr-dim tvr-foot-note">{t("tvr.set.foot", { name: creatorName })}</span>
              <button type="button" className="tvr-btn is-ghost" onClick={onClose}>{t("tvr.set.cancel")}</button>
              <button type="button" className="tvr-btn" disabled={saving || !ready || loading} onClick={save}>{saving ? t("tvr.set.saving") : t("tvr.set.save")}</button>
            </div>
    </>
  );

  const pane = tab === "temp" || !renderPane
    ? tempPane
    : renderPane(tab, { close: closeWindow, back: goBack, guardRef, channel, server });

  return (
    <OverlayPortal>
      <div className="tvr-scrim" onMouseDown={(e) => e.target === e.currentTarget && closeWindow()}>
        <div
          ref={ref}
          tabIndex={-1}
          className="tvr-window"
          role="dialog"
          aria-modal="true"
          aria-label={t("tvr.nav.title")}
          data-window-id={windowIdRef.current}
          data-tab={tab}
        >
          <nav className="tvr-wnav" aria-label={t("tvr.nav.title")}>
            <div className="tvr-sec-t">{t("tvr.nav.title")}</div>
            <div className="tvr-wnav-head"><CreatorTile size={22} /><span className="tvr-ellip">{creatorName}</span></div>
            {CHANNEL_SETTINGS_TABS.map(navFor)}
          </nav>
          <div className={`tvr-wmain is-${tab}`} data-pane={tab}>
            {pane}
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}
