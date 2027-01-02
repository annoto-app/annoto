# Objects, links and collections

In Annoto every note is an **object** with a **type**: a page, a person, a project, a book,
whatever you make a type for. The type gives it properties, so structure comes from what a thing
is, and you don't have to plan folders.

## Types

A new workspace has two built-in types: **Page** and **Daily Note**. The
[first-launch setup](getting-started.md#the-first-launch) can add Projects, People, Meetings and
Books.

Make your own in Settings › Types › **New type**: a name, a color and an icon. It opens on its own
page, where everything saves as you change it: click the name to rename the type, click its icon for
another icon or color, and use **Add property** for what its objects hold. Drag a property by its icon
to move it, or press Alt+↑ and Alt+↓. Its **⋯** button moves or removes it; **Undo** brings it back,
with the values the objects had. A property is one of these kinds:

| Kind | Holds |
| ---- | ----- |
| Text | any text |
| Number | a number |
| Date | a day |
| Checkbox | yes or no |
| Label | one of the choices you list, such as Todo, Doing, Done |
| Object | a link to another object, of one type or of any type |

A label's choices are chips under its name: type one and press ↵, and drag them into the order you
want.

Each type can also have **templates** for new objects, and **collections** that show
on every object of the type (see [Collections](#collections)). Built-in types can't be renamed
or deleted, but you can change their templates. A type that still has objects can't be deleted.

## Objects

⌘N (Ctrl+N on Windows and Linux), or **+** next to **Objects** in the sidebar, makes a new object:
type a title if you like, pick its type, then its template when the type has more than one. It all
works from the keyboard: ↑ and ↓ choose, ↵ creates, esc goes back a step. The sidebar lists the
newest objects of each type, with how many the type has; **Show all** under them lists the rest right
there. Click a type to fold its list, or press ← and → on its row. Point at an object, or reach it with Tab, and its **⋯** button holds **Open in new tab**, **Add to favorites**, **Copy link** and **Move to Trash**. A
right-click on the row opens the same menu, and so do Shift+F10 and the menu key.

An object is one page. Under its title, a sheet holds its properties, each with its name over its value,
and its tags; then comes the note itself. Under the note, **Linked references** shows every object that
links here. When there are any, the link sign at the top right says how many: click it to go down to
them. A Daily note starts with its text instead: its tags and the rest come below, and it has no link sign.

The **+** at the right end of the sheet (**Add property**) opens the type in Settings › Types.
Properties belong to the type, so every object of it gets them. A **Page** has none: to give one
properties, make it another type with **Convert type** in the **⋯** menu.

A note with three headings or more shows an **Outline** of them to the right of the text, when the
window has room: click a heading (or Tab to it and press ↵) to jump there with the cursor on it. The
heading of the part you are reading is marked as you scroll. In a narrower window a map takes its place
at the right edge: a thin line for each block, a longer one for each heading. Point at a line to read
where it leads, click it or drag along the lines to go there.

As you scroll past the title it moves into the top bar, so you always see which object you are in.
Click it there to go back to the top.

An object in progress (its status is Doing) shows a ring at its title, in the top bar and in the
sidebar: how many of the to-dos in its note are done.

**Fold** a heading with the arrow at its left (it shows when you point at the heading), or with ⌘.
(Ctrl+. on Windows and Linux) from the heading or any line under it: everything up to the next
heading of the same size or larger hides, and the same again shows it. Folds belong to this
device: the note itself does not change, and Annoto remembers them for each note. Search, ⌘F and
the outline still find words in a folded part; ⌘F and the outline open it at what they found.

**Convert type** in the **⋯** menu changes an object's type. It carries over the properties the
two types share and tells you which values would be dropped.

### Move a block

Point at a block and drag the six dots that show in the margin. A line shows where the block will go; let go to
drop it there, or press Esc to leave it where it was. A list item or a to-do takes along all that is under it. ⌘Z
undoes the move. Click the dots to select the block.

### Changing a property

Click a property under the title, or reach it with Tab and press ↵:

- A **label** opens its choices. Type to find one, or to add one it lacks: the new choice is there for
  every object of the type.
- A **date** takes words, as `!` does in a to-do (`friday`, `in 3 weeks`, `dec 12`), and says which day
  they mean. Or pick it from the month: the arrows move through the days, Page Up and Page Down through
  the months.
- An **object** opens the last changed ones of its type. Type to find another, or to make the one that
  is missing.

↑, ↓ and ↵ choose, and Esc closes without a change.

## Tables

Choose **Table** in the `/` menu, or type a header row such as `| Name | Role |` on its own line and
press ↵. Tables work in every note, daily notes too. Tab goes to the next cell, and in the last cell
it adds a row; ⇧Tab goes back. A cell holds what a note does: text, links, dates, lists, to-dos.

While the caret is in a table, a bar under it adds a row or a column, and its **⋯** menu has every
action: a row above or below, a column left or right, the header row on or off, and deleting a row,
a column or the table. Inside a table the `/` menu lists the same actions under **Table**.

- ⌘⌥↑ / ⌘⌥↓ add a row above or below, ⌘⌥← / ⌘⌥→ a column left or right (Ctrl+Alt on Windows
  and Linux).
- Select whole rows or columns, by dragging across cells or with ⇧ and the arrows, then ⌫ deletes
  them.
- Esc selects the whole table, to move, duplicate or delete it like any block.
- Drag a column's edge to change its width.

Until you drag an edge, each column is as wide as its words need. Numbers and amounts line up on the
right, and when the first column holds times the table reads as a timetable.

In a narrow window or on a phone, a table with three columns or more and a named header row shows each
row as an entry: the first cell is its title, and the others follow with the name of their column. To
rename a column there, press ⇧Tab from the first cell: the header row comes back while you write in it.

A table pasted from a web page or a document stays a table. So does a Markdown table pasted as text,
from a chat's **Copy** button or a `.md` file: its header row, its rows and each column's alignment.

Tables sync like the rest of the note and [export](export.md) as Markdown tables.

## Toggles

A toggle is a line you click to show what is under it: an answer under its question, the details
under a summary. Choose **Toggle** in the `/` menu: the line at the cursor becomes its first line,
with an arrow before it. ↵ at the end of that line writes inside the toggle, ↵ on an empty last line
inside leaves it, and ⌫ at the start of the first line turns the toggle back into plain lines.
**Turn into** in the block bar makes a toggle of a block, a list's lines too.

The arrow, or ⌘. (Ctrl+.) with the cursor inside, opens and closes it. A toggle starts closed. As
with folds, which toggles are open is this device's: opening one changes nothing in the note or on
your other devices. Search, ⌘F and the outline find words in a closed toggle, and ⌘F and the outline
open it.

`>` stays a quote, as in Markdown. Toggles [export](export.md) as `<details>`, and a `<details>` in
[imported](import.md) or pasted Markdown, or copied from a web page, becomes a toggle. An older
Annoto keeps a toggle and shows its words in a placeholder ([Versions](sync.md#versions)).

## Callouts

A callout is a box for what should not be missed on a page. There are three kinds:

- **Note**: a useful aside.
- **Attention**: a deadline, a risk, a mistake that is easy to make. The only one with a color.
- **To confirm**: something nobody has checked yet, in a dashed outline.

Choose **Callout** in the `/` menu, or type the kind (`/attention`, `/confirm`): the line at the cursor
goes in the box. Click the box's icon to go to the next kind. ↵ on an empty last line leaves the box, and ⌫ at the
start of its first line takes the line out of it. A callout holds what a quote does: text, lists, to-dos, tables.
**Turn into** in the block bar makes a callout of a block, and a quote or plain text of a callout.

Callouts [export](export.md) as Obsidian and GitHub write them (`> [!warning]`), and come back from
[imported](import.md) or pasted Markdown. An older Annoto shows a callout as a quote and keeps its kind.

## Images

Paste, drop or choose an image and it sits in the note, as wide as the text. To see it larger, rest on it and
press the button in its corner, or double-click it. It opens as large as the window allows:

- **← and →** go through the other images of the note.
- **Click a large one**, or press the magnifier, to see it at its actual size; click again to fit it.
- **Esc**, **Space** or a click beside it puts it back in the note.

## Templates

A template is what a new object of a type starts with: its text and, if you set them, its title,
property values and tags. A type can have several templates; one is the default.

- **New objects** start from the type's default template. When a type has more than one template,
  ⌘N asks which one after the type. **Blank** starts empty.
- **⌘K** also offers **New *type* from template…**: type the type's name or "template".
- **Save as template** in an object's **⋯** menu makes the object a template of its type, with its
  text, property values and tags. Its to-dos start open again. The template opens in Settings, in a
  tab next to the note, so you can name it.
- Edit templates in Settings › Types › *the type* › **Templates**. Each one shows as a small sheet;
  click it to open it, or click **New template**. The page is laid out like the object it makes: the
  title, tags, property values and text you put there are what a new object starts with. **Set as
  default** picks the default, and the **⋯** button deletes the template, with **Undo**.
- Insert a template into any note with `/Template`.

Three variables fill in wherever a template is used, in its title and in its text:

| Variable | Becomes |
| -------- | ------- |
| `{{date}}` | today's date, such as 2026-12-04; in a Daily note, the note's day |
| `{{time}}` | the time, such as 09:30 |
| `{{title}}` | the new object's title |

A title such as `{{date}} {{title}}` gives "2026-12-04 Standup" when you type "Standup". A title
without `{{title}}` is used only when you type none.

Objects made another way, such as with `[[` in a note, from a calendar meeting or by your AI,
keep the title they were given and start from the default template's text.

## Trash

**Move to Trash** in an object's **⋯** menu, at the top of the object or beside it in the sidebar,
moves it to the **Trash**, and **Undo** brings it right back. While the Trash holds something, it shows at the
bottom of the sidebar:

- **Restore** puts an object back as it was: its text, properties, tags, recordings and images, and
  the links from other notes.
- **Delete for good…** and **Empty trash** delete at once, after asking.

An object stays in the Trash for 30 days, then goes for good. A type you delete in the meantime
leaves its objects to come back as Pages.

A property of kind Object, or a mention in a note's text, that names a deleted object says so.
While the object is in the Trash, it keeps its title, marked **In Trash**, with **Restore** beside
it. Once it is gone for good, it shows as **Deleted**. On a property, **✕** takes it off.

With [sync](sync.md) on, every device has the same Trash: an object you delete on one is in the
Trash on all of them, with its recordings and images, and its 30 days run from your delete.
**Restore** on any device brings it back on all of them; **Delete for good** and **Empty trash**
delete it everywhere. An object edited on one device while another deleted it, before the two
synced, stays on every device with the edit, and leaves the Trash: an edit is never lost. A banner
over it says so, with **Move to Trash** to delete it again.

## Version history

**Version history…** in a note's **⋯** menu, or in ⌘K (type `history`), shows the versions of the
note this device kept, on a timeline: the oldest on the left, **Now** on the right. Each notch is a
version, and the taller it is, the more text changed since the one before. Drag along the timeline,
or click a notch, to go through them. With the keys, Left and Right move one version, Page Up and
Page Down five, and Home and End go to the oldest and to Now.

Above the text you see when the version was saved, on which device (**This device**, or **Another
device** with the start of its id, as the sync banners name it), why, and how many words changed.
**All versions** lists them newest first, grouped by day.

- **Changes since** compares the version with the note as it is now: lines added since show in
  green, lines removed in red and struck through, and in a line edited in place, the words.
  **This version** shows it as it was.
- **Restore this version** makes it the note again. The note as it was goes to the history first,
  and **Undo** right after the restore brings it back.
- **Copy text** copies the version as Markdown, to paste a part of it into the note.

Annoto keeps a version on its own:

- when you change a note that has stood still for 5 minutes (when you come back to it, or another
  device's edit arrives after a pause), so each stretch of editing leaves one;
- about once an hour while you keep editing without a pause;
- always before a [sync](sync.md) merge, an [import](import.md) that adds text to a day, a restore, or
  [your AI](ai.md#changes-by-your-ai) changes the note.

Old versions thin out: every one from the last day stays, then one an hour for a week, one a day
for a month, and one a week after; a note keeps at most 50. All versions together stay under 32 MB,
oldest first, each note keeping its newest. A version is kept compressed, so a long note's takes a
fifth of its size.

Versions stay on this device: they don't sync, so each device has its own history. A note in the
Trash keeps its history and has it back after **Restore**; deleted for good, its history goes too.
A version keeps the text, blocks and settings of the note, also the blocks a newer Annoto wrote, but
not its recordings and images: one you deleted shows as missing in a restored version.

## Links

A click on a web or mail link in a note opens it. To change one, select its words and press the link button in the bar.
A phone number written with its country code (`+39 0461 000 000`) calls with a tap on a phone.

Type `[[ or `@` and start typing a name: pick an object to link it, or create a new one on the
spot, as a Page or any of your types. The link shows as a chip with the object's icon and color.

Links work in both directions. The object you link to lists your note in **Linked references**,
with the line that mentions it. A property of kind Object counts too: it shows as "Linked as" and
the property's name.

**Unlinked mentions**, under Linked references, lists the notes that
name the object in plain text, without a link: its title as a whole word, outside code, links, web
addresses and a transcript's speaker names. A title of one word ("Plugins") counts only as you wrote
it, so everyday text in lower case stays out. It starts folded with how many there are. Open, each
note shows as a row (a meeting with its date) with its lines under it, the surest first: a
capitalised name in the middle of a sentence before a sentence that starts with it. A line written
twice in a note shows once. The first five notes show; **Show more** lists the rest.

- **Link** at the end of a line turns that mention into a link to the object. **Link all** on a
  note links each of its mentions; **Link all** next to the heading links every one. A toast offers
  **Undo**, which puts the notes back as they were unless you edited them since.
- **Ignore** (the ✕ at the end of a line) keeps that line out of the list; **Ignore this note** on
  a note's row keeps the whole note out. A toast offers **Undo**. What you ignore is kept on this
  computer and does not sync.

Link and Ignore show when you point at a line or reach it with Tab.

Each object in these lists, and an object embedded in a note, is one row: the type's icon, the
title, and at the end a meeting's date, a daily note's year when it is not this one, or the type
when it is not a Page. When titles share a start ("Finance · Budgeting", "Finance · Work"), that
start is lighter. ↑ and ↓ move between the rows, ↵ opens one, and **…** at the end of a row (or a
right-click on it) opens its menu: **Open in new tab**, **Add to favorites**, **Copy link** and
**Move to Trash**, as on its sidebar row.

**Related**, under them, lists up to five notes on the same subject as this one. It is not there when no note is close
enough, so many notes have none. Two notes are related by the words that set both apart from your other notes: common
words, days, months and the text of a template don't count, a person's full name counts once, and one word is not
enough. Notes it already links to, or that link to it, are left out. It starts folded, with the line of each note that
says why it is there. It is worked out on your device when you open the note. With [Search by
meaning](search-by-meaning.md) on, how alike two notes read counts as well: it finds more of them, also in other
words, and drops those that only share words.

**Rest on a link** in a text or a property to see what it leads to: its type and title, its first
properties and how its text starts. Move onto the card and click to open it; a key, a scroll or moving
away closes it. **⌘-click** (Ctrl-click on Windows and Linux) or a middle click opens any link to an
object in a new tab, in the lists under a note too.

## Tags

**Add tag** at the top of an object gives it a tag. The field stays open for the next one: Enter or a comma adds what
you typed, Backspace pressed twice in the empty field takes the last tag off, and a pasted `a, b, c` adds three. Once you have tags, they show in the sidebar:
a tag's page lists its objects and lets you rename it, change its color, merge it into another
tag or delete it. After any of these but the color, **Undo** in the toast that follows takes it back.

## Collections

A collection is a saved filter over your objects. **+** next to **Collections** in the sidebar
makes one: type its name, then pick what goes in it, such as Books, to-dos or every object. Captures
still in the [Inbox](#inbox) stay out until you file them, unless a filter asks about the Inbox.

Its **⋯** in the sidebar opens it in a new tab or deletes it, and **Undo** in the toast that follows
brings it back. Deleting a collection never deletes its objects.

**+** beside its views adds one of six kinds, as many of each as you like:

- **List**, **Table** and **Board**, which can also be grouped
- **Agenda**, by date
- **Timeline**, over 30 days
- **Gallery**, as cards that show what is inside: the open to-dos, the first lines, a meeting's time or a person's
  initials

**Filter** picks what goes in: objects or to-dos, by type, title, tags, dates, the inbox, or any
property of the type, with and/or groups. Dates can be filtered as "is overdue", "is today", "is
this week" or "within 7 days". **Sort** and **Group** order the rest.

In a table, **click a column's title** to sort by it, again for the other way round, and once more to
stop. The collection keeps the sort, and objects without a value come last.

You can write in the cells of a table too. Click a cell and move with the arrows; Enter, or typing, edits it. Then
Enter saves and goes down, Tab saves and goes right, and Esc cancels. ⌘Enter opens the row's object, and ⌘Z undoes
the last change while its **Undo** message shows. A to-do's text and a Daily note's title change only in their note.

To show a collection inside a note, choose **Collection view** in the `/` menu: it stays live as
your objects change. **Embed object** puts one object in a note, as a row that opens it.

## Inbox

The Inbox holds what you capture before you decide where it goes. Things land there from the
[launcher](launcher.md), from **Capture to Inbox** in search, from [dictation](dictation.md) when
no text field has the cursor, and from your AI.

You can also drop an image, an audio file or a web link on **Inbox** in the sidebar, whatever page is
open, or on the Inbox itself. A link shows its site first; click it to open it in your browser.

Go through it with the keyboard:

| Key | Does |
| --- | ---- |
| J / K | next and previous item |
| T | file it as an object of a type, then the next one |
| L | link it from another note |
| E | archive it |
| N | capture something new |
| ⌘Z / Ctrl+Z | undo |

**File as…** opens beside the capture and goes on to the next one after each choice, until you press Esc. In it, 1 to
9 pick the type on that row. In **Link to…**, what you type filters the notes,
digits too; ⌘1 to ⌘9 (Ctrl on Windows and Linux) pick a row, as do ↑, ↓ and ↵.

Undo, or **Undo** in the message that follows, takes the last step back whole: the item returns to
the Inbox with its type and properties as they were, and a link from another note leaves that note.

When the Inbox is empty, it says "Inbox zero".

## Search

⌘K (Ctrl+K on Windows and Linux) searches the titles and the text of all your notes. Notes whose
title matches come first; under a note found by its text, the words around the match show why. With
nothing typed it shows your recent objects, the open one aside, so ⌘K ↵ goes back to the note
before. To find notes that say it in other words too, turn on [Search by meaning](search-by-meaning.md).

The same box goes anywhere in Annoto and starts anything:

| Type | To |
| ---- | -- |
| `calendar`, `inbox`, `tasks`, `settings`… | Open that page |
| `today`, `tomorrow`, `friday`, `dec 12`, `2026-12-12` | Open that day's Daily note |
| `microphone`, `shortcuts`, `obsidian`… | Open the Settings section that holds it |
| A tag or a collection's name; `#` for tags alone | Open it |
| `new book Dune` | Make a Book titled Dune, with the cursor in its text (any of your types) |
| `dark`, `light` | Switch the theme |
| Anything else | Create an object with that title, or capture the text to today's note or to the Inbox |

**Keyboard shortcuts** there is the list of every shortcut.

⌘F (Ctrl+F) finds text in the open note, a daily note too. Every match is highlighted, with how
many there are; Enter and ⇧Enter go to the next and the previous one, and Esc puts the cursor on
the match you stopped at. The arrow at its left opens **Replace**: one match at a time, or
**Replace all**, which one ⌘Z undoes.

## Tabs

Objects open in tabs. ⌘T opens a new one, ⌘W closes it, and ⌘1 to ⌘9 jump to a tab (Ctrl on
Windows and Linux). ⌘-click or middle-click an item in the sidebar to open it in a new tab.

**⌘⇧T** brings back the tab you closed last, where it was, and again for the one before. Drag a tab
to move it. A middle click closes it, and a right click offers to close the others or the ones to
its right. From the keyboard, ← and → go along the tabs, ⌥← and ⌥→ move the one you are on.

Your tabs are still there after a restart, on this device. The first start of a day is on the
Home, with the tabs beside it; later the same day, Annoto opens where you were.

Each tab remembers where it has been. The arrows left of the tabs, ⌘[ and ⌘], or the mouse's back
and forward buttons go back and forward, as in a browser: follow a link, then come back to the
note you were in, at the line you were reading.
