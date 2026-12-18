// Ayarlar → Rozetler (mockup 03-equip, adapted to "next to": the country badge always shows,
// you pick which one special badge sits beside it, or none).
import { useEffect, useRef, useState } from "react";
import { Award, Bell, Check, Gift, Sparkles, Volume2 } from "../ui/Icon.jsx";
import { Avatar } from "../ui/Avatar";
import { CountryFlag } from "../shop/CountryFlag";
import { SpecialBadgeIcon, ART_BY_ID, LOCKED_ID } from "./specialBadgeArt.jsx";
import { lockedBadges, useLockedBadges } from "../../lib/badgeLocked.js";
import { useBadgeCopy } from "./SpecialBadge.jsx";
import { showBadgeToast } from "./BadgeToast.jsx";
import { equipMine, holdersOf, loadCatalog, loadUserBadges, sortOwned, useSpecialBadgeStore, userBadgesState } from "../../lib/specialBadges";
import { hapticSelection, hapticSuccess } from "../../lib/fluid/haptics";
import { openPromoRedeem } from "../../lib/promoBus";
import { formatTime } from "../../i18n/format";
import { countryName as localCountryName } from "../../lib/countryFlags";
import { isNativeAndroid, isNativeIOS } from "../../lib/platform";
import { BADGE_PREFS_EVENT, badgeSyncFields, readBadgePrefs } from "../../lib/badgeCelebration.js";
import { updateBadgePrefs } from "../../lib/appearanceSync.js";

function PrefRow({ icon: Icon, title, sub, value, onChange, disabled = false }) {
  return (
    <div className="us-row">
      <div className="us-row-text">
        <span className="us-row-icon" aria-hidden><Icon size={16} /></span>
        <div className="us-row-copy">
          <span className="us-row-title">{title}</span>
          <span className="us-row-desc">{sub}</span>
        </div>
      </div>
      <div className="us-row-control">
        <button
          type="button"
          role="switch"
          aria-checked={value}
          aria-label={title}
          disabled={disabled}
          className={`us-toggle ${value ? "active" : ""}`}
          style={disabled ? { opacity: 0.5, cursor: "default" } : undefined}
          onClick={() => onChange(!value)}
        >
          <span className="us-toggle-knob" />
        </button>
      </div>
    </div>
  );
}

/** "Rozet kazandın" popup switches, stored with the appearance prefs (synced per account). */
function CelebrationPrefs() {
  const { t } = useBadgeCopy();
  const [prefs, setPrefs] = useState(() => readBadgePrefs());
  useEffect(() => {
    const on = (e) => setPrefs(e?.detail && typeof e.detail === "object" ? e.detail : readBadgePrefs());
    window.addEventListener(BADGE_PREFS_EVENT, on);
    return () => window.removeEventListener(BADGE_PREFS_EVENT, on);
  }, []);
  const set = (patch) => {
    hapticSelection();
    setPrefs((p) => ({ ...p, ...patch }));
    updateBadgePrefs(badgeSyncFields({ ...readBadgePrefs(), ...patch }));
  };
  // No desktop notification on the phone apps (they get pushes).
  const desktop = !isNativeIOS() && !isNativeAndroid();
  return (
    <section className="us-section" data-testid="badge-celebration-prefs">
      <h4 className="us-section-label">{t("bcel.settings.section")}</h4>
      <div className="us-card stack">
        <PrefRow icon={Award} title={t("bcel.settings.celebrate")} sub={t("bcel.settings.celebrateSub")} value={prefs.celebrate} onChange={(v) => set({ celebrate: v })} />
        <PrefRow icon={Sparkles} title={t("bcel.settings.effects")} sub={t("bcel.settings.effectsSub")} value={prefs.effects} disabled={!prefs.celebrate} onChange={(v) => set({ effects: v })} />
        <PrefRow icon={Volume2} title={t("bcel.settings.sound")} sub={t("bcel.settings.soundSub")} value={prefs.sound} disabled={!prefs.celebrate} onChange={(v) => set({ sound: v })} />
        {desktop ? (
          <PrefRow icon={Bell} title={t("bcel.settings.desktop")} sub={t("bcel.settings.desktopSub")} value={prefs.desktop} disabled={!prefs.celebrate} onChange={(v) => set({ desktop: v })} />
        ) : null}
      </div>
    </section>
  );
}

