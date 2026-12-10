/**
 * raman-app.js
 * Integrated Multi-Window, Multi-Peak Raman Polarization Studio inside PolarisView.
 */

class RamanStudioApp {
  constructor() {
    this.spectralMode = 'raman_cm'; // 'raman_cm' | 'pl_nm' | 'pl_ev'
    this.nativeSpectralMode = 'raman_cm';
    this.viewMode = 'grid'; // 'grid' | 'overlay'
    this.plotType = 'polar'; // 'polar' | 'line' | 'both'
    this.workbook = null;
    this.primaryImportId = 0;
    this.referenceImportId = 0;
    this.rawMatrix = null;
    this.matrix = null;
    this.refRawMatrix = null;
    this.refMatrix = null;
    this.lastDespikeInfo = { repairedPixels: 0, affectedSpectra: 0 };
    this.lastBaselineInfo = { method: 'none', clampZero: false, applied: false, meanSubtracted: 0 };
    this.lastShiftOffset = 0;
    this.summary = null;
    this.windows = [];
    this.extractedList = [];
    this.activeWindowId = null;
    this.nextWinId = 1;
    this.brushEnabled = false;
    this.dragState = null;
    this.justDragged = false;
    this.dragRafId = null;
    this.toastTimer = null;

    this.spectrumChart = null;
    this.previewCharts = [];
    this.previewChartOptions = new Map();
    this.previewResizeObserver = null;
    this.preferenceRevision = 0;
    this.calibration = typeof RamanCalibrationController === 'function'
      ? new RamanCalibrationController(this)
      : null;

    this.setupWorkspaceLayout();
    this.bindEvents();
    this.applySpectralModeUI();
    this.syncPillStates();
    this.updateParamSummaryBadge();
    this.registerWorkspace();
    this.restorePreferences();
  }

  get mode() {
    return window.workspaceRouter?.mode || 'single';
  }

  async restorePreferences() {
    const revision = this.preferenceRevision;
    try {
      const saved = await window.WorkspacePreferences?.read('raman');
      if (!saved || this.rawMatrix || revision !== this.preferenceRevision) return;
      if (saved.viewMode === 'grid' || saved.viewMode === 'overlay') this.viewMode = saved.viewMode;
      if (['polar', 'line', 'both'].includes(saved.plotType)) this.plotType = saved.plotType;
      if (saved.opticalFactor) {
        const el = document.getElementById('ramanSelectOpticalFactor');
        if (el) el.value = String(saved.opticalFactor);
      }
      if (saved.polarConfig !== undefined) {
        const el = document.getElementById('ramanSelectPolarConfig');
        if (el) el.value = String(saved.polarConfig);
      }
      if (saved.stepAngle) {
        const el = document.getElementById('ramanInputStepAngle');
        if (el) el.value = String(saved.stepAngle);
      }
      if (saved.rotationDir === -1 || saved.rotationDir === 1) {
        const el = document.getElementById('ramanSelectRotationDir');
        if (el) el.value = String(saved.rotationDir);
      }
      if (saved.angleOffset !== undefined) {
        const el = document.getElementById('ramanInputAngleOffset');
        if (el) el.value = String(saved.angleOffset);
        this.syncAngleOffsetControls(Number(saved.angleOffset) || 0);
      }
      if (saved.siTempPreset) {
        const sel = document.getElementById('ramanSelectSiTemp');
        if (sel) sel.value = String(saved.siTempPreset);
      }
      if (saved.siTarget !== undefined) {
        const tgt = document.getElementById('ramanInputSiTarget');
        if (tgt) tgt.value = String(saved.siTarget);
      }
      if (saved.shiftOffset !== undefined) {
        const el = document.getElementById('ramanInputShiftOffset');
        if (el) el.value = String(saved.shiftOffset);
        this.lastShiftOffset = Number(saved.shiftOffset) || 0;
      }
      if (saved.despike !== undefined) {
        const el = document.getElementById('ramanChkDespike');
        if (el) el.checked = Boolean(saved.despike);
      }
      this.syncPillStates();
      this.syncScanPresetSelection();
      this.updateParamSummaryBadge();
    } catch (_) {}
  }

  async savePreferences() {
    this.preferenceRevision++;
    try {
      const polarCfg = this.getPolarConfig();
      await window.WorkspacePreferences?.write('raman', {
        viewMode: this.viewMode,
        plotType: this.plotType,
        opticalFactor: polarCfg.opticalFactor,
        polarConfig: polarCfg.polarConfig,
        stepAngle: polarCfg.stepAngle,
        rotationDir: polarCfg.rotationDir,
        angleOffset: polarCfg.angleOffset,
        shiftOffset: Number(document.getElementById('ramanInputShiftOffset')?.value) || 0,
        siTempPreset: document.getElementById('ramanSelectSiTemp')?.value || '1.65',
        siTarget: Number(document.getElementById('ramanInputSiTarget')?.value) || 524.85,
        despike: Boolean(document.getElementById('ramanChkDespike')?.checked)
      });
    } catch (_) {}
  }

