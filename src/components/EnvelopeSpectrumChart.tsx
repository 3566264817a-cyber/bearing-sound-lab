import React, { useMemo, useState } from 'react';
import { AudioWaveform, Sparkles } from 'lucide-react';
import { CharacteristicFrequencies } from '../dsp/bearingModels';
import {
  FaultFamilyId,
  SpectralKurtosisResult,
  SpectrumData,
  WhiteBoxDiagnosticReport,
} from '../dsp/dspEngine';

export type SpectrumTabMode = 'envelope' | 'raw' | 'sk';

interface EnvelopeSpectrumChartProps {
  envelopeSpectrum: SpectrumData;
  rawSpectrum: SpectrumData;
  spectralKurtosis: SpectralKurtosisResult;
  frequencies: CharacteristicFrequencies;
  evidence: WhiteBoxDiagnosticReport;
  bandLowHz: number;
  bandHighHz: number;
  autoBand: boolean;
  onApplyRecommendedBand: () => void;
  activeTab: SpectrumTabMode;
  onTabChange: (tab: SpectrumTabMode) => void;
}

interface MarkerToggleState {
  BPFI: boolean;
  BPFO: boolean;
  '2xBSF': boolean;
  FTF: boolean;
  sidebands: boolean;
}

export const EnvelopeSpectrumChart: React.FC<EnvelopeSpectrumChartProps> = ({
  envelopeSpectrum,
  rawSpectrum,
  spectralKurtosis,
  frequencies,
  evidence,
  bandLowHz,
  bandHighHz,
  autoBand,
  onApplyRecommendedBand,
  activeTab,
  onTabChange,
}) => {
  const [markers, setMarkers] = useState<MarkerToggleState>({
    BPFI: true,
    BPFO: true,
    '2xBSF': true,
    FTF: false,
    sidebands: true,
  });

  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    freqHz: number;
    val: number;
  } | null>(null);

  const width = 980;
  const height = 270;
  const padL = 52;
  const padR = 62;
  const padT = 30;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const envMaxHz = useMemo(() => {
    const highestHarmonic = Math.max(frequencies.bpfiHz, frequencies.bpfoHz, frequencies.bsf2Hz) * 3.35;
    const rounded = Math.ceil(highestHarmonic / 50) * 50;
    return Math.min(envelopeSpectrum.nyquistHz * 0.9, Math.max(350, rounded));
  }, [frequencies, envelopeSpectrum.nyquistHz]);

  const rawMaxHz = rawSpectrum.nyquistHz;
  const currentMaxHz = activeTab === 'envelope' ? envMaxHz : rawMaxHz;

  const chartData = useMemo(() => {
    if (activeTab === 'sk') {
      const freqs = spectralKurtosis.freqs;
      const vals = spectralKurtosis.kurtosis;
      let maxV = 1.5;
      for (let i = 0; i < vals.length; i++) {
        if (vals[i] > maxV) maxV = vals[i];
      }
      const yMax = Math.ceil(maxV * 1.18 * 10) / 10;
      const pts: string[] = [];
      const areaPts: string[] = [];
      for (let i = 0; i < freqs.length; i++) {
        const x = padL + (freqs[i] / Math.max(1, rawMaxHz)) * plotW;
        const clampedV = Math.max(0, vals[i]);
        const y = padT + plotH * (1 - clampedV / yMax);
        pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
        areaPts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
      }
      areaPts.push(`L${(padL + plotW).toFixed(1)},${(padT + plotH).toFixed(1)}`);
      areaPts.push(`L${padL.toFixed(1)},${(padT + plotH).toFixed(1)} Z`);
      return {
        linePath: pts.join(' '),
        areaPath: areaPts.join(' '),
        yMax,
        yUnit: 'SK',
      };
    }

    const spec = activeTab === 'envelope' ? envelopeSpectrum : rawSpectrum;
    const maxHz = activeTab === 'envelope' ? envMaxHz : rawMaxHz;
    const endIdx = Math.min(spec.freqs.length - 1, Math.ceil(maxHz / Math.max(1e-6, spec.df)));

    let maxAmp = 0.05;
    for (let i = 1; i <= endIdx; i++) {
      if (spec.amps[i] > maxAmp) maxAmp = spec.amps[i];
    }
    const yMax = maxAmp * 1.18;

    // Peak-preserving bin decimation so narrow harmonic needles NEVER disappear
    const cols = 480;
    const pts: string[] = [];
    const areaPts: string[] = [];
    for (let c = 0; c < cols; c++) {
      const fStart = (c / cols) * maxHz;
      const fEnd = ((c + 1) / cols) * maxHz;
      const k0 = Math.max(1, Math.floor(fStart / spec.df));
      const k1 = Math.min(endIdx, Math.max(k0, Math.ceil(fEnd / spec.df)));
      let colPeak = 0;
      for (let k = k0; k <= k1; k++) {
        if (spec.amps[k] > colPeak) colPeak = spec.amps[k];
      }
      const x = padL + ((c + 0.5) / cols) * plotW;
      const y = padT + plotH * (1 - colPeak / yMax);
      pts.push(`${c === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
      areaPts.push(`${c === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    areaPts.push(`L${(padL + plotW).toFixed(1)},${(padT + plotH).toFixed(1)}`);
    areaPts.push(`L${padL.toFixed(1)},${(padT + plotH).toFixed(1)} Z`);

    return {
      linePath: pts.join(' '),
      areaPath: areaPts.join(' '),
      yMax,
      yUnit: 'm/s²',
    };
  }, [activeTab, envelopeSpectrum, rawSpectrum, spectralKurtosis, envMaxHz, rawMaxHz, plotW, plotH]);

  // Theoretical characteristic harmonic vertical guide lines (for envelope mode)
  const guideLines = useMemo(() => {
    if (activeTab !== 'envelope') return [];

    const specs: Array<{
      id: FaultFamilyId;
      label: string;
      baseHz: number;
      color: string;
      enabled: boolean;
      maxOrder: number;
    }> = [
      { id: 'BPFI', label: 'BPFI', baseHz: frequencies.bpfiHz, color: '#fb923c', enabled: markers.BPFI, maxOrder: 4 },
      { id: 'BPFO', label: 'BPFO', baseHz: frequencies.bpfoHz, color: '#f43f5e', enabled: markers.BPFO, maxOrder: 4 },
      { id: '2xBSF', label: '2×BSF', baseHz: frequencies.bsf2Hz, color: '#facc15', enabled: markers['2xBSF'], maxOrder: 3 },
      { id: 'FTF', label: 'FTF', baseHz: frequencies.ftfHz, color: '#34d399', enabled: markers.FTF, maxOrder: 3 },
    ];

    const items: Array<{
      key: string;
      family: FaultFamilyId;
      freqHz: number;
      x: number;
      color: string;
      label: string;
      order: number;
      matched: boolean;
      isDominant: boolean;
      familyActive: boolean;
      deltaHz: number;
      measuredHz?: number;
      amp?: number;
      isSideband?: boolean;
    }> = [];

    for (const s of specs) {
      if (!s.enabled) continue;
      const fam = evidence.families.find((f) => f.family === s.id);
      const isDominant = evidence.dominantFamilies.includes(s.id);
      const familyActive = fam?.alignmentLevel === 'strong' || fam?.alignmentLevel === 'moderate';

      for (let ord = 1; ord <= s.maxOrder; ord++) {
        const f = s.baseHz * ord;
        if (f > envMaxHz * 0.98) continue;
        const h = fam?.harmonics.find((item) => item.order === ord);
        items.push({
          key: `${s.id}-${ord}`,
          family: s.id,
          freqHz: f,
          x: padL + (f / envMaxHz) * plotW,
          color: s.color,
          label: `${ord}×${s.label}`,
          order: ord,
          matched: Boolean(h?.matched),
          isDominant,
          familyActive,
          deltaHz: h ? Math.abs(h.deltaHz) : 999,
          measuredHz: h?.measuredHz,
          amp: h?.amplitude,
        });
      }

      // Add +/- f_r sidebands around 1x BPFI if matched & sidebands enabled
      if (s.id === 'BPFI' && markers.sidebands && fam?.alignmentLevel === 'strong') {
        const sbLow = frequencies.bpfiHz - frequencies.shaftHz;
        const sbHigh = frequencies.bpfiHz + frequencies.shaftHz;
        const sampleAmpNear = (hz: number): number => {
          const idx = Math.round(hz / Math.max(1e-6, envelopeSpectrum.df));
          let best = 0;
          for (let k = Math.max(1, idx - 2); k <= Math.min(envelopeSpectrum.amps.length - 1, idx + 2); k++) {
            if (envelopeSpectrum.amps[k] > best) best = envelopeSpectrum.amps[k];
          }
          return best;
        };

        if (sbLow > 5) {
          items.push({
            key: 'bpfi-sb-low',
            family: 'BPFI',
            freqHz: sbLow,
            x: padL + (sbLow / envMaxHz) * plotW,
            color: '#fdba74',
            label: '-f_r',
            order: 0,
            matched: Boolean(fam.sideband?.detected),
            isDominant: true,
            familyActive: true,
            deltaHz: 0.2,
            amp: sampleAmpNear(sbLow),
            isSideband: true,
          });
        }
        if (sbHigh < envMaxHz * 0.98) {
          items.push({
            key: 'bpfi-sb-high',
            family: 'BPFI',
            freqHz: sbHigh,
            x: padL + (sbHigh / envMaxHz) * plotW,
            color: '#fdba74',
            label: '+f_r',
            order: 0,
            matched: Boolean(fam.sideband?.detected),
            isDominant: true,
            familyActive: true,
            deltaHz: 0.2,
            amp: sampleAmpNear(sbHigh),
            isSideband: true,
          });
        }
      }
    }

    return items;
  }, [activeTab, frequencies, markers, evidence, envMaxHz, plotW, envelopeSpectrum]);

  // Prioritize dominant families + tightest frequency match before X-distance collision filtering
  const matchedCallouts = useMemo(() => {
    const hasDominant = evidence.dominantFamilies.length > 0;
    const candidates = guideLines
      .filter(
        (g) =>
          g.matched &&
          !g.isSideband &&
          g.amp !== undefined &&
          (!hasDominant || g.isDominant || g.familyActive)
      )
      .sort((a, b) => {
        if (a.isDominant !== b.isDominant) return a.isDominant ? -1 : 1;
        if (Math.abs(a.deltaHz - b.deltaHz) > 0.25) return a.deltaHz - b.deltaHz;
        return (b.amp ?? 0) - (a.amp ?? 0);
      });

    const accepted: typeof candidates = [];
    for (const item of candidates) {
      const collides = accepted.some((other) => Math.abs(item.x - other.x) < 86);
      if (!collides) {
        accepted.push(item);
      }
    }
    return accepted.sort((a, b) => a.x - b.x);
  }, [guideLines, evidence.dominantFamilies]);

  // Two-row staggered baseline label placement to eliminate all horizontal text overlaps
  const baselineLabels = useMemo(() => {
    const candidates = guideLines
      .filter((g) => !g.isSideband)
      .sort((a, b) => {
        const scoreA = (a.isDominant ? 4 : 0) + (a.matched ? 2 : 0) + (a.order === 1 ? 1 : 0);
        const scoreB = (b.isDominant ? 4 : 0) + (b.matched ? 2 : 0) + (b.order === 1 ? 1 : 0);
        if (scoreA !== scoreB) return scoreB - scoreA;
        return a.x - b.x;
      });

    const row0Xs: number[] = [];
    const row1Xs: number[] = [];
    const placed: Array<{ key: string; x: number; y: number; color: string; label: string; emphasized: boolean }> = [];
    const minGap = 52;

    for (const g of candidates) {
      // Keep labels cleanly inside right boundary
      if (g.x > padL + plotW - 32) continue;
      const fitsRow0 = row0Xs.every((ox) => Math.abs(g.x - ox) >= minGap);
      if (fitsRow0) {
        row0Xs.push(g.x);
        placed.push({
          key: g.key,
          x: g.x,
          y: padT + plotH - 5,
          color: g.color,
          label: g.label,
          emphasized: g.matched || g.isDominant,
        });
        continue;
      }
      const fitsRow1 = row1Xs.every((ox) => Math.abs(g.x - ox) >= minGap);
      if (fitsRow1) {
        row1Xs.push(g.x);
        placed.push({
          key: g.key,
          x: g.x,
          y: padT + plotH - 17,
          color: g.color,
          label: g.label,
          emphasized: g.matched || g.isDominant,
        });
      }
    }
    return placed;
  }, [guideLines, padL, plotW, padT, plotH]);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * width;
    if (relX < padL || relX > padL + plotW) {
      setHoverInfo(null);
      return;
    }
    const frac = (relX - padL) / plotW;
    const freqHz = frac * currentMaxHz;
    let val = 0;

    if (activeTab === 'sk') {
      const idx = Math.min(
        spectralKurtosis.freqs.length - 1,
        Math.max(0, Math.round((freqHz / Math.max(1, rawMaxHz)) * (spectralKurtosis.freqs.length - 1)))
      );
      val = Math.max(0, spectralKurtosis.kurtosis[idx] ?? 0);
    } else {
      const spec = activeTab === 'envelope' ? envelopeSpectrum : rawSpectrum;
      const idx = Math.min(spec.amps.length - 1, Math.max(0, Math.round(freqHz / Math.max(1e-6, spec.df))));
      val = spec.amps[idx] ?? 0;
    }

    setHoverInfo({ x: relX, freqHz, val });
  };

  const xTicks = useMemo(() => {
    const step =
      currentMaxHz <= 500
        ? 50
        : currentMaxHz <= 1200
          ? 100
          : currentMaxHz <= 3000
            ? 500
            : 1000;
    const list: number[] = [];
    for (let f = 0; f <= currentMaxHz + 1e-6; f += step) {
      list.push(f);
    }
    return list;
  }, [currentMaxHz]);

  const bandX1 = padL + (bandLowHz / Math.max(1, rawMaxHz)) * plotW;
  const bandX2 = padL + (bandHighHz / Math.max(1, rawMaxHz)) * plotW;

  return (
    <div className="flex h-full flex-col justify-between rounded-xl border border-slate-800/90 bg-[#0d1422] p-3">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
        {/* Spectrum Mode Tabs */}
        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950/80 p-0.5">
          {(
            [
              { id: 'envelope', label: '希尔伯特包络谱 (白盒解调)' },
              { id: 'raw', label: '原始 FFT 频谱 (对比)' },
              { id: 'sk', label: '谱峭度 SK 频带选择' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40 shadow-sm'
                  : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200 border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Right Controls: Theoretical Marker Pills or SK Band Pill */}
        {activeTab === 'envelope' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'BPFI', label: `BPFI ${frequencies.bpfiHz.toFixed(1)}Hz`, color: '#fb923c' },
                { key: 'BPFO', label: `BPFO ${frequencies.bpfoHz.toFixed(1)}Hz`, color: '#f43f5e' },
                { key: '2xBSF', label: `2×BSF ${frequencies.bsf2Hz.toFixed(1)}Hz`, color: '#facc15' },
                { key: 'FTF', label: `FTF ${frequencies.ftfHz.toFixed(1)}Hz`, color: '#34d399' },
                { key: 'sidebands', label: `±f_r 边带`, color: '#fdba74' },
              ] as const
            ).map((pill) => {
              const active = markers[pill.key];
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setMarkers((m) => ({ ...m, [pill.key]: !m[pill.key] }))}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-mono-num transition whitespace-nowrap ${
                    active
                      ? 'border-slate-600 bg-slate-800/90 text-slate-100'
                      : 'border-slate-800/80 bg-slate-950/50 text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: pill.color, opacity: active ? 1 : 0.35 }}
                  />
                  {pill.label}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-mono-num text-sky-200 whitespace-nowrap">
              当前解调带通: {bandLowHz} – {bandHighHz} Hz {autoBand ? '(SK 自动锁带)' : '(手动)'}
            </span>
            <button
              type="button"
              onClick={onApplyRecommendedBand}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition hover:bg-amber-500/25 whitespace-nowrap"
            >
              <Sparkles className="h-3 w-3" />
              锁定最佳共振频带 ({spectralKurtosis.recommendedBand[0]}–{spectralKurtosis.recommendedBand[1]} Hz)
            </button>
          </div>
        )}
      </div>

      {/* Main Spectrum SVG */}
      <div className="relative w-full flex-1 min-h-[240px]">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-full w-full select-none"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverInfo(null)}
          role="img"
          aria-label="希尔伯特包络谱与理论特征频率对齐图"
        >
          <defs>
            <linearGradient id="bsl-env-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={activeTab === 'envelope' ? '#38bdf8' : activeTab === 'sk' ? '#f59e0b' : '#818cf8'} stopOpacity="0.34" />
              <stop offset="100%" stopColor={activeTab === 'envelope' ? '#38bdf8' : activeTab === 'sk' ? '#f59e0b' : '#818cf8'} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Horizontal grid & Y labels */}
          {[0, 0.25, 0.5, 0.75, 1].map((f) => {
            const y = padT + f * plotH;
            const val = chartData.yMax * (1 - f);
            return (
              <g key={f}>
                <line
                  x1={padL}
                  y1={y}
                  x2={padL + plotW}
                  y2={y}
                  stroke={f === 1 ? '#334155' : '#1a2538'}
                  strokeWidth={f === 1 ? 1.1 : 0.75}
                  strokeDasharray={f === 1 ? undefined : '3 3'}
                />
                <text
                  x={padL - 7}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#64748b"
                  fontSize="10"
                  className="font-mono-num"
                >
                  {val < 10 ? val.toFixed(2) : val.toFixed(1)}
                </text>
              </g>
            );
          })}
          <text x={10} y={padT - 10} fill="#64748b" fontSize="10">
            {chartData.yUnit}
          </text>

          {/* X grid & Hz ticks */}
          {xTicks.map((hz) => {
            const x = padL + (hz / Math.max(1, currentMaxHz)) * plotW;
            return (
              <g key={hz}>
                <line x1={x} y1={padT} x2={x} y2={padT + plotH} stroke="#151f30" strokeWidth="0.75" />
                <text
                  x={x}
                  y={height - 10}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize="10"
                  className="font-mono-num"
                >
                  {hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : hz}
                </text>
              </g>
            );
          })}
          <text x={padL + plotW + 10} y={height - 10} textAnchor="start" fill="#64748b" fontSize="9.5">
            频率 (Hz)
          </text>

          {/* Shaded Resonant Bandpass Window in Raw FFT and SK tabs */}
          {(activeTab === 'raw' || activeTab === 'sk') && (
            <g>
              <rect
                x={bandX1}
                y={padT}
                width={Math.max(4, bandX2 - bandX1)}
                height={plotH}
                fill="#38bdf8"
                fillOpacity="0.11"
                stroke="#38bdf8"
                strokeOpacity="0.45"
                strokeDasharray="4 3"
              />
              <text
                x={(bandX1 + bandX2) * 0.5}
                y={padT + 14}
                textAnchor="middle"
                fill="#7dd3fc"
                fontSize="10.5"
                fontWeight="600"
              >
                希尔伯特解调带通区间 [{bandLowHz}–{bandHighHz} Hz]
              </text>
            </g>
          )}

          {/* Theoretical Characteristic Frequency Vertical Lines (Envelope Tab) */}
          {activeTab === 'envelope' &&
            guideLines.map((g) => (
              <g key={g.key}>
                <line
                  x1={g.x}
                  y1={padT}
                  x2={g.x}
                  y2={padT + plotH}
                  stroke={g.color}
                  strokeWidth={g.matched && !g.isSideband ? 1.5 : 0.9}
                  strokeOpacity={g.isSideband ? 0.52 : g.matched ? 0.82 : 0.24}
                  strokeDasharray={g.isSideband ? '2 3' : '4 3'}
                />
                {g.isSideband && g.matched && g.amp !== undefined && (
                  <text
                    x={g.x}
                    y={Math.max(padT + 14, padT + plotH * (1 - Math.min(1, g.amp / chartData.yMax)) - 6)}
                    textAnchor="middle"
                    fill="#fdba74"
                    fontSize="9"
                    fontWeight="600"
                    className="font-mono-num"
                  >
                    {g.label}
                  </text>
                )}
              </g>
            ))}

          {/* Collision-free staggered baseline labels */}
          {activeTab === 'envelope' &&
            baselineLabels.map((lbl) => (
              <text
                key={`lbl-${lbl.key}`}
                x={lbl.x + 3}
                y={lbl.y}
                fill={lbl.color}
                fillOpacity={lbl.emphasized ? 0.95 : 0.55}
                fontSize="9"
                className="font-mono-num"
              >
                {lbl.label}
              </text>
            ))}

          {/* Spectrum area & line */}
          <path d={chartData.areaPath} fill="url(#bsl-env-fill)" />
          <path
            d={chartData.linePath}
            fill="none"
            stroke={activeTab === 'envelope' ? '#38bdf8' : activeTab === 'sk' ? '#f59e0b' : '#818cf8'}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />

          {/* Matched Harmonic Peak Callout Badges (White-Box Peak Locking) */}
          {activeTab === 'envelope' &&
            matchedCallouts.map((c) => {
              const peakY = padT + plotH * (1 - Math.min(1, (c.amp ?? 0) / chartData.yMax));
              const badgeY = Math.max(padT + 12, peakY - 12);
              const clampedX = Math.max(padL + 42, Math.min(padL + plotW - 44, c.x));
              return (
                <g key={`callout-${c.key}`}>
                  <circle cx={c.x} cy={peakY} r="3.6" fill={c.color} stroke="#0a101b" strokeWidth="1.5" />
                  <rect
                    x={clampedX - 42}
                    y={badgeY - 11}
                    width="84"
                    height="17"
                    rx="4"
                    fill="#0f172a"
                    fillOpacity="0.92"
                    stroke={c.color}
                    strokeWidth="0.9"
                  />
                  <text
                    x={clampedX}
                    y={badgeY + 0.5}
                    textAnchor="middle"
                    fill="#f8fafc"
                    fontSize="9.5"
                    fontWeight="600"
                    className="font-mono-num"
                  >
                    {c.label} {(c.measuredHz ?? c.freqHz).toFixed(1)}Hz
                  </text>
                </g>
              );
            })}

          {/* Interactive Hover Crosshair */}
          {hoverInfo && (
            <g>
              <line
                x1={hoverInfo.x}
                y1={padT}
                x2={hoverInfo.x}
                y2={padT + plotH}
                stroke="#e2e8f0"
                strokeWidth="0.9"
                strokeDasharray="2 2"
                strokeOpacity="0.6"
              />
              <rect
                x={Math.min(padL + plotW - 148, Math.max(padL + 6, hoverInfo.x + 8))}
                y={padT + 4}
                width="140"
                height="22"
                rx="4"
                fill="#020617"
                fillOpacity="0.92"
                stroke="#475569"
                strokeWidth="0.8"
              />
              <text
                x={Math.min(padL + plotW - 78, Math.max(padL + 76, hoverInfo.x + 78))}
                y={padT + 18}
                textAnchor="middle"
                fill="#e2e8f0"
                fontSize="10"
                className="font-mono-num"
              >
                {hoverInfo.freqHz.toFixed(1)} Hz · {hoverInfo.val.toFixed(3)} {chartData.yUnit}
              </text>
            </g>
          )}
        </svg>
      </div>

      {/* Bottom White-Box One-Line Evidence Strip */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/90 bg-slate-950/75 px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2 text-slate-200">
          <AudioWaveform className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          <span>{evidence.summaryHeadline}</span>
        </div>
        <span className="text-[11px] font-mono-num text-slate-400 whitespace-nowrap">
          频率分辨率 Δf = {envelopeSpectrum.df.toFixed(2)} Hz · 带通 {bandLowHz}–{bandHighHz} Hz
        </span>
      </div>
    </div>
  );
};
