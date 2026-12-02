import { CharacteristicFrequencies } from './bearingModels';

export interface TimeDomainMetrics {
  mean: number;
  rms: number;
  peak: number;
  peakToPeak: number;
  kurtosis: number;
  crestFactor: number;
  impulseFactor: number;
  sampleCount: number;
}

export interface SpectrumData {
  freqs: Float64Array;
  amps: Float64Array;
  df: number;
  nyquistHz: number;
}

export interface SpectralKurtosisBand {
  lowHz: number;
  highHz: number;
  centerHz: number;
  meanKurtosis: number;
  peakKurtosis: number;
}

export interface SpectralKurtosisResult {
  freqs: Float64Array;
  kurtosis: Float64Array;
  bands: SpectralKurtosisBand[];
  peakFreqHz: number;
  peakKurtosis: number;
  recommendedBand: [number, number];
}

export interface HilbertEnvelopeResult {
  bandLowHz: number;
  bandHighHz: number;
  bandpassed: Float64Array;
  envelope: Float64Array;
  spectrum: SpectrumData;
}

export interface HarmonicMatch {
  order: number;
  theoreticalHz: number;
  measuredHz: number;
  deltaHz: number;
  amplitude: number;
  localNoiseFloor: number;
  snrRatio: number;
  snrDb: number;
  matched: boolean;
}

export interface SidebandEvidence {
  spacingLabel: string;
  spacingHz: number;
  lowerHz: number;
  upperHz: number;
  lowerSnrRatio: number;
  upperSnrRatio: number;
  detected: boolean;
}

export type FaultFamilyId = 'BPFI' | 'BPFO' | '2xBSF' | 'FTF';

export type AlignmentLevel = 'strong' | 'moderate' | 'weak';

export interface FamilyEvidence {
  family: FaultFamilyId;
  label: string;
  color: string;
  baseTheoreticalHz: number;
  harmonics: HarmonicMatch[];
  matchedHarmonicCount: number;
  fundamentalSnrRatio: number;
  alignmentLevel: AlignmentLevel;
  sideband?: SidebandEvidence;
  plainObservation: string;
}

export interface WhiteBoxDiagnosticReport {
  families: FamilyEvidence[];
  dominantFamilies: FaultFamilyId[];
  summaryHeadline: string;
  engineeringCaveat: string;
  timeDomainSummary: string;
}

export function isPowerOfTwo(n: number): boolean {
  return n >= 2 && (n & (n - 1)) === 0;
}

export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) {
    p <<= 1;
  }
  return Math.max(2, p);
}

/**
 * In-place Radix-2 Cooley-Tukey FFT.
 * `re` and `im` must have equal power-of-two length.
 */
export function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (n !== im.length || !isPowerOfTwo(n)) {
    throw new Error(`fftRadix2 requires equal power-of-2 arrays, got ${n} and ${im.length}`);
  }

  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  // Iterative butterfly stages
  for (let len = 2; len <= n; len <<= 1) {
    const halfLen = len >> 1;
    const angle = (-2 * Math.PI) / len;
    const wStepRe = Math.cos(angle);
    const wStepIm = Math.sin(angle);

    for (let i = 0; i < n; i += len) {
      let wRe = 1.0;
      let wIm = 0.0;
      for (let j = 0; j < halfLen; j++) {
        const uIdx = i + j;
        const vIdx = uIdx + halfLen;
        const vRe = re[vIdx] * wRe - im[vIdx] * wIm;
        const vIm = re[vIdx] * wIm + im[vIdx] * wRe;

        re[vIdx] = re[uIdx] - vRe;
        im[vIdx] = im[uIdx] - vIm;
        re[uIdx] += vRe;
        im[uIdx] += vIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }
}

/** In-place Radix-2 Inverse FFT via conjugation */
export function ifftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 0; i < n; i++) {
    im[i] = -im[i];
  }
  fftRadix2(re, im);
  const invN = 1 / n;
  for (let i = 0; i < n; i++) {
    re[i] *= invN;
    im[i] = -im[i] * invN;
  }
}

