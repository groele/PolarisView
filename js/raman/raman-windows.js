/**
 * raman-windows.js
 * Raman / PL 峰位窗口与汇总表管理器：
 * - 自动寻峰、新增/删除/命名同步、预设存取
 * - 快捷微调条、侧栏峰位窗口列表与定量参数汇总表渲染
 */
class RamanWindowManager {
  constructor(studio) {
    this.studio = studio;
  }

  getActiveWindow() {
    const s = this.studio;
    return s.windows.find(w => w.id === s.activeWindowId) || s.windows[0] || null;
  }

  autoPopulatePeaks(maxPeaks = 3) {
    const s = this.studio;
    if (!s.matrix) return;
    const spec = s.getAxisSpec();
    const rayleighCfg = s.getRayleighConfig();
    s.ensurePreprocessed(rayleighCfg);
    const summary = s.summary;
    const peaks = RamanEngine.findTopPeaks(s.matrix.shiftAxis, summary.mean, {
      rayleighCfg,
      maxPeaks,
      minDistance: spec.minPeakDistance,
      prominenceSpan: spec.prominenceSpan
    });
    s.windows = [];
    s.nextWinId = 1;
    if (peaks.length === 0) {
      const mid = Number(((s.matrix.shiftMin + s.matrix.shiftMax) / 2).toFixed(spec.decimals));
      this.addWindow(mid, spec.defaultHalfWidth);
    } else {
      for (const p of peaks) this.addWindow(Number(p.center.toFixed(spec.decimals + 1)), spec.defaultHalfWidth);
    }
  }

  suggestNextCenter() {
    const s = this.studio;
    const spec = s.getAxisSpec();
    const rayleigh = s.getRayleighConfig();
    const fallback = (s.matrix.shiftMin + s.matrix.shiftMax) / 2;
    const summary = s.summary || RamanEngine.computeSummarySpectra(s.matrix, rayleigh);
    const peaks = RamanEngine.findTopPeaks(s.matrix.shiftAxis, summary.mean, {
      rayleighCfg: rayleigh,
      maxPeaks: 10,
      minDistance: spec.minPeakDistance * 0.8,
      prominenceSpan: spec.prominenceSpan
    });
    for (const p of peaks) {
      if (s.windows.every(w => Math.abs(w.center - p.center) > spec.minPeakDistance * 0.65)) {
        return Number(p.center.toFixed(spec.decimals + 1));
      }
    }
    return Number(fallback.toFixed(spec.decimals));
  }

  sortWindowsByAxis() {
    const s = this.studio;
    if (!Array.isArray(s.windows) || s.windows.length < 2) return;
    s.windows.sort((a, b) => {
      const ca = Number(a.center);
      const cb = Number(b.center);
      if (Number.isFinite(ca) && Number.isFinite(cb) && ca !== cb) return ca - cb;
      return String(a.id).localeCompare(String(b.id));
    });
  }

  addWindow(center, halfWidth = null, customName = null, method = 'area_local_bg', enabled = true, color = null) {
    const s = this.studio;
    const spec = s.getAxisSpec();
    const hw = halfWidth !== null && halfWidth !== undefined ? Number(halfWidth) : spec.defaultHalfWidth;
    const id = `win_${s.nextWinId++}`;
    const resolvedColor = color || RamanEngine.DEFAULT_PALETTE[(s.windows.length) % RamanEngine.DEFAULT_PALETTE.length];
    const isCustom = Boolean(customName && String(customName).trim());
    const winObj = {
      id,
      name: isCustom ? String(customName).trim() : `${Number(center).toFixed(spec.decimals)} ${spec.unit}`,
      customNamed: isCustom,
      center: Number(center),
      halfWidth: Math.max(spec.minHalfWidth, hw),
      method,
      enabled,
      color: resolvedColor
    };
    s.windows.push(winObj);
    this.sortWindowsByAxis();
    s.activeWindowId = id;
    return winObj;
  }

