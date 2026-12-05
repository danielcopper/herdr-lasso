// Draws campfire's working fire, mods/campfire/fire.gif: a small campfire
// that flickers, the heat of a fire simulation on a grid of GRID_W x GRID_H
// points over two rows of logs, each point SCALE pixels square in the GIF;
// the chat draws a point at 2 px. It loops FRAMES frames of FRAME_MS each.
//
// Usage: node scripts/campfire-fire.mjs [--check]
//   --check writes nothing and fails where fire.gif is not what this script
//   draws.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export const FIRE_GIF = join(dirname(fileURLToPath(import.meta.url)), "..", "mods", "campfire", "fire.gif");
export const GRID_W = 14;
export const GRID_H = 12;
export const SCALE = 4;
export const FRAMES = 24;
export const FRAME_MS = 140;
const FIRE_X = 2;
const FIRE_W = 10;
const HEAT_ROWS = GRID_H - 2;
const INTENSITY = 0.5;
const WARM_UP = 20;
const SEED = 11;
const COLORS = { 1: "#7a2a26", 2: "#c4513f", 3: "#e88a5c", 4: "#f4c282", 5: "#fff1c9", b: "#7d523a", B: "#4e3324" };

function random(seed) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const heatPoint = (h) => (h < 0.12 ? "." : h < 0.26 ? "1" : h < 0.42 ? "2" : h < 0.6 ? "3" : h < 0.8 ? "4" : "5");

// Each step lights the bottom row across a width that grows with the
// intensity, and lets each row above take the heat of a point below it, a
// little to the side, cooled by a random amount.
function stepHeat(heat, r) {
  const centre = (FIRE_W - 1) / 2;
  const spread = 0.35 + 0.65 * INTENSITY;
  const bottom = heat[HEAT_ROWS - 1];
  for (let x = 0; x < FIRE_W; x++) {
    const near = Math.sqrt(Math.max(0, 1 - Math.abs(x - centre) / ((FIRE_W / 2) * spread)));
    bottom[x] = Math.min(1, INTENSITY * near * (0.8 + 0.3 * r()));
  }
  for (let y = 0; y < HEAT_ROWS - 1; y++) {
    for (let x = 0; x < FIRE_W; x++) {
      const from = Math.min(FIRE_W - 1, Math.max(0, x + Math.floor(r() * 3) - 1));
      heat[y][x] = Math.max(0, heat[y + 1][from] - (0.035 + r() * 0.1) * (1.15 - INTENSITY * 0.25));
    }
  }
}

function logs(x) {
  const top = x === 0 || x === FIRE_W - 1 ? "B" : x === FIRE_W / 2 || x === FIRE_W / 2 - 1 ? "." : "b";
  const under = x === 0 || x === FIRE_W - 1 ? "." : x === 1 || x === FIRE_W - 2 ? "B" : "b";
  return [top, under];
}

function grid(heat) {
  const g = Array.from({ length: GRID_H }, () => Array(GRID_W).fill("."));
  for (let y = 0; y < HEAT_ROWS; y++) for (let x = 0; x < FIRE_W; x++) g[y][FIRE_X + x] = heatPoint(heat[y][x]);
  for (let x = 0; x < FIRE_W; x++) [g[HEAT_ROWS][FIRE_X + x], g[HEAT_ROWS + 1][FIRE_X + x]] = logs(x);
  return g.map((row) => row.join(""));
}

export function fireFrames() {
  const r = random(SEED);
  const heat = Array.from({ length: HEAT_ROWS }, () => Array(FIRE_W).fill(0));
  for (let i = 0; i < WARM_UP; i++) stepHeat(heat, r);
  return Array.from({ length: FRAMES }, () => (stepHeat(heat, r), grid(heat)));
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const word = (n) => [n & 0xff, n >> 8];

// LZW as GIF89a (appendix F) codes it, the code size growing as the table
// does and starting over with a clear code at 4096 entries.
function lzw(indices, minSize) {
  const clear = 1 << minSize;
  const end = clear + 1;
  const out = [];
  let size = minSize + 1;
  let next = end + 1;
  let table = new Map();
  let buffer = 0;
  let bits = 0;
  const emit = (code) => {
    buffer |= code << bits;
    bits += size;
    while (bits >= 8) {
      out.push(buffer & 0xff);
      buffer >>>= 8;
      bits -= 8;
    }
  };
  emit(clear);
  let prefix = indices[0];
  for (const k of indices.slice(1)) {
    const key = prefix * 256 + k;
    if (table.has(key)) {
      prefix = table.get(key);
      continue;
    }
    emit(prefix);
    if (next === 4096) {
      emit(clear);
      table = new Map();
      size = minSize + 1;
      next = end + 1;
    } else {
      if (next >= 1 << size) size++;
      table.set(key, next++);
    }
    prefix = k;
  }
  emit(prefix);
  emit(end);
  if (bits > 0) out.push(buffer & 0xff);
  return out;
}

function subBlocks(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 255) {
    const piece = bytes.slice(i, i + 255);
    out.push(piece.length, ...piece);
  }
  out.push(0);
  return out;
}

export function fireGif(frames = fireFrames()) {
  const used = Object.keys(COLORS).filter((ch) => frames.some((g) => g.some((row) => row.includes(ch))));
  const index = Object.fromEntries(used.map((ch, i) => [ch, i + 1]));
  const tableBits = Math.max(1, Math.ceil(Math.log2(used.length + 1)));
  const palette = Array.from({ length: 1 << tableBits }, (_, i) => (i === 0 || !used[i - 1] ? [0, 0, 0] : rgb(COLORS[used[i - 1]]))).flat();
  const width = GRID_W * SCALE;
  const height = GRID_H * SCALE;
  const minSize = Math.max(2, tableBits);
  const bytes = [
    ..."GIF89a".split("").map((c) => c.charCodeAt(0)),
    ...word(width), ...word(height), 0x80 | 0x70 | (tableBits - 1), 0, 0, ...palette,
    0x21, 0xff, 11, ..."NETSCAPE2.0".split("").map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0,
  ];
  for (const g of frames) {
    const pixels = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) pixels.push(index[g[Math.floor(y / SCALE)][Math.floor(x / SCALE)]] ?? 0);
    }
    // Disposal 2 with index 0 transparent: each frame starts from a clear cell.
    bytes.push(0x21, 0xf9, 4, (2 << 2) | 1, ...word(FRAME_MS / 10), 0, 0);
    bytes.push(0x2c, 0, 0, 0, 0, ...word(width), ...word(height), 0);
    bytes.push(minSize, ...subBlocks(lzw(pixels, minSize)));
  }
  bytes.push(0x3b);
  return Buffer.from(bytes);
}

export function checkFire(path = FIRE_GIF) {
  let shipped;
  try {
    shipped = readFileSync(path);
  } catch (e) {
    return [`${path}: not readable (${e.code ?? e.message})`];
  }
  return shipped.equals(fireGif()) ? [] : [`${path} is not what scripts/campfire-fire.mjs draws; run node scripts/campfire-fire.mjs`];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) {
    const problems = checkFire();
    for (const p of problems) console.error(`campfire-fire.mjs: ${p}`);
    if (problems.length) process.exit(1);
    console.log(`campfire-fire.mjs: ${FIRE_GIF} is fresh`);
  } else {
    writeFileSync(FIRE_GIF, fireGif());
    console.log(`campfire-fire.mjs: wrote ${FIRE_GIF}`);
  }
}
