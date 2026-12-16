/**
 * raman-engine.js
 * Multi-window Raman peak extraction, Rayleigh masking, auto peak finding,
 * polarization angle mapping (HWP 2x / Polarizer 1x), and harmonic fitting.
 */

class RamanEngine {
  static get HC_EV_NM() {
    return 1239.841984;
  }

  static get SPECTRAL_MODES() {
    return {
      raman_cm: {
        id: 'raman_cm',
        kind: 'raman',
        label: 'Raman (cm⁻¹)',
        shortLabel: 'Raman',
        axisTitle: 'Raman Shift (cm⁻¹)',
        unit: 'cm⁻¹',
        symbol: 'ω₀',
        hwSymbol: '±Δω',
        decimals: 1,
        hwDecimals: 1,
        defaultHalfWidth: 5,
        minHalfWidth: 0.5,
        maxSliderHw: 30,
        centerStep: 1,
        centerFineStep: 0.5,
        hwStep: 0.5,
        minPeakDistance: 12,
        prominenceSpan: 20,
        snapRadius: 6,
        defaultStokesOnly: true,
        defaultRayleigh: true,
        supportsSiCalib: true
      },
      pl_nm: {
        id: 'pl_nm',
        kind: 'pl',
        label: 'PL 波长 (nm)',
        shortLabel: 'PL nm',
        axisTitle: 'Wavelength (nm)',
        unit: 'nm',
        symbol: 'λ₀',
        hwSymbol: '±Δλ',
        decimals: 1,
        hwDecimals: 1,
        defaultHalfWidth: 12,
        minHalfWidth: 0.5,
        maxSliderHw: 80,
        centerStep: 2,
        centerFineStep: 0.5,
        hwStep: 1,
        minPeakDistance: 15,
        prominenceSpan: 35,
        snapRadius: 8,
        defaultStokesOnly: false,
        defaultRayleigh: false,
        supportsSiCalib: false
      },
      pl_ev: {
        id: 'pl_ev',
        kind: 'pl',
        label: 'PL 能量 (eV)',
        shortLabel: 'PL eV',
        axisTitle: 'Photon Energy (eV)',
        unit: 'eV',
        symbol: 'E₀',
        hwSymbol: '±ΔE',
        decimals: 3,
        hwDecimals: 3,
        defaultHalfWidth: 0.03,
        minHalfWidth: 0.002,
        maxSliderHw: 0.2,
        centerStep: 0.01,
        centerFineStep: 0.002,
        hwStep: 0.005,
        minPeakDistance: 0.04,
        prominenceSpan: 0.1,
        snapRadius: 0.025,
        defaultStokesOnly: false,
        defaultRayleigh: false,
        supportsSiCalib: false
      }
    };
  }

  static getSpectralMode(modeId = 'raman_cm') {
    return this.SPECTRAL_MODES[modeId] || this.SPECTRAL_MODES.raman_cm;
  }

  static formatCompanionUnit(val, modeId = 'raman_cm') {
    const v = Number(val);
    if (!Number.isFinite(v) || v <= 0) return '';
    if (modeId === 'pl_nm') return `${(this.HC_EV_NM / v).toFixed(3)} eV`;
    if (modeId === 'pl_ev') return `${(this.HC_EV_NM / v).toFixed(1)} nm`;
    return '';
  }

  static get PL_RELATIVE_MODE() { return 'pl_shift_cm'; }

  static getNativeSpectralKind(mode) {
    return mode === this.PL_RELATIVE_MODE ? 'pl' : this.getSpectralMode(mode).kind;
  }

  static hasPlLabel(text) {
    return /(^|[\s_\-.])pl([\s_\-.]|$)|photoluminescence|luminescence|荧光|发光/i.test(text);
  }

  static convertPlShiftAxis(shiftAxis, excitationNm, target = 'pl_ev') {
    if (!Number.isFinite(excitationNm) || excitationNm <= 0) {
      throw new Error('请在 PL 自动转换中填写准确的激发波长 (nm)。');
    }
    const laserWavenumber = 1e7 / excitationNm;
    const toEnergy = target === 'pl_ev';
    const axis = new Float64Array(shiftAxis.length);
    for (let i = 0; i < axis.length; i++) {
      const shift = shiftAxis[toEnergy ? axis.length - 1 - i : i];
      const emissionWavenumber = laserWavenumber - shift;
      const x = toEnergy ? (this.HC_EV_NM / 1e7) * emissionWavenumber : 1e7 / emissionWavenumber;
      if (!(emissionWavenumber > 0) || !Number.isFinite(x) || x <= 0 || (i && x <= axis[i - 1])) {
        throw new Error('PL 波数换算得到无效或重复的光谱坐标，请核对激发波长和原始横轴单位。');
      }
      axis[i] = x;
    }
    return axis;
  }

  static isPlSource(matrix) {
    return this.hasPlLabel(matrix.xAxisHeader || '') || this.hasPlLabel(matrix.fileName || '') ||
      Boolean(matrix.sourceFiles?.length && matrix.sourceFiles.every(name => this.hasPlLabel(name)));
  }

  static isPlRelativeExport(matrix, axisUnit) {
    if (matrix.isDemo || matrix.nativeSpectralMode || !this.isPlSource(matrix)) return false;
    if (axisUnit === 'raman_shift_cm') return true;
    if (axisUnit && axisUnit !== 'cm_inverse') return false;
    // An unlabeled positive-only file can also be a normal wavelength export.
    return matrix.shiftMin < 0 && Math.max(Math.abs(matrix.shiftMin), matrix.shiftMax) >= 100;
  }

  static wrapOpticalAngle(angle) {
    const wrapped = ((angle % 360) + 360) % 360;
    return Number(wrapped.toFixed(8)) % 360;
  }

  static independentCycleCount(span) {
    return Math.max(1, Math.floor((span + 1e-6) / 360));
  }

  static independentCycleIndex(relativeAngle, count) {
    if (relativeAngle > count * 360 + 1e-6) return null;
    return Math.min(count, Math.floor((relativeAngle + 1e-6) / 360) + 1);
  }

  /**
   * Auto-detect whether a spectral matrix is Raman (cm^-1), PL wavelength (nm), or PL photon energy (eV).
   */
  static detectSpectralMode(matrix) {
    if (!matrix || !matrix.shiftAxis || matrix.shiftAxis.length === 0) return 'raman_cm';
    const xMin = matrix.shiftMin;
    const xMax = matrix.shiftMax;
    if (matrix.nativeSpectralMode === this.PL_RELATIVE_MODE ||
      Object.hasOwn(this.SPECTRAL_MODES, matrix.nativeSpectralMode)) return matrix.nativeSpectralMode;
    const xHeader = String(matrix.xAxisHeader || '').toLowerCase().replace(/_/g, ' ');
    const fileName = String(matrix.fileName || '').toLowerCase();
    const metaText = Object.entries(matrix.witecMeta || {})
      .map(([k, v]) => `${k}:${v}`)
      .join(' ')
      .toLowerCase();
    const hintText = `${xHeader} ${metaText}`;

    // 1. Explicit axis/metadata unit hints
    if (/\bev\b|photon\s*energy|能量/.test(hintText) && !/cm-?1|1\/cm/.test(hintText) && xMax <= 15) {
      return 'pl_ev';
    }
    if (/\bnm\b|wavelength|波长/.test(xHeader) && !/cm-?1|1\/cm/.test(xHeader) && xMin > 100 && xMax <= 3500) {
      return 'pl_nm';
    }
    if (/cm[⁻−-]?[¹1]|cm\^-1|1\/cm|raman\s*shift|wavenumber|拉曼/.test(xHeader)) {
      return 'raman_cm';
    }

    // 2. Explicit filename hints
    const isPlName = this.hasPlLabel(fileName);
    const isRamanName = /raman|拉曼/.test(fileName);
    if (isPlName && !isRamanName) {
      return (xMin >= 0.2 && xMax <= 10) ? 'pl_ev' : 'pl_nm';
    }
    if (isRamanName && !isPlName) {
      return 'raman_cm';
    }

    // 3. Headerless numeric range fallback (e.g. WITec Excel exports)
    if (xMin >= 0.2 && xMax <= 10 && (xMax - xMin) <= 8) {
      return 'pl_ev';
    }
    if (xMin >= 350 && xMax <= 2200) {
      return 'pl_nm';
    }
    return 'raman_cm';
  }

