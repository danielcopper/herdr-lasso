// Tests for scripts/check-private.mjs and the pre-push hook that runs it:
// which values of a settings file count as private, and that it finds them
// in a throwaway repository in the temporary folder: its files, its index,
// its commits, tags and ref names, and the e-mail addresses of its commits
// and tags. Run with `mise run test`, or from the repo root with
// `node --test tests/check-private.test.mjs`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(here, "../scripts/check-private.mjs");
const HOOK = resolve(here, "../.githooks/pre-push");
const { annotatedTags, codeOwners, findNames, foreignEmails, forms, jsonErrorAt, privateValues, queryValues, settingsNames } = await import(pathToFileURL(SCRIPT).href);

const SETTINGS = {
  start: { machine: "sample-box" },
  repoFolders: ["~/Repos", "~/work/", "~/Projects/Sample Corp", "/srv/sample-mirror/"],
  repos: { "sample-org/sample-api": { checkout: "~/src/sample-api", machine: "build-host" } },
  sources: {
    github: {
      contexts: [
        { owner: "sample-user", issues: { id: "i", hideRepos: ["sample-user/hidden-repo"] }, prs: { id: "p", hideRepos: ["sample-org/other-repo"] } },
        { owner: "Repo-Owner", prs: { id: "p2", start: { machine: "other-box" } } },
      ],
      prs: {
        sections: [
          { name: "Mine", query: "is:pr is:open author:@me" },
          { name: "Team", query: 'is:pr org:sample-team -repo:"sample-team/old-app" team-review-requested:sample-team/reviewers' },
        ],
      },
    },
    azure: { org: "https://dev.azure.com/sample-org/", contexts: [{ project: "Example Project", teams: [{ team: "Example Team", views: ["sprint"] }] }] },
  },
};

const NOREPLY = "sample-user@users.noreply.github.com";
const FOREIGN = "sample-user@noreply.sample-mail.org";
// The test runner's permission flags reach the check's process too, and with
// them node's warning about --allow-child-process.
const QUIET = "--disable-warning=SecurityWarning";
const scratch = () => mkdtempSync(join(tmpdir(), "check-private-"));

// A git repository in the temporary folder with `files` (name → text), the
// first `tracked` of them added to the index, the rest left untracked; its
// commits and tags are made as `mail` unless `as` says otherwise
// ({ author, committer }: the committer tags), and no global or system git
// config is read.
function repoWith(files, tracked = Object.keys(files).length, mail = NOREPLY) {
  const dir = scratch();
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "s", GIT_COMMITTER_NAME: "s" };
  const run = (as, args) => {
    const mails = { GIT_AUTHOR_EMAIL: as.author ?? mail, GIT_COMMITTER_EMAIL: as.committer ?? mail };
    const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", env: { ...env, ...mails } });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const git = (...args) => run({}, args);
  git.as = (as, ...args) => run(as, args);
  git("init", "-q");
  const put = (name, text) => {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  };
  for (const [name, text] of Object.entries(files)) put(name, text);
  const names = Object.keys(files).slice(0, tracked);
  if (names.length) git("add", "--", ...names);
  return { dir, git, put };
}

