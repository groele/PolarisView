/** Lightweight, dependency-free XLSX writer for local/offline Chrome extensions. */
class XlsxExporter {
  // Keep one source of truth for the flat CSV and the raw preprocessing sheet.
  static polarizationRows(state) {
    const {rawPoints, baseline, subtracted, unboundedSubtracted} = state.rawBaselineResult;
    const offset = Number(state.provenance?.angleOffsetDeg);
    const delta = Number.isFinite(offset) ? offset : 0;
    const included = new Map();
    for (const group of state.activeGroups || []) {
      for (const point of group.points) included.set(point.sourceIndex, [group.groupIndex + 1, point.relAngle]);
    }
    const rows = [['Index', 'Raw_X', 'Raw_Angle_deg', 'Angle_Offset_DeltaTheta_deg', 'Calibrated_Angle_deg',
      'Raw_Intensity', 'Baseline', 'Net_Unclamped', 'Net_Displayed', 'Active_Cycle', 'Fit_Input_Angle_deg']];
    rawPoints.forEach((p, i) => {
      const calAngle = Number.isFinite(p.angle) ? p.angle + delta : null;
      const [cycle, relativeAngle] = included.get(i) || [];
      rows.push([i + 1, p.rawX, p.angle, delta, calAngle, p.y, baseline[i],
        (unboundedSubtracted || subtracted)[i], subtracted[i], cycle, relativeAngle]);
    });
    return rows;
  }

  static exportPolarization(state) {
    if (!state?.rawBaselineResult) return false;
    const { rawPoints } = state.rawBaselineResult;
    const stats = state.stats?.stepStats || [];
    const cfg = state.provenance || {};
    const angleOffsetDeg = Number.isFinite(Number(cfg.angleOffsetDeg)) ? Number(cfg.angleOffsetDeg) : 0;
    const rawRows = this.polarizationRows(state);
    const p = state.fitResult?.params || {};
    const a = state.qualityAudit || {};
    const reportable = a.claimLevel !== 'blocked';
    // 离散实测极大值角（仅供参考；主指标以谐波拟合 Peak_thetaMax_deg 为准）
    let measuredThetaMax = '';
    if (stats.length > 0) {
      let best = stats[0];
      for (let i = 1; i < stats.length; i++) {
        if (Number(stats[i].mean) > Number(best.mean)) best = stats[i];
      }
      if (Number.isFinite(best?.relAngle)) measuredThetaMax = best.relAngle;
    }
    const opSteps = [
      `1. 数据导入 (${cfg.source?.fileName || cfg.source?.sourceType || 'manual'}, ${rawPoints.length} 点)`,
      `2. 角度换算 (倍率 ×${cfg.angleMultiplier ?? 1}) + 零位角矫正 (Δθ = ${angleOffsetDeg >= 0 ? '+' : ''}${angleOffsetDeg}°)`,
      `3. 基线扣除 (${cfg.baseline?.algorithm || 'none'}, 负值截断=${cfg.baseline?.clampZero ? 'on' : 'off'})`,
      `4. 周期分组 (${cfg.analysisMode || 'independent_cycles'}, 相位对齐=${cfg.phaseAlignment || 'off'})`,
      `5. 谐波最小二乘拟合与质量门控 (${a.claimLevel || 'unknown'})`
    ];
    const originRows = [['Angle_deg', 'Group1', 'Group2', 'Group3', 'Mean', 'SD', 'SE', 'RSD_percent', 'N']];
    stats.forEach(s => originRows.push([
      s.relAngle, s.values[0] ?? '', s.values[1] ?? '', s.values[2] ?? '',
      reportable ? s.mean : '', reportable ? s.sd : '', reportable ? (s.se ?? '') : '',
      reportable ? s.rsd : '', reportable ? s.n : ''
    ]));
    const isSingleCalibrated = Math.abs(angleOffsetDeg) > 1e-6;
    const singleDataLabel = cfg.source?.fileName || cfg.source?.label || cfg.source?.sourceType || '单通道偏振数据';
    const singleCalibNotice = isSingleCalibrated
      ? `【重要提示】数据 ${singleDataLabel} 经过校对（偏振零位角矫正 Δθ = ${angleOffsetDeg >= 0 ? '+' : ''}${angleOffsetDeg}°）。本工作簿中 OriginPro_Data 为校对后角度，原始未校对角度完整保留于 Raw_Preprocessing。`
      : `数据 ${singleDataLabel} 未施加偏振零位角矫正（Δθ = 0°）。`;
    const notes = [
      ['Field', 'Value'],
      ['Calibration_Status', isSingleCalibrated ? '【已校对 / CALIBRATED】' : '未校对 (RAW)'],
      ['Calibration_Notice', singleCalibNotice],
      ['Analysis_ID', cfg.analysisId || ''],
      ['PolarisView_version', cfg.appVersion || ''],
      ['Export_Type', 'single_polarization'],
      ['Processed_UTC', cfg.processedAt ?? ''],
      ['Exported_UTC', new Date().toISOString()],
      ['Fit_Solver', p.solver ?? ''],
      ['Fit_RMSE', reportable ? p.rmse : null],
      ['Fit_Residual_SE', reportable ? p.residualSE : null],
      ['Fit_Input_N', state.activeGroups?.reduce((n, g) => n + g.points.length, 0) ?? null],
      ['Omitted_Source_Points', a.omittedPoints ?? null],
      ['Angle_Definitions', 'Calibrated_Angle_deg is absolute. Fit_Input_Angle_deg is relative to the first cycle origin with the offset applied. Blank for excluded rows.'],
      ['Repeat_Statistics', 'One mean per cycle and angle. Sample SD and SEM require N >= 2. RSD requires nonzero mean.'],
      ['Fit_Condition_Definition', 'Infinity norm condition number of the triangular QR factor'],
      ['Fit_Status', reportable ? (state.fitResult ? 'fitted' : 'not_fitted') : 'blocked (not reportable)'],
      ['Source_type', cfg.source?.sourceType || ''],
      ['Source_data_kind', cfg.source?.dataKind || ''],
      ['Source_label', cfg.source?.label || ''],
      ['Source_upstream', JSON.stringify(cfg.source?.upstream || {})],
      ['Source_file', cfg.source?.fileName || ''],
      ['Source_size_bytes', cfg.source?.sizeBytes ?? ''],
      ['Source_encoding', cfg.source?.encoding || ''],
      ['Source_SHA256', cfg.source?.sha256 || ''],
      ['Parser_accepted_lines', cfg.parserDiagnostics?.acceptedLines ?? ''],
      ['Parser_rejected_lines', cfg.parserDiagnostics?.rejectedLines ?? ''],
      ['Analysis_mode', cfg.analysisMode || ''],
      ['Angle_multiplier', cfg.angleMultiplier ?? ''],
      ['Polarization_angle_offset_DeltaTheta_deg', angleOffsetDeg],
      ['Baseline_algorithm', cfg.baseline?.algorithm || 'none'],
      ['Baseline_parameters', JSON.stringify(cfg.baseline?.options || {})],
      ['Negative_value_clamp', cfg.baseline?.clampZero ? 'on' : 'off'],
      ['Phase_alignment', cfg.phaseAlignment || 'off'],
      ['Analysis_groups', (a.analysisGroups || []).join('; ') || 'none'],
      ['Excluded_groups', (a.excludedGroups || []).join('; ') || 'none'],
      ['Statistics_group_count', stats.reduce((max, s) => Math.max(max, s.n || 0), 0)],
      ['Reused_source_memberships', a.reusedSourcePoints || 0],
      ['Data_quality_status', a.claimLevel || 'unknown'],
      ['Cycle_coherence_min_r', a.groupCoherence ?? ''],
      ['Modulation_proxy_percent', reportable ? (Number.isFinite(p.dolp) ? p.dolp * 100 : null) : null],
      ['Extinction_ratio', reportable ? (state.stats?.summary?.extinctionRatio ?? '') : null],
      ['Fit_R_squared_percent', reportable ? (Number.isFinite(p.rSquared) ? p.rSquared * 100 : null) : null],
      ['Axis_theta0_deg', reportable ? (p.theta0 ?? '') : null],
      ['Fit_Peak_thetaMax_deg_Primary', reportable ? (p.thetaMax ?? '') : null],
      ['Measured_Peak_thetaMax_deg_ReferenceOnly', reportable ? measuredThetaMax : null],
      ['Processing_Operations_Log', opSteps.join(' | ')],
      ['Axis_theta0_CI95_deg', reportable && p.theta0CI95 ? p.theta0CI95.join(' to ') : ''],
      ['Modulation_proxy_CI95_percent', reportable && p.dolpCI95Percent ? p.dolpCI95Percent.join(' to ') : ''],
      ['Axis_theta0_CI95_Low_deg', reportable ? p.theta0CI95?.[0] : null],
      ['Axis_theta0_CI95_High_deg', reportable ? p.theta0CI95?.[1] : null],
      ['Modulation_CI95_Low_percent', reportable ? p.dolpCI95Percent?.[0] : null],
      ['Modulation_CI95_High_percent', reportable ? p.dolpCI95Percent?.[1] : null],
      ['Fit_degrees_of_freedom', reportable ? (p.degreesOfFreedom ?? '') : null],
      ['Fit_condition_proxy', reportable ? (p.conditionProxy ?? '') : null],
      ['Experiment_metadata_JSON', JSON.stringify(cfg.experiment || {})],
      ['OriginPro_note', 'Import OriginPro_Data: column A is angle; B-D are repeat slots; E-I are derived statistics. No charts are embedded.']
    ];

    const recipeRows = [
      ['Section', 'JSON'],
      ['Source', JSON.stringify(cfg.source || {})],
      ['Parser', JSON.stringify(cfg.parserDiagnostics || {})],
      ['Experiment', JSON.stringify(cfg.experiment || {})],
      ['Processing', JSON.stringify(cfg)],
      ['Quality', JSON.stringify(a)]
    ];

    const blob = this.createWorkbook([
      { name: 'Processing_Notes', rows: notes, tabRole: 'reference' },
      { name: 'OriginPro_Data', rows: originRows, freezeAxis: true, tabRole: 'filtered',
        columnRoles: ['axis', 1, 2, 3, 'mean', 'support', 'support', 'support', 'support'] },
      { name: 'Raw_Preprocessing', rows: rawRows, freezeAxis: true, tabRole: 'support',
        columnRoles: ['axis', 'support', 'support', 'support', 'axis', 'support', 'baseline', 'filtered', 'filtered', 'support', 'axis'] },
      { name: 'Analysis_Recipe', rows: recipeRows, tabRole: 'support' }
    ]);
    this.download(blob, ExportNames.file(cfg.source?.fileName, 'polarization_originpro', 'xlsx', { simulated: cfg.source?.dataKind === 'simulation' }));
    return true;
  }

