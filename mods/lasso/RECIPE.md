# lasso

A board of your own work inside herdr: GitHub Projects v2 views (board, table, roadmap), an owner's issues and the pull
requests you review or opened, and Azure DevOps sprints and backlogs, each item with the agent sessions that work on it
and a dialog that starts a new one. It shows in a tab named "Board", or as a layer in place of the shown tab's content.

lasso is in beta: views and settings may still change between releases.

![lasso](preview.png)

## What you see

- **Top bar**, one row: the contexts, grouped by source with the source's name once before its contexts (one context per
  GitHub owner, one per Azure project), then the shown context's tabs (a GitHub project per tab, then "Issues", then
  "PRs"; on Azure a tab per team, then the project's pull requests). Each tab has a count, or the `↻` spinner while one
  of its views reads. At the right, the age of what the view draws ("Stand vor 3 min") and `↻`.
- **Second row**: the view switch (a project's saved views by name, a team's "Sprint | Backlog", an Issues tab's "Offen
  | Geschlossen" with a "Repo: Alle ▾" field), "nur meine" and the filter field.
- **Body**, by the view: a board's columns (a single-select or iteration field's options, each head on a tint of its
  color, swimlanes as bands across them), a table (a head row of the view's visible fields, the title 200 px or more), a
  PR list in sections (each head and row stripe in the section's tone, rows grouped by repo), an Issues list grouped by
  repo, the Sprint's taskboard (a row per story, a column per taskboard column), the Backlog's list.
- **Cards**: key and priority, title, milestone and parent, type and labels as chips, a progress bar of the sub-issues,
  the session's status and the assignees, each line only where it has something; a thin line across the top in the
  item's type color.
- **Details panel** at the right (a third of the width, 420 to 720 px): the item's fields, its description formatted,
  its parent, sub-issues or children and linked pull requests, and its sessions under "SITZUNG".
- **Hint line** at the bottom: the keys of what shows.
- Colors are the theme's: copper's mod colors where the theme carries them (`copper-<color>-text`, `copper-<color>-3`),
  else the theme's red, green, yellow, blue, violet and teal with tints.

## How it behaves

- Keys: `h/j/k/l` move, `H/L` move a card a column, `1 2 3` or `[ ]` switch the tab, `{ }` the context, `v` the view,
  `/` filters, `m` "nur meine", `r` refreshes, `s` sets a state, `a` assigns, `o` opens in the browser, `n` creates an
  Azure work item, `Enter` opens the details and a second `Enter` goes to the item's session or starts one, `Tab` moves
  the keyboard into the details panel, `e` the settings page, `:` the command menu with every action that can run now.
  The hint line and the command menu read one action table, so each key runs the same code.
- An item's sessions: sure ones by its key in a space's, tab's or pane's name, by its number in a terminal's branch or
  worktree folder, or by a Claude Code session's name; likely ones by an open task or a terminal title. Each shows its
  agent's status (working, blocked, done, idle) in that status's color.
- A status change, move or assignment shows at once and is written; a refusal moves it back and says why.
- Each view keeps its last good read in herdr's localStorage and draws it after a restart with its age, then reads anew;
  the other views are read once in the background. The shown view refreshes every `refreshMinutes` while it shows.
- On the layer, `Esc` with nothing to close, `Enter` to a session, a click outside the board or a focus on another
  space, tab or pane shows the tab's content again.
- The full behaviour: README, "How it works".

## Built from

- `mods/lasso/`: `main.js` (built from the repository's `src/lasso/` by its `build.mjs`: the modules concatenated in
  import order into one file, as herdr refuses a module from outside the mod's folder), `mod.json`
  (`{ "place": "none", "title": "Board", "focusable": true }`) and `refresh.svg` (the `↻` icon, tinted with the text
  color).
- The default export is a `View` drawn with gpui-kit and gpui-base elements. `herdr` functions: `exec` (gh, az, sh),
  `readTextFile`/`writeTextFile` (the settings file, with herdr's stale-write check; the Azure move request), `run`
  (`tab.new` and `space.new` for a start, `space.select`, `tab.select` and `pane.focus` to go to a session,
  `layout.select` for the layer), `layout`, `focused`, `panes`, `spaces`, `terminals`, `machines`, `knownAgents`,
  `settings`, `theme`, `props`, `notify`, `nextCommand` (`lasso.focus`), `checking`, `home`, `appHome`.
- Props: `{ layer: true }` makes a copy the layout's board layer: a stack with that block and a block of the shown tab
  (`content.tab: "active"`).
- Programs: `gh` (GraphQL and REST), `az` (`boards`, `repos`, `devops invoke`, `rest`), `sh` scripts that list the repos
  in the repo folders (`git` for their remotes), find gh and az by the shell's path, and read Claude Code's session
  files, task lists and `ps`.
- Its own key bindings: Tab and shift-Tab in the key context "Board", carried by the board's root only while the board
  takes Tab, and `Enter` in the start dialog's message; bound at start and again after a load of `keys.json` drops them.

## Watch out

- herdr gives a mod none of `setTimeout`, `structuredClone`, `TextEncoder`, `Intl` or `AbortController`; use `cx.timer`
  and plain code. The tests run the mod with only herdr's globals.
- In the built file all modules share one scope: two modules must not declare the same top-level name. A module that
  uses a name it does not import works in `main.js` but not on its own; the tests also run against `src/lasso/main.js`.
- herdr's AppWindow runs every key action a view does not stop as a command of its own and says "unknown command" for
  one it does not know, so the board's root carries its key context only while the board takes Tab, and otherwise
  herdr's own Tab runs.
- herdr renders only a copy that shows, and hands `lasso.focus` only to a copy that shows; a copy in a hidden stack
  child still runs its timers.
- herdr's store takes at most 1 MiB a value and 8 MiB in all: a view keeps at most a million bytes of saved state.
- Before herdr 0.1.18 a mod gets no scroll position (every card draws whole) and the layer leaves on the press of a
  click, not its release.
- A description's images are never loaded (herdr's TextView would fetch them); they show as links.
- The board's text is German; the settings file's `language` takes only `"de"` yet.
- Adding a context, project or team on the settings page is not built: they are typed into the settings file.

## Done when

- The board opens in a tab "Board" and, without a settings file, says where the file goes and how to begin it.
- With a GitHub context and a project, the project's views show in the switch, a board view draws its columns and cards,
  `H/L` moves a card on GitHub, and `r` reads it again.
- The PR tab shows its sections with the reasons to act; the Issues tab its open and closed issues grouped by repo.
- With an Azure context, a team's Sprint draws the taskboard and its Backlog the stories in backlog order.
- `Enter` twice on an item opens the start dialog and starts an agent in a new tab in the repo's folder; the item then
  lists that session under "SITZUNG".
- `e` shows the settings page, and a change there is written to the settings file.
- In a layout with a board layer, the layer shows the board and `Esc` brings the tab's content back with the keyboard.
- `mise run test` passes against `mods/lasso/main.js` and `src/lasso/main.js`.