const cleaned = (dir, run) => {
  try {
    return run();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("check-private takes the owners, the hidden repos, the names the PR sections' searches qualify by, the Azure organisation by URL and name, the projects, the teams, the repo folders (not one of a single part below the home, such as ~/Repos), the repos and their checkouts, and the machines; the code owners in any case are left out", () => {
  assert.deepEqual(privateValues(SETTINGS, ["repo-owner"]), [
    "sample-user", "sample-user/hidden-repo", "sample-org/other-repo",
    "sample-team", "sample-team/old-app", "sample-team/reviewers",
    "https://dev.azure.com/sample-org", "sample-org",
    "Example Project", "Example Team",
    "~/Projects/Sample Corp", "Projects/Sample Corp", "/srv/sample-mirror",
    "sample-org/sample-api", "~/src/sample-api", "src/sample-api",
    "sample-box", "build-host", "other-box",
  ]);
  assert.deepEqual(privateValues({ sources: { azure: { org: "https://sample-org.visualstudio.com" } } }), ["https://sample-org.visualstudio.com", "sample-org"]);
  assert.deepEqual(privateValues({}), [], "a file without those keys names nothing");
});

test("check-private takes the values of the qualifiers that name an owner, a repo, a person or a team, quoted or negated, but not @me", () => {
  assert.deepEqual(queryValues('is:pr USER:sample-user -author:"sample-dev" reviewed-by:@me label:bug involves:sample-pal user-review-requested:sample-rev'), ["sample-user", "sample-dev", "sample-pal", "sample-rev"]);
  assert.deepEqual(queryValues("is:pr archived:false"), []);
});

test("check-private looks for a value as written, URL-encoded and with + for a space", () => {
  assert.deepEqual(forms("Example Project"), ["Example Project", "Example%20Project", "Example+Project"]);
  assert.deepEqual(forms("Projects/Sample Corp"), ["Projects/Sample Corp", "Projects/Sample%20Corp", "Projects%2FSample%20Corp", "Projects/Sample+Corp", "Projects%2FSample+Corp"]);
  assert.deepEqual(forms("sample-user"), ["sample-user"]);
});

test("check-private reads the bare user handles from .github/CODEOWNERS, not a team, an e-mail or a comment; none without it", () => {
  const { dir } = repoWith({ ".github/CODEOWNERS": "* @repo-owner\n/docs/ @sample-org/docs-team # was @sample-old\n/src/ dev@sample-mail.org @sample-user\n" });
  cleaned(dir, () => {
    assert.deepEqual(codeOwners(dir), ["repo-owner", "sample-user"]);
    assert.deepEqual(codeOwners(join(dir, ".github")), []);
  });
});

test("check-private reads the settings file as the board does: a file the board finds problems in is refused with their count, none of them printed, and so is one that names nothing; a file that is no JSON is named by line and column, nothing of it printed", () => {
  assert.deepEqual(settingsNames(JSON.stringify(SETTINGS), "f", ["repo-owner"]), { names: privateValues(SETTINGS, ["repo-owner"]) });
  const unknown = settingsNames(JSON.stringify({ ...SETTINGS, sample: 1, repos: { "sample-org/secret-api": { checkout: 3 } } }), "f", []);
  assert.deepEqual(unknown, { error: "the board finds 2 problem(s) in f; the board names them" });
  const odd = settingsNames(JSON.stringify({ owners: ["sample-user"] }), "f", []);
  assert.match(odd.error, /^the board finds \d+ problem\(s\) in f; the board names them$/, "a file of another shape");
  const own = { sources: { github: { contexts: [{ owner: "repo-owner", prs: { id: "p" } }], prs: { sections: [{ name: "Mine", query: "author:@me" }] } } } };
  assert.deepEqual(settingsNames(JSON.stringify(own), "f", ["repo-owner"]), { error: "f names nothing to look for: no owner, organisation, project, team, folder, repo or machine" });
  const broken = settingsNames('{\n  "sources": {\n    "github": sample-secret\n', "f", []);
  assert.deepEqual(broken, { error: "f:3:15: no valid JSON" });
});

test("check-private finds the first place where a text cannot go on as JSON, where node's message says one at the same place", () => {
  const nodeSays = (text) => {
    try {
      JSON.parse(text);
      return null;
    } catch (e) {
      return Number(e.message.match(/position (\d+)/)?.[1] ?? Number.NaN);
    }
  };
  for (const text of ['{"a": 1,}', '{"a": 1', "[1 2]", '{"a" 1}', '{"a":"x\ny"}', "01", "-01", '"\\q"', "{}x", '["\\u12g4"]', '["\\u123g"]', "-", "1.", "1e", "1e+", "{,}", '{"a":1 "b"}', '"abc', "[-a]"]) {
    assert.equal(jsonErrorAt(text), nodeSays(text), text);
  }
  for (const [text, at] of [['{\n  "github": sample\n', 14], ["", 0], ["  ", 2], ['"\\', 2], ["[tru]", 4], ["[1,]", 3], ["nul", 3], ["{\"a\":[1,-2.5E+3,true,false,null,\"x\\u00e9\\n\\/\"],\"b\":{}}", null], [" [ ] ", null], ["\t{\r\n}\t", null], ["0", null]]) {
    assert.equal(Number.isNaN(nodeSays(text)) || nodeSays(text) === null, true, `node says no place: ${text}`);
    assert.equal(jsonErrorAt(text), at, text);
  }
});

test("check-private finds a name in a tracked file and in one git would track, in any case and in its other forms, by file and line; not inside a longer word on either side, nor in an ignored file", () => {
  const { dir } = repoWith({
    ".gitignore": "local.txt\n",
    "a.md": "first\nthe board of Sample-User\n",
    "b.js": "const x = 'sample-users';\nconst y = 'mysample-user';\n",
    "c.txt": "see ~/Projects/Sample Corp/x\nhttps://example.com/Projects/Sample%20Corp and Projects%2fSample+Corp\n",
    "local.txt": "sample-user\n",
  }, 2);
  cleaned(dir, () => {
    const { files, hits } = findNames(dir, ["sample-user", "Projects/Sample Corp"]);
    assert.deepEqual(files, [".gitignore", "a.md", "b.js", "c.txt"]);
    assert.deepEqual(hits, ["a.md:2: sample-user", "c.txt:1: Projects/Sample Corp", "c.txt:2: Projects/Sample Corp"]);
    assert.deepEqual(findNames(dir, []).hits, [], "no names, no hits");
  });
});

test("check-private finds a name in every mod's folder, sources and tests, whatever the mod, and in lib/", () => {
  const { dir } = repoWith({
    "src/a/main.js": "// sample-user\n",
    "mods/a/main.js": "// sample-user\n",
    "tests/b/b.test.mjs": "// sample-user\n",
    "mods/b/RECIPE.md": "sample-user\n",
    "lib/shared.js": "// sample-user\n",
  });
  cleaned(dir, () => {
    assert.deepEqual(findNames(dir, ["sample-user"]).hits, [
      "lib/shared.js:1: sample-user", "mods/a/main.js:1: sample-user", "mods/b/RECIPE.md:1: sample-user", "src/a/main.js:1: sample-user", "tests/b/b.test.mjs:1: sample-user",
    ]);
  });
});

test("check-private finds a name in the index where it differs from the file, and in a commit no remote has, its files and its message, past a submodule's entry; a pushed commit is not looked at", () => {
  const { dir, git, put } = repoWith({ "a.md": "the board of sample-user\n" });
  cleaned(dir, () => {
    put("a.md", "the board\n");
    assert.deepEqual(findNames(dir, ["sample-user"]).hits, ["index: a.md:1: sample-user"], "staged, not committed");
    put("b.md", "and Sample-User\n");
    git("add", "b.md");
    git("update-index", "--add", "--cacheinfo", "160000,1234567890123456789012345678901234567890,sub");
    git("commit", "-q", "-m", "feat: add the board", "-m", "for sample-user");
    git("add", "a.md");
    git("rm", "-q", "b.md");
    git("commit", "-q", "-m", "fix: drop the name");
    const [first] = spawnSync("git", ["-C", dir, "rev-list", "--max-parents=0", "HEAD"], { encoding: "utf8" }).stdout.split("\n");
    const at = first.slice(0, 12);
    assert.deepEqual(findNames(dir, ["sample-user"]).hits, [`${at}: a.md:1: sample-user`, `${at}: b.md:1: sample-user`, `${at}: message:3: sample-user`]);
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    assert.deepEqual(findNames(dir, ["sample-user"]).hits, [], "every commit is on a remote");
  });
});

test("check-private names each commit no remote has whose author or committer e-mail is no GitHub noreply address, the two apart", () => {
  const { dir, git } = repoWith({ "a.md": "x\n" }, 1, FOREIGN);
  cleaned(dir, () => {
    git("commit", "-q", "-m", "feat: x");
    const head = git("rev-parse", "--short", "HEAD");
    assert.deepEqual(foreignEmails(dir), [
      `${head}: author e-mail ${FOREIGN} is no GitHub noreply address`,
      `${head}: committer e-mail ${FOREIGN} is no GitHub noreply address`,
    ]);
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    assert.deepEqual(foreignEmails(dir), [], "pushed already");
  });
  const kept = repoWith({ "a.md": "x\n" });
  cleaned(kept.dir, () => {
    kept.git("commit", "-q", "-m", "feat: x");
    assert.deepEqual(foreignEmails(kept.dir), []);
    kept.git.as({ author: FOREIGN }, "commit", "-q", "--allow-empty", "-m", "feat: by another author");
    const byAuthor = kept.git("rev-parse", "--short", "HEAD");
    kept.git.as({ committer: FOREIGN }, "commit", "-q", "--allow-empty", "-m", "feat: by another committer");
    const byCommitter = kept.git("rev-parse", "--short", "HEAD");
    assert.deepEqual(foreignEmails(kept.dir), [
      `${byCommitter}: committer e-mail ${FOREIGN} is no GitHub noreply address`,
      `${byAuthor}: author e-mail ${FOREIGN} is no GitHub noreply address`,
    ]);
  });
});

test("check-private names each local annotated tag whose tagger e-mail is no GitHub noreply address, pushed commit or not; a lightweight tag has none", () => {
  const { dir, git } = repoWith({ "a.md": "x\n" });
  cleaned(dir, () => {
    git("commit", "-q", "-m", "feat: x");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    git.as({ committer: FOREIGN }, "tag", "-a", "-m", "release", "v1");
    git("tag", "-a", "-m", "release", "v2");
    git.as({ committer: FOREIGN }, "tag", "v3");
    assert.deepEqual(foreignEmails(dir), [`refs/tags/v1: tagger e-mail ${FOREIGN} is no GitHub noreply address`]);
    assert.deepEqual(annotatedTags(dir).map(({ name, message }) => [name, message]), [["refs/tags/v1", "release\n"], ["refs/tags/v2", "release\n"]]);
  });
});

test("check-private follows a local tag to the tags it points to, their own tags deleted, and checks each one's tagger e-mail and message", () => {
  const { dir, git } = repoWith({ "a.md": "x\n" });
  cleaned(dir, () => {
    git("commit", "-q", "-m", "feat: x");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    git.as({ committer: FOREIGN }, "tag", "-a", "-m", "inner", "-m", "for Sample-User", "inner");
    git("tag", "-a", "-m", "middle", "middle", "inner");
    git("tag", "-a", "-m", "outer", "outer", "middle");
    const inner = git("rev-parse", "refs/tags/inner").slice(0, 12);
    const middle = git("rev-parse", "refs/tags/middle").slice(0, 12);
    git("tag", "-d", "inner", "middle");
    assert.deepEqual(annotatedTags(dir).map(({ name, message }) => [name, message]), [
      ["refs/tags/outer", "outer\n"],
      [`refs/tags/outer: ${middle}`, "middle\n"],
      [`refs/tags/outer: ${inner}`, "inner\n\nfor Sample-User\n"],
    ]);
    assert.deepEqual(foreignEmails(dir), [`refs/tags/outer: ${inner}: tagger e-mail ${FOREIGN} is no GitHub noreply address`]);
    assert.deepEqual(findNames(dir, ["sample-user"]).hits, [`refs/tags/outer: ${inner}: message:3: sample-user`]);
  });
});

test("check-private takes a tag that local tags point to once: under its own name where it has one, else under the first that points to it", () => {
  const { dir, git } = repoWith({ "a.md": "x\n" });
  cleaned(dir, () => {
    git("commit", "-q", "-m", "feat: x");
    git("tag", "-a", "-m", "kept", "kept");
    git("tag", "-a", "-m", "outer", "a-outer", "kept");
    git("tag", "-a", "-m", "outer", "b-outer", "kept");
    git("tag", "-a", "-m", "gone", "gone");
    git("tag", "-a", "-m", "outer", "c-outer", "gone");
    git("tag", "-a", "-m", "outer", "d-outer", "gone");
    const gone = git("rev-parse", "refs/tags/gone").slice(0, 12);
    git("tag", "-d", "gone");
    assert.deepEqual(annotatedTags(dir).map(({ name }) => name), [
      "refs/tags/a-outer", "refs/tags/b-outer", "refs/tags/c-outer", `refs/tags/c-outer: ${gone}`, "refs/tags/d-outer", "refs/tags/kept",
    ]);
  });
});

test("check-private finds a name in an annotated tag's message, and in the name of a local branch or tag; not in a remote's branch, nor in the stash", () => {
  const { dir, git } = repoWith({ "a.md": "x\n" });
  cleaned(dir, () => {
    git("commit", "-q", "-m", "feat: x");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    git("tag", "-a", "-m", "release", "-m", "for Sample-User", "v1");
    git("branch", "fix/sample-user-board");
    git("tag", "sample-user-1");
    git("branch", "sample-users");
    git("update-ref", "refs/remotes/origin/sample-user-old", "HEAD");
    const stash = git("commit-tree", "-p", "HEAD", "-m", "WIP for sample-user", "HEAD^{tree}");
    git("update-ref", "refs/stash", stash);
    assert.deepEqual(findNames(dir, ["sample-user"]).hits, [
      "refs/tags/v1: message:3: sample-user",
      "refs/heads/fix/sample-user-board: sample-user",
      "refs/tags/sample-user-1: sample-user",
    ]);
  });
});

test("check-private reads only regular files in the worktree: not a nested repository's folder, nor a link to a folder", () => {
  const { dir, git } = repoWith({ "a.md": "x\n" });
  cleaned(dir, () => {
    assert.equal(spawnSync("git", ["init", "-q", join(dir, "nested")], { env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } }).status, 0);
    writeFileSync(join(dir, "nested/b.md"), "sample-user\n");
    mkdirSync(join(dir, "docs"));
    writeFileSync(join(dir, "docs/c.md"), "y\n");
    // node's permission model allows no symlink call; ln is not bound by it.
    assert.equal(spawnSync("ln", ["-s", "docs", join(dir, "linked")]).status, 0);
    git("add", "linked");
    const { files, hits } = findNames(dir, ["sample-user"]);
    assert.deepEqual(files, ["a.md", "docs/c.md"]);
    assert.deepEqual(hits, []);
  });
});

test("check-private takes a tracked file that is gone, or whose folder became a file, for one not in the worktree, and finds the name in its index entry; another error reading the worktree stops it", () => {
  const { dir } = repoWith({ "a.md": "sample-user\n", "docs/c.md": "Sample-User\n", "loop/d.md": "z\n" });
  cleaned(dir, () => {
    rmSync(join(dir, "a.md"));
    rmSync(join(dir, "docs"), { recursive: true });
    writeFileSync(join(dir, "docs"), "y\n");
    const { files, hits } = findNames(dir, ["sample-user"]);
    assert.deepEqual(files, ["docs", "loop/d.md"]);
    assert.deepEqual(hits, ["index: a.md:1: sample-user", "index: docs/c.md:1: sample-user"]);
    rmSync(join(dir, "loop"), { recursive: true });
    // node's permission model allows no symlink call; ln is not bound by it.
    assert.equal(spawnSync("ln", ["-s", "loop", join(dir, "loop")]).status, 0);
    assert.throws(() => findNames(dir, ["sample-user"]), { code: "ELOOP" });
  });
});

function cli(repo, home, ...args) {
  const r = spawnSync(process.execPath, [QUIET, SCRIPT, ...args], { cwd: home, encoding: "utf8", env: { ...process.env, HOME: home, CHECK_PRIVATE_REPO: repo } });
  return [r.status, r.stdout, r.stderr];
}

test("check-private reads a file or blob git diff would call binary (a NUL byte in its first 8000 bytes) as its runs of 4 or more printable characters, ASCII or UTF-8, and finds there each form of a value of 4 or more characters, in any case and wherever it stands, by file and byte, but no form of a shorter value; a text file is read by line, every value as a whole word", () => {
  const latin = (s) => Buffer.from(s, "latin1");
  const png = Buffer.concat([
    latin("\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x10\0\0\0\x10\b\x06\0\0\0"), latin("\0\0\0\x22tEXt"), latin("Comment\0made by sample-user"), latin("\x01\x02\0"), Buffer.from("Müller"),
    latin("\0sample-users\0xsample-user\0 sbox\0"), Buffer.from(" Grün"), latin("\0for Sx and Sxy\0sbox\x89at sbox\x03\0url /a%20b/x\0by M%C3%BC here\0"), Buffer.from("by Mün here\0by M%C3%BCn here\0by SAMPLE-USER here\0"),
  ]);
  const notes = latin("a\0b\nthe board of sample-user\n");
  const edge = Buffer.concat([Buffer.alloc(7999, "x"), latin("\0\nsample-user\n")]);
  const late = Buffer.concat([Buffer.alloc(8000, "x"), latin("\0\nsample-user\n")]);
  const { dir } = repoWith({ "a.md": "the board of sample-user\nfor Sx and Sxy\n", "edge.bin": edge, "late.bin": late, "notes.md": notes, "poster.png": png });
  cleaned(dir, () => {
    const at = (bytes, text) => bytes.indexOf(Buffer.from(text));
    assert.deepEqual(findNames(dir, ["sample-user", "Müller", "sbox", "Grün", "Sx", "Sxy", "a b", "Mü", "Mün"]).hits, [
      "a.md:1: sample-user",
      "a.md:2: Sx",
      "a.md:2: Sxy",
      `edge.bin@${at(edge, "sample-user")}: sample-user`,
      "late.bin:2: sample-user",
      `notes.md@${at(notes, "the board")}: sample-user`,
      `poster.png@${at(png, "made by")}: sample-user`,
      `poster.png@${at(png, "Müller")}: Müller`,
      `poster.png@${at(png, "sample-users")}: sample-user`,
      `poster.png@${at(png, "xsample-user")}: sample-user`,
      `poster.png@${at(png, " sbox")}: sbox`,
      `poster.png@${at(png, " Grün")}: Grün`,
      `poster.png@${png.indexOf(latin("\0sbox\x89")) + 1}: sbox`,
      `poster.png@${at(png, "at sbox")}: sbox`,
      `poster.png@${at(png, "by SAMPLE-USER")}: sample-user`,
    ]);
  });
});

test("check-private reads a 3-byte UTF-8 character inside a binary's text run and a 4-byte one that starts it", () => {
  const latin = (s) => Buffer.from(s, "latin1");
  const blob = Buffer.concat([latin("\x01\0"), Buffer.from("by left→right here"), latin("\0\x02\0"), Buffer.from("😀 sample-user"), latin("\0")]);
  const { dir } = repoWith({ "blob.bin": blob });
  cleaned(dir, () => {
    assert.deepEqual(findNames(dir, ["left→right", "sample-user"]).hits, [
      `blob.bin@${blob.indexOf(Buffer.from("by left"))}: left→right`,
      `blob.bin@${blob.indexOf(Buffer.from("😀"))}: sample-user`,
    ]);
  });
});

test("check-private finds a value that ends a PNG's tEXt chunk whatever its CRC starts with, and a value in a binary blob in the index", () => {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes) => {
    let c = 0xffffffff;
    for (const x of bytes) c = table[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(Buffer.concat([Buffer.from(type), data])));
    return Buffer.concat([head, Buffer.from(type), data, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = (text) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("tEXt", Buffer.from(text, "latin1")), chunk("IEND", Buffer.alloc(0))]);
  let n = 0;
  while (!/[A-Za-z0-9]/.test(String.fromCharCode(crc(Buffer.from(`tEXtAuthor\0build ${n} by sample-user`, "latin1")) >>> 24))) n++;
  const poster = png(`Author\0build ${n} by sample-user`);
  const { dir, put } = repoWith({ "poster.png": poster });
  cleaned(dir, () => {
    const at = poster.indexOf(Buffer.from("build"));
    assert.deepEqual(findNames(dir, ["sample-user"]).hits, [`poster.png@${at}: sample-user`]);
    put("poster.png", png("Author\0build"));
    assert.deepEqual(findNames(dir, ["sample-user"]).hits, [`index: poster.png@${at}: sample-user`]);
  });
});

test("check-private finds a value that starts a GIF's or JPEG's comment right after a length byte that is an ASCII letter or digit", () => {
  const comment = (length) => `sample-user${" build".padEnd(length - "sample-user".length, "x")}`;
  const gif = Buffer.concat([Buffer.from("GIF89a\x01\0\x01\0\0\0\0\x21\xfeA", "latin1"), Buffer.from(comment(0x41)), Buffer.from([0, 0x3b])]);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xfe, 0, 0x61]), Buffer.from(comment(0x61 - 2)), Buffer.from([0xff, 0xd9, 0, 0])]);
  const { dir } = repoWith({ "poster.gif": gif, "poster.jpg": jpeg });
  cleaned(dir, () => {
    const at = (bytes) => bytes.indexOf(Buffer.from("sample-user")) - 1;
    assert.deepEqual(findNames(dir, ["sample-user"]).hits, [`poster.gif@${at(gif)}: sample-user`, `poster.jpg@${at(jpeg)}: sample-user`]);
  });
});

