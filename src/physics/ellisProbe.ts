import { ellisRadius } from './rays';
import { MAX_RANGE, type Probe, type ProbeReadout, type ProbeStatus } from './probe';
import { add, cross, dot, into, length, localFrame, normalize, reject, scale, type Vec3 } from './vec';

/**
 * A ship near an Ellis wormhole, ds² = -dt² + dl² + (b² + l²) dΩ². Clocks run alike everywhere, so time dilation comes
 * from speed alone. `n` is the direction on the sphere, `l` the distance from the throat through to the other side.
 */
export class EllisProbe implements Probe {
  status: ProbeStatus = 'flying';
  tau = 0;
  t = 0;
  n: Vec3 = [1, 0, 0];
  /** Proper velocity: dl/dτ, and the rate of turn dn/dτ. */
  ul = 0;
  w: Vec3 = [0, 0, 0];

  constructor(readonly throat: number, public l: number) {
    this.w = [0, 0.12 / ellisRadius(l, throat), 0];
  }

  clone(): EllisProbe {
    const copy = Object.create(EllisProbe.prototype) as EllisProbe;
    return Object.assign(copy, this, { n: [...this.n], w: [...this.w] });
  }

  get radius(): number {
    return ellisRadius(this.l, this.throat);
  }

  private get gamma(): number {
    return Math.sqrt(1 + this.ul ** 2 + (this.radius * length(this.w)) ** 2);
  }

  /** Conserved angular momentum r² n × dn/dτ. */
  get angularMomentum(): Vec3 {
    return scale(cross(this.n, this.w), this.radius ** 2);
  }

  get energy(): number {
    return this.gamma;
  }

  /** In the local frame, outward being the direction of growing l. */
  get heading(): Vec3 {
    const u = add(scale(this.w, this.radius), this.n, this.ul);
    return length(u) > 1e-9 ? normalize(u) : scale(this.n, -1);
  }

  readout(): ProbeReadout {
    const g = this.gamma;
    return { r: this.l, speed: Math.sqrt(1 - 1 / (g * g)), dilation: g, redshift: g - 1 };
  }

  get beta(): Vec3 {
    return scale(into(localFrame(this.n), this.heading), this.readout().speed);
  }

  step(dt: number): void {
    const tau = dt / this.gamma;
    const steps = Math.ceil(tau / (0.05 * this.throat));
    for (let i = 0; i < steps; i++) this.integrate(tau / steps);
    this.tau += tau;
    this.t += dt;
    if (Math.abs(this.l) > MAX_RANGE) this.status = 'lost';
  }

  /** One RK4 step of proper time. */
  integrate(h: number): void {
    const b2 = this.throat ** 2;
    type S = { l: number; ul: number; n: Vec3; w: Vec3 };
    const f = (s: S): S => {
      const w2 = dot(s.w, s.w);
      return { l: s.ul, ul: s.l * w2, n: s.w, w: add(scale(s.n, -w2), s.w, (-2 * s.l * s.ul) / (b2 + s.l * s.l)) };
    };
    const at = (s: S, k: S, c: number): S => ({ l: s.l + k.l * c, ul: s.ul + k.ul * c, n: add(s.n, k.n, c), w: add(s.w, k.w, c) });
    const s: S = { l: this.l, ul: this.ul, n: this.n, w: this.w };
    const k1 = f(s);
    const k2 = f(at(s, k1, h / 2));
    const k3 = f(at(s, k2, h / 2));
    const k4 = f(at(s, k3, h));
    const end = at(at(at(at(s, k1, h / 6), k2, h / 3), k3, h / 3), k4, h / 6);
    this.l = end.l;
    this.ul = end.ul;
    this.n = normalize(end.n);
    this.w = reject(end.w, this.n);
  }

  burn(prograde: number, radial: number, normal: number): void {
    const side = length(this.w) > 1e-6 ? normalize(this.w) : normalize(cross([0, 0, 1], this.n));
    const push = add(add(scale(side, prograde), this.n, radial), cross(this.n, side), normal);
    const size = length(push);
    if (size === 0) return;
    const e = scale(push, 1 / size);
    const u = add(scale(this.w, this.radius), this.n, this.ul);
    const along = dot(u, e);
    const boosted = add(u, e, (Math.cosh(size) - 1) * along + Math.sinh(size) * this.gamma);
    this.ul = dot(boosted, this.n);
    this.w = scale(reject(boosted, this.n), 1 / this.radius);
  }

  /** The only circular orbit of an Ellis wormhole is around the throat itself, and it is unstable. */
  circularize(): string {
    const side = length(this.w) > 1e-6 ? normalize(this.w) : normalize(cross([0, 0, 1], this.n));
    this.l = 0;
    this.ul = 0;
    this.w = scale(side, 0.3 / this.throat);
    return 'Circling the throat, the only circular orbit here. Any burn in or out breaks it.';
  }

  slingshot(): string {
    const side = this.l >= 0 ? -1 : 1;
    this.ul = 0.45 * side;
    this.w = scale(this.w, 0.02 / (this.radius * (length(this.w) || 1)));
    return 'Course set through the throat to the other universe.';
  }
}
