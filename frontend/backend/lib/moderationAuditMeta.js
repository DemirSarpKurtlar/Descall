"use strict";

/**
 * One audit shape for a ban / timeout, whether it was taken directly (/admin/users/:id/ban,
 * /timeout) or from a report (/admin/reports/:id/ban, /timeout). Before Dec 2026 the report
 * path wrote only { fromReport, category }, so İşlem kaydı showed a report ban without its
 * length, reason, sessions or access ban (admin gap analysis item 3).
 */

const AUDIT_LINK = /^[A-Za-z0-9:_-]{1,80}$/;

/** Fields of a report that explain where the sanction came from. */
function reportFields(report) {
  if (!report || !report.id) return {};
  return {
    fromReport: String(report.id),
    reportCategory: report.reason || "other",
  };
}

/** İşlem kaydı "Yeniden yasakla": the new ban points at the entry it was opened from. */
function linkField(auditLink) {
  return typeof auditLink === "string" && AUDIT_LINK.test(auditLink) ? { linkedTo: auditLink } : {};
}

/**
 * @param {object} result banExperience.performBan result
 * @param {{ report?: object, auditLink?: string }} [extra]
 */
function banAuditMeta(result, { report, auditLink } = {}) {
  const r = result || {};
  return {
    category: r.category,
    reason: r.reason,
    message: r.message,
    expiresAt: r.expiresAt,
    sessionsRevoked: r.sessionsRevoked,
    emailed: r.emailed,
    accessBan: r.accessBan ? r.accessBan.added : 0,
    ...reportFields(report),
    ...linkField(auditLink),
  };
}

/**
 * @param {object} result moderation.applyTimeout result
 * @param {{ report?: object, notified?: boolean }} [extra]
 */
function timeoutAuditMeta(result, { report, notified = false } = {}) {
  const r = result || {};
  return {
    category: r.category,
    reason: r.reason,
    message: r.message,
    until: r.until,
    notified: Boolean(notified),
    ...reportFields(report),
  };
}

module.exports = { banAuditMeta, timeoutAuditMeta, reportFields };