test("check-private's command names a value in a binary file by file and byte", () => {
  const png = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n\0\0\0\x1ftEXt", "latin1"), Buffer.from("Comment\0for Example Project\0")]);
  const home = scratch();
  const { dir } = repoWith({ "poster.png": png });
  cleaned(home, () =>
    cleaned(dir, () => {
      const settings = join(home, "settings.json");
      writeFileSync(settings, JSON.stringify(SETTINGS));
      const [status, , output] = cli(dir, home, settings);
      assert.equal(status, 1);
      assert.match(output, new RegExp(`^ {2}poster\\.png@${png.indexOf(Buffer.from("for Example"))}: Example Project$`, "m"));
    }));
});

test("check-private's command says it did not look for values under 4 characters in the binary files and blobs it read, where there are both", () => {
  const home = scratch();
  const { dir, git, put } = repoWith({ "a.md": "nothing private\n" });
  cleaned(home, () =>
    cleaned(dir, () => {
      const short = join(home, "short.json");
      const long = join(home, "long.json");
      writeFileSync(short, JSON.stringify({ ...SETTINGS, start: { machine: "box" } }));
      writeFileSync(long, JSON.stringify({ ...SETTINGS, start: { machine: "sbox" } }));
      const line = (settings) => cli(dir, home, settings)[1].split("\n").find((l) => l.includes("values of"));
      assert.match(line(short), /values of [^;]*short\.json$/);
      put("poster.png", Buffer.from("\x89PNG\r\n\x1a\n\0\0\0\rIHDR", "latin1"));
      git("add", "poster.png");
      put("poster.png", Buffer.from("\x89PNG\r\n\x1a\n\0\0\0\rIEND", "latin1"));
      put("logo.png", Buffer.from("\0\0", "latin1"));
      assert.match(line(short), /values of .*short\.json; values under 4 characters were not looked for in the 3 binary file\(s\) and blob\(s\)$/);
      assert.match(line(long), /values of [^;]*long\.json$/);
    }));
});

