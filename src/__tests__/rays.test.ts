import { describe, expect, it } from 'vitest';
import { ellisRadius, equatorialRay, stepEllisRay, stepKerrRay, traceKerrRay, type EllisRay } from '../physics/rays';
import { dot, length } from '../physics/vec';

/** Smallest |b| that escapes, by bisection. */
function criticalImpact(spin: number, sign: 1 | -1): number {
  let lo = 0;
  let hi = 6;
  for (let i = 0; i < 40; i++) {
    const b = (lo + hi) / 2;
    if (traceKerrRay(equatorialRay(sign * b, spin), 0.02) === null) lo = b;
    else hi = b;
  }
  return hi;
}

/** Equatorial critical impact parameter in closed form: b = ±6M cos(arccos(∓a*)/3) - a. */
const exactImpact = (spin: number, sign: 1 | -1) => 3 * Math.cos(Math.acos(-sign * spin) / 3) - (sign * spin) / 2;

describe('light around a black hole', () => {
  it('casts a Schwarzschild shadow of radius (3√3/2) r_s', () => {
    expect(criticalImpact(0, 1)).toBeCloseTo((3 * Math.sqrt(3)) / 2, 5);
  });

  it.each([0.3, 0.6, 0.9, 0.998])('matches the exact Kerr shadow edges at a* = %f', (spin) => {
    expect(criticalImpact(spin, 1)).toBeCloseTo(exactImpact(spin, 1), 4);
    expect(criticalImpact(spin, -1)).toBeCloseTo(exactImpact(spin, -1), 4);
  });

  it('bends weak light by 2 r_s/b plus the known higher-order terms', () => {
    for (const b of [200, 1000]) {
      const bend = traceKerrRay(equatorialRay(b, 0), 0.005)! - Math.PI;
      expect(bend).toBeCloseTo(2 / b + (15 * Math.PI) / (16 * b * b) + 16 / (3 * b ** 3), 7);
    }
  });

  it('bends light more against the spin than along it', () => {
    const turn = (b: number) => Math.abs(traceKerrRay(equatorialRay(b, 0.9))!);
    expect(turn(-5)).toBeGreaterThan(turn(5));
  });

  it('circles at the photon sphere', () => {
    const b = (3 * Math.sqrt(3)) / 2;
    const ray = { ...equatorialRay(b, 0), u: 2 / 3, du: 0 };
    for (let i = 0; i < 200; i++) stepKerrRay(ray, 0.02 / b);
    expect(ray.u).toBeCloseTo(2 / 3, 9);
  });

  it('keeps n a unit vector and the first integrals constant off the equator', () => {
    const [L, Q, a] = [1.7, 4.2, 0.45];
    const K = Q + (L - a) ** 2;
    const U = (u: number) => (1 + a * a * u * u - a * L * u * u) ** 2 - (1 - u + a * a * u * u) * K * u * u;
    const n: [number, number, number] = [0.8, 0, 0.6];
    const dphi = L / 0.8;
    const dtheta = Math.sqrt(Q + a * a * 0.36 - (L * L * 0.36) / 0.64);
    const ray = { n, dn: [-0.6 * -dtheta, dphi, 0.8 * -dtheta] as [number, number, number], u: 0.1, du: Math.sqrt(U(0.1)), psi: 0, L, Q, a };
    for (let i = 0; i < 100 && ray.u > 0 && ray.u < 1; i++) {
      stepKerrRay(ray, 0.01);
      expect(length(ray.n)).toBeCloseTo(1, 7);
      expect(ray.n[0] * ray.dn[1] - ray.n[1] * ray.dn[0]).toBeCloseTo(L, 7);
      expect(dot(ray.dn, ray.dn)).toBeCloseTo(Q + L * L + a * a * ray.n[2] ** 2, 6);
      expect(ray.du ** 2).toBeCloseTo(U(ray.u), 6);
    }
  });

  it('converges at fourth order', () => {
    const at = (step: number) => traceKerrRay(equatorialRay(4, 0.5), step)!;
    const best = at(0.002);
    // The escape angle is interpolated linearly, so compare the state at a fixed parameter instead.
    const u = (n: number) => {
      const ray = equatorialRay(4, 0.5);
      for (let i = 0; i < n; i++) stepKerrRay(ray, 0.4 / n);
      return ray.u;
    };
    const ref = u(4096);
    expect(Math.abs(u(8) - ref) / Math.abs(u(16) - ref)).toBeGreaterThan(12);
    expect(at(0.07)).toBeCloseTo(best, 2);
  });
});

describe('Ellis wormhole', () => {
  const b = 2;
  const run = (ray: EllisRay, until: (r: EllisRay) => boolean) => {
    for (let i = 0; i < 1e6 && !until(ray); i++) stepEllisRay(ray, b, 0.01);
    return ray;
  };

  it('joins two flat sides with a smooth throat of radius b', () => {
    expect(ellisRadius(0, b)).toBe(b);
    expect(ellisRadius(-3, b)).toBe(ellisRadius(3, b));
    const slope = (l: number) => (ellisRadius(l + 1e-6, b) - ellisRadius(l - 1e-6, b)) / 2e-6;
    expect(slope(0)).toBeCloseTo(0, 9);
    expect(slope(1e4)).toBeCloseTo(1, 6);
    expect(slope(-1e4)).toBeCloseTo(-1, 6);
  });

  it('carries light with h < b through, and turns light with h > b back', () => {
    const through = run({ l: 20, dl: -Math.sqrt(1 - (1.5 / ellisRadius(20, b)) ** 2), phi: 0, h: 1.5 }, (r) => Math.abs(r.l) > 20.001);
    expect(through.l).toBeLessThan(-20);
    const back = run({ l: 20, dl: -Math.sqrt(1 - (2.5 / ellisRadius(20, b)) ** 2), phi: 0, h: 2.5 }, (r) => Math.abs(r.l) > 20.001);
    expect(back.l).toBeGreaterThan(20);
  });

  it('crosses from one chart to the other without a jump, and mirrors exactly', () => {
    const h = 1.2;
    const ray: EllisRay = { l: 0, dl: -Math.sqrt(1 - (h / b) ** 2), phi: 0, h };
    const mirror: EllisRay = { ...ray, dl: -ray.dl };
    for (let i = 0; i < 1000; i++) {
      const before = { ...ray };
      stepEllisRay(ray, b, 0.01);
      stepEllisRay(mirror, b, 0.01);
      expect(Math.abs(ray.l - before.l)).toBeLessThan(0.0101);
      expect(Math.abs(ray.dl - before.dl)).toBeLessThan(0.01);
      expect(mirror.l).toBeCloseTo(-ray.l, 12);
      expect(mirror.phi).toBeCloseTo(ray.phi, 12);
      // Null condition: dl² + h²/r² = 1.
      expect(ray.dl ** 2 + (h / ellisRadius(ray.l, b)) ** 2).toBeCloseTo(1, 9);
    }
  });
});
