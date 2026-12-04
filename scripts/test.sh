#!/usr/bin/env bash
# Usage: scripts/test.sh [node --test option...]
#   e.g. --test-name-pattern=UI
set -euo pipefail
shopt -s nullglob

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
tmp="${TMPDIR:-/tmp}"

# From the repo and by a relative path: the test runner looks an absolute
# path up from /, which the permission model does not let it read.
cd "$repo"
# Tells the tests they must run under the permission model below.
export TEST_PERMISSION=1
# The runner starts each test file as a process of its own, under these
# limits; a node a test starts is bound by them too unless started without
# NODE_OPTIONS, as the helper's tests start it, and other programs are not.
run() {
  node --permission --allow-fs-read="$repo" --allow-fs-read="$tmp" --allow-fs-write="$tmp" --allow-child-process \
    --test "$@"
}
for dir in tests/*/; do
  name="$(basename "$dir")"
  if [[ ! -d "mods/$name" && ! -d "plugins/$name" ]]; then
    echo "test: tests/$name/ has no mods/$name/ or plugins/$name/, so no run would test it" >&2
    exit 1
  fi
done
own=(tests/*.test.mjs)
if ((${#own[@]})); then
  echo "test: the repository's scripts"
  run "$@" "${own[@]}"
fi
for dir in mods/*/; do
  name="$(basename "$dir")"
  tests=(tests/"$name"/*.test.mjs)
  if ((${#tests[@]} == 0)); then
    echo "test: mods/$name has no tests/$name/*.test.mjs" >&2
    exit 1
  fi
  echo "test: $name against mods/$name/main.js"
  MOD_MAIN="mods/$name/main.js" run "$@" "${tests[@]}"
  echo "test: $name against src/$name/main.js"
  MOD_MAIN="src/$name/main.js" run "$@" "${tests[@]}"
done
for dir in plugins/*/; do
  name="$(basename "$dir")"
  echo "test: the Claude Code mod $name"
  # Not --strict: it refuses the name campfire-claude for containing "claude".
  claude plugin validate "plugins/$name"
  claude plugin test "plugins/$name"
  tests=(tests/"$name"/*.test.mjs)
  if ((${#tests[@]})); then
    run "$@" "${tests[@]}"
  fi
done
