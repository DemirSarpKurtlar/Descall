/**
 * Ayarlar › Bildirimler › Arkadaşlık yıl dönümleri (draft A screen 2): five rows + the
 * profile-line row, and on wide panes the hover card preview ("ÜZERİNE GELME KARTI").
 * Saves through PUT /api/friend-anniversary/settings (optimistic, rolled back on failure);
 * before the migration the switches stay disabled with a short note.
 */
import { useEffect, useRef } from "react";
import { useLocale } from "../../context/LocaleContext";
import { useToast } from "../../context/ToastContext";
import { Avatar } from "../ui/Avatar";
import { Bell, BarChart3, CalendarPlus, Eye, Handshake, Quotes } from "../ui/Icon";
import { resolveDisplayName } from "../../lib/userProfile";
import { DEFAULT_SETTINGS } from "../../lib/friendAnniversary";
import { saveAnniversarySetting, takeAnniversarySettingsFocus, useAnniversarySettings } from "../../lib/friendAnniversaryStore";
import { FriendSinceLine, previewMessageVars } from "./AnniversaryParts.jsx";

function Toggle({ on, onChange, label, disabled }) {
  return (
    <button type="button" role="switch" className="fan-tog" aria-checked={Boolean(on)} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} />
  );
}

function Row({ icon: Icon, gold = false, title, sub, children }) {
  return (
    <div className="fan-lrow">
      <span className={`fan-tile${gold ? " is-gold" : ""}`} aria-hidden="true"><Icon size={19} /></span>
      <div className="fan-lrow-t">
        <b>{title}</b>
        <small>{sub}</small>
      </div>
      {children}
    </div>
  );
}

/** A sample friend for the preview: a real friend when there is one, else a placeholder. */
function previewFriend(friends) {
  const f = (friends || []).find((x) => x && x.id) || null;
  return f || { id: "preview", username: "mert", displayName: "Mert Kaya" };
}

export default function AnniversarySettings({ friends = [], wide = true }) {
  const { t, locale } = useLocale();
  const { toast } = useToast();
  const s = useAnniversarySettings();
  const ref = useRef(null);
  const settings = s || { ready: false, ...DEFAULT_SETTINGS };
  const disabled = !s || !s.ready;

  useEffect(() => {
    if (takeAnniversarySettingsFocus()) ref.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);

  const save = (patch) => {
    saveAnniversarySetting(patch).catch((e) => toast(t(e?.code === "not_ready" ? "fan.notReady" : "fan.saveFailed"), "error"));
  };

  const friend = previewFriend(friends);
  const name = resolveDisplayName(friend) || friend.username;
  const sample = { since: "2025-11-15", profileLine: true, elapsed: { years: 1, months: 1 }, next: { kind: "year", n: 2, key: "y2" } };
  const which = settings.which;

  return (
    <div className="fan-set-wrap">
    <section className="fan fan-set" id="friend-anniversary" ref={ref} aria-labelledby="fan-set-h" data-testid="fan-settings">
      <div className="fan-set-l">
        <div>
          <h2 className="fan-set-h" id="fan-set-h">{t("Notifications")}</h2>
          <p className="fan-set-sub" style={{ marginTop: 8 }}>{t("fan.setCrumb")}</p>
        </div>
        {disabled && s ? <p className="fan-set-note" role="note">{t("fan.notReady")}</p> : null}
        <div className="fan-box">
          <Row icon={Handshake} gold title={t("fan.setCards")} sub={t("fan.setCardsSub")}>
            <Toggle on={settings.cards} label={t("fan.setCards")} disabled={disabled} onChange={(v) => save({ cards: v })} />
          </Row>
          <Row icon={CalendarPlus} title={t("fan.setWhich")} sub={t("fan.setWhichSub")}>
            <div className="fan-seg" role="radiogroup" aria-label={t("fan.setWhich")}>
              {[["month", "fan.whichMonth"], ["half", "fan.whichHalf"], ["year", "fan.whichYear"]].map(([v, k]) => (
                <button key={v} type="button" role="radio" aria-checked={which === v} disabled={disabled} onClick={() => which !== v && save({ which: v })}>
                  {t(k)}
                </button>
              ))}
            </div>
          </Row>
          <Row icon={Bell} title={t("fan.setNotify")} sub={t("fan.setNotifySub")}>
            <Toggle on={settings.notify} label={t("fan.setNotify")} disabled={disabled} onChange={(v) => save({ notify: v })} />
          </Row>
          <Row icon={BarChart3} title={t("fan.setStats")} sub={t("fan.setStatsSub")}>
            <Toggle on={settings.stats} label={t("fan.setStats")} disabled={disabled} onChange={(v) => save({ stats: v })} />
          </Row>
          <Row icon={Quotes} title={t("fan.setFirst")} sub={t("fan.setFirstSub")}>
            <Toggle on={settings.firstMessage} label={t("fan.setFirst")} disabled={disabled} onChange={(v) => save({ firstMessage: v })} />
          </Row>
        </div>
        <div className="fan-box">
          <Row icon={Eye} title={t("fan.setProfile")} sub={t("fan.setProfileSub")}>
            <Toggle on={settings.profileLine} label={t("fan.setProfile")} disabled={disabled} onChange={(v) => save({ profileLine: v })} />
          </Row>
        </div>
      </div>
      {wide ? (
        <div className="fan-set-r" aria-hidden="true">
          <div className="fan-sect">{t("fan.previewLabel")}</div>
          <div className="fan-hc">
            <div className="fan-hc-bn" />
            <div className="fan-hc-bo">
              <span className="fan-hc-avw"><Avatar user={friend} name={name} size={72} animate="never" frame={false} /></span>
              <div className="fan-hc-nm">{name}</div>
              <div className="fan-hc-hn">@{friend.username}</div>
              {settings.profileLine ? <FriendSinceLine detail={sample} variant="hover" /> : null}
              <div className="fan-hc-msg">{t("fan.previewMessage", previewMessageVars(name, locale))}</div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
    </div>
  );
}
