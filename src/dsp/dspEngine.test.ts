import { describe, expect, it } from 'vitest';
import {
  BEARING_CATALOG,
  computeCharacteristicFrequencies,
  computeHilbertEnvelopeSpectrum,
  computeRawSpectrum,
  computeSpectralKurtosis,
  computeTimeMetrics,
  evaluateWhiteBoxEvidence,
  fftRadix2,
  getBearingById,
  ifftRadix2,
  parseVibrationFile,
  serializeVibrationToCsv,
  synthesizeBearingVibration,
} from './index';

describe('Bearing Kinematics & Characteristic Frequencies', () => {
  it('computes exact CWRU SKF 6205-2RS fault frequencies at 1797 RPM', () => {
    const skf6205 = getBearingById('6205');
    const freqs = computeCharacteristicFrequencies(skf6205, 1797);

    expect(freqs.shaftHz).toBeCloseTo(29.95, 2);
    expect(freqs.bpfoOrder).toBeCloseTo(3.5848, 3);
    expect(freqs.bpfiOrder).toBeCloseTo(5.4152, 3);
    expect(freqs.bsfOrder).toBeCloseTo(2.3567, 3);
    expect(freqs.ftfOrder).toBeCloseTo(0.3983, 3);

    expect(freqs.bpfoHz).toBeCloseTo(107.36, 1);
    expect(freqs.bpfiHz).toBeCloseTo(162.19, 1);
    expect(freqs.bsfHz).toBeCloseTo(70.58, 1);
    expect(freqs.ftfHz).toBeCloseTo(11.93, 1);
  });

  it('satisfies kinematic conservation BPFO + BPFI === Z * f_r across all catalog bearings', () => {
    for (const bearing of BEARING_CATALOG) {
      const freqs = computeCharacteristicFrequencies(bearing, bearing.defaultRpm);
      expect(freqs.bpfoHz + freqs.bpfiHz).toBeCloseTo(bearing.ballCount * freqs.shaftHz, 6);
      expect(freqs.bpfoOrder).toBeCloseTo(bearing.ballCount * freqs.ftfOrder, 6);
      expect(Number.isFinite(freqs.bsf2Hz)).toBe(true);
    }
  });

  it('accounts for non-zero contact angle cos(alpha) on NASA IMS Rexnord ZA-2115', () => {
    const za2115 = getBearingById('ZA-2115');
    const freqs = computeCharacteristicFrequencies(za2115, 2000);
    // Exact NASA IMS 2000 RPM reference: BPFO ≈ 236.4 Hz, BPFI ≈ 296.9 Hz
    expect(freqs.bpfoHz).toBeCloseTo(236.4, 0);
    expect(freqs.bpfiHz).toBeCloseTo(296.9, 0);
  });
});

describe('Pure TypeScript Radix-2 FFT & Time Metrics', () => {
  it('recovers exact frequency (< 0.5 Hz) and amplitude of a pure sinusoid via Radix-2 FFT', () => {
    const fs = 8192;
    const n = 4096;
    const targetHz = 312.0;
    const amp = 2.5;
    const sig = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      sig[i] = amp * Math.sin((2 * Math.PI * targetHz * i) / fs);
    }

    const spec = computeRawSpectrum(sig, fs);
    let peakIdx = 0;
    let peakVal = -1;
    for (let k = 1; k < spec.amps.length; k++) {
      if (spec.amps[k] > peakVal) {
        peakVal = spec.amps[k];
        peakIdx = k;
      }
    }

    expect(Math.abs(spec.freqs[peakIdx] - targetHz)).toBeLessThan(0.5);
    expect(peakVal).toBeCloseTo(amp, 1);
  });

  it('reconstructs arbitrary signals accurately through FFT -> IFFT round-trip with zero NaN', () => {
    const n = 512;
    const orig = new Float64Array(n);
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      orig[i] = Math.sin(0.13 * i) + 0.4 * Math.cos(0.71 * i);
      re[i] = orig[i];
    }

    fftRadix2(re, im);
    ifftRadix2(re, im);

    let maxErr = 0;
    for (let i = 0; i < n; i++) {
      expect(Number.isFinite(re[i])).toBe(true);
      maxErr = Math.max(maxErr, Math.abs(re[i] - orig[i]));
    }
    expect(maxErr).toBeLessThan(1e-10);
  });

  it('throws cleanly when fftRadix2 receives non-power-of-two array', () => {
    expect(() => fftRadix2(new Float64Array(100), new Float64Array(100))).toThrow();
  });

  it('handles degenerate constant/empty arrays in computeTimeMetrics with zero NaN', () => {
    const empty = computeTimeMetrics(new Float64Array(0));
    expect(empty.rms).toBe(0);
    expect(Number.isNaN(empty.kurtosis)).toBe(false);

    const flat = computeTimeMetrics(new Float64Array(256).fill(3.5));
    expect(flat.mean).toBeCloseTo(3.5, 6);
    expect(flat.kurtosis).toBe(0);
    expect(Number.isFinite(flat.crestFactor)).toBe(true);
  });
});

