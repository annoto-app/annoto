# Daily notes and tasks

Each day has its own note. With it, Annoto shows what the day holds: your meetings, your habits and the to-dos
for that day. Today's note also keeps a few overdue ones in sight.

## A note for each day

**Daily note** in the sidebar opens today. The header shows the date and the week, with
**Today** and a strip of the days around it; the [Calendar](calendars.md#in-the-calendar) in the
sidebar opens any day of the month, and shows each day's meetings and due to-dos. The week (**Week 49**) opens that week's [Weekly review](weekly-review.md).

A day you have not written in shows an empty note. Annoto saves it the first time you write, and
removes it again if you clear it and nothing links to it.

Today and the days ahead start from a template:

- **Workday**, the default: Focus (three to-dos), Notes, and End of day.
- **Weekly review**, on Mondays: Last week, This week (three to-dos), and Notes.

Change them, or add your own for given weekdays, in Settings › Types › Daily Note › Templates.
Past days start blank. In a Daily note template, `{{date}}` becomes the note's day (see
[Templates](objects.md#templates)).

## Day at a glance

The column beside the note:

- **Due**: to-dos and lines from other notes dated this day. In today's note they are at the top of the note instead.
- **Today**: your meetings from your [calendars](calendars.md), with **Join** and **Notes**, plus
  all-day events and anything dated this day.
- **Habits**: the habits for this kind of day, with your streak.

A card shows only when it has something in it. Under the note, **Referenced in this note** lists
the notes that link to this day.

In the evening, today's note says on one line how much got done: the to-dos you ticked, in any note, and
the asks you marked done on the Home. Click **Done today** to see them, one on each line. It shows from 17:00
once your last meeting is over, or from 20:00. Annoto remembers today's ticks on this computer, for today only.

## Planned for today, and Overdue

At the top of today's note are the to-dos of other notes, in two lists:

- **Planned for today**: the ones dated today, each with the note it is in.
- **Overdue**: one line with how many open to-dos have a day that went by. Click it to see three of them, each with
  what it is about and how late it is ("2 days late"). It stays open or closed as you leave it. **See all** opens
  [Tasks](#overdue).

A to-do typed in a Daily note takes that day as its date, so what you leave open tonight is overdue tomorrow.

The three are no more than one for each project, person or note. What is in progress and what is about a meeting
today come before the rest, then the latest to slip. They are chosen once a day, on each computer. When you deal with
one, no other takes its place, so the list ends.

On a row:

- **The box** ticks the to-do in the note where you wrote it. It is the same to-do, not a copy.
- **Do it today** (the sun) sets its day to today.
- **Not today** (✕) takes it off the list until tomorrow. It stays overdue.

## To-dos

Type `[ ]` at the start of a line, or choose **To-do** in the `/` menu. A to-do has three states:
click the box to go from to do, to doing, to done.

Type `!` to give it a date: **Today**, **Tomorrow**, **Next week**, a weekday, `next friday` (the one
of the week after this), `in 3 weeks`, or a date such as `Dec 3` or `3 December 2027`. The date shows as a pill: red when it is late, highlighted when it is today. A to-do has
one date: picking another with `!` replaces it. Click the pill to change it with the mouse: the same
menu opens, with a field on top where you can type a date or a rule as after `!`.

In a list too, such as **Tasks** or a [collection](objects.md#collections), click the date of an open to-do to change
it there: type a day (`fri`, `in 3 weeks`) or pick one. **Undo** puts the old one back.

Add a time after the date: `!tomorrow 9am`, `!fri at 5pm`, `!Dec 3 14:30`. A time alone, such as
`!9:30`, keeps the to-do's date. A bare number is not a time (`!Dec 3` is a date), so write `9am`,
`9:30` or `at 9`. The pill and the task lists show the time after the day. Picking another date
keeps the time; **No time** takes it off.

### Repeating to-dos

In a to-do, the `!` menu also offers **Repeat**: every day, every weekday, every week or every
month. You can type the rule too:

| Type | Repeats |
| ---- | ------- |
| `!every day`, `!daily` | every day |
| `!every 3 days`, `!every other day` | every 3 or 2 days |
| `!every week`, `!weekly` | every week, on the weekday of its date |
| `!every Monday`, `!every mon, thu` | on those weekdays |
| `!every weekday` | Monday to Friday |
| `!every 2 weeks on Tuesday` | every other Tuesday |
| `!every month on the 15th`, `!every 15th` | every month on the 15th |
| `!every 3 months` | every 3 months, on the day of its date |

A rule takes a time too: `!every Monday 9am`. Each next to-do keeps it.

The pill shows a repeat mark; hover it to read the rule. When you check the to-do, the next one
appears right below it, due on the next date, and the done one stays as a record. Done late, the
next date is the first one after today, so a missed week does not pile up. On the 29th, 30th or
31st, a shorter month uses its last day.

Changed your mind? Uncheck it, or press ⌘Z: the next one goes away again while you have not
touched it. To change the rule, click the pill or type `!` in the to-do, and pick another; to stop
it, pick **Don't repeat**, which keeps the date.

Checking the to-do in **Tasks**, in **Due** or at the top of today's note works the same way. Two devices that check
the same to-do end up with one next to-do once they sync.

To-dos can live in any note: a project, a meeting, a person. They all gather in **Tasks**.

### Reminders

The desktop app sends a notification at the time of every open to-do that has one, such as
`!tomorrow 9am`. Click the notification to open the note at that to-do. **Snooze 10 min** and
**Snooze 1 hour** remind you again later. A repeating to-do reminds you for each occurrence.

- **Done or deleted** to-dos don't remind you.
- **Annoto closed?** At the next start, one notification lists what you missed, instead of one
  for each. Click it to open **Tasks**.
- **The first time** a to-do has a time, Annoto says what will happen. **Allow notifications**
  sends one notification right away, so your computer can ask you to allow them. **Not now** (or Esc)
  asks again in a week; reminders come in the meantime.
- **Turn them off** in **Settings › General › Reminders**. The setting is for this computer only.
- **Several devices** each remind you, at the time on their own clock.
- **The Home's morning nudge** uses the same notifications: see
  [Morning nudge](home.md#morning-nudge).

No notification? Check that your system allows notifications from Annoto: on macOS in System
Settings › Notifications, on Windows in Settings › System › Notifications, on Linux in your
desktop's notification settings. On Windows, a click works while the notification is on screen,
not once it has moved to the notification center. The browser app does not send reminders.

## Tasks

**Tasks** in the sidebar shows every to-do and every task object (see below). The number beside it is how many are
for today.

The field on top adds a to-do to today's Daily note: press **N**, type it, press ↵. End with `!` and
a date, a time or a rule, as in a note: `Call Ada !friday 9am`, `Water the plants !every monday`.

It has three views:

- **Agenda**: Today, Overdue, Upcoming, No date and Done.
- **Board**: To do, Doing and Done. Carry a card to another column to change its state, or press ⌥← or ⌥→ on it.
  Esc puts it back.
- **Table**: title, the note it comes from, and the due date.

In the Agenda, a to-do you check stays in its place for a moment, so a wrong click is easy to take
back, then goes to **Done**. When nothing is due today, the top of the list says so.

Filter, sort and group them like any [collection](objects.md#collections).

### Overdue

**Overdue** groups what is late by what it is about, projects first, each with how late it is, the latest to slip on
top. Click a group's name to fold it. Annoto puts a to-do in a group by itself when it is sure:

1. the note it is written in, unless that is a Daily note;
2. the project, person or note its text names, by a link or by name (`Ask Ada for the icons`);
3. what the heading over it names, or a line ending in a colon right before the list (`Website relaunch:`);
4. the one open project with a word of its title in the to-do (`Measure the kitchen window` goes to *Kitchen renovation*).

A project or another [task object](#task-objects) that is late itself, with no late to-dos, is a row after the groups.

**Suggestions** has the ones Annoto can only guess, each with its guess. Click the guess to take it: Annoto adds
a link to that note at the end of the to-do, and **Undo** takes it back. **Confirm all** takes them all. With
[Search by meaning](search-by-meaning.md) on, Annoto also guesses for to-dos that share no word with the note.

**Without a note** has the rest, folded. **File under…**, on a row the pointer or the keyboard is on, files one under a
project or a note you pick.

To change several to-dos at once, drag across their rows in the Agenda or the Table. ⌘+click or
Ctrl+click picks one more, ⇧+click takes every row up to that one, and on a touch screen a long
press starts. A bar at the bottom then offers **Done**, **Today**, **Tomorrow** and **Date**, with
one **Undo** for the whole group. Esc or a click elsewhere lets go.

## Task objects

An object is a task when its type has a checkbox property, or a label property whose choices
include Done and Todo (or Open). It then gets the same three-state box, and it shows in Tasks and
in **Overdue** like a to-do. The Projects type from the first-launch setup works this way, so a
project with a past due date shows as overdue.

To turn a to-do into an object of its own, put the cursor in it and choose **Promote to object**
in the `/` menu, or use **Promote** on a row in **Due**, or on one for today at the top of today's note. Pick a type: Annoto creates
the object with the to-do's text as its title, carries over its state and date, and puts the
object in the note where the to-do was.

## Habits

Add habits in Settings › Types › Daily Note › *a template* › **Habits**, and turn each one on in the
templates that show it: a habit can be for every day, or only for the weekdays its template is for.

In the Daily note, each habit shows a streak (the scheduled days done in a row) and the last seven
days. Click the last dot to check the day you are looking at, or an earlier one to mark that day; click again to take
the mark off. A day that is not over yet does not
break the streak.
