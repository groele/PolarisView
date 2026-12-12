(() => {
  'use strict';

  const MF = (globalThis.MatrixFilter = globalThis.MatrixFilter || {});

  const COLORMAPS = {
    viridis:  [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]],
    plasma:   [[13, 8, 135], [126, 3, 168], [204, 71, 120], [248, 149, 64], [240, 249, 33]],
    inferno:  [[0, 0, 4], [87, 16, 110], [188, 55, 84], [249, 142, 9], [252, 255, 164]],
    magma:    [[0, 0, 4], [59, 15, 112], [140, 41, 129], [222, 73, 104], [254, 159, 109], [252, 253, 191]],
    cividis:  [[0, 32, 77], [49, 68, 107], [102, 105, 112], [155, 147, 117], [213, 194, 100], [253, 234, 69]],
    mako:     [[11, 4, 5], [46, 30, 59], [65, 61, 123], [53, 123, 162], [73, 193, 173], [222, 245, 229]],
    rocket:   [[3, 5, 26], [63, 27, 67], [132, 30, 90], [203, 27, 79], [240, 96, 67], [246, 170, 130], [250, 235, 221]],
    turbo:    [[48, 18, 59], [65, 104, 223], [40, 188, 235], [103, 252, 104], [234, 212, 40], [246, 107, 25], [122, 4, 3]],
    parula:   [[53, 42, 135], [15, 92, 221], [18, 156, 219], [55, 184, 157], [165, 190, 106], [248, 206, 64], [249, 251, 14]],
    jet:      [[0, 0, 131], [0, 60, 255], [0, 212, 255], [127, 255, 127], [255, 212, 0], [255, 60, 0], [128, 0, 0]],
    hot:      [[10, 0, 0], [150, 0, 0], [255, 50, 0], [255, 180, 0], [255, 255, 120], [255, 255, 255]],
    spectral: [[94, 79, 162], [50, 136, 189], [102, 194, 165], [230, 245, 152], [254, 224, 139], [244, 109, 67], [158, 1, 66]],
    coolwarm: [[59, 76, 192], [124, 159, 249], [192, 212, 245], [242, 242, 242], [247, 184, 156], [231, 116, 91], [180, 4, 38]],
    rdbu:     [[5, 48, 97], [42, 113, 178], [146, 197, 222], [247, 247, 247], [244, 165, 130], [202, 0, 32], [103, 0, 31]],
    icefire:  [[169, 245, 255], [52, 162, 217], [38, 66, 142], [24, 24, 32], [145, 36, 36], [225, 104, 38], [255, 226, 138]],
    blues:    [[247, 251, 255], [198, 219, 239], [107, 174, 214], [33, 113, 181], [8, 48, 107]],
    ylorrd:   [[255, 255, 204], [254, 217, 118], [253, 141, 60], [227, 26, 28], [128, 0, 38]],
    residual: [[33, 102, 172], [146, 197, 222], [247, 247, 247], [244, 165, 130], [178, 24, 43]],
    gray:     [[15, 23, 42], [100, 116, 139], [203, 213, 225], [248, 250, 252]],
    gray_r:   [[248, 250, 252], [203, 213, 225], [100, 116, 139], [15, 23, 42]]
  };

  function sampleColormap(name, t) {
    const stops = COLORMAPS[name] || COLORMAPS.viridis;
    const clamped = Math.max(0, Math.min(1, t));
    const pos = clamped * (stops.length - 1);
    const idx = Math.min(stops.length - 2, Math.floor(pos));
    const f = pos - idx;
    const a = stops[idx], b = stops[idx + 1];
    return [
      Math.round(a[0] + (b[0] - a[0]) * f),
      Math.round(a[1] + (b[1] - a[1]) * f),
      Math.round(a[2] + (b[2] - a[2]) * f)
    ];
  }

  const colormapLutCache = new Map();

  function getColormapLut(name) {
    const key = COLORMAPS[name] ? name : 'viridis';
    let lut = colormapLutCache.get(key);
    if (!lut) {
      lut = new Uint8ClampedArray(256 * 3);
      for (let i = 0; i < 256; i++) {
        const [r, g, b] = sampleColormap(key, i / 255);
        lut[i * 3] = r;
        lut[i * 3 + 1] = g;
        lut[i * 3 + 2] = b;
      }
      colormapLutCache.set(key, lut);
    }
    return lut;
  }

  function parseOptNum(id) {
    const raw = document.getElementById(id)?.value;
    if (raw === '' || raw === null || raw === undefined) return null;
    const v = Number(raw);
    return Number.isFinite(v) ? v : null;
  }

  function formatNumber(value, precision = 6) {
    return Number.isFinite(value) ? String(Number(value.toPrecision(precision))) : '—';
  }

  function formatCoordinate(value, span) {
    const precision = Math.min(15, Math.max(6, 3 + Math.ceil(Math.log10(Math.abs(value) / (Math.abs(span) || 1)))));
    return formatNumber(value, precision);
  }

  function makeXAxis(x, indices) {
    const ascending = x.every((value, i) => i === 0 || value > x[i - 1]);
    const descending = !ascending && x.every((value, i) => i === 0 || value < x[i - 1]);
    const physical = ascending || descending;
    const order = descending ? [...indices].reverse() : indices;
    const first = x[order[0]], last = x[order.at(-1)];
    const centers = order.map((i, pos) => physical ? (x[i] - first) / (last - first) : (pos + .5) / order.length);
    const boundaries = centers.slice(1).map((value, i) => (centers[i] + value) / 2);
    const locate = fraction => {
      let lo = 0, hi = boundaries.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (fraction < boundaries[mid]) hi = mid; else lo = mid + 1;
      }
      return lo;
    };
    return { physical, order, centers, locate, first, last };
  }

  function getViewSelection(state) {
    const [xMin, xMax, yMin, yMax, zMin, zMax] = ['viewXMin', 'viewXMax', 'viewYMin', 'viewYMax', 'viewZMin', 'viewZMax'].map(parseOptNum);
    const nPts = state.x.length, nSeries = state.Ywork.length;
    const fullX = Array.from({ length: nPts }, (_, i) => i);
    const fullY = Array.from({ length: nSeries }, (_, i) => i);
    const [indexXMin, indexXMax] = state.viewIndexBounds?.x || [0, nPts - 1];
    const [indexYMin, indexYMax] = state.viewIndexBounds?.y || [0, nSeries - 1];
    const xIndices = fullX.filter(i => i >= indexXMin && i <= indexXMax &&
      (xMin === null || state.x[i] >= xMin) && (xMax === null || state.x[i] <= xMax));
    const yIndices = fullY.filter(i => i >= indexYMin && i <= indexYMax &&
      (yMin === null || state.yValues[i] >= yMin) && (yMax === null || state.yValues[i] <= yMax));
    const inverted = [[xMin, xMax], [yMin, yMax], [zMin, zMax]]
      .some(([lo, hi]) => lo !== null && hi !== null && lo >= hi);
    const error = inverted ? '显示下限必须小于上限。仍显示上一有效范围。'
      : xIndices.length < 2 || !yIndices.length ? '范围内至少需要两个 X 采样点和一列数据。仍显示上一有效范围。' : '';
    if (error) return { ...(state.viewSelection || { xIndices: fullX, yIndices: fullY, zMin: null, zMax: null }), error };
    return { xIndices, yIndices, zMin, zMax, error: '' };
  }

  function computeMinMax(cols, xIndices, yIndices) {
    let mn = Infinity, mx = -Infinity;
    const ys = yIndices || cols.map((_, j) => j);
    for (let yi = 0; yi < ys.length; yi++) {
      const col = cols[ys[yi]];
      if (!col) continue;
      if (xIndices) {
        for (let xi = 0; xi < xIndices.length; xi++) {
          const v = col[xIndices[xi]];
          if (Number.isFinite(v)) { if (v < mn) mn = v; if (v > mx) mx = v; }
        }
      } else {
        for (let i = 0; i < col.length; i++) {
          const v = col[i];
          if (Number.isFinite(v)) { if (v < mn) mn = v; if (v > mx) mx = v; }
        }
      }
    }
    if (!Number.isFinite(mn)) return [NaN, NaN];
    return [mn, mx];
  }

  function applyZBounds(autoMin, autoMax, zMinUser, zMaxUser) {
    let lo = zMinUser ?? autoMin;
    let hi = zMaxUser ?? autoMax;
    if (lo === hi) {
      const padding = Math.abs(lo) * .01 || 1e-12;
      lo -= padding;
      hi += padding;
    }
    return [lo, hi];
  }

  const rasters = new WeakMap();

  function drawHeatmap(state, canvas, plot, frame, key) {
    const { cols, bounds: [vMin, vMax], showOutliers, cmap, useLog, residual } = plot;
    const { xAxis, yIndices } = frame;
    const xIndices = xAxis.order;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(rect.width * dpr), H = Math.round(rect.height * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const ctx = canvas.getContext('2d');
    const theme = getComputedStyle(document.documentElement);
    const ink = theme.getPropertyValue('--plot-ink').trim();
    const line = theme.getPropertyValue('--plot-line').trim();
    const missing = theme.getPropertyValue('--plot-missing').trim();
    const paper = theme.getPropertyValue('--plot-paper').trim();
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, W, H);
    const nY = yIndices.length, nX = xIndices.length;
    const padL = Math.round(52 * dpr), padR = Math.round(79 * dpr);
    const padT = Math.round(15 * dpr), padB = Math.round(46 * dpr);
    const pW = Math.max(1, W - padL - padR), pH = Math.max(1, H - padT - padB);
    state.plotRects[key] = { padL, padT, pW, pH, xAxis, xIndices, yIndices };
    const lo = useLog ? Math.log10(vMin) : vMin;
    const hi = useLog ? Math.log10(vMax) : vMax;
    let cached = rasters.get(canvas);
    if (cached?.frame !== frame || cached.pW !== pW || cached.pH !== pH) {
      const img = ctx.createImageData(pW, pH);
      const data = img.data;
      const xPixels = new Int32Array(pW);
      for (let px = 0; px < pW; px++) xPixels[px] = xIndices[xAxis.locate((px + .5) / pW)];
      const lut = getColormapLut(cmap);
      const scale = hi > lo ? 255 / (hi - lo) : 0;
      for (let py = 0; py < pH; py++) {
        const yPos = Math.min(nY - 1, Math.floor((1 - (py + .5) / pH) * nY));
        const col = cols[yIndices[yPos]];
        const rowOff = py * pW * 4;
        for (let px = 0; px < pW; px++) {
          const val = col[xPixels[px]];
          if (!Number.isFinite(val)) continue;
          const mapped = useLog ? Math.log10(val) : val;
          let idx = scale > 0 ? Math.round((mapped - lo) * scale) : 128;
          if (idx < 0) idx = 0; else if (idx > 255) idx = 255;
          const cOff = idx * 3;
          const off = rowOff + px * 4;
          data[off] = lut[cOff]; data[off + 1] = lut[cOff + 1]; data[off + 2] = lut[cOff + 2]; data[off + 3] = 255;
        }
      }
      cached = { frame, pW, pH, img };
      rasters.set(canvas, cached);
    }
    // The base bitmap has transparent missing cells. Composite it over a neutral field.
    const image = cached.img;
    if (cached.missing !== missing || cached.paper !== paper) {
      const layer = cached.layer || document.createElement('canvas');
      layer.width = pW; layer.height = pH;
      layer.getContext('2d').putImageData(image, 0, 0);
      cached.layer = layer;
      const tile = document.createElement('canvas');
      const size = Math.max(2, Math.round(3 * dpr));
      tile.width = tile.height = size * 2;
      const tileCtx = tile.getContext('2d');
      tileCtx.fillStyle = paper;
      tileCtx.fillRect(0, 0, size * 2, size * 2);
      tileCtx.fillStyle = missing;
      tileCtx.fillRect(0, 0, size, size);
      tileCtx.fillRect(size, size, size, size);
      cached.pattern = ctx.createPattern(tile, 'repeat');
      cached.missing = missing;
      cached.paper = paper;
    }
    ctx.fillStyle = cached.pattern || missing;
    ctx.fillRect(padL, padT, pW, pH);
    ctx.drawImage(cached.layer, padL, padT);

    if (showOutliers) {
      ctx.fillStyle = 'rgba(255, 77, 61, .8)';
      const rDot = Math.max(1.25 * dpr, 1);
      for (let yPos = 0; yPos < nY; yPos++) {
        const m = state.outlierMasks[yIndices[yPos]];
        const py = padT + (1 - (yPos + 0.5) / nY) * pH;
        for (let xPos = 0; xPos < nX; xPos++) {
          if (!m[xIndices[xPos]]) continue;
          const px = padL + xAxis.centers[xPos] * pW;
          ctx.fillRect(px - rDot, py - rDot, rDot * 2, rDot * 2);
        }
      }
    }

    const selPos = yIndices.indexOf(state.selectedCol);
    if (selPos >= 0) {
      const selY = padT + (1 - (selPos + 0.5) / nY) * pH;
      ctx.strokeStyle = 'rgba(255,255,255,0.72)';
      ctx.lineWidth = Math.max(1, dpr);
      ctx.setLineDash([4 * dpr, 3 * dpr]);
      ctx.beginPath(); ctx.moveTo(padL, selY); ctx.lineTo(padL + pW, selY); ctx.stroke();
      ctx.setLineDash([]);
    }

    const selXPos = xIndices.indexOf(state.selectedXIdx);
    if (selXPos >= 0) {
      const selX = padL + xAxis.centers[selXPos] * pW;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
      ctx.lineWidth = Math.max(1, dpr);
      ctx.setLineDash([3 * dpr, 3 * dpr]);
      ctx.beginPath(); ctx.moveTo(selX, padT); ctx.lineTo(selX, padT + pH); ctx.stroke();
      ctx.setLineDash([]);
    }

    if (state.dragZoom && state.dragZoom.key === key) {
      const d = state.dragZoom;
      const rx = Math.min(d.x0, d.x1), ry = Math.min(d.y0, d.y1);
      const rw = Math.abs(d.x1 - d.x0), rh = Math.abs(d.y1 - d.y0);
      if (rw > 4 && rh > 4) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = Math.max(1.2, dpr);
        ctx.setLineDash([4 * dpr, 3 * dpr]);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.setLineDash([]);
      }
    }

    if (state.hover) {
      const hXPos = xIndices.indexOf(state.hover.i);
      const hYPos = yIndices.indexOf(state.hover.j);
      if (hXPos >= 0 && hYPos >= 0) {
        const hx = padL + xAxis.centers[hXPos] * pW;
        const hy = padT + (1 - (hYPos + 0.5) / nY) * pH;
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
        ctx.lineWidth = Math.max(1, dpr);
        ctx.beginPath();
        ctx.moveTo(hx, padT); ctx.lineTo(hx, padT + pH);
        ctx.moveTo(padL, hy); ctx.lineTo(padL + pW, hy);
        ctx.stroke();
      }
    }

    ctx.strokeStyle = line;
    ctx.lineWidth = dpr;
    ctx.strokeRect(padL, padT, pW, pH);
    ctx.fillStyle = ink;
    ctx.font = `${Math.round(10.5 * dpr)}px ui-monospace, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const xTickSteps = Math.min(nX - 1, W / dpr < 430 ? 2 : 4);
    for (let k = 0; k <= xTickSteps; k++) {
      const frac = k / xTickSteps;
      const pos = Math.round(frac * (nX - 1));
      const xTick = xAxis.physical ? xAxis.first + frac * (xAxis.last - xAxis.first) : xIndices[pos] + 1;
      const anchor = xAxis.physical ? frac : xAxis.centers[pos];
      ctx.fillText(formatCoordinate(xTick, xAxis.last - xAxis.first), padL + anchor * pW, padT + pH + 6 * dpr);
    }
    ctx.fillText(xAxis.physical ? state.xUnitLabel || '光谱坐标 X' : 'X 数据行序号',
      padL + pW / 2, padT + pH + 23 * dpr);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const yTicks = Math.min(4, nY - 1);
    for (let k = 0; k <= yTicks; k++) {
      const pos = yTicks ? Math.round(k * (nY - 1) / yTicks) : 0;
      const j = yIndices[pos];
      const lbl = state.angleLabels ? formatNumber(state.yValues[j], 5) + '°' : '#' + (j + 1);
      ctx.fillText(lbl, padL - 6 * dpr, padT + (1 - (pos + .5) / nY) * pH);
    }

    const cbX = padL + pW + 9 * dpr, cbW = Math.round(9 * dpr);
    const cbLut = getColormapLut(cmap);
    const cbDenom = Math.max(1, pH - 1);
    for (let py = 0; py < pH; py++) {
      const idx = Math.round((1 - py / cbDenom) * 255) * 3;
      ctx.fillStyle = `rgb(${cbLut[idx]},${cbLut[idx + 1]},${cbLut[idx + 2]})`;
      ctx.fillRect(cbX, padT + py, cbW, 1);
    }
    ctx.strokeStyle = line;
    ctx.strokeRect(cbX, padT, cbW, pH);
    ctx.fillStyle = ink;
    ctx.textAlign = 'left';
    const legendX = cbX + cbW + 4 * dpr;
    ctx.fillText(formatNumber(vMax, 5), legendX, padT + 3 * dpr);
    ctx.fillText(formatNumber(vMin, 5), legendX, padT + pH - 3 * dpr);
    if (residual) ctx.fillText('0', legendX, padT + pH / 2);
  }

  function renderHeatmaps(state, interactionOnly = false) {
    if (!state.Ywork.length || document.getElementById('matrixResult').hidden) return;
    if (!interactionOnly || !state.heatmapFrame) {
      const view = getViewSelection(state);
      const { xIndices, yIndices, zMin, zMax } = view;
      const residual = state.rightMode === 'residual';
      const r = computeMinMax(state.Ywork, xIndices, yIndices);
      const f = computeMinMax(state.Yfilt, xIndices, yIndices);
      const difference = residual ? computeMinMax(state.Yresid, xIndices, yIndices) : null;
      const shared = document.getElementById('chkSharedScale').checked && !residual;
      const validRange = range => Number.isFinite(range[0]) ? range : [0, 1];
      const [rMin, rMax] = validRange(r), [fMin, fMax] = validRange(f);
      const combined = [Math.min(rMin, fMin), Math.max(rMax, fMax)];
      const autoA = shared ? combined : [rMin, rMax];
      const autoB = shared ? combined : [fMin, fMax];
      let boundsA = applyZBounds(...autoA, zMin, zMax), boundsB = applyZBounds(...autoB, zMin, zMax);
      const validZ = boundsA[1] > boundsA[0] && (residual || boundsB[1] > boundsB[0]);
      state.viewError = view.error || (validZ ? '' : 'Z 色标与可见强度范围不相容。仍显示上一有效范围。');
      if (!state.viewError) state.viewSelection = view;
      if (state.viewError && state.heatmapFrame) {
        document.getElementById('axisMsg').textContent = state.viewError;
        document.getElementById('btnExportPng').disabled = true;
        MF.app?.syncParentExports?.();
        return;
      }
      if (!validZ) { boundsA = applyZBounds(...autoA, null, null); boundsB = applyZBounds(...autoB, null, null); }
      const log = document.getElementById('chkLogScale').checked;
      const useLog = log && r[0] > 0 && boundsA[0] > 0 && (residual || (f[0] > 0 && boundsB[0] > 0));
      if (log && !useLog) document.getElementById('chkLogScale').checked = false;
      const diffAbs = difference ? Math.max(Math.abs(difference[0]), Math.abs(difference[1])) || 1e-12 : 0;
      document.getElementById('viewZMin').placeholder = formatNumber(autoA[0]);
      document.getElementById('viewZMax').placeholder = formatNumber(autoA[1]);
      state.zData = residual ? [rMin, rMax] : combined;
      const cmap = document.getElementById('colormapSelect').value;
      const rightBounds = residual ? [-diffAbs, diffAbs] : boundsB;
      const scaleLabel = (bounds, logarithmic) => `${logarithmic ? '对数' : '线性'} · ${bounds.map(v => formatNumber(v)).join(' 至 ')}`;
      document.getElementById('rawRangeLabel').textContent = scaleLabel(boundsA, useLog);
      document.getElementById('filtRangeLabel').textContent = (residual ? '扣除量: ' : '') + scaleLabel(rightBounds, useLog && !residual);
      const xAxis = makeXAxis(state.x, xIndices);
      if (!xIndices.includes(state.selectedXIdx)) state.selectedXIdx = xIndices[0];
      if (!yIndices.includes(state.selectedCol)) {
        state.selectedCol = yIndices[0];
        document.getElementById('sliceColSelect').value = String(state.selectedCol);
      }
      document.getElementById('axisMsg').textContent = state.viewError ||
        (log && !useLog ? '对数色标要求可见强度和色标下限为正，当前使用线性。' :
          !xAxis.physical ? 'X 坐标含重复或折返，按当前数据行序号显示。' : '');
      const png = document.getElementById('btnExportPng');
      png.disabled = Boolean(state.viewError) || document.getElementById('matrixPhase').dataset.phase !== 'ready';
      MF.app?.syncParentExports?.();
      state.heatmapFrame = { xAxis, yIndices, plots: {
        raw: { cols: state.Ywork, bounds: boundsA, showOutliers: document.getElementById('chkShowOutliers').checked, cmap, useLog },
        filt: { cols: residual ? state.Yresid : state.Yfilt, bounds: rightBounds, cmap: residual ? 'residual' : cmap,
          useLog: !residual && useLog, residual }
      } };
    }
    const frame = state.heatmapFrame;
    drawHeatmap(state, document.getElementById('canvasRaw'), frame.plots.raw, frame, 'raw');
    drawHeatmap(state, document.getElementById('canvasFilt'), frame.plots.filt, frame, 'filt');
  }

  function renderSliceChart(state) {
    const canvas = document.getElementById('canvasSlice');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(1, Math.round(rect.width * dpr));
    const H = Math.max(180, Math.round(rect.height * dpr));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const ctx = canvas.getContext('2d');
    const cs = getComputedStyle(document.documentElement);
    ctx.fillStyle = cs.getPropertyValue('--slice-bg').trim() || '#ffffff';
    ctx.fillRect(0, 0, W, H);
    if (!state.Ywork.length || document.getElementById('matrixResult').hidden || state.viewError) return;

    const { xIndices, yIndices } = state.viewSelection || getViewSelection(state);
    if (state.sliceMode === 'y') {
      const xi = xIndices.includes(state.selectedXIdx) ? state.selectedXIdx : xIndices[0];
      const nY = yIndices.length;
      if (nY < 2) {
        ctx.fillStyle = cs.getPropertyValue('--slice-text');
        ctx.font = `${Math.round(12 * dpr)}px system-ui`;
        ctx.fillText('峰位剖面至少需要两列。', 16 * dpr, 26 * dpr);
        return;
      }
      const ys = yIndices.map(j => j + 1);
      const yAxisMin = Math.min(...ys), yAxisMax = Math.max(...ys);
      let vMin = Infinity, vMax = -Infinity;
      for (const j of yIndices) {
        const a = state.Ywork[j][xi], b = state.Yfilt[j][xi];
        if (Number.isFinite(a)) { if (a < vMin) vMin = a; if (a > vMax) vMax = a; }
        if (Number.isFinite(b)) { if (b < vMin) vMin = b; if (b > vMax) vMax = b; }
      }
      if (!Number.isFinite(vMin) || vMin >= vMax) { vMin = 0; vMax = 1; }
      const padV = (vMax - vMin) * 0.08;
      vMin -= padV; vMax += padV;


      const padL = 56 * dpr, padR = 18 * dpr, padT = 22 * dpr, padB = 30 * dpr;
      const pW = W - padL - padR, pH = H - padT - padB;
      const tx = v => padL + ((v - yAxisMin) / Math.max(1e-12, yAxisMax - yAxisMin)) * pW;
      const ty = v => padT + (1 - (v - vMin) / Math.max(1e-12, vMax - vMin)) * pH;

      ctx.strokeStyle = cs.getPropertyValue('--slice-grid').trim() || '#e2e8f0';
      ctx.lineWidth = dpr;
      for (let k = 0; k <= 4; k++) {
        const py = padT + (k / 4) * pH;
        ctx.beginPath(); ctx.moveTo(padL, py); ctx.lineTo(padL + pW, py); ctx.stroke();
      }
      ctx.strokeStyle = cs.getPropertyValue('--slice-axis').trim() || '#94a3b8';
      ctx.strokeRect(padL, padT, pW, pH);

      ctx.save();
      ctx.beginPath(); ctx.rect(padL, padT, pW, pH); ctx.clip();
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.2 * dpr;
      ctx.beginPath();
      traceProfile(ctx, yIndices, state.Ywork, xi, ys, tx, ty);
      ctx.stroke();

      ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 1.9 * dpr;
      ctx.beginPath();
      traceProfile(ctx, yIndices, state.Yfilt, xi, ys, tx, ty);
      ctx.stroke();
      ctx.fillStyle = '#2563eb';
      yIndices.forEach((j, k) => {
        if (!Number.isFinite(state.Yfilt[j][xi])) return;
        ctx.beginPath();
        ctx.arc(tx(ys[k]), ty(state.Yfilt[j][xi]), 2.4 * dpr, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();

      ctx.fillStyle = cs.getPropertyValue('--slice-text').trim() || '#334155';
      ctx.font = `${Math.round(10.5 * dpr)}px ui-monospace, Consolas, monospace`;
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let k = 0; k <= 4; k++) {
        const val = vMax - (k / 4) * (vMax - vMin);
        ctx.fillText(formatNumber(val, 5), padL - 6 * dpr, padT + (k / 4) * pH);
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const ticks = Math.min(nY - 1, W / dpr < 430 ? 2 : 4);
      for (let k = 0; k <= ticks; k++) {
        const pos = Math.round(k * (nY - 1) / ticks);
        const j = yIndices[pos];
        const label = state.angleLabels ? formatNumber(state.yValues[j]) + '°' : '#' + (j + 1);
        ctx.fillText(label, tx(ys[pos]), padT + pH + 5 * dpr);
      }
      state.slicePlotRect = { mode: 'y', padL, padT, pW, pH, yIndices, ys, xi, yAxisMin, yAxisMax };
      if (state.sliceHover?.mode === 'y') {
        const k = state.sliceHover.k;
        if (k >= 0 && k < yIndices.length) {
          const hx = tx(ys[k]);
          const j = yIndices[k];
          const fv = state.Yfilt[j][xi];
          ctx.save();
          ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
          ctx.lineWidth = Math.max(1, dpr);
          ctx.setLineDash([4 * dpr, 3 * dpr]);
          ctx.beginPath(); ctx.moveTo(hx, padT); ctx.lineTo(hx, padT + pH); ctx.stroke();
          ctx.setLineDash([]);
          if (Number.isFinite(fv)) {
            ctx.fillStyle = '#2563eb';
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.5 * dpr;
            ctx.beginPath(); ctx.arc(hx, ty(fv), 4 * dpr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          }
          ctx.restore();
        }
      }
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillStyle = cs.getPropertyValue('--slice-title').trim() || '#0f172a';
      ctx.font = `bold ${Math.round(11 * dpr)}px -apple-system, sans-serif`;
      ctx.fillText(
        `峰位剖面 X = ${formatNumber(state.x[xi], 9)} · ${nY} 列`,
        padL, 11 * dpr, pW
      );
      return;
    }

    const j = yIndices.includes(state.selectedCol) ? state.selectedCol : yIndices[0];
    const axis = state.heatmapFrame?.xAxis || makeXAxis(state.x, xIndices);
    const x = axis.physical ? state.x : state.x.map((_, i) => i + 1);
    const yR = state.Ywork[j];
    const yF = state.Yfilt[j];
    const yBase = state.Ybase?.[j] || null;
    const showBase = !!(yBase && document.getElementById('chkShowBaseline')?.checked);
    const mask = state.outlierMasks[j];
    const n = xIndices.length;
    if (n < 2) return;

    const pinnedColors = ['#e11d48', '#059669', '#7c3aed', '#d97706'];
    const pinnedCols = Array.isArray(state.pinnedCols)
      ? state.pinnedCols.filter(pj => pj >= 0 && pj < state.Yfilt.length && pj !== j)
      : [];
    const xMin = x[axis.order[0]], xMax = x[axis.order.at(-1)];
    let yMin = Infinity, yMax = -Infinity;
    for (let k = 0; k < n; k++) {
      const i = xIndices[k];
      if (Number.isFinite(yR[i])) { if (yR[i] < yMin) yMin = yR[i]; if (yR[i] > yMax) yMax = yR[i]; }
      if (Number.isFinite(yF[i])) { if (yF[i] < yMin) yMin = yF[i]; if (yF[i] > yMax) yMax = yF[i]; }
      if (showBase && Number.isFinite(yBase[i])) { if (yBase[i] < yMin) yMin = yBase[i]; if (yBase[i] > yMax) yMax = yBase[i]; }
      for (let p = 0; p < pinnedCols.length; p++) {
        const pv = state.Yfilt[pinnedCols[p]]?.[i];
        if (Number.isFinite(pv)) { if (pv < yMin) yMin = pv; if (pv > yMax) yMax = pv; }
      }
    }
    if (!Number.isFinite(yMin) || yMin >= yMax) { yMin = 0; yMax = 1; }
    const padY = (yMax - yMin) * 0.08;
    yMin -= padY; yMax += padY;


    const padL = 56 * dpr, padR = 18 * dpr, padT = 22 * dpr, padB = 30 * dpr;
    const pW = W - padL - padR, pH = H - padT - padB;
    const tx = v => padL + ((v - xMin) / Math.max(1e-12, xMax - xMin)) * pW;
    const ty = v => padT + (1 - (v - yMin) / Math.max(1e-12, yMax - yMin)) * pH;

    ctx.strokeStyle = cs.getPropertyValue('--slice-grid').trim() || '#e2e8f0';
    ctx.lineWidth = dpr;
    for (let k = 0; k <= 4; k++) {
      const py = padT + (k / 4) * pH;
      ctx.beginPath(); ctx.moveTo(padL, py); ctx.lineTo(padL + pW, py); ctx.stroke();
    }
    ctx.strokeStyle = cs.getPropertyValue('--slice-axis').trim() || '#94a3b8';
    ctx.strokeRect(padL, padT, pW, pH);

    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, pW, pH);
    ctx.clip();

    // 原始曲线
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2 * dpr;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const i = xIndices[k];
      const px = tx(x[i]), py = ty(yR[i]);
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // 拟合背景基线 (橙色虚线)
    if (showBase) {
      ctx.strokeStyle = '#ea580c';
      ctx.lineWidth = 1.6 * dpr;
      ctx.setLineDash([5 * dpr, 3 * dpr]);
      ctx.beginPath();
      for (let k = 0; k < n; k++) {
        const i = xIndices[k];
        const px = tx(x[i]), py = ty(yBase[i]);
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 已固定的多角度对比滤波曲线
    pinnedCols.forEach((pj, idx) => {
      const colF = state.Yfilt[pj];
      if (!colF) return;
      ctx.strokeStyle = pinnedColors[idx % pinnedColors.length];
      ctx.lineWidth = 1.65 * dpr;
      ctx.beginPath();
      let started = false;
      for (let k = 0; k < n; k++) {
        const i = xIndices[k];
        const v = colF[i];
        if (!Number.isFinite(v)) { started = false; continue; }
        const px = tx(x[i]), py = ty(v);
        if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
      }
      ctx.stroke();
    });

    // 滤波曲线 (扣基线+平滑后)
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 1.8 * dpr;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const i = xIndices[k];
      const px = tx(x[i]), py = ty(yF[i]);
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // 剔除异常点
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 1.6 * dpr;
    const s = 4 * dpr;
    for (let k = 0; k < n; k++) {
      const i = xIndices[k];
      if (!mask[i]) continue;
      const px = tx(x[i]), py = ty(yR[i]);
      ctx.beginPath();
      ctx.moveTo(px - s, py - s); ctx.lineTo(px + s, py + s);
      ctx.moveTo(px + s, py - s); ctx.lineTo(px - s, py + s);
      ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = cs.getPropertyValue('--slice-text').trim() || '#334155';
    ctx.font = `${Math.round(10.5 * dpr)}px ui-monospace, Consolas, monospace`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let k = 0; k <= 4; k++) {
      const val = yMax - (k / 4) * (yMax - yMin);
      ctx.fillText(formatNumber(val, 5), padL - 6 * dpr, padT + (k / 4) * pH);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let k = 0; k <= 5; k++) {
      const val = xMin + (k / 5) * (xMax - xMin);
      ctx.fillText(formatCoordinate(val, xMax - xMin), padL + (k / 5) * pW, padT + pH + 5 * dpr);
    }
    state.slicePlotRect = { mode: 'x', padL, padT, pW, pH, xIndices, x, xMin, xMax, j, yR, yF, yBase };
    if (state.sliceHover?.mode === 'x') {
      const i = state.sliceHover.i;
      if (Number.isFinite(x[i])) {
        const hx = tx(x[i]);
        const fv = yF[i];
        ctx.save();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
        ctx.lineWidth = Math.max(1, dpr);
        ctx.setLineDash([4 * dpr, 3 * dpr]);
        ctx.beginPath(); ctx.moveTo(hx, padT); ctx.lineTo(hx, padT + pH); ctx.stroke();
        ctx.setLineDash([]);
        if (Number.isFinite(fv)) {
          ctx.fillStyle = '#2563eb';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5 * dpr;
          ctx.beginPath(); ctx.arc(hx, ty(fv), 4 * dpr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
      }
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = cs.getPropertyValue('--slice-title').trim() || '#0f172a';
    ctx.font = `bold ${Math.round(11 * dpr)}px -apple-system, sans-serif`;
    const h1 = state.headerRows[0]?.[j + 1] ?? `Col ${j + 1}`;
    const h2 = state.headerRows[1]?.[j + 1] ?? '';
    const baseLegend = showBase ? ' | 橙虚线: 扣除基线' : '';
    ctx.fillText(
      `第 ${j + 1} 列 (${h1} ${h2}) · 灰线: 原始 | 蓝线: 处理后${baseLegend} | 红×: 异常点 (${state.outlierCounts[j]})`,
      padL, 11 * dpr, pW
    );
  }

  function traceProfile(ctx, indices, cols, xi, xs, tx, ty) {
    let connected = false;
    indices.forEach((j, k) => {
      const value = cols[j][xi];
      if (!Number.isFinite(value)) { connected = false; return; }
      if (connected) ctx.lineTo(tx(xs[k]), ty(value));
      else ctx.moveTo(tx(xs[k]), ty(value));
      connected = true;
    });
  }

  function bindHeatmapHover(state, canvas, key, onResetZoom) {
    let rafId = 0;
    let skipClick = false;
    const scheduleDraw = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        renderHeatmaps(state, true);
      });
    };
    const toPlotCoords = e => {
      const info = state.plotRects[key];
      if (!info || !state.x || !state.Ywork.length) return null;
      const rect = canvas.getBoundingClientRect();
      const px = (e.clientX - rect.left) * canvas.width / rect.width;
      const py = (e.clientY - rect.top) * canvas.height / rect.height;
      const fx = (px - info.padL) / info.pW;
      const fy = 1 - (py - info.padT) / info.pH;
      return { px, py, fx, fy, info };
    };
    const locate = e => {
      const c = toPlotCoords(e);
      if (!c || c.fx < 0 || c.fx > 1 || c.fy < 0 || c.fy > 1) return null;
      const xIdx = c.info.xIndices;
      const yIdx = c.info.yIndices;
      if (!xIdx?.length || !yIdx?.length) return null;
      const i = xIdx[c.info.xAxis.locate(c.fx)];
      const j = yIdx[Math.min(yIdx.length - 1, Math.max(0, Math.floor(c.fy * yIdx.length)))];
      return { i, j };
    };

    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      skipClick = false;
      const c = toPlotCoords(e);
      if (!c || c.fx < 0 || c.fx > 1 || c.fy < 0 || c.fy > 1) return;
      state.dragZoom = { key, x0: c.px, y0: c.py, x1: c.px, y1: c.py, moved: false };
      canvas.setPointerCapture(e.pointerId);
    });

    canvas.addEventListener('pointermove', e => {
      if (state.dragZoom && state.dragZoom.key === key) {
        const c = toPlotCoords(e);
        if (c) {
          const clampedX = Math.max(c.info.padL, Math.min(c.info.padL + c.info.pW, c.px));
          const clampedY = Math.max(c.info.padT, Math.min(c.info.padT + c.info.pH, c.py));
          state.dragZoom.x1 = clampedX;
          state.dragZoom.y1 = clampedY;
          if (Math.hypot(clampedX - state.dragZoom.x0, clampedY - state.dragZoom.y0) > 8) {
            state.dragZoom.moved = true;
          }
          scheduleDraw();
          return;
        }
      }
      const hit = locate(e);
      state.hover = hit;
      if (hit) {
        const xv = state.x[hit.i];
        const rV = state.Ywork[hit.j][hit.i];
        const fV = state.Yfilt[hit.j][hit.i];
        const bV = state.Ybase?.[hit.j]?.[hit.i];
        const angle = state.angleLabels ? ` (${formatNumber(state.yValues[hit.j])}°)` : '';
        const baseStr = Number.isFinite(bV) ? ` · 基线 ${formatNumber(bV)}` : '';
        document.getElementById('hoverReadout').textContent =
          `X ${formatNumber(xv, 12)} · 列 #${hit.j + 1}${angle} · 原始 ${formatNumber(rV)}${baseStr} · 处理后 ${formatNumber(fV)} · 残差 ${formatNumber(rV - fV)}${state.outlierMasks[hit.j][hit.i] ? ' · 异常点' : ''}`;
      }
      scheduleDraw();
    });

    canvas.addEventListener('pointerup', () => {
      if (!state.dragZoom || state.dragZoom.key !== key) return;
      const d = state.dragZoom;
      state.dragZoom = null;
      const info = state.plotRects[key];
      if (d.moved && info && info.xIndices?.length >= 2 && info.yIndices?.length >= 1) {
        skipClick = true;
        const fx0 = Math.max(0, Math.min(1, (Math.min(d.x0, d.x1) - info.padL) / info.pW));
        const fx1 = Math.max(0, Math.min(1, (Math.max(d.x0, d.x1) - info.padL) / info.pW));
        const fy0 = Math.max(0, Math.min(1, 1 - (Math.max(d.y0, d.y1) - info.padT) / info.pH));
        const fy1 = Math.max(0, Math.min(1, 1 - (Math.min(d.y0, d.y1) - info.padT) / info.pH));
        const i0 = info.xIndices[info.xAxis.locate(fx0)];
        const i1 = info.xIndices[info.xAxis.locate(fx1)];
        const j0 = info.yIndices[Math.min(info.yIndices.length - 1, Math.floor(fy0 * info.yIndices.length))];
        const j1 = info.yIndices[Math.min(info.yIndices.length - 1, Math.floor(fy1 * info.yIndices.length))];
        const xA = Math.min(state.x[i0], state.x[i1]), xB = Math.max(state.x[i0], state.x[i1]);
        state.viewIndexBounds ??= {};
        if (info.xAxis.physical && xB > xA) {
          delete state.viewIndexBounds.x;
          document.getElementById('viewXMin').value = String(xA);
          document.getElementById('viewXMax').value = String(xB);
        } else if (!info.xAxis.physical && i0 !== i1) {
          state.viewIndexBounds.x = [Math.min(i0, i1), Math.max(i0, i1)];
        }
        if (j0 !== j1) state.viewIndexBounds.y = [Math.min(j0, j1), Math.max(j0, j1)];
        renderHeatmaps(state);
        renderSliceChart(state);
      } else {
        scheduleDraw();
      }
    });

    canvas.addEventListener('pointercancel', () => {
      state.dragZoom = null;
      scheduleDraw();
    });

    canvas.addEventListener('pointerleave', () => {
      if (!state.dragZoom) {
        state.hover = null;
        scheduleDraw();
      }
    });

    canvas.addEventListener('click', e => {
      if (skipClick) { skipClick = false; return; }
      const hit = locate(e);
      if (!hit) return;
      state.selectedCol = hit.j;
      state.selectedXIdx = hit.i;
      document.getElementById('sliceColSelect').value = String(hit.j);
      renderHeatmaps(state);
      renderSliceChart(state);
    });

    canvas.addEventListener('dblclick', () => {
      if (typeof onResetZoom === 'function') onResetZoom();
    });

    canvas.addEventListener('keydown', event => {
      const info = state.plotRects[key];
      if (!info || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const next = (indices, value, delta) => indices[Math.max(0, Math.min(indices.length - 1, indices.indexOf(value) + delta))];
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        state.selectedXIdx = next(info.xIndices, state.selectedXIdx, event.key === 'ArrowRight' ? 1 : -1);
      } else {
        state.selectedCol = next(info.yIndices, state.selectedCol, event.key === 'ArrowUp' ? 1 : -1);
        document.getElementById('sliceColSelect').value = String(state.selectedCol);
      }
      state.hover = null;
      document.getElementById('hoverReadout').textContent = `X ${formatNumber(state.x[state.selectedXIdx], 12)} · 列 #${state.selectedCol + 1}`;
      renderHeatmaps(state, true);
      renderSliceChart(state);
    });
  }

  function bindSliceHover(state, canvas) {
    if (!canvas) return;
    let rafId = 0;
    const schedule = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        renderSliceChart(state);
      });
    };
    canvas.addEventListener('pointermove', e => {
      const info = state.slicePlotRect;
      if (!info || !state.Ywork.length) return;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = (e.clientX - rect.left) * canvas.width / rect.width;
      const py = (e.clientY - rect.top) * canvas.height / rect.height;
      const fx = (px - info.padL) / info.pW;
      const fy = (py - info.padT) / info.pH;
      const out = document.getElementById('sliceReadout');
      if (fx < 0 || fx > 1 || fy < 0 || fy > 1) {
        if (state.sliceHover) { state.sliceHover = null; schedule(); }
        return;
      }
      if (info.mode === 'y') {
        const target = info.yAxisMin + fx * (info.yAxisMax - info.yAxisMin);
        let bestK = 0, bestD = Infinity;
        for (let k = 0; k < info.ys.length; k++) {
          const d = Math.abs(info.ys[k] - target);
          if (d < bestD) { bestD = d; bestK = k; }
        }
        state.sliceHover = { mode: 'y', k: bestK };
        const j = info.yIndices[bestK];
        const rV = state.Ywork[j][info.xi];
        const fV = state.Yfilt[j][info.xi];
        const ang = state.angleLabels ? ` (${formatNumber(state.yValues[j])}°)` : '';
        if (out) out.textContent = `峰位 X ${formatNumber(state.x[info.xi], 9)} · 列 #${j + 1}${ang} · 原始 ${formatNumber(rV)} · 处理后 ${formatNumber(fV)} · 残差 ${formatNumber(rV - fV)}`;
      } else {
        const target = info.xMin + fx * (info.xMax - info.xMin);
        let bestI = info.xIndices[0], bestD = Infinity;
        for (let k = 0; k < info.xIndices.length; k++) {
          const idx = info.xIndices[k];
          const d = Math.abs(info.x[idx] - target);
          if (d < bestD) { bestD = d; bestI = idx; }
        }
        state.sliceHover = { mode: 'x', i: bestI };
        const rV = info.yR[bestI];
        const fV = info.yF[bestI];
        const bV = info.yBase?.[bestI];
        const baseStr = Number.isFinite(bV) ? ` · 基线 ${formatNumber(bV)}` : '';
        if (out) out.textContent = `X ${formatNumber(state.x[bestI], 10)} · 列 #${info.j + 1} · 原始 ${formatNumber(rV)}${baseStr} · 处理后 ${formatNumber(fV)} · 残差 ${formatNumber(rV - fV)}`;
      }
      schedule();
    });
    canvas.addEventListener('pointerleave', () => {
      if (state.sliceHover) {
        state.sliceHover = null;
        schedule();
      }
    });
  }

  function getColormapCssGradient(name) {
    const stops = COLORMAPS[name] || COLORMAPS.viridis;
    const parts = stops.map((rgb, i) => `rgb(${rgb[0]},${rgb[1]},${rgb[2]}) ${Math.round((i / Math.max(1, stops.length - 1)) * 100)}%`);
    return `linear-gradient(90deg, ${parts.join(', ')})`;
  }

  MF.renderer = {
    formatNumber,
    parseOptNum,
    getViewSelection,
    getColormapCssGradient,
    renderHeatmaps,
    renderSliceChart,
    bindHeatmapHover,
    bindSliceHover
  };
})();
