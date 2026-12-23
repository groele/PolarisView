/**
 * chart-manager.js (UI Visualization Engine - Robust & High-Res)
 * 工业级鲁棒偏振多维图表渲染引擎：支持容器动态感知、DOM尺寸防崩、极坐标/直角坐标/同图融合全能渲染
 */

class PolarChartManager {
  constructor(polarDomId, cartesianDomId, baselineDomId = null, residualDomId = null, unifiedDomId = null) {
    this.polarDomId = polarDomId;
    this.cartesianDomId = cartesianDomId;
    this.baselineDomId = baselineDomId;
    this.residualDomId = residualDomId;
    this.unifiedDomId = unifiedDomId;

    this.currentData = null;
    this.journalTheme = 'nature';
    this.displayMode = 'all';
    this.filterConfig = {
      type: 'gaussian',
      sigma: 1.2,
      windowSize: 3,
      harmonics: 4,
      enableInterpolation: true
    };
    this.showTheoreticalFit = true;
    this.errorType = 'sd';
    this.radiusZeroBased = false;
    this.resizeRafId = null;
    this.groupVisibility = { group1: true, group2: true, group3: true };
    this.legendVisibility = {};
    this.groupVisibilityChangeHandler = null;

    this.polarAxisConfig = {
      startAngle: 0,
      clockwise: false,
      interval: 30
    };

    const onResize = window.PerfUtils
      ? window.PerfUtils.rafThrottle(() => this.resize())
      : () => this.resize();
    window.addEventListener('resize', onResize);
  }

  getDom(domId) {
    return document.getElementById(domId);
  }

  getChartInstance(domId) {
    const dom = this.getDom(domId);
    if (!dom || !window.echarts) return null;
    
    // 如果 dom 处于隐藏状态且宽高为 0，暂不强制报错
    let inst = echarts.getInstanceByDom(dom);
    if (!inst || inst.isDisposed()) {
      try {
        inst = echarts.init(dom, null, { renderer: 'canvas' });
      } catch (e) {
        console.warn(`初始化图表 [${domId}] 提示:`, e);
        return null;
      }
    }
    return inst;
  }

  setChartAccessibility(domId, label) {
    const dom = this.getDom(domId);
    if (!dom) return;
    dom.setAttribute('role', 'img');
    dom.setAttribute('aria-label', label);
  }

  getPalette() {
    const themes = {
      nature: {
        g1: '#1d4ed8', g2: '#059669', g3: '#d97706', mean: '#dc2626', fit: '#7c3aed',
        smooth: '#2563eb', errArea: 'rgba(220, 38, 38, 0.15)', text: '#0f172a'
      },
      science: {
        g1: '#0284c7', g2: '#10b981', g3: '#f59e0b', mean: '#e11d48', fit: '#4f46e5',
        smooth: '#0ea5e9', errArea: 'rgba(225, 29, 72, 0.15)', text: '#0f172a'
      },
      prl: {
        g1: '#000000', g2: '#2563eb', g3: '#16a34a', mean: '#b91c1c', fit: '#9333ea',
        smooth: '#475569', errArea: 'rgba(185, 28, 28, 0.18)', text: '#000000'
      },
      ieee: {
        g1: '#005596', g2: '#00857c', g3: '#e06d53', mean: '#cc0000', fit: '#5c2d91',
        smooth: '#005596', errArea: 'rgba(204, 0, 0, 0.15)', text: '#111827'
      },
      dark_lab: {
        g1: '#60a5fa', g2: '#34d399', g3: '#fbbf24', mean: '#f87171', fit: '#a78bfa',
        smooth: '#38bdf8', errArea: 'rgba(248, 113, 113, 0.22)', text: '#f8fafc'
      }
    };
    return themes[this.journalTheme] || themes.nature;
  }

  getDolpExtrema(summary, fitResult) {
    if (fitResult?.params && Number.isFinite(fitResult.params.thetaMax) && Number.isFinite(fitResult.params.fitMaxIntensity)) {
      const p = fitResult.params;
      const minAngle = Number.isFinite(p.thetaMin) ? p.thetaMin : ((p.thetaMax + 45) % 90);
      const minVal = Number.isFinite(p.fitMinIntensity) ? p.fitMinIntensity : (summary?.minIntensity ?? 0);
      return [
        { value: Number(Math.max(0, minVal).toFixed(2)), angle: Number(minAngle.toFixed(1)), label: 'Imin' },
        { value: Number(Math.max(0, p.fitMaxIntensity).toFixed(2)), angle: Number(p.thetaMax.toFixed(1)), label: 'Imax' }
      ];
    }
    if (fitResult?.denseFitCurve?.length) {
      const fitPoints = fitResult.denseFitCurve
        .map(([angle, value]) => ({ angle, value: Number(value) }))
        .filter(point => Number.isFinite(point.angle) && Number.isFinite(point.value));
      if (fitPoints.length) {
        const minPoint = fitPoints.reduce((a, b) => b.value < a.value ? b : a);
        const maxPoint = fitPoints.reduce((a, b) => b.value > a.value ? b : a);
        return [
          { value: Number(Math.max(0, minPoint.value).toFixed(2)), angle: Number(minPoint.angle.toFixed(1)), label: 'Imin' },
          { value: Number(Math.max(0, maxPoint.value).toFixed(2)), angle: Number(maxPoint.angle.toFixed(1)), label: 'Imax' }
        ];
      }
    }
    return [
      { value: Number(summary.minIntensity.toFixed(2)), angle: Number(summary.minAngle.toFixed(1)), label: 'Imin' },
      { value: Number(summary.maxIntensity.toFixed(2)), angle: Number(summary.maxAngle.toFixed(1)), label: 'Imax' }
    ].filter(item => Number.isFinite(item.value) && item.value >= 0);
  }

  getDolpReferenceRings(summary, fitResult) {
    return this.getDolpExtrema(summary, fitResult);
  }

  resize() {
    if (this.resizeRafId) cancelAnimationFrame(this.resizeRafId);
    this.resizeRafId = requestAnimationFrame(() => {
      [this.polarDomId, this.cartesianDomId, this.baselineDomId, this.residualDomId, this.unifiedDomId].forEach(id => {
        if (!id) return;
        const dom = this.getDom(id);
        if (dom && dom.offsetParent !== null) { // 仅当元素处于可见布局中时 resize
          const inst = echarts.getInstanceByDom(dom);
          if (inst && !inst.isDisposed()) {
            try { inst.resize(); } catch (e) {}
          }
        }
      });
    });
  }

  setJournalTheme(theme) {
    this.journalTheme = theme;
    this.render();
  }

