#!/usr/bin/env bash
# Builds Annoto, signs it and puts it in /Applications, in one go:   npm run install:mac
# Waits for nothing that matters: refuses while a meeting records, quits a running Annoto
# (its notes are saved as typed) and opens the new one after. Signing keeps the microphone
# answer across installs (scripts/macos-sign.sh).
set -euo pipefail
cd "$(dirname "$0")/.."

[ "$(uname)" = Darwin ] || { echo "macOS only." >&2; exit 1; }

APP=/Applications/Annoto.app
BUILT=src-tauri/target/release/bundle/macos/Annoto.app
RUNNING="$APP/Contents/MacOS/app"

if pgrep -f "$RUNNING --listen --out" >/dev/null; then
  echo "A meeting is recording: stop it, then run this again." >&2
  exit 1
fi

# --no-sign: the release workflow signs updates; a local build has no updater key to sign with.
npx tauri build --bundles app --no-sign

# Signed outside /Applications, so a failure leaves the installed app as it was.
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
cp -R "$BUILT" "$stage/Annoto.app"
bash scripts/macos-sign.sh "$stage/Annoto.app"

if pgrep -f "^$RUNNING" >/dev/null; then
  echo "Quitting Annoto…"
  osascript -e 'quit app "Annoto"' >/dev/null
  for _ in $(seq 1 40); do pgrep -f "^$RUNNING" >/dev/null || break; sleep 0.25; done
  if pgrep -f "^$RUNNING" >/dev/null; then
    echo "Annoto did not quit: close it, then run this again." >&2
    exit 1
  fi
fi

rm -rf "$APP"
mv "$stage/Annoto.app" "$APP"
open "$APP"
echo "Installed and opened $APP."
