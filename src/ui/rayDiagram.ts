import { criticalImpact, horizonRadius, iscoRadius, photonOrbitRadius } from '../physics/kerr';
import { lightPath, ringImpact, type LightPath } from '../physics/rays';

/** Half the width of the picture, in r_s. */
export const REACH = 8.5;
/** Where the eye sits, straight behind the hole as seen from the incoming light. */
const EYE = 7.4;
const SPACING = 0.75;
const COLOURS = { captured: '#ff6a4a', deflected: '#7fc4ff', ring: '#ffb061', critical: '#d6a8ff', chosen: '#ffffff' };

type Kind = keyof typeof COLOURS;
interface Drawn {
  kind: Kind;
  path: Path2D;
}

const sketch = ({ points }: LightPath): Path2D => {
  const path = new Path2D();
  for (let i = 0; i < points.length; i += 2) path.lineTo(points[i], points[i + 1]);
  return path;
};

/** Light in the equatorial plane, seen from above the north pole: parallel rays come in from the right. */
export class RayDiagram {
  private spin = -1;
  private rays: Drawn[] = [];
  private chosen: LightPath = lightPath(0, 0, 0);
  private chosenPath = new Path2D();

  constructor(private canvas: HTMLCanvasElement) {}

  /** Traces the whole fan again if the spin or the chosen ray changed. Returns the chosen ray. */
  update(spin: number, b: number): LightPath {
    const reach = REACH * Math.SQRT2;
    if (spin !== this.spin) {
      const kinds: [Kind, number][] = [];
      for (let i = -11; i <= 11; i++) kinds.push(['deflected', i * SPACING]);
      for (const side of [1, -1] as const) {
        kinds.push(['ring', ringImpact(spin, side, EYE)]);
        // Just outside the limit, so that it circles the photon orbit before it leaves.
        kinds.push(['critical', side * criticalImpact(side * spin) * 1.00002]);
      }
      this.rays = kinds.map(([kind, impact]) => {
        const ray = lightPath(impact, spin, reach);
        return { kind: ray.captured ? 'captured' : kind, path: sketch(ray) };
      });
    }
    if (spin !== this.spin || b !== this.chosen.b) {
      this.chosen = lightPath(b, spin, reach);
      this.chosenPath = sketch(this.chosen);
    }
    this.spin = spin;
    return this.chosen;
  }

  /** Impact parameter under a pointer at `y`, a share of the canvas height. */
  impactAt(y: number): number {
    return Math.min(8, Math.max(-8, (1 - 2 * y) * REACH));
  }

  /** `clock` in seconds moves the pulses of light along. */
  draw(clock: number): void {
    const { canvas, spin } = this;
    const ctx = canvas.getContext('2d')!;
    const scale = canvas.width / 2 / REACH;
    const px = 1 / scale;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, -scale, canvas.width / 2, canvas.height / 2);
    ctx.lineJoin = 'round';

    const line = (path: Path2D, colour: string, width: number, alpha: number) => {
      ctx.strokeStyle = colour;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width * px;
      ctx.setLineDash([]);
      ctx.stroke(path);
      ctx.globalAlpha = 1;
      ctx.lineWidth = (width + 1.5) * px;
      ctx.setLineDash([0.35, 3.65]);
      ctx.lineDashOffset = -clock * 2.2;
      ctx.stroke(path);
      ctx.setLineDash([]);
    };
    for (const { kind, path } of this.rays) line(path, COLOURS[kind], kind === 'ring' || kind === 'critical' ? 2.6 : 1.6, kind === 'ring' || kind === 'critical' ? 0.9 : 0.5);

    const circle = (r: number, colour: string, dash: number[] = []) => {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, 2 * Math.PI);
      ctx.setLineDash(dash.map((d) => d * px));
      ctx.lineWidth = 2.2 * px;
      ctx.strokeStyle = colour;
      ctx.stroke();
      ctx.setLineDash([]);
    };
    ctx.beginPath();
    ctx.arc(0, 0, horizonRadius(spin), 0, 2 * Math.PI);
    ctx.fillStyle = '#000';
    ctx.fill();
    circle(horizonRadius(spin), COLOURS.captured);
    circle(photonOrbitRadius(spin), '#f1e9dc', [7, 5]);
    if (spin > 0) circle(photonOrbitRadius(-spin), '#f1e9dc', [7, 5]);
    circle(iscoRadius(spin), '#8fd6a0', [2, 6]);
    line(this.chosenPath, COLOURS.chosen, 3.4, 1);

    // The eye that sees the ring.
    ctx.beginPath();
    ctx.arc(-EYE, 0, 7 * px, 0, 2 * Math.PI);
    ctx.fillStyle = COLOURS.ring;
    ctx.fill();
  }
}
