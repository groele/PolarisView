/**
 * overlay-manager.js (Optical Image & Polar Overlay Engine)
 * 高保真样品光学照片与极坐标偏振图叠加渲染引擎
 * 针对二维材料/各向异性晶体科研：支持显微镜照片导入、滤镜调节、极坐标矢量渲染、画布交互拖拽对准与 4K 出版级图片导出
 */

class PolarOverlayManager {
  constructor(canvasId) {
    this.canvasId = canvasId;
    this.canvas = document.getElementById(canvasId);
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;

    this.image = null;
    this.imageName = '';
    this.isSampleImage = false;
    this.polarData = null;

    // 图像与叠加参数
    this.imageFilters = {
      brightness: 100, // 50% - 150%
      contrast: 100,   // 50% - 200%
      grayscale: false,
      invert: false,
      flipX: false,    // 水平镜像翻转 (适配反射式显微镜光路)
      flipY: false     // 垂直镜像翻转 (适配相机倒置安装)
    };

    this.currentPresetKey = 'real_pol';
    this.currentPresetSampleName = 'ReS₂ 晶体微片 (SiO₂/Si 基底)';

    this.overlayConfig = {
      offsetX: 0,      // 像素偏移（相对于画布/图片中心）
      offsetY: 0,
      scale: 0.38,     // 相对图像短边比例 (0.1 ~ 1.5)
      rotation: 0,     // 旋转对准角度 (度，-180 ~ 180)
      opacity: 0.88,   // 叠加不透明度 (0.1 ~ 1.0)
      mode: 'all',     // 'all' (拟合+点+误差带) | 'fit_only' (仅理论拟合) | 'points_only' (仅实测数据点)
      lineWidth: 2.5,  // 曲线线宽
      bgStyle: 'transparent', // 'transparent' | 'glass' | 'white' | 'dark'
      showGrid: true,  // 显示同心极坐标网格与角度射线
      showAxes: true,  // 显示 0°/90° 主轴
      showLabels: true, // 显示 0°, 90°, 180°, 270° 刻度标签
      showFastAxis: true, // 标出快轴方向射线
      showBadge: true, // 学术信息浮签 (θmax, ER, Sample)
      badgeCorner: 'bottom-right', // 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'
      showReticle: true, // 微区准星与激光斑对准标尺 (助力精准定位样品晶片)
      dynamicRange: true, // 动态各向异性特征展开 (彻底解决基底大底噪将花瓣压成正圆的问题)
      theme: 'nature', // 'nature' | 'emerald' | 'science' | 'amber' | 'prl' | 'ieee' | 'dark_lab' | 'high_contrast' | 'platinum'
      customColor: '#2563eb'
    };

    // 交互拖拽、旋转与单点吸附状态
    this.isDragging = false;
    this.isSnapPending = false;
    this.isRotating = false;
    this.rotateStartAngle = 0;
    this.rotateStartRot = 0;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.dragStartOffsetX = 0;
    this.dragStartOffsetY = 0;
    this.hasDraggedMeaningfully = false;

    // 底图平移与缩放 (Pan & Zoom)
    this.imagePanX = 0;
    this.imagePanY = 0;
    this.imageZoom = 1.0;
    this.isPanningImage = false;
    this.panStartX = 0;
    this.panStartY = 0;
    this.panStartImgX = 0;
    this.panStartImgY = 0;

    // 角度精密调谐状态 (支持 0.1° 亚度步进、角度吸附与撤销栈)
    this.rotationStep = 1;
    this.rotationSnap = false;
    this.rotationSnapAngle = 15;
    this.rotationHistory = [];
    this._rotGuideUntil = 0;
    this._rotGuideTimer = null;

    // 回调通知
    this.onConfigChange = null;
    this.onImageLoaded = null;
    this.onHudFeedback = null;

    this.initCanvasEvents();
    const container = this.canvas?.parentElement;
    if (container && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(container);
    }
    // 核心重构：优先呈现极坐标图，严禁默认载入虚构底图，保持 this.image = null
    this.image = null;
    this.imageName = '';
    this.isSampleImage = false;
  }

  getPalette() {
    const theme = this.overlayConfig.theme || 'nature';
    const palettes = {
      nature: {
        fit: '#7c3aed', mean: '#dc2626', points: '#1d4ed8', errArea: 'rgba(220, 38, 38, 0.22)',
        grid: 'rgba(255, 255, 255, 0.45)', gridDark: 'rgba(15, 23, 42, 0.35)',
        text: '#ffffff', textDark: '#0f172a', fastAxis: '#10b981'
      },
      emerald: {
        fit: '#10b981', mean: '#f59e0b', points: '#06b6d4', errArea: 'rgba(16, 185, 129, 0.22)',
        grid: 'rgba(255, 255, 255, 0.55)', gridDark: 'rgba(16, 185, 129, 0.35)',
        text: '#ffffff', textDark: '#10b981', fastAxis: '#34d399'
      },
      science: {
        fit: '#4f46e5', mean: '#e11d48', points: '#0284c7', errArea: 'rgba(225, 29, 72, 0.22)',
        grid: 'rgba(255, 255, 255, 0.45)', gridDark: 'rgba(15, 23, 42, 0.35)',
        text: '#ffffff', textDark: '#0f172a', fastAxis: '#14b8a6'
      },
      amber: {
        fit: '#f59e0b', mean: '#ef4444', points: '#38bdf8', errArea: 'rgba(245, 158, 11, 0.22)',
        grid: 'rgba(255, 255, 255, 0.5)', gridDark: 'rgba(245, 158, 11, 0.3)',
        text: '#ffffff', textDark: '#f59e0b', fastAxis: '#fbbf24'
      },
      prl: {
        fit: '#9333ea', mean: '#b91c1c', points: '#2563eb', errArea: 'rgba(185, 28, 28, 0.22)',
        grid: 'rgba(255, 255, 255, 0.45)', gridDark: 'rgba(0, 0, 0, 0.4)',
        text: '#ffffff', textDark: '#000000', fastAxis: '#16a34a'
      },
      ieee: {
        fit: '#5c2d91', mean: '#cc0000', points: '#005596', errArea: 'rgba(204, 0, 0, 0.22)',
        grid: 'rgba(255, 255, 255, 0.45)', gridDark: 'rgba(17, 24, 39, 0.35)',
        text: '#ffffff', textDark: '#111827', fastAxis: '#00857c'
      },
      dark_lab: {
        fit: '#c084fc', mean: '#f87171', points: '#38bdf8', errArea: 'rgba(248, 113, 113, 0.25)',
        grid: 'rgba(255, 255, 255, 0.5)', gridDark: 'rgba(248, 250, 252, 0.4)',
        text: '#f8fafc', textDark: '#f8fafc', fastAxis: '#34d399'
      },
      high_contrast: {
        fit: '#00ffff', mean: '#ff0055', points: '#ffff00', errArea: 'rgba(255, 0, 85, 0.28)',
        grid: 'rgba(255, 255, 255, 0.65)', gridDark: 'rgba(0, 0, 0, 0.55)',
        text: '#ffffff', textDark: '#ffff00', fastAxis: '#00ff66'
      },
      platinum: {
        fit: '#ffffff', mean: '#38bdf8', points: '#a855f7', errArea: 'rgba(255, 255, 255, 0.2)',
        grid: 'rgba(255, 255, 255, 0.6)', gridDark: 'rgba(255, 255, 255, 0.4)',
        text: '#ffffff', textDark: '#ffffff', fastAxis: '#00f5ff'
      }
    };
    return palettes[theme] || palettes.nature;
  }

