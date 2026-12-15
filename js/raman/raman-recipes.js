// Portable processing settings deliberately exclude sample acquisition and calibration.
document.addEventListener('DOMContentLoaded', () => {
  const s = window.ramanStudio, recipes = window.ProcessingRecipes;
  const el = name => document.getElementById('raman' + name);
  const fields = {
    despike: 'ChkDespike', baselineMethod: 'SelectBaseline', baselineCustom: 'InputBaselineCustom',
    baselineClamp: 'ChkBaselineClamp', stokesOnly: 'ChkStokesOnly', rayleighEnabled: 'ChkRayleigh',
    rayleighMin: 'InputRayleighMin', rayleighMax: 'InputRayleighMax',
  };
  const type = 'polarisview_raman_params';
  const undo = [], redo = [];
  let raw, mode, last, applying = false, revision = 0;
  const check = (ok, msg) => { if (!ok) throw new Error(msg); };
  const settings = () => Object.fromEntries(Object.entries(fields).map(([key, id]) => {
    const input = el(id);
    return [key, input.type === 'checkbox' ? input.checked : input.type === 'number' ? input.valueAsNumber : input.value];
  }));
  const portableWindow = ({name, customNamed, center, halfWidth, method, enabled, color}) =>
    ({name, customNamed: !!customNamed, center, halfWidth, method, enabled, color});
  function read() {
    check(s.rawMatrix && s.matrix, '请先打开 Raman / PL 数据');
    const min = el('InputCropMin'), max = el('InputCropMax');
    const range = s.spectrumZoomRange ? [s.spectrumZoomRange.min,s.spectrumZoomRange.max] : s.matrix.shiftAxis;
    const crop = (!min.value && !max.value) || (min.valueAsNumber === range[0] && max.valueAsNumber === range.at(-1))
      ? null : [min.valueAsNumber, max.valueAsNumber];
    const item = { type, version: PolarisFormats.recipeVersion, spectralMode: s.spectralMode, settings: settings(), crop,
      windows: s.windows.map(portableWindow) };
    validate(item);
    if (crop) check(crop[0] >= range[0] && crop[1] <= range.at(-1), '裁剪超出有效光谱范围');
    return item;
  }
  function validate(r) {
    check(r?.type === type && r.version === PolarisFormats.recipeVersion && r.settings, 'Raman / PL 参数无效');
    check(r.spectralMode === s.spectralMode, '横轴类型或单位不一致，请先核对 Raman 位移、波长或能量');
    const cfg = r.settings;
    for (const [key,id] of Object.entries(fields)) {
      const input = el(id), v = cfg[key];
      check(input.type === 'checkbox' ? typeof v === 'boolean' :
        input.type === 'number' ? Number.isFinite(v) : [...input.options].some(o => o.value === v), '参数无效 · ' + key);
    }
    check(!cfg.rayleighEnabled || cfg.rayleighMin < cfg.rayleighMax, 'Rayleigh 屏蔽范围无效');
    check(r.crop === null || (Array.isArray(r.crop) && r.crop.length === 2 && r.crop.every(Number.isFinite) &&
      r.crop[0] < r.crop[1]), '裁剪范围无效');
    ProjectArchive.validateWindows(r.windows);
  }
  let shared = {available:false, status:''};
  function update(state = shared) {
    shared = state;
    el('LastRow').hidden = !shared.available;
    el('RecipeScope').textContent = shared.status;
    el('ExportRecipe').disabled = (!s.matrix && !shared.canSave) || !!el('ExportRecipe').dataset.recipeBlocked;
    el('RecipeReset').disabled = !s.matrix;
    el('RecipeUndo').textContent = shared.undoLabel;
    el('RecipeRedo').textContent = shared.redoLabel;
    el('RecipeUndo').disabled = !undo.length;
    el('RecipeRedo').disabled = !redo.length;
    if (!el('ExportRecipe').dataset.recipeBlocked) el('RecipeState').textContent = s.matrix ? s.windows.filter(w => w.enabled).length + ' 个峰窗口' : '待载入';
  }
  function remember(item) {
    last = item;
    recipes.put('raman', item);
  }
  function observe() {
    if (applying || !s.matrix || s.dragState) return;
    checkDraft();
    if (raw !== s.rawMatrix || mode !== s.spectralMode) {
      raw = s.rawMatrix;
      mode = s.spectralMode;
      revision++;
      undo.length = redo.length = 0;
      last = null;
      recipes.notify();
    }
    try {
      const item = read();
      if (last && JSON.stringify(last) !== JSON.stringify(item)) {
        undo.push(last);
        if (undo.length > 50) undo.shift();
        redo.length = 0;
        revision++;
        remember(item);
      }
      last = item;
      update();
      numericFields.forEach(id => el(id).removeAttribute('aria-invalid'));
    } catch (e) {
      el('RecipeState').textContent = e.message;
      el('ExportRecipe').disabled = true;
    }
  }
  s.recipeChanged = observe;
  function write(r) {
    for (const [key,id] of Object.entries(fields)) {
      const input = el(id);
      if (input.type === 'checkbox') input.checked = r.settings[key];
      else input.value = String(r.settings[key]);
    }
    el('CustomBaselineRow').style.display = r.settings.baselineMethod === 'custom_const' ? 'flex' : 'none';
    s.winMgr.replaceWindows(r.windows);
    s.updateParamSummaryBadge();
    s.recomputeAndRender();
    const axis = s.spectrumZoomRange ? [s.spectrumZoomRange.min,s.spectrumZoomRange.max] : s.matrix.shiftAxis;
    const [lo, hi] = r.crop || [axis[0], axis.at(-1)];
    el('InputCropMin').value = lo;
    el('InputCropMax').value = hi;
    s.applyCropRangeToZoom(lo, hi);
  }
  function apply(r, action = 'edit', paired = false) {
    const before = read();
    validate(r);
    applying = true;
    try {
      write(r);
      const next = read();
      if (action === 'undo') { undo.pop(); redo.push(before); }
      else {
        undo.push(before);
        if (undo.length > 50) undo.shift();
        if (action === 'redo') redo.pop();
        else redo.length = 0;
      }
      revision++;
      remember(next);
      update();
      if (!paired) s.showToast('处理参数已更新 · 采集和校准信息保持不变');
    } catch (e) {
      write(before);
      throw e;
    } finally { applying = false; }
  }
  const top = action => (action === 'undo' ? undo : redo).at(-1);
  function planFor(r, action, summary) {
    const before = read(), target = s.rawMatrix, generation = revision;
    const previousUndo = undo.slice(), previousRedo = redo.slice();
    return {
      summary,
      check: () => check(!s.io.loading && target === s.rawMatrix && generation === revision &&
        JSON.stringify(before) === JSON.stringify(read()), 'Raman / PL 数据或参数已变化，请重新预览'),
      commit: joint => apply(r, action, joint),
      restore() {
        applying = true;
        try {
          undo.splice(0, undo.length, ...previousUndo);
          redo.splice(0, redo.length, ...previousRedo);
          last = before;
          write(before);
          update();
        } finally { applying = false; }
      },
    };
  }
  function prepare(r) {
    validate(r);
    const target = s.rawMatrix;
    const cfg = r.settings, axis = s.matrix.shiftAxis;
    const mask = cfg.stokesOnly && s.spectralMode === 'raman_cm'
      ? [-1e9, Math.max(20, cfg.rayleighEnabled ? cfg.rayleighMax : 20)]
      : cfg.rayleighEnabled ? [cfg.rayleighMin, cfg.rayleighMax] : null;
    const [lo,hi] = r.crop || [axis[0], axis.at(-1)];
    const usable = axis.filter(x => !mask || x < mask[0] || x > mask[1]);
    check(!r.crop || (lo >= usable[0] && hi <= usable.at(-1)), '裁剪范围超出当前样品的有效光谱范围');
    check(axis.filter(x => x >= lo && x <= hi && (!mask || x < mask[0] || x > mask[1])).length >= 2,
      '裁剪及屏蔽后有效点不足');
    check(!cfg.despike || s.matrix.spectra.length >= 3, '去尖峰需要至少 3 条光谱');
    const invalid = new Set();
    const lines = r.windows.map((w,i) => {
      const a = w.center - w.halfWidth, b = w.center + w.halfWidth;
      const [start, end] = PolarisNumerics.windowBounds(axis, a, b);
      const issue = a < axis[0] || b > axis.at(-1) ? '超出实测范围' :
        mask && b >= mask[0] && a <= mask[1] ? '与屏蔽区重叠' :
        end - start < (w.method === 'area_raw' ? 2 : 3) ? '采样点不足' : '';
      if (issue && w.enabled !== false) invalid.add(i);
      return (w.enabled === false ? '停用 · ' : '') + (w.name || '峰 ' + (i+1)) + '  ' +
        w.center + ' ± ' + w.halfWidth + ' · ' + w.method + (issue ? ' · ' + issue : '');
    });
    const baseline = [...el('SelectBaseline').options].find(o => o.value === cfg.baselineMethod).textContent;
    const summary = [target.fileName, '去尖峰 ' + (cfg.despike ? '开启' : '关闭') +
      ' · 背景 ' + baseline + (cfg.baselineMethod === 'custom_const' ? ' ' + cfg.baselineCustom : '') +
      (cfg.baselineClamp ? ' · 负值归零' : ''), '显示与导出范围 ' + (r.crop ? r.crop.join(' – ') : '全范围') +
      ' ' + s.getAxisSpec().unit, '屏蔽 ' + (mask ? mask.join(' – ') : '关闭') + (cfg.stokesOnly ? ' · Stokes' : ''),
      '替换峰窗口 ' + s.windows.length + ' → ' + (lines.length - invalid.size), ...lines,
    ];
    if (target.sourceKind === 'matrix_filter') summary.push('已接收处理后的数据，请核对是否重复去尖峰或扣背景。');
    if (invalid.size) summary.splice(1, 0, '将排除 ' + invalid.size + ' 个不适用的启用窗口，请核对下方明细。');
    return planFor({...r, windows:r.windows.filter((_,i) => !invalid.has(i)).map(portableWindow)}, 'edit', summary.join('\n'));
  }
  // An invalid field must not be interpreted as zero or silently export the previous fit.
  const numericFields = ['InputCropMin','InputCropMax','InputBaselineCustom','InputRayleighMin','InputRayleighMax'];
  const exportTargets = ['ExportRecipe','BtnExportMatrixXlsx','BtnExportMatrixCsv','BtnExportMatrixXlsxPreproc',
    'BtnExportMatrixCsvPreproc','BtnExportMatrixTop','BtnSendToMatrix','BtnExportExcel','BtnExportExcelSidebar',
    'BtnExportCsv','BtnGenerateReport','BtnExportMontage'];
  function checkDraft() {
    if (!s.matrix) return true;
    let message = '';
    try { read(); } catch (e) { message = e.message; }
    for (const id of exportTargets) {
      const target = el(id);
      if (!target) continue;
      if (message && !target.disabled) {
        target.dataset.recipeBlocked = 'true';
        target.disabled = true;
      } else if (!message && target.dataset.recipeBlocked) {
        delete target.dataset.recipeBlocked;
        target.disabled = s.matrix.isSingleSpectrum && ['BtnExportExcel','BtnExportExcelSidebar','BtnExportCsv','BtnGenerateReport','BtnExportMontage'].includes(id);
      }
    }
    if (message) el('RecipeState').textContent = message;
    return !message;
  }
  for (const key of numericFields) {
    const input = el(key);
    input.addEventListener('input', () => {
      if (!s.matrix) return;
      input.setAttribute('aria-invalid',String(!checkDraft()));
    });
    input.addEventListener('change', e => {
      if (!checkDraft()) {
        e.stopImmediatePropagation();
        s.showToast(el('RecipeState').textContent,true);
        return;
      }
      numericFields.forEach(id => el(id).removeAttribute('aria-invalid'));
      queueMicrotask(observe);
    },true);
  }
  function bind(id, fn, event = 'onclick') {
    el(id)[event] = async () => {
      try { return await fn(); } catch(e) { s.showToast(e.message, true); return false; }
    };
  }
  bind('ImportRecipe', () => el('RecipeFile').click());
  let request = 0;
  bind('RecipeFile', () => {
    const input = el('RecipeFile'), file = input.files[0], generation = revision, id = ++request;
    input.value = '';
    return recipes.load(file, () => generation === revision && id === request);
  }, 'onchange');
  bind('ExportRecipe', () => recipes.save((blob, filename) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }));
  bind('Reuse', recipes.reuse);
  bind('Forget', recipes.forget);
  for (const action of ['undo','redo']) {
    bind(action === 'undo' ? 'RecipeUndo' : 'RecipeRedo',
      () => recipes.history(action, () => apply(top(action), action)));
  }
  bind('RecipeReset', () => {
    const spec = s.getAxisSpec();
    apply({...read(), crop:null, settings:{despike:false, baselineMethod:'none', baselineCustom:500,
      baselineClamp:false, stokesOnly:spec.defaultStokesOnly, rayleighEnabled:spec.defaultRayleigh,
      rayleighMin:-50, rayleighMax:50}});
  });
  s.clearProjectRecipe = () => {
    raw = last = null;
    revision++;
    undo.length = redo.length = 0;
    recipes.notify();
  };
  s.validateProjectDraft = read;
  recipes.register('raman', {
    read, prepare, top, prepareHistory: action => planFor(top(action), action),
    loaded: () => !!s.matrix, busy: () => !!s.io.loading, source: () => s.rawMatrix.fileName, update,
  });
  update();
});