  setPolarAxisConfig(cfg) {
    this.polarAxisConfig = { ...this.polarAxisConfig, ...cfg };
    this.render();
  }

  setShowTheoreticalFit(val) {
    this.showTheoreticalFit = val;
    this.render();
  }

  updateData(parsedData) {
    this.currentData = parsedData;
    if (!parsedData?.stats) {
      this.clearCharts();
      return;
    }
    this.render();
  }

  clearCharts() {
    [this.polarDomId, this.cartesianDomId, this.baselineDomId, this.residualDomId, this.unifiedDomId].forEach(id => {
      if (!id) return;
      const dom = this.getDom(id);
      const chart = dom && window.echarts ? echarts.getInstanceByDom(dom) : null;
      if (chart && !chart.isDisposed()) chart.clear();
    });
  }

  setDisplayMode(mode) {
    this.displayMode = mode;
    this.render();
  }

  setFilterConfig(config) {
    this.filterConfig = { ...this.filterConfig, ...config };
    this.render();
  }

  setErrorType(type) {
    this.errorType = type;
    this.render();
  }

  setRadiusZeroBased(val) {
    this.radiusZeroBased = val;
    this.render();
  }

  setGroupVisibility(visibility) {
    this.groupVisibility = { ...this.groupVisibility, ...visibility };
  }

  setGroupVisibilityChangeHandler(handler) {
    this.groupVisibilityChangeHandler = typeof handler === 'function' ? handler : null;
  }

  legendSelection(legendNames, groups = []) {
    return Object.fromEntries(legendNames.map(name => {
      const group = groups.find(g => g.name === name);
      return [name, group ? this.groupVisibility[group.id] !== false : this.legendVisibility[name] !== false];
    }));
  }

  bindLegendInteraction(chart, groups = []) {
    chart.off('legendselectchanged');
    chart.on('legendselectchanged', (event) => {
      const previouslyVisibleGroup = groups.find(group => this.groupVisibility[group.id] !== false);
      const nextLegendVisibility = { ...this.legendVisibility, ...event.selected };
      const nextGroupVisibility = { ...this.groupVisibility };
      let groupChanged = false;

      groups.forEach(group => {
        if (!Object.prototype.hasOwnProperty.call(event.selected, group.name)) return;
        const next = event.selected[group.name] !== false;
        if (nextGroupVisibility[group.id] !== next) {
          nextGroupVisibility[group.id] = next;
          groupChanged = true;
        }
      });

      // A statistical fit requires at least one data group. Keep the final group enabled.
      if (groups.length && !groups.some(group => nextGroupVisibility[group.id] !== false)) {
        const restored = previouslyVisibleGroup || groups[0];
        nextGroupVisibility[restored.id] = true;
        nextLegendVisibility[restored.name] = true;
        this.groupVisibility = nextGroupVisibility;
        this.legendVisibility = nextLegendVisibility;
        this.render();
        return;
      }

      this.groupVisibility = nextGroupVisibility;
      this.legendVisibility = nextLegendVisibility;
      if (groupChanged && this.groupVisibilityChangeHandler) {
        this.groupVisibilityChangeHandler({ ...this.groupVisibility });
      } else {
        this.render();
      }
    });
  }

  render() {
    if (!this.currentData || !this.currentData.groups || !this.currentData.stats) return;

    const { groups, stats, rawBaselineResult, fitResult } = this.currentData;
    const reportable = this.currentData.qualityAudit?.claimLevel !== 'blocked';
    const { stepStats, summary } = stats;
    const palette = this.getPalette();

    let minVal = Infinity;
    let maxVal = -Infinity;
    stepStats.forEach(s => {
      const samples = (s.values || []).filter(Number.isFinite);
      const rawErr = this.errorType === 'sd' ? s.sd : (this.errorType === 'se' ? s.se : 0);
      const err = Number.isFinite(rawErr) ? rawErr : 0;
      minVal = Math.min(minVal, s.mean - err, ...samples);
      maxVal = Math.max(maxVal, s.mean + err, ...samples);
    });

    const valMargin = (maxVal - minVal) * 0.1 || 50;
    const rMin = this.radiusZeroBased ? 0 : Math.max(0, Math.floor(minVal - valMargin));
    const rMax = Math.ceil(maxVal + valMargin);

    const rawMeanList = stepStats.map(s => s.mean);
    const smoothedMeanList = FilterEngine.applyFilter(rawMeanList, this.filterConfig.type, this.filterConfig);

    // 渲染各个可见图表
    this.renderBaselineChart(rawBaselineResult);
    this.renderCartesian(stepStats, groups, smoothedMeanList, summary, fitResult, palette, reportable);
    this.renderPolarOnly(stepStats, groups, smoothedMeanList, summary, fitResult, palette, rMin, rMax, reportable);
    this.renderUnifiedComboChart(stepStats, groups, smoothedMeanList, summary, fitResult, palette, rMin, rMax, reportable);
    if (fitResult) {
      this.renderResidualChart(fitResult);
    }

    // 触发自适应尺寸校准
    this.resize();
  }

  renderPolarOnly(stepStats, groups, smoothedMeanList, summary, fitResult, palette, rMin, rMax, reportable = true) {
    this.setChartAccessibility(this.polarDomId, reportable ? '极坐标偏振强度分布及拟合图，详细数值见指标与报表标签页' : '质量门阻止结论的极坐标数据诊断图');
    const chart = this.getChartInstance(this.polarDomId);
    if (!chart) return;

    const polarSeries = [];
    const legendData = [];
    (reportable ? this.getDolpReferenceRings(summary, fitResult) : []).forEach(ref => {
      const isMax = ref.label === 'Imax';
      polarSeries.push({
        name: `Indicator ${ref.label} reference`, type: 'line', coordinateSystem: 'polar',
        showSymbol: false, silent: true, data: Array.from({ length: 37 }, (_, i) => [ref.value, i * 10]),
        lineStyle: { color: isMax ? (this.journalTheme === 'dark_lab' ? '#f87171' : '#dc2626') : '#64748b', width: isMax ? 1.5 : 1.2, type: 'dashed', opacity: isMax ? 0.75 : 0.65 },
        markPoint: {
          silent: true,
          symbol: 'circle',
          symbolSize: isMax ? 9 : 7,
          itemStyle: { color: isMax ? '#dc2626' : '#2563eb' },
          label: {
            show: true,
            formatter: isMax
              ? `拟合最大值 Imax = ${ref.value}\n【θmax = ${ref.angle}°】`
              : `${ref.label} = ${ref.value}\n(θ = ${ref.angle}°)`,
            position: isMax ? 'top' : 'right',
            fontSize: isMax ? 10.5 : 9.5,
            fontWeight: isMax ? 'bold' : 'normal',
            color: isMax ? (this.journalTheme === 'dark_lab' ? '#fca5a5' : '#b91c1c') : '#475569',
            backgroundColor: this.journalTheme === 'dark_lab' ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.9)',
            borderColor: isMax ? '#dc2626' : '#94a3b8',
            borderWidth: 1,
            borderRadius: 4,
            padding: [2, 5]
          },
          data: [{ coord: [ref.value, ref.angle] }]
        },
        z: isMax ? 9 : 0
      });

      // 拟合最大值方向的极坐标高亮射线
      if (isMax && Number.isFinite(ref.angle)) {
        polarSeries.push({
          name: `拟合最大值偏角 θmax (${ref.angle}°)`,
          type: 'line',
          coordinateSystem: 'polar',
          data: [[0, ref.angle], [rMax * 1.03, ref.angle]],
          lineStyle: { color: this.journalTheme === 'dark_lab' ? '#f87171' : '#dc2626', width: 2, type: 'dashed' },
          showSymbol: false,
          silent: true,
          z: 8
        });
      }
    });

