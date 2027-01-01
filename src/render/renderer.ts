import type { BinaryState } from '../physics/binary';
import { BINARY_RS } from '../physics/binary';
import { iscoRadius } from '../physics/kerr';
import { PIECES, STAR_KELVIN, STAR_RADIUS, type TdeState } from '../physics/tde';
import { normalize, type Vec3 } from '../physics/vec';
import { THROAT, type Preset, type Settings, type SkyPalette } from '../presets';
import { fragmentShaders, ownVertexShaders, vertexShader, type ProgramName } from '../shaders';
import type { Camera, ShipView } from './camera';
import { createTarget, deleteTarget, startProgram, type Format, type Program, type Target } from './gl';
import type { Level } from './quality';

export interface Scene {
  preset: Preset;
  settings: Settings;
  /** Simulated time in r_s / c, and wall time in seconds. */
  time: number;
  clock: number;
  camera: Camera;
  /** Vertical field of view in degrees. */
  fov: number;
  ship: ShipView | null;
  thrust: Vec3;
  binary: BinaryState | null;
  tde: TdeState | null;
  fall: number;
  fade: number;
}

const BLOOM_LEVELS = 7;

/** Background stars on tilted circles. One passes close behind the hole as seen from the default view. */
function orbiters(time: number, count: number): Float32Array {
  const out = new Float32Array(16 * 4);
  for (let i = 0; i < count; i++) {
    const tilt = -0.2 + ((i * 0.37) % 1) * 0.5 * (i % 2 ? 1 : -1) * (i > 3 ? 1 : 0.06);
    const node = i * 2.399;
    const phase = node + time * (0.012 + 0.0016 * (i % 5)) * (i % 3 ? 1 : -1);
    const x = Math.cos(phase);
    const y = Math.sin(phase);
    // Tilted bands near the height of the point opposite the camera.
    const z = Math.tan(tilt) + (i > 3 ? 0.35 * Math.sin(phase + node) : 0);
    out.set([...normalize([x, y, z]), 0.008 + 0.006 * ((i * 0.71) % 1)], i * 4);
  }
  return out;
}

