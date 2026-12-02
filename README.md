<p align="center"><img src="./docs/assets/cover.jpg" alt="BearingSoundLab Cover" width="100%" /></p>

# BearingSoundLab · 轴承故障 3D 听诊与振动诊断实验室

**把《机械振动》和工业轴承故障诊断，变成打开浏览器就能「眼看 3D 滚珠撞击、耳听 WebAudio 真实听诊声、手算白盒包络谱 BPFI/BPFO」的开源工科实验室。**

> **Live Demo**: [https://3566264817a-cyber.github.io/bearing-sound-lab/](https://3566264817a-cyber.github.io/bearing-sound-lab/)  
> **GitHub Repository**: [https://github.com/3566264817a-cyber/bearing-sound-lab](https://github.com/3566264817a-cyber/bearing-sound-lab)

---

## 为什么做这个项目？（Why BearingSoundLab?）

学过《机械振动》《故障诊断》或者在工厂做过旋转机械点检的朋友都知道，课本上的几个高频难题常常让人一头雾水：

1. **只看公式太抽象**：内圈转、外圈不动、保持架以 `FTF` 慢速公转、滚珠还在以 `BSF` 自转——到底为什么 **BPFI 一定大于 BPFO**？为什么内圈点蚀的包络谱会出现 **`±f_r` 边带**？
2. **为什么原始 FFT 看不出早期轴承故障**？因为点蚀撞击能量很微弱，直接淹没在低频电机转频和宽带工业底噪里；必须先用 **谱峭度 (Spectral Kurtosis)** 锁定高频结构共振频带，再做 **希尔伯特包络解调 (Hilbert Envelope Demodulation)**，才能把隐藏的周期撞击节拍（BPFI / BPFO）精准拉出来！
3. **拒绝“99% AI 确诊”黑盒玄学**：真实工业检修容不得拍脑袋。本实验室坚持 **100% 白盒可复核证据链**——把代入真实几何参数的理论公式竖线（`1× / 2× / 3×`）、包络谱实测锁峰误差 `ΔHz`、局部信噪比与载荷区边带摊开在眼前，让人人都能亲手验证。

---

## 核心功能一览（Key Features）

### 1. 纯 TypeScript 工业级白盒信号处理内核 (`src/dsp/`)
- **标准工业轴承几何库**：内置 **SKF 6205-2RS (CWRU 驱动端)**、**SKF 6206-2Z**、**SKF 6308**、**Rexnord ZA-2115 (NASA IMS，含 15.17° 接触角修正)**、**LDK UER204 (西交大 XJTU-SY)** 真实尺寸，实时推导并展示 **BPFI / BPFO / BSF / 2×BSF / FTF** 理论频率与代入公式；
- **物理调制冲击仿真器**：严格遵循 Randall & Antoni 轴承冲击物理模型，支持 `健康基线` / `内圈点蚀` / `外圈点蚀` / `滚动体点蚀` / `内+外复合故障`，自由调节主轴转速 `300–3600 RPM`、点蚀严重度与工业背景噪声 `SNR (-6 ~ +24 dB)`，真实再现内圈进出 6 点钟承载区的 `±f_r` 周期调幅；
- **全流程白盒解调算法（零外部 DSP 黑盒）**：
  - Radix-2 Cooley-Tukey **FFT / IFFT**；
  - **STFT 谱峭度 (Spectral Kurtosis)** 自动扫描高频结构共振区并推荐最佳解调频带；
  - **零相移带通 + 希尔伯特解析包络谱 (Hilbert Envelope Spectrum)**，理论特征频率锁峰误差 `< 1 Hz`；
  - **时域健康指标**：有效值 RMS、峭度 Kurtosis（对比高斯健康基线 ~3.0）、峰值因子 Crest Factor；
- **直接拖入真实工业振动文件**：支持拖拽或选择单列/双列 `.csv` / `.txt` 真实振动加速度文件（如从 CWRU / NASA IMS / XJTU-SY 导出的实测片段），自动识别采样率并一键跑通白盒包络诊断；也支持导出样本 `.csv` 复现。

### 2. 电影级 Three.js 3D 剖切轴承数字孪生 + WebAudio 实时听诊
- **精密 3D 剖切轴承 (`BearingViewport3D.tsx`)**：基于 `RoomEnvironment + PMREMGenerator` 金属光影，按所选轴承真实比例与滚珠数量 `Z` 建模（外圈 CNC 剖切固定、内圈与轴键随转速旋转、黄铜保持架以真实 `FTF` 公转、滚珠带自转标识环按 `BSF` 自转）；
- **清晰克制的 3D 应力涟漪**：滚道点蚀处以醒目橙红缺口标出，每次滚珠碾过点蚀缺口瞬间触发克制清晰的 3D 应力涟漪环，并在 6 点钟方向标注径向承载区；
- **WebAudio 实时机械听诊器 (`auscultationAudio.ts`)**：点击顶部 **「开启故障听诊声」**，即刻耳听真实转速下的轴承滚滑底噪与对应故障频率的周期共振脆响（内圈点蚀可清晰听出随 `f_r` 起伏的周期脉动！）。

### 3. 一键导出可 3D 打印的微型轴承故障教学台架 (Binary `.stl`)
- 点击 **「导出 3D 打印教学台架 .STL」**，实时根据当前所选轴承型号与故障位置编译闭合流形 **Binary `.stl`** 模型（平底无支撑、约 `76 × 64 mm` 桌面尺寸，带可触摸点蚀缺口与 6 点钟载荷指示块），普通桌面 FDM 打印机 40 分钟即可打出课堂实操教具。

---

## 核心运动学公式（White-Box Formulas）

设主轴转频 $f_r = \text{RPM} / 60$，节径 $D_p$，滚动体直径 $d_b$，滚动体个数 $Z$，接触角 $\alpha$，令无量纲比 $\rho = \frac{d_b}{D_p}\cos\alpha$：

$$\text{FTF} = \frac{1}{2} f_r (1 - \rho), \qquad \text{BPFO} = \frac{Z}{2} f_r (1 - \rho)$$

$$\text{BPFI} = \frac{Z}{2} f_r (1 + \rho), \qquad \text{BSF} = \frac{D_p}{2 d_b} f_r (1 - \rho^2)$$

---

## 本地运行与自动化验证（Local Development）

```bash
# 安装依赖
npm ci

# 启动开发服务器
npm run dev

# 类型检查 + Vitest 白盒 DSP/STL 单元测试 + 生产打包
npm run typecheck && npm test && npm run build
```

---

## 开源协议（License）

本项目采用 [MIT License](./LICENSE) 开源，归属 [3566264817a-cyber](https://github.com/3566264817a-cyber/bearing-sound-lab)。欢迎高校《机械振动》师生、设备状态监测工程师与开源创客自由使用与二次拓展！

## 📸 界面预览

| 3D 剖切轴承 + 内圈点蚀 BPFI 谐波锁峰（±f_r 边带） | 外圈点蚀 BPFO 1×–4× 精准锁定（零跨族串扰） |
| :---: | :---: |
| ![内圈点蚀BPFI](./docs/assets/demo-inner-bpfi.png) | ![外圈点蚀BPFO](./docs/assets/demo-outer-bpfo.png) |

| 谱峭度 SK 自动锁带 + 白盒谐波证据表（零黑盒概率断言） |
| :---: |
| ![谱峭度SK与白盒证据](./docs/assets/demo-spectral-kurtosis.png) |
