// A session's saved conversation, as each part of campfire sees it: the
// session file the helper process reads (`session`, one object per line, in
// the shapes Claude Code 2.1.336 writes, with made-up text), the terminal the
// session runs in, the label the helper names itself in (a sample of its value
// in `address`, every value's shape in `addressShape`), the header its token
// goes in, the path it serves, and what it serves the chat (`conversation`).
// Which tests take what: GLOSSARY.md, "Recorded sequence".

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
  },
};
