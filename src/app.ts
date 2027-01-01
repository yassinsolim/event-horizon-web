import { SoundEngine } from './audio/engine';
import { BinaryProbe, binaryAt } from './physics/binary';
import { EllisProbe } from './physics/ellisProbe';
import { criticalImpact, dopplerFactor, horizonRadius, iscoRadius, photonOrbitRadius, zamo } from './physics/kerr';
import { KerrProbe } from './physics/kerrProbe';
import { MAX_BETA } from './physics/lorentz';
import type { Probe, ProbeReadout } from './physics/probe';
import { DURATION, Disruption, type TdePhase } from './physics/tde';
import type { Vec3 } from './physics/vec';
import { PRESETS, THROAT, type Preset, type PresetId, type Settings } from './presets';
import { FlightCamera, ObservatoryCamera } from './render/camera';
import { QualityControl, type Quality } from './render/quality';
import { Renderer, type Scene } from './render/renderer';
import { formatClock, formatDuration, formatHourAboard, formatNumber } from './ui/format';
import { OrbitMap } from './ui/map';
import { RayDiagram } from './ui/rayDiagram';

type Mode = 'observatory' | 'flight';

interface SliderSpec {
  key: keyof Settings;
  label: string;
  min: number;
  max: number;
  step: number;
  show: (v: number, preset: Preset) => string;
  /** Scenes it does nothing in. */
  not?: PresetId[];
}

const percent = (v: number) => `${Math.round(v * 100)}%`;
const SLIDERS: SliderSpec[] = [
  { key: 'spin', label: 'Black hole spin a*', min: 0, max: 0.998, step: 0.001, show: (v) => v.toFixed(3), not: ['binary', 'wormhole'] },
  { key: 'temperature', label: 'Disk temperature', min: 1500, max: 15000, step: 50, show: (v) => `${v} K`, not: ['wormhole'] },
  { key: 'density', label: 'Accretion density', min: 0, max: 3, step: 0.01, show: percent, not: ['wormhole'] },
  { key: 'doppler', label: 'Doppler strength', min: 0, max: 1.5, step: 0.01, show: percent, not: ['wormhole'] },
  { key: 'bloom', label: 'Bloom', min: 0, max: 2, step: 0.01, show: percent },
  { key: 'steps', label: 'Lensing ray steps', min: 60, max: 300, step: 5, show: String },
  { key: 'warp', label: 'Time speed', min: 0, max: 30, step: 0.5, show: (v, p) => (v ? `1 s = ${formatDuration(v * p.unitSeconds)}` : 'Paused') },
];

