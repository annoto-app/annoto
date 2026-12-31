<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="" width="96">
</p>

<h1 align="center">Annoto</h1>

<p align="center">
  A local-first app that keeps up with your day: your meetings, what you left open, who is waiting
  on you, and the notes in between.
</p>

<p align="center">
  <a href="https://annoto.app">Website</a> ·
  <a href="https://github.com/annoto-app/annoto/releases/latest">Download</a> ·
  <a href="docs/README.md">Docs</a> ·
  <a href="docs/self-hosting/README.md">Self-hosting</a> ·
  <a href="https://github.com/annoto-app/annoto/discussions">Discussions</a>
</p>

<p align="center">
  <a href="https://github.com/annoto-app/annoto/actions/workflows/ci.yml"><img src="https://github.com/annoto-app/annoto/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/annoto-app/annoto/releases/latest"><img src="https://img.shields.io/github/v/release/annoto-app/annoto?label=release" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

Keeping everything organized, filed and linked can turn into a second job. Annoto takes that job
on. It shows what is on today, brings back the to-dos you left open, and lists who is waiting on a
reply. During the day it takes notes in your meetings and catches a thought from any app with one
shortcut.

It runs on your computer (macOS, Windows and Linux), works offline and needs no account. Its AI is
small open-source models, each picked for one job, and they run on your computer too.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.webp">
  <img src="docs/images/hero-light.webp" alt="Annoto's Home: who is waiting on you and projects in motion, with the launcher and a meeting summary on top">
</picture>

> **Status: alpha.** Things move and sometimes break. Keep a backup of what matters.
> See [CHANGELOG.md](CHANGELOG.md).

## What it does

- **A Home that shows where you stand.** Who is waiting on you, your next meeting, and the projects
  that are moving. The AI you already use fills it: add your Claude or ChatGPT accounts and choose
  which chat, email and task tracker each one reads. Annoto holds no model key. [More](docs/ai.md)
- **Daily notes that leave nothing behind.** One note per day with its tasks, habits and meetings.
  Today's note keeps a few overdue to-dos in sight, with how late they are; Tasks has them all, by project.
- **Meetings that take their own notes.** **Join** on a meeting in the Daily note opens the call and
  records it. You write your notes while the transcript fills in; at the end you get a summary of
  what was decided and who does what, with the key moments linked to the audio.
  [More](docs/recording.md)
- **A launcher over every app.** Press ⌘⌥A (Win+Alt+A on Windows and Linux) anywhere to see your next
  meetings and join one, find a note, or go to a day. The same field captures a thought, a link, a
  screenshot or an audio note, into the Inbox or today's note. [More](docs/launcher.md)
- **Dictation.** Hold ⌘⇧D (Ctrl+Shift+D on Windows and Linux), speak, let go: the words are typed
  at the cursor, cleaned up, with your names spelled right. Select text and say how to change it.
  On macOS and Windows it also types into other apps. [More](docs/dictation.md)
