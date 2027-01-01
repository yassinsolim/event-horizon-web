/**
 * Closed-form results for Schwarzschild and Kerr black holes.
 *
 * Units: c = 1 and the Schwarzschild radius r_s = 2GM/c² = 1, so M = 1/2. Radii are Boyer-Lindquist.
 * `spin` is the dimensionless a* = Jc/GM², so the length a = a* / 2.
 */
export const G = 6.6743e-11;
export const C = 299_792_458;
export const SOLAR_MASS = 1.98847e30;
export const M = 0.5;
export const MAX_SPIN = 0.998;

/** Schwarzschild radius in metres of a mass in kilograms. */
export const schwarzschildRadius = (kg: number): number => (2 * G * kg) / (C * C);

/** Outer horizon: r_s without spin, r_s / 2 at the extreme. */
export const horizonRadius = (spin: number): number => M * (1 + Math.sqrt(1 - spin * spin));

/** Innermost stable circular orbit (Bardeen, Press and Teukolsky 1972). Negative spin means a retrograde orbit. */
export function iscoRadius(spin: number): number {
  const z1 = 1 + Math.cbrt(1 - spin * spin) * (Math.cbrt(1 + spin) + Math.cbrt(1 - spin));
  const z2 = Math.sqrt(3 * spin * spin + z1 * z1);
  return M * (3 + z2 - Math.sign(spin) * Math.sqrt((3 - z1) * (3 + z1 + 2 * z2)));
}

/** Equatorial circular photon orbit: 1.5 r_s without spin. Negative spin means retrograde. */
export const photonOrbitRadius = (spin: number): number => 2 * M * (1 + Math.cos((2 / 3) * Math.acos(-spin)));

/** Impact parameter of light that ends on the photon orbit: closer rays fall in. (3√3/2) r_s without spin. */
export const criticalImpact = (spin: number): number => M * (6 * Math.cos(Math.acos(-spin) / 3) - spin);

/** Smallest periapsis of an orbit that falls from rest at infinity: 2 r_s without spin. */
export const marginallyBoundRadius = (spin: number): number => M * (2 - spin + 2 * Math.sqrt(1 - spin));

/** Clock rate dτ/dt of a static observer, Schwarzschild. */
export const staticClockRate = (r: number): number => Math.sqrt(Math.max(0, 1 - 1 / r));

/** Special-relativistic Doppler factor; `cosAngle` is between the velocity and the direction to the observer. */
export const dopplerFactor = (beta: number, cosAngle: number): number => Math.sqrt(1 - beta * beta) / (1 - beta * cosAngle);

/** Angular velocity dφ/dt of an equatorial circular orbit. */
export const orbitalOmega = (r: number, spin: number): number => Math.sqrt(M) / (r ** 1.5 + spin * M * Math.sqrt(M));

/** dt/dτ on an equatorial circular orbit. NaN where no timelike circular orbit exists. */
export function circularUt(r: number, spin: number): number {
  const a = spin * M;
  const s = Math.sqrt(M);
  return (r ** 1.5 + a * s) / Math.sqrt(r ** 3 - 3 * M * r * r + 2 * a * s * r ** 1.5);
}

/** Frequency ratio g = ν(far away) / ν(emitted) for gas on a circular orbit; `b` is the photon's L/E. */
export const diskRedshift = (r: number, spin: number, b: number): number => 1 / (circularUt(r, spin) * (1 - orbitalOmega(r, spin) * b));

/** Lapse α and frame-dragging rate ω: the clock rate and angular velocity of an observer with no angular momentum. */
export function zamo(r: number, cosTheta: number, spin: number): { alpha: number; omega: number } {
  const a2 = (spin * M) ** 2;
  const sigma = r * r + a2 * cosTheta * cosTheta;
  const delta = r * r - 2 * M * r + a2;
  const A = (r * r + a2) ** 2 - delta * a2 * (1 - cosTheta * cosTheta);
  return { alpha: Math.sqrt(Math.max(0, (sigma * delta) / A)), omega: (2 * M * spin * M * r) / A };
}
