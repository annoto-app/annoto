# Search by meaning

Search finds the words you type. Search by meaning also finds the notes that say it in other words, or in another
language: *retreat* finds the note about the **offsite**, and *broken boiler* the one that says *la caldaia perde
acqua*. It works in the desktop app, and it is off until you turn it on.

## Turn it on

Open **Settings › AI** and go to **Search by meaning**. **Download** gets a small model, 350 MB with the program that
runs it. **Stop** pauses the download and **Resume** goes on from there, also after a restart. Annoto checks the file
before it uses it. The model is EmbeddingGemma, made by Google: by downloading it you accept its
[Terms of Use](https://ai.google.dev/gemma/terms) and
[Prohibited Use Policy](https://ai.google.dev/gemma/prohibited_use_policy).

Then Annoto reads your notes, the last edited first. It reads only while you are not typing in Annoto, recording,
dictating or waiting for a summary, and Settings shows how far it is. Search works with what is read so far. On a
computer with a graphics chip 5,000 notes take under ten minutes; on the processor alone, a quarter of an hour on a
fast computer and more on an older one. Leave Annoto's window in view meanwhile: the system can pause it when the
window is hidden or the screen is locked. After that only the notes you change are read again, a few seconds after you
stop typing.

**Remove** deletes the model and what Annoto made of your notes with it. **Read again** starts the reading over.

## Where it helps

- **⌘K** (Ctrl+K on Windows and Linux): under the notes that hold your words, **By meaning** lists up to five that say
  it differently, each with the line that does. They come a moment after you stop typing, and never move the row you
  have chosen.
- **[Ask your notes](ask.md)** reads these notes too, so a question need not use your notes' words.
- **[Related](objects.md)**, under a note, also lists notes on the same subject that share no words with it.
- **[Tasks](daily-and-tasks.md#overdue)** guesses which note a to-do belongs to, also when they share no word. It guesses only
  when one note stands out, so many to-dos get no guess.
- **[An AI you connected](ai.md#search-by-meaning)** finds them with the same search.

It can be wrong both ways: a note that is only close can show, and a short or unusual one can be missed. A name, a code
or a number is still best found by typing it as it is written: the notes that hold it come first, as always.

## Everything stays on your computer

The model runs on your computer, on 127.0.0.1, and nothing you type or wrote leaves it. What it makes of each note is a
list of numbers, kept in Annoto's database beside your notes, about 6 KB for a typical note. It never syncs: each
computer reads its own copy. A note you delete takes its numbers with it, also when it only goes to the Trash.

## How it works

- Each paragraph, list item and table row is a **piece**, a long one cut at its sentences, a short one kept with its
  neighbours. The model turns each into a **vector**: 512 numbers that are close when two texts mean the same. It reads
  a piece with its note's title and type and the heading over it (`src/lib/meaning/pieces.ts`).
- Vectors are in the table `meaning_index` (`src/lib/db/MeaningRepo.ts`), a byte a number. A note is read again when it
  or its text changed since.
- `src-tauri/src/listen/meaning.rs` runs the model through llama.cpp and compares a question with every piece. The model
  stops after two minutes without use.
- `src/lib/meaning/rank.ts` says how near is near enough, and joins these notes with those the words found: two by
  meaning for each one by words, and first the notes both found.
- `src/lib/meaning/eval/` measures how well it finds, with the real model, on made-up notes in English and Italian. Run
  it when the model, the pieces or the ranking change.