  /**
   * Non-destructively convert a PL spectral matrix between wavelength (nm) and photon energy (eV).
   * Preserves strictly ascending X-axis order.
   */
  static convertSpectralAxis(matrix, fromMode, toMode) {
    if (!matrix || fromMode === toMode) return matrix;
    if (fromMode === this.PL_RELATIVE_MODE && (toMode === 'pl_ev' || toMode === 'pl_nm')) {
      const shiftAxis = this.convertPlShiftAxis(matrix.shiftAxis, matrix.plShiftConversion?.excitationNm, toMode);
      const spectra = toMode === 'pl_ev'
        ? matrix.spectra.map(column => Float64Array.from(column).reverse())
        : matrix.spectra;
      return { ...matrix, shiftAxis, spectra, shiftMin: shiftAxis[0], shiftMax: shiftAxis.at(-1),
        convertedFrom: fromMode, convertedTo: toMode };
    }
    const isPlPair = (fromMode === 'pl_nm' && toMode === 'pl_ev') || (fromMode === 'pl_ev' && toMode === 'pl_nm');
    if (!isPlPair) return matrix;

    const { shiftAxis, spectra } = matrix;
    const n = shiftAxis.length;
    const newShift = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const x = this.HC_EV_NM / shiftAxis[n - 1 - i];
      if (!Number.isFinite(x) || x <= 0 || (i && x <= newShift[i - 1])) {
        throw new Error('PL 波长与能量换算得到无效或重复坐标，请核对横轴。');
      }
      newShift[i] = x;
    }

