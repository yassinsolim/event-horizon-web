import { M, horizonRadius, iscoRadius, marginallyBoundRadius, zamo } from './kerr';
import { MAX_RANGE, type Probe, type ProbeReadout, type ProbeStatus } from './probe';
import { add, cross, length, normalize, reject, scale, type Vec3 } from './vec';

/** Position x, y, z and covariant momentum p_x, p_y, p_z per unit mass. */
type State = [number, number, number, number, number, number];

/**
 * A ship in free fall around a Kerr black hole.
 *
 * The state is in Kerr-Schild Cartesian coordinates, where the metric is g = η + f l l. Unlike Boyer-Lindquist they
 * have no singularity at the horizon or on the axis, so the ship can cross the horizon. RK4 integrates Hamilton's
 * equations of H = ½ g^{μν} p_μ p_ν, with energy E = -p_t exactly conserved between burns.
 */
export class KerrProbe implements Probe {
  status: ProbeStatus = 'flying';
  tau = 0;
  t = 0;
  s: State = [0, 0, 0, 0, 0, 0];
  E = 1;
  readonly a: number;

  constructor(readonly spin: number, r: number, inclination = 0) {
    this.a = spin * M;
    const x = Math.sqrt(r * r + this.a * this.a);
    this.s = [x, 0, 0, 0, 0, 0];
    this.setCircular([0, Math.cos(inclination), Math.sin(inclination)]);
  }

  clone(): KerrProbe {
    const copy = Object.create(KerrProbe.prototype) as KerrProbe;
    return Object.assign(copy, this, { s: [...this.s] });
  }

  private radius(x: number, y: number, z: number): number {
    const a2 = this.a * this.a;
    const q = x * x + y * y + z * z - a2;
    return Math.sqrt((q + Math.sqrt(q * q + 4 * a2 * z * z)) / 2);
  }

  /** f and the spatial part of l (l_t = 1). */
  private field(x: number, y: number, z: number): [number, number, number, number] {
    const { a } = this;
    const r = this.radius(x, y, z);
    const q = r * r + a * a;
    return [(2 * M * r ** 3) / (r ** 4 + a * a * z * z), (r * x + a * y) / q, (r * y - a * x) / q, z / r];
  }

  /** ½ f (l^μ p_μ)², the only part of H that depends on position, with its sign flipped. */
  private potential(x: number, y: number, z: number, p: State): number {
    const [f, lx, ly, lz] = this.field(x, y, z);
    const S = this.E + lx * p[3] + ly * p[4] + lz * p[5];
    return (f * S * S) / 2;
  }

  private derivative(s: State): State {
    const [x, y, z, px, py, pz] = s;
    const [f, lx, ly, lz] = this.field(x, y, z);
    const fS = f * (this.E + lx * px + ly * py + lz * pz);
    // Central differences: the error, near 1e-10, is below that of the time step.
    const e = 1e-5 * Math.max(1, Math.hypot(x, y, z));
    const d = (ax: number, ay: number, az: number) =>
      (this.potential(x + ax * e, y + ay * e, z + az * e, s) - this.potential(x - ax * e, y - ay * e, z - az * e, s)) / (2 * e);
    return [px - fS * lx, py - fS * ly, pz - fS * lz, d(1, 0, 0), d(0, 1, 0), d(0, 0, 1)];
  }

  /** Contravariant 4-velocity (u^t, u^x, u^y, u^z). */
  velocity(): [number, number, number, number] {
    const [x, y, z, px, py, pz] = this.s;
    const [f, lx, ly, lz] = this.field(x, y, z);
    const fS = f * (this.E + lx * px + ly * py + lz * pz);
    return [this.E + fS, px - fS * lx, py - fS * ly, pz - fS * lz];
  }

  private setVelocity(u: readonly [number, number, number, number]): void {
    const [x, y, z] = this.s;
    const [f, lx, ly, lz] = this.field(x, y, z);
    const fl = f * (u[0] + lx * u[1] + ly * u[2] + lz * u[3]);
    this.E = u[0] - fl;
    this.s[3] = u[1] + fl * lx;
    this.s[4] = u[2] + fl * ly;
    this.s[5] = u[3] + fl * lz;
  }

  /** Scalar product of two 4-vectors at the ship. */
  private product(u: readonly number[], v: readonly number[]): number {
    const [f, lx, ly, lz] = this.field(this.s[0], this.s[1], this.s[2]);
    const lu = u[0] + lx * u[1] + ly * u[2] + lz * u[3];
    const lv = v[0] + lx * v[1] + ly * v[2] + lz * v[3];
    return -u[0] * v[0] + u[1] * v[1] + u[2] * v[2] + u[3] * v[3] + f * lu * lv;
  }

  /** Sets the 4-velocity to u^t (1, v). Returns false if that is not slower than light. */
  private launch(v: Vec3): boolean {
    const d: [number, number, number, number] = [1, v[0], v[1], v[2]];
    const norm = -this.product(d, d);
    if (!(norm > 1e-9)) return false;
    const ut = 1 / Math.sqrt(norm);
    this.setVelocity([ut, ut * v[0], ut * v[1], ut * v[2]]);
    return true;
  }

