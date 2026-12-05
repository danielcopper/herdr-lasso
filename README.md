<div align="center">

# herdr-mods

<h3>Mods for the herdr desktop app</h3>

[![CI](https://github.com/danielcopper/herdr-mods/actions/workflows/ci.yml/badge.svg)](https://github.com/danielcopper/herdr-mods/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/danielcopper/herdr-mods)](LICENSE)

</div>

Mods for the [herdr](https://herdr.dev) desktop app, each in its own folder with its own version and releases:

| Mod      | What it is                                                                   | Folder           |
| -------- | ---------------------------------------------------------------------------- | ---------------- |
| lasso    | your GitHub and Azure DevOps work as a board, with the sessions on each item | `mods/lasso/`    |
| campfire | a Claude Code session's conversation as a chat in a pane beside its terminal | `mods/campfire/` |

The repository is also a Claude Code plugin marketplace, with the Claude Code mods that go with the mods:

| Claude Code mod | What it is                                                                           | Folder                     |
| --------------- | ------------------------------------------------------------------------------------ | -------------------------- |
| campfire-claude | serves the conversation of a Claude Code session in a herdr terminal to the campfire | `plugins/campfire-claude/` |

Everything below but "campfire", "Develop" and "License" is about lasso.

lasso is a mod for the [herdr](https://herdr.dev) desktop app: a board of your own work, read from GitHub and Azure
DevOps with `gh` and `az`, and the agent sessions that work on each item.

lasso is in beta: views and settings may still change between releases.

- **GitHub:** a tab per Projects v2 project, with its saved views as GitHub has them: Board (columns and swimlanes),
  Table and Roadmap (drawn as a table); an Issues tab of an owner's issues, open and closed, grouped by repo; a PR tab
  of the pull requests you review, opened or reviewed, in sections of your own GitHub searches, each marked where you
  have to act on it.
- **Azure DevOps:** per team a Sprint, the current sprint as Azure's taskboard draws it, and a Backlog of its stories in
  backlog order.
- **Agent sessions per item:** an item's sessions in herdr's panes and Claude Code's sessions, found by the item's key,
  and a start dialog that opens a new tab with an agent and a first message (`/implement 12`) in the repo's folder.
- A filter with GitHub's qualifiers, "nur meine" (only your own items), status changes, moves, assignments, new Azure
  work items, the details of an item with its description, sub-issues and linked pull requests, a command menu, and a
  settings page for the one settings file.

> **Pre-1.0 (v0.x).** The board's text is German; English is to come.

## Install

lasso is built against herdr 0.1.18 (an older herdr draws more and brings the layer's content back on the press: "How it
works" says where), and needs for each source its command line tool, logged in:

- **GitHub:** [`gh`](https://cli.github.com), `gh auth login`; a project's views and moves need the `project` scope
  (`gh auth refresh -s project`), and the PR tab's "ungelesen" mark needs a classic token or gh's own login.
- **Azure DevOps:** [`az`](https://learn.microsoft.com/cli/azure/) with the `azure-devops` extension, `az login`.

The board runs them by the path your shell gives, so a `gh` or `az` from Homebrew or mise is found.

1. Copy the `lasso/` folder of a release's archive, or a checkout's `mods/lasso/`, to `~/.config/herdr-app/mods/lasso/`.
   herdr loads its built `main.js`, `mod.json` and `refresh.svg`; the recipe, preview, changelog and version file come
   along.
2. Write the settings file, `~/.config/herdr-app/lasso/settings.json` (below). Without it the board says where it goes
   and how to begin it.
3. Open the board in a tab: `herdr-app do tab.new --name Board --mod lasso`, or bind that command to a key in
   `keys.json`. To show it as a layer in place of the shown tab, see "How it works".

What it reaches, as herdr asks a shared mod to say: it runs `gh`, `az`, `sh`, `git` and `ps` through herdr's `exec`, and
reads and writes its settings file and a few others; [SECURITY.md](SECURITY.md) says which.

## The settings file

`~/.config/herdr-app/lasso/settings.json` holds the board's settings for this machine: which GitHub owners and Azure
projects it shows (its contexts), their projects, teams, Issues and PR tabs, the PR sections, the repo folders and what
the start dialog proposes. The settings page (`e` on the board) changes most of it; the contexts, a GitHub context's
projects and an Azure context's teams are typed in by hand until the page can add them, then `r` reads the file again. A
file for one GitHub user and two Azure projects:

```json
{
  "refreshMinutes": 3,
  "start": {
    "agent": "claude",
    "message": "/implement {number}",
    "review": "/pr-review {number}"
  },
  "repoFolders": ["~/Repos", "~/Projects/First", "~/Projects/Second"],
  "sources": {
    "github": {
      "contexts": [
        {
          "owner": "sample-user",
          "projects": [{ "number": 2 }],
          "issues": { "id": "issues" },
          "prs": { "id": "prs", "name": "PRs" }
        }
      ],
      "prs": {
        "sections": [
          { "name": "Zu prüfen", "query": "is:pr is:open archived:false review-requested:@me", "tone": "blue" },
          { "name": "Meine", "query": "is:pr is:open archived:false author:@me", "tone": "violet" },
          { "name": "Geprüft", "query": "is:pr is:open archived:false reviewed-by:@me -author:@me", "tone": "teal" }
        ]
      }
    },
    "azure": {
      "org": "https://dev.azure.com/sample-org",
      "contexts": [
        { "project": "First Project", "teams": [{ "team": "First Team", "views": ["sprint", "backlog"] }] },
        { "project": "Second Project", "teams": [{ "team": "Second Team", "views": ["sprint", "backlog"] }] }
      ]
    }
  }
}
```

Every field, its default and the older forms the board still names are described in the header of `main.js` (in
`mods/lasso/main.js`, and in `src/lasso/main.js` for developers). A GitHub-only or Azure-only file leaves the other
source out.

## How it works

The board's text is German, so its labels are quoted as it shows them.

### Showing the board

The board shows in a tab of its own, named "Board" (`tab.new` with `mod: "lasso"`), or as a layer of a layout's work
area: a stack in the layout with the shown tab's content and a block of the lasso mod whose props say `layer`
(`{ "layer": true }`). The board layer is found by that shape, not by ids. Something else shows the layer's board, a key
or another mod: it switches the stack to the board (`layout.select`) and sends the board its focus command
(`lasso.focus`), which herdr hands only to a copy that shows. Whenever the board comes to show, there or in a Board tab,
it takes the keyboard where the one rule for it says (the comment above `takeKeyboard` in `src/lasso/main.js`). On the
layer, the tab's content comes back, with the keyboard, on `Esc` when the board has nothing else to close (details, a
notice, the filter), on `Enter` to an item's session, and when the focus moves to another space, tab or pane, for
example to the agent the board just started; a new program in the same pane keeps the board. Any click outside the board
(the tab bar, the sidebar, the right panel; any mouse button), pressed and released within 8 px, brings the tab's
content back, while a press that turns into a drag (a divider, a tab) keeps the board; a herdr before 0.1.18 brings the
content back on the press. The pane gets the keyboard only if the board still has it then, otherwise what was pressed
keeps it. Where a layout has the layer, a Board tab left open is best closed: when the layer hides the board, that tab's
board may take the keyboard if its tab is the shown one.

### Contexts and tabs

A top bar switches between contexts ("Kontext"), as its settings file (below) sets them: one per GitHub owner (a user or
an organisation) and one per Azure project, grouped by source, the source's name once before its contexts. Beside them
stand the shown context's tabs, its PR tab last: on Azure each of your teams, with a switch between its Sprint and its
Backlog in the row below, then the pull requests of its project; on GitHub one tab per project, named as GitHub names
it, with a switch between its views in the row below (more on them below), then "Issues" where the context has an
`issues` entry (the owner's issues, below), then "PRs" (pull requests you are asked to review, you opened, or you
reviewed, with checks, review state and whether you have to act on them). The PR tabs of all GitHub contexts share their
sections, `sources.github.prs` in the file (`sections`, and the `limit` of each search), read once for all of them, so
each tab sees what the others see and a pull request cannot fall between them; a refresh of one PR tab refreshes them
all. A context's own `prs` holds its tab alone (`id`, `name`, `hideRepos`, `start`); a `sections` or `limit` there is
the older form: the board names where they stand now and leaves that PR tab out. The searches run as the file writes
them, and a context's PR tab shows what they find in the owner's repos and in foreign ones, whose owner is no GitHub
context the board reads with a PR tab; a pull request in a repo of another such context shows in that context's PR tab
only (owners compare in any case, and two contexts whose owners differ only in case are one owner: the second is left
out).

### Azure: Sprint and Backlog

A team's Sprint shows its current sprint the way Azure's taskboard does: one row per story (its id, title, own state and
assignee), its tasks as cards in the team's taskboard columns, each with its own state, assignee and id; a task whose
story is not in the sprint (one left in the sprint before, say) shows under that story's own row, marked with its sprint
("Sprint 11", or "ohne Sprint" where it is in the team's backlog iteration or the project's root), and the tasks without
a story, or whose story could not be read or was not found, stand in a row "Ohne Story" at the top; a warning says when
a story could not be read, and names one that was not found. The rows, and the tasks within a cell, follow the team's
backlog order (the order field its backlog configuration names: Stack Rank, or Backlog Priority in Scrum), those without
a value after the rest by id; where the configuration cannot be read, a warning says so and they go by id. "N Stories"
above them counts every story row, those from other sprints too. It holds the work items of the sprint in the team's
area paths ("Bereichspfad"), and its tasks are the work items of the types the taskboard's columns map. What it reads
per refresh, the header of `src/lasso/main.js` says, and makeAzure (in `src/lasso/sources/azure/index.js`) what it
keeps; `r` reads the team's sprint, area paths, columns, backlog configuration and settings again. The command menu's
"Sprint wählen…", or a click on the sprint's name above the stories, opens a picker of the team's sprints, past, current
and future, in Azure's order, each with its dates; the current one is marked "aktuell", and marked as the picker opens.
It filters and moves as the command menu does, and `Enter` or a click shows the sprint picked. A sprint other than the
current one says "nicht aktuell" beside its name, and the menu's "Aktueller Sprint" goes back. The choice is the Sprint
view's while the board runs and is stored nowhere, so after a restart the Sprint shows the current sprint again. A
refresh keeps it; `r` reads the team's sprints again too, and where the team no longer has the chosen one, the Sprint
shows the current one (or that none runs) and says so. Where the team has no sprint running, the Sprint says "kein
laufender Sprint" in place of a sprint's name and draws no taskboard; the picker opens there the same way, with no
sprint marked "aktuell" (it marks the next sprint to start, else the last one that ended), a sprint picked shows, and
"Aktueller Sprint" is not offered; the first refresh on the day a sprint starts shows that sprint as the team's current
one.

A team's Backlog lists its requirement level (its Stories, and Bugs where the team keeps them there) in backlog order,
one row each with id, type, title, state, sprint ("—" for none) and assignee. It needs `az login`: the level's work
items come through `az rest`, which takes no PAT, and the Backlog says so when the login is missing. What it keeps and
for how long, makeAzure says; `r` reads that again (not the project's types). On the Sprint's cards and stories and the
Backlog's rows a work item's id stands without its "AB#"; its details, the notices and the toasts keep it. Azure's pull
request tabs read nothing yet; each says which view it will hold.

### "nur meine" and the filter

"nur meine" narrows whatever shows to your own items (on GitHub: assigned to you, opened by you, or asking for your
review; a list section of your own search, whose query sets author, assignee, reviewed-by, review-requested or
user-review-requested to @me, counts whole, so "Geprüft" stays; on Azure: assigned to the account az is signed in as,
which needs `az login`, and a story stays dimmed for your tasks in it) without reading anything again.

The filter (`/`) keeps the items whose title, key, repo, type, author, branch, labels and assignees (by name and by
login) hold every word typed, case-insensitive. On a GitHub view it also takes GitHub's qualifiers, as GitHub's search
writes them, over the items read, with no search of its own: `author:` and `assignee:` by login (`@me` is the login the
data was read as; where the source did not say it, `@me` holds for no item), `label:` by name (a value with spaces in
quotes: `label:"good first issue"`; a comma list, `label:bug,docs`, holds where any of its labels does), `repo:` by
"owner/name" or the name alone, `is:open` and `is:closed`; each case-insensitive, a `-` before one negates it, and all
of them hold together and with the words (`label:bug label:docs` wants both). `is:` holds by the view: an Issues tab's
"Offen" or "Geschlossen"; a project's cards and a PR tab's pull requests carry no state, and those of a PR tab no
labels, so there `is:` and `label:` hold for none (`-is:open` for all). Once the view is read, the field says so beside
the text, as it says `@me` without a login; at once it says a GitHub qualifier it does not take ("milestone: kennt der
Filter nicht", `is:pr` too), one without a value, and an unclosed quote in the value of one it takes, which runs to the
end. The first two match as text, as does any other word with a colon. A bare `@me` is a word, as GitHub takes it as no
search term. On an Azure view the filter takes the text alone, and its placeholder names no qualifiers.

### The settings file and what the board remembers

A context, a team or a project added to the settings file adds a context or a tab, and `r` reads the file again; the
board remembers the context shown last, each context's tab, each team's and each project's view and "nur meine". A board
that kept the shown source and each source's tab from before the contexts opens on their context and tab, once. A count
in a tab, a column or a list section that the filter or "nur meine" thins says so ("1/4"); a tab's count leaves the
cards of hidden columns out. The code holds nothing of yours. In a file of the form from before the contexts, with
`sources.github.views` or an entry of `sources.azure.contexts` with `team` or `prs`, their old part is not read: the
board says where its views and teams go now.

The board's settings are one file, `~/.config/herdr-app/lasso/settings.json`, this machine's alone, and herdr reloads
nothing when it changes (it watches only `mods/`, `layouts/`, `themes/` and its own files). It holds `refreshMinutes`,
`language`, `start`, `repoFolders`, `repos` and `sources`: the contexts with their projects, teams, Issues and PR tabs,
and the PR sections. The settings page (below) writes it. Without the file the board shows no view and says where the
file goes and how to begin it: a context typed in by hand, then `r`. A path into the file names keys from the top, and
an entry of a list whose entries have a name of their own by that name: the GitHub contexts by their `owner`, the Azure
contexts by their `project` and a GitHub context's projects by their `number`, so
`sources.github.contexts.<owner>.projects.2.views.1.hide` holds the hidden columns of view 1 of project 2.

The board reads the file at the start and on `r`, and a change it makes is written at once, over what the file holds at
that moment, one after the other; one that leaves the file's values as they are writes nothing. Where the file no longer
holds, at a value the change sets, what the board made the change over (another copy of the board, or a hand, changed it
since), or changes while it is written, the board does not save, says that the file changed and the change has to be
made again, reads the file again and shows what it holds; where it cannot write the file, it says so with herdr's
reason, the same way, and where the file is gone meanwhile, it says that, writes none and shows how to begin it. A file
that cannot be read, or is no JSON object, is named in the banner with why; one that cannot be read at `r` leaves the
board on what it read before. Either way the board writes nothing into it until a read finds it fit again. A problem in
the file is said in the banner, and what it leaves usable applies. Removing a value from the file (a reset) lets the
default apply. Hidden columns are such a setting, each view of a project's its own: hiding or showing a column writes
the view's whole hidden list at `sources.github.contexts.<owner>.projects.<number>.views.<view>.hide` (the view by its
number). A GitHub PR tab's repos turned off are another: its `hideRepos` (repos with their owner, "owner/repo"), which a
switch writes as a whole list the same way; an Issues tab's are its own, at
`sources.github.contexts.<owner>.issues.hideRepos`. The hidden columns an older board kept in herdr's localStorage move
into the file at a read once the write succeeds, and leave the localStorage; where the file sets that view's hidden
columns already, the file's stay, and a notice names each view whose stored ones would have changed them; those of views
the file no longer has stay in the localStorage, and all of them do while the file cannot be read. What else the board
remembers, as above, stays in herdr's localStorage.

### The settings page

The settings page shows and changes the settings file: `e`, or "Einstellungen" in the command menu, shows it in place of
the board, `Esc` goes back; its top bar names the file. On its left stands a topic per context, under its platform
(Azure with its organisation), "Kontext hinzufügen …" (to come, with the lists read from Azure and GitHub), then "Repos
auf diesem Rechner", "Start" and "Allgemein", each with a line of what it holds; a digit (the hint line and the menu
call a topic "Kategorie") or a click shows one. On its right stand the shown topic's knobs, each with the key it sets,
where it sets one, and where its value comes from ("in der Datei" where the file sets it, else "Standard"; an entry of a
list, a repo folder, an Azure team or a PR section, shows none): `j/k` mark one, `Enter` edits a value in place (`Enter`
saves it, `Esc` drops the edit; Tab goes to the next field of a PR section's name and search), `← →` step a choice (an
agent, a machine, the language, a view order, a section's tone) or move along a row of switches, which space turns,
space opens a choice's list, `a` adds to the marked knob's list, `x` takes the marked entry out, `u` takes the value out
of the file, so that the default applies (an entry of a list has no `u`: `x` takes it out), `J/K` move the marked entry
in its list, and `:` offers the page's actions. A change is checked as the board would read the file with it: where it
would give the file a problem it does not have now, the knob says why, in the board's words for the file, and where the
file cannot hold it (it is no JSON object, or holds a value or a list where the change needs an object), it says that,
and nothing is written; else it is written at once, as above, and a write herdr refuses or a file the board could not
read shows in the banner. An edit, a choice's list or a PR tab's list of repos whose row has left the page meanwhile
closes, the banner saying so, after the refusal where a refused write took the row away; an edit whose entry is no
longer as it opened says so and stays until `Esc`. A list without a name of its own per entry (the repo folders, an
Azure context's teams, the PR sections) is written whole, as the file gives it, only where the board takes that list as
it stands; where it does not, the knob says why and nothing is written.

"Allgemein" holds `refreshMinutes`, `language` (the board's language; only `"de"`, Deutsch, yet, English is to come),
the Azure organisation and the account gh is signed in as, once a read named it. "Start" holds `start`'s agent and
machine, from this machine's installed agents and herdr's machines, and the first message and the review message, each
with what it gives for an item the board has read. "Repos auf diesem Rechner" holds `repoFolders`, read as the page
opens, each with how many git repositories it holds on this machine or the start dialog's note that it is missing, the
exceptions (`repos.<owner/repo>.checkout`; `x` takes one out; `a` asks for the repo, then its folder), and the repos the
folders hold, as the start dialog finds them: a context's by their names, then those of no context by platform, of
another host and without a remote, each with its folder where that is named otherwise, or the folder whose upstream it
is; a context's line names its folders that hold another repo's key too. `a` on a repo in two folders makes one of them
its folder. A GitHub context holds its projects, each project's view order and, per board view, its columns as switches
(those its last read, or its saved state, names), its Issues tab's name, repos (the owner's with issues, as the tab
reads them, as switches) and limit, its PR tab's name and repos (all of the owner's but the archived ones, read again
each time the page opens, in a list opened with `Enter` like the repo menu), and the PR sections all GitHub PR tabs
share: added from "Alle offenen", "Mir zugewiesen" (`assignee:@me`), "Niemandem zugewiesen" (`no:assignee`) or written
by hand, and the searches' limit. An Azure context holds its teams, each with its Sprint and Backlog as switches, and
its PR tab as it comes with the project. Reading costs what the header of `src/lasso/main.js` says under "Calls"; a
render reads nothing.

### Reading and the saved state

Each view keeps its last good read in herdr's localStorage (about 217 kB for a board of 300 cards; a table keeps its
rows packed, each value that rows share once, so 1000 rows with a value of their own in every field take about 731 kB;
herdr's store takes at most 1 MiB a value and 8 MiB in all, so a view keeps at most a million bytes, and one larger, or
one the store refuses, keeps nothing, which herdr's log names and the view says beside its age ("Stand nicht
gespeichert: zu groß", or "… vom Speicher abgelehnt"), until a read of it is kept). Each read of the settings file (the
start, `r`) drops the entries of views it no longer has, unless the file has problems. After a restart, and on a switch
to a tab not read yet, the view draws that state at once, its age at the top right ("Stand vor 3 min", "vor 2 d" from
two days on), and reads anew behind it; a read that fails keeps it and says why. Every tab's age is that of what it
draws. Nothing is written against that saved state: a move, a status change, an assignment or a create is refused with a
note and has to be made again once the read is in; a read that failed starts again. While a view shows nothing or only
its saved state, a GitHub board or table draws each page as it comes, the "Nur die ersten" note after the last; the PR
list draws before the follow-up for pull requests with many review threads, their rows marked "…" until it came ("?"
stays for what could not be read); the Sprint draws before its parents outside it (their tasks where its saved state
drew them, else in "Ohne Story"), the Backlog before its types' colors. A read over data read since the start shows its
result only once whole, so the selection and open details stay. The top right says which page a board reads ("lädt …
Seite 2 von 3"). After each read of the settings file, once the shown view is read, the board reads each other view
once, one at a time in the background, the shown context's first, then the rest of its source's, the oldest or never
read first, none tried within `refreshMinutes` and none whose own last read since then found az unavailable; it waits
while another read runs, something is written or a dialog is busy, so a switch to such a tab shows it at once. After
that a view refreshes only while it shows, as above, a GitHub PR tab also with the others. While a read of the shown
view runs, `↻` turns, and an empty view shows a spinner before "Lädt …". Every spinner of the board, there and in tabs,
columns, lists and dialogs, is that `↻` turning, in the color of the text beside it. While a read of any of a tab's
views runs, also in the background, the tab in the top bar shows the spinner in its count's place, over the count kept
unseen, so a tab with a count keeps its width. Each gh, az and sh run (checkout, the Repo field's repos, finding gh and
az, the Claude Code sessions and their task lists) writes one line to herdr's log (console.log), without its arguments:
`board: <gh|az|sh> <kind> <ms> ms <ok|exit n|failed> view=<view id>`.

### Keys and the command menu

Keys: `1 2 3` or `[ ]` switch the tab, `{ }` the context (also as AltGr types them, on a German layout AltGr+7 and
AltGr+0), `g` and a digit go to that context, `v` a team's Sprint and Backlog, a project's views or an Issues tab's
"Offen" and "Geschlossen", `V` an Issues tab's repo shown alone (below), `R` opens a PR or Issues tab's repo menu
(below), `m` turns "nur meine" on and off (the contexts, the tabs, the switch and "nur meine" take clicks too), `/`
filters, `r` refreshes (the shown view also refreshes every few minutes while the board shows), `Esc` closes, `gg` and
`Home` go to the first card of the selected column (in a list, the first row), `G` and `End` to its last, and `:` opens
the command menu: the actions that can run now, under a heading for what they act on (the selected item, the details
panel, the view, the board), each with its key where that key runs it right then. Typing filters it: an entry stays
where it holds the typed letters in their order, those that hold them at a word's start or one after another first, the
letters in the accent color. `↑`/`↓`, `ctrl-j/k` and `ctrl-n/p` mark an entry (a bare `j` or `k` is a letter for the
filter, as in the assignee picker), `Enter` or a click runs it, `Esc` closes; it runs only on what it was opened for,
and where a refresh took that away, or the action can no longer run on it, it says so instead. Ten rows show at a time:
the window follows the mark, the mouse wheel moves it, and a thin mark at the right and "↓ N weitere" say there are
more. The menu names each other context of the first nine ("Kontext 2: …", `g2`), and "Einstellungen" (`e`, the settings
page, above), which the hint line leaves out; hiding the selected column and the column menu have no key and run from
the menu alone. A letter key is the same with Caps Lock, and Shift makes it another key (`S` is no `s`). The hint line
names the keys of what shows, and `:`, each key once: while the details panel has the keyboard its keys, and the board's
keys that still act there. It leaves out the moves (`h/j/k/l`, `ctrl-d/u`, `gg/G`), `/`, which the filter field shows,
and `z`: a description's fold says "… mehr (z)", a Sprint's story fold is named only in the command menu, and an Issues
tab's group fold there and, on a folded group's row, as `Enter` "aufklappen". The keys of the board's actions, the hint
line and the menu read one action table, `src/lasso/commands.js`, so each runs the same code.

### Moving and changing items

On a Sprint `j/k` move within a column (the stories' or a taskboard column) and `h/l` stay in the row: they go to the
row's item in the next column that has one, past empty cells, and move nothing where no column further on has one; `H/L`
move a task to the next column its type has (az takes the request from a file under `~/.cache/herdr-app/lasso/`). Like
Azure's taskboard, a move across states sets the state the column maps (as `s` does), and the column itself is sent
where the task keeps its state or another column maps the new one too; a move that set a state reads the Sprint again,
and where the state lands and the column does not, the notice says so and that read shows where the task stands. `s`
sets a story's or task's state from its type's states, a click selects, and `Enter` shows the details (parent, state,
assignee, column, area path and iteration). `z`, while the board and not the details panel has the keyboard, folds the
selected story's tasks away and back; on a task it folds its story's, which it then selects where it shows. A click on
the triangle in a story's row folds it without choosing anything; a fold that takes the selected task away selects its
story, where that shows. A folded row says how many tasks it holds, the keys pass over them, and the board remembers the
folded stories per sprint, after a restart too (a new sprint starts unfolded); a chosen sprint's folds last while the
board runs and leave the current sprint's alone.

On a Backlog `j/k` move, `s` sets the state, `Enter` shows the details (parent, state, assignee, area path, iteration
and sprint), `o` opens the item in the browser, and `n` creates a work item: a dialog asks for its type (the level's,
Story first; with a Story selected also Task, as its child) and its title; the type is a choice like the start dialog's
(`←`/`→`, its list on space or a click), and `Enter` creates from either field. It is created in the team's default area
path and iteration, assigned to you, and shows, selected, once Azure has named its id and the Backlog is read again; a
Task is linked to the selected Story as its parent and, being no Story, does not show in the list. Where Azure's answer
to a create leaves open whether it landed, the board asks Azure after the next refresh for work items of that project,
type and title that you created today (a Task only among those without a parent): exactly one is taken as the new one,
none means it did not land, several are named; the header's "Calls:" says what that costs. A team whose default
iteration follows the current one has it read again for each create. A work item's session starts in the repo chosen in
the start dialog (below).

On a GitHub view `h/l j/k` move over the columns shown, `H/L` move a card one column, hidden ones included (`s` picks
from a menu named after the field the view's columns stand on, "Status ändern" or "Iteration ändern", hidden ones too,
or drag the card onto a column; the notice says when a card went to a hidden column), the command menu's "Spalte
ausblenden" hides the selected column (the settings file holds which are hidden, per view; hiding or showing one writes
it, above), `o` opens the item in the browser.

### GitHub projects: board, table and roadmap views

A GitHub project's tab is in the settings file only its `number` (with, where wanted, `limit`, `start`, per view the
columns hidden at first, `views`: { "<number of the view>": { "hide": [...] } }, and `switchOrder`, the order of its
views in the switch: `"github"`, GitHub's, by default, or their numbers, `[4, 1]`, those named first and the rest after
them in GitHub's, so a view that comes later on GitHub stands last); its name, its views and their filter, columns,
groups (a board's swimlanes), sort and visible fields come from the project's saved views on GitHub. A project entry
with the keys of the form before (`id`, `name`, `field`, `filter`, `priorityField`, `hide`) is left out, and the board
says what it is now. The row below the tabs switches between the project's views, named, in the order of `switchOrder`;
`v` steps through them, a click picks one, and the board remembers the view shown per tab; at first it shows the first.
Each read of a view reads the project's views and fields once, then that view's items by its filter, on GitHub's side
(`items(query:)`), its hidden columns left out of that query (`-status:"Done"`), so a hidden column costs no reads.
Until the board has read a project once it names the tab "Projekt <number>"; that first read learns its views and reads
the first (or the one chosen last) in the same read, and the board keeps the views for the next start. Where GitHub no
longer has the view a tab shows (a board, a table or roadmap view, or the one chosen last before the board knew the
project's views), the board says so and the tab shows and reads the project's first view. A board view draws its columns
from the field the view's columns stand on: a single-select field's options in their order, an iteration field's
iterations in theirs (a completed one only where cards stand in it, or where it is hidden), and a column "Ohne <field>"
before them only where cards have no value there, always shown (a warning says so where `hide` names it, and its query
leaves no column out for that name); a view without such a field takes Status, as GitHub does, and a warning names it,
and one of a project without Status says it has no field for its columns. A card moves between them (`H/L`, `s`, a drag)
by either kind of field. Where the view groups its cards (GitHub's "Group by"), the board draws swimlanes: a band across
the columns per value its cards hold, in the field's order, the cards without one in a band "Ohne <field>" last; the
bands scroll as one under the columns' heads, `j/k` go through a column band after band and `h/l` keep the band where
the next column has a card in it. Within a column the cards follow the view's sort keys, one after the other, ascending
or descending, those without a value last either way; an unsorted view keeps GitHub's order. A sort key or a swimlane
field the board cannot read (reviewers, the dates an item keeps) orders nothing, and a warning says so; linked pull
requests order by how many an item has. A view whose filter finds nothing says so with the filter its query sent (with
hidden columns, with the terms that leave them out): GitHub answers a filter it cannot read with no items too, not with
an error.

A table view reads its items as a board view does (its filter, its sort keys, its "Group by") and draws them as GitHub's
table does: a head row with the view's visible fields in GitHub's order, the title first, then a row per item, its key
and title under the title (which takes the room the other fields leave, at least 200 pixels) and under each other field
its value by the field's kind: a single-select option as a chip in its color, an iteration's title, a number, a date
("3.12.", its year where it is not this one), a text, the assignees, the labels as chips, the milestone as a chip, the
repo, the parent's title, the sub-issues done of all ("15/22", as a swimlane names them), the issue type as a chip and
how many pull requests are linked; nothing for no value. Each field's head and cells are as wide as its kind takes
(`FIELD_W` in `src/lasso/ui/shapes/table.js`), and a longer value is cut. Where the fields do not fit and the table has
room beside the title, the title keeps its 200 pixels on the left and the other fields scroll sideways as one, their
heads with them: `h/l` and the left and right arrows by a field, Shift with the wheel or a sideways wheel by its move,
up to where the last field ends at the right edge; a thin bar below the rows shows where they stand, a group row spans
the table, and each view keeps its place while the board runs. A table with no room beside the title stays as before. A
field the board cannot read (reviewers, the dates an item keeps) keeps its head and stays empty below it, and one
warning names them all. The rows follow the view's sort keys as a board's cards do; where the view groups them, each
group has a row with its value's color, its name and how many of its rows show ("1/2" while the filter or "nur meine"
hides some), the groups in the field's order, "Ohne <field>" last; a group row is never selected, `j/k` pass over it.

A roadmap view draws as such a table, under its own name, as GitHub's API names none of the dates or the zoom a roadmap
shows: the title, then the project's date and iteration fields in its order, then Status where it has one. A table hides
no field: GitHub's visible fields decide. On a table `j/k` move over its rows, `Enter` shows the details, `o` opens the
item and `a` assigns it, as on a board; where the view groups or sorts by the assignees (or another field the item
holds), the row takes its place among the others at once. A view of a layout the board does not draw (one GitHub may
add) reads nothing and says "Ansicht „<name>“: Darstellung „<layout>“ kennt das Board nicht". "nur meine" and the filter
work on top of a view as before.

A GitHub board or table reads its items in pages of up to 100, one gh call each, after the one for the project's views,
up to the file's `limit` (1000 by default) and at most as many calls as full pages of it take; where that cuts them, a
note under the columns or the rows says how many it read.

### Hidden columns, long columns and the selection

A hidden column is not drawn: the line below the columns names the hidden ones ("ausgeblendet: Backlog, Done"), a click
on a name shows that column again, and the command menu's "Spalten…" opens a menu of every column, shown or hidden,
where `Enter`, a digit or a click hides or shows one. A column hidden goes at once; one shown again stays drawn from
that moment. Where the read its cards came from left it out, it keeps the cards it had, dimmed (one that read has in
another column draws there alone), below its head a spinner before "Lädt …" (with swimlanes, its head the spinner) and
in its head the count GitHub gave for it while hidden, until the read after it brings its cards; where that read fails,
it says "Karten nicht gelesen – r liest neu" (with swimlanes, its head "nicht gelesen – r liest neu"). A read that
started before a column was hidden or shown draws the columns as they are set when it lands. A long column draws whole
only the cards about what it shows, half its height above and below; every other card is an empty frame of the card's
height until the column scrolls near it: at once by the wheel or a key, within a tenth of a second by the scrollbar's
thumb, wherever the pointer is released (`src/lasso/ui/band.js`); a table and an Issues tab draw their rows so, the
others as empty frames of their height until the list scrolls near them. herdr before 0.1.18 tells a mod no scroll
position; there every card and row draws whole.

A click on a card or a list's row selects it; a click on one you chose (clicked before, moved to with the keys or
dragged onto another column; not one the board selected by itself) opens its details. Where the board selects another
item by itself (a refresh, the filter, a hidden column), open details close; a move onto an empty column closes them
too. The details take a third of the board's width, half of it beside a single column, but never less than 420 or more
than 720 pixels (detailWidth in `src/lasso/ui/helpers.js` has the rule).

### PR tabs

In each section of a GitHub PR tab the rows stand grouped by repo, each group where its first row would stand (so the
rows that ask something of you still lead), under a repo row with the repo's name and how many of its rows show, where
the section shows more than one group; a group of a foreign repo always has its row, named "owner/repo" with a chip
"fremd". Repo rows are not selected: `j/k`, the details and every action go over the pull requests alone, and a
section's count is theirs. The key of an issue or pull request of a foreign repo names its owner too ("owner/repo#12")
wherever it shows: in a PR row, on a board, in the details and their lines, the notices and the start dialog. `R` (or
"Repos…" in the command menu) chooses which repos the tab covers: its menu has a switch per repo with pull requests in
the tab and per repo turned off there, the owner's first, each with how many of its pull requests the filter and "nur
meine" let through, a foreign one marked "fremd", a turned-on one marked "✓"; `Enter`, a digit or a click turns one off
or on on this machine (`hideRepos`, above), at once and without a read. The tab draws no "Repos:" line. A turned-off
repo's pull requests show nowhere in the tab, and the counts of its sections and of the tab leave them out.

### Issues tabs

A GitHub context's Issues tab, which its `issues` entry in the file makes (`"issues": { "id": "issues" }`, with, where
wanted, `name`, by default "Issues", `limit`, `hideRepos` and `start`; its `id` its own among all contexts' Issues tabs,
and no other tab of the board has its tab's id), stands after its projects and before its PR tab and shows the owner's
issues as GitHub's issue list in a repo does, grouped by repo: a group row with the repo's name and how many of its
issues show ("1/2" while the filter or "nur meine" hides some), the groups where their first issue stands, then per
issue its key, title, issue type and labels as chips, its session, milestone, assignees and when it last changed, a line
across its top in its issue type's color. The row below the tabs switches between "Offen" and "Geschlossen" (`v`, or a
click; the board remembers the one shown), each a view of its own, read by GitHub's search for issues
(`is:issue user:<owner>`, or `org:` for an organisation, `archived:false`, `is:open` or `is:closed`, newest updated
first: GitHub's order, which each group keeps), in pages of up to 100 up to its `limit` (1000 by default, at most 1000,
as many as GitHub's search finds), the note "Nur die ersten …" after the last where that cuts them; the closed issues
are read when that view first shows, or by the prefetch. A closed issue's row has a stripe at its left by why GitHub
closed it, violet for completed and grey for not planned, as a duplicate or for any other reason; an open one keeps the
list's look. An issue that also stands on a project shows there too. Its repos are the owner's own with issues on and
not archived, read once while the board runs and again on `r`. `R` (or "Repos…" in the command menu) chooses which of
them the tab covers: its menu has a switch per repo, as a PR tab's has, with how many of its issues show, those with
issues first, where their first issue stands, then the others by name, then those turned off; `Enter`, a digit or a
click turns one off or on on this machine (its `hideRepos`, above). The tab draws no "Repos:" line. A repo turned off
goes at once, and its issues are left out of the search (`-repo:<owner>/<repo>`, for one of its repos), so the view is
read again; one turned on again gets a group row at the list's end with the spinner and "Lädt …" until that read brings
its issues ("nicht gelesen – r liest neu" where it fails), with no count in the menu. Beside "Offen | Geschlossen" the
field "Repo: Alle ▾" shows "Alle", the list grouped, or the repo whose issues show alone, without a group row; a long
name is cut with "…". A click opens its list under it, as a dialog's choice field does: "Alle", then one entry per repo
turned on with issues in the read, where its first issue stands, each with how many of its issues show, the one shown
marked; a repo turned off is not in it. Typing filters it, the arrow keys mark an entry, `Enter` or a click takes it,
`Esc` or a click beside the list closes it; the hint line names those keys while it is open. `V` (Shift and `v`, the
view switch's key) steps through the same entries without opening the list, after the last to "Alle" again. The board
remembers the choice per view, as it does the view shown, and a repo turned off, or one the next read finds no issues
in, goes back to "Alle", the choice forgotten. "nur meine", the filter and the tab's count work on top, as elsewhere
(the count is the whole view's); `j/k`, `Enter` (the details, as on a project), the start dialog and the sessions, `a`
and `o` work as on a project's table. A click on a group row, or `z` ("Gruppe zu-/aufklappen" in the command menu) on a
row of its group, folds the group's rows away and back; the row keeps its count, and its triangle, as a Sprint's story
has, points right while it is folded. A folded group's row takes the selection as an issue's does: `j/k` walk it, past
its folded issues, `z` or `Enter` on it unfolds it and selects its first issue, and a fold that takes the selected issue
away selects the group's row (a click chooses nothing, as on a story's triangle). There open details close, the hint
line says `Enter` "aufklappen" and leaves out `a` and `o`, which do nothing there, as the other actions on an issue. The
folds hold for both views of the tab, "Offen" and "Geschlossen", and the board remembers them per tab, after a restart
too; with one repo shown alone nothing is folded.

### Whether you have to act on a pull request

The GitHub PR list says whether you have to act on a pull request: such a row carries a mark with the reasons ("● Review
angefragt"), its details list them under "DU BIST DRAN", and in each section those rows come first, in GitHub's order,
then the others in theirs. On someone else's pull request the reasons are your review asked for, of you or of a team you
are in (a search that sets `review-requested:@me` found it), while you gave none or yours was dismissed ("Review
angefragt"); commits after your latest review, asked again or not ("neue Commits seit deinem Review"); your review asked
for again while yours is on its last commit ("Review erneut angefragt"); and an unresolved review thread you took part
in whose last comment is someone else's ("Antwort erwartet"), where you have a latest review (not a dismissed one) only
if that comment was published after it: a reply you answered with a new review asks nothing more of you, even while its
thread stays unresolved. Your latest review, for each of these reasons, is the last of your last 5 reviews on the pull
request that approves, asks for changes, or has a text or a comment that starts a thread; a reply in a thread alone,
which GitHub files as a review too, never counts, nor does one with neither text nor comments. Where none of the 5
counts, you have none: every such comment counts. Where GitHub sends too little to tell whether one of them counts (it
reads each one's first 10 comments), the reasons count it, and where that is all that decides them, the row is not
wholly read (its details say "deine letzten Reviews nicht ganz gelesen"). Where GitHub sends no time for the comment or
the review, the comment counts. One you reviewed that asks nothing of you says "wartet auf Autor", unless it says
"ungelesen" (below). On your own: changes requested ("Änderungen gewünscht"), unresolved threads whose last comment is
someone else's ("2 offene Threads"), failing checks ("Checks rot"), a merge conflict ("Konflikt"), and with none of
these: "bereit zum Mergen", where it is no draft, no review is still required (approved, or a repo that asks for none),
its checks passed or it has none, and it merges without conflict (not while GitHub still works that out). Comments as
such are no reason, except through "ungelesen": on yours and others' alike, it comes first among the reasons where
GitHub's own unread list for you holds the pull request: your unread notifications, as the bell on github.com shows
them, which the list reads once per refresh. Opening the pull request on GitHub marks it read there, and the mark goes
with the next refresh. Only a classic token or gh's own login (`gh auth login`) may read them. Where they cannot be
read, no row says "ungelesen" and the list's notes above it say why; an unread one about a pull request whose address
the board cannot read marks no row and is counted there. Where the rows show before the notifications are in, a grey
line above says they are still being read. It reads each pull request's first 10 review threads in its one request and,
for those with more, the first 50 in one more per 100 of them, and of each thread the authors of its last 10 comments (a
thread you took part in only before its last 10 comments counts as one you did not), and your last 5 reviews; it asks gh
for your login until it knows it, which the reviews need before the list's answer names it. Where it could not read all
it needs (an error at the pull request, a part GitHub did not send, more than 50 threads, reviews it cannot tell apart
where that decides, or reviews read for another login than the answer names), nothing says "wartet auf Autor" or "bereit
zum Mergen": the row says "? nicht ganz gelesen" where it names no reason and adds "· ?" after its reasons where it
names some, checks GitHub sent an error for show "?", and the details list what is missing as warnings after the checks.
Where it has more threads than it read (more than 50, or more than 10 where the second request failed), a count of your
threads gets a "+" ("3+ offene Threads"). A pull request GitHub sent as nothing for an error is named among the list's
notes above it ("1 Treffer in „Meine“ nicht gelesen: …"). A settings file may share three sections, as the test
fixture's does: "Zu prüfen" (review asked of you), "Meine" (opened by you) and "Geprüft" (open pull requests you
reviewed and did not open, `reviewed-by:@me -author:@me`): GitHub drops a review request once the review is given, so
without it a reviewed pull request would leave the list. A pull request that asks your review again shows in "Zu
prüfen", the first section that finds it. A settings file without that search keeps working and shows no reviewed pull
requests. Without the login gh runs as, nothing is marked but "ungelesen". The header of `src/lasso/main.js` says how
many of GitHub's points and REST requests an hour the list's requests cost.

### Cards

A card, on a GitHub board and on the Sprint's taskboard, shows one line per topic, each only where it has something, so
a card without them stays as compact as before: its key with its priority at the right ("P1": on GitHub the option of
the project's single-select field "Priority", where it has one, in that option's color; on Azure the work item's
priority, 1 red, 2 orange, 3 and 4 grey), its title, its milestone as a grey chip and its parent ("Teil von #1735 [Epic]
…", cut short with "…" where it does not fit; the repo's name before the number only where the parent lives in another
repo; on Azure its id and title), its type and labels (or a work item's state), and its progress: "14 / 25", a bar of
one segment per sub-issue (one continuous bar above 30), its done part green, and "56 %", rounded down. Its session (a
sure one by what its agent does, in that status's color; "○ Kandidat" where it has only likely ones), "speichert …"
while a change of it is written, and its assignees end its progress line, or its chips' line where it has no progress.
On the Sprint a story's progress counts the tasks in its row, done by the state their column shows, and a task names its
parent only in "Ohne Story" (its story's row names it otherwise); the Sprint reads, in one query more, its tasks'
parents outside it with each refresh and the titles of its stories' parents where it does not keep them; it keeps those
for four hours (`r` reads them again). The board's query reads priority, milestone and parent at no extra cost; the
header's "Calls:" says why.

### Colors

The board's colors are the theme's, or tints of them. A column's head sits on a tint of its status color, and each card,
on the Sprint's taskboard too, has a narrow edge in it; which theme color a status or a state has, its source says. A PR
list's section has a tone, its `tone` in the file (one of copper's hues but orange: red, green, yellow, blue, violet,
teal), else the next of blue, violet, teal, green, yellow and red by its place that no other section sets: its head
shows its name and count in that tone on a band of its tint, as a column's head does, and each of its rows has a thin
stripe in it at its left, the accent while the row is selected. The mark on a pull request you have to act on is in
copper's orange, which no section and no check state takes; on a theme without copper's colors, in the theme's
foreground, since each of its hues is a section's or a check state's. Labels are chips in their GitHub color, brought
onto the theme's hues by hue, grey ones muted; issue types are chips in their named GitHub color, pink as violet. An
Epic by its "[Epic]" title alone gets an "Epic" chip in its "epic" label's color, in place of that label's own chip, and
the details name it an Epic. A thin line across the top of a card or row is in its type's color: on Azure, of every work
item, the color the project's work item types define (kept as makeAzure says), brought onto the theme by hue as a
label's is; on GitHub, of an issue with an issue type, that type's named color as its chip has it. A type without a
color, and an item without a type (an Epic by its title too), has no line; where the Backlog could not read the types,
or where they name their colors in a form the board does not read, the view says so and draws none.

The copper themes carry copper's colors for mods, and there the board draws in them: its seven hues (red, orange,
yellow, green, teal, blue, violet; a label's red reaches further toward orange than halfway, so GitHub's dark reds stay
red) and its neutral, text and lines in their text color (`copper-<color>-text`), a chip or a head on their tinted step
(`copper-<color>-3`, or `-4` where step 3 stands too close to the card or column it is drawn on), a selected card or row
on the theme's `selected`, copper's blue step for it, and a column a card is dragged over keeps its ground, marked by
the accent border. A theme without those colors (catppuccin-mocha) draws in its red, green, yellow, blue, violet and
teal, an issue type's or a priority's orange as yellow, the mark on a pull request in its foreground, with its colors at
a low alpha under chips and heads, a selected card or row on a tint of the accent, so its chips stay readable, and a
column a card is dragged over on the theme's `selected`. `src/lasso/ui/tones.js` holds the label and type colors, which
theme takes which colors, the selected background and how strong the tints are.

### The details panel and related items

The details of a GitHub issue show its description formatted, as GitHub does (its Markdown drawn by herdr's TextView:
headings, lists, code, links, tables; its HTML shows as text, its comments not at all, but for one not closed, one that
starts in code, or one that spans an empty line without starting a line, which shows as text; "keine Beschreibung" where
it has none), then its parent ("ÜBERGEORDNET", where it has one), its sub-issues ("UNTERAUFGABEN · 7/11", the count the
card shows; the first 50, with "erste 50 von N" where it has more) and the pull requests linked to it by a closing
keyword or by hand in its Development sidebar, open, merged or closed ("VERKNÜPFTE PRS", where it has any), each with
its key, title and state, a closed or merged one dimmed, a draft marked, and how many GitHub sent without access. The
details of an Azure work item, on the Sprint and on the Backlog, show the same: its description formatted from its HTML,
keeping only plain formatting tags (`lib/description.js` lists them and says why; any other tag goes and its text stays,
a `<pre>` shows as code that wraps), its parent ("ÜBERGEORDNET") and its children ("UNTERAUFGABEN", each with its state,
a done one dimmed, and how many the query did not find; one query reads both) and the pull requests linked to it, each
by its id only ("!57 Pull Request"): reading a pull request's title and state would cost an az call each. A
description's images are never loaded: herdr's TextView would fetch them from wherever the text points. A Markdown image
`![alt](url)`, and an `<img>` tag in Markdown or HTML, show as a link "Bild: alt" to an http or https URL (the text
alone for any other). An image by reference shows as a link "Bild: alt" where it names its reference and that is defined
(`![alt][ref]`), else as text (`![alt][]`, `![ref]`). A link opens in the browser, http and https only.

A description taller than about 12 lines shows folded to that height with "… mehr (z)" ("(z)" where `z` folds it then);
`z` or a click unfolds it and folds it again. `z` folds what is where the keyboard is: the description while the details
panel has it, and while the board has it the Sprint's story or the Issues tab's group there, the description on a view
that folds nothing of its own (an Issues tab showing one repo alone among them). What reading them costs and what a
refresh keeps of them, the header of `src/lasso/main.js` says; `r` reads them again while they are open.

While they show, or the details list a session (on any item), `Tab` moves the keyboard into the details panel and back
(`Esc` gives it back too; elsewhere, and while the filter is typed, `Tab` stays herdr's): there `j/k` walk those lines,
each scrolled into view, and then the sessions' lines under "SITZUNG", which always show; with no line selected they
scroll the details a line, `j` until the first line shows whole, which it then selects. `ctrl-d` and `ctrl-u` scroll
half the details' height, `gg` and `Home` go to the panel's top with no line selected, `G` and `End` to its bottom on
its last line; these glide there in 120 ms with an ease-out, herdr's native transition of the details' top, the first
press after any other move too, while `j/k`, the mouse wheel and a change of the details' heights move them at once. The
board scrolls the details itself (herdr gives a mod no scroll position to set), so they have no scrollbar to drag: the
mouse wheel scrolls them, and a thin mark at the right shows where they are. `Enter` shows a line's item in the panel, a
level down: a parent's, a sub-issue's or a child's description, its own related items and its state; a pull request as
the PR list's details show one (its author, review, draft mark and branch and, on GitHub, its assignees and checks),
with its state, read by one more gh call, on Azure by `az repos pr show` (its reviewers' votes as the review). A line
whose item the panel cannot read says so, and `o` opens it. The panel's top names the way down (`tender#914 › #2217`, on
Azure a work item by its number alone); there `j/k` walk that item's lines, `Enter` goes further down, to any depth, and
`Esc` goes back up a level, to the line it came from, marked and scrolled into view. The board's selection stays where
it was. `o` opens the marked line in the browser; with no line selected `Enter` and `o` act on the item the panel shows:
at the top what they do on the board, on a level that item's session and page, as the hint line says. On a level `s`,
`a`, `H/L` and a story's `z` do nothing, since they act on the board's item (the command menu still offers them under
its heading), and `Tab` back to the board closes the levels. The command menu's "Zeile auf dem Board", and the panel's
button of that name while a line is marked, select the line's item where a shown column holds it, its details shown at
the top, and otherwise say that it is not on the board. A click on a line does what `Enter` on it does. `r` reads each
level's related items again; a level whose item is no longer among the lines of the level above goes, and the board says
so, where those lines came whole (lines that could not all be read, or were cut short, decide nothing).

### Sessions and the start dialog

`Enter` opens the details, a second `Enter` goes to the item's most urgent sure session that has a place to go to
(blocked, done, working, idle); where it has none but other sessions (sure ones in no terminal, likely ones), it first
names them and offers "Zur Sitzung springen" for each in a terminal, "Trotzdem neue Sitzung starten" and "Abbrechen"
(`j/k` and `Enter`, a digit or a click; `Esc` cancels); its action and button say "Sitzung wählen" where one of them is
in a terminal, else "Agent starten" ("Review starten" for a pull request), as the question then only confirms a start.
With no session at all, or "Trotzdem neue Sitzung starten", it starts one: a new tab on the chosen machine, in the
folder of the repo chosen under "Repo" (where it lies: "Repos auf diesem Rechner", below), whose agent gets the first
message the settings file sets (`/implement <n>`, `/pr-review <n>` for a pull request) and makes its own worktree. In
the start dialog `Enter` starts the session from every field. The first message grows with its text up to six lines and
then scrolls (`PageUp`/`PageDown`, herdr's own keys there); shift-`Enter` breaks the line. The board binds `Enter` in
the message's own key context (why: the comment above `MESSAGE_KEYS` in `src/lasso/ui/modals/start.js`); a load of
`keys.json` drops that binding and the board's `Tab` and shift-`Tab`, so until the board binds its keys again those keys
in the dialog's text fields are herdr's own (in the message they indent and outdent). The first `Enter` in the message
after such a load binds them again and puts the message back as it was before that `Enter`. Where that `Enter` put in
only its one line break, in place of the selection, it starts; where it put in more (several cursors), it starts nothing
and asks for `Enter` once more. The choices "Repo", "Agent", "Rechner" and "Öffnen in" work alike: `←`/`→` (or `h`/`l`)
step through the entries in place, space or a click opens a list under the field, whose filter then has the keyboard.
Typing filters the list, `↑`/`↓` (or `ctrl-n/p`, `ctrl-j/k`) mark a row, `Enter` or a click takes it and closes the
list, and `Esc` or a press beside the list closes only the list. The hint line names the keys of the field that has the
keyboard. "Öffnen in" says where the tab goes, with "Neuer Space …" and the chosen machine's spaces. An existing space
gets the tab, in the repo's folder whatever the space's own; a new space takes the name typed in the field that then
shows, prefilled with the short name of the repo chosen (its key's last part, the session runs there). Preselected is
the space of that name, ignoring case, else the space you are in, else that machine's first; "Neuer Space …" only where
the machine has none. Another machine in "Rechner" chooses anew among its spaces, unless a new space with a name you
typed is chosen; a machine whose spaces herdr has not read says so and offers only a new space. A chosen space that
closes while the dialog is open is said there, and the dialog starts nothing until you choose again; for one chosen on a
machine whose spaces herdr is reading (again), it starts nothing until they are read. "Repo" offers every repo on the
machine chosen under "Rechner" ("Repos auf diesem Rechner", below), each by its key with its folder beside it, for an
item of any source; the closed field shows the chosen repo's folder beside its key too. The item's own repo is
preselected (a GitHub item's repo, the repo of an Azure pull request's repository, by its project and name, once the
details have read it); where the machine has it in more than one folder, none is: the dialog names those folders and
asks for one, and where the machine has it in none the dialog says so and asks for one (not while no folder is set, nor
while a repo's remotes are not read). A repo chosen stays chosen where the other machine has it too, in the same folder
where it has it in several. A work item has none of its own: the first time nothing is chosen, and `Enter` then starts
nothing and says "Repo wählen"; after a start the view's next dialog preselects that repo where it is among the repos
listed, and otherwise, where others are listed, says that it is not (a folder an older board kept in its place is not
taken); a pull request's start is not remembered. The repos with a folder of their own are listed while the folders are
read, and stay where they cannot be. A listing that fails says why in the field; a folder that is not there or cannot be
read is named, and so is a repo whose remotes git did not read; where no folder is set the dialog says what to set in
the settings file, and where nothing is listed it names where the folders are set; with no repo listed it starts
nothing. In the start dialog and the create dialog `Tab` and shift-`Tab` move between the fields, from the message or
title too: the board binds them in its own key context (the comment above `BOARD_KEYS` in `src/lasso/main.js`). The tab
is named after the item (`tender#2845 …`, `AB#456 …` for a work item), which is one way the board finds it again. The
details' "SITZUNG" lists every session of the item, the sure ones (a dot in their agent's status color, and that status)
before the likely ones (a ring and "Kandidat"), one per place with every reason it was found by; a click, or `Enter` on
its line in the details panel, goes there (its space, tab and pane). Sure: the item's key (`tender#3000`, `AB#101`,
`!57`; on GitHub also with its repo's owner, `owner/tender#3000`, the only key that names an item of a foreign repo) in
a space's, tab's or pane's name, or a bare `#3000` there in a folder of the item's repo; on GitHub its number in the
branch of any terminal in a folder of its repo (a part that starts with `3000-`, or a last part `3000`; a pull request's
own head branch) or in a worktree's folder below `<repo>.worktrees/` (its first two parts there); the name of a Claude
Code session running on this machine that names the item so. Likely: an open task in such a session's task list, or a
terminal's title, that names it so. A number stands alone (`#12` is not in `#123`), and an Azure work item counts only
by its whole key. A Claude session shows in the pane whose terminal runs its process or one of that process's parents;
else, where it is the only Claude session in its folder not found by its process, in the one pane on this machine in
that folder whose agent reports itself as Claude Code and runs no other session; where neither is found, it is listed
with "kein Terminal gefunden". A Claude session in no terminal shows the status Claude Code writes (busy and shell:
"arbeitet", waiting: "wartet auf dich", idle: "bereit"); one in a pane shows that pane's, like any place, and Claude
Code's where the pane has none. "SITZUNG" names a status Claude Code does not write. The board reads the files of the
sessions whose process runs (`~/.claude/sessions/<pid>.json`, or under `CLAUDE_CONFIG_DIR`; never the `.key` files
beside them) and, where `ps` runs, is Claude Code's by `ps`'s name for it (`claude`, `claude.exe`, a version number as
the native install's binary is named, or node's with Claude Code in its arguments; "SITZUNG" names a file of another
program's process, and without `ps` that every file is taken unchecked), `ps`'s processes and those sessions' task lists
(`tasks/session-<the id's first eight characters>/`) with sh, off the draw (when, and what it costs: the header of
`src/lasso/main.js`); a draw looks each card up in an index it makes once. A file it cannot read, or not in the shape
Claude Code writes, is left out, as is the rest of an output herdr cut short, and "SITZUNG" says so.

### Status changes and assignees

A status change shows at once and is written to GitHub or Azure; a refusal moves the card back (or sets the state back)
with the error, and a write without a clear answer refreshes the board and then says where the card is, or which state
the work item has. A state set on Azure refreshes the Sprint either way, since which column it puts a task in is Azure's
to say.

Who an item is assigned to shows the same way on both sources, by name (on GitHub the login where the account has no
name): on a card and a story after its state or chips, in the Backlog's "Zugewiesen" column and in the details
("zugewiesen: …"); the filter (`/`, above) finds it. `a` on a GitHub card, a Sprint's story or task or a Backlog's row
opens a picker: "Ich", "niemand", then the people of the item's repo that GitHub lets it be assigned to (the first 100),
or the members of the view's team on Azure, narrowed by typing; `↑`/`↓` (or `ctrl-j/k`, `ctrl-n/p`) mark one, `Enter` or
a click assigns it. Ten show at a time, the window following the mark and moved by the mouse wheel, as in the command
menu. It always sets exactly one person, or no one: on GitHub the chosen one replaces all assignees. The people are read
once per repo or team and kept while the board runs; where they cannot be read, the picker and a toast say why, and it
still offers "niemand" (and "Ich" on Azure, which az resolves itself) with no row marked, so that `Enter` assigns no one
until a row is chosen. A draft takes no assignment. The change shows at once and goes back with the error where it is
refused, as a status change does; one without a clear answer refreshes the view and then says who has the item.

### Repos on this machine ("Repos auf diesem Rechner")

The start dialog finds the folder of an item's repo, for every source, in the repo folders `repoFolders` at the top of
the settings file names (`"repoFolders": ["~/Repos", "~/work"]`; `~` is that machine's home; each once, a trailing `/`
aside), as they are on the machine chosen in the dialog: each git repository directly beneath one of them (a folder
holding a `.git`, a worktree's file too) is a repo there, unless its path holds a line break (herdr's log names it:
`board: repos left out[ on <machine>] for a line break in their path: <folder>, …`, each line break a `?`). A repo is
known by its remotes, not its folder's name: by the URLs of its `origin` and its `upstream`, owner/repo on GitHub
(`https`, `ssh` and `git@` forms), project/repo on Azure DevOps (`dev.azure.com/<org>/<project>/_git/<repo>` and
`<org>.visualstudio.com/[DefaultCollection/]<project>/_git/<repo>`, without `<project>/` for the project's own repo, and
`ssh.dev.azure.com:v3/<org>/<project>/<repo>` or `vs-ssh.visualstudio.com:v3/…`), and host/path on any other host; so
`~/Repos/sample-fork` with the origin `sample-org/sample-app` is `sample-org/sample-app`, and a fork with its `upstream`
is found under both keys, the place for the pull requests of either. A repo without either remote goes by its folder's
name, and so does one whose remotes git cannot read (no git on the machine, a `.git` it cannot read), which the dialog
names (where git is not installed on the machine, it says only that) and herdr's log too, with git's exit status
(`board: remotes not read[ on <machine>]: <folder> (git <status>), …`). Keys compare in any case. Repos of one key in
more than one folder are all listed, in the folders' order: the dialog preselects none of them, and herdr's log names
them (`board: repo <key>[ on <machine>] in more than one folder: <folder>, <folder>`). A repo with a folder of its own,
`repos.<owner/repo>.checkout` (`"repos": { "sample-user/tender": { "checkout": "~/src/tender" } }`; a blank one is an
error: while it stands, the entry holding it does not apply), takes the place of those of its key in the repo folders,
on every machine; it is listed while the repo folders are read, its folder is looked up when the session starts, and
where that folder is missing the dialog names the setting and starts nothing. Listing the repos costs sh calls (the
header's "Calls:" says what that costs). `repoFolders` under `sources.azure` or at a team, and a `checkout` in `start`
or a view's `start`, are an older form: the board names where they stand now, and leaves out the team, the tab whose
start holds it, or the file's whole `start`; the rest of `sources.azure` is read.

## campfire

campfire shows the conversation of a Claude Code session in a herdr terminal as a chat in a pane beside the terminal:
your messages as bubbles, the answers' text as Markdown, an answer and the thinking before it as they are written, and a
small fire while the session works; tool steps, images and a text field come later. It reads no session files itself:
the Claude Code mod campfire-claude starts a helper process with each interactive Claude Code session in a herdr
terminal, which serves the session's conversation on `127.0.0.1` and writes its address and a token into the terminal's
label `campfire`; the chat asks that address with herdr's `fetch`, the token in a request header.

campfire is in beta: what it shows and how it behaves may still change between releases.

1. Install campfire-claude in Claude Code, as a plugin (it needs `node` on Claude Code's PATH):

   ```text
   /plugin install campfire-claude --marketplace danielcopper/herdr-mods
   ```

2. Copy the `campfire/` folder of a release's archive, or a checkout's `mods/campfire/`, to
   `~/.config/herdr-app/mods/campfire/`.
3. Start `claude` in a herdr terminal, then, with that terminal focused, open the chat beside it:
   `herdr-app do pane.split --direction right --mod campfire`. The chat keeps that terminal while it stays open; a
   `terminal` in its props (`{ "terminal": "t7" }`) names another.
4. Optionally, `~/.config/herdr-app/campfire/settings.json` says how thinking shows
   ([RECIPE.md](mods/campfire/RECIPE.md), "Settings").

What it reaches: the chat asks `127.0.0.1` with `fetch`, reads its settings file and runs no programs; campfire-claude
runs the helper with `node` and reports to it on `127.0.0.1`; the helper reads the session's transcript and runs herdr's
`hc label` and `hc get`; [SECURITY.md](SECURITY.md) says more.

## Develop

Clone to `~/Repos/herdr-mods` (or anywhere) and link herdr's mod folder to the checkout's:

```sh
git clone https://github.com/danielcopper/herdr-mods ~/Repos/herdr-mods
ln -s ~/Repos/herdr-mods/mods/lasso ~/.config/herdr-app/mods/lasso
cd ~/Repos/herdr-mods && mise run setup
```

- **Layout**: a mod `<name>` is its mod folder `mods/<name>/` (what it holds: `GLOSSARY.md`, "Mod folder"), its modules
  in `src/<name>/` (`main.js` the entry) and its tests in `tests/<name>/`. Every mod folder carries a `RECIPE.md` and a
  `preview.png`, as herdr's sharing convention asks; the tests fail without either. A new mod is these three folders and
  a package in `release-please-config.json`; the build, the tests, the checks, the hooks and the release take it up from
  there. By hand it needs a row in the table of mods at the top, an option in the Mod field of the issue templates in
  `.github/ISSUE_TEMPLATE/`, a section of its own under "Scope" in `SECURITY.md` and a paragraph in "What This Is" in
  `CLAUDE.md`. A Claude Code mod `<name>` is its plugin folder `plugins/<name>/` (its manifest, hooks module, helper and
  its own `*.test.ts`, with the recorded sequences in `tests/sequences/`, inside the folder, as Claude Code's test kit
  imports nothing from outside it), an entry in `.claude-plugin/marketplace.json`, a package in
  `release-please-config.json` (which writes its version into `.claude-plugin/plugin.json`) and, for its helper, tests
  in `tests/<name>/`.
- **Preview**: a mod's `preview.png` is rendered from `previews/<name>/index.html`, a replica of the mod drawn in HTML
  with its own sizes and theme colors and example names, or a screenshot of the mod in herdr with sample content, framed
  in HTML (campfire's), by `scripts/render-preview.sh <name>` (headless Firefox: a `firefox` on the PATH, else the
  flatpak `org.mozilla.firefox`). Its fonts are herdr's, beside it with their licences. Render it again when what it
  shows changes; CI does not.
- **Fire**: campfire's working line shows `mods/campfire/fire.gif`, which `node scripts/campfire-fire.mjs` draws; draw
  it again after a change of the script. `--check` writes nothing and fails where the GIF is not what the script draws;
  the tests run it.
- **Colors**: a mod draws only in the theme's colors or tints of them (campfire's fire, a GIF in colors of its own, is
  the one exception), and its tests cover at least one copper theme (copper-dark, copper-light) and one theme without
  copper's colors, as lasso's do: its test "UI: each draw takes its colors from the theme it draws in, after a switch of
  the theme too: label chips by their color's hue, priorities, column dots and card edges, through copper-dark,
  catppuccin-mocha, copper-light, copper-dark without copper's colors and copper-dark again" draws with the themes in
  `lib/themes/`, which every mod's tests read.
- **Setup** `mise run setup`: the tools `mise.toml` pins, and `core.hooksPath .githooks` (the pre-commit hook formats
  staged Markdown with deno).
- **Build** `mise run build` (without mise, `node build.mjs`): a mod is written as modules in `src/<name>/` and built,
  with the `lib/` modules it imports, into the one file herdr loads, `mods/<name>/main.js`; commit both. The build
  writes nothing unless every mod builds. `mise run build:check` (`node build.mjs --check`) writes nothing and fails
  where a mod's `main.js` is not its fresh build. The header of `build.mjs` says why, and the rules it enforces for the
  modules.
- **Test** `mise run test` (`scripts/test.sh`): the repository's tests in `tests/` (the build, check-private, the fire
  GIF `scripts/campfire-fire.mjs` draws, and how the repository holds its mods: a new mod, each mod folder's `RECIPE.md`
  and `preview.png`, the pre-commit hook, the releases and their archive), then each mod's tests in `tests/<name>/`
  twice, against its `mods/<name>/main.js` and against its `src/<name>/main.js` (a module that uses a name it does not
  import fails only there); a mod without tests fails. Then each Claude Code mod: `claude plugin validate` and
  `claude plugin test` on its folder (Claude Code on the PATH; CI installs it), and its tests in `tests/<name>/`, which
  start its helper process for real. node's test runner runs the test files under node's permission model: reads only in
  the repo and the temporary folder, writes only in the temporary folder; a node a test starts is bound by it too,
  unless started without `NODE_OPTIONS`, as the helper's tests start the helper process; other programs,
  `claude plugin test` among them, are not. `mise run test --test-name-pattern=UI` runs those whose name matches;
  without mise, `node --test tests/lasso/lasso.test.mjs` from the repo runs one file. lasso's tests check the board's
  data functions and its key paths through a fake herdr, against sample answers of gh, GitHub and az; the test file's
  header says which answers are recorded, which built by hand and which written from the documentation.
- **Coverage** `mise run coverage` (`scripts/coverage.sh`): runs the repository's tests, each mod's against its
  `src/<name>/main.js` and each Claude Code mod's helper tests in `tests/<name>/` once more, without the permission
  model, under which node collects no coverage, and writes `coverage/lcov.info`. CI's `sonarcloud` job hands it to
  SonarQube Cloud, whose quality gate checks each PR.
- **Lint** `mise run lint`: the Markdown formatting (`deno fmt --check`).
- **Gate** `mise run gate`: what CI runs, one after the other: the build check, the tests, the coverage run, the
  Markdown check and gitleaks over the history.
- **Release**: release-please, one package per mod and per Claude Code mod in `release-please-config.json`; a release is
  tagged `<name>-v<version>` and attaches `<name>-v<version>.tar.gz`, the mod's or Claude Code mod's folder as the tag
  holds it, as `<name>/`, with its `.sha256`.
- **Private names** `mise run check-private`: fails where the repository names one of these values of your own settings
  file for lasso: a GitHub owner, a hidden repo, a name a PR section's search qualifies by (`org:`, `repo:`, `user:`,
  `team:`, `author:` …), the Azure organisation, a project or team, a repo folder (not one of a single part below the
  home, such as `~/Repos`), a repo or its checkout, a machine. It looks in the files git tracks or would track, the
  index, every commit no remote has (its files and message), every local annotated tag's message, and the names of the
  local branches and tags, each value also URL-encoded and with `+` for a space; in a file git diff would call text, a
  message or a name never as part of a longer word. It names a hit in a file by file and line (`README.md:12`,
  `index: README.md:12` or `<commit>: README.md:12` for one in the index or a commit), in a commit's or tag's message by
  the commit or tag and the line (`<commit>: message:3`), and in a branch's or tag's name by that name. In a file or
  blob git diff would call binary (a NUL byte in its first 8000 bytes) it reads only the runs of 4 or more printable
  characters, ASCII or UTF-8, as `strings` does, and looks there only for the forms of a value of 4 or more characters,
  in any case and wherever they stand, also inside a longer word; it names such a hit by file and the byte its run
  starts at (`preview.png@37`), and where a value has fewer than 4 characters, the line that reports no hit says it was
  not looked for in the binary files and blobs. The repository's own owner, a bare handle in `.github/CODEOWNERS`, is
  left out. It reads the file as the board does, and refuses one the board finds a problem in. Without the settings file
  too, it fails where a commit no remote has, by its author or committer, or a local annotated tag, by its tagger,
  carries an e-mail address that is no GitHub noreply address (`…@users.noreply.github.com`). The pre-push hook runs it
  before every push; CI has no settings file and does not run it. Test data uses sample names (`sample-user`,
  `sample-org`, `Example Project`); the exceptions are the maintainer's public repos `tender` and `atlas`, and public
  URLs (`rommapp/romm`, `libretro/ps2`) in the tests that parse remotes.

herdr may not see a change made in the checkout behind the link (it does not for a linked file): where the board keeps
the old version after a build, `touch -h ~/.config/herdr-app/mods/lasso` or restart herdr.

## License

[MIT](LICENSE)
