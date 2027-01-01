/**
 * Light paths. These are the equations of the shaders (kerr.glsl, wormhole.glsl), kept here so that they can be
 * tested against known results.
 *
 * In Mino time with u = 1/r and the unit vector n, a Kerr null geodesic is polynomial and has no pole or
 * infinity to step around:
 *
 *   u'' = -(Q + L² - a²) u + (3/2) r_s K u² - 2 a² Q u³        K = Q + (L - a)²
 *   n'' = -(Q + L² + 2 a² n_z²) n + a² n_z ẑ
 *
 * Without spin the first line is the textbook d²u/dφ² = -u + (3/2) r_s u². On top of this the frame turns by
 * ψ' = a (r - a L) / Δ.
 */
import { criticalImpact, horizonRadius } from './kerr';
import type { Vec3 } from './vec';

export interface KerrRay {
  n: Vec3;
  dn: Vec3;
  u: number;
  du: number;
  psi: number;
  L: number;
  Q: number;
  a: number;
}

const accelU = (ray: KerrRay, u: number): number => {
  const { L, Q, a } = ray;
  const K = Q + (L - a) ** 2;
  return u * (-(Q + L * L - a * a) + u * (1.5 * K - u * 2 * a * a * Q));
};

const accelN = (ray: KerrRay, n: Vec3): Vec3 => {
  const a2 = ray.a * ray.a;
  const c = -(ray.Q + ray.L * ray.L + 2 * a2 * n[2] * n[2]);
  return [c * n[0], c * n[1], c * n[2] + a2 * n[2]];
};

/** One fourth-order Runge-Kutta-Nyström step: RK4 for y'' = f(y), which needs three evaluations instead of four. */
export function stepKerrRay(ray: KerrRay, h: number): void {
  const u0 = ray.u;
  const ku1 = accelU(ray, u0);
  const ku2 = accelU(ray, u0 + (h / 2) * ray.du + ((h * h) / 8) * ku1);
  const ku3 = accelU(ray, u0 + h * ray.du + ((h * h) / 2) * ku2);
  const mid: Vec3 = [0, 0, 0];
  const end: Vec3 = [0, 0, 0];
  const kn1 = accelN(ray, ray.n);
  for (let i = 0; i < 3; i++) mid[i] = ray.n[i] + (h / 2) * ray.dn[i] + ((h * h) / 8) * kn1[i];
  const kn2 = accelN(ray, mid);
  for (let i = 0; i < 3; i++) end[i] = ray.n[i] + h * ray.dn[i] + ((h * h) / 2) * kn2[i];
  const kn3 = accelN(ray, end);
  for (let i = 0; i < 3; i++) {
    ray.n[i] += h * ray.dn[i] + ((h * h) / 6) * (kn1[i] + 2 * kn2[i]);
    ray.dn[i] += (h / 6) * (kn1[i] + 4 * kn2[i] + kn3[i]);
  }
  ray.u += h * ray.du + ((h * h) / 6) * (ku1 + 2 * ku2);
  ray.du += (h / 6) * (ku1 + 4 * ku2 + ku3);
  const um = (u0 + ray.u) / 2;
  ray.psi += (h * ray.a * (um - ray.a * ray.L * um * um)) / (1 - um + ray.a * ray.a * um * um);
}

/** A ray coming in from infinity in the equatorial plane with impact parameter b (positive: with the spin). */
export const equatorialRay = (b: number, spin: number): KerrRay => ({
  n: [1, 0, 0], dn: [0, b, 0], u: 0, du: 1, psi: 0, L: b, Q: 0, a: spin / 2,
});

/** Follows the ray until it escapes or reaches the horizon. Returns its total turn in azimuth, or null if captured. */
export function traceKerrRay(ray: KerrRay, step = 0.01, maxSteps = 200_000): number | null {
  const a = ray.a;
  const horizon = 0.5 + Math.sqrt(0.25 - a * a);
  const h = step / Math.sqrt(ray.Q + ray.L * ray.L + 3);
  let angle = 0;
  for (let i = 0; i < maxSteps; i++) {
    const { u } = ray;
    const [x, y] = ray.n;
    const psi = ray.psi;
    stepKerrRay(ray, h);
    const turn = Math.atan2(x * ray.n[1] - y * ray.n[0], x * ray.n[0] + y * ray.n[1]) + ray.psi - psi;
    if (ray.u <= 0) return angle + (turn * u) / (u - ray.u);
    if (ray.u >= 1 / horizon) return null;
    angle += turn;
  }
  return null;
}