describe('Hilbert Envelope Demodulation & Spectral Kurtosis Accuracy (< 1 Hz)', () => {
  it('recovers inner-race BPFI (< 1 Hz error) and detects +/- f_r load-zone sidebands', () => {
    const bearing = getBearingById('6205');
    const synth = synthesizeBearingVibration({
      bearing,
      faultType: 'inner',
      rpm: 1797,
      severity: 0.78,
      snrDb: 8,
    });

    const sk = computeSpectralKurtosis(synth.signal, synth.sampleRateHz);
    expect(sk.peakFreqHz).toBeGreaterThan(2200);
    expect(sk.peakFreqHz).toBeLessThan(4400);
    expect(sk.peakKurtosis).toBeGreaterThan(1.0);

    const hilbert = computeHilbertEnvelopeSpectrum(
      synth.signal,
      synth.sampleRateHz,
      sk.recommendedBand[0],
      sk.recommendedBand[1]
    );
    const metrics = computeTimeMetrics(synth.signal);
    const report = evaluateWhiteBoxEvidence(hilbert.spectrum, synth.frequencies, metrics);

    const bpfiFam = report.families.find((f) => f.family === 'BPFI')!;
    const bpfoFam = report.families.find((f) => f.family === 'BPFO')!;
    expect(bpfiFam.alignmentLevel).toBe('strong');
    expect(bpfiFam.matchedHarmonicCount).toBeGreaterThanOrEqual(3);
    expect(Math.abs(bpfiFam.harmonics[0].deltaHz)).toBeLessThan(1.0);
    expect(Math.abs(bpfiFam.harmonics[1].deltaHz)).toBeLessThan(1.0);
    expect(bpfiFam.sideband?.detected).toBe(true);
    // Regression guard: 3xBPFO (322.1 Hz) must NOT hijack 2xBPFI (324.4 Hz)
    expect(bpfoFam.matchedHarmonicCount).toBe(0);
    expect(metrics.kurtosis).toBeGreaterThan(4.0);
  });

  it('recovers outer-race BPFO (< 1 Hz error) across harmonics 1x and 2x', () => {
    const bearing = getBearingById('6205');
    const synth = synthesizeBearingVibration({
      bearing,
      faultType: 'outer',
      rpm: 1797,
      severity: 0.75,
      snrDb: 8,
    });

    const sk = computeSpectralKurtosis(synth.signal, synth.sampleRateHz);
    const hilbert = computeHilbertEnvelopeSpectrum(
      synth.signal,
      synth.sampleRateHz,
      sk.recommendedBand[0],
      sk.recommendedBand[1]
    );
    const metrics = computeTimeMetrics(synth.signal);
    const report = evaluateWhiteBoxEvidence(hilbert.spectrum, synth.frequencies, metrics);

    const bpfoFam = report.families.find((f) => f.family === 'BPFO')!;
    const bpfiFam = report.families.find((f) => f.family === 'BPFI')!;
    const ballFam = report.families.find((f) => f.family === '2xBSF')!;
    expect(bpfoFam.alignmentLevel).toBe('strong');
    expect(bpfoFam.matchedHarmonicCount).toBeGreaterThanOrEqual(3);
    expect(Math.abs(bpfoFam.harmonics[0].deltaHz)).toBeLessThan(1.0);
    expect(Math.abs(bpfoFam.harmonics[1].deltaHz)).toBeLessThan(1.0);
    expect(report.dominantFamilies).toContain('BPFO');
    // Regression guard: 3xBPFO/4xBPFO must NOT leak into 2xBPFI (324.4 Hz) or 3x2xBSF (423.5 Hz)
    expect(bpfiFam.matchedHarmonicCount).toBe(0);
    expect(ballFam.matchedHarmonicCount).toBe(0);
  });

  it('recovers variable-speed SKF 6308 outer-race BPFO at 2400 RPM within < 1 Hz', () => {
    const skf6308 = getBearingById('6308');
    const synth = synthesizeBearingVibration({
      bearing: skf6308,
      faultType: 'outer',
      rpm: 2400,
      severity: 0.7,
      snrDb: 6,
    });

    const sk = computeSpectralKurtosis(synth.signal, synth.sampleRateHz);
    const hilbert = computeHilbertEnvelopeSpectrum(
      synth.signal,
      synth.sampleRateHz,
      sk.recommendedBand[0],
      sk.recommendedBand[1]
    );
    const report = evaluateWhiteBoxEvidence(
      hilbert.spectrum,
      synth.frequencies,
      computeTimeMetrics(synth.signal)
    );

    const bpfoFam = report.families.find((f) => f.family === 'BPFO')!;
    expect(bpfoFam.alignmentLevel).toBe('strong');
    expect(Math.abs(bpfoFam.harmonics[0].deltaHz)).toBeLessThan(1.0);
  });

  it('recovers rolling-element 2xBSF fault peak within < 1 Hz', () => {
    const bearing = getBearingById('6205');
    const synth = synthesizeBearingVibration({
      bearing,
      faultType: 'ball',
      rpm: 1797,
      severity: 0.8,
      snrDb: 8,
    });

    const sk = computeSpectralKurtosis(synth.signal, synth.sampleRateHz);
    const hilbert = computeHilbertEnvelopeSpectrum(
      synth.signal,
      synth.sampleRateHz,
      sk.recommendedBand[0],
      sk.recommendedBand[1]
    );
    const report = evaluateWhiteBoxEvidence(
      hilbert.spectrum,
      synth.frequencies,
      computeTimeMetrics(synth.signal)
    );

    const ballFam = report.families.find((f) => f.family === '2xBSF')!;
    expect(ballFam.alignmentLevel).toBe('strong');
    expect(Math.abs(ballFam.harmonics[0].deltaHz)).toBeLessThan(1.0);
  });

  it('detects both BPFI and BPFO simultaneously under combined fault (< 1 Hz error each)', () => {
    const bearing = getBearingById('6205');
    const synth = synthesizeBearingVibration({
      bearing,
      faultType: 'combined',
      rpm: 1797,
      severity: 0.82,
      snrDb: 10,
    });

    const hilbert = computeHilbertEnvelopeSpectrum(synth.signal, synth.sampleRateHz, 2300, 4400);
    const report = evaluateWhiteBoxEvidence(
      hilbert.spectrum,
      synth.frequencies,
      computeTimeMetrics(synth.signal)
    );

    const bpfi = report.families.find((f) => f.family === 'BPFI')!;
    const bpfo = report.families.find((f) => f.family === 'BPFO')!;
    expect(bpfi.alignmentLevel).toBe('strong');
    expect(bpfo.alignmentLevel).toBe('strong');
    expect(Math.abs(bpfi.harmonics[0].deltaHz)).toBeLessThan(1.0);
    expect(Math.abs(bpfo.harmonics[0].deltaHz)).toBeLessThan(1.0);
  });

  it('still extracts BPFO within < 1 Hz under heavy industrial noise (SNR = -2 dB)', () => {
    const bearing = getBearingById('6205');
    const synth = synthesizeBearingVibration({
      bearing,
      faultType: 'outer',
      rpm: 1797,
      severity: 0.85,
      snrDb: -2,
    });

    const sk = computeSpectralKurtosis(synth.signal, synth.sampleRateHz);
    const hilbert = computeHilbertEnvelopeSpectrum(
      synth.signal,
      synth.sampleRateHz,
      sk.recommendedBand[0],
      sk.recommendedBand[1]
    );
    const report = evaluateWhiteBoxEvidence(
      hilbert.spectrum,
      synth.frequencies,
      computeTimeMetrics(synth.signal)
    );

    const bpfo = report.families.find((f) => f.family === 'BPFO')!;
    expect(bpfo.harmonics[0].matched).toBe(true);
    expect(Math.abs(bpfo.harmonics[0].deltaHz)).toBeLessThan(1.0);
  });

  it('keeps healthy baseline near Gaussian kurtosis (~3.0) with zero false strong fault claims', () => {
    const bearing = getBearingById('6205');
    const synth = synthesizeBearingVibration({
      bearing,
      faultType: 'healthy',
      rpm: 1797,
      severity: 0.5,
      snrDb: 10,
    });

    const metrics = computeTimeMetrics(synth.signal);
    const sk = computeSpectralKurtosis(synth.signal, synth.sampleRateHz);
    const hilbert = computeHilbertEnvelopeSpectrum(
      synth.signal,
      synth.sampleRateHz,
      sk.recommendedBand[0],
      sk.recommendedBand[1]
    );
    const report = evaluateWhiteBoxEvidence(hilbert.spectrum, synth.frequencies, metrics);

    expect(metrics.kurtosis).toBeGreaterThan(2.3);
    expect(metrics.kurtosis).toBeLessThan(3.7);
    expect(report.dominantFamilies).toHaveLength(0);
    // Red-team guardrail: never emit fake 99% AI confirmation black-box wording
    expect(report.summaryHeadline).not.toMatch(/99%|100%\s*确诊/);
  });
});

