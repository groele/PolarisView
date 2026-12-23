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
    this.jobs?.get(isRef)?.();
    const requestId = ++s[importKey];
    const pendingKey = isRef ? 'pendingReference' : 'pendingPrimary';
    this[pendingKey] = requestId;
    const canApply = () => requestId === s[importKey] && isCurrent();
    const name = files[0].name;
    s.showToast(files.length === 1 ? `正在读取 ${name}…` : `正在读取 ${files.length} 个光谱文件…`);
    try {
      XlsxReader.validateFileList(files);
      if (files.length > 1 && files.some(file => /\.xlsx$/i.test(file.name))) {
        throw new Error('Excel 请逐个导入。WITec 多文件合并支持 TXT、CSV、TSV 和 DAT。');
      }
      if (/\.xlsx$/i.test(name)) {
        const file = files[0];
        const buffer = await file.arrayBuffer();
        const [book, source] = await Promise.all([XlsxReader.parseXlsxBuffer(buffer), this.describeSource(file, buffer, 'XLSX')]);
        if (!canApply()) return false;
        if (isRef) {
          const { matrix, sheetName } = this.readWorkbookMatrix(book, name);
          s.applyRefMatrix({ ...matrix, provenance: { sources: [source], sheetName, workbook: book.sheetDiagnostics?.[sheetName] || null } });
        } else {
          this.applyWorkbook(book, name, undefined, source);
        }
      } else {
        const items = await Promise.all(files.map(async file => {
          const buffer = await file.arrayBuffer();
          const { text, encoding } = await XlsxReader.readTextFile(file, buffer);
          return { name: file.name, text, source: await this.describeSource(file, buffer, encoding) };
        }));
        if (!canApply()) return false;
        if (new Set(items.map(item => item.name)).size !== items.length)
          throw new Error('所选文件存在重名，无法追溯合并顺序。');
        const matrix = await this.parseText(items,isRef);
        if (!canApply()) return false;
        if (items.length > 1) {
          if (matrix.interpolatedFiles?.length && !window.confirm(
            '横轴网格不一致。将把 ' + matrix.interpolatedFiles.join('、') + ' 线性插值到 ' +
            matrix.interpolationGridSource + ' 的网格。继续导入？'
          )) {
            s.showToast('已取消网格重采样。');
            return false;
          }
        }
        matrix.provenance = { sources: items.map(item => item.source) };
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
    } finally {
      if (this[pendingKey] === requestId) this[pendingKey] = null;
    }
  }

  parseText(items, isRef) {
    this.jobs ??= new Map();
    const button = document.getElementById('pvCancel');
    return new Promise((resolve,reject)=>{
      const worker = new Worker('js/raman/parse-worker.js');
      const finish = (error,matrix) => {
        worker.terminate();
        this.jobs.delete(isRef);
        button.hidden = !this.jobs.size;
        if (error) reject(new Error(error));
        else resolve(matrix);
      };
      this.jobs.set(isRef,()=>finish('已取消读取'));
      button.hidden = false;
      button.onclick = ()=>{ for(const cancel of this.jobs.values()) cancel(); };
      worker.onmessage = ({data})=>finish(data.error,data.matrix);
      worker.onerror = e=>finish(e.message || '光谱解析线程启动失败');
      try { worker.postMessage({items,label:isRef?'WITec_Ref_Merged':'WITec_Merged'}); }
      catch(error){finish(error.message);}
    });
  }

  get loading() {
    return this.pendingPrimary === this.studio.primaryImportId ||
      this.pendingReference === this.studio.referenceImportId;
  }

  async describeSource(file, buffer, encoding) {
    return {
      fileName: file.name,
      sizeBytes: file.size,
      lastModified: file.lastModified ? new Date(file.lastModified).toISOString() : '',
      encoding,
      sha256: await window.ProjectArchive.sha256(buffer),
      hashBasis: 'original_file_bytes'
    };
  }

  loadPastedText(text, sourceName = '粘贴文本数据', source = null) {
    const s = this.studio;
    const { rows, meta } = XlsxReader.parseDelimitedTextWithMeta(text);
    const matrix = XlsxReader.buildSpectralMatrix(rows, sourceName, meta);
    matrix.sourceKind = source ? 'file' : 'pasted_text';
    matrix.provenance = { sources: [source || { fileName: sourceName, encoding: 'UTF-8', hashBasis: 'pasted_text_utf8' }] };
    if (!source) {
      matrix.fingerprintPromise = window.ProjectArchive.sha256(text).then(hash => {
        matrix.provenance.sources[0].sha256 = hash;
      }).catch(() => { matrix.provenance.sources[0].sha256 = 'unavailable'; });
    }
    s.applyMatrix(matrix);
    s.showToast(`已导入：${sourceName}`);
  }

  readWorkbookMatrix(book, fileName, selectedSheet) {
    if (!selectedSheet) {
      for (const preferred of ['Processed_Spectrum_Matrix', 'Processed_Data', 'Aligned', 'Group_1', 'Groups_Mean_Matrix', 'Filtered_Data']) {
        if (book.sheetNames.includes(preferred)) {
          selectedSheet = preferred;
          break;
        }
      }
    }
    const metaSheets = ['Overview', 'Acquisition_Metadata', 'Processing_Notes', 'Processing_Params'];
    const isSimulated = metaSheets.some(name =>
      book.sheets[name]?.some(row =>
        (['Data_Type', 'Source', 'Source_data_kind'].includes(row[0]) && /仿真|模拟|示例|simulation/i.test(String(row[1] || ''))) ||
        (String(row[0] || '').startsWith('Provenance_JSON') && /"isDemo"\s*:\s*true|"dataKind"\s*:\s*"simulation"/.test(String(row[1] || '')))
      )
    );
    const skipSheets = new Set([
      ...metaSheets, 'Analysis_Recipe', 'Fit_Summary', 'Polar_Mean_And_Fit', 'Raw_Angle_Series',
      'Mean_Summary', 'Mean_Spectrum', 'Baseline_Curves', 'Outlier_Summary', 'Statistics',
      'Quality_Report', 'Filter_Diagnostics', 'Modified_Points', 'Processing_Log', 'Integration', 'Alignment'
    ]);
    const candidates = selectedSheet
      ? [selectedSheet]
      : [...book.sheetNames.filter(n => !skipSheets.has(n)), ...book.sheetNames.filter(n => skipSheets.has(n))];
    for (const sheetName of candidates) {
      try {
        const matrix = XlsxReader.buildSpectralMatrix(book.sheets[sheetName], `${fileName} [${sheetName}]`);
        if (isSimulated) matrix.isDemo = true;
        return { matrix, sheetName };
      } catch (err) {
        if (selectedSheet) throw err;
      }
    }
    throw new Error('工作簿中没有可读取的光谱数据表。');
  }

  applyWorkbook(book, fileName, selectedSheet, source = null) {
    const { matrix, sheetName } = this.readWorkbookMatrix(book, fileName, selectedSheet);
    matrix.provenance = { sources: source ? [source] : [], sheetName, workbook: book.sheetDiagnostics?.[sheetName] || null };
    this.studio.applyMatrix(matrix, { book, fileName, sheetName, source });
  }

  exportRigProfile() {
    const s = this.studio;
    const polarCfg = s.getPolarConfig();
    const profile = {
      app: 'PolarisView',
      type: 'witec_rig_profile', schemaVersion: 10,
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
        baselineCustom: Number(document.getElementById('ramanInputBaselineCustom')?.value) || 0,
        baselineClamp: Boolean(document.getElementById('ramanChkBaselineClamp')?.checked),
        stokesOnly: Boolean(document.getElementById('ramanChkStokesOnly')?.checked),
        rayleighEnabled: Boolean(document.getElementById('ramanChkRayleigh')?.checked),
        rayleighMin: Number(document.getElementById('ramanInputRayleighMin')?.value ?? -50),
        rayleighMax: Number(document.getElementById('ramanInputRayleighMax')?.value ?? 50)
      },
      windows: s.windows.map(({ name, customNamed, center, halfWidth, method, enabled, color }) => ({
        name, customNamed: Boolean(customNamed), center, halfWidth, method, enabled, color
      }))
    };
    const blob = new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = ExportNames.file(ExportNames.matrixSource(s.rawMatrix), 'witec_profile', 'json');
    a.click();
    URL.revokeObjectURL(a.href);
    s.showToast('已导出 WITec 机台配置 JSON');
  }

  async importRigProfile(file) {
    const s = this.studio;
    try {
      const profile = await window.ProjectArchive.readArchive(file);
      if (profile?.app !== 'PolarisView' || profile.type !== 'witec_rig_profile' || profile.schemaVersion !== 10 || !profile.settings) {
        throw new Error('请选择 PolarisView 导出的 WITec 机台配置。');
      }
      window.ProjectArchive.validateSettings(profile.settings);
      if (profile.windows !== undefined) window.ProjectArchive.validateWindows(profile.windows);
      const cfg = profile.settings || {};
      if (cfg.spectralMode && !Object.hasOwn(RamanEngine.SPECTRAL_MODES, cfg.spectralMode)) {
        throw new Error('配置中的横轴单位无效。');
      }
      if (s.rawMatrix && cfg.spectralMode && cfg.spectralMode !== s.spectralMode) {
        throw new Error('机台配置的横轴单位与当前数据不一致。');
      }
      window.ProjectArchive.validateControls(cfg, {
        scanPreset: 'ramanSelectScanPreset', opticalFactor: 'ramanSelectOpticalFactor', polarConfig: 'ramanSelectPolarConfig',
        rotationDir: 'ramanSelectRotationDir', siTempPreset: 'ramanSelectSiTemp', baselineMethod: 'ramanSelectBaseline'
      });
      if (!s.rawMatrix && profile.windows?.length) {
        if (!cfg.spectralMode) throw new Error('配置峰位缺少横轴单位，无法存为默认预设。');
        localStorage.setItem('pv10.raman.windows', JSON.stringify({
          spectralMode: cfg.spectralMode, windows: profile.windows
        }));
      }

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
      if (cfg.shiftOffset !== undefined) {
        s.lastShiftOffset = Number(cfg.shiftOffset);
        s.lastSiCalibInfo = null;
        s.calibration.lastSiCalibInfo = null;
      }
      setVal('ramanSelectSiTemp', cfg.siTempPreset);
      setVal('ramanInputSiTarget', cfg.siTarget);
      setVal('ramanInputBaselineCustom', cfg.baselineCustom);
      setChk('ramanChkDespike', cfg.despike);
      setVal('ramanSelectBaseline', cfg.baselineMethod);
      setChk('ramanChkBaselineClamp', cfg.baselineClamp);
      setChk('ramanChkStokesOnly', cfg.stokesOnly);
      setChk('ramanChkRayleigh', cfg.rayleighEnabled);
      setVal('ramanInputRayleighMin', cfg.rayleighMin);
      setVal('ramanInputRayleighMax', cfg.rayleighMax);
      if (Array.isArray(profile.windows) && profile.windows.length > 0) {
        if (s.rawMatrix) {
          s.winMgr.replaceWindows(profile.windows);
        }
      }
      s.updateParamSummaryBadge();
      s.savePreferences();
      if (s.rawMatrix) s.recomputeAndRender();
      s.showToast('已导入 WITec 机台配置');
    } catch (err) {
      s.showToast('配置导入失败：' + (err.message || err), true);
    }
  }

  buildSnapshotPayload() {
    const s = this.studio;
    if (!s.rawMatrix) return null;
    const polarCfg = s.getPolarConfig();
    const serializeMatrix = (m) => m ? ({
      fileName: m.fileName || 'snapshot_matrix',
      isDemo: Boolean(m.isDemo),
      isSingleSpectrum: Boolean(m.isSingleSpectrum),
      sourceKind: m.sourceKind || 'snapshot',
      xAxisHeader: m.xAxisHeader || '',
      axisUnitOverride: m.axisUnitOverride || null,
      ...(m.plShiftConversion ? { plShiftConversion: { ...m.plShiftConversion } } : {}),
      provenance: m.provenance ? structuredClone(m.provenance) : null,
      importDiagnostics: m.importDiagnostics || null,
      mergeMethod: m.mergeMethod || null,
      sourceFiles: m.sourceFiles || null,
      interpolatedFiles: m.interpolatedFiles || null,
      interpolationGridSource: m.interpolationGridSource || null,
      columnLabels: Array.isArray(m.columnLabels) ? [...m.columnLabels] : null,
      witecMeta: m.witecMeta ? { ...m.witecMeta } : null,
      shiftAxis: Array.from(m.shiftAxis),
      spectra: m.spectra.map(col => Array.from(col))
    }) : null;
    const activeIdx = s.windows.findIndex(w => w.id === s.activeWindowId);
    return {
      app: 'PolarisView',
      type: 'polarisview_raman_snapshot',
      schemaVersion: PolarisFormats.revisions.polarisview_raman_snapshot,
      version: window.POLARISVIEW_VERSION || '10.1.0',
      savedAt: new Date().toISOString(),
      spectralMode: s.spectralMode,
      nativeSpectralMode: s.nativeSpectralMode,
      ...(s.refRawMatrix ? { refNativeSpectralMode: RamanEngine.detectSpectralMode(s.refRawMatrix) } : {}),
      rawMatrix: serializeMatrix(s.rawMatrix),
      refRawMatrix: serializeMatrix(s.refRawMatrix),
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
        snapPeak: Boolean(document.getElementById('ramanChkSnapPeak')?.checked),
        symPeakLock: Boolean(document.getElementById('ramanChkSymPeakLock')?.checked),
        clickAction: document.getElementById('ramanSelectClickAction')?.value || 'move',
        hwLocked: Boolean(s.hwLocked),
        displayMode: document.getElementById('ramanSelectSpectrumDisplay')?.value || 'mean',
        singleSpecIndex: Number(document.getElementById('ramanRangeSingleSpec')?.value) || 0,
        viewMode: s.viewMode || 'grid',
        plotType: s.plotType || 'polar',
        cycleMode: document.getElementById('ramanSelectCycleMode')?.value || 'overlay',
        showFit: Boolean(document.getElementById('ramanChkShowFit')?.checked),
        showThetaMax: Boolean(document.getElementById('ramanChkShowThetaMax')?.checked),
        normalize: Boolean(document.getElementById('ramanChkNormalize')?.checked),
        selectedGroup: document.getElementById('ramanSelectGroup')?.value || 'mean',
        stokesOnly: Boolean(document.getElementById('ramanChkStokesOnly')?.checked),
        rayleighEnabled: Boolean(document.getElementById('ramanChkRayleigh')?.checked),
        rayleighMin: Number(document.getElementById('ramanInputRayleighMin')?.value ?? -50),
        rayleighMax: Number(document.getElementById('ramanInputRayleighMax')?.value ?? 50),
        cropMin: document.getElementById('ramanInputCropMin')?.value || '',
        cropMax: document.getElementById('ramanInputCropMax')?.value || '',
        lastSiCalibration: s.lastSiCalibInfo ? { ...s.lastSiCalibInfo } : null
      },
      activeWindowIndex: activeIdx >= 0 ? activeIdx : 0,
      windows: s.windows.map(({ name, customNamed, center, halfWidth, method, enabled, color }) => ({
        name, customNamed: Boolean(customNamed), center, halfWidth, method, enabled, color
      }))
    };
  }

  restoreSnapshotPayload(snap, fallbackName = 'snapshot_matrix', scope = 'full') {
    const s = this.studio;
    window.ProjectArchive.validateForRestore(snap, scope, true);
    PolarisFormats.requireSnapshot(snap, true);
    if (snap?.type !== 'polarisview_raman_snapshot') {
      throw new Error('无效的 PolarisView 工程快照文件格式。');
    }
    const hydrateMatrix = (raw, fbName, nativeMode) => {
      if (!raw || !Array.isArray(raw.shiftAxis) || !Array.isArray(raw.spectra)) return null;
      const shiftAxis = Float64Array.from(raw.shiftAxis);
      const spectra = raw.spectra.map(col => Float64Array.from(col));
      return {
        fileName: raw.fileName || fbName,
        isDemo: Boolean(raw.isDemo),
        isSingleSpectrum: spectra.length === 1,
        sourceKind: raw.sourceKind || 'snapshot',
        xAxisHeader: raw.xAxisHeader || '',
        axisUnitOverride: raw.axisUnitOverride || null,
        nativeSpectralMode: nativeMode,
        plShiftConversion: raw.plShiftConversion ? { ...raw.plShiftConversion } : null,
        provenance: raw.provenance ? structuredClone(raw.provenance) : null,
        importDiagnostics: raw.importDiagnostics || null,
        mergeMethod: raw.mergeMethod || null,
        sourceFiles: raw.sourceFiles || null,
        interpolatedFiles: raw.interpolatedFiles || null,
        interpolationGridSource: raw.interpolationGridSource || null,
        columnLabels: Array.isArray(raw.columnLabels) ? [...raw.columnLabels] : undefined,
        witecMeta: raw.witecMeta ? { ...raw.witecMeta } : undefined,
        shiftAxis,
        spectra,
        rowCount: shiftAxis.length,
        spectrumCount: spectra.length,
        shiftMin: shiftAxis[0],
        shiftMax: shiftAxis[shiftAxis.length - 1]
      };
    };

    const cfg = snap.settings || {};
    const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined && v !== null) el.value = String(v); };
    const setChk = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.checked = Boolean(v); };

    if (scope === 'windows_only') {
      if (!s.rawMatrix) throw new Error('请先载入当前光谱数据，再仅导入峰位窗口。');
      if (!Array.isArray(snap.windows) || snap.windows.length === 0) {
        throw new Error('该项目中不包含可导入的峰位窗口。');
      }
      s.winMgr.replaceWindows(snap.windows, snap.activeWindowIndex);
      s.recomputeAndRender();
      return s.rawMatrix.fileName || fallbackName;
    }

    let restoredName = s.rawMatrix?.fileName || fallbackName;
    if (scope === 'full') {
      if (!snap.rawMatrix || !Array.isArray(snap.rawMatrix.shiftAxis) || !Array.isArray(snap.rawMatrix.spectra)) {
        throw new Error('快照缺少原始光谱矩阵，无法执行完整恢复。');
      }
      const matrix = hydrateMatrix(snap.rawMatrix, fallbackName, snap.nativeSpectralMode);
      const refMat = hydrateMatrix(snap.refRawMatrix, 'Reference_Matrix', snap.refNativeSpectralMode);
      if (refMat) s.validateReference(refMat, matrix);
      s.applyMatrix(matrix, null, { displayMode: snap.spectralMode, deferRender: true });
      restoredName = matrix.fileName;
      if (refMat) s.applyRefMatrix(refMat, { render: false });
    } else if (!s.rawMatrix) {
      throw new Error('请先载入当前光谱数据，再套用历史项目的处理参数。');
    }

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
    if (cfg.shiftOffset !== undefined) {
      const nextOffset = Number(cfg.shiftOffset);
      if (scope === 'params_only') {
        const delta = nextOffset - s.lastShiftOffset;
        for (const win of s.windows) {
          win.center += delta;
          s.syncAutoWindowName(win);
        }
      }
      s.lastShiftOffset = nextOffset;
    }
    if (scope === 'full' || cfg.shiftOffset !== undefined) {
      s.lastSiCalibInfo = scope === 'full' && cfg.lastSiCalibration ? { ...cfg.lastSiCalibration } : null;
      s.calibration.lastSiCalibInfo = s.lastSiCalibInfo;
      const status = document.getElementById('ramanSiCalibStatus');
      if (status) status.textContent = s.lastSiCalibInfo
        ? '已恢复 Si 校准记录：' + s.lastSiCalibInfo.calibratedAt
        : (s.lastShiftOffset ? '当前应用横轴偏移：' + s.lastShiftOffset + ' ' + s.getAxisSpec().unit : '');
    }
    setVal('ramanSelectSiTemp', cfg.siTempPreset);
    setVal('ramanInputSiTarget', cfg.siTarget);
    setChk('ramanChkDespike', cfg.despike);
    setVal('ramanSelectBaseline', cfg.baselineMethod);
    setVal('ramanInputBaselineCustom', cfg.baselineCustom);
    setChk('ramanChkBaselineClamp', cfg.baselineClamp);
    setChk('ramanChkBaselineCompare', cfg.showBaselineCompare);
    setChk('ramanChkSnapPeak', cfg.snapPeak);
    setChk('ramanChkSymPeakLock', cfg.symPeakLock);
    if (scope === 'full') {
      setVal('ramanSelectClickAction', cfg.clickAction);
      s.hwLocked = Boolean(cfg.hwLocked);
      setVal('ramanSelectSpectrumDisplay', cfg.displayMode);
      setVal('ramanRangeSingleSpec', cfg.singleSpecIndex);
      const singleCtrl = document.getElementById('ramanSingleAngleCtrl');
      if (singleCtrl) singleCtrl.style.display = cfg.displayMode === 'single' ? 'inline-flex' : 'none';
      if (cfg.displayMode === 'single') {
        const lbl = document.getElementById('ramanLblSingleAngle');
        if (lbl) lbl.textContent = s.formatSingleSpecLabel(cfg.singleSpecIndex);
      }
      if (cfg.viewMode) {
        s.viewMode = cfg.viewMode;
        document.getElementById('ramanPillGrid')?.classList.toggle('active', cfg.viewMode === 'grid');
        document.getElementById('ramanPillOverlay')?.classList.toggle('active', cfg.viewMode === 'overlay');
      }
      if (cfg.plotType) {
        s.plotType = cfg.plotType;
        document.getElementById('ramanPillPolar')?.classList.toggle('active', cfg.plotType === 'polar');
        document.getElementById('ramanPillLine')?.classList.toggle('active', cfg.plotType === 'line');
        document.getElementById('ramanPillBoth')?.classList.toggle('active', cfg.plotType === 'both');
      }
      setVal('ramanSelectCycleMode', cfg.cycleMode);
      setChk('ramanChkShowFit', cfg.showFit);
      setChk('ramanChkShowThetaMax', cfg.showThetaMax);
    }
    setChk('ramanChkNormalize', cfg.normalize);
    setChk('ramanChkStokesOnly', cfg.stokesOnly);
    setChk('ramanChkRayleigh', cfg.rayleighEnabled);
    setVal('ramanInputRayleighMin', cfg.rayleighMin);
    setVal('ramanInputRayleighMax', cfg.rayleighMax);
    if (scope === 'full' && Array.isArray(snap.windows)) {
      s.winMgr.replaceWindows(snap.windows, snap.activeWindowIndex);
    }
    s.updateParamSummaryBadge();
    s.recomputeAndRender();
    if (scope === 'full' && cfg.selectedGroup) {
      const grpSel = document.getElementById('ramanSelectGroup');
      if (grpSel && [...grpSel.options].some(o => o.value === cfg.selectedGroup) && grpSel.value !== cfg.selectedGroup) {
        grpSel.value = cfg.selectedGroup;
        s.recomputeAndRender();
      }
    }
    if (scope === 'full' && cfg.cropMin !== '' && cfg.cropMax !== '' &&
        Number.isFinite(Number(cfg.cropMin)) && Number.isFinite(Number(cfg.cropMax))) {
      setVal('ramanInputCropMin', cfg.cropMin);
      setVal('ramanInputCropMax', cfg.cropMax);
      s.applyCropRangeToZoom(Number(cfg.cropMin), Number(cfg.cropMax));
    }
    return restoredName;
  }

  async copyFitData(winId) {
    const s = this.studio;
    const item = s.extractedList?.find(e => e.win.id === winId);
    if (!item?.result.window.valid) { s.showToast('请先选择有效的峰位窗口。', true); return; }
    const { win, result } = item;
    const pts = result.activePoints || result.meanCycle || [];
    const lines = [`Angle_deg\t${result.activeGroupLabel || 'Intensity'}\tFitted_Intensity`];
    const coeffs = result.fit?.params?.coeffs || null;
    const formatRow = (ang, yNorm) => {
      const fitVal = coeffs ? RamanEngine.evalHarmonicFit(coeffs, ang) : '';
      return `${ang}\t${yNorm}\t${fitVal}`;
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
    if (!item?.result.window.valid || !s.rawMatrix || s.rawMatrix.isSingleSpectrum) {
      s.showToast('需要多角度光谱矩阵和可提取的峰位窗口。', true);
      return;
    }
    const { fileName: matrixName, sourceFiles, isDemo, sourceKind, mergeMethod, interpolatedFiles, provenance } = s.rawMatrix;
    const fileName = ExportNames.matrixSource(s.rawMatrix) || matrixName;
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
          sourceData: provenance || null,
          sourceKind: isDemo ? 'demo' : sourceKind || 'file',
          sourceFiles: sourceFiles || (isDemo || sourceKind === 'pasted_text' ? [] : [fileName]),
          sheetName: s.workbook?.sheetName ?? null,
          mergeMethod: mergeMethod || null,
          interpolatedFiles: interpolatedFiles || [],
          peak: { name, center, xLow, xHigh, unit, method, pointCount,
            firstSample: item.result.window.firstSample, lastSample: item.result.window.lastSample,
            negativePolicy: item.result.window.negativePolicy, negativeAdjustments: item.result.stats.negativeOvershootCount },
          angle: { startAngle, stepAngle, opticalFactor, angleOffset, rotationDir, polarConfig },
          spectralAxis: {
            importedMode: s.nativeSpectralMode,
            plShiftConversion: s.rawMatrix.plShiftConversion || null,
            analysisMode: s.spectralMode,
            offset: Number(document.getElementById('ramanInputShiftOffset')?.value) || 0
          },
          stokesOnly: s.getAxisSpec().kind === 'raman' && Boolean(document.getElementById('ramanChkStokesOnly')?.checked),
          matrixBaseline: s.lastBaselineInfo ? { ...s.lastBaselineInfo } : { method: 'none', applied: false },
          siCalibration: s.lastSiCalibInfo || null,
          cropRange: s.currentZoomBounds?.isCropped ? { start: s.currentZoomBounds.start, end: s.currentZoomBounds.end, unit } : null,
          despike: {
            enabled: Boolean(s.lastDespikeInfo?.applied),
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
    const enabled = (s.extractedList || []).filter(e => e.win.enabled && e.result.window.valid !== false);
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
    a.download = ExportNames.file(ExportNames.matrixSource(s.rawMatrix), 'multipeak_montage', 'png');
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
      despikeEnabled: Boolean(s.lastDespikeInfo?.applied),
      despikeInfo: s.lastDespikeInfo,
      shiftOffset: s.appliedShift ?? s.lastShiftOffset ?? 0,
      siCalibInfo: s.lastSiCalibInfo || null,
      baselineInfo: s.lastBaselineInfo,
      spectralMode: s.spectralMode,
      provenance: this.buildExportProvenance()
    };
  }

  buildExportProvenance() {
    const s = this.studio;
    const describe = matrix => matrix ? {
      fileName: matrix.fileName, isDemo: Boolean(matrix.isDemo), sourceKind: matrix.sourceKind,
      rowCount: matrix.rowCount, spectrumCount: matrix.spectrumCount,
      axisUnitOverride: matrix.axisUnitOverride || null,
      plShiftConversion: matrix.plShiftConversion || null,
      nativeSpectralMode: RamanEngine.detectSpectralMode(matrix), source: matrix.provenance || null,
      importDiagnostics: matrix.importDiagnostics || null, sourceFiles: matrix.sourceFiles || null,
      mergeMethod: matrix.mergeMethod || null, interpolatedFiles: matrix.interpolatedFiles || [],
      interpolationGridSource: matrix.interpolationGridSource || null
    } : null;
    return {
      schema: 'polarisview-raman-export/v1',
      appVersion: window.POLARISVIEW_VERSION,
      exportedAt: new Date().toISOString(),
      spectralMode: s.spectralMode,
      horizontalUnit: s.getAxisSpec().unit,
      main: describe(s.rawMatrix),
      reference: describe(s.refRawMatrix),
      polar: s.getPolarConfig(),
      spectralOffset: s.appliedShift ?? s.lastShiftOffset ?? 0,
      siliconCalibration: s.lastSiCalibInfo || null,
      preprocessing: {
        despike: Boolean(s.lastDespikeInfo?.applied),
        despikeResult: s.lastDespikeInfo,
        baseline: s.lastBaselineInfo,
        spectralMask: s.getRayleighConfig()
      },
      interpretation: {
        angles: s.rawMatrix?.importDiagnostics?.columnOpticalAnglesDeg
          ? 'mapped_from_scan_settings_initialized_from_column_Optical_Angle_deg' : 'mapped_from_scan_settings',
        modulation: 'intensity_modulation_proxy',
        referenceRatio: 'ratio_of_fitted_maxima_requires_matched_acquisition',
        plAxisConversion: 'coordinate_transform_intensity_per_pixel_no_jacobian',
        hcEvNm: RamanEngine.HC_EV_NM
      },
      windows: s.windows.map(({ id, name, center, halfWidth, method, enabled }) => ({ id, name, center, halfWidth, method, enabled })),
      windowResults: s.extractedList?.map(({ win, result }) => ({
        id: win.id, pointCount: result.window.pointCount, valid: result.window.valid ?? true,
        reason: result.window.reason || '', fitFailureReason: result.fitFailureReason || '',
        negativeOvershootCount: result.stats.negativeOvershootCount,
        negativePolicy: result.window.negativePolicy, firstSample: result.window.firstSample, lastSample: result.window.lastSample,
        fitStatus: result.fit ? 'fitted' : 'not_fitted', solver: result.fit?.params.solver ?? null,
        fitGroup: result.activeGroupLabel, normalizationDivisor: result.stats.normFactor,
        excludedTailPoints: result.rawSeries.filter(point => point.cycleIndex === null).length
      }))
    };
  }

  downloadCsv(lines, fileName) {
    const blob = new Blob(['\uFEFF', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.studio.showToast('已发起浏览器下载：' + fileName);
  }

  exportMultiExcel() {
    const s = this.studio;
    if (!s.matrix || !s.extractedList || s.extractedList.length === 0) return;
    if (typeof XlsxExporter === 'undefined' || !XlsxExporter.exportRamanMultiPeak) {
      s.showToast('Excel 导出模块未加载', true);
      return;
    }
    let ok;
    try {
      ok = XlsxExporter.exportRamanMultiPeak({
        ...this.buildCommonExportPayload(),
        refMatrix: s.refMatrix,
        extractedList: s.extractedList
      });
    } catch (error) {
      s.showToast('多峰 Excel 导出失败：' + error.message, true);
      return;
    }
    if (ok) {
      s.showToast('已发起多峰偏振分析 Excel 下载');
    } else {
      s.showToast('请至少启用一个峰位窗口后再导出 Excel', true);
    }
  }

  getCroppedMatrixForExport(crop = true) {
    const s = this.studio;
    if (!s.matrix) throw new Error('没有可导出的光谱矩阵。');
    if (!crop) return { matrix: s.matrix, cropRange: null, exportScope: 'full', maskRemovedRows: 0 };
    const { shiftAxis, spectra } = s.matrix;
    const mask = s.getRayleighConfig();
    const bounds = s.currentZoomBounds;
    const minText = document.getElementById('ramanInputCropMin')?.value.trim();
    const maxText = document.getElementById('ramanInputCropMax')?.value.trim();
    const lo = minText ? Number(minText) : bounds?.start ?? shiftAxis[0];
    const hi = maxText ? Number(maxText) : bounds?.end ?? shiftAxis[shiftAxis.length - 1];
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo >= hi) throw new Error('裁剪上下限无效。');
    if (mask.enabled && !(mask.min < mask.max)) throw new Error('光谱屏蔽区间无效。');

    const keepIdx = [];
    let maskRemovedRows = 0;
    for (let i = 0; i < shiftAxis.length; i++) {
      const x = shiftAxis[i];
      if (x < lo || x > hi) continue;
      if (mask.enabled && x >= mask.min && x <= mask.max) maskRemovedRows++;
      else keepIdx.push(i);
    }
    if (keepIdx.length < 2) throw new Error('裁剪及屏蔽后少于两个有效横轴点，未导出。');
    const nextAxis = Float64Array.from(keepIdx, i => shiftAxis[i]);
    const nextSpectra = spectra.map(col => Float64Array.from(keepIdx, i => col[i]));
    const nextBaseMean = s.matrix.baselineMean && Float64Array.from(keepIdx, i => s.matrix.baselineMean[i]);
    return {
      matrix: {
        ...s.matrix,
        shiftAxis: nextAxis, spectra: nextSpectra, rowCount: nextAxis.length,
        shiftMin: nextAxis[0], shiftMax: nextAxis.at(-1), baselineMean: nextBaseMean
      },
      cropRange: { start: lo, end: hi, firstRetained: nextAxis[0], lastRetained: nextAxis.at(-1) },
      exportScope: 'cropped',
      maskRemovedRows
    };
  }

  exportProcessedMatrixXlsx(crop = false) {
    const s = this.studio;
    try {
      const selection = this.getCroppedMatrixForExport(crop);
      const payload = this.buildCommonExportPayload();
      if (!XlsxExporter.exportProcessedSpectrumMatrix({
        ...payload, ...selection,
        provenance: { ...payload.provenance, exportScope: selection.exportScope, crop: selection.cropRange, maskRemovedRows: selection.maskRemovedRows }
      })) throw new Error('没有可导出的矩阵。');
      s.showToast('已发起 ' + (crop ? '裁剪范围' : '全范围') + '矩阵 XLSX 下载。');
    } catch (error) {
      s.showToast('矩阵导出失败：' + error.message, true);
    }
  }

  exportProcessedMatrixCsv(crop = false) {
    const s = this.studio;
    try {
      const { matrix, cropRange, exportScope, maskRemovedRows } = this.getCroppedMatrixForExport(crop);
      const polar = s.getPolarConfig();
      const axisLabel = { pl_nm: 'Wavelength_nm', pl_ev: 'Photon_Energy_eV', raman_cm: 'Raman_Shift_cm-1' }[s.spectralMode];
      const headers = [axisLabel];
      const angles = ['Angle_deg'];
      for (let i = 0; i < matrix.spectra.length; i++) {
        const angle = polar.rotationDir * (polar.startAngle + i * polar.stepAngle) * polar.opticalFactor + polar.angleOffset;
        headers.push('Spec_' + (i + 1));
        angles.push(angle);
      }
      const recipe = { ...this.buildExportProvenance(), exportType: 'processed_spectral_matrix', exportScope, crop: cropRange, maskRemovedRows };
      const lines = ['# PolarisView_Provenance_JSON=' + JSON.stringify(recipe), headers.join(','), angles.join(',')];
      for (let r = 0; r < matrix.shiftAxis.length; r++) {
        lines.push([matrix.shiftAxis[r], ...matrix.spectra.map(column => column[r])].join(','));
      }
      this.downloadCsv(lines, ExportNames.file(ExportNames.matrixSource(s.rawMatrix), 'processed_matrix_' + exportScope, 'csv'));
    } catch (error) {
      s.showToast('矩阵导出失败：' + error.message, true);
    }
  }

  exportMultiCsv() {
    const s = this.studio;
    const enabled = s.extractedList?.filter(item => item.win.enabled && item.result.window.valid !== false) || [];
    if (enabled.length === 0) {
      s.showToast('没有可导出的有效峰位窗口。', true);
      return;
    }
    const textCell = value => {
      const safe = /^[\s\x00-\x1f]*[=+\-@]|^[\t\r\n]/.test(value) ? "'" + value : value;
      return '"' + safe.replace(/"/g, '""').replace(/[\r\n]/g, ' ') + '"';
    };
    const headers = ['Index', 'Mech_Angle_deg', 'Optical_Angle_deg', ...enabled.map(e => textCell(e.win.name))];
    headers.push(...enabled.map(e => textCell(e.win.name + '_Signed')));
    const recipe = { ...this.buildExportProvenance(), exportType: 'multipeak_polar', intensity: 'extracted_before_normalization',
      columns: enabled.map(({win}) => ({id: win.id, name: win.name, method: win.method})) };
    const lines = ['# PolarisView_Provenance_JSON=' + JSON.stringify(recipe), headers.join(',')];
    for (const [i, base] of enabled[0].result.rawSeries.entries()) {
      const vals = enabled.map(item => item.result.rawSeries[i].y);
      lines.push([base.index, base.mechAngle, base.opticalAngle, ...vals, ...enabled.map(item => item.result.rawSeries[i].signedY)].join(','));
    }
    this.downloadCsv(lines, ExportNames.file(ExportNames.matrixSource(s.rawMatrix), 'multipeak_polar', 'csv'));
  }

}

if (typeof window !== 'undefined') {
  window.RamanIoController = RamanIoController;
}
