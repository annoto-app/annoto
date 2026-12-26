# The Home

The Home is the page Annoto opens on. It tells you, in one screen, what your day holds, what to do,
who is waiting on you and which projects are moving. Your own notes fill part of it with no AI at all.
The AI you already use can fill the rest.

## The briefing

At the top: the date, the week number and one sentence that sums up the day. For example:

> 2 meetings (next at 14:00), 3 tasks (1 overdue), 1 promise due today and 2 people waiting on you.

It counts today's meetings from your [calendars](calendars.md) that are not over yet ("1 meeting left"
once some are), the tasks due today or overdue
from your notes (see [Daily notes and tasks](daily-and-tasks.md)), your
[promises](#promises-from-your-meetings) due today ("2 promises due (1 late)" when some are past
their day), and the people in **Waiting on you**. When one project is behind, its name follows in red, with how many of its
tasks are overdue. On a quiet day it reads "Nothing scheduled and nobody waiting."; after the day's last
meeting, "Nothing left for today and nobody waiting."

On Fridays, **Review this week** sits beside the week number, and on Mondays **Review last week**:
both open the [Weekly review](weekly-review.md).

Each part of the sentence is a link to where it is listed. The meetings open today's Daily note,
which lists them with their times. The tasks move to the first row of **Today**, the promises and the
people waiting to the first row of **Waiting on you**. The project that is behind opens that project.

## Fold what you do not need

Click a section's title (Today, Waiting on you, Waiting on others, Projects in motion) to fold it to one
line with its count, and again to open it. Each computer remembers what you folded. A link in the sentence
at the top opens the section it leads to.

## The meeting now or next

A card with the one meeting to think about: the one under way, or the next one today. It says when
("10:00 in 1 h 30 min", then "Now until 10:30") and who is in it. When meetings run back to back, the
next one takes over five minutes before it starts. After the last meeting of the day the card goes.

If someone in the meeting is in **Waiting on you** or **Waiting on others**, the card says so: "Ada is
waiting on you · you are waiting on Sam". People match by their full name.

- **Prep** opens in the card what is open between you, then the same prep as in the Daily note: what you
  decided last time, the open to-dos and the earlier notes with these people. From the keyboard, press
  ↵ on the card.
- **Notes** opens the meeting's note, and makes it if there is none.
- **Join** does what it does in the Daily note: it opens the call and, where Annoto can
  [record](recording.md), the meeting's note with the recording on.

One line under the card names the rest of the day ("Then 14:30 1:1 with Sam Lee"). Click it for today's
Daily note, which lists every meeting. The card needs a calendar, so it shows in the desktop app.

## Today

The to-dos that need you today, from any note, one line each: its box, what it is, and the note it is
in. An overdue one also shows its day in red. In order:

1. what you have in progress;
2. to-dos with a time today, by time;
3. the rest due today, with the tasks your AI sent from your task tracker;
4. overdue ones, the latest first.

The first six show; **+3 more** opens the rest in place. Rows keep their place while you work through
them, and are sorted again the next time you open the Home.

You can finish the list without leaving it:

- **The box** ticks a to-do: once for in progress, again for done. **E** goes straight to done.
- **Move to tomorrow** (the clock, or **S**) sets its day to tomorrow. **More actions** moves it to
  today, next week or a day you pick. Its time and its repeat stay.
- **Click** a to-do, or press **R**, to open its note at that line.
- **Undo** (⌘Z) takes back the last of these for 5 seconds.

The buttons show on the row the pointer or the keyboard is on.

**Add a to-do** (or **A**) at the end of the list writes one in today's Daily note. End it with `!` and a
day, a time or a repeat, as in a note: `Call Maya !tomorrow 9am`, `Water the plants !every monday`.
What you type shows as a date on the right before you press ↵, and the field stays ready for the next one.

A task from your tracker has a circle instead of a box, because it is ticked in the tracker: click it
to open it there. **Done** and **Snooze** on it only change the Home.

### The end of the day

**5 done**, beside the heading, counts the to-dos you ticked today, whatever their day, the to-dos dated
today that are done, and the asks you marked done today. Click it to see them, to untick a to-do or bring an ask back.

