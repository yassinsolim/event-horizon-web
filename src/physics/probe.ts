import type { Vec3 } from './vec';

export interface ProbeReadout {
  /** Distance from the hole in r_s, or from the throat for the wormhole (negative on the far side). */
  r: number;
  /** Speed as a fraction of c, measured by a local observer who does not fall. */
  speed: number;
  /** Far-away time per unit of ship time, dt/dτ. */
  dilation: number;
  /** Redshift of the ship's signal far away, without the line-of-sight Doppler shift: dt/dτ - 1. */
  redshift: number;
}

export type ProbeStatus = 'flying' | 'captured' | 'lost';

export interface Probe {
  status: ProbeStatus;
  /** Ship clock and far-away clock, in units of r_s / c. */
  tau: number;
  t: number;
  /** Unit vector from the centre to the ship, and the unit direction of travel. */
  readonly n: Vec3;
  readonly heading: Vec3;
  /** Velocity over c for a local observer who does not fall, along outward, south and east (see localFrame). */
  readonly beta: Vec3;
  readout(): ProbeReadout;
  /** Advances by `dt` of coordinate time. */
  step(dt: number): void;
  /** Fires the engine: a change of velocity in the ship's own frame, as fractions of c. */
  burn(prograde: number, radial: number, normal: number): void;
  /** One-click manoeuvres. Each returns what it did. */
  circularize(): string;
  slingshot(): string;
  clone(): Probe;
}

/** How far out the ship may go before it counts as lost. */
export const MAX_RANGE = 120;
