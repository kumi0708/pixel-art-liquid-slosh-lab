// Generates every README figure from the same engine the web page runs.
//   node tools/figures.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Raster, hex } from '../src/raster.js';
import { buildBottle } from '../src/bottles.js';
import { PotionLiquid, DEFAULT_PARAMS } from '../src/liquid.js';
import { Scene, TICK, POTION_DEFS } from '../src/scene.js';
import { testPathOffset } from '../src/testpath.js';
import { encodePNG } from './png.js';
import { encodeGIF } from './gif.js';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs/img');
fs.mkdirSync(OUT, { recursive: true });
const savePNG = (name, r, scale = 1) => {
  const s = scale > 1 ? r.scaled(scale) : r;
  fs.writeFileSync(path.join(OUT, name), encodePNG(s.w, s.h, s.data));
  console.log('wrote', name, `${s.w}x${s.h}`);
};
const saveGIF = (name, frames, scale, delayCs = 3) => {
  const buf = encodeGIF(frames, { scale, delayCs });
  fs.writeFileSync(path.join(OUT, name), buf);
  console.log('wrote', name, `${frames.length} frames`, `${(buf.length / 1024).toFixed(0)} KB`);
};

const RED = POTION_DEFS[0];
const BG = hex('#1c1426'), BG2 = hex('#241a30'), WOODC = ['#5a331c', '#925a30', '#2a170e'].map(hex);

function stage(w, h, shelfY = null) {
  const r = new Raster(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) r.put(x, y, (Math.floor(x / 4) + Math.floor(y / 4)) % 2 ? BG : BG2);
  if (shelfY !== null) for (let x = 0; x < w; x++) {
    r.put(x, shelfY, WOODC[0]); r.put(x, shelfY + 1, WOODC[0]); r.put(x, shelfY + 2, WOODC[1]);
    for (let y = shelfY + 3; y < Math.min(h, shelfY + 6); y++) r.put(x, y, WOODC[0]);
    if (shelfY + 6 < h) r.put(x, shelfY + 6, WOODC[2]);
  }
  return r;
}

function drawPotion(r, b, lq, ox, oy, { debug = false, line = false, liquid = true } = {}) {
  r.blit(b.back, ox, oy);
  if (liquid) r.blit(lq.paint(debug), ox, oy);
  r.blit(b.front, ox, oy);
  if (line) drawLine(r, b, lq, ox, oy);
}

function drawLine(r, b, lq, ox, oy, level = lq.level, k = lq.k, bb = lq.b, color = '#40ffff') {
  const c = hex(color);
  const wb = Math.PI / (lq.halfW + 0.5);
  for (let x = 0; x < b.w; x++) {
    let any = false;
    for (let y = 0; y < b.h; y++) if (b.mask[y * b.w + x]) { any = true; break; }
    if (!any) continue;
    const dx = x + 0.5 - lq.midX;
    const y = level + k * dx + bb * Math.cos(dx * wb);
    if (y >= -2 && y < b.h + 2) r.put(ox + x, oy + Math.floor(y), c, 1);
  }
}

const newPotion = (def = RED, params = { ...DEFAULT_PARAMS }) => {
  const b = buildBottle(def.shape, { cap: def.cap, wax: def.wax, seed: 100 });
  const lq = new PotionLiquid(b, def.colors, def.fill, params, 1000);
  return { b, lq };
};

// ---------------------------------------------------------------- 1. hero.gif
{
  const s = new Scene();
  for (let i = 0; i < 30; i++) s.update(TICK);
  const frames = [];
  for (let i = 0; i < 330; i++) {
    if (i === 6) s.playTestPath(s.potions[0]);
    if (i === 40) s.playTestPath(s.potions[5]);
    if (i === 200) s.knock();
    s.update(TICK);
    if (i % 2 === 0) { const f = new Raster(s.frame.w, s.frame.h); f.copyFrom(s.render()); frames.push(f); }
  }
  saveGIF('hero.gif', frames, 2, 3);
  savePNG('hero.png', frames[60], 3);
}

