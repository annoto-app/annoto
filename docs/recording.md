# Recording meetings

**Join** on a meeting in a Daily note opens the call, opens the meeting's note and records it;
**Record** at the top of any Meeting note does the same by hand. Annoto hears your microphone (with
WebRTC's echo cancellation, so the call coming out of your speakers is not heard twice) and what the
computer plays — the others in Meet, Zoom or Teams. While it records, a capsule at the top of the
note shows the time and both sides' voices, and the note's right column shows the transcript as it
is said, as **You** and **Others**, while you write your own notes. **Stop**, or 3 quiet minutes
after the meeting's end, puts one recording card at the end of the note: the audio (Opus in WebM)
with its waveform and, folded in the same card, the transcript in turns. The right column then shows
a summary — what was decided and who does what — and the key moments; a moment's time plays the
audio from there. What you promised someone in the meeting then shows on the Home, under that person
(see [Promises from your meetings](home.md#promises-from-your-meetings)).

As the recording plays, the transcript opens (unless you closed it) and the turn you are hearing is
lit. The waveform shows how loud each stretch of the meeting was, so talk and pauses stand apart; it
is coloured by who is speaking, You or Others, and what is still to hear is fainter. Drag along it,
or rest the pointer on it, to read what was said there. Click a turn's time to play from that point.
The transcript follows the audio inside its own box; scroll it yourself and it stays where you put
it until you press **Back to now**. From the keyboard, Tab reaches the waveform (arrows move 5
seconds, Home and End go to either end, Space plays or pauses) and the turn times (up and down
arrows move between them). ⌘F (Ctrl+F) finds words in the transcript, also in the live one while the
meeting runs, and in the summary. Recordings made before Annoto kept the time of each line have no speaker
colours, and their turns start at the minute written beside them. A recording made before Annoto
kept the waveform has it read from its audio when you open the note, up to an hour long; a longer
one shows a flat line.

## Everything stays on your computer

The transcription is NVIDIA's open Parakeet TDT 0.6B v3 run by
sherpa-onnx: 25 European languages, Italian and English among them, detected by themselves. Its
files (about 670 MB) are downloaded once, in the background, the first time Annoto starts — a
recording made before they arrive keeps its audio and is transcribed when it stops, if the model
has come by then. The summary is written by Qwen3.5-4B (about 2.7 GB, 3.4 GB of memory while it
writes) on a computer whose graphics chip llama.cpp can use and with 16 GB of memory or more, and
by Qwen3.5-2B (about 1.3 GB) elsewhere: on the processor alone the larger one would fall behind the
meeting. llama.cpp's `llama-server` runs it, downloaded after the speech model (the 2B first, which
also cleans up dictation) and started only while it writes, listening on 127.0.0.1; it is written
in parts every 5 minutes while the meeting runs and merged at the stop. **Settings › Meeting
recording** shows which model this computer runs and why.
No audio and no text leave the computer.

### The language

The speech engine tells the language from the sound of each line alone, and cannot be told it: a
short "Ma dai" comes out as English words. So Annoto reads a line under 4 seconds together with a
few seconds of what was said before it, in the meeting's language, and keeps only the line's own
words. Short lines said just before the language is clear are read again as soon as it is, so a line
of the live transcript may change once. In a call each side may keep to its own language. The
summary is written in the language most of the meeting was in. There is no language to choose, and a
meeting that moves to English is followed.

## What you need

The call is heard on macOS 14.6+ (the first time, macOS asks for the microphone
and for system audio recording), on Windows, and on Linux through PulseAudio or PipeWire. Tell the
others you're recording. **Settings › Meeting recording** shows both downloads, asks for the microphone and the
call audio before a meeting, and tests both in five seconds.

## How it works

The recorder is Annoto itself started with `--listen` (`src-tauri/src/listen/recorder.rs`), so a
crash there never takes the app down; the meeting's language is kept by
`src-tauri/src/listen/primer.rs`, the downloads are `src-tauri/src/listen/model.rs`, the summary
engine `src-tauri/src/listen/summary.rs`, and the window side is `src/stores/useListenStore.ts`,
`src/components/meeting/` and the recording block `src/lib/editor/MeetingRecordingNode.ts`.
`ANNOTO_TEST_MODEL=<speech model folder> ANNOTO_TEST_LLM=<summary folder> cargo test` also runs the
tests that need the models. To measure a meeting's quality after a change to the speech settings, a
prompt or the model, run `cargo test --lib eval_meeting -- --ignored --nocapture` in `src-tauri`
with the same two variables (macOS): a fictional meeting spoken by `say` gives the transcript's word
error rate and how many lines it was cut into, then three summaries and which of the meeting's facts
each kept.

Building downloads sherpa-onnx's static libraries (~21 MB on macOS and Linux, ~123 MB on Windows)
from its GitHub release. CI and releases fetch them with `scripts/sherpa-onnx-libs.sh`, which checks
each against a pinned sha256, and point `SHERPA_ONNX_ARCHIVE_DIR` at them; do the same to build
offline or checked: `scripts/sherpa-onnx-libs.sh ~/.cache/sherpa-onnx osx-arm64` then
`SHERPA_ONNX_ARCHIVE_DIR=~/.cache/sherpa-onnx npm run tauri dev`.