/** Time-domain statistical health indicators (RMS, Kurtosis, Crest Factor, Impulse Factor) */
export function computeTimeMetrics(signal: Float64Array): TimeDomainMetrics {
  const n = signal.length;
  if (n === 0) {
    return {
      mean: 0,
      rms: 0,
      peak: 0,
      peakToPeak: 0,
      kurtosis: 0,
      crestFactor: 0,
      impulseFactor: 0,
      sampleCount: 0,
    };
  }

  let sum = 0;
  let minVal = Infinity;
  let maxVal = -Infinity;
  let sumAbs = 0;
  let sumSq = 0;

  for (let i = 0; i < n; i++) {
    const v = Number.isFinite(signal[i]) ? signal[i] : 0;
    sum += v;
    sumSq += v * v;
    const absV = Math.abs(v);
    sumAbs += absV;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }

  const mean = sum / n;
  const rms = Math.sqrt(sumSq / n);
  const peak = Math.max(Math.abs(minVal), Math.abs(maxVal));
  const peakToPeak = maxVal - minVal;
  const meanAbs = sumAbs / n;

  let m2 = 0;
  let m4 = 0;
  for (let i = 0; i < n; i++) {
    const v = Number.isFinite(signal[i]) ? signal[i] : 0;
    const d = v - mean;
    const d2 = d * d;
    m2 += d2;
    m4 += d2 * d2;
  }
  m2 /= n;
  m4 /= n;

  const kurtosis = m2 > 1e-18 ? m4 / (m2 * m2) : 0;
  const crestFactor = rms > 1e-12 ? peak / rms : 0;
  const impulseFactor = meanAbs > 1e-12 ? peak / meanAbs : 0;

  return {
    mean,
    rms,
    peak,
    peakToPeak,
    kurtosis,
    crestFactor,
    impulseFactor,
    sampleCount: n,
  };
}

/** Single-sided Hann-windowed amplitude spectrum via Radix-2 FFT */
export function computeRawSpectrum(signal: Float64Array, sampleRateHz: number): SpectrumData {
  const validLen = signal.length;
  const n = Math.min(65536, nextPowerOfTwo(Math.max(16, validLen)));
  const useLen = Math.min(validLen, n);

  let mean = 0;
  for (let i = 0; i < useLen; i++) {
    mean += Number.isFinite(signal[i]) ? signal[i] : 0;
  }
  mean /= Math.max(1, useLen);

  const re = new Float64Array(n);
  const im = new Float64Array(n);
  let windowSum = 0;

  for (let i = 0; i < useLen; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, useLen - 1)));
    windowSum += w;
    re[i] = ((Number.isFinite(signal[i]) ? signal[i] : 0) - mean) * w;
  }

  fftRadix2(re, im);

  const half = n >> 1;
  const freqs = new Float64Array(half + 1);
  const amps = new Float64Array(half + 1);
  const df = sampleRateHz / n;
  const scale = windowSum > 0 ? 2 / windowSum : 0;

  for (let k = 0; k <= half; k++) {
    freqs[k] = k * df;
    const mag = Math.hypot(re[k], im[k]);
    amps[k] = k === 0 || k === half ? mag * (scale * 0.5) : mag * scale;
  }

  return {
    freqs,
    amps,
    df,
    nyquistHz: sampleRateHz * 0.5,
  };
}

/**
 * Spectral Kurtosis (Antoni 2006) via STFT:
 *   SK(f) = <|X(t, f)|^4> / <|X(t, f)|^2>^2 - 2
 * Stationary Gaussian noise yields SK ≈ 0; impulsive bearing resonance bands yield SK >> 0.
 */