test("check-private's command fails where a file names a value, naming file and line, passes where only the code owner is named, refuses a settings file it was given that is not there, and without the default one checks the e-mail addresses alone", () => {
  const home = scratch();
  const { dir, put } = repoWith({ ".github/CODEOWNERS": "* @repo-owner\n", "README.md": "by repo-owner\n" });
  cleaned(home, () =>
    cleaned(dir, () => {
      const settings = join(home, "settings.json");
      writeFileSync(settings, JSON.stringify(SETTINGS));
      assert.deepEqual(cli(dir, home, settings)[0], 0, "the code owner alone");
      put("notes.md", "a\nsee Example%20Project\n");
      const [status, , output] = cli(dir, home, settings);
      assert.equal(status, 1);
      assert.match(output, /^ {2}notes\.md:2: Example Project$/m);
      const [missing, , said] = cli(dir, home, join(home, "gone.json"));
      assert.equal(missing, 1, "a file named on the command line has to be there");
      assert.match(said, /^check-private: no .*gone\.json$/m);
      assert.deepEqual(cli(dir, home), [0, `check-private: no ${join(home, ".config/herdr-app/lasso/settings.json")}, no names to look for\ncheck-private: 0 unpushed commit(s) and 0 annotated tag(s), GitHub noreply addresses only\n`, ""]);
    }));
});

