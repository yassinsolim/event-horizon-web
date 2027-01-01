import { SOLAR_MASS, schwarzschildRadius, C } from '../physics/kerr';
import { HOLE_MASS } from '../physics/tde';
import type { Vec3 } from '../physics/vec';

export type PresetId = 'gargantua' | 'm87' | 'sgra' | 'binary' | 'wormhole' | 'tde';
export type Metric = 'kerr' | 'binary' | 'ellis';

/** Colours of a procedural sky. Linear RGB. */
export interface SkyPalette {
  seed: number;
  haze: Vec3;
  glow: Vec3;
  accent: Vec3;
  /** Strength of the Milky Way band, and of the star field. */
  band: number;
  stars: number;
}

export interface Settings {
  spin: number;
  /** Peak disk temperature as shown, in kelvin. */
  temperature: number;
  density: number;
  doppler: number;
  bloom: number;
  steps: number;
  /** r_s / c of simulated time per second. */
  warp: number;
}

export interface Preset {
  id: PresetId;
  name: string;
  short: string;
  blurb: string;
  metric: Metric;
  /** Seconds that one unit of length takes at the speed of light. */
  unitSeconds: number;
  settings: Settings;
  /** Outer disk radius and half thickness / radius. Radius 0 means no disk. */
  disk: { outer: number; thickness: number };
  jet: number;
  exposure: number;
  camera: { distance: number; elevation: number; fov: number };
  probeRadius: number;
  sky: SkyPalette;
  /** Second universe, seen through the wormhole. */
  farSky?: SkyPalette;
  /** Bright stars circling in the background. */
  orbitingStars: number;
}

const massSeconds = (solarMasses: number): number => schwarzschildRadius(solarMasses * SOLAR_MASS) / C;
const base: Settings = { spin: 0.9, temperature: 6000, density: 1, doppler: 1, bloom: 0.8, steps: 140, warp: 5 };

export const THROAT = 2;

export const PRESETS: readonly Preset[] = [
  {
    id: 'gargantua',
    name: 'Gargantua',
    short: 'Supermassive Kerr',
    blurb: '100 million Suns, spinning at 90% of the limit. The arch over the shadow is the far side of the disk.',
    metric: 'kerr',
    unitSeconds: massSeconds(1e8),
    settings: { ...base, temperature: 7600 },
    disk: { outer: 11, thickness: 0.012 },
    jet: 0,
    exposure: 1,
    camera: { distance: 21, elevation: 0.1, fov: 46 },
    probeRadius: 8,
    sky: { seed: 3, haze: [0.03, 0.04, 0.08], glow: [0.17, 0.11, 0.075], accent: [0.035, 0.06, 0.125], band: 0.8, stars: 1 },
    orbitingStars: 0,
  },
  {
    id: 'm87',
    name: 'M87*',
    short: 'Relativistic jet',
    blurb: '6.5 billion Suns. Plasma leaves both poles near light speed; the jet aimed at you looks brighter.',
    metric: 'kerr',
    unitSeconds: massSeconds(6.5e9),
    settings: { ...base, spin: 0.94, temperature: 3100, density: 0.8, bloom: 1.1 },
    disk: { outer: 9, thickness: 0.07 },
    jet: 1,
    exposure: 1.1,
    camera: { distance: 27, elevation: 0.42, fov: 50 },
    probeRadius: 9,
    sky: { seed: 11, haze: [0.09, 0.05, 0.03], glow: [0.2, 0.09, 0.04], accent: [0.12, 0.07, 0.11], band: 0.3, stars: 0.7 },
    orbitingStars: 0,
  },
  {
    id: 'sgra',
    name: 'Sagittarius A*',
    short: 'Galactic core',
    blurb: '4.3 million Suns. When a star passes behind the shadow, its light bends into an Einstein ring.',
    metric: 'kerr',
    unitSeconds: massSeconds(4.3e6),
    settings: { ...base, spin: 0.5, temperature: 4600, density: 0.4, bloom: 0.9 },
    disk: { outer: 7, thickness: 0.06 },
    jet: 0,
    exposure: 1,
    camera: { distance: 24, elevation: 0.2, fov: 50 },
    probeRadius: 9,
    sky: { seed: 23, haze: [0.1, 0.07, 0.05], glow: [0.34, 0.2, 0.1], accent: [0.07, 0.09, 0.17], band: 1.3, stars: 2.6 },
    orbitingStars: 16,
  },
  {
    id: 'binary',
    name: 'Binary inspiral',
    short: 'Two holes, one chirp',
    blurb: 'Two holes lose orbital energy to gravitational waves until they merge. Turn the sound on to hear it.',
    metric: 'binary',
    unitSeconds: massSeconds(1e6),
    settings: { ...base, spin: 0, temperature: 7200, density: 0.9, warp: 14 },
    disk: { outer: 0, thickness: 0.1 },
    jet: 0,
    exposure: 1,
    camera: { distance: 23, elevation: 0.42, fov: 48 },
    probeRadius: 16,
    sky: { seed: 31, haze: [0.04, 0.07, 0.12], glow: [0.12, 0.17, 0.28], accent: [0.28, 0.13, 0.17], band: 0.9, stars: 1.2 },
    orbitingStars: 0,
  },
  {
    id: 'wormhole',
    name: 'Ellis wormhole',
    short: 'Two universes',
    blurb: 'A smooth throat with no horizon. Scroll in, or press Fly through, to come out in another universe.',
    metric: 'ellis',
    unitSeconds: 1,
    settings: { ...base, spin: 0, density: 0, bloom: 0.7 },
    disk: { outer: 0, thickness: 0 },
    jet: 0,
    exposure: 1.1,
    camera: { distance: 11, elevation: 0.16, fov: 58 },
    probeRadius: 12,
    sky: { seed: 42, haze: [0.2, 0.11, 0.03], glow: [0.75, 0.42, 0.12], accent: [0.45, 0.14, 0.06], band: 1, stars: 1 },
    farSky: { seed: 57, haze: [0.04, 0.07, 0.2], glow: [0.1, 0.5, 0.65], accent: [0.42, 0.13, 0.65], band: 1, stars: 1.2 },
    orbitingStars: 0,
  },
  {
    id: 'tde',
    name: 'Tidal disruption',
    short: 'A star torn apart',
    blurb: 'A blue star of 5 Suns comes too close to 10 million. Tides pull it into a stream that wraps the hole and flares.',
    metric: 'kerr',
    unitSeconds: massSeconds(HOLE_MASS),
    settings: { ...base, spin: 0.6, temperature: 9500, density: 2, bloom: 1, warp: 10 },
    disk: { outer: 18, thickness: 0.05 },
    jet: 0,
    exposure: 1,
    camera: { distance: 25, elevation: 0.55, fov: 48 },
    probeRadius: 14,
    sky: { seed: 64, haze: [0.05, 0.05, 0.09], glow: [0.13, 0.12, 0.17], accent: [0.05, 0.1, 0.16], band: 0.7, stars: 1.1 },
    orbitingStars: 0,
  },
];

export const presetById = (id: PresetId): Preset => PRESETS.find((p) => p.id === id)!;
