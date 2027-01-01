/**
 * A star torn apart by the tides of a black hole.
 *
 * The star is on a bound, eccentric orbit. At the tidal radius it stops holding together, and from then on each piece
 * follows its own Kerr geodesic ("frozen-in" debris): all keep the star's velocity, but the near side sits deeper in
 * the hole's gravity than the far side, so their energies differ and the line of debris stretches. Where the debris
 * swings back out it runs into its own tail. That shock is modelled as a drag on the radial motion that keeps the
 * angular momentum, which turns the stream into a ring.
 *
 * Units as in kerr.ts: c = r_s = 1, M = 1/2. Everything lies in the equatorial plane.
 */
import { M, SOLAR_MASS, schwarzschildRadius } from './kerr';

const SOLAR_RADIUS = 6.957e8;
/** A B-type main-sequence star, in solar units, and the hole. */
const STAR = { mass: 5, radius: 3 };
export const HOLE_MASS = 1e7;
export const STAR_KELVIN = 15_000;

/** Roche tidal radius: where the hole's tide beats the star's own gravity. */
export const tidalRadius = (starRadius: number, massRatio: number): number => starRadius * Math.cbrt(massRatio);

const TRUE_RADIUS = (STAR.radius * SOLAR_RADIUS) / schwarzschildRadius(HOLE_MASS * SOLAR_MASS);
export const ROCHE = tidalRadius(TRUE_RADIUS, HOLE_MASS / STAR.mass);
/** The star is drawn this large, seven times its true size, or it would be a few pixels. The debris spread follows. */
export const STAR_RADIUS = 0.5;
/** Long axis over round radius when the star comes apart. The debris starts as a line of that length. */
const TORN_STRETCH = 2;
const HALF_LENGTH = STAR_RADIUS * TORN_STRETCH;
/** Time in which the star fades into the stream that replaces it. */
const HANDOVER = 10;

const PERIAPSIS = 3.3;
const APOAPSIS = 20;
const START = 16;
/** Azimuth where the star starts. */
const PHASE = -1.9;

/** Pieces of debris. The stream shader has arrays of this size. */
export const PIECES = 96;
export const DURATION = 480;
const STEP = 0.5;
const ROW = 2; // time between stored rows
const DRAG = 1 / 55;
const MIXING = 60;
const FLARE = 45;

export type TdePhase = 'approach' | 'stretch' | 'stream' | 'flare' | 'disk';

export interface TdeState {
  time: number;
  phase: TdePhase;
  /** Distance of the star, or of the middle of the debris. */
  r: number;
  star: {
    x: number;
    y: number;
    /** Long axis over round radius, along the tide's stretching direction: the line to the hole. */
    stretch: number;
    /** 1 while whole, 0 once all of it is stream. */
    whole: number;
    /** 4-velocity: dt/dτ, dφ/dτ, dr/dτ. */
    u: [number, number, number];
  } | null;
  /** Per piece: azimuth, ln r, half width / r, 0. */
  points: Float32Array;
  /** Per piece: density and heat, 0 to 1. */
  gas: Float32Array;
  /** The ring that the debris settles into: radius, and the share of the debris in it. */
  ring: { radius: number; amount: number };
  /** Brightness of the flare, 1 at its peak. */
  flare: number;
}

interface Motion {
  E: number;
  ut: number;
  uphi: number;
}

