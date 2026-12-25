<img src="assets/icon.png" width="88" alt="">

# Leftmark

**Pick up where you left off.** Leftmark remembers which tabs, documents and folders you had open, and opens them again when you come back.

For Windows, macOS and Android. Free, private, no account.

**[Download the latest version](https://github.com/atikbinmasud/leftmark/releases/latest)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/mark-dark.png">
  <img src="docs/mark.png" alt="A mark in Leftmark: its next step, and the tabs and files that belong to it">
</picture>

## How it works

1. **Mark your place.** Press `Ctrl + Alt + L` (`⌘ ⌥ L` on a Mac), write what you will do next, and press Enter. Now you can close everything.
2. **Come back.** Leftmark shows where you were and what you meant to do next.
3. **Pick up.** One button opens the tabs, files and folders again. Untick anything you no longer need.

If you forget to mark your place, Leftmark does it for you after a break of 30 minutes.

To find something older, search the way you would say it: `last Wednesday`, `pdf yesterday`, `research 2 weeks ago`.

## On your phone

<img src="docs/phone.png" width="560" alt="Leftmark on Android: the list of marks, and one mark opened">

Share a link to Leftmark from any app to keep it for later. Link the phone to your computer (Settings, Link a phone) and the same marks appear on both. The two talk directly over your own Wi-Fi.

Android does not let an app see what other apps have open, so on the phone Leftmark keeps what you share to it.

## Backup

Leftmark can keep a backup in **Google Drive** or **iCloud Drive** (Settings, Backup).

- **On a computer** it uses the Drive folder that Google Drive for desktop or iCloud already keeps there, and refreshes the backup every hour. Any other folder works too.
- **On Android** it opens the system's file window, where Google Drive appears as a place to save.

The backup is locked with a password you choose before it leaves the device. If you forget the password, the backup cannot be opened.

## Installing

These builds are not signed with a paid Microsoft or Apple certificate, so each system asks for confirmation the first time.

| System | File | First start |
| --- | --- | --- |
| Windows 10 and 11 | `Leftmark-…-Windows.exe` | If SmartScreen appears, choose More info, then Run anyway |
| Mac, Apple chip | `Leftmark-…-Mac-arm64.dmg` | Open it once, then System Settings, Privacy & Security, Open Anyway |
| Mac, Intel | `Leftmark-…-Mac-x64.dmg` | The same |
| Android 8 or later | `Leftmark-…-Android.apk` | Allow installing from your browser when asked |

**Browser tabs** need a small extension for Chrome, Edge, Brave and similar browsers. It comes with the app: open Settings and follow the four steps under Browser tabs.

**On a Mac**, allow Leftmark under Privacy & Security, Accessibility. macOS needs this before it will say which documents are open.

## Privacy

- Leftmark keeps **names and locations only**: web addresses and page titles, file and folder paths, app names. It never records your screen, your typing, the clipboard or the contents of a file.
- Everything is stored on your device. On computers it is encrypted with AES-256, with the key held by Windows or the macOS Keychain. On Android it sits in the app's private storage.
- There is no account, server, analytics or automatic update check.
- Private browser windows are never included. Banking and sign-in pages are ignored from the start, and you can add your own websites and folders to ignore.
- The phone link is off until you turn it on. What it sends is sealed with a key that is only in the code you scan.
- Backups are off until you turn them on, and are locked with your own password.
- You can pause it, forget a single item, or erase everything.

## Limits

- Leftmark reopens a file or page. It cannot restore your place inside it, or work you did not save.
- Tabs open in your default browser.
- On a Mac, apps that do not tell macOS which document is open cannot be followed.

## Building it yourself

You need Node.js 24. For the Android app you also need JDK 21 and the Android SDK.

```sh
npm ci
npm start                 # run on this computer
npm test                  # check the logic
npm run dist              # make the installer for this system
npx cap sync android && cd android && ./gradlew assembleRelease
```

| Folder | What is in it |
| --- | --- |
| `core` | Sessions, marks, search and the phone link, shared by every version |
| `ui` | The interface, shared by every version |
| `desktop` | The Windows and macOS app (Electron) |
| `mobile`, `android` | The Android app (Capacitor) |
| `extension` | The browser extension |

## Licence

[MIT](LICENSE). Made by [Atik Bin Masud](https://github.com/atikbinmasud).
