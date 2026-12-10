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
      ExtensionBridge.checkPendingClipboard((clipboardText) => {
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
      window.addEventListener('resize', () => {
        if (this.overlayManager) this.overlayManager.resize();
      });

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

    // 单通道偏振零位角矫正 Δθ
    const singleAngleOffset = document.getElementById('singleAngleOffset');
    const singleRangeAngleOffset = document.getElementById('singleRangeAngleOffset');
    singleRangeAngleOffset?.addEventListener('input', (e) => this.setSingleAngleOffset(parseFloat(e.target.value)));
    singleAngleOffset?.addEventListener('change', (e) => this.setSingleAngleOffset(parseFloat(e.target.value)));
    document.querySelectorAll('[data-single-angle-preset]').forEach(btn => {
      btn.addEventListener('click', () => this.setSingleAngleOffset(parseFloat(btn.dataset.singleAnglePreset)));
    });
    document.getElementById('btnSingleZeroToFit')?.addEventListener('click', () => {
      const theta0 = parseFloat(this.parsedState?.fitResult?.params?.theta0);
      if (!Number.isFinite(theta0)) return;
      const cur = this.getSingleAngleOffset();
      let next = cur - theta0;
      next = ((((next + 180) % 360) + 360) % 360) - 180;
      if (next <= -180) next += 360;
      this.setSingleAngleOffset(Number(next.toFixed(1)));
    });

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
      smoothSlider.addEventListener('input', (e) => {
        if (smoothSliderVal) smoothSliderVal.textContent = e.target.value;
        this.applyFilterConfig();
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

    // 报告生成
    const btnGenerateReport = document.getElementById('btnGenerateReport');
    if (btnGenerateReport) {
      btnGenerateReport.addEventListener('click', () => {
        const appState = {
          ...this.parsedState,
          config: {
            bgAlgo: document.getElementById('baselineAlgo').value,
            filterType: document.getElementById('filterType').value,
            filterConfig: this.chartManager ? { ...this.chartManager.filterConfig } : undefined
          }
        };
        ReportEngine.generateAndOpenReport(appState);
      });
    }

    // 导出操作
    const btnExportPng = document.getElementById('btnExportPng');
    const btnExportSvg = document.getElementById('btnExportSvg');
    const btnExportCsv = document.getElementById('btnExportCsv');
    const btnExportXlsx = document.getElementById('btnExportXlsx');

    if (btnExportPng) {
      btnExportPng.addEventListener('click', () => {
        if (this.activeView === 'overlay' && this.overlayManager) {
          this.overlayManager.exportOverlayImage({ format: 'png', scale: 3 });
        } else {
          this.chartManager.exportImage(this.activeView, 'png', 3);
        }
      });
    }

    if (btnExportSvg) {
      btnExportSvg.addEventListener('click', () => {
        if (this.activeView === 'overlay' && this.overlayManager) {
          this.overlayManager.exportOverlayImage({ format: 'png', scale: 3 });
        } else {
          this.chartManager.exportImage(this.activeView, 'svg');
        }
      });
    }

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

    ['metaSampleId', 'metaInstrument', 'metaWavelength', 'metaExposure', 'metaGain', 'metaOperator', 'metaNotes'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', () => this.processAndRender());
    });

    const btnExportRecipe = document.getElementById('btnExportRecipe');
    if (btnExportRecipe) btnExportRecipe.addEventListener('click', () => this.exportAnalysisRecipe());

    // 绑定样品光学图像叠加交互事件
    this.bindOverlayEvents();
  }

  showOverlayLiveHud(msg) {
    if (this.activeView !== 'overlay') return;
    const pill = document.getElementById('overlayLiveHudPill');
    if (!pill) return;
    pill.textContent = msg;
    pill.style.display = 'block';
    pill.style.opacity = '1';
    if (this._overlayLiveHudTimer) clearTimeout(this._overlayLiveHudTimer);
    this._overlayLiveHudTimer = setTimeout(() => {
      pill.style.opacity = '0';
      setTimeout(() => {
        if (pill.style.opacity === '0') pill.style.display = 'none';
      }, 220);
    }, 1150);
  }

  showOverlayToast(msg) {
    if (this.activeView !== 'overlay') {
      const step1Badge = document.getElementById('step1OptStatusBadge');
      if (step1Badge) {
        if (!this._step1BadgeRestoreState) {
          this._step1BadgeRestoreState = {
            text: step1Badge.textContent,
            className: step1Badge.className
          };
        }
        step1Badge.textContent = msg;
        step1Badge.className = 'badge badge-primary';
        if (this._step1BadgeToastTimer) clearTimeout(this._step1BadgeToastTimer);
        this._step1BadgeToastTimer = setTimeout(() => {
          if (this._step1BadgeRestoreState) {
            step1Badge.textContent = this._step1BadgeRestoreState.text;
            step1Badge.className = this._step1BadgeRestoreState.className;
            this._step1BadgeRestoreState = null;
          }
        }, 3200);
      }
      return;
    }

    const toast = document.getElementById('overlayToast');
    const toastText = document.getElementById('overlayToastText');
    if (!toast || !toastText) return;
    toastText.textContent = msg;
    toast.style.display = 'block';
    toast.style.opacity = '1';
    if (this._overlayToastTimer) clearTimeout(this._overlayToastTimer);
    this._overlayToastTimer = setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => { toast.style.display = 'none'; }, 350);
    }, 3200);
  }

  buildPastedImageName(mimeType = 'image/png') {
    const rawExt = (mimeType && mimeType.split('/')[1]) || 'png';
    const ext = rawExt.split('+')[0].replace(/[^a-z0-9]/gi, '') || 'png';
    const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
    return `pasted_optical_${stamp}.${ext}`;
  }

  dataUrlToImageFile(dataUrl) {
    if (!dataUrl || typeof dataUrl !== 'string') return null;
    const match = dataUrl.trim().match(/^data:(image\/[a-z0-9+.-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) return null;
    try {
      const mime = match[1].toLowerCase();
      const binary = atob(match[2].replace(/\s+/g, ''));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new File([bytes], this.buildPastedImageName(mime), { type: mime });
    } catch {
      return null;
    }
  }

  extractDataUrlFromHtmlOrText(htmlText, plainText) {
    if (htmlText) {
      const imgMatch = htmlText.match(/<img[^>]+src=["'](data:image\/[^"']+)["']/i);
      if (imgMatch && imgMatch[1]) {
        const file = this.dataUrlToImageFile(imgMatch[1]);
        if (file) return file;
      }
    }
    if (plainText && /^data:image\//i.test(plainText.trim())) {
      return this.dataUrlToImageFile(plainText.trim());
    }
    return null;
  }

  importOpticalImageFile(file, actionLabel = '导入') {
    if (!file || !this.overlayManager) return false;
    const started = this.overlayManager.loadImageFromFile(file);
    if (!started) return false;
    this._step1BadgeRestoreState = null;
    this.switchToView('overlay');
    const displayName = file.name || '剪贴板光学图';
    this.showOverlayToast(`已${actionLabel}光学照片: ${displayName}，已自动切换至叠加视图`);
    return true;
  }

  extractImageFileFromClipboard(clipboardData) {
    if (!clipboardData) return null;

    let rawFile = null;
    if (clipboardData.items && clipboardData.items.length > 0) {
      for (const item of clipboardData.items) {
        if (item.kind === 'file' && item.type && item.type.startsWith('image/')) {
          rawFile = item.getAsFile();
          if (rawFile) break;
        }
      }
    }

    if (!rawFile && clipboardData.files && clipboardData.files.length > 0) {
      for (const file of clipboardData.files) {
        const isImg = (file.type && file.type.startsWith('image/')) ||
          /\.(png|jpe?g|webp|bmp|gif|svg|tif|tiff)$/i.test(file.name || '');
        if (isImg) {
          rawFile = file;
          break;
        }
      }
    }

    if (rawFile) {
      // 截图粘贴通常没有文件名或统一为 image.png，生成带时间戳的可读文件名
      if (!rawFile.name || rawFile.name === 'image.png') {
        const mime = rawFile.type || 'image/png';
        return new File([rawFile], this.buildPastedImageName(mime), {
          type: mime,
          lastModified: rawFile.lastModified || Date.now()
        });
      }
      return rawFile;
    }

    const htmlText = clipboardData.getData ? clipboardData.getData('text/html') : '';
    const plainText = clipboardData.getData ? clipboardData.getData('text/plain') : '';
    return this.extractDataUrlFromHtmlOrText(htmlText, plainText);
  }

  async pasteImageFromClipboardApi() {
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      this.showOverlayToast('当前环境不支持按钮读取剪贴板，请直接按 Ctrl+V (或 Cmd+V) 粘贴图片');
      return;
    }
    try {
      const clipboardItems = await navigator.clipboard.read();
      for (const item of clipboardItems) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const file = new File([blob], this.buildPastedImageName(imageType), { type: imageType });
          this.importOpticalImageFile(file, '粘贴');
          return;
        }
        const htmlText = item.types.includes('text/html') ? await (await item.getType('text/html')).text() : '';
        const plainText = item.types.includes('text/plain') ? await (await item.getType('text/plain')).text() : '';
        const dataUrlFile = this.extractDataUrlFromHtmlOrText(htmlText, plainText);
        if (dataUrlFile) {
          this.importOpticalImageFile(dataUrlFile, '粘贴');
          return;
        }
      }
      this.showOverlayToast('剪贴板中未检测到图片，请先截图或复制光学照片后再粘贴');
    } catch {
      this.showOverlayToast('无法读取剪贴板权限，请直接按 Ctrl+V (或 Cmd+V) 粘贴图片');
    }
  }

  updateEmptyWorkspaceVisibility() {
    const empty = document.getElementById('emptyWorkspaceState');
    if (!empty) return;
    const hasData = Array.isArray(this.currentRawPoints) && this.currentRawPoints.length > 0;
    // 在「样品叠加」视图下允许先粘贴/导入光学显微图，不遮挡画布工作区
    empty.style.display = (!hasData && this.activeView !== 'overlay') ? 'flex' : 'none';
  }

  updateOverlayEmptyPrompt(state = null) {
    const promptEl = document.getElementById('overlayEmptyPrompt');
    if (!promptEl) return;
    const hasImage = state ? state.hasImage : Boolean(this.overlayManager?.image);
    const hasPolarData = state ? state.hasPolarData : Boolean(this.overlayManager?.polarData);
    promptEl.style.display = (!hasImage && !hasPolarData) ? 'flex' : 'none';
  }

  bindOverlayEvents() {
    if (this.overlayManager) {
      this.overlayManager.onImageDropped = (file) => this.importOpticalImageFile(file, '拖入');
      this.overlayManager.onRenderStateChange = (state) => this.updateOverlayEmptyPrompt(state);
    }

    // 1. 光学图片导入与清除 (主舞台浮动栏)
    const overlayImgInput = document.getElementById('overlayImageInput');
    if (overlayImgInput) {
      overlayImgInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          this.importOpticalImageFile(e.target.files[0], '导入');
          e.target.value = '';
        }
      });
    }

    // 1.0 支持全局 Ctrl+V / Cmd+V 粘贴光学图片，以及按钮触发剪贴板读取
    document.addEventListener('paste', (e) => {
      const clipboardData = e.clipboardData;
      if (!clipboardData) return;

      const imageFile = this.extractImageFileFromClipboard(clipboardData);
      if (!imageFile) return;

      // 若焦点位于文本输入区或数据表格且剪贴板同时包含纯文本（如 Excel 复制），保留文本粘贴
      const activeEl = (document.activeElement && document.activeElement !== document.body)
        ? document.activeElement
        : (e.target instanceof Element ? e.target : null);
      const isTextEditable = Boolean(
        activeEl && (
          activeEl.tagName === 'TEXTAREA' ||
          (activeEl.tagName === 'INPUT' && !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'range', 'color'].includes((activeEl.type || '').toLowerCase())) ||
          activeEl.isContentEditable ||
          activeEl.closest?.('#dataTableContainer')
        )
      );
      const hasPlainText = Boolean(clipboardData.getData('text/plain')?.trim());
      if (isTextEditable && hasPlainText) return;

      e.preventDefault();
      this.importOpticalImageFile(imageFile, '粘贴');
    });

    const btnOverlayPaste = document.getElementById('btnOverlayPasteImg');
    if (btnOverlayPaste) {
      btnOverlayPaste.addEventListener('click', () => this.pasteImageFromClipboardApi());
    }

    const btnStep1Paste = document.getElementById('btnStep1PasteImg');
    if (btnStep1Paste) {
      btnStep1Paste.addEventListener('click', () => this.pasteImageFromClipboardApi());
    }

    const btnEmptyOverlayPaste = document.getElementById('btnEmptyOverlayPaste');
    if (btnEmptyOverlayPaste) {
      btnEmptyOverlayPaste.addEventListener('click', () => this.pasteImageFromClipboardApi());
    }

    const btnEmptyOverlaySample = document.getElementById('btnEmptyOverlaySample');
    if (btnEmptyOverlaySample) {
      btnEmptyOverlaySample.addEventListener('click', () => {
        const presetKey = document.getElementById('presetSelector')?.value || this.currentPresetKey || 'real_pol';
        this.overlayManager?.loadPresetBundle(presetKey, null, true);
        this.showOverlayToast('已载入预设显微光学底图');
      });
    }

    // 1.1 步骤 1 (数据录入区) 样品光学照片联动
    const step1UploadZone = document.getElementById('step1OptUploadZone');
    const step1FileInput = document.getElementById('step1OptFileInput');
    if (step1UploadZone && step1FileInput) {
      step1UploadZone.addEventListener('click', () => step1FileInput.click());
      step1UploadZone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          step1FileInput.click();
        }
      });
      step1UploadZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        step1UploadZone.classList.add('dragover');
      });
      step1UploadZone.addEventListener('dragleave', () => step1UploadZone.classList.remove('dragover'));
      step1UploadZone.addEventListener('drop', (e) => {
        e.preventDefault();
        step1UploadZone.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          this.importOpticalImageFile(e.dataTransfer.files[0], '导入');
        }
      });
      step1FileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          this.importOpticalImageFile(e.target.files[0], '导入');
          e.target.value = '';
        }
      });
    }

    // 步骤 1 预览卡片支持直接拖入新图片替换、直达主视图与更换照片
    const step1PreviewCard = document.getElementById('step1OptPreviewCard');
    if (step1PreviewCard) {
      step1PreviewCard.addEventListener('dragover', (e) => {
        e.preventDefault();
        step1PreviewCard.classList.add('dragover');
      });
      step1PreviewCard.addEventListener('dragleave', () => step1PreviewCard.classList.remove('dragover'));
      step1PreviewCard.addEventListener('drop', (e) => {
        e.preventDefault();
        step1PreviewCard.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          this.importOpticalImageFile(e.dataTransfer.files[0], '导入');
        }
      });
    }

    const btnStep1View = document.getElementById('btnStep1ViewOverlay');
    if (btnStep1View) {
      btnStep1View.addEventListener('click', () => {
        this.switchToView('overlay');
      });
    }

    const btnStep1Replace = document.getElementById('btnStep1ReplaceImg');
    if (btnStep1Replace && step1FileInput) {
      btnStep1Replace.addEventListener('click', () => {
        step1FileInput.click();
      });
    }

    const btnStep1Preset = document.getElementById('btnStep1LoadPresetImg');
    if (btnStep1Preset) {
      btnStep1Preset.addEventListener('click', () => {
        const presetKey = document.getElementById('presetSelector')?.value || this.currentPresetKey || 'real_pol';
        this.overlayManager?.loadPresetBundle(presetKey, null, true);
        this.switchToView('overlay');
        this.showOverlayToast(`已联动载入预设样品显微照片套件 [${presetKey}]`);
      });
    }

    const btnStep1Clear = document.getElementById('btnStep1ClearImg');
    if (btnStep1Clear) {
      btnStep1Clear.addEventListener('click', () => {
        this.overlayManager?.clearImage();
      });
    }

    // 1.2 预设样品图与清除 (主舞台悬浮栏)
    const btnSample = document.getElementById('btnOverlaySampleImg');
    if (btnSample) {
      btnSample.addEventListener('click', () => {
        const presetKey = document.getElementById('presetSelector')?.value || this.currentPresetKey || 'real_pol';
        this.overlayManager?.loadPresetBundle(presetKey, null, true);
        this.showOverlayToast(`已联动预设光学照片 [${presetKey}]`);
      });
    }

    const btnClear = document.getElementById('btnOverlayClearImg');
    if (btnClear) {
      btnClear.addEventListener('click', () => {
        this.overlayManager?.clearImage();
        this.updateOverlayFlipX?.(false);
        this.updateOverlayFlipY?.(false);
      });
    }

    const btnResetPos = document.getElementById('btnOverlayResetPos');
    if (btnResetPos) {
      btnResetPos.addEventListener('click', () => {
        this.overlayManager?.locateOnTargetFlake();
      });
    }

    // 1.25 轴向镜像翻转状态统一调度 (X 轴左右 / Y 轴上下)
    this.updateOverlayFlipX = (val) => {
      const boolVal = Boolean(val);
      const chkSide = document.getElementById('overlayFlipX');
      const chkHud = document.getElementById('hudChkFlipX');
      const btnFloat = document.getElementById('btnOverlayFlipX');
      if (chkSide) chkSide.checked = boolVal;
      if (chkHud) chkHud.checked = boolVal;
      if (btnFloat) btnFloat.classList.toggle('active', boolVal);
      this.overlayManager?.updateFilters({ flipX: boolVal });
    };

    this.updateOverlayFlipY = (val) => {
      const boolVal = Boolean(val);
      const chkSide = document.getElementById('overlayFlipY');
      const chkHud = document.getElementById('hudChkFlipY');
      const btnFloat = document.getElementById('btnOverlayFlipY');
      if (chkSide) chkSide.checked = boolVal;
      if (chkHud) chkHud.checked = boolVal;
      if (btnFloat) btnFloat.classList.toggle('active', boolVal);
      this.overlayManager?.updateFilters({ flipY: boolVal });
    };

    const btnFlipX = document.getElementById('btnOverlayFlipX');
    if (btnFlipX) {
      btnFlipX.addEventListener('click', () => {
        const next = !this.overlayManager?.imageFilters?.flipX;
        this.updateOverlayFlipX(next);
        this.showOverlayToast(`已${next ? '开启' : '关闭'} X 轴水平镜像 (左右翻转)`);
      });
    }

    const btnFlipY = document.getElementById('btnOverlayFlipY');
    if (btnFlipY) {
      btnFlipY.addEventListener('click', () => {
        const next = !this.overlayManager?.imageFilters?.flipY;
        this.updateOverlayFlipY(next);
        this.showOverlayToast(`已${next ? '开启' : '关闭'} Y 轴垂直镜像 (上下翻转)`);
      });
    }

    const chkSideFlipX = document.getElementById('overlayFlipX');
    if (chkSideFlipX) {
      chkSideFlipX.addEventListener('change', (e) => {
        this.updateOverlayFlipX(e.target.checked);
      });
    }

    const chkSideFlipY = document.getElementById('overlayFlipY');
    if (chkSideFlipY) {
      chkSideFlipY.addEventListener('change', (e) => {
        this.updateOverlayFlipY(e.target.checked);
      });
    }

    const chkHudFlipX = document.getElementById('hudChkFlipX');
    if (chkHudFlipX) {
      chkHudFlipX.addEventListener('change', (e) => {
        this.updateOverlayFlipX(e.target.checked);
      });
    }

    const chkHudFlipY = document.getElementById('hudChkFlipY');
    if (chkHudFlipY) {
      chkHudFlipY.addEventListener('change', (e) => {
        this.updateOverlayFlipY(e.target.checked);
      });
    }

    const btnOverlayExport = document.getElementById('btnOverlayExportPng');
    if (btnOverlayExport) {
      btnOverlayExport.addEventListener('click', () => {
        this.overlayManager?.exportOverlayImage({ format: 'png', scale: 3 });
      });
    }

    // 1.3 快捷旋转对齐晶棱控制器 (一步步微调、长按连发、滑移拖拽、直接输入、滚轮与快捷对齐助手)
    const quickRotSlider = document.getElementById('overlayQuickRotSlider');
    const quickRotInput = document.getElementById('overlayQuickRotInput');
    const rotFineBox = document.getElementById('overlayRotFineBox');
    const rotStepSelect = document.getElementById('overlayRotStepSelect');
    const btnRotStepDec = document.getElementById('btnOverlayRotStepDec');
    const btnRotStepInc = document.getElementById('btnOverlayRotStepInc');
    const btnRotMore = document.getElementById('btnOverlayRotMore');
    const rotPopover = document.getElementById('overlayRotPopover');
    const btnCloseRotPopover = document.getElementById('btnCloseRotPopover');
    const btnRotAlignFast = document.getElementById('btnOverlayRotAlignFast');
    const btnRotOrtho = document.getElementById('btnOverlayRotOrtho');
    const btnRotUndo = document.getElementById('btnOverlayRotUndo');
    const chkRotSnap = document.getElementById('chkOverlayRotSnap');

    const getRotStep = () => (this.overlayManager?.rotationStep || 1);

    const setRotStep = (rawStep, { silent = false } = {}) => {
      const step = parseFloat(rawStep);
      if (!Number.isFinite(step) || step <= 0) return;
      this.overlayManager?.setRotationStep(step);
      if (rotStepSelect && parseFloat(rotStepSelect.value) !== step) {
        rotStepSelect.value = String(step);
      }
      if (quickRotSlider) {
        quickRotSlider.step = String(step <= 1 ? step : (step === 5 ? 1 : 5));
      }
      document.querySelectorAll('#rotStepPillRow [data-rot-step]').forEach((btn) => {
        const isMatch = parseFloat(btn.dataset.rotStep) === step;
        btn.classList.toggle('active', isMatch);
        btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
      });
      const stepLabel = Number.isInteger(step) ? `${step}°` : `${step.toFixed(1)}°`;
      if (btnRotStepDec) btnRotStepDec.title = `逆时针微调 ${stepLabel} (支持长按连续调整，快捷键 [ )`;
      if (btnRotStepInc) btnRotStepInc.title = `顺时针微调 ${stepLabel} (支持长按连续调整，快捷键 ] )`;
      if (!silent) {
        this.showOverlayLiveHud(`微调步长已切换为 ${stepLabel}`);
      }
    };
    this.setOverlayRotationStep = setRotStep;

    // 通用长按连续步进绑定器 (同时完全兼容键盘触发与编程式 .click())
    const bindHoldStepper = (btn, getDelta) => {
      if (!btn) return;
      let startTimer = null;
      let repeatTimer = null;
      let startedAt = 0;
      let handledPointer = false;

      const clearHold = () => {
        if (startTimer) { clearTimeout(startTimer); startTimer = null; }
        if (repeatTimer) { clearTimeout(repeatTimer); repeatTimer = null; }
      };

      const scheduleNext = () => {
        const elapsed = Date.now() - startedAt;
        const interval = elapsed > 1200 ? 35 : 70;
        repeatTimer = setTimeout(() => {
          this.overlayManager?.stepRotation(getDelta(), { recordHistory: false });
          scheduleNext();
        }, interval);
      };

      btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        handledPointer = true;
        startedAt = Date.now();
        this.overlayManager?.stepRotation(getDelta());
        clearHold();
        startTimer = setTimeout(() => {
          scheduleNext();
        }, 320);
      });

      ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((evt) => {
        btn.addEventListener(evt, clearHold);
      });

      btn.addEventListener('click', () => {
        if (handledPointer) {
          handledPointer = false;
          return;
        }
        this.overlayManager?.stepRotation(getDelta());
      });
    };

    const handleRotationChange = (rawVal, opts = {}) => {
      const val = parseFloat(rawVal);
      if (!Number.isFinite(val)) return;
      this.overlayManager?.setRotation(val, opts);
    };

    if (quickRotSlider) {
      let sliderStartRot = null;
      quickRotSlider.addEventListener('pointerdown', () => {
        sliderStartRot = this.overlayManager?.overlayConfig?.rotation ?? 0;
      });
      quickRotSlider.addEventListener('input', (e) => {
        handleRotationChange(e.target.value, { allowSnap: true, recordHistory: false });
      });
      quickRotSlider.addEventListener('change', (e) => {
        if (sliderStartRot !== null && this.overlayManager) {
          if (this.overlayManager.normalizeRotation(sliderStartRot) !== this.overlayManager.normalizeRotation(this.overlayManager.overlayConfig.rotation)) {
            this.overlayManager.recordRotationHistory(sliderStartRot);
          }
          sliderStartRot = null;
        }
        handleRotationChange(e.target.value, { allowSnap: true, recordHistory: false });
      });
      quickRotSlider.addEventListener('dblclick', () => {
        this.overlayManager?.setRotation(0, { feedbackPrefix: '已归零' });
      });
    }

    if (quickRotInput) {
      let inputFocusPrev = 0;
      quickRotInput.addEventListener('focus', () => {
        inputFocusPrev = this.overlayManager?.overlayConfig?.rotation ?? 0;
        quickRotInput.select();
      });
      quickRotInput.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        if (Number.isFinite(val)) {
          this.overlayManager?.setRotation(val, { recordHistory: false });
        }
      });
      quickRotInput.addEventListener('change', (e) => {
        const val = parseFloat(e.target.value);
        if (Number.isFinite(val)) {
          handleRotationChange(val, { recordHistory: true });
        } else {
          this.syncOverlayControls(this.overlayManager?.overlayConfig);
        }
      });
      quickRotInput.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const dir = e.key === 'ArrowUp' ? 1 : -1;
          const base = e.altKey ? 0.1 : getRotStep();
          const delta = e.shiftKey ? base * 5 : base;
          this.overlayManager?.stepRotation(dir * delta);
          quickRotInput.value = this.overlayManager?.overlayConfig?.rotation ?? 0;
        } else if (e.key === 'Enter') {
          e.preventDefault();
          handleRotationChange(e.target.value, { recordHistory: true });
          quickRotInput.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          this.overlayManager?.setRotation(inputFocusPrev, { recordHistory: false, feedbackPrefix: '已还原' });
          quickRotInput.blur();
        }
      });
    }

    // 悬停输入框组合盒滚动滚轮即可按当前步长一步步调谐
    if (rotFineBox) {
      rotFineBox.addEventListener('wheel', (e) => {
        e.preventDefault();
        const dir = e.deltaY < 0 ? 1 : -1;
        const base = e.altKey ? 0.1 : getRotStep();
        const delta = e.shiftKey ? base * 5 : base;
        this.overlayManager?.stepRotation(dir * delta);
      }, { passive: false });
    }

    if (rotStepSelect) {
      rotStepSelect.addEventListener('change', (e) => {
        setRotStep(e.target.value);
      });
      setRotStep(rotStepSelect.value || 1, { silent: true });
    }

    bindHoldStepper(btnRotStepDec, () => -getRotStep());
    bindHoldStepper(btnRotStepInc, () => getRotStep());

    const btnRotM5 = document.getElementById('btnOverlayRotM5');
    bindHoldStepper(btnRotM5, () => -5);

    const btnRotM1 = document.getElementById('btnOverlayRotM1');
    bindHoldStepper(btnRotM1, () => -1);

    const btnRotReset = document.getElementById('btnOverlayRotReset');
    if (btnRotReset) btnRotReset.addEventListener('click', () => this.overlayManager?.setRotation(0, { feedbackPrefix: '已归零' }));

    const btnRotP1 = document.getElementById('btnOverlayRotP1');
    bindHoldStepper(btnRotP1, () => 1);

    const btnRotP5 = document.getElementById('btnOverlayRotP5');
    bindHoldStepper(btnRotP5, () => 5);

    // 角度精密调谐 Popover 开关与交互
    const setRotPopoverOpen = (open, { restoreFocus = false } = {}) => {
      if (!rotPopover || !btnRotMore) return;
      rotPopover.style.display = open ? 'block' : 'none';
      rotPopover.setAttribute('aria-hidden', open ? 'false' : 'true');
      btnRotMore.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) {
        if (btnRotUndo) btnRotUndo.disabled = !(this.overlayManager?.rotationHistory?.length);
        if (btnRotAlignFast) btnRotAlignFast.disabled = this.overlayManager?.getFitThetaMax() === null;
      } else if (restoreFocus) {
        btnRotMore.focus({ preventScroll: true });
      }
    };
    this.setOverlayRotPopoverOpen = setRotPopoverOpen;

    if (btnRotMore && rotPopover) {
      btnRotMore.addEventListener('click', (e) => {
        e.stopPropagation();
        setRotPopoverOpen(btnRotMore.getAttribute('aria-expanded') !== 'true');
      });
      document.addEventListener('click', (e) => {
        if (btnRotMore.getAttribute('aria-expanded') !== 'true') return;
        if (!rotPopover.contains(e.target) && !btnRotMore.contains(e.target)) {
          setRotPopoverOpen(false);
        }
      });
    }
    if (btnCloseRotPopover) {
      btnCloseRotPopover.addEventListener('click', () => setRotPopoverOpen(false, { restoreFocus: true }));
    }

    document.querySelectorAll('#rotStepPillRow [data-rot-step]').forEach((btn) => {
      btn.addEventListener('click', () => setRotStep(btn.dataset.rotStep));
    });

    document.querySelectorAll('#overlayRotPopover [data-rot-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const presetDeg = parseFloat(btn.dataset.rotPreset);
        if (Number.isFinite(presetDeg)) {
          this.overlayManager?.setRotation(presetDeg, { feedbackPrefix: '已跳转至' });
        }
      });
    });

    if (btnRotAlignFast) {
      btnRotAlignFast.addEventListener('click', () => {
        const aligned = this.overlayManager?.alignToFastAxis();
        if (aligned === null) {
          this.showOverlayToast('当前尚无可用拟合主轴 θmax 数据');
        }
      });
    }

    if (btnRotOrtho) {
      btnRotOrtho.addEventListener('click', () => {
        this.overlayManager?.stepRotation(90);
      });
    }

    if (btnRotUndo) {
      btnRotUndo.addEventListener('click', () => {
        if (!this.overlayManager?.undoRotation()) {
          this.showOverlayToast('暂无可撤销的角度记录');
        }
      });
    }

    if (chkRotSnap) {
      chkRotSnap.addEventListener('change', (e) => {
        this.overlayManager?.setRotationSnap(e.target.checked);
        this.showOverlayLiveHud(e.target.checked ? '已开启 15° 角度刻度吸附' : '已关闭角度吸附 (自由精调)');
      });
    }

    // 1.4 HUD 抽屉面板展开/收起
    const btnToggleHud = document.getElementById('btnToggleOverlayHud');
    const hudPanel = document.getElementById('overlayQuickHud');
    const btnCloseHud = document.getElementById('btnCloseOverlayHud');

    if (btnToggleHud && hudPanel) {
      const setHudOpen = (open, { restoreFocus = false } = {}) => {
        hudPanel.style.display = open ? 'flex' : 'none';
        hudPanel.setAttribute('aria-hidden', open ? 'false' : 'true');
        btnToggleHud.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) hudPanel.focus({ preventScroll: true });
        else if (restoreFocus) btnToggleHud.focus({ preventScroll: true });
      };
      this.setOverlayHudOpen = setHudOpen;
      btnToggleHud.addEventListener('click', () => {
        setHudOpen(btnToggleHud.getAttribute('aria-expanded') !== 'true');
      });
    }
    if (btnCloseHud && hudPanel) {
      btnCloseHud.addEventListener('click', () => {
        this.setOverlayHudOpen?.(false, { restoreFocus: true });
      });
    }

    // 1.5 全屏沉浸式微区分析模式
    const btnFullscreen = document.getElementById('btnOverlayFullscreen');
    const overlayCard = document.getElementById('overlayChartCard');
    if (btnFullscreen && overlayCard) {
      btnFullscreen.addEventListener('click', () => {
        overlayCard.classList.toggle('is-fullscreen');
        const isFull = overlayCard.classList.contains('is-fullscreen');
        btnFullscreen.setAttribute('aria-pressed', isFull ? 'true' : 'false');
        btnFullscreen.innerHTML = isFull
          ? '<svg class="ui-icon"><use href="#i-fullscreen"/></svg>退出全屏'
          : '<svg class="ui-icon"><use href="#i-fullscreen"/></svg>全屏';
        setTimeout(() => {
          this.overlayManager?.resize();
        }, 60);
      });
    }

    // 1.6 忽略提示栏
    const btnDismissHint = document.getElementById('btnDismissOverlayHint');
    const hintBar = document.getElementById('overlayDragHint');
    if (btnDismissHint && hintBar) {
      btnDismissHint.addEventListener('click', () => {
        hintBar.style.display = 'none';
      });
    }

    // 1.7 HUD 配色胶囊一键切换
    document.querySelectorAll('.hud-theme-pill[data-theme]').forEach(pill => {
      pill.addEventListener('click', () => {
        document.querySelectorAll('.hud-theme-pill[data-theme]').forEach(p => {
          p.classList.remove('active');
          p.setAttribute('aria-pressed', 'false');
        });
        pill.classList.add('active');
        pill.setAttribute('aria-pressed', 'true');
        const t = pill.dataset.theme;
        this.overlayManager?.setTheme(t);
        this.chartManager?.setJournalTheme(t);
        const journalSel = document.getElementById('journalTheme');
        if (journalSel && [...journalSel.options].some(o => o.value === t)) {
          journalSel.value = t;
        }
      });
    });

    // 1.8 HUD 快捷滑块
    const hudOpacity = document.getElementById('hudOpacitySlider');
    if (hudOpacity) {
      hudOpacity.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        const hudVal = document.getElementById('hudOpacityVal');
        if (hudVal) hudVal.textContent = `${val}%`;
        const sideOp = document.getElementById('overlayOpacity');
        const sideVal = document.getElementById('overlayOpacityVal');
        if (sideOp) sideOp.value = val;
        if (sideVal) sideVal.textContent = `${val}%`;
        this.overlayManager?.updateConfig({ opacity: val / 100 });
      });
    }

    const hudScale = document.getElementById('hudScaleSlider');
    if (hudScale) {
      hudScale.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        const hudVal = document.getElementById('hudScaleVal');
        if (hudVal) hudVal.textContent = `${val}%`;
        const sideScale = document.getElementById('overlayScale');
        const sideVal = document.getElementById('overlayScaleVal');
        if (sideScale) sideScale.value = val;
        if (sideVal) sideVal.textContent = `${val}%`;
        this.overlayManager?.updateConfig({ scale: val / 100 });
      });
    }

    // 1.9 HUD 图层显隐磁贴联动
    const linkHudCheck = (hudId, sideId, configKey) => {
      const hudEl = document.getElementById(hudId);
      const sideEl = document.getElementById(sideId);
      if (hudEl) {
        hudEl.addEventListener('change', (e) => {
          if (sideEl) sideEl.checked = e.target.checked;
          this.overlayManager?.updateConfig({ [configKey]: e.target.checked });
        });
      }
    };
    linkHudCheck('hudChkGrid', 'overlayShowGrid', 'showGrid');
    linkHudCheck('hudChkFastAxis', 'overlayShowFastAxis', 'showFastAxis');
    linkHudCheck('hudChkLabels', 'overlayShowLabels', 'showLabels');
    linkHudCheck('hudChkReticle', 'overlayShowReticle', 'showReticle');
    linkHudCheck('hudChkBadge', 'overlayShowBadge', 'showBadge');
    linkHudCheck('hudChkDynamic', 'overlayDynamicRange', 'dynamicRange');

    // 1.10 HUD 学术信息卡停靠方位
    document.querySelectorAll('.hud-dock-btn[data-corner]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.hud-dock-btn[data-corner]').forEach(b => {
          b.classList.remove('active');
          b.setAttribute('aria-pressed', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-pressed', 'true');
        this.overlayManager?.setBadgeCorner(btn.dataset.corner);
      });
    });

    // 1.11 HUD 图像快速滤镜
    const applyFilterMode = (mode, btn) => {
      document.querySelectorAll('#btnHudFilterNormal, #btnHudFilterContrast, #btnHudFilterGray, #btnHudFilterInvert')
        .forEach(b => {
          b.classList.remove('active');
          b.setAttribute('aria-pressed', 'false');
        });
      if (btn) {
        btn.classList.add('active');
        btn.setAttribute('aria-pressed', 'true');
      }

      const curFlipX = Boolean(this.overlayManager?.imageFilters?.flipX);
      const curFlipY = Boolean(this.overlayManager?.imageFilters?.flipY);
      let filters = { brightness: 100, contrast: 100, grayscale: false, invert: false, flipX: curFlipX, flipY: curFlipY };
      if (mode === 'contrast') filters = { brightness: 105, contrast: 155, grayscale: false, invert: false, flipX: curFlipX, flipY: curFlipY };
      else if (mode === 'gray') filters = { brightness: 100, contrast: 105, grayscale: true, invert: false, flipX: curFlipX, flipY: curFlipY };
      else if (mode === 'invert') filters = { brightness: 100, contrast: 100, grayscale: false, invert: true, flipX: curFlipX, flipY: curFlipY };

      // 同步到侧边栏
      const bEl = document.getElementById('overlayBrightness');
      const bVal = document.getElementById('overlayBrightnessVal');
      if (bEl) bEl.value = filters.brightness;
      if (bVal) bVal.textContent = `${filters.brightness}%`;

      const cEl = document.getElementById('overlayContrast');
      const cVal = document.getElementById('overlayContrastVal');
      if (cEl) cEl.value = filters.contrast;
      if (cVal) cVal.textContent = `${filters.contrast}%`;

      const gEl = document.getElementById('overlayGrayscale');
      if (gEl) gEl.checked = filters.grayscale;

      const iEl = document.getElementById('overlayInvert');
      if (iEl) iEl.checked = filters.invert;

      this.overlayManager?.updateFilters(filters);
    };

    const btnFNorm = document.getElementById('btnHudFilterNormal');
    if (btnFNorm) btnFNorm.addEventListener('click', () => applyFilterMode('normal', btnFNorm));
    const btnFCont = document.getElementById('btnHudFilterContrast');
    if (btnFCont) btnFCont.addEventListener('click', () => applyFilterMode('contrast', btnFCont));
    const btnFGray = document.getElementById('btnHudFilterGray');
    if (btnFGray) btnFGray.addEventListener('click', () => applyFilterMode('gray', btnFGray));
    const btnFInv = document.getElementById('btnHudFilterInvert');
    if (btnFInv) btnFInv.addEventListener('click', () => applyFilterMode('invert', btnFInv));

    // 1.12 全局快捷键：F 全屏，R 对准微区，X/Y 镜像，[ / ] 逐步旋转，0 归零，Ctrl+Z 撤销角度
    window.addEventListener('keydown', (e) => {
      if (this.activeView !== 'overlay') return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) {
        if (this.overlayManager?.rotationHistory?.length) {
          e.preventDefault();
          this.overlayManager.undoRotation();
        }
        return;
      }
      if (e.ctrlKey || e.metaKey) return;
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        btnFullscreen?.click();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        btnResetPos?.click();
      } else if (e.key === 'x' || e.key === 'X') {
        e.preventDefault();
        const btnFlipX = document.getElementById('btnOverlayFlipX');
        btnFlipX?.click();
      } else if (e.key === 'y' || e.key === 'Y') {
        e.preventDefault();
        const btnFlipY = document.getElementById('btnOverlayFlipY');
        btnFlipY?.click();
      } else if (e.key === '[' || e.key === '{' || e.key === ']' || e.key === '}') {
        if (document.activeElement === this.overlayManager?.canvas) return;
        e.preventDefault();
        const dir = (e.key === ']' || e.key === '}') ? 1 : -1;
        const base = e.altKey ? 0.1 : (this.overlayManager?.rotationStep || 1);
        const delta = e.shiftKey ? base * 5 : base;
        this.overlayManager?.stepRotation(dir * delta);
      } else if (e.key === '0') {
        if (document.activeElement === this.overlayManager?.canvas) return;
        e.preventDefault();
        this.overlayManager?.setRotation(0, { feedbackPrefix: '已归零' });
      } else if (e.key === 'Escape') {
        if (btnRotMore?.getAttribute('aria-expanded') === 'true') {
          this.setOverlayRotPopoverOpen?.(false, { restoreFocus: true });
        } else if (btnToggleHud?.getAttribute('aria-expanded') === 'true') {
          this.setOverlayHudOpen?.(false, { restoreFocus: true });
        } else if (overlayCard?.classList.contains('is-fullscreen')) {
          btnFullscreen?.click();
        }
      }
    });

    // 2. 侧边栏图像调节控件
    const bright = document.getElementById('overlayBrightness');
    if (bright) {
      bright.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        const label = document.getElementById('overlayBrightnessVal');
        if (label) label.textContent = `${val}%`;
        this.overlayManager?.updateFilters({ brightness: val });
      });
    }

    const contrast = document.getElementById('overlayContrast');
    if (contrast) {
      contrast.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        const label = document.getElementById('overlayContrastVal');
        if (label) label.textContent = `${val}%`;
        this.overlayManager?.updateFilters({ contrast: val });
      });
    }

    const gray = document.getElementById('overlayGrayscale');
    if (gray) {
      gray.addEventListener('change', (e) => {
        this.overlayManager?.updateFilters({ grayscale: e.target.checked });
      });
    }

    const invert = document.getElementById('overlayInvert');
    if (invert) {
      invert.addEventListener('change', (e) => {
        this.overlayManager?.updateFilters({ invert: e.target.checked });
      });
    }

    // 3. 侧边栏极坐标叠加几何与外观控件
    const scale = document.getElementById('overlayScale');
    if (scale) {
      scale.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        const label = document.getElementById('overlayScaleVal');
        if (label) label.textContent = `${val}%`;
        const hudScaleEl = document.getElementById('hudScaleSlider');
        const hudVal = document.getElementById('hudScaleVal');
        if (hudScaleEl) hudScaleEl.value = val;
        if (hudVal) hudVal.textContent = `${val}%`;
        this.overlayManager?.updateConfig({ scale: val / 100 });
      });
    }

    const rot = document.getElementById('overlayRotation');
    if (rot) {
      rot.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        if (!Number.isFinite(val)) return;
        this.overlayManager?.setRotation(val, { recordHistory: false });
      });
    }

    const op = document.getElementById('overlayOpacity');
    if (op) {
      op.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        const label = document.getElementById('overlayOpacityVal');
        if (label) label.textContent = `${val}%`;
        const hudOp = document.getElementById('hudOpacitySlider');
        const hudVal = document.getElementById('hudOpacityVal');
        if (hudOp) hudOp.value = val;
        if (hudVal) hudVal.textContent = `${val}%`;
        this.overlayManager?.updateConfig({ opacity: val / 100 });
      });
    }

    const rMode = document.getElementById('overlayRenderMode');
    if (rMode) {
      rMode.addEventListener('change', (e) => {
        this.overlayManager?.updateConfig({ mode: e.target.value });
      });
    }

    const bgStyle = document.getElementById('overlayBgStyle');
    if (bgStyle) {
      bgStyle.addEventListener('change', (e) => {
        this.overlayManager?.updateConfig({ bgStyle: e.target.value });
      });
    }

    const chkGrid = document.getElementById('overlayShowGrid');
    if (chkGrid) {
      chkGrid.addEventListener('change', (e) => {
        const hudGrid = document.getElementById('hudChkGrid');
        if (hudGrid) hudGrid.checked = e.target.checked;
        this.overlayManager?.updateConfig({ showGrid: e.target.checked });
      });
    }

    const chkFast = document.getElementById('overlayShowFastAxis');
    if (chkFast) {
      chkFast.addEventListener('change', (e) => {
        const hudFast = document.getElementById('hudChkFastAxis');
        if (hudFast) hudFast.checked = e.target.checked;
        this.overlayManager?.updateConfig({ showFastAxis: e.target.checked });
      });
    }

    const chkLabels = document.getElementById('overlayShowLabels');
    if (chkLabels) {
      chkLabels.addEventListener('change', (e) => {
        const hudLabels = document.getElementById('hudChkLabels');
        if (hudLabels) hudLabels.checked = e.target.checked;
        this.overlayManager?.updateConfig({ showLabels: e.target.checked });
      });
    }

    const chkBadge = document.getElementById('overlayShowBadge');
    if (chkBadge) {
      chkBadge.addEventListener('change', (e) => {
        const hudBadge = document.getElementById('hudChkBadge');
        if (hudBadge) hudBadge.checked = e.target.checked;
        this.overlayManager?.updateConfig({ showBadge: e.target.checked });
      });
    }

    const chkReticle = document.getElementById('overlayShowReticle');
    if (chkReticle) {
      chkReticle.addEventListener('change', (e) => {
        const hudReticle = document.getElementById('hudChkReticle');
        if (hudReticle) hudReticle.checked = e.target.checked;
        this.overlayManager?.updateConfig({ showReticle: e.target.checked });
      });
    }

    const chkDynamic = document.getElementById('overlayDynamicRange');
    if (chkDynamic) {
      chkDynamic.addEventListener('change', (e) => {
        const hudDyn = document.getElementById('hudChkDynamic');
        if (hudDyn) hudDyn.checked = e.target.checked;
        this.overlayManager?.updateConfig({ dynamicRange: e.target.checked });
      });
    }
  }

  syncOverlayControls(cfg) {
    if (!cfg) return;
    const scaleEl = document.getElementById('overlayScale');
    const scaleVal = document.getElementById('overlayScaleVal');
    const hudScale = document.getElementById('hudScaleSlider');
    const hudScaleVal = document.getElementById('hudScaleVal');
    if (cfg.scale !== undefined) {
      const pct = Math.round(cfg.scale * 100);
      if (scaleEl) scaleEl.value = pct;
      if (scaleVal) scaleVal.textContent = `${pct}%`;
      if (hudScale) hudScale.value = pct;
      if (hudScaleVal) hudScaleVal.textContent = `${pct}%`;
    }
    const rotEl = document.getElementById('overlayRotation');
    const rotVal = document.getElementById('overlayRotationVal');
    const quickRotLabel = document.getElementById('overlayQuickRotLabel');
    const quickRotSlider = document.getElementById('overlayQuickRotSlider');
    const quickRotInput = document.getElementById('overlayQuickRotInput');
    const btnRotUndo = document.getElementById('btnOverlayRotUndo');
    if (cfg.rotation !== undefined) {
      const rot = this.overlayManager?.normalizeRotation
        ? this.overlayManager.normalizeRotation(cfg.rotation)
        : Math.round(cfg.rotation * 10) / 10;
      const rotText = this.overlayManager?.formatRotation
        ? this.overlayManager.formatRotation(rot)
        : `${rot}°`;
      if (rotEl && parseFloat(rotEl.value) !== rot) rotEl.value = rot;
      if (rotVal) rotVal.textContent = rotText;
      if (quickRotLabel) quickRotLabel.textContent = rotText;
      if (quickRotSlider && parseFloat(quickRotSlider.value) !== rot) quickRotSlider.value = rot;
      if (quickRotInput && document.activeElement !== quickRotInput && parseFloat(quickRotInput.value) !== rot) {
        quickRotInput.value = rot;
      }
      if (btnRotUndo) {
        btnRotUndo.disabled = !(this.overlayManager?.rotationHistory?.length);
      }
      document.querySelectorAll('#overlayRotPopover [data-rot-preset]').forEach((btn) => {
        const isMatch = parseFloat(btn.dataset.rotPreset) === rot;
        btn.classList.toggle('active', isMatch);
      });
    }
    const opEl = document.getElementById('overlayOpacity');
    const opVal = document.getElementById('overlayOpacityVal');
    const hudOp = document.getElementById('hudOpacitySlider');
    const hudOpVal = document.getElementById('hudOpacityVal');
    if (cfg.opacity !== undefined) {
      const opPct = Math.round(cfg.opacity * 100);
      if (opEl) opEl.value = opPct;
      if (opVal) opVal.textContent = `${opPct}%`;
      if (hudOp) hudOp.value = opPct;
      if (hudOpVal) hudOpVal.textContent = `${opPct}%`;
    }
    const chkDynamic = document.getElementById('overlayDynamicRange');
    const hudDyn = document.getElementById('hudChkDynamic');
    if (cfg.dynamicRange !== undefined) {
      if (chkDynamic) chkDynamic.checked = Boolean(cfg.dynamicRange);
      if (hudDyn) hudDyn.checked = Boolean(cfg.dynamicRange);
    }
    const chkReticle = document.getElementById('overlayShowReticle');
    const hudReticle = document.getElementById('hudChkReticle');
    if (cfg.showReticle !== undefined) {
      if (chkReticle) chkReticle.checked = Boolean(cfg.showReticle);
      if (hudReticle) hudReticle.checked = Boolean(cfg.showReticle);
    }
    const chkGrid = document.getElementById('overlayShowGrid');
    const hudGrid = document.getElementById('hudChkGrid');
    if (cfg.showGrid !== undefined) {
      if (chkGrid) chkGrid.checked = Boolean(cfg.showGrid);
      if (hudGrid) hudGrid.checked = Boolean(cfg.showGrid);
    }
    const chkFast = document.getElementById('overlayShowFastAxis');
    const hudFast = document.getElementById('hudChkFastAxis');
    if (cfg.showFastAxis !== undefined) {
      if (chkFast) chkFast.checked = Boolean(cfg.showFastAxis);
      if (hudFast) hudFast.checked = Boolean(cfg.showFastAxis);
    }
    const chkLabels = document.getElementById('overlayShowLabels');
    const hudLabels = document.getElementById('hudChkLabels');
    if (cfg.showLabels !== undefined) {
      if (chkLabels) chkLabels.checked = Boolean(cfg.showLabels);
      if (hudLabels) hudLabels.checked = Boolean(cfg.showLabels);
    }
    const chkBadge = document.getElementById('overlayShowBadge');
    const hudBadge = document.getElementById('hudChkBadge');
    if (cfg.showBadge !== undefined) {
      if (chkBadge) chkBadge.checked = Boolean(cfg.showBadge);
      if (hudBadge) hudBadge.checked = Boolean(cfg.showBadge);
    }
    if (cfg.theme) {
      document.querySelectorAll('.hud-theme-pill[data-theme]').forEach(p => {
        const isActive = p.dataset.theme === cfg.theme;
        p.classList.toggle('active', isActive);
        p.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
    }
    if (cfg.badgeCorner) {
      document.querySelectorAll('.hud-dock-btn[data-corner]').forEach(b => {
        const isActive = b.dataset.corner === cfg.badgeCorner;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
    }
  }

  updateOverlayImageStatus(name, w, h, dataUrl) {
    const status = document.getElementById('overlayImageStatus');
    if (status) {
      status.textContent = name ? `${name} (${w}×${h})` : '极坐标图优先呈现 · 待导入底图';
    }

    const step1Badge = document.getElementById('step1OptStatusBadge');
    if (step1Badge) {
      if (this.overlayManager?.isSampleImage) {
        step1Badge.textContent = `已联动预设图: ${this.overlayManager.currentPresetSampleName || name}`;
        step1Badge.className = 'badge badge-success';
      } else if (this.overlayManager?.image) {
        step1Badge.textContent = `已载入实拍图: ${name}`;
        step1Badge.className = 'badge badge-success';
      } else {
        step1Badge.textContent = '待导入光学底图 · 极坐标已就绪';
        step1Badge.className = 'badge badge-secondary';
      }
    }

    // 步骤 1 缩略图卡片与上传区联动状态切换
    const uploadZone = document.getElementById('step1OptUploadZone');
    const previewCard = document.getElementById('step1OptPreviewCard');
    const thumbImg = document.getElementById('step1OptThumbnail');
    const fileNameEl = document.getElementById('step1OptFileName');
    const resEl = document.getElementById('step1OptResolution');

    if (this.overlayManager?.image && (name || dataUrl)) {
      if (uploadZone) uploadZone.style.display = 'none';
      if (previewCard) previewCard.style.display = 'flex';
      if (thumbImg) {
        if (dataUrl) {
          thumbImg.src = dataUrl;
        } else if (this.overlayManager.image.src) {
          thumbImg.src = this.overlayManager.image.src;
        }
      }
      if (fileNameEl) fileNameEl.textContent = name || '样品显微照片';
      if (resEl) resEl.textContent = `${w || 1200} × ${h || 900} px`;
    } else {
      if (uploadZone) uploadZone.style.display = 'block';
      if (previewCard) previewCard.style.display = 'none';
      if (thumbImg) thumbImg.src = '';
      this.updateOverlayFlipX?.(false);
      this.updateOverlayFlipY?.(false);
    }
  }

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
      sha256: '',
      ...(source.dataKind ? { dataKind: source.dataKind } : {}),
      ...(source.label ? { label: source.label } : {}),
      ...(source.origin ? { origin: source.origin, angleBasis: source.angleBasis, angleUnit: source.angleUnit,
        intensityUnit: source.intensityUnit, upstream: source.processing } : {})
    };
    this.analysisId = '';
    this.processAndRender(strict);
    this.refreshFingerprint(text || '');
    this.updateSourceFingerprintDisplay();
  }

  tryRouteMatrixText(text, sourceName = '多列光谱矩阵', restoreInput = false) {
    if (!text || typeof XlsxReader === 'undefined' || !window.ramanStudio) return false;
    const rows = XlsxReader.parseDelimitedText(text);
    if (!XlsxReader.hasMatrixColumns(rows)) return false;
    this.dataImportId++;
    if (restoreInput) document.getElementById('rawDataInput').value = this.currentRawText;
    try {
      window.ramanStudio.loadPastedText(text, sourceName);
      window.ramanStudio.setWorkspaceMode('raman');
    } catch (err) {
      window.ramanStudio.showToast(`光谱导入失败：${err.message || err}`, true);
    }
    return true;
  }

  async refreshFingerprint(text) {
    const requestId = (this.fingerprintRequestId || 0) + 1;
    this.fingerprintRequestId = requestId;
    try {
      const bytes = new TextEncoder().encode(text);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      if (requestId !== this.fingerprintRequestId) return;
      this.sourceMetadata.sha256 = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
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
    studio.showToast(`正在读取 ${file.name}…`);
    try {
      let content;
      let encoding;
      if (/\.xlsx$/i.test(file.name)) {
        const book = await XlsxReader.parseXlsxBuffer(await file.arrayBuffer());
        if (requestId !== this.dataImportId) return;
        const sheetName = book.sheetNames.find(name => book.sheets[name].some(row => Number.isFinite(XlsxReader.numericCell(row[0]))));
        if (!sheetName) throw new Error('工作簿没有包含有效数值的数据表。');
        const rows = book.sheets[sheetName];
        if (XlsxReader.hasMatrixColumns(rows)) {
          studio.applyWorkbook(book, file.name, sheetName);
          studio.setWorkspaceMode('raman');
          studio.showToast(`已导入光谱矩阵：${file.name}`);
          return;
        }
        const numericRows = rows.filter(row => Number.isFinite(XlsxReader.numericCell(row[0])));
        const rowWithIntensity = numericRows.find(row => row.slice(1).some(cell => Number.isFinite(XlsxReader.numericCell(cell))));
        const intensityColumn = rowWithIntensity?.findIndex((cell, col) => col > 0 && Number.isFinite(XlsxReader.numericCell(cell))) ?? -1;
        content = intensityColumn > 0
          ? numericRows.filter(row => Number.isFinite(XlsxReader.numericCell(row[intensityColumn])))
            .map(row => `${XlsxReader.numericCell(row[0])}\t${XlsxReader.numericCell(row[intensityColumn])}`).join('\n')
          : numericRows.map(row => String(XlsxReader.numericCell(row[0]))).join('\n');
        encoding = 'XLSX';
      } else {
        const decoded = await XlsxReader.readTextFile(file);
        if (requestId !== this.dataImportId) return;
        ({ text: content, encoding } = decoded);
        if (this.tryRouteMatrixText(content, file.name)) return;
      }

      const mult = parseFloat(document.getElementById('angleMultiplier').value);
      const parsed = DataParser.parseRawDataDetailed(content, mult);
      if (parsed.points.length === 0) throw new Error('未找到可用数据，请检查数值列和分隔符。');
      document.getElementById('rawDataInput').value = content;
      document.getElementById('presetSelector').value = '';
      this.store.setState({ currentDatasetName: file.name });
      this.ingestText(content, mult, {
        sourceType: 'file',
        fileName: file.name,
        sizeBytes: file.size,
        lastModified: file.lastModified ? new Date(file.lastModified).toISOString() : '',
        encoding
      }, parsed);
      studio.showToast(`已导入：${file.name}（${parsed.points.length} 个有效点）`);
    } catch (err) {
      if (requestId === this.dataImportId) {
        studio.showToast(`文件读取失败：${err.message || err}`, true);
      }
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
      const angleOffset = this.getSingleAngleOffset();
      if (Math.abs(angleOffset) > 1e-9) {
        groups.forEach(g => {
          g.points = g.points.map(p => ({
            ...p,
            originalAngle: Number.isFinite(p.originalAngle) ? p.originalAngle + angleOffset : p.originalAngle,
            relAngle: Number((((p.relAngle + angleOffset) % 360) + 360) % 360)
          })).sort((a, b) => a.relAngle - b.relAngle);
        });
      }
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
    const val = parseFloat(document.getElementById('singleAngleOffset')?.value);
    return Number.isFinite(val) ? val : 0;
  }

  setSingleAngleOffset(rawDeg) {
    let val = Number.isFinite(rawDeg) ? rawDeg : 0;
    if (val > 180) val = ((val + 180) % 360) - 180;
    if (val < -180) val = ((((val + 180) % 360) + 360) % 360) - 180;
    val = Number(val.toFixed(1));
    const inp = document.getElementById('singleAngleOffset');
    const range = document.getElementById('singleRangeAngleOffset');
    if (inp) inp.value = String(val);
    if (range) range.value = String(val);
    document.querySelectorAll('[data-single-angle-preset]').forEach(btn => {
      const p = parseFloat(btn.dataset.singleAnglePreset);
      btn.classList.toggle('active', Math.abs(p - val) < 0.05);
    });
    if (this.currentRawPoints.length) this.processAndRender();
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
    indicator.textContent = this.sourceMetadata.origin ? this.getSourceLabel() : '';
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
    ['btnGenerateReport', 'btnExportPng', 'btnExportSvg', 'btnOverlayExportPng'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = !hasStatistics;
    });
  }

  refreshKpiRibbon(summary, fit, baseline) {
    if (window.workspaceRouter.mode !== 'single') return;
    const p = fit?.params;
    const bg = summary && baseline?.telemetry;
    const values = {
      Dolp: summary && (p?.dolpPercent ?? summary.dolpEmpiricalPercent) + '%',
      ER: summary?.extinctionRatio, Modulation: summary && summary.modulationPercent + '%',
      Theta: p && p.theta0 + '°', R2: p && p.rSquaredPercent + '%', Rmse: p?.rmse,
      Bg: bg && bg.bgMean + ' (' + bg.bgRatioPercent + '%)'
    };
    for (const [key, value] of Object.entries(values)) {
      document.getElementById('ribbon' + key).textContent = this.parsedState?.isReportable === false
        ? '不可报告' : (value ?? '—');
    }
  }

  resetDerivedDisplays(label = '—') {
    this.refreshKpiRibbon();
    ['statDolp', 'statExtinctionRatio', 'statExtinctionDB', 'statModulation', 'fitTheta0', 'fitRSquared', 'fitRetardance', 'fitRmse']
      .forEach(id => { const el = document.getElementById(id); if (el) el.textContent = label; });
    const tbody = document.getElementById('dataTableBody');
    if (tbody) tbody.innerHTML = '';
  }

  setBlockedDerivedDisplays() {
    ['statDolp', 'statExtinctionRatio', 'statExtinctionDB', 'statModulation', 'fitTheta0', 'fitRSquared', 'fitRetardance', 'fitRmse']
      .forEach(id => { const el = document.getElementById(id); if (el) el.textContent = '不可报告'; });
  }

  exportAnalysisRecipe() {
    if (!this.parsedState?.provenance) return;
    const recipe = {
      schema: 'polarisview-analysis-recipe/v1',
      analysisId: this.analysisId,
      appVersion: this.getAppVersion(),
      source: this.sourceMetadata,
      parserDiagnostics: this.parserDiagnostics,
      experiment: this.getExperimentMetadata(),
      processing: this.parsedState.provenance,
      quality: this.parsedState.qualityAudit
    };
    const blob = new Blob([JSON.stringify(recipe, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `polarisview_recipe_${this.analysisId || 'analysis'}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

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

      if (elTheta) elTheta.textContent = `${p.theta0}°`;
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

  exportCsv() {
    if (!this.parsedState?.rawBaselineResult) return;
    const { stepStats = [], summary = {} } = this.parsedState.stats || {};
    const { rawPoints, baseline, subtracted } = this.parsedState.rawBaselineResult;
    const p = this.parsedState.fitResult ? this.parsedState.fitResult.params : {};

    const provenance = this.parsedState.provenance || {};
    const audit = this.parsedState.qualityAudit || {};
    const reportable = audit.claimLevel !== 'blocked';
    let csv = '# 1/2波片偏振测量综合分析导出数据\n';
    csv += `# Analysis ID: ${provenance.analysisId || '-'}; PolarisView: ${provenance.appVersion || '-'}\n`;
    csv += `# 数据来源: ${provenance.source?.fileName || provenance.source?.sourceType || '-'}; SHA-256: ${provenance.source?.sha256 || '-'}; 编码: ${provenance.source?.encoding || '-'}\n`;
    csv += `# 数据来源记录: ${JSON.stringify(provenance.source || {})}\n`;
    csv += `# 处理时间(UTC): ${provenance.processedAt || '-'}\n`;
    csv += `# 原始数据点: ${audit.pointCount || 0}; 角度覆盖: ${audit.angleSpan || 0} deg; 重复x: ${audit.duplicateX || 0}; 拒绝行: ${provenance.parserDiagnostics?.rejectedLines || 0}\n`;
    csv += `# 分组模式: ${provenance.analysisMode || '-'}; 源点重复计入: ${audit.reusedSourcePoints || 0}\n`;
    csv += `# 基线: ${provenance.baseline?.algorithm || '-'}; 参数: ${JSON.stringify(provenance.baseline?.options || {})}; 负值截断: ${provenance.baseline?.clampZero ? 'on' : 'off'}\n`;
    csv += `# 相位处理: ${provenance.phaseAlignment || 'off'}\n`;
    csv += `# 参与分析组: ${(audit.analysisGroups || []).join(' | ') || 'none'}; 已排除组: ${(audit.excludedGroups || []).join(' | ') || 'none'}\n`;
    csv += `# 结论状态: ${audit.claimLevel || 'unknown'}; 警示: ${(audit.issues || []).map(x => x.text).join(' | ') || 'none'}\n`;
    csv += `# 调制度代理（条件性 DoLP）: ${reportable && summary.dolpEmpiricalPercent !== undefined ? (p.dolpPercent ?? summary.dolpEmpiricalPercent) + '%' : '不可报告'}\n`;
    csv += `# 消光比 ER: ${reportable ? `${summary.extinctionRatio} (${summary.extinctionRatioDB} dB)` : '不可报告'}\n`;
    csv += `# 主轴偏角 θ0: ${reportable ? (p.theta0 ?? '-') + ' deg' : '不可报告'}, 峰值偏角 θmax: ${reportable ? (p.thetaMax ?? '-') + ' deg' : '不可报告'}, 拟合优度 R2: ${reportable ? (p.rSquaredPercent ?? '-') + '%' : '不可报告'}\n`;
    csv += `# θ0 95% CI: ${reportable && p.theta0CI95 ? p.theta0CI95.join(' to ') + ' deg' : '-'}; 调制度代理 95% CI: ${reportable && p.dolpCI95Percent ? p.dolpCI95Percent.join(' to ') + '%' : '-'}\n`;
    csv += `# 拟合自由度: ${reportable ? (p.degreesOfFreedom ?? '-') : '不可报告'}; 条件数代理: ${reportable ? (p.conditionProxy ?? '-') : '不可报告'}\n`;
    csv += `# 实验元数据: ${JSON.stringify(provenance.experiment || {})}\n\n`;

    csv += '# 全局原始与扣除背景数据\n';
    csv += 'Index_X,Angle(deg),Raw_Y,Baseline_Y,Unclamped_Subtracted_Y,Displayed_Subtracted_Y\n';
    rawPoints.forEach((pt, i) => {
      const unbounded = this.parsedState.rawBaselineResult.unboundedSubtracted || subtracted;
      csv += `${pt.rawX},${pt.angle},${pt.y},${baseline[i] ?? 0},${unbounded[i] ?? pt.y},${subtracted[i] ?? pt.y}\n`;
    });

    csv += '\n# 三组对齐统计明细\n';
    csv += '相对角度(deg),Group1,Group2,Group3,均值(Mean),标准差(SD),标准误(SE),相对标准差(RSD%)\n';
    stepStats.forEach(s => {
      const v = s.values;
      csv += `${s.relAngle},${v[0] ?? ''},${v[1] ?? ''},${v[2] ?? ''},${reportable ? s.mean : ''},${reportable ? s.sd : ''},${reportable ? (s.se ?? '') : ''},${reportable ? s.rsd : ''}\n`;
    });

    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'polarization_comprehensive_analysis.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  exportXlsx() {
    if (!this.parsedState || !XlsxExporter.exportPolarization(this.parsedState)) {
      alert('暂无有效数据可导出为 Excel。');
    }
  }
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
