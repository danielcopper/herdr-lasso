// Fails where this repository names a value of this machine's settings file,
// or where an unpushed commit or a local annotated tag carries an e-mail
// address that is no GitHub noreply one; README.md, "Develop", says which
// values and where it looks. What only the code says: a settings file the
// board finds problems in is refused with their count, none of them printed,
// and so is one that names nothing to look for; one that is no JSON is named
// by line and column; a file named on the command line has to be there. git
// keeps no record of the tags a remote has, so every local annotated tag
// counts as unpushed, and so does each tag one points to; the stash is left
// out.
//
// Usage: node scripts/check-private.mjs [settings file]
// It checks the repository it lies in; CHECK_PRIVATE_REPO names another
// (not for the pre-push hook, which clears it).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const { readConfig } = await import(pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), "../src/lasso/config.js")).href);

const list = (v) => (Array.isArray(v) ? v : []);
const text = (v) => (typeof v === "string" && v.trim() ? [v.trim()] : []);
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// A repo folder as written and as its path below the home; not one of a
// single part below the home, such as "~/Repos", which names no one.
function folder(path) {
  const written = String(path ?? "").trim().replace(/\/+$/, "");
  const below = written.replace(/^~\//, "");
  return below.includes("/") ? [...new Set([written, below])] : [];
}

// GitHub search qualifiers whose value names an owner, a repo, a person or a
// team.
const QUALIFIERS = [
  "org", "repo", "user", "owner", "team", "author", "assignee", "mentions", "commenter", "involves",
  "reviewed-by", "review-requested", "user-review-requested", "team-review-requested",
];
const QUALIFIER = new RegExp(`(?:^|\\s)-?(?:${QUALIFIERS.join("|")}):(?:"([^"]*)"|(\\S+))`, "gi");

export const queryValues = (query) =>
  [...String(query ?? "").matchAll(QUALIFIER)].flatMap((m) => text(m[1] ?? m[2])).filter((v) => v.toLowerCase() !== "@me");

// Every text value of a key `machine`, at any depth: the start's, a view's
// start's, a repo's.
function machines(node) {
  if (Array.isArray(node)) return node.flatMap(machines);
  if (!isObject(node)) return [];
  return Object.entries(node).flatMap(([k, v]) => (k === "machine" ? text(v) : machines(v)));
}

// The names a settings object holds that a public file must not, minus
// `owners` (compared in any case).
export function privateValues(settings, owners = []) {
  const github = settings?.sources?.github ?? {};
  const azure = settings?.sources?.azure ?? {};
  const org = text(azure.org).flatMap((url) => [
    url.replace(/\/+$/, ""),
    ...text(url.match(/dev\.azure\.com\/([^/]+)/)?.[1]),
    ...text(url.match(/\/\/([^./]+)\.visualstudio\.com/)?.[1]),
  ]);
  const values = [
    ...list(github.contexts).flatMap((c) => [...text(c?.owner), ...list(c?.issues?.hideRepos).flatMap(text), ...list(c?.prs?.hideRepos).flatMap(text)]),
    ...list(github.prs?.sections).flatMap((s) => queryValues(s?.query)),
    ...org,
    ...list(azure.contexts).flatMap((c) => [...text(c?.project), ...list(c?.teams).flatMap((t) => text(t?.team))]),
    ...list(settings?.repoFolders).flatMap(folder),
    ...Object.entries(settings?.repos ?? {}).flatMap(([key, entry]) => [...text(key), ...folder(entry?.checkout)]),
    ...machines(settings),
  ];
  const own = owners.map((o) => o.toLowerCase());
  return [...new Set(values)].filter((v) => !own.includes(v.toLowerCase()));
}

// A value as written, URL-encoded (as a path and as a component), and with
// + for a space.
export function forms(value) {
  const encoded = [encodeURI(value), encodeURIComponent(value)];
  return [...new Set([value, ...encoded, ...[value, ...encoded].map((f) => f.replace(/ |%20/g, "+"))])];
}

// The bare user handles .github/CODEOWNERS names in `repo`: not a team
// (@org/team), not an e-mail, nothing in a comment.
export function codeOwners(repo) {
  const file = join(repo, ".github/CODEOWNERS");
  if (!existsSync(file)) return [];
  const words = readFileSync(file, "utf8").split("\n").flatMap((line) => line.replace(/#.*/, "").split(/\s+/));
  return words.filter((w) => /^@[A-Za-z0-9-]+$/.test(w)).map((w) => w.slice(1));
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const git = (repo, args, input) => execFileSync("git", args, { cwd: repo, input, maxBuffer: 1 << 30 });
const gitText = (repo, args) => git(repo, args).toString("utf8");
// A submodule's entry: a commit of another repository.
const GITLINK = "160000";
const blobId = (bytes) => createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

function objects(repo, ids) {
  if (!ids.length) return new Map();
  const out = git(repo, ["cat-file", "--batch"], `${ids.join("\n")}\n`);
  const found = new Map();
  let at = 0;
  while (at < out.length) {
    const end = out.indexOf(10, at);
    const [id, , size] = out.subarray(at, end).toString().split(" ");
    found.set(id, out.subarray(end + 1, end + 1 + Number(size)));
    at = end + 1 + Number(size) + 1;
  }
  return found;
}

export const unpushedCommits = (repo) =>
  gitText(repo, ["rev-list", "--exclude=refs/stash", "--all", "--not", "--remotes"]).split("\n").filter(Boolean);

const localRefs = (repo) =>
  gitText(repo, ["for-each-ref", "--format=%(refname)%00%(objecttype)%00%(objectname)", "refs/heads", "refs/tags"])
    .split("\n").filter(Boolean).map((line) => {
      const [name, type, id] = line.split("\0");
      return { name, type, id };
    });

// Each local annotated tag, and each tag one points to (pushed with it):
// under its own ref where it has one, else under the first ref that reaches
// it, with its id.
export function annotatedTags(repo) {
  const tags = localRefs(repo).filter(({ type }) => type === "tag");
  const taken = new Set(tags.map(({ id }) => id));
  const read = objects(repo, tags.map(({ id }) => id));
  return tags.flatMap(({ name: ref, id }) => {
    const chain = [];
    for (let at = id, bytes = read.get(id); bytes;) {
      const [header, ...message] = bytes.toString("utf8").split("\n\n");
      chain.push({ name: at === id ? ref : `${ref}: ${at.slice(0, 12)}`, header, message: message.join("\n\n") });
      const inner = /^type tag$/m.test(header) && header.match(/^object (\S+)$/m)[1];
      bytes = inner && !taken.has(inner) && objects(repo, [inner]).get(inner);
      if (inner) taken.add(inner);
      at = inner;
    }
    return chain;
  });
}

const NOREPLY = /@users\.noreply\.github\.com$/i;

export function foreignEmails(repo) {
  const commits = unpushedCommits(repo);
  const mails = commits.length
    ? gitText(repo, ["show", "-s", "--format=%h%x00%ae%x00%ce", ...commits]).split("\n").filter(Boolean).flatMap((line) => {
      const [commit, author, committer] = line.split("\0");
      return [[commit, "author", author], [commit, "committer", committer]];
    })
    : [];
  for (const { name, header } of annotatedTags(repo)) mails.push([name, "tagger", header.match(/^tagger .*<([^>]*)>/m)?.[1] ?? ""]);
  return mails.filter(([, , mail]) => !NOREPLY.test(mail)).map(([where, role, mail]) => `${where}: ${role} e-mail ${mail} is no GitHub noreply address`);
}

// A path whose folder is a file now (ENOTDIR) is not there either.
function isFile(path) {
  try {
    return lstatSync(path).isFile();
  } catch (e) {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return false;
    throw e;
  }
}

// git diff's test for a binary file without a diff attribute: a NUL byte in its first 8000 bytes.
const isBinary = (bytes) => bytes.subarray(0, 8000).includes(0);

// Shorter values match binary data by chance.
const BINARY_VALUE_MIN = 4;
const printableAscii = (b) => b === 9 || (b >= 0x20 && b <= 0x7e);

function utf8Length(lead) {
  if (lead >= 0xc2 && lead <= 0xdf) return 2;
  if (lead >= 0xe0 && lead <= 0xef) return 3;
  if (lead >= 0xf0 && lead <= 0xf4) return 4;
  return 0;
}

// The byte length of a UTF-8 character at `i` that is no control, else 0.
function utf8Char(bytes, i) {
  const n = utf8Length(bytes[i]);
  if (!n || i + n > bytes.length) return 0;
  const slice = bytes.subarray(i, i + n);
  const ch = slice.toString("utf8");
  const code = ch.codePointAt(0);
  return !ch.includes("\u{fffd}") && Buffer.from(ch).equals(slice) && !(code >= 0x80 && code <= 0x9f) ? n : 0;
}

function textRuns(bytes) {
  const runs = [];
  let start = 0;
  let chars = 0;
  const end = (i) => {
    if (chars >= BINARY_VALUE_MIN) runs.push({ at: start, text: bytes.subarray(start, i).toString("utf8") });
    chars = 0;
  };
  for (let i = 0; i < bytes.length;) {
    const n = printableAscii(bytes[i]) ? 1 : utf8Char(bytes, i);
    if (!n) {
      end(i);
      i++;
      continue;
    }
    if (!chars) start = i;
    chars++;
    i += n;
  }
  end(bytes.length);
  return runs;
}

export function findNames(repo, names) {
  const patterns = names.flatMap((name) => forms(name).map((f) => ({ name, re: new RegExp(`(?<![A-Za-z0-9])${escape(f)}(?![A-Za-z0-9])`, "i") })));
  // In a binary a value may touch a length byte or a checksum that reads as a letter or digit, so it is not bounded.
  const binaryPatterns = names
    .filter((name) => [...name].length >= BINARY_VALUE_MIN)
    .flatMap((name) => forms(name).map((f) => ({ name, re: new RegExp(escape(f), "i") })));
  const hits = [];
  const scan = (label, content) =>
    content.toString("utf8").split("\n").forEach((line, i) => {
      const named = new Set(patterns.filter(({ re }) => re.test(line)).map(({ name }) => name));
      for (const name of named) hits.push(`${label}:${i + 1}: ${name}`);
    });
  const scanBinary = (label, bytes) => {
    for (const { at, text } of textRuns(bytes)) {
      const named = new Set(binaryPatterns.filter(({ re }) => re.test(text)).map(({ name }) => name));
      for (const name of named) hits.push(`${label}@${at}: ${name}`);
    }
  };
  let binaries = 0;
  const scanFile = (label, bytes) => {
    if (!isBinary(bytes)) return scan(label, bytes);
    binaries++;
    scanBinary(label, bytes);
  };
  const seen = new Set();
  const files = gitText(repo, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"])
    .split("\0")
    .filter((f) => f && isFile(join(repo, f)))
    .sort();
  for (const f of files) {
    const bytes = readFileSync(join(repo, f));
    seen.add(blobId(bytes));
    scanFile(f, bytes);
  }
  const later = [];
  for (const entry of gitText(repo, ["ls-files", "-s", "-z"]).split("\0").filter(Boolean)) {
    const [meta, path] = entry.split("\t");
    const [mode, id] = meta.split(" ");
    if (mode !== GITLINK) later.push({ id, where: "index", path });
  }
  const commits = unpushedCommits(repo);
  for (const commit of commits) {
    for (const entry of gitText(repo, ["ls-tree", "-r", "-z", commit]).split("\0").filter(Boolean)) {
      const [meta, path] = entry.split("\t");
      const [mode, , id] = meta.split(" ");
      if (mode !== GITLINK) later.push({ id, where: commit.slice(0, 12), path });
    }
  }
  const wanted = [];
  for (const blob of later) {
    if (seen.has(blob.id)) continue;
    seen.add(blob.id);
    wanted.push(blob);
  }
  const read = objects(repo, wanted.map(({ id }) => id));
  for (const { id, where, path } of wanted) scanFile(`${where}: ${path}`, read.get(id));
  for (const commit of commits) scan(`${commit.slice(0, 12)}: message`, git(repo, ["log", "-1", "--format=%B", commit]));
  for (const { name, message } of annotatedTags(repo)) scan(`${name}: message`, message);
  for (const { name } of localRefs(repo)) {
    const named = new Set(patterns.filter(({ re }) => re.test(name)).map((p) => p.name));
    for (const value of named) hits.push(`${name}: ${value}`);
  }
  return { files, hits, binaries };
}

const DIGIT = /[0-9]/;
const HEX = /[0-9a-fA-F]/;
const ESCAPED = '"\\/bfnrt';

// The first place where `s` cannot go on as JSON (its length where it ends
// too soon), as node's messages count it; null where it is JSON. For an
// unexpected token node's message quotes the text around it, not where.
export function jsonErrorAt(s) {
  let i = 0;
  const fail = () => {
    throw i;
  };
  const space = () => {
    while (" \t\n\r".includes(s[i])) i++;
  };
  const take = (ok) => (i < s.length && ok(s[i]) ? i++ : fail());
  const char = (c) => take((x) => x === c);
  const digits = () => {
    take((x) => DIGIT.test(x));
    while (DIGIT.test(s[i] ?? "")) i++;
  };
  function string() {
    char('"');
    while (s[i] !== '"') {
      if (s[i] === "\\") {
        i++;
        if (s[i] !== "u") take((x) => ESCAPED.includes(x));
        else {
          i++;
          for (let k = 0; k < 4; k++) take((x) => HEX.test(x));
        }
      } else take((x) => x >= " ");
    }
    i++;
  }
  function number() {
    if (s[i] === "-") i++;
    if (s[i] === "0") i++;
    else digits();
    if (s[i] === ".") (i++, digits());
    if (s[i] === "e" || s[i] === "E") {
      i++;
      if (s[i] === "+" || s[i] === "-") i++;
      digits();
    }
  }
  function items(close, item) {
    i++;
    space();
    if (s[i] === close) return i++;
    for (;;) {
      item();
      space();
      if (s[i] === close) return i++;
      char(",");
    }
  }
  function value() {
    space();
    if (s[i] === "{") {
      return items("}", () => {
        space();
        string();
        space();
        char(":");
        value();
      });
    }
    if (s[i] === "[") return items("]", value);
    if (s[i] === '"') return string();
    const word = ["true", "false", "null"].find((w) => w[0] === s[i]);
    if (word) return [...word].forEach(char);
    number();
  }
  try {
    value();
    space();
    if (i < s.length) fail();
    return null;
  } catch (at) {
    if (typeof at === "number") return at;
    throw at;
  }
}

// A settings file's text → { names } or { error }: the board's own reading
// of it (readConfig) has to find no problem, and it has to name something.
// A file that is no JSON is named by line and column alone, so nothing of
// it is printed.
export function settingsNames(content, file, owners) {
  try {
    JSON.parse(content);
  } catch {
    const before = content.slice(0, jsonErrorAt(content) ?? 0).split("\n");
    return { error: `${file}:${before.length}:${before.at(-1).length + 1}: no valid JSON` };
  }
  const { raw, errors } = readConfig(content, file);
  if (errors.length) return { error: `the board finds ${errors.length} problem(s) in ${file}; the board names them` };
  const names = privateValues(raw, owners);
  if (!names.length) return { error: `${file} names nothing to look for: no owner, organisation, project, team, folder, repo or machine` };
  return { names };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = process.env.CHECK_PRIVATE_REPO || resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const named = process.argv[2];
  const file = named ?? join(homedir(), ".config/herdr-app/lasso/settings.json");
  let failed = false;
  const fail = (head, lines = []) => {
    failed = true;
    console.error(`check-private: ${head}`);
    for (const line of lines) console.error(`  ${line}`);
  };
  if (!existsSync(file)) {
    if (named) fail(`no ${file}`);
    else console.log(`check-private: no ${file}, no names to look for`);
  } else {
    const read = settingsNames(readFileSync(file, "utf8"), file, codeOwners(repo));
    if (read.error) fail(read.error);
    else {
      const { files, hits, binaries } = findNames(repo, read.names);
      const unread = binaries && read.names.some((name) => [...name].length < BINARY_VALUE_MIN);
      const skipped = unread ? `; values under ${BINARY_VALUE_MIN} characters were not looked for in the ${binaries} binary file(s) and blob(s)` : "";
      if (hits.length) fail(`${hits.length} place(s) name a value of ${file}:`, hits);
      else console.log(`check-private: ${files.length} files, the index, the unpushed commits, the local tags and the names of the local branches and tags name none of the ${read.names.length} values of ${file}${skipped}`);
    }
  }
  const mails = foreignEmails(repo);
  if (mails.length) fail("these e-mail addresses are no GitHub noreply address:", mails);
  else console.log(`check-private: ${unpushedCommits(repo).length} unpushed commit(s) and ${annotatedTags(repo).length} annotated tag(s), GitHub noreply addresses only`);
  process.exit(failed ? 1 : 0);
}
