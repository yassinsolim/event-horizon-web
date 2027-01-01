import { M } from './kerr';
import { MAX_RANGE, type Probe, type ProbeReadout, type ProbeStatus } from './probe';
import { add, cross, dot, into, length, localFrame, normalize, reject, scale, type Vec3 } from './vec';

/** Schwarzschild radii of the two holes. Together they make 1, the unit of length. */
export const BINARY_RS = [0.58, 0.42] as const;
export const START_SEPARATION = 6.4;
/** The quadrupole formula has no meaning once the holes touch, so the merger starts here. */
export const MERGER_SEPARATION = 1.25;
const RINGDOWN = 45;
const REST = 90;

const M1 = BINARY_RS[0] / 2;
const M2 = BINARY_RS[1] / 2;

/** Time to merge from separation `a` on a circular orbit (Peters 1964). */
export const mergerTime = (a: number): number => (5 * a ** 4) / (256 * M1 * M2 * M);

const PHASE_0 = (8 / 5) * mergerTime(START_SEPARATION) * Math.sqrt(M / START_SEPARATION ** 3);
const T_MERGE = mergerTime(START_SEPARATION) - mergerTime(MERGER_SEPARATION);
export const CYCLE = T_MERGE + RINGDOWN + REST;

export interface BinaryState {
  separation: number;
  phase: number;
  /** Orbital angular velocity; gravitational waves come at twice this. */
  omega: number;
  /** Wave strain relative to the peak. */
  strain: number;
  merged: boolean;
  positions: [Vec3, Vec3];
}

/** The pair at time `t` of an endless cycle: inspiral by gravitational radiation, merger, ringdown, restart. */
export function binaryAt(t: number): BinaryState {
  const time = ((t % CYCLE) + CYCLE) % CYCLE;
  const merged = time >= T_MERGE;
  const left = merged ? mergerTime(MERGER_SEPARATION) : mergerTime(START_SEPARATION) - time;
  const ratio = left / mergerTime(START_SEPARATION);
  const a = START_SEPARATION * ratio ** 0.25;
  const peak = Math.sqrt(M / MERGER_SEPARATION ** 3);
  const since = time - T_MERGE;
  // The dominant quasi-normal mode of a non-spinning hole: ω M = 0.374 - 0.089 i.
  const omega = merged ? 0.374 / M / 2 : Math.sqrt(M / a ** 3);
  const strain = merged ? Math.exp((-0.089 / M) * since) : (omega / peak) ** (2 / 3);
  const phase = PHASE_0 * (1 - ratio ** 0.625) + (merged ? omega * since : 0);
  const separation = merged ? 0 : a;
  const c = Math.cos(phase);
  const s = Math.sin(phase);
  return {
    separation, phase, omega, strain, merged,
    positions: [
      [c * separation * BINARY_RS[1], s * separation * BINARY_RS[1], 0],
      [-c * separation * BINARY_RS[0], -s * separation * BINARY_RS[0], 0],
    ],
  };
}

/**
 * A ship near the pair. There is no exact metric for two holes, so this is an approximation: each pulls with the
 * Paczyński-Wiita potential -GM/(r - r_s), and clocks follow the weak-field rate √(1 - Σ r_s/r - v²).
 */
export class BinaryProbe implements Probe {
  status: ProbeStatus = 'flying';
  tau = 0;
  v: Vec3 = [0, 0, 0];

  /** `t` is shared with the pair's own clock. */
  constructor(public t: number, public x: Vec3) {
    this.setCircular(cross([0, 0, 1], normalize(x)));
  }

  clone(): BinaryProbe {
    const copy = Object.create(BinaryProbe.prototype) as BinaryProbe;
    return Object.assign(copy, this, { x: [...this.x], v: [...this.v] });
  }

  get n(): Vec3 {
    return normalize(this.x);
  }

  get heading(): Vec3 {
    return normalize(this.v);
  }

