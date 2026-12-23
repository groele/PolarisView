/**
 * report-engine.js (Transparent Scientific Report Engine)
 * 科研实验分析报告生成器：质量门控、数据来源、处理配方、条件性指标与可复现信息
 */

class ReportEngine {
  /**
   * 生成专属高分辨率极坐标图表 DataURL
   */
  static async generateHighResPolarImage(appState) {
    if (!window.echarts || !appState || !appState.stats) return '';

    const offscreenDom = document.createElement('div');
    offscreenDom.style.width = '880px';
    offscreenDom.style.height = '600px';
    offscreenDom.style.position = 'absolute';
    offscreenDom.style.left = '-9999px';
    offscreenDom.style.top = '-9999px';
    document.body.appendChild(offscreenDom);

    let chart = null;
    try {
      chart = echarts.init(offscreenDom, null, {
        renderer: 'canvas',
        width: 880,
        height: 600
      });

      const { groups, activeGroups, stats, fitResult, qualityAudit } = appState;
      const reportable = qualityAudit?.claimLevel !== 'blocked';
      const reportGroups = Array.isArray(activeGroups) && activeGroups.length ? activeGroups : groups;
      const { stepStats } = stats;

      const palette = {
        g1: '#1d4ed8', g2: '#059669', g3: '#d97706', mean: '#dc2626', fit: '#7c3aed',
        smooth: '#2563eb', errArea: 'rgba(220, 38, 38, 0.12)'
      };

      let minVal = Infinity, maxVal = -Infinity;
      stepStats.forEach(s => {
        const samples = (s.values || []).filter(Number.isFinite);
        minVal = Math.min(minVal, s.mean - s.sd, ...samples);
        maxVal = Math.max(maxVal, s.mean + s.sd, ...samples);
      });
      const margin = (maxVal - minVal) * 0.1 || 50;
      const rMin = Math.max(0, Math.floor(minVal - margin));
      const rMax = Math.ceil(maxVal + margin);

      const filterCfg = appState.config?.filterConfig || { type: appState.config?.filterType || 'gaussian', sigma: 1.2, windowSize: 5 };
      const rawMeanList = stepStats.map(s => s.mean);
      const smoothedList = FilterEngine.applyFilter(rawMeanList, filterCfg.type, filterCfg);

      const polarSeries = [];
      const legendData = [];

      // 1. 误差带 (仅在可报告时显示)
      if (reportable) {
        const upperData = [];
        const lowerData = [];
        stepStats.forEach(s => {
          upperData.push([s.mean + s.sd, s.relAngle]);
          lowerData.push([Math.max(0, s.mean - s.sd), s.relAngle]);
        });
        if (upperData.length > 0) {
          upperData.push([upperData[0][0], 360]);
          lowerData.push([lowerData[0][0], 360]);
        }

        polarSeries.push({
          name: '均值下界',
          type: 'line',
          coordinateSystem: 'polar',
          smooth: 0.3,
          showSymbol: false,
          lineStyle: { opacity: 0 },
          data: lowerData,
          stack: 'rep-err',
          silent: true,
          z: 1
        });

        polarSeries.push({
          name: '标准差误差带 (±1σ)',
          type: 'line',
          coordinateSystem: 'polar',
          smooth: 0.3,
          showSymbol: false,
          lineStyle: { opacity: 0 },
          areaStyle: { color: palette.errArea },
          data: upperData.map((pt, i) => [pt[0] - lowerData[i][0], pt[1]]),
          stack: 'rep-err',
          silent: true,
          z: 2
        });
        legendData.push('标准差误差带 (±1σ)');
      }

      // 2. 三组曲线
      reportGroups.forEach((g, gIdx) => {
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
          itemStyle: { color: gColors[Number.isFinite(g.groupIndex) ? g.groupIndex : gIdx] },
          lineStyle: { width: 1.5, type: 'dashed', opacity: 0.75 },
          data: linePts,
          z: 3
        });
      });

      // 3. 均值
      if (reportable) {
        legendData.push('均值 (Mean)');
        const meanPts = stepStats.map(s => [s.mean, s.relAngle]);
        if (meanPts.length > 0) meanPts.push([meanPts[0][0], 360]);
        polarSeries.push({
          name: '均值 (Mean)',
          type: 'line',
          coordinateSystem: 'polar',
          symbol: 'diamond',
          symbolSize: 7,
          showSymbol: true,
          itemStyle: { color: palette.mean },
          lineStyle: { width: 2.5 },
          data: meanPts,
          z: 5
        });

        // 4. 平滑拟合曲线 (360 点样条)
        if (filterCfg.type !== 'none') {
          const ptsForSpline = stepStats.map((s, i) => ({ angle: s.relAngle, y: smoothedList[i] }));
          const denseSpline = FilterEngine.periodicSplineInterpolate(ptsForSpline, 360);
          legendData.push('滤波平滑曲线');
          polarSeries.push({
            name: '滤波平滑曲线',
            type: 'line',
            coordinateSystem: 'polar',
            smooth: true,
            showSymbol: false,
            itemStyle: { color: palette.smooth },
            lineStyle: { width: 2.8 },
            data: denseSpline.map(d => [d[1], d[0]]),
            z: 6
          });
        }

        // 5. 马吕斯理论拟合
        if (fitResult && fitResult.denseFitCurve) {
          legendData.push('马吕斯理论拟合 (Malus Fit)');
          polarSeries.push({
            name: '马吕斯理论拟合 (Malus Fit)',
            type: 'line',
            coordinateSystem: 'polar',
            smooth: true,
            showSymbol: false,
            itemStyle: { color: palette.fit },
            lineStyle: { width: 2.2, type: 'dotted' },
            data: fitResult.denseFitCurve.map(pt => [pt[1], pt[0]]),
            z: 7
          });
        }
      }

