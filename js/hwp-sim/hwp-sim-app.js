/**
 * hwp-sim-app.js
 * 半波片 (HWP) 线偏振光谱测试交互计算与光路演示模块
 */
(function () {
  "use strict";

  let initialized = false;
  let api = null;

  function initHwpSim() {
    if (initialized) return api;
    const root = document.getElementById("hwpSimStage");
    if (!root) return null;
    initialized = true;


      // =========================================================================
      // 1. Application State
      // =========================================================================
      const state = {
        // Acquisition parameters
        N: 73,
        alphaStart: 0,
        alphaEnd: 360,
        opticalFactor: 2, // 2 for HWP, 1 for Polarizer
        intTime: 5.0,
        accum: 1,

        // Interactive playback
        currentIndex: 0,
        isPlaying: false,
        playTimer: null,

        // Mode: 'sim' or 'real'
        mode: 'sim',

        // Simulation parameters
        simTheta0: 35,     // degrees [0, 180]
        simDolp: 75,       // percent [0, 100]
        simDecay: 0,       // percent [0, 40]
        simWalkoff: 0,     // percent [0, 30]

        // Real pasted data array (raw intensities)
        realRawData: [],
        realIsExample: false,

        // Computed series & fits
        points: [],        // [{ n, alpha, theta, plotTheta, intensity, group }]
        fitGroup1: null,
        fitGroup2: null,
        fitGroup3: null,   // 180°~540° middle cross-group (e.g., n=18~54)
        fitAvg: null,
        groupRanges: { g1: '', g2: '', g3: '' },
        decayRatio: 1.0,

        // Plot angle transform settings
        plotAngleMode: 'optical', // 'optical' | 'mechanical' | 'custom'
        plotFactor: 2,
        plotOffset: 0,
        plotDir: 1,               // 1 (CCW) or -1 (CW)
        groupView: 'three',       // 'three' | 'standard' | 'mid360' | 'quad180'
        seriesX: 'n',             // 'n' | 'alpha' | 'plotTheta'
      };

      // =========================================================================
      // 2. DOM Element References
      // =========================================================================
      const els = {
        inputN: document.getElementById('inputN'),
        selectElement: document.getElementById('selectElement'),
        elementHint: document.getElementById('elementHint'),
        inputAlphaStart: document.getElementById('inputAlphaStart'),
        inputAlphaEnd: document.getElementById('inputAlphaEnd'),
        chkLock360: document.getElementById('chkLock360'),
        inputDeltaAlpha: document.getElementById('inputDeltaAlpha'),
        inputDeltaTheta: document.getElementById('inputDeltaTheta'),
        deltaThetaInputHint: document.getElementById('deltaThetaInputHint'),
        inputIntTime: document.getElementById('inputIntTime'),
        inputAccum: document.getElementById('inputAccum'),
        btnResetParams: document.getElementById('btnResetParams'),

        // Calculator outputs
        formulaBadge: document.getElementById('formulaBadge'),
        outSteps: document.getElementById('outSteps'),
        outStepsSub: document.getElementById('outStepsSub'),
        outDeltaAlpha: document.getElementById('outDeltaAlpha'),
        outDeltaAlphaSub: document.getElementById('outDeltaAlphaSub'),
        outDeltaTheta: document.getElementById('outDeltaTheta'),
        outDeltaThetaSub: document.getElementById('outDeltaThetaSub'),
        outTotalTheta: document.getElementById('outTotalTheta'),
        outTotalAlphaSub: document.getElementById('outTotalAlphaSub'),
        outCycles: document.getElementById('outCycles'),
        outCyclesSub: document.getElementById('outCyclesSub'),
        outTime: document.getElementById('outTime'),
        outTimeSub: document.getElementById('outTimeSub'),
        calcSummaryNote: document.getElementById('calcSummaryNote'),

        // SVG & Playback
        badgeGroup: document.getElementById('badgeGroup'),
        pillN: document.getElementById('pillN'),
        pillAlpha: document.getElementById('pillAlpha'),
        pillTheta: document.getElementById('pillTheta'),
        pillIntensity: document.getElementById('pillIntensity'),
        sliderIndex: document.getElementById('sliderIndex'),
        sliderRangeLabel: document.getElementById('sliderRangeLabel'),
        btnPlayPause: document.getElementById('btnPlayPause'),
        iconPlay: document.getElementById('iconPlay'),
        iconPause: document.getElementById('iconPause'),
        playPauseText: document.getElementById('playPauseText'),
        btnStepPrev: document.getElementById('btnStepPrev'),
        btnStepNext: document.getElementById('btnStepNext'),

        // Test angle jump & sequence
        inputJumpN: document.getElementById('inputJumpN'),
        inputJumpAlpha: document.getElementById('inputJumpAlpha'),
        inputJumpTheta: document.getElementById('inputJumpTheta'),
        jumpIntensity: document.getElementById('jumpIntensity'),
        btnToggleAngleSeq: document.getElementById('btnToggleAngleSeq'),
        angleSeqCount: document.getElementById('angleSeqCount'),
        angleSeqWrap: document.getElementById('angleSeqWrap'),
        angleSeqSummary: document.getElementById('angleSeqSummary'),
        angleSeqList: document.getElementById('angleSeqList'),

        // SVG dynamic nodes
        svgSampleVec: document.getElementById('svgSampleVec'),
        svgPhi0Arc: document.getElementById('svgPhi0Arc'),
        svgLabelPhi0: document.getElementById('svgLabelPhi0'),
        svgHwpAxis: document.getElementById('svgHwpAxis'),
        svgAlphaArc: document.getElementById('svgAlphaArc'),
        svgStage2Title: document.getElementById('svgStage2Title'),
        svgLabelAlpha: document.getElementById('svgLabelAlpha'),
        svgStage2Sub: document.getElementById('svgStage2Sub'),
        svgGhostVec: document.getElementById('svgGhostVec'),
        svgOutVec: document.getElementById('svgOutVec'),
        svgStage3Title: document.getElementById('svgStage3Title'),
        svgLabelOutPol: document.getElementById('svgLabelOutPol'),
        svgStage3Sub: document.getElementById('svgStage3Sub'),
        svgStage4Group: document.getElementById('svgStage4Group'),
        svgTransmittedBeam: document.getElementById('svgTransmittedBeam'),
        svgCcdBar: document.getElementById('svgCcdBar'),
        svgCcdText: document.getElementById('svgCcdText'),

        // Canvases & Plot Transform
        polarCanvas: document.getElementById('polarCanvas'),
        seriesCanvas: document.getElementById('seriesCanvas'),
        polarModeTag: document.getElementById('polarModeTag'),
        selectPlotAngleMode: document.getElementById('selectPlotAngleMode'),
        inputPlotFactor: document.getElementById('inputPlotFactor'),
        inputPlotOffset: document.getElementById('inputPlotOffset'),
        selectPlotDir: document.getElementById('selectPlotDir'),
        selectGroupView: document.getElementById('selectGroupView'),
        selectSeriesX: document.getElementById('selectSeriesX'),
        btnResetPlotTransform: document.getElementById('btnResetPlotTransform'),
        btnCopyPlotData: document.getElementById('btnCopyPlotData'),
        plotFormulaBadge: document.getElementById('plotFormulaBadge'),
        plotTransformTrace: document.getElementById('plotTransformTrace'),
        plotTransformHint: document.getElementById('plotTransformHint'),

        // Tabs
        tabBtnSim: document.getElementById('tabBtnSim'),
        tabBtnReal: document.getElementById('tabBtnReal'),
        panelSim: document.getElementById('panelSim'),
        panelReal: document.getElementById('panelReal'),

        // Sim controls
        simTheta0: document.getElementById('simTheta0'),
        simDolp: document.getElementById('simDolp'),
        simDecay: document.getElementById('simDecay'),
        simWalkoff: document.getElementById('simWalkoff'),
        valSimTheta0: document.getElementById('valSimTheta0'),
        valSimDolp: document.getElementById('valSimDolp'),
        valSimDecay: document.getElementById('valSimDecay'),
        valSimWalkoff: document.getElementById('valSimWalkoff'),
        simOutDolp1: document.getElementById('simOutDolp1'),
        simOutDolp2: document.getElementById('simOutDolp2'),
        simOutDolp3: document.getElementById('simOutDolp3'),
        simOutRatio: document.getElementById('simOutRatio'),
        simOutAxis1: document.getElementById('simOutAxis1'),
        simOutAxis3: document.getElementById('simOutAxis3'),

        // Real data controls
        realDataInput: document.getElementById('realDataInput'),
        parsedCountBadge: document.getElementById('parsedCountBadge'),
        btnParseFit: document.getElementById('btnParseFit'),
        btnLoadSample: document.getElementById('btnLoadSample'),
        btnClearReal: document.getElementById('btnClearReal'),
        realParseMsg: document.getElementById('realParseMsg'),
        fitTableBody: document.getElementById('fitTableBody'),
        realDiagBox: document.getElementById('realDiagBox'),
        btnCopyReport: document.getElementById('btnCopyReport'),

        // Toast
        toast: document.getElementById('toast'),
        toastText: document.getElementById('toastText'),
      };

      // =========================================================================
      // 3. Utility & Mathematical Functions
      // =========================================================================
      const DEG2RAD = Math.PI / 180;
      const RAD2DEG = 180 / Math.PI;

      function showToast(message) {
        els.toastText.textContent = message;
        els.toast.classList.remove('translate-y-16', 'opacity-0');
        els.toast.classList.add('translate-y-0', 'opacity-100');
        clearTimeout(showToast._t);
        showToast._t = setTimeout(() => {
          els.toast.classList.add('translate-y-16', 'opacity-0');
          els.toast.classList.remove('translate-y-0', 'opacity-100');
        }, 2400);
      }

      function formatDuration(totalSeconds) {
        const s = Math.max(0, Math.round(totalSeconds));
        const hrs = Math.floor(s / 3600);
        const mins = Math.floor((s % 3600) / 60);
        const secs = s % 60;
        if (hrs > 0) {
          return `${hrs}时${String(mins).padStart(2, '0')}分${String(secs).padStart(2, '0')}秒`;
        }
        if (mins > 0) {
          return `${mins}分${String(secs).padStart(2, '0')}秒`;
        }
        return `${secs}秒`;
      }

      /**
       * Exact Linear Least-Squares Fit for Malus's Law:
       *   I(theta) = I_min + (I_max - I_min) * cos^2(theta - theta0)
       *            = A + B * cos(2*theta) + C * sin(2*theta)
       * Solves the 3x3 normal equation (X^T X) [A, B, C]^T = X^T y.
       */
      function fitMalusLaw(dataPoints) {
        if (!dataPoints || dataPoints.length < 3) return null;
        const phy = window.PolarizationPhysics;
        if (!phy?.fitHarmonic2Theta) return null;
        const mapped = dataPoints.map(p => ({ angle: p.theta, intensity: p.intensity }));
        const res = phy.fitHarmonic2Theta(mapped);
        if (!res) return null;
        const mean = mapped.reduce((acc, p) => acc + p.intensity, 0) / mapped.length;
        return {
          A: res.c0,
          B: res.c1,
          C: res.c2,
          R: res.R,
          Imax: res.Imax,
          Imin: res.Imin,
          dolp: res.dolp,
          theta0: res.theta0,
          r2: Math.max(0, res.r2),
          mean
        };
      }

      /**
       * Generate SVG arc path from angle 0° (right) counter-clockwise by deg degrees
       */
      function describeAngleArc(radius, deg) {
        const clamped = deg % 360;
        if (Math.abs(clamped) < 0.5) return '';
        const rad = clamped * DEG2RAD;
        // SVG y-axis is downward, so counter-clockwise angle is -rad
        const endX = radius * Math.cos(-rad);
        const endY = radius * Math.sin(-rad);
        const largeArc = Math.abs(clamped) > 180 ? 1 : 0;
        const sweep = clamped >= 0 ? 0 : 1; // 0 = CCW in SVG coords
        return `M ${radius} 0 A ${radius} ${radius} 0 ${largeArc} ${sweep} ${endX.toFixed(2)} ${endY.toFixed(2)}`;
      }

      // =========================================================================
      // 4. Core Calculation & Data Generation
      // =========================================================================
      function getEffectivePlotFactor() {
        if (state.plotAngleMode === 'optical') return state.opticalFactor;
        if (state.plotAngleMode === 'mechanical') return 1;
        return isNaN(state.plotFactor) ? state.opticalFactor : state.plotFactor;
      }

      function computePlotTheta(alpha) {
        const k = getEffectivePlotFactor();
        return state.plotDir * (k * alpha) + state.plotOffset;
      }

      function refreshPlotTransformState() {
        const mode = els.selectPlotAngleMode.value;
        state.plotAngleMode = mode;
        if (mode === 'custom') {
          els.inputPlotFactor.disabled = false;
          els.inputPlotFactor.classList.remove('bg-slate-100', 'text-slate-500');
          els.inputPlotFactor.classList.add('bg-white', 'text-slate-900');
          const v = parseFloat(els.inputPlotFactor.value);
          state.plotFactor = isNaN(v) ? state.opticalFactor : v;
        } else {
          els.inputPlotFactor.disabled = true;
          els.inputPlotFactor.classList.add('bg-slate-100', 'text-slate-500');
          els.inputPlotFactor.classList.remove('bg-white', 'text-slate-900');
          const autoK = mode === 'optical' ? state.opticalFactor : 1;
          state.plotFactor = autoK;
          els.inputPlotFactor.value = autoK;
        }
        const off = parseFloat(els.inputPlotOffset.value);
        state.plotOffset = isNaN(off) ? 0 : off;
        state.plotDir = parseInt(els.selectPlotDir.value, 10) || 1;
        state.groupView = els.selectGroupView.value || 'standard';
        state.seriesX = els.selectSeriesX.value || 'n';

        // Recompute plotTheta for existing points
        for (let i = 0; i < state.points.length; i++) {
          state.points[i].plotTheta = computePlotTheta(state.points[i].alpha);
        }

        const k = getEffectivePlotFactor();
        const dirSign = state.plotDir >= 0 ? '+' : '-';
        const offSign = state.plotOffset >= 0 ? `+ ${state.plotOffset}°` : `- ${Math.abs(state.plotOffset)}°`;
        els.plotFormulaBadge.textContent = `θ_plot(n) = ${dirSign}(${k} × α(n)) ${offSign}`;

        if (mode === 'mechanical' && state.opticalFactor === 2) {
          els.plotTransformHint.textContent = '⚠ 当前按机械角 1×α 绘图：半波片物理偏振转 2α，未乘 2 会导致极坐标出现 4 个花瓣！';
          els.plotTransformHint.className = 'text-[11px] text-orange-600 font-medium';
        } else if (state.groupView === 'mid360') {
          els.plotTransformHint.textContent = '当前高亮中间交叉组 (180°~540°，如73点中的 n=18~54)，跨度同样为完整 360° 周期。';
          els.plotTransformHint.className = 'text-[11px] text-emerald-700 font-medium';
        } else if (state.groupView === 'quad180') {
          els.plotTransformHint.textContent = '当前显示 180° 四段虚线 (180° / 360° / 540°)：线偏振 cos² 强度每 180° 即重复一个峰值周期。';
          els.plotTransformHint.className = 'text-[11px] text-indigo-700 font-medium';
        } else {
          els.plotTransformHint.textContent = '提示：切换“机械旋转角 (1×α)”可直观看到未乘2倍角时极坐标变成4瓣的现象';
          els.plotTransformHint.className = 'text-[11px] text-slate-500';
        }
      }

      const coveragePeriod = document.getElementById('hwpEquivalentPeriod');
      const coverageSummary = document.getElementById('hwpCoverageSummary');
      let plannedSequence;

      function updateCoverage() {
        if (!plannedSequence) return;
        const period = Number(coveragePeriod.value);
        const { equivalentAngles, minRepeat, maxRepeat, closureErrorDeg } =
          PolarizationPhysics.summarizeAngleCoverage(plannedSequence, period);
        const first = plannedSequence.points[0];
        const last = plannedSequence.points.at(-1);
        const degrees = value => Number(value.toFixed(4)) + '°';
        const repeats = minRepeat === maxRepeat ? String(minRepeat) : minRepeat + '–' + maxRepeat;
        coverageSummary.textContent = [
          '机械角 ' + degrees(first.mechAngle) + ' → ' + degrees(last.mechAngle),
          '光学角 ' + degrees(first.opticalAngle) + ' → ' + degrees(last.opticalAngle),
          plannedSequence.points.length + ' 位点 · ' + equivalentAngles + ' 个等效角（' + period + '° 周期）',
          '每个等效角采样 ' + repeats + ' 次 · 闭合误差 ' + degrees(closureErrorDeg)
        ].join('\n');
      }

      function recalculateAll(source) {
        // Handle 360° termination lock
        const lock360 = els.chkLock360 && els.chkLock360.checked;
        if (lock360) {
          els.inputAlphaEnd.value = 360;
          els.inputAlphaEnd.disabled = true;
          els.inputAlphaEnd.classList.add('bg-slate-100', 'text-slate-500');
          els.inputAlphaEnd.classList.remove('bg-slate-50');
        } else {
          els.inputAlphaEnd.disabled = false;
          els.inputAlphaEnd.classList.remove('bg-slate-100', 'text-slate-500');
          els.inputAlphaEnd.classList.add('bg-slate-50');
        }

        const fields = [els.inputAlphaStart,els.inputAlphaEnd,els.inputIntTime,els.inputAccum,els.inputN];
        const valid = fields.map(input => {
          const v = input.valueAsNumber;
          const ok = Number.isFinite(v) && (!input.min || v >= Number(input.min)) &&
            (!input.max || v <= Number(input.max)) &&
            (![els.inputN,els.inputAccum].includes(input) || Number.isInteger(v));
          input.setAttribute('aria-invalid',String(!ok));
          return ok;
        });
        const bad = valid.indexOf(false);
        for (const id of ['btnCopyHwpCoverage','btnCopyReport','btnCopyPlotData','btnHwpSendToSingle','btnPlayPause'])
          document.getElementById(id).disabled = bad >= 0;
        if (bad >= 0) {
          stopPlayback();
          plannedSequence = null;
          coverageSummary.textContent = ['起始角','终止角','积分时间','累积次数','采样点数'][bad] +
            '无效，允许范围 ' + fields[bad].min + '–' + fields[bad].max + '，图表保留上次结果。';
          return;
        }
        const alphaStart = els.inputAlphaStart.valueAsNumber;
        const validAlphaEnd = els.inputAlphaEnd.valueAsNumber;
        const factor = Number(els.selectElement.value);
        const intTime = els.inputIntTime.valueAsNumber;
        const accum = els.inputAccum.valueAsNumber;
        const totalAlpha = validAlphaEnd - alphaStart;
        let N = els.inputN.valueAsNumber;

        // Bidirectional linkage from step angle inputs
        if (source === 'deltaAlpha') {
          const da = parseFloat(els.inputDeltaAlpha.value);
          if (!isNaN(da) && Math.abs(da) >= 0.05 && Math.abs(totalAlpha) > 0) {
            N = Math.max(3, Math.min(721, Math.round(Math.abs(totalAlpha) / Math.abs(da)) + 1));
            els.inputN.value = N;
          }
        } else if (source === 'deltaTheta') {
          const dt = parseFloat(els.inputDeltaTheta.value);
          if (!isNaN(dt) && Math.abs(dt) >= 0.05 && Math.abs(totalAlpha) > 0) {
            const da = Math.abs(dt) / factor;
            N = Math.max(3, Math.min(721, Math.round(Math.abs(totalAlpha) / da) + 1));
            els.inputN.value = N;
          }
        }

        state.N = N;
        state.alphaStart = alphaStart;
        state.alphaEnd = validAlphaEnd;
        state.opticalFactor = factor;
        state.intTime = intTime;
        state.accum = accum;

        const steps = N - 1;
        const deltaAlpha = totalAlpha / steps;
        const deltaTheta = deltaAlpha * factor;
        const totalTheta = totalAlpha * factor;
        const cycles = Math.abs(totalTheta) / 360;
        const totalSec = N * intTime * accum;
        plannedSequence = PolarizationPhysics.generateAngleSequence(alphaStart, validAlphaEnd, N, factor);
        updateCoverage();

        // Sync linked step angle inputs (avoid overwriting active typing field)
        if (source !== 'deltaAlpha') {
          els.inputDeltaAlpha.value = Number(deltaAlpha.toFixed(3));
        }
        if (source !== 'deltaTheta') {
          els.inputDeltaTheta.value = Number(deltaTheta.toFixed(3));
        }
        els.deltaThetaInputHint.textContent = factor === 2
          ? '半波片 Δθ = 2·Δα'
          : '偏振片 Δθ = Δα';

        // Update calculator UI
        els.outSteps.textContent = steps;
        els.outStepsSub.textContent = `序号 n = 0 ~ ${steps}`;
        els.outDeltaAlpha.textContent = `${deltaAlpha.toFixed(2)}°`;
        els.outDeltaAlphaSub.textContent = `${totalAlpha.toFixed(0)}° ÷ ${steps}`;
        els.outDeltaTheta.textContent = `${deltaTheta.toFixed(2)}°`;
        els.outDeltaThetaSub.textContent = factor === 2
          ? `2 × ${deltaAlpha.toFixed(2)}° (2倍角效应)`
          : `1 × ${deltaAlpha.toFixed(2)}° (无倍角)`;
        els.outTotalTheta.textContent = `${totalTheta.toFixed(0)}°`;
        els.outTotalAlphaSub.textContent = `机械扫角 ${totalAlpha.toFixed(0)}°`;
        els.outCycles.textContent = cycles.toFixed(2);
        const expectedPeaks = Math.round(cycles * 2);
        els.outCyclesSub.textContent = `约出现 ${expectedPeaks} 个极大值峰`;
        els.outTime.textContent = formatDuration(totalSec);
        els.outTimeSub.textContent = `${N} × ${intTime}s × ${accum} = ${totalSec.toFixed(0)}s`;

        els.elementHint.textContent = factor === 2
          ? '快轴转 α → 偏振转 2α'
          : '偏振片转 α → 检偏轴转 α';
        els.formulaBadge.textContent = factor === 2
          ? 'θ(n) = 2 · (α₀ + n · Δα)'
          : 'θ(n) = α₀ + n · Δα';

        // Summary text
        if (factor === 2 && Math.abs(totalTheta - 720) < 0.5) {
          const halfIdx = Math.round(steps / 2);
          els.calcSummaryNote.innerHTML = `<strong>当前为双周期标准配置 (${lock360 ? '360°自动终止' : '自定义'})：</strong>机械扫满一圈 (${alphaStart}°→${validAlphaEnd}°)，因半波片 2 倍角效应，光学偏振共旋转 <strong>720°</strong>（即 <strong>2 个完整 360° 周期</strong>）。每步机械步进 <strong>${deltaAlpha.toFixed(2)}°</strong>（光学步进 <strong>${deltaTheta.toFixed(2)}°</strong>），拆分为 <strong>第 1 组 (n=0~${halfIdx})</strong> 与 <strong>第 2 组 (n=${halfIdx}~${steps})</strong> 对比，可同时排查光漂白与光路偏心误差。`;
        } else if (factor === 2 && Math.abs(totalTheta - 360) < 0.5) {
          els.calcSummaryNote.innerHTML = `<strong>当前为单周期精细配置：</strong>半波片机械扫描 ${totalAlpha}° 恰好对应光学偏振旋转 <strong>360°</strong>（1 个完整周期，出现 2 个极大值峰），每步光学间隔 <strong>${deltaTheta.toFixed(2)}°</strong>，首尾两点 (n=0 与 n=${steps}) 偏振态等价，可用于检验漂移。`;
        } else {
          els.calcSummaryNote.innerHTML = `<strong>自定义扫描配置：</strong>共采集 <strong>${N}</strong> 条光谱（${steps} 个步长），机械步进 <strong>${deltaAlpha.toFixed(2)}°</strong>，实际光学偏振步进 <strong>${deltaTheta.toFixed(2)}°</strong>，总光学偏振扫角 <strong>${totalTheta.toFixed(1)}°</strong>（${cycles.toFixed(2)} 个 360° 周期）。`;
        }

        // Clamp slider index
        if (state.currentIndex > steps) state.currentIndex = steps;
        els.sliderIndex.max = steps;
        els.sliderIndex.value = state.currentIndex;

        // Sync plot transform state before generating points
        refreshPlotTransformState();

        // Build data points depending on mode
        const points = [];
        const hasReal = state.mode === 'real' && state.realRawData.length >= 3;

        if (hasReal) {
          const count = state.realRawData.length;
          const realSteps = count - 1;
          // Use current deltaTheta for mapping pasted data if count matches N, otherwise infer from totalTheta
          const sequence = count === N ? plannedSequence.points :
            PolarizationPhysics.generateAngleSequence(alphaStart, validAlphaEnd, count, factor).points;

          for (let n = 0; n < count; n++) {
            const { mechAngle: alpha, opticalAngle: theta } = sequence[n];
            const relTheta = Math.abs(theta - alphaStart * factor);
            const group = relTheta <= 360.0001 ? 1 : 2;
            points.push({
              n,
              alpha,
              theta,
              plotTheta: computePlotTheta(alpha),
              intensity: state.realRawData[n],
              group,
            });
          }
          els.sliderIndex.max = realSteps;
          if (state.currentIndex > realSteps) {
            state.currentIndex = realSteps;
            els.sliderIndex.value = realSteps;
          }
        } else {
          // Physics simulation mode
          const dolpFrac = state.simDolp / 100;
          const Imax0 = 1.0;
          const Imin0 = Imax0 * (1 - dolpFrac) / (1 + dolpFrac);
          const theta0 = state.simTheta0;
          const decayFrac = state.simDecay / 100;
          const walkoffFrac = state.simWalkoff / 100;

          for (const { index: n, mechAngle: alpha, opticalAngle: theta } of plannedSequence.points) {
            const relTheta = Math.abs(theta - alphaStart * factor);
            const group = relTheta <= 360.0001 ? 1 : 2;

            // Ideal Malus's law
            const cosTerm = Math.cos((theta - theta0) * DEG2RAD);
            let intensity = Imin0 + (Imax0 - Imin0) * cosTerm * cosTerm;

            // Apply linear time decay / photobleaching
            const tFrac = steps > 0 ? n / steps : 0;
            intensity *= (1 - decayFrac * tFrac);

            // Apply mechanical beam walk-off (1x mechanical period modulation)
            if (walkoffFrac > 0) {
              intensity *= (1 + walkoffFrac * 0.5 * Math.cos((alpha - 45) * DEG2RAD));
            }

            points.push({
              n,
              alpha,
              theta,
              plotTheta: computePlotTheta(alpha),
              intensity: Math.max(0, intensity),
              group,
            });
          }
        }

        state.points = points;

        // Split into Group 1 (0~360°), Group 2 (360°~720°), and Group 3 (middle cross-group 180°~540°, e.g. n=18~54)
        const theta0Ref = points.length > 0 ? points[0].theta : 0;
        const g1 = points.filter(p => Math.abs(p.theta - theta0Ref) <= 360.01);
        const g2 = points.filter(p => Math.abs(p.theta - theta0Ref) >= 359.99 && Math.abs(p.theta - theta0Ref) <= 720.01);
        const g3 = points.filter(p => Math.abs(p.theta - theta0Ref) >= 179.99 && Math.abs(p.theta - theta0Ref) <= 540.01);

        state.groupRanges = {
          g1: g1.length ? `n=${g1[0].n}~${g1[g1.length - 1].n}` : '',
          g2: g2.length ? `n=${g2[0].n}~${g2[g2.length - 1].n}` : '',
          g3: g3.length ? `n=${g3[0].n}~${g3[g3.length - 1].n}` : '',
        };

        state.fitGroup1 = fitMalusLaw(g1);
        state.fitGroup2 = g2.length >= 4 ? fitMalusLaw(g2) : null;
        state.fitGroup3 = (g2.length >= 4 && g3.length >= 4) ? fitMalusLaw(g3) : null;

        // Averaged fit if both groups exist with matching structure
        if (state.fitGroup1 && state.fitGroup2 && g1.length >= 4 && g2.length >= 4) {
          const avgPts = [];
          const len = Math.min(g1.length, g2.length);
          for (let i = 0; i < len; i++) {
            avgPts.push({
              theta: g1[i].theta,
              intensity: 0.5 * (g1[i].intensity + g2[i].intensity),
            });
          }
          state.fitAvg = fitMalusLaw(avgPts);
          state.decayRatio = state.fitGroup1.mean > 1e-9
            ? state.fitGroup2.mean / state.fitGroup1.mean
            : 1.0;
        } else {
          state.fitAvg = null;
          state.decayRatio = 1.0;
        }

        // Update simulation readout cards
        updateSimReadouts();
        if (state.mode === 'real') {
          updateRealFitTable();
        }

        // Render SVG, Angle Sequence, and Charts
        renderAngleSequence();
        updateOpticalSvg();
        drawPolarChart();
        drawSeriesChart();
      }

      function renderAngleSequence() {
        const pts = state.points;
        els.angleSeqCount.textContent = pts.length;
        if (!pts.length) {
          els.angleSeqList.innerHTML = '';
          els.angleSeqSummary.textContent = '';
          return;
        }
        const first = pts[0];
        const last = pts[pts.length - 1];
        els.angleSeqSummary.textContent = `α: ${first.alpha.toFixed(1)}°→${last.alpha.toFixed(1)}° | θ: ${first.theta.toFixed(1)}°→${last.theta.toFixed(1)}°`;

        if (els.angleSeqWrap.classList.contains('hidden')) return;

        const html = pts.map(p => {
          const isActive = p.n === state.currentIndex;
          const baseCls = p.group === 1
            ? 'border-blue-200 bg-blue-50/70 text-blue-800 hover:bg-blue-100'
            : 'border-orange-200 bg-orange-50/70 text-orange-800 hover:bg-orange-100';
          const activeCls = p.group === 1
            ? 'ring-2 ring-blue-500 bg-blue-600 text-white border-blue-600 font-semibold'
            : 'ring-2 ring-orange-500 bg-orange-600 text-white border-orange-600 font-semibold';
          return `<button type="button" data-seq-idx="${p.n}" class="angle-seq-chip px-2 py-0.5 rounded-md border text-[11px] font-mono transition ${isActive ? activeCls : baseCls}">#${p.n} · α=${p.alpha.toFixed(1)}° · θ=${p.theta.toFixed(1)}°</button>`;
        }).join('');
        els.angleSeqList.innerHTML = html;
      }

      // =========================================================================
      // 5. Update Interactive SVG Schematic
      // =========================================================================
      function updateOpticalSvg(skipJumpField) {
        const pts = state.points;
        if (!pts.length) return;

        const idx = Math.min(state.currentIndex, pts.length - 1);
        const pt = pts[idx];
        const maxI = Math.max(...pts.map(p => p.intensity), 1e-6);
        const normI = Math.max(0, Math.min(1, pt.intensity / maxI));

        // Principal axis to show in SVG
        const phi0 = (state.mode === 'real' && state.fitGroup1)
          ? state.fitGroup1.theta0
          : state.simTheta0;

        // Update telemetry pills
        els.pillN.textContent = pt.n;
        els.pillAlpha.textContent = `${pt.alpha.toFixed(1)}°`;
        els.pillTheta.textContent = `${pt.theta.toFixed(1)}°`;
        const iText = pt.intensity >= 100 ? pt.intensity.toFixed(1) : pt.intensity.toFixed(3);
        els.pillIntensity.textContent = iText;

        // Sync test angle jump inputs
        els.inputJumpN.max = pts.length - 1;
        if (skipJumpField !== 'n') els.inputJumpN.value = pt.n;
        if (skipJumpField !== 'alpha') els.inputJumpAlpha.value = Number(pt.alpha.toFixed(2));
        if (skipJumpField !== 'theta') els.inputJumpTheta.value = Number(pt.theta.toFixed(2));
        els.jumpIntensity.textContent = iText;

        // Highlight active chip in angle sequence if open
        if (!els.angleSeqWrap.classList.contains('hidden')) {
          els.angleSeqList.querySelectorAll('.angle-seq-chip').forEach(btn => {
            const n = parseInt(btn.dataset.seqIdx, 10);
            const p = pts[n];
            if (!p) return;
            const isActive = n === idx;
            if (p.group === 1) {
              btn.className = `angle-seq-chip px-2 py-0.5 rounded-md border text-[11px] font-mono transition ${isActive ? 'ring-2 ring-blue-500 bg-blue-600 text-white border-blue-600 font-semibold' : 'border-blue-200 bg-blue-50/70 text-blue-800 hover:bg-blue-100'}`;
            } else {
              btn.className = `angle-seq-chip px-2 py-0.5 rounded-md border text-[11px] font-mono transition ${isActive ? 'ring-2 ring-orange-500 bg-orange-600 text-white border-orange-600 font-semibold' : 'border-orange-200 bg-orange-50/70 text-orange-800 hover:bg-orange-100'}`;
            }
          });
        }

        const lastPt = pts[pts.length - 1];
        els.sliderRangeLabel.textContent = `${pt.n} / ${lastPt.n} (${pts[0].theta.toFixed(0)}° → ${lastPt.theta.toFixed(0)}°)`;

        // Update Plot Transform Trace
        const wrappedPlot = ((pt.plotTheta % 360) + 360) % 360;
        els.plotTransformTrace.textContent = `当前点 #${pt.n}: 机械 α=${pt.alpha.toFixed(1)}° → 物理 θ=${pt.theta.toFixed(1)}° → 绘图角 θ_plot=${pt.plotTheta.toFixed(1)}° (极坐标 ${wrappedPlot.toFixed(1)}°, I=${iText})`;

        // Group badge styling
        if (pt.group === 1) {
          els.badgeGroup.textContent = '第 1 组 (0°~360°)';
          els.badgeGroup.className = 'px-2.5 py-1 rounded-full font-sans font-semibold bg-blue-100 text-blue-700 border border-blue-200';
        } else {
          els.badgeGroup.textContent = '第 2 组 (360°~720°)';
          els.badgeGroup.className = 'px-2.5 py-1 rounded-full font-sans font-semibold bg-orange-100 text-orange-700 border border-orange-200';
        }

        // Stage 1: Sample Emission (rotate CCW by phi0 -> SVG rotate(-phi0))
        els.svgSampleVec.setAttribute('transform', `rotate(${-phi0.toFixed(2)})`);
        els.svgPhi0Arc.setAttribute('d', describeAngleArc(22, phi0));
        els.svgLabelPhi0.textContent = `偏振主轴 φ₀ = ${phi0.toFixed(1)}°`;

        // Stage 2: Rotating HWP or Polarizer
        els.svgHwpAxis.setAttribute('transform', `rotate(${-pt.alpha.toFixed(2)})`);
        els.svgAlphaArc.setAttribute('d', describeAngleArc(22, pt.alpha % 360));
        els.svgLabelAlpha.textContent = `机械角 α = ${pt.alpha.toFixed(1)}°`;

        const steps = Math.max(1, state.N - 1);
        const deltaAlpha = (state.alphaEnd - state.alphaStart) / steps;

        if (state.opticalFactor === 2) {
          els.svgStage2Title.textContent = '2. 旋转半波片 (HWP)';
          els.svgStage2Sub.textContent = `电机步进 Δα = ${deltaAlpha.toFixed(2)}°`;
          els.svgStage3Title.textContent = '3. 出射偏振态 (2倍角)';
          els.svgStage3Sub.textContent = '机械转 1° → 偏振转 2°';
          els.svgStage4Group.setAttribute('opacity', '1');

          // After HWP at angle alpha, polarization at phi0 is reflected to (2*alpha - phi0)
          const outAngle = 2 * pt.alpha - phi0;
          els.svgGhostVec.setAttribute('transform', `rotate(${-phi0.toFixed(2)})`);
          els.svgOutVec.setAttribute('transform', `rotate(${-outAngle.toFixed(2)})`);
          els.svgLabelOutPol.textContent = `光学角 θ = 2α = ${pt.theta.toFixed(1)}°`;
        } else {
          els.svgStage2Title.textContent = '2. 旋转线偏振片';
          els.svgStage2Sub.textContent = `电机步进 Δα = ${deltaAlpha.toFixed(2)}°`;
          els.svgStage3Title.textContent = '3. 透射偏振态 (1倍角)';
          els.svgStage3Sub.textContent = '偏振方向随偏振片旋转';
          els.svgStage4Group.setAttribute('opacity', '0.35');

          els.svgGhostVec.setAttribute('transform', `rotate(${-phi0.toFixed(2)})`);
          els.svgOutVec.setAttribute('transform', `rotate(${-pt.alpha.toFixed(2)})`);
          els.svgLabelOutPol.textContent = `光学角 θ = α = ${pt.theta.toFixed(1)}°`;
        }

        // Stage 5: Transmitted beam opacity & CCD bar
        const beamOpacity = 0.08 + 0.55 * normI;
        els.svgTransmittedBeam.setAttribute('fill-opacity', beamOpacity.toFixed(2));
        const barWidth = Math.max(3, 44 * normI);
        els.svgCcdBar.setAttribute('width', barWidth.toFixed(1));
        els.svgCcdText.textContent = pt.intensity >= 100
          ? `I = ${pt.intensity.toFixed(0)}`
          : `I = ${pt.intensity.toFixed(2)}`;
      }

      // =========================================================================
      // 6. High-DPI Canvas Helpers & Charts
      // =========================================================================
      function setupCanvas(canvas) {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(100, Math.floor(rect.width));
        const h = Math.max(100, Math.floor(rect.height));
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { ctx, w, h };
      }

      /**
       * Chart A: Polar Plot
       */
      function drawPolarChart() {
        const { ctx, w, h } = setupCanvas(els.polarCanvas);
        const isDark = document.body.dataset.theme === 'dark';
        ctx.clearRect(0, 0, w, h);
        if (isDark) {
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(0, 0, w, h);
        }

        const cx = w / 2;
        const cy = h / 2;
        const radius = Math.min(w, h) / 2 - 34;

        const pts = state.points;
        const maxVal = pts.length > 0
          ? Math.max(...pts.map(p => p.intensity), state.fitGroup1 ? state.fitGroup1.Imax : 0, 1e-6) * 1.08
          : 1.0;

        // 1. Concentric grid circles
        const rings = 4;
        ctx.strokeStyle = isDark ? '#334155' : '#E2E8F0';
        ctx.lineWidth = 1;
        for (let r = 1; r <= rings; r++) {
          ctx.beginPath();
          ctx.setLineDash(r === rings ? [] : [3, 3]);
          ctx.arc(cx, cy, (radius * r) / rings, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // 2. Radial angle spokes & labels (every 30°)
        ctx.font = '11px "JetBrains Mono", monospace';
        ctx.fillStyle = isDark ? '#94A3B8' : '#64748B';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        for (let deg = 0; deg < 360; deg += 30) {
          const rad = deg * DEG2RAD;
          const x2 = cx + radius * Math.cos(-rad);
          const y2 = cy + radius * Math.sin(-rad);
          ctx.beginPath();
          ctx.strokeStyle = (deg % 90 === 0) ? (isDark ? '#475569' : '#CBD5E1') : (isDark ? '#1E293B' : '#F1F5F9');
          ctx.moveTo(cx, cy);
          ctx.lineTo(x2, y2);
          ctx.stroke();

          const lx = cx + (radius + 17) * Math.cos(-rad);
          const ly = cy + (radius + 17) * Math.sin(-rad);
          ctx.fillText(`${deg}°`, lx, ly);
        }

        // 3. Principal polarization axis line (transformed to plotTheta)
        if (state.fitGroup1 && getEffectivePlotFactor() === state.opticalFactor) {
          const alpha0 = state.fitGroup1.theta0 / state.opticalFactor;
          const t0Plot = computePlotTheta(alpha0);
          const rad0 = t0Plot * DEG2RAD;
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = '#059669';
          ctx.lineWidth = 1.5;
          ctx.moveTo(cx - radius * Math.cos(-rad0), cy - radius * Math.sin(-rad0));
          ctx.lineTo(cx + radius * Math.cos(-rad0), cy + radius * Math.sin(-rad0));
          ctx.stroke();
          ctx.restore();
        }

        // 4. Fitted Malus's Law curves (mapped via computePlotTheta)
        function drawFitCurve(fit, color, dashed) {
          if (!fit) return;
          ctx.save();
          ctx.beginPath();
          ctx.strokeStyle = color;
          ctx.lineWidth = dashed ? 1.8 : 2.2;
          if (dashed) ctx.setLineDash([5, 4]);

          for (let a = 0; a <= 360; a += 1) {
            const thetaPhys = a * state.opticalFactor;
            const radPhys = thetaPhys * DEG2RAD;
            const val = Math.max(0, fit.A + fit.B * Math.cos(2 * radPhys) + fit.C * Math.sin(2 * radPhys));
            const r = (val / maxVal) * radius;
            const plotRad = computePlotTheta(a) * DEG2RAD;
            const x = cx + r * Math.cos(-plotRad);
            const y = cy + r * Math.sin(-plotRad);
            if (a === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.stroke();
          ctx.restore();
        }

        drawFitCurve(state.fitGroup1, '#2563EB', false);
        if (state.fitGroup2) {
          drawFitCurve(state.fitGroup2, '#EA580C', true);
        }
        if (state.fitGroup3 && (state.groupView === 'three' || state.groupView === 'mid360')) {
          drawFitCurve(state.fitGroup3, '#059669', true);
        }

        // 5. Data points (Group 1 = solid blue, Group 2 = hollow orange)
        const theta0Ref = pts.length > 0 ? pts[0].theta : 0;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const rad = p.plotTheta * DEG2RAD;
          const r = (Math.max(0, p.intensity) / maxVal) * radius;
          const x = cx + r * Math.cos(-rad);
          const y = cy + r * Math.sin(-rad);

          const relTheta = Math.abs(p.theta - theta0Ref);
          const inMid360 = state.groupView === 'mid360' && relTheta >= 179.99 && relTheta <= 540.01;

          ctx.beginPath();
          if (p.group === 1) {
            ctx.arc(x, y, 3.3, 0, Math.PI * 2);
            ctx.fillStyle = inMid360 ? '#059669' : '#2563EB';
            ctx.fill();
          } else {
            ctx.arc(x, y, 4.2, 0, Math.PI * 2);
            ctx.strokeStyle = inMid360 ? '#059669' : '#EA580C';
            ctx.lineWidth = 1.6;
            ctx.fillStyle = 'rgba(255,255,255,0.65)';
            ctx.fill();
            ctx.stroke();
          }
        }

        // 6. Highlight current active point
        if (pts.length > 0) {
          const cur = pts[Math.min(state.currentIndex, pts.length - 1)];
          const rad = cur.plotTheta * DEG2RAD;
          const r = (Math.max(0, cur.intensity) / maxVal) * radius;
          const x = cx + r * Math.cos(-rad);
          const y = cy + r * Math.sin(-rad);

          // Line from origin to current point
          ctx.beginPath();
          ctx.strokeStyle = cur.group === 1 ? 'rgba(37,99,235,0.45)' : 'rgba(234,88,12,0.45)';
          ctx.lineWidth = 1.5;
          ctx.moveTo(cx, cy);
          ctx.lineTo(x, y);
          ctx.stroke();

          // Outer glow ring
          ctx.beginPath();
          ctx.arc(x, y, 8, 0, Math.PI * 2);
          ctx.fillStyle = cur.group === 1 ? 'rgba(37,99,235,0.22)' : 'rgba(234,88,12,0.22)';
          ctx.fill();

          ctx.beginPath();
          ctx.arc(x, y, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = cur.group === 1 ? '#2563EB' : '#EA580C';
          ctx.fill();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      /**
       * Chart B: Index vs Intensity Series Plot
       */
      function drawSeriesChart() {
        const { ctx, w, h } = setupCanvas(els.seriesCanvas);
        const isDark = document.body.dataset.theme === 'dark';
        ctx.clearRect(0, 0, w, h);
        if (isDark) {
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(0, 0, w, h);
        }

        const pad = { top: 28, right: 20, bottom: 42, left: 48 };
        const plotW = Math.max(40, w - pad.left - pad.right);
        const plotH = Math.max(40, h - pad.top - pad.bottom);

        const pts = state.points;
        if (!pts.length) return;

        const maxN = Math.max(1, pts[pts.length - 1].n);
        const maxY = Math.max(...pts.map(p => p.intensity), 1e-6) * 1.12;

        const xOf = (n) => pad.left + (n / maxN) * plotW;
        const yOf = (val) => pad.top + plotH - (Math.max(0, val) / maxY) * plotH;

        // Store plot metrics for click interaction
        els.seriesCanvas._plotMetrics = { pad, plotW, maxN };

        // 1. Background shading for Group 1 vs Group 2 (plus mid360 / quad180 views)
        const theta0Ref = pts[0].theta;
        let splitIdx = -1;
        let idx180 = -1;
        let idx540 = -1;
        for (let i = 0; i < pts.length; i++) {
          const rel = Math.abs(pts[i].theta - theta0Ref);
          if (idx180 < 0 && rel >= 179.99) idx180 = i;
          if (splitIdx < 0 && rel >= 359.99) splitIdx = i;
          if (idx540 < 0 && rel >= 539.99) idx540 = i;
        }

        if (splitIdx > 0 && splitIdx < pts.length - 1) {
          const splitX = xOf(pts[splitIdx].n);
          // Group 1 subtle blue tint
          ctx.fillStyle = 'rgba(37, 99, 235, 0.035)';
          ctx.fillRect(pad.left, pad.top, splitX - pad.left, plotH);
          // Group 2 subtle orange tint
          ctx.fillStyle = 'rgba(234, 88, 12, 0.04)';
          ctx.fillRect(splitX, pad.top, pad.left + plotW - splitX, plotH);

          // Highlight 180°~540° (e.g. n=18~54) in three or mid360 mode
          if ((state.groupView === 'three' || state.groupView === 'mid360') && idx180 > 0 && idx540 > idx180) {
            const x180 = xOf(pts[idx180].n);
            const x540 = xOf(pts[idx540].n);
            ctx.fillStyle = state.groupView === 'mid360' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(16, 185, 129, 0.06)';
            ctx.fillRect(x180, pad.top, x540 - x180, plotH);

            ctx.save();
            ctx.beginPath();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = '#059669';
            ctx.lineWidth = 1.3;
            ctx.moveTo(x180, pad.top);
            ctx.lineTo(x180, pad.top + plotH);
            ctx.moveTo(x540, pad.top);
            ctx.lineTo(x540, pad.top + plotH);
            ctx.stroke();
            ctx.restore();

            if (state.groupView === 'three') {
              // Top labels for Group 1 & Group 2
              ctx.font = '600 11px "Inter", "Noto Sans SC", sans-serif';
              ctx.textAlign = 'center';
              ctx.fillStyle = '#2563EB';
              ctx.fillText(`第 1 组 (n=0~${pts[splitIdx].n})`, (pad.left + splitX) / 2, pad.top - 10);
              ctx.fillStyle = '#EA580C';
              ctx.fillText(`第 2 组 (n=${pts[splitIdx].n}~${maxN})`, (splitX + pad.left + plotW) / 2, pad.top - 10);

              // Emerald span bar inside top of plot for Group 3 (18~54)
              ctx.save();
              ctx.strokeStyle = '#059669';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.moveTo(x180, pad.top + 8);
              ctx.lineTo(x540, pad.top + 8);
              ctx.moveTo(x180, pad.top + 4);
              ctx.lineTo(x180, pad.top + 12);
              ctx.moveTo(x540, pad.top + 4);
              ctx.lineTo(x540, pad.top + 12);
              ctx.stroke();
              ctx.restore();

              ctx.font = '600 10px "Inter", "Noto Sans SC", sans-serif';
              ctx.textAlign = 'center';
              ctx.fillStyle = '#047857';
              ctx.fillText(`第 3 组 (n=${pts[idx180].n}~${pts[idx540].n} · 180°~540°)`, (x180 + x540) / 2, pad.top + 20);
            } else {
              ctx.font = '600 11px "Inter", "Noto Sans SC", sans-serif';
              ctx.textAlign = 'center';
              ctx.fillStyle = '#059669';
              ctx.fillText(`第 3 组 / 中间交叉组 (${pts[idx180].n}~${pts[idx540].n} · 180°~540° · 完整360°)`, (x180 + x540) / 2, pad.top - 10);
            }
          } else {
            // Group top labels
            ctx.font = '600 11px "Inter", "Noto Sans SC", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#2563EB';
            ctx.fillText('第 1 组 (0° ~ 360°)', (pad.left + splitX) / 2, pad.top - 10);
            ctx.fillStyle = '#EA580C';
            ctx.fillText('第 2 组 (360° ~ 720°)', (splitX + pad.left + plotW) / 2, pad.top - 10);
          }

          // Vertical dashed divider at 360°
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = '#94A3B8';
          ctx.lineWidth = 1.4;
          ctx.moveTo(splitX, pad.top);
          ctx.lineTo(splitX, pad.top + plotH);
          ctx.stroke();
          ctx.restore();

          // Additional 180° / 540° dividers if quad180 mode
          if (state.groupView === 'quad180') {
            [idx180, idx540].forEach((idxMark, kIdx) => {
              if (idxMark > 0 && idxMark < pts.length - 1) {
                const xm = xOf(pts[idxMark].n);
                ctx.save();
                ctx.beginPath();
                ctx.setLineDash([3, 4]);
                ctx.strokeStyle = '#6366F1';
                ctx.lineWidth = 1.2;
                ctx.moveTo(xm, pad.top);
                ctx.lineTo(xm, pad.top + plotH);
                ctx.stroke();
                ctx.restore();

                ctx.font = '600 10px "JetBrains Mono", monospace';
                ctx.textAlign = 'center';
                ctx.fillStyle = '#4F46E5';
                ctx.fillText(kIdx === 0 ? `n=${pts[idxMark].n} (180°)` : `n=${pts[idxMark].n} (540°)`, xm, pad.top + 12);
              }
            });
          }
        } else {
          ctx.fillStyle = 'rgba(37, 99, 235, 0.03)';
          ctx.fillRect(pad.left, pad.top, plotW, plotH);
          ctx.font = '600 11px "Inter", "Noto Sans SC", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#2563EB';
          ctx.fillText('单周期扫描 (第 1 组)', pad.left + plotW / 2, pad.top - 10);
        }

        // 2. Horizontal grid lines & Y-axis labels
        const yTicks = 4;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillStyle = '#64748B';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';

        for (let i = 0; i <= yTicks; i++) {
          const val = (maxY * i) / yTicks;
          const y = yOf(val);
          ctx.beginPath();
          ctx.strokeStyle = i === 0 ? '#CBD5E1' : '#F1F5F9';
          ctx.lineWidth = 1;
          ctx.moveTo(pad.left, y);
          ctx.lineTo(pad.left + plotW, y);
          ctx.stroke();

          const label = maxY >= 100 ? val.toFixed(0) : val.toFixed(2);
          ctx.fillText(label, pad.left - 8, y);
        }

        // 3. X-axis ticks (configurable: n, alpha, or plotTheta)
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const xStep = Math.max(1, Math.round(maxN / 8));
        for (let n = 0; n <= maxN; n += xStep) {
          const x = xOf(n);
          ctx.beginPath();
          ctx.strokeStyle = '#CBD5E1';
          ctx.moveTo(x, pad.top + plotH);
          ctx.lineTo(x, pad.top + plotH + 5);
          ctx.stroke();

          const ptAtN = pts[Math.min(n, pts.length - 1)];
          if (ptAtN) {
            let primaryLabel = `${n}`;
            let secondaryLabel = `${ptAtN.plotTheta.toFixed(0)}°`;
            if (state.seriesX === 'alpha') {
              primaryLabel = `${ptAtN.alpha.toFixed(0)}°`;
              secondaryLabel = `n=${n}`;
            } else if (state.seriesX === 'plotTheta') {
              primaryLabel = `${ptAtN.plotTheta.toFixed(0)}°`;
              secondaryLabel = `α=${ptAtN.alpha.toFixed(0)}°`;
            }
            ctx.fillStyle = '#334155';
            ctx.fillText(primaryLabel, x, pad.top + plotH + 8);
            ctx.fillStyle = '#94A3B8';
            ctx.fillText(secondaryLabel, x, pad.top + plotH + 21);
          }
        }

        // Axis border left
        ctx.beginPath();
        ctx.strokeStyle = '#CBD5E1';
        ctx.moveTo(pad.left, pad.top);
        ctx.lineTo(pad.left, pad.top + plotH);
        ctx.stroke();

        // 4. Polyline segments colored by group
        for (let i = 0; i < pts.length - 1; i++) {
          const p1 = pts[i];
          const p2 = pts[i + 1];
          ctx.beginPath();
          ctx.strokeStyle = p2.group === 1 ? '#2563EB' : '#EA580C';
          ctx.lineWidth = 2;
          ctx.moveTo(xOf(p1.n), yOf(p1.intensity));
          ctx.lineTo(xOf(p2.n), yOf(p2.intensity));
          ctx.stroke();
        }

        // 5. Data point dots
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          ctx.beginPath();
          ctx.arc(xOf(p.n), yOf(p.intensity), 2.5, 0, Math.PI * 2);
          ctx.fillStyle = p.group === 1 ? '#2563EB' : '#EA580C';
          ctx.fill();
        }

        // 6. Current active cursor line & highlight
        const cur = pts[Math.min(state.currentIndex, pts.length - 1)];
        const cx = xOf(cur.n);
        const cy = yOf(cur.intensity);

        ctx.save();
        ctx.beginPath();
        ctx.strokeStyle = cur.group === 1 ? 'rgba(37,99,235,0.45)' : 'rgba(234,88,12,0.45)';
        ctx.lineWidth = 1.5;
        ctx.moveTo(cx, pad.top);
        ctx.lineTo(cx, pad.top + plotH);
        ctx.stroke();
        ctx.restore();

        ctx.beginPath();
        ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = cur.group === 1 ? '#2563EB' : '#EA580C';
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // =========================================================================
      // 7. Update Simulation Readouts & Real Data Fit Table
      // =========================================================================
      function updateSimReadouts() {
        els.valSimTheta0.textContent = `${state.simTheta0}°`;
        els.valSimDolp.textContent = `${state.simDolp}%`;
        els.valSimDecay.textContent = `${state.simDecay}%`;
        els.valSimWalkoff.textContent = `${state.simWalkoff}%`;

        els.simOutDolp1.textContent = state.fitGroup1 ? `${state.fitGroup1.dolp.toFixed(1)}%` : '--';
        els.simOutDolp2.textContent = state.fitGroup2 ? `${state.fitGroup2.dolp.toFixed(1)}%` : '单周期';
        els.simOutDolp3.textContent = state.fitGroup3 ? `${state.fitGroup3.dolp.toFixed(1)}%` : '单周期';
        els.simOutRatio.textContent = state.fitGroup2 ? `${(state.decayRatio * 100).toFixed(1)}%` : '--';
        els.simOutAxis1.textContent = state.fitGroup1 ? `${state.fitGroup1.theta0.toFixed(1)}°` : '--';
        els.simOutAxis3.textContent = state.fitGroup3 ? `${state.fitGroup3.theta0.toFixed(1)}°` : '--';
      }

      function updateRealFitTable() {
        const rows = [];
        function fmtNum(v) {
          return Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(3);
        }
        function buildRow(label, badgeClass, fit) {
          if (!fit) return '';
          return `
            <tr class="hover:bg-slate-50/80 transition">
              <td class="py-2.5 px-3 font-sans font-medium">
                <span class="inline-flex items-center gap-1.5">
                  <span class="w-2 h-2 rounded-full ${badgeClass}"></span>${label}
                </span>
              </td>
              <td class="py-2.5 px-3 text-slate-800">${fmtNum(fit.Imax)}</td>
              <td class="py-2.5 px-3 text-slate-800">${fmtNum(fit.Imin)}</td>
              <td class="py-2.5 px-3 font-bold text-slate-900">${fit.dolp.toFixed(2)}%</td>
              <td class="py-2.5 px-3 text-slate-800">${fit.theta0.toFixed(2)}°</td>
              <td class="py-2.5 px-3 text-emerald-700">${fit.r2.toFixed(4)}</td>
            </tr>
          `;
        }

        const r1 = state.groupRanges.g1 ? ` · ${state.groupRanges.g1}` : '';
        const r2 = state.groupRanges.g2 ? ` · ${state.groupRanges.g2}` : '';
        const r3 = state.groupRanges.g3 ? ` · ${state.groupRanges.g3}` : '';
        if (state.fitGroup1) rows.push(buildRow(`第 1 组 (0°~360°${r1})`, 'bg-blue-600', state.fitGroup1));
        if (state.fitGroup2) rows.push(buildRow(`第 2 组 (360°~720°${r2})`, 'bg-orange-600', state.fitGroup2));
        if (state.fitGroup3) rows.push(buildRow(`第 3 组 / 中间组 (180°~540°${r3})`, 'bg-emerald-600', state.fitGroup3));
        if (state.fitAvg) rows.push(buildRow('前两组平均 (推荐)', 'bg-slate-700', state.fitAvg));

        if (rows.length === 0) {
          els.fitTableBody.innerHTML = `
            <tr>
              <td colspan="6" class="py-6 text-center text-slate-400 font-sans">
                未能完成有效拟合，请确保粘贴至少 3 个有效数值
              </td>
            </tr>
          `;
          els.realDiagBox.classList.add('hidden');
          return;
        }

        els.fitTableBody.innerHTML = rows.join('');

        // Diagnostic summary
        els.realDiagBox.classList.remove('hidden');
        if (state.fitGroup1 && state.fitGroup2) {
          const ratioPct = state.decayRatio * 100;
          const dolpDiff = Math.abs(state.fitGroup1.dolp - state.fitGroup2.dolp);
          let statusHtml = '';
          if (Math.abs(100 - ratioPct) <= 5 && dolpDiff <= 3) {
            statusHtml = `<span class="text-emerald-700 font-semibold">✓ 稳定性良好：</span>第 2 组与第 1 组平均强度比为 <strong>${ratioPct.toFixed(1)}%</strong>，DOLP 偏差仅 ${dolpDiff.toFixed(2)}%。建议直接采用<strong>两组平均</strong>结果以进一步提升信噪比。`;
          } else if (ratioPct < 95) {
            statusHtml = `<span class="text-orange-700 font-semibold">⚠ 检测到信号衰减：</span>第 2 组平均强度为第 1 组的 <strong>${ratioPct.toFixed(1)}%</strong>（衰减 ${(100 - ratioPct).toFixed(1)}%），可能发生了焦面漂移或光漂白。建议优先采用状态更稳定的<strong>第 1 组</strong>数据，或先做线性漂移校正。`;
          } else {
            statusHtml = `<span class="text-blue-700 font-semibold">ℹ 两组存在差异：</span>第 2 组与第 1 组强度比为 <strong>${ratioPct.toFixed(1)}%</strong>，DOLP 差异 ${dolpDiff.toFixed(2)}%，建议结合极坐标图检查半波片是否存在光路偏心。`;
          }
          els.realDiagBox.innerHTML = statusHtml;
        } else {
          els.realDiagBox.innerHTML = `<span class="text-blue-700 font-semibold">ℹ 单周期拟合完成：</span>当前数据仅包含 1 个 360° 偏振周期，已输出第 1 组马吕斯定律拟合参数（R² = ${state.fitGroup1.r2.toFixed(4)}）。`;
        }
      }

      // =========================================================================
      // 8. Playback Control
      // =========================================================================
      function stopPlayback() {
        state.isPlaying = false;
        if (state.playTimer) {
          cancelAnimationFrame(state.playTimer);
          state.playTimer = null;
        }
        els.iconPlay.classList.remove('hidden');
        els.iconPause.classList.add('hidden');
        els.playPauseText.textContent = '自动演示';
      }

      function togglePlayback() {
        if (state.isPlaying) {
          stopPlayback();
          return;
        }
        state.isPlaying = true;
        els.iconPlay.classList.add('hidden');
        els.iconPause.classList.remove('hidden');
        els.playPauseText.textContent = '暂停演示';

        let lastTick = performance.now();
        const stepFrame = (now) => {
          if (!state.isPlaying) return;
          if (!document.hidden && now - lastTick >= 160) {
            lastTick = now;
            const maxIdx = Math.max(0, state.points.length - 1);
            state.currentIndex = (state.currentIndex + 1) % (maxIdx + 1);
            els.sliderIndex.value = state.currentIndex;
            updateOpticalSvg();
            drawPolarChart();
            drawSeriesChart();
          }
          state.playTimer = requestAnimationFrame(stepFrame);
        };
        state.playTimer = requestAnimationFrame(stepFrame);
      }

      // =========================================================================
      // 9. Event Listeners
      // =========================================================================
      const paramInputs = [
        els.inputN, els.selectElement, els.inputAlphaStart,
        els.inputAlphaEnd, els.inputIntTime, els.inputAccum
      ];
      paramInputs.forEach(el => {
        el.addEventListener('input', () => recalculateAll('param'));
        el.addEventListener('change', () => recalculateAll('param'));
      });

      coveragePeriod.addEventListener('change', updateCoverage);
      document.getElementById('btnCopyHwpCoverage').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(coverageSummary.textContent);
          showToast('已复制采样覆盖摘要');
        } catch (_) {
          showToast('浏览器限制了剪贴板访问，可选中摘要后复制');
        }
      });

      els.chkLock360.addEventListener('change', () => recalculateAll('lock360'));

      els.inputDeltaAlpha.addEventListener('input', () => recalculateAll('deltaAlpha'));
      els.inputDeltaAlpha.addEventListener('change', () => recalculateAll('param'));

      els.inputDeltaTheta.addEventListener('input', () => recalculateAll('deltaTheta'));
      els.inputDeltaTheta.addEventListener('change', () => recalculateAll('param'));

      els.btnResetParams.addEventListener('click', () => {
        els.inputN.value = 73;
        els.selectElement.value = '2';
        els.inputAlphaStart.value = 0;
        els.chkLock360.checked = true;
        els.inputAlphaEnd.value = 360;
        els.inputIntTime.value = 5.0;
        els.inputAccum.value = 1;
        recalculateAll('param');
        showToast('已恢复 WITec 默认参数 (73点, 0°→360°)');
      });

      document.querySelectorAll('.preset-param-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const p = btn.dataset.preset;
          els.inputAlphaStart.value = 0;
          els.chkLock360.checked = true;
          els.inputAlphaEnd.value = 360;
          els.selectElement.value = '2';
          if (p === 'witec73') {
            els.inputN.value = 73;
          } else if (p === 'fine145') {
            els.inputN.value = 145;
          } else if (p === 'fast37') {
            els.inputN.value = 37;
          } else if (p === 'quick19') {
            els.inputN.value = 19;
          }
          recalculateAll('param');
        });
      });

      function jumpToIndex(idx, skipJumpField) {
        if (!state.points.length) return;
        const maxIdx = state.points.length - 1;
        state.currentIndex = Math.max(0, Math.min(maxIdx, idx));
        els.sliderIndex.value = state.currentIndex;
        updateOpticalSvg(skipJumpField);
        drawPolarChart();
        drawSeriesChart();
      }

      // Plot Transform controls
      function onPlotTransformChange() {
        refreshPlotTransformState();
        updateOpticalSvg();
        drawPolarChart();
        drawSeriesChart();
      }
      [
        els.selectPlotAngleMode, els.inputPlotFactor, els.inputPlotOffset,
        els.selectPlotDir, els.selectGroupView, els.selectSeriesX
      ].forEach(el => {
        el.addEventListener('input', onPlotTransformChange);
        el.addEventListener('change', onPlotTransformChange);
      });

      els.btnResetPlotTransform.addEventListener('click', () => {
        els.selectPlotAngleMode.value = 'optical';
        els.inputPlotOffset.value = 0;
        els.selectPlotDir.value = '1';
        els.selectGroupView.value = 'three';
        els.selectSeriesX.value = 'n';
        onPlotTransformChange();
        showToast('已恢复标准光学偏振角绘图映射');
      });

      els.btnCopyPlotData.addEventListener('click', () => {
        if (!state.points.length) {
          showToast('暂无数据可复制');
          return;
        }
        const header = 'n\talpha_deg\ttheta_phys_deg\ttheta_plot_deg\tintensity\tgroup';
        const rows = state.points.map(p =>
          `${p.n}\t${p.alpha.toFixed(3)}\t${p.theta.toFixed(3)}\t${p.plotTheta.toFixed(3)}\t${p.intensity}\t${p.group}`
        );
        const tsv = [header, ...rows].join('\n');
        const tempTa = document.createElement('textarea');
        tempTa.value = tsv;
        tempTa.style.position = 'fixed';
        tempTa.style.opacity = '0';
        document.body.appendChild(tempTa);
        tempTa.select();
        try {
          if (!document.execCommand('copy')) throw new Error('copy denied');
          showToast(`已复制 ${state.points.length} 行转换后绘图数据 (可直接粘贴至 Origin/Excel)`);
        } catch (err) {
          showToast('复制失败，请检查浏览器权限');
        }
        document.body.removeChild(tempTa);
      });

      // Slider & step buttons
      els.sliderIndex.addEventListener('input', () => {
        jumpToIndex(parseInt(els.sliderIndex.value, 10) || 0);
      });

      // Test angle jump inputs
      els.inputJumpN.addEventListener('input', () => {
        stopPlayback();
        const val = parseInt(els.inputJumpN.value, 10);
        if (!isNaN(val)) jumpToIndex(val, 'n');
      });
      els.inputJumpN.addEventListener('change', () => updateOpticalSvg());

      function findNearestIndexBy(field, targetVal) {
        const pts = state.points;
        if (!pts.length) return 0;
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < pts.length; i++) {
          const d = Math.abs(pts[i][field] - targetVal);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        return bestIdx;
      }

      els.inputJumpAlpha.addEventListener('input', () => {
        stopPlayback();
        const val = parseFloat(els.inputJumpAlpha.value);
        if (!isNaN(val)) jumpToIndex(findNearestIndexBy('alpha', val), 'alpha');
      });
      els.inputJumpAlpha.addEventListener('change', () => updateOpticalSvg());

      els.inputJumpTheta.addEventListener('input', () => {
        stopPlayback();
        const val = parseFloat(els.inputJumpTheta.value);
        if (!isNaN(val)) jumpToIndex(findNearestIndexBy('theta', val), 'theta');
      });
      els.inputJumpTheta.addEventListener('change', () => updateOpticalSvg());

      // Toggle & click angle sequence chips
      els.btnToggleAngleSeq.addEventListener('click', () => {
        const isHidden = els.angleSeqWrap.classList.toggle('hidden');
        els.btnToggleAngleSeq.innerHTML = isHidden
          ? `展开全部测试角度序列 (<span id="angleSeqCount">${state.points.length}</span>点)`
          : `收起测试角度序列 (<span id="angleSeqCount">${state.points.length}</span>点)`;
        els.angleSeqCount = document.getElementById('angleSeqCount');
        if (!isHidden) {
          renderAngleSequence();
        }
      });

      els.angleSeqList.addEventListener('click', (e) => {
        const chip = e.target.closest('.angle-seq-chip');
        if (!chip) return;
        stopPlayback();
        const idx = parseInt(chip.dataset.seqIdx, 10);
        if (!isNaN(idx)) jumpToIndex(idx);
      });

      els.btnPlayPause.addEventListener('click', togglePlayback);

      els.btnStepPrev.addEventListener('click', () => {
        stopPlayback();
        const maxIdx = Math.max(0, state.points.length - 1);
        const nextIdx = state.currentIndex > 0 ? state.currentIndex - 1 : maxIdx;
        jumpToIndex(nextIdx);
      });

      els.btnStepNext.addEventListener('click', () => {
        stopPlayback();
        const maxIdx = Math.max(0, state.points.length - 1);
        const nextIdx = (state.currentIndex + 1) % (maxIdx + 1);
        jumpToIndex(nextIdx);
      });

      // Click on Series Canvas to scrub index
      els.seriesCanvas.addEventListener('click', (e) => {
        const m = els.seriesCanvas._plotMetrics;
        if (!m) return;
        const rect = els.seriesCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const frac = Math.max(0, Math.min(1, (x - m.pad.left) / m.plotW));
        jumpToIndex(Math.round(frac * m.maxN));
      });

      // Tabs switching
      function switchTab(mode) {
        state.mode = mode;
        if (mode === 'sim') {
          els.tabBtnSim.className = 'px-4 py-2.5 text-sm font-semibold rounded-t-xl border-t border-l border-r border-slate-200 bg-white text-blue-700 -mb-px transition';
          els.tabBtnReal.className = 'px-4 py-2.5 text-sm font-medium rounded-t-xl border border-transparent text-slate-500 hover:text-slate-800 -mb-px transition';
          els.panelSim.classList.remove('hidden');
          els.panelReal.classList.add('hidden');
          els.polarModeTag.textContent = '模拟数据';
          els.polarModeTag.className = 'text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200';
        } else {
          els.tabBtnReal.className = 'px-4 py-2.5 text-sm font-semibold rounded-t-xl border-t border-l border-r border-slate-200 bg-white text-blue-700 -mb-px transition';
          els.tabBtnSim.className = 'px-4 py-2.5 text-sm font-medium rounded-t-xl border border-transparent text-slate-500 hover:text-slate-800 -mb-px transition';
          els.panelReal.classList.remove('hidden');
          els.panelSim.classList.add('hidden');
          els.polarModeTag.textContent = state.realRawData.length >= 3 ? (state.realIsExample ? '模拟示例' : '实测拟合') : '等待粘贴';
          els.polarModeTag.className = 'text-[11px] font-medium px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200';
        }
        recalculateAll();
      }

      els.tabBtnSim.addEventListener('click', () => switchTab('sim'));
      els.tabBtnReal.addEventListener('click', () => switchTab('real'));

      // Simulation sliders
      function onSimSliderChange() {
        state.simTheta0 = parseFloat(els.simTheta0.value) || 0;
        state.simDolp = parseFloat(els.simDolp.value) || 0;
        state.simDecay = parseFloat(els.simDecay.value) || 0;
        state.simWalkoff = parseFloat(els.simWalkoff.value) || 0;
        recalculateAll();
      }
      [els.simTheta0, els.simDolp, els.simDecay, els.simWalkoff].forEach(el => {
        el.addEventListener('input', onSimSliderChange);
      });

      document.querySelectorAll('.sim-preset-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const p = btn.dataset.simPreset;
          if (p === 'ideal') {
            els.simDecay.value = 0;
            els.simWalkoff.value = 0;
            els.simDolp.value = 75;
          } else if (p === 'bleach') {
            els.simDecay.value = 18;
            els.simWalkoff.value = 0;
            els.simDolp.value = 75;
          } else if (p === 'walkoff') {
            els.simDecay.value = 0;
            els.simWalkoff.value = 15;
            els.simDolp.value = 75;
          }
          onSimSliderChange();
        });
      });

      // Real Data Parsing & Fitting
      function parseRawNumbers(text) {
        if (!text || !text.trim()) return [];
        const tokens = text.trim().split(/[\s,;，；\t]+/);
        const nums = [];
        for (const t of tokens) {
          if (!t) continue;
          const v = Number(t);
          if (!isNaN(v) && isFinite(v)) {
            nums.push(v);
          }
        }
        return nums;
      }

      els.realDataInput.addEventListener('input', () => {
        const nums = parseRawNumbers(els.realDataInput.value);
        els.parsedCountBadge.textContent = `${nums.length} 个数值`;
      });

      els.btnParseFit.addEventListener('click', () => {
        const nums = parseRawNumbers(els.realDataInput.value);
        els.parsedCountBadge.textContent = `${nums.length} 个数值`;
        if (nums.length < 3) {
          els.realParseMsg.textContent = '请至少粘贴 3 个有效光强数值。';
          els.realParseMsg.className = 'text-xs text-orange-600 mt-2 min-h-[1rem]';
          return;
        }
        state.realIsExample = state.realIsExample && nums.length === state.realRawData.length &&
          nums.every((value, i) => value === state.realRawData[i]);
        state.realRawData = nums;
        els.inputN.value = nums.length;
        els.realParseMsg.textContent = `已成功解析 ${nums.length} 个数据点并更新图表。`;
        els.realParseMsg.className = 'text-xs text-emerald-600 mt-2 min-h-[1rem]';
        els.polarModeTag.textContent = state.realIsExample ? '模拟示例' : '实测拟合';
        recalculateAll();
        showToast(`已完成 ${nums.length} 点最小二乘拟合`);
      });

      els.btnLoadSample.addEventListener('click', () => {
        // Generate realistic 73-point PL/Raman polarization dataset (theta0=42°, DOLP~68%, 8% drift + small noise)
        const sample = [];
        const trueTheta0 = 42;
        const Imax = 12500;
        const Imin = 2380;
        for (let n = 0; n < 73; n++) {
          const theta = n * 10;
          const cos2 = Math.pow(Math.cos((theta - trueTheta0) * DEG2RAD), 2);
          const drift = 1 - 0.08 * (n / 72);
          const noise = (Math.sin(n * 17.3) * 0.5 + Math.cos(n * 7.1) * 0.5) * 160;
          const val = Math.round((Imin + (Imax - Imin) * cos2) * drift + noise);
          sample.push(val);
        }
        els.realDataInput.value = sample.join('\n');
        els.parsedCountBadge.textContent = `${sample.length} 个数值`;
        els.inputN.value = 73;
        els.inputAlphaStart.value = 0;
        els.inputAlphaEnd.value = 360;
        els.selectElement.value = '2';
        state.realIsExample = true;
        state.realRawData = sample;
        els.realParseMsg.textContent = '已载入 73 点模拟示例（含 8% 光漂白衰减与模拟噪声）。';
        els.realParseMsg.className = 'text-xs text-emerald-600 mt-2 min-h-[1rem]';
        els.polarModeTag.textContent = state.realIsExample ? '模拟示例' : '实测拟合';
        recalculateAll();
        showToast('已填入 73 点示例数据并完成拟合');
      });

      els.btnClearReal.addEventListener('click', () => {
        els.realDataInput.value = '';
        els.parsedCountBadge.textContent = '0 个数值';
        els.realParseMsg.textContent = '';
        state.realRawData = [];
        els.polarModeTag.textContent = '等待粘贴';
        recalculateAll();
      });

      els.btnCopyReport.addEventListener('click', () => {
        if (!state.fitGroup1) {
          showToast('暂无拟合结果可复制');
          return;
        }
        const lines = [
          '=== 半波片线偏振测试拟合报告 ===',
          `采集点数: ${state.points.length} | 光学总扫角: ${(state.alphaEnd - state.alphaStart) * state.opticalFactor}°`,
          `第 1 组 (0°~360°): Imax=${state.fitGroup1.Imax.toFixed(2)}, Imin=${state.fitGroup1.Imin.toFixed(2)}, DOLP=${state.fitGroup1.dolp.toFixed(2)}%, θ0=${state.fitGroup1.theta0.toFixed(2)}°, R²=${state.fitGroup1.r2.toFixed(4)}`,
        ];
        if (state.fitGroup2) {
          lines.push(`第 2 组 (360°~720°): Imax=${state.fitGroup2.Imax.toFixed(2)}, Imin=${state.fitGroup2.Imin.toFixed(2)}, DOLP=${state.fitGroup2.dolp.toFixed(2)}%, θ0=${state.fitGroup2.theta0.toFixed(2)}°, R²=${state.fitGroup2.r2.toFixed(4)}`);
        }
        if (state.fitGroup3) {
          lines.push(`第 3 组 / 中间组 (180°~540° ${state.groupRanges.g3}): Imax=${state.fitGroup3.Imax.toFixed(2)}, Imin=${state.fitGroup3.Imin.toFixed(2)}, DOLP=${state.fitGroup3.dolp.toFixed(2)}%, θ0=${state.fitGroup3.theta0.toFixed(2)}°, R²=${state.fitGroup3.r2.toFixed(4)}`);
        }
        if (state.fitAvg) {
          lines.push(`两组平均: Imax=${state.fitAvg.Imax.toFixed(2)}, Imin=${state.fitAvg.Imin.toFixed(2)}, DOLP=${state.fitAvg.dolp.toFixed(2)}%, θ0=${state.fitAvg.theta0.toFixed(2)}°, R²=${state.fitAvg.r2.toFixed(4)}`);
          lines.push(`第2组/第1组强度比: ${(state.decayRatio * 100).toFixed(2)}%`);
        }

        const tempTa = document.createElement('textarea');
        tempTa.value = lines.join('\n');
        tempTa.style.position = 'fixed';
        tempTa.style.opacity = '0';
        document.body.appendChild(tempTa);
        tempTa.select();
        try {
          if (!document.execCommand('copy')) throw new Error('copy denied');
          showToast('已复制拟合报告到剪贴板');
        } catch (err) {
          showToast('复制失败，请手动选中表格内容');
        }
        document.body.removeChild(tempTa);
      });

      document.getElementById('btnHwpSendToSingle').addEventListener('click', () => {
        if (state.mode === 'real' && state.realRawData.length < 3) {
          window.workspaceRouter.announce('请先解析实测强度，或切换到模拟数据。', true);
          return;
        }
        const simulation = state.mode === 'sim' || state.realIsExample;
        const label = state.mode === 'sim' ? 'HWP 推演强度序列' :
          (simulation ? 'HWP 拟合模拟示例' : 'HWP 粘贴强度序列');
        window.workspaceRouter.transfer('single', {
          type: 'series', label,
          rows: state.points.map(p => [p.theta, p.intensity]),
          provenance: {
            sourceType: simulation ? 'hwp_simulation' : 'hwp_paste',
            origin: 'hwpsim', dataKind: simulation ? 'simulation' : 'measured',
            angleBasis: 'optical', angleUnit: 'deg', intensityUnit: state.mode === 'sim' ? '归一化强度' : 'a.u.',
            processing: {
              mechanicalStartDeg: state.alphaStart, mechanicalEndDeg: state.alphaEnd,
              opticalFactor: state.opticalFactor, sampleCount: state.points.length,
              angleAssignment: '按采样顺序与机械角范围生成光学角',
              simulation: state.mode === 'sim' ? {
                theta0Deg: state.simTheta0, modulationPercent: state.simDolp,
                decayPercent: state.simDecay, walkoffPercent: state.simWalkoff
              } : (simulation ? { example: true } : null)
            }
          }
        });
      });

      // Responsive Canvas Resize Observer (RAF-coalesced)
      const onResizeHwp = window.PerfUtils
        ? window.PerfUtils.rafThrottle(() => {
            if (window.workspaceRouter.mode !== 'hwpsim') return;
            drawPolarChart();
            drawSeriesChart();
          })
        : () => {
            if (window.workspaceRouter.mode !== 'hwpsim') return;
            drawPolarChart();
            drawSeriesChart();
          };
      window.addEventListener('resize', onResizeHwp);


    api = {
      activate() {
        recalculateAll();
        drawPolarChart();
        drawSeriesChart();
      },
      deactivate: stopPlayback,
      prepareTransfer(payload) {
        if (payload.type !== 'hwpSampling' || !Number.isInteger(payload.points) ||
            payload.points < 3 || payload.points > 721) {
          throw new Error('无法读取波片采样设置。');
        }
        if (state.realRawData.length > 0 || els.realDataInput.value.trim()) {
          throw new Error('HWP 推演已有粘贴数据。请先保存并清空该数据，再更新采样设置。');
        }
        return {
          confirm: true,
          title: '更新 HWP 推演的采样设置',
          summary: '从波片偏振态复制机械角范围 0° → 360° 和 ' + payload.points +
            ' 个采样点。HWP 使用 2× 的光学角换算。入射方向、相位延迟和强度由各自模型定义。',
          commit: () => {
            els.inputN.value = String(payload.points);
            els.inputAlphaStart.value = '0';
            els.inputAlphaEnd.value = '360';
            els.selectElement.value = '2';
            recalculateAll();
          },
          message: '已同步 HWP 机械采样设置：' + payload.points + ' 点，0° → 360°'
        };
      },
      onThemeChange() {
        drawPolarChart();
        drawSeriesChart();
      }
    };
    return api;
  }

  function registerWithRouter() {
    if (!window.workspaceRouter) return;
    window.workspaceRouter.registerModule("hwpsim", {
      onActivate() {
        const mod = initHwpSim();
        mod?.activate();
      },
      onDeactivate() { api?.deactivate(); },
      prepareTransfer(payload) { return initHwpSim().prepareTransfer(payload); },
      onThemeChange(theme) {
        api?.onThemeChange?.(theme);
      }
    });
  }

  registerWithRouter();
})();
