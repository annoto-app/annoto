# Weekly review

One page that reads a week back to you: the to-dos you closed, the ones that slipped, the meetings
you had and what they decided, the people you met, and the notes you made or worked on. It is the
week the Daily note and the Home number, Monday to Sunday; choose **Sunday** in **Settings › General
› Weeks start on** and it runs Sunday to Saturday, under the same number.

## Open it

- In a Daily note, click **Week 49** under the date: that note's week.
- In the **Calendar**'s Week view, **Review week**: the same seven days.
- In **⌘K** (Ctrl+K on Windows and Linux), type *weekly* or *review* and pick **Weekly review**:
  this week, or last week on a Monday.
- On the [Home](home.md), on Fridays **Review this week** and on Mondays **Review last week** sit
  beside the week number.

In the review, **←** and **→** go to the week before and after, **T** comes back to this week, and
the calendar button in the top bar jumps to the week of any day, typed (`oct 15`) or picked.

## What it shows

- **To-dos**: every to-do dated in the week, by its date or by the day of the Daily note it is in.
  - **Done**: a to-do keeps no record of when it was ticked, so this lists the done to-dos dated in
    the week. A to-do with no date is not in any week. A [repeating to-do](daily-and-tasks.md)
    ticked on several days is one row, with **×3** for three times.
  - **Overdue**: dated before today and not done. In a past week, everything not done is here.
  - **Still open**: dated today or later in the week.
  Tick a to-do here as anywhere else; its source note opens from the name on the right.
- **Meetings**: the [meetings](calendars.md#in-the-calendar) from your calendars that have begun (not a lunch
  or a class with no one else in it), then the Meeting notes dated in the week that no calendar event
  holds. A meeting with a recording shows its summary. Its title opens its note, or that day's Daily note when it has none.
- **Promises**: what you promised and what you are owed, from the [Home](home.md#promises-from-your-meetings).
  **Still yours to keep** lists your promises found by the week's end and not yet done, the soonest
  due first; **Kept** the ones you marked done or made a to-do in the week; **Owed to you** what
  others still owe you, the longest waiting first. A row opens the note the promise was found in, or
  its thread. The section shows only when the week has a promise. Annoto remembers a closed promise
  for 30 days, so **Kept** is empty for older weeks.
- **People met**: the people in those meetings that Annoto knows, from a Meeting note's People and
  the attendees it matched to a Person; **×2** when you met them twice.
- **Notes**: **New** lists the notes made in the week; **Most edited** the older notes you changed
  in it, by the number of days you changed them on, from the [version history](objects.md#version-history)
  this device keeps. Daily notes, Meeting notes and captures still in the Inbox are not counted
  here.

A section with nothing in it says so in one line. A week with nothing at all (no to-do dated, no
meeting, no note made or changed) shows **A quiet week** instead of four empty sections, with **Go to
this week** when it is another week.

The review reads only what the workspace already holds, so it stays quick on a large one: the
to-dos Annoto already lists, the week's seven calendar days, the version history's save times, and
the week's meeting notes.

The Daily note's **Weekly review** template, used on Mondays, is where you write about the week;
this page is what the week held.

## Recap

In the desktop app, **Write a recap** under the week's sentence asks the writing model for a short
paragraph about the week: what got done, what the meetings decided, which promises you kept, what is
still open or overdue.
It is written only when you click, never on its own, and **Write again** asks once more.

The writing model is the one that comes with [meeting recording](recording.md) and answers
[Ask your notes](ask.md); it runs on this computer through llama.cpp on 127.0.0.1. It reads what
this page shows (the to-dos with the notes they are in, the meetings with their summaries, the
[promises](#what-it-shows), the people's names, the notes' titles) and nothing else. Nothing
leaves the computer. Until the model is downloaded (**Settings › Meeting recording**), the page says
so; while a meeting summary is being written, the model is busy, so try again when it is done. In a
browser, the recap is not offered.

## Keep it as a note

**Keep as a note** in the top bar turns the review into a note of the **Weekly review** type, titled
**Week 49, 2026**, and opens it. The type is made the first time, with a **Date**: the week's Monday,
which also puts the note on that day in the Calendar. The note holds the week's sentence, the recap
when you wrote one, the to-dos, meetings with their summaries, people and notes as the review
showed them, then **Thoughts** for your own words. The notes, meetings and people it names are
`[[links]]`, so each of them lists the week among its backlinks.

A note is what you keep: it does not change when the week does. Once a week has its note, the
button reads **Open its note** and opens it as you left it; delete the note to keep the week again.

Why a type and not a template: a Weekly review is a thing of its own, like a Meeting. A type groups
the weeks in the sidebar, gives each one the date that ties it to its week, and lets
[collections](objects.md) list them.

## How it works

- The week, its to-dos and notes: `src/lib/review/week.ts`. Meetings and people:
  `src/lib/review/meetings.ts`.
- The save times: `savedBetween` in `src/lib/db/VersionRepo.ts`.
- The page: `src/components/review/` (`useWeekReview.ts` gathers, `WeekReviewView.tsx` and
  `WeekSections.tsx` show).
- The note: `src/lib/review/note.ts` (its body, the type, one per week); the button in
  `KeepWeekNote.tsx`.
- The recap: `src/lib/review/recap.ts` turns the page into what the model reads, and
  `useWeekRecap.ts` asks through Ask your notes' `notes_ask` (`src-tauri/src/listen/ask.rs`), with the
  recap as the question.
