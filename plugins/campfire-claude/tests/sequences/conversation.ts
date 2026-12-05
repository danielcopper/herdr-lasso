// The recorded sequences of campfire, as each part sees them; which tests
// take what: GLOSSARY.md, "Recorded sequence".
//
// SAVED_CONVERSATION, a session's saved conversation: the session file the
// helper process reads (`session`, one object per line, in the shapes Claude
// Code 2.1.336 writes, with made-up text), the terminal the session runs in,
// the label the helper names itself in (a sample of its value in `address`,
// every value's shape in `addressShape`), the header its token goes in, the
// path it serves, and what it serves the chat before the Claude Code mod has
// reported (`conversation`).
//
// LIVE_ANSWER, a turn of that session as it happens: the chunks of the
// model's two responses as the Claude Code mod reads them (`steps`, each
// chunk at a time of the session's clock), the session's state and the
// turn's start and end around them, what the mod reports to the helper
// process for them (`reported`, consecutive pieces of one block as one),
// the session file before and after the answer was saved, and what the
// helper serves the chat once it has the first `points.thinking`, the first
// `points.writing` and all reports (`served`).

const SESSION_ID = "0b6c1f2e-5a4d-4c3b-9e8f-7a6b5c4d3e2f";
const base = (uuid: string, parentUuid: string | null) => ({
  uuid, parentUuid, sessionId: SESSION_ID, cwd: "/home/sample-user/Repos/tender", gitBranch: "main", version: "2.1.336",
  entrypoint: "cli", userType: "external", isSidechain: false, timestamp: "2026-12-01T09:00:00.000Z",
});
const typed = (uuid: string, parentUuid: string | null, content: unknown) => ({
  ...base(uuid, parentUuid), type: "user", origin: { kind: "human" }, promptSource: "typed", turnOrigin: "human",
  message: { role: "user", content },
});
const command = (uuid: string, parentUuid: string, name: string, args: string) => ({
  ...base(uuid, parentUuid), type: "user", origin: { kind: "human" }, turnOrigin: "human",
  message: { role: "user", content: `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>\n<command-args>${args}</command-args>` },
});
const builtIn = (uuid: string, parentUuid: string, name: string, args: string) => ({
  ...base(uuid, parentUuid), type: "system", subtype: "local_command", level: "info", isMeta: false,
  content: `<command-name>/${name}</command-name>\n            <command-message>${name}</command-message>\n            <command-args>${args}</command-args>`,
});
const builtInOutput = (uuid: string, parentUuid: string, name: string, args: string, output: string, more: object = {}) => ({
  ...base(uuid, parentUuid), type: "system", subtype: "local_command", level: "info", isMeta: false, commandRun: { command: name, args },
  content: `<local-command-stdout>${output}</local-command-stdout>`, ...more,
});
const localMeta = (uuid: string, parentUuid: string, content: string) => ({
  ...base(uuid, parentUuid), type: "user", isMeta: true, rowSource: "local", promptId: `prompt_${uuid}`, message: { role: "user", content },
});
const shell = (uuid: string, parentUuid: string, command: string) => ({
  ...base(uuid, parentUuid), type: "user", rowSource: "local", promptId: `prompt_${uuid}`, message: { role: "user", content: `<bash-input>${command}</bash-input>` },
});
const shellOutput = (uuid: string, parentUuid: string, stdout: string, stderr: string) => ({
  ...base(uuid, parentUuid), type: "user", rowSource: "local", promptId: `prompt_${parentUuid}`, turnOrigin: "human", turnPromptId: `prompt_${parentUuid}`,
  message: { role: "user", content: `<bash-stdout>${stdout}</bash-stdout><bash-stderr>${stderr}</bash-stderr>` },
});
const assistant = (uuid: string, parentUuid: string, content: unknown) => ({
  ...base(uuid, parentUuid), type: "assistant", requestId: `req_${uuid}`,
  message: { id: `msg_${uuid}`, type: "message", role: "assistant", model: "claude-opus-5-5", content },
});