  get position(): Vec3 {
    return [this.s[0], this.s[1], this.s[2]];
  }

  get r(): number {
    return this.radius(this.s[0], this.s[1], this.s[2]);
  }

  /** Axial angular momentum per unit mass. */
  get L(): number {
    return this.s[0] * this.s[4] - this.s[1] * this.s[3];
  }

  /** H = -½ for any massive particle: a check on the integration. */
  get hamiltonian(): number {
    const [x, y, z, px, py, pz] = this.s;
    return (px * px + py * py + pz * pz - this.E * this.E) / 2 - this.potential(x, y, z, this.s);
  }

  get n(): Vec3 {
    return normalize(this.position);
  }

  get heading(): Vec3 {
    const u = this.velocity();
    return normalize([u[1], u[2], u[3]]);
  }

  /** Outward normal of the surface of constant r. */
  private outward(): Vec3 {
    const [x, y, z] = this.s;
    const q = this.r ** 2;
    return normalize([x / (q + this.a ** 2), y / (q + this.a ** 2), z / q]);
  }

  /** dr/dτ */
  private radialRate(): number {
    const [x, y, z] = this.s;
    const u = this.velocity();
    const r = this.r;
    const a2 = this.a * this.a;
    // From r⁴ - (ρ² - a²) r² - a² z² = 0.
    return (r * r * (x * u[1] + y * u[2] + z * u[3]) + a2 * z * u[3]) / (r * (2 * r * r - (x * x + y * y + z * z) + a2));
  }

  /** dt/dτ with t the Boyer-Lindquist time, which is the time of a clock far away. */
  private farRate(): number {
    const r = this.r;
    const a2 = this.a * this.a;
    const c2 = (this.s[2] / r) ** 2;
    const delta = r * r - 2 * M * r + a2;
    if (delta <= 0) return Infinity;
    const A = (r * r + a2) ** 2 - delta * a2 * (1 - c2);
    return (this.E * A - 2 * M * r * this.a * this.L) / ((r * r + a2 * c2) * delta);
  }

  readout(): ProbeReadout {
    const r = this.r;
    const { alpha, omega } = zamo(r, this.s[2] / r, this.spin);
    const gamma = alpha > 0 ? (this.E - omega * this.L) / alpha : Infinity;
    const dilation = this.farRate();
    return { r, speed: Math.sqrt(Math.max(0, 1 - 1 / (gamma * gamma))), dilation, redshift: dilation - 1 };
  }

  get beta(): Vec3 {
    const r = this.r;
    const c = this.s[2] / r;
    const { alpha, omega } = zamo(r, c, this.spin);
    if (!(alpha > 0)) return [-1, 0, 0];
    const sine = Math.max(1e-6, Math.sqrt(1 - c * c));
    const a2 = this.a * this.a;
    const sigma = r * r + a2 * c * c;
    const delta = r * r - 2 * M * r + a2;
    const A = (r * r + a2) ** 2 - delta * a2 * sine * sine;
    const gamma = (this.E - omega * this.L) / alpha;
    const rate = this.radialRate();
    const polar = (c * rate - this.velocity()[3]) / (r * sine);
    return [(rate * Math.sqrt(sigma / delta)) / gamma, (polar * Math.sqrt(sigma)) / gamma, this.L / (Math.sqrt(A / sigma) * sine * gamma)];
  }

  step(dt: number): void {
    const horizon = horizonRadius(this.spin);
    let left = dt;
    while (left > 0 && this.status === 'flying') {
      const r = this.r;
      const ut = this.velocity()[0];
      const h = Math.min(0.03 * r ** 1.5, left / ut);
      this.integrate(h);
      this.tau += h;
      // Kerr-Schild time paces the animation; the far-away clock shows Boyer-Lindquist time, which diverges at the horizon.
      this.t += h * Math.min(this.farRate(), 1e6);
      left = h * ut >= left * 0.999999 ? 0 : left - h * ut;
      if (this.r <= horizon) this.status = 'captured';
      else if (this.r > MAX_RANGE) this.status = 'lost';
    }
  }

