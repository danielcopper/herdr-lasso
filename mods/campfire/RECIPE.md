# campfire

The conversation of a Claude Code session in a herdr terminal, as a chat in a pane beside the terminal: the messages you
typed as bubbles, the answers' text formatted as Markdown, lists and tables included.

campfire is in its first slice: it shows the conversation saved when the chat opens or its session starts anew; live
updates, tool steps, images and a text field come later.

campfire is in beta: what it shows and how it behaves may still change between releases.

![campfire](preview.png)

## What you see

- A column up to 760 px wide in the middle of the pane: your messages as bubbles at the right, on the theme's raised
  color, a slash command you ran as `/<command> <arguments>`, a shell command you ran with `!` as `! <command>`; each
  answer's text, what a built-in command such as `/context` wrote, and what a shell command wrote as a code block,
  across the column, selectable.
- The list opens at its newest row. It stays hidden until the rows near its end are measured, so it does not jump; after
  a change of width or zoom it stays shown, its rows at their last heights until they are measured anew.
- Without a conversation a line in the middle says why: no terminal, no helper process of campfire-claude for the
  terminal, loading, not reachable (with the helper's or fetch's reason, or after 15 s without an answer), or no
  messages yet. Rows of the conversation it could not read it counts, in a line below the list, or in its place where it
  could read none.

## How it behaves

- The chat belongs to the terminal its props name (`{ "terminal": "t7" }`); without one, to the terminal that has the
  keyboard when the chat first draws, for as long as the pane stays open.
- Every second it reads that terminal's label `campfire`, the address and token the helper process of its session writes
  there, and asks that address for the conversation with herdr's `fetch`, the token in the request header
  `x-campfire-token`; a new label is read anew. A label that is no helper's (`http://127.0.0.1:<port>#<token>`), or a
  terminal of another machine, counts as no helper process.
- The helper process comes from the Claude Code mod `campfire-claude` (`plugins/campfire-claude/` in this repository),
  which starts it with each interactive Claude Code session in a herdr terminal, again for the new conversation after
  `/clear`, `/resume`, a branch or a restart inside the process, and ends it with the session; where it cannot start
  one, or one ends with an error, the session's terminal shows a line saying why. The chat reads no session files of its
  own.

## Built from

- `mods/campfire/`: `main.js` (built from the repository's `src/campfire/` by its `build.mjs`) and `mod.json`
  (`{ "place": "none", "title": "Chat" }`).
- The default export is a `View` drawn with gpui-kit and gpui-base elements: a `v_virtual_list` whose row heights are
  measured off screen, `TextView.markdown` for the answers. `herdr` functions: `terminals`, `focused`, `props`,
  `settings` (the zoom), `theme`.
- Programs: none. Network: `fetch` to `127.0.0.1` only.

## Watch out

- `on_size_change` reports window pixels: a row's height is the report scaled back by the width it was measured at.
- herdr's SizeObserver reports a size only when it differs from the last one under the element's id, so a row being
  measured asks again under a new id.
- A row's height counts once two reports in a row agree, or at its 8th report; Markdown over 4 KiB parses after its
  first layout, so such a row stays measured and each later report replaces its height.

## Done when

- Opened beside a terminal running Claude Code with campfire-claude, the chat shows the session's conversation as
  bubbles and Markdown, opened at its newest row.
- `mise run test` passes against `mods/campfire/main.js` and `src/campfire/main.js`.
