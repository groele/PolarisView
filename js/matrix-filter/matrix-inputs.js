(() => {
  'use strict';

  const MF = (globalThis.MatrixFilter = globalThis.MatrixFilter || {});
  const $ = id => document.getElementById(id);

  const PARAM_IDS = [
    'headerRows', 'sortAsc', 'colStart', 'colEnd',
    'xUnitIn', 'xUnitOut', 'xExcitationNm',
    'missingPolicy', 'gapLimit', 'outlierMethod', 'outlierWindow', 'outlierThresh', 'outlierPasses', 'outlierFill',
    'bgMode', 'bgVal', 'bgParam2', 'chkShowBaseline',
    'smoothType', 'smoothParam', 'sgOrder',
    'chkCropX', 'cropMin', 'cropMax'
  ];

  const STORE_KEY = 'polarisview_matrix_filter_params_v3';

  const PRESETS = {
    raman_hq:     { outlierMethod: 'movmedian', outlierWindow: 7,  outlierThresh: 4,   outlierPasses: 1, outlierFill: 'pchip', bgMode: 'off',    smoothType: 'sgolay',    smoothParam: 9,    sgOrder: 3 },
    raman_fl:     { outlierMethod: 'movmedian', outlierWindow: 7,  outlierThresh: 3.5, outlierPasses: 2, outlierFill: 'pchip', bgMode: 'asls',   bgVal: 1e5, bgParam2: 0.01, smoothType: 'sgolay',    smoothParam: 9,    sgOrder: 3 },
    raman_lq:     { outlierMethod: 'movmedian', outlierWindow: 9,  outlierThresh: 3.5, outlierPasses: 2, outlierFill: 'pchip', bgMode: 'arpls',  bgVal: 1e5, bgParam2: 20,   smoothType: 'whittaker', smoothParam: 200,  sgOrder: 2 },
    cosmic:       { outlierMethod: 'movmedian', outlierWindow: 5,  outlierThresh: 3,   outlierPasses: 3, outlierFill: 'pchip', bgMode: 'off',    smoothType: 'sgolay',    smoothParam: 7,    sgOrder: 2 },
    pl_broad:     { outlierMethod: 'movmedian', outlierWindow: 11, outlierThresh: 4,   outlierPasses: 1, outlierFill: 'pchip', xUnitOut: 'ev', bgMode: 'imodpoly', bgVal: 2, bgParam2: 60,   smoothType: 'whittaker', smoothParam: 2000, sgOrder: 2 },
    despike_only: { outlierMethod: 'movmedian', outlierWindow: 7,  outlierThresh: 3.5, outlierPasses: 2, outlierFill: 'pchip', bgMode: 'off',    smoothType: 'none',      smoothParam: 9,    sgOrder: 3 },
    raw:          { missingPolicy: 'keep', outlierMethod: 'none',      outlierWindow: 7,  outlierThresh: 3.5, outlierPasses: 1, outlierFill: 'pchip', bgMode: 'off',    smoothType: 'none',      smoothParam: 9,    sgOrder: 3 }
  };

  function createInputController(ctx) {
    const { state, runProcessing, renderPreview } = ctx;
    let suppressEvents = false;
    let autoRunTimer = null;
    const undoStack = [];
    const redoStack = [];
    let lastCommitted = null;
    let dirty = false;
    let defaultParams = null;

    function toast(msg) {
      let t = document.querySelector('.toast');
      if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(t._timer);
      t._timer = setTimeout(() => t.classList.remove('show'), 1800);
    }

    function readParams() {
      const p = {};
      for (const id of PARAM_IDS) {
        const el = $(id);
        if (!el) continue;
        p[id] = el.type === 'checkbox' ? el.checked : el.value;
      }
      return p;
    }

    function writeParams(p, validate = true) {
      suppressEvents = true;
      try {
        for (const id of ['smoothType', 'outlierMethod', 'bgMode']) {
          if (p[id] !== undefined && $(id)) $(id).value = String(p[id]);
        }
        updateSmoothUiMeta(false);
        updateBgUi(false);
        for (const id of PARAM_IDS) {
          if (p[id] === undefined || !$(id)) continue;
          const el = $(id);
          if (el.type === 'checkbox') el.checked = !!p[id];
          else el.value = String(p[id]);
        }
        refreshDependentUi();
        if (validate) document.querySelectorAll('.sidebar input[type="number"]').forEach(el => validateField(el, true));
      } finally {
        suppressEvents = false;
      }
    }

    function sameParams(a, b) {
      return a && b && PARAM_IDS.every(id => String(a[id]) === String(b[id]));
    }

    function persistParams() {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(readParams())); } catch (e) { /* ignore */ }
    }

    function smoothRange() {
      return MF.smoothing.SMOOTH_RANGE[$('smoothType').value] || MF.smoothing.SMOOTH_RANGE.sgolay;
    }

    function sliderToValue(pos) {
      const r = smoothRange();
      const f = pos / 1000;
      if (r.kind === 'log') {
        return Number(Math.pow(10, Math.log10(r.min) + f * (Math.log10(r.max) - Math.log10(r.min))).toPrecision(2));
      }
      let v = r.min + f * (r.max - r.min);
      if (r.kind === 'window') { v = Math.round(v); if (v % 2 === 0) v += 1; return Math.min(r.max, v); }
      if (r.kind === 'int') return Math.round(v);
      const st = r.step || 0.01;
      return Number((Math.round(v / st) * st).toFixed(4));
    }

    function valueToSlider(v) {
      const r = smoothRange();
      if (!Number.isFinite(v)) return 0;
      if (r.kind === 'log') {
        const f = (Math.log10(Math.max(r.min, v)) - Math.log10(r.min)) / (Math.log10(r.max) - Math.log10(r.min));
        return Math.round(Math.max(0, Math.min(1, f)) * 1000);
      }
      let vv = v;
      if (r.kind === 'window' && v > 0 && v < 1) vv = v * (state.x?.length || 400);
      return Math.round(Math.max(0, Math.min(1, (vv - r.min) / (r.max - r.min))) * 1000);
    }

    function stepSmoothParam(dir, big) {
      const el = $('smoothParam');
      const r = smoothRange();
      let v = Number(el.value);
      if (!Number.isFinite(v)) v = (MF.smoothing.SMOOTH_META[$('smoothType').value] || {}).pDef || 9;
      if (r.kind === 'log') v = Number((v * Math.pow(big ? 10 : 2, dir)).toPrecision(2));
      else if (r.kind === 'window') {
        if (v > 0 && v < 1) v = Number((v + dir * (big ? 0.05 : 0.01)).toFixed(3));
        else v = Math.round(v) + dir * (big ? 10 : 2);
      } else v = Number((v + dir * (r.step || 1) * (big ? 10 : 1)).toFixed(4));
      el.value = String(v);
      validateField(el, true);
    }

    function setFieldMsg(el, msg, isErr) {
      const box = el.closest('.field');
      if (!box) return;
      let m = box.querySelector(':scope > .field-msg');
      if (!m) { m = document.createElement('div'); m.className = 'field-msg'; box.appendChild(m); }
      m.textContent = msg || '';
      m.classList.toggle('err', !!isErr);
      el.classList.toggle('invalid', !!isErr);
    }

    function flashAdjusted(el) {
      el.classList.remove('adjusted');
      void el.offsetWidth;
      el.classList.add('adjusted');
    }

    function validateField(el, commit) {
      if (!el || el.type !== 'number' || el.disabled) { if (el) setFieldMsg(el, '', false); return true; }
      const raw = el.value.trim();
      const optional = el.dataset.optional === '1' || el.closest('.axis-range-bar');
      if (raw === '') {
        if (optional) { setFieldMsg(el, '', false); return true; }
        setFieldMsg(el, '不能为空', true);
        return false;
      }
      let v = Number(raw);
      if (!Number.isFinite(v)) { setFieldMsg(el, '请输入有效数字', true); return false; }
      let note = '';
      const orig = v;
      if (el.id === 'smoothParam') {
        const r = smoothRange();
        if (r.kind === 'window') {
          if (v <= 0) v = 3;
          else if (v >= 1 && v < 3) v = 3;
          else if (v >= 1) {
            v = Math.round(v);
            if (v % 2 === 0) v += 1;
            const nPts = state.x?.length || Infinity;
            if (v > nPts) { v = nPts % 2 ? nPts : nPts - 1; note = '窗口不能超过数据点数'; }
          }
        } else {
          v = Math.max(r.min, Math.min(r.max, v));
          if (r.kind === 'int') v = Math.round(v);
        }
      } else {
        const mn = el.min !== '' ? Number(el.min) : -Infinity;
        const mx = el.max !== '' ? Number(el.max) : Infinity;
        if (el.dataset.int === '1') v = Math.round(v);
        if (el.dataset.odd === '1' && v % 2 === 0) v += 1;
        v = Math.max(mn, Math.min(mx, v));
        if (el.id === 'outlierWindow' && state.x?.length && v > state.x.length) {
          v = state.x.length % 2 ? state.x.length : state.x.length - 1;
          note = '窗长不能超过数据点数';
        }
      }
      if (v !== orig) {
        const msg = note || `已自动调整为 ${v}`;
        if (commit) { el.value = String(v); flashAdjusted(el); setFieldMsg(el, msg, false); }
        else { setFieldMsg(el, `建议值 ${v}，失焦后自动修正`, false); }
      } else {
        setFieldMsg(el, '', false);
      }
      return true;
    }

    function validateCrossFields() {
      let ok = true;
      const cMin = Number($('cropMin').value), cMax = Number($('cropMax').value);
      if ($('chkCropX').checked && Number.isFinite(cMin) && Number.isFinite(cMax)) {
        if (cMin === cMax) { setFieldMsg($('cropMax'), '最大值必须大于最小值', true); ok = false; }
        else if (state.xFullRange) {
          const [a, b] = state.xFullRange;
          const lo = Math.min(cMin, cMax), hi = Math.max(cMin, cMax);
          if (hi < a || lo > b) {
            setFieldMsg($('cropMax'), `区间与数据范围 ${a.toFixed(1)}~${b.toFixed(1)} 无交集`, true);
            ok = false;
          } else if (cMin > cMax) {
            setFieldMsg($('cropMax'), '最小值大于最大值，计算时将自动交换', false);
          }
        }
      }
      const s = MF.renderer.parseOptNum('colStart');
      const e = MF.renderer.parseOptNum('colEnd');
      if (s !== null && e !== null && s > e) setFieldMsg($('colEnd'), '起始列大于结束列，计算时将自动交换', false);
      return ok;
    }

    function hasInvalid() {
      return !!document.querySelector('.sidebar input.invalid');
    }

    function setFieldEnabled(id, on) {
      const el = $(id);
      if (!el) return;
      el.disabled = !on;
      const box = el.closest('.field');
      if (box) {
        box.classList.toggle('is-disabled', !on);
        box.querySelectorAll('.num-step, input[type="range"], .chip').forEach(b => { b.disabled = !on; });
      }
      if (!on) setFieldMsg(el, '', false);
    }

    function strengthValue(s) {
      const type = $('smoothType').value;
      const m = MF.smoothing.SMOOTH_META[type] || MF.smoothing.SMOOTH_META.sgolay;
      const r = smoothRange();
      const d = m.pDef;
      if (r.kind === 'window') { let w = Math.max(3, Math.round(d * s)); if (w % 2 === 0) w += 1; return Math.min(r.max, w); }
      if (type === 'whittaker') return Number((d * s * s).toPrecision(2));
      if (type === 'wavelet') return Number(Math.min(r.max, d * Math.sqrt(s)).toFixed(2));
      if (type === 'fft') return Number(Math.max(r.min, d / s).toFixed(3));
      if (type === 'ema') return Math.min(r.max, Math.max(r.min, Math.round(d * s)));
      return d;
    }

    function syncSmoothSlider() {
      $('smoothParamRange').value = String(valueToSlider(Number($('smoothParam').value)));
      const m = MF.smoothing.SMOOTH_META[$('smoothType').value] || {};
      const v = Number($('smoothParam').value);
      document.querySelectorAll('#smoothStrengthChips .chip').forEach(c => {
        c.classList.toggle('active', Math.abs(strengthValue(Number(c.dataset.strength)) - v) < 1e-9 && m.pDef !== undefined);
      });
    }

    function updateSmoothUiMeta(applyDefaults) {
      const type = $('smoothType').value;
      const m = MF.smoothing.SMOOTH_META[type] || MF.smoothing.SMOOTH_META.sgolay;
      const r = smoothRange();
      $('smoothParamLabel').textContent = m.pLbl;
      $('sgOrderLabel').textContent = m.eLbl;
      $('sgOrder').min = String(m.eMin);
      $('sgOrder').max = String(m.eMax);
      $('smoothParam').min = String(r.kind === 'window' ? 0.001 : r.min);
      $('smoothParam').max = String(r.kind === 'window' ? 100000 : r.max);
      $('smoothHint').textContent = m.hint;
      if (applyDefaults) {
        $('smoothParam').value = String(m.pDef);
        $('sgOrder').value = String(m.eDef);
      }
      setFieldEnabled('smoothParam', type !== 'none');
      setFieldEnabled('sgOrder', !m.eOff);
      if (type === 'sgolay') {
        const w = Number($('smoothParam').value);
        if (w >= 3) $('sgOrder').max = String(Math.min(5, Math.round(w) - 1));
      }
      syncSmoothSlider();
    }

    function updateOutlierUi() {
      const m = $('outlierMethod').value;
      const on = m !== 'none';
      const windowed = m === 'movmedian' || m === 'movmean';
      setFieldEnabled('outlierThresh', on);
      setFieldEnabled('outlierPasses', on);
      setFieldEnabled('outlierFill', on);
      setFieldEnabled('outlierWindow', on && windowed);
      $('outlierThreshRange').value = $('outlierThresh').value;
      document.querySelectorAll('.chip-row[data-target="outlierThresh"] .chip').forEach(c => {
        c.classList.toggle('active', Number(c.dataset.val) === Number($('outlierThresh').value));
      });
      $('outlierHint').textContent = MF.outliers.OUTLIER_HINTS[m] || '';
    }

    function updateBgUi(applyDefaults) {
      const mode = $('bgMode').value;
      const meta = MF.baseline.BASELINE_META[mode] || MF.baseline.BASELINE_META.off;
      const p1Field = $('bgValField');
      const p2Field = $('bgParam2Field');
      const est = $('btnEstimateBg');

      if (meta.p1) {
        p1Field.style.display = '';
        $('bgValLabel').firstChild.textContent = meta.p1.lbl + ' ';
        $('bgVal').min = String(meta.p1.min);
        $('bgVal').max = String(meta.p1.max);
        $('bgVal').step = String(meta.p1.step);
        $('bgVal').dataset.int = meta.p1.int ? '1' : '0';
        if (applyDefaults) $('bgVal').value = String(mode === 'const' ? Number((state.globalP1 || 0).toPrecision(5)) : meta.p1.def);
      } else {
        p1Field.style.display = 'none';
      }

      if (meta.p2) {
        p2Field.style.display = '';
        $('bgParam2Label').textContent = meta.p2.lbl;
        $('bgParam2').min = String(meta.p2.min);
        $('bgParam2').max = String(meta.p2.max);
        $('bgParam2').step = String(meta.p2.step);
        $('bgParam2').dataset.int = meta.p2.int ? '1' : '0';
        if (applyDefaults) $('bgParam2').value = String(meta.p2.def);
      } else {
        p2Field.style.display = 'none';
      }

      est.style.display = mode === 'const' ? '' : 'none';
      est.disabled = !state.Ywork.length;
      $('chkShowBaselineRow').style.display = mode !== 'off' ? '' : 'none';
      $('bgHint').textContent = meta.hint;
    }

    function updateCropUi() {
      const on = $('chkCropX').checked;
      setFieldEnabled('cropMin', on);
      setFieldEnabled('cropMax', on);
      const has = !!state.xFullRange;
      $('btnCropFull').disabled = !has;
      $('btnCropFromView').disabled = !has;
    }

    function updateXUnitUi() {
      const uIn = $('xUnitIn')?.value || 'cm';
      const uOut = $('xUnitOut')?.value || 'same';
      const needLaser = uOut !== 'same' && uOut !== uIn && (uIn === 'cm' || uOut === 'cm');
      if ($('xExcitationField')) $('xExcitationField').style.display = needLaser ? '' : 'none';
      const exVal = Number($('xExcitationNm')?.value);
      document.querySelectorAll('.chip-row[data-target="xExcitationNm"] .chip').forEach(c => {
        c.classList.toggle('active', Math.abs(Number(c.dataset.val) - exVal) < 0.05);
      });
    }

    function refreshDependentUi() {
      updateSmoothUiMeta(false);
      updateOutlierUi();
      updateBgUi(false);
      updateCropUi();
      updateXUnitUi();
    }

    // ===== 数据驱动的 X / Y / Z 坐标范围步进与校验 =====
    function getAxisBounds(axis) {
      if (axis === 'x') {
        if (!state.x?.length) return null;
        return { lo: state.x[0], hi: state.x[state.x.length - 1], arr: state.x };
      }
      if (axis === 'y') {
        if (!state.yValues?.length) return null;
        const sorted = Float64Array.from(state.yValues).sort();
        return { lo: sorted[0], hi: sorted[sorted.length - 1], arr: sorted };
      }
      if (axis === 'z') {
        if (!state.zData) return null;
        return { lo: state.zData[0], hi: state.zData[1], arr: null };
      }
      return null;
    }

    function niceStep(span, count) {
      if (!Number.isFinite(span) || span <= 0) return 1;
      const raw = span / Math.max(1, count || 25);
      const mag = Math.pow(10, Math.floor(Math.log10(raw)));
      const norm = raw / mag;
      const k = norm < 1.5 ? 1 : (norm < 3.5 ? 2 : (norm < 7.5 ? 5 : 10));
      return Number((k * mag).toPrecision(3));
    }

    function stepAxisInput(el, axis, isMax, dir, big) {
      const b = getAxisBounds(axis);
      if (!b) return;
      const curRaw = el.value.trim();
      let cur = curRaw === '' ? (isMax ? b.hi : b.lo) : Number(curRaw);
      if (!Number.isFinite(cur)) cur = isMax ? b.hi : b.lo;

      let next;
      if (b.arr && b.arr.length >= 2) {
        // 吸附到真实采样点并按数据点步进
        let idx = 0, bestD = Infinity;
        for (let i = 0; i < b.arr.length; i++) {
          const d = Math.abs(b.arr[i] - cur);
          if (d < bestD) { bestD = d; idx = i; }
        }
        const jump = big ? Math.max(5, Math.round(b.arr.length / 10)) : Math.max(1, Math.round(b.arr.length / 40));
        const nextIdx = Math.max(0, Math.min(b.arr.length - 1, idx + dir * jump));
        next = b.arr[nextIdx];
      } else {
        const st = niceStep(b.hi - b.lo, 25) * (big ? 5 : 1);
        next = cur + dir * st;
      }

      // 防止越出数据范围 (Z 允许适当向外扩展 20% 以便留白)
      const pad = axis === 'z' ? (b.hi - b.lo) * 0.2 : 0;
      next = Math.max(b.lo - pad, Math.min(b.hi + pad, next));

      // 保证 Min < Max
      const pairId = axis === 'x' ? (isMax ? 'viewXMin' : 'viewXMax')
        : (axis === 'y' ? (isMax ? 'viewYMin' : 'viewYMax') : (isMax ? 'viewZMin' : 'viewZMax'));
      const pairVal = MF.renderer.parseOptNum(pairId);
      if (pairVal !== null) {
        if (!isMax && next >= pairVal) next = pairVal;
        if (isMax && next <= pairVal) next = pairVal;
      }

      el.value = String(next);
      if (state.viewIndexBounds) delete state.viewIndexBounds[axis];
      validateAxisRange(axis, true);
      if (state.Ywork.length) {
        MF.renderer.renderHeatmaps(state);
        MF.renderer.renderSliceChart(state);
      }
    }

    function validateAxisRange(axis, commit) {
      const b = getAxisBounds(axis);
      const minEl = $(axis === 'x' ? 'viewXMin' : (axis === 'y' ? 'viewYMin' : 'viewZMin'));
      const maxEl = $(axis === 'x' ? 'viewXMax' : (axis === 'y' ? 'viewYMax' : 'viewZMax'));
      const msgEl = $('axisMsg');
      minEl.classList.remove('invalid');
      maxEl.classList.remove('invalid');
      if (!b) { msgEl.textContent = ''; return true; }

      let lo = MF.renderer.parseOptNum(minEl.id);
      let hi = MF.renderer.parseOptNum(maxEl.id);
      if (commit && axis !== 'z') {
        if (lo !== null && (lo < b.lo || lo > b.hi)) {
          lo = Math.max(b.lo, Math.min(b.hi, lo));
          minEl.value = String(lo);
          flashAdjusted(minEl);
        }
        if (hi !== null && (hi < b.lo || hi > b.hi)) {
          hi = Math.max(b.lo, Math.min(b.hi, hi));
          maxEl.value = String(hi);
          flashAdjusted(maxEl);
        }
      }
      if (lo !== null && hi !== null && lo >= hi) {
        msgEl.className = 'axis-msg';
        msgEl.textContent = `${axis.toUpperCase()} 最小值必须小于最大值 (当前数据范围 ${MF.renderer.formatNumber(b.lo)} ~ ${MF.renderer.formatNumber(b.hi)})`;
        minEl.classList.add('invalid');
        maxEl.classList.add('invalid');
        return false;
      }
      msgEl.textContent = '';
      return true;
    }

    function enhanceAxisInput(el, axis, isMax) {
      if (el.closest('.axis-num')) return;
      const wrap = document.createElement('span');
      wrap.className = 'axis-num';
      const spin = document.createElement('span');
      spin.className = 'axis-spin';
      const up = document.createElement('button');
      up.type = 'button'; up.textContent = '▲'; up.tabIndex = -1; up.title = '按真实数据增大 (Shift 大步)';
      const dn = document.createElement('button');
      dn.type = 'button'; dn.textContent = '▼'; dn.tabIndex = -1; dn.title = '按真实数据减小 (Shift 大步)';
      spin.appendChild(up); spin.appendChild(dn);
      el.parentNode.insertBefore(wrap, el);
      wrap.appendChild(el); wrap.appendChild(spin);

      up.addEventListener('click', e => stepAxisInput(el, axis, isMax, 1, e.shiftKey));
      dn.addEventListener('click', e => stepAxisInput(el, axis, isMax, -1, e.shiftKey));
      el.addEventListener('keydown', e => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          stepAxisInput(el, axis, isMax, e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
        }
      });
      el.addEventListener('wheel', e => {
        if (document.activeElement !== el) return;
        e.preventDefault();
        stepAxisInput(el, axis, isMax, e.deltaY < 0 ? 1 : -1, e.shiftKey);
      }, { passive: false });
      el.addEventListener('change', () => {
        if (state.viewIndexBounds) delete state.viewIndexBounds[axis];
        validateAxisRange(axis, true);
        if (state.Ywork.length) {
          MF.renderer.renderHeatmaps(state);
          MF.renderer.renderSliceChart(state);
        }
      });
      el.addEventListener('input', () => {
        if (state.viewIndexBounds) delete state.viewIndexBounds[axis];
        validateAxisRange(axis, false);
        if (state.Ywork.length) {
          MF.renderer.renderHeatmaps(state);
          MF.renderer.renderSliceChart(state);
        }
      });
    }

    // ===== 侧栏数字步进器 =====
    function enhanceNumberInput(el) {
      if (el.closest('.num-wrap') || el.closest('.axis-range-bar')) return;
      const wrap = document.createElement('div');
      wrap.className = 'num-wrap';
      const minus = document.createElement('button');
      minus.type = 'button'; minus.className = 'num-step'; minus.textContent = '−'; minus.tabIndex = -1;
      const plus = document.createElement('button');
      plus.type = 'button'; plus.className = 'num-step'; plus.textContent = '+'; plus.tabIndex = -1;
      el.parentNode.insertBefore(wrap, el);
      wrap.appendChild(minus); wrap.appendChild(el); wrap.appendChild(plus);

      const step = (dir, big) => {
        if (el.disabled) return;
        if (el.id === 'smoothParam') {
          stepSmoothParam(dir, big);
        } else if (el.id === 'bgVal' && ['asls', 'airpls', 'arpls'].includes($('bgMode').value)) {
          const cur = Math.max(10, Number(el.value) || 1e5);
          el.value = String(Number((cur * Math.pow(big ? 10 : 2, dir)).toPrecision(2)));
          validateField(el, true);
        } else {
          let st = Number(el.step);
          if (!Number.isFinite(st) || st <= 0) {
            const cur = Math.abs(Number(el.value)) || 1;
            st = Math.pow(10, Math.floor(Math.log10(cur)) - 1);
          }
          if (el.dataset.odd === '1') st = 2;
          const base = Number(el.value);
          const start = Number.isFinite(base) ? base : (el.min !== '' ? Number(el.min) : 0);
          el.value = String(Number((start + dir * st * (big ? 10 : 1)).toFixed(6)));
          validateField(el, true);
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };

      [[minus, -1], [plus, 1]].forEach(([b, dir]) => {
        let holdTimer = null, repeatTimer = null;
        const stop = () => { clearTimeout(holdTimer); clearInterval(repeatTimer); };
        b.addEventListener('mousedown', e => {
          e.preventDefault();
          step(dir, e.shiftKey);
          holdTimer = setTimeout(() => { repeatTimer = setInterval(() => step(dir, e.shiftKey), 70); }, 380);
        });
        b.addEventListener('mouseup', () => { stop(); el.dispatchEvent(new Event('change', { bubbles: true })); });
        b.addEventListener('mouseleave', stop);
      });
      el.addEventListener('keydown', e => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          step(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
        } else if (e.key === 'Enter') {
          validateField(el, true);
          el.dispatchEvent(new Event('change', { bubbles: true }));
        } else if (e.key === 'Escape' && lastCommitted && lastCommitted[el.id] !== undefined) {
          el.value = String(lastCommitted[el.id]);
          validateField(el, true);
          el.blur();
        }
      });
      el.addEventListener('wheel', e => {
        if (document.activeElement !== el || el.disabled) return;
        e.preventDefault();
        step(e.deltaY < 0 ? 1 : -1, e.shiftKey);
      }, { passive: false });
    }

    function setDirty(on, reason) {
      dirty = on;
      if (on) ctx.markPending(reason);
    }

    function scheduleRun(immediate) {
      if (!state.rawRows.length) return;
      clearTimeout(autoRunTimer);
      const crossOk = validateCrossFields();
      if (hasInvalid() || !crossOk) { setDirty(true, '存在无效参数，请修正红框字段'); return; }
      if (!$('chkAutoRun').checked) { setDirty(true); return; }
      setDirty(true);
      autoRunTimer = setTimeout(runProcessing, immediate ? 0 : 280);
    }

    function scheduleRunSoft() {
      if (suppressEvents || !state.rawRows.length) return;
      clearTimeout(autoRunTimer);
      if (!$('chkAutoRun').checked) { setDirty(true); return; }
      if (hasInvalid()) { setDirty(true, '存在无效参数，请修正红框字段'); return; }
      setDirty(true);
      autoRunTimer = setTimeout(runProcessing, 280);
    }

    function commitChange(immediate) {
      if (suppressEvents) return;
      const now = readParams();
      if (lastCommitted && !sameParams(now, lastCommitted)) {
        redoStack.length = 0;
        $('btnRedoParams').disabled = true;
        undoStack.push(lastCommitted);
        if (undoStack.length > 50) undoStack.shift();
        $('btnUndoParams').disabled = false;
      }
      lastCommitted = now;
      persistParams();
      $('presetSelect').value = '';
      scheduleRun(immediate);
    }

    function resetHistory() {
      undoStack.length = redoStack.length = 0;
      $('btnUndoParams').disabled = $('btnRedoParams').disabled = true;
      lastCommitted = readParams();
    }

    function moveHistory(redo) {
      const prev = (redo ? redoStack : undoStack).pop();
      if (!prev) return;
      const destination = redo ? undoStack : redoStack;
      destination.push(readParams());
      writeParams(prev, false);
      lastCommitted = prev;
      persistParams();
      $('btnUndoParams').disabled = !undoStack.length;
      $('btnRedoParams').disabled = !redoStack.length;
      toast(redo ? '已重做参数修改' : '已撤销上一次参数修改');
      scheduleRun(true);
    }

    function autoSuggestParams() {
      if (!state.Ywork.length || !state.x) { toast('请先载入数据'); return; }
      const n = state.x.length, m = state.Ywork.length;
      const sigmas = [];
      for (const col of state.Ydespiked.length ? state.Ydespiked : state.Ywork) {
        const d = [];
        for (let i = 1; i < n; i++) { const v = col[i] - col[i - 1]; if (Number.isFinite(v)) d.push(Math.abs(v)); }
        if (d.length) sigmas.push(MF.math.medianOf(d) * 1.4826 / Math.SQRT2);
      }
      const sigma = Math.max(1e-12, MF.math.medianOf(sigmas));
      const mean = new Float64Array(n);
      for (const col of state.Ywork) for (let i = 0; i < n; i++) if (Number.isFinite(col[i])) mean[i] += col[i] / m;
      let iMax = 0, vMin = Infinity;
      for (let i = 0; i < n; i++) { if (mean[i] > mean[iMax]) iMax = i; if (mean[i] < vMin) vMin = mean[i]; }
      const amp = mean[iMax] - vMin;
      const half = vMin + amp / 2;
      let l = iMax, r = iMax;
      while (l > 0 && mean[l] > half) l--;
      while (r < n - 1 && mean[r] > half) r++;
      const fwhmPts = Math.max(2, r - l);
      const snr = amp / sigma;

      // 检测是否存在显著背景斜坡/荧光漂移
      const endA = MF.math.medianOf(mean.subarray(0, Math.max(3, Math.floor(n * 0.08))));
      const endB = MF.math.medianOf(mean.subarray(Math.min(n - 3, Math.floor(n * 0.92))));
      const driftRatio = Math.abs(endB - endA) / Math.max(amp, 1e-9);

      let spikes = 0, total = 0;
      for (const col of state.Ywork) {
        for (let i = 2; i < n - 2; i++) {
          const w = [col[i - 2], col[i - 1], col[i], col[i + 1], col[i + 2]];
          if (Math.abs(col[i] - MF.math.medianOf(w)) > 8 * sigma) spikes++;
          total++;
        }
      }
      const spikeRatio = total ? spikes / total : 0;
      const odd = v => { v = Math.round(v); return v % 2 ? v : v + 1; };

      const p = readParams();
      p.outlierMethod = 'movmedian';
      p.outlierWindow = Math.max(5, Math.min(21, odd(fwhmPts * 1.5)));
      p.outlierThresh = spikeRatio > 0.003 ? 3.5 : 4.5;
      p.outlierPasses = spikeRatio > 0.003 ? 2 : 1;
      p.outlierFill = 'pchip';
      if (driftRatio > 0.06) {
        p.bgMode = snr < 18 ? 'arpls' : 'asls';
        p.bgVal = 1e5;
        p.bgParam2 = p.bgMode === 'asls' ? 0.01 : 20;
      }
      if (snr > 60) {
        p.smoothType = 'sgolay'; p.smoothParam = Math.max(5, Math.min(odd(fwhmPts * 0.7), 31)); p.sgOrder = 3;
      } else if (snr > 15) {
        p.smoothType = 'sgolay'; p.smoothParam = Math.max(5, Math.min(odd(fwhmPts * 1.0), 41)); p.sgOrder = 2;
      } else {
        p.smoothType = 'whittaker';
        p.smoothParam = Number(Math.max(1, Math.min(1e5, Math.pow(fwhmPts / 2.5, 4))).toPrecision(2));
        p.sgOrder = 2;
      }
      writeParams(p);
      const dx = state.quality?.meanStep || 0;
      $('suggestNote').style.display = '';
      $('suggestNote').textContent =
        `噪声 σ ≈ ${sigma.toPrecision(3)}，主峰 SNR ≈ ${snr.toFixed(0)}，FWHM ≈ ${fwhmPts} 点` +
        (dx ? ` (≈ ${(fwhmPts * dx).toPrecision(3)} X)` : '') +
        `，尖峰 ${(spikeRatio * 100).toFixed(2)}%。推荐：${p.outlierMethod}(${p.outlierWindow}/${p.outlierThresh}) + ` +
        `扣背景 ${p.bgMode} + ${p.smoothType}(${p.smoothParam})。`;
      commitChange(true);
      toast('已按数据特征推荐参数');
    }

    function init() {
      defaultParams = readParams();
      document.querySelectorAll('.sidebar input[type="number"]').forEach(enhanceNumberInput);
      enhanceAxisInput($('viewXMin'), 'x', false);
      enhanceAxisInput($('viewXMax'), 'x', true);
      enhanceAxisInput($('viewYMin'), 'y', false);
      enhanceAxisInput($('viewYMax'), 'y', true);
      enhanceAxisInput($('viewZMin'), 'z', false);
      enhanceAxisInput($('viewZMax'), 'z', true);

      document.querySelectorAll('.sidebar input[type="number"]').forEach(el => {
        el.addEventListener('input', () => {
          if (suppressEvents) return;
          validateField(el, false);
          if (el.id === 'smoothParam') syncSmoothSlider();
          if (el.id === 'outlierThresh') updateOutlierUi();
          if (el.id === 'headerRows' || el.id === 'colStart' || el.id === 'colEnd') renderPreview();
          scheduleRunSoft();
        });
        el.addEventListener('change', () => {
          if (suppressEvents) return;
          validateField(el, true);
          if (el.id === 'smoothParam') updateSmoothUiMeta(false);
          if (el.id === 'outlierThresh') updateOutlierUi();
          commitChange(false);
        });
      });

      ['sortAsc', 'missingPolicy', 'outlierMethod', 'outlierFill', 'chkCropX', 'xUnitIn', 'xUnitOut'].forEach(id => {
        $(id).addEventListener('change', () => {
          if (suppressEvents) return;
          if (id === 'xUnitIn' || id === 'xUnitOut') {
            ctx.clearXYZInputs();
            state._cropInitFor = null;
            $('chkCropX').checked = false;
          }
          refreshDependentUi();
          commitChange(true);
        });
      });
      $('bgMode').addEventListener('change', () => {
        if (suppressEvents) return;
        updateBgUi(true);
        validateField($('bgVal'), true);
        validateField($('bgParam2'), true);
        commitChange(true);
      });
      $('chkShowBaseline').addEventListener('change', () => {
        if (state.Ywork.length) MF.renderer.renderSliceChart(state);
      });
      $('smoothType').addEventListener('change', () => {
        if (suppressEvents) return;
        updateSmoothUiMeta(true);
        validateField($('smoothParam'), true);
        commitChange(true);
      });

      $('outlierThreshRange').addEventListener('input', () => {
        $('outlierThresh').value = $('outlierThreshRange').value;
        validateField($('outlierThresh'), true);
        updateOutlierUi();
        scheduleRunSoft();
      });
      $('outlierThreshRange').addEventListener('change', () => commitChange(false));

      $('smoothParamRange').addEventListener('input', () => {
        $('smoothParam').value = String(sliderToValue(Number($('smoothParamRange').value)));
        validateField($('smoothParam'), true);
        syncSmoothSlider();
        scheduleRunSoft();
      });
      $('smoothParamRange').addEventListener('change', () => { updateSmoothUiMeta(false); commitChange(false); });

      document.querySelectorAll('.chip-row[data-target] .chip').forEach(c => {
        c.addEventListener('click', () => {
          const t = $(c.closest('.chip-row').dataset.target);
          t.value = c.dataset.val;
          validateField(t, true);
          if (t.id === 'outlierThresh') updateOutlierUi();
          if (t.id === 'xExcitationNm') updateXUnitUi();
          commitChange(true);
        });
      });
      document.querySelectorAll('#smoothStrengthChips .chip').forEach(c => {
        c.addEventListener('click', () => {
          $('smoothParam').value = String(strengthValue(Number(c.dataset.strength)));
          validateField($('smoothParam'), true);
          updateSmoothUiMeta(false);
          commitChange(true);
        });
      });

      $('presetSelect').addEventListener('change', () => {
        const key = $('presetSelect').value;
        if (!PRESETS[key]) return;
        writeParams({ ...readParams(), ...PRESETS[key] });
        commitChange(true);
        $('presetSelect').value = key;
        toast(`已应用方案：${$('presetSelect').selectedOptions[0].textContent}`);
      });

      $('btnAutoSuggest').addEventListener('click', autoSuggestParams);
      $('btnUndoParams').addEventListener('click', () => moveHistory(false));
      $('btnRedoParams').addEventListener('click', () => moveHistory(true));
      $('btnResetAll').addEventListener('click', () => {
        writeParams({ ...defaultParams, headerRows: $('headerRows').value,
          xUnitIn: $('xUnitIn').value, xExcitationNm: $('xExcitationNm').value });
        $('suggestNote').style.display = 'none';
        commitChange(true);
        toast('已恢复默认参数');
      });
      $('btnSaveParams').addEventListener('click', () => {
        const payload = {
          app: 'PolarisView_Matrix_Filter',
          version: 3,
          savedAt: new Date().toISOString(),
          sourceFile: state.fileName || '',
          params: readParams()
        };
        MF.io.downloadBlob(
          new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
          ExportNames.file(state.sourceFileName || state.fileName, 'filter_params', 'json', { fallback: 'spectra' })
        );
      });
      $('btnLoadParams').addEventListener('click', () => $('paramFileInput').click());
      $('paramFileInput').addEventListener('change', async e => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        try {
          const obj = JSON.parse(await f.text());
          const p = obj.params || obj;
          const valid = PARAM_IDS.filter(id => p[id] !== undefined);
          if (!valid.length) throw new Error('文件中没有可识别的参数');
          writeParams({ ...readParams(), ...p });
          commitChange(true);
          toast(`已导入 ${valid.length} 项参数`);
        } catch (err) {
          toast(`导入失败：${err.message || err}`);
        }
      });

      $('btnEstimateBg').addEventListener('click', () => {
        if (!Number.isFinite(state.globalP1)) return;
        $('bgVal').value = String(Number(state.globalP1.toPrecision(5)));
        validateField($('bgVal'), true);
        commitChange(true);
        toast('已按全矩阵 1% 分位数估计常数背底');
      });
      $('btnCropFull').addEventListener('click', () => {
        if (!state.xFullRange) return;
        $('cropMin').value = String(state.xFullRange[0]);
        $('cropMax').value = String(state.xFullRange[1]);
        validateCrossFields();
        commitChange(true);
      });
      $('btnCropFromView').addEventListener('click', () => {
        const a = MF.renderer.parseOptNum('viewXMin') ?? state.xFullRange?.[0];
        const b = MF.renderer.parseOptNum('viewXMax') ?? state.xFullRange?.[1];
        if (!Number.isFinite(a) || !Number.isFinite(b)) return;
        $('cropMin').value = String(a);
        $('cropMax').value = String(b);
        $('chkCropX').checked = true;
        updateCropUi();
        ctx.clearXYZInputs();
        commitChange(true);
        toast(`裁剪区间已设为 ${a} ~ ${b}`);
      });

      $('chkAutoRun').addEventListener('change', () => {
        if ($('chkAutoRun').checked && dirty) scheduleRun(true);
      });
      $('btnRun').addEventListener('click', () => {
        document.querySelectorAll('.sidebar input[type="number"]').forEach(el => validateField(el, true));
        if (hasInvalid() || !validateCrossFields()) { setDirty(true, '存在无效参数，请修正红框字段'); return; }
        runProcessing();
      });

      document.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          if (document.activeElement?.type === 'number') validateField(document.activeElement, true);
          if (state.rawRows.length && !hasInvalid()) runProcessing();
        } else if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
          const tag = document.activeElement?.tagName;
          if (tag !== 'INPUT' && tag !== 'TEXTAREA') { e.preventDefault(); moveHistory(e.shiftKey); }
        }
      });

      try {
        const saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
        if (saved && typeof saved === 'object') writeParams({ ...defaultParams, ...saved, colStart: '', colEnd: '' });
      } catch (e) { /* ignore */ }
      refreshDependentUi();
      lastCommitted = readParams();
    }

    return {
      init,
      toast,
      readParams,
      writeParams,
      resetHistory,
      refreshDependentUi,
      updateBgUi,
      updateCropUi,
      validateCrossFields,
      setDirty,
      cancelScheduledRun: () => clearTimeout(autoRunTimer),
      setLastCommitted: () => { lastCommitted = readParams(); },
      setSuppress: flag => { suppressEvents = !!flag; },
      commitChange
    };
  }

  MF.inputs = { createInputController };
})();
