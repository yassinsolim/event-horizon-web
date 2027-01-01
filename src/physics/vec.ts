export type Vec3 = [number, number, number];

export const add = (a: Vec3, b: Vec3, s = 1): Vec3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a: Vec3): Vec3 => scale(a, 1 / (length(a) || 1));
/** The part of `a` at right angles to the unit vector `n`. */
export const reject = (a: Vec3, n: Vec3): Vec3 => add(a, n, -dot(a, n));

/** Unit vectors at direction `n` from the centre: outward, toward larger polar angle (south), toward larger azimuth (east). */
export function localFrame(n: Vec3): [Vec3, Vec3, Vec3] {
  const s = Math.max(Math.hypot(n[0], n[1]), 1e-6);
  return [n, [(n[2] * n[0]) / s, (n[2] * n[1]) / s, -s], [-n[1] / s, n[0] / s, 0]];
}

/** Components of `v` along the vectors of `frame`. */
export const into = (frame: [Vec3, Vec3, Vec3], v: Vec3): Vec3 => [dot(frame[0], v), dot(frame[1], v), dot(frame[2], v)];
