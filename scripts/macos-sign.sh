#!/usr/bin/env bash
# Signs a local build of Annoto with one stable identity, so macOS keeps its permissions
# (microphone, call audio) across rebuilds. An unsigned build is ad-hoc signed by the linker:
# macOS ties an Allow to that exact binary, and every rebuild reads as a new app whose answer
# is "off" even though System Settings still shows Annoto switched on.
#
#   scripts/macos-sign.sh [path/to/Annoto.app]     (default: /Applications/Annoto.app)
#
# The first run creates a self-signed code-signing certificate, "Annoto Local", in the login
# keychain and trusts it for code signing (macOS asks for your password once).
# ponytail: self-signed, local only; a Developer ID + notarization replaces it for distribution.
set -euo pipefail

NAME="Annoto Local"
BUNDLE_ID="com.luigibarbato.annoto"
APP="${1:-/Applications/Annoto.app}"
KEYCHAIN="${KEYCHAIN:-$HOME/Library/Keychains/login.keychain-db}"

[ -d "$APP" ] || { echo "No app at $APP" >&2; exit 1; }

created=""
if ! security find-certificate -c "$NAME" "$KEYCHAIN" >/dev/null 2>&1; then
  created=1
  echo "Creating the \"$NAME\" signing certificate…"
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  cat >"$tmp/cert.cfg" <<EOF
[ req ]
distinguished_name = dn
x509_extensions = ext
prompt = no
[ dn ]
CN = $NAME
[ ext ]
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
basicConstraints = critical, CA:false
EOF
  # /usr/bin/openssl (LibreSSL) writes a PKCS#12 that `security import` reads.
  /usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -config "$tmp/cert.cfg" \
    -keyout "$tmp/key.pem" -out "$tmp/cert.pem" 2>/dev/null
  /usr/bin/openssl pkcs12 -export -inkey "$tmp/key.pem" -in "$tmp/cert.pem" -name "$NAME" \
    -out "$tmp/id.p12" -passout pass:annoto
  security import "$tmp/id.p12" -k "$KEYCHAIN" -P annoto -T /usr/bin/codesign >/dev/null
  security add-trusted-cert -p codeSign -k "$KEYCHAIN" "$tmp/cert.pem"
fi

echo "Signing $APP as \"$NAME\"…"
codesign --force --deep --keychain "$KEYCHAIN" --sign "$NAME" --identifier "$BUNDLE_ID" "$APP"
codesign --verify --deep "$APP"

# First signing (the identity is new): the Allow macOS kept for the ad-hoc builds no longer matches,
# so let it ask afresh. Later runs sign with the same identity, and macOS keeps its answer.
if [ -n "$created" ] && [ -z "${KEEP_TCC:-}" ]; then tccutil reset Microphone "$BUNDLE_ID" >/dev/null || true; fi
echo "Done. Rebuilds signed this way keep the microphone answer."
