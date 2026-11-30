# Objects, links and collections

In Annoto every note is an **object** with a **type**: a page, a person, a project, a book,
whatever you make a type for. The type gives it properties, so structure comes from what a thing
is, and you don't have to plan folders.

## Types

A new workspace has two built-in types: **Page** and **Daily Note**. The
[first-launch setup](getting-started.md#the-first-launch) can add Projects, People, Meetings and
Books.

Make your own in Settings › Types › **New type**: a name, an icon, a color and its properties.
A property is one of these kinds:

| Kind | Holds |
| ---- | ----- |
| Text | any text |
| Number | a number |
| Date | a day |
| Checkbox | yes or no |
| Label | one of the choices you list, such as Todo, Doing, Done |
| Object | a link to another object, of one type or of any type |

Each type can also have **templates** for new objects, and **contextual collections** that show
on every object of the type (see [Collections](#collections)). Built-in types can't be renamed
or deleted, but you can change their templates. A type that still has objects can't be deleted.

## Objects

⌘N (Ctrl+N on Windows and Linux), or **+** next to **Objects** in the sidebar, makes a new object:
pick its type. The sidebar lists your objects by type, with how many each type has.

An object page has three tabs:

- **Content**: its tags, its properties and the note itself. Under the note, **Linked references**
  shows every note that links here.
- **Properties**: the type's properties, to fill in.
- **Backlinks**: the objects that link here, with how many.

**Convert type** in the **⋯** menu changes an object's type. It carries over the properties the
two types share and tells you which values would be dropped.

## Links

Type `[[` or `@` and start typing a name: pick an object to link it, or create a new one on the
spot, as a Page or any of your types. The link shows as a chip with the object's icon and color.

Links work in both directions. The object you link to lists your note in **Linked references**,
with the line that mentions it. A property of kind Object counts too: it shows as "Linked as" and
the property's name.

## Tags

**Add tag** at the top of an object gives it a tag. Once you have tags, they show in the sidebar:
a tag's page lists its objects and lets you rename it, change its color, merge it into another
tag or delete it.

## Collections

A collection is a saved filter over your objects. **+** next to **Collections** in the sidebar
makes one. Show it in any of six views:

- **List**, **Table** and **Board**, which can also be grouped
- **Agenda**, by date
- **Timeline**, over 30 days
- **Gallery**, as cards with the first filled properties

**Filter** picks what goes in: objects or to-dos, by type, title, tags, dates, the inbox, or any
property of the type, with and/or groups. Dates can be filtered as "is overdue", "is today", "is
this week" or "within 7 days". **Sort** and **Group** order the rest.

To show a collection inside a note, choose **Collection view** in the `/` menu: it stays live as
your objects change. **Embed object** puts one object's card in a note.

## Inbox

The Inbox holds what you capture before you decide where it goes. Things land there from the
[launcher](launcher.md), from **Capture to Inbox** in search, from [dictation](dictation.md) when
no text field has the cursor, and from your AI.

Go through it with the keyboard:

| Key | Does |
| --- | ---- |
| J / K | next and previous item |
| T | file it as an object of a type |
| L | link it from another note |
| E | archive it |
| N | capture something new |
| ⌘Z / Ctrl+Z | undo |

When the Inbox is empty, it says "Inbox zero".

## Search

⌘K (Ctrl+K on Windows and Linux) searches the titles and the text of all your notes. With nothing
typed it shows your recent objects. From the same box you can create an object, or capture the
text to today's note or to the Inbox.

## Tabs

Objects open in tabs. ⌘T opens a new one, ⌘W closes it, and ⌘1 to ⌘9 jump to a tab (Ctrl on
Windows and Linux). ⌘-click or middle-click an item in the sidebar to open it in a new tab.
Annoto starts on the Home with one tab.
