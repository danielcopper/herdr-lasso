# herdr-mods

The owner's mods for the herdr desktop app. The first is lasso, a board of one's own work from GitHub and Azure DevOps,
with each item's agent sessions; the second is campfire, a Claude Code session's conversation as a chat. This glossary
fixes what the project's terms mean; the UI's German word stands beside a term where the board shows one. The decisions
behind them are in the issues.

## Language

### The collection

**Mod**:\
One herdr mod of this repository, with its own version and releases: its **mod folder**, its modules in `src/<name>/`
and its tests in `tests/<name>/`.\
_Avoid_: plugin, package

**Mod folder**:\
A mod's `mods/<name>/`: exactly the folder herdr loads (the built `main.js`, `mod.json`, its assets, `RECIPE.md` and
`preview.png`), with the `version.txt` and `CHANGELOG.md` release-please writes there; a link in
`~/.config/herdr-app/mods/` and the release archive point to it.\
_Avoid_: load folder, dist, output folder

**Library** (`lib/`):\
The modules more than one mod imports. The build puts those a mod imports into that mod's built `main.js`. Its `themes/`
holds the theme files every mod's tests draw with.\
_Avoid_: shared, common, utils

**Claude Code mod**:\
A plugin of this repository for Claude Code that goes with a mod, as campfire-claude goes with campfire: its **plugin
folder** `plugins/<name>/` (manifest, hooks module, helper and its own tests), listed in the repository's marketplace,
`.claude-plugin/marketplace.json`, with its own version and releases. Claude Code installs it as a plugin; "mod" alone
is always a herdr mod.\
_Avoid_: extension, Claude plugin

### The chat (campfire)

**Chat** ("Chat"):\
The campfire mod as one copy on the screen: one session's conversation, in a pane, the **chat pane**, beside its
terminal.\
_Avoid_: transcript view, log