const ASK = "Der Test für parseDuration schlägt fehl. Bitte beheben.";
const FOUND = [
  "Ich habe drei Stellen gefunden, die betroffen sind:",
  "",
  "- `src/time.js` rechnet falsch um",
  "- `src/cart.js` verlässt sich auf Sekunden",
  "- der Test für Minuten fehlte ganz",
].join("\n");
const FIXED = [
  "Behoben. Die Laufzeiten vor und nach der Änderung:",
  "",
  "| Lauf | vorher | nachher |",
  "|---|---|---|",
  "| Unit-Tests | 4,1 s | 3,9 s |",
  "| Build | 12,4 s | 12,2 s |",
].join("\n");
const THANKS = "Danke. Gibt es noch einen Test für Stunden?";
const HOURS = "Ja: `parseDuration(\"2h\")` ergibt **7200** Sekunden, und der Test dafür läuft.";
const CONTEXT_SHOWN = " \x1b[1mContext usage\x1b[22m\n\x1b[38;2;153;153;153m⛁ ⛁ ⛶ ⛶ \x1b[39m  Opus 5.5\n\x1b[38;2;153;153;153m⛶ ⛶ ⛶ ⛶ \x1b[39m  21.4k/400k tokens (5%)";
const CONTEXT = [
  "## Context Usage",
  "",
  "**Model:** claude-opus-5-5  ",
  "**Tokens:** 21.4k / 400k (5%)",
  "",
  "### Estimated usage by category",
  "",
  "| Category | Tokens | Percentage |",
  "|----------|--------|------------|",
  "| System prompt | 2.1k | 0.5% |",
  "| Messages | 4.8k | 1.2% |",
  "| Free space | 345.6k | 86.4% |",
].join("\n");
const RENAMED = "Session renamed to: parse-duration";
const TESTED = "\x1b[32m✔\x1b[39m parseDuration(\"2h\")\n\x1b[32m✔\x1b[39m parseDuration(\"90m\")\n\n\x1b[1m2 passing\x1b[22m";
const WARNED = "(node:4242) Warning: `--experimental-vm-modules` is experimental";

export const SAVED_CONVERSATION = {
  terminal: "t7",
  label: "campfire",
  address: "http://127.0.0.1:43123#0123456789abcdef0123456789abcdef",
  addressShape: /^http:\/\/127\.0\.0\.1:\d{1,5}#[0-9a-f]{32}$/,
  tokenHeader: "x-campfire-token",
  path: "/conversation",
  session: [
    { type: "permission-mode", permissionMode: "default", sessionId: SESSION_ID },
    typed("u1", null, ASK),
    { ...base("x1", "u1"), type: "attachment", attachment: { type: "todo_reminder" } },
    assistant("a1", "u1", [{ type: "thinking", thinking: "Erst den Test lesen.", signature: "sig" }]),
    assistant("a2", "a1", [{ type: "text", text: FOUND }]),
    assistant("a3", "a2", [{ type: "tool_use", id: "toolu_1", name: "Read", input: { file_path: "/home/sample-user/Repos/tender/src/time.js" } }]),
    {
      ...base("r1", "a3"), type: "user", sourceToolAssistantUUID: "a3", toolUseResult: { type: "text" },
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "export function parseDuration() {}" }] },
    },
    { ...base("m1", "r1"), type: "user", isMeta: true, message: { role: "user", content: "<system-reminder>Sample reminder.</system-reminder>" } },
    assistant("a4", "m1", [{ type: "text", text: FIXED }]),
    { ...base("s1", "a4"), type: "assistant", isSidechain: true, message: { role: "assistant", content: [{ type: "text", text: "Ein Sub-Agent schreibt hier." }] } },
    {
      ...base("n1", "a4"), type: "user", origin: { kind: "task-notification" }, promptSource: "system",
      message: { role: "user", content: "<task-notification>Sample task finished.</task-notification>" },
    },
    command("c1", "a4", "review", "src/time.js"),
    { ...base("m2", "c1"), type: "user", isMeta: true, message: { role: "user", content: [{ type: "text", text: "Sample command prompt." }] } },
    { type: "queue-operation", operation: "enqueue", sessionId: SESSION_ID, timestamp: "2026-12-01T09:01:00.000Z", content: THANKS },
    typed("u2", "m2", [{ type: "text", text: THANKS }, { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } }]),
    assistant("a5", "u2", [{ type: "text", text: HOURS }]),
    builtIn("k1", "a5", "context", ""),
    builtInOutput("k2", "k1", "context", "", CONTEXT_SHOWN, { isDisplayOnly: true }),
    localMeta("k3", "k2", CONTEXT),
    builtIn("k4", "k3", "rename", "parse-duration"),
    builtInOutput("k5", "k4", "rename", "parse-duration", RENAMED),
    localMeta("k6", "k5", "<system-reminder>Sample reminder.</system-reminder>"),
    shell("b1", "k6", " npm test -- --grep parseDuration"),
    shellOutput("b2", "b1", TESTED, WARNED),
    { type: "last-prompt", lastPrompt: THANKS, leafUuid: "b2", sessionId: SESSION_ID },
  ],
  conversation: {
    version: 1,
    rows: [
      { id: "u1", kind: "user", text: ASK },
      { id: "a2", kind: "answer", text: FOUND },
      { id: "a4", kind: "answer", text: FIXED },
      { id: "c1", kind: "user", text: "/review src/time.js" },
      { id: "u2", kind: "user", text: THANKS },
      { id: "a5", kind: "answer", text: HOURS },
      { id: "k1", kind: "user", text: "/context" },
      { id: "k3", kind: "output", text: CONTEXT },
      { id: "k4", kind: "user", text: "/rename parse-duration" },
      { id: "k5", kind: "output", text: RENAMED },
      { id: "b1", kind: "user", text: "! npm test -- --grep parseDuration" },
      { id: "b2", kind: "output", text: ["```", "✔ parseDuration(\"2h\")", "✔ parseDuration(\"90m\")", "", "2 passing", WARNED, "```"].join("\n") },
    ],
    live: { connected: false, state: "idle", rows: [] },
  },
};

