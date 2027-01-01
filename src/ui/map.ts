import { binaryAt, BINARY_RS, type BinaryProbe } from '../physics/binary';
import type { EllisProbe } from '../physics/ellisProbe';
import { horizonRadius, iscoRadius, photonOrbitRadius } from '../physics/kerr';
import type { Probe } from '../physics/probe';
import type { Metric } from '../presets';
import { THROAT } from '../presets';

interface Point {
  x: number;
  y: number;
  /** Beyond the wormhole. */
  far: boolean;
}

const spot = (probe: Probe, metric: Metric): Point => {
  const r = metric === 'ellis' ? Math.abs((probe as EllisProbe).l) + THROAT : probe.readout().r;
  const [x, y] = probe.n;
  return { x: x * r, y: y * r, far: metric === 'ellis' && (probe as EllisProbe).l < 0 };
};

/** Top view of the orbit: where the ship has been and where it will coast. */
export class OrbitMap {
  private trail: Point[] = [];
  private path: Point[] = [];
  private tick = 0;

  constructor(private canvas: HTMLCanvasElement) {}

  clear(): void {
    this.trail = [];
    this.path = [];
    this.tick = 0;
  }

  draw(probe: Probe, metric: Metric, spin: number): void {
    const now = spot(probe, metric);
    this.trail.push(now);
    if (this.trail.length > 420) this.trail.shift();
    if (this.tick++ % 6 === 0) this.path = this.predict(probe, metric, Math.hypot(now.x, now.y));

    const ctx = this.canvas.getContext('2d')!;
    const size = this.canvas.width;
    const reach = this.path.reduce((m, p) => Math.max(m, Math.hypot(p.x, p.y)), Math.hypot(now.x, now.y));
    const scale = (size / 2 - 14) / Math.max(5, Math.min(reach, Math.hypot(now.x, now.y) * 2.2));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.setTransform(scale, 0, 0, -scale, size / 2, size / 2);
    const px = 1 / scale;

    const circle = (x: number, y: number, r: number, style: string, fill = false, dash: number[] = []) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.setLineDash(dash.map((d) => d * px));
      ctx.lineWidth = 2 * px;
      ctx[fill ? 'fillStyle' : 'strokeStyle'] = style;
      if (fill) ctx.fill();
      else ctx.stroke();
    };
    if (metric === 'kerr') {
      circle(0, 0, iscoRadius(spin), 'rgb(255 176 97 / 0.6)', false, [6, 6]);
      circle(0, 0, photonOrbitRadius(spin), 'rgb(241 233 220 / 0.55)');
      circle(0, 0, horizonRadius(spin), '#000', true);
      circle(0, 0, horizonRadius(spin), 'rgb(255 106 74 / 0.9)');
    } else if (metric === 'binary') {
      const pair = binaryAt((probe as BinaryProbe).t);
      pair.positions.forEach((p, i) => {
        circle(p[0], p[1], pair.merged ? 1 : BINARY_RS[i], '#000', true);
        circle(p[0], p[1], pair.merged ? 1 : BINARY_RS[i], 'rgb(255 106 74 / 0.9)');
      });
    } else {
      circle(0, 0, THROAT, now.far ? 'rgb(110 200 255 / 0.9)' : 'rgb(255 176 97 / 0.9)');
    }

    const line = (points: Point[], near: string, far: string, dash: number[]) => {
      ctx.setLineDash(dash.map((d) => d * px));
      ctx.lineWidth = 2.5 * px;
      for (const side of [false, true]) {
        ctx.beginPath();
        points.forEach((p, i) => {
          if (i > 0 && p.far === side) {
            ctx.moveTo(points[i - 1].x, points[i - 1].y);
            ctx.lineTo(p.x, p.y);
          }
        });
        ctx.strokeStyle = side ? far : near;
        ctx.stroke();
      }
    };
    line(this.trail, 'rgb(255 176 97 / 0.9)', 'rgb(110 200 255 / 0.9)', []);
    line(this.path, 'rgb(241 233 220 / 0.5)', 'rgb(180 150 255 / 0.7)', []);
    circle(now.x, now.y, 5 * px, '#fff', true);
  }

  private predict(probe: Probe, metric: Metric, r: number): Point[] {
    const ghost = probe.clone();
    const points = [spot(ghost, metric)];
    const dt = metric === 'ellis' ? 0.5 : (2 * Math.PI * Math.max(r, 3) ** 1.5 * 1.45) / 160;
    for (let i = 0; i < 160 && ghost.status === 'flying'; i++) {
      ghost.step(dt);
      points.push(spot(ghost, metric));
    }
    return points;
  }
}
