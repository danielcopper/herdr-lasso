// Builds each mod's mods/<name>/main.js from its modules in src/<name>/ and
// the lib/ modules they import. herdr refuses a module from outside the mod
// folder, so a mod ships as one file; it is concatenated without a bundler,
// so that it reads like its sources and nothing has to be downloaded to build
// it. The price is a few rules for the sources, which the build enforces:
// - A module imports only `import { a, b } from "./other.js";` (a module
//   of its mod's src/<name>/ or of lib/, by a relative path; a name it
//   imports must be exported there, and no `as`) or
//   `import { … } from "<host module>";` for the modules herdr provides
//   (HOST). A module in lib/ imports only from lib/ and the host. The entry,
//   src/<name>/main.js, may also re-export a module with
//   `export * from "./other.js";`, so that it exports what main.js does.
// - Imports stand at the top of a module, after its leading comment.
// - All modules of a mod share one scope in its main.js: two modules must
//   not declare the same top-level name, and no module may import itself
//   through others.
// - Every module in src/<name>/ is imported by the entry or by a module it
//   imports, every module in lib/ by some mod, and every module in src/ lies
//   in the src/<name>/ of a mod in mods/; one that nothing imports would be
//   left out of every main.js.
// A module that uses a name it does not import still works in main.js,
// where all share one scope, but not as a module of its own:
// `mise run test` runs each mod's tests against its src/<name>/main.js too,
// which catches such a name where a test reaches the code that uses it.
//
// Usage: node build.mjs [--check]
//   --check writes nothing and fails where a mod's main.js is not its fresh
//   build.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export const HOST = ["gpui-kit", "gpui-base", "herdr"];
export const ROOT = dirname(fileURLToPath(import.meta.url));
export const ENTRY = "main.js";
export const bannerOf = (name, lib) =>
  `// Built from src/${name}/${lib ? " and lib/" : ""} by \`mise run build\`; edit the modules there, not this file.`;

const IMPORT = /^import\s*\{([^}]*)\}\s*from\s*"([^"]+)";[ \t]*\n/;
const REEXPORT = /^export \* from "([^"]+)";[ \t]*\n/;
const EXPORTED = /^export (?:default )?(?:async )?(?:const|let|function\*?|class) ([A-Za-z_$][\w$]*)/gm;

export class BuildError extends Error {}

