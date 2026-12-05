#!/usr/bin/env node
// Usage: campfire-helper.mjs --terminal <t7> --transcript <session.jsonl>
//   CLAUDE_PID, when set, is the session's process: the helper ends with it.
//
// Listens on 127.0.0.1 and names itself in the terminal's label, and on
// stdout as "campfire-helper: serving <address>", as
// http://127.0.0.1:<port>#<token>; every request carries the token in the
// x-campfire-token header.
//
// POST /live takes { seq, events: [...] }, what the Claude Code mod reports
// of the session as it happens (plugins/campfire-claude/hooks/register.ts),
// its reports numbered from 1.
//
// GET /conversation answers { version, rows: [{ id, kind, text }], live:
// { connected, state, rows } }. rows: kind "user" for a message the person
// typed or a command they ran, "answer" for an answer's text, "output" for
// what a built-in or shell command wrote, in the order the transcript holds
// them, and "thinking" (with its length in ms) for a thinking the mod
// reported, before the answer it led to, or after the row that was last
// when its turn ended without one. version changes with rows; asked
// with ?version=<n> while it is still n, the answer leaves rows out. live:
// whether the mod is connected (from its hello until a report goes
// missing or fails), the session's state (busy, waiting or idle),
// and the rows of the turn under way that the transcript does not hold yet:
// a thinking (without ms while it lasts) and an answer's text so far. Where
// it cannot read the transcript, 500 { error }, the error also on stderr.

import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

const LABEL = "campfire";
const TOKEN_HEADER = "x-campfire-token";
const PARENT_POLL_MS = 2000;
const MAX_REPORT_BYTES = 4 * 1024 * 1024;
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

function savedRows(path) {
  let seen = null;
  let rows = [];
  return async () => {
    let now;
    try {
      const { size, mtimeMs } = await stat(path);
      now = `${size}:${mtimeMs}`;
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      now = "none";
    }
    if (now !== seen) {
      rows = (await readConversation(path)).rows;
      seen = now;
    }
    return { rows, seen };
  };
}

const STATES = new Set(["busy", "waiting", "idle"]);
const isText = (v) => typeof v === "string";
const isTime = (v) => Number.isFinite(v);

// What the Claude Code mod reported, against the transcript: the blocks of
// the turn under way (thinking, an answer's text; a tool call only ends the
// block before it), and the finished thinking kept before the saved row it
// led to. A thinking leads to the next answer of its turn, or, where its
// turn has none, follows the row that was last when the turn ended. An
// answer block counts as saved once the transcript holds an answer of the
// same text that was not there when its turn began.
class Live {
  constructor() {
    this.connected = false;
    this.status = "idle";
    this.turn = null;
    this.kept = [];
    this.changes = 0;
    this.counts = { thinking: 0, answer: 0 };
    this.lastAt = 0;
    this.seq = 0;
    this.skipping = false;
  }

  numbered(seq) {
    if (!Number.isInteger(seq)) return;
    if (seq !== this.seq + 1) this.broken();
    this.seq = seq;
  }

  // A report missing, or taken only in part, leaves holes in the turn under
  // way: it goes, and the rest of it is left out; the mod's next hello
  // connects again.
  broken() {
    this.connected = false;
    this.turn = null;
    this.skipping = true;
  }

  begin(id, rows) {
    this.finish(rows);
    this.turn = { id, known: new Set(rows.filter((r) => r.kind === "answer").map((r) => r.id)), blocks: [] };
  }

  // A turn left behind keeps its thinking after the last row; its answers
  // that never reached the transcript are dropped.
  finish(rows) {
    if (!this.turn) return;
    this.close(this.turn.blocks, this.lastAt);
    for (const block of this.turn.blocks) if (block.kind === "thinking" && !block.kept) this.keep(block, { after: rows.at(-1)?.id });
    this.turn = null;
  }

  close(blocks, at) {
    for (const block of blocks) if (block.end === undefined) block.end = Math.max(block.at, at);
  }

  keep(block, anchor) {
    block.kept = true;
    this.changes++;
    this.kept.push({ id: block.id, text: block.text, ms: block.end - block.at, ...anchor });
  }

  stepBlocks(e) {
    return this.turn.blocks.filter((b) => b.step === e.step);
  }

  piece(e, rows) {
    if (!isText(e.text) || !Number.isInteger(e.step) || !Number.isInteger(e.index)) return;
    if (this.turn?.id !== e.turn) this.begin(e.turn, rows);
    let block = this.stepBlocks(e).find((b) => b.index === e.index);
    if (!block) {
      this.close(this.stepBlocks(e), e.at);
      const kind = e.type === "text" ? "answer" : "thinking";
      block = { id: `${kind}-${++this.counts[kind]}`, kind, step: e.step, index: e.index, text: "", at: e.at };
      this.turn.blocks.push(block);
    }
    if (block.end === undefined) block.text += e.text;
  }

