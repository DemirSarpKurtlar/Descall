/** Accessibility pass ("a11y.*"): screen-reader announcements and labels. Same keys in
 * a11y.tr.js and in the "a11y" block of de / es / fr / pt-BR / ru.js. */
export const A11Y_EN = {
  chat: {
    newMessage: "{name}: {text}",
    skipToConversation: "Skip to conversation",
    composerTo: "Message {name}",
  },
  servers: {
    inVoice: "{count, plural, one {# in voice} other {# in voice}}",
    unread: "Unread: {count}",
  },
  forward: {
    limitReached: "Limit of {max} reached. Deselect a chat to choose another.",
  },
  schedule: {
    editItem: "Edit scheduled message: {item}",
    cancelItem: "Cancel scheduled message: {item}",
  },
};
