/**
 * single-export.js
 * 单通道偏振导出与学术报告控制器：
 * - 处理 PNG/SVG 图像、带零位校对声明的 CSV、OriginPro Excel、配方 JSON 与 HTML/PDF 学术报告
 */
class SingleExportController {
  constructor(app) {
    this.app = app;
  }

  generateReport() {
    const appState = {
      ...this.app.parsedState,
      config: {
        bgAlgo: document.getElementById('baselineAlgo').value,
        filterType: document.getElementById('filterType').value,
        filterConfig: this.app.chartManager ? { ...this.app.chartManager.filterConfig } : undefined
      }
    };
    ReportEngine.generateAndOpenReport(appState);
  }

  exportImage(format = 'png') {
    if (this.app.activeView === 'overlay' && this.app.overlayManager) {
      this.app.overlayManager.exportOverlayImage({ format: 'png', scale: 3 });
    } else if (format === 'svg') {
      this.app.chartManager.exportImage(this.app.activeView, 'svg');
    } else {
      this.app.chartManager.exportImage(this.app.activeView, 'png', 3);
    }
  }

  exportAnalysisRecipe() {
    const parsedState = this.app.parsedState;
    if (!parsedState?.provenance) return;
    const recipe = {
      schema: 'polarisview-analysis-recipe/v1',
      analysisId: parsedState.provenance.analysisId,
      appVersion: parsedState.provenance.appVersion,
      source: parsedState.provenance.source,
      parserDiagnostics: parsedState.provenance.parserDiagnostics,
      experiment: parsedState.provenance.experiment,
      processing: parsedState.provenance,
      quality: parsedState.qualityAudit
    };
    const blob = new Blob([JSON.stringify(recipe, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = ExportNames.file(this.app.sourceMetadata?.fileName, 'analysis_recipe', 'json', {
      simulated: this.app.sourceMetadata?.dataKind === 'simulation'
    });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  exportPointsCsv() {
    const state = this.app.parsedState;
    if (!state?.rawBaselineResult) return;
    const rows = XlsxExporter.polarizationRows(state);
    const lines = rows.map((row, i) => i === 0 ? row.join(',') :
      row.map(value => Number.isFinite(value) ? String(value) : '').join(','));
    const source = state.provenance?.source;
    const blob = new Blob(['\uFEFF', lines.join('\r\n')], {type: 'text/csv;charset=utf-8'});
    XlsxExporter.download(blob, ExportNames.file(source?.fileName, 'polarization_points', 'csv', {
      simulated: source?.dataKind === 'simulation'
    }));
  }

  exportCsv() {
    const parsedState = this.app.parsedState;
    if (!parsedState?.rawBaselineResult) return;
    const { stepStats = [], summary = {} } = parsedState.stats || {};
    const { rawPoints, baseline, subtracted } = parsedState.rawBaselineResult;
    const p = parsedState.fitResult ? parsedState.fitResult.params : {};

    const provenance = parsedState.provenance || {};
    const audit = parsedState.qualityAudit || {};
    const reportable = audit.claimLevel !== 'blocked';
    const angleOffsetDeg = Number.isFinite(Number(provenance.angleOffsetDeg)) ? Number(provenance.angleOffsetDeg) : 0;
    const isCalibrated = Math.abs(angleOffsetDeg) > 1e-6;
    const dataLabel = String(provenance.source?.fileName || provenance.source?.label || provenance.source?.sourceType || '单通道偏振数据').replace(/[\r\n\t]/g, ' ');

    let measuredThetaMax = summary.maxAngle ?? '';
    if (stepStats.length > 0) {
      let best = stepStats[0];
      for (let i = 1; i < stepStats.length; i++) {
        if (Number(stepStats[i].mean) > Number(best.mean)) best = stepStats[i];
      }
      if (Number.isFinite(best?.relAngle)) measuredThetaMax = best.relAngle;
    }

    const opSteps = [
      `1. 数据导入 (${dataLabel}, ${rawPoints.length} 点)`,
      `2. 角度换算 (倍率 x${provenance.angleMultiplier ?? 1}) + 零位角矫正 (Δθ = ${angleOffsetDeg >= 0 ? '+' : ''}${angleOffsetDeg}°)`,
      `3. 基线扣除 (${provenance.baseline?.algorithm || 'none'}, 负值截断=${provenance.baseline?.clampZero ? 'on' : 'off'})`,
      `4. 周期分组 (${provenance.analysisMode || 'independent_cycles'}, 相位对齐=${provenance.phaseAlignment || 'off'})`,
      `5. 谐波最小二乘拟合与质量门控 (${audit.claimLevel || 'unknown'})`
    ];

    let csv = '# 1/2波片偏振测量综合分析导出数据\n';
    csv += `# 校对状态: ${isCalibrated ? `【已校对】偏振零位角矫正 Δθ = ${angleOffsetDeg >= 0 ? '+' : ''}${angleOffsetDeg} deg` : '未施加偏振零位角矫正 (Δθ = 0 deg)'}\n`;
    csv += `# 校对声明: ${isCalibrated ? `数据 ${dataLabel} 经过校对，统计与拟合采用加偏置后的周期相对角，绝对角度见 Calibrated_Angle(deg)，偏置前角度见 Raw_Angle(deg)` : `数据 ${dataLabel} 未施加偏振角偏置`}\n`;
    csv += `# 处理操作链: ${opSteps.join(' | ')}\n`;
    csv += `# Analysis ID: ${provenance.analysisId || '-'}; PolarisView: ${provenance.appVersion || '-'}\n`;
    csv += `# 数据来源: ${dataLabel || '-'}; SHA-256: ${provenance.source?.sha256 || '-'}; 编码: ${provenance.source?.encoding || '-'}\n`;
    csv += `# 数据来源记录: ${JSON.stringify(provenance.source || {})}\n`;
    csv += `# 处理时间(UTC): ${provenance.processedAt || '-'}\n`;
    csv += `# 原始数据点: ${audit.pointCount || 0}; 角度覆盖: ${audit.angleSpan || 0} deg; 重复x: ${audit.duplicateX || 0}; 拒绝行: ${provenance.parserDiagnostics?.rejectedLines || 0}\n`;
    csv += `# 分组模式: ${provenance.analysisMode || '-'}; 源点重复计入: ${audit.reusedSourcePoints || 0}; 偏振零位角矫正 Δθ: ${angleOffsetDeg} deg\n`;
    csv += `# 基线: ${provenance.baseline?.algorithm || '-'}; 参数: ${JSON.stringify(provenance.baseline?.options || {})}; 负值截断: ${provenance.baseline?.clampZero ? 'on' : 'off'}\n`;
    csv += `# 相位处理: ${provenance.phaseAlignment || 'off'}\n`;
    csv += `# 参与分析组: ${(audit.analysisGroups || []).join(' | ') || 'none'}; 已排除组: ${(audit.excludedGroups || []).join(' | ') || 'none'}\n`;
    csv += `# 结论状态: ${audit.claimLevel || 'unknown'}; 警示: ${(audit.issues || []).map(x => x.text).join(' | ') || 'none'}\n`;
    csv += `# 调制度代理（条件性 DoLP）: ${reportable && Number.isFinite(p.dolp) ? p.dolp * 100 + '%' : '不可报告'}\n`;
    csv += `# 消光比 ER: ${reportable && Number.isFinite(summary.extinctionRatio) ? `${summary.extinctionRatio} (${summary.extinctionRatioDB} dB)` : '不可报告'}\n`;
    csv += `# 拟合峰值角 θmax (主值): ${reportable ? (p.thetaMax ?? '-') + ' deg' : '不可报告'}, 离散实测峰值角 θmax_ref (仅供参考): ${reportable ? (measuredThetaMax ?? '-') + ' deg' : '不可报告'}, 4θ 分量相位角 θ0: ${reportable ? (p.theta0 ?? '-') + ' deg' : '不可报告'}, 拟合优度 R2: ${reportable ? (p.rSquaredPercent ?? '-') + '%' : '不可报告'}\n`;
    csv += `# θ0 95% CI: ${reportable && p.theta0CI95 ? p.theta0CI95.join(' to ') + ' deg' : '-'}; 调制度代理 95% CI: ${reportable && p.dolpCI95Percent ? p.dolpCI95Percent.join(' to ') + '%' : '-'}\n`;
    csv += `# 拟合自由度: ${reportable ? (p.degreesOfFreedom ?? '-') : '不可报告'}; 条件数代理: ${reportable ? (p.conditionProxy ?? '-') : '不可报告'}\n`;
    csv += `# 拟合求解器: ${provenance.fitSolver ?? '-'} | RMSE: ${reportable ? p.rmse ?? '-' : '-'} | 残差标准误: ${reportable ? p.residualSE ?? '-' : '-'} | 未参与拟合点数: ${audit.omittedPoints ?? '-'}\n`;
    csv += `# 实验元数据: ${JSON.stringify(provenance.experiment || {})}\n\n`;

    csv += '# 全局原始与扣除背景数据\n';
    csv += 'Index_X,Raw_Angle(deg),Angle_Offset_DeltaTheta(deg),Calibrated_Angle(deg),Raw_Y,Baseline_Y,Unclamped_Subtracted_Y,Displayed_Subtracted_Y\n';
    rawPoints.forEach((pt, i) => {
      const unbounded = parsedState.rawBaselineResult.unboundedSubtracted || subtracted;
      const calAngle = Number.isFinite(pt.angle) ? pt.angle + angleOffsetDeg : '';
      csv += `${pt.rawX},${pt.angle},${angleOffsetDeg},${calAngle},${pt.y},${baseline[i] ?? 0},${unbounded[i] ?? pt.y},${subtracted[i] ?? pt.y}\n`;
    });

    csv += '\n# 三组对齐统计明细\n';
    csv += '相对角度(deg),Group1,Group2,Group3,均值(Mean),标准差(SD),标准误(SE),相对标准差(RSD%)\n';
    stepStats.forEach(s => {
      const v = s.values;
      csv += `${s.relAngle},${v[0] ?? ''},${v[1] ?? ''},${v[2] ?? ''},${reportable ? s.mean : ''},${reportable ? (s.sd ?? '') : ''},${reportable ? (s.se ?? '') : ''},${reportable ? (s.rsd ?? '') : ''}\n`;
    });

    const blob = new Blob(['\ufeff' + csv.replace(/\r?\n/g, '\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = ExportNames.file(provenance.source?.fileName, 'polarization_analysis', 'csv', { simulated: provenance.source?.dataKind === 'simulation' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  exportXlsx() {
    try {
      if (!this.app.parsedState || !XlsxExporter.exportPolarization(this.app.parsedState)) {
        window.workspaceRouter?.announce?.('暂无有效数据可导出为 Excel。', true);
      }
    } catch (error) {
      window.workspaceRouter?.announce?.('Excel 导出失败：' + error.message, true);
    }
  }
}

if (typeof window !== 'undefined') {
  window.SingleExportController = SingleExportController;
}
