# Rewrite

Select text in a note and press **⌘J** (Ctrl+J on Windows and Linux), or open the selection's bar
and click **Rewrite**. Pick a ready-made rewrite or type what you want, then press ↵:

- **Fix spelling and grammar**, **Make it shorter**, **Make it clearer**, **Translate into English**
- **Turn into a list**, or **Turn into to-dos**: each item becomes a to-do, so it shows in Tasks
- anything you type, such as "in Italian", "more formal" or "a title for this"

The answer takes the place of the selection and stays selected, so you can read it, rewrite it
again or press ⌘Z to get the text back. It keeps the text's language unless you ask for another.
Esc, or a click elsewhere before the answer comes, leaves the text as it was.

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
- The model call is the same as [Edit by voice](dictation.md#edit-by-voice): `dictation_edit` in
  `src-tauri/src/listen/mod.rs`, with its prompt in `src-tauri/src/listen/tidy.rs`.
