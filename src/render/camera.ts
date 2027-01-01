import { limitBeta, toMovingFrame } from '../physics/lorentz';
import type { Probe } from '../physics/probe';
import { add, cross, into, localFrame, normalize, scale, type Vec3 } from '../physics/vec';

/**
 * A camera at direction `n` and radius `r` from the centre. The columns of `view` are right, up and forward in the
 * local frame there: outward, toward larger polar angle (south), and toward larger azimuth (east).
 */
export interface Camera {
  n: Vec3;
  r: number;
  view: Float32Array;
  /** Velocity over c in the same local frame. */
  beta: Vec3;
}

/** The ship as the camera sees it: position and axes along right, up and forward. */
export interface ShipView {
  position: Vec3;
  axes: Float32Array;
  /** Direction of the glow from the centre. */
  sun: Vec3;
}

type Frame = [Vec3, Vec3, Vec3];

/** Columns right, up, forward for a view direction in the local frame, with north up. */
function look(forward: Vec3): { matrix: Float32Array; frame: Frame } {
  const f = normalize(forward);
  const right = normalize(cross(f, [0, -1, 0]));
  const up = cross(right, f);
  return { matrix: new Float32Array([...right, ...up, ...f]), frame: [right, up, f] };
}

const spherical = (azimuth: number, elevation: number): Vec3 =>
  [Math.cos(elevation) * Math.cos(azimuth), Math.cos(elevation) * Math.sin(azimuth), Math.sin(elevation)];

export const MAX_ELEVATION = 1.45;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Frame-rate independent smoothing. */
const ease = (from: number, to: number, rate: number, dt: number) => to + (from - to) * Math.exp(-rate * dt);

/** Circles the centre with inertia. Through a wormhole, `distance` runs on to negative values. */
export class ObservatoryCamera {
  azimuth = 0.6;
  elevation = 0.1;
  distance = 20;
  auto = true;
  targetAzimuth = 0.6;
  targetElevation = 0.1;
  targetDistance = 20;
  /** 0 faces toward smaller l, π toward larger l: the side of the throat decides. */
  private turn = 0;
  private facing = 0;

  constructor(public nearest: number, public farthest: number, readonly throat = false) {}

  reset(distance: number, elevation: number): void {
    this.distance = this.targetDistance = distance;
    this.elevation = this.targetElevation = elevation;
  }

  drag(dx: number, dy: number): void {
    const flip = this.facing > 0 ? -1 : 1;
    this.targetAzimuth -= dx * 0.005 * flip;
    this.targetElevation = clamp(this.targetElevation + dy * 0.005, -MAX_ELEVATION, MAX_ELEVATION);
  }

  zoom(amount: number): void {
    if (this.throat) {
      // Dolly along the line of sight, straight through the throat if it is ahead.
      const along = this.facing > 0 ? 1 : -1;
      this.targetDistance = clamp(this.targetDistance - along * amount * (0.6 + 0.22 * Math.abs(this.targetDistance)), -this.farthest, this.farthest);
    } else {
      this.targetDistance = clamp(this.targetDistance * Math.exp(amount * 0.28), this.nearest, this.farthest);
    }
  }

  /** Flies to the other universe and stops as far out as it started, or at the preset's distance. */
  flyThrough(distance: number): void {
    this.targetDistance = this.distance >= 0 ? -distance : distance;
  }

  update(dt: number): void {
    if (this.auto) this.targetAzimuth += dt * 0.035;
    this.azimuth = ease(this.azimuth, this.targetAzimuth, 6, dt);
    this.elevation = ease(this.elevation, this.targetElevation, 6, dt);
    if (this.throat) {
      // A steady glide reads as flight; easing would rush the throat.
      const gap = this.targetDistance - this.distance;
      const speed = Math.min(Math.abs(gap) * 2.5, 3.4);
      this.distance += Math.sign(gap) * Math.min(Math.abs(gap), speed * dt);
      if (this.distance < -4.5) this.facing = Math.PI;
      else if (this.distance > 4.5) this.facing = 0;
      this.turn = ease(this.turn, this.facing, 1.6, dt);
    } else {
      this.distance = ease(this.distance, clamp(this.targetDistance, this.nearest, this.farthest), 5, dt);
    }
  }

