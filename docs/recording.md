# Recording meetings

**Join** on a meeting in a Daily note opens the call, opens the meeting's note and records it;
**Record** at the top of any Meeting note does the same by hand. Annoto hears your microphone (with
WebRTC's echo cancellation, so the call coming out of your speakers is not heard twice) and what the
computer plays — the others in Meet, Zoom or Teams. While it records, a capsule at the top of the
note shows the time and both sides' voices, and the note's right column shows the transcript as it
is said, as **You** and **Others**, while you write your own notes. **Stop**, or 3 quiet minutes
after the meeting's end, puts one recording block at the end of the note: the audio (Opus in WebM)
and, folded under it, the transcript in turns. The right column then shows a summary — what was
decided and who does what — and the key moments; a moment's time plays the audio from there.

Everything stays on the computer. The transcription is NVIDIA's open Parakeet TDT 0.6B v3 run by
sherpa-onnx: 25 European languages, Italian and English among them, detected by themselves. Its
files (about 670 MB) are downloaded once, in the background, the first time Annoto starts — a
recording made before they arrive keeps its audio and is transcribed when it stops, if the model
has come by then. The summary is Qwen3.5-2B (Q4_K_M, about 1.3 GB) run by llama.cpp's
`llama-server`, downloaded after the speech model and started only while it writes, listening on
127.0.0.1; it is written in parts every 5 minutes while the meeting runs and merged at the stop.
No audio and no text leave the computer. The call is heard on macOS 14.6+ (the first time, macOS asks for the microphone
and for system audio recording), on Windows, and on Linux through PulseAudio or PipeWire. Tell the
others you're recording. **Settings › Meeting recording** shows both downloads, asks for the microphone and the
call audio before a meeting, and tests both in five seconds.

The recorder is Annoto itself started with `--listen` (`src-tauri/src/listen/recorder.rs`), so a
crash there never takes the app down; the downloads are `src-tauri/src/listen/model.rs`, the summary
engine `src-tauri/src/listen/summary.rs`, and the window side is `src/stores/useListenStore.ts`,
`src/components/meeting/` and the recording block `src/lib/editor/MeetingRecordingNode.ts`.
`ANNOTO_TEST_MODEL=<speech model folder> ANNOTO_TEST_LLM=<summary folder> cargo test` also runs the
tests that need the models.

## Dictation

Dictation uses the same two models. Hold **⌘⇧D** (Ctrl+Shift+D on Windows and Linux; change it in
**Settings › Dictation** or **Settings › Keyboard**), speak, let go: what you said is typed where
the cursor is, in a note or in any text field. With no cursor anywhere, it becomes an Inbox entry.
A tap instead of a hold keeps listening until the next press (5 minutes at most); Esc drops it.
One undo takes the whole dictated text away. In a note you can also type `/dictate`.

The text is cleaned up on your computer:

- Sounds like "ehm" or "um" go, punctuation comes, and a self-correction ("alle 3, anzi alle 4")
  keeps only the correction. A spoken list becomes a list.
- Names are spelled the way you write them: add words in **Settings › Dictation › Dictionary**.
  Titles in your workspace that read as names (people, projects) count too.
- A dictated request ("write an email to Ines saying…") is written down, never carried out.
- The first letter fits the cursor: lowercase in the middle of a sentence, a capital after a full
  stop.

**Edit by voice.** Select text, then hold the shortcut (or click the microphone in the selection's
toolbar) and say what to do with it: "make it shorter", "translate it into English", "turn it into
a list". The selection is replaced with the result, as one undo step.

**In any app (macOS).** Turn on **Settings › Dictation › Dictate in any app** and the same shortcut
types into the app in front, with a small panel showing what is happening. Annoto pastes the text
and then puts back what your clipboard held. To paste for you it needs **Accessibility** in System
Settings › Privacy & Security; without it, the text is copied for you to paste. The writing fits the
app: casual in chat apps, full sentences in mail apps, notes elsewhere.

When the writing model can't help (not downloaded yet, busy with a meeting summary, or its answer
added words that were not said), the text goes in with only the sure fixes and says so. When the
place you dictated into was closed meanwhile, the text stays on screen to copy.

How it works:

- The recorder started with `--dictate` (`src-tauri/src/listen/dictate.rs`): microphone only,
  nothing written to disk, the speech decoded whole when you let go.
- The writing pass (`src-tauri/src/listen/tidy.rs`) runs the summary model with your words and a
  few worked examples. Fixes that need no model (`src-tauri/src/listen/polish.rs`) run around it.
  The model starts when you start speaking and stays loaded for two minutes.
- Dictation in other apps is `src-tauri/src/anywhere.rs`; the window side is
  `src/stores/useDictationStore.ts`, `src/lib/dictation/` and `src/components/dictation/`.
- To measure the quality after a prompt or model change, run the end-to-end check (macOS `say`
  voices through both models): `ANNOTO_TEST_MODEL=<speech dir> ANNOTO_TEST_LLM=<summary dir>
  cargo test --lib eval -- --ignored --nocapture` in `src-tauri`.

Building downloads sherpa-onnx's static libraries (~21 MB on macOS and Linux, ~123 MB on Windows)
from its GitHub release. CI and releases fetch them with `scripts/sherpa-onnx-libs.sh`, which checks
each against a pinned sha256, and point `SHERPA_ONNX_ARCHIVE_DIR` at them; do the same to build
offline or checked: `scripts/sherpa-onnx-libs.sh ~/.cache/sherpa-onnx osx-arm64` then
`SHERPA_ONNX_ARCHIVE_DIR=~/.cache/sherpa-onnx npm run tauri dev`.
