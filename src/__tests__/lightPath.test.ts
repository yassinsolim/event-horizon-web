import { describe, expect, it } from 'vitest';
import { criticalImpact, horizonRadius, photonOrbitRadius } from '../physics/kerr';
import { lightPath, ringImpact } from '../physics/rays';

const radii = (points: number[]) => Array.from({ length: points.length / 2 }, (_, i) => Math.hypot(points[2 * i], points[2 * i + 1]));

describe('light paths in the diagram', () => {
  it('has the critical impact parameter (3√3/2) r_s without spin', () => {
    expect(criticalImpact(0)).toBeCloseTo((3 * Math.sqrt(3)) / 2, 12);
    // Extreme spin: 2 GM/c² with it and 7 GM/c² against it.
    expect(criticalImpact(1)).toBeCloseTo(1, 12);
    expect(criticalImpact(-1)).toBeCloseTo(3.5, 12);
  });

  it.each([0, 0.5, 0.9, 0.998])('captures inside the critical impact parameter and lets go outside, a* = %f', (spin) => {
    for (const side of [1, -1]) {
      const limit = criticalImpact(side * spin);
      const inside = lightPath(side * limit * 0.999, spin, 12);
      expect(inside.captured).toBe(true);
      expect(Math.min(...radii(inside.points))).toBeLessThan(horizonRadius(spin) * 1.1);
      const outside = lightPath(side * limit * 1.001, spin, 12);
      expect(outside.captured).toBe(false);
      expect(outside.deflection).toBeGreaterThan(Math.PI);
      // It turns around just outside the photon orbit.
      const nearest = Math.min(...radii(outside.points));
      expect(nearest).toBeGreaterThan(photonOrbitRadius(side * spin));
      expect(nearest).toBeLessThan(photonOrbitRadius(side * spin) * 1.15);
    }
  });

  it('comes in from the right at height b', () => {
    const { points } = lightPath(6, 0.5, 200);
    expect(points[0]).toBeGreaterThan(100);
    expect(points[1]).toBeCloseTo(6, 0);
  });

  it.each([0, 0.9])('brings ring light to the eye behind the hole, a* = %f', (spin) => {
    for (const side of [1, -1] as const) {
      const { points, captured } = lightPath(ringImpact(spin, side, 7.4), spin, 12);
      expect(captured).toBe(false);
      const miss = Math.min(...Array.from({ length: points.length / 2 }, (_, i) => Math.hypot(points[2 * i] + 7.4, points[2 * i + 1])));
      expect(miss).toBeLessThan(0.15);
    }
    if (spin === 0) expect(ringImpact(0, 1, 7.4)).toBeCloseTo(-ringImpact(0, -1, 7.4), 9);
  });
});
