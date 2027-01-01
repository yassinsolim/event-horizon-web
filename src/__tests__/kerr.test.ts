import { describe, expect, it } from 'vitest';
import {
  C, G, M, SOLAR_MASS, circularUt, diskRedshift, dopplerFactor, horizonRadius, iscoRadius, marginallyBoundRadius, orbitalOmega,
  photonOrbitRadius, schwarzschildRadius, staticClockRate, zamo,
} from '../physics/kerr';

describe('radii', () => {
  it('gives the Sun a Schwarzschild radius of 2.95 km, in proportion to mass', () => {
    expect(schwarzschildRadius(SOLAR_MASS)).toBeCloseTo(2953.3, 0);
    expect(schwarzschildRadius(2 * SOLAR_MASS)).toBeCloseTo((4 * G * SOLAR_MASS) / C ** 2, 6);
  });

  it('matches the known limits without spin', () => {
    expect(horizonRadius(0)).toBe(1);
    expect(iscoRadius(0)).toBeCloseTo(3, 12);
    expect(photonOrbitRadius(0)).toBeCloseTo(1.5, 12);
    expect(marginallyBoundRadius(0)).toBe(2);
  });

  it('matches the extreme Kerr limits', () => {
    expect(iscoRadius(1)).toBeCloseTo(0.5, 6);
    expect(iscoRadius(-1)).toBeCloseTo(4.5, 6);
    expect(photonOrbitRadius(1)).toBeCloseTo(0.5, 6);
    expect(photonOrbitRadius(-1)).toBeCloseTo(2, 6);
    expect(iscoRadius(0.998) / M).toBeCloseTo(1.237, 3); // Thorne's limit
  });

  it('shrinks the ISCO with prograde spin, grows it with retrograde spin, and keeps the radii in order', () => {
    let last = Infinity;
    let lastRetro = 0;
    for (let i = 0; i <= 998; i++) {
      const spin = i / 1000;
      const isco = iscoRadius(spin);
      const retro = iscoRadius(-spin);
      expect(isco).toBeLessThan(last);
      expect(retro).toBeGreaterThan(lastRetro);
      expect(horizonRadius(spin)).toBeLessThan(photonOrbitRadius(spin));
      expect(photonOrbitRadius(spin)).toBeLessThan(marginallyBoundRadius(spin));
      expect(marginallyBoundRadius(spin)).toBeLessThan(isco);
      last = isco;
      lastRetro = retro;
    }
  });
});

describe('clocks and light', () => {
  it('follows √(1 - r_s/r) for a static clock, and √(1 - 3r_s/2r) in orbit', () => {
    expect(staticClockRate(4 / 3)).toBeCloseTo(0.5, 12);
    expect(staticClockRate(1)).toBe(0);
    for (const r of [3, 5, 10, 100]) expect(1 / circularUt(r, 0)).toBeCloseTo(Math.sqrt(1 - 1.5 / r), 12);
  });

  it('obeys Kepler\u2019s third law exactly without spin', () => {
    for (const r of [3, 10, 50]) expect(orbitalOmega(r, 0) ** 2 * r ** 3).toBeCloseTo(M, 12);
  });

  it('reproduces the Doppler identities', () => {
    for (const beta of [0.1, 0.5, 0.9]) {
      expect(dopplerFactor(beta, 1)).toBeCloseTo(Math.sqrt((1 + beta) / (1 - beta)), 12);
      expect(dopplerFactor(beta, 1) * dopplerFactor(beta, -1)).toBeCloseTo(1, 12);
      expect(dopplerFactor(beta, 0)).toBeCloseTo(Math.sqrt(1 - beta * beta), 12);
    }
  });

  it('factors disk redshift into gravity times Doppler for an edge-on orbit', () => {
    // Photon emitted along the motion: local speed β = √(M/(r - 2M)), impact parameter b = r/√(1 - 1/r).
    for (const r of [3, 6, 20]) {
      const beta = Math.sqrt(M / (r - 1));
      const b = r / staticClockRate(r);
      expect(diskRedshift(r, 0, b)).toBeCloseTo(staticClockRate(r) * dopplerFactor(beta, 1), 10);
      expect(diskRedshift(r, 0, -b)).toBeCloseTo(staticClockRate(r) * dopplerFactor(beta, -1), 10);
    }
  });

  it('drags frames along with the spin and stops clocks at the horizon', () => {
    expect(zamo(5, 0, 0)).toEqual({ alpha: staticClockRate(5), omega: 0 });
    expect(zamo(5, 0, 0.9).omega).toBeGreaterThan(0);
    expect(zamo(horizonRadius(0.9) + 1e-9, 0, 0.9).alpha).toBeLessThan(1e-3);
    // Far away: ω → 2J/r³.
    expect(zamo(1000, 0, 0.8).omega).toBeCloseTo((2 * 0.8 * M * M) / 1000 ** 3, 14);
  });
});
