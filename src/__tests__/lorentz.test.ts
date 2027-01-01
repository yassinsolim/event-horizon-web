import { describe, expect, it } from 'vitest';
import { BinaryProbe } from '../physics/binary';
import { EllisProbe } from '../physics/ellisProbe';
import { dopplerFactor } from '../physics/kerr';
import { KerrProbe } from '../physics/kerrProbe';
import { boostFactor, limitBeta, lorentzGamma, toMovingFrame, toRestFrame } from '../physics/lorentz';
import { dot, length, normalize, scale, type Vec3 } from '../physics/vec';

const BETA: Vec3 = [0.5, -0.3, 0.4];
/** Directions spread evenly over the sphere. */
const sphere = Array.from({ length: 4000 }, (_, i): Vec3 => {
  const z = 1 - (2 * i + 1) / 4000;
  const s = Math.sqrt(1 - z * z);
  return [s * Math.cos(i * 2.399963), s * Math.sin(i * 2.399963), z];
});

describe('the view of a moving observer', () => {
  it('is unchanged at rest', () => {
    for (const dir of sphere.slice(0, 50)) {
      toMovingFrame([0, 0, 0], dir).forEach((v, i) => expect(v).toBeCloseTo(dir[i], 14));
      expect(boostFactor([0, 0, 0], dir)).toBe(1);
    }
  });

  it.each([0.1, 0.5, 0.85])('moves light forward by the aberration formula at %f c', (speed) => {
    for (const cos of [-0.9, -0.3, 0, 0.6, 0.95]) {
      const seen = toMovingFrame([0, 0, speed], [Math.sqrt(1 - cos * cos), 0, cos]);
      expect(seen[2]).toBeCloseTo((cos + speed) / (1 + speed * cos), 12);
      expect(seen[2]).toBeGreaterThan(cos);
    }
  });

  it('packs half of an even sky into a cone of cos θ = β ahead', () => {
    const heading = normalize(BETA);
    const ahead = sphere.filter((dir) => dot(toMovingFrame(BETA, dir), heading) > length(BETA)).length;
    expect(ahead / sphere.length).toBeCloseTo(0.5, 2);
  });

  it('comes back after the inverse boost', () => {
    for (const dir of sphere.slice(0, 200)) {
      toRestFrame(BETA, toMovingFrame(BETA, dir)).forEach((v, i) => expect(v).toBeCloseTo(dir[i], 12));
    }
  });

  it('shifts frequencies by D = 1 / (γ (1 - β·n)), and the inverse boost undoes it', () => {
    expect(boostFactor([0.6, 0, 0], [1, 0, 0])).toBeCloseTo(2, 12);
    expect(boostFactor([0.6, 0, 0], [-1, 0, 0])).toBeCloseTo(0.5, 12);
    expect(boostFactor([0.6, 0, 0], [0, 1, 0])).toBeCloseTo(0.8, 12);
    for (const seen of sphere.slice(0, 50)) {
      const cos = dot(BETA, seen) / length(BETA);
      expect(boostFactor(BETA, seen)).toBeCloseTo(dopplerFactor(length(BETA), cos), 12);
      expect(boostFactor(BETA, seen) * boostFactor(scale(BETA, -1), toRestFrame(BETA, seen))).toBeCloseTo(1, 12);
    }
  });

  it('keeps the size of the sky: patches seen grow by D² and still cover one sphere', () => {
    const mean = sphere.reduce((sum, seen) => sum + boostFactor(BETA, seen) ** 2, 0) / sphere.length;
    expect(mean).toBeCloseTo(1, 2);
  });

  it('stays finite for a ship at the horizon', () => {
    expect(lorentzGamma(limitBeta([-1, 0, 0]))).toBeLessThan(8);
    expect(limitBeta(BETA)).toEqual(BETA);
  });
});

describe('the local velocity of the ship', () => {
  it('has the size of the speed readout and the direction of travel', () => {
    const kerr = new KerrProbe(0.9, 8, 0.3);
    kerr.burn(0.1, -0.2, 0.1);
    for (let i = 0; i < 20; i++) {
      kerr.step(1);
      expect(length(kerr.beta)).toBeCloseTo(kerr.readout().speed, 8);
    }
    const ellis = new EllisProbe(2, 12);
    ellis.burn(0.1, -0.4, 0.2);
    ellis.step(3);
    expect(length(ellis.beta)).toBeCloseTo(ellis.readout().speed, 10);
    const binary = new BinaryProbe(0, [16, 0, 0]);
    expect(binary.beta[2]).toBeCloseTo(binary.readout().speed, 10);
  });

  it('points east on a prograde orbit, inward in a fall and north after a tilt', () => {
    const orbit = new KerrProbe(0.5, 8);
    expect(orbit.beta[0]).toBeCloseTo(0, 6);
    expect(orbit.beta[2]).toBeGreaterThan(0.2);
    orbit.burn(0, -0.3, 0.2);
    expect(orbit.beta[0]).toBeLessThan(-0.2);
    expect(orbit.beta[1]).toBeLessThan(-0.1);
  });
});
