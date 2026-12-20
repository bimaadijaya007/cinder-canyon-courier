// Deterministic randomness for Cinder Canyon Courier.
// The whole canyon — gate offsets, camp sites, cacti, balloons — is grown from
// one seed with mulberry32, so ?seed=N always rebuilds the same evening and
// the autopilot verification sortie is exactly repeatable.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Small integer hash -> [0,1). Used for per-slice rock shading and river
// sparkle so the renderer never needs Math.random and frames are stable.
export function hash01(n) {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;

// Shortest signed angle from a to b, in (-PI, PI].
export function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function headingDeg(heading) {
  const d = (heading * 180) / Math.PI;
  return ((Math.round(d) % 360) + 360) % 360;
}

export const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export function compassPoint(heading) {
  return COMPASS[Math.round(headingDeg(heading) / 45) % 8];
}