export const modNames = (root = ROOT) =>
  existsSync(join(root, "mods")) ? readdirSync(join(root, "mods"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort() : [];

export const outOf = (name, root = ROOT) => join(root, "mods", name, ENTRY);

function splitComment(text) {
  const lines = text.split("\n");
  let i = 0;
  while (i < lines.length && lines[i].startsWith("//")) i++;
  const comment = lines.slice(0, i).join("\n");
  while (i < lines.length && lines[i] === "") i++;
  return { comment, rest: lines.slice(i).join("\n") };
}

function readSource(root, path) {
  let text;
  try {
    text = readFileSync(join(root, path), "utf8");
  } catch (e) {
    throw new BuildError(`${path}: not readable (${e.code ?? e.message})`);
  }
  if (text.includes("\r")) throw new BuildError(`${path}: CRLF line endings`);
  return text;
}

function addImport(path, imp, local, host) {
  const names = imp[1].split(",").map((n) => n.trim()).filter(Boolean);
  if (names.some((n) => !/^[A-Za-z_$][\w$]*$/.test(n))) throw new BuildError(`${path}: import { ${imp[1].trim()} }: plain names only`);
  if (HOST.includes(imp[2])) host.push({ from: imp[2], names });
  else if (imp[2].startsWith("./") || imp[2].startsWith("../")) local.push({ from: resolvePath(path, imp[2]), names, all: false });
  else throw new BuildError(`${path}: import from "${imp[2]}": only modules in src/, lib/ and ${HOST.join(", ")}`);
}

function splitImports(path, entry, rest) {
  const local = [];
  const host = [];
  let body = rest;
  for (;;) {
    const imp = body.match(IMPORT);
    const re = body.match(REEXPORT);
    if (imp) {
      addImport(path, imp, local, host);
      body = body.slice(imp[0].length);
    } else if (re) {
      if (path !== entry) throw new BuildError(`${path}: export * only in the entry, ${entry}`);
      local.push({ from: resolvePath(path, re[1]), names: [], all: true });
      body = body.slice(re[0].length);
    } else break;
  }
  return { local, host, body: body.replace(/^\n+/, "") };
}

function readModule(root, path, entry) {
  const { comment, rest } = splitComment(readSource(root, path));
  const { local, host, body } = splitImports(path, entry, rest);
  const stray = body.match(/^(import\b.*|export \*.*|export \{.*)$/m);
  if (stray) throw new BuildError(`${path}: "${stray[1]}": imports belong at the top, in the forms build.mjs names`);
  if (path !== entry && /^export default\b/m.test(body)) throw new BuildError(`${path}: export default only in the entry, ${entry}`);
  const exports = new Set([...body.matchAll(EXPORTED)].map((m) => m[1]));
  return { path, comment, body, local, host, exports };
}

function resolvePath(from, spec) {
  if (!spec.endsWith(".js")) throw new BuildError(`${from}: import "${spec}": name the file with its .js`);
  const path = posix.relative("/", posix.resolve("/", posix.dirname(from), spec));
  const src = from.match(/^src\/[^/]+\//)?.[0];
  if (path.startsWith("lib/")) return path;
  if (!src) throw new BuildError(`${from}: import "${spec}": a module in lib/ imports only from lib/`);
  if (!path.startsWith(src)) throw new BuildError(`${from}: import "${spec}" leaves ${src} and lib/`);
  return path;
}

const modulesIn = (root, dir) =>
  existsSync(join(root, dir)) ? readdirSync(join(root, dir), { recursive: true }).map((n) => `${dir}/${String(n).replaceAll("\\", "/")}`).filter((n) => n.endsWith(".js")).sort() : [];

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

function checkExports(mod, dep, target) {
  const missing = dep.names.filter((n) => !target.exports.has(n));
  if (missing.length) throw new BuildError(`${mod.path}: ${target.path} does not export ${missing.join(", ")}`);
}

function collectModules(root, entryPath) {
  const modules = new Map();
  const order = [];
  const visiting = [];
  const visit = (path) => {
    if (visiting.includes(path)) throw new BuildError(`import cycle: ${[...visiting.slice(visiting.indexOf(path)), path].join(" → ")}`);
    if (modules.has(path)) return modules.get(path);
    visiting.push(path);
    const mod = readModule(root, path, entryPath);
    for (const dep of mod.local) checkExports(mod, dep, visit(dep.from));
    visiting.pop();
    modules.set(path, mod);
    order.push(mod);
    return mod;
  };
  return { entry: visit(entryPath), modules, order };
}

function hostImports(order) {
  const host = new Map(HOST.map((h) => [h, new Set()]));
  for (const { from, names } of order.flatMap((mod) => mod.host)) for (const n of names) host.get(from).add(n);
  return HOST.filter((h) => host.get(h).size).map((h) => `import { ${[...host.get(h)].sort().join(", ")} } from "${h}";`);
}

function withoutTrailingNewlines(text) {
  let end = text.length;
  while (text[end - 1] === "\n") end--;
  return text.slice(0, end);
}

function section(mod, isEntry) {
  const head = !isEntry && mod.comment ? [mod.comment, ""] : [];
  return ["", `// ==== ${mod.path} ====`, "", ...head, withoutTrailingNewlines(mod.body)];
}

function buildMod(name, root) {
  const src = `src/${name}`;
  const entryPath = `${src}/${ENTRY}`;
  if (!existsSync(join(root, entryPath))) throw new BuildError(`no ${entryPath}`);
  const { entry, modules, order } = collectModules(root, entryPath);
  const unreached = modulesIn(root, src).filter((n) => !modules.has(n));
  if (unreached.length) throw new BuildError(`${unreached.join(", ")}: no module imports it, so main.js would leave it out`);
  const lib = [...modules.keys()].filter((p) => p.startsWith("lib/"));
  const parts = [bannerOf(name, lib.length > 0), ...(entry.comment ? ["", entry.comment] : []), "", ...hostImports(order)];
  for (const mod of order) parts.push(...section(mod, mod === entry));
  const text = `${parts.join("\n")}\n`;
  checkParses(text);
  return { text, lib };
}

export const build = (name, root = ROOT) => buildMod(name, root).text;

export function buildAll(root = ROOT) {
  const built = new Map();
  const errors = [];
  const used = new Set();
  const names = modNames(root);
  for (const name of names) {
    try {
      const { text, lib } = buildMod(name, root);
      built.set(name, text);
      for (const p of lib) used.add(p);
    } catch (e) {
      if (!(e instanceof BuildError)) throw e;
      errors.push(`mods/${name}: ${e.message}`);
    }
  }
  const astray = modulesIn(root, "src").filter((p) => !names.some((name) => p.startsWith(`src/${name}/`)));
  if (astray.length) errors.push(`${astray.join(", ")}: in no mod's src/<name>/, so no main.js would hold it`);
  if (!errors.length) {
    const unused = modulesIn(root, "lib").filter((p) => !used.has(p));
    if (unused.length) errors.push(`${unused.join(", ")}: no mod imports it, so every main.js would leave it out`);
  }
  return { built, errors };
}

export function stale(built, root = ROOT) {
  return [...built].flatMap(([name, fresh]) => {
    const file = outOf(name, root);
    const shipped = existsSync(file) ? readFileSync(file, "utf8") : null;
    if (shipped === fresh) return [];
    if (shipped === null) return [`mods/${name}/${ENTRY} is missing`];
    const a = shipped.split("\n");
    const b = fresh.split("\n");
    const at = a.findIndex((line, i) => line !== b[i]);
    return [`mods/${name}/${ENTRY} differs from a fresh build at line ${(at < 0 ? a.length : at) + 1}`];
  });
}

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
    const fresh = [...built.keys()].map((n) => `mods/${n}/${ENTRY}`).join(", ");
    console.log(`build.mjs: ${fresh} fresh`);
  } else {
    for (const [name, text] of built) {
      mkdirSync(dirname(outOf(name)), { recursive: true });
      writeFileSync(outOf(name), text);
      console.log(`build.mjs: wrote ${outOf(name)}`);
    }
  }
}
