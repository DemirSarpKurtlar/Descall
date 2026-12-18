# Message area, draft A "Yumuşak kaybolma" (Dec 2026, owner pick)

- `before.png`: the floating composer before (rows read through the field and show under it).
- `draft-a.png`: the draft the owner picked (drawn on the real build with `draft-a.css` injected).
- `built-a-*.png`: the built version (same mock chat): at the bottom, scrolled up with one new message (dark, light).

The built bottom state matches the draft pixel for pixel apart from the message times.
Code: `styles/glass-desktop/floatingHeader.css` section 5, `components/chat/MessageList.jsx` (`.msg-jump-pill`), `lib/jumpPill.js`.
