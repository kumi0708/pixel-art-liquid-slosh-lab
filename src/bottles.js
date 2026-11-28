// Procedural pixel-art bottles.
// Each bottle is generated from a shape function on a pixel grid and produces:
//   - back   : the empty interior seen through the glass (drawn behind the liquid)
//   - front  : outline, glass wall, cap and highlights (drawn over the liquid)
//   - mask   : interior pixels the liquid may occupy (inside minus cap, eroded by 1 px)
//   - glow   : two flat rings around the silhouette (for magic potions)
import { Raster, hex, mulberry32 } from './raster.js';

const ad = (px, cx) => Math.abs(px - cx);
const inY = (py, a, b) => py > a && py < b;
const circ = (px, py, cx, cy, r) => (px - cx) ** 2 + (py - cy) ** 2 < r * r;
const ell = (px, py, cx, cy, rx, ry) => ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 < 1;

// Widths are odd so the bottle has a true centre column; half-widths end in .2
// so that no pixel centre sits exactly on a boundary.
export const SHAPES = {
  round: {
    w: 27, h: 42, rim: [3, 5], cap: { half: 3.2, y0: 0, y1: 6 },
    glass: (px, py, cx) =>
      (inY(py, 3, 6) && ad(px, cx) < 5.2) || (inY(py, 5, 17) && ad(px, cx) < 3.2) || circ(px, py, cx, 28.5, 13.3),
  },
  vial: {
    w: 13, h: 45, rim: [4, 6], cap: { half: 3.2, y0: 0, y1: 7 },
    glass: (px, py, cx) =>
      (inY(py, 4, 7) && ad(px, cx) < 5.2) || (inY(py, 6, 40) && ad(px, cx) < 4.2) || circ(px, py, cx, 39.5, 4.4),
  },
  erlen: {
    w: 27, h: 42, rim: [3, 5], cap: { half: 3.2, y0: 0, y1: 6 },
    glass: (px, py, cx) => {
      if (inY(py, 3, 6) && ad(px, cx) < 5.2) return true;
      if (inY(py, 5, 17) && ad(px, cx) < 3.2) return true;
      if (inY(py, 16, 41)) {
        let half = 3.2 + ((py - 16) / 25) * 10.1;
        if (py > 38) half -= (py - 38) ** 2 * 0.6;
        return ad(px, cx) < half;
      }
      return false;
    },
  },
  heart: {
    w: 29, h: 41, rim: [2, 4], cap: { half: 3.2, y0: 0, y1: 5 },
    glass: (px, py, cx) =>
      (inY(py, 2, 5) && ad(px, cx) < 5.2) ||
      (inY(py, 4, 16) && ad(px, cx) < 3.2) ||
      circ(px, py, cx - 5.5, 20.5, 8.2) ||
      circ(px, py, cx + 5.5, 20.5, 8.2) ||
      (py > 20.5 && ad(px, cx) < 13.6 * (1 - (py - 20.5) / 19.5)),
  },
  square: {
    w: 25, h: 44, rim: [3, 5], cap: { half: 4.2, y0: 0, y1: 5 },
    glass: (px, py, cx) => {
      if (inY(py, 3, 6) && ad(px, cx) < 5.2) return true;
      if (inY(py, 5, 13) && ad(px, cx) < 3.2) return true;
      if (inY(py, 12, 18)) return ad(px, cx) < 3.2 + 8.9 * Math.sin(((py - 12) / 6) * Math.PI * 0.5);
      if (inY(py, 17, 43)) {
        let half = 12.1;
        if (py > 40) half -= (py - 40) ** 2 * 0.5;
        return ad(px, cx) < half;
      }
      return false;
    },
  },
  gourd: {
    w: 25, h: 46, rim: [3, 5], cap: { half: 2.2, y0: 0, y1: 6 },
    glass: (px, py, cx) =>
      (inY(py, 3, 6) && ad(px, cx) < 4.2) ||
      (inY(py, 5, 11) && ad(px, cx) < 2.2) ||
      circ(px, py, cx, 16.5, 7.2) ||
      circ(px, py, cx, 33.5, 11.9),
  },
  crystal: {
    w: 27, h: 42, rim: [3, 5], cap: { half: 3.2, y0: 0, y1: 6 },
    glass: (px, py, cx) =>
      (inY(py, 3, 6) && ad(px, cx) < 5.2) ||
      (inY(py, 5, 17) && ad(px, cx) < 3.2) ||
      (py < 41 && ad(px, cx) / 13.3 + Math.abs(py - 28) / 15.5 < 1),
  },
  jug: {
    w: 31, h: 38, rim: [3, 5], cap: { half: 4.2, y0: 0, y1: 6 },
    glass: (px, py, cx) =>
      (inY(py, 3, 6) && ad(px, cx) < 6.2) || (inY(py, 5, 14) && ad(px, cx) < 4.2) || ell(px, py, cx, 25, 15.3, 12.3),
  },
};

