import { expect, it } from 'vitest';
import { QualityControl } from '../render/quality';

const feed = (q: QualityControl, ms: number, frames: number) => {
  for (let i = 0; i < frames; i++) q.frame(ms);
};

it('climbs on a fast GPU, drops on a slow one and stays within the ladder', () => {
  const q = new QualityControl();
  const start = q.level.scale;
  feed(q, 16.6, 2000);
  expect(q.level.scale).toBeGreaterThan(start);
  feed(q, 90, 2000);
  expect(q.level.scale).toBeLessThan(start);
  feed(q, 90, 2000);
  expect(q.level.scale).toBeGreaterThan(0);
});

it('does not flip between a rung that is too slow and the one below', () => {
  const q = new QualityControl();
  let changes = 0;
  // A GPU that manages 60 FPS up to scale 0.7.
  for (let i = 0; i < 1800; i++) if (q.frame(q.level.scale > 0.7 ? 24 : 16.6)) changes++;
  expect(q.level.scale).toBeLessThanOrEqual(0.7);
  expect(changes).toBeLessThanOrEqual(4);
});

it('leaves a fixed quality alone', () => {
  const q = new QualityControl();
  q.mode = 'high';
  feed(q, 200, 500);
  expect(q.level.scale).toBe(1);
});
