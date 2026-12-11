import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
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
  : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];

let candidate = '';
for (const c of [process.env.POLARISVIEW_BROWSER_PATH, ...candidates].filter(Boolean)) {
  try { await readFile(c); candidate = c; break; } catch {}
}
if (!candidate) throw new Error('Chrome/Chromium executable not found.');

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };

const runner = String.raw`<!doctype html><meta charset="utf-8"><title>RUNNING</title>
<style>iframe{width:1360px;height:900px;border:0}</style>
<iframe id="app" src="/index.html"></iframe>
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
  d.getElementById('btnWorkspaceHwpSim').click();
  await new Promise(r => setTimeout(r, 150));
  const hwpVisible = getComputedStyle(d.getElementById('hwpSimStage')).display !== 'none';
  const sidebarHiddenInHwp = getComputedStyle(d.getElementById('appSidebar')).display === 'none';
  const hwpPolar = d.getElementById('polarCanvas');
  const hwpCanvasOk = Boolean(hwpPolar && hwpPolar.width > 0 && hwpPolar.height > 0);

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
  const dispSel = d.getElementById('ramanSelectSpectrumDisplay');
  let ramanHeatmapOk = false;
  if (dispSel) {
    dispSel.value = 'heatmap';
    dispSel.dispatchEvent(new w.Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 80));
    const hmSeries = w.ramanStudio.spectrumChart?.getOption?.()?.series || [];
    ramanHeatmapOk = hmSeries.some(s => s.type === 'heatmap') && (hmSeries[0]?.data?.length || 0) > 100;
    dispSel.value = 'mean';
    dispSel.dispatchEvent(new w.Event('change', { bubbles: true }));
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
  const spectraLabCalcOk = Math.abs(slEvVal - 1.9016) < 0.005 && Math.abs(slRamanVal - 3459.57) < 0.5;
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

  document.getElementById('result').textContent = JSON.stringify({
    errors,
    hwpVisible,
    sidebarHiddenInHwp,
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
    ramanHeatmapOk,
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
  document.title = 'DONE';
  } catch (err) {
    document.getElementById('result').textContent = JSON.stringify({ errors: ['fatal:' + (err && err.stack ? err.stack : String(err))] });
    document.title = 'DONE';
  }
})();
</script>`;

const server = createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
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

let stdout = '', stderr = '';
const chrome = spawn(candidate, [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--window-size=1400,960',
  '--virtual-time-budget=8000',
  '--dump-dom',
  `http://127.0.0.1:${port}/__runner.html`
]);
chrome.stdout.on('data', d => stdout += d);
chrome.stderr.on('data', d => stderr += d);
const exitCode = await new Promise((resolve, reject) => { chrome.on('error', reject); chrome.on('close', resolve); });
server.close();
assert.equal(exitCode, 0, stderr);

const match = stdout.match(/<pre id="result">([^<]+)<\/pre>/);
assert.ok(match, 'Module smoke result not found in DOM');
const res = JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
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
assert.equal(res.opticsCanvasOk, true);
assert.equal(res.darkThemeApplied, true);
assert.equal(res.singleSidebarVisible, true);
assert.equal(res.ramanVisible, true);
assert.equal(res.ramanBaselineCompareOk, true);
assert.equal(res.ramanHeatmapOk, true);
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

console.log(`PASS modules-smoke: 8 workspaces, 2D heatmap, SpectraLab markers, multi-batch compare, dispersion/FWHM, 36-section KB & preserved analysis`);
