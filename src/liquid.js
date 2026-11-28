// Pixel-art potion liquid: two damped springs + a volume-preserving surface search.
// The bottle never rotates; only the set of "liquid" pixels inside a fixed mask changes.
import { Raster, hex, mulberry32 } from './raster.js';

const TAU = Math.PI * 2;

export const DEFAULT_PARAMS = {
  enabled: true,
  tiltHz: 1.55, // lean spring frequency
  tiltDamp: 0.11, // lean damping ratio (zeta)
  bobHz: 3.1, // vertical bounce spring frequency
  bobDamp: 0.1,
  bobPush: 0.2, // how much vertical acceleration drives the bounce
  leanAccel: 2600, // px/s^2 of sideways acceleration that maps to 1 rad of target lean
  leanVel: 140, // only used by the (wrong) velocity-driven mode, px/s -> 1 rad
  leanFrom: 'accel', // 'accel' (correct) | 'velocity' (common mistake, for comparison)
  substeps: 4,
  maxTilt: 0.85, // soft limit: t = max * tanh(tilt / max)
  flatZone: true,
  flatLeanPx: 0.55, // if the surface rises less than this across the half-width, draw it flat
  flatBobPx: 0.5,
  searchSteps: 24, // bisection steps for the surface height
};

// Role ids for each painted pixel
export const ROLE = { NONE: 0, BODY: 1, DARK: 2, LIGHT: 3, SURFACE: 4, BACK: 5, BUBBLE: 6 };

// Debug palette used to visualise the shading bands
export const DEBUG_COLORS = ['#8a8a96', '#2f5bd8', '#ffd23c', '#ff3c5a', '#27c46b', '#ffffff'];

