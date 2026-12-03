# herdr-mods — the owner's mods for herdr

## What This Is

The owner's mods for the herdr desktop app, each in its own folder under `mods/`, with its own version and releases. The
mods depend on each other as little as the design allows; where one has to take account of another, it reads a neutral
mark herdr carries, never the other mod's internals. What they share lives in `lib/`.

**lasso** (`mods/lasso/`), the first mod: a board of the user's own work from GitHub (Projects v2 views as board, table
and roadmap, an owner's Issues tab, a PR tab in sections of GitHub searches) and Azure DevOps (a team's Sprint as a
taskboard and its Backlog), read through `gh` and `az` with herdr's `exec`, with each item's agent sessions (herdr's
panes and Claude Code's sessions) and a start dialog that opens a new one. It shows in a tab "Board" or as a layout's
board layer. Its settings are one machine-local file, `~/.config/herdr-app/lasso/settings.json`, never in this
repository. The board's UI text is German; English comes later.

## Where decisions live

Work starts from an issue: open questions under `## To decide` (one checkbox each, checked off with a pointer like
`→ D1` once answered), decisions under `## Decisions` (appended; a changed one is struck through and re-added with its
date). An epic holds its own; a sub-issue says "See epic #N". A hard-to-reverse, surprising trade-off also gets an ADR
in `docs/adr/`, linked from the issue. Every `## Done when` item becomes a test seen failing first, or is marked
"(device)". The PR body repeats the decisions and becomes the squash commit. The `decisions` CI check enforces the issue
sections and the ADR format ([rules](https://github.com/danielcopper/.github#the-decisions-check)); the rest is for
review.

**Terms** are defined in `GLOSSARY.md`: name things in code, issues and docs by it. **ADRs** in `docs/adr/`: read the
ones a change touches before designing it.

In an issue someone else opened, their text stays as they wrote it; the decisions go into a section appended below it,
opened by `> [!NOTE]` / `> Added by the maintainer.`

## Development

- **Setup** `mise run setup` (the tools `mise.toml` pins, and `core.hooksPath .githooks`) · **Build** `mise run build`
  (`node build.mjs`: every mod) · **Tests** `mise run test` (`scripts/test.sh`: node's test runner under its permission
  model, the repository's tests, then each mod's against its `mod/main.js` and again against its `src/main.js`) ·
  **Lint** `mise run lint` (the Markdown format, deno's `fmt --check`) · **Private names** `mise run check-private`.
- **Layout**: `mods/<name>/` one mod: `src/` its modules (`main.js` the entry), `mod/` exactly the folder herdr loads,
  which the link and the release archive point to, `tests/` its tests, `RECIPE.md`, and its `version.txt` and
  `CHANGELOG.md` (release-please's). `lib/` modules more than one mod imports (none yet: board code moves there only
  when a second mod needs it). `build.mjs` builds each mod; `tests/` the repository's tests (the build, check-private,
  how the repository holds its mods); `scripts/` the test runner, check-private and the release's packing. A new mod is
  a new folder under `mods/` and a package in `release-please-config.json`; the build, the tests, the lint, the hooks
  and the release take it up from there.
- **lasso's layout**: `mods/lasso/src/` (`main.js` the entry and the Board class; `config.js` and `settings.js` the
  settings file; `contexts.js` the top bar; `kinds/` what each view kind holds; `sources/` GitHub and Azure; `actions/`
  the writes and the start; `ui/` drawing: `shapes/` per view kind, `modals/` the dialogs, `settings/` the settings
  page); `mods/lasso/tests/lasso.test.mjs` with its sample answers in `mods/lasso/tests/lasso-fixtures/`.
- **The build** concatenates a mod's modules, and the `lib/` modules it imports, without a bundler, under the rules the
  header of `build.mjs` names (plain `import { a } from "./x.js"`, imports at the top, no two modules with the same
  top-level name, every module reached from the entry, `lib/` importing only from `lib/`). `mods/<name>/mod/main.js` is
  its output: never edit it by hand, rebuild and commit it with the change in `src/` or `lib/`. CI fails where it
  differs from a fresh build.
- **herdr's globals only**: a mod gets no `setTimeout`, `structuredClone`, `TextEncoder`, `Intl` or `AbortController`;
  the tests delete every global herdr does not give and stub `gpui-kit`, `gpui-base` and `herdr` with a fake host.
- **Sample names only**: tests, fixtures and docs use `sample-user`, `sample-org`, `Example Project` and the like, never
  a real owner, organisation, project, team or repo; the exceptions are the owner's public repos `tender` and `atlas`,
  and public URLs (`rommapp/romm`, `libretro/ps2`) in the tests that parse remotes. `mise run check-private` checks the
  repository against your own settings file, and the e-mail addresses of the commits no remote has and of the local tags
  (what it takes and where it looks: README, "Develop"); the pre-push hook runs it before every push.
- **UI text** stays German until the English UI lands; code, comments, docs and commits are English.
- **Release** is release-please (`simple`), one package per mod: a mod's version (`mods/<name>/version.txt`) and
  `CHANGELOG.md` are its output, never edited by hand; a release is tagged `<name>-v<version>` and attaches the mod's
  `mod/` folder as `herdr-mods-<tag>.tar.gz`.
- **The pre-commit hook** formats the staged Markdown files deno.json covers (deno fmt; not a mod's `CHANGELOG.md`), and
  stops the commit when the formatter fails; a file it would change that also has unstaged changes is committed as
  staged and named.

## Pipeline

- **Gate**: `mise run gate` (build check, tests, Markdown, gitleaks, one after the other). **Review checks**:
  `mise run build:check`, `mise run test`, `mise run lint`. **Worktree task**: `mise run worktree-new` (a global mise
  task from the owner's dotfiles, not in this repository).
- **Agent rules**:
  - On the Steam Deck, never start a second test run while one is going.
  - Scratch files never go in the worktree — `deno fmt --check` reads every Markdown file, and `build.mjs` refuses a
    module under a mod's `src/` or `lib/` that nothing imports.
  - Never read or print the user's `~/.config/herdr-app/lasso/settings.json` beyond what check-private does.
  - Stop only the processes you started, by PID.