describe('Real Vibration CSV / TXT Import & Round-Trip Analysis', () => {
  it('parses exported 2-column CSV, infers 12 kHz sample rate, and recovers BPFI < 1 Hz', () => {
    const bearing = getBearingById('6205');
    const synth = synthesizeBearingVibration({
      bearing,
      faultType: 'inner',
      rpm: 1797,
      severity: 0.8,
      snrDb: 10,
    });

    const csvText = serializeVibrationToCsv(synth.signal, synth.sampleRateHz);
    const parsed = parseVibrationFile(csvText, 'cwru_inner_6205.csv', 8000);

    expect(parsed.inferredSampleRate).toBe(true);
    expect(parsed.sampleRateHz).toBe(12000);
    expect(parsed.signal.length).toBe(synth.signal.length);

    const sk = computeSpectralKurtosis(parsed.signal, parsed.sampleRateHz);
    const env = computeHilbertEnvelopeSpectrum(
      parsed.signal,
      parsed.sampleRateHz,
      sk.recommendedBand[0],
      sk.recommendedBand[1]
    );
    const report = evaluateWhiteBoxEvidence(
      env.spectrum,
      synth.frequencies,
      computeTimeMetrics(parsed.signal)
    );

    const bpfi = report.families.find((f) => f.family === 'BPFI')!;
    expect(bpfi.alignmentLevel).toBe('strong');
    expect(Math.abs(bpfi.harmonics[0].deltaHz)).toBeLessThan(1.0);
  });

  it('parses single-column TXT files with comments and rejects under-sampled input', () => {
    const lines = ['# Industrial accel export', 'accel'];
    for (let i = 0; i < 128; i++) {
      lines.push((Math.sin(i * 0.2) * 0.5).toFixed(4));
    }
    const parsed = parseVibrationFile(lines.join('\n'), 'sensor.txt', 20000);
    expect(parsed.inferredSampleRate).toBe(false);
    expect(parsed.sampleRateHz).toBe(20000);
    expect(parsed.signal.length).toBe(128);

    expect(() => parseVibrationFile('header\n1.0\n2.0', 'tiny.txt')).toThrow();
  });
});
