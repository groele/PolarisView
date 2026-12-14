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
    this.emptyPreview = [...document.getElementById('ramanPreviewContainer').childNodes];
    this.previewCharts = [];
    this.previewChartOptions = new Map();
    this.previewResizeObserver = null;
    this.spectrumZoomRange = null;
    this.currentZoomBounds = null;
    this.preferenceRevision = 0;
    this.calibration = typeof RamanCalibrationController === 'function' ? new RamanCalibrationController(this) : null;
    this.io = typeof RamanIoController === 'function' ? new RamanIoController(this) : null;
    this.winMgr = typeof RamanWindowManager === 'function' ? new RamanWindowManager(this) : null;
    this.charts = typeof RamanChartRenderer === 'function' ? new RamanChartRenderer(this) : null;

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
      document.getElementById('ramanAutoPlShift').checked = saved.autoPlShift === true;
      if (Number.isFinite(saved.plExcitationNm) && saved.plExcitationNm > 0) {
        document.getElementById('ramanPlExcitationNm').value = String(saved.plExcitationNm);
      }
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
      if (saved.autoSiCalib !== undefined) {
        const autoEl = document.getElementById('ramanChkAutoSiCalib');
        if (autoEl) autoEl.checked = Boolean(saved.autoSiCalib);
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
      if (saved.showBaselineCompare !== undefined) {
        const el = document.getElementById('ramanChkBaselineCompare');
        if (el) el.checked = Boolean(saved.showBaselineCompare);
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
        autoPlShift: document.getElementById('ramanAutoPlShift').checked,
        plExcitationNm: document.getElementById('ramanPlExcitationNm').valueAsNumber || null,
        viewMode: this.viewMode,
        plotType: this.plotType,
        opticalFactor: polarCfg.opticalFactor,
        polarConfig: polarCfg.polarConfig,
        stepAngle: polarCfg.stepAngle,
        rotationDir: polarCfg.rotationDir,
        angleOffset: polarCfg.angleOffset,
        shiftOffset: Number(document.getElementById('ramanInputShiftOffset')?.value) || 0,
        autoSiCalib: Boolean(document.getElementById('ramanChkAutoSiCalib')?.checked),
        siTempPreset: document.getElementById('ramanSelectSiTemp')?.value || '1.65',
        siTarget: Number(document.getElementById('ramanInputSiTarget')?.value) || 524.84,
        showBaselineCompare: Boolean(document.getElementById('ramanChkBaselineCompare')?.checked)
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
    const autoSiWrap = document.getElementById('ramanAutoSiWrap');
    if (autoSiWrap) autoSiWrap.style.display = spec.supportsSiCalib ? 'flex' : 'none';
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
    const prevSpec = RamanEngine.getSpectralMode(prevModeId);
    const reinterpreting = this.rawMatrix && prevSpec.kind !== nextSpec.kind;
    if (reinterpreting && this.nativeSpectralMode === RamanEngine.PL_RELATIVE_MODE) {
      this.applySpectralModeUI();
      this.showToast('这份 PL 数据已按激发波长换算，可切换 nm 或 eV。', true);
      return;
    }
    if (reinterpreting) {
      if (nextSpec.kind === 'pl' && this.rawMatrix.shiftMin <= 0) {
        this.applySpectralModeUI();
        this.showToast('原始横轴含非正值，无法指定为 PL 波长或能量。', true);
        return;
      }
      if (!window.confirm('将按 ' + nextSpec.unit + ' 重新解释原始横轴，并清除旧单位下的窗口、屏蔽区间、偏移和对照谱。确认原始单位正确后继续。')) {
        this.applySpectralModeUI();
        return;
      }
      this.nativeSpectralMode = nextSpec.id;
      this.rawMatrix.nativeSpectralMode = nextSpec.id;
      this.rawMatrix.axisUnitOverride = { from: prevSpec.id, to: nextSpec.id, at: new Date().toISOString() };
      this.windows = [];
      this.activeWindowId = null;
      this.clearReference();
      document.getElementById('ramanInputRayleighMin').value = '-50';
      document.getElementById('ramanInputRayleighMax').value = '50';
    }
    this.spectralMode = nextSpec.id;

    if (resetFilterDefaults) {
      const chkStokes = document.getElementById('ramanChkStokesOnly');
      const chkRay = document.getElementById('ramanChkRayleigh');
      if (chkStokes) chkStokes.checked = nextSpec.defaultStokesOnly;
      if (chkRay) chkRay.checked = nextSpec.defaultRayleigh;
    }

    let maskWarning = false;
    const isPlConversion = prevSpec.kind === 'pl' && nextSpec.kind === 'pl' && prevModeId !== nextSpec.id;
    if (convertWindows && isPlConversion) {
      const HC = RamanEngine.HC_EV_NM;
      const offset = this.lastShiftOffset || 0;
      for (const w of this.windows) {
        const lo = w.center - w.halfWidth - offset;
        const hi = w.center + w.halfWidth - offset;
        if (lo <= 0 || hi <= lo) {
          w.enabled = false;
          continue;
        }
        const convertedLo = HC / hi;
        const convertedHi = HC / lo;
        w.center = (convertedLo + convertedHi) / 2;
        w.halfWidth = (convertedHi - convertedLo) / 2;
        this.syncAutoWindowName(w);
      }
      const maskToggle = document.getElementById('ramanChkRayleigh');
      if (maskToggle?.checked) {
        const minInput = document.getElementById('ramanInputRayleighMin');
        const maxInput = document.getElementById('ramanInputRayleighMax');
        const lo = Number(minInput.value) - offset;
        const hi = Number(maxInput.value) - offset;
        if (lo > 0 && hi > lo) {
          minInput.value = String(HC / hi);
          maxInput.value = String(HC / lo);
        } else {
          maskToggle.checked = false;
          maskWarning = true;
        }
      }
    }
    if (isPlConversion || reinterpreting) {
      document.getElementById('ramanInputShiftOffset').value = '0';
      document.getElementById('ramanInputCropMin').value = '';
      document.getElementById('ramanInputCropMax').value = '';
      this.lastShiftOffset = 0;
      this.lastSiCalibInfo = null;
      this.calibration.lastSiCalibInfo = null;
      document.getElementById('ramanSiCalibStatus').textContent = '';
      this.currentZoomBounds = null;
      this.spectrumZoomRange = null;
    }

    this.applySpectralModeUI();
    this.updateParamSummaryBadge();
    this.savePreferences();
    if (this.rawMatrix) {
      this.recomputeAndRender();
    }
    if (maskWarning) {
      this.showToast('原屏蔽区间无法换算，已关闭屏蔽，请以新单位重新设置。', true);
    } else if (!silent && prevModeId !== nextSpec.id) {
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
    // Keep the same actions available across all three Raman tabs.
    pane.prepend(document.getElementById('ramanRecipes'));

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
      onThemeChange: () => this.updateChartTheme(),
      prepareTransfer: payload => this.prepareMatrixTransfer(payload)
    });
  }

  prepareMatrixTransfer(payload) {
    if (payload?.type !== 'filteredMatrix') throw new Error('交接需要有效的光谱矩阵。');
    if (this.io?.loading) throw new Error('Raman / PL 正在载入数据，请稍后再发送。');
    const previous = this.primaryImportId, reference = this.referenceImportId, previousMatrix = this.matrix;
    const label = payload.fileName || '已处理矩阵';
    const matrix = payload.columns ? XlsxReader.fromProcessedColumns(payload.columns, label)
      : XlsxReader.buildSpectralMatrix(payload.rows, label);
    const mode = payload.targetSpectralMode;
    if (!['raman_cm', 'pl_nm', 'pl_ev'].includes(mode)) throw new Error('请先将输出横轴设为 Raman 位移、光子能量或波长。');
    if (mode !== 'raman_cm') RamanEngine.convertSpectralAxis({ ...matrix, spectra: [] }, mode, mode === 'pl_ev' ? 'pl_nm' : 'pl_ev');
    matrix.nativeSpectralMode = mode;
    matrix.isDemo = payload.dataKind === 'simulation';
    matrix.sourceKind = 'matrix_filter';
    matrix.provenance = {
      sourceFileName: payload.sourceFileName || label,
      sources: payload.source?.sources || [],
      matrixFilter: payload.processing || null,
      matrixFilterSummary: payload.summary || ''
    };
    const hasExisting = Boolean(this.matrix);
    return {
      confirm: hasExisting,
      title: '接收来自数据处理的处理矩阵',
      summary: [
        `来源：${label}`,
        `维度：${matrix.rowCount} 点 × ${matrix.spectrumCount} 条光谱`,
        payload.summary || '',
        '确认后将替换当前 Raman / PL 矩阵并自动重新寻峰与极化拟合。'
      ].filter(Boolean).join('\n'),
      commit: () => {
        if (previous !== this.primaryImportId || reference !== this.referenceImportId ||
            this.io?.loading || previousMatrix !== this.matrix || payload.isCurrent?.() === false)
          throw new Error('来源或目标数据已变化，请重新发送光谱矩阵。');
        this.applyMatrix(matrix, null, { displayMode: mode, processed: true });
      },
      message: `已接收处理后的矩阵：${matrix.rowCount} × ${matrix.spectrumCount}`
    };
  }

  // Session-only identity. Never match samples by filename or overlapping X values.
  get cropLinkKey() {
    return this.rawMatrix && JSON.stringify([this.primaryImportId, this.spectralMode, this.lastShiftOffset]);
  }

  get linkedCropRange() {
    const bounds = this.currentZoomBounds;
    return bounds?.isCropped ? [bounds.start, bounds.end] : null;
  }

  getCropRange() {
    const spec = this.getAxisSpec();
    if (this.currentZoomBounds?.isCropped) {
      return {
        start: Number(this.formatAxisNum(this.currentZoomBounds.start)),
        end: Number(this.formatAxisNum(this.currentZoomBounds.end)),
        unit: spec.unit
      };
    }
    const minV = document.getElementById('ramanInputCropMin')?.valueAsNumber;
    const maxV = document.getElementById('ramanInputCropMax')?.valueAsNumber;
    if (this.matrix && Number.isFinite(minV) && Number.isFinite(maxV) && maxV > minV &&
        (minV > this.matrix.shiftMin + 1e-6 || maxV < this.matrix.shiftMax - 1e-6)) {
      return {
        start: Number(this.formatAxisNum(minV)),
        end: Number(this.formatAxisNum(maxV)),
        unit: spec.unit
      };
    }
    return null;
  }

  formatSingleSpecLabel(idx, polarCfg = this.getPolarConfig()) {
    const safeIdx = Math.max(0, Number(idx) || 0);
    const ang = polarCfg.rotationDir * (polarCfg.startAngle + safeIdx * polarCfg.stepAngle) * polarCfg.opticalFactor + polarCfg.angleOffset;
    const rounded = Number(ang.toFixed(2));
    const angStr = Number.isInteger(rounded) ? rounded.toFixed(0) : String(rounded);
    return `#${safeIdx + 1} (${angStr}°)`;
  }

  syncSingleSpecLabel() {
    const lbl = document.getElementById('ramanLblSingleAngle');
    const rangeEl = document.getElementById('ramanRangeSingleSpec');
    if (lbl && rangeEl) lbl.textContent = this.formatSingleSpecLabel(rangeEl.value);
  }

  buildFilterTransferPayload() {
    if (!this.matrix) return null;
    if (this.io?.loading) throw new Error('Raman / PL 正在载入数据，请稍后再发送。');
    this.validateProjectDraft?.();
    const signature = this.getPreprocessSignature(this.getRayleighConfig());
    if (signature !== this._lastPreprocessSig) throw new Error('光谱预处理尚未完成，请先确认参数。');
    const matrix = this.matrix, polarCfg = this.getPolarConfig(), link = this.cropLinkKey;
    const angles = JSON.stringify(polarCfg);
    for (const key of ['StartAngle','StepAngle','AngleOffset','ShiftOffset']) {
      const value = document.getElementById('ramanInput' + key).valueAsNumber;
      if (!Number.isFinite(value) || (key === 'StepAngle' && value <= 0))
        throw new Error('采集角度、步进或光谱校准值无效，请先检查参数。');
    }
    const groupSheets = XlsxExporter.buildSpectralTables({matrix, polarCfg, spectralMode:this.spectralMode});
    const ordered = [
      ...groupSheets.filter(sh => /^Group_\d+$/i.test(sh.name)),
      ...groupSheets.filter(sh => /^Groups_Mean_Matrix$/i.test(sh.name)),
      ...groupSheets.filter(sh => /^Processed_Spectrum_Matrix$/i.test(sh.name))
    ];
    const sheetsMap = {};
    const sheetNames = [];
    for (const sh of ordered) {
      sheetNames.push(sh.name);
      sheetsMap[sh.name] = sh.rows;
    }
    const defaultSheet = sheetNames.find(n => /^Processed_Spectrum_Matrix$/i.test(n))
      || sheetNames.find(n => /^Group_1$/i.test(n))
      || sheetNames.find(n => /^Groups_Mean_Matrix$/i.test(n))
      || sheetNames[0];
    const groupTag = sheetNames.filter(n => /^(Group_\d+|Groups_Mean_Matrix)$/i.test(n)).join(' / ');
    const laserInput = Number(document.getElementById('ramanPlExcitationNm')?.value);
    return {
      type: 'spectralMatrix',
      cropLinkKey: link,
      isCurrent: () => !this.io?.loading && this.matrix === matrix && this.cropLinkKey === link &&
        this.getPreprocessSignature(this.getRayleighConfig()) === signature && JSON.stringify(this.getPolarConfig()) === angles,
      fileName: this.matrix.fileName || 'Raman_PL_Matrix',
      sourceFileName: ExportNames.matrixSource(this.rawMatrix),
      source: {
        ...this.rawMatrix.provenance,
        ramanProcessing: {
          nativeAxis:this.nativeSpectralMode, outputAxis:this.spectralMode, shiftOffset:this.lastShiftOffset,
          excitationNm:this.rawMatrix.plShiftConversion?.excitationNm ?? null, polarCfg,
          despike:document.getElementById('ramanChkDespike').checked, repairedPixels:this.lastDespikeInfo?.repairedPixels || 0,
          baseline:this.lastBaselineInfo, spectralMask:this.getRayleighConfig(), maskRemovedRows:0,
        },
      },
      dataKind: this.rawMatrix.isDemo ? 'simulation' : 'derived',
      headerRows: 2,
      rows: sheetsMap[defaultSheet],
      sheetNames,
      sheets: sheetsMap,
      defaultSheet,
      spectralMode: this.spectralMode,
      excitationNm: this.rawMatrix.plShiftConversion?.excitationNm || (Number.isFinite(laserInput) && laserInput > 0 ? laserInput : null),
      summary: `来自 Raman / PL (${this.spectralMode})${groupTag ? ' · 包含 ' + groupTag : ''}`
    };
  }

  sendCurrentMatrixToFilter() {
    let transferPayload;
    try { transferPayload = this.buildFilterTransferPayload(); }
    catch (err) { this.showToast(err.message, true); return; }
    if (!transferPayload) {
      this.showToast('请先在 Raman / PL 载入光谱矩阵。', true);
      return;
    }
    window.workspaceRouter?.transfer('matrix', transferPayload);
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
    return this.charts ? this.charts.snapToLocalPeak(clickedShift, searchRadius) : clickedShift;
  }

  hitTestWindowBand(px, py) {
    return this.charts ? this.charts.hitTestWindowBand(px, py) : null;
  }

  ensureSpectrumChart() {
    this.charts?.ensureSpectrumChart();
  }

  updateSpectrumZoomLabels() {
    this.charts?.updateSpectrumZoomLabels();
  }

  applyCropRangeToZoom(minVal, maxVal) {
    this.charts?.applyCropRangeToZoom(minVal, maxVal);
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
      e.stopPropagation();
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
    for (const id of ['ramanAutoPlShift', 'ramanPlExcitationNm']) {
      document.getElementById(id)?.addEventListener('change', () => this.savePreferences());
    }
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
        if (this.hwLocked) { this.showToast('半缝宽已锁定，请先解锁再调整'); return; }
        active.halfWidth = Math.max(spec.minHalfWidth, Number((active.halfWidth - spec.hwStep).toFixed(prec)));
        this.recomputeAndRender();
      } else if (e.key === ']') {
        e.preventDefault();
        if (this.hwLocked) { this.showToast('半缝宽已锁定，请先解锁再调整'); return; }
        active.halfWidth = Number((active.halfWidth + spec.hwStep).toFixed(prec));
        this.recomputeAndRender();
      }
    });

    document.getElementById('ramanSheetSelect').addEventListener('change', (e) => {
      if (!this.workbook || !e.target.value) return;
      const { book, fileName, sheetName, source } = this.workbook;
      try {
        this.applyWorkbook(book, fileName, e.target.value, source);
      } catch (err) {
        e.target.value = sheetName;
        this.showToast(`工作表读取失败：${err.message || err}`, true);
      }
    });

    const reRenderIds = [
      'ramanChkStokesOnly', 'ramanChkRayleigh', 'ramanInputRayleighMin', 'ramanInputRayleighMax',
      'ramanChkDespike', 'ramanInputShiftOffset',
      'ramanSelectBaseline', 'ramanInputBaselineCustom', 'ramanChkBaselineClamp', 'ramanChkBaselineCompare',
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
          if (delta !== 0) {
            this.lastSiCalibInfo = null;
            this.calibration.lastSiCalibInfo = null;
            const status = document.getElementById('ramanSiCalibStatus');
            if (status) status.textContent = '手动横轴偏移：' + nextOffset + ' ' + this.getAxisSpec().unit;
          }
          this.lastShiftOffset = nextOffset;
          if (Math.abs(delta) > 1e-6) {
            for (const w of this.windows) {
              w.center += delta;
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
    document.getElementById('ramanBtnSendToMatrix')?.addEventListener('click', () => this.sendCurrentMatrixToFilter());
    document.getElementById('ramanBtnExportMatrixXlsxPreproc')?.addEventListener('click', () => this.exportProcessedMatrixXlsx(true));
    document.getElementById('ramanBtnExportMatrixCsvPreproc')?.addEventListener('click', () => this.exportProcessedMatrixCsv(true));

    // 采集与预处理：裁剪显示范围与光谱底部缩放轴双向联动
    const syncCropInputs = () => {
      const minV = document.getElementById('ramanInputCropMin')?.valueAsNumber;
      const maxV = document.getElementById('ramanInputCropMax')?.valueAsNumber;
      if (Number.isFinite(minV) && Number.isFinite(maxV) && maxV > minV) {
        this.applyCropRangeToZoom(minV, maxV);
      }
    };
    document.getElementById('ramanInputCropMin')?.addEventListener('change', syncCropInputs);
    document.getElementById('ramanInputCropMax')?.addEventListener('change', syncCropInputs);
    document.getElementById('ramanBtnResetCrop')?.addEventListener('click', () => {
      if (!this.spectrumZoomRange) return;
      document.getElementById('ramanInputCropMin').value = this.spectrumZoomRange.min;
      document.getElementById('ramanInputCropMax').value = this.spectrumZoomRange.max;
      this.applyCropRangeToZoom(this.spectrumZoomRange.min, this.spectrumZoomRange.max);
      this.recipeChanged?.();
    });

    document.getElementById('ramanChkSymPeakLock')?.addEventListener('change', (e) => {
      if (!e.target.checked || !this.matrix) return;
      const target = this.getActiveWindow();
      if (!target || !this.charts) return;
      const locked = this.charts.findPeakInRange(target.center - target.halfWidth, target.center + target.halfWidth);
      if (locked !== null) {
        const spec = this.getAxisSpec();
        target.center = Number(locked.toFixed(spec.decimals + 1));
        this.syncAutoWindowName(target);
        this.recomputeAndRender();
        this.showToast(`已锁定中心最高点 ${this.formatAxisNum(target.center)} ± ${this.formatAxisNum(target.halfWidth, true)} ${spec.unit}`);
      }
    });

    const scheduleSpectrumRender = window.PerfUtils
      ? window.PerfUtils.rafThrottle(() => this.renderSpectrumChart())
      : () => this.renderSpectrumChart();
    const scheduleRecompute = window.PerfUtils
      ? window.PerfUtils.rafThrottle(() => this.recomputeAndRender())
      : () => this.recomputeAndRender();

    const scheduleSingleSync = window.PerfUtils
      ? window.PerfUtils.rafThrottle(() => { this.renderSpectrumChart(); this.renderPolarCharts(); })
      : () => { this.renderSpectrumChart(); this.renderPolarCharts(); };

    document.getElementById('ramanRangeSingleSpec').addEventListener('input', (e) => {
      document.getElementById('ramanLblSingleAngle').textContent = this.formatSingleSpecLabel(e.target.value);
      scheduleSingleSync();
    });

    const updateActive = (mutator, isCenterChange = false, deferRaf = false) => {
      const target = this.getActiveWindow();
      if (!target) return;
      mutator(target);
      if (isCenterChange) this.syncAutoWindowName(target);
      if (deferRaf) scheduleRecompute();
      else this.recomputeAndRender();
    };

    document.getElementById('ramanRangeQuickCenter').addEventListener('input', (e) => {
      updateActive(w => { w.center = Number(e.target.value); }, true, true);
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
      if (this.hwLocked) return;
      const spec = this.getAxisSpec();
      updateActive(w => { w.halfWidth = Math.max(spec.minHalfWidth, Number(e.target.value)); }, false, true);
    });
    document.getElementById('ramanBtnHwMinus').addEventListener('click', () => {
      if (this.hwLocked) return;
      const spec = this.getAxisSpec();
      updateActive(w => { w.halfWidth = Math.max(spec.minHalfWidth, Number((w.halfWidth - spec.hwStep).toFixed(spec.decimals + 1))); }, false);
    });
    document.getElementById('ramanBtnHwPlus').addEventListener('click', () => {
      if (this.hwLocked) return;
      const spec = this.getAxisSpec();
      updateActive(w => { w.halfWidth = Number((w.halfWidth + spec.hwStep).toFixed(spec.decimals + 1)); }, false);
    });
    const commitQuickCenter = () => {
      const inp = document.getElementById('ramanInputQuickCenter');
      if (!inp || !this.matrix) return;
      const val = Number(inp.value);
      if (!Number.isFinite(val)) {
        this.updateQuickBar();
        return;
      }
      const spec = this.getAxisSpec();
      const clamped = Math.max(this.matrix.shiftMin, Math.min(this.matrix.shiftMax, val));
      updateActive(w => { w.center = Number(clamped.toFixed(spec.decimals + 1)); }, true);
    };
    const commitQuickHw = () => {
      if (this.hwLocked) {
        this.updateQuickBar();
        return;
      }
      const inp = document.getElementById('ramanInputQuickHw');
      if (!inp || !this.matrix) return;
      const val = Number(inp.value);
      if (!Number.isFinite(val) || val <= 0) {
        this.updateQuickBar();
        return;
      }
      const spec = this.getAxisSpec();
      updateActive(w => { w.halfWidth = Number(Math.max(spec.minHalfWidth, val).toFixed(spec.decimals + 1)); }, false);
    };
    document.getElementById('ramanInputQuickCenter')?.addEventListener('change', commitQuickCenter);
    document.getElementById('ramanInputQuickCenter')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { commitQuickCenter(); e.target.blur(); }
    });
    document.getElementById('ramanInputQuickHw')?.addEventListener('change', commitQuickHw);
    document.getElementById('ramanInputQuickHw')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { commitQuickHw(); e.target.blur(); }
    });
    document.getElementById('ramanBtnLockHw')?.addEventListener('click', () => {
      this.hwLocked = !this.hwLocked;
      this.updateQuickBar();
      this.renderWindowList();
      const active = this.getActiveWindow();
      const spec = this.getAxisSpec();
      if (this.hwLocked && active) {
        this.showToast(`已锁定半缝宽 ±${this.formatAxisNum(active.halfWidth, true)} ${spec.unit}`);
      } else {
        this.showToast('已解锁半缝宽');
      }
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

    document.getElementById('ramanBtnResetZoom')?.addEventListener('click', () => this.charts?.resetSpectrumZoom());
    document.getElementById('ramanResetIntensityRange')?.addEventListener('click', () => this.charts?.resetSpectrumZoom(true));
    document.getElementById('ramanFitVisibleIntensity')?.addEventListener('click', () => this.charts?.fitVisibleIntensity());
    document.getElementById('ramanFocusWeakIntensity')?.addEventListener('click', () => this.charts?.fitVisibleIntensity(true));
    const intensityMin = document.getElementById('ramanIntensityMin');
    const intensityMax = document.getElementById('ramanIntensityMax');
    const applyIntensity = () => this.charts?.applyIntensityRange(intensityMin.valueAsNumber, intensityMax.valueAsNumber);
    document.getElementById('ramanApplyIntensityRange')?.addEventListener('click', applyIntensity);
    for (const input of [intensityMin, intensityMax]) {
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter') applyIntensity();
      });
    }

    document.getElementById('ramanBtnAddWindow').addEventListener('click', () => {
      if (!this.matrix) return;
      const spec = this.getAxisSpec();
      const c = this.suggestNextCenter();
      const active = this.getActiveWindow();
      const hw = (this.hwLocked && active) ? active.halfWidth : spec.defaultHalfWidth;
      this.addWindow(c, hw);
      this.recomputeAndRender();
      this.showToast(`已添加窗口 ${this.formatAxisNum(c)} ± ${this.formatAxisNum(hw, true)} ${spec.unit}`);
    });

    document.getElementById('ramanBtnAutoPeaks').addEventListener('click', () => {
      if (!this.matrix) return;
      this.autoPopulatePeaks(4);
      this.recomputeAndRender();
      this.showToast(`自动寻峰完成，已创建 ${this.windows.length} 个窗口`);
    });

    document.getElementById('ramanBtnSavePreset')?.addEventListener('click', () => this.saveWindowPreset());
    document.getElementById('ramanBtnLoadPreset')?.addEventListener('click', () => this.loadWindowPreset());

    document.getElementById('ramanBtnGenerateReport')?.addEventListener('click', () => this.generateReport());
    document.getElementById('ramanBtnExportCsv').addEventListener('click', () => this.exportMultiCsv());
    document.getElementById('ramanBtnExportMontage')?.addEventListener('click', () => this.exportMontagePng());
    document.getElementById('ramanBtnExportExcel')?.addEventListener('click', () => this.exportMultiExcel());
    document.getElementById('ramanBtnExportExcelSidebar')?.addEventListener('click', () => this.exportMultiExcel());
    document.getElementById('ramanBtnExportMatrixTop')?.addEventListener('click', () => document.getElementById('ramanBtnExportMatrixXlsx')?.click());

    const throttledResize = window.PerfUtils
      ? window.PerfUtils.rafThrottle(() => this.resizeCharts())
      : () => this.resizeCharts();
    window.addEventListener('resize', throttledResize);
  }

  getActiveWindow() { return this.winMgr?.getActiveWindow() || null; }
  loadFiles(fileList, isRef = false, opts = {}) { return this.io?.loadFiles(fileList, isRef, opts); }
  loadPastedText(text, sourceName = '粘贴文本数据', source = null) { return this.io?.loadPastedText(text, sourceName, source); }
  readWorkbookMatrix(book, fileName, selectedSheet) { return this.io?.readWorkbookMatrix(book, fileName, selectedSheet); }
  applyWorkbook(book, fileName, selectedSheet, source) { return this.io?.applyWorkbook(book, fileName, selectedSheet, source); }

  clearProjectData() {
    this.primaryImportId++;
    this.clearReference();
    this.rawMatrix = this.matrix = this.workbook = this.summary = null;
    this._lastRawMatrixRef = this._lastRefRawMatrixRef = this._lastPreprocessSig = null;
    this.preBaselineMatrix = this.preBaselineSummary = null;
    this.lastShiftOffset = 0;
    this.previewResizeObserver?.disconnect();
    this.currentZoomBounds = this.spectrumZoomRange = this.activeWindowId = null;
    this.windows = [];
    this.extractedList = [];
    this.lastSiCalibInfo = null;
    if (this.calibration) this.calibration.lastSiCalibInfo = null;
    this.disposePreviewCharts();
    this.spectrumChart?.clear();
    if (this.charts) this.charts.intensitySource = null;
    const el = id => document.getElementById('raman' + id);
    el('SheetSelect').replaceChildren();
    el('SheetField').style.display = 'none';
    el('InputCropMin').value = el('InputCropMax').value = '';
    el('CropBadge').textContent = '全范围';
    el('DatasetStatus').textContent = '未加载光谱矩阵';
    el('SpectrumHint').textContent = '请导入、粘贴或载入演示光谱';
    el('SiCalibStatus').textContent = '';
    el('PreviewContainer').replaceChildren(...this.emptyPreview);
    el('IntensityControls').hidden = true;
    el('InputShiftOffset').value = '0';
    el('SummaryBody').replaceChildren();
    for (const name of ['AddWindow','AutoPeaks','SavePreset','LoadPreset','Brush','CalibSi','LoadRef',
      'ResetZoom','ExportCsv','ExportExcel','ExportExcelSidebar','ExportMatrixTop','GenerateReport',
      'ExportMatrixXlsx','ExportMatrixCsv','SendToMatrix','ExportMatrixXlsxPreproc','ExportMatrixCsvPreproc',
      'ExportSnapshot','ExportMontage']) {
      const button = el('Btn' + name);
      if (button) button.disabled = true;
    }
    this.renderWindowList();
    this.renderSummaryTable();
    this.clearProjectRecipe?.();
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

  prepareImportAxis(matrix) {
    if (matrix.isDemo || matrix.nativeSpectralMode) return matrix;
    const axisUnit = XlsxReader.axisUnitFromHeader(matrix.xAxisHeader);
    if (!RamanEngine.isPlRelativeExport(matrix, axisUnit)) {
      const explicitPlUnit = axisUnit === 'pl_ev' || axisUnit === 'pl_nm';
      const mode = explicitPlUnit ? axisUnit : (axisUnit ? 'raman_cm' : RamanEngine.detectSpectralMode(matrix));
      if (axisUnit === 'absolute_wavenumber_cm' || (RamanEngine.isPlSource(matrix) && !explicitPlUnit &&
        (axisUnit || (mode === 'pl_nm' && (matrix.shiftMin < 350 || matrix.shiftMax > 2200))))) {
        throw new Error('无法确认 PL 横轴。请给出明确的相对位移（Raman shift cm⁻¹）、波长（nm）或光子能量（eV）表头。绝对波数请先转换为 eV 或 nm。');
      }
      if (mode === 'pl_ev' || mode === 'pl_nm') {
        const target = mode === 'pl_ev' ? 'pl_nm' : 'pl_ev';
        RamanEngine.convertSpectralAxis({ ...matrix, spectra: [] }, mode, target);
        return { ...matrix, nativeSpectralMode: mode, importDiagnostics: { ...matrix.importDiagnostics,
          spectralAxisRecognition: explicitPlUnit ? 'declared' : 'inferred' } };
      }
      return axisUnit ? { ...matrix, nativeSpectralMode: mode } : matrix;
    }
    if (!document.getElementById('ramanAutoPlShift').checked) {
      throw new Error('检测到 PL 相对波数文件。请开启「相对波数自动换算为 eV」，填写激发波长后重新导入。');
    }
    const excitationNm = document.getElementById('ramanPlExcitationNm').valueAsNumber;
    RamanEngine.convertPlShiftAxis(matrix.shiftAxis, excitationNm);
    RamanEngine.convertPlShiftAxis(matrix.shiftAxis, excitationNm, 'pl_nm');
    return {
      ...matrix,
      nativeSpectralMode: RamanEngine.PL_RELATIVE_MODE,
      importDiagnostics: { ...matrix.importDiagnostics,
        spectralAxisRecognition: axisUnit === 'raman_shift_cm' ? 'declared' : 'inferred' },
      plShiftConversion: { excitationNm, sourceUnit: 'cm-1', method: 'excitation_wavenumber_minus_shift' }
    };
  }

  validateReference(matrix, main = this.rawMatrix) {
    if (!main || main.isSingleSpectrum || matrix.isSingleSpectrum) {
      throw new Error('叠加对照需要两份偏振光谱矩阵，每份至少包含两条光谱。');
    }
    const mainMode = RamanEngine.detectSpectralMode(main);
    const refMode = RamanEngine.detectSpectralMode(matrix);
    if (RamanEngine.getNativeSpectralKind(mainMode) !== RamanEngine.getNativeSpectralKind(refMode)) {
      throw new Error('主谱与对照谱的原始横轴属于不同光谱类型，请核对单位。');
    }
  }

  applyRefMatrix(matrix, { render = true } = {}) {
    if (render) matrix = this.prepareImportAxis(matrix);
    this.validateReference(matrix);
    const angles = matrix.importDiagnostics?.columnOpticalAnglesDeg;
    if (render && angles) {
      const cfg = this.getPolarConfig();
      if (angles.some((angle, i) => Math.abs(angle -
        (cfg.rotationDir * (cfg.startAngle + i * cfg.stepAngle) * cfg.opticalFactor + cfg.angleOffset)) > 1e-7)) {
        throw new Error('对照谱 Angle_deg 与当前主谱角度配置不同。请先核对两份光谱的逐列角度。');
      }
    }
    this.refRawMatrix = matrix;
    const st = document.getElementById('ramanRefStatus');
    const clr = document.getElementById('ramanBtnClearRef');
    if (st) {
      st.style.display = 'block';
      const conversion = matrix.plShiftConversion;
      st.textContent = `对照构型: ${matrix.fileName} (${matrix.spectrumCount} 谱)` +
        (conversion ? ' · PL 相对波数已换算（激发 ' + conversion.excitationNm + ' nm）' : '');
    }
    if (clr) clr.style.display = 'inline-flex';
    if (render) this.recomputeAndRender();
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
    const shiftOffset = Number(document.getElementById('ramanInputShiftOffset')?.value) || 0;
    const appliedShift = Math.abs(shiftOffset) > 1e-6 ? shiftOffset : 0;
    const despikeOn = Boolean(document.getElementById('ramanChkDespike')?.checked);
    if (despikeOn && working.spectra.length >= 3) {
      const rayCfg = this.getRayleighConfig();
      const res = RamanEngine.removeCosmicRays(working, {
        rayleighEnabled: Boolean(rayCfg.enabled),
        rayleighMin: rayCfg.min - appliedShift,
        rayleighMax: rayCfg.max - appliedShift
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
    if (appliedShift) {
      working = RamanEngine.applyShiftOffset(working, appliedShift);
    }
    const baseMethod = document.getElementById('ramanSelectBaseline')?.value || 'none';
    const baseClamp = Boolean(document.getElementById('ramanChkBaselineClamp')?.checked);
    const customRow = document.getElementById('ramanCustomBaselineRow');
    if (customRow) customRow.style.display = baseMethod === 'custom_const' ? 'flex' : 'none';
    const customVal = Number(document.getElementById('ramanInputBaselineCustom')?.value);
    if (updateBadge) this.preBaselineMatrix = baseMethod !== 'none' ? working : null;
    if (baseMethod !== 'none') {
      const rayCfg = this.getRayleighConfig();
      const bRes = RamanEngine.subtractMatrixBaseline(working, baseMethod, {
        clampZero: baseClamp,
        customValue: Number.isFinite(customVal) ? customVal : 0,
        rayleighEnabled: Boolean(rayCfg.enabled),
        rayleighMin: rayCfg.min,
        rayleighMax: rayCfg.max
      });
      working = bRes.matrix;
      if (updateBadge) {
        this.lastBaselineInfo = {
          method: bRes.method,
          customValue: bRes.customValue ?? null,
          clampZero: bRes.clampZero,
          applied: bRes.applied,
          meanSubtracted: bRes.meanSubtracted,
          negativePercent: bRes.negativePercent,
          clippedActivePoints: bRes.clippedActivePoints
        };
        const bBadge = document.getElementById('ramanBaselineBadge');
        if (bBadge) bBadge.textContent = bRes.applied
          ? `均值扣除 ${Number(bRes.meanSubtracted.toPrecision(6))} · 有效区${baseClamp ? '归零' : '负值'} ${bRes.negativePercent.toFixed(1)}%`
          : '有效点不足，未扣背景';
      }
    } else if (updateBadge) {
      this.lastBaselineInfo = { method: 'none', customValue: null, clampZero: false, applied: false, meanSubtracted: 0 };
      const bBadge = document.getElementById('ramanBaselineBadge');
      if (bBadge) bBadge.textContent = '关闭';
    }
    return working;
  }

  applyMatrix(matrix, workbook = null, { displayMode, deferRender = false, processed = false } = {}) {
    if (!deferRender) matrix = this.prepareImportAxis(matrix);
    const detectedMode = RamanEngine.detectSpectralMode(matrix);
    if (RamanEngine.getSpectralMode(detectedMode).kind === 'pl' && matrix.shiftMin <= 0) {
      throw new Error('识别为 PL 的横轴含非正值，请核对原始横轴单位。');
    }
    const sourceAngles = matrix.importDiagnostics?.columnOpticalAnglesDeg;
    let sourceStep = null;
    if (!deferRender && sourceAngles?.length > 1) {
      sourceStep = sourceAngles[1] - sourceAngles[0];
      if (!Number.isFinite(sourceStep) || sourceStep === 0 || sourceAngles.some((angle, i) =>
        Math.abs(angle - (sourceAngles[0] + i * sourceStep)) > Math.min(1e-7, Math.abs(sourceStep) / 1000))) {
        throw new Error('Angle_deg 需要按采集顺序等步进排列。当前角度含重复、折返或不等步进，已停止导入以保留原始对应关系。');
      }
    }
    const replaceSample = !!this.rawMatrix && !deferRender && this.rawMatrix !== matrix;
    const hadReference = Boolean(this.refRawMatrix);
    this.primaryImportId++;
    this.clearReference();
    this.workbook = workbook;
    const sheetSelect = document.getElementById('ramanSheetSelect');
    sheetSelect.replaceChildren(...(workbook?.book.sheetNames || []).map(name => new Option(name, name)));
    if (workbook) sheetSelect.value = workbook.sheetName;
    document.getElementById('ramanSheetField').style.display = workbook?.book.sheetNames.length > 1 ? 'block' : 'none';
    this.rawMatrix = matrix;
    this.lastSiCalibInfo = null;
    if (this.calibration) this.calibration.lastSiCalibInfo = null;
    const siStatus = document.getElementById('ramanSiCalibStatus');
    if (siStatus) siStatus.textContent = '';
    this.currentZoomBounds = null;
    this.spectrumZoomRange = null;
    document.getElementById('ramanInputCropMin').value = '';
    document.getElementById('ramanInputCropMax').value = '';
    this.nativeSpectralMode = detectedMode;
    // PL 数据默认统一以光子能量 eV 显示与拟合（原始 nm 无损换算，仍可一键切回 nm）
    const targetMode = displayMode || (RamanEngine.getNativeSpectralKind(detectedMode) === 'pl' ? 'pl_ev' : detectedMode);
    const prevMode = this.spectralMode;
    const targetSpec = RamanEngine.getSpectralMode(targetMode);

    // Auto-adapt spectral mode & Raman-vs-PL filter defaults on new import
    if (!deferRender) {
      const offset = document.getElementById('ramanInputShiftOffset');
      if (offset) offset.value = '0';
      this.lastShiftOffset = 0;
    }
    const keepWindows = !processed && Boolean(document.getElementById('ramanChkKeepWindows')?.checked) && this.windows.length > 0 && prevMode === targetMode;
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
    if (replaceSample) {
      document.getElementById('ramanChkStokesOnly').checked = targetSpec.defaultStokesOnly;
      document.getElementById('ramanChkRayleigh').checked = targetSpec.defaultRayleigh;
      document.getElementById('ramanInputRayleighMin').value = '-50';
      document.getElementById('ramanInputRayleighMax').value = '50';
      document.getElementById('ramanChkBaselineClamp').checked = false;
      document.getElementById('ramanCustomBaselineRow').style.display = 'none';
    }
    if (processed || replaceSample) {
      document.getElementById('ramanChkDespike').checked = false;
      document.getElementById('ramanSelectBaseline').value = 'none';
    }
    this.applySpectralModeUI();
    if (!deferRender && !processed && targetSpec.supportsSiCalib && document.getElementById('ramanChkAutoSiCalib')?.checked) {
      this.calibration?.runSiCalibration({ silent: true, deferRender: true });
    }
    if (!deferRender) this.ensurePreprocessed();
    if (this.mode === 'raman') this.ensureSpectrumChart();

    // Auto-match WITec scan preset for common point counts (19/37/73/145)
    const suggested = !deferRender && !sourceAngles && RamanEngine.suggestScanPreset(matrix.spectrumCount);
    if (!deferRender && sourceAngles) {
      const direction = sourceStep < 0 ? -1 : 1;
      document.getElementById('ramanInputStartAngle').value = sourceAngles[0] * direction;
      if (sourceStep !== null) document.getElementById('ramanInputStepAngle').value = Math.abs(sourceStep);
      document.getElementById('ramanSelectOpticalFactor').value = '1';
      document.getElementById('ramanSelectRotationDir').value = String(direction);
      document.getElementById('ramanInputAngleOffset').value = '0';
      this.syncScanPresetSelection();
    } else if (suggested) {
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
    const matXlsxTop = document.getElementById('ramanBtnExportMatrixTop');
    const rptBtn = document.getElementById('ramanBtnGenerateReport');
    const matXlsx = document.getElementById('ramanBtnExportMatrixXlsx');
    const matCsv = document.getElementById('ramanBtnExportMatrixCsv');
    const sendToMat = document.getElementById('ramanBtnSendToMatrix');
    const matXlsxPre = document.getElementById('ramanBtnExportMatrixXlsxPreproc');
    const matCsvPre = document.getElementById('ramanBtnExportMatrixCsvPreproc');
    const snapBtn = document.getElementById('ramanBtnExportSnapshot');
    const montageBtn = document.getElementById('ramanBtnExportMontage');
    if (xlMain) xlMain.disabled = matrix.isSingleSpectrum;
    if (xlSide) xlSide.disabled = matrix.isSingleSpectrum;
    if (matXlsxTop) matXlsxTop.disabled = false;
    if (rptBtn) rptBtn.disabled = matrix.isSingleSpectrum;
    if (matXlsx) matXlsx.disabled = false;
    if (matCsv) matCsv.disabled = false;
    if (sendToMat) sendToMat.disabled = false;
    if (matXlsxPre) matXlsxPre.disabled = false;
    if (matCsvPre) matCsvPre.disabled = false;
    if (snapBtn) snapBtn.disabled = false;
    if (montageBtn) montageBtn.disabled = matrix.isSingleSpectrum;

    const rangeEl = document.getElementById('ramanRangeSingleSpec');
    rangeEl.max = Math.max(0, matrix.spectrumCount - 1);
    rangeEl.value = 0;
    this.syncSingleSpecLabel();

    const formulaCount = matrix.provenance?.workbook?.formulaCells || 0;
    const importNotes = [
      matrix.plShiftConversion ? '相对波数已换算（激发 ' + matrix.plShiftConversion.excitationNm + ' nm）' : '',
      matrix.importDiagnostics?.spectralAxisRecognition === 'inferred' ? '横轴单位由文件特征推断，请对照仪器导出设置' : '',
      sourceAngles ? '文件含 Angle_deg 逐列光学角度' :
        (!matrix.isDemo && matrix.spectrumCount > 1 ? '文件无逐列角度，请核对步进与光学倍率' : ''),
      formulaCount > 0 ? '公式以工作表缓存值读取（' + formulaCount + ' 个公式单元格）' : '',
      matrix.importDiagnostics?.axisReordered ? '横轴已按升序重排' : '',
      matrix.interpolatedFiles?.length ? '重采样 ' + matrix.interpolatedFiles.length + ' 个文件' : ''
    ].filter(Boolean).map(note => ' · ' + note).join('');
    document.getElementById('ramanDatasetStatus').textContent =
      `${matrix.isDemo ? '模拟示例' : '已加载'} [${targetSpec.shortLabel}]: ${matrix.fileName} (${matrix.rowCount} 点 × ${matrix.spectrumCount} 谱)` +
      (hadReference ? ' · 已解除上一份对照谱的关联' : '') + importNotes;
    document.getElementById('ramanSpectrumHint').textContent =
      `快捷键: ←/→ 调峰位 · [/] 调缝宽 · 1~9 切窗口`;

    if (!keepWindows || deferRender) {
      this.windows = [];
      this.nextWinId = 1;
      this.activeWindowId = null;
      if (!deferRender) this.autoPopulatePeaks(targetSpec.kind === 'pl' ? 2 : 3);
    }
    if (!deferRender) this.recomputeAndRender();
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
    const step = Number(document.getElementById('ramanInputStepAngle').value);
    return {
      opticalFactor: Number(document.getElementById('ramanSelectOpticalFactor').value) || 2,
      polarConfig: document.getElementById('ramanSelectPolarConfig').value,
      startAngle: Number(document.getElementById('ramanInputStartAngle').value) || 0,
      stepAngle: Number.isFinite(step) && step > 0 ? step : 5,
      angleOffset: Number(document.getElementById('ramanInputAngleOffset')?.value) || 0,
      rotationDir: Number(document.getElementById('ramanSelectRotationDir')?.value) === -1 ? -1 : 1,
      selectedGroup: document.getElementById('ramanSelectGroup')?.value || 'mean',
      normalize: document.getElementById('ramanChkNormalize').checked
    };
  }

  exportRigProfile() { return this.io?.exportRigProfile(); }
  importRigProfile(file) { return this.io?.importRigProfile(file); }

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

  autoPopulatePeaks(maxPeaks = 3) { this.winMgr?.autoPopulatePeaks(maxPeaks); }
  suggestNextCenter() { return this.winMgr ? this.winMgr.suggestNextCenter() : 0; }
  addWindow(center, halfWidth = null, customName = null, method = 'area_local_bg', enabled = true, color = null) { this.winMgr?.addWindow(center, halfWidth, customName, method, enabled, color); }
  syncAutoWindowName(win) { this.winMgr?.syncAutoWindowName(win); }
  saveWindowPreset() { this.winMgr?.saveWindowPreset(); }
  loadWindowPreset() { this.winMgr?.loadWindowPreset(); }
  formatEr(stats) { return this.winMgr ? this.winMgr.formatEr(stats) : '--'; }

  getPreprocessSignature(rayleighCfg) {
    const despike = Boolean(document.getElementById('ramanChkDespike')?.checked);
    const shiftOffset = Number(document.getElementById('ramanInputShiftOffset')?.value) || 0;
    const baseMethod = document.getElementById('ramanSelectBaseline')?.value || 'none';
    const baseClamp = Boolean(document.getElementById('ramanChkBaselineClamp')?.checked);
    const stokesOnly = this.getAxisSpec().kind === 'raman' && Boolean(document.getElementById('ramanChkStokesOnly')?.checked);
    const customVal = baseMethod === 'custom_const'
      ? (document.getElementById('ramanInputBaselineCustom')?.value ?? '')
      : '';
    return [
      this.spectralMode,
      this.nativeSpectralMode,
      despike ? 1 : 0,
      shiftOffset,
      baseMethod,
      baseClamp ? 1 : 0,
      customVal,
      rayleighCfg.enabled ? 1 : 0,
      rayleighCfg.min,
      rayleighCfg.max,
      stokesOnly ? 1 : 0
    ].join('|');
  }

  ensurePreprocessed(rayleighCfg = this.getRayleighConfig()) {
    const sig = this.getPreprocessSignature(rayleighCfg);
    const needPreprocess = !this.matrix || !this.summary ||
      this._lastPreprocessSig !== sig ||
      this._lastRawMatrixRef !== this.rawMatrix ||
      this._lastRefRawMatrixRef !== this.refRawMatrix;

    if (needPreprocess) {
      this.matrix = this.prepareWorkingMatrix(this.rawMatrix, true);
      this.refMatrix = this.prepareWorkingMatrix(this.refRawMatrix, false);
      this.summary = RamanEngine.computeSummarySpectra(this.matrix, rayleighCfg);
      this.preBaselineSummary = this.preBaselineMatrix
        ? RamanEngine.computeSummarySpectra(this.preBaselineMatrix, rayleighCfg)
        : null;
      this._lastPreprocessSig = sig;
      this._lastRawMatrixRef = this.rawMatrix;
      this._lastRefRawMatrixRef = this.refRawMatrix;
    }
  }

  recomputeAndRender() {
    if (!this.rawMatrix) return;
    const rayleighCfg = this.getRayleighConfig();
    this.ensurePreprocessed(rayleighCfg);
    if (!this.dragState) this.winMgr?.sortWindowsByAxis();
    const polarCfg = this.getPolarConfig();
    const extractionConfig = { ...polarCfg, spectralMask: rayleighCfg };
    this.extractedList = this.windows.map(win => {
      const result = RamanEngine.extractPeakWindow(this.matrix, win, extractionConfig, MalusFitter);
      let refResult = null;
      let depolRatio = null;
      if (this.refMatrix && !this.refMatrix.isSingleSpectrum) {
        refResult = RamanEngine.extractPeakWindow(this.refMatrix, win, extractionConfig, MalusFitter);
        if (result.window.valid && refResult.window.valid && result.fit && refResult.fit) {
          const mainMaxRaw = result.stats.fitMax * result.stats.normFactor;
          const refMaxRaw = refResult.stats.fitMax * refResult.stats.normFactor;
          const ratio = refMaxRaw / mainMaxRaw;
          if (mainMaxRaw > 0 && refMaxRaw >= 0 && Number.isFinite(ratio)) depolRatio = ratio;
        }
      }
      return { win, result, refResult, depolRatio };
    });

    this.syncSingleSpecLabel();
    this.refreshGroupSelectorOptions();
    this.updateQuickBar();
    this.updateSharedKpiRibbon();
    this.renderWindowList();
    this.renderAll();
    this.recipeChanged?.();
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

  updateQuickBar() { this.winMgr?.updateQuickBar(); }

  renderAll() {
    this.pendingRender = this.mode !== 'raman';
    if (this.pendingRender) {
      // Project restore and linked edits may run before the spectrum canvas exists.
      if (this.matrix && this.summary) {
        this.charts.syncSpectrumDomain();
        this.applyCropRangeToZoom(document.getElementById('ramanInputCropMin').valueAsNumber,
          document.getElementById('ramanInputCropMax').valueAsNumber);
      }
      return;
    }
    this.renderSpectrumChart();
    this.renderPreviewCharts();
    this.chartTheme = document.body.dataset.theme || 'light';
    this.renderSummaryTable();
  }

  getChartPalette() { return this.charts?.getChartPalette() || {}; }
  renderWindowList() { this.winMgr?.renderWindowList(); }
  copyFitData(winId) { return this.io?.copyFitData(winId); }
  sendToSingleChannel(winId, targetView = 'polar') { return this.io?.sendToSingleChannel(winId, targetView); }
  renderSpectrumChart() { this.charts?.renderSpectrumChart(); }
  disposePreviewCharts() { this.charts?.disposePreviewCharts(); }
  initPreviewChart(container, buildOption) { return this.charts?.initPreviewChart(container, buildOption); }
  renderPreviewCharts() { this.charts?.renderPreviewCharts(); }
  renderSummaryTable() { this.winMgr?.renderSummaryTable(); }
  jumpToAngleSpectrum(val, result, isIndex = false) { this.charts?.jumpToAngleSpectrum(val, result, isIndex); }
  exportMontagePng() { return this.io?.exportMontagePng(); }
  generateReport() {
    if (!this.matrix || !this.extractedList?.length || !window.ReportEngine?.generateRamanReport) {
      this.showToast('暂无可生成报告的多峰偏振拟合结果', true);
      return;
    }
    let spectrumImage = '';
    const polarImages = [];
    try {
      if (this.spectrumChart) {
        spectrumImage = this.spectrumChart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' });
      }
      for (const chart of this.previewCharts || []) {
        const url = chart?.getDataURL?.({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' });
        if (url) polarImages.push(url);
      }
    } catch (_) {}
    window.ReportEngine.generateRamanReport({
      matrix: this.matrix,
      refMatrix: this.refMatrix,
      extractedList: this.extractedList,
      polarCfg: this.getPolarConfig(),
      spectralMode: this.spectralMode,
      shiftOffset: Number(document.getElementById('ramanInputShiftOffset')?.value) || 0,
      siCalibInfo: this.calibration?.getSiCalibSummary?.() || this.lastSiCalibInfo || null,
      baselineInfo: this.lastBaselineInfo || null,
      despikeEnabled: Boolean(document.getElementById('ramanChkDespike')?.checked),
      despikeInfo: this.lastDespikeInfo || null,
      cropRange: this.getCropRange(),
      provenance: this.io?.buildExportProvenance?.() || null,
      spectrumImage,
      polarImages,
      version: window.POLARISVIEW_VERSION || '9.7.0'
    });
  }
  exportMultiExcel() { return this.io?.exportMultiExcel(); }
  exportProcessedMatrixXlsx(crop = false) { return this.io?.exportProcessedMatrixXlsx(crop); }
  exportProcessedMatrixCsv(crop = false) { return this.io?.exportProcessedMatrixCsv(crop); }
  exportMultiCsv() { return this.io?.exportMultiCsv(); }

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
