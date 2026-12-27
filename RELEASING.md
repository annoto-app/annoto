# Releasing Annoto

**Rule of the project: every milestone ships a release.** When a milestone is done, green and worth
running, cut a versioned release. The milestone *is* the trigger.

## Versioning

[Semantic Versioning](https://semver.org). Before 1.0 the shape is `0.MINOR.PATCH`, and every
`0.x` release is alpha: things can still move. A milestone opens the next `MINOR`; a fix to a
release ships as the next `PATCH`.

**Every release has a new, higher version.** The app updates itself by comparing its own version
with the newest release's (`src-tauri/src/updates.rs`), so two releases with the same number look
the same to it, and the second never reaches anyone.

The git tag is the version with a `v` in front: version `0.2.0` → tag `v0.2.0`. Keep the version
strictly `x.y.z`: Windows (WiX/MSI) and macOS bundlers reject `-alpha` or `+build` parts.

### Where the version lives

The number is in four places that must agree:

- `src-tauri/tauri.conf.json` → `version`: **source of truth** (the bundled app's version)
- `package.json` → `version`
- `src-tauri/Cargo.toml` → `version`
- `src/lib/mcp/protocol.ts` → `SERVER_INFO.version` (what the AI client sees from Annoto's MCP server)

> ponytail: bumping four places by hand is fine at this cadence. Add a `scripts/bump.mjs` only
> when it becomes a chore.

## Cutting a release

1. **Be green.** `main` passes CI (lint, type-check, tests, Rust build on three systems).
2. **Update the changelog.** Move the notes in [changelog.d/](changelog.d/README.md), and any
   `## [Unreleased]` items, into a new `## [x.y.z] — YYYY-MM-DD` section in
   [CHANGELOG.md](CHANGELOG.md), then delete those files (its README stays). The app shows that section as
   **What's new** after the update; a test fails when the version has none.
3. **Bump the version** in the four places above (`npm version x.y.z --no-git-tag-version` also updates
   `package-lock.json`; a Rust build updates `src-tauri/Cargo.lock`).
4. **Commit:** `chore(release): v0.2.0`.
5. **Tag and push:**
   ```bash
   git tag v0.2.0
   git push origin main --tags
   ```
6. **CI does the rest.** The `Release` workflow builds macOS (universal), Windows and Linux
   installers, signs them with the updater key, and publishes them with `latest.json` as the
   repository's latest GitHub Release. Running copies of Annoto offer the update at their next start.
   It also pushes the sync server image, `ghcr.io/annoto-app/annoto-server` with the tags `x.y.z`,
   `x.y` and `latest`, and attaches `deploy/compose.yml` and `deploy/example.env` to the release.
7. **Verify** that the three systems' installers, `latest.json`, `compose.yml` and `example.env` are
   attached, and edit the automatic notes if needed. A release that changes the server, or needs a
   step from self-hosters, says so at the top of its notes (docs/self-hosting/upgrading.md promises it).

The first release that pushes the image creates the `annoto-server` package as private. Make it
public once: the organization's **Packages** tab › `annoto-server` › **Package settings** ›
**Change visibility**. Until then `docker pull` asks for a login.

## Updater key

The app installs only updates signed by the key whose public half is in
`src-tauri/tauri.conf.json` → `plugins.updater.pubkey`. The release workflow signs with the private
half, read from two repository secrets:

| Secret | Value |
| ------ | ----- |
| `TAURI_SIGNING_PRIVATE_KEY` | the contents of the private key file |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | its password |

**Losing the private key strands every installed copy:** they can no longer update, and people
have to download the next version by hand. Keep a backup of the key file and its password outside
this computer. To make a new pair: `npx tauri signer generate -w ~/.tauri/annoto-updater.key`, then
put the new public key in `tauri.conf.json` and the private one in the secrets.

The address the app checks is `plugins.updater.endpoints` in the same file:
`https://github.com/annoto-app/annoto/releases/latest/download/latest.json`. The repository must be
public, because the app cannot read a private repository's releases.

On Linux only the AppImage updates itself; a `.deb` install updates through a new download.

## Not yet wired

- **Code signing and notarization.** Installers are not code-signed: macOS asks to confirm in
  System Settings › Privacy & Security ("Open Anyway"), Windows in SmartScreen ("More info › Run
  anyway"). Without a stable signature macOS may also ask again for the microphone and screen
  recording after an update. Add an Apple Developer ID with notarization and a Windows certificate
  to `release.yml` before leaving alpha.
