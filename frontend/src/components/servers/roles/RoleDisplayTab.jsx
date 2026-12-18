/* Roles v2 · Görünüm tab: name, colour, visibility switches, live preview (draft A-2). */
import { Check, Palette } from "../../ui/Icon.jsx";
import { Avatar } from "../../ui/Avatar";
import { Switch } from "./permUi";
import { roleDot } from "./RoleList";

export const ROLE_SWATCHES = [0x5b7cf7, 0x3ba55d, 0xf0b232, 0xed4245, 0xeb459e, 0xeb7a45, 0x2fb8a9, 0x3ba6e8, 0xa970e8, 0x8e96a8];

function hexOf(n) {
  return `#${Math.max(0, Math.min(0xffffff, Number(n) || 0)).toString(16).padStart(6, "0")}`;
}

function memberName(m) {
  return m?.nickname || m?.displayName || m?.username || "?";
}

export default function RoleDisplayTab({ t, role, draft, setDraft, editable, isNew, members, memberCount, me }) {
  const isEveryone = Boolean(role?.isEveryone) && !isNew;
  const colour = roleDot(draft.color);
  const name = draft.name.trim() || t("rperm.ui.newRole");
  const preview = (members || []).slice(0, 4);
  const speaker = preview[0] || (me ? { userId: me.id, username: me.username, displayName: me.displayName || me.display_name, avatarUrl: me.avatarUrl || me.avatar_url } : null);
  const speakerName = speaker ? memberName(speaker) : t("rperm.ui.previewYou");

  if (isEveryone) {
    return <p className="rv2-info">{t("rperm.ui.everyoneNoDisplay")}</p>;
  }

  return (
    <div className="rv2-display">
      <div className="rv2-display-form">
        <label className="rv2-field">
          <span>{t("rperm.ui.roleName")}</span>
          <input
            className="rv2-input"
            value={draft.name}
            maxLength={100}
            readOnly={!editable}
            autoFocus={isNew}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            data-testid="role-name"
          />
        </label>
        <div className="rv2-field">
          <span>{t("rperm.ui.roleColor")}</span>
          <div className="rv2-swatches" role="radiogroup" aria-label={t("rperm.ui.roleColor")}>
            <span className="rv2-sw-big" style={{ background: colour }} aria-hidden="true"><Check size={20} weight="bold" /></span>
            {ROLE_SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={Number(draft.color) === c}
                aria-label={hexOf(c)}
                className={`rv2-swatch${Number(draft.color) === c ? " is-on" : ""}`}
                style={{ background: hexOf(c) }}
                disabled={!editable}
                onClick={() => setDraft((d) => ({ ...d, color: c }))}
              />
            ))}
            <label className="rv2-swatch-custom" title={t("rperm.ui.customColor")}>
              <Palette size={15} aria-hidden="true" />
              <input
                type="color"
                value={hexOf(draft.color)}
                disabled={!editable}
                aria-label={t("rperm.ui.customColor")}
                onChange={(e) => setDraft((d) => ({ ...d, color: parseInt(e.target.value.slice(1), 16) || 0 }))}
              />
            </label>
          </div>
        </div>
        <div className="rv2-field">
          <span>{t("rperm.ui.visibility")}</span>
          <div className="rv2-trow">
            <div className="rv2-p-tx"><b className="rv2-p-name">{t("rperm.ui.hoistT")}</b><small className="rv2-p-desc">{t("rperm.ui.hoistD")}</small></div>
            <Switch on={draft.hoist} disabled={!editable} label={t("rperm.ui.hoistT")} onChange={(v) => setDraft((d) => ({ ...d, hoist: v }))} testId="role-hoist" />
          </div>
          <div className="rv2-trow">
            <div className="rv2-p-tx">
              <b className="rv2-p-name">{t("rperm.ui.mentionT")}</b>
              <small className="rv2-p-desc">{t("rperm.ui.mentionD", { role: name, n: memberCount })}</small>
            </div>
            <Switch on={draft.mentionable} disabled={!editable} label={t("rperm.ui.mentionT")} onChange={(v) => setDraft((d) => ({ ...d, mentionable: v }))} testId="role-mentionable" />
          </div>
        </div>
      </div>

      <aside className="rv2-pv" aria-label={t("rperm.ui.preview")}>
        <h5>{t("rperm.ui.preview")}</h5>
        <div className="rv2-pv-msg">
          <Avatar name={speakerName} size={38} user={speaker ? { id: speaker.userId, username: speaker.username, avatarUrl: speaker.avatarUrl } : undefined} imageUrl={speaker?.avatarUrl || undefined} />
          <div>
            <span className="rv2-pv-name" style={{ color: colour }}>{speakerName}</span>
            <span className="rv2-pv-time">{t("rperm.ui.previewToday")}</span>
            <p>{t("rperm.ui.previewMsg")}</p>
          </div>
        </div>
        {draft.hoist ? (
          <div className="rv2-pv-list">
            <h6>{t("rperm.ui.previewList", { role: name, n: memberCount })}</h6>
            {(preview.length ? preview : speaker ? [speaker] : []).map((m) => (
              <div key={m.userId || "me"} className="rv2-pv-row">
                <Avatar name={memberName(m)} size={28} user={{ id: m.userId, username: m.username, avatarUrl: m.avatarUrl }} imageUrl={m.avatarUrl || undefined} />
                <span style={{ color: colour }}>{memberName(m)}</span>
              </div>
            ))}
          </div>
        ) : null}
        <div className="rv2-pv-chips">
          <span className="rv2-chip"><i style={{ background: colour }} />{name}</span>
        </div>
      </aside>
    </div>
  );
}