  static buildRamanMultiPeakWorkbook(payload) {
    const { matrix, refMatrix, extractedList, polarCfg, rayleighCfg, stokesOnly, despikeEnabled, despikeInfo, shiftOffset, siCalibInfo, baselineInfo, cropRange, spectralMode, provenance, exportScope, maskRemovedRows } = payload || {};
    const enabled = (extractedList || []).filter(e => e.win?.enabled && e.result?.window?.valid !== false);
    if (!matrix || enabled.length === 0) return null;

    const hasRef = enabled.some(e => e.refResult && e.refResult.window?.valid !== false);
    const modeId = spectralMode || 'raman_cm';
    const unitTag = modeId === 'pl_nm' ? 'nm' : (modeId === 'pl_ev' ? 'eV' : 'cm-1');
    const axisPrec = modeId === 'pl_ev' ? 4 : 2;
    const shiftOffNum = Number.isFinite(Number(shiftOffset)) ? Number(shiftOffset) : 0;
    const angleOffNum = Number.isFinite(Number(polarCfg?.angleOffset)) ? Number(polarCfg.angleOffset) : 0;

    // Sheet 1: Fit Summary & Peak Parameters (emphasizing Fit Theta_Max primary + Measured reference)
    const summaryRows = [[
      'Peak_Name', `Raw_Center_${unitTag}`, `Center_${unitTag}`, `HalfWidth_${unitTag}`, `Range_Low_${unitTag}`, `Range_High_${unitTag}`,
      'Extraction_Method', 'Fit_Theta_Max_deg_Primary', 'Measured_Theta_Max_deg_Ref', 'Fit_Theta_Min_deg', 'Measured_Theta_Min_deg_Ref', 'Extinction_Ratio',
      'DoLP_percent', 'R_Squared_percent', 'Cycle_Coherence_r', 'Decay_G2_G1_percent', 'Depol_Ratio_rho', 'RMSE', 'Symmetry',
      'Coeff_A0', 'Coeff_A2', 'Coeff_B2', 'Coeff_A4', 'Coeff_B4',
      'Fit_Max_Intensity', 'Fit_Min_Intensity',
      'Fit_Status', 'Fit_Reason', 'Fit_Group', 'Fit_Input_N', 'Fit_DOF', 'Residual_SE', 'Condition_R_inf',
      'Normalization_Divisor', 'Window_Points', `First_Sample_${unitTag}`, `Last_Sample_${unitTag}`,
      'Quantity', 'Negative_Policy', 'Negative_Adjustments', 'Excluded_Tail_Points', 'Reference_Normalization_Divisor'
    ]];
    const numeric = value => Number.isFinite(value) ? value : '';
    for (const { win, result, refResult, depolRatio } of enabled) {
      const s = result.stats || {};
      const c = result.fit?.params?.coeffs || {};
      summaryRows.push([
        win.name,
        win.center - shiftOffNum,
        win.center,
        win.halfWidth,
        result.window.xLow,
        result.window.xHigh,
        result.window.method,
        s.thetaMax ?? '',
        s.measuredThetaMax ?? '',
        s.thetaMin ?? '',
        s.measuredThetaMin ?? '',
        numeric(s.extinctionRatio),
        numeric(s.dolpPercent),
        numeric(s.rSquaredPercent),
        s.cycleCoherence !== null && s.cycleCoherence !== undefined ? s.cycleCoherence : '',
        numeric(s.decayRatioPercent),
        numeric(depolRatio),
        numeric(s.rmse),
        s.symmetryLabel || '',
        numeric(c.A0), numeric(c.A2), numeric(c.B2), numeric(c.A4), numeric(c.B4),
        result.fit ? numeric(s.fitMax) : null, result.fit ? numeric(s.fitMin) : null,
        result.fit ? 'fitted' : 'not_fitted', result.fitFailureReason, result.activeGroupLabel,
        result.activePoints.length, result.fit?.params.degreesOfFreedom, result.fit?.params.residualSE,
        result.fit?.params.conditionProxy, s.normFactor, result.window.pointCount,
        result.window.firstSample, result.window.lastSample,
        win.method === 'peak_local_bg' ? 'intensity' : 'intensity × ' + unitTag,
        result.window.negativePolicy, s.negativeOvershootCount,
        result.rawSeries.filter(point => point.cycleIndex === null).length, refResult?.stats.normFactor
      ]);
    }

    // Sheet 2: 0~360° Polar Groups, Mean, SD & Exact Fitted Curves (OriginPro ready, closed 0..360 loop)
    const maxCycles = Math.max(...enabled.map(e => (e.result.cycles || []).length), 1);
    const meanHeader = ['Angle_deg'];
    const meanColumnIndices = [0];
    const columnRoles = ['axis'];
    const peakStarts = [];
    for (const { win, refResult } of enabled) {
      peakStarts.push(meanHeader.length);
      for (let c = 1; c <= maxCycles; c++) {
        columnRoles.push(c);
        meanHeader.push(`${win.name}_Group${c}`);
      }
      meanColumnIndices.push(meanHeader.length);
      columnRoles.push('mean', 'support', 'support');
      meanHeader.push(`${win.name}_Mean`, `${win.name}_SD`, `${win.name}_Fitted`);
      if (hasRef && refResult) {
        meanColumnIndices.push(meanHeader.length);
        columnRoles.push('reference', 'support');
        meanHeader.push(`${win.name}_Ref_Mean`, `${win.name}_Ref_Fitted`);
      }
    }
    // Keep the original per-peak blocks stable for existing Origin templates.
    for (const {win} of enabled) {
      meanHeader.push(`${win.name}_N`, `${win.name}_Fit_Input`);
      columnRoles.push('support', 'support');
    }
    const meanRows = [meanHeader];
    const seriesByPeak = enabled.map(({ result, refResult }) => ({
      result,
      refResult,
      groups: new Map((result.cycles || []).map(cycle => [cycle.cycleIndex, {
        closing: cycle.closingNormY,
        values: new Map((cycle.uniquePoints || cycle.points || []).map(p => [p.angle ?? p.wrappedAngle, p.yNorm]))
      }])),
      active: new Map(result.activePoints.map(p => [p.angle, p.yNorm])),
      mean: new Map((result.meanCycle || []).map(p => [p.angle, p])),
      refMean: new Map((refResult?.meanCycle || []).map(p => [p.angle, p]))
    }));
    const angleSet = new Set();
    for (const { groups, mean, refMean } of seriesByPeak) {
      for (const angles of [mean, refMean, ...Array.from(groups.values(), group => group.values)]) {
        for (const angle of angles.keys()) angleSet.add(angle);
      }
    }
    const baseAngles = [...angleSet].sort((a, b) => a - b);
    const evalFitAt = (result, ang) => {
      const c = result.fit?.params?.coeffs;
      if (!c) return '';
      const rad = (ang * Math.PI) / 180;
      const y = c.A0 + c.A4 * Math.cos(4 * rad) + c.B4 * Math.sin(4 * rad) + c.A2 * Math.cos(2 * rad) + c.B2 * Math.sin(2 * rad);
      return y;
    };
    const buildMeanRow = (ang, isClosing360 = false) => {
      const row = [ang];
      const key = isClosing360 ? 0 : ang;
      for (const { result, refResult, groups, mean, refMean } of seriesByPeak) {
        for (let c = 1; c <= maxCycles; c++) {
          const group = groups.get(c);
          row.push((isClosing360 ? group?.closing : null) ?? group?.values.get(key) ?? '');
        }
        const pt = mean.get(key);
        row.push(pt?.yNorm ?? '', pt?.n > 1 ? pt.sdNorm : null);
        row.push(evalFitAt(result, ang));
        if (hasRef && refResult) {
          row.push(refMean.get(key)?.yNorm ?? '');
          row.push(evalFitAt(refResult, ang));
        }
      }
      for (const {mean, active} of seriesByPeak) {
        row.push(isClosing360 ? null : mean.get(key)?.n, isClosing360 ? null : active.get(key));
      }
      return row;
    };
    for (const angle of baseAngles) {
      meanRows.push(buildMeanRow(angle));
    }
    if (baseAngles.length > 1 && baseAngles[0] === 0) {
      meanRows.push(buildMeanRow(360, true));
    }

    // Sheet 3: Full Raw & Calibrated Angle Series (e.g. 0~720° all cycles)
    const rawHeader = [
      'Index', 'Mech_Angle_deg', 'Raw_Optical_Angle_deg', 'Angle_Offset_DeltaTheta_deg',
      'Calibrated_Optical_Angle_deg', 'Calibrated_Wrapped_Angle_deg', 'Cycle_Index'
    ];
    for (const { win } of enabled) {
      rawHeader.push(`${win.name}_Raw`, `${win.name}_Displayed`);
    }
    for (const { win } of enabled) rawHeader.push(`${win.name}_Signed`);
    const rawRows = [rawHeader];
    const baseRaw = enabled[0].result.rawSeries || [];
    for (const i of baseRaw.keys()) {
      const b = baseRaw[i];
      const rawOpt = Number.isFinite(b.rawOpticalAngle) ? b.rawOpticalAngle : Number((b.opticalAngle - angleOffNum).toFixed(4));
      const row = [b.index, b.mechAngle, rawOpt, angleOffNum, b.opticalAngle, b.wrappedAngle, b.cycleIndex ?? ''];
      for (const { result } of enabled) {
        const pt = result.rawSeries[i];
        row.push(pt?.y ?? '', pt?.yNorm ?? '');
      }
      for (const { result } of enabled) row.push(result.rawSeries[i]?.signedY);
      rawRows.push(row);
    }

    // Sheet 1: Acquisition, Calibration & Full Processing Operations Audit
    const hasShiftCalib = Math.abs(shiftOffNum) > 1e-6;
    const hasAngleCalib = Math.abs(angleOffNum) > 1e-6;
    const hasBaselineSub = Boolean(baselineInfo?.applied && baselineInfo.method && baselineInfo.method !== 'none');
    const isCalibrated = hasShiftCalib || hasAngleCalib;
    const dataLabel = matrix.fileName || '光谱数据';
    const derived = matrix.sourceKind === 'matrix_filter';
    const calibParts = [];
    if (derived) calibParts.push('数据处理工作区回传的派生光谱');
    if (despikeEnabled) calibParts.push('去宇宙射线');
    if (hasShiftCalib) calibParts.push(`横轴波数/波长校对 Δω = ${shiftOffNum >= 0 ? '+' : ''}${shiftOffNum} ${unitTag}`);
    if (hasAngleCalib) calibParts.push(`偏振零位角矫正 Δθ = ${angleOffNum >= 0 ? '+' : ''}${angleOffNum}°`);
    if (hasBaselineSub) calibParts.push(`光谱矩阵扣背底 (${baselineInfo.method}${baselineInfo.clampZero ? ', 负值归零' : ''})`);
    const calibNotice = isCalibrated
      ? `【重要提示】数据 ${dataLabel} 经过校对（${calibParts.join('；')}）。Raw_Angle_Series 记录每个采集列的角度及预处理后提取值。`
      : calibParts.length
        ? `【已预处理】数据 ${dataLabel}（${calibParts.join('；')}）。本次未追加波数偏移或偏振零位角矫正。`
        : `数据 ${dataLabel} 未施加波数偏移、扣背底或偏振零位角矫正（Δω = 0, Δθ = 0°）。`;
    const ramanOpLog = [
      `[1] ${derived ? '数据处理回传' : '原始导入'} (${matrix.fileName || 'unknown'}, ${matrix.spectrumCount} 条光谱 × ${matrix.rowCount} 像素)`,
      despikeEnabled ? `[2] 跨角度去宇宙射线 (修复 ${despikeInfo?.repairedPixels || 0} 像素)` : '[2] 去宇宙射线: 关闭',
      hasShiftCalib ? `[3] 横轴波数/波长校准 (Δω = ${shiftOffNum >= 0 ? '+' : ''}${shiftOffNum} ${unitTag})` : '[3] 横轴校准: 0 (未偏移)',
      hasBaselineSub ? `[4] 光谱矩阵扣背底 (${baselineInfo.method}, 均值扣除 ${baselineInfo.meanSubtracted ?? 0}, 负值归零=${baselineInfo.clampZero ? 'on' : 'off'})` : '[4] 光谱矩阵扣背底: 关闭',
      hasAngleCalib ? `[5] 偏振零位角矫正 (Δθ = ${angleOffNum >= 0 ? '+' : ''}${angleOffNum}°)` : '[5] 偏振零位角矫正: 0° (未偏转)',
      `[6] 多峰窗口提取 (${enabled.map(e => `${e.win.name}:${e.win.method}`).join(', ')})`,
      `[7] 周期分组 (${polarCfg?.selectedGroup || 'mean'}) + 归一化=${polarCfg?.normalize ? 'on' : 'off'} + 2θ/4θ 谐波最小二乘拟合`
    ];
    const metaRows = [
      ['Field', 'Value'],
      ['Calibration_Status', isCalibrated ? '【已校对 / CALIBRATED】' : (derived ? '上游派生数据 (DERIVED)' : calibParts.length ? '已预处理 (本次未校对角度/波数)' : '未校对 (RAW)')],
      ['Calibration_Notice', calibNotice],
      ['Input_Origin', derived ? '数据处理回传 (DERIVED)' : matrix.isDemo ? '模拟示例 (SIMULATION)' : matrix.sourceKind || '未记录'],
      ['Upstream_Processing', derived ? matrix.provenance?.matrixFilterSummary || '见上游处理记录' : ''],
      ['Source_File', matrix.fileName || ''],
      ['Spectral_Mode', modeId],
      ['PolarisView_version', provenance?.appVersion ?? globalThis.POLARISVIEW_VERSION ?? ''],
      ['Despike_Status', despikeEnabled ? 'applied' : despikeInfo?.reason || 'disabled'],
      ['Baseline_Requested', baselineInfo?.method || 'none'],
      ['Baseline_Applied', hasBaselineSub],
      ['Si_Calibration_Method', siCalibInfo?.method ?? ''],
      ['Si_Flank_RMS', siCalibInfo?.flankRms ?? null],
      ['Si_Flank_Points_Per_Side', siCalibInfo?.flankPointsPerSide ?? null],
      ['Axis_Min', matrix.shiftMin], ['Axis_Max', matrix.shiftMax],
      ['X_Axis_Unit', unitTag],
      ['Export_Type', 'multipeak_polarization'],
      ['Value_Definitions', 'Signed = extracted before negative protection. Raw = extracted after protection, before normalization. Displayed = Raw / divisor.'],
      ['Fit_Definitions', 'Givens QR, 2θ + 4θ. RMSE uses N. Residual_SE uses N - 5. Fitted values retain sign. 360° is a plot closure.'],
      ['Mean_Definitions', 'Mean and SD use independent cycles. Fit_Input follows Fit_Group. Overlapping groups reuse observations.'],
      ['Reference_Config_File', refMatrix?.fileName || 'none'],
      ['Exported_UTC', provenance?.exportedAt || new Date().toISOString()],
      ['Provenance_JSON', provenance ? JSON.stringify(provenance) : ''],
      ['Spectrum_Rows', matrix.rowCount],
      ['Spectrum_Count', matrix.spectrumCount],
      [`Axis_Range_${unitTag}`, `${matrix.shiftMin.toFixed(axisPrec)} to ${matrix.shiftMax.toFixed(axisPrec)}`],
      [`Axis_Shift_Offset_${unitTag}`, shiftOffNum],
      ['Si_Calibration_Temp_Preset', siCalibInfo?.tempPreset ?? ''],
      ['Si_Calibration_Target_cm-1', siCalibInfo?.targetSi ?? ''],
      ['Si_Calibration_Detected_SubPixel_cm-1', siCalibInfo?.detectedShift ?? ''],
      ['Si_Calibration_FWHM_cm-1', siCalibInfo?.fwhm ?? ''],
      ['Si_Calibration_SNR', siCalibInfo?.snr ?? ''],
      ['Cosmic_Ray_Removal', despikeEnabled ? `on (repaired ${despikeInfo?.repairedPixels || 0} pts in ${despikeInfo?.affectedSpectra || 0} spectra)` : 'off'],
      ['Matrix_Baseline_Method', hasBaselineSub ? baselineInfo.method : 'none'],
      ['Matrix_Baseline_ClampZero', hasBaselineSub ? (baselineInfo.clampZero ? 'on' : 'off') : 'n/a'],
      ['Active_Negative_Before_Clamp_Pct', hasBaselineSub ? baselineInfo.negativePercent ?? '' : ''],
      ['Active_Clipped_Points', hasBaselineSub ? baselineInfo.clippedActivePoints ?? '' : ''],
      [ 'Matrix_Baseline_Mean_Subtracted', hasBaselineSub ? (baselineInfo.meanSubtracted ?? 0) : 0],
      ['Spectral_Crop_Range', cropRange ? `${cropRange.start} to ${cropRange.end} ${unitTag}` : 'full'],
      ['Stokes_Only_Filter', stokesOnly ? 'on' : 'off'],
      ['Spectral_Mask_' + unitTag, rayleighCfg?.enabled ? `${rayleighCfg.min} to ${rayleighCfg.max}` : 'off'],
      ['Optical_Factor_k', polarCfg?.opticalFactor ?? 2],
      ['Polarization_Config', polarCfg?.polarConfig || 'unspecified'],
      ['Rotation_Direction', (polarCfg?.rotationDir === -1) ? 'CW (-1)' : 'CCW (+1)'],
      ['Start_Mech_Angle_deg', polarCfg?.startAngle ?? 0],
      ['Step_Mech_Angle_deg', polarCfg?.stepAngle ?? 5],
      ['Angle_Zero_Offset_deg', angleOffNum],
      ['Selected_Group', polarCfg?.selectedGroup || 'mean'],
      ['Normalized_Display', polarCfg?.normalize ? 'on' : 'off'],
      ['ThetaMax_Note', 'Fit_Theta_Max_deg_Primary 为谐波拟合主值（定量依据）；Measured_Theta_Max_deg_Ref 为离散实测最大点角度（仅供参考）'],
      ['Processing_Operations_Log', ramanOpLog.join(' | ')],
      ['Exported_Peak_Windows', enabled.length],
      ['WITec_Header_Meta_JSON', JSON.stringify(matrix.witecMeta || {})]
    ];

    return this.createWorkbook([
      { name: 'Acquisition_Metadata', rows: metaRows, tabRole: 'reference' },
      { name: 'Fit_Summary', rows: summaryRows, tabRole: 'filtered' },
      { name: 'Polar_Mean_And_Fit', rows: meanRows, columnRoles, peakStarts, freezeAxis: true, tabRole: 1 },
      { name: 'Raw_Angle_Series', rows: rawRows, tabRole: 'support' },
      { name: 'Mean_Summary', rows: meanRows.map(row => meanColumnIndices.map(index => row[index])),
        columnRoles: meanColumnIndices.map(index => columnRoles[index]), tabRole: 'mean', freezeAxis: true }
    ]);
  }