test("check-private's command fails on a commit by another author's or committer's e-mail, with the settings file and without it, and passes on GitHub noreply addresses", () => {
  const home = scratch();
  const settings = join(home, ".config/herdr-app/lasso/settings.json");
  const run = (as, withFile) => {
    const { dir, git } = repoWith({ "a.md": "x\n" });
    return cleaned(dir, () => {
      git.as(as, "commit", "-q", "-m", "feat: x");
      rmSync(settings, { force: true });
      if (withFile) {
        mkdirSync(dirname(settings), { recursive: true });
        writeFileSync(settings, JSON.stringify(SETTINGS));
      }
      const [status, , said] = cli(dir, home);
      return [status, said, git("rev-parse", "--short", "HEAD")];
    });
  };
  const foreign = (head, role) => `check-private: these e-mail addresses are no GitHub noreply address:\n  ${head}: ${role} e-mail ${FOREIGN} is no GitHub noreply address\n`;
  cleaned(home, () => {
    for (const withFile of [false, true]) {
      const [byAuthor, saidA, headA] = run({ author: FOREIGN }, withFile);
      assert.deepEqual([byAuthor, saidA], [1, foreign(headA, "author")], `another author, settings file ${withFile}`);
      const [byCommitter, saidC, headC] = run({ committer: FOREIGN }, withFile);
      assert.deepEqual([byCommitter, saidC], [1, foreign(headC, "committer")], `another committer, settings file ${withFile}`);
      assert.deepEqual(run({}, withFile).slice(0, 2), [0, ""], `GitHub noreply, settings file ${withFile}`);
    }
  });
});

