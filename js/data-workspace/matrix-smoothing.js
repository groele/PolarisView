(() => {
  'use strict';

  const MF = (globalThis.PolarisData = globalThis.PolarisData || {});

  function whittakerSmooth(y, lambda, diffOrder) {
    const n = y.length;
    const d = Math.max(1, Math.min(3, Math.round(diffOrder || 2)));
    if (n <= d + 1 || lambda <= 0) return Float64Array.from(y);
    return MF.baseline.whittakerUnitSolve(y, lambda, d);
  }

  function bilateralSmooth(y, win, edgeSensitivity) {
    const n = y.length;
    const half = win >> 1;
    const sigmaS = Math.max(0.6, win / 4.2);
    const diffs = new Float64Array(Math.max(1, n - 1));
    for (let i = 0; i < n - 1; i++) diffs[i] = Math.abs(y[i + 1] - y[i]);
    const noiseEst = Math.max(1e-9, MF.math.medianOf(diffs) * 1.482602218505602 / Math.SQRT2);
    const sens = Math.max(1, Math.min(5, edgeSensitivity || 3));
    const sigmaR = Math.max(1e-9, noiseEst * (6.5 - sens * 0.95));
    const inv2S2 = 0.5 / (sigmaS * sigmaS);
    const inv2R2 = 0.5 / (sigmaR * sigmaR);
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const lo = Math.max(0, i - half);
      const hi = Math.min(n - 1, i + half);
      const yi = y[i];
      let ws = 0, vs = 0;
      for (let k = lo; k <= hi; k++) {
        const ds = k - i;
        const dr = y[k] - yi;
        const w = Math.exp(-ds * ds * inv2S2 - dr * dr * inv2R2);
        ws += w;
        vs += w * y[k];
      }
      out[i] = ws > 0 ? vs / ws : yi;
    }
    return out;
  }

  function fftRadix2(re, im, inverse) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    const sign = inverse ? 1 : -1;
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (sign * 2 * Math.PI) / len;
      const wLenRe = Math.cos(ang), wLenIm = Math.sin(ang);
      const half = len >> 1;
      for (let i = 0; i < n; i += len) {
        let wRe = 1, wIm = 0;
        for (let j = 0; j < half; j++) {
          const uRe = re[i + j], uIm = im[i + j];
          const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
          const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
          re[i + j] = uRe + vRe;
          im[i + j] = uIm + vIm;
          re[i + j + half] = uRe - vRe;
          im[i + j + half] = uIm - vIm;
          const nRe = wRe * wLenRe - wIm * wLenIm;
          wIm = wRe * wLenIm + wIm * wLenRe;
          wRe = nRe;
        }
      }
    }
    if (inverse) {
      for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
    }
  }

  function fftLowpassSmooth(y, cutoffParam, rolloffOrder) {
    const n = y.length;
    if (n < 4) return Float64Array.from(y);
    let fc = (cutoffParam > 0 && cutoffParam < 0.5)
      ? cutoffParam
      : (cutoffParam >= 1 ? 1 / Math.max(2, cutoffParam) : 0.15);
    fc = Math.max(0.005, Math.min(0.49, fc));
    const order = Math.max(1, Math.min(5, Math.round(rolloffOrder || 2)));
    let M = 1;
    while (M < n * 2) M <<= 1;
    const re = new Float64Array(M);
    const im = new Float64Array(M);
    for (let i = 0; i < n; i++) re[i] = y[i];
    for (let i = n; i < M; i++) {
      const mirrorIdx = Math.max(0, Math.min(n - 1, n - 1 - (i - n)));
      re[i] = y[mirrorIdx];
    }
    fftRadix2(re, im, false);
    const exp2m = 2 * order;
    for (let k = 0; k < M; k++) {
      const fk = Math.min(k, M - k) / M;
      const gain = 1 / (1 + Math.pow(fk / fc, exp2m));
      re[k] *= gain;
      im[k] *= gain;
    }
    fftRadix2(re, im, true);
    return re.slice(0, n);
  }

  function waveletDenoiseSmooth(y, threshFactor, levels) {
    const n = y.length;
    if (n < 8) return Float64Array.from(y);
    const sq3 = Math.sqrt(3), denom = 4 * Math.SQRT2;
    const h0 = (1 + sq3) / denom, h1 = (3 + sq3) / denom, h2 = (3 - sq3) / denom, h3 = (1 - sq3) / denom;
    const g0 = h3, g1 = -h2, g2 = h1, g3 = -h0;

    let M = 1;
    while (M < n) M <<= 1;
    const buf = new Float64Array(M);
    for (let i = 0; i < n; i++) buf[i] = y[i];
    for (let i = n; i < M; i++) buf[i] = y[Math.max(0, n - 1 - (i - n))];

    const maxLv = Math.max(1, Math.min(5, Math.round(levels || 3), Math.floor(Math.log2(M)) - 2));
    const tmp = new Float64Array(M);
    let len = M;
    for (let lv = 0; lv < maxLv; lv++) {
      const half = len >> 1;
      for (let i = 0; i < half; i++) {
        const i0 = (2 * i) % len;
        const i1 = (2 * i + 1) % len;
        const i2 = (2 * i + 2) % len;
        const i3 = (2 * i + 3) % len;
        tmp[i] = h0 * buf[i0] + h1 * buf[i1] + h2 * buf[i2] + h3 * buf[i3];
        tmp[half + i] = g0 * buf[i0] + g1 * buf[i1] + g2 * buf[i2] + g3 * buf[i3];
      }
      for (let i = 0; i < len; i++) buf[i] = tmp[i];
      len = half;
    }

    const finest = buf.subarray(M >> 1, M);
    const absFinest = new Float64Array(finest.length);
    for (let i = 0; i < finest.length; i++) absFinest[i] = Math.abs(finest[i]);
    const sigma = MF.math.medianOf(absFinest) / 0.67448975;
    const factor = Math.max(0.1, Number.isFinite(threshFactor) ? threshFactor : 1.5);
    const baseT = factor * sigma * Math.sqrt(2 * Math.log(Math.max(2, n)));

    const approxLen = M >> maxLv;
    for (let i = approxLen; i < M; i++) {
      const v = buf[i];
      const av = Math.abs(v);
      buf[i] = av <= baseT ? 0 : (v > 0 ? av - baseT : -(av - baseT));
    }

    len = approxLen;
    for (let lv = 0; lv < maxLv; lv++) {
      const half = len;
      const full = len << 1;
      for (let i = 0; i < full; i++) tmp[i] = 0;
      for (let i = 0; i < half; i++) {
        const a = buf[i], d = buf[half + i];
        const i0 = (2 * i) % full;
        const i1 = (2 * i + 1) % full;
        const i2 = (2 * i + 2) % full;
        const i3 = (2 * i + 3) % full;
        tmp[i0] += h0 * a + g0 * d;
        tmp[i1] += h1 * a + g1 * d;
        tmp[i2] += h2 * a + g2 * d;
        tmp[i3] += h3 * a + g3 * d;
      }
      for (let i = 0; i < full; i++) buf[i] = tmp[i];
      len = full;
    }
    return buf.slice(0, n);
  }

  function zeroPhaseEmaSmooth(y, param, passes) {
    const n = y.length;
    const alpha = (param > 0 && param < 1) ? param : (2 / (Math.max(2, param) + 1));
    const a = Math.max(0.005, Math.min(0.99, alpha));
    const nPass = Math.max(1, Math.min(3, Math.round(passes || 1)));
    let cur = Float64Array.from(y);
    const fwd = new Float64Array(n);
    const bwd = new Float64Array(n);
    for (let p = 0; p < nPass; p++) {
      fwd[0] = cur[0];
      for (let i = 1; i < n; i++) fwd[i] = a * cur[i] + (1 - a) * fwd[i - 1];
      bwd[n - 1] = fwd[n - 1];
      for (let i = n - 2; i >= 0; i--) bwd[i] = a * fwd[i] + (1 - a) * bwd[i + 1];
      cur = Float64Array.from(bwd);
    }
    return cur;
  }

  function localPolySmooth(y, x, win, deg, tricube, robustIters) {
    const n = y.length;
    const half = win >> 1;
    const p = deg + 1;
    const robW = new Float64Array(n).fill(1);
    const out = new Float64Array(n);
    const iters = Math.max(1, robustIters || 1);
    const A = Array.from({ length: p }, () => new Float64Array(p));
    const b = new Float64Array(p), pows = new Float64Array(2 * deg + 1);
    const scratch = Array.from({ length: p }, () => new Float64Array(p + 1));

    for (let it = 0; it < iters; it++) {
      for (let i = 0; i < n; i++) {
        // Shift the full SG window at the ends; truncation can leave fewer
        // samples than polynomial coefficients. LOESS retains its distance weights.
        const lo = tricube ? Math.max(0, i-half) : Math.max(0, Math.min(i-half, n-win));
        const hi = tricube ? Math.min(n-1, i+half) : lo+win-1;
        const maxD = Math.max(Math.abs(x[i]-x[lo]), Math.abs(x[hi]-x[i])) || 1;
        A.forEach(row => row.fill(0));
        b.fill(0);
        for (let k = lo; k <= hi; k++) {
          const u = (x[k] - x[i]) / maxD;
          const wBase = tricube ? Math.pow(Math.max(0, 1 - Math.abs(u) ** 3), 3) : 1;
          const w = wBase * robW[k];
          if (w <= 0) continue;
          pows[0] = 1;
          for (let d = 1; d <= 2 * deg; d++) pows[d] = pows[d - 1] * u;
          for (let r = 0; r < p; r++) {
            b[r] += w * pows[r] * y[k];
            for (let c = 0; c < p; c++) A[r][c] += w * pows[r + c];
          }
        }
        const sol = MF.math.solveLinearSystem(A, b, scratch);
        out[i] = Number.isFinite(sol) ? sol : y[i];
      }
      if (it < iters - 1) {
        const absRes = new Float64Array(n);
        for (let i = 0; i < n; i++) absRes[i] = Math.abs(y[i] - out[i]);
        const s6 = 6 * MF.math.medianOf(absRes);
        if (s6 <= 1e-12) break;
        for (let i = 0; i < n; i++) {
          const u = absRes[i] / s6;
          robW[i] = u < 1 ? (1 - u * u) ** 2 : 0;
        }
      }
    }
    return out;
  }

  const sgKernelCache = new Map();
  function sgKernel(win, deg) {
    const key = win + '|' + deg;
    if (sgKernelCache.has(key)) return sgKernelCache.get(key);
    const half = win >> 1, p = deg + 1;
    const A = Array.from({ length: p }, () => new Array(p).fill(0));
    for (let k = -half; k <= half; k++) {
      const u = k / half;
      for (let r = 0; r < p; r++) for (let c = 0; c < p; c++) A[r][c] += Math.pow(u, r + c);
    }
    const e0 = new Array(p).fill(0); e0[0] = 1;
    const z = MF.math.solveLinearSystem(A, e0);
    let kernel = null;
    if (z) {
      kernel = new Float64Array(win);
      for (let k = -half; k <= half; k++) {
        const u = k / half;
        let s = 0;
        for (let r = 0; r < p; r++) s += z[r] * Math.pow(u, r);
        kernel[k + half] = s;
      }
    }
    sgKernelCache.set(key, kernel);
    return kernel;
  }
  function isUniformGrid(x) {
    const n = x.length;
    if (n < 3) return false;
    const h = x[1] - x[0];
    if (Math.abs(h) < 1e-12) return false;
    for (let i = 2; i < n; i++) if (Math.abs(x[i] - x[i - 1] - h) > Math.abs(h) * 1e-9) return false;
    return true;
  }
  function sgolayFast(y, x, win, deg) {
    const n = y.length, half = win >> 1;
    const kernel = isUniformGrid(x) ? sgKernel(win, deg) : null;
    if (!kernel || n < win + 2) return localPolySmooth(y, x, win, deg, false, 1);
    const out = new Float64Array(n);
    for (let i = half; i < n - half; i++) {
      let s = 0;
      for (let k = 0; k < win; k++) s += kernel[k] * y[i - half + k];
      out[i] = s;
    }
    const edge = localPolySmoothRange(y, x, win, deg, [[0, half], [n - half, n]]);
    for (const [i, v] of edge) out[i] = v;
    return out;
  }
  function localPolySmoothRange(y, x, win, deg, ranges) {
    const n = y.length, half = win >> 1, p = deg + 1;
    const res = [];
    for (const [a, b] of ranges) {
      for (let i = Math.max(0, a); i < Math.min(n, b); i++) {
        const lo = Math.max(0, Math.min(i-half, n-win)), hi = lo+win-1;
        const maxD = Math.max(Math.abs(x[i]-x[lo]), Math.abs(x[hi]-x[i])) || 1;
        const A = Array.from({ length: p }, () => new Array(p).fill(0));
        const bb = new Array(p).fill(0);
        for (let k = lo; k <= hi; k++) {
          const u = (x[k] - x[i]) / maxD;
          let pw = 1;
          const pows = [1];
          for (let d = 1; d <= 2 * deg; d++) { pw *= u; pows.push(pw); }
          for (let r = 0; r < p; r++) {
            bb[r] += pows[r] * y[k];
            for (let c = 0; c < p; c++) A[r][c] += pows[r + c];
          }
        }
        const sol = MF.math.solveLinearSystem(A, bb);
        res.push([i, sol && Number.isFinite(sol[0]) ? sol[0] : y[i]]);
      }
    }
    return res;
  }

  // Compare two local quadratic fits. Where the wider fit suppresses resolved
  // structure, taper back to the short fit across its neighbouring samples.
  function adaptiveSG(y, x, win, threshold, sigma = PolarisNumerics.noiseSigma(x, y)) {
    if (sigma === null) throw new Error('自适应平滑至少需要 9 个有效点');
    if (sigma === 0) return Float64Array.from(y);
    const fine = sgolayFast(y, x, 5, 2), broad = sgolayFast(y, x, win, 2);
    const weights = new Float64Array(y.length);
    for (let i = 0; i < y.length; i++) {
      const delta = Math.abs(fine[i] - broad[i]) / sigma;
      const t = Math.max(0, Math.min(1, delta / threshold - 0.5));
      weights[i] = t*t*(3-2*t);
    }
    // Protect the entire support of the wide kernel around a detected peak.
    // Switching back on the shoulders alone biases the integrated area.
    const blend = MF.baseline.slidingExtreme(weights, win >> 1, false);
    for (let i = 0; i < y.length; i++) broad[i] += blend[i] * (fine[i] - broad[i]);
    return broad;
  }

  function smoothColumn(y, x, type, param, extraParam, noiseScale) {
    const n = y.length;
    if (type === 'none' || n < 3) return Float64Array.from(y);
    if (type === 'whittaker') {
      const lam = Math.max(0.01, param);
      return whittakerSmooth(y, lam, extraParam);
    }
    if (type === 'fft') return fftLowpassSmooth(y, param, extraParam);
    if (type === 'wavelet') return waveletDenoiseSmooth(y, param, extraParam);
    if (type === 'ema') return zeroPhaseEmaSmooth(y, param, extraParam);

    let win = (param > 0 && param < 1) ? Math.max(3, Math.round(param * n)) : Math.max(3, Math.round(param));
    win = Math.min(win, n);
    if ((win & 1) === 0) win = Math.min(n, win + 1);
    if ((win & 1) === 0) win = Math.max(3, win - 1);
    const half = win >> 1;
    const out = new Float64Array(n);

    if (type === 'adaptive') return adaptiveSG(y, x, win, extraParam || 3, noiseScale);
    if (type === 'movmean') {
      for (let i = 0; i < n; i++) {
        const lo = Math.max(0, i - half), hi = Math.min(n - 1, i + half);
        let s = 0;
        for (let k = lo; k <= hi; k++) s += y[k];
        out[i] = s / (hi - lo + 1);
      }
      return out;
    }
    if (type === 'movmedian') {
      MF.math.slidingOrder(y, half, (a, i) => { out[i] = MF.math.sortedMedian(a); });
      return out;
    }
    if (type === 'gaussian') {
      const steep = Math.max(1, Math.min(10, extraParam || 5));
      const sigma = Math.max(0.5, win / steep);
      for (let i = 0; i < n; i++) {
        const lo = Math.max(0, i - half), hi = Math.min(n - 1, i + half);
        let ws = 0, vs = 0;
        for (let k = lo; k <= hi; k++) {
          const w = Math.exp(-0.5 * ((k - i) / sigma) ** 2);
          ws += w; vs += w * y[k];
        }
        out[i] = vs / ws;
      }
      return out;
    }
    if (type === 'bilateral') return bilateralSmooth(y, win, extraParam);
    if (type === 'blackman') {
      const kernel = new Float64Array(win);
      const denom = Math.max(1, win - 1);
      for (let k = 0; k < win; k++) {
        const t = (2 * Math.PI * k) / denom;
        kernel[k] = 0.42 - 0.5 * Math.cos(t) + 0.08 * Math.cos(2 * t);
      }
      for (let i = 0; i < n; i++) {
        let ws = 0, vs = 0;
        for (let k = -half; k <= half; k++) {
          const j = Math.max(0, Math.min(n - 1, i + k));
          const w = kernel[k + half];
          ws += w; vs += w * y[j];
        }
        out[i] = ws > 0 ? vs / ws : y[i];
      }
      return out;
    }
    if (type === 'medsg') {
      const medWin = Math.min(win, 5);
      const pre = new Float64Array(n);
      MF.math.slidingOrder(y, medWin >> 1, (a, i) => { pre[i] = MF.math.sortedMedian(a); });
      return sgolayFast(pre, x, win, Math.min(Math.max(1, Math.round(extraParam || 3)), win - 1));
    }
    if (type === 'tv') {
      // 1D Chambolle-style Total Variation denoising (edge/peak preserving)
      const diffs = new Float64Array(Math.max(1, n - 1));
      for (let i = 0; i < n - 1; i++) diffs[i] = Math.abs(y[i + 1] - y[i]);
      const noiseEst = Math.max(1e-9, (MF.math.medianOf(diffs) * 1.482602218505602) / Math.SQRT2);
      const lam = Math.max(1e-6, (param > 0 ? param : 1.5) * noiseEst);
      const iters = Math.max(10, Math.min(120, Math.round(extraParam || 40)));
      const p = new Float64Array(n - 1);
      const tau = 0.24;
      for (let it = 0; it < iters; it++) {
        for (let i = 0; i < n - 1; i++) {
          const divI = (i > 0 ? p[i - 1] : 0) - p[i];
          const divNext = p[i] - (i + 1 < n - 1 ? p[i + 1] : 0);
          const grad = (y[i + 1] - divNext) - (y[i] - divI);
          let nextP = p[i] + tau * grad;
          if (nextP > lam) nextP = lam;
          else if (nextP < -lam) nextP = -lam;
          p[i] = nextP;
        }
      }
      for (let i = 0; i < n; i++) {
        const div = (i > 0 ? p[i - 1] : 0) - (i < n - 1 ? p[i] : 0);
        out[i] = y[i] - div;
      }
      return out;
    }
    if (type === 'sgolay') return sgolayFast(y, x, win, Math.min(Math.max(1, Math.round(extraParam || 3)), win - 1));
    if (type === 'lowess') return localPolySmooth(y, x, win, 1, true, 1);
    if (type === 'loess') return localPolySmooth(y, x, win, Math.min(2, win - 1), true, 1);
    if (type === 'rlowess') return localPolySmooth(y, x, win, 1, true, Math.max(2, Math.min(5, Math.round(extraParam || 3))));
    if (type === 'rloess') return localPolySmooth(y, x, win, Math.min(2, win - 1), true, Math.max(2, Math.min(5, Math.round(extraParam || 3))));
    return Float64Array.from(y);
  }

  const SMOOTH_META = {
    adaptive: { pLbl:'宽窗口（点）', pDef:13, eLbl:'保峰阈值（σ）', eDef:3, eMin:1, eMax:8, eOff:false, hint:'自适应 SG：比较 5 点与宽窗二次拟合，差异显著时偏向窄窗。阈值越小越保留细节。建议先去尖峰，零噪声估计时保留输入。' },
    sgolay:    { pLbl: '窗口大小 (点数或 0~1)', pDef: 9,    eLbl: 'SG 多项式阶数 (1~5)',  eDef: 3, eMin: 1, eMax: 5,  eOff: false, hint: 'Savitzky-Golay：局部多项式拟合，窗口过宽可能压低窄峰，常用窗长 7~15、阶数 2~3。' },
    whittaker: { pLbl: '惩罚系数 λ (如 10~1e4)', pDef: 100,  eLbl: '差分阶数 d (1~3)',    eDef: 2, eMin: 1, eMax: 3,  eOff: false, hint: 'Whittaker (Eilers 2003)：按输入的 λ 直接求解，λ 越大越平滑，常用 d=2。' },
    bilateral: { pLbl: '空间窗长 (点数或 0~1)', pDef: 11,   eLbl: '保峰灵敏度 (1~5)',     eDef: 3, eMin: 1, eMax: 5,  eOff: false, hint: '双边保峰平滑：同时考虑位置与强度差，减少平坦区噪声，窄峰仍需检查峰高与半高宽。' },
    tv:        { pLbl: '正则强度 λ (噪声倍数)', pDef: 1.5,  eLbl: '迭代次数 (10~120)',    eDef: 40, eMin: 10, eMax: 120, eOff: false, hint: '全变分保边去噪 (1D TV)：有助于保留边缘，强度过大可能导致台阶或削峰。' },
    medsg:     { pLbl: 'SG 窗口大小 (奇数点)',  pDef: 9,    eLbl: 'SG 多项式阶数 (1~5)',  eDef: 3, eMin: 1, eMax: 5,  eOff: false, hint: '中值 + Savitzky-Golay 混合滤波：先用窄中值滤除残余毛刺，再用 SG 保峰平滑。' },
    blackman:  { pLbl: '窗口大小 (奇数点)',     pDef: 9,    eLbl: '辅助参数 (无)',        eDef: 1, eMin: 1, eMax: 5,  eOff: true,  hint: 'Blackman 零相位窗卷积：极低旁瓣衰减，适合弱峰与宽带 PL 平滑。' },
    wavelet:   { pLbl: '软阈值系数 (0.5~4)',    pDef: 1.2,  eLbl: '小波分解层数 (1~5)',   eDef: 3, eMin: 1, eMax: 5,  eOff: false, hint: 'db4 小波软阈值去噪：自动估计高频噪声并按通用阈值收缩，适合信噪比低且含窄峰的光谱。' },
    loess:     { pLbl: '窗口大小 (点数或 0~1)', pDef: 11,   eLbl: '辅助参数 (无)',        eDef: 2, eMin: 1, eMax: 5,  eOff: true,  hint: 'LOESS 局部二次加权回归：对弯曲峰形与非均匀采样适应性好。' },
    lowess:    { pLbl: '窗口大小 (点数或 0~1)', pDef: 11,   eLbl: '辅助参数 (无)',        eDef: 1, eMin: 1, eMax: 5,  eOff: true,  hint: 'LOWESS 局部线性加权回归：平滑过渡自然，计算快。' },
    rloess:    { pLbl: '窗口大小 (点数或 0~1)', pDef: 13,   eLbl: '鲁棒迭代次数 (2~5)',   eDef: 3, eMin: 2, eMax: 5,  eOff: false, hint: 'RLOESS 鲁棒局部二次回归：带 Tukey 双权迭代，可进一步抵抗残留尖峰干扰。' },
    rlowess:   { pLbl: '窗口大小 (点数或 0~1)', pDef: 13,   eLbl: '鲁棒迭代次数 (2~5)',   eDef: 3, eMin: 2, eMax: 5,  eOff: false, hint: 'RLOWESS 鲁棒局部线性回归：抗残余离群点，适合宽带 PL 或缓慢变化信号。' },
    gaussian:  { pLbl: '窗口大小 (点数或 0~1)', pDef: 9,    eLbl: '高斯陡峭因子 (win/σ)', eDef: 5, eMin: 1, eMax: 10, eOff: false, hint: '高斯加权平滑：对称钟形核，无振铃伪影；陡峭因子越大核越窄、保峰越强。' },
    fft:       { pLbl: '截止频率 (0.02~0.49)',  pDef: 0.15, eLbl: '滚降阶数 (1~5)',       eDef: 2, eMin: 1, eMax: 5,  eOff: false, hint: 'FFT 零相位巴特沃斯低通：镜像延拓减轻边界振铃，截止频率越小去噪越强。' },
    ema:       { pLbl: '等效窗长 (或 α∈0~1)',   pDef: 7,    eLbl: '双向滤波次数 (1~3)',   eDef: 1, eMin: 1, eMax: 3,  eOff: false, hint: '零相位指数滑动平均：正反向两次 EMA，无相位漂移，响应极快。' },
    movmean:   { pLbl: '窗口大小 (点数或 0~1)', pDef: 7,    eLbl: '辅助参数 (无)',        eDef: 1, eMin: 1, eMax: 5,  eOff: true,  hint: '滑动平均：最基础等权盒式滤波，计算最快，宽窗可能略微降低尖峰高度。' },
    movmedian: { pLbl: '窗口大小 (点数或 0~1)', pDef: 7,    eLbl: '辅助参数 (无)',        eDef: 1, eMin: 1, eMax: 5,  eOff: true,  hint: '滑动中位数：对脉冲型尖峰天然免疫，适合强尖峰干扰数据。' },
    none:      { pLbl: '平滑参数 (已关闭)',     pDef: 9,    eLbl: '辅助参数 (已关闭)',    eDef: 3, eMin: 1, eMax: 5,  eOff: true,  hint: '关闭平滑：仅执行异常值剔除与可选基线扣除，保留原始点对点波动。' }
  };

  const SMOOTH_RANGE = {
    adaptive:  { kind: 'window', min: 9, max: 101 },
    sgolay:    { kind: 'window', min: 3, max: 101 },
    bilateral: { kind: 'window', min: 3, max: 101 },
    medsg:     { kind: 'window', min: 5, max: 101 },
    blackman:  { kind: 'window', min: 3, max: 101 },
    tv:        { kind: 'linear', min: 0.1, max: 20, step: 0.1 },
    loess:     { kind: 'window', min: 3, max: 151 },
    lowess:    { kind: 'window', min: 3, max: 151 },
    rloess:    { kind: 'window', min: 3, max: 151 },
    rlowess:   { kind: 'window', min: 3, max: 151 },
    gaussian:  { kind: 'window', min: 3, max: 101 },
    movmean:   { kind: 'window', min: 3, max: 101 },
    movmedian: { kind: 'window', min: 3, max: 101 },
    whittaker: { kind: 'log', min: 0.1, max: 1e6 },
    wavelet:   { kind: 'linear', min: 0.2, max: 4, step: 0.05 },
    fft:       { kind: 'linear', min: 0.01, max: 0.49, step: 0.005 },
    ema:       { kind: 'int', min: 2, max: 80, step: 1 },
    none:      { kind: 'linear', min: 0, max: 1, step: 0.1 }
  };

  MF.smoothing = { smoothColumn, SMOOTH_META, SMOOTH_RANGE, _localPolySmooth: localPolySmooth };
})();