    return {
      ...matrix,
      rowCount: n,
      shiftAxis: newShift,
      spectra: spectra.map(column => Float64Array.from(column).reverse()),
      shiftMin: newShift[0],
      shiftMax: newShift[n - 1],
      convertedFrom: fromMode,
      convertedTo: toMode
    };
  }

  static get DEFAULT_PALETTE() {
    return [
      '#2563eb', // blue
      '#dc2626', // red
      '#059669', // emerald
      '#d97706', // amber
      '#7c3aed', // violet
      '#0891b2', // cyan
      '#db2777', // pink
      '#4f46e5'  // indigo
    ];
  }

  /**
   * Generate a realistic 3-peak polarized Raman matrix (ReS2 + Si, 73 HWP angles)
   * for instant interactive demonstration.
   */
  static createDemoMatrix() {
    const shiftList = [];
    for (let x = -50; x <= 600; x += 1.0) shiftList.push(x);
    const nRows = shiftList.length;
    const nSpec = 73; // 0..360 deg HWP in 5 deg steps -> 0..720 deg optical
    const lorentz = (x, x0, gamma) => (gamma * gamma) / ((x - x0) * (x - x0) + gamma * gamma);

    const spectra = [];
    const columnLabels = [];
    for (let s = 0; s < nSpec; s++) {
      const alpha = s * 5;
      const thetaRad = (2 * alpha * Math.PI) / 180;
      const i151 = 420 * (0.08 + 0.92 * Math.pow(Math.cos(thetaRad - (62 * Math.PI) / 180), 2));
      const i212 = 310 * (0.12 + 0.88 * Math.pow(Math.cos(thetaRad - (145 * Math.PI) / 180), 2));
      const i519 = 260 * (0.15 + 0.85 * Math.pow(Math.cos(2 * thetaRad), 2));

      const col = new Float64Array(nRows);
      for (let r = 0; r < nRows; r++) {
        const x = shiftList[r];
        const rayleigh = 60000 * lorentz(x, 0, 2.5);
        const bg = 460 + 0.02 * x;
        const noise = Math.sin(r * 1.7 + s * 2.3) * 2.5;
        col[r] = bg + rayleigh + i151 * lorentz(x, 151.4, 3.2) + i212 * lorentz(x, 212.0, 3.6) + i519 * lorentz(x, 519.6, 2.8) + noise;
      }
      spectra.push(col);
      columnLabels.push(`${alpha}°`);
    }

    return {
      fileName: 'Demo_ReS2_Si_Polarized_Raman',
      hasHeader: false,
      xAxisHeader: 'Raman Shift (cm-1)',
      rowCount: nRows,
      spectrumCount: nSpec,
      isSingleSpectrum: false,
      shiftAxis: Float64Array.from(shiftList),
      spectra,
      columnLabels,
      shiftMin: shiftList[0],
      shiftMax: shiftList[nRows - 1]
    };
  }

  /**
   * Generate a realistic 2-peak polarized PL matrix (anisotropic 2D exciton X @ 652 nm + trion/defect @ 718 nm, 73 HWP angles).
   */
  static createDemoPlMatrix() {
    const wlList = [];
    for (let x = 550; x <= 840; x += 0.5) wlList.push(Number(x.toFixed(2)));
    const nRows = wlList.length;
    const nSpec = 73;
    const gauss = (x, x0, sigma) => Math.exp(-0.5 * Math.pow((x - x0) / sigma, 2));

    const spectra = [];
    const columnLabels = [];
    for (let s = 0; s < nSpec; s++) {
      const alpha = s * 5;
      const thetaRad = (2 * alpha * Math.PI) / 180;
      const iExciton = 3200 * (0.12 + 0.88 * Math.pow(Math.cos(thetaRad - (42 * Math.PI) / 180), 2));
      const iTrion = 1450 * (0.30 + 0.70 * Math.pow(Math.cos(thetaRad - (125 * Math.PI) / 180), 2));

      const col = new Float64Array(nRows);
      for (let r = 0; r < nRows; r++) {
        const x = wlList[r];
        const bg = 180 + 0.08 * (x - 550);
        const noise = Math.sin(r * 1.9 + s * 2.7) * 9.0;
        col[r] = bg + iExciton * gauss(x, 652.0, 10.5) + iTrion * gauss(x, 718.0, 16.0) + noise;
      }
      spectra.push(col);
      columnLabels.push(`${alpha}°`);
    }

    return {
      fileName: 'Demo_2D_Exciton_Polarized_PL',
      hasHeader: true,
      xAxisHeader: 'Wavelength (nm)',
      rowCount: nRows,
      spectrumCount: nSpec,
      isSingleSpectrum: false,
      shiftAxis: Float64Array.from(wlList),
      spectra,
      columnLabels,
      shiftMin: wlList[0],
      shiftMax: wlList[nRows - 1]
    };
  }

  static computeSummarySpectra(matrix, rayleighCfg = { enabled: true, min: -50, max: 50 }) {
    const { shiftAxis, spectra } = matrix;
    const nRows = shiftAxis.length;
    const nSpec = spectra.length;
    const mean = new Float64Array(nRows);
    const minArr = new Float64Array(nRows);
    const maxArr = new Float64Array(nRows);
    const modArr = new Float64Array(nRows);

    for (let r = 0; r < nRows; r++) {
      const sum = new PolarisNumerics.Accumulator();
      let mn = Infinity;
      let mx = -Infinity;
      for (let c = 0; c < nSpec; c++) {
        const v = spectra[c][r];
        sum.add(v);
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      mean[r] = sum.value / nSpec;
      minArr[r] = mn;
      maxArr[r] = mx;
      modArr[r] = mx - mn;
    }

    const activeIndices = [];
    for (let r = 0; r < nRows; r++) {
      const x = shiftAxis[r];
      if (rayleighCfg?.enabled && x >= rayleighCfg.min && x <= rayleighCfg.max) {
        continue;
      }
      activeIndices.push(r);
    }

    return { mean, min: minArr, max: maxArr, modulation: modArr, activeIndices };
  }

  static findTopPeaks(shiftAxis, meanSpectrum, options = {}) {
    const {
      rayleighCfg = { enabled: true, min: -50, max: 50 },
      minDistanceCm = 12,
      minDistance = minDistanceCm,
      prominenceSpan = Math.max(minDistance * 1.8, 1e-4),
      maxPeaks = 6,
      minProminenceRatio = 0.04
    } = options;

    const masked = i => rayleighCfg?.enabled && shiftAxis[i] >= rayleighCfg.min && shiftAxis[i] <= rayleighCfg.max;
    const candidates = [];
    let globalMin = Infinity;
    let globalMax = -Infinity;

    for (let i = 1; i < shiftAxis.length - 1; i++) {
      const x = shiftAxis[i];
      if (masked(i)) continue;
      const y = meanSpectrum[i];
      if (y < globalMin) globalMin = y;
      if (y > globalMax) globalMax = y;
      if (!masked(i - 1) && !masked(i + 1) && y > meanSpectrum[i - 1] && y >= meanSpectrum[i + 1]) {
        let leftMin = y;
        for (let l = i - 1; l >= 0 && shiftAxis[i] - shiftAxis[l] <= prominenceSpan; l--) {
          if (masked(l)) break;
          if (meanSpectrum[l] < leftMin) leftMin = meanSpectrum[l];
        }
        let rightMin = y;
        for (let r = i + 1; r < shiftAxis.length && shiftAxis[r] - shiftAxis[i] <= prominenceSpan; r++) {
          if (masked(r)) break;
          if (meanSpectrum[r] < rightMin) rightMin = meanSpectrum[r];
        }
        const prominence = y - Math.max(leftMin, rightMin);
        candidates.push({ index: i, center: Number(x.toFixed(4)), intensity: y, prominence });
      }
    }

    const span = Math.max(1e-9, globalMax - globalMin);
    const minProm = span * minProminenceRatio;
    const filtered = candidates
      .filter(c => c.prominence >= minProm)
      .sort((a, b) => b.prominence - a.prominence);

    const selected = [];
    for (const cand of filtered) {
      if (selected.every(p => Math.abs(p.center - cand.center) >= minDistance)) {
        selected.push(cand);
        if (selected.length >= maxPeaks) break;
      }
    }
    return selected.sort((a, b) => a.center - b.center);
  }

  static get WITEC_SCAN_PRESETS() {
    return [
      { id: 'witec_73_360', label: 'WITec 73点 · HWP 0°→360° (5°, 2周期)', count: 73, startAngle: 0, stepAngle: 5, opticalFactor: 2 },
      { id: 'witec_73_180', label: 'WITec 73点 · HWP 0°→180° (2.5°, 1周期)', count: 73, startAngle: 0, stepAngle: 2.5, opticalFactor: 2 },
      { id: 'witec_37_180', label: 'WITec 37点 · HWP 0°→180° (5°, 1周期)', count: 37, startAngle: 0, stepAngle: 5, opticalFactor: 2 },
      { id: 'witec_37_360', label: 'WITec 37点 · HWP 0°→360° (10°, 2周期)', count: 37, startAngle: 0, stepAngle: 10, opticalFactor: 2 },
      { id: 'witec_19_180', label: 'WITec 19点 · HWP 0°→180° (10°, 1周期)', count: 19, startAngle: 0, stepAngle: 10, opticalFactor: 2 },
      { id: 'witec_145_360', label: 'WITec 145点 · HWP 0°→360° (2.5°, 2周期)', count: 145, startAngle: 0, stepAngle: 2.5, opticalFactor: 2 }
    ];
  }

  static suggestScanPreset(spectrumCount) {
    return this.WITEC_SCAN_PRESETS.find(p => p.count === spectrumCount) || null;
  }

  /**
   * Non-destructive cross-angle cosmic ray spike removal for polarized Raman/PL matrices.
   * Detects both single-pixel and multi-pixel (charge-blooming) CCD cosmic rays while
   * preserving genuine polarized spectral peaks and masked Rayleigh regions.
   */
  static removeCosmicRays(matrix, options = {}) {
    if (!matrix || !matrix.spectra || matrix.spectra.length < 3) {
      return { matrix, repairedPixels: 0, affectedSpectra: 0 };
    }
    const {
      sigmaThreshold = 8,
      minAbsJump = 30,
      maxSpikeWidth = 6,
      rayleighEnabled = true,
      rayleighMin = -50,
      rayleighMax = 50
    } = options;
    const inMask = (x) => rayleighEnabled && x >= rayleighMin && x <= rayleighMax;
    const { shiftAxis, spectra } = matrix;
    const nRows = shiftAxis.length;
    const nSpec = spectra.length;
    const cleaned = spectra.map(col => Float64Array.from(col));

    let repairedPixels = 0;
    let affectedSpectra = 0;
    const diffBuf = new Float64Array(nRows);
    const nbrBuf = new Float64Array(nRows);

    for (let s = 0; s < nSpec; s++) {
      const prev = spectra[s === 0 ? 1 : (s === nSpec - 1 ? Math.max(0, nSpec - 3) : s - 1)];
      const next = spectra[s === 0 ? Math.min(2, nSpec - 1) : (s === nSpec - 1 ? nSpec - 2 : s + 1)];
      const cur = spectra[s];
      const deviations = [];

      for (let r = 0; r < nRows; r++) {
        const nbr = 0.5 * (prev[r] + next[r]);
        nbrBuf[r] = nbr;
        const d = cur[r] - nbr;
        diffBuf[r] = d;
        if (!inMask(shiftAxis[r])) deviations.push(d);
      }
      if (deviations.length < 10) continue;
      // Remove a constant angle-to-angle background before estimating scatter.
      const median = () => {
        deviations.sort((a, b) => a - b);
        return deviations[(deviations.length - 1) >> 1] / 2 + deviations[deviations.length >> 1] / 2;
      };
      const offset = median();
      for (let k = 0; k < deviations.length; k++) deviations[k] = Math.abs(deviations[k] - offset);
      const robustSigma = 1.482602218505602 * median();
      const threshCross = Math.max(minAbsJump, sigmaThreshold * robustSigma);
      const threshWing = Math.max(minAbsJump * 0.35, Math.max(4, sigmaThreshold * 0.45) * robustSigma);
      const threshLocal = Math.max(minAbsJump * 0.6, (sigmaThreshold * 0.6) * robustSigma);
      const persistentPeakFloor = Math.max(15, 4 * robustSigma);

      let specHit = false;
      let r = 2;
      while (r < nRows - 2) {
        if (diffBuf[r] - offset > threshCross) {
          // Expand contiguous elevated cluster to capture multi-pixel CCD charge blooming.
          let L = r;
          while (L > 1 && (diffBuf[L - 1] - offset) > threshWing) L--;
          let R = r;
          while (R < nRows - 2 && (diffBuf[R + 1] - offset) > threshWing) R++;
          const width = R - L + 1;
          const nextR = R + 1;

          if (width <= maxSpikeWidth && L >= 2 && R <= nRows - 3) {
            let touchesMask = false;
            for (let k = L - 2; k <= R + 2; k++) {
              if (inMask(shiftAxis[k])) { touchesMask = true; break; }
            }
            if (!touchesMask) {
              const aL = L - 1;
              const aR = R + 1;
              const oL = L - 2;
              const oR = R + 2;
              let rPeak = L;
              let peakDiff = diffBuf[L] - offset;
              for (let k = L + 1; k <= R; k++) {
                const dk = diffBuf[k] - offset;
                if (dk > peakDiff) { peakDiff = dk; rPeak = k; }
              }

              const flankMax = Math.max(diffBuf[aL] - offset, diffBuf[aR] - offset);
              const outerMax = Math.max(Math.abs(diffBuf[oL] - offset), Math.abs(diffBuf[oR] - offset));
              const sharpCliff = width === 1
                ? PolarisNumerics.isolatedSpike(diffBuf, L)
                : (flankMax < 0.25 * peakDiff && outerMax < 0.25 * peakDiff);

              if (sharpCliff) {
                const span = shiftAxis[aR] - shiftAxis[aL];
                const tPeak = span !== 0 ? (shiftAxis[rPeak] - shiftAxis[aL]) / span : (rPeak - aL) / (aR - aL);
                const curBase = (1 - tPeak) * cur[aL] + tPeak * cur[aR];
                const nbrBase = (1 - tPeak) * nbrBuf[aL] + tPeak * nbrBuf[aR];
                const wL = Math.max(0, L - 3);
                const wR = Math.min(nRows - 1, R + 3);
                const wSpan = shiftAxis[wR] - shiftAxis[wL];
                const twPeak = wSpan !== 0 ? (shiftAxis[rPeak] - shiftAxis[wL]) / wSpan : (rPeak - wL) / (wR - wL);
                const nbrWideBase = (1 - twPeak) * nbrBuf[wL] + twPeak * nbrBuf[wR];
                const curExcess = cur[rPeak] - curBase;
                const nbrExcess = Math.max(nbrBuf[rPeak] - nbrBase, nbrBuf[rPeak] - nbrWideBase);
                // Protect genuine polarized spectral lines that also appear as peaks in adjacent angles.
                const persistentPeak = nbrExcess > persistentPeakFloor && curExcess < 6 * nbrExcess;

                if (curExcess > threshLocal && !persistentPeak) {
                  for (let k = L; k <= R; k++) {
                    const tk = span !== 0 ? (shiftAxis[k] - shiftAxis[aL]) / span : (k - aL) / (aR - aL);
                    const expectedDiff = (1 - tk) * diffBuf[aL] + tk * diffBuf[aR];
                    const correction = diffBuf[k] - expectedDiff;
                    if (correction > 0) {
                      cleaned[s][k] = cur[k] - correction;
                      repairedPixels++;
                      specHit = true;
                    }
                  }
                }
              }
            }
          }
          r = nextR;
        } else {
          r++;
        }
      }
      if (specHit) affectedSpectra++;
    }

    return {
      matrix: { ...matrix, spectra: cleaned },
      repairedPixels,
      affectedSpectra
    };
  }

  /**
   * Balkanski anharmonic + thermal expansion model for unstrained crystalline Si T2g Raman shift (cm^-1).
   * Anchored to 520.70 cm^-1 at 300 K and ~524.85 cm^-1 at 1.65 K / 4.2 K (PRB 28, 1928 (1983)).
   */
  static getSiliconReferenceShift(tempK = 300) {
    const T = Math.max(0.5, Number(tempK) || 300);
    const hbarOmega0OverKb = 759.7; // omega0 ~ 528 cm^-1 -> 759.7 K
    const C = -2.96;
    const D = -0.174;
    const anharmonic = (temp) => {
      const x = hbarOmega0OverKb / (2 * temp);
      const y = hbarOmega0OverKb / (3 * temp);
      const n3 = x > 60 ? 0 : 1 / (Math.exp(x) - 1);
      const n4 = y > 60 ? 0 : 1 / (Math.exp(y) - 1);
      return C * (1 + 2 * n3) + D * (1 + 3 * n4 + 3 * n4 * n4);
    };
    // Thermal lattice expansion contribution (~ -1.13 cm^-1 from 0 K to 300 K)
    const thermalExpansion = (temp) => {
      const u = 645 / temp; // Si Debye temperature ~645 K
      const occ = u > 60 ? 0 : 1 / (Math.exp(u) - 1);
      return -1.13 * (occ / (1 / (Math.exp(645 / 300) - 1)));
    };
    const shift300 = anharmonic(300) + thermalExpansion(300);
    const shiftT = anharmonic(T) + thermalExpansion(T);
    return Number((520.7 + (shiftT - shift300)).toFixed(2));
  }

  /**
   * Detect the Si substrate peak near targetSi (default 505~538 cm^-1) with sub-pixel
   * Lorentzian/parabolic apex refinement, FWHM estimation, and SNR diagnostics.
   */
  static detectSiCalibrationOffset(matrix, targetSi = 520.7, minShift = 505, maxShift = 538) {
    if (!matrix || !matrix.shiftAxis || !matrix.spectra?.length) {
      return { found: false, detectedShift: null, discreteShift: null, offset: 0, targetSi, fwhm: null, snr: 0 };
    }
    const { shiftAxis } = matrix;
    const summary = this.computeSummarySpectra(matrix, { enabled: false });
    const mean = summary.mean;

    let bestIdx = -1;
    let bestVal = -Infinity;
    let minVal = Infinity;
    const regionIndices = [];
    for (let i = 0; i < shiftAxis.length; i++) {
      const x = shiftAxis[i];
      if (x >= minShift && x <= maxShift) {
        regionIndices.push(i);
        if (mean[i] > bestVal) {
          bestVal = mean[i];
          bestIdx = i;
        }
        if (mean[i] < minVal) minVal = mean[i];
      }
    }
    if (bestIdx < 0 || bestVal - minVal < 5) {
      return { found: false, detectedShift: null, discreteShift: null, offset: 0, targetSi, fwhm: null, snr: 0 };
    }

    // Local linear baseline from edges of +/- 12 cm^-1 window around peak
    const xPeak = shiftAxis[bestIdx];
    const edgeVals = [];
    for (const idx of regionIndices) {
      const dx = Math.abs(shiftAxis[idx] - xPeak);
      if (dx >= 7 && dx <= 15) edgeVals.push(mean[idx]);
    }
    edgeVals.sort((a, b) => a - b);
    const baseline = edgeVals.length ? edgeVals[Math.floor(edgeVals.length * 0.25)] : minVal;
    const netPeak = bestVal - baseline;
    const edgeStd = edgeVals.length > 2
      ? Math.sqrt(edgeVals.reduce((acc, v) => acc + (v - baseline) ** 2, 0) / edgeVals.length)
      : Math.max(1, netPeak * 0.05);
    const snr = Number((netPeak / Math.max(edgeStd, 1e-6)).toFixed(1));

    // Sub-pixel apex refinement using 3-point quadratic interpolation in log-intensity (Gaussian/Lorentzian core)
    let refinedShift = xPeak;
    if (bestIdx > 0 && bestIdx < shiftAxis.length - 1) {
      const x1 = shiftAxis[bestIdx - 1], x2 = shiftAxis[bestIdx], x3 = shiftAxis[bestIdx + 1];
      const y1 = Math.max(1e-6, mean[bestIdx - 1] - baseline);
      const y2 = Math.max(1e-6, mean[bestIdx] - baseline);
      const y3 = Math.max(1e-6, mean[bestIdx + 1] - baseline);
      if (y2 >= y1 && y2 >= y3 && x1 !== x2 && x2 !== x3) {
        // Fit parabola to (x1, y1), (x2, y2), (x3, y3) for non-uniform x spacing
        const d12 = x1 - x2, d13 = x1 - x3, d23 = x2 - x3;
        const denom = d12 * d13 * d23;
        if (Math.abs(denom) > 1e-12) {
          const A = (x3 * (y2 - y1) + x2 * (y1 - y3) + x1 * (y3 - y2)) / denom;
          const B = (x3 * x3 * (y1 - y2) + x2 * x2 * (y3 - y1) + x1 * x1 * (y2 - y3)) / denom;
          if (A < -1e-12) {
            const xVertex = -B / (2 * A);
            const maxStep = Math.max(Math.abs(x2 - x1), Math.abs(x3 - x2));
            if (Math.abs(xVertex - x2) <= maxStep) {
              refinedShift = xVertex;
            }
          }
        }
      }
    }

    // Estimate FWHM via linear interpolation of half-maximum crossings
    const halfLevel = baseline + netPeak * 0.5;
    let leftHalf = null, rightHalf = null;
    for (let i = bestIdx; i > 0; i--) {
      if (mean[i] >= halfLevel && mean[i - 1] <= halfLevel) {
        const frac = (halfLevel - mean[i - 1]) / Math.max(1e-9, mean[i] - mean[i - 1]);
        leftHalf = shiftAxis[i - 1] + frac * (shiftAxis[i] - shiftAxis[i - 1]);
        break;
      }
    }
    for (let i = bestIdx; i < shiftAxis.length - 1; i++) {
      if (mean[i] >= halfLevel && mean[i + 1] <= halfLevel) {
        const frac = (halfLevel - mean[i + 1]) / Math.max(1e-9, mean[i] - mean[i + 1]);
        rightHalf = shiftAxis[i + 1] + frac * (shiftAxis[i] - shiftAxis[i + 1]);
        break;
      }
    }
    const fwhm = (leftHalf !== null && rightHalf !== null)
      ? Number(Math.abs(rightHalf - leftHalf).toFixed(2))
      : null;

    const discreteShift = Number(xPeak.toFixed(2));
    const detectedShift = Number(refinedShift.toFixed(3));
    const offset = Number((targetSi - detectedShift).toFixed(3));
    return { found: true, detectedShift, discreteShift, offset, targetSi, fwhm, snr };
  }

  /**
   * Non-destructively apply a constant wavenumber calibration shift offset (cm^-1).
   */
  static applyShiftOffset(matrix, shiftOffset = 0) {
    if (!matrix || !Number.isFinite(shiftOffset) || Math.abs(shiftOffset) < 1e-6) {
      return matrix;
    }
    const shifted = new Float64Array(matrix.shiftAxis.length);
    for (let i = 0; i < matrix.shiftAxis.length; i++) {
      shifted[i] = matrix.shiftAxis[i] + shiftOffset;
    }
    return {
      ...matrix,
      shiftAxis: shifted,
      shiftMin: shifted[0],
      shiftMax: shifted[shifted.length - 1],
      shiftOffset
    };
  }

  /**
   * Non-destructively subtract background/baseline across every spectrum in a spectral matrix.
   * Supported methods: 'none' | 'custom_const' | 'min_const' | 'percentile_const' | 'linear_ends' | 'poly2_iter'
   */
  static subtractMatrixBaseline(matrix, method = 'none', options = {}) {
    if (!matrix || !method || method === 'none') {
      return { matrix, method: 'none', applied: false, meanSubtracted: 0, baselineMean: null };
    }
    const { shiftAxis, spectra } = matrix;
    const nRows = shiftAxis.length;
    const nSpec = spectra.length;
    const clampZero = Boolean(options.clampZero);
    const customValue = Number.isFinite(Number(options.customValue)) ? Number(options.customValue) : 0;
    const rayEnabled = Boolean(options.rayleighEnabled);
    const rayMin = Number.isFinite(options.rayleighMin) ? options.rayleighMin : -50;
    const rayMax = Number.isFinite(options.rayleighMax) ? options.rayleighMax : 50;

    const activeIdx = [];
    for (let i = 0; i < nRows; i++) {
      const x = shiftAxis[i];
      if (!rayEnabled || x < rayMin || x > rayMax) activeIdx.push(i);
    }
    if (activeIdx.length < 3) {
      return { matrix, method, applied: false, meanSubtracted: 0, baselineMean: null };
    }

    const x0 = shiftAxis[activeIdx[0]];
    const x1 = shiftAxis[activeIdx[activeIdx.length - 1]];
    const xSpan = x1 - x0;
    if (!Number.isFinite(xSpan) || !xSpan) throw new Error('扣背景需要有效的光谱坐标范围');
    const uAll = new Float64Array(nRows);
    for (let i = 0; i < nRows; i++) uAll[i] = (shiftAxis[i] - x0) / xSpan;

    const solve3x3 = (A, b) => {
      const M = A.map((r, i) => [...r, b[i]]);
      for (let col = 0; col < 3; col++) {
        let piv = col;
        for (let r = col + 1; r < 3; r++) {
          if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
        }
        if (Math.abs(M[piv][col]) < 1e-12) return [b[0] / Math.max(1, A[0][0]), 0, 0];
        [M[col], M[piv]] = [M[piv], M[col]];
        const div = M[col][col];
        for (let j = col; j < 4; j++) M[col][j] /= div;
        for (let r = 0; r < 3; r++) {
          if (r === col) continue;
          const f = M[r][col];
          for (let j = col; j < 4; j++) M[r][j] -= f * M[col][j];
        }
      }
      return [M[0][3], M[1][3], M[2][3]];
    };

    const baselineMean = new Float64Array(nRows);
    const outSpectra = new Array(nSpec);
    const totalSub = new PolarisNumerics.Accumulator();
    let totalCount = 0, negative = 0;

    for (let s = 0; s < nSpec; s++) {
      const src = spectra[s];
      const base = new Float64Array(nRows);

      if (method === 'custom_const') {
        base.fill(customValue);
      } else if (method === 'min_const') {
        let minV = Infinity;
        for (const i of activeIdx) if (src[i] < minV) minV = src[i];
        base.fill(Number.isFinite(minV) ? minV : 0);
      } else if (method === 'percentile_const') {
        const vals = activeIdx.map(i => src[i]).sort((a, b) => a - b);
        const pIdx = Math.min(vals.length - 1, Math.max(0, Math.floor(vals.length * 0.05)));
        base.fill(vals[pIdx] || 0);
      } else if (method === 'linear_ends') {
        const edgeN = Math.max(1, Math.floor(activeIdx.length * 0.05));
        // Fit through the actual centres of the two edge bands. Assigning their
        // intensities to the outermost X samples biases even a perfect ramp.
        const median = values => {
          values.sort((a,b) => a-b);
          return values[(values.length-1) >> 1]/2 + values[values.length >> 1]/2;
        };
        const left = activeIdx.slice(0,edgeN), right = activeIdx.slice(-edgeN);
        const xL = median(left.map(i=>shiftAxis[i])), xR = median(right.map(i=>shiftAxis[i]));
        const yL = median(left.map(i=>src[i])), yR = median(right.map(i=>src[i]));
        for (let i = 0; i < nRows; i++) base[i] = yL + (yR-yL) * ((shiftAxis[i]-xL)/(xR-xL));
      } else if (method === 'poly2_iter') {
        // Iterative asymmetric 2nd-order polynomial (ModPoly) for smooth fluorescence background
        const work = activeIdx.map(i => src[i]);
        let coeffs = [0, 0, 0];
        for (let iter = 0; iter < 12; iter++) {
          let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0;
          let t0 = 0, t1 = 0, t2 = 0;
          for (let k = 0; k < activeIdx.length; k++) {
            const u = uAll[activeIdx[k]];
            const u2 = u * u;
            const y = work[k];
            s0 += 1; s1 += u; s2 += u2; s3 += u2 * u; s4 += u2 * u2;
            t0 += y; t1 += u * y; t2 += u2 * y;
          }
          coeffs = solve3x3([[s0, s1, s2], [s1, s2, s3], [s2, s3, s4]], [t0, t1, t2]);
          for (let k = 0; k < activeIdx.length; k++) {
            const u = uAll[activeIdx[k]];
            const fit = coeffs[0] + coeffs[1] * u + coeffs[2] * u * u;
            if (work[k] > fit) work[k] = fit;
          }
        }
        for (let i = 0; i < nRows; i++) {
          const u = uAll[i];
          base[i] = coeffs[0] + coeffs[1] * u + coeffs[2] * u * u;
        }
      } else throw new Error('未知的矩阵扣背景方法');

      const dst = new Float64Array(nRows);
      for (let i = 0; i < nRows; i++) {
        const diff = src[i] - base[i];
        if (!Number.isFinite(diff)) throw new Error('扣背景产生非有限值，请检查输入强度和坐标');
        dst[i] = clampZero ? Math.max(0, diff) : diff;
        baselineMean[i] += base[i] / nSpec;
      }
      for (const i of activeIdx) {
        totalSub.add(base[i]);
        if (src[i] < base[i]) negative++;
        totalCount++;
      }
      outSpectra[s] = dst;
    }

    return {
      matrix: {
        ...matrix,
        spectra: outSpectra,
        baselineMethod: method,
        baselineClampZero: clampZero,
        baselineMean
      },
      method,
      customValue: method === 'custom_const' ? customValue : null,
      clampZero,
      applied: true,
      meanSubtracted: totalCount ? totalSub.value / totalCount : 0,
      negativePercent: totalCount ? 100 * negative / totalCount : null,
      clippedActivePoints: clampZero ? negative : 0,
      baselineMean
    };
  }

  static evalHarmonicFit(coeffs, deg) {
    if (!coeffs) return null;
    const rad = (deg * Math.PI) / 180;
    const y = coeffs.A0 + coeffs.A4 * Math.cos(4 * rad) + coeffs.B4 * Math.sin(4 * rad) + coeffs.A2 * Math.cos(2 * rad) + coeffs.B2 * Math.sin(2 * rad);
    return Math.max(0, y);
  }

  static extractPeakWindow(matrix, windowCfg, polarCfg = {}, fitterClass = null) {
    const { shiftAxis, spectra } = matrix;
    const center = Number(windowCfg.center);
    const halfWidth = Number(windowCfg.halfWidth ?? 5);
    const method = windowCfg.method || 'area_local_bg';
    const xLow = center - halfWidth;
    const xHigh = center + halfWidth;

    const [i0, end] = PolarisNumerics.windowBounds(shiftAxis, xLow, xHigh);
    const iN = end - 1, pointCount = end - i0;
    const mask = polarCfg.spectralMask;
    let reason = '';
    if (!Number.isFinite(center) || !Number.isFinite(halfWidth) || halfWidth <= 0) reason = '窗口参数无效';
    else if (xLow < shiftAxis[0] || xHigh > shiftAxis[shiftAxis.length - 1]) reason = '窗口超出实测横轴范围';
    else if (mask?.enabled && !(mask.min < mask.max)) reason = '光谱屏蔽区间无效';
    else if (mask?.enabled && xHigh >= mask.min && xLow <= mask.max) reason = '窗口与屏蔽区间重叠';
    else if (!['area_raw','area_min_bg','area_local_bg','peak_local_bg'].includes(method)) reason = '未知的峰提取方法';
    else if (pointCount < (method === 'area_raw' ? 2 : 3)) reason = '窗口内有效采样点不足';

    const startAngle = Number.isFinite(Number(polarCfg.startAngle)) ? Number(polarCfg.startAngle) : 0;
    const stepAngle = Number.isFinite(Number(polarCfg.stepAngle)) && Number(polarCfg.stepAngle) > 0 ? Number(polarCfg.stepAngle) : 5;
    const opticalFactor = Number.isFinite(Number(polarCfg.opticalFactor)) && Number(polarCfg.opticalFactor) > 0 ? Number(polarCfg.opticalFactor) : 2;
    const angleOffset = Number.isFinite(Number(polarCfg.angleOffset)) ? Number(polarCfg.angleOffset) : 0;
    const rotationDir = Number(polarCfg.rotationDir) === -1 ? -1 : 1;
    const normalize = Boolean(polarCfg.normalize);
    const selectedGroup = String(polarCfg.selectedGroup || 'mean');

    // A masked shoulder outside the window must never enter its baseline.
    const usable = i => i >= 0 && i < shiftAxis.length &&
      (!mask?.enabled || shiftAxis[i] < mask.min || shiftAxis[i] > mask.max);
    const useLeft = usable(i0 - 1), useRight = usable(iN + 1);
    const x0 = shiftAxis[i0], xN = shiftAxis[iN], dxSpan = xN - x0;
    const rawSeries = [];
    let negativeOvershootCount = 0;
    for (let s = 0; !reason && s < spectra.length; s++) {
      const spec = spectra[s];
      let val = 0;

      const yLeft = useLeft ? 0.5 * spec[i0] + 0.5 * spec[i0 - 1] : spec[i0];
      const yRight = useRight ? 0.5 * spec[iN] + 0.5 * spec[iN + 1] : spec[iN];

      let minWindowY = Infinity;
      if (method === 'area_min_bg') {
        minWindowY = Math.min(yLeft, yRight);
        for (let idx = i0; idx < end; idx++) {
          if (spec[idx] < minWindowY) minWindowY = spec[idx];
        }
      }

      const bgAt = (x) => {
        if (method === 'area_raw') return 0;
        if (method === 'area_min_bg') return minWindowY;
        const t = (x - x0) / dxSpan;
        return yLeft + t * (yRight - yLeft);
      };

      if (method === 'peak_local_bg') {
        let maxNet = -Infinity;
        for (let idx = i0; idx < end; idx++) {
          const net = spec[idx] - bgAt(shiftAxis[idx]);
          if (net > maxNet) maxNet = net;
        }
        if (maxNet < 0) {
          negativeOvershootCount++;
          val = 0;
        } else {
          val = maxNet;
        }
      } else {
        const area = new PolarisNumerics.Accumulator();
        const positive = method === 'area_local_bg' ? new PolarisNumerics.Accumulator() : null;
        let left = spec[i0] - bgAt(x0);
        for (let i = i0 + 1; i < end; i++) {
          const dx = shiftAxis[i] - shiftAxis[i - 1];
          const right = spec[i] - bgAt(shiftAxis[i]);
          area.trapezoid(dx, left, right);
          if (positive) positive.trapezoid(dx, Math.max(0, left), Math.max(0, right));
          left = right;
        }
        val = area.value;
        if (positive && val < 0) {
          negativeOvershootCount++;
          val = positive.value;
        }
      }

      if (!Number.isFinite(val)) {
        reason = '窗口计算超出可表示数值范围';
        rawSeries.length = 0;
        break;
      }
      const mechAngle = startAngle + s * stepAngle;
      const rawOpticalAngle = mechAngle * opticalFactor;
      const rawRel = s * stepAngle * opticalFactor;
      const opticalAngle = rotationDir * rawOpticalAngle + angleOffset;
      const wrappedAngle = this.wrapOpticalAngle(opticalAngle);
      const cycleAngle = (rawRel > 1e-6 && Math.abs(rawRel % 360) < 1e-6 && Math.abs(angleOffset) < 1e-6 && rotationDir === 1) ? 360 : wrappedAngle;

      rawSeries.push({
        index: s + 1,
        mechAngle,
        rawOpticalAngle: rotationDir * rawOpticalAngle,
        opticalAngle,
        rawRel,
        wrappedAngle,
        cycleAngle,
        y: val
      });
    }

    // Build 360° groups: independent cycles (0~360, 360~720, ...) plus the 180~540° middle cross-group when span >= 540°
    const maxRel = rawSeries.length > 0 ? rawSeries[rawSeries.length - 1].rawRel : 0;
    const indepCount = Math.min(Math.max(1, rawSeries.length), this.independentCycleCount(maxRel));
    for (const point of rawSeries) point.cycleIndex = this.independentCycleIndex(point.rawRel, indepCount);
    const sliceWindow = (cycleIndex, label, startRel, endRel, isOverlap = false) => {
      const pts = rawSeries
        .filter(pt => pt.rawRel >= startRel - 1e-6 && pt.rawRel <= endRel + 1e-6)
        .map(pt => {
          const sliceProgress = pt.rawRel - startRel;
          const cycAngle = (!isOverlap && Math.abs(angleOffset) < 1e-6 && rotationDir === 1) ? sliceProgress : pt.wrappedAngle;
          return {
            ...pt,
            sliceProgress,
            wrappedAngle: pt.wrappedAngle,
            cycleAngle: cycAngle
          };
        });

      const aggregateUniqueAngles = points => {
        const buckets = new Map();
        for (const pt of points) {
          const key = pt.wrappedAngle;
          if (!buckets.has(key)) buckets.set(key, { angle: pt.wrappedAngle, count: 0, sum: new PolarisNumerics.Accumulator() });
          const bucket = buckets.get(key);
          bucket.count++;
          bucket.sum.add(pt.y);
        }
        return [...buckets.values()]
          .sort((a, b) => a.angle - b.angle)
          .map(b => ({ angle: b.angle, y: b.sum.value / b.count }));
      };
      const uniquePoints = aggregateUniqueAngles(pts);
      // The closing endpoint may be drawn in both groups, but only one independent group uses it.
      const analysisPoints = isOverlap ? uniquePoints
        : aggregateUniqueAngles(pts.filter(pt => pt.cycleIndex === cycleIndex));

      let closingRawY = null;
      if (!isOverlap && Math.abs(angleOffset) < 1e-6 && rotationDir === 1) {
        const endPt = pts.find(p => Math.abs(p.sliceProgress - 360) <= 1e-6);
        if (endPt) closingRawY = endPt.y;
      }

      return { cycleIndex, label, startRel, endRel, isOverlap, points: pts, uniquePoints, analysisPoints, closingRawY };
    };

    const cycles = [];
    for (let c = 1; c <= indepCount; c++) {
      const a0 = (c - 1) * 360;
      const a1 = c * 360;
      cycles.push(sliceWindow(c, `第 ${c} 组 (${a0}°~${a1}°)`, a0, a1, false));
    }
    if (maxRel >= 540 - 1e-6) {
      cycles.push(sliceWindow(cycles.length + 1, `第 ${cycles.length + 1} 组 (180°~540° 跨组)`, 180, 540, true));
    }

    const computeGroupMean = (targetCycles, includeShared = false) => {
      const buckets = new Map();
      for (const cyc of targetCycles) {
        for (const up of includeShared ? cyc.uniquePoints : cyc.analysisPoints) {
          const key = up.angle;
          if (!buckets.has(key)) buckets.set(key, { angle: up.angle, values: [] });
          buckets.get(key).values.push(up.y);
        }
      }
      return [...buckets.values()]
        .sort((a, b) => a.angle - b.angle)
        .map(b => {
          const n = b.values.length;
          const total = new PolarisNumerics.Accumulator();
          for (const value of b.values) total.add(value);
          const meanVal = total.value / n;
          const variance = n > 1
            ? b.values.reduce((acc, v) => acc + (v - meanVal) * (v - meanVal), 0) / (n - 1)
            : 0;
          return { angle: b.angle, y: meanVal, sd: Math.sqrt(variance), n };
        });
    };

    const indepCycles = cycles.filter(c => !c.isOverlap);
    const meanCycle = computeGroupMean(indepCycles.length > 0 ? indepCycles : cycles);
    const meanAll3Cycle = computeGroupMean(cycles, true);

    // Compute Pearson correlation r and decay ratio (G2 / G1) between independent Cycle 1 and Cycle 2
    let cycleCoherence = null;
    let decayRatioPercent = null;
    if (indepCycles.length >= 2) {
      const c1 = indepCycles[0].analysisPoints;
      const c2 = new Map(indepCycles[1].analysisPoints.map(p => [p.angle, p]));
      const pairs = [];
      for (const p1 of c1) {
        const p2 = c2.get(p1.angle);
        if (p2) pairs.push([p1.y, p2.y]);
      }
      if (pairs.length >= 6) {
        const mx = pairs.reduce((s, v) => s + v[0], 0) / pairs.length;
        const my = pairs.reduce((s, v) => s + v[1], 0) / pairs.length;
        if (mx > 0) {
          decayRatioPercent = (my / mx) * 100;
        }
        let num = 0, dx2 = 0, dy2 = 0;
        for (const [x, y] of pairs) {
          num += (x - mx) * (y - my);
          dx2 += (x - mx) * (x - mx);
          dy2 += (y - my) * (y - my);
        }
        const denom = Math.sqrt(dx2) * Math.sqrt(dy2);
        if (denom > 0) cycleCoherence = Math.max(-1, Math.min(1, num / denom));
      }
    }

    const maxRawY = rawSeries.reduce((max, pt) => Math.max(max, pt.y), 0);
    const normFactor = normalize && maxRawY > 0 ? maxRawY : 1;

    const normalizedSeries = rawSeries.map(p => ({ ...p, yNorm: p.y / normFactor }));
    const normalizedMean = meanCycle.map(p => ({ ...p, yNorm: p.y / normFactor, sdNorm: p.sd / normFactor }));
    const normalizedMeanAll = meanAll3Cycle.map(p => ({ ...p, yNorm: p.y / normFactor, sdNorm: p.sd / normFactor }));
    const normalizedCycles = cycles.map(c => ({
      ...c,
      points: c.points.map(p => ({ ...p, yNorm: p.y / normFactor })),
      uniquePoints: c.uniquePoints.map(p => ({ ...p, yNorm: p.y / normFactor, sd: 0, sdNorm: 0, n: 1 })),
      closingNormY: c.closingRawY !== null ? c.closingRawY / normFactor : null
    }));

    // Choose active points for display & harmonic fitting based on selectedGroup
    let activePoints = normalizedMean;
    let activeGroupLabel = indepCycles.length > 1 ? `独立周期均值 (${indepCycles.length}组)` : '第 1 组';
    let closingYNorm = activePoints[0]?.yNorm ?? 0;
    if (selectedGroup === 'mean3') {
      activePoints = normalizedMeanAll;
      activeGroupLabel = `三组均值 (${normalizedCycles.length}组)`;
      closingYNorm = activePoints[0]?.yNorm ?? 0;
    } else if (selectedGroup === 'all') {
      activePoints = normalizedMeanAll;
      activeGroupLabel = `全部组叠加 (${normalizedCycles.length}组)`;
      closingYNorm = activePoints[0]?.yNorm ?? 0;
    } else if (selectedGroup !== 'mean') {
      const targetIdx = Number(selectedGroup);
      const foundCycle = normalizedCycles.find(c => c.cycleIndex === targetIdx);
      if (foundCycle && foundCycle.uniquePoints.length > 0) {
        activePoints = foundCycle.uniquePoints;
        activeGroupLabel = foundCycle.label;
        closingYNorm = foundCycle.closingNormY ?? (activePoints[0]?.yNorm ?? 0);
      }
    }

    let fit = null;
    let fitFailureReason = '';
    const fitInput = activePoints.map(p => ({ angle: p.angle, y: p.yNorm }));
    const Fitter = fitterClass || (typeof MalusFitter !== 'undefined' ? MalusFitter : null);
    if (Fitter && fitInput.length >= 6) {
      const fitRes = Fitter.fitMalusLaw(fitInput);
      if (!fitRes) fitFailureReason = Fitter.lastFailureReason || '';
      if (fitRes && fitRes.params && fitRes.params.coeffs) {
        const { A0, A4, B4, A2, B2 } = fitRes.params.coeffs;
        const curve = [];
        for (let deg = 0; deg <= 360; deg += 2) {
          const rad = (deg * Math.PI) / 180;
          const yHat = A0 + A4 * Math.cos(4 * rad) + B4 * Math.sin(4 * rad) + A2 * Math.cos(2 * rad) + B2 * Math.sin(2 * rad);
          curve.push({ angle: deg, y: Math.max(0, yHat) });
        }
        const c2Amp = Math.hypot(A2, B2);
        const c4Amp = Math.hypot(A4, B4);
        const totalHarm = c2Amp + c4Amp;
        const c2Share = totalHarm > 0 ? (c2Amp / totalHarm) * 100 : 0;
        const c4Share = totalHarm > 0 ? (c4Amp / totalHarm) * 100 : 0;
        const symmetryLabel = c2Share >= 55
          ? `2-lobe 主导 (${c2Share.toFixed(0)}%)`
          : c4Share >= 55
            ? `4-lobe 主导 (${c4Share.toFixed(0)}%)`
            : `混合对称 (C2 ${c2Share.toFixed(0)}% / C4 ${c4Share.toFixed(0)}%)`;

        fit = {
          params: fitRes.params,
          curve,
          c2Amp,
          c4Amp,
          c2Share,
          c4Share,
          symmetryLabel
        };
      }
    }

    const ys = activePoints.map(p => p.yNorm);
    const yMin = ys.length ? ys.reduce((lo, y) => Math.min(lo, y), Infinity) : null;
    const yMax = ys.length ? ys.reduce((hi, y) => Math.max(hi, y), -Infinity) : null;
    const fitMax = fit ? fit.params.fitMaxIntensity : yMax;
    const fitMin = fit ? fit.params.fitMinIntensity : yMin;
    const er = fitMin > 0 && fitMax >= fitMin ? fitMax / fitMin : null;
    const dolpPct = fitMin !== null && fitMin >= 0 && fitMax + fitMin > 0 ? ((fitMax - fitMin) / (fitMax + fitMin)) * 100 : null;

    // 离散实测极值角度（仅供参考，定量分析以谐波拟合主值 thetaMax 为准）
    let measuredThetaMax = null;
    let measuredThetaMin = null;
    if (activePoints.length > 0) {
      let bestMaxPt = activePoints[0];
      let bestMinPt = activePoints[0];
      for (let i = 1; i < activePoints.length; i++) {
        if (activePoints[i].y > bestMaxPt.y) bestMaxPt = activePoints[i];
        if (activePoints[i].y < bestMinPt.y) bestMinPt = activePoints[i];
      }
      measuredThetaMax = Number((((bestMaxPt.angle % 360) + 360) % 360).toFixed(1));
      measuredThetaMin = Number((((bestMinPt.angle % 360) + 360) % 360).toFixed(1));
    }

    return {
      window: { ...windowCfg, xLow, xHigh, pointCount, valid: !reason, reason },
      rawSeries: normalizedSeries,
      cycles: normalizedCycles,
      meanCycle: normalizedMean,
      activePoints,
      closingYNorm,
      selectedGroup,
      activeGroupLabel,
      fit,
      fitFailureReason,
      stats: {
        yMin,
        yMax,
        fitMax,
        fitMin,
        normFactor,
        extinctionRatio: er !== null && Number.isFinite(er) ? er : null,
        rSquaredPercent: fit ? fit.params.rSquared * 100 : null,
        rmse: fit ? Number(fit.params.rmse) : null,
        thetaMax: fit ? Number(fit.params.thetaMax) : null,
        thetaMin: fit ? Number(fit.params.thetaMin) : null,
        measuredThetaMax,
        measuredThetaMin,
        dolpPercent: dolpPct !== null && Number.isFinite(dolpPct) ? dolpPct : null,
        cycleCoherence: Number.isFinite(cycleCoherence) ? cycleCoherence : null,
        decayRatioPercent: Number.isFinite(decayRatioPercent) ? decayRatioPercent : null,
        symmetryLabel: fit ? fit.symmetryLabel : '未拟合',
        negativeOvershootCount
      }
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { RamanEngine };
}