  replaceWindows(windows, activeIndex = 0) {
    const s = this.studio;
    s.windows = [];
    s.nextWinId = 1;
    s.activeWindowId = null;
    const createdList = [];
    for (const item of windows) {
      const created = this.addWindow(item.center, item.halfWidth, item.customNamed ? item.name : null,
        item.method, item.enabled !== false, item.color || null);
      // Unit conversion can create a valid width below the current interactive slider's minimum.
      created.halfWidth = item.halfWidth;
      createdList.push(created);
    }
    this.sortWindowsByAxis();
    s.activeWindowId = createdList[activeIndex]?.id || s.windows[0]?.id || null;
  }

  syncAutoWindowName(win) {
    if (win && !win.customNamed) {
      const spec = this.studio.getAxisSpec();
      win.name = `${Number(win.center).toFixed(spec.decimals)} ${spec.unit}`;
    }
  }

  saveWindowPreset() {
    const s = this.studio;
    if (!s.windows || s.windows.length === 0) {
      s.showToast('当前没有可保存的峰位窗口');
      return;
    }
    const payload = s.windows.map(({ name, customNamed, center, halfWidth, method, enabled, color }) => ({
      name, customNamed: Boolean(customNamed), center, halfWidth, method, enabled, color
    }));
    try {
      localStorage.setItem('pv10.raman.windows', JSON.stringify({ spectralMode: s.spectralMode, windows: payload }));
    } catch (error) {
      s.showToast('峰位预设保存失败：' + error.message, true);
      return;
    }
    s.showToast(`已保存 ${payload.length} 个峰位窗口为默认预设`);
  }

  loadWindowPreset() {
    const s = this.studio;
    if (!s.matrix) return;
    try {
      const raw = localStorage.getItem('pv10.raman.windows');
      if (!raw) {
        s.showToast('尚未保存过峰位预设');
        return;
      }
      const preset = JSON.parse(raw);
      const list = Array.isArray(preset) ? preset : preset?.windows;
      window.ProjectArchive.validateWindows(list);
      if (!Array.isArray(preset) && preset.spectralMode !== s.spectralMode) {
        throw new Error('峰位预设的横轴单位与当前数据不同。');
      }
      if (Array.isArray(preset) && !window.confirm('旧预设未记录单位，请确认其峰位使用当前横轴单位 ' + s.getAxisSpec().unit + '。')) return;
      if (!Array.isArray(list) || list.length === 0) {
        s.showToast('已保存的峰位预设为空');
        return;
      }
      this.replaceWindows(list);
      s.recomputeAndRender();
      s.showToast(`已载入 ${s.windows.length} 个预设峰位窗口`);
    } catch (error) {
      s.showToast('读取峰位预设失败：' + error.message, true);
    }
  }

  formatEr(stats) {
    if (stats.extinctionRatio !== null && Number.isFinite(stats.extinctionRatio)) {
      return stats.extinctionRatio > 999 ? '>999' : stats.extinctionRatio.toFixed(1);
    }
    return '--';
  }

