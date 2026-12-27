# Get started

Annoto is a desktop app for macOS, Windows and Linux. It needs no account, and your notes stay in
one database on your computer.

## Install

Get the installer for your system from the
[latest release](https://github.com/annoto-app/annoto/releases/latest).

| System | Installer | Notes |
| ------ | --------- | ----- |
| macOS (Apple silicon and Intel) | `.dmg` | Meeting recording needs macOS 14.6 or later |
| Windows 10 and 11 | `.msi` or `.exe` | |
| Linux | `.AppImage`, `.deb` or `.rpm` | Only the AppImage updates itself |

The installers are not code-signed yet, so your system asks you to confirm the first time:

- **macOS:** open the app once, then go to System Settings › Privacy & Security and choose
  **Open Anyway**.
- **Windows:** in the SmartScreen window choose **More info › Run anyway**.

## The first launch

An empty workspace opens a short setup. Every step can be skipped, and **Skip setup** goes
straight to the [Home](home.md).

1. **Welcome.** Choose **Start fresh**. If your notes already live on another device, choose
   **I have notes on another device**: it opens Settings › Sync (see [Sync](sync.md)).
2. **What do you keep track of?** Pick the types you want to start with:
   - Projects, with Status (Todo, Doing, Done), Area (Work, Personal) and Due date
   - People, with Role and Email
   - Meetings, with Date and People
   - Books, with Author and Rating

   Projects and People are already selected. Pages and Daily notes are always there. You can
   change all of this later in Settings › Types (see [Objects](objects.md)).
3. **Capture from anywhere.** Shows the [launcher](launcher.md) shortcut and lets you change it.
   Try a capture: it lands in your Inbox.
4. **Meetings and AI.** Both are optional. Here you see the speech model download and give
   Annoto the microphone and call-audio permissions for [meeting recording](recording.md).
   **Your AI** points to Settings › Home, where you add an account (see [Fill the Home](ai.md#fill-the-home)).
5. **You're set.** Three things to try: `[ ]` makes a to-do in any note, `[[` links another
   note, and ⌘K (Ctrl+K on Windows and Linux) finds or creates anything. **Open today's note**
   takes you to today's [Daily note](daily-and-tasks.md).

After that, Annoto opens on the Home at the first start of each day, with the tabs you left open
beside it ([Tabs](objects.md#tabs)).

## Settings

Settings, at the bottom of the sidebar, has three groups:

| Group | Sections |
| ----- | -------- |
| Annoto | General, Types, Keyboard, AI |
| Your day | Home, Calendars, Meeting recording, Dictation |
| Your data | Import, Export, Sync |

An amber dot marks a section where something still needs you. ⌘K opens a section too: type what it
holds, such as `microphone` or `shortcuts`.

The line under the logo, at the top of the sidebar, says where your notes stand: **On this computer**, or, with sync
on, when they last synced. Click it for the details ([Is it synced?](sync.md#is-it-synced)).

## The sidebar

Hide the sidebar with the button at the top left, with ⌘\ (Ctrl+\ on Windows and Linux), from ⌘K, or by dragging its
edge to the left. The same button or shortcut brings it back. While it is hidden, rest the pointer on the window's left
edge to peek at it. A red dot on the button says that a recording runs.

## What Annoto downloads

At launch, in the background, Annoto downloads two model packs once, so that meetings and
dictation work offline:

| Pack | What it does | Size |
| ---- | ------------ | ---- |
| Speech: Parakeet TDT 0.6B v3 | Transcribes meetings and dictation, in 25 languages | about 670 MB |
| Summary: Qwen3.5-2B and llama.cpp | Writes meeting summaries and cleans up dictation | about 1.3 GB |

A third, for [search by meaning](search-by-meaning.md) (about 350 MB), only comes when you turn that on.

The files come from Hugging Face and GitHub. A download that stops picks up where it left off,
and each file is checked before Annoto uses it. While a pack is still coming, or the microphone
has not been allowed yet, Settings shows a dot in the sidebar and opens on **Meeting recording**.
On Linux on ARM there is no summary engine yet, so summaries are not available there.

Besides the models, Annoto goes online only to check for updates, for [sync](sync.md) when you
turn it on, and for the [calendars](calendars.md) you add.

## Where your notes live

Everything is in one SQLite database, `annoto.db`, including images and audio. The settings that
hold secrets (the AI tokens, the calendar links, the sync settings) are separate files beside it,
readable only by you. The models go in a `models` folder.

| System | Database and settings | Models |
| ------ | --------------------- | ------ |
| macOS | `~/Library/Application Support/com.luigibarbato.annoto/` | same folder |
| Windows | `%APPDATA%\com.luigibarbato.annoto\` | same folder |
| Linux | `~/.config/com.luigibarbato.annoto/` | `~/.local/share/com.luigibarbato.annoto/` |

To back up your notes, copy `annoto.db` while Annoto is closed. Before you set up sync, Annoto
saves a copy of the database beside it (`annoto-before-sync-<date>.db`).

## Closing and quitting

Closing the window hides it: Annoto keeps running, so the launcher, dictation and the AI
connection still work. To quit, use **Quit** in the app menu (⌘Q on macOS), or **Quit** in the
tray icon on Windows and Linux. Opening Annoto again brings back the window that is already
running.

## Updates

At launch Annoto asks GitHub Releases whether a newer version exists. When one does, the bottom of the sidebar
names it. Click **Update** to download it: a ring there fills as it goes, and you can go on with your notes. **Later**
(✕) puts it off until the next time you open Annoto.

When the download ends, the same place says **Update ready**. Click **Restart** when you want: Annoto restarts in the
new version, with your notes as you left them. It never restarts by itself, and it does not restart while it is
recording a meeting.

After an update, **What's new** says what changed, in the versions you skipped too. To read it again, go to
**Settings › General** and choose **What's new**.
