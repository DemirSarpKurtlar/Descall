/** "İlk gün planı" (first-week draft A, "fw.*"). Same keys in every fw.<locale>.js. */
export const FW_EN = {
  "addFriend": "Add friend",
  "plan": {
    "title": "Your first-day plan",
    "heroPair": "You and {name} are friends. Bring one more person into your team and hop into voice together tonight.",
    "heroNoPair": "Add a friend, bring one more person into your team and hop into voice together tonight.",
    "heroDone": "Plan complete. Your team is ready for tonight.",
    "heroTeam": "Your team is ready. Pick a time and hop into voice together tonight.",
    "earnedToday": "DesCoin earned today",
    "earned": "DesCoin earned from the plan",
    "progress": "{done, plural, one {# step done} other {# steps done}}, {left} to go",
    "allDone": "Every step is done",
    "ringAria": "{done} of {total} steps done",
    "listAria": "First-day plan steps",
    "doneAria": "done"
  },
  "step": {
    "friend": {
      "t": "Add your friend",
      "s": "Add someone you know, or share your link",
      "sDone": "You and {name} are friends"
    },
    "first_message": {
      "t": "Send your first message",
      "s": "Say hi to {name}",
      "sNoPair": "Say hi to a friend",
      "sSent": "You wrote to {name}, waiting for a reply",
      "sReply": "You wrote to {name}, they replied {ago}",
      "write": "Write"
    },
    "team": {
      "t": "Bring a third person into your team",
      "s": "Whoever comes through your link becomes friends with you and {name}",
      "sShort": "They also become {name}'s friend",
      "sNoPair": "Whoever comes through your link becomes your friend",
      "sDone": "Your team has three people"
    },
    "voice": {
      "t": "Hop into voice tonight",
      "s": "Pick a time, we'll remind {name} too",
      "sNoPair": "Pick a time for tonight",
      "planned": "{time} · {name} will be reminded",
      "plannedTomorrow": "Tomorrow {time} · {name} will be reminded",
      "sDone": "You were in voice together"
    },
    "reach": {
      "t": "Download the Windows app",
      "s": "Background notifications, join voice in one click",
      "download": "Download",
      "sDone": "The desktop app is set up"
    }
  },
  "link": {
    "cap": "Your link",
    "copy": "Copy",
    "copied": "Copied",
    "aria": "Your team link",
    "none": "Your link is being prepared"
  },
  "share": {
    "cap": "Share",
    "wa": "WhatsApp",
    "ig": "Instagram",
    "qr": "QR code",
    "qrShort": "QR",
    "other": "More",
    "text": "Join my team on Descall, we're hopping into voice tonight:",
    "igHint": "Link copied. Paste it in Instagram.",
    "qrHint": "Scan it with a phone camera",
    "close": "Close"
  },
  "live": {
    "opens": "{n, plural, one {Your link was opened # time.} other {Your link was opened # times.}}",
    "signingUp": "Someone is signing up right now.",
    "joined": "{name} joined through your link.",
    "none": "Nobody has opened your link yet."
  },
  "fof": {
    "title": "People {name} knows",
    "friendOf": "{name}'s friend",
    "friendOfMutual": "{name}'s friend · {n, plural, one {# mutual server} other {# mutual servers}}",
    "mutual": "{n, plural, one {# mutual server} other {# mutual servers}}",
    "withServer": "With {name} in {server}",
    "serverShort": "{server}",
    "add": "Add",
    "requested": "Sent",
    "addAria": "Add {name} as a friend"
  },
  "team": {
    "title": "Your team",
    "name": "Evening crew",
    "ready": "You and {name} · ready for a group voice chat",
    "readyMany": "You, {names} · ready for a group voice chat",
    "solo": "Add a friend to start your team",
    "createGroup": "Create group",
    "openGroup": "Open group",
    "groupLink": "Copy the group invite link",
    "groupLinkCopied": "Group invite link copied",
    "seat": "Open seat"
  },
  "pair": {
    "online": "{name} is online",
    "onStart": "On the Start page right now",
    "here": "On Descall right now",
    "offline": "{name} is offline",
    "offlineSub": "Leave a message for tonight",
    "call": "Call to voice",
    "message": "Message"
  },
  "remind": {
    "today": "Today {time}",
    "tomorrow": "Tomorrow {time}",
    "line": "Voice with {name} · remind me 15 min before",
    "aria": "Remind me 15 minutes before",
    "cancel": "Cancel the plan",
    "hourAria": "Voice at {time}"
  },
  "toast": {
    "joined": "{name} joined your team",
    "signingUp": "Someone is signing up with your link",
    "planFrom": "{name} picked {time} for voice",
    "planCancelled": "{name} cancelled tonight's plan",
    "reminder": "Voice with {name} starts at {time}",
    "copied": "Link copied",
    "groupCreated": "Evening crew group created",
    "step": {
      "friend": "Your first friend · +{n} DesCoin",
      "first_message": "Your first message · +{n} DesCoin",
      "team": "Your team has three people · +{n} DesCoin",
      "voice": "Voice together · +{n} DesCoin",
      "reach": "Desktop app · +{n} DesCoin"
    }
  },
  "err": {
    "generic": "Something went wrong. Try again.",
    "plan": "Could not save the plan.",
    "group": "Could not create the group.",
    "copy": "Could not copy the link.",
    "noPair": "Add a friend first."
  }
};
