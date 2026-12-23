/**
 * raman-charts.js
 * Raman / PL 光谱总览图与多窗口偏振极化/展开图渲染引擎：
 * - 光谱交互（吸附寻峰、拖拽平移/缩放窗口缝宽、框选区间、底部缩放边界常驻标注）
 * - 单窗口卡片 / 多峰叠加卡片渲染，极坐标图与直角展开图构建
 */
class RamanChartRenderer {
  constructor(studio) {
    this.studio = studio;
  }

  getChartPalette() {
    const style = getComputedStyle(document.body);
    const token = name => style.getPropertyValue(name).trim();
    const isDark = document.body.dataset.theme === 'dark';
    return {
      foreground: token('--text-main'),
      muted: token('--text-muted'),
      grid: token('--border-subtle'),
      axis: token('--border-strong'),
      surface: token('--bg-surface'),
      tooltipSurface: token('--bg-surface-elevated'),
      accent: token(isDark ? '--border-active' : '--primary-600')
    };
  }

  isSymPeakLockEnabled() {
    return Boolean(document.getElementById('ramanChkSymPeakLock')?.checked);
  }

  findPeakInRange(xLow, xHigh) {
    const s = this.studio;
    if (!s.matrix || !s.summary) return null;
    const lo = Math.min(xLow, xHigh);
    const hi = Math.max(xLow, xHigh);
    const { shiftAxis } = s.matrix;
    const { mean, activeIndices } = s.summary;
    let bestShift = null;
    let bestVal = -Infinity;
    for (const idx of activeIndices) {
      const sh = shiftAxis[idx];
      if (sh >= lo && sh <= hi && mean[idx] > bestVal) {
        bestVal = mean[idx];
        bestShift = sh;
      }
    }
    return bestShift;
  }

  snapToLocalPeak(clickedShift, searchRadius = null) {
    const s = this.studio;
    if (!s.matrix || !s.summary) return clickedShift;
    const snapEnabled = document.getElementById('ramanChkSnapPeak')?.checked;
    if (!snapEnabled) return clickedShift;
    const radius = searchRadius ?? s.getAxisSpec().snapRadius;
    const { shiftAxis } = s.matrix;
    const { mean, activeIndices } = s.summary;
    let bestShift = clickedShift;
    let bestVal = -Infinity;
    for (const idx of activeIndices) {
      const x = shiftAxis[idx];
      if (Math.abs(x - clickedShift) <= radius && mean[idx] > bestVal) {
        bestVal = mean[idx];
        bestShift = x;
      }
    }
    return bestShift;
  }

  hitTestWindowBand(px, py) {
    const s = this.studio;
    if (!s.matrix || !s.spectrumChart) return null;
    if (!s.spectrumChart.containPixel('grid', [px, py])) return null;
    const enabled = s.windows.filter(w => w.enabled);
    const ordered = [
      ...enabled.filter(w => w.id === s.activeWindowId),
      ...enabled.filter(w => w.id !== s.activeWindowId)
    ];
    const edgeTol = 7;
    for (const win of ordered) {
      const xLow = win.center - win.halfWidth;
      const xHigh = win.center + win.halfWidth;
      const pxLow = s.spectrumChart.convertToPixel({ xAxisIndex: 0 }, xLow);
      const pxHigh = s.spectrumChart.convertToPixel({ xAxisIndex: 0 }, xHigh);
      if (!Number.isFinite(pxLow) || !Number.isFinite(pxHigh)) continue;
      if (!s.hwLocked && Math.abs(px - pxLow) <= edgeTol) return { win, mode: 'resize-left' };
      if (!s.hwLocked && Math.abs(px - pxHigh) <= edgeTol) return { win, mode: 'resize-right' };
      if (px >= pxLow - (s.hwLocked ? edgeTol : 0) && px <= pxHigh + (s.hwLocked ? edgeTol : 0)) return { win, mode: 'move' };
    }
    return null;
  }