  updateQuickBar() {
    const s = this.studio;
    const bar = document.getElementById('ramanQuickBar');
    const active = this.getActiveWindow();
    if (!s.matrix || !active) {
      bar.style.display = 'none';
      return;
    }
    const spec = s.getAxisSpec();
    bar.style.display = 'flex';
    document.getElementById('ramanQuickDot').style.background = active.color;
    document.getElementById('ramanQuickName').textContent = active.name;

    const rayleigh = s.getRayleighConfig();
    const minShift = rayleigh.enabled && spec.kind === 'raman' ? Math.max(s.matrix.shiftMin, rayleigh.max) : s.matrix.shiftMin;
    const centerSlider = document.getElementById('ramanRangeQuickCenter');
    centerSlider.min = String(Number(minShift.toFixed(spec.decimals)));
    centerSlider.max = String(Number(s.matrix.shiftMax.toFixed(spec.decimals)));
    centerSlider.step = String(spec.centerFineStep);
    centerSlider.value = String(active.center);
    const companion = RamanEngine.formatCompanionUnit(active.center, spec.id);
    const centerInput = document.getElementById('ramanInputQuickCenter');
    if (centerInput) {
      centerInput.step = String(spec.centerFineStep);
      centerInput.min = String(Number(s.matrix.shiftMin.toFixed(spec.decimals + 1)));
      centerInput.max = String(Number(s.matrix.shiftMax.toFixed(spec.decimals + 1)));
      if (document.activeElement !== centerInput) {
        centerInput.value = s.formatAxisNum(active.center);
      }
    }
    document.getElementById('ramanLblQuickCenter').textContent = companion
      ? `${spec.unit} (${companion})`
      : spec.unit;

    const hwSlider = document.getElementById('ramanRangeQuickHw');
    hwSlider.min = String(spec.minHalfWidth);
    hwSlider.max = String(spec.maxSliderHw);
    hwSlider.step = String(spec.hwStep);
    hwSlider.value = String(Math.min(spec.maxSliderHw, active.halfWidth));
    const hwInput = document.getElementById('ramanInputQuickHw');
    if (hwInput) {
      hwInput.min = String(spec.minHalfWidth);
      hwInput.step = String(spec.hwStep);
      if (document.activeElement !== hwInput) {
        hwInput.value = s.formatAxisNum(active.halfWidth, true);
      }
    }
    const hwLocked = Boolean(s.hwLocked);
    hwSlider.disabled = hwLocked;
    if (hwInput) hwInput.disabled = hwLocked;
    const hwMinus = document.getElementById('ramanBtnHwMinus');
    const hwPlus = document.getElementById('ramanBtnHwPlus');
    if (hwMinus) hwMinus.disabled = hwLocked;
    if (hwPlus) hwPlus.disabled = hwLocked;
    const lockBtn = document.getElementById('ramanBtnLockHw');
    if (lockBtn) {
      lockBtn.setAttribute('aria-pressed', String(hwLocked));
      lockBtn.classList.toggle('raman-active-toggle', hwLocked);
      lockBtn.textContent = hwLocked ? '已锁定 🔒' : '锁定缝宽';
    }
    document.getElementById('ramanLblQuickHw').textContent = spec.unit;
  }