export function computeSpectralKurtosis(
  signal: Float64Array,
  sampleRateHz: number,
  winLen = 64,
  hop = 16
): SpectralKurtosisResult {
  const nWin = isPowerOfTwo(winLen) ? winLen : nextPowerOfTwo(winLen);
  const half = nWin >> 1;
  const df = sampleRateHz / nWin;

  const hann = new Float64Array(nWin);
  for (let i = 0; i < nWin; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (nWin - 1)));
  }

  const sumPow2 = new Float64Array(half + 1);
  const sumPow4 = new Float64Array(half + 1);
  const re = new Float64Array(nWin);
  const im = new Float64Array(nWin);

  let frameCount = 0;
  for (let start = 0; start + nWin <= signal.length; start += hop) {
    let frameMean = 0;
    for (let i = 0; i < nWin; i++) {
      frameMean += signal[start + i];
    }
    frameMean /= nWin;

    for (let i = 0; i < nWin; i++) {
      re[i] = (signal[start + i] - frameMean) * hann[i];
      im[i] = 0;
    }
    fftRadix2(re, im);

    for (let k = 0; k <= half; k++) {
      const p2 = re[k] * re[k] + im[k] * im[k];
      sumPow2[k] += p2;
      sumPow4[k] += p2 * p2;
    }
    frameCount++;
  }

  const freqs = new Float64Array(half + 1);
  const kurtosis = new Float64Array(half + 1);

  const minCarrierHz = Math.min(800, sampleRateHz * 0.12);
  const maxCarrierHz = sampleRateHz * 0.46;

  // First pass: compute exact Antoni SK(f) and mean power per frequency bin
  const meanPow = new Float64Array(half + 1);
  const highBandPowers: number[] = [];
  for (let k = 0; k <= half; k++) {
    const f = k * df;
    freqs[k] = f;
    if (frameCount > 4) {
      const m2 = sumPow2[k] / frameCount;
      const m4 = sumPow4[k] / frameCount;
      meanPow[k] = m2;
      if (f >= minCarrierHz && f <= maxCarrierHz) {
        highBandPowers.push(m2);
      }
      // Antoni Spectral Kurtosis: complex interior STFT bins subtract 2; real DC/Nyquist bins subtract 3
      const baseline = k === 0 || k === half ? 3 : 2;
      const sk = m2 > 1e-18 ? m4 / (m2 * m2) - baseline : 0;
      kurtosis[k] = Number.isFinite(sk) ? Math.max(0, sk) : 0;
    } else {
      kurtosis[k] = 0;
    }
  }

  highBandPowers.sort((a, b) => a - b);
  const medianHighPow =
    highBandPowers.length > 0 ? highBandPowers[highBandPowers.length >> 1] : 1e-12;

  // Second pass: pick dominant impulsive structural resonance bin (SNR-regularized SK score)
  let peakFreqHz = Math.min(3200, sampleRateHz * 0.28);
  let peakKurtosis = -Infinity;
  let bestScore = -Infinity;

  for (let k = 0; k <= half; k++) {
    const f = freqs[k];
    if (f >= minCarrierHz && f <= maxCarrierHz) {
      const kVal = kurtosis[k];
      const energyWeight = meanPow[k] / (meanPow[k] + medianHighPow + 1e-18);
      const score = Math.max(0, kVal) * energyWeight;
      if (score > bestScore || (score === bestScore && kVal > peakKurtosis)) {
        bestScore = score;
        peakKurtosis = kVal;
        peakFreqHz = f;
      }
    }
  }

  if (!Number.isFinite(peakKurtosis)) {
    peakKurtosis = 0;
  }

  // Summarize into 6 diagnostic sub-bands across [minCarrierHz * 0.5, nyquist]
  const nyquist = sampleRateHz * 0.5;
  const bandCount = 6;
  const bandStart = Math.max(200, nyquist * 0.05);
  const bandWidth = (nyquist * 0.96 - bandStart) / bandCount;
  const bands: SpectralKurtosisBand[] = [];

  for (let b = 0; b < bandCount; b++) {
    const lowHz = bandStart + b * bandWidth;
    const highHz = lowHz + bandWidth;
    let sumK = 0;
    let cnt = 0;
    let maxK = -Infinity;

    for (let k = 0; k <= half; k++) {
      if (freqs[k] >= lowHz && freqs[k] <= highHz) {
        sumK += kurtosis[k];
        if (kurtosis[k] > maxK) maxK = kurtosis[k];
        cnt++;
      }
    }

    bands.push({
      lowHz,
      highHz,
      centerHz: (lowHz + highHz) * 0.5,
      meanKurtosis: cnt > 0 ? sumK / cnt : 0,
      peakKurtosis: cnt > 0 ? maxK : 0,
    });
  }

  // Choose optimal resonant demodulation band around highest SK concentration
  let recLow: number;
  let recHigh: number;
  const halfSpan = Math.max(600, Math.min(1000, sampleRateHz * 0.075));

  if (peakKurtosis >= 0.45) {
    recLow = Math.max(minCarrierHz * 0.75, peakFreqHz - halfSpan);
    recHigh = Math.min(nyquist * 0.94, peakFreqHz + halfSpan);
  } else {
    // Healthy / near-flat SK fallback: standard mid-high structural resonance band
    recLow = Math.round(nyquist * 0.36);
    recHigh = Math.round(nyquist * 0.72);
  }

  // Round cleanly to nearest 50 Hz
  recLow = Math.max(300, Math.round(recLow / 50) * 50);
  recHigh = Math.min(Math.round((nyquist - 150) / 50) * 50, Math.round(recHigh / 50) * 50);
  if (recHigh <= recLow + 200) {
    recLow = Math.max(300, Math.round(nyquist * 0.35));
    recHigh = Math.min(Math.round(nyquist * 0.8), recLow + 1200);
  }

  return {
    freqs,
    kurtosis,
    bands,
    peakFreqHz,
    peakKurtosis,
    recommendedBand: [recLow, recHigh],
  };
}

