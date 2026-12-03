// Builds each mod's mods/<name>/mod/main.js from its modules in
// mods/<name>/src/ and the modules of lib/ it imports: `mise run build` (or
// `node build.mjs` in the repo). herdr refuses a module from outside the
// mod's folder, and mods/<name>/mod/ holds only what herdr loads, so a mod is
// written as modules in its src/ and shipped as the one file this builds.
// `node build.mjs --check` writes nothing and fails where a mod's main.js
// is not its fresh build (`mise run build:check`, CI and the release).
//
// The build concatenates the modules' text as it stands, comments included,
// with no bundler: the shipped file reads like its sources, and nothing has
// to be downloaded to build it. The price is a few rules for the sources,
// which the build enforces:
// - A module imports only `import { a, b } from "./other.js";` (a module
//   of its mod's src/ or of lib/, by a relative path; a name it imports must
//   be exported there, and no `as`) or `import { … } from "<host module>";`
//   for the modules herdr provides (HOST). A module in lib/ imports only from
//   lib/ and the host. The entry, src/main.js, may also re-export a module
//   with `export * from "./other.js";`, so that src/main.js exports what
//   main.js does.
// - Imports stand at the top of a module, after its leading comment.
// - All modules of a mod share one scope in its main.js: two modules must
//   not declare the same top-level name, and no module may import itself
//   through others. The built text is parsed as a module before anything is
//   written, which catches the first (and any other syntax error), named by
//   its module.
// - Every module in a mod's src/ is imported by the entry or by a module it
//   imports, and every module in lib/ by some mod; one that nothing imports
//   would be left out of every main.js.
// A module that uses a name it does not import still works in main.js,
// where all share one scope, but not as a module of its own:
// `mise run test` runs each mod's tests against its src/main.js too, which
// catches such a name where a test reaches the code that uses it.
// main.js is: a line that it is built, the entry's leading comment, the host
// imports (each host module's names from all modules, sorted), then each
// module after the modules it imports, in the order of its imports, the
// entry last, each under a line naming its file (src/… or lib/…).

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export const HOST = ["gpui-kit", "gpui-base", "herdr"];
export const ROOT = dirname(fileURLToPath(import.meta.url));
export const ENTRY = "main.js";
export const BANNER = "// Built from src/ by `mise run build`; edit the modules there, not this file.";

const IMPORT = /^import\s*\{([^}]*)\}\s*from\s*"([^"]+)";[ \t]*\n/;
const REEXPORT = /^export \* from "([^"]+)";[ \t]*\n/;
const EXPORTED = /^export (?:default )?(?:async )?(?:const|let|function\*?|class) ([A-Za-z_$][\w$]*)/gm;

export class BuildError extends Error {}

