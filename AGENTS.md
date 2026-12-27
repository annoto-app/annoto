# Annoto: notes for coding agents

Annoto is a local-first notes app: React and TypeScript in `src/`, a Tauri v2 shell in Rust in `src-tauri/`, and a
small Node sync server in `server/`. Human contributors read [CONTRIBUTING.md](CONTRIBUTING.md); the same rules
apply to you.

## Layout

- `src/components/`: React views. `src/stores/`: app state. `src/lib/`: logic without UI (database, sync, editor,
  calendar, MCP tools). `src/preview/`: sample data for `?preview`.
- `src-tauri/src/`: what needs the operating system: meeting recording (`listen/`), the launcher, calendars, the
  local MCP server, sync's native side, self-updates.
- `server/`: `serve.ts` serves the web app and the end-to-end encrypted vault (`vault.ts`). It stores ciphertext only.
- `docs/`: user and self-hosting docs. `deploy/`, `Dockerfile`, `fly*.toml`, `scripts/deploy-fly.sh`: the server's
  packaging.

## Commands

| Check | Command |
| ----- | ------- |
| Lint | `npm run lint` |
| Type-check | `npx tsc -b` (not `tsc -p .`: the root tsconfig only references the others) |
| Tests | `npm test`, or `npx vitest run <path>` for one file |
| Timing checks (`*.perf.test.ts`, run alone) | `npm run test:perf` |
| Rust | `cargo test --manifest-path src-tauri/Cargo.toml` |
| The interface with sample data | `npx vite`, then `http://localhost:5173/?preview` |

Run lint, type-check and tests before you say a change is done.

## Rules

- A fix comes with a test that fails without it.
- No test depends on how fast the computer is: small fixtures, fake timers, and timing checks in `*.perf.test.ts`
  (CONTRIBUTING.md has the details). `.ts` tests run without a DOM unless they start with `// @vitest-environment jsdom`.
- Interface text names no operating system: "this computer", "the desktop app". Annoto runs on macOS, Windows
  and Linux.
- Everything in the repository is English. Test data is fictional.
- No telemetry, and no network call the README's Privacy section does not list.
- Design changes follow `.claude/skills/annoto-design/` (tokens, components, copy rules).
- A change people notice gets a note in its own file in `changelog.d/`. Only a release edits `CHANGELOG.md`.
- Commit messages: `type: what changes` (`feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, `ci`).