const TURN = "turn-7f3a";
const FOLLOW_UP = "Und für Minuten?";
const LOOKED = "Ich lese erst die Funktion.";
const MISSING = "Minuten fehlen noch.";
const ANSWER = "Ja: `parseDuration(\"90m\")` ergibt **5400** Sekunden.";
const READ = { file_path: "/home/sample-user/Repos/tender/src/time.js" };
const THOUGHT = [{ type: "thinking", thinking: "", signature: "sig" }];

const asked = [...SAVED_CONVERSATION.session, typed("u3", "b2", FOLLOW_UP)];
const askedRows = [...SAVED_CONVERSATION.conversation.rows, { id: "u3", kind: "user", text: FOLLOW_UP }];

export const LIVE_ANSWER = {
  turn: TURN,
  busyAt: 400,
  startAt: 500,
  steps: [
    {
      chunks: [
        { at: 1000, chunk: { kind: "thinking", index: 0, text: "Ich lese erst " } },
        { at: 1033, chunk: { kind: "thinking", index: 0, text: "die Funktion." } },
        { at: 4000, chunk: { kind: "tool", index: 1, id: "toolu_2", name: "Read" } },
        { at: 4010, chunk: { kind: "input", index: 1, json: JSON.stringify(READ) } },
        { at: 4100, chunk: { kind: "stop", stopReason: "tool_use", usage: null } },
      ],
      result: { answer: "", toolUses: [{ name: "Read", input: READ }], stopReason: "tool_use", usage: null },
    },
    {
      chunks: [
        { at: 6000, chunk: { kind: "thinking", index: 0, text: MISSING } },
        { at: 15000, chunk: { kind: "text", index: 1, text: "Ja: " } },
        { at: 15033, chunk: { kind: "text", index: 1, text: ANSWER.slice("Ja: ".length) } },
        { at: 15100, chunk: { kind: "stop", stopReason: "end_turn", usage: null } },
      ],
      result: { answer: ANSWER, toolUses: [], stopReason: "end_turn", usage: null },
    },
  ],
  endAt: 15200,
  reported: [
    { type: "hello", state: "idle" },
    { type: "state", state: "busy" },
    { type: "turn", turn: TURN, at: 500 },
    { type: "thinking", turn: TURN, step: 0, index: 0, text: LOOKED, at: 1000 },
    { type: "tool", turn: TURN, step: 0, index: 1, at: 4000 },
    { type: "stop", turn: TURN, step: 0, at: 4100 },
    { type: "thinking", turn: TURN, step: 1, index: 0, text: MISSING, at: 6000 },
    { type: "text", turn: TURN, step: 1, index: 1, text: ANSWER, at: 15000 },
    { type: "stop", turn: TURN, step: 1, at: 15100 },
    { type: "end", turn: TURN, at: 15200 },
    { type: "state", state: "idle" },
  ],
  points: { thinking: 4, writing: 8 },
  session: {
    asked,
    written: [
      ...asked,
      assistant("a6", "u3", THOUGHT),
      assistant("a7", "a6", [{ type: "tool_use", id: "toolu_2", name: "Read", input: READ }]),
      {
        ...base("r2", "a7"), type: "user", sourceToolAssistantUUID: "a7", toolUseResult: { type: "text" },
        message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_2", content: "export function parseDuration() {}" }] },
      },
      assistant("a8", "r2", THOUGHT),
      assistant("a9", "a8", [{ type: "text", text: ANSWER }]),
    ],
  },
  served: {
    thinking: {
      version: 1,
      rows: askedRows,
      live: { connected: true, state: "busy", rows: [{ id: "thinking-1", kind: "thinking", text: LOOKED }] },
    },
    writing: {
      version: 1,
      rows: askedRows,
      live: {
        connected: true,
        state: "busy",
        rows: [
          { id: "thinking-1", kind: "thinking", text: LOOKED, ms: 3000 },
          { id: "thinking-2", kind: "thinking", text: MISSING, ms: 9000 },
          { id: "answer-1", kind: "answer", text: ANSWER },
        ],
      },
    },
    written: {
      version: 2,
      rows: [
        ...askedRows,
        { id: "thinking-1", kind: "thinking", text: LOOKED, ms: 3000 },
        { id: "thinking-2", kind: "thinking", text: MISSING, ms: 9000 },
        { id: "a9", kind: "answer", text: ANSWER },
      ],
      live: { connected: true, state: "idle", rows: [] },
    },
  },
};
