import { Flag } from "../ui/Icon.jsx";
import { formatAppDate } from "../../lib/datetime";
import { REASON_PRESETS } from "./reviewMessageModel.js";
import { reportReasonKey } from "./serverReviewModel.js";
import "../../styles/admin-review.css";

/**
 * Ready reasons for the "open conversation / channel" dialogs (owner ask, 28 Dec 2026: open
 * without writing). One tap fills the note with a full sentence, which goes to the audit log
 * like a typed one; nothing is picked in advance, and writing your own stays possible. An open
 * report about these people comes first, so the log points at that report.
 */
export function reasonOptions({ purpose, reports = [], t, locale }) {
  const fromReports = purpose === "report"
    ? reports.map((r) => {
      const reason = t(reportReasonKey(r.reason));
      return {
        id: `report-${r.id}`,
        isReport: true,
        label: t("arvw.openReport", { target: r.targetUsername, reason }),
        text: t("arvw.openReportReason", { id: String(r.id).slice(0, 8), target: r.targetUsername, reason, date: r.createdAt ? formatAppDate(r.createdAt, locale) : "-" }),
      };
    })
    : [];
  return [...fromReports, ...(REASON_PRESETS[purpose] || []).map((id) => ({ id, label: t(`arvw.r_${id}`), text: t(`arvw.r_${id}_x`) }))];
}

export default function ReviewReasonChips({ options, reason, onPick, t }) {
  return (
    <div className="arvw-reasons">
      <span className="arvw-reasons-title" id="arvw-reasons-title">{t("arvw.reasonsTitle")}</span>
      <div className="arvw-chips" role="group" aria-labelledby="arvw-reasons-title">
        {options.map((o) => (
          <button key={o.id} type="button" aria-pressed={reason === o.text} className={`${reason === o.text ? "is-on" : ""}${o.isReport ? " is-report" : ""}`} onClick={() => onPick(o.text)}>
            {o.isReport ? <Flag size={13} /> : null}
            {o.label}
          </button>
        ))}
      </div>
      <span className="arvw-reasons-hint">{t("arvw.reasonsHint")}</span>
    </div>
  );
}