  /** One RK4 step of proper time. */
  integrate(h: number): void {
    const s = this.s;
    const at = (k: State, f: number) => s.map((v, i) => v + k[i] * f) as State;
    const k1 = this.derivative(s);
    const k2 = this.derivative(at(k1, h / 2));
    const k3 = this.derivative(at(k2, h / 2));
    const k4 = this.derivative(at(k3, h));
    this.s = s.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])) as State;
  }

  burn(prograde: number, radial: number, normal: number): void {
    const out = this.outward();
    const along = normalize(reject(this.heading, out));
    const forward = length(along) > 0.5 ? along : normalize(cross([0, 0, 1], out));
    const push = add(add(scale(forward, prograde), out, radial), cross(out, forward), normal);
    const size = length(push);
    if (size === 0) return;
    // Make the push orthogonal to the 4-velocity, then boost along it: this keeps u·u = -1.
    const u = this.velocity();
    const d = [0, push[0], push[1], push[2]];
    const ud = this.product(u, d);
    const e = d.map((v, i) => v + ud * u[i]);
    const len = Math.sqrt(this.product(e, e));
    const c = Math.cosh(size);
    const k = Math.sinh(size) / len;
    this.setVelocity([c * u[0] + k * e[0], c * u[1] + k * e[1], c * u[2] + k * e[2], c * u[3] + k * e[3]]);
  }

  /** Carter's constant in the form K of the radial potential R(r) = (E(r² + a²) - aL)² - Δ(r² + K). */
  carter(): number {
    const r = this.r;
    const a2 = this.a * this.a;
    const sigma = r * r + a2 * (this.s[2] / r) ** 2;
    const P = this.E * (r * r + a2) - this.a * this.L;
    return (P * P - (sigma * this.radialRate()) ** 2) / (r * r - 2 * M * r + a2) - r * r;
  }

  /** Moves the ship along its radius, keeping the direction. */
  private moveTo(r: number): void {
    const [x, y, z] = this.s;
    const a2 = this.a * this.a;
    const now = this.r;
    const xy = Math.sqrt((r * r + a2) / (now * now + a2));
    this.s = [x * xy, y * xy, (z * r) / now, 0, 0, 0];
  }

  /** Circular (off the equator: constant-radius) orbit in the direction of `along`. */
  setCircular(along: Vec3): void {
    const r = this.r;
    const a2 = this.a * this.a;
    const dir = normalize(reject(along, this.outward()));
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 60; i++) {
      const w = (lo + hi) / 2;
      if (!this.launch(scale(dir, w))) {
        hi = w;
        continue;
      }
      // At a turning point R = 0; a constant radius also needs R' = 0.
      const P = this.E * (r * r + a2) - this.a * this.L;
      const slope = 4 * this.E * r * P - (2 * r - 2 * M) * (r * r + this.carter()) - 2 * r * (r * r - 2 * M * r + a2);
      if (slope > 0) hi = w;
      else lo = w;
    }
    this.launch(scale(dir, lo));
  }

  /** Spin as the orbit feels it: full and positive when prograde, negative when retrograde. */
  private orbitSpin(along: Vec3): number {
    const axis = cross(this.n, along);
    return this.spin * Math.max(-1, Math.min(1, axis[2] / (length(axis) || 1)));
  }

  private orbitDirection(): Vec3 {
    const along = reject(this.heading, this.outward());
    return length(along) > 1e-3 ? normalize(along) : normalize(cross([0, 0, 1], this.n));
  }

  circularize(): string {
    const along = this.orbitDirection();
    const limit = iscoRadius(this.orbitSpin(along)) * 1.15;
    const moved = this.r < limit;
    if (moved) this.moveTo(limit);
    this.setCircular(along);
    const r = this.r.toFixed(2);
    return moved ? `No orbit is stable this deep. Raised to a circular orbit at ${r} r\u209b.` : `Circular orbit at ${r} r\u209b.`;
  }

  /** Nearest approach of the current orbit, or null if it falls in. */
  periapsis(): number | null {
    const { a, E, L } = this;
    const K = this.carter();
    const R = (r: number) => (E * (r * r + a * a) - a * L) ** 2 - (r * r - 2 * M * r + a * a) * (r * r + K);
    const horizon = horizonRadius(this.spin);
    const r0 = this.r;
    let outer = r0;
    for (let i = 1; i <= 400; i++) {
      const r = r0 + ((horizon - r0) * i) / 400;
      if (R(r) < 0) {
        let inner = r;
        for (let j = 0; j < 40; j++) {
          const mid = (inner + outer) / 2;
          if (R(mid) < 0) inner = mid;
          else outer = mid;
        }
        return outer;
      }
      outer = r;
    }
    return null;
  }

  slingshot(): string {
    const along = this.orbitDirection();
    const target = marginallyBoundRadius(this.orbitSpin(along)) * 1.3;
    if (this.r < target * 2) this.moveTo(target * 2);
    const out = this.outward();
    const aim = (angle: number) => {
      const dir = add(scale(along, Math.cos(angle)), out, -Math.sin(angle));
      // Slightly more than escape energy, so the ship leaves again.
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 40; i++) {
        const w = (lo + hi) / 2;
        if (this.launch(scale(dir, w)) && this.E < 1.03) lo = w;
        else hi = w;
      }
      this.launch(scale(dir, lo));
    };
    let lo = 0;
    let hi = Math.PI / 2;
    for (let i = 0; i < 40; i++) {
      const angle = (lo + hi) / 2;
      aim(angle);
      const p = this.periapsis();
      if (p !== null && p > target) lo = angle;
      else hi = angle;
    }
    aim(lo);
    return `Slingshot: closest approach ${target.toFixed(2)} r\u209b, then out.`;
  }
}
