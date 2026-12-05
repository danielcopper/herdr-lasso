#!/usr/bin/env node
// Usage: campfire-helper.mjs --terminal <t7> --transcript <session.jsonl>
//   CLAUDE_PID, when set, is the session's process: the helper ends with it.
//
// Listens on 127.0.0.1 and names itself in the terminal's label as
// http://127.0.0.1:<port>#<token>. GET /conversation with the token in the
// x-campfire-token header answers { rows: [{ id, kind, text }] }, kind "user"
// for a message the person typed or a command they ran, "answer" for an
// answer's text and "output" for what a built-in or shell command wrote, in
// the order the transcript holds them; where it cannot read the transcript,
// 500 { error }, the error also on stderr.

import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

const LABEL = "campfire";
const TOKEN_HEADER = "x-campfire-token";
const PARENT_POLL_MS = 2000;
// herdr-core terminals.rs: t, a digit 1-9, then digits and consonants other than l.
const TERMINAL_ID = /^t[1-9][\dbcdfghjkmnpqrstvwxyz]*$/;

function options(argv) {
  let values;
  try {
    ({ values } = parseArgs({ args: argv, options: { terminal: { type: "string" }, transcript: { type: "string" } }, strict: true }));
  } catch (e) {
    throw new Error(`campfire-helper: ${e.message}`);
  }
  if (!values.terminal || !values.transcript) throw new Error("campfire-helper: --terminal and --transcript are required");
  if (!TERMINAL_ID.test(values.terminal)) throw new Error(`campfire-helper: --terminal ${JSON.stringify(values.terminal)} is no herdr terminal id`);
  const projects = resolve(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects");
  const transcript = resolve(values.transcript);
  if (!transcript.startsWith(projects + sep) || extname(transcript) !== ".jsonl") {
    throw new Error(`campfire-helper: --transcript must name a .jsonl file under ${projects}`);
  }
  return { terminal: values.terminal, transcript };
}

const COMMAND_NAME = /<command-name>([\s\S]*?)<\/command-name>/;
const COMMAND_ARGS = /<command-args>([\s\S]*?)<\/command-args>/;

function commandOf(text) {
  const name = COMMAND_NAME.exec(text)?.[1].trim().replace(/^\//, "");
  if (!name) return text;
  const args = COMMAND_ARGS.exec(text)?.[1].trim();
  return args ? `/${name} ${args}` : `/${name}`;
}

const COMMAND = /^\s*<command-name>/;
const OUTPUT = /^\s*<local-command-stdout>([\s\S]*?)<\/local-command-stdout>\s*$/;
const COLORS = /\x1b\[[0-9;]*m/g;

const outputOf = (text) => OUTPUT.exec(text)?.[1].replace(COLORS, "").trim();
// The chat draws an output as Markdown, which joins a paragraph's lines.
const hardBreaks = (text) => text.replace(/([^\n])\n(?=[^\n])/g, "$1  \n");

const SHELL = /^\s*<bash-(?:input|stdout|stderr)>/;
const SHELL_INPUT = /^\s*<bash-input>([\s\S]*?)<\/bash-input>\s*$/;
const SHELL_STREAMS = [/<bash-stdout>([\s\S]*?)<\/bash-stdout>/, /<bash-stderr>([\s\S]*?)<\/bash-stderr>/];
const ESC = String.fromCodePoint(0x1b);
const CSI = String.fromCodePoint(0x9b);
const ST = String.fromCodePoint(0x9c);
const BEL = String.fromCodePoint(0x07);
const STRING_INTRODUCERS = "PX^_";

const codeIn = (text, i, low, high) => {
  const code = text.codePointAt(i);
  return code >= low && code <= high;
};

function runEnd(text, from, low, high) {
  let i = from;
  while (codeIn(text, i, low, high)) i++;
  return i;
}

// ECMA-48: parameter bytes 0x30-0x3F, then intermediate bytes 0x20-0x2F, then a final byte 0x40-0x7E.
function controlSequenceEnd(text, from) {
  const final = runEnd(text, runEnd(text, from, 0x30, 0x3f), 0x20, 0x2f);
  return codeIn(text, final, 0x40, 0x7e) ? final + 1 : -1;
}

function stringEnd(text, from, osc) {
  for (let i = from; i < text.length; i++) {
    const char = text[i];
    if (char === ST || (osc && char === BEL)) return i + 1;
    if (char === ESC && text[i + 1] === "\\") return i + 2;
    if (char === ESC && osc) return -1;
  }
  return -1;
}

function sequenceEnd(text, i, lastStringEnd) {
  if (text[i] === CSI) return controlSequenceEnd(text, i + 1);
  if (text[i] !== ESC) return -1;
  const kind = text[i + 1];
  let end = -1;
  if (kind === "[") end = controlSequenceEnd(text, i + 2);
  else if (kind === "]") end = stringEnd(text, i + 2, true);
  else if (STRING_INTRODUCERS.includes(kind) && lastStringEnd >= i + 2) end = stringEnd(text, i + 2, false);
  if (end >= 0) return end;
  const final = runEnd(text, i + 1, 0x20, 0x2f);
  return codeIn(text, final, 0x30, 0x7e) ? final + 1 : -1;
}

function withoutEscapes(text) {
  // A DCS, SOS, PM or APC with no terminator after it is no sequence; found once here, a run of them stays linear.
  const lastStringEnd = Math.max(text.lastIndexOf(ST), text.lastIndexOf(`${ESC}\\`));
  let kept = "";
  let from = 0;
  let i = 0;
  while (i < text.length) {
    const end = sequenceEnd(text, i, lastStringEnd);
    if (end < 0) {
      i++;
    } else {
      kept += text.slice(from, i);
      from = end;
      i = end;
    }
  }
  return kept + text.slice(from);
}

function withoutOuterBlanks(text) {
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") start = i + 1;
    else if (text[i] !== " " && text[i] !== "\t") break;
  }
  return text.slice(start).trimEnd();
}

function shown(line) {
  let end = line.length;
  while (line[end - 1] === "\r") end--;
  return line.slice(line.lastIndexOf("\r", end - 1) + 1, end);
}

const terminalOf = (text) => withoutOuterBlanks(withoutEscapes(text).split(/\r?\n/).map(shown).join("\n"));

function codeBlock(text) {
  let longest = 2;
  for (const [run] of text.matchAll(/`+/g)) longest = Math.max(longest, run.length);
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
}

// Claude Code saves a `!` command and its output as user rows without an origin.
function shellRowOf(line, text) {
  const command = SHELL_INPUT.exec(text)?.[1].trim();
  if (command !== undefined) return command ? { id: line.uuid, kind: "user", text: `! ${command}` } : null;
  const output = SHELL_STREAMS.map((stream) => terminalOf(stream.exec(text)?.[1] ?? ""))
    .filter(Boolean)
    .join("\n");
  return output ? { id: line.uuid, kind: "output", text: codeBlock(output) } : null;
}

function textOf(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n\n");
}

// Claude Code saves a built-in command and its output as system rows, or as user
// rows without an origin; an output for the terminal only (isDisplayOnly) is
// saved again as Markdown in the meta row after it.
function commandRowOf(line, text, displayOnly) {
  if (COMMAND.test(text)) return { id: line.uuid, kind: "user", text: commandOf(text) };
  const output = outputOf(text);
  if (output === undefined) return null;
  if (line.isDisplayOnly) {
    displayOnly.add(line.uuid);
    return null;
  }
  return output ? { id: line.uuid, kind: "output", text: hardBreaks(output) } : null;
}

function userRowOf(line, displayOnly) {
  const text = textOf(line.message?.content);
  if (line.isMeta) return displayOnly.has(line.parentUuid) && text.trim() ? { id: line.uuid, kind: "output", text } : null;
  if (line.origin?.kind === "human") {
    const typed = commandOf(text);
    return typed.trim() ? { id: line.uuid, kind: "user", text: typed } : null;
  }
  if (line.origin) return null;
  return SHELL.test(text) ? shellRowOf(line, text) : commandRowOf(line, text, displayOnly);
}

function rowOf(line, displayOnly) {
  if (line.isSidechain || typeof line.uuid !== "string" || !line.uuid) return null;
  if (line.type === "system" && line.subtype === "local_command" && typeof line.content === "string") {
    return commandRowOf(line, line.content, displayOnly);
  }
  if (line.type === "user") return userRowOf(line, displayOnly);
  if (line.type === "assistant") {
    const text = textOf(line.message?.content);
    return text.trim() ? { id: line.uuid, kind: "answer", text } : null;
  }
  return null;
}

function conversationOf(jsonl) {
  const rows = [];
  const displayOnly = new Set();
  for (const raw of jsonl.split("\n")) {
    if (!raw.trim()) continue;
    let line;
    try {
      line = JSON.parse(raw);
    } catch {
      continue;
    }
    const row = rowOf(line, displayOnly);
    if (row) rows.push(row);
  }
  return { rows };
}

async function readConversation(path) {
  try {
    return conversationOf(await readFile(path, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return { rows: [] };
    throw e;
  }
}

function hc(args) {
  const r = spawnSync("hc", args, { encoding: "utf8", timeout: 10000 });
  if (r.error) throw new Error(`hc ${args[0]}: ${r.error.message}`);
  if (r.status !== 0) {
    const said = (r.stderr || r.stdout).trim() || `exit ${r.status}`;
    throw new Error(`hc ${args[0]}: ${said}`);
  }
  return r.stdout;
}

function label(terminal, address) {
  hc(["label", terminal, `${LABEL}=${address}`]);
}

// Another helper of the same terminal may have taken the label since.
function unlabel(terminal, address) {
  try {
    const now = JSON.parse(hc(["get", terminal, "--json"]))?.labels?.[LABEL];
    if (now === address) hc(["label", terminal, `${LABEL}=`]);
  } catch {
    // The terminal or herdr-core may be gone; the helper ends either way.
  }
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};

function holds(given, token) {
  if (typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

function serve(transcript, token) {
  return createServer((req, res) => {
    const answer = (status, body) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(body));
    };
    if (req.method !== "GET" || req.url !== "/conversation" || !holds(req.headers[TOKEN_HEADER], token)) return answer(404, { error: "not found" });
    readConversation(transcript).then(
      (conversation) => answer(200, conversation),
      (e) => {
        process.stderr.write(`campfire-helper: ${e.message}\n`);
        answer(500, { error: e.message });
      },
    );
  });
}

async function main() {
  const { terminal, transcript } = options(process.argv.slice(2));
  const token = randomBytes(16).toString("hex");
  const server = serve(transcript, token);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = `http://127.0.0.1:${server.address().port}#${token}`;
  let ending = false;
  const end = () => {
    if (ending) return;
    ending = true;
    unlabel(terminal, address);
    server.close();
    process.exit(0);
  };
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, end);
  label(terminal, address);
  const parent = Number(process.env.CLAUDE_PID);
  if (parent > 0) setInterval(() => alive(parent) || end(), PARENT_POLL_MS);
}

try {
  await main();
} catch (e) {
  process.stderr.write(`${e.message}\n`);
  process.exit(1);
}