export interface LightPath {
  b: number;
  captured: boolean;
  /** Total bend in radians; 0 if captured. */
  deflection: number;
  /** x, y pairs in the equatorial plane. */
  points: number[];
}

/**
 * Light from infinity on the +x side, moving toward -x in the equatorial plane at y = b, seen from above the north
 * pole. Keeps the points within about `reach` of the hole.
 */
export function lightPath(b: number, spin: number, reach: number): LightPath {
  const ray = equatorialRay(b, spin);
  const edge = 1 / horizonRadius(spin);
  const h = 0.01 / Math.sqrt(b * b + 3);
  const points: number[] = [];
  for (;;) {
    stepKerrRay(ray, h);
    if (ray.u >= edge * 0.995) return { b, captured: true, deflection: 0, points };
    if (ray.u <= 0) break;
    const r = 1 / ray.u;
    if (r > 2 * reach) continue;
    const phi = Math.atan2(ray.n[1], ray.n[0]) + ray.psi;
    points.push(r * Math.cos(phi), r * Math.sin(phi));
  }
  const turn = traceKerrRay(equatorialRay(b, spin)) ?? 0;
  return { b, captured: false, deflection: Math.abs(turn) - Math.PI, points };
}

/**
 * Impact parameter of the light that an eye at distance `eye` straight behind the hole sees as an Einstein ring.
 * `side` is 1 for light that passes with the spin, -1 against it.
 */
export function ringImpact(spin: number, side: 1 | -1, eye: number): number {
  /** Distance at which the ray first crosses the axis behind the hole. */
  const crossing = (b: number): number => {
    const ray = equatorialRay(b, spin);
    const h = 0.01 / Math.sqrt(b * b + 3);
    const edge = 1 / horizonRadius(spin);
    let angle = 0;
    for (;;) {
      const { u, psi } = ray;
      const [x, y] = ray.n;
      stepKerrRay(ray, h);
      if (ray.u >= edge) return 0;
      const turn = side * (Math.atan2(x * ray.n[1] - y * ray.n[0], x * ray.n[0] + y * ray.n[1]) + ray.psi - psi);
      if (angle + turn >= Math.PI) return 1 / Math.max(1e-9, u + ((ray.u - u) * (Math.PI - angle)) / turn);
      if (ray.u <= 0) return Infinity;
      angle += turn;
    }
  };
  let lo = criticalImpact(side * spin);
  let hi = lo + 2 * Math.sqrt(eye) + 4;
  for (let i = 0; i < 40; i++) {
    const b = (lo + hi) / 2;
    if (crossing(side * b) < eye) lo = b;
    else hi = b;
  }
  return side * lo;
}

/** Ellis wormhole ds² = -dt² + dl² + (b² + l²) dΩ²: l > 0 is one universe, l < 0 the other. */
export interface EllisRay {
  l: number;
  dl: number;
  phi: number;
  /** Impact parameter, conserved. */
  h: number;
}

export const ellisRadius = (l: number, throat: number): number => Math.sqrt(throat * throat + l * l);

export function stepEllisRay(ray: EllisRay, throat: number, ds: number): void {
  const b2 = throat * throat;
  const h2 = ray.h * ray.h;
  const acc = (l: number) => (h2 * l) / (b2 + l * l) ** 2;
  const rate = (l: number) => ray.h / (b2 + l * l);
  const k1 = acc(ray.l);
  const mid = ray.l + (ds / 2) * ray.dl + ((ds * ds) / 8) * k1;
  const k2 = acc(mid);
  const end = ray.l + ds * ray.dl + ((ds * ds) / 2) * k2;
  const k3 = acc(end);
  ray.phi += (ds / 6) * (rate(ray.l) + 4 * rate(mid) + rate(end));
  ray.l += ds * ray.dl + ((ds * ds) / 6) * (k1 + 2 * k2);
  ray.dl += (ds / 6) * (k1 + 4 * k2 + k3);
}
