(() => {
  'use strict';

  const MF = (globalThis.PolarisData = globalThis.PolarisData || {});

  const STENCILS = { 1: [-1, 1], 2: [1, -2, 1], 3: [-1, 3, -3, 1] };

  function buildPenaltyBand(n, lambda, d) {
    const c = STENCILS[d];
    const stride = d + 1;
    const P = new Float64Array(n * stride);
    for (let r = 0; r < n - d; r++) {
      for (let p = 0; p <= d; p++) {
        const base = (r + p) * stride;
        const lcp = lambda * c[p];
        for (let q = p; q <= d; q++) P[base + (q - p)] += lcp * c[q];
      }
    }
    return P;
  }

  function factorBandedCholesky(P, w, U, n, bw) {
    const stride = bw + 1;
    for (let i = 0; i < n; i++) {
      const iBase = i * stride;
      let sum = P[iBase] + (w ? w[i] : 1);
      const kMax = i < bw ? i : bw;
      for (let k = 1; k <= kMax; k++) {
        const uk = U[(i - k) * stride + k];
        sum -= uk * uk;
      }
      if (!(sum > 0) || !Number.isFinite(sum)) throw new Error('基线或平滑求解不稳定，请降低刚度或缩短迭代');
      const diag = Math.sqrt(sum);
      U[iBase] = diag;
      const invDiag = 1 / diag;
      const jMax = n - 1 - i < bw ? n - 1 - i : bw;
      for (let j = 1; j <= jMax; j++) {
        let s = P[iBase + j];
        const kjMax = bw - j < i ? bw - j : i;
        for (let k = 1; k <= kjMax; k++) {
          const base = (i - k) * stride;
          s -= U[base + k] * U[base + k + j];
        }
        U[iBase + j] = s * invDiag;
      }
    }
  }

  function solveBandedCholesky(U, y, w, t, z, n, bw) {
    const stride = bw + 1;
    for (let i = 0; i < n; i++) {
      let s = w ? w[i] * y[i] : y[i];
      const kMax = i < bw ? i : bw;
      for (let k = 1; k <= kMax; k++) s -= U[(i - k) * stride + k] * t[i - k];
      t[i] = s / U[i * stride];
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = t[i];
      const iBase = i * stride;
      const jMax = n - 1 - i < bw ? n - 1 - i : bw;
      for (let j = 1; j <= jMax; j++) s -= U[iBase + j] * z[i + j];
      z[i] = s / U[iBase];
    }
    return z;
  }

  function createPenalizedSolver(n, lambda, diffOrder) {
    const bw = Math.max(1, Math.min(3, Math.round(diffOrder || 2)));
    const P = buildPenaltyBand(n, lambda, bw);
    const U = new Float64Array(n * (bw + 1));
    const t = new Float64Array(n);
    return {
      solve(y, w, out) {
        factorBandedCholesky(P, w, U, n, bw);
        return solveBandedCholesky(U, y, w, t, out || new Float64Array(n), n, bw);
      }
    };
  }

  let whittakerCache = { key: '', U: null, t: null, bw: 2, n: 0 };

  function whittakerUnitSolve(y, lambda, diffOrder) {
    const n = y.length;
    const bw = Math.max(1, Math.min(3, Math.round(diffOrder || 2)));
    const key = `${n}|${lambda}|${bw}`;
    if (whittakerCache.key !== key) {
      const P = buildPenaltyBand(n, lambda, bw);
      const U = new Float64Array(n * (bw + 1));
      factorBandedCholesky(P, null, U, n, bw);
      whittakerCache = { key, U, t: new Float64Array(n), bw, n };
    }
    return solveBandedCholesky(whittakerCache.U, y, null, whittakerCache.t, new Float64Array(n), n, bw);
  }

  function weightedPenalizedSolve(y, w, lambda, diffOrder) {
    return createPenalizedSolver(y.length, lambda, diffOrder).solve(y, w);
  }

  function baselineAsLS(y, lambda, p, maxIter) {
    const n = y.length;
    const w = new Float64Array(n).fill(1);
    const z = new Float64Array(n);
    const solver = createPenalizedSolver(n, lambda, 2);
    for (let it = 0; it < (maxIter || 12); it++) {
      solver.solve(y, w, z);
      let changed = 0;
      for (let i = 0; i < n; i++) {
        const nw = y[i] > z[i] ? p : 1 - p;
        if (nw !== w[i]) changed++;
        w[i] = nw;
      }
      if (!changed) break;
    }
    return z;
  }

  function baselineAirPLS(y, lambda, maxIter) {
    const n = y.length;
    const w = new Float64Array(n).fill(1);
    let absSum = 0;
    for (let i = 0; i < n; i++) absSum += Math.abs(y[i]);
    const z = new Float64Array(n);
    const solver = createPenalizedSolver(n, lambda, 2);
    for (let t = 1; t <= (maxIter || 15); t++) {
      solver.solve(y, w, z);
      let negSum = 0;
      for (let i = 0; i < n; i++) {
        const d = y[i] - z[i];
        if (d < 0) negSum += -d;
      }
      if (negSum < 1e-3 * absSum || negSum === 0) break;
      for (let i = 0; i < n; i++) {
        const d = y[i] - z[i];
        w[i] = d >= 0 ? 0 : Math.exp(Math.min(50, (t * -d) / negSum));
      }
      w[0] = Math.exp(Math.min(50, (t * Math.abs(y[0] - z[0])) / Math.max(negSum, 1e-12)));
      w[n - 1] = Math.exp(Math.min(50, (t * Math.abs(y[n - 1] - z[n - 1])) / Math.max(negSum, 1e-12)));
    }
    return z;
  }

  function baselineArPLS(y, lambda, maxIter) {
    const n = y.length;
    let w = new Float64Array(n).fill(1);
    let nw = new Float64Array(n);
    const z = new Float64Array(n);
    const solver = createPenalizedSolver(n, lambda, 2);
    for (let it = 0; it < (maxIter || 20); it++) {
      solver.solve(y, w, z);
      let s = 0, s2 = 0, cnt = 0;
      for (let i = 0; i < n; i++) {
        const d = y[i] - z[i];
        if (d < 0) { s += d; s2 += d * d; cnt++; }
      }
      if (cnt < 2) break;
      const m = s / cnt;
      const sd = Math.sqrt(Math.max(1e-24, s2 / cnt - m * m));
      let num = 0, den = 0;
      for (let i = 0; i < n; i++) {
        const d = y[i] - z[i];
        nw[i] = 1 / (1 + Math.exp(Math.min(50, (2 * (d - (2 * sd - m))) / sd)));
        const diff = w[i] - nw[i];
        num += diff * diff;
        den += w[i] * w[i];
      }
      const tmp = w; w = nw; nw = tmp;
      if (Math.sqrt(num / Math.max(den, 1e-24)) < 1e-3) break;
    }
    return z;
  }

  function polyFitEval(x, y, order, weights) {
    const n = y.length;
    const x0 = x[0], x1 = x[n - 1];
    const span = (x1 - x0) || 1;
    const u = new Float64Array(n);
    for (let i = 0; i < n; i++) u[i] = (2 * (x[i] - x0)) / span - 1;
    const p = order + 1;
    const A = Array.from({ length: p }, () => new Array(p).fill(0));
    const b = new Array(p).fill(0);
    const pw = new Float64Array(2 * order + 1);
    for (let i = 0; i < n; i++) {
      const wi = weights ? weights[i] : 1;
      if (!wi) continue;
      pw[0] = 1;
      for (let k = 1; k <= 2 * order; k++) pw[k] = pw[k - 1] * u[i];
      for (let r = 0; r < p; r++) {
        b[r] += wi * pw[r] * y[i];
        for (let cc = 0; cc < p; cc++) A[r][cc] += wi * pw[r + cc];
      }
    }
    const coef = MF.math.solveLinearSystem(A, b);
    if (!coef) throw new Error('多项式基线拟合不稳定，请降低阶数或检查横坐标分布');
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let v = 0, pk = 1;
      for (let k = 0; k < p; k++) { v += coef[k] * pk; pk *= u[i]; }
      out[i] = v;
    }
    return out;
  }

  function baselineIModPoly(x, y, order, maxIter) {
    const n = y.length;
    const yw = Float64Array.from(y);
    let z = polyFitEval(x, yw, order);
    let prevDev = Infinity;
    for (let it = 0; it < (maxIter || 100); it++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += (yw[i] - z[i]) ** 2;
      const dev = Math.sqrt(s / n);
      for (let i = 0; i < n; i++) if (yw[i] > z[i] + dev) yw[i] = z[i] + dev;
      z = polyFitEval(x, yw, order);
      if (Math.abs(prevDev - dev) / Math.max(dev, 1e-12) < 1e-3) break;
      prevDev = dev;
    }
    return z;
  }

  function baselineSNIP(y, halfWidth, useLLS) {
    const n = y.length;
    const M = Math.max(1, Math.min(Math.floor((n - 1) / 2), Math.round(halfWidth)));
    let offset = 0;
    for (let i = 0; i < n; i++) if (y[i] < offset) offset = y[i];
    const fwd = v => (useLLS ? Math.log(Math.log(Math.sqrt(v - offset + 1) + 1) + 1) : v);
    const inv = v => (useLLS ? (Math.exp(Math.exp(v) - 1) - 1) ** 2 - 1 + offset : v);
    const v = new Float64Array(n);
    for (let i = 0; i < n; i++) v[i] = fwd(y[i]);
    const tmp = new Float64Array(n);
    for (let k = 1; k <= M; k++) {
      for (let i = 0; i < n; i++) {
        if (i < k || i >= n - k) { tmp[i] = v[i]; continue; }
        const a = 0.5 * (v[i - k] + v[i + k]);
        tmp[i] = v[i] < a ? v[i] : a;
      }
      v.set(tmp);
    }
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = inv(v[i]);
    return out;
  }

  function slidingExtreme(src, r, isMin) {
    const n = src.length, out = new Float64Array(n), dq = new Int32Array(n);
    let head = 0, tail = 0, next = 0;
    for (let i = 0; i < n; i++) {
      const hiIdx = Math.min(n - 1, i + r);
      while (next <= hiIdx) {
        while (tail > head && (isMin ? src[dq[tail - 1]] >= src[next] : src[dq[tail - 1]] <= src[next])) tail--;
        dq[tail++] = next++;
      }
      while (dq[head] < i - r) head++;
      out[i] = src[dq[head]];
    }
    return out;
  }
  function baselineRollingBall(y, radius) {
    const n = y.length;
    const r = Math.max(1, Math.round(radius));
    const minF = slidingExtreme(y, r, true);
    const maxF = slidingExtreme(minF, r, false);
    const pre = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + maxF[i];
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const lo = Math.max(0, i - r), hi = Math.min(n - 1, i + r);
      out[i] = Math.min(y[i], (pre[hi + 1] - pre[lo]) / (hi - lo + 1));
    }
    return out;
  }
  function baselineRollingBallRef(y, radius) {
    const n = y.length;
    const r = Math.max(1, Math.round(radius));
    const minF = new Float64Array(n);
    const maxF = new Float64Array(n);
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let m = Infinity;
      for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) if (y[k] < m) m = y[k];
      minF[i] = m;
    }
    for (let i = 0; i < n; i++) {
      let m = -Infinity;
      for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) if (minF[k] > m) m = minF[k];
      maxF[i] = m;
    }
    for (let i = 0; i < n; i++) {
      let s = 0, c = 0;
      for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) { s += maxF[k]; c++; }
      out[i] = Math.min(y[i], s / c);
    }
    return out;
  }

  function baselineLinearEnds(x, y, k) {
    const n = y.length;
    const kk = Math.max(1, Math.min(Math.floor(n / 3), Math.round(k)));
    let xa = 0, ya = 0, xb = 0, yb = 0;
    for (let i = 0; i < kk; i++) {
      xa += x[i]; ya += y[i];
      xb += x[n - 1 - i]; yb += y[n - 1 - i];
    }
    xa /= kk; ya /= kk; xb /= kk; yb /= kk;
    const slope = (yb - ya) / ((xb - xa) || 1);
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = ya + slope * (x[i] - xa);
    return out;
  }

  function baselineRubberband(x, y, segments) {
    const n = y.length;
    // Always construct the lower hull in ascending physical coordinates,
    // including the subdivision boundaries for non-divisible segment counts.
    if (x[0] > x[n-1]) return baselineRubberband(x.slice().reverse(), y.slice().reverse(), segments).reverse();
    const out = new Float64Array(n);
    const segs = Math.max(1, Math.min(12, Math.round(segments || 1)));
    const lowerHull = (lo, hi) => {
      const hull = [];
      const cross = (o, a, b) => (x[a] - x[o]) * (y[b] - y[o]) - (y[a] - y[o]) * (x[b] - x[o]);
      for (let i = lo; i <= hi; i++) {
        while (hull.length >= 2 && cross(hull[hull.length - 2], hull[hull.length - 1], i) <= 0) {
          hull.pop();
        }
        hull.push(i);
      }
      return hull;
    };
    const hullSegment = (lo, hi) => {
      const hull = lowerHull(lo, hi);
      for (let k = 0; k < hull.length - 1; k++) {
        const a = hull[k], b = hull[k + 1];
        const dx = x[b] - x[a] || 1;
        for (let i = a; i <= b; i++) {
          out[i] = y[a] + ((y[b] - y[a]) * (x[i] - x[a])) / dx;
        }
      }
      out[hull[hull.length - 1]] = y[hull[hull.length - 1]];
    };
    if (segs === 1 || n < segs * 4) {
      hullSegment(0, n - 1);
      return out;
    }
    // Forcing an arbitrary sample onto the baseline erases a peak at a seam.
    // Only join at a nearby lower-hull vertex, otherwise merge the segments.
    const stride = (n - 1) / segs;
    let start = 0;
    for (let s = 1; s < segs; s++) {
      const target = s * stride;
      const candidates = lowerHull(Math.round((s-1)*stride), Math.round((s+1)*stride));
      let anchor = -1, distance = stride / 2;
      for (const i of candidates) {
        if (i > start && Math.abs(i - target) < distance) {
          anchor = i;
          distance = Math.abs(i - target);
        }
      }
      if (anchor < 0) continue;
      hullSegment(start, anchor);
      start = anchor;
    }
    hullSegment(start, n-1);
    return out;
  }

  function baselineModPoly(x, y, order, maxIter) {
    const n = y.length;
    const cur = Float64Array.from(y);
    let fit = polyFitEval(x, cur, order);
    const iters = Math.max(3, Math.min(200, Math.round(maxIter || 50)));
    for (let it = 0; it < iters; it++) {
      let changed = 0;
      for (let i = 0; i < n; i++) {
        if (cur[i] > fit[i]) { cur[i] = fit[i]; changed++; }
      }
      const next = polyFitEval(x, cur, order);
      let diff = 0, norm = 0;
      for (let i = 0; i < n; i++) {
        diff += (next[i] - fit[i]) ** 2;
        norm += fit[i] * fit[i];
      }
      fit = next;
      if (!changed || Math.sqrt(diff / Math.max(1e-18, norm)) < 1e-4) break;
    }
    return fit;
  }

  const CURVE_MODES = new Set([
    'asls', 'airpls', 'arpls', 'rubberband', 'imodpoly', 'modpoly', 'poly',
    'snip', 'rollingball', 'linear', 'colPct', 'colMin', 'const'
  ]);

  const BASELINE_META = {
    off:         { p1: null, p2: null, hint: '不扣除背底，直接保留原始强度基线。' },
    const:       { p1: { lbl: '常数背底值', def: 0, min: -1e9, max: 1e9, step: 'any' }, p2: null, hint: '对所有列统一减去固定常数背底，可点击「估计」按全矩阵 1% 分位数自动填充。' },
    globalPct:   { p1: { lbl: '全局分位数 p (%)', def: 5, min: 0, max: 50, step: 1 }, p2: null, hint: '所有列共用同一个低分位数作为背底，适合平坦暗计数背底。' },
    colPct:      { p1: { lbl: '逐列分位数 p (%)', def: 5, min: 0, max: 50, step: 1 }, p2: null, hint: '每列各自计算低分位数并扣除，适合各列整体漂移不同的扫描矩阵。' },
    colMin:      { p1: { lbl: '低点均值点数', def: 1, min: 1, max: 50, step: 1, int: true }, p2: null, hint: '取每列最低的 k 个点均值作为平底扣除，避免单个负向噪点拉偏零点。' },
    rubberband:  { p1: { lbl: '凸包分段数 (1=全局)', def: 1, min: 1, max: 12, step: 1, int: true }, p2: null, hint: '橡皮筋下凸包基线沿谷底连线。分段处优先选附近下凸包顶点，找不到则合并相邻段，请核对基线叠图。' },
    modpoly:     { p1: { lbl: '多项式阶数 (1~8)', def: 3, min: 1, max: 8, step: 1, int: true }, p2: { lbl: '最大迭代次数', def: 50, min: 5, max: 200, step: 5, int: true }, hint: 'ModPoly (Lieber 2003)：经典迭代裁剪多项式拟合，适合中高信噪比拉曼荧光背底。' },
    asls:        { p1: { lbl: '平滑刚度 λ (1e2~1e8)', def: 1e5, min: 10, max: 1e9, step: 'any' }, p2: { lbl: '非对称权重 p (0.001~0.2)', def: 0.01, min: 0.0005, max: 0.3, step: 0.005 }, hint: 'AsLS (Eilers 2005)：拉曼荧光背底扣除经典算法。λ 越大基线越平直，p 越小基线越贴近谷底。' },
    airpls:      { p1: { lbl: '平滑刚度 λ (1e2~1e8)', def: 1e5, min: 10, max: 1e9, step: 'any' }, p2: { lbl: '最大迭代轮数', def: 15, min: 3, max: 40, step: 1, int: true }, hint: 'airPLS (Zhang 2010)：自适应权重迭代，无需调节 p，适合复杂起伏的荧光背底。' },
    arpls:       { p1: { lbl: '平滑刚度 λ (1e2~1e8)', def: 1e5, min: 10, max: 1e9, step: 'any' }, p2: { lbl: '最大迭代轮数', def: 20, min: 3, max: 40, step: 1, int: true }, hint: 'arPLS (Baek 2015)：按负残差分布自动调整权重，在低信噪比强噪声光谱上更不易过扣。' },
    imodpoly:    { p1: { lbl: '多项式阶数 (1~8)', def: 3, min: 1, max: 8, step: 1, int: true }, p2: { lbl: '最大迭代次数', def: 60, min: 5, max: 200, step: 5, int: true }, hint: 'IModPoly (Zhao 2007)：迭代裁剪峰位并拟合多项式，抗噪声强、计算快，适合宽带荧光背景。' },
    poly:        { p1: { lbl: '多项式阶数 (0~8)', def: 2, min: 0, max: 8, step: 1, int: true }, p2: null, hint: '普通多项式最小二乘拟合，适合无强峰或仅需扣除线性/二次斜坡的场景。' },
    snip:        { p1: { lbl: '半窗宽度 (点数)', def: 24, min: 3, max: 200, step: 2, int: true }, p2: { lbl: 'LLS 变换 (1开/0关)', def: 1, min: 0, max: 1, step: 1, int: true }, hint: 'SNIP 统计非线性迭代剥峰：按峰宽设置半窗。LLS 对强度量级敏感，比较不同单位的数据时建议关闭。' },
    rollingball: { p1: { lbl: '滚球半径 (点数)', def: 20, min: 2, max: 200, step: 2, int: true }, p2: null, hint: '形态学滚球法：半径应略大于目标特征峰半高宽，直观可靠且不产生多项式边缘翘尾。' },
    linear:      { p1: { lbl: '两端平均点数 k', def: 8, min: 1, max: 100, step: 1, int: true }, p2: null, hint: '两端点线性基线：取光谱首尾各 k 点均值连线扣除线性斜坡，适合窄区间单峰光谱。' }
  };

  function isCurveMode(mode) {
    return CURVE_MODES.has(mode);
  }

  function estimateBaselineCurve(y, x, mode, p1, p2) {
    if (!y || y.length < 3) return null;
    if (['airpls','arpls','asls','imodpoly','modpoly','poly'].includes(mode)) {
      // A constant belongs to every fitted model. Condition the solve and
      // convergence checks independently of detector bias and intensity units.
      const bias = MF.math.medianOf(y);
      const centered = Float64Array.from(y, v => v - bias);
      let scale = 0;
      for (const d of centered) scale = Math.max(scale, Math.abs(d));
      if (!scale) return Float64Array.from(y);
      if (!Number.isFinite(scale)) throw new Error('强度范围过大，请先缩放');
      for (let i = 0; i < centered.length; i++) centered[i] /= scale;
      const lambda = Math.max(1, p1 || 1e5);
      const order = Math.max(1, Math.min(8, Math.round(p1 || 3)));
      let fit;
      switch (mode) {
        case 'asls': fit = baselineAsLS(centered, lambda, Math.max(1e-4, Math.min(0.45, p2 || 0.01)), 12); break;
        case 'airpls': fit = baselineAirPLS(centered, lambda, Math.round(p2) || 15); break;
        case 'arpls': fit = baselineArPLS(centered, lambda, Math.round(p2) || 20); break;
        case 'imodpoly': fit = baselineIModPoly(x, centered, order, Math.round(p2) || 60); break;
        case 'modpoly': fit = baselineModPoly(x, centered, order, Math.round(p2) || 50); break;
        case 'poly': fit = polyFitEval(x, centered, Math.max(0, Math.min(8, Math.round(p1 ?? 2)))); break;
      }
      for (let i = 0; i < fit.length; i++) fit[i] = bias + fit[i] * scale;
      return fit;
    }
    switch (mode) {
      case 'rubberband':  return baselineRubberband(x, y, p1 || 1);
      case 'snip':        return baselineSNIP(y, p1 || 24, Math.round(p2 ?? 1) !== 0);
      case 'rollingball': return baselineRollingBall(y, p1 || 20);
      case 'linear':      return baselineLinearEnds(x, y, p1 || 8);
      case 'const': {
        const c = Number(p1) || 0;
        return new Float64Array(y.length).fill(c);
      }
      case 'colPct': {
        const val = MF.math.percentileOf(y, Math.max(0, Math.min(50, Number(p1 ?? 5))));
        return new Float64Array(y.length).fill(val);
      }
      case 'colMin': {
        const k = Math.max(1, Math.min(y.length, Math.round(p1 || 1)));
        const sorted = Float64Array.from(y).sort();
        let s = 0;
        for (let i = 0; i < k; i++) s += sorted[i];
        return new Float64Array(y.length).fill(s / k);
      }
      default:            return null;
    }
  }

  function computeScalarBackgrounds(parsed, nSeries, mode, val) {
    const out = new Float64Array(nSeries);
    const all = [];
    const cols = Array.from({ length: nSeries }, () => []);
    for (const p of parsed) {
      for (let j = 0; j < nSeries; j++) {
        const v = p.ys[j];
        if (Number.isFinite(v)) { all.push(v); cols[j].push(v); }
      }
    }
    const globalP1 = all.length ? MF.math.percentileOf(all, 1) : 0;
    if (mode === 'const') out.fill(Number(val) || 0);
    else if (mode === 'globalPct') out.fill(all.length ? MF.math.percentileOf(all, Number(val) || 0) : 0);
    else if (mode === 'colPct') {
      for (let j = 0; j < nSeries; j++) out[j] = cols[j].length ? MF.math.percentileOf(cols[j], Number(val) || 0) : 0;
    } else if (mode === 'colMin') {
      for (let j = 0; j < nSeries; j++) out[j] = cols[j].length ? Math.min(...cols[j]) : 0;
    }
    return { offsets: out, globalP1 };
  }

  MF.baseline = {
    BASELINE_META,
    _rollingBallRef: baselineRollingBallRef,
    slidingExtreme,
    isCurveMode,
    estimateBaselineCurve,
    computeScalarBackgrounds,
    weightedPenalizedSolve,
    whittakerUnitSolve,
    createPenalizedSolver
  };
})();
