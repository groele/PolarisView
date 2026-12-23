/**
 * malus-fitter.js (Conditioned Harmonic Fitting Engine)
 * 二阶与二/四阶经验谐波拟合。角度以度为单位，输出条件性调制度代理。
 */

class MalusFitter {
  static models = Object.freeze({
    harmonic_2_4: 'least-squares Fourier harmonic model: A0 + A4cos(4theta) + B4sin(4theta) + A2cos(2theta) + B2sin(2theta)',
    harmonic_2: 'least-squares Fourier harmonic model: A0 + A2cos(2theta) + B2sin(2theta)'
  });

  static fitMalusLaw(points, model = 'harmonic_2_4') {
    this.lastFailureReason = '';
    if (!Object.hasOwn(this.models, model)) {
      this.lastFailureReason = '未知的谐波模型。';
      return null;
    }
    const secondOnly = model === 'harmonic_2';
    const parameterCount = secondOnly ? 3 : 5;
    const minimumPoints = parameterCount + 1;
    if (!Array.isArray(points) || points.length < minimumPoints) {
      this.lastFailureReason = `有效拟合点少于 ${minimumPoints} 个，无法估计 ${parameterCount} 参数模型及残差自由度。`;
      return null;
    }
    if (points.some(p => !Number.isFinite(p.angle) || !Number.isFinite(p.y))) {
      this.lastFailureReason = '拟合数据包含无效角度或强度。';
      return null;
    }
    // Both models repeat after 180 degrees. Replicates add residual DOF, not rank.
    const uniqueAngles = new Set(points.map(p => Math.round(((p.angle % 180 + 180) % 180) * 1e8) % 18000000000));
    if (uniqueAngles.size < parameterCount) {
      this.lastFailureReason = `仅 ${uniqueAngles.size} 个独立角度，拟合设计矩阵秩不足。`;
      return null;
    }
    const n = points.length;
    const solved = this.solveQR(points, parameterCount);
    if (!solved || solved.conditionProxy > 1e5 || solved.solution.some(v => !Number.isFinite(v))) {
      this.lastFailureReason = '拟合设计矩阵秩不足、病态或数值溢出。请增加独立角度与覆盖范围。';
      return null;
    }
    const coeffs = solved.solution;
    const [A0, A4, B4, A2, B2] = secondOnly ? [coeffs[0], 0, 0, coeffs[1], coeffs[2]] : coeffs;
    const C4 = Math.hypot(A4, B4);
    const C2 = Math.hypot(A2, B2);
    if (Math.max(C2, C4) <= Math.abs(A0) * 64 * Number.EPSILON) {
      this.lastFailureReason = '强度变化中没有可辨识的模型谐波，无法确定峰值角。';
      return null;
    }
    const amplitude = secondOnly ? C2 : C4;
    const phaseCosine = secondOnly ? A2 : A4;
    const phaseSine = secondOnly ? B2 : B4;
    const harmonicOrder = secondOnly ? 2 : 4;
    const period = 360 / harmonicOrder;
    const phaseAngle = (Math.atan2(phaseSine, phaseCosine) / harmonicOrder) * (180 / Math.PI);
    const phaseWrapped = ((phaseAngle % period) + period) % period;
    const theta0 = phaseWrapped > period - 1e-10 ? 0 : phaseWrapped;
    if (secondOnly && amplitude <= Math.abs(A0) * 1e-12) {
      this.lastFailureReason = '2θ 调制项低于数值分辨率，无法确定偏振轴方向。';
      return null;
    }
    if (secondOnly && (!(A0 > 0) || amplitude / A0 > 1 + 1e-12)) {
      this.lastFailureReason = '2θ 拟合的平均强度不为正或出现负强度极小值，调制度代理不可报告。请检查背景设置。';
      return null;
    }
    const identifiable = amplitude > Math.max(Math.abs(A0), C2, C4) * 1e-12;
    const cosDelta = Math.max(-1, Math.min(1, 1 - 0.5 * (C2 / C4) ** 2));
    const deltaDeg = secondOnly || !identifiable ? null : (Math.acos(cosDelta) * 180) / Math.PI;
    const retardanceError = deltaDeg === null ? null : Math.abs(180 - deltaDeg);
    const I_max_fit = A0 + amplitude;
    const I_min_fit = Math.max(0, A0 - amplitude);
    const dolp = A0 > 0 && amplitude <= A0 * (1 + 1e-12) ? Math.min(1, amplitude / A0) : null;
    const dolpHarmonic = secondOnly || dolp === null ? dolp : Math.min(1, 2 * dolp);
    const evaluate = (angle) => {
      const rad = ((angle % 180) * Math.PI) / 180;
      return A0 + A4 * Math.cos(4 * rad) + B4 * Math.sin(4 * rad) + A2 * Math.cos(2 * rad) + B2 * Math.sin(2 * rad);
    };

    let ssTot = 0, ssRes = 0;
    const yMean = solved.mean;
    const fittedPoints = [];
    const residuals = [];

    points.forEach((p, idx) => {
      const yFit = evaluate(p.angle);
      const res = p.y - yFit;

      ssTot += Math.pow(p.y - yMean, 2);
      ssRes += Math.pow(res, 2);

      residuals.push(res);
      fittedPoints.push({
        index: idx,
        sourceIndex: p.sourceIndex,
        angle: p.angle,
        rawX: p.rawX,
        yRaw: p.y,
        yFit,
        residual: res
      });
    });

    if (!(ssTot > 0) || !Number.isFinite(ssTot) || !Number.isFinite(ssRes) || points.every(p => p.y === points[0].y)) {
      this.lastFailureReason = '强度无可辨识变化或超出拟合数值范围，无法计算拟合优度。';
      return null;
    }
    let rSquared = 1 - ssRes / ssTot;
    rSquared = Math.max(0, Math.min(1, rSquared));
    const degreesOfFreedom = n - parameterCount;
    const sigma2 = ssRes / degreesOfFreedom;
    const rmse = Math.sqrt(ssRes / n);
    const residualSE = Math.sqrt(sigma2);
    const inverseNormal = solved.inverseNormal;
    const critical95 = this.tCritical95(degreesOfFreedom);
    const coefficientSE = inverseNormal
      ? inverseNormal.map((row, i) => Math.sqrt(Math.max(0, row[i] * sigma2)))
      : Array(parameterCount).fill(null);
    const coefficientCI95 = coeffs.map((value, i) => coefficientSE[i] === null
      ? null
      : [value - critical95 * coefficientSE[i], value + critical95 * coefficientSE[i]]);
    const covariance = inverseNormal ? inverseNormal.map(row => row.map(value => value * sigma2)) : null;
    const quadraticVariance = (gradient) => {
      if (!covariance) return null;
      let value = 0;
      for (let i = 0; i < gradient.length; i++) {
        for (let j = 0; j < gradient.length; j++) value += gradient[i] * covariance[i][j] * gradient[j];
      }
      return Math.max(0, value);
    };
    const unitCos = phaseCosine / amplitude, unitSin = phaseSine / amplitude;
    const phaseScale = harmonicOrder * amplitude;
    const thetaGradient = [0, -unitSin / phaseScale, unitCos / phaseScale];
    const dolpGradient = [-dolp / A0, unitCos / A0, unitSin / A0];
    if (!secondOnly) {
      thetaGradient.push(0, 0);
      dolpGradient.push(0, 0);
    }
    const thetaVariance = identifiable ? quadraticVariance(thetaGradient) : null;
    const thetaSE = Number.isFinite(thetaVariance) ? Math.sqrt(thetaVariance) * 180 / Math.PI : null;
    const thetaCI95 = thetaSE === null ? null : [theta0 - critical95 * thetaSE, theta0 + critical95 * thetaSE];
    const dolpVariance = identifiable && dolp !== null ? quadraticVariance(dolpGradient) : null;
    const dolpSE = Number.isFinite(dolpVariance) ? Math.sqrt(dolpVariance) : null;
    const dolpCI95 = dolpSE === null ? null : [Math.max(0, dolp - critical95 * dolpSE), Math.min(1, dolp + critical95 * dolpSE)];

    // 2.5σ 离群点探测
    const outlierThreshold = 2.5 * residualSE;
    const outliers = fittedPoints.filter(fp => Math.abs(fp.residual) > outlierThreshold);

    // 360 点稠密理论拟合曲线与最大值角度精密搜寻
    const denseFitCurve = [];
    let fitMaxY = -Infinity;
    let fitMaxAngle = theta0;
    let fitMinY = Infinity;
    let fitMinAngle = (theta0 + period / 2) % period;

    for (let deg = 0; deg <= 360; deg += 1) {
      const y = evaluate(deg);
      const yVal = Math.max(0, y);
      denseFitCurve.push([deg, yVal]);
      if (deg < 180) {
        if (y > fitMaxY) {
          fitMaxY = y;
          fitMaxAngle = deg;
        }
        if (y < fitMinY) {
          fitMinY = y;
          fitMinAngle = deg;
        }
      }
    }

    // Refine the winning periodic extrema via bracketed derivative roots.
    const refine = (seed, sign) => {
      let lo = seed - 1, hi = seed + 1;
      for (let i = 0; i < 45; i++) {
        const mid = (lo + hi) / 2, rad = mid * Math.PI / 180;
        const slope = 4 * (B4 * Math.cos(4 * rad) - A4 * Math.sin(4 * rad))
          + 2 * (B2 * Math.cos(2 * rad) - A2 * Math.sin(2 * rad));
        if (sign * slope > 0) lo = mid;
        else hi = mid;
      }
      const angle = ((lo + hi) / 2 + 180) % 180;
      return angle > 180 - 1e-10 ? 0 : angle;
    };
    const pureFourth = !secondOnly && C2 <= 64 * Number.EPSILON * C4;
    const thetaMax = secondOnly || pureFourth ? theta0 : refine(fitMaxAngle, 1);
    const thetaMin = secondOnly || pureFourth ? (theta0 + period / 2) % period : refine(fitMinAngle, -1);
    const theta0Deg = identifiable ? theta0 : null;
    const minY = secondOnly ? I_min_fit : evaluate(thetaMin);
    const tolerance = Math.max(Math.abs(A0), C2, C4) * 64 * Number.EPSILON;
    return {
      params: {
        theta0: theta0Deg,
        theta0Deg,
        thetaMax, thetaMaxDeg: thetaMax,
        thetaMin, thetaMinDeg: thetaMin,
        fitMaxIntensity: secondOnly ? I_max_fit : evaluate(thetaMax),
        fitMinIntensity: Math.abs(minY) <= tolerance ? 0 : minY,
        theta0SE: thetaSE, theta0CI95: thetaCI95,
        rSquared,
        rSquaredPercent: (rSquared * 100).toFixed(3),
        rmse,
        degreesOfFreedom,
        conditionProxy: solved.conditionProxy,
        residualSE,
        solver: 'givens_qr',
        amplitude: 2 * amplitude,
        offset: A0,
        dolp,
        dolpPercent: dolp === null ? null : (dolp * 100).toFixed(2),
        dolpSE,
        dolpCI95Percent: dolpCI95?.map(value => value * 100) ?? null,
        dolpHarmonicPercent: dolpHarmonic === null ? null : (dolpHarmonic * 100).toFixed(2),
        retardance: deltaDeg === null ? null : Number(deltaDeg.toFixed(2)),
        retardanceError: retardanceError === null ? null : Number(retardanceError.toFixed(2)),
        coeffs: { A0, A4, B4, A2, B2 },
        coefficientSE: secondOnly
          ? { A0: coefficientSE[0], A4: null, B4: null, A2: coefficientSE[1], B2: coefficientSE[2] }
          : { A0: coefficientSE[0], A4: coefficientSE[1], B4: coefficientSE[2], A2: coefficientSE[3], B2: coefficientSE[4] },
        coefficientCI95
      },
      fittedPoints,
      residuals,
      outliers,
      denseFitCurve
    };
  }

