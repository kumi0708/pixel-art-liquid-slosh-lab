// Minimal animated-GIF encoder (global palette, LZW, frame-diff with transparency).
// Pixel art has few colours, so one global palette of <=255 colours is plenty;
// index 255 is reserved for "unchanged since the previous frame".

const TRANSPARENT = 255;

export function buildPalette(frames) {
  const hist = new Map();
  for (const f of frames) {
    const d = f.data;
    for (let i = 0; i < d.length; i += 4) {
      const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      hist.set(k, (hist.get(k) || 0) + 1);
    }
  }
  const top = [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 255).map(([k]) => k);
  return top.map((k) => [(k >> 16) & 255, (k >> 8) & 255, k & 255]);
}

function indexer(palette) {
  const cache = new Map();
  palette.forEach((c, i) => cache.set((c[0] << 16) | (c[1] << 8) | c[2], i));
  return (r, g, b) => {
    const k = (r << 16) | (g << 8) | b;
    let v = cache.get(k);
    if (v !== undefined) return v;
    let best = 0, bd = Infinity;
    for (let i = 0; i < palette.length; i++) {
      const p = palette[i];
      const d = (p[0] - r) ** 2 * 2 + (p[1] - g) ** 2 * 4 + (p[2] - b) ** 2 * 3;
      if (d < bd) { bd = d; best = i; }
    }
    cache.set(k, best);
    return best;
  };
}

function lzw(indices, minCodeSize = 8) {
  const out = [];
  let cur = 0, curBits = 0;
  let codeSize = minCodeSize + 1;
  const clear = 1 << minCodeSize, eoi = clear + 1;
  let next = eoi + 1;
  let dict = new Map();
  const emit = (code) => {
    cur |= code << curBits;
    curBits += codeSize;
    while (curBits >= 8) { out.push(cur & 255); cur >>>= 8; curBits -= 8; }
  };
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (next === 4096) {
      emit(clear);
      dict = new Map();
      next = eoi + 1;
      codeSize = minCodeSize + 1;
    } else {
      if (next >= 1 << codeSize) codeSize++;
      dict.set(key, next++);
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (curBits > 0) out.push(cur & 255);
  return out;
}

export class GifWriter {
  constructor(w, h, palette, scale = 1) {
    this.sw = w; this.sh = h; this.scale = scale;
    this.w = w * scale; this.h = h * scale;
    this.palette = palette;
    this.index = indexer(palette);
    this.bytes = [];
    this.prev = null;
    const b = this.bytes;
    const str = (s) => { for (const ch of s) b.push(ch.charCodeAt(0)); };
    const u16 = (v) => b.push(v & 255, (v >> 8) & 255);
    str('GIF89a');
    u16(this.w); u16(this.h);
    b.push(0xf7, 0, 0); // global colour table, 256 entries
    for (let i = 0; i < 256; i++) {
      const c = palette[i] || [0, 0, 0];
      b.push(c[0], c[1], c[2]);
    }
    b.push(0x21, 0xff, 11); str('NETSCAPE2.0'); b.push(3, 1, 0, 0, 0); // loop forever
    this.u16 = u16;
  }

  addFrame(raster, delayCs = 3) {
    const { sw, sh, scale } = this;
    const idx = new Uint8Array(sw * sh);
    const d = raster.data;
    for (let i = 0; i < sw * sh; i++) idx[i] = this.index(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    let x0 = 0, y0 = 0, x1 = sw - 1, y1 = sh - 1;
    if (this.prev) {
      x0 = sw; y0 = sh; x1 = -1; y1 = -1;
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
        if (idx[y * sw + x] !== this.prev[y * sw + x]) {
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
      if (x1 < 0) { x0 = y0 = x1 = y1 = 0; }
    }
    const fw = (x1 - x0 + 1) * scale, fh = (y1 - y0 + 1) * scale;
    const pix = new Uint8Array(fw * fh);
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
      const sx = x0 + ((x / scale) | 0), sy = y0 + ((y / scale) | 0);
      const v = idx[sy * sw + sx];
      pix[y * fw + x] = this.prev && v === this.prev[sy * sw + sx] ? TRANSPARENT : v;
    }
    const b = this.bytes, u16 = this.u16;
    b.push(0x21, 0xf9, 4, (1 << 2) | 1); u16(delayCs); b.push(TRANSPARENT, 0);
    b.push(0x2c); u16(x0 * scale); u16(y0 * scale); u16(fw); u16(fh); b.push(0);
    b.push(8);
    const data = lzw(pix, 8);
    for (let i = 0; i < data.length; i += 255) {
      const n = Math.min(255, data.length - i);
      b.push(n);
      for (let j = 0; j < n; j++) b.push(data[i + j]);
    }
    b.push(0);
    this.prev = idx;
  }

  finish() {
    this.bytes.push(0x3b);
    return Buffer.from(this.bytes);
  }
}

// Convenience: encode a list of rasters (all same size)
export function encodeGIF(frames, { scale = 1, delayCs = 3 } = {}) {
  const pal = buildPalette(frames);
  const g = new GifWriter(frames[0].w, frames[0].h, pal, scale);
  for (const f of frames) g.addFrame(f, delayCs);
  return g.finish();
}
