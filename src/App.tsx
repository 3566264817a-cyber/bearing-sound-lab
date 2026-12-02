import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Download,
  FileSpreadsheet,
  Headphones,
  RotateCcw,
  Sliders,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  BEARING_CATALOG,
  FAULT_PRESETS,
  FaultType,
  computeCharacteristicFrequencies,
  computeHilbertEnvelopeSpectrum,
  computeRawSpectrum,
  computeSpectralKurtosis,
  computeTimeMetrics,
  evaluateWhiteBoxEvidence,
  getBearingById,
  parseVibrationFile,
  serializeVibrationToCsv,
  synthesizeBearingVibration,
  ParsedVibrationFile,
} from './dsp';
import { BearingAuscultationEngine } from './audio/auscultationAudio';
import { generateBearingTeachingStandStl } from './cad/bearingStlExporter';
import { BearingViewport3D } from './components/BearingViewport3D';
import { TimeWaveformChart } from './components/TimeWaveformChart';
import {
  EnvelopeSpectrumChart,
  SpectrumTabMode,
} from './components/EnvelopeSpectrumChart';
import { EvidenceChainPanel } from './components/EvidenceChainPanel';

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export const App: React.FC = () => {
  const [bearingId, setBearingId] = useState<string>('6205');
  const [faultType, setFaultType] = useState<FaultType>('inner');
  const [rpm, setRpm] = useState<number>(1797);
  const [severity, setSeverity] = useState<number>(0.76);
  const [snrDb, setSnrDb] = useState<number>(8);

  const [autoBand, setAutoBand] = useState<boolean>(true);
  const [manualBandLow, setManualBandLow] = useState<number>(2200);
  const [manualBandHigh, setManualBandHigh] = useState<number>(4200);
  const [spectrumTab, setSpectrumTab] = useState<SpectrumTabMode>('envelope');

  // Optional uploaded real industrial vibration CSV/TXT
  const [uploadedFile, setUploadedFile] = useState<ParsedVibrationFile | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState<boolean>(false);

  // WebAudio stethoscope engine
  const audioRef = useRef<BearingAuscultationEngine | null>(null);
  const [audioActive, setAudioActive] = useState<boolean>(false);
  const [audioVolume, setAudioVolume] = useState<number>(0.55);

  // Export status toast
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const bearing = useMemo(() => getBearingById(bearingId), [bearingId]);
  const frequencies = useMemo(
    () => computeCharacteristicFrequencies(bearing, rpm),
    [bearing, rpm]
  );

  // Synthesize physical vibration OR analyze user-uploaded CSV/TXT signal
  const activeSignalBundle = useMemo(() => {
    if (uploadedFile) {
      return {
        signal: uploadedFile.signal,
        sampleRateHz: uploadedFile.sampleRateHz,
        isExternal: true,
      };
    }
    const synth = synthesizeBearingVibration({
      bearing,
      faultType,
      rpm,
      severity,
      snrDb,
      sampleRateHz: 12000,
      sampleCount: 16384,
      seed: 20260407,
    });
    return {
      signal: synth.signal,
      sampleRateHz: synth.sampleRateHz,
      isExternal: false,
    };
  }, [uploadedFile, bearing, faultType, rpm, severity, snrDb]);

  // Run full White-Box DSP Pipeline
  const dspResult = useMemo(() => {
    const { signal, sampleRateHz } = activeSignalBundle;
    const timeMetrics = computeTimeMetrics(signal);
    const rawSpectrum = computeRawSpectrum(signal, sampleRateHz);
    const spectralKurtosis = computeSpectralKurtosis(signal, sampleRateHz);

    const nyquist = sampleRateHz * 0.5;
    const bandLowHz = autoBand
      ? spectralKurtosis.recommendedBand[0]
      : Math.max(200, Math.min(nyquist - 400, manualBandLow));
    const bandHighHz = autoBand
      ? spectralKurtosis.recommendedBand[1]
      : Math.max(bandLowHz + 300, Math.min(nyquist - 100, manualBandHigh));

    const hilbert = computeHilbertEnvelopeSpectrum(
      signal,
      sampleRateHz,
      bandLowHz,
      bandHighHz
    );
    const evidence = evaluateWhiteBoxEvidence(
      hilbert.spectrum,
      frequencies,
      timeMetrics
    );

    return {
      timeMetrics,
      rawSpectrum,
      spectralKurtosis,
      hilbert,
      evidence,
      bandLowHz: hilbert.bandLowHz,
      bandHighHz: hilbert.bandHighHz,
    };
  }, [activeSignalBundle, autoBand, manualBandLow, manualBandHigh, frequencies]);

  // Sync WebAudio auscultation parameters live
  useEffect(() => {
    if (audioActive && audioRef.current) {
      audioRef.current.updateParams({
        bearing,
        faultType,
        rpm,
        severity,
        snrDb,
        volume: audioVolume,
      });
    }
  }, [audioActive, bearing, faultType, rpm, severity, snrDb, audioVolume]);

  // Cleanup WebAudio engine on unmount
  useEffect(() => {
    return () => {
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, []);

  // Auto-dismiss toast
  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(null), 4800);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  const handleToggleAudio = async () => {
    if (!audioRef.current) {
      audioRef.current = new BearingAuscultationEngine();
    }
    if (audioActive) {
      audioRef.current.stop();
      setAudioActive(false);
    } else {
      const ok = await audioRef.current.start({
        bearing,
        faultType,
        rpm,
        severity,
        snrDb,
        volume: audioVolume,
      });
      if (ok) {
        setAudioActive(true);
      } else {
        setToastMsg('当前浏览器环境不支持 WebAudio 音频输出。');
      }
    }
  };

  const handleExportStl = () => {
    const result = generateBearingTeachingStandStl(bearing, faultType);
    const ab = result.bytes.buffer.slice(
      result.bytes.byteOffset,
      result.bytes.byteOffset + result.bytes.byteLength
    ) as ArrayBuffer;
    const blob = new Blob([ab], { type: 'application/octet-stream' });
    triggerBrowserDownload(blob, result.fileName);
    const kb = (result.bytes.byteLength / 1024).toFixed(1);
    const b = result.validation.boundsMm;
    setToastMsg(
      `已导出 ${result.fileName}（${result.triangleCount} 三角面 · ${kb} KB · ${(b.maxX - b.minX).toFixed(0)}×${(b.maxY - b.minY).toFixed(0)}×${(b.maxZ - b.minZ).toFixed(0)} mm · 无支撑 FDM 打印）`
    );
  };

  const handleDownloadSampleCsv = () => {
    const csv = serializeVibrationToCsv(
      activeSignalBundle.signal,
      activeSignalBundle.sampleRateHz
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const name = `bearing-${bearing.id.toLowerCase()}-${faultType}-${rpm}rpm.csv`;
    triggerBrowserDownload(blob, name);
    setToastMsg(`已导出双列振动样本 ${name}，可直接拖回页面验证实测文件分析流水线。`);
  };

  const handleIncomingFile = async (file: File) => {
    setUploadError(null);
    try {
      const text = await file.text();
      const parsed = parseVibrationFile(text, file.name, 12000);
      setUploadedFile(parsed);
      setAutoBand(true);
      setToastMsg(
        `已载入实测振动文件 ${parsed.fileName}（${parsed.signal.length} 点 · fs=${parsed.sampleRateHz} Hz${parsed.inferredSampleRate ? ' 自动识别' : ''}）`
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '无法解析该振动数据文件');
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleIncomingFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleIncomingFile(file);
    }
  };

  const activePresetMeta =
    FAULT_PRESETS.find((p) => p.id === faultType) ?? FAULT_PRESETS[0];

  // Primary impact interval indicator for Time Waveform Chart
  const primaryPeriodInfo = useMemo(() => {
    if (uploadedFile || faultType === 'healthy') return undefined;
    if (faultType === 'inner' || faultType === 'combined') {
      return { ms: 1000 / frequencies.bpfiHz, label: '1/BPFI' };
    }
    if (faultType === 'outer') {
      return { ms: 1000 / frequencies.bpfoHz, label: '1/BPFO' };
    }
    return { ms: 1000 / frequencies.bsf2Hz, label: '1/(2×BSF)' };
  }, [uploadedFile, faultType, frequencies]);

  return (
    <div
      className="min-h-screen bg-[#090e17] text-slate-100"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragActive) setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={handleDrop}
    >
      {/* Hidden CSV/TXT Upload Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.txt,.dat,text/csv,text/plain"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Fullscreen Drag-and-Drop Overlay */}
      {dragActive && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm">
          <div className="rounded-2xl border-2 border-dashed border-sky-400 bg-slate-900/95 px-12 py-10 text-center shadow-2xl">
            <Upload className="mx-auto h-10 w-10 text-sky-400" />
            <p className="mt-3 text-lg font-semibold text-white">
              松手即刻载入真实工业振动信号（.csv / .txt）
            </p>
            <p className="mt-1 text-xs text-slate-400">
              自动识别单列加速度或双列 (time, accel) 采样率，执行谱峭度选带 + 希尔伯特包络解调
            </p>
          </div>
        </div>
      )}

      {/* Top Precision Instrument Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#0b111d]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-500/40 bg-sky-500/15 text-sky-300 shadow-[0_0_16px_rgba(56,189,248,0.16)]">
              <Headphones className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white whitespace-nowrap">
                  BearingSoundLab · 轴承故障 3D 听诊与振动诊断实验室
                </h1>
                <span className="hidden rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300 sm:inline-block whitespace-nowrap">
                  白盒希尔伯特解调 · 零黑盒断言
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                眼看 3D 滚珠撞击 · 耳听 WebAudio 真实故障听诊声 · 手算核验 BPFI / BPFO / BSF 特征谐波
              </p>
            </div>
          </div>

          {/* Primary Action Bar */}
          <div className="flex flex-wrap items-center gap-2">
            {/* WebAudio Stethoscope Toggle */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleAudio}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                  audioActive
                    ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200 shadow-[0_0_14px_rgba(16,185,129,0.25)]'
                    : 'border-sky-500/50 bg-sky-500/20 text-sky-100 hover:bg-sky-500/30'
                }`}
              >
                {audioActive ? (
                  <>
                    <Volume2 className="h-4 w-4 text-emerald-300" />
                    关闭故障听诊声
                  </>
                ) : (
                  <>
                    <VolumeX className="h-4 w-4 text-sky-300" />
                    开启故障听诊声
                  </>
                )}
              </button>

              {audioActive && (
                <div className="flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2 py-1">
                  <span className="text-[10px] text-slate-400 whitespace-nowrap">音量</span>
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={audioVolume}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setAudioVolume(v);
                      audioRef.current?.setVolume(v);
                    }}
                    aria-label="听诊器音量"
                    className="w-16"
                  />
                </div>
              )}
            </div>

            {/* Upload Real CSV/TXT */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-sky-500/50 hover:text-white whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5 text-sky-400" />
              导入真实 .CSV/.TXT
            </button>

            {/* Export sample CSV */}
            <button
              type="button"
              onClick={handleDownloadSampleCsv}
              className="hidden items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white md:inline-flex whitespace-nowrap"
              title="下载当前波形为标准双列 CSV 样本"
            >
              <Download className="h-3.5 w-3.5 text-slate-400" />
              导出 .CSV
            </button>

            {/* Export 3D-Printable STL Teaching Stand */}
            <button
              type="button"
              onClick={handleExportStl}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 whitespace-nowrap"
            >
              <Box className="h-3.5 w-3.5 text-amber-300" />
              导出 3D 打印教学台架 .STL
            </button>
          </div>
        </div>
      </header>

      {/* Toast / External File Status Banner */}
      <div className="mx-auto max-w-[1600px] px-4 pt-2.5">
        {toastMsg && (
          <div
            role="status"
            aria-live="polite"
            className="mb-2 flex items-center justify-between gap-3 rounded-lg border border-sky-500/40 bg-sky-950/50 px-3.5 py-2 text-xs text-sky-100"
          >
            <span>{toastMsg}</span>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              aria-label="关闭提示"
              className="rounded p-0.5 text-sky-300 hover:bg-sky-900"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {uploadError && (
          <div className="mb-2 flex items-center justify-between gap-3 rounded-lg border border-rose-500/45 bg-rose-950/50 px-3.5 py-2 text-xs text-rose-200">
            <span>文件解析失败：{uploadError}</span>
            <button
              type="button"
              onClick={() => setUploadError(null)}
              className="rounded p-0.5 text-rose-300 hover:bg-rose-900"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {uploadedFile && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-3.5 py-2 text-xs text-emerald-200">
            <div className="flex flex-wrap items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
              <span className="font-semibold">外部实测文件模式：{uploadedFile.fileName}</span>
              <span className="font-mono-num text-emerald-300/90">
                ({uploadedFile.signal.length} 点 · fs = {uploadedFile.sampleRateHz} Hz)
              </span>
              <label className="ml-2 inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                修改采样率 (Hz):
                <input
                  type="number"
                  min={500}
                  max={100000}
                  step={100}
                  value={uploadedFile.sampleRateHz}
                  onChange={(e) => {
                    const nextFs = Math.max(500, Math.min(100000, Number(e.target.value) || 12000));
                    setUploadedFile((prev) =>
                      prev ? { ...prev, sampleRateHz: nextFs, inferredSampleRate: false } : null
                    );
                  }}
                  className="w-20 rounded border border-emerald-500/40 bg-slate-950 px-1.5 py-0.5 font-mono-num text-xs text-white"
                />
              </label>
            </div>
            <button
              type="button"
              onClick={() => setUploadedFile(null)}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-100 hover:bg-emerald-500/25 whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" />
              恢复物理仿真信号
            </button>
          </div>
        )}
      </div>

      {/* Main Workspace */}
      <main className="mx-auto flex max-w-[1600px] flex-col gap-4 px-4 pb-8 pt-1">
        {/* First-Screen Cockpit (optimized for 1440x900) */}
        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
          {/* Left Control Rail (3 cols) */}
          <aside className="flex flex-col gap-3 rounded-xl border border-slate-800/90 bg-[#0d1422] p-3.5 xl:col-span-3">
            {/* 1. Fault Preset Switcher */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                  <Sliders className="h-3.5 w-3.5 text-sky-400" />
                  1. 轴承故障场景一键切换
                </span>
                {uploadedFile && (
                  <span className="text-[10px] text-emerald-400">当前分析外部文件</span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {FAULT_PRESETS.map((preset) => {
                  const selected = faultType === preset.id && !uploadedFile;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setUploadedFile(null);
                        setFaultType(preset.id);
                      }}
                      className={`flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition ${
                        preset.id === 'healthy' ? 'col-span-2' : ''
                      } ${
                        selected
                          ? 'border-sky-400/70 bg-sky-500/15 text-white shadow-sm'
                          : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-600 hover:text-white'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: preset.accent }}
                          />
                          {preset.shortLabel}
                        </span>
                        <span className="text-[10px] font-mono-num text-slate-400 whitespace-nowrap">
                          {preset.tag.split(' ')[0]}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Plain-language physical & acoustic cue box */}
              <div className="mt-2 rounded-lg border border-slate-800/90 bg-slate-950/70 p-2.5 text-[11px] leading-relaxed text-slate-300">
                <div>{activePresetMeta.plainSummary}</div>
                <div className="mt-1 text-amber-300/95">
                  🎧 听诊声特征：{activePresetMeta.acousticCue}
                </div>
              </div>
            </div>

            {/* 2. Standard Bearing Selector */}
            <div>
              <label
                htmlFor="bearing-select"
                className="mb-1 block text-xs font-semibold text-slate-100"
              >
                2. 工业标准轴承几何型号
              </label>
              <select
                id="bearing-select"
                value={bearingId}
                onChange={(e) => {
                  const next = getBearingById(e.target.value);
                  setBearingId(next.id);
                  setRpm(next.defaultRpm);
                }}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-100 outline-none focus:border-sky-400"
              >
                {BEARING_CATALOG.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.series}
                  </option>
                ))}
              </select>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 rounded-md bg-slate-950/60 px-2 py-1 text-[10.5px] font-mono-num text-slate-400">
                <span>Z={bearing.ballCount}球</span>
                <span>Dp={bearing.pitchDiameterMm}mm</span>
                <span>db={bearing.ballDiameterMm}mm</span>
                <span>α={bearing.contactAngleDeg}°</span>
              </div>
            </div>

            {/* 3. Physical Operating Sliders */}
            <div className="space-y-2.5">
              {/* RPM Slider */}
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">主轴转速 (RPM)</span>
                  <span className="font-mono-num font-semibold text-sky-300">
                    {rpm} RPM ({frequencies.shaftHz.toFixed(2)} Hz)
                  </span>
                </div>
                <input
                  type="range"
                  min={300}
                  max={3600}
                  step={1}
                  value={rpm}
                  onChange={(e) => setRpm(Number(e.target.value))}
                  aria-label="主轴转速 RPM"
                  className="mt-1 w-full"
                />
                <div className="mt-1 flex items-center justify-between gap-1">
                  {[
                    { v: 600, label: '600' },
                    { v: 1200, label: '1200' },
                    { v: 1797, label: '1797 CWRU' },
                    { v: 3000, label: '3000' },
                  ].map((presetRpm) => (
                    <button
                      key={presetRpm.v}
                      type="button"
                      onClick={() => setRpm(presetRpm.v)}
                      className={`flex-1 rounded border py-0.5 text-[10px] font-mono-num transition whitespace-nowrap ${
                        rpm === presetRpm.v
                          ? 'border-sky-500/50 bg-sky-500/20 text-sky-200'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {presetRpm.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Severity & SNR Sliders side-by-side */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300">点蚀严重度</span>
                    <span className="font-mono-num text-orange-300">
                      {Math.round(severity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.15}
                    max={1.0}
                    step={0.05}
                    value={severity}
                    onChange={(e) => setSeverity(Number(e.target.value))}
                    aria-label="点蚀严重度"
                    className="mt-1 w-full"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300">工业噪声 SNR</span>
                    <span className="font-mono-num text-sky-300">
                      {snrDb >= 0 ? `+${snrDb}` : snrDb} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-6}
                    max={24}
                    step={1}
                    value={snrDb}
                    onChange={(e) => setSnrDb(Number(e.target.value))}
                    aria-label="工业背景噪声信噪比 SNR"
                    className="mt-1 w-full"
                  />
                </div>
              </div>

              {/* Demodulation Band Selection */}
              <div className="rounded-lg border border-slate-800/90 bg-slate-950/65 p-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-200">
                    希尔伯特解调频带
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (autoBand) {
                        setManualBandLow(dspResult.bandLowHz);
                        setManualBandHigh(dspResult.bandHighHz);
                        setAutoBand(false);
                      } else {
                        setAutoBand(true);
                      }
                    }}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition whitespace-nowrap ${
                      autoBand
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                        : 'bg-slate-800 text-slate-300 border border-slate-700'
                    }`}
                  >
                    {autoBand ? '谱峭度自动锁带' : '手动选带'}
                  </button>
                </div>
                <div className="mt-1 flex items-center justify-between text-[10.5px] font-mono-num text-slate-400">
                  <span>带通: {dspResult.bandLowHz} – {dspResult.bandHighHz} Hz</span>
                  <span>SK 峰: {dspResult.spectralKurtosis.peakFreqHz.toFixed(0)} Hz</span>
                </div>
                {!autoBand && (
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    <input
                      type="range"
                      min={500}
                      max={Math.max(1000, activeSignalBundle.sampleRateHz * 0.42)}
                      step={100}
                      value={manualBandLow}
                      onChange={(e) => {
                        const lo = Number(e.target.value);
                        setManualBandLow(lo);
                        if (manualBandHigh <= lo + 400) {
                          setManualBandHigh(lo + 600);
                        }
                      }}
                      aria-label="带通下限频率"
                    />
                    <input
                      type="range"
                      min={1100}
                      max={Math.max(1600, activeSignalBundle.sampleRateHz * 0.48)}
                      step={100}
                      value={manualBandHigh}
                      onChange={(e) => {
                        const hi = Number(e.target.value);
                        setManualBandHigh(Math.max(manualBandLow + 400, hi));
                      }}
                      aria-label="带通上限频率"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* 4. Theoretical Kinematic Readout Grid */}
            <div className="mt-auto">
              <div className="mb-1.5 text-[11px] font-semibold text-slate-300">
                4. 理论特征频率速查（实时随转速联动）
              </div>
              <div className="grid grid-cols-2 gap-1.5 font-mono-num">
                <div className="rounded-lg border border-orange-500/30 bg-orange-950/20 px-2.5 py-1.5">
                  <div className="flex items-center justify-between text-[10px] text-orange-300">
                    <span>BPFI 内圈</span>
                    <span>{frequencies.bpfiOrder.toFixed(2)}×</span>
                  </div>
                  <div className="text-sm font-bold text-orange-200">
                    {frequencies.bpfiHz.toFixed(1)} Hz
                  </div>
                </div>
                <div className="rounded-lg border border-rose-500/30 bg-rose-950/20 px-2.5 py-1.5">
                  <div className="flex items-center justify-between text-[10px] text-rose-300">
                    <span>BPFO 外圈</span>
                    <span>{frequencies.bpfoOrder.toFixed(2)}×</span>
                  </div>
                  <div className="text-sm font-bold text-rose-200">
                    {frequencies.bpfoHz.toFixed(1)} Hz
                  </div>
                </div>
                <div className="rounded-lg border border-yellow-500/25 bg-yellow-950/15 px-2.5 py-1.5">
                  <div className="flex items-center justify-between text-[10px] text-yellow-300">
                    <span>2×BSF 滚珠</span>
                    <span>{(frequencies.bsfOrder * 2).toFixed(2)}×</span>
                  </div>
                  <div className="text-sm font-bold text-yellow-200">
                    {frequencies.bsf2Hz.toFixed(1)} Hz
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/15 px-2.5 py-1.5">
                  <div className="flex items-center justify-between text-[10px] text-emerald-300">
                    <span>FTF 保持架</span>
                    <span>{frequencies.ftfOrder.toFixed(2)}×</span>
                  </div>
                  <div className="text-sm font-bold text-emerald-200">
                    {frequencies.ftfHz.toFixed(1)} Hz
                  </div>
                </div>
              </div>
            </div>
          </aside>

          {/* Right Main Stage (9 cols): Top 3D + Waveform, Bottom Hilbert Envelope Spectrum */}
          <div className="flex flex-col gap-3.5 xl:col-span-9">
            {/* Top Row: 3D Cutaway Bearing Twin + Time-Domain Waveform */}
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
              <div className="h-[372px] lg:col-span-7">
                <BearingViewport3D
                  bearing={bearing}
                  faultType={faultType}
                  frequencies={frequencies}
                  severity={severity}
                  audioActive={audioActive}
                />
              </div>

              <div className="h-[372px] lg:col-span-5">
                <TimeWaveformChart
                  signal={activeSignalBundle.signal}
                  envelope={dspResult.hilbert.envelope}
                  sampleRateHz={activeSignalBundle.sampleRateHz}
                  metrics={dspResult.timeMetrics}
                  primaryPeriodMs={primaryPeriodInfo?.ms}
                  primaryLabel={primaryPeriodInfo?.label}
                />
              </div>
            </div>

            {/* Bottom Row: Full-Width White-Box Hilbert Envelope / Raw FFT / SK Spectrum */}
            <div className="h-[376px]">
              <EnvelopeSpectrumChart
                envelopeSpectrum={dspResult.hilbert.spectrum}
                rawSpectrum={dspResult.rawSpectrum}
                spectralKurtosis={dspResult.spectralKurtosis}
                frequencies={frequencies}
                evidence={dspResult.evidence}
                bandLowHz={dspResult.bandLowHz}
                bandHighHz={dspResult.bandHighHz}
                autoBand={autoBand}
                onApplyRecommendedBand={() => setAutoBand(true)}
                activeTab={spectrumTab}
                onTabChange={setSpectrumTab}
              />
            </div>
          </div>
        </div>

        {/* Below-the-fold White-Box Evidence Table + Real Benchmark Guide */}
        <EvidenceChainPanel
          bearing={bearing}
          frequencies={frequencies}
          evidence={dspResult.evidence}
        />
      </main>
    </div>
  );
};

export default App;