export class PotionLiquid {
  /**
   * @param bottle  result of buildBottle()
   * @param colors  [body, dark, light, surface, back, bubble]
   * @param fill    0..1 of the mask pixels
   * @param params  shared params object (mutations apply live)
   */
  constructor(bottle, colors, fill = 0.6, params = { ...DEFAULT_PARAMS }, seed = 1) {
    this.bottle = bottle;
    this.colors = colors.map(hex);
    this.debugColors = DEBUG_COLORS.map(hex);
    this.p = params;
    const { w, h, mask } = bottle;
    const px = [], py = [], idx = [];
    let minX = 1e9, maxX = -1e9, sx = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!mask[y * w + x]) continue;
        px.push(x + 0.5);
        py.push(y + 0.5);
        idx.push(y * w + x);
        sx += x + 0.5;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
      }
    }
    this.px = Float32Array.from(px);
    this.py = Float32Array.from(py);
    this.idx = Int32Array.from(idx);
    this.n = px.length;
    this.midX = sx / this.n;
    this.halfW = (maxX - minX + 1) / 2;
    this.H = h;
    this.d = new Float32Array(this.n); // per-pixel py - shape(p)
    this.liquid = new Uint8Array(w * h);
    this.roles = new Uint8Array(w * h);
    this.raster = new Raster(w, h);
    this.setFill(fill);

    // bubbles: single pixels rising from the bottom on their own loops
    const rng = mulberry32(seed);
    const cols = new Map();
    for (let i = 0; i < this.n; i++) {
      const x = px[i] - 0.5, y = py[i] - 0.5;
      const c = cols.get(x) || { top: y, bottom: y, n: 0 };
      c.top = Math.min(c.top, y);
      c.bottom = Math.max(c.bottom, y);
      c.n++;
      cols.set(x, c);
    }
    const usable = [...cols.entries()].filter(([x, c]) => c.n >= 6 && Math.abs(x + 0.5 - this.midX) < this.halfW - 1.5);
    this.bubbles = [];
    for (let i = 0; i < 6 && usable.length; i++) {
      const [x, c] = usable[Math.floor(rng() * usable.length)];
      this.bubbles.push({ x, bottom: c.bottom, speed: 7 + rng() * 5, period: 2.5 + rng() * 3, phase: rng() * 6 });
    }
    this.reset();
  }

  reset() {
    this.tilt = 0;
    this.tiltSpeed = 0;
    this.bob = 0;
    this.bobSpeed = 0;
    this.seeded = false;
    this.time = 0;
    this.solve();
  }

  setFill(f) {
    this.fill = f;
    this.amount = Math.round(f * this.n);
  }

  kick(addTiltSpeed, addBobSpeed) {
    this.tiltSpeed += addTiltSpeed;
    this.bobSpeed += addBobSpeed;
  }

  // x, y: bottle position in art pixels (float). Velocity & acceleration come from differencing.
  step(dt, x, y) {
    const p = this.p;
    if (!this.seeded) {
      this.lx = x; this.ly = y; this.pvx = 0; this.pvy = 0; this.seeded = true;
    }
    const vx = (x - this.lx) / dt, vy = (y - this.ly) / dt;
    const ax = (vx - this.pvx) / dt, ay = (vy - this.pvy) / dt;
    this.lx = x; this.ly = y; this.pvx = vx; this.pvy = vy;
    this.ax = ax; this.ay = ay;
    this.time += dt;

    if (!p.enabled) {
      this.tilt = this.tiltSpeed = this.bob = this.bobSpeed = 0;
      this.solve();
      return;
    }

    const drive = p.leanFrom === 'velocity' ? vx / p.leanVel : ax / p.leanAccel;
    const target = Math.max(-3, Math.min(3, drive));
    const ayc = Math.max(-25000, Math.min(25000, ay));
    const kt = (TAU * p.tiltHz) ** 2, ct = 2 * p.tiltDamp * Math.sqrt(kt);
    const kb = (TAU * p.bobHz) ** 2, cb = 2 * p.bobDamp * Math.sqrt(kb);
    const n = p.substeps, h = dt / n;
    for (let i = 0; i < n; i++) {
      this.tiltSpeed += (kt * (target - this.tilt) - ct * this.tiltSpeed) * h;
      this.tilt += this.tiltSpeed * h;
      this.bobSpeed += (-kb * this.bob - cb * this.bobSpeed - ayc * p.bobPush) * h;
      this.bob += this.bobSpeed * h;
    }
    this.solve();
  }

  // Surface: y = level + k*(x - midX) + b*cos(pi*(x - midX)/(halfW + 0.5)).  A pixel is liquid if its centre is below it.
  solve(record = null) {
    const p = this.p;
    const t = p.maxTilt * Math.tanh(this.tilt / p.maxTilt);
    let k = Math.tan(t);
    let b = this.bob;
    if (p.flatZone) {
      if (Math.abs(k) * this.halfW < p.flatLeanPx) k = 0;
      if (Math.abs(b) < p.flatBobPx) b = 0;
    }
    this.angle = t;
    this.k = k;
    this.b = b;
    const { px, py, d, n, midX } = this;
    const wb = Math.PI / (this.halfW + 0.5);
    for (let i = 0; i < n; i++) {
      const dx = px[i] - midX;
      d[i] = py[i] - (k * dx + b * Math.cos(dx * wb));
    }
    this.level = this.searchLevel(record);
    const L = this.liquid;
    L.fill(0);
    let c = 0;
    for (let i = 0; i < n; i++) if (d[i] > this.level) { L[this.idx[i]] = 1; c++; }
    this.filled = c;
  }

  countBelow(level) {
    const d = this.d;
    let c = 0;
    for (let i = 0; i < this.n; i++) if (d[i] > level) c++;
    return c;
  }

  // Bisection on the surface height so the pixel count stays equal to `amount`.
  searchLevel(record) {
    let lo = -2 * this.H, hi = 3 * this.H;
    for (let s = 0; s < this.p.searchSteps; s++) {
      const mid = (lo + hi) / 2;
      const c = this.countBelow(mid);
      if (record) record.push({ lo, hi, mid, count: c });
      if (c > this.amount) lo = mid;
      else hi = mid;
    }
    // A flat surface can only sit on whole rows, so keep whichever end is closer.
    const cl = this.countBelow(lo), ch = this.countBelow(hi);
    return Math.abs(cl - this.amount) <= Math.abs(ch - this.amount) ? lo : hi;
  }

  // Classify every pixel and paint the liquid layer.
  paint(debug = false) {
    const { w, h, mask } = this.bottle;
    const L = this.liquid, R = this.roles;
    const C = debug ? this.debugColors : this.colors;
    const M = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : mask[y * w + x]);
    const Lq = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : L[y * w + x]);
    R.fill(0);
    for (let i = 0; i < this.n; i++) {
      const j = this.idx[i];
      if (!L[j]) continue;
      const x = j % w, y = (j / w) | 0;
      let role = ROLE.BODY;
      if (!M(x + 1, y) || !M(x + 2, y) || !M(x, y + 1)) role = ROLE.DARK;
      if (!M(x - 1, y)) role = ROLE.LIGHT;
      if (M(x, y - 1) && !Lq(x, y - 1)) {
        role = ROLE.SURFACE;
        R[j - w] = ROLE.BACK; // open glass right above the surface = back face of the liquid
      }
      R[j] = role;
    }
    for (const bb of this.bubbles) {
      const y = Math.round(bb.bottom - (((this.time + bb.phase) % bb.period) * bb.speed));
      if (y < 0) continue;
      const j = y * w + bb.x;
      if (R[j] === ROLE.BODY) R[j] = ROLE.BUBBLE;
    }
    const r = this.raster;
    r.clear();
    for (let j = 0; j < w * h; j++) {
      const role = R[j];
      if (!role) continue;
      r.put(j % w, (j / w) | 0, C[role - 1], role === ROLE.BACK ? 0.9 : 1);
    }
    return r;
  }
}
