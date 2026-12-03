#!/usr/bin/env bash
# Usage: scripts/render-preview.sh <mod>
#   Renders previews/<mod>/index.html to mods/<mod>/preview.png, 1600x1000,
#   with headless Firefox: a firefox on PATH, else the flatpak org.mozilla.firefox.
set -euo pipefail

mod="${1:?usage: scripts/render-preview.sh <mod>}"
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
page="$repo/previews/$mod/index.html"
out="$repo/mods/$mod/preview.png"
[[ -f "$page" ]] || { echo "render-preview: no $page" >&2; exit 1; }
[[ -d "$repo/mods/$mod" ]] || { echo "render-preview: no mods/$mod" >&2; exit 1; }

work="$(mktemp -d "${TMPDIR:-/tmp}/render-preview.XXXXXX")"
trap 'rm -rf "$work"' EXIT
mkdir "$work/profile"

if command -v firefox >/dev/null; then
  firefox=(firefox)
elif flatpak info org.mozilla.firefox >/dev/null 2>&1; then
  firefox=(flatpak run --filesystem="$repo/previews/$mod:ro" --filesystem="$work" org.mozilla.firefox)
else
  echo "render-preview: needs firefox on PATH or the flatpak org.mozilla.firefox" >&2
  exit 1
fi

"${firefox[@]}" --headless --no-remote --profile "$work/profile" --window-size=1600,1000 --screenshot "$work/preview.png" "file://$page"
[[ -s "$work/preview.png" ]] || { echo "render-preview: Firefox wrote no screenshot" >&2; exit 1; }
mv "$work/preview.png" "$out"
echo "render-preview: $out"
