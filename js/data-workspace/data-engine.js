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
    const sum = new PolarisNumerics.Accumulator();
    // Center on the median to preserve small spreads on a large DC offset.
    // The scaled sum of squares avoids squaring the physical unit itself.
    const origin = a[n >> 1];
    const deltas = new PolarisNumerics.Accumulator();
    for (const v of a) {
      sum.add(v);
      deltas.add(v - origin);
    }
    const offset = deltas.value / n;
    const mean = finite(sum.value) ? sum.value / n : origin + offset;
    let scale = 0, squares = 0;
    for (const v of a) {
      const d = Math.abs((v - origin) - offset);
      check(finite(d), '统计量超出数值范围，请调整强度单位');
      if (d === 0) continue;
      if (d > scale) {
        squares = 1 + squares * (scale / d) ** 2;
        scale = d;
      } else squares += (d / scale) ** 2;
    }
    const sd = n > 1 ? scale * Math.sqrt(squares / (n - 1)) : null;
    check(finite(mean) && (sd === null || finite(sd)), '统计量超出数值范围，请调整强度单位');
    return {
      n,
      mean,
      sd,
      sem: n > 1 ? sd / Math.sqrt(n) : null,
      min: a[0],
      median: n % 2 ? a[n >> 1] : a[(n >> 1) - 1] / 2 + a[n >> 1] / 2,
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
    let mono = finite(h) && h !== 0,
      uniform = true,
      smoothGrid = !!h,
      prev = h;
    for (let i = 1; i < x.length; i++) {
      const d = x[i] - x[i - 1];
      if (!finite(d) || Math.sign(d) !== Math.sign(h)) mono = false;
      if (Math.abs(d - h) > Math.abs(h) * 1e-6) uniform = false;
      if (i > 1 && Math.abs(d - prev) > Math.max(Math.abs(prev), Math.abs(d)) * 0.05) smoothGrid = false;
      prev = d;
    }
    return { mono, uniform, smoothGrid: mono && smoothGrid };
  }
  function integral(x, y, totalOnly = false) {
    check(x.length === y.length && x.length >= 2 && grid(x).mono, '积分需要等长、严格单调的有效坐标');
    const area = new PolarisNumerics.Accumulator(), out = totalOnly ? null : [0];
    for (let i = 0; i < x.length; i++) {
      check(finite(y[i]), '积分区间有缺失值，请先修复或裁剪');
      if (!i) continue;
      area.trapezoid(x[i] - x[i - 1], y[i - 1], y[i]);
      check(finite(area.value), '积分超出数值范围，请调整数据单位');
      if (out) out.push(area.value);
    }
    return out ?? area.value;
  }

  // Build one interpolation plan per pair of monotone axes, shared by every column.
  // Walk both axes in the same direction, retaining the target's original order.
  function linearPlan(x, target) {
    const direction = x.at(-1) > x[0] ? 1 : -1;
    const forward = (target.at(-1) > target[0]) === (direction > 0);
    const index = new Uint32Array(target.length), weight = new Float64Array(target.length);
    let j = 0;
    for (let k = 0; k < target.length; k++) {
      const i = forward ? k : target.length - 1 - k, v = target[i];
      while (j + 2 < x.length && (v - x[j + 1]) * direction > 0) j++;
      const t = (v - x[j]) / (x[j + 1] - x[j]);
      check(finite(t) && t >= 0 && t <= 1, '重采样位置超出实测范围');
      index[i] = j;
      weight[i] = t;
    }
    return y => {
      check(y.length === x.length, '光谱与横轴长度不一致');
      const result = new Array(target.length);
      for (let i = 0; i < result.length; i++) {
        const j = index[i], t = weight[i];
        result[i] = t === 0 ? y[j] : t === 1 ? y[j + 1] : (1 - t) * y[j] + t * y[j + 1];
        check(finite(result[i]), '重采样结果溢出');
      }
      return result;
    };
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
    whitaker: 'Whitaker-Hayes 差分',
    movmedian: 'Hampel 滑动中位数',
    posspike: '单向正尖峰',
    iqr: '滑动四分位距 IQR',
    movmean: '滑动均值标准差',
    median: '全局中位数 MAD',
  })) {
    const meta = MF.outliers.OUTLIER_META[mode];
    ops['out_' + mode] = '去尖峰 · ' + label;
    algorithms['out_' + mode] = { ...meta, mode, outlier: true, window: !!meta.p1?.window };
  }
  for (const [mode, label] of Object.entries({
    asls: 'AsLS',
    airpls: 'airPLS',
    arpls: 'arPLS',
    rubberband: '橡皮筋下凸包',
    imodpoly: 'IModPoly',
    modpoly: 'ModPoly',
    poly: '多项式',
    snip: 'SNIP',
    rollingball: '滚球',
    linear: '端点平均',
    colPct: '逐列低分位数',
    colMin: '逐列低点归零',
    const: '固定常数',
  })) {
    const meta = MF.baseline.BASELINE_META[mode];
    ops['bg_' + mode] = '扣背景 · ' + label;
    algorithms['bg_' + mode] = { ...meta, mode, baseline: true };
  }
  for (const [mode, label] of Object.entries({
    sgolay: 'Savitzky–Golay',
    adaptive: '自适应双窗 SG',
    whittaker: 'Whittaker',
    bilateral: '双边保峰',
    tv: '全变分保边 TV',
    medsg: '中值+SG 混合',
    wavelet: '小波软阈值',
    loess: 'LOESS',
    lowess: 'LOWESS',
    rloess: 'RLOESS',
    rlowess: 'RLOWESS',
    gaussian: '高斯',
    blackman: 'Blackman 窗',
    fft: 'FFT 低通',
    ema: 'EMA 指数平均',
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
  function filter(y, x, algo, a, b, outBase, stepMeta, axis, sigma) {
    const { mono, uniform, smoothGrid } = axis;
    check(mono && y.every(finite) && x.length >= 3, '请先处理缺失值、折返及重复坐标，至少需要 3 点');
    check(
      uniform ||
        smoothGrid ||
        ['sgolay', 'adaptive', 'loess', 'lowess', 'rloess', 'rlowess', 'imodpoly', 'modpoly', 'poly', 'rubberband', 'linear', 'colPct', 'colMin', 'const'].includes(
          algo.mode,
        ),
      '该算法要求等间距或平滑单调采样，请先重采样',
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
    if (algo.mode === 'sgolay' || algo.mode === 'medsg') check(b < a, '阶数须小于窗口');
    if (['imodpoly', 'modpoly', 'poly'].includes(algo.mode)) check(a < x.length, '阶数须小于样本量');
    if (['snip', 'rollingball', 'linear'].includes(algo.mode)) check(2 * a <= x.length, '半窗或端点长度过大');
    const values = algo.outlier
      ? MF.outliers.despikeColumn(y, x, algo.mode, a, b, stepMeta?.passes || 1, stepMeta?.fill || 'pchip')
      : algo.baseline
        ? MF.baseline.estimateBaselineCurve(y, x, algo.mode, a, b)
        : MF.smoothing.smoothColumn(y, x, algo.mode, a, b, algo.mode === 'adaptive' ? sigma(y) : undefined);
    check(values?.length === y.length && values.every(finite), '算法未返回完整有限数值，未应用本步');
    if (algo.baseline && outBase) outBase.push(Array.from(values));
    return Array.from(values, (v, i) => (algo.baseline ? y[i] - v : v));
  }
  function parseBase(raw, m) {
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
    const issues = [],
      seen = new Set();
    const x = [],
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
    return { x, Y, ids, issues, skipped };
  }
  // Compare only the input and output of a single step, on the same grid
  // and in the same units. A review flag never changes the measured data.
  function inspectFilter(x, y, z, step, j, op, unit, sigma) {
    const before = sigma(y), after = sigma(z);
    const smooth = op === 'smooth' || op.startsWith('sm_');
    const background = op === 'baseline' || op.startsWith('bg_');
    let n = 0, scale = 0, ss = 0, negative = 0, changed = 0, peak = false;
    for (let i = 0; i < y.length; i++) {
      if (!finite(y[i]) || !finite(z[i])) continue;
      const d = y[i] - z[i], a = Math.abs(d);
      check(finite(a), '处理差值溢出，请先缩放强度');
      n++;
      if (a) {
        changed++;
        if (a > scale) { ss = 1 + ss * (scale / a) ** 2; scale = a; }
        else ss += (a / scale) ** 2;
      }
      if (before === null) continue;
      const floor = Math.max(3 * before, 64 * Number.EPSILON * Math.abs(y[i]));
      if (background && z[i] < -floor) negative++;
      if (smooth && i >= 2 && i + 2 < y.length && y[i] > y[i-1] && y[i] >= y[i+1]) {
        const prominence = y[i] - Math.max(y[i-2], y[i+2]);
        if (prominence > 2 * floor && d > Math.max(floor, 0.2 * prominence)) peak = true;
      }
    }
    const negativePct = background && n && before !== null ? 100 * negative / n : null;
    const repairedPct = !smooth && !background && n ? 100 * changed / n : null;
    const note = peak ? '局部峰顶下降明显，请核对窗口与峰宽' :
      negativePct > 5 ? '扣背景后负偏较多，请核对基线与负峰' :
      repairedPct > 5 ? '修复比例超过 5%，请核对尖峰阈值' : '';
    return { step, j, op, unit, n, before, after, rms: n ? scale * Math.sqrt(ss / n) : null, negativePct, repairedPct, note };
  }
  function* processStages(raw, m, steps = [], opts = {}) {
    check(Array.isArray(steps) && steps.length <= 100, '处理步骤过多');
    for (const s of steps) {
      check(s && Object.hasOwn(ops, s.op) && typeof s.enabled === 'boolean', '处理步骤无效');
      check(s.passes === undefined || (Number.isInteger(s.passes) && s.passes >= 1 && s.passes <= 4), '去尖峰轮数须为 1–4 的整数');
      check(s.fill === undefined || ['pchip', 'linear'].includes(s.fill), '去尖峰补值须为 pchip 或 linear');
    }
    const cols = m.ys;
    const base = opts.base || parseBase(raw, m);
    const trackAll = opts.trackChanges !== false;
    const issues = base.issues.slice(),
      changes = [],
      diagnostics = [],
      log = [];
    const scales = new WeakMap();
    const sigma = y => {
      if (!scales.has(y)) scales.set(y, PolarisNumerics.noiseSigma(x, y));
      return scales.get(y);
    };
    let x = base.x,
      ids = base.ids,
      Y = base.Y,
      baseline = null;
    const skipped = base.skipped;
    const original = { x, Y, ids };
    let unit = m.unit || '';
    const cache = opts.cache, mapKey = JSON.stringify(m);
    const prior = cache?.base === base && cache.mapKey === mapKey && cache.trackAll === trackAll ? cache.entries : [];
    const entries = [];
    let prefix = '', reusable = true, retained = 0;
    for (let si = 0; si < steps.length; si++) {
      const step = steps[si], checks = [];
      prefix += JSON.stringify(step) + '\n';
      const hit = reusable && prior[si]?.key === prefix ? prior[si] : null;
      if (hit) {
        ({ x, Y, ids, baseline, unit } = hit);
        issues.length = 0;
        for (const issue of hit.issues) issues.push(issue);
        for (const change of hit.changes) changes.push(change);
        for (const q of hit.checks || []) {
          diagnostics.push(q);
          scales.set(Y[q.j], q.after);
        }
        log.push(hit.log);
        entries.push(hit);
        retained += x.length * Y.length;
        continue;
      }
      reusable = false;
      const { op, a, b } = step;
      check(Object.hasOwn(ops, op) && typeof step.enabled === 'boolean', '处理步骤无效');
      const inputUnit = unit;
      const countKind = {sort: 'moved_rows', crop: 'removed_rows', merge: 'merged_away_rows', resample: 'output_rows'}[op] || 'changed_cells';
      const from = x.length,
        previous = Y,
        oldIds = ids;
      if (!step.enabled) {
        log.push([op, JSON.stringify({ a, b, passes: step.passes, fill: step.fill, enabled: step.enabled }), from, from, 0, step.time, false, countKind, inputUnit, unit]);
        if (cache && entries.length === si && retained + x.length * Y.length <= 8000000) {
          entries.push({ key: prefix, x, Y, ids, baseline, unit, issues: issues.slice(), changes: [], log: log.at(-1) });
          retained += x.length * Y.length;
        }
        continue;
      }
      const axis = grid(x);
      const { mono, uniform, smoothGrid } = axis;
      if (
        ['linear', 'pchip', 'resample', 'area', 'd1', 'd2', 'sum', 'baseline', 'smooth', 'hampel'].includes(op)
      )
        check(mono, '请先处理折返或重复 X，必要时分段分析');
      if (['smooth', 'hampel'].includes(op))
        check(
          (uniform || smoothGrid) && Number.isInteger(a) && a >= 3 && a % 2 === 1 && a <= Math.min(501, x.length),
          '窗口须为不超过点数且 ≤501 的奇数，至少 3，要求等间距或平滑单调采样',
        );
      if (['add', 'sub', 'mul', 'div', 'crop', 'resample'].includes(op)) check(finite(a), '参数必须为有限数');
      let affected = 0;
      if (op === 'sort' || op === 'crop') {
        if (op === 'crop') check(finite(b) && a < b, '请填写递增的裁剪区间');
        let order = x.map((_, i) => i);
        if (op === 'sort') order.sort((i, j) => x[i] - x[j]);
        else order = order.filter((i) => x[i] >= a && x[i] <= b);
        check(order.length >= 2, '区间不足 2 点');
        affected = op === 'crop' ? from - order.length : order.filter((i, j) => i !== j).length;
        x = order.map((i) => x[i]);
        ids = order.map((i) => ids[i]);
        Y = Y.map((y) => order.map((i) => y[i]));
        if (baseline) baseline = baseline.map((bRow) => order.map((i) => bRow[i]));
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
        baseline = null;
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
        const sample = linearPlan(x, target);
        Y = [];
        for (const y of previous) {
          Y.push(sample(y));
          yield;
        }
        x = target;
        ids = x.map(() => null);
        baseline = null;
        affected = n;
      } else {
        const ref = previous[a - 1];
        if (op.startsWith('ref')) check(ref, '无效参考列，请输入选中序列的序号');
        const stepBase = [];
        Y = [];
        const applyColumn = (y, j) => {
          if (algorithms[op]) return filter(y, x, algorithms[op], a, b, stepBase, step, axis, sigma);
          if (op === 'linear' || op === 'pchip') {
            const z = interp(x, y, x, op);
            return y.map((v, i) => (finite(v) ? v : z[i]));
          }
          if (op === 'sum') return integral(x, y);
          if (op === 'd1' || op === 'd2') return diff(x, y, op === 'd2');
          if (op === 'baseline') {
            check(finite(y[0]) && finite(y.at(-1)), '端点缺失');
            const bRow = x.map((xi) => y[0] + ((y.at(-1) - y[0]) * (xi - x[0])) / (x.at(-1) - x[0]));
            stepBase.push(bRow);
            return y.map((v, i) => v - bRow[i]);
          }
          if (op === 'hampel' && y.every(finite)) {
            const out = y.slice(), half = a >> 1;
            MF.math.slidingOrder(y, half, (window, i) => {
              if (window.length !== a) return;
              const med = MF.math.sortedMedian(window);
              if (Math.abs(y[i] - med) > 3 * 1.4826 * MF.math.sortedMad(window, med)) out[i] = med;
            });
            return out;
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
          // Scalar and reference operations need no column sort or median.
          let den, offset = 0;
          if (op === 'area') den = integral(x, y, true);
          else if (op === 'z') {
            const s = stats(y);
            den = s.sd;
            offset = s.mean;
          } else if (op === 'max' || op === 'abs' || op === 'range') {
            let min = Infinity, max = -Infinity;
            for (const v of y) if (finite(v)) {
              if (v < min) min = v;
              if (v > max) max = v;
            }
            if (op === 'range') offset = min;
            den = op === 'range' ? max - min : op === 'max' ? max : Math.max(Math.abs(min), Math.abs(max));
          }
          return y.map((v, i) => {
            const t = op.startsWith('ref') ? ref[i] : a;
            if (['add', 'refAdd'].includes(op)) return v + t;
            if (['sub', 'refSub'].includes(op)) return v - t;
            if (['mul', 'refMul'].includes(op)) return v * t;
            if (['div', 'refDiv'].includes(op)) return t ? v / t : NaN;
            return den && finite(den) ? (v - offset) / den : NaN;
          });
        };
        for (let j = 0; j < previous.length; j++) {
          Y.push(applyColumn(previous[j], j));
          if (algorithms[op] || ['smooth', 'baseline', 'hampel'].includes(op)) {
            const q = inspectFilter(x, previous[j], Y[j], si + 1, j, op, unit, sigma);
            checks.push(q);
            diagnostics.push(q);
            if (q.note) issues.push([...(m.transpose ? [cols[j] + 1, ''] : ['', cols[j] + 1]), '第 ' + q.step + ' 步 · ' + ops[op] + ' · ' + q.note]);
          }
          yield;
        }
        if (stepBase.length === Y.length) {
          if (!baseline) baseline = stepBase;
          else baseline = baseline.map((prev, j) => prev.map((v, i) => v + stepBase[j][i]));
        } else if (baseline) {
          if (op === 'mul') baseline = baseline.map((bRow) => bRow.map((v) => v * a));
          else if (op === 'div') baseline = a ? baseline.map((bRow) => bRow.map((v) => v / a)) : null;
          else if (['add', 'sub', 'refAdd', 'refSub', 'refMul', 'refDiv', 'max', 'abs', 'range', 'z', 'area', 'd1', 'd2', 'sum'].includes(op))
            baseline = null;
        }
        const xu = m.xUnit || 'X',
          yu = unit || 'Y';
        if (['max', 'abs', 'range', 'z', 'refDiv'].includes(op)) unit = '1';
        if (op === 'refMul') unit = '(' + yu + ')²';
        if (op === 'area') unit = '1/(' + xu + ')';
        if (op === 'd1' || op === 'd2') unit = '(' + yu + ')/(' + xu + ')' + (op === 'd2' ? '²' : '');
        if (op === 'sum') unit = '(' + yu + ')·(' + xu + ')';
        const sparseOp = op === 'hampel' || op.startsWith('out_') || op === 'linear' || op === 'pchip';
        Y.forEach((y, j) =>
          y.forEach((v, i) => {
            if (!finite(v)) v = y[i] = NaN;
            if (!Object.is(v, previous[j][i])) {
              affected++;
              if (trackAll || sparseOp) {
                changes.push([log.length + 1, op, oldIds[i], cols[j] + 1, x[i], previous[j][i], v]);
              }
              if (!finite(v)) issues.push([oldIds[i], cols[j] + 1, op + ' 结果未定义']);
            }
          }),
        );
      }
      log.push([op, JSON.stringify({ a, b, passes: step.passes, fill: step.fill, enabled: step.enabled }), from, x.length, affected, step.time, true, countKind, inputUnit, unit]);
      if (cache && retained + x.length * Y.length <= 8000000 && entries.length === si) {
        const countBefore = entries.reduce((n, e) => n + e.changes.length, 0);
        entries.push({ key: prefix, x, Y, ids, baseline, unit, issues: issues.slice(), changes: changes.slice(countBefore), checks, log: log.at(-1) });
        retained += x.length * Y.length;
      }
      yield;
    }
    const summaries = [];
    for (const y of Y) {
      summaries.push(stats(y));
      yield;
    }
    if (cache) Object.assign(cache, { base, mapKey, trackAll, entries });
    return { x, Y, ids, original, issues, changes, diagnostics, log, unit, stats: summaries, skipped, baseline };
  }
  function process(raw, m, steps = [], opts = {}) {
    const iterator = processStages(raw, m, steps, opts);
    let tick;
    do { tick = iterator.next(); } while (!tick.done);
    return tick.value;
  }
  // Keep small edits synchronous. Longer edits yield between columns so status and input can paint.
  function processCooperative(raw, m, steps, opts = {}) {
    const iterator = processStages(raw, m, steps, opts);
    let slice = performance.now();
    function advance() {
      while (true) {
        if (opts.cancelled?.()) { iterator.return(); throw Error('计算已取消'); }
        const tick = iterator.next();
        if (tick.done) return tick.value;
        if (performance.now() - slice >= 12) {
          opts.onYield?.();
          return new Promise(resolve => setTimeout(resolve, 0)).then(() => { slice = performance.now(); return advance(); });
        }
      }
    }
    return advance();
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
    return { x, Y: sets.flatMap(r => r.Y.map(linearPlan(r.x, x))) };
  }
  MF.data = { algorithms, align, parseBase, process, processCooperative, stats, ops, orient, grid, interp, integral, check, num };
})(globalThis.PolarisData);
