# Ask your notes

In the desktop app, press **⌘K** (Ctrl+K on Windows and Linux) and type a question, such as "Who
owns the offsite budget?" or "Cosa abbiamo deciso sul lancio?". Typed as a question (a question
mark, or words like *who*, *when* or *what* first), **Ask your notes** is the first row and ↵ asks;
otherwise it is under the actions. The answer comes in a few sentences, in the language of the
question, with the notes it comes from listed under it: ↑↓ and ↵ open one. Change the question and
press ↵ to ask again; Esc goes back to the search.

**Ask by voice**: click the microphone at the end of the box, say the question and click it again:
the question is typed in, in place of what was there. Check it and press ↵. Holding the
[dictation](dictation.md) shortcut in the box works too, adding to what is typed. The speech is
turned into text on your computer, as with any dictation.

## Everything stays on your computer

The answer is written by the writing model that comes with [meeting recording](recording.md):
Qwen3.5-4B on a computer with a graphics chip llama.cpp can use and 16 GB of memory, Qwen3.5-2B
elsewhere, run by llama.cpp on 127.0.0.1. Nothing you ask and none of your notes leave the computer,
and nothing is sent to an AI service. Until the model is downloaded (**Settings › Meeting
recording**), Ask says so. While a meeting summary is being written, the model is busy: ask again
when it is done. In a browser, Ask is not offered.

## What it reads

Ask reads the notes that hold the words of your question, the way ⌘K's search finds them: the six
that match best, a note whose title matches first, and from each only the parts that hold those
words (about 900 characters), with its title, type and the day it changed. Meeting transcripts and
summaries count, as they are in the note. So:

- Use the words your notes use. "When is the offsite?" finds a note that says *offsite*, not one
  that only says *retreat*.
- The answer names only what those notes say. When they don't answer it, it says so, and lists the
  notes it read so you can look yourself.
- Questions about time ("what did I do last week?") have no words to find: the
  [Weekly review](weekly-review.md) answers those.

## How it works

- Finding the notes: `src/lib/ai/ask.ts` (the question's words, the best passages of each note) over
  the search index (`searchAny` in `src/lib/db/SearchRepo.ts`).
- Asking: `notes_ask` in `src-tauri/src/listen/mod.rs`, with its prompt in
  `src-tauri/src/listen/ask.rs`. It keeps the model loaded for two minutes, so a follow-up is quick.
- The view: `src/components/search/useAskNotes.ts` and `AskAnswer.tsx`, in the ⌘K palette
  (`SearchPalette.tsx`). Ask by voice is dictation into the box (`fieldTarget` in
  `src/lib/dictation/targets.ts`).
