// One broker per tab. Never persist experimental arrays or instrument settings here.
(() => {
  if (window !== parent && parent.ProcessingRecipes) {
    window.ProcessingRecipes = parent.ProcessingRecipes;
    return;
  }
  const types = { matrix: 'polarisview_processing_params', raman: 'polarisview_raman_params' };
  const bundleType = 'polarisview_processing_bundle';
  const names = { matrix: '数据处理', raman: 'Raman / PL' };
  const adapters = new Map(), memory = new Map();
  const other = mode => mode === 'matrix' ? 'raman' : 'matrix';
  const key = mode => 'polaris.session.recipe.' + mode;
  function get(mode) {
    if (!memory.has(mode)) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(key(mode)));
        if (saved?.recipe?.type === types[mode] && saved.recipe.version === 1) memory.set(mode, saved);
      } catch { /* Private browsing may deny session storage. */ }
    }
    return structuredClone(memory.get(mode));
  }
  // Never let an arbitrary extra field in an imported bundle enter storage or a later download.
  function portable(mode, recipe) {
    const pick = (value, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(value,k)).map(k => {
      const v = value[k];
      if (v != null && typeof v === 'object') throw new Error('参数格式错误 · ' + k);
      return [k,v];
    }));
    if (mode === 'matrix') {
      if (!Array.isArray(recipe.steps) || recipe.steps.length > 100) throw new Error('处理步骤无效');
      return {...pick(recipe, ['type','version','xUnit','autoFullRange']),
        steps:recipe.steps.map(step => pick(step,['op','enabled','a','b','passes','fill']))};
    }
    if (!Array.isArray(recipe.windows) || recipe.windows.length > 250 || !recipe.settings ||
      !(recipe.crop === null || (Array.isArray(recipe.crop) && recipe.crop.length === 2 && recipe.crop.every(Number.isFinite))))
      throw new Error('峰窗口或裁剪范围无效');
    return {...pick(recipe,['type','version','spectralMode']), crop:recipe.crop,
      settings:pick(recipe.settings,['despike','baselineMethod','baselineCustom','baselineClamp','stokesOnly','rayleighEnabled','rayleighMin','rayleighMax']),
      windows:recipe.windows.map(w => pick(w,['name','customNamed','center','halfWidth','method','enabled','color']))};
  }
  function put(mode, recipe, pending = false) {
    if (!pending && recipe && get(mode)?.pending) return;
    const item = recipe ? { recipe: portable(mode,recipe), pending } : null;
    memory.set(mode, item);
    try {
      if (item) sessionStorage.setItem(key(mode), JSON.stringify(item));
      else sessionStorage.removeItem(key(mode));
    } catch { /* Keep the in-memory copy until navigation. */ }
    adapters.get(mode)?.update(item);
  }
  function ask(title, summary, choices) {
    const dialog = document.createElement('dialog');
    dialog.className = 'workspace-transfer pv-recipe-choice';
    dialog.innerHTML = '<form method="dialog"><h2></h2><p></p><div class="workspace-transfer-actions"><button class="btn btn-secondary" value="" autofocus>取消</button></div></form>';
    dialog.querySelector('h2').textContent = title;
    dialog.querySelector('p').textContent = summary;
    dialog.setAttribute('aria-label', title);
    for (const [value, label] of choices) {
      const button = document.createElement('button');
      button.value = value;
      button.textContent = label;
      button.className = 'btn btn-secondary';
      dialog.querySelector('div').append(button);
    }
    document.body.append(dialog);
    return new Promise(resolve => {
      dialog.onclose = () => { dialog.remove(); resolve(dialog.returnValue); };
      dialog.showModal();
    });
  }
  async function save(mode, source, download) {
    const adapter = adapters.get(mode);
    const current = adapter.read();
    const peer = other(mode), partner = adapters.get(peer);
    const live = partner?.loaded();
    let extra, why = '';
    try { extra = live ? partner.read() : get(peer)?.recipe; }
    catch (e) { why = e.message; }
    const choices = [['single', '当前工作台']];
    if (extra) choices.push(['both', '联合参数包']);
    const selected = await ask('导出参数', names[mode] + ' · 仅保存参数，不包含实验数据。\n' +
      names[peer] + (extra ? (live ? ' · 当前方案' : ' · 本次会话暂存方案') : ' · ' + (why || '暂无方案，联合导出不可用')), choices);
    if (!selected) return;
    put(mode, current);
    const both = selected === 'both';
    const payload = both ? { type: bundleType, version: 1, [mode]: current, [peer]: extra } : current;
    download(new Blob([JSON.stringify(payload, null, 2)], {type:'application/json'}),
      ExportNames.file(source, both ? 'processing_bundle' : mode + '_parameters', 'json'));
  }
  async function load(mode, file, current = () => true) {
    if (!file) return;
    if (file.size > 512 * 1024) throw new Error('参数文件不能超过 512 KB');
    let data;
    try { data = JSON.parse(await file.text()); } catch { throw new Error('请选择有效的 JSON 参数文件'); }
    if (!current()) return;
    if (data?.type === 'witec_rig_profile') throw new Error('请从 Raman / PL → 高级设置导入机台配置');
    if (data?.type !== bundleType) return adapters.get(mode).preview(data, file.name);
    const peer = other(mode);
    if (data.version !== 1 || Object.keys(types).some(k => data[k]?.type !== types[k] || data[k].version !== 1))
      throw new Error('联合参数包版本或内容无效');
    const peerRecipe = portable(peer,data[peer]);
    const selected = await ask('联合参数包', file.name + '\n先预览' + names[mode] + '。另一套可暂存至' + names[peer] +
      '，在目标工作台单独预览和应用。暂存会替换该工作台上次记忆。', [['single','仅当前工作台'],['both','同时暂存另一套']]);
    if (!selected || !current()) return;
    const applied = await adapters.get(mode).preview(data[mode], file.name);
    if (selected === 'both' && applied) {
      put(peer, peerRecipe, true);
      window.workspaceRouter?.announce(names[peer] + ' 参数已暂存，请在该工作台点击“预览暂存参数”');
    }
  }
  function register(mode, adapter) {
    adapters.set(mode, adapter);
    adapter.update(get(mode));
  }
  window.ProcessingRecipes = { get, put, register, save, load, ask };
})();