// ---------------------------------------------------------------- 2. pipeline
{
  const { b, lq } = newPotion();
  const pad = 5, W = b.w + pad * 2, H = b.h + pad * 2;
  const panel = () => stage(W, H);
  const S = 8;

  let r = panel();
  drawPotion(r, b, lq, pad, pad, { liquid: false });
  savePNG('pipe-1-sprite.png', r, S);

  r = panel();
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const i = y * b.w + x;
    if (b.outline[i]) r.put(pad + x, pad + y, hex('#0a0610'));
    else if (b.cap[i]) r.put(pad + x, pad + y, hex('#a46c3e'));
    else if (b.glass[i]) r.put(pad + x, pad + y, hex('#9fc4e0'));
  }
  savePNG('pipe-2-inside.png', r, S);

  r = panel();
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const i = y * b.w + x;
    if (b.mask[i]) r.put(pad + x, pad + y, hex('#ffffff'));
    else if (b.inside[i]) r.put(pad + x, pad + y, hex('#ff4a6a'));
    else if (b.cap[i]) r.put(pad + x, pad + y, hex('#a46c3e'));
    else if (b.outline[i]) r.put(pad + x, pad + y, hex('#0a0610'));
  }
  savePNG('pipe-3-mask.png', r, S);

  r = panel();
  lq.solve();
  r.blit(b.back, pad, pad);
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (lq.liquid[y * b.w + x]) r.put(pad + x, pad + y, lq.colors[0]);
  r.blit(b.front, pad, pad);
  savePNG('pipe-4-fill.png', r, S);

  r = panel();
  lq.tilt = 0.45; lq.solve();
  drawPotion(r, b, lq, pad, pad, { debug: true });
  savePNG('pipe-5-bands.png', r, S);

  r = panel();
  lq.tilt = 0; lq.time = 1.3; lq.solve();
  drawPotion(r, b, lq, pad, pad);
  savePNG('pipe-6-final.png', r, S);

  r = panel();
  lq.tilt = 0.45; lq.solve();
  drawPotion(r, b, lq, pad, pad);
  savePNG('pipe-7-tilted.png', r, S);
}

// ---------------------------------------------------------------- 3. tilt strip (volume stays constant)
const tiltCounts = [];
{
  const { b, lq } = newPotion();
  const tilts = [-1.2, -0.6, -0.25, 0, 0.25, 0.6, 1.2];
  const gap = 6, W = tilts.length * (b.w + gap) + gap, H = b.h + 10;
  const r = stage(W, H);
  tilts.forEach((t, i) => {
    lq.tilt = t; lq.solve();
    tiltCounts.push({ tilt: t, deg: +((lq.angle * 180) / Math.PI).toFixed(1), filled: lq.filled, amount: lq.amount });
    drawPotion(r, b, lq, gap + i * (b.w + gap), 5);
  });
  savePNG('tilt-strip.png', r, 5);
}

// ---------------------------------------------------------------- 4. bisection.gif
const searchLog = [];
{
  const { b, lq } = newPotion();
  lq.tilt = 0.5;
  const rec = [];
  lq.solve(rec);
  const pad = 5, W = b.w + pad * 2, H = b.h + pad * 2;
  const frames = [];
  const shown = rec.slice(0, 12);
  for (const st of shown) {
    const r = stage(W, H);
    r.blit(b.back, pad, pad);
    for (let i = 0; i < lq.n; i++) {
      if (lq.d[i] > st.mid) r.put(pad + lq.px[i] - 0.5, pad + lq.py[i] - 0.5, hex('#ffd23c'), 0.8);
    }
    r.blit(b.front, pad, pad);
    drawLine(r, b, lq, pad, pad, st.lo, lq.k, 0, '#4aa0ff');
    drawLine(r, b, lq, pad, pad, st.hi, lq.k, 0, '#ff4a6a');
    drawLine(r, b, lq, pad, pad, st.mid, lq.k, 0, '#ffffff');
    // progress bar: how close the count is to the target
    const frac = Math.min(1, st.count / lq.n), tgt = lq.amount / lq.n;
    for (let x = 0; x < W - 4; x++) {
      const v = x / (W - 4);
      r.put(2 + x, H - 3, v <= frac ? hex('#ffd23c') : hex('#3a2c48'));
      r.put(2 + x, H - 2, v <= frac ? hex('#ffd23c') : hex('#3a2c48'));
    }
    r.put(2 + Math.round(tgt * (W - 4)), H - 4, hex('#ffffff'));
    r.put(2 + Math.round(tgt * (W - 4)), H - 1, hex('#ffffff'));
    frames.push(r);
    searchLog.push({ mid: +st.mid.toFixed(2), count: st.count });
  }
  const r = stage(W, H);
  lq.solve();
  drawPotion(r, b, lq, pad, pad, { line: true });
  frames.push(r, r, r);
  saveGIF('bisection.gif', frames, 8, 70);
}

