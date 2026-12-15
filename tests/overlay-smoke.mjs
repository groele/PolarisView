import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { access, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';

const candidates = process.platform === 'win32'
  ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe')
    ]
  : process.platform === 'darwin'
    ? [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        '/Applications/Chromium.app/Contents/MacOS/Chromium'
      ]
    : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];

let candidate = '';
for (const c of [process.env.POLARISVIEW_BROWSER_PATH, ...candidates].filter(Boolean)) {
  try { await access(c); candidate = c; break; } catch {}
}
if (!candidate) throw new Error('Chrome/Chromium executable not found.');
const sample = await readFile('Pol.txt', 'utf8');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain' };

const runner = `<!doctype html><meta charset="utf-8"><title>RUNNING</title><style>iframe{width:390px;height:844px;border:0}</style><iframe id="app" src="/index.html?mode=single"></iframe><pre id="result">RUNNING</pre><script>
const frame=document.getElementById('app');
frame.addEventListener('load',async()=>{
  const w=frame.contentWindow,d=frame.contentDocument;
  await new Promise(r=>setTimeout(r,300));
  const input=d.getElementById('rawDataInput'); input.value=${JSON.stringify(sample)}; input.dispatchEvent(new Event('input',{bubbles:true}));
  await new Promise(r=>setTimeout(r,800));

  // 1. 验证预设 real_pol 联动
  w.app.loadPreset('real_pol');
  await new Promise(r=>setTimeout(r,300));
  const presetRot = w.app.overlayManager.overlayConfig.rotation;
  const isDynamicRange = w.app.overlayManager.overlayConfig.dynamicRange;
  const sampleName = w.app.overlayManager.currentPresetSampleName;

  // 2. 切换到样品叠加视图
  const overlayBtn=d.querySelector('[data-view="overlay"]');
  overlayBtn.click();
  await new Promise(r=>setTimeout(r,300));

  // 3. 验证覆盖管理器状态：默认无底图，优先展示极坐标图
  const activeView = w.app.activeView;
  const overlayVisible = getComputedStyle(d.getElementById('overlayChartCard')).display === 'flex';
  const hasSampleImageByDefault = Boolean(w.app.overlayManager.image);
  const hasPolarDataPrioritized = Boolean(w.app.overlayManager.polarData);

  // 3.1 验证点击“预设联动图”按钮后按需载入光学底图
  d.getElementById('btnOverlaySampleImg').click();
  await new Promise(r=>setTimeout(r,300));
  const hasSampleImageAfterDemand = Boolean(w.app.overlayManager.image);

  // 4. 验证普通单击不会误移动极坐标轴，而 Shift+单击可吸附定位 (Click-to-Locate)
  const canvas = d.getElementById('overlayCanvas');
  const rect = canvas.getBoundingClientRect();
  const clickX = rect.left + (rect.width || 800) * 0.3;
  const clickY = rect.top + (rect.height || 600) * 0.4;
  canvas.dispatchEvent(new w.MouseEvent('mousedown', { clientX: clickX, clientY: clickY, bubbles: true }));
  canvas.dispatchEvent(new w.MouseEvent('mouseup', { clientX: clickX, clientY: clickY, bubbles: true }));
  const plainClickOffsetX = w.app.overlayManager.overlayConfig.offsetX;
  const plainClickOffsetY = w.app.overlayManager.overlayConfig.offsetY;

  canvas.dispatchEvent(new w.MouseEvent('mousedown', { clientX: clickX, clientY: clickY, shiftKey: true, bubbles: true }));
  canvas.dispatchEvent(new w.MouseEvent('mouseup', { clientX: clickX, clientY: clickY, shiftKey: true, bubbles: true }));
  const clickedOffsetX = w.app.overlayManager.overlayConfig.offsetX;
  const clickedOffsetY = w.app.overlayManager.overlayConfig.offsetY;

  // 5. 验证侧边栏微调滑块与状态联动
  const rotSlider = d.getElementById('overlayRotation');
  rotSlider.value = 45;
  rotSlider.dispatchEvent(new Event('input', { bubbles: true }));
  const currentRotation = w.app.overlayManager.overlayConfig.rotation;

  // 6. 验证预设切换联动 ideal_hwp
  w.app.loadPreset('ideal_hwp');
  await new Promise(r=>setTimeout(r,300));
  const idealRot = w.app.overlayManager.overlayConfig.rotation;
  const idealSample = w.app.overlayManager.currentPresetSampleName;

  // 7. 验证导出拦截
  let exportTriggered = false;
  let exportOptions = null;
  w.app.overlayManager.exportOverlayImage = async (opts) => {
    exportTriggered = true;
    exportOptions = opts;
  };
  d.getElementById('btnOverlayExportPng').click();

  // 8. 验证用户自行导入图片时：自动切换到叠加视图 + 步骤 1 显示缩略图预览卡片
  w.app.switchToView('polar');
  await new Promise(r=>setTimeout(r,150));
  const viewBeforeUpload = w.app.activeView;

  // 创建测试图像并模拟步骤 1 文件上传
  const testCanvas = d.createElement('canvas');
  testCanvas.width = 120; testCanvas.height = 80;
  const tctx = testCanvas.getContext('2d');
  tctx.fillStyle = '#10b981'; tctx.fillRect(0,0,120,80);
  const blob = await new Promise(res => testCanvas.toBlob(res, 'image/png'));
  const userFile = new w.File([blob], 'lab_micrograph_flake.png', { type: 'image/png' });
  const dt = new w.DataTransfer();
  dt.items.add(userFile);
  const step1Input = d.getElementById('step1OptFileInput');
  step1Input.files = dt.files;
  step1Input.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise(r=>setTimeout(r,400));

  const viewAfterUpload = w.app.activeView;
  const overlayVisibleAfterUpload = getComputedStyle(d.getElementById('overlayChartCard')).display === 'flex';
  const step1PreviewVisible = getComputedStyle(d.getElementById('step1OptPreviewCard')).display !== 'none';
  const step1UploadZoneHidden = getComputedStyle(d.getElementById('step1OptUploadZone')).display === 'none';
  const step1FileName = d.getElementById('step1OptFileName').textContent;
  const step1Resolution = d.getElementById('step1OptResolution').textContent;
  const step1ThumbHasSrc = Boolean(d.getElementById('step1OptThumbnail').src);
  const uploadedImageName = w.app.overlayManager.imageName;

  // 9. 验证清除底图后状态完全复原
  d.getElementById('btnStep1ClearImg').click();
  await new Promise(r=>setTimeout(r,150));
  const step1PreviewAfterClear = getComputedStyle(d.getElementById('step1OptPreviewCard')).display === 'none';
  const step1UploadZoneAfterClear = getComputedStyle(d.getElementById('step1OptUploadZone')).display !== 'none';
  const hasImageAfterClear = Boolean(w.app.overlayManager.image);

  // 10. 验证快捷旋转步进器、HUD 面板、翡翠绿配色切换与全屏模式
  const rotBeforeP5 = w.app.overlayManager.overlayConfig.rotation;
  d.getElementById('btnOverlayRotP5').click();
  const rotAfterP5 = w.app.overlayManager.overlayConfig.rotation;

  d.getElementById('btnToggleOverlayHud').click();
  const hudVisible = getComputedStyle(d.getElementById('overlayQuickHud')).display !== 'none';
  const hudExpanded = d.getElementById('btnToggleOverlayHud').getAttribute('aria-expanded');
  const hudAriaHidden = d.getElementById('overlayQuickHud').getAttribute('aria-hidden');
  const hudRect = d.getElementById('overlayQuickHud').getBoundingClientRect();
  const hudWithinViewport = hudRect.left >= -1 && hudRect.right <= d.documentElement.clientWidth + 1;
  const toolbarPosition = getComputedStyle(d.querySelector('.overlay-floating-bar')).position;
  const toolbarRect = d.querySelector('.overlay-floating-bar').getBoundingClientRect();
  const canvasWrapRect = d.querySelector('.overlay-canvas-wrapper').getBoundingClientRect();
  const toolbarDoesNotCoverCanvas = toolbarRect.bottom <= canvasWrapRect.top + 1;

  d.querySelector('.hud-theme-pill[data-theme="emerald"]').click();
  const themeAfterClick = w.app.overlayManager.overlayConfig.theme;

  d.querySelector('.hud-dock-btn[data-corner="top-left"]').click();
  const cornerAfterClick = w.app.overlayManager.overlayConfig.badgeCorner;

  d.getElementById('btnOverlayFullscreen').click();
  const cardHasFullscreen = d.getElementById('overlayChartCard').classList.contains('is-fullscreen');
  const fullscreenPressed = d.getElementById('btnOverlayFullscreen').getAttribute('aria-pressed');
  d.getElementById('btnOverlayFullscreen').click(); // toggle back

  // 11. 验证 X 轴 (水平) 与 Y 轴 (垂直) 镜像翻转控制与多端同步
  const btnFlipX = d.getElementById('btnOverlayFlipX');
  const btnFlipY = d.getElementById('btnOverlayFlipY');
  const chkSideX = d.getElementById('overlayFlipX');
  const chkSideY = d.getElementById('overlayFlipY');
  const chkHudX = d.getElementById('hudChkFlipX');
  const chkHudY = d.getElementById('hudChkFlipY');

  // 11.1 点击快捷工具栏 X 镜像按钮
  btnFlipX.click();
  const flipXAfterBtn = w.app.overlayManager.imageFilters.flipX;
  const sideXAfterBtn = chkSideX.checked;
  const hudXAfterBtn = chkHudX.checked;
  const btnXHasActive = btnFlipX.classList.contains('active');

  // 11.2 勾选 HUD 面板 Y 镜像复选框
  chkHudY.click();
  const flipYAfterHud = w.app.overlayManager.imageFilters.flipY;
  const sideYAfterHud = chkSideY.checked;
  const btnYHasActive = btnFlipY.classList.contains('active');

  // 11.3 切换滤镜模式 (如单色灰度)，验证镜像状态持续保持
  d.getElementById('btnHudFilterGray').click();
  const flipXAfterFilter = w.app.overlayManager.imageFilters.flipX;
  const flipYAfterFilter = w.app.overlayManager.imageFilters.flipY;
  const isGrayActive = w.app.overlayManager.imageFilters.grayscale;

  // 11.4 点击清除底图，验证镜像状态自动复位
  d.getElementById('btnOverlayClearImg').click();
  const flipXAfterClear = w.app.overlayManager.imageFilters.flipX;
  const flipYAfterClear = w.app.overlayManager.imageFilters.flipY;
  const sideXAfterClear = chkSideX.checked;
  const sideYAfterClear = chkSideY.checked;

  // 11.5 验证键盘快捷键 X 与 Y 独立切换镜像
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'x', bubbles: true }));
  const flipXAfterKey = w.app.overlayManager.imageFilters.flipX;
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'y', bubbles: true }));
  const flipYAfterKey = w.app.overlayManager.imageFilters.flipY;
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'X', bubbles: true }));
  const flipXAfterToggleBack = w.app.overlayManager.imageFilters.flipX;

  // 12. 验证对齐偏角滑移模块 (Slider) 与直接输入框 (Number Input) 双向联动
  const quickSlider = d.getElementById('overlayQuickRotSlider');
  const quickInput = d.getElementById('overlayQuickRotInput');

  // 12.1 模拟拖动滑块至 52°
  quickSlider.value = '52';
  quickSlider.dispatchEvent(new Event('input', { bubbles: true }));
  const rotAfterSliderDrag = w.app.overlayManager.overlayConfig.rotation;
  const inputValAfterSlider = Number(quickInput.value);

  // 12.2 模拟直接在数字输入框中键入 -33° 并触发 change
  quickInput.value = '-33';
  quickInput.dispatchEvent(new Event('change', { bubbles: true }));
  const rotAfterInputChange = w.app.overlayManager.overlayConfig.rotation;
  const sliderValAfterInput = Number(quickSlider.value);

  // 12.3 模拟点击 +5° 步进按钮，断言滑块与输入框联动更新为 -28°
  d.getElementById('btnOverlayRotP5').click();
  const rotAfterStepper = w.app.overlayManager.overlayConfig.rotation;
  const sliderValAfterStepper = Number(quickSlider.value);
  const inputValAfterStepper = Number(quickInput.value);

  // 12.4 模拟点击复位按钮，断言滑块与输入框复位为 0°
  d.getElementById('btnOverlayRotReset').click();
  const rotAfterReset = w.app.overlayManager.overlayConfig.rotation;
  const sliderValAfterReset = Number(quickSlider.value);
  const inputValAfterReset = Number(quickInput.value);

  // 12.5 验证精密步进 (0.5° / 0.1°)、精调面板、特征角、正交 +90°、撤销与键盘 [ / ] / 0 快捷键
  const stepSelect = d.getElementById('overlayRotStepSelect');
  stepSelect.value = '0.5';
  stepSelect.dispatchEvent(new Event('change', { bubbles: true }));
  d.getElementById('btnOverlayRotStepInc').click();
  const rotAfterHalfStep = w.app.overlayManager.overlayConfig.rotation;
  const labelAfterHalfStep = d.getElementById('overlayQuickRotLabel').textContent;

  stepSelect.value = '0.1';
  stepSelect.dispatchEvent(new Event('change', { bubbles: true }));
  d.getElementById('btnOverlayRotStepInc').click();
  const rotAfterTenthStep = w.app.overlayManager.overlayConfig.rotation;

  d.getElementById('btnOverlayRotMore').click();
  const rotPopoverVisible = getComputedStyle(d.getElementById('overlayRotPopover')).display !== 'none';
  d.querySelector('#overlayRotPopover [data-rot-preset="45"]').click();
  const rotAfterPreset45 = w.app.overlayManager.overlayConfig.rotation;
  d.getElementById('btnOverlayRotOrtho').click();
  const rotAfterOrtho = w.app.overlayManager.overlayConfig.rotation;
  d.getElementById('btnOverlayRotUndo').click();
  const rotAfterUndo = w.app.overlayManager.overlayConfig.rotation;
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const rotPopoverClosedByEscape = getComputedStyle(d.getElementById('overlayRotPopover')).display === 'none';

  stepSelect.value = '1';
  stepSelect.dispatchEvent(new Event('change', { bubbles: true }));
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: ']', bubbles: true }));
  const rotAfterBracketKey = w.app.overlayManager.overlayConfig.rotation;
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: '0', bubbles: true }));
  const rotAfterZeroKey = w.app.overlayManager.overlayConfig.rotation;

  // 13. 验证画布键盘操作、语义状态与 Escape 收起/退出
  const canvasTabIndex = canvas.getAttribute('tabindex');
  const canvasRole = canvas.getAttribute('role');
  const offsetBeforeKeyboard = w.app.overlayManager.overlayConfig.offsetX;
  canvas.focus();
  canvas.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
  const offsetAfterKeyboard = w.app.overlayManager.overlayConfig.offsetX;
  const scaleBeforeKeyboard = w.app.overlayManager.overlayConfig.scale;
  canvas.dispatchEvent(new w.KeyboardEvent('keydown', { key: '+', bubbles: true }));
  const scaleAfterKeyboard = w.app.overlayManager.overlayConfig.scale;

  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const hudHiddenAfterEscape = getComputedStyle(d.getElementById('overlayQuickHud')).display === 'none';
  const hudExpandedAfterEscape = d.getElementById('btnToggleOverlayHud').getAttribute('aria-expanded');

  d.getElementById('btnOverlayFullscreen').click();
  canvas.focus();
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const fullscreenClosedByEscape = !d.getElementById('overlayChartCard').classList.contains('is-fullscreen');
  const fullscreenPressedAfterEscape = d.getElementById('btnOverlayFullscreen').getAttribute('aria-pressed');

  const emeraldPressed = d.querySelector('.hud-theme-pill[data-theme="emerald"]').getAttribute('aria-pressed');
  const topLeftPressed = d.querySelector('.hud-dock-btn[data-corner="top-left"]').getAttribute('aria-pressed');
  const grayPressed = d.getElementById('btnHudFilterGray').getAttribute('aria-pressed');

  // 13. 验证剪贴板粘贴添加光学图片与文本输入区防误触
  let pasteTestError = null;
  let viewAfterTextInputPaste = null;
  let hasImageAfterTextInputPaste = null;
  let viewAfterImagePaste = null;
  let hasImageAfterPaste = null;
  let pastedImageName = '';
  let pastedResolution = '';
  let viewAfterHtmlPaste = null;
  let hasImageAfterHtmlPaste = null;
  try {
    w.app.overlayManager.clearImage();
    w.app.switchToView('polar');
    await new Promise(r=>setTimeout(r,150));

    const pasteCanvas = d.createElement('canvas');
    pasteCanvas.width = 64; pasteCanvas.height = 48;
    const pctx = pasteCanvas.getContext('2d');
    pctx.fillStyle = '#38bdf8'; pctx.fillRect(0,0,64,48);
    const pasteBlob = await new Promise(res => pasteCanvas.toBlob(res, 'image/png'));
    const pasteImgFile = new w.File([pasteBlob], 'image.png', { type: 'image/png' });

    // 13a. 焦点在文本输入框且同时有纯文本时，不劫持文本粘贴
    const textPasteDt = new w.DataTransfer();
    textPasteDt.setData('text/plain', '0 100');
    textPasteDt.items.add(pasteImgFile);
    input.focus();
    const textEvt = new w.ClipboardEvent('paste', { clipboardData: textPasteDt, bubbles: true, cancelable: true });
    input.dispatchEvent(textEvt);
    await new Promise(r=>setTimeout(r,150));
    viewAfterTextInputPaste = w.app.activeView;
    hasImageAfterTextInputPaste = Boolean(w.app.overlayManager.image);

    // 13b. 非文本输入区粘贴纯图片，自动导入并切换至叠加视图
    d.activeElement?.blur?.();
    const imgPasteDt = new w.DataTransfer();
    imgPasteDt.items.add(pasteImgFile);
    const imgEvt = new w.ClipboardEvent('paste', { clipboardData: imgPasteDt, bubbles: true, cancelable: true });
    d.dispatchEvent(imgEvt);
    await new Promise(r=>setTimeout(r,400));
    viewAfterImagePaste = w.app.activeView;
    hasImageAfterPaste = Boolean(w.app.overlayManager.image);
    pastedImageName = w.app.overlayManager.imageName || '';
    pastedResolution = d.getElementById('step1OptResolution').textContent;

    // 13c. 粘贴包含 data:image/png 的 HTML 富文本片段（如网页/文档复制图片）
    w.app.overlayManager.clearImage();
    w.app.switchToView('polar');
    await new Promise(r=>setTimeout(r,80));
    const htmlDataUrl = pasteCanvas.toDataURL('image/png');
    const htmlPasteDt = new w.DataTransfer();
    htmlPasteDt.setData('text/html', '<img src="' + htmlDataUrl + '" alt="copied">');
    const htmlEvt = new w.ClipboardEvent('paste', { clipboardData: htmlPasteDt, bubbles: true, cancelable: true });
    d.dispatchEvent(htmlEvt);
    await new Promise(r=>setTimeout(r,300));
    viewAfterHtmlPaste = w.app.activeView;
    hasImageAfterHtmlPaste = Boolean(w.app.overlayManager.image);
  } catch (err) {
    pasteTestError = String(err && err.stack ? err.stack : err);
  }

  document.getElementById('result').textContent=JSON.stringify({
    activeView,
    overlayVisible,
    hasSampleImageByDefault,
    hasPolarDataPrioritized,
    hasSampleImageAfterDemand,
    presetRot,
    isDynamicRange,
    sampleName,
    plainClickOffsetX,
    plainClickOffsetY,
    clickedOffsetX,
    clickedOffsetY,
    currentRotation,
    idealRot,
    idealSample,
    exportTriggered,
    exportOptions,
    viewBeforeUpload,
    viewAfterUpload,
    overlayVisibleAfterUpload,
    step1PreviewVisible,
    step1UploadZoneHidden,
    step1FileName,
    step1Resolution,
    step1ThumbHasSrc,
    uploadedImageName,
    step1PreviewAfterClear,
    step1UploadZoneAfterClear,
    hasImageAfterClear,
    rotBeforeP5,
    rotAfterP5,
    hudVisible,
    hudExpanded,
    hudAriaHidden,
    hudWithinViewport,
    toolbarPosition,
    toolbarDoesNotCoverCanvas,
    themeAfterClick,
    cornerAfterClick,
    cardHasFullscreen,
    fullscreenPressed,
    flipXAfterBtn,
    sideXAfterBtn,
    hudXAfterBtn,
    btnXHasActive,
    flipYAfterHud,
    sideYAfterHud,
    btnYHasActive,
    flipXAfterFilter,
    flipYAfterFilter,
    isGrayActive,
    flipXAfterClear,
    flipYAfterClear,
    sideXAfterClear,
    sideYAfterClear,
    flipXAfterKey,
    flipYAfterKey,
    flipXAfterToggleBack,
    rotAfterSliderDrag,
    inputValAfterSlider,
    rotAfterInputChange,
    sliderValAfterInput,
    rotAfterStepper,
    sliderValAfterStepper,
    inputValAfterStepper,
    rotAfterReset,
    sliderValAfterReset,
    inputValAfterReset,
    rotAfterHalfStep,
    labelAfterHalfStep,
    rotAfterTenthStep,
    rotPopoverVisible,
    rotAfterPreset45,
    rotAfterOrtho,
    rotAfterUndo,
    rotPopoverClosedByEscape,
    rotAfterBracketKey,
    rotAfterZeroKey,
    canvasTabIndex,
    canvasRole,
    offsetBeforeKeyboard,
    offsetAfterKeyboard,
    scaleBeforeKeyboard,
    scaleAfterKeyboard,
    hudHiddenAfterEscape,
    hudExpandedAfterEscape,
    fullscreenClosedByEscape,
    fullscreenPressedAfterEscape,
    emeraldPressed,
    topLeftPressed,
    grayPressed,
    pasteTestError,
    viewAfterTextInputPaste,
    hasImageAfterTextInputPaste,
    viewAfterImagePaste,
    hasImageAfterPaste,
    pastedImageName,
    pastedResolution,
    viewAfterHtmlPaste,
    hasImageAfterHtmlPaste
  });
});
</script>`;

