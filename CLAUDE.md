# herdr-mods — the owner's mods for herdr

## What This Is

The owner's mods for the herdr desktop app, each in its own folder under `mods/`, with its own version and releases. The
mods depend on each other as little as the design allows; where one has to take account of another, it reads a neutral
mark herdr carries, never the other mod's internals.

**lasso** (`mods/lasso/`), the first mod: a board of the user's own work from GitHub (Projects v2 views as board, table
and roadmap, an owner's Issues tab, a PR tab in sections of GitHub searches) and Azure DevOps (a team's Sprint as a
taskboard and its Backlog), read through `gh` and `az` with herdr's `exec`, with each item's agent sessions (herdr's
panes and Claude Code's sessions) and a start dialog that opens a new one. It shows in a tab "Board" or as a layout's
board layer. Its settings are one machine-local file, `~/.config/herdr-app/lasso/settings.json`, never in this
repository. The board's UI text is German; English comes later.

**campfire** (`mods/campfire/`): a Claude Code session's conversation as a chat in a pane beside its herdr terminal,
your messages as bubbles and the answers as Markdown. It reads no session files: the Claude Code mod **campfire-claude**
(`plugins/campfire-claude/`, installed as a plugin from the repository, which is a Claude Code plugin marketplace)
starts a helper process (Node) with each interactive session in a herdr terminal, which serves the conversation on
127.0.0.1 and names its address and token in the terminal's label `campfire`; the chat asks it with herdr's `fetch`. The
helper's and the chat's tests run on the same recorded sequence, in the Claude Code mod's folder (GLOSSARY.md).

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
  model, the repository's tests, then each mod's against its `mods/<name>/main.js` and again against its
  `src/<name>/main.js`, then each Claude Code mod with `claude plugin validate` and `claude plugin test`, and its
  helper's tests) · **Coverage** `mise run coverage` (`scripts/coverage.sh`: `coverage/lcov.info` for SonarQube Cloud) ·
  **Lint** `mise run lint` (the Markdown format, deno's `fmt --check`) · **Private names** `mise run check-private`.
- **Layout**: README, "Develop". lasso's: `src/lasso/` (`main.js` the entry and the Board class; `config.js` and
  `settings.js` the settings file; `contexts.js` the top bar; `kinds/` what each view kind holds; `sources/` GitHub and
  Azure; `actions/` the writes and the start; `ui/` drawing: `shapes/` per view kind, `modals/` the dialogs, `settings/`
  the settings page); `mods/lasso/` its mod folder; `tests/lasso/lasso.test.mjs` with its sample answers in
  `tests/lasso/fixtures/`. campfire's: `src/campfire/`, `tests/campfire/`, its fire `scripts/campfire-fire.mjs` with
  `tests/campfire-fire.test.mjs`; campfire-claude's: `plugins/campfire-claude/` (`hooks/register.ts`,
  `helper/campfire-helper.mjs`, its own `tests/*.test.ts` and `tests/sequences/`), `tests/campfire-claude/` for the
  helper.
- **Colors**: README, "Develop". The theme files are in `lib/themes/`; theme code moves to `lib/` when a second mod
  needs it.
- **The build** concatenates a mod's modules, and the `lib/` modules it imports, without a bundler, under the rules the
  header of `build.mjs` names. `mods/<name>/main.js` is its output: never edit it by hand, rebuild and commit it with
  the change in `src/` or `lib/`. CI fails where it differs from a fresh build.
- **herdr's globals only**: a mod gets no `setTimeout`, `structuredClone`, `TextEncoder`, `Intl` or `AbortController`;
  the tests delete every global herdr does not give and stub `gpui-kit`, `gpui-base` and `herdr` with a fake host
  (`tests/herdr-host.mjs`, which every mod's tests share, with its elements and a cx that keeps herdr's rule for a stale
  one).
- **Sample names only**: tests, fixtures and docs use `sample-user`, `sample-org`, `Example Project` and the like, never
  a real owner, organisation, project, team or repo; the exceptions are the owner's public repos `tender` and `atlas`,
  and public URLs (`rommapp/romm`, `libretro/ps2`) in the tests that parse remotes. `mise run check-private` checks the
  repository against your own settings file, and the e-mail addresses of the commits no remote has and of the local tags
  (what it takes and where it looks: README, "Develop"); the pre-push hook runs it before every push.
- **UI text** stays German until the English UI lands; code, comments, docs and commits are English.
- **Release** is release-please (`simple`), one package per mod and per Claude Code mod: its `version.txt` and
  `CHANGELOG.md` (and a Claude Code mod's version in `.claude-plugin/plugin.json`) are its output, never edited by hand;
  its tag and archive: README, "Develop".
- **The pre-commit hook** formats the staged Markdown files deno.json covers (deno fmt; not a mod's or a Claude Code
  mod's `CHANGELOG.md`), and stops the commit when the formatter fails; a file it would change that also has unstaged
  changes is committed as staged and named.

## Pipeline

- **Gate**: `mise run gate` (build check, tests, Markdown, gitleaks, one after the other). **Review checks**:
  `mise run build:check`, `mise run test`, `mise run lint`. **Worktree task**: `mise run worktree-new` (a global mise
  task from the owner's dotfiles, not in this repository).
- **Agent rules**:
  - On the Steam Deck, never start a second test run while one is going.
  - Scratch files never go in the worktree — `deno fmt --check` reads every Markdown file, and `build.mjs` refuses a
    module under `src/` or `lib/` that nothing imports.
  - Never read or print the user's `~/.config/herdr-app/lasso/settings.json` beyond what check-private does.
  - Stop only the processes you started, by PID.
