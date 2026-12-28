#!/usr/bin/env bash
# Fetches sherpa-onnx's prebuilt static libraries (the meeting recorder's speech engine) into a
# folder and checks each against its pinned sha256. Builds then read them through
# SHERPA_ONNX_ARCHIVE_DIR instead of letting sherpa-onnx-sys download them unchecked.
#   scripts/sherpa-onnx-libs.sh <dir> <osx-arm64|osx-x64|linux-x64|win-x64>...
set -euo pipefail

VERSION=2.0.4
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
    osx-arm64) name=sherpa-onnx-v$VERSION-osx-arm64-static-lib.tar.bz2 sum=9ad41dac6b0dec78a6750a494eb596c9eadce91e0f232bfe1b361b1ced7cd25e ;;
    osx-x64) name=sherpa-onnx-v$VERSION-osx-x64-static-lib.tar.bz2 sum=70a47de34c8a1708d80720940b3f197fefef690fd6837e1cbb1772527041a9a2 ;;
    linux-x64) name=sherpa-onnx-v$VERSION-linux-x64-static-lib.tar.bz2 sum=26b2dcc7d07885bf3d0662c656bd6f8bdd24f83dad024fead68b1571aba052ed ;;
    win-x64) name=sherpa-onnx-v$VERSION-win-x64-static-MT-Release-lib.tar.bz2 sum=e20324f24f74efd6977b7b17bd21f0304e019c49f57f03fc81b40302c29a2be3 ;;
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