- **Objects with types.** Notes, people, projects, books: anything you give a type and properties.
  Link them with `[[`, and every object shows what links back to it. Templates fill a new object's
  title, text, properties and tags; ⌘N asks for the type and the template from the keyboard.
  [More](docs/objects.md#templates)
- **Tasks and collections.** To-dos live inside any note and gather in one list, as an agenda, a
  board or a table. Collections are saved filters over your objects.
- **Calendars.** Paste any calendar's ICS link to see your meetings in the day and the Calendar,
  and make meeting notes in one click. [More](docs/calendars.md)
- **Plain Markdown in and out.** Import a folder of notes or an Obsidian vault, with a preview
  first. [More](docs/import.md) Export one note, or everything as an Obsidian-ready folder: front
  matter, `[[links]]`, to-dos and files included. [More](docs/export.md)
- **End-to-end encrypted sync.** Run a small server of your own, and use Annoto in a browser or on
  your phone too. The server stores only ciphertext. [More](docs/sync.md)

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/daily-dark.webp">
    <img src="docs/images/daily-light.webp" alt="A Daily note: today's to-dos, to-dos carried over from earlier days, and today's meetings" width="49%">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/meeting-dark.webp">
    <img src="docs/images/meeting-light.webp" alt="A meeting being recorded: the capsule with the time and Stop, and the transcript as You and Others" width="49%">
  </picture>
</p>
<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/launcher-dark.webp">
    <img src="docs/images/launcher-light.webp" alt="The launcher over any app: the next meeting with Join, today's Daily note, and the tools to capture" width="49%">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/dictation-dark.webp">
    <img src="docs/images/dictation-light.webp" alt="Dictation: spoken text typed into a note with names spelled right, and the Listening pill" width="49%">
  </picture>
</p>

## AI that runs on your computer

Recording, summaries and dictation use small open models, each picked for its job:

- **Speech to text:** NVIDIA's Parakeet TDT 0.6B v3, run by sherpa-onnx. It understands 25
  European languages and is about 670 MB.
- **Summaries and writing:** Qwen3.5-2B, run by llama.cpp. It is about 1.3 GB and starts only while
  it writes.
- **[Search by meaning](docs/search-by-meaning.md),** when you turn it on: EmbeddingGemma 300M, by Google under its
  Gemma terms, run by llama.cpp too. It is about 350 MB and finds the note about the *offsite* when you type *retreat*.

The first two download once, in the background, and what you say or write is never sent anywhere for them.
For the Home, Annoto calls no AI service: the AI client you already use reads from it and writes to
it.

## Download

Get the installer for your system from the [latest release](https://github.com/annoto-app/annoto/releases/latest). Annoto then
updates itself: a newer version shows in the sidebar and downloads while you work, and after the restart Annoto says
what changed.

| System | Installer | Notes |
| ------ | --------- | ----- |
| macOS (Apple silicon and Intel) | `.dmg` | Meeting recording needs macOS 14.6 or later |
| Windows 10 and 11 | `.msi` or `.exe` | |
| Linux | `.AppImage`, `.deb` or `.rpm` | Only the AppImage updates itself |

The installers are not code-signed yet, so your system asks you to confirm the first time:

- **macOS:** open the app once, then go to System Settings › Privacy & Security and choose
  **Open Anyway**.
- **Windows:** in the SmartScreen window choose **More info › Run anyway**.

## Sync through your own server

Annoto works on one computer with no server. To sync your devices and open your notes in a browser
or on your phone, run the sync server: it stores only ciphertext. With Docker:

```sh
curl -fsSLO https://github.com/annoto-app/annoto/releases/latest/download/compose.yml
curl -fsSL -o .env https://github.com/annoto-app/annoto/releases/latest/download/example.env
# set ANNOTO_PASSWORD in .env, then:
docker compose up -d
```

Then give it HTTPS. [Self-hosting](docs/self-hosting/README.md) covers Docker with Caddy, Tailscale
on a computer you already have, and Fly.io in one script.

## Privacy

Your notes stay in a SQLite database on your computer. Annoto has no account and collects no
telemetry.

It goes online only for these:

- **Updates:** at launch it asks GitHub Releases whether a newer version exists.
- **Sync,** when you turn it on: to the server you run.
- **Calendars,** when you add one: to the links you paste.
- **Models:** in the background, from its first launch until they are complete, it downloads the
  speech and summary models once from Hugging Face and GitHub, so meetings and dictation work
  offline. The model for [search by meaning](docs/search-by-meaning.md) only when you turn that on.

Annoto sends your notes to no AI service: its models run on your computer, and your AI client
connects to Annoto on `127.0.0.1`. How sync
is encrypted and what each part protects: [SECURITY.md](SECURITY.md).

## Why I built it

For a long time, staying on top of things was work in itself. I had to keep everything organized,
filed and linked, and every app covered one piece: one knew my calendar, one my tasks, one my notes.
None of them made sure that something I planned three days ago, and never closed, did not quietly
slip away.

I wanted one app that helps across the whole day and follows me in a healthy, balanced way: it
shows what is on today, brings back what I left open, takes notes in my meetings, and catches a
thought from anywhere in a second. For its AI I picked the best of open source: small models, each
specialized for its job, running on my own computer.

My notes stay in a database on my computer, every feature is free, and sync goes through a server I
run that only ever sees ciphertext. I use Annoto every day. Now it is open for anyone who wants the
same.

## Develop

You need [mise](https://mise.jdx.dev) (it installs Node 26 from `mise.toml`), Rust, and the
[Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
mise install          # gets Node 26
npm ci
npm run tauri dev     # run the desktop app
```

| Task | Command |
| ---- | ------- |
| Run the desktop app | `npm run tauri dev` |
| The interface in a browser, with sample data | `npx vite`, then open `http://localhost:5173/?preview` |
| Type-check and build the frontend | `npm run build` |
| Test | `npm test` |
| Lint | `npm run lint` |
| Build installers (unsigned updates) | `npm run tauri build -- --no-sign` |

How to contribute: [CONTRIBUTING.md](CONTRIBUTING.md). Ideas and questions go to
[Discussions](https://github.com/annoto-app/annoto/discussions). How releases are cut:
[RELEASING.md](RELEASING.md).

## License

[MIT](LICENSE) © 2026 Luigi Barbato. Annoto builds on other people's work:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