    // 误差阴影带
    if (this.errorType !== 'none' && (this.displayMode === 'all' || this.displayMode === 'mean_error')) {
      const upperData = [];
      const lowerData = [];

      stepStats.forEach((s) => {
        const err = Number.isFinite(this.errorType === 'sd' ? s.sd : s.se) ? (this.errorType === 'sd' ? s.sd : s.se) : 0;
        const up = s.mean + err;
        const low = Math.max(0, s.mean - err);
        upperData.push([up, s.relAngle]);
        lowerData.push([low, s.relAngle]);
      });
      if (upperData.length > 0) {
        upperData.push([upperData[0][0], 360]);
        lowerData.push([lowerData[0][0], 360]);
      }

      polarSeries.push({
        name: this.errorType === 'sd' ? '均值 - 标准差 (下界)' : '均值 - 标准误 (下界)',
        type: 'line',
        coordinateSystem: 'polar',
        smooth: 0.3,
        showSymbol: false,
        lineStyle: { opacity: 0 },
        data: lowerData,
        stack: 'error-band',
        silent: true,
        z: 1
      });

      polarSeries.push({
        name: this.errorType === 'sd' ? '均值 ± 标准差 (误差区)' : '均值 ± 标准误 (误差区)',
        type: 'line',
        coordinateSystem: 'polar',
        smooth: 0.3,
        showSymbol: false,
        lineStyle: { opacity: 0 },
        areaStyle: { color: palette.errArea },
        data: upperData.map((pt, i) => [pt[0] - lowerData[i][0], pt[1]]),
        stack: 'error-band',
        silent: true,
        z: 2
      });
      legendData.push(this.errorType === 'sd' ? '均值 ± 标准差 (误差区)' : '均值 ± 标准误 (误差区)');
    }

    groups.forEach((g, gIdx) => {
      const showThisGroup = (this.displayMode === 'all') || (this.displayMode === g.id);
      if (showThisGroup) {
        const linePts = g.points.map(p => [p.y, p.relAngle]);
        if (linePts.length > 0) linePts.push([linePts[0][0], 360]);

        const gColors = [palette.g1, palette.g2, palette.g3];
        legendData.push(g.name);
        polarSeries.push({
          name: g.name,
          type: 'line',
          coordinateSystem: 'polar',
          symbol: 'circle',
          symbolSize: 6,
          showSymbol: true,
          itemStyle: { color: gColors[gIdx] || g.color },
          lineStyle: { width: 1.5, type: 'dashed', opacity: 0.75 },
          data: linePts,
          z: 3
        });
      }
    });

    const showMean = (this.displayMode === 'all' || this.displayMode === 'mean_error');
    if (showMean) {
      const meanPts = stepStats.map(s => [s.mean, s.relAngle]);
      if (meanPts.length > 0) meanPts.push([meanPts[0][0], 360]);

      legendData.push('均值 (Mean)');
      polarSeries.push({
        name: '均值 (Mean)',
        type: 'line',
        coordinateSystem: 'polar',
        symbol: 'diamond',
        symbolSize: 7,
        showSymbol: true,
        itemStyle: { color: palette.mean },
        lineStyle: { width: 2.6 },
        data: meanPts,
        z: 5
      });
    }

    if (this.filterConfig.type !== 'none') {
      let smoothPts = [];
      if (this.filterConfig.enableInterpolation) {
        const ptsForSpline = stepStats.map((s, i) => ({ angle: s.relAngle, y: smoothedMeanList[i] }));
        const dense = FilterEngine.periodicSplineInterpolate(ptsForSpline, 360);
        smoothPts = dense.map(d => [d[1], d[0]]);
      } else {
        smoothPts = stepStats.map((s, i) => [smoothedMeanList[i], s.relAngle]);
        if (smoothPts.length > 0) smoothPts.push([smoothPts[0][0], 360]);
      }

      legendData.push('平滑拟合曲线');
      polarSeries.push({
        name: '平滑拟合曲线',
        type: 'line',
        coordinateSystem: 'polar',
        smooth: true,
        showSymbol: false,
        itemStyle: { color: palette.smooth },
        lineStyle: { width: 2.8 },
        data: smoothPts,
        z: 6
      });
    }

    if (this.showTheoreticalFit && fitResult && fitResult.denseFitCurve) {
      const fitPts = fitResult.denseFitCurve.map(pt => [pt[1], pt[0]]);
      legendData.push('马吕斯理论拟合 (Malus Fit)');
      polarSeries.push({
        name: '马吕斯理论拟合 (Malus Fit)',
        type: 'line',
        coordinateSystem: 'polar',
        smooth: true,
        showSymbol: false,
        itemStyle: { color: palette.fit },
        lineStyle: { width: 2.2, type: 'dotted' },
        data: fitPts,
        z: 7
      });
    }

    const pinnedList = Array.isArray(this.currentData?.pinnedComparisons) ? this.currentData.pinnedComparisons : [];
    for (const cmp of pinnedList) {
      if (!Array.isArray(cmp.fitCurve) || !cmp.fitCurve.length) continue;
      legendData.push(cmp.name);
      polarSeries.push({
        name: cmp.name,
        type: 'line',
        coordinateSystem: 'polar',
        smooth: true,
        showSymbol: false,
        itemStyle: { color: cmp.color || '#0891b2' },
        lineStyle: { width: 2.0, type: 'dashed', opacity: 0.85 },
        data: cmp.fitCurve.map(pt => [pt[1], pt[0]]),
        z: 6
      });
    }

