/**
 * What a moving observer sees. `beta` is the velocity as a fraction of c, measured by an observer who hovers at the
 * same place, and every direction points from the observer toward the source of the light.
 *
 * The shaders do the same in viewRay (trace.glsl); the unit tests check it here.
 */
import { add, dot, length, normalize, scale, type Vec3 } from './vec';

/** Keeps γ finite next to the horizon, where every falling ship reaches c as a hovering observer sees it. */
export const MAX_BETA = 0.99;

export const limitBeta = (beta: Vec3): Vec3 => scale(beta, Math.min(1, MAX_BETA / (length(beta) || 1)));

export const lorentzGamma = (beta: Vec3): number => 1 / Math.sqrt(1 - dot(beta, beta));

/** Frequency that the moving observer sees over the frequency at rest, for light seen in direction `seen`. */
export const boostFactor = (beta: Vec3, seen: Vec3): number => 1 / (lorentzGamma(beta) * (1 - dot(beta, seen)));

/** The direction at rest of light that the moving observer sees in direction `seen`. */
export function toRestFrame(beta: Vec3, seen: Vec3): Vec3 {
  const gamma = lorentzGamma(beta);
  const along = ((gamma * gamma) / (gamma + 1)) * dot(beta, seen) - gamma;
  return normalize(add(seen, beta, along));
}

/** The direction in which the moving observer sees light that comes from `dir` at rest. */
export const toMovingFrame = (beta: Vec3, dir: Vec3): Vec3 => toRestFrame(scale(beta, -1), dir);