/**
 * Smooth raised-cosine bandpass transfer gain H(f) in [0, 1] to prevent Gibbs ringing
 */
function smoothBandpassGain(freqHz: number, lowHz: number, highHz: number): number {
  const bw = Math.max(100, highHz - lowHz);
  const taper = Math.min(180, bw * 0.18);

  if (freqHz <= lowHz - taper || freqHz >= highHz + taper) return 0;
  if (freqHz >= lowHz && freqHz <= highHz) return 1;
  if (freqHz < lowHz) {
    const x = (freqHz - (lowHz - taper)) / taper;
    return 0.5 * (1 - Math.cos(Math.PI * x));
  }
  const x = (highHz + taper - freqHz) / taper;
  return 0.5 * (1 - Math.cos(Math.PI * x));
}

/**
 * Pure TypeScript Bandpass + Hilbert Analytic Envelope Demodulation Spectrum:
 *   1. FFT -> Smooth zero-phase bandpass [bandLowHz, bandHighHz] + Hilbert analytic projection (2*u(f))
 *   2. IFFT -> z[n] = x_bp[n] + j * H{x_bp}[n]
 *   3. Envelope e[n] = |z[n]| = sqrt(re^2 + im^2)
 *   4. Detrend e[n] -> Hann window -> Single-sided Radix-2 FFT -> Envelope Spectrum
 */
export function computeHilbertEnvelopeSpectrum(
  signal: Float64Array,
  sampleRateHz: number,
  bandLowHz: number,
  bandHighHz: number
): HilbertEnvelopeResult {
  const nyquist = sampleRateHz * 0.5;
  const clampedLow = Math.max(100, Math.min(nyquist - 300, bandLowHz));
  const clampedHigh = Math.max(clampedLow + 200, Math.min(nyquist - 50, bandHighHz));

  const validLen = signal.length;
  const n = Math.min(65536, nextPowerOfTwo(Math.max(32, validLen)));
  const useLen = Math.min(validLen, n);

  let mean = 0;
  for (let i = 0; i < useLen; i++) {
    mean += Number.isFinite(signal[i]) ? signal[i] : 0;
  }
  mean /= Math.max(1, useLen);

  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < useLen; i++) {
    re[i] = (Number.isFinite(signal[i]) ? signal[i] : 0) - mean;
  }

  // Step 1: Forward FFT
  fftRadix2(re, im);

  // Step 2: Bandpass + Hilbert analytic filter in frequency domain
  const half = n >> 1;
  const df = sampleRateHz / n;

  re[0] = 0;
  im[0] = 0;
  for (let k = 1; k < half; k++) {
    const f = k * df;
    const gain = 2 * smoothBandpassGain(f, clampedLow, clampedHigh);
    re[k] *= gain;
    im[k] *= gain;
  }
  // Zero Nyquist and negative frequencies for exact analytic signal
  for (let k = half; k < n; k++) {
    re[k] = 0;
    im[k] = 0;
  }

  // Step 3: Inverse FFT -> analytic signal z[n]
  ifftRadix2(re, im);

  const bandpassed = new Float64Array(useLen);
  const envelope = new Float64Array(useLen);
  let envMean = 0;

  for (let i = 0; i < useLen; i++) {
    bandpassed[i] = re[i];
    const mag = Math.hypot(re[i], im[i]);
    envelope[i] = mag;
    envMean += mag;
  }
  envMean /= Math.max(1, useLen);

  // Step 4: Detrend envelope + Hann window + FFT -> Envelope Spectrum
  const envRe = new Float64Array(n);
  const envIm = new Float64Array(n);
  let winSum = 0;

  for (let i = 0; i < useLen; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, useLen - 1)));
    winSum += w;
    envRe[i] = (envelope[i] - envMean) * w;
  }

  fftRadix2(envRe, envIm);

  const envFreqs = new Float64Array(half + 1);
  const envAmps = new Float64Array(half + 1);
  const scale = winSum > 0 ? 2 / winSum : 0;

  for (let k = 0; k <= half; k++) {
    envFreqs[k] = k * df;
    const mag = Math.hypot(envRe[k], envIm[k]);
    envAmps[k] = k === 0 || k === half ? mag * (scale * 0.5) : mag * scale;
  }

  return {
    bandLowHz: clampedLow,
    bandHighHz: clampedHigh,
    bandpassed,
    envelope,
    spectrum: {
      freqs: envFreqs,
      amps: envAmps,
      df,
      nyquistHz: nyquist,
    },
  };
}