const KEYS: Record<string, [axis: 0 | 1 | 2, sign: 1 | -1]> = { w: [0, 1], s: [0, -1], a: [1, -1], d: [1, 1], q: [2, 1], e: [2, -1] };
/** Ship acceleration, in c per second of wall time. */
const THRUST = 0.055;
const FALL_SECONDS = 2.8;
const PHASES: Record<TdePhase, string> = {
  approach: 'The star falls in',
  stretch: 'Past the Roche radius: torn',
  stream: 'The stream wraps the hole',
  flare: 'Debris collides: flare',
  disk: 'A new disk settles',
};

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export class App {
  private renderer: Renderer;
  private sound = new SoundEngine();
  private quality = new QualityControl();
  private preset: Preset = PRESETS[0];
  private settings: Settings = { ...PRESETS[0].settings };
  private mode: Mode = 'observatory';
  private orbit = new ObservatoryCamera(1.5, 60);
  private flight = new FlightCamera();
  private probe: Probe | null = null;
  private map = new OrbitMap($<HTMLCanvasElement>('map'));
  private held = new Set<string>();
  private autoOrbit = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  private fov = 46;
  private photo = false;
  private time = 0;
  /** Clocks of the hovering camera, in r_s / c. */
  private clocks = { tau: 0, t: 0 };
  private last = 0;
  private wall = 0;
  private fps = 60;
  private frames = 0;
  private fade = 0;
  private fallStart: number | null = null;
  private next: Preset | null = null;
  private readout: ProbeReadout = { r: 1, speed: 0, dilation: 1, redshift: 0 };
  private messageUntil = 0;
  private burns = 0;
  /** Whether the flight view shows what the moving ship sees, and not a camera hovering next to it. */
  private lorentz = true;
  private diagram = new RayDiagram($<HTMLCanvasElement>('ray-diagram'));
  /** Impact parameter of the ray picked in the diagram. */
  private impact = 3.2;
  /** The torn star, and how far into it we are in r_s / c. */
  private disruption: Disruption | null = null;
  private event = 0;

  constructor() {
    this.renderer = new Renderer($<HTMLCanvasElement>('view'));
    const query = new URLSearchParams(location.search);
    const quality = query.get('quality');
    if (quality && [...$<HTMLSelectElement>('quality').options].some((o) => o.value === quality)) {
      this.quality.mode = quality as Quality;
      $<HTMLSelectElement>('quality').value = quality;
    }
    this.buildControls();
    this.bindPointer();
    this.bindKeys();
    this.load(PRESETS.find((p) => p.id === query.get('scene')) ?? PRESETS[0]);
    requestAnimationFrame((now) => {
      this.last = now;
      requestAnimationFrame(this.tick);
    });
  }

  // Interface -------------------------------------------------------------------------------------------------------

  private buildControls(): void {
    $('presets').append(...PRESETS.map((preset) => {
      const button = document.createElement('button');
      button.dataset.preset = preset.id;
      const name = document.createElement('span');
      name.textContent = preset.name;
      const short = document.createElement('small');
      short.textContent = preset.short;
      button.append(name, short);
      button.onclick = () => this.choose(preset);
      return button;
    }));
    for (const spec of SLIDERS) {
      const row = document.createElement('label');
      row.className = 'slider';
      const name = document.createElement('span');
      name.textContent = spec.label;
      const value = document.createElement('output');
      const input = document.createElement('input');
      Object.assign(input, { type: 'range', min: spec.min, max: spec.max, step: spec.step });
      input.dataset.setting = spec.key;
      input.oninput = () => {
        this.settings[spec.key] = Number(input.value);
        value.textContent = spec.show(Number(input.value), this.preset);
      };
      // A changed spin is a different spacetime, so the probe starts over in it.
      if (spec.key === 'spin') input.onchange = () => { if (this.mode === 'flight') this.launch(); };
      row.append(name, value, input);
      $('sliders').append(row);
    }
    $('mode-observe').onclick = () => this.setMode('observatory');
    $('mode-flight').onclick = () => this.setMode('flight');
    $('sound').onclick = () => void this.toggleSound();
    $<HTMLInputElement>('volume').oninput = (e) => this.sound.setVolume(Number((e.target as HTMLInputElement).value));
    $('photo').onclick = () => this.setPhoto(true);
    $('photo-exit').onclick = () => this.setPhoto(false);
    $('export').onclick = () => this.exportPng();
    $<HTMLInputElement>('fov').oninput = (e) => this.setFov(Number((e.target as HTMLInputElement).value));
    $('panel-toggle').onclick = () => this.showPanel($('panel').hidden === true);
    $<HTMLSelectElement>('quality').onchange = (e) => { this.quality.mode = (e.target as HTMLSelectElement).value as Quality; };
    $<HTMLInputElement>('auto-orbit').onchange = (e) => { this.autoOrbit = (e.target as HTMLInputElement).checked; };
    $<HTMLInputElement>('auto-orbit').checked = this.autoOrbit;
    $('reset').onclick = () => this.applySettings();
    $('fly-through').onclick = () => this.flyThrough();
    $('circular').onclick = () => this.say(this.probe?.circularize() ?? '');
    $('slingshot').onclick = () => this.say(this.probe?.slingshot() ?? '');
    $('camera-view').onclick = () => this.switchView();
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-burn]')) {
      const key = button.dataset.burn!;
      const release = () => this.held.delete(key);
      button.onpointerdown = (e) => {
        button.setPointerCapture(e.pointerId);
        this.held.add(key);
      };
      button.onpointerup = button.onpointercancel = release;
      button.oncontextmenu = (e) => e.preventDefault();
    }
    $<HTMLInputElement>('lorentz').checked = this.lorentz;
    $<HTMLInputElement>('lorentz').onchange = (e) => { this.lorentz = (e.target as HTMLInputElement).checked; };
    $('rays-toggle').onclick = () => this.showRays($('rays').hidden === true);
    $('rays-close').onclick = () => this.showRays(false);
    $<HTMLInputElement>('impact').oninput = (e) => { this.impact = Number((e.target as HTMLInputElement).value); };
    const diagram = $<HTMLCanvasElement>('ray-diagram');
    const pick = (e: PointerEvent) => {
      const box = diagram.getBoundingClientRect();
      this.impact = this.diagram.impactAt((e.clientY - box.top) / box.height);
      $<HTMLInputElement>('impact').value = String(this.impact);
    };
    diagram.onpointerdown = (e) => {
      diagram.setPointerCapture(e.pointerId);
      pick(e);
    };
    diagram.onpointermove = (e) => { if (e.buttons) pick(e); };
    $('tde-replay').onclick = () => { this.event = 0; };
    $<HTMLInputElement>('tde-scrub').max = String(DURATION);
    $<HTMLInputElement>('tde-scrub').oninput = (e) => { this.event = Number((e.target as HTMLInputElement).value); };
    this.showPanel(innerWidth > 900);
  }

  private bindPointer(): void {
    const view = $<HTMLCanvasElement>('view');
    const down = new Map<number, [number, number]>();
    const spread = () => {
      const [a, b] = [...down.values()];
      return Math.hypot(a[0] - b[0], a[1] - b[1]);
    };
    view.onpointerdown = (e) => {
      view.setPointerCapture(e.pointerId);
      down.set(e.pointerId, [e.clientX, e.clientY]);
    };
    view.onpointermove = (e) => {
      const from = down.get(e.pointerId);
      if (!from) return;
      const before = down.size === 2 ? spread() : 0;
      down.set(e.pointerId, [e.clientX, e.clientY]);
      if (down.size === 2) this.zoom(Math.log(before / Math.max(spread(), 1)) * 3.5);
      else this.rig.drag(e.clientX - from[0], e.clientY - from[1]);
    };
    view.onpointerup = view.onpointercancel = (e) => down.delete(e.pointerId);
    view.addEventListener('wheel', (e) => {
      e.preventDefault();
      const lines = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      this.zoom(Math.max(-3, Math.min(3, lines / 100)));
    }, { passive: false });
    view.addEventListener('webglcontextlost', () => {
      // The browser took the GPU away. Everything here can be rebuilt, so start over.
      $('message').textContent = 'The graphics card was reset. Reloading.';
      setTimeout(() => location.reload(), 1200);
    });
  }

  private get rig(): ObservatoryCamera | FlightCamera {
    return this.mode === 'flight' ? this.flight : this.orbit;
  }

  private zoom(amount: number): void {
    this.rig.zoom(amount);
  }

  private bindKeys(): void {
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (KEYS[key] && this.mode === 'flight') {
        this.held.add(key);
        return;
      }
      if (e.repeat || (e.target as HTMLElement).tagName === 'SELECT') return;
      if (key >= '1' && key <= String(PRESETS.length)) this.choose(PRESETS[Number(key) - 1]);
      else if (key === 'f') this.setMode(this.mode === 'flight' ? 'observatory' : 'flight');
      else if (key === 'p') this.setPhoto(!this.photo);
      else if (key === 'escape' && this.photo) this.setPhoto(false);
      else if (key === 'm') void this.toggleSound();
      else if (key === 'v' && this.mode === 'flight') this.switchView();
      else if (key === 'l' && this.mode === 'flight') $('lorentz').click();
      else if (key === 'g') this.showRays($('rays').hidden === true);
      else if (key === ' ' && !(e.target as HTMLElement).closest('button, input')) {
        e.preventDefault();
        $('auto-orbit').click();
      }
    });
    addEventListener('keyup', (e) => this.held.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.held.clear());
  }

  private showPanel(open: boolean): void {
    $('panel').hidden = !open;
    $('panel-toggle').setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('panel-open', open);
  }

  private say(text: string, seconds = 4): void {
    $('message').textContent = text;
    this.messageUntil = this.wall + seconds;
  }

  private async toggleSound(): Promise<void> {
    await this.sound.toggle();
    $('sound').textContent = this.sound.on ? 'Sound on' : 'Sound off';
    $('sound').setAttribute('aria-pressed', String(this.sound.on));
    $('volume-box').hidden = !this.sound.on;
  }

  private setFov(fov: number): void {
    this.fov = fov;
    $<HTMLInputElement>('fov').value = String(fov);
    $('fov-value').textContent = `${fov}°`;
  }

  private setPhoto(on: boolean): void {
    this.photo = on;
    document.body.classList.toggle('photo', on);
    $('photo-bar').hidden = !on;
    if (on) $('export').focus();
    else this.setFov(this.preset.camera.fov);
  }

  private switchView(): void {
    this.flight.mode = this.flight.mode === 'chase' ? 'cockpit' : 'chase';
    $('camera-view').firstChild!.textContent = this.flight.mode === 'chase' ? 'Cockpit view ' : 'Chase view ';
  }

  private flyThrough(): void {
    this.setMode('observatory');
    this.orbit.flyThrough(this.preset.camera.distance);
  }

  // Scenes ----------------------------------------------------------------------------------------------------------

  private choose(preset: Preset): void {
    if (preset !== this.preset || this.next) this.next = preset;
  }

  private load(preset: Preset): void {
    this.preset = preset;
    this.time = 0;
    this.clocks = { tau: 0, t: 0 };
    this.fallStart = null;
    const wormhole = preset.metric === 'ellis';
    const nearest = preset.metric === 'binary' ? 8 : 1.5;
    this.orbit = new ObservatoryCamera(nearest, wormhole ? 24 : 60, wormhole);
    this.orbit.reset(preset.camera.distance, preset.camera.elevation);
    this.setFov(preset.camera.fov);
    this.applySettings();
    $('blurb').textContent = preset.blurb;
    $('fly-through').hidden = !wormhole;
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
      button.setAttribute('aria-pressed', String(button.dataset.preset === preset.id));
    }
    for (const spec of SLIDERS) {
      document.querySelector<HTMLElement>(`[data-setting="${spec.key}"]`)!.parentElement!.hidden = spec.not?.includes(preset.id) ?? false;
    }
    this.event = 0;
    this.disruption = preset.id === 'tde' ? new Disruption(this.settings.spin) : null;
    $('tde').hidden = !this.disruption;
    $('rays-toggle').hidden = preset.metric !== 'kerr';
    this.showRays(!$('rays').hidden);
    if (this.mode === 'flight') this.launch();
  }

  private applySettings(): void {
    this.settings = { ...this.preset.settings };
    for (const spec of SLIDERS) {
      const input = document.querySelector<HTMLInputElement>(`[data-setting="${spec.key}"]`)!;
      input.value = String(this.settings[spec.key]);
      (input.previousElementSibling as HTMLElement).textContent = spec.show(this.settings[spec.key], this.preset);
    }
    if (this.mode === 'flight' && this.probe) this.launch();
  }

  private setMode(mode: Mode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.fallStart = null;
    this.held.clear();
    $('mode-observe').setAttribute('aria-pressed', String(mode === 'observatory'));
    $('mode-flight').setAttribute('aria-pressed', String(mode === 'flight'));
    $('flight').hidden = mode !== 'flight';
    $('l-tau').textContent = mode === 'flight' ? 'Ship clock' : 'Camera clock';
    if (mode === 'flight') {
      this.showPanel(false);
      this.launch();
    } else {
      this.probe = null;
      this.showPanel(innerWidth > 900);
    }
  }

  private launch(): void {
    const { metric, probeRadius } = this.preset;
    if (metric === 'kerr') this.probe = new KerrProbe(this.settings.spin, probeRadius, 0.22);
    else if (metric === 'binary') this.probe = new BinaryProbe(this.time, [probeRadius, 0, 0]);
    else this.probe = new EllisProbe(THROAT, probeRadius);
    this.map.clear();
  }

  // Frame -----------------------------------------------------------------------------------------------------------

  private tick = (now: number): void => {
    requestAnimationFrame(this.tick);
    const ms = now - this.last;
    this.last = now;
    if (!this.renderer.ready(this.next ?? this.preset)) return;
    if (this.frames === 0) $('message').textContent = '';
    this.frames++;
    if (ms > 0) this.fps += (1000 / ms - this.fps) * 0.06;
    this.quality.frame(ms);
    const dt = Math.min(ms / 1000, 0.1);
    this.wall += dt;
    if (this.messageUntil && this.wall > this.messageUntil) {
      $('message').textContent = '';
      this.messageUntil = 0;
    }

    if (this.next) {
      this.fade -= dt * 4;
      if (this.fade <= 0) {
        this.fade = 0;
        this.load(this.next);
        this.next = null;
      }
    } else {
      this.fade = Math.min(1, this.fade + dt * 2);
    }

    const step = dt * this.settings.warp;
    if (this.disruption) {
      // Another spin is another spacetime, in which the star takes another path.
      if (this.disruption.spin !== this.settings.spin) this.disruption = new Disruption(this.settings.spin);
      this.event = Math.min(DURATION, this.event + step);
    }
    const thrust = this.fly(dt, step);
    this.orbit.auto = this.autoOrbit && this.mode === 'observatory';
    this.orbit.update(dt);
    const scene = this.compose(thrust);
    this.measure(scene, step);
    const level = this.quality.level;
    const [width, height, scale] = this.canvasSize(level.scale);
    this.renderer.render(scene, level, width, height, scale);
    this.sound.update({
      dilation: this.readout.dilation,
      thrust: Math.min(1, Math.hypot(...thrust)),
      wave: scene.binary && this.settings.warp > 0 ? scene.binary : null,
      fall: scene.fall,
    });
    if (this.frames % 5 === 1) this.showTelemetry();
    if (this.probe && this.frames % 2 === 0) this.map.draw(this.probe, this.preset.metric, this.settings.spin);
    if (!$('rays').hidden && this.frames % 2 === 1) this.drawRays();
  };

  /** Canvas size and the share of it to trace. The canvas never has more pixels than the screen. */
  private canvasSize(scale: number): [number, number, number] {
    const ratio = Math.min(devicePixelRatio || 1, Math.max(1, scale));
    return [Math.max(1, Math.round(innerWidth * ratio)), Math.max(1, Math.round(innerHeight * ratio)), scale / ratio > 1 ? Math.min(scale / ratio, 1.5) : scale / ratio];
  }

  /** Burns and coasts the ship. Returns the thrust along prograde, outward and normal. */
  private fly(dt: number, step: number): Vec3 {
    const thrust: Vec3 = [0, 0, 0];
    const probe = this.probe;
    if (!probe) {
      this.time += step;
      return thrust;
    }
    for (const button of document.querySelectorAll<HTMLElement>('[data-burn]')) button.classList.toggle('firing', this.held.has(button.dataset.burn!));
    if (this.fallStart !== null) {
      this.time += step;
      if (this.wall - this.fallStart > FALL_SECONDS) {
        this.fallStart = null;
        this.fade = 0;
        this.launch();
        this.say('A new probe is in a stable orbit.');
      }
      return thrust;
    }
    for (const key of this.held) if (KEYS[key]) thrust[KEYS[key][0]] += KEYS[key][1];
    if (thrust.some((v) => v !== 0)) {
      const f = THRUST * dt;
      probe.burn(thrust[0] * f, thrust[1] * f, thrust[2] * f);
      this.burns++;
    }
    // The pair's clock and the ship's are the same one.
    probe.step(step);
    this.time = this.preset.metric === 'binary' ? (probe as BinaryProbe).t : this.time + step;
    if (probe.status === 'captured') {
      this.fallStart = this.wall;
      this.say('Horizon crossed. Nothing gets back out, not even light.', FALL_SECONDS);
    } else if (probe.status === 'lost') {
      this.launch();
      this.say('The probe left the system. A new one is in orbit.');
    }
    return thrust;
  }

  private compose(thrust: Vec3): Scene {
    const { preset, settings, probe } = this;
    let camera = this.orbit.camera;
    let ship: Scene['ship'] = null;
    if (probe) {
      const nearest = preset.metric === 'kerr' ? horizonRadius(settings.spin) * 1.04 : preset.metric === 'binary' ? 1.3 : -Infinity;
      const r = probe.readout().r;
      const radius = preset.metric === 'ellis' ? (probe as EllisProbe).radius : r;
      ({ camera, ship } = this.flight.view(probe, r, radius, nearest, this.lorentz));
      if (this.fallStart !== null && this.wall - this.fallStart > FALL_SECONDS * 0.4) ship = null;
    }
    return {
      preset, settings, camera, ship, thrust, fov: this.fov, time: this.time, clock: this.wall,
      binary: preset.metric === 'binary' ? binaryAt(this.time) : null,
      tde: this.disruption?.at(this.event) ?? null,
      fall: this.fallStart === null ? 0 : Math.min(1, (this.wall - this.fallStart) / FALL_SECONDS),
      fade: this.fade,
    };
  }

  /** Readings of the ship, or of a camera that hovers in place. */
  private measure(scene: Scene, step: number): void {
    const { probe, preset } = this;
    if (probe) {
      if (this.fallStart === null) this.readout = probe.readout();
      return;
    }
    const { r, n } = scene.camera;
    const rate = preset.metric === 'kerr' ? zamo(r, n[2], this.settings.spin).alpha : preset.metric === 'binary' ? Math.sqrt(1 - 1 / r) : 1;
    this.clocks.t += step;
    this.clocks.tau += step * rate;
    this.readout = { r, speed: 0, dilation: 1 / rate, redshift: 1 / rate - 1 };
  }

  private showTelemetry(): void {
    const { readout, preset } = this;
    const clocks = this.probe ?? this.clocks;
    const fallen = this.fallStart !== null;
    const set = (id: string, text: string) => {
      const el = $(id);
      if (el.textContent !== text) el.textContent = text;
    };
    set('t-tau', formatClock(clocks.tau * preset.unitSeconds));
    set('t-far', fallen ? '\u221e' : formatClock(clocks.t * preset.unitSeconds));
    set('t-hour', fallen ? 'forever' : formatHourAboard(readout.dilation));
    const wormhole = preset.metric === 'ellis';
    set('l-r', wormhole ? 'From the throat' : 'Distance');
    set('u-r', wormhole ? 'light-s' : 'r\u209b');
    set('t-r', formatNumber(readout.r, 2));
    set('t-v', formatNumber(readout.speed * 100, 1));
    set('t-dil', formatNumber(readout.dilation, readout.dilation < 100 ? 4 : 1));
    set('t-z', formatNumber(readout.redshift, readout.redshift < 100 ? 4 : 1));
    set('t-fps', String(Math.round(this.fps)));
    if (this.probe) {
      const beta = Math.min(readout.speed, MAX_BETA);
      set('boost', `Light ahead ×${dopplerFactor(beta, 1).toFixed(2)}, behind ×${dopplerFactor(beta, -1).toFixed(2)}`);
    }
    if (this.disruption) {
      set('tde-phase', PHASES[this.disruption.phaseAt(this.event)]);
      set('tde-time', formatDuration(this.event * preset.unitSeconds));
      $<HTMLInputElement>('tde-scrub').value = String(this.event);
    }
    const [text, danger] = this.warning();
    set('alert', text);
    $('alert').classList.toggle('danger', danger);
  }

  private warning(): [string, boolean] {
    const { r } = this.readout;
    if (this.preset.metric === 'ellis') {
      return Math.abs(r) < THROAT ? ['In the throat, between two universes', false] : [r < 0 ? 'You are in the other universe' : '', false];
    }
    if (this.preset.metric === 'binary') {
      const pair = binaryAt(this.time);
      if (pair.merged) return ['Merged into one hole', false];
      if (this.probe && r < pair.separation * 1.3) return ['Close to the pair. No steady orbit here.', true];
      return [`Holes ${pair.separation.toFixed(1)} r\u209b apart`, false];
    }
    const { spin } = this.settings;
    const ship = this.probe !== null;
    if (this.fallStart !== null) return ['Inside the horizon. Signal lost.', true];
    if (r < horizonRadius(spin) * 1.35) return [ship ? 'Escape warning: horizon ahead. Burn outward now.' : 'Just above the horizon', true];
    if (r < photonOrbitRadius(spin)) return ['Inside the photon sphere: even light cannot orbit here', true];
    if (r < iscoRadius(spin)) return [ship ? 'Below the ISCO: orbits here spiral in' : 'Below the innermost stable orbit (ISCO)', ship];
    if (r < iscoRadius(spin) * 1.25) return [`Near the ISCO at ${iscoRadius(spin).toFixed(2)} r\u209b`, false];
    return ['', false];
  }

  private showRays(open: boolean): void {
    const on = open && this.preset.metric === 'kerr';
    $('rays').hidden = !on;
    $('rays-toggle').setAttribute('aria-expanded', String(on));
    document.body.classList.toggle('rays-open', on);
  }

  private drawRays(): void {
    const { spin } = this.settings;
    const ray = this.diagram.update(spin, this.impact);
    this.diagram.draw(this.wall);
    const degrees = (ray.deflection * 180) / Math.PI;
    $('ray-b').textContent = `${formatNumber(ray.b, 2)} r\u209b`;
    $('ray-fate').textContent = ray.captured ? 'Captured' : `Bent by ${degrees.toFixed(degrees < 100 ? 1 : 0)}°`;
    $('ray-fate').classList.toggle('captured', ray.captured);
    $('ray-critical').textContent = `${formatNumber(-criticalImpact(-spin), 2)} to ${formatNumber(criticalImpact(spin), 2)} r\u209b`;
    $('ray-photon').textContent = [...new Set([spin, -spin].map((s) => photonOrbitRadius(s).toFixed(2)))].join(' and ') + ' r\u209b';
    $('ray-isco').textContent = `${iscoRadius(spin).toFixed(2)} r\u209b`;
  }

  private exportPng(): void {
    const canvas = $<HTMLCanvasElement>('view');
    const ratio = Math.max(1, Math.min(2, devicePixelRatio || 1));
    // Drawn and read in one task, so the picture is still in the canvas.
    this.renderer.render(this.compose([0, 0, 0]), this.quality.level, Math.round(innerWidth * ratio), Math.round(innerHeight * ratio), 1);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `event-horizon-${this.preset.id}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    }, 'image/png');
  }

  /** State for the browser tests. */
  inspect() {
    return {
      preset: this.preset.id, mode: this.mode, photo: this.photo, frames: this.frames, fps: this.fps, fade: this.fade, fov: this.fov,
      readout: this.readout, tau: (this.probe ?? this.clocks).tau, t: (this.probe ?? this.clocks).t,
      settings: { ...this.settings }, falling: this.fallStart !== null, burns: this.burns, traced: this.renderer.traced,
      merged: this.preset.metric === 'binary' && binaryAt(this.time).merged, distance: this.orbit.distance,
      glError: this.renderer.error, device: this.renderer.device, sound: this.sound.state,
      lorentz: this.lorentz, beta: this.compose([0, 0, 0]).camera.beta,
      tde: this.disruption && { time: this.event, phase: this.disruption.phaseAt(this.event), flare: this.disruption.at(this.event).flare },
      ray: $('rays').hidden ? null : { ...this.diagram.update(this.settings.spin, this.impact), points: undefined },
    };
  }
}