  get camera(): Camera {
    return {
      n: spherical(this.azimuth, this.elevation), r: this.distance,
      view: look([-Math.cos(this.turn), 0, Math.sin(this.turn)]).matrix, beta: [0, 0, 0],
    };
  }
}

export type FlightView = 'chase' | 'cockpit';

/** Follows the ship from outside, or looks out of it. */
export class FlightCamera {
  mode: FlightView = 'chase';
  yaw = -0.5;
  pitch = 0.3;
  distance = 3.4;
  private lookYaw = 0;
  private lookPitch = 0;

  drag(dx: number, dy: number): void {
    if (this.mode === 'cockpit') {
      this.lookYaw += dx * 0.004;
      this.lookPitch = clamp(this.lookPitch - dy * 0.004, -1.4, 1.4);
    } else {
      this.yaw = clamp(this.yaw - dx * 0.005, -1.25, 1.25);
      this.pitch = clamp(this.pitch + dy * 0.005, -0.9, 1.2);
    }
  }

  zoom(amount: number): void {
    this.distance = clamp(this.distance * Math.exp(amount * 0.25), 1.8, 9);
  }

  /**
   * `radius` is the size of the sphere the ship is on; `nearest` keeps the camera outside the horizon. `boosted`
   * shows what a camera that moves with the ship sees, and not one that hovers there.
   */
  view(probe: Probe, r: number, radius: number, nearest: number, boosted: boolean): { camera: Camera; ship: ShipView | null } {
    const n = probe.n;
    const frame = localFrame(n);
    const own: Vec3 = boosted ? limitBeta(probe.beta) : [0, 0, 0];
    if (this.mode === 'cockpit') {
      const f: Vec3 = [-Math.cos(this.lookPitch) * Math.cos(this.lookYaw), -Math.sin(this.lookPitch), -Math.cos(this.lookPitch) * Math.sin(this.lookYaw)];
      return { camera: { n: safe(n), r: Math.max(r, nearest), view: look(f).matrix, beta: own }, ship: null };
    }
    const d = this.distance;
    const out = d * Math.cos(this.pitch) * Math.cos(this.yaw);
    const east = d * Math.cos(this.pitch) * Math.sin(this.yaw);
    const north = d * Math.sin(this.pitch);
    const camN = safe(normalize(add(add(n, frame[2], east / (radius + out)), frame[1], -north / (radius + out))));
    const camFrame = localFrame(camN);
    // Close to the camera space is nearly flat, so the ship's offset is an ordinary vector.
    const offset = add(scale(add(n, camN, -1), radius + out), camN, -out);
    const local = into(camFrame, offset);
    const aim = normalize(add(scale(normalize(local), 0.55), [-1, 0, 0], 0.45));
    const { matrix, frame: axes } = look(aim);
    const seen = (world: Vec3) => into(axes, into(camFrame, world));
    const nose = probe.heading;
    const top = normalize(add([0, 0, 1], nose, -nose[2]));
    // The camera keeps up with the ship. Its local frame is turned a little from the ship's.
    const beta = into(camFrame, add(add(scale(frame[0], own[0]), frame[1], own[1]), frame[2], own[2]));
    return {
      camera: { n: camN, r: Math.max(r + out, nearest), view: matrix, beta },
      ship: {
        position: into(axes, local),
        axes: new Float32Array([...seen(nose), ...seen(cross(top, nose)), ...seen(top)]),
        sun: into(axes, toMovingFrame(beta, into(camFrame, scale(n, -1)))),
      },
    };
  }
}

/** Keeps off the poles, where east has no direction. */
function safe(n: Vec3): Vec3 {
  const z = clamp(n[2], -0.995, 0.995);
  const s = Math.hypot(n[0], n[1]) || 1e-6;
  const k = Math.sqrt(1 - z * z) / s;
  return [(n[0] || 1e-6) * k, n[1] * k, z];
}