  private rate(): number {
    const { positions } = binaryAt(this.t);
    const depth = positions.reduce((sum, p, i) => sum + BINARY_RS[i] / length(add(this.x, p, -1)), 0);
    return Math.sqrt(Math.max(1e-6, 1 - depth - dot(this.v, this.v)));
  }

  readout(): ProbeReadout {
    const dilation = 1 / this.rate();
    return { r: length(this.x), speed: length(this.v), dilation, redshift: dilation - 1 };
  }

  get beta(): Vec3 {
    return into(localFrame(this.n), this.v);
  }

  private acceleration(x: Vec3, t: number): Vec3 {
    const { positions } = binaryAt(t);
    return positions.reduce<Vec3>((sum, p, i) => {
      const d = add(x, p, -1);
      const r = length(d);
      return add(sum, d, -BINARY_RS[i] / 2 / (r * Math.max(r - BINARY_RS[i], 0.05) ** 2));
    }, [0, 0, 0]);
  }

  step(dt: number): void {
    const steps = Math.ceil(dt / 0.05);
    const h = dt / steps;
    for (let i = 0; i < steps && this.status === 'flying'; i++) {
      const { x, v, t } = this;
      const k1 = this.acceleration(x, t);
      const v2 = add(v, k1, h / 2);
      const k2 = this.acceleration(add(x, v, h / 2), t + h / 2);
      const v3 = add(v, k2, h / 2);
      const k3 = this.acceleration(add(x, v2, h / 2), t + h / 2);
      const v4 = add(v, k3, h);
      const k4 = this.acceleration(add(x, v3, h), t + h);
      this.x = add(x, add(add(add(v, v2, 2), v3, 2), v4), h / 6);
      this.v = this.limit(add(v, add(add(add(k1, k2, 2), k3, 2), k4), h / 6));
      this.t += h;
      this.tau += h * this.rate();
      const { positions } = binaryAt(this.t);
      if (positions.some((p, j) => length(add(this.x, p, -1)) <= BINARY_RS[j] * 1.02)) this.status = 'captured';
      else if (length(this.x) > MAX_RANGE) this.status = 'lost';
    }
  }

  private limit(v: Vec3): Vec3 {
    const speed = length(v);
    return speed > 0.98 ? scale(v, 0.98 / speed) : v;
  }

  burn(prograde: number, radial: number, normal: number): void {
    const out = this.n;
    const along = normalize(reject(this.v, out));
    this.v = this.limit(add(add(add(this.v, along, prograde), out, radial), cross(out, along), normal));
  }

  private setCircular(along: Vec3): void {
    const r = length(this.x);
    this.v = scale(normalize(reject(along, this.n)), Math.sqrt((M * r) / (r - 1) ** 2));
  }

  circularize(): string {
    const along = length(reject(this.v, this.n)) > 1e-6 ? this.v : cross([0, 0, 1], this.n);
    const limit = Math.max(6, binaryAt(this.t).separation * 2.2);
    const moved = length(this.x) < limit;
    if (moved) this.x = scale(this.n, limit);
    this.setCircular(along);
    const r = length(this.x).toFixed(1);
    return moved ? `Too close to the pair. Raised to a circular orbit at ${r} r\u209b.` : `Circular orbit around the pair at ${r} r\u209b.`;
  }

  slingshot(): string {
    const along = normalize(reject(this.v, this.n));
    const target = Math.max(3.5, binaryAt(this.t).separation * 1.5);
    if (length(this.x) < target * 1.6) this.x = scale(this.n, target * 1.6);
    const r = length(this.x);
    const energy = 0.02;
    const speedAt = (d: number) => Math.sqrt(2 * (energy + M / (d - 1)));
    const speed = speedAt(r);
    const tangential = (target * speedAt(target)) / r;
    this.v = add(scale(along, tangential), this.n, -Math.sqrt(Math.max(0, speed * speed - tangential * tangential)));
    return `Slingshot: closest approach near ${target.toFixed(1)} r\u209b, then out.`;
  }
}