const server = createServer(async (req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  if (urlPath === '/__overlay_test__.html') {
    res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}); res.end(runner); return;
  }
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '');
  const abs = path.resolve(rel);
  try {
    const body = await readFile(abs);
    res.writeHead(200, {'Content-Type': mime[path.extname(abs)] || 'application/octet-stream'}); res.end(body);
  } catch { res.writeHead(404); res.end('404'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

try {
  const chrome = spawn(candidate, [
    '--headless=new', '--disable-gpu', '--disable-software-rasterizer',
    ...(process.env.POLARISVIEW_TEST_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-breakpad'] : []),
    '--disable-extensions', '--no-first-run', '--dump-dom',
    '--virtual-time-budget=8000', `http://127.0.0.1:${port}/__overlay_test__.html`
  ]);
  let stdout = '';
  let stderr = '';
  chrome.stdout.on('data', d => stdout += d);
  chrome.stderr.on('data', d => stderr += d);
  const exitCode = await new Promise((resolve, reject) => { chrome.on('error', reject); chrome.on('close', resolve); });
  assert.equal(exitCode, 0, stderr);

  const match = stdout.match(/<pre id="result">([^<]+)<\/pre>/);
  assert.ok(match, 'Test result not found in DOM');
  const res = JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(res.activeView, 'overlay');
  assert.equal(res.overlayVisible, true);
  assert.equal(res.hasSampleImageByDefault, false); // 默认不注入虚假底图，极坐标优先展示
  assert.equal(res.hasPolarDataPrioritized, true);   // 极坐标图数据就绪
  assert.equal(res.hasSampleImageAfterDemand, true); // 用户按需点击后载入
  assert.equal(res.presetRot, 36);
  assert.equal(res.isDynamicRange, true);
  assert.ok(res.sampleName.includes('ReS₂'));
  assert.equal(res.plainClickOffsetX, 0);
  assert.equal(res.plainClickOffsetY, 0);
  assert.notEqual(res.clickedOffsetX, 0);
  assert.notEqual(res.clickedOffsetY, 0);
  assert.equal(res.currentRotation, 45);
  assert.equal(res.idealRot, 15);
  assert.ok(res.idealSample.includes('Quartz'));
  assert.equal(res.exportTriggered, true);
  assert.equal(res.exportOptions.scale, 3);
  assert.equal(res.exportOptions.format, 'png');

  // 断言用户自主导入图片逻辑
  assert.equal(res.viewBeforeUpload, 'polar');
  assert.equal(res.viewAfterUpload, 'overlay');
  assert.equal(res.overlayVisibleAfterUpload, true);
  assert.equal(res.step1PreviewVisible, true);
  assert.equal(res.step1UploadZoneHidden, true);
  assert.equal(res.step1FileName, 'lab_micrograph_flake.png');
  assert.equal(res.step1Resolution, '120 × 80 px');
  assert.equal(res.step1ThumbHasSrc, true);
  assert.equal(res.uploadedImageName, 'lab_micrograph_flake.png');
  assert.equal(res.step1PreviewAfterClear, true);
  assert.equal(res.step1UploadZoneAfterClear, true);
  assert.equal(res.hasImageAfterClear, false);

  // 断言快捷步进器、HUD 面板、翡翠绿配色与全屏
  assert.equal(res.rotAfterP5, res.rotBeforeP5 + 5);
  assert.equal(res.hudVisible, true);
  assert.equal(res.hudExpanded, 'true');
  assert.equal(res.hudAriaHidden, 'false');
  assert.equal(res.hudWithinViewport, true);
  assert.equal(res.toolbarPosition, 'relative');
  assert.equal(res.toolbarDoesNotCoverCanvas, true);
  assert.equal(res.themeAfterClick, 'emerald');
  assert.equal(res.cornerAfterClick, 'top-left');
  assert.equal(res.cardHasFullscreen, true);
  assert.equal(res.fullscreenPressed, 'true');

  // 断言 X/Y 轴独立镜像翻转、多端双向同步与滤镜联动保持
  assert.equal(res.flipXAfterBtn, true);
  assert.equal(res.sideXAfterBtn, true);
  assert.equal(res.hudXAfterBtn, true);
  assert.equal(res.btnXHasActive, true);

  assert.equal(res.flipYAfterHud, true);
  assert.equal(res.sideYAfterHud, true);
  assert.equal(res.btnYHasActive, true);

  assert.equal(res.flipXAfterFilter, true);
  assert.equal(res.flipYAfterFilter, true);
  assert.equal(res.isGrayActive, true);

  assert.equal(res.flipXAfterClear, false);
  assert.equal(res.flipYAfterClear, false);
  assert.equal(res.sideXAfterClear, false);
  assert.equal(res.sideYAfterClear, false);

  // 断言键盘快捷键 X 与 Y 响应与切换
  assert.equal(res.flipXAfterKey, true);
  assert.equal(res.flipYAfterKey, true);
  assert.equal(res.flipXAfterToggleBack, false);

  // 断言对齐偏角滑移模块与直接输入框双向同步及步进联动
  assert.equal(res.rotAfterSliderDrag, 52);
  assert.equal(res.inputValAfterSlider, 52);
  assert.equal(res.rotAfterInputChange, -33);
  assert.equal(res.sliderValAfterInput, -33);
  assert.equal(res.rotAfterStepper, -28);
  assert.equal(res.sliderValAfterStepper, -28);
  assert.equal(res.inputValAfterStepper, -28);
  assert.equal(res.rotAfterReset, 0);
  assert.equal(res.sliderValAfterReset, 0);
  assert.equal(res.inputValAfterReset, 0);
  assert.equal(res.rotAfterHalfStep, 0.5);
  assert.equal(res.labelAfterHalfStep, '0.5°');
  assert.equal(res.rotAfterTenthStep, 0.6);
  assert.equal(res.rotPopoverVisible, true);
  assert.equal(res.rotAfterPreset45, 45);
  assert.equal(res.rotAfterOrtho, 135);
  assert.equal(res.rotAfterUndo, 45);
  assert.equal(res.rotPopoverClosedByEscape, true);
  assert.equal(res.rotAfterBracketKey, 46);
  assert.equal(res.rotAfterZeroKey, 0);

  // 断言画布键盘可达性、窄屏语义状态与 Escape 行为
  assert.equal(res.canvasTabIndex, '0');
  assert.equal(res.canvasRole, 'application');
  assert.ok(res.offsetAfterKeyboard > res.offsetBeforeKeyboard);
  assert.ok(res.scaleAfterKeyboard > res.scaleBeforeKeyboard);
  assert.equal(res.hudHiddenAfterEscape, true);
  assert.equal(res.hudExpandedAfterEscape, 'false');
  assert.equal(res.fullscreenClosedByEscape, true);
  assert.equal(res.fullscreenPressedAfterEscape, 'false');
  assert.equal(res.emeraldPressed, 'true');
  assert.equal(res.topLeftPressed, 'true');
  assert.equal(res.grayPressed, 'true');

  // 断言剪贴板粘贴添加光学图片与文本输入区防误触
  assert.equal(res.pasteTestError, null);
  assert.equal(res.viewAfterTextInputPaste, 'polar');
  assert.equal(res.hasImageAfterTextInputPaste, false);
  assert.equal(res.viewAfterImagePaste, 'overlay');
  assert.equal(res.hasImageAfterPaste, true);
  assert.ok(res.pastedImageName.startsWith('pasted_optical_'));
  assert.equal(res.pastedResolution, '64 × 48 px');
  assert.equal(res.viewAfterHtmlPaste, 'overlay');
  assert.equal(res.hasImageAfterHtmlPaste, true);

  console.log('PASS overlay smoke: preset linkage, upload flow, 4K export, rotation sync, mirror controls, responsive HUD bounds, ARIA state, keyboard canvas controls, and Escape behavior');
} finally {
  server.close();
}