  ensureSpectrumChart() {
    const s = this.studio;
    if (s.spectrumChart) return;
    const el = document.getElementById('ramanSpectrumChart');
    if (!el || typeof echarts === 'undefined') return;
    s.spectrumChart = echarts.init(el);
    el.addEventListener('wheel', event => {
      if (!event.shiftKey || event.ctrlKey || event.altKey || event.metaKey ||
          !this.intensityDomain || this._lastSpectrumDisplayMode === 'heatmap') return;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const y = (event.clientY - rect.top) * s.spectrumChart.getHeight() / rect.height;
      const delta = event.deltaY || event.deltaX;
      if (!delta || !s.spectrumChart.containPixel('grid', [s.spectrumChart.getWidth() / 2, y])) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
      this.zoomIntensityAt(y, delta * units);
    }, { capture: true, passive: false });

    const zr = s.spectrumChart.getZr();
    zr.on('mousedown', (e) => {
      if (e.event?.shiftKey || s.brushEnabled || !s.matrix) return;
      const hit = this.hitTestWindowBand(e.offsetX, e.offsetY);
      if (!hit) return;
      const xVal = s.spectrumChart.convertFromPixel({ xAxisIndex: 0 }, e.offsetX);
      if (!Number.isFinite(xVal)) return;
      s.activeWindowId = hit.win.id;
      s.justDragged = false;
      s.dragState = {
        win: hit.win,
        mode: hit.mode,
        offsetShift: xVal - hit.win.center,
        origLeft: hit.win.center - hit.win.halfWidth,
        origRight: hit.win.center + hit.win.halfWidth
      };
      el.style.cursor = hit.mode === 'move' ? 'grabbing' : 'ew-resize';
      e.event?.preventDefault?.();
    });

    zr.on('mousemove', (e) => {
      if (s.brushEnabled || !s.matrix) return;
      if (s.dragState) {
        const xVal = s.spectrumChart.convertFromPixel({ xAxisIndex: 0 }, e.offsetX);
        if (!Number.isFinite(xVal)) return;
        s.justDragged = true;
        const { win, mode, offsetShift, origLeft, origRight } = s.dragState;
        const spec = s.getAxisSpec();
        const prec = spec.decimals + 1;
        const minHw = spec.minHalfWidth;
        const clampedX = Math.max(s.matrix.shiftMin, Math.min(s.matrix.shiftMax, xVal));

        if (mode === 'move') {
          win.center = Number(Math.max(s.matrix.shiftMin, Math.min(s.matrix.shiftMax, clampedX - offsetShift)).toFixed(prec));
        } else if (mode === 'resize-left') {
          if (this.isSymPeakLockEnabled()) {
            const symHw = Math.max(minHw, Math.abs(win.center - clampedX));
            win.halfWidth = Number(symHw.toFixed(prec));
          } else {
            const newLeft = Math.min(origRight - minHw * 2, clampedX);
            win.center = Number(((newLeft + origRight) / 2).toFixed(prec));
            win.halfWidth = Number(Math.max(minHw, (origRight - newLeft) / 2).toFixed(prec));
          }
        } else if (mode === 'resize-right') {
          if (this.isSymPeakLockEnabled()) {
            const symHw = Math.max(minHw, Math.abs(clampedX - win.center));
            win.halfWidth = Number(symHw.toFixed(prec));
          } else {
            const newRight = Math.max(origLeft + minHw * 2, clampedX);
            win.center = Number(((origLeft + newRight) / 2).toFixed(prec));
            win.halfWidth = Number(Math.max(minHw, (newRight - origLeft) / 2).toFixed(prec));
          }
        }
        s.syncAutoWindowName(win);

        if (!s.dragRafId) {
          s.dragRafId = requestAnimationFrame(() => {
            s.dragRafId = null;
            s.recomputeAndRender();
          });
        }
        return;
      }

      const hit = this.hitTestWindowBand(e.offsetX, e.offsetY);
      el.style.cursor = hit ? (hit.mode === 'move' ? 'grab' : 'ew-resize') : 'crosshair';
    });

    window.addEventListener('mouseup', () => {
      if (!s.dragState) return;
      const { win, mode } = s.dragState;
      s.dragState = null;
      el.style.cursor = 'crosshair';
      if (s.justDragged) {
        const spec = s.getAxisSpec();
        if (this.isSymPeakLockEnabled() && mode === 'move') {
          const locked = this.findPeakInRange(win.center - win.halfWidth, win.center + win.halfWidth);
          if (locked !== null) {
            win.center = Number(locked.toFixed(spec.decimals + 1));
            s.syncAutoWindowName(win);
          }
        }
        s.recomputeAndRender();
        s.showToast(`已调整窗口 ${s.formatAxisNum(win.center)} ± ${s.formatAxisNum(win.halfWidth, true)} ${spec.unit}`);
        setTimeout(() => { s.justDragged = false; }, 50);
      }
    });

    zr.on('click', (e) => {
      if (e.event?.shiftKey || s.brushEnabled || s.justDragged || !s.matrix) return;
      if (!s.spectrumChart.containPixel('grid', [e.offsetX, e.offsetY])) return;
      const hit = this.hitTestWindowBand(e.offsetX, e.offsetY);
      const clickAction = document.getElementById('ramanSelectClickAction').value;
      if (hit && clickAction !== 'create') {
        if (s.activeWindowId !== hit.win.id) {
          s.activeWindowId = hit.win.id;
          s.updateQuickBar();
          s.updateSharedKpiRibbon();
          s.renderWindowList();
          this.renderSpectrumChart();
          this.renderPreviewCharts();
        }
        return;
      }

      const rawShift = s.spectrumChart.convertFromPixel({ xAxisIndex: 0 }, e.offsetX);
      if (!Number.isFinite(rawShift)) return;
      const spec = s.getAxisSpec();
      const snappedShift = Number(this.snapToLocalPeak(rawShift).toFixed(spec.decimals + 1));

      if (clickAction === 'create' || s.windows.length === 0) {
        const active = s.getActiveWindow();
        const hw = (s.hwLocked && active) ? active.halfWidth : spec.defaultHalfWidth;
        s.addWindow(snappedShift, hw);
        s.showToast(`已新建窗口 ${s.formatAxisNum(snappedShift)} ± ${s.formatAxisNum(hw, true)} ${spec.unit}`);
      } else {
        const target = s.getActiveWindow();
        target.center = snappedShift;
        s.syncAutoWindowName(target);
        s.showToast(`已定位窗口至 ${s.formatAxisNum(snappedShift)} ${spec.unit}`);
      }
      s.recomputeAndRender();
    });

    s.spectrumChart.on('brushEnd', (params) => {
      if (!s.matrix || !params.areas || params.areas.length === 0) return;
      const range = params.areas[0].coordRange;
      if (!Array.isArray(range) || range.length < 2) return;
      const spec = s.getAxisSpec();
      const x1 = Math.min(range[0], range[1]);
      const x2 = Math.max(range[0], range[1]);
      const span = x2 - x1;
      if (span < spec.minHalfWidth) return;

      const prec = spec.decimals + 1;
      const lockedPeak = this.isSymPeakLockEnabled() ? this.findPeakInRange(x1, x2) : null;
      const center = Number((lockedPeak !== null ? lockedPeak : ((x1 + x2) / 2)).toFixed(prec));
      const target = s.getActiveWindow();
      const halfWidth = (s.hwLocked && target)
        ? target.halfWidth
        : Number(Math.max(spec.minHalfWidth, span / 2).toFixed(prec));
      if (target) {
        target.center = center;
        target.halfWidth = halfWidth;
        s.syncAutoWindowName(target);
      } else {
        s.addWindow(center, halfWidth);
      }
      s.spectrumChart.dispatchAction({ type: 'brush', areas: [] });
      s.showToast(`${lockedPeak !== null ? '已锁峰对称框选' : '已框选区间'} ${s.formatAxisNum(center)} ± ${s.formatAxisNum(halfWidth, true)} ${spec.unit}${s.hwLocked ? '（半缝宽已锁定）' : ''}`);
      s.recomputeAndRender();
    });

    s.spectrumChart.on('datazoom', event => {
      const zooms = event.batch || [event];
      const yOnly = zooms.every(zoom => zoom.dataZoomId === 'spectrum-y-slider');
      const xOnly = zooms.every(zoom => zoom.dataZoomId?.startsWith('spectrum-x-'));
      const options = s.spectrumChart.getOption().dataZoom;
      if (!yOnly) this.updateSpectrumZoomLabels(false, options);
      if (!xOnly) {
        this.pendingIntensityBounds = null;
        this.updateIntensityInputs(false, options);
        this.setIntensityHint();
      }
    });
  }

  updateSpectrumZoomLabels(redraw = false, zooms = this.studio.spectrumChart?.getOption()?.dataZoom) {
    const s = this.studio;
    if (!s.spectrumChart || !s.spectrumZoomRange) return;
    const { min, max } = s.spectrumZoomRange;
    if (!Number.isFinite(min) || !Number.isFinite(max)) return;
    const dz = zooms?.find(zoom => zoom.id === 'spectrum-x-slider');
    if (!dz) return;
    const startVal = Number.isFinite(dz?.startValue)
      ? dz.startValue
      : min + (max - min) * ((Number.isFinite(dz?.start) ? dz.start : 0) / 100);
    const endVal = Number.isFinite(dz?.endValue)
      ? dz.endValue
      : min + (max - min) * ((Number.isFinite(dz?.end) ? dz.end : 100) / 100);
    const rangeChanged = this.setSpectrumZoomBounds(startVal, endVal);
    if (!rangeChanged && !redraw) return;
    const spec = s.getAxisSpec();
    const startRounded = Number(startVal.toFixed(spec.decimals));
    const endRounded = Number(endVal.toFixed(spec.decimals));
    const minStr = `${startRounded} ${spec.unit}`;
    const maxStr = `${endRounded} ${spec.unit}`;
    const isDark = document.body.dataset.theme === 'dark';
    const textColor = isDark ? '#cbd5e1' : '#475569';
    s.spectrumChart.setOption({
      graphic: [
        {
          id: 'zoomMinLabel',
          type: 'text',
          left: 8,
          bottom: 10,
          silent: true,
          style: { text: minStr, fill: textColor, font: '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' }
        },
        {
          id: 'zoomMaxLabel',
          type: 'text',
          right: 8,
          bottom: 10,
          silent: true,
          style: { text: maxStr, fill: textColor, font: '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' }
        }
      ]
    });
  }

  setSpectrumZoomBounds(startVal, endVal) {
    const s = this.studio;
    const { min, max } = s.spectrumZoomRange;
    // A percent-to-value round trip in ECharts can drift beyond an endpoint by a few ulps.
    const tolerance = 32 * Number.EPSILON * Math.max(1, Math.abs(min), Math.abs(max));
    if (Math.abs(startVal - min) <= tolerance) startVal = min;
    if (Math.abs(endVal - max) <= tolerance) endVal = max;
    const last = s.currentZoomBounds;
    const rangeChanged = last?.start !== startVal || last?.end !== endVal || last?.fullMin !== min || last?.fullMax !== max;
    if (!rangeChanged) return false;
    const spec = s.getAxisSpec();
    const startRounded = Number(startVal.toFixed(spec.decimals));
    const endRounded = Number(endVal.toFixed(spec.decimals));
    const isCropped = startVal > min || endVal < max;
    s.currentZoomBounds = { start: startVal, end: endVal, fullMin: min, fullMax: max, isCropped };

    const cropMinEl = document.getElementById('ramanInputCropMin');
    const cropMaxEl = document.getElementById('ramanInputCropMax');
    const cropBadge = document.getElementById('ramanCropBadge');
    if (cropMinEl && document.activeElement !== cropMinEl) cropMinEl.value = String(startVal);
    if (cropMaxEl && document.activeElement !== cropMaxEl) cropMaxEl.value = String(endVal);
    if (s.recipeChanged) {
      clearTimeout(this.recipeZoomTimer);
      this.recipeZoomTimer = setTimeout(() => s.recipeChanged(), 200);
    }
    if (cropBadge) cropBadge.textContent = isCropped ? `${startRounded} ~ ${endRounded} ${spec.unit}` : '全范围';
    return true;
  }

