# Changelog

All notable changes to Annoto are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning follows
[SemVer](https://semver.org). See [RELEASING.md](RELEASING.md) for the process.

## [Unreleased]

## [0.11.0] — 2027-01-02

**What's new at a glance.** **Callouts**: a box for the one thing on a page that should not be missed, such as a deadline
or a question still open. And **links in a note now open with a click**.

**Nothing to do to update.** Nothing changed in how notes sync, so devices still on 0.10.0 keep syncing: they show a
callout as a quote and keep its kind. The browser and the phone run the version your sync server serves, so update the
server image to have this version there too ([Upgrades](docs/self-hosting/upgrading.md)).

### Added

- **Callouts**: a box for what should not be missed on a page, in three kinds. **Note** for an aside, **Attention** for a
  deadline or a risk, **To confirm** for what nobody has checked yet. Type `/callout`, or the kind (`/attention`); a
  click on the box's icon changes it. Obsidian and GitHub callouts (`> [!warning]`) come in and go out as callouts, and
  an AI connected to Annoto can write them.
- **Phone numbers call** with a tap, on a phone, when they have their country code.

### Fixed

- **Links in a note open** with a click. Before, a click only put the caret there.
- **"14 €" stays on one line**: an amount and its unit, or a phone number, no longer break at the end of a line.

## [0.10.0] — 2026-12-31

**What's new at a glance.** **Pages are easier to read.** Tables have columns as wide as their words, with no box around
them, and on a phone each row becomes an entry. Headings, lists and links have an even rhythm. And in the sidebar, pages
read as part of their type.

**Nothing to do to update.** Nothing changed in how notes are saved or synced, so devices still on 0.9.0 keep syncing.
The browser and the phone run the version your sync server serves, so update the server image to have this version
there too ([Upgrades](docs/self-hosting/upgrading.md)).

### Changed

- **Tables are easier to read.** Rows are divided by thin lines with no box around them, each column is as wide as its
  words need until you drag it, amounts line up on the right, and a table that starts with times reads as a timetable.
- **Tables fit a phone.** In a narrow place each row becomes an entry, with the name of the column before each value.
- **Headings stand closer to their own text** and farther from the section before, and links have a lighter underline.
- **Lists breathe.** Items stand a little apart, and a list inside another keeps the same distance above and below.
- **Pages are easier to tell apart in the sidebar.** A line in the type's color runs from the type's icon down its
  pages, thicker beside the open one, and each title starts under the name of its type.

### Fixed

- **Selected table cells keep their words visible.** The selection color covered them.
- **Words in a narrow table column no longer break in the middle.**
- **The box of a to-do sits on the line of its text.** It was a little too high.
- **A page in the sidebar takes the type's color under the pointer.** It stayed grey.

## [0.9.0] — 2026-12-28

**What's new at a glance.** **Annoto on a phone works like an app of its own**: places and search at the bottom, pages
that slide, writing tools on the keyboard, an icon on the home screen, and it opens without a connection. And **sync
stops when the server goes back to an older copy** of your notes, in place of missing changes in silence.

**To update.** The desktop app needs nothing: notes are saved and synced as before, so devices still on 0.8.0 keep
syncing. **If you run a sync server, update it too**: the browser and the phone run the version it serves, and it now
keeps a browser signed in ([Upgrades](docs/self-hosting/upgrading.md)).

### Added

- **Annoto on a phone works like an app of its own.** Opened from your sync server, it has Home, Today, Tasks, Browse
  and Search at the bottom, a button to add anything, and large titles. Pages slide over one another and Back takes you
  where you were. Menus come up from the bottom, and you pull them down to close them. Search takes the whole screen.
- **Writing on a phone.** The tools lie on the keyboard: to-do, list, heading, bold, link and undo, and + opens every
  block. The line you write on stays in view.
- **Annoto on your home screen.** Add it from your phone's browser: it has an icon, opens full screen, and opens
  without a connection. [How](docs/sync.md#on-your-phone)

### Changed

- **A browser signs in to your server once.** It asks for the server password again after **Lock this browser**, or
  when you change the password on the server. Update the server to get this.

### Fixed

- **Sync stops when the server goes back to an older copy of your notes**, such as an old backup put back, and says so.
  Before, it went on as if nothing had happened, and devices could miss changes. Your notes stay on the device
  ([Put a backup back](docs/self-hosting/upgrading.md#put-a-backup-back)).
- **On a touch screen, a button no longer stays lit** after your finger leaves it.
- **Cancel always stops an import's reading**, also when you press it just as the folder has been read.

## [0.8.0] — 2026-12-28

**What's new at a glance.** **Meetings stay in the language you speak**, transcript and summary, and a recording shows
its real waveform. **The Home is lighter**, with Overdue back on it. **The Calendar has its colored chips again.**
**Related** lists only notes on the same subject. And **Ask your notes is gone**: it was wrong too often.

**Nothing to do to update.** Nothing changed in how notes are saved or synced, so devices still on 0.7.0 keep syncing.
The browser and the phone run the version your sync server serves, so update the server image to have this version
there too ([Upgrades](docs/self-hosting/upgrading.md)).

### Added

- **Overdue is on the Home**: three late to-dos at a time, with how late each one is. **See all** opens Tasks.

### Changed

- **The Home is lighter**: each list shows its first few rows, and **+3 more** opens the rest.
- **The Home shows where a request came from with an icon** again, in place of a word.
- **The sidebar has the type's icon on the type only**, not on each of its pages. A page takes the type's color when
  it is open and when the pointer is on it.
- **The Calendar has its colored chips back**, each with a dot: meetings and Daily notes in the color of their type,
  other events in the color of their calendar. In the month, the to-dos of a day are one line.
- **Not every event is a meeting**: a meeting has other people, a video call or a Meeting note. A lunch or a class is
  an event: a click opens its day, and the Weekly review leaves it out.
- **Inbox and Tasks have the same layout**: title, count, field and list are in the same place in both.
- **Planned for today, Overdue and Done today in the Daily note** share one row: the to-do first, then where it is
  from. **Done today** is a list to open, one line for each.
- **An update is one button in the sidebar**: it shows the download as it goes, then restarts Annoto when you click it.
- **One card for a meeting's recording.** The player, the waveform and the transcript are now one card, with the
  times in a column of their own. What you have heard stands out from what is still to hear, and the time shows where
  you are in the recording.

### Removed

- **+ Capture** at the top of the Inbox: the field below it and **N** do the same.
- **Ask your notes**, and asking by voice in ⌘K. About one answer in eight was wrong, and it could make one up when your
  notes held none: not good enough to rely on. ⌘K still finds notes by their words and by meaning.

### Fixed

- **A meeting's transcript stays in the language you speak.** Short lines of an Italian meeting, or of any other
  language than English, came out as English words. Annoto now reads them together with what was said just before.
- **The summary is in the meeting's language**, even when a part of the transcript came out in another one.
- **The waveform of a recording is back**, and shows the real sound: talk and pauses, not a flat line. Earlier
  recordings up to an hour long have it too.
- **Related lists notes on the same subject**, and nothing when there are none. Before, about half of the notes it
  listed only shared a common word or the text of a template. With Search by meaning on, Annoto reads your notes once
  more after this update.

## [0.7.0] — 2026-12-27

**What's new at a glance.** **Change things where you read them**: drag a block to move it, write in the cells of a
table, click a to-do's date. **Many to-dos at once**: select them, then finish or move them together. **A meeting
recording is read as it plays**, with who speaks and the turn you hear. **The sidebar** shows the type of each page, and
hides when you want the room. **Overdue** is one line in today's note. And **each AI account can have a role**, such as
Work or Personal, which the Home groups people by.

**Nothing to do to update.** Nothing changed in how notes are saved or synced, so devices still on 0.6.0 keep syncing.
The browser and the phone run the version your sync server serves, so update the server image to have this version
there too ([Upgrades](docs/self-hosting/upgrading.md)).

### Added

- **Drag a block by the six dots in the margin** to move it, a list item or a to-do with all that is under it. ⌘Z
  undoes the move ([Move a block](docs/objects.md#move-a-block)).
- **Select many to-dos at once.** Drag across rows, or hold Cmd or Ctrl (or Shift) and click, then mark them done or
  move their date from a floating bar. One Undo takes it all back.
- **Click an open to-do's date in a list to change it where you read it**, in words or from the month, with Undo.
- **Write in the cells of a table.** Arrows move between the cells, Enter or typing edits one, Tab saves and goes right,
  Esc cancels. The header stays in view as you scroll ([Collections](docs/objects.md#collections)).
- **A meeting recording is read as it plays.** The waveform shows who speaks, the turn you hear is lit and followed in
  the transcript, and each turn's time plays from there.
- **File the Inbox one capture after the other**, from a picker beside the row, with Undo for the last one
  ([Inbox](docs/objects.md#inbox)).
- **A role for each AI account**, in Settings › Home: Work, Personal, or any word you type. When your accounts have
  different roles, the Home puts the people in Waiting on you and Waiting on others under them, and a task tracker's
  projects under its account's role. With one account the two lists stay as they were
  ([Work, Personal and other roles](docs/home.md#work-personal-and-other-roles)).
- **Version history has a timeline.** Drag along it to go through a note's versions. Each notch is as tall as what
  changed; the full list is under All versions.
- **Hide the sidebar** with the button at the top, by dragging its edge shut, with ⌘\ or from ⌘K. Rest the pointer on
  the window's left edge to peek at it ([The sidebar](docs/getting-started.md#the-sidebar)).
- **The title stays in sight.** It moves into the top bar as you scroll past it, and a click there goes back to the top.
- **A map of the note.** Where the window is too narrow for the outline, thin lines at the right edge stand for the
  note's blocks, longer ones for its headings: point at one to read where it leads, click to go there.
- **A ring says how far an object is.** An object in progress, such as a project in Doing, shows how many of its to-dos
  are done: at its title, in the top bar and in the sidebar.
- **Mark a habit done on a past day**, from its dot.

### Changed

- **Overdue** in today's note is one line in a box of its own, so it takes less room and is not mistaken for what you
  planned or wrote for the day. It names the three to-dos chosen for today; click it to open them, with how late each is.
- **Pages are easier to spot in the sidebar.** Each one shows the icon of its type, in the type's color, and the one you
  have open takes that color too, in the sidebar and in its tab.
- **Gallery cards show what is inside**: the open to-dos, the first lines, a meeting's time or a person's initials.
- **Add tags one after the other.** The field stays open: Enter or a comma adds a tag, Backspace pressed twice takes
  the last one off, and a pasted "a, b, c" adds three.
- **Close several tabs without moving the mouse.** The next tab takes the place of the closed one until the pointer
  leaves the tabs. The strip fades at an edge that hides more of them.
- **Menus work like the system's.** One row is lit at a time, typing jumps to a row, and you can press ⋯, slide and
  release. The `/` menu keeps its submenu open while you move towards it.
- **The selection bar changes shape.** From formatting to a link or a rewrite, the bar grows into the next one in place.
- **Softer corners.** Buttons, cards, menus and dialogs have a rounder, continuous curve, where the system can draw it.

### Fixed

- **Undo leaves a moved to-do alone.** Undoing a repeating to-do no longer deletes its next one when you changed that
  one's day or time.
- **A Claude account on the Home no longer says that none of its sources can be reached** when they are connected. Claude
  Code lists an account's connectors only once they have answered, and Annoto now waits for that.
- **Embed object** and **Link preview**: type right away. The field in the new card now has the caret; before, what you
  typed went into the note and replaced the card.
- Enter works again in a note you just emptied with select all and Delete.
- **No stray bullets in the sidebar.** Small dots no longer show beside the objects.

## [0.6.0] — 2026-12-27

**What's new at a glance.** **Overdue is a list you can deal with**: three to-dos in today's note, each with how late it
is, and all of them by project, person or note in Tasks. **Search by meaning** finds the note that says it in other words
or in another language, on your computer, once you turn it on. **The Home is calmer**, and you choose in Settings which
Claude and ChatGPT accounts fill it. **An object is one page**, with its properties under the title. **A line under the
logo** says whether your notes are synced. And from the next update on, Annoto downloads it while you work and restarts
only when you ask.

**Nothing to do to update.** Nothing changed in how notes are saved or synced, so devices still on 0.5.2 keep syncing.
The browser and the phone run the version your sync server serves, so update the server image to have this version
there too ([Upgrades](docs/self-hosting/upgrading.md)).

### Added

- **Search by meaning**, off until you turn it on in Settings › AI: find the notes that say it in other words, or in
  another language. *retreat* finds the note about the *offsite*, *broken boiler* the one that says *la caldaia perde
  acqua*. ⌘K lists them under **By meaning**, each with the line that says it; Ask your notes and Related read them too.
  A small model (350 MB) does it on your computer, reading your notes while you are not typing; nothing leaves it, and
  nothing syncs ([Search by meaning](docs/search-by-meaning.md)).
- An AI you connected finds notes the same way with `search`, which says how each was found
  ([Connect an AI](docs/ai.md#search-by-meaning)).
- **Tasks suggests which note an overdue to-do belongs to**, from the notes' titles and, when Search by meaning is on,
  from what they say. One click files it, with Undo; **File under…** files any other by hand
  ([Overdue](docs/daily-and-tasks.md#overdue)).
- **Accounts for the Home**, in Settings › Home. Add your Claude and ChatGPT accounts, as many as you have, by signing in
  in the browser, and choose with a switch what each one reads: Slack, Gmail, a task tracker or anything else connected to
  it. No command to write and no token to copy. An account you already use is found by itself, and the refresh command you
  had set keeps working ([Fill the Home](docs/ai.md#fill-the-home)).
- **The Home says whose account its rows come from**, and when each source was last read. When one source stops coming in,
  the line names it: before, one fresh source hid the others' age.
- **How your notes stand, under the logo**: *On this computer*, *Synced · 2 min ago*, *Offline · changes saved here*,
  *Can't reach the server*, in place of a fixed "Local workspace" and of the line at the bottom of the sidebar. A
  click shows the server, this device, the last sync and what waits, with **Sync now**
  ([Is it synced?](docs/sync.md#is-it-synced)).
- **Pause sync**, from the same place, until you resume it or Annoto opens again.
- **An update downloads while you work.** Click **Update to** in the sidebar: a thin line under the logo fills as it
  downloads. Click **Restart to update** when it suits you: the logo grows to fill the window, and Annoto comes back
  in the new version ([Updates](docs/getting-started.md#updates)).
- **What's new** after an update: what changed in this version, and in the ones you skipped. Settings › General
  has it too.

### Changed

- **Overdue is short in today's note.** It used to list all that was late, which grew every night and buried the day.
  Now it is three to-dos, no more than one for each project, person or note, each with how late it is, then how many
  there are in all and **See all** for the rest. When you deal with one, no other takes its place
  ([Planned for today, and Overdue](docs/daily-and-tasks.md#planned-for-today-and-overdue)).
- **Today's note has the to-dos of other notes at its top**, under *Planned for today*, not in the column beside it.
- **Tasks groups what is overdue by project, person or note**, each with how late it is. The number beside Tasks is how
  many are for today, not all that is open.
- **An object is one page.** The Content, Properties and Backlinks tabs are gone: the first already showed what the
  other two held. The properties and the tags are now a sheet under the title, each name over its value, so the text
  starts higher. The link sign at the top right counts the objects that link here, and a click goes down to them.
- **A simpler Home**: the meeting now or next, who is waiting on you, who you wait on, and your projects. The Today list
  and the sentence at the top are gone, since today's to-dos are in the Daily note and in Tasks. Each row says in words
  where it comes from and when it is due; its buttons show when you point at it.
- **Settings › Types is easier to read and to use.** Each type has its own page, and everything on it saves as you
  change it. Rename a type or a property where it stands, pick its color and icon from one small panel, drag
  properties and choices into order, and take back a removed property, template or habit with **Undo**.
- **Templates show as small sheets**, so you can see what each one holds. A template opens as a page laid out like the
  object it makes, with its habits under it for the Daily note.
- **All of Settings has one calmer look**: rows on cards, plain headings and fewer explanations.
- **Settings › AI is only about your notes**: connecting an AI app to them, and what it changed there.
- Sync tries again as soon as the network is back, in place of waiting up to ten minutes.
- Settings › Sync says why a sync failed in plain words, and tells no network from a server that doesn't answer.

### Fixed

- Today's meetings no longer go missing for a moment while a calendar is being refreshed.
- An update no longer restarts Annoto while you write, as it did when the download ended: it waits for **Restart to
  update** in the sidebar.
- **Esc closes a dialog at every step.** It did nothing after a step in which the button you had clicked went away.
- **The outline marks the right heading.** A click on a heading could mark one further down when sections were short,
  and the mark ran back and through every section on its way. It also marked headings hidden in a folded section.

## [0.5.2] — 2026-12-27

**Annoto opens at once, on a large workspace too.** The desktop window used to wait until search had read every note:
seconds on a large workspace, and behind a locked screen it could stop at "Opening your notes…". Now the window opens
first, and search catches up behind it.

**Nothing to do to update.** Nothing changed in how notes are saved or synced, so devices still on 0.5.1 keep syncing.
At the first start after the update, search reads your notes once more in the background, for a few seconds on a large
workspace, while you work. The browser and the phone run the version your sync server serves, so update the server
image to have this version there too ([Upgrades](docs/self-hosting/upgrading.md)).

### Fixed

- **Annoto opens at once on a large workspace.** The desktop app read every note into its search index before it showed
  the window: about 5 seconds on 5,000 notes and 20 on 20,000, and with the screen locked a large workspace never
  finished opening. Now the window opens first, in under a second, and search reads only what changed, in the
  background. A start that is cut short goes on where it stopped, and a damaged search index is made anew.

### Changed

- **The Calendar has its soft look back.** Meetings, dated objects and to-dos are all the same filled chip, in their
  color, as before 0.5.1: no more outlines and black text. A to-do's box stands where the dot does.

### Removed

- **A type no longer has a page of its own.** Click a type in the sidebar to fold its list, as before 0.5.0;
  **Show all** lists the rest right there. For all your books in one table, make a
  [collection](docs/objects.md#collections).

## [0.5.1] — 2026-12-27

**Two fixes for lost work come first.** When a connected AI rewrote a page, what you had typed there in the last few
minutes could be gone; now the page as it was always goes to its Version history first. And when you filed two Inbox
captures quickly, the first could stay unfiled; now each one is filed at once.

**What's new at a glance.** Check what an AI does and take it back: **Settings › AI** lists what your AI changed in your
notes, each with **Undo**, **Ask your notes** shows the lines behind its answer, and **Rewrite** shows what it changed.
The **Calendar** has your **meetings** and your **due to-dos**, to tick right there, and **weeks start on Monday**, or on
Sunday if you choose it in Settings › General. And things move where they go: rows slide to their new place, a board's
card lifts and follows your hand, and **an image opens** as large as the window allows.

**Nothing to do to update.** Nothing changed in how notes are saved or synced, so devices still on 0.5.0 keep syncing.
The browser and the phone run the version your sync server serves, so update the server image to have this version
there too ([Upgrades](docs/self-hosting/upgrading.md)).

### Added

- **Changes by your AI** in Settings › AI: what a connected AI wrote in your notes in the last 30 days, each with
  **Undo**, which keeps what you typed since. When it changes the page you are looking at, a note says so, with Undo
  ([Connect an AI](docs/ai.md#changes-by-your-ai)).
- **Ask your notes shows the lines behind its answer**: under each note, the words that say it, so you can check at a
  glance; a note opens at that line. It says when your notes only come close. Annoto finds the lines itself, so they
  are there with the smaller writing model too, whose answers named no note
  ([Ask your notes](docs/ask.md#check-the-answer)).
- **Rewrite shows what it changed**: the new words in green and the ones that went struck through, in the text, with a
  bar that names any number or name left out or added ("Left out 250 mg"). Keep it, undo it, or write on. The same
  after an edit by voice ([Rewrite](docs/rewrite.md#see-what-changed)).
- **Your meetings in the Calendar**, in the month, the week and the 3 days: by time, in their calendar's color.
  Click one for its Meeting note, or to make it ([Calendars](docs/calendars.md#in-the-calendar)).
- **Due to-dos in the Calendar**, on their day, to tick right there, with Undo.
- **+3 more** on a crowded day of the month opens that day.
- **Weeks start on Monday or Sunday**, your choice in Settings › General: one setting for the Calendar, the
  date picker and the Weekly review ([Weekly review](docs/weekly-review.md)).
- **Open an image** from a note: rest on it and press the button in its corner, or double-click it. It grows
  out of its place to as large as the window allows; the arrows go through the note's images, a click shows a
  large one at its actual size, and Esc puts it back ([Images](docs/objects.md#images)).
- **Move a board's card from the keyboard**: ⌥← and ⌥→ take it to the column before or after
  ([Tasks](docs/daily-and-tasks.md#tasks)).

### Changed

- After a rewrite the caret is after the new text, no longer selecting it all, so the next key you press doesn't
  replace it.
- Version history shows neighbouring changes in a line as one, old words then new, in place of word by word.
- **Weeks start on Monday** in the Calendar and the date picker too, as the week numbers and the Weekly review
  always did; choose Sunday in Settings › General to have it back.
- The Calendar's month draws only the weeks it needs, not always six, and fills the window.
- **A Daily note is a quiet dot** by the day's number in the Calendar, not a red chip on every day you wrote.
- **Things go where they go, in sight.** Rows slide to their new place when one is filed, added, sorted or
  brought back, on the Home, in the Inbox, in Tasks, in tables and in the Trash; counts roll to their new number;
  the days go by under the one you are on; the mark of a tab or a switch slides to your choice. Short, never in
  the way, and still when the computer asks for less motion.
- **Carry a card across a board**: it lifts and follows the pointer, its old place stays marked, and it settles
  where you let go. Esc puts it back.
- **Toasts** keep their place when only the words change, close up when one leaves, and swipe away.
- Buttons give a little when pressed, a checkbox draws its tick, and changing theme is one short fade.

### Fixed

- **An AI that rewrites a page no longer loses what you had just typed there.** The page as it was always goes to its
  Version history first; before, text from the last few minutes could be gone.
- The Inbox files at once: it used to wait for the row to fade first, and a second capture filed within that
  moment left the first one unfiled.
- **⌘J right after selecting text** could leave the caret in the note, and the ↵ meant for Rewrite then replaced the
  selected text with an empty line.
- **Cancel** in Settings › Import, pressed just as the reading ended, now cancels.
- Two changes an AI makes at the same moment to one note, such as ticking two to-dos, are both kept.
- With the focus on a to-do's box, the page's single keys work (**N** in Tasks, ← and → in the Weekly review);
  before, they did nothing there.

## [0.5.0] — 2026-12-27

**What's new at a glance.** The Home is a page to act on: **Today** lists the to-dos that need you, to
tick, move or add in place; one card shows the **meeting now or next**, with Join, Notes and Prep; the
**end of the day** says what got done and moves the rest to tomorrow; and it adapts, with sections that
fold. **⌘K goes anywhere**: pages, days, tags, collections, settings. **Tabs survive a restart**, each type
has **a page of its own** and the sidebar stays short. Properties have **pickers** that read dates in words,
and resting on **a link shows what it leads to**. You can **add a to-do on the Tasks page**, **drop images,
audio and links on the Inbox**, and **undo a deleted tag**. Settings come in three groups. And small
things: a shortcut on each row of the / menu, a tick on Copy, a quiet line on what got done at the end of the day.

**Nothing to do to update.** Nothing changed in how notes are saved or synced, so devices still on 0.4.0
keep syncing. The browser and the phone run the version your sync server serves, so update the server
image to have this version there too ([Upgrades](docs/self-hosting/upgrading.md)).

### Added

- **⌘K goes anywhere**: type a page (`calendar`, `inbox`, `settings`), a day (`tomorrow`, `dec 12`), a
  tag, a collection, or what a Settings section holds (`microphone`) and press ↵. `new book Dune` makes
  a Book with that title, and `dark` or `light` switches the theme ([Search](docs/objects.md#search)).
- **Your tabs come back after a restart**, on this device. The first start of a day is on the Home, with
  the tabs beside it ([Tabs](docs/objects.md#tabs)).
- **⌘⇧T** reopens the tab you closed last, where it was, with its history.
- **Drag a tab** to move it (⌥← and ⌥→ from the keyboard), middle-click to close it, right-click to close
  the others or the ones to its right. ← and → go along the tabs.
- **A page for each type**: click **Books** in the sidebar, or **Book** at the top of a book, for all of
  them in one table. Find one by its title, sort by a column, make a new one, or save the list as a
  collection ([A type's page](docs/objects.md#a-types-page)).
- **Click a column's title to sort** a table, in collections too. Objects without a value come last.
- **Dates in words, in more places**: `next friday`, `in 3 weeks`, `next month`, `3 December 2027` after
  `!` in a to-do, and in a date property too ([To-dos](docs/daily-and-tasks.md#to-dos)).
- Add a label's missing choice, or the missing person, project or book, right where you pick one
  ([Changing a property](docs/objects.md#changing-a-property)).
- **Rest on a link to see what it leads to**: a card with the object's type, title, first properties and how
  its text starts ([Links](docs/objects.md#links)).
- **⌘-click or middle-click any link to an object** to open it in a new tab.
- **Today** on the Home: the to-dos that need you today, one line each, to tick, move to tomorrow or
  open without leaving the page. What is in progress comes first, then by time; overdue ones come last,
  with their day in red. **Add a to-do** (or **A**) writes one in today's Daily note, with its day after a
  `!`, as in a note. The tasks your AI sends from your task tracker are listed too: until now the
  sentence at the top counted them and nothing showed them ([The Home](docs/home.md#today)).
- **The meeting now or next** on the Home: one card with when it is, who is in it, and **Join**, **Notes** and
  **Prep** in place. It says when someone in the meeting is waiting on you, or you on them, and lists
  what for in Prep. The rest of the day is one line below
  ([The Home](docs/home.md#the-meeting-now-or-next)).
- **The end of the day** on the Home: **5 done** counts and lists the to-dos and asks done today, and from 17:00,
  after your last meeting, **Move 3 to tomorrow** moves what is left in one click, with Undo, and one line
  says what tomorrow holds ([The Home](docs/home.md#the-end-of-the-day)).
- **Fold a section of the Home**: click its title to keep only the title and the count. Each computer
  remembers ([The Home](docs/home.md#fold-what-you-do-not-need)).
- After you mark two rows from the same person in the same source **Not relevant**, the Home offers to mute
  them there, once ([The Home](docs/home.md#not-relevant)).
- **Add a to-do on the Tasks page**: press **N**, type it and press ↵; it goes in today's Daily note. A
  date, a time or a rule after `!` works as in a note: `Call Ada !friday 9am`
  ([Tasks](docs/daily-and-tasks.md#tasks)).
- **Nothing left for today**: the Tasks agenda says when nothing is overdue or due today.
- The shortcut sheet (⌘/) lists the Calendar's and Tasks' keys.
- **A new collection asks what goes in it**: type its name, then pick the types, your to-dos or every
  object, and watch the list fill up ([Collections](docs/objects.md#collections)).
- **A quiet word at the day's end** in today's Daily note: from the evening on, one line under the note says
  what got done, in any note ([Day at a glance](docs/daily-and-tasks.md#day-at-a-glance)).
- **Drop it on Inbox**: an image, an audio file or a web link dropped on **Inbox** in the sidebar, or on
  the page, is captured there ([Inbox](docs/objects.md#inbox)).
- **Undo for a deleted tag**: a toast says how many objects had it, and **Undo** puts it back on all of
  them, with its color, and in the templates that add it ([Tags](docs/objects.md#tags)).

### Changed

- **Search puts titles first**: a note named by what you typed comes before one that only mentions it,
  and under a note found by its text, the matching words show in bold. Meetings show their date.
- With nothing typed, ⌘K leaves out the note you are on, so ⌘K ↵ goes back to the one before.
- **Back, Forward and switching tabs return to the line you were reading**, not to the top of the note.
- With many tabs, they shrink before the strip scrolls, the open one is always in sight and **+** stays
  where it is. Hovering a tab shows its whole title and its key. A collection's tab wears its own icon.
- **The sidebar stays short**: it lists the 8 newest objects of each type, with **Show all** under them.
  A type's name now opens its page; the arrow beside it folds the list (← and → from the keyboard).
- Meetings in the sidebar show their day, and the Daily note's icon shows today's date. The Daily note
  and the tags look selected when they are open.
- **Properties have pickers of their own** in place of the system's: a label shows its choices as chips, a
  date a field that reads words over a small month, and an object the last changed ones of its type. The
  note no longer jumps when one opens.
- The Weekly review jumps to a week with the same date picker.
- On the Home, **E**, **S**, **R**, **T** and ⌘Z also work on to-dos
  ([Keyboard shortcuts](docs/keyboard.md#home)).
- The sentence at the top of the Home counts the meetings that are left, not the ones already over.
- **Connect an AI** no longer stays beside Waiting on you once your AI fills the list. **Refresh** shows when
  Annoto can ask your AI itself; otherwise an old list offers **Refresh on its own…**.
- A to-do you check in Tasks or in a Daily note's **Overdue** and **Due** stays in its place for a moment
  while a line runs through it, then goes: time to see it done, and to click again after a mistake.
- **+** beside a collection's views is a menu of the six kinds; before, each click added the next kind in
  a fixed order. A collection can hold two views of a kind.
- Captures still in the Inbox stay out of collections until you file them, unless a filter asks about the
  Inbox.
- Tasks counts what is still to do, as its row in the sidebar does, and an empty Tasks says how to add one.
- **Settings in three groups**, with an icon for each section: Annoto, Your day, Your data. In a narrow
  window the sections are one row above the page, so the page itself starts right there
  ([Settings](docs/getting-started.md#settings)).
- **A link in the Inbox reads as one**: its site first, a link icon, and a click opens it in your
  browser. Its page holds it as a link too.
- The Inbox's field shows the key that reaches it (N) instead of saying it works from anywhere, and the
  key hints there follow what you set in Settings › Keyboard.
- **The reminders question keeps out of the way**: it sits in the bottom right corner, and **Not now** or
  Esc puts it off for a week. Reminders come in the meantime
  ([Reminders](docs/daily-and-tasks.md#reminders)).
- A start that takes a moment says "Opening your notes…", and one that fails says why on a page of its
  own, with **Try again**. Before, both were a line of plain text in the corner.
- **The / menu teaches its shortcuts**: each row ends with what makes that block without the menu (`##`,
  `[ ]`, `>`). When nothing matches, it says "No block matches" instead of closing in silence
  ([Keyboard shortcuts](docs/keyboard.md#writing)).
- **Copy says so on the button**: the icon turns into a tick for a moment, in Settings › AI, Version
  history, dictation and the recovery key.
- **The outline follows you**: one marker slides to the section on screen, and a long outline scrolls to
  keep it in sight.

### Fixed

- A new object created with its title already typed opens with the cursor in its text, ready to write;
  before, nothing had the focus.
- Properties can be changed from the keyboard: Tab did not reach them.
- Esc in a text or number property shows the value there was; it went on showing what was typed, though
  that was not saved.
- Picking an object finds it however many others share its words. The list stopped at ten titles of any
  type.
- The checkbox of a long title sits on its first line, and the Weekly review's promises leave a space
  before their age.
- A to-do whose day an AI changes again and again no longer gains a space before its date each time, and
  a date in the middle of the line stays there.
- **Tasks** can no longer be deleted or renamed from its **⋯** menu. Deleting it left the sidebar's row
  opening "Collection not found" until the next start.
- A file or a link let go outside a note no longer opens in place of Annoto.
- The desktop window no longer keeps drags for itself, so what can be dragged in Annoto (a board's cards,
  favorites, the calendar's items, a file into a note) gets them there as in the browser.
- A tag's page that is gone (deleted in another tab, or reached with Back) says "Tag not found" instead of
  showing an empty pane.
- A tag's list lines up with its title, and dates in a table stay on one line in a narrow window.
- After `/` and letters no block matches, ↵ did nothing. It starts a new line again.

## [0.4.0] — 2026-12-06

**What's new at a glance.** The Home follows your promises: it finds what you promised in your
meetings and notes, lists what people owe you under **Waiting on others**, learns from what you mark
**Not relevant**, and can send one nudge in the morning. A meeting still to come shows its **Prep**,
the **Weekly review** reads your week back, **Related** lists the notes most like the one you are
reading, and ⌘K takes a question **by voice**. Across the app, a consistency pass: one design scale,
shared buttons, fields and menus, the same dialogs, popovers and empty states everywhere, one row for
every object in a list, and cleaner unlinked mentions.

**Nothing to do to update.** Devices still on 0.3.0 keep syncing; what you mark Not relevant reaches them
once they are updated. The browser and the phone run the version your sync server serves, so update
the server image to have this version there too ([Upgrades](docs/self-hosting/upgrading.md)).

### Added

- **Promises from your Daily note**, if you turn it on in Settings › Home: once a day, when Annoto
  is idle, the writing model on this computer reads yesterday's Daily note and puts its promises on
  the Home. Off by default; it does not start while you record or dictate
  ([The Home](docs/home.md#from-your-daily-note)).

- **Promises in more places**: the Home's briefing counts the promises due today ("1 promise due
  today"), the Weekly review's recap reads the Promises section, and AI clients can read your
  promises with the note each came from through the new `list_promises` tool
  ([The Home](docs/home.md#the-briefing), [Connect an AI](docs/ai.md#notes-your-ai-writes)).

- **Find promises** in a note's **⋯** menu, next to the ⌘K entry. **Settings › Home › Find
  promises after a meeting** turns off reading meeting summaries by itself; asking on a note still
  works ([The Home](docs/home.md#in-any-note)).

- **Morning nudge** from the Home: once a day (9:00 by default), one notification when something
  needs you that day: what is due, and anyone you have waited on for 3 days (again a week later,
  not every day). Click it to open the Home; Snooze works as on a reminder. Change the time or turn
  it off in Settings › Home ([The Home](docs/home.md#morning-nudge)).

- **Not relevant** on the Home: in **More actions** (or **N**), hide a row and the same person's
  rows about the same thing, or mute everything from someone in one source. Your AI is told
  through `home_get_items` (`muted`) and stops sending them; promises found in your notes follow
  the same list. Settings › Home lists what you hid, with **Show again**. The list syncs between
  your devices ([The Home](docs/home.md#not-relevant)).

- **Promises** in the Weekly review: the promises you still have to keep, with when they are due,
  the ones you kept that week, and what others still owe you, each a click from its note or thread
  ([Weekly review](docs/weekly-review.md#what-it-shows)).

- **Find promises in any note**: in ⌘K, **Find promises in "…"** reads the note on screen (a
  Daily note, a dictation, your own notes) with the writing model on this computer and puts what
  you promised, and what was promised to you, on the Home ([The Home](docs/home.md#in-any-note)).

- **Waiting on others** on the Home: what people owe you, one row per person, the longest waiting
  first. It lists what others promised in your recorded meetings ("Sam books the train") and,
  from your AI, threads where you asked someone and have heard nothing for two days. **Follow up**
  opens the thread or the meeting's note; **T** makes a to-do to chase them. Your AI writes these
  with the new `owed` kind of `home_set_items` ([The Home](docs/home.md#waiting-on-others)).

- **Promises from your meetings** on the Home: when a recorded meeting's summary is written, the
  same model on this computer finds what you promised someone ("send Maya the final headcount by
  Thursday") and lists it in **Waiting on you** under that person, with when it is due and where
  it comes from. **T** makes it a to-do in today's note, dated and linked to the meeting; **R**
  opens the meeting's note. Nothing becomes a to-do by itself, nothing leaves the computer, and no
  AI client is needed ([The Home](docs/home.md#promises-from-your-meetings)).

- **Related** under a note: up to five notes most like it, by the words that set it apart, leaving
  out the ones it already links to or from. Folded at first; a click opens one. Worked out from the
  search index on your device, with no model.
- **Ask by voice** (desktop app): in ⌘K, click the microphone at the end of the box and say your
  question; it is typed in for you, in place of what was there, and ↵ asks it. Dictated on this
  computer, like any dictation.
- **Meeting prep**: a meeting still to come shows **Prep** in the Daily note when you have
  something from before with its people (open on the next meeting): what the last meeting with
  them decided, the open to-dos that name them or came out of their meetings, and the earlier
  meetings and notes that link to them, each a click away. A Meeting note shows the same beside
  it until the meeting is over. It works offline, with no model, and stays quiet when there is
  nothing. Your AI can read it too, with `get_meeting_prep`.
- A meeting's attendee whose email one of your Person notes holds now counts as that person:
  **Notes** adds them to **People**.
- **Weekly review**: a page that reads a week back, Monday to Sunday: the to-dos done (a repeating
  one once, with how many times), overdue and still open; the meetings that took place, with their
  recording's summary; the people met; and the notes made and the ones most edited. Open it from a
  Daily note's **Week 49**, the Calendar's week view, **Weekly review** in ⌘K, or the Home on
  Fridays and Mondays; ←/→ change the week ([Weekly review](docs/weekly-review.md)).
- **Keep a Weekly review as a note**: **Keep as a note** makes a note of the new Weekly review
  type for the week, with the review and its recap and `[[links]]` to the notes and people it names,
  so they list the week among their backlinks; then **Open its note** goes back to it.
- **Weekly review recap** (desktop app): **Write a recap** asks the writing model for a short
  paragraph about the week, on this computer; nothing leaves it, and it is written only when you
  click.

### Changed

- **Unlinked mentions list what you meant.** A title of one word ("Plugins") counts only as you
  wrote it, so "missing plugins" in a daily note stays out; web addresses, paths and a transcript's
  speaker names never count. The surest mentions come first, a line written twice shows once, and
  each note is a row with its date, so two meetings with one title read apart. **Link all** links a
  note's mentions, or every one, with one **Undo**; **Ignore** keeps a line or a whole note out, on
  this computer. Link and Ignore wait at the end of each line until you point at it or Tab to it,
  and the matched words are underlined instead of highlighted. The first five notes show, then
  **Show more**.
- **Objects in a list take one line.** An embedded object in a note, Linked references, Unlinked
  mentions, Related, Meeting prep, contextual collections and the Weekly review's notes now show each
  object as one row the width of the text: its type icon, its title, and at the end its date when it
  is a meeting (so two meetings with the same title read apart), or its type when that says
  something; never "Page". The shared start of a title ("Finance · " in "Finance · Budgeting") goes
  quiet. A row lights up on hover; ↑ and ↓ move between rows, ↵ opens one, and **…** at its end, or a
  right-click, opens the same menu as its sidebar row: Open in new tab, Add to favorites, Copy link,
  Move to Trash. What a note
  stores is unchanged.
- **One design scale everywhere.** Focus rings, text sizes and weights, and the speed and curve of
  every transition now come from the same tokens in every screen. A few places that had their own
  values (the filter and Convert type popups, key caps in Settings › Keyboard, the toolbar over a
  selection) now match the rest of the app.
- **Buttons, fields and menus agree.** Small buttons are rounded like the icon buttons next to them
  instead of pill-shaped, a text field is as tall as its button, every key hint is drawn the same
  way, and the row the keyboard is on in any menu is tinted like in the slash menu and ⌘K.
- **Text fields look alike.** The fields in the template editor, the tag bar, a type's name and
  properties, a collection's view name and a tag's name, the date menu, Find and replace, the Weekly
  review's week picker, a Tracker's goal and the Home's "Pick a date" are now the same field: one
  height beside their buttons, one padding, focus ring, placeholder and error style. The lists beside
  them (a property's kind and target type, a template's day, Merge into, the collection to embed) are
  the shared list control too. Adding a tag no longer nudges the note down.
- **Icon buttons name themselves quickly.** Hovering an icon-only button shows its name after half a
  second, with its shortcut when it has one (Back ⌘[, Next month →, Done E), and the next one along
  a toolbar opens at once. Moving to a button with the keyboard shows it too. It replaces the
  system tooltip, which took over a second to appear and never showed shortcuts.
- **Empty places look and read alike.** A list, tab or page with nothing in it now shows the same
  empty state everywhere: an icon, one line, a short hint on how it fills up and, where there is
  one, the button that fills it. That covers Properties, Backlinks, the Trash, the Inbox, collections
  and tags, the Home's sections, an empty image or audio block, ⌘K and the pickers with no match, and
  the Weekly review. The Backlinks tab of a note nothing links to was blank; it now says "No
  backlinks yet". A Weekly review of a week with nothing in it shows one "A quiet week" instead of
  four empty sections.
- **No more one-click delete in the sidebar.** The ✕ that trashed an object (or deleted a
  collection, for good) on a single click is now a **⋯** button with **Open in new tab**, **Add to
  favorites**, **Copy link** and **Move to Trash** (Undo stays in the toast). It shows when you point
  at the row or reach it with Tab, ↓ opens it, and the row keeps its width either way. ⌘-click or
  middle-click on an object in the sidebar now opens it in a new tab, as on every other sidebar row.
  The object's own menu says **Move to Trash** too, instead of **Delete**.
- **A deleted collection comes back with Undo.** Deleting a collection, from its **⋯** in the
  sidebar, its own menu or a type's contextual collections, now shows the same toast as Move to
  Trash, and **Undo** puts it back as it was, with its views, and with every `/` Collection view of
  it in your notes working again. A collection only saves a filter, so its objects never went
  anywhere; it skips the Trash.
- **Right-click a sidebar row for its menu.** A right-click on an object or a collection in the
  sidebar opens the same menu as its **⋯**, where you clicked, instead of the system's menu.
  From the keyboard, Shift+F10 or the menu key opens it on the row you are on.
- **Tabs answer the arrow keys.** In a note (Content, Properties, Backlinks), the Calendar views and
  Version history, ← and → move between tabs, and Tab skips past the rest of the row.
- **Every dialog is built the same way.** Convert type, Version history, the shortcut sheet, the
  Inbox's File as… and Link to…, and Lock this browser share one look: the same backdrop, a title
  with Close on the right, the actions at the bottom right with the main one last, and three sizes.
  They open near the top, so one that grows as you fill it in never jumps. Each opens on its first
  field rather than on Close, and gives focus back to what opened it. Opened with a click, a dialog
  fades in and settles, and it fades out faster when closed; opened or closed from the keyboard, it
  appears and goes at once. Convert type shows Convert from the start, greyed out until you pick a
  type.
- **Settings reads as one page.** Every section is built the same way: its title (the same word as in
  the section list), a short lead, then rows with the control at the end. Sync's passphrase,
  Disconnect, Lock and the copy from before sync are rows like the rest, each asking inside its row
  before it deletes anything; Calendars' fields and buttons line up; small fields are rounded like
  small buttons.
- **The AI section is three numbered steps, each with its status.** Add Annoto to your AI, choose your
  sources, and (optionally) refresh on its own: each step shows a check once it is done (which client
  wrote the Home and when, the sources it read, when the refresh command last ran) or a warning when
  something needs you. Once connected, the configs fold away; the optional refresh opens on **Set up**.
  The section is titled **AI** as in the list, no longer "Connect an AI".
- **Empty and failed Settings sections say so.** No calendars yet, nothing to export yet, and AI
  settings that can't be read (with **Try again**) show a clear state instead of a bare button or a
  red line; a failed shortcut reset in Keyboard now reads as an error.
- **Menus open from their button.** A menu or popover opened with a click (⋯ on a note or a Home row,
  Filter, Sort and Group, a query's pickers, a block's Turn into and icon, a date pill) now grows out of
  the corner nearest the button. Opened from the keyboard, by typing (`/`, `[[`, `@`, `!`, tags) or on
  hover, a menu appears at once, and every menu closes at once.
  They all sit the same small distance from what opened them and share one minimum width.
- **The filter builder and Convert type look like the rest of the app.** Filter's conditions sit on
  one line each, with the property, the operator and the value the same height and the remove button
  lined up at the end; a group now reads **Match All / Any of these**, chosen like the theme in
  Settings (arrow keys move it), instead of a solid AND / OR switch. Sort's levels, the From picker
  and the type checkboxes use the same fields and checkboxes as everywhere else. Convert type shows
  each property of the new type with its kind, picks its value with the same field, says **Leave
  empty** instead of a dash, and lists the values that would be dropped in a quiet warning.
- **Every hint is the app's tooltip.** The last places that used the system tooltip (the Calendar's
  day headers and view switch, the Weekly review, the Daily note's week link, the Home's briefing
  links, carried to-dos, habit streaks, due-date pills, sidebar rows cut short, link previews, a
  shortcut's reset in Settings › Keyboard) now show the same quick tooltip as the icon buttons. It
  also appears when the keyboard reaches them, and it shows the key when there is one: the
  Calendar's Day, Week, 3 days and Month name their key, the Weekly review's **This week** shows T,
  and cancelling a dictation shows Esc. A long tooltip wraps instead of running past its edge.

- **The same words for the same things.** The sidebar and the day's header say **Daily note** in
  sentence case, as onboarding does. A collection's scope reads **To-do blocks**. The Home's connect
  button says **Connect an AI** everywhere. A failure reads "Couldn't…" or "Can't…" everywhere,
  instead of a mix of "Could not", "Cannot" and "Failed to". Deleting a type that still has objects
  says how many, with a proper plural, and what to do. Settings › Meeting recording no longer names
  the operating system ("Not allowed on this computer"). Empty lines drop their trailing period, and
  an empty Version history shows the shared empty state.

### Fixed

- **Digits type in the Inbox's Link to… filter.** A digit picked the note on that row instead of
  going into the filter, so a note with a number in its title couldn't be found by it. ⌘1 to ⌘9
  (Ctrl on Windows and Linux) pick a row now, as the rows' hints say, and no longer switch tabs
  behind the dialog. In File as…, which has no filter, 1 to 9 still pick.
- **Selecting text in a dialog no longer closes it.** Dragging a selection out of the shortcut
  sheet's search field, or Version history, onto the backdrop closed the dialog; only a click that
  starts on the backdrop does now. Tab no longer leaves ⌘K past its last result.
- **Key hints say Ctrl on Windows and Linux.** The Inbox's undo hint, ⌘K's "new tab" hint and the
  formatting buttons over a selection (Bold, Italic, Strikethrough, Code, Highlight) showed ⌘ on every
  computer; they now name this computer's keys. The undo toasts after moving an event in the
  Calendar or clearing an ask on the Home show their shortcut too, as the Inbox's did.
- **Edit by voice** keeps the links to notes and the dates in the selection: the writing model now
  reads them, as in Rewrite, instead of an edit that dropped their names. The result stays selected,
  and if the selected text changed while listening, nothing is replaced.

## [0.3.0] — 2026-12-05

**Update every device, and your sync server, to this version.** Annoto 0.2.2 and older open a note
that holds a table as empty, and an edit there would sync the emptied note to your other devices. So
once one device runs this version, devices on 0.2.2 or older stop syncing and say "Update Annoto on
this device"; their notes and unsynced changes wait on them until they are updated. The browser and
the phone run the version your server serves, so update the server image too
([Upgrades](docs/self-hosting/upgrading.md)).

### Added

- **Ask your notes** (desktop app): type a question in ⌘K, such as "Who owns the offsite budget?",
  and press ↵. The writing model answers on this computer from the notes that hold the question's
  words, in the question's language, and lists the notes the answer comes from; ↵ opens one.
  Nothing leaves the computer. When no note holds the words, or the notes don't say, it says so.
- **Rewrite** (desktop app): select text and press ⌘J (Ctrl+J on Windows and Linux), or click
  **Rewrite** in the selection's bar. Pick Fix spelling and grammar, Make it shorter, Make it
  clearer, Translate into English, Turn into a list or Turn into to-dos, or type what you want. The
  writing model does it on this computer, nothing leaves it; the answer takes the selection's place,
  stays selected, and ⌘Z takes it back. Until the model is downloaded, the bar says so.
- **Toggles**: **Toggle** in the `/` menu makes a line you click to show what is under it, such as
  an answer under its question. A toggle starts closed; its arrow or ⌘. opens it, and as with folded
  headings, which toggles are open is each device's own. Search, ⌘F and the outline find text in a
  closed toggle. Toggles export as `<details>`, a `<details>` in imported or pasted Markdown or a web
  page becomes one, and your AI can read and write them. An older Annoto keeps a toggle behind a
  placeholder.
- **Fold headings**: the arrow left of a heading, or ⌘. (Ctrl+.) anywhere in its section, hides
  everything up to the next heading of the same size or larger. Folds are this device's and
  remembered per note; they never change the note, so nothing syncs. Search, ⌘F and the outline
  still find text in a folded part, and ⌘F and the outline open it.
- **Version history**: **Version history…** in a note's ⋯ menu, or in ⌘K, lists the versions of the
  note this device kept, by day and time, with the device that saved each one. Pick one to see
  what changed since (lines and words added or removed) or the version as it was; **Restore this
  version** puts it back, with Undo, and **Copy text** copies it as Markdown. A version is kept
  when you come back to a note after a pause, about once an hour while you keep typing, and
  always before a sync merge, an import or a restore changes the note. Old versions thin out
  (every one for a day, one an hour for a week, one a day for a month, one a week after) and stay
  under 32 MB together. They stay on this device and don't sync.
- **Import Markdown**: Settings › Import brings in a folder of Markdown notes, an Obsidian vault or
  an Annoto export, or one note. A preview first says what comes in (notes, daily notes, images,
  new types and properties) and what doesn't come over as it was. Front matter becomes properties,
  `#tags` tags, `[[links]]` links between the imported notes. Importing the same folder again
  leaves the notes already there, unless you ask for copies. The folder is only read. Pasted
  Markdown now also keeps highlights, underlines, doing to-dos, due dates, repeats and code inside a
  list.
- **Shortcut sheet**: ⌘/ (Ctrl+/ on Windows and Linux) shows every shortcut, grouped as in the
  keyboard guide, with the keys you chose in Settings › Keyboard. Type to find one; Esc closes.
  Its own key can be changed in Settings › Keyboard too. ⌘K offers it as **Keyboard shortcuts**
  (type `keys` or `shortcuts`), showing its key.
- **Repeating to-dos**: in a to-do, `!` offers every day, weekday, week or month, or reads a rule
  you type, such as `!every Monday`, `!every 2 weeks` or `!every month on the 15th`. Checking it
  adds the next one below, due on the next date, and keeps the done one; unchecking or ⌘Z takes it
  back. The pill and the task lists show a repeat mark. `!` in a to-do now replaces its date
  instead of adding a second one, and **Don't repeat** stops the rule.
- **Reminders** (desktop app): a notification at a to-do's time. Click it to open the note at the
  to-do, or snooze it for 10 minutes or 1 hour. A repeating to-do reminds you for each
  occurrence; done or deleted ones never do. What came due while Annoto was closed comes as one
  notification at the next start. The first time, Annoto explains and lets your computer ask for
  permission; Settings › General › Reminders turns them off.
- **Snooze an ask until tomorrow**: on the Home, the clock on a person's row, or S, hides the ask
  until 8:00 the next morning without making it a to-do; **Undo** (or ⌘Z) takes it back. It stays
  snoozed while your AI keeps sending it, and comes back early when the thread has a new message.
- **A time on a to-do's date**: type it after the date, such as `!tomorrow 9am` or
  `!every Monday 9:30`; `!9:30` alone keeps the date. The pill and the task lists show it, a
  repeating to-do's next one keeps it, and **No time** takes it off. Older versions keep it too,
  and Markdown export and import carry it as `⏰ 09:00` before the date.
- **Your AI can set a to-do's time**: over the AI connection, `add_todo` and `update_task` take a
  time such as `09:30` on the to-do's date, and `update_task` takes it off with `null`; the
  desktop app reminds you then. `list_tasks` gives each to-do's time.
- **Click a date pill to change it**: the `!` menu opens under the pill, with a field to type a
  date or a rule such as `every Monday`. Arrows and ↵ pick, Esc closes.
- **Unlinked mentions**: under Linked references, the notes that name an object in plain text,
  folded with their count. Link turns a mention into a link to the object in one click.
- **Outline**: a note with three headings or more lists them to the right of the text when the
  window has room. Click one to jump there; the part you are reading is marked as you scroll.
- **Sync says why a deleted note is back**: a note edited on one device while another deleted it
  stays, with the edits, and now a banner over it says so on every device, with **Move to Trash**
  to delete it again. Before, it came back without a word.
- **Trash**: deleting an object moves it to the Trash, with **Undo** right after. **Restore** brings
  it back with its text, tags, recordings, images and the links from other notes; after 30 days it
  goes for good, or sooner with **Delete for good** or **Empty trash**. With sync on, every device
  has the same Trash: a restore or a delete for good on one goes for all of them, and an object
  edited on one device while another deleted it stays, with the edit. Before, a delete was at once
  and for good, on every synced device.
- **Back and forward**: each tab remembers where it has been. The arrows left of the tabs, ⌘[ and
  ⌘] (Ctrl on Windows and Linux, changeable in Settings › Keyboard) or the mouse's side buttons go
  back and forward, so following a link no longer loses the note you came from.
- **Tables** in every note: choose Table in the `/` menu or type `| Name | Role |` and press ↵.
  Tab moves between cells and adds a row at the end; ⌘⌥ and an arrow adds a row or column; a bar
  under the table and the `/` menu add and delete rows and columns and turn the header row on or
  off. Columns can be dragged wider. Tables pasted from a web page or a document stay tables, sync
  like the rest of the note, and export as Markdown tables.
- **Notes keep what a newer Annoto wrote**: a block this version does not know shows as "This
  block needs a newer Annoto", with its words, and stays in the note exactly as it was when you
  edit the rest, here and on every synced device. Formatting and settings it does not know stay
  too, also when you cut, copy or paste them inside Annoto. Before, such a note opened empty, and an
  edit saved it empty. A template a newer Annoto wrote keeps them too when you insert it from the
  `/` menu; before, nothing went in.
- **Safe to go back to an older version**: from this version on, each database records the data
  format it holds. An older Annoto that finds notes a newer one saved in a format it can't handle
  says "This data was saved by a newer Annoto" and opens nothing until you update; the desktop
  app offers the update right there. Before, it opened them and could damage what it did not
  know. Annoto 0.2.2 and older can't check this.
- **Safe to go back to an older server image**: the sync server's `vault.db` records its format
  the same way. An older server that finds a vault a newer one saved doesn't start: it prints why
  and exits with code 78, and leaves the vault as it is. Start the newer image again
  ([Going back](docs/self-hosting/upgrading.md#going-back)). Servers from 0.2.2 and older can't
  check this.
- **Find in the note**: ⌘F (Ctrl+F on Windows and Linux) highlights every match in the open note,
  counts them, and steps through them with Enter and ⇧Enter. **Replace** swaps one match or all of
  them, undone with one ⌘Z. Before, ⌘F did nothing in the desktop app on macOS and Linux.
- **Tables for AI clients**: an AI connected over MCP writes tables in a page (a `table` block in
  `create_object` and `update_object`) and reads a note's tables back in the same shape from
  `get_object`, so it can change a table and write it again. Before, it saw a table only as text.
- **Paste Markdown**: text copied with a chat's Copy button, from a `.md` file or a terminal pastes
  as headings, lists, to-dos, quotes, code blocks, tables, bold, italic and links, instead of raw
  `#`, `-`, `|` and `**`. To-dos pasted this way show in Tasks; tables keep each column's alignment.
- **Desktop**: Settings › Sync can delete the copy of the notes taken before sync started. It kept
  every recording and image of that moment, also the ones deleted since.
- **Calendar**: week and 3-day views next to the month grid. M, W and 3 switch, T goes to today,
  ← and → step, and the calendar keeps the last view. Drag an item to another day to change its
  date, with Undo; ⌥ and an arrow key moves a selected item without the mouse.
- **Markdown export** (desktop): one object from its ··· menu or ⌘K, or everything from
  Settings › Export into an Obsidian-ready folder: a folder per type, daily notes by date, files in
  `attachments/`. Each note keeps its type, tags, dates and properties as front matter, links as
  `[[Title]]` and to-dos as checkboxes.
- **Home from the keyboard**: J and K move between the people waiting on you and the projects in
  motion, ↵ opens one. On a person, E is Done, R replies in the app it came from and T puts the
  ask in today's note; ⌘Z undoes Done.
- **Favorites**: star an object from its top bar, its More menu or ⌘K. Starred objects sit at the
  top of the sidebar, in the order you drag them into (or Alt+↑/↓), and sync with the rest.
- **Object More menu**: favorite, copy link, duplicate, convert type and delete, all from the
  keyboard too.
- **Copy link** (⌘L, changeable): copies a link to the open object. Pasted into a note it becomes
  a link to that object; elsewhere it reads as `[[Title]]`.
- **Templates for every type**: a template sets the title, text, property values and tags a new
  object starts with; `{{date}}`, `{{time}}` and `{{title}}` fill in. "Save as template" in a
  note's ⋯ menu turns any note into one.
- **Quick create**: ⌘N asks for the type, then the template when there is a choice, with the title
  typed along the way. ⌘K offers "New <type> from template…".
- **fn as a shortcut** on macOS: a tap of fn opens the launcher; fn held dictates. Set it in
  Settings › Keyboard.
- **Home, Projects in motion when empty** says why: without a Project type, **Add a Project type**
  makes one (with the Area label that groups Work and Personal); with the type and no project yet,
  **New project** starts one.
- **Home**: each part of the day's sentence is a link. The meetings and the tasks open today's
  Daily note, the people waiting move to the first row of Waiting on you, and the project that is
  behind opens.
- **Home without an AI**: Not now on the Connect AI card shrinks Waiting on you to one quiet line on
  this device, so the Home stays calm for people who keep their notes to themselves. The line still
  links to the setup, and the card comes back once an AI is set up.
- **Tag suggestions.** The tag field lists existing tags as you type, the most used first, then
  "Create tag". In a note, `#` opens the same list and tags the object.
- **Link text of your own.** `[[Title|text]]` links to Title and shows "text"; a rename of Title
  keeps it.
- **Undo for a tag rename or merge**, for a few seconds after it.

### Changed

- **One kind of message at the bottom of the window.** The Inbox, the Calendar, the Trash, Markdown
  export and the Home's Waiting on you each drew their own; now they share one. Two messages stack
  instead of one hiding the other, a message stays while the pointer is on it or a key moves into
  it, and screen readers read each one as it appears (an error at once).
- **Links follow renames everywhere.** Search, backlink snippets and to-do text show a linked
  object's title now, not the one it had when the link was made.
- **Renaming a tag to the name of another tag merges them**, after the tag page asks. The page then
  opens the tag merged into, as it does after Merge into.

### Fixed

- A mention of a deleted object in a note's text no longer reads "Missing". Like a property naming
  it, it keeps its title, marked "In Trash", with **Restore**; once the object is gone for good it
  reads "Deleted".
- A property of kind Object that names a deleted object no longer shows a bare "Missing". While
  the object is in the Trash, it keeps its title, marked "In Trash", with **Restore**; once it is
  gone for good it reads "Deleted". The ✕ that clears it stays in view.
- **Undo in the Inbox takes the whole step back.** It used to put the item back in the Inbox only:
  filed under a type, it kept that type; linked from a note, the link stayed there. Now the item
  returns with its type and property values as they were, and the link leaves the other note.
- Asks and tasks you closed on the Home no longer pile up in the database for good. Thirty days
  after you close one, once your AI stops sending it, it goes; a source that stopped syncing has its
  old closed rows cleared at start.
- **Going back to the Home is instant in large workspaces.** Each time it showed, the Home read the
  edit time of every note and every link again (about 40 ms with 20,000 notes and 60,000 links,
  plus the trip from the database). It now checks one short summary of them and reads them again
  only after a note or a link changed: about 2 ms.
- Search finds the first and last word of a list item. Items were indexed run together
  ("pageWebsite"), so a word at an item's edge was missed.
- A link pasted into a note keeps pointing at its object.
- **The Home opens fast in large workspaces.** Projects in motion read every note again for each
  project: with 20,000 notes and 300 projects that took about a second each time the Home showed.
  It now reads them once, in about 40 ms.
- Editing a property of an object no longer fails with "FOREIGN KEY constraint failed" after an
  object it points to (through a property of kind Object) was deleted.

## [0.2.2] — 2026-12-01

### Added

- **Dictate in any app on Windows**: the dictate shortcut (Ctrl+Shift+D) types into the app in front,
  as on macOS, and the writing fits chat and mail apps. Nothing to allow. The clipboard's text comes
  back after the paste, and dictations stay out of Windows' clipboard history.

### Changed

- **Meeting transcripts are easier to read.** A line ends at a one-second pause instead of half a
  second, so sentences stay whole, and a line no longer loses its first word. On a test meeting the
  transcript had half as many lines and about a third fewer wrong words.
- **Better meeting summaries on computers with a graphics chip.** With Apple silicon and 16 GB of
  memory or more, Qwen3.5-4B writes the summaries (2.7 GB more to download): it keeps more of what
  was decided. Other computers keep Qwen3.5-2B, and so does dictation everywhere, as it answers
  faster. Settings › Meeting recording shows which model this computer runs, why, and the memory it
  takes.

### Fixed

- **Windows**: Annoto no longer fails to start with "state not managed for field 'state' on command
  'calendars_list'". The window asked for calendars, sync and AI settings before the app had set
  them up.
- **Desktop**: Annoto no longer fails to start with "trigger sync_object_types_ai already exists"
  from its second launch on. Two database connections disagreed on whether the trigger was there.
- **macOS**: Allowing the microphone sticks. The downloaded app asked three or four times in a row
  and still said the microphone was needed: its signature did not name it Annoto, so macOS could
  not keep the answer. After each update macOS may ask once more.
- Settings has a gear icon: it looked the same as the theme button's sun.
- **Windows and Linux**: Settings › Keyboard takes Ctrl for the launcher's shortcut. It showed and
  set the Windows key instead. The Windows key still works, shown as Win.
- **Deleting a note deletes its attachments.** Before, recorded audio and images stayed in the
  database and on the sync server after their note was gone. An attachment that another note still
  shows is kept. Once a day, at start, Annoto also deletes the attachments no note uses any more,
  including those earlier deletes left behind. A device that syncs first waits a day and a
  complete sync, so it never deletes audio whose note is still on its way.
- **Deleted audio leaves the database file**, and the file shrinks back. Before, its bytes stayed
  in the file's free space. The first start after this update rewrites the database once, which can
  take a few seconds on a large one. The sync server zeroes a replaced entry and shrinks its log
  after large uploads.
- **Desktop**: A summary engine no longer keeps running after Annoto crashes or is force-quit,
  holding gigabytes of memory until a restart. On Windows it now ends with Annoto; on macOS and
  Linux the next Annoto to start ends it.

## [0.2.0] — 2026-11-30

The biggest step since the first alpha: Annoto syncs between devices with end-to-end encryption,
records and summarizes meetings and takes dictation on the computer, reads your calendars, and
updates itself.

### Added

- **End-to-end encrypted sync** between the desktop app, a browser and a phone, through a small
  self-hosted server that stores only ciphertext. The passphrase never leaves your devices; a
  recovery key is shown once. Edits that overlap keep both versions, one set aside in a banner.
- **Self-hosting**: the same app runs in a browser, served by `server/serve.ts`. One script deploys
  it to Fly.io. Each release publishes the server image
  `ghcr.io/annoto-app/annoto-server` (amd64 and arm64) with a compose file, and the self-hosting
  docs cover Docker, Tailscale, Fly.io, upgrades and backups.
- **Meeting recording**: records the microphone and the call, transcribes on the computer (Parakeet)
  and summarizes locally (Qwen3.5-2B through llama.cpp). No audio or text leaves the computer.
  Key moments link to their place in the recording.
- **Dictation**: hold ⌘⇧D (Ctrl+Shift+D on Windows and Linux), speak, let go, and the text lands
  where the cursor is, cleaned up on the computer by the same two models: fillers and
  self-corrections go, a spoken list becomes a list, names are spelled the way you write them.
  Select text and say what to do with it ("make it shorter") to edit by voice. On macOS it also
  types into any app.
- **Calendars**: add any calendar's ICS link. Today's meetings show in the Daily side column, and
  one click makes a meeting note that knows its attendees.
- **Home briefing**: today, who is waiting on you, and projects in motion. Any AI client that speaks
  MCP fills it, reading the chat, email and task tracker you choose with its own connectors. Annoto
  runs the MCP server on the computer, never talks to those sources and holds no model key.
- **Quick-actions launcher** (⌘⌥A, changeable): capture a thought, a link, a screenshot, an image
  or an audio note from any app, or search and open an object.
- **Habits**, set per Daily Note template.
- **Settings**: one page for the theme, keyboard shortcuts, calendars, meeting recording, AI, sync
  and types.
- **First-launch wizard**: start fresh or join another device, pick what you track, try the
  launcher.
- **Automatic updates**: a newer release shows in the sidebar, and one click installs it and
  restarts.

### Changed

- Closing the window hides Annoto; it keeps running for the launcher and the AI connection. Quit
  from the menu or the tray.
- A second launch shows the running window instead of opening another copy.
- New app icon, design-system icons everywhere, a resizable sidebar, ⌘K in the launcher's style,
  and calmer motion that respects Reduce Motion.
- The app window runs under a strict Content Security Policy.

### Fixed

- Many fixes across tables, boards, properties, the Daily note, the Inbox and the editor.

## [0.1.0-alpha.4] — 2026-07-08

The task system grows up — Task objects become first-class in every surface,
the Inbox gets its dedicated triage view — and two critical checkbox bugs
(visual desync, writes silently failing) are fixed at the root.

### Added

- **Inbox triage surface** — a dedicated view for processing captures,
  restoring spec §3.6.1.
- **Task objects in the task index and Carried over** — objects whose status
  lives in a label property now count and surface as tasks.
- **TaskRow** — Task objects render as chips; doc todos gain a hover
  **Promote** action to become full Task objects.
- **Checkbox + state everywhere** — Task objects show their three-state
  checkbox in every surface: collections, embeds, task lists.

### Changed

- Internal task-shape consolidation: one `resolveTaskDef` winning-def rule for
  the three task-shape sites, `buildCarriedProperties` extracted from
  `promoteTodo`, and a dead Inbox guard dropped.

### Fixed

- **Task checkbox visuals desynced from state** — clicking cycled the state and
  strikethrough but the box stayed stale (struck text next to an unchecked
  box). The NodeView now listens on `change` instead of a canceled `click`,
  whose browser-side revert clobbered the synced visuals.
- **Writes silently wedging the app** — raw `BEGIN`/`COMMIT` through the pooled
  tauri-plugin-sql backend could strand a connection inside an open
  transaction, after which every save failed on the 5s busy timeout (carried-over
  checkbox clicks did nothing). Link/relation sync now serializes through a
  write queue with no SQL transactions — reverting alpha.3's transaction
  wrapper, whose assumption of a single connection did not hold.
- **Task checkboxes are DS-styled** with proper checked + indeterminate states.
- **Done tasks stay reachable** — no state rule in the seeded collection, and
  the agenda gains a Done bucket.
- **Duplicated taskItem ids deduped** so checkbox clicks hit the right todo
  after Enter-splits and pastes.
- **Status-label Task types** behave task-shaped consistently across surfaces.

## [0.1.0-alpha.3] — 2026-07-01

Collections become deletable with a tidier chrome, plus a round of Inbox,
search, editor, and data-layer fixes.

### Added

- **Capture → today** now redirects to today's daily note after capturing.

### Changed

- **Collections are deletable** — each sidebar collection has a hover delete, and
  the collection view gains a "Delete collection" action. Deleting the open
  collection returns Home. Deleting removes only the definition, never the
  underlying objects.
- **Consolidated collection menu** — the two ambiguous icon menus (view options
  `⋯` + settings `⚙`) merge into one **Collection options** popover: Appearance
  (icon/color), This view (rename/reorder/delete view), and Delete collection.
- **Inbox** now reads from a single source of truth (the stored flag), retiring
  the derived "uncatalogued" concept.

### Fixed

- **Day editor** refreshes on capture-to-today, and redundant explicit remounts
  were dropped.
- **Block ordering** — positions renumber when the float midpoint collapses.
- **Data integrity** — LinkRepo/RelationRepo sync now runs in a transaction.
- **Linked References** de-duplicate when one source links a target via multiple paths.
- **Tasks** distinguish an explicit unchecked checkbox from an unset one, and the
  open-task count is reconciled.
- **Types** — owner-scoped collection cleanup on type delete, legacy icon
  normalization, and hardened seeding.
- **Search** indexes inline wikilink labels in plaintext extraction.
- **Calendar / UI** — "today" refresh, persisted sidebar groups, embed error UX,
  enforced docVersion bump; purged dead `ibx-`/`tk-` CSS and added an
  agenda/timeline gutter.

### Tests

- Cover the `next7` +7 inclusive upper bound.

## [0.1.0-alpha.2] — 2026-06-30

Collections UI/UX overhaul and Daily Note fixes.

### Changed

- **Collections query bar** — Filter / Sort / Group as popover controls with
  active-count badges and a readable rule-line, matching the design kit.
- **Filter builder** rebuilt with native selects and checkboxes (no nested popovers).
- **Editable collections** — inline rename, an icon + per-type color picker, and
  view management (rename / reorder / delete); sort & grouping now persist per view.
- **Grouping** by type, tags, or object relations, with group headers showing
  names instead of ids; the board renders as proper kanban columns.
- **Daily note** — opens editor-first and is created automatically on open.

### Fixed

- White-screen crashes when opening the filter or when grouping a collection.
- Grey filter-popover background and misaligned table columns.
- Daily note no-editor regression (the note now always opens with an editor).

### Infrastructure

- CI lint is now a hard gate, with existing lint debt cleared.

## [0.1.0-alpha.1] — 2026-06-30

First alpha. The A–E MVP plus the Annoto design system, collections
unification, tabs, search, and tasks.

### Added

- **Objects & blocks** — typed objects edited with a TipTap block editor
  (paragraphs, headings, lists, todos, quotes, code, dividers) and a slash menu.
- **Object types** — custom types with per-type Lucide icons and colors.
- **Tags** and **wikilinks** (`[[...]]`) with backlinks / linked references.
- **Collections** — one primitive (`source + filter + views`) powering every
  list surface: list, table, gallery, kanban; contextual collections on objects.
- **Full-text search** — SQLite FTS5 index with a ⌘K command palette and
  quick-capture to the daily note.
- **Tasks & Home** — binary todos, an open-tasks view (table/board/gallery),
  and a Home dashboard with stat cards and recents.
- **Daily notes** and calendar/day navigation.
- **Tabs** — multi-tab navigation (⌘T / ⌘W / ⌘1–9).
- **Design system** — Annoto tokens, fonts, theming (light/dark), and a
  vendored component library.

### Infrastructure

- Tauri v2 desktop shell (macOS / Windows / Linux) with `tauri-plugin-sql`.
- CI (lint, type-check, tests, Rust build) and a tagged Release workflow that
  publishes per-OS installers.
