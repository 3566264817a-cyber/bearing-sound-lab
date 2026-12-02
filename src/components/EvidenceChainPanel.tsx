import React from 'react';
import { BookOpen, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import { BearingSpec, CharacteristicFrequencies } from '../dsp/bearingModels';
import { WhiteBoxDiagnosticReport } from '../dsp/dspEngine';

interface EvidenceChainPanelProps {
  bearing: BearingSpec;
  frequencies: CharacteristicFrequencies;
  evidence: WhiteBoxDiagnosticReport;
}

export const EvidenceChainPanel: React.FC<EvidenceChainPanelProps> = ({
  bearing,
  frequencies,
  evidence,
}) => {
  const cosAlpha = Math.cos((bearing.contactAngleDeg * Math.PI) / 180);

  return (
    <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      {/* Left 8 Columns: White-Box Evidence Table + Substituted Kinematic Formulas */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-800/90 bg-[#0d1422] p-4 xl:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              白盒特征频率对齐证据链（理论公式 vs 包络谱实测峰）
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              逐项核验 1×/2×/3× 谐波误差 ΔHz、局部信噪比与载荷区边带，所有数据均可手动复算，拒绝黑盒概率确诊断言。
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 whitespace-nowrap">
            <CheckCircle2 className="h-3.5 w-3.5" />
            100% 透明物理公式可复现
          </span>
        </div>

        {/* Formula Substitution Strip */}
        <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-800/80 bg-slate-950/75 p-3 text-[11px] font-mono-num sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="text-orange-300 font-semibold">BPFI (内圈特征频率)</div>
            <div className="mt-0.5 text-slate-400">
              = (Z/2)·f_r·(1 + d_b/D_p·cosα)
            </div>
            <div className="mt-0.5 text-slate-200">
              = {frequencies.bpfiOrder.toFixed(3)} × {frequencies.shaftHz.toFixed(2)} ={' '}
              <span className="font-bold text-orange-300">{frequencies.bpfiHz.toFixed(2)} Hz</span>
            </div>
          </div>
          <div>
            <div className="text-rose-300 font-semibold">BPFO (外圈特征频率)</div>
            <div className="mt-0.5 text-slate-400">
              = (Z/2)·f_r·(1 − d_b/D_p·cosα)
            </div>
            <div className="mt-0.5 text-slate-200">
              = {frequencies.bpfoOrder.toFixed(3)} × {frequencies.shaftHz.toFixed(2)} ={' '}
              <span className="font-bold text-rose-300">{frequencies.bpfoHz.toFixed(2)} Hz</span>
            </div>
          </div>
          <div>
            <div className="text-yellow-300 font-semibold">BSF / 2×BSF (滚动体)</div>
            <div className="mt-0.5 text-slate-400">
              = (D_p/2d_b)·f_r·(1 − ρ²), ρ={frequencies.ratioRho.toFixed(3)}
            </div>
            <div className="mt-0.5 text-slate-200">
              BSF {frequencies.bsfHz.toFixed(2)} Hz ·{' '}
              <span className="font-bold text-yellow-300">2× {frequencies.bsf2Hz.toFixed(2)} Hz</span>
            </div>
          </div>
          <div>
            <div className="text-emerald-300 font-semibold">FTF (保持架公转频率)</div>
            <div className="mt-0.5 text-slate-400">
              = (1/2)·f_r·(1 − ρ), cosα={cosAlpha.toFixed(3)}
            </div>
            <div className="mt-0.5 text-slate-200">
              = {frequencies.ftfOrder.toFixed(3)} × {frequencies.shaftHz.toFixed(2)} ={' '}
              <span className="font-bold text-emerald-300">{frequencies.ftfHz.toFixed(2)} Hz</span>
            </div>
          </div>
        </div>

        {/* Evidence Audit Table */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                <th className="py-2 pr-3 font-medium">特征频率族</th>
                <th className="py-2 px-2 font-medium">理论 1×</th>
                <th className="py-2 px-2 font-medium">实测 1×</th>
                <th className="py-2 px-2 font-medium">误差 ΔHz</th>
                <th className="py-2 px-2 font-medium">局部 SNR</th>
                <th className="py-2 px-2 font-medium">对齐阶数</th>
                <th className="py-2 pl-2 font-medium">白盒物理观察（含边带核验）</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {evidence.families.map((fam) => {
                const h1 = fam.harmonics[0];
                const badgeStyle =
                  fam.alignmentLevel === 'strong'
                    ? 'border-orange-500/45 bg-orange-500/15 text-orange-200'
                    : fam.alignmentLevel === 'moderate'
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400';

                return (
                  <tr key={fam.family} className="hover:bg-slate-900/40">
                    <td className="py-2.5 pr-3 font-medium text-slate-100 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: fam.color }}
                        />
                        {fam.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 font-mono-num text-slate-300 whitespace-nowrap">
                      {h1 ? `${h1.theoreticalHz.toFixed(2)} Hz` : '—'}
                    </td>
                    <td className="py-2.5 px-2 font-mono-num text-slate-100 whitespace-nowrap">
                      {h1 ? `${h1.measuredHz.toFixed(2)} Hz` : '—'}
                    </td>
                    <td
                      className={`py-2.5 px-2 font-mono-num whitespace-nowrap ${
                        h1 && Math.abs(h1.deltaHz) < 1.0 ? 'text-emerald-300' : 'text-slate-400'
                      }`}
                    >
                      {h1 ? `${h1.deltaHz >= 0 ? '+' : ''}${h1.deltaHz.toFixed(2)} Hz` : '—'}
                    </td>
                    <td className="py-2.5 px-2 font-mono-num text-sky-300 whitespace-nowrap">
                      {h1 ? `${h1.snrRatio.toFixed(1)}×` : '—'}
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium ${badgeStyle}`}>
                        {fam.matchedHarmonicCount} / {fam.harmonics.length} 阶
                      </span>
                    </td>
                    <td className="py-2.5 pl-2 text-[11px] leading-relaxed text-slate-300">
                      {fam.plainObservation}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Red-team transparent guardrail footer */}
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-[11px] leading-relaxed text-amber-200/90">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <span className="font-semibold text-amber-200">红队防黑盒护栏：</span>
            {evidence.engineeringCaveat}
          </div>
        </div>
      </div>

      {/* Right 4 Columns: Real Industrial Benchmarks (CWRU / NASA IMS / XJTU-SY) */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#0d1422] p-4 xl:col-span-4">
        <div>
          <div className="flex items-center gap-1.5">
            <BookOpen className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              工业公开基准对照与变工况提示
            </h3>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            本实验室支持直接拖入以下三大公开数据集导出的单列/双列 <code className="text-sky-300">.csv/.txt</code> 原始振动加速度数据，实时完成谱峭度选带与希尔伯特包络解调：
          </p>

          <div className="mt-3 space-y-2.5 text-xs">
            <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sky-300">CWRU (凯斯西储大学)</span>
                <span className="font-mono-num text-[10px] text-slate-400">SKF 6205 · 12 kHz</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                0–3 HP 载荷下转速在 <span className="font-mono-num text-slate-100">1797 → 1730 RPM</span> 波动；人工电火花点蚀直径 0.007–0.021 英寸，驱动端典型共振频带位于 <span className="font-mono-num text-sky-200">2500–4200 Hz</span>。
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-amber-300">NASA IMS (辛辛那提大学)</span>
                <span className="font-mono-num text-[10px] text-slate-400">ZA-2115 · 20 kHz</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                恒速 <span className="font-mono-num text-slate-100">2000 RPM</span> 全寿命自然退化实验；早期微裂纹阶段峭度先升后降（剥落扩展后冲击变密），需配合包络谱趋势追踪。
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-emerald-300">XJTU-SY (西安交通大学)</span>
                <span className="font-mono-num text-[10px] text-slate-400">LDK UER204 · 25.6 kHz</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                3 种变转速/变径向力工况（<span className="font-mono-num text-slate-100">2100–2400 RPM</span>，10–12 kN），涵盖保持架断裂、内外圈复合剥落等真实工业失效演化。
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-sky-500/25 bg-sky-950/20 p-2.5 text-[11px] leading-relaxed text-slate-300">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
          <span>
            <strong className="text-sky-200">为什么不直接看原始 FFT？</strong> 早期轴承点蚀冲击能量极微弱，常淹没在 200 Hz 以下的电机转频和宽带噪声里；只有先用<strong className="text-slate-100">谱峭度锁定高频结构共振带</strong>，再经<strong className="text-slate-100">希尔伯特包络解调</strong>，才能把周期撞击节拍（BPFI/BPFO）清晰还原出来！
          </span>
        </div>
      </div>
    </section>
  );
};
