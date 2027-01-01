export type Quality = 'auto' | 'ultra' | 'high' | 'medium' | 'fast';

export interface Level {
  /** Traced pixels per CSS pixel, along one side. */
  scale: number;
  /** Plasma samples per crossing of the disk. */
  samples: number;
  /** Share of the chosen ray steps. */
  steps: number;
  mapWidth: number;
  skySize: number;
}

const level = (scale: number, samples: number, steps: number, mapWidth: number, skySize: number): Level => ({ scale, samples, steps, mapWidth, skySize });

const FIXED: Record<Exclude<Quality, 'auto'>, Level> = {
  ultra: level(1.5, 9, 1.3, 2048, 1024),
  high: level(1, 6, 1, 2048, 1024),
  medium: level(0.7, 5, 0.85, 1024, 1024),
  fast: level(0.45, 3, 0.65, 1024, 512),
};

const LADDER: Level[] = [
  level(0.3, 3, 0.5, 512, 512),
  level(0.4, 3, 0.65, 1024, 512),
  level(0.52, 4, 0.75, 1024, 512),
  level(0.66, 4, 0.85, 1024, 512),
  level(0.82, 5, 1, 2048, 512),
  level(1, 6, 1, 2048, 512),
  level(1.25, 7, 1, 2048, 512),
];

/** Frame times, in ms, between which Auto leaves the level alone: 60 FPS needs 16.7. */
const SLOW = 18.5;
const GOOD = 17.2;

/** Picks the level. Auto climbs while frames arrive on time and steps down when they do not. */
export class QualityControl {
  mode: Quality = 'auto';
  private rung = 3;
  private sum = 0;
  private count = 0;
  private goodWindows = 0;
  /** A rung that proved too slow, and how many windows to keep off it. */
  private ceiling = LADDER.length;
  private ceilingWindows = 0;

  get level(): Level {
    return this.mode === 'auto' ? LADDER[this.rung] : FIXED[this.mode];
  }

  /** Feeds one frame time. Returns true if the level changed. */
  frame(ms: number): boolean {
    // Longer gaps are a hidden tab or a stall, unless they keep coming.
    if (this.mode !== 'auto') return false;
    this.sum += Math.min(ms, 400);
    this.count++;
    if (this.count < 30 && this.sum < 1200) return false;
    const mean = this.sum / this.count;
    this.sum = 0;
    this.count = 0;
    if (this.ceilingWindows > 0 && --this.ceilingWindows === 0) this.ceiling = LADDER.length;
    if (mean > SLOW && this.rung > 0) {
      this.ceiling = this.rung;
      this.ceilingWindows = 60;
      this.goodWindows = 0;
      this.rung = Math.max(0, this.rung - (mean > 40 ? 2 : 1));
      return true;
    }
    this.goodWindows = mean < GOOD ? this.goodWindows + 1 : 0;
    if (this.goodWindows >= 3 && this.rung + 1 < this.ceiling) {
      this.goodWindows = 0;
      this.rung++;
      return true;
    }
    return false;
  }
}
