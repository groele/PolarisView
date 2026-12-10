/**
 * polarization-physics.js
 * 统一偏振光学物理与数值内核：
 * - 复数运算与琼斯矩阵 (Jones Calculus: 线性起偏器、任意延迟量 δ 波片)
 * - 斯托克斯参量 (Stokes S0-S3)、椭圆偏振几何参数与 DoLP / ER 计算
 * - 2θ 经验谐波最小二乘拟合 (Malus 4x4/3x3 线性化拟合)
 * - 采集角度序列推演与 HiDPI Canvas 工具
 */
(function (global) {
  'use strict';

  const DEG = Math.PI / 180;
  const RAD = 180 / Math.PI;

  // 1. 复数运算
  const cpx = (re, im = 0) => ({ re, im });
  const cadd = (a, b) => ({ re: a.re + b.re, im: a.im + b.im });
  const cmul = (a, b) => ({
    re: a.re * b.re - a.im * b.im,
    im: a.re * b.im + a.im * b.re
  });

  // 2. 琼斯矩阵：线偏振光 (方位角 alphaDeg) 经快轴角 thetaDeg、相位延迟 deltaDeg 波片后的出射矢量
  function jonesWaveplateOut(alphaDeg, thetaDeg, deltaDeg) {
    const a = alphaDeg * DEG;
    const t = thetaDeg * DEG;
    const d = deltaDeg * DEG;
    const ein = [cpx(Math.cos(a), 0), cpx(Math.sin(a), 0)];
    const c = Math.cos(t);
    const s = Math.sin(t);
    const ep = cpx(Math.cos(d / 2), Math.sin(d / 2));
    const em = cpx(Math.cos(d / 2), -Math.sin(d / 2));

    const J00 = cadd(cpx(ep.re * c * c, ep.im * c * c), cpx(em.re * s * s, em.im * s * s));
    const J11 = cadd(cpx(ep.re * s * s, ep.im * s * s), cpx(em.re * c * c, em.im * c * c));
    const diff = cpx(ep.re - em.re, ep.im - em.im);
    const J01 = cpx(diff.re * c * s, diff.im * c * s);

    return [
      cadd(cmul(J00, ein[0]), cmul(J01, ein[1])),
      cadd(cmul(J01, ein[0]), cmul(J11, ein[1]))
    ];
  }

  // 3. 斯托克斯参量与偏振椭圆几何指标
  function stokesFromJones(E) {
    const ex = E[0];
    const ey = E[1];
    const s0 = ex.re * ex.re + ex.im * ex.im + ey.re * ey.re + ey.im * ey.im || 1;
    const s1 = (ex.re * ex.re + ex.im * ex.im - (ey.re * ey.re + ey.im * ey.im)) / s0;
    const s2 = (2 * (ex.re * ey.re + ex.im * ey.im)) / s0;
    const s3 = (2 * (ex.re * ey.im - ex.im * ey.re)) / s0;
    return { s0, s1, s2, s3 };
  }

  function polarizationMetrics(E) {
    const st = stokesFromJones(E);
    const psi = 0.5 * Math.atan2(st.s2, st.s1) * RAD;
    const chi = 0.5 * Math.asin(Math.max(-1, Math.min(1, st.s3))) * RAD;
    const dolp = Math.hypot(st.s1, st.s2);
    const ellip = Math.tan(chi * DEG);
    return { ...st, psi, chi, dolp, ellip };
  }

  // 4. 3x3 行列式与 2θ 谐波最小二乘拟合: I(θ) = c0 + c1 cos(2θ) + c2 sin(2θ)
  function det3(m) {
    return (
      m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
      m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
      m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
    );
  }

  function fitHarmonic2Theta(points) {
    if (!Array.isArray(points) || points.length < 3) return null;
    let s1 = 0, sC = 0, sS = 0, sCC = 0, sSS = 0, sCS = 0;
    let sY = 0, sYC = 0, sYS = 0;
    const n = points.length;

    for (let i = 0; i < n; i++) {
      const th2 = 2 * points[i].angle * DEG;
      const c = Math.cos(th2);
      const s = Math.sin(th2);
      const y = points[i].intensity;
      s1 += 1; sC += c; sS += s;
      sCC += c * c; sSS += s * s; sCS += c * s;
      sY += y; sYC += y * c; sYS += y * s;
    }

    const A = [
      [s1, sC, sS],
      [sC, sCC, sCS],
      [sS, sCS, sSS]
    ];
    const D = det3(A);
    if (Math.abs(D) < 1e-12) return null;

    const c0 = det3([[sY, sC, sS], [sYC, sCC, sCS], [sYS, sCS, sSS]]) / D;
    const c1 = det3([[s1, sY, sS], [sC, sYC, sCS], [sS, sYS, sSS]]) / D;
    const c2 = det3([[s1, sC, sY], [sC, sCC, sYC], [sS, sCS, sYS]]) / D;

    const R = Math.hypot(c1, c2);
    const Imax = c0 + R;
    const Imin = c0 - R;
    const theta0 = ((0.5 * Math.atan2(c2, c1) * RAD) % 180 + 180) % 180;
    const dolp = (Imax + Imin) !== 0 ? ((Imax - Imin) / (Imax + Imin)) * 100 : 0;

    const meanY = sY / n;
    let ssTot = 0, ssRes = 0;
    for (let i = 0; i < n; i++) {
      const th2 = 2 * points[i].angle * DEG;
      const yHat = c0 + c1 * Math.cos(th2) + c2 * Math.sin(th2);
      ssRes += (points[i].intensity - yHat) ** 2;
      ssTot += (points[i].intensity - meanY) ** 2;
    }
    const r2 = ssTot > 1e-12 ? 1 - ssRes / ssTot : 1;
    const rmse = Math.sqrt(ssRes / n);

    return {
      c0, c1, c2, R, Imax, Imin, theta0, dolp, r2, rmse,
      predict(angleDeg) {
        const th2 = 2 * angleDeg * DEG;
        return c0 + c1 * Math.cos(th2) + c2 * Math.sin(th2);
      }
    };
  }

  // 5. 采集角度序列推演
  function generateAngleSequence(alphaStart, alphaEnd, N, opticalFactor = 2) {
    const count = Math.max(2, Math.round(N));
    const stepMech = (alphaEnd - alphaStart) / (count - 1);
    const points = [];
    for (let i = 0; i < count; i++) {
      const mechAngle = alphaStart + i * stepMech;
      const opticalAngle = mechAngle * opticalFactor;
      points.push({ index: i, mechAngle, opticalAngle });
    }
    return {
      stepMech,
      stepOptical: stepMech * opticalFactor,
      totalOpticalSpan: (alphaEnd - alphaStart) * opticalFactor,
      points
    };
  }

  function summarizeAngleCoverage(sequence, periodDeg) {
    const precision = 1e6;
    const wrap = angle => {
      const cyclic = ((angle % periodDeg) + periodDeg) % periodDeg;
      const rounded = Math.round(cyclic * precision) / precision;
      return rounded === periodDeg ? 0 : rounded;
    };
    const counts = new Map();
    for (const { opticalAngle } of sequence.points) {
      const key = wrap(opticalAngle);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const remainder = wrap(sequence.totalOpticalSpan);
    return {
      equivalentAngles: counts.size,
      minRepeat: Math.min(...counts.values()),
      maxRepeat: Math.max(...counts.values()),
      closureErrorDeg: Math.min(remainder, periodDeg - remainder)
    };
  }

  // 6. HiDPI Canvas 适配工具
  function setupCanvas(canvas, cssWidth, cssHeight) {
    if (!canvas) return null;
    const dpr = Math.min(2, global.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(cssWidth || rect.width || canvas.clientWidth || 300));
    const h = Math.max(1, Math.round(cssHeight || rect.height || canvas.clientHeight || 200));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h, dpr };
  }

  global.PolarizationPhysics = {
    DEG,
    RAD,
    cpx,
    cadd,
    cmul,
    jonesWaveplateOut,
    stokesFromJones,
    polarizationMetrics,
    det3,
    fitHarmonic2Theta,
    generateAngleSequence,
    summarizeAngleCoverage,
    setupCanvas
  };
})(typeof window !== 'undefined' ? window : globalThis);
