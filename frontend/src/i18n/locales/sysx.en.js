/** Admin Panel › System ("sysx.*", Draft A "Control center"). Same keys in every sysx.<locale>.js. */
export const SYSX_EN = {
  "title": "System",
  "backupBtn": "Download backup",
  "restartBtn": "Safe restart",
  "close": "Close",
  "cancel": "Cancel",
  "retry": "Try again",
  "loading": "Loading…",
  "saving": "Saving…",
  "system": "system",
  "pct": "{n}%",
  "pctDec": "{n}%",
  "people": "{n} people",
  "sec": "{n}s",
  "bytes": "{n} {unit}",
  "pausedAt": "{n}% paused",
  "ver": {
    "front": "Front end {v}",
    "server": "Server {c}",
    "local": "local",
    "host": "Render · live {t}",
    "hostLocal": "Server · live {t}"
  },
  "time": {
    "dh": "{d}d {h}h",
    "hm": "{h}h {m}m",
    "m": "{m}m"
  },
  "ago": {
    "now": "just now",
    "m": "{n}m ago",
    "h": "{n}h ago",
    "d": "{n}d ago",
    "mShort": "{n}m",
    "hShort": "{n}h",
    "dShort": "{n}d"
  },
  "level": {
    "ok": "Normal",
    "warn": "High",
    "bad": "Critical",
    "unknown": "Measuring"
  },
  "tile": {
    "cpu": "CPU",
    "cores": "{n} cores",
    "mem": "Memory (RSS)",
    "ofMb": "/ {n} MB",
    "lag": "Event loop",
    "p99": "p99 {n} ms",
    "lagUnit": "ms lag",
    "sockets": "Connected sockets",
    "edgeN": "{n} edge",
    "live": "live",
    "db": "Database",
    "supabase": "Supabase",
    "dbDown": "No answer",
    "dbUnit": "ms response",
    "uptime": "Uptime"
  },
  "memAlert": {
    "title": {
      "warn": "Memory is high",
      "bad": "Memory is critical",
      "peak": "Memory peaked today"
    },
    "body": {
      "warn": "The server uses {rss} / {limit} MB ({pct}%); it has stayed at {sustained}% or more for {min} minutes.",
      "bad": "The server uses {rss} / {limit} MB ({pct}%). If memory runs out the server restarts and everyone is disconnected.",
      "peak": "Normal right now ({pct}%), but it reached {peak}% today."
    },
    "advice": "Upgrade the Instance Type on Render to Standard ({gb} GB).",
    "watch": "Nothing to do yet; if it happens again, consider a bigger plan.",
    "plan": "Open the Render plan"
  },
  "flags": {
    "title": "Feature flags",
    "count": "{n} flags",
    "history": "Change history",
    "historyTitle": "Flag change history",
    "historySub": "Every flag change, who made it and why. Click a row to open the flag.",
    "openAria": "Open {name} settings",
    "toggleAria": "Turn {name} on or off",
    "tipTitle": "Click a row",
    "tipBody": "Platform, percentage and team-only settings; every change is written to the history and can be undone in one click."
  },
  "col": {
    "flag": "Flag",
    "scope": "Scope",
    "reach": "Rollout"
  },
  "flag": {
    "iosGlass": { "name": "iOS Liquid Glass", "desc": "iPhone and Android app", "long": "glass interface of the iPhone and Android app" },
    "desktopGlass": { "name": "Desktop Liquid Glass", "desc": "desktop and web", "long": "desktop and web interface" },
    "presenceScoped": { "name": "Scoped online list", "desc": "kill switch", "long": "online status goes only to friends and shared servers" },
    "bootDiet": { "name": "Light start on reconnect", "desc": "kill switch", "long": "an unchanged friend list is not sent again on reconnect" },
    "edgeRealtime": { "name": "Edge realtime", "desc": "Cloudflare", "long": "realtime connections through Cloudflare" }
  },
  "reach": {
    "all": "Everyone",
    "staff": "Team",
    "partial": "Partial",
    "off": "Off"
  },
  "platform": {
    "web": "Web",
    "electron": "Desktop",
    "ios": "iOS",
    "android": "Android",
    "all": "All"
  },
  "mode": {
    "off": "Off",
    "staff": "Team only",
    "rollout": "Gradual",
    "all": "Everyone",
    "rolloutPct": "Gradual {n}%"
  },
  "drawer": {
    "status": "Status",
    "platforms": "Platforms",
    "separateFlag": "{name} · separate flag",
    "serverWide": "This flag works server-wide: only off or everyone.",
    "percent": "Rollout percentage",
    "approx": "About {n} / {total} users · fixed by user ID, does not change on refresh",
    "staff": "Always on (team)",
    "staffEdge": "Team users (on every platform)",
    "add": "Add",
    "addStaff": "Add someone to the team",
    "removeStaff": "Remove @{name}",
    "searchPh": "Search username",
    "noResults": "No one found",
    "staffChip": "Team",
    "reason": "Reason (written to the audit log)",
    "reasonPh": "Write why you are changing it",
    "autoRollback": "Roll back automatically within 15 min if the error rate goes above 2%",
    "tryFirst": "Try it on my own account before saving",
    "tryClientOnly": "Trying on your account works only for app flags",
    "tryNow": "Try on my account",
    "tried": "Turned on only in your open apps. Check it, then publish for everyone.",
    "publishNow": "Publish now",
    "save": "Save and publish",
    "guardOn": "Automatic rollback is watching · until {time}",
    "history": "Change history",
    "historyMemory": "History is kept in memory for now; a server restart clears it.",
    "emptyHistory": "No changes yet",
    "now": "Now",
    "revert": "Go back to this",
    "reverted": "undone",
    "autoReverted": "rolled back automatically",
    "unknownState": "No details"
  },
  "edge": {
    "title": "Edge realtime (Cloudflare)",
    "masterAria": "Edge realtime master switch",
    "bridgeOpen": "Bridge connected",
    "bridgeDown": "Bridge down",
    "bridgeNone": "Bridge not set up",
    "stats": "{n} edge sockets · {p}% of traffic",
    "legendAll": "All sockets",
    "legendEdge": "Edge sockets",
    "days": "{n} days",
    "chartAria": "Peak connected sockets and edge sockets over the last 14 days",
    "chartEmpty": "No measurements yet",
    "stageLabel": "Rollout stage",
    "platforms": "Platforms",
    "team": "Team users",
    "teamValue": "{n} people · on every platform"
  },
  "stage": {
    "shadow": "Shadow",
    "team": "Team",
    "p5": "5%",
    "p25": "25%",
    "p50": "50%",
    "p100": "100%"
  },
  "kill": {
    "title": "Kill switches",
    "orderLabel": "Order",
    "order": {
      "area": "By area",
      "state": "By state"
    },
    "planned": "Planned: {range}",
    "plannedActive": "Maintenance running: {range}",
    "noPlan": "No planned maintenance · Maintenance page"
  },
  "group": {
    "chat": "Chat",
    "account": "Accounts and messaging",
    "media": "Voice and video",
    "maintenance": "Maintenance",
    "cut": "Off right now",
    "normal": "Everything else"
  },
  "sw": {
    "chatFrozen": "Freeze chat",
    "translateEnabled": "Message translation",
    "slowModeSeconds": "Slow mode",
    "slower": "Lower slow mode",
    "faster": "Raise slow mode",
    "registrationEnabled": "New sign-ups",
    "dmEnabled": "Direct messages",
    "groupCreationEnabled": "Group creation",
    "voice": "Voice",
    "video": "Video",
    "screen": "Screen",
    "media": "Voice · Video · Screen",
    "maintenanceMode": "Maintenance mode"
  },
  "state": {
    "on": "On",
    "off": "Off"
  },
  "cut": {
    "apply": "Apply",
    "reasonPh": "Why are you doing this? It goes to the audit log.",
    "chatFrozen": { "title": "Freeze chat?", "body": "No one can send messages; admins are not affected. One click undoes it." },
    "translateEnabled": { "title": "Turn off message translation?", "body": "Translate buttons are hidden and no new translations are made; messages are not affected." },
    "maintenanceMode": { "title": "Turn on maintenance mode?", "body": "Users see the maintenance screen. Use the Maintenance page for planned work." },
    "registrationEnabled": { "title": "Close new sign-ups?", "body": "The sign-up screen opens no new accounts; existing accounts are not affected." },
    "dmEnabled": { "title": "Turn off direct messages?", "body": "No one can send new direct messages; server channels keep working." },
    "groupCreationEnabled": { "title": "Turn off group creation?", "body": "No new groups can be created; existing groups keep working." },
    "voice": { "title": "Turn off voice?", "body": "Voice calls and voice channels will not start." },
    "video": { "title": "Turn off video?", "body": "Cameras will not turn on; voice calls continue." },
    "screen": { "title": "Turn off screen sharing?", "body": "No new screen share will start." }
  },
  "lim": {
    "title": "Limits",
    "reset": "Back to defaults",
    "resetTitle": "Reset the limits to their defaults?",
    "resetBody": "Message length 2,000, request limit off, 60 messages a minute. Can be undone.",
    "maxMessageLength": "Message length",
    "rateLimitGlobalMs": "Request limit",
    "maxMessagesPerMinute": "Messages per minute",
    "unit": {
      "maxMessageLength": "characters",
      "rateLimitGlobalMs": "ms",
      "maxMessagesPerMinute": "messages"
    },
    "default": "Default {n}",
    "off": "Off",
    "invalid": "The value must be between {min} and {max}."
  },
  "bc": {
    "title": "Broadcast",
    "history": "History · {n}",
    "historyTitle": "Recent broadcasts",
    "ph": "Write an instant notice to everyone…",
    "preview": "Preview",
    "send": "Send",
    "last": "Last broadcast {date} · reached {n} people",
    "none": "No broadcasts yet",
    "noText": "Text not saved",
    "more": "Targeted and scheduled:",
    "toAnnouncements": "Announcements",
    "toLivePopup": "Live pop-up",
    "previewTitle": "This is what users will see",
    "sendTitle": "Send to everyone?",
    "reach": "{n} people are online right now; all of them see it at once.",
    "seen": "What users will see",
    "seenNote": "It appears in the app as an 8-second notice. People who are offline will not see it.",
    "desktop": "Desktop and web",
    "phone": "Phone",
    "notice": "Server: {text}",
    "sendN": "Send to {n} people"
  },
  "bk": {
    "title": "Backup and filter",
    "last": "Last backup {date}",
    "none": "No backup yet · download now",
    "filterMoved": "The word filter moved to Moderation"
  },
  "rs": {
    "title": "Restart the server safely?",
    "sub": "{n} connected sockets · {e} edge · Render service {svc} · expected downtime {min}-{max}s",
    "subNoSvc": "{n} connected sockets · {e} edge · expected downtime {min}-{max}s",
    "step": {
      "stop": { "t": "Stop new connections", "d": "The Render health check answers 'draining'" },
      "notify": { "t": "Tell users", "d": "The app shows a strip with a {n}s countdown", "dSkip": "The strip is shown without a countdown" },
      "drain": { "t": "Drain sockets", "d": "{n} → 0 · edge clients do not move to the main server" },
      "backup": { "t": "Take a memory backup", "d": "General chat, settings, audit sample · downloaded", "dSkip": "No backup is downloaded this time" },
      "exit": { "t": "Restart the process", "d": "Render starts a new process, clients reconnect by themselves" }
    },
    "time": {
      "now": "at once",
      "drain": "~20s",
      "exit": "~40s",
      "download": "downloaded",
      "skipped": "skipped"
    },
    "backupFirst": "Download the backup first",
    "notifyTeam": "Notify the team",
    "skipCountdown": "Skip the countdown",
    "reason": "Reason (required, written to the audit log)",
    "reasonPh": "E.g. memory went over 900 MB, suspected leak",
    "typeLabel": "Type {word} to confirm",
    "confirmWord": "RESTART",
    "go": "Drain and restart",
    "downloading": "Downloading backup…",
    "preview": "What users will see",
    "recent": "Recent restarts",
    "cause": {
      "admin": "admin",
      "deploy": "deploy",
      "auto": "automatic",
      "first": "first start"
    },
    "deploy": "Render deploy {v}",
    "downtime": "{n}s downtime",
    "noHistory": "No restarts recorded yet",
    "noHistoryTable": "History appears once the database table is set up",
    "maintWarn": "Planned maintenance on {date}. If it is not urgent, waiting for that window affects users less.",
    "running": "Draining; the steps run in order.",
    "waiting": "The server is down, waiting for the new process…",
    "back": "The server is back · {n}s downtime",
    "active": "running",
    "done": "done",
    "left": "{n} left"
  },
  "strip": {
    "text": "Restarting, we will be right back",
    "reconnecting": "Reconnecting…"
  },
  "toast": {
    "undo": "Undo",
    "undone": "Undone",
    "saved": "Saved",
    "noChange": "Nothing changed",
    "flagOn": "{name} turned on",
    "flagOff": "{name} turned off",
    "flagSaved": "{name} published",
    "restored": "{name} went back to the earlier state",
    "stage": "Edge stage: {stage}",
    "switched": "{name}: {state}",
    "slow": "Slow mode: {n}s",
    "limits": "Limit saved",
    "limitsReset": "Limits are back to their defaults",
    "backup": "Backup downloaded · {size}",
    "broadcast": "Sent to {n} people",
    "rollback": "The error rate went up; {name} was rolled back automatically"
  },
  "err": {
    "generic": "Something went wrong. Try again.",
    "load": "Could not load the system details.",
    "stepUp": "This action needs a verification code.",
    "reason": "A reason is required.",
    "percent": "A gradual rollout must be between 1% and 99%.",
    "serverWide": "This flag is server-wide: only off or everyone.",
    "noStaff": "Add at least one person for team only.",
    "noPlatform": "Pick at least one platform.",
    "confirm": "The confirmation text does not match.",
    "running": "A restart is already running.",
    "stale": "This setting has changed again since then.",
    "alreadyUndone": "This change was already undone.",
    "permission": "You do not have access to this section.",
    "textLong": "A notice can be at most 500 characters."
  }
};