export class Renderer {
  private gl: WebGL2RenderingContext;
  private programs: Record<ProgramName, Program>;
  private parallel: { COMPLETION_STATUS_KHR: number } | null;
  private hdr: Format;
  private ldr: Format;
  private scene: Target | null = null;
  private graded: Target | null = null;
  private bloom: Target[] = [];
  private map: Target | null = null;
  private skies = new Map<string, WebGLTexture>();
  private frame = 0;
  /** Size that was last traced, for the readout. */
  traced: [number, number] = [0, 0];

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    const float = gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float');
    this.ldr = { internal: gl.RGBA8, type: gl.UNSIGNED_BYTE };
    this.hdr = float ? { internal: gl.RGBA16F, type: gl.HALF_FLOAT } : this.ldr;
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    this.programs = Object.fromEntries(
      Object.entries(fragmentShaders).map(([name, source]) => [name, startProgram(gl, name, ownVertexShaders[name as ProgramName] ?? vertexShader, source)]),
    ) as Record<ProgramName, Program>;
    gl.bindVertexArray(gl.createVertexArray());
  }

  /** Whether the driver has finished compiling what this preset needs. */
  ready(preset: Preset): boolean {
    const own: ProgramName[] = preset.metric === 'kerr' ? ['kerr', 'diskMap'] : preset.metric === 'binary' ? ['binary', 'binaryMap'] : ['ellis'];
    if (preset.id === 'tde') own.push('stream');
    return [...own, 'skyBake', 'ship', 'down', 'up', 'composite', 'fxaa'].every((name) => this.programs[name as ProgramName].done(this.parallel));
  }

  get error(): number {
    return this.gl.getError();
  }

  get device(): string {
    const info = this.gl.getExtension('WEBGL_debug_renderer_info');
    return String(this.gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : this.gl.RENDERER));
  }

  private draw(target: Target | null, name: ProgramName, values: Parameters<Program['use']>[0], textures: [string, number, WebGLTexture][] = [], vertices = 3): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.buffer : null);
    gl.viewport(0, 0, target ? target.width : this.canvas.width, target ? target.height : this.canvas.height);
    const units: Record<string, number> = {};
    textures.forEach(([uniform, kind, texture], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(kind, texture);
      units[uniform] = unit;
    });
    this.programs[name].use({ ...values, ...units });
    gl.drawArrays(gl.TRIANGLES, 0, vertices);
  }

  private sky(palette: SkyPalette, size: number): WebGLTexture {
    const key = `${palette.seed}/${size}`;
    const old = this.skies.get(key);
    if (old) return old;
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, texture);
    gl.texStorage2D(gl.TEXTURE_CUBE_MAP, Math.log2(size) + 1, gl.RGBA8, size, size);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const buffer = gl.createFramebuffer();
    for (let face = 0; face < 6; face++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, texture, 0);
      this.draw({ texture, buffer, width: size, height: size }, 'skyBake', {
        uFace: face, uSeed: palette.seed, uHaze: palette.haze, uGlow: palette.glow, uAccent: palette.accent, uBand: palette.band,
      });
    }
    gl.deleteFramebuffer(buffer);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, texture);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    // Two skies cover every preset; older ones would only hold memory.
    if (this.skies.size >= 2) {
      const [first, stale] = this.skies.entries().next().value!;
      gl.deleteTexture(stale);
      this.skies.delete(first);
    }
    this.skies.set(key, texture);
    return texture;
  }

  private resize(width: number, height: number): void {
    const { gl } = this;
    if (this.scene?.width === width && this.scene.height === height) return;
    for (const t of [this.scene, this.graded, ...this.bloom]) if (t) deleteTarget(gl, t);
    this.scene = createTarget(gl, width, height, this.hdr);
    this.graded = createTarget(gl, width, height, this.ldr);
    this.bloom = [];
    for (let i = 1, w = width, h = height; i <= BLOOM_LEVELS; i++) {
      w = Math.max(2, w >> 1);
      h = Math.max(2, h >> 1);
      this.bloom.push(createTarget(gl, w, h, this.hdr));
    }
  }

  private plasma(s: Scene, level: Level): void {
    const { gl } = this;
    const square = s.preset.metric === 'binary';
    const width = square ? level.mapWidth / 2 : level.mapWidth;
    const height = square ? width : width / 4;
    if (this.map?.width !== width || this.map.height !== height) {
      if (this.map) deleteTarget(gl, this.map);
      this.map = createTarget(gl, width, height, this.ldr, gl.REPEAT);
    }
    if (square) {
      this.draw(this.map, 'binaryMap', { uTime: s.time, uSpan: this.binarySpan(s), uSeparation: s.binary!.separation, uRs: BINARY_RS });
    } else {
      this.draw(this.map, 'diskMap', {
        uTime: s.time, uSpin: s.settings.spin, uDisk: this.disk(s), uSpiral: s.preset.id === 'sgra' ? 1.6 : 0.7,
        uRing: s.tde ? [s.tde.ring.radius, s.tde.ring.amount] : [0, 0],
      });
      if (s.tde && s.tde.phase !== 'approach') {
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.MAX);
        this.draw(this.map, 'stream', {
          uPoint: s.tde.points, uGas: s.tde.gas, uDisk: this.disk(s), uThick: s.preset.disk.thickness, uTime: s.time,
        }, [], (PIECES - 1) * 18);
        gl.blendEquation(gl.FUNC_ADD);
        gl.disable(gl.BLEND);
      }
    }
  }

  /** Inner and outer edge. A torn star's debris has no disk to end at the ISCO. */
  private disk(s: Scene): [number, number] {
    return [s.tde ? 1.9 : iscoRadius(s.settings.spin), s.preset.disk.outer];
  }

  private binarySpan(s: Scene): number {
    return Math.max(s.binary!.separation * 2.55, 6.8);
  }

  /** Draws one frame at `width` x `height` canvas pixels, traced at `scale` of that. */
  render(s: Scene, level: Level, width: number, height: number, scale: number): void {
    const { gl, canvas } = this;
    this.frame++;
    const { preset, settings, camera } = s;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const tw = Math.max(16, Math.round(width * scale));
    const th = Math.max(16, Math.round(height * scale));
    this.resize(tw, th);
    this.traced = [tw, th];
    gl.disable(gl.BLEND);

    const sky = this.sky(preset.sky, level.skySize);
    const farSky = preset.farSky && this.sky(preset.farSky, level.skySize);
    if (preset.metric !== 'ellis') this.plasma(s, level);

    const aspect = width / height;
    // A narrow window widens the view, so the disk still fits.
    const tan = Math.tan((s.fov * Math.PI) / 360) * Math.max(1, 1.15 / aspect);
    const tans = [tan * aspect, tan];
    const values = {
      uTan: tans, uView: camera.view, uCamN: camera.n, uCamR: camera.r, uBeta: camera.beta,
      uSteps: Math.round(settings.steps * level.steps), uSamples: level.samples,
      uTime: s.time, uFrame: this.frame % 64,
      uTemp: settings.temperature, uDensity: settings.density, uDoppler: settings.doppler,
      uStars: preset.sky.stars, uStarTint: [1, 1, 1], uSkyTexel: Math.PI / 2 / level.skySize,
      uOrbiters: orbiters(s.time, preset.orbitingStars), uOrbiterCount: preset.orbitingStars,
    };
    const skyTexture: [string, number, WebGLTexture] = ['uSky', gl.TEXTURE_CUBE_MAP, sky];
    if (preset.metric === 'kerr') {
      const star = s.tde?.star;
      this.draw(this.scene, 'kerr', {
        ...values, uSpin: settings.spin, uDisk: this.disk(s), uThick: preset.disk.thickness, uJet: preset.jet,
        // Debris starts as hot as the star and cools as it spreads into a ring.
        uFlare: s.tde?.flare ?? 0, uOwnHeat: s.tde ? 1.1 - 0.65 * s.tde.ring.amount : 0, uStarKelvin: STAR_KELVIN,
        uStar: star ? [star.x, star.y, STAR_RADIUS, star.stretch] : [1, 0, 1, 1],
        uStarMotion: star ? [...star.u, star.whole] : [1, 0, 0, 0],
      }, [skyTexture, ['uMap', gl.TEXTURE_2D, this.map!.texture]]);
    } else if (preset.metric === 'binary') {
      const b = s.binary!;
      // After the merger both lenses sit at the centre and act as one.
      const rs = b.merged ? [1, 0] : BINARY_RS;
      this.draw(this.scene, 'binary', {
        ...values,
        uHole: [...b.positions[0], rs[0], ...b.positions[1], rs[1]],
        uSpan: this.binarySpan(s), uTurn: [Math.cos(b.phase), Math.sin(b.phase)], uOmega: b.merged ? 0 : b.omega,
        uThick: preset.disk.thickness, uStrain: b.strain, uPhase: b.phase,
      }, [skyTexture, ['uMap', gl.TEXTURE_2D, this.map!.texture]]);
    } else {
      this.draw(this.scene, 'ellis', { ...values, uThroat: THROAT, uRim: [0.05, 0.03, 0.012], uRimFar: [0.012, 0.03, 0.055] },
        [skyTexture, ['uSkyFar', gl.TEXTURE_CUBE_MAP, farSky!]]);
    }

    if (s.ship) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const far = camera.r < 0 && preset.farSky;
      const sun = preset.metric === 'ellis' ? (far ? [0.5, 1.1, 1.6] : [1.6, 1.1, 0.6]) : [1.9, 1.35, 0.85];
      this.draw(this.scene, 'ship', {
        uTan: tans, uShip: s.ship.position, uAxes: s.ship.axes, uSun: s.ship.sun, uSunColor: sun, uThrust: s.thrust, uScale: 0.42, uTime: s.clock,
      });
      gl.disable(gl.BLEND);
    }

    let source = this.scene!;
    this.bloom.forEach((target, i) => {
      this.draw(target, 'down', { uTexel: [1 / source.width, 1 / source.height], uFirst: i === 0 }, [['uTex', gl.TEXTURE_2D, source.texture]]);
      source = target;
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.bloom.length - 1; i > 0; i--) {
      const from = this.bloom[i];
      this.draw(this.bloom[i - 1], 'up', { uTexel: [1 / from.width, 1 / from.height], uGain: 0.85 }, [['uTex', gl.TEXTURE_2D, from.texture]]);
    }
    gl.disable(gl.BLEND);

    this.draw(this.graded, 'composite', {
      uBloom: settings.bloom, uExposure: preset.exposure, uFade: s.fade, uFall: s.fall, uAspect: aspect,
    }, [['uTex', gl.TEXTURE_2D, this.scene!.texture], ['uBloomTex', gl.TEXTURE_2D, this.bloom[0].texture]]);
    this.draw(null, 'fxaa', { uTexel: [1 / tw, 1 / th] }, [['uTex', gl.TEXTURE_2D, this.graded!.texture]]);
  }
}
