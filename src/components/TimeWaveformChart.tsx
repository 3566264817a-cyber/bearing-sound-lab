import React, { useMemo, useState } from 'react';
import { Activity } from 'lucide-react';
import { TimeDomainMetrics } from '../dsp/dspEngine';

interface TimeWaveformChartProps {
  signal: Float64Array;
  envelope: Float64Array;
  sampleRateHz: number;
  metrics: TimeDomainMetrics;
  primaryPeriodMs?: number;
  primaryLabel?: string;
}

export const TimeWaveformChart: React.FC<TimeWaveformChartProps> = ({
  signal,
  envelope,
  sampleRateHz,
  metrics,
  primaryPeriodMs,
  primaryLabel,
}) => {
  const [windowMs, setWindowMs] = useState<number>(120);
  const [showEnvelope, setShowEnvelope] = useState<boolean>(true);

  const width = 540;
  const height = 186;
  const padL = 44;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const { rawPath, envPath, yMax, actualWindowMs } = useMemo(() => {
    const totalMs = (signal.length / Math.max(1, sampleRateHz)) * 1000;
    const clampedMs = Math.min(windowMs, totalMs);
    const sampleSpan = Math.max(32, Math.min(signal.length, Math.floor((clampedMs / 1000) * sampleRateHz)));

    // Find symmetric Y scale
    let peakAbs = 0.25;
    for (let i = 0; i < sampleSpan; i++) {
      const a = Math.abs(signal[i]);
      if (a > peakAbs) peakAbs = a;
      if (i < envelope.length && envelope[i] > peakAbs) peakAbs = envelope[i];
    }
    const yBound = peakAbs * 1.14;

    // Min-max decimation across pixel columns to keep all sharp transient spikes crisp
    const bins = 240;
    const step = Math.max(1, sampleSpan / bins);
    const rawPts: string[] = [];
    const envPts: string[] = [];

    for (let b = 0; b < bins; b++) {
      const s0 = Math.floor(b * step);
      const s1 = Math.min(sampleSpan, Math.max(s0 + 1, Math.floor((b + 1) * step)));
      let minV = Infinity;
      let maxV = -Infinity;
      let maxEnv = 0;

      for (let i = s0; i < s1; i++) {
        const v = signal[i];
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
        if (i < envelope.length && envelope[i] > maxEnv) maxEnv = envelope[i];
      }

      const x = padL + (b / Math.max(1, bins - 1)) * plotW;
      const yMin = padT + plotH * (0.5 - (maxV / yBound) * 0.48);
      const yMaxPt = padT + plotH * (0.5 - (minV / yBound) * 0.48);

      rawPts.push(`${b === 0 ? 'M' : 'L'}${x.toFixed(1)},${yMin.toFixed(1)}`);
      if (Math.abs(yMaxPt - yMin) > 0.6) {
        rawPts.push(`L${x.toFixed(1)},${yMaxPt.toFixed(1)}`);
      }

      const yEnv = padT + plotH * (0.5 - (maxEnv / yBound) * 0.48);
      envPts.push(`${b === 0 ? 'M' : 'L'}${x.toFixed(1)},${yEnv.toFixed(1)}`);
    }

    return {
      rawPath: rawPts.join(' '),
      envPath: envPts.join(' '),
      yMax: yBound,
      actualWindowMs: clampedMs,
    };
  }, [signal, envelope, sampleRateHz, windowMs, plotW, plotH]);

  const kurtHigh = metrics.kurtosis >= 5.0;
  const kurtMild = metrics.kurtosis >= 3.6 && metrics.kurtosis < 5.0;

  return (
    <div className="flex h-full flex-col justify-between rounded-xl border border-slate-800/90 bg-[#0d1422] p-3">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5">
        <div className="flex items-center gap-1.5">
          <Activity className="h-4 w-4 text-sky-400" />
          <h2 className="text-xs font-semibold text-slate-100 whitespace-nowrap">
            时域振动冲击波形 &amp; 希尔伯特包络
          </h2>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowEnvelope((v) => !v)}
            className={`rounded px-2 py-0.5 text-[11px] font-medium transition whitespace-nowrap ${
              showEnvelope
                ? 'border border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            {showEnvelope ? '包络线: 开' : '包络线: 关'}
          </button>

          <div className="flex items-center rounded border border-slate-800 bg-slate-950/70 p-0.5">
            {[60, 120, 240].map((ms) => (
              <button
                key={ms}
                type="button"
                onClick={() => setWindowMs(ms)}
                className={`rounded px-1.5 py-0.5 text-[10px] font-mono-num transition whitespace-nowrap ${
                  windowMs === ms
                    ? 'bg-sky-500/25 text-sky-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {ms}ms
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Waveform SVG */}
      <div className="relative w-full flex-1 min-h-[168px]">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-full w-full"
          role="img"
          aria-label="时域振动冲击波形与希尔伯特包络曲线"
        >
          {/* Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((f) => {
            const y = padT + f * plotH;
            return (
              <line
                key={f}
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke={f === 0.5 ? '#334155' : '#1e293b'}
                strokeWidth={f === 0.5 ? 1 : 0.7}
                strokeDasharray={f === 0.5 ? undefined : '3 3'}
              />
            );
          })}

          {[0, 0.25, 0.5, 0.75, 1].map((f) => {
            const x = padL + f * plotW;
            const msVal = actualWindowMs * f;
            return (
              <g key={f}>
                <line
                  x1={x}
                  y1={padT}
                  x2={x}
                  y2={padT + plotH}
                  stroke="#172133"
                  strokeWidth={0.7}
                />
                <text
                  x={x}
                  y={height - 6}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize="9.5"
                  className="font-mono-num"
                >
                  {msVal.toFixed(0)}ms
                </text>
              </g>
            );
          })}

          {/* Y axis labels */}
          <text x={padL - 6} y={padT + 8} textAnchor="end" fill="#64748b" fontSize="9.5" className="font-mono-num">
            +{yMax.toFixed(1)}
          </text>
          <text
            x={padL - 6}
            y={padT + plotH * 0.5 + 3}
            textAnchor="end"
            fill="#64748b"
            fontSize="9.5"
            className="font-mono-num"
          >
            0
          </text>
          <text x={padL - 6} y={padT + plotH} textAnchor="end" fill="#64748b" fontSize="9.5" className="font-mono-num">
            -{yMax.toFixed(1)}
          </text>
          <text x={padL} y={padT - 5} textAnchor="start" fill="#64748b" fontSize="9">
            幅值 (m/s²)
          </text>

          {/* Characteristic impact interval ΔT callout bar */}
          {primaryPeriodMs && primaryPeriodMs > 1.5 && primaryPeriodMs < actualWindowMs * 0.45 && (
            <g>
              {(() => {
                const x1 = padL + (12 / actualWindowMs) * plotW;
                const x2 = padL + ((12 + primaryPeriodMs) / actualWindowMs) * plotW;
                const yBar = padT + 7;
                return (
                  <>
                    <line x1={x1} y1={yBar} x2={x2} y2={yBar} stroke="#fb923c" strokeWidth="1.4" />
                    <line x1={x1} y1={yBar - 3} x2={x1} y2={yBar + 3} stroke="#fb923c" strokeWidth="1.2" />
                    <line x1={x2} y1={yBar - 3} x2={x2} y2={yBar + 3} stroke="#fb923c" strokeWidth="1.2" />
                    <text
                      x={x2 + 5}
                      y={yBar + 3}
                      fill="#fdba74"
                      fontSize="9.5"
                      className="font-mono-num"
                    >
                      ΔT={primaryPeriodMs.toFixed(1)}ms ({primaryLabel ?? '1/f'})
                    </text>
                  </>
                );
              })()}
            </g>
          )}

          {/* Raw signal path */}
          <path
            d={rawPath}
            fill="none"
            stroke="#38bdf8"
            strokeWidth="1.05"
            strokeOpacity={showEnvelope ? 0.68 : 0.92}
          />

          {/* Hilbert Envelope path */}
          {showEnvelope && (
            <path
              d={envPath}
              fill="none"
              stroke="#fbbf24"
              strokeWidth="1.65"
              strokeLinejoin="round"
            />
          )}
        </svg>
      </div>

      {/* Time-Domain KPI Strip */}
      <div className="mt-2 grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-slate-800/90 bg-slate-950/75 px-2.5 py-2">
          <div className="flex items-center justify-between text-[10px] text-slate-400">
            <span>有效值 RMS</span>
            <span className="text-slate-500">能量强度</span>
          </div>
          <div className="mt-0.5 flex items-baseline gap-1">
            <span className="text-base font-bold font-mono-num text-sky-300">
              {metrics.rms.toFixed(2)}
            </span>
            <span className="text-[10px] text-slate-500">m/s²</span>
          </div>
        </div>

        <div
          className={`rounded-lg border px-2.5 py-2 ${
            kurtHigh
              ? 'border-orange-500/45 bg-orange-950/25'
              : kurtMild
                ? 'border-amber-500/35 bg-amber-950/20'
                : 'border-slate-800/90 bg-slate-950/75'
          }`}
        >
          <div className="flex items-center justify-between text-[10px] text-slate-400">
            <span>峭度 Kurtosis</span>
            <span
              className={`rounded px-1 text-[9px] font-medium whitespace-nowrap ${
                kurtHigh
                  ? 'bg-orange-500/20 text-orange-300'
                  : kurtMild
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-emerald-500/15 text-emerald-300'
              }`}
            >
              {kurtHigh ? '显著冲击' : kurtMild ? '轻度冲击' : '基线≈3'}
            </span>
          </div>
          <div className="mt-0.5 flex items-baseline gap-1">
            <span
              className={`text-base font-bold font-mono-num ${
                kurtHigh ? 'text-orange-300' : kurtMild ? 'text-amber-300' : 'text-emerald-300'
              }`}
            >
              {metrics.kurtosis.toFixed(2)}
            </span>
            <span className="text-[10px] text-slate-500">无量纲</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800/90 bg-slate-950/75 px-2.5 py-2">
          <div className="flex items-center justify-between text-[10px] text-slate-400">
            <span>峰值因子 Crest</span>
            <span className="text-slate-500">Peak/RMS</span>
          </div>
          <div className="mt-0.5 flex items-baseline gap-1">
            <span className="text-base font-bold font-mono-num text-amber-300">
              {metrics.crestFactor.toFixed(2)}
            </span>
            <span className="text-[10px] text-slate-500">×</span>
          </div>
        </div>
      </div>
    </div>
  );
};
