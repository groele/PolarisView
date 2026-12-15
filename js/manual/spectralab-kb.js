/**
 * spectralab-kb.js
 * SpectraLab 交互式四轴对齐光谱坐标系、多单位联算、拉曼频移换算与红蓝移分析器（MV3 CSP 安全外链版）
 */
(() => {
  'use strict';

  const svgRoot = document.getElementById('sl_chartSvg');
  if (!svgRoot) return;

  // CODATA 2022 真空物理常数
  const HC_EV_NM = 1239.8419843320026;
  const C_VAC_THZ = 299792.458;
  const EV_TO_KJMOL = 96.48533212;
  const KJMOL_TO_KCAL = 1 / 4.184;
  const WIEN_B = 2.897771955e6;
  const PLANCK_H = 6.62607015e-34;

  const X_START = 80;
  const X_END = 1020;

  const PRESET_LINES = [
    { name: '325 nm He-Cd', wl: 325.0, desc: '紫外宽禁带激发激光 (3.815 eV)' },
    { name: '405 nm GaN', wl: 405.0, desc: '蓝紫光半导体激光 (3.061 eV)' },
    { name: '488 nm Ar⁺', wl: 488.0, desc: '氩离子青蓝激光 (2.541 eV)' },
    { name: '532 nm Nd:YAG', wl: 532.0, desc: '实验室主力倍频绿光激发基准 (2.3305 eV)' },
    { name: '632.8 nm He-Ne', wl: 632.816, desc: '氦氖红光基准激光 (1.959 eV)' },
    { name: '785 nm NIR Raman', wl: 785.0, desc: '近红外抑荧光拉曼常用激发源 (1.579 eV)' },
    { name: '1064 nm Nd:YAG', wl: 1064.0, desc: '近红外基频激光 / SHG 泵浦 (1.165 eV)' },
    { name: '1550 nm Telecom', wl: 1550.0, desc: '光纤通信 C 波段基准 (0.800 eV)' }
  ];

  const DOMAINS = {
    visFocus: [350, 850],
    visStandard: [380, 780],
    uvVis: [200, 800],
    visNir: [350, 1200],
    wideOptical: [200, 2500],
    irBroad: [700, 25000]
  };

  const MARKER_PACKS = {
    lasers: [
      { wl: 405, label: '405 nm' },
      { wl: 488, label: '488 nm' },
      { wl: 532, label: '532 nm' },
      { wl: 632.8, label: '633 nm' },
      { wl: 785, label: '785 nm' }
    ],
    raman_std: [
      { wl: 532, label: '532 激发' },
      { wl: 547.29, label: 'Si 525' },
      { wl: 564.44, label: 'Calcite 1085' },
      { wl: 572.47, label: 'Diamond 1332' }
    ],
    telecom: [
      { wl: 850, label: '850 nm' },
      { wl: 980, label: '980 nm' },
      { wl: 1310, label: '1310 nm' },
      { wl: 1550, label: '1550 nm' }
    ]
  };

  const state = {
    lambda: 532.0,
    laserWl: 532.0,
    rangeMin: 350.0,
    rangeMax: 850.0,
    scaleMode: 'linear',
    showRail: true,
    shiftA: 652.0,
    shiftB: 662.5,
    shiftUnit: 'nm',
    markers: []
  };

  const byId = (id) => document.getElementById(id);
  const isDarkTheme = () => document.documentElement.dataset.theme === 'dark';

  function notify(msg) {
    if (typeof window.toast === 'function') {
      window.toast(msg);
    }
  }

  function writeClipboard(str, msg) {
    if (typeof window.copyText === 'function') {
      window.copyText(str).then(ok => { if (ok) notify(msg); }).catch(() => notify('复制失败，请手动选择'));
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.className = 'reference-clipboard-field';
    document.body.appendChild(ta);
    ta.select();
    try {
      notify(document.execCommand('copy') ? msg : '复制失败，请手动选择');
    } catch {
      notify('复制失败，请手动选取');
    }
    ta.remove();
  }

  function wavelengthToRGB(wl) {
    let r = 0;
    let g = 0;
    let b = 0;
    if (wl >= 380 && wl < 440) {
      r = -(wl - 440) / 60;
      b = 1.0;
    } else if (wl >= 440 && wl < 490) {
      g = (wl - 440) / 50;
      b = 1.0;
    } else if (wl >= 490 && wl < 510) {
      g = 1.0;
      b = -(wl - 510) / 20;
    } else if (wl >= 510 && wl < 580) {
      r = (wl - 510) / 70;
      g = 1.0;
    } else if (wl >= 580 && wl < 645) {
      r = 1.0;
      g = -(wl - 645) / 65;
    } else if (wl >= 645 && wl <= 780) {
      r = 1.0;
    }

    let factor = 0;
    if (wl >= 380 && wl < 420) {
      factor = 0.35 + 0.65 * (wl - 380) / 40;
    } else if (wl >= 420 && wl <= 700) {
      factor = 1.0;
    } else if (wl > 700 && wl <= 780) {
      factor = 0.35 + 0.65 * (780 - wl) / 80;
    }

    const gamma = 0.82;
    const adjust = (c) => (c === 0 ? 0 : Math.round(255 * Math.pow(c * factor, gamma)));

    if (wl < 380) return { r: 168, g: 85, b: 247, str: '#a855f7', invisible: true };
    if (wl > 780) return { r: 239, g: 68, b: 68, str: '#ef4444', invisible: true };

    const R = adjust(r);
    const G = adjust(g);
    const B = adjust(b);
    return { r: R, g: G, b: B, str: `rgb(${R}, ${G}, ${B})`, invisible: false };
  }

  function getBandClassification(wl) {
    if (wl < 200) return { name: '真空紫外 (VUV)' };
    if (wl < 280) return { name: '深紫外 (UVC)' };
    if (wl < 315) return { name: '中紫外 (UVB)' };
    if (wl < 380) return { name: '近紫外 (UVA)' };
    if (wl < 430) return { name: '可见光 · 紫 (Violet)' };
    if (wl < 470) return { name: '可见光 · 蓝 (Blue)' };
    if (wl < 500) return { name: '可见光 · 青 (Cyan)' };
    if (wl < 560) return { name: '可见光 · 绿 (Green)' };
    if (wl < 590) return { name: '可见光 · 黄 (Yellow)' };
    if (wl < 620) return { name: '可见光 · 橙 (Orange)' };
    if (wl <= 780) return { name: '可见光 · 红 (Red)' };
    if (wl <= 1400) return { name: '近红外 (NIR)' };
    if (wl <= 3000) return { name: '短波红外 (SWIR)' };
    if (wl <= 8000) return { name: '中波红外 (MWIR)' };
    return { name: '长波/远红外 (LWIR)' };
  }

  function wlToX(wl) {
    const { rangeMin: min, rangeMax: max } = state;
    if (state.scaleMode === 'log') {
      const logMin = Math.log10(Math.max(1e-4, min));
      const logMax = Math.log10(Math.max(1e-3, max));
      const logVal = Math.log10(Math.max(1e-4, wl));
      return X_START + ((logVal - logMin) / (logMax - logMin)) * (X_END - X_START);
    }
    return X_START + ((wl - min) / (max - min)) * (X_END - X_START);
  }

  function xToWl(x) {
    const clamped = Math.max(X_START, Math.min(X_END, x));
    const ratio = (clamped - X_START) / (X_END - X_START);
    const { rangeMin: min, rangeMax: max } = state;
    if (state.scaleMode === 'log') {
      const logMin = Math.log10(Math.max(1e-4, min));
      const logMax = Math.log10(Math.max(1e-3, max));
      return Math.pow(10, logMin + ratio * (logMax - logMin));
    }
    return min + ratio * (max - min);
  }

  function getTicks(min, max, count = 10, isLog = false) {
    if (isLog) {
      const logMin = Math.floor(Math.log10(min));
      const logMax = Math.ceil(Math.log10(max));
      const list = [];
      for (let p = logMin; p <= logMax; p++) {
        const base = Math.pow(10, p);
        for (const m of [1, 2, 3, 5, 7]) {
          const val = base * m;
          if (val >= min * 0.999 && val <= max * 1.001) {
            list.push({ val, isMajor: m === 1, subTick: m !== 1 });
          }
        }
      }
      return list;
    }
    const span = max - min;
    const raw = span / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    let step = mag;
    for (const s of [1, 2, 2.5, 5, 10]) {
      if (mag * s >= raw) {
        step = mag * s;
        break;
      }
    }
    const start = Math.ceil(min / step) * step;
    const list = [];
    for (let v = start; v <= max + step * 0.001; v += step) {
      list.push({ val: Number(v.toPrecision(10)), isMajor: true, subTick: false });
    }
    return list;
  }

  function updateFlowRibbonTheme(dark) {
    const grad = byId('sl_flowGradient');
    if (grad) {
      const stops = grad.querySelectorAll('stop');
      const lightColors = [
        ['#bfdbfe', '0.95'],
        ['#dbeafe', '0.9'],
        ['#f8fafc', '0.98'],
        ['#fee2e2', '0.9'],
        ['#fecaca', '0.95']
      ];
      const darkColors = [
        ['#1e3a8a', '0.75'],
        ['#1d4ed8', '0.45'],
        ['#0f172a', '0.92'],
        ['#b91c1c', '0.45'],
        ['#7f1d1d', '0.75']
      ];
      const palette = dark ? darkColors : lightColors;
      stops.forEach((st, idx) => {
        if (palette[idx]) {
          st.setAttribute('stop-color', palette[idx][0]);
          st.setAttribute('stop-opacity', palette[idx][1]);
        }
      });
    }
    const blueTxt = byId('sl_flowBlueTxt');
    const blueSub = byId('sl_flowBlueSub');
    const redTxt = byId('sl_flowRedTxt');
    const redSub = byId('sl_flowRedSub');
    if (blueTxt) blueTxt.setAttribute('fill', dark ? '#93c5fd' : '#1d4ed8');
    if (blueSub) blueSub.setAttribute('fill', dark ? '#cbd5e1' : '#334155');
    if (redTxt) redTxt.setAttribute('fill', dark ? '#fca5a5' : '#b42318');
    if (redSub) redSub.setAttribute('fill', dark ? '#cbd5e1' : '#334155');
  }

  function renderChart() {
    const dark = isDarkTheme();
    updateFlowRibbonTheme(dark);

    const axisColor = dark ? '#334155' : '#cbd5e1';
    const textColor = dark ? '#94a3b8' : '#64748b';
    const titleColor = dark ? '#cbd5e1' : '#334155';
    const gridColor = dark ? 'rgba(51, 65, 85, 0.45)' : 'rgba(203, 213, 225, 0.65)';

    const gGrid = byId('sl_trackGrid');
    const gEnergy = byId('sl_trackEnergyAxis');
    const gWn = byId('sl_trackWnAxis');
    const gFreq = byId('sl_trackFreqAxis');
    const gBand = byId('sl_prismBandG');
    const gPillars = byId('sl_boundaryCapsulesG');
    const gWl = byId('sl_trackWlAxis');

    [gGrid, gEnergy, gWn, gFreq, gBand, gPillars, gWl].forEach((el) => {
      if (el) el.innerHTML = '';
    });

    const yBand = 240;
    const hBand = 50;

    if (state.rangeMin < 380) {
      const x1 = wlToX(state.rangeMin);
      const x2 = wlToX(Math.min(380, state.rangeMax));
      if (x2 > x1) {
        const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        bg.setAttribute('x', x1);
        bg.setAttribute('y', yBand);
        bg.setAttribute('width', x2 - x1);
        bg.setAttribute('height', hBand);
        bg.setAttribute('fill', dark ? '#1e1633' : '#f5f3ff');
        gBand.appendChild(bg);

        const hatch = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        hatch.setAttribute('x', x1);
        hatch.setAttribute('y', yBand);
        hatch.setAttribute('width', x2 - x1);
        hatch.setAttribute('height', hBand);
        hatch.setAttribute('fill', 'url(#sl_patUV)');
        gBand.appendChild(hatch);

        if (x2 - x1 > 50) {
          const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          txt.setAttribute('x', (x1 + x2) / 2);
          txt.setAttribute('y', yBand + 30);
          txt.setAttribute('text-anchor', 'middle');
          txt.setAttribute('fill', dark ? '#c084fc' : '#9333ea');
          txt.setAttribute('font-size', '10');
          txt.setAttribute('font-weight', '900');
          txt.setAttribute('font-family', 'Segoe UI, Microsoft YaHei UI, sans-serif');
          txt.setAttribute('letter-spacing', '0.08em');
          txt.textContent = '紫外 UV';
          gBand.appendChild(txt);
        }
      }
    }

    const visStart = Math.max(380, state.rangeMin);
    const visEnd = Math.min(780, state.rangeMax);
    if (visEnd > visStart) {
      const grad = byId('sl_visSpectrumGrad');
      grad.innerHTML = '';
      const slices = 70;
      for (let i = 0; i <= slices; i++) {
        const curr = visStart + ((visEnd - visStart) * i) / slices;
        const stop = document.createElementNS('http://www.w3.org/2000/svg', 'stop');
        stop.setAttribute('offset', `${((i / slices) * 100).toFixed(2)}%`);
        stop.setAttribute('stop-color', wavelengthToRGB(curr).str);
        grad.appendChild(stop);
      }
      const x1 = wlToX(visStart);
      const x2 = wlToX(visEnd);
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('x', x1);
      rect.setAttribute('y', yBand);
      rect.setAttribute('width', x2 - x1);
      rect.setAttribute('height', hBand);
      rect.setAttribute('fill', 'url(#sl_visSpectrumGrad)');
      gBand.appendChild(rect);
    }

    if (state.rangeMax > 780) {
      const x1 = wlToX(Math.max(780, state.rangeMin));
      const x2 = wlToX(state.rangeMax);
      if (x2 > x1) {
        const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        bg.setAttribute('x', x1);
        bg.setAttribute('y', yBand);
        bg.setAttribute('width', x2 - x1);
        bg.setAttribute('height', hBand);
        bg.setAttribute('fill', dark ? '#2a1215' : '#fef2f2');
        gBand.appendChild(bg);

        const hatch = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        hatch.setAttribute('x', x1);
        hatch.setAttribute('y', yBand);
        hatch.setAttribute('width', x2 - x1);
        hatch.setAttribute('height', hBand);
        hatch.setAttribute('fill', 'url(#sl_patIR)');
        gBand.appendChild(hatch);

        if (x2 - x1 > 50) {
          const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          txt.setAttribute('x', (x1 + x2) / 2);
          txt.setAttribute('y', yBand + 30);
          txt.setAttribute('text-anchor', 'middle');
          txt.setAttribute('fill', dark ? '#f87171' : '#dc2626');
          txt.setAttribute('font-size', '10');
          txt.setAttribute('font-weight', '900');
          txt.setAttribute('font-family', 'Segoe UI, Microsoft YaHei UI, sans-serif');
          txt.setAttribute('letter-spacing', '0.08em');
          txt.textContent = '红外 IR';
          gBand.appendChild(txt);
        }
      }
    }

    [
      { wl: 380, label: '380nm UV 边界', color: dark ? '#c084fc' : '#9333ea' },
      { wl: 780, label: '780nm IR 边界', color: dark ? '#f87171' : '#dc2626' }
    ].forEach((item) => {
      if (item.wl >= state.rangeMin && item.wl <= state.rangeMax) {
        const bx = wlToX(item.wl);
        const pillar = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        pillar.setAttribute('x1', bx);
        pillar.setAttribute('x2', bx);
        pillar.setAttribute('y1', yBand - 12);
        pillar.setAttribute('y2', yBand + hBand + 12);
        pillar.setAttribute('stroke', item.color);
        pillar.setAttribute('stroke-width', '1.8');
        pillar.setAttribute('stroke-dasharray', '3 3');
        gPillars.appendChild(pillar);

        const chip = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        chip.innerHTML = `
          <rect x="${bx - 40}" y="${yBand - 22}" width="80" height="15" rx="4" fill="${dark ? '#0f172a' : '#ffffff'}" stroke="${item.color}" stroke-width="1.2" filter="url(#sl_pillShadow)"/>
          <text x="${bx}" y="${yBand - 11}" text-anchor="middle" fill="${item.color}" font-size="8.5" font-weight="900" font-family="monospace">${item.label}</text>
        `;
        gPillars.appendChild(chip);
      }
    });

    function drawAxis(g, yPos, titleStr, minVal, maxVal, valToWlFn, formatFn) {
      const axisLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      axisLine.setAttribute('x1', X_START);
      axisLine.setAttribute('x2', X_END);
      axisLine.setAttribute('y1', yPos);
      axisLine.setAttribute('y2', yPos);
      axisLine.setAttribute('stroke', axisColor);
      axisLine.setAttribute('stroke-width', '1.5');
      g.appendChild(axisLine);

      const title = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      title.setAttribute('x', X_START);
      title.setAttribute('y', yPos - 21);
      title.setAttribute('fill', titleColor);
      title.setAttribute('font-size', '11.5');
      title.setAttribute('font-weight', '800');
      title.innerHTML = titleStr.replace(/(\[[^\]]+\])/, `<tspan font-size="9.5" fill="${textColor}">$1</tspan>`);
      g.appendChild(title);

      const tks = getTicks(minVal, maxVal, 9, state.scaleMode === 'log');
      tks.forEach(({ val, subTick }) => {
        const corrWl = valToWlFn(val);
        if (corrWl >= state.rangeMin && corrWl <= state.rangeMax) {
          const x = wlToX(corrWl);
          const tk = document.createElementNS('http://www.w3.org/2000/svg', 'line');
          tk.setAttribute('x1', x);
          tk.setAttribute('x2', x);
          tk.setAttribute('y1', subTick ? yPos - 3 : yPos - 6);
          tk.setAttribute('y2', yPos);
          tk.setAttribute('stroke', axisColor);
          tk.setAttribute('stroke-width', subTick ? '1' : '1.5');
          g.appendChild(tk);

          if (!subTick) {
            const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            txt.setAttribute('x', x);
            txt.setAttribute('y', yPos - 8);
            txt.setAttribute('text-anchor', 'middle');
            txt.setAttribute('font-size', '11');
            txt.setAttribute('font-family', 'Segoe UI, Microsoft YaHei UI, sans-serif');
            txt.setAttribute('font-weight', '500');
            txt.setAttribute('fill', textColor);
            txt.textContent = formatFn(val);
            g.appendChild(txt);
          }
        }
      });
    }

    drawAxis(gEnergy, 72, '光子能量 E (eV) [ hc/λ ]', HC_EV_NM / state.rangeMax, HC_EV_NM / state.rangeMin, (e) => HC_EV_NM / e, (v) => (v < 0.01 ? v.toExponential(1) : Number(v.toFixed(2))));
    drawAxis(gWn, 128, '绝对光学波数 ν̃ (cm⁻¹) [ 10⁷/λ ]', 1e7 / state.rangeMax, 1e7 / state.rangeMin, (k) => 1e7 / k, (v) => (v >= 10000 ? Math.round(v).toLocaleString('en-US') : Number(v.toFixed(0))));
    drawAxis(gFreq, 184, '光学频率 f (THz) [ c/λ ]', C_VAC_THZ / state.rangeMax, C_VAC_THZ / state.rangeMin, (f) => C_VAC_THZ / f, (v) => (v >= 1000 ? Math.round(v).toLocaleString('en-US') : Number(v.toFixed(1))));

    const yWl = 380;
    const lineWl = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    lineWl.setAttribute('x1', X_START);
    lineWl.setAttribute('x2', X_END);
    lineWl.setAttribute('y1', yWl);
    lineWl.setAttribute('y2', yWl);
    lineWl.setAttribute('stroke', axisColor);
    lineWl.setAttribute('stroke-width', '1.5');
    gWl.appendChild(lineWl);

    const titleWl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    titleWl.setAttribute('x', X_START);
    titleWl.setAttribute('y', yWl + 32);
    titleWl.setAttribute('fill', titleColor);
    titleWl.setAttribute('font-size', '11.5');
    titleWl.setAttribute('font-weight', '800');
    titleWl.innerHTML = `真空波长 <tspan fill="${dark ? '#fbbf24' : '#d97706'}">λ</tspan> (nm) ${state.scaleMode === 'log' ? '<tspan font-size="9.5" fill="#3b82f6">[对数 Log(λ)]</tspan>' : '<tspan font-size="9.5" fill="#2563eb">[线性 Linear]</tspan>'}`;
    gWl.appendChild(titleWl);

    const ticksWl = getTicks(state.rangeMin, state.rangeMax, 10, state.scaleMode === 'log');
    ticksWl.forEach(({ val, isMajor, subTick }) => {
      const x = wlToX(val);
      const tk = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      tk.setAttribute('x1', x);
      tk.setAttribute('x2', x);
      tk.setAttribute('y1', yWl);
      tk.setAttribute('y2', yWl + (isMajor ? 7 : subTick ? 3 : 5));
      tk.setAttribute('stroke', axisColor);
      tk.setAttribute('stroke-width', isMajor ? '1.5' : '1');
      gWl.appendChild(tk);

      if (isMajor || (!subTick && state.scaleMode === 'linear')) {
        const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        txt.setAttribute('x', x);
        txt.setAttribute('y', yWl + 18);
        txt.setAttribute('text-anchor', 'middle');
        txt.setAttribute('font-size', '10');
        txt.setAttribute('font-family', 'Segoe UI, Microsoft YaHei UI, sans-serif');
        txt.setAttribute('font-weight', '500');
        txt.setAttribute('fill', textColor);
        txt.textContent = val >= 10000 ? `${(val / 1000).toFixed(1)}k` : `${val}`;
        gWl.appendChild(txt);

        const gridLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        gridLine.setAttribute('x1', x);
        gridLine.setAttribute('x2', x);
        gridLine.setAttribute('y1', 60);
        gridLine.setAttribute('y2', yWl);
        gridLine.setAttribute('stroke', gridColor);
        gridLine.setAttribute('stroke-width', '1');
        gridLine.setAttribute('stroke-dasharray', '2 3');
        gGrid.appendChild(gridLine);
      }
    });

    renderMarkers();
    updateProbeLaserHUD();
    renderVectorRail();
  }

  function renderMarkers() {
    const g = byId('sl_trackMarkers');
    if (!g) return;
    g.innerHTML = '';
    const note = byId('sl_markerCountNote');
    const dark = isDarkTheme();
    const visible = state.markers
      .filter(m => Number.isFinite(m.wl) && m.wl >= state.rangeMin && m.wl <= state.rangeMax)
      .sort((a, b) => a.wl - b.wl);
    if (note) {
      note.textContent = state.markers.length > 0
        ? `当前已叠加 ${state.markers.length} 条参考标线（视窗内可见 ${visible.length} 条）`
        : '';
    }
    const list = byId('sl_markerList');
    list.replaceChildren();
    for (const m of state.markers) {
      const select = document.createElement('button'), remove = document.createElement('button');
      select.textContent = m.label;
      select.title = '定位到 ' + m.wl + ' nm';
      select.setAttribute('aria-pressed', String(Math.abs(state.lambda-m.wl)<0.05));
      select.onclick = () => { setProbeWl(m.wl); renderMarkers(); list.children[state.markers.indexOf(m)*2]?.focus(); };
      remove.textContent = '×';
      remove.setAttribute('aria-label', '删除标线 ' + m.label);
      remove.onclick = () => { state.markers = state.markers.filter(item => item!==m); renderMarkers(); };
      list.append(select,remove);
    }
    const ends = [-Infinity,-Infinity];
    visible.forEach(m => {
      const x = wlToX(m.wl);
      const col = wavelengthToRGB(m.wl).str;
      const tier = ends.findIndex(end => x - end >= 62);
      if (tier >= 0) ends[tier] = x;
      const yTop = tier === 0 ? 210 : 224;
      const item = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      item.innerHTML = `
        <line x1="${x}" x2="${x}" y1="${yTop + 8}" y2="294" stroke="${col}" stroke-width="1.5" stroke-dasharray="3 2" opacity="0.9"/>
        <circle cx="${x}" cy="240" r="3" fill="${col}" stroke="#ffffff" stroke-width="1"/>
        <rect x="${x - 28}" y="${yTop - 6}" width="56" height="14" rx="4" fill="${dark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.94)'}" stroke="${col}" stroke-width="1"/>
        <text x="${x}" y="${yTop + 4}" text-anchor="middle" fill="${dark ? '#e2e8f0' : '#0f172a'}" font-size="8.2" font-weight="800" font-family="monospace">${m.label}</text>
      `;
      if (tier < 0) item.querySelectorAll("rect,text").forEach(el => el.remove());
      g.appendChild(item);
    });
  }

  function updateProbeLaserHUD() {
    const wl = state.lambda;
    const inRange = wl >= state.rangeMin && wl <= state.rangeMax;
    byId('sl_trackProbe').style.opacity = inRange ? '1' : '0.2';

    const x = wlToX(Math.max(state.rangeMin, Math.min(state.rangeMax, wl)));
    byId('sl_probeLaserGlow').setAttribute('x1', x);
    byId('sl_probeLaserGlow').setAttribute('x2', x);
    byId('sl_probeLaserCore').setAttribute('stroke',
      document.documentElement.dataset.theme === 'dark' ? '#e2e8f0' : '#435774');
    byId('sl_probeLaserCore').setAttribute('x1', x);
    byId('sl_probeLaserCore').setAttribute('x2', x);
    byId('sl_reticleGroup').setAttribute('transform', `translate(${x}, 265)`);

    const rgb = wavelengthToRGB(wl);
    const wrap = svgRoot.closest('.pv-spectralab');
    if (wrap) wrap.style.setProperty('--sl-probe-color', rgb.str);
    byId('sl_probeGlowDot').style.backgroundColor = rgb.str;
    byId('sl_probeGlowDot').style.boxShadow = `0 0 8px ${rgb.str}`;
    byId('sl_probeLaserGlow').setAttribute('stroke', rgb.str);

    byId('sl_probeHudVal').textContent = wl >= 1000 ? `${wl.toFixed(2)} nm (${(wl / 1000).toFixed(4)} μm)` : `${wl.toFixed(2)} nm`;
    byId('sl_probeBandTag').textContent = getBandClassification(wl).name;
    if (!isDragging && window.innerWidth < 960) requestAnimationFrame(revealProbe);

    const safeX = Math.max(X_START + 38, Math.min(X_END - 38, x));
    for (const axis of ['Energy','Wn','Freq','Wl']) {
      for (const tick of byId('sl_track'+axis+'Axis').querySelectorAll('text[text-anchor="middle"]')) {
        const distance = Math.abs(Number(tick.getAttribute('x')) - safeX);
        tick.style.visibility = inRange && distance < 47 + tick.textContent.length * 3.5 ? 'hidden' : '';
      }
    }
    const ev = HC_EV_NM / wl;
    const wn = 1e7 / wl;
    const thz = C_VAC_THZ / wl;
    byId('sl_readEnergy').textContent = ev.toFixed(5) + ' eV';
    byId('sl_readWave').textContent = wn.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' cm⁻¹';
    byId('sl_readFreq').textContent = thz.toFixed(3) + ' THz';
    for (const pill of document.querySelectorAll('#sl_presetPillsTrack button')) {
      pill.setAttribute('aria-pressed', String(Math.abs(Number(pill.dataset.wl) - wl) < 1e-7));
    }

    byId('sl_hudBadgeE').setAttribute('transform', `translate(${safeX}, 72)`);
    byId('sl_hudValE').textContent = ev < 0.01 ? `${ev.toExponential(2)} eV` : `${ev.toFixed(3)} eV`;

    byId('sl_hudBadgeWn').setAttribute('transform', `translate(${safeX}, 128)`);
    byId('sl_hudValWn').textContent = `${Math.round(wn).toLocaleString('en-US')} cm⁻¹`;

    byId('sl_hudBadgeFreq').setAttribute('transform', `translate(${safeX}, 184)`);
    byId('sl_hudValFreq').textContent = `${thz.toFixed(1)} THz`;

    byId('sl_hudBadgeWl').setAttribute('transform', `translate(${safeX}, 380)`);
    byId('sl_hudValWl').textContent = wl >= 1000 ? `${(wl / 1000).toFixed(3)} μm` : `${wl.toFixed(1)} nm`;

    byId('sl_quickNm').value = Number(wl.toPrecision(12));
    const slider = byId('sl_sliderWl');
    slider.min = state.rangeMin;
    slider.max = state.rangeMax;
    slider.value = Math.max(state.rangeMin, Math.min(state.rangeMax, wl));
  }

  function renderVectorRail() {
    const g = byId('sl_trackVectorRail');
    g.innerHTML = '';
    if (!state.showRail) return;

    const dark = isDarkTheme();
    const a = state.shiftA;
    const b = state.shiftB;
    const hasA = a >= state.rangeMin && a <= state.rangeMax;
    const hasB = b >= state.rangeMin && b <= state.rangeMax;
    if (!hasA && !hasB) return;

    const y = 328;
    const xA = wlToX(a);
    const xB = wlToX(b);

    const railBg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    railBg.setAttribute('x', X_START);
    railBg.setAttribute('y', y - 13);
    railBg.setAttribute('width', X_END - X_START);
    railBg.setAttribute('height', 26);
    railBg.setAttribute('rx', 6);
    railBg.setAttribute('fill', dark ? 'rgba(15, 23, 42, 0.78)' : 'rgba(241, 245, 249, 0.92)');
    railBg.setAttribute('stroke', dark ? 'rgba(51, 65, 85, 0.75)' : '#cbd5e1');
    railBg.setAttribute('stroke-width', 1);
    g.appendChild(railBg);

    const title = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    title.setAttribute('x', X_START + 10);
    title.setAttribute('y', y + 4);
    title.setAttribute('font-size', '9.5');
    title.setAttribute('font-weight', '900');
    title.setAttribute('fill', dark ? '#64748b' : '#94a3b8');
    title.setAttribute('letter-spacing', '0.06em');
    title.textContent = '位移向量轨 VECTOR RAIL';
    g.appendChild(title);

    if (hasA && hasB) {
      const isRed = b > a;
      const isBlue = b < a;
      const col = isRed ? '#ef4444' : isBlue ? '#3b82f6' : '#64748b';
      const marker = isRed ? 'url(#sl_markerArrowRed)' : isBlue ? 'url(#sl_markerArrowBlue)' : '';

      const vecLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      vecLine.setAttribute('x1', xA);
      vecLine.setAttribute('x2', xB);
      vecLine.setAttribute('y1', y);
      vecLine.setAttribute('y2', y);
      vecLine.setAttribute('stroke', col);
      vecLine.setAttribute('stroke-width', '2.8');
      if (Math.abs(xB - xA) > 16 && marker) {
        vecLine.setAttribute('marker-end', marker);
      }
      g.appendChild(vecLine);

      const midX = Math.max(X_START + 60, Math.min(X_END - 60, (xA + xB) / 2));
      const dNm = b - a;
      const dEv = HC_EV_NM / b - HC_EV_NM / a;
      const dMev = dEv * 1000;
      const energyStr = Math.abs(dEv) < 0.2
        ? `${dMev >= 0 ? '+' : '−'}${Math.abs(dMev).toFixed(1)}meV`
        : `${dEv >= 0 ? '+' : '−'}${Math.abs(dEv).toFixed(2)}eV`;
      const leader = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      leader.setAttribute('x1', midX);
      leader.setAttribute('x2', midX);
      leader.setAttribute('y1', y - 14);
      leader.setAttribute('y2', y - 4);
      leader.setAttribute('stroke', col);
      leader.setAttribute('stroke-width', '1');
      leader.setAttribute('stroke-dasharray', '2 2');
      g.appendChild(leader);

      const bubble = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      bubble.innerHTML = `
        <rect x="${midX - 58}" y="${y - 34}" width="116" height="20" rx="5" fill="${dark ? '#0f172a' : '#ffffff'}" stroke="${col}" stroke-width="1.2" filter="url(#sl_pillShadow)"/>
        <text x="${midX}" y="${y - 21}" text-anchor="middle" fill="${col}" font-size="9.5" font-weight="900" font-family="monospace">${dNm >= 0 ? '+' : '−'}${Math.abs(dNm).toFixed(1)}nm (${energyStr})</text>
      `;
      g.appendChild(bubble);
    }

    let labelXA = xA;
    let labelXB = xB;
    if (hasA && hasB && Math.abs(xB - xA) < 48) {
      const halfGap = (48 - Math.abs(xB - xA)) / 2;
      if (xA <= xB) {
        labelXA = xA - halfGap;
        labelXB = xB + halfGap;
      } else {
        labelXA = xA + halfGap;
        labelXB = xB - halfGap;
      }
    }

    if (hasA) {
      const gA = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      gA.innerHTML = `
        <circle cx="${xA}" cy="${y}" r="5.5" fill="#2563eb" stroke="#ffffff" stroke-width="1.8" filter="url(#sl_pillShadow)"/>
        <rect x="${labelXA - 20}" y="${y + 8}" width="40" height="13" rx="3" fill="#2563eb"/>
        <text x="${labelXA}" y="${y + 17}" text-anchor="middle" fill="#ffffff" font-size="8.5" font-weight="900">起点 A</text>
      `;
      g.appendChild(gA);
    }

    if (hasB) {
      const gB = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      gB.innerHTML = `
        <circle cx="${xB}" cy="${y}" r="5.5" fill="#f59e0b" stroke="#ffffff" stroke-width="1.8" filter="url(#sl_pillShadow)"/>
        <rect x="${labelXB - 20}" y="${y + 8}" width="40" height="13" rx="3" fill="#d97706"/>
        <text x="${labelXB}" y="${y + 17}" text-anchor="middle" fill="#ffffff" font-size="8.5" font-weight="900">终点 B</text>
      `;
      g.appendChild(gB);
    }
  }

  function syncMatrix(source = null) {
    const wl = state.lambda;
    if (!Number.isFinite(wl) || wl <= 0) return;

    const um = wl / 1000;
    const ev = HC_EV_NM / wl;
    const mev = ev * 1000;
    const angstrom = wl * 10;
    const wn = 1e7 / wl;
    const thz = C_VAC_THZ / wl;
    const kjmol = ev * EV_TO_KJMOL;
    const kcalmol = kjmol * KJMOL_TO_KCAL;
    if (source !== 'sl_inp_raman') byId('sl_inp_raman').setCustomValidity('');
    const ramanShift = 1e7 * (1 / state.laserWl - 1 / wl);
    const periodFs = (1 / (thz * 1e12)) * 1e15;
    const tempWien = WIEN_B / wl;
    const nmPerMev = (wl * wl) / (HC_EV_NM * 1000);
    const momentum = (PLANCK_H / (wl * 1e-9)).toExponential(3);

    if (source !== 'sl_inp_nm') byId('sl_inp_nm').value = Number(wl.toPrecision(8));
    if (source !== 'sl_inp_um') byId('sl_inp_um').value = Number(um.toPrecision(7));
    if (source !== 'sl_inp_ev') byId('sl_inp_ev').value = Number(ev.toPrecision(8));
    if (source !== 'sl_inp_wn') byId('sl_inp_wn').value = Number(wn.toPrecision(8));
    if (source !== 'sl_inp_thz') byId('sl_inp_thz').value = Number(thz.toPrecision(8));
    if (source !== 'sl_inp_kjmol') byId('sl_inp_kjmol').value = Number(kjmol.toPrecision(8));
    if (source !== 'sl_inp_raman') byId('sl_inp_raman').value = Number(ramanShift.toFixed(2));

    byId('sl_label_angstrom').textContent = `${angstrom.toFixed(1)} Å`;
    byId('sl_label_mev').textContent = `${mev.toFixed(1)} meV`;
    byId('sl_label_kcal').textContent = `${kcalmol.toFixed(1)} kcal/mol`;
    byId('sl_label_ramanType').textContent = Math.abs(ramanShift) < 0.05
      ? 'Rayleigh 弹性线'
      : ramanShift > 0 ? 'Stokes 红移散射' : 'Anti-Stokes 蓝移散射';

    byId('sl_outPeriod').textContent = periodFs >= 1 ? `${periodFs.toFixed(2)} fs` : `${(periodFs * 1000).toFixed(1)} as`;
    byId('sl_outJacobian').textContent = `${nmPerMev.toFixed(3)} nm/meV`;
    byId('sl_outWien').textContent = `${Math.round(tempWien).toLocaleString('en-US')} K · ${momentum} N·s`;

    updateProbeLaserHUD();
  }

  function setProbeWl(newWl, source = null) {
    if (!Number.isFinite(newWl) || newWl <= 0) return;
    state.lambda = newWl;

    if (newWl < state.rangeMin || newWl > state.rangeMax) {
      if (newWl < 350 || newWl > 850) {
        state.rangeMin = newWl * 0.7;
        state.rangeMax = newWl * 1.35;
        byId('sl_domainSelect').value = 'custom';
        byId('sl_customRangeDrawer').classList.add('active');
        byId('sl_inputCustomMin').value = Math.round(state.rangeMin);
        byId('sl_inputCustomMax').value = Math.round(state.rangeMax);
      } else {
        state.rangeMin = 350;
        state.rangeMax = 850;
        byId('sl_domainSelect').value = 'visFocus';
        byId('sl_customRangeDrawer').classList.remove('active');
      }
      renderChart();
    } else {
      updateProbeLaserHUD();
    }

    syncMatrix(source);
    for (const input of document.querySelectorAll('[id^="sl_inp_"]')) {
      if (input.id !== source) { input.setCustomValidity(''); input.removeAttribute('aria-invalid'); }
    }
    byId('sl_markerList').querySelectorAll('[aria-pressed]').forEach((btn,i) =>
      btn.setAttribute('aria-pressed', String(Math.abs(state.markers[i].wl-state.lambda)<0.05)));
  }

  function toNm(val, u) {
    switch (u) {
      case 'nm': return val;
      case 'um': return val * 1000;
      case 'ev': return HC_EV_NM / val;
      case 'mev': return (HC_EV_NM * 1000) / val;
      case 'wn': return 1e7 / val;
      case 'thz': return C_VAC_THZ / val;
      default: return val;
    }
  }

  function fromNm(wl, u) {
    switch (u) {
      case 'nm': return wl;
      case 'um': return wl / 1000;
      case 'ev': return HC_EV_NM / wl;
      case 'mev': return (HC_EV_NM * 1000) / wl;
      case 'wn': return 1e7 / wl;
      case 'thz': return C_VAC_THZ / wl;
      default: return wl;
    }
  }

  function updateShift() {
    const a = state.shiftA;
    const b = state.shiftB;
    if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return;

    byId('sl_dotShiftA').style.backgroundColor = wavelengthToRGB(a).str;
    byId('sl_dotShiftB').style.backgroundColor = wavelengthToRGB(b).str;

    const dNm = b - a;
    const dEv = HC_EV_NM / b - HC_EV_NM / a;
    const dMev = dEv * 1000;
    const dWn = 1e7 / b - 1e7 / a;
    const z = (b - a) / a;
    const zTerm = Math.pow(1 + z, 2);
    const beta = (zTerm - 1) / (zTerm + 1);

    const banner = byId('sl_verdictBox');
    const title = byId('sl_verdictTitle');
    const desc = byId('sl_verdictDesc');

    const fmtSign = (v, d, u = '') => `${v > 1e-12 ? '+' : v < -1e-12 ? '−' : ''}${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: d })}${u ? ' ' + u : ''}`;

    if (Math.abs(dNm) < 1e-7) {
      banner.className = 'sl-verdict-box zero';
      title.textContent = '零位移 (Zero Shift)';
      desc.textContent = '起点与终点波长严格一致，能量与波数差为零';
    } else if (dNm > 0) {
      banner.className = 'sl-verdict-box red';
      title.textContent = '红移 (Redshift · λ 增大 · E 降低)';
      desc.textContent = '相对于 A，B 的波长增加，光子能量降低。';
    } else {
      banner.className = 'sl-verdict-box blue';
      title.textContent = '蓝移 (Blueshift · λ 减小 · E 升高)';
      desc.textContent = '相对于 A，B 的波长减小，光子能量升高。';
    }

    byId('sl_verdictZ').textContent = fmtSign(z, 4);
    byId('sl_outDeltaNm').textContent = fmtSign(dNm, 2, 'nm');
    byId('sl_outDeltaEv').textContent = `${fmtSign(dEv, 4, 'eV')} (${fmtSign(dMev, 1, 'meV')})`;
    byId('sl_outDeltaWn').textContent = fmtSign(dWn, 2, 'cm⁻¹');
    byId('sl_outDeltaSpeed').textContent = `v ≈ ${fmtSign(beta, 4)} c`;

    renderVectorRail();
  }

  function syncShiftBoxes() {
    byId('sl_inpShiftA').value = Number(fromNm(state.shiftA, state.shiftUnit).toPrecision(8));
    byId('sl_inpShiftB').value = Number(fromNm(state.shiftB, state.shiftUnit).toPrecision(8));
  }

  [
    ['sl_inp_nm', (v) => setProbeWl(v, 'sl_inp_nm')],
    ['sl_inp_um', (v) => setProbeWl(v * 1000, 'sl_inp_um')],
    ['sl_inp_ev', (v) => setProbeWl(HC_EV_NM / v, 'sl_inp_ev')],
    ['sl_inp_wn', (v) => setProbeWl(1e7 / v, 'sl_inp_wn')],
    ['sl_inp_thz', (v) => setProbeWl(C_VAC_THZ / v, 'sl_inp_thz')],
    ['sl_inp_kjmol', (v) => setProbeWl(HC_EV_NM / (v / EV_TO_KJMOL), 'sl_inp_kjmol')]
  ].forEach(([id, fn]) => {
    const el = byId(id);
    if (!el) return;
    el.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      const valid = Number.isFinite(val) && val > 0;
      el.setCustomValidity(valid ? '' : '请输入有限正数');
      el.setAttribute('aria-invalid',String(!valid));
      if (valid) fn(val);
      else notify('请输入有限正数，其他读数仍为上次结果');
    });
  });

  byId('sl_inp_raman')?.addEventListener('input', (e) => {
    const shift = parseFloat(e.target.value);
    if (!Number.isFinite(shift)) return;
    const invWl = (1 / state.laserWl) - (shift / 1e7);
    e.target.setCustomValidity(invWl > 0 ? '' : '频移超过激发波数，无法换算');
    if (invWl > 0) setProbeWl(1 / invWl, 'sl_inp_raman');
  });

  byId('sl_ramanLaser')?.addEventListener('change', (e) => {
    const nextLaser = parseFloat(e.target.value);
    if (Number.isFinite(nextLaser) && nextLaser > 0) {
      state.laserWl = nextLaser;
      syncMatrix();
    }
  });

  const hitArea = byId('sl_interactionHitArea');
  let isDragging = false;
  // Keep the current reading visible when the ruler is wider than its viewport.
  const viewport = svgRoot.parentElement;
  function revealProbe() {
    if (isDragging || viewport.scrollWidth <= viewport.clientWidth) return;
    const bounds = viewport.getBoundingClientRect();
    const probe = byId('sl_reticleGroup').getBoundingClientRect();
    const offset = probe.left + probe.width / 2 - bounds.left;
    if (offset < 55 || offset > bounds.width - 55) {
      viewport.scrollLeft += offset - bounds.width / 2;
    }
  }
  new ResizeObserver(revealProbe).observe(viewport);
  function handleDrag(clientX) {
    const pt = svgRoot.createSVGPoint();
    pt.x = clientX;
    pt.y = 0;
    const ctm = svgRoot.getScreenCTM();
    if (!ctm) return;
    const loc = pt.matrixTransform(ctm.inverse());
    setProbeWl(xToWl(loc.x));
  }

  hitArea.addEventListener('pointerdown', (e) => {
    isDragging = true;
    hitArea.setPointerCapture(e.pointerId);
    handleDrag(e.clientX);
  });
  hitArea.addEventListener('pointermove', (e) => {
    if (isDragging) handleDrag(e.clientX);
  });
  hitArea.addEventListener('pointerup', (e) => {
    isDragging = false;
    hitArea.releasePointerCapture(e.pointerId);
  });
  hitArea.addEventListener('pointercancel', () => {
    isDragging = false;
  });

  byId('sl_quickNm').addEventListener('change', event => {
    const wl = event.target.valueAsNumber;
    if (!Number.isFinite(wl) || wl <= 0 || !Number.isFinite(1e7 / wl) || !Number.isFinite(1.35 * wl)) {
      event.target.value = Number(state.lambda.toPrecision(12));
      notify('请输入有效的正波长 (nm)');
      return;
    }
    setProbeWl(wl);
  });
  byId('sl_quickNm').addEventListener('keydown', event => {
    if (event.key === 'Enter') event.target.blur();
  });
  byId('sl_sliderWl').addEventListener('input', (e) => setProbeWl(parseFloat(e.target.value)));
  byId('sl_btnStepSub').addEventListener('click', () => setProbeWl(Math.max(1, state.lambda - 1)));
  byId('sl_btnStepAdd').addEventListener('click', () => setProbeWl(state.lambda + 1));

  document.addEventListener('keydown', (e) => {
    if (!e.target?.closest?.('.pv-spectralab')) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    const step = e.shiftKey ? 10 : 1;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setProbeWl(Math.max(1, state.lambda - step));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setProbeWl(state.lambda + step);
    }
  });

  byId('sl_domainSelect').addEventListener('change', (e) => {
    const k = e.target.value;
    if (k === 'custom') {
      byId('sl_customRangeDrawer').classList.add('active');
      byId('sl_inputCustomMin').value = state.rangeMin;
      byId('sl_inputCustomMax').value = state.rangeMax;
    } else {
      byId('sl_customRangeDrawer').classList.remove('active');
      state.rangeMin = DOMAINS[k][0];
      state.rangeMax = DOMAINS[k][1];
      renderChart();
    }
  });

  byId('sl_btnApplyCustom').addEventListener('click', () => {
    const mn = parseFloat(byId('sl_inputCustomMin').value);
    const mx = parseFloat(byId('sl_inputCustomMax').value);
    const err = byId('sl_customRangeError');
    if (!Number.isFinite(mn) || !Number.isFinite(mx) || mn <= 0 || mx <= mn) {
      err.textContent = '参数非法：终止波长必须大于起始波长且为正数';
      return;
    }
    err.textContent = '';
    state.rangeMin = mn;
    state.rangeMax = mx;
    renderChart();
  });

  byId('sl_btnScaleLinear').addEventListener('click', () => {
    state.scaleMode = 'linear';
    byId('sl_btnScaleLinear').classList.add('sl-btn-active');
    byId('sl_btnScaleLog').classList.remove('sl-btn-active');
    renderChart();
  });

  byId('sl_btnScaleLog').addEventListener('click', () => {
    state.scaleMode = 'log';
    byId('sl_btnScaleLog').classList.add('sl-btn-active');
    byId('sl_btnScaleLinear').classList.remove('sl-btn-active');
    renderChart();
  });

  const toggleRailBtn = byId('sl_toggleRailBtn');
  if (toggleRailBtn) {
    toggleRailBtn.addEventListener('click', () => {
      state.showRail = !state.showRail;
      toggleRailBtn.classList.toggle('sl-btn-active', state.showRail);
      toggleRailBtn.setAttribute('aria-pressed', String(state.showRail));
      renderVectorRail();
    });
  }

  byId('sl_selectShiftUnit').addEventListener('change', (e) => {
    state.shiftUnit = e.target.value;
    syncShiftBoxes();
    updateShift();
  });

  byId('sl_inpShiftA').addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    if (Number.isFinite(val) && val > 0) {
      state.shiftA = toNm(val, state.shiftUnit);
      updateShift();
    }
  });

  byId('sl_inpShiftB').addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    if (Number.isFinite(val) && val > 0) {
      state.shiftB = toNm(val, state.shiftUnit);
      updateShift();
    }
  });

  byId('sl_btnSwapShift').addEventListener('click', () => {
    const tmp = state.shiftA;
    state.shiftA = state.shiftB;
    state.shiftB = tmp;
    syncShiftBoxes();
    updateShift();
  });

  document.querySelectorAll('[data-sl-shift-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.slShiftPreset;
      if (id === 'energy') {
        state.shiftUnit = 'ev';
        byId('sl_selectShiftUnit').value = 'ev';
        state.shiftA = HC_EV_NM / 1.902;
        state.shiftB = HC_EV_NM / 1.872;
      } else if (id === 'wavelength') {
        state.shiftUnit = 'nm';
        byId('sl_selectShiftUnit').value = 'nm';
        state.shiftA = 660.0;
        state.shiftB = 637.0;
      } else if (id === 'stokes') {
        state.shiftUnit = 'nm';
        byId('sl_selectShiftUnit').value = 'nm';
        state.shiftA = 532.0;
        state.shiftB = 1 / (1 / 532 - 524.84 / 1e7);
      }
      syncShiftBoxes();
      updateShift();
    });
  });

  byId('sl_btnSendA').addEventListener('click', () => {
    state.shiftA = state.lambda;
    syncShiftBoxes();
    updateShift();
    notify(`已将 ${state.lambda.toFixed(2)} nm 设为起点 A`);
  });

  byId('sl_btnSendB').addEventListener('click', () => {
    state.shiftB = state.lambda;
    syncShiftBoxes();
    updateShift();
    notify(`已将 ${state.lambda.toFixed(2)} nm 设为终点 B`);
  });

  byId('sl_resetStdBtn').addEventListener('click', () => {
    state.rangeMin = 350;
    state.rangeMax = 850;
    state.laserWl = 532.0;
    state.showRail = true;
    if (toggleRailBtn) {
      toggleRailBtn.classList.add('sl-btn-active');
      toggleRailBtn.setAttribute('aria-pressed', 'true');
    }
    const laserSel = byId('sl_ramanLaser');
    if (laserSel) laserSel.value = '532';
    byId('sl_domainSelect').value = 'visFocus';
    byId('sl_customRangeDrawer').classList.remove('active');
    byId('sl_btnScaleLinear').click();
    setProbeWl(532.0);
    state.shiftUnit = 'nm';
    byId('sl_selectShiftUnit').value = 'nm';
    state.shiftA = 652.0;
    state.shiftB = 662.5;
    syncShiftBoxes();
    updateShift();
    notify('已恢复 532 nm 绿光基准');
  });

  const pillsTrack = byId('sl_presetPillsTrack');
  PRESET_LINES.forEach((item) => {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'sl-preset-pill';
    const rgb = wavelengthToRGB(item.wl);
    pill.innerHTML = `
      <span class="sl-preset-dot" style="background-color:${rgb.str};"></span>
      <span>${item.wl} nm</span>
    `;
    pill.dataset.wl = String(item.wl);
    pill.title = item.name + ' · ' + item.desc;
    pill.addEventListener('click', () => {
      setProbeWl(item.wl);
      notify(`已聚焦: ${item.name}`);
    });
    pillsTrack.appendChild(pill);
  });

  byId('sl_btnCopyAll').addEventListener('click', () => {
    const wl = state.lambda;
    const raman = 1e7 * (1 / state.laserWl - 1 / wl);
    const txt = [
      '=== SpectraLab 光谱多物理量速查报告 ===',
      `波长 λ: ${wl.toFixed(6)} nm (${(wl / 1000).toFixed(6)} μm / ${(wl * 10).toFixed(2)} Å)`,
      `光子能量 E: ${(HC_EV_NM / wl).toFixed(6)} eV (${((HC_EV_NM / wl) * 1000).toFixed(3)} meV)`,
      `绝对光学波数 ν̃: ${(1e7 / wl).toFixed(3)} cm⁻¹`,
      `相对拉曼频移 Δν̃ (vs ${state.laserWl} nm): ${raman.toFixed(2)} cm⁻¹`,
      `光学频率 f: ${(C_VAC_THZ / wl).toFixed(6)} THz`,
      `摩尔能量: ${((HC_EV_NM / wl) * EV_TO_KJMOL).toFixed(3)} kJ/mol (${((HC_EV_NM / wl) * EV_TO_KJMOL * KJMOL_TO_KCAL).toFixed(3)} kcal/mol)`,
      `波段归属: ${getBandClassification(wl).name}`
    ].join('\n');
    writeClipboard(txt, '已复制全套物理量参数报告');
  });

  byId('sl_btnCopyMd').addEventListener('click', () => {
    const wl = state.lambda;
    const raman = 1e7 * (1 / state.laserWl - 1 / wl);
    const md = `| 物理参量 (Physical Quantity) | 严格数值 (Value) | 标准单位 (Unit) |
| :--- | :--- | :--- |
| **真空波长 (Wavelength λ)** | ${wl.toFixed(5)} | nm |
| **光子能量 (Photon Energy E)** | ${(HC_EV_NM / wl).toFixed(5)} | eV |
| **绝对光学波数 (Absolute Wavenumber ν̃)** | ${(1e7 / wl).toFixed(2)} | cm⁻¹ |
| **拉曼频移 (vs ${state.laserWl} nm)** | ${raman.toFixed(2)} | cm⁻¹ |
| **光学频率 (Frequency f)** | ${(C_VAC_THZ / wl).toFixed(4)} | THz |
| **摩尔光化学能 (Molar Energy)** | ${((HC_EV_NM / wl) * EV_TO_KJMOL).toFixed(3)} | kJ/mol |`;
    writeClipboard(md, '已复制为 Markdown 表格');
  });

  byId('sl_btnCopyShift').addEventListener('click', () => {
    const a = state.shiftA;
    const b = state.shiftB;
    const z = (b - a) / a;
    const dEv = HC_EV_NM / b - HC_EV_NM / a;
    const r = [
      '=== SpectraLab 红蓝移测定报告 ===',
      `参考态起点 A: ${a.toFixed(3)} nm (E = ${(HC_EV_NM / a).toFixed(4)} eV)`,
      `测量态终点 B: ${b.toFixed(3)} nm (E = ${(HC_EV_NM / b).toFixed(4)} eV)`,
      `位移性质: ${b > a ? '红移 (Redshift)' : b < a ? '蓝移 (Blueshift)' : '零位移'}`,
      `波长差 Δλ: ${b - a >= 0 ? '+' : '−'}${Math.abs(b - a).toFixed(4)} nm`,
      `能量差 ΔE: ${dEv >= 0 ? '+' : '−'}${Math.abs(dEv).toFixed(5)} eV (${dEv >= 0 ? '+' : '−'}${Math.abs(dEv * 1000).toFixed(2)} meV)`,
      `波数差 Δν̃: ${1e7 / b - 1e7 / a >= 0 ? '+' : '−'}${Math.abs(1e7 / b - 1e7 / a).toFixed(2)} cm⁻¹`,
      `红移量 z: ${z >= 0 ? '+' : '−'}${Math.abs(z).toFixed(5)}`
    ].join('\n');
    writeClipboard(r, '已复制红蓝移分析报告');
  });

  byId('sl_exportSvgBtn').addEventListener('click', () => {
    const serializer = new XMLSerializer();
    const copy = svgRoot.cloneNode(true);
    const paper = document.createElementNS(svgRoot.namespaceURI, 'rect');
    paper.setAttribute('width', '100%');
    paper.setAttribute('height', '100%');
    paper.setAttribute('fill', getComputedStyle(document.querySelector('.sl-instrument')).backgroundColor);
    copy.prepend(paper);
    copy.querySelector('#sl_interactionHitArea')?.remove();
    const source = serializer.serializeToString(copy);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = globalThis.ExportNames
      ? ExportNames.file('PolarisView_SpectralAxis', `${state.lambda.toFixed(1)}nm`, 'svg')
      : `PolarisView_SpectralAxis_${state.lambda.toFixed(1)}nm.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify('已导出四轴对齐矢量标尺 SVG');
  });

  const themeObserver = new MutationObserver(() => renderChart());
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  if (typeof bindReferenceActions === 'function' && typeof toggleTheme === 'function') {
    bindReferenceActions({ toggleTheme });
  }

  function applyHashProbe() {
    const rawHash = (location.hash || '').replace(/^#/, '');
    if (!rawHash || !rawHash.includes('wl=')) return;
    const params = new URLSearchParams(rawHash);
    const wl = parseFloat(params.get('wl'));
    const laser = parseFloat(params.get('laser'));
    const peak = params.get('peak');
    if (Number.isFinite(laser) && laser > 0) {
      state.laserWl = laser;
      const sel = byId('sl_ramanLaser');
      if (sel && [...sel.options].some(o => Math.abs(parseFloat(o.value) - laser) < 0.2)) {
        sel.value = [...sel.options].find(o => Math.abs(parseFloat(o.value) - laser) < 0.2).value;
      }
    }
    if (Number.isFinite(wl) && wl > 1 && wl < 100000) {
      setProbeWl(wl);
      if (peak) notify(`已从 Raman/PL 定位峰位: ${peak} (${wl.toFixed(2)} nm)`);
    }
  }

  byId('sl_markerPackSelect')?.addEventListener('change', (e) => {
    const key = e.target.value;
    if (key === 'none' || !MARKER_PACKS[key]) {
      state.markers = [];
      renderMarkers();
      return;
    }
    state.markers = MARKER_PACKS[key].map(item => ({ ...item }));
    if (key === 'telecom' && state.rangeMax < 1600) {
      state.rangeMin = 700;
      state.rangeMax = 1700;
      byId('sl_domainSelect').value = 'wideOptical';
      renderChart();
    } else {
      renderMarkers();
    }
    notify(`已叠加 ${state.markers.length} 条参考标线`);
  });

  byId('sl_btnPinMarker')?.addEventListener('click', () => {
    const wl = Number(state.lambda.toFixed(2));
    const label = wl >= 1000 ? `${(wl / 1000).toFixed(2)}μm` : `${wl.toFixed(1)}nm`;
    if (!state.markers.some(m => Math.abs(m.wl - wl) < 0.05)) {
      state.markers.push({ wl, label });
    }
    renderMarkers();
    notify(`已固定标线 ${label}`);
  });

  byId('sl_btnClearMarkers')?.addEventListener('click', () => {
    state.markers = [];
    const sel = byId('sl_markerPackSelect');
    if (sel) sel.value = 'none';
    renderMarkers();
    notify('已清空参考标线');
  });

  window.addEventListener('hashchange', applyHashProbe);

  renderChart();
  syncMatrix();
  syncShiftBoxes();
  updateShift();
  applyHashProbe();
})();
