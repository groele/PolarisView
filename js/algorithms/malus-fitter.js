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
    const uniqueAngles = new Set(points.map(p => {
      const roundedAngle = Math.round(p.angle * 1e6) / 1e6;
      return secondOnly ? ((roundedAngle % 180) + 180) % 180 : roundedAngle;
    }));
    // Repeated observations contribute residual DOF, but cannot add design rank.
    if (uniqueAngles.size < (secondOnly ? parameterCount : minimumPoints)) {
      this.lastFailureReason = `仅 ${uniqueAngles.size} 个独立角度；拟合设计矩阵秩不足。`;
      return null;
    }

    const n = points.length;
    const A = Array.from({ length: parameterCount }, () => Array(parameterCount).fill(0));
    const B = Array(parameterCount).fill(0);
    for (const { angle, y } of points) {
      const rad = (angle * Math.PI) / 180;
      const row = secondOnly
        ? [1, Math.cos(2 * rad), Math.sin(2 * rad)]
        : [1, Math.cos(4 * rad), Math.sin(4 * rad), Math.cos(2 * rad), Math.sin(2 * rad)];
      for (let i = 0; i < parameterCount; i++) {
        B[i] += row[i] * y;
        for (let j = 0; j < parameterCount; j++) A[i][j] += row[i] * row[j];
      }
    }

    const solved = this.solveNormalEquations(A, B);
    const coeffs = solved ? solved.solution : null;
    if (!solved || solved.conditionProxy > 1e10 || !coeffs || coeffs.some(v => !Number.isFinite(v))) {
      this.lastFailureReason = !solved ? '拟合矩阵不可逆。' : `拟合矩阵病态（条件数代理 ${solved.conditionProxy.toExponential(2)}）。`;
      return null;
    }

    const [A0, A4, B4, A2, B2] = secondOnly ? [coeffs[0], 0, 0, coeffs[1], coeffs[2]] : coeffs;
    const C4 = Math.sqrt(A4 * A4 + B4 * B4);
    const C2 = Math.sqrt(A2 * A2 + B2 * B2);
    const amplitude = secondOnly ? C2 : C4;
    const phaseCosine = secondOnly ? A2 : A4;
    const phaseSine = secondOnly ? B2 : B4;
    const harmonicOrder = secondOnly ? 2 : 4;
    const period = 360 / harmonicOrder;
    const phaseAngle = (Math.atan2(phaseSine, phaseCosine) / harmonicOrder) * (180 / Math.PI);
    const theta0 = ((phaseAngle % period) + period) % period;
    if (secondOnly && amplitude <= Math.abs(A0) * 1e-12) {
      this.lastFailureReason = '2θ 调制项低于数值分辨率，无法确定偏振轴方向。';
      return null;
    }
    if (secondOnly && (!(A0 > 0) || amplitude / A0 > 1 + 1e-12)) {
      this.lastFailureReason = '2θ 拟合的平均强度不为正或出现负强度极小值，调制度代理不可报告。请检查背景设置。';
      return null;
    }
    const C4Clamped = Math.max(1e-6, C4);
    const cosDelta = Math.max(-1, Math.min(1, 1 - (C2 * C2) / (2 * C4Clamped * C4Clamped)));
    const deltaDeg = secondOnly ? null : (Math.acos(cosDelta) * 180) / Math.PI;
    const retardanceError = secondOnly ? null : Math.abs(180 - deltaDeg);

    // Conditional modulation proxy of the selected harmonic.
    const I_max_fit = A0 + amplitude;
    const I_min_fit = Math.max(0, A0 - amplitude);
    const denom = I_max_fit + I_min_fit;
    const dolp = secondOnly ? Math.min(1, C2 / A0) : (denom > 1e-4 ? (I_max_fit - I_min_fit) / denom : 1);
    const dolpHarmonic = secondOnly ? dolp : (A0 > 1e-4 ? Math.min(1, (2 * C4) / A0) : 1);
    const evaluate = (angle) => {
      const rad = (angle * Math.PI) / 180;
      return A0 + A4 * Math.cos(4 * rad) + B4 * Math.sin(4 * rad) + A2 * Math.cos(2 * rad) + B2 * Math.sin(2 * rad);
    };

    let ssTot = 0, ssRes = 0;
    const yMean = B[0] / n;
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
    const rmse = Math.sqrt(sigma2);
    const inverseNormal = this.invertMatrix(A);
    const critical95 = secondOnly ? this.tCritical95(degreesOfFreedom) : 1.96;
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
    const phaseScale = secondOnly ? 2 * C2 * C2 : 4 * Math.max(C4 * C4, 1e-12);
    const thetaGradient = [0, -phaseSine / phaseScale, phaseCosine / phaseScale];
    if (!secondOnly) thetaGradient.push(0, 0);
    const thetaVariance = quadraticVariance(thetaGradient);
    const thetaSE = secondOnly && thetaVariance === null ? null : Math.sqrt(thetaVariance ?? 0) * 180 / Math.PI;
    const thetaCI95 = thetaSE === null ? null : [theta0 - critical95 * thetaSE, theta0 + critical95 * thetaSE];
    const dolpGradient = secondOnly
      ? [-C2 / (A0 * A0), A2 / (A0 * C2), B2 / (A0 * C2)]
      : (A0 > 1e-6 && C4 > 1e-6 ? [-C4 / (A0 * A0), A4 / (A0 * C4), B4 / (A0 * C4), 0, 0] : [0, 0, 0, 0, 0]);
    const dolpVariance = quadraticVariance(dolpGradient);
    const dolpSE = secondOnly && dolpVariance === null ? null : Math.sqrt(dolpVariance ?? 0);
    const dolpCI95 = dolpSE === null ? null : [Math.max(0, dolp - critical95 * dolpSE), Math.min(1, dolp + critical95 * dolpSE)];

    // 2.5σ 离群点探测
    const outlierThreshold = 2.5 * (rmse || 1);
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
      if (deg < 360) {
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

    // 在极值附近进行 0.1° 精密步进微调
    let refinedMaxY = secondOnly ? I_max_fit : fitMaxY;
    let refinedMaxAngle = secondOnly ? theta0 : fitMaxAngle;
    let refinedMinY = secondOnly ? I_min_fit : fitMinY;
    let refinedMinAngle = secondOnly ? (theta0 + period / 2) % period : fitMinAngle;
    for (let offset = -2.0; !secondOnly && offset <= 2.0001; offset += 0.1) {
      const curMaxDeg = fitMaxAngle + offset;
      const yMax = evaluate(curMaxDeg);
      if (yMax > refinedMaxY) {
        refinedMaxY = yMax;
        refinedMaxAngle = curMaxDeg;
      }

      const curMinDeg = fitMinAngle + offset;
      const yMin = evaluate(curMinDeg);
      if (yMin < refinedMinY) {
        refinedMinY = yMin;
        refinedMinAngle = curMinDeg;
      }
    }
    const thetaMax = secondOnly ? Number(refinedMaxAngle.toFixed(1)) % period : Number((((refinedMaxAngle % 360) + 360) % 360).toFixed(1));
    const thetaMin = secondOnly ? Number(refinedMinAngle.toFixed(1)) % period : Number((((refinedMinAngle % 360) + 360) % 360).toFixed(1));
    const theta0Deg = secondOnly ? Number(theta0.toFixed(2)) % period : Number(theta0.toFixed(2));

    return {
      params: {
        theta0: theta0Deg,
        theta0Deg,
        thetaMax: Number(thetaMax.toFixed(2)),
        thetaMaxDeg: Number(thetaMax.toFixed(2)),
        thetaMin: Number(thetaMin.toFixed(2)),
        thetaMinDeg: Number(thetaMin.toFixed(2)),
        fitMaxIntensity: Math.max(0, refinedMaxY),
        fitMinIntensity: Math.max(0, refinedMinY),
        theta0SE: thetaSE === null ? null : Number(thetaSE.toFixed(3)),
        theta0CI95: thetaCI95?.map(value => Number(value.toFixed(3))) ?? null,
        rSquared,
        rSquaredPercent: (rSquared * 100).toFixed(3),
        rmse,
        degreesOfFreedom,
        conditionProxy: Number(solved.conditionProxy.toPrecision(6)),
        amplitude: Number((2 * amplitude).toFixed(2)),
        offset: Number(A0.toFixed(2)),
        dolp: Number(dolp.toFixed(4)),
        dolpPercent: (dolp * 100).toFixed(2),
        dolpSE: dolpSE === null ? null : Number(dolpSE.toFixed(5)),
        dolpCI95Percent: dolpCI95?.map(value => Number((value * 100).toFixed(2))) ?? null,
        dolpHarmonicPercent: (dolpHarmonic * 100).toFixed(2),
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

  static solveNormalEquations(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);

    let minPivot = Infinity;
    let maxPivot = 0;
    for (let i = 0; i < n; i++) {
      let maxEl = Math.abs(M[i][i]);
      let maxRow = i;
      for (let k = i + 1; k < n; k++) {
        if (Math.abs(M[k][i]) > maxEl) {
          maxEl = Math.abs(M[k][i]);
          maxRow = k;
        }
      }

      for (let k = i; k < n + 1; k++) {
        const tmp = M[maxRow][k];
        M[maxRow][k] = M[i][k];
        M[i][k] = tmp;
      }

      const pivot = Math.abs(M[i][i]);
      if (!Number.isFinite(pivot) || pivot < 1e-12) return null;
      minPivot = Math.min(minPivot, pivot);
      maxPivot = Math.max(maxPivot, pivot);

      for (let k = i + 1; k < n; k++) {
        const c = -M[k][i] / M[i][i];
        for (let j = i; j < n + 1; j++) {
          if (i === j) M[k][j] = 0;
          else M[k][j] += c * M[i][j];
        }
      }
    }

    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) {
      x[i] = M[i][n] / (M[i][i] || 1e-12);
      for (let k = i - 1; k >= 0; k--) {
        M[k][n] -= M[k][i] * x[i];
      }
    }
    return { solution: x, conditionProxy: maxPivot / minPivot };
  }

  static invertMatrix(A) {
    const n = A.length;
    const M = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => i === j ? 1 : 0)]);
    for (let i = 0; i < n; i++) {
      let pivotRow = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[pivotRow][i])) pivotRow = r;
      if (Math.abs(M[pivotRow][i]) < 1e-12) return null;
      [M[i], M[pivotRow]] = [M[pivotRow], M[i]];
      const pivot = M[i][i];
      for (let c = 0; c < 2 * n; c++) M[i][c] /= pivot;
      for (let r = 0; r < n; r++) {
        if (r === i) continue;
        const factor = M[r][i];
        for (let c = 0; c < 2 * n; c++) M[r][c] -= factor * M[i][c];
      }
    }
    return M.map(row => row.slice(n));
  }
}

if (typeof window !== 'undefined') {
  window.MalusFitter = MalusFitter;
  window.OpticalFitter = MalusFitter;
}