  static exportRamanMultiPeak(payload) {
    const blob = this.buildRamanMultiPeakWorkbook(payload);
    if (!blob) return false;
    const simulated = Boolean(payload?.matrix?.isDemo || payload?.provenance?.dataKind === 'simulation');
    this.download(blob, ExportNames.file(ExportNames.matrixSource(payload.matrix), 'multipeak_polar', 'xlsx', { simulated }));
    return true;
  }

  /**
   * Build a 3-sheet XLSX workbook for the processed full spectral matrix
   * (after cosmic ray removal, wavenumber/eV calibration, and matrix baseline subtraction).
   */
  static buildProcessedMatrixWorkbook(payload) {
    const sheets = this.buildProcessedSpectrumMatrixSheets(payload);
    return sheets ? this.createWorkbook(sheets) : null;
  }

  static buildProcessedSpectrumMatrixSheets(payload) {
    const { matrix, polarCfg, rayleighCfg, stokesOnly, despikeEnabled, despikeInfo, shiftOffset, siCalibInfo, baselineInfo, cropRange, spectralMode, provenance, exportScope, maskRemovedRows } = payload || {};
    if (!matrix || !matrix.shiftAxis || !matrix.spectra?.length) return null;

    const modeId = spectralMode || 'raman_cm';
    const unitTag = modeId === 'pl_nm' ? 'nm' : (modeId === 'pl_ev' ? 'eV' : 'cm-1');
    const axisPrec = modeId === 'pl_ev' ? 4 : 2;
    const shiftOffNum = Number.isFinite(Number(shiftOffset)) ? Number(shiftOffset) : 0;
    const angleOffNum = Number.isFinite(Number(polarCfg?.angleOffset)) ? Number(polarCfg.angleOffset) : 0;
    const hasShiftCalib = Math.abs(shiftOffNum) > 1e-6;
    const hasAngleCalib = Math.abs(angleOffNum) > 1e-6;
    const hasBaselineSub = Boolean(baselineInfo?.applied && baselineInfo.method && baselineInfo.method !== 'none');
    const isCalibrated = hasShiftCalib || hasAngleCalib;
    const dataLabel = matrix.fileName || '光谱矩阵';
    const derived = matrix.sourceKind === 'matrix_filter';
    const opsSummary = [];
    if (derived) opsSummary.push('数据处理工作区回传的派生光谱');
    const axisTransformed = matrix.convertedFrom && matrix.convertedTo && matrix.convertedFrom !== matrix.convertedTo;
    if (axisTransformed) opsSummary.push('PL 横轴已换算为 ' + unitTag);
    if (despikeEnabled) opsSummary.push(`去宇宙射线 (${despikeInfo?.repairedPixels || 0} 点)`);
    if (hasShiftCalib) opsSummary.push(`横轴校对 Δω = ${shiftOffNum >= 0 ? '+' : ''}${shiftOffNum} ${unitTag}`);
    if (hasBaselineSub) opsSummary.push(`扣背底 (${baselineInfo.method}${baselineInfo.clampZero ? ', 负值归零' : ''})`);
    if (cropRange) opsSummary.push(`区间裁剪 (${cropRange.start} ~ ${cropRange.end} ${unitTag})`);
    if (hasAngleCalib) opsSummary.push(`偏振零位角矫正 Δθ = ${angleOffNum >= 0 ? '+' : ''}${angleOffNum}°`);

    const notice = isCalibrated
      ? `【重要提示】数据 ${dataLabel} 经过校对（${opsSummary.join('；')}）。本工作簿 Processed_Spectrum_Matrix 为处理后光谱矩阵。`
      : opsSummary.length
        ? `【已预处理】数据 ${dataLabel}（${opsSummary.join('；')}），本次未追加波数/角度校对偏移。`
        : `数据 ${dataLabel} 为未修改的原始光谱矩阵导出（Δω = 0, Δθ = 0°, 未扣背底）。`;

    const opLog = [
      `[1] ${derived ? '数据处理回传' : '原始导入'} (${dataLabel}, ${matrix.spectrumCount} 谱 × ${provenance?.main?.rowCount ?? matrix.rowCount} 像素)` +
        (axisTransformed ? '，PL 横轴已换算为 ' + unitTag : ''),
      despikeEnabled ? `[2] 去宇宙射线 (修复 ${despikeInfo?.repairedPixels || 0} 像素)` : '[2] 去宇宙射线: 关闭',
      hasShiftCalib ? `[3] 横轴校对 (Δω = ${shiftOffNum >= 0 ? '+' : ''}${shiftOffNum} ${unitTag})` : '[3] 横轴校对: 0',
      hasBaselineSub ? `[4] 矩阵扣背底 (${baselineInfo.method}, 均值扣除 ${baselineInfo.meanSubtracted ?? 0}, 负值归零=${baselineInfo.clampZero ? 'on' : 'off'})` : '[4] 矩阵扣背底: 关闭',
      cropRange ? `[5] 光谱区间裁剪 (${cropRange.start} ~ ${cropRange.end} ${unitTag})` : '[5] 光谱区间裁剪: 全范围',
      hasAngleCalib ? `[6] 偏振零位角矫正 (Δθ = ${angleOffNum >= 0 ? '+' : ''}${angleOffNum}°)` : '[6] 偏振零位角矫正: 0°'
    ];

    const metaRows = [
      ['Field', 'Value'],
      ['Calibration_Status', isCalibrated ? '【已校对 / CALIBRATED】' : (derived ? '上游派生数据 (DERIVED)' : opsSummary.length ? '已预处理 (本次未校对角度/波数)' : '未校对 (RAW)')],
      ['Calibration_Notice', notice],
      ['Input_Origin', derived ? '数据处理回传 (DERIVED)' : matrix.isDemo ? '模拟示例 (SIMULATION)' : matrix.sourceKind || '未记录'],
      ['Upstream_Processing', derived ? matrix.provenance?.matrixFilterSummary || '见上游处理记录' : ''],
      ['Export_Type', exportScope === 'cropped' ? 'Processed_Cropped_Spectral_Matrix' : 'Processed_Full_Spectral_Matrix'],
      ['Masked_Rows_Removed', maskRemovedRows ?? 0],
      ['Source_File', matrix.fileName || ''],
      ['Spectral_Mode', modeId],
      ['PolarisView_version', provenance?.appVersion ?? globalThis.POLARISVIEW_VERSION ?? ''],
      ['Despike_Status', despikeEnabled ? 'applied' : despikeInfo?.reason || 'disabled'],
      ['Baseline_Requested', baselineInfo?.method || 'none'],
      ['Baseline_Applied', hasBaselineSub],
      ['Si_Calibration_Method', siCalibInfo?.method ?? ''],
      ['Si_Flank_RMS', siCalibInfo?.flankRms ?? null],
      ['Si_Flank_Points_Per_Side', siCalibInfo?.flankPointsPerSide ?? null],
      ['Axis_Min', matrix.shiftMin], ['Axis_Max', matrix.shiftMax],
      ['X_Axis_Unit', unitTag],
      ['Exported_UTC', provenance?.exportedAt || new Date().toISOString()],
      ['Provenance_JSON', provenance ? JSON.stringify(provenance) : ''],
      ['Spectrum_Rows', matrix.rowCount],
      ['Spectrum_Count', matrix.spectrumCount],
      [`Axis_Range_${unitTag}`, `${matrix.shiftMin.toFixed(axisPrec)} to ${matrix.shiftMax.toFixed(axisPrec)}`],
      [`Axis_Shift_Offset_${unitTag}`, shiftOffNum],
      ['Si_Calibration_Temp_Preset', siCalibInfo?.tempPreset ?? ''],
      ['Si_Calibration_Target_cm-1', siCalibInfo?.targetSi ?? ''],
      ['Si_Calibration_Detected_SubPixel_cm-1', siCalibInfo?.detectedShift ?? ''],
      ['Cosmic_Ray_Removal', despikeEnabled ? `on (repaired ${despikeInfo?.repairedPixels || 0} pts)` : 'off'],
      ['Matrix_Baseline_Method', hasBaselineSub ? baselineInfo.method : 'none'],
      ['Matrix_Baseline_ClampZero', hasBaselineSub ? (baselineInfo.clampZero ? 'on' : 'off') : 'n/a'],
      ['Active_Negative_Before_Clamp_Pct', hasBaselineSub ? baselineInfo.negativePercent ?? '' : ''],
      ['Active_Clipped_Points', hasBaselineSub ? baselineInfo.clippedActivePoints ?? '' : ''],
      [ 'Matrix_Baseline_Mean_Subtracted', hasBaselineSub ? (baselineInfo.meanSubtracted ?? 0) : 0],
      ['Spectral_Crop_Range', cropRange ? `${cropRange.start} to ${cropRange.end} ${unitTag}` : 'full'],
      ['Stokes_Only_Filter', stokesOnly ? 'on' : 'off'],
      ['Rayleigh_Mask', rayleighCfg?.enabled ? `${rayleighCfg.min} to ${rayleighCfg.max}` : 'off'],
      ['Angle_Zero_Offset_deg', angleOffNum],
      ['Groups_Mean_Method', 'Equal weight for independent cycles at each calibrated wrapped angle. Shared boundary belongs to the following cycle. Final endpoint is retained. The 360° mean column, if present, repeats 0° for plotting.'],
      ['Processing_Operations_Log', opLog.join(' | ')],
      ['WITec_Header_Meta_JSON', JSON.stringify(matrix.witecMeta || {})]
    ];

    return [{ name:'Acquisition_Metadata', rows:metaRows, tabRole:'reference' }, ...this.buildSpectralTables(payload, true)];
  }

