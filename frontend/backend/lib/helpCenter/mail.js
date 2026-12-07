"use strict";

/**
 * Help center e-mails: the guest verification code and, for guest requests (no account,
 * no socket, no push), the team's replies and status changes. Fire-and-forget callers
 * never wait on these; a missing RESEND_API_KEY is a quiet skip.
 */

const { sendEmail, escapeHtml } = require("../mailer");
const { buildCodeEmail } = require("../emailTemplates");
const { ht } = require("../../i18n/helpCenter");
const model = require("./model");

function siteUrl(lang) {
  const base = String(process.env.SUPPORT_PUBLIC_URL || "https://support.descall.com").replace(/\/+$/, "");
  return `${base}/${model.urlSegment(lang)}/requests`;
}

function langOf(row) {
  const l = row?.details?.lang;
  return model.LOCALES.includes(l) ? l : "tr";
}

async function sendGuestCode(email, code, lang) {
  const mail = buildCodeEmail({ purpose: "support_guest", code, lang, minutes: 10 });
  return sendEmail({ to: email, subject: mail.subject, text: mail.text, html: mail.html });
}

function shell(lines, url, cta) {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f5f8;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1c1e26">`
    + `<table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px;padding:28px"><tr><td>`
    + `<p style="margin:0 0 16px;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:#4e6ff2;font-weight:600">Descall</p>`
    + lines.join("")
    + (url ? `<p style="margin:24px 0 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#4e6ff2;color:#ffffff;text-decoration:none;padding:12px 18px;border-radius:10px;font-weight:600">${escapeHtml(cta)}</a></p>` : "")
    + `</td></tr></table></body></html>`;
}

/** Team reply to a guest request. */
async function sendGuestReply(row, replyText) {
  const email = model.normalizeEmail(row?.details?.guestEmail);
  if (!email) return { sent: false, error: "no_email" };
  const lang = langOf(row);
  const ref = `#${model.requestRef(row.id)}`;
  const url = siteUrl(lang);
  const subject = ht(lang, "replySubject", { ref });
  const intro = ht(lang, "replyIntro", { subject: row.subject || "" });
  const body = String(replyText || "").slice(0, 4000);
  const text = `${intro}\n\n${body}\n\n${ht(lang, "replyHow", { url })}\n\n${ht(lang, "footer")}`;
  const html = shell([
    `<p style="margin:0 0 12px;font-size:15px">${escapeHtml(intro)}</p>`,
    `<div style="white-space:pre-wrap;font-size:15px;line-height:1.55;padding:14px 16px;border-left:3px solid #4e6ff2;background:#f6f7fb;border-radius:8px">${escapeHtml(body)}</div>`,
    `<p style="margin:16px 0 0;font-size:13px;color:#5b6070">${escapeHtml(ht(lang, "replyHow", { url }))}</p>`,
    `<p style="margin:16px 0 0;font-size:12px;color:#8a8f9e">${escapeHtml(ht(lang, "footer"))}</p>`,
  ], url, ht(lang, "replyCta"));
  return sendEmail({ to: email, subject, text, html });
}

/** Status change on a guest request. */
async function sendGuestStatus(row, status) {
  const email = model.normalizeEmail(row?.details?.guestEmail);
  if (!email || !["in_progress", "resolved", "closed"].includes(status)) return { sent: false };
  const lang = langOf(row);
  const ref = `#${model.requestRef(row.id)}`;
  const url = siteUrl(lang);
  const line = ht(lang, "statusLine", { status: ht(lang, `status.${status}`) });
  const text = `${row.subject || ""}\n${line}\n\n${ht(lang, "replyHow", { url })}\n\n${ht(lang, "footer")}`;
  const html = shell([
    `<p style="margin:0 0 8px;font-size:16px;font-weight:600">${escapeHtml(row.subject || "")}</p>`,
    `<p style="margin:0;font-size:15px">${escapeHtml(line)}</p>`,
    `<p style="margin:16px 0 0;font-size:12px;color:#8a8f9e">${escapeHtml(ht(lang, "footer"))}</p>`,
  ], url, ht(lang, "replyCta"));
  return sendEmail({ to: email, subject: ht(lang, "statusSubject", { ref }), text, html });
}

module.exports = { sendGuestCode, sendGuestReply, sendGuestStatus, siteUrl };
