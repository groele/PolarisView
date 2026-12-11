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
    rightMode: 'filt',
    sliceMode: 'x',
    dragZoom: null,
    hover: null,
    plotRects: { raw: null, filt: null },
    _cropInitFor: null
  };

  let inputCtrl = null;
  let importRequest = 0;
  let processedParams = null;
  let processedRows = null;
  let phase = 'empty';
  let processingTask = 0;

  const phaseLabels = { empty: '尚未载入', loading: '正在读取', loaded: '已载入', processing: '正在处理',
    pending: '参数待应用', ready: '结果已更新', error: '处理失败' };
  const resultControls = ['btnExportPng', 'btnExportCsv', 'btnExportXlsx', 'btnExportAllGroupsXlsx', 'btnSendToRaman', 'btnSendToSingle'];

  function processingKey() {
    const { chkShowBaseline, ...params } = inputCtrl.readParams();
    return JSON.stringify(params);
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
      X_UNIT_LABELS[unit], state.dataKind === 'simulation' ? '示例' : ''].filter(Boolean).join(' · ');
    $('matrixPhase').dataset.phase = next;
    $('matrixPhase').textContent = phaseLabels[next];
    $('dirtyNote').hidden = !detail;
    $('dirtyNote').textContent = detail;
    $('btnRun').disabled = !hasSource || next === 'loading' || next === 'processing';
    for (const id of resultControls) $(id).disabled = next !== 'ready' || !hasResult;
    if (next === 'ready' && hasResult) {
      $('btnSendToSingle').disabled = state.Yfilt.length < 3 || !hasOpticalAngles();
      $('btnExportPng').disabled = Boolean(state.viewError);
    }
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

  function clearXYZInputs() {
    ['viewXMin', 'viewXMax', 'viewYMin', 'viewYMax', 'viewZMin', 'viewZMax'].forEach(id => {
      if ($(id)) { $(id).value = ''; $(id).classList.remove('invalid'); }
    });
    if ($('axisMsg')) $('axisMsg').textContent = '';
    state.viewSelection = null;
    state.viewError = '';
    state.viewIndexBounds = null;
    state.heatmapFrame = null;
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
    if (q.nanCells > 0) warns.push(`含 ${q.nanCells} 个空值或非数值单元格，已插值填补`);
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

  const HC_EV_NM = 1239.841984332;
  const X_UNIT_LABELS = {
    ev: 'Photon_Energy (eV)',
    nm: 'Wavelength (nm)',
    cm: 'Raman_Shift (cm^-1)',
    abs_cm: 'Absolute_Wavenumber (cm^-1)'
  };

  function convertXValue(val, fromUnit, toUnit, laserNm) {
    if (!Number.isFinite(val) || toUnit === 'same' || fromUnit === toUnit) return val;
    const ex = Number.isFinite(laserNm) && laserNm > 0 ? laserNm : 532;
    let nm;
    if (fromUnit === 'nm') {
      nm = val;
    } else if (fromUnit === 'ev') {
      if (val <= 0) return NaN;
      nm = HC_EV_NM / val;
    } else if (fromUnit === 'abs_cm') {
      if (val <= 0) return NaN;
      nm = 1e7 / val;
    } else if (fromUnit === 'cm') {
      const nuEmit = 1e7 / ex - val;
      if (nuEmit <= 0) return NaN;
      nm = 1e7 / nuEmit;
    } else {
      return val;
    }
    if (!Number.isFinite(nm) || nm <= 0) return NaN;
    if (toUnit === 'nm') return nm;
    if (toUnit === 'ev') return HC_EV_NM / nm;
    if (toUnit === 'abs_cm') return 1e7 / nm;
    if (toUnit === 'cm') return 1e7 / ex - 1e7 / nm;
    return val;
  }

  function declaredXUnit(header) {
    const h0 = String(header || '').toLowerCase();
    if (/\bev\b|energy|能量/.test(h0)) return 'ev';
    if (/\bnm\b|wavelength|波长/.test(h0)) return 'nm';
    if (/abs.*(?:cm|wavenumber)|绝对波数/.test(h0)) return 'abs_cm';
    if (/cm|raman|shift|拉曼|波数/.test(h0)) return 'cm';
    return null;
  }

  function detectSourceXUnit(headerRows, dataRows) {
    const declared = declaredXUnit(headerRows?.[0]?.[0]);
    if (declared) return declared;
    const xs = [];
    for (let i = 0; i < Math.min(dataRows.length, 40); i++) {
      const v = Number(dataRows[i]?.[0]);
      if (Number.isFinite(v)) xs.push(v);
    }
    if (xs.length) {
      const mn = Math.min(...xs), mx = Math.max(...xs);
      if (mn > 0.2 && mx < 8) return 'ev';
      if (mn > 280 && mx < 2600 && (mx - mn) < 800) return 'nm';
    }
    return 'cm';
  }

  function onDatasetLoaded() {
    inputCtrl?.cancelScheduledRun();
    $('fileStatus').dataset.error = 'false';
    if (inputCtrl) inputCtrl.setSuppress(true);
    try {
      detectHeaderRows(true);
      const hRows = headerCount();
      const detectedUnit = detectSourceXUnit(state.rawRows.slice(0, hRows), state.rawRows.slice(hRows));
      if ($('xUnitIn')) $('xUnitIn').value = detectedUnit;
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

  function processCurrentMatrix() {
    if (state.rawRows.length < 3) { setPhase('error', '至少需要三行有效光谱数据。'); return; }
    const t0 = performance.now();
    const hRows = headerCount();
    const headerRowsAll = state.rawRows.slice(0, hRows);
    const dataRowsAll = state.rawRows.slice(hRows);
    const nColsAll = Math.max(headerRowsAll[0]?.length || 0, dataRowsAll[0]?.length || 0);
    if (nColsAll < 2) {
      setPhase('error', '数据列数不足。第 1 列应为 X，第 2 列起为强度。');
      return;
    }

    const nDataAll = nColsAll - 1;
    let cS = MF.renderer.parseOptNum('colStart');
    let cE = MF.renderer.parseOptNum('colEnd');
    cS = cS === null ? 1 : Math.max(1, Math.min(nDataAll, Math.round(cS)));
    cE = cE === null ? nDataAll : Math.max(1, Math.min(nDataAll, Math.round(cE)));
    if (cS > cE) [cS, cE] = [cE, cS];
    state.colRange = [cS, cE, nDataAll];

    const pick = r => {
      const o = [r?.[0] ?? ''];
      for (let c = cS; c <= cE; c++) o.push(r?.[c] ?? '');
      return o;
    };
    const headerRows = headerRowsAll.map(pick);
    const colMap = [];
    for (let c = cS; c <= cE; c++) colMap.push(c);

    const xUnitIn = $('xUnitIn')?.value || 'cm';
    const xUnitOut = $('xUnitOut')?.value || 'same';
    const xLaserNm = $('xExcitationNm').valueAsNumber;
    const doConvertX = xUnitOut !== 'same' && xUnitOut !== xUnitIn;
    if (doConvertX && (xUnitIn === 'cm' || xUnitOut === 'cm') && !(xLaserNm > 0)) {
      setPhase('error', '相对波数换算需要填写标定激发波长。');
      return;
    }

    let parsed = [];
    for (const r of dataRowsAll) {
      const rawX = Number(r[0]);
      if (r[0] === '' || r[0] === null || !Number.isFinite(rawX)) continue;
      const xv = doConvertX ? convertXValue(rawX, xUnitIn, xUnitOut, xLaserNm) : rawX;
      if (!Number.isFinite(xv)) continue;
      const ys = new Float64Array(colMap.length);
      for (let j = 0; j < colMap.length; j++) {
        const cell = r[colMap[j]];
        const v = (cell === '' || cell === null || cell === undefined) ? NaN : Number(cell);
        ys[j] = Number.isFinite(v) ? v : NaN;
      }
      parsed.push({ x: xv, ys });
    }
    if (!headerRows.length) headerRows.push([X_UNIT_LABELS[xUnitIn], ...colMap.map(c => `Spec_${c}`)]);
    if (doConvertX) {
      headerRows[0][0] = X_UNIT_LABELS[xUnitOut] || headerRows[0][0];
    }
    if (parsed.length < 3 || (doConvertX && parsed.length !== dataRowsAll.length)) {
      setPhase('error', '有效横轴点不足，或横轴换算会丢失数据行。请核对单位、激发波长和坐标。');
      return;
    }
    if ($('sortAsc').value === '1') parsed.sort((a, b) => a.x - b.x);

    // 质量诊断 (裁剪前)
    {
      let xmn = Infinity, xmx = -Infinity, nanCells = 0, dup = 0, descending = 0;
      for (let i = 0; i < parsed.length; i++) {
        const xv = parsed[i].x;
        if (xv < xmn) xmn = xv;
        if (xv > xmx) xmx = xv;
        for (let j = 0; j < parsed[i].ys.length; j++) if (!Number.isFinite(parsed[i].ys[j])) nanCells++;
        if (i > 0) {
          if (xv === parsed[i - 1].x) dup++;
          if (xv < parsed[i - 1].x) descending++;
        }
      }
      const steps = [];
      for (let i = 1; i < parsed.length; i++) steps.push(Math.abs(parsed[i].x - parsed[i - 1].x));
      const meanStep = steps.length ? steps.reduce((s, v) => s + v, 0) / steps.length : 0;
      const sdStep = steps.length ? Math.sqrt(steps.reduce((s, v) => s + (v - meanStep) ** 2, 0) / steps.length) : 0;
      state.xFullRange = [xmn, xmx];
      state.quality = {
        rows: parsed.length, skipped: dataRowsAll.length - parsed.length, nanCells,
        dup, descending, xmn, xmx, meanStep, cv: meanStep > 0 ? sdStep / meanStep : 0,
        cols: colMap.length, colsAll: nDataAll
      };
    }

    if ($('chkCropX').checked) {
      const lo = Math.min(Number($('cropMin').value), Number($('cropMax').value)) - 1e-9;
      const hi = Math.max(Number($('cropMin').value), Number($('cropMax').value)) + 1e-9;
      const cropped = parsed.filter(p => p.x >= lo && p.x <= hi);
      if (cropped.length < 3) { setPhase('error', '裁剪后至少需要三个有效横轴点。'); return; }
      parsed = cropped;
    }

    const nPts = parsed.length;
    const nSeries = colMap.length;
    const x = new Float64Array(nPts);
    for (let i = 0; i < nPts; i++) x[i] = parsed[i].x;

    const bgMode = $('bgMode').value;
    const bgVal = Number($('bgVal').value);
    const bgParam2 = Number($('bgParam2').value);
    const scalarBg = MF.baseline.computeScalarBackgrounds(parsed, nSeries, bgMode, bgVal);
    state.globalP1 = scalarBg.globalP1;
    const isCurveBg = MF.baseline.isCurveMode(bgMode);

    const outMethod = $('outlierMethod').value;
    const outWin = Number($('outlierWindow').value) || 7;
    const outThresh = Number($('outlierThresh').value) || 3.5;
    const outPasses = Math.max(1, Math.min(4, Number($('outlierPasses').value) || 1));
    const outFill = $('outlierFill').value;
    const smType = $('smoothType').value;
    const smParam = Number($('smoothParam').value) || 9;
    const sgOrder = Number($('sgOrder').value) || 3;

    const Ywork = [], Ydespiked = [], Ybase = [], Yfilt = [], Yresid = [], outlierMasks = [], outlierCounts = [];
    let totalOutliers = 0, sumSqResid = 0, totalCount = 0;

    for (let j = 0; j < nSeries; j++) {
      const col = new Float64Array(nPts);
      let finiteCount = 0;
      for (let i = 0; i < nPts; i++) {
        const v = parsed[i].ys[j];
        col[i] = v;
        if (Number.isFinite(v)) finiteCount++;
      }
      Ywork.push(col);
      if (finiteCount < 3) {
        Ydespiked.push(Float64Array.from(col));
        Ybase.push(null);
        Yfilt.push(Float64Array.from(col));
        Yresid.push(Float64Array.from(col, value => Number.isFinite(value) ? 0 : NaN));
        outlierMasks.push(new Uint8Array(nPts));
        outlierCounts.push(0);
        continue;
      }

      // 1. 填补 NaN + 逐列异常值剔除
      const nanMask = new Uint8Array(nPts);
      for (let i = 0; i < nPts; i++) if (!Number.isFinite(col[i])) nanMask[i] = 1;
      let clean = MF.outliers.fillMaskedValues(x, col, nanMask, outFill);
      const totalMask = new Uint8Array(nPts);
      for (let pass = 0; pass < outPasses; pass++) {
        const mPass = MF.outliers.detectOutliersColumn(clean, outMethod, outWin, outThresh);
        let hit = 0;
        for (let i = 0; i < nPts; i++) if (mPass[i]) { totalMask[i] = 1; hit++; }
        if (!hit) break;
        clean = MF.outliers.fillMaskedValues(x, clean, mPass, outFill);
      }
      let cOut = 0;
      for (let i = 0; i < nPts; i++) if (totalMask[i]) cOut++;
      totalOutliers += cOut;

      // 2. 多算法背景基线扣除
      let baseCurve = null;
      let bgSubtracted = clean;
      if (isCurveBg) {
        baseCurve = MF.baseline.estimateBaselineCurve(clean, x, bgMode, bgVal, bgParam2);
        if (baseCurve) {
          bgSubtracted = new Float64Array(nPts);
          for (let i = 0; i < nPts; i++) bgSubtracted[i] = clean[i] - baseCurve[i];
        }
      } else if (bgMode !== 'off') {
        const off = scalarBg.offsets[j];
        baseCurve = new Float64Array(nPts).fill(off);
        bgSubtracted = new Float64Array(nPts);
        for (let i = 0; i < nPts; i++) bgSubtracted[i] = clean[i] - off;
      }

      // 3. 逐列平滑滤波
      const filt = MF.smoothing.smoothColumn(bgSubtracted, x, smType, smParam, sgOrder);
      for (let i = 0; i < nPts; i++) {
        const d = bgSubtracted[i] - filt[i];
        if (Number.isFinite(d)) { sumSqResid += d * d; totalCount++; }
      }

      const resid = new Float64Array(nPts);
      for (let i = 0; i < nPts; i++) resid[i] = Number.isFinite(col[i]) && Number.isFinite(filt[i]) ? (col[i] - filt[i]) : NaN;

      Ydespiked.push(clean);
      Ybase.push(baseCurve);
      Yfilt.push(filt);
      Yresid.push(resid);
      outlierMasks.push(totalMask);
      outlierCounts.push(cOut);
    }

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
    if (!state.selectedXIdx || state.selectedXIdx >= nPts) {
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
    $('kpiRms').textContent = totalCount ? MF.renderer.formatNumber(Math.sqrt(sumSqResid / totalCount), 5) : '—';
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
    renderQuality();
    renderPreview();
    if (inputCtrl) {
      inputCtrl.updateBgUi(false);
      inputCtrl.updateCropUi();
      if (!$('chkCropX').checked && state.xFullRange && state._cropInitFor !== state.fileName) {
        $('cropMin').value = String(Number(state.xFullRange[0].toPrecision(6)));
        $('cropMax').value = String(Number(state.xFullRange[1].toPrecision(6)));
        state._cropInitFor = state.fileName;
      }
      inputCtrl.validateCrossFields();
      inputCtrl.setLastCommitted();
      processedParams = processingKey();
    }
    processedRows = state.rawRows;
    state.xUnitLabel = X_UNIT_LABELS[xUnitOut === 'same' ? xUnitIn : xUnitOut];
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
    if (nextUnit && previousUnit !== nextUnit) {
      $('xUnitIn').value = nextUnit;
      $('chkCropX').checked = false;
      state._cropInitFor = null;
      inputCtrl?.refreshDependentUi();
    }
    state.activeSheetName = sheetName;
    if ($('sheetSelect')) $('sheetSelect').value = sheetName;
    state.rawRows = rows;
    clearXYZInputs();
    detectHeaderRows(true);
    renderGroupTabs();
    runProcessing();
  }

  function processRowsWithCurrentParams(rawRows) {
    const hRows = headerCount();
    const headerRowsAll = rawRows.slice(0, hRows);
    const dataRowsAll = rawRows.slice(hRows);
    const nColsAll = Math.max(headerRowsAll[0]?.length || 0, dataRowsAll[0]?.length || 0);
    if (nColsAll < 2) return null;

    const nDataAll = nColsAll - 1;
    let cS = MF.renderer.parseOptNum('colStart');
    let cE = MF.renderer.parseOptNum('colEnd');
    cS = cS === null ? 1 : Math.max(1, Math.min(nDataAll, Math.round(cS)));
    cE = cE === null ? nDataAll : Math.max(1, Math.min(nDataAll, Math.round(cE)));
    if (cS > cE) [cS, cE] = [cE, cS];
    const colMap = [];
    for (let c = cS; c <= cE; c++) colMap.push(c);
    const headerRows = headerRowsAll.map(r => {
      const o = [r?.[0] ?? ''];
      for (const c of colMap) o.push(r?.[c] ?? '');
      return o;
    });

    const xUnitIn = $('xUnitIn')?.value || 'cm';
    const xUnitOut = $('xUnitOut')?.value || 'same';
    const xLaserNm = $('xExcitationNm').valueAsNumber;
    const doConvertX = xUnitOut !== 'same' && xUnitOut !== xUnitIn;
    if (doConvertX && (xUnitIn === 'cm' || xUnitOut === 'cm') && !(xLaserNm > 0)) return null;

    let parsed = [];
    for (const r of dataRowsAll) {
      const rawX = Number(r[0]);
      if (r[0] === '' || r[0] === null || !Number.isFinite(rawX)) continue;
      const xv = doConvertX ? convertXValue(rawX, xUnitIn, xUnitOut, xLaserNm) : rawX;
      if (!Number.isFinite(xv)) continue;
      const ys = new Float64Array(colMap.length);
      for (let j = 0; j < colMap.length; j++) {
        const cell = r[colMap[j]];
        const v = (cell === '' || cell === null || cell === undefined) ? NaN : Number(cell);
        ys[j] = Number.isFinite(v) ? v : NaN;
      }
      parsed.push({ x: xv, ys });
    }
    if (parsed.length < 3 || (doConvertX && parsed.length !== dataRowsAll.length)) return null;
    if (!headerRows.length) headerRows.push([X_UNIT_LABELS[xUnitIn], ...colMap.map(c => 'Spec_' + c)]);
    if (doConvertX) {
      headerRows[0][0] = X_UNIT_LABELS[xUnitOut] || headerRows[0][0];
    }
    if ($('sortAsc').value === '1') parsed.sort((a, b) => a.x - b.x);
    if ($('chkCropX').checked) {
      const lo = Math.min(Number($('cropMin').value), Number($('cropMax').value)) - 1e-9;
      const hi = Math.max(Number($('cropMin').value), Number($('cropMax').value)) + 1e-9;
      const cropped = parsed.filter(p => p.x >= lo && p.x <= hi);
      if (cropped.length < 3) return null;
      parsed = cropped;
    }

    const nPts = parsed.length;
    const nSeries = colMap.length;
    const x = new Float64Array(nPts);
    for (let i = 0; i < nPts; i++) x[i] = parsed[i].x;

    const bgMode = $('bgMode').value;
    const bgVal = Number($('bgVal').value);
    const bgParam2 = Number($('bgParam2').value);
    const scalarBg = MF.baseline.computeScalarBackgrounds(parsed, nSeries, bgMode, bgVal);
    const isCurveBg = MF.baseline.isCurveMode(bgMode);
    const outMethod = $('outlierMethod').value;
    const outWin = Number($('outlierWindow').value) || 7;
    const outThresh = Number($('outlierThresh').value) || 3.5;
    const outPasses = Math.max(1, Math.min(4, Number($('outlierPasses').value) || 1));
    const outFill = $('outlierFill').value;
    const smType = $('smoothType').value;
    const smParam = Number($('smoothParam').value) || 9;
    const sgOrder = Number($('sgOrder').value) || 3;

    const Yfilt = [], outlierCounts = [];
    for (let j = 0; j < nSeries; j++) {
      const col = new Float64Array(nPts);
      let finiteCount = 0;
      for (let i = 0; i < nPts; i++) {
        col[i] = parsed[i].ys[j];
        if (Number.isFinite(col[i])) finiteCount++;
      }
      if (finiteCount < 3) {
        Yfilt.push(Float64Array.from(col));
        outlierCounts.push(0);
        continue;
      }
      const nanMask = new Uint8Array(nPts);
      for (let i = 0; i < nPts; i++) if (!Number.isFinite(col[i])) nanMask[i] = 1;
      let clean = MF.outliers.fillMaskedValues(x, col, nanMask, outFill);
      const totalMask = new Uint8Array(nPts);
      for (let pass = 0; pass < outPasses; pass++) {
        const mPass = MF.outliers.detectOutliersColumn(clean, outMethod, outWin, outThresh);
        let hit = 0;
        for (let i = 0; i < nPts; i++) if (mPass[i]) { totalMask[i] = 1; hit++; }
        if (!hit) break;
        clean = MF.outliers.fillMaskedValues(x, clean, mPass, outFill);
      }
      let cOut = 0;
      for (let i = 0; i < nPts; i++) if (totalMask[i]) cOut++;
      let bgSubtracted = clean;
      if (isCurveBg) {
        const baseCurve = MF.baseline.estimateBaselineCurve(clean, x, bgMode, bgVal, bgParam2);
        if (baseCurve) {
          bgSubtracted = new Float64Array(nPts);
          for (let i = 0; i < nPts; i++) bgSubtracted[i] = clean[i] - baseCurve[i];
        }
      } else if (bgMode !== 'off') {
        const off = scalarBg.offsets[j];
        bgSubtracted = new Float64Array(nPts);
        for (let i = 0; i < nPts; i++) bgSubtracted[i] = clean[i] - off;
      }
      Yfilt.push(MF.smoothing.smoothColumn(bgSubtracted, x, smType, smParam, sgOrder));
      outlierCounts.push(cOut);
    }
    return { headerRows, x, Yfilt, outlierCounts };
  }

  function exportAllGroupsXlsx() {
    if (!requireCurrentResult()) return;
    if (!state.workbook || state.groupSheetNames.length < 2) {
      exportXlsx();
      return;
    }
    const sheets = [];
    const outSummary = [['SheetName', 'ColIndex', 'HeaderRow1', 'HeaderRow2', 'OutlierCount', 'OutlierPercent']];
    const units = new Set(state.groupSheetNames.map(name => declaredXUnit(state.workbook.readSheetRows(name)[0]?.[0])).filter(Boolean));
    if (units.size > 1) {
      inputCtrl?.toast('各工作表的横轴单位不同。请逐组处理或先统一单位。');
      return;
    }
    for (const shName of state.groupSheetNames) {
      const rows = state.workbook.readSheetRows(shName);
      const res = processRowsWithCurrentParams(rows);
      if (!res) {
        inputCtrl?.toast('无法用当前参数处理工作表 ' + shName + '，没有导出部分结果。');
        return;
      }
      const outRows = [...res.headerRows];
      for (let i = 0; i < res.x.length; i++) {
        const row = [res.x[i]];
        for (let j = 0; j < res.Yfilt.length; j++) row.push(Number.isFinite(res.Yfilt[j][i]) ? res.Yfilt[j][i] : '');
        outRows.push(row);
      }
      sheets.push({ name: shName, rows: outRows });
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
    if (!sheets.length) return;
    const paramRows = [
      ['Parameter', 'Value'],
      ['InputFile', state.fileName],
      ['ProcessedGroupSheets', state.groupSheetNames.join(', ')],
      ['XUnitConversion', ($('xUnitOut').value === 'same' || $('xUnitOut').value === $('xUnitIn').value) ? 'none' : `${$('xUnitIn').value} -> ${$('xUnitOut').value} (laser=${$('xExcitationNm').value}nm)`],
      ['OutlierMethod', $('outlierMethod').value],
      ['OutlierWindow', $('outlierWindow').value],
      ['OutlierThreshold', $('outlierThresh').value],
      ['OutlierPasses', $('outlierPasses').value],
      ['OutlierFill', $('outlierFill').value],
      ['BackgroundMode', $('bgMode').value],
      ['BackgroundParam1', $('bgMode').value === 'off' || $('bgMode').value === 'colMin' ? '' : $('bgVal').value],
      ['BackgroundParam2', MF.baseline.BASELINE_META[$('bgMode').value]?.p2 ? $('bgParam2').value : ''],
      ['SmoothType', $('smoothType').value],
      ['SmoothParam', $('smoothParam').value],
      ['SmoothExtra', $('sgOrder').value],
      ['CropX', $('chkCropX').checked ? `${$('cropMin').value}..${$('cropMax').value}` : 'off']
    ];
    sheets.push({ name: 'Outlier_Summary', rows: outSummary });
    sheets.push({ name: 'Processing_Params', rows: paramRows });
    MF.io.downloadBlob(MF.io.buildXlsxBlob(sheets), ExportNames.file(state.sourceFileName || state.fileName,
      'all_groups_filtered', 'xlsx', { simulated: state.dataKind === 'simulation' }));
    if (inputCtrl) inputCtrl.toast(`已批量滤波并导出 ${state.groupSheetNames.length} 个 Group 工作表`);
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
          if (/metadata|notes|params|summary/i.test(name)) continue;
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
      state.dataKind = 'derived';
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

  function exportXlsx() {
    if (!requireCurrentResult()) return;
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
    const paramRows = [
      ['Parameter', 'Value'],
      ['InputFile', state.fileName],
      ['SourceFile', state.sourceFileName],
      ['SourceSheet', state.activeSheetName],
      ['Source_SHA256', state.source?.sources?.length === 1 ? state.source.sources[0].sha256 || '' : ''],
      ['HeaderRows', state.headerRows.length],
      ['Points', state.x.length],
      ['Columns', state.Yfilt.length],
      ['DataColumns', state.colRange ? `${state.colRange[0]}..${state.colRange[1]} of ${state.colRange[2]}` : 'all'],
      ['XUnitConversion', ($('xUnitOut').value === 'same' || $('xUnitOut').value === $('xUnitIn').value) ? 'none' : `${$('xUnitIn').value} -> ${$('xUnitOut').value} (laser=${$('xExcitationNm').value}nm)`],
      ['OutlierMethod', $('outlierMethod').value],
      ['OutlierWindow', $('outlierWindow').value],
      ['OutlierThreshold', $('outlierThresh').value],
      ['OutlierPasses', $('outlierPasses').value],
      ['OutlierFill', $('outlierFill').value],
      ['BackgroundMode', $('bgMode').value],
      ['BackgroundParam1', $('bgMode').value === 'off' || $('bgMode').value === 'colMin' ? '' : $('bgVal').value],
      ['BackgroundParam2', MF.baseline.BASELINE_META[$('bgMode').value]?.p2 ? $('bgParam2').value : ''],
      ['SmoothType', $('smoothType').value],
      ['SmoothParam', $('smoothParam').value],
      ['SmoothExtra', $('sgOrder').value],
      ['CropX', $('chkCropX').checked ? `${$('cropMin').value}..${$('cropMax').value}` : 'off'],
      ['ViewRangeX', `${$('viewXMin').value || 'auto'}..${$('viewXMax').value || 'auto'}`],
      ['ViewRangeY', `${$('viewYMin').value || 'auto'}..${$('viewYMax').value || 'auto'}`],
      ['ViewRangeZ', `${$('viewZMin').value || 'auto'}..${$('viewZMax').value || 'auto'}`]
    ];
    const sheets = [
      { name: 'Filtered_Data', rows: filtRows },
      { name: 'Outlier_Summary', rows: outSummary },
      { name: 'Processing_Params', rows: paramRows }
    ];
    if (state.Ybase.some(b => b !== null)) {
      const baseRows = [...state.headerRows];
      for (let i = 0; i < state.x.length; i++) {
        const row = [state.x[i]];
        for (let j = 0; j < state.Ybase.length; j++) {
          const v = state.Ybase[j]?.[i];
          row.push(Number.isFinite(v) ? v : '');
        }
        baseRows.push(row);
      }
      sheets.splice(1, 0, { name: 'Baseline_Curves', rows: baseRows });
    }
    MF.io.downloadBlob(MF.io.buildXlsxBlob(sheets), outputName('filtered', 'xlsx'));
  }

  function exportPng() {
    if (!requireCurrentResult() || state.viewError) return;
    const c1 = $('canvasRaw'), c2 = $('canvasFilt');
    const out = document.createElement('canvas');
    out.width = c1.width + c2.width + 24;
    out.height = Math.max(c1.height, c2.height) + 62;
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
    state.hover = null;
    MF.renderer.renderHeatmaps(state, true);
    ctx.drawImage(c1, 8, 54);
    ctx.drawImage(c2, c1.width + 16, 54);
    state.hover = hover;
    if (hover) MF.renderer.renderHeatmaps(state, true);
    const name = outputName('2d_compare', 'png');
    out.toBlob(blob => { if (blob) MF.io.downloadBlob(blob, name); }, 'image/png');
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

    ['colormapSelect', 'chkSharedScale', 'chkLogScale', 'chkShowOutliers'].forEach(id => {
      $(id).addEventListener('change', () => MF.renderer.renderHeatmaps(state));
    });
    $('btnResetXYZ').addEventListener('click', () => {
      clearXYZInputs();
      if (state.Ywork.length) { MF.renderer.renderHeatmaps(state); MF.renderer.renderSliceChart(state); }
    });
    $('btnZPercentile').addEventListener('click', () => {
      if (!state.Yfilt.length) return;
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
      $('viewZMin').value = String(lo);
      $('viewZMax').value = String(hi);
      MF.renderer.renderHeatmaps(state);
      MF.renderer.renderSliceChart(state);
    });

    $('sliceColSelect').addEventListener('change', e => {
      state.selectedCol = Number(e.target.value) || 0;
      MF.renderer.renderHeatmaps(state);
      MF.renderer.renderSliceChart(state);
    });
    $('btnPrevCol').addEventListener('click', () => {
      if (!state.Ywork.length) return;
      state.selectedCol = Math.max(0, state.selectedCol - 1);
      $('sliceColSelect').value = String(state.selectedCol);
      MF.renderer.renderHeatmaps(state);
      MF.renderer.renderSliceChart(state);
    });
    $('btnNextCol').addEventListener('click', () => {
      if (!state.Ywork.length) return;
      state.selectedCol = Math.min(state.Ywork.length - 1, state.selectedCol + 1);
      $('sliceColSelect').value = String(state.selectedCol);
      MF.renderer.renderHeatmaps(state);
      MF.renderer.renderSliceChart(state);
    });

    $('btnExportCsv').addEventListener('click', exportCsv);
    $('btnExportXlsx').addEventListener('click', exportXlsx);
    $('btnExportPng').addEventListener('click', exportPng);
    $('btnSendToRaman')?.addEventListener('click', sendFilteredToRaman);
    $('btnSendToSingle')?.addEventListener('click', sendPeakProfileToSingle);
    for (const id of ['btnPullFromRaman', 'btnRefreshFromRaman']) $(id).addEventListener('click', () => pullFromRaman());
    const outputMenu = document.querySelector('.output-menu');
    outputMenu.addEventListener('click', event => { if (event.target.closest('button:not(:disabled)')) outputMenu.open = false; });
    outputMenu.addEventListener('keydown', event => {
      if (event.key === 'Escape') { outputMenu.open = false; outputMenu.querySelector('summary').focus(); }
    });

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

    window.addEventListener('resize', () => {
      if (state.Ywork.length) { MF.renderer.renderHeatmaps(state); MF.renderer.renderSliceChart(state); }
    });

    // 监听 PolarisView 主题切换 (iframe 根元素 data-theme 属性变化)
    new MutationObserver(() => {
      if (state.Ywork.length) MF.renderer.renderSliceChart(state);
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    const resetZoom = () => {
      clearXYZInputs();
      if (state.Ywork.length) { MF.renderer.renderHeatmaps(state); MF.renderer.renderSliceChart(state); }
    };
    MF.renderer.bindHeatmapHover(state, $('canvasRaw'), 'raw', resetZoom);
    MF.renderer.bindHeatmapHover(state, $('canvasFilt'), 'filt', resetZoom);
    if (document.body.classList.contains('is-embedded')) {
      onParentActivate();
    }
    MF.app.ready = true;
  }

  MF.app = {
    state, runProcessing, loadDemoData, acceptExternalMatrix,
    sendFilteredToRaman, sendPeakProfileToSingle, switchToSheet,
    exportAllGroupsXlsx, pullFromRaman, onParentActivate, bootstrap
  };
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap);
    else bootstrap();
  }
})();
