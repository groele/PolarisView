/**
 * app.js - 核心应用协调器 (Application Orchestrator - Bulletproof & Robust)
 * 科研分析控制器：可追溯解析、透明预处理、独立周期统计、条件性调制度评估与质量门控
 */

class PolarizationApp {
  constructor() {
    ExtensionBridge.registerDashboard();
    this.store = new StateStore();
    this.chartManager = null;
    this.overlayManager = null;
    this.calibration = typeof SingleCalibrationController === 'function' ? new SingleCalibrationController(this) : null;
    this.overlayCtrl = typeof SingleOverlayController === 'function' ? new SingleOverlayController(this) : null;
    this.exporter = typeof SingleExportController === 'function' ? new SingleExportController(this) : null;
    this.parsedState = null;
    this.currentRawPoints = [];
    this.dataImportId = 0;
    this.currentRawText = '';
    this.isSyncing = false;
    this.activeView = 'polar';
    this.analysisGroupVisibility = { group1: true, group2: true, group3: true };
    this.parserDiagnostics = { totalLines: 0, acceptedLines: 0, rejectedLines: 0, skippedLines: 0, rejected: [] };
    this.sourceMetadata = { sourceType: 'empty', fileName: '', sizeBytes: 0, lastModified: '', encoding: '', sha256: '' };
    this.analysisId = '';
    this.pinnedComparisons = [];

    this.init();
  }

  init() {
    try {
      // 1. 初始化多维图表渲染引擎
      this.chartManager = new PolarChartManager(
        'polarChart',
        'cartesianChart',
        'baselinePreviewChart',
        'residualChart',
        'unifiedComboChart'
      );
      this.chartManager.setGroupVisibility(this.analysisGroupVisibility);
      this.chartManager.setGroupVisibilityChangeHandler((visibility) => {
        this.analysisGroupVisibility = { ...this.analysisGroupVisibility, ...visibility };
        this.processAndRender();
      });

      // 1.1 初始化样品显微照片叠加引擎
      this.overlayManager = new PolarOverlayManager('overlayCanvas');
      this.overlayManager.onConfigChange = (cfg) => this.syncOverlayControls(cfg);
      this.overlayManager.onImageLoaded = (name, w, h, dataUrl) => this.updateOverlayImageStatus(name, w, h, dataUrl);
      this.overlayManager.onHudFeedback = (msg) => this.showOverlayLiveHud(msg);

      // 2. 绑定界面交互与算法参数事件
      this.bindEvents();
      this.updateBaselineControls(document.getElementById('baselineAlgo')?.value || 'none');

      // 4. 检查是否有从浏览器插件 Popup 传递过来的剪贴板数据
      if (!window.workspaceRouter?.freshStart) ExtensionBridge.checkPendingClipboard((clipboardText) => {
        if (clipboardText && clipboardText.trim().length > 0) {
          const rawDataInput = document.getElementById('rawDataInput');
          if (rawDataInput) rawDataInput.value = clipboardText;
          const mult = parseFloat(document.getElementById('angleMultiplier').value);
          this.ingestText(clipboardText, mult, { sourceType: 'clipboard', fileName: 'clipboard-data', encoding: 'text' });
          return;
        }
      });

      // 5. 首次打开保持空白，不以示例数据替代用户自己的实验数据。
      //    示例仍可从下拉框或“载入示例”按钮按需加载。
      this.initializeEmptyDataset();

      // 6. 延迟触发尺寸校准，避免首屏 DOM 加载瞬态尺寸为 0
      setTimeout(() => {
        if (this.chartManager) this.chartManager.resize();
        if (this.overlayManager) this.overlayManager.resize();
      }, 100);
      const onOverlayResize = () => {
        if (this.overlayManager) this.overlayManager.resize();
      };
      window.addEventListener('resize', window.PerfUtils?.rafThrottle ? window.PerfUtils.rafThrottle(onOverlayResize) : onOverlayResize);

      // 7. URL 参数深度链接支持 (例如 ?preset=real_pol&view=overlay&hud=1)
      if (typeof window !== 'undefined' && window.location?.search) {
        const params = new URLSearchParams(window.location.search);
        const preset = params.get('preset') || (params.get('autotest') ? 'real_pol' : null);
        if (preset) {
          this.loadPreset(preset);
        }
        const view = params.get('view') || (params.get('autotest') ? 'overlay' : null);
        if (view) {
          setTimeout(() => {
            this.switchToView(view);
            const theme = params.get('theme');
            if (theme) this.overlayManager?.setTheme(theme);
            const corner = params.get('corner');
            if (corner) this.overlayManager?.setBadgeCorner(corner);
            if (params.get('loadMicro')) {
              this.overlayManager?.loadPresetBundle(preset || 'real_pol', null, true);
            }
            if (params.get('flipX') === '1' || params.get('flipX') === 'true') {
              this.updateOverlayFlipX?.(true);
            }
            if (params.get('flipY') === '1' || params.get('flipY') === 'true') {
              this.updateOverlayFlipY?.(true);
            }
            if (params.get('hud') || params.get('autotest')) {
              const btnHud = document.getElementById('btnToggleOverlayHud');
              if (btnHud) btnHud.click();
            }
          }, 250);
        }
      }
    } catch (e) {
      console.error('应用初始化异常:', e);
    }
  }

