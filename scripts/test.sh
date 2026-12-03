#!/usr/bin/env bash
# Runs the tests with node's test runner (`mise run test`): the repository's
# own, tests/*.test.mjs (the build, check-private, how the repository holds
# its mods), then each mod's, mods/<name>/tests/*.test.mjs; a mod without
# tests fails. They run under node's permission model: reads only in the repo
# and the temporary folder, writes only in the temporary folder. Child
# processes are allowed (the runner starts each test file as one, under the
# same limits; the sh, git and deno the tests run are not bound by them).
# TEST_PERMISSION tells the tests they must run under those limits. A mod's
# tests run twice: against its built mods/<name>/mod/main.js, the file herdr
# loads, and against its mods/<name>/src/main.js (MOD_MAIN), where a module
# that uses a name it does not import fails, wherever a test reaches that use
# (in main.js all modules share one scope, so there it would not).
#
# Usage: scripts/test.sh [node --test option...]
#   e.g. --test-name-pattern=UI
set -euo pipefail
shopt -s nullglob

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
tmp="${TMPDIR:-/tmp}"

# From the repo and by a relative path: the test runner looks an absolute
# path up from /, which the permission model does not let it read.
cd "$repo"
export TEST_PERMISSION=1
run() {
  node --permission --allow-fs-read="$repo" --allow-fs-read="$tmp" --allow-fs-write="$tmp" --allow-child-process \
    --test "$@"
}
own=(tests/*.test.mjs)
if ((${#own[@]})); then
  echo "test: the repository's scripts"
  run "$@" "${own[@]}"
fi
for dir in mods/*/; do
  mod="${dir%/}"
  tests=("$mod"/tests/*.test.mjs)
  if ((${#tests[@]} == 0)); then
    echo "test: $mod has no tests/*.test.mjs" >&2
    exit 1
  fi
  echo "test: $mod against $mod/mod/main.js"
  MOD_MAIN="$mod/mod/main.js" run "$@" "${tests[@]}"
  echo "test: $mod against $mod/src/main.js"
  MOD_MAIN="$mod/src/main.js" run "$@" "${tests[@]}"
done
