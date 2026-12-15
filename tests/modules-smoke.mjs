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

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };

const runner = String.raw`<!doctype html><meta charset="utf-8"><title>RUNNING</title>
<style>iframe{width:1360px;height:900px;border:0}</style>
<iframe id="app" src="/index.html?mode=raman"></iframe>
<iframe id="deep" src="/index.html?mode=opticslab"></iframe>
<iframe id="manual" src="/manual.html"></iframe>
<pre id="result">RUNNING</pre>
<script>
const errors = [];
const appFrame = document.getElementById('app');
const deepFrame = document.getElementById('deep');
const manualFrame = document.getElementById('manual');

function waitLoad(fr, expectedPath) {
  return new Promise(resolve => {
    try {
      if (fr.contentWindow?.location?.pathname === expectedPath && fr.contentDocument?.readyState === 'complete') {
        return resolve();
      }
    } catch {}
    fr.addEventListener('load', resolve, { once: true });
  });
}

(async () => {
  try {
  await Promise.all([waitLoad(appFrame, '/index.html'), waitLoad(deepFrame, '/index.html'), waitLoad(manualFrame, '/manual.html')]);
  const w = appFrame.contentWindow, d = appFrame.contentDocument;
  w.addEventListener('error', e => errors.push('app:' + e.message));
  const dw = deepFrame.contentWindow, dd = deepFrame.contentDocument;
  dw.addEventListener('error', e => errors.push('deep:' + e.message));
  const mw = manualFrame.contentWindow, md = manualFrame.contentDocument;
  mw.addEventListener('error', e => errors.push('manual:' + e.message));

  await new Promise(r => setTimeout(r, 300));

  // 1. HWP Sim
  const navigationGeometry = () => [...d.querySelectorAll('.workspace-nav, .workspace-link')]
    .map(el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
  const navBefore = navigationGeometry();
  const opticsNav = d.getElementById('opticsSubviewNav');
  const opticsWasInert = opticsNav.inert;
  d.getElementById('btnWorkspaceOptics').click();
  await new Promise(r => w.requestAnimationFrame(r));
  const opticsNavigationStable = opticsWasInert && !opticsNav.inert &&
    JSON.stringify(navigationGeometry()) === JSON.stringify(navBefore);
  await new Promise(r => setTimeout(r, 150));
  const hwpVisible = getComputedStyle(d.getElementById('hwpSimStage')).display !== 'none';
  const sidebarHiddenInHwp = getComputedStyle(d.getElementById('appSidebar')).display === 'none';
  const hwpPolar = d.getElementById('polarCanvas');
  const hwpCanvasOk = Boolean(hwpPolar && hwpPolar.width > 0 && hwpPolar.height > 0);

  const durationField = d.getElementById('inputIntTime');
  durationField.value = '0';
  durationField.dispatchEvent(new w.Event('input'));
  const invalidTimeBlocked = d.getElementById('btnHwpSendToSingle').disabled;
  durationField.value = '5';
  durationField.dispatchEvent(new w.Event('input'));
  if (!invalidTimeBlocked || d.getElementById('btnHwpSendToSingle').disabled) errors.push('HWP timing validation');

  // 2. Poincare -> Docked controls sync & Sync to HWP Sim
  d.getElementById('btnWorkspacePoincare').click();
  await new Promise(r => setTimeout(r, 150));
  const poincareVisible = getComputedStyle(d.getElementById('poincareStage')).display !== 'none';
  d.getElementById('p-hwp').click();
  const dockTheta = d.getElementById('poincareDockThetaSlider');
  let poincareDockSynced = false;
  if (dockTheta) {
    dockTheta.value = '45';
    dockTheta.dispatchEvent(new w.Event('input', { bubbles: true }));
    poincareDockSynced = Number(d.getElementById('thetaSlider')?.value) === 45;
  }
  await new Promise(r => setTimeout(r, 100));
  const poincareCanvas = d.getElementById('mainCanvas');
  const poincareCanvasOk = Boolean(poincareCanvas && poincareCanvas.width > 0 && poincareCanvas.height > 0);
  d.getElementById('btnPoincareSyncHwp').click();
  const transferDialog = d.getElementById('workspaceTransferDialog');
  const hwpTransferOffered = transferDialog.open;
  const hwpTransferNotice = d.getElementById('workspaceNotice').textContent;
  transferDialog.querySelector('[value="apply"]').click();
  await new Promise(r => setTimeout(r, 250));
  const syncedBackToHwp = getComputedStyle(d.getElementById('hwpSimStage')).display !== 'none';

  // 2.5 HWP Sim -> Send to Single-Channel Analysis
  d.getElementById('btnHwpSendToSingle').click();
  await new Promise(r => setTimeout(r, 250));
  const hwpSentToSingle = w.ramanStudio.mode === 'single' && w.app.currentRawPoints.length === 37 &&
    w.app.currentRawPoints.at(-1).angle === 720 && Number(d.getElementById('angleMultiplier').value) === 1 &&
    w.app.parsedState.provenance.source.dataKind === 'simulation' &&
    d.getElementById('workspaceDatasetSource').textContent.includes('模拟');
  const initialPoints = w.app.currentRawPoints;
  const initialSource = w.app.sourceMetadata;

  // 3. Optics Lab + Theme Toggle
  d.getElementById('btnWorkspaceOpticsLab').click();
  await new Promise(r => setTimeout(r, 150));
  const opticsVisible = getComputedStyle(d.getElementById('opticsLabStage')).display !== 'none';
  const opticsCanvases = [...d.querySelectorAll('#opticsLabStage canvas')];
  const opticsCanvasOk = opticsCanvases.length >= 6 && opticsCanvases.every(c => c.width > 0 && c.height > 0);
  d.getElementById('themeToggle').click();
  await new Promise(r => setTimeout(r, 100));
  const darkThemeApplied = d.body.getAttribute('data-theme') === 'dark';

  // 4. Back to Single & Raman
  d.getElementById('btnWorkspaceSingle').click();
  await new Promise(r => setTimeout(r, 100));
  const singleSidebarVisible = getComputedStyle(d.getElementById('appSidebar')).display !== 'none';

  d.getElementById('btnWorkspaceRaman').click();
  await new Promise(r => setTimeout(r, 100));
  const ramanVisible = getComputedStyle(d.getElementById('ramanMainStage')).display !== 'none';

  // 5. Test 3-curve baseline comparison overlay, then cancel & apply real transfer with full provenance.
  d.getElementById('ramanBtnLoadDemo').click();
  const baseSel = d.getElementById('ramanSelectBaseline');
  let ramanBaselineCompareOk = false;
  if (baseSel) {
    baseSel.value = 'poly2_iter';
    baseSel.dispatchEvent(new w.Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 80));
    ramanBaselineCompareOk = (w.ramanStudio.spectrumChart?.getOption?.()?.series?.length || 0) === 3;
    baseSel.value = 'none';
    baseSel.dispatchEvent(new w.Event('change', { bubbles: true }));
  }
  const zoomStudio = w.ramanStudio;
  const zoomMin = d.getElementById('ramanIntensityMin');
  const zoomMax = d.getElementById('ramanIntensityMax');
  const fullY = [Number(zoomMin.value), Number(zoomMax.value)];
  const axisRange = index => zoomStudio.spectrumChart.getModel().getComponent(index === 0 ? 'xAxis' : 'yAxis').axis.scale.getExtent();
  zoomStudio.applyCropRangeToZoom(100, 300);
  const croppedX = axisRange(0);
  const widthBeforeZoom = zoomStudio.windows[0]?.halfWidth;
  const targetY = [.1, .27].map(fraction => Number((fullY[0] + (fullY[1] - fullY[0]) * fraction).toFixed(2)));
  zoomMin.value = String(targetY[0]);
  zoomMax.value = String(targetY[1]);
  d.getElementById('ramanApplyIntensityRange').click();
  const fittedY = axisRange(1);
  const numericZoom = fittedY.every((val, index) => Math.abs(val - targetY[index]) < 1e-6);
  const cropUnchanged = JSON.stringify(axisRange(0)) === JSON.stringify(croppedX) &&
    zoomStudio.windows[0]?.halfWidth === widthBeforeZoom;
  zoomStudio.renderSpectrumChart();
  const yAfterDraw = axisRange(1);
  const redrawPreserved = JSON.stringify(yAfterDraw) === JSON.stringify(fittedY);
  d.getElementById('ramanResetIntensityRange').click();
  const resetYOnly = JSON.stringify(axisRange(0)) === JSON.stringify(croppedX) &&
    (axisRange(1)[1] - axisRange(1)[0]) > fittedY[1] - fittedY[0];
  d.getElementById('ramanBtnResetZoom').click();
  const resetBoth = axisRange(0)[1] - axisRange(0)[0] > croppedX[1] - croppedX[0];
  const chartElement = d.getElementById('ramanSpectrumChart');
  const plot = chartElement.getBoundingClientRect();
  const wheel = new w.WheelEvent('wheel', {
    shiftKey: true, deltaY: -120, cancelable: true, bubbles: true,
    clientX: plot.left + plot.width * .48, clientY: plot.top + plot.height * .42
  });
  const preWheelX = axisRange(0);
  chartElement.querySelector('canvas').dispatchEvent(wheel);
  const nextFrame = () => new Promise(resolve => w.requestAnimationFrame(resolve));
  await nextFrame();
  const shiftWheel = wheel.defaultPrevented && (axisRange(1)[1] - axisRange(1)[0]) < fullY[1] - fullY[0] &&
    JSON.stringify(axisRange(0)) === JSON.stringify(preWheelX);
  d.getElementById('ramanResetIntensityRange').click();
  const spectrumChart = zoomStudio.spectrumChart;
  const dispatchAction = spectrumChart.dispatchAction;
  let wheelRenders = 0;
  spectrumChart.dispatchAction = function (action, options) {
    if (action.dataZoomId === 'spectrum-y-slider') wheelRenders++;
    return dispatchAction.call(this, action, options);
  };
  for (let i = 0; i < 5; i++) chartElement.querySelector('canvas').dispatchEvent(wheel);
  await nextFrame();
  const rapidWheel = wheelRenders === 1 && axisRange(1)[1] - axisRange(1)[0] < (fullY[1] - fullY[0]) * .5;
  spectrumChart.dispatchAction = dispatchAction;
  zoomStudio.applyCropRangeToZoom(100, 300);
  const beforeFitX = JSON.stringify(axisRange(0));
  const croppedBeforeFit = zoomStudio.io.getCroppedMatrixForExport(true).matrix;
  d.getElementById('ramanFitVisibleIntensity').click();
  const visibleRange = axisRange(1);
  const primaryValues = zoomStudio.charts.intensityTraces.at(-1).data
    .filter(([x, y]) => x >= 100 && x <= 300 && Number.isFinite(y)).map(([, y]) => y);
  const visibleFit = visibleRange[0] <= Math.min(...primaryValues) && visibleRange[1] >= Math.max(...primaryValues);
  d.getElementById('ramanFocusWeakIntensity').click();
  const weakRange = axisRange(1);
  const croppedAfterFit = zoomStudio.io.getCroppedMatrixForExport(true).matrix;
  const weakFit = weakRange[1] < visibleRange[1] && d.getElementById('ramanIntensityHint').textContent.includes('百分位');
  const fitLeavesData = JSON.stringify(axisRange(0)) === beforeFitX &&
    JSON.stringify(croppedBeforeFit.shiftAxis) === JSON.stringify(croppedAfterFit.shiftAxis) &&
    JSON.stringify(croppedBeforeFit.spectra) === JSON.stringify(croppedAfterFit.spectra);
  const intensityZoomChecks = { numericZoom, cropUnchanged, redrawPreserved, resetYOnly, resetBoth, shiftWheel,
    rapidWheel, visibleFit, weakFit, fitLeavesData };

  const dispSel = d.getElementById('ramanSelectSpectrumDisplay');
  let ramanHeatmapOk = false;
  let heatmapAxes;
  if (dispSel) {
    dispSel.value = 'heatmap';
    dispSel.dispatchEvent(new w.Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 80));
    const hmSeries = w.ramanStudio.spectrumChart?.getOption?.()?.series || [];
    ramanHeatmapOk = hmSeries.some(s => s.type === 'heatmap') && (hmSeries[0]?.data?.length || 0) > 100 &&
      d.getElementById('ramanIntensityControls').hidden;
    dispSel.value = 'mean';
    dispSel.dispatchEvent(new w.Event('change', { bubbles: true }));
    heatmapAxes = [axisRange(0), axisRange(1)];
    intensityZoomChecks.heatmapRoundTrip = JSON.stringify(heatmapAxes[0]) === beforeFitX &&
      JSON.stringify(heatmapAxes[1]) === JSON.stringify(weakRange);
    d.getElementById('ramanBtnLoadDemo').click();
    intensityZoomChecks.newSourceClearsCrop = !zoomStudio.currentZoomBounds.isCropped &&
      axisRange(0)[1] - axisRange(0)[0] > croppedX[1] - croppedX[0];
    const controls = ['ramanChkStokesOnly', 'ramanChkRayleigh', 'ramanInputRayleighMin', 'ramanInputRayleighMax']
      .map(id => d.getElementById(id));
    const previousMask = controls.map(input => [input.checked, input.value]);
    controls[0].checked = false;
    controls[1].checked = true;
    controls[2].value = '180';
    controls[3].value = '200';
    zoomStudio.recomputeAndRender();
    const maskedPlot = zoomStudio.charts.intensityTraces.at(-1).data;
    intensityZoomChecks.maskedGap = maskedPlot.some(([x, y], i) => x >= 180 && x <= 200 && y === null &&
      maskedPlot[i - 1]?.[0] < 180 && maskedPlot[i + 1]?.[0] > 200);
    controls.forEach((input, i) => { [input.checked, input.value] = previousMask[i]; });
    zoomStudio.recomputeAndRender();
  }
  let projectArchiveOk = false;
  if (w.ProjectArchive) {
    w.ramanStudio.hwLocked = true;
    d.getElementById('ramanSelectClickAction').value = 'create';
    d.getElementById('ramanPillLine')?.click();
    d.getElementById('btnOpenProjectArchive')?.click();
    const savedRec = await w.ProjectArchive.saveCurrentProject('Smoke_Archive_Raman_Test', '1.65K 0T test');
    const listCount = d.querySelectorAll('#projectArchiveList .archive-item-card').length;
    // Mutate state and restore to verify full parameter round-trip & selective params_only fidelity
    w.ramanStudio.hwLocked = false;
    d.getElementById('ramanSelectClickAction').value = 'move';
    d.getElementById('ramanPillPolar')?.click();
    await w.ProjectArchive.openRecord(savedRec, 'params_only');
    const selectiveParamsOk = w.ramanStudio.hwLocked === false &&
      d.getElementById('ramanSelectClickAction').value === 'move' &&
      w.ramanStudio.plotType === 'polar';
    await w.ProjectArchive.openRecord(savedRec, 'full');
    const restoredOk = selectiveParamsOk && w.ramanStudio.hwLocked === true &&
      d.getElementById('ramanSelectClickAction').value === 'create' &&
      w.ramanStudio.plotType === 'line';
    // Reset test UI state cleanly for subsequent checks
    w.ramanStudio.hwLocked = false;
    d.getElementById('ramanSelectClickAction').value = 'move';
    d.getElementById('ramanPillPolar')?.click();
    d.getElementById('btnCloseProjectArchive')?.click();
    projectArchiveOk = Boolean(savedRec?.id) && listCount >= 1 && restoredOk &&
      d.getElementById('projectArchiveCountBadge')?.textContent === String(listCount);
  }
  for (const [id, value] of [['ramanSelectRotationDir', '-1'], ['ramanInputAngleOffset', '12']]) {
    const field = d.getElementById(id);
    field.value = value;
    field.dispatchEvent(new w.Event('change', { bubbles: true }));
  }
  const sample = w.ramanStudio.extractedList[0];
  w.ramanStudio.sendToSingleChannel(sample.win.id, 'overlay');
  const confirmationOffered = transferDialog.open && w.workspaceRouter.mode === 'raman';
  transferDialog.querySelector('[value="cancel"]').click();
  await new Promise(r => setTimeout(r, 30));
  const cancelledWithoutReplacement = w.app.currentRawPoints === initialPoints && w.app.sourceMetadata === initialSource;
  w.ramanStudio.sendToSingleChannel(sample.win.id, 'overlay');
  transferDialog.querySelector('[value="apply"]').click();
  await new Promise(r => setTimeout(r, 150));
  const src = w.app.parsedState.provenance.source;
  const ramanSentToOverlay = w.workspaceRouter.mode === 'single' && w.app.activeView === 'overlay' &&
    w.app.currentRawPoints.every((p, i) => p.angle === sample.result.rawSeries[i].opticalAngle && p.y === sample.result.rawSeries[i].y) &&
    src.origin === 'raman' && src.dataKind === 'simulation' && src.upstream.angle.rotationDir === -1 &&
    Boolean(src.upstream.matrixBaseline);

  // Verify calibrated CSV header & dual thetaMax ref note in Single Channel
  w.app.setSingleAngleOffset(15);
  let capturedCsvText = '';
  const OrigBlob = w.Blob;
  w.Blob = function(parts, opts) {
    if (opts?.type?.includes('text/csv')) capturedCsvText = String(parts[0] || '');
    return new OrigBlob(parts, opts);
  };
  w.app.exportCsv();
  w.Blob = OrigBlob;
  const singleCalibratedCsvOk = capturedCsvText.includes('Calibrated_Angle(deg)') &&
    capturedCsvText.includes('【已校对】') &&
    capturedCsvText.includes('离散实测峰值角 θmax_ref') &&
    (d.getElementById('fitThetaMeasuredRef')?.textContent?.includes('实测极值参考') || false);
  w.app.setSingleAngleOffset(0);
  d.getElementById('btnPinCompareCurve')?.click();
  const singleComparePinOk = (w.app.pinnedComparisons?.length || 0) === 1;
  d.getElementById('btnClearCompareCurves')?.click();

  // 6. Embedded knowledge and tools retain the current analysis.
  const transferred = w.app.currentRawPoints;
  d.getElementById('workspaceGuide').click();
  const kb = d.querySelector('#knowledgeStage iframe');
  await waitLoad(kb, '/manual.html');
  const linkedKnowledge = w.workspaceRouter.mode === 'knowledge' &&
    kb.contentDocument.querySelectorAll('.manual-section').length === 36 &&
    kb.contentWindow.location.hash === '#linear_pol' &&
    kb.contentDocument.documentElement.dataset.theme === 'dark';
  d.getElementById('workspaceGuide').click();
  if (w.workspaceRouter.mode !== 'single') errors.push('knowledge return');
  d.getElementById('workspaceGuide').click();
  kb.contentDocument.querySelector('.nav-item[data-workspace-link]').click();
  const toolsFrame = d.querySelector('#experimentToolsStage iframe');
  await waitLoad(toolsFrame, '/experiment-tools.html');
  const linkedTools = w.workspaceRouter.mode === 'tools' &&
    toolsFrame.contentDocument.querySelectorAll('.tool-panel').length === 7 &&
    !toolsFrame.contentDocument.getElementById('searchBox') &&
    !kb.contentDocument.querySelector('.tool-panel');
  const td = toolsFrame.contentDocument;
  td.getElementById('tab-convert')?.click();
  const siChip = td.querySelector('[data-si-shift="524.84"]');
  if (td.getElementById('scatterWl')) td.getElementById('scatterWl').value = '';
  siChip?.click();
  const toolsSiQuickOk = (td.getElementById('convertOut')?.textContent?.includes('Stokes') &&
    td.getElementById('convertOut')?.textContent?.includes('Anti-Stokes') &&
    td.getElementById('convertOut')?.textContent?.includes('547.')) || false;
  const toolsDispersionFwhmOk = (td.getElementById('gratingOut')?.textContent?.includes('cm⁻¹/px') &&
    td.getElementById('fwhmOut')?.textContent?.includes('meV')) || false;

  const pixels = td.getElementById('gratingPixelsN');
  pixels.value='0';
  pixels.dispatchEvent(new toolsFrame.contentWindow.Event('input'));
  if (!td.getElementById('gratingOut').textContent.includes('正整数')) errors.push('grating zero pixels');
  pixels.value='1600';
  pixels.dispatchEvent(new toolsFrame.contentWindow.Event('input'));

  // 6.5 Dedicated top-level SpectraLab 4-Axis Spectral Ruler & Redshift/Blueshift Workbench (after Knowledge Base)
  const navManualBtn = d.getElementById('btnWorkspaceManual');
  const navSpectralBtn = d.getElementById('btnWorkspaceSpectralab');
  const spectralNavAfterKnowledge = navManualBtn?.nextElementSibling?.id === 'btnWorkspaceSpectralab' &&
    navSpectralBtn?.textContent?.trim() === '光谱标尺';
  navSpectralBtn.click();
  const slFrame = d.querySelector('#spectralabStage iframe');
  await waitLoad(slFrame, '/spectralab.html');
  const sld = slFrame.contentDocument;
  const spectraLabExists = w.workspaceRouter.mode === 'spectralab' &&
    Boolean(spectralNavAfterKnowledge) &&
    sld.documentElement.dataset.theme === 'dark' &&
    Boolean(sld.getElementById('spectraLabApp'));
  const spectraLabSvgOk = sld.querySelectorAll('#sl_trackWlAxis line').length > 0 &&
    sld.querySelectorAll('#sl_prismBandG rect').length > 0;
  const slNm = sld.getElementById('sl_inp_nm');
  if (slNm) {
    slNm.value = '652';
    slNm.dispatchEvent(new slFrame.contentWindow.Event('input', { bubbles: true }));
  }
  const slEvVal = parseFloat(sld.getElementById('sl_inp_ev')?.value || '0');
  const slRamanVal = parseFloat(sld.getElementById('sl_inp_raman')?.value || '0');
  const spectraLabCalcOk = sld.getElementById('sl_inp_raman').getBoundingClientRect().width > 50 &&
    Math.abs(parseFloat(sld.getElementById('sl_readEnergy').textContent) - 1239.8419843320026/652) < 0.00001 &&
    Number(sld.getElementById('sl_quickNm').value) === 652 && Math.abs(slEvVal - 1.9016) < 0.005 && Math.abs(slRamanVal - 3459.57) < 0.5;
  const slShiftA = sld.getElementById('sl_inpShiftA');
  const slShiftB = sld.getElementById('sl_inpShiftB');
  if (slShiftA && slShiftB) {
    slShiftA.value = '652';
    slShiftA.dispatchEvent(new slFrame.contentWindow.Event('input', { bubbles: true }));
    slShiftB.value = '620';
    slShiftB.dispatchEvent(new slFrame.contentWindow.Event('input', { bubbles: true }));
  }
  const spectraLabShiftBlue = sld.getElementById('sl_verdictBox')?.classList.contains('blue') || false;
  const packSel = sld.getElementById('sl_markerPackSelect');
  let spectraLabMarkersOk = false;
  if (packSel) {
    packSel.value = 'lasers';
    packSel.dispatchEvent(new slFrame.contentWindow.Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 40));
    spectraLabMarkersOk = sld.querySelectorAll('#sl_trackMarkers line').length >= 4;
    const markers = sld.getElementById('sl_markerList');
    const buttonCount = markers.childElementCount;
    markers.firstElementChild.click();
    markers.children[1].click();
    spectraLabMarkersOk &&= markers.childElementCount === buttonCount-2;
  }

  d.getElementById('btnWorkspaceSingle').click();
  const analysisRetained = w.app.currentRawPoints === transferred && w.app.activeView === 'overlay';

  // 7. Standalone compatibility page.
  const manualNavLinks = md.querySelectorAll('.pv-manual-nav a').length;
  const secBtn = md.querySelector('.manual-section [data-manual-onclick="toggleSection(this)"]');
  const secEl = secBtn?.closest('.manual-section');
  const secBefore = secEl?.classList.contains('collapsed');
  secBtn?.click();
  const secAfter = secEl?.classList.contains('collapsed');
  const manualSectionToggled = Boolean(secEl && secBefore !== secAfter);

  const searchInput = md.getElementById('searchBox');
  let manualSearchOk = false;
  if (searchInput) {
    searchInput.value = 'Raman';
    searchInput.dispatchEvent(new mw.Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 250));
    manualSearchOk = Boolean(md.getElementById('searchCount')?.textContent?.includes('Raman') || md.getElementById('searchCount')?.textContent?.length > 0);
  }
  const themeBtn = md.querySelector('[data-manual-onclick="toggleTheme()"]');
  const themeBefore = md.documentElement.getAttribute('data-theme');
  themeBtn?.click();
  const themeAfter = md.documentElement.getAttribute('data-theme');
  const manualSpectralLinkOk = Boolean(md.querySelector('#spectral_coords a[data-workspace-link][href*="mode=spectralab"]'));

  // 6. Deep-link ?mode=opticslab initialized immediately
  const deepOpticsVisible = getComputedStyle(dd.getElementById('opticsLabStage')).display !== 'none';
  const deepOpticsCanvasOk = [...dd.querySelectorAll('#opticsLabStage canvas')].every(c => c.width > 0 && c.height > 0);

  const archive = w.ProjectArchive;
  const studio = w.ramanStudio;
  w.workspaceRouter.setMode('raman');
  const highPrecision = new w.File([
    'Wavelength_nm,Spec A,Spec B\n600.00001234567,0.0000123456789,-0.0153456789\n601.00002345678,2.345678901234,3\n602.00003456789,4,5\n603.00004567891,6,7'
  ], 'unnamed-scan.csv', { type: 'text/csv' });
  const accepted = await studio.loadFiles([highPrecision]);
  d.getElementById('ramanChkNormalize').checked = true;
  studio.windows = [];
  studio.activeWindowId = null;
  studio.recomputeAndRender();
  const savedPl = await archive.saveCurrentProject('Verified PL', 'source and processing');
  const initialRows = await archive.store.list();
  const portable = await archive.buildPortableRecord(savedPl);
  const safeId = savedPl.id;
  const main = studio.rawMatrix;
  const sourceHash = await archive.sha256(await highPrecision.arrayBuffer());
  const snapshotsKeepSource = savedPl.payload.workspaces.raman.rawMatrix.provenance.sources[0].sha256 === sourceHash;
  const validMatrixFile = new w.File([JSON.stringify(portable)], 'verified.polaris.json');
  const tamperedFile = new w.File([JSON.stringify({ ...portable, spectralMode: 'pl_nm' })], 'tampered.polaris.json');
  let allOrNothing = false;
  try { await archive.importArchiveFiles([validMatrixFile, tamperedFile]); }
  catch (error) {
    allOrNothing = error.message.includes('SHA-256') && (await archive.store.list()).length === initialRows.length && studio.rawMatrix === main;
  }
  const refWrongUnit = { ...main, nativeSpectralMode: 'raman_cm', fileName: 'Raman ref', xAxisHeader: 'Raman shift (cm-1)' };
  let incompatibleRef = false;
  try { studio.applyRefMatrix(refWrongUnit); } catch { incompatibleRef = !studio.refRawMatrix; }
  const malformed = structuredClone(savedPl.payload);
  malformed.workspaces.raman.rawMatrix.spectra[0][0] = null;
  const invalidUnchanged = !await archive.openRecord({ ...savedPl, payloadSha256: await archive.sha256(JSON.stringify(malformed)), payload: malformed }) && studio.rawMatrix === main;
  const revision = await archive.saveCurrentProject('PL rev2', '', false, safeId);
  const revisionRows = await archive.store.list();
  const keepsOldRevision = revision.id !== safeId && revision.parentId === safeId && revisionRows.some(row => row.id === safeId);
  let transactionAbort = false;
  const duplicate = { ...revision, id: w.crypto.randomUUID() };
  try { await archive.store.addAll([duplicate, revision]); }
  catch { transactionAbort = !(await archive.store.list()).some(row => row.id === duplicate.id); }

  const backup = { app: 'PolarisView', type: 'polarisview_archive_bundle', schemaVersion: 10, count: 2, records: [savedPl, revision] };
  backup.integrity = await archive.sha256(JSON.stringify(backup));
  const restoredCount = await archive.importArchiveFile(new w.File([JSON.stringify(backup)], 'current.polaris-bundle.json'));
  const allCopies = await archive.store.list();
  const importedA = allCopies.find(row => row.originId === safeId);
  const importedB = allCopies.find(row => row.originId === revision.id);
  const separateCopies = restoredCount === 2 && importedA && importedB &&
    importedA.id !== safeId && importedB.parentId === importedA.id && allCopies.some(row => row.id === safeId);

  const savedX = savedPl.payload.workspaces.raman.rawMatrix.shiftAxis.slice();
  d.getElementById('ramanBtnLoadDemo').click();
  const wrongUnitData = studio.rawMatrix;
  const unitMismatch = !await archive.openRecord(savedPl, 'params_only') && studio.rawMatrix === wrongUnitData;
  const opened = await archive.openRecord(savedPl, 'full');
  const exactRoundTrip = opened && studio.nativeSpectralMode === 'pl_nm' && studio.spectralMode === 'pl_ev' &&
    studio.rawMatrix.shiftAxis.every((x, i) => x === savedX[i]) && studio.rawMatrix.spectra[0][0] === 0.0000123456789 &&
    studio.windows.length === 0 && d.getElementById('ramanChkNormalize').checked;
  const cMin = d.getElementById('ramanInputCropMin');
  const cMax = d.getElementById('ramanInputCropMax');
  cMin.value = String(studio.matrix.shiftAxis[0]);
  cMax.value = String((studio.matrix.shiftAxis[0] + studio.matrix.shiftAxis[1]) / 2);
  let cropFailsClosed = false;
  try { studio.io.getCroppedMatrixForExport(); } catch {
    cropFailsClosed = studio.io.getCroppedMatrixForExport(false).matrix.shiftAxis.length === 4;
  }
  let csvLines;
  const downloadCsv = studio.io.downloadCsv;
  studio.io.downloadCsv = lines => { csvLines = lines; };
  studio.io.exportProcessedMatrixCsv(false);
  studio.io.downloadCsv = downloadCsv;
  const exactCsv = csvLines?.[0].includes(sourceHash) &&
    Number(csvLines.at(-1).split(',')[1]) === 0.0000123456789 &&
    Number(csvLines.at(-1).split(',')[0]) === studio.matrix.shiftAxis.at(-1);
  const projectSafety = { accepted, snapshotsKeepSource, allOrNothing, incompatibleRef, invalidUnchanged,
    keepsOldRevision, transactionAbort, separateCopies, unitMismatch, exactRoundTrip, cropFailsClosed, exactCsv };

  w.workspaceRouter.setMode('single');
  const rawText = 'Angle,Y\n0,1.000000000123\n10,2\nwrong,row\n20,3';
  w.app.ingestText(rawText, 1, { fileName: 'Single-source.csv' });
  d.getElementById('angleMultiplier').value = '1';
  d.getElementById('metaSampleId').value = 'sample 01';
  w.app.switchToView('cartesian');
  const singleRecord = await archive.saveCurrentProject('Single provenance');
  w.app.ingestText('0,8\n10,9\n20,10', 1, { fileName: 'Different.csv' });
  d.getElementById('metaSampleId').value = 'stale';
  const singleOpened = await archive.openRecord(singleRecord, 'full');
  const singleRoundTrip = singleOpened && w.app.currentRawPoints[0].y === 1.000000000123 &&
    w.app.currentRawText === rawText && w.app.sourceMetadata.fileName === 'Single-source.csv' &&
    w.app.parserDiagnostics.rejectedLines === singleRecord.payload.workspaces.single.parserDiagnostics.rejectedLines &&
    w.app.analysisId === singleRecord.payload.workspaces.single.analysisId && w.app.activeView === 'cartesian' &&
    d.getElementById('metaSampleId').value === 'sample 01';

  const savedRows = await archive.store.list();
  const plText = JSON.stringify(portable);
  // Keep the single-channel file path under test independently of the new project format.
  const singleText = JSON.stringify(await archive.buildPortableRecord({
    ...singleRecord, payload: singleRecord.payload.workspaces.single, payloadSha256: await archive.sha256(JSON.stringify(singleRecord.payload.workspaces.single))
  }));
  const bundles = new w.File([JSON.stringify(backup)], 'library.polaris-bundle.json');
  const makeHandle = (name, initial) => ({
    name, text: initial, writes: 0, aborts: 0,
    async getFile() { return new w.File([this.text], this.name); },
    async requestPermission() { return 'granted'; },
    async createWritable() {
      let pending;
      return {
        write: async blob => { pending = await blob.text(); },
        close: async () => { this.text = pending; this.writes++; },
        abort: async () => { this.aborts++; }
      };
    }
  });
  const plFileHandle = makeHandle('project-from-another-folder.polaris.json', plText);
  const singleFileHandle = makeHandle('single-from-another-folder.polaris.json', singleText);
  const copyHandle = makeHandle('new-location.polaris.json', '');
  const oldConfirm = w.confirm;
  const oldOpenPicker = w.showOpenFilePicker;
  const oldSavePicker = w.showSaveFilePicker;
  const oldList = archive.store.list;
  const oldAddAll = archive.store.addAll;
  const status = () => d.getElementById('projectArchiveStatus').textContent;
  const until = async predicate => {
    for (let i = 0; i < 100; i++) {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    throw new Error('File operation did not finish: ' + status());
  };
  let confirmMessage = '';
  w.confirm = message => { confirmMessage = message; return false; };
  const previousMatrix = studio.rawMatrix;
  const previousMode = w.workspaceRouter.mode;
  const previousSingle = w.app.currentRawPoints;
  const denied = await archive.openProjectFile(validMatrixFile) === false &&
    studio.rawMatrix === previousMatrix && w.app.currentRawPoints === previousSingle &&
    w.workspaceRouter.mode === previousMode && confirmMessage.includes(previousMatrix.fileName);
  let invalidRejected = false, bundleRejected = false;
  try { await archive.openProjectFile(tamperedFile); }
  catch (error) { invalidRejected = error.message.includes('SHA-256') && studio.rawMatrix === previousMatrix; }
  try { await archive.openProjectFile(bundles); }
  catch (error) { bundleRejected = error.message.includes('导入到历史库') && studio.rawMatrix === previousMatrix; }

  let storeCalls = 0;
  archive.store.list = archive.store.addAll = async () => {
    storeCalls++;
    throw new Error('IndexedDB unavailable');
  };
  w.confirm = () => true;
  w.showOpenFilePicker = async opts => {
    if (opts.multiple) throw new Error('Opening a project must select one file.');
    return [plFileHandle];
  };
  d.getElementById('projectArchiveImportScope').value = 'windows_only';
  d.getElementById('btnOpenProjectFile').click();
  await until(() => !archive.busy && status().includes(plFileHandle.name));
  const openedOffline = storeCalls === 0 && w.workspaceRouter.mode === 'raman' && studio.rawMatrix !== previousMatrix &&
    studio.rawMatrix.shiftAxis[0] === savedX[0] && studio.windows.length === 0 &&
    studio.spectralMode === 'pl_ev' && d.getElementById('ramanChkNormalize').checked;
  d.getElementById('ramanChkNormalize').checked = false;
  d.getElementById('btnSaveProjectArchive').click();
  await until(() => !archive.busy && plFileHandle.writes === 1);
  const edited = JSON.parse(plFileHandle.text);
  const savedInPlace = edited.workspaces.raman.settings.normalize === false && edited.projectMeta.title === portable.projectMeta.title &&
    edited.projectMeta.note === portable.projectMeta.note && edited.projectMeta.recordId === portable.projectMeta.recordId;
  await archive.checkArchiveEnvelope(edited);
  await archive.saveWorkspaceFile();
  const repeatedSave = plFileHandle.writes === 2 && JSON.parse(plFileHandle.text).projectMeta.recordId === edited.projectMeta.recordId;
  plFileHandle.text += ' ';
  let externalPreserved = false;
  try { await archive.saveWorkspaceFile(); }
  catch (error) { externalPreserved = error.message.includes('外部修改') && plFileHandle.text.endsWith(' ') && plFileHandle.writes === 2; }
  w.showSaveFilePicker = async () => copyHandle;
  d.getElementById('btnSaveProjectAs').click();
  await until(() => !archive.busy && copyHandle.writes === 1);
  const newCopy = JSON.parse(copyHandle.text);
  const copied = newCopy.projectMeta.recordId !== edited.projectMeta.recordId && newCopy.projectMeta.parentId === edited.projectMeta.recordId &&
    plFileHandle.writes === 2 && copyHandle.name === archive.getFileProject('raman').name;
  const originalStream = copyHandle.createWritable;
  copyHandle.createWritable = async function () {
    const stream = await originalStream.call(this);
    const bufferWrite = stream.write;
    stream.write = async blob => {
      await bufferWrite(blob);
      this.text += 'external concurrent edit';
    };
    return stream;
  };
  let concurrentEditPreserved = false;
  try { await archive.saveWorkspaceFile(); }
  catch (error) {
    concurrentEditPreserved = error.message.includes('外部修改') && copyHandle.text.endsWith('external concurrent edit') &&
      copyHandle.writes === 1 && copyHandle.aborts === 1;
  }
  copyHandle.createWritable = originalStream;
  w.showOpenFilePicker = async () => { throw new w.DOMException('Cancelled', 'AbortError'); };
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'o', ctrlKey: true, cancelable: true }));
  await until(() => !archive.busy && status().includes('已取消打开'));
  const cancelPicker = archive.getFileProject('raman').handle === copyHandle;
  w.showSaveFilePicker = async () => { throw new w.DOMException('Cancelled', 'AbortError'); };
  const cancelSaveAs = await archive.saveWorkspaceFile({ saveAs: true }) === false &&
    archive.getFileProject('raman').handle === copyHandle && copyHandle.writes === 1;

  const fallbackInput = d.getElementById('projectOpenFileInput');
  w.showOpenFilePicker = undefined;
  let chooserInvoked = false;
  const originalClick = fallbackInput.click;
  fallbackInput.click = () => { chooserInvoked = true; };
  d.getElementById('btnOpenProjectFile').click();
  fallbackInput.click = originalClick;
  const transfer = new w.DataTransfer();
  transfer.items.add(await singleFileHandle.getFile());
  fallbackInput.files = transfer.files;
  fallbackInput.dispatchEvent(new w.Event('change', { bubbles: true }));
  await until(() => !archive.busy && status().includes(singleFileHandle.name));
  const fallbackOpened = chooserInvoked && !fallbackInput.value && w.workspaceRouter.mode === 'single' &&
    w.app.currentRawText === rawText && archive.getFileProject('single').handle === null &&
    archive.getFileProject('raman').handle === copyHandle;

  archive.store.list = oldList;
  archive.store.addAll = oldAddAll;
  const noHistoryWrites = storeCalls === 0 && (await archive.store.list()).length === savedRows.length;
  d.getElementById('btnOpenProjectArchive').click();
  let archiveChooserInvoked = false;
  fallbackInput.click = () => { archiveChooserInvoked = true; };
  d.getElementById('btnArchiveOpenFile').click();
  fallbackInput.click = originalClick;
  const filesForArchive = new w.DataTransfer();
  filesForArchive.items.add(validMatrixFile);
  const archiveInput = d.getElementById('projectArchiveFileInput');
  archiveInput.files = filesForArchive.files;
  const singleBeforeArchive = w.app.currentRawPoints;
  archiveInput.dispatchEvent(new w.Event('change', { bubbles: true }));
  await until(() => !archive.busy && status().includes('已导入历史库'));
  const archiveOnly = archiveChooserInvoked && (await archive.store.list()).length === savedRows.length + 1 &&
    w.app.currentRawPoints === singleBeforeArchive && w.workspaceRouter.mode === 'single';
  d.getElementById('btnCloseProjectArchive').click();

  w.confirm = oldConfirm;
  w.showOpenFilePicker = oldOpenPicker;
  w.showSaveFilePicker = oldSavePicker;
  const portableFileFlow = { denied, invalidRejected, bundleRejected, openedOffline, savedInPlace,
    repeatedSave, externalPreserved, copied, concurrentEditPreserved, cancelPicker, cancelSaveAs, fallbackOpened,
    noHistoryWrites, archiveOnly };

  w.workspaceRouter.setMode('raman');
  const shiftFile = new w.File([
    '-2008.26\t486\t483\n-1994.30\t488\t489\n0\t1200\t1520\n6000\t525\t530\n9813.99\t491\t497'
  ], 'PL_LP_2L_ReS2_Center  90 Deg.txt');
  const autoShift = d.getElementById('ramanAutoPlShift');
  const excitation = d.getElementById('ramanPlExcitationNm');
  const previousRaw = studio.rawMatrix;
  const blockedOff = !await studio.loadFiles([shiftFile]) && studio.rawMatrix === previousRaw &&
    d.getElementById('ramanToast').textContent.includes('自动换算');
  autoShift.checked = true;
  excitation.value = '1100';
  const blockedInvalid = !await studio.loadFiles([shiftFile]) && studio.rawMatrix === previousRaw;
  excitation.value = '532.047607421875';
  const axisOpened = await studio.loadFiles([shiftFile]);
  const stored = studio.io.buildSnapshotPayload();
  const importCorrect = axisOpened && studio.nativeSpectralMode === 'pl_shift_cm' && studio.spectralMode === 'pl_ev' &&
    studio.rawMatrix.shiftAxis[0] === -2008.26 && studio.rawMatrix.spectra[0][0] === 486 &&
    studio.matrix.spectra[0][0] === 491 && Math.abs(studio.matrix.shiftAxis.at(-1) - 2.579314) < 1e-6 &&
    stored.schemaVersion === 10 && stored.rawMatrix.plShiftConversion.excitationNm === 532.047607421875 &&
    studio.io.buildExportProvenance().main.plShiftConversion.sourceUnit === 'cm-1';
  const refOpened = await studio.loadFiles([shiftFile], true);
  const refRoundTrip = refOpened && studio.refMatrix.spectra[0][0] === 491 &&
    studio.io.buildSnapshotPayload().refNativeSpectralMode === 'pl_shift_cm';
  const savedFromShift = await archive.saveCurrentProject('PL relative axis');
  autoShift.checked = false;
  excitation.value = '633';
  d.getElementById('ramanBtnLoadDemo').click();
  const openedShiftArchive = await archive.openRecord(savedFromShift, 'full');
  const archiveIndependent = openedShiftArchive && studio.rawMatrix.plShiftConversion.excitationNm === 532.047607421875 &&
    studio.refMatrix.spectra[0][0] === 491 && studio.matrix.spectra[0].at(-1) === 486;
  d.getElementById('ramanBtnConvertPlAxis').click();
  const switchNm = studio.spectralMode === 'pl_nm' && studio.matrix.shiftAxis[0] > 480 &&
    studio.matrix.spectra[0][0] === 486 && studio.refMatrix.spectra[0][0] === 486;
  autoShift.checked = true;
  const waveOpened = await studio.loadFiles([highPrecision]);
  const nativeWavelength = waveOpened && studio.nativeSpectralMode === 'pl_nm' && !studio.rawMatrix.plShiftConversion;
  const plShiftChecks = { blockedOff, blockedInvalid, importCorrect, refRoundTrip, archiveIndependent, switchNm, nativeWavelength };

  document.getElementById('result').textContent = JSON.stringify({
    errors,
    hwpVisible,
    sidebarHiddenInHwp,
    opticsNavigationStable,
    hwpCanvasOk,
    poincareVisible,
    poincareCanvasOk,
    poincareDockSynced,
    syncedBackToHwp,
    hwpTransferOffered,
    hwpTransferNotice,
    hwpSentToSingle,
    opticsVisible,
    opticsCanvasCount: opticsCanvases.length,
    opticsCanvasOk,
    darkThemeApplied,
    singleSidebarVisible,
    ramanVisible,
    ramanBaselineCompareOk,
    intensityZoomChecks,
    intensityDiagnostics: { fullY, targetY, fittedY, yAfterDraw, beforeFitX, weakRange, heatmapAxes },
    ramanHeatmapOk,
    projectArchiveOk,
    projectSafety,
    singleRoundTrip,
    portableFileFlow,
    plShiftChecks,
    confirmationOffered,
    cancelledWithoutReplacement,
    ramanSentToOverlay,
    singleCalibratedCsvOk,
    singleComparePinOk,
    linkedKnowledge,
    linkedTools,
    toolsSiQuickOk,
    toolsDispersionFwhmOk,
    analysisRetained,
    manualNavLinks,
    manualSectionToggled,
    manualSearchOk,
    manualThemeToggled: themeBefore !== themeAfter,
    manualSpectralLinkOk,
    spectraLabExists,
    spectraLabSvgOk,
    spectraLabCalcOk,
    spectraLabShiftBlue,
    spectraLabMarkersOk,
    deepOpticsVisible,
    deepOpticsCanvasOk
  });
  await fetch('/__test-result', { method: 'POST', body: document.getElementById('result').textContent });
  } catch (err) {
    document.getElementById('result').textContent = JSON.stringify({ errors: ['fatal:' + (err && err.stack ? err.stack : String(err))] });
    await fetch('/__test-result', { method: 'POST', body: document.getElementById('result').textContent });
  }
})();
</script>`;

