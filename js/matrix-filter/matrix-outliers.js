(() => {
  'use strict';

  const MF = (globalThis.MatrixFilter = globalThis.MatrixFilter || {});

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

  function solveLinearSystem(A, b) {
    const m = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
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
    return M.map(r => r[m]);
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
    for (let i = 0; i < n; i++) {
      const lo = Math.max(0, i - half);
      const hi = Math.min(n - 1, i + half);
      const len = hi - lo + 1;
      if (method === 'movmean') {
        let sum = 0;
        for (let k = lo; k <= hi; k++) sum += y[k];
        const mu = sum / len;
        let sq = 0;
        for (let k = lo; k <= hi; k++) sq += (y[k] - mu) ** 2;
        const sd = Math.sqrt(sq / Math.max(1, len - 1));
        if (sd > 1e-12 && Math.abs(y[i] - mu) > thresh * sd) mask[i] = 1;
      } else {
        const buf = [];
        for (let k = lo; k <= hi; k++) buf.push(y[k]);
        const med = medianOf(buf);
        const devs = buf.map(v => Math.abs(v - med));
        const sigma = madScale * medianOf(devs);
        if (sigma > 1e-12 && Math.abs(y[i] - med) > thresh * sigma) mask[i] = 1;
      }
    }
    return mask;
  }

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

  MF.math = { medianOf, percentileOf, solveLinearSystem };
  MF.outliers = { detectOutliersColumn, fillMaskedValues, OUTLIER_HINTS };
})();
