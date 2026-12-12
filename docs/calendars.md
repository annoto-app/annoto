# Calendars

Your meetings show in each Daily note's side column, with their times, who is in them, **Join**
for video calls and **Notes** for a Meeting note that opens again from the same meeting; the
Home's summary counts them. Annoto reads any calendar that has an ICS link, without the AI: open
**Settings › Calendars** and paste the link.

- **Google** — Settings → your calendar → Integrate calendar → Secret address in iCal format
- **iCloud** — Share calendar → Public calendar → copy link
- **Outlook** — Settings → Calendar → Shared calendars → Publish → ICS

**Notes** fills the Meeting note's **People** with the attendees Annoto is sure of: an email you
confirmed before or that one of your Person notes holds (its **Email**), or a full name that
matches exactly one of your Person notes. The rest wait in
the field: **Alex Morgan ?** when it is unsure, **Zoe ?** for someone with no note yet,
and on notes made earlier **+ Sam Lee** for someone known but not added. A click settles it
(**Yes**, **No**, **Someone else…**), and Annoto remembers the answer by email, inside its own
database: never in a note, never shown to the AI.

The Calendar's **Day**, **3 days** and **Week** views show your meetings hour by hour, next to the
to-dos you plan on the day ([Plan the day](plan.md)). They are read only there.

## Prep

A meeting still to come shows **Prep** when you have something from before with its people: the
next meeting of the day has it open. It lists what the last meeting with them decided (its
recording's summary and the decisions you chose), the open to-dos that name them or came out of
their meetings, and the earlier meetings and notes that link to them; a click opens each. A
Meeting note shows the same in its side column until the meeting is over, when the recording
takes its place. A meeting with no one you know, or nothing from before, shows nothing.

Prep works offline and without a model: it reads your notes and to-dos as they are, matches the
people the same way as **People** above, and gives a first name ("Send Ada the draft") only when
no other Person note shares it. Your AI can read the same with `get_meeting_prep`
([Connect an AI](ai.md)).

Annoto fetches each calendar at launch, every 15 minutes while its window is shown, and on ↻, and
keeps the meetings from 90 days back to a year ahead in its database so your day shows offline.
The links are passwords to your calendars: they never reach the database, your notes or the AI.

## How it works

The links stay in `calendars.json` in Annoto's config folder (owner-only permissions) and are
fetched over https only by the app's Rust side (`src-tauri/src/calendars.rs`). The parsing and
the Today selectors are in `src/lib/calendar/`.
