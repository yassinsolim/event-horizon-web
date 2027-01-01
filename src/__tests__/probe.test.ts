import { describe, expect, it } from 'vitest';
import { BINARY_RS, BinaryProbe, CYCLE, START_SEPARATION, binaryAt, mergerTime } from '../physics/binary';
import { EllisProbe } from '../physics/ellisProbe';
import { M, circularUt, iscoRadius, orbitalOmega, staticClockRate } from '../physics/kerr';
import { KerrProbe } from '../physics/kerrProbe';
import { length } from '../physics/vec';

describe('ship around a Kerr black hole', () => {
  it.each([[0, 6], [0.5, 6], [0.9, 3], [0.998, 1.5]])('holds the exact circular orbit at a* = %f, r = %f', (spin, r) => {
    const probe = new KerrProbe(spin, r);
    expect(probe.readout().dilation).toBeCloseTo(circularUt(r, spin), 7);
    const period = (2 * Math.PI) / orbitalOmega(r, spin);
    for (let i = 0; i < 200; i++) probe.step(period / 200);
    expect(probe.r).toBeCloseTo(r, 4);
    const angle = Math.atan2(probe.s[1], probe.s[0]) - Math.atan2(0, 1);
    expect(angle).toBeCloseTo(0, 3);
    expect(probe.tau).toBeCloseTo(period / circularUt(r, spin), 4);
    expect(probe.t / period).toBeCloseTo(1, 6);
  });

  it('measures the textbook orbital speed √(M/(r - 2M)) without spin', () => {
    for (const r of [3, 5, 12]) expect(new KerrProbe(0, r).readout().speed).toBeCloseTo(Math.sqrt(M / (r - 1)), 7);
  });

  it('keeps energy, angular momentum, Carter\u2019s constant and the mass shell on an eccentric, tilted orbit', () => {
    const probe = new KerrProbe(0.8, 9, 0.6);
    probe.burn(-0.06, 0.05, 0.02);
    const { E, L } = probe;
    const carter = probe.carter();
    for (let i = 0; i < 4000; i++) probe.step(0.5);
    expect(probe.status).toBe('flying');
    expect(probe.E).toBe(E);
    expect(probe.L).toBeCloseTo(L, 6);
    expect(probe.carter() / carter).toBeCloseTo(1, 5);
    expect(probe.hamiltonian).toBeCloseTo(-0.5, 7);
  });

  it('stays on a tilted orbit of constant radius', () => {
    const probe = new KerrProbe(0.9, 7, 0.9);
    let highest = 0;
    for (let i = 0; i < 1000; i++) {
      probe.step(0.5);
      expect(Math.abs(probe.r - 7)).toBeLessThan(0.01);
      highest = Math.max(highest, Math.abs(probe.s[2]));
    }
    expect(highest).toBeGreaterThan(5);
  });

  it('keeps the 4-velocity timelike through burns and raises the orbit with a prograde burn', () => {
    const probe = new KerrProbe(0.9, 8);
    for (let i = 0; i < 10; i++) probe.burn(0.005, 0, 0);
    expect(probe.hamiltonian).toBeCloseTo(-0.5, 10);
    let farthest = 0;
    for (let i = 0; i < 800; i++) {
      probe.step(0.5);
      farthest = Math.max(farthest, probe.r);
    }
    expect(farthest).toBeGreaterThan(9);
  });

  it('falls through the horizon in finite ship time while the far clock runs away', () => {
    const probe = new KerrProbe(0, 4);
    probe.burn(-0.43, 0, 0);
    for (let i = 0; i < 2000 && probe.status === 'flying'; i++) probe.step(0.05);
    expect(probe.status).toBe('captured');
    expect(probe.tau).toBeLessThan(20);
    expect(probe.t).toBeGreaterThan(probe.tau * 1.5);
    expect(probe.s.every(Number.isFinite)).toBe(true);
  });

  it('circularizes outside the ISCO even when asked from inside', () => {
    const probe = new KerrProbe(0, 3.2);
    probe.burn(-0.1, 0, 0);
    while (probe.r > 2.4) probe.step(0.1);
    probe.circularize();
    expect(probe.r).toBeGreaterThan(iscoRadius(0));
    const r = probe.r;
    for (let i = 0; i < 500; i++) probe.step(0.5);
    expect(Math.abs(probe.r - r)).toBeLessThan(0.02);
  });

  it.each([0, 0.6, 0.95])('slings past the hole at the promised distance and leaves, a* = %f', (spin) => {
    const probe = new KerrProbe(spin, 9, 0.2);
    const promised = Number(/approach ([\d.]+)/.exec(probe.slingshot())![1]);
    let nearest = Infinity;
    for (let i = 0; i < 5000 && probe.status === 'flying'; i++) {
      probe.step(0.1);
      nearest = Math.min(nearest, probe.r);
    }
    expect(nearest).toBeCloseTo(promised, 1);
    expect(probe.status).not.toBe('captured');
    expect(probe.r).toBeGreaterThan(30);
  });
});

describe('ship near the wormhole', () => {
  it('flies through the throat with energy and angular momentum conserved', () => {
    const probe = new EllisProbe(2, 12);
    probe.slingshot();
    const { energy } = probe;
    const J = length(probe.angularMomentum);
    for (let i = 0; i < 600; i++) probe.step(0.1);
    expect(probe.l).toBeLessThan(-10);
    expect(probe.energy).toBeCloseTo(energy, 8);
    expect(length(probe.angularMomentum)).toBeCloseTo(J, 8);
  });

  it('only dilates time by speed', () => {
    const probe = new EllisProbe(2, 12);
    probe.burn(0, -0.5, 0);
    const { speed, dilation } = probe.readout();
    expect(dilation).toBeCloseTo(1 / Math.sqrt(1 - speed * speed), 10);
  });
});

describe('binary', () => {
  it('follows the Peters inspiral: a⁴ falls linearly, and the phase integrates the frequency', () => {
    const t = 300;
    const a = binaryAt(t).separation;
    expect(mergerTime(START_SEPARATION) - mergerTime(a)).toBeCloseTo(t, 6);
    const h = 1e-3;
    expect((binaryAt(t + h).phase - binaryAt(t - h).phase) / (2 * h)).toBeCloseTo(binaryAt(t).omega, 6);
  });

  it('chirps upward, merges, rings down and repeats, about its centre of mass', () => {
    let last = 0;
    let merged = false;
    for (let t = 0; t < CYCLE - 1; t += 1) {
      const s = binaryAt(t);
      if (!s.merged) {
        expect(merged).toBe(false);
        expect(s.omega).toBeGreaterThan(last);
        last = s.omega;
        expect(length([0, 1, 2].map((i) => s.positions[0][i] * BINARY_RS[0] + s.positions[1][i] * BINARY_RS[1]) as [number, number, number])).toBeCloseTo(0, 12);
      }
      merged = s.merged;
    }
    expect(merged).toBe(true);
    expect(binaryAt(CYCLE + 5)).toEqual(binaryAt(5));
  });

  it('keeps the ship in orbit around the pair, with its clock slow', () => {
    const probe = new BinaryProbe(0, [16, 0, 0]);
    for (let i = 0; i < 600; i++) probe.step(0.5);
    expect(probe.status).toBe('flying');
    expect(Math.abs(length(probe.x) - 16)).toBeLessThan(2.5);
    expect(probe.tau).toBeLessThan(300 * staticClockRate(20));
  });
});