/** Find local peak amplitude and parabolic-interpolated frequency near targetHz */
function measureHarmonicPeak(
  spectrum: SpectrumData,
  targetHz: number,
  order: number
): HarmonicMatch {
  const { freqs, amps, df } = spectrum;
  const maxIdx = freqs.length - 1;
  // Tight tolerance prevents cross-family leakage (e.g., 3xBPFO 322.1 Hz vs 2xBPFI 324.4 Hz)
  const tolHz = Math.max(1.1, Math.min(2.0, targetHz * 0.0055));

  const loIdx = Math.max(1, Math.floor((targetHz - tolHz) / df));
  const hiIdx = Math.min(maxIdx - 1, Math.ceil((targetHz + tolHz) / df));

  let peakIdx = loIdx;
  let peakAmp = -1;
  for (let k = loIdx; k <= hiIdx; k++) {
    if (amps[k] > peakAmp) {
      peakAmp = amps[k];
      peakIdx = k;
    }
  }
  if (peakAmp < 0) peakAmp = 0;

  // Parabolic interpolation around peakIdx for sub-bin frequency estimation (< 0.15 Hz error)
  let measuredHz = freqs[peakIdx] ?? targetHz;
  if (peakIdx > 1 && peakIdx < maxIdx) {
    const yL = amps[peakIdx - 1];
    const yC = amps[peakIdx];
    const yR = amps[peakIdx + 1];
    const denom = yL - 2 * yC + yR;
    if (Math.abs(denom) > 1e-18) {
      const deltaBin = 0.5 * ((yL - yR) / denom);
      if (Math.abs(deltaBin) <= 0.55) {
        measuredHz = (peakIdx + deltaBin) * df;
      }
    }
  }

  // Local noise floor: median of surrounding annular window [target-22Hz, target+22Hz] excluding peak core
  const floorSamples: number[] = [];
  const outerSpan = Math.max(18, targetHz * 0.14);
  const innerExcl = Math.max(3.0, tolHz * 1.15);
  const fStart = Math.max(2, Math.floor((targetHz - outerSpan) / df));
  const fEnd = Math.min(maxIdx - 1, Math.ceil((targetHz + outerSpan) / df));

  for (let k = fStart; k <= fEnd; k++) {
    const dist = Math.abs(freqs[k] - measuredHz);
    if (dist >= innerExcl) {
      floorSamples.push(amps[k]);
    }
  }
  floorSamples.sort((a, b) => a - b);
  const medianFloor =
    floorSamples.length > 0 ? floorSamples[floorSamples.length >> 1] : 1e-9;
  const safeFloor = Math.max(1e-9, medianFloor);

  const snrRatio = peakAmp / safeFloor;
  const snrDb = 20 * Math.log10(Math.max(1e-6, snrRatio));
  const deltaHz = measuredHz - targetHz;
  const matched = snrRatio >= 4.2 && Math.abs(deltaHz) <= tolHz;

  return {
    order,
    theoreticalHz: targetHz,
    measuredHz,
    deltaHz,
    amplitude: peakAmp,
    localNoiseFloor: safeFloor,
    snrRatio,
    snrDb,
    matched,
  };
}

