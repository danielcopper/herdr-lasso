#!/usr/bin/env bash
# Usage: scripts/coverage.sh
# Writes coverage/lcov.info, the report Sonar reads: the coverage of the
# repository's tests, of each mod's tests against src/<name>/main.js and of
# the tests of each Claude Code mod's helper in tests/<name>/.
# node's test runner collects no coverage under --permission, so these runs go
# without the permission model; scripts/test.sh is the run that enforces it.
set -euo pipefail
shopt -s nullglob

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$repo"
rm -rf coverage
mkdir coverage
run() {
  local out="$1"
  shift
  node --experimental-test-coverage \
    --test-reporter=dot --test-reporter-destination=stdout \
    --test-reporter=lcov --test-reporter-destination="$out" "$@"
}
own=(tests/*.test.mjs)
if ((${#own[@]})); then
  run coverage/scripts.lcov --test-coverage-include=build.mjs --test-coverage-include='scripts/**' --test "${own[@]}"
fi
for dir in mods/*/; do
  name="$(basename "$dir")"
  MOD_MAIN="src/$name/main.js" run "coverage/$name.lcov" --test-coverage-include="src/$name/**" --test-coverage-include='lib/**' --test tests/"$name"/*.test.mjs
done
for dir in plugins/*/; do
  name="$(basename "$dir")"
  tests=(tests/"$name"/*.test.mjs)
  if ((${#tests[@]})); then
    run "coverage/$name.lcov" --test-coverage-include="plugins/$name/**" --test "${tests[@]}"
  fi
done
cat coverage/*.lcov >coverage/lcov.info
