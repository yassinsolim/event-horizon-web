/** All sound is synthesized: a drone, thruster noise and the binary's chirp. Nothing plays until the user asks. */
export interface SoundState {
  /** Far-away time per local time; the drone sinks as it grows. */
  dilation: number;
  /** Engine, 0 to 1. */
  thrust: number;
  /** Binary only: orbital angular velocity and relative wave strain. */
  wave: { omega: number; strain: number } | null;
  /** Fall through the horizon, 0 to 1. */
  fall: number;
}

const DRONE = [[32.7, 0.5], [49.1, 0.26], [65.6, 0.2], [98.4, 0.07]] as const;

/** Maps the pair's wave frequency into hearing range: about 40 Hz at the start, 480 Hz at the merger. */
export const chirpFrequency = (omega: number): number => 40 * (omega / 0.0437) ** 0.95;

export class SoundEngine {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private drones: OscillatorNode[] = [];
  private filter!: BiquadFilterNode;
  private thruster!: GainNode;
  private chirp!: OscillatorNode;
  private chirpGain!: GainNode;
  volume = 0.6;
  on = false;

  private start(): AudioContext {
    const ctx = new AudioContext();
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const limiter = ctx.createDynamicsCompressor();
    this.master.connect(limiter).connect(ctx.destination);

    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 220;
    this.filter.Q.value = 2;
    const sway = ctx.createOscillator();
    const swayDepth = ctx.createGain();
    sway.frequency.value = 0.07;
    swayDepth.gain.value = 70;
    sway.connect(swayDepth).connect(this.filter.frequency);
    sway.start();
    this.filter.connect(this.master);
    for (const [frequency, level] of DRONE) {
      // A detuned pair beats slowly.
      for (const detune of [-5, 6]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = frequency < 60 ? 'sine' : 'triangle';
        osc.frequency.value = frequency;
        osc.detune.value = detune;
        gain.gain.value = level * 0.5;
        osc.connect(gain).connect(this.filter);
        osc.start();
        this.drones.push(osc);
      }
    }

    const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const loop = (type: BiquadFilterType, frequency: number, q: number, out: AudioNode) => {
      const source = ctx.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      const shape = ctx.createBiquadFilter();
      shape.type = type;
      shape.frequency.value = frequency;
      shape.Q.value = q;
      source.connect(shape).connect(out);
      source.start();
    };
    const wind = ctx.createGain();
    wind.gain.value = 0.12;
    wind.connect(this.master);
    loop('bandpass', 130, 1.2, wind);
    this.thruster = ctx.createGain();
    this.thruster.gain.value = 0;
    this.thruster.connect(this.master);
    loop('bandpass', 2400, 0.6, this.thruster);

    this.chirp = ctx.createOscillator();
    this.chirp.type = 'sine';
    this.chirpGain = ctx.createGain();
    this.chirpGain.gain.value = 0;
    this.chirp.connect(this.chirpGain).connect(this.master);
    this.chirp.start();
    return ctx;
  }

  /** Call from a click or key press: browsers only start sound then. */
  async toggle(): Promise<void> {
    this.on = !this.on;
    if (this.on && !this.context) this.context = this.start();
    if (!this.context) return;
    if (this.on) await this.context.resume();
    this.setVolume(this.volume);
  }

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.context) this.master.gain.setTargetAtTime(this.on ? volume * volume : 0, this.context.currentTime, 0.12);
  }

  update(s: SoundState): void {
    const ctx = this.context;
    if (!ctx || !this.on) return;
    const now = ctx.currentTime;
    // The true shift would leave hearing range close in, so bend by its square root and stop two octaves down.
    const bend = Math.max(0.25, 1 / Math.sqrt(Math.min(Number.isFinite(s.dilation) ? s.dilation : 16, 16))) * (1 - 0.6 * s.fall);
    this.drones.forEach((osc, i) => osc.frequency.setTargetAtTime(DRONE[i >> 1][0] * bend, now, 0.3));
    this.thruster.gain.setTargetAtTime(s.thrust * 0.16, now, 0.05);
    if (s.wave) this.chirp.frequency.setTargetAtTime(chirpFrequency(s.wave.omega), now, 0.03);
    this.chirpGain.gain.setTargetAtTime(s.wave ? 0.3 * s.wave.strain ** 1.5 : 0, now, 0.05);
  }

  /** Current level and pitch of the output, for the tests. */
  get state(): { running: boolean; gain: number; droneHz: number; chirpGain: number } {
    return {
      running: this.context?.state === 'running',
      gain: this.context ? this.master.gain.value : 0,
      droneHz: this.drones[0]?.frequency.value ?? 0,
      chirpGain: this.context ? this.chirpGain.gain.value : 0,
    };
  }
}
