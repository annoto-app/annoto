# Dictation

Dictation runs on your computer, with the same two models as [meeting recording](recording.md). Hold **⌘⇧D** (Ctrl+Shift+D on Windows and Linux; change it in
**Settings › Dictation** or **Settings › Keyboard**), speak, let go: what you said is typed where
the cursor is, in a note or in any text field. With no cursor anywhere, it becomes an Inbox entry.
A tap instead of a hold keeps listening until the next press (5 minutes at most); Esc drops it.
One undo takes the whole dictated text away. In a note you can also type `/dictate`.

On macOS **fn** (🌐) on its own works too: in Settings › Keyboard click the Dictate shortcut and
press fn. Hold it to talk; fn with another key (fn+← is Home) drops what it started. If tapping fn
also opens the emoji picker or switches the input source, set System Settings › Keyboard › "Press
🌐 key to" to Do Nothing. In other apps fn is heard only with Annoto allowed under Accessibility.

The text is cleaned up on your computer:

- Sounds like "ehm" or "um" go, punctuation comes, and a self-correction ("alle 3, anzi alle 4")
  keeps only the correction. A spoken list becomes a list.
- Names are spelled the way you write them: add words in **Settings › Dictation › Dictionary**.
  Titles in your workspace that read as names (people, projects) count too.
- A dictated request ("write an email to Ines saying…") is written down, never carried out.
- The first letter fits the cursor: lowercase in the middle of a sentence, a capital after a full
  stop.

## Edit by voice

Select text, then hold the shortcut (or click the microphone in the selection's
toolbar) and say what to do with it: "make it shorter", "translate it into English", "turn it into
a list". The selection is replaced with the result, as one undo step. In a note you
[see what changed](rewrite.md#see-what-changed), and can say another change right away. Links to
notes and dates in the selection are kept. If you change the selected text while it listens, nothing
is replaced and the result is shown to copy. To type the instruction instead, use
[Rewrite](rewrite.md) (⌘J).

## In any app (macOS and Windows)

Turn on **Settings › Dictation › Dictate in any app** and the same shortcut
types into the app in front, with a small panel showing what is happening. Annoto pastes the text
and then puts back the text your clipboard held. The writing fits the app: casual in chat apps,
full sentences in mail apps, notes elsewhere.

- **macOS**: to paste for you Annoto needs **Accessibility** in System Settings › Privacy & Security;
  without it, the text is copied for you to paste with ⌘V.
- **Windows**: nothing to allow. An app running as administrator doesn't take Annoto's typing; there
  the text is copied for you to paste with Ctrl+V.

When the writing model can't help (not downloaded yet, busy with a meeting summary, or its answer
added words that were not said), the text goes in with only the sure fixes and says so. When the
place you dictated into was closed meanwhile, the text stays on screen to copy.

## How it works


- The recorder started with `--dictate` (`src-tauri/src/listen/dictate.rs`): microphone only,
  nothing written to disk, the speech decoded whole when you let go.
- The writing pass (`src-tauri/src/listen/tidy.rs`) runs Qwen3.5-2B with your words and a few
  worked examples — on every computer, as the larger summary model takes seconds a sentence.
  Fixes that need no model (`src-tauri/src/listen/polish.rs`) run around it.
  The model starts when you start speaking and stays loaded for two minutes.
- Dictation in other apps is `src-tauri/src/anywhere.rs`; the window side is
  `src/stores/useDictationStore.ts`, `src/lib/dictation/` and `src/components/dictation/`.
- To measure the quality after a prompt or model change, run the end-to-end check (macOS `say`
  voices through both models): `ANNOTO_TEST_MODEL=<speech dir> ANNOTO_TEST_LLM=<summary dir>
  cargo test --lib eval -- --ignored --nocapture` in `src-tauri`.