// ---------------------------------------------------------------- 5. spring.svg (scripted test path)
const springStats = {};
{
  const { lq } = newPotion();
  const T = 4.2, rows = [];
  let maxDeg = 0, maxBob = 0, lastMove = 0, crossings = 0, prevSign = 0;
  for (let i = 0; i <= T / TICK; i++) {
    const t = i * TICK;
    const [ox, oy] = testPathOffset(t);
    lq.step(TICK, 100 + ox, 100 + oy);
    const deg = (lq.angle * 180) / Math.PI;
    rows.push({ t, ox, oy, deg, bob: lq.bob, drawnFlat: lq.k === 0 });
    maxDeg = Math.max(maxDeg, Math.abs(deg));
    if (t > 2.2) maxBob = Math.max(maxBob, Math.abs(lq.bob));
    if (lq.k !== 0 || lq.b !== 0) lastMove = t;
    const sg = Math.sign(lq.k);
    if (t > 1.1 && t < 1.95 && sg && sg !== prevSign) { if (prevSign) crossings++; prevSign = sg; }
  }
  Object.assign(springStats, { maxDeg: maxDeg.toFixed(1), maxBobAfterLanding: maxBob.toFixed(2), flatForGoodAt: lastMove.toFixed(2), sideChangesWhileHeld: crossings });

  const Wd = 760, Hp = 110, M = { l: 56, r: 20, t: 24 }, gap = 30;
  const X = (t) => M.l + (t / T) * (Wd - M.l - M.r);
  const panels = [
    { title: 'Bottle offset (px)  — x: orange, y: purple', series: [['ox', '#ff9a3c'], ['oy', '#a070ff']], lim: 25 },
    { title: 'Surface lean (degrees)', series: [['deg', '#ff5a6a']], lim: 50 },
    { title: 'Bounce b (px)', series: [['bob', '#3ab0ff']], lim: Math.max(1.5, Math.ceil(maxBob * 1.2 * 2) / 2) },
  ];
  const Ht = M.t + panels.length * (Hp + gap) + 10;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Wd}" height="${Ht}" viewBox="0 0 ${Wd} ${Ht}" font-family="ui-monospace,Menlo,monospace" font-size="12">`;
  svg += `<rect width="100%" height="100%" fill="#16101e"/>`;
  panels.forEach((p, k) => {
    const top = M.t + k * (Hp + gap), mid = top + Hp / 2;
    const Y = (v) => mid - (v / p.lim) * (Hp / 2);
    svg += `<text x="${M.l}" y="${top - 6}" fill="#eadfce">${p.title}</text>`;
    svg += `<rect x="${M.l}" y="${top}" width="${Wd - M.l - M.r}" height="${Hp}" fill="#1f1729" stroke="#3a2c48"/>`;
    svg += `<line x1="${M.l}" x2="${Wd - M.r}" y1="${mid}" y2="${mid}" stroke="#4a3a5a" stroke-dasharray="3 3"/>`;
    svg += `<text x="${M.l - 6}" y="${Y(p.lim) + 10}" fill="#a8977f" text-anchor="end">${p.lim}</text>`;
    svg += `<text x="${M.l - 6}" y="${mid + 4}" fill="#a8977f" text-anchor="end">0</text>`;
    svg += `<text x="${M.l - 6}" y="${Y(-p.lim) - 2}" fill="#a8977f" text-anchor="end">-${p.lim}</text>`;
    for (const [tt, label] of [[0.3, 'lift'], [1.95, 'drop'], [2.2, 'land']]) {
      svg += `<line x1="${X(tt)}" x2="${X(tt)}" y1="${top}" y2="${top + Hp}" stroke="#6a5a7a" stroke-dasharray="2 4"/>`;
      if (k === 0) svg += `<text x="${X(tt) + 3}" y="${top + 12}" fill="#a8977f">${label}</text>`;
    }
    for (const [key, col] of p.series) {
      const pts = rows.map((r) => `${X(r.t).toFixed(1)},${Y(Math.max(-p.lim, Math.min(p.lim, r[key]))).toFixed(1)}`).join(' ');
      svg += `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2"/>`;
    }
    if (k === panels.length - 1) for (let s = 0; s <= T; s += 0.5) {
      svg += `<text x="${X(s)}" y="${top + Hp + 16}" fill="#a8977f" text-anchor="middle">${s}s</text>`;
    }
  });
  svg += '</svg>';
  fs.writeFileSync(path.join(OUT, 'spring.svg'), svg);
  console.log('wrote spring.svg');
}