  syncSpectrumDomain() {
    const s = this.studio;
    const indices = s.summary.activeIndices;
    const xMin = indices.length ? s.matrix.shiftAxis[indices[0]] : s.matrix.shiftMin;
    const xMax = indices.length ? s.matrix.shiftAxis[indices.at(-1)] : s.matrix.shiftMax;
    s.spectrumZoomRange = { min: Math.min(xMin, xMax), max: Math.max(xMin, xMax) };
    return s.spectrumZoomRange;
  }

  applyCropRangeToZoom(minVal, maxVal) {
    const s = this.studio;
    if (!s.spectrumZoomRange) return;
    const { min, max } = s.spectrumZoomRange;
    const lo = Number.isFinite(minVal) ? Math.max(min, Math.min(max, minVal)) : min;
    const hi = Number.isFinite(maxVal) ? Math.max(min, Math.min(max, maxVal)) : max;
    const startValue = Math.min(lo, hi);
    const endValue = Math.max(lo, hi);
    if (endValue <= startValue) return;
    if (s.pendingRender || !s.spectrumChart || this._lastSpectrumDisplayMode === 'heatmap') {
      this.setSpectrumZoomBounds(startValue, endValue);
      return;
    }
    s.spectrumChart.dispatchAction({
      type: 'dataZoom',
      dataZoomId: 'spectrum-x-slider',
      startValue,
      endValue
    });
    this.updateSpectrumZoomLabels();
  }

  updateIntensityInputs(force = false, zooms = this.studio.spectrumChart?.getOption()?.dataZoom) {
    const range = this.intensityDomain;
    const zoom = zooms?.find(item => item.id === 'spectrum-y-slider');
    if (!range || !zoom) return;
    const span = range.max - range.min;
    const lo = Number.isFinite(zoom.startValue) ? zoom.startValue : range.min + span * (zoom.start ?? 0) / 100;
    const hi = Number.isFinite(zoom.endValue) ? zoom.endValue : range.min + span * (zoom.end ?? 100) / 100;
    this.syncIntensityInputs(lo, hi, force);
  }

  syncIntensityInputs(lo, hi, force = false) {
    this.intensityBounds = { lo, hi };
    for (const [id, value] of [['ramanIntensityMin', lo], ['ramanIntensityMax', hi]]) {
      const input = document.getElementById(id);
      if ((force || document.activeElement !== input) && input.value !== String(value)) input.value = String(value);
    }
  }

  setIntensityHint(message = 'Shift + 滚轮缩放 Y 轴') {
    const hint = document.getElementById('ramanIntensityHint');
    if (hint.textContent !== message) hint.textContent = message;
  }

  applyIntensityRange(min, max) {
    const range = this.intensityDomain;
    const s = this.studio;
    if (!range || !s.spectrumChart || this._lastSpectrumDisplayMode === 'heatmap') return;
    const lo = Math.max(min, range.min);
    const hi = Math.min(max, range.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || !(lo < hi)) {
      s.showToast('请填写有效的 Y 下限和上限，并使区间与光谱的强度范围相交。', true);
      return;
    }
    this.pendingIntensityBounds = null;
    this.setIntensityWindow(lo, hi, true);
    this.setIntensityHint(lo !== min || hi !== max ? 'Y 范围已限制在当前光谱强度范围内' : undefined);
  }

  setIntensityWindow(lo, hi, force = false) {
    this.studio.spectrumChart.dispatchAction({
      type: 'dataZoom', dataZoomId: 'spectrum-y-slider', startValue: lo, endValue: hi
    }, { silent: true });
    this.syncIntensityInputs(lo, hi, force);
  }

  zoomIntensityAt(pixelY, delta) {
    const domain = this.intensityDomain;
    const rendered = this.intensityBounds;
    const bounds = this.pendingIntensityBounds || rendered;
    if (!domain || !rendered) return;
    const pivot = this.studio.spectrumChart.convertFromPixel({ yAxisIndex: 0 }, pixelY);
    if (!Number.isFinite(pivot)) return;
    const span = bounds.hi - bounds.lo;
    const fullSpan = domain.max - domain.min;
    if (!(span > 0) || !(fullSpan > 0)) return;
    const factor = Math.exp(Math.max(-0.75, Math.min(0.75, delta / 500)));
    const nextSpan = Math.max(fullSpan / 1e9, Math.min(fullSpan, span * factor));
    const weight = Math.max(0, Math.min(1, (pivot - rendered.lo) / (rendered.hi - rendered.lo)));
    const anchor = bounds.lo + span * weight;
    const lo = Math.max(domain.min, Math.min(domain.max - nextSpan, anchor - nextSpan * weight));
    const hi = Math.min(domain.max, lo + nextSpan);
    if (!(hi > lo) || (lo === bounds.lo && hi === bounds.hi)) return;
    this.pendingIntensityBounds = { lo, hi };
    if (this.intensityZoomFrame) return;
    this.intensityZoomFrame = requestAnimationFrame(() => {
      this.intensityZoomFrame = null;
      const next = this.pendingIntensityBounds;
      this.pendingIntensityBounds = null;
      if (next && this._lastSpectrumDisplayMode !== 'heatmap') {
        this.setIntensityWindow(next.lo, next.hi);
        this.setIntensityHint();
      }
    });
  }

  fitVisibleIntensity(focusWeak = false) {
    const s = this.studio;
    const domain = this.intensityDomain;
    const view = s.currentZoomBounds;
    if (!domain || !view || this._lastSpectrumDisplayMode === 'heatmap') return;
    const selection = s.spectrumChart.getOption().legend?.[0]?.selected || {};
    const visibleTraces = this.intensityTraces.filter(trace => selection[trace.name] !== false);
    const mainTrace = this.intensityTraces.at(-1);
    const traces = focusWeak ? visibleTraces.filter(trace => trace === mainTrace) : visibleTraces;
    let lo = Infinity;
    let hi = -Infinity;
    const values = [];
    for (const trace of traces) {
      for (const [x, y] of trace.data) {
        if (x < view.start || x > view.end || !Number.isFinite(y)) continue;
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
        if (focusWeak) values.push(y);
      }
    }
    if (!Number.isFinite(lo)) {
      s.showToast('当前 X 轴范围内没有可用于适配的可见光谱点。', true);
      return;
    }
    const canFocus = focusWeak && values.length >= 20;
    if (canFocus) {
      values.sort((a, b) => a - b);
      lo = values[Math.floor((values.length - 1) * .02)];
      hi = values[Math.floor((values.length - 1) * .95)];
    }
    const padding = Math.max((hi - lo) * .06, (domain.max - domain.min) * 1e-8);
    this.applyIntensityRange(lo - padding, hi + padding);
    if (canFocus) this.setIntensityHint('弱峰视图 · 显示主曲线第 2 至第 95 百分位附近，强峰和低谷可能超出视野');
    else if (focusWeak) this.setIntensityHint('可见点少于 20 个，已按完整强度范围显示');
  }

  resetSpectrumZoom(yOnly = false) {
    const chart = this.studio.spectrumChart;
    if (!chart) return;
    this.pendingIntensityBounds = null;
    if (this.intensityDomain && this._lastSpectrumDisplayMode !== 'heatmap') {
      this.setIntensityWindow(this.intensityDomain.min, this.intensityDomain.max, true);
      this.setIntensityHint();
    }
    if (!yOnly && this._lastSpectrumDisplayMode !== 'heatmap') {
      chart.dispatchAction({ type: 'dataZoom', dataZoomId: 'spectrum-x-slider', start: 0, end: 100 });
    }
  }