    const dolpDisplay = reportable ? (fitResult ? fitResult.params.dolpPercent : summary.dolpEmpiricalPercent) : '不可报告';
    const isDark = this.journalTheme === 'dark_lab';
    const axisLabelColor = isDark ? '#cbd5e1' : '#334155';
    const subTextColor = isDark ? '#94a3b8' : '#64748b';

    const polarOption = {
      title: {
        text: '1/2波片偏振极坐标空间分布图 (Polar Intensity Distribution)',
        subtext: reportable
          ? `调制度代理: ${dolpDisplay ?? '—'}% | Imin/Imax 参考环 | 消光比: ${DataParser.display(summary.extinctionRatio)} (${DataParser.display(summary.extinctionRatioDB)} dB) | 拟合最大值偏角 θmax: ${fitResult ? DataParser.display(fitResult.params.thetaMax ?? fitResult.params.theta0) : (summary ? summary.maxAngle : '-')}° | 拟合 R²: ${fitResult ? fitResult.params.rSquaredPercent : '-'}%`
          : '质量门已阻止物理指标输出；曲线仅供数据诊断',
        left: 'center',
        top: 6,
        textStyle: { fontSize: 13, fontWeight: '700', color: palette.text },
        subtextStyle: { fontSize: 10.5, color: subTextColor }
      },
      tooltip: { trigger: 'axis', axisPointer: { type: 'cross' } },
      legend: {
        bottom: 6,
        data: legendData,
        selected: this.legendSelection(legendData, groups),
        itemGap: 10,
        textStyle: { fontSize: 10.5, color: palette.text }
      },
      polar: {
        center: ['50%', '51%'],
        radius: ['6%', '70%']
      },
      angleAxis: {
        type: 'value',
        startAngle: this.polarAxisConfig.startAngle,
        clockwise: this.polarAxisConfig.clockwise,
        min: 0, max: 360,
        interval: this.polarAxisConfig.interval,
        axisLabel: {
          formatter: '{value}°',
          fontSize: 10.5,
          fontWeight: '600',
          color: axisLabelColor
        },
        splitLine: { lineStyle: { color: 'rgba(128, 128, 128, 0.25)', type: 'dashed' } }
      },
      radiusAxis: {
        min: rMin, max: rMax,
        axisLabel: {
          formatter: (v) => Math.round(v),
          fontSize: 9.5,
          fontFamily: 'monospace',
          color: subTextColor
        },
        splitLine: { lineStyle: { color: 'rgba(128, 128, 128, 0.2)' } }
      },
      series: polarSeries
    };