From 17:00, once your last meeting is over (or from 20:00 if one is still to come), Today also shows:

- **Move 3 to tomorrow**, which moves what was due today and is not done. Overdue ones keep their day, and
  **Undo** takes it all back for 5 seconds.
- **Tomorrow**, in one line: "Tomorrow: Weekly planning at 09:30 and 2 to-dos". Click it to open
  tomorrow's Daily note.

A to-do keeps no time of when it was ticked, so Annoto remembers today's ticks on this computer, for today
only. For the same reason, one dated today that you finished earlier counts too.

## Waiting on you

One row per person who is waiting for an answer from you, in a chat or an email thread. The most
urgent come first, then the ones waiting longest. Each row shows
who, what they asked, the project it belongs to and how long they have waited. Click a person to
read the thread.

On each row:

- **Reply in** Slack, Email or the tool it came from opens the thread there.
- **Done** closes it. **Undo** brings it back for 5 seconds. A closed ask stays closed while your
  AI keeps sending it, unless the thread has new activity. Thirty days after you close it, once your
  AI no longer sends it, Annoto forgets it.
- **Snooze** (the clock) hides it until 8:00 tomorrow morning, without making it a to-do. **Undo**
  brings it back for 5 seconds. It stays snoozed while your AI keeps sending it, and comes back early
  if the thread has a new message. If your AI stops sending it, the ask was answered and it goes.
- **More actions** turns it into a to-do in today's Daily note, for today, tomorrow, next week
  or a date you pick. The to-do keeps who asked, where, the quote and a link back. People and
  projects that already have a note in Annoto become links.

