#!/usr/bin/env bash
# Runs the tests with node's test runner (`mise run test`): the board's,
# tests/lasso.test.mjs, and check-private's. They run under node's
# permission model: reads only in the repo and the temporary folder, writes
# only in the temporary folder. Child processes are allowed (the runner
# starts each test file as one, under the same limits; the sh and git the
# tests run are not bound by them). LASSO_TEST_PERMISSION tells the tests
# they must run under those limits. The board's tests run twice: against the
# built mods/lasso/main.js, the file herdr loads, and against src/main.js,
# where a module that uses a name it does not import fails, wherever a test
# reaches that use (in main.js all modules share one scope, so there it
# would not).
#
# Usage: scripts/test.sh [node --test option...]
#   e.g. --test-name-pattern=UI
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
tmp="${TMPDIR:-/tmp}"

# From the repo and by a relative path: the test runner looks an absolute
# path up from /, which the permission model does not let it read.
cd "$repo"
export LASSO_TEST_PERMISSION=1
run() {
  node --permission --allow-fs-read="$repo" --allow-fs-read="$tmp" --allow-fs-write="$tmp" --allow-child-process \
    --test "$@"
}
echo "test: against mods/lasso/main.js, and check-private"
run "$@" tests/lasso.test.mjs tests/check-private.test.mjs
echo "test: against src/main.js"
LASSO_MAIN=src/main.js run "$@" tests/lasso.test.mjs
