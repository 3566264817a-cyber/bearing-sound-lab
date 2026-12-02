export interface ParsedVibrationFile {
  fileName: string;
  signal: Float64Array;
  sampleRateHz: number;
  inferredSampleRate: boolean;
  originalSampleCount: number;
  warnings: string[];
}

/**
 * Parse real-world industrial vibration CSV / TXT files:
 * - Single column: amplitude per line
 * - Two columns: time_sec, amplitude (automatically infers sampling rate fs = 1 / median(dt))
 * - Safely ignores header text, # comments, blank lines, and NaN rows
 */
export function parseVibrationFile(
  rawText: string,
  fileName: string,
  fallbackSampleRateHz = 12000
): ParsedVibrationFile {
  const lines = rawText.split(/\r?\n/);
  const times: number[] = [];
  const amps: number[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) continue;

    const parts = trimmed.split(/[,;\t\s]+/).filter(Boolean);
    if (parts.length === 0) continue;

    if (parts.length >= 2) {
      const c0 = Number(parts[0]);
      const c1 = Number(parts[1]);
      if (Number.isFinite(c0) && Number.isFinite(c1)) {
        times.push(c0);
        amps.push(c1);
        continue;
      }
    }

    const single = Number(parts[0]);
    if (Number.isFinite(single)) {
      amps.push(single);
    }
  }

  if (amps.length < 64) {
    throw new Error(
      `有效数值采样点不足（仅解析到 ${amps.length} 个点，至少需要 64 个点才能计算包络谱）。`
    );
  }

  let sampleRateHz = fallbackSampleRateHz;
  let inferredSampleRate = false;

  if (times.length === amps.length && times.length >= 16) {
    const dts: number[] = [];
    const checkCount = Math.min(times.length - 1, 1024);
    for (let i = 0; i < checkCount; i++) {
      const dt = times[i + 1] - times[i];
      if (Number.isFinite(dt) && dt > 0) {
        dts.push(dt);
      }
    }
    if (dts.length >= 8) {
      dts.sort((a, b) => a - b);
      const medianDt = dts[dts.length >> 1];
      const totalSpan = times[checkCount] - times[0];
      const meanDt = totalSpan > 0 ? totalSpan / checkCount : medianDt;
      // Prefer span-averaged dt when timestamps are uniform (immune to 6-decimal rounding jitter)
      const bestDt =
        Math.abs(meanDt - medianDt) / Math.max(1e-12, medianDt) < 0.03 ? meanDt : medianDt;
      const estFs = 1 / bestDt;
      if (Number.isFinite(estFs) && estFs >= 200 && estFs <= 200000) {
        sampleRateHz = Math.round(estFs);
        inferredSampleRate = true;
      }
    }
  }

  const maxAllowed = 65536;
  const originalSampleCount = amps.length;
  let usedLen = amps.length;
  if (usedLen > maxAllowed) {
    usedLen = maxAllowed;
    warnings.push(`文件包含 ${originalSampleCount} 点，已截取前 ${maxAllowed} 点用于实时浏览器解调。`);
  }

  const signal = new Float64Array(usedLen);
  for (let i = 0; i < usedLen; i++) {
    signal[i] = amps[i];
  }

  return {
    fileName,
    signal,
    sampleRateHz,
    inferredSampleRate,
    originalSampleCount,
    warnings,
  };
}

/** Export a vibration signal as standard 2-column CSV (time_s,accel_ms2) */
export function serializeVibrationToCsv(signal: Float64Array, sampleRateHz: number): string {
  const rows: string[] = [
    `# BearingSoundLab Vibration Export (fs=${sampleRateHz} Hz, N=${signal.length})`,
    'time_s,accel_ms2',
  ];
  for (let i = 0; i < signal.length; i++) {
    rows.push(`${(i / sampleRateHz).toFixed(8)},${signal[i].toFixed(5)}`);
  }
  return rows.join('\n');
}
