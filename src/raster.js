// Tiny RGBA raster + pixel-art helpers. No DOM: runs in the browser and in Node.

export function hex(s) {
  if (Array.isArray(s)) return s;
  s = s.replace('#', '');
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}

export class Raster {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.data = new Uint8ClampedArray(w * h * 4);
  }

  clear() {
    this.data.fill(0);
  }

  copyFrom(src) {
    this.data.set(src.data);
  }

  // Alpha-over one pixel. c = [r,g,b], a = 0..1
  put(x, y, c, a = 1) {
    x |= 0;
    y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    const d = this.data;
    const i = (y * this.w + x) * 4;
    if (a >= 1) {
      d[i] = c[0];
      d[i + 1] = c[1];
      d[i + 2] = c[2];
      d[i + 3] = 255;
      return;
    }
    const da = d[i + 3] / 255;
    const oa = a + da * (1 - a);
    const k = da * (1 - a);
    d[i] = (c[0] * a + d[i] * k) / oa;
    d[i + 1] = (c[1] * a + d[i + 1] * k) / oa;
    d[i + 2] = (c[2] * a + d[i + 2] * k) / oa;
    d[i + 3] = oa * 255;
  }

  alphaAt(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.data[(y * this.w + x) * 4 + 3];
  }

  // Alpha-over another raster at integer offset.
  blit(src, dx, dy, alpha = 1) {
    const s = src.data;
    const c = [0, 0, 0];
    for (let y = 0; y < src.h; y++) {
      const ty = y + dy;
      if (ty < 0 || ty >= this.h) continue;
      for (let x = 0; x < src.w; x++) {
        const i = (y * src.w + x) * 4;
        const a = s[i + 3];
        if (!a) continue;
        c[0] = s[i];
        c[1] = s[i + 1];
        c[2] = s[i + 2];
        this.put(x + dx, ty, c, (a / 255) * alpha);
      }
    }
  }

  // Nearest-neighbour upscale (for figures).
  scaled(n) {
    const r = new Raster(this.w * n, this.h * n);
    const s = this.data, d = r.data;
    for (let y = 0; y < r.h; y++) {
      for (let x = 0; x < r.w; x++) {
        const si = (((y / n) | 0) * this.w + ((x / n) | 0)) * 4;
        const di = (y * r.w + x) * 4;
        d[di] = s[si]; d[di + 1] = s[si + 1]; d[di + 2] = s[si + 2]; d[di + 3] = s[si + 3];
      }
    }
    return r;
  }
}

// Deterministic RNG so the scene (and the README figures) are reproducible.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 4x4 ordered (Bayer) dither matrix.
export const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export function bayer(x, y) {
  return (BAYER4[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
}

// Pick a colour from a ramp with ordered dithering between neighbouring steps.
export function rampPick(ramp, v, x, y) {
  const n = ramp.length - 1;
  const f = Math.max(0, Math.min(1, v)) * n;
  const i = Math.floor(f);
  return ramp[Math.min(n, f - i > bayer(x, y) ? i + 1 : i)];
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
