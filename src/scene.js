// The apothecary shelf scene. DOM-free: update() at a fixed tick, render() into a Raster.
import { Raster, hex, mulberry32, rampPick, clamp } from './raster.js';
import { buildBottle } from './bottles.js';
import { PotionLiquid, DEFAULT_PARAMS } from './liquid.js';
import { testPathOffset, TEST_DURATION } from './testpath.js';

export const W = 384;
export const H = 216;
export const TICK = 1 / 60;

const WALL = ['#0b0711', '#140d1b', '#1d1425', '#281b2f', '#342339', '#422c40', '#543745', '#6c4749', '#8a5c52'].map(hex);
const WOOD = ['#170d09', '#2a170e', '#412414', '#5a331c', '#764526', '#925a30', '#ad723c', '#c88c4c'].map(hex);
const SKY = ['#070b22', '#0c1432', '#121d44', '#1a2a56', '#243868'].map(hex);
const IRON = ['#16121c', '#2a2432', '#433b4e', '#625a70'].map(hex);
const STONE = ['#2a2030', '#3a2c3e', '#4c3a4c', '#5e4a5a', '#76606c'].map(hex);
const GLASS_OUTLINE = hex('#1b1325');

export const POTION_DEFS = [
  { id: 'vigor', name: { ja: '活力のエリクサー', en: 'Elixir of Vigor' }, shape: 'round', cap: 'cork', shelf: 0, x: 88, fill: 0.6,
    colors: ['#c8283c', '#7c1434', '#ee5a5a', '#ffa08c', '#4a1028', '#ffd0c0'] },
  { id: 'mana', name: { ja: 'マナの小瓶', en: 'Mana Vial' }, shape: 'vial', cap: 'wax', wax: ['#7ab0ff', '#3a64c8', '#1e327a'], shelf: 0, x: 134, fill: 0.72,
    colors: ['#2c5ce0', '#18288c', '#4c90f4', '#a0d8ff', '#141c58', '#e0f6ff'] },
  { id: 'love', name: { ja: '恋の妙薬', en: 'Heart Philter' }, shape: 'heart', cap: 'wax', wax: ['#ffb0d8', '#d04890', '#7a1a52'], shelf: 0, x: 180, fill: 0.55, magic: true,
    glow: ['#ff6ab8', '#7a2a64'], colors: ['#e0409c', '#8c1a64', '#f878c0', '#ffc0e4', '#501040', '#fff0fa'] },
  { id: 'venom', name: { ja: '沼毒の薬瓶', en: 'Bog Venom' }, shape: 'square', cap: 'metal', shelf: 0, x: 230, fill: 0.65,
    colors: ['#48aa38', '#22602a', '#7cd24a', '#cef276', '#163a22', '#eaffb0'] },
  { id: 'ember', name: { ja: '熾火のひょうたん', en: 'Ember Gourd' }, shape: 'gourd', cap: 'cork', shelf: 1, x: 58, fill: 0.6,
    colors: ['#ec7a1c', '#9a3a10', '#ffa640', '#ffe08a', '#5a2210', '#fff4c8'] },
  { id: 'astral', name: { ja: '星詠みの結晶瓶', en: 'Astral Crystal' }, shape: 'crystal', cap: 'wax', wax: ['#e2b8ff', '#9a52d8', '#4a1e7a'], shelf: 1, x: 110, fill: 0.5, magic: true,
    glow: ['#b878ff', '#4a2a8a'], colors: ['#8c3ccc', '#4a1a7c', '#b468ec', '#e8b4ff', '#2e1052', '#f8e4ff'] },
  { id: 'tide', name: { ja: '潮騒のフラスコ', en: 'Tidal Flask' }, shape: 'erlen', cap: 'cork', shelf: 1, x: 164, fill: 0.62,
    colors: ['#1eb0a0', '#0e6466', '#4ad8c0', '#b0fff0', '#0a3a40', '#e8fffa'] },
  { id: 'gold', name: { ja: '黄金の蜜酒', en: 'Golden Mead' }, shape: 'jug', cap: 'cork', shelf: 1, x: 220, fill: 0.58,
    colors: ['#e8b020', '#9a6010', '#ffd448', '#fff4a8', '#5a3410', '#fffbe8'] },
];

const SHELVES = [
  { y: 104, x0: 18, x1: 366 },
  { y: 190, x0: 18, x1: 366 },
];