  renderSpectrumChart() {
    const s = this.studio;
    if (!s.matrix || !s.summary || !s.spectrumChart) return;
    const { foreground: textColor, grid: gridColor, accent, axis, tooltipSurface } = this.getChartPalette();
    const displayMode = document.getElementById('ramanSelectSpectrumDisplay').value;
    const { shiftAxis, spectra } = s.matrix;
    const { mean, min, max, activeIndices } = s.summary;
    const spec = s.getAxisSpec();
    const controls = document.getElementById('ramanIntensityControls');
    const resetZoom = document.getElementById('ramanBtnResetZoom');
    resetZoom.disabled = displayMode === 'heatmap';
    const { min: xMin, max: xMax } = this.syncSpectrumDomain();
    const sourceChanged = this.intensitySource !== s.rawMatrix;
    const resetX = sourceChanged || this.spectrumAxisMode !== spec.id || !s.currentZoomBounds;
    this.intensitySource = s.rawMatrix;
    this.spectrumAxisMode = spec.id;
    if (sourceChanged) {
      this.intensityBounds = null;
      this.intensityDomain = null;
    }

    if (displayMode === 'heatmap') {
      controls.hidden = true;
      this.pendingIntensityBounds = null;
      const polarCfg = s.getPolarConfig();
      const rotDir = polarCfg.rotationDir === -1 ? -1 : 1;
      const maxCols = 96;
      const maxRows = 48;
      const stepIdx = Math.max(1, Math.ceil(activeIndices.length / maxCols));
      const stepRow = Math.max(1, Math.ceil(spectra.length / maxRows));
      const sampledIdx = [];
      for (let k = 0; k < activeIndices.length; k += stepIdx) sampledIdx.push(activeIndices[k]);
      const sampledRows = [];
      for (let r = 0; r < spectra.length; r += stepRow) sampledRows.push(r);
      const xLabels = sampledIdx.map(i => Number(shiftAxis[i].toFixed(spec.decimals)));
      const yLabels = sampledRows.map((si) => {
        const rawOpt = (polarCfg.startAngle + si * polarCfg.stepAngle) * polarCfg.opticalFactor * rotDir;
        const calOpt = rawOpt + (polarCfg.angleOffset || 0);
        return `${Number(calOpt.toFixed(1))}°`;
      });
      const heatData = [];
      let vMin = Infinity;
      let vMax = -Infinity;
      for (let yi = 0; yi < sampledRows.length; yi++) {
        const col = spectra[sampledRows[yi]];
        for (let xi = 0; xi < sampledIdx.length; xi++) {
          const val = col[sampledIdx[xi]];
          if (Number.isFinite(val)) {
            if (val < vMin) vMin = val;
            if (val > vMax) vMax = val;
            heatData.push([xi, yi, val]);
          }
        }
      }
      if (!Number.isFinite(vMin)) { vMin = 0; vMax = 1; }
      else if (vMin === vMax) {
        const padding = Math.max(Math.abs(vMin) * .01, 1e-12);
        vMin -= padding;
        vMax += padding;
      }
      s.spectrumChart.setOption({
        animation: false,
        tooltip: {
          position: 'top',
          backgroundColor: tooltipSurface,
          borderColor: axis,
          textStyle: { color: textColor, fontSize: 11 },
          formatter: (p) => {
            const [xi, yi, val] = p.value || [];
            return `<strong>${xLabels[xi]} ${spec.unit}</strong><br>光学角: <strong>${yLabels[yi]}</strong><br>强度: <strong>${val}</strong>`;
          }
        },
        grid: { left: 56, right: 64, top: 28, bottom: 44 },
        xAxis: {
          type: 'category',
          data: xLabels,
          name: spec.axisTitle,
          nameLocation: 'middle',
          nameGap: 24,
          axisLabel: { color: textColor, fontSize: 10 },
          nameTextStyle: { color: textColor, fontSize: 11, fontWeight: 600 },
          splitArea: { show: false }
        },
        yAxis: {
          type: 'category',
          data: yLabels,
          name: '光学角',
          axisLabel: { color: textColor, fontSize: 9.5 },
          nameTextStyle: { color: textColor, fontSize: 10, fontWeight: 600 },
          splitArea: { show: false }
        },
        visualMap: {
          min: vMin,
          max: vMax,
          calculable: true,
          orient: 'vertical',
          right: 6,
          top: 'center',
          itemHeight: 140,
          itemWidth: 10,
          textStyle: { color: textColor, fontSize: 9.5 },
          inRange: {
            color: ['#0f172a', '#1d4ed8', '#0ea5e9', '#10b981', '#facc15', '#f97316']
          }
        },
        series: [{
          name: '二维偏振热图',
          type: 'heatmap',
          progressive: 0,
          data: heatData,
          emphasis: { itemStyle: { borderColor: '#ffffff', borderWidth: 1 } }
        }]
      }, true);
      this._lastSpectrumDisplayMode = 'heatmap';
      if (resetX) {
        const start = document.getElementById('ramanInputCropMin').valueAsNumber;
        const end = document.getElementById('ramanInputCropMax').valueAsNumber;
        this.applyCropRangeToZoom(start, end);
      }
      return;
    }

    const switchingFromHeatmap = this._lastSpectrumDisplayMode === 'heatmap';
    const baseline = s.lastBaselineInfo;
    const intensityMode = [displayMode, baseline?.method, baseline?.clampZero, baseline?.customValue].join('|');
    const resetY = this.intensityMode !== intensityMode || sourceChanged;
    this.intensityMode = intensityMode;
    if (resetY || resetX) this.pendingIntensityBounds = null;
    this._lastSpectrumDisplayMode = displayMode;

    const series = [];
    const spectralPoints = valueAt => {
      const points = [];
      let previous = -1;
      for (const index of activeIndices) {
        if (previous >= 0 && index > previous + 1) points.push([shiftAxis[previous + 1], null]);
        points.push([shiftAxis[index], valueAt(index)]);
        previous = index;
      }
      return points;
    };
    const markAreaData = s.windows
      .filter(w => w.enabled)
      .map(w => ([
        {
          name: w.name,
          xAxis: w.center - w.halfWidth,
          itemStyle: {
            color: w.color,
            opacity: w.id === s.activeWindowId ? 0.28 : 0.12,
            borderColor: w.color,
            borderWidth: w.id === s.activeWindowId ? 1.5 : 0
          },
          label: { show: true, position: 'insideTop', formatter: w.name, color: w.color, fontSize: 11, fontWeight: 'bold' }
        },
        { xAxis: w.center + w.halfWidth }
      ]));

    const showBaseCmp = Boolean(document.getElementById('ramanChkBaselineCompare')?.checked) &&
      Boolean(s.lastBaselineInfo?.applied) && Boolean(s.preBaselineMatrix) &&
      s.preBaselineMatrix.rowCount === spectra[0]?.length;

    if (displayMode === 'single') {
      const idx = Math.min(spectra.length - 1, Math.max(0, Number(document.getElementById('ramanRangeSingleSpec').value) || 0));
      if (showBaseCmp && s.preBaselineMatrix.spectra[idx]) {
        const preSpec = s.preBaselineMatrix.spectra[idx];
        series.push({
          name: `原始单谱 #${idx + 1}`,
          type: 'line',
          showSymbol: false,
          data: spectralPoints(i => preSpec[i]),
          itemStyle: { color: '#94a3b8' },
          lineStyle: { width: 1.3, type: 'dashed', color: '#94a3b8' }
        });
        series.push({
          name: `扣除背底 #${idx + 1}`,
          type: 'line',
          showSymbol: false,
          data: spectralPoints(i => preSpec[i] - spectra[idx][i]),
          itemStyle: { color: '#d97706' },
          lineStyle: { width: 1.6, type: 'dotted', color: '#d97706' }
        });
      }
      const activeWin = s.getActiveWindow();
      const centerMarkLine = activeWin && activeWin.enabled ? {
        silent: true,
        symbol: ['none', 'none'],
        label: { show: false },
        lineStyle: { width: 1, type: 'dashed', color: activeWin.color, opacity: 0.75 },
        data: [{ xAxis: activeWin.center }]
      } : undefined;
      series.push({
        name: showBaseCmp ? `扣背底净谱 #${idx + 1}` : `光谱 #${idx + 1}`,
        type: 'line',
        showSymbol: false,
        data: spectralPoints(i => spectra[idx][i]),
        itemStyle: { color: accent },
        lineStyle: { width: 1.8, color: accent },
        markArea: { silent: true, data: markAreaData },
        markLine: centerMarkLine
      });
    } else if (displayMode === 'modulation') {
      const mod = s.summary.modulation || mean;
      series.push({
        name: '偏振调制幅度 (Max - Min)',
        type: 'line',
        showSymbol: false,
        data: spectralPoints(i => mod[i]),
        lineStyle: { width: 1.8, color: '#7c3aed' },
        areaStyle: { color: 'rgba(124, 58, 237, 0.10)' },
        markArea: { silent: true, data: markAreaData }
      });
    } else {
      if (displayMode === 'minmax') {
        series.push({
          name: '最大包络',
          type: 'line',
          showSymbol: false,
          data: spectralPoints(i => max[i]),
          lineStyle: { width: 1, type: 'dashed', color: '#94a3b8' }
        });
        series.push({
          name: '最小包络',
          type: 'line',
          showSymbol: false,
          data: spectralPoints(i => min[i]),
          lineStyle: { width: 1, type: 'dashed', color: '#cbd5e1' }
        });
      }
      if (showBaseCmp) {
        const preSummary = s.preBaselineSummary || RamanEngine.computeSummarySpectra(s.preBaselineMatrix, s.getRayleighConfig());
        const baseMean = s.matrix.baselineMean;
        series.push({
          name: '扣背底前平均谱',
          type: 'line',
          showSymbol: false,
          data: spectralPoints(i => preSummary.mean[i]),
          itemStyle: { color: '#64748b' },
          lineStyle: { width: 1.35, type: 'dashed', color: '#64748b' }
        });
        series.push({
          name: '扣除背底均值',
          type: 'line',
          showSymbol: false,
          data: spectralPoints(i => baseMean ? baseMean[i] : preSummary.mean[i] - mean[i]),
          itemStyle: { color: '#d97706' },
          lineStyle: { width: 1.7, type: 'dotted', color: '#d97706' }
        });
      }
      const activeWin = s.getActiveWindow();
      const centerMarkLine = activeWin && activeWin.enabled ? {
        silent: true,
        symbol: ['none', 'none'],
        label: { show: false },
        lineStyle: { width: 1, type: 'dashed', color: activeWin.color, opacity: 0.75 },
        data: [{ xAxis: activeWin.center }]
      } : undefined;
      series.push({
        name: showBaseCmp ? '扣背底净平均谱' : '平均光谱',
        type: 'line',
        showSymbol: false,
        data: spectralPoints(i => mean[i]),
        itemStyle: { color: accent },
        lineStyle: { width: 1.8, color: accent },
        markArea: { silent: true, data: markAreaData },
        markLine: centerMarkLine
      });
    }

    let intensityMin = Infinity;
    let intensityMax = -Infinity;
    for (const trace of series) {
      for (const [, y] of trace.data) {
        if (!Number.isFinite(y)) continue;
        intensityMin = Math.min(intensityMin, y);
        intensityMax = Math.max(intensityMax, y);
      }
    }
    if (Number.isFinite(intensityMin) && intensityMin === intensityMax) {
      const padding = Math.max(Math.abs(intensityMin) * 0.01, 1e-6);
      intensityMin -= padding;
      intensityMax += padding;
    }
    const previous = this.intensityBounds;
    const previousDomain = this.intensityDomain;
    const keepY = !resetY && previous && previousDomain &&
      (previous.lo > previousDomain.min || previous.hi < previousDomain.max);
    this.intensityDomain = Number.isFinite(intensityMax - intensityMin)
      ? { min: intensityMin, max: intensityMax } : null;
    this.intensityTraces = series;
    controls.hidden = !this.intensityDomain;
    const startValue = keepY ? Math.max(intensityMin, previous.lo) : intensityMin;
    const endValue = keepY ? Math.min(intensityMax, previous.hi) : intensityMax;
    const yZoomWindow = keepY && startValue < endValue ? { startValue, endValue } : { start: 0, end: 100 };
    if (!keepY || !(startValue < endValue)) this.setIntensityHint();
    let xZoomWindow = {};
    if (resetX || switchingFromHeatmap) {
      const startValue = Math.max(xMin, document.getElementById('ramanInputCropMin').valueAsNumber);
      const endValue = Math.min(xMax, document.getElementById('ramanInputCropMax').valueAsNumber);
      xZoomWindow = startValue < endValue ? { startValue, endValue } : { start: 0, end: 100 };
    }

    s.spectrumChart.setOption({
      animation: false,
      tooltip: {
        trigger: 'axis',
        backgroundColor: tooltipSurface,
        borderColor: axis,
        textStyle: { color: textColor },
        axisPointer: { type: 'cross' },
        formatter: (params) => {
          if (!Array.isArray(params) || params.length === 0) return '';
          const shift = Number(params[0].value?.[0]);
          const comp = Number.isFinite(shift) ? RamanEngine.formatCompanionUnit(shift, spec.id) : '';
          const headerVal = Number.isFinite(shift) ? `${shift.toFixed(spec.decimals + 1)} ${spec.unit}${comp ? ` (${comp})` : ''}` : '';
          const lines = [`<strong>${headerVal}</strong>`];
          for (const p of params) {
            const val = p.value?.[1];
            lines.push(`${p.marker}${p.seriesName}: <strong>${Number.isFinite(val) ? Number(val.toPrecision(8)) : ''}</strong>`);
          }
          return lines.join('<br>');
        }
      },
      brush: {
        toolbox: ['clear'],
        xAxisIndex: 0,
        brushStyle: { borderWidth: 1, color: 'rgba(37,99,235,0.18)', borderColor: '#2563eb' }
      },
      legend: {
        show: series.length > 1,
        top: 2,
        right: 46,
        itemWidth: 16,
        itemHeight: 8,
        textStyle: { color: textColor, fontSize: 10.5 }
      },
      grid: { left: 56, right: 42, top: series.length > 1 ? 32 : 26, bottom: 74 },
      xAxis: {
        type: 'value',
        name: spec.axisTitle,
        nameLocation: 'middle',
        nameGap: 22,
        min: 'dataMin',
        max: 'dataMax',
        axisLabel: {
          color: textColor,
          fontSize: 10,
          formatter: (v) => Number.isFinite(v) ? String(Number(v.toFixed(spec.decimals))) : v
        },
        nameTextStyle: { color: textColor, fontSize: 11, fontWeight: 600 },
        splitLine: { lineStyle: { color: gridColor } }
      },
      yAxis: {
        type: 'value',
        scale: true,
        min: this.intensityDomain?.min ?? 'dataMin',
        max: this.intensityDomain?.max ?? 'dataMax',
        axisLabel: { color: textColor, fontSize: 10, formatter: value => Number(value.toPrecision(6)) },
        splitLine: { lineStyle: { color: gridColor } }
      },
      dataZoom: [
        { id: 'spectrum-x-inside', type: 'inside', xAxisIndex: 0, zoomOnMouseWheel: true, moveOnMouseMove: false, moveOnMouseWheel: false, ...xZoomWindow },
        {
          id: 'spectrum-x-slider',
          type: 'slider',
          xAxisIndex: 0,
          left: 84,
          right: 84,
          height: 20,
          bottom: 6,
          showDetail: false,
          showDataShadow: true,
          brushSelect: false,
          borderColor: gridColor,
          backgroundColor: 'rgba(148, 163, 184, 0.08)',
          fillerColor: 'rgba(37, 99, 235, 0.16)',
          handleStyle: { color: accent, borderColor: accent },
          textStyle: { color: textColor, fontSize: 10, fontWeight: 600 },
          ...xZoomWindow
        },
        {
          id: 'spectrum-y-slider',
          type: 'slider',
          orient: 'vertical',
          yAxisIndex: 0,
          filterMode: 'none',
          show: Boolean(this.intensityDomain),
          right: 6,
          top: series.length > 1 ? 32 : 26,
          bottom: 74,
          width: 16,
          showDetail: false,
          showDataShadow: false,
          brushSelect: false,
          borderColor: gridColor,
          backgroundColor: 'rgba(148, 163, 184, 0.10)',
          fillerColor: 'rgba(37, 99, 235, 0.20)',
          handleStyle: { color: accent, borderColor: accent },
          ...yZoomWindow
        }
      ],
      series
    }, switchingFromHeatmap ? true : { replaceMerge: ['series'] });

    const zooms = s.spectrumChart.getOption().dataZoom;
    this.updateSpectrumZoomLabels(true, zooms);
    this.updateIntensityInputs(resetY, zooms);
  }

