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
