/** Yönetici bildirimleri ("admn.*"): admin panel bell, inbox and Bildirimler card. Same keys in every admn.<locale>.js; kind / label / withMore mirror backend/i18n/adminNotify.js. */
export const ADMN_EN = {
  "kind": {
    "reportNew": {
      "name": "New reports",
      "title": "New report",
      "body": "Reason: {reason}."
    },
    "reportUrgent": {
      "name": "Urgent reports",
      "title": "Urgent report",
      "body": "Reason: {reason}. Review it now."
    },
    "reportHot": {
      "name": "Accounts with many reports",
      "title": "Account with many reports",
      "body": "One account has {count, plural, one {# open report} other {# open reports}}."
    },
    "queueOverdue": {
      "name": "Overdue report queue",
      "title": "Reports waiting too long",
      "body": "{count, plural, one {# report is} other {# reports are}} past the response time."
    },
    "appealNew": {
      "name": "Ban appeals",
      "title": "New ban appeal",
      "body": "A banned user sent an appeal."
    },
    "flaggedContent": {
      "name": "Flagged messages",
      "title": "Flagged message",
      "body": "The content filter flagged a message."
    },
    "mediaBlockedCsam": {
      "name": "Blocked child abuse material",
      "title": "Urgent: blocked upload",
      "body": "The automatic check blocked and quarantined a sexual upload that may involve minors. The account is waiting for urgent review."
    },
    "mediaFlagged": {
      "name": "Flagged media",
      "title": "Flagged media",
      "body": "The automatic check flagged an image or video. It is waiting in the Media queue of the moderation desk."
    },
    "feedbackNew": {
      "name": "New feedback",
      "title": "New feedback",
      "body": "A user sent new feedback."
    },
    "feedbackReply": {
      "name": "Feedback replies",
      "title": "Feedback reply",
      "body": "A user replied in a feedback thread."
    },
    "errorSpike": {
      "name": "Error spikes",
      "title": "Error spike",
      "body": "{count, plural, one {# client error} other {# client errors}} in the last {minutes} minutes."
    },
    "errorIssueSpike": {
      "name": "Repeating errors",
      "title": "One error is repeating",
      "body": "The same error occurred {count, plural, one {# time} other {# times}} in 10 minutes."
    },
    "errorRegression": {
      "name": "Regressions",
      "title": "Resolved error is back",
      "body": "An issue marked resolved appeared again ({platform})."
    },
    "dbBreakerOpen": {
      "name": "Database breaker",
      "title": "Database under load",
      "body": "The database circuit breaker opened. Requests are being held back."
    },
    "dbBreakerRecovered": {
      "name": "Database recovery",
      "title": "Database recovered",
      "body": "The database circuit breaker closed again."
    },
    "jobFailed": {
      "name": "Failed jobs",
      "title": "Background job failed",
      "body": "Job {job} failed."
    },
    "voiceQualityDrop": {
      "name": "Voice quality",
      "title": "Voice quality dropped",
      "body": "Voice connection quality is below the usual level."
    },
    "maintenanceStarted": {
      "name": "Maintenance start",
      "title": "Maintenance started",
      "body": "A maintenance window is now active."
    },
    "maintenanceEnded": {
      "name": "Maintenance end",
      "title": "Maintenance ended",
      "body": "The maintenance window is over."
    },
    "nodesAlert": {
      "name": "Server network",
      "title": "Server network alert",
      "body": "{node}."
    },
    "perfRegression": {
      "name": "Performance",
      "title": "Performance regression",
      "body": "{metric} on {platform} got {pct}% worse."
    },
    "rateLimitStorm": {
      "name": "Rate limit storm",
      "title": "Rate limit storm",
      "body": "{count, plural, one {# request was} other {# requests were}} rate-limited in 10 minutes."
    },
    "stepUpFailures": {
      "name": "Failed admin verification",
      "title": "Wrong admin codes",
      "body": "{count, plural, one {# wrong verification code} other {# wrong verification codes}} for one admin in 15 minutes."
    },
    "tokenAlert": {
      "name": "Admin token",
      "title": "Admin token alert",
      "body": "Admin token: {token}."
    },
    "accessBanSpike": {
      "name": "Access ban hits",
      "title": "Access ban hits rising",
      "body": "Access bans blocked {count, plural, one {# attempt} other {# attempts}} in 10 minutes."
    },
    "antibotAlert": {
      "name": "Suspicious activity",
      "title": "Suspicious DesCoin activity",
      "body": "{count, plural, one {# new case} other {# new cases}} to review."
    },
    "signupSuspicious": {
      "name": "Suspicious sign-ups",
      "title": "Suspicious sign-up",
      "body": "A new account shows warning signals."
    },
    "signupSurge": {
      "name": "Sign-up surges",
      "title": "Sign-up surge",
      "body": "{count, plural, one {# new account} other {# new accounts}} in the last hour."
    },
    "economyBigGrant": {
      "name": "Large grants",
      "title": "Large DesCoin grant",
      "body": "An admin granted {amount} DesCoin."
    },
    "shop2SetLive": {
      "name": "Shop sets",
      "title": "Shop set is live",
      "body": "A scheduled shop set was published."
    },
    "premiumPaymentFailed": {
      "name": "Failed payments",
      "title": "Payment failed",
      "body": "A Descall+ payment failed."
    },
    "premiumRefund": {
      "name": "Refunds",
      "title": "Refund",
      "body": "A Descall+ payment was refunded."
    },
    "premiumWebhookFailed": {
      "name": "Payment events",
      "title": "Payment event failed",
      "body": "A payment provider event could not be processed."
    },
    "auditAnomaly": {
      "name": "Unusual admin activity",
      "title": "Unusual admin activity",
      "body": "{rule} ({count, plural, one {# action} other {# actions}})."
    },
    "auditChainBroken": {
      "name": "Audit log integrity",
      "title": "Audit log integrity",
      "body": "The audit log chain check failed."
    },
    "kvkkRequest": {
      "name": "Data requests",
      "title": "New data request",
      "body": "A user filed a personal data (KVKK) request."
    },
    "staffChanged": {
      "name": "My access",
      "title": "Your admin access changed",
      "body": "Your panel sections were updated."
    },
    "staffAdded": {
      "name": "Admin role",
      "title": "You are now an admin",
      "body": "You have access to the admin panel."
    },
    "healthDigest": {
      "name": "Status report (every 3 hours)",
      "title": "Status report: {state}",
      "body": "Database {db} · Server {server} · Site {site} · {errors, plural, one {# error} other {# errors}} in the last hour · {online, plural, one {# connection} other {# connections}} now"
    },
    "platformDown": {
      "name": "Critical outages",
      "title": "Critical: {part} is down",
      "body": "Not responding for {minutes, plural, one {# minute} other {# minutes}}. Check it now."
    },
    "platformRecovered": {
      "name": "Outage over",
      "title": "{part} is back",
      "body": "Recovered after about {minutes, plural, one {# minute} other {# minutes}}."
    },
    "test": {
      "name": "Test",
      "title": "Test notification",
      "body": "Admin notifications reach this device."
    }
  },
  "label": {
    "reason": {
      "harassment": "Harassment",
      "hate_speech": "Hate speech",
      "threats": "Threats",
      "spam": "Spam",
      "scam": "Scam",
      "impersonation": "Impersonation",
      "nsfw": "Explicit content",
      "doxxing": "Doxxing",
      "self_harm": "Self-harm",
      "child_safety": "Child safety",
      "other": "Other"
    },
    "node": {
      "pcDown": "The PC node is down",
      "kvFull": "Key Value is almost full",
      "kvDown": "Key Value is unreachable",
      "render90": "Render memory is at 90%",
      "test": "Test alert",
      "bootstrap": "The PC fetched its node settings"
    },
    "token": {
      "new_ip": "New IP address",
      "new_country": "New country",
      "burst": "Request burst"
    },
    "rule": {
      "ban_burst": "Many bans in a short time",
      "timeout_burst": "Many timeouts in a short time",
      "denied_repeat": "Repeated access denials",
      "economy_burst": "Many economy actions in a short time",
      "sensitive_reads": "Many sensitive reads"
    },
    "state": {
      "ok": "all healthy",
      "warn": "something needs attention",
      "down": "something is down"
    },
    "db": {
      "ok": "healthy",
      "slow": "slow",
      "busy": "under load",
      "down": "unreachable"
    },
    "server": {
      "ok": "healthy",
      "busy": "struggling",
      "down": "a node is down"
    },
    "site": {
      "ok": "up",
      "slow": "slow",
      "down": "down"
    },
    "part": {
      "database": "Database (Supabase)",
      "api": "Server (API)",
      "site": "Site (descall.com)",
      "storage": "File storage"
    }
  },
  "withMore": "{text} (+{count} more)",
  "severity": {
    "info": "Info",
    "warning": "Warning",
    "critical": "Critical"
  },
  "ui": {
    "bell": "Admin notifications",
    "bellUnread": "Admin notifications, {count} unread",
    "inbox": "Inbox",
    "settings": "Settings",
    "close": "Close",
    "empty": "No admin notifications yet.",
    "loadFailed": "Could not load notifications.",
    "retry": "Try again",
    "markAll": "Mark all as read",
    "open": "Open section",
    "memoryOnly": "The saved list is not ready yet: this list resets when the server restarts.",
    "prefsTitle": "Notifications",
    "prefsHint": "Choose which admin events reach your phone and the panel. Critical events arrive during quiet hours too.",
    "notReady": "Notification settings cannot be saved yet: a database update is pending. The defaults apply for now.",
    "masterPush": "Phone and browser notifications",
    "masterInApp": "In-panel notifications",
    "colPush": "Phone",
    "colInApp": "Panel",
    "quietTitle": "Quiet hours",
    "quietHint": "No phone notifications during these hours, except critical events.",
    "quietOn": "Use quiet hours",
    "quietStart": "From",
    "quietEnd": "Until",
    "save": "Save",
    "saving": "Saving",
    "saved": "Saved",
    "saveFailed": "Could not save",
    "test": "Send a test notification",
    "testSent": "Test notification sent",
    "testFailed": "Could not send the test notification",
    "kindsTitle": "Events",
    "newToast": "New admin notification"
  }
};