  renderWindowList() {
    const s = this.studio;
    const container = document.getElementById('ramanWindowList');
    if (s.windows.length === 0) {
      container.innerHTML = '<div style="font-size:0.74rem;color:var(--text-muted);">暂无窗口，请点击“+ 添加”</div>';
      return;
    }

    const spec = s.getAxisSpec();
    container.innerHTML = '';
    s.windows.forEach((win, idx) => {
      const result = s.extractedList?.find(e => e.win.id === win.id)?.result;
      const st = result?.stats;
      const thetaStr = st?.thetaMax !== null && st?.thetaMax !== undefined ? `θmax ${st.thetaMax.toFixed(1)}°` : '';
      const r2Str = st?.rSquaredPercent !== null && st?.rSquaredPercent !== undefined ? `R² ${st.rSquaredPercent.toFixed(1)}%` : '';
      const companion = RamanEngine.formatCompanionUnit(win.center, spec.id);

      const card = document.createElement('div');
      card.className = `raman-peak-item${win.id === s.activeWindowId ? ' active' : ''}`;
      card.style.borderLeftColor = win.color;
      card.setAttribute('aria-current', String(win.id === s.activeWindowId));
      card.classList.toggle('invalid-window', result?.window.valid === false);
      card.classList.toggle('disabled-window', !win.enabled);

      card.innerHTML = `
        <div class="raman-peak-head">
          <div class="raman-peak-identity">
            <input type="checkbox" class="win-enable" ${win.enabled ? 'checked' : ''} title="显示/隐藏" aria-label="显示峰位窗口 ${idx + 1}">
            <span style="font-size:0.65rem;color:var(--text-muted);font-weight:700;">${win.id === s.activeWindowId ? '当前 ' : ''}#${idx + 1}</span>
            <input type="text" class="raman-peak-name" value="${s.escapeHtml(win.name)}" aria-label="峰位窗口 ${idx + 1} 名称">
          </div>
          <div class="raman-card-actions">
            <button class="btn btn-secondary btn-xs win-send" type="button" title="将主光谱矩阵的峰窗口序列发送至单通道分析" ${s.rawMatrix.isSingleSpectrum || result?.window.valid === false ? 'disabled' : ''}>送至单通道</button>
            <button class="btn btn-secondary btn-xs win-del" type="button" aria-label="删除峰位窗口 ${idx + 1}">×</button>
          </div>
        </div>
        <div class="raman-peak-grid">
          <div>
            <label class="form-label" for="ramanWinCenter${win.id}">中心峰位 (${spec.unit})${companion ? ` · ${companion}` : ''}</label>
            <input id="ramanWinCenter${win.id}" type="number" class="input-text win-center" value="${win.center}" step="${spec.centerFineStep}">
          </div>
          <div>
            <label class="form-label" for="ramanWinHalfWidth${win.id}">半缝宽 ${spec.hwSymbol} (${spec.unit})</label>
            <input id="ramanWinHalfWidth${win.id}" type="number" class="input-text win-hw" value="${win.halfWidth}" step="${spec.hwStep}" min="${spec.minHalfWidth}" ${s.hwLocked ? 'disabled' : ''}>
          </div>
        </div>
        <div class="raman-peak-foot">
          ${win.enabled && result?.window.valid && !result.fit && !s.rawMatrix.isSingleSpectrum ? '<span class="raman-peak-warning">未获得有效拟合，请检查采样角度及信号</span>' : ''}
          ${result?.window.reason ? `<span class="raman-peak-warning" role="status">${s.escapeHtml(result.window.reason)}</span>` : ''}
          ${st?.negativeOvershootCount ? `<span class="raman-peak-warning">${st.negativeOvershootCount} 条谱触发负值保护</span>` : ''}
          <select class="select-input win-method" aria-label="提取方式">
            <option value="area_local_bg" ${win.method === 'area_local_bg' ? 'selected' : ''}>局部积分(负总面积改取正区)</option>
            <option value="area_signed_bg" ${win.method === 'area_signed_bg' ? 'selected' : ''}>局部积分(保留正负)</option>
            <option value="area_min_bg" ${win.method === 'area_min_bg' ? 'selected' : ''}>积分(扣窗内最低值)</option>
            <option value="peak_local_bg" ${win.method === 'peak_local_bg' ? 'selected' : ''}>局部峰值(扣基线)</option>
            <option value="area_raw" ${win.method === 'area_raw' ? 'selected' : ''}>原始积分面积</option>
          </select>
          <span style="font-weight:700;color:${win.color};">${[thetaStr, r2Str].filter(Boolean).join(' · ')}</span>
        </div>
      `;

      card.addEventListener('click', (e) => {
        if (e.target.closest('button, input, select')) return;
        s.activeWindowId = win.id;
        this.updateQuickBar();
        s.updateSharedKpiRibbon();
        this.renderWindowList();
        s.renderSpectrumChart();
        s.renderPreviewCharts();
      });

      card.querySelector('.win-enable').addEventListener('change', (e) => {
        win.enabled = e.target.checked;
        s.recomputeAndRender();
      });
      card.querySelector('.raman-peak-name').addEventListener('change', (e) => {
        const trimmed = e.target.value.trim();
        if (trimmed) {
          win.name = trimmed;
          win.customNamed = true;
        } else {
          win.customNamed = false;
          this.syncAutoWindowName(win);
        }
        this.updateQuickBar();
        s.updateSharedKpiRibbon();
        s.renderAll();
      });
      card.querySelector('.win-center').addEventListener('change', (e) => {
        const val = Number(e.target.value);
        if (Number.isFinite(val)) {
          win.center = val;
          this.syncAutoWindowName(win);
          s.activeWindowId = win.id;
          s.recomputeAndRender();
        }
      });
      card.querySelector('.win-hw').addEventListener('change', (e) => {
        const val = Number(e.target.value);
        if (Number.isFinite(val) && val >= spec.minHalfWidth) {
          win.halfWidth = val;
          s.activeWindowId = win.id;
          s.recomputeAndRender();
        }
      });
      card.querySelector('.win-method').addEventListener('change', (e) => {
        win.method = e.target.value;
        s.recomputeAndRender();
      });
      card.querySelector('.win-del').addEventListener('click', () => {
        s.windows = s.windows.filter(w => w.id !== win.id);
        if (s.activeWindowId === win.id) s.activeWindowId = s.windows[0]?.id || null;
        s.recomputeAndRender();
      });
      card.querySelector('.win-send').addEventListener('click', () => s.sendToSingleChannel(win.id));

      container.appendChild(card);
    });
  }

