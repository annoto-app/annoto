# Rewrite

Select text in a note and press **⌘J** (Ctrl+J on Windows and Linux), or open the selection's bar
and click **Rewrite**. Pick a ready-made rewrite or type what you want, then press ↵:

- **Fix spelling and grammar**, **Make it shorter**, **Make it clearer**, **Translate into English**
- **Turn into a list**, or **Turn into to-dos**: each item becomes a to-do, so it shows in Tasks
- anything you type, such as "in Italian", "more formal" or "a title for this"

The answer takes the place of the selection. It keeps the text's language unless you ask for another.
Esc, or a click elsewhere before the answer comes, leaves the text as it was.

## See what changed

In a note, the words that came are marked in green and the ones that went in red, struck through, in the text itself.
A bar under it names the facts to look at: **Left out 250 mg** when a number or a name is gone, **New 3%** when one
appeared that was not there. The model can drop or invent one, most of all when you ask for something shorter.

- **Keep** it, or write on: that keeps it too, and the marks go. So does Esc or a click elsewhere.
- **Undo** (⌘Z, Ctrl+Z on Windows and Linux) brings your text back in one step.
- **Again** (or ⌘J) opens Rewrite on the new text.

When too little of the text is left to compare word by word, as after a translation, only the numbers are compared. A
small number written as a word ("3 weeks", "three weeks") doesn't count as a change. Names are the words with a
capital inside a sentence, so a name that opens one is not noticed; the marks in the text still show it.

## Everything stays on your computer

Rewrite uses the writing model that comes with [meeting recording](recording.md) and also cleans up
[dictation](dictation.md): Qwen3.5-2B, run by llama.cpp on 127.0.0.1. Nothing you select leaves the
computer. Until the model is downloaded (**Settings › Meeting recording**), the bar says so. Rewrite
is in the desktop app only; in a browser, the bar doesn't offer it. While a meeting summary is being
written, the model is busy and Rewrite says so: try again when it is done.

The selection goes to the model as text, one line per block, with links to objects as `[[Title]]`
and dates as `📅 2026-12-10`: the ones the answer keeps come back as the same link or date. Web
links and formatting inside the selection come back as plain text. The answer is read as Markdown,
so lists, to-dos and **bold** come back as such.

## How it works

- The panel is `src/components/doc-editor/RewritePanel.tsx`, opened from the selection bar
  (`SelectionBar.tsx`) or ⌘J (`DocEditor.tsx`).
- `src/lib/ai/rewrite.ts` holds the ready-made rewrites and puts the answer in, as one undo step.
- What changed: `src/lib/editor/rewriteReview.ts` marks the words, `src/lib/ai/rewriteFacts.ts` compares the numbers and
  names, and `RewriteReviewBar.tsx` is the bar. No model takes part in it.
- The model call is the same as [Edit by voice](dictation.md#edit-by-voice): `dictation_edit` in
  `src-tauri/src/listen/mod.rs`, with its prompt in `src-tauri/src/listen/tidy.rs`.
