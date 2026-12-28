# Security

## Reporting a vulnerability

Report it privately through GitHub: the repository's **Security** tab › **Report a vulnerability**.
No GitHub account: email contact@annoto.app. Please do not open a public issue for it.

Say what an attacker can do, the version, and the steps to reproduce. You get an answer within a
week. A fix ships in the next release, and the advisory credits you unless you ask otherwise.

Only the latest release gets fixes. Annoto is alpha: the app updates itself, so the latest release
is the one people run.

## What Annoto protects, and what it does not

### Notes on your devices

Notes live in a local SQLite database, in plain text. The device's own protection (disk encryption,
the screen lock) protects them. Annoto collects no telemetry and sends nothing anywhere unless you
turn on sync, a calendar or meeting recording.

### Sync

Sync is end-to-end encrypted. The server stores only ciphertext and never sees the passphrase or
the keys.

- The passphrase (12 or more characters) gives a key through **Argon2id** (64 MiB, 3 passes).
  That key unlocks a random 256-bit data key, stored on the server wrapped with **AES-256-GCM**. A
  second copy is wrapped with the recovery key.
- Each row is encrypted with **AES-256-GCM** under a key derived from the data key by HKDF-SHA256,
  with a random nonce. The row's opaque id is bound in as associated data, so the server cannot swap
  two rows' contents.
- The server sees metadata: how many rows exist, their encrypted sizes, when each changes, which
  device pushed it, and which rows are attachments.

Known limits:

- **A server that serves tampered web-app code** can steal the key the next time the browser
  version opens. Every web app loaded from its own server has this limit. The desktop app is not
  affected: its code is on the computer.
- **Rollback**: a device stops syncing, and says so, when the server's revision is lower than one it
  already pulled: an old copy of the vault put back. Nothing more is detected. A server can still
  withhold changes, serve an older version of one row, or go back and then report a high enough
  revision. A device that joins has no earlier revision to compare with.
- **Offline guessing**: whoever gets the server's files can try passphrases offline against the
  wrapped key. A long passphrase is the defense.

The server's login password is separate from the passphrase. It keeps strangers away from the
vault, so they cannot delete it or download the wrapped key. It has a 16-character minimum and no
lockout after wrong attempts; the server logs them, at most once a minute. Serve it over HTTPS only.

A browser that gave the right password gets a cookie, so it is not asked at every start. The cookie works like the
password for a year, starting again each time Annoto is opened; it never holds the password itself. **Lock this
browser** deletes it there, and a new server password ends every copy. Browsers send a cookie to every port of a host
name, so run on Annoto's host name only services that you trust.

### The AI connection (MCP)

While the desktop app runs, it serves an MCP endpoint on `127.0.0.1:47821`. It answers only
requests that carry a bearer token. It also checks the `Host` and `Origin` headers, so a web page
cannot reach it through DNS rebinding. The token lives in `ai.json` in Annoto's config folder,
readable by your user only. Text that an AI writes into the Home is shown as text, never run as
code. The window's Content Security Policy blocks inline and remote scripts.

### The accounts that fill the Home

Annoto starts the provider's own command-line tool (Claude Code or Codex) to read an account, and the tool's own
sign-in in the browser to add one. It never sees a password or a sign-in token. An account added in Annoto
keeps the tool's files in a folder of its own, `ai-accounts` in Annoto's config folder, readable by your user only;
removing the account signs it out and deletes the folder.

A reading takes in messages that anyone can send you, and nobody watches it, so it is confined: no file, shell or
browser tools, no way to ask for more, and only the reading tools of the connectors you turned on. Your own Claude Code
settings would let more through, so Annoto refuses by name every other tool and server it finds there, turns hooks off
and keeps no transcript; Codex runs without your settings. Turning a connector off or removing the account stops a
reading under way. A connector you add to your account later stays off until you turn it on in Annoto.
Each account has its own token for the MCP endpoint, which can fill that account's rows on the Home and cannot open your
notes. It is told what is on the Home from them, the titles of the promises, so it does not list those twice.
Codex's connectors say which tools only read; Claude's do not, so Annoto goes by the tool's name and leaves out any it
does not recognize as reading (`src-tauri/src/ai_accounts.rs`). That is a rule about names, not a proof: a connector whose
"get" tool also changed something would be let through. A command you write yourself is not confined by Annoto.

### Downloads

The speech and summary models and the `llama-server` program come from their publishers over
HTTPS. Each file is checked against a pinned SHA-256 hash before use (`src-tauri/src/listen/model.rs`).
Updates are checked against the updater public key in `src-tauri/tauri.conf.json` before they
install.

Installers are not code-signed yet (see [RELEASING.md](RELEASING.md)).
