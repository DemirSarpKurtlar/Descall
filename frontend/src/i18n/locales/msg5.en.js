/** Messaging phase 5 ("msg5.*"): role / @everyone / @here mentions, push previews,
 * scheduled sending with one attachment. Same keys in every msg5.<locale>.js. */
export const MSG5_EN = {
  roles: {
    section: "Roles",
    subRole: "Role · its members get notified",
    subRoleAdmin: "Role · only admins can mention it",
    subEveryone: "Notifies everyone who can see this channel",
    subHere: "Notifies people who are online right now",
    unknown: "unknown role",
    aria: "Role: {name}",
    popover: "Role · {name}",
    everyoneCooldown: "You can use @everyone or @here again in {wait} s.",
  },
  channels: {
    unknown: "unknown-channel",
    aria: "Channel: {name}",
  },
  preview: {
    settingDesc: "When off, app, browser and phone notifications show only \"New message\" instead of the message text.",
    saveError: "Couldn't save. Try again in a moment.",
  },
  schedule: {
    addAttachment: "Add a file",
    attachmentHint: "One photo or file, up to 100 MB",
    attachment: "Attachment",
    attachmentKept: "The attachment stays; you can change the text and time.",
    removeAttachment: "Remove attachment",
    errAttachment: "This file can't be scheduled. Pick a photo, video or document.",
    errTooLarge: "The file is too large. The limit is 100 MB.",
    errAttachNotReady: "Scheduling with a file isn't on the server yet. Remove the file to schedule just the text.",
    errUpload: "The file couldn't be uploaded. Check your connection and try again.",
  },
  reengage: {
    friendVoice: "Friend is in voice",
    friendVoiceDesc: "A notification when a friend joins a voice channel you can join while you are away. At most a few a day, never at night.",
    email: "Email notifications",
    emailDesc: "Emails about friend requests and invites you missed, and a few tips for new accounts.",
  },
  media: {
    imageFailed: "Image couldn't load",
    videoFailed: "Video couldn't load",
  },
  upload: {
    uploading: "Uploading {name}",
    cancel: "Cancel upload",
    tooLarge: "The file is too large. The limit is {max} MB.",
    typeNotAllowed: "This file type can't be sent.",
    failed: "The file couldn't be uploaded. Check your connection and try again.",
    dismiss: "Dismiss",
    dropTitle: "Drop to attach",
    dropHint: "One photo, video or file, up to {max} MB",
  },
  failed: {
    label: "Not sent",
    retry: "Send again",
    discard: "Delete",
    menu: "This message wasn't sent.",
  },
  request: {
    pendingLabel: "Message request",
    pendingInfo: "Sent as a message request. The chat opens when {name} accepts.",
  },
  group: {
    networkError: "Couldn't connect. Try again.",
    notFriends: "You can only add your friends.",
  },
};