  syncPillStates() {
    document.querySelectorAll('[data-view-mode]').forEach(btn => {
      const active = btn.dataset.viewMode === this.viewMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    document.querySelectorAll('[data-plot-type]').forEach(btn => {
      const active = btn.dataset.plotType === this.plotType;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  showToast(message, isError = false) {
    const el = document.getElementById('ramanToast');
    if (!el) return;
    el.textContent = message;
    el.dataset.error = String(isError);
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      el.textContent = '';
    }, isError ? 6500 : 2500);
  }

  getAxisSpec() {
    return RamanEngine.getSpectralMode(this.spectralMode);
  }

  formatAxisNum(val, isHw = false) {
    const spec = this.getAxisSpec();
    const d = isHw ? spec.hwDecimals : spec.decimals;
    return Number(val).toFixed(d);
  }

  applySpectralModeUI() {
    const spec = this.getAxisSpec();
    const isPl = spec.kind === 'pl';
    const sel = document.getElementById('ramanSelectSpectralMode');
    if (sel && sel.value !== spec.id) sel.value = spec.id;

    const convBtn = document.getElementById('ramanBtnConvertPlAxis');
    if (convBtn) {
      convBtn.style.display = isPl ? 'inline-flex' : 'none';
      convBtn.textContent = spec.id === 'pl_nm' ? '→ eV' : '→ nm';
    }

    const rowStokes = document.getElementById('ramanRowStokesOnly');
    if (rowStokes) rowStokes.style.display = isPl ? 'none' : 'flex';

    const lblMask = document.getElementById('ramanLblRayleighMask');
    if (lblMask) lblMask.textContent = isPl ? `屏蔽激光线/杂散区 (${spec.unit})` : '屏蔽瑞利线饱和区 (cm⁻¹)';

    const btnSi = document.getElementById('ramanBtnCalibSi');
    if (btnSi) btnSi.style.display = spec.supportsSiCalib ? 'inline-flex' : 'none';
    const siTempWrap = document.getElementById('ramanSiTempWrap');
    if (siTempWrap) siTempWrap.style.display = spec.supportsSiCalib ? 'flex' : 'none';
    const siStatus = document.getElementById('ramanSiCalibStatus');
    if (siStatus) siStatus.style.display = spec.supportsSiCalib ? 'block' : 'none';

    const lblOffset = document.getElementById('ramanLblShiftOffset');
    if (lblOffset) lblOffset.textContent = isPl ? `横轴校准 Δ(${spec.unit}):` : '波数校准 Δω:';

    const offsetInput = document.getElementById('ramanInputShiftOffset');
    if (offsetInput) offsetInput.step = spec.id === 'pl_ev' ? '0.001' : '0.1';

    const title = document.getElementById('ramanMainChartTitle');
    if (title) title.textContent = isPl ? `PL 光谱总览与峰位窗口选区 (${spec.unit})` : 'Raman 光谱总览与峰位窗口选区 (cm⁻¹)';

    const lblCenter = document.getElementById('ramanLblQuickCenterTitle');
    if (lblCenter) lblCenter.textContent = `中心峰位 ${spec.symbol}`;
    const lblHw = document.getElementById('ramanLblQuickHwTitle');
    if (lblHw) lblHw.textContent = `半缝宽 ${spec.hwSymbol}`;

    const btnCMinus = document.getElementById('ramanBtnCenterMinus');
    const btnCPlus = document.getElementById('ramanBtnCenterPlus');
    const btnHMinus = document.getElementById('ramanBtnHwMinus');
    const btnHPlus = document.getElementById('ramanBtnHwPlus');
    if (btnCMinus) btnCMinus.textContent = `-${spec.centerStep}`;
    if (btnCPlus) btnCPlus.textContent = `+${spec.centerStep}`;
    if (btnHMinus) btnHMinus.textContent = `-${spec.hwStep}`;
    if (btnHPlus) btnHPlus.textContent = `+${spec.hwStep}`;

    const hwSlider = document.getElementById('ramanRangeQuickHw');
    if (hwSlider) {
      hwSlider.min = String(spec.minHalfWidth);
      hwSlider.max = String(spec.maxSliderHw);
      hwSlider.step = String(spec.hwStep);
    }

    const thInt = document.getElementById('ramanThInterval');
    if (thInt) thInt.textContent = `提取区间 (${spec.unit})`;
  }

  switchSpectralMode(nextModeId, { convertWindows = true, resetFilterDefaults = false, silent = false } = {}) {
    const prevModeId = this.spectralMode;
    const nextSpec = RamanEngine.getSpectralMode(nextModeId);
    this.spectralMode = nextSpec.id;

    if (resetFilterDefaults) {
      const chkStokes = document.getElementById('ramanChkStokesOnly');
      const chkRay = document.getElementById('ramanChkRayleigh');
      if (chkStokes) chkStokes.checked = nextSpec.defaultStokesOnly;
      if (chkRay) chkRay.checked = nextSpec.defaultRayleigh;
    }

    // Convert window centers & half-widths when toggling between PL nm and PL eV
    const isPlConversion = (prevModeId === 'pl_nm' && nextSpec.id === 'pl_ev') || (prevModeId === 'pl_ev' && nextSpec.id === 'pl_nm');
    if (convertWindows && isPlConversion && this.windows.length > 0) {
      const HC = RamanEngine.HC_EV_NM;
      const prec = nextSpec.decimals + 1;
      for (const w of this.windows) {
        if (w.center > 1e-6) {
          const xLo = Math.max(1e-6, w.center - w.halfWidth);
          const xHi = w.center + w.halfWidth;
          const convLo = HC / xHi;
          const convHi = HC / xLo;
          w.center = Number((HC / w.center).toFixed(prec));
          w.halfWidth = Number(Math.max(nextSpec.minHalfWidth, (convHi - convLo) / 2).toFixed(prec));
          this.syncAutoWindowName(w);
        }
      }
      // Reset shift offset when converting between nm and eV so cm-1/nm offsets don't corrupt eV axis
      const offEl = document.getElementById('ramanInputShiftOffset');
      if (offEl) offEl.value = '0';
      this.lastShiftOffset = 0;
    } else if (prevModeId !== nextSpec.id && this.windows.length > 0) {
      for (const w of this.windows) this.syncAutoWindowName(w);
    }

    this.applySpectralModeUI();
    this.updateParamSummaryBadge();
    this.savePreferences();
    if (this.rawMatrix) {
      this.recomputeAndRender();
    }
    if (!silent && prevModeId !== nextSpec.id) {
      this.showToast(`已切换光谱模式: ${nextSpec.label}`);
    }
  }

  updateParamSummaryBadge() {
    const badge = document.getElementById('ramanParamSummaryBadge');
    if (!badge) return;
    const spec = this.getAxisSpec();
    const k = Number(document.getElementById('ramanSelectOpticalFactor')?.value) || 2;
    const step = Number(document.getElementById('ramanInputStepAngle')?.value) || 5;
    const cfg = document.getElementById('ramanSelectPolarConfig')?.value || '';
    const dir = Number(document.getElementById('ramanSelectRotationDir')?.value) === -1 ? 'CW' : '';
    const despike = document.getElementById('ramanChkDespike')?.checked ? '去尖峰' : '';
    const stokes = spec.kind === 'raman' ? (document.getElementById('ramanChkStokesOnly')?.checked ? 'Stokes' : '全谱') : '';
    const parts = [spec.shortLabel, k === 2 ? 'HWP 2×' : '1×', `${step}°`, cfg, dir, despike, stokes].filter(Boolean);
    badge.textContent = parts.join(' · ');
  }

  setupWorkspaceLayout() {
    const pane = document.getElementById('ramanSidebarPane');
    const [dataPanel, peakPanel] = pane.children;
    const details = dataPanel.querySelector('.raman-collapsible');
    const [summary, fields] = details.children;
    const settingsPanel = document.createElement('div');
    settingsPanel.className = 'panel-section';
    const settingsHeader = document.createElement('div');
    settingsHeader.className = 'section-header';
    summary.firstElementChild.classList.add('section-title');
    settingsHeader.append(...summary.children);
    fields.style.removeProperty('padding-top');
    settingsPanel.append(settingsHeader, fields);
    details.remove();
    pane.insertBefore(settingsPanel, peakPanel);

    this.sidebarContent = pane.parentElement;
    const nav = document.createElement('nav');
    nav.id = 'ramanSidebarTabNav';
    nav.className = 'sidebar-tab-nav';
    nav.dataset.workspacePanel = 'raman';
    nav.dataset.display = 'flex';
    nav.style.display = 'none';
    nav.setAttribute('role', 'tablist');
    nav.setAttribute('aria-label', '光谱矩阵分析步骤');
    const tabs = [
      { id: 'ramanSidebarData', text: '1. 数据源', panel: dataPanel },
      { id: 'ramanSidebarSettings', text: '2. 采集与预处理', panel: settingsPanel },
      { id: 'ramanSidebarPeaks', text: '3. 峰位窗口', panel: peakPanel }
    ];
    const activate = (index, focus = false) => {
      tabs.forEach(({ panel, button }, i) => {
        const selected = i === index;
        panel.hidden = !selected;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-selected', String(selected));
        button.tabIndex = selected ? 0 : -1;
      });
      this.sidebarContent.scrollTop = 0;
      if (focus) tabs[index].button.focus();
    };
    tabs.forEach((tab, index) => {
      const button = document.createElement('button');
      button.id = `${tab.id}Tab`;
      button.type = 'button';
      button.className = 'tab-btn';
      button.textContent = tab.text;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-controls', tab.id);
      tab.panel.id = tab.id;
      tab.panel.setAttribute('role', 'tabpanel');
      tab.panel.setAttribute('aria-labelledby', button.id);
      tab.button = button;
      button.addEventListener('click', () => activate(index));
      button.addEventListener('keydown', event => {
        const targets = {
          ArrowLeft: (index + tabs.length - 1) % tabs.length,
          ArrowRight: (index + 1) % tabs.length,
          Home: 0,
          End: tabs.length - 1
        };
        const target = targets[event.key];
        if (target === undefined) return;
        event.preventDefault();
        activate(target, true);
      });
      nav.append(button);
    });
    this.sidebarContent.before(nav);
    activate(0);

    for (const card of document.querySelectorAll('.raman-spectrum-card, .raman-preview-card')) {
      const toolbar = card.firstElementChild;
      toolbar.classList.add('toolbar', 'raman-chart-toolbar');
      card.before(toolbar);
    }
  }

  registerWorkspace() {
    window.workspaceRouter?.registerModule('raman', {
      onActivate: () => {
        this.sidebarContent.scrollTop = this.sidebarScrollTop || 0;
        this.ensureSpectrumChart();
        if (this.pendingRender) this.renderAll();
        this.updateSharedKpiRibbon();
        this.updateChartTheme();
        requestAnimationFrame(() => this.resizeCharts());
      },
      onDeactivate: () => { this.sidebarScrollTop = this.sidebarContent.scrollTop; },
      onThemeChange: () => this.updateChartTheme()
    });
  }

  setWorkspaceMode(mode) {
    window.workspaceRouter?.setMode(mode);
  }

  resizeCharts() {
    if (this.mode !== 'raman') return;
    this.spectrumChart?.resize();
    this.previewCharts.forEach(chart => chart.resize());
  }

  updateChartTheme() {
    const theme = document.body.dataset.theme || 'light';
    if (theme === this.chartTheme) return;
    this.chartTheme = theme;
    this.renderSpectrumChart();
    this.previewChartOptions.forEach((buildOption, chart) => chart.setOption(buildOption()));
  }

  syncAngleOffsetControls(deg) {
    if (this.calibration) return this.calibration.syncAngleOffsetControls(deg);
    return 0;
  }

  setAngleOffset(rawDeg, opts = {}) {
    this.calibration?.setAngleOffset(rawDeg, opts);
  }

  snapToLocalPeak(clickedShift, searchRadius = null) {
    if (!this.matrix || !this.summary) return clickedShift;
    const snapEnabled = document.getElementById('ramanChkSnapPeak')?.checked;
    if (!snapEnabled) return clickedShift;
    const radius = searchRadius ?? this.getAxisSpec().snapRadius;
    const { shiftAxis } = this.matrix;
    const { mean, activeIndices } = this.summary;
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
    if (!this.matrix || !this.spectrumChart) return null;
    if (!this.spectrumChart.containPixel('grid', [px, py])) return null;
    const enabled = this.windows.filter(w => w.enabled);
    // Prioritize active window first if overlapping
    const ordered = [
      ...enabled.filter(w => w.id === this.activeWindowId),
      ...enabled.filter(w => w.id !== this.activeWindowId)
    ];
    const edgeTol = 7;
    for (const win of ordered) {
      const xLow = win.center - win.halfWidth;
      const xHigh = win.center + win.halfWidth;
      const pxLow = this.spectrumChart.convertToPixel({ xAxisIndex: 0 }, xLow);
      const pxHigh = this.spectrumChart.convertToPixel({ xAxisIndex: 0 }, xHigh);
      if (!Number.isFinite(pxLow) || !Number.isFinite(pxHigh)) continue;
      if (Math.abs(px - pxLow) <= edgeTol) return { win, mode: 'resize-left' };
      if (Math.abs(px - pxHigh) <= edgeTol) return { win, mode: 'resize-right' };
      if (px > pxLow && px < pxHigh) return { win, mode: 'move' };
    }
    return null;
  }

  ensureSpectrumChart() {
    if (this.spectrumChart) return;
    const el = document.getElementById('ramanSpectrumChart');
    if (!el || typeof echarts === 'undefined') return;
    this.spectrumChart = echarts.init(el);

    const zr = this.spectrumChart.getZr();
    zr.on('mousedown', (e) => {
      if (this.brushEnabled || !this.matrix) return;
      const hit = this.hitTestWindowBand(e.offsetX, e.offsetY);
      if (!hit) return;
      const xVal = this.spectrumChart.convertFromPixel({ xAxisIndex: 0 }, e.offsetX);
      if (!Number.isFinite(xVal)) return;
      this.activeWindowId = hit.win.id;
      this.justDragged = false;
      this.dragState = {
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
      if (this.brushEnabled || !this.matrix) return;
      if (this.dragState) {
        const xVal = this.spectrumChart.convertFromPixel({ xAxisIndex: 0 }, e.offsetX);
        if (!Number.isFinite(xVal)) return;
        this.justDragged = true;
        const { win, mode, offsetShift, origLeft, origRight } = this.dragState;
        const spec = this.getAxisSpec();
        const prec = spec.decimals + 1;
        const minHw = spec.minHalfWidth;
        const clampedX = Math.max(this.matrix.shiftMin, Math.min(this.matrix.shiftMax, xVal));

        if (mode === 'move') {
          win.center = Number(Math.max(this.matrix.shiftMin, Math.min(this.matrix.shiftMax, clampedX - offsetShift)).toFixed(prec));
        } else if (mode === 'resize-left') {
          const newLeft = Math.min(origRight - minHw * 2, clampedX);
          win.center = Number(((newLeft + origRight) / 2).toFixed(prec));
          win.halfWidth = Number(Math.max(minHw, (origRight - newLeft) / 2).toFixed(prec));
        } else if (mode === 'resize-right') {
          const newRight = Math.max(origLeft + minHw * 2, clampedX);
          win.center = Number(((origLeft + newRight) / 2).toFixed(prec));
          win.halfWidth = Number(Math.max(minHw, (newRight - origLeft) / 2).toFixed(prec));
        }
        this.syncAutoWindowName(win);

        if (!this.dragRafId) {
          this.dragRafId = requestAnimationFrame(() => {
            this.dragRafId = null;
            this.recomputeAndRender();
          });
        }
        return;
      }

      const hit = this.hitTestWindowBand(e.offsetX, e.offsetY);
      if (hit) {
        el.style.cursor = hit.mode === 'move' ? 'grab' : 'ew-resize';
      } else {
        el.style.cursor = 'crosshair';
      }
    });

    window.addEventListener('mouseup', () => {
      if (!this.dragState) return;
      const win = this.dragState.win;
      this.dragState = null;
      el.style.cursor = 'crosshair';
      if (this.justDragged) {
        const spec = this.getAxisSpec();
        this.recomputeAndRender();
        this.showToast(`已调整窗口 ${this.formatAxisNum(win.center)} ± ${this.formatAxisNum(win.halfWidth, true)} ${spec.unit}`);
        setTimeout(() => { this.justDragged = false; }, 50);
      }
    });

    zr.on('click', (e) => {
      if (this.brushEnabled || this.justDragged || !this.matrix) return;
      if (!this.spectrumChart.containPixel('grid', [e.offsetX, e.offsetY])) return;
      // If user clicked directly on an existing band without dragging, just activate that band
      const hit = this.hitTestWindowBand(e.offsetX, e.offsetY);
      const clickAction = document.getElementById('ramanSelectClickAction').value;
      if (hit && clickAction !== 'create') {
        if (this.activeWindowId !== hit.win.id) {
          this.activeWindowId = hit.win.id;
          this.updateQuickBar();
          this.updateSharedKpiRibbon();
          this.renderWindowList();
          this.renderSpectrumChart();
          this.renderPreviewCharts();
        }
        return;
      }

      const rawShift = this.spectrumChart.convertFromPixel({ xAxisIndex: 0 }, e.offsetX);
      if (!Number.isFinite(rawShift)) return;
      const spec = this.getAxisSpec();
      const snappedShift = Number(this.snapToLocalPeak(rawShift).toFixed(spec.decimals + 1));

      if (clickAction === 'create' || this.windows.length === 0) {
        this.addWindow(snappedShift, spec.defaultHalfWidth);
        this.showToast(`已新建窗口 ${this.formatAxisNum(snappedShift)} ${spec.unit}`);
      } else {
        const target = this.getActiveWindow();
        target.center = snappedShift;
        this.syncAutoWindowName(target);
        this.showToast(`已定位窗口至 ${this.formatAxisNum(snappedShift)} ${spec.unit}`);
      }
      this.recomputeAndRender();
    });

    this.spectrumChart.on('brushEnd', (params) => {
      if (!this.matrix || !params.areas || params.areas.length === 0) return;
      const range = params.areas[0].coordRange;
      if (!Array.isArray(range) || range.length < 2) return;
      const spec = this.getAxisSpec();
      const x1 = Math.min(range[0], range[1]);
      const x2 = Math.max(range[0], range[1]);
      const span = x2 - x1;
      if (span < spec.minHalfWidth) return;

      const prec = spec.decimals + 1;
      const center = Number(((x1 + x2) / 2).toFixed(prec));
      const halfWidth = Number(Math.max(spec.minHalfWidth, span / 2).toFixed(prec));
      const target = this.getActiveWindow();
      if (target) {
        target.center = center;
        target.halfWidth = halfWidth;
        this.syncAutoWindowName(target);
      } else {
        this.addWindow(center, halfWidth);
      }
      this.spectrumChart.dispatchAction({ type: 'brush', areas: [] });
      this.showToast(`已框选区间 ${this.formatAxisNum(center)} ± ${this.formatAxisNum(halfWidth, true)} ${spec.unit}`);
      this.recomputeAndRender();
    });

    this.spectrumChart.on('datazoom', () => {
      this.updateSpectrumZoomLabels();
    });
  }

  updateSpectrumZoomLabels() {
    if (!this.spectrumChart || !this.spectrumZoomRange) return;
    const { min, max } = this.spectrumZoomRange;
    if (!Number.isFinite(min) || !Number.isFinite(max)) return;
    const opt = this.spectrumChart.getOption();
    const dz = opt?.dataZoom?.[1] || opt?.dataZoom?.[0];
    const startVal = Number.isFinite(dz?.startValue)
      ? dz.startValue
      : min + (max - min) * ((Number.isFinite(dz?.start) ? dz.start : 0) / 100);
    const endVal = Number.isFinite(dz?.endValue)
      ? dz.endValue
      : min + (max - min) * ((Number.isFinite(dz?.end) ? dz.end : 100) / 100);
    const spec = this.getAxisSpec();
    const minStr = `${Number(startVal.toFixed(spec.decimals))} ${spec.unit}`;
    const maxStr = `${Number(endVal.toFixed(spec.decimals))} ${spec.unit}`;
    const isDark = document.body.dataset.theme === 'dark';
    const textColor = isDark ? '#cbd5e1' : '#475569';
    this.spectrumChart.setOption({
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

  bindEvents() {
    const fileInput = document.getElementById('ramanFileInput');
    const dropZone = document.getElementById('ramanDropZone');
    if (!fileInput || !dropZone) return;

    const triggerImport = () => fileInput.click();
    dropZone.addEventListener('click', triggerImport);
    dropZone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerImport();
      }
    });
    document.getElementById('ramanBtnEmptyImport')?.addEventListener('click', triggerImport);

    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('dragover');
    });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
      if (e.dataTransfer?.files?.length) this.loadFiles(e.dataTransfer.files, false);
    });

    const ramanStage = document.getElementById('ramanMainStage');
    ramanStage?.addEventListener('dragover', (e) => e.preventDefault());
    ramanStage?.addEventListener('drop', (e) => {
      e.preventDefault();
      if (e.dataTransfer?.files?.length) this.loadFiles(e.dataTransfer.files, false);
    });

    fileInput.addEventListener('change', (e) => {
      if (e.target.files?.length) this.loadFiles(e.target.files, false);
      fileInput.value = '';
    });

    // Dual-configuration reference matrix (⊥ / ||) upload & clear
    const refInput = document.getElementById('ramanRefFileInput');
    document.getElementById('ramanBtnLoadRef')?.addEventListener('click', () => refInput?.click());
    refInput?.addEventListener('change', (e) => {
      if (e.target.files?.length) this.loadFiles(e.target.files, true);
      refInput.value = '';
    });
    document.getElementById('ramanBtnClearRef')?.addEventListener('click', () => {
      this.clearReference();
      this.recomputeAndRender();
      this.showToast('已清除对照构型数据');
    });

    // WITec scan preset selector
    document.getElementById('ramanSelectScanPreset')?.addEventListener('change', (e) => {
      const preset = RamanEngine.WITEC_SCAN_PRESETS.find(p => p.id === e.target.value);
      if (!preset) return;
      document.getElementById('ramanInputStartAngle').value = preset.startAngle;
      document.getElementById('ramanInputStepAngle').value = preset.stepAngle;
      document.getElementById('ramanSelectOpticalFactor').value = preset.opticalFactor;
      this.updateParamSummaryBadge();
      this.savePreferences();
      this.recomputeAndRender();
      this.showToast(`已切换扫描模板: ${preset.label}`);
    });

    // 仪器校准模块：温度感知 Si 亚像素波数校准 + 偏振零位角矫正 Δθ
    this.calibration?.bindEvents();

    // WITec Rig Profile JSON export / import
    const profileInput = document.getElementById('ramanProfileInput');
    document.getElementById('ramanBtnExportProfile')?.addEventListener('click', () => this.exportRigProfile());
    document.getElementById('ramanBtnImportProfile')?.addEventListener('click', () => profileInput?.click());
    profileInput?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) this.importRigProfile(f);
      profileInput.value = '';
    });

    // Spectral mode selector (Raman cm^-1 / PL nm / PL eV) & 1-click nm <-> eV conversion
    document.getElementById('ramanSelectSpectralMode')?.addEventListener('change', (e) => {
      const next = e.target.value;
      const prevKind = this.getAxisSpec().kind;
      const nextKind = RamanEngine.getSpectralMode(next).kind;
      this.switchSpectralMode(next, {
        convertWindows: true,
        resetFilterDefaults: prevKind !== nextKind
      });
    });
    document.getElementById('ramanBtnConvertPlAxis')?.addEventListener('click', () => {
      const target = this.spectralMode === 'pl_nm' ? 'pl_ev' : 'pl_nm';
      this.switchSpectralMode(target, { convertWindows: true, resetFilterDefaults: false });
    });

    const loadDemo = () => {
      this.applyMatrix({ ...RamanEngine.createDemoMatrix(), isDemo: true });
      this.showToast('已载入 3 峰偏振拉曼演示数据');
    };
    const loadPlDemo = () => {
      this.applyMatrix({ ...RamanEngine.createDemoPlMatrix(), isDemo: true });
      this.showToast('已载入 2 峰二维激子偏振 PL 演示数据 (默认 eV)');
    };
    document.getElementById('ramanBtnLoadDemo').addEventListener('click', loadDemo);
    document.getElementById('ramanBtnEmptyDemo')?.addEventListener('click', loadDemo);
    document.getElementById('ramanBtnLoadPlDemo')?.addEventListener('click', loadPlDemo);
    document.getElementById('ramanBtnEmptyPlDemo')?.addEventListener('click', loadPlDemo);

    // Segmented pills
    document.querySelectorAll('[data-view-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.viewMode = btn.dataset.viewMode;
        this.syncPillStates();
        this.savePreferences();
        this.renderPreviewCharts();
      });
    });
    document.querySelectorAll('[data-plot-type]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.plotType = btn.dataset.plotType;
        this.syncPillStates();
        this.savePreferences();
        this.renderPreviewCharts();
      });
    });

    // Paste modal
    const pasteModal = document.getElementById('ramanPasteModal');
    const pasteTextarea = document.getElementById('ramanPasteTextarea');
    const pasteError = document.getElementById('ramanPasteError');
    const openPaste = () => {
      pasteError.textContent = '';
      pasteModal.showModal();
    };
    const closePaste = () => pasteModal.close();
    pasteTextarea.addEventListener('input', () => { pasteError.textContent = ''; });

    document.getElementById('ramanBtnPaste').addEventListener('click', openPaste);
    document.getElementById('ramanBtnEmptyPaste')?.addEventListener('click', openPaste);
    document.getElementById('ramanBtnClosePaste').addEventListener('click', closePaste);
    document.getElementById('ramanBtnCancelPaste').addEventListener('click', closePaste);
    document.getElementById('ramanBtnConfirmPaste').addEventListener('click', () => {
      const text = pasteTextarea.value;
      if (!text || !text.trim()) {
        pasteError.textContent = '请先粘贴光谱矩阵数据。';
        pasteTextarea.focus();
        return;
      }
      try {
        this.loadPastedText(text, '粘贴文本数据');
        pasteTextarea.value = '';
        closePaste();
      } catch (err) {
        pasteError.textContent = `解析失败：${err.message || err}`;
        pasteTextarea.focus();
      }
    });

    window.addEventListener('paste', (e) => {
      if (this.mode !== 'raman' || pasteModal.open || e.defaultPrevented) return;
      const target = e.target;
      if (target?.isContentEditable || target?.closest?.('input, textarea, select')) return;
      const text = e.clipboardData?.getData('text/plain');
      if (text && text.includes('\n')) {
        try {
          this.loadPastedText(text, '剪贴板数据');
          e.preventDefault();
        } catch (err) {
          this.showToast(`粘贴失败：${err.message || err}`, true);
        }
      }
    });

    // Keyboard shortcuts in Raman mode
    window.addEventListener('keydown', (e) => {
      if (this.mode !== 'raman' || !this.matrix || pasteModal.open || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key >= '1' && e.key <= '9') {
        const idx = Number(e.key) - 1;
        if (idx < this.windows.length) {
          this.activeWindowId = this.windows[idx].id;
          this.updateQuickBar();
          this.updateSharedKpiRibbon();
          this.renderWindowList();
          this.renderSpectrumChart();
          this.renderPreviewCharts();
        }
        return;
      }

      const active = this.getActiveWindow();
      if (!active) return;
      const spec = this.getAxisSpec();
      const prec = spec.decimals + 1;
      const step = e.shiftKey ? spec.centerStep * 2 : spec.centerFineStep;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        active.center = Number((active.center - step).toFixed(prec));
        this.syncAutoWindowName(active);
        this.recomputeAndRender();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        active.center = Number((active.center + step).toFixed(prec));
        this.syncAutoWindowName(active);
        this.recomputeAndRender();
      } else if (e.key === '[') {
        e.preventDefault();
        active.halfWidth = Math.max(spec.minHalfWidth, Number((active.halfWidth - spec.hwStep).toFixed(prec)));
        this.recomputeAndRender();
      } else if (e.key === ']') {
        e.preventDefault();
        active.halfWidth = Number((active.halfWidth + spec.hwStep).toFixed(prec));
        this.recomputeAndRender();
      }
    });

    document.getElementById('ramanSheetSelect').addEventListener('change', (e) => {
      if (!this.workbook || !e.target.value) return;
      const { book, fileName, sheetName } = this.workbook;
      try {
        this.applyWorkbook(book, fileName, e.target.value);
      } catch (err) {
        e.target.value = sheetName;
        this.showToast(`工作表读取失败：${err.message || err}`, true);
      }
    });

    const reRenderIds = [
      'ramanChkStokesOnly', 'ramanChkRayleigh', 'ramanInputRayleighMin', 'ramanInputRayleighMax',
      'ramanChkDespike', 'ramanInputShiftOffset',
      'ramanSelectBaseline', 'ramanChkBaselineClamp',
      'ramanSelectOpticalFactor', 'ramanSelectPolarConfig', 'ramanSelectRotationDir',
      'ramanInputStartAngle', 'ramanInputStepAngle', 'ramanInputAngleOffset',
      'ramanSelectSpectrumDisplay', 'ramanSelectGroup', 'ramanSelectCycleMode',
      'ramanChkNormalize', 'ramanChkShowFit', 'ramanChkShowThetaMax'
    ];
    for (const id of reRenderIds) {
      document.getElementById(id)?.addEventListener('change', () => {
        if (id === 'ramanSelectSpectrumDisplay') {
          const ctrl = document.getElementById('ramanSingleAngleCtrl');
          ctrl.style.display = document.getElementById(id).value === 'single' ? 'inline-flex' : 'none';
        }
        if (id === 'ramanInputShiftOffset') {
          const nextOffset = Number(document.getElementById(id).value) || 0;
          const delta = nextOffset - (this.lastShiftOffset || 0);
          this.lastShiftOffset = nextOffset;
          if (Math.abs(delta) > 1e-6) {
            for (const w of this.windows) {
              w.center = Number((w.center + delta).toFixed(2));
              this.syncAutoWindowName(w);
            }
          }
        }
        if (['ramanInputStartAngle', 'ramanInputStepAngle', 'ramanSelectOpticalFactor'].includes(id)) {
          this.syncScanPresetSelection();
        }
        if (id === 'ramanInputAngleOffset') {
          this.syncAngleOffsetControls(Number(document.getElementById(id).value) || 0);
        }
        this.updateParamSummaryBadge();
        this.savePreferences();
        this.recomputeAndRender();
      });
    }

    // 偏振零位角矫正 Δθ 事件已委托至 RamanCalibrationController.bindEvents()
    document.getElementById('ramanBtnExportMatrixXlsx')?.addEventListener('click', () => this.exportProcessedMatrixXlsx());
    document.getElementById('ramanBtnExportMatrixCsv')?.addEventListener('click', () => this.exportProcessedMatrixCsv());

    document.getElementById('ramanRangeSingleSpec').addEventListener('input', (e) => {
      const idx = Number(e.target.value);
      const polarCfg = this.getPolarConfig();
      const angle = (polarCfg.startAngle + idx * polarCfg.stepAngle) * polarCfg.opticalFactor;
      document.getElementById('ramanLblSingleAngle').textContent = `#${idx + 1} (${angle.toFixed(0)}°)`;
      this.renderSpectrumChart();
    });

    const updateActive = (mutator, isCenterChange = false) => {
      const target = this.getActiveWindow();
      if (!target) return;
      mutator(target);
      if (isCenterChange) this.syncAutoWindowName(target);
      this.recomputeAndRender();
    };

    document.getElementById('ramanRangeQuickCenter').addEventListener('input', (e) => {
      updateActive(w => { w.center = Number(e.target.value); }, true);
    });
    document.getElementById('ramanBtnCenterMinus').addEventListener('click', () => {
      const spec = this.getAxisSpec();
      updateActive(w => { w.center = Number((w.center - spec.centerStep).toFixed(spec.decimals + 1)); }, true);
    });
    document.getElementById('ramanBtnCenterPlus').addEventListener('click', () => {
      const spec = this.getAxisSpec();
      updateActive(w => { w.center = Number((w.center + spec.centerStep).toFixed(spec.decimals + 1)); }, true);
    });
    document.getElementById('ramanRangeQuickHw').addEventListener('input', (e) => {
      const spec = this.getAxisSpec();
      updateActive(w => { w.halfWidth = Math.max(spec.minHalfWidth, Number(e.target.value)); }, false);
    });
    document.getElementById('ramanBtnHwMinus').addEventListener('click', () => {
      const spec = this.getAxisSpec();
      updateActive(w => { w.halfWidth = Math.max(spec.minHalfWidth, Number((w.halfWidth - spec.hwStep).toFixed(spec.decimals + 1))); }, false);
    });
    document.getElementById('ramanBtnHwPlus').addEventListener('click', () => {
      const spec = this.getAxisSpec();
      updateActive(w => { w.halfWidth = Number((w.halfWidth + spec.hwStep).toFixed(spec.decimals + 1)); }, false);
    });
    document.getElementById('ramanBtnSyncHwAll')?.addEventListener('click', () => {
      const active = this.getActiveWindow();
      if (!active || this.windows.length === 0) return;
      const spec = this.getAxisSpec();
      for (const w of this.windows) w.halfWidth = active.halfWidth;
      this.recomputeAndRender();
      this.showToast(`已将全部 ${this.windows.length} 个窗口半缝宽统一为 ±${this.formatAxisNum(active.halfWidth, true)} ${spec.unit}`);
    });

    document.getElementById('ramanBtnBrush').addEventListener('click', () => {
      if (!this.matrix) return;
      this.ensureSpectrumChart();
      this.brushEnabled = !this.brushEnabled;
      const btn = document.getElementById('ramanBtnBrush');
      btn.classList.toggle('raman-active-toggle', this.brushEnabled);
      btn.textContent = this.brushEnabled ? '退出框选' : '拖拽框选缝宽';
      this.spectrumChart.dispatchAction({
        type: 'takeGlobalCursor',
        key: 'brush',
        brushOption: this.brushEnabled ? { brushType: 'lineX', brushMode: 'single' } : false
      });
    });

    document.getElementById('ramanBtnResetZoom')?.addEventListener('click', () => {
      this.spectrumChart?.dispatchAction({ type: 'dataZoom', start: 0, end: 100 });
    });

    document.getElementById('ramanBtnAddWindow').addEventListener('click', () => {
      if (!this.matrix) return;
      const spec = this.getAxisSpec();
      const c = this.suggestNextCenter();
      this.addWindow(c, spec.defaultHalfWidth);
      this.recomputeAndRender();
      this.showToast(`已添加窗口 ${this.formatAxisNum(c)} ${spec.unit}`);
    });

    document.getElementById('ramanBtnAutoPeaks').addEventListener('click', () => {
      if (!this.matrix) return;
      this.autoPopulatePeaks(4);
      this.recomputeAndRender();
      this.showToast(`自动寻峰完成，已创建 ${this.windows.length} 个窗口`);
    });

    document.getElementById('ramanBtnSavePreset')?.addEventListener('click', () => this.saveWindowPreset());
    document.getElementById('ramanBtnLoadPreset')?.addEventListener('click', () => this.loadWindowPreset());

    document.getElementById('ramanBtnExportCsv').addEventListener('click', () => this.exportMultiCsv());
    document.getElementById('ramanBtnExportMontage')?.addEventListener('click', () => this.exportMontagePng());
    document.getElementById('ramanBtnExportExcel')?.addEventListener('click', () => this.exportMultiExcel());
    document.getElementById('ramanBtnExportExcelSidebar')?.addEventListener('click', () => this.exportMultiExcel());

    window.addEventListener('resize', () => this.resizeCharts());
  }

  getActiveWindow() {
    return this.windows.find(w => w.id === this.activeWindowId) || this.windows[0] || null;
  }

  async loadFiles(fileList, isRef = false, { switchWorkspace = false, isCurrent = () => true } = {}) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return false;
    const importKey = isRef ? 'referenceImportId' : 'primaryImportId';
    const requestId = ++this[importKey];
    const canApply = () => requestId === this[importKey] && isCurrent();
    const name = files[0].name;
    this.showToast(files.length === 1 ? `正在读取 ${name}…` : `正在读取 ${files.length} 个光谱文件…`);
    try {
      if (files.length > 1 && files.some(file => /\.xlsx$/i.test(file.name))) {
        throw new Error('Excel 请逐个导入。WITec 多文件合并支持 TXT、CSV、TSV 和 DAT。');
      }
      if (/\.xlsx$/i.test(name)) {
        const book = await XlsxReader.parseXlsxBuffer(await files[0].arrayBuffer());
        if (!canApply()) return false;
        if (isRef) {
          this.applyRefMatrix(this.readWorkbookMatrix(book, name).matrix);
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
          this.applyRefMatrix(matrix);
        } else {
          this.applyMatrix(matrix);
        }
      }
      if (switchWorkspace) this.setWorkspaceMode('raman');
      const action = isRef ? '已叠加对照构型' : '已导入';
      this.showToast(files.length === 1 ? `${action}：${name}` : `${action}：${files.length} 个 WITec 文件（${(isRef ? this.refRawMatrix : this.rawMatrix).spectrumCount} 条光谱）`);
      return true;
    } catch (err) {
      if (canApply()) {
        this.showToast(`${isRef ? '对照谱' : '光谱'}导入失败：${err.message || err}`, true);
      }
      return false;
    }
  }

  loadPastedText(text, sourceName = '粘贴文本数据') {
    const { rows, meta } = XlsxReader.parseDelimitedTextWithMeta(text);
    const matrix = XlsxReader.buildSpectralMatrix(rows, sourceName, meta);
    this.applyMatrix({ ...matrix, sourceKind: 'pasted_text' });
    this.showToast(`已导入：${sourceName}`);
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
    this.applyMatrix(matrix, { book, fileName, sheetName });
  }

  clearReference() {
    this.referenceImportId++;
    this.refRawMatrix = null;
    this.refMatrix = null;
    const status = document.getElementById('ramanRefStatus');
    status.textContent = '';
    status.style.display = 'none';
    document.getElementById('ramanBtnClearRef').style.display = 'none';
  }

  applyRefMatrix(matrix) {
    if (!this.rawMatrix || this.rawMatrix.isSingleSpectrum || matrix.isSingleSpectrum) {
      throw new Error('叠加对照需要两份偏振光谱矩阵，每份至少包含两条光谱。');
    }
    this.refRawMatrix = matrix;
    const st = document.getElementById('ramanRefStatus');
    const clr = document.getElementById('ramanBtnClearRef');
    if (st) {
      st.style.display = 'block';
      st.textContent = `对照构型: ${matrix.fileName} (${matrix.spectrumCount} 谱)`;
    }
    if (clr) clr.style.display = 'inline-flex';
    this.recomputeAndRender();
  }

  syncScanPresetSelection() {
    const sel = document.getElementById('ramanSelectScanPreset');
    if (!sel) return;
    const s = Number(document.getElementById('ramanInputStartAngle')?.value) || 0;
    const step = Number(document.getElementById('ramanInputStepAngle')?.value) || 5;
    const k = Number(document.getElementById('ramanSelectOpticalFactor')?.value) || 2;
    const count = this.rawMatrix?.spectrumCount;
    const hit = RamanEngine.WITEC_SCAN_PRESETS.find(p =>
      (!count || p.count === count) && p.startAngle === s && Math.abs(p.stepAngle - step) < 1e-6 && p.opticalFactor === k
    );
    sel.value = hit ? hit.id : 'custom';
  }

  prepareWorkingMatrix(rawMat, updateBadge = false) {
    if (!rawMat) return null;
    let working = rawMat;
    const srcMode = (rawMat === this.rawMatrix) ? this.nativeSpectralMode : RamanEngine.detectSpectralMode(rawMat);
    if (srcMode !== this.spectralMode) {
      working = RamanEngine.convertSpectralAxis(working, srcMode, this.spectralMode);
    }
    const despikeOn = Boolean(document.getElementById('ramanChkDespike')?.checked);
    if (despikeOn && working.spectra.length >= 3) {
      const rayCfg = this.getRayleighConfig();
      const res = RamanEngine.removeCosmicRays(working, {
        rayleighEnabled: Boolean(rayCfg.enabled),
        rayleighMin: rayCfg.min,
        rayleighMax: rayCfg.max
      });
      working = res.matrix;
      if (updateBadge) {
        this.lastDespikeInfo = { repairedPixels: res.repairedPixels, affectedSpectra: res.affectedSpectra };
        const badge = document.getElementById('ramanDespikeBadge');
        if (badge) {
          badge.textContent = res.repairedPixels > 0 ? `已修复 ${res.repairedPixels} 点` : '无尖峰';
        }
      }
    } else if (updateBadge) {
      this.lastDespikeInfo = { repairedPixels: 0, affectedSpectra: 0 };
      const badge = document.getElementById('ramanDespikeBadge');
      if (badge) badge.textContent = '关闭';
    }
    const shiftOffset = Number(document.getElementById('ramanInputShiftOffset')?.value) || 0;
    if (Math.abs(shiftOffset) > 1e-6) {
      working = RamanEngine.applyShiftOffset(working, shiftOffset);
    }
    const baseMethod = document.getElementById('ramanSelectBaseline')?.value || 'none';
    const baseClamp = Boolean(document.getElementById('ramanChkBaselineClamp')?.checked);
    if (baseMethod !== 'none') {
      const rayCfg = this.getRayleighConfig();
      const bRes = RamanEngine.subtractMatrixBaseline(working, baseMethod, {
        clampZero: baseClamp,
        rayleighEnabled: Boolean(rayCfg.enabled),
        rayleighMin: rayCfg.min,
        rayleighMax: rayCfg.max
      });
      working = bRes.matrix;
      if (updateBadge) {
        this.lastBaselineInfo = {
          method: bRes.method,
          clampZero: bRes.clampZero,
          applied: bRes.applied,
          meanSubtracted: bRes.meanSubtracted
        };
        const bBadge = document.getElementById('ramanBaselineBadge');
        if (bBadge) bBadge.textContent = bRes.applied ? `已扣均值 ${bRes.meanSubtracted}` : '关闭';
      }
    } else if (updateBadge) {
      this.lastBaselineInfo = { method: 'none', clampZero: false, applied: false, meanSubtracted: 0 };
      const bBadge = document.getElementById('ramanBaselineBadge');
      if (bBadge) bBadge.textContent = '关闭';
    }
    return working;
  }

  applyMatrix(matrix, workbook = null) {
    const hadReference = Boolean(this.refRawMatrix);
    this.primaryImportId++;
    this.clearReference();
    this.workbook = workbook;
    const sheetSelect = document.getElementById('ramanSheetSelect');
    sheetSelect.replaceChildren(...(workbook?.book.sheetNames || []).map(name => new Option(name, name)));
    if (workbook) sheetSelect.value = workbook.sheetName;
    document.getElementById('ramanSheetField').style.display = workbook?.book.sheetNames.length > 1 ? 'block' : 'none';
    this.rawMatrix = matrix;
    const detectedMode = RamanEngine.detectSpectralMode(matrix);
    this.nativeSpectralMode = detectedMode;
    // PL 数据默认统一以光子能量 eV 显示与拟合（原始 nm 无损换算，仍可一键切回 nm）
    const targetMode = detectedMode === 'pl_nm' ? 'pl_ev' : detectedMode;
    const prevMode = this.spectralMode;
    const targetSpec = RamanEngine.getSpectralMode(targetMode);

    // Auto-adapt spectral mode & Raman-vs-PL filter defaults on new import
    const keepWindows = Boolean(document.getElementById('ramanChkKeepWindows')?.checked) && this.windows.length > 0 && prevMode === targetMode;
    if (prevMode !== targetMode) {
      this.spectralMode = targetMode;
      const chkStokes = document.getElementById('ramanChkStokesOnly');
      const chkRay = document.getElementById('ramanChkRayleigh');
      if (chkStokes) chkStokes.checked = targetSpec.defaultStokesOnly;
      if (chkRay) chkRay.checked = targetSpec.defaultRayleigh;
      const offEl = document.getElementById('ramanInputShiftOffset');
      if (offEl) offEl.value = '0';
      this.lastShiftOffset = 0;
    }
    this.applySpectralModeUI();
    this.matrix = this.prepareWorkingMatrix(matrix, true);
    if (this.mode === 'raman') this.ensureSpectrumChart();

    // Auto-match WITec scan preset for common point counts (19/37/73/145)
    const suggested = RamanEngine.suggestScanPreset(matrix.spectrumCount);
    if (suggested) {
      const curStep = Number(document.getElementById('ramanInputStepAngle')?.value) || 5;
      const curSpan = (matrix.spectrumCount - 1) * curStep * (Number(document.getElementById('ramanSelectOpticalFactor')?.value) || 2);
      if (curSpan < 350 || curSpan > 1090) {
        document.getElementById('ramanInputStartAngle').value = suggested.startAngle;
        document.getElementById('ramanInputStepAngle').value = suggested.stepAngle;
        document.getElementById('ramanSelectOpticalFactor').value = suggested.opticalFactor;
      }
      this.syncScanPresetSelection();
    }
    this.updateParamSummaryBadge();

    document.getElementById('ramanBtnAddWindow').disabled = false;
    document.getElementById('ramanBtnAutoPeaks').disabled = false;
    document.getElementById('ramanBtnSavePreset').disabled = false;
    document.getElementById('ramanBtnLoadPreset').disabled = false;
    document.getElementById('ramanBtnBrush').disabled = false;
    document.getElementById('ramanBtnCalibSi').disabled = !targetSpec.supportsSiCalib;
    const loadRefBtn = document.getElementById('ramanBtnLoadRef');
    if (loadRefBtn) loadRefBtn.disabled = matrix.isSingleSpectrum;
    const resetBtn = document.getElementById('ramanBtnResetZoom');
    if (resetBtn) resetBtn.disabled = false;
    document.getElementById('ramanBtnExportCsv').disabled = matrix.isSingleSpectrum;
    const xlMain = document.getElementById('ramanBtnExportExcel');
    const xlSide = document.getElementById('ramanBtnExportExcelSidebar');
    const matXlsx = document.getElementById('ramanBtnExportMatrixXlsx');
    const matCsv = document.getElementById('ramanBtnExportMatrixCsv');
    const montageBtn = document.getElementById('ramanBtnExportMontage');
    if (xlMain) xlMain.disabled = matrix.isSingleSpectrum;
    if (xlSide) xlSide.disabled = matrix.isSingleSpectrum;
    if (matXlsx) matXlsx.disabled = false;
    if (matCsv) matCsv.disabled = false;
    if (montageBtn) montageBtn.disabled = matrix.isSingleSpectrum;

    const rangeEl = document.getElementById('ramanRangeSingleSpec');
    rangeEl.max = Math.max(0, matrix.spectrumCount - 1);
    rangeEl.value = 0;

    document.getElementById('ramanDatasetStatus').textContent =
      `${matrix.isDemo ? '模拟示例' : '已加载'} [${targetSpec.shortLabel}]: ${matrix.fileName} (${matrix.rowCount} 点 × ${matrix.spectrumCount} 谱)` +
      (hadReference ? ' · 已解除上一份对照谱的关联' : '');
    document.getElementById('ramanSpectrumHint').textContent =
      `快捷键: ←/→ 调峰位 · [/] 调缝宽 · 1~9 切窗口`;

    if (!keepWindows) {
      this.windows = [];
      this.nextWinId = 1;
      this.autoPopulatePeaks(targetSpec.kind === 'pl' ? 2 : 3);
    }
    this.recomputeAndRender();
  }

  getRayleighConfig() {
    const spec = this.getAxisSpec();
    const stokesOnly = spec.kind === 'raman' && Boolean(document.getElementById('ramanChkStokesOnly')?.checked);
    const rayleighOn = Boolean(document.getElementById('ramanChkRayleigh')?.checked);
    const rMin = Number(document.getElementById('ramanInputRayleighMin').value);
    const rMax = Number(document.getElementById('ramanInputRayleighMax').value);
    const safeMin = Number.isFinite(rMin) ? rMin : -50;
    const safeMax = Number.isFinite(rMax) ? rMax : 50;
    if (stokesOnly) {
      return { enabled: true, min: -1e9, max: Math.max(20, rayleighOn ? safeMax : 20) };
    }
    return { enabled: rayleighOn, min: safeMin, max: safeMax };
  }

  getPolarConfig() {
    return {
      opticalFactor: Number(document.getElementById('ramanSelectOpticalFactor').value) || 2,
      polarConfig: document.getElementById('ramanSelectPolarConfig').value,
      startAngle: Number(document.getElementById('ramanInputStartAngle').value) || 0,
      stepAngle: Number(document.getElementById('ramanInputStepAngle').value) || 5,
      angleOffset: Number(document.getElementById('ramanInputAngleOffset')?.value) || 0,
      rotationDir: Number(document.getElementById('ramanSelectRotationDir')?.value) === -1 ? -1 : 1,
      selectedGroup: document.getElementById('ramanSelectGroup')?.value || 'mean',
      normalize: document.getElementById('ramanChkNormalize').checked
    };
  }

  exportRigProfile() {
    const polarCfg = this.getPolarConfig();
    const profile = {
      app: 'PolarisView',
      type: 'witec_rig_profile',
      version: window.POLARISVIEW_VERSION,
      exportedAt: new Date().toISOString(),
      settings: {
        spectralMode: this.spectralMode,
        scanPreset: document.getElementById('ramanSelectScanPreset')?.value || 'custom',
        opticalFactor: polarCfg.opticalFactor,
        polarConfig: polarCfg.polarConfig,
        startAngle: polarCfg.startAngle,
        stepAngle: polarCfg.stepAngle,
        angleOffset: polarCfg.angleOffset,
        rotationDir: polarCfg.rotationDir,
        shiftOffset: Number(document.getElementById('ramanInputShiftOffset')?.value) || 0,
        siTempPreset: document.getElementById('ramanSelectSiTemp')?.value || '1.65',
        siTarget: Number(document.getElementById('ramanInputSiTarget')?.value) || 524.85,
        despike: Boolean(document.getElementById('ramanChkDespike')?.checked),
        stokesOnly: Boolean(document.getElementById('ramanChkStokesOnly')?.checked),
        rayleighEnabled: Boolean(document.getElementById('ramanChkRayleigh')?.checked),
        rayleighMin: Number(document.getElementById('ramanInputRayleighMin')?.value) || -50,
        rayleighMax: Number(document.getElementById('ramanInputRayleighMax')?.value) || 50
      },
      windows: this.windows.map(({ name, customNamed, center, halfWidth, method, enabled, color }) => ({
        name, customNamed: Boolean(customNamed), center, halfWidth, method, enabled, color
      }))
    };
    const blob = new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `polarisview_witec_profile_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    this.showToast('已导出 WITec 机台配置 JSON');
  }

  async importRigProfile(file) {
    try {
      const text = await file.text();
      const profile = JSON.parse(text);
      const s = profile.settings || {};
      const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.value = String(v); };
      const setChk = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.checked = Boolean(v); };
      if (s.spectralMode) {
        this.spectralMode = RamanEngine.getSpectralMode(s.spectralMode).id;
        this.applySpectralModeUI();
      }
      setVal('ramanSelectScanPreset', s.scanPreset);
      setVal('ramanSelectOpticalFactor', s.opticalFactor);
      setVal('ramanSelectPolarConfig', s.polarConfig);
      setVal('ramanInputStartAngle', s.startAngle);
      setVal('ramanInputStepAngle', s.stepAngle);
      setVal('ramanInputAngleOffset', s.angleOffset);
      setVal('ramanSelectRotationDir', s.rotationDir);
      setVal('ramanInputShiftOffset', s.shiftOffset);
      this.lastShiftOffset = Number(s.shiftOffset) || 0;
      setChk('ramanChkDespike', s.despike);
      setChk('ramanChkStokesOnly', s.stokesOnly);
      setChk('ramanChkRayleigh', s.rayleighEnabled);
      setVal('ramanInputRayleighMin', s.rayleighMin);
      setVal('ramanInputRayleighMax', s.rayleighMax);
      if (Array.isArray(profile.windows) && profile.windows.length > 0) {
        localStorage.setItem('polarisview_raman_window_preset', JSON.stringify(profile.windows));
        if (this.rawMatrix) {
          this.windows = [];
          this.nextWinId = 1;
          for (const item of profile.windows) {
            this.addWindow(item.center, item.halfWidth || 5, item.customNamed ? item.name : null, item.method || 'area_local_bg', item.enabled !== false, item.color || null);
          }
        }
      }
      this.updateParamSummaryBadge();
      this.savePreferences();
      if (this.rawMatrix) this.recomputeAndRender();
      this.showToast('已导入 WITec 机台配置');
    } catch (err) {
      alert(`配置导入失败: ${err.message || err}`);
    }
  }

  refreshGroupSelectorOptions() {
    const sel = document.getElementById('ramanSelectGroup');
    if (!sel || !this.extractedList || this.extractedList.length === 0) return;
    const cycles = this.extractedList[0].result.cycles || [];
    const indepCount = cycles.filter(c => !c.isOverlap).length;
    const hasOverlap = cycles.some(c => c.isOverlap);
    const n = cycles.length;
    const prev = sel.value || 'mean';
    const opts = [];
    opts.push(`<option value="mean">独立周期均值 (${indepCount}组)</option>`);
    if (hasOverlap) {
      opts.push(`<option value="mean3">三组均值 (含180°~540°)</option>`);
    }
    if (n > 1) {
      opts.push(`<option value="all">全部 ${n} 组叠加对比</option>`);
    }
    for (const c of cycles) {
      opts.push(`<option value="${c.cycleIndex}">${c.label}</option>`);
    }
    const html = opts.join('');
    if (sel.innerHTML !== html) {
      sel.innerHTML = html;
      const validVals = new Set(['mean', ...(hasOverlap ? ['mean3'] : []), ...(n > 1 ? ['all'] : []), ...cycles.map(c => String(c.cycleIndex))]);
      sel.value = validVals.has(prev) ? prev : 'mean';
    }
  }

  autoPopulatePeaks(maxPeaks = 3) {
    if (!this.matrix) return;
    const spec = this.getAxisSpec();
    const rayleighCfg = this.getRayleighConfig();
    const summary = RamanEngine.computeSummarySpectra(this.matrix, rayleighCfg);
    const peaks = RamanEngine.findTopPeaks(this.matrix.shiftAxis, summary.mean, {
      rayleighCfg,
      maxPeaks,
      minDistance: spec.minPeakDistance,
      prominenceSpan: spec.prominenceSpan
    });
    this.windows = [];
    this.nextWinId = 1;
    if (peaks.length === 0) {
      const mid = Number(((this.matrix.shiftMin + this.matrix.shiftMax) / 2).toFixed(spec.decimals));
      this.addWindow(mid, spec.defaultHalfWidth);
    } else {
      for (const p of peaks) this.addWindow(Number(p.center.toFixed(spec.decimals + 1)), spec.defaultHalfWidth);
    }
  }

  suggestNextCenter() {
    const spec = this.getAxisSpec();
    const rayleigh = this.getRayleighConfig();
    const fallback = (this.matrix.shiftMin + this.matrix.shiftMax) / 2;
    const summary = this.summary || RamanEngine.computeSummarySpectra(this.matrix, rayleigh);
    const peaks = RamanEngine.findTopPeaks(this.matrix.shiftAxis, summary.mean, {
      rayleighCfg: rayleigh,
      maxPeaks: 10,
      minDistance: spec.minPeakDistance * 0.8,
      prominenceSpan: spec.prominenceSpan
    });
    for (const p of peaks) {
      if (this.windows.every(w => Math.abs(w.center - p.center) > spec.minPeakDistance * 0.65)) {
        return Number(p.center.toFixed(spec.decimals + 1));
      }
    }
    return Number(fallback.toFixed(spec.decimals));
  }

  addWindow(center, halfWidth = null, customName = null, method = 'area_local_bg', enabled = true, color = null) {
    const spec = this.getAxisSpec();
    const hw = halfWidth !== null && halfWidth !== undefined ? Number(halfWidth) : spec.defaultHalfWidth;
    const id = `win_${this.nextWinId++}`;
    const resolvedColor = color || RamanEngine.DEFAULT_PALETTE[(this.windows.length) % RamanEngine.DEFAULT_PALETTE.length];
    const isCustom = Boolean(customName && String(customName).trim());
    this.windows.push({
      id,
      name: isCustom ? String(customName).trim() : `${Number(center).toFixed(spec.decimals)} ${spec.unit}`,
      customNamed: isCustom,
      center: Number(center),
      halfWidth: Math.max(spec.minHalfWidth, hw),
      method,
      enabled,
      color: resolvedColor
    });
    this.activeWindowId = id;
  }

  syncAutoWindowName(win) {
    if (win && !win.customNamed) {
      const spec = this.getAxisSpec();
      win.name = `${Number(win.center).toFixed(spec.decimals)} ${spec.unit}`;
    }
  }

  saveWindowPreset() {
    if (!this.windows || this.windows.length === 0) {
      this.showToast('当前没有可保存的峰位窗口');
      return;
    }
    const payload = this.windows.map(({ name, customNamed, center, halfWidth, method, enabled, color }) => ({
      name, customNamed: Boolean(customNamed), center, halfWidth, method, enabled, color
    }));
    localStorage.setItem('polarisview_raman_window_preset', JSON.stringify(payload));
    this.showToast(`已保存 ${payload.length} 个峰位窗口为默认预设`);
  }

  loadWindowPreset() {
    if (!this.matrix) return;
    try {
      const raw = localStorage.getItem('polarisview_raman_window_preset');
      if (!raw) {
        this.showToast('尚未保存过峰位预设');
        return;
      }
      const list = JSON.parse(raw);
      if (!Array.isArray(list) || list.length === 0) {
        this.showToast('已保存的峰位预设为空');
        return;
      }
      this.windows = [];
      this.nextWinId = 1;
      for (const item of list) {
        this.addWindow(
          item.center,
          item.halfWidth || 5,
          item.customNamed ? item.name : null,
          item.method || 'area_local_bg',
          item.enabled !== false,
          item.color || null
        );
      }
      this.recomputeAndRender();
      this.showToast(`已载入 ${this.windows.length} 个预设峰位窗口`);
    } catch (_) {
      this.showToast('读取峰位预设失败');
    }
  }

  formatEr(stats) {
    if (stats.extinctionRatio !== null && Number.isFinite(stats.extinctionRatio)) {
      return stats.extinctionRatio > 999 ? '>999' : stats.extinctionRatio.toFixed(1);
    }
    if (stats.fitMax > 0 && stats.fitMin <= 1e-4) return '>100 (高消光)';
    return '--';
  }

  recomputeAndRender() {
    if (!this.rawMatrix) return;
    this.matrix = this.prepareWorkingMatrix(this.rawMatrix, true);
    this.refMatrix = this.prepareWorkingMatrix(this.refRawMatrix, false);

    const rayleighCfg = this.getRayleighConfig();
    this.summary = RamanEngine.computeSummarySpectra(this.matrix, rayleighCfg);
    const polarCfg = this.getPolarConfig();
    this.extractedList = this.windows.map(win => {
      const result = RamanEngine.extractPeakWindow(this.matrix, win, polarCfg, MalusFitter);
      let refResult = null;
      let depolRatio = null;
      if (this.refMatrix && !this.refMatrix.isSingleSpectrum) {
        refResult = RamanEngine.extractPeakWindow(this.refMatrix, win, polarCfg, MalusFitter);
        const mainMaxRaw = (result.stats.fitMax || result.stats.yMax || 0) * (result.stats.normFactor || 1);
        const refMaxRaw = (refResult.stats.fitMax || refResult.stats.yMax || 0) * (refResult.stats.normFactor || 1);
        if (mainMaxRaw > 1e-6 && refMaxRaw >= 0) {
          depolRatio = refMaxRaw / mainMaxRaw;
        }
      }
      return { win, result, refResult, depolRatio };
    });

    this.refreshGroupSelectorOptions();
    this.updateQuickBar();
    this.updateSharedKpiRibbon();
    this.renderWindowList();
    this.renderAll();
  }

  updateSharedKpiRibbon() {
    if (this.mode !== 'raman') return;
    const active = this.getActiveWindow();
    const item = this.extractedList?.find(e => e.win.id === active?.id);
    const s = item?.result?.stats;

    const setVal = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    if (!s || this.matrix?.isSingleSpectrum) {
      setVal('ribbonDolp', '—');
      setVal('ribbonER', '—');
      setVal('ribbonTheta', '—');
      setVal('ribbonR2', '—');
      setVal('ribbonBg', '—');
      setVal('ribbonModulation', '—');
      setVal('ribbonRmse', '—');
      return;
    }

    setVal('ribbonDolp', s.dolpPercent !== null ? `${s.dolpPercent.toFixed(1)}%` : '—');
    setVal('ribbonER', this.formatEr(s));
    setVal('ribbonTheta', s.thetaMax !== null ? `${s.thetaMax.toFixed(1)}° (拟合)` : '—');
    const ribbonThetaEl = document.getElementById('ribbonTheta');
    if (ribbonThetaEl) {
      const meas = s.measuredThetaMax !== null && s.measuredThetaMax !== undefined ? `${s.measuredThetaMax.toFixed(1)}°` : '--';
      ribbonThetaEl.title = `拟合极大值 (主值): ${s.thetaMax !== null ? s.thetaMax.toFixed(1) + '°' : '--'} | 离散实测极值 (仅供参考): ${meas}`;
    }
    setVal('ribbonR2', s.rSquaredPercent !== null ? `${s.rSquaredPercent.toFixed(2)}%` : '—');
    setVal('ribbonBg', active ? active.name : '—');
    setVal('ribbonModulation', s.thetaMin !== null ? `θmin ${s.thetaMin.toFixed(1)}°` : '—');
    setVal('ribbonRmse', s.cycleCoherence !== null && s.cycleCoherence !== undefined
      ? s.cycleCoherence.toFixed(3)
      : (s.rmse !== null ? `${s.rmse.toFixed(2)}` : '—'));
  }

  updateQuickBar() {
    const bar = document.getElementById('ramanQuickBar');
    const active = this.getActiveWindow();
    if (!this.matrix || !active) {
      bar.style.display = 'none';
      return;
    }
    const spec = this.getAxisSpec();
    bar.style.display = 'flex';
    document.getElementById('ramanQuickDot').style.background = active.color;
    document.getElementById('ramanQuickName').textContent = active.name;

    const rayleigh = this.getRayleighConfig();
    const minShift = rayleigh.enabled && spec.kind === 'raman' ? Math.max(this.matrix.shiftMin, rayleigh.max) : this.matrix.shiftMin;
    const centerSlider = document.getElementById('ramanRangeQuickCenter');
    centerSlider.min = String(Number(minShift.toFixed(spec.decimals)));
    centerSlider.max = String(Number(this.matrix.shiftMax.toFixed(spec.decimals)));
    centerSlider.step = String(spec.centerFineStep);
    centerSlider.value = String(active.center);
    const companion = RamanEngine.formatCompanionUnit(active.center, spec.id);
    document.getElementById('ramanLblQuickCenter').textContent = companion
      ? `${this.formatAxisNum(active.center)} ${spec.unit} (${companion})`
      : `${this.formatAxisNum(active.center)} ${spec.unit}`;

    const hwSlider = document.getElementById('ramanRangeQuickHw');
    hwSlider.min = String(spec.minHalfWidth);
    hwSlider.max = String(spec.maxSliderHw);
    hwSlider.step = String(spec.hwStep);
    hwSlider.value = String(Math.min(spec.maxSliderHw, active.halfWidth));
    document.getElementById('ramanLblQuickHw').textContent = `±${this.formatAxisNum(active.halfWidth, true)} ${spec.unit}`;
  }

  renderAll() {
    this.pendingRender = this.mode !== 'raman';
    if (this.pendingRender) return;
    this.renderSpectrumChart();
    this.renderPreviewCharts();
    this.chartTheme = document.body.dataset.theme || 'light';
    this.renderSummaryTable();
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

  renderWindowList() {
    const container = document.getElementById('ramanWindowList');
    if (this.windows.length === 0) {
      container.innerHTML = '<div style="font-size:0.74rem;color:var(--text-muted);">暂无窗口，请点击“+ 添加”</div>';
      return;
    }

    const spec = this.getAxisSpec();
    container.innerHTML = '';
    this.windows.forEach((win, idx) => {
      const s = this.extractedList?.find(e => e.win.id === win.id)?.result?.stats;
      const thetaStr = s?.thetaMax !== null && s?.thetaMax !== undefined ? `θmax ${s.thetaMax.toFixed(1)}°` : '';
      const r2Str = s?.rSquaredPercent !== null && s?.rSquaredPercent !== undefined ? `R² ${s.rSquaredPercent.toFixed(1)}%` : '';
      const companion = RamanEngine.formatCompanionUnit(win.center, spec.id);

      const card = document.createElement('div');
      card.className = `raman-peak-item${win.id === this.activeWindowId ? ' active' : ''}`;
      card.style.borderLeftColor = win.color;

      card.innerHTML = `
        <div class="raman-peak-head">
          <div class="raman-peak-identity">
            <input type="checkbox" class="win-enable" ${win.enabled ? 'checked' : ''} title="显示/隐藏" aria-label="显示峰位窗口 ${idx + 1}">
            <span style="font-size:0.65rem;color:var(--text-muted);font-weight:700;">#${idx + 1}</span>
            <input type="text" class="raman-peak-name" value="${this.escapeHtml(win.name)}" aria-label="峰位窗口 ${idx + 1} 名称">
          </div>
          <div class="raman-card-actions">
            <button class="btn btn-secondary btn-xs win-send" type="button" title="将主光谱矩阵的峰窗口序列发送至单通道分析" ${this.rawMatrix.isSingleSpectrum ? 'disabled' : ''}>送至单通道</button>
            <button class="btn btn-secondary btn-xs win-del" type="button" aria-label="删除峰位窗口 ${idx + 1}">×</button>
          </div>
        </div>
        <div class="raman-peak-grid">
          <div>
            <label class="form-label" for="ramanWinCenter${win.id}">中心峰位 (${spec.unit})${companion ? ` · ${companion}` : ''}</label>
            <input id="ramanWinCenter${win.id}" type="number" class="input-text win-center" value="${win.center}" step="${spec.centerFineStep}">
          </div>
          <div>
            <label class="form-label" for="ramanWinHalfWidth${win.id}">半缝宽 ${spec.hwSymbol} (${spec.unit})</label>
            <input id="ramanWinHalfWidth${win.id}" type="number" class="input-text win-hw" value="${win.halfWidth}" step="${spec.hwStep}" min="${spec.minHalfWidth}">
          </div>
        </div>
        <div class="raman-peak-foot">
          <select class="select-input win-method" aria-label="提取方式">
            <option value="area_local_bg" ${win.method === 'area_local_bg' ? 'selected' : ''}>积分面积(扣基线)</option>
            <option value="peak_local_bg" ${win.method === 'peak_local_bg' ? 'selected' : ''}>局部峰值(扣基线)</option>
            <option value="area_raw" ${win.method === 'area_raw' ? 'selected' : ''}>原始积分面积</option>
          </select>
          <span style="font-weight:700;color:${win.color};">${[thetaStr, r2Str].filter(Boolean).join(' · ')}</span>
        </div>
      `;

      card.addEventListener('click', (e) => {
        if (e.target.closest('button, input, select')) return;
        this.activeWindowId = win.id;
        this.updateQuickBar();
        this.updateSharedKpiRibbon();
        this.renderWindowList();
        this.renderSpectrumChart();
        this.renderPreviewCharts();
      });

      card.querySelector('.win-enable').addEventListener('change', (e) => {
        win.enabled = e.target.checked;
        this.recomputeAndRender();
      });
      card.querySelector('.raman-peak-name').addEventListener('change', (e) => {
        const trimmed = e.target.value.trim();
        if (trimmed) {
          win.name = trimmed;
          win.customNamed = true;
        } else {
          win.customNamed = false;
          this.syncAutoWindowName(win);
        }
        this.updateQuickBar();
        this.updateSharedKpiRibbon();
        this.renderAll();
      });
      card.querySelector('.win-center').addEventListener('change', (e) => {
        const val = Number(e.target.value);
        if (Number.isFinite(val)) {
          win.center = val;
          this.syncAutoWindowName(win);
          this.activeWindowId = win.id;
          this.recomputeAndRender();
        }
      });
      card.querySelector('.win-hw').addEventListener('change', (e) => {
        const val = Number(e.target.value);
        if (Number.isFinite(val) && val >= spec.minHalfWidth) {
          win.halfWidth = val;
          this.activeWindowId = win.id;
          this.recomputeAndRender();
        }
      });
      card.querySelector('.win-method').addEventListener('change', (e) => {
        win.method = e.target.value;
        this.recomputeAndRender();
      });
      card.querySelector('.win-del').addEventListener('click', () => {
        this.windows = this.windows.filter(w => w.id !== win.id);
        if (this.activeWindowId === win.id) this.activeWindowId = this.windows[0]?.id || null;
        this.recomputeAndRender();
      });
      card.querySelector('.win-send').addEventListener('click', () => this.sendToSingleChannel(win.id));

      container.appendChild(card);
    });
  }

  async copyFitData(winId) {
    const item = this.extractedList?.find(e => e.win.id === winId);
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
      this.showToast(`已复制 ${win.name} 拟合数据 (可直接粘贴到 Origin/Excel)`);
    } catch (_) {
      this.showToast('剪贴板写入受限，请使用导出 CSV');
    }
  }

  sendToSingleChannel(winId, targetView = 'polar') {
    const item = this.extractedList?.find(e => e.win.id === winId);
    if (!item || !this.rawMatrix || this.rawMatrix.isSingleSpectrum) {
      this.showToast('需要多角度光谱矩阵和可提取的峰位窗口。', true);
      return;
    }
    const { fileName: matrixName, sourceFiles, isDemo, sourceKind, mergeMethod, interpolatedFiles } = this.rawMatrix;
    const fileName = this.workbook?.fileName || matrixName;
    const { startAngle, stepAngle, opticalFactor, angleOffset, rotationDir, polarConfig } = this.getPolarConfig();
    const { xLow, xHigh, pointCount } = item.result.window;
    const { name, center, method } = item.win;
    const { unit } = this.getAxisSpec();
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
          sheetName: this.workbook?.sheetName ?? null,
          mergeMethod: mergeMethod || null,
          interpolatedFiles: interpolatedFiles || [],
          peak: { name, center, xLow, xHigh, unit, method, pointCount },
          angle: { startAngle, stepAngle, opticalFactor, angleOffset, rotationDir, polarConfig },
          spectralAxis: {
            importedMode: this.nativeSpectralMode,
            analysisMode: this.spectralMode,
            offset: Number(document.getElementById('ramanInputShiftOffset')?.value) || 0
          },
          despike: {
            enabled: Boolean(document.getElementById('ramanChkDespike')?.checked),
            rayleighExclusion: this.getRayleighConfig(),
            ...this.lastDespikeInfo
          }
        }
      }
    });
  }

  renderSpectrumChart() {
    if (!this.matrix || !this.summary || !this.spectrumChart) return;
    const { foreground: textColor, grid: gridColor, accent, axis, tooltipSurface } = this.getChartPalette();
    const displayMode = document.getElementById('ramanSelectSpectrumDisplay').value;
    const { shiftAxis, spectra } = this.matrix;
    const { mean, min, max, activeIndices } = this.summary;

    const series = [];
    const markAreaData = this.windows
      .filter(w => w.enabled)
      .map(w => ([
        {
          name: w.name,
          xAxis: w.center - w.halfWidth,
          itemStyle: {
            color: w.color,
            opacity: w.id === this.activeWindowId ? 0.28 : 0.12,
            borderColor: w.color,
            borderWidth: w.id === this.activeWindowId ? 1.5 : 0
          },
          label: { show: true, position: 'insideTop', formatter: w.name, color: w.color, fontSize: 11, fontWeight: 'bold' }
        },
        { xAxis: w.center + w.halfWidth }
      ]));

    if (displayMode === 'single') {
      const idx = Math.min(spectra.length - 1, Math.max(0, Number(document.getElementById('ramanRangeSingleSpec').value) || 0));
      series.push({
        name: `光谱 #${idx + 1}`,
        type: 'line',
        showSymbol: false,
        data: activeIndices.map(i => [shiftAxis[i], spectra[idx][i]]),
        lineStyle: { width: 1.6, color: accent },
        markArea: { silent: true, data: markAreaData }
      });
    } else if (displayMode === 'modulation') {
      const mod = this.summary.modulation || mean;
      series.push({
        name: '偏振调制幅度 (Max - Min)',
        type: 'line',
        showSymbol: false,
        data: activeIndices.map(i => [shiftAxis[i], mod[i]]),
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
          data: activeIndices.map(i => [shiftAxis[i], max[i]]),
          lineStyle: { width: 1, type: 'dashed', color: '#94a3b8' }
        });
        series.push({
          name: '最小包络',
          type: 'line',
          showSymbol: false,
          data: activeIndices.map(i => [shiftAxis[i], min[i]]),
          lineStyle: { width: 1, type: 'dashed', color: '#cbd5e1' }
        });
      }
      series.push({
        name: '平均光谱',
        type: 'line',
        showSymbol: false,
        data: activeIndices.map(i => [shiftAxis[i], mean[i]]),
        lineStyle: { width: 1.8, color: accent },
        markArea: { silent: true, data: markAreaData }
      });
    }

    const spec = this.getAxisSpec();
    this.spectrumChart.setOption({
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
            const val = Number(p.value?.[1]);
            lines.push(`${p.marker}${p.seriesName}: <strong>${Number.isFinite(val) ? val.toFixed(2) : ''}</strong>`);
          }
          return lines.join('<br>');
        }
      },
      brush: {
        toolbox: ['clear'],
        xAxisIndex: 0,
        brushStyle: { borderWidth: 1, color: 'rgba(37,99,235,0.18)', borderColor: '#2563eb' }
      },
      grid: { left: 56, right: 22, top: 26, bottom: 74 },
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
        axisLabel: { color: textColor, fontSize: 10 },
        splitLine: { lineStyle: { color: gridColor } }
      },
      dataZoom: [
        { type: 'inside', xAxisIndex: 0, zoomOnMouseWheel: true, moveOnMouseMove: false, moveOnMouseWheel: false },
        {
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
          textStyle: { color: textColor, fontSize: 10, fontWeight: 600 }
        }
      ],
      series
    }, { replaceMerge: ['series'] });

    const activeIdx = this.summary?.activeIndices || [];
    const xMin = activeIdx.length ? this.matrix.shiftAxis[activeIdx[0]] : this.matrix.shiftMin;
    const xMax = activeIdx.length ? this.matrix.shiftAxis[activeIdx[activeIdx.length - 1]] : this.matrix.shiftMax;
    this.spectrumZoomRange = { min: Math.min(xMin, xMax), max: Math.max(xMin, xMax) };
    this.updateSpectrumZoomLabels();
  }

  disposePreviewCharts() {
    for (const c of this.previewCharts) {
      try { c.dispose(); } catch (_) {}
    }
    this.previewCharts = [];
    this.previewChartOptions.clear();
  }

  initPreviewChart(container, buildOption) {
    const chart = echarts.init(container);
    chart.setOption(buildOption());
    this.previewChartOptions.set(chart, buildOption);
    this.previewCharts.push(chart);
    return chart;
  }

  renderPreviewCharts() {
    this.disposePreviewCharts();
    this.previewResizeObserver?.disconnect();
    const container = document.getElementById('ramanPreviewContainer');
    if (!this.matrix || !this.extractedList) return;

    const enabled = this.extractedList.filter(item => item.win.enabled);
    if (enabled.length === 0) {
      container.className = 'raman-preview-grid single-overlay';
      container.innerHTML = '<div class="empty-workspace-state" style="position:static;transform:none;padding:2rem 1rem;"><strong>请至少启用一个峰位窗口</strong></div>';
      return;
    }

    if (this.matrix.isSingleSpectrum) {
      container.className = 'raman-preview-grid single-overlay';
      container.innerHTML = `<div class="empty-workspace-state" style="position:static;transform:none;padding:2rem 1rem;"><strong>当前为单条光谱（无偏振角度序列）</strong><span>${enabled.map(e => `${e.win.name}: ${e.result.rawSeries[0].y.toFixed(1)}`).join(' ｜ ')}</span></div>`;
      return;
    }

    const cycleMode = document.getElementById('ramanSelectCycleMode').value;
    const showFit = document.getElementById('ramanChkShowFit').checked;
    const showThetaMax = document.getElementById('ramanChkShowThetaMax').checked;
    const polarCfg = this.getPolarConfig();

    container.innerHTML = '';
    const pendingInits = [];

    if (this.viewMode === 'overlay') {
      container.className = 'raman-preview-grid single-overlay';
      this.renderOverlayCard(container, enabled, this.plotType, cycleMode, showFit, showThetaMax, polarCfg, pendingInits);
    } else {
      container.className = 'raman-preview-grid';
      for (const item of enabled) {
        this.renderSingleWindowCard(container, item, this.plotType, cycleMode, showFit, showThetaMax, polarCfg, pendingInits);
      }
    }

    // Initialize all ECharts instances ONLY AFTER all grid cards are mounted in DOM
    for (const initFn of pendingInits) {
      initFn();
    }

    // Ensure responsive centering on any container resize
    if (typeof ResizeObserver !== 'undefined') {
      this.previewResizeObserver = new ResizeObserver(() => this.resizeCharts());
      this.previewResizeObserver.observe(container);
    }
    requestAnimationFrame(() => this.resizeCharts());
  }

  renderSingleWindowCard(container, item, plotType, cycleMode, showFit, showThetaMax, polarCfg, pendingInits) {
    const { win, result } = item;
    const s = result.stats;
    const card = document.createElement('div');
    card.className = `raman-win-card${win.id === this.activeWindowId ? ' active-card' : ''}`;

    const thetaMaxStr = s.thetaMax !== null ? `${s.thetaMax.toFixed(1)}°` : '--';
    const measThetaMaxStr = s.measuredThetaMax !== null && s.measuredThetaMax !== undefined ? `${s.measuredThetaMax.toFixed(1)}°` : '--';
    const thetaMinStr = s.thetaMin !== null ? `${s.thetaMin.toFixed(1)}°` : '--';
    const r2Str = s.rSquaredPercent !== null ? `${s.rSquaredPercent.toFixed(2)}%` : '--';
    const erStr = this.formatEr(s);
    const dolpStr = s.dolpPercent !== null ? `${s.dolpPercent.toFixed(1)}%` : '--';

    const spec = this.getAxisSpec();
    const companion = RamanEngine.formatCompanionUnit(win.center, spec.id);
    const rangeTag = `[${this.formatAxisNum(result.window.xLow)}~${this.formatAxisNum(result.window.xHigh)} ${spec.unit}${companion ? ` · ${companion}` : ''}]`;

    card.innerHTML = `
      <div class="raman-win-card-head">
        <div class="raman-win-title">
          <span class="raman-color-dot" style="background:${win.color};"></span>
          <span>${this.escapeHtml(win.name)}</span>
          <span style="font-size:0.68rem;font-weight:400;color:var(--text-muted);">${rangeTag}</span>
        </div>
        <div class="raman-card-actions">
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
      <div class="raman-chart-box${plotType === 'both' ? ' raman-chart-dual' : ''}"></div>
    `;
    container.appendChild(card);

    card.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      if (this.activeWindowId !== win.id) {
        this.activeWindowId = win.id;
        this.updateQuickBar();
        this.updateSharedKpiRibbon();
        this.renderWindowList();
        this.renderSpectrumChart();
        container.querySelectorAll('.raman-win-card').forEach(c => c.classList.remove('active-card'));
        card.classList.add('active-card');
      }
    });

    card.querySelector('.btn-card-copy').addEventListener('click', () => this.copyFitData(win.id));
    card.querySelector('.btn-card-overlay').addEventListener('click', () => this.sendToSingleChannel(win.id, 'overlay'));
    card.querySelector('.btn-card-send').addEventListener('click', () => this.sendToSingleChannel(win.id));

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
      const spec = this.getAxisSpec();
      a.download = `${spec.kind}_${this.formatAxisNum(win.center)}${spec.unit.replace(/[^a-z0-9]/gi, '')}_${plotType}.png`;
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
            itemStyle: {
              color: surface,
              borderColor: cColor,
              borderWidth: 1.8
            },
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
          itemStyle: {
            color: surface,
            borderColor: win.color,
            borderWidth: 2
          },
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
          data: result.fit.curve.map(p => [p.y, p.angle]),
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

      // Overlay secondary / cross-polarized reference configuration (⊥ / ||)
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
            data: refResult.fit.curve.map(p => [p.y, p.angle]),
            z: 2
          });
        }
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
            return `${this.escapeHtml(p.seriesName)}<br>角度: ${Number(p.value[1]).toFixed(1)}°<br>强度: ${Number(p.value[0]).toFixed(3)}`;
          }
          return this.escapeHtml(p.seriesName);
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

  renderSummaryTable() {
    const section = document.getElementById('ramanSummarySection');
    const tbody = document.getElementById('ramanSummaryBody');
    if (!this.matrix || this.matrix.isSingleSpectrum || !this.extractedList) {
      section.style.display = 'none';
      return;
    }
    const enabled = this.extractedList.filter(e => e.win.enabled);
    if (enabled.length === 0) {
      section.style.display = 'none';
      return;
    }

    const spec = this.getAxisSpec();
    section.style.display = 'block';
    tbody.innerHTML = '';
    for (const { win, result, depolRatio } of enabled) {
      const s = result.stats;
      const tr = document.createElement('tr');
      const cohVal = s.cycleCoherence;
      const cohStr = cohVal !== null && cohVal !== undefined ? cohVal.toFixed(3) : '--';
      const cohColor = cohVal === null || cohVal === undefined ? 'inherit' : (cohVal >= 0.95 ? '#059669' : (cohVal >= 0.85 ? '#d97706' : '#dc2626'));
      const decayStr = s.decayRatioPercent !== null && s.decayRatioPercent !== undefined ? `${s.decayRatioPercent.toFixed(1)}%` : '--';
      const depolStr = depolRatio !== null && depolRatio !== undefined ? depolRatio.toFixed(3) : '--';
      const comp = RamanEngine.formatCompanionUnit(win.center, spec.id);
      tr.innerHTML = `
        <td><span class="raman-color-dot" style="background:${win.color};margin-right:5px;"></span><strong>${this.escapeHtml(win.name)}</strong>${comp ? ` <span style="font-size:0.66rem;color:var(--text-muted);">(${comp})</span>` : ''}</td>
        <td>[${this.formatAxisNum(result.window.xLow)}, ${this.formatAxisNum(result.window.xHigh)}]</td>
        <td style="font-weight:700;color:${win.color};">${s.thetaMax !== null ? `${s.thetaMax.toFixed(1)}°` : '--'}</td>
        <td>${s.thetaMin !== null ? `${s.thetaMin.toFixed(1)}°` : '--'}</td>
        <td>${this.formatEr(s)}</td>
        <td>${s.dolpPercent !== null ? `${s.dolpPercent.toFixed(1)}%` : '--'}</td>
        <td>${s.rSquaredPercent !== null ? `${s.rSquaredPercent.toFixed(2)}%` : '--'}</td>
        <td style="font-weight:700;color:${cohColor};">${cohStr}</td>
        <td>${decayStr}</td>
        <td style="font-weight:600;color:#ea580c;">${depolStr}</td>
        <td>${s.rmse !== null ? s.rmse.toFixed(2) : '--'}</td>
        <td>${this.escapeHtml(s.symmetryLabel)}</td>
        <td>
          <div style="display:flex;gap:0.25rem;">
            <button class="btn btn-secondary btn-xs tbl-copy" type="button">复制</button>
            <button class="btn btn-secondary btn-xs tbl-overlay" type="button" title="直接送入样品显微照片叠加视图">叠图</button>
            <button class="btn btn-secondary btn-xs tbl-send" type="button">单通道</button>
          </div>
        </td>
      `;
      tr.querySelector('.tbl-copy').addEventListener('click', () => this.copyFitData(win.id));
      tr.querySelector('.tbl-overlay').addEventListener('click', () => this.sendToSingleChannel(win.id, 'overlay'));
      tr.querySelector('.tbl-send').addEventListener('click', () => this.sendToSingleChannel(win.id));
      tbody.appendChild(tr);
    }
  }

  jumpToAngleSpectrum(val, result, isIndex = false) {
    if (!this.matrix || !result?.rawSeries?.length || !Number.isFinite(val)) return;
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
    if (lbl && chosen) lbl.textContent = `#${chosen.index} (${chosen.opticalAngle.toFixed(0)}°)`;
    this.renderSpectrumChart();
    if (chosen) this.showToast(`已切换至 #${chosen.index} (${chosen.opticalAngle.toFixed(0)}°) 单角度光谱，可检查异常点`);
  }

  async exportMontagePng() {
    if (!this.previewCharts || this.previewCharts.length === 0) return;
    const enabled = (this.extractedList || []).filter(e => e.win.enabled);
    const { foreground, grid, surface } = this.getChartPalette();
    const urls = this.previewCharts.map(c => c.getDataURL({ type: 'png', pixelRatio: 3, backgroundColor: surface }));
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

      const meta = this.viewMode === 'grid' && enabled[idx]
        ? `${enabled[idx].win.name}  |  θmax: ${enabled[idx].result.stats.thetaMax !== null ? enabled[idx].result.stats.thetaMax.toFixed(1) + '°' : '--'}  |  R²: ${enabled[idx].result.stats.rSquaredPercent !== null ? enabled[idx].result.stats.rSquaredPercent.toFixed(1) + '%' : '--'}`
        : `${this.matrix?.fileName || 'Raman Polarized Preview'} (#${idx + 1})`;

      ctx.fillStyle = foreground;
      ctx.font = 'bold 26px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillText(meta, x + 20, y + 42);
      ctx.drawImage(img, x + (cellW - img.width) / 2, y + headerH);
    });

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${this.getAxisSpec().kind}_multipeak_montage_${Date.now()}.png`;
    a.click();
    this.showToast(`已导出 ${imgs.length} 联高清拼图 PNG`);
  }

  exportMultiExcel() {
    if (!this.matrix || !this.extractedList || this.extractedList.length === 0) return;
    if (typeof XlsxExporter === 'undefined' || !XlsxExporter.exportRamanMultiPeak) {
      alert('Excel 导出模块未加载');
      return;
    }
    const ok = XlsxExporter.exportRamanMultiPeak({
      matrix: this.matrix,
      refMatrix: this.refMatrix,
      extractedList: this.extractedList,
      polarCfg: this.getPolarConfig(),
      rayleighCfg: this.getRayleighConfig(),
      stokesOnly: this.getAxisSpec().kind === 'raman' && Boolean(document.getElementById('ramanChkStokesOnly')?.checked),
      despikeEnabled: Boolean(document.getElementById('ramanChkDespike')?.checked),
      despikeInfo: this.lastDespikeInfo,
      shiftOffset: Number(document.getElementById('ramanInputShiftOffset')?.value) || 0,
      siCalibInfo: this.calibration?.getSiCalibSummary?.() || this.lastSiCalibInfo || {
        tempPreset: document.getElementById('ramanSelectSiTemp')?.value || '1.65',
        targetSi: Number(document.getElementById('ramanInputSiTarget')?.value) || 524.84
      },
      baselineInfo: this.lastBaselineInfo,
      spectralMode: this.spectralMode
    });
    if (ok) {
      this.showToast('已导出多峰偏振分析 Excel (.xlsx)');
    } else {
      alert('请至少启用一个峰位窗口后再导出 Excel');
    }
  }

  exportProcessedMatrixXlsx() {
    if (!this.matrix) return;
    if (typeof XlsxExporter === 'undefined' || !XlsxExporter.exportProcessedSpectrumMatrix) {
      alert('Excel 导出模块未加载');
      return;
    }
    const ok = XlsxExporter.exportProcessedSpectrumMatrix({
      matrix: this.matrix,
      polarCfg: this.getPolarConfig(),
      rayleighCfg: this.getRayleighConfig(),
      stokesOnly: this.getAxisSpec().kind === 'raman' && Boolean(document.getElementById('ramanChkStokesOnly')?.checked),
      despikeEnabled: Boolean(document.getElementById('ramanChkDespike')?.checked),
      despikeInfo: this.lastDespikeInfo,
      shiftOffset: Number(document.getElementById('ramanInputShiftOffset')?.value) || 0,
      siCalibInfo: this.calibration?.getSiCalibSummary?.() || this.lastSiCalibInfo || {
        tempPreset: document.getElementById('ramanSelectSiTemp')?.value || '1.65',
        targetSi: Number(document.getElementById('ramanInputSiTarget')?.value) || 524.84
      },
      baselineInfo: this.lastBaselineInfo,
      spectralMode: this.spectralMode
    });
    if (ok) {
      this.showToast('已导出处理后完整光谱矩阵 Excel (.xlsx)');
    }
  }

  exportProcessedMatrixCsv() {
    if (!this.matrix) return;
    const spec = this.getAxisSpec();
    const polarCfg = this.getPolarConfig();
    const rotDir = polarCfg.rotationDir === -1 ? -1 : 1;
    const axisLabel = this.spectralMode === 'pl_nm' ? 'Wavelength_nm' : (this.spectralMode === 'pl_ev' ? 'Photon_Energy_eV' : 'Raman_Shift_cm-1');
    const headers = [axisLabel];
    for (let s = 0; s < this.matrix.spectra.length; s++) {
      const optDeg = rotDir * (polarCfg.startAngle + s * polarCfg.stepAngle) * polarCfg.opticalFactor + (polarCfg.angleOffset || 0);
      headers.push(`Spec_${s + 1}_${Number(optDeg.toFixed(1))}deg`);
    }
    const lines = [headers.join(',')];
    const prec = this.spectralMode === 'pl_ev' ? 4 : 2;
    for (let i = 0; i < this.matrix.shiftAxis.length; i++) {
      const row = [this.matrix.shiftAxis[i].toFixed(prec)];
      for (let s = 0; s < this.matrix.spectra.length; s++) {
        row.push(this.matrix.spectra[s][i].toFixed(4));
      }
      lines.push(row.join(','));
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${spec.kind}_processed_matrix_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    this.showToast('已导出处理后完整光谱矩阵 CSV');
  }

  exportMultiCsv() {
    if (!this.extractedList || this.extractedList.length === 0) return;
    const enabled = this.extractedList.filter(e => e.win.enabled);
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
    a.download = `${this.getAxisSpec().kind}_multipeak_polar_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.ramanStudio = new RamanStudioApp();
});
