# Markdown export

Your notes leave Annoto as plain Markdown files. They open in Obsidian, in any text editor, and on
GitHub. Export runs in the desktop app; the web app shows where to find it.

## One object

Open the object and choose **Export as Markdown…** in its **···** menu, or press **⌘K** (Ctrl+K on
Windows and Linux) and type `export`. A daily note exports from ⌘K while its day is open. Pick
where to save the `.md` file. Its images and audio go into an `attachments` folder next to it.

## Everything

Open **Settings › Export** and choose **Export…**. Pick a folder: Annoto makes a new folder inside
it, `Annoto export YYYY-MM-DD` (numbered when one with that name is already there), so an export
never overwrites anything. The page shows the progress and, at the end, how many notes and files
it wrote.

```
Annoto export 2026-12-04/
  Page/Weekly review.md
  Project/Website relaunch.md
  Daily Note/2026-12-04.md
  attachments/shot-1b2c3d4e.png
```

- **One folder per type**, named after the type. Obsidian, VS Code and a file browser all read it
  the same way. An object can sit in many collections, so collections don't become folders.
- **File names** are the titles, with the characters that no file system or wikilink accepts
  (`/ \ : * ? " < > | # ^ [ ]`) replaced by `-`. Two objects with the same title in one folder
  become `Ideas.md` and `Ideas 2.md`; the older object keeps the bare name.
- **Daily notes** are named by their date: `2026-12-04.md`.
- **Saved files** (images, audio notes, meeting recordings) are copied once into `attachments/` and
  linked relatively. Their names keep the original name plus the start of the file's id, so two
  `image.png` never collide.

## What a note looks like

```markdown
---
title: Website relaunch
type: Project
tags:
  - work
created: 2026-12-01T09:00:00.000Z
updated: 2026-12-03T17:42:10.000Z
annoto-id: 088066a8-f441-4daf-8744-69f8eb5c1fd9
Status: Doing
Owner:
  - "[[Ada Lovelace]]"
---

Ship the new site before the spring campaign. [[Ada Lovelace]] owns design.

## Next steps

- [ ] Hero copy for the homepage 📅 2026-12-02
- [/] Review the new navigation
- [x] Pick the analytics provider

![Homepage sketch](../attachments/sketch-1b2c3d4e.png)
```

- **Front matter**: title, type, tags, created and updated times, the object's id, then each
  property by its name. Checkbox properties are `true`/`false` (`doing` stays a word), object
  properties are lists of `[[links]]`. A property named like one of Annoto's own keys gets a number
  (`tags 2`).
- **Links** stay wikilinks. When the file name differs from the title, the title is the alias:
  `[[Q3 - Q4 plan|Q3 / Q4 plan]]`. When two types hold the same name, the link names the folder:
  `[[Project/Atlas|Atlas]]`. A link to a deleted object keeps its text.
- **To-dos** are `- [ ]` open, `- [/]` doing (the Obsidian Tasks convention) and `- [x]` done. A due
  date is written as `📅 YYYY-MM-DD`, which the Obsidian Tasks plugin reads. A time comes right
  before it, as `⏰ 09:30`, so the date and repeat stay at the end of the line where Tasks looks.
- **Text**: headings, bullet and numbered lists, quotes, code blocks with their language, dividers,
  bold, italic, strikethrough, `code`, `==highlight==`, underline (`<u>`), links and line breaks.
  Characters Markdown or Obsidian would read as syntax (`*`, `#tag`, `$`, `[`…) are escaped.
- **Tables** are GitHub-flavoured Markdown tables, which Obsidian reads too: the first row is the
  header, a cell's lines are joined with `<br>`, and a merged cell from a pasted table spreads into
  empty ones.
- **Toggles** are HTML's `<details>`, with the first line in `<summary>`: GitHub and Obsidian
  show them closed, as a line you click to open. Which toggles are open is each device's own, so the
  export never writes `open`.
- **Callouts** are written as Obsidian and GitHub write them: `> [!note]`, `> [!warning]` for Attention and
  `> [!question]` for To confirm. Elsewhere they read as quotes.
- **Note blocks** become readable Markdown: a checklist is its name over its to-dos; a decision
  lists each option with its pros and cons and marks the chosen one; a tracker is
  `**Water**: 3 / 8`; a link card is a link with its description. An embedded object is a link, an
  embedded collection its name.
- **Meeting recordings** keep the audio, the summary, the key moments and the transcript, folded
  in an Obsidian callout.

## How it works

The Markdown is made in the app (`src/lib/export/`): `markdown.ts` turns the editor's document
into Markdown, `note.ts` writes the front matter, `fileNames.ts` makes the names and
`exportRun.ts` lays out the folder. The desktop side (`src-tauri/src/export.rs`) shows the native
save and folder dialogs and writes only inside the folder chosen there.

## Import

An export imports back with **Settings › Import**: `annoto-id` recognizes a note that already
exists, `type` and the property names map back to the type's properties. See
[Markdown import](import.md).
