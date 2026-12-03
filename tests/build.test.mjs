import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const builder = await import(pathToFileURL(join(repo, "build.mjs")).href);
// The runner's permission flags reach the script's process, and with them node's --allow-child-process warning.
const QUIET = "--disable-warning=SecurityWarning";

test("every mod's committed main.js is its fresh build", () => {
  const { built, errors } = builder.buildAll(repo);
  assert.deepEqual(errors, []);
  assert.ok(built.size > 0, "a mod in mods/");
  assert.deepEqual(builder.stale(built, repo), [], "node build.mjs");
});

function tree(files) {
  const dir = mkdtempSync(join(tmpdir(), "build-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}
const cleaned = (dir, run) => {
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const prefixed = (prefix, files) => Object.fromEntries(Object.entries(files).map(([name, text]) => [`${prefix}${name}`, text]));
const buildOf = (files, lib = {}) => cleaned(tree({ ...prefixed("src/m/", files), ...prefixed("lib/", lib) }), (dir) => builder.build("m", dir));

test("the build puts the entry's comment first, merges the host imports and lists each module after those it imports", () => {
  const out = buildOf({
    "main.js": '// The board.\n\nimport { div } from "gpui-kit";\nimport { a } from "./x/a.js";\nimport { b } from "./b.js";\nexport * from "./b.js";\n\nexport default class Board {}\n',
    "x/a.js": '// Module a.\n\nimport { exec } from "herdr";\nimport { b } from "../b.js";\n\nexport const a = () => b + exec;\n',
    "b.js": 'import { div, View } from "gpui-kit";\nimport { run } from "herdr";\n\nexport const b = 1;\n',
  });
  assert.equal(out, [
    builder.bannerOf("m", false), "", "// The board.", "",
    'import { View, div } from "gpui-kit";', 'import { exec, run } from "herdr";', "",
    "// ==== src/m/b.js ====", "", "export const b = 1;", "",
    "// ==== src/m/x/a.js ====", "", "// Module a.", "", "export const a = () => b + exec;", "",
    "// ==== src/m/main.js ====", "", "export default class Board {}", "",
  ].join("\n"));
});

test("the build drops every trailing newline of a module's body, so its section ends where its code does", () => {
  const out = buildOf({
    "main.js": 'import { b } from "./b.js";\n\nexport default b;\n\n\n',
    "b.js": "export const b = 1;\n\n\n",
  });
  assert.equal(out, [
    builder.bannerOf("m", false), "", "",
    "// ==== src/m/b.js ====", "", "export const b = 1;", "",
    "// ==== src/m/main.js ====", "", "export default b;", "",
  ].join("\n"));
});

test("a parse check that cannot run, or fails above the first module, says so plainly", () => {
  const refused = (result, message) => assert.throws(() => builder.checkParses("export const a = 1;\n", () => result), message);
  refused({ error: new Error("spawn node ENOENT"), status: null }, /^Error: node --check did not run: spawn node ENOENT$/);
  refused({ signal: "SIGKILL", status: null }, /node --check did not run: stopped by SIGKILL$/);
  refused({ status: null }, /node --check did not run: no exit status$/);
  refused({ status: 1, stderr: "something odd" }, /^Error: node --check failed without naming a line: exit 1$/);
  assert.throws(() => buildOf({ "main.js": '// Entry.\n\nimport { class } from "herdr";\n\nexport default class Board {}\n' }), /main\.js header \(main\.js line \d+\): SyntaxError/);
});

test("the build refuses what main.js cannot hold: other import forms, imports below the top, names not exported, cycles, export * or default outside the entry", () => {
  const entry = (body) => ({ "main.js": `// Entry.\n\n${body}\nexport default class Board {}\n` });
  const refused = (files, message) => assert.throws(() => buildOf(files), message);
  refused({ ...entry('import { a as b } from "./a.js";'), "a.js": "export const a = 1;\n" }, /plain names only/);
  refused(entry('import x from "./a.js";'), /in the forms build\.mjs names/);
  refused(entry('import { a } from "node:fs";'), /only modules in src\/, lib\/ and gpui-kit, gpui-base, herdr/);
  refused(entry('import { a } from "./a";'), /name the file with its \.js/);
  refused(entry('import { a } from "../a.js";'), /leaves src\/m\/ and lib\//);
  refused(entry('import { a } from "./missing.js";'), /src\/m\/missing\.js: not readable/);
  refused({ ...entry('import { a } from "./a.js";'), "a.js": "export const b = 1;\n" }, /src\/m\/a\.js does not export a/);
  refused({ ...entry('import { a } from "./a.js";'), "a.js": 'import { b } from "./b.js";\nexport const a = 1;\n', "b.js": 'import { a } from "./a.js";\nexport const b = 1;\n' },
    /import cycle: src\/m\/a\.js → src\/m\/b\.js → src\/m\/a\.js/);
  refused({ ...entry('import { a } from "./a.js";'), "a.js": 'export const a = 1;\nimport { b } from "./b.js";\n' }, /imports belong at the top/);
  refused({ ...entry('import { a } from "./a.js";'), "a.js": 'export * from "./b.js";\nexport const a = 1;\n', "b.js": "export const b = 1;\n" }, /export \* only in the entry/);
  refused({ ...entry('import { a } from "./a.js";'), "a.js": "export const a = 1;\nexport default 2;\n" }, /export default only in the entry/);
  refused({ "main.js": "export default class Board {}\r\n" }, /CRLF/);
  refused({ ...entry('import { a } from "./a.js";\nimport { b } from "./b.js";'), "a.js": "export const a = 1;\nconst same = 1;\n", "b.js": "export const b = 1;\nconst same = 2;\n" },
    /src\/m\/b\.js \(main\.js line \d+\): SyntaxError: Identifier 'same' has already been declared$/);
  refused({ ...entry('import { a } from "./a.js";'), "a.js": "export const a = 1;\nfunction (((\n" }, /src\/m\/a\.js \(main\.js line \d+\): SyntaxError/);
  refused({ ...entry('import { a } from "./a.js";'), "a.js": "export const a = 1;\n", "x/unused.js": "export const u = 1;\n" },
    /src\/m\/x\/unused\.js: no module imports it/);
});

test("a module of lib/ that a mod imports is built into that mod's main.js, before the modules that import it", () => {
  const out = buildOf({
    "main.js": '// The mod.\n\nimport { a } from "./x/a.js";\nimport { shared } from "../../lib/shared.js";\n\nexport default class M {}\n',
    "x/a.js": 'import { shared } from "../../../lib/shared.js";\n\nexport const a = () => shared;\n',
  }, {
    "shared.js": '// Shared.\n\nimport { run } from "herdr";\nimport { base } from "./sub/base.js";\n\nexport const shared = () => base + run;\n',
    "sub/base.js": "export const base = 1;\n",
  });
  assert.equal(out, [
    builder.bannerOf("m", true), "", "// The mod.", "",
    'import { run } from "herdr";', "",
    "// ==== lib/sub/base.js ====", "", "export const base = 1;", "",
    "// ==== lib/shared.js ====", "", "// Shared.", "", "export const shared = () => base + run;", "",
    "// ==== src/m/x/a.js ====", "", "export const a = () => shared;", "",
    "// ==== src/m/main.js ====", "", "export default class M {}", "",
  ].join("\n"));
  assert.match(out, /^\/\/ Built from src\/m\/ and lib\/ by /);
});

test("the build refuses a lib/ module that imports from a mod, and a mod's module that imports from another mod", () => {
  const entry = (body) => ({ "main.js": `// Entry.\n\n${body}\nexport default class M {}\n` });
  assert.throws(() => buildOf(entry('import { s } from "../../lib/s.js";'), { "s.js": 'import { a } from "../src/m/a.js";\nexport const s = 1;\n' }),
    /^Error: lib\/s\.js: import "\.\.\/src\/m\/a\.js": a module in lib\/ imports only from lib\/$/);
  assert.throws(() => buildOf(entry('import { o } from "../other/o.js";')), /^Error: src\/m\/main\.js: import "\.\.\/other\/o\.js" leaves src\/m\/ and lib\/$/);
  assert.throws(() => buildOf(entry('import { o } from "../../lib/gone.js";')), /^Error: lib\/gone\.js: not readable/);
});

test("building every mod names the mod of each error, a mod folder without its src/<name>/main.js, a module in src/ of no mod, and a lib/ module no mod imports", () => {
  const ok = "export default class M {}\n";
  const all = (files) => cleaned(tree(files), (dir) => builder.buildAll(dir));
  const mods = (...names) => Object.fromEntries(names.map((n) => [`mods/${n}/mod.json`, "{}\n"]));
  const two = all({ ...mods("a", "b", "c"), "src/a/main.js": ok, "src/b/main.js": "export default class M {}\nconst x = 1;\nconst x = 2;\n", "src/d/main.js": ok });
  assert.deepEqual([[...two.built.keys()], two.errors.map((e) => e.replace(/line \d+/, "line N"))], [["a"], [
    "mods/b: src/b/main.js (main.js line N): SyntaxError: Identifier 'x' has already been declared",
    "mods/c: no src/c/main.js",
    "src/d/main.js: in no mod's src/<name>/, so no main.js would hold it",
  ]]);
  const unused = all({ ...mods("a"), "src/a/main.js": 'import { s } from "../../lib/s.js";\nexport default class M {}\n', "lib/s.js": "export const s = 1;\n", "lib/t.js": "export const t = 1;\n" });
  assert.deepEqual(unused.errors, ["lib/t.js: no mod imports it, so every main.js would leave it out"]);
  assert.deepEqual(all({ ...mods("a", "b"), "src/a/main.js": ok, "src/b/main.js": ok }).errors, []);
});

test("the build script writes every mod's main.js only when every build succeeds, and --check writes nothing and names each main.js that is not its fresh build", () => {
  cleaned(tree({ "mods/a/mod.json": "{}\n", "mods/b/mod.json": "{}\n", "src/a/main.js": "export default class A {}\n", "src/b/main.js": "export default class B {}\nconst x = 1;\nconst x = 2;\n" }), (dir) => {
    writeFileSync(join(dir, "build.mjs"), readFileSync(join(repo, "build.mjs")));
    const script = (...args) => spawnSync(process.execPath, [QUIET, join(dir, "build.mjs"), ...args], { encoding: "utf8" });
    const failed = script();
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /^build\.mjs: mods\/b: src\/b\/main\.js \(main\.js line \d+\): SyntaxError: Identifier 'x' has already been declared$/m);
    assert.deepEqual([existsSync(join(dir, "mods/a/main.js")), existsSync(join(dir, "mods/b/main.js"))], [false, false], "nothing written");
    writeFileSync(join(dir, "src/b/main.js"), "export default class B {}\n");
    const missing = script("--check");
    assert.deepEqual([missing.status, missing.stderr], [1, "build.mjs: mods/a/main.js is missing; run node build.mjs\nbuild.mjs: mods/b/main.js is missing; run node build.mjs\n"]);
    const built = script();
    assert.equal(built.status, 0, built.stderr);
    assert.match(readFileSync(join(dir, "mods/a/main.js"), "utf8"), /^\/\/ Built from src\/a\/ by .*\n\n\/\/ ==== src\/a\/main\.js ====\n\nexport default class A \{\}\n$/s);
    assert.deepEqual([script("--check").status, script("--check").stdout], [0, "build.mjs: mods/a/main.js, mods/b/main.js fresh\n"]);
    writeFileSync(join(dir, "src/b/main.js"), "export default class B {}\nexport const y = 1;\n");
    const stale = script("--check");
    assert.deepEqual([stale.status, stale.stderr], [1, "build.mjs: mods/b/main.js differs from a fresh build at line 7; run node build.mjs\n"]);
    assert.doesNotMatch(readFileSync(join(dir, "mods/b/main.js"), "utf8"), /const y/, "--check writes nothing");
  });
});