  openPeakInSpectraLab(win) {
    const s = this.studio;
    if (!win || !Number.isFinite(win.center)) return;
    let wlNm = 532;
    let laserNm = 532;
    if (s.spectralMode === 'pl_nm') {
      wlNm = win.center;
    } else if (s.spectralMode === 'pl_ev') {
      wlNm = 1239.8419843320026 / Math.max(0.05, win.center);
    } else {
      const inv = (1 / laserNm) - (win.center / 1e7);
      if (inv > 0) wlNm = 1 / inv;
    }
    if (!Number.isFinite(wlNm) || wlNm <= 0) return;
    const hash = `#wl=${wlNm.toFixed(4)}&laser=${laserNm}&peak=${encodeURIComponent(win.name || '')}`;
    window.workspaceRouter?.setMode('spectralab', { hash });
  }

  disposePreviewCharts() {
    const s = this.studio;
    for (const c of s.previewCharts) {
      try { c.dispose(); } catch (_) {}
    }
    s.previewCharts = [];
    s.previewChartOptions.clear();
  }

  initPreviewChart(container, buildOption) {
    const s = this.studio;
    const chart = echarts.init(container);
    chart.setOption(buildOption());
    s.previewChartOptions.set(chart, buildOption);
    s.previewCharts.push(chart);
    return chart;
  }

