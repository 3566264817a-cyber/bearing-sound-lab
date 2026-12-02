export type FaultType = 'healthy' | 'inner' | 'outer' | 'ball' | 'combined';

export interface BearingSpec {
  id: string;
  name: string;
  series: string;
  benchmarkTag: string;
  description: string;
  boreMm: number;
  outerDiameterMm: number;
  widthMm: number;
  pitchDiameterMm: number;
  ballDiameterMm: number;
  ballCount: number;
  contactAngleDeg: number;
  defaultRpm: number;
}

export interface CharacteristicFrequencies {
  shaftHz: number;
  rpm: number;
  ratioRho: number;
  ftfOrder: number;
  bpfoOrder: number;
  bpfiOrder: number;
  bsfOrder: number;
  ftfHz: number;
  bpfoHz: number;
  bpfiHz: number;
  bsfHz: number;
  bsf2Hz: number;
}

export const BEARING_CATALOG: readonly BearingSpec[] = [
  {
    id: '6205',
    name: 'SKF 6205-2RS',
    series: '深沟球轴承 · CWRU 驱动端',
    benchmarkTag: 'CWRU 基准',
    description: '凯斯西储大学 (CWRU) 公开数据集驱动端经典型号，电机常用轻中型轴承。',
    boreMm: 25.0,
    outerDiameterMm: 52.0,
    widthMm: 15.0,
    pitchDiameterMm: 39.04,
    ballDiameterMm: 7.94,
    ballCount: 9,
    contactAngleDeg: 0,
    defaultRpm: 1797,
  },
  {
    id: '6206',
    name: 'SKF 6206-2Z',
    series: '深沟球轴承 · 工业通用电机',
    benchmarkTag: '通用标准',
    description: '中小型工业异步电机与离心泵高频服役型号，滚珠直径 9.525 mm。',
    boreMm: 30.0,
    outerDiameterMm: 62.0,
    widthMm: 16.0,
    pitchDiameterMm: 46.0,
    ballDiameterMm: 9.525,
    ballCount: 9,
    contactAngleDeg: 0,
    defaultRpm: 1500,
  },
  {
    id: '6308',
    name: 'SKF 6308',
    series: '深沟球轴承 · 重载风机/水泵',
    benchmarkTag: '重载工业',
    description: '大滚珠重载结构（8 颗 Ø15.08 mm 滚珠），适用于工业风机与齿轮箱。',
    boreMm: 40.0,
    outerDiameterMm: 90.0,
    widthMm: 23.0,
    pitchDiameterMm: 65.0,
    ballDiameterMm: 15.081,
    ballCount: 8,
    contactAngleDeg: 0,
    defaultRpm: 1480,
  },
  {
    id: 'ZA-2115',
    name: 'Rexnord ZA-2115',
    series: '双列滚子 · NASA IMS 试验台',
    benchmarkTag: 'NASA IMS',
    description: 'NASA IMS 全寿命退化试验台型号，含 15.17° 接触角 cos(α) 几何修正。',
    boreMm: 50.8,
    outerDiameterMm: 100.0,
    widthMm: 28.0,
    pitchDiameterMm: 71.501,
    ballDiameterMm: 8.407,
    ballCount: 16,
    contactAngleDeg: 15.17,
    defaultRpm: 2000,
  },
  {
    id: 'UER204',
    name: 'LDK UER204',
    series: '外球面球轴承 · 西交大 XJTU-SY',
    benchmarkTag: 'XJTU-SY',
    description: '西安交通大学-昇阳加速退化全寿命数据集标准试验轴承。',
    boreMm: 20.0,
    outerDiameterMm: 47.0,
    widthMm: 16.0,
    pitchDiameterMm: 34.55,
    ballDiameterMm: 7.92,
    ballCount: 8,
    contactAngleDeg: 0,
    defaultRpm: 2100,
  },
];

