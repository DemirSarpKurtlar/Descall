# Push to talk: keys that could not be assigned (Dec 2026)

User report (feedback "Öneri", Windows 4.6.0): "Bas konuş'ta istediğimiz tuşu atayamıyoruz".

## Causes found

1. **4.6.0 itself:** Ayarlar › Ses ve Görüntü › Bas-konuş tuşu was a dropdown with three fixed
   combinations, and `voiceProfile` dropped any other value. Fixed in 4.6.1 (key recorder); the
   report came from a 4.6.0 install.
2. **AltGr (right Alt on Turkish / German / most EU keyboards)** in Ses ve Görüntü: Windows sends
   a fake left Ctrl with it, so the binding was either "Ctrl + Right Alt" or "Right Alt" that
   never matched (the match wanted Ctrl up). Now `AltRight` never records or checks Ctrl, and an
   old `mod+AltRight` reads as `AltRight` (`lib/voiceProfile.js`).
3. **A key bound alone stopped working while another modifier was held** (Shift to run in a
   game, Ctrl on Caps Lock). Now a single non-typing key (Caps Lock, F13, a lone modifier, mouse)
   talks with any extra modifier; a typing key (V, Space ...) takes an extra Shift only, so
   Ctrl+C / Ctrl+V keep copying and pasting; combinations stay exact.
4. **Silent refusals in the Ses ve Görüntü recorder:** a key without a physical code (some Fn /
   vendor keys) or a right click on the box did nothing. The recorder now says why
   (`s4v.pttCantUse`, `s4v.pttNoClick`) and keeps recording; a "Varsayılan tuşa dön" button sits
   next to it.
5. **Key caps showed US characters:** the Comma key of a Turkish Q keyboard ("ö") read ",". Caps
   now come from `navigator.keyboard.getLayoutMap` (`hooks/useKeyboardLayout.js`, Turkish
   capital I rules), sides and mouse buttons are localised (`s4v.key*`, 7 locales).
6. **Descall+ global push to talk (the in-game path, separate binding under Descall+ › Özel
   kısayollar) refused many keys:** its recorder (`premium/ui/PremiumAudioKit.jsx`
   `acceleratorFromEvent`) waited forever on a lone modifier (no Left Alt / Right Ctrl / Shift /
   Win alone), dropped the "<" key of ISO keyboards (`IntlBackslash`), numpad Enter, Pause,
   Scroll / Num Lock, Print Screen and media keys without a word, and the shells'
   `normalizeAccelerator` would have reset such a value to the default (Mouse4).
   Now: new accelerator keys `LControl RControl LAlt RAlt LShift RShift LSuper RSuper`
   (hold-to-talk only, reason `hold_only` for any other action, never registered as a global
   shortcut or probed), `IntlBackslash`, `numenter`, `Pause`; Raw Input tells left / right
   modifiers and the numpad Enter apart (`ptt_logic::raw_vk`, VK_OEM_102 for "<").
   Electron (uiohook): the lone modifiers and numpad Enter map to uiohook keys; `IntlBackslash`
   and `Pause` have no uiohook constant there, so Electron falls back to toggle mode for them
   (the status says so).

## Not changed (owner decision needed)

The free push to talk in Ses ve Görüntü works while Descall is focused ("Descall odaktayken",
pttFocusGuard releases on blur). Push to talk with another app in front (a game) is the Descall+
`global_ptt` feature (Raw Input on Tauri, uiohook on Electron), which already has key-down and
key-up in the background, observes only the bound key, and runs only during a call. Making
background push to talk free would remove a Descall+ feature, so it was left as is. The two
bindings are still separate (Ses ve Görüntü vs Descall+ › Özel kısayollar).

## Tests

`node src/lib/voiceProfile.selftest.mjs`, `node src/lib/voiceTabModel.selftest.mjs`,
`node src/lib/pttFocusGuard.selftest.mjs`, `node electron/premium/hotkeys.selftest.mjs`,
`cargo test -p descall-premium-logic` (hotkey_logic + ptt_logic incl. `raw_sides`),
`e2e/settingsV4Voice.e2e.cjs` (AltGr, right-click message, default key button).
Needs a real Windows check: AltGr on a Turkish keyboard in both recorders, Raw Input for Right
Alt / Left Ctrl / numpad Enter / "<" during a call with a game in front.
