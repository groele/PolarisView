/**
 * raman-io.js
 * Raman / PL 数据导入导出与跨模块传输控制器：
 * - 光谱矩阵文件/剪贴板/工作簿读取与 WITec 多文件合并
 * - 机台配置 JSON 导入导出、单峰拟合复制、送至单通道分析
 * - 多峰偏振 Excel/CSV、处理后完整光谱矩阵 Excel/CSV 与高清拼图 PNG 导出
 */
class RamanIoController {
  constructor(studio) {
    this.studio = studio;
  }

  async loadFiles(fileList, isRef = false, { switchWorkspace = false, isCurrent = () => true } = {}) {
    const s = this.studio;
    const files = Array.from(fileList || []);
    if (files.length === 0) return false;
    const importKey = isRef ? 'referenceImportId' : 'primaryImportId';
    const requestId = ++s[importKey];
    const canApply = () => requestId === s[importKey] && isCurrent();
    const name = files[0].name;
    s.showToast(files.length === 1 ? `正在读取 ${name}…` : `正在读取 ${files.length} 个光谱文件…`);
    try {
      if (files.length > 1 && files.some(file => /\.xlsx$/i.test(file.name))) {
        throw new Error('Excel 请逐个导入。WITec 多文件合并支持 TXT、CSV、TSV 和 DAT。');
      }
      if (/\.xlsx$/i.test(name)) {
        const book = await XlsxReader.parseXlsxBuffer(await files[0].arrayBuffer());
        if (!canApply()) return false;
        if (isRef) {
          s.applyRefMatrix(this.readWorkbookMatrix(book, name).matrix);
        } else {
          this.applyWorkbook(book, name);
        }
      } else {
        const items = await Promise.all(files.map(async file => ({
          name: file.name,
          text: (await XlsxReader.readTextFile(file)).text
        })));
        if (!canApply()) return false;
        let matrix;
        if (items.length === 1) {
          const { rows, meta } = XlsxReader.parseDelimitedTextWithMeta(items[0].text);
          matrix = XlsxReader.buildSpectralMatrix(rows, name, meta);
        } else {
          matrix = XlsxReader.mergeTextFiles(items, isRef ? 'WITec_Ref_Merged' : 'WITec_Merged');
        }
        if (isRef) {
          s.applyRefMatrix(matrix);
        } else {
          s.applyMatrix(matrix);
        }
      }
      if (switchWorkspace) s.setWorkspaceMode('raman');
      const action = isRef ? '已叠加对照构型' : '已导入';
      s.showToast(files.length === 1 ? `${action}：${name}` : `${action}：${files.length} 个 WITec 文件（${(isRef ? s.refRawMatrix : s.rawMatrix).spectrumCount} 条光谱）`);
      return true;
    } catch (err) {
      if (canApply()) {
        s.showToast(`${isRef ? '对照谱' : '光谱'}导入失败：${err.message || err}`, true);
      }
      return false;
    }
  }

  loadPastedText(text, sourceName = '粘贴文本数据') {
    const s = this.studio;
    const { rows, meta } = XlsxReader.parseDelimitedTextWithMeta(text);
    const matrix = XlsxReader.buildSpectralMatrix(rows, sourceName, meta);
    s.applyMatrix({ ...matrix, sourceKind: 'pasted_text' });
    s.showToast(`已导入：${sourceName}`);
  }

  readWorkbookMatrix(book, fileName, selectedSheet) {
    for (const sheetName of selectedSheet ? [selectedSheet] : book.sheetNames) {
      try {
        const matrix = XlsxReader.buildSpectralMatrix(book.sheets[sheetName], `${fileName} [${sheetName}]`);
        return { matrix, sheetName };
      } catch (err) {
        if (selectedSheet) throw err;
      }
    }
    throw new Error('工作簿中没有可读取的光谱数据表。');
  }

  applyWorkbook(book, fileName, selectedSheet) {
    const { matrix, sheetName } = this.readWorkbookMatrix(book, fileName, selectedSheet);
    this.studio.applyMatrix(matrix, { book, fileName, sheetName });
  }