test("check-private's command checks the repository it lies in, wherever it is run from", () => {
  const home = scratch();
  const own = repoWith({ "a.md": "x\n" }, 1, FOREIGN);
  const other = repoWith({ "a.md": "x\n" });
  cleaned(home, () =>
    cleaned(own.dir, () =>
      cleaned(other.dir, () => {
        own.git("commit", "-q", "-m", "feat: x");
        other.git("commit", "-q", "-m", "feat: x");
        mkdirSync(join(own.dir, "scripts"));
        copyFileSync(SCRIPT, join(own.dir, "scripts/check-private.mjs"));
        cpSync(resolve(here, "../src/lasso"), join(own.dir, "src/lasso"), { recursive: true });
        cpSync(resolve(here, "../lib"), join(own.dir, "lib"), { recursive: true });
        const env = { ...process.env, HOME: home };
        delete env.CHECK_PRIVATE_REPO;
        const r = spawnSync(process.execPath, [QUIET, join(own.dir, "scripts/check-private.mjs")], { cwd: other.dir, encoding: "utf8", env });
        assert.equal(r.status, 1, r.stdout);
        assert.match(r.stderr, new RegExp(`^ {2}${own.git("rev-parse", "--short", "HEAD")}: author e-mail`, "m"));
      })));
});