  bindEvents() {
    // 预设选择器
    const presetSelector = document.getElementById('presetSelector');
    if (presetSelector) {
      presetSelector.addEventListener('change', (e) => {
        if (e.target.value) this.loadPreset(e.target.value);
      });
    }

    // 纯文本输入同步（若粘贴多列光谱矩阵则自动转入 Raman 模式）
    const rawDataInput = document.getElementById('rawDataInput');
    if (rawDataInput) {
      rawDataInput.addEventListener('input', () => {
        if (!this.isSyncing) {
          if (this.tryRouteMatrixText(rawDataInput.value, '粘贴光谱矩阵', true)) return;
          const mult = parseFloat(document.getElementById('angleMultiplier').value);
          this.ingestText(rawDataInput.value, mult, { sourceType: 'text', fileName: 'pasted-text', encoding: 'text' });
        }
      });
    }

    // 角度系数调整
    const angleMultiplier = document.getElementById('angleMultiplier');
    if (angleMultiplier) {
      angleMultiplier.addEventListener('input', (e) => {
        const mult = parseFloat(e.target.value);
        const validMult = Number.isFinite(mult) && mult > 0 ? mult : NaN;
        this.currentRawPoints.forEach(p => { p.angle = p.rawX * validMult; });
        this.processAndRender();
      });
    }

    // 单通道偏振零位角矫正（委托给独立模块 SingleCalibrationController）
    this.calibration?.bindEvents();

    // 快捷粘贴与清空按钮
    document.getElementById('btnSinglePasteText')?.addEventListener('click', async () => {
      const requestId = ++this.dataImportId;
      try {
        const text = await navigator.clipboard.readText();
        if (requestId !== this.dataImportId) return;
        if (!text?.trim()) {
          window.ramanStudio.showToast('剪贴板中没有文本。', true);
          return;
        }
        if (this.tryRouteMatrixText(text, '剪贴板矩阵')) return;
        const mult = parseFloat(document.getElementById('angleMultiplier').value);
        const parsed = DataParser.parseRawDataDetailed(text, mult);
        if (!parsed.points.length) {
          window.ramanStudio.showToast('剪贴板中没有可用的数值数据，请检查列与分隔符。', true);
          return;
        }
        if (rawDataInput) rawDataInput.value = text;
        this.ingestText(text, mult, { sourceType: 'clipboard', fileName: 'pasted-text', encoding: 'text' }, parsed);
      } catch (_) {
        if (requestId !== this.dataImportId) return;
        rawDataInput?.focus();
        window.ramanStudio.showToast('浏览器未允许读取剪贴板。可在原始文本框按 Ctrl+V 或 ⌘V 粘贴。', true);
      }
    });
    document.getElementById('btnSingleClearText')?.addEventListener('click', () => {
      this.initializeEmptyDataset();
    });

    // 图表区支持拖入新数据，样品叠加区的图像事件仍由画布处理。
    const dataDropStage = document.getElementById('chartViewport');
    if (dataDropStage) {
      dataDropStage.addEventListener('dragover', (e) => {
        if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
      });
      dataDropStage.addEventListener('drop', (e) => {
        const files = Array.from(e.dataTransfer?.files || []);
        if (e.defaultPrevented || !files.length || files.some(file => file.type.startsWith('image/'))) return;
        e.preventDefault();
        this.readFiles(files);
      });
    }

    // 智能相位锁定对齐开关
    const autoPhaseLock = document.getElementById('autoPhaseLock');
    if (autoPhaseLock) {
      autoPhaseLock.addEventListener('change', () => this.processAndRender());
    }

    // 拖拽与文件上传 (支持 GBK / UTF-8 自适应探测)
    const dropZone = document.getElementById('dropZone');
    const fileInput = document.getElementById('fileInput');
    if (dropZone && fileInput) {
      dropZone.addEventListener('click', () => fileInput.click());
      dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('dragover');
      });
      dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
      dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        this.readFiles(e.dataTransfer?.files);
      });
      dropZone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          fileInput.click();
        }
      });
      fileInput.addEventListener('change', (e) => {
        this.readFiles(e.target.files);
        fileInput.value = '';
      });
    }

    // 分组区间配置变化
    ['g1Start', 'g1End', 'g2Start', 'g2End', 'g3Start', 'g3End'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', () => this.processAndRender());
    });

    const analysisMode = document.getElementById('analysisMode');
    if (analysisMode) {
      analysisMode.addEventListener('change', () => {
        this.updateAnalysisModeControls();
        this.processAndRender();
      });
      this.updateAnalysisModeControls();
    }

    // 8大背景扣除算法与参数
    const baselineAlgo = document.getElementById('baselineAlgo');
    if (baselineAlgo) {
      baselineAlgo.addEventListener('change', (e) => {
        this.updateBaselineControls(e.target.value);
        this.processAndRender();
      });
    }

    const constMode = document.getElementById('constMode');
    if (constMode) {
      constMode.addEventListener('change', (e) => {
        document.getElementById('customConstGroup').style.display = e.target.value === 'custom' ? 'block' : 'none';
        this.processAndRender();
      });
    }

    [
      'customConstVal', 'aslsLambda', 'aslsP', 'airplsLambda', 'snipWindow',
      'rubberbandSeg', 'polyDegree', 'movingMinWindow', 'clampZero'
    ].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', (e) => {
          if (id === 'aslsLambda') document.getElementById('aslsLambdaVal').textContent = `${e.target.value} (1e${e.target.value})`;
          if (id === 'aslsP') document.getElementById('aslsPVal').textContent = e.target.value;
          if (id === 'airplsLambda') document.getElementById('airplsLambdaVal').textContent = `${e.target.value} (1e${e.target.value})`;
          if (id === 'snipWindow') document.getElementById('snipWindowVal').textContent = e.target.value;
          if (id === 'rubberbandSeg') document.getElementById('rubberbandSegVal').textContent = e.target.value;
          if (id === 'polyDegree') document.getElementById('polyDegreeVal').textContent = e.target.value;
          if (id === 'movingMinWindow') document.getElementById('movingMinWindowVal').textContent = e.target.value;
          this.processAndRender();
        });
      }
    });

    // 理论拟合开关
    const showTheoreticalFit = document.getElementById('showTheoreticalFit');
    if (showTheoreticalFit) {
      showTheoreticalFit.addEventListener('change', (e) => {
        this.chartManager.setShowTheoreticalFit(e.target.checked);
      });
    }

    // 学术期刊配色与极轴网格
    const journalTheme = document.getElementById('journalTheme');
    if (journalTheme) {
      journalTheme.addEventListener('change', (e) => {
        this.chartManager.setJournalTheme(e.target.value);
        if (this.overlayManager) this.overlayManager.setTheme(e.target.value);
      });
    }

    const polarStartAngle = document.getElementById('polarStartAngle');
    if (polarStartAngle) {
      polarStartAngle.addEventListener('change', (e) => {
        this.chartManager.setPolarAxisConfig({ startAngle: parseFloat(e.target.value) });
      });
    }

    const polarGridInterval = document.getElementById('polarGridInterval');
    if (polarGridInterval) {
      polarGridInterval.addEventListener('change', (e) => {
        this.chartManager.setPolarAxisConfig({ interval: parseFloat(e.target.value) });
      });
    }

    // 平滑滤波
    const filterType = document.getElementById('filterType');
    const smoothSlider = document.getElementById('smoothSlider');
    const smoothSliderVal = document.getElementById('smoothSliderVal');
    const enableSpline = document.getElementById('enableSpline');

    if (filterType) {
      filterType.addEventListener('change', (e) => {
        this.updateFilterControls(e.target.value);
        this.applyFilterConfig();
      });
    }
    if (smoothSlider) {
      const scheduleFilter = window.PerfUtils?.rafThrottle
        ? window.PerfUtils.rafThrottle(() => this.applyFilterConfig())
        : () => this.applyFilterConfig();
      smoothSlider.addEventListener('input', (e) => {
        if (smoothSliderVal) smoothSliderVal.textContent = e.target.value;
        scheduleFilter();
      });
    }
    if (enableSpline) {
      enableSpline.addEventListener('change', () => this.applyFilterConfig());
    }

    // 误差与组别
    const errorType = document.getElementById('errorType');
    if (errorType) errorType.addEventListener('change', (e) => this.chartManager.setErrorType(e.target.value));

    const radiusZeroBased = document.getElementById('radiusZeroBased');
    if (radiusZeroBased) radiusZeroBased.addEventListener('change', (e) => this.chartManager.setRadiusZeroBased(e.target.checked));

    const groupFilter = document.getElementById('groupFilter');
    if (groupFilter) groupFilter.addEventListener('change', (e) => this.chartManager.setDisplayMode(e.target.value));

    // 现代分段胶囊视图切换器
    const viewButtons = document.querySelectorAll('.segmented-btn[data-view]');
    const chartViewport = document.getElementById('chartViewport');
    const polarContainer = document.getElementById('polarChartCard');
    const cartesianContainer = document.getElementById('cartesianChartCard');
    const baselineContainer = document.getElementById('baselineChartCard');
    const residualContainer = document.getElementById('residualChartCard');
    const unifiedContainer = document.getElementById('unifiedChartCard');
    const overlayContainer = document.getElementById('overlayChartCard');

    this.switchToView = (view) => {
      viewButtons.forEach(b => {
        const isTarget = b.dataset.view === view;
        b.classList.toggle('active', isTarget);
        b.setAttribute('aria-pressed', isTarget ? 'true' : 'false');
      });
      this.activeView = view;
      document.getElementById("btnExportSvg").hidden = view === "overlay";

      chartViewport.classList.remove('dual-view');
      polarContainer.style.display = 'none';
      cartesianContainer.style.display = 'none';
      baselineContainer.style.display = 'none';
      residualContainer.style.display = 'none';
      if (unifiedContainer) unifiedContainer.style.display = 'none';
      if (overlayContainer) overlayContainer.style.display = 'none';

      if (view === 'polar') {
        polarContainer.style.display = 'flex';
      } else if (view === 'cartesian') {
        cartesianContainer.style.display = 'flex';
      } else if (view === 'baseline') {
        baselineContainer.style.display = 'flex';
      } else if (view === 'unified') {
        if (unifiedContainer) unifiedContainer.style.display = 'flex';
      } else if (view === 'residual') {
        residualContainer.style.display = 'flex';
      } else if (view === 'dual') {
        chartViewport.classList.add('dual-view');
        polarContainer.style.display = 'flex';
        baselineContainer.style.display = 'flex';
      } else if (view === 'overlay') {
        if (overlayContainer) overlayContainer.style.display = 'flex';
        if (this.overlayManager) {
          this.overlayManager.resize();
          this.overlayManager.requestRender();
          requestAnimationFrame(() => {
            if (this.overlayManager) {
              this.overlayManager.resize();
              this.overlayManager.requestRender();
            }
          });
        }
      }

      this.updateEmptyWorkspaceVisibility();
      this.chartManager.render();
      setTimeout(() => {
        this.chartManager.resize();
        if (this.overlayManager && this.activeView === 'overlay') {
          this.overlayManager.resize();
          this.overlayManager.requestRender();
        }
      }, 50);
    };

    viewButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        this.switchToView(btn.dataset.view);
      });
    });

    document.getElementById('themeToggle').addEventListener('click', () => {
      const theme = document.body.dataset.theme === 'dark' ? 'light' : 'dark';
      this.store.setState({ theme });
      this.applyTheme(theme);
    });

    // 侧边栏 3 步 Tab 切换
    const tabBtns = document.querySelectorAll('#singleSidebarTabNav .tab-btn');
    const tabContents = document.querySelectorAll('#tabDataBaseline, #tabFitVisual, #tabStatsDetails');
    tabBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        tabBtns.forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
        tabContents.forEach(c => c.style.display = 'none');
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        const target = document.getElementById(btn.dataset.tab);
        if (target) target.style.display = 'block';
      });
      btn.addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        const items = [...tabBtns];
        const current = items.indexOf(btn);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (current + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
        items[next].focus();
        items[next].click();
      });
    });

    // 报告生成与图像导出
    const btnGenerateReport = document.getElementById('btnGenerateReport');
    if (btnGenerateReport) btnGenerateReport.addEventListener('click', () => this.generateReport());

    const btnExportPng = document.getElementById('btnExportPng');
    const btnExportSvg = document.getElementById('btnExportSvg');
    const btnExportCsv = document.getElementById('btnExportCsv');
    const btnExportXlsx = document.getElementById('btnExportXlsx');

    if (btnExportPng) btnExportPng.addEventListener('click', () => this.exportImage('png'));
    if (btnExportSvg) btnExportSvg.addEventListener('click', () => this.exportImage('svg'));

    if (btnExportCsv) btnExportCsv.addEventListener('click', () => this.exportCsv());
    if (btnExportXlsx) btnExportXlsx.addEventListener('click', () => this.exportXlsx());

    // 重置数据
    const btnResetData = document.getElementById('btnResetData');
    if (btnResetData) {
      btnResetData.addEventListener('click', () => this.loadPreset('real_pol'));
    }

    const btnRestoreAnalysisGroups = document.getElementById('btnRestoreAnalysisGroups');
    if (btnRestoreAnalysisGroups) {
      btnRestoreAnalysisGroups.addEventListener('click', () => this.restoreAllAnalysisGroups());
    }

    const scheduleMetaRender = window.PerfUtils?.debounce
      ? window.PerfUtils.debounce(() => this.processAndRender(), 180)
      : () => this.processAndRender();
    ['metaSampleId', 'metaInstrument', 'metaWavelength', 'metaExposure', 'metaGain', 'metaOperator', 'metaNotes'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', scheduleMetaRender);
    });

    const btnExportRecipe = document.getElementById('btnExportRecipe');
    if (btnExportRecipe) btnExportRecipe.addEventListener('click', () => this.exportAnalysisRecipe());

    document.getElementById('btnPinCompareCurve')?.addEventListener('click', () => this.pinCurrentComparisonCurve());
    document.getElementById('btnClearCompareCurves')?.addEventListener('click', () => this.clearComparisonCurves());

    // 绑定样品光学图像叠加交互事件 (委托至 SingleOverlayController)
    this.bindOverlayEvents();
  }

  showOverlayLiveHud(msg) { return this.overlayCtrl?.showOverlayLiveHud(msg); }
  showOverlayToast(msg) { return this.overlayCtrl?.showOverlayToast(msg); }
  importOpticalImageFile(file, actionLabel = '导入') { return this.overlayCtrl?.importOpticalImageFile(file, actionLabel) ?? false; }
  pasteImageFromClipboardApi() { return this.overlayCtrl?.pasteImageFromClipboardApi(); }

  updateEmptyWorkspaceVisibility() {
    const empty = document.getElementById('emptyWorkspaceState');
    if (!empty) return;
    const hasData = Array.isArray(this.currentRawPoints) && this.currentRawPoints.length > 0;
    // 在「样品叠加」视图下允许先粘贴/导入光学显微图，不遮挡画布工作区
    empty.style.display = (!hasData && this.activeView !== 'overlay') ? 'flex' : 'none';
  }

  updateOverlayEmptyPrompt(state = null) { return this.overlayCtrl?.updateOverlayEmptyPrompt(state); }
  bindOverlayEvents() { return this.overlayCtrl?.bindOverlayEvents(); }
  syncOverlayControls(cfg) { return this.overlayCtrl?.syncOverlayControls(cfg); }
  updateOverlayImageStatus(name, w, h, dataUrl) { return this.overlayCtrl?.updateOverlayImageStatus(name, w, h, dataUrl); }

  updateAnalysisModeControls() {
    const mode = document.getElementById('analysisMode')?.value || 'independent_cycles';
    const ranges = document.getElementById('legacyGroupRanges');
    const help = document.getElementById('analysisModeHelp');
    const phaseLock = document.getElementById('autoPhaseLock');
    if (ranges) ranges.style.display = mode === 'legacy_sliding' ? 'grid' : 'none';
    if (phaseLock) {
      phaseLock.disabled = mode !== 'legacy_sliding';
      if (mode !== 'legacy_sliding') phaseLock.checked = false;
    }
    if (help) help.textContent = mode === 'legacy_sliding'
      ? '窗口允许重叠，只用于曲线形状诊断；重复源点不会被解释为独立重复。'
      : '按 360° 自动划分非重叠重复扫描；每个原始点只计入一次。';
  }

  loadPreset(presetKey) {
    const preset = PolarizationPresets[presetKey] || PolarizationPresets['real_pol'];
    const rawDataInput = document.getElementById('rawDataInput');
    const angleMultiplier = document.getElementById('angleMultiplier');
    const presetSelector = document.getElementById('presetSelector');

    if (presetSelector) presetSelector.value = presetKey;
    if (angleMultiplier) angleMultiplier.value = preset.multiplier;
    if (rawDataInput) rawDataInput.value = preset.data;

    this.store.setState({ currentDatasetName: preset.name });
    this.currentPresetKey = presetKey;

    // 偏振数据配置联动（autoLoadImage = false: 极坐标优先呈现，不自动灌入虚构底图）
    this.overlayManager?.loadPresetBundle(presetKey, preset, false);

    this.ingestText(preset.data, preset.multiplier, { sourceType: 'example', fileName: `${presetKey}.txt`, encoding: 'embedded UTF-8' });
  }

  initializeEmptyDataset() {
    const rawDataInput = document.getElementById('rawDataInput');
    const presetSelector = document.getElementById('presetSelector');

    if (rawDataInput) rawDataInput.value = '';
    if (presetSelector) presetSelector.value = '';

    this.dataImportId++;
    this.fingerprintRequestId = (this.fingerprintRequestId || 0) + 1;
    this.currentRawText = '';
    this.currentRawPoints = [];
    this.parsedState = null;
    this.parserDiagnostics = { totalLines: 0, acceptedLines: 0, rejectedLines: 0, skippedLines: 0, rejected: [] };
    this.sourceMetadata = { sourceType: 'empty', fileName: '', sizeBytes: 0, lastModified: '', encoding: '', sha256: '' };
    this.analysisId = '';
    this.store.setState({ currentDatasetName: '未导入数据' });
    this.store.saveLatestMetrics(null, null);
    ExtensionBridge.notifyStateUpdate(null, null);
    this.resetDerivedDisplays();
    this.setExportAvailability(false);
    this.updateSourceFingerprintDisplay();

    const step1Badge = document.getElementById('step1OptStatusBadge');
    if (step1Badge) {
      step1Badge.textContent = '等待导入数据或选择预设';
      step1Badge.className = 'badge badge-secondary';
    }
  }

  ingestText(text, multiplier, source = {}, parsed = DataParser.parseRawDataDetailed(text, multiplier), strict = false) {
    this.dataImportId++;
    this.currentRawText = text;
    this.currentRawPoints = parsed.points;
    this.parserDiagnostics = parsed.diagnostics;
    this.sourceMetadata = {
      sourceType: source.sourceType || 'text',
      fileName: source.fileName || 'text-input',
      sizeBytes: Number.isFinite(source.sizeBytes) ? source.sizeBytes : new Blob([text || '']).size,
      lastModified: source.lastModified || '',
      encoding: source.encoding || 'text',
      sha256: source.sha256 || '',
      hashBasis: source.hashBasis || 'input_text_utf8',
      ...(source.sheetName ? { sheetName: source.sheetName, workbook: source.workbook || null } : {}),
      ...(source.dataKind ? { dataKind: source.dataKind } : {}),
      ...(source.label ? { label: source.label } : {}),
      ...(source.origin ? { origin: source.origin, angleBasis: source.angleBasis, angleUnit: source.angleUnit,
        intensityUnit: source.intensityUnit, upstream: source.processing } : {})
    };
    this.analysisId = '';
    this.processAndRender(strict);
    this.fingerprintPromise = this.refreshFingerprint(text || '', source.sha256);
    this.updateSourceFingerprintDisplay();
  }

  tryRouteMatrixText(text, sourceName = '多列光谱矩阵', restoreInput = false, source = null) {
    if (!text || typeof XlsxReader === 'undefined' || !window.ramanStudio) return false;
    const rows = XlsxReader.parseDelimitedText(text);
    if (!XlsxReader.hasMatrixColumns(rows)) return false;
    this.dataImportId++;
    if (restoreInput) document.getElementById('rawDataInput').value = this.currentRawText;
    try {
      window.ramanStudio.loadPastedText(text, sourceName, source);
      window.ramanStudio.setWorkspaceMode('raman');
    } catch (err) {
      window.ramanStudio.showToast(`光谱导入失败：${err.message || err}`, true);
    }
    return true;
  }

  async refreshFingerprint(text, originalHash = '') {
    const requestId = (this.fingerprintRequestId || 0) + 1;
    this.fingerprintRequestId = requestId;
    try {
      const hash = originalHash || await window.ProjectArchive.sha256(text);
      if (requestId !== this.fingerprintRequestId) return;
      this.sourceMetadata.sha256 = hash;
      const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
      this.analysisId = `PV-${stamp}-${this.sourceMetadata.sha256.slice(0, 8)}`;
      if (this.parsedState?.provenance) {
        this.parsedState.provenance.source = { ...this.sourceMetadata };
        this.parsedState.provenance.analysisId = this.analysisId;
      }
      this.updateSourceFingerprintDisplay();
    } catch (e) {
      if (requestId !== this.fingerprintRequestId) return;
      this.sourceMetadata.sha256 = 'unavailable';
      this.updateSourceFingerprintDisplay();
    }
  }

  async readFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    const studio = window.ramanStudio;
    const requestId = ++this.dataImportId;
    if (files.length > 1) {
      await studio.loadFiles(files, false, {
        switchWorkspace: true,
        isCurrent: () => requestId === this.dataImportId
      });
      return;
    }
    const [file] = files;
    this.pendingFile = requestId;
    studio.showToast(`正在读取 ${file.name}…`);
    try {
      let content;
      let source;
      XlsxReader.validateFileList(files);
      const buffer = await file.arrayBuffer();
      if (/\.xlsx$/i.test(file.name)) {
        const [book, original] = await Promise.all([
          XlsxReader.parseXlsxBuffer(buffer), studio.io.describeSource(file, buffer, 'XLSX')
        ]);
        if (requestId !== this.dataImportId) return;
        const sheetName = book.sheetNames.find(name => book.sheets[name].some(row => Number.isFinite(XlsxReader.numericCell(row[0]))));
        if (!sheetName) throw new Error('工作簿没有包含有效数值的数据表。');
        const rows = book.sheets[sheetName];
        if (XlsxReader.hasMatrixColumns(rows)) {
          studio.applyWorkbook(book, file.name, sheetName, original);
          studio.setWorkspaceMode('raman');
          studio.showToast(`已导入光谱矩阵：${file.name}`);
          return;
        }
        const twoColumns = XlsxReader.buildSpectralMatrix(rows, file.name, {}, { allowRepeatedAxis: true });
        if (twoColumns.spectrumCount !== 1) throw new Error('单通道工作表须包含一列横轴和一列强度。');
        // Keep the acquisition row order, including repeated X values, for single-channel scans.
        const xRows = rows.filter(row => Number.isFinite(XlsxReader.numericCell(row[0])));
        const col = twoColumns.importDiagnostics.retainedIntensityColumns[0] - 1;
        content = xRows.map(row => XlsxReader.numericCell(row[0]) + '\t' + XlsxReader.numericCell(row[col])).join('\n');
        source = { ...original, sheetName, workbook: book.sheetDiagnostics?.[sheetName] || null };
      } else {
        const { text, encoding } = await XlsxReader.readTextFile(file, buffer);
        source = await studio.io.describeSource(file, buffer, encoding);
        if (requestId !== this.dataImportId) return;
        content = text;
        if (this.tryRouteMatrixText(content, file.name, false, source)) return;
      }

      const mult = parseFloat(document.getElementById('angleMultiplier').value);
      const parsed = DataParser.parseRawDataDetailed(content, mult);
      if (parsed.points.length === 0) throw new Error('未找到可用数据，请检查数值列和分隔符。');
      document.getElementById('rawDataInput').value = content;
      document.getElementById('presetSelector').value = '';
      this.store.setState({ currentDatasetName: file.name });
      this.ingestText(content, mult, { ...source, sourceType: 'file' }, parsed);
      studio.showToast(`已导入：${file.name}（${parsed.points.length} 个有效点）`);
    } catch (err) {
      if (requestId === this.dataImportId) {
        studio.showToast(`文件读取失败：${err.message || err}`, true);
      }
    } finally {
      if (this.pendingFile === requestId) this.pendingFile = null;
    }
  }

  updateBaselineControls(algo) {
    const badge = document.getElementById('bgStatusBadge');
    if (badge) {
      badge.textContent = algo === 'none' ? '未启用' : '已启用';
      badge.style.background = algo === 'none' ? 'rgba(148,163,184,0.2)' : 'rgba(16,185,129,0.15)';
      badge.style.color = algo === 'none' ? 'var(--text-muted)' : 'var(--success)';
    }

    document.getElementById('cfgConstant').style.display = algo === 'constant' ? 'block' : 'none';
    document.getElementById('cfgAirpls').style.display = algo === 'airpls' ? 'block' : 'none';
    document.getElementById('cfgAsls').style.display = algo === 'asls' ? 'block' : 'none';
    document.getElementById('cfgSnip').style.display = algo === 'snip' ? 'block' : 'none';
    document.getElementById('cfgRubberband').style.display = algo === 'rubberband' ? 'block' : 'none';
    document.getElementById('cfgPoly').style.display = algo === 'polynomial' ? 'block' : 'none';
    document.getElementById('cfgMovingMin').style.display = algo === 'moving_min' ? 'block' : 'none';
  }

  updateFilterControls(type) {
    const sliderLabel = document.getElementById('smoothParamLabel');
    const slider = document.getElementById('smoothSlider');
    const sliderVal = document.getElementById('smoothSliderVal');

    if (type === 'gaussian') {
      sliderLabel.textContent = '高斯 Sigma:';
      slider.min = '0.3'; slider.max = '3.0'; slider.step = '0.1'; slider.value = '1.2';
      sliderVal.textContent = '1.2';
      slider.parentElement.style.display = 'flex';
    } else if (type === 'moving_avg') {
      sliderLabel.textContent = '窗口宽度:';
      slider.min = '3'; slider.max = '9'; slider.step = '2'; slider.value = '3';
      sliderVal.textContent = '3';
      slider.parentElement.style.display = 'flex';
    } else if (type === 'sg') {
      sliderLabel.textContent = 'S-G 窗口:';
      slider.min = '5'; slider.max = '11'; slider.step = '2'; slider.value = '5';
      sliderVal.textContent = '5';
      slider.parentElement.style.display = 'flex';
    } else if (type === 'fourier') {
      sliderLabel.textContent = '保留谐波阶数:';
      slider.min = '2'; slider.max = '8'; slider.step = '1'; slider.value = '4';
      sliderVal.textContent = '4';
      slider.parentElement.style.display = 'flex';
    } else {
      slider.parentElement.style.display = 'none';
    }
  }

  applyFilterConfig() {
    const filterType = document.getElementById('filterType').value;
    const smoothVal = parseFloat(document.getElementById('smoothSlider').value);
    const enableSpline = document.getElementById('enableSpline').checked;

    const config = {
      type: filterType,
      enableInterpolation: enableSpline,
      sigma: smoothVal,
      windowSize: smoothVal,
      harmonics: smoothVal
    };

    this.chartManager.setFilterConfig(config);
  }

  processAndRender(strict = false) {
    if (!Array.isArray(this.currentRawPoints) || this.currentRawPoints.length === 0) {
      this.parsedState = null;
      this.resetDerivedDisplays();
      this.setExportAvailability(false);
      if (this.chartManager) this.chartManager.clearCharts();
      if (this.overlayManager) this.overlayManager.setData(null);
      this.updateEmptyWorkspaceVisibility();
      return;
    }

    try {
      const multiplier = parseFloat(document.getElementById('angleMultiplier').value);
      const yRaw = this.currentRawPoints.map(p => p.y);
      const xRaw = this.currentRawPoints.map(p => p.rawX);

      // 1. 8大背景基线扣除算法调度
      const bgAlgo = document.getElementById('baselineAlgo').value;
      const clampZero = document.getElementById('clampZero').checked;
      const bgOptions = {};

      if (bgAlgo === 'constant') {
        bgOptions.mode = document.getElementById('constMode').value;
        bgOptions.value = parseFloat(document.getElementById('customConstVal').value) || 0;
      } else if (bgAlgo === 'airpls') {
        const lambdaExp = parseFloat(document.getElementById('airplsLambda').value);
        bgOptions.lambda = Math.pow(10, lambdaExp);
      } else if (bgAlgo === 'asls') {
        const lambdaExp = parseFloat(document.getElementById('aslsLambda').value);
        bgOptions.lambda = Math.pow(10, lambdaExp);
        bgOptions.p = parseFloat(document.getElementById('aslsP').value);
      } else if (bgAlgo === 'snip') {
        bgOptions.clippingWindow = parseInt(document.getElementById('snipWindow').value, 10);
      } else if (bgAlgo === 'rubberband') {
        bgOptions.segments = parseInt(document.getElementById('rubberbandSeg').value, 10);
      } else if (bgAlgo === 'polynomial') {
        bgOptions.degree = parseInt(document.getElementById('polyDegree').value, 10);
      } else if (bgAlgo === 'moving_min') {
        bgOptions.windowSize = parseInt(document.getElementById('movingMinWindow').value, 10);
      }

      const baselineResult = BaselineEngine.computeBaselineAndSubtract(yRaw, xRaw, bgAlgo, bgOptions, clampZero);

      // 更新透明预处理数学卡片与实时遥测
      this.updateTransparentMathCard(bgAlgo, baselineResult);

      // 净光强数据
      const processedPoints = this.currentRawPoints.map((pt, i) => ({
        ...pt,
        sourceIndex: i,
        effectiveY: baselineResult.hasSubtracted ? baselineResult.subtracted[i] : pt.y
      }));

      // 2. 三组切片与统计计算 (含智能相位锁定)
      const finiteOr = (value, fallback) => Number.isFinite(parseFloat(value)) ? parseFloat(value) : fallback;
      const g1Start = finiteOr(document.getElementById('g1Start').value, 0);
      const g1End = finiteOr(document.getElementById('g1End').value, 36);
      const g2Start = finiteOr(document.getElementById('g2Start').value, 18);
      const g2End = finiteOr(document.getElementById('g2End').value, 54);
      const g3Start = finiteOr(document.getElementById('g3Start').value, 36);
      const g3End = finiteOr(document.getElementById('g3End').value, 72);
      const autoPhaseLock = document.getElementById('autoPhaseLock') ? document.getElementById('autoPhaseLock').checked : false;
      const analysisMode = document.getElementById('analysisMode')?.value || 'independent_cycles';

      const groupConfigs = [
        { id: 'group1', groupIndex: 0, name: `Group 1 (x: ${g1Start}~${g1End})`, start: g1Start, end: g1End, color: '#3b82f6' },
        { id: 'group2', groupIndex: 1, name: `Group 2 (x: ${g2Start}~${g2End})`, start: g2Start, end: g2End, color: '#10b981' },
        { id: 'group3', groupIndex: 2, name: `Group 3 (x: ${g3Start}~${g3End})`, start: g3Start, end: g3End, color: '#f59e0b' }
      ];

      const groups = analysisMode === 'independent_cycles'
        ? DataParser.extractIndependentCycles(processedPoints, 360, 3)
        : DataParser.extractGroups(processedPoints, groupConfigs, multiplier, autoPhaseLock);
      const angleOffset = this.calibration ? this.calibration.applyOffsetToGroups(groups) : 0;
      const activeGroups = groups.filter(g => this.analysisGroupVisibility[g.id] !== false);
      const pointsForFit = activeGroups.flatMap(g => g.points.map(p => ({
        angle: p.relAngle,
        rawX: p.rawX,
        sourceIndex: p.sourceIndex,
        y: p.y
      })));
      const fitResult = MalusFitter.fitMalusLaw(pointsForFit);
      const stats = DataParser.computeStatistics(activeGroups);
      const excludedGroups = groups.filter(g => this.analysisGroupVisibility[g.id] === false);
      const inputAudit = DataQuality.auditInput(this.currentRawPoints, multiplier);
      inputAudit.parserDiagnostics = this.parserDiagnostics;
      if (this.parserDiagnostics.unavailable) {
        inputAudit.issues.push({ severity: 'warn', text: '源归档缺少解析日志，无法核对原始导入中的拒绝行。' });
      }
      if (this.parserDiagnostics.rejectedLines > 0) {
        inputAudit.issues.push({ severity: 'warn', text: `导入时拒绝 ${this.parserDiagnostics.rejectedLines} 行；请在导入诊断中核对原因。` });
      }
      const qualityAudit = DataQuality.auditProcessing(inputAudit, baselineResult, activeGroups, fitResult, {
        autoPhaseLock,
        bgAlgo,
        clampZero,
        analysisMode,
        fitFailureReason: MalusFitter.lastFailureReason
      });
      qualityAudit.analysisGroups = activeGroups.map(g => g.name);
      qualityAudit.excludedGroups = excludedGroups.map(g => g.name);
      this.updateQualityAudit(qualityAudit);
      this.updateAnalysisParticipation(activeGroups, excludedGroups);

      this.parsedState = {
        allPoints: processedPoints,
        groups,
        activeGroups,
        stats,
        summary: stats?.summary || null,
        metadata: this.getExperimentMetadata(),
        polarFit: fitResult,
        fitResult: qualityAudit.claimLevel === 'blocked' ? null : fitResult,
        diagnosticFitResult: fitResult,
        qualityAudit,
        isReportable: qualityAudit.claimLevel !== 'blocked',
        pinnedComparisons: this.pinnedComparisons,
        provenance: {
          processedAt: new Date().toISOString(),
          appVersion: this.getAppVersion(),
          analysisId: this.analysisId,
          source: { ...this.sourceMetadata },
          parserDiagnostics: this.parserDiagnostics,
          experiment: this.getExperimentMetadata(),
          angleMultiplier: multiplier,
          angleOffsetDeg: angleOffset,
          analysisMode,
          baseline: { algorithm: bgAlgo, options: bgOptions, clampZero },
          phaseAlignment: autoPhaseLock ? 'automatic peak alignment (visualization only)' : 'off',
          analysisGroups: activeGroups.map(g => g.id),
          excludedGroups: excludedGroups.map(g => g.id),
          fitModel: 'least-squares Fourier harmonic model: A0 + A4cos(4theta) + B4sin(4theta) + A2cos(2theta) + B2sin(2theta)'
        },
        rawBaselineResult: {
          rawPoints: this.currentRawPoints,
          baseline: baselineResult.baseline,
          unboundedSubtracted: baselineResult.unboundedSubtracted || baselineResult.subtracted,
          subtracted: baselineResult.subtracted,
          hasSubtracted: baselineResult.hasSubtracted
        }
      };

      this.currentBaselineResult = baselineResult;
      this.refreshKpiRibbon(stats?.summary, this.parsedState.fitResult, baselineResult);

      // 5. 保存遥测指标至插件 Storage
      if (stats && stats.summary) {
        const reportable = qualityAudit.claimLevel !== 'blocked';
        if (!reportable) {
          this.store.saveLatestMetrics(null, null);
          ExtensionBridge.notifyStateUpdate(null, null);
          this.setBlockedDerivedDisplays();
        } else {
          this.store.saveLatestMetrics(stats.summary, fitResult);
          ExtensionBridge.notifyStateUpdate(stats.summary, fitResult);
          this.updateStatsCards(stats.summary, fitResult);
        }
        this.updateDataTable(stats.stepStats, reportable);
      }

      // 6. 渲染图表
      this.applyFilterConfig();
      this.chartManager.updateData(this.parsedState);
      if (this.overlayManager) {
        this.overlayManager.setData(this.parsedState);
      }
      if (qualityAudit.claimLevel === 'blocked') this.setBlockedDerivedDisplays();
      this.setExportAvailability(true, Boolean(stats));
      this.updateEmptyWorkspaceVisibility();
    } catch (err) {
      if (strict) throw err;
      console.error('数据处理管道异常:', err);
    }
  }

  updateTransparentMathCard(algo, baselineResult) {
    const eqDisplay = document.getElementById('mathEquationDisplay');
    const descEl = document.getElementById('mathDesc');
    const telMean = document.getElementById('telemetryBgMean');
    const telSubMax = document.getElementById('telemetrySubMax');
    const telRatio = document.getElementById('telemetryBgRatio');

    if (!eqDisplay || !descEl) return;

    const details = baselineResult.details || {};
    const tel = baselineResult.telemetry || {};

    if (algo === 'constant') {
      eqDisplay.textContent = details.dynamicEquation || 'y_sub(x) = y(x) - 7033.0';
      descEl.innerHTML = `<b>恒定偏置模型</b>：以 <i>I</i><sub>bg</sub> = ${details.bgVal || 7033} 整体平移。若该值来自 min(y)，它是数据驱动的显示基准而非独立暗场测量。`;
    } else if (algo === 'airpls') {
      eqDisplay.textContent = details.dynamicEquation || 'w_i = exp(t(y_i - z_i)/|d_|)';
      descEl.innerHTML = `<b>airPLS 自适应迭代重加权惩罚最小二乘</b>：用波谷残差的指数重加权估计平滑下包络。该算法并非对所有偏振扫描均自动适用；请比较未扣除、暗场扣除与参数扰动后的结论。`;
    } else if (algo === 'asls') {
      eqDisplay.textContent = details.dynamicEquation || 'min_z [ Σ w_i(y_i - z_i)² + λ Σ (Δ² z_i)² ]';
      descEl.innerHTML = `<b>AsLS非对称重加权最小二乘</b>（Eilers-Boelens光谱经典）：采用二阶差分平滑约束 (λ=10<sup>${details.lambdaLog10 || 4}</sup>)，波谷赋权 ${(1 - (details.p || 0.01)).toFixed(2)}，波峰赋权 ${details.p || 0.01}，自适应贴合基底。`;
    } else if (algo === 'snip') {
      eqDisplay.textContent = details.dynamicEquation || 'z_i = min(z_i, (z_{i-p} + z_{i+p})/2)';
      descEl.innerHTML = `<b>SNIP 敏感非线性迭代峰值剪切法</b>（Ryan 1988 核物理与高分辨光谱经典）：利用连续递增可变宽度三角几何核递归剥离偏振四瓣峰，保留宽泛本底漫反射。`;
    } else if (algo === 'rubberband') {
      eqDisplay.textContent = details.dynamicEquation || 'z(x) = ElasticConvexHull(y(x))';
      descEl.innerHTML = `<b>Rubberband 橡皮筋下包络凸包法</b>：沿测量信号下边界拉伸弹性多边形凸包，连接局部极小值节点构建下包络基线。`;
    } else if (algo === 'polynomial') {
      eqDisplay.textContent = details.dynamicEquation || 'z(x) = c₂x² + c₁x + c₀';
      descEl.innerHTML = `<b>多项式拟合基线模型</b>：采用 ${details.degree || 2} 阶多项式正规方程最小二乘求解，拟合低频宏观背景弯曲与弧形漂移。`;
    } else if (algo === 'linear') {
      eqDisplay.textContent = details.dynamicEquation || 'z(x) = k·x + b';
      descEl.innerHTML = `<b>线性漂移基线模型</b>：斜率 k = ${details.slope || 0} Counts/步，总漂移量 Δz = ${details.totalDrift || 0} Counts。消除光源功率单调衰减或探测器升温效应。`;
    } else if (algo === 'moving_min') {
      eqDisplay.textContent = details.dynamicEquation || 'z(x) = MovingMin(y(x))';
      descEl.innerHTML = `<b>滑动极小值形态学滤波</b>：在局部宽度 W = ${details.windowSize || 9} 的滑动窗口内追踪极小值下包络并平滑。`;
    } else {
      eqDisplay.textContent = 'y_sub(x) = y(x)  [保留原始测量数据]';
      descEl.innerHTML = `<b>原始直通模式</b>：不执行背景基线扣除，直接进行分组与拟合。`;
    }

    if (telMean) telMean.textContent = tel.bgMean !== undefined ? tel.bgMean : '-';
    if (telSubMax) telSubMax.textContent = tel.subMax !== undefined ? tel.subMax : '-';
    if (telRatio) telRatio.textContent = tel.bgRatioPercent !== undefined ? `${tel.bgRatioPercent}%` : '-';
  }

  updateQualityAudit(audit) {
    const output = document.getElementById('qualityAudit');
    const badge = document.getElementById('qualityBadge');
    if (output) output.textContent = DataQuality.format(audit);
    if (!badge) return;
    const map = {
      supported: ['可用于描述', 'rgba(16,185,129,.15)', 'var(--success)'],
      qualified: ['限条件解释', 'rgba(245,158,11,.15)', '#b45309'],
      blocked: ['阻止结论', 'rgba(239,68,68,.15)', '#b91c1c']
    };
    const style = map[audit.claimLevel] || map.qualified;
    const link = document.getElementById('singleQualityLink');
    link.hidden = !this.currentRawPoints.length;
    link.textContent = style[0] + ' · ' + this.currentRawPoints.length + ' 点 · ' +
      document.getElementById('angleMultiplier').value + '×';
    link.dataset.level = audit.claimLevel;
    link.title = '查看数据质量与参与分析的分组';
    link.onclick = () => {
      const pane = output.closest('[role=tabpanel]');
      if (pane) document.querySelector('[aria-controls="' + pane.id + '"]')?.click();
      for (let node=output.parentElement; node; node=node.parentElement) if (node.tagName==='DETAILS') node.open=true;
      output.scrollIntoView({block:'center'});
    };
    badge.textContent = style[0]; badge.style.background = style[1]; badge.style.color = style[2];
  }

  updateAnalysisParticipation(activeGroups = [], excludedGroups = []) {
    const output = document.getElementById('analysisParticipation');
    if (!output) return;
    const active = activeGroups.length ? activeGroups.map(g => g.name).join('、') : '无';
    const excluded = excludedGroups.length ? `；已排除：${excludedGroups.map(g => g.name).join('、')}` : '';
    output.textContent = `参与分析：${active}${excluded}`;
  }

  restoreAllAnalysisGroups() {
    this.analysisGroupVisibility = { group1: true, group2: true, group3: true };
    this.chartManager.setGroupVisibility(this.analysisGroupVisibility);
    this.processAndRender();
  }

  getSingleAngleOffset() {
    return this.calibration ? this.calibration.getAngleOffset() : 0;
  }

  setSingleAngleOffset(rawDeg) {
    this.calibration?.setAngleOffset(rawDeg);
  }

  applyTheme(theme) {
    document.body.dataset.theme = theme;
    const toggle = document.getElementById('themeToggle');
    toggle.innerHTML = theme === 'dark'
      ? '<svg class="ui-icon" aria-hidden="true"><use href="#i-sun"/></svg>亮色模式'
      : '<svg class="ui-icon" aria-hidden="true"><use href="#i-moon"/></svg>暗色模式';
    const journalTheme = theme === 'dark' ? 'dark_lab' : 'nature';
    document.getElementById('journalTheme').value = journalTheme;
    this.chartManager.setJournalTheme(journalTheme);
    this.overlayManager?.setTheme(journalTheme);
    window.workspaceRouter.notifyThemeChange(theme);
  }

  getAppVersion() {
    return globalThis.chrome?.runtime?.getManifest?.()?.version || window.POLARISVIEW_VERSION;
  }

  getSourceLabel() {
    const source = this.sourceMetadata;
    const tag = { simulation: '模拟数据', derived: '光谱峰提取', measured: '实测数据' }[source.dataKind];
    const name = source.label || source.fileName || source.sourceType;
    return tag ? tag + ' · ' + name : name;
  }

  activateWorkspace() {
    const state = this.parsedState;
    this.refreshKpiRibbon(state?.summary, state?.fitResult, this.currentBaselineResult);
    requestAnimationFrame(() => {
      if (window.workspaceRouter.mode === 'single') {
        this.chartManager?.resize();
        this.overlayManager?.resize();
      }
    });
  }

  prepareSeriesTransfer(payload) {
    if (payload.type !== 'series' || !Array.isArray(payload.rows) || payload.rows.length < 3 ||
        payload.rows.some(row => !Array.isArray(row) || row.length !== 2 || !row.every(Number.isFinite))) {
      throw new Error('交接需要至少 3 行有效的角度与强度数据。');
    }
    if (payload.provenance?.angleUnit !== 'deg' || payload.provenance?.angleBasis !== 'optical') {
      throw new Error('交接数据应使用光学角（°）。');
    }
    const text = DataParser.stringifyData(payload.rows.map(([rawX, y]) => ({ rawX, y })));
    const parsed = DataParser.parseRawDataDetailed(text, 1);
    const source = { ...structuredClone(payload.provenance), label: payload.label, encoding: 'UTF-8' };
    const currentPoints = this.currentRawPoints;
    const hasData = Boolean(currentPoints.length || document.getElementById('rawDataInput').value.trim());
    const kind = { simulation: '模拟', measured: '实测', derived: '光谱峰提取' }[source.dataKind];
    const [first, last] = [payload.rows[0][0], payload.rows.at(-1)[0]];
    const targetView = payload.targetView === 'overlay' ? 'overlay' : 'polar';
    return {
      confirm: hasData,
      title: '将数据发送至单通道偏振',
      summary: [
        kind + ' · ' + payload.label,
        payload.rows.length + ' 点 · 光学角 ' + first.toFixed(2) + '° → ' + last.toFixed(2) + '° · 角度倍率 1×',
        '强度单位：' + source.intensityUnit,
        '确认后替换当前单通道数据，并沿用工作区现有分析设置。',
        targetView === 'overlay' ? '将打开显微图叠加。请核对底图对应的样品。' : ''
      ].filter(Boolean).join('\n'),
      commit: () => {
        if (this.currentRawPoints !== currentPoints) throw new Error('单通道数据已更新，请重新发起交接。');
        this.acceptSeriesTransfer(text, parsed, source);
        if (['raman', 'matrix'].includes(source.origin)) {
          window.ProjectArchive?.attachSingleResult(this.currentRawPoints);
        }
      },
      after: () => this.switchToView(targetView),
      message: '已导入 ' + payload.rows.length + ' 点 · ' + kind + ' · 光学角（°，1×）' +
        (targetView === 'overlay' ? ' · 请核对样品底图' : '')
    };
  }

  acceptSeriesTransfer(text, parsed, source) {
    const input = document.getElementById('rawDataInput');
    const multiplier = document.getElementById('angleMultiplier');
    const preset = document.getElementById('presetSelector');
    const previous = {
      text: this.currentRawText, points: this.currentRawPoints, diagnostics: this.parserDiagnostics,
      source: this.sourceMetadata, analysisId: this.analysisId, presetKey: this.currentPresetKey,
      input: input.value, multiplier: multiplier.value, preset: preset.value
    };
    input.value = text;
    multiplier.value = '1';
    preset.value = '';
    this.currentPresetKey = null;
    try {
      this.ingestText(text, 1, source, parsed, true);
      this.store.setState({ currentDatasetName: source.label });
    } catch (err) {
      input.value = previous.input;
      multiplier.value = previous.multiplier;
      preset.value = previous.preset;
      this.currentPresetKey = previous.presetKey;
      this.currentRawText = previous.text;
      this.currentRawPoints = previous.points;
      this.parserDiagnostics = previous.diagnostics;
      this.sourceMetadata = previous.source;
      this.analysisId = previous.analysisId;
      this.processAndRender();
      this.updateSourceFingerprintDisplay();
      throw new Error('应用失败，已恢复原有数据。', { cause: err });
    }
  }

  getExperimentMetadata() {
    const value = id => document.getElementById(id)?.value?.trim() || '';
    return {
      sampleId: value('metaSampleId'),
      instrument: value('metaInstrument'),
      wavelengthNm: value('metaWavelength'),
      exposureMs: value('metaExposure'),
      gain: value('metaGain'),
      operator: value('metaOperator'),
      notes: value('metaNotes')
    };
  }

  updateSourceFingerprintDisplay() {
    const output = document.getElementById('sourceFingerprint');
    const indicator = document.getElementById('workspaceDatasetSource');
    indicator.textContent = this.currentRawPoints.length ? this.getSourceLabel() : '';
    indicator.title = indicator.textContent;
    if (!this.currentRawPoints.length) document.getElementById('singleQualityLink').hidden = true;
    indicator.hidden = !indicator.textContent;
    if (!output) return;
    if (this.sourceMetadata.sourceType === 'empty') {
      output.textContent = '尚未导入数据。';
      return;
    }
    const hash = this.sourceMetadata.sha256 && this.sourceMetadata.sha256 !== 'unavailable'
      ? `${this.sourceMetadata.sha256.slice(0, 16)}…`
      : '计算中/不可用';
    output.textContent = `来源：${this.getSourceLabel()}｜编码：${this.sourceMetadata.encoding || '-'}｜SHA-256：${hash}｜Analysis ID：${this.analysisId || '生成中'}`;
  }

  setExportAvailability(enabled, hasStatistics = enabled) {
    ['btnExportCsv', 'btnExportXlsx', 'btnExportRecipe'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = !enabled;
    });
    ['btnGenerateReport', 'btnExportPng', 'btnExportSvg', 'btnOverlayExportPng', 'btnPinCompareCurve'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = !hasStatistics;
    });
  }

  pinCurrentComparisonCurve() {
    const state = this.parsedState;
    if (!state?.fitResult?.denseFitCurve) return;
    const colors = ['#0891b2', '#db2777', '#65a30d'];
    const idx = this.pinnedComparisons.length;
    if (idx >= 3) this.pinnedComparisons.shift();
    const labelBase = this.sourceMetadata?.label || this.sourceMetadata?.fileName || `批次 #${idx + 1}`;
    const shortLabel = labelBase.length > 22 ? `${labelBase.slice(0, 20)}…` : labelBase;
    const tMax = state.fitResult.params?.thetaMax ?? state.fitResult.params?.theta0 ?? '--';
    this.pinnedComparisons.push({
      name: `对比: ${shortLabel} (θmax=${tMax}°)`,
      color: colors.find(color => !this.pinnedComparisons.some(item=>item.color===color)) || colors[0],
      fitCurve: state.fitResult.denseFitCurve.map(pt => [pt[0], pt[1]])
    });
    this.syncComparisonUi();
    if (this.parsedState) {
      this.parsedState.pinnedComparisons = this.pinnedComparisons;
      this.chartManager?.updateData(this.parsedState);
    }
  }

  clearComparisonCurves() {
    this.pinnedComparisons = [];
    this.syncComparisonUi();
    if (this.parsedState) {
      this.parsedState.pinnedComparisons = [];
      this.chartManager?.updateData(this.parsedState);
    }
  }

  syncComparisonUi() {
    const btnClear = document.getElementById('btnClearCompareCurves');
    const countEl = document.getElementById('compareCurveCount');
    document.getElementById('singlePinnedList').replaceChildren(...this.pinnedComparisons.map((entry,i) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.title = '移除 ' + entry.name;
      chip.textContent = entry.name.replace(/^对比: /,'') + ' ×';
      chip.className = 'btn btn-secondary btn-xs';
      chip.style.borderLeft = '4px solid ' + entry.color;
      chip.onclick = () => {
        this.pinnedComparisons.splice(i,1);
        this.syncComparisonUi();
        if (this.parsedState) {
          this.parsedState.pinnedComparisons = this.pinnedComparisons;
          this.chartManager.updateData(this.parsedState);
        }
      };
      return chip;
    }));
    if (countEl) countEl.textContent = String(this.pinnedComparisons.length);
    if (btnClear) btnClear.style.display = this.pinnedComparisons.length > 0 ? 'inline-flex' : 'none';
  }

  refreshKpiRibbon(summary, fit, baseline) {
    if (window.workspaceRouter.mode !== 'single') return;
    const p = fit?.params;
    const bg = summary && baseline?.telemetry;
    const values = {
      Dolp: summary && (p?.dolpPercent ?? summary.dolpEmpiricalPercent) + '%',
      ER: summary?.extinctionRatio, Modulation: summary && summary.modulationPercent + '%',
      Theta: p && (p.thetaMax !== undefined ? `${p.thetaMax}° (拟合)` : `${p.theta0}°`), R2: p && p.rSquaredPercent + '%', Rmse: p?.rmse,
      Bg: bg && bg.bgMean + ' (' + bg.bgRatioPercent + '%)'
    };
    const ribbonThetaEl = document.getElementById('ribbonTheta');
    if (ribbonThetaEl) {
      ribbonThetaEl.title = (p && this.parsedState?.isReportable !== false)
        ? `拟合峰值角 θmax (主值): ${p.thetaMax ?? p.theta0}° | 快轴初始角 θ₀: ${p.theta0}° | 离散实测极值 (仅供参考): ${summary?.maxAngle ?? '--'}°`
        : '';
    }
    for (const [key, value] of Object.entries(values)) {
      document.getElementById('ribbon' + key).textContent = this.parsedState?.isReportable === false
        ? '不可报告' : (value ?? '—');
    }
  }

  resetDerivedDisplays(label = '—') {
    this.refreshKpiRibbon();
    ['statDolp', 'statExtinctionRatio', 'statExtinctionDB', 'statModulation', 'fitTheta0', 'fitRSquared', 'fitRetardance', 'fitRmse']
      .forEach(id => { const el = document.getElementById(id); if (el) el.textContent = label; });
    const thetaRef = document.getElementById('fitThetaMeasuredRef');
    if (thetaRef) thetaRef.textContent = '实测极值参考: —';
    const tbody = document.getElementById('dataTableBody');
    if (tbody) tbody.innerHTML = '';
  }

  setBlockedDerivedDisplays() {
    ['statDolp', 'statExtinctionRatio', 'statExtinctionDB', 'statModulation', 'fitTheta0', 'fitRSquared', 'fitRetardance', 'fitRmse']
      .forEach(id => { const el = document.getElementById(id); if (el) el.textContent = '不可报告'; });
    const thetaRef = document.getElementById('fitThetaMeasuredRef');
    if (thetaRef) thetaRef.textContent = '实测极值参考: 不可报告';
  }

  generateReport() { return this.exporter?.generateReport(); }
  exportImage(format = 'png') { return this.exporter?.exportImage(format); }
  exportAnalysisRecipe() { return this.exporter?.exportAnalysisRecipe(); }

  updateStatsCards(summary, fitResult) {
    if (!summary) return;

    // 2. 更新面板内详细参数卡片 (含 DoLP)
    const elDolp = document.getElementById('statDolp');
    const elER = document.getElementById('statExtinctionRatio');
    const elDB = document.getElementById('statExtinctionDB');
    const elMod = document.getElementById('statModulation');

    if (elDolp) elDolp.textContent = fitResult ? `${fitResult.params.dolpPercent}%` : `${summary.dolpEmpiricalPercent}%`;
    if (elER) elER.textContent = summary.extinctionRatio;
    if (elDB) elDB.textContent = `${summary.extinctionRatioDB} dB`;
    if (elMod) elMod.textContent = `${summary.modulationPercent}%`;

    if (fitResult) {
      const p = fitResult.params;
      const elTheta = document.getElementById('fitTheta0');
      const elR2 = document.getElementById('fitRSquared');
      const elDelta = document.getElementById('fitRetardance');
      const elRmse = document.getElementById('fitRmse');

      if (elTheta) elTheta.textContent = p.thetaMax !== undefined ? `${p.thetaMax}° (θ₀=${p.theta0}°)` : `${p.theta0}°`;
      const elThetaRef = document.getElementById('fitThetaMeasuredRef');
      if (elThetaRef) elThetaRef.textContent = `实测极值参考: ${summary.maxAngle ?? '—'}° (仅供参考)`;
      if (elR2) elR2.textContent = `${p.rSquaredPercent}%`;
      if (elDelta) elDelta.textContent = `${p.retardanceError}°`;
      if (elRmse) elRmse.textContent = p.rmse;
    }
  }

  updateDataTable(stepStats, reportable = true) {
    const tbody = document.getElementById('dataTableBody');
    if (!tbody || !Array.isArray(stepStats)) return;

    tbody.innerHTML = '';
    stepStats.forEach(st => {
      const tr = document.createElement('tr');
      const gVals = st.values || [];
      tr.innerHTML = `
        <td>${st.relAngle}°</td>
        <td>${gVals[0] !== undefined ? gVals[0] : '-'}</td>
        <td>${gVals[1] !== undefined ? gVals[1] : '-'}</td>
        <td>${gVals[2] !== undefined ? gVals[2] : '-'}</td>
        <td style="color:#ef4444;font-weight:600;">${reportable ? st.mean : '不可报告'}</td>
        <td>${reportable ? `±${st.sd}` : '不可报告'}</td>
        <td>${!reportable ? '不可报告' : (st.se === null ? 'N/A' : `±${st.se}`)}</td>
        <td>${reportable ? `${st.rsd}%` : '不可报告'}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  exportCsv() { return this.exporter?.exportCsv(); }
  exportXlsx() { return this.exporter?.exportXlsx(); }
}

document.addEventListener('DOMContentLoaded', () => {
  const app = window.app = new PolarizationApp();
  const router = window.workspaceRouter;
  router.registerModule('single', {
    onActivate: () => app.activateWorkspace(),
    prepareTransfer: payload => app.prepareSeriesTransfer(payload)
  });
  router.start();
  app.store.ready.then(() => {
    if (!app.store.themeChanged) app.applyTheme(app.store.getState().theme);
  });
  // Compatibility with links produced by the former standalone Raman page.
  const params = new URLSearchParams(location.search);
  if (params.get('import') !== 'raman') return;
  try {
    const raw = localStorage.getItem('polarisview_raman_handoff');
    if (!raw) return;
    const payload = JSON.parse(raw);
    const rows = DataParser.parseRawData(payload.data, Number(payload.multiplier || 2)).map(p => [p.angle, p.y]);
    router.transfer('single', {
      type: 'series', rows, label: payload.name || 'Raman 峰提取数据',
      provenance: { sourceType: 'raman_studio', fileName: payload.name, origin: 'raman',
        dataKind: 'derived', angleBasis: 'optical', angleUnit: 'deg', intensityUnit: 'a.u.',
        processing: { legacyAngleMultiplier: Number(payload.multiplier || 2) } }
    }, () => {
      if (localStorage.getItem('polarisview_raman_handoff') === raw) localStorage.removeItem('polarisview_raman_handoff');
      const url = new URL(location.href);
      url.searchParams.delete('import');
      history.replaceState(null, '', url);
    });
  } catch (_) {
    router.announce('旧版 Raman 交接数据无法读取。', true);
  }
});
