/**
 * Procedural Optical Micrograph Sample Generator for OverlayManager.
 * Decouples synthetic micrograph canvas drawing from interactive overlay orchestration.
 */
(function (global) {
  'use strict';

  function generate(type = 'real_pol') {
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 1200;
    sampleCanvas.height = 900;
    const sCtx = sampleCanvas.getContext('2d');

    let fileName = '2D_Crystal_Sample_100x.png';
    let sampleTitle = 'ReS₂ 晶体微片 (SiO₂/Si 基底)';

    if (type === 'ideal_hwp') {
      fileName = 'Quartz_Waveplate_Device_50x.png';
      sampleTitle = 'Quartz 晶体波片 (理想仿真)';
      const bgGrad = sCtx.createLinearGradient(0, 0, 1200, 900);
      bgGrad.addColorStop(0, '#1e293b');
      bgGrad.addColorStop(0.5, '#334155');
      bgGrad.addColorStop(1, '#0f172a');
      sCtx.fillStyle = bgGrad;
      sCtx.fillRect(0, 0, 1200, 900);

      sCtx.save();
      sCtx.translate(600, 450);
      sCtx.beginPath();
      sCtx.arc(0, 0, 260, 0, Math.PI * 2);
      sCtx.fillStyle = 'rgba(219, 234, 254, 0.15)';
      sCtx.fill();
      sCtx.strokeStyle = 'rgba(245, 158, 11, 0.7)';
      sCtx.lineWidth = 8;
      sCtx.stroke();

      sCtx.rotate((15 * Math.PI) / 180);
      sCtx.fillStyle = 'rgba(56, 189, 248, 0.45)';
      sCtx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
      sCtx.lineWidth = 2;
      sCtx.fillRect(-140, -140, 280, 280);
      sCtx.strokeRect(-140, -140, 280, 280);

      sCtx.strokeStyle = 'rgba(239, 68, 68, 0.8)';
      sCtx.setLineDash([3, 3]);
      sCtx.beginPath();
      sCtx.arc(0, 0, 16, 0, Math.PI * 2);
      sCtx.stroke();
      sCtx.setLineDash([]);
      sCtx.fillStyle = '#ef4444';
      sCtx.beginPath();
      sCtx.arc(0, 0, 3, 0, Math.PI * 2);
      sCtx.fill();
      sCtx.restore();

      const barX = 70, barY = 820, barLength = 160;
      sCtx.fillStyle = '#ffffff';
      sCtx.fillRect(barX, barY, barLength, 6);
      sCtx.font = 'bold 18px sans-serif';
      sCtx.textAlign = 'center';
      sCtx.fillText('10 μm', barX + barLength / 2, barY - 6);
      sCtx.font = '14px monospace';
      sCtx.textAlign = 'left';
      sCtx.fillText('Optical Device · Quartz Platelet · 50× Objective', barX, barY + 30);
    } else if (type === 'retardance_error') {
      fileName = 'Strained_2D_Flake_100x.png';
      sampleTitle = '应变各向异性薄片 (δ=165°)';
      const bgGrad = sCtx.createLinearGradient(0, 0, 1200, 900);
      bgGrad.addColorStop(0, '#312e81');
      bgGrad.addColorStop(0.5, '#3730a3');
      bgGrad.addColorStop(1, '#1e1b4b');
      sCtx.fillStyle = bgGrad;
      sCtx.fillRect(0, 0, 1200, 900);

      for (let r = 80; r < 400; r += 60) {
        sCtx.strokeStyle = `rgba(244, 114, 182, ${0.35 - r / 1200})`;
        sCtx.lineWidth = 4;
        sCtx.beginPath();
        sCtx.ellipse(600, 450, r * 1.3, r * 0.8, Math.PI / 6, 0, Math.PI * 2);
        sCtx.stroke();
      }

      sCtx.save();
      sCtx.translate(600, 450);
      sCtx.fillStyle = 'rgba(129, 140, 248, 0.55)';
      sCtx.strokeStyle = 'rgba(199, 210, 254, 0.6)';
      sCtx.lineWidth = 2;
      sCtx.beginPath();
      sCtx.moveTo(-160, -90);
      sCtx.lineTo(140, -110);
      sCtx.lineTo(190, 80);
      sCtx.lineTo(-30, 150);
      sCtx.lineTo(-170, 70);
      sCtx.closePath();
      sCtx.fill();
      sCtx.stroke();

      sCtx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      sCtx.beginPath();
      sCtx.arc(0, 0, 15, 0, Math.PI * 2);
      sCtx.stroke();
      sCtx.fillStyle = '#ef4444';
      sCtx.beginPath();
      sCtx.arc(0, 0, 2.5, 0, Math.PI * 2);
      sCtx.fill();
      sCtx.restore();

      const barX = 70, barY = 820, barLength = 120;
      sCtx.fillStyle = '#ffffff';
      sCtx.fillRect(barX, barY, barLength, 6);
      sCtx.font = 'bold 18px sans-serif';
      sCtx.textAlign = 'center';
      sCtx.fillText('5 μm', barX + barLength / 2, barY - 6);
      sCtx.font = '14px monospace';
      sCtx.textAlign = 'left';
      sCtx.fillText('Strained Flake Micrograph · 100× Objective · Birefringence Mismatch', barX, barY + 30);
    } else if (type === 'linear_drift') {
      fileName = 'Laser_InSitu_Drift_Sample.png';
      sampleTitle = '激光光热漂移样本';
      sCtx.fillStyle = '#1e293b';
      sCtx.fillRect(0, 0, 1200, 900);

      sCtx.save();
      sCtx.translate(600, 450);
      const halo = sCtx.createRadialGradient(0, 0, 5, 0, 0, 180);
      halo.addColorStop(0, 'rgba(251, 146, 60, 0.45)');
      halo.addColorStop(0.5, 'rgba(234, 88, 12, 0.15)');
      halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
      sCtx.fillStyle = halo;
      sCtx.fillRect(-200, -200, 400, 400);

      sCtx.rotate((11.5 * Math.PI) / 180);
      sCtx.fillStyle = 'rgba(100, 116, 139, 0.6)';
      sCtx.fillRect(-120, -90, 240, 180);
      sCtx.strokeStyle = 'rgba(148, 163, 184, 0.8)';
      sCtx.strokeRect(-120, -90, 240, 180);

      sCtx.fillStyle = '#f97316';
      sCtx.beginPath();
      sCtx.arc(0, 0, 6, 0, Math.PI * 2);
      sCtx.fill();
      sCtx.restore();

      const barX = 70, barY = 820, barLength = 120;
      sCtx.fillStyle = '#ffffff';
      sCtx.fillRect(barX, barY, barLength, 6);
      sCtx.font = 'bold 18px sans-serif';
      sCtx.textAlign = 'center';
      sCtx.fillText('5 μm', barX + barLength / 2, barY - 6);
      sCtx.font = '14px monospace';
      sCtx.textAlign = 'left';
      sCtx.fillText('In-situ Photothermal Decay · 100× Objective', barX, barY + 30);
    } else {
      fileName = '2D_ReS2_Crystal_Sample_100x.png';
      sampleTitle = 'ReS₂ 晶体微片 (SiO₂/Si 基底)';
      const bgGradient = sCtx.createLinearGradient(0, 0, 1200, 900);
      bgGradient.addColorStop(0, '#4a4878');
      bgGradient.addColorStop(0.5, '#545284');
      bgGradient.addColorStop(1, '#474574');
      sCtx.fillStyle = bgGradient;
      sCtx.fillRect(0, 0, 1200, 900);

      const vigGrad = sCtx.createRadialGradient(600, 450, 200, 600, 450, 750);
      vigGrad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
      vigGrad.addColorStop(0.7, 'rgba(0, 0, 0, 0)');
      vigGrad.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
      sCtx.fillStyle = vigGrad;
      sCtx.fillRect(0, 0, 1200, 900);

      sCtx.fillStyle = 'rgba(255, 255, 255, 0.15)';
      for (let i = 0; i < 40; i++) {
        const px = (i * 137.5) % 1200;
        const py = (i * 229.3) % 900;
        sCtx.beginPath();
        sCtx.arc(px, py, (i % 3 === 0) ? 2 : 1, 0, Math.PI * 2);
        sCtx.fill();
      }

      sCtx.save();
      sCtx.translate(600, 450);

      sCtx.fillStyle = 'rgba(92, 160, 148, 0.45)';
      sCtx.beginPath();
      sCtx.moveTo(-180, 110);
      sCtx.lineTo(130, 170);
      sCtx.lineTo(210, -70);
      sCtx.lineTo(20, -190);
      sCtx.lineTo(-140, -120);
      sCtx.closePath();
      sCtx.fill();

      sCtx.fillStyle = 'rgba(74, 118, 172, 0.65)';
      sCtx.strokeStyle = 'rgba(180, 220, 255, 0.5)';
      sCtx.lineWidth = 1.5;
      sCtx.beginPath();
      sCtx.moveTo(-140, 70);
      sCtx.lineTo(95, 120);
      sCtx.lineTo(170, -50);
      sCtx.lineTo(10, -140);
      sCtx.lineTo(-115, -80);
      sCtx.closePath();
      sCtx.fill();
      sCtx.stroke();

      sCtx.fillStyle = 'rgba(60, 90, 140, 0.4)';
      sCtx.beginPath();
      sCtx.moveTo(-115, -80);
      sCtx.lineTo(10, -140);
      sCtx.lineTo(-40, -175);
      sCtx.lineTo(-155, -110);
      sCtx.closePath();
      sCtx.fill();

      sCtx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      sCtx.lineWidth = 1.2;
      sCtx.setLineDash([3, 3]);
      sCtx.beginPath();
      sCtx.arc(0, 0, 14, 0, Math.PI * 2);
      sCtx.stroke();
      sCtx.setLineDash([]);
      sCtx.beginPath();
      sCtx.arc(0, 0, 2.5, 0, Math.PI * 2);
      sCtx.fillStyle = 'rgba(239, 68, 68, 0.9)';
      sCtx.fill();

      sCtx.restore();

      const barX = 70, barY = 820, barLength = 120;
      sCtx.fillStyle = '#ffffff';
      sCtx.fillRect(barX, barY, barLength, 6);
      sCtx.font = 'bold 18px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      sCtx.textAlign = 'center';
      sCtx.textBaseline = 'bottom';
      sCtx.shadowColor = 'rgba(0,0,0,0.8)';
      sCtx.shadowBlur = 4;
      sCtx.fillText('5 μm', barX + barLength / 2, barY - 6);
      sCtx.shadowBlur = 0;

      sCtx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      sCtx.font = '14px ui-monospace, monospace';
      sCtx.textAlign = 'left';
      sCtx.fillText('Optical Micrograph · 100× Objective · SiO₂/Si (300nm) · ReS₂ Flake', barX, barY + 30);
    }

    return {
      fileName,
      sampleTitle,
      dataUrl: sampleCanvas.toDataURL('image/png')
    };
  }

  global.OverlaySampleGenerator = { generate };
})(typeof window !== 'undefined' ? window : globalThis);
