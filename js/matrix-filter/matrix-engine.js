(() => {
  'use strict';

  const MF = (globalThis.MatrixFilter = globalThis.MatrixFilter || {});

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
    if (/\b(?:mev|kev|μm|um|pixel|pixels)\b|像素/.test(h0)) return null;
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

  // Per-dataset stage cache keyed weakly by rawRows reference so editing
  // smoothing does not re-run outlier detection or iterative baseline fitting.
  const stageCache = new WeakMap();

  function getOrCreateCache(rawRows) {
    let entry = stageCache.get(rawRows);
    if (!entry) {
      entry = { stage1Key: '', stage1: null, stage2Key: '', stage2: null };
      stageCache.set(rawRows, entry);
    }
    return entry;
  }

  function runStage1(rawRows, opts) {
    if (!Array.isArray(rawRows) || rawRows.length < 3) {
      return { error: '至少需要三行有效光谱数据。' };
    }
    const hRows = opts.headerRows;
    const headerRowsAll = rawRows.slice(0, hRows);
    const dataRowsAll = rawRows.slice(hRows);
    const nColsAll = rawRows.reduce((width, row) => Math.max(width, row.length), 0);

    const shortRows = dataRowsAll.filter(row => row.length < nColsAll).length;
    if (nColsAll < 2) {
      return { error: '数据列数不足。第 1 列应为 X，第 2 列起为强度。' };
    }

    const nDataAll = nColsAll - 1;
    let cS = opts.colStart === null ? 1 : Math.max(1, Math.min(nDataAll, Math.round(opts.colStart)));
    let cE = opts.colEnd === null ? nDataAll : Math.max(1, Math.min(nDataAll, Math.round(opts.colEnd)));
    if (cS > cE) [cS, cE] = [cE, cS];
    const colRange = [cS, cE, nDataAll];

    const colMap = [];
    for (let c = cS; c <= cE; c++) colMap.push(c);
    const headerRows = headerRowsAll.map(r => {
      const o = [r?.[0] ?? ''];
      for (let k = 0; k < colMap.length; k++) o.push(r?.[colMap[k]] ?? '');
      return o;
    });

    const xUnitIn = opts.xUnitIn;
    if (!Object.hasOwn(X_UNIT_LABELS, xUnitIn)) return { error: '请在「原始 X 单位」中确认光谱轴单位。' };
    const xUnitOut = opts.xUnitOut || 'same';
    const xLaserNm = opts.xLaserNm;
    const doConvertX = xUnitOut !== 'same' && xUnitOut !== xUnitIn;
    if (doConvertX && (xUnitIn === 'cm' || xUnitOut === 'cm') && !(xLaserNm > 0)) {
      return { error: '相对波数换算需要填写标定激发波长。' };
    }

    let parsed = [];
    for (let ri = 0; ri < dataRowsAll.length; ri++) {
      const r = dataRowsAll[ri];
      const rawX = Number(r[0]);
      if (!String(r[0] ?? '').trim() || !Number.isFinite(rawX)) continue;
      const xv = doConvertX ? convertXValue(rawX, xUnitIn, xUnitOut, xLaserNm) : rawX;
      if (!Number.isFinite(xv)) continue;
      const ys = new Float64Array(colMap.length);
      for (let j = 0; j < colMap.length; j++) {
        const cell = r[colMap[j]];
        const v = (!String(cell ?? '').trim()) ? NaN : Number(cell);
        ys[j] = Number.isFinite(v) ? v : NaN;
      }
      parsed.push({ x: xv, ys });
    }
    if (!headerRows.length) headerRows.push([X_UNIT_LABELS[xUnitIn], ...colMap.map(c => `Spec_${c}`)]);
    if (doConvertX || declaredXUnit(headerRows[0][0]) !== xUnitIn) {
      headerRows[0][0] = X_UNIT_LABELS[doConvertX ? xUnitOut : xUnitIn];
    }
    if (parsed.length < 3 || (doConvertX && parsed.length !== dataRowsAll.length)) {
      return { error: '有效横轴点不足，或横轴换算会丢失数据行。请核对单位、激发波长和坐标。' };
    }
    if (opts.sortAsc) parsed.sort((a, b) => a.x - b.x);

    let xmn = Infinity, xmx = -Infinity, nanCells = 0, dup = 0, descending = 0;
    let stepSum = 0, stepSqSum = 0;
    const stepCount = Math.max(0, parsed.length - 1);
    for (let i = 0; i < parsed.length; i++) {
      const xv = parsed[i].x;
      if (xv < xmn) xmn = xv;
      if (xv > xmx) xmx = xv;
      const ys = parsed[i].ys;
      for (let j = 0; j < ys.length; j++) if (!Number.isFinite(ys[j])) nanCells++;
      if (i > 0) {
        const dx = xv - parsed[i - 1].x;
        if (dx === 0) dup++;
        if (dx < 0) descending++;
        const adx = Math.abs(dx);
        stepSum += adx;
        stepSqSum += adx * adx;
      }
    }
    const meanStep = stepCount ? stepSum / stepCount : 0;
    const varStep = stepCount ? Math.max(0, stepSqSum / stepCount - meanStep * meanStep) : 0;
    const sdStep = Math.sqrt(varStep);
    const xFullRange = [xmn, xmx];
    const quality = {
      rows: parsed.length,
      skipped: dataRowsAll.length - parsed.length,
      nanCells, shortRows, filled: 0, retained: 0,
      dup,
      descending,
      xmn,
      xmx,
      meanStep,
      cv: meanStep > 0 ? sdStep / meanStep : 0,
      cols: colMap.length,
      colsAll: nDataAll
    };

    if (opts.cropEnabled) {
      if (![opts.cropMin, opts.cropMax].every(Number.isFinite)) return { error: '请填写有效的裁剪上下限。' };
      const lo = Math.min(opts.cropMin, opts.cropMax);
      const hi = Math.max(opts.cropMin, opts.cropMax);
      const cropped = parsed.filter(p => p.x >= lo && p.x <= hi);
      if (cropped.length < 3) return { error: '裁剪后至少需要三个有效横轴点。' };
      parsed = cropped;
    }

    const nPts = parsed.length;
    const nSeries = colMap.length;
    const x = new Float64Array(nPts);
    for (let i = 0; i < nPts; i++) x[i] = parsed[i].x;

    const Ywork = new Array(nSeries);
    const Ydespiked = new Array(nSeries);
    const outlierMasks = new Array(nSeries);
    const outlierCounts = new Array(nSeries);
    const validCols = new Uint8Array(nSeries);
    const preserve = !opts.missing || opts.missing === 'keep';
    const rawOnly = opts.outMethod === 'none' && opts.bgMode === 'off' && opts.smType === 'none';
    let totalOutliers = 0;

    for (let j = 0; j < nSeries; j++) {
      const col = new Float64Array(nPts);
      let finiteCount = 0;
      for (let i = 0; i < nPts; i++) {
        const v = parsed[i].ys[j];
        col[i] = v;
        if (Number.isFinite(v)) finiteCount++;
      }
      Ywork[j] = col;
      const gaps = nPts - finiteCount;
      if (finiteCount < 3 || (gaps && preserve && rawOnly)) {
        quality.retained += gaps;
        Ydespiked[j] = Float64Array.from(col);
        outlierMasks[j] = new Uint8Array(nPts);
        outlierCounts[j] = 0;
        validCols[j] = 0;
        continue;
      }
      validCols[j] = 1;
      const nanMask = new Uint8Array(nPts);
      let consecutive = 0;
      for (let i = 0; i < nPts; i++) {
        if (Number.isFinite(col[i])) {
          consecutive = 0;
          continue;
        }
        nanMask[i] = 1;
        consecutive++;
        if (opts.gapLimit && consecutive > opts.gapLimit) {
          return { error: `第 ${colMap[j]} 条光谱的连续缺失超过 ${opts.gapLimit} 点，已暂停处理。请核查原始数据。` };
        }
      }
      if (preserve) quality.retained += gaps;
      else quality.filled += gaps;
      let clean = MF.outliers.fillMaskedValues(x, col, nanMask, preserve ? 'linear' : opts.missing);
      const totalMask = new Uint8Array(nPts);
      for (let pass = 0; pass < opts.outPasses; pass++) {
        const mPass = MF.outliers.detectOutliersColumn(clean, opts.outMethod, opts.outWin, opts.outThresh);
        let hit = 0;
        for (let i = 0; i < nPts; i++) {
          if (nanMask[i]) mPass[i] = 0;
          if (mPass[i]) { totalMask[i] = 1; hit++; }
        }
        if (!hit) break;
        clean = MF.outliers.fillMaskedValues(x, clean, mPass, opts.outFill);
      }
      let cOut = 0;
      for (let i = 0; i < nPts; i++) if (totalMask[i]) cOut++;
      totalOutliers += cOut;
      Ydespiked[j] = clean;
      outlierMasks[j] = totalMask;
      outlierCounts[j] = cOut;
    }

    return {
      error: '',
      parsed,
      headerRows,
      colRange,
      xFullRange,
      quality,
      x,
      Ywork,
      Ydespiked,
      outlierMasks,
      outlierCounts,
      validCols,
      totalOutliers,
      xUnitLabel: X_UNIT_LABELS[xUnitOut === 'same' ? xUnitIn : xUnitOut]
    };
  }

  function runStage2(s1, opts) {
    const nPts = s1.x.length;
    const nSeries = s1.Ywork.length;
    const scalarBg = MF.baseline.computeScalarBackgrounds(s1.parsed, nSeries, opts.bgMode, opts.bgVal);
    const isCurveBg = MF.baseline.isCurveMode(opts.bgMode);
    const Ybase = new Array(nSeries);
    const YbgSub = new Array(nSeries);

    for (let j = 0; j < nSeries; j++) {
      if (!s1.validCols[j]) {
        Ybase[j] = null;
        YbgSub[j] = s1.Ydespiked[j];
        continue;
      }
      const clean = s1.Ydespiked[j];
      let baseCurve = null;
      let bgSubtracted = clean;
      if (isCurveBg) {
        baseCurve = MF.baseline.estimateBaselineCurve(clean, s1.x, opts.bgMode, opts.bgVal, opts.bgParam2);
        if (baseCurve) {
          bgSubtracted = new Float64Array(nPts);
          for (let i = 0; i < nPts; i++) bgSubtracted[i] = clean[i] - baseCurve[i];
        }
      } else if (opts.bgMode !== 'off') {
        const off = scalarBg.offsets[j];
        baseCurve = new Float64Array(nPts).fill(off);
        bgSubtracted = new Float64Array(nPts);
        for (let i = 0; i < nPts; i++) bgSubtracted[i] = clean[i] - off;
      }
      Ybase[j] = baseCurve;
      YbgSub[j] = bgSubtracted;
    }

    return { globalP1: scalarBg.globalP1, Ybase, YbgSub };
  }

  function processMatrix(rawRows, opts, useCache = true) {
    const s1Key = JSON.stringify([
      opts.headerRows, opts.colStart, opts.colEnd,
      opts.xUnitIn, opts.xUnitOut, opts.xLaserNm, opts.sortAsc,
      opts.cropEnabled, opts.cropEnabled ? opts.cropMin : null, opts.cropEnabled ? opts.cropMax : null,
      opts.outMethod, opts.outWin, opts.outThresh, opts.outPasses, opts.outFill, opts.missing, opts.gapLimit, opts.smType === 'none' && opts.bgMode === 'off'
    ]);
    const s2Key = JSON.stringify([s1Key, opts.bgMode, opts.bgVal, opts.bgParam2]);

    const cache = useCache && rawRows ? getOrCreateCache(rawRows) : null;
    let s1 = cache && cache.stage1Key === s1Key ? cache.stage1 : null;
    if (!s1) {
      s1 = runStage1(rawRows, opts);
      if (s1.error) return s1;
      if (cache) {
        cache.stage1Key = s1Key;
        cache.stage1 = s1;
        cache.stage2Key = '';
        cache.stage2 = null;
      }
    }

    let s2 = cache && cache.stage2Key === s2Key ? cache.stage2 : null;
    if (!s2) {
      s2 = runStage2(s1, opts);
      if (cache) {
        cache.stage2Key = s2Key;
        cache.stage2 = s2;
      }
    }

    const nPts = s1.x.length;
    const nSeries = s1.Ywork.length;
    const Yfilt = new Array(nSeries);
    const Yresid = new Array(nSeries);
    let sumSqResid = 0, totalCount = 0;

    for (let j = 0; j < nSeries; j++) {
      const col = s1.Ywork[j];
      if (!s1.validCols[j]) {
        Yfilt[j] = Float64Array.from(col);
        Yresid[j] = Float64Array.from(col, value => Number.isFinite(value) ? 0 : NaN);
        continue;
      }
      const bgSubtracted = s2.YbgSub[j];
      const filt = Float64Array.from(MF.smoothing.smoothColumn(bgSubtracted, s1.x, opts.smType, opts.smParam, opts.sgOrder));
      const resid = new Float64Array(nPts);
      for (let i = 0; i < nPts; i++) {
        if (!Number.isFinite(col[i])) {
          if (!opts.missing || opts.missing === 'keep') filt[i] = NaN;
          resid[i] = NaN;
          continue;
        }
        const d = bgSubtracted[i] - filt[i];
        if (Number.isFinite(d)) { sumSqResid += d * d; totalCount++; }
        resid[i] = Number.isFinite(col[i]) && Number.isFinite(filt[i]) ? (col[i] - filt[i]) : NaN;
      }
      Yfilt[j] = filt;
      Yresid[j] = resid;
    }

    return {
      error: '',
      headerRows: s1.headerRows,
      colRange: s1.colRange,
      xFullRange: s1.xFullRange,
      quality: s1.quality,
      xUnitLabel: s1.xUnitLabel,
      globalP1: s2.globalP1,
      x: s1.x,
      Ywork: s1.Ywork,
      Ydespiked: s1.Ydespiked,
      Ybase: s2.Ybase,
      Yfilt,
      Yresid,
      outlierMasks: s1.outlierMasks,
      outlierCounts: s1.outlierCounts,
      totalOutliers: s1.totalOutliers,
      rmsResid: totalCount ? Math.sqrt(sumSqResid / totalCount) : NaN
    };
  }

  MF.engine = {
    HC_EV_NM,
    X_UNIT_LABELS,
    convertXValue,
    declaredXUnit,
    detectSourceXUnit,
    processMatrix
  };
})();