  // In-app transfers and XLSX files use the same angle assignment and cycle means.
  // Skip workbook-only metadata and the mean-spectrum sheet on the interactive path.
  static buildSpectralTables({matrix, polarCfg, spectralMode}, includeSummary = false) {
    const axisLabel = spectralMode === 'pl_nm' ? 'Wavelength_nm' : (spectralMode === 'pl_ev' ? 'Photon_Energy_eV' : 'Raman_Shift_cm-1');
    const angleOffNum = Number.isFinite(Number(polarCfg?.angleOffset)) ? Number(polarCfg.angleOffset) : 0;
    const startAngle = Number.isFinite(Number(polarCfg?.startAngle)) ? Number(polarCfg.startAngle) : 0;
    const stepAngle = Number.isFinite(Number(polarCfg?.stepAngle)) ? Number(polarCfg.stepAngle) : 5;
    const optFactor = Number.isFinite(Number(polarCfg?.opticalFactor)) ? Number(polarCfg.opticalFactor) : 2;
    const rotDir = Number(polarCfg?.rotationDir) === -1 ? -1 : 1;
    const nSpec = matrix.spectra.length;
    const nRows = matrix.shiftAxis.length;
    const matrixHeader = [axisLabel];
    const matrixAngleRow = ['Angle_deg'];
    const specMeta = [];
    for (let s = 0; s < nSpec; s++) {
      const rawOpt = rotDir * (startAngle + s * stepAngle) * optFactor;
      const optDeg = rawOpt + angleOffNum;
      const relDeg = s * stepAngle * optFactor;
      const wrappedDeg = RamanEngine.wrapOpticalAngle(optDeg);
      specMeta.push({ s, relDeg, wrappedDeg });
      matrixHeader.push(`Spec_${s + 1}_${Number(optDeg.toFixed(1))}deg`);
      matrixAngleRow.push(optDeg);
    }
    const matrixRows = [matrixHeader, matrixAngleRow];
    const meanRows = [[axisLabel, 'Mean_Intensity', 'Max_Intensity', 'Baseline_Mean_Subtracted']];
    const baseMean = matrix.baselineMean || null;

    for (let i = 0; i < nRows; i++) {
      const xVal = matrix.shiftAxis[i];
      const row = new Array(nSpec + 1);
      row[0] = xVal;
      const sum = includeSummary ? new PolarisNumerics.Accumulator() : null;
      let maxV = -Infinity;
      for (let s = 0; s < nSpec; s++) {
        const v = matrix.spectra[s][i];
        row[s + 1] = v;
        if (includeSummary) {
          sum.add(v);
          if (v > maxV) maxV = v;
        }
      }
      matrixRows.push(row);
      if (includeSummary) meanRows.push([
        xVal,
        sum.value / nSpec,
        maxV,
        baseMean ? baseMean[i] : 0
      ]);
    }

    // Build Group 1 (0~360°), Group 2 (360~720°), Group 3 (180~540° overlap) all normalized 0→360°
    const eps = 1e-6;
    const span = specMeta.at(-1).relDeg;
    const cycleCount = RamanEngine.independentCycleCount(span);
    const g1 = specMeta.filter(m => m.relDeg >= -eps && m.relDeg <= 360 + eps);
    const g2 = specMeta.filter(m => m.relDeg >= 360 - eps && m.relDeg <= 720 + eps);
    const g3 = specMeta.filter(m => m.relDeg >= 180 - eps && m.relDeg <= 540 + eps);

    const normalizeGroupTo0_360 = (groupList) => {
      if (groupList.length === 0) return [];
      const firstRel = groupList[0].relDeg;
      const mapped = groupList.map((m, idx) => {
        const isClosingEndpoint = idx === groupList.length - 1 && Math.abs((m.relDeg - firstRel) - 360) <= eps;
        return { s: m.s, deg: isClosingEndpoint && m.wrappedDeg === 0 ? 360 : m.wrappedDeg };
      });
      mapped.sort((a, b) => a.deg - b.deg);
      return mapped.filter((entry, i) => i === 0 || entry.deg !== mapped[i - 1].deg);
    };

    const buildGroupRows = (groupList) => {
      const cols = normalizeGroupTo0_360(groupList);
      const hdr = [axisLabel, ...cols.map(c => `Spec_${c.s + 1}_${c.deg}deg`)];
      const angRow = ['Angle_deg', ...cols.map(c => c.deg)];
      const rows = [hdr, angRow];
      for (let i = 0; i < nRows; i++) {
        const r = [matrix.shiftAxis[i]];
        for (const c of cols) r.push(matrix.spectra[c.s][i]);
        rows.push(r);
      }
      return rows;
    };

    const sheets = [
      {
        name: 'Processed_Spectrum_Matrix',
        rows: matrixRows,
        headerRows: 2,
        freezeAxis: true,
        tabRole: 'filtered',
        columnRoles: matrixHeader.map((_, c) => c === 0 ? 'axis' : 'filtered')
      }
    ];

    for (const [groupId, group] of [[1, g1], [2, g2], [3, g3]]) {
      if (group.length < 2 || (groupId === 2 && cycleCount < 2) || (groupId === 3 && span < 540 - eps)) continue;
      const rows = buildGroupRows(group);
      sheets.push({
        name: 'Group_' + groupId,
        rows, headerRows: 2, freezeAxis: true, tabRole: groupId,
        columnRoles: rows[0].map((_, column) => column === 0 ? 'axis' : groupId)
      });
    }

    // Groups Mean Matrix: average spectra across groups at each unique wrapped angle (0°→360°)
    const angleBuckets = new Map();
    for (const m of specMeta) {
      const cycle = RamanEngine.independentCycleIndex(m.relDeg, cycleCount);
      if (cycle === null) continue;
      if (!angleBuckets.has(m.wrappedDeg)) angleBuckets.set(m.wrappedDeg, new Map());
      const byCycle = angleBuckets.get(m.wrappedDeg);
      if (!byCycle.has(cycle)) byCycle.set(cycle, []);
      byCycle.get(cycle).push(m.s);
    }
    const sortedAngles = [...angleBuckets.keys()].sort((a, b) => a - b);
    if (sortedAngles.length >= 2) {
      const displayAngles = sortedAngles[0] === 0 ? [...sortedAngles, 360] : sortedAngles;
      const meanMatHeader = [axisLabel, ...displayAngles.map(a => `Mean_${a}deg`)];
      const meanAngleRow = ['Angle_deg', ...displayAngles.map(a => Number(a))];
      const meanMatRows = [meanMatHeader, meanAngleRow];
      const buckets = displayAngles.map(ang => [...angleBuckets.get(ang === 360 ? 0 : ang).values()]);
      for (let i = 0; i < nRows; i++) {
        const r = [matrix.shiftAxis[i]];
        for (const cycles of buckets) {
          const acc = new PolarisNumerics.Accumulator();
          for (const indices of cycles) {
            if (indices.length === 1) acc.add(matrix.spectra[indices[0]][i]);
            else {
              const group = new PolarisNumerics.Accumulator();
              for (const index of indices) group.add(matrix.spectra[index][i]);
              acc.add(group.value / indices.length);
            }
          }
          r.push(acc.value / cycles.length);
        }
        meanMatRows.push(r);
      }
      sheets.push({ name: 'Groups_Mean_Matrix', rows: meanMatRows, headerRows: 2, freezeAxis: true, tabRole: 'mean',
        columnRoles: meanMatHeader.map((_, column) => column === 0 ? 'axis' : 'mean') });
    }

    if (includeSummary) sheets.push({ name: 'Mean_Spectrum', rows: meanRows, freezeAxis: true, tabRole: 'mean', columnRoles: ['axis', 'mean', 'support', 'baseline'] });
    return sheets;
  }