export const FAULT_PRESETS: ReadonlyArray<{
  id: FaultType;
  label: string;
  shortLabel: string;
  tag: string;
  accent: string;
  plainSummary: string;
  acousticCue: string;
}> = [
  {
    id: 'inner',
    label: '内圈点蚀故障',
    shortLabel: '内圈点蚀',
    tag: 'BPFI + ±f_r 边带',
    accent: '#fb923c',
    plainSummary: '点蚀随内圈以轴转频高速旋转，每次转入底部承载区撞击最强，形成 BPFI 及 ±f_r 调制边带。',
    acousticCue: '带周期起伏（“呼隆-哒哒”）的高频脆响',
  },
  {
    id: 'outer',
    label: '外圈点蚀故障',
    shortLabel: '外圈点蚀',
    tag: 'BPFO 稳定谐波',
    accent: '#f43f5e',
    plainSummary: '外圈固定不动，滚珠每扫过底部缺口就发出等幅冲击，包络谱上呈现干脆清晰的 BPFO 1×/2×/3× 谐波。',
    acousticCue: '节拍极匀称的高频清脆金属敲击声',
  },
  {
    id: 'ball',
    label: '滚动体点蚀故障',
    shortLabel: '滚动体点蚀',
    tag: '2×BSF + ±FTF',
    accent: '#facc15',
    plainSummary: '滚珠自转一圈分别撞击内圈与外圈各一次（2×BSF），并随保持架以 FTF 周期进出承载区。',
    acousticCue: '带低频慢拍起伏的不规则清脆微撞声',
  },
  {
    id: 'combined',
    label: '内圈 + 外圈复合故障',
    shortLabel: '复合故障',
    tag: 'BPFI+BPFO 双族',
    accent: '#c084fc',
    plainSummary: '内圈与外圈同时出现疲劳剥落，包络谱上两组特征频率及其倍频交织并存，需逐族比对频率竖线。',
    acousticCue: '双节拍交叠的密集高频金属撞击声',
  },
  {
    id: 'healthy',
    label: '健康运转基线',
    shortLabel: '健康基线',
    tag: '仅转频/宽带底噪',
    accent: '#34d399',
    plainSummary: '滚道光洁无点蚀，时域峭度接近正态基线 (~3.0)，包络谱平坦无显著周期冲击锁峰。',
    acousticCue: '平顺均匀的轴承滚滑与电机运转底噪',
  },
];

export function getBearingById(id: string): BearingSpec {
  return BEARING_CATALOG.find((item) => item.id === id) ?? BEARING_CATALOG[0];
}

/**
 * Compute textbook kinematic rolling-element bearing fault characteristic frequencies:
 *   f_r  = RPM / 60
 *   rho  = (d_b / D_p) * cos(alpha)
 *   FTF  = (1 / 2) * f_r * (1 - rho)
 *   BPFO = (Z / 2) * f_r * (1 - rho)
 *   BPFI = (Z / 2) * f_r * (1 + rho)
 *   BSF  = (D_p / (2 * d_b)) * f_r * (1 - rho^2)
 */
export function computeCharacteristicFrequencies(
  spec: BearingSpec,
  rpm: number
): CharacteristicFrequencies {
  const safeRpm = Number.isFinite(rpm) ? Math.max(60, Math.min(12000, rpm)) : spec.defaultRpm;
  const shaftHz = safeRpm / 60;
  const alphaRad = (spec.contactAngleDeg * Math.PI) / 180;
  const cosAlpha = Math.cos(alphaRad);
  const ratioRho = (spec.ballDiameterMm / spec.pitchDiameterMm) * cosAlpha;

  const ftfOrder = 0.5 * (1 - ratioRho);
  const bpfoOrder = 0.5 * spec.ballCount * (1 - ratioRho);
  const bpfiOrder = 0.5 * spec.ballCount * (1 + ratioRho);
  const bsfOrder = (spec.pitchDiameterMm / (2 * spec.ballDiameterMm)) * (1 - ratioRho * ratioRho);

  const ftfHz = shaftHz * ftfOrder;
  const bpfoHz = shaftHz * bpfoOrder;
  const bpfiHz = shaftHz * bpfiOrder;
  const bsfHz = shaftHz * bsfOrder;

  return {
    shaftHz,
    rpm: safeRpm,
    ratioRho,
    ftfOrder,
    bpfoOrder,
    bpfiOrder,
    bsfOrder,
    ftfHz,
    bpfoHz,
    bpfiHz,
    bsfHz,
    bsf2Hz: 2 * bsfHz,
  };
}
