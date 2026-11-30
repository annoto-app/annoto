#!/usr/bin/env bash
# Fetches sherpa-onnx's prebuilt static libraries (the meeting recorder's speech engine) into a
# folder and checks each against its pinned sha256. Builds then read them through
# SHERPA_ONNX_ARCHIVE_DIR instead of letting sherpa-onnx-sys download them unchecked.
#   scripts/sherpa-onnx-libs.sh <dir> <osx-arm64|osx-x64|linux-x64|win-x64>...
set -euo pipefail

VERSION=1.13.8
here=$(cd "$(dirname "$0")/.." && pwd)
locked=$(grep -A1 '^name = "sherpa-onnx-sys"$' "$here/src-tauri/Cargo.lock" | sed -n 's/^version = "\(.*\)"$/\1/p')
if [ "$locked" != "$VERSION" ]; then
  echo "sherpa-onnx is $locked in Cargo.lock but $VERSION here: update the names and sums in $0" >&2
  exit 1
fi

dir=$1
shift
mkdir -p "$dir"
for platform in "$@"; do
  case $platform in
    osx-arm64) name=sherpa-onnx-v$VERSION-osx-arm64-static-lib.tar.bz2 sum=9091bf160dc7fdacedbc906b212badf53c2993f4e5277a0e03998e96c31d60da ;;
    osx-x64) name=sherpa-onnx-v$VERSION-osx-x64-static-lib.tar.bz2 sum=a3f88da3e54c850a12d61431e73f8affcd1f13738b75b768847dd79541835b4b ;;
    linux-x64) name=sherpa-onnx-v$VERSION-linux-x64-static-lib.tar.bz2 sum=e1fdc5b67530e15741ef897fa5ffff297056f3bf0c6d829a27af9225a4c4b5a6 ;;
    win-x64) name=sherpa-onnx-v$VERSION-win-x64-static-MT-Release-lib.tar.bz2 sum=56ffcf3c454c1f14f7bc9887286cc8143e7e542dc632804e1c447d5f8d534eaf ;;
    *) echo "Unknown platform: $platform" >&2; exit 1 ;;
  esac
  path=$dir/$name
  [ -f "$path" ] || curl -fsSL --retry 3 -o "$path" "https://github.com/k2-fsa/sherpa-onnx/releases/download/v$VERSION/$name"
  # From stdin: given a Windows path (backslashes), sha256sum escapes the line with a leading "\".
  actual=$({ sha256sum < "$path" 2>/dev/null || shasum -a 256 < "$path"; } | cut -d' ' -f1)
  if [ "$actual" != "$sum" ]; then
    rm -f "$path"
    echo "$name does not match its pinned sha256" >&2
    exit 1
  fi
  echo "$name ok"
done