  normalizeRotation(angle) {
    let val = Number(angle);
    if (!Number.isFinite(val)) return 0;
    val = Math.round(val * 10) / 10;
    while (val > 180) val = Math.round((val - 360) * 10) / 10;
    while (val <= -180) val = Math.round((val + 360) * 10) / 10;
    if (Object.is(val, -0) || val === 0) val = 0;
    return val;
  }

  formatRotation(angle) {
    const val = this.normalizeRotation(angle);
    return Number.isInteger(val) ? `${val}°` : `${val.toFixed(1)}°`;
  }

  setRotationStep(step) {
    const num = Number(step);
    if (!Number.isFinite(num) || num <= 0) return;
    this.rotationStep = Math.round(num * 10) / 10;
  }

  setRotationSnap(enabled) {
    this.rotationSnap = Boolean(enabled);
  }

  recordRotationHistory(prevAngle) {
    if (!Array.isArray(this.rotationHistory)) this.rotationHistory = [];
    const normalized = this.normalizeRotation(prevAngle);
    const last = this.rotationHistory[this.rotationHistory.length - 1];
    if (last === normalized) return;
    this.rotationHistory.push(normalized);
    if (this.rotationHistory.length > 30) {
      this.rotationHistory.shift();
    }
  }

  undoRotation() {
    if (!Array.isArray(this.rotationHistory) || !this.rotationHistory.length) return false;
    const prev = this.rotationHistory.pop();
    this.setRotation(prev, { recordHistory: false, showGuide: true, feedbackPrefix: '已撤销至' });
    return true;
  }

  getFitThetaMax() {
    const reportable = this.polarData?.qualityAudit
      ? this.polarData.qualityAudit.claimLevel !== 'blocked'
      : (this.polarData?.isReportable !== false);
    if (!reportable) return null;
    const p = this.polarData?.fitResult?.params || this.polarData?.polarFit?.params;
    const rawTheta0 = p?.thetaMax ?? p?.theta0 ?? p?.theta0Deg;
    const numTheta = parseFloat(rawTheta0);
    return Number.isFinite(numTheta) ? this.normalizeRotation(numTheta) : null;
  }

  alignToFastAxis() {
    const thetaMax = this.getFitThetaMax();
    if (thetaMax === null) return null;
    this.setRotation(thetaMax, { recordHistory: true, showGuide: true, feedbackPrefix: '已对齐主轴 θmax' });
    return thetaMax;
  }

  triggerRotationGuide(durationMs = 1100) {
    this._rotGuideUntil = Date.now() + durationMs;
    if (this._rotGuideTimer) clearTimeout(this._rotGuideTimer);
    this._rotGuideTimer = setTimeout(() => {
      this._rotGuideTimer = null;
      if (!this.isRotating) {
        this.requestRender();
      }
    }, durationMs + 30);
  }

  stepRotation(delta, opts = {}) {
    const prev = this.normalizeRotation(this.overlayConfig.rotation || 0);
    const next = this.normalizeRotation(prev + delta);
    if (opts.recordHistory !== false && next !== prev) {
      this.recordRotationHistory(prev);
    }
    this.overlayConfig.rotation = next;
    if (opts.showGuide !== false) {
      this.triggerRotationGuide();
    }
    if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
    if (this.onHudFeedback && opts.silent !== true) {
      const sign = delta > 0 ? `+${Number.isInteger(delta) ? delta : Number(delta.toFixed(1))}°` : `${Number.isInteger(delta) ? delta : Number(delta.toFixed(1))}°`;
      this.onHudFeedback(`对齐偏角 ${this.formatRotation(next)} (${sign})`);
    }
    this.requestRender();
  }

  setRotation(angle, opts = {}) {
    const prev = this.normalizeRotation(this.overlayConfig.rotation || 0);
    let target = Number(angle);
    if (!Number.isFinite(target)) return;
    if (opts.allowSnap && this.rotationSnap && this.rotationSnapAngle > 0) {
      target = Math.round(target / this.rotationSnapAngle) * this.rotationSnapAngle;
    }
    const newRot = this.normalizeRotation(target);
    if (opts.recordHistory !== false && newRot !== prev) {
      this.recordRotationHistory(prev);
    }
    this.overlayConfig.rotation = newRot;
    if (opts.showGuide !== false) {
      this.triggerRotationGuide();
    }
    if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
    if (this.onHudFeedback && opts.silent !== true) {
      const prefix = opts.feedbackPrefix || '对齐偏角';
      this.onHudFeedback(`${prefix} ${this.formatRotation(newRot)}`);
    }
    this.requestRender();
  }

  setBadgeCorner(corner) {
    this.overlayConfig.badgeCorner = corner;
    if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
    this.render();
  }