export default function BadgeSettingsTab({ me }) {
  const { t, locale, name, desc, tierLabel, num } = useBadgeCopy();
  useSpecialBadgeStore();
  const meId = me?.id || me?._id || null;
  useEffect(() => {
    if (!meId) return;
    loadUserBadges(meId, { fresh: true }).catch(() => {});
    loadCatalog().catch(() => {});
  }, [meId]);
  const { data, error } = userBadgesState(meId);
  const owned = sortOwned(data?.badges || [], "tier", name);
  const eq = data?.equipped || null;
  const lockedState = useLockedBadges(data ? meId : null);
  const locked = data ? lockedBadges(lockedState, data.badges) : [];
  const lastWorn = useRef(null);
  if (eq) lastWorn.current = eq;
  const [busy, setBusy] = useState(false);
  const country = me?.equippedCountry || null;
  // The worn flag's name in the UI language ("Türkiye", "Turkey"), never the mode title again
  // ("Yalnızca ülke rozeti / Yalnızca ülke rozeti") when the item is only a code.
  const countryName = country ? localCountryName(country, locale) : t("badges.noCountry");
  const now = formatTime(new Date(), locale, { hour: "2-digit", minute: "2-digit", hour12: false });
  const myName = me?.displayName || me?.username || "";

  const equip = async (badgeId) => {
    if (busy || !meId || badgeId === eq) return;
    const before = eq;
    hapticSelection();
    setBusy(true);
    try {
      await equipMine(meId, badgeId);
      hapticSuccess();
      showBadgeToast({
        id: badgeId || before,
        text: badgeId ? t("badges.toastOn", { name: name(badgeId) }) : t("badges.toastOff", { name: name(before) }),
        undo: () => equipMine(meId, before).catch(() => showBadgeToast({ text: t("badges.errEquip"), tone: "err" })),
      });
    } catch {
      showBadgeToast({ text: t("badges.errEquip"), tone: "err" });
    } finally {
      setBusy(false);
    }
  };
  const specialPick = eq || (lastWorn.current && owned.some((b) => b.id === lastWorn.current) ? lastWorn.current : owned[0]?.id) || null;

  return (
    <div className="us-tab">
      <p className="us-lead">{t("badges.settingsLead")}</p>
      <section className="us-section">
        <h4 className="us-section-label">{t("badges.sectionBeside")}</h4>
        <div className="us-theme-grid bs-mode">
          <button type="button" className={`us-theme-card${!eq ? " selected" : ""}`} aria-pressed={!eq} disabled={busy} onClick={() => equip(null)}>
            <div className="us-theme-meta bs-mode-meta">
              {country ? <CountryFlag item={country} size={20} decorative /> : null}
              <div><b>{t("badges.modeCountry")}</b>{countryName ? <span>{countryName}</span> : null}</div>
            </div>
            {!eq && <Check size={14} className="us-theme-check" />}
          </button>
          <button type="button" className={`us-theme-card${eq ? " selected" : ""}`} aria-pressed={Boolean(eq)} disabled={busy || !specialPick} onClick={() => specialPick && equip(specialPick)}>
            <div className="us-theme-meta bs-mode-meta">
              {specialPick ? <SpecialBadgeIcon id={specialPick} size={22} /> : null}
              <div><b>{t("badges.modeSpecial")}</b><span>{specialPick ? name(specialPick) : t("badges.pickBelow")}</span></div>
            </div>
            {eq && <Check size={14} className="us-theme-check" />}
          </button>
        </div>
        <div role="group" className="bs-preview" aria-label={t("badges.previewAria")}>
          <Avatar name={myName} size={36} user={me} animate="none" />
          <div className="bs-preview-body">
            <div className="bs-preview-line">
              <b>{myName}</b>
              {country ? <CountryFlag item={country} size={14} decorative /> : null}
              {eq ? <SpecialBadgeIcon id={eq} size={17} /> : null}
              <time className="tnum">{t("badges.today", { time: now })}</time>
            </div>
            <p>{t("badges.previewBody")}</p>
          </div>
        </div>
      </section>
      <section className="us-section">
        <h4 className="us-section-label">{t("badges.sectionOwned")} <span className="tnum bs-count">{owned.length}</span></h4>
        {meId && !data && !error ? (
          <div className="bs-grid" role="status" aria-busy="true" aria-label={t("badges.loading")}>
            <span className="skeleton-line bs-skel" aria-hidden="true" />
            <span className="skeleton-line bs-skel" aria-hidden="true" />
          </div>
        ) : null}
        {error && !data ? (
          <p className="us-row-desc bs-error" role="alert">
            <span>{t("badges.errLoad")}</span>
            <button type="button" className="us-btn ghost sm" onClick={() => loadUserBadges(meId, { fresh: true }).catch(() => {})}>
              {t("badges.retry")}
            </button>
          </p>
        ) : null}
        {data && owned.length === 0 ? (
          <div className="bp-empty bs-empty">
            <h3>{t("badges.emptySelf")}</h3>
            <p>{t("badges.emptySelfBody")}</p>
            <button type="button" className="bp-btn is-ghost" onClick={() => openPromoRedeem()}><Gift size={14} /> {t("badges.useCode")}</button>
          </div>
        ) : null}
        {owned.length ? (
          <div className="bs-grid">
            {owned.map((b) => {
              const tier = ART_BY_ID[b.id].tier;
              const h = holdersOf(b.id);
              const on = eq === b.id;
              return (
                <button type="button" key={b.id} className={`bs-card${on ? " selected" : ""}`} aria-pressed={on} disabled={busy}
                  onClick={() => equip(on ? null : b.id)}
                  aria-label={t(on ? "badges.tileAriaOn" : "badges.tileAria", { name: name(b.id), tier: tierLabel(tier), serial: `#${String(b.serial).padStart(3, "0")}` })}>
                  <SpecialBadgeIcon id={b.id} size={48} />
                  <span className="bs-card-text">
                    <b>{name(b.id)}</b>
                    <span className={`sb-tier-pill t-${tier}`}>{tierLabel(tier)}</span>
                    {h != null ? <span className="bs-rare tnum">{t("badges.holdersShort", { n: num(h) })}</span> : null}
                    {ART_BY_ID[b.id].hand ? <span className="bs-hand">{t("badges.handOnly")}</span> : null}
                  </span>
                  {on ? <span className="bs-on"><Check size={12} /> {t("badges.wearing")}</span> : null}
                </button>
              );
            })}
          </div>
        ) : null}
        {/* The empty state already says how badges are earned; show the note only when the list has badges. */}
        {owned.length ? <p className="us-row-desc ps-hint">{t("badges.settingsHint")}</p> : null}
      </section>
      {locked.length ? (
        <section className="us-section" data-testid="badge-locked">
          <h4 className="us-section-label">{t("badges.lockedSection")} <span className="tnum bs-count">{locked.length}</span></h4>
          <div className="bs-grid">
            {locked.map((b) => {
              const tier = ART_BY_ID[b.id].tier;
              const sub = b.hidden ? t("badges.hiddenSub") : b.progress ? t("badges.progressShort", { have: b.progress.have, need: b.progress.need }) : t("badges.lockedHint");
              return (
                <div key={b.id} className={`bs-card is-locked${b.hidden ? " is-hidden" : ""}`} role="group"
                  aria-label={t("badges.lockedTileAria", { name: b.hidden ? t("badges.hiddenSub") : name(b.id), progress: sub })}
                  title={b.hidden ? t("badges.hiddenBody") : desc(b.id)}>
                  <span className="bs-lock-art"><SpecialBadgeIcon id={b.hidden ? LOCKED_ID : b.id} size={48} /></span>
                  <span className="bs-card-text">
                    <b>{b.hidden ? t("badges.hiddenName") : name(b.id)}</b>
                    {b.hidden ? null : <span className={`sb-tier-pill t-${tier}`}>{tierLabel(tier)}</span>}
                    <span className="bs-rare tnum">{sub}</span>
                  </span>
                  {b.progress ? <span className="bp-progress-bar bs-lock-bar" aria-hidden="true"><i style={{ width: `${Math.round((b.progress.have / Math.max(1, b.progress.need)) * 100)}%` }} /></span> : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
      <CelebrationPrefs />
    </div>
  );
}