**Conversation** ("Gespräch"):\
What the chat shows of a session: its **rows**, each a message typed at the prompt, or a slash command or a shell
command (`!`) run there, drawn as a **bubble**, an answer's text or what a built-in or shell command wrote, drawn as
Markdown (a shell command's as a code block), or a **thinking**. Tool steps and the session's own notes are not part of
it.\
_Avoid_: transcript (that is Claude Code's file), history

**Thinking** ("Denkt …", "Gedacht"):\
What the model thought before an answer, as a row, as campfire's settings file says: open while it lasts and then open
or folded to one line with its duration, or never shown. It exists only live: the helper process keeps each one it was
told of for as long as it runs, before the answer it led to or, where no saved answer follows it, after the row that was
last when its turn ended; Claude Code's file holds none.\
_Avoid_: reasoning

**Live row**:\
A row of the turn under way that Claude Code's file does not hold yet, a thinking or an answer's text so far, as
campfire-claude reports it to the helper process piece by piece; once the file holds the answer, its saved row takes the
live row's place.\
_Avoid_: stream, draft

**Working line** ("Arbeitet"):\
The line below the newest row with campfire's small fire, while the session is busy.\
_Avoid_: spinner, loader

**campfire's settings file**:\
`~/.config/herdr-app/campfire/settings.json`, this machine's alone; what it holds: `mods/campfire/RECIPE.md`,
"Settings".

**Helper process**:\
The process campfire-claude starts with an interactive Claude Code session in a herdr terminal and ends with it; it
serves the session's conversation on `127.0.0.1` and names its address and token in the terminal's label `campfire`.\
_Avoid_: server, daemon, sidecar

**Recorded sequence**:\
A session's transcript lines, what the Claude Code mod reports of a turn, and the conversation the helper process serves
for them, in `plugins/<name>/tests/sequences/conversation.ts`: the helper's, the chat's and the Claude Code mod's tests
run on the same ones.\
_Avoid_: fixture, sample

### Where the board shows

**Board**:\
The lasso mod as one copy on the screen: its top bar, the shown view, the details panel and the hint line.\
_Avoid_: dashboard, app

**Board tab**:\
A herdr tab whose one pane is the board, named "Board".

**Board layer**:\
A stack in a layout with a block of the shown tab and a block of the board whose props say `layer`; it shows one of the
two in the same place. The board finds it by that shape, never by ids.\
_Avoid_: overlay, popup

### What the board shows

**Source**:\
Where items come from: GitHub or Azure DevOps.

**Context** ("Kontext"):\
One GitHub owner (a user or an organisation) or one Azure project, as the settings file names it; the top bar switches
between contexts.\
_Avoid_: account, workspace

**Tab**:\
One entry of a context in the top bar: a GitHub project, an Issues tab or a PR tab; on Azure a team or the project's
pull requests. A herdr tab is always called a herdr tab.

**View** ("Ansicht"):\
What a tab shows at one time, read and saved on its own: a project's saved view (board, table or roadmap), a team's
Sprint or Backlog, an Issues tab's "Offen" or "Geschlossen", a PR tab's list. The view switch in the row below the tabs
chooses among a tab's views.\
_Avoid_: page, screen

**Item**:\
One thing a view lists: an issue, a pull request, a draft or an Azure work item. A **card** is an item drawn in a
column; a **row** is an item drawn in a table or list.

**Column** ("Spalte"):\
On a board view, one value of the field the view's columns stand on (a single-select option or an iteration), plus "Ohne
<field>" for items without one; on the Sprint, one taskboard column. A **hidden column** is one the view's `hide` lists:
not drawn, and on GitHub left out of the read.

**Swimlane**:\
On a board view that groups its cards, the band across all columns for one value of the group field.\
_Avoid_: lane row, group (a group is a repo's rows in a list)

**Section** ("Abschnitt"):\
One part of a PR tab: the pull requests one GitHub search finds, under its name, in its tone. All GitHub PR tabs share
the same sections.\
_Avoid_: group, query

**Group** ("Gruppe"):\
In a PR section or an Issues tab, the rows of one repo under a repo row; an Issues tab's groups fold.

**Tone**:\
A section's color, one of copper's hues but orange, for its head and the stripe on its rows.

**Mark**:\
On a pull request you have to act on, the "●" with its **reasons** ("Review angefragt", "Checks rot", …), in copper's
orange, or the theme's foreground on a theme without copper's colors; the details list the reasons under "DU BIST DRAN".

### Narrowing

**"nur meine"**:\
The switch that narrows a view to your own items: assigned to you, opened by you or asking your review; on Azure,
assigned to the account az runs as. It reads nothing again.\
_Avoid_: my items, mine filter

**Filter**:\
The text after `/`: words every shown item must hold, and on GitHub views GitHub's qualifiers (`author:`, `label:`,
`is:` …) applied to the items read, with no search of its own.\
_Avoid_: search

### Details and sessions

**Details panel**:\
The panel at the right with the selected item's fields, description and related items.

**Related items**:\
An item's parent, sub-issues or children and linked pull requests, as lines in the details panel. **Going down** into a
line shows its item in the panel one **level** down; `Esc` goes back up.

**Session** ("Sitzung"):\
A place where an agent works on an item: a herdr space, tab or pane, or a Claude Code session. A **sure** session names
the item by its key (in a name, a branch or a worktree folder); a **likely** one ("Kandidat") only by an open task or a
terminal title.

**Start dialog**:\
The dialog that starts a new session for an item: its repo, agent, machine, where it opens ("Öffnen in") and the first
message.

**Repo folders** ("Repos auf diesem Rechner"):\
The folders whose git repositories the start dialog offers, the settings file's `repoFolders`. A repo is known by its
remotes' **key** (owner/repo, project/repo). A **checkout** (`repos.<key>.checkout`) gives one repo a folder of its own
in their place.

### Reading

**Read**:\
One fetch of a view's data through gh or az. A **refresh** is a read the user or the timer starts; the **prefetch**
reads each other view once in the background after a read of the settings file.

**Saved state** ("Stand"):\
A view's last good read, kept in herdr's localStorage and drawn after a restart with its age until a read replaces it.
Nothing is written against it.\
_Avoid_: cache

### Settings

**Settings file**:\
`~/.config/herdr-app/lasso/settings.json`, this machine's alone, the one place the board's settings live.\
_Avoid_: config

**Settings page** ("Einstellungen"):\
The page in place of the board that shows and changes the settings file. Its left side lists **topics** (the hint line
says "Kategorie"); its right side the shown topic's **knobs**, each a value, choice, switch or list it sets.

### Telling the user

**Banner**:\
The block above the view with the settings file's problems and the notice.

**Notice**:\
The board's one message about what it just did or read, shown in the banner until `Esc`, the next notice or a switch of
tab.

**Toast**:\
herdr's own short message (`notify`), for what failed outside a view.

**Hint line**:\
The line at the bottom that names the keys of what shows.

**Command menu**:\
The menu `:` opens: every action that can run now, under a heading for what it acts on. The keys, the hint line and the
menu read one **action table** (`src/lasso/commands.js`).
