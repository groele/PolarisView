// One broker per tab. Never persist experimental arrays or instrument settings here.
(() => {
  if (window !== parent && parent.ProcessingRecipes) {
    window.ProcessingRecipes = parent.ProcessingRecipes;
    return;
  }
  const types = { matrix: 'polarisview_processing_params', raman: 'polarisview_raman_params' };
  const bundleType = 'polarisview_processing_bundle';
  const names = { matrix: '数据处理', raman: 'Raman / PL' };
  const modes = ['raman', 'matrix'];
  const adapters = new Map(), pairs = new WeakMap();
  const key = 'polaris.session.recipe.project';
  let snapshot = {}, committing = false, request = 0;
  const get = mode => structuredClone(snapshot[mode]);
  // Never let an arbitrary extra field in an imported bundle enter storage or a later download.
  function portable(mode, recipe) {
    if (recipe?.type !== types[mode] || recipe.version !== 1) throw new Error(names[mode] + ' 参数格式或版本无效');
    const pick = (value, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(value,k)).map(k => {
      const v = value[k];
      if (v != null && typeof v === 'object') throw new Error('参数格式错误 · ' + k);
      return [k,v];
    }));
    if (mode === 'matrix') {
      if (typeof recipe.xUnit !== 'string' || typeof recipe.autoFullRange !== 'boolean' ||
          !Array.isArray(recipe.steps) || recipe.steps.length > 100 ||
          recipe.steps.some(s => typeof s?.op !== 'string' || typeof s.enabled !== 'boolean' ||
            ![s.a,s.b].every(v => v == null || Number.isFinite(v)) ||
            (s.passes !== undefined && (!Number.isInteger(s.passes) || s.passes < 1 || s.passes > 4)) ||
            (s.fill !== undefined && !['pchip','linear'].includes(s.fill)))) throw new Error('数据处理步骤无效');
      return {...pick(recipe, ['type','version','xUnit','autoFullRange']),
        steps:recipe.steps.map(step => pick(step,['op','enabled','a','b','passes','fill']))};
    }
    if (!['raman_cm','pl_nm','pl_ev'].includes(recipe.spectralMode) || !Array.isArray(recipe.windows) || recipe.windows.length > 250 || !recipe.settings ||
      !(recipe.crop === null || (Array.isArray(recipe.crop) && recipe.crop.length === 2 && recipe.crop.every(Number.isFinite))))
      throw new Error('峰窗口或裁剪范围无效');
    window.ProjectArchive?.validateWindows(recipe.windows);
    if (typeof recipe.settings.baselineMethod !== 'string' ||
        !['baselineCustom','rayleighMin','rayleighMax'].every(k => Number.isFinite(recipe.settings[k])) ||
        !['despike','baselineClamp','stokesOnly','rayleighEnabled'].every(k => typeof recipe.settings[k] === 'boolean') ||
        (recipe.crop && recipe.crop[0] >= recipe.crop[1])) throw new Error('Raman / PL 预处理参数无效');
    return {...pick(recipe,['type','version','spectralMode']), crop:recipe.crop,
      settings:pick(recipe.settings,['despike','baselineMethod','baselineCustom','baselineClamp','stokesOnly','rayleighEnabled','rayleighMin','rayleighMax']),
      windows:recipe.windows.map(w => pick(w,['name','customNamed','center','halfWidth','method','enabled','color']))};
  }
  function persist(next) {
    snapshot = next;
    try {
      if (Object.keys(next).length) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
      for (const mode of modes) sessionStorage.removeItem('polaris.session.recipe.' + mode);
    } catch { /* Private browsing may deny storage. Keep the in-memory copy. */ }
    notify();
  }
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    for (const mode of modes) {
      const item = saved ? saved[mode] : JSON.parse(sessionStorage.getItem('polaris.session.recipe.' + mode));
      if (item) snapshot[mode] = {recipe: portable(mode, item.recipe), pending: !!item.pending};
    }
    if (!saved && Object.keys(snapshot).length) persist(snapshot);
  } catch { snapshot = {}; }

  function paired(action) {
    const token = pairs.get(adapters.get('raman')?.top(action));
    return !!token && pairs.get(adapters.get('matrix')?.top(action)) === token;
  }
  function notify() {
    const active = modes.filter(mode => snapshot[mode]);
    const pending = active.filter(mode => snapshot[mode].pending);
    const ready = modes.filter(mode => adapters.get(mode)?.loaded());
    const missing = active.filter(mode => !ready.includes(mode));
    const status = missing.length ? '会话备份 · ' + missing.map(m => names[m]).join('、') :
      pending.length ? '待复核 · ' + pending.map(m => names[m]).join('、') :
      active.length === 1 ? '上次方案 · ' + names[active[0]] : 'Raman / PL 与数据处理共用';
    for (const adapter of adapters.values()) adapter.update({
      available: !!active.length, canSave: !!(active.length || ready.length), status,
      undoLabel: paired('undo') ? '联合撤销' : '撤销', redoLabel: paired('redo') ? '联合重做' : '重做',
    });
  }
  function register(mode, adapter) {
    adapters.set(mode, adapter);
    notify();
    return () => {
      if (adapters.get(mode) === adapter) { adapters.delete(mode); notify(); }
    };
  }
  // Capture one coherent revision. Never mix a half-edited draft into a backup.
  function capture(edited, value) {
    const next = {};
    for (const mode of modes) {
      const adapter = adapters.get(mode);
      if (adapter?.busy()) throw new Error(names[mode] + ' 正在载入，请稍后重试');
      if (!adapter?.loaded() || (edited && mode !== edited && snapshot[mode]?.pending)) {
        if (snapshot[mode]) next[mode] = {...snapshot[mode], pending:true};
        continue;
      }
      try {
        const recipe = mode === edited ? value : adapter.read();
        next[mode] = {recipe:portable(mode, recipe), pending:false};
      } catch (err) { throw new Error(names[mode] + ' · ' + err.message); }
    }
    return next;
  }
  function put(mode, recipe) {
    if (committing) return;
    try { persist(capture(mode, recipe)); } catch { /* Keep the last valid pair while editing. */ }
  }
  function forget() {
    ++request;
    window.ramanStudio?.recipeChanged?.();
    persist({});
    window.workspaceRouter?.announce('已忘记两边的上次参数，当前数据和设置未改变');
  }
  function save(download) {
    const next = capture();
    const active = modes.filter(m => next[m]);
    if (!active.length) throw new Error('请先载入实验数据');
    const payload = active.length === 2
      ? {type:bundleType, version:1, raman:next.raman.recipe, matrix:next.matrix.recipe}
      : next[active[0]].recipe;
    const blob = new Blob([JSON.stringify(payload, null, 2) + '\n'], {type:'application/json'});
    if (blob.size > 512 * 1024) throw new Error('参数文件不能超过 512 KB');
    const source = modes.map(m => adapters.get(m)).find(a => a?.loaded())?.source() || 'PolarisView';
    download(blob, ExportNames.file(source, active.length === 2 ? 'processing_bundle' : active[0] + '_parameters', 'json'));
    persist(next);
    window.workspaceRouter?.announce('已导出参数 · ' + active.map(m => names[m] + (next[m].pending ? '（会话备份）' : '')).join(' + '));
  }
  function confirmPreview(label, sections, count) {
    const dialog = document.createElement('dialog');
    dialog.className = 'workspace-transfer pv-recipe-choice';
    dialog.innerHTML = '<form method="dialog"><h2>预览项目参数</h2><small></small><div class="pv-recipe-preview"></div>' +
      '<div class="workspace-transfer-actions"><button class="btn btn-secondary" value="cancel" autofocus>取消</button>' +
      '<button class="btn btn-primary" value="apply"></button></div></form>';
    dialog.setAttribute('aria-label', '预览项目参数');
    dialog.querySelector('small').textContent = label + ' · 仅替换处理参数，保留样品、采集与校准信息';
    for (const [mode, plan] of sections) {
      const card = document.createElement('section');
      const heading = document.createElement('h3'), detail = document.createElement('p');
      heading.textContent = names[mode] + (plan ? ' · 可应用' : ' · 待载入');
      detail.textContent = plan?.summary || '尚未载入数据。暂存至本次会话，载入后可从任一侧点击“沿用上次参数”复核。';
      card.append(heading, detail);
      dialog.querySelector('.pv-recipe-preview').append(card);
    }
    dialog.querySelector('[value=apply]').textContent = count === 2 ? '同时应用两套参数' :
      !count ? '暂存到本次会话' : sections.size === 2 ? '应用并暂存另一套' : '应用并重算';
    document.body.append(dialog);
    return new Promise(resolve => {
      dialog.onclose = () => { dialog.remove(); resolve(dialog.returnValue === 'apply'); };
      dialog.showModal();
    });
  }
  // Validate both drafts and compute the matrix before either editor changes. A paired history entry
  // only travels together while it is still on top of both local stacks.
  function commit(plans, next, action = 'edit') {
    for (const plan of plans.values()) plan.check();
    const joint = plans.size === 2, rollback = [];
    const opposite = action === 'undo' ? 'redo' : 'undo';
    committing = true;
    try {
      for (const plan of plans.values()) {
        rollback.push(plan.restore);
        plan.commit(joint);
      }
      for (const mode of plans.keys()) next[mode] = {recipe:portable(mode, adapters.get(mode).read()), pending:false};
      // A legacy file only edits one side. Include its live companion in the next reuse.
      if (plans.size === 1) {
        const other = modes.find(m => !plans.has(m)), peer = adapters.get(other);
        if (peer?.loaded() && !peer.busy() && !next[other]?.pending) {
          try { next[other] = {recipe:portable(other, peer.read()), pending:false}; }
          catch { /* A draft on the untouched side cannot replace its last valid settings. */ }
        }
      }
      if (joint) {
        const token = {};
        for (const mode of modes) pairs.set(adapters.get(mode).top(opposite), token);
      }
    } catch (err) {
      const failures = [];
      for (const restore of rollback.reverse()) {
        try { restore(); } catch (failure) { failures.push(failure.message); }
      }
      if (failures.length) throw new Error(err.message + ' · 回退异常，请核对两边设置 · ' + failures.join('，'));
      throw err;
    } finally { committing = false; }
    persist(next);
    if (joint) window.workspaceRouter?.announce('Raman / PL 与数据处理已同步' +
      ({edit:'应用参数', undo:'撤销', redo:'重做'})[action]);
  }
  async function history(action, local) {
    if (!paired(action)) return local();
    const plans = new Map();
    for (const m of modes) plans.set(m, await adapters.get(m).prepareHistory(action));
    if (!paired(action)) throw new Error('参数历史已变化，请重试');
    commit(plans, {...snapshot}, action);
  }
  async function preview(data, label, current) {
    const sections = new Map(), plans = new Map(), next = {...snapshot};
    const targets = modes.filter(m => data[m]);
    const live = new Map(targets.map(m => [m, adapters.get(m)]));
    const ready = m => !!live.get(m)?.loaded();
    const joint = targets.length === 2 && targets.every(ready);
    for (const mode of targets) {
      const adapter = live.get(mode);
      if (adapter?.busy()) throw new Error(names[mode] + ' 正在载入，请稍后重试');
      if (!ready(mode)) {
        sections.set(mode, null);
        next[mode] = {recipe:data[mode], pending:true};
        continue;
      }
      try {
        const plan = await adapter.prepare(data[mode], joint ? data.raman : null);
        sections.set(mode, plan);
        plans.set(mode, plan);
      } catch (err) { throw new Error(names[mode] + ' · ' + err.message); }
    }
    if (!sections.size) throw new Error('暂无可沿用的参数');
    if (!current() || !await confirmPreview(label, sections, plans.size)) return;
    if (!current() || targets.some(m => live.get(m) !== adapters.get(m) || live.get(m)?.busy() || ready(m) !== plans.has(m)))
      throw new Error('数据已变化，请重新预览');
    commit(plans, next);
  }
  async function load(file, current) {
    if (!file) return;
    const id = ++request;
    if (file.size > 512 * 1024) throw new Error('参数文件不能超过 512 KB');
    let data;
    try { data = JSON.parse(await file.text()); } catch { throw new Error('请选择有效的 JSON 参数文件'); }
    if (!current() || id !== request) return;
    if (data?.type === 'witec_rig_profile') throw new Error('请从 Raman / PL → 高级设置导入机台配置');
    const single = modes.find(m => data?.type === types[m]);
    if (!single && (data?.type !== bundleType || data.version !== 1)) throw new Error('不支持该参数文件或版本');
    const incoming = single ? {[single]:portable(single,data)} :
      {raman:portable('raman',data.raman), matrix:portable('matrix',data.matrix)};
    return preview(incoming, file.name, () => current() && id === request);
  }
  function reuse() {
    const id = ++request;
    return preview({raman:get('raman')?.recipe, matrix:get('matrix')?.recipe}, '沿用上次参数', () => id === request);
  }
  window.ProcessingRecipes = { get, put, register, save, load, reuse, forget, history, notify };
})();