test("the pre-push hook runs check-private on its own repository before every push, even with CHECK_PRIVATE_REPO set, with the settings file and without it, and refuses the push where it fails", () => {
  const home = scratch();
  const { dir } = repoWith({});
  cleaned(home, () =>
    cleaned(dir, () => {
      mkdirSync(join(dir, "scripts"));
      writeFileSync(join(dir, "scripts/check-private.mjs"), `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(join(home, "ran"))}, process.env.CHECK_PRIVATE_REPO ?? "");\nprocess.exit(Number(process.env.STUB_EXIT));\n`);
      copyFileSync(HOOK, join(dir, "pre-push"));
      chmodSync(join(dir, "pre-push"), 0o755);
      const push = (exit) => {
        rmSync(join(home, "ran"), { force: true });
        const env = { ...process.env, HOME: home, STUB_EXIT: String(exit), GIT_CONFIG_GLOBAL: "/dev/null", CHECK_PRIVATE_REPO: join(home, "elsewhere") };
        const r = spawnSync("bash", [join(dir, "pre-push"), "origin", "x"], { cwd: dir, input: "", env });
        assert.equal(existsSync(join(home, "ran")) && readFileSync(join(home, "ran"), "utf8"), "", "CHECK_PRIVATE_REPO does not send the hook's check to another repository");
        return [r.status, existsSync(join(home, "ran"))];
      };
      assert.deepEqual(push(1), [1, true], "no settings file, it fails: the push is refused");
      assert.deepEqual(push(0), [0, true], "no settings file, it passes: the push goes on");
      mkdirSync(join(home, ".config/herdr-app/lasso"), { recursive: true });
      writeFileSync(join(home, ".config/herdr-app/lasso/settings.json"), "{}");
      assert.deepEqual(push(1), [1, true], "it fails: the push is refused");
      assert.deepEqual(push(0), [0, true], "it passes: the push goes on");
    }));
});
