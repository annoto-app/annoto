# Contributing

Thanks for helping. Annoto is alpha and moves fast, so **agree on a large change before you build
it**: share the idea in [Discussions](https://github.com/annoto-app/annoto/discussions) (Ideas), or
comment on its issue. A small fix can go straight to a pull request.

## Set up

You need [mise](https://mise.jdx.dev) (it installs Node 26 from `mise.toml`), Rust, and the
[Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your system.

```bash
mise install
npm ci
npm run tauri dev     # the desktop app
```

The first Rust build downloads the speech engine's libraries (`scripts/sherpa-onnx-libs.sh`).

To work on the interface without the desktop shell, run `npx vite` and open
`http://localhost:5173/?preview`. It runs the app in a browser with sample data.

## Before a pull request

These are the checks CI runs:

```bash
npm run lint
npx tsc -b
npm test
cargo test --manifest-path src-tauri/Cargo.toml
```

- **Tests come with the change.** A fix includes a test that fails without it.
- **Small pull requests.** One change each, with a description of what it does and how you tested it.
- **Commit messages** follow `type: what changes`, with `feat`, `fix`, `refactor`, `docs`, `test`,
  `chore`, `perf` or `ci` as the type.
- **Interface text** names no operating system ("this computer", "the desktop app"), because
  Annoto runs on macOS, Windows and Linux.

## AI tools

You can use them. Say which ones in the pull request, and how much of the change they wrote. You
must understand every line you submit and be able to explain how it fits the rest of Annoto. Read
and trim AI-written text in issues and discussions before you post it.

## Reporting a bug

Open an issue: the form asks for the version (Settings shows it), where it happens, and what you
did. Questions and setup help go to [Discussions](https://github.com/annoto-app/annoto/discussions)
(Q&A). For a security problem, follow [SECURITY.md](SECURITY.md) instead.

Everyone here follows the [Code of Conduct](CODE_OF_CONDUCT.md). By contributing you agree that your
work is released under the [MIT License](LICENSE).
