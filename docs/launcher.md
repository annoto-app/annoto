# Quick-actions launcher

Press **⌘⌥A** on macOS, **Win+Alt+A** on Windows and Linux (change it in Settings › Keyboard) to
open a small panel on top of any app. It shows what is next in your calendar, finds your notes, and
captures what you are thinking.

On macOS the launcher can also open with a tap of **fn** (🌐) on its own: press fn when Settings ›
Keyboard listens. From other apps that needs Annoto allowed under Accessibility.

## When it opens

- **Up next**: the next three events of the coming seven days, from the calendars you connected.
  **Enter** does what the row says. **Join**, from ten minutes before a call, opens the call and
  records it in the meeting's note, as in the Daily note. **Notes** opens the meeting's note.
  **Open** goes to the day of the event. All-day events are not here: the Daily note has them.
- **Go to**: today's Daily note and the last three objects you changed.
- At the bottom: take a **screenshot** of an area, save the image on the **clipboard**, or record an
  **audio note**.

## When you type

The first row is what Enter does:

| You type | Enter |
|---|---|
| `today`, `tomorrow`, `next friday`, `dec 12` | Opens the Daily note of that day; the day's events are below it |
| `calendar`, `inbox`, `tasks` | Goes to that page |
| The title of a note, or the start of its words | Opens the note |
| `meetings`, or the name of an event (three letters or more) | Does what the first event's row says: joins, or opens its notes or its day |
| Anything else | Captures it. Notes that say those words in their text, and events with someone of that name, are below |
| A web address | Saves the link |

**⌘Enter** (Ctrl+Enter on Windows and Linux) always captures the words, whatever was found. **Tab**
chooses where a capture goes: the Inbox, or today's Daily note. **Esc** closes.

Screenshots and the microphone ask for Annoto's Screen Recording and Microphone permissions on first
use.

## How it works

It is a second Tauri window (`launcher.html`, `src/launcher/`) built from the same design system. On
macOS it is a non-activating panel (`tauri-nspanel`), so it takes the keyboard without pulling Annoto
forward. It never touches the database: every question and every action is an event to the main window,
whose stores do the work (`src/lib/launcher/bridge.ts`).