  renderPreviewCharts() {
    const s = this.studio;
    this.disposePreviewCharts();
    s.previewResizeObserver?.disconnect();
    const container = document.getElementById('ramanPreviewContainer');
    if (!s.matrix || !s.extractedList) return;

    const enabled = s.extractedList.filter(item => item.win.enabled && item.result.window.valid);
    if (enabled.length === 0) {
      container.className = 'raman-preview-grid single-overlay';
      container.innerHTML = '<div class="empty-workspace-state" style="position:static;transform:none;padding:2rem 1rem;"><strong>请启用有效的峰位窗口</strong></div>';
      return;
    }

    if (s.matrix.isSingleSpectrum) {
      container.className = 'raman-preview-grid single-overlay';
      container.innerHTML = `<div class="empty-workspace-state" style="position:static;transform:none;padding:2rem 1rem;"><strong>当前为单条光谱（无偏振角度序列）</strong><span>${enabled.map(e => `${s.escapeHtml(e.win.name)}: ${e.result.rawSeries[0].y.toFixed(1)}`).join(' ｜ ')}</span></div>`;
      return;
    }

    const cycleMode = document.getElementById('ramanSelectCycleMode').value;
    const showFit = document.getElementById('ramanChkShowFit').checked;
    const showThetaMax = document.getElementById('ramanChkShowThetaMax').checked;
    const polarCfg = s.getPolarConfig();

    container.innerHTML = '';
    const pendingInits = [];

    if (s.viewMode === 'overlay') {
      container.className = 'raman-preview-grid single-overlay';
      this.renderOverlayCard(container, enabled, s.plotType, cycleMode, showFit, showThetaMax, polarCfg, pendingInits);
    } else {
      container.className = 'raman-preview-grid';
      for (const item of enabled) {
        this.renderSingleWindowCard(container, item, s.plotType, cycleMode, showFit, showThetaMax, polarCfg, pendingInits);
      }
    }

    for (const initFn of pendingInits) {
      initFn();
    }

    if (typeof ResizeObserver !== 'undefined') {
      s.previewResizeObserver = new ResizeObserver(() => s.resizeCharts());
      s.previewResizeObserver.observe(container);
    }
    requestAnimationFrame(() => s.resizeCharts());
  }

