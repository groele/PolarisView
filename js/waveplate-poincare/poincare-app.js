/**
 * poincare-app.js
 * 波片旋转 · 偏振态演化与庞加莱球模块
 */
(function () {
  "use strict";

  let api = null;

  function initPoincare() {
    if (api) return api;
    const root = document.getElementById("poincareStage");
    if (!root) return null;

    const factory = () => {
  'use strict';

  /* =========================================================
   *  物理：琼斯矢量 / 斯托克斯 / 椭圆参数
   * ========================================================= */
  const DEG = Math.PI / 180;

  let palette;
  let darkCanvas;
  function readPalette() {
    const tokens = getComputedStyle(root);
    darkCanvas = document.body.dataset.theme === 'dark';
    const color = token => tokens.getPropertyValue(token).trim();
    palette = {
      fast: color('--fast'), slow: color('--slow'), input: color('--input'),
      output: color('--output'), traj: color('--traj'), violet: color('--violet'),
      ink: color('--ink'), inkDim: color('--ink-dim'), muted: color('--muted'),
      canvas: color('--panel'), neutral: darkCanvas ? '#8b9bb0' : '#66758b',
      edge: darkCanvas ? '148,163,184' : '51,65,85'
    };
  }

  function guide(opacity) {
    return 'rgba(' + palette.edge + ',' + opacity + ')';
  }

  readPalette();

  const { cpx, cmul, jonesWaveplateOut, stokesFromJones } = window.PolarizationPhysics;

  function jonesOut(thetaDeg, deltaDeg, alphaDeg) {
    // Retain the animation's phase reference (fast axis = 0).
    const phase = cpx(Math.cos(deltaDeg * DEG / 2), Math.sin(deltaDeg * DEG / 2));
    const [Ex, Ey] = jonesWaveplateOut(alphaDeg, thetaDeg, deltaDeg);
    return { Ex: cmul(Ex, phase), Ey: cmul(Ey, phase) };
  }

  function stokes(Ex, Ey) {
    const { s0, s1, s2, s3 } = stokesFromJones([Ex, Ey]);
    // This view's S3 uses the sign defined in its handedness readout.
    return { S0: s0, S1: s1 * s0, S2: s2 * s0, S3: -s3 * s0 };
  }

  // 椭圆参数：A 长半轴、B 短半轴、ψ 方位角、χ 椭率角
  function metrics(Ex, Ey) {
    const { S0, S1, S2, S3 } = stokes(Ex, Ey);
    const p = Math.hypot(S1, S2);
    const A = Math.sqrt(Math.max(0, (S0 + p) / 2));
    const B = Math.sqrt(Math.max(0, (S0 - p) / 2));
    const psi = 0.5 * Math.atan2(S2, S1) / DEG;
    const chi = 0.5 * Math.atan2(S3, p) / DEG;
    return { A, B, psi, chi, S0, S1, S2, S3 };
  }

  // 电场矢量轨迹 E(t) = Re[E0·e^{−iωt}]
  function sampleEllipse(Ex, Ey, t) {
    return {
      x: Ex.re * Math.cos(t) + Ex.im * Math.sin(t),
      y: Ey.re * Math.cos(t) + Ey.im * Math.sin(t),
    };
  }
  function ellipsePts(Ex, Ey, n) {
    const out = [];
    for (let i = 0; i < n; i++) {
      out.push(sampleEllipse(Ex, Ey, (i / n) * 2 * Math.PI));
    }
    return out;
  }
  // 逆时针旋转为 true（屏幕坐标系 x 右、y 上）
  function rotationCCW(Ex, Ey) {
    const p0 = sampleEllipse(Ex, Ey, 0);
    const p1 = sampleEllipse(Ex, Ey, 0.12);
    return (p0.x * p1.y - p0.y * p1.x) > 0;
  }

  /* =========================================================
   *  状态
   * ========================================================= */
  const state = {
    plateType: 'qwp',
    deltaDeg: 90,
    alphaDeg: 0,
    thetaDeg: 0,
    nPoints: 37,
    stepDeg: 10,
    playing: true,
    speed: 45, // 度/秒
  };

  /* =========================================================
   *  画布准备（DPR 高清）
   * ========================================================= */
  function setupCanvas(id, W, H) {
    const c = document.getElementById(id);
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    c.width = W * dpr;
    c.height = H * dpr;
    c.style.aspectRatio = `${W} / ${H}`;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { c, ctx, W, H };
  }

  const main = setupCanvas('mainCanvas', 860, 390);
  const wheel = setupCanvas('wheelCanvas', 600, 600);
  const poinc = setupCanvas('poincareCanvas', 600, 600);

  /* =========================================================
   *  通用绘图工具
   * ========================================================= */
  function clear(ctx, W, H) {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = palette.canvas;
    ctx.fillRect(0, 0, W, H);
    // 细网格
    ctx.strokeStyle = guide(0.045);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 40) { ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, H); }
    for (let y = 0; y <= H; y += 40) { ctx.moveTo(0, y + .5); ctx.lineTo(W, y + .5); }
    ctx.stroke();
  }

  function fmt(v, d = 1) {
    const s = v < 0 ? -1 : 1;
    let n = Math.abs(v);
    const r = Math.round(n * 10 ** d) / 10 ** d;
    return (s < 0 ? '-' : '') + r.toFixed(d);
  }

  function hexRgb(h) {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mixHex(a, b, t) {
    const A = hexRgb(a), B = hexRgb(b);
    const r = Math.round(A[0] + (B[0] - A[0]) * t);
    const g = Math.round(A[1] + (B[1] - A[1]) * t);
    const bl = Math.round(A[2] + (B[2] - A[2]) * t);
    return `rgb(${r},${g},${bl})`;
  }
  function hslStr(h, s, l) {
    s /= 100; l /= 100;
    const k = n => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return `rgb(${Math.round(f(0) * 255)},${Math.round(f(8) * 255)},${Math.round(f(4) * 255)})`;
  }

  function arrowhead(ctx, x, y, ang, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(size, 0); ctx.lineTo(-size * .7, size * .55); ctx.lineTo(-size * .7, -size * .55);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // 绘制一个偏振椭圆（供轮盘使用）：中心 (cx,cy)，长/短半轴 A,B，方位角 psi（数学角度 CCW）
  function drawEllipseGlyph(ctx, cx, cy, A, B, psiDeg, color, lw = 2) {
    const scale = (26) / Math.max(A, 1e-9); // 长半轴固定 26px
    const a = A * scale, b = B * scale;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-psiDeg * DEG);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(a, .4), Math.max(b, .4), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /* =========================================================
   *  主视图
   * ========================================================= */
  function drawMain(now) {
    const { ctx, W, H } = main;
    clear(ctx, W, H);
    const cy = 184;
    const inX = 143, plateX = 430, outX = 717;
    const scl = 103; // 场振幅 → 像素

    const { Ex, Ey } = jonesOut(state.thetaDeg, state.deltaDeg, state.alphaDeg);
    const m = metrics(Ex, Ey);
    // 阶段分隔虚线
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = guide(0.14);
    ctx.lineWidth = 1;
    [[285, 24, 285, H - 54], [575, 24, 575, H - 54]].forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    });
    ctx.setLineDash([]);

    // ---- ① 入射：线偏振（双箭头） ----
    const aRad = state.alphaDeg * DEG;
    const ux = Math.cos(aRad), uy = Math.sin(aRad);
    ctx.strokeStyle = palette.input;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(inX - ux * 92, cy + uy * 92);
    ctx.lineTo(inX + ux * 92, cy - uy * 92);
    ctx.stroke();
    arrowhead(ctx, inX + ux * 92, cy - uy * 92, Math.atan2(-uy, ux), 9, palette.input);
    arrowhead(ctx, inX - ux * 92, cy + uy * 92, Math.atan2(-uy, ux) + Math.PI, 9, palette.input);
    ctx.fillStyle = palette.input;
    ctx.font = '600 12.5px "Schibsted Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('入射线偏振', inX, 47);
    ctx.fillStyle = palette.muted;
    ctx.font = '11px "IBM Plex Mono", monospace';
    ctx.fillText('α = ' + fmt(state.alphaDeg) + '°', inX, 316);

    // ---- ② 波片 ----
    const plateR = 62;
    ctx.fillStyle = guide(0.06);
    ctx.beginPath(); ctx.arc(plateX, cy, plateR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = guide(0.22);
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(plateX, cy, plateR, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(plateX, cy, plateR - 9, 0, Math.PI * 2); ctx.stroke();

    // 快轴 / 慢轴
    const f = state.thetaDeg * DEG;
    const fx = Math.cos(f), fy = Math.sin(f);
    const sx = Math.cos(f + Math.PI / 2), sy = Math.sin(f + Math.PI / 2);
    ctx.setLineDash([7, 5]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = palette.fast;
    ctx.beginPath(); ctx.moveTo(plateX - fx * 92, cy + fy * 92); ctx.lineTo(plateX + fx * 92, cy - fy * 92); ctx.stroke();
    ctx.strokeStyle = palette.slow;
    ctx.beginPath(); ctx.moveTo(plateX - sx * 92, cy + sy * 92); ctx.lineTo(plateX + sx * 92, cy - sy * 92); ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = palette.fast;
    ctx.font = '600 12px "Schibsted Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('— 快轴', plateX - 37, 316);
    ctx.fillStyle = palette.slow;
    ctx.fillText('— 慢轴', plateX + 37, 316);

    // θ 弧线
    ctx.strokeStyle = palette.traj;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const r0 = 30;
    if (Math.abs(state.thetaDeg) > 1) {
      ctx.arc(plateX, cy, r0, 0, -f, state.thetaDeg > 0);
    }
    ctx.stroke();
    ctx.fillStyle = palette.traj;
    ctx.font = '11px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('θ', plateX + r0 + 14, cy - 6);

    ctx.fillStyle = palette.ink;
    ctx.font = '600 13px "Schibsted Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('旋转波片', plateX, 47);
    const plateName = state.plateType === 'hwp' ? 'λ/2' : (state.plateType === 'qwp' ? 'λ/4' : '自定义');
    ctx.fillStyle = palette.muted;
    ctx.font = '11px "IBM Plex Mono", monospace';
    ctx.fillText(plateName + ' · δ = ' + fmt(state.deltaDeg, 0) + '°', plateX, 65);

    // ---- ③ 出射偏振态 ----
    const pts = ellipsePts(Ex, Ey, 140);
    ctx.strokeStyle = palette.output;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const px = outX + p.x * scl, py = cy - p.y * scl;
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.stroke();

    // 长轴 / 短轴参考
    const psiR = m.psi * DEG;
    const majX = Math.cos(psiR), majY = Math.sin(psiR);
    const minX = -majY, minY = majX;
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = guide(0.28);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(outX - majX * m.A * scl, cy + majY * m.A * scl);
    ctx.lineTo(outX + majX * m.A * scl, cy - majY * m.A * scl);
    ctx.stroke();
    if (m.B > 0.02 * m.A) {
      ctx.beginPath();
      ctx.moveTo(outX - minX * m.B * scl, cy + minY * m.B * scl);
      ctx.lineTo(outX + minX * m.B * scl, cy - minY * m.B * scl);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 旋转方向箭头（沿电场矢量实际旋转方向，箭头置于椭圆上）
    if (m.B > 0.02 * m.A) {
      const q0 = sampleEllipse(Ex, Ey, 0.9);
      const q1 = sampleEllipse(Ex, Ey, 1.05);
      const tang = Math.atan2(-(q1.y - q0.y) * scl, (q1.x - q0.x) * scl);
      arrowhead(ctx, outX + q0.x * scl, cy - q0.y * scl, tang, 8, palette.output);
    }

    // 动画相位点
    const tp = ((now / 1000) * Math.PI * 2) % (Math.PI * 2);
    const q = sampleEllipse(Ex, Ey, tp);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(outX + q.x * scl, cy - q.y * scl, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = palette.output;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = palette.output;
    ctx.font = '600 13px "Schibsted Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('出射偏振态', outX, 47);
    ctx.fillStyle = palette.muted;
    ctx.font = '11px monospace';
    ctx.fillText('ψ = ' + fmt(m.psi) + '°', outX, 316);

    // 传播方向
    ctx.strokeStyle = guide(0.25);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(inX, 360); ctx.lineTo(outX + 40, 360);
    ctx.stroke();
    arrowhead(ctx, outX + 40, 360, 0, 7, guide(0.4));
    ctx.fillStyle = palette.muted;
    ctx.font = '11px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('z（传播方向，朝向观察者）→', inX, 354);
  }

  /* =========================================================
   *  演化轮盘
   * ========================================================= */
  function wheelColor(linear) {
    // 全波/半波（近似线偏振）用方位角色相，其余用椭率角两色
    if (linear) return (psiDeg) => hslStr((((psiDeg % 180) + 180) % 180) * 2, 70, darkCanvas ? 65 : 38);
    return (chiDeg) => {
      const t = Math.min(1, Math.abs(chiDeg) / 45);
      return chiDeg >= 0 ? mixHex(palette.neutral, palette.input, t) : mixHex(palette.neutral, palette.output, t);
    };
  }

  function drawWheel() {
    const { ctx, W, H } = wheel;
    clear(ctx, W, H);
    const cx = W / 2, cy = H / 2;
    const R = Math.min(W, H) * 0.36;
    const N = state.nPoints;
    const linear = Math.abs(Math.sin(state.deltaDeg * DEG)) < 0.02;
    const colorFn = wheelColor(linear);

    // 外圈 & 径向刻度
    ctx.strokeStyle = guide(0.12);
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    for (let g = 0; g < 360; g += 30) {
      const a = g * DEG;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (R - 6), cy - Math.sin(a) * (R - 6));
      ctx.lineTo(cx + Math.cos(a) * (R + 6), cy - Math.sin(a) * (R + 6));
      ctx.stroke();
      if (g % 90 === 0) {
        ctx.fillStyle = palette.muted;
        ctx.font = '11px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(g + '°', cx + Math.cos(a) * (R + 22), cy - Math.sin(a) * (R + 22) + 4);
      }
    }

    // 采样点
    const currentIdx = Math.round(state.thetaDeg / state.stepDeg) % (N - 1);
    for (let i = 0; i < N - 1; i++) {
      const th = i * state.stepDeg;
      const { Ex, Ey } = jonesOut(th, state.deltaDeg, state.alphaDeg);
      const m = metrics(Ex, Ey);
      const a = th * DEG;
      const px = cx + Math.cos(a) * R;
      const py = cy - Math.sin(a) * R;

      ctx.strokeStyle = guide(0.05);
      ctx.beginPath();
      ctx.moveTo(cx, cy); ctx.lineTo(px, py); ctx.stroke();

      const col = colorFn(linear ? m.psi : m.chi);
      drawEllipseGlyph(ctx, px, py, m.A, m.B, m.psi, col, 1.8);

      if (i === currentIdx) {
        ctx.strokeStyle = palette.traj;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(px, py, 21, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // 中心标注
    ctx.fillStyle = palette.inkDim;
    ctx.font = '11.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('出射偏振态', cx, cy - 6);
    ctx.fillText('（每点 = 一个 θ）', cx, cy + 14);

    // 图例
    const leg = document.getElementById('wheelLegend');
    if (linear) {
      leg.innerHTML = '<span class="sw">颜色：按出射方位角 ψ 循环（<i style="background:linear-gradient(90deg,#f66,#fc0,#6f6,#4cf,#66f,#f6f)"></i>）</span><span>θ 转 180°，出射线偏振转 360°。</span>';
    } else {
      leg.innerHTML = '<span class="sw"><i style="background:var(--output)"></i> 左旋（S₃&lt;0）</span><span class="sw"><i style="background:var(--input)"></i> 右旋（S₃&gt;0）</span><span class="sw"><i style="background:var(--muted)"></i> 线偏振</span><span>θ 与 θ+90° 交换快慢轴 → 旋向反转。</span>';
    }
  }

  /* =========================================================
   *  庞加莱球
   * ========================================================= */
  let poincAz = -38, poincEl = 24;
  let dragging = false, lastP = null;

  function project(S1, S2, S3) {
    const a = poincAz * DEG, e = poincEl * DEG;
    const x1 = S1 * Math.cos(a) - S2 * Math.sin(a);
    const y1 = S1 * Math.sin(a) + S2 * Math.cos(a);
    const z1 = S3;
    const y2 = y1 * Math.cos(e) - z1 * Math.sin(e);
    const z2 = y1 * Math.sin(e) + z1 * Math.cos(e);
    return { x: x1, y: y2, z: z2 };
  }

  function drawPoincare() {
    const { ctx, W, H } = poinc;
    clear(ctx, W, H);
    const cx = W / 2, cy = H / 2;
    const R = Math.min(W, H) * 0.34;
    const toScreen = p => ({ x: cx + p.x * R, y: cy - p.y * R, z: p.z });

    // 球体轮廓 + 主大圆
    ctx.strokeStyle = guide(0.16);
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();

    const great = [];
    for (let i = 0; i <= 120; i++) {
      const u = (i / 120) * Math.PI * 2;
      great.push([Math.cos(u), Math.sin(u), 0]);           // 赤道 S3=0
    }
    const meridian = [];
    for (let i = 0; i <= 120; i++) {
      const u = (i / 120) * Math.PI * 2;
      meridian.push([Math.cos(u), 0, Math.sin(u)]);         // S2=0
    }
    const meridian2 = [];
    for (let i = 0; i <= 120; i++) {
      const u = (i / 120) * Math.PI * 2;
      meridian2.push([0, Math.cos(u), Math.sin(u)]);        // S1=0
    }

    const drawCurve = (arr, color, alpha) => {
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      arr.forEach((v, i) => {
        const p = toScreen(project(v[0], v[1], v[2]));
        i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
      ctx.globalAlpha = 1;
    };
    drawCurve(great, guide(0.30), 1);
    drawCurve(meridian, guide(0.13), 1);
    drawCurve(meridian2, guide(0.13), 1);

    // 极点
    const poleT = toScreen(project(0, 0, 1));
    const poleB = toScreen(project(0, 0, -1));
    ctx.fillStyle = palette.violet;
    ctx.beginPath(); ctx.arc(poleT.x, poleT.y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(poleB.x, poleB.y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.font = '11.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = palette.violet;
    ctx.textAlign = 'center';
    ctx.fillText('RCP (S₃=+1)', poleT.x, poleT.y - 12);
    ctx.fillText('LCP (S₃=−1)', poleB.x, poleB.y + 20);

    // 赤道标记
    const marks = [[1, 0, 0, 'H'], [-1, 0, 0, 'V'], [0, 1, 0, 'D'], [0, -1, 0, 'A']];
    marks.forEach(([x, y, z, label]) => {
      const p = toScreen(project(x, y, z));
      ctx.fillStyle = palette.ink;
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = palette.inkDim;
      ctx.font = '11px "IBM Plex Mono", monospace';
      ctx.fillText(label, p.x + 8, p.y - 6);
    });

    // 状态轨迹（θ: 0→360，细采样）
    const TR = 720;
    const traj = [];
    for (let i = 0; i <= TR; i++) {
      const th = (i / TR) * 360;
      const { Ex, Ey } = jonesOut(th, state.deltaDeg, state.alphaDeg);
      const { S1, S2, S3, S0 } = stokes(Ex, Ey);
      traj.push(toScreen(project(S1 / S0, S2 / S0, S3 / S0)));
    }
    // 全轨迹（淡）
    ctx.strokeStyle = palette.traj;
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    traj.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
    ctx.stroke();
    ctx.globalAlpha = 1;
    // 前半球（实）
    ctx.strokeStyle = palette.traj;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.95;
    let started = false;
    for (let i = 0; i < traj.length; i++) {
      const p = traj[i];
      const front = p.z >= 0;
      if (front) {
        if (!started) { ctx.beginPath(); ctx.moveTo(p.x, p.y); started = true; }
        else ctx.lineTo(p.x, p.y);
      } else {
        if (started) { ctx.stroke(); started = false; }
      }
    }
    if (started) ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;

    // 采样点（淡点）
    ctx.fillStyle = palette.inkDim;
    for (let i = 0; i < state.nPoints; i++) {
      const th = i * state.stepDeg;
      const { Ex, Ey } = jonesOut(th, state.deltaDeg, state.alphaDeg);
      const { S1, S2, S3, S0 } = stokes(Ex, Ey);
      const p = toScreen(project(S1 / S0, S2 / S0, S3 / S0));
      ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, Math.PI * 2); ctx.fill();
    }

    // 当前点
    const { Ex, Ey } = jonesOut(state.thetaDeg, state.deltaDeg, state.alphaDeg);
    const { S1, S2, S3, S0 } = stokes(Ex, Ey);
    const cur = toScreen(project(S1 / S0, S2 / S0, S3 / S0));
    ctx.strokeStyle = palette.canvas;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(cur.x, cur.y, 7, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = palette.traj;
    ctx.beginPath(); ctx.arc(cur.x, cur.y, 4, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = palette.muted;
    ctx.font = '11px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('拖动旋转视角', cx, H - 16);
  }

  /* =========================================================
   *  实时状态读数
   * ========================================================= */
  function typeLabel(m) {
    const e = m.B / Math.max(m.A, 1e-12);
    if (e < 0.02) return { t: '线偏振', cls: 'lin' };
    if (e > 0.98) return { t: '圆偏振', cls: 'circ' };
    return { t: '椭圆偏振', cls: 'accent' };
  }

  function drawReadout() {
    const { Ex, Ey } = jonesOut(state.thetaDeg, state.deltaDeg, state.alphaDeg);
    const m = metrics(Ex, Ey);
    const ccw = rotationCCW(Ex, Ey);
    const typ = typeLabel(m);

    const pill = document.getElementById('roType');
    pill.textContent = typ.t;
    pill.style.color = typ.cls === 'lin' ? palette.traj : (typ.cls === 'circ' ? palette.fast : palette.output);
    pill.style.borderColor = 'currentColor';

    const psiNorm = ((m.psi % 180) + 180) % 180;
    document.getElementById('roPsi').textContent = fmt(psiNorm) + '°';
    document.getElementById('roChi').textContent = fmt(m.chi) + '°';
    document.getElementById('roE').textContent = fmt(m.B / Math.max(m.A, 1e-12), 3);
    const dir = m.B / Math.max(m.A, 1e-12) < 0.02 ? '—' : (ccw ? '逆时针 CCW' : '顺时针 CW');
    document.getElementById('roDir').textContent = dir;
    const s3 = m.B / Math.max(m.A, 1e-12) < 0.02 ? '0（线偏振）' : (m.S3 > 0 ? '+（右旋）' : '−（左旋）');
    document.getElementById('roS3').textContent = s3;
    const S0 = Math.max(m.S0, 1e-12);
    document.getElementById('roStokes').innerHTML =
      'S<sub>0</sub> = ' + fmt(S0, 2) + ' &nbsp; S<sub>1</sub> = ' + fmt(m.S1 / S0, 2) +
      '<br>S<sub>2</sub> = ' + fmt(m.S2 / S0, 2) + ' &nbsp; S<sub>3</sub> = ' + fmt(m.S3 / S0, 2);
  }

  /* =========================================================
   *  控制绑定
   * ========================================================= */
  const $ = id => document.getElementById(id);

  function syncFromStep(v) {
    const step = Math.min(180, Math.max(0.5, v));
    let N = Math.round(360 / step) + 1;
    N = Math.min(721, Math.max(3, N));
    state.nPoints = N;
    state.stepDeg = 360 / (N - 1);
    refreshSamplingUI();
  }
  function syncFromPoints(Nraw) {
    let N = Math.round(Nraw);
    N = Math.min(721, Math.max(3, N || 3));
    state.nPoints = N;
    state.stepDeg = 360 / (N - 1);
    refreshSamplingUI();
  }
  function refreshSamplingUI() {
    $('nInput').value = state.nPoints;
    $('nVal').textContent = state.nPoints + ' 点';
    const shown = Number(state.stepDeg.toFixed(2));
    $('stepInput').value = shown;
    $('stepVal').textContent = fmt(state.stepDeg, 2) + '°';
    $('stepVal').title = '机械角步进 · 理想半波片对应光学角步进 ' + fmt(state.stepDeg * 2, 2) + '°';
    document.querySelectorAll('#stepChips .chip').forEach(c => {
      const selected = Math.abs(Number(c.dataset.step) - state.stepDeg) < 0.01;
      c.classList.toggle('on', selected);
      c.setAttribute('aria-pressed', String(selected));
    });
    dirtyWheel = true;
  }

  // 波片类型
  document.querySelectorAll('input[name="plate"]').forEach(r => {
    r.addEventListener('change', () => {
      state.plateType = r.value;
      if (r.value === 'qwp') state.deltaDeg = 90;
      else if (r.value === 'hwp') state.deltaDeg = 180;
      $('deltaSlider').value = state.deltaDeg;
      $('deltaVal').textContent = state.deltaDeg + '°';
      dirtyWheel = true;
    });
  });

  $('deltaSlider').addEventListener('input', e => {
    state.deltaDeg = +e.target.value;
    state.plateType = Math.abs(state.deltaDeg - 90) < 0.5 ? 'qwp' : (Math.abs(state.deltaDeg - 180) < 0.5 ? 'hwp' : 'custom');
    const sel = state.plateType;
    document.querySelector(`input[name="plate"][value="${sel}"]`).checked = true;
    $('deltaVal').textContent = state.deltaDeg + '°';
    dirtyWheel = true;
  });

  $('alphaSlider').addEventListener('input', e => {
    state.alphaDeg = +e.target.value;
    $('alphaVal').textContent = state.alphaDeg + '°';
    dirtyWheel = true;
  });

  function setTheta(rawDeg, pauseOnManual = false) {
    const val = ((Number(rawDeg) % 360) + 360) % 360;
    state.thetaDeg = Number.isFinite(val) ? val : 0;
    const text = fmt(state.thetaDeg) + '°';
    const sideSlider = $('thetaSlider');
    const dockSlider = $('poincareDockThetaSlider');
    if (sideSlider) sideSlider.value = state.thetaDeg;
    if (dockSlider) dockSlider.value = state.thetaDeg;
    if ($('thetaVal')) $('thetaVal').textContent = text;
    if ($('poincareDockThetaVal')) $('poincareDockThetaVal').textContent = text;
    if (pauseOnManual && state.playing) setPlaying(false);
  }

  function setSpeed(rawSpeed) {
    const val = Math.min(240, Math.max(5, Math.round(Number(rawSpeed) || 45)));
    state.speed = val;
    const label = val + '°/s';
    if ($('speedSlider')) $('speedSlider').value = val;
    if ($('poincareDockSpeedSlider')) $('poincareDockSpeedSlider').value = val;
    if ($('speedVal')) $('speedVal').textContent = label;
    if ($('poincareDockSpeedVal')) $('poincareDockSpeedVal').textContent = label;
  }

  function setPlaying(nextPlaying) {
    state.playing = Boolean(nextPlaying);
    const labelText = state.playing ? '暂停' : '播放';
    const dotColor = state.playing ? palette.fast : palette.slow;
    for (const [btnId, lblId] of [['playBtn', 'playLabel'], ['poincareDockPlayBtn', 'poincareDockPlayLabel']]) {
      const btn = $(btnId);
      const lbl = $(lblId);
      if (lbl) lbl.textContent = labelText;
      if (btn) {
        btn.classList.toggle('play', state.playing);
        const dot = btn.querySelector('.dot');
        if (dot) dot.style.background = dotColor;
      }
    }
    if (typeof schedulePoincareFrame === 'function') schedulePoincareFrame();
  }

  $('thetaSlider').addEventListener('input', e => { setTheta(+e.target.value, false); schedulePoincareFrame(); });
  $('poincareDockThetaSlider')?.addEventListener('input', e => { setTheta(+e.target.value, true); schedulePoincareFrame(); });
  document.querySelectorAll('[data-poincare-quick-theta]').forEach(btn => {
    btn.addEventListener('click', () => { setTheta(parseFloat(btn.dataset.poincareQuickTheta), true); schedulePoincareFrame(); });
  });

  $('nInput').addEventListener('input', e => { syncFromPoints(e.target.value); schedulePoincareFrame(); });
  $('stepInput').addEventListener('input', e => {
    const v = parseFloat(e.target.value);
    if (!isNaN(v) && v > 0) { syncFromStep(v); schedulePoincareFrame(); }
  });
  $('stepChips').addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (chip) { syncFromStep(parseFloat(chip.dataset.step)); schedulePoincareFrame(); }
  });

  $('speedSlider').addEventListener('input', e => setSpeed(e.target.value));
  $('poincareDockSpeedSlider')?.addEventListener('input', e => setSpeed(e.target.value));

  $('playBtn').addEventListener('click', () => setPlaying(!state.playing));
  $('poincareDockPlayBtn')?.addEventListener('click', () => setPlaying(!state.playing));

  // 庞加莱球拖动
  poinc.c.addEventListener('pointerdown', e => {
    dragging = true; lastP = [e.clientX, e.clientY];
    poinc.c.setPointerCapture(e.pointerId);
  });
  poinc.c.addEventListener('pointermove', e => {
    if (!dragging) return;
    const dx = e.clientX - lastP[0], dy = e.clientY - lastP[1];
    lastP = [e.clientX, e.clientY];
    poincAz += dx * 0.5;
    poincEl = Math.min(85, Math.max(-85, poincEl - dy * 0.5));
    schedulePoincareFrame();
  });
  poinc.c.addEventListener('pointerup', e => { dragging = false; });
  poinc.c.addEventListener('pointercancel', () => { dragging = false; });
  poinc.c.addEventListener('keydown', event => {
    const rotation = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[event.key];
    if (!rotation) return;
    event.preventDefault();
    poincAz += rotation[0];
    poincEl = Math.min(85, Math.max(-85, poincEl + rotation[1]));
    schedulePoincareFrame();
  });

  /* =========================================================
   *  动画循环（按需调度 + 标签页可见性节能）
   * ========================================================= */
  let dirtyWheel = true;
  let lastMarker = -1;
  let lastT = performance.now();

  let active = false;
  let rafId = null;

  function needsContinuousLoop() {
    return active && !document.hidden && (state.playing || currentView === 'path');
  }

  function schedulePoincareFrame() {
    if (!active || document.hidden) return;
    if (rafId === null) {
      lastT = performance.now();
      rafId = requestAnimationFrame(frame);
    }
  }

  function frame(now) {
    rafId = null;
    if (!active || document.hidden) return;
    const dt = Math.min(0.1, (now - lastT) / 1000);
    lastT = now;

    if (state.playing) {
      setTheta((state.thetaDeg + state.speed * dt) % 360, false);
    }

    const marker = Math.round(state.thetaDeg / state.stepDeg) % (state.nPoints - 1);
    if (marker !== lastMarker) { dirtyWheel = true; lastMarker = marker; }

    if (currentView === 'path') drawMain(now);
    if (currentView === 'sphere') drawPoincare();
    if (currentView === 'wheel' && dirtyWheel) {
      drawWheel();
      dirtyWheel = false;
    }
    drawReadout();

    if (needsContinuousLoop()) {
      rafId = requestAnimationFrame(frame);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    } else if (active) {
      dirtyWheel = true;
      schedulePoincareFrame();
    }
  });

  let currentView = 'path';
  const viewButtons = [...root.querySelectorAll('[data-poincare-view]')];
  const viewPanels = [...root.querySelectorAll('[data-poincare-panel]')];
  function selectView(view) {
    currentView = view;
    for (const button of viewButtons) {
      const selected = button.dataset.poincareView === view;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    }
    for (const panel of viewPanels) panel.hidden = panel.dataset.poincarePanel !== view;
    dirtyWheel = true;
    schedulePoincareFrame();
  }
  for (const button of viewButtons) {
    button.addEventListener('click', () => selectView(button.dataset.poincareView));
  }
  selectView('path');

  refreshSamplingUI();
  $("alphaVal").textContent = state.alphaDeg + "°";
  setTheta(state.thetaDeg, false);
  setSpeed(state.speed);
  setPlaying(state.playing);

  const btnSyncHwp = document.getElementById('btnPoincareSyncHwp');
  if (btnSyncHwp) {
    btnSyncHwp.addEventListener('click', () => {
      if (state.plateType !== 'hwp' || state.deltaDeg !== 180) {
        window.workspaceRouter.announce('请选择理想半波片（180°），再发送采样设置。', true);
        return;
      }
      window.workspaceRouter.transfer('hwpsim', { type: 'hwpSampling', points: state.nPoints });
    });
  }

  return {
    activate() {
      if (active) return;
      active = true;
      dirtyWheel = true;
      schedulePoincareFrame();
    },
    deactivate() {
      active = false;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
    onThemeChange() {
      readPalette();
      dirtyWheel = true;
      schedulePoincareFrame();
    }
  };
    };
    api = factory();
    return api;
  }

  function registerWithRouter() {
    if (!window.workspaceRouter) return;
    window.workspaceRouter.registerModule("poincare", {
      onActivate() {
        const mod = initPoincare();
        mod?.activate();
      },
      onDeactivate() {
        api?.deactivate();
      },
      onThemeChange(theme) {
        api?.onThemeChange?.(theme);
      }
    });
  }

  registerWithRouter();
})();
