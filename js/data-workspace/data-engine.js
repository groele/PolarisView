// Numerical core for shared-X numeric series. Never mutate source rows.
(function (MF) {
  'use strict';
  const finite = Number.isFinite;
  const num = (v) =>
    typeof v === 'number'
      ? v
      : typeof v === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v.trim())
        ? Number(v)
        : NaN;
  function check(ok, msg) {
    if (!ok) throw Error(msg);
  }
  function stats(y) {
    const a = y.filter(finite).sort((u, v) => u - v),
      n = a.length;
    if (!n) return { n: 0, mean: null, sd: null, sem: null, min: null, median: null, max: null };
    let mean = 0,
      s = 0;
    a.forEach((v, i) => {
      const d = v - mean;
      mean += d / (i + 1);
      s += d * (v - mean);
    });
    const sd = n > 1 ? Math.sqrt(s / (n - 1)) : null;
    return {
      n,
      mean,
      sd,
      sem: n > 1 ? sd / Math.sqrt(n) : null,
      min: a[0],
      median: (a[(n - 1) >> 1] + a[n >> 1]) / 2,
      max: a.at(-1),
    };
  }
  function orient(rows, t) {
    if (!t) return rows;
    const w = rows.reduce((m, r) => Math.max(m, r.length), 0);
    check(w * rows.length <= 5000000, '转置矩阵过大，请缩小范围');
    return Array.from({ length: w }, (_, j) => rows.map((r) => r[j] ?? null));
  }
  function grid(x) {
    const h = x[1] - x[0];
    let mono = !!h,
      uniform = true;
    for (let i = 1; i < x.length; i++) {
      const d = x[i] - x[i - 1];
      if (Math.sign(d) !== Math.sign(h)) mono = false;
      if (Math.abs(d - h) > Math.abs(h) * 1e-6) uniform = false;
    }
    return { mono, uniform };
  }
  function integral(x, y) {
    check(y.every(finite), '积分区间有缺失值，请先修复或裁剪');
    let acc = 0;
    return y.map((v, i) => (i ? (acc += ((x[i] - x[i - 1]) * (v + y[i - 1])) / 2) : 0));
  }
  function diff(x, y, second) {
    check(x.length >= 3, '求导需要至少 3 点');
    return x.map((xi, i) => {
      const j = Math.max(1, Math.min(x.length - 2, i)),
        l = x[j] - x[j - 1],
        r = x[j + 1] - x[j];
      const dl = (y[j] - y[j - 1]) / l,
        dr = (y[j + 1] - y[j]) / r,
        a = (dr - dl) / (l + r);
      return second ? 2 * a : dl + a * (l + 2 * (xi - x[j]));
    });
  }
  function interp(x, y, target, method) {
    const points = x.map((v, i) => [v, y[i], -1]).filter((r) => finite(r[1]));
    check(points.length >= 2, '插值需要至少 2 个有效点');
    if (points[0][0] > points.at(-1)[0]) points.reverse();
    const min = points[0][0],
      max = points.at(-1)[0];
    const lookup = new Map(points.map((r) => [r[0], r[1]]));
    const merged = points.concat(target.map((v, i) => [v, NaN, i])).sort((a, b) => a[0] - b[0]);
    const filled = MF.outliers.fillMaskedValues(
      merged.map((r) => r[0]),
      merged.map((r) => r[1]),
      merged.map((r) => r[2] >= 0),
      method,
    );
    const out = target.map(() => NaN);
    merged.forEach(([v, , i], k) => {
      if (i >= 0 && v >= min && v <= max) out[i] = lookup.get(v) ?? filled[k];
    });
    return out;
  }
  const ops = {
    sort: '按 X 升序',
    merge: '重复 X 取均值',
    crop: '裁剪 X 区间',
    linear: '线性补缺',
    pchip: 'PCHIP 补缺',
    resample: '等步长重采样',
    hampel: 'Hampel 去异常',
    smooth: '滑动平均',
    baseline: '两端直线扣背景',
    add: '加常数',
    sub: '减常数',
    mul: '乘常数',
    div: '除常数',
    refAdd: '加参考列',
    refSub: '减参考列',
    refMul: '乘参考列',
    refDiv: '除参考列',
    max: '最大值归一化',
    abs: '绝对峰值归一化',
    range: 'Min–Max',
    z: 'Z-score',
    area: '面积归一化',
    d1: '一阶导数',
    d2: '二阶导数',
    sum: '累计积分',
  };
  const algorithms = {};
  for (const [mode, label] of Object.entries({
    asls: 'AsLS',
    airpls: 'airPLS',
    arpls: 'arPLS',
    imodpoly: 'IModPoly',
    poly: '多项式',
    snip: 'SNIP',
    rollingball: '滚球',
    linear: '端点平均',
  })) {
    const meta = MF.baseline.BASELINE_META[mode];
    ops['bg_' + mode] = '扣背景 · ' + label;
    algorithms['bg_' + mode] = { ...meta, mode, baseline: true };
  }
  for (const [mode, label] of Object.entries({
    sgolay: 'Savitzky–Golay',
    whittaker: 'Whittaker',
    bilateral: '双边',
    wavelet: '小波',
    loess: 'LOESS',
    lowess: 'LOWESS',
    rloess: 'RLOESS',
    rlowess: 'RLOWESS',
    gaussian: '高斯',
    fft: 'FFT',
    ema: 'EMA',
    movmedian: '滑动中位数',
  })) {
    const meta = MF.smoothing.SMOOTH_META[mode],
      range = MF.smoothing.SMOOTH_RANGE[mode];
    ops['sm_' + mode] = '平滑 · ' + label;
    algorithms['sm_' + mode] = {
      mode,
      window: range.kind === 'window',
      p1: {
        ...range,
        lbl: range.kind === 'window' ? '奇数窗口（点）' : meta.pLbl,
        def: meta.pDef,
        int: range.kind === 'window' || range.kind === 'int',
      },
      p2: meta.eOff ? null : { lbl: meta.eLbl, def: meta.eDef, min: meta.eMin, max: meta.eMax, int: true },
      hint: meta.hint,
    };
  }
  function filter(y, x, algo, a, b) {
    const { mono, uniform } = grid(x);
    check(mono && y.every(finite) && x.length >= 3, '请先处理缺失值、折返及重复坐标，至少需要 3 点');
    check(
      uniform || ['loess', 'lowess', 'rloess', 'rlowess', 'imodpoly', 'poly', 'linear'].includes(algo.mode),
      '该算法要求等间距采样，请先重采样',
    );
    for (const [p, v] of [
      [algo.p1, a],
      [algo.p2, b],
    ])
      if (p)
        check(
          finite(v) && v >= p.min && v <= p.max && (!p.int || Number.isInteger(v)),
          p.lbl + ' 超出允许范围',
        );
    if (algo.window) check(a % 2 === 1 && a <= x.length, '窗口须为奇数且不能超过数据长度');
    if (algo.mode === 'sgolay') check(b < a, '阶数须小于窗口');
    if (['imodpoly', 'poly'].includes(algo.mode)) check(a < x.length, '阶数须小于样本量');
    if (['snip', 'rollingball', 'linear'].includes(algo.mode)) check(2 * a <= x.length, '半窗或端点长度过大');
    const values = algo.baseline
      ? MF.baseline.estimateBaselineCurve(y, x, algo.mode, a, b)
      : MF.smoothing.smoothColumn(y, x, algo.mode, a, b);
    check(values?.length === y.length && values.every(finite), '算法未返回完整有限数值，未应用本步');
    return Array.from(values, (v, i) => (algo.baseline ? y[i] - v : v));
  }
  function process(raw, m, steps = []) {
    const rows = orient(raw, m.transpose),
      w = rows.reduce((v, r) => Math.max(v, r.length), 0);
    const cols = m.ys,
      head = m.headerRows;
    check(
      Number.isInteger(head) &&
        head >= 0 &&
        head < rows.length &&
        Array.isArray(cols) &&
        cols.length &&
        new Set([m.x, ...cols]).size === cols.length + 1 &&
        [m.x, ...cols].every((j) => Number.isInteger(j) && j >= 0 && j < w),
      '请指定有效且不重复的 X 和 Y 列',
    );
    check(Array.isArray(steps) && steps.length <= 100, '处理步骤过多');
    const issues = [],
      changes = [],
      log = [],
      seen = new Set();
    let x = [],
      ids = [],
      Y = cols.map(() => []);
    const loc = (i, j) => (m.transpose ? [j + 1, i + 1] : [i + 1, j + 1]);
    for (let i = head; i < rows.length; i++) {
      const row = rows[i],
        v = num(row[m.x]);
      if (row.length < w) issues.push([...loc(i, row.length), '短行']);
      if (!finite(v)) {
        issues.push([...loc(i, m.x), '无效 X，已排除']);
        continue;
      }
      if (seen.has(v)) issues.push([...loc(i, m.x), '重复 X']);
      seen.add(v);
      x.push(v);
      ids.push(i + 1);
      cols.forEach((c, j) => {
        const a = num(row[c]);
        if (!finite(a)) issues.push([...loc(i, c), '缺失或无效 Y']);
        Y[j].push(finite(a) ? a : NaN);
      });
    }
    check(x.length >= 2, '至少需要两个有效 X 数据点');
    const skipped = rows.length - head - x.length;
    if (skipped)
      check(
        m.skip === true,
        '有 ' +
          skipped +
          ' 行无效 X，首个在数据行 ' +
          issues.find((a) => a[2].includes('无效 X'))[m.transpose ? 1 : 0] +
          '。请修正映射或明确排除。',
      );
    const axis = grid(x);
    if (!axis.mono) issues.push(['', '', 'X 重复或折返，保留采集顺序']);
    if (!axis.uniform) issues.push(['', '', '非均匀间距']);
    Y.forEach((y, j) => {
      if (!y.some(finite)) issues.push(['', cols[j] + 1, '整列无有效数据']);
    });
    const original = { x, Y, ids };
    let unit = m.unit || '';
    for (const step of steps) {
      const { op, a, b } = step;
      check(Object.hasOwn(ops, op) && typeof step.enabled === 'boolean', '处理步骤无效');
      const from = x.length,
        previous = Y,
        oldIds = ids;
      if (!step.enabled) {
        log.push([op, '停用 ' + JSON.stringify({ a, b }), from, from, 0, step.time]);
        continue;
      }
      const { mono, uniform } = grid(x);
      if (
        ['linear', 'pchip', 'resample', 'area', 'd1', 'd2', 'sum', 'baseline', 'smooth', 'hampel'].includes(op)
      )
        check(mono, '请先处理折返或重复 X，必要时分段分析');
      if (['smooth', 'hampel'].includes(op))
        check(
          uniform && Number.isInteger(a) && a >= 3 && a % 2 === 1 && a <= Math.min(501, x.length),
          '窗口须为不超过点数且 ≤501 的奇数，至少 3，要求等间距采样',
        );
      if (['add', 'sub', 'mul', 'div', 'crop', 'resample'].includes(op)) check(finite(a), '参数必须为有限数');
      let affected = 0;
      if (op === 'sort' || op === 'crop') {
        if (op === 'crop') check(finite(b) && a < b, '请填写递增的裁剪区间');
        let order = x.map((_, i) => i);
        if (op === 'sort') order.sort((i, j) => x[i] - x[j]);
        else order = order.filter((i) => x[i] >= a && x[i] <= b);
        check(order.length >= 2, '区间不足 2 点');
        affected = from - order.length + order.filter((i, j) => i !== j).length;
        x = order.map((i) => x[i]);
        ids = order.map((i) => ids[i]);
        Y = Y.map((y) => order.map((i) => y[i]));
      } else if (op === 'merge') {
        const groups = new Map();
        x.forEach((v, i) => {
          if (!groups.has(v)) groups.set(v, []);
          groups.get(v).push(i);
        });
        const g = [...groups.values()];
        ids = g.map((t) => t.map((i) => ids[i]).join(','));
        x = [...groups.keys()];
        Y = Y.map((y) => g.map((t) => stats(t.map((i) => y[i])).mean ?? NaN));
        affected = from - x.length;
      } else if (op === 'resample') {
        const span = x.at(-1) - x[0],
          n = Math.floor(Math.abs(span) / a + 1e-10) + 1;
        check(a > 0 && n >= 2 && n * Y.length <= 2000000, '步长应为正，输出须至少两点且不超过 200 万个值');
        check(
          Y.every((y) => y.every(finite)),
          '请先显式处理缺失值再重采样',
        );
        const target = Array.from({ length: n }, (_, i) => x[0] + i * a * Math.sign(span));
        if (Math.abs(target.at(-1) - x.at(-1)) < a * 1e-9) target[n - 1] = x.at(-1);
        check(grid(target).mono, '步长低于数值分辨率');
        Y = Y.map((y) => interp(x, y, target, 'linear'));
        x = target;
        ids = x.map(() => null);
        affected = n;
      } else {
        const ref = previous[a - 1];
        if (op.startsWith('ref')) check(ref, '无效参考列，请输入选中序列的序号');
        Y = previous.map((y, j) => {
          if (algorithms[op]) return filter(y, x, algorithms[op], a, b);
          if (op === 'linear' || op === 'pchip') {
            const z = interp(x, y, x, op);
            return y.map((v, i) => (finite(v) ? v : z[i]));
          }
          if (op === 'sum') return integral(x, y);
          if (op === 'd1' || op === 'd2') return diff(x, y, op === 'd2');
          if (op === 'baseline') {
            check(finite(y[0]) && finite(y.at(-1)), '端点缺失');
            return y.map((v, i) => v - y[0] - ((y.at(-1) - y[0]) * (x[i] - x[0])) / (x.at(-1) - x[0]));
          }
          if (op === 'hampel' || op === 'smooth')
            return y.map((v, i) => {
              const r = (a - 1) / 2;
              if (i < r || i >= y.length - r || !finite(v)) return v;
              const win = y.slice(i - r, i + r + 1),
                s = stats(win);
              if (s.n !== a) return v;
              if (op === 'smooth') return s.mean;
              const mad = stats(win.map((t) => Math.abs(t - s.median))).median;
              return Math.abs(v - s.median) > 3 * 1.4826 * mad ? s.median : v;
            });
          const s = stats(y),
            den = {
              max: s.max,
              abs: Math.max(Math.abs(s.min), Math.abs(s.max)),
              range: s.max - s.min,
              z: s.sd,
              area: op === 'area' ? integral(x, y).at(-1) : null,
            }[op];
          return y.map((v, i) => {
            const t = op.startsWith('ref') ? ref[i] : a;
            if (['add', 'refAdd'].includes(op)) return v + t;
            if (['sub', 'refSub'].includes(op)) return v - t;
            if (['mul', 'refMul'].includes(op)) return v * t;
            if (['div', 'refDiv'].includes(op)) return t ? v / t : NaN;
            return den ? (v - (op === 'range' ? s.min : op === 'z' ? s.mean : 0)) / den : NaN;
          });
        });
        const xu = m.xUnit || 'X',
          yu = unit || 'Y';
        if (['max', 'abs', 'range', 'z', 'refDiv'].includes(op)) unit = '1';
        if (op === 'refMul') unit = '(' + yu + ')²';
        if (op === 'area') unit = '1/(' + xu + ')';
        if (op === 'd1' || op === 'd2') unit = '(' + yu + ')/(' + xu + ')' + (op === 'd2' ? '²' : '');
        if (op === 'sum') unit = '(' + yu + ')·(' + xu + ')';
        Y.forEach((y, j) =>
          y.forEach((v, i) => {
            if (!finite(v)) v = y[i] = NaN;
            if (!Object.is(v, previous[j][i])) {
              affected++;
              changes.push([log.length + 1, op, oldIds[i], cols[j] + 1, x[i], previous[j][i], v]);
              if (!finite(v)) issues.push([oldIds[i], cols[j] + 1, op + ' 结果未定义']);
            }
          }),
        );
      }
      log.push([op, JSON.stringify({ a, b }), from, x.length, affected, step.time]);
    }
    return { x, Y, ids, original, issues, changes, log, unit, stats: Y.map(stats), skipped };
  }
  function align(sets) {
    check(
      sets.length > 1 && sets.every((r) => grid(r.x).mono && r.Y.every((y) => y.every(finite))),
      '对齐需要单调且无缺失的序列',
    );
    const low = Math.max(...sets.map((r) => Math.min(r.x[0], r.x.at(-1)))),
      high = Math.min(...sets.map((r) => Math.max(r.x[0], r.x.at(-1))));
    const x = sets[0].x.filter((v) => v >= low && v <= high);
    check(x.length >= 2, '公共区间内不足两个参考点');
    return { x, Y: sets.flatMap((r) => r.Y.map((y) => interp(r.x, y, x, 'linear'))) };
  }
  MF.data = { algorithms, align, process, stats, ops, orient, grid, interp, integral, check, num };
})(globalThis.PolarisData);