const smoothstep = (lo: number, hi: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/** Energy and clock rates of a body at r with radial speed v = dr/dτ and angular momentum L. */
export function equatorialMotion(r: number, v: number, L: number, a: number): Motion {
  const delta = r * r - 2 * M * r + a * a;
  const A = (r * r + a * a) ** 2 - delta * a * a;
  const ring2 = A / (r * r);
  const alpha = Math.sqrt((r * r * delta) / A);
  const omega = (2 * M * a * r) / A;
  const gamma = Math.sqrt(1 + (v * v * r * r) / delta + (L * L) / ring2);
  const ut = gamma / alpha;
  return { E: alpha * gamma + omega * L, ut, uphi: L / ring2 + omega * ut };
}

/** Angular momentum of the orbit between two turning points: both need the same energy. */
function orbitMomentum(near: number, far: number, a: number): number {
  let lo = 0;
  let hi = 6;
  for (let i = 0; i < 60; i++) {
    const L = (lo + hi) / 2;
    if (equatorialMotion(near, 0, L, a).E < equatorialMotion(far, 0, L, a).E) lo = L;
    else hi = L;
  }
  return lo;
}

/** r, dr/dτ, azimuth */
type Body = [number, number, number];

function advance(body: Body, L: number, a: number, drag: number, h: number): void {
  const rate = (r: number, v: number): Body => {
    const { E, ut, uphi } = equatorialMotion(r, v, L, a);
    const pull = -M / r ** 2 + (L * L - a * a * (E * E - 1)) / r ** 3 - (3 * M * (L - a * E) ** 2) / r ** 4;
    return [v / ut, (pull - drag * v) / ut, uphi / ut];
  };
  const [r, v] = body;
  const k1 = rate(r, v);
  const k2 = rate(r + (h / 2) * k1[0], v + (h / 2) * k1[1]);
  const k3 = rate(r + (h / 2) * k2[0], v + (h / 2) * k2[1]);
  const k4 = rate(r + h * k3[0], v + h * k3[1]);
  for (let i = 0; i < 3; i++) body[i] += (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
}

/** Rise of the shocked mass, then the t^(-5/3) fall of the debris supply. Not normalised. */
const flareShape = (x: number) => (x <= 0 ? 0 : (1 - Math.exp(-x * x)) * (1 + x / 3) ** (-5 / 3));
const FLARE_PEAK = Math.max(...Array.from({ length: 400 }, (_, i) => flareShape(i / 100)));

/** One whole disruption around a hole of the given spin, worked out up front so that any moment can be shown. */
export class Disruption {
  /** When the star crosses the tidal radius, is closest to the hole, and when the debris first meets its tail. */
  readonly torn: number;
  readonly closest: number;
  readonly shock: number;
  readonly L: number;
  private star: Float64Array;
  private debris: Float64Array;
  private shocks: Float64Array;
  private a: number;

  constructor(readonly spin: number) {
    const a = (this.a = spin * M);
    const L = (this.L = orbitMomentum(PERIAPSIS, APOAPSIS, a));
    const energy = equatorialMotion(PERIAPSIS, 0, L, a).E;
    // Radial speed from the energy: E = α γ + ω L grows with v, so bisect.
    const inward = (r: number) => {
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 50; i++) {
        const v = (lo + hi) / 2;
        if (equatorialMotion(r, v, L, a).E < energy) lo = v;
        else hi = v;
      }
      return -lo;
    };
    const rows = DURATION / ROW + 1;
    const substeps = ROW / STEP;

    const star: Body = [START, inward(START), PHASE];
    this.star = new Float64Array(rows * 3);
    let torn = 0;
    let closest = 0;
    let broken: Body = [...star];
    for (let row = 0; row < rows; row++) {
      this.star.set(star, row * 3);
      for (let i = 0; i < substeps; i++) {
        const before: Body = [...star];
        advance(star, L, a, 0, STEP);
        const now = row * ROW + i * STEP;
        if (!torn && star[0] <= ROCHE) {
          const part = (before[0] - ROCHE) / (before[0] - star[0]);
          torn = now + part * STEP;
          broken = before;
          advance(broken, L, a, 0, part * STEP);
        }
        if (!closest && star[1] >= 0) closest = now + (STEP * before[1]) / (before[1] - star[1]);
      }
    }
    this.torn = torn;
    this.closest = closest;

    this.debris = new Float64Array(rows * PIECES * 2);
    this.shocks = new Float64Array(PIECES).fill(Infinity);
    const first = Math.ceil(torn / ROW);
    for (let p = 0; p < PIECES; p++) {
      const offset = HALF_LENGTH * ((2 * p) / (PIECES - 1) - 1);
      const piece: Body = [ROCHE + offset, broken[1], broken[2]];
      const own = (L * piece[0]) / ROCHE;
      // Rows before the star breaks hold the starting point, so the first one in use can be interpolated.
      for (let row = 0; row < first; row++) this.debris.set([piece[2], piece[0]], (row * PIECES + p) * 2);
      advance(piece, own, a, 0, first * ROW - torn);
      for (let row = first; row < rows; row++) {
        this.debris.set([piece[2], piece[0]], (row * PIECES + p) * 2);
        for (let i = 0; i < substeps; i++) {
          advance(piece, own, a, this.shocks[p] < Infinity ? DRAG : 0, STEP);
          if (this.shocks[p] === Infinity && piece[1] > 0 && piece[0] > ROCHE) this.shocks[p] = row * ROW + (i + 1) * STEP;
        }
      }
    }
    this.shock = Math.min(...this.shocks);
  }

  /** Energy per unit mass of the star's orbit. */
  get energy(): number {
    return equatorialMotion(PERIAPSIS, 0, this.L, this.a).E;
  }

  phaseAt(time: number): TdePhase {
    if (time < this.torn) return 'approach';
    if (time < this.closest) return 'stretch';
    if (time < this.shock) return 'stream';
    return time < this.shock + 4 * FLARE ? 'flare' : 'disk';
  }

  at(now: number): TdeState {
    const time = Math.min(DURATION, Math.max(0, now));
    const row = Math.min(DURATION / ROW - 1, Math.floor(time / ROW));
    const part = time / ROW - row;
    const points = new Float32Array(PIECES * 4);
    const gas = new Float32Array(PIECES * 2);

    const azimuth = new Float64Array(PIECES);
    const radius = new Float64Array(PIECES);
    // In the row where the star breaks, the debris starts to move only at that moment.
    const from = Math.max(row * ROW, Math.min(this.torn, (row + 1) * ROW - 1e-6));
    const moved = Math.max(0, (time - from) / ((row + 1) * ROW - from));
    for (let p = 0; p < PIECES; p++) {
      const i = (row * PIECES + p) * 2;
      const next = i + PIECES * 2;
      azimuth[p] = this.debris[i] + (this.debris[next] - this.debris[i]) * moved;
      radius[p] = this.debris[i + 1] + (this.debris[next + 1] - this.debris[i + 1]) * moved;
    }

    const spacing = (2 * HALF_LENGTH) / (PIECES - 1);
    const torn = smoothstep(this.torn, this.torn + HANDOVER / 2, time);
    let settled = 0;
    let weighted = 0;
    for (let p = 0; p < PIECES; p++) {
      const i = Math.max(0, p - 1);
      const j = Math.min(PIECES - 1, p + 1);
      const mid = (radius[i] + radius[j]) / 2;
      const gap = Math.hypot(radius[j] - radius[i], mid * (azimuth[j] - azimuth[i])) / (j - i);
      const since = Math.max(0, time - this.shocks[p]);
      const mixed = 1 - Math.exp(-since / MIXING);
      settled += mixed;
      weighted += mixed * radius[p];
      // The volume of each piece stays the same: a longer piece is thinner. The ends of the star are its poles.
      const along = (2 * p) / (PIECES - 1) - 1;
      const thin = Math.sqrt(Math.max(0.05, 1 - along * along) / TORN_STRETCH / Math.max(1, gap / spacing));
      const width = Math.max(0.2, STAR_RADIUS * thin) + 0.3 * mixed;
      points.set([azimuth[p], Math.log(radius[p]), width / radius[p], 0], p * 4);
      const shocked = since > 0 ? Math.exp(-since / FLARE) : 0;
      // Squeezed hardest, and so hottest, where it passes closest to the hole.
      const squeezed = Math.exp(-Math.max(0, radius[p] - PERIAPSIS) / 3);
      gas.set([torn * (1 - 0.92 * mixed), Math.min(1, 0.68 + 0.32 * Math.max(shocked, squeezed))], p * 2);
    }

    const s = row * 3;
    const [r, v, phi] = [0, 1, 2].map((k) => this.star[s + k] + (this.star[s + 3 + k] - this.star[s + k]) * part);
    const whole = 1 - smoothstep(this.torn, this.torn + HANDOVER, time);
    const { ut, uphi } = equatorialMotion(r, v, this.L, this.a);
    return {
      time,
      phase: this.phaseAt(time),
      r: time < this.torn ? r : radius[PIECES >> 1],
      star: whole > 0 ? { x: r * Math.cos(phi), y: r * Math.sin(phi), stretch: 1 + (TORN_STRETCH - 1) * (ROCHE / r) ** 3, whole, u: [ut, uphi, v] } : null,
      points,
      gas,
      ring: { radius: settled > 0 ? weighted / settled : PERIAPSIS * 2, amount: settled / PIECES },
      flare: flareShape((time - this.shock) / FLARE) / FLARE_PEAK,
    };
  }
}
