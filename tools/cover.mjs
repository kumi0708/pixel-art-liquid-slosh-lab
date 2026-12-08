// note 記事用の扉絵（文字なしのアート部分）を描く。
//   node tools/cover.mjs  →  docs/img/cover-art.png（256x134 を 5 倍 = 1280x670）
// 文字は tools/cover_text.py で重ねる。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Raster, hex, mulberry32, rampPick, clamp } from '../src/raster.js';
import { buildBottle } from '../src/bottles.js';
import { PotionLiquid, DEFAULT_PARAMS } from '../src/liquid.js';
import { POTION_DEFS } from '../src/scene.js';
import { encodePNG } from './png.js';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs/img');
const W = 256, H = 134, SHELF = 112;
const WALL = ['#0b0711', '#140d1b', '#1d1425', '#281b2f', '#342339', '#422c40', '#543745', '#6c4749', '#8a5c52'].map(hex);
const WOOD = ['#170d09', '#2a170e', '#412414', '#5a331c', '#764526', '#925a30', '#ad723c', '#c88c4c'].map(hex);
const rng = mulberry32(42);
const r = new Raster(W, H);

// 光：右寄りのろうそく 2 本。左側は文字を載せるので暗めにする
const candles = [{ x: 132, y: 92 }, { x: 246, y: 88 }];
const light = (x, y) => {
  let L = 0.12;
  for (const c of candles) L += 0.95 * Math.exp(-((x - c.x) ** 2 + ((y - c.y) * 1.2) ** 2) / (2 * 48 * 48));
  return L * (0.55 + 0.45 * clamp((x - 20) / 120, 0, 1));
};

// 石壁（レンガ + Bayer ディザ）
const tone = new Map();
for (let y = 0; y < H; y++) {
  const row = Math.floor(y / 11), by = y % 11;
  for (let x = 0; x < W; x++) {
    const off = row % 2 ? 11 : 0;
    const col = Math.floor((x + off) / 22), bx = (x + off) % 22;
    const key = row * 1000 + col;
    if (!tone.has(key)) tone.set(key, 0.72 + rng() * 0.34);
    let a = by === 10 || bx === 21 ? 0.36 : tone.get(key) + (rng() - 0.5) * 0.08 + (by === 0 ? 0.13 : by === 9 ? -0.1 : 0);
    r.put(x, y, rampPick(WALL, a * light(x, y) * 1.05, x, y));
  }
}

// 棚
for (let y = SHELF; y < H; y++) for (let x = 0; x < W; x++) {
  const dy = y - SHELF;
  let a = dy === 0 ? 0.62 : dy < 3 ? 0.78 : dy === 3 ? 0.95 : dy === 8 ? 0.22 : dy > 8 ? 0.12 : 0.58 + 0.1 * Math.sin(x * 0.09 + dy * 2.1 + Math.sin(x * 0.031) * 3);
  r.put(x, y, rampPick(WOOD, a * clamp(light(x, y) * 1.35, 0.3, 1.1), x, y));
}

// ろうそく
const FL = ['#ff7a24', '#ffc248', '#fff4c4'].map(hex);
for (const c of candles) {
  const base = SHELF + 2, h = c.x > 200 ? 16 : 12;
  for (let x = c.x - 5; x <= c.x + 5; x++) { r.put(x, base - 1, hex('#c89a3a')); r.put(x, base - 2, hex('#f0cc6a')); }
  for (let y = base - 2 - h; y < base - 2; y++) for (let x = c.x - 2; x <= c.x + 2; x++) {
    r.put(x, y, hex(x === c.x - 2 ? '#fff6dc' : x === c.x + 2 ? '#b89870' : x === c.x + 1 ? '#dcc8a0' : '#f4e8c8'));
  }
  const top = base - 2 - h - 1;
  r.put(c.x, top + 1, hex('#2a1a10'));
  const fy = top - 4;
  for (let y = fy - 16; y <= fy + 16; y++) for (let x = c.x - 16; x <= c.x + 16; x++) {
    const d = Math.hypot(x + 0.5 - c.x, y + 0.5 - fy);
    if (d < 8) r.put(x, y, hex('#ffb456'), 0.14); else if (d < 16) r.put(x, y, hex('#ffb456'), 0.06);
  }
  for (const [dx, dy, l] of [[0, 0, 0], [-1, -1, 0], [0, -1, 1], [1, -1, 0], [-1, -2, 0], [0, -2, 2], [1, -2, 1], [0, -3, 2], [-1, -3, 1], [1, -3, 0], [0, -4, 1], [0, -5, 0], [0, -6, 0]]) {
    r.put(c.x + dx, top + dy, FL[l]);
  }
}

// ポーション：傾き・ふくらみを個別に与えて「揺れている瞬間」を描く
const pick = (id) => POTION_DEFS.find((d) => d.id === id);
const items = [
  { id: 'ember', x: 150, tilt: -0.35, bob: 0.0 },
  { id: 'love', x: 176, tilt: 0.55, bob: 0.0, glow: true },
  { id: 'vigor', x: 206, tilt: -0.75, bob: 0.0 },
  { id: 'mana', x: 230, tilt: 0.25, bob: 0.0 },
];
for (const it of items) {
  const d = pick(it.id);
  const b = buildBottle(d.shape, { cap: d.cap, wax: d.wax, seed: 7 });
  const lq = new PotionLiquid(b, d.colors, d.fill, { ...DEFAULT_PARAMS }, 3);
  lq.tilt = it.tilt;
  lq.bob = it.bob;
  lq.time = 1.9;
  lq.solve();
  const ox = it.x - b.anchorX, oy = SHELF + 2 - b.h + 1;
  if (it.glow) {
    const g = b.glow, gc = d.glow.map(hex);
    for (let k = 0; k < g.length; k += 3) {
      if (oy + g[k + 1] > SHELF + 1) continue;
      r.put(ox + g[k], oy + g[k + 1], gc[g[k + 2] - 1], g[k + 2] === 1 ? 0.42 : 0.32);
    }
  }
  for (let x = b.base.x0 - 1; x <= b.base.x1 + 1; x++) r.put(ox + x, SHELF + 2, hex('#07040c'), 0.5);
  r.blit(b.back, ox, oy);
  r.blit(lq.paint(false), ox, oy);
  r.blit(b.front, ox, oy);
}

// きらめき
for (const [x, y] of [[168, 70], [190, 78], [182, 62]]) {
  const c = hex('#ff9ad0');
  r.put(x - 1, y, c, 0.8); r.put(x + 1, y, c, 0.8); r.put(x, y - 1, c, 0.8); r.put(x, y + 1, c, 0.8); r.put(x, y, hex('#ffffff'));
}

const s = r.scaled(5);
fs.writeFileSync(path.join(OUT, 'cover-art.png'), encodePNG(s.w, s.h, s.data));
console.log('wrote cover-art.png', s.w, s.h);