      const option = {
        backgroundColor: '#ffffff',
        legend: {
          bottom: 15,
          itemGap: 18,
          data: legendData,
          textStyle: { fontSize: 11, color: '#334155', fontFamily: 'sans-serif' }
        },
        polar: {
          center: ['50%', '48%'],
          radius: ['6%', '76%']
        },
        angleAxis: {
          type: 'value',
          startAngle: 0,
          clockwise: false,
          min: 0,
          max: 360,
          interval: 30,
          axisLabel: {
            formatter: '{value}°',
            fontSize: 12,
            color: '#1e293b',
            fontWeight: 'bold',
            fontFamily: 'sans-serif'
          },
          splitLine: { lineStyle: { color: 'rgba(100, 116, 139, 0.28)', type: 'dashed' } }
        },
        radiusAxis: {
          min: rMin,
          max: rMax,
          axisLabel: {
            formatter: (v) => Math.round(v),
            fontSize: 11,
            color: '#64748b',
            fontFamily: 'monospace'
          },
          splitLine: { lineStyle: { color: 'rgba(100, 116, 139, 0.2)' } }
        },
        series: polarSeries
      };

      chart.setOption({ ...option, animation: false }, true);
      await this.waitForStableRender(chart);
      return chart.getDataURL({
        type: 'png',
        pixelRatio: 2,
        backgroundColor: '#ffffff'
      });
    } catch (err) {
      console.error('离屏极坐标图生成异常:', err);
      return '';
    } finally {
      if (chart) {
        try { chart.dispose(); } catch (e) {}
      }
      if (offscreenDom.parentNode) {
        offscreenDom.parentNode.removeChild(offscreenDom);
      }
    }
  }

  /**
   * 生成专属高分辨率直角坐标展开图
   */
  static async generateHighResCartesianImage(appState) {
    if (!window.echarts || !appState || !appState.stats) return '';

    const offscreenDom = document.createElement('div');
    offscreenDom.style.width = '880px';
    offscreenDom.style.height = '420px';
    offscreenDom.style.position = 'absolute';
    offscreenDom.style.left = '-9999px';
    offscreenDom.style.top = '-9999px';
    document.body.appendChild(offscreenDom);

    let chart = null;
    try {
      chart = echarts.init(offscreenDom, null, {
        renderer: 'canvas',
        width: 880,
        height: 420
      });

      const { groups, activeGroups, stats, fitResult, qualityAudit } = appState;
      const reportable = qualityAudit?.claimLevel !== 'blocked';
      const reportGroups = Array.isArray(activeGroups) && activeGroups.length ? activeGroups : groups;
      const { stepStats } = stats;

      const angles = stepStats.map(s => `${s.relAngle}°`);
      const palette = { g1: '#1d4ed8', g2: '#059669', g3: '#d97706', mean: '#dc2626', fit: '#7c3aed' };
      const series = [];
      const legendList = [];

      reportGroups.forEach((g, idx) => {
        legendList.push(g.name);
        series.push({
          name: g.name,
          type: 'line',
          data: g.points.map(p => p.y),
          symbol: 'circle',
          symbolSize: 5,
          lineStyle: { width: 1.5, type: 'dashed', opacity: 0.8 },
          itemStyle: { color: [palette.g1, palette.g2, palette.g3][Number.isFinite(g.groupIndex) ? g.groupIndex : idx] }
        });
      });

      if (reportable) {
        legendList.push('均值 (Mean)');
        series.push({
          name: '均值 (Mean)',
          type: 'line',
          data: stepStats.map(s => s.mean),
          symbol: 'diamond',
          symbolSize: 6,
          lineStyle: { width: 2.5 },
          itemStyle: { color: palette.mean }
        });

        if (fitResult) {
          legendList.push('马吕斯拟合');
          const fitLine = stepStats.map(st => {
            const rad = (st.relAngle * Math.PI) / 180;
            const c = fitResult.params.coeffs;
            return Number((c.A0 + c.A4 * Math.cos(4 * rad) + c.B4 * Math.sin(4 * rad) + c.A2 * Math.cos(2 * rad) + c.B2 * Math.sin(2 * rad)).toFixed(2));
          });
          series.push({
            name: '马吕斯拟合',
            type: 'line',
            data: fitLine,
            smooth: true,
            symbol: 'none',
            lineStyle: { width: 2.2, type: 'dotted' },
            itemStyle: { color: palette.fit }
          });
        }
      }

      const option = {
        backgroundColor: '#ffffff',
        legend: { top: 10, data: legendList, textStyle: { fontSize: 11, color: '#334155' } },
        grid: { left: '7%', right: '4%', bottom: '15%', top: '16%', containLabel: true },
        xAxis: { type: 'category', data: angles, name: '相对角度', axisLabel: { interval: 2, rotate: 25, fontSize: 10 } },
        yAxis: { type: 'value', name: '光强 (Counts)', scale: true },
        series: series
      };

      chart.setOption({ ...option, animation: false }, true);
      await this.waitForStableRender(chart);
      return chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' });
    } catch (err) {
      console.error('离屏直角坐标图生成异常:', err);
      return '';
    } finally {
      if (chart) {
        try { chart.dispose(); } catch (e) {}
      }
      if (offscreenDom.parentNode) {
        offscreenDom.parentNode.removeChild(offscreenDom);
      }
    }
  }

  /**
   * 生成并打开排版精美的学术实验报告
   */
  static waitForStableRender(chart) {
    return new Promise(resolve => {
      let resolved = false;
      const finish = () => {
        if (resolved) return;
        resolved = true;
        try { chart.off('finished', finish); } catch (e) {}
        resolve();
      };
      chart.on('finished', finish);
      // ECharts may complete synchronously for a canvas export; this fallback
      // waits for two paint opportunities without making a blank image likely.
      requestAnimationFrame(() => requestAnimationFrame(finish));
      setTimeout(finish, 160);
    });
  }

  static async generateAndOpenReport(appState) {
    if (!appState || !appState.stats) {
      window.workspaceRouter?.announce?.('暂无有效实验数据可生成报告。', true);
      return;
    }

    // Must be opened inside the user-click call stack; otherwise browsers block
    // it after the asynchronous chart paint wait.
    const reportWin = window.open('', '_blank');
    if (!reportWin) {
      window.workspaceRouter?.announce?.('报告窗口被浏览器拦截，请允许此扩展打开新标签页后重试。', true);
      return;
    }
    reportWin.document.open();
    reportWin.document.write('<!doctype html><title>正在生成报告</title><p style="font-family:sans-serif;padding:2rem">正在渲染数据预览图…</p>');
    reportWin.document.close();

    const { stats, fitResult, qualityAudit, provenance } = appState;
    const { summary, stepStats } = stats;
    const p = fitResult ? fitResult.params : {};
    const reportable = qualityAudit?.claimLevel !== 'blocked';
    const metric = (value, suffix = '') => reportable && value !== undefined && value !== null && value !== '' ? (typeof value === 'number' ? DataParser.display(value, suffix) : `${value}${suffix}`) : '不可报告';
    const esc = value => this.escapeHtml(String(value ?? ''));
    const dateStr = new Date().toLocaleString();
    const angleOffsetDeg = Number.isFinite(Number(provenance?.angleOffsetDeg)) ? Number(provenance.angleOffsetDeg) : 0;
    const isCalibrated = Math.abs(angleOffsetDeg) > 1e-6;
    const dataLabel = provenance?.source?.fileName || provenance?.source?.label || provenance?.source?.sourceType || '单通道偏振数据';
    let measuredThetaMax = summary?.maxAngle ?? '-';
    if (Array.isArray(stepStats) && stepStats.length > 0) {
      let best = stepStats[0];
      for (let i = 1; i < stepStats.length; i++) {
        if (Number(stepStats[i].mean) > Number(best.mean)) best = stepStats[i];
      }
      if (Number.isFinite(best?.relAngle)) measuredThetaMax = best.relAngle;
    }
    const opSteps = [
      `1. 数据导入 (${dataLabel})`,
      `2. 角度换算 (倍率 ×${provenance?.angleMultiplier ?? 1}) + 零位角矫正 (Δθ = ${angleOffsetDeg >= 0 ? '+' : ''}${angleOffsetDeg}°)`,
      `3. 基线扣除 (${provenance?.baseline?.algorithm || 'none'}, 负值截断=${provenance?.baseline?.clampZero ? '开启' : '关闭'})`,
      `4. 周期分组 (${provenance?.analysisMode || 'independent_cycles'}, 相位对齐=${provenance?.phaseAlignment || '关闭'})`,
      `5. 谐波最小二乘拟合与质量门控 (${qualityAudit?.claimLevel || 'unknown'})`
    ];
    if (provenance?.source?.upstream) {
      const up = provenance.source.upstream;
      const upParts = [];
      if (up.peak?.name) upParts.push(`峰窗口=${up.peak.name} (${up.peak.xLow}~${up.peak.xHigh} ${up.peak.unit || ''})`);
      if (up.matrixBaseline?.applied) upParts.push(`矩阵扣背底=${up.matrixBaseline.method}(均值 ${up.matrixBaseline.meanSubtracted})`);
      if (up.siCalibration?.offset !== undefined) upParts.push(`Si校准 Δω=${up.siCalibration.offset} cm⁻¹`);
      if (up.cropRange) upParts.push(`裁剪区间=${up.cropRange.start}~${up.cropRange.end} ${up.cropRange.unit || ''}`);
      if (upParts.length) opSteps.unshift(`0. 上游光谱处理 (${upParts.join(' · ')})`);
    }

    const [polarImgUrl, cartesianImgUrl] = await Promise.all([
      this.generateHighResPolarImage(appState),
      this.generateHighResCartesianImage(appState)
    ]);

    let tableRowsHtml = '';
    stepStats.forEach(st => {
      tableRowsHtml += `
        <tr>
          <td>${st.relAngle}°</td>
          <td>${st.values[0] !== undefined ? st.values[0] : '-'}</td>
          <td>${st.values[1] !== undefined ? st.values[1] : '-'}</td>
          <td>${st.values[2] !== undefined ? st.values[2] : '-'}</td>
          <td style="font-weight:bold;color:#b91c1c;">${reportable ? DataParser.display(st.mean) : '不可报告'}</td>
          <td>${reportable ? (st.sd == null ? '—' : `±${DataParser.display(st.sd)}`) : '不可报告'}</td>
          <td>${!reportable ? '不可报告' : (st.se === null ? 'N/A' : `±${DataParser.display(st.se)}`)}</td>
          <td>${reportable ? DataParser.display(st.rsd, '%') : '不可报告'}</td>
        </tr>
      `;
    });

    const reportHtml = `
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>1/2波片旋转测量偏振特性学术分析报告</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Times New Roman", SimSun, "Songti SC", serif;
      line-height: 1.6;
      color: #0f172a;
      max-width: 960px;
      margin: 0 auto;
      padding: 36px 28px;
      background: #ffffff;
    }
    .report-header {
      text-align: center;
      border-bottom: 2px solid #1e293b;
      padding-bottom: 16px;
      margin-bottom: 28px;
    }
    .report-title {
      font-size: 24px;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 8px 0;
      letter-spacing: 0.5px;
    }
    .report-subtitle {
      font-size: 13px;
      color: #64748b;
      margin: 0;
    }
    .section-title {
      font-size: 16px;
      font-weight: 700;
      color: #1e3a8a;
      border-left: 4px solid #2563eb;
      padding-left: 10px;
      margin-top: 30px;
      margin-bottom: 14px;
    }
    .metrics-table, .data-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
      margin-bottom: 18px;
    }
    .metrics-table th, .metrics-table td, .data-table th, .data-table td {
      border: 1px solid #cbd5e1;
      padding: 8px 12px;
      text-align: center;
    }
    .metrics-table th, .data-table th {
      background-color: #f1f5f9;
      font-weight: 700;
      color: #334155;
    }
    .polar-figure-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 16px;
      margin: 16px 0 24px 0;
      text-align: center;
      box-shadow: 0 1px 3px rgba(0,0,0,0.04);
    }
    .polar-img {
      max-width: 100%;
      height: auto;
      display: block;
      margin: 0 auto;
      border-radius: 4px;
    }
    .figure-caption {
      font-size: 13px;
      color: #475569;
      margin-top: 10px;
      font-weight: 500;
    }
    .figure-caption b {
      color: #0f172a;
    }
    .btn-print {
      position: fixed;
      top: 24px;
      right: 24px;
      padding: 10px 20px;
      background: #2563eb;
      color: #ffffff;
      border: none;
      border-radius: 6px;
      font-weight: 700;
      font-size: 14px;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(37,99,235,0.3);
      transition: all 0.15s ease;
      z-index: 100;
    }
    .btn-print:hover {
      background: #1d4ed8;
      box-shadow: 0 6px 16px rgba(37,99,235,0.4);
    }
    .btn-export-html {
      position: fixed;
      top: 70px;
      right: 24px;
      padding: 8px 16px;
      background: #ffffff;
      color: #1d4ed8;
      border: 1px solid #93c5fd;
      border-radius: 6px;
      font-weight: 700;
      font-size: 13px;
      cursor: pointer;
      box-shadow: 0 2px 7px rgba(15, 23, 42, 0.1);
      z-index: 100;
    }
    .btn-export-html:hover { background: #eff6ff; border-color: #2563eb; }
    .btn-print:disabled { opacity: 0.72; cursor: wait; }
    .blocked-banner { margin: 0 0 20px; padding: 12px 16px; border: 2px solid #dc2626; color: #991b1b; background: #fef2f2; font-weight: 800; text-align: center; }
    .calib-banner { margin: 0 0 18px; padding: 12px 16px; border: 2px solid #d97706; border-radius: 6px; color: #78350f; background: #fffbeb; font-weight: 700; font-size: 13.5px; line-height: 1.6; }
    @media print {
      .btn-print, .btn-export-html { display: none; }
      body { padding: 0; max-width: 100%; }
      .polar-figure-card { box-shadow: none; border-color: #cbd5e1; }
    }
    @page { size: A4; margin: 12mm; }
  </style>
</head>
<body>
  <button id="btnPrintPdf" class="btn-print" type="button">打印 / 导出为 PDF</button>
  <button id="btnExportHtml" class="btn-export-html" type="button">导出 HTML</button>

  ${reportable ? '' : '<div class="blocked-banner">质量门已阻止科研结论：下列统计仅供诊断，不得作为可报告物理结果。</div>'}
  ${isCalibrated ? `<div class="calib-banner">【重要提示 · 数据已校对】数据 ${esc(dataLabel)} 经过偏振零位角校对（Δθ = ${angleOffsetDeg >= 0 ? '+' : ''}${angleOffsetDeg}°）。本报告中极坐标图、角度展开图、统计表与主轴偏角均为校对后光学角；原始未校对参数与完整处理操作链已在第 6 节归档。</div>` : ''}

  <div class="report-header">
    <h1 class="report-title">1/2波片旋转测量偏振特性学术分析报告</h1>
    <div class="report-subtitle">Half-Wave Plate Polarization Diagnostic Report • ${esc(provenance?.analysisId || 'Analysis ID pending')} • ${esc(dateStr)}</div>
  </div>

  <div class="section-title">1. 处理依赖指标与报告状态</div>
  <table class="metrics-table">
    <tr>
      <th>调制度代理（条件性 DoLP）</th>
      <td><b style="color:#2563eb;font-size:16px;">${metric(p.dolpPercent, '%')}</b></td>
      <th>消光比 (Extinction Ratio)</th>
      <td><b style="color:#059669;font-size:16px;">${metric(summary.extinctionRatio)}</b>${reportable && Number.isFinite(summary.extinctionRatioDB) ? ` (${metric(summary.extinctionRatioDB)} dB)` : ''}</td>
    </tr>
    <tr>
      <th>调制度 (Modulation Depth)</th>
      <td><b>${metric(summary.modulationPercent, '%')}</b></td>
      <th>平均相对标准差 (RSD)</th>
      <td>${metric(summary.avgRSD, '%')}</td>
    </tr>
    <tr>
      <th>最大净光强 (峰值)</th>
      <td>${reportable ? `${summary.maxIntensity} Counts (${summary.maxAngle}°)` : '不可报告'}</td>
      <th>最小净光强 (谷值)</th>
      <td>${reportable ? `${summary.minIntensity} Counts (${summary.minAngle}°)` : '不可报告'}</td>
    </tr>
  </table>

  <div class="section-title">2. 经验谐波拟合与稳定性诊断</div>
  <table class="metrics-table">
    <tr>
      <th>快轴偏角 θ₀ / 拟合峰值角 θmax</th>
      <td><b style="color:#059669;font-size:15px;">${metric(p.theta0, '°')}</b>${reportable && p.thetaMax !== undefined ? ` / <b style="color:#1d4ed8;font-size:15px;">${metric(p.thetaMax)}° (拟合主值)</b><div style="font-size:12px;color:#64748b;margin-top:2px;">离散实测极值：${measuredThetaMax}°（仅供参考）</div>` : ''}</td>
      <th>拟合优度 (R²)</th>
      <td><b style="color:#2563eb;font-size:15px;">${metric(p.rSquaredPercent, '%')}</b></td>
    </tr>
    <tr>
      <th>θ₀ 的 95% 置信区间</th>
      <td>${reportable && p.theta0CI95 ? `${metric(p.theta0CI95[0])}° 至 ${metric(p.theta0CI95[1])}°` : '不可报告'}</td>
      <th>调制度代理的 95% 置信区间</th>
      <td>${reportable && p.dolpCI95Percent ? `${metric(p.dolpCI95Percent[0])}% 至 ${metric(p.dolpCI95Percent[1])}%` : '不可报告'}</td>
    </tr>
    <tr>
      <th>二/四阶谐波诊断量</th>
      <td>${metric(p.retardanceError, '°')}（模型依赖，非独立波片延迟标定）</td>
      <th>均方根误差 (RMSE)</th>
      <td>${metric(p.rmse, ' Counts')}</td>
    </tr>
    <tr>
      <th>自由度 / 条件数代理</th>
      <td>${p.degreesOfFreedom ?? '-'} / ${p.conditionProxy ?? '-'}</td>
      <th>谐波调制度代理</th>
      <td><b>${metric(p.dolpHarmonicPercent, '%')}</b></td>
    </tr>
  </table>

  <div class="section-title">3. 极坐标空间光强分布图 (Polar Intensity Distribution)</div>
  <div class="polar-figure-card">
    <img src="${polarImgUrl}" class="polar-img" alt="1/2波片旋转测量极坐标图">
    <div class="figure-caption">
      <b>图 1</b>: 1/2波片旋转 360° 空间偏振四瓣花样响应（含 Group 1/2/3 对齐散点、均值折线、±1σ 标准差半透明阴影包络带与高精度马吕斯拟合理论线）。
    </div>
  </div>

  <div class="section-title">4. 直角坐标角度展开与周期响应对比</div>
  <div class="polar-figure-card">
    <img src="${cartesianImgUrl}" class="polar-img" alt="直角坐标角度展开响应图">
    <div class="figure-caption">
      <b>图 2</b>: 0°~360° 相对角度轴上的周期光强响应曲线与马吕斯理论谐波拟合线。
    </div>
  </div>

  <div class="section-title">5. 重复周期与逐点统计明细</div>
  <table class="data-table">
    <thead>
      <tr>
        <th>相对角度</th>
        <th>Group 1</th>
        <th>Group 2</th>
        <th>Group 3</th>
        <th>均值 (Mean)</th>
        <th>标准差 (SD)</th>
        <th>标准误 (SE)</th>
        <th>RSD%</th>
      </tr>
    </thead>
    <tbody>
      ${tableRowsHtml}
    </tbody>
  </table>

  <div class="section-title">6. 数据质量、处理可追溯性与结论边界</div>
  <p style="font-size:13px;line-height:1.75;color:#334155;background:#f8fafc;padding:14px;border-radius:6px;border:1px solid #e2e8f0;">
    <b>结论状态：</b>${esc(qualityAudit?.claimLevel || 'unknown')}。${esc(DataQuality.format(qualityAudit))}<br>
    <b>校对状态：</b>${isCalibrated ? `<span style="color:#b45309;font-weight:700;">【已校对】偏振零位角矫正 Δθ = ${angleOffsetDeg >= 0 ? '+' : ''}${angleOffsetDeg}°</span>` : '未施加偏振零位角矫正（Δθ = 0°）'}；角度倍率=×${esc(provenance?.angleMultiplier ?? 1)}。<br>
    <b>完整处理操作链：</b>${esc(opSteps.join(' → '))}。<br>
    <b>处理记录：</b>${esc(provenance?.processedAt || '-')}；基线=${esc(provenance?.baseline?.algorithm || '-')}；参数=${esc(JSON.stringify(provenance?.baseline?.options || {}))}；负值截断=${provenance?.baseline?.clampZero ? '开启' : '关闭'}；相位对齐=${esc(provenance?.phaseAlignment || '关闭')}。<br>
    <b>复现标识：</b>${esc(provenance?.analysisId || '-')}；源文件=${esc(provenance?.source?.label || provenance?.source?.fileName || provenance?.source?.sourceType || '-')}；SHA-256=${esc(provenance?.source?.sha256 || '-')}；解析接受/拒绝=${provenance?.parserDiagnostics?.acceptedLines || 0}/${provenance?.parserDiagnostics?.rejectedLines || 0}。<br>
    <b>数据类别：</b>${esc(({ simulation: '模拟数据', derived: '光谱峰提取', measured: '实测数据' })[provenance?.source?.dataKind] || provenance?.source?.sourceType || '-')}。<br>
    <b>数据来源记录：</b>${esc(JSON.stringify(provenance?.source || {}))}。<br>
    <b>实验元数据：</b>${esc(JSON.stringify(provenance?.experiment || {}))}。<br>
    <b>参与分析的数据组：</b>${esc((qualityAudit?.analysisGroups || []).join('、') || '无')}；<b>已排除的数据组：</b>${esc((qualityAudit?.excludedGroups || []).join('、') || '无')}。均值、误差、平滑和拟合仅使用参与分析的数据组。<br>
    <b>解释限制：</b>DoLP、消光比和拟合参数均是此处理配置下的派生结果。自动相位对齐只用于展示；若启用负值截断，相关指标可能偏高。仅凭该强度扫描与经验谐波模型，不能将二/四阶谐波比作为独立的波片延迟标定；需结合已知输入偏振、检偏器零位、暗场/空白和独立校准测量。
  </p>

  <div class="section-title">7. 偏振物理评述</div>
  <p style="font-size:13px;line-height:1.75;color:#334155;background:#f8fafc;padding:14px;border-radius:6px;border:1px solid #e2e8f0;">
    本次实验通过旋转 1/2 波片记录强度响应，并按当前切片规则计算重复测量统计量。
    在当前经验谐波模型下，拟合 R² 为 <b>${metric(p.rSquaredPercent, '%')}</b>、RMSE 为 <b>${metric(p.rmse, ' Counts')}</b>，主轴方向的模型估计为 <b>θ₀ = ${metric(p.theta0, '°')}</b>；这些数值应与仪器零位和独立校准共同解释。
    <br><br>
    <b>调制度代理说明</b>：在当前基线、分组和拟合配置下，条件性 DoLP/调制度代理为 <b>${metric(p.dolpPercent, '%')}</b>，消光比为 <b>${metric(summary.extinctionRatio)}</b>。这些结果不单独证明偏振纯度、仪器精度或波片参数；应报告暗场、空白、零位与独立重复测量。
  </p>
</body>
</html>
    `;

    reportWin.document.open();
    reportWin.document.write(reportHtml);
    reportWin.document.close();

    // Do not use inline onclick: extension CSP can silently block it.
    const printButton = reportWin.document.getElementById('btnPrintPdf');
    if (printButton) {
      const resetPrintButton = () => {
        printButton.disabled = false;
        printButton.textContent = '打印 / 导出为 PDF';
      };
      printButton.addEventListener('click', () => {
        printButton.disabled = true;
        printButton.textContent = '正在打开打印窗口…';
        try {
          reportWin.focus();
          reportWin.print();
        } catch (err) {
          console.error('打开打印对话框失败:', err);
          alert('无法打开系统打印窗口。请检查浏览器的弹窗和打印权限后重试。');
          resetPrintButton();
        }
      });
      reportWin.addEventListener('afterprint', resetPrintButton);
    }

    const htmlButton = reportWin.document.getElementById('btnExportHtml');
    if (htmlButton) {
      htmlButton.addEventListener('click', () => {
        // Standalone export intentionally omits live controls whose listeners
        // belong to the extension page, leaving a clean shareable report.
        const standaloneHtml = reportHtml
          .replace('  <button id="btnPrintPdf" class="btn-print" type="button">打印 / 导出为 PDF</button>', '')
          .replace('  <button id="btnExportHtml" class="btn-export-html" type="button">导出 HTML</button>', '');
        const blob = new Blob([standaloneHtml], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = reportWin.document.createElement('a');
        link.href = url;
        link.download = ExportNames.file(provenance?.source?.fileName, 'polarization_report', 'html', { simulated: provenance?.source?.dataKind === 'simulation' });
        reportWin.document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      });
    }
  }

  static generateRamanReport(payload) {
    const { matrix, refMatrix, extractedList, polarCfg, spectralMode, shiftOffset, siCalibInfo, baselineInfo, despikeEnabled, despikeInfo, cropRange, provenance, spectrumImage, polarImages, version } = payload || {};
    const enabled = (extractedList || []).filter(e => e.win?.enabled && e.result?.window?.valid !== false);
    if (!matrix || !enabled.length) return;
    const esc = this.escapeHtml;
    const unit = spectralMode === 'pl_ev' ? 'eV' : (spectralMode === 'pl_nm' ? 'nm' : 'cm⁻¹');
    const axisPrec = spectralMode === 'pl_ev' ? 3 : 2;
    const shiftNum = Number(shiftOffset) || 0;
    const angleOff = Number(polarCfg?.angleOffset) || 0;
    const hasShiftCalib = Math.abs(shiftNum) > 1e-6;
    const hasAngleCalib = Math.abs(angleOff) > 1e-6;
    const isCalibrated = hasShiftCalib || hasAngleCalib;
    const hasRef = enabled.some(e => Number.isFinite(e.depolRatio));
    const sourceHash = provenance?.main?.source?.sources?.[0]?.sha256 || matrix.provenance?.sources?.[0]?.sha256 || '';
    const rowsHtml = enabled.map(({ win, result, depolRatio }) => {
      const p = result.fit?.params || {};
      const st = result.stats || {};
      const dolp = st.dolpPercent;
      const tMax = Number.isFinite(st.thetaMax) ? st.thetaMax : p.thetaMax;
      const tMin = Number.isFinite(st.thetaMin) ? st.thetaMin : p.thetaMin;
      const rSq = Number.isFinite(st.rSquaredPercent) ? st.rSquaredPercent : p.rSquaredPercent;
      const coh = Number.isFinite(st.cycleCoherence) ? st.cycleCoherence : result.cycleCoherence;
      const measMax = Number.isFinite(st.measuredThetaMax) ? `${st.measuredThetaMax.toFixed(1)}°` : '—';
      return `<tr>
        <td><strong>${esc(win.name)}</strong><br>${esc(win.method)}<br>${esc(result.activeGroupLabel || '')}
        ${result.fitFailureReason ? '<br>未拟合 · ' + esc(result.fitFailureReason) : ''}
        ${st.negativeOvershootCount ? '<br>负值保护 ' + st.negativeOvershootCount + ' 条' : ''}</td>
        <td>${Number(win.center).toFixed(axisPrec)} ± ${Number(win.halfWidth).toFixed(axisPrec)} ${esc(unit)}</td>
        <td>${Number.isFinite(dolp) ? dolp.toFixed(2) + '%' : '—'}</td>
        <td>${Number.isFinite(st.extinctionRatio) ? st.extinctionRatio.toFixed(2) : '—'}</td>
        <td>${Number.isFinite(tMax) ? `<strong>${tMax.toFixed(1)}°</strong> <span style="color:#64748b;font-size:11.5px;">(实测 ${measMax})</span>` : '—'}</td>
        <td>${Number.isFinite(tMin) ? tMin.toFixed(1) + '°' : '—'}</td>
        <td>${Number.isFinite(rSq) ? rSq.toFixed(2) + '%' : '—'}</td>
        <td>${Number.isFinite(coh) ? coh.toFixed(4) : '—'}</td>
        ${hasRef ? `<td>${Number.isFinite(depolRatio) ? depolRatio.toFixed(3) : '—'}</td>` : ''}
      </tr>`;
    }).join('');
    const calibNote = siCalibInfo?.detectedShift
      ? `Si 亚像素校准：${siCalibInfo.detectedShift} → ${siCalibInfo.targetSi} cm⁻¹（Δω = ${shiftNum >= 0 ? '+' : ''}${shiftNum} cm⁻¹，温度模型 ${siCalibInfo.tempPreset || ''}）`
      : `横轴偏移 Δω = ${shiftNum >= 0 ? '+' : ''}${shiftNum} ${unit}`;
    const calibBannerParts = [];
    if (hasShiftCalib) calibBannerParts.push(`横轴校对 Δω = ${shiftNum >= 0 ? '+' : ''}${shiftNum} ${unit}`);
    if (hasAngleCalib) calibBannerParts.push(`偏振零位角矫正 Δθ = ${angleOff >= 0 ? '+' : ''}${angleOff}°`);
    const figuresHtml = (spectrumImage || (Array.isArray(polarImages) && polarImages.length))
      ? `<div class="figures">
          ${spectrumImage ? `<div class="fig-card"><img src="${spectrumImage}" alt="光谱总览与峰位窗口"><div class="fig-cap">图 1：光谱总览与提取峰位窗口选区</div></div>` : ''}
          ${Array.isArray(polarImages) && polarImages.length ? `<div class="polar-grid">${polarImages.map((src, i) => `<div class="fig-card"><img src="${src}" alt="极坐标拟合图 ${i + 1}"><div class="fig-cap">偏振响应与谐波拟合 #${i + 1}${enabled[i] ? ' · ' + esc(enabled[i].win.name) : ''}</div></div>`).join('')}</div>` : ''}
        </div>`
      : '';
    const reportHtml = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">
      <title>PolarisView 多峰偏振实验报告 · ${esc(matrix.fileName || '')}</title>
      <style>
        body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;color:#0f172a;background:#f8fafc;margin:0;padding:24px;}
        .sheet{max-width:980px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:28px 32px;box-shadow:0 4px 16px rgba(15,23,42,.06);}
        h1{margin:0 0 6px;font-size:20px;} .meta{color:#475569;font-size:12.5px;margin:0 0 18px;line-height:1.65;}
        .badge{display:inline-block;padding:3px 9px;border-radius:999px;background:#eff6ff;color:#1d4ed8;font-weight:600;font-size:12px;margin-right:6px;}
        .calib-banner{margin:0 0 16px;padding:10px 14px;border:2px solid #d97706;border-radius:6px;color:#78350f;background:#fffbeb;font-weight:700;font-size:13px;line-height:1.55;}
        table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:14px;}
        th,td{border:1px solid #e2e8f0;padding:7px 9px;text-align:right;}
        th:first-child,td:first-child,th:nth-child(2),td:nth-child(2){text-align:left;}
        th{background:#1f4e78;color:#fff;font-weight:600;}
        tr:nth-child(even) td{background:#f8fafc;}
        .figures{margin-top:18px;display:flex;flex-direction:column;gap:14px;}
        .polar-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;}
        .fig-card{border:1px solid #e2e8f0;border-radius:8px;padding:10px;background:#fff;text-align:center;}
        .fig-card img{max-width:100%;height:auto;display:block;margin:0 auto;}
        .fig-cap{font-size:12px;color:#475569;margin-top:6px;font-weight:500;}
        .actions{display:flex;gap:8px;justify-content:flex-end;margin-bottom:14px;}
        .actions button{padding:6px 14px;border-radius:7px;border:1px solid #cbd5e1;background:#fff;cursor:pointer;font-weight:600;font-size:12.5px;}
        .actions .primary{background:#2563eb;border-color:#2563eb;color:#fff;}
        @media print{body{background:#fff;padding:0;}.sheet{border:0;box-shadow:none;padding:0;}.actions{display:none;}}
      </style></head><body><div class="sheet">
      <div class="actions">
        <button id="btnPrintPdf" class="primary" type="button">打印 / 导出为 PDF</button>
        <button id="btnExportHtml" type="button">导出 HTML</button>
      </div>
      ${isCalibrated ? `<div class="calib-banner">【重要提示 · 数据已校对】源文件 ${esc(matrix.fileName || '光谱矩阵')} 已施加校对（${esc(calibBannerParts.join('；'))}）。表中极大值角 θmax 以谐波拟合主值为准，括号内为离散实测极值角参考。</div>` : ''}
      <h1>PolarisView 多峰偏振光谱实验报告</h1>
      <p class="meta">
        <span class="badge">PolarisView v${esc(version || window.POLARISVIEW_VERSION || '10.1.0')}</span>
        <span class="badge">${esc(matrix.fileName || '光谱矩阵')}</span>
        <span class="badge">${matrix.rowCount} 点 × ${matrix.spectrumCount} 谱</span>
        ${refMatrix ? `<span class="badge">对照谱：${esc(refMatrix.fileName || 'Reference')}</span>` : ''}<br>
        生成时间 (UTC)：${esc(new Date().toISOString())}${sourceHash ? ` · 源 SHA-256：<code>${esc(sourceHash)}</code>` : ''}<br>
        校准信息：${esc(calibNote)} · 偏振零位角矫正 Δθ = ${angleOff >= 0 ? '+' : ''}${angleOff}° · 构型 ${esc(polarCfg?.polarConfig || '未标注')}<br>
        预处理：去尖峰=${despikeEnabled ? `已执行 (${despikeInfo?.repairedPixels || 0} 点)` : despikeInfo?.requested ? '采集列不足，未执行' : '关闭'} · 扣背底=${esc(baselineInfo?.method || 'none')}${baselineInfo?.applied === false && baselineInfo?.method !== 'none' ? '（未执行）' : ''} · 裁剪=${cropRange ? `${esc(cropRange.start)} ~ ${esc(cropRange.end)} ${esc(cropRange.unit || unit)}` : '全范围'} · 归一化=${polarCfg?.normalize ? '最大值比例归一化 (I/Imax)' : '原始强度'}
      </p>
      <table>
        <thead><tr><th>峰位名称</th><th>窗口中心 ± 半宽</th><th>调制度代理 (%)</th><th>消光比 ER</th><th>极大值角 θmax (拟合 / 实测)</th><th>极小值角 θmin</th><th>拟合优度 R²</th><th>周期一致性 r</th>${hasRef ? '<th>参考/主谱拟合峰值比</th>' : ''}</tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <p>拟合采用 2θ 与 4θ 经验谐波。调制度由拟合极值计算，负极小值时留空。极坐标图仅显示非负半径。参考峰值比要求两次采集条件可比。含跨组的均值复用了观测，不能用于独立重复统计。</p>
      ${figuresHtml}
      </div></body></html>`;
    const win = window.open('', '_blank', 'width=1040,height=780');
    if (!win) { window.workspaceRouter?.announce?.('浏览器阻止了报告弹窗，请允许弹窗后重试。', true); return; }
    win.document.open();
    win.document.write(reportHtml);
    win.document.close();
    win.document.getElementById('btnPrintPdf')?.addEventListener('click', () => { win.focus(); win.print(); });
    win.document.getElementById('btnExportHtml')?.addEventListener('click', () => {
      const clean = reportHtml.replace(/<div class="actions">[\s\S]*?<\/div>/, '');
      const blob = new Blob([clean], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = win.document.createElement('a');
      a.href = url;
      a.download = ExportNames.file(ExportNames.matrixSource(matrix), 'raman_multipeak_report', 'html', { simulated: Boolean(matrix.isDemo) });
      win.document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    });
  }

  static escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }
}

if (typeof window !== 'undefined') {
  window.ReportEngine = ReportEngine;
  window.ReportGenerator = ReportEngine;
}
