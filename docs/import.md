# Markdown import

Bring in notes written elsewhere: a folder of Markdown files, an Obsidian vault, or an
[Annoto export](export.md). Import runs in the desktop app; the web app shows where to find it.
Annoto only reads the folder. It never changes, moves or deletes a file in it.

## Import a folder or a note

Open **Settings › Import** and choose **Choose folder…**, or **One note…** for a single `.md` file.
Annoto reads every note in the folder and its subfolders and shows what the import would do before
it writes anything:

- how many notes it brings in, and how many daily notes go to their day;
- how many images and audio files it copies;
- the types and properties it makes;
- the notes that are already in Annoto;
- what comes over differently: links to notes that aren't there, files a note can't show, front
  matter it couldn't read. Open a line to see the notes.

Choose **Import**. The page shows the progress; **Cancel** stops between two notes and keeps what
was imported. A large vault (thousands of notes) takes a moment to read; the app stays usable
meanwhile.

Hidden folders and files (`.obsidian`, `.trash`, `.git`) are skipped. A note over 5 MB and a file
over 25 MB stay out.

## Notes already in Annoto

A note is already in Annoto when it came from an Annoto export of an object you still have (its
`annoto-id`), or when an object of the same type has the same title. Importing the same folder twice
finds every note the second time. The preview counts them and asks what to do:

- **Leave them** (the default): the notes stay as they are in Annoto. Links from the other
  imported notes point to them.
- **Import copies**: each becomes a new object with the same title. A daily note adds its text to
  the end of the day you already have.

## How a note comes in

| In the file | In Annoto |
| --- | --- |
| File name, or `title:` in the front matter | The title. A first `# Heading` equal to the title is left out, since the title shows already. |
| `type: Project` | An object of that type. A type you don't have yet is made. |
| No `type`, no other front matter | A page |
| No `type`, but properties | A Note, a type the import makes: pages hold no properties |
| `2026-12-04.md` | The daily note of that day |
| `tags:` and `#tags` in the text | Tags. A `#tag` stays in the text too. |
| Any other front matter key | A property of the object's type, by that name |
| `[[Note]]`, `[[Note\|alias]]`, `[[Note#Heading]]` | A link to the imported note, or to an object you have with that title |
| `[text](Other%20note.md)` | A link to that note |
| `![[pic.png]]`, `![alt](pic.png)` | The image, copied into Annoto. Audio files become audio notes. |
| `![[Note]]` | The note embedded |
| `created:` | When the object was made |

A new property gets its kind from the values the notes give it: `true`/`false` is a checkbox, a
number a number, `2026-12-04` a date, `"[[Ada Lovelace]]"` an object link. Words that repeat across
the notes, like a status, become a label with those choices; anything else is text. A property the
type already has keeps its kind; a value that doesn't fit it (a word in a number property) goes to a
text property beside it, named `Status (text)`.

Pages and daily notes hold no properties. When a daily note has front matter, its keys open the
day's text as a list (`- mood: 7`), so nothing is lost. `aliases` find links and then go, as Annoto
has no aliases; `cssclasses` only styles a note in Obsidian.

The text keeps headings, bullet, numbered and task lists (`- [ ]`, `- [/]` doing, `- [x]` done, a
`📅 2026-12-04` due date, a `⏰ 09:30` time before it, a `🔁 every Monday` repeat), quotes, callouts, code blocks, dividers, tables,
`<details>` (a toggle, its `<summary>` the first line), bold, italic, strikethrough, `code`,
`==highlight==`, underline and links. A line break stays a line break, as in Obsidian.

What stays as text:

- a link to a note that is neither in the folder nor in Annoto, like `[[Old wiki page]]`;
- a link or embed of a file a note can't show: PDFs, videos, office documents;
- HTML, footnotes, math and Obsidian comments.

A callout (`> [!tip] Title`) becomes the nearest of Annoto's [three kinds](objects.md#callouts), open, with its title
as a first line in bold: `warning`, `caution`, `important`, `danger`, `failure` and `bug` are Attention, `question`,
`help` and `faq` are To confirm, `quote` is a quote, and any other is a Note.

## Round trip

An Annoto export imports back as the same notes: titles, types, properties, tags, links, to-dos,
tables, images and the day each was made. Imported into the workspace it came from, every note is found
already there.

## How it works

The desktop side (`src-tauri/src/import.rs`) shows the native dialogs, lists the folder and reads
only inside it. The app does the rest (`src/lib/import/`): `frontMatter.ts` reads the YAML,
`plan.ts` works out the preview, `importRun.ts` writes the objects, and the editor's Markdown reader
(`src/lib/editor/markdown/parseMarkdown.ts`, also used when you paste Markdown) turns the text into
blocks.
