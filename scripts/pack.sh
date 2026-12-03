#!/usr/bin/env bash
# Packs a mod's release archive (release.yml): the folder herdr loads,
# mods/<mod>/mod/ as the tag holds it, as <mod>/ in
# <out>/herdr-mods-<tag>.tar.gz, with its .sha256 beside it.
#
# Usage: scripts/pack.sh <mod>-v<version> <out>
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
archive="herdr-mods-$tag.tar.gz"
mkdir -p "$out"
git archive --format=tar.gz --prefix="$mod/" -o "$out/$archive" "$tag:mods/$mod/mod"
(cd "$out" && sha256sum "$archive" >"$archive.sha256")
echo "pack: $out/$archive"
