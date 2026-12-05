// scripts/campfire-fire.mjs, which draws campfire's working fire.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { FIRE_GIF, FRAMES, GRID_H, GRID_W, checkFire, fireFrames, fireGif, lzw } from "../scripts/campfire-fire.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "campfire-fire.mjs");
// Without NODE_OPTIONS, by which the runner hands its permission model, and its warning, to a node it starts.
const run = (script, ...args) => spawnSync("env", ["-u", "NODE_OPTIONS", process.execPath, script, ...args], { encoding: "utf8" });

test("the fire GIF in campfire's mod folder is what scripts/campfire-fire.mjs draws", () => {
  assert.deepEqual(checkFire(), []);
});

test("the fire check fails on a GIF the script would not draw, and on none", () => {
  const work = mkdtempSync(join(tmpdir(), "campfire-fire-"));
  after(() => rmSync(work, { recursive: true, force: true }));
  const other = Buffer.from(fireGif());
  other[other.length - 2] ^= 1;
  const changed = join(work, "fire.gif");
  writeFileSync(changed, other);
  assert.deepEqual(checkFire(changed), [`${changed} is not what scripts/campfire-fire.mjs draws; run node scripts/campfire-fire.mjs`]);
  const none = join(work, "none.gif");
  assert.deepEqual(checkFire(none), [`${none}: not readable (ENOENT)`]);
});

test("the fire flickers: a loop of frames of the grid's size, each with flames above its logs, no two in a row alike", () => {
  const frames = fireFrames();
  assert.equal(frames.length, FRAMES);
  for (const g of frames) {
    assert.equal(g.length, GRID_H);
    assert.ok(g.every((row) => row.length === GRID_W));
    assert.match(g.slice(0, GRID_H - 2).join(""), /[2-5]/);
  }
  frames.forEach((g, i) => assert.notDeepEqual(g, frames[(i + 1) % frames.length], `frame ${i}`));
});

// A GIF89a LZW decoder (appendix F): codes grow with the table, a clear code starts it over.
function unlzw(bytes, minSize) {
  const clear = 1 << minSize;
  const out = [];
  let bit = 0;
  let size;
  let table;
  let prev;
  const reset = () => {
    size = minSize + 1;
    table = Array.from({ length: clear + 2 }, (_, i) => [i]);
    prev = null;
  };
  const read = () => {
    let code = 0;
    for (let i = 0; i < size; i++, bit++) code |= ((bytes[bit >> 3] >> (bit & 7)) & 1) << i;
    return code;
  };
  reset();
  for (let code = read(); code !== clear + 1; code = read()) {
    if (code === clear) {
      reset();
      continue;
    }
    const entry = code < table.length ? table[code] : [...prev, prev[0]];
    out.push(...entry);
    if (prev) {
      table.push([...prev, entry[0]]);
      if (table.length === 1 << size && size < 12) size++;
    }
    prev = entry;
  }
  return out;
}

test("the fire's frames are coded as GIF89a's LZW: a decoder reads back each frame, and a run long enough to fill the table of 4096 codes, which starts over with a clear code", () => {
  const pixels = (g) => g.flatMap((row) => [...row].map((ch) => ".12345bB".indexOf(ch)));
  for (const g of fireFrames()) assert.deepEqual(unlzw(lzw(pixels(g), 3), 3), pixels(g));
  const long = [];
  for (let s = 7; long.length < 40000; s = (s * 48271) % 2147483647) long.push(s % 8);
  assert.deepEqual(unlzw(lzw(long, 3), 3), long);
});

test("run with --check, the script names the fire GIF fresh and writes nothing", () => {
  const before = readFileSync(FIRE_GIF);
  const r = run(SCRIPT, "--check");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `campfire-fire.mjs: ${FIRE_GIF} is fresh\n`);
  assert.deepEqual(readFileSync(FIRE_GIF), before);
});

test("run without --check, the script writes the fire GIF next to it; with --check it then fails on a GIF it would not draw", () => {
  const work = mkdtempSync(join(tmpdir(), "campfire-fire-"));
  after(() => rmSync(work, { recursive: true, force: true }));
  const script = join(work, "scripts", "campfire-fire.mjs");
  const gif = join(work, "mods", "campfire", "fire.gif");
  mkdirSync(dirname(script), { recursive: true });
  mkdirSync(dirname(gif), { recursive: true });
  copyFileSync(SCRIPT, script);
  const wrote = run(script);
  assert.equal(wrote.status, 0, wrote.stderr);
  assert.equal(wrote.stdout, `campfire-fire.mjs: wrote ${gif}\n`);
  assert.deepEqual(readFileSync(gif), fireGif());
  writeFileSync(gif, "GIF89a");
  const checked = run(script, "--check");
  assert.equal(checked.status, 1);
  assert.equal(checked.stderr, `campfire-fire.mjs: ${gif} is not what scripts/campfire-fire.mjs draws; run node scripts/campfire-fire.mjs\n`);
});