// ---------------------------------------------------------------- 6. accel vs velocity
{
  const pA = { ...DEFAULT_PARAMS };
  const pV = { ...DEFAULT_PARAMS, leanFrom: 'velocity' };
  const A = newPotion(RED, pA), V = newPotion(RED, pV);
  const W = 170, H = 54;
  const frames = [];
  // constant-speed drag right, pause, constant-speed drag back
  const pos = (t) => {
    const seg = (t0, t1, a, b) => (t <= t0 ? a : t >= t1 ? b : a + (b - a) * ((t - t0) / (t1 - t0)));
    if (t < 0.4) return 0;
    if (t < 1.6) return seg(0.4, 1.6, 0, 44);
    if (t < 2.4) return 44;
    if (t < 3.6) return seg(2.4, 3.6, 44, 0);
    return 0;
  };
  for (let i = 0; i < 300; i++) {
    const t = i * TICK, x = pos(t);
    A.lq.step(TICK, x, 0);
    V.lq.step(TICK, x, 0);
    if (i % 2) continue;
    const r = stage(W, H);
    for (let yy = 0; yy < H; yy++) r.put(W / 2, yy, hex('#3a2c48'));
    drawPotion(r, A.b, A.lq, 4 + Math.round(x), H - 4 - A.b.h + 1);
    drawPotion(r, V.b, V.lq, W / 2 + 4 + Math.round(x), H - 4 - V.b.h + 1);
    frames.push(r);
  }
  saveGIF('accel-vs-velocity.gif', frames, 4, 3);
}

// ---------------------------------------------------------------- 7. flat zone on/off
{
  const off = { ...DEFAULT_PARAMS, flatZone: false };
  const on = { ...DEFAULT_PARAMS, flatZone: true };
  const A = newPotion(RED, off), B = newPotion(RED, on);
  A.lq.kick(0.55, 4); B.lq.kick(0.55, 4);
  const W = 2 * (A.b.w + 12), H = A.b.h + 10;
  const frames = [];
  for (let i = 0; i < 360; i++) {
    A.lq.step(TICK, 0, 0); B.lq.step(TICK, 0, 0);
    if (i % 2) continue;
    const r = stage(W, H);
    for (let yy = 0; yy < H; yy++) r.put(W / 2, yy, hex('#3a2c48'));
    drawPotion(r, A.b, A.lq, 6, 5);
    drawPotion(r, B.b, B.lq, W / 2 + 6, 5);
    frames.push(r);
  }
  saveGIF('flat-zone.gif', frames, 6, 3);
}

// ---------------------------------------------------------------- 8. close-up: normal vs debug
{
  const N = newPotion(), D = newPotion();
  const W = 2 * 62, H = 74;
  const frames = [];
  for (let i = 0; i < 252; i++) {
    const t = (i * TICK) % 4.2;
    const [ox, oy] = testPathOffset(t);
    N.lq.step(TICK, ox, oy); D.lq.step(TICK, ox, oy);
    if (i % 2) continue;
    const r = stage(W, H, 68);
    for (let yy = 0; yy < 68; yy++) r.put(W / 2, yy, hex('#3a2c48'));
    const bx = 31 - N.b.anchorX, by = 68 - N.b.h + 1;
    drawPotion(r, N.b, N.lq, bx + Math.round(ox * 0.8), by + Math.round(oy));
    drawPotion(r, D.b, D.lq, W / 2 + bx + Math.round(ox * 0.8), by + Math.round(oy), { debug: true, line: true });
    frames.push(r);
  }
  saveGIF('closeup.gif', frames, 4, 3);
}

// ---------------------------------------------------------------- 9. all bottles: sprite / mask / final
{
  const defs = POTION_DEFS;
  const cell = 36, H = 56;
  const rows = 3;
  const r = stage(defs.length * cell + 4, rows * H + 4);
  defs.forEach((d, i) => {
    const b = buildBottle(d.shape, { cap: d.cap, wax: d.wax, seed: 100 + i });
    const lq = new PotionLiquid(b, d.colors, d.fill, { ...DEFAULT_PARAMS }, 1000 + i);
    lq.time = 1.7;
    const ox = 2 + i * cell + Math.floor((cell - b.w) / 2);
    // row 1: mask
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
      const k = y * b.w + x;
      if (b.mask[k]) r.put(ox + x, 2 + (H - b.h) + y - 3, hex('#ffffff'));
      else if (b.inside[k]) r.put(ox + x, 2 + (H - b.h) + y - 3, hex('#ff4a6a'));
      else if (b.cap[k]) r.put(ox + x, 2 + (H - b.h) + y - 3, hex('#a46c3e'));
    }
    // row 2: empty sprite
    drawPotion(r, b, lq, ox, 2 + H + (H - b.h) - 3, { liquid: false });
    // row 3: filled
    lq.tilt = (i % 2 ? -1 : 1) * 0.35;
    lq.solve();
    drawPotion(r, b, lq, ox, 2 + 2 * H + (H - b.h) - 3);
  });
  savePNG('bottles.png', r, 4);
}

fs.writeFileSync(path.join(OUT, 'stats.json'), JSON.stringify({ tiltCounts, searchLog, springStats }, null, 2));
console.log(JSON.stringify({ tiltCounts, springStats }, null, 1));