  static tCritical95(degreesOfFreedom) {
    // Two-sided Student t quantile, table through 30 DOF and asymptotic expansion above it.
    const critical = [
      12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228,
      2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086,
      2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042
    ];
    if (degreesOfFreedom <= critical.length) return critical[degreesOfFreedom - 1];
    const z = 1.959963984540054;
    const df = degreesOfFreedom;
    return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df * df);
  }

  // Stream rows into a triangular factor, keeping the DC offset out of the harmonics.
  static solveQR(points, size) {
    const R = Array.from({length: size}, () => new Float64Array(size + 1));
    const origin = points[0].y;
    let meanDelta = 0, count = 0;
    for (const {angle, y} of points) {
      const rad = (angle % 180) * Math.PI / 180;
      const row = [1];
      if (size === 5) row.push(Math.cos(4 * rad), Math.sin(4 * rad));
      row.push(Math.cos(2 * rad), Math.sin(2 * rad), y - origin);
      meanDelta += (y - origin - meanDelta) / ++count;
      for (let j = 0; j < size; j++) {
        if (row[j] === 0) continue;
        const r = R[j], length = Math.hypot(r[j], row[j]);
        const c = r[j] / length, s = row[j] / length;
        r[j] = length;
        for (let k = j + 1; k <= size; k++) {
          const prev = r[k];
          r[k] = c * prev + s * row[k];
          row[k] = c * row[k] - s * prev;
        }
      }
    }
    if (R.some((row, i) => row[i] <= R[0][0] * Number.EPSILON * size)) return null;
    const solve = rhs => {
      for (let j = size - 1; j >= 0; j--) {
        for (let k = j + 1; k < size; k++) rhs[j] -= R[j][k] * rhs[k];
        rhs[j] /= R[j][j];
      }
      return rhs;
    };
    const solution = solve(R.map(row => row[size]));
    solution[0] += origin;
    // Cov(beta) = residual variance * R^-1 R^-T.
    const columns = R.map((_, k) => solve(R.map((_, i) => Number(i === k))));
    const inverseNormal = R.map((_, i) => R.map((_, j) =>
      columns.reduce((sum, col) => sum + col[i] * col[j], 0)));
    const normInf = rows => Math.max(...rows.map(row => row.reduce((sum, x) => sum + Math.abs(x), 0)));
    const conditionProxy = normInf(R.map(row => row.subarray(0, size))) *
      normInf(R.map((_, i) => columns.map(col => col[i])));
    return { solution, conditionProxy, inverseNormal, mean: origin + meanDelta };
  }
}

if (typeof window !== 'undefined') {
  window.MalusFitter = MalusFitter;
  window.OpticalFitter = MalusFitter;
}