function measureSidebandPair(
  spectrum: SpectrumData,
  centerHz: number,
  spacingHz: number,
  spacingLabel: string
): SidebandEvidence {
  const lower = measureHarmonicPeak(spectrum, Math.max(2, centerHz - spacingHz), 1);
  const upper = measureHarmonicPeak(spectrum, centerHz + spacingHz, 1);
  const detected =
    (lower.snrRatio >= 3.2 && upper.snrRatio >= 3.2) ||
    Math.max(lower.snrRatio, upper.snrRatio) >= 4.6;

  return {
    spacingLabel,
    spacingHz,
    lowerHz: lower.measuredHz,
    upperHz: upper.measuredHz,
    lowerSnrRatio: lower.snrRatio,
    upperSnrRatio: upper.snrRatio,
    detected,
  };
}

/**
 * White-box physical frequency alignment audit.
 * Strictly avoids black-box "99% AI confirmed" assertions: only reports verifiable
 * theoretical vs. measured peak frequencies (Hz), delta (Hz), local SNR ratios, and sidebands.
 */
export function evaluateWhiteBoxEvidence(
  envelopeSpectrum: SpectrumData,
  charFreqs: CharacteristicFrequencies,
  timeMetrics: TimeDomainMetrics
): WhiteBoxDiagnosticReport {
  const configs: Array<{
    family: FaultFamilyId;
    label: string;
    color: string;
    baseHz: number;
    sideband?: { spacingHz: number; label: string };
  }> = [
    {
      family: 'BPFI',
      label: '内圈特征频率族 (BPFI)',
      color: '#fb923c',
      baseHz: charFreqs.bpfiHz,
      sideband: { spacingHz: charFreqs.shaftHz, label: '±f_r (轴转频负载区调幅)' },
    },
    {
      family: 'BPFO',
      label: '外圈特征频率族 (BPFO)',
      color: '#f43f5e',
      baseHz: charFreqs.bpfoHz,
    },
    {
      family: '2xBSF',
      label: '滚动体双撞频率族 (2×BSF)',
      color: '#facc15',
      baseHz: charFreqs.bsf2Hz,
      sideband: { spacingHz: charFreqs.ftfHz, label: '±FTF (保持架公转调幅)' },
    },
    {
      family: 'FTF',
      label: '保持架特征频率族 (FTF)',
      color: '#34d399',
      baseHz: charFreqs.ftfHz,
    },
  ];

  const families: FamilyEvidence[] = configs.map((cfg) => {
    const orders = cfg.family === 'BPFO' || cfg.family === 'BPFI' ? [1, 2, 3, 4] : [1, 2, 3];
    const harmonics: HarmonicMatch[] = orders
      .filter((ord) => ord * cfg.baseHz < envelopeSpectrum.nyquistHz * 0.92)
      .map((ord) => measureHarmonicPeak(envelopeSpectrum, ord * cfg.baseHz, ord));

    const matchedHarmonicCount = harmonics.filter((h) => h.matched).length;
    const fundamental = harmonics[0];
    const fundamentalSnrRatio = fundamental?.snrRatio ?? 0;

    const sideband =
      cfg.sideband && fundamental
        ? measureSidebandPair(
            envelopeSpectrum,
            fundamental.theoreticalHz,
            cfg.sideband.spacingHz,
            cfg.sideband.label
          )
        : undefined;

    let alignmentLevel: AlignmentLevel = 'weak';
    if (matchedHarmonicCount >= 2 && fundamentalSnrRatio >= 5.5) {
      alignmentLevel = 'strong';
    } else if (
      (fundamental?.matched && fundamentalSnrRatio >= 4.5) ||
      matchedHarmonicCount >= 2
    ) {
      alignmentLevel = 'moderate';
    }

    let plainObservation = '包络谱对应频点未见高于局部底噪 4.2× 的显著周期锁峰。';
    if (alignmentLevel === 'strong' && fundamental) {
      const sbText = sideband?.detected
        ? `，且检出 ${sideband.spacingLabel} 边带（下/上边带局部信噪比 ${sideband.lowerSnrRatio.toFixed(1)}× / ${sideband.upperSnrRatio.toFixed(1)}×）`
        : '';
      plainObservation = `1× 实测 ${fundamental.measuredHz.toFixed(1)} Hz vs 理论 ${fundamental.theoreticalHz.toFixed(1)} Hz（Δ ${fundamental.deltaHz >= 0 ? '+' : ''}${fundamental.deltaHz.toFixed(2)} Hz），共 ${matchedHarmonicCount} 阶谐波显著凸出（基频局部信噪比 ${fundamentalSnrRatio.toFixed(1)}×）${sbText}。`;
    } else if (alignmentLevel === 'moderate' && fundamental) {
      plainObservation = `基频附近出现中等幅值峰值（实测 ${fundamental.measuredHz.toFixed(1)} Hz，局部信噪比 ${fundamentalSnrRatio.toFixed(1)}×），建议结合相邻谐波与实测转速复核。`;
    }

    return {
      family: cfg.family,
      label: cfg.label,
      color: cfg.color,
      baseTheoreticalHz: cfg.baseHz,
      harmonics,
      matchedHarmonicCount,
      fundamentalSnrRatio,
      alignmentLevel,
      sideband,
      plainObservation,
    };
  });

  // Dominant families are strictly determined by transparent harmonic match count & SNR (ignoring FTF if secondary to 2xBSF)
  const dominantFamilies = families
    .filter((f) => f.alignmentLevel === 'strong' && f.family !== 'FTF')
    .sort((a, b) => b.fundamentalSnrRatio - a.fundamentalSnrRatio)
    .map((f) => f.family);

  let summaryHeadline: string;
  if (dominantFamilies.length === 0) {
    summaryHeadline =
      '当前包络谱未检测到显著的轴承周期冲击谐波对齐（接近健康滚滑基线，或信噪比/解调频带需重新选带）。';
  } else if (dominantFamilies.length === 1) {
    const top = families.find((f) => f.family === dominantFamilies[0])!;
    const h1 = top.harmonics[0];
    summaryHeadline = `白盒包络谱证据：${top.label} 出现 ${top.matchedHarmonicCount} 阶谐波对齐（1× 实测 ${h1.measuredHz.toFixed(1)} Hz / 理论 ${h1.theoreticalHz.toFixed(1)} Hz，Δ ${h1.deltaHz >= 0 ? '+' : ''}${h1.deltaHz.toFixed(2)} Hz，局部信噪比 ${h1.snrRatio.toFixed(1)}×）。`;
  } else {
    summaryHeadline = `白盒包络谱证据：同时检出 ${dominantFamilies.join(' + ')} 多族周期特征频率谐波显著对齐，符合复合冲击特征。`;
  }

  const timeDomainSummary =
    timeMetrics.kurtosis >= 5.0
      ? `时域峭度 ${timeMetrics.kurtosis.toFixed(2)}（显著高于正态健康基线 ~3.0）、峰值因子 ${timeMetrics.crestFactor.toFixed(2)}，表明信号中存在重复瞬态冲击。`
      : timeMetrics.kurtosis >= 3.6
        ? `时域峭度 ${timeMetrics.kurtosis.toFixed(2)} 略高于正态基线 3.0，冲击可能部分淹没于宽带噪声中，已通过带通希尔伯特包络提取。`
        : `时域峭度 ${timeMetrics.kurtosis.toFixed(2)} 接近高斯平稳基线（~3.0），未见明显时域尖峰冲击。`;

  return {
    families,
    dominantFamilies,
    summaryHeadline,
    timeDomainSummary,
    engineeringCaveat:
      '白盒诊断声明：本工具仅呈现可逐项复核的物理公式与包络谱对齐证据链，拒绝任何黑盒概率确诊断言。真实工业现场存在 1–2% 滚动体打滑、转速微波动、载荷区迁移及壳体传递路径衰减，检修决策须结合实测转速键相、温升与油液铁谱综合复核。',
  };
}