  exportRigProfile() {
    const s = this.studio;
    const polarCfg = s.getPolarConfig();
    const profile = {
      app: 'PolarisView',
      type: 'witec_rig_profile',
      version: window.POLARISVIEW_VERSION,
      exportedAt: new Date().toISOString(),
      settings: {
        spectralMode: s.spectralMode,
        scanPreset: document.getElementById('ramanSelectScanPreset')?.value || 'custom',
        opticalFactor: polarCfg.opticalFactor,
        polarConfig: polarCfg.polarConfig,
        startAngle: polarCfg.startAngle,
        stepAngle: polarCfg.stepAngle,
        angleOffset: polarCfg.angleOffset,
        rotationDir: polarCfg.rotationDir,
        shiftOffset: Number(document.getElementById('ramanInputShiftOffset')?.value) || 0,
        siTempPreset: document.getElementById('ramanSelectSiTemp')?.value || '1.65',
        siTarget: Number(document.getElementById('ramanInputSiTarget')?.value) || 524.84,
        despike: Boolean(document.getElementById('ramanChkDespike')?.checked),
        baselineMethod: document.getElementById('ramanSelectBaseline')?.value || 'none',
        baselineClamp: Boolean(document.getElementById('ramanChkBaselineClamp')?.checked),
        stokesOnly: Boolean(document.getElementById('ramanChkStokesOnly')?.checked),
        rayleighEnabled: Boolean(document.getElementById('ramanChkRayleigh')?.checked),
        rayleighMin: Number(document.getElementById('ramanInputRayleighMin')?.value) || -50,
        rayleighMax: Number(document.getElementById('ramanInputRayleighMax')?.value) || 50
      },
      windows: s.windows.map(({ name, customNamed, center, halfWidth, method, enabled, color }) => ({
        name, customNamed: Boolean(customNamed), center, halfWidth, method, enabled, color
      }))
    };
    const blob = new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `polarisview_witec_profile_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    s.showToast('已导出 WITec 机台配置 JSON');
  }

  async importRigProfile(file) {
    const s = this.studio;
    try {
      const text = await file.text();
      const profile = JSON.parse(text);
      const cfg = profile.settings || {};
      const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.value = String(v); };
      const setChk = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.checked = Boolean(v); };
      if (cfg.spectralMode) {
        s.spectralMode = RamanEngine.getSpectralMode(cfg.spectralMode).id;
        s.applySpectralModeUI();
      }
      setVal('ramanSelectScanPreset', cfg.scanPreset);
      setVal('ramanSelectOpticalFactor', cfg.opticalFactor);
      setVal('ramanSelectPolarConfig', cfg.polarConfig);
      setVal('ramanInputStartAngle', cfg.startAngle);
      setVal('ramanInputStepAngle', cfg.stepAngle);
      setVal('ramanInputAngleOffset', cfg.angleOffset);
      setVal('ramanSelectRotationDir', cfg.rotationDir);
      setVal('ramanInputShiftOffset', cfg.shiftOffset);
      s.lastShiftOffset = Number(cfg.shiftOffset) || 0;
      setChk('ramanChkDespike', cfg.despike);
      setVal('ramanSelectBaseline', cfg.baselineMethod);
      setChk('ramanChkBaselineClamp', cfg.baselineClamp);
      setChk('ramanChkStokesOnly', cfg.stokesOnly);
      setChk('ramanChkRayleigh', cfg.rayleighEnabled);
      setVal('ramanInputRayleighMin', cfg.rayleighMin);
      setVal('ramanInputRayleighMax', cfg.rayleighMax);
      if (Array.isArray(profile.windows) && profile.windows.length > 0) {
        localStorage.setItem('polarisview_raman_window_preset', JSON.stringify(profile.windows));
        if (s.rawMatrix) {
          s.windows = [];
          s.nextWinId = 1;
          for (const item of profile.windows) {
            s.addWindow(item.center, item.halfWidth || 5, item.customNamed ? item.name : null, item.method || 'area_local_bg', item.enabled !== false, item.color || null);
          }
        }
      }
      s.updateParamSummaryBadge();
      s.savePreferences();
      if (s.rawMatrix) s.recomputeAndRender();
      s.showToast('已导入 WITec 机台配置');
    } catch (err) {
      alert(`配置导入失败: ${err.message || err}`);
    }
  }

  exportProjectSnapshot() {
    const s = this.studio;
    if (!s.rawMatrix) {
      s.showToast('请先载入光谱矩阵后再保存工程快照。', true);
      return;
    }
    const polarCfg = s.getPolarConfig();
    const snapshot = {
      app: 'PolarisView',
      type: 'polarisview_raman_snapshot',
      schemaVersion: 1,
      version: window.POLARISVIEW_VERSION,
      savedAt: new Date().toISOString(),
      spectralMode: s.spectralMode,
      nativeSpectralMode: s.nativeSpectralMode,
      rawMatrix: {
        fileName: s.rawMatrix.fileName || 'snapshot_matrix',
        isDemo: Boolean(s.rawMatrix.isDemo),
        isSingleSpectrum: Boolean(s.rawMatrix.isSingleSpectrum),
        sourceKind: s.rawMatrix.sourceKind || 'snapshot',
        shiftAxis: Array.from(s.rawMatrix.shiftAxis),
        spectra: s.rawMatrix.spectra.map(col => Array.from(col))
      },
      settings: {
        scanPreset: document.getElementById('ramanSelectScanPreset')?.value || 'custom',
        opticalFactor: polarCfg.opticalFactor,
        polarConfig: polarCfg.polarConfig,
        startAngle: polarCfg.startAngle,
        stepAngle: polarCfg.stepAngle,
        angleOffset: polarCfg.angleOffset,
        rotationDir: polarCfg.rotationDir,
        shiftOffset: Number(document.getElementById('ramanInputShiftOffset')?.value) || 0,
        siTempPreset: document.getElementById('ramanSelectSiTemp')?.value || '1.65',
        siTarget: Number(document.getElementById('ramanInputSiTarget')?.value) || 524.84,
        despike: Boolean(document.getElementById('ramanChkDespike')?.checked),
        baselineMethod: document.getElementById('ramanSelectBaseline')?.value || 'none',
        baselineCustom: Number(document.getElementById('ramanInputBaselineCustom')?.value) || 0,
        baselineClamp: Boolean(document.getElementById('ramanChkBaselineClamp')?.checked),
        showBaselineCompare: Boolean(document.getElementById('ramanChkBaselineCompare')?.checked),
        stokesOnly: Boolean(document.getElementById('ramanChkStokesOnly')?.checked),
        rayleighEnabled: Boolean(document.getElementById('ramanChkRayleigh')?.checked),
        rayleighMin: Number(document.getElementById('ramanInputRayleighMin')?.value) || -50,
        rayleighMax: Number(document.getElementById('ramanInputRayleighMax')?.value) || 50,
        cropMin: document.getElementById('ramanInputCropMin')?.value || '',
        cropMax: document.getElementById('ramanInputCropMax')?.value || ''
      },
      windows: s.windows.map(({ name, customNamed, center, halfWidth, method, enabled, color }) => ({
        name, customNamed: Boolean(customNamed), center, halfWidth, method, enabled, color
      }))
    };
    const blob = new Blob([JSON.stringify(snapshot)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `polarisview_snapshot_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.polaris.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 0);
    s.showToast('已保存离线工程快照 (.polaris.json)');
  }

  async importProjectSnapshot(file) {
    const s = this.studio;
    try {
      const snap = JSON.parse(await file.text());
      if (snap?.type !== 'polarisview_raman_snapshot' || !snap.rawMatrix || !Array.isArray(snap.rawMatrix.shiftAxis) || !Array.isArray(snap.rawMatrix.spectra)) {
        throw new Error('无效的 PolarisView 工程快照文件格式。');
      }
      const shiftAxis = Float64Array.from(snap.rawMatrix.shiftAxis);
      const spectra = snap.rawMatrix.spectra.map(col => Float64Array.from(col));
      const matrix = {
        fileName: snap.rawMatrix.fileName || file.name,
        isDemo: Boolean(snap.rawMatrix.isDemo),
        isSingleSpectrum: Boolean(snap.rawMatrix.isSingleSpectrum || spectra.length === 1),
        sourceKind: snap.rawMatrix.sourceKind || 'snapshot',
        shiftAxis,
        spectra,
        rowCount: shiftAxis.length,
        spectrumCount: spectra.length,
        shiftMin: shiftAxis[0],
        shiftMax: shiftAxis[shiftAxis.length - 1]
      };
      s.applyMatrix(matrix);
      const cfg = snap.settings || {};
      const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined && v !== null) el.value = String(v); };
      const setChk = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.checked = Boolean(v); };
      if (snap.spectralMode && snap.spectralMode !== s.spectralMode) {
        s.spectralMode = RamanEngine.getSpectralMode(snap.spectralMode).id;
        s.applySpectralModeUI();
      }
      setVal('ramanSelectScanPreset', cfg.scanPreset);
      setVal('ramanSelectOpticalFactor', cfg.opticalFactor);
      setVal('ramanSelectPolarConfig', cfg.polarConfig);
      setVal('ramanInputStartAngle', cfg.startAngle);
      setVal('ramanInputStepAngle', cfg.stepAngle);
      setVal('ramanInputAngleOffset', cfg.angleOffset);
      s.syncAngleOffsetControls(Number(cfg.angleOffset) || 0);
      setVal('ramanSelectRotationDir', cfg.rotationDir);
      setVal('ramanInputShiftOffset', cfg.shiftOffset);
      s.lastShiftOffset = Number(cfg.shiftOffset) || 0;
      setVal('ramanSelectSiTemp', cfg.siTempPreset);
      setVal('ramanInputSiTarget', cfg.siTarget);
      setChk('ramanChkDespike', cfg.despike);
      setVal('ramanSelectBaseline', cfg.baselineMethod);
      setVal('ramanInputBaselineCustom', cfg.baselineCustom);
      setChk('ramanChkBaselineClamp', cfg.baselineClamp);
      setChk('ramanChkBaselineCompare', cfg.showBaselineCompare);
      setChk('ramanChkStokesOnly', cfg.stokesOnly);
      setChk('ramanChkRayleigh', cfg.rayleighEnabled);
      setVal('ramanInputRayleighMin', cfg.rayleighMin);
      setVal('ramanInputRayleighMax', cfg.rayleighMax);
      if (Array.isArray(snap.windows) && snap.windows.length > 0) {
        s.windows = [];
        s.nextWinId = 1;
        for (const item of snap.windows) {
          s.addWindow(item.center, item.halfWidth || 5, item.customNamed ? item.name : null, item.method || 'area_local_bg', item.enabled !== false, item.color || null);
        }
      }
      s.updateParamSummaryBadge();
      s.recomputeAndRender();
      if (cfg.cropMin !== '' && cfg.cropMax !== '' && Number.isFinite(Number(cfg.cropMin)) && Number.isFinite(Number(cfg.cropMax))) {
        s.applyCropRangeToZoom(Number(cfg.cropMin), Number(cfg.cropMax));
      }
      s.showToast(`已还原工程快照：${matrix.fileName}`);
    } catch (err) {
      s.showToast(`工程快照读取失败：${err.message || err}`, true);
    }
  }

  async copyFitData(winId) {
    const s = this.studio;
    const item = s.extractedList?.find(e => e.win.id === winId);
    if (!item) return;
    const { win, result } = item;
    const pts = result.activePoints || result.meanCycle || [];
    const lines = [`Angle_deg\t${result.activeGroupLabel || 'Intensity'}\tFitted_Intensity`];
    const coeffs = result.fit?.params?.coeffs || null;
    const formatRow = (ang, yNorm) => {
      const fitVal = coeffs ? RamanEngine.evalHarmonicFit(coeffs, ang).toFixed(4) : '';
      return `${ang.toFixed(1)}\t${yNorm.toFixed(4)}\t${fitVal}`;
    };
    for (const pt of pts) {
      lines.push(formatRow(pt.angle, pt.yNorm));
    }
    if (pts.length > 1 && Math.abs(pts[0].angle) < 1e-3 && pts[pts.length - 1].angle < 359.999) {
      lines.push(formatRow(360, result.closingYNorm ?? pts[0].yNorm));
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      s.showToast(`已复制 ${win.name} 拟合数据 (可直接粘贴到 Origin/Excel)`);
    } catch (_) {
      s.showToast('剪贴板写入受限，请使用导出 CSV');
    }
  }

  sendToSingleChannel(winId, targetView = 'polar') {
    const s = this.studio;
    const item = s.extractedList?.find(e => e.win.id === winId);
    if (!item || !s.rawMatrix || s.rawMatrix.isSingleSpectrum) {
      s.showToast('需要多角度光谱矩阵和可提取的峰位窗口。', true);
      return;
    }
    const { fileName: matrixName, sourceFiles, isDemo, sourceKind, mergeMethod, interpolatedFiles } = s.rawMatrix;
    const fileName = s.workbook?.fileName || matrixName;
    const { startAngle, stepAngle, opticalFactor, angleOffset, rotationDir, polarConfig } = s.getPolarConfig();
    const { xLow, xHigh, pointCount } = item.result.window;
    const { name, center, method } = item.win;
    const { unit } = s.getAxisSpec();
    const integrated = method !== 'peak_local_bg' && pointCount > 1;
    return window.workspaceRouter?.transfer('single', {
      type: 'series',
      label: `${isDemo ? '模拟 · ' : ''}${matrixName} · ${name}`,
      targetView,
      rows: item.result.rawSeries.map(({ opticalAngle, y }) => [opticalAngle, y]),
      provenance: {
        sourceType: 'raman_matrix',
        origin: 'raman',
        dataKind: isDemo ? 'simulation' : 'derived',
        fileName,
        angleBasis: 'optical',
        angleUnit: 'deg',
        intensityUnit: integrated ? `a.u.·${unit}` : 'a.u.',
        processing: {
          sourceKind: isDemo ? 'demo' : sourceKind || 'file',
          sourceFiles: sourceFiles || (isDemo || sourceKind === 'pasted_text' ? [] : [fileName]),
          sheetName: s.workbook?.sheetName ?? null,
          mergeMethod: mergeMethod || null,
          interpolatedFiles: interpolatedFiles || [],
          peak: { name, center, xLow, xHigh, unit, method, pointCount },
          angle: { startAngle, stepAngle, opticalFactor, angleOffset, rotationDir, polarConfig },
          spectralAxis: {
            importedMode: s.nativeSpectralMode,
            analysisMode: s.spectralMode,
            offset: Number(document.getElementById('ramanInputShiftOffset')?.value) || 0
          },
          stokesOnly: s.getAxisSpec().kind === 'raman' && Boolean(document.getElementById('ramanChkStokesOnly')?.checked),
          matrixBaseline: s.lastBaselineInfo ? { ...s.lastBaselineInfo } : { method: 'none', applied: false },
          siCalibration: s.calibration?.getSiCalibSummary?.() || s.lastSiCalibInfo || null,
          cropRange: s.currentZoomBounds?.isCropped ? { start: s.currentZoomBounds.start, end: s.currentZoomBounds.end, unit } : null,
          despike: {
            enabled: Boolean(document.getElementById('ramanChkDespike')?.checked),
            rayleighExclusion: s.getRayleighConfig(),
            ...s.lastDespikeInfo
          }
        }
      }
    });
  }

  async exportMontagePng() {
    const s = this.studio;
    if (!s.previewCharts || s.previewCharts.length === 0) return;
    const enabled = (s.extractedList || []).filter(e => e.win.enabled);
    const { foreground, grid, surface } = s.getChartPalette();
    const urls = s.previewCharts.map(c => c.getDataURL({ type: 'png', pixelRatio: 3, backgroundColor: surface }));
    const imgs = await Promise.all(urls.map(src => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    })));
    if (imgs.length === 0) return;

    const cols = imgs.length === 1 ? 1 : (imgs.length <= 4 ? 2 : 3);
    const rows = Math.ceil(imgs.length / cols);
    const cellW = Math.max(...imgs.map(i => i.width));
    const cellH = Math.max(...imgs.map(i => i.height));
    const headerH = 64;
    const pad = 24;

    const canvas = document.createElement('canvas');
    canvas.width = cols * cellW + (cols + 1) * pad;
    canvas.height = rows * (cellH + headerH) + (rows + 1) * pad;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = surface;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    imgs.forEach((img, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const x = pad + c * (cellW + pad);
      const y = pad + r * (cellH + headerH + pad);

      ctx.strokeStyle = grid;
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, cellW, cellH + headerH);

      const meta = s.viewMode === 'grid' && enabled[idx]
        ? `${enabled[idx].win.name}  |  θmax: ${enabled[idx].result.stats.thetaMax !== null ? enabled[idx].result.stats.thetaMax.toFixed(1) + '°' : '--'}  |  R²: ${enabled[idx].result.stats.rSquaredPercent !== null ? enabled[idx].result.stats.rSquaredPercent.toFixed(1) + '%' : '--'}`
        : `${s.matrix?.fileName || 'Raman Polarized Preview'} (#${idx + 1})`;

      ctx.fillStyle = foreground;
      ctx.font = 'bold 26px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillText(meta, x + 20, y + 42);
      ctx.drawImage(img, x + (cellW - img.width) / 2, y + headerH);
    });

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${s.getAxisSpec().kind}_multipeak_montage_${Date.now()}.png`;
    a.click();
    s.showToast(`已导出 ${imgs.length} 联高清拼图 PNG`);
  }

  buildCommonExportPayload() {
    const s = this.studio;
    return {
      matrix: s.matrix,
      polarCfg: s.getPolarConfig(),
      rayleighCfg: s.getRayleighConfig(),
      stokesOnly: s.getAxisSpec().kind === 'raman' && Boolean(document.getElementById('ramanChkStokesOnly')?.checked),
      despikeEnabled: Boolean(document.getElementById('ramanChkDespike')?.checked),
      despikeInfo: s.lastDespikeInfo,
      shiftOffset: Number(document.getElementById('ramanInputShiftOffset')?.value) || 0,
      siCalibInfo: s.calibration?.getSiCalibSummary?.() || s.lastSiCalibInfo || {
        tempPreset: document.getElementById('ramanSelectSiTemp')?.value || '1.65',
        targetSi: Number(document.getElementById('ramanInputSiTarget')?.value) || 524.84
      },
      baselineInfo: s.lastBaselineInfo,
      spectralMode: s.spectralMode
    };
  }

  exportMultiExcel() {
    const s = this.studio;
    if (!s.matrix || !s.extractedList || s.extractedList.length === 0) return;
    if (typeof XlsxExporter === 'undefined' || !XlsxExporter.exportRamanMultiPeak) {
      alert('Excel 导出模块未加载');
      return;
    }
    const ok = XlsxExporter.exportRamanMultiPeak({
      ...this.buildCommonExportPayload(),
      refMatrix: s.refMatrix,
      extractedList: s.extractedList
    });
    if (ok) {
      s.showToast('已导出多峰偏振分析 Excel (.xlsx)');
    } else {
      alert('请至少启用一个峰位窗口后再导出 Excel');
    }
  }

  getCroppedMatrixForExport() {
    const s = this.studio;
    if (!s.matrix) return { matrix: null, cropRange: null };
    const { shiftAxis, spectra } = s.matrix;
    const rayCfg = s.getRayleighConfig ? s.getRayleighConfig() : { enabled: false };
    const bounds = s.currentZoomBounds;
    const rawMinStr = document.getElementById('ramanInputCropMin')?.value?.trim() || '';
    const rawMaxStr = document.getElementById('ramanInputCropMax')?.value?.trim() || '';
    const inputMin = rawMinStr !== '' ? Number(rawMinStr) : NaN;
    const inputMax = rawMaxStr !== '' ? Number(rawMaxStr) : NaN;
    const lo = Number.isFinite(inputMin) ? inputMin : (Number.isFinite(bounds?.start) ? bounds.start : -Infinity);
    const hi = Number.isFinite(inputMax) ? inputMax : (Number.isFinite(bounds?.end) ? bounds.end : Infinity);
    const minBound = Math.min(lo, hi);
    const maxBound = Math.max(lo, hi);

    const keepIdx = [];
    for (let i = 0; i < shiftAxis.length; i++) {
      const x = shiftAxis[i];
      if (rayCfg.enabled && x >= rayCfg.min && x <= rayCfg.max) continue;
      if (x >= minBound - 1e-6 && x <= maxBound + 1e-6) {
        keepIdx.push(i);
      }
    }
    if (keepIdx.length < 2 || keepIdx.length === shiftAxis.length) {
      return { matrix: s.matrix, cropRange: null };
    }
    const prec = s.getAxisSpec ? s.getAxisSpec().decimals : 2;
    const nextAxis = Float64Array.from(keepIdx.map(i => shiftAxis[i]));
    const nextSpectra = spectra.map(col => Float64Array.from(keepIdx.map(i => col[i])));
    const nextBaseMean = s.matrix.baselineMean ? Float64Array.from(keepIdx.map(i => s.matrix.baselineMean[i])) : null;
    return {
      matrix: {
        ...s.matrix,
        shiftAxis: nextAxis,
        spectra: nextSpectra,
        rowCount: nextAxis.length,
        shiftMin: nextAxis[0],
        shiftMax: nextAxis[nextAxis.length - 1],
        baselineMean: nextBaseMean
      },
      cropRange: {
        start: Number(nextAxis[0].toFixed(prec)),
        end: Number(nextAxis[nextAxis.length - 1].toFixed(prec))
      }
    };
  }

  exportProcessedMatrixXlsx() {
    const s = this.studio;
    if (!s.matrix) return;
    if (typeof XlsxExporter === 'undefined' || !XlsxExporter.exportProcessedSpectrumMatrix) {
      alert('Excel 导出模块未加载');
      return;
    }
    const { matrix, cropRange } = this.getCroppedMatrixForExport();
    const ok = XlsxExporter.exportProcessedSpectrumMatrix({
      ...this.buildCommonExportPayload(),
      matrix,
      cropRange
    });
    if (ok) {
      s.showToast(cropRange ? `已导出裁剪区间 (${cropRange.start}~${cropRange.end}) 预处理光谱 Excel` : '已导出处理后完整光谱矩阵 Excel (.xlsx)');
    }
  }

  exportProcessedMatrixCsv() {
    const s = this.studio;
    if (!s.matrix) return;
    const spec = s.getAxisSpec();
    const { matrix, cropRange } = this.getCroppedMatrixForExport();
    const polarCfg = s.getPolarConfig();
    const rotDir = polarCfg.rotationDir === -1 ? -1 : 1;
    const axisLabel = s.spectralMode === 'pl_nm' ? 'Wavelength_nm' : (s.spectralMode === 'pl_ev' ? 'Photon_Energy_eV' : 'Raman_Shift_cm-1');
    const headers = [axisLabel];
    const angleRow = ['Angle_deg'];
    for (let i = 0; i < matrix.spectra.length; i++) {
      const optDeg = rotDir * (polarCfg.startAngle + i * polarCfg.stepAngle) * polarCfg.opticalFactor + (polarCfg.angleOffset || 0);
      headers.push(`Spec_${i + 1}_${Number(optDeg.toFixed(1))}deg`);
      angleRow.push(String(Number(optDeg.toFixed(2))));
    }
    const lines = [headers.join(','), angleRow.join(',')];
    const prec = s.spectralMode === 'pl_ev' ? 4 : 2;
    for (let r = 0; r < matrix.shiftAxis.length; r++) {
      const row = [matrix.shiftAxis[r].toFixed(prec)];
      for (let c = 0; c < matrix.spectra.length; c++) {
        row.push(matrix.spectra[c][r].toFixed(4));
      }
      lines.push(row.join(','));
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${spec.kind}_processed_matrix_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    s.showToast(cropRange ? `已导出裁剪区间 (${cropRange.start}~${cropRange.end}) 预处理矩阵 CSV` : '已导出处理后完整光谱矩阵 CSV');
  }

  exportMultiCsv() {
    const s = this.studio;
    if (!s.extractedList || s.extractedList.length === 0) return;
    const enabled = s.extractedList.filter(e => e.win.enabled);
    if (enabled.length === 0) return;

    const headers = ['Index', 'Mech_Angle_deg', 'Optical_Angle_deg', ...enabled.map(e => `"${e.win.name.replace(/"/g, '""')}"`)];
    const rowCount = enabled[0].result.rawSeries.length;
    const lines = [headers.join(',')];

    for (let i = 0; i < rowCount; i++) {
      const base = enabled[0].result.rawSeries[i];
      const vals = enabled.map(e => e.result.rawSeries[i].y.toFixed(4));
      lines.push([base.index, base.mechAngle, base.opticalAngle, ...vals].join(','));
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${s.getAxisSpec().kind}_multipeak_polar_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
}

if (typeof window !== 'undefined') {
  window.RamanIoController = RamanIoController;
}
