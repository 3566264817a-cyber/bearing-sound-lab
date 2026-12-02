import {
  BearingSpec,
  FaultType,
  computeCharacteristicFrequencies,
} from '../dsp/bearingModels';

export interface AuscultationParams {
  bearing: BearingSpec;
  faultType: FaultType;
  rpm: number;
  severity: number;
  snrDb: number;
  volume?: number;
}

/**
 * Real-time WebAudio Mechanical Bearing Auscultation Stethoscope.
 * Synthesizes:
 *   1. Speed-proportional continuous rolling hum & broadband mechanical friction bed
 *   2. Lookahead-scheduled damped resonant impacts at exact physical BPFI / BPFO / 2xBSF rates
 *   3. Authentic radial load-zone amplitude modulation (f_r for inner race, FTF for ball fault)
 */
export class BearingAuscultationEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private humOsc: OscillatorNode | null = null;
  private humGain: GainNode | null = null;
  private bedSource: AudioBufferSourceNode | null = null;
  private bedFilter: BiquadFilterNode | null = null;
  private bedGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private schedulerTimer: number | null = null;

  private running = false;
  private params: AuscultationParams | null = null;
  private volume = 0.55;

  // Independent phase clocks for primary and secondary (combined) impact trains
  private nextPrimaryImpactTime = 0;
  private nextSecondaryImpactTime = 0;
  private ballImpactToggle = 0;

  public isRunning(): boolean {
    return this.running;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec = 2.0): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Lightly shaped broadband mechanical rolling noise
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = 0.62 * last + 0.38 * white;
      data[i] = Math.max(-1, Math.min(1, last * 1.45));
    }
    return buffer;
  }

  public async start(params: AuscultationParams): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return false;

    this.params = { ...params };
    if (typeof params.volume === 'number') {
      this.volume = Math.max(0, Math.min(1, params.volume));
    }

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    if (this.running) {
      this.applyContinuousBedParams();
      return true;
    }

    const now = ctx.currentTime;

    // Master output bus with gentle limiter curve via Gain
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(this.volume, now + 0.08);
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;

    // Reusable noise buffer
    this.noiseBuffer = this.createNoiseBuffer(ctx, 2.5);

    // Layer 1A: Continuous bearing rolling broadband bed
    const bedSource = ctx.createBufferSource();
    bedSource.buffer = this.noiseBuffer;
    bedSource.loop = true;

    const bedFilter = ctx.createBiquadFilter();
    bedFilter.type = 'bandpass';
    bedFilter.Q.setValueAtTime(1.1, now);

    const bedGain = ctx.createGain();
    bedGain.gain.setValueAtTime(0.08, now);

    bedSource.connect(bedFilter);
    bedFilter.connect(bedGain);
    bedGain.connect(masterGain);
    bedSource.start(now);

    this.bedSource = bedSource;
    this.bedFilter = bedFilter;
    this.bedGain = bedGain;

    // Layer 1B: Subtle low-frequency motor / shaft hum
    const humOsc = ctx.createOscillator();
    humOsc.type = 'triangle';
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.setValueAtTime(220, now);

    const humGain = ctx.createGain();
    humGain.gain.setValueAtTime(0.04, now);

    humOsc.connect(humFilter);
    humFilter.connect(humGain);
    humGain.connect(masterGain);
    humOsc.start(now);

    this.humOsc = humOsc;
    this.humGain = humGain;

    this.running = true;
    this.nextPrimaryImpactTime = now + 0.03;
    this.nextSecondaryImpactTime = now + 0.045;
    this.applyContinuousBedParams();

    // Lookahead scheduler (25ms interval, scheduling 90ms ahead)
    this.schedulerTimer = window.setInterval(() => {
      this.scheduleImpacts();
    }, 25);

    return true;
  }

  public updateParams(params: AuscultationParams): void {
    this.params = { ...params };
    if (typeof params.volume === 'number') {
      this.volume = Math.max(0, Math.min(1, params.volume));
    }
    if (this.running) {
      this.applyContinuousBedParams();
    }
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.masterGain && this.running) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
  }

  private applyContinuousBedParams(): void {
    if (!this.ctx || !this.params || !this.bedFilter || !this.bedGain || !this.humOsc || !this.humGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const { rpm, snrDb, faultType } = this.params;
    const normSpeed = Math.max(0, Math.min(1, (rpm - 300) / 3300));

    // Rolling rumble frequency rises smoothly with RPM
    const bedCenterHz = 180 + normSpeed * 520;
    this.bedFilter.frequency.setTargetAtTime(bedCenterHz, now, 0.05);

    // Lower SNR => slightly louder ambient workshop noise floor
    const noiseFactor = Math.max(0.2, Math.min(1.0, (24 - snrDb) / 30));
    const bedLevel = faultType === 'healthy' ? 0.11 + 0.06 * normSpeed : 0.06 + 0.14 * noiseFactor;
    this.bedGain.gain.setTargetAtTime(bedLevel, now, 0.05);

    // Subtle audible motor shaft hum (shifted to audible bass band when RPM is very low)
    const shaftHz = rpm / 60;
    const audibleHumHz = Math.max(48, Math.min(150, shaftHz * 2));
    this.humOsc.frequency.setTargetAtTime(audibleHumHz, now, 0.05);
    this.humGain.gain.setTargetAtTime(0.035 + 0.03 * normSpeed, now, 0.05);
  }

  private scheduleImpacts(): void {
    if (!this.running || !this.ctx || !this.params || !this.masterGain || !this.noiseBuffer) {
      return;
    }

    const { bearing, faultType, rpm, severity } = this.params;
    if (faultType === 'healthy') {
      this.nextPrimaryImpactTime = this.ctx.currentTime + 0.05;
      this.nextSecondaryImpactTime = this.ctx.currentTime + 0.05;
      return;
    }

    const freqs = computeCharacteristicFrequencies(bearing, rpm);
    const now = this.ctx.currentTime;
    const lookaheadEnd = now + 0.095;

    // Prevent runaway backlog if tab was backgrounded
    if (this.nextPrimaryImpactTime < now - 0.15) {
      this.nextPrimaryImpactTime = now + 0.01;
    }
    if (this.nextSecondaryImpactTime < now - 0.15) {
      this.nextSecondaryImpactTime = now + 0.015;
    }

    const primaryRate =
      faultType === 'inner' || faultType === 'combined'
        ? freqs.bpfiHz
        : faultType === 'outer'
          ? freqs.bpfoHz
          : freqs.bsf2Hz;

    // Cap extreme acoustic impulse scheduling density for CPU stability while preserving pitch feel
    const safePrimaryPeriod = 1 / Math.max(3, Math.min(260, primaryRate));
    let guard = 0;

    while (this.nextPrimaryImpactTime < lookaheadEnd && guard < 24) {
      const t = this.nextPrimaryImpactTime;
      let mod = 1.0;
      let resonanceHz = 2950;

      if (faultType === 'inner' || faultType === 'combined') {
        // Real shaft-rate load zone amplitude modulation (audible rhythmic throbbing!)
        const loadCos = 0.5 * (1 + Math.cos(2 * Math.PI * freqs.shaftHz * t));
        mod = 0.25 + 0.75 * Math.pow(loadCos, 1.45);
        resonanceHz = 3050;
      } else if (faultType === 'ball') {
        const cageCos = 0.5 * (1 + Math.cos(2 * Math.PI * freqs.ftfHz * t));
        const alt = this.ballImpactToggle++ % 2 === 0 ? 1.0 : 0.72;
        mod = alt * (0.28 + 0.72 * Math.pow(cageCos, 1.35));
        resonanceHz = 2700;
      } else {
        // Outer race: uniform sharp clicks
        mod = 0.92 + 0.16 * Math.random();
        resonanceHz = 3200;
      }

      const amp = (0.14 + 0.34 * severity) * mod;
      this.triggerMetallicImpact(t, resonanceHz, amp);

      const microSlip = 1 + (Math.random() * 2 - 1) * 0.015;
      this.nextPrimaryImpactTime += safePrimaryPeriod * microSlip;
      guard++;
    }

    // Secondary outer-race train for combined fault
    if (faultType === 'combined') {
      const safeSecPeriod = 1 / Math.max(3, Math.min(220, freqs.bpfoHz));
      let secGuard = 0;
      while (this.nextSecondaryImpactTime < lookaheadEnd && secGuard < 20) {
        const t = this.nextSecondaryImpactTime;
        const amp = (0.11 + 0.26 * severity) * (0.9 + 0.18 * Math.random());
        this.triggerMetallicImpact(t, 3650, amp);
        this.nextSecondaryImpactTime += safeSecPeriod * (1 + (Math.random() * 2 - 1) * 0.012);
        secGuard++;
      }
    }
  }

  private triggerMetallicImpact(startTime: number, resonanceHz: number, gainPeak: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;

    const ctx = this.ctx;
    const duration = 0.014;

    // 1. Resonant bandpassed noise burst (metallic ball-on-spall crisp click)
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(resonanceHz + (Math.random() - 0.5) * 180, startTime);
    bp.Q.setValueAtTime(9.5, startTime);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gainPeak, startTime + 0.0008);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(bp);
    bp.connect(env);
    env.connect(this.masterGain);

    const offset = Math.random() * Math.max(0.1, this.noiseBuffer.duration - 0.05);
    src.start(startTime, offset, duration + 0.004);
    src.stop(startTime + duration + 0.005);

    // 2. Short damped structural ring sine transient
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(resonanceHz, startTime);

    const oscEnv = ctx.createGain();
    oscEnv.gain.setValueAtTime(0.0001, startTime);
    oscEnv.gain.linearRampToValueAtTime(gainPeak * 0.36, startTime + 0.0006);
    oscEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.009);

    osc.connect(oscEnv);
    oscEnv.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + 0.011);
  }

  public stop(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }

    if (this.ctx && this.masterGain && this.running) {
      const now = this.ctx.currentTime;
      try {
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(0.0001, now, 0.02);
      } catch {
        // ignore if context closing
      }
    }

    try {
      this.bedSource?.stop();
      this.bedSource?.disconnect();
    } catch {
      // already stopped
    }
    try {
      this.humOsc?.stop();
      this.humOsc?.disconnect();
    } catch {
      // already stopped
    }

    this.bedSource = null;
    this.bedFilter = null;
    this.bedGain = null;
    this.humOsc = null;
    this.humGain = null;
    this.masterGain?.disconnect();
    this.masterGain = null;
    this.running = false;
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.noiseBuffer = null;
    this.params = null;
  }
}
