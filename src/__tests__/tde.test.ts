import { describe, expect, it } from 'vitest';
import { iscoRadius } from '../physics/kerr';
import { DURATION, Disruption, PIECES, ROCHE, equatorialMotion, tidalRadius, type TdeState } from '../physics/tde';

/** Length of the line of debris. */
function streamLength({ points }: TdeState): number {
  let sum = 0;
  for (let p = 1; p < PIECES; p++) {
    const [a, b] = [(p - 1) * 4, p * 4];
    const [ra, rb] = [Math.exp(points[a + 1]), Math.exp(points[b + 1])];
    sum += Math.hypot(rb * Math.cos(points[b]) - ra * Math.cos(points[a]), rb * Math.sin(points[b]) - ra * Math.sin(points[a]));
  }
  return sum;
}

describe('tidal disruption', () => {
  it('has the Roche tidal radius R (M/m)^(1/3)', () => {
    expect(tidalRadius(1, 1e6)).toBeCloseTo(100, 9);
    // The Sun and a hole of a million Suns: 23.6 r_s.
    expect(tidalRadius(6.957e8 / 2.9532e9, 1e6)).toBeCloseTo(23.56, 1);
    // 3 solar radii, 10⁷ and 5 Suns.
    expect(ROCHE).toBeCloseTo((3 * 6.957e8 * Math.cbrt(2e6)) / 2.9532e10, 2);
  });

  it.each([0, 0.6, 0.998])('goes through its phases in order at a* = %f', (spin) => {
    const event = new Disruption(spin);
    const seen: string[] = [];
    for (let t = 0; t <= DURATION; t += 1) {
      const phase = event.phaseAt(t);
      if (seen.at(-1) !== phase) seen.push(phase);
    }
    expect(seen).toEqual(['approach', 'stretch', 'stream', 'flare', 'disk']);
    expect(Math.abs(event.at(event.torn).r - ROCHE)).toBeLessThan(0.02);
    // No piece falls into the hole.
    for (let t = 0; t <= DURATION; t += 7) expect(event.at(t).points.every((v) => Number.isFinite(v))).toBe(true);
  });

  it('keeps the energy of the star on its geodesic', () => {
    const event = new Disruption(0.6);
    for (const t of [0, 20, 40, 60]) {
      const state = event.at(t);
      const [ut, uphi, ur] = state.star!.u;
      const again = equatorialMotion(state.r, ur, event.L, 0.3);
      expect(again.E).toBeCloseTo(event.energy, 4);
      expect([again.ut, again.uphi]).toEqual([ut, uphi]);
    }
  });

  it('draws the star out into a stream, which settles into a ring outside the ISCO', () => {
    const event = new Disruption(0.6);
    const torn = streamLength(event.at(event.torn));
    expect(torn).toBeCloseTo(2, 1);
    expect(streamLength(event.at(event.closest))).toBeGreaterThan(torn * 2);
    expect(streamLength(event.at(event.shock))).toBeGreaterThan(torn * 8);
    const end = event.at(DURATION);
    expect(end.star).toBeNull();
    expect(end.ring.amount).toBeGreaterThan(0.9);
    expect(end.ring.radius).toBeGreaterThan(iscoRadius(0.6));
  });

  it('flares after the debris collides and fades again', () => {
    const event = new Disruption(0.6);
    const light = Array.from({ length: DURATION + 1 }, (_, t) => event.at(t).flare);
    const peak = light.indexOf(Math.max(...light));
    expect(light[Math.floor(event.shock)]).toBe(0);
    expect(peak).toBeGreaterThan(event.shock);
    expect(light[peak]).toBeCloseTo(1, 2);
    expect(light[DURATION]).toBeLessThan(0.5);
  });

  it('holds still outside the time line', () => {
    const event = new Disruption(0.6);
    expect(event.at(-5)).toEqual(event.at(0));
    expect(event.at(DURATION + 50)).toEqual(event.at(DURATION));
  });
});
