#!/usr/bin/env bash
# Usage: scripts/pack.sh <mod>-v<version> <out>
#   <mod> is a folder in mods/ or in plugins/ (a Claude Code mod) at the tag.
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "usage: scripts/pack.sh <mod>-v<version> <out>" >&2
  exit 2
fi
tag="$1"
out="$2"
mod="${tag%-v*}"
if [[ -z "$mod" || "$mod" == "$tag" ]]; then
  echo "pack: $tag is no <mod>-v<version> tag" >&2
  exit 1
fi
folder="mods/$mod"
if ! git cat-file -e "$tag:$folder" 2>/dev/null; then
  folder="plugins/$mod"
fi
archive="$tag.tar.gz"
mkdir -p "$out"
git archive --format=tar.gz --prefix="$mod/" -o "$out/$archive" "$tag:$folder"
(cd "$out" && sha256sum "$archive" >"$archive.sha256")
echo "pack: $out/$archive"