let reportResult;
const resultPromise = new Promise(resolve => { reportResult = resolve; });
const server = createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath === '/__test-result' && req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      res.writeHead(204);
      res.end();
      reportResult(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      return;
    }
    if (urlPath === '/__runner.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(runner);
      return;
    }
    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '');
    const filePath = path.resolve('.', rel);
    if (!filePath.startsWith(path.resolve('.'))) {
      res.writeHead(403); res.end(); return;
    }
    const data = await readFile(filePath);
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404); res.end();
  }
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();

let stderr = '';
const chrome = spawn(candidate, [
  '--headless=new', '--disable-gpu',
  ...(process.env.POLARISVIEW_TEST_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-breakpad'] : []),
  '--window-size=1400,960',
  '--remote-debugging-pipe',
  '--incognito',
  'http://127.0.0.1:' + port + '/__runner.html'
], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
chrome.stderr.on('data', d => stderr += d);
let deadline;
let res;
try {
  res = await Promise.race([
    resultPromise,
    new Promise((_, reject) => {
      chrome.once('error', reject);
      chrome.once('close', code => reject(new Error('Browser exited ' + code + ': ' + stderr)));
      deadline = setTimeout(() => reject(new Error('Timed out waiting for module smoke result: ' + stderr)), 45000);
    })
  ]);
} finally {
  clearTimeout(deadline);
  chrome.kill();
  server.close();
}
assert.deepEqual(res.errors, [], `Runtime errors: ${res.errors.join('; ')}`);
assert.equal(res.hwpVisible, true);
assert.equal(res.sidebarHiddenInHwp, true);
assert.equal(res.hwpCanvasOk, true);
assert.equal(res.poincareVisible, true);
assert.equal(res.poincareCanvasOk, true);
assert.equal(res.poincareDockSynced, true);
assert.equal(res.syncedBackToHwp, true, JSON.stringify(res));
assert.equal(res.hwpSentToSingle, true);
assert.equal(res.opticsVisible, true);
assert.equal(res.opticsNavigationStable, true);
assert.equal(res.opticsCanvasOk, true);
assert.equal(res.darkThemeApplied, true);
assert.equal(res.singleSidebarVisible, true);
assert.equal(res.ramanVisible, true);
assert.equal(res.ramanBaselineCompareOk, true);
assert.ok(Object.values(res.intensityZoomChecks).every(Boolean), JSON.stringify({ ...res.intensityZoomChecks, ...res.intensityDiagnostics }));
assert.equal(res.ramanHeatmapOk, true);
assert.equal(res.projectArchiveOk, true);
assert.ok(Object.values(res.projectSafety).every(Boolean), JSON.stringify(res.projectSafety));
assert.equal(res.singleRoundTrip, true);
assert.ok(Object.values(res.portableFileFlow).every(Boolean), JSON.stringify(res.portableFileFlow));
assert.ok(Object.values(res.plShiftChecks).every(Boolean), JSON.stringify(res.plShiftChecks));
assert.equal(res.confirmationOffered, true);
assert.equal(res.cancelledWithoutReplacement, true);
assert.equal(res.ramanSentToOverlay, true);
assert.equal(res.singleCalibratedCsvOk, true);
assert.equal(res.singleComparePinOk, true);
assert.equal(res.linkedKnowledge, true, JSON.stringify(res));
assert.equal(res.linkedTools, true);
assert.equal(res.toolsSiQuickOk, true);
assert.equal(res.toolsDispersionFwhmOk, true);
assert.equal(res.analysisRetained, true);
assert.equal(res.manualNavLinks, 6);
assert.equal(res.manualSectionToggled, true);
assert.equal(res.manualSearchOk, true);
assert.equal(res.manualThemeToggled, true, `Theme did not toggle: ${JSON.stringify(res)}`);
assert.equal(res.manualSpectralLinkOk, true);
assert.equal(res.spectraLabExists, true);
assert.equal(res.spectraLabSvgOk, true);
assert.equal(res.spectraLabCalcOk, true, `SpectraLab calc mismatch: ${JSON.stringify(res)}`);
assert.equal(res.spectraLabShiftBlue, true);
assert.equal(res.spectraLabMarkersOk, true);
assert.equal(res.deepOpticsVisible, true);
assert.equal(res.deepOpticsCanvasOk, true);

console.log(`PASS modules-smoke: 7 workspaces, 2D heatmap, SpectraLab markers, multi-batch compare, dispersion/FWHM, 36-section KB, real IndexedDB transactions, SHA-256, scoped recovery, CSV precision, Raman/PL and single-channel round-trips, offline open/save/copy and external-edit guards`);
