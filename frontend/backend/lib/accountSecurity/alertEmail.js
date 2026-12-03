"use strict";

/**
 * Sign-in alert e-mails (Ayarlar v4 Güvenlik > Giriş uyarıları): new device, wrong passwords
 * in a row, a Google / Apple sign-in linked or removed, account frozen / active again. Same
 * dark card as the code and passkey e-mails (lib/emailTemplates.js, lib/passkeys/securityMail.js):
 * table layout, inline styles, hidden preheader, plain-text twin, no emoji. The words come from
 * backend/i18n/<locale>.js security.alert.*; place and time reuse the passkey mail helpers.
 */

const { bt } = require("../i18n");
const { escapeHtml } = require("../emailUtil");
const { placeText, fromText, whenText } = require("../passkeys/securityMail");

const C = {
  page: "#0b0d12",
  card: "#12151d",
  edge: "#232937",
  ink: "#f4f6fb",
  body: "#c3c8d4",
  muted: "#8a91a3",
  faint: "#5d6475",
  brand: "#6c86ff",
};
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
const SITE = "https://descall.com";
const SUPPORT = "support@descall.com";
const BRAND = "Descall";

/** Kinds and whether the eyebrow reads as a warning. */
const KINDS = Object.freeze({
  newDevice: { warn: true },
  failed: { warn: true },
  linked: { warn: false },
  unlinked: { warn: false },
  frozen: { warn: false },
  reactivated: { warn: false },
});

/**
 * @param {object} p
 * @param {keyof KINDS} p.kind
 * @param {string} p.lang
 * @param {string} [p.device] "Chrome · Windows"
 * @param {number} [p.count] wrong passwords in a row
 * @param {string} [p.provider] "Google" | "Apple"
 * @param {string} [p.at] ISO time
 * @param {object} [p.place] { country, city }
 * @param {string} [p.timeZone]
 * @param {string} [p.base] site origin
 */
function buildAlertEmail({ kind, lang = "tr", device = "", count = 0, provider = "", at, place, timeZone, base = SITE }) {
  if (!KINDS[kind]) throw new Error(`unknown alert kind ${kind}`);
  const k = (key, vars) => bt(lang, `security.alert.${key}`, vars);
  const vars = {
    device: String(device || "Descall").slice(0, 60),
    count: Number(count) || 0,
    provider: String(provider || "").slice(0, 20),
    when: whenText(lang, at, timeZone),
    place: placeText(lang, place),
    from: fromText(lang, place),
  };
  const subject = k(`${kind}Subject`, vars);
  const title = k(`${kind}Title`, vars);
  const body = k(`${kind}Body`, vars);
  const action = k("openSettings");
  const link = `${base}/settings/security`;
  const html = `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="dark light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${C.page};">${escapeHtml(body)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.page}" style="background-color:${C.page};">
<tr><td align="center" style="padding:28px 12px 36px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;">
    <tr><td style="padding:0 6px 18px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td valign="middle"><img src="${SITE}/brand/descall-icon.png" width="36" height="36" alt="${BRAND}" style="display:block;width:36px;height:36px;border:0;border-radius:10px;"></td>
        <td valign="middle" style="padding-left:10px;font-family:${FONT};font-size:18px;font-weight:700;color:${C.ink};">Descall</td>
      </tr></table>
    </td></tr>
    <tr><td bgcolor="${C.card}" style="background-color:${C.card};border:1px solid ${C.edge};border-radius:22px;padding:28px 30px 26px;">
      <p style="margin:0;font-family:${FONT};font-size:11.5px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${KINDS[kind].warn ? "#ffc879" : "#9db0ff"};">${escapeHtml(k("eyebrow"))}</p>
      <h1 style="margin:12px 0 0;font-family:${FONT};font-size:23px;line-height:1.3;font-weight:750;color:${C.ink};">${escapeHtml(title)}</h1>
      <p style="margin:12px 0 0;font-family:${FONT};font-size:15px;line-height:1.6;color:${C.body};">${escapeHtml(body)}</p>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 4px;"><tr>
        <td align="center" bgcolor="${C.brand}" style="background-color:${C.brand};border-radius:12px;">
          <a href="${escapeHtml(link)}" target="_blank" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;white-space:nowrap;">${escapeHtml(action)}</a>
        </td></tr></table>
      <p style="margin:14px 0 0;font-family:${FONT};font-size:12.5px;line-height:1.55;color:${C.muted};">${escapeHtml(k("why"))}</p>
    </td></tr>
    <tr><td align="center" style="padding:20px 16px 0;">
      <p style="margin:0;font-family:${FONT};font-size:12.5px;line-height:1.6;color:${C.muted};">${escapeHtml(k("help"))} <a href="mailto:${SUPPORT}" style="color:#9db0ff;text-decoration:none;">${SUPPORT}</a></p>
      <p style="margin:8px 0 0;font-family:${FONT};font-size:11.5px;color:${C.faint};">&copy; ${new Date().getUTCFullYear()} Descall</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
  const text = [title, "", body, "", `${action}: ${link}`, "", k("why"), "", `${k("help")} ${SUPPORT}`].join("\n");
  return { subject, html, text };
}

module.exports = { buildAlertEmail, KINDS };