    chart.setOption(polarOption, true);
    this.bindLegendInteraction(chart, groups);
  }

  renderCartesian(stepStats, groups, smoothedMeanList, summary, fitResult, palette, reportable = true) {
    this.setChartAccessibility(this.cartesianDomId, reportable ? '角度与光强直角坐标响应图，详细数值见指标与报表标签页' : '质量门阻止结论的直角坐标数据诊断图');
    const chart = this.getChartInstance(this.cartesianDomId);
    if (!chart) return;

    const angles = stepStats.map(s => `${s.relAngle}°`);
    const cartesianSeries = [];
    const legendList = [];
    const gColors = [palette.g1, palette.g2, palette.g3];

    groups.forEach((g, idx) => {
      const showThisGroup = (this.displayMode === 'all') || (this.displayMode === g.id);
      if (!showThisGroup) return;
      const pts = g.points.map(p => p.y);
      legendList.push(g.name);
      cartesianSeries.push({
        name: g.name,
        type: 'line',
        data: pts,
        symbol: 'circle',
        symbolSize: 5,
        lineStyle: { width: 1.5, type: 'dashed', opacity: 0.8 },
        itemStyle: { color: gColors[idx] || g.color }
      });
    });

    if (reportable) {
      const extrema = this.getDolpExtrema(summary, fitResult);
      const angleLabels = new Set(angles);
      const extremaWithAxisAngle = extrema.map(ref => {
        const nearest = stepStats.length ? stepStats.reduce((best, point) =>
          Math.abs(point.relAngle - ref.angle) < Math.abs(best.relAngle - ref.angle) ? point : best, stepStats[0]) : null;
        return { ...ref, axisAngle: nearest ? nearest.relAngle : ref.angle };
      });
      const guideData = extremaWithAxisAngle.flatMap(ref => {
        const angleLabel = `${ref.axisAngle}°`;
        const isMax = ref.label === 'Imax';
        return [
          {
            yAxis: ref.value,
            lineStyle: { color: isMax ? '#dc2626' : '#2563eb', type: 'dashed', width: isMax ? 1.5 : 1.2 },
            label: {
              show: true,
              formatter: isMax ? `拟合最大值 Imax = ${ref.value}` : `${ref.label} = ${ref.value}`,
              position: 'insideEndTop',
              fontWeight: isMax ? 'bold' : 'normal',
              color: isMax ? '#b91c1c' : '#2563eb'
            }
          },
          ...(angleLabels.has(angleLabel) ? [{
            xAxis: angleLabel,
            lineStyle: { color: isMax ? '#dc2626' : '#2563eb', type: 'dashed', width: isMax ? 1.5 : 1.2 },
            label: {
              show: true,
              formatter: isMax ? `最大值偏角\nθmax = ${ref.angle}°` : `θ = ${ref.angle}°`,
              position: 'insideEndTop',
              fontWeight: isMax ? 'bold' : 'normal',
              color: isMax ? '#b91c1c' : '#2563eb'
            }
          }] : [])
        ];
      });
      cartesianSeries.push({
        name: 'DoLP 极值引导线',
        type: 'line',
        data: [],
        silent: true,
        markLine: { silent: true, symbol: 'none', data: guideData },
        markPoint: {
          silent: true,
          symbol: 'circle',
          symbolSize: 9,
          data: extremaWithAxisAngle
            .filter(ref => angleLabels.has(`${ref.axisAngle}°`))
            .map(ref => {
              const isMax = ref.label === 'Imax';
              return {
                coord: [`${ref.axisAngle}°`, ref.value],
                value: `${ref.label} = ${ref.value}`,
                itemStyle: { color: isMax ? '#dc2626' : '#2563eb' },
                label: {
                  show: true,
                  formatter: isMax
                    ? `拟合最大值: ${ref.value}\n【θmax = ${ref.angle}°】`
                    : `${ref.label} = ${ref.value}\n(θ = ${ref.angle}°)`,
                  position: isMax ? 'top' : 'bottom',
                  color: isMax ? (this.journalTheme === 'dark_lab' ? '#fca5a5' : '#b91c1c') : '#334155',
                  fontWeight: isMax ? 'bold' : 'normal',
                  fontSize: 10.5,
                  backgroundColor: this.journalTheme === 'dark_lab' ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.9)',
                  borderColor: isMax ? '#dc2626' : '#94a3b8',
                  borderWidth: 1,
                  borderRadius: 4,
                  padding: [2, 5]
                }
              };
            })
        },
        z: 10
      });
    }

    const showMean = (this.displayMode === 'all' || this.displayMode === 'mean_error');
    if (showMean) {
      legendList.push('均值 (Mean)');
      cartesianSeries.push({
        name: '均值 (Mean)',
        type: 'line',
        data: stepStats.map(s => s.mean),
        symbol: 'diamond',
        symbolSize: 6,
        lineStyle: { width: 2.5 },
        itemStyle: { color: palette.mean }
      });
    }

    if (this.filterConfig.type !== 'none') {
      legendList.push('平滑拟合');
      cartesianSeries.push({
        name: '平滑拟合',
        type: 'line',
        data: smoothedMeanList,
        smooth: true,
        symbol: 'none',
        lineStyle: { width: 2.5 },
        itemStyle: { color: palette.smooth }
      });
    }

    if (this.showTheoreticalFit && fitResult) {
      legendList.push('马吕斯理论拟合');
      const fitLineAtSteps = stepStats.map(st => {
        const rad = (st.relAngle * Math.PI) / 180;
        const c = fitResult.params.coeffs;
        return Number((c.A0 + c.A4 * Math.cos(4 * rad) + c.B4 * Math.sin(4 * rad) + c.A2 * Math.cos(2 * rad) + c.B2 * Math.sin(2 * rad)).toFixed(2));
      });

      cartesianSeries.push({
        name: '马吕斯理论拟合',
        type: 'line',
        data: fitLineAtSteps,
        smooth: true,
        symbol: 'none',
        lineStyle: { width: 2.2, type: 'dotted' },
        itemStyle: { color: palette.fit }
      });
    }

    const dolpDisplay = reportable ? (fitResult ? fitResult.params.dolpPercent : summary.dolpEmpiricalPercent) : '不可报告';
    const isDark = this.journalTheme === 'dark_lab';
    const axisLabelColor = isDark ? '#cbd5e1' : '#334155';
    const subTextColor = isDark ? '#94a3b8' : '#64748b';

    const cartesianOption = {
      title: {
        text: '直角坐标角度-光强响应曲线 (Cartesian Plot)',
        subtext: reportable ? `调制度代理: ${dolpDisplay ?? '—'}% | 拟合最大值偏角 θmax: ${fitResult ? DataParser.display(fitResult.params.thetaMax ?? fitResult.params.theta0) : (summary ? summary.maxAngle : '-')}° | 消光比: ${DataParser.display(summary.extinctionRatio)} | 调制度: ${DataParser.display(summary.modulationPercent)}%` : '质量门已阻止物理指标输出；曲线仅供数据诊断',
        left: 'center',
        top: 8,
        textStyle: { fontSize: 13, fontWeight: '700', color: palette.text },
        subtextStyle: { fontSize: 10, color: subTextColor, lineHeight: 16 }
      },
      tooltip: { trigger: 'axis', axisPointer: { type: 'cross' } },
      // Keep the metric subtitle and the series legend in separate rows.
      legend: { top: 54, data: legendList, selected: this.legendSelection(legendList, groups), itemGap: 12, textStyle: { fontSize: 10, color: palette.text } },
      grid: { left: '6%', right: '4%', bottom: '12%', top: 88, containLabel: true },
      xAxis: { type: 'category', data: angles, name: '相对角度', nameTextStyle: { color: axisLabelColor }, axisLabel: { interval: 2, rotate: 25, fontSize: 10, color: axisLabelColor } },
      yAxis: { type: 'value', name: '光强 (Counts)', nameTextStyle: { color: axisLabelColor }, axisLabel: { color: axisLabelColor }, scale: !this.radiusZeroBased },
      series: cartesianSeries
    };

    chart.setOption(cartesianOption, true);
    this.bindLegendInteraction(chart, groups);
  }

  renderBaselineChart(baselineResult) {
    this.setChartAccessibility(this.baselineDomId, '原始强度、估计基线和处理后强度对照图');
    if (!baselineResult) return;
    const chart = this.getChartInstance(this.baselineDomId);
    if (!chart) return;

    const { rawPoints, baseline, subtracted, hasSubtracted } = baselineResult;
    const xLabels = rawPoints.map(p => `x:${p.rawX} (${p.angle}°)`);
    const rawYList = rawPoints.map(p => p.y);

    const series = [{
      name: '原始测量光强 (Raw Y)',
      type: 'line',
      data: rawYList,
      symbol: 'circle',
      symbolSize: 4,
      lineStyle: { width: 1.8, color: '#3b82f6' },
      itemStyle: { color: '#3b82f6' }
    }];
    const legend = ['原始测量光强 (Raw Y)'];

    if (hasSubtracted) {
      legend.push('估计背景基线 (Baseline)');
      legend.push('扣除背景后净光强 (Subtracted)');

      series.push({
        name: '估计背景基线 (Baseline)',
        type: 'line',
        data: baseline,
        smooth: true,
        symbol: 'none',
        lineStyle: { width: 2.2, color: '#ef4444', type: 'dashed' },
        itemStyle: { color: '#ef4444' }
      });

      series.push({
        name: '扣除背景后净光强 (Subtracted)',
        type: 'line',
        data: subtracted,
        symbol: 'circle',
        symbolSize: 4,
        lineStyle: { width: 2.2, color: '#10b981' },
        itemStyle: { color: '#10b981' },
        areaStyle: { color: 'rgba(16, 185, 129, 0.12)' }
      });
    }

    const palette = this.getPalette();
    const isDark = this.journalTheme === 'dark_lab';
    const axisLabelColor = isDark ? '#cbd5e1' : '#334155';

    const baselineOption = {
      title: { text: 'X-Y 坐标轴体系：原始数据、背景基线与扣除净信号预览', left: 'center', top: 6, textStyle: { fontSize: 13, fontWeight: '700', color: palette.text } },
      tooltip: { trigger: 'axis', axisPointer: { type: 'cross' } },
      legend: { top: 28, data: legend, selected: this.legendSelection(legend), textStyle: { fontSize: 10.5, color: palette.text } },
      grid: { left: '5%', right: '4%', bottom: '12%', top: '22%', containLabel: true },
      xAxis: { type: 'category', data: xLabels, name: 'X (物理角度)', nameTextStyle: { color: axisLabelColor }, axisLabel: { interval: 5, rotate: 25, fontSize: 10, color: axisLabelColor } },
      yAxis: { type: 'value', name: '光强数值', nameTextStyle: { color: axisLabelColor }, axisLabel: { color: axisLabelColor }, scale: true },
      series: series
    };

    chart.setOption(baselineOption, true);
    this.bindLegendInteraction(chart);
  }

  renderResidualChart(fitResult) {
    this.setChartAccessibility(this.residualDomId, '经验谐波拟合残差图');
    if (!fitResult) return;
    const chart = this.getChartInstance(this.residualDomId);
    if (!chart) return;

    const points = fitResult.fittedPoints;
    const xLabels = points.map(p => `${p.angle}°`);
    const residuals = points.map(p => p.residual);
    const rmse = fitResult.params.rmse;
    const outlierThreshold = 2.5 * (fitResult.params.residualSE ?? rmse);

    const resSeries = [
      {
        name: '拟合残差 (Residual)',
        type: 'bar',
        data: residuals.map(r => ({
          value: r,
          itemStyle: { color: Math.abs(r) > outlierThreshold ? '#ef4444' : '#3b82f6' }
        })),
        barWidth: '50%',
        markLine: {
          silent: true,
          symbol: 'none',
          data: [
            { yAxis: 0, lineStyle: { color: '#64748b', width: 1.5 } },
            { yAxis: outlierThreshold, lineStyle: { color: '#ef4444', type: 'dashed' }, label: { formatter: '+2.5σ 异常线' } },
            { yAxis: -outlierThreshold, lineStyle: { color: '#ef4444', type: 'dashed' }, label: { formatter: '-2.5σ 异常线' } }
          ]
        }
      }
    ];

    const palette = this.getPalette();
    const isDark = this.journalTheme === 'dark_lab';
    const axisLabelColor = isDark ? '#cbd5e1' : '#334155';

    const residualOption = {
      title: {
        text: `经验谐波拟合残差 (Residual Plot) - RMSE: ${DataParser.display(rmse)} | R²: ${fitResult.params.rSquaredPercent}% | 调制度代理: ${fitResult.params.dolpPercent ?? '—'}%`,
        left: 'center',
        top: 6,
        textStyle: { fontSize: 13, fontWeight: '700', color: palette.text }
      },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: '5%', right: '5%', bottom: '12%', top: '22%', containLabel: true },
      xAxis: { type: 'category', data: xLabels, name: '角度', nameTextStyle: { color: axisLabelColor }, axisLabel: { interval: 5, rotate: 25, fontSize: 10, color: axisLabelColor } },
      yAxis: { type: 'value', name: '残差 (Counts)', nameTextStyle: { color: axisLabelColor }, axisLabel: { color: axisLabelColor } },
      series: resSeries
    };

    chart.setOption(residualOption, true);
  }

  renderUnifiedComboChart(stepStats, groups, smoothedMeanList, summary, fitResult, palette, rMin, rMax, reportable = true) {
    this.setChartAccessibility(this.unifiedDomId, reportable ? '极坐标与直角坐标联合偏振响应图' : '质量门阻止结论的联合数据诊断图');
    const chart = this.getChartInstance(this.unifiedDomId);
    if (!chart) return;

    const angles = stepStats.map(s => `${s.relAngle}°`);
    const gColors = [palette.g1, palette.g2, palette.g3];
    const legendList = [];
    const comboSeries = [];

    (reportable ? this.getDolpReferenceRings(summary, fitResult) : []).forEach(ref => {
      const isMax = ref.label === 'Imax';
      comboSeries.push({
        name: `DoLP ${ref.label} reference`, type: 'line', coordinateSystem: 'polar', polarIndex: 0,
        showSymbol: false, silent: true, data: Array.from({ length: 37 }, (_, i) => [ref.value, i * 10]),
        lineStyle: { color: isMax ? '#dc2626' : '#94a3b8', width: isMax ? 1.5 : 1, type: 'dashed', opacity: isMax ? 0.75 : 0.5 },
        markPoint: {
          silent: true,
          symbol: 'circle',
          symbolSize: isMax ? 8 : 6,
          itemStyle: { color: isMax ? '#dc2626' : '#2563eb' },
          label: {
            show: true,
            formatter: isMax ? `θmax = ${ref.angle}°\n(${ref.value})` : `${ref.label} = ${ref.value}`,
            position: 'top',
            fontSize: 9.5,
            color: isMax ? '#b91c1c' : '#475569'
          },
          data: [{ coord: [ref.value, ref.angle] }]
        },
        z: isMax ? 8 : 0
      });
    });

    if (this.errorType !== 'none' && (this.displayMode === 'all' || this.displayMode === 'mean_error')) {
      const upperData = [];
      const lowerData = [];
      stepStats.forEach(s => {
        const rawErr = this.errorType === 'sd' ? s.sd : s.se;
        const err = Number.isFinite(rawErr) ? rawErr : 0;
        upperData.push([s.mean + err, s.relAngle]);
        lowerData.push([Math.max(0, s.mean - err), s.relAngle]);
      });
      if (upperData.length > 0) {
        upperData.push([upperData[0][0], 360]);
        lowerData.push([lowerData[0][0], 360]);
      }

      comboSeries.push({
        name: '均值误差下界',
        type: 'line',
        coordinateSystem: 'polar',
        polarIndex: 0,
        smooth: 0.3,
        showSymbol: false,
        lineStyle: { opacity: 0 },
        data: lowerData,
        stack: 'combo-err',
        silent: true,
        z: 1
      });

      comboSeries.push({
        name: '误差阴影带',
        type: 'line',
        coordinateSystem: 'polar',
        polarIndex: 0,
        smooth: 0.3,
        showSymbol: false,
        lineStyle: { opacity: 0 },
        areaStyle: { color: palette.errArea },
        data: upperData.map((pt, i) => [pt[0] - lowerData[i][0], pt[1]]),
        stack: 'combo-err',
        silent: true,
        z: 2
      });
    }

    groups.forEach((g, idx) => {
      const showThisGroup = (this.displayMode === 'all') || (this.displayMode === g.id);
      if (!showThisGroup) return;
      legendList.push(g.name);
      const polarPts = g.points.map(p => [p.y, p.relAngle]);
      if (polarPts.length > 0) polarPts.push([polarPts[0][0], 360]);

      comboSeries.push({
        name: g.name,
        type: 'line',
        coordinateSystem: 'polar',
        polarIndex: 0,
        symbol: 'circle',
        symbolSize: 5,
        lineStyle: { width: 1.5, type: 'dashed', opacity: 0.8 },
        itemStyle: { color: gColors[idx] || g.color },
        data: polarPts,
        z: 3
      });

      comboSeries.push({
        name: g.name,
        type: 'line',
        coordinateSystem: 'cartesian2d',
        xAxisIndex: 0,
        yAxisIndex: 0,
        symbol: 'circle',
        symbolSize: 4,
        lineStyle: { width: 1.5, type: 'dashed', opacity: 0.8 },
        itemStyle: { color: gColors[idx] || g.color },
        data: g.points.map(p => p.y),
        z: 3
      });
    });

    const showMean = (this.displayMode === 'all' || this.displayMode === 'mean_error');
    if (showMean) {
      legendList.push('均值 (Mean)');
      const polarMeanPts = stepStats.map(s => [s.mean, s.relAngle]);
      if (polarMeanPts.length > 0) polarMeanPts.push([polarMeanPts[0][0], 360]);

      comboSeries.push({
        name: '均值 (Mean)',
        type: 'line',
        coordinateSystem: 'polar',
        polarIndex: 0,
        symbol: 'diamond',
        symbolSize: 6,
        lineStyle: { width: 2.2 },
        itemStyle: { color: palette.mean },
        data: polarMeanPts,
        z: 5
      });

      comboSeries.push({
        name: '均值 (Mean)',
        type: 'line',
        coordinateSystem: 'cartesian2d',
        xAxisIndex: 0,
        yAxisIndex: 0,
        symbol: 'diamond',
        symbolSize: 5,
        lineStyle: { width: 2.2 },
        itemStyle: { color: palette.mean },
        data: stepStats.map(s => s.mean),
        z: 5
      });
    }

    if (this.filterConfig.type !== 'none') {
      legendList.push('平滑拟合');
      let polarSmoothPts = [];
      if (this.filterConfig.enableInterpolation) {
        const ptsForSpline = stepStats.map((s, i) => ({ angle: s.relAngle, y: smoothedMeanList[i] }));
        const dense = FilterEngine.periodicSplineInterpolate(ptsForSpline, 360);
        polarSmoothPts = dense.map(d => [d[1], d[0]]);
      } else {
        polarSmoothPts = stepStats.map((s, i) => [smoothedMeanList[i], s.relAngle]);
        if (polarSmoothPts.length > 0) polarSmoothPts.push([polarSmoothPts[0][0], 360]);
      }

      comboSeries.push({
        name: '平滑拟合',
        type: 'line',
        coordinateSystem: 'polar',
        polarIndex: 0,
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 2.5 },
        itemStyle: { color: palette.smooth },
        data: polarSmoothPts,
        z: 6
      });

      comboSeries.push({
        name: '平滑拟合',
        type: 'line',
        coordinateSystem: 'cartesian2d',
        xAxisIndex: 0,
        yAxisIndex: 0,
        smooth: true,
        symbol: 'none',
        lineStyle: { width: 2.5 },
        itemStyle: { color: palette.smooth },
        data: smoothedMeanList,
        z: 6
      });
    }

    if (this.showTheoreticalFit && fitResult) {
      legendList.push('马吕斯理论拟合');
      if (fitResult.denseFitCurve) {
        comboSeries.push({
          name: '马吕斯理论拟合',
          type: 'line',
          coordinateSystem: 'polar',
          polarIndex: 0,
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 2.0, type: 'dotted' },
          itemStyle: { color: palette.fit },
          data: fitResult.denseFitCurve.map(pt => [pt[1], pt[0]]),
          z: 7
        });
      }

      const fitLineAtSteps = stepStats.map(st => {
        const rad = (st.relAngle * Math.PI) / 180;
        const c = fitResult.params.coeffs;
        return Number((c.A0 + c.A4 * Math.cos(4 * rad) + c.B4 * Math.sin(4 * rad) + c.A2 * Math.cos(2 * rad) + c.B2 * Math.sin(2 * rad)).toFixed(2));
      });

      comboSeries.push({
        name: '马吕斯理论拟合',
        type: 'line',
        coordinateSystem: 'cartesian2d',
        xAxisIndex: 0,
        yAxisIndex: 0,
        smooth: true,
        symbol: 'none',
        lineStyle: { width: 2.0, type: 'dotted' },
        itemStyle: { color: palette.fit },
        data: fitLineAtSteps,
        z: 7
      });
    }

    const dolpDisplay = reportable ? (fitResult ? fitResult.params.dolpPercent : summary.dolpEmpiricalPercent) : '不可报告';
    const isDark = this.journalTheme === 'dark_lab';
    const axisLabelColor = isDark ? '#cbd5e1' : '#334155';
    const subTextColor = isDark ? '#94a3b8' : '#64748b';

    const comboOption = {
      title: [
        {
          text: reportable ? `极坐标花样 (调制度代理: ${dolpDisplay ?? '—'}%)` : '极坐标花样（仅诊断）',
          left: '26%',
          top: 10,
          textAlign: 'center',
          textStyle: { fontSize: 12.5, fontWeight: '700', color: palette.text }
        },
        {
          text: reportable ? `直角坐标角度展开 (ER: ${DataParser.display(summary.extinctionRatio)})` : '直角坐标展开（不可报告）',
          left: '74%',
          top: 10,
          textAlign: 'center',
          textStyle: { fontSize: 12.5, fontWeight: '700', color: palette.text }
        }
      ],
      tooltip: { trigger: 'axis', axisPointer: { type: 'cross' } },
      legend: {
        bottom: 6,
        data: legendList,
        selected: this.legendSelection(legendList, groups),
        textStyle: { fontSize: 10.5, color: palette.text }
      },
      polar: {
        center: ['26%', '52%'],
        radius: ['6%', '68%']
      },
      angleAxis: {
        polarIndex: 0,
        type: 'value',
        startAngle: this.polarAxisConfig.startAngle,
        clockwise: this.polarAxisConfig.clockwise,
        min: 0, max: 360,
        interval: this.polarAxisConfig.interval,
        axisLabel: { formatter: '{value}°', fontSize: 10, color: axisLabelColor },
        splitLine: { lineStyle: { color: 'rgba(128, 128, 128, 0.25)', type: 'dashed' } }
      },
      radiusAxis: {
        polarIndex: 0,
        min: rMin, max: rMax,
        axisLabel: { formatter: (v) => Math.round(v), fontSize: 9, fontFamily: 'monospace', color: subTextColor },
        splitLine: { lineStyle: { color: 'rgba(128, 128, 128, 0.2)' } }
      },
      grid: {
        left: '54%',
        right: '4%',
        top: '16%',
        bottom: '16%',
        containLabel: true
      },
      xAxis: {
        gridIndex: 0,
        type: 'category',
        data: angles,
        name: '相对角度',
        nameTextStyle: { color: axisLabelColor },
        axisLabel: { interval: 3, rotate: 25, fontSize: 9, color: axisLabelColor }
      },
      yAxis: {
        gridIndex: 0,
        type: 'value',
        name: '光强 (Counts)',
        nameTextStyle: { color: axisLabelColor },
        axisLabel: { color: axisLabelColor },
        scale: !this.radiusZeroBased
      },
      series: comboSeries
    };

    chart.setOption(comboOption, true);
    this.bindLegendInteraction(chart, groups);
  }

  renderChartToSvgDataUrl(targetChart, backgroundColor = '#ffffff') {
    if (!targetChart || targetChart.isDisposed() || !window.echarts) return '';
    const width = Math.max(640, targetChart.getWidth() || 880);
    const height = Math.max(480, targetChart.getHeight() || 600);
    const offscreenDom = document.createElement('div');
    offscreenDom.style.width = `${width}px`;
    offscreenDom.style.height = `${height}px`;
    offscreenDom.style.position = 'absolute';
    offscreenDom.style.left = '-9999px';
    offscreenDom.style.top = '-9999px';
    document.body.appendChild(offscreenDom);

    let svgChart = null;
    try {
      svgChart = echarts.init(offscreenDom, null, { renderer: 'svg', width, height });
      const option = { ...targetChart.getOption(), backgroundColor, animation: false };
      svgChart.setOption(option, true);
      if (typeof svgChart.renderToSVGString === 'function') {
        const svgStr = svgChart.renderToSVGString();
        return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svgStr)}`;
      }
      return svgChart.getDataURL({ type: 'svg', backgroundColor });
    } finally {
      if (svgChart) {
        try { svgChart.dispose(); } catch (e) {}
      }
      if (offscreenDom.parentNode) {
        offscreenDom.parentNode.removeChild(offscreenDom);
      }
    }
  }

  async exportImage(chartType = 'polar', format = 'png', pixelRatio = 3) {
    if (chartType === 'overlay') {
      if (window.app?.overlayManager) {
        await window.app.overlayManager.exportOverlayImage({ format: format === 'svg' ? 'png' : format, scale: pixelRatio });
      }
      return;
    }

    if (chartType === 'dual') {
      const pChart = this.getChartInstance(this.polarDomId);
      const bChart = this.getChartInstance(this.baselineDomId);
      await this.exportDualStitchedImage(pChart, bChart, format, pixelRatio);
      return;
    }

    let targetDomId = this.polarDomId;
    if (chartType === 'cartesian') targetDomId = this.cartesianDomId;
    if (chartType === 'baseline') targetDomId = this.baselineDomId;
    if (chartType === 'residual') targetDomId = this.residualDomId;
    if (chartType === 'unified') targetDomId = this.unifiedDomId;

    const targetChart = this.getChartInstance(targetDomId);
    if (!targetChart || targetChart.isDisposed()) return;

    try {
      const bg = this.journalTheme === 'dark_lab' ? '#0f172a' : '#ffffff';
      const url = format === 'svg'
        ? this.renderChartToSvgDataUrl(targetChart, bg)
        : targetChart.getDataURL({
            type: 'png',
            pixelRatio: pixelRatio,
            backgroundColor: bg
          });
      this.triggerDownload(url, `polarization_${chartType}_plot.${format}`);
    } catch (e) {
      console.error('导出图像异常:', e);
      window.workspaceRouter?.announce?.('导出图像失败，请重试。', true);
    }
  }


  async exportDualStitchedImage(chartA, chartB, format = 'png', pixelRatio = 3) {
    if (!chartA || !chartB || chartA.isDisposed() || chartB.isDisposed()) return;

    try {
      const bg = this.journalTheme === 'dark_lab' ? '#0f172a' : '#ffffff';
      if (format === 'svg') {
        const wA = Math.max(640, chartA.getWidth() || 640);
        const hA = Math.max(480, chartA.getHeight() || 520);
        const wB = Math.max(640, chartB.getWidth() || 640);
        const hB = Math.max(480, chartB.getHeight() || 520);
        const gap = 16;
        const totalW = wA + wB + gap;
        const totalH = Math.max(hA, hB);
        const urlA = this.renderChartToSvgDataUrl(chartA, bg);
        const urlB = this.renderChartToSvgDataUrl(chartB, bg);
        const combinedSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}"><rect width="100%" height="100%" fill="${bg}"/><image href="${urlA}" x="0" y="0" width="${wA}" height="${hA}"/><image href="${urlB}" x="${wA + gap}" y="0" width="${wB}" height="${hB}"/></svg>`;
        const svgDataUrl = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(combinedSvg)}`;
        this.triggerDownload(svgDataUrl, 'polarization_dual_comparison_plot.svg');
        return;
      }

      const urlA = chartA.getDataURL({ type: 'png', pixelRatio, backgroundColor: bg });
      const urlB = chartB.getDataURL({ type: 'png', pixelRatio, backgroundColor: bg });

      const imgA = new Image();
      const imgB = new Image();

      await Promise.all([
        new Promise((res, rej) => { imgA.onload = res; imgA.onerror = rej; imgA.src = urlA; }),
        new Promise((res, rej) => { imgB.onload = res; imgB.onerror = rej; imgB.src = urlB; })
      ]);

      const gap = 16 * pixelRatio;
      const canvas = document.createElement('canvas');
      canvas.width = imgA.width + imgB.width + gap;
      canvas.height = Math.max(imgA.height, imgB.height);

      const ctx = canvas.getContext('2d');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.drawImage(imgA, 0, 0);
      ctx.drawImage(imgB, imgA.width + gap, 0);

      const stitchedUrl = canvas.toDataURL(`image/${format}`);
      this.triggerDownload(stitchedUrl, `polarization_dual_comparison_plot.${format}`);
    } catch (e) {
      console.error('双联拼接导出异常:', e);
      window.workspaceRouter?.announce?.('双联图导出失败，请重试。', true);
    }
  }

  triggerDownload(dataUrl, filename) {
    const link = document.createElement('a');
    link.href = dataUrl;
    const source = this.currentData?.provenance?.source;
    const dot = filename.lastIndexOf('.');
    link.download = ExportNames.file(source?.fileName, filename.slice(0, dot), filename.slice(dot + 1), { simulated: source?.dataKind === 'simulation' });
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

if (typeof window !== 'undefined') {
  window.PolarChartManager = PolarChartManager;
}