export class Scene {
  constructor({ seed = 7, params } = {}) {
    this.rng = mulberry32(seed);
    this.params = params || { ...DEFAULT_PARAMS };
    this.time = 0;
    this.frame = new Raster(W, H);
    this.debugBands = false;
    this.debugLine = false;
    this.shelves = SHELVES;
    this.candles = [
      { x: 40, base: SHELVES[0].y + 2, h: 15 },
      { x: 268, base: SHELVES[0].y + 2, h: 11 },
      { x: 283, base: SHELVES[1].y + 2 - 15, h: 13 },
    ];
    this.props = []; // occupied x-intervals per shelf
    this.light = new Float32Array(W * H);
    this.bg = this.buildBackground();
    this.potions = POTION_DEFS.map((d, i) => {
      const bottle = buildBottle(d.shape, { cap: d.cap, wax: d.wax, seed: 100 + i });
      const liquid = new PotionLiquid(bottle, d.colors, d.fill, this.params, 1000 + i * 17);
      const y = SHELVES[d.shelf].y + 2;
      return {
        def: d, bottle, liquid,
        x: d.x, y, restX: d.x, restY: y, shelf: d.shelf,
        state: 'rest', vy: 0, tx: 0, ty: 0, tween: 0, fromY: 0,
        glowLevel: d.magic ? 2 : 0, glowTimer: 0, hop: 0,
        glow: d.glow ? d.glow.map(hex) : null,
      };
    });
    this.selected = this.potions[0];
    this.held = null;
    this.dust = Array.from({ length: 28 }, () => ({
      x: this.rng() * W, y: this.rng() * H, ph: this.rng() * 6.28, vy: (this.rng() - 0.5) * 2.4,
    }));
    this.sparkles = [];
    this.flame = this.candles.map(() => 0);
  }

  // ------------------------------------------------------------------ background
  lightAt(x, y) {
    let L = 0.14;
    for (const c of this.candles) {
      const fy = c.base - c.h - 3;
      const d2 = (x - c.x) ** 2 + ((y - fy) * 1.15) ** 2;
      L += 0.95 * Math.exp(-d2 / (2 * 52 * 52));
    }
    const wd = (x - 192) ** 2 + (y - 30) ** 2;
    L += 0.32 * Math.exp(-wd / (2 * 46 * 46));
    const vx = (x - W / 2) / (W / 2), vy = (y - H / 2) / (H / 2);
    L *= 1 - 0.32 * (vx * vx + vy * vy);
    return L;
  }

