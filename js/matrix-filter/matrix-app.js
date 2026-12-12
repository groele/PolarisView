(() => {
  'use strict';

  const MF = (globalThis.MatrixFilter = globalThis.MatrixFilter || {});
  const $ = id => document.getElementById(id);

  const state = {
    fileName: '',
    sourceFileName: '',
    source: null,
    dataKind: 'derived',
    workbook: null,
    activeSheetName: '',
    groupSheetNames: [],
    rawRows: [],
    headerRows: [],
    x: null,
    xFullRange: null,
    yValues: [],
    yIsNumeric: false,
    zData: null,
    colRange: null,
    quality: null,
    globalP1: 0,
    Ywork: [],
    Ydespiked: [],
    Ybase: [],
    Yfilt: [],
    Yresid: [],
    outlierMasks: [],
    outlierCounts: [],
    selectedCol: 0,
    selectedXIdx: 0,
    pinnedCols: [],
    rightMode: 'filt',
    sliceMode: 'x',
    dragZoom: null,
    hover: null,
    plotRects: { raw: null, filt: null },
    contrastEnhanced: false,
    contrastSavedZ: null,
    _cropInitFor: null
  };

  let inputCtrl = null;
  let importRequest = 0;
  let processedParams = null;
  let processedRows = null;
  let phase = 'empty';
  let processingTask = 0;
  let isBatchExporting = false;

  const phaseLabels = { empty: '尚未载入', loading: '正在读取', loaded: '已载入', processing: '正在处理',
    pending: '参数待应用', ready: '结果已更新', error: '处理失败' };
  const resultControls = ['btnExportPng', 'btnExportCsv', 'btnExportXlsx', 'btnExportAllGroupsXlsx', 'btnSendToRaman', 'btnSendToSingle'];

  function processingKey() {
    const { chkShowBaseline, ...params } = inputCtrl.readParams();
    return JSON.stringify(params);
  }

  function syncParentExports() {
    const sync = window.parent?.workspaceRouter?.syncMatrixExports;
    if (typeof sync !== 'function') return;
    const status = {};
    for (const id of resultControls) {
      const el = $(id);
      if (!el) continue;
      status[id] = {
        disabled: Boolean(el.disabled),
        hidden: id === 'btnExportAllGroupsXlsx' ? state.groupSheetNames.length < 2 : Boolean(el.hidden)
      };
    }
    sync(status);
  }

  function syncRunButtonVisibility() {
    const runBtn = $('btnRun');
    if (!runBtn) return;
    const autoRun = Boolean($('chkAutoRun')?.checked);
    runBtn.hidden = autoRun && phase === 'ready';
  }

  function setPhase(next, detail = '') {
    phase = next;
    const hasSource = state.rawRows.length > 0;
    const hasResult = processedRows === state.rawRows && state.Ywork.length > 0;
    $('matrixWelcome').hidden = hasSource;
    $('matrixImport').hidden = hasSource;
    $('matrixParametersPanel').hidden = !hasSource;
    $('workActions').hidden = !hasSource;
    $('matrixWorkspace').dataset.hasSource = String(hasSource);
    $('matrixResult').hidden = !hasResult;
    $('matrixWorkspace').setAttribute('aria-busy', String(next === 'processing' || next === 'loading'));
    const source = $('datasetIdentity');
    source.hidden = !hasSource;
    const unit = $('xUnitOut').value === 'same' ? $('xUnitIn').value : $('xUnitOut').value;
    source.textContent = [state.sourceFileName || state.fileName, state.activeSheetName,
      X_UNIT_LABELS[unit], state.dataKind === 'simulation' ? '示例' : state.dataKind === 'unknown' ? '来源待确认' : ''].filter(Boolean).join(' · ');
    source.title = source.textContent;
    $('matrixPhase').dataset.phase = next;
    $('matrixPhase').textContent = phaseLabels[next];
    $('dirtyNote').hidden = !detail;
    $('dirtyNote').textContent = detail;
    $('btnRun').disabled = !hasSource || next === 'loading' || next === 'processing';
    syncRunButtonVisibility();
    for (const id of resultControls) $(id).disabled = next !== 'ready' || !hasResult;
    if (next === 'ready' && hasResult) {
      $('btnSendToSingle').disabled = state.Yfilt.length < 3 || !hasOpticalAngles();
      $('btnExportPng').disabled = Boolean(state.viewError);
    }
    syncParentExports();
  }

  function dataTypeLabel() {
    if (state.dataKind === 'simulation') return '仿真示例数据 (Simulation)';
    return state.dataKind === 'unknown' ? '来源待确认 (Unknown)' : '派生光谱矩阵 (Derived Matrix)';
  }

  function outputName(suffix, extension) {
    return ExportNames.file(state.sourceFileName || state.fileName, suffix, extension, {
      fallback: 'spectra', qualifier: state.activeSheetName, simulated: state.dataKind === 'simulation'
    });
  }

  function requireCurrentResult() {
    if (phase === 'ready' && processedRows === state.rawRows && processedParams === processingKey()) return true;
    inputCtrl?.toast('请先运行处理，确认结果与当前文件、工作表和参数一致。');
    return false;
  }

  function readOpticalAngles(headers, count) {
    const row = headers[1];
    if (!/^angle[ _-]?(?:deg|\(deg\))$|光学角/i.test(String(row?.[0] || '').trim()) ||
      row.length !== count + 1 || !row.slice(1).every(value => String(value ?? '').trim() && Number.isFinite(Number(value)))) return null;
    return row.slice(1).map(Number);
  }

  const hasOpticalAngles = () => state.angleLabels === true;

  function hasSpectralRows(rows) {
    return rows.filter(row => String(row?.[0] ?? '').trim() && Number.isFinite(Number(row[0])) &&
      row.slice(1).some(value => String(value ?? '').trim() && Number.isFinite(Number(value)))).length >= 3;
  }

  const headerCount = () => Math.max(0, Math.min(5, Number($('headerRows').value || 2)));

  function setContrastEnhanced(active) {
    state.contrastEnhanced = Boolean(active);
    const btn = $('btnZPercentile');
    if (btn) {
      btn.setAttribute('aria-pressed', String(state.contrastEnhanced));
      btn.classList.toggle('active', state.contrastEnhanced);
    }
  }

  function clearXYZInputs() {
    ['viewXMin', 'viewXMax', 'viewYMin', 'viewYMax', 'viewZMin', 'viewZMax'].forEach(id => {
      if ($(id)) { $(id).value = ''; $(id).classList.remove('invalid'); }
    });
    if ($('axisMsg')) $('axisMsg').textContent = '';
    state.viewSelection = null;
    state.viewError = '';
    state.viewIndexBounds = null;
    state.heatmapFrame = null;
    state.contrastSavedZ = null;
    setContrastEnhanced(false);
  }

  function detectHeaderRows(silent) {
    const rows = state.rawRows || [];
    let idx = -1;
    for (let i = 0; i < Math.min(rows.length - 1, 6); i++) {
      const a = rows[i]?.[0], b = rows[i + 1]?.[0];
      const na = a !== '' && a !== null && a !== undefined && Number.isFinite(Number(a));
      const nb = b !== '' && b !== null && b !== undefined && Number.isFinite(Number(b));
      if (na && nb) { idx = i; break; }
    }
    if (idx < 0) {
      if (!silent && inputCtrl) inputCtrl.toast('未能识别题头，请手动设置');
      return false;
    }
    const h = Math.max(0, Math.min(5, idx));
    const changed = Number($('headerRows').value) !== h;
    $('headerRows').value = String(h);
    if (!silent && inputCtrl) inputCtrl.toast(changed ? `已识别题头行数：${h}` : `题头行数已是 ${h}`);
    return changed;
  }

  function renderPreview() {
    const rows = state.rawRows || [];
    $('previewWrap').hidden = !rows.length;
    if (!rows.length) return;
    const h = headerCount();
    const nShow = Math.min(rows.length, h + 4);
    const nCols = Math.min(8, Math.max(...rows.slice(0, nShow).map(r => r.length)));
    const [cS, cE] = state.colRange || [1, Infinity];
    let html = '';
    for (let i = 0; i < nShow; i++) {
      const r = rows[i] || [];
      html += `<tr class="${i < h ? 'hdr' : ''}">`;
      for (let c = 0; c < nCols; c++) {
        const v = r[c] ?? '';
        const txt = typeof v === 'number' ? String(Number(v.toPrecision(6))) : String(v);
        const cls = c === 0 ? 'xcol' : ((c < cS || c > cE) ? 'excluded' : '');
        html += `<td class="${cls}" title="${MF.io.xmlEsc(String(v))}">${MF.io.xmlEsc(txt)}</td>`;
      }
      html += '</tr>';
    }
    $('previewTable').innerHTML = html;
  }

  function renderQuality() {
    const q = state.quality;
    if (!q) { $('dataQuality').style.display = 'none'; return; }
    const fmt = v => (Number.isFinite(v) ? Number(v.toPrecision(5)) : '—');
    const warns = [];
    if (q.skipped > 0) warns.push(`已跳过 ${q.skipped} 行非数值 X`);
    $('missingHint').hidden = !q.nanCells;
    if (q.shortRows) warns.push(`${q.shortRows} 行列数不足，按空白保留缺列`);
    if (q.nanCells) warns.push(`裁剪前缺失 ${q.nanCells} 点，输出保留空白 ${q.retained} 点、插值 ${q.filled} 点`);
    if (q.dup > 0) warns.push(`X 存在 ${q.dup} 处重复值`);
    if (q.cv > 0.05) warns.push(`X 步长非均匀 (变异系数 ${(q.cv * 100).toFixed(1)}%)，局部回归类算法更合适`);
    if ($('sortAsc').value === '0' && q.descending > 0) warns.push('X 非单调递增，建议开启自动升序');
    $('dataQuality').innerHTML =
      `<span>X 范围 <b>${fmt(q.xmn)} ~ ${fmt(q.xmx)}</b></span>` +
      `<span>平均步长 <b>${fmt(q.meanStep)}</b></span>` +
      `<span>数据行 <b>${q.rows}</b></span>` +
      `<span>使用列 <b>${q.cols} / ${q.colsAll}</b></span>` +
      warns.map(w => `<span class="warn">注意：${MF.io.xmlEsc(w)}</span>`).join('');
    $('dataQuality').style.display = '';
    $('colStart').max = String(q.colsAll);
    $('colEnd').max = String(q.colsAll);
    $('colEnd').placeholder = String(q.colsAll);
  }

  const X_UNIT_LABELS = MF.engine.X_UNIT_LABELS;
  const declaredXUnit = MF.engine.declaredXUnit;
  const detectSourceXUnit = MF.engine.detectSourceXUnit;

  function readEngineOptions() {
    return {
      headerRows: headerCount(),
      colStart: MF.renderer.parseOptNum('colStart'),
      colEnd: MF.renderer.parseOptNum('colEnd'),
      xUnitIn: $('xUnitIn')?.value || 'cm',
      xUnitOut: $('xUnitOut')?.value || 'same',
      xLaserNm: $('xExcitationNm').valueAsNumber,
      sortAsc: $('sortAsc').value === '1',
      cropEnabled: $('chkCropX').checked,
      cropMin: $('cropMin').valueAsNumber,
      cropMax: $('cropMax').valueAsNumber,
      outMethod: $('outlierMethod').value,
      outWin: Number($('outlierWindow').value) || 7,
      outThresh: Number($('outlierThresh').value) || 3.5,
      outPasses: Math.max(1, Math.min(4, Number($('outlierPasses').value) || 1)),
      outFill: $('outlierFill').value,
      missing: $('missingPolicy').value,
      gapLimit: MF.renderer.parseOptNum('gapLimit'),
      bgMode: $('bgMode').value,
      bgVal: Number($('bgVal').value),
      bgParam2: Number($('bgParam2').value),
      smType: $('smoothType').value,
      smParam: Number($('smoothParam').value) || 9,
      sgOrder: Number($('sgOrder').value) || 3
    };
  }

  function selectedOptionText(id) {
    const el = $(id);
    if (!el || el.selectedIndex < 0) return el?.value || '';
    return el.options[el.selectedIndex]?.textContent?.trim() || el.value;
  }

  function buildProcessingNarrative(opts) {
    const outLabel = selectedOptionText('outlierMethod');
    const fillLabel = selectedOptionText('outlierFill');
    const bgLabel = selectedOptionText('bgMode');
    const smLabel = selectedOptionText('smoothType');
    const unitInLabel = selectedOptionText('xUnitIn');
    const unitOutLabel = opts.xUnitOut === 'same' || opts.xUnitOut === opts.xUnitIn ? '保持原单位' : `${unitInLabel} -> ${selectedOptionText('xUnitOut')} (λ_ex=${opts.xLaserNm || ''} nm)`;
    const outDesc = opts.outMethod === 'none'
      ? '关闭 (保留原始尖峰)'
      : `${outLabel}，窗长=${opts.outWin}，阈值=${opts.outThresh}σ，迭代=${opts.outPasses}轮，插值=${fillLabel}`;
    const bgMeta = MF.baseline.BASELINE_META[opts.bgMode];
    const bgParts = [];
    if (bgMeta?.p1) bgParts.push(`${bgMeta.p1.lbl}=${opts.bgVal}`);
    if (bgMeta?.p2) bgParts.push(`${bgMeta.p2.lbl}=${opts.bgParam2}`);
    const bgDesc = opts.bgMode === 'off'
      ? '关闭 (不扣除背景)'
      : `${bgLabel}${bgParts.length ? ` (${bgParts.join('，')})` : ''}`;
    const smMeta = MF.smoothing.SMOOTH_META[opts.smType];
    const smDesc = opts.smType === 'none'
      ? '关闭 (不执行平滑)'
      : `${smLabel} (${smMeta?.pLbl || '参数'}=${opts.smParam}${!smMeta?.eOff ? `，${smMeta?.eLbl || '阶数'}=${opts.sgOrder}` : ''})`;
    const cropDesc = opts.cropEnabled ? `已启用 (${opts.cropMin} ~ ${opts.cropMax})` : '关闭 (全谱范围)';
    return {
      outLabel, bgLabel, smLabel, unitOutLabel,
      summary: `1) 横轴单位: ${unitOutLabel}；2) 异常点剔除: ${outDesc}；3) 背景扣除: ${bgDesc}；4) 平滑滤波: ${smDesc}；5) X轴裁剪: ${cropDesc}。`
    };
  }

  function sheetRoleForGroup(name) {
    if (/^Group_1$/i.test(name)) return 1;
    if (/^Group_2$/i.test(name)) return 2;
    if (/^Group_3$/i.test(name)) return 3;
    if (/^Groups_Mean_Matrix$/i.test(name)) return 'mean';
    return 'filtered';
  }

  function onDatasetLoaded() {
    inputCtrl?.cancelScheduledRun();
    $('fileStatus').dataset.error = 'false';
    if (inputCtrl) inputCtrl.setSuppress(true);
    try {
      detectHeaderRows(true);
      const hRows = headerCount();
      const detectedUnit = hRows ? declaredXUnit(state.rawRows[0]?.[0]) : null;
      if ($('xUnitIn')) $('xUnitIn').value = detectedUnit || 'unknown';
      $('missingPolicy').value = 'keep';
      if ($('xUnitOut')) $('xUnitOut').value = 'same';
      $('colStart').value = '';
      $('colEnd').value = '';
      $('chkCropX').checked = false;
      state.xFullRange = null;
      state._cropInitFor = null;
    } finally {
      if (inputCtrl) inputCtrl.setSuppress(false);
    }
    if (inputCtrl) inputCtrl.refreshDependentUi();
    $('btnAutoSuggest').disabled = false;
    state.colRange = null;
    state.quality = null;
    $('dataQuality').style.display = 'none';
    $('missingHint').hidden = true;
    $('colStart').removeAttribute('max');
    $('colEnd').removeAttribute('max');
    inputCtrl.resetHistory();
    renderPreview();
    setPhase('loaded');
  }

  function runProcessing() {
    if (!state.rawRows.length) return;
    const task = ++processingTask;
    setPhase('processing');
    setTimeout(() => {
      if (task !== processingTask) return;
      try { processCurrentMatrix(); }
      catch (error) { setPhase('error', error.message || '无法处理当前矩阵。'); }
    }, 0);
  }

  function processCurrentMatrix(precomputed = null) {
    const t0 = performance.now();
    if (!$('xUnitIn').value || $('xUnitIn').value === 'unknown') {
      const guess = detectSourceXUnit([], state.rawRows.slice(headerCount()));
      renderPreview();
      setPhase('pending', `文件未声明 X 单位。按数值估计可能为 ${X_UNIT_LABELS[guess]}，请核对仪器设置并选择原始 X 单位。`);
      return;
    }
    const opts = readEngineOptions();
    const res = precomputed || MF.engine.processMatrix(state.rawRows, opts, true);
    if (res.error) { setPhase('error', res.error); return; }

    const { headerRows, colRange, xFullRange, quality, xUnitLabel, globalP1,
      x, Ywork, Ydespiked, Ybase, Yfilt, Yresid, outlierMasks, outlierCounts,
      totalOutliers, rmsResid } = res;
    const nPts = x.length;
    const nSeries = Ywork.length;

    if (processedRows !== state.rawRows || state.colRange?.[0] !== colRange[0] || state.colRange?.[1] !== colRange[1]) {
      state.pinnedCols = [];
      state.selectedCol = 0;
      state.selectedXIdx = null;
    }
    state.colRange = colRange;
    state.xFullRange = xFullRange;
    state.quality = quality;
    state.globalP1 = globalP1;
    state.headerRows = headerRows;
    state.x = x;
    state.Ywork = Ywork;
    state.Ydespiked = Ydespiked;
    state.Ybase = Ybase;
    state.Yfilt = Yfilt;
    state.Yresid = Yresid;
    state.outlierMasks = outlierMasks;
    state.outlierCounts = outlierCounts;
    state.selectedCol = Math.min(state.selectedCol, nSeries - 1);
    if (state.selectedXIdx == null || state.selectedXIdx >= nPts) {
      let bestI = 0, bestV = -Infinity;
      for (let i = 0; i < nPts; i++) {
        let sum = 0;
        for (let j = 0; j < nSeries; j++) if (Number.isFinite(Yfilt[j][i])) sum += Yfilt[j][i];
        if (sum > bestV) { bestV = sum; bestI = i; }
      }
      state.selectedXIdx = bestI;
    }

    // 解析纵轴 Y 数值
    const opticalAngles = readOpticalAngles(headerRows, nSeries);
    state.yIsNumeric = state.angleLabels = Boolean(opticalAngles);
    state.yValues = opticalAngles || Array.from({ length: nSeries }, (_, j) => j + 1);
    $('viewYLabel').textContent = opticalAngles ? '光学角 (°)' : '采集列';

    const yMinAll = Math.min(...state.yValues), yMaxAll = Math.max(...state.yValues);
    $('viewXMin').placeholder = MF.renderer.formatNumber(state.xFullRange[0]);
    $('viewXMax').placeholder = MF.renderer.formatNumber(state.xFullRange[1]);
    $('viewYMin').placeholder = MF.renderer.formatNumber(yMinAll);
    $('viewYMax').placeholder = MF.renderer.formatNumber(yMaxAll);

    const elapsed = performance.now() - t0;
    $('kpiDims').textContent = `${nPts} × ${nSeries}`;
    $('kpiOutliers').textContent = `${totalOutliers} 点`;
    $('kpiRms').textContent = Number.isFinite(rmsResid) ? MF.renderer.formatNumber(rmsResid, 5) : '—';
    $('kpiTime').textContent = `${elapsed.toFixed(1)} ms`;

    const sel = $('sliceColSelect');
    sel.innerHTML = Ywork.map((_, j) => {
      const h1 = headerRows[0]?.[j + 1] ?? `Col ${j + 1}`;
      const h2 = headerRows[1]?.[j + 1] ?? '';
      return `<option value="${j}">#${j + 1} ${MF.io.xmlEsc(h1)} ${MF.io.xmlEsc(h2)} (异常 ${outlierCounts[j]})</option>`;
    }).join('');
    sel.value = String(state.selectedCol);
    sel.disabled = false;
    $('btnPrevCol').disabled = false;
    $('btnNextCol').disabled = false;
    if ($('btnPinSlice')) $('btnPinSlice').disabled = false;
    state.pinnedCols = state.pinnedCols.filter(j => j >= 0 && j < Ywork.length);
    renderPinnedSlicesBar();
    renderQuality();
    renderPreview();
    if (inputCtrl) {
      inputCtrl.updateBgUi(false);
      inputCtrl.updateCropUi();
      if (!$('chkCropX').checked && state.xFullRange && state._cropInitFor !== state.fileName) {
        $('cropMin').value = String(state.xFullRange[0]);
        $('cropMax').value = String(state.xFullRange[1]);
        state._cropInitFor = state.fileName;
      }
      inputCtrl.validateCrossFields();
      inputCtrl.setLastCommitted();
      processedParams = processingKey();
    }
    processedRows = state.rawRows;
    state.xUnitLabel = xUnitLabel;
    state.viewSelection = null;
    state.viewError = '';
    state.heatmapFrame = null;
    state.viewIndexBounds = null;
    state.hover = null;
    inputCtrl.setDirty(false);
    setPhase('ready');
    MF.renderer.renderHeatmaps(state);
    MF.renderer.renderSliceChart(state);
  }

  function isGroupSheetName(name) {
    return /^(Group_\d+|Groups_Mean_Matrix)$/i.test(String(name || '').trim());
  }

  function groupTabRole(name) {
    if (/^Group_1$/i.test(name)) return 'g1';
    if (/^Group_2$/i.test(name)) return 'g2';
    if (/^Group_3$/i.test(name)) return 'g3';
    if (/^Groups_Mean_Matrix$/i.test(name)) return 'mean';
    return 'other';
  }

  function renderGroupTabs() {
    const bar = $('groupTabsBar');
    const list = $('groupTabsList');
    if (!bar || !list) return;
    const allNames = state.workbook?.sheetNames || [];
    const groups = allNames.filter(isGroupSheetName);
    state.groupSheetNames = groups;
    if (groups.length < 2) {
      bar.style.display = 'none';
      list.innerHTML = '';
      return;
    }
    bar.style.display = '';
    list.innerHTML = groups.map(name => {
      const role = groupTabRole(name);
      const active = name === state.activeSheetName ? ' active' : '';
      return `<button type="button" class="group-pill${active}" data-role="${role}" data-sheet="${MF.io.xmlEsc(name)}" role="tab" aria-selected="${name === state.activeSheetName}">${MF.io.xmlEsc(name)}</button>`;
    }).join('');
    list.querySelectorAll('.group-pill').forEach(btn => {
      btn.addEventListener('click', () => switchToSheet(btn.dataset.sheet));
    });
    syncParentExports();
  }

  function switchToSheet(sheetName) {
    if (!state.workbook || !sheetName) return;
    const rows = state.workbook.readSheetRows(sheetName);
    if (!hasSpectralRows(rows)) {
      $('sheetSelect').value = state.activeSheetName;
      inputCtrl?.toast('此工作表没有可处理的光谱矩阵。');
      return;
    }
    const previousUnit = declaredXUnit(state.rawRows[0]?.[0]);
    const nextUnit = declaredXUnit(rows[0]?.[0]);
    if (!nextUnit || previousUnit !== nextUnit) {
      $('xUnitIn').value = nextUnit || 'unknown';
      $('chkCropX').checked = false;
      state._cropInitFor = null;
      inputCtrl?.refreshDependentUi();
    }
    ++importRequest;
    state.activeSheetName = sheetName;
    const formulaCount = state.workbook.sheetDiagnostics?.[sheetName]?.formulaCells;
    $('fileStatus').textContent = formulaCount ? `当前工作表含 ${formulaCount} 个公式单元格，按工作簿缓存读入。` : '';
    if ($('sheetSelect')) $('sheetSelect').value = sheetName;
    state.rawRows = rows;
    clearXYZInputs();
    detectHeaderRows(true);
    inputCtrl.cancelScheduledRun();
    inputCtrl.resetHistory();
    renderPreview();
    renderGroupTabs();
    runProcessing();
  }

  async function exportAllGroupsXlsx() {
    if (!requireCurrentResult()) return;
    if (!state.workbook || state.groupSheetNames.length < 2) {
      exportXlsx();
      return;
    }
    if (isBatchExporting) return;
    const request = importRequest;
    const task = processingTask;
    const workbook = state.workbook;
    const opts = readEngineOptions();
    const narrative = buildProcessingNarrative(opts);
    const groupSheets = [];
    const gaps = [gapHeader];
    const outSummary = [['SheetName', 'ColIndex', 'HeaderRow1', 'HeaderRow2', 'OutlierCount', 'OutlierPercent']];
    const units = state.groupSheetNames.map(name => declaredXUnit(workbook.readSheetRows(name)[0]?.[0]));
    if (units.some(unit => unit !== opts.xUnitIn)) {
      inputCtrl?.toast('分组横轴单位缺失或不一致，请先逐组确认。');
      return;
    }
    isBatchExporting = true;
    try {
      const total = state.groupSheetNames.length;
      for (let idx = 0; idx < total; idx++) {
        const shName = state.groupSheetNames[idx];
        inputCtrl?.toast(`正在处理 ${shName} (${idx + 1}/${total})...`);
        await new Promise(resolve => setTimeout(resolve, 0));
        if (request !== importRequest || task !== processingTask || workbook !== state.workbook || !requireCurrentResult()) {
          inputCtrl.toast('数据或参数已更改，已取消批量导出。');
          return;
        }
        const rows = workbook.readSheetRows(shName);
        const firstData = rows.findIndex(row => String(row[0] ?? '').trim() && Number.isFinite(Number(row[0])));
        if (firstData !== opts.headerRows) throw new Error(shName + ' 的题头行数与当前设置不一致。');
        const res = MF.engine.processMatrix(rows, opts, false);
        if (res.error) {
          inputCtrl?.toast('无法用当前参数处理工作表 ' + shName + '，没有导出部分结果。');
          return;
        }
        appendGaps(gaps, shName, res);
        const outRows = [...res.headerRows];
        for (let i = 0; i < res.x.length; i++) {
          const row = [res.x[i]];
          for (let j = 0; j < res.Yfilt.length; j++) row.push(Number.isFinite(res.Yfilt[j][i]) ? res.Yfilt[j][i] : '');
          outRows.push(row);
        }
        const role = sheetRoleForGroup(shName);
        groupSheets.push({
          name: shName,
          rows: outRows,
          headerRows: res.headerRows.length || 1,
          freezeAxis: true,
          tabRole: role,
          columnRoles: Array.from({ length: res.Yfilt.length + 1 }, (_, c) => c === 0 ? 'axis' : role)
        });
        for (let j = 0; j < res.Yfilt.length; j++) {
          outSummary.push([
            shName,
            j + 1,
            res.headerRows[0]?.[j + 1] ?? '',
            res.headerRows[1]?.[j + 1] ?? '',
            res.outlierCounts[j],
            Number((100 * res.outlierCounts[j] / Math.max(1, res.x.length)).toFixed(3))
          ]);
        }
      }
      if (!groupSheets.length) return;
      const paramRows = [
        ['Field', 'Value'],
        ['Processing_Status', `【已处理 / BATCH FILTERED · ${state.groupSheetNames.join(', ')}】`],
        ['Processing_Summary', `【重要提示】本工作簿包含全部周期分组 (${state.groupSheetNames.join(', ')}) 的二维滤波结果（源文件：${state.sourceFileName || state.fileName}）。处理流程：${narrative.summary}`],
        ['ProcessedGroupSheets', state.groupSheetNames.join(', ')],
        ['Data_Type', dataTypeLabel()],
        ['Workbook_Sheet_Guide', 'Processing_Params [首表]: 处理方式、算法类型与参数溯源；Group_1 [蓝] / Group_2 [棕] / Group_3 [青] / Groups_Mean_Matrix [紫]: 各周期处理后矩阵 (首列灰蓝为 X 轴)；Outlier_Summary [灰]: 各列异常点统计。'],
        ['Exported_UTC', new Date().toISOString()],
        ['PolarisView_Version', window.parent?.POLARISVIEW_VERSION || '8.1.0'],
        ['InputFile', state.fileName],
        ['SourceFile', state.sourceFileName],
        ['Source_SHA256', state.source?.sources?.map(source => source.sha256).filter(Boolean).join(', ') || ''],
        ['HeaderRows', opts.headerRows],
        ['DataColumns', `${opts.colStart ?? 1}..${opts.colEnd ?? 'end'}`],
        ['XUnitConversion', narrative.unitOutLabel],
        ['OutlierMethod', opts.outMethod],
        ['OutlierMethod_Label', narrative.outLabel],
        ['OutlierWindow', opts.outWin],
        ['OutlierThreshold', opts.outThresh],
        ['OutlierPasses', opts.outPasses],
        ['OutlierFill', opts.outFill],
        ['MissingPolicy', opts.missing],
        ['MaxConsecutiveGap', opts.gapLimit ?? 'unlimited'],
        ['InputUnit', opts.xUnitIn],
        ['SortAscending', String(opts.sortAsc)],
        ['BackgroundMode', opts.bgMode],
        ['BackgroundMode_Label', narrative.bgLabel],
        ['BackgroundParam1', opts.bgMode === 'off' || opts.bgMode === 'colMin' ? '' : opts.bgVal],
        ['BackgroundParam2', MF.baseline.BASELINE_META[opts.bgMode]?.p2 ? opts.bgParam2 : ''],
        ['SmoothType', opts.smType],
        ['SmoothType_Label', narrative.smLabel],
        ['SmoothParam', opts.smParam],
        ['SmoothExtra', opts.sgOrder],
        ['CropX', opts.cropEnabled ? `${opts.cropMin}..${opts.cropMax}` : 'off']
      ];
      const sheets = [
        { name: 'Processing_Params', rows: paramRows, headerRows: 1, tabRole: 'reference' },
        ...groupSheets,
        ...gapSheets(gaps),
        {
          name: 'Outlier_Summary',
          rows: outSummary,
          headerRows: 1,
          tabRole: 'support',
          columnRoles: outSummary[0].map((_, c) => c === 0 ? 'axis' : 'support')
        }
      ];
      MF.io.downloadBlob(MF.io.buildXlsxBlob(sheets), ExportNames.file(state.sourceFileName || state.fileName,
        'all_groups_filtered', 'xlsx', { simulated: state.dataKind === 'simulation' }));
      if (inputCtrl) inputCtrl.toast(`已批量滤波并导出 ${state.groupSheetNames.length} 个 Group 工作表`);
    } catch (error) {
      inputCtrl.toast('批量导出已取消：' + error.message);
    } finally {
      isBatchExporting = false;
    }
  }

  function syncRamanSourceStatus() {
    const ramanMatrix = window.parent?.ramanStudio?.matrix;
    const available = Boolean(ramanMatrix?.spectra?.length);
    $('matrixRamanHint').hidden = available;
    for (const id of ['btnPullFromRaman', 'btnRefreshFromRaman']) {
      const button = $(id);
      button.disabled = !available;
      button.title = available ? ramanMatrix.fileName || '读取当前矩阵' : '请先在 Raman / PL 载入数据';
    }
    return available;
  }

  function pullFromRaman(opts = {}) {
    const builder = window.parent?.ramanStudio?.buildFilterTransferPayload;
    if (typeof builder !== 'function') {
      if (!opts.silentIfEmpty && inputCtrl) inputCtrl.toast('未检测到 PolarisView 的 Raman / PL 模块');
      return false;
    }
    const payload = builder.call(window.parent.ramanStudio);
    if (!payload) {
      if (!opts.silentIfEmpty && inputCtrl) inputCtrl.toast('Raman / PL 模块尚未载入光谱数据');
      syncRamanSourceStatus();
      return false;
    }
    return window.parent.workspaceRouter?.transfer('matrix', payload);
  }

  function onParentActivate() {
    syncRamanSourceStatus();
    syncParentExports();
  }

  function acceptExternalMatrix(payload) {
    if (!payload?.rows?.length && !payload?.sheets) return;
    importRequest++;
    state.fileName = payload.fileName || 'Raman_PL_Matrix';
    state.sourceFileName = payload.sourceFileName || state.fileName;
    state.source = payload.source || null;
    state.dataKind = payload.dataKind || 'derived';
    state.selectedXIdx = 0;
    if (payload.sheets && Array.isArray(payload.sheetNames) && payload.sheetNames.length) {
      const sheetMap = payload.sheets;
      state.workbook = {
        sheetNames: [...payload.sheetNames],
        readSheetRows: name => sheetMap[name] || []
      };
      const defSheet = payload.defaultSheet || payload.sheetNames[0];
      state.activeSheetName = defSheet;
      state.rawRows = state.workbook.readSheetRows(defSheet);
      $('sheetSelect').innerHTML = payload.sheetNames.map(n => `<option value="${MF.io.xmlEsc(n)}">${MF.io.xmlEsc(n)}</option>`).join('');
      $('sheetSelect').value = defSheet;
      $('sheetSelect').disabled = false;
    } else {
      state.workbook = null;
      state.activeSheetName = '';
      state.rawRows = payload.rows;
      $('sheetSelect').innerHTML = `<option value="External">${MF.io.xmlEsc(state.fileName)}</option>`;
      $('sheetSelect').disabled = true;
    }
    const grpCnt = (payload.sheetNames || []).filter(isGroupSheetName).length;
    $('fileStatus').textContent = '已从 Raman / PL 接收' + (grpCnt ? ` · ${grpCnt} 个分组工作表` : '');
    $('btnRun').disabled = false;
    clearXYZInputs();
    onDatasetLoaded();
    if (payload.spectralMode) {
      const uMap = { pl_ev: 'ev', pl_nm: 'nm', raman_cm: 'cm' };
      if (uMap[payload.spectralMode] && $('xUnitIn')) $('xUnitIn').value = uMap[payload.spectralMode];
    }
    $('xExcitationNm').value = Number.isFinite(payload.excitationNm) ? String(payload.excitationNm) : '';
    if (inputCtrl) inputCtrl.refreshDependentUi();
    renderGroupTabs();
    runProcessing();
    if (inputCtrl) inputCtrl.toast(grpCnt ? `已接收 ${grpCnt} 个 Group 工作表，可逐组预览或批量滤波导出` : '已接收光谱矩阵，可开始扣背景与滤波');
  }

  function sendFilteredToRaman() {
    const router = window.parent?.workspaceRouter;
    if (!router || !requireCurrentResult()) return;
    const uOut = $('xUnitOut').value === 'same' ? $('xUnitIn').value : $('xUnitOut').value;
    const modeMap = { ev: 'pl_ev', nm: 'pl_nm', cm: 'raman_cm' };
    if (!modeMap[uOut]) {
      inputCtrl?.toast('请先将绝对波数转换为 eV 或 nm，再发送至 Raman / PL。');
      return;
    }
    const rows = [[X_UNIT_LABELS[uOut], ...state.headerRows[0].slice(1)]];
    if (hasOpticalAngles()) rows.push(['Angle_deg', ...state.yValues]);
    for (let i = 0; i < state.x.length; i++) {
      const row = [state.x[i]];
      for (let j = 0; j < state.Yfilt.length; j++) {
        const intensity = state.Yfilt[j][i];
        if (!Number.isFinite(intensity)) { inputCtrl?.toast('矩阵仍有缺失强度，无法交接。'); return; }
        row.push(intensity);
      }
      rows.push(row);
    }
    const summary = `${state.activeSheetName ? state.activeSheetName + ' · ' : ''}去异常值: ${$('outlierMethod').value} · 扣背景: ${$('bgMode').value} · 平滑: ${$('smoothType').value}(${$('smoothParam').value})`;
    router.transfer('raman', {
      type: 'filteredMatrix',
      fileName: outputName('filtered', 'csv'),
      sourceFileName: state.sourceFileName,
      source: state.source,
      dataKind: state.dataKind,
      processing: { sheetName: state.activeSheetName, parameters: inputCtrl.readParams() },
      rows,
      targetSpectralMode: modeMap[uOut] || null,
      summary
    });
  }

  function sendPeakProfileToSingle() {
    const router = window.parent?.workspaceRouter;
    if (!router || !requireCurrentResult() || state.Yfilt.length < 3 || !hasOpticalAngles()) return;
    const xi = Math.max(0, Math.min(state.x.length - 1, state.selectedXIdx || 0));
    const xVal = state.x[xi];
    const rows = [];
    for (let j = 0; j < state.Yfilt.length; j++) {
      const ang = state.yValues[j];
      const val = state.Yfilt[j][xi];
      if (Number.isFinite(val)) rows.push([ang, val]);
    }
    if (rows.length !== state.Yfilt.length) { inputCtrl?.toast('截面存在缺失强度，无法交接。'); return; }
    const base = ExportNames.stem(state.sourceFileName || state.fileName, 'spectra');
    router.transfer('single', {
      type: 'series',
      rows,
      label: `${base} @ X=${xVal.toFixed(2)}`,
      provenance: {
        sourceType: 'matrix_filter',
        fileName: state.sourceFileName || state.fileName || 'matrix_filter',
        origin: 'matrix',
        dataKind: state.dataKind,
        angleBasis: 'optical',
        angleUnit: 'deg',
        intensityUnit: 'a.u.',
        processing: {
          sourceData: state.source,
          sheetName: state.activeSheetName,
          parameters: inputCtrl.readParams(),
          xPosition: xVal,
          outlierMethod: $('outlierMethod').value,
          backgroundMode: $('bgMode').value,
          smoothType: $('smoothType').value,
          smoothParam: $('smoothParam').value
        }
      }
    });
  }

  function loadDemoData() {
    importRequest++;
    const { rows } = MF.io.generateDemoRows();
    state.fileName = 'Demo_2D_Polarized_Raman_With_Spikes.xlsx';
    state.sourceFileName = state.fileName;
    state.source = null;
    state.dataKind = 'simulation';
    $('xExcitationNm').value = '532';
    state.workbook = null;
    state.activeSheetName = '';
    state.rawRows = rows;
    $('sheetSelect').innerHTML = '<option value="Demo">Demo_Matrix</option>';
    $('sheetSelect').disabled = true;
    $('fileStatus').textContent = '示例含荧光漂移背景、噪声和尖峰。';
    $('btnRun').disabled = false;
    clearXYZInputs();
    onDatasetLoaded();
    renderGroupTabs();
    runProcessing();
  }

  async function handleFile(file) {
    if (!file) return;
    const request = ++importRequest;
    ++processingTask;
    inputCtrl.cancelScheduledRun();
    setPhase('loading');
    $('fileStatus').dataset.error = 'false';
    $('fileStatus').textContent = `正在解析：${file.name} ...`;
    try {
      let workbook = null, sheetName = '', rows;
      XlsxReader.validateFileList([file]);
      const bytes = await file.arrayBuffer();
      if (file.name.toLowerCase().endsWith('.xlsx')) {
        workbook = await MF.io.parseXlsxWorkbook(bytes);
        const preferred = ['Filtered_Data', 'Processed_Spectrum_Matrix', 'Group_1', 'Groups_Mean_Matrix'];
        const tabNames = [...new Set([...preferred.filter(name => workbook.sheetNames.includes(name)), ...workbook.sheetNames])];
        for (const name of tabNames) {
          if (/metadata|notes|params|summary|^Missing_Values$/i.test(name)) continue;
          const candidate = workbook.readSheetRows(name);
          if (hasSpectralRows(candidate)) { sheetName = name; rows = candidate; break; }
        }
      } else {
        rows = MF.io.parseDelimitedText((await XlsxReader.readTextFile(file, bytes)).text);
      }
      if (!rows || !hasSpectralRows(rows)) throw new Error('没有找到至少三行有效光谱数据。');
      const digest = globalThis.crypto?.subtle ? await crypto.subtle.digest('SHA-256', bytes) : null;
      if (request !== importRequest) return;
      state.fileName = file.name;
      state.sourceFileName = file.name;
      const sha256 = digest && Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      state.source = { sources: [{ fileName: file.name, sizeBytes: file.size, sha256, hashBasis: 'original_file_bytes' }] };
      const metadata = workbook?.readSheetRows('Processing_Params') || [];
      const kind = metadata.find(row => row[0] === 'Data_Type')?.[1];
      state.dataKind = /仿真|simulation/i.test(kind || '') ? 'simulation' : 'unknown';
      $('xExcitationNm').value = '';
      state.workbook = workbook;
      state.activeSheetName = sheetName;
      state.rawRows = rows;
      $('sheetSelect').innerHTML = workbook
        ? workbook.sheetNames.map(n => `<option value="${MF.io.xmlEsc(n)}">${MF.io.xmlEsc(n)}</option>`).join('')
        : '<option value="Text">文本数据</option>';
      if (workbook) $('sheetSelect').value = sheetName;
      $('sheetSelect').disabled = !workbook;
      $('btnRun').disabled = false;
      const formulas = workbook?.sheetDiagnostics?.[sheetName]?.formulaCells;
      $('fileStatus').textContent = formulas ? `当前工作表含 ${formulas} 个公式单元格，按工作簿缓存读入。` : '';
      clearXYZInputs();
      onDatasetLoaded();
      renderGroupTabs();
      runProcessing();
    } catch (err) {
      if (request === importRequest) {
        $('fileStatus').dataset.error = 'true';
        $('fileStatus').textContent = `解析失败：${err.message || err}${state.fileName ? '。仍保留 ' + state.fileName : ''}`;
        const ready = processedRows === state.rawRows && processedParams === processingKey();
        setPhase(!state.rawRows.length ? 'empty' : ready ? 'ready' : 'pending', ready || !state.rawRows.length ? '' : '请重新运行当前参数。');
      }
    }
  }

  function exportCsv() {
    if (!requireCurrentResult()) return;
    const lines = [];
    for (const h of state.headerRows) lines.push(h.map(MF.io.csvCell).join(','));
    for (let i = 0; i < state.x.length; i++) {
      const row = [state.x[i]];
      for (let j = 0; j < state.Yfilt.length; j++) row.push(Number.isFinite(state.Yfilt[j][i]) ? state.Yfilt[j][i] : '');
      lines.push(row.join(','));
    }
    MF.io.downloadBlob(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), outputName('filtered', 'csv'));
  }

  const gapHeader = ['Sheet', 'X', 'SourceColumn', 'Status', 'OutputIntensity'];
  function appendGaps(rows, sheet, result) {
    if (!result.quality.nanCells) return;
    result.Ywork.forEach((col, j) => {
      for (let i = 0; i < col.length; i++) {
        if (Number.isFinite(col[i])) continue;
        const value = result.Yfilt[j][i];
        const filled = Number.isFinite(value);
        rows.push([sheet, result.x[i], result.colRange[0] + j, filled ? 'interpolated' : 'missing', filled ? value : '']);
      }
    });
  }

  function gapSheets(rows) {
    return rows.length > 1 ? [{ name: 'Missing_Values', rows, headerRows: 1, tabRole: 'support' }] : [];
  }

  function exportXlsx() {
    if (!requireCurrentResult()) return;
    const opts = readEngineOptions();
    const narrative = buildProcessingNarrative(opts);
    const hasBaseline = state.Ybase.some(b => b !== null);
    const filtRows = [...state.headerRows];
    for (let i = 0; i < state.x.length; i++) {
      const row = [state.x[i]];
      for (let j = 0; j < state.Yfilt.length; j++) row.push(Number.isFinite(state.Yfilt[j][i]) ? state.Yfilt[j][i] : '');
      filtRows.push(row);
    }
    const outSummary = [['ColIndex', 'HeaderRow1', 'HeaderRow2', 'OutlierCount', 'OutlierPercent']];
    for (let j = 0; j < state.Yfilt.length; j++) {
      outSummary.push([
        j + 1,
        state.headerRows[0]?.[j + 1] ?? '',
        state.headerRows[1]?.[j + 1] ?? '',
        state.outlierCounts[j],
        Number((100 * state.outlierCounts[j] / Math.max(1, state.x.length)).toFixed(3))
      ]);
    }
    const dataRole = sheetRoleForGroup(state.activeSheetName);
    const roleColorDesc = {
      1: 'Group_1 蓝色底色',
      2: 'Group_2 暖棕底色',
      3: 'Group_3 青绿底色',
      mean: 'Groups_Mean_Matrix 紫色底色',
      filtered: '青绿底色'
    }[dataRole] || '青绿底色';
    const sheetTag = state.activeSheetName || '主矩阵 (单表)';
    const sheetGuide = [
      'Processing_Params [首表]: 本次二维滤波的处理方式、算法类型与完整参数溯源',
      `Filtered_Data [${roleColorDesc} + 灰蓝 X 轴]: ${sheetTag} 经过异常点剔除、背景扣除与平滑后的光谱矩阵`,
      hasBaseline ? 'Baseline_Curves [暖琥珀底色]: 算法拟合并扣除的逐列背景基线' : '',
      state.quality.nanCells ? 'Missing_Values：缺失强度的位置、处理状态与输出值' : '',
      'Outlier_Summary [浅灰底色]: 各列检测并插值替换的异常点统计'
    ].filter(Boolean).join('；');
    const paramRows = [
      ['Field', 'Value'],
      ['Processing_Status', state.activeSheetName ? `【已处理 / FILTERED · ${state.activeSheetName}】` : '【已处理 / FILTERED】'],
      ['Processing_Summary', `【重要提示】本工作簿为二维光谱矩阵滤波处理结果（导出分组/工作表：${sheetTag}，源文件：${state.sourceFileName || state.fileName}）。处理流程：${narrative.summary}`],
      ['Exported_Group_Sheet', sheetTag],
      ['Data_Type', dataTypeLabel()],
      ['Workbook_Sheet_Guide', sheetGuide],
      ['Exported_UTC', new Date().toISOString()],
      ['PolarisView_Version', window.parent?.POLARISVIEW_VERSION || '8.1.0'],
      ['InputFile', state.fileName],
      ['SourceFile', state.sourceFileName],
      ['SourceSheet', state.activeSheetName],
      ['Source_SHA256', state.source?.sources?.map(source => source.sha256).filter(Boolean).join(', ') || ''],
      ['HeaderRows', opts.headerRows],
      ['Points', state.x.length],
      ['Columns', state.Yfilt.length],
      ['DataColumns', state.colRange ? `${state.colRange[0]}..${state.colRange[1]} of ${state.colRange[2]}` : 'all'],
      ['XUnitConversion', narrative.unitOutLabel],
      ['OutlierMethod', opts.outMethod],
      ['OutlierMethod_Label', narrative.outLabel],
      ['OutlierWindow', opts.outWin],
      ['OutlierThreshold', opts.outThresh],
      ['OutlierPasses', opts.outPasses],
      ['OutlierFill', opts.outFill],
      ['MissingPolicy', opts.missing],
      ['MaxConsecutiveGap', opts.gapLimit ?? 'unlimited'],
      ['InputUnit', opts.xUnitIn],
      ['SortAscending', String(opts.sortAsc)],
      ['BackgroundMode', opts.bgMode],
      ['BackgroundMode_Label', narrative.bgLabel],
      ['BackgroundParam1', opts.bgMode === 'off' || opts.bgMode === 'colMin' ? '' : opts.bgVal],
      ['BackgroundParam2', MF.baseline.BASELINE_META[opts.bgMode]?.p2 ? opts.bgParam2 : ''],
      ['SmoothType', opts.smType],
      ['SmoothType_Label', narrative.smLabel],
      ['SmoothParam', opts.smParam],
      ['SmoothExtra', opts.sgOrder],
      ['CropX', opts.cropEnabled ? `${opts.cropMin}..${opts.cropMax}` : 'off'],
      ['ViewRangeX', `${$('viewXMin').value || 'auto'}..${$('viewXMax').value || 'auto'}`],
      ['ViewRangeY', `${$('viewYMin').value || 'auto'}..${$('viewYMax').value || 'auto'}`],
      ['ViewRangeZ', `${$('viewZMin').value || 'auto'}..${$('viewZMax').value || 'auto'}`]
    ];
    const gaps = [gapHeader];
    appendGaps(gaps, sheetTag, state);
    const dataCols = Array.from({ length: state.Yfilt.length + 1 }, (_, c) => c === 0 ? 'axis' : dataRole);
    const sheets = [
      { name: 'Processing_Params', rows: paramRows, headerRows: 1, tabRole: 'reference' },
      { name: 'Filtered_Data', rows: filtRows, headerRows: state.headerRows.length || 1, freezeAxis: true, tabRole: dataRole, columnRoles: dataCols },
      ...gapSheets(gaps),
      { name: 'Outlier_Summary', rows: outSummary, headerRows: 1, tabRole: 'support', columnRoles: outSummary[0].map((_, c) => c === 0 ? 'axis' : 'support') }
    ];
    if (hasBaseline) {
      const baseRows = [...state.headerRows];
      for (let i = 0; i < state.x.length; i++) {
        const row = [state.x[i]];
        for (let j = 0; j < state.Ybase.length; j++) {
          const v = state.Ybase[j]?.[i];
          row.push(Number.isFinite(v) ? v : '');
        }
        baseRows.push(row);
      }
      sheets.splice(2, 0, {
        name: 'Baseline_Curves',
        rows: baseRows,
        headerRows: state.headerRows.length || 1,
        freezeAxis: true,
        tabRole: 'baseline',
        columnRoles: Array.from({ length: state.Ybase.length + 1 }, (_, c) => c === 0 ? 'axis' : 'baseline')
      });
    }
    MF.io.downloadBlob(MF.io.buildXlsxBlob(sheets), outputName('filtered', 'xlsx'));
  }

  function exportPng() {
    if (!requireCurrentResult() || state.viewError) return;
    const c1 = $('canvasRaw'), c2 = $('canvasFilt'), cSlice = $('canvasSlice');
    const hasSlice = Boolean(cSlice && cSlice.width > 0 && cSlice.height > 0);
    const heatW = c1.width + c2.width + 24;
    const heatH = Math.max(c1.height, c2.height);
    const sliceH = hasSlice ? Math.round(cSlice.height * Math.min(1, (heatW - 16) / Math.max(1, cSlice.width))) : 0;
    const out = document.createElement('canvas');
    out.width = heatW;
    out.height = heatH + 62 + (hasSlice ? sliceH + 18 : 0);
    const ctx = out.getContext('2d');
    const theme = getComputedStyle(document.documentElement);
    ctx.fillStyle = theme.getPropertyValue('--plot-paper');
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.fillStyle = theme.getPropertyValue('--plot-ink');
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText('原始矩阵', 16, 22, c1.width - 12);
    ctx.fillText(state.rightMode === 'residual' ? '残差 · 原始 − 处理后' : '处理后矩阵', c1.width + 28, 22, c2.width - 12);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText($('rawRangeLabel').textContent, 16, 44, c1.width - 12);
    ctx.fillText($('filtRangeLabel').textContent, c1.width + 28, 44, c2.width - 12);
    const hover = state.hover;
    const sliceHover = state.sliceHover;
    state.hover = null;
    state.sliceHover = null;
    MF.renderer.renderHeatmaps(state, true);
    if (hasSlice) MF.renderer.renderSliceChart(state);
    ctx.drawImage(c1, 8, 54);
    ctx.drawImage(c2, c1.width + 16, 54);
    if (hasSlice) ctx.drawImage(cSlice, 8, heatH + 68, heatW - 16, sliceH);
    state.hover = hover;
    state.sliceHover = sliceHover;
    if (hover) MF.renderer.renderHeatmaps(state, true);
    if (sliceHover) MF.renderer.renderSliceChart(state);
    const name = outputName('2d_compare', 'png');
    out.toBlob(blob => { if (blob) MF.io.downloadBlob(blob, name); }, 'image/png');
  }

  function exportArchiveSnapshot() {
    if (!inputCtrl) return null;
    return {
      params: inputCtrl.readParams(),
      colormap: $('colormapSelect')?.value || 'viridis',
      autoRun: Boolean($('chkAutoRun')?.checked),
      sharedScale: Boolean($('chkSharedScale')?.checked),
      logScale: Boolean($('chkLogScale')?.checked),
      showOutliers: Boolean($('chkShowOutliers')?.checked)
    };
  }

  const rangeIds = ['viewXMin', 'viewXMax', 'viewYMin', 'viewYMax', 'viewZMin', 'viewZMax'];

  function buildProject() {
    if (!requireCurrentResult() || state.viewError) throw new Error('请先确认处理参数和显示范围，再保存项目。');
    const sheets = state.workbook
      ? state.workbook.sheetNames.map(name => ({ name, rows: state.workbook.readSheetRows(name) }))
      : [{ name: '', rows: state.rawRows }];
    return {
      app: 'PolarisView', type: 'polarisview_matrix_snapshot', schemaVersion: 1,
      version: window.parent?.POLARISVIEW_VERSION, savedAt: new Date().toISOString(),
      fileName: state.fileName, sourceFileName: state.sourceFileName, source: state.source,
      dataKind: state.dataKind, activeSheetName: state.activeSheetName, sheets,
      sheetDiagnostics: state.workbook?.sheetDiagnostics,
      ...exportArchiveSnapshot(),
      ranges: Object.fromEntries(rangeIds.map(id => [id, $(id).value])),
      pinnedCols: [...state.pinnedCols], selectedCol: state.selectedCol, selectedXIdx: state.selectedXIdx,
      sliceMode: state.sliceMode, rightMode: state.rightMode
    };
  }

  function restoreProject(snap) {
    const previous = inputCtrl.readParams();
    const rows = snap.sheets.find(sheet => sheet.name === snap.activeSheetName).rows;
    if (!hasSpectralRows(rows)) throw new Error('项目中缺少有效光谱数据。');
    for (const id of Object.keys(previous)) {
      const el = $(id), value = snap.params[id];
      if (typeof value !== typeof previous[id] ||
          (el.options && !Array.from(el.options).some(option => option.value === value)) ||
          (el.type === 'number' && value !== '' && !Number.isFinite(Number(value)))) {
        throw new Error('二维滤波项目参数无效：' + id);
      }
    }
    let result;
    try {
      inputCtrl.writeParams(snap.params, false);
      const opts = readEngineOptions();
      const background = MF.baseline.BASELINE_META[opts.bgMode];
      for (const id of Object.keys(previous)) {
        if ((id === 'bgVal' && !background?.p1) || (id === 'bgParam2' && !background?.p2)) continue;
        const el = $(id);
        if (el.type !== 'number' || el.disabled || id === 'colStart' || id === 'colEnd') continue;
        if ((el.value === '' && !el.dataset.optional) || el.validity.rangeOverflow || el.validity.rangeUnderflow ||
            (el.dataset.int && el.value && !Number.isInteger(el.valueAsNumber))) {
          throw new Error('滤波参数超出范围：' + id);
        }
      }
      result = MF.engine.processMatrix(rows, opts);
      if (result.error) throw new Error(result.error);
      if (snap.selectedXIdx >= result.x.length || [snap.selectedCol, ...snap.pinnedCols].some(j => j >= result.Yfilt.length)) {
        throw new Error('保存的切片位置已超出矩阵范围。');
      }
    } catch (error) {
      inputCtrl.writeParams(previous, false);
      throw error;
    }
    ++importRequest;
    ++processingTask;
    inputCtrl.cancelScheduledRun();
    const sheetMap = new Map(snap.sheets.map(sheet => [sheet.name, sheet.rows]));
    const workbook = snap.activeSheetName ? {
      sheetNames: [...sheetMap.keys()], readSheetRows: name => sheetMap.get(name) || [],
      sheetDiagnostics: snap.sheetDiagnostics
    } : null;
    Object.assign(state, {
      fileName: snap.fileName, sourceFileName: snap.sourceFileName, source: snap.source,
      dataKind: snap.dataKind, activeSheetName: snap.activeSheetName, rawRows: rows, workbook,
      _cropInitFor: snap.fileName
    });
    $('sheetSelect').replaceChildren(...snap.sheets.map(sheet => new Option(sheet.name || '文本数据', sheet.name)));
    $('sheetSelect').value = snap.activeSheetName;
    $('colStart').removeAttribute('max');
    $('colEnd').removeAttribute('max');
    $('sheetSelect').disabled = !workbook;
    $('btnAutoSuggest').disabled = false;
    $('fileStatus').textContent = '已从项目恢复原始矩阵并重新计算';
    $('fileStatus').dataset.error = 'false';
    clearXYZInputs();
    renderGroupTabs();
    restoreArchiveSnapshot(snap, false);
    for (const id of rangeIds) $(id).value = snap.ranges[id];
    setPhase('loaded');
    processCurrentMatrix(result);
    inputCtrl.resetHistory();
    state.pinnedCols = [...snap.pinnedCols];
    state.selectedCol = snap.selectedCol;
    state.selectedXIdx = snap.selectedXIdx;
    $('sliceColSelect').value = String(state.selectedCol);
    renderPinnedSlicesBar();
    $(snap.rightMode === 'residual' ? 'btnRightModeResid' : 'btnRightModeFilt').click();
    $(snap.sliceMode === 'y' ? 'btnSliceModeY' : 'btnSliceModeX').click();
  }

  function restoreArchiveSnapshot(snap, applyParams = true) {
    if (!snap || typeof snap !== 'object' || !inputCtrl) return false;
    if (applyParams && snap.params && typeof snap.params === 'object') inputCtrl.writeParams(snap.params);
    if (Array.from($('colormapSelect').options).some(option => option.value === snap.colormap)) {
      $('colormapSelect').value = snap.colormap;
    }
    if (snap.autoRun !== undefined && $('chkAutoRun')) $('chkAutoRun').checked = Boolean(snap.autoRun);
    if (snap.sharedScale !== undefined && $('chkSharedScale')) $('chkSharedScale').checked = Boolean(snap.sharedScale);
    if (snap.logScale !== undefined && $('chkLogScale')) $('chkLogScale').checked = Boolean(snap.logScale);
    if (snap.showOutliers !== undefined && $('chkShowOutliers')) $('chkShowOutliers').checked = Boolean(snap.showOutliers);
    syncRunButtonVisibility();
    if (applyParams && state.rawRows.length) runProcessing();
    return true;
  }

  const PINNED_SLICE_COLORS = ['#e11d48', '#059669', '#7c3aed', '#d97706'];

  function renderPinnedSlicesBar() {
    const bar = $('pinnedSlicesBar');
    const clearBtn = $('btnClearPinnedSlices');
    const pinBtn = $('btnPinSlice');
    if (!bar) return;
    const pinned = state.pinnedCols || [];
    if (clearBtn) clearBtn.hidden = pinned.length === 0;
    if (pinBtn) {
      const isPinned = pinned.includes(state.selectedCol);
      pinBtn.textContent = isPinned ? '取消固定' : '固定对比';
      pinBtn.classList.toggle('active', isPinned);
    }
    if (!pinned.length || !state.Ywork.length) {
      bar.hidden = true;
      bar.innerHTML = '';
      return;
    }
    bar.hidden = false;
    bar.innerHTML = pinned.map((colIdx, idx) => {
      const color = PINNED_SLICE_COLORS[idx % PINNED_SLICE_COLORS.length];
      const ang = state.angleLabels ? `${MF.renderer.formatNumber(state.yValues[colIdx], 5)}°` : `#${colIdx + 1}`;
      return `<button type="button" class="pinned-slice-pill" data-unpin="${colIdx}" title="点击移除该对比曲线"><span class="pinned-slice-dot" style="background:${color};"></span>对比 ${MF.io.xmlEsc(ang)} ×</button>`;
    }).join('');
    bar.querySelectorAll('[data-unpin]').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = Number(btn.dataset.unpin);
        state.pinnedCols = state.pinnedCols.filter(c => c !== target);
        renderPinnedSlicesBar();
        MF.renderer.renderSliceChart(state);
      });
    });
  }

  function bootstrap() {
    if (new URLSearchParams(location.search).get('embedded') === '1') {
      document.body.classList.add('is-embedded');
    }

    inputCtrl = MF.inputs.createInputController({
      state,
      runProcessing,
      renderPreview,
      clearXYZInputs,
      markPending: message => {
        ++processingTask;
        setPhase('pending', message || '结果仍显示上次计算。重新运行后可导出或交接。');
      }
    });
    inputCtrl.init();
    if (window.parent !== window) {
      document.addEventListener('keydown', event => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        const key = event.key.toLowerCase();
        const button = key === 'o' ? 'btnOpenProjectFile' : key === 's'
          ? (event.shiftKey ? 'btnSaveProjectAs' : 'btnSaveProjectArchive') : null;
        const target = button && window.parent.document.getElementById(button);
        if (target) {
          event.preventDefault();
          target.click();
        }
      });
    }

    const dz = $('dropzone'), fi = $('fileInput');
    $('btnChooseMatrix').addEventListener('click', () => fi.click());
    $('btnOpenMatrix').addEventListener('click', () => fi.click());
    for (const id of ['btnMatrixParameters', 'btnMatrixPreview']) {
      const button = $(id);
      button.addEventListener('click', () => {
        const pane = $(button.getAttribute('aria-controls'));
        pane.scrollIntoView({ block: 'start' });
        pane.focus({ preventScroll: true });
      });
    }
    for (const target of [dz, $('btnOpenMatrix')]) {
      target.addEventListener('dragover', event => { event.preventDefault(); target.classList.add('dragover'); });
      target.addEventListener('dragleave', () => target.classList.remove('dragover'));
      target.addEventListener('drop', event => {
        event.preventDefault();
        target.classList.remove('dragover');
        if (event.dataTransfer.files?.[0]) handleFile(event.dataTransfer.files[0]);
      });
    }
    fi.addEventListener('change', e => {
      if (e.target.files?.[0]) { handleFile(e.target.files[0]); e.target.value = ''; }
    });
    $('sheetSelect').addEventListener('change', () => {
      if (!state.workbook) return;
      switchToSheet($('sheetSelect').value);
    });
    $('btnExportAllGroupsXlsx')?.addEventListener('click', exportAllGroupsXlsx);
    $('btnDetectHeader').addEventListener('click', () => {
      if (!state.rawRows.length) { inputCtrl.toast('请先载入数据'); return; }
      detectHeaderRows(false);
      renderPreview();
      inputCtrl.commitChange(true);
    });
    $('btnDemo').addEventListener('click', loadDemoData);
    $('btnReplaceWithDemo').addEventListener('click', () => {
      if (window.confirm('载入示例将替换当前矩阵。继续吗？')) loadDemoData();
    });

    const syncColormapPreview = () => {
      const el = $('colormapPreview');
      if (el && MF.renderer.getColormapCssGradient) {
        el.style.background = MF.renderer.getColormapCssGradient($('colormapSelect').value);
      }
    };
    const VIEW_PREF_KEY = 'polarisview_matrix_filter_view_v1';
    try {
      const savedView = JSON.parse(localStorage.getItem(VIEW_PREF_KEY) || 'null');
      if (savedView?.colormap && $('colormapSelect')?.querySelector(`option[value="${savedView.colormap}"]`)) {
        $('colormapSelect').value = savedView.colormap;
      }
    } catch (_) {}
    syncColormapPreview();
    $('colormapSelect').addEventListener('change', () => {
      try { localStorage.setItem(VIEW_PREF_KEY, JSON.stringify({ colormap: $('colormapSelect').value })); } catch (_) {}
      syncColormapPreview();
      MF.renderer.renderHeatmaps(state);
    });
    ['chkSharedScale', 'chkLogScale', 'chkShowOutliers'].forEach(id => {
      $(id).addEventListener('change', () => MF.renderer.renderHeatmaps(state));
    });
    $('chkAutoRun')?.addEventListener('change', syncRunButtonVisibility);
    $('btnResetXYZ').addEventListener('click', () => {
      clearXYZInputs();
      if (state.Ywork.length) { MF.renderer.renderHeatmaps(state); MF.renderer.renderSliceChart(state); }
    });
    ['viewZMin', 'viewZMax'].forEach(id => {
      const clearContrast = () => {
        if (state.contrastEnhanced) {
          state.contrastSavedZ = null;
          setContrastEnhanced(false);
        }
      };
      $(id).addEventListener('input', clearContrast);
      $(id).addEventListener('change', clearContrast);
    });
    $('btnZPercentile').addEventListener('click', () => {
      if (!state.Yfilt.length) return;
      if (state.contrastEnhanced) {
        const saved = state.contrastSavedZ;
        state.contrastSavedZ = null;
        setContrastEnhanced(false);
        $('viewZMin').value = saved?.min ?? '';
        $('viewZMax').value = saved?.max ?? '';
        state.heatmapFrame = null;
        MF.renderer.renderHeatmaps(state);
        MF.renderer.renderSliceChart(state);
        return;
      }
      const { xIndices, yIndices, error } = MF.renderer.getViewSelection(state);
      if (error) return;
      const vals = [];
      for (let yi = 0; yi < yIndices.length; yi++) {
        const col = state.Yfilt[yIndices[yi]];
        for (let xi = 0; xi < xIndices.length; xi++) {
          const v = col[xIndices[xi]];
          if (Number.isFinite(v)) vals.push(v);
        }
      }
      if (vals.length < 4) return;
      vals.sort((a, b) => a - b);
      const lo = vals[Math.floor((vals.length - 1) * .02)];
      const hi = vals[Math.floor((vals.length - 1) * .98)];
      if (!(hi > lo)) { inputCtrl.toast('可见强度分位值相同，保留当前色标。'); return; }
      state.contrastSavedZ = { min: $('viewZMin').value, max: $('viewZMax').value };
      $('viewZMin').value = String(lo);
      $('viewZMax').value = String(hi);
      setContrastEnhanced(true);
      MF.renderer.renderHeatmaps(state);
      MF.renderer.renderSliceChart(state);
    });

    $('sliceColSelect').addEventListener('change', e => {
      state.selectedCol = Number(e.target.value) || 0;
      renderPinnedSlicesBar();
      MF.renderer.renderHeatmaps(state);
      MF.renderer.renderSliceChart(state);
    });
    $('btnPrevCol').addEventListener('click', () => {
      if (!state.Ywork.length) return;
      state.selectedCol = Math.max(0, state.selectedCol - 1);
      $('sliceColSelect').value = String(state.selectedCol);
      renderPinnedSlicesBar();
      MF.renderer.renderHeatmaps(state);
      MF.renderer.renderSliceChart(state);
    });
    $('btnNextCol').addEventListener('click', () => {
      if (!state.Ywork.length) return;
      state.selectedCol = Math.min(state.Ywork.length - 1, state.selectedCol + 1);
      $('sliceColSelect').value = String(state.selectedCol);
      renderPinnedSlicesBar();
      MF.renderer.renderHeatmaps(state);
      MF.renderer.renderSliceChart(state);
    });
    $('btnPinSlice')?.addEventListener('click', () => {
      if (!state.Ywork.length) return;
      const idx = state.selectedCol;
      if (state.pinnedCols.includes(idx)) {
        state.pinnedCols = state.pinnedCols.filter(c => c !== idx);
      } else {
        if (state.pinnedCols.length >= 4) {
          inputCtrl?.toast('最多同时固定 4 条对比光谱，请先移除一条。');
          return;
        }
        state.pinnedCols = [...state.pinnedCols, idx];
      }
      renderPinnedSlicesBar();
      MF.renderer.renderSliceChart(state);
    });
    $('btnClearPinnedSlices')?.addEventListener('click', () => {
      state.pinnedCols = [];
      renderPinnedSlicesBar();
      if (state.Ywork.length) MF.renderer.renderSliceChart(state);
    });

    $('btnExportCsv').addEventListener('click', exportCsv);
    $('btnExportXlsx').addEventListener('click', exportXlsx);
    $('btnExportPng').addEventListener('click', exportPng);
    $('btnSendToRaman')?.addEventListener('click', sendFilteredToRaman);
    $('btnSendToSingle')?.addEventListener('click', sendPeakProfileToSingle);
    for (const id of ['btnPullFromRaman', 'btnRefreshFromRaman']) $(id).addEventListener('click', () => pullFromRaman());

    $('btnRightModeFilt')?.addEventListener('click', () => {
      state.rightMode = 'filt';
      $('btnRightModeFilt').classList.add('active');
      $('btnRightModeResid').classList.remove('active');
      $('btnRightModeFilt').setAttribute('aria-pressed', 'true');
      $('btnRightModeResid').setAttribute('aria-pressed', 'false');
      if (state.Ywork.length) MF.renderer.renderHeatmaps(state);
    });
    $('btnRightModeResid')?.addEventListener('click', () => {
      state.rightMode = 'residual';
      $('btnRightModeResid').classList.add('active');
      $('btnRightModeFilt').classList.remove('active');
      $('btnRightModeFilt').setAttribute('aria-pressed', 'false');
      $('btnRightModeResid').setAttribute('aria-pressed', 'true');
      if (state.Ywork.length) MF.renderer.renderHeatmaps(state);
    });
    $('btnSliceModeX')?.addEventListener('click', () => {
      state.sliceMode = 'x';
      $('sliceCardTitle').textContent = '单列光谱';
      $('btnSliceModeX').classList.add('active');
      $('btnSliceModeY').classList.remove('active');
      $('btnSliceModeX').setAttribute('aria-pressed', 'true');
      $('btnSliceModeY').setAttribute('aria-pressed', 'false');
      if (state.Ywork.length) MF.renderer.renderSliceChart(state);
    });
    $('btnSliceModeY')?.addEventListener('click', () => {
      state.sliceMode = 'y';
      $('sliceCardTitle').textContent = '峰位剖面';
      $('btnSliceModeY').classList.add('active');
      $('btnSliceModeX').classList.remove('active');
      $('btnSliceModeX').setAttribute('aria-pressed', 'false');
      $('btnSliceModeY').setAttribute('aria-pressed', 'true');
      if (processedRows === state.rawRows) { MF.renderer.renderHeatmaps(state); MF.renderer.renderSliceChart(state); }
    });

    const onResize = () => {
      if (state.Ywork.length) { MF.renderer.renderHeatmaps(state); MF.renderer.renderSliceChart(state); }
    };
    window.addEventListener('resize', globalThis.PerfUtils?.rafThrottle ? globalThis.PerfUtils.rafThrottle(onResize) : onResize);

    // 监听 PolarisView 主题切换 (iframe 根元素 data-theme 属性变化)
    new MutationObserver(() => {
      if (state.Ywork.length) {
        MF.renderer.renderHeatmaps(state, true);
        MF.renderer.renderSliceChart(state);
      }
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    const resetZoom = () => {
      clearXYZInputs();
      if (state.Ywork.length) { MF.renderer.renderHeatmaps(state); MF.renderer.renderSliceChart(state); }
    };
    MF.renderer.bindHeatmapHover(state, $('canvasRaw'), 'raw', resetZoom);
    MF.renderer.bindHeatmapHover(state, $('canvasFilt'), 'filt', resetZoom);
    MF.renderer.bindSliceHover(state, $('canvasSlice'));
    if (document.body.classList.contains('is-embedded')) {
      onParentActivate();
      const pendingSnap = window.parent?.__pendingMatrixArchiveSnapshot;
      if (pendingSnap) {
        delete window.parent.__pendingMatrixArchiveSnapshot;
        restoreArchiveSnapshot(pendingSnap);
      }
    }
    MF.app.ready = true;
  }

  MF.app = {
    state, runProcessing, loadDemoData, acceptExternalMatrix,
    sendFilteredToRaman, sendPeakProfileToSingle, switchToSheet,
    exportAllGroupsXlsx, pullFromRaman, onParentActivate, syncParentExports,
    buildProject, restoreProject, exportArchiveSnapshot, restoreArchiveSnapshot, bootstrap
  };
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap);
    else bootstrap();
  }
})();
