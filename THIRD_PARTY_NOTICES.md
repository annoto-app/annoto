# Third-party notices

Annoto is MIT-licensed ([LICENSE](LICENSE)). It is built on the work below, each under its own
license.

## Models (downloaded on first use)

Annoto downloads these models from their publishers' pages when you turn on meeting recording, and the last one
when you turn on [search by meaning](docs/search-by-meaning.md).
They are not part of the installer. Each download is checked against a pinned SHA-256 hash
(`src-tauri/src/listen/model.rs`).

| Model | Use in Annoto | Author | License |
| ----- | ------------- | ------ | ------- |
| [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), int8 ONNX conversion by [csukuangfj](https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8) | Speech to text | NVIDIA | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Silero VAD](https://github.com/snakers4/silero-vad) | Finds where speech starts and stops | Silero Team | MIT |
| [Qwen3.5-2B](https://huggingface.co/Qwen/Qwen3.5-2B), GGUF by [Unsloth](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF) | Meeting summaries | Qwen Team, Alibaba Cloud | Apache-2.0 |
| [EmbeddingGemma 300M](https://huggingface.co/google/embeddinggemma-300m), GGUF by [ggml-org](https://huggingface.co/ggml-org/embeddinggemma-300M-GGUF) | Search by meaning | Google | [Gemma Terms of Use](https://ai.google.dev/gemma/terms) |

Gemma is provided under and subject to the Gemma Terms of Use found at <https://ai.google.dev/gemma/terms>, which
include its [Prohibited Use Policy](https://ai.google.dev/gemma/prohibited_use_policy). They are not an open-source
license. Annoto shows both before the download, and does not hand the model on: each computer gets it from Hugging Face.

Annoto uses the Parakeet model as published, quantized to int8 by the conversion above. It does not
change the model's weights.

## Native programs and libraries

| Project | Use in Annoto | License |
| ------- | ------------- | ------- |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | Runs the speech models (linked into the app) | Apache-2.0 |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | Inside sherpa-onnx's libraries | MIT |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) (`llama-server`) | Runs the summary model and the search model (downloaded on first use) | MIT |
| [Tauri](https://tauri.app) | Desktop shell | Apache-2.0 or MIT |
| [sonora](https://github.com/dignifiedquire/sonora) | Echo removal (WebRTC audio processing) | BSD-3-Clause |
| [unsafe-libopus](https://github.com/DCNick3/unsafe-libopus) | Opus audio encoding | BSD-3-Clause |
| [rust-webm](https://github.com/DiamondLovesYou/rust-webm) | WebM recording files | MPL-2.0 (source unchanged, on crates.io) |
| [SQLite](https://sqlite.org) and [sqlite-wasm](https://github.com/sqlite/sqlite-wasm) | Database | Public domain / Apache-2.0 |

## Fonts

All three are under the [SIL Open Font License 1.1](https://openfontlicense.org), bundled through
[Fontsource](https://fontsource.org).

- **Apfel Grotezk** by Collletttivo
- **Hanken Grotesk** by Alfredo Marco Pradil
- **JetBrains Mono** by JetBrains

## Everything else

The other npm and Cargo dependencies are under permissive licenses (MIT, Apache-2.0, BSD, ISC,
MPL-2.0, Zlib, Unicode-3.0, CDLA-Permissive-2.0). `package-lock.json` and `src-tauri/Cargo.lock` list each one with its version; their
license texts ship inside each package.
