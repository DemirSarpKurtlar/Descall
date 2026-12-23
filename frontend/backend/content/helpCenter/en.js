"use strict";

/** Help center starter articles, English. Translated from tr.js. */

module.exports = {
  "microphone-not-heard": {
    title: "People can't hear my microphone",
    summary: "If your friends can't hear you, the cause is usually the wrong device or a permission that is turned off.",
    keywords: ["microphone", "mic", "no sound", "they can't hear me", "permission"],
    body: `If your friends can't hear you, the cause is usually the wrong device or a permission that is turned off. The steps below fix most cases in a few minutes.

## Try these first

1. Make sure you are not muted
   The microphone icon in the bottom-left panel should not be crossed out. If it is, tap it once.
2. Pick the right microphone
   In **Settings › Voice & Video › Devices**, choose the microphone you use, then press "Refresh devices".

> If your saved microphone is not plugged in, Descall switches to the default microphone and tells you with a short notice.

## Test your microphone

1. Start the microphone test
   Press "Start test" on the same page. If the level bar moves while you speak, Descall is picking up your voice. Use "Hear yourself" to listen through headphones.
2. Adjust input sensitivity
   The threshold line should stay below your speaking level. If people miss you when you talk quietly, raise the sensitivity.

If push to talk is on (desktop app only), hold the key you chose while you speak.

## Permissions on phones and browsers

Descall needs permission to use the microphone on your phone. Without it you see a warning when you start something with voice.

> [!warn] On iPhone, if microphone access is off, the button in the warning takes you straight to Settings. Turn access on, then join the call again.

In a browser, set the microphone permission to "Allow" from the lock icon in the address bar. On Windows, check under **Settings › Privacy & security › Microphone** that desktop apps can use the microphone.

## Still not heard?

If your microphone works in other apps but not in Descall, send us a request. We add your device and version details for you.`,
  },

  "cant-hear-others": {
    title: "I can't hear a friend, or their voice cuts out",
    summary: "If you can't hear someone at all or their voice keeps breaking up, check your own settings first, then your connection.",
    keywords: ["no sound", "can't hear", "cutting out", "dropping", "speaker", "headphones"],
    body: `If you can't hear a friend at all, or their voice keeps breaking up, check the settings on your side first, then your connection.

## If you can't hear anyone

1. Make sure you are not deafened
   The headphone icon in the bottom-left panel should not be crossed out.
2. Pick the right speaker
   In **Settings › Voice & Video › Devices**, choose your speaker or headphones and press "Play test sound". If you hear it, your output is fine.
3. Check the speaker volume
   Raise the speaker volume on the same page if it is very low. On iPhone, volume is set with the phone's buttons.

## If you can't hear one person

Right-click the person (long-press on a phone) and check their volume. If it is at zero you have muted them; drag the slider up.

If nobody in the channel can hear the same person, the problem is most likely their microphone. Send them the article [People can't hear my microphone](/en/articles/microphone-not-heard).

## If the voice cuts out

- Descall reconnects you automatically after a short drop and keeps your place in the voice channel.
- If your Wi-Fi is weak, move closer to the router or try a wired connection.
- Large downloads and VPNs can break up voice; turn them off for a while and try again.
- If it continues, leave the channel and join again.

> If it only happens on one network (school, work), that network may restrict voice calls. Mention this when you send a request.`,
  },

  "screen-share-no-audio": {
    title: "No sound when I share my screen",
    summary: "If viewers can't hear your screen share, the reason is usually what your system or browser supports.",
    keywords: ["screen share", "stream sound", "system audio", "share audio"],
    body: `If viewers see your screen share but can't hear it, the reason is usually what your device supports.

## In the Windows app

The Descall Windows app also sends the sound of the screen or window you share. This needs **Windows 10 (version 2004 or later)** or **Windows 11**. On older Windows versions the share is video only, and Descall tells you once.

Descall's own call sound is not mixed into the share; viewers do not hear their own voices in your stream.

## In a browser

1. Start sharing
   Pick a tab, a window or your whole screen in the share dialog.
2. Turn on audio sharing
   Tick the share audio box in the browser's picker. Browsers send sound best when you share a tab; the audio option is not available for windows or screens on every system.

## On a phone

On iPhone, screen sharing is not available in private calls and group calls. If you start the share from a computer, viewers can hear the sound.

> [!warn] If the tab or app you share is muted, viewers hear nothing either. Check the volume of what you are sharing.

If all of this is right and there is still no sound, stop the share and start it again. If the problem continues, send us a request.`,
  },

  "two-step-verification": {
    title: "Turning on two-step verification",
    summary: "Protect your account by asking for a code from an authenticator app on your phone in addition to your password.",
    keywords: ["2fa", "two-step", "authenticator", "recovery code", "security"],
    body: `With two-step verification on, signing in asks for a code in addition to your password. Even if someone learns your password, they cannot get in without the code.

## Turn it on with an authenticator app

1. Open the security page
   In **Settings › Security**, press "Set up" on the "Authenticator app" row.
2. Scan the QR code
   Open the authenticator app on your phone, add a new account and scan the QR code on the screen. If you can't scan it, copy the key to enter it by hand.
3. Enter the code
   Type the 6-digit code shown under "Descall" in the app. The code changes every 30 seconds.
4. Keep your recovery codes
   You are shown 10 recovery codes. Each works once and is not shown again; save them somewhere safe.

> If you don't have an app yet, you can use a free authenticator app such as Google Authenticator, Microsoft Authenticator or 1Password.

## When you sign in

After your password you are asked for the code from the app. "Remember this device" skips the second step on that device for 30 days.

> [!warn] If you lose your phone, use one of your recovery codes instead of a code. When you are running low, create new ones on the same page.

You can also use two-step verification with an e-mail code instead of an app; if both are on, the app code is asked for.`,
  },

  "forgot-password": {
    title: "I forgot my password",
    summary: "Use \"Forgot password\" on the sign-in screen and set a new password with the code sent to your e-mail.",
    keywords: ["password", "reset password", "can't sign in", "forgot"],
    body: `If you don't remember your password, you can set a new one with a code sent to the e-mail address on your account.

## Reset your password

1. Open the sign-in screen
   Press "Forgot password".
2. Enter your account
   Type your username or the e-mail address on your account.
3. Enter the code
   Type the 6-digit code from your e-mail. The code is valid for a few minutes; if no e-mail arrives, check your spam folder.
4. Set a new password
   Type your new password twice and save it. You can now sign in with it.

> Wait a minute before you ask for a new code. If you enter a wrong code several times in a row, resetting is locked for a while.

## If you sign in with Google or Apple

If you created your account with Google or Apple, you may not have a password. Keep signing in with the same button, or add a password to your account with "Forgot password".

## If your account has no e-mail

Older accounts without an e-mail address cannot receive a code. In that case, write to us with a support request, which you can open without signing in; we ask a few questions to confirm the account is yours.`,
  },

  "profile-photo-and-banner": {
    title: "Changing your profile photo and banner",
    summary: "Change your profile photo and banner from your computer, your phone or by picking a GIF.",
    keywords: ["profile photo", "avatar", "picture", "banner", "cover", "gif"],
    body: `Your profile photo and banner appear on your profile card, next to your messages and in member lists.

## Change your photo or banner

1. Open profile settings
   In **Settings › Profile**, press your profile photo or your banner.
2. Pick a source
   Choose a file on your computer, scan the QR code with your phone to use a photo from it, or pick a moving image from the GIF tab. On iPhone you can choose from your photo library or take a picture.
3. Crop
   Drag the image into place, zoom and rotate if needed. The preview shows how your profile card will look.
4. Save
   Check the final preview and save.

> The banner is a wide area (3:1). Keep the important part in the middle of the image.

## Tips

- PNG, JPG, WebP and GIF files work.
- If you wear a banner from the shop, uploading your own banner takes the shop banner off.
- Your friends see the change right away; the old image may stay in a cache for a short while.`,
  },

  "server-invite-link": {
    title: "Creating a server invite link",
    summary: "Create a time-limited or unlimited invite link so your friends can join your server.",
    keywords: ["invite", "invite link", "join server", "link"],
    body: `With an invite link your friends can join your server in one tap. You need permission to create invites on the server.

## Create a link

1. Open the invite window
   Press the server name and choose "Invite people".
2. Pick the settings
   Choose how long the link stays valid and how many times it can be used. You can also give temporary membership.
3. Share the link
   Press "Generate invite", then copy or share the link.

The link looks like \`descall.com/servers/join/...\`. Someone without an account signs up first and then joins your server directly.

## Manage invites

The same window lists your active invites, how often they were used and when they expire.

> [!warn] Someone banned from the server cannot come back with an invite link. For links you post in public places, we recommend a time or use limit.`,
  },

  "roles-and-permissions": {
    title: "Roles and permissions",
    summary: "Use roles to decide who can do what on your server, and channel permissions to fine-tune single channels.",
    keywords: ["role", "permission", "moderator", "channel permission", "category"],
    body: `Roles decide what members of your server can do. A member can have more than one role.

## Create a role

1. Open server settings
   Press the server name and go to Roles in the server settings.
2. Add a new role
   Choose the role's name and colour.
3. Pick permissions
   Turn permissions such as deleting messages, kicking members or managing channels on or off.
4. Give the role
   Right-click a member in the member list (long-press on a phone) and add the role.

> You can only manage roles and members below your own highest role. A role with the Administrator permission can do everything; give it with care.

## Channel permissions

In the permissions section of a channel's settings you can set permissions for specific roles or members in that channel only; for example, you can make a channel visible to one role.

- A channel without its own permissions uses the permissions of its category.
- The first time you change a channel, the category's permissions are copied to it, and from then on only that channel changes.
- If a member has several roles, a permission one role allows wins over another role denying it.

Someone who can't see a channel can't see its messages or its voice chat either.`,
  },

  "cancel-descall-plus": {
    title: "How do I cancel my Descall+ subscription?",
    summary: "Turn off renewal; your membership lasts until the end of the period. App Store or Google Play subscriptions are cancelled in the store.",
    keywords: ["descall+", "subscription", "cancel", "renewal", "plus"],
    body: `You can cancel Descall+ at any time. Cancelling turns off renewal; your membership lasts until the end of the period you paid for.

## Cancel in Descall

1. Open the membership page
   On the Descall+ page, go to "Membership and boosts".
2. Cancel
   Press "Cancel" and choose a reason. Before you cancel, you see how the servers you boost would be affected.
3. Confirm
   Press "Yes, cancel". The page shows the date your membership ends.

If you change your mind, press "Turn renewal on" on the same page before that date.

## If you bought it on the App Store or Google Play

Subscriptions bought in an app store are managed in that store. The "Cancel on the App Store" button takes you straight to your subscriptions page. On Google Play, use **Play Store › Payments & subscriptions**.

> When your membership ends, the boosts you gave to servers are removed a few days later, and server owners are told in advance.

If the Descall team gave you your membership, you don't need to cancel it; it ends by itself.`,
  },

  "earn-descoin": {
    title: "How do I earn DesCoin?",
    summary: "Earn DesCoin with the daily reward, voice chat, screen sharing and messaging, then spend it in the shop.",
    keywords: ["descoin", "coin", "earn", "daily reward", "shop"],
    body: `DesCoin are the points you use in the Descall shop for cosmetics such as banners, avatar effects and card colours. They cannot be exchanged for real money.

## Ways to earn

- **Daily reward:** collect your reward every day. Days in a row grow your streak and raise the reward.
- **Voice chat:** you earn DesCoin while you talk with a friend or in a server voice channel. Your microphone has to be on and at least one other person has to be there.
- **Screen sharing:** you also earn while you share your screen.
- **Messaging:** up to 30 DesCoin an hour and 60 a day. Messages with at least two letters or digits count; sending the same text again and messages more often than every 15 seconds do not.
- **Streaks and tasks:** keeping a message streak with friends and the steps of the first-day plan also give rewards.

> DesCoin earned from activity has a daily limit. When you reach it you see a short notice; it resets the next day.

## Track your balance

In **Settings › Wallet & earnings** you see how much you earned today, how close you are to the limits and your wallet history. After a call you also see a summary of what you earned in it.`,
  },

  "delete-account": {
    title: "How do I delete my account?",
    summary: "Your account closes right away and is deleted for good if you don't sign in within 14 days.",
    keywords: ["delete account", "close account", "freeze", "gdpr"],
    body: `When you delete your account, it closes right away and is deleted for good after 14 days. Signing in again within that time cancels the deletion.

## Delete your account

1. Open account management
   Go to **Settings › My Account › Account management**.
2. Start the deletion
   Choose "Delete account".
3. Confirm
   Enter your password. If you have no password (you sign in with Google or Apple), type your username to confirm.

When the deletion starts, you are signed out on every device.

## What happens after 14 days?

- Your profile, friendships, settings and data that belong only to you are deleted.
- Messages you sent in shared chats stay under the name "Deleted user", so other people's history still makes sense.
- If you have a Descall+ subscription, we recommend cancelling it first.

> If you want a copy of your data before deleting, see [How do I download my data?](/en/articles/download-my-data)

## Freeze instead of deleting

If you only want a break, use "Freeze account" in the same section. Your profile is hidden; when you sign in again, everything continues where you left off.`,
  },

  "download-my-data": {
    title: "How do I download my data?",
    summary: "Your profile, the messages you sent and your settings are prepared in a single file.",
    keywords: ["download data", "export", "gdpr", "personal data"],
    body: `You can download a copy of your data on Descall as a single file. This is the quickest way to use your right of access under data protection law.

## Ask for an export

1. Open account management
   In **Settings › My Account › Account management**, go to "Download my data".
2. Confirm it's you
   For your security, enter your password. If you have no password, enter the code from your authenticator app.
3. Save the file
   The file downloads when it is ready. On iPhone you can save it to Files from the share menu.

## What is in the file?

- Your profile details and settings
- Messages you sent (private messages, groups and server channels)
- Your friendships, the people you blocked and your memberships
- Your DesCoin history, shop purchases and badges
- Feedback and reports you sent

The file is JSON; your password, authenticator keys and session tokens are never included.

> You can ask for up to 3 exports a day. For other privacy requests (correction, objection and so on), send us a support request.`,
  },

  "block-and-report": {
    title: "Blocking and reporting someone",
    summary: "Block someone who bothers you, and report behaviour that breaks the rules to our team.",
    keywords: ["block", "report", "harassment", "spam", "abuse"],
    body: `You can block someone who bothers you and report behaviour that breaks the rules to the Descall team.

## Block

1. Open the profile
   Press the person's name or profile photo.
2. Block
   Choose "Block" in the menu and confirm.

Someone you blocked can't send you private messages or friend requests. You can unblock them in **Settings › Security › Blocked users**.

## Report

1. Open the report window
   Choose "Report user" in the menu on the person's profile.
2. Pick a reason
   Choose a reason such as harassment, hate speech, threats, spam, scams, impersonation, sexual content or sharing personal information, and write briefly what happened.
3. Send
   Your report reaches our team. The person you report does not see who reported them.

> [!warn] If someone is in immediate danger, call your local emergency number first. Reports on Descall do not replace emergency help.

On servers, server moderators can also time out, kick or ban members.`,
  },

  "windows-app-smartscreen": {
    title: "Downloading the Windows app and the SmartScreen warning",
    summary: "Download the installer from descall.com; SmartScreen may ask you to confirm it the first time.",
    keywords: ["windows", "download", "install", "smartscreen", "desktop app", "exe"],
    body: `The Descall Windows app gives you steadier voice than a browser, push to talk and screen sharing with sound. It updates itself.

## Download and install

1. Download the installer
   Go to descall.com/download and press download for Windows.
2. Run the file
   Open the installer in your Downloads folder.
3. Sign in
   When setup finishes, Descall opens; sign in with your account.

## If you see a SmartScreen warning

Because Descall is an independent app, Windows SmartScreen may ask you to confirm the installer the first time. Press "More info" in the warning, then "Run anyway".

> [!warn] Only download the installer from descall.com. Don't run files from other sites or files sent to you in messages.

## Other devices

- Get the iPhone and iPad app from the App Store. The Android app is on its way; until then, open descall.com/app in your phone's browser.
- There is no desktop app for macOS or Linux; use Descall in a browser on those computers.`,
  },

  "notifications-not-arriving": {
    title: "I'm not getting notifications",
    summary: "Check your device permissions, Descall's notification settings and muting for single chats.",
    keywords: ["notifications", "no notifications", "push", "muted", "alerts"],
    body: `If message or call notifications don't arrive, the cause is usually a permission or a muted chat.

## Device permissions

1. Check the notification permission
   On iPhone, turn it on in **Settings › Notifications › Descall**; on Android, in the notifications section of the app info. In a browser, allow notifications from the lock icon in the address bar.
2. Check Focus and Do Not Disturb
   A focus mode on your phone or computer may be silencing notifications.

## Descall settings

- In **Settings › Notifications**, check that mention notifications are on.
- If one chat stays silent, open Notifications from the chat's menu and choose "All messages" or "Only @mentions". If it is muted for a while, press "Unmute".
- If you muted a server, its channels only notify you when someone mentions you.
- In the Windows app, if you snoozed notifications by right-clicking the Descall icon in the taskbar, turn the snooze off.

> If "Message preview" is off, notifications still arrive but don't show the message text; that is not a fault.

## Still nothing?

Sign out of Descall and sign in again. Signing in registers your device for notifications again.`,
  },
};
