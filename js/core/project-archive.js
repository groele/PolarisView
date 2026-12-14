/**
 * PolarisView Local Project History & Archive Manager (IndexedDB + .polaris.json).
 * Enables saving, searching, reviewing, restoring, exporting, and importing
 * complete processing projects and single-channel analyses for historical traceability.
 */
(function (global) {
  'use strict';

  const DB_NAME = 'PolarisViewProjectArchiveDB';
  const DB_VERSION = 1;
  const STORE_NAME = 'projects';
  const PROJECT_FILE_TYPES = [{ description: 'PolarisView 项目 JSON', accept: { 'application/json': ['.json'] } }];

  const PROJECT_TYPE = 'polarisview_project';
  const sectionTypes = { raman: 'polarisview_raman_snapshot', matrix: 'polarisview_data_snapshot', single: 'polarisview_single_snapshot' };
  const labels = { raman: 'Raman / PL', matrix: '数据处理', single: '单通道偏振', project: '完整项目' };
  const projectMode = mode => ['raman', 'matrix'].includes(mode) ? 'project' : mode;
  const MAX_ARCHIVE_BYTES = 128 * 1024 * 1024;
  const SPECTRAL_MODES = new Set(['raman_cm', 'pl_nm', 'pl_ev']);
  const WINDOW_METHODS = new Set(['area_local_bg', 'area_min_bg', 'peak_local_bg', 'area_raw']);
  const SINGLE_METADATA_IDS = ['metaSampleId', 'metaInstrument', 'metaWavelength', 'metaExposure', 'metaGain', 'metaOperator', 'metaNotes'];

  const isObject = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
  const newId = () => global.crypto.randomUUID();

  function requireValid(ok, message) {
    if (!ok) throw new Error(message);
  }

  function matrixApp() {
    const mf = document.querySelector('#matrixFilterStage iframe')?.contentWindow?.PolarisData;
    return mf?.app;
  }



  function validateWindows(windows) {
    requireValid(Array.isArray(windows) && windows.length <= 250, '峰位窗口列表无效或超过 250 个。');
    for (const [index, win] of windows.entries()) {
      const name = '第 ' + (index + 1) + ' 个峰位窗口';
      requireValid(isObject(win) && Number.isFinite(win.center) && Number.isFinite(win.halfWidth) &&
        win.halfWidth > 0 && Number.isFinite(win.center - win.halfWidth) && Number.isFinite(win.center + win.halfWidth) &&
        (win.method === undefined || WINDOW_METHODS.has(win.method)), name + '的中心、半缝宽或提取方法无效。');
      requireValid((win.name === undefined || typeof win.name === 'string') &&
        (win.enabled === undefined || typeof win.enabled === 'boolean') &&
        (win.customNamed === undefined || typeof win.customNamed === 'boolean') &&
        (win.color == null || /^#[\da-f]{6}$/i.test(win.color)), name + '的名称、启用状态或颜色无效。');
    }
  }

  function validateSettings(cfg) {
    requireValid(isObject(cfg), '处理设置无效。');
    const numbers = ['shiftOffset', 'angleOffset', 'opticalFactor', 'startAngle', 'stepAngle', 'rotationDir',
      'siTarget', 'baselineCustom', 'singleSpecIndex', 'rayleighMin', 'rayleighMax', 'cropMin', 'cropMax',
      'angleMultiplier', 'opticalMultiplier', 'customConstVal', 'airplsLambda', 'aslsLambda', 'aslsP', 'snipWindow',
      'rubberbandSeg', 'polyDegree', 'movingMinWindow', 'g1Start', 'g1End', 'g2Start', 'g2End', 'g3Start',
      'g3End', 'smoothSlider', 'polarStartAngle', 'polarGridInterval'];
    for (const key of numbers) {
      const value = cfg[key];
      if (value === undefined || ((key.startsWith('crop') || key === 'customConstVal') && value === '')) continue;
      requireValid((typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) &&
        Number.isFinite(Number(value)), '设置 ' + key + ' 必须是有限数值。');
    }
    const flags = ['despike', 'baselineClamp', 'showBaselineCompare', 'snapPeak', 'symPeakLock', 'hwLocked',
      'showFit', 'showThetaMax', 'normalize', 'stokesOnly', 'rayleighEnabled', 'clampZero', 'autoPhaseLock',
      'enableSpline', 'radiusZeroBased', 'keepWindows'];
    for (const key of flags) requireValid(cfg[key] === undefined || typeof cfg[key] === 'boolean', '设置 ' + key + ' 必须为布尔值。');
    requireValid(cfg.stepAngle === undefined || Number(cfg.stepAngle) > 0, '角度步进必须大于零。');
    requireValid(cfg.opticalFactor === undefined || [1, 2].includes(Number(cfg.opticalFactor)), '光学倍率无效。');
    requireValid(cfg.rotationDir === undefined || [-1, 1].includes(Number(cfg.rotationDir)), '扫描方向无效。');
    for (const [min, max] of [['cropMin', 'cropMax'], ['rayleighMin', 'rayleighMax']]) {
      if (cfg[min] !== undefined && cfg[max] !== undefined && cfg[min] !== '' && cfg[max] !== '') {
        requireValid(Number(cfg[min]) < Number(cfg[max]), '设置 ' + min + ' 必须小于 ' + max + '。');
      }
    }
  }

  function validateControls(cfg, mapping) {
    if (typeof document === 'undefined') return;
    for (const [key, id] of Object.entries(mapping)) {
      const input = document.getElementById(id);
      if (cfg[key] === undefined || !input) continue;
      if (input.tagName === 'SELECT') {
        requireValid([...input.options].some(opt => opt.value === String(cfg[key])), '设置 ' + key + ' 的选项无效。');
      }
      if (input.type === 'range') {
        const copy = input.cloneNode();
        copy.value = String(cfg[key]);
        requireValid(Number(copy.value) === Number(cfg[key]), '设置 ' + key + ' 超出可恢复范围。');
      }
    }
  }

  function validateMatrix(matrix, label, mode) {
    requireValid(isObject(matrix) && Array.isArray(matrix.shiftAxis) && matrix.shiftAxis.length >= 3 &&
      Array.isArray(matrix.spectra) && matrix.spectra.length > 0, label + '的矩阵维度无效。');
    const axis = matrix.shiftAxis;
    requireValid(axis.every((x, index) => Number.isFinite(x) && (!index || x > axis[index - 1])),
      label + '的原始横轴必须是严格升序的有限数值。');
    if (mode === RamanEngine.PL_RELATIVE_MODE) {
      const conversion = matrix.plShiftConversion;
      requireValid(isObject(conversion) && conversion.sourceUnit === 'cm-1' &&
        conversion.method === 'excitation_wavenumber_minus_shift' &&
        Number.isFinite(conversion.excitationNm) && conversion.excitationNm > 0,
      label + '的 PL 波数转换记录无效。');
      RamanEngine.convertPlShiftAxis(axis, conversion.excitationNm);
      RamanEngine.convertPlShiftAxis(axis, conversion.excitationNm, 'pl_nm');
    } else {
      requireValid(matrix.plShiftConversion == null, label + '的转换记录与原始横轴单位不一致。');
      requireValid(!mode || mode === 'raman_cm' || axis[0] > 0, label + '的 PL 横轴必须为正。');
      if (mode === 'pl_ev' || mode === 'pl_nm') {
        RamanEngine.convertSpectralAxis({ shiftAxis: axis, spectra: [] }, mode, mode === 'pl_ev' ? 'pl_nm' : 'pl_ev');
      }
    }
    requireValid(matrix.spectra.every(column => Array.isArray(column) && column.length === axis.length &&
      column.every(Number.isFinite)), label + '存在长度不一致、空值或非有限强度。');
    requireValid(matrix.columnLabels == null || (Array.isArray(matrix.columnLabels) &&
      matrix.columnLabels.length === matrix.spectra.length && matrix.columnLabels.every(x => typeof x === 'string')),
      label + '的光谱列标签无效。');
    requireValid(matrix.fileName === undefined || typeof matrix.fileName === 'string', label + '的来源文件名无效。');
    const sourceAngles = matrix.importDiagnostics?.columnOpticalAnglesDeg;
    requireValid(sourceAngles == null || (Array.isArray(sourceAngles) &&
      sourceAngles.length === matrix.spectra.length && sourceAngles.every(Number.isFinite)), label + '的逐列光学角度无效。');
  }

  function validateSnapshot(snap) {
    requireValid(isObject(snap) && (snap.app === undefined || snap.app === 'PolarisView'), '无效的 PolarisView 工程文件。');
    if (snap.type === PROJECT_TYPE) {
      requireValid(snap.schemaVersion === 1 && isObject(snap.workspaces), '不支持的项目版本。');
      const parts = snap.workspaces;
      requireValid(Object.keys(parts).every(k => Object.hasOwn(sectionTypes, k)) &&
        (parts.raman || parts.matrix) && Object.hasOwn(sectionTypes, snap.active) && parts[snap.active],
        '项目缺少工作区数据。');
      for (const [id, type] of Object.entries(sectionTypes)) {
        const part = parts[id];
        if (part === null) continue;
        requireValid(part?.type === type && validateSnapshot(part) === id, labels[id] + ' 快照无效。');
      }
      if (snap.cropLink != null) {
        const { enabled, base } = snap.cropLink;
        requireValid(parts.raman && parts.matrix && typeof enabled === 'boolean' &&
          (base === null || (Array.isArray(base) && base.length === 2 && base.every(Number.isFinite) &&
            base[0] < base[1])), '项目中的 X 轴联动信息无效。');
      }
      return 'project';
    }
    // Retired project files remain portable in backups. Never execute their processing settings.
    if (['polarisview_data_snapshot', 'polarisview_matrix_snapshot'].includes(snap.type)) {
      requireValid(snap.schemaVersion === 1 && typeof snap.fileName === 'string' && snap.fileName &&
        Array.isArray(snap.sheets) && new Set(snap.sheets.map(t => t.name)).size === snap.sheets.length &&
        snap.sheets.some(t => t.name === snap.activeSheetName) && snap.sheets.every(t =>
          typeof t.name === 'string' && Array.isArray(t.rows) && t.rows.every(r => Array.isArray(r) &&
          r.every(v => v == null || typeof v === 'string' || Number.isFinite(v) || typeof v === 'boolean'))) &&
        isObject(snap.params) && (snap.type === 'polarisview_matrix_snapshot' ||
          (Array.isArray(snap.params.ys) && Number.isInteger(snap.params.headerRows) && Array.isArray(snap.steps))),
        '通用数据项目结构无效。');
      return 'matrix';
    }
    const raman = snap.type === 'polarisview_raman_snapshot';
    requireValid(raman || snap.type === 'polarisview_single_snapshot', '不支持的 PolarisView 工程类型。');
    const version = snap.schemaVersion ?? 1;
    requireValid(Number.isInteger(version) && version >= 1 && version <= (raman ? 4 : 2), '此工程格式版本不受支持。');
    validateSettings(snap.settings ?? {});
    if (raman) {
      requireValid(snap.spectralMode === undefined || SPECTRAL_MODES.has(snap.spectralMode), '工程的显示横轴单位无效。');
      for (const mode of [snap.nativeSpectralMode, snap.refNativeSpectralMode]) {
        requireValid(mode === undefined || SPECTRAL_MODES.has(mode) ||
          (version === 4 && mode === RamanEngine.PL_RELATIVE_MODE && ['pl_nm', 'pl_ev'].includes(snap.spectralMode)),
        '工程的原始光谱横轴单位无效。');
      }
      validateMatrix(snap.rawMatrix, '主光谱', snap.nativeSpectralMode);
      if (snap.nativeSpectralMode && snap.spectralMode) {
        requireValid((snap.nativeSpectralMode === 'raman_cm') === (snap.spectralMode === 'raman_cm'),
          '原始与显示横轴跨 Raman / PL 类型，缺少有效的换算依据。');
      }
      if (snap.refRawMatrix != null) {
        validateMatrix(snap.refRawMatrix, '对照光谱', snap.refNativeSpectralMode);
        requireValid(snap.refRawMatrix.spectra.length > 1 && snap.rawMatrix.spectra.length > 1, '叠加对照要求每份矩阵至少两条光谱。');
      }
      if (snap.windows !== undefined) validateWindows(snap.windows);
    } else {
      requireValid(Array.isArray(snap.rawPoints) && snap.rawPoints.length > 0 && snap.rawPoints.every(pt =>
        isObject(pt) && Number.isFinite(pt.rawX ?? pt.angle) && Number.isFinite(pt.angle) && Number.isFinite(pt.y)),
        '单通道项目含无效角度或强度。');
      for (const key of ['metadata', 'sourceMetadata', 'parserDiagnostics', 'analysisGroupVisibility', 'overlayConfig', 'imageFilters']) {
        requireValid(snap[key] == null || isObject(snap[key]), '无效的工程字段 ' + key + '。');
      }
      if (snap.parserDiagnostics) {
        for (const key of ['totalLines', 'acceptedLines', 'rejectedLines', 'skippedLines']) {
          requireValid(Number.isSafeInteger(snap.parserDiagnostics[key]) && snap.parserDiagnostics[key] >= 0, '解析统计无效。');
        }
        requireValid(Array.isArray(snap.parserDiagnostics.rejected), '被拒绝行记录无效。');
      }
      requireValid(snap.rawText === undefined || typeof snap.rawText === 'string', '工程的原始文本无效。');
      requireValid(snap.overlayImageName === undefined || typeof snap.overlayImageName === 'string', '叠图来源名称无效。');
      requireValid(snap.analysisId === undefined || typeof snap.analysisId === 'string', '工程的 Analysis ID 无效。');
      requireValid(snap.pinnedComparisons === undefined || (Array.isArray(snap.pinnedComparisons) &&
        snap.pinnedComparisons.length <= 3 && snap.pinnedComparisons.every(item => isObject(item) &&
          typeof item.name === 'string' && /^#[\da-f]{6}$/i.test(item.color) &&
          Array.isArray(item.fitCurve) && item.fitCurve.every(pt =>
            Array.isArray(pt) && pt.length === 2 && pt.every(Number.isFinite)))), '对比批次格式无效。');
    }
    return raman ? 'raman' : 'single';
  }

  async function sha256(data) {
    requireValid(global.crypto?.subtle, '当前环境无法计算 SHA-256。');
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    const hash = await global.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  }

  async function readArchiveBytes(file) {
    requireValid(file && file.size <= MAX_ARCHIVE_BYTES, '归档文件超过 128 MiB，请按项目分别导入。');
    return file.arrayBuffer();
  }

  function parseArchive(bytes) {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  }

  async function readArchive(file) {
    return parseArchive(await readArchiveBytes(file));
  }

  class ProjectArchiveStore {
    async open() {
      requireValid(global.indexedDB, '浏览器本地存档不可用，可从当前工作区另存文件。');
      if (!this.dbPromise) {
        this.dbPromise = new Promise((resolve, reject) => {
          const req = global.indexedDB.open(DB_NAME, DB_VERSION);
          let expired = false;
          const timer = global.setTimeout(() => {
            expired = true;
            reject(new Error('本地存档打开超时，请关闭其他存档窗口后重试。'));
          }, 5000);
          const fail = message => {
            global.clearTimeout(timer);
            expired = true;
            reject(new Error(message));
          };
          req.onupgradeneeded = () => {
            if (expired) { req.transaction.abort(); return; }
            if (!req.result.objectStoreNames.contains(STORE_NAME)) {
              const store = req.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
              store.createIndex('savedAt', 'savedAt', { unique: false });
            }
          };
          req.onerror = () => fail(req.error?.message || '无法打开本地存档。');
          req.onblocked = () => fail('其他标签页阻止打开本地存档，请关闭它们后重试。');
          req.onsuccess = () => {
            global.clearTimeout(timer);
            if (expired) { req.result.close(); return; }
            req.result.onversionchange = () => {
              req.result.close();
              this.dbPromise = null;
            };
            resolve(req.result);
          };
        }).catch(error => {
          this.dbPromise = null;
          throw error;
        });
      }
      return this.dbPromise;
    }

    async transact(mode, run) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
        const store = tx.objectStore(STORE_NAME);
        tx.onabort = () => reject(tx.error || new Error('本地存档事务已取消。'));
        try {
          const result = run(store);
          tx.oncomplete = () => resolve(result?.result);
        } catch (error) {
          tx.abort();
          reject(error);
        }
      });
    }

    async list() {
      const rows = await this.transact('readonly', store => store.getAll());
      return rows.sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
    }

    async put(record) {
      await this.addAll([record]);
      return record;
    }

    async addAll(records) {
      await this.transact('readwrite', store => {
        for (const record of records) store.add(record);
      });
    }

    remove(id) {
      return this.transact('readwrite', store => store.delete(id));
    }
  }

  class ProjectArchiveController {
    constructor() {
      this.store = new ProjectArchiveStore();
      this.cache = [];
      this.searchTerm = '';
      this.filterMode = 'all';
      this.activeProjectId = null;
      this.activeSource = null;
      this.fileProjects = new Map();
      this.projectSession = {};
      this.busy = false;
    }

    escapeHtml(str) {
      return String(str ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
    }

    announce(msg, isError = false) {
      const status = document.getElementById('projectArchiveStatus');
      if (status) {
        status.setAttribute('aria-live', isError ? 'assertive' : 'polite');
        status.textContent = msg;
        status.dataset.error = String(isError);
      }
      if (global.workspaceRouter?.announce) {
        global.workspaceRouter.announce(msg, isError);
      } else if (global.ramanStudio?.showToast) {
        global.ramanStudio.showToast(msg, isError);
      }
    }

    detectActiveProjectContext() {
      if (global.ramanStudio?.rawMatrix || matrixApp()?.state.rawRows.length) return 'project';
      return global.app?.currentRawPoints?.length ? 'single' : null;
    }

    // Project identity survives switching pages, changing sheets and filling an empty workspace.
    // Data identity is checked separately across the asynchronous file picker and hashing.
    captureSources() {
      const studio = global.ramanStudio, data = matrixApp()?.state;
      return {
        session: this.projectSession, raman: studio?.rawMatrix, reference: studio?.refRawMatrix,
        loading: data?.loading || null,
        book: data?.projectId, rows: data?.rawRows.length ? data.rawRows : null,
        single: global.app?.currentRawPoints, ramanImport: studio?.primaryImportId,
        referenceImport: studio?.referenceImportId, singleImport: global.app?.dataImportId
      };
    }

    checkSources(before) {
      const now = this.captureSources();
      requireValid(Object.keys(before).every(key => now[key] === before[key]), '操作期间数据已切换，请重试。');
    }

    assertImportsComplete() {
      requireValid(!global.app?.pendingFile || global.app.pendingFile !== global.app.dataImportId,
        '单通道偏振正在导入，请完成后再保存。');
      requireValid(!global.ramanStudio?.io?.loading, 'Raman / PL 正在导入，请完成后再保存。');
      requireValid(!matrixApp()?.state.loading, '数据处理正在导入，请完成后再保存。');
    }

    async prepareSave(before) {
      this.assertImportsComplete();
      this.checkSources(before);
      const studio = global.ramanStudio;
      await Promise.all([studio?.rawMatrix?.fingerprintPromise, studio?.refRawMatrix?.fingerprintPromise,
        global.app?.fingerprintPromise]);
      this.checkSources(before);
      if (studio?.rawMatrix) {
        try { studio.validateProjectDraft?.(); }
        catch (e) { throw new Error('Raman / PL · ' + e.message); }
      }
      try { await matrixApp()?.syncForSave(); }
      catch (e) { throw new Error('数据处理 · ' + e.message); }
      this.checkSources(before);
    }

    attachSingleResult(points) {
      // Only a successful transfer belongs to this project across page changes.
      if (this.detectActiveProjectContext() === 'project') this.projectSession.singleSource = points;
    }

    includeSingle() {
      return global.app?.currentRawPoints?.length &&
        (global.workspaceRouter?.mode === 'single' || this.projectSession.singleSource === global.app.currentRawPoints);
    }

    buildProjectSnapshot() {
      const raman = global.ramanStudio?.rawMatrix ? global.ramanStudio.io.buildSnapshotPayload() : null;
      let matrix = null;
      try {
        if (matrixApp()?.state.rawRows.length) matrix = matrixApp().buildProject();
      } catch (e) { throw new Error('数据处理 · ' + e.message); }
      const workspaces = { raman, matrix, single: this.includeSingle() ? this.buildSingleSnapshot() : null };
      const page = global.workspaceRouter?.mode;
      const active = workspaces[page] ? page : raman ? 'raman' : 'matrix';
      return { app: 'PolarisView', type: PROJECT_TYPE, schemaVersion: 1, savedAt: new Date().toISOString(),
        version: global.POLARISVIEW_VERSION, active, workspaces,
        cropLink: raman && matrix ? matrixApp().projectCropLink() : null };
    }

    buildSingleSnapshot() {
      const app = global.app;
      if (!app || !app.currentRawPoints?.length) return null;
      const valOf = (id, fb = '') => { const el = document.getElementById(id); return el ? el.value : fb; };
      const chkOf = (id, fb = false) => { const el = document.getElementById(id); return el ? Boolean(el.checked) : fb; };
      const metadata = {};
      for (const id of SINGLE_METADATA_IDS) metadata[id] = valOf(id, '');
      return {
        app: 'PolarisView',
        type: 'polarisview_single_snapshot',
        schemaVersion: 2,
        version: global.POLARISVIEW_VERSION || '9.7.0',
        savedAt: new Date().toISOString(),
        rawPoints: app.currentRawPoints.map(p => ({ rawX: p.rawX ?? p.angle, angle: p.angle, y: p.y })),
        rawText: app.currentRawText || '',
        analysisId: app.analysisId || '',
        parserDiagnostics: app.parserDiagnostics ? structuredClone(app.parserDiagnostics) : null,
        sourceMetadata: app.sourceMetadata ? JSON.parse(JSON.stringify(app.sourceMetadata)) : null,
        metadata,
        pinnedComparisons: Array.isArray(app.pinnedComparisons) ? JSON.parse(JSON.stringify(app.pinnedComparisons)) : [],
        analysisGroupVisibility: app.analysisGroupVisibility ? { ...app.analysisGroupVisibility } : null,
        overlayImageName: app.overlayManager?.imageName || '',
        overlayConfig: app.overlayManager?.overlayConfig ? { ...app.overlayManager.overlayConfig } : null,
        imageFilters: app.overlayManager?.imageFilters ? { ...app.overlayManager.imageFilters } : null,
        settings: {
          angleOffset: typeof app.getSingleAngleOffset === 'function' ? app.getSingleAngleOffset() : 0,
          angleMultiplier: valOf('angleMultiplier', '2'),
          baselineAlgo: valOf('baselineAlgo', 'none'),
          clampZero: chkOf('clampZero', false),
          constMode: valOf('constMode', 'min'),
          customConstVal: valOf('customConstVal', '0'),
          airplsLambda: valOf('airplsLambda', '4'),
          aslsLambda: valOf('aslsLambda', '4'),
          aslsP: valOf('aslsP', '0.01'),
          snipWindow: valOf('snipWindow', '12'),
          rubberbandSeg: valOf('rubberbandSeg', '4'),
          polyDegree: valOf('polyDegree', '2'),
          movingMinWindow: valOf('movingMinWindow', '15'),
          g1Start: valOf('g1Start', '0'),
          g1End: valOf('g1End', '36'),
          g2Start: valOf('g2Start', '18'),
          g2End: valOf('g2End', '54'),
          g3Start: valOf('g3Start', '36'),
          g3End: valOf('g3End', '72'),
          autoPhaseLock: chkOf('autoPhaseLock', false),
          analysisMode: valOf('analysisMode', 'independent_cycles'),
          filterType: valOf('filterType', 'none'),
          smoothSlider: valOf('smoothSlider', '2'),
          enableSpline: chkOf('enableSpline', false),
          polarStartAngle: valOf('polarStartAngle', '0'),
          polarGridInterval: valOf('polarGridInterval', '30'),
          errorType: valOf('errorType', 'sd'),
          radiusZeroBased: chkOf('radiusZeroBased', false),
          activeView: app.activeView || 'polar'
        }
      };
    }

    getSelectedImportScope() {
      return document.getElementById('projectArchiveImportScope')?.value || 'full';
    }

    getScopeLabel(scope) {
      if (scope === 'params_only') return '仅套用参数';
      if (scope === 'windows_only') return '仅导入峰位窗口';
      return '完整恢复';
    }

    restoreSingleSnapshot(snap, scope = 'full') {
      const app = global.app;
      if (!app || snap?.type !== 'polarisview_single_snapshot') {
        throw new Error('无效的单通道偏振工程快照。');
      }
      if (scope === 'windows_only') {
        throw new Error('单通道偏振项目不包含峰位窗口，请选择「完整恢复」或「仅套用处理与校准参数」。');
      }
      if (scope === 'full' && (!Array.isArray(snap.rawPoints) || !snap.rawPoints.length)) {
        throw new Error('快照缺少单通道原始数据，无法完整恢复。');
      }
      if (scope !== 'full' && (!Array.isArray(app.currentRawPoints) || !app.currentRawPoints.length)) {
        throw new Error('请先载入单通道数据，再仅套用处理与校准参数。');
      }
      const cfg = snap.settings || {};
      const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined && v !== null) el.value = String(v); };
      const setChk = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.checked = Boolean(v); };

      if (scope === 'full') {
        for (const id of SINGLE_METADATA_IDS) setVal(id, snap.metadata?.[id] ?? '');
        app.dataImportId++;
        app.fingerprintRequestId = (app.fingerprintRequestId || 0) + 1;
        app.currentPresetKey = null;
        setVal('presetSelector', '');
        app.store?.setState({ currentDatasetName: snap.sourceMetadata?.fileName || 'Restored_Project' });
        app.analysisId = snap.analysisId || '';
        app.parserDiagnostics = snap.parserDiagnostics ? structuredClone(snap.parserDiagnostics) :
          { totalLines: snap.rawPoints.length, acceptedLines: snap.rawPoints.length, rejectedLines: 0, skippedLines: 0, rejected: [], unavailable: true };
        app.sourceMetadata = snap.sourceMetadata ? structuredClone(snap.sourceMetadata) :
          { fileName: 'Restored_Project', sourceType: 'archive' };
        app.currentRawPoints = snap.rawPoints.map(pt => ({ rawX: pt.rawX ?? pt.angle, angle: pt.angle, y: pt.y }));
        app.currentRawText = snap.rawText || app.currentRawPoints.map(pt => pt.rawX + '\t' + pt.y).join('\n');
        setVal('rawDataInput', app.currentRawText);
        app.analysisGroupVisibility = { group1: true, group2: true, group3: true, ...snap.analysisGroupVisibility };
        app.chartManager?.setGroupVisibility(app.analysisGroupVisibility);
        app.pinnedComparisons = structuredClone(snap.pinnedComparisons || []);
        app.syncComparisonUi?.();
        app.updateSourceFingerprintDisplay?.();
      }

      setVal('angleMultiplier', cfg.angleMultiplier ?? cfg.opticalMultiplier ?? 2);
      setVal('baselineAlgo', cfg.baselineAlgo ?? cfg.baselineMethod ?? 'none');
      setChk('clampZero', cfg.clampZero ?? false);
      setVal('constMode', cfg.constMode);
      setVal('customConstVal', cfg.customConstVal);
      setVal('airplsLambda', cfg.airplsLambda);
      setVal('aslsLambda', cfg.aslsLambda);
      setVal('aslsP', cfg.aslsP);
      setVal('snipWindow', cfg.snipWindow);
      setVal('rubberbandSeg', cfg.rubberbandSeg);
      setVal('polyDegree', cfg.polyDegree);
      setVal('movingMinWindow', cfg.movingMinWindow);
      setVal('g1Start', cfg.g1Start);
      setVal('g1End', cfg.g1End);
      setVal('g2Start', cfg.g2Start);
      setVal('g2End', cfg.g2End);
      setVal('g3Start', cfg.g3Start);
      setVal('g3End', cfg.g3End);
      setChk('autoPhaseLock', cfg.autoPhaseLock);
      setVal('analysisMode', cfg.analysisMode);
      setVal('filterType', cfg.filterType);
      setVal('smoothSlider', cfg.smoothSlider);
      setChk('enableSpline', cfg.enableSpline);
      setVal('polarStartAngle', cfg.polarStartAngle);
      setVal('polarGridInterval', cfg.polarGridInterval);
      setVal('errorType', cfg.errorType);
      setChk('radiusZeroBased', cfg.radiusZeroBased);

      // 同步所有滑块的数值显示标签
      for (const sliderId of ['airplsLambda', 'aslsLambda', 'aslsP', 'snipWindow', 'rubberbandSeg', 'polyDegree', 'movingMinWindow', 'smoothSlider']) {
        const el = document.getElementById(sliderId);
        if (el) el.dispatchEvent(new Event('input', { bubbles: true }));
      }

      if (typeof app.updateBaselineControls === 'function') {
        app.updateBaselineControls(cfg.baselineAlgo ?? cfg.baselineMethod ?? 'none');
      }
      if (typeof app.applyFilterConfig === 'function') {
        app.applyFilterConfig();
      }
      if (scope === 'full') app.overlayManager?.clearImage();
      if (scope === 'full' && snap.overlayConfig) app.overlayManager?.updateConfig(snap.overlayConfig);
      if (scope === 'full' && snap.imageFilters) app.overlayManager?.updateFilters(snap.imageFilters);
      if (typeof app.setSingleAngleOffset === 'function') {
        app.setSingleAngleOffset(Number(cfg.angleOffset) || 0);
      }
      if (typeof app.processAndRender === 'function') {
        app.processAndRender();
      }
      if (scope === 'full' && cfg.activeView && typeof app.switchToView === 'function') {
        app.switchToView(cfg.activeView);
      }
      return snap.sourceMetadata?.fileName || snap.metadata?.metaSampleId || '单通道偏振项目';
    }

    buildCurrentRecord(customTitle = '', note = '', parentId = null) {
      const ctx = this.detectActiveProjectContext();
      if (!ctx) return null;
      const payload = ctx === 'project' ? this.buildProjectSnapshot() : this.buildSingleSnapshot();
      if (!payload) return null;
      const fallback = ctx === 'project' ? 'PolarisView' : payload.metadata?.metaSampleId || 'Single_Channel_Data';
      const { mode, summary } = this.describeSnapshot(payload, fallback);
      const current = this.getFileProject(ctx);
      return {
        id: newId(),
        integrityOrigin: current?.integrityOrigin === 'legacy_unverified' ? 'legacy_unverified' : 'local',
        parentId,
        title: customTitle.trim() || current?.title || this.suggestDefaultTitle(),
        note: note === null ? current?.note || '' : note.trim(),
        mode,
        savedAt: payload.savedAt,
        summary,
        payload
      };
    }

    formatBytes(bytes) {
      const n = Number(bytes) || 0;
      if (n <= 0) return '';
      if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
      return `${Math.max(1, Math.round(n / 1024))} KB`;
    }

    suggestDefaultTitle() {
      const ctx = this.detectActiveProjectContext();
      if (ctx === 'project') {
        const fn = global.ramanStudio?.rawMatrix?.fileName || matrixApp()?.state.fileName || 'PolarisView';
        return fn.replace(/\.[^.]+$/, '');
      }
      if (ctx === 'single') {
        const fn = global.app?.sourceMetadata?.fileName || global.app?.metadata?.sampleId || 'Single_Channel_Project';
        return fn.replace(/\.[^.]+$/, '');
      }
      return '';
    }

    formatTime(iso) {
      if (typeof iso !== 'string' || !Number.isFinite(Date.parse(iso))) return '';
      try {
        const d = new Date(iso);
        const pad = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
      } catch {
        return iso.slice(0, 16).replace('T', ' ');
      }
    }

    async refreshList() {
      const request = (this.listRequest || 0) + 1;
      this.listRequest = request;
      const rows = await this.store.list();
      if (request !== this.listRequest) return;
      this.cache = rows;
      this.updateHeaderBadge();
      const backup = document.getElementById('btnArchiveExportAll');
      if (backup) backup.disabled = !rows.length;
      this.renderList();
    }

    async refreshAfterCommit() {
      try {
        await this.refreshList();
        return '';
      } catch (error) {
        return '。历史列表刷新失败：' + error.message;
      }
    }

    updateHeaderBadge() {
      const badge = document.getElementById('projectArchiveCountBadge');
      if (!badge) return;
      const n = this.cache.length;
      badge.textContent = n > 0 ? String(n) : '';
      badge.hidden = n === 0;
    }

    renderList() {
      const container = document.getElementById('projectArchiveList');
      if (!container) return;
      const q = this.searchTerm.trim().toLowerCase();
      const filtered = this.cache.filter(item => {
        if (this.filterMode !== 'all' && item.mode !== this.filterMode && !item.summary?.sections?.includes(this.filterMode)) return false;
        if (!q) return true;
        const hay = `${item.title} ${item.note} ${item.summary?.fileName || ''} ${item.mode}`.toLowerCase();
        return hay.includes(q);
      });

      if (filtered.length === 0) {
        container.innerHTML = `<div style="padding:1.25rem;text-align:center;color:var(--text-muted);font-size:0.8rem;">${this.cache.length === 0 ? '暂无已保存的历史项目。载入光谱或单通道数据后，点击上方「保存到历史库」即可随时回溯。' : '未找到匹配的历史项目。'}</div>`;
        return;
      }

      container.innerHTML = '';
      for (const item of filtered) {
        const row = document.createElement('div');
        row.className = 'archive-item-card';
        const modeLabel = labels[item.mode];
        const modeColor = item.mode === 'raman' ? '#2563eb' : '#087168';
        const s = item.summary || {};
        const metaParts = [];
        if (item.mode === 'project') {
          metaParts.push(s.sections.map(id => labels[id]).join(' + '));
        } else if (item.mode === 'raman' || item.mode === 'matrix') {
          metaParts.push(`${s.rowCount || 0} 点 × ${s.spectrumCount || 0} ${item.mode === 'matrix' ? '列' : '谱'}`);
          if (s.peakCount) metaParts.push(`${s.peakCount} 个峰位窗口`);
          if (Math.abs(s.shiftOffset || 0) > 1e-6) metaParts.push(`Δω ${s.shiftOffset > 0 ? '+' : ''}${Number(s.shiftOffset).toFixed(2)}`);
        } else {
          metaParts.push(`${s.pointCount || 0} 个数据点`);
        }
        if (Math.abs(s.angleOffset || 0) > 1e-6) metaParts.push(`Δθ ${s.angleOffset > 0 ? '+' : ''}${Number(s.angleOffset).toFixed(1)}°`);
        if (s.hasRefMatrix) metaParts.push('含对照矩阵');
        if (s.fileName) metaParts.push(s.fileName);
        if (s.spectralMode) metaParts.push({ raman_cm: 'cm⁻¹', pl_nm: 'nm', pl_ev: 'eV' }[s.spectralMode] || s.spectralMode);
        if (item.parentId) metaParts.push('修订');
        metaParts.push(item.integrityOrigin === 'legacy_unverified' ? '源归档无校验值' :
          (item.payloadSha256 ? '含 SHA-256' : '旧记录 · 无校验值'));
        const sizeLabel = this.formatBytes(s.approxBytes);
        if (sizeLabel) metaParts.push(sizeLabel);

        row.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.5rem;">
            <div style="min-width:0;flex:1;">
              <div style="display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap;">
                <span style="display:inline-block;padding:0.08rem 0.42rem;border-radius:999px;font-size:0.68rem;font-weight:700;background:${modeColor}1a;color:${modeColor};">${modeLabel}</span>
                <strong style="font-size:0.84rem;word-break:break-word;">${this.escapeHtml(item.title)}</strong>
                ${s.calibrated ? '<span style="font-size:0.66rem;padding:0.06rem 0.35rem;border-radius:4px;background:rgba(217,119,6,0.14);color:#b45309;font-weight:600;">含偏移</span>' : ''}
              </div>
              <div style="font-size:0.71rem;color:var(--text-muted);margin-top:0.2rem;">
                ${this.escapeHtml(this.formatTime(item.savedAt))} · ${this.escapeHtml(metaParts.join(' · '))}
              </div>
              ${item.note ? `<div style="font-size:0.73rem;color:var(--text-main);margin-top:0.22rem;">${this.escapeHtml(item.note)}</div>` : ''}
            </div>
            <div class="archive-row-actions">
              <button class="btn btn-primary btn-xs btn-archive-open" type="button">打开恢复</button>
              <button class="btn btn-secondary btn-xs btn-archive-saveas" type="button" title="选择本地目录另存为 .polaris.json 文件">另存为</button>
              <button class="btn btn-secondary btn-xs btn-archive-export" type="button" title="快速下载 .polaris.json 文件">导出</button>
              <button class="btn btn-secondary btn-xs btn-archive-del" type="button" title="从历史库删除">删除</button>
            </div>
          </div>
        `;
        if (item.payloadSha256 || item.originId || item.parentId) {
          const details = document.createElement('details');
          details.className = 'archive-item-details';
          const heading = document.createElement('summary');
          heading.textContent = '记录标识与完整性';
          details.append(heading);
          const fields = [
            ['本地记录 ID', item.id], ['来源记录 ID', item.originId], ['父修订 ID', item.parentId],
            ['项目数据 SHA-256', item.payloadSha256]
          ];
          for (const [key, value] of fields) {
            if (!value) continue;
            const field = document.createElement('div');
            field.textContent = key + ' · ' + value;
            details.append(field);
          }
          row.append(details);
        }
        row.querySelector('.btn-archive-open').addEventListener('click', () => {
          const scope = this.getSelectedImportScope();
          if (scope === 'full' && projectMode(item.mode) === 'project' && this.detectActiveProjectContext() === 'project' &&
              !global.confirm('恢复「' + item.title + '」将替换 Raman / PL 和数据处理的当前内容，包括空工作区。未保存的更改将丢失。')) return;
          this.run('正在校验并恢复项目…', () => this.openRecord(item, scope));
        });
        row.querySelector('.btn-archive-saveas').addEventListener('click', () => this.run('正在另存项目…', () => this.saveAsRecordFile(item)));
        row.querySelector('.btn-archive-export').addEventListener('click', () => this.run('正在校验并导出项目…', () => this.exportRecordFile(item)));
        row.querySelector('.btn-archive-del').addEventListener('click', () => this.run('正在删除历史记录…', async () => {
          if (!global.confirm('删除历史库中的「' + item.title + '」？')) {
            this.announce('已取消删除。');
            return;
          }
          await this.store.remove(item.id);
          if (this.activeProjectId === item.id) this.activeProjectId = null;
          const warning = await this.refreshAfterCommit();
          if (document.getElementById('projectArchiveDialog')?.open) this.syncDialogSaveState();
          this.announce('已删除历史项目：' + item.title + warning, Boolean(warning));
        }));
        container.appendChild(row);
      }
    }

    getActiveSource(mode) {
      return projectMode(mode) === 'project' ? this.projectSession : global.app?.currentRawPoints;
    }

    validateForRestore(snap, scope) {
      const mode = validateSnapshot(snap);
      requireValid(snap.type !== 'polarisview_matrix_snapshot', '旧版二维滤波工程可继续备份和导出。请用 8.1 打开并导出原始矩阵，在新工作台重新映射。');
      requireValid(['full', 'params_only', 'windows_only'].includes(scope), '打开范围无效。');
      if (mode === 'project') {
        const parts = snap.workspaces;
        if (scope !== 'full') {
          requireValid(parts.raman, '该项目没有 Raman / PL 数据，数据处理请使用完整恢复。');
          this.validateForRestore(parts.raman, scope);
        } else {
          for (const part of Object.values(parts)) if (part) this.validateForRestore(part, scope);
        }
        return mode;
      }
      if (mode === 'matrix') {
        requireValid(scope === 'full', '数据处理项目请使用完整恢复。');
        return mode;
      }
      const cfg = snap.settings || {};
      if (mode === 'single') {
        requireValid(scope !== 'windows_only', '单通道项目没有峰位窗口。');
        requireValid(scope === 'full' || global.app?.currentRawPoints?.length, '请先载入单通道数据。');
        validateControls({ ...cfg, baselineAlgo: cfg.baselineAlgo ?? cfg.baselineMethod }, {
          ...Object.fromEntries(['baselineAlgo', 'constMode', 'analysisMode', 'filterType', 'airplsLambda', 'aslsLambda',
            'aslsP', 'snipWindow', 'rubberbandSeg', 'polyDegree', 'movingMinWindow', 'smoothSlider',
            'polarStartAngle', 'polarGridInterval', 'errorType'].map(id => [id, id]))
        });
        requireValid(cfg.activeView === undefined || ['polar', 'cartesian', 'baseline', 'unified', 'residual', 'dual', 'overlay'].includes(cfg.activeView),
          '单通道视图无效。');
        return mode;
      }
      const studio = global.ramanStudio;
      if (scope !== 'full') {
        requireValid(studio?.rawMatrix, '请先载入当前光谱数据。');
        requireValid(snap.spectralMode && snap.spectralMode === studio.spectralMode,
          '源项目与当前光谱的横轴单位不同或未知，请先确认单位。');
      }
      if (scope === 'windows_only') requireValid(snap.windows?.length, '该项目没有可导入的峰位窗口。');
      if (scope !== 'windows_only') {
        validateControls(cfg, {
          scanPreset: 'ramanSelectScanPreset', opticalFactor: 'ramanSelectOpticalFactor', polarConfig: 'ramanSelectPolarConfig',
          rotationDir: 'ramanSelectRotationDir', siTempPreset: 'ramanSelectSiTemp', baselineMethod: 'ramanSelectBaseline',
          clickAction: 'ramanSelectClickAction', displayMode: 'ramanSelectSpectrumDisplay', cycleMode: 'ramanSelectCycleMode'
        });
      }
      return mode;
    }

    async verifyIntegrity(value, integrity) {
      if (integrity === undefined) return;
      requireValid(typeof integrity === 'string' && /^[0-9a-f]{64}$/.test(integrity), 'SHA-256 校验值格式无效。');
      requireValid(await sha256(JSON.stringify(value)) === integrity, 'SHA-256 校验失败，文件内容与导出时不一致。');
    }

    async openRecord(record, explicitScope = null) {
      try {
        const scope = explicitScope || this.getSelectedImportScope();
        const before = this.captureSources();
        await this.verifyIntegrity(record.payload, record.payloadSha256);
        this.checkSources(before);
        await this.applyRecord(record, scope);
        return true;
      } catch (error) {
        this.announce('恢复历史项目失败：' + error.message, true);
        return false;
      }
    }

    async applyRecord(record, scope) {
      const mode = this.validateForRestore(record.payload, scope);
      await this.restoreProject(record.payload, mode, scope, record.summary.fileName);
      if (scope === 'full') {
        this.activeProjectId = record.id;
        this.activeSource = this.getActiveSource(projectMode(mode));
        this.fileProjects.delete(projectMode(mode));
      }
      document.getElementById('projectArchiveDialog')?.close();
      this.announce('已' + this.getScopeLabel(scope) + '：' + record.title +
        (record.integrityOrigin === 'legacy_unverified' || !record.payloadSha256 ? '。源归档没有校验值，请核对来源。' : '') +
        this.restoredImageNotice(record.payload, scope));
    }

    async restoreProject(payload, mode, scope, fileName) {
      if (scope === 'full' && projectMode(mode) === 'project') {
        // Earlier files stored one processing section. The absent section starts empty.
        const { raman, matrix, single } = mode === 'project' ? payload.workspaces : { [mode]: payload };
        const before = this.captureSources();
        if (matrix) await this.ensureMatrix();
        this.checkSources(before);
        // Preflight mapping, calculations, chart options and references before replacing either source.
        const applyMatrix = matrix && matrixApp().prepareProject(matrix);
        const studio = global.ramanStudio;
        if (raman?.refRawMatrix) studio.validateReference(
          { ...raman.refRawMatrix, nativeSpectralMode: raman.refNativeSpectralMode },
          { ...raman.rawMatrix, nativeSpectralMode: raman.nativeSpectralMode });
        if (raman) studio.io.restoreSnapshotPayload(raman, fileName, 'full');
        else studio.clearProjectData();
        if (applyMatrix) {
          applyMatrix();
          if (mode === 'project') matrixApp().restoreCropLink(payload.cropLink);
        } else matrixApp()?.clearProjectData();
        if (single) this.restoreSingleSnapshot(single, 'full');
        else global.app.dataImportId++;
        this.projectSession = { singleSource: single ? global.app.currentRawPoints : null };
        this.fileProjects.clear();
        this.activeProjectId = this.activeSource = null;
        global.workspaceRouter.setMode(mode === 'project' ? payload.active : mode);
        return;
      }
      if (mode === 'project' || mode === 'raman') {
        global.ramanStudio.io.restoreSnapshotPayload(mode === 'project' ? payload.workspaces.raman : payload, fileName, scope);
        mode = 'raman';
      } else {
        this.restoreSingleSnapshot(payload, scope);
        if (scope === 'full') global.ramanStudio.primaryImportId++;
      }
      global.workspaceRouter?.setMode(mode);
    }

    async ensureMatrix() {
      if (matrixApp()?.ready) return;
      const frame = document.querySelector('#matrixFilterStage iframe');
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          frame.removeEventListener('load', loaded);
          reject(new Error('数据处理工作区加载超时。'));
        }, 10000);
        function loaded() {
          if (frame.contentDocument?.URL === 'about:blank') return;
          frame.removeEventListener('load', loaded);
          clearTimeout(timer);
          resolve();
        }
        frame.addEventListener('load', loaded);
        if (!frame.hasAttribute('src')) frame.src = frame.dataset.src;
      });
      requireValid(matrixApp()?.ready, '数据处理工作区未就绪。');
    }

    restoredImageNotice(payload, scope) {
      payload = payload.workspaces?.single || payload;
      return scope === 'full' && payload.overlayImageName ? '。请重新载入底图 ' + payload.overlayImageName : '';
    }

    async checkArchiveEnvelope(parsed) {
      requireValid(isObject(parsed), '项目文件应是 JSON 对象。');
      const { integrity, ...data } = parsed;
      await this.verifyIntegrity(data, integrity);
      return { data, integrity };
    }

    async openProjectFile(file, handle = null) {
      const before = this.captureSources();
      const bytes = await readArchiveBytes(file);
      const { data, integrity } = await this.checkArchiveEnvelope(parseArchive(bytes));
      requireValid(data.type !== 'polarisview_archive_bundle', '这是历史库备份包。请在「历史项目」中选择「导入到历史库」。');
      const { projectMeta, ...payload } = data;
      requireValid(projectMeta == null || isObject(projectMeta), '归档描述无效。');
      const mode = this.validateForRestore(payload, 'full');
      const fileHash = handle ? await sha256(bytes) : null;
      this.checkSources(before);
      const target = projectMode(mode);
      const singleName = global.app.currentRawPoints?.length && (global.app.sourceMetadata?.fileName || '当前偏振序列');
      const current = target === 'project' ? [
        before.raman && (before.raman.fileName || '当前光谱矩阵'), matrixApp()?.state.fileName,
        payload.workspaces?.single && singleName
      ].filter(Boolean).join('、') : singleName;
      const title = (typeof projectMeta?.title === 'string' && projectMeta.title.trim()) ||
        file.name.replace(/\.polaris\.json$|\.json$/i, '');
      if (current && !global.confirm('打开「' + title + '」将替换' +
        (target === 'project' ? '项目内各' : labels[mode]) + '工作区当前数据「' + current +
        '」。如需保留当前工作，请先取消并保存。')) {
        this.announce('已取消打开项目文件。');
        return false;
      }

      await this.restoreProject(payload, mode, 'full', file.name);
      if (this.activeSource && this.cache.some(row => row.id === this.activeProjectId && row.mode === mode)) {
        this.activeProjectId = null;
        this.activeSource = null;
      }
      const integrityOrigin = !integrity || projectMeta?.integrityOrigin === 'legacy_unverified' ? 'legacy_unverified' : 'verified_file';
      this.fileProjects.set(target, {
        source: this.getActiveSource(target), name: file.name, handle, fileHash, title,
        note: typeof projectMeta?.note === 'string' ? projectMeta.note : '',
        originId: typeof projectMeta?.recordId === 'string' ? projectMeta.recordId : null,
        parentId: typeof projectMeta?.parentId === 'string' ? projectMeta.parentId : null,
        integrityOrigin
      });
      document.getElementById('projectArchiveDialog')?.close();
      this.announce('已打开项目文件：' + file.name +
        (integrityOrigin === 'legacy_unverified' ? '。源归档没有校验值，请核对来源。' : '') +
        this.restoredImageNotice(payload, 'full'));
      return true;
    }

    chooseProjectFile() {
      if (this.busy) return;
      const chooseFallback = () => document.getElementById('projectOpenFileInput')?.click();
      if (typeof global.showOpenFilePicker !== 'function') {
        chooseFallback();
        return;
      }
      return this.run('正在选择项目文件…', async () => {
        let handle;
        try {
          [handle] = await global.showOpenFilePicker({ types: PROJECT_FILE_TYPES, multiple: false });
        } catch (error) {
          if (error.name === 'AbortError') {
            this.announce('已取消打开项目文件。');
            return false;
          }
          if (!['SecurityError', 'NotSupportedError'].includes(error.name)) throw error;
          this.announce('请选择项目文件。');
          chooseFallback();
          return;
        }
        if (!handle) return false;
        return this.openProjectFile(await handle.getFile(), handle);
      });
    }

    async buildPortableRecord(record) {
      validateSnapshot(record.payload);
      await this.verifyIntegrity(record.payload, record.payloadSha256);
      const data = {
        ...record.payload,
        projectMeta: {
          title: record.title, note: record.note, savedAt: record.savedAt,
          recordId: record.originId || record.id, parentId: record.parentId || null,
          integrityOrigin: record.integrityOrigin || (record.payloadSha256 ? 'local' : 'legacy_unverified')
        }
      };
      return { ...data, integrity: await sha256(JSON.stringify(data)) };
    }

    fileNameFor(record) {
      return ExportNames.file(ExportNames.clean(record.title, 'polaris_project'), '', 'polaris.json');
    }

    downloadFile(blob, fileName) {
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      link.href = url;
      link.download = fileName;
      link.click();
      global.setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.announce('已发起浏览器下载：' + fileName + '。请在下载列表确认文件完成。');
    }

    async chooseSaveHandle(fileName) {
      if (typeof global.showSaveFilePicker !== 'function') return null;
      try {
        return await global.showSaveFilePicker({ suggestedName: fileName, types: PROJECT_FILE_TYPES });
      } catch (error) {
        if (['SecurityError', 'NotSupportedError'].includes(error.name)) return null;
        throw error;
      }
    }

    async buildPortableBlob(buildData) {
      const data = await buildData();
      const encode = space => new Blob([JSON.stringify(data, null, space) + '\n'], { type: 'application/json;charset=utf-8' });
      let blob = encode(2);
      // Deeply nested spectra can exceed the file limit solely because of indentation.
      if (blob.size > MAX_ARCHIVE_BYTES) blob = encode(0);
      requireValid(blob.size <= MAX_ARCHIVE_BYTES, '文件超过 128 MiB，无法完整保存。');
      return blob;
    }

    async checkFileVersion(handle, expectedHash) {
      if (!expectedHash) return;
      let currentHash;
      try {
        currentHash = await sha256(await readArchiveBytes(await handle.getFile()));
      } catch {
        throw new Error('无法重新读取原项目文件。请选择「另存为」保留本次分析。');
      }
      requireValid(currentHash === expectedHash, '原项目文件已在外部修改。请选择「另存为」，或重新打开原文件。');
    }

    async writeFileHandle(handle, blob, expectedHash = null, sources = null) {
      await this.checkFileVersion(handle, expectedHash);
      let writable;
      try {
        writable = await handle.createWritable({ mode: 'exclusive' });
        await writable.write(blob);
        await this.checkFileVersion(handle, expectedHash);
        if (sources) this.checkSources(sources);
        await writable.close();
      } catch (error) {
        try { await writable?.abort(); } catch {}
        if (['NotAllowedError', 'NoModificationAllowedError'].includes(error.name)) {
          throw new Error('目标文件未授权或正在被其他程序写入。可改用「另存为」。');
        }
        throw error;
      }
    }

    async writePortableFile(fileName, buildData, chooseLocation = false) {
      let handle;
      if (chooseLocation) {
        try {
          handle = await this.chooseSaveHandle(fileName);
        } catch (error) {
          if (error.name !== 'AbortError') throw error;
          this.announce('已取消另存为。');
          return false;
        }
      }
      const blob = await this.buildPortableBlob(buildData);
      if (!handle) {
        this.downloadFile(blob, fileName);
        return true;
      }
      await this.writeFileHandle(handle, blob);
      this.announce('已写入项目文件：' + (handle.name || fileName));
      return true;
    }

    getFileProject(mode) {
      mode = projectMode(mode);
      const entry = this.fileProjects.get(mode);
      return entry?.source === this.getActiveSource(mode) ? entry : null;
    }

    async saveWorkspaceFile({ saveAs = false, title = '', note = null } = {}) {
      this.assertImportsComplete();
      const mode = this.detectActiveProjectContext();
      requireValid(mode, '当前没有可保存的数据项目。');
      const before = this.captureSources();
      const source = this.getActiveSource(mode);
      const current = this.getFileProject(mode);
      const initialTitle = title.trim() || current?.title || this.suggestDefaultTitle();
      const updateExisting = !saveAs && Boolean(current?.handle);
      const suggestedName = !saveAs && current?.name ? current.name : this.fileNameFor({ title: initialTitle });
      let handle;
      try {
        if (updateExisting) {
          handle = current.handle;
          if (typeof handle.requestPermission === 'function') {
            const permission = await handle.requestPermission({ mode: 'readwrite' });
            requireValid(permission === 'granted', '当前文件无法写入。请选择「另存为」。');
          }
        } else {
          handle = await this.chooseSaveHandle(suggestedName);
        }
      } catch (error) {
        if (error.name !== 'AbortError') throw error;
        this.announce('已取消保存项目文件。');
        return false;
      }

      await this.prepareSave(before);

      const record = this.buildCurrentRecord(title, note);
      requireValid(record, '当前没有可保存的数据项目。');
      const continuing = !saveAs && current;
      record.originId = continuing ? current.originId || record.id : record.id;
      record.parentId = continuing ? current.parentId : current?.originId || null;
      if (current?.integrityOrigin === 'legacy_unverified') record.integrityOrigin = current.integrityOrigin;
      const blob = await this.buildPortableBlob(() => this.buildPortableRecord(record));
      this.checkSources(before);
      const name = handle?.name || suggestedName;
      if (!handle) {
        this.downloadFile(blob, name);
        this.fileProjects.set(mode, { source, name, handle: null, title: record.title, note: record.note,
          originId: record.originId, parentId: record.parentId, integrityOrigin: record.integrityOrigin });
      } else {
        const fileHash = await sha256(await blob.arrayBuffer());
        this.checkSources(before);
        await this.writeFileHandle(handle, blob, updateExisting ? current.fileHash : null, before);
        this.fileProjects.set(mode, { source, name, handle, fileHash, title: record.title, note: record.note,
          originId: record.originId, parentId: record.parentId, integrityOrigin: record.integrityOrigin });
        const included = record.summary.sections?.map(id => labels[id]).join(' + ');
        this.announce('已保存项目文件：' + name + (included ? ' · ' + included : ''));
      }
      if (record.payload.workspaces?.single) source.singleSource = before.single;
      if (document.getElementById('projectArchiveDialog')?.open) this.syncDialogSaveState(false);
      return true;
    }

    exportRecordFile(record) {
      return this.writePortableFile(this.fileNameFor(record), () => this.buildPortableRecord(record));
    }

    saveAsRecordFile(record) {
      return this.writePortableFile(this.fileNameFor(record), () => this.buildPortableRecord(record), true);
    }

    async exportAllArchiveBundle() {
      const rows = await this.store.list();
      requireValid(rows.length, '历史库为空。');
      for (const row of rows) {
        validateSnapshot(row.payload);
        await this.verifyIntegrity(row.payload, row.payloadSha256);
      }
      const data = {
        app: 'PolarisView', type: 'polarisview_archive_bundle', schemaVersion: 1,
        version: global.POLARISVIEW_VERSION || '9.7.0', exportedAt: new Date().toISOString(),
        count: rows.length, records: rows
      };
      const fileName = 'polarisview_archive_' + new Date().toISOString().replace(/[:.]/g, '-') + '.polaris-bundle.json';
      return this.writePortableFile(fileName, async () => ({ ...data, integrity: await sha256(JSON.stringify(data)) }));
    }

    describeSnapshot(snap, fallbackName) {
      const mode = validateSnapshot(snap);
      if (mode === 'project') {
        const sections = Object.keys(sectionTypes).filter(id => snap.workspaces[id]);
        const { raman, matrix, single } = snap.workspaces;
        const names = [raman && (raman.rawMatrix.fileName || 'Raman / PL'), matrix?.fileName,
          single && (single.sourceMetadata?.fileName || '单通道偏振')].filter(Boolean);
        return { mode, summary: { sections, fileName: names.join(' · ') } };
      }
      if (mode === 'matrix') {
        const rows = snap.sheets.find(sheet => sheet.name === snap.activeSheetName).rows;
        return { mode, summary: {
          fileName: snap.fileName, rowCount: (snap.params.transpose ? rows.reduce((w, r) => Math.max(w, r.length), 0) : rows.length) - Number(snap.params.headerRows),
          spectrumCount: snap.params.ys?.length ?? rows.reduce((width, row) => Math.max(width, row.length - 1), 0)
        } };
      }
      const angleOffset = Number(snap.settings?.angleOffset ?? 0);
      const shiftOffset = Number(snap.settings?.shiftOffset ?? 0);
      const summary = {
        fileName: mode === 'raman' ? (snap.rawMatrix.fileName || fallbackName) : (snap.sourceMetadata?.fileName || fallbackName),
        angleOffset, shiftOffset,
        calibrated: angleOffset !== 0 || shiftOffset !== 0
      };
      if (mode === 'raman') {
        summary.spectralMode = snap.spectralMode || '';
        summary.rowCount = snap.rawMatrix.shiftAxis.length;
        summary.spectrumCount = snap.rawMatrix.spectra.length;
        summary.peakCount = snap.windows?.length || 0;
        summary.hasRefMatrix = Boolean(snap.refRawMatrix);
      } else {
        summary.pointCount = snap.rawPoints.length;
      }
      return { mode, summary };
    }

    async makeImportedRecord(payload, meta, fallback, integrityOrigin) {
      requireValid(meta == null || isObject(meta), '归档描述无效。');
      const { mode, summary } = this.describeSnapshot(payload, fallback);
      const savedAt = [meta?.savedAt, payload.savedAt].find(value =>
        typeof value === 'string' && Number.isFinite(Date.parse(value)));
      return {
        id: newId(),
        originId: typeof meta?.recordId === 'string' ? meta.recordId : null,
        parentId: typeof meta?.parentId === 'string' ? meta.parentId : null,
        title: (typeof meta?.title === 'string' && meta.title.trim()) || fallback.replace(/\.polaris\.json$|\.json$/i, ''),
        note: typeof meta?.note === 'string' ? meta.note : '',
        mode, savedAt: savedAt ? new Date(savedAt).toISOString() : new Date().toISOString(),
        importedAt: new Date().toISOString(),
        integrityOrigin: meta?.integrityOrigin === 'legacy_unverified' ? 'legacy_unverified' : integrityOrigin,
        summary, payload,
        payloadSha256: await sha256(JSON.stringify(payload))
      };
    }

    async importArchiveFile(file) {
      return this.importArchiveFiles([file]);
    }

    async importArchiveFiles(files) {
      requireValid(files.length, '请选择要导入的项目归档。');
      requireValid(files.reduce((sum, file) => sum + file.size, 0) <= MAX_ARCHIVE_BYTES,
        '单批导入超过 128 MiB，请分批导入。');
      const records = [];
      let legacy = 0;
      for (const file of files) {
        try {
          const { data, integrity } = await this.checkArchiveEnvelope(await readArchive(file));
          if (!integrity) legacy++;
          if (data.type !== 'polarisview_archive_bundle') {
            const { projectMeta, ...payload } = data;
            records.push(await this.makeImportedRecord(payload, projectMeta, file.name, integrity ? 'verified_file' : 'legacy_unverified'));
            continue;
          }
          requireValid(data.app === 'PolarisView' && data.schemaVersion === 1 && Array.isArray(data.records) &&
            data.count === data.records.length && data.count > 0, '历史库备份包格式或记录数无效。');
          const ids = new Set();
          const imported = [];
          for (const row of data.records) {
            requireValid(isObject(row) && typeof row.id === 'string' && row.id && !ids.has(row.id), '备份包项目 ID 无效或重复。');
            ids.add(row.id);
            await this.verifyIntegrity(row.payload, row.payloadSha256);
            imported.push(await this.makeImportedRecord(row.payload, {
              title: row.title, note: row.note, savedAt: row.savedAt, recordId: row.originId || row.id,
              parentId: row.parentId, integrityOrigin: row.integrityOrigin
            }, file.name, integrity ? 'verified_file' : 'legacy_unverified'));
          }
          const localIds = new Map(data.records.map((row, index) => [row.id, imported[index].id]));
          for (const [index, row] of data.records.entries()) {
            imported[index].parentId = localIds.get(row.parentId) || imported[index].parentId;
          }
          records.push(...imported);
        } catch (error) {
          throw new Error(file.name + '：' + error.message);
        }
      }
      await this.store.addAll(records);
      const warning = await this.refreshAfterCommit();
      this.announce('已导入历史库 ' + records.length + ' 个项目' +
        (legacy ? '。其中 ' + legacy + ' 个输入文件来自无校验值的旧归档' : '') + '。' + warning, Boolean(warning));
      return records.length;
    }

    syncDialogSaveState(resetFields = true) {
      const ctx = this.detectActiveProjectContext();
      const titleInput = document.getElementById('projectArchiveTitleInput');
      const noteInput = document.getElementById('projectArchiveNoteInput');
      const ctxHint = document.getElementById('projectArchiveCtxHint');
      const btnUpdateCurrent = document.getElementById('btnArchiveUpdateCurrent');
      if (titleInput) titleInput.disabled = !ctx;
      if (noteInput) noteInput.disabled = !ctx;
      const btnConfirmSave = document.getElementById('btnArchiveConfirmSave');
      const btnSaveAs = document.getElementById('btnArchiveSaveAs');
      const btnSaveAndDownload = document.getElementById('btnArchiveSaveDownload');
      const existingActive = this.activeProjectId
        ? this.cache.find(r => r.id === this.activeProjectId && projectMode(r.mode) === ctx && this.activeSource === this.getActiveSource(ctx))
        : null;

      if (ctx) {
        const fileProject = this.getFileProject(ctx);
        if (resetFields && titleInput) titleInput.value = existingActive?.title || fileProject?.title || this.suggestDefaultTitle();
        if (resetFields && noteInput) noteInput.value = existingActive?.note ?? fileProject?.note ?? '';
        if (ctxHint) {
          const baseHint = ctx === 'project'
            ? ['Raman / PL（' + (global.ramanStudio?.rawMatrix?.fileName || '空') + '）',
              '数据处理（' + (matrixApp()?.state.fileName || '空') + '）',
              this.includeSingle() ? '单通道偏振' : ''].filter(Boolean).join(' + ')
            : `当前待保存：单通道偏振数据 (${global.app.sourceMetadata?.fileName || '当前序列'})`;
          const locations = [
            existingActive ? '历史记录「' + existingActive.title + '」' : '',
            fileProject?.handle ? '文件「' + fileProject.name + '」' : ''
          ].filter(Boolean);
          ctxHint.textContent = [baseHint, ...locations].join(' · ');
        }
        if (btnUpdateCurrent) {
          btnUpdateCurrent.hidden = !existingActive;
          btnUpdateCurrent.disabled = !existingActive;
        }
        if (btnConfirmSave) {
          btnConfirmSave.disabled = false;
          btnConfirmSave.textContent = existingActive ? '另存为新历史记录' : '保存到历史库';
          btnConfirmSave.className = existingActive ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm';
        }
        if (btnSaveAs) btnSaveAs.disabled = false;
        if (btnSaveAndDownload) btnSaveAndDownload.disabled = false;
      } else {
        if (ctxHint) ctxHint.textContent = '当前工作区暂无数据可保存，可打开 .polaris.json 文件或恢复历史记录。';
        if (btnUpdateCurrent) btnUpdateCurrent.hidden = true;
        if (btnConfirmSave) btnConfirmSave.disabled = true;
        if (btnSaveAs) btnSaveAs.disabled = true;
        if (btnSaveAndDownload) btnSaveAndDownload.disabled = true;
      }
      return { ctx, titleInput };
    }

    openDialog(focusSave = false) {
      const dlg = document.getElementById('projectArchiveDialog');
      if (!dlg) return;
      const { ctx, titleInput } = this.syncDialogSaveState();
      if (!this.busy) this.refreshList().then(() => {
        if (dlg.open) this.syncDialogSaveState(false);
      }).catch(error => {
        if (dlg.open && !this.busy) this.announce('无法读取历史库：' + error.message, true);
      });
      if (!dlg.open) dlg.showModal();
      if (focusSave && ctx && titleInput) {
        setTimeout(() => { titleInput.focus(); titleInput.select(); }, 30);
      }
    }

    async run(message, action) {
      if (this.busy) return;
      this.busy = true;
      const dialog = document.getElementById('projectArchiveDialog');
      dialog?.setAttribute('aria-busy', 'true');
      try {
        this.announce(message);
        return await action();
      } catch (error) {
        this.announce('操作失败：' + error.message, true);
      } finally {
        this.busy = false;
        dialog?.setAttribute('aria-busy', 'false');
      }
    }

    async saveCurrentProject(title = '', note = '', alsoDownload = false, parentId = null) {
      const ctx = this.detectActiveProjectContext();
      const source = this.getActiveSource(ctx);
      const before = this.captureSources();
      await this.prepareSave(before);
      if (parentId) requireValid(this.cache.some(row => row.id === parentId && projectMode(row.mode) === ctx) &&
        this.activeSource === source, '当前数据已更换，请另存为新项目。');
      const record = this.buildCurrentRecord(title, note, parentId);
      requireValid(record, '当前没有可保存的数据项目。');
      validateSnapshot(record.payload);
      const json = JSON.stringify(record.payload);
      record.summary.approxBytes = new Blob([json]).size;
      requireValid(record.summary.approxBytes < MAX_ARCHIVE_BYTES, '工程快照超过 128 MiB。');
      record.payloadSha256 = await sha256(json);
      this.checkSources(before);
      await this.store.put(record);
      if (record.payload.workspaces?.single) source.singleSource = before.single;
      this.activeProjectId = record.id;
      this.activeSource = source;
      const warning = await this.refreshAfterCommit();
      this.syncDialogSaveState(false);
      this.announce((parentId ? '已保存新修订，旧记录已保留：' : '已保存到历史库：') + record.title + warning,
        Boolean(warning));
      if (alsoDownload) {
        try {
          await this.exportRecordFile(record);
        } catch (error) {
          this.announce('已保存到本地历史库，下载失败：' + error.message, true);
        }
      }
      return record;
    }

    init() {
      const saveFile = (saveAs = false) => this.run('正在保存项目文件…', () => this.saveWorkspaceFile({ saveAs }));
      document.querySelectorAll('[data-save-project-file]').forEach(button => {
        button.addEventListener('click', () => saveFile());
      });
      document.getElementById('btnSaveProjectAs')?.addEventListener('click', () => saveFile(true));
      document.querySelectorAll('[data-open-project-file]').forEach(button => {
        button.addEventListener('click', () => this.chooseProjectFile());
      });
      document.getElementById('projectOpenFileInput')?.addEventListener('change', event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) this.run('正在校验项目文件…', () => this.openProjectFile(file));
      });
      document.getElementById('btnOpenProjectArchive')?.addEventListener('click', () => this.openDialog(false));
      document.getElementById('btnCloseProjectArchive')?.addEventListener('click', () => {
        if (!this.busy) document.getElementById('projectArchiveDialog')?.close();
      });

      const doSave = async (mode = 'archive') => {
        const title = document.getElementById('projectArchiveTitleInput')?.value || '';
        const note = document.getElementById('projectArchiveNoteInput')?.value || '';
        if (mode === 'update') {
          return this.saveCurrentProject(title, note, false, this.activeProjectId);
        }
        if (mode === 'saveas') return this.saveWorkspaceFile({ saveAs: true, title, note });
        if (mode === 'download') {
          await this.prepareSave(this.captureSources());
          const record = this.buildCurrentRecord(title, note);
          requireValid(record, '当前没有可保存的数据项目。');
          return this.exportRecordFile(record);
        }
        return this.saveCurrentProject(title, note);
      };

      document.getElementById('btnArchiveUpdateCurrent')?.addEventListener('click', () => this.run('正在保存项目…', () => doSave('update')));
      document.getElementById('btnArchiveConfirmSave')?.addEventListener('click', () => this.run('正在保存项目…', () => doSave('archive')));
      document.getElementById('btnArchiveSaveAs')?.addEventListener('click', () => this.run('正在保存项目…', () => doSave('saveas')));
      document.getElementById('btnArchiveSaveDownload')?.addEventListener('click', () => this.run('正在保存项目…', () => doSave('download')));

      document.getElementById('projectArchiveSearch')?.addEventListener('input', (e) => {
        this.searchTerm = e.target.value || '';
        this.renderList();
      });
      document.getElementById('projectArchiveFilter')?.addEventListener('change', (e) => {
        this.filterMode = e.target.value || 'all';
        this.renderList();
      });

      document.getElementById('projectArchiveImportScope')?.addEventListener('change', event => {
        const notes = {
          full: '完整恢复会同时还原 Raman / PL 和数据处理，项目中为空的工作区也会清空。',
          params_only: '保留当前数据。光谱项目须与当前横轴单位一致。',
          windows_only: '替换当前光谱峰位窗口。要求横轴单位一致，保留当前校准和预处理。'
        };
        document.getElementById('archiveRestoreHelp').textContent = notes[event.target.value];
      });
      const fileInput = document.getElementById('projectArchiveFileInput');
      document.getElementById('btnArchiveImportFile')?.addEventListener('click', () => {
        if (!this.busy) fileInput?.click();
      });
      document.getElementById('btnArchiveExportAll')?.addEventListener('click', () => this.run('正在生成历史库备份…', () => this.exportAllArchiveBundle()));
      fileInput?.addEventListener('change', async (e) => {
        const files = [...(e.target.files || [])];
        if (!files.length) return;
        e.target.value = '';
        await this.run('正在验证所选归档文件…', () => this.importArchiveFiles(files));
      });

      const dlg = document.getElementById('projectArchiveDialog');
      dlg?.addEventListener('click', (e) => {
        if (e.target === dlg && !this.busy) dlg.close();
      });

      document.addEventListener('keydown', event => {
        if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey ||
          [...document.querySelectorAll('dialog[open]')].some(dialog => dialog !== dlg)) return;
        const key = event.key.toLowerCase();
        if (key === 'o' && !event.shiftKey) {
          event.preventDefault();
          if (!event.repeat) this.chooseProjectFile();
        } else if (key === 's') {
          event.preventDefault();
          if (!event.repeat) saveFile(event.shiftKey);
        }
      });

      dlg?.addEventListener('cancel', event => { if (this.busy) event.preventDefault(); });
      this.refreshList().catch(error => {
        if (dlg?.open && !this.busy) this.announce('无法读取历史库：' + error.message, true);
      });
    }
  }

  global.ProjectArchive = Object.assign(new ProjectArchiveController(), {
    validateSnapshot, validateWindows, validateSettings, validateControls, readArchive, sha256
  });
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => global.ProjectArchive.init());
    } else {
      global.ProjectArchive.init();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