From the keyboard, J and K move between the meeting, to-dos, people and projects. On a person, E is Done, S snoozes
it until tomorrow, R replies, T puts the ask in today's note and N marks it
[Not relevant](#not-relevant). See [Keyboard shortcuts](keyboard.md#home).

Rows can also come from your own meetings, with no AI connected: see
[Promises from your meetings](#promises-from-your-meetings).

The other rows come from your AI. Annoto never connects to your chat, mail or task tracker itself:
your AI reads them with its own connectors and writes the rows into Annoto. Until an AI is
connected, the section says so and shows **Connect an AI**. If you do not want an AI, **Not now**
shrinks it to one line on this device; the line still links to the setup. [Connect an AI](ai.md)
explains the setup.

The line beside the heading tells you how fresh the list is ("Updated 5 min ago") and which AI
filled it. With a refresh command set, **Refresh** asks your AI to look again, and Annoto also
refreshes by itself while its window is open, at most once an hour by default. Without one, you ask your
AI yourself; when the list is a few hours old, **Refresh on its own…** opens Settings to set the command.

## Waiting on others

The other way round: what people owe you. One row per person, the longest waiting first, with what
they owe and how long you have waited. The section shows only when someone owes you something.
Rows come from what others promised in your recorded meetings ("Sam books the train", see below)
and from your AI, which lists the threads where you asked someone and have had no answer for two
days or more.

On each row, **Follow up** opens the thread in its app (or the meeting's note), **Snooze** and
**Done** work as above, and **T** (or **More actions**) makes a to-do to chase them: "Follow up
with Sam Lee: Book the train". The keys are the same as on Waiting on you.

## Promises from your meetings

When a recorded meeting's summary is written, the same model on this computer reads it once more
for what you promised someone: "You send Maya the final headcount by Thursday". Each promise
becomes a row in **Waiting on you**, under that person, next to whatever they asked you in chat or
email. What someone promised you ("Sam books the train") goes to **Waiting on others**. The row shows when it is due (red once it is late, and it moves up on the day), and its
thread says where it comes from: **Your notes**, the meeting's note, when, and the summary's own
words.

A promise is only a suggestion until you act on it, with the same keys and buttons as any ask:

- **T** (or **More actions**) makes it a to-do in today's Daily note, dated by the promise's due
  day. The to-do links the meeting's note and the person, so it shows in their backlinks.
- **R** opens the meeting's note. **Done** and **Snooze** work as above.

### In any note

For a note you wrote yourself, a Daily note or a dictation, open it and choose **Find promises** in
the note's **⋯** menu, or **Find promises in "…"** in ⌘K (type `promises`).
Annoto reads the note (of a recording, only its summary) and says
what it found; the promises go to the Home the same way. A first name the note does not explain
becomes the full name of the only Person note that has it ("Sara" is Sara Lindqvist), so the row
joins hers. Reading the note again replaces its promises.

Annoto reads only the summary or the note, never sends it anywhere, and needs no AI client: it is
the summary model you already have for [recording meetings](recording.md). Without that model there are no
promises. A first name becomes the full name of the Person linked to the meeting ("Maya" is
Maya Chen), so the row joins hers. **Summarize again** reads the meeting again: a promise you
closed stays closed, even worded a little differently, and the meeting's other open promises are
replaced by what the new summary holds.

To stop Annoto from reading meeting summaries by itself, turn off **Find promises after a
meeting** in **Settings › Home**. **Find promises** on a note still works when you choose it. The
setting is for this computer only.

### From your Daily note

Turn on **Find promises in yesterday's Daily note** in **Settings › Home** (it is off until you do),
and once a day, after Annoto has had no key or click for 5 minutes, the same model reads yesterday's
Daily note. Yesterday's, because today's is still being written, and in a finished note "tomorrow"
means today. Its promises go to the Home as if you had chosen **Find promises** on it, with no
message. It does not start while you record a meeting or dictate; when the model is busy it tries again
a few times that day, then waits for the next. Like the switch above, it is for this computer only.

## Morning nudge

Once a day, at 9:00, the desktop app sends one notification when something on the Home needs you
that day, and none when nothing does:

- an ask or a promise **due that day** ("Send the final headcount (Maya Chen)");
- someone you have **waited on for 3 days** in Waiting on others ("Follow up with Sam Lee: Book
  the train"). The same row comes back a week later if it is still open, not every day.

Click it to open the Home. **Snooze 10 min** and **Snooze 1 hour** bring it back later, with what
is still open then. A row you snoozed (S) or marked [Not relevant](#not-relevant) is left out.
If Annoto was closed at that time, the nudge joins the reminders you missed at the next start.

Change the time or turn it off in **Settings › Home**. It is a [reminder](daily-and-tasks.md#reminders):
with reminders off in Settings › General, there is no nudge either. The setting is for this computer
only, and everything is worked out on this computer from the Home's rows.

## Not relevant

When a row keeps showing something you do not care about, tell the Home once. In **More actions**
on any row of Waiting on you or Waiting on others:

- **Not relevant** (or **N** on the row) hides the row and the same person's rows about the same
  thing, from any source: a promise found again in another note, the same request sent again by
  email. Rows count as the same thing when most of their words match.
- **Mute** *name* **in** *source* hides everything from that person in that source, for example a
  colleague whose Slack messages are always just for your information. Rows from them elsewhere
  still show. Rows from your own notes do not offer it.

After the second row from the same person in the same source, the Home offers to mute them there. **No, keep
them** ends the matter for that person on this computer.

**Undo** brings it back for 5 seconds. After that, Settings › Home lists everything you hid,
newest first, each with **Show again**. A hidden row is not closed: when you show it again, it is
back as it was, if its thread is still open.

Annoto also teaches your AI: `home_get_items` lists what you hid under `muted`, and the rules ask
the AI not to send those rows again. Rows it still sends stay hidden. The list syncs with your
other devices, like the Home's rows.

## Projects in motion

Your projects that are moving: edited or mentioned in the last 14 days, with open tasks, with a
meeting coming up or just past, or with someone waiting on them. Each row shows the next task
and how late it is, how many people are waiting, and how many tasks are overdue. Click a row to
open the project.

Annoto finds your projects through a type named **Project**: the first-launch setup makes one,
**Add a Project type** on the Home makes it in one click, or you can make it yourself in
Settings › Types (see [Objects](objects.md)). With the type and no project yet, the section
offers **New project**. When the type has a
label with Work and Personal among its choices, projects are grouped by it. Your AI can add
projects from your task tracker too.

## Without an AI

The briefing, the meeting card, **Today** and **Projects in motion** work from your notes and calendars alone. **Waiting on
you** lists the promises from your recorded meetings; the people waiting in chat and email need an
AI.