export const GLASS = {
  outline: hex('#1b1325'),
  interior: hex('#22304a'),
  wallTop: hex('#eaf6ff'),
  wallL: hex('#cde6f6'),
  wallR: hex('#7d9cc0'),
  wallB: hex('#5c7298'),
  shine: hex('#ffffff'),
};

const CAPS = {
  cork: ['#d49a62', '#a46c3e', '#744628', '#4a2a18'].map(hex),
  metal: ['#eceef6', '#aeb0c4', '#6c6e88', '#40405a'].map(hex),
};

// 4-neighbour erosion: a pixel survives only if up/down/left/right are also set.
export function erode4(src, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (src[i] && src[i - 1] && src[i + 1] && src[i - w] && src[i + w]) out[i] = 1;
    }
  }
  return out;
}

export function buildBottle(shapeName, opts = {}) {
  const S = SHAPES[shapeName];
  const cap = opts.cap || 'cork';
  const rng = mulberry32(opts.seed || 1234);
  const P = 1; // padding for the outline
  const W = S.w + 2 * P;
  const H = S.h + 2 * P;
  const cx = S.w / 2;
  const G = new Uint8Array(W * H); // glass silhouette (wall + interior)
  const C = new Uint8Array(W * H); // cap / cork

  for (let y = 0; y < S.h; y++) {
    for (let x = 0; x < S.w; x++) {
      const px = x + 0.5, py = y + 0.5;
      const i = (y + P) * W + x + P;
      if (S.glass(px, py, cx)) G[i] = 1;
      if (ad(px, cx) < S.cap.half && y >= S.cap.y0 && y <= S.cap.y1) C[i] = 1;
    }
  }

  const inside = new Uint8Array(W * H);
  const sil = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    inside[i] = G[i] && !C[i] ? 1 : 0;
    sil[i] = G[i] || C[i] ? 1 : 0;
  }
  const mask = erode4(inside, W, H);

  const at = (arr, x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : arr[y * W + x]);
  const outline = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (sil[y * W + x]) continue;
      if (at(sil, x - 1, y) || at(sil, x + 1, y) || at(sil, x, y - 1) || at(sil, x, y + 1)) outline[y * W + x] = 1;
    }
  }

  // ---- back layer: empty interior, slightly darker toward the bottom
  const back = new Raster(W, H);
  let maskTop = H, maskBot = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) { maskTop = Math.min(maskTop, y); maskBot = Math.max(maskBot, y); }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!mask[y * W + x]) continue;
      const t = (y - maskTop) / Math.max(1, maskBot - maskTop);
      back.put(x, y, GLASS.interior, 0.28 + 0.2 * t);
    }
  }

  // ---- front layer
  const front = new Raster(W, H);
  const mid = W / 2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (outline[i]) front.put(x, y, GLASS.outline, 1);
      else if (inside[i] && !mask[i]) {
        const rimRow = y - P >= S.rim[0] && y - P <= S.rim[1];
        if (!at(sil, x, y - 1) || (rimRow && y - P === S.rim[0])) front.put(x, y, GLASS.wallTop, 0.82);
        else if (!at(sil, x, y + 1)) front.put(x, y, GLASS.wallB, 0.7);
        else if (x + 0.5 < mid) front.put(x, y, GLASS.wallL, 0.64);
        else front.put(x, y, GLASS.wallR, 0.58);
      }
    }
  }

  // cap
  let capMinX = W, capMaxX = 0, capMinY = H, capMaxY = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (C[y * W + x]) {
    capMinX = Math.min(capMinX, x); capMaxX = Math.max(capMaxX, x);
    capMinY = Math.min(capMinY, y); capMaxY = Math.max(capMaxY, y);
  }
  const waxRamp = opts.wax ? opts.wax.map(hex) : null;
  for (let y = capMinY; y <= capMaxY; y++) {
    for (let x = capMinX; x <= capMaxX; x++) {
      if (!C[y * W + x]) continue;
      let col;
      if (cap === 'metal') {
        const R = CAPS.metal;
        if (y === capMinY || x === capMinX) col = R[0];
        else if (x === capMaxX) col = R[3];
        else col = (y - capMinY) % 2 === 0 ? R[2] : R[1];
      } else if (cap === 'wax' && waxRamp) {
        // cork plug under a wax seal: wax on the top rows, cork inside the neck
        const inNeck = G[y * W + x] && y - P > S.rim[1];
        if (inNeck) col = CAPS.cork[2];
        else if (y === capMinY || x === capMinX) col = waxRamp[0];
        else if (x === capMaxX) col = waxRamp[2];
        else col = waxRamp[1];
      } else {
        const R = CAPS.cork;
        const inGlass = G[y * W + x];
        if (y === capMinY) col = R[0];
        else if (x === capMaxX) col = R[3];
        else if (x === capMinX) col = inGlass ? R[2] : R[0];
        else col = inGlass ? R[2] : rng() < 0.18 ? R[2] : R[1];
      }
      front.put(x, y, col, 1);
    }
  }

  // wax seal: rim covering + drips running down the neck (decoration only)
  if (cap === 'wax' && waxRamp) {
    for (let y = S.rim[0] + P; y <= S.rim[1] + P; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (G[i] && !C[i]) front.put(x, y, y === S.rim[0] + P ? waxRamp[0] : waxRamp[1], 1);
      }
    }
    let rimMinX = W, rimMaxX = 0;
    for (let x = 0; x < W; x++) if (G[(S.rim[1] + P) * W + x]) { rimMinX = Math.min(rimMinX, x); rimMaxX = Math.max(rimMaxX, x); }
    const drips = [rimMinX + 1, Math.round(mid) + 1, rimMaxX - 1];
    drips.forEach((dx, n) => {
      const len = [2, 3, 1][n];
      for (let k = 1; k <= len; k++) {
        const y = S.rim[1] + P + k;
        if (sil[y * W + dx] || outline[y * W + dx]) front.put(dx, y, k === len ? waxRamp[2] : waxRamp[1], 1);
      }
    });
  }

  // highlights (drawn over the liquid so the glass still reads as glass)
  const rows = [];
  let maxWidth = 0;
  for (let y = 0; y < H; y++) {
    let mn = W, mx = -1;
    for (let x = 0; x < W; x++) if (mask[y * W + x]) { mn = Math.min(mn, x); mx = Math.max(mx, x); }
    if (mx >= 0) { rows.push({ y, mn, mx, w: mx - mn + 1 }); maxWidth = Math.max(maxWidth, mx - mn + 1); }
  }
  const body = rows.filter((r) => r.w >= Math.max(3, maxWidth * 0.55));
  const n = body.length;
  for (let j = 0; j < n; j++) {
    const r = body[j];
    if (j >= 2 && j < n * 0.58) {
      front.put(r.mn + 1, r.y, GLASS.shine, 0.55);
      if (j >= n * 0.2 && j < n * 0.45 && r.w > 8) front.put(r.mn + 2, r.y, GLASS.shine, 0.22);
    }
    if (j >= 1 && j <= 3 && r.w > 6) front.put(r.mx - 1, r.y, GLASS.shine, 0.4);
  }
  if (n > 8) {
    const r = body[n - 3];
    front.put(r.mx - 2, r.y, GLASS.shine, 0.3);
  }

  // glow rings (two flat steps) around the opaque silhouette
  const opaque = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) opaque[i] = sil[i] || outline[i] ? 1 : 0;
  const glow = [];
  const R = 4;
  for (let y = -R; y < H + R; y++) {
    for (let x = -R; x < W + R; x++) {
      if (at(opaque, x, y)) continue;
      let best = 99;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        if (at(opaque, x + dx, y + dy)) best = Math.min(best, dx * dx + dy * dy);
      }
      if (best <= 2.3 * 2.3) glow.push(x, y, 1);
      else if (best <= 4.3 * 4.3) glow.push(x, y, 2);
    }
  }

  // base row for the contact shadow
  let baseY = 0, baseX0 = W, baseX1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (sil[y * W + x]) baseY = Math.max(baseY, y);
  for (let x = 0; x < W; x++) if (sil[baseY * W + x]) { baseX0 = Math.min(baseX0, x); baseX1 = Math.max(baseX1, x); }

  return {
    shape: shapeName, w: W, h: H,
    glass: G, cap: C, inside, mask, sil, outline,
    back, front, glow,
    base: { x0: baseX0, x1: baseX1, y: baseY },
    anchorX: Math.floor(W / 2),
  };
}
