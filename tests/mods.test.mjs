import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// The runner's permission flags reach the scripts' node processes, and with them node's --allow-child-process warning.
const QUIET = "--disable-warning=SecurityWarning";

function scratch(copied, files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "mods-"));
  const put = (name, text) => {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  };
  for (const name of copied) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    copyFileSync(join(repo, name), join(dir, name));
  }
  for (const [name, text] of Object.entries(files)) put(name, text);
  return { dir, put };
}
const cleaned = (dir, run) => {
  try {
    return run();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
// With the runner's NODE_TEST_CONTEXT, a test run started here reports into the runner's.
const runIn = (dir, program, args, env = {}) => {
  const all = { ...process.env, ...env };
  delete all.NODE_TEST_CONTEXT;
  return spawnSync(program, args, { cwd: dir, encoding: "utf8", env: all });
};

// A changelog as release-please writes it, which deno fmt would change.
const CHANGELOG = "# Changelog\n\n## [0.1.0](https://github.com/sample-user/sample-repo/compare/empty-v0.0.1...empty-v0.1.0) (2026-01-01)\n\n\n### Features\n\n* **empty:** a thing\n";

test("a new mod builds, tests twice and lints with the repository's scripts as they are; a mod without tests, or tests without a mod, fail the tests", () => {
  const { dir, put } = scratch(["build.mjs", "scripts/test.sh", "deno.json"], {
    "src/empty/main.js": "export default class Empty {}\n",
    "mods/empty/mod.json": '{ "place": "none", "title": "Empty" }\n',
    "tests/empty/empty.test.mjs": [
      'import { test } from "node:test";',
      'import assert from "node:assert/strict";',
      'import { resolve } from "node:path";',
      'import process from "node:process";',
      'import { pathToFileURL } from "node:url";',
      'test(`empty: ${process.env.MOD_MAIN}`, async () => assert.equal((await import(pathToFileURL(resolve(process.env.MOD_MAIN)).href)).default.name, "Empty"));',
      "",
    ].join("\n"),
    "mods/empty/CHANGELOG.md": CHANGELOG,
    "mods/empty/RECIPE.md": "# Empty\n\nA mod that does nothing.\n",
  });
  cleaned(dir, () => {
    const built = runIn(dir, process.execPath, [QUIET, "build.mjs"]);
    assert.equal(built.status, 0, built.stderr);
    assert.ok(existsSync(join(dir, "mods/empty/main.js")), "mods/empty/main.js built");
    const checked = runIn(dir, process.execPath, [QUIET, "build.mjs", "--check"]);
    assert.deepEqual([checked.status, checked.stdout], [0, "build.mjs: mods/empty/main.js fresh\n"], checked.stderr);
    const tested = runIn(dir, "bash", ["scripts/test.sh", "--test-reporter=tap"], { NODE_OPTIONS: QUIET });
    assert.equal(tested.status, 0, tested.stdout + tested.stderr);
    assert.match(tested.stdout, /^test: empty against mods\/empty\/main\.js$/m);
    assert.match(tested.stdout, /^test: empty against src\/empty\/main\.js$/m);
    assert.deepEqual(tested.stdout.match(/^ok \d+ - empty: .*$/gm), ["ok 1 - empty: mods/empty/main.js", "ok 1 - empty: src/empty/main.js"], tested.stdout);
    const linted = runIn(dir, "deno", ["fmt", "--check"]);
    assert.equal(linted.status, 0, linted.stdout + linted.stderr);
    put("tests/orphan/orphan.test.mjs", "\n");
    const orphaned = runIn(dir, "bash", ["scripts/test.sh"], { NODE_OPTIONS: QUIET });
    assert.deepEqual([orphaned.status, orphaned.stderr], [1, "test: tests/orphan/ has no mods/orphan/, so no run would test it\n"]);
    rmSync(join(dir, "tests/orphan"), { recursive: true });
    rmSync(join(dir, "tests/empty"), { recursive: true });
    const untested = runIn(dir, "bash", ["scripts/test.sh"], { NODE_OPTIONS: QUIET });
    assert.deepEqual([untested.status, untested.stderr], [1, "test: mods/empty has no tests/empty/*.test.mjs\n"]);
  });
});

test("the pre-commit hook formats a mod's staged Markdown and leaves its changelog as release-please wrote it", () => {
  const home = mkdtempSync(join(tmpdir(), "mods-home-"));
  const { dir } = scratch([".githooks/pre-commit", "deno.json"], { "mods/empty/CHANGELOG.md": CHANGELOG, "mods/empty/notes.md": "* one\n" });
  cleaned(home, () =>
    cleaned(dir, () => {
      const env = { HOME: home, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "s", GIT_AUTHOR_EMAIL: "s@users.noreply.github.com", GIT_COMMITTER_NAME: "s", GIT_COMMITTER_EMAIL: "s@users.noreply.github.com" };
      const git = (...args) => {
        const r = runIn(dir, "git", args, env);
        assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stdout}${r.stderr}`);
        return r.stdout;
      };
      chmodSync(join(dir, ".githooks/pre-commit"), 0o755);
      git("init", "-q");
      git("config", "core.hooksPath", ".githooks");
      git("add", "--", "deno.json", "mods");
      git("commit", "-q", "-m", "docs: x");
      assert.equal(git("show", "HEAD:mods/empty/notes.md"), "- one\n", "formatted");
      assert.equal(git("show", "HEAD:mods/empty/CHANGELOG.md"), CHANGELOG, "left alone");
    }));
});

test("every mod folder carries the RECIPE.md and the preview.png herdr's sharing convention asks for", () => {
  const mods = readdirSync(join(repo, "mods"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  assert.ok(mods.includes("lasso"));
  const missing = mods.flatMap((mod) =>
    ["RECIPE.md", "preview.png"].filter((name) => !statSync(join(repo, "mods", mod, name), { throwIfNoEntry: false })?.isFile()).map((name) => `mods/${mod} has no ${name}`)
  );
  assert.deepEqual(missing, []);
});

test("each mod has a release of its own: its version and changelog in its folder, its name in the tag", () => {
  const config = JSON.parse(readFileSync(join(repo, "release-please-config.json"), "utf8"));
  const mods = readdirSync(join(repo, "mods")).sort();
  assert.ok(mods.includes("lasso"));
  assert.deepEqual(Object.keys(config.packages).sort(), mods.map((m) => `mods/${m}`));
  for (const mod of mods) {
    const own = { ...config, ...config.packages[`mods/${mod}`] };
    assert.deepEqual([own["release-type"], own.component, own["include-component-in-tag"], own["changelog-path"]], ["simple", mod, true, "CHANGELOG.md"], mod);
  }
});

test("a mod's release archive holds its mod folder as the tag has it, under the mod's name, and is named after the tag, with its checksum", () => {
  const { dir, put } = scratch(["scripts/pack.sh"], {
    "mods/empty/main.js": "export default class Empty {}\n",
    "mods/empty/mod.json": "{}\n",
    "mods/empty/CHANGELOG.md": CHANGELOG,
    "src/empty/main.js": "export default class Empty {}\n",
    "tests/empty/empty.test.mjs": "\n",
    "mods/other/main.js": "export default class Other {}\n",
  });
  const out = mkdtempSync(join(tmpdir(), "mods-out-"));
  cleaned(out, () =>
    cleaned(dir, () => {
      const env = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "s", GIT_AUTHOR_EMAIL: "s@users.noreply.github.com", GIT_COMMITTER_NAME: "s", GIT_COMMITTER_EMAIL: "s@users.noreply.github.com" };
      const git = (...args) => assert.equal(runIn(dir, "git", args, env).status, 0, `git ${args.join(" ")}`);
      git("init", "-q");
      git("add", "--", "mods", "src", "tests");
      git("commit", "-q", "-m", "feat: x");
      git("tag", "-a", "-m", "empty v0.1.0", "empty-v0.1.0");
      put("mods/empty/main.js", "changed after the tag\n");
      put("mods/empty/jsconfig.json", "{}\n");
      const packed = runIn(dir, "bash", ["scripts/pack.sh", "empty-v0.1.0", out], env);
      assert.equal(packed.status, 0, packed.stderr);
      assert.deepEqual(readdirSync(out).sort(), ["herdr-mods-empty-v0.1.0.tar.gz", "herdr-mods-empty-v0.1.0.tar.gz.sha256"]);
      const archive = join(out, "herdr-mods-empty-v0.1.0.tar.gz");
      const listed = runIn(out, "tar", ["-tzf", archive]);
      assert.deepEqual(listed.stdout.split("\n").filter(Boolean).sort(), ["empty/", "empty/CHANGELOG.md", "empty/main.js", "empty/mod.json"]);
      assert.equal(runIn(out, "tar", ["-xzOf", archive, "empty/main.js"]).stdout, "export default class Empty {}\n", "as the tag has it");
      const sum = createHash("sha256").update(readFileSync(archive)).digest("hex");
      assert.equal(readFileSync(`${archive}.sha256`, "utf8"), `${sum}  herdr-mods-empty-v0.1.0.tar.gz\n`);
      const bad = runIn(dir, "bash", ["scripts/pack.sh", "v0.1.0", out], env);
      assert.deepEqual([bad.status, bad.stderr], [1, "pack: v0.1.0 is no <mod>-v<version> tag\n"]);
    }));
});
