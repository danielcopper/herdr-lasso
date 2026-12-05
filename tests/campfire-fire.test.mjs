// scripts/campfire-fire.mjs, which draws campfire's working fire.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FRAMES, GRID_H, GRID_W, checkFire, fireFrames, fireGif } from "../scripts/campfire-fire.mjs";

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
