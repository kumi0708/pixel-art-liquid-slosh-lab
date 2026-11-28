// Scripted pick-up / wiggle / set-down path (offsets in px from the rest position).
// Segments use smootherstep (6u^5 - 15u^4 + 10u^3); the final drop eases in with u^2.
export const TEST_KEYS = [
  [0.0, 0, 0],
  [0.3, 0, 0],
  [0.58, -23, -17],
  [0.94, 12, -20],
  [1.1, 5, -19],
  [1.95, 5, -19],
  [2.2, 0, 0],
];
export const TEST_DURATION = 2.2;

const smoother = (u) => u * u * u * (u * (u * 6 - 15) + 10);

export function testPathOffset(t) {
  const K = TEST_KEYS;
  if (t <= K[0][0]) return [K[0][1], K[0][2]];
  for (let i = 1; i < K.length; i++) {
    if (t <= K[i][0]) {
      const a = K[i - 1], b = K[i];
      const u = (t - a[0]) / (b[0] - a[0]);
      const e = i === K.length - 1 ? u * u : smoother(u);
      return [a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e];
    }
  }
  const z = K[K.length - 1];
  return [z[1], z[2]];
}