  renderSingleWindowCard(container, item, plotType, cycleMode, showFit, showThetaMax, polarCfg, pendingInits) {
    const s = this.studio;
    const { win, result } = item;
    const st = result.stats;
    const card = document.createElement('div');
    card.className = `raman-win-card${win.id === s.activeWindowId ? ' active-card' : ''}`;

    const thetaMaxStr = st.thetaMax !== null ? `${st.thetaMax.toFixed(1)}°` : '--';
    const measThetaMaxStr = st.measuredThetaMax !== null && st.measuredThetaMax !== undefined ? `${st.measuredThetaMax.toFixed(1)}°` : '--';
    const thetaMinStr = st.thetaMin !== null ? `${st.thetaMin.toFixed(1)}°` : '--';
    const r2Str = st.rSquaredPercent !== null ? `${st.rSquaredPercent.toFixed(2)}%` : '--';
    const erStr = s.formatEr(st);
    const dolpStr = st.dolpPercent !== null ? `${st.dolpPercent.toFixed(1)}%` : '--';

    const spec = s.getAxisSpec();
    const companion = RamanEngine.formatCompanionUnit(win.center, spec.id);
    const rangeTag = `[${s.formatAxisNum(result.window.xLow)}~${s.formatAxisNum(result.window.xHigh)} ${spec.unit}${companion ? ` · ${companion}` : ''}]`;

    card.innerHTML = `
      <div class="raman-win-card-head">
        <div class="raman-win-title">
          <span class="raman-color-dot" style="background:${win.color};"></span>
          <span>${s.escapeHtml(win.name)}</span>
          <span style="font-size:0.68rem;font-weight:400;color:var(--text-muted);">${rangeTag}</span>
        </div>
        <div class="raman-card-actions">
          <button class="btn btn-secondary btn-xs btn-card-ruler" type="button" title="在四轴光谱标尺中定位该峰位">标尺</button>
          <button class="btn btn-secondary btn-xs btn-card-copy" type="button" title="复制拟合曲线数据到剪贴板">复制</button>
          <button class="btn btn-secondary btn-xs btn-card-png" type="button" title="导出 4× 高清 PNG">PNG</button>
          <button class="btn btn-secondary btn-xs btn-card-overlay" type="button" title="将主光谱矩阵的峰窗口序列发送至显微图叠加">叠图</button>
          <button class="btn btn-primary btn-xs btn-card-send" type="button">送至单通道</button>
        </div>
      </div>
      <div class="raman-kpi-strip">
        <div class="raman-kpi-pill highlight" title="主值为谐波拟合曲线极大值（定量依据）；实测值为离散采样最大点角度（受步进与噪声影响，仅供参考）">
          <span>拟合 θmax (主值)</span>
          <span style="color:${win.color};font-weight:700;">${thetaMaxStr}</span>
          <small style="font-size:0.62rem;color:var(--text-muted);font-weight:400;">实测参考: ${measThetaMaxStr}</small>
        </div>
        <div class="raman-kpi-pill">
          <span>极小值 θmin</span>
          <span>${thetaMinStr}</span>
        </div>
        <div class="raman-kpi-pill">
          <span>拟合 R²</span>
          <span>${r2Str}</span>
        </div>
        <div class="raman-kpi-pill">
          <span>ER / DoLP</span>
          <span>${erStr} / ${dolpStr}</span>
        </div>
      </div>
      ${result.fitFailureReason ? `<div class="raman-peak-warning">未拟合 · ${result.fitFailureReason}</div>` : ''}
      ${st.yMin < 0 || st.fitMin < 0 ? '<div class="raman-peak-warning">存在负值。极坐标仅显示非负半径，请在直角坐标和导出表中核对符号。</div>' : ''}
      ${(result.stats.negativeOvershootCount || 0) > 0 ? `<div style="margin-top:0.35rem;padding:0.28rem 0.5rem;border-radius:6px;background:rgba(217,119,6,0.12);border:1px solid rgba(217,119,6,0.35);color:#b45309;font-size:0.68rem;line-height:1.45;">⚠ 检测到 ${result.stats.negativeOvershootCount} 条谱的扣背景结果为负，${win.method === 'peak_local_bg' ? '峰高已归零' : '已改用零线以上的分段面积'}。此处理会改变角分布，请核对背景及导出的带符号值。</div>` : ''}
      <div class="raman-chart-box${plotType === 'both' ? ' raman-chart-dual' : ''}"></div>
    `;
    container.appendChild(card);

    card.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      if (s.activeWindowId !== win.id) {
        s.activeWindowId = win.id;
        s.updateQuickBar();
        s.updateSharedKpiRibbon();
        s.renderWindowList();
        this.renderSpectrumChart();
        container.querySelectorAll('.raman-win-card').forEach(c => c.classList.remove('active-card'));
        card.classList.add('active-card');
      }
    });

    card.querySelector('.btn-card-ruler')?.addEventListener('click', () => this.openPeakInSpectraLab(win));
    card.querySelector('.btn-card-copy').addEventListener('click', () => s.copyFitData(win.id));
    card.querySelector('.btn-card-overlay').addEventListener('click', () => s.sendToSingleChannel(win.id, 'overlay'));
    card.querySelector('.btn-card-send').addEventListener('click', () => s.sendToSingleChannel(win.id));

    const box = card.querySelector('.raman-chart-box');
    const cardCharts = [];
    if (plotType === 'polar' || plotType === 'both') {
      const div = document.createElement('div');
      div.className = 'raman-preview-plot';
      box.appendChild(div);
      pendingInits.push(() => {
        const chart = this.initPreviewChart(div, () => this.buildPolarOption([item], cycleMode, showFit, showThetaMax, polarCfg));
        chart.on('click', (p) => {
          if (p.seriesType === 'scatter' && Array.isArray(p.value)) {
            this.jumpToAngleSpectrum(Number(p.value[1]), item.result);
          }
        });
        cardCharts.push(chart);
      });
    }
    if (plotType === 'line' || plotType === 'both') {
      const div = document.createElement('div');
      div.className = 'raman-preview-plot';
      box.appendChild(div);
      pendingInits.push(() => {
        const chart = this.initPreviewChart(div, () => this.buildLineOption([item], cycleMode, showFit));
        chart.on('click', (p) => {
          if (Array.isArray(p.value)) {
            this.jumpToAngleSpectrum(Number(p.value[0]), item.result, cycleMode === 'index');
          }
        });
        cardCharts.push(chart);
      });
    }

    card.querySelector('.btn-card-png').addEventListener('click', () => {
      if (cardCharts.length === 0) return;
      const url = cardCharts[0].getDataURL({ type: 'png', pixelRatio: 4, backgroundColor: this.getChartPalette().surface });
      const a = document.createElement('a');
      a.href = url;
      const axSpec = s.getAxisSpec();
      a.download = ExportNames.file(ExportNames.matrixSource(s.rawMatrix), plotType, 'png', {
        qualifier: `${s.formatAxisNum(win.center)}${axSpec.unit.replace(/[^a-z0-9]/gi, '')}`
      });
      a.click();
    });
  }

  renderOverlayCard(container, items, plotType, cycleMode, showFit, showThetaMax, polarCfg, pendingInits) {
    const card = document.createElement('div');
    card.className = 'raman-win-card';
    card.innerHTML = `
      <div class="raman-win-card-head">
        <div class="raman-win-title">多峰位偏振叠加对比 (${items.length} 个窗口)</div>
        <span style="font-size:0.7rem;color:var(--text-muted);">${polarCfg.normalize ? '已归一化 [0, 1]' : '原始强度（建议开启归一化）'}</span>
      </div>
      <div class="raman-chart-box${plotType === 'both' ? ' raman-chart-dual' : ''}"></div>
    `;
    container.appendChild(card);

    const box = card.querySelector('.raman-chart-box');
    if (plotType === 'polar' || plotType === 'both') {
      const div = document.createElement('div');
      div.className = 'raman-preview-plot';
      box.appendChild(div);
      pendingInits.push(() => {
        this.initPreviewChart(div, () => this.buildPolarOption(items, cycleMode, showFit, showThetaMax, polarCfg));
      });
    }
    if (plotType === 'line' || plotType === 'both') {
      const div = document.createElement('div');
      div.className = 'raman-preview-plot';
      box.appendChild(div);
      pendingInits.push(() => {
        this.initPreviewChart(div, () => this.buildLineOption(items, cycleMode, showFit));
      });
    }
  }

  buildPolarOption(items, cycleMode, showFit, showThetaMax, polarCfg) {
    const s = this.studio;
    const { foreground: textColor, muted, axis, surface, tooltipSurface } = this.getChartPalette();
    const series = [];
    const selectedGroup = polarCfg.selectedGroup || 'mean';

    for (const { win, result } of items) {
      if (selectedGroup === 'all' && items.length === 1 && result.cycles.length > 1) {
        result.cycles.forEach((cyc, cIdx) => {
          const cColor = RamanEngine.DEFAULT_PALETTE[cIdx % RamanEngine.DEFAULT_PALETTE.length];
          const cycPts = cyc.points.map(p => [Math.max(0, p.yNorm), p.wrappedAngle]);
          series.push({
            name: `第 ${cyc.cycleIndex} 组`,
            type: 'scatter',
            coordinateSystem: 'polar',
            symbol: 'circle',
            symbolSize: 6,
            itemStyle: { color: surface, borderColor: cColor, borderWidth: 1.8 },
            data: cycPts,
            z: 3
          });
        });
      } else {
        const pts = result.activePoints || result.meanCycle;
        const expPoints = pts.map(p => [Math.max(0, p.yNorm), p.angle]);
        if (expPoints.length > 1 && Math.abs(expPoints[0][1] - 0) < 1e-3 && expPoints[expPoints.length - 1][1] < 359) {
          expPoints.push([Math.max(0, result.closingYNorm ?? expPoints[0][0]), 360]);
        }
        series.push({
          name: `${win.name} (${result.activeGroupLabel || '实验'})`,
          type: 'scatter',
          coordinateSystem: 'polar',
          symbol: 'circle',
          symbolSize: 7,
          itemStyle: { color: surface, borderColor: win.color, borderWidth: 2 },
          data: expPoints,
          z: 3
        });
      }

      if (showFit && result.fit) {
        series.push({
          name: `${win.name} (拟合)`,
          type: 'line',
          coordinateSystem: 'polar',
          showSymbol: false,
          lineStyle: { width: 2.2, color: win.color },
          data: result.fit.curve.map(p => [Math.max(0, p.y), p.angle]),
          z: 2
        });
      }

      if (showThetaMax && result.stats.thetaMax !== null) {
        const rMax = Math.max(result.stats.fitMax || 0, result.stats.yMax || 0) * 1.02;
        const tMax = result.stats.thetaMax;
        series.push({
          name: `${win.name} θmax=${tMax.toFixed(1)}°`,
          type: 'line',
          coordinateSystem: 'polar',
          symbol: 'circle',
          symbolSize: (val, params) => (params.dataIndex === 1 ? 5 : 0),
          lineStyle: { width: 1.5, type: 'dashed', color: win.color },
          itemStyle: { color: win.color },
          data: [[0, tMax], [rMax, tMax]],
          z: 4
        });
      }

      const refResult = items.length === 1 ? items[0].refResult : null;
      if (refResult) {
        const refTag = polarCfg.polarConfig === '||' ? '⊥' : (polarCfg.polarConfig === '⊥' ? '||' : '对照');
        const refPts = (refResult.activePoints || refResult.meanCycle).map(p => [Math.max(0, p.yNorm), p.angle]);
        if (refPts.length > 1 && Math.abs(refPts[0][1] - 0) < 1e-3 && refPts[refPts.length - 1][1] < 359) {
          refPts.push([Math.max(0, refResult.closingYNorm ?? refPts[0][0]), 360]);
        }
        series.push({
          name: `${win.name} (${refTag})`,
          type: 'scatter',
          coordinateSystem: 'polar',
          symbol: 'diamond',
          symbolSize: 6,
          itemStyle: { color: surface, borderColor: '#f97316', borderWidth: 1.8 },
          data: refPts,
          z: 3
        });
        if (showFit && refResult.fit) {
          series.push({
            name: `${win.name} (${refTag} 拟合)`,
            type: 'line',
            coordinateSystem: 'polar',
            showSymbol: false,
            lineStyle: { width: 1.8, type: 'dashed', color: '#f97316' },
            data: refResult.fit.curve.map(p => [Math.max(0, p.y), p.angle]),
            z: 2
          });
        }
      }
    }

    if (s.viewMode === 'single') {
      const idx = Math.max(0, Number(document.getElementById('ramanRangeSingleSpec')?.value) || 0);
      const activePts = [];
      for (const { result } of items) {
        const pt = result.rawSeries?.[idx];
        if (pt && Number.isFinite(pt.yNorm) && Number.isFinite(pt.wrappedAngle)) {
          activePts.push([pt.yNorm, pt.wrappedAngle]);
        }
      }
      if (activePts.length) {
        series.push({
          name: `当前单谱 (#${idx + 1})`,
          type: 'scatter',
          coordinateSystem: 'polar',
          symbolSize: 11,
          itemStyle: { color: '#f59e0b', borderColor: '#ffffff', borderWidth: 2 },
          data: activePts,
          z: 10
        });
      }
    }

    const graphics = [];
    if (polarCfg.polarConfig) {
      const hasRef = items.length === 1 && Boolean(items[0].refResult);
      const refTag = polarCfg.polarConfig === '||' ? '⊥' : (polarCfg.polarConfig === '⊥' ? '||' : 'Ref');
      graphics.push({
        type: 'text',
        right: 12,
        top: 6,
        style: { text: hasRef ? `${polarCfg.polarConfig} / ${refTag}` : polarCfg.polarConfig, font: 'bold 14px sans-serif', fill: textColor }
      });
    }
    if (items.length === 1) {
      const rPeak = Math.max(items[0].result.stats.fitMax || 0, items[0].result.stats.yMax || 0);
      const grpLabel = items[0].result.activeGroupLabel || '';
      const scaleLabel = polarCfg.normalize ? `Norm [0~1] · ${grpLabel}` : `Imax ${rPeak.toFixed(1)} · ${grpLabel}`;
      graphics.push({
        type: 'text',
        left: 10,
        top: 8,
        style: { text: scaleLabel, font: '11px sans-serif', fill: muted }
      });
    }

    return {
      animation: false,
      tooltip: {
        trigger: 'item',
        backgroundColor: tooltipSurface,
        borderColor: axis,
        textStyle: { color: textColor },
        formatter: (p) => {
          if (Array.isArray(p.value)) {
            return `${s.escapeHtml(p.seriesName)}<br>角度: ${Number(p.value[1]).toFixed(1)}°<br>强度: ${Number(p.value[0]).toFixed(3)}`;
          }
          return s.escapeHtml(p.seriesName);
        }
      },
      legend: items.length > 1 ? { bottom: 2, textStyle: { color: textColor, fontSize: 10 } } : undefined,
      graphic: graphics,
      polar: {
        radius: items.length > 1 ? '62%' : '66%',
        center: ['50%', items.length > 1 ? '46%' : '51%']
      },
      angleAxis: {
        type: 'value',
        min: 0,
        max: 360,
        interval: 30,
        startAngle: 0,
        clockwise: false,
        axisLine: { lineStyle: { color: textColor } },
        axisLabel: { color: textColor, fontSize: 10, margin: 6, formatter: '{value}°' },
        splitLine: { lineStyle: { color: axis } }
      },
      radiusAxis: {
        min: 0,
        splitNumber: 3,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { show: false },
        splitLine: { lineStyle: { color: axis } }
      },
      series
    };
  }

  buildLineOption(items, cycleMode, showFit) {
    const { foreground: textColor, grid: gridColor, axis, tooltipSurface } = this.getChartPalette();
    const series = [];
    let xName = '光学偏振角 θ (°)';

    if (cycleMode === 'index') {
      xName = '采集序号 (Index)';
      for (const { win, result } of items) {
        series.push({
          name: win.name,
          type: 'line',
          symbolSize: 5,
          itemStyle: { color: win.color },
          lineStyle: { width: 1.8, color: win.color },
          data: result.rawSeries.map(p => [p.index, p.yNorm])
        });
      }
    } else if (cycleMode === 'full_range') {
      for (const { win, result } of items) {
        series.push({
          name: win.name,
          type: 'line',
          symbolSize: 5,
          itemStyle: { color: win.color },
          lineStyle: { width: 1.8, color: win.color },
          data: result.rawSeries.map(p => [p.opticalAngle, p.yNorm])
        });
      }
    } else {
      for (const { win, result } of items) {
        const selGrp = result.selectedGroup || 'mean';
        if (selGrp === 'all' && items.length === 1 && result.cycles.length > 1) {
          result.cycles.forEach((cyc, cIdx) => {
            const cColor = RamanEngine.DEFAULT_PALETTE[cIdx % RamanEngine.DEFAULT_PALETTE.length];
            series.push({
              name: `第 ${cyc.cycleIndex} 组`,
              type: 'scatter',
              symbolSize: 6,
              itemStyle: { color: cColor },
              data: cyc.points.map(p => [p.cycleAngle ?? p.wrappedAngle, p.yNorm])
            });
          });
        } else {
          const pts = result.activePoints || result.meanCycle;
          series.push({
            name: `${win.name} (${result.activeGroupLabel || '均值'})`,
            type: 'scatter',
            symbolSize: 6,
            itemStyle: { color: win.color },
            data: pts.map(p => [p.cycleAngle ?? p.angle, p.yNorm])
          });
        }
        if (showFit && result.fit) {
          series.push({
            name: `${win.name} (拟合)`,
            type: 'line',
            showSymbol: false,
            lineStyle: { width: 2, color: win.color },
            data: result.fit.curve.map(p => [p.angle, p.y])
          });
        }
        const refResult = items.length === 1 ? items[0].refResult : null;
        if (refResult) {
          const refPts = refResult.activePoints || refResult.meanCycle;
          series.push({
            name: `${win.name} (对照)`,
            type: 'scatter',
            symbol: 'diamond',
            symbolSize: 6,
            itemStyle: { color: '#f97316' },
            data: refPts.map(p => [p.cycleAngle ?? p.angle, p.yNorm])
          });
          if (showFit && refResult.fit) {
            series.push({
              name: `${win.name} (对照拟合)`,
              type: 'line',
              showSymbol: false,
              lineStyle: { width: 1.8, type: 'dashed', color: '#f97316' },
              data: refResult.fit.curve.map(p => [p.angle, p.y])
            });
          }
        }
      }
    }

    return {
      animation: false,
      tooltip: { trigger: 'axis', backgroundColor: tooltipSurface, borderColor: axis, textStyle: { color: textColor } },
      legend: { bottom: 2, textStyle: { color: textColor, fontSize: 10 } },
      grid: { left: 46, right: 14, top: 18, bottom: 44 },
      xAxis: {
        type: 'value',
        name: xName,
        nameLocation: 'middle',
        nameGap: 20,
        axisLabel: { color: textColor, fontSize: 10 },
        nameTextStyle: { color: textColor, fontSize: 10 },
        splitLine: { lineStyle: { color: gridColor } }
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: textColor, fontSize: 10 },
        splitLine: { lineStyle: { color: gridColor } }
      },
      series
    };
  }

  jumpToAngleSpectrum(val, result, isIndex = false) {
    const s = this.studio;
    if (!s.matrix || !result?.rawSeries?.length || !Number.isFinite(val)) return;
    let bestIdx = 0;
    let bestDiff = Infinity;
    result.rawSeries.forEach((pt, idx) => {
      const target = isIndex ? pt.index : pt.wrappedAngle;
      const diff = Math.abs(target - val);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = idx;
      }
    });
    const dispSel = document.getElementById('ramanSelectSpectrumDisplay');
    const singleCtrl = document.getElementById('ramanSingleAngleCtrl');
    const rangeEl = document.getElementById('ramanRangeSingleSpec');
    const lbl = document.getElementById('ramanLblSingleAngle');
    if (dispSel) dispSel.value = 'single';
    if (singleCtrl) singleCtrl.style.display = 'inline-flex';
    if (rangeEl) rangeEl.value = String(bestIdx);
    const chosen = result.rawSeries[bestIdx];
    const labelText = s.formatSingleSpecLabel ? s.formatSingleSpecLabel(bestIdx) : `#${chosen?.index} (${chosen?.opticalAngle.toFixed(0)}°)`;
    if (lbl && chosen) lbl.textContent = labelText;
    this.renderSpectrumChart();
    if (chosen) s.showToast(`已切换至 ${labelText} 单角度光谱，可检查异常点`);
  }
}

if (typeof window !== 'undefined') {
  window.RamanChartRenderer = RamanChartRenderer;
}
