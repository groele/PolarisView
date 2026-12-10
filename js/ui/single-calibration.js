/**
 * single-calibration.js
 * 单通道偏振零位角矫正控制器：
 * - 统一管理 #singleAngleOffset / #singleRangeAngleOffset / 预设按钮与拟合 θ0 一键归零
 * - 在独立周期切片后安全施加角度偏置并保持单调排序
 */
class SingleCalibrationController {
  constructor(app) {
    this.app = app;
  }

  bindEvents() {
    const inp = document.getElementById('singleAngleOffset');
    const range = document.getElementById('singleRangeAngleOffset');
    range?.addEventListener('input', (e) => this.setAngleOffset(parseFloat(e.target.value)));
    inp?.addEventListener('change', (e) => this.setAngleOffset(parseFloat(e.target.value)));
    document.querySelectorAll('[data-single-angle-preset]').forEach(btn => {
      btn.addEventListener('click', () => this.setAngleOffset(parseFloat(btn.dataset.singleAnglePreset)));
    });
    document.getElementById('btnSingleZeroToFit')?.addEventListener('click', () => this.zeroToFitAxis());
  }

  getAngleOffset() {
    const val = parseFloat(document.getElementById('singleAngleOffset')?.value);
    return Number.isFinite(val) ? val : 0;
  }

  setAngleOffset(rawDeg) {
    let val = Number.isFinite(rawDeg) ? rawDeg : 0;
    if (val > 180) val = ((val + 180) % 360) - 180;
    if (val < -180) val = ((((val + 180) % 360) + 360) % 360) - 180;
    val = Number(val.toFixed(1));
    const inp = document.getElementById('singleAngleOffset');
    const range = document.getElementById('singleRangeAngleOffset');
    if (inp) inp.value = String(val);
    if (range) range.value = String(val);
    document.querySelectorAll('[data-single-angle-preset]').forEach(btn => {
      const p = parseFloat(btn.dataset.singleAnglePreset);
      btn.classList.toggle('active', Math.abs(p - val) < 0.05);
    });
    if (this.app.currentRawPoints?.length) this.app.processAndRender();
  }

  zeroToFitAxis() {
    const theta0 = parseFloat(this.app.parsedState?.fitResult?.params?.theta0);
    if (!Number.isFinite(theta0)) return;
    const cur = this.getAngleOffset();
    let next = cur - theta0;
    next = ((((next + 180) % 360) + 360) % 360) - 180;
    if (next <= -180) next += 360;
    this.setAngleOffset(Number(next.toFixed(1)));
  }

  applyOffsetToGroups(groups) {
    const angleOffset = this.getAngleOffset();
    if (Math.abs(angleOffset) <= 1e-9) return angleOffset;
    groups.forEach(g => {
      g.points = g.points.map(p => ({
        ...p,
        originalAngle: Number.isFinite(p.originalAngle) ? p.originalAngle + angleOffset : p.originalAngle,
        relAngle: Number((((p.relAngle + angleOffset) % 360) + 360) % 360)
      })).sort((a, b) => a.relAngle - b.relAngle);
    });
    return angleOffset;
  }
}

if (typeof window !== 'undefined') {
  window.SingleCalibrationController = SingleCalibrationController;
}
