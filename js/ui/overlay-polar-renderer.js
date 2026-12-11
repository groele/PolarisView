/**
 * Polar Overlay & Academic HUD Renderer for PolarOverlayManager.
 * Pure canvas rendering helpers decoupled from viewport/pointer interaction state.
 */
(function (global) {
  'use strict';

  function drawTargetReticle(mgr, ctx) {
    ctx.save();
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.stroke();

    ctx.setLineDash([2, 2]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = 'rgba(239, 68, 68, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-18, 0); ctx.lineTo(-4, 0);
    ctx.moveTo(4, 0); ctx.lineTo(18, 0);
    ctx.moveTo(0, -18); ctx.lineTo(0, -4);
    ctx.moveTo(0, 4); ctx.lineTo(0, 18);
    ctx.stroke();

    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(0, 0, 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawPolarGrid(mgr, ctx, radius, pal) {
    const isWhiteBg = mgr.overlayConfig.bgStyle === 'white';
    const isLightCanvas = isWhiteBg || (!mgr.image && !mgr.isUiDarkMode());
    const isDarkBg = mgr.overlayConfig.bgStyle === 'dark' || (!mgr.image && mgr.isUiDarkMode() && !isWhiteBg);
    const gridColor = isLightCanvas
      ? (pal.gridDark || 'rgba(15, 23, 42, 0.24)')
      : (isDarkBg ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.55)');
    const textColor = isLightCanvas
      ? (pal.textDark || '#0f172a')
      : (isDarkBg ? 'rgba(255, 255, 255, 0.8)' : 'rgba(255, 255, 255, 0.95)');

    ctx.save();
    ctx.strokeStyle = gridColor;
    ctx.fillStyle = textColor;
    ctx.lineWidth = 0.8;

    [0.33, 0.66, 1.0].forEach(factor => {
      ctx.beginPath();
      ctx.arc(0, 0, radius * factor, 0, Math.PI * 2);
      ctx.stroke();
    });

    ctx.setLineDash([2, 4]);
    for (let deg = 0; deg < 360; deg += 30) {
      const rad = (deg * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(rad) * radius, -Math.sin(rad) * radius);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    if (mgr.overlayConfig.showAxes) {
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = isLightCanvas
        ? 'rgba(15, 23, 42, 0.45)'
        : (isDarkBg ? 'rgba(255, 255, 255, 0.6)' : 'rgba(255, 255, 255, 0.85)');
      ctx.beginPath();
      ctx.moveTo(-radius * 1.03, 0); ctx.lineTo(radius * 1.03, 0);
      ctx.moveTo(0, -radius * 1.03); ctx.lineTo(0, radius * 1.03);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawAngleLabels(mgr, ctx, radius, pal) {
    ctx.save();
    const isLightCanvas = mgr.overlayConfig.bgStyle === 'white' || (!mgr.image && !mgr.isUiDarkMode());
    ctx.fillStyle = isLightCanvas ? (pal.textDark || '#0f172a') : '#ffffff';
    ctx.shadowColor = isLightCanvas ? 'rgba(255, 255, 255, 0.9)' : 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 4;
    ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const rotRad = ((mgr.overlayConfig.rotation || 0) * Math.PI) / 180;
    const labelRadius = radius * 1.1;
    const labels = [
      { text: '0°', angle: 0 },
      { text: '90°', angle: 90 },
      { text: '180°', angle: 180 },
      { text: '270°', angle: 270 }
    ];

    labels.forEach(item => {
      const rad = (item.angle * Math.PI) / 180;
      const lx = Math.cos(rad) * labelRadius;
      const ly = -Math.sin(rad) * labelRadius;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(rotRad);
      ctx.fillText(item.text, 0, 0);
      ctx.restore();
    });

    ctx.restore();
  }

  function drawFitCurve(mgr, ctx, radius, pal, lineWidth) {
    const dense = mgr.polarData?.polarFit?.denseFitCurve;
    if (!dense || dense.length === 0) return;

    ctx.save();
    ctx.strokeStyle = pal.fit;
    ctx.lineWidth = lineWidth * 1.2;
    ctx.shadowColor = pal.fit;
    ctx.shadowBlur = 3;

    ctx.beginPath();
    dense.forEach(([deg, val], idx) => {
      const rad = (deg * Math.PI) / 180;
      const r = mgr.toRadius(val, radius);
      const x = Math.cos(rad) * r;
      const y = -Math.sin(rad) * r;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = pal.fit.startsWith('#')
      ? `${pal.fit}22`
      : 'rgba(124, 58, 237, 0.12)';
    ctx.fill();

    ctx.restore();
  }

  function drawErrorBand(mgr, ctx, radius, pal) {
    const stepStats = mgr.polarData?.stats?.stepStats;
    if (!Array.isArray(stepStats) || stepStats.length === 0) return;

    ctx.save();
    ctx.fillStyle = pal.errArea;

    const outerPoints = [];
    const innerPoints = [];

    stepStats.forEach(s => {
      const deg = s.relAngle;
      const rad = (deg * Math.PI) / 180;
      const mean = s.mean;
      const sd = s.sd || 0;

      const rOuter = mgr.toRadius(mean + sd, radius);
      const rInner = mgr.toRadius(Math.max(0, mean - sd), radius);

      outerPoints.push({ x: Math.cos(rad) * rOuter, y: -Math.sin(rad) * rOuter });
      innerPoints.push({ x: Math.cos(rad) * rInner, y: -Math.sin(rad) * rInner });
    });

    ctx.beginPath();
    outerPoints.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    for (let i = innerPoints.length - 1; i >= 0; i--) {
      ctx.lineTo(innerPoints[i].x, innerPoints[i].y);
    }
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawDataPoints(mgr, ctx, radius, pal, reportable = true) {
    ctx.save();

    const groups = mgr.polarData?.activeGroups || mgr.polarData?.groups || [];
    groups.forEach((group, gIdx) => {
      const colorIdx = Number.isFinite(group.groupIndex) ? group.groupIndex : gIdx;
      const color = (colorIdx === 0 ? pal.points : (colorIdx === 1 ? pal.mean : pal.fit));
      ctx.fillStyle = color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;

      (group.points || []).forEach(pt => {
        const rad = (pt.relAngle * Math.PI) / 180;
        const r = mgr.toRadius(pt.y, radius);
        const px = Math.cos(rad) * r;
        const py = -Math.sin(rad) * r;

        ctx.beginPath();
        ctx.arc(px, py, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    });

    const stepStats = mgr.polarData?.stats?.stepStats;
    if (reportable && Array.isArray(stepStats) && stepStats.length > 0) {
      ctx.strokeStyle = pal.mean;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      stepStats.forEach((s, idx) => {
        const rad = (s.relAngle * Math.PI) / 180;
        const r = mgr.toRadius(s.mean, radius);
        const x = Math.cos(rad) * r;
        const y = -Math.sin(rad) * r;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawFastAxisIndicator(mgr, ctx, radius, pal) {
    const p = mgr.polarData?.polarFit?.params;
    const rawTheta0 = p?.thetaMax ?? p?.theta0 ?? p?.theta0Deg;
    const theta0 = parseFloat(rawTheta0);
    if (!Number.isFinite(theta0)) return;

    ctx.save();
    const rad = (theta0 * Math.PI) / 180;
    const oppRad = rad + Math.PI;

    ctx.strokeStyle = pal.fastAxis;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(Math.cos(oppRad) * radius * 1.06, -Math.sin(oppRad) * radius * 1.06);
    ctx.lineTo(Math.cos(rad) * radius * 1.06, -Math.sin(rad) * radius * 1.06);
    ctx.stroke();
    ctx.setLineDash([]);

    const endX = Math.cos(rad) * radius * 1.06;
    const endY = -Math.sin(rad) * radius * 1.06;
    ctx.fillStyle = pal.fastAxis;
    ctx.beginPath();
    ctx.arc(endX, endY, 4.5, 0, Math.PI * 2);
    ctx.fill();

    const oppX = Math.cos(oppRad) * radius * 1.06;
    const oppY = -Math.sin(oppRad) * radius * 1.06;
    ctx.beginPath();
    ctx.arc(oppX, oppY, 3, 0, Math.PI * 2);
    ctx.fill();

    const labelText = `拟合最大值 θmax = ${theta0.toFixed(1)}°`;
    ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
    const textWidth = ctx.measureText(labelText).width;
    const pillPadX = 8;
    const pillW = textWidth + pillPadX * 2;
    const pillH = 22;

    const rotRad = ((mgr.overlayConfig.rotation || 0) * Math.PI) / 180;
    ctx.save();
    ctx.translate(endX, endY);
    ctx.rotate(rotRad);

    const worldAngle = rad - rotRad;
    const offsetX = Math.cos(worldAngle) >= 0 ? 8 : -pillW - 8;
    const offsetY = -Math.sin(worldAngle) >= 0 ? 6 : -pillH - 6;
    const pillX = offsetX;
    const pillY = offsetY;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.strokeStyle = pal.fastAxis;
    ctx.lineWidth = 1.2;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    const r = 5;
    ctx.moveTo(pillX + r, pillY);
    ctx.arcTo(pillX + pillW, pillY, pillX + pillW, pillY + pillH, r);
    ctx.arcTo(pillX + pillW, pillY + pillH, pillX, pillY + pillH, r);
    ctx.arcTo(pillX, pillY + pillH, pillX, pillY, r);
    ctx.arcTo(pillX, pillY, pillX + pillW, pillY, r);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.fillStyle = pal.fastAxis;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, pillX + pillPadX, pillY + pillH / 2);

    ctx.restore();
    ctx.restore();
  }

  function drawAcademicBadge(mgr, ctx, width, height) {
    ctx.save();

    const reportable = mgr.polarData?.qualityAudit
      ? mgr.polarData.qualityAudit.claimLevel !== 'blocked'
      : (mgr.polarData?.isReportable !== false);

    const sampleId = mgr.polarData?.metadata?.sampleId
      || (mgr.isSampleImage ? (mgr.currentPresetSampleName || '2D Sample') : (mgr.imageName ? mgr.imageName : (mgr.polarData ? '极坐标数据就绪' : '等待导入数据')));
    const p = reportable ? (mgr.polarData?.fitResult?.params || mgr.polarData?.polarFit?.params) : null;
    const rawTheta0 = p?.thetaMax ?? p?.theta0 ?? p?.theta0Deg;
    const numTheta = parseFloat(rawTheta0);
    const thetaStr = reportable
      ? (Number.isFinite(numTheta) ? `${numTheta.toFixed(1)}°` : 'N/A')
      : '不可报告';

    const rot = mgr.normalizeRotation(mgr.overlayConfig.rotation || 0);
    const rotText = mgr.formatRotation(rot);
    let deltaThetaText = '';
    if (reportable && Number.isFinite(numTheta)) {
      let delta = Math.abs(numTheta - rot) % 180;
      if (delta > 90) delta = 180 - delta;
      deltaThetaText = ` · Δθ: ${delta.toFixed(1)}°`;
    }

    const rawER = reportable ? mgr.polarData?.summary?.extinctionRatio : null;
    const numER = parseFloat(rawER);
    const erStr = reportable
      ? (Number.isFinite(numER) ? (numER > 999 ? '>999' : numER.toFixed(1)) : (rawER || 'N/A'))
      : '不可报告';
    const rawERDB = reportable ? mgr.polarData?.summary?.extinctionRatioDB : null;
    const erDBStr = rawERDB ? ` (${rawERDB} dB)` : '';

    const rawDolp = reportable ? (mgr.polarData?.summary?.dolp ?? p?.dolp) : null;
    const numDolp = parseFloat(rawDolp);

    const r2Val = reportable
      ? (p?.rSquaredPercent ? `${p.rSquaredPercent}%` : (p?.rSquared ? `${(p.rSquared * 100).toFixed(1)}%` : null))
      : null;

    const flipTag = (mgr.imageFilters.flipX && mgr.imageFilters.flipY)
      ? ' · 镜像: X+Y'
      : (mgr.imageFilters.flipX
        ? ' · 镜像: X轴'
        : (mgr.imageFilters.flipY ? ' · 镜像: Y轴' : ''));

    const line1Text = `🔬 ${sampleId}`;
    const r2Text = r2Val ? ` · R²: ${r2Val}` : '';
    const line2Text = `Align: ${rotText}${deltaThetaText}${r2Text}`;
    const line3Text = `θmax: ${thetaStr}  |  ER: ${erStr}${erDBStr}`;
    const line4Text = !reportable
      ? `状态: 质量门已阻止结论 (仅诊断)${flipTag}`
      : (Number.isFinite(numDolp)
        ? `DoLP: ${(numDolp * 100).toFixed(1)}% (调制度)${flipTag}`
        : (mgr.image ? `底图: 已叠加光学显微图${flipTag}` : '底图: 待导入光学显微图'));

    ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const w1 = typeof ctx.measureText === 'function' ? ctx.measureText(line1Text).width : 200;
    ctx.font = '11px ui-monospace, Consolas, monospace';
    const w2 = typeof ctx.measureText === 'function' ? ctx.measureText(line2Text).width : 200;
    const w3 = typeof ctx.measureText === 'function' ? ctx.measureText(line3Text).width : 200;
    const w4 = typeof ctx.measureText === 'function' ? ctx.measureText(line4Text).width : 200;

    const pad = 16;
    const cardW = Math.min(Math.max(256, Math.ceil(Math.max(w1, w2, w3, w4) + 24)), Math.max(256, width - pad * 2));
    const cardH = 88;
    const corner = mgr.overlayConfig.badgeCorner || 'bottom-right';

    let cardX = width - cardW - pad;
    let cardY = height - cardH - pad;

    if (corner === 'bottom-left') {
      cardX = pad;
      cardY = height - cardH - pad;
    } else if (corner === 'top-left') {
      cardX = pad;
      cardY = pad + 80;
    } else if (corner === 'top-right') {
      cardX = width - cardW - pad;
      cardY = pad + 80;
    }

    const useLightBadge = !mgr.image && !mgr.isUiDarkMode();
    ctx.fillStyle = useLightBadge ? 'rgba(255, 255, 255, 0.94)' : 'rgba(15, 23, 42, 0.88)';
    ctx.strokeStyle = useLightBadge ? 'rgba(148, 163, 184, 0.45)' : 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.shadowColor = useLightBadge ? 'rgba(15, 23, 42, 0.12)' : 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 10;

    const r = 8;
    ctx.beginPath();
    ctx.moveTo(cardX + r, cardY);
    ctx.arcTo(cardX + cardW, cardY, cardX + cardW, cardY + cardH, r);
    ctx.arcTo(cardX + cardW, cardY + cardH, cardX, cardY + cardH, r);
    ctx.arcTo(cardX, cardY + cardH, cardX, cardY, r);
    ctx.arcTo(cardX, cardY, cardX + cardW, cardY, r);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.fillStyle = useLightBadge ? '#0f172a' : '#f8fafc';
    ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(line1Text, cardX + 12, cardY + 20);

    ctx.font = '11px ui-monospace, Consolas, monospace';
    ctx.fillStyle = useLightBadge ? '#475569' : '#94a3b8';
    ctx.fillText(line2Text, cardX + 12, cardY + 38);

    ctx.fillStyle = reportable ? (useLightBadge ? '#0284c7' : '#38bdf8') : (useLightBadge ? '#dc2626' : '#f87171');
    ctx.fillText(line3Text, cardX + 12, cardY + 54);

    if (!reportable) {
      ctx.fillStyle = useLightBadge ? '#b91c1c' : '#fca5a5';
      ctx.fillText(line4Text, cardX + 12, cardY + 70);
    } else if (Number.isFinite(numDolp)) {
      ctx.fillStyle = useLightBadge ? '#15803d' : '#4ade80';
      ctx.fillText(line4Text, cardX + 12, cardY + 70);
    } else {
      ctx.fillStyle = mgr.image ? '#a78bfa' : '#64748b';
      ctx.fillText(line4Text, cardX + 12, cardY + 70);
    }

    ctx.restore();
  }

  global.OverlayPolarRenderer = {
    drawTargetReticle,
    drawPolarGrid,
    drawAngleLabels,
    drawFitCurve,
    drawErrorBand,
    drawDataPoints,
    drawFastAxisIndicator,
    drawAcademicBadge
  };
})(typeof window !== 'undefined' ? window : globalThis);
