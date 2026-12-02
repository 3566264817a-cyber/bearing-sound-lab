import {
  BearingSpec,
  CharacteristicFrequencies,
  FaultType,
  computeCharacteristicFrequencies,
} from './bearingModels';

export interface SynthesisParams {
  bearing: BearingSpec;
  faultType: FaultType;
  rpm: number;
  /** Fault severity in [0.1, 1.0] */
  severity: number;
  /** Industrial background noise SNR in dB, e.g. [-6, +24] */
  snrDb: number;
  /** Sampling rate in Hz (default 12000 Hz matching CWRU Drive End) */
  sampleRateHz?: number;
  /** Number of samples (power of 2, default 16384 -> df = 0.732 Hz) */
  sampleCount?: number;
  /** Deterministic PRNG seed */
  seed?: number;
  /** Small bounded random slip jitter fraction of impulse period (default 0.0025) */
  slipJitter?: number;
}

export interface SynthesizedVibration {
  signal: Float64Array;
  sampleRateHz: number;
  durationSec: number;
  frequencies: CharacteristicFrequencies;
  carrierHz: number;
  impulseTimestampsSec: number[];
}

/** Fast deterministic PRNG (Mulberry32) so tests and visuals are reproducible */
function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box-Muller standard normal sample N(0, 1) */
function createGaussianGenerator(rng: () => number): () => number {
  let spare: number | null = null;
  return () => {
    if (spare !== null) {
      const value = spare;
      spare = null;
      return value;
    }
    const u1 = Math.max(1e-12, rng());
    const u2 = rng();
    const r = Math.sqrt(-2 * Math.log(u1));
    const theta = 2 * Math.PI * u2;
    spare = r * Math.sin(theta);
    return r * Math.cos(theta);
  };
}

interface ImpulseTrainOptions {
  target: Float64Array;
  fs: number;
  rateHz: number;
  carrierHz: number;
  dampingRatio: number;
  baseAmplitude: number;
  slipJitter: number;
  rng: () => number;
  modulationFn?: (tSec: number, index: number) => number;
  timestampsOut?: number[];
}

function addDampedImpulseTrain(opts: ImpulseTrainOptions): void {
  const {
    target,
    fs,
    rateHz,
    carrierHz,
    dampingRatio,
    baseAmplitude,
    slipJitter,
    rng,
    modulationFn,
    timestampsOut,
  } = opts;

  if (rateHz <= 0 || baseAmplitude <= 0) return;

  const n = target.length;
  const durationSec = n / fs;
  const periodSec = 1 / rateHz;
  const omegaN = 2 * Math.PI * carrierHz;
  const decayRate = dampingRatio * omegaN;
  // Cutoff once exponential envelope drops below ~0.002
  const impulseDurationSec = Math.min(0.015, 6.2 / Math.max(decayRate, 1));
  const impulseLenSamples = Math.max(8, Math.ceil(impulseDurationSec * fs));

  const startOffsetSec = 0.0018;
  const totalImpulses = Math.ceil((durationSec - startOffsetSec) / periodSec) + 1;

  for (let k = 0; k < totalImpulses; k++) {
    // Bounded zero-mean kinematic slip jitter so long-term average equals exact kinematic frequency
    const jitterSec = (rng() * 2 - 1) * slipJitter * periodSec;
    const tImpact = startOffsetSec + k * periodSec + jitterSec;
    if (tImpact < 0 || tImpact >= durationSec) continue;

    if (timestampsOut && timestampsOut.length < 400) {
      timestampsOut.push(tImpact);
    }

    const mod = modulationFn ? modulationFn(tImpact, k) : 1.0;
    const randomMicroVar = 0.94 + 0.12 * rng();
    const amp = baseAmplitude * mod * randomMicroVar;

    const startIdx = Math.floor(tImpact * fs);
    const endIdx = Math.min(n, startIdx + impulseLenSamples);

    for (let i = startIdx; i < endIdx; i++) {
      const tau = i / fs - tImpact;
      if (tau < 0) continue;
      // Smooth finite-contact rise + exponentially damped structural resonance around carrierHz
      const rise = 1 - Math.exp(-tau / 0.00018);
      target[i] += amp * rise * Math.exp(-decayRate * tau) * Math.sin(omegaN * tau);
    }
  }
}

/**
 * Physically grounded rolling-element bearing vibration synthesizer (Randall & Antoni 2011 model).
 * Combines:
 *   1. Low-frequency rotor shaft vibration (1x/2x f_r + subtle mains hum)
 *   2. High-frequency structural resonance (~3.2 kHz) excited by periodic spall impacts
 *      at exact kinematic fault frequencies (BPFO / BPFI / 2xBSF)
 *   3. Periodic radial load-zone amplitude modulation for inner race (at f_r) and ball (at FTF)
 *   4. Controlled broadband industrial background noise governed by SNR (dB)
 */
