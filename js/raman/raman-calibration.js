/**
 * raman-calibration.js
 * Raman / PL 仪器校准控制器：
 * - 温度感知 Si 基底亚像素波数校准 (1.65 K / 4.2 K / 77 K / 300 K / 自定义)
 * - 偏振零位角矫正 Δθ (-180° ~ +180°) 与一键以当前选中峰 θmax 归零
 */
class RamanCalibrationController {
  constructor(studio) {
    this.studio = studio;
    this.lastSiCalibInfo = null;
  }

  bindEvents() {
    // 1. 温度模型与目标参考波数联动
    document.getElementById('ramanSelectSiTemp')?.addEventListener('change', (e) => {
      const val = e.target.value;
      const targetEl = document.getElementById('ramanInputSiTarget');
      if (val !== 'custom' && targetEl) {
        const refShift = RamanEngine.getSiliconReferenceShift(Number(val));
        targetEl.value = String(refShift);
      }
      this.studio.savePreferences();
      if (this.studio.rawMatrix && this.studio.getAxisSpec().supportsSiCalib &&
          (this.lastSiCalibInfo || document.getElementById('ramanChkAutoSiCalib')?.checked)) {
        this.runSiCalibration({ silent: true });
      }
    });

    document.getElementById('ramanInputSiTarget')?.addEventListener('change', () => {
      const sel = document.getElementById('ramanSelectSiTemp');
      if (sel) sel.value = 'custom';
      this.studio.savePreferences();
      if (this.studio.rawMatrix && this.studio.getAxisSpec().supportsSiCalib &&
          (this.lastSiCalibInfo || document.getElementById('ramanChkAutoSiCalib')?.checked)) {
        this.runSiCalibration({ silent: true });
      }
    });

    document.getElementById('ramanChkAutoSiCalib')?.addEventListener('change', (e) => {
      this.studio.savePreferences();
      if (e.target.checked && this.studio.rawMatrix && this.studio.getAxisSpec().supportsSiCalib) {
        this.runSiCalibration({ silent: false });
      }
    });

    // 2. Si 亚像素波数校准与归零
    document.getElementById('ramanBtnCalibSi')?.addEventListener('click', () => this.runSiCalibration());
    document.getElementById('ramanBtnResetShift')?.addEventListener('click', () => this.resetShiftOffset());

    // 3. 偏振零位角矫正 Δθ 快捷栏联动
    document.getElementById('ramanRangeAngleOffset')?.addEventListener('input', (e) => {
      this.setAngleOffset(Number(e.target.value));
    });
    document.getElementById('ramanQuickAngleOffset')?.addEventListener('change', (e) => {
      this.setAngleOffset(Number(e.target.value));
    });
    document.getElementById('ramanBtnAngleMinus')?.addEventListener('click', () => {
      const cur = Number(document.getElementById('ramanInputAngleOffset')?.value) || 0;
      this.setAngleOffset(cur - 1);
    });
    document.getElementById('ramanBtnAnglePlus')?.addEventListener('click', () => {
      const cur = Number(document.getElementById('ramanInputAngleOffset')?.value) || 0;
      this.setAngleOffset(cur + 1);
    });
    document.querySelectorAll('[data-raman-angle-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.setAngleOffset(Number(btn.dataset.ramanAnglePreset));
      });
    });
    document.getElementById('ramanBtnZeroToPeak')?.addEventListener('click', () => this.zeroToActivePeak());
  }

  runSiCalibration(options = {}) {
    const { silent = false, deferRender = false } = options || {};
    const s = this.studio;
    if (!s.rawMatrix || (s.spectralMode && s.spectralMode !== 'raman_cm')) return false;
    const targetSi = Number(document.getElementById('ramanInputSiTarget')?.value) || 524.84;
    const tempPreset = document.getElementById('ramanSelectSiTemp')?.value || '1.65';
    const res = RamanEngine.detectSiCalibrationOffset(s.rawMatrix, targetSi);
    if (!res.found) {
      const message = `Si 校准未应用（${res.reason}），保留原偏移量 ${s.lastShiftOffset || 0} cm⁻¹`;
      if (!silent) s.showToast(message, true);
      const statusEl = document.getElementById('ramanSiCalibStatus');
      if (statusEl) statusEl.textContent = message;
      return false;
    }
    const prevOffset = s.lastShiftOffset || 0;
    const delta = res.offset - prevOffset;
    document.getElementById('ramanInputShiftOffset').value = res.offset;
    s.lastShiftOffset = res.offset;
    this.lastSiCalibInfo = {
      tempPreset,
      targetSi,
      detectedShift: res.detectedShift,
      discreteShift: res.discreteShift,
      offset: res.offset,
      fwhm: res.fwhm,
      snr: res.snr, flankRms: res.flankRms, method: res.method,
      flankPointsPerSide: res.flankPointsPerSide,
      calibratedAt: new Date().toISOString()
    };
    s.lastSiCalibInfo = this.lastSiCalibInfo;

    for (const w of s.windows) {
      w.center += delta;
      s.syncAutoWindowName(w);
    }

    const statusEl = document.getElementById('ramanSiCalibStatus');
    const fwhmText = res.fwhm !== null ? ` · FWHM ${res.fwhm?.toFixed(2) ?? '—'} cm⁻¹` : '';
    const heatWarn = (Number(tempPreset) <= 10 && res.fwhm !== null && res.fwhm > 4.5)
      ? ' ⚠ 峰宽偏宽，请检查激光加热或对焦'
      : '';
    if (statusEl) {
      statusEl.textContent = `亚像素检出 ${res.detectedShift?.toFixed(3) ?? '—'} cm⁻¹ (离散 ${res.discreteShift?.toFixed(3) ?? '—'}) → ${targetSi} cm⁻¹ · Δω = ${res.offset >= 0 ? '+' : ''}${res.offset?.toFixed(3) ?? '—'} cm⁻¹${fwhmText} · 峰高/侧带残差 RMS ${res.snr?.toFixed(1) ?? '—'}${heatWarn}`;
    }
    if (!deferRender) {
      s.savePreferences();
      s.recomputeAndRender();
      if (!silent) s.showToast(`Si 亚像素校准：${res.detectedShift?.toFixed(3) ?? '—'} → ${targetSi} cm⁻¹ (Δω = ${res.offset >= 0 ? '+' : ''}${res.offset?.toFixed(3) ?? '—'} cm⁻¹)`);
    }
    return true;
  }

  resetShiftOffset() {
    const s = this.studio;
    const prevOffset = s.lastShiftOffset || 0;
    document.getElementById('ramanInputShiftOffset').value = 0;
    s.lastShiftOffset = 0;
    this.lastSiCalibInfo = null;
    s.lastSiCalibInfo = null;
    if (Math.abs(prevOffset) > 1e-6) {
      for (const w of s.windows) {
        w.center -= prevOffset;
        s.syncAutoWindowName(w);
      }
    }
    const statusEl = document.getElementById('ramanSiCalibStatus');
    if (statusEl) statusEl.textContent = '已归零：当前未施加波数校准偏移';
    s.savePreferences();
    s.recomputeAndRender();
    s.showToast('已重置波数校准偏移为 0');
  }

  syncAngleOffsetControls(deg) {
    const val = Number.isFinite(deg) ? Number(Math.max(-180, Math.min(180, deg)).toFixed(1)) : 0;
    const inp = document.getElementById('ramanInputAngleOffset');
    const quick = document.getElementById('ramanQuickAngleOffset');
    const range = document.getElementById('ramanRangeAngleOffset');
    if (inp) inp.value = String(val);
    if (quick) quick.value = String(val);
    if (range) range.value = String(val);
    document.querySelectorAll('[data-raman-angle-preset]').forEach(btn => {
      const p = Number(btn.dataset.ramanAnglePreset);
      btn.classList.toggle('active', Math.abs(p - val) < 0.05);
    });
    return val;
  }

  setAngleOffset(rawDeg, { recompute = true } = {}) {
    let val = Number.isFinite(rawDeg) ? rawDeg : 0;
    if (val > 180) val = ((val + 180) % 360) - 180;
    if (val < -180) val = ((((val + 180) % 360) + 360) % 360) - 180;
    this.syncAngleOffsetControls(val);
    this.studio.updateParamSummaryBadge();
    this.studio.savePreferences();
    if (recompute) this.studio.recomputeAndRender();
  }

  zeroToActivePeak() {
    const s = this.studio;
    const active = s.getActiveWindow();
    const target = s.extractedList?.find(e => e.win.id === active?.id) || s.extractedList?.[0];
    const thetaMax = target?.result?.stats?.thetaMax;
    if (!Number.isFinite(thetaMax)) {
      s.showToast('请先载入光谱并完成拟合后再执行主轴归零。', true);
      return;
    }
    const cur = Number(document.getElementById('ramanInputAngleOffset')?.value) || 0;
    let next = cur - thetaMax;
    next = ((((next + 180) % 360) + 360) % 360) - 180;
    if (next <= -180) next += 360;
    next = Number(next.toFixed(1));
    this.setAngleOffset(next);
    s.showToast(`已将 ${target.win.name} 主轴归零（Δθ = ${next >= 0 ? '+' : ''}${next.toFixed(1)}°）`);
  }
}

if (typeof window !== 'undefined') {
  window.RamanCalibrationController = RamanCalibrationController;
}
