/**
 * single-overlay-controller.js
 * 单通道偏振显微图像叠加控制器：
 * - 管理图像粘贴/拖入/导入、HUD 面板联动、晶棱旋转精调与快捷键
 */
class SingleOverlayController {
  constructor(app) {
    this.app = app;
  }

  get overlayManager() { return this.app.overlayManager; }
  get chartManager() { return this.app.chartManager; }
  get activeView() { return this.app.activeView; }
  get currentPresetKey() { return this.app.currentPresetKey; }
  get currentRawPoints() { return this.app.currentRawPoints; }
  switchToView(view) { return this.app.switchToView(view); }

  showOverlayLiveHud(msg) {
    if (this.activeView !== 'overlay') return;
    const pill = document.getElementById('overlayLiveHudPill');
    if (!pill) return;
    pill.textContent = msg;
    pill.style.display = 'block';
    pill.style.opacity = '1';
    if (this._overlayLiveHudTimer) clearTimeout(this._overlayLiveHudTimer);
    this._overlayLiveHudTimer = setTimeout(() => {
      pill.style.opacity = '0';
      setTimeout(() => {
        if (pill.style.opacity === '0') pill.style.display = 'none';
      }, 220);
    }, 1150);
  }

  showOverlayToast(msg) {
    if (this.activeView !== 'overlay') {
      const step1Badge = document.getElementById('step1OptStatusBadge');
      if (step1Badge) {
        if (!this._step1BadgeRestoreState) {
          this._step1BadgeRestoreState = {
            text: step1Badge.textContent,
            className: step1Badge.className
          };
        }
        step1Badge.textContent = msg;
        step1Badge.className = 'badge badge-primary';
        if (this._step1BadgeToastTimer) clearTimeout(this._step1BadgeToastTimer);
        this._step1BadgeToastTimer = setTimeout(() => {
          if (this._step1BadgeRestoreState) {
            step1Badge.textContent = this._step1BadgeRestoreState.text;
            step1Badge.className = this._step1BadgeRestoreState.className;
            this._step1BadgeRestoreState = null;
          }
        }, 3200);
      }
      return;
    }

    const toast = document.getElementById('overlayToast');
    const toastText = document.getElementById('overlayToastText');
    if (!toast || !toastText) return;
    toastText.textContent = msg;
    toast.style.display = 'block';
    toast.style.opacity = '1';
    if (this._overlayToastTimer) clearTimeout(this._overlayToastTimer);
    this._overlayToastTimer = setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => { toast.style.display = 'none'; }, 350);
    }, 3200);
  }

  buildPastedImageName(mimeType = 'image/png') {
    const rawExt = (mimeType && mimeType.split('/')[1]) || 'png';
    const ext = rawExt.split('+')[0].replace(/[^a-z0-9]/gi, '') || 'png';
    const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
    return `pasted_optical_${stamp}.${ext}`;
  }

  dataUrlToImageFile(dataUrl) {
    if (!dataUrl || typeof dataUrl !== 'string') return null;
    const match = dataUrl.trim().match(/^data:(image\/[a-z0-9+.-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) return null;
    try {
      const mime = match[1].toLowerCase();
      const binary = atob(match[2].replace(/\s+/g, ''));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new File([bytes], this.buildPastedImageName(mime), { type: mime });
    } catch {
      return null;
    }
  }

  extractDataUrlFromHtmlOrText(htmlText, plainText) {
    if (htmlText) {
      const imgMatch = htmlText.match(/<img[^>]+src=["'](data:image\/[^"']+)["']/i);
      if (imgMatch && imgMatch[1]) {
        const file = this.dataUrlToImageFile(imgMatch[1]);
        if (file) return file;
      }
    }
    if (plainText && /^data:image\//i.test(plainText.trim())) {
      return this.dataUrlToImageFile(plainText.trim());
    }
    return null;
  }

  importOpticalImageFile(file, actionLabel = '导入') {
    if (!file || !this.overlayManager) return false;
    const started = this.overlayManager.loadImageFromFile(file);
    if (!started) return false;
    this._step1BadgeRestoreState = null;
    this.switchToView('overlay');
    const displayName = file.name || '剪贴板光学图';
    this.showOverlayToast(`已${actionLabel}光学照片: ${displayName}，已自动切换至叠加视图`);
    return true;
  }

  extractImageFileFromClipboard(clipboardData) {
    if (!clipboardData) return null;

    let rawFile = null;
    if (clipboardData.items && clipboardData.items.length > 0) {
      for (const item of clipboardData.items) {
        if (item.kind === 'file' && item.type && item.type.startsWith('image/')) {
          rawFile = item.getAsFile();
          if (rawFile) break;
        }
      }
    }

    if (!rawFile && clipboardData.files && clipboardData.files.length > 0) {
      for (const file of clipboardData.files) {
        const isImg = (file.type && file.type.startsWith('image/')) ||
          /\.(png|jpe?g|webp|bmp|gif|svg|tif|tiff)$/i.test(file.name || '');
        if (isImg) {
          rawFile = file;
          break;
        }
      }
    }

    if (rawFile) {
      if (!rawFile.name || rawFile.name === 'image.png') {
        const mime = rawFile.type || 'image/png';
        return new File([rawFile], this.buildPastedImageName(mime), {
          type: mime,
          lastModified: rawFile.lastModified || Date.now()
        });
      }
      return rawFile;
    }

    const htmlText = clipboardData.getData ? clipboardData.getData('text/html') : '';
    const plainText = clipboardData.getData ? clipboardData.getData('text/plain') : '';
    return this.extractDataUrlFromHtmlOrText(htmlText, plainText);
  }

  async pasteImageFromClipboardApi() {
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      this.showOverlayToast('当前环境不支持按钮读取剪贴板，请直接按 Ctrl+V (或 Cmd+V) 粘贴图片');
      return;
    }
    try {
      const clipboardItems = await navigator.clipboard.read();
      for (const item of clipboardItems) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const file = new File([blob], this.buildPastedImageName(imageType), { type: imageType });
          this.importOpticalImageFile(file, '粘贴');
          return;
        }
        const htmlText = item.types.includes('text/html') ? await (await item.getType('text/html')).text() : '';
        const plainText = item.types.includes('text/plain') ? await (await item.getType('text/plain')).text() : '';
        const dataUrlFile = this.extractDataUrlFromHtmlOrText(htmlText, plainText);
        if (dataUrlFile) {
          this.importOpticalImageFile(dataUrlFile, '粘贴');
          return;
        }
      }
      this.showOverlayToast('剪贴板中未检测到图片，请先截图或复制光学照片后再粘贴');
    } catch {
      this.showOverlayToast('无法读取剪贴板权限，请直接按 Ctrl+V (或 Cmd+V) 粘贴图片');
    }
  }

  updateOverlayEmptyPrompt(state = null) {
    const promptEl = document.getElementById('overlayEmptyPrompt');
    if (!promptEl) return;
    const hasImage = state ? state.hasImage : Boolean(this.overlayManager?.image);
    const hasPolarData = state ? state.hasPolarData : Boolean(this.overlayManager?.polarData);
    promptEl.style.display = (!hasImage && !hasPolarData) ? 'flex' : 'none';
  }

  bindOverlayEvents() {
    if (this.overlayManager) {
      this.overlayManager.onImageDropped = (file) => this.importOpticalImageFile(file, '拖入');
      this.overlayManager.onRenderStateChange = (state) => this.updateOverlayEmptyPrompt(state);
    }

    const overlayImgInput = document.getElementById('overlayImageInput');
    if (overlayImgInput) {
      overlayImgInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          this.importOpticalImageFile(e.target.files[0], '导入');
          e.target.value = '';
        }
      });
    }

    document.addEventListener('paste', (e) => {
      const clipboardData = e.clipboardData;
      if (!clipboardData) return;

      const imageFile = this.extractImageFileFromClipboard(clipboardData);
      if (!imageFile) return;

      const activeEl = (document.activeElement && document.activeElement !== document.body)
        ? document.activeElement
        : (e.target instanceof Element ? e.target : null);
      const isTextEditable = Boolean(
        activeEl && (
          activeEl.tagName === 'TEXTAREA' ||
          (activeEl.tagName === 'INPUT' && !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'range', 'color'].includes((activeEl.type || '').toLowerCase())) ||
          activeEl.isContentEditable ||
          activeEl.closest?.('#dataTableContainer')
        )
      );
      const hasPlainText = Boolean(clipboardData.getData('text/plain')?.trim());
      if (isTextEditable && hasPlainText) return;

      e.preventDefault();
      this.importOpticalImageFile(imageFile, '粘贴');
    });

    const btnOverlayPaste = document.getElementById('btnOverlayPasteImg');
    if (btnOverlayPaste) btnOverlayPaste.addEventListener('click', () => this.pasteImageFromClipboardApi());

    const btnStep1Paste = document.getElementById('btnStep1PasteImg');
    if (btnStep1Paste) btnStep1Paste.addEventListener('click', () => this.pasteImageFromClipboardApi());

    const btnEmptyOverlayPaste = document.getElementById('btnEmptyOverlayPaste');
    if (btnEmptyOverlayPaste) btnEmptyOverlayPaste.addEventListener('click', () => this.pasteImageFromClipboardApi());

    const btnEmptyOverlaySample = document.getElementById('btnEmptyOverlaySample');
    if (btnEmptyOverlaySample) {
      btnEmptyOverlaySample.addEventListener('click', () => {
        const presetKey = document.getElementById('presetSelector')?.value || this.currentPresetKey || 'real_pol';
        this.overlayManager?.loadPresetBundle(presetKey, null, true);
        this.showOverlayToast('已载入预设显微光学底图');
      });
    }

    const step1UploadZone = document.getElementById('step1OptUploadZone');
    const step1FileInput = document.getElementById('step1OptFileInput');
    if (step1UploadZone && step1FileInput) {
      step1UploadZone.addEventListener('click', () => step1FileInput.click());
      step1UploadZone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          step1FileInput.click();
        }
      });
      step1UploadZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        step1UploadZone.classList.add('dragover');
      });
      step1UploadZone.addEventListener('dragleave', () => step1UploadZone.classList.remove('dragover'));
      step1UploadZone.addEventListener('drop', (e) => {
        e.preventDefault();
        step1UploadZone.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          this.importOpticalImageFile(e.dataTransfer.files[0], '导入');
        }
      });
      step1FileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          this.importOpticalImageFile(e.target.files[0], '导入');
          e.target.value = '';
        }
      });
    }

    const step1PreviewCard = document.getElementById('step1OptPreviewCard');
    if (step1PreviewCard) {
      step1PreviewCard.addEventListener('dragover', (e) => {
        e.preventDefault();
        step1PreviewCard.classList.add('dragover');
      });
      step1PreviewCard.addEventListener('dragleave', () => step1PreviewCard.classList.remove('dragover'));
      step1PreviewCard.addEventListener('drop', (e) => {
        e.preventDefault();
        step1PreviewCard.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          this.importOpticalImageFile(e.dataTransfer.files[0], '导入');
        }
      });
    }

    const btnStep1View = document.getElementById('btnStep1ViewOverlay');
    if (btnStep1View) btnStep1View.addEventListener('click', () => this.switchToView('overlay'));

    const btnStep1Replace = document.getElementById('btnStep1ReplaceImg');
    if (btnStep1Replace && step1FileInput) btnStep1Replace.addEventListener('click', () => step1FileInput.click());

    const btnStep1Preset = document.getElementById('btnStep1LoadPresetImg');
    if (btnStep1Preset) {
      btnStep1Preset.addEventListener('click', () => {
        const presetKey = document.getElementById('presetSelector')?.value || this.currentPresetKey || 'real_pol';
        this.overlayManager?.loadPresetBundle(presetKey, null, true);
        this.switchToView('overlay');
        this.showOverlayToast(`已联动载入预设样品显微照片套件 [${presetKey}]`);
      });
    }

    const btnStep1Clear = document.getElementById('btnStep1ClearImg');
    if (btnStep1Clear) btnStep1Clear.addEventListener('click', () => this.overlayManager?.clearImage());

    const btnSample = document.getElementById('btnOverlaySampleImg');
    if (btnSample) {
      btnSample.addEventListener('click', () => {
        const presetKey = document.getElementById('presetSelector')?.value || this.currentPresetKey || 'real_pol';
        this.overlayManager?.loadPresetBundle(presetKey, null, true);
        this.showOverlayToast(`已联动预设光学照片 [${presetKey}]`);
      });
    }

    const btnClear = document.getElementById('btnOverlayClearImg');
    if (btnClear) {
      btnClear.addEventListener('click', () => {
        this.overlayManager?.clearImage();
        this.updateOverlayFlipX?.(false);
        this.updateOverlayFlipY?.(false);
      });
    }

    const btnResetPos = document.getElementById('btnOverlayResetPos');
    if (btnResetPos) btnResetPos.addEventListener('click', () => this.overlayManager?.locateOnTargetFlake());

    this.updateOverlayFlipX = (val) => {
      const boolVal = Boolean(val);
      const chkSide = document.getElementById('overlayFlipX');
      const chkHud = document.getElementById('hudChkFlipX');
      const btnFloat = document.getElementById('btnOverlayFlipX');
      if (chkSide) chkSide.checked = boolVal;
      if (chkHud) chkHud.checked = boolVal;
      if (btnFloat) btnFloat.classList.toggle('active', boolVal);
      this.overlayManager?.updateFilters({ flipX: boolVal });
    };

    this.updateOverlayFlipY = (val) => {
      const boolVal = Boolean(val);
      const chkSide = document.getElementById('overlayFlipY');
      const chkHud = document.getElementById('hudChkFlipY');
      const btnFloat = document.getElementById('btnOverlayFlipY');
      if (chkSide) chkSide.checked = boolVal;
      if (chkHud) chkHud.checked = boolVal;
      if (btnFloat) btnFloat.classList.toggle('active', boolVal);
      this.overlayManager?.updateFilters({ flipY: boolVal });
    };

    const btnFlipX = document.getElementById('btnOverlayFlipX');
    if (btnFlipX) {
      btnFlipX.addEventListener('click', () => {
        const next = !this.overlayManager?.imageFilters?.flipX;
        this.updateOverlayFlipX(next);
        this.showOverlayToast(`已${next ? '开启' : '关闭'} X 轴水平镜像 (左右翻转)`);
      });
    }

    const btnFlipY = document.getElementById('btnOverlayFlipY');
    if (btnFlipY) {
      btnFlipY.addEventListener('click', () => {
        const next = !this.overlayManager?.imageFilters?.flipY;
        this.updateOverlayFlipY(next);
        this.showOverlayToast(`已${next ? '开启' : '关闭'} Y 轴垂直镜像 (上下翻转)`);
      });
    }

    const chkSideFlipX = document.getElementById('overlayFlipX');
    if (chkSideFlipX) chkSideFlipX.addEventListener('change', (e) => this.updateOverlayFlipX(e.target.checked));
    const chkSideFlipY = document.getElementById('overlayFlipY');
    if (chkSideFlipY) chkSideFlipY.addEventListener('change', (e) => this.updateOverlayFlipY(e.target.checked));
    const chkHudFlipX = document.getElementById('hudChkFlipX');
    if (chkHudFlipX) chkHudFlipX.addEventListener('change', (e) => this.updateOverlayFlipX(e.target.checked));
    const chkHudFlipY = document.getElementById('hudChkFlipY');
    if (chkHudFlipY) chkHudFlipY.addEventListener('change', (e) => this.updateOverlayFlipY(e.target.checked));

    const btnOverlayExport = document.getElementById('btnOverlayExportPng');
    if (btnOverlayExport) {
      btnOverlayExport.addEventListener('click', () => {
        this.overlayManager?.exportOverlayImage({ format: 'png', scale: 3 });
      });
    }

    const quickRotSlider = document.getElementById('overlayQuickRotSlider');
    const quickRotInput = document.getElementById('overlayQuickRotInput');
    const rotFineBox = document.getElementById('overlayRotFineBox');
    const rotStepSelect = document.getElementById('overlayRotStepSelect');
    const btnRotStepDec = document.getElementById('btnOverlayRotStepDec');
    const btnRotStepInc = document.getElementById('btnOverlayRotStepInc');
    const btnRotMore = document.getElementById('btnOverlayRotMore');
    const rotPopover = document.getElementById('overlayRotPopover');
    const btnCloseRotPopover = document.getElementById('btnCloseRotPopover');
    const btnRotAlignFast = document.getElementById('btnOverlayRotAlignFast');
    const btnRotOrtho = document.getElementById('btnOverlayRotOrtho');
    const btnRotUndo = document.getElementById('btnOverlayRotUndo');
    const chkRotSnap = document.getElementById('chkOverlayRotSnap');

    const getRotStep = () => (this.overlayManager?.rotationStep || 1);

    const setRotStep = (rawStep, { silent = false } = {}) => {
      const step = parseFloat(rawStep);
      if (!Number.isFinite(step) || step <= 0) return;
      this.overlayManager?.setRotationStep(step);
      if (rotStepSelect && parseFloat(rotStepSelect.value) !== step) rotStepSelect.value = String(step);
      if (quickRotSlider) quickRotSlider.step = String(step <= 1 ? step : (step === 5 ? 1 : 5));
      document.querySelectorAll('#rotStepPillRow [data-rot-step]').forEach((btn) => {
        const isMatch = parseFloat(btn.dataset.rotStep) === step;
        btn.classList.toggle('active', isMatch);
        btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
      });
      const stepLabel = Number.isInteger(step) ? `${step}°` : `${step.toFixed(1)}°`;
      if (btnRotStepDec) btnRotStepDec.title = `逆时针微调 ${stepLabel} (支持长按连续调整，快捷键 [ )`;
      if (btnRotStepInc) btnRotStepInc.title = `顺时针微调 ${stepLabel} (支持长按连续调整，快捷键 ] )`;
      if (!silent) this.showOverlayLiveHud(`微调步长已切换为 ${stepLabel}`);
    };
    this.setOverlayRotationStep = setRotStep;

    const bindHoldStepper = (btn, getDelta) => {
      if (!btn) return;
      let startTimer = null;
      let repeatTimer = null;
      let startedAt = 0;
      let handledPointer = false;

      const clearHold = () => {
        if (startTimer) { clearTimeout(startTimer); startTimer = null; }
        if (repeatTimer) { clearTimeout(repeatTimer); repeatTimer = null; }
      };

      const scheduleNext = () => {
        const elapsed = Date.now() - startedAt;
        const interval = elapsed > 1200 ? 35 : 70;
        repeatTimer = setTimeout(() => {
          this.overlayManager?.stepRotation(getDelta(), { recordHistory: false });
          scheduleNext();
        }, interval);
      };

      btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        handledPointer = true;
        startedAt = Date.now();
        this.overlayManager?.stepRotation(getDelta());
        clearHold();
        startTimer = setTimeout(() => scheduleNext(), 320);
      });

      ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((evt) => btn.addEventListener(evt, clearHold));

      btn.addEventListener('click', () => {
        if (handledPointer) {
          handledPointer = false;
          return;
        }
        this.overlayManager?.stepRotation(getDelta());
      });
    };

    const handleRotationChange = (rawVal, opts = {}) => {
      const val = parseFloat(rawVal);
      if (!Number.isFinite(val)) return;
      this.overlayManager?.setRotation(val, opts);
    };

    if (quickRotSlider) {
      let sliderStartRot = null;
      quickRotSlider.addEventListener('pointerdown', () => {
        sliderStartRot = this.overlayManager?.overlayConfig?.rotation ?? 0;
      });
      quickRotSlider.addEventListener('input', (e) => handleRotationChange(e.target.value, { allowSnap: true, recordHistory: false }));
      quickRotSlider.addEventListener('change', (e) => {
        if (sliderStartRot !== null && this.overlayManager) {
          if (this.overlayManager.normalizeRotation(sliderStartRot) !== this.overlayManager.normalizeRotation(this.overlayManager.overlayConfig.rotation)) {
            this.overlayManager.recordRotationHistory(sliderStartRot);
          }
          sliderStartRot = null;
        }
        handleRotationChange(e.target.value, { allowSnap: true, recordHistory: false });
      });
      quickRotSlider.addEventListener('dblclick', () => this.overlayManager?.setRotation(0, { feedbackPrefix: '已归零' }));
    }

    if (quickRotInput) {
      let inputFocusPrev = 0;
      quickRotInput.addEventListener('focus', () => {
        inputFocusPrev = this.overlayManager?.overlayConfig?.rotation ?? 0;
        quickRotInput.select();
      });
      quickRotInput.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        if (Number.isFinite(val)) this.overlayManager?.setRotation(val, { recordHistory: false });
      });
      quickRotInput.addEventListener('change', (e) => {
        const val = parseFloat(e.target.value);
        if (Number.isFinite(val)) handleRotationChange(val, { recordHistory: true });
        else this.syncOverlayControls(this.overlayManager?.overlayConfig);
      });
      quickRotInput.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const dir = e.key === 'ArrowUp' ? 1 : -1;
          const base = e.altKey ? 0.1 : getRotStep();
          const delta = e.shiftKey ? base * 5 : base;
          this.overlayManager?.stepRotation(dir * delta);
          quickRotInput.value = this.overlayManager?.overlayConfig?.rotation ?? 0;
        } else if (e.key === 'Enter') {
          e.preventDefault();
          handleRotationChange(e.target.value, { recordHistory: true });
          quickRotInput.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          this.overlayManager?.setRotation(inputFocusPrev, { recordHistory: false, feedbackPrefix: '已还原' });
          quickRotInput.blur();
        }
      });
    }

    if (rotFineBox) {
      rotFineBox.addEventListener('wheel', (e) => {
        e.preventDefault();
        const dir = e.deltaY < 0 ? 1 : -1;
        const base = e.altKey ? 0.1 : getRotStep();
        const delta = e.shiftKey ? base * 5 : base;
        this.overlayManager?.stepRotation(dir * delta);
      }, { passive: false });
    }

    if (rotStepSelect) {
      rotStepSelect.addEventListener('change', (e) => setRotStep(e.target.value));
      setRotStep(rotStepSelect.value || 1, { silent: true });
    }

    bindHoldStepper(btnRotStepDec, () => -getRotStep());
    bindHoldStepper(btnRotStepInc, () => getRotStep());
    bindHoldStepper(document.getElementById('btnOverlayRotM5'), () => -5);
    bindHoldStepper(document.getElementById('btnOverlayRotM1'), () => -1);

    const btnRotReset = document.getElementById('btnOverlayRotReset');
    if (btnRotReset) btnRotReset.addEventListener('click', () => this.overlayManager?.setRotation(0, { feedbackPrefix: '已归零' }));

    bindHoldStepper(document.getElementById('btnOverlayRotP1'), () => 1);
    bindHoldStepper(document.getElementById('btnOverlayRotP5'), () => 5);

    const setRotPopoverOpen = (open, { restoreFocus = false } = {}) => {
      if (!rotPopover || !btnRotMore) return;
      rotPopover.style.display = open ? 'block' : 'none';
      rotPopover.setAttribute('aria-hidden', open ? 'false' : 'true');
      btnRotMore.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) {
        if (btnRotUndo) btnRotUndo.disabled = !(this.overlayManager?.rotationHistory?.length);
        if (btnRotAlignFast) btnRotAlignFast.disabled = this.overlayManager?.getFitThetaMax() === null;
      } else if (restoreFocus) {
        btnRotMore.focus({ preventScroll: true });
      }
    };
    this.setOverlayRotPopoverOpen = setRotPopoverOpen;

    if (btnRotMore && rotPopover) {
      btnRotMore.addEventListener('click', (e) => {
        e.stopPropagation();
        setRotPopoverOpen(btnRotMore.getAttribute('aria-expanded') !== 'true');
      });
      document.addEventListener('click', (e) => {
        if (btnRotMore.getAttribute('aria-expanded') !== 'true') return;
        if (!rotPopover.contains(e.target) && !btnRotMore.contains(e.target)) setRotPopoverOpen(false);
      });
    }
    if (btnCloseRotPopover) btnCloseRotPopover.addEventListener('click', () => setRotPopoverOpen(false, { restoreFocus: true }));

    document.querySelectorAll('#rotStepPillRow [data-rot-step]').forEach((btn) => {
      btn.addEventListener('click', () => setRotStep(btn.dataset.rotStep));
    });

    document.querySelectorAll('#overlayRotPopover [data-rot-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const presetDeg = parseFloat(btn.dataset.rotPreset);
        if (Number.isFinite(presetDeg)) this.overlayManager?.setRotation(presetDeg, { feedbackPrefix: '已跳转至' });
      });
    });

    if (btnRotAlignFast) {
      btnRotAlignFast.addEventListener('click', () => {
        const aligned = this.overlayManager?.alignToFastAxis();
        if (aligned === null) this.showOverlayToast('当前尚无可用拟合主轴 θmax 数据');
      });
    }

    if (btnRotOrtho) btnRotOrtho.addEventListener('click', () => this.overlayManager?.stepRotation(90));
    if (btnRotUndo) {
      btnRotUndo.addEventListener('click', () => {
        if (!this.overlayManager?.undoRotation()) this.showOverlayToast('暂无可撤销的角度记录');
      });
    }
    if (chkRotSnap) {
      chkRotSnap.addEventListener('change', (e) => {
        this.overlayManager?.setRotationSnap(e.target.checked);
        this.showOverlayLiveHud(e.target.checked ? '已开启 15° 角度刻度吸附' : '已关闭角度吸附 (自由精调)');
      });
    }

    const btnToggleHud = document.getElementById('btnToggleOverlayHud');
    const hudPanel = document.getElementById('overlayQuickHud');
    const btnCloseHud = document.getElementById('btnCloseOverlayHud');

    if (btnToggleHud && hudPanel) {
      const setHudOpen = (open, { restoreFocus = false } = {}) => {
        hudPanel.style.display = open ? 'flex' : 'none';
        hudPanel.setAttribute('aria-hidden', open ? 'false' : 'true');
        btnToggleHud.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) hudPanel.focus({ preventScroll: true });
        else if (restoreFocus) btnToggleHud.focus({ preventScroll: true });
      };
      this.setOverlayHudOpen = setHudOpen;
      btnToggleHud.addEventListener('click', () => setHudOpen(btnToggleHud.getAttribute('aria-expanded') !== 'true'));
    }
    if (btnCloseHud && hudPanel) btnCloseHud.addEventListener('click', () => this.setOverlayHudOpen?.(false, { restoreFocus: true }));

    const btnFullscreen = document.getElementById('btnOverlayFullscreen');
    const overlayCard = document.getElementById('overlayChartCard');
    if (btnFullscreen && overlayCard) {
      btnFullscreen.addEventListener('click', () => {
        overlayCard.classList.toggle('is-fullscreen');
        const isFull = overlayCard.classList.contains('is-fullscreen');
        btnFullscreen.setAttribute('aria-pressed', isFull ? 'true' : 'false');
        btnFullscreen.innerHTML = isFull
          ? '<svg class="ui-icon"><use href="#i-fullscreen"/></svg>退出全屏'
          : '<svg class="ui-icon"><use href="#i-fullscreen"/></svg>全屏';
        setTimeout(() => this.overlayManager?.resize(), 60);
      });
    }

    const btnDismissHint = document.getElementById('btnDismissOverlayHint');
    const hintBar = document.getElementById('overlayDragHint');
    if (btnDismissHint && hintBar) btnDismissHint.addEventListener('click', () => { hintBar.style.display = 'none'; });

    document.querySelectorAll('.hud-theme-pill[data-theme]').forEach(pill => {
      pill.addEventListener('click', () => {
        document.querySelectorAll('.hud-theme-pill[data-theme]').forEach(p => {
          p.classList.remove('active');
          p.setAttribute('aria-pressed', 'false');
        });
        pill.classList.add('active');
        pill.setAttribute('aria-pressed', 'true');
        const t = pill.dataset.theme;
        this.overlayManager?.setTheme(t);
        this.chartManager?.setJournalTheme(t);
        const journalSel = document.getElementById('journalTheme');
        if (journalSel && [...journalSel.options].some(o => o.value === t)) journalSel.value = t;
      });
    });

    const hudOpacity = document.getElementById('hudOpacitySlider');
    if (hudOpacity) {
      hudOpacity.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        const hudVal = document.getElementById('hudOpacityVal');
        if (hudVal) hudVal.textContent = `${val}%`;
        const sideOp = document.getElementById('overlayOpacity');
        const sideVal = document.getElementById('overlayOpacityVal');
        if (sideOp) sideOp.value = val;
        if (sideVal) sideVal.textContent = `${val}%`;
        this.overlayManager?.updateConfig({ opacity: val / 100 });
      });
    }

    const hudScale = document.getElementById('hudScaleSlider');
    if (hudScale) {
      hudScale.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        const hudVal = document.getElementById('hudScaleVal');
        if (hudVal) hudVal.textContent = `${val}%`;
        const sideScale = document.getElementById('overlayScale');
        const sideVal = document.getElementById('overlayScaleVal');
        if (sideScale) sideScale.value = val;
        if (sideVal) sideVal.textContent = `${val}%`;
        this.overlayManager?.updateConfig({ scale: val / 100 });
      });
    }

    const linkHudCheck = (hudId, sideId, configKey) => {
      const hudEl = document.getElementById(hudId);
      const sideEl = document.getElementById(sideId);
      if (hudEl) {
        hudEl.addEventListener('change', (e) => {
          if (sideEl) sideEl.checked = e.target.checked;
          this.overlayManager?.updateConfig({ [configKey]: e.target.checked });
        });
      }
    };
    linkHudCheck('hudChkGrid', 'overlayShowGrid', 'showGrid');
    linkHudCheck('hudChkFastAxis', 'overlayShowFastAxis', 'showFastAxis');
    linkHudCheck('hudChkLabels', 'overlayShowLabels', 'showLabels');
    linkHudCheck('hudChkReticle', 'overlayShowReticle', 'showReticle');
    linkHudCheck('hudChkBadge', 'overlayShowBadge', 'showBadge');
    linkHudCheck('hudChkDynamic', 'overlayDynamicRange', 'dynamicRange');

    document.querySelectorAll('.hud-dock-btn[data-corner]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.hud-dock-btn[data-corner]').forEach(b => {
          b.classList.remove('active');
          b.setAttribute('aria-pressed', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-pressed', 'true');
        this.overlayManager?.setBadgeCorner(btn.dataset.corner);
      });
    });

    const applyFilterMode = (mode, btn) => {
      document.querySelectorAll('#btnHudFilterNormal, #btnHudFilterContrast, #btnHudFilterGray, #btnHudFilterInvert')
        .forEach(b => {
          b.classList.remove('active');
          b.setAttribute('aria-pressed', 'false');
        });
      if (btn) {
        btn.classList.add('active');
        btn.setAttribute('aria-pressed', 'true');
      }
      const curFlipX = Boolean(this.overlayManager?.imageFilters?.flipX);
      const curFlipY = Boolean(this.overlayManager?.imageFilters?.flipY);
      let filters = { brightness: 100, contrast: 100, grayscale: false, invert: false, flipX: curFlipX, flipY: curFlipY };
      if (mode === 'contrast') filters = { brightness: 105, contrast: 155, grayscale: false, invert: false, flipX: curFlipX, flipY: curFlipY };
      else if (mode === 'gray') filters = { brightness: 100, contrast: 105, grayscale: true, invert: false, flipX: curFlipX, flipY: curFlipY };
      else if (mode === 'invert') filters = { brightness: 100, contrast: 100, grayscale: false, invert: true, flipX: curFlipX, flipY: curFlipY };

      const bEl = document.getElementById('overlayBrightness');
      const bVal = document.getElementById('overlayBrightnessVal');
      if (bEl) bEl.value = filters.brightness;
      if (bVal) bVal.textContent = `${filters.brightness}%`;

      const cEl = document.getElementById('overlayContrast');
      const cVal = document.getElementById('overlayContrastVal');
      if (cEl) cEl.value = filters.contrast;
      if (cVal) cVal.textContent = `${filters.contrast}%`;

      const gEl = document.getElementById('overlayGrayscale');
      if (gEl) gEl.checked = filters.grayscale;

      const iEl = document.getElementById('overlayInvert');
      if (iEl) iEl.checked = filters.invert;

      this.overlayManager?.updateFilters(filters);
    };

    const btnFNorm = document.getElementById('btnHudFilterNormal');
    if (btnFNorm) btnFNorm.addEventListener('click', () => applyFilterMode('normal', btnFNorm));
    const btnFCont = document.getElementById('btnHudFilterContrast');
    if (btnFCont) btnFCont.addEventListener('click', () => applyFilterMode('contrast', btnFCont));
    const btnFGray = document.getElementById('btnHudFilterGray');
    if (btnFGray) btnFGray.addEventListener('click', () => applyFilterMode('gray', btnFGray));
    const btnFInv = document.getElementById('btnHudFilterInvert');
    if (btnFInv) btnFInv.addEventListener('click', () => applyFilterMode('invert', btnFInv));

    window.addEventListener('keydown', (e) => {
      if (this.activeView !== 'overlay') return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) {
        if (this.overlayManager?.rotationHistory?.length) {
          e.preventDefault();
          this.overlayManager.undoRotation();
        }
        return;
      }
      if (e.ctrlKey || e.metaKey) return;
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        btnFullscreen?.click();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        btnResetPos?.click();
      } else if (e.key === 'x' || e.key === 'X') {
        e.preventDefault();
        document.getElementById('btnOverlayFlipX')?.click();
      } else if (e.key === 'y' || e.key === 'Y') {
        e.preventDefault();
        document.getElementById('btnOverlayFlipY')?.click();
      } else if (e.key === '[' || e.key === '{' || e.key === ']' || e.key === '}') {
        if (document.activeElement === this.overlayManager?.canvas) return;
        e.preventDefault();
        const dir = (e.key === ']' || e.key === '}') ? 1 : -1;
        const base = e.altKey ? 0.1 : (this.overlayManager?.rotationStep || 1);
        const delta = e.shiftKey ? base * 5 : base;
        this.overlayManager?.stepRotation(dir * delta);
      } else if (e.key === '0') {
        if (document.activeElement === this.overlayManager?.canvas) return;
        e.preventDefault();
        this.overlayManager?.setRotation(0, { feedbackPrefix: '已归零' });
      } else if (e.key === 'Escape') {
        if (btnRotMore?.getAttribute('aria-expanded') === 'true') {
          this.setOverlayRotPopoverOpen?.(false, { restoreFocus: true });
        } else if (btnToggleHud?.getAttribute('aria-expanded') === 'true') {
          this.setOverlayHudOpen?.(false, { restoreFocus: true });
        } else if (overlayCard?.classList.contains('is-fullscreen')) {
          btnFullscreen?.click();
        }
      }
    });

    const bright = document.getElementById('overlayBrightness');
    if (bright) {
      bright.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        const label = document.getElementById('overlayBrightnessVal');
        if (label) label.textContent = `${val}%`;
        this.overlayManager?.updateFilters({ brightness: val });
      });
    }

    const contrast = document.getElementById('overlayContrast');
    if (contrast) {
      contrast.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        const label = document.getElementById('overlayContrastVal');
        if (label) label.textContent = `${val}%`;
        this.overlayManager?.updateFilters({ contrast: val });
      });
    }

    const gray = document.getElementById('overlayGrayscale');
    if (gray) gray.addEventListener('change', (e) => this.overlayManager?.updateFilters({ grayscale: e.target.checked }));

    const invert = document.getElementById('overlayInvert');
    if (invert) invert.addEventListener('change', (e) => this.overlayManager?.updateFilters({ invert: e.target.checked }));

    const scale = document.getElementById('overlayScale');
    if (scale) {
      scale.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        const label = document.getElementById('overlayScaleVal');
        if (label) label.textContent = `${val}%`;
        const hudScaleEl = document.getElementById('hudScaleSlider');
        const hudVal = document.getElementById('hudScaleVal');
        if (hudScaleEl) hudScaleEl.value = val;
        if (hudVal) hudVal.textContent = `${val}%`;
        this.overlayManager?.updateConfig({ scale: val / 100 });
      });
    }

    const rot = document.getElementById('overlayRotation');
    if (rot) {
      rot.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        if (Number.isFinite(val)) this.overlayManager?.setRotation(val, { recordHistory: false });
      });
    }

    const op = document.getElementById('overlayOpacity');
    if (op) {
      op.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        const label = document.getElementById('overlayOpacityVal');
        if (label) label.textContent = `${val}%`;
        const hudOp = document.getElementById('hudOpacitySlider');
        const hudVal = document.getElementById('hudOpacityVal');
        if (hudOp) hudOp.value = val;
        if (hudVal) hudVal.textContent = `${val}%`;
        this.overlayManager?.updateConfig({ opacity: val / 100 });
      });
    }

    const rMode = document.getElementById('overlayRenderMode');
    if (rMode) rMode.addEventListener('change', (e) => this.overlayManager?.updateConfig({ mode: e.target.value }));

    const bgStyle = document.getElementById('overlayBgStyle');
    if (bgStyle) bgStyle.addEventListener('change', (e) => this.overlayManager?.updateConfig({ bgStyle: e.target.value }));

    const linkSideCheck = (sideId, hudId, key) => {
      const el = document.getElementById(sideId);
      if (el) {
        el.addEventListener('change', (e) => {
          const hudEl = document.getElementById(hudId);
          if (hudEl) hudEl.checked = e.target.checked;
          this.overlayManager?.updateConfig({ [key]: e.target.checked });
        });
      }
    };
    linkSideCheck('overlayShowGrid', 'hudChkGrid', 'showGrid');
    linkSideCheck('overlayShowFastAxis', 'hudChkFastAxis', 'showFastAxis');
    linkSideCheck('overlayShowLabels', 'hudChkLabels', 'showLabels');
    linkSideCheck('overlayShowBadge', 'hudChkBadge', 'showBadge');
    linkSideCheck('overlayShowReticle', 'hudChkReticle', 'showReticle');
    linkSideCheck('overlayDynamicRange', 'hudChkDynamic', 'dynamicRange');
  }

  syncOverlayControls(cfg) {
    if (!cfg) return;
    const scaleEl = document.getElementById('overlayScale');
    const scaleVal = document.getElementById('overlayScaleVal');
    const hudScale = document.getElementById('hudScaleSlider');
    const hudScaleVal = document.getElementById('hudScaleVal');
    if (cfg.scale !== undefined) {
      const pct = Math.round(cfg.scale * 100);
      if (scaleEl) scaleEl.value = pct;
      if (scaleVal) scaleVal.textContent = `${pct}%`;
      if (hudScale) hudScale.value = pct;
      if (hudScaleVal) hudScaleVal.textContent = `${pct}%`;
    }
    const rotEl = document.getElementById('overlayRotation');
    const rotVal = document.getElementById('overlayRotationVal');
    const quickRotLabel = document.getElementById('overlayQuickRotLabel');
    const quickRotSlider = document.getElementById('overlayQuickRotSlider');
    const quickRotInput = document.getElementById('overlayQuickRotInput');
    const btnRotUndo = document.getElementById('btnOverlayRotUndo');
    if (cfg.rotation !== undefined) {
      const rot = this.overlayManager?.normalizeRotation
        ? this.overlayManager.normalizeRotation(cfg.rotation)
        : Math.round(cfg.rotation * 10) / 10;
      const rotText = this.overlayManager?.formatRotation
        ? this.overlayManager.formatRotation(rot)
        : `${rot}°`;
      if (rotEl && parseFloat(rotEl.value) !== rot) rotEl.value = rot;
      if (rotVal) rotVal.textContent = rotText;
      if (quickRotLabel) quickRotLabel.textContent = rotText;
      if (quickRotSlider && parseFloat(quickRotSlider.value) !== rot) quickRotSlider.value = rot;
      if (quickRotInput && document.activeElement !== quickRotInput && parseFloat(quickRotInput.value) !== rot) {
        quickRotInput.value = rot;
      }
      if (btnRotUndo) btnRotUndo.disabled = !(this.overlayManager?.rotationHistory?.length);
      document.querySelectorAll('#overlayRotPopover [data-rot-preset]').forEach((btn) => {
        btn.classList.toggle('active', parseFloat(btn.dataset.rotPreset) === rot);
      });
    }
    const opEl = document.getElementById('overlayOpacity');
    const opVal = document.getElementById('overlayOpacityVal');
    const hudOp = document.getElementById('hudOpacitySlider');
    const hudOpVal = document.getElementById('hudOpacityVal');
    if (cfg.opacity !== undefined) {
      const opPct = Math.round(cfg.opacity * 100);
      if (opEl) opEl.value = opPct;
      if (opVal) opVal.textContent = `${opPct}%`;
      if (hudOp) hudOp.value = opPct;
      if (hudOpVal) hudOpVal.textContent = `${opPct}%`;
    }
    const syncChk = (sideId, hudId, val) => {
      if (val === undefined) return;
      const sEl = document.getElementById(sideId);
      const hEl = document.getElementById(hudId);
      if (sEl) sEl.checked = Boolean(val);
      if (hEl) hEl.checked = Boolean(val);
    };
    syncChk('overlayDynamicRange', 'hudChkDynamic', cfg.dynamicRange);
    syncChk('overlayShowReticle', 'hudChkReticle', cfg.showReticle);
    syncChk('overlayShowGrid', 'hudChkGrid', cfg.showGrid);
    syncChk('overlayShowFastAxis', 'hudChkFastAxis', cfg.showFastAxis);
    syncChk('overlayShowLabels', 'hudChkLabels', cfg.showLabels);
    syncChk('overlayShowBadge', 'hudChkBadge', cfg.showBadge);
    if (cfg.theme) {
      document.querySelectorAll('.hud-theme-pill[data-theme]').forEach(p => {
        const isActive = p.dataset.theme === cfg.theme;
        p.classList.toggle('active', isActive);
        p.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
    }
    if (cfg.badgeCorner) {
      document.querySelectorAll('.hud-dock-btn[data-corner]').forEach(b => {
        const isActive = b.dataset.corner === cfg.badgeCorner;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
    }
  }

  updateOverlayImageStatus(name, w, h, dataUrl) {
    const status = document.getElementById('overlayImageStatus');
    if (status) {
      status.textContent = name ? `${name} (${w}×${h})` : '极坐标图优先呈现 · 待导入底图';
    }

    const step1Badge = document.getElementById('step1OptStatusBadge');
    if (step1Badge) {
      if (this.overlayManager?.isSampleImage) {
        step1Badge.textContent = `已联动预设图: ${this.overlayManager.currentPresetSampleName || name}`;
        step1Badge.className = 'badge badge-success';
      } else if (this.overlayManager?.image) {
        step1Badge.textContent = `已载入实拍图: ${name}`;
        step1Badge.className = 'badge badge-success';
      } else {
        step1Badge.textContent = '待导入光学底图 · 极坐标已就绪';
        step1Badge.className = 'badge badge-secondary';
      }
    }

    const uploadZone = document.getElementById('step1OptUploadZone');
    const previewCard = document.getElementById('step1OptPreviewCard');
    const thumbImg = document.getElementById('step1OptThumbnail');
    const fileNameEl = document.getElementById('step1OptFileName');
    const resEl = document.getElementById('step1OptResolution');

    if (this.overlayManager?.image && (name || dataUrl)) {
      if (uploadZone) uploadZone.style.display = 'none';
      if (previewCard) previewCard.style.display = 'flex';
      if (thumbImg) {
        if (dataUrl) thumbImg.src = dataUrl;
        else if (this.overlayManager.image.src) thumbImg.src = this.overlayManager.image.src;
      }
      if (fileNameEl) fileNameEl.textContent = name || '样品显微照片';
      if (resEl) resEl.textContent = `${w || 1200} × ${h || 900} px`;
    } else {
      if (uploadZone) uploadZone.style.display = 'block';
      if (previewCard) previewCard.style.display = 'none';
      if (thumbImg) thumbImg.src = '';
      this.updateOverlayFlipX?.(false);
      this.updateOverlayFlipY?.(false);
    }
  }
}

if (typeof window !== 'undefined') {
  window.SingleOverlayController = SingleOverlayController;
}
