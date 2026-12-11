(() => {
  'use strict';

  const MF = (globalThis.MatrixFilter = globalThis.MatrixFilter || {});

  const COLORMAPS = {
    viridis: [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]],
    plasma:  [[13, 8, 135], [126, 3, 168], [204, 71, 120], [248, 149, 64], [240, 249, 33]],
    inferno: [[0, 0, 4], [87, 16, 110], [188, 55, 84], [249, 142, 9], [252, 255, 164]],
    turbo:   [[48, 18, 59], [40, 188, 235], [164, 252, 60], [251, 126, 33], [122, 4, 3]],
    gray:    [[15, 23, 42], [100, 116, 139], [203, 213, 225], [248, 250, 252]]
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

  function parseOptNum(id) {
    const raw = document.getElementById(id)?.value;
    if (raw === '' || raw === null || raw === undefined) return null;
    const v = Number(raw);
    return Number.isFinite(v) ? v : null;
  }

  function getViewSelection(state) {
    const nPts = state.x?.length || 0;
    const nSeries = state.Ywork.length;
    let xMin = parseOptNum('viewXMin');
    let xMax = parseOptNum('viewXMax');
    if (xMin !== null && xMax !== null && xMin > xMax) [xMin, xMax] = [xMax, xMin];

    const xIndices = [];
    for (let i = 0; i < nPts; i++) {
      const xv = state.x[i];
      if (xMin !== null && xv < xMin - 1e-9) continue;
      if (xMax !== null && xv > xMax + 1e-9) continue;
      xIndices.push(i);
    }
    const finalX = xIndices.length >= 2 ? xIndices : Array.from({ length: nPts }, (_, i) => i);

    let yMin = parseOptNum('viewYMin');
    let yMax = parseOptNum('viewYMax');
    if (yMin !== null && yMax !== null && yMin > yMax) [yMin, yMax] = [yMax, yMin];

    const yIndices = [];
    for (let j = 0; j < nSeries; j++) {
      const yv = state.yValues[j] ?? (j + 1);
      if (yMin !== null && yv < yMin - 1e-9) continue;
      if (yMax !== null && yv > yMax + 1e-9) continue;
      yIndices.push(j);
    }
    const finalY = yIndices.length >= 1 ? yIndices : Array.from({ length: nSeries }, (_, j) => j);

    let zMin = parseOptNum('viewZMin');
    let zMax = parseOptNum('viewZMax');
    if (zMin !== null && zMax !== null && zMin > zMax) [zMin, zMax] = [zMax, zMin];

    return { xIndices: finalX, yIndices: finalY, zMin, zMax };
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
    if (!Number.isFinite(mn) || mn >= mx) return [0, 1];
    return [mn, mx];
  }

  function applyZBounds(autoMin, autoMax, zMinUser, zMaxUser) {
    let lo = zMinUser !== null ? zMinUser : autoMin;
    let hi = zMaxUser !== null ? zMaxUser : autoMax;
    if (lo > hi) [lo, hi] = [hi, lo];
    if (hi - lo < 1e-12) hi = lo + 1;
    return [lo, hi];
  }

  function drawHeatmap(state, canvas, cols, vMin, vMax, showOutliers, key, xIndices, yIndices) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(320, Math.round(rect.width * dpr));
    const H = Math.max(240, Math.round(rect.height * dpr));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, W, H);

    const nY = yIndices.length;
    const nX = xIndices.length;
    if (!nY || !nX) return;

    const padL = Math.round(54 * dpr), padR = Math.round(60 * dpr);
    const padT = Math.round(14 * dpr), padB = Math.round(34 * dpr);
    const pW = Math.max(10, W - padL - padR);
    const pH = Math.max(10, H - padT - padB);
    state.plotRects[key] = { padL, padT, pW, pH, dpr, xIndices, yIndices };

    const cmap = document.getElementById('colormapSelect').value;
    const useLog = document.getElementById('chkLogScale').checked;
    const shiftLog = vMin < 1 ? (1 - vMin) : 0;
    const loS = useLog ? Math.log10(vMin + shiftLog) : vMin;
    const hiS = useLog ? Math.log10(vMax + shiftLog) : vMax;
    const span = Math.max(1e-12, hiS - loS);

    const img = ctx.createImageData(pW, pH);
    const data = img.data;
    for (let py = 0; py < pH; py++) {
      const yPos = Math.min(nY - 1, Math.floor((1 - py / pH) * nY));
      const col = cols[yIndices[yPos]];
      for (let px = 0; px < pW; px++) {
        const xPos = Math.min(nX - 1, Math.floor((px / pW) * nX));
        const val = col[xIndices[xPos]];
        const t = Number.isFinite(val)
          ? ((useLog ? Math.log10(Math.max(1e-9, val + shiftLog)) : val) - loS) / span
          : 0;
        const [r, g, b] = sampleColormap(cmap, t);
        const off = (py * pW + px) * 4;
        data[off] = r; data[off + 1] = g; data[off + 2] = b; data[off + 3] = 255;
      }
    }
    ctx.putImageData(img, padL, padT);

    if (showOutliers) {
      ctx.fillStyle = '#ff3b30';
      const rDot = Math.max(1.8 * dpr, 2);
      for (let yPos = 0; yPos < nY; yPos++) {
        const m = state.outlierMasks[yIndices[yPos]];
        const py = padT + (1 - (yPos + 0.5) / nY) * pH;
        for (let xPos = 0; xPos < nX; xPos++) {
          if (!m[xIndices[xPos]]) continue;
          const px = padL + ((xPos + 0.5) / nX) * pW;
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
      const selX = padL + ((selXPos + 0.5) / nX) * pW;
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
        const hx = padL + ((hXPos + 0.5) / nX) * pW;
        const hy = padT + (1 - (hYPos + 0.5) / nY) * pH;
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
        ctx.lineWidth = Math.max(1, dpr);
        ctx.beginPath();
        ctx.moveTo(hx, padT); ctx.lineTo(hx, padT + pH);
        ctx.moveTo(padL, hy); ctx.lineTo(padL + pW, hy);
        ctx.stroke();
      }
    }

    ctx.strokeStyle = 'rgba(226,232,240,0.45)';
    ctx.lineWidth = dpr;
    ctx.strokeRect(padL, padT, pW, pH);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = `${Math.round(10.5 * dpr)}px ui-monospace, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const xSpanTick = Math.abs(state.x[xIndices[nX - 1]] - state.x[xIndices[0]]);
    const xDec = xSpanTick < 5 ? 3 : (xSpanTick < 50 ? 2 : 1);
    for (let k = 0; k <= 5; k++) {
      const frac = k / 5;
      const xPos = Math.min(nX - 1, Math.round(frac * (nX - 1)));
      const px = padL + frac * pW;
      ctx.fillText(String(Number(state.x[xIndices[xPos]].toFixed(xDec))), px, padT + pH + 5 * dpr);
    }

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const r2 = state.headerRows[1] || state.headerRows[0] || [];
    const yTickSteps = Math.min(4, Math.max(1, nY - 1));
    for (let k = 0; k <= yTickSteps; k++) {
      const frac = yTickSteps > 0 ? (k / yTickSteps) : 0.5;
      const yPos = Math.min(nY - 1, Math.round(frac * (nY - 1)));
      const j = yIndices[yPos];
      const py = padT + (1 - frac) * pH;
      const lbl = r2[j + 1] !== undefined && r2[j + 1] !== '' ? String(r2[j + 1]).slice(0, 7) : `#${j + 1}`;
      ctx.fillText(lbl, padL - 6 * dpr, py);
    }

    const cbX = padL + pW + 10 * dpr;
    const cbW = Math.round(10 * dpr);
    for (let py = 0; py < pH; py++) {
      const [r, g, b] = sampleColormap(cmap, 1 - py / pH);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(cbX, padT + py, cbW, 1);
    }
    ctx.strokeStyle = 'rgba(226,232,240,0.45)';
    ctx.strokeRect(cbX, padT, cbW, pH);
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'left';
    ctx.font = `${Math.round(9.5 * dpr)}px ui-monospace, Consolas, monospace`;
    ctx.fillText(vMax.toFixed(0), cbX + cbW + 4 * dpr, padT + 4 * dpr);
    ctx.fillText(vMin.toFixed(0), cbX + cbW + 4 * dpr, padT + pH - 4 * dpr);
  }

  function renderHeatmaps(state) {
    if (!state.Ywork.length) return;
    const { xIndices, yIndices, zMin, zMax } = getViewSelection(state);
    const isResid = state.rightMode === 'residual';
    const rightCols = isResid ? (state.Yresid || state.Yfilt) : state.Yfilt;
    const [rMin, rMax] = computeMinMax(state.Ywork, xIndices, yIndices);
    const [fMin, fMax] = computeMinMax(rightCols, xIndices, yIndices);
    const shared = document.getElementById('chkSharedScale').checked && !isResid;
    const autoLoA = shared ? Math.min(rMin, fMin) : rMin;
    const autoHiA = shared ? Math.max(rMax, fMax) : rMax;
    const autoLoB = shared ? autoLoA : fMin;
    const autoHiB = shared ? autoHiA : fMax;
    const [loA, hiA] = applyZBounds(autoLoA, autoHiA, zMin, zMax);
    const [loB, hiB] = isResid ? [autoLoB, Math.max(autoLoB + 1e-12, autoHiB)] : applyZBounds(autoLoB, autoHiB, zMin, zMax);
    document.getElementById('viewZMin').placeholder = Number(autoLoA.toFixed(1));
    document.getElementById('viewZMax').placeholder = Number(autoHiA.toFixed(1));
    state.zData = [Math.min(rMin, fMin), Math.max(rMax, fMax)];
    const zTag = (zMin !== null || zMax !== null) ? ` · Z锁定 ${loA.toFixed(1)}~${hiA.toFixed(1)}` : '';
    document.getElementById('rawRangeLabel').textContent = `数据: ${rMin.toFixed(1)} ~ ${rMax.toFixed(1)}${zTag}`;
    document.getElementById('filtRangeLabel').textContent = isResid
      ? `扣除量: ${fMin.toFixed(1)} ~ ${fMax.toFixed(1)}`
      : `数据: ${fMin.toFixed(1)} ~ ${fMax.toFixed(1)}${zTag}`;
    const showOut = document.getElementById('chkShowOutliers').checked;
    drawHeatmap(state, document.getElementById('canvasRaw'), state.Ywork, loA, hiA, showOut, 'raw', xIndices, yIndices);
    drawHeatmap(state, document.getElementById('canvasFilt'), rightCols, loB, hiB, false, 'filt', xIndices, yIndices);
  }

  function renderSliceChart(state) {
    const canvas = document.getElementById('canvasSlice');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(320, Math.round(rect.width * dpr));
    const H = Math.max(180, Math.round(rect.height * dpr));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const ctx = canvas.getContext('2d');
    const cs = getComputedStyle(document.documentElement);
    ctx.fillStyle = cs.getPropertyValue('--slice-bg').trim() || '#ffffff';
    ctx.fillRect(0, 0, W, H);
    if (!state.Ywork.length) return;

    const { xIndices, yIndices, zMin, zMax } = getViewSelection(state);
    if (state.sliceMode === 'y') {
      const xi = Math.max(0, Math.min(state.x.length - 1, state.selectedXIdx || 0));
      const nY = yIndices.length;
      if (nY < 2) return;
      const ys = yIndices.map(j => state.yValues[j] ?? (j + 1));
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
      if (zMin !== null || zMax !== null) [vMin, vMax] = applyZBounds(vMin, vMax, zMin, zMax);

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
      yIndices.forEach((j, k) => {
        const px = tx(ys[k]), py = ty(state.Ywork[j][xi]);
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();

      ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 1.9 * dpr;
      ctx.beginPath();
      yIndices.forEach((j, k) => {
        const px = tx(ys[k]), py = ty(state.Yfilt[j][xi]);
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.fillStyle = '#2563eb';
      yIndices.forEach((j, k) => {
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
        ctx.fillText(val.toFixed(0), padL - 6 * dpr, padT + (k / 4) * pH);
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let k = 0; k <= 5; k++) {
        const val = yAxisMin + (k / 5) * (yAxisMax - yAxisMin);
        ctx.fillText(val.toFixed(1), padL + (k / 5) * pW, padT + pH + 5 * dpr);
      }
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillStyle = cs.getPropertyValue('--slice-title').trim() || '#0f172a';
      ctx.font = `bold ${Math.round(11 * dpr)}px -apple-system, sans-serif`;
      ctx.fillText(
        `峰位剖面 X = ${state.x[xi].toFixed(2)} (共 ${nY} 列) · 灰线: 原始 | 蓝线: 处理后 (可点击顶部「峰位送至单通道」进行偏振拟合)`,
        padL, 11 * dpr
      );
      return;
    }

    const j = state.selectedCol;
    const x = state.x;
    const yR = state.Ywork[j];
    const yF = state.Yfilt[j];
    const yBase = state.Ybase?.[j] || null;
    const showBase = !!(yBase && document.getElementById('chkShowBaseline')?.checked);
    const mask = state.outlierMasks[j];
    const n = xIndices.length;
    if (n < 2) return;

    const xMin = x[xIndices[0]], xMax = x[xIndices[n - 1]];
    let yMin = Infinity, yMax = -Infinity;
    for (let k = 0; k < n; k++) {
      const i = xIndices[k];
      if (Number.isFinite(yR[i])) { if (yR[i] < yMin) yMin = yR[i]; if (yR[i] > yMax) yMax = yR[i]; }
      if (Number.isFinite(yF[i])) { if (yF[i] < yMin) yMin = yF[i]; if (yF[i] > yMax) yMax = yF[i]; }
      if (showBase && Number.isFinite(yBase[i])) { if (yBase[i] < yMin) yMin = yBase[i]; if (yBase[i] > yMax) yMax = yBase[i]; }
    }
    if (!Number.isFinite(yMin) || yMin >= yMax) { yMin = 0; yMax = 1; }
    const padY = (yMax - yMin) * 0.08;
    yMin -= padY; yMax += padY;
    if (zMin !== null || zMax !== null) [yMin, yMax] = applyZBounds(yMin, yMax, zMin, zMax);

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
      ctx.fillText(val.toFixed(0), padL - 6 * dpr, padT + (k / 4) * pH);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const xSliceDec = Math.abs(xMax - xMin) < 5 ? 3 : (Math.abs(xMax - xMin) < 50 ? 2 : 1);
    for (let k = 0; k <= 5; k++) {
      const val = xMin + (k / 5) * (xMax - xMin);
      ctx.fillText(val.toFixed(xSliceDec), padL + (k / 5) * pW, padT + pH + 5 * dpr);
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
      padL, 11 * dpr
    );
  }

  function bindHeatmapHover(state, canvas, key, onResetZoom) {
    let rafId = 0;
    const scheduleDraw = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        renderHeatmaps(state);
      });
    };
    const toPlotCoords = e => {
      const info = state.plotRects[key];
      if (!info || !state.x || !state.Ywork.length) return null;
      const rect = canvas.getBoundingClientRect();
      const px = (e.clientX - rect.left) * info.dpr;
      const py = (e.clientY - rect.top) * info.dpr;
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
      const i = xIdx[Math.min(xIdx.length - 1, Math.max(0, Math.floor(c.fx * xIdx.length)))];
      const j = yIdx[Math.min(yIdx.length - 1, Math.max(0, Math.floor(c.fy * yIdx.length)))];
      return { i, j };
    };

    canvas.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      const c = toPlotCoords(e);
      if (!c || c.fx < 0 || c.fx > 1 || c.fy < 0 || c.fy > 1) return;
      state.dragZoom = { key, x0: c.px, y0: c.py, x1: c.px, y1: c.py, moved: false };
    });

    canvas.addEventListener('mousemove', e => {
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
        const h2 = state.headerRows[1]?.[hit.j + 1] ?? state.headerRows[0]?.[hit.j + 1] ?? `#${hit.j + 1}`;
        const baseStr = Number.isFinite(bV) ? ` | 基线 = ${bV.toFixed(2)}` : '';
        document.getElementById('hoverReadout').textContent =
          `X = ${xv.toFixed(2)} | 列 #${hit.j + 1} (${h2}) | 原始 = ${rV.toFixed(2)}${baseStr} | 处理后 = ${fV.toFixed(2)} | 扣除量 = ${(rV - fV).toFixed(2)}${state.outlierMasks[hit.j][hit.i] ? ' [已剔除异常点]' : ''}`;
      }
      scheduleDraw();
    });

    window.addEventListener('mouseup', () => {
      if (!state.dragZoom || state.dragZoom.key !== key) return;
      const d = state.dragZoom;
      state.dragZoom = null;
      const info = state.plotRects[key];
      if (d.moved && info && info.xIndices?.length >= 2 && info.yIndices?.length >= 1) {
        const fx0 = Math.max(0, Math.min(1, (Math.min(d.x0, d.x1) - info.padL) / info.pW));
        const fx1 = Math.max(0, Math.min(1, (Math.max(d.x0, d.x1) - info.padL) / info.pW));
        const fy0 = Math.max(0, Math.min(1, 1 - (Math.max(d.y0, d.y1) - info.padT) / info.pH));
        const fy1 = Math.max(0, Math.min(1, 1 - (Math.min(d.y0, d.y1) - info.padT) / info.pH));
        const i0 = info.xIndices[Math.min(info.xIndices.length - 1, Math.floor(fx0 * info.xIndices.length))];
        const i1 = info.xIndices[Math.min(info.xIndices.length - 1, Math.floor(fx1 * info.xIndices.length))];
        const j0 = info.yIndices[Math.min(info.yIndices.length - 1, Math.floor(fy0 * info.yIndices.length))];
        const j1 = info.yIndices[Math.min(info.yIndices.length - 1, Math.floor(fy1 * info.yIndices.length))];
        const xA = Math.min(state.x[i0], state.x[i1]), xB = Math.max(state.x[i0], state.x[i1]);
        const yA = Math.min(state.yValues[j0], state.yValues[j1]), yB = Math.max(state.yValues[j0], state.yValues[j1]);
        if (xB > xA) {
          document.getElementById('viewXMin').value = String(Number(xA.toPrecision(5)));
          document.getElementById('viewXMax').value = String(Number(xB.toPrecision(5)));
        }
        if (yB > yA) {
          document.getElementById('viewYMin').value = String(Number(yA.toPrecision(5)));
          document.getElementById('viewYMax').value = String(Number(yB.toPrecision(5)));
        }
        renderHeatmaps(state);
        renderSliceChart(state);
      } else {
        scheduleDraw();
      }
    });

    canvas.addEventListener('mouseleave', () => {
      if (!state.dragZoom) {
        state.hover = null;
        scheduleDraw();
      }
    });

    canvas.addEventListener('click', e => {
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
  }

  MF.renderer = {
    parseOptNum,
    getViewSelection,
    renderHeatmaps,
    renderSliceChart,
    bindHeatmapHover
  };
})();