export const modNames = (root = ROOT) =>
  existsSync(join(root, "mods")) ? readdirSync(join(root, "mods"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort() : [];

export const outOf = (name, root = ROOT) => join(root, "mods", name, "mod", ENTRY);

// A module's leading comment (its first lines starting with //, and the
// blank line after them) and the rest.
function splitComment(text) {
  const lines = text.split("\n");
  let i = 0;
  while (i < lines.length && lines[i].startsWith("//")) i++;
  const comment = lines.slice(0, i).join("\n");
  while (i < lines.length && lines[i] === "") i++;
  return { comment, rest: lines.slice(i).join("\n") };
}

// A module's path in the repository and how main.js and the errors name it:
// mods/<name>/src/a.js is src/a.js, lib/b.js stays lib/b.js.
const labelOf = (path) => path.replace(/^mods\/[^/]+\//, "");

// A module read: { path, label, comment, body, local: [{ from, names, all }],
// host: [{ from, names }], exports }.
function readModule(root, path, entry) {
  const where = labelOf(path);
  let text;
  try {
    text = readFileSync(join(root, path), "utf8");
  } catch (e) {
    throw new BuildError(`${where}: not readable (${e.code ?? e.message})`);
  }
  if (text.includes("\r")) throw new BuildError(`${where}: CRLF line endings`);
  const { comment, rest } = splitComment(text);
  const local = [];
  const host = [];
  let body = rest;
  for (;;) {
    const imp = body.match(IMPORT);
    const re = body.match(REEXPORT);
    if (imp) {
      const names = imp[1].split(",").map((n) => n.trim()).filter(Boolean);
      if (names.some((n) => !/^[A-Za-z_$][\w$]*$/.test(n))) throw new BuildError(`${where}: import { ${imp[1].trim()} }: plain names only`);
      if (HOST.includes(imp[2])) host.push({ from: imp[2], names });
      else if (imp[2].startsWith("./") || imp[2].startsWith("../")) local.push({ from: resolvePath(path, imp[2], where), names, all: false });
      else throw new BuildError(`${where}: import from "${imp[2]}": only modules in src/, lib/ and ${HOST.join(", ")}`);
      body = body.slice(imp[0].length);
    } else if (re) {
      if (path !== entry) throw new BuildError(`${where}: export * only in the entry, src/${ENTRY}`);
      local.push({ from: resolvePath(path, re[1], where), names: [], all: true });
      body = body.slice(re[0].length);
    } else break;
  }
  body = body.replace(/^\n+/, "");
  const stray = body.match(/^(import\b.*|export \*.*|export \{.*)$/m);
  if (stray) throw new BuildError(`${where}: "${stray[1]}": imports belong at the top, in the forms build.mjs names`);
  if (path !== entry && /^export default\b/m.test(body)) throw new BuildError(`${where}: export default only in the entry, src/${ENTRY}`);
  const exports = new Set([...body.matchAll(EXPORTED)].map((m) => m[1]));
  return { path, label: where, comment, body, local, host, exports };
}

// A relative import's module path in the repository, checked to stay in the
// importing mod's src/ or in lib/, and to stay in lib/ from there.
function resolvePath(from, spec, where) {
  if (!spec.endsWith(".js")) throw new BuildError(`${where}: import "${spec}": name the file with its .js`);
  const path = posix.relative("/", posix.resolve("/", posix.dirname(from), spec));
  const src = from.match(/^mods\/[^/]+\/src\//)?.[0];
  if (path.startsWith("lib/")) return path;
  if (!src) throw new BuildError(`${where}: import "${spec}": a module in lib/ imports only from lib/`);
  if (!path.startsWith(src)) throw new BuildError(`${where}: import "${spec}" leaves src/ and lib/`);
  return path;
}

// The .js files under `dir` of `root`, as paths in the repository.
const modulesIn = (root, dir) =>
  existsSync(join(root, dir)) ? readdirSync(join(root, dir), { recursive: true }).map((n) => `${dir}/${String(n).split("\\").join("/")}`).filter((n) => n.endsWith(".js")).sort() : [];

// Parses `text` as a module with node (`run`: how node is run, for the
// tests); throws a BuildError naming the module whose line the first error
// is on ("main.js header" above the first module), or saying that node did
// not run and why.
export function checkParses(text, run = spawnSync) {
  const r = run(process.execPath, ["--input-type=module", "--check"], { input: text, encoding: "utf8" });
  if (r.error || r.signal || r.status === null) {
    throw new BuildError(`node --check did not run: ${r.error?.message ?? (r.signal ? `stopped by ${r.signal}` : "no exit status")}`);
  }
  if (r.status === 0) return;
  const line = Number(String(r.stderr).match(/\[stdin\]:(\d+)/)?.[1]) || null;
  const lines = text.split("\n").slice(0, line ?? 0);
  const at = lines.findLastIndex((l) => /^\/\/ ==== (src|lib)\//.test(l));
  const said = String(r.stderr).split("\n").find((l) => /Error:/.test(l))?.trim() ?? `exit ${r.status}`;
  if (!line) throw new BuildError(`node --check failed without naming a line: ${said}`);
  const where = at < 0 ? "main.js header" : lines[at].slice("// ==== ".length, -" ====".length);
  throw new BuildError(`${where} (main.js line ${line}): ${said}`);
}

// The mod `name`'s main.js from its modules and those of lib/ it imports,
// under `root`, parsed as a module, and the lib/ modules it holds. Throws a
// BuildError naming what is wrong.
function buildMod(name, root) {
  const src = `mods/${name}/src`;
  const entryPath = `${src}/${ENTRY}`;
  if (!existsSync(join(root, entryPath))) throw new BuildError(`no src/${ENTRY}`);
  const modules = new Map();
  const order = [];
  const visiting = [];
  const visit = (path) => {
    if (visiting.includes(path)) throw new BuildError(`import cycle: ${[...visiting.slice(visiting.indexOf(path)), path].map(labelOf).join(" → ")}`);
    if (modules.has(path)) return modules.get(path);
    visiting.push(path);
    const mod = readModule(root, path, entryPath);
    for (const dep of mod.local) {
      const target = visit(dep.from);
      const missing = dep.names.filter((n) => !target.exports.has(n));
      if (missing.length) throw new BuildError(`${mod.label}: ${target.label} does not export ${missing.join(", ")}`);
    }
    visiting.pop();
    modules.set(path, mod);
    order.push(mod);
    return mod;
  };
  const entry = visit(entryPath);
  const unreached = modulesIn(root, src).filter((n) => !modules.has(n));
  if (unreached.length) throw new BuildError(`${unreached.map(labelOf).join(", ")}: no module imports it, so main.js would leave it out`);
  const host = new Map(HOST.map((h) => [h, []]));
  for (const mod of order) {
    for (const imp of mod.host) for (const n of imp.names) if (!host.get(imp.from).includes(n)) host.get(imp.from).push(n);
  }
  const hostLines = HOST.filter((h) => host.get(h).length).map((h) => `import { ${host.get(h).sort().join(", ")} } from "${h}";`);
  const parts = [BANNER, ...(entry.comment ? ["", entry.comment] : []), "", ...hostLines];
  for (const mod of order) {
    const head = mod === entry ? [] : mod.comment ? [mod.comment, ""] : [];
    parts.push("", `// ==== ${mod.label} ====`, "", ...head, mod.body.replace(/\n+$/, ""));
  }
  const text = `${parts.join("\n")}\n`;
  checkParses(text);
  return { text, lib: [...modules.keys()].filter((p) => p.startsWith("lib/")) };
}

export const build = (name, root = ROOT) => buildMod(name, root).text;

// Every mod's main.js under `root`: { built: Map name → text, errors }, an
// error naming its mod, or a lib/ module no mod imports.
export function buildAll(root = ROOT) {
  const built = new Map();
  const errors = [];
  const used = new Set();
  for (const name of modNames(root)) {
    try {
      const { text, lib } = buildMod(name, root);
      built.set(name, text);
      for (const p of lib) used.add(p);
    } catch (e) {
      if (!(e instanceof BuildError)) throw e;
      errors.push(`mods/${name}: ${e.message}`);
    }
  }
  if (!errors.length) {
    const unused = modulesIn(root, "lib").filter((p) => !used.has(p));
    if (unused.length) errors.push(`${unused.join(", ")}: no mod imports it, so every main.js would leave it out`);
  }
  return { built, errors };
}

// Where a mod's main.js on disk is not its fresh build: one line per mod.
export function stale(built, root = ROOT) {
  return [...built].flatMap(([name, fresh]) => {
    const file = outOf(name, root);
    const shipped = existsSync(file) ? readFileSync(file, "utf8") : null;
    if (shipped === fresh) return [];
    if (shipped === null) return [`mods/${name}/mod/${ENTRY} is missing`];
    const a = shipped.split("\n");
    const b = fresh.split("\n");
    const at = a.findIndex((line, i) => line !== b[i]);
    return [`mods/${name}/mod/${ENTRY} differs from a fresh build at line ${(at < 0 ? a.length : at) + 1}`];
  });
}

// Run as a script: build every mod and write each main.js, but only when
// every build succeeded; with --check, write nothing and fail where a main.js
// is not its fresh build.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  const { built, errors } = buildAll();
  if (!built.size && !errors.length) errors.push("no mod in mods/");
  for (const e of errors) console.error(`build.mjs: ${e}`);
  if (errors.length) process.exit(1);
  if (check) {
    const old = stale(built);
    for (const line of old) console.error(`build.mjs: ${line}; run node build.mjs`);
    if (old.length) process.exit(1);
    console.log(`build.mjs: ${[...built.keys()].map((n) => `mods/${n}/mod/${ENTRY}`).join(", ")} fresh`);
  } else {
    for (const [name, text] of built) {
      mkdirSync(dirname(outOf(name)), { recursive: true });
      writeFileSync(outOf(name), text);
      console.log(`build.mjs: wrote ${outOf(name)}`);
    }
  }
}