  buildBackground() {
    const r = new Raster(W, H);
    const rng = mulberry32(99);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) this.light[y * W + x] = this.lightAt(x, y);
    const L = (x, y) => this.light[clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)];
    // props get stepped lighting (7 levels) so they keep a limited palette feel
    const lit = (c, x, y, k = 1.25) => {
      const f = Math.round(clamp(L(x, y) * k, 0.28, 1.05) * 7) / 7;
      return [c[0] * f, c[1] * f, c[2] * f];
    };

    // --- stone bricks: per-brick tone, bevel, mortar, cracks; lit + ordered-dithered into a ramp
    const BH = 11, BW = 22;
    const brickTone = new Map();
    for (let y = 0; y < H; y++) {
      const row = Math.floor(y / BH), by = y % BH;
      for (let x = 0; x < W; x++) {
        const off = row % 2 ? BW / 2 : 0;
        const col = Math.floor((x + off) / BW), bx = (x + off) % BW;
        const key = row * 1000 + col;
        if (!brickTone.has(key)) brickTone.set(key, { t: 0.72 + rng() * 0.34, crack: rng() < 0.12 ? Math.floor(rng() * 14) + 4 : -1 });
        const b = brickTone.get(key);
        let a;
        if (by === BH - 1 || bx === BW - 1) a = 0.36;
        else {
          a = b.t + (rng() - 0.5) * 0.08;
          if (by === 0) a += 0.13;
          else if (by === BH - 2) a -= 0.1;
          if (bx === 0) a += 0.06;
          if (b.crack >= 0 && (bx === b.crack + by || bx === b.crack + by + 1) && by > 2 && by < 8) a = 0.42;
        }
        r.put(x, y, rampPick(WALL, a * L(x, y) * 1.05, x, y));
      }
    }

    // --- arched window: night sky, stars, moon
    const wcx = 192, wTop = 10, wr = 22, wBot = 52;
    const inWin = (x, y, rr) =>
      y + 0.5 >= wTop + wr ? Math.abs(x + 0.5 - wcx) < rr : (x + 0.5 - wcx) ** 2 + (y + 0.5 - (wTop + wr)) ** 2 < rr * rr;
    for (let y = 0; y < wBot + 4; y++) {
      for (let x = wcx - wr - 4; x < wcx + wr + 4; x++) {
        const outer = inWin(x, y, wr + 3) && y < wBot + 1;
        const inner = inWin(x, y, wr) && y < wBot - 2;
        if (inner) {
          const t = 1 - (y - wTop) / (wBot - wTop);
          r.put(x, y, rampPick(SKY, 0.25 + t * 0.7, x, y));
        } else if (outer) {
          const shade = x < wcx ? 0.62 : 0.48;
          r.put(x, y, rampPick(STONE, shade * L(x, y) * 1.4 + (rng() - 0.5) * 0.08, x, y));
        }
      }
    }
    for (let i = 0; i < 26; i++) {
      const x = wcx - wr + 2 + Math.floor(rng() * (wr * 2 - 4)), y = wTop + 2 + Math.floor(rng() * 34);
      if (inWin(x, y, wr - 1) && y < wBot - 3) r.put(x, y, hex(rng() < 0.3 ? '#ffffff' : '#8ea4d8'));
    }
    const mx = 203, my = 22;
    for (let y = my - 7; y <= my + 7; y++) for (let x = mx - 7; x <= mx + 7; x++) {
      const d = (x + 0.5 - mx) ** 2 + (y + 0.5 - my) ** 2;
      if (d < 5.3 * 5.3) {
        const shadow = (x + 0.5 - mx + 2.2) ** 2 + (y + 0.5 - my + 1.4) ** 2 > 5.3 * 5.3;
        r.put(x, y, hex(shadow ? '#b8b090' : '#f4eed0'));
      } else if (d < 7.5 * 7.5 && inWin(x, y, wr) && y < wBot - 2) r.put(x, y, hex('#3a4c80'), 0.35);
    }
    r.put(mx + 1, my - 1, hex('#d8d0a8'));
    r.put(mx - 2, my + 2, hex('#d8d0a8'));
    r.put(mx - 1, my + 2, hex('#d8d0a8'));
    for (let y = wTop; y < wBot - 2; y++) if (inWin(wcx - 1, y, wr)) { r.put(wcx - 1, y, IRON[0]); r.put(wcx, y, IRON[2]); }
    for (let x = wcx - wr; x < wcx + wr; x++) if (inWin(x, 33, wr)) { r.put(x, 33, IRON[0]); r.put(x, 34, IRON[2]); }
    for (let x = wcx - wr - 5; x < wcx + wr + 5; x++) {
      r.put(x, wBot - 1, STONE[4]); r.put(x, wBot, STONE[3]); r.put(x, wBot + 1, STONE[1]); r.put(x, wBot + 2, STONE[0], 0.6);
    }

    // --- ceiling beam
    for (let y = 0; y < 7; y++) for (let x = 0; x < W; x++) {
      let a = y === 6 ? 0.18 : y === 5 ? 0.35 : 0.55 + 0.12 * Math.sin(x * 0.21 + y * 1.7) + (rng() - 0.5) * 0.12;
      if (y === 0) a = 0.7;
      r.put(x, y, rampPick(WOOD, a * clamp(L(x, y) * 1.6, 0.4, 1), x, y));
    }

    // --- cobweb (top-left)
    const web = hex('#c8c0d8');
    for (let k = 0; k < 6; k++) {
      const ang = (k / 5) * (Math.PI / 2);
      for (let t = 0; t < 26; t++) r.put(Math.round(Math.cos(ang) * t), 7 + Math.round(Math.sin(ang) * t), web, 0.28);
    }
    for (const rad of [8, 15, 22]) for (let a = 0; a <= 90; a += 2) {
      const an = (a / 180) * Math.PI;
      r.put(Math.round(Math.cos(an) * rad), 7 + Math.round(Math.sin(an) * rad * 0.95), web, 0.22);
    }

    // --- ivy hanging from the beam (top-right)
    const LEAF = ['#1f3d1e', '#2f5e2a', '#4a8a38', '#72b84e'].map(hex);
    for (let v = 0; v < 7; v++) {
      let x = 296 + v * 12 + Math.floor(rng() * 6), y = 7;
      const len = 14 + Math.floor(rng() * 34);
      for (let s = 0; s < len; s++) {
        r.put(x, y, LEAF[0]);
        if (s % 3 === 1) {
          const side = s % 6 === 1 ? -1 : 1;
          r.put(x + side, y, LEAF[2]); r.put(x + side * 2, y, LEAF[1]); r.put(x + side, y - 1, LEAF[3]);
          r.put(x + side * 2, y + 1, LEAF[1]); r.put(x + side, y + 1, LEAF[2]);
        }
        y++;
        if (rng() < 0.3) x += rng() < 0.5 ? -1 : 1;
      }
      r.put(x, y, LEAF[2]); r.put(x, y + 1, LEAF[1]);
    }

    // --- shelves: top face, lit front edge, grain, dark underside, iron brackets
    for (const s of SHELVES) {
      for (let y = s.y; y < s.y + 9; y++) {
        for (let x = s.x0; x < s.x1; x++) {
          const dy = y - s.y;
          let a;
          if (dy === 0) a = 0.62;
          else if (dy < 3) a = 0.78 + (rng() - 0.5) * 0.06;
          else if (dy === 3) a = 0.95;
          else if (dy === 8) a = 0.22;
          else a = 0.58 + 0.1 * Math.sin(x * 0.09 + dy * 2.1 + Math.sin(x * 0.031) * 3) + (rng() - 0.5) * 0.07;
          if (x === s.x0 || x === s.x1 - 1) a *= 0.6;
          r.put(x, y, rampPick(WOOD, a * clamp(L(x, y) * 1.35, 0.3, 1.1), x, y));
        }
      }
      for (let k = 0; k < 4; k++) {
        const kx = s.x0 + 30 + Math.floor(rng() * (s.x1 - s.x0 - 60));
        r.put(kx, s.y + 5, WOOD[1]); r.put(kx + 1, s.y + 5, WOOD[2]); r.put(kx, s.y + 6, WOOD[2]);
      }
      for (const bx of [s.x0 + 18, s.x1 - 21]) {
        for (let y = s.y + 9; y < s.y + 21 && y < H; y++) {
          r.put(bx, y, IRON[2]); r.put(bx + 1, y, IRON[1]); r.put(bx + 2, y, IRON[0]);
        }
        for (let t = 0; t < 10; t++) {
          const y = s.y + 9 + t;
          if (y >= H) break;
          r.put(bx + 3 + (9 - t), y, IRON[1]);
          r.put(bx + 3 + (9 - t), y + 1, IRON[0]);
        }
        for (let x = bx; x < bx + 13; x++) r.put(x, s.y + 9, IRON[3]);
        r.put(bx + 1, s.y + 11, IRON[3]);
      }
      for (let y = s.y + 9; y < s.y + 14 && y < H; y++) for (let x = s.x0 + 2; x < s.x1 - 2; x++) {
        r.put(x, y, hex('#06030a'), 0.42 - (y - s.y - 9) * 0.08);
      }
    }

    // --- standing books (top shelf, right)
    const BOOK = ['#7a2638', '#2a4a86', '#3a6e3a', '#6a4a92', '#8e6a2a', '#5a2a2a', '#2a6a6e'].map(hex);
    let bx = 290;
    const top = SHELVES[0].y + 2;
    while (bx < 356) {
      const bw = 5 + Math.floor(rng() * 4), bh = 18 + Math.floor(rng() * 11);
      const c = BOOK[Math.floor(rng() * BOOK.length)];
      for (let y = top - bh; y < top; y++) for (let x = bx; x < bx + bw; x++) {
        let col = c;
        const fy = (y - (top - bh)) / bh;
        if (x === bx + bw - 1) col = c.map((v) => v * 0.45);
        else if (x === bx) col = c.map((v) => Math.min(255, v * 1.35));
        if (y === top - bh) col = hex('#e8dcc0');
        if (Math.abs(fy - 0.18) < 0.03 || Math.abs(fy - 0.82) < 0.03) col = x === bx + bw - 1 ? hex('#8a6a28') : hex('#e0b84a');
        if (fy > 0.4 && fy < 0.58 && x > bx && x < bx + bw - 2) col = hex('#d8c8a0');
        r.put(x, y, lit(col, x, y));
      }
      bx += bw;
    }
    this.props.push({ shelf: 0, x0: 288, x1: 358 });

    // --- horizontal book stack (bottom shelf)
    const stack = [[262, 46, BOOK[1]], [265, 41, BOOK[0]], [268, 34, BOOK[4]]];
    let sy = SHELVES[1].y + 2;
    for (const [x0, bw, c] of stack) {
      for (let y = sy - 5; y < sy; y++) for (let x = x0; x < x0 + bw; x++) {
        let col = c;
        const dy = y - (sy - 5);
        if (x > x0 + bw - 5 && dy > 0 && dy < 4) col = dy % 2 ? hex('#e8dcc0') : hex('#c8b898');
        else if (dy === 0) col = c.map((v) => Math.min(255, v * 1.35));
        else if (dy === 4) col = c.map((v) => v * 0.5);
        if (x === x0 + 6 || x === x0 + 9) col = dy === 0 ? hex('#f0d060') : hex('#c8a040');
        r.put(x, y, lit(col, x, y));
      }
      sy -= 5;
    }
    this.props.push({ shelf: 1, x0: 258, x1: 310 });

    // --- crystal ball on a brass stand (bottom shelf)
    const cbx = 338, cby = 170, cr = 9.6;
    const ORB = ['#140c32', '#22186a', '#3a2ca0', '#5a4ad0', '#8a7cf0', '#c8c0ff'].map(hex);
    for (let y = SHELVES[1].y - 8; y < SHELVES[1].y + 2; y++) {
      const t = (y - (SHELVES[1].y - 8)) / 10;
      const half = 4 + t * 5;
      for (let x = Math.round(cbx - half); x <= Math.round(cbx + half); x++) {
        const edge = x <= cbx - half + 1 ? 0 : x >= cbx + half - 1 ? 2 : 1;
        r.put(x, y, lit(hex(['#f0cc6a', '#c89a3a', '#7a5a1e'][y === SHELVES[1].y - 8 ? 0 : edge]), x, y));
      }
    }
    for (let y = Math.floor(cby - cr - 1); y <= cby + cr + 1; y++) for (let x = Math.floor(cbx - cr - 1); x <= cbx + cr + 1; x++) {
      const dx = x + 0.5 - cbx, dy = y + 0.5 - cby, d = Math.sqrt(dx * dx + dy * dy);
      if (d < cr) {
        const n = (-dx * 0.5 - dy * 0.7) / cr;
        const swirl = 0.12 * Math.sin(Math.atan2(dy, dx) * 3 + d * 0.8);
        r.put(x, y, rampPick(ORB, 0.42 + n * 0.45 + swirl, x, y));
      } else if (d < cr + 1.1) r.put(x, y, GLASS_OUTLINE);
    }
    r.put(cbx - 4, cby - 5, hex('#ffffff')); r.put(cbx - 3, cby - 5, hex('#ffffff')); r.put(cbx - 4, cby - 4, hex('#e8e4ff'));
    r.put(cbx + 4, cby + 3, hex('#c8c0ff'));
    this.props.push({ shelf: 1, x0: 326, x1: 350 });

    // --- candle bodies (flames are animated per frame)
    for (const c of this.candles) {
      const base = c.base;
      for (let x = c.x - 5; x <= c.x + 5; x++) {
        r.put(x, base - 1, lit(hex(x === c.x - 5 ? '#f0cc6a' : x === c.x + 5 ? '#7a5a1e' : '#c89a3a'), x, base - 1));
        r.put(x, base - 2, lit(hex('#f0cc6a'), x, base - 2));
      }
      for (let y = base - 2 - c.h; y < base - 2; y++) for (let x = c.x - 2; x <= c.x + 2; x++) {
        const col = x === c.x - 2 ? '#fff6dc' : x === c.x + 2 ? '#b89870' : x === c.x + 1 ? '#dcc8a0' : '#f4e8c8';
        r.put(x, y, hex(col));
      }
      const ty = base - 2 - c.h;
      r.put(c.x, ty, hex('#c8b088')); r.put(c.x - 1, ty, hex('#fffaf0'));
      r.put(c.x - 2, ty + 3, hex('#fff6dc')); r.put(c.x - 3, ty + 3, hex('#f4e8c8')); r.put(c.x - 3, ty + 4, hex('#dcc8a0'));
      r.put(c.x, ty - 1, hex('#2a1a10'));
      const si = SHELVES.findIndex((s) => Math.abs(s.y + 2 - base) < 1);
      if (si >= 0) this.props.push({ shelf: si, x0: c.x - 7, x1: c.x + 7 });
    }
    return r;
  }

  // ------------------------------------------------------------------ interaction
  spriteOrigin(p) {
    return [Math.round(p.x) - p.bottle.anchorX, Math.round(p.y) - p.bottle.h + 1];
  }

  pick(x, y) {
    const order = this.drawOrder().reverse();
    for (const p of order) {
      const [ox, oy] = this.spriteOrigin(p);
      const lx = Math.floor(x) - ox, ly = Math.floor(y) - oy;
      const b = p.bottle;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const sx = lx + dx, sy = ly + dy;
        if (sx >= 0 && sy >= 0 && sx < b.w && sy < b.h && (b.sil[sy * b.w + sx] || b.outline[sy * b.w + sx])) return p;
      }
    }
    return null;
  }

  grab(p, x, y) {
    this.held = p;
    this.selected = p;
    p.state = 'held';
    p.grabDX = p.x - x;
    p.grabDY = p.y - y;
    p.tx = p.x;
    p.ty = p.y;
  }

  drag(x, y) {
    const p = this.held;
    if (!p) return;
    p.tx = clamp(x + p.grabDX, 8, W - 8);
    p.ty = clamp(y + p.grabDY, p.bottle.h - 2, H - 2);
  }

  dropShelfFor(y) {
    const si = this.shelves.findIndex((s) => s.y + 2 >= y - 8);
    return si < 0 ? this.shelves.length - 1 : si;
  }

  release() {
    const p = this.held;
    if (!p) return;
    this.held = null;
    const si = this.dropShelfFor(p.y);
    const s = this.shelves[si];
    const half = p.bottle.w / 2;
    p.dropShelf = si;
    p.dropX = this.freeSpot(p, si, clamp(p.x, s.x0 + half + 2, s.x1 - half - 2));
    p.dropY = s.y + 2;
    if (p.dropY >= p.y) {
      p.state = 'falling';
      p.vy = Math.max(0, p.vy || 0);
    } else {
      p.state = 'rising';
      p.fromY = p.y;
      p.tween = 0;
    }
  }

  // nearest x on the shelf that doesn't overlap another bottle or a prop
  freeSpot(p, si, x) {
    const half = p.bottle.w / 2 - 1;
    const blocked = (cx) => {
      for (const q of this.potions) {
        if (q === p || q.shelf !== si || q.state !== 'rest') continue;
        if (Math.abs(q.restX - cx) < half + q.bottle.w / 2 - 1) return true;
      }
      for (const pr of this.props) if (pr.shelf === si && cx + half > pr.x0 && cx - half < pr.x1) return true;
      const s = this.shelves[si];
      return cx - half < s.x0 + 2 || cx + half > s.x1 - 2;
    };
    for (let d = 0; d < 400; d++) for (const cx of [x - d, x + d]) if (!blocked(cx)) return cx;
    return x;
  }

  // set down: neighbours get a kick (random-sign lean speed + bounce speed) and a 1 px hop/rattle
  land(p, impact = 150) {
    p.state = 'rest';
    p.restX = p.x;
    p.restY = p.y;
    if (p.dropShelf !== undefined) p.shelf = p.dropShelf;
    const s = clamp(impact / 150, 0.25, 1.6);
    for (const q of this.potions) {
      if (q === p || q.state !== 'rest') continue;
      const same = q.shelf === p.shelf;
      const near = same ? clamp(1 - Math.abs(q.x - p.x) / 260, 0.35, 1) : 0.3;
      const k = s * near;
      q.liquid.kick((this.rng() < 0.5 ? -1 : 1) * 2 * k * (0.75 + this.rng() * 0.5), 20 * k);
      if (same) q.hop = 4;
    }
  }

  knock() {
    for (const q of this.potions) {
      if (q.state !== 'rest') continue;
      q.liquid.kick((this.rng() < 0.5 ? -1 : 1) * (1.6 + this.rng() * 0.8), 18 + this.rng() * 6);
      q.hop = 4;
    }
  }

  playTestPath(p = this.selected) {
    if (p.state !== 'rest') return;
    p.state = 'scripted';
    p.scriptT = 0;
    this.selected = p;
  }

  // ------------------------------------------------------------------ simulation
  update(dt = TICK) {
    this.time += dt;
    for (const p of this.potions) {
      const py0 = p.y;
      if (p.state === 'held') {
        // smooth follow: raw pointer steps would turn into huge acceleration spikes
        const a = 1 - Math.exp(-dt * 28);
        p.x += (p.tx - p.x) * a;
        p.y += (p.ty - p.y) * a;
      } else if (p.state === 'falling') {
        p.vy += 1500 * dt;
        p.y += p.vy * dt;
        p.x += (p.dropX - p.x) * Math.min(1, dt * 18);
        if (p.y >= p.dropY) {
          const impact = p.vy;
          p.y = p.dropY;
          p.x = p.dropX;
          p.vy = 0;
          this.land(p, impact);
        }
      } else if (p.state === 'rising') {
        p.tween += dt / 0.22;
        const u = Math.min(1, p.tween), e = u * u * (3 - 2 * u);
        p.y = p.fromY + (p.dropY - p.fromY) * e;
        p.x += (p.dropX - p.x) * Math.min(1, dt * 18);
        if (u >= 1) { p.x = p.dropX; this.land(p, 40); }
      } else if (p.state === 'scripted') {
        p.scriptT += dt;
        const [ox, oy] = testPathOffset(Math.min(p.scriptT, TEST_DURATION));
        p.x = p.restX + ox;
        p.y = p.restY + oy;
        if (p.scriptT >= TEST_DURATION) {
          p.x = p.restX; p.y = p.restY;
          p.dropShelf = p.shelf;
          this.land(p, 150);
        }
      }
      if (p.state !== 'falling') p.vy = (p.y - py0) / dt;
      p.liquid.step(dt, p.x, p.y);
      if (p.hop > 0) p.hop--;

      // glow: stays at the rest spot, shrinks in steps when lifted, grows back when set down
      if (p.glow) {
        const lifted = p.state !== 'rest' && Math.hypot(p.x - p.restX, p.y - p.restY) > 1.5;
        const target = lifted ? 0 : 2;
        p.glowTimer += dt;
        if (p.glowTimer > 0.07 && p.glowLevel !== target) {
          p.glowLevel += Math.sign(target - p.glowLevel);
          p.glowTimer = 0;
        }
        if (p.state === 'rest' && this.rng() < dt * 2.2) {
          const g = p.bottle.glow;
          const k = Math.floor(this.rng() * (g.length / 3)) * 3;
          const [ox, oy] = this.spriteOrigin(p);
          this.sparkles.push({ x: ox + g[k], y: oy + g[k + 1] - 2, t: 0, c: p.glow[0] });
        }
      }
    }
    this.sparkles = this.sparkles.filter((s) => (s.t += dt) < 0.5);
    for (const d of this.dust) {
      d.x += Math.sin(this.time * 0.4 + d.ph) * 3 * dt + 1.2 * dt;
      d.y += d.vy * dt + Math.cos(this.time * 0.3 + d.ph) * 1.5 * dt;
      if (d.x > W) d.x -= W;
      if (d.y < 0) d.y += H;
      if (d.y > H) d.y -= H;
    }
    for (let i = 0; i < this.candles.length; i++) {
      if (this.rng() < dt * 9) this.flame[i] = Math.floor(this.rng() * 3);
    }
  }

  drawOrder() {
    const rank = (p) => (p === this.held ? 3 : p.state === 'rest' ? 0 : p.state === 'scripted' ? 1 : 2);
    return [...this.potions].sort((a, b) => rank(a) - rank(b) || a.y - b.y || a.x - b.x);
  }

  // ------------------------------------------------------------------ render
  render() {
    const f = this.frame;
    f.copyFrom(this.bg);
    const warm = hex('#ffb456');

    // candle halos (two flat steps)
    this.candles.forEach((c, i) => {
      const fy = c.base - c.h - 5;
      const r = 15 + this.flame[i];
      for (let y = fy - r; y <= fy + r; y++) for (let x = c.x - r; x <= c.x + r; x++) {
        const d = Math.hypot(x + 0.5 - c.x, y + 0.5 - fy);
        if (d < r * 0.5) f.put(x, y, warm, 0.13);
        else if (d < r) f.put(x, y, warm, 0.06);
      }
    });

    // dust motes catching the light
    const dustC = hex('#f0d8a0');
    for (const d of this.dust) {
      const x = d.x | 0, y = d.y | 0;
      const L = this.light[clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)];
      f.put(x, y, dustC, clamp((L - 0.35) * 0.9, 0, 0.6));
    }

    // glows stay at the rest spot
    for (const p of this.potions) {
      if (!p.glow || p.glowLevel <= 0) continue;
      const g = p.bottle.glow;
      const ox = Math.round(p.restX) - p.bottle.anchorX, oy = Math.round(p.restY) - p.bottle.h + 1;
      for (let k = 0; k < g.length; k += 3) {
        const lvl = g[k + 2];
        if (lvl > p.glowLevel) continue;
        if (oy + g[k + 1] > p.restY + 1) continue; // don't glow into the shelf front
        f.put(ox + g[k], oy + g[k + 1], lvl === 1 ? p.glow[0] : p.glow[1], lvl === 1 ? 0.42 : 0.32);
      }
    }

    // contact shadows (shrink and fade with height)
    const shadowC = hex('#07040c');
    for (const p of this.potions) {
      const si = p.state === 'rest' || p.state === 'scripted' ? p.shelf : this.dropShelfFor(p.y);
      const sy = this.shelves[si].y;
      const lift = Math.max(0, sy + 2 - p.y);
      const shrink = Math.floor(lift / 7);
      const a = 0.5 * (1 - Math.min(1, lift / 90));
      if (a <= 0.02) continue;
      const [ox] = this.spriteOrigin(p);
      const x0 = ox + p.bottle.base.x0 - 1 + shrink, x1 = ox + p.bottle.base.x1 + 1 - shrink;
      for (let x = x0; x <= x1; x++) {
        f.put(x, sy + 2, shadowC, a);
        if (x > x0 + 1 && x < x1 - 1) f.put(x, sy + 1, shadowC, a * 0.7);
      }
    }

    // flames
    const FL = ['#ff7a24', '#ffc248', '#fff4c4'].map(hex);
    this.candles.forEach((c, i) => {
      const top = c.base - 2 - c.h - 1;
      const v = this.flame[i];
      const sway = v === 1 ? 1 : 0;
      const shape = [
        [0, 0, 0], [-1, -1, 0], [0, -1, 1], [1, -1, 0],
        [-1, -2, 0], [0, -2, 2], [1, -2, 1],
        [0, -3, 2], [-1, -3, 1], [1, -3, 0],
        [0, -4, 1], [0, -5, 0],
      ];
      if (v === 2) shape.push([0, -6, 0]);
      for (const [dx, dy, l] of shape) f.put(c.x + dx + (dy < -3 ? sway : 0), top + dy, FL[l]);
    });

    // potions: back glass -> liquid -> front glass (outline, wall, cap, highlights)
    for (const p of this.drawOrder()) {
      let [ox, oy] = this.spriteOrigin(p);
      if (p.hop > 0) {
        if (p.hop >= 3) oy -= 1;
        ox += p.hop === 3 ? 1 : p.hop === 2 ? -1 : 0;
      }
      f.blit(p.bottle.back, ox, oy);
      f.blit(p.liquid.paint(this.debugBands), ox, oy);
      f.blit(p.bottle.front, ox, oy);
      if (this.debugLine) this.drawDebugLine(p, ox, oy);
    }

    // sparkles
    const white = hex('#ffffff');
    for (const s of this.sparkles) {
      const ph = Math.floor((s.t / 0.5) * 4);
      const x = s.x | 0, y = (s.y - s.t * 6) | 0;
      if (ph === 1 || ph === 2) {
        f.put(x - 1, y, s.c, 0.8); f.put(x + 1, y, s.c, 0.8); f.put(x, y - 1, s.c, 0.8); f.put(x, y + 1, s.c, 0.8);
        f.put(x, y, white);
      } else f.put(x, y, s.c, 0.9);
    }
    return f;
  }

  drawDebugLine(p, ox, oy) {
    const f = this.frame;
    const lq = p.liquid, b = p.bottle;
    const magenta = hex('#ff40ff'), cyan = hex('#40ffff'), white = hex('#ffffff');
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
      if (b.mask[y * b.w + x] && (x + y) % 2 === 0) f.put(ox + x, oy + y, magenta, 0.35);
    }
    const wb = Math.PI / (lq.halfW + 0.5);
    for (let x = 0; x < b.w; x++) {
      let any = false;
      for (let y = 0; y < b.h; y++) if (b.mask[y * b.w + x]) { any = true; break; }
      if (!any) continue;
      const dx = x + 0.5 - lq.midX;
      const y = lq.level + lq.k * dx + lq.b * Math.cos(dx * wb);
      f.put(ox + x, oy + Math.floor(y), cyan, 1);
    }
    f.put(ox + Math.floor(lq.midX), oy + b.h + 1, white);
  }
}
