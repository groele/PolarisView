(() => {
  'use strict';

  const MF = (globalThis.PolarisData = globalThis.PolarisData || {});

  function medianOf(arr) {
    const a = Float64Array.from(arr).sort();
    const m = a.length >> 1;
    return (a.length & 1) ? a[m] : 0.5 * (a[m - 1] + a[m]);
  }

  function percentileOf(values, p) {
    const a = Float64Array.from(values).sort();
    if (!a.length) return 0;
    const pos = (a.length - 1) * Math.max(0, Math.min(100, p)) / 100;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return a[lo] + (a[hi] - a[lo]) * (pos - lo);
  }

  // One sorted window, updated by binary insertion/removal. Duplicate values are retained.
  function slidingOrder(y, half, visit) {
    const sorted = [];
    const bound = v => {
      let lo = 0, hi = sorted.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < v) lo = mid + 1; else hi = mid; }
      return lo;
    };
    let left = 0, right = 0;
    for (let i = 0; i < y.length; i++) {
      const lo = Math.max(0, i - half), hi = Math.min(y.length, i + half + 1);
      while (left < lo) { const v = y[left++]; sorted.splice(bound(v), 1); }
      while (right < hi) { const v = y[right++]; sorted.splice(bound(v), 0, v); }
      visit(sorted, i);
    }
  }
  const sortedMedian = a => (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2;
  // Distances from the median form two sorted arms. Merge only up to the middle.
  function sortedMad(a, med) {
    let l = (a.length - 1) >> 1, r = l + 1, prev = 0, cur = 0;
    for (let k = 0; k <= (a.length >> 1); k++) {
      prev = cur;
      cur = l >= 0 && (r >= a.length || med - a[l] <= a[r] - med) ? med - a[l--] : a[r++] - med;
    }
    return a.length & 1 ? cur : (prev + cur) / 2;
  }

  function solveLinearSystem(A, b, scratch) {
    const m = b.length;
    const M = scratch || A.map(() => new Float64Array(m + 1));
    for (let i = 0; i < m; i++) { for (let j = 0; j < m; j++) M[i][j] = A[i][j]; M[i][m] = b[i]; }
    for (let col = 0; col < m; col++) {
      let piv = col;
      for (let r = col + 1; r < m; r++) {
        if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      }
      if (Math.abs(M[piv][col]) < 1e-14) return null;
      [M[col], M[piv]] = [M[piv], M[col]];
      const div = M[col][col];
      for (let k = col; k <= m; k++) M[col][k] /= div;
      for (let r = 0; r < m; r++) {
        if (r === col) continue;
        const f = M[r][col];
        for (let k = col; k <= m; k++) M[r][k] -= f * M[col][k];
      }
    }
    return scratch ? M[0][m] : M.map(r => r[m]);
  }

  function detectOutliersColumn(y, method, win, thresh) {
    const n = y.length;
    const mask = new Uint8Array(n);
    if (method === 'none' || n < 5) return mask;
    const half = Math.max(1, (win | 1) >> 1);
    const madScale = 1.482602218505602;

    if (method === 'median') {
      const med = medianOf(y);
      const devs = new Float64Array(n);
      for (let i = 0; i < n; i++) devs[i] = Math.abs(y[i] - med);
      const sigma = Math.max(1e-12, madScale * medianOf(devs));
      for (let i = 0; i < n; i++) if (Math.abs(y[i] - med) > thresh * sigma) mask[i] = 1;
      return mask;
    }
    if (method === 'mean') {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += y[i];
      const mean = sum / n;
      let sq = 0;
      for (let i = 0; i < n; i++) sq += (y[i] - mean) ** 2;
      const sd = Math.max(1e-12, Math.sqrt(sq / Math.max(1, n - 1)));
      for (let i = 0; i < n; i++) if (Math.abs(y[i] - mean) > thresh * sd) mask[i] = 1;
      return mask;
    }
    if (method !== 'movmean') {
      slidingOrder(y, half, (a, i) => {
        const med = sortedMedian(a), sigma = madScale * sortedMad(a, med);
        const delta = y[i] - med;
        if (sigma > 0 ? Math.abs(delta) > thresh * sigma :
          y[i-1] === med && y[i+1] === med && PolarisNumerics.isolatedSpike(y, i, Math.sign(delta))) mask[i] = 1;
      });
      return mask;
    }
    for (let i = 0; i < n; i++) {
      const lo = Math.max(0, i - half);
      const hi = Math.min(n - 1, i + half);
      // Estimate dispersion without the point being tested. With the centre
      // included a 7-point window can never reach the default 3.5 SD threshold.
      let nRef = 0, mu = 0, m2 = 0;
      for (let k = lo; k <= hi; k++) {
        if (k === i) continue;
        const delta = y[k] - mu;
        mu += delta / ++nRef;
        m2 += delta * (y[k] - mu);
      }
      const sd = Math.sqrt(Math.max(0, m2) / (nRef - 1));
      if (nRef >= 2 && Math.abs(y[i] - mu) > thresh * sd * Math.sqrt(1 + 1/nRef) &&
          PolarisNumerics.isolatedSpike(y, i, Math.sign(y[i] - mu))) mask[i] = 1;
    }
    return mask;
  }

  function differenceMask(y, thresh, radius) {
    const n = y.length, mask = new Uint8Array(n);
    const d = new Float64Array(n - 1);
    for (let i = 0; i < n - 1; i++) d[i] = y[i + 1] - y[i];
    const center = medianOf(d);
    const limit = thresh * 1.482602218505602 * medianOf(d.map(v => Math.abs(v - center)));
    // Pair the entry and exit gradients. Do not erase both neighbours of a
    // single bad pixel, or treat the two flanks of a resolved peak as spikes.
    for (let i = 1; i < n - 1; i++) {
      const rise = d[i-1] - center, fall = d[i] - center;
      if (Math.min(Math.abs(rise), Math.abs(fall)) <= limit || Math.sign(rise) === Math.sign(fall)) continue;
      if (!PolarisNumerics.isolatedSpike(y, i, Math.sign(rise))) continue;
      const lo = Math.max(0, i-radius), hi = Math.min(n-1, i+radius);
      const local = y[lo] + (y[hi]-y[lo]) * (i-lo) / (hi-lo);
      if (Math.sign(rise) * (y[i] - local) > limit / Math.SQRT2) mask[i] = 1;
    }
    // Also detect narrow multi-pixel cliff-edge cosmic rays (2..4 pixels) with flat outer flanks.
    const maxSpan = Math.max(2, Math.min(4, radius + 1));
    for (let L = 2; L < n - 3; L++) {
      if (mask[L]) continue;
      const entry = d[L - 1] - center;
      if (Math.abs(entry) <= limit) continue;
      const sign = Math.sign(entry);
      // Require flat outer left flank so resolved peaks with broad shoulders are excluded.
      if (Math.abs(d[L - 2] - center) >= 0.25 * Math.abs(entry)) continue;
      for (let w = 2; w <= maxSpan && L + w - 1 < n - 2; w++) {
        const R = L + w - 1;
        const exit = d[R] - center;
        if (Math.sign(exit) !== -sign || Math.abs(exit) <= limit) continue;
        if (Math.abs(d[R + 1] - center) >= 0.25 * Math.abs(exit)) continue;
        const aL = L - 1, aR = R + 1;
        const edgeJump = Math.min(Math.abs(entry), Math.abs(exit));
        let allElevated = true;
        let maxExcess = 0;
        for (let k = L; k <= R; k++) {
          const base = y[aL] + (y[aR] - y[aL]) * (k - aL) / (aR - aL);
          const exc = sign * (y[k] - base);
          if (!(exc > Math.max(limit * 0.5, 0.35 * edgeJump))) { allElevated = false; break; }
          if (exc > maxExcess) maxExcess = exc;
        }
        if (allElevated && maxExcess > limit) {
          for (let k = L; k <= R; k++) mask[k] = 1;
          L = R;
          break;
        }
      }
    }
    return mask;
  }

  function detectPositiveSpikes(y, win, thresh) {
    const n = y.length;
    const mask = new Uint8Array(n);
    if (n < 5) return mask;
    const half = Math.max(1, (win | 1) >> 1);
    const madScale = 1.482602218505602;
    slidingOrder(y, half, (a, i) => {
      const med = sortedMedian(a);
      const sigma = madScale * sortedMad(a, med);
      if (y[i] - med > thresh * sigma && PolarisNumerics.isolatedSpike(y, i)) mask[i] = 1;
    });
    return mask;
  }

  function detectIqrOutliers(y, win, factor) {
    const n = y.length;
    const mask = new Uint8Array(n);
    if (n < 5) return mask;
    const half = Math.max(2, (win | 1) >> 1);
    const kMul = Math.max(0.5, factor || 2);
    for (let i = 0; i < n; i++) {
      const lo = Math.max(0, i - half), hi = Math.min(n - 1, i + half);
      const buf = [];
      for (let k = lo; k <= hi; k++) buf.push(y[k]);
      const q1 = percentileOf(buf, 25);
      const q3 = percentileOf(buf, 75);
      const iqr = q3 - q1;
      if (iqr > 0 ? y[i] > q3 + kMul * iqr || y[i] < q1 - kMul * iqr :
        y[i-1] === q1 && y[i+1] === q1 && PolarisNumerics.isolatedSpike(y, i, Math.sign(y[i] - q1))) mask[i] = 1;
    }
    return mask;
  }

  function despikeColumn(y, x, mode, p1, p2, passes = 1, fillMethod = 'pchip') {
    if (!y || y.length < 5) return Float64Array.from(y || []);
    const rounds = Math.max(1, Math.min(4, Math.round(passes || 1)));
    const fill = fillMethod === 'linear' ? 'linear' : 'pchip';
    let cur = Float64Array.from(y);
    for (let r = 0; r < rounds; r++) {
      let mask;
      if (mode === 'whitaker') mask = differenceMask(cur, p1 || 6, p2 || 3);
      else if (mode === 'posspike') mask = detectPositiveSpikes(cur, p1 || 7, p2 || 3.5);
      else if (mode === 'iqr') mask = detectIqrOutliers(cur, p1 || 9, p2 || 2.0);
      else if (mode === 'movmean') mask = detectOutliersColumn(cur, 'movmean', p1 || 7, p2 || 3.5);
      else if (mode === 'median') mask = detectOutliersColumn(cur, 'median', 7, p1 || 4.0);
      else mask = detectOutliersColumn(cur, 'movmedian', p1 || 7, p2 || 3.5);
      // Do not extrapolate from a single side at the boundaries.
      for (let i = 0; i < mask.length && mask[i]; i++) mask[i] = 0;
      for (let i = mask.length - 1; i >= 0 && mask[i]; i--) mask[i] = 0;
      if (!mask.includes(1)) break;
      cur = fillMaskedValues(x, cur, mask, fill);
    }
    return cur;
  }

  const OUTLIER_META = {
    whitaker: {
      p1: { lbl: '差分 Z 阈值 (1.5~30)', def: 6, min: 1.5, max: 30, step: 0.5 },
      p2: { lbl: '邻域核对半宽 (点)', def: 3, min: 1, max: 15, int: true },
      hint: '一阶差分修正 Z 值与邻域联合检测。仅修复两侧突变方向相反的孤立点，单像素真峰仍需核对。'
    },
    movmedian: {
      p1: { lbl: '奇数窗口 (点)', def: 7, min: 3, max: 101, int: true, window: true },
      p2: { lbl: 'MAD 阈值倍数', def: 3.5, min: 1, max: 15, step: 0.1 },
      hint: 'Hampel 滑动中位数 MAD + PCHIP 保形插值：通用稳健去尖峰，窗长建议大于尖峰宽度的 2 倍。'
    },
    posspike: {
      p1: { lbl: '奇数窗口 (点)', def: 7, min: 3, max: 101, int: true, window: true },
      p2: { lbl: '正尖峰阈值 (σ)', def: 3.5, min: 1, max: 15, step: 0.1 },
      hint: '单向正尖峰剔除：仅剔除向上突起的 CCD 宇宙射线尖峰，保留向下噪声与真实谷底。'
    },
    iqr: {
      p1: { lbl: '奇数窗口 (点)', def: 9, min: 5, max: 101, int: true, window: true },
      p2: { lbl: 'IQR 围栏倍数 k', def: 2.0, min: 0.5, max: 10, step: 0.1 },
      hint: '滑动四分位距 (Tukey IQR)：非参数分布无关检测，对偏态噪声和局部孤立坏点表现稳定。'
    },
    movmean: {
      p1: { lbl: '奇数窗口 (点)', def: 7, min: 3, max: 101, int: true, window: true },
      p2: { lbl: '标准差阈值倍数', def: 3.5, min: 1, max: 15, step: 0.1 },
      hint: '剔除中心点后计算邻域均值与标准差，加上双侧突变检查，仅修复孤立点。'
    },
    median: {
      p1: { lbl: '全局 MAD 阈值', def: 4.5, min: 1, max: 20, step: 0.1 },
      p2: null,
      hint: '全局中位数 MAD：按整列统一阈值检测极端异常值，适合背底较平坦的数据。'
    }
  };

  function fillMaskedValues(x, y, mask, fillMethod) {
    const n = y.length;
    const out = Float64Array.from(y);
    const gx = [];
    const gy = [];
    for (let i = 0; i < n; i++) {
      if (!mask[i] && Number.isFinite(y[i])) { gx.push(x[i]); gy.push(y[i]); }
    }
    if (gx.length < 2 || gx.length === n) return out;
    if (gx[0] > gx.at(-1)) {
      gx.reverse();
      gy.reverse();
    }
    for (let k = 1; k < gx.length; k++) {
      if (gx[k] <= gx[k - 1]) throw new Error('插值需要严格单调的 X 坐标，请先处理重复点或排序。');
    }
    const m = gx.length;
    let d = null;
    if (fillMethod === 'pchip' && m >= 3) {
      const h = new Float64Array(m - 1);
      const delta = new Float64Array(m - 1);
      for (let k = 0; k < m - 1; k++) {
        h[k] = gx[k + 1] - gx[k];
        delta[k] = (gy[k + 1] - gy[k]) / h[k];
      }
      d = new Float64Array(m);
      for (let k = 1; k < m - 1; k++) {
        if (delta[k - 1] * delta[k] > 0) {
          const w1 = 2 * h[k] + h[k - 1];
          const w2 = h[k] + 2 * h[k - 1];
          d[k] = (w1 + w2) / (w1 / delta[k - 1] + w2 / delta[k]);
        }
      }
      d[0] = delta[0];
      d[m - 1] = delta[m - 2];
    }

    for (let i = 0; i < n; i++) {
      if (!mask[i] && Number.isFinite(y[i])) continue;
      const xi = x[i];
      if (xi <= gx[0]) { out[i] = gy[0]; continue; }
      if (xi >= gx[m - 1]) { out[i] = gy[m - 1]; continue; }
      let p = 0, upper = m - 1;
      while (upper - p > 1) {
        const mid = Math.floor((p + upper) / 2);
        if (gx[mid] <= xi) p = mid;
        else upper = mid;
      }
      const dx = gx[p + 1] - gx[p];
      const t = (xi - gx[p]) / dx;
      if (d) {
        const t2 = t * t;
        const t3 = t2 * t;
        out[i] = (2 * t3 - 3 * t2 + 1) * gy[p] +
          (t3 - 2 * t2 + t) * dx * d[p] +
          (-2 * t3 + 3 * t2) * gy[p + 1] +
          (t3 - t2) * dx * d[p + 1];
      } else {
        out[i] = gy[p] + t * (gy[p + 1] - gy[p]);
      }
    }
    return out;
  }

  const OUTLIER_HINTS = {
    movmedian: 'Hampel 滑动中位数 MAD：对宇宙射线等窄尖峰最稳健，推荐默认使用。窗长应大于尖峰宽度的 2 倍。',
    movmean: '滑动均值标准差：对高斯噪声敏感，尖峰较多时可能漏检，可配合 2~3 轮迭代。',
    median: '全局中位数 MAD：按整列统一阈值，仅适合背底平坦且峰较弱的数据，强峰可能被误剔除。',
    mean: '全局均值 Z-Score：最简单的整列阈值，易受强峰影响，一般不推荐用于拉曼光谱。',
    none: '已关闭异常值剔除，原始尖峰会直接进入后续基线与平滑步骤。'
  };

  MF.math = { medianOf, percentileOf, solveLinearSystem, slidingOrder, sortedMedian, sortedMad };
  MF.outliers = { detectOutliersColumn, fillMaskedValues, despikeColumn, OUTLIER_META, OUTLIER_HINTS };
})();
