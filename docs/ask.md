# Ask your notes

In the desktop app, press **⌘K** (Ctrl+K on Windows and Linux) and type a question, such as "Who
owns the offsite budget?" or "Cosa abbiamo deciso sul lancio?". Typed as a question (a question
mark, or words like *who*, *when* or *what* first), **Ask your notes** is the first row and ↵ asks;
otherwise it is under the actions. The answer comes in a few sentences, in the language of the
question. Under it are the notes it comes from, each with [the lines that say so](#check-the-answer):
↑↓ and ↵ open one, at that line. Change the question and
press ↵ to ask again; Esc goes back to the search.

**Ask by voice**: click the microphone at the end of the box, say the question and click it again:
the question is typed in, in place of what was there. Check it and press ↵. Holding the
[dictation](dictation.md) shortcut in the box works too, adding to what is typed. The speech is
turned into text on your computer, as with any dictation.

## Check the answer

The model can be wrong, and it can answer a question your notes don't answer. So each note is listed with the lines
closest to the answer, the words they share in bold: read them before you count on it. "Who pays for the brochure? —
Tobias" looks different above "**Tobias** needs the files in CMYK."

- **From your notes**: the answer's words are in these lines, in a note about what you asked.
- **Closest in your notes**: they are not, or the answer is that your notes don't say. These lines come nearest.
  An answer in another language than the notes can land here too, though it is right.

Annoto finds the lines by comparing words, on your computer; the model has no part in it. They show where to look.
They don't prove the answer right. Opening a note shows the line with a tint for a moment.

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
  that only says *retreat*. With [Search by meaning](search-by-meaning.md) on, it finds both, and
  notes in another language: the six are then chosen by words and by meaning together.
- The model is told to use only what those notes say, and to say so when they don't answer it.
- Questions about time ("what did I do last week?") have no words to find: the
  [Weekly review](weekly-review.md) answers those.

## How it works

- Finding the notes: `src/lib/ai/ask.ts` (the question's words, the best passages of each note) over
  the search index (`searchAny` in `src/lib/db/SearchRepo.ts`), joined with those found by meaning in
  `src/stores/meaningReads.ts`.
- The lines under the answer: `src/lib/ai/evidence.ts`.
- Asking: `notes_ask` in `src-tauri/src/listen/mod.rs`, with its prompt in
  `src-tauri/src/listen/ask.rs`. It keeps the model loaded for two minutes, so a follow-up is quick.
- The view: `src/components/search/useAskNotes.ts` and `AskAnswer.tsx`, in the ⌘K palette
  (`SearchPalette.tsx`). Ask by voice is dictation into the box (`fieldTarget` in
  `src/lib/dictation/targets.ts`).