  take(e, rows) {
    if (e?.type === "hello" || e?.type === "state") {
      if (e.type === "hello") this.connected = true;
      if (STATES.has(e.state)) this.status = e.state;
      return;
    }
    if (!isText(e?.turn) || !isTime(e.at)) return;
    if (this.skipping && e.type !== "turn") return;
    this.skipping = false;
    this.lastAt = Math.max(this.lastAt, e.at);
    if (e.type === "turn") this.begin(e.turn, rows);
    else if (e.type === "text" || e.type === "thinking") this.piece(e, rows);
    else if (this.turn?.id !== e.turn) return;
    else if (e.type === "tool" || e.type === "stop") this.close(this.stepBlocks(e), e.at);
    else if (e.type === "end") {
      this.close(this.turn.blocks, e.at);
      this.turn.ended = true;
    }
  }

  settle(rows) {
    if (!this.turn) return;
    const claimed = new Set(this.turn.blocks.map((b) => b.saved).filter(Boolean));
    const fresh = rows.filter((r) => r.kind === "answer" && !this.turn.known.has(r.id));
    for (const block of this.turn.blocks) {
      if (block.kind !== "answer" || block.saved || block.end === undefined) continue;
      block.saved = fresh.find((r) => !claimed.has(r.id) && r.text === block.text)?.id;
      if (block.saved) claimed.add(block.saved);
    }
    this.turn.blocks.forEach((block, i) => {
      if (block.kind !== "thinking" || block.kept || block.end === undefined) return;
      const answer = this.turn.blocks.slice(i + 1).find((b) => b.kind === "answer");
      if (answer?.saved) this.keep(block, { before: answer.saved });
      else if (!answer && this.turn.ended) this.keep(block, { after: rows.at(-1)?.id });
    });
  }

  rows(saved) {
    const kept = (anchor, id) => this.kept.filter((k) => k[anchor] === id).map(({ id, text, ms }) => ({ id, kind: "thinking", text, ms }));
    return saved.flatMap((row) => [...kept("before", row.id), row, ...kept("after", row.id)]);
  }

  state() {
    const rows = (this.turn?.blocks ?? []).flatMap((b) => {
      if (b.kind === "answer") return b.saved ? [] : [{ id: b.id, kind: "answer", text: b.text }];
      if (b.kept) return [];
      return [{ id: b.id, kind: "thinking", text: b.text, ...(b.end === undefined ? {} : { ms: b.end - b.at }) }];
    });
    return { connected: this.connected, state: this.status, rows };
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on("data", (part) => {
      size += part.length;
      if (size <= MAX_REPORT_BYTES) parts.push(part);
    });
    req.on("end", () => (size > MAX_REPORT_BYTES ? reject(Object.assign(new Error("report too large"), { status: 413 })) : resolve(Buffer.concat(parts).toString("utf8"))));
    req.on("error", reject);
  });
}

function reportOf(body) {
  let report;
  try {
    report = JSON.parse(body);
  } catch {
    report = null;
  }
  if (!Array.isArray(report?.events)) throw Object.assign(new Error("no events in the report"), { status: 400 });
  return report;
}

function serve(transcript, token) {
  const saved = savedRows(transcript);
  const live = new Live();
  let served = { seen: null, changes: 0, version: 0 };
  // One request at a time: a report and a read of the transcript both change what is served.
  let queue = Promise.resolve();
  const inTurn = (work) => (queue = queue.then(work, work));

  const conversation = async (asked) => {
    const { rows, seen } = await saved();
    live.settle(rows);
    if (seen !== served.seen || live.changes !== served.changes) served = { seen, changes: live.changes, version: served.version + 1 };
    const { version } = served;
    return asked === version ? { version, live: live.state() } : { version, rows: live.rows(rows), live: live.state() };
  };
  const report = async (body) => {
    const { seq, events } = reportOf(body);
    live.numbered(seq);
    try {
      for (const e of events) {
        const needsRows = e?.type === "turn" || e?.type === "text" || e?.type === "thinking";
        live.take(e, needsRows ? (await saved()).rows : []);
      }
    } catch (e) {
      live.broken();
      throw e;
    }
  };

  return createServer((req, res) => {
    const answer = (status, body) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(body));
    };
    const failed = (e) => {
      if (e.status) return answer(e.status, { error: e.message });
      process.stderr.write(`campfire-helper: ${e.message}\n`);
      answer(500, { error: e.message });
    };
    let url;
    try {
      url = new URL(req.url, "http://127.0.0.1");
    } catch {
      return answer(404, { error: "not found" });
    }
    const asked = (path, method, query = []) =>
      req.method === method && url.pathname === path && [...url.searchParams.keys()].every((k) => query.includes(k)) && holds(req.headers[TOKEN_HEADER], token);
    if (asked("/conversation", "GET", ["version"])) {
      const version = /^\d+$/.test(url.searchParams.get("version") ?? "") ? Number(url.searchParams.get("version")) : null;
      return void inTurn(() => conversation(version).then((body) => answer(200, body), failed));
    }
    if (asked("/live", "POST")) {
      return void readBody(req).then((body) => inTurn(() => report(body).then(() => answer(200, {}), failed)), failed);
    }
    answer(404, { error: "not found" });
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
  process.stdout.write(`campfire-helper: serving ${address}\n`);
  const parent = Number(process.env.CLAUDE_PID);
  if (parent > 0) setInterval(() => alive(parent) || end(), PARENT_POLL_MS);
}

try {
  await main();
} catch (e) {
  process.stderr.write(`${e.message}\n`);
  process.exit(1);
}
