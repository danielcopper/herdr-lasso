# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| Latest  | Yes       |
| Older   | No        |

Only the latest release of each mod receives security fixes.

## Reporting a Vulnerability

If you discover a security vulnerability in one of these mods, please report it responsibly:

1. **Do NOT open a public GitHub issue.**
2. Use [GitHub Security Advisories](https://github.com/danielcopper/herdr-mods/security/advisories/new) to report
   privately.
3. Include:
   - Description of the vulnerability
   - Steps to reproduce
   - Potential impact
   - Suggested fix (if any)

You should receive a response within 7 days.

## Scope

### lasso

lasso runs inside the herdr app as a mod, with the rights herdr gives a mod, and holds no credentials of its own.

- **GitHub and Azure DevOps** are reached only through `gh` and `az`, with their own logins; the board passes them no
  token and keeps none. What it reads and writes there is what those logins may: your projects' items, issues, pull
  requests, notifications and work items, and the changes you make on the board (a status, a column, an assignee, a new
  work item).
- **Programs** run through herdr's `exec`: `gh`, `az`, and `sh` scripts that find gh and az by your shell's path, list
  the git repositories in your repo folders (with `git`, on this machine or the one chosen in the start dialog), and
  read Claude Code's sessions (`ps` and the files below). A started session runs the agent and first message the start
  dialog shows, in a new herdr tab or space.
- **Files read**: the settings file, `~/.config/herdr-app/lasso/settings.json`; Claude Code's session files
  (`~/.claude/sessions/<pid>.json`, or under `CLAUDE_CONFIG_DIR`; never the `.key` files beside them) and their task
  lists, of sessions whose process runs.
- **Files written**: the settings file, by the settings page and the board's own changes (hidden columns, repos turned
  off); a request file under `~/.cache/herdr-app/lasso/` for a move on Azure's taskboard, which `az` reads. Each view's
  last read is kept in herdr's localStorage, with the items' titles, keys, people and labels as they were read.
- **Descriptions**: an item's description is drawn by herdr's TextView without its images, which are never loaded; its
  links open in the browser, http and https only.
- **Logs**: herdr's log gets a line per gh, az and sh run (the program, how long it took, its outcome and the view's id,
  without its arguments); a view's id where its saved state is not saved, with the reason (its size, or the first line
  of the store's error), and where it is dropped, with the first line of the error that dropped it; the start dialog's
  repo keys and folder paths, with the name of the machine chosen there, where a key is in more than one folder, a
  repo's remotes are not read (with git's exit status) or a path holds a line break; and the stack of an unexpected
  error.

### campfire and campfire-claude

campfire runs inside the herdr app as a mod; campfire-claude runs inside Claude Code as a plugin. Neither holds
credentials.

- **campfire** reads herdr's terminal labels and asks, with herdr's `fetch`, the helper process the label `campfire` on
  its terminal names: it takes the label only in the form `http://127.0.0.1:<port>#<token>`, asks only
  `http://127.0.0.1:<port>/conversation` (with `?version=<n>`), and sends the token in the request header
  `x-campfire-token`; a terminal of another machine it leaves alone. It runs no programs, reads only its own settings
  file (`campfire/settings.json` in herdr's configuration folder), writes no files and keeps nothing. An answer is drawn
  by herdr's TextView without its images, which are never loaded, as lasso draws a description.
- **campfire-claude** starts, with each interactive Claude Code session in a herdr terminal, its helper process
  (`node`), with the session's environment, and a new one, the old one stopped, for the new conversation after `/clear`,
  `/resume`, a branch or a restart inside the process, never after a compaction; the session's end (`/exit` too) stops
  it. Outside a herdr terminal, or in a run with nobody at the prompt (`claude -p`), it starts nothing. Once the helper
  names its address on its standard output, campfire-claude reports to it what the session writes as it comes (the text
  and thinking of the main conversation's answers, where a tool call starts and a model response stops, and where a turn
  begins and ends, and the session's state, never a tool's input or output, nor anything of a sub-agent), with
  `POST http://127.0.0.1:<port>/live` and the token in `x-campfire-token`: the one network host it declares.
- **The helper process** reads the session's transcript (the file Claude Code names for the session, under
  `~/.claude/projects/`, or `CLAUDE_CONFIG_DIR`'s `projects/` where that is set) again once its size or time changes,
  and serves only the text of the messages typed at the prompt (a slash command as its name and arguments, a shell
  command run with `!` as its command line), of the answers and of what a built-in command or a shell command run with
  `!` wrote (its standard output and error), and of the thinking campfire-claude reported, kept in memory while the
  helper runs, never tool calls, their output or images. It refuses to start for a transcript that is no `.jsonl` file
  there, or a terminal id not shaped as herdr's. It listens on `127.0.0.1` at a port the system picks, and answers only
  a request that carries its random 128-bit token in the header `x-campfire-token`; it writes its address and the token
  into the terminal's label with herdr's `hc label`, and removes them when it ends, unless another helper has written
  its own there since. Whoever can read the terminal's labels through herdr can ask it for the conversation; the token
  keeps out other programs and users that only reach the port; a report it takes only with the token too, as JSON of at
  most 4 MiB. It opens no connection of its own. It ends with the session's process, which it checks every two seconds.
  It writes nothing but the label, and logs only to Claude Code's debug log, through campfire-claude; where it cannot
  start or ends with an error, campfire-claude shows one line in the session's terminal with the step, or the exit code
  and the helper's last line on stderr.