export function synthesizeBearingVibration(params: SynthesisParams): SynthesizedVibration {
  const fs = params.sampleRateHz ?? 12000;
  const n = params.sampleCount ?? 16384;
  const severity = Math.max(0.1, Math.min(1.0, params.severity));
  const snrDb = Math.max(-12, Math.min(36, params.snrDb));
  const slipJitter = params.slipJitter ?? 0.0025;
  const seed = params.seed ?? 20260407;

  const rng = createMulberry32(seed);
  const randn = createGaussianGenerator(rng);
  const frequencies = computeCharacteristicFrequencies(params.bearing, params.rpm);
  const { shaftHz, bpfoHz, bpfiHz, bsf2Hz, ftfHz } = frequencies;

  const faultComponent = new Float64Array(n);
  const impulseTimestampsSec: number[] = [];

  // Structural housing resonance frequencies (well inside 12 kHz Nyquist, classic CWRU ~2.8-3.8 kHz band)
  const carrierHz = 3200;
  const secondaryCarrierHz = 3750;
  const speedGain = Math.sqrt(frequencies.rpm / 1797);
  const impactScale = (2.6 + 6.4 * severity) * speedGain;

  if (params.faultType === 'outer') {
    addDampedImpulseTrain({
      target: faultComponent,
      fs,
      rateHz: bpfoHz,
      carrierHz,
      dampingRatio: 0.044,
      baseAmplitude: impactScale,
      slipJitter,
      rng,
      timestampsOut: impulseTimestampsSec,
    });
  } else if (params.faultType === 'inner') {
    // Inner race defect rotates with shaft at f_r -> enters and leaves radial load zone once per rev!
    // Load-zone transmission q(t) creates classic BPFI harmonics flanked by +/- f_r sidebands.
    addDampedImpulseTrain({
      target: faultComponent,
      fs,
      rateHz: bpfiHz,
      carrierHz,
      dampingRatio: 0.046,
      baseAmplitude: impactScale * 1.15,
      slipJitter,
      rng,
      modulationFn: (tSec) => {
        const loadCos = 0.5 * (1 + Math.cos(2 * Math.PI * shaftHz * tSec));
        return 0.28 + 0.72 * Math.pow(loadCos, 1.45);
      },
      timestampsOut: impulseTimestampsSec,
    });
  } else if (params.faultType === 'ball') {
    // Ball spall strikes inner & outer race alternating at 2*BSF while orbiting at FTF
    addDampedImpulseTrain({
      target: faultComponent,
      fs,
      rateHz: bsf2Hz,
      carrierHz: 3050,
      dampingRatio: 0.045,
      baseAmplitude: impactScale * 0.95,
      slipJitter: slipJitter * 1.15,
      rng,
      modulationFn: (tSec, idx) => {
        const cageCos = 0.5 * (1 + Math.cos(2 * Math.PI * ftfHz * tSec));
        const raceAsymmetry = idx % 2 === 0 ? 1.0 : 0.78;
        return raceAsymmetry * (0.32 + 0.68 * Math.pow(cageCos, 1.35));
      },
      timestampsOut: impulseTimestampsSec,
    });
  } else if (params.faultType === 'combined') {
    addDampedImpulseTrain({
      target: faultComponent,
      fs,
      rateHz: bpfiHz,
      carrierHz,
      dampingRatio: 0.046,
      baseAmplitude: impactScale * 0.98,
      slipJitter,
      rng,
      modulationFn: (tSec) => {
        const loadCos = 0.5 * (1 + Math.cos(2 * Math.PI * shaftHz * tSec));
        return 0.30 + 0.70 * Math.pow(loadCos, 1.4);
      },
      timestampsOut: impulseTimestampsSec,
    });
    addDampedImpulseTrain({
      target: faultComponent,
      fs,
      rateHz: bpfoHz,
      carrierHz: secondaryCarrierHz,
      dampingRatio: 0.044,
      baseAmplitude: impactScale * 0.82,
      slipJitter,
      rng,
    });
  }

  // Compute RMS of fault impact train for calibrated SNR scaling
  let faultEnergy = 0;
  for (let i = 0; i < n; i++) {
    faultEnergy += faultComponent[i] * faultComponent[i];
  }
  const faultRms = Math.sqrt(faultEnergy / n);

  // Calibrate broadband noise sigma from SNR (dB)
  const snrLinear = Math.pow(10, snrDb / 20);
  const noiseSigma =
    params.faultType === 'healthy'
      ? 0.24 + 0.12 * (1 - Math.min(24, Math.max(-6, snrDb) + 6) / 30)
      : Math.max(0.05, faultRms / snrLinear);

  const signal = new Float64Array(n);
  const shaftAmp1 = 0.22 * speedGain;
  const shaftAmp2 = 0.09 * speedGain;
  const phase1 = 0.4;
  const phase2 = 1.1;

  for (let i = 0; i < n; i++) {
    const t = i / fs;
    // Realistic low-frequency shaft imbalance + alignment harmonic + broadband noise
    const shaftVib =
      shaftAmp1 * Math.sin(2 * Math.PI * shaftHz * t + phase1) +
      shaftAmp2 * Math.sin(4 * Math.PI * shaftHz * t + phase2);
    const whiteNoise = noiseSigma * randn();
    signal[i] = faultComponent[i] + shaftVib + whiteNoise;
  }

  return {
    signal,
    sampleRateHz: fs,
    durationSec: n / fs,
    frequencies,
    carrierHz,
    impulseTimestampsSec,
  };
}