  renderSummaryTable() {
    const s = this.studio;
    const section = document.getElementById('ramanSummarySection');
    const tbody = document.getElementById('ramanSummaryBody');
    if (!s.matrix || s.matrix.isSingleSpectrum || !s.extractedList) {
      section.style.display = 'none';
      return;
    }
    const enabled = s.extractedList.filter(e => e.win.enabled);
    if (enabled.length === 0) {
      section.style.display = 'none';
      return;
    }

    const spec = s.getAxisSpec();
    section.style.display = 'block';
    tbody.innerHTML = '';
    for (const { win, result, depolRatio } of enabled) {
      const st = result.stats;
      const unavailable = result.window.valid === false;
      const tr = document.createElement('tr');
      const cohVal = st.cycleCoherence;
      const cohStr = cohVal !== null && cohVal !== undefined ? cohVal.toFixed(3) : '--';
      const cohColor = cohVal === null || cohVal === undefined ? 'inherit' : (cohVal >= 0.95 ? '#059669' : (cohVal >= 0.85 ? '#d97706' : '#dc2626'));
      const decayStr = st.decayRatioPercent !== null && st.decayRatioPercent !== undefined ? `${st.decayRatioPercent.toFixed(1)}%` : '--';
      const depolStr = depolRatio !== null && depolRatio !== undefined ? depolRatio.toFixed(3) : '--';
      const comp = RamanEngine.formatCompanionUnit(win.center, spec.id);
      tr.innerHTML = `
        <td><span class="raman-color-dot" style="background:${win.color};margin-right:5px;"></span><strong>${s.escapeHtml(win.name)}</strong>${comp ? ` <span style="font-size:0.66rem;color:var(--text-muted);">(${comp})</span>` : ''}</td>
        <td>[${s.formatAxisNum(result.window.xLow)}, ${s.formatAxisNum(result.window.xHigh)}]</td>
        <td style="font-weight:700;color:${win.color};">${st.thetaMax !== null ? `${st.thetaMax.toFixed(1)}°` : '--'}</td>
        <td>${st.thetaMin !== null ? `${st.thetaMin.toFixed(1)}°` : '--'}</td>
        <td>${this.formatEr(st)}</td>
        <td>${st.dolpPercent !== null ? `${st.dolpPercent.toFixed(1)}%` : '--'}</td>
        <td>${st.rSquaredPercent !== null ? `${st.rSquaredPercent.toFixed(2)}%` : '--'}</td>
        <td style="font-weight:700;color:${cohColor};">${cohStr}</td>
        <td>${decayStr}</td>
        <td style="font-weight:600;color:#ea580c;">${depolStr}</td>
        <td>${st.rmse !== null ? st.rmse.toFixed(2) : '--'}</td>
        <td>${s.escapeHtml(unavailable ? result.window.reason : st.symmetryLabel)}</td>
        <td>
          <div style="display:flex;gap:0.25rem;">
            <button class="btn btn-secondary btn-xs tbl-copy" type="button" ${unavailable ? 'disabled' : ''}>复制</button>
            <button class="btn btn-secondary btn-xs tbl-overlay" type="button" ${unavailable ? 'disabled' : ''} title="直接送入样品显微照片叠加视图">叠图</button>
            <button class="btn btn-secondary btn-xs tbl-send" type="button" ${unavailable ? 'disabled' : ''}>单通道</button>
          </div>
        </td>
      `;
      tr.querySelector('.tbl-copy').addEventListener('click', () => s.copyFitData(win.id));
      tr.querySelector('.tbl-overlay').addEventListener('click', () => s.sendToSingleChannel(win.id, 'overlay'));
      tr.querySelector('.tbl-send').addEventListener('click', () => s.sendToSingleChannel(win.id));
      tbody.appendChild(tr);
    }
  }
}

if (typeof window !== 'undefined') {
  window.RamanWindowManager = RamanWindowManager;
}
