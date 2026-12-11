<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo-on-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/readme/logo-on-light.png">
    <img src="docs/readme/logo-on-light.png" alt="Descall" width="360">
  </picture>
</p>

<h3 align="center">Friends. Voice. Video. Chat.</h3>

<p align="center">
  Messages, servers, voice rooms and video calls in one place, on your phone, your desktop and the web.
</p>

<p align="center">
  <a href="https://descall.com"><img alt="Web: descall.com" src="https://img.shields.io/badge/Web-descall.com-5B7CFA?style=for-the-badge&logo=googlechrome&logoColor=white"></a>
  <a href="https://apps.apple.com/app/id6820558264"><img alt="iOS: App Store" src="https://img.shields.io/badge/iOS-App%20Store-000000?style=for-the-badge&logo=apple&logoColor=white"></a>
  <a href="https://github.com/DemirSarpKurtlar/Descall/releases/latest"><img alt="Windows: download" src="https://img.shields.io/badge/Windows-Download-0078D4?style=for-the-badge&logo=windows&logoColor=white"></a>
  <img alt="Android: coming soon" src="https://img.shields.io/badge/Android-coming%20soon-3DDC84?style=for-the-badge&logo=android&logoColor=white">
</p>

<p align="center">
  <a href="https://github.com/DemirSarpKurtlar/Descall/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/DemirSarpKurtlar/Descall?label=latest&color=5B7CFA"></a>
  <a href="LICENSE.MD"><img alt="License: proprietary" src="https://img.shields.io/badge/license-proprietary-lightgrey"></a>
</p>

<p align="center">
  <a href="https://descall.com"><b>Open in your browser</b></a> ·
  <a href="https://github.com/DemirSarpKurtlar/Descall/releases/latest/download/Descall-Setup.exe"><b>Download for Windows</b></a> ·
  <a href="https://apps.apple.com/app/id6820558264"><b>Get it on the App Store</b></a> ·
  <a href="https://support.descall.com"><b>Help center</b></a>
</p>

---

## About

Descall is a chat and calling app for talking with your friends, your squad and your communities. One-on-one messages, group chats, servers with text channels and voice rooms, and voice and video calls all live in one app, with one account, on every platform.

Descall is an independent product, designed, built and run by **Demir Sarp Kurtlar** (Türkiye).

## Screenshots

**iPhone**

<p align="center">
  <img src="docs/readme/iphone-chats.webp" alt="Chats list on iPhone" width="18%">
  <img src="docs/readme/iphone-conversation.webp" alt="Conversation with a poll and reactions" width="18%">
  <img src="docs/readme/iphone-servers.webp" alt="Server with text channels and voice rooms" width="18%">
  <img src="docs/readme/iphone-group-call.webp" alt="Group call with screen sharing" width="18%">
  <img src="docs/readme/iphone-profile.webp" alt="Profile customization" width="18%">
</p>

**Desktop and web**

<table>
  <tr>
    <td><img src="docs/readme/desktop-messages.webp" alt="Direct messages on desktop"></td>
    <td><img src="docs/readme/desktop-server.webp" alt="Server text channel with the member list"></td>
  </tr>
  <tr>
    <td><img src="docs/readme/desktop-voice-room.webp" alt="Server voice room with a screen share"></td>
    <td><img src="docs/readme/desktop-friends.webp" alt="Friends list"></td>
  </tr>
</table>

## Features

**Messaging**
- One-on-one messages and group chats
- Photos, videos, files, GIFs and emoji
- Voice messages
- Reactions, replies, editing and pinned messages
- Polls inside chats
- Message search, and push notifications for messages and calls
- DM streaks and pokes between friends

**Voice and video**
- One-on-one and group voice and video calls
- Screen sharing in calls and voice rooms
- Noise suppression for your microphone
- Native incoming-call screen on iPhone (CallKit)
- Recent calls and quick dial in the Calls tab

**Servers and communities**
- Text channels and voice rooms, organized into categories
- Roles and permissions
- Moderation tools: kick, ban, timeout and message deletion
- Custom server emoji and stickers
- Public server discovery and invite links

**Profile and personalization**
- Profile photo, banner, bio and status
- Themes, message bubble styles and country flag badges
- Liquid Glass design on iPhone, iPad, desktop and web

**Safety and account**
- Two-step verification with an authenticator app
- Active sessions list with remote sign-out
- Block and report users and messages
- Account deletion from Settings

**On every device**
- iPhone and iPad app, plus an Apple Watch companion app
- Windows desktop app with tray mode and automatic updates
- Full web app at [descall.com](https://descall.com)
- Seven languages: English, Turkish, German, Spanish, French, Brazilian Portuguese and Russian

**Descall+**
- Optional membership with extra customization and desktop extras

**Help center**
- Guides, answers and release notes at [support.descall.com](https://support.descall.com)

## Download

| Platform | Where to get it |
|---|---|
| Web | [descall.com](https://descall.com) |
| iPhone and iPad | [App Store](https://apps.apple.com/app/id6820558264) |
| Windows | [Descall-Setup.exe](https://github.com/DemirSarpKurtlar/Descall/releases/latest/download/Descall-Setup.exe) (always the newest version), or the [latest release](https://github.com/DemirSarpKurtlar/Descall/releases/latest) page |
| Android | Google Play listing in preparation |

The Windows app updates itself from this repository's releases. Closing the window keeps Descall running in the system tray.

## Tech stack

| Area | Technologies |
|---|---|
| Client | React 18, Vite 6, Framer Motion, Phosphor Icons |
| Mobile | Capacitor 8 (iOS and Android); native Swift for CallKit, notification extensions and the Apple Watch app (SwiftUI) |
| Desktop | Electron (current Windows app); Tauri 2 and Rust (next desktop shell) |
| Realtime | Socket.IO with a Redis adapter, WebRTC, LiveKit |
| Backend | Node.js, Express, Supabase (PostgreSQL) |
| Edge | Cloudflare Workers |
| Quality | GitHub Actions, node selftests, Playwright end-to-end tests, CodeQL, secret scanning, Sentry |

## Project structure

```
frontend/             React + Vite client (web, and the UI shared by every platform)
  src/                App, marketing site, help center and shared UI
  backend/            Express + Socket.IO API server
  electron/           Windows desktop app (Electron)
  ios/  android/      Capacitor native projects (Watch app, extensions)
  e2e/  scripts/      End-to-end tests, build and selftest scripts
desktop/              Tauri 2 desktop shell and Rust crates
workers/              Cloudflare Workers
infra/                Edge configuration
supabase/             Database migrations
appstore/             App Store metadata and screenshots
docs/                 Design notes, release notes, store listings and runbooks
.github/workflows/    Release, TestFlight, Android, desktop and test pipelines
```

## Feedback and support

Descall is a proprietary product, so outside pull requests are not accepted. You are welcome to:

- report a bug or suggest a feature through [Issues](https://github.com/DemirSarpKurtlar/Descall/issues/new/choose)
- get help at [support.descall.com](https://support.descall.com)
- report a security vulnerability privately, as described in [SECURITY.md](SECURITY.md)

## Owner

**Demir Sarp Kurtlar**, founder, owner and CEO<br>
GitHub: [DemirSarpKurtlar](https://github.com/DemirSarpKurtlar) · Contact: contact@descall.com

## License

Copyright (c) 2026 Demir Sarp Kurtlar. All Rights Reserved.

Descall is **not** open source. The source code is visible for reference only. You may not copy, modify, distribute, sublicense, sell or create derivative works from it without explicit written permission. See [LICENSE.MD](LICENSE.MD).