  initCanvasEvents() {
    if (!this.canvas) return;

    this.canvas.addEventListener('mousedown', (e) => this.handleMouseDown(e));
    this.canvas.addEventListener('mouseup', (e) => this.handleMouseUp(e));
    window.addEventListener('mousemove', (e) => this.handleMouseMove(e));
    window.addEventListener('mouseup', (e) => this.handleMouseUp(e));

    // 滚轮缩放：Ctrl+滚轮缩放底图，Shift+滚轮按当前步长旋转极坐标（Alt+Shift 为 0.1° 精调），默认滚轮缩放极坐标
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.image && e.ctrlKey) {
        // Ctrl + 滚轮平滑缩放底图
        const zoomDelta = e.deltaY < 0 ? 0.05 : -0.05;
        this.imageZoom = Math.max(0.1, Math.min(6.0, parseFloat(((this.imageZoom || 1.0) + zoomDelta).toFixed(3))));
        if (this.onHudFeedback) this.onHudFeedback(`底图缩放 ${Math.round(this.imageZoom * 100)}%`);
        this.requestRender();
      } else if (e.shiftKey) {
        // Shift + 滚轮按当前选定步长平滑旋转对齐晶棱
        const step = e.altKey ? 0.1 : (this.rotationStep || 1);
        const rotDelta = e.deltaY < 0 ? step : -step;
        this.stepRotation(rotDelta);
      } else {
        const delta = e.deltaY < 0 ? 0.03 : -0.03;
        const newScale = Math.max(0.1, Math.min(1.5, this.overlayConfig.scale + delta));
        this.overlayConfig.scale = parseFloat(newScale.toFixed(3));
        if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
        if (this.onHudFeedback) this.onHudFeedback(`极坐标尺寸 ${Math.round(this.overlayConfig.scale * 100)}%`);
        this.requestRender();
      }
    }, { passive: false });

    // 拖拽文件进入画布直接加载
    const container = this.canvas.parentElement;
    if (container) {
      container.addEventListener('dragover', (e) => {
        e.preventDefault();
        container.classList.add('drag-over');
      });
      container.addEventListener('dragleave', () => {
        container.classList.remove('drag-over');
      });
      container.addEventListener('drop', (e) => {
        e.preventDefault();
        container.classList.remove('drag-over');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          if (this.onImageDropped) {
            this.onImageDropped(e.dataTransfer.files[0]);
          } else {
            this.loadImageFromFile(e.dataTransfer.files[0]);
          }
        }
      });
    }

    // 实验室触屏与平板手势交互支持 (Touch Events)
    this.canvas.addEventListener('touchstart', (e) => this.handleTouchStart(e), { passive: false });
    this.canvas.addEventListener('touchmove', (e) => this.handleTouchMove(e), { passive: false });
    this.canvas.addEventListener('touchend', (e) => this.handleTouchEnd(e), { passive: false });
    this.canvas.addEventListener('keydown', (e) => this.handleCanvasKeyDown(e));
  }

  handleCanvasKeyDown(e) {
    const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
    if (arrows.includes(e.key)) {
      e.preventDefault();
      const rect = this.canvas.getBoundingClientRect();
      const scaleX = this.canvas.width / (rect.width || this.canvas.width || 1);
      const scaleY = this.canvas.height / (rect.height || this.canvas.height || 1);
      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'ArrowLeft') this.overlayConfig.offsetX -= Math.round(step * scaleX);
      if (e.key === 'ArrowRight') this.overlayConfig.offsetX += Math.round(step * scaleX);
      if (e.key === 'ArrowUp') this.overlayConfig.offsetY -= Math.round(step * scaleY);
      if (e.key === 'ArrowDown') this.overlayConfig.offsetY += Math.round(step * scaleY);
      if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
      this.requestRender();
      return;
    }

    if (['+', '=', '-', '_'].includes(e.key)) {
      e.preventDefault();
      const direction = (e.key === '+' || e.key === '=') ? 1 : -1;
      const nextScale = Math.max(0.1, Math.min(1.5, this.overlayConfig.scale + direction * 0.02));
      this.overlayConfig.scale = parseFloat(nextScale.toFixed(3));
      if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
      if (this.onHudFeedback) this.onHudFeedback(`极坐标尺寸 ${Math.round(this.overlayConfig.scale * 100)}%`);
      this.requestRender();
      return;
    }

    if (e.key === '[' || e.key === '{' || e.key === ']' || e.key === '}') {
      e.preventDefault();
      const dir = (e.key === ']' || e.key === '}') ? 1 : -1;
      const baseStep = e.altKey ? 0.1 : (this.rotationStep || 1);
      const step = e.shiftKey ? baseStep * 5 : baseStep;
      this.stepRotation(dir * step);
      return;
    }

    if (e.key === '0') {
      e.preventDefault();
      this.setRotation(0, { feedbackPrefix: '已归零' });
    }
  }

  handleTouchStart(e) {
    if (!e.touches) return;
    if (e.touches.length === 1) {
      const t = e.touches[0];
      this.handleMouseDown({
        clientX: t.clientX,
        clientY: t.clientY,
        button: 0,
        ctrlKey: false,
        altKey: false,
        shiftKey: false
      });
    } else if (e.touches.length === 2) {
      e.preventDefault();
      this.isPinching = true;
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      this.initialPinchDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      this.initialPinchScale = this.overlayConfig.scale;
      this.initialPinchZoom = this.imageZoom || 1.0;
    }
  }

  handleTouchMove(e) {
    if (!e.touches) return;
    if (this.isPinching && e.touches.length === 2) {
      e.preventDefault();
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const currentDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      if (this.initialPinchDist > 0) {
        const factor = currentDist / this.initialPinchDist;
        if (this.image) {
          this.imageZoom = Math.max(0.1, Math.min(6.0, parseFloat((this.initialPinchZoom * factor).toFixed(3))));
        } else {
          this.overlayConfig.scale = Math.max(0.1, Math.min(1.5, parseFloat((this.initialPinchScale * factor).toFixed(3))));
          if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
        }
        this.requestRender();
      }
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      this.handleMouseMove({
        clientX: t.clientX,
        clientY: t.clientY
      });
    }
  }

  handleTouchEnd(e) {
    if (this.isPinching) {
      this.isPinching = false;
      return;
    }
    if (e.changedTouches && e.changedTouches.length > 0) {
      const t = e.changedTouches[0];
      this.handleMouseUp({
        clientX: t.clientX,
        clientY: t.clientY
      });
    } else {
      this.handleMouseUp();
    }
  }

  handleMouseDown(e) {
    if (!this.canvas) return;

    const rect = this.canvas.getBoundingClientRect();
    const rw = rect.width || this.canvas.width || 800;
    const rh = rect.height || this.canvas.height || 600;
    const mouseX = (e.clientX - rect.left) * (this.canvas.width / rw);
    const mouseY = (e.clientY - rect.top) * (this.canvas.height / rh);
    const centerX = this.canvas.width / 2 + this.overlayConfig.offsetX;
    const centerY = this.canvas.height / 2 + this.overlayConfig.offsetY;

    // 1. 中键拖拽或 Ctrl + 左键：平移底图 (Pan Background Image)
    if (this.image && (e.button === 1 || (e.button === 0 && e.ctrlKey))) {
      this.isPanningImage = true;
      this.panStartX = e.clientX;
      this.panStartY = e.clientY;
      this.panStartImgX = this.imagePanX || 0;
      this.panStartImgY = this.imagePanY || 0;
      this.canvas.style.cursor = 'move';
      return;
    }

    // 2. Alt + 拖拽：原位环形旋转
    if (e.altKey) {
      this.isRotating = true;
      this.rotateStartAngle = Math.atan2(mouseY - centerY, mouseX - centerX);
      this.rotateStartRot = this.overlayConfig.rotation;
      this.canvas.style.cursor = 'crosshair';
      return;
    }

    // 3. 普通左键：仅在点击极坐标区域时允许拖拽平移；Shift+单击用于吸附定位
    if (e.button === 0) {
      if (e.shiftKey) {
        this.isSnapPending = true;
        this.dragStartX = e.clientX;
        this.dragStartY = e.clientY;
        this.hasDraggedMeaningfully = false;
        return;
      }
      const dist = Math.hypot(mouseX - centerX, mouseY - centerY);
      const polarRadius = Math.min(this.canvas.width, this.canvas.height) * this.overlayConfig.scale;
      if (dist <= polarRadius * 1.15) {
        this.isDragging = true;
        this.dragStartX = e.clientX;
        this.dragStartY = e.clientY;
        this.dragStartOffsetX = this.overlayConfig.offsetX;
        this.dragStartOffsetY = this.overlayConfig.offsetY;
        this.hasDraggedMeaningfully = false;
        this.canvas.style.cursor = 'grabbing';
      }
    }
  }

  handleMouseMove(e) {
    if (!this.canvas) return;

    const rect = this.canvas.getBoundingClientRect();
    const rw = rect.width || this.canvas.width || 800;
    const rh = rect.height || this.canvas.height || 600;
    const scaleFactorX = this.canvas.width / rw;
    const scaleFactorY = this.canvas.height / rh;
    const mouseX = (e.clientX - rect.left) * scaleFactorX;
    const mouseY = (e.clientY - rect.top) * scaleFactorY;
    const centerX = this.canvas.width / 2 + this.overlayConfig.offsetX;
    const centerY = this.canvas.height / 2 + this.overlayConfig.offsetY;

    // 1. 底图平移中
    if (this.isPanningImage) {
      const dx = (e.clientX - this.panStartX) * scaleFactorX;
      const dy = (e.clientY - this.panStartY) * scaleFactorY;
      this.imagePanX = Math.round(this.panStartImgX + dx);
      this.imagePanY = Math.round(this.panStartImgY + dy);
      this.requestRender();
      return;
    }

    // 2. 旋转中
    if (this.isRotating) {
      const currentAngle = Math.atan2(mouseY - centerY, mouseX - centerX);
      const diffDeg = ((currentAngle - this.rotateStartAngle) * 180) / Math.PI;
      let target = this.rotateStartRot - diffDeg;
      if ((this.rotationSnap || e.shiftKey) && this.rotationSnapAngle > 0) {
        target = Math.round(target / this.rotationSnapAngle) * this.rotationSnapAngle;
      }
      const newRot = this.normalizeRotation(target);
      this.overlayConfig.rotation = newRot;
      if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
      if (this.onHudFeedback) {
        const snapTag = (this.rotationSnap || e.shiftKey) ? ' · 15°吸附' : '';
        this.onHudFeedback(`对齐偏角 ${this.formatRotation(newRot)}${snapTag}`);
      }
      this.requestRender();
      return;
    }

    // 3. 悬停光标状态
    if (!this.isDragging) {
      if (this.image && e.ctrlKey) {
        this.canvas.style.cursor = 'move';
      } else if (e.altKey) {
        this.canvas.style.cursor = 'alias';
      } else if (e.shiftKey) {
        this.canvas.style.cursor = 'crosshair';
      } else {
        const dist = Math.hypot(mouseX - centerX, mouseY - centerY);
        const polarRadius = Math.min(this.canvas.width, this.canvas.height) * this.overlayConfig.scale;
        this.canvas.style.cursor = dist <= polarRadius * 1.15 ? 'grab' : 'default';
      }
      return;
    }

    // 4. 极坐标拖拽中（超过 4px 阈值才真正触发位移，避免普通点击抖动误移）
    const dx = (e.clientX - this.dragStartX) * scaleFactorX;
    const dy = (e.clientY - this.dragStartY) * scaleFactorY;

    if (!this.hasDraggedMeaningfully) {
      if (Math.hypot(dx, dy) <= 4) return;
      this.hasDraggedMeaningfully = true;
    }

    this.overlayConfig.offsetX = Math.round(this.dragStartOffsetX + dx);
    this.overlayConfig.offsetY = Math.round(this.dragStartOffsetY + dy);

    if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
    this.requestRender();
  }

  handleMouseUp(e) {
    if (this.isPanningImage) {
      this.isPanningImage = false;
      if (this.canvas) this.canvas.style.cursor = 'grab';
      this.render();
      return;
    }

    if (this.isRotating) {
      this.isRotating = false;
      if (this.normalizeRotation(this.rotateStartRot) !== this.normalizeRotation(this.overlayConfig.rotation)) {
        this.recordRotationHistory(this.rotateStartRot);
      }
      this.triggerRotationGuide(700);
      if (this.canvas) this.canvas.style.cursor = 'grab';
      this.render();
      return;
    }

    if (this.isSnapPending) {
      this.isSnapPending = false;
      if (e && e.shiftKey && this.canvas) {
        const rect = this.canvas.getBoundingClientRect();
        const rw = rect.width || this.canvas.width || 800;
        const rh = rect.height || this.canvas.height || 600;
        const isInsideCanvas = (
          e.clientX >= rect.left && e.clientX <= rect.right &&
          e.clientY >= rect.top && e.clientY <= rect.bottom
        );
        if (isInsideCanvas) {
          const scaleFactorX = this.canvas.width / rw;
          const scaleFactorY = this.canvas.height / rh;
          const clickCanvasX = (e.clientX - rect.left) * scaleFactorX;
          const clickCanvasY = (e.clientY - rect.top) * scaleFactorY;
          this.overlayConfig.offsetX = Math.round(clickCanvasX - this.canvas.width / 2);
          this.overlayConfig.offsetY = Math.round(clickCanvasY - this.canvas.height / 2);
          if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
          this.render();
        }
      }
      return;
    }

    if (this.isDragging) {
      const moved = this.hasDraggedMeaningfully;
      this.isDragging = false;
      this.hasDraggedMeaningfully = false;
      if (this.canvas) this.canvas.style.cursor = 'grab';
      if (moved) this.render();
    }
  }

  /**
   * 从文件（File/Blob）载入光学图像
   */
  loadImageFromFile(file) {
    if (!file) return false;

    const isImage = (file.type && file.type.startsWith('image/')) ||
      /\.(png|jpe?g|webp|bmp|gif|svg|tif|tiff)$/i.test(file.name || '');

    if (!isImage) {
      alert('请选择有效的图像文件 (支持 PNG, JPG, WebP, BMP 等格式)');
      return false;
    }

    const fileName = file.name || 'pasted_optical_image.png';
    const reader = new FileReader();
    reader.onerror = () => {
      console.error('读取图像文件失败:', fileName);
      alert('读取图像文件失败，请检查文件权限或重试。');
    };
    reader.onload = (e) => {
      const dataUrl = e.target.result;
      const img = new Image();
      img.onload = () => {
        this.image = img;
        this.imageName = fileName;
        this.isSampleImage = false;
        this.imagePanX = 0;
        this.imagePanY = 0;
        this.imageZoom = 1.0;
        this.resetOverlayPosition();
        this.resize();
        this.render();
        const w = img.naturalWidth || img.width || 1200;
        const h = img.naturalHeight || img.height || 900;
        if (this.onImageLoaded) this.onImageLoaded(fileName, w, h, dataUrl);
      };
      img.onerror = () => {
        console.error('图像解码失败:', fileName);
        alert(`无法解码图像文件 "${fileName}"。\n如果该文件为 TIFF 或专业显微镜专有格式，请先另存为 PNG 或 JPG 格式后导入。`);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    return true;
  }

  /**
   * 载入内置的真实感二维材料显微镜示例图（委托给 OverlaySampleGenerator）
   */
  loadSampleMicrograph(type = 'real_pol', targetRotation = null) {
    const gen = globalThis.OverlaySampleGenerator?.generate(type);
    if (!gen) return;
    const { fileName, sampleTitle, dataUrl } = gen;
    this.currentPresetSampleName = sampleTitle;

    const img = new Image();
    img.onload = () => {
      this.image = img;
      this.imageName = fileName;
      this.isSampleImage = true;
      this.imagePanX = 0;
      this.imagePanY = 0;
      this.imageZoom = 1.0;
      this.overlayConfig.offsetX = 0;
      this.overlayConfig.offsetY = 0;
      if (targetRotation !== null && targetRotation !== undefined) {
        this.overlayConfig.rotation = targetRotation;
      }
      this.resize();
      this.render();
      if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
      if (this.onImageLoaded) this.onImageLoaded(this.imageName, img.width, img.height, dataUrl);
    };
    img.src = dataUrl;
  }

  /**
   * 载入预设套件 (Preset Bundle)：偏振数据配置与可选联动光学照片
   * 默认 autoLoadImage = false: 极坐标优先呈现，严禁自动强塞虚构参考底图
   */
  loadPresetBundle(presetKey, presetData, autoLoadImage = false) {
    this.currentPresetKey = presetKey || 'real_pol';
    const presets = typeof PolarizationPresets !== 'undefined' ? PolarizationPresets : null;
    const preset = presetData || (presets ? presets[presetKey] : null);
    const micro = preset?.micrograph || {};
    const targetRotation = micro.alignRotation !== undefined ? micro.alignRotation : 0;
    const targetScale = micro.defaultScale || 0.38;
    const targetDynamic = micro.dynamicRange !== undefined ? micro.dynamicRange : true;

    this.overlayConfig.rotation = targetRotation;
    this.overlayConfig.scale = targetScale;
    this.overlayConfig.dynamicRange = targetDynamic;
    this.overlayConfig.offsetX = 0;
    this.overlayConfig.offsetY = 0;
    if (micro.sampleName) {
      this.currentPresetSampleName = micro.sampleName;
    }

    // 仅在显式请求加载预设底图（如用户点击“预设联动图”按钮）时才载入内置显微镜底图
    if (autoLoadImage) {
      this.loadSampleMicrograph(micro.type || presetKey, targetRotation);
    } else {
      if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
      this.render();
    }
  }

  /**
   * 快速将极坐标中心对准目标样品薄片/激光斑微区并复位底图视野
   */
  locateOnTargetFlake() {
    this.overlayConfig.offsetX = 0;
    this.overlayConfig.offsetY = 0;
    this.imagePanX = 0;
    this.imagePanY = 0;
    this.imageZoom = 1.0;
    if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
    this.render();
  }

  /**
   * 复位底图平移与缩放视野
   */
  resetImageView() {
    this.imagePanX = 0;
    this.imagePanY = 0;
    this.imageZoom = 1.0;
    this.render();
  }

  clearImage() {
    this.image = null;
    this.imageName = '';
    this.isSampleImage = false;
    this.imagePanX = 0;
    this.imagePanY = 0;
    this.imageZoom = 1.0;
    this.imageFilters.flipX = false;
    this.imageFilters.flipY = false;
    this.render();
    if (this.onImageLoaded) this.onImageLoaded('', 0, 0, null);
  }

  setFlip(flipX, flipY) {
    if (typeof flipX === 'boolean') this.imageFilters.flipX = flipX;
    if (typeof flipY === 'boolean') this.imageFilters.flipY = flipY;
    this.render();
  }

  toggleFlipX() {
    this.imageFilters.flipX = !this.imageFilters.flipX;
    this.render();
    return this.imageFilters.flipX;
  }

  toggleFlipY() {
    this.imageFilters.flipY = !this.imageFilters.flipY;
    this.render();
    return this.imageFilters.flipY;
  }

  resetOverlayPosition() {
    this.overlayConfig.offsetX = 0;
    this.overlayConfig.offsetY = 0;
    this.overlayConfig.scale = 0.38;
    this.overlayConfig.rotation = 0;
    if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
    this.render();
  }

  updateConfig(newConfig) {
    this.overlayConfig = { ...this.overlayConfig, ...newConfig };
    if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
    this.requestRender();
  }

  updateFilters(newFilters) {
    this.imageFilters = { ...this.imageFilters, ...newFilters };
    this.requestRender();
  }

  resize() {
    if (!this.canvas) return;
    const container = this.canvas.parentElement;
    if (!container) return;

    const width = container.clientWidth;
    const height = container.clientHeight;

    // 仅在视口容器实际可见且具有正宽高时才设置物理像素与内联尺寸，防止在隐藏状态被默认值锁死
    if (width > 0 && height > 0) {
      const dpr = window.devicePixelRatio || 1;
      const pixelWidth = Math.round(width * dpr);
      const pixelHeight = Math.round(height * dpr);
      const sizeChanged = this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight || this._renderDpr !== dpr;
      if (!sizeChanged) return false;
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${height}px`;
      this._renderDpr = dpr;
      this.requestRender();
      return true;
    }
    return false;
  }

  /**
   * 基于 requestAnimationFrame 的平滑节能调度例程
   * 高频交互（鼠标拖拽、滚轮、触屏手势、滑块微调）自动合并为单帧渲染，杜绝 GPU 显存饱和与掉帧
   */
  requestRender() {
    if (this._renderRafId) return;
    if (typeof requestAnimationFrame !== 'function') {
      this.render();
      return;
    }
    this._renderRafId = requestAnimationFrame(() => {
      this._renderRafId = null;
      this.render();
    });
  }

  cancelPendingRender() {
    if (this._renderRafId) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._renderRafId);
      this._renderRafId = null;
    }
  }

  /**
   * 核心重绘例程：高保真呈现极坐标图与按需叠加光学显微图
   * 极坐标图作为第一视觉主体优先呈现，无底图时配合科研暗室网格与学术浮签
   */
  render() {
    this.cancelPendingRender();

    if (!this.canvas && typeof document !== 'undefined') {
      this.canvas = document.getElementById(this.canvasId);
      if (this.canvas) this.ctx = this.canvas.getContext('2d');
    }
    if (!this.canvas || !this.ctx) return;

    if (!this.canvas.width || !this.canvas.height) {
      this.resize();
    }

    const ctx = this.ctx;
    const width = this.canvas.width || 800;
    const height = this.canvas.height || 600;

    // 严密重置画布 2D 变换矩阵与滤镜状态，杜绝硬件加速下切片渲染残留与黑块 (Black tile clipping)
    const exportScale = this._exportScale || 1;
    ctx.setTransform(exportScale, 0, 0, exportScale, 0, 0);
    ctx.filter = 'none';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, width, height);

    // 1. 底图层绘制
    if (!this.image) {
      // 未导入底图时：呈现高品质科研暗室网格与温和操作引导胶囊
      this.drawEmptyBackdrop(ctx, width, height);
    } else {
      // 绘制用户导入或按需加载的光学背景图（支持 Pan & Zoom 与专业滤镜）
      this.drawBackgroundImage(ctx, width, height);
    }

    // 2. 计算极坐标图中心坐标与物理半径（始终作为尊享主体呈现）
    const centerX = width / 2 + (this.overlayConfig.offsetX || 0);
    const centerY = height / 2 + (this.overlayConfig.offsetY || 0);
    const minDim = Math.min(width, height);
    const radius = minDim * (this.overlayConfig.scale || 0.42);

    // 3. 绘制极坐标图矢量图层 (无论有无底图，均完整高保真呈现)
    this.drawPolarPlot(ctx, centerX, centerY, radius);

    // 3.5 屏幕交互时的旋转对齐辅助参考环 (不进入 4K 导出图片)
    if ((!this._exportScale || this._exportScale === 1) && (this.isRotating || Date.now() < this._rotGuideUntil)) {
      this.drawRotationGuide(ctx, centerX, centerY, radius);
    }

    // 4. 绘制学术角标水印卡片（实时显示晶棱偏角、θmax、消光比、偏振度等）
    if (this.overlayConfig.showBadge) {
      this.drawAcademicBadge(ctx, width, height);
    }

    // 绘制完成后再次显式复位滤镜与变换，杜绝污染外部管道与后续帧
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.filter = 'none';

    if (this.onRenderStateChange && (!this._exportScale || this._exportScale === 1)) {
      this.onRenderStateChange({
        hasImage: Boolean(this.image),
        hasPolarData: Boolean(this.polarData)
      });
    }
  }

  isUiDarkMode() {
    if (typeof document !== 'undefined' && document.body) {
      return document.body.getAttribute('data-theme') === 'dark';
    }
    return this.overlayConfig?.theme === 'dark_lab';
  }

  drawEmptyBackdrop(ctx, width, height) {
    const isDark = this.isUiDarkMode();

    // 1. 主题自适应科研背景（默认浅色学术白底，暗色模式为科研暗室底色）
    const grad = ctx.createRadialGradient(
      width / 2, height / 2, Math.min(width, height) * 0.15,
      width / 2, height / 2, Math.max(width, height) * 0.8
    );
    if (isDark) {
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(1, '#070b14');
    } else {
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(1, '#f1f5f9');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // 2. 细腻光学坐标毫米标尺网格
    const gridSize = 40;
    ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < width; x += gridSize) {
      ctx.moveTo(x, 0); ctx.lineTo(x, height);
    }
    for (let y = 0; y < height; y += gridSize) {
      ctx.moveTo(0, y); ctx.lineTo(width, y);
    }
    ctx.stroke();

    // 3. 次级精密点阵 (实验台氛围感)
    ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(100, 116, 139, 0.18)';
    const dotStep = 80;
    for (let x = dotStep / 2; x < width; x += dotStep) {
      for (let y = dotStep / 2; y < height; y += dotStep) {
        ctx.fillRect(x - 1, y - 1, 2, 2);
      }
    }

    // 4. 已有极坐标数据时展示顶部柔和磨砂提示胶囊（位于工具栏下方，不与中央引导卡片重叠）
    if (this.polarData && (!this._exportScale || this._exportScale === 1)) {
      ctx.save();
      const bannerText = '✨ 极坐标图已优先呈现 · 导入、拖入或 Ctrl+V 粘贴光学图即可叠加比对';
      ctx.font = '12.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      const textWidth = ctx.measureText(bannerText).width;
      const pillW = textWidth + 32;
      const pillH = 28;
      const pillX = (width - pillW) / 2;
      const pillY = 88;
      const r = 14;

      ctx.fillStyle = isDark ? 'rgba(30, 41, 59, 0.82)' : 'rgba(255, 255, 255, 0.9)';
      ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.3)' : 'rgba(37, 99, 235, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pillX + r, pillY);
      ctx.arcTo(pillX + pillW, pillY, pillX + pillW, pillY + pillH, r);
      ctx.arcTo(pillX + pillW, pillY + pillH, pillX, pillY + pillH, r);
      ctx.arcTo(pillX, pillY + pillH, pillX, pillY, r);
      ctx.arcTo(pillX, pillY, pillX + pillW, pillY, r);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isDark ? '#cbd5e1' : '#334155';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(bannerText, width / 2, pillY + pillH / 2);
      ctx.restore();
    }
  }

  drawBackgroundImage(ctx, destWidth, destHeight) {
    const img = this.image;
    if (!img) return;

    const imgW = img.naturalWidth || img.width;
    const imgH = img.naturalHeight || img.height;
    if (!imgW || !imgH || !Number.isFinite(imgW) || !Number.isFinite(imgH)) return;

    const dW = destWidth || this.canvas.width || 800;
    const dH = destHeight || this.canvas.height || 600;
    if (!dW || !dH || !Number.isFinite(dW) || !Number.isFinite(dH)) return;

    ctx.save();

    // 滤镜应用与显式复位保护
    const b = this.imageFilters.brightness;
    const c = this.imageFilters.contrast;
    const filters = [];
    if (b !== 100) filters.push(`brightness(${b}%)`);
    if (c !== 100) filters.push(`contrast(${c}%)`);
    if (this.imageFilters.grayscale) filters.push('grayscale(100%)');
    if (this.imageFilters.invert) filters.push('invert(100%)');
    if (filters.length > 0) {
      ctx.filter = filters.join(' ');
    } else {
      ctx.filter = 'none';
    }

    // 等比包含缩放并居中铺满
    const imgAspect = imgW / imgH;
    const destAspect = dW / dH;

    let baseW, baseH, baseX, baseY;
    if (imgAspect > destAspect) {
      // 图像更宽，按宽度填满，高度等比并上下居中
      baseW = dW;
      baseH = dW / imgAspect;
      baseX = 0;
      baseY = (dH - baseH) / 2;
    } else {
      // 图像更高，按高度填满，宽度等比并左右居中
      baseH = dH;
      baseW = dH * imgAspect;
      baseX = (dW - baseW) / 2;
      baseY = 0;
    }

    // 应用底图平移与缩放 (Pan & Zoom)
    const zoom = Math.max(0.1, Math.min(6.0, this.imageZoom || 1.0));
    const panX = this.imagePanX || 0;
    const panY = this.imagePanY || 0;

    const centerX = baseX + baseW / 2 + panX;
    const centerY = baseY + baseH / 2 + panY;
    const drawW = baseW * zoom;
    const drawH = baseH * zoom;
    const drawX = centerX - drawW / 2;
    const drawY = centerY - drawH / 2;

    const flipX = !!this.imageFilters.flipX;
    const flipY = !!this.imageFilters.flipY;

    if (Number.isFinite(drawW) && Number.isFinite(drawH) && drawW > 0 && drawH > 0) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      if (flipX || flipY) {
        // 以底图视觉中心进行独立 X 轴 (左右) / Y 轴 (上下) 镜像翻转
        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      } else if (Number.isFinite(drawX) && Number.isFinite(drawY)) {
        ctx.drawImage(img, drawX, drawY, drawW, drawH);
      }
    }

    // 必须在退出前显式重置 filter 为 'none'，防止 Chromium Skia 硬件加速显存切片泄漏产生黑块
    ctx.filter = 'none';
    ctx.restore();
  }

  /**
   * 矢量极坐标渲染：支持马吕斯拟合曲线、离散点、误差阴影、同心圆标尺、快轴指示
   */
  drawPolarPlot(ctx, cx, cy, radius) {
    if (radius <= 5) return;

    const pal = this.getPalette();
    const cfg = this.overlayConfig;
    const rotRad = (cfg.rotation * Math.PI) / 180;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-rotRad);

    // 1. 底板样式
    if (cfg.bgStyle === 'glass') {
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.08, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = 1;
      ctx.stroke();
    } else if (cfg.bgStyle === 'white') {
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.08, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.fill();
    } else if (cfg.bgStyle === 'dark') {
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.08, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.fill();
    }

    // 2. 极坐标网格（同心圆与射线）
    if (cfg.showGrid) {
      this.drawPolarGrid(ctx, radius, pal);
    }

    // 设置整体透明度
    ctx.globalAlpha = cfg.opacity;

    const reportable = this.polarData?.qualityAudit
      ? this.polarData.qualityAudit.claimLevel !== 'blocked'
      : (this.polarData?.isReportable !== false);
    const activeFit = reportable ? (this.polarData?.fitResult || this.polarData?.polarFit) : null;

    // 3. 绘制误差阴影带 (Error Band)
    if (reportable && cfg.mode === 'all') {
      this.drawErrorBand(ctx, radius, pal);
    }

    // 4. 绘制马吕斯理论拟合曲线 (Dense Malus Curve)
    if (reportable && (cfg.mode === 'all' || cfg.mode === 'fit_only') && activeFit?.denseFitCurve?.length) {
      this.drawFitCurve(ctx, radius, pal, cfg.lineWidth);
    }

    // 5. 绘制实验实测数据点与均值折线
    if (cfg.mode === 'all' || cfg.mode === 'points_only') {
      this.drawDataPoints(ctx, radius, pal, reportable);
    }

    // 6. 绘制快轴主轴 / 拟合最大值方向指示射线与角标牌 (θmax)
    const fitTheta = activeFit?.params?.thetaMax ?? activeFit?.params?.theta0 ?? activeFit?.params?.theta0Deg;
    if (reportable && cfg.showFastAxis && fitTheta !== undefined && fitTheta !== null) {
      this.drawFastAxisIndicator(ctx, radius, pal);
    }

    // 7. 绘制极坐标角度刻度数字 (0°, 90°, 180°, 270°)
    if (cfg.showLabels) {
      this.drawAngleLabels(ctx, radius, pal);
    }

    // 8. 绘制瞄准十字准星与微区定位靶环 (Reticle)
    if (cfg.showReticle) {
      this.drawTargetReticle(ctx, pal);
    }

    ctx.restore();
  }

  /**
   * 屏幕交互用旋转参考辅助环：显示 0° 水平基准虚线、当前旋转偏移射线与扇形角度指示
   */
  drawRotationGuide(ctx, cx, cy, radius) {
    if (radius <= 10) return;
    const rot = this.normalizeRotation(this.overlayConfig.rotation || 0);
    const rotRad = (rot * Math.PI) / 180;
    const guideR = radius * 1.12;

    ctx.save();
    ctx.translate(cx, cy);

    // 外圈刻度参考环 (每 15° 一小刻度，每 45° 一主刻度)
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, guideR, 0, Math.PI * 2);
    ctx.stroke();

    for (let deg = 0; deg < 360; deg += 15) {
      const a = (deg * Math.PI) / 180;
      const isMajor = deg % 45 === 0;
      const tickLen = isMajor ? 8 : 4;
      ctx.strokeStyle = isMajor ? 'rgba(56, 189, 248, 0.72)' : 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = isMajor ? 1.4 : 1;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (guideR - tickLen), Math.sin(a) * (guideR - tickLen));
      ctx.lineTo(Math.cos(a) * guideR, Math.sin(a) * guideR);
      ctx.stroke();
    }

    // 0° 水平参考基准虚线
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(guideR + 10, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    // 当前旋转偏角扇形弧与射线
    if (rot !== 0) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, guideR * 0.55, 0, -rotRad, rot > 0);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(-rotRad) * (guideR + 10), Math.sin(-rotRad) * (guideR + 10));
      ctx.stroke();
    }

    ctx.restore();
  }

  getRadialRange() {
    const { maxVal, minVal } = this.getDataExtrema();
    if (!this.overlayConfig.dynamicRange) {
      return { rMin: 0, rMax: Math.max(1, maxVal) };
    }
    const span = Math.max(1e-6, maxVal - minVal);
    const margin = span * 0.08;
    const rMin = Math.max(0, minVal - margin);
    const rMax = maxVal + margin;
    return { rMin, rMax };
  }

  toRadius(val, radius) {
    const { rMin, rMax } = this.getRadialRange();
    const span = Math.max(1e-6, rMax - rMin);
    const norm = (val - rMin) / span;
    return Math.max(0.02, Math.min(1.15, norm)) * radius;
  }

  drawTargetReticle(ctx, pal) {
    globalThis.OverlayPolarRenderer?.drawTargetReticle(this, ctx, pal);
  }

  drawPolarGrid(ctx, radius, pal) {
    globalThis.OverlayPolarRenderer?.drawPolarGrid(this, ctx, radius, pal);
  }

  drawAngleLabels(ctx, radius, pal) {
    globalThis.OverlayPolarRenderer?.drawAngleLabels(this, ctx, radius, pal);
  }

  drawFitCurve(ctx, radius, pal, lineWidth) {
    globalThis.OverlayPolarRenderer?.drawFitCurve(this, ctx, radius, pal, lineWidth);
  }

  drawErrorBand(ctx, radius, pal) {
    globalThis.OverlayPolarRenderer?.drawErrorBand(this, ctx, radius, pal);
  }

  drawDataPoints(ctx, radius, pal, reportable = true) {
    globalThis.OverlayPolarRenderer?.drawDataPoints(this, ctx, radius, pal, reportable);
  }

  isReportable() {
    return this.polarData?.qualityAudit
      ? this.polarData.qualityAudit.claimLevel !== 'blocked'
      : (this.polarData?.isReportable !== false);
  }

  setData(parsedState) {
    this.polarData = parsedState;
    try {
      this.render();
    } catch (e) {
      console.warn('PolarOverlayManager render error:', e);
    }
  }

  setTheme(theme) {
    this.overlayConfig.theme = theme;
    if (this.onConfigChange) this.onConfigChange(this.overlayConfig);
    try {
      this.render();
    } catch (e) {}
  }

  drawFastAxisIndicator(ctx, radius, pal) {
    globalThis.OverlayPolarRenderer?.drawFastAxisIndicator(this, ctx, radius, pal);
  }

  drawAcademicBadge(ctx, width, height) {
    globalThis.OverlayPolarRenderer?.drawAcademicBadge(this, ctx, width, height);
  }

  getDataExtrema() {
    let maxVal = -Infinity;
    let minVal = Infinity;
    const reportable = this.isReportable();

    // 1. 从 stepStats 统计步中获取范围 (mean, sd, sampleValues)
    const stepStats = this.polarData?.stats?.stepStats;
    if (reportable && Array.isArray(stepStats) && stepStats.length > 0) {
      stepStats.forEach(s => {
        const samples = (s.sampleValues || s.values || []).filter(Number.isFinite);
        if (Number.isFinite(s.mean)) {
          minVal = Math.min(minVal, s.mean - (s.sd || 0), ...samples);
          maxVal = Math.max(maxVal, s.mean + (s.sd || 0), ...samples);
        }
      });
    }

    // 2. 从参与分析的可见组原始点中获取
    const activeGroups = this.polarData?.activeGroups || this.polarData?.groups || [];
    if (activeGroups.length) {
      activeGroups.forEach(g => {
        (g.points || []).forEach(p => {
          if (Number.isFinite(p.y)) {
            minVal = Math.min(minVal, p.y);
            maxVal = Math.max(maxVal, p.y);
          }
        });
      });
    }

    // 3. 从 denseFitCurve 理论曲线中获取
    const fitCurve = (this.polarData?.fitResult || this.polarData?.polarFit)?.denseFitCurve;
    if (reportable && fitCurve?.length) {
      fitCurve.forEach(([_, val]) => {
        if (Number.isFinite(val)) {
          minVal = Math.min(minVal, val);
          maxVal = Math.max(maxVal, val);
        }
      });
    }

    // 4. 回退处理
    if (!Number.isFinite(maxVal) || maxVal === -Infinity) {
      maxVal = this.polarData?.summary?.maxIntensity ?? 1;
      minVal = this.polarData?.summary?.minIntensity ?? 0;
    }
    return { maxVal: Math.max(1, maxVal), minVal: Number.isFinite(minVal) ? minVal : 0 };
  }

  /**
   * 出版级高分辨率图片导出 (1x, 2x, 4x / 300DPI 4K)
   * 支持无损 PNG / JPEG / WebP
   */
  async exportOverlayImage(options = {}) {
    const {
      format = 'png',
      scale = 3, // 3x 为 300 DPI 4K 出版级高清
      filename = null
    } = options;

    if (!this.canvas) return;

    // 获取目标导出尺寸
    const baseW = this.canvas.width;
    const baseH = this.canvas.height;
    const exportW = Math.round(baseW * scale);
    const exportH = Math.round(baseH * scale);

    const offCanvas = document.createElement('canvas');
    offCanvas.width = exportW;
    offCanvas.height = exportH;
    const offCtx = offCanvas.getContext('2d');

    // 临时切换上下文与导出倍率绘制高分辨率画布
    const origCtx = this.ctx;
    const origCanvas = this.canvas;
    const origExportScale = this._exportScale;
    this.ctx = offCtx;
    this._exportScale = scale;
    this.canvas = { width: baseW, height: baseH, getBoundingClientRect: () => origCanvas.getBoundingClientRect() };

    try {
      this.render();
    } finally {
      this._exportScale = origExportScale;
      this.ctx = origCtx;
      this.canvas = origCanvas;
    }

    const mimeType = format === 'jpeg' || format === 'jpg' ? 'image/jpeg' : (format === 'webp' ? 'image/webp' : 'image/png');
    const quality = format === 'jpeg' ? 0.95 : undefined;
    const dataUrl = offCanvas.toDataURL(mimeType, quality);

    const sampleName = this.polarData?.metadata?.sampleId ? `_${this.polarData.metadata.sampleId}` : '';
    const dateStamp = new Date().toISOString().slice(0, 10);
    const flipTag = (this.imageFilters.flipX && this.imageFilters.flipY) ? '_xyflip' : (this.imageFilters.flipX ? '_xflip' : (this.imageFilters.flipY ? '_yflip' : ''));
    const finalName = filename || `polar_micrograph_overlay${sampleName}${flipTag}_${dateStamp}.${format}`;

    const link = document.createElement('a');
    link.href = dataUrl;
    const simulated = this.polarData?.provenance?.source?.dataKind === 'simulation';
    link.download = simulated ? 'simulation_' + finalName : finalName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

if (typeof window !== 'undefined') {
  window.PolarOverlayManager = PolarOverlayManager;
}
