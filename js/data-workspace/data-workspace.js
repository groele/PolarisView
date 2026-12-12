(function (MF) {
  'use strict';
  const D = MF.data,
    $ = (id) => document.getElementById('dw' + id),
    root = $('Root');
  const esc = (v) => MF.io.xmlEsc(String(v ?? ''));
  const opt = (v, s) => '<option value="' + esc(v) + '">' + esc(s) + '</option>';
  const list = (obj) =>
    Object.entries(obj)
      .map(([v, s]) => opt(v, s))
      .join('');
  const num = (v) => (Number.isFinite(v) ? Number(v.toPrecision(7)).toString() : '—');
  const table = (rows) =>
    '<table>' +
    rows
      .map(
        (r, i) =>
          '<tr>' + r.map((v) => (i ? '<td>' + esc(v) + '</td>' : '<th>' + esc(v) + '</th>')).join('') + '</tr>',
      )
      .join('') +
    '</table>';
  const button = (id, label, cls = '') =>
    '<button type="button" id="dw' + id + '" class="' + cls + '">' + label + '</button>';
  const field = (id, label, type = 'text', val = '') =>
    '<label>' + label + '<input id="dw' + id + '" type="' + type + '" value="' + val + '"></label>';
  const select = (id, label, items = {}) =>
    '<label>' + label + '<select id="dw' + id + '">' + list(items) + '</select></label>';
  root.innerHTML = `
<header><strong>数据处理</strong><span id="dwName">通用 XY 与多列矩阵</span>
${button('Open', '打开数据', 'primary')}${button('Polar', '偏振示例')}${button('Pull', '从 Raman / PL 读取')}
<input type="file" id="dwFile" accept=".csv,.tsv,.txt,.dat,.xlsx" hidden></header>
<div id="dwMessage" role="status" hidden></div>
<div id="dwEmpty"><section><small>01　数据源</small><h2>打开实验数据</h2>
<p>拖入 XLSX、CSV、TSV、TXT 或 DAT。可在预览中指定坐标与数据列。</p>
${button('Choose', '选择本地文件', 'primary')} ${button('Try', '试用时间序列')}
</section><section><small>02　导入预览</small><h3>一列坐标，多条测量曲线</h3>
${table([
  ['时间 (s)', '信号 A', '信号 B', '备注'],
  [0, 1.12, 1.15, '起始'],
  [0.5, 1.36, 1.32, ''],
  [1, 1.41, 1.45, ''],
])}
<p>格式示例 · 文本列可忽略，坐标单位可自定义。</p></section></div>
<div id="dwBody" hidden>
<aside id="dwSide"><button id="dwBack">返回预览 →</button>
<details open id="dwMapping"><summary>数据与坐标</summary>
${select('Sheet', '工作表')}
<div id="dwFields">
<label><input type="checkbox" id="dwTranspose"> 行列转置</label>
<div class="pair">${field('Start', '数据起始行', 'number', 2)}${field('Header', '列名行 · 0 无', 'number', 1)}
${field('Units', '单位行 · 0 无', 'number', 0)}${select('X', 'X 列')}
${field('Title', 'X 名称')}${field('XUnit', 'X 单位')}
${field('Value', '数值名称', 'text', '信号')}${field('Unit', '数值单位')}
${field('Second', '第二维名称', 'text', '采集列')}${field('Row', '坐标行 · 0 无', 'number', 0)}</div>
<p>勾选 Y 列　·　列名　·　重复组名</p><div id="dwCols"></div>
<label><input id="dwSkip" type="checkbox"> 排除无效 X 并记录位置</label>
</div>
<div class="tools">${button('Apply', '应用映射', 'primary')}${button('SaveTemplate', '存模板')}${button('Template', '读模板')}</div>
</details>
<details open><summary>处理流程</summary>
<div class="tools">${button('Undo', '撤销')}${button('Redo', '重做')}${button('Reset', '恢复原始')}</div>
<div id="dwSteps"></div>
${select('Op', '新增运算', D.ops)}
<div class="pair">${field('A', '参数', 'number', 5)}${field('B', '终点', 'number', 10)}</div>
<p id="dwHint"></p>${button('Add', '＋ 添加步骤', 'primary')}</details>
<details open><summary>偏振联动</summary>
${select('Mode', '光谱坐标', { none: '普通数值轴', raman_cm: 'Raman 位移 (cm⁻¹)', pl_ev: '光子能量 (eV)', pl_nm: '波长 (nm)' })}
<label><input type="checkbox" id="dwAngles"> 第二维为光学偏振角 (°)</label>
${field('Position', '切片 X · 取最近采样点', 'number', '')}
<div class="tools">${button('Single', '切片送至单通道')}${button('IntegralSingle', '积分送至单通道')}${button('Raman', '送至 Raman / PL')}${button('Area', '区间积分')}</div>
<p>选取热图中的位置，或输入 X。积分与切片使用处理后的数据，缩放仅改变显示。</p></details>
<details><summary>图表样式</summary>
${select('Palette', '色图', { viridis: 'Viridis', cividis: 'Cividis', gray: '灰度' })}
<div class="pair">${select('Font', '字号', { 11: 11, 13: 13, 15: 15 })}${select('Width', '线宽', { 1: 1, 2: 2, 3: 3 })}</div>
${select('Ticks', '建议刻度数', { 5: 5, 3: 3, 8: 8 })}<label><input id="dwLegend" type="checkbox" checked> 显示图例</label></details>
<details><summary>批量工作表</summary><div id="dwBatch"></div>
<p>使用当前映射和处理流程，仅处理表头及单位一致的工作表。</p>${button('BatchExport', '导出选中工作表')} ${button('Align', '对齐合并')} <p>对齐采用首张选中表在公共区间内的 X，其他表线性插值，不外推。</p>${button('Separate', '按序列拆分导出')}</details>
</aside><div id="dwResize" role="separator" aria-label="调节侧栏宽度"></div>
<section id="dwStage">
<div class="tools">${button('Collapse', '参数')}${button('Raw', '原始表')}${button('Quality', '质量')}${button('Stats', '统计')}${button('Plot', '图表')}
<span class="spacer"></span>${button('Excel', 'Excel')}${button('Csv', 'CSV')}${button('Png', 'PNG')}</div>
<div id="dwMetrics"></div>
<div id="dwTable" tabindex="0"></div>
<div id="dwVisual" hidden>
<div class="tools">${select('Series', '')}${select('View', '', { curve: '曲线对比', multi: '多曲线', heat: '矩阵对比', profile: '偏振角剖面', resid: '残差' })}
${button('Pin', '固定对比')}${button('Auto', '适配 Y')}${button('Lock', '锁定')}${button('Restore', '重置')}${button('Full', '全屏')}</div>
<div id="dwChart"></div><div id="dwSplit" title="拖动调整上下图比例"></div>
<div id="dwRead">滚轮缩放 · Shift 仅 Y · Alt 仅 X · 双击重置</div></div>
</section></div>`;
  let book = null,
    result = null,
    mapping = null,
    steps = [],
    undo = [],
    redo = [],
    analysis = null,
    request = 0,
    dirty = true,
    chart = null,
    pins = [],
    locked = false,
    split = 55;
  const state = { rawRows: [], fileName: '' };
  const sheet = () => book.sheets[$('Sheet').selectedIndex];
  const oriented = () => D.orient(sheet().rows, $('Transpose').checked);
  const actions = [
    'Add',
    'Excel',
    'Png',
    'Csv',
    'Stats',
    'Area',
    'Single',
    'IntegralSingle',
    'Raman',
    'Plot',
    'Quality',
    'BatchExport',
    'SaveTemplate',
    'Separate',
    'Align',
  ];
  function note(msg = '') {
    $('Message').hidden = !msg;
    $('Message').textContent = msg;
  }
  function guard(fn) {
    return async (...args) => {
      try {
        note();
        await fn(...args);
      } catch (e) {
        note(e.message);
        console.warn('数据处理', e.message);
      }
    };
  }
  function mark(id) {
    for (const key of ['Raw', 'Quality', 'Stats', 'Plot'])
      $(key).setAttribute('aria-pressed', String(key === id));
  }
  function click(id, fn) {
    $(id).onclick = guard((e) => {
      if (['Raw', 'Quality', 'Stats', 'Plot', 'Area'].includes(id)) mark(id);
      return fn(e);
    });
  }
  function sync() {
    actions.forEach((id) => ($(id).disabled = dirty));
    $('Undo').disabled = dirty || !undo.length;
    $('Redo').disabled = dirty || !redo.length;
    const status = { dwBatchExport: { disabled: dirty, hidden: !book || book.sheets.length < 2 } };
    for (const id of ['dwExcel', 'dwCsv', 'dwPng']) status[id] = { disabled: dirty };
    window.parent.workspaceRouter?.syncMatrixExports(status);
  }
  function tab(html) {
    mobile();
    $('Visual').hidden = true;
    $('Table').hidden = false;
    $('Table').innerHTML = html;
    $('Table').scrollTop = 0;
  }
  function preview() {
    if (!dirty) {
      $('Mapping').open = true;
    }
    const rows = oriented();
    mark('Raw');
    $('Metrics').textContent = rows.length + ' 行 · 前 100 行、前 60 列预览 · 修改映射后请应用';
    tab(
      table([
        [
          '行',
          ...Array.from(
            {
              length: Math.min(
                60,
                rows.reduce((m, r) => Math.max(m, r.length), 0),
              ),
            },
            (_, i) => i + 1,
          ),
        ],
        ...rows.slice(0, 100).map((r, i) => [i + 1, ...r.slice(0, 60)]),
      ]),
    );
  }
  function invalidate() {
    dirty = true;
    analysis = null;
    sync();
    preview();
  }
  function columns(m) {
    const rows = oriented(),
      w = rows.reduce((v, r) => Math.max(v, r.length), 0);
    D.check(w >= 2 && w <= 4096, '需要 2–4096 列，可尝试转置数据');
    const row = rows[+$('Header').value - 1] || [],
      unit = rows[+$('Units').value - 1] || [];
    const names = Array.from({ length: w }, (_, i) => String(row[i] || '列 ' + (i + 1)));
    const x = m?.x ?? (+$('X').value || 0);
    $('X').innerHTML = names.map((n, i) => opt(i, i + 1 + ' · ' + n)).join('');
    $('X').value = x;
    $('Title').value = m?.title ?? names[x];
    $('XUnit').value = m?.xUnit ?? unit[x] ?? '';
    $('Unit').value = m?.unit ?? unit.find((u, i) => i !== x && u) ?? '';
    $('Cols').innerHTML = names
      .map((name, j) => {
        if (j === x) return '';
        const k = m?.ys.indexOf(j);
        const checked = m
          ? k >= 0
          : rows.slice(+$('Start').value - 1, +$('Start').value + 30).some((r) => Number.isFinite(D.num(r[j])));
        return (
          '<div><label><input type="checkbox" value="' +
          j +
          '" ' +
          (checked ? 'checked' : '') +
          '>' +
          (j + 1) +
          '</label><input aria-label="列名" value="' +
          esc(m?.names[k] ?? name) +
          '"><input aria-label="组名" placeholder="组" value="' +
          esc(m?.groups[k] ?? '') +
          '"></div>'
        );
      })
      .join('');
    invalidate();
  }
  function loadMap(m) {
    $('Transpose').checked = !!m?.transpose;
    $('Skip').checked = !!m?.skip;
    const rows = oriented();
    const optical = String(rows[1]?.[0]).toLowerCase() === 'angle_deg';
    const start = optical ? 2 : rows.findIndex((r) => r.filter((v) => Number.isFinite(D.num(v))).length >= 2);
    $('Start').value = (m?.headerRows ?? Math.max(0, start)) + 1;
    $('Header').value = m?.header ?? (start > 0 ? 1 : 0);
    $('Units').value = m?.units ?? 0;
    $('Value').value = m?.value ?? '信号';
    $('Row').value = m?.row ?? (optical ? 2 : 0);
    $('Second').value = m?.second ?? (optical ? '光学角 (°)' : '采集列');
    $('X').innerHTML = '';
    columns(m);
  }
  function read() {
    const selected = [...$('Cols').children].filter((el) => el.querySelector('input').checked);
    return {
      transpose: $('Transpose').checked,
      skip: $('Skip').checked,
      headerRows: +$('Start').value - 1,
      header: +$('Header').value,
      units: +$('Units').value,
      x: +$('X').value,
      title: $('Title').value,
      xUnit: $('XUnit').value,
      value: $('Value').value,
      unit: $('Unit').value,
      second: $('Second').value,
      row: +$('Row').value,
      ys: selected.map((e) => +e.querySelector('input').value),
      names: selected.map((e) => e.children[1].value),
      groups: selected.map((e) => e.children[2].value.trim()),
    };
  }
  function compute(rows, m, s) {
    D.check(
      [m.header, m.units, m.row].every((i) => Number.isInteger(i) && i >= 0 && i <= m.headerRows),
      '列名、单位和坐标行必须位于数据起始行之前',
    );
    D.check(
      [m.names, m.groups].every(
        (a) => Array.isArray(a) && a.length === m.ys.length && a.every((v) => typeof v === 'string'),
      ) && m.names.every((n) => n.trim()),
      '请检查序列名称与分组',
    );
    D.check(
      ['title', 'unit', 'value', 'xUnit', 'second'].every((k) => typeof m[k] === 'string') &&
        typeof m.transpose === 'boolean' &&
        typeof m.skip === 'boolean',
      '坐标描述无效',
    );
    D.check(
      m.names.length <= 4095 &&
        s.every(
          (t) =>
            typeof t?.time === 'string' &&
            typeof t.op === 'string' &&
            [t.a, t.b].every((v) => v == null || Number.isFinite(v)),
        ),
      '步骤参数或序列数无效',
    );
    const r = D.orient(rows, m.transpose);
    D.check(
      r.every((row) => row.length <= 4096),
      '数据列数过多',
    );
    if (m.units)
      D.check(
        m.ys.every((j) => String(r[m.units - 1][j] ?? '') === m.unit) &&
          String(r[m.units - 1][m.x] ?? '') === m.xUnit,
        '单位行与所选数据单位不一致，请分开处理',
      );
    const coords = m.row ? m.ys.map((j) => r[m.row - 1][j]) : m.names;
    D.check(
      coords.every((v) => String(v ?? '').trim()),
      '第二维坐标缺失',
    );
    return { ...D.process(rows, m, s), coords };
  }
  function start(b, m = null, s = [], index = 0) {
    if (!m)
      D.check(
        b.sheets[index].rows.some((r) => r.length >= 2),
        '没有可用的数据列',
      );
    D.check(
      b.sheets[index].rows.every((r) => r.length <= 4096) || m?.transpose,
      '数据超出 4096 列，先在源文件中转置',
    );
    book = b;
    state.fileName = b.fileName;
    $('Mode').value = b.origin?.mode || 'none';
    $('Angles').checked = false;
    $('Position').value = '';
    $('Body').classList.remove('compact');
    $('Empty').hidden = true;
    $('Body').hidden = false;
    $('Mapping').open = true;
    $('Name').title = b.fileName;
    $('Name').textContent =
      b.fileName + (b.demo ? ' · 模拟数据' : b.origin ? ' · 来自 Raman / PL' : ' · 来源待确认');
    $('Sheet').innerHTML = b.sheets.map((t, i) => opt(i, t.name)).join('');
    $('Sheet').selectedIndex = index;
    $('Batch').innerHTML = b.sheets
      .map(
        (t, i) =>
          '<label><input type="checkbox" value="' +
          i +
          '" ' +
          (i === index ? 'checked' : '') +
          '>' +
          esc(t.name) +
          '</label>',
      )
      .join('');
    state.rawRows = sheet().rows;
    mapping = null;
    result = null;
    steps = [];
    undo = [];
    redo = [];
    pins = [];
    renderSteps();
    loadMap(m);
    if (m) apply(m, s);
  }
  function apply(m, s) {
    const next = compute(sheet().rows, m, s);
    state.rawRows = sheet().rows;
    mapping = m;
    result = next;
    $('Angles').checked =
      !!m.row && /^angle_deg$/i.test(String(D.orient(sheet().rows, m.transpose)[m.row - 1][m.x]));
    $('Position').value = next.x[0];
    steps = s;
    undo = [];
    redo = [];
    pins = [];
    dirty = false;
    $('Series').innerHTML = m.names.map((n, i) => opt(i, i + 1 + ' · ' + n)).join('');
    locked = false;
    $('Lock').textContent = '锁定';
    $('View').value = m.ys.length > 1 ? (m.row || m.ys.length > 6 ? 'heat' : 'multi') : 'curve';
    $('Mapping').open = false;
    mobile();
    refresh();
  }
  function refresh() {
    $('Pin').textContent = '固定对比';
    analysis = null;
    mobile();
    if ($('View').value === 'resid') $('View').value = 'curve';
    const r = result;
    $('Metrics').innerHTML = [
      ['数据点 × 序列', r.x.length + ' × ' + r.Y.length],
      ['有效值', r.stats.reduce((n, s) => n + s.n, 0)],
      ['质量记录', r.issues.length],
      ['已启用步骤', steps.filter((s) => s.enabled).length],
    ]
      .map(([k, v]) => '<span>' + k + '<b>' + v + '</b></span>')
      .join('');
    $('Quality').classList.toggle('warn', r.issues.length > 0);
    renderSteps();
    sync();
    plot();
  }
  function change(next, mode = 'edit') {
    const data = compute(sheet().rows, mapping, next);
    if (mode === 'undo') {
      redo.push(steps);
      undo.pop();
    } else {
      undo.push(steps);
      if (undo.length > 50) undo.shift();
      if (mode === 'redo') redo.pop();
      else redo = [];
    }
    steps = next;
    result = data;
    refresh();
  }
  function renderSteps() {
    $('Steps').innerHTML =
      steps
        .map(
          (s, i) =>
            '<div><input aria-label="启用" type="checkbox" ' +
            (s.enabled ? 'checked' : '') +
            '><button title="编辑参数">' +
            (i + 1) +
            ' · ' +
            D.ops[s.op] +
            ' ' +
            [s.a, s.b].filter(Number.isFinite).join(' – ') +
            '</button><button aria-label="上移">↑</button><button aria-label="下移">↓</button><button aria-label="删除">×</button></div>',
        )
        .join('') || '<p>原始数据 · 未应用运算</p>';
    [...$('Steps').children].forEach((el, i) => {
      if (!steps[i]) return;
      [...el.children].forEach(
        (b, k) =>
          (b.onclick = guard(() => {
            D.check(!dirty, '先应用映射');
            const next = structuredClone(steps),
              s = next[i];
            if (!k) s.enabled = !s.enabled;
            if (k === 1) {
              $('Op').value = s.op;
              hint();
              $('A').value = s.a;
              $('B').value = s.b;
              $('Add').textContent = '更新第 ' + (i + 1) + ' 步';
              $('Add').dataset.index = i;
              return;
            }
            if (k === 4) next.splice(i, 1);
            if (k === 2 || k === 3) {
              const j = i + (k === 2 ? -1 : 1);
              if (!next[j]) return;
              [next[i], next[j]] = [next[j], s];
            }
            try {
              change(next);
            } finally {
              renderSteps();
            }
          })),
      );
    });
    hint();
  }
  function hint() {
    const op = $('Op').value,
      field =
        op === 'crop'
          ? '起点'
          : op === 'resample'
            ? '步长'
            : op.startsWith('ref')
              ? '参考序号'
              : /smooth|hampel/.test(op)
                ? '奇数窗口'
                : /^(add|sub|mul|div)$/.test(op)
                  ? '常数'
                  : '';
    $('A').parentElement.hidden = !field;
    $('B').parentElement.hidden = op !== 'crop';
    $('A').parentElement.firstChild.textContent = field || '参数';
    $('Hint').textContent = op.startsWith('ref')
      ? '对所有选中列运算，包括参考列本身。'
      : op === 'hampel'
        ? '阈值 3 × 1.4826 MAD，边缘保持原值。'
        : op === 'merge'
          ? '同一 X 的全部有效值取平均，往返扫描会合并。'
          : op === 'resample'
            ? '按原方向线性插值，不外推。'
            : '';
    const algo = D.algorithms[op];
    if (algo) {
      for (const [id, p] of [
        ['A', algo.p1],
        ['B', algo.p2],
      ]) {
        $(id).parentElement.hidden = !p;
        if (p) {
          $(id).parentElement.firstChild.textContent = p.lbl;
          $(id).value = p.def;
        }
      }
      $('Hint').textContent = algo.hint;
    } else $('B').parentElement.firstChild.textContent = '终点';
    $('Add').textContent = '＋ 添加步骤';
    delete $('Add').dataset.index;
  }
  function axisLabel(t, u) {
    return t + (u ? ' (' + u + ')' : '');
  }
  const xTitle = () => axisLabel(mapping.title, mapping.xUnit);
  function plot() {
    if (dirty) return;
    $('Visual').hidden = false;
    $('Table').hidden = true;
    mark('Plot');
    const el = $('Chart');
    const narrow = el.clientWidth < 600;
    if (!chart) {
      chart = echarts.init(el);
      new ResizeObserver(() => {
        if (el.clientWidth) {
          if (el.clientWidth < 600 !== chart.narrowMode && !dirty) {
            plot();
            return;
          }
          chart.resize();
          $('Split').style.top = el.offsetTop + (el.clientHeight * split) / 100 + 14 + 'px';
        }
      }).observe(el);
      chart.on('click', (e) => {
        if (e.seriesType === 'heatmap') {
          $('Position').value = chart.getOption().xAxis[e.seriesIndex].data[e.value[0]];
          $('Series').selectedIndex = e.value[1];
          plot();
        }
      });
      el.ondblclick = () => {
        locked = false;
        $('Lock').textContent = '锁定';
        plot();
      };
      el.addEventListener(
        'wheel',
        (e) => {
          if (locked || !chart.getOption()?.dataZoom?.length) return;
          e.preventDefault();
          e.stopPropagation();
          const box = el.getBoundingClientRect(),
            isHeat = ['heat', 'profile'].includes($('View').value);
          const overMap = isHeat && e.clientY - box.top < (box.height * split) / 100;
          const grid = chart
            .getModel()
            .getComponent('grid', overMap ? +(e.clientX - box.left > box.width / 2) : isHeat ? 2 : 0)
            .coordinateSystem.getRect();
          const rx = (e.clientX - box.left - grid.x) / grid.width,
            ry = 1 - (e.clientY - box.top - grid.y) / grid.height;
          const batch = [];
          chart.getOption().dataZoom.forEach((z, i) => {
            if (i >= 2 !== overMap || (i % 2 === 0 && e.shiftKey) || (i % 2 === 1 && e.altKey)) return;
            const pivot = Math.max(0, Math.min(1, i % 2 ? ry : rx)),
              width = z.end - z.start;
            const next = Math.max(0.01, Math.min(100, width * (e.deltaY > 0 ? 1.22 : 0.82)));
            const start = Math.max(0, Math.min(100 - next, z.start + (width - next) * pivot));
            batch.push({ dataZoomIndex: i, start, end: start + next });
          });
          chart.dispatchAction({ type: 'dataZoom', batch });
        },
        { passive: false, capture: true },
      );
    }
    const r = result,
      j = $('Series').selectedIndex,
      view = $('View').value,
      profile = view === 'profile',
      heat = view === 'heat' || profile;
    const style = getComputedStyle(root),
      ink = style.color,
      paper = getComputedStyle($('Stage')).backgroundColor;
    const dark = document.documentElement.dataset.theme === 'dark',
      blue = dark ? '#79adff' : '#2459d6',
      grey = dark ? '#c3cedc' : '#59697b';
    const fontSize = +$('Font').value,
      width = +$('Width').value;
    const option = {
      backgroundColor: paper,
      animation: false,
      textStyle: { color: ink, fontSize },
      tooltip: { trigger: 'axis', renderMode: 'richText', confine: true },
      legend: { show: $('Legend').checked, type: 'scroll', top: 3, textStyle: { color: ink } },
      grid: [],
      xAxis: [],
      yAxis: [],
      series: [],
    };
    function axes(left, right, top, bottom, name) {
      const gridIndex = option.grid.length;
      option.grid.push({ left, right, top, bottom, containLabel: true });
      const base = {
        gridIndex,
        type: 'value',
        scale: true,
        splitNumber: +$('Ticks').value,
        axisLabel: { color: ink, fontSize, hideOverlap: true },
        splitLine: { lineStyle: { color: dark ? '#2b394c' : '#e6edf5' } },
      };
      option.xAxis.push({ ...base, name: xTitle(), nameLocation: 'center', nameGap: 26 });
      option.yAxis.push({ ...base, name, nameTextStyle: { align: 'left' } });
      return gridIndex;
    }
    const pair = (x, y) => x.map((v, i) => [v, Number.isFinite(y[i]) ? y[i] : null]);
    let idx = 0;
    function line(name, x, y, color, dash = 'solid') {
      option.series.push({
        name,
        type: 'line',
        showSymbol: x.length < 3,
        connectNulls: false,
        xAxisIndex: idx,
        yAxisIndex: idx,
        lineStyle: { width, type: dash },
        itemStyle: { color },
        data: pair(x, y),
      });
    }
    $('Pin').textContent = pins.includes(j) ? '取消固定' : '固定对比';
    const label = axisLabel(mapping.value, r.unit),
      raw = r.original;
    const same = r.x.length === raw.x.length && r.x.every((v, i) => raw.x[i] === v) && r.unit === mapping.unit;
    const palette = ['#0c9788', '#b67019', '#9967cf', '#b64373'];
    if (heat) {
      const colors = {
        viridis: ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'],
        cividis: ['#00224e', '#434e6c', '#7c7b78', '#bcae6c', '#fee838'],
        gray: ['#171717', '#fafafa'],
      }[$('Palette').value];
      const sep = split + '%';
      const ranges = [raw.Y, r.Y].map((Y) => {
        let min = Infinity,
          max = -Infinity;
        for (const y of Y)
          for (const v of y)
            if (Number.isFinite(v)) {
              min = Math.min(min, v);
              max = Math.max(max, v);
            }
        return min === Infinity ? [0, 1] : [min, max];
      });
      if (mapping.unit === r.unit)
        ranges.fill([Math.min(...ranges.map((v) => v[0])), Math.max(...ranges.map((v) => v[1]))]);
      option.visualMap = [];
      option.title = [];
      option.tooltip.trigger = 'item';
      [raw, r].forEach((part, k) => {
        const h = axes(k ? '52%' : '2%', k ? '2%' : '52%', 36, 100 - split + '%', '');
        const nx = part.x.length,
          ny = part.Y.length,
          step = Math.ceil((nx * ny) / 120000);
        const cols = part.x.map((_, i) => i).filter((i) => i % step === 0);
        const data = [];
        part.Y.forEach((y, c) =>
          cols.forEach((i, p) => {
            if (Number.isFinite(y[i])) data.push([p, c, y[i]]);
          }),
        );
        const [min, max] = ranges[k];
        option.title.push({
          left: k ? '52%' : '2%',
          top: 4,
          text:
            (k ? '处理后' : '原始') +
            (narrow ? '' : ' · ' + (k ? r.unit : mapping.unit) + '  ' + num(min) + ' – ' + num(max)) +
            (step > 1 ? ' · 1/' + step + ' 抽样' : ''),
          textStyle: { color: ink, fontSize: 12 },
        });
        Object.assign(option.xAxis[h], {
          type: 'category',
          data: cols.map((i) => String(part.x[i])),
          name: narrow ? '' : xTitle() + ' · 等列宽',
          axisLabel: {
            fontSize: 11,
            hideOverlap: true,
            interval: Math.floor(cols.length / (narrow ? 3 : 7)),
            formatter: (v) => Number(Number(v).toPrecision(4)).toString(),
          },
        });
        Object.assign(option.yAxis[h], {
          type: 'category',
          data: r.coords.map(String),
          name: mapping.second,
          nameGap: 2,
          axisLabel: {
            fontSize: 11,
            interval: 'auto',
            width: narrow ? 45 : 90,
            overflow: 'truncate',
            hideOverlap: true,
            color: ink,
          },
        });
        option.series.push({
          type: 'heatmap',
          progressive: 0,
          xAxisIndex: h,
          yAxisIndex: h,
          data,
          tooltip: {
            formatter: (p) =>
              xTitle() +
              ' ' +
              part.x[cols[p.value[0]]] +
              '\n' +
              mapping.second +
              ' ' +
              r.coords[p.value[1]] +
              '\n' +
              p.value[2],
          },
        });
        option.visualMap.push({
          show: !narrow,
          orient: 'horizontal',
          left: k ? '82%' : '32%',
          top: 3,
          itemWidth: 8,
          itemHeight: Math.min(100, el.clientWidth * 0.11),
          calculable: false,
          hoverLink: false,
          text: ['', ''],
          min,
          max: max === min ? min + 1 : max,
          seriesIndex: k,
          inRange: { color: colors },
        });
      });
      idx = axes('3%', '3%', split + 10 + '%', 32, narrow ? '' : label);
      option.legend.top = split + 2 + '%';
      if (narrow) option.legend.show = false;
      $('Split').style.top = el.offsetTop + (el.clientHeight * split) / 100 + 14 + 'px';
    } else idx = axes('3%', '3%', 52, 34, label);
    $('Split').hidden = !heat;
    if (heat && same) {
      option.axisPointer = { link: [{ xAxisIndex: [0, 1] }, { yAxisIndex: [0, 1] }] };
      for (let i = 0; i < 2; i++) {
        option.xAxis[i].axisPointer = { show: true, type: 'line' };
        option.yAxis[i].axisPointer = { show: true, type: 'line' };
      }
    }
    if (profile) {
      const pos = $('Position').valueAsNumber;
      const coords = r.coords.map(D.num);
      if (!$('Angles').checked || !mapping.row || !coords.every(Number.isFinite) || !Number.isFinite(pos)) {
        $('View').value = 'heat';
        plot();
        note('请先确认光学偏振角坐标行，并填写切片 X');
        return;
      }
      const i = r.x.reduce((k, t, j) => (Math.abs(t - pos) < Math.abs(r.x[k] - pos) ? j : k), 0);
      const { min: lo, max: hi } = D.stats(r.x);
      if (pos < lo || pos > hi || r.x.filter((t) => t === r.x[i]).length !== 1) {
        $('View').value = 'heat';
        plot();
        note('切片 X 超出范围或对应多个采样点，请重新选择。');
        return;
      }
      const rawIndex = raw.x.indexOf(r.x[i]);
      Object.assign(option.xAxis[idx], { name: '光学角 (°)', min: 'dataMin', max: 'dataMax', splitNumber: 6 });
      if (rawIndex >= 0 && raw.x.lastIndexOf(r.x[i]) === rawIndex && mapping.unit === r.unit)
        line(
          '原始',
          coords,
          raw.Y.map((y) => y[rawIndex]),
          grey,
          'dashed',
        );
      line(
        '处理 · X = ' + num(r.x[i]),
        coords,
        r.Y.map((y) => y[i]),
        blue,
      );
      for (let k = 0; k < 2; k++) {
        const q = option.xAxis[k].data.indexOf(String(r.x[i]));
        if (q >= 0)
          option.series[k].markLine = {
            symbol: 'none',
            silent: true,
            label: { show: false },
            lineStyle: { color: '#fff', width: 1.5, type: 'dashed' },
            data: [{ xAxis: q }],
          };
      }
    } else if (view === 'resid') {
      if (!same) {
        $('View').value = 'curve';
        plot();
        throw Error('坐标或单位已变更，不能直接相减');
      }
      const y = r.Y[j].map((v, i) => raw.Y[j][i] - v);
      const bound = y.reduce((m, v) => (Number.isFinite(v) ? Math.max(m, Math.abs(v)) : m), 0) || 1;
      Object.assign(option.yAxis[idx], { min: -bound, max: bound });
      line('原始 − 处理', r.x, y, blue);
    } else {
      if (mapping.unit === r.unit) line('原始', raw.x, raw.Y[j], grey, 'dashed');
      line('处理 · ' + mapping.names[j], r.x, r.Y[j], blue);
      const others = view === 'multi' ? r.Y.map((_, i) => i).slice(0, 32) : pins;
      others.forEach((c, k) => {
        if (c !== j)
          line(c + 1 + ' · ' + mapping.names[c], r.x, r.Y[c], palette[k % 4], k % 2 ? 'dotted' : 'solid');
      });
      if (same)
        for (const [op, symbol, color] of [
          ['hampel', 'diamond', '#df4d42'],
          ['linear', 'triangle', '#159681'],
          ['pchip', 'triangle', '#159681'],
        ]) {
          const data = r.changes
            .filter((c) => c[1] === op && c[3] === mapping.ys[j] + 1)
            .map((c) => [c[4], c[6]]);
          if (data.length)
            option.series.push({
              name: D.ops[op] + ' · 步骤值',
              type: 'scatter',
              symbol,
              itemStyle: { color },
              data,
              xAxisIndex: idx,
              yAxisIndex: idx,
            });
        }
    }
    const zoom = locked ? chart.getOption()?.dataZoom : null;
    option.dataZoom = ['x', 'y'].map((a, i) => ({
      type: 'inside',
      [a + 'AxisIndex']: [idx],
      filterMode: 'none',
      zoomOnMouseWheel: false,
      moveOnMouseWheel: false,
      moveOnMouseMove: !locked,
      start: zoom?.[i]?.start ?? 0,
      end: zoom?.[i]?.end ?? 100,
    }));
    if (heat)
      for (const [i, axis] of ['xAxisIndex', 'yAxisIndex'].entries()) {
        option.dataZoom.push({
          type: 'inside',
          [axis]: [0, 1],
          filterMode: 'none',
          zoomOnMouseWheel: false,
          moveOnMouseWheel: false,
          moveOnMouseMove: !locked,
          start: zoom?.[i + 2]?.start ?? 0,
          end: zoom?.[i + 2]?.end ?? 100,
        });
      }
    chart.narrowMode = narrow;
    chart.resize();
    chart.setOption(option, true);
    $('Read').textContent =
      (r.stats[j].n < r.x.length ? '缺失值 ' + (r.x.length - r.stats[j].n) + ' 处，留空显示 · ' : '') +
      (view === 'multi' && r.Y.length > 32 ? '叠加前 32 列及当前列 · ' : '') +
      (heat ? '点击热图选列，双图按行列比例联动 · ' : '') +
      '滚轮缩放曲线 · Shift 仅 Y · Alt 仅 X · 双击重置';
  }
  function statistics(r, m) {
    return [
      ['序列', 'N', 'Mean', 'SD', 'SEM', 'Min', 'Median', 'Max'],
      ...r.stats.map((s, i) => [m.names[i], ...Object.values(s)]),
    ];
  }
  function processed(r, m) {
    if ($('Angles').checked)
      D.check(m.row && r.coords.every((v) => Number.isFinite(D.num(v))), '请指定有效的光学角坐标行');
    return [
      [axisLabel(m.title, m.xUnit), ...m.names.map((n) => axisLabel(n, r.unit))],
      ...(m.row
        ? [
            [
              $('Angles').checked ? 'Angle_deg' : m.second,
              ...r.coords.map((c) => ($('Angles').checked ? D.num(c) : c)),
            ],
          ]
        : []),
      ...r.x.map((x, i) => [x, ...r.Y.map((y) => y[i])]),
    ];
  }
  function workbook(r, m, t) {
    const groups = [...new Set(m.groups.filter(Boolean))],
      roles = ['axis', ...m.groups.map((g) => (g ? groups.indexOf(g) + 1 : 'filtered'))];
    const rows = processed(r, m);
    const tabs = [];
    function add(name, data, tabRole = 'support', columnRoles) {
      tabs.push({ name, rows: data, freezeAxis: true, tabRole, columnRoles });
    }
    add(
      'Overview',
      [
        ['Field', 'Value'],
        ['File', book.fileName],
        ['SHA256', book.hash],
        ['Sheet', t.name],
        ['Source', book.demo ? 'simulation' : book.origin ? 'derived' : 'unknown'],
        ['Source_Metadata', JSON.stringify(book.origin || {})],
        ['Spectral_Mode', $('Mode').value],
        ['Optical_Angles', $('Angles').checked ? 'yes' : 'no'],
        ['Version', parent.POLARISVIEW_VERSION || '9.0.0'],
        ['Export UTC', new Date().toISOString()],
        ['X', axisLabel(m.title, m.xUnit)],
        ['Y', axisLabel(m.value, r.unit)],
        ['Coordinate', m.second],
        ['Mapping', JSON.stringify({ ...m, ys: undefined, names: undefined, groups: undefined })],
        ['Index', 'Source column', 'Name', 'Coordinate', 'Group'],
        ...m.ys.map((c, i) => [i + 1, c + 1, m.names[i], r.coords[i], m.groups[i]]),
      ],
      'reference',
    );
    add('Raw_Data', t.rows);
    add('Processed_Data', rows, 'filtered', roles);
    tabs.at(-1).headerRows = m.row ? 2 : 1;
    add('Statistics', statistics(r, m));
    if (groups.length) {
      const members = groups.map((g) => m.groups.flatMap((v, i) => (v === g ? [i] : [])));
      add(
        'Mean_Summary',
        [
          [rows[0][0], ...groups.flatMap((g) => [g + ' Mean', g + ' N', g + ' SD', g + ' SEM'])],
          ...r.x.map((v, i) => [
            v,
            ...members.flatMap((js) => {
              const s = D.stats(js.map((j) => r.Y[j][i]));
              return [s.mean, s.n, s.sd, s.sem];
            }),
          ]),
        ],
        'mean',
        ['axis', ...groups.flatMap((_, i) => Array(4).fill(i + 1))],
      );
    }
    add('Quality_Report', [['Row', 'Column', 'Issue'], ...r.issues]);
    add('Row_Map', [
      ['X', m.transpose ? 'Source columns' : 'Source rows'],
      ...r.x.map((v, i) => [v, r.ids[i] ?? 'resampled']),
    ]);
    if (r.changes.length)
      add('Modified_Points', [
        ['Step', 'Operation', 'Input row', 'Input column', 'X', 'Before', 'After'],
        ...r.changes,
      ]);
    add('Processing_Log', [['Operation', 'Parameters', 'Rows in', 'Rows out', 'Affected', 'UTC'], ...r.log]);
    return tabs;
  }
  function exportData(kind) {
    D.check(!dirty, '请先确认映射');
    const name = (suffix, ext) =>
      ExportNames.file(book.fileName, suffix, ext, {
        qualifier: book.sheets.length > 1 ? sheet().name : '',
        simulated: book.demo,
      });
    if (kind === 'Csv') {
      const csv = processed(result, mapping)
        .map((row) => row.map(MF.io.csvCell).join(','))
        .join('\r\n');
      MF.io.downloadBlob(new Blob(['\ufeff' + csv], { type: 'text/csv' }), name('processed', 'csv'));
    } else if (kind === 'Png') {
      if ($('Visual').hidden) plot();
      const a = document.createElement('a');
      a.href = chart.getDataURL({ pixelRatio: 3 });
      a.download = name('plot', 'png');
      a.click();
    } else {
      const tabs = workbook(result, mapping, sheet());
      if (analysis) tabs.push({ name: 'Integration', rows: analysis.rows });
      download(tabs, name('processed', 'xlsx'));
    }
  }
  function download(tabs, name) {
    D.check(
      tabs.every(
        (t) =>
          t.rows.length <= 1048576 &&
          t.rows.every((r) => r.length <= 16384 && r.every((v) => typeof v !== 'string' || v.length <= 32767)),
      ),
      '结果超出 Excel 行列或单元格长度限制，请缩小数据范围',
    );
    for (const t of tabs)
      t.rows = t.rows.map((row) => row.map((v) => (typeof v === 'number' && !Number.isFinite(v) ? null : v)));
    MF.io.downloadBlob(MF.io.buildXlsxBlob(tabs), name);
  }
  function integrate() {
    const { x, Y } = result;
    D.check(D.grid(x).mono, '积分需要严格单调的坐标');
    const rows = [
      ['序列', mapping.second, 'X 起点', 'X 终点', '有向梯形积分', '单位'],
      ...Y.map((y, j) => [
        mapping.names[j],
        result.coords[j],
        x[0],
        x.at(-1),
        D.integral(x, y).at(-1),
        (result.unit || 'Y') + '·' + (mapping.xUnit || 'X'),
      ]),
    ];
    analysis = { rows };
    tab(table(rows));
  }
  async function load(file) {
    if (!file) return;
    const id = ++request;
    XlsxReader.validateFileList([file]);
    const bytes = await file.arrayBuffer();
    let sheets;
    if (/\.xlsx$/i.test(file.name)) {
      const wb = await MF.io.parseXlsxWorkbook(bytes);
      sheets = wb.sheetNames.map((name) => ({ name, rows: wb.readSheetRows(name) }));
    } else {
      const decoded = await XlsxReader.readTextFile(file, bytes);
      sheets = [{ name: 'Data', rows: MF.io.parseDelimitedText(decoded.text, true) }];
    }
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (v) =>
      v.toString(16).padStart(2, '0'),
    ).join('');
    if (id !== request) return;
    const index = sheets.findIndex((t) => t.rows.length >= 2 && t.rows.some((r) => r.length >= 2));
    D.check(index >= 0, '没有可处理的二维数据');
    const demo = sheets.some(
      (t) =>
        ['Overview', 'Processing_Params'].includes(t.name) &&
        t.rows.some((r) => ['Source', 'Data_Type'].includes(r[0]) && /simulation|模拟|示例/i.test(r[1])),
    );
    const preferred = sheets.findIndex(
      (t) => t.name === 'Raw_Data' && t.rows.length >= 2 && t.rows.some((r) => r.length >= 2),
    );
    start({ fileName: file.name, hash, sheets, demo }, null, [], preferred >= 0 ? preferred : index);
  }
  function polarDemo() {
    ++request;
    const angles = Array.from({ length: 37 }, (_, i) => 10 * i);
    const rows = [
      ['X', ...angles.map((a) => a + '°')],
      ['Angle_deg', ...angles],
    ];
    for (let i = 0; i < 321; i++) {
      const x = i / 40;
      rows.push([
        x,
        ...angles.map((deg) => {
          const a = (deg * Math.PI) / 180;
          return (
            0.05 * x +
            0.12 +
            Math.exp(-((x - 3) ** 2) / 0.48) * (0.2 + Math.cos(a - 0.4) ** 2) +
            0.6 * Math.exp(-((x - 5.8) ** 2) / 0.28) * (0.3 + Math.sin(a + 0.15) ** 2) +
            0.02 * Math.cos(17 * x + 4 * a)
          );
        }),
      ]);
    }
    const m = {
      transpose: false,
      skip: false,
      headerRows: 2,
      header: 1,
      units: 0,
      x: 0,
      title: 'X',
      xUnit: '',
      value: '信号',
      unit: 'a.u.',
      row: 2,
      second: '光学角 (°)',
      ys: angles.map((_, i) => i + 1),
      names: rows[0].slice(1),
      groups: angles.map(() => ''),
    };
    start({ fileName: 'Polarization_demo.csv', demo: true, sheets: [{ name: 'Data', rows }] }, m);
    $('Position').value = '3';
    $('View').value = 'profile';
    plot();
  }
  function demo() {
    ++request;
    const rows = [
      ['时间', '通道 A', '通道 B', '通道 C'],
      ['s', 'mV', 'mV', 'mV'],
    ];
    for (let i = 0; i <= 350; i++) {
      const x = i / 50;
      rows.push([
        x,
        ...[0, 1, 2].map(
          (j) =>
            0.22 * Math.sin(4 * x + j) +
            0.035 * Math.cos(33 * x + j) +
            (0.85 + j * 0.16) * Math.exp(-((x - 3.4) ** 2) / 0.35) +
            0.08 * x,
        ),
      ]);
    }
    start(
      { fileName: 'Time_series_demo.csv', demo: true, sheets: [{ name: 'Data', rows }] },
      {
        transpose: false,
        skip: false,
        headerRows: 2,
        header: 1,
        units: 2,
        x: 0,
        title: '时间',
        xUnit: 's',
        value: '信号',
        unit: 'mV',
        row: 0,
        second: '通道',
        ys: [1, 2, 3],
        names: rows[0].slice(1),
        groups: ['', '', ''],
      },
    );
  }
  function buildProject() {
    D.check(!dirty && result, '请应用映射后保存');
    return {
      app: 'PolarisView',
      type: 'polarisview_data_snapshot',
      schemaVersion: 1,
      savedAt: new Date().toISOString(),
      version: parent.POLARISVIEW_VERSION || '9.0.0',
      ...book,
      activeSheetName: sheet().name,
      params: mapping,
      steps,
      series: $('Series').selectedIndex,
      pins,
      view: $('View').value,
      integration: !!analysis,
      mode: $('Mode').value,
      angles: $('Angles').checked,
      position: $('Position').value,
      zoom: chart?.getOption()?.dataZoom?.map((z) => [z.start, z.end]),
      locked,
      style: [
        $('Font').value,
        $('Width').value,
        $('Ticks').value,
        $('Palette').value,
        $('Legend').checked,
        split,
      ],
    };
  }
  function restoreProject(p) {
    const index = p.sheets.findIndex((t) => t.name === p.activeSheetName);
    D.check(
      index >= 0 &&
        p.schemaVersion === 1 &&
        Array.isArray(p.steps) &&
        Array.isArray(p.pins) &&
        p.pins.length <= 4 &&
        [p.series, ...p.pins].every((i) => Number.isInteger(i) && i >= 0 && i < p.params.ys.length),
      '项目选择超出范围',
    );
    const r = compute(p.sheets[index].rows, p.params, p.steps);
    D.check(
      ['curve', 'multi', 'heat', 'profile', 'resid'].includes(p.view) &&
        ['none', 'raman_cm', 'pl_ev', 'pl_nm'].includes(p.mode) &&
        typeof p.angles === 'boolean' &&
        typeof p.position === 'string' &&
        (!p.position || Number.isFinite(D.num(p.position))) &&
        Array.isArray(p.style) &&
        p.style[5] >= 30 &&
        p.style[5] <= 68 &&
        ['Font', 'Width', 'Ticks', 'Palette'].every((id, i) =>
          [...$(id).options].some((o) => o.value === p.style[i]),
        ),
      '项目显示参数无效',
    );
    if (p.view === 'resid')
      D.check(
        r.unit === p.params.unit &&
          r.x.length === r.original.x.length &&
          r.x.every((v, i) => v === r.original.x[i]),
        '残差视图无效',
      );
    if (p.view === 'profile')
      D.check(
        p.angles &&
          p.params.row &&
          r.coords.every((v) => Number.isFinite(D.num(v))) &&
          Number.isFinite(D.num(p.position)),
        '偏振角剖面无效',
      );
    if (p.integration) {
      D.check(D.grid(r.x).mono, '分析区间无效');
      r.Y.forEach((y) => D.integral(r.x, y));
    }
    D.check(
      !p.zoom ||
        (Array.isArray(p.zoom) &&
          p.zoom.length === (['heat', 'profile'].includes(p.view) ? 4 : 2) &&
          p.zoom.every(
            (z) =>
              Array.isArray(z) &&
              z.length === 2 &&
              z.every(Number.isFinite) &&
              z[0] >= 0 &&
              z[0] < z[1] &&
              z[1] <= 100,
          )),
      '缩放范围无效',
    );
    ++request;
    start(
      { fileName: p.fileName, hash: p.hash, sheets: p.sheets, demo: p.demo, origin: p.origin },
      p.params,
      p.steps,
      index,
    );
    pins = p.pins.slice();
    $('Series').selectedIndex = p.series;
    $('View').value = p.view;
    $('Mode').value = p.mode;
    $('Angles').checked = p.angles;
    $('Position').value = p.position;
    ['Font', 'Width', 'Ticks', 'Palette'].forEach((id, i) => ($(id).value = p.style[i]));
    $('Legend').checked = p.style[4];
    split = p.style[5];
    if (p.integration) integrate();
    plot();
    if (p.zoom) {
      chart.dispatchAction({
        type: 'dataZoom',
        batch: p.zoom.map(([start, end], dataZoomIndex) => ({ start, end, dataZoomIndex })),
      });
      if (p.locked) $('Lock').click();
    }
  }
  click('Choose', () => $('File').click());
  click('Open', () => $('File').click());
  $('File').onchange = guard(() => {
    const file = $('File').files[0];
    $('File').value = '';
    return load(file);
  });
  root.ondragover = (e) => e.preventDefault();
  root.ondrop = guard((e) => {
    e.preventDefault();
    e.stopPropagation();
    return load(e.dataTransfer.files[0]);
  });
  click('Polar', polarDemo);
  click('Try', demo);
  $('Sheet').onchange = guard(() => {
    state.rawRows = sheet().rows;
    dirty = true;
    sync();
    steps = [];
    renderSteps();
    $('Mapping').open = true;
    loadMap(null);
  });
  $('Fields').oninput = guard(() => {
    if (!dirty) invalidate();
  });
  for (const id of ['X', 'Header', 'Units', 'Start']) $(id).onchange = guard(() => columns());
  $('Transpose').onchange = guard(() => {
    $('X').innerHTML = '';
    columns();
  });
  click('Apply', () => apply(read(), steps));
  click('SaveTemplate', () => {
    localStorage.setItem('polaris.data.mapping', JSON.stringify(mapping));
    note('导入模板已保存在当前浏览器');
  });
  click('Template', () => {
    const m = JSON.parse(localStorage.getItem('polaris.data.mapping'));
    D.check(m, '尚未保存模板');
    invalidate();
    loadMap(m);
  });
  $('Op').onchange = () => {
    hint();
    const op = $('Op').value;
    if (D.algorithms[op]) return;
    if (op === 'crop' && result) {
      const q = D.stats(result.x);
      $('A').value = q.min;
      $('B').value = q.max;
    } else $('A').value = /smooth|hampel/.test(op) ? 5 : 1;
  };
  click('Add', () => {
    const next = steps.slice(),
      i = +$('Add').dataset.index;
    const s = {
      op: $('Op').value,
      enabled: true,
      a: $('A').parentElement.hidden ? null : $('A').valueAsNumber,
      b: $('B').parentElement.hidden ? null : $('B').valueAsNumber,
      time: new Date().toISOString(),
    };
    if (Number.isInteger(i)) next[i] = s;
    else next.push(s);
    change(next);
  });
  click('Undo', () => change(undo.at(-1), 'undo'));
  click('Redo', () => change(redo.at(-1), 'redo'));
  click('Reset', () => change([]));
  click('Plot', plot);
  click('Raw', preview);
  click('Quality', () =>
    tab(
      table([['源行', '源列', '质量提示'], ...result.issues.slice(0, 1000)]) +
        '<p>最多预览 1000 条，Excel 包含全部记录。</p>',
    ),
  );
  click('Stats', () => tab(table(statistics(result, mapping))));
  click('Area', integrate);
  for (const id of ['Excel', 'Csv', 'Png']) click(id, () => exportData(id));
  click('Separate', () => {
    const rows = processed(result, mapping);
    D.check(mapping.ys.length <= 200, '拆分导出限 200 条序列');
    const tabs = workbook(result, mapping, sheet());
    mapping.names.forEach((n, i) =>
      tabs.push({
        name: 'Series_' + (i + 1),
        rows: rows.map((r) => [r[0], r[i + 1]]),
        freezeAxis: true,
        headerRows: mapping.row ? 2 : 1,
        tabRole: i + 1,
      }),
    );
    download(tabs, ExportNames.file(book.fileName, 'series', 'xlsx', { simulated: book.demo }));
  });
  function batch(align) {
    const selected = [...$('Batch').querySelectorAll(':checked')].map((e) => book.sheets[+e.value]);
    D.check(selected.length, '请勾选工作表');
    const tabs = [],
      m = mapping,
      signature = (t) => {
        const r = D.orient(t.rows, m.transpose);
        return JSON.stringify([
          r.reduce((w, a) => Math.max(w, a.length), 0),
          ...[m.header, m.units].filter(Boolean).map((i) => [m.x, ...m.ys].map((j) => r[i - 1]?.[j])),
        ]);
      };
    const computed = [];
    selected.forEach((t, i) => {
      D.check(signature(t) === signature(sheet()), t.name + ' 的表头、单位或列数不一致，已取消整个批次');
      const r = compute(t.rows, m, steps);
      computed.push(r);
      tabs.push(...workbook(r, m, t).map((s) => ({ ...s, name: i + 1 + '_' + s.name })));
    });
    if (align) {
      D.check(computed.length >= 2, '请选择至少两张表');
      const merged = D.align(computed);
      tabs.unshift({
        name: 'Aligned',
        rows: [
          [
            xTitle(),
            ...selected.flatMap((t) => m.names.map((n) => t.name + ' · ' + axisLabel(n, result.unit))),
          ],
          ...merged.x.map((x, i) => [x, ...merged.Y.map((y) => y[i])]),
        ],
        columnRoles: ['axis', ...selected.flatMap((t, i) => m.names.map(() => i + 1))],
        freezeAxis: true,
      });
      tabs.push({
        name: 'Alignment',
        rows: [
          ['Method', 'Linear, common domain, first table grid'],
          ['Reference', selected[0].name],
          ['Start', merged.x[0]],
          ['End', merged.x.at(-1)],
        ],
      });
    }
    download(
      tabs,
      ExportNames.file(book.fileName, align ? 'aligned' : 'batch_processed', 'xlsx', { simulated: book.demo }),
    );
  }
  click('BatchExport', () => batch(false));
  click('Align', () => batch(true));
  $('Position').onchange = guard(() => {
    if (!dirty && $('View').value === 'profile') plot();
  });
  $('Angles').onchange = guard(() => {
    if (!dirty && $('View').value === 'profile') plot();
  });
  $('Series').onchange = guard(() => {
    plot();
  });
  for (const id of ['View', 'Font', 'Width', 'Ticks', 'Legend', 'Palette']) $(id).onchange = guard(plot);
  click('Pin', () => {
    const j = $('Series').selectedIndex;
    if (pins.includes(j)) pins = pins.filter((i) => i !== j);
    else {
      D.check(pins.length < 4, '最多固定 4 条');
      pins.push(j);
    }
    $('View').value = 'curve';
    plot();
    note('固定对比 · ' + (pins.map((i) => mapping.names[i]).join('、') || '无'));
  });
  click('Restore', () => $('Chart').ondblclick());
  click('Auto', () => chart.dispatchAction({ type: 'dataZoom', dataZoomIndex: 1, start: 0, end: 100 }));
  click('Lock', () => {
    locked = !locked;
    $('Lock').textContent = locked ? '解锁' : '锁定';
    plot();
  });
  function mobile() {
    if (innerWidth <= 850 && !dirty) $('Body').classList.add('compact');
  }
  window.matchMedia('(max-width:850px)').addEventListener('change', mobile);
  click('Back', () => $('Body').classList.add('compact'));
  click('Collapse', () => $('Body').classList.toggle('compact'));
  click('Full', () =>
    document.fullscreenElement ? document.exitFullscreen() : $('Stage').requestFullscreen(),
  );
  function drag(id, move) {
    const e = $(id);
    e.onpointerdown = (ev) => {
      e.setPointerCapture(ev.pointerId);
      e.onpointermove = move;
    };
    e.onlostpointercapture = () => {
      e.onpointermove = null;
    };
  }
  drag('Resize', (e) =>
    root.style.setProperty('--panel', Math.max(245, Math.min(innerWidth * 0.45, e.clientX)) + 'px'),
  );
  drag('Split', (e) => {
    const b = $('Chart').getBoundingClientRect();
    split = Math.max(30, Math.min(68, ((e.clientY - b.top) * 100) / b.height));
    plot();
  });
  new MutationObserver(() => {
    if (!dirty && !$('Visual').hidden) plot();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  document.addEventListener(
    'keydown',
    (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (parent !== window && ['o', 's'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        if (!e.repeat)
          parent.document
            .getElementById(
              e.key.toLowerCase() === 'o'
                ? 'btnOpenProjectFile'
                : e.shiftKey
                  ? 'btnSaveProjectAs'
                  : 'btnSaveProjectArchive',
            )
            ?.click();
        return;
      }
      if (e.key.toLowerCase() === 'z' && !e.target.matches('input,textarea')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        $(e.shiftKey ? 'Redo' : 'Undo').click();
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopImmediatePropagation();
        $('Apply').click();
      }
    },
    true,
  );
  function acceptExternalMatrix(payload) {
    const sheets = payload.sheetNames?.length
      ? payload.sheetNames.map((name) => ({ name, rows: payload.sheets[name] }))
      : [{ name: 'Data', rows: payload.rows }];
    const index = Math.max(
      0,
      sheets.findIndex((t) => t.name === payload.defaultSheet),
    );
    const rows = sheets[index].rows;
    const ys = rows[0].slice(1).map((_, i) => i + 1);
    const optical = String(rows[1][0]).toLowerCase() === 'angle_deg';
    const m = {
      header: 1,
      headerRows: payload.headerRows,
      units: 0,
      x: 0,
      ys,
      names: ys.map((i) => String(rows[0][i] || '列 ' + i)),
      groups: ys.map(() => ''),
      transpose: false,
      skip: false,
      row: optical ? 2 : 0,
      second: optical ? '光学角 (°)' : '采集列',
      title: rows[0][0],
      xUnit: '',
      unit: '',
      value: '强度',
    };
    compute(rows, m, []);
    request++;
    note();
    start(
      {
        fileName: payload.fileName,
        demo: payload.dataKind === 'simulation',
        origin: {
          source: payload.source,
          mode: payload.spectralMode,
          sourceFileName: payload.sourceFileName,
          excitationNm: payload.excitationNm,
        },
        sheets,
      },
      m,
      [],
      index,
    );
  }
  function send(target, integrated = false) {
    D.check(!dirty && parent.workspaceRouter, '请先确认数据并在主工作台打开');
    const r = result,
      mode = $('Mode').value,
      angles = $('Angles').checked;
    const coords = r.coords.map(D.num);
    if (angles || target === 'single')
      D.check(
        angles && mapping.row > 0 && coords.every(Number.isFinite),
        '需在映射中指定数值坐标行，并确认光学角度',
      );
    const fileName = book.origin?.sourceFileName || book.fileName,
      source = book.origin?.source || { sources: [{ fileName, sha256: book.hash }] },
      dataKind = book.demo ? 'simulation' : 'derived';
    const processing = {
      sourceData: source,
      sheetName: sheet().name,
      parameters: mapping,
      steps,
      excitationNm: book.origin?.excitationNm,
    };
    if (target === 'single') {
      D.check(coords.length >= 3, '至少需要三个偏振角');
      const v = $('Position').valueAsNumber;
      const { min, max } = D.stats(r.x);
      if (!integrated) D.check(Number.isFinite(v) && v >= min && v <= max, 'X 超出数据范围');
      const i = r.x.reduce((k, t, j) => (Math.abs(t - v) < Math.abs(r.x[k] - v) ? j : k), 0);
      if (integrated) D.check(D.grid(r.x).mono, '积分需要严格单调坐标');
      else D.check(r.x.filter((t) => t === r.x[i]).length === 1, '该 X 有多个采样点，请先选择或合并重复点');
      const rows = coords.map((angle, j) => [angle, integrated ? D.integral(r.x, r.Y[j]).at(-1) : r.Y[j][i]]);
      D.check(
        rows.every((t) => Number.isFinite(t[1])),
        '截面含缺失值，无法发送',
      );
      if (integrated) processing.interval = [r.x[0], r.x.at(-1)];
      else processing.xPosition = r.x[i];
      parent.workspaceRouter.transfer('single', {
        type: 'series',
        rows,
        label:
          ExportNames.stem(fileName) +
          ' · ' +
          (integrated ? '积分 ' + processing.interval.join(' – ') : 'X = ' + r.x[i]),
        provenance: {
          sourceType: 'matrix_filter',
          fileName,
          origin: 'matrix',
          dataKind,
          angleBasis: 'optical',
          angleUnit: 'deg',
          intensityUnit: integrated ? (r.unit || 'Y') + '·' + (mapping.xUnit || 'X') : r.unit || 'a.u.',
          processing,
        },
      });
      return;
    }
    const declared = (mapping.xUnit || mapping.title).trim().toLowerCase();
    const expected = /\bnm\b|波长/.test(declared)
      ? 'pl_nm'
      : /\bev\b|光子能量/.test(declared)
        ? 'pl_ev'
        : /raman|拉曼/.test(declared)
          ? 'raman_cm'
          : null;
    D.check(!expected || expected === mode, '所选光谱坐标与数据轴描述不一致');
    D.check(
      !mapping.xUnit || expected || (mode === 'raman_cm' && /^cm(\^-1|⁻¹|-1)$/.test(declared)),
      '该坐标单位不能直接发送为光谱',
    );
    const title = { pl_ev: 'Photon_Energy (eV)', pl_nm: 'Wavelength (nm)', raman_cm: 'Raman_Shift (cm^-1)' }[
      mode
    ];
    D.check(title, '请先明确光谱坐标，选择仅声明单位，不换算数值');
    D.check(!book.origin?.mode || book.origin.mode === mode, '光谱轴与来源不一致，请在 Raman / PL 中换算');
    D.check(
      r.x.length >= 3 && D.grid(r.x).mono && r.Y.every((y) => y.every(Number.isFinite)),
      '光谱需要完整、单调且至少 3 点的数据',
    );
    const rows = [[title, ...mapping.names]];
    if (angles) rows.push(['Angle_deg', ...coords]);
    r.x.forEach((v, i) => rows.push([v, ...r.Y.map((y) => y[i])]));
    parent.workspaceRouter.transfer('raman', {
      type: 'filteredMatrix',
      rows,
      source,
      sourceFileName: fileName,
      dataKind,
      processing,
      targetSpectralMode: mode,
      fileName: ExportNames.file(fileName, 'processed', 'csv', { simulated: book.demo }),
      summary:
        steps
          .filter((t) => t.enabled)
          .map((t) => D.ops[t.op])
          .join(' → ') || '原始数据',
    });
  }
  click('Single', () => send('single'));
  click('IntegralSingle', () => send('single', true));
  click('Raman', () => send('raman'));
  click('Pull', () => {
    const payload = parent.ramanStudio?.buildFilterTransferPayload();
    D.check(payload, '请先在 Raman / PL 中载入数据');
    parent.workspaceRouter.transfer('matrix', payload);
  });
  root.hidden = false;
  MF.app = {
    state,
    ready: true,
    buildProject,
    restoreProject,
    load,
    compute,
    get result() {
      return result;
    },
    acceptExternalMatrix,
    onParentActivate: sync,
  };
  sync();
})(globalThis.PolarisData);