  static exportProcessedSpectrumMatrix(payload) {
    const blob = this.buildProcessedMatrixWorkbook(payload);
    if (!blob) return false;
    const suffix = payload.exportScope === 'cropped' ? 'processed_matrix_cropped' : 'processed_matrix_full';
    const simulated = Boolean(payload?.matrix?.isDemo || payload?.provenance?.dataKind === 'simulation');
    this.download(blob, ExportNames.file(ExportNames.matrixSource(payload.matrix), suffix, 'xlsx', { simulated }));
    return true;
  }

  static sanitizeSheets(sheets) {
    const used = new Set();
    return sheets.map((sheet, i) => {
      let base = String(sheet?.name ?? '')
        .replace(/[:\\/?*[\]\x00-\x1f]/g, '_')
        .trim()
        .replace(/^'+|'+$/g, '')
        .trim();
      if (!base) base = 'Sheet_' + (i + 1);
      let name = base.slice(0, 31).replace(/'+$/g, '') || 'Sheet_' + (i + 1);
      let n = 2;
      while (used.has(name.toLowerCase())) {
        const suffix = '_' + n++;
        const prefix = base.slice(0, Math.max(1, 31 - suffix.length)).replace(/'+$/g, '');
        name = (prefix || 'S') + suffix;
      }
      used.add(name.toLowerCase());
      return name === sheet.name ? sheet : { ...sheet, name };
    });
  }

  static createWorkbook(rawSheets) {
    const sheets = this.sanitizeSheets(rawSheets);
    const roles = new Set(
      sheets.flatMap(sheet => [sheet.tabRole, ...(sheet.columnRoles || [])].filter(r => r !== undefined && r !== null))
    );
    const styles = this.buildStyles(roles);
    const files = [
      ['[Content_Types].xml', this.contentTypes(sheets.length)],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', this.workbookXml(sheets)],
      ['xl/_rels/workbook.xml.rels', this.workbookRelationships(sheets.length)],
      ['xl/styles.xml', styles.xml],
      ...sheets.map((sheet, i) => [`xl/worksheets/sheet${i + 1}.xml`, this.sheetXml(sheet, styles.byRole)])
    ];
    return new Blob([this.zipStore(files)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  static sheetXml(sheet, stylesByRole) {
    const { headerRows = 1, columnRoles, peakStarts = [], freezeAxis = false, tabRole } = sheet;
    let { rows } = sheet;
    if (rows.length > 1048576 || rows.some(row => row.length > 16384)) {
      throw new Error('工作表超过 XLSX 行列限制，请导出 CSV 或缩小范围。');
    }
    rows = rows.flatMap(row => {
      if (row.length !== 2 || !(rows[0]?.[0] === 'Field' || rows[0]?.[0] === 'Section') || typeof row[1] !== 'string' || row[1].length <= 30000) return [row];
      const chunks = [];
      for (let offset = 0; offset < row[1].length;) {
        let end = Math.min(offset + 30000, row[1].length);
        if (end < row[1].length && /[\uD800-\uDBFF]/.test(row[1][end - 1])) end--;
        chunks.push([row[0] + '_' + (chunks.length + 1), row[1].slice(offset, end)]);
        offset = end;
      }
      return chunks;
    });
    if (rows.length > 1048576) throw new Error('拆分处理记录后超过 XLSX 行数限制。');
    const count = rows.reduce((max, row) => Math.max(max, row.length), 1);
    const header = rows[0] || [];
    const isKeyValSheet = header[0] === 'Field' && header[1] === 'Value';
    const coreIdentityFields = new Set([
      'Exported_Group_Sheet', 'ProcessedGroupSheets', 'Processed_Group_Sheets', 'SourceSheet', 'Sheet',
      'SourceFile', 'Source_File', 'InputFile', 'File', 'Source',
      'Export_Type', 'Spectral_Mode', 'Optical_Angles', 'X_Axis_Unit', 'Dimensions',
      'Data_Type', 'Analysis_mode', 'Fit_R_squared_percent', 'Modulation_proxy_percent',
      'Extinction_ratio', 'Fit_Peak_thetaMax_deg_Primary', 'Axis_theta0_deg'
    ]);
    const coreProcessFields = new Set([
      'OutlierMethod_Label', 'BackgroundMode_Label', 'SmoothType_Label', 'CropX',
      'Crop_Range', 'Outlier_Method', 'Baseline_Method', 'Smooth_Method',
      'Outlier_And_Gap_Edits', 'Workbook_Sheet_Guide',
      'XUnitConversion', 'Baseline_algorithm', 'Polarization_angle_offset_DeltaTheta_deg',
      'Processing_Operations_Log', 'Si_Calibration_Target_cm-1', 'Si_Calibration_Detected_SubPixel_cm-1',
      'Cosmic_Ray_Removal', 'Matrix_Baseline_Method', 'Spectral_Crop_Range', 'Angle_Zero_Offset_deg'
    ]);
    const dividers = new Set(peakStarts);
    const widths = Array.from({ length: count }, (_, i) => {
      if (isKeyValSheet) return i === 0 ? 36 : i === 1 ? 84 : 20;
      const defaultWidth = i === 0 ? 15 : 18;
      return columnRoles ? Math.max(defaultWidth, Math.min(38, String(header[i] ?? '').length + 6)) : defaultWidth;
    });
    const columnFormats = columnRoles?.map((role, index) => {
      const style = stylesByRole.get(role);
      return dividers.has(index) ? style?.divider : style?.regular;
    });
    const headerHeight = columnRoles ? Math.max(21, ...header.map((value, i) => {
      const lines = Math.ceil(String(value ?? '').length / Math.max(1, widths[i] - 6));
      return 6 + 15 * lines;
    })) : 0;
    const rowXml = rows.map((row, r) => {
      const height = r === 0 && headerHeight ? ` ht="${headerHeight}" customHeight="1"` : '';
      let kvRole = null;
      if (isKeyValSheet && r >= headerRows) {
        const key = String(row[0] ?? '');
        if ((key === 'Index' && String(row[1] ?? '') === 'Source column') || /^===\s.*\s===$/.test(key)) {
          kvRole = 'section';
        } else if (coreIdentityFields.has(key)) {
          kvRole = 'identity';
        } else if (coreProcessFields.has(key)) {
          kvRole = 'process';
        }
      }
      const cells = row.map((value, c) => this.cellXml(value, c + 1, r + 1, headerRows, columnFormats?.[c], kvRole));
      return `<row r="${r + 1}"${height}>${cells.join('')}</row>`;
    }).join('');
    const cols = widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('');
    const hasY = headerRows > 0;
    const firstScrollableCell = (freezeAxis ? 'B' : 'A') + (headerRows + 1);
    const activePane = hasY ? (freezeAxis ? 'bottomRight' : 'bottomLeft') : 'topRight';
    const pane = (freezeAxis || hasY)
      ? `<pane ${freezeAxis ? 'xSplit="1" ' : ''}${hasY ? `ySplit="${headerRows}" ` : ''}topLeftCell="${firstScrollableCell}" activePane="${activePane}" state="frozen"/>`
      : '';
    const sheetView = pane ? `<sheetView workbookViewId="0">${pane}</sheetView>` : '<sheetView workbookViewId="0"/>';
    const filter = !isKeyValSheet && headerRows >= 1 && rows.length > headerRows
      ? `<autoFilter ref="A1:${this.columnName(count)}${rows.length}"/>`
      : '';
    const tabColor = stylesByRole.get(tabRole)?.headerColor;
    const sheetProperties = tabColor ? `<sheetPr><tabColor rgb="FF${tabColor}"/></sheetPr>` : '';
    return '<?xml version="1.0" encoding="UTF-8"?>' +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sheetProperties}` +
      `<sheetViews>${sheetView}</sheetViews>` +
      `<cols>${cols}</cols><sheetData>${rowXml}</sheetData>${filter}</worksheet>`;
  }

  static cellXml(value, col, row, headerRows = 1, columnFormat, kvRole = null) {
    const ref = `${this.columnName(col)}${row}`;
    const isHeaderRow = row <= headerRows;
    const isSubHeader = headerRows >= 2 && row === 2;
    const isHighlight = !isHeaderRow && typeof value === 'string' && (value.startsWith('【已校对') || value.startsWith('【已处理') || value.startsWith('【已预处理') || value.startsWith('【批量已处理') || value.startsWith('【原始数据') || value.startsWith('【重要提示】'));
    const numeric = typeof value === 'number' && Number.isFinite(value);
    let styleId = isHeaderRow ? 1 : isHighlight ? 3 : numeric ? 2 : 0;
    if (!isHeaderRow && !isHighlight && kvRole === 'section') styleId = 1;
    else if (!isHeaderRow && !isHighlight && kvRole === 'identity') styleId = col === 1 ? 4 : 5;
    else if (!isHeaderRow && !isHighlight && kvRole === 'process') styleId = col === 1 ? 6 : 7;
    if (columnFormat) styleId = isSubHeader ? columnFormat.subHeader : isHeaderRow ? columnFormat.header : columnFormat.body;
    const style = styleId ? ' s="' + styleId + '"' : '';
    if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"${style}><v>${value}</v></c>`;
    if (value == null || value === '' || typeof value === 'number') return `<c r="${ref}"${style}/>`;
    if (typeof value === 'boolean') return `<c r="${ref}"${style} t="b"><v>${Number(value)}</v></c>`;
    const text = String(value);
    if (text.length > 32767) throw new Error(`单元格 ${ref} 超过 XLSX 文本长度限制。`);
    return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${this.escapeXml(text)}</t></is></c>`;
  }

  static contentTypes(count) {
    const overrides = Array.from({ length: count }, (_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
    return `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${overrides}</Types>`;
  }

  static workbookXml(sheets) {
    return `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${this.escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`;
  }

  static workbookRelationships(count) {
    return `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Array.from({ length: count }, (_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${count + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  }

  static buildStyles(roles) {
    const solidFill = rgb => `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
    const fills = [
      '<fill><patternFill patternType="none"/></fill>',
      '<fill><patternFill patternType="gray125"/></fill>',
      solidFill('1F4E78'),
      solidFill('FEF3C7'),
      solidFill('DBEAFE'),
      solidFill('EFF6FF'),
      solidFill('D1FAE5'),
      solidFill('ECFDF5')
    ];
    const formats = [
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"/>',
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>',
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"/>',
      '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>',
      '<xf numFmtId="0" fontId="4" fillId="4" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>',
      '<xf numFmtId="0" fontId="4" fillId="5" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>',
      '<xf numFmtId="0" fontId="5" fillId="6" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>',
      '<xf numFmtId="0" fontId="5" fillId="7" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>'
    ];
    const primaryGroupColors = ['2156A1', '9C4018', '006B60', '594398', '8C345D', '465F16'];
    const roleColors = {
      axis: ['243A53', 'EEF3F8'],
      filtered: ['0F766E', 'ECFDF5'],
      baseline: ['B45309', 'FFFBEB'],
      mean: ['533476', 'F0E8F9'],
      reference: ['365868', 'EAF2F6'],
      support: ['56616E', 'F4F6F8'],
      warning: ['B91C1C', 'FEF2F2'],
      metric: ['4338CA', 'EEF2FF']
    };
    const colorHex = channels => channels.map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase();
    const byRole = new Map();
    for (const role of roles) {
      const phase = (role - 1) * Math.PI * (3 - Math.sqrt(5));
      const groupColor = Number.isInteger(role) && (primaryGroupColors[role - 1] ||
        colorHex([0, 2, 4].map(offset => Math.round(91 + 54 * Math.cos(phase + offset * Math.PI / 3)))));
      const groupTint = groupColor && colorHex(groupColor.match(/../g)
        .map(channel => Math.round(213 + 42 * parseInt(channel, 16) / 255)));
      const [headerColor, bodyColor] = roleColors[role] || [groupColor, groupTint];
      const headerFill = fills.length;
      fills.push(solidFill(headerColor), solidFill(bodyColor));
      const addFormats = borderId => {
        const header = formats.length;
        const numericFont = role === 'axis' || role === 'mean' || role === 'reference' ? 3 : 0;
        formats.push(
          `<xf numFmtId="0" fontId="1" fillId="${headerFill}" borderId="${borderId}" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>`,
          `<xf numFmtId="0" fontId="3" fillId="${headerFill + 1}" borderId="3" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>`,
          `<xf numFmtId="0" fontId="${numericFont}" fillId="${headerFill + 1}" borderId="${borderId}" applyFont="1" applyFill="1" applyBorder="1"/>`
        );
        return { header, subHeader: header + 1, body: header + 2 };
      };
      byRole.set(role, { headerColor, regular: addFormats(1), divider: addFormats(2) });
    }
    const xml = '<?xml version="1.0" encoding="UTF-8"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="6"><font><sz val="10"/><name val="Aptos"/></font>' +
      '<font><b/><color rgb="FFFFFFFF"/><sz val="10"/><name val="Aptos"/></font>' +
      '<font><b/><color rgb="FF7C2D12"/><sz val="10"/><name val="Aptos"/></font>' +
      '<font><b/><color rgb="FF243A53"/><sz val="10"/><name val="Aptos"/></font>' +
      '<font><b/><color rgb="FF1E3A8A"/><sz val="10"/><name val="Aptos"/></font>' +
      '<font><b/><color rgb="FF065F46"/><sz val="10"/><name val="Aptos"/></font></fonts>' +
      `<fills count="${fills.length}">${fills.join('')}</fills>` +
      '<borders count="4"><border><left/><right/><top/><bottom/><diagonal/></border>' +
      '<border><left style="thin"><color rgb="FFD9E2F3"/></left><right style="thin"><color rgb="FFD9E2F3"/></right>' +
      '<top style="thin"><color rgb="FFD9E2F3"/></top><bottom style="thin"><color rgb="FFD9E2F3"/></bottom><diagonal/></border>' +
      '<border><left style="medium"><color rgb="FF8091A4"/></left><right style="thin"><color rgb="FFD9E2F3"/></right>' +
      '<top style="thin"><color rgb="FFD9E2F3"/></top><bottom style="thin"><color rgb="FFD9E2F3"/></bottom><diagonal/></border>' +
      '<border><left style="thin"><color rgb="FFD9E2F3"/></left><right style="thin"><color rgb="FFD9E2F3"/></right>' +
      '<top style="thin"><color rgb="FFD9E2F3"/></top><bottom style="medium"><color rgb="FF64748B"/></bottom><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${formats.length}">${formats.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    return { xml, byRole };
  }

  static zipStore(files) {
    const encoder = new TextEncoder(); const parts = []; const central = []; let offset = 0;
    files.forEach(([name, text]) => {
      const nameBytes = encoder.encode(name), data = text instanceof Uint8Array ? text : encoder.encode(text), crc = this.crc32(data);
      const local = this.header(0x04034b50, [20, 0x0800, 0, 0, 0, crc, data.length, data.length, nameBytes.length, 0]);
      parts.push(local, nameBytes, data);
      central.push(this.header(0x02014b50, [20, 20, 0x0800, 0, 0, 0, crc, data.length, data.length, nameBytes.length, 0, 0, 0, 0, 0, offset]), nameBytes);
      offset += local.length + nameBytes.length + data.length;
    });
    const centralSize = central.reduce((n, p) => n + p.length, 0);
    parts.push(...central, this.header(0x06054b50, [0, 0, files.length, files.length, centralSize, offset, 0]));
    return new Blob(parts);
  }

  static header(signature, values) {
    const sizes = signature === 0x04034b50 ? [2, 2, 2, 2, 2, 4, 4, 4, 2, 2] : signature === 0x02014b50 ? [2, 2, 2, 2, 2, 2, 4, 4, 4, 2, 2, 2, 2, 2, 4, 4] : [2, 2, 2, 2, 4, 4, 2];
    const out = new Uint8Array(4 + values.reduce((n, _, i) => n + sizes[i], 0)); const view = new DataView(out.buffer); view.setUint32(0, signature, true);
    let pos = 4; values.forEach((v, i) => { const size = sizes[i]; size === 2 ? view.setUint16(pos, v, true) : view.setUint32(pos, v >>> 0, true); pos += size; }); return out;
  }

  static crc32(bytes) { let crc = -1; for (const b of bytes) { crc ^= b; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); } return (crc ^ -1) >>> 0; }
  static columnName(n) { let s = ''; while (n) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }
  static escapeXml(s) { return s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '\uFFFD').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]); }
  static download(blob, filename) { const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 0); }
}

if (typeof window !== 'undefined') window.XlsxExporter = XlsxExporter;
