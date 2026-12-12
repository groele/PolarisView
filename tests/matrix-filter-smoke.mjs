import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(process.cwd());
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8'
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const filePath = path.resolve(ROOT, '.' + (urlPath === '/' ? '/index.html' : urlPath));
  const relativePath = path.relative(ROOT, filePath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404); res.end('Not Found'); return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { port: httpPort } = server.address();
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-matrix-smoke-'));
const chromeBin = [
  process.env.POLARISVIEW_BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean).find(p => fs.existsSync(p));
assert.ok(chromeBin, 'Chrome or Edge binary not found');

const chrome = spawn(chromeBin, [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--remote-debugging-port=0',
  ...(process.env.POLARISVIEW_TEST_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-breakpad'] : []),
  `--user-data-dir=${userDataDir}`,
  '--window-size=1440,960',
  `http://127.0.0.1:${httpPort}/index.html`
], { stdio: 'ignore' });

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

try {
  let target = null;
  for (let i = 0; i < 40; i++) {
    try {
      const cdpPort = Number(fs.readFileSync(path.join(userDataDir, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0]);
      const list = await getJson(`http://127.0.0.1:${cdpPort}/json/list`);
      target = list.find(t => t.type === 'page' && t.url.includes('index.html'));
      if (target) break;
    } catch {}
    await new Promise(r => setTimeout(r, 200));
  }
  assert.ok(target, 'PolarisView page target not found');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let cid = 1;
  const pending = new Map();
  const errors = [];
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.rej(new Error(msg.error.message)); else p.res(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push('EXCEPTION: ' + (msg.params.exceptionDetails.text || ''));
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push('CONSOLE_ERROR: ' + msg.params.args.map(a => a.value || a.description).join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = cid++;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Runtime.enable');
  await new Promise(r => setTimeout(r, 500));

  const evalJs = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('Eval error: ' + JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };

  const result = await evalJs(`(async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    for (let i = 0; i < 40; i++) {
      if (window.workspaceRouter?.links?.length) break;
      await sleep(100);
    }
    const btn = document.getElementById('btnWorkspaceMatrix');
    if (!btn) throw new Error('btnWorkspaceMatrix missing');
    btn.click();
    const frame = document.querySelector('#matrixFilterStage iframe');
    for (let i = 0; i < 60; i++) {
      if (frame.contentWindow?.MatrixFilter?.app?.ready) break;
      await sleep(100);
    }
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!win?.MatrixFilter?.app) {
      throw new Error('MatrixFilter failed to load: src=' + frame.getAttribute('src') + ' mode=' + window.workspaceRouter?.mode + ' keys=' + Object.keys(win?.MatrixFilter || {}).join(','));
    }

    win.localStorage.clear();
    const emptyIsClear = !doc.getElementById('matrixWelcome').hidden && !doc.getElementById('matrixImport').hidden &&
      doc.getElementById('matrixParametersPanel').hidden && doc.getElementById('matrixResult').hidden &&
      doc.getElementById('canvasRaw').getBoundingClientRect().height === 0;
    doc.getElementById('btnDemo').click();
    await sleep(300);
    const demoDims = doc.getElementById('kpiDims').textContent;

    // Scrolling to the last processing control must keep the graph in view.
    const parameters = doc.getElementById('matrixParameters');
    const stage = doc.getElementById('matrixPreview');
    const rawCanvas = doc.getElementById('canvasRaw');
    const lastControl = doc.getElementById('sgOrder');
    const rawTopBefore = rawCanvas.getBoundingClientRect().top;
    lastControl.scrollIntoView({ block: 'end' });
    const rawRect = rawCanvas.getBoundingClientRect();
    const lastRect = lastControl.getBoundingClientRect();
    const parametersKeepPreview = parameters.scrollTop > 0 && win.scrollY === 0 &&
      rawRect.top === rawTopBefore && rawRect.bottom <= win.innerHeight &&
      lastRect.top >= parameters.getBoundingClientRect().top && lastRect.bottom <= win.innerHeight;
    const parametersPosition = parameters.scrollTop;
    const slice = doc.getElementById('canvasSlice');
    slice.scrollIntoView({ block: 'end' });
    const sliceTopBefore = slice.getBoundingClientRect().top;
    const parametersKeepSlice = stage.scrollTop > 0 && parameters.scrollTop === parametersPosition &&
      sliceTopBefore >= stage.getBoundingClientRect().top && slice.getBoundingClientRect().bottom <= win.innerHeight;
    parameters.scrollTop = 0;
    const sliceStaysInView = slice.getBoundingClientRect().top === sliceTopBefore;
    stage.scrollTop = 0;

    const rawPreview = doc.getElementById('previewWrap');
    rawPreview.querySelector('summary').click();
    const rawTableInPreview = stage.contains(rawPreview) && rawPreview.open &&
      doc.querySelector('#previewTable td.xcol')?.getBoundingClientRect().height > 0;
    rawPreview.open = false;

    const frameStyle = frame.style.cssText;
    frame.style.width = '390px';
    await sleep(100);
    const layout = doc.getElementById('matrixWorkspace');
    doc.getElementById('btnMatrixParameters').click();
    const narrowParams = doc.activeElement === parameters && layout.scrollTop > 0;
    doc.getElementById('btnMatrixPreview').click();
    const narrowPreview = win.innerWidth === 390 && doc.body.scrollWidth <= win.innerWidth && narrowParams && doc.activeElement === stage &&
      layout.scrollTop === 0 && stage.getBoundingClientRect().top >= 0;
    frame.style.cssText = frameStyle;
    await sleep(100);

    // 1. Verify data-driven X axis stepper never goes to -1
    const xMaxEl = doc.getElementById('viewXMax');
    const dnBtn = xMaxEl.parentNode.querySelector('.axis-spin button:last-child');
    dnBtn.click();
    const xMaxAfterDown = Number(xMaxEl.value);

    const xMinEl = doc.getElementById('viewXMin');
    xMinEl.value = '-50';
    xMinEl.dispatchEvent(new Event('change', { bubbles: true }));
    const xMinClamped = Number(xMinEl.value);
    doc.getElementById('btnResetXYZ').click();

    // 1b. Verify X-axis unit conversion (cm^-1 @ 532nm -> eV and -> nm)
    doc.getElementById('xUnitOut').value = 'ev';
    doc.getElementById('xUnitOut').dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(50);
    const evRange = [
      Number(win.MatrixFilter.app.state.x[0].toFixed(4)),
      Number(win.MatrixFilter.app.state.x[win.MatrixFilter.app.state.x.length - 1].toFixed(4)),
      win.MatrixFilter.app.state.headerRows[0][0]
    ];
    doc.getElementById('xUnitOut').value = 'same';
    doc.getElementById('xUnitOut').dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(50);

    // 2. Verify all 13 baseline modes (off + 8 curves + 4 scalar modes)
    const bgSel = doc.getElementById('bgMode');
    const bgResults = {};
    for (const opt of Array.from(bgSel.options)) {
      bgSel.value = opt.value;
      bgSel.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(35);
      const st = win.MatrixFilter.app.state;
      const sample = st.Yfilt[0]?.[100];
      bgResults[opt.value] = {
        finite: Number.isFinite(sample),
        hasBase: st.Ybase[0] !== null,
        filtLabel: doc.getElementById('filtRangeLabel').textContent
      };
    }

    // 3. Verify all 14 smoothing options (13 algorithms + none)
    bgSel.value = 'asls';
    bgSel.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(35);
    const smSel = doc.getElementById('smoothType');
    const smResults = {};
    for (const opt of Array.from(smSel.options)) {
      smSel.value = opt.value;
      smSel.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(35);
      smResults[opt.value] = doc.getElementById('kpiRms').textContent;
    }

    // 4. Verify residual 2D map toggle & Y-profile 1D slice mode
    doc.getElementById('btnRightModeResid').click();
    await sleep(60);
    const residLabel = doc.getElementById('filtRangeLabel').textContent;
    doc.getElementById('btnRightModeFilt').click();
    await sleep(60);

    doc.getElementById('btnSliceModeY').click();
    await sleep(60);
    const sliceModeYActive = win.MatrixFilter.app.state.sliceMode === 'y';
    doc.getElementById('btnSliceModeX').click();

    // 4b. Verify expanded colormaps, Enhance Contrast toggle on/off, and host top-bar Export menu
    const cmapSel = doc.getElementById('colormapSelect');
    const cmapCount = cmapSel.options.length;
    cmapSel.value = 'magma';
    cmapSel.dispatchEvent(new Event('change', { bubbles: true }));
    const magmaApplied = win.MatrixFilter.app.state.heatmapFrame?.plots?.raw?.cmap === 'magma';
    cmapSel.value = 'viridis';
    cmapSel.dispatchEvent(new Event('change', { bubbles: true }));

    const zBtn = doc.getElementById('btnZPercentile');
    const rangeBeforeContrast = doc.getElementById('filtRangeLabel').textContent;
    zBtn.click();
    const contrastOn = zBtn.getAttribute('aria-pressed') === 'true' &&
      doc.getElementById('viewZMin').value !== '' &&
      doc.getElementById('filtRangeLabel').textContent !== rangeBeforeContrast;
    zBtn.click();
    const contrastOff = zBtn.getAttribute('aria-pressed') === 'false' &&
      doc.getElementById('viewZMin').value === '' &&
      doc.getElementById('viewZMax').value === '' &&
      doc.getElementById('filtRangeLabel').textContent === rangeBeforeContrast;

    const hostExports = document.getElementById('workspaceExports');
    const hostMatrixExportsOk = !hostExports.hidden && !hostExports.inert &&
      !document.getElementById('matrixBtnExportXlsx').disabled &&
      !document.getElementById('matrixBtnExportCsv').disabled &&
      !document.getElementById('matrixBtnExportPng').disabled;

    // 5. Verify dark theme sync from PolarisView shell
    document.getElementById('themeToggle').click();
    await sleep(100);
    const iframeTheme = doc.documentElement.dataset.theme;
    document.getElementById('themeToggle').click();

    // 6. Verify canvases have rendered pixels
    const cRaw = doc.getElementById('canvasRaw');
    const cFilt = doc.getElementById('canvasFilt');
    const cSlice = doc.getElementById('canvasSlice');
    const hasPx = c => c.getContext('2d').getImageData(Math.floor(c.width/2), Math.floor(c.height/2), 10, 10).data.some(v => v > 0);
    const canvasesOk = hasPx(cRaw) && hasPx(cFilt) && hasPx(cSlice);

    // 7. Verify Matrix -> Single Channel linkage
    const confirmIfOpen = async () => {
      await sleep(60);
      const dlg = document.getElementById('workspaceTransferDialog');
      if (dlg?.open) dlg.querySelector('button[value="apply"]')?.click();
      await sleep(120);
    };
    doc.getElementById('btnSendToSingle').click();
    await confirmIfOpen();
    const singleMode = window.workspaceRouter.mode;
    const singlePts = window.app?.currentRawPoints?.length || 0;

    // 8. Verify Matrix -> Raman / PL linkage
    document.getElementById('btnWorkspaceMatrix').click();
    await sleep(80);
    doc.getElementById('btnSendToRaman').click();
    await confirmIfOpen();
    const ramanMode = window.workspaceRouter.mode;
    const ramanRows = window.ramanStudio?.matrix?.rowCount || window.ramanApp?.matrix?.rowCount || 0;

    // 9. Verify Raman / PL (3-cycle demo with Group_1/2/3/Groups_Mean_Matrix) -> Matrix Group pills linkage
    document.getElementById('ramanBtnLoadDemo').click();
    await sleep(250);
    document.getElementById('ramanBtnSendToMatrix').click();
    await confirmIfOpen();
    await sleep(150);
    const backToMatrixMode = window.workspaceRouter.mode;
    const receivedStatus = doc.getElementById('fileStatus').textContent;
    const groupTabsVisible = doc.getElementById('groupTabsBar').style.display !== 'none';
    const groupPills = Array.from(doc.querySelectorAll('#groupTabsList .group-pill')).map(b => b.dataset.sheet);
    // Switch to Groups_Mean_Matrix pill
    const meanBtn = doc.querySelector('#groupTabsList .group-pill[data-sheet="Groups_Mean_Matrix"]');
    if (meanBtn) meanBtn.click();
    await sleep(120);
    const activeGroupAfterClick = win.MatrixFilter.app.state.activeSheetName;

    // 10. Verify direct Pull from Raman / PL button (#btnPullFromRaman)
    document.getElementById('btnWorkspaceRaman').click();
    await sleep(100);
    document.getElementById('ramanBtnLoadPlDemo').click();
    await sleep(250);
    document.getElementById('btnWorkspaceMatrix').click();
    await sleep(150);
    const pullBtn = doc.getElementById('btnPullFromRaman');
    const pullBtnEnabled = !pullBtn.disabled;
    pullBtn.click();
    await confirmIfOpen();
    await sleep(180);
    const pulledPlFile = win.MatrixFilter.app.state.fileName;
    const pulledPlGroups = win.MatrixFilter.app.state.groupSheetNames;
    const st = win.MatrixFilter.app.state;
    const batchDownloads = [];
    const originalDownload = win.MatrixFilter.io.downloadBlob;
    win.MatrixFilter.io.downloadBlob = blob => batchDownloads.push(blob);
    await win.MatrixFilter.app.exportAllGroupsXlsx();
    const batchBook = batchDownloads.length && await win.MatrixFilter.io.parseXlsxWorkbook(await batchDownloads[0].arrayBuffer());
    const groupExportVerified = Boolean(batchBook && pulledPlGroups.every(name => batchBook.sheetNames.includes(name)));
    const interrupted = win.MatrixFilter.app.exportAllGroupsXlsx();
    win.MatrixFilter.app.loadDemoData();
    await interrupted;
    const batchCancelled = batchDownloads.length === 1;
    win.MatrixFilter.io.downloadBlob = originalDownload;
    await sleep(150);
    const upload = async (fileName, text) => {
      const input = doc.getElementById('fileInput');
      const files = new win.DataTransfer();
      files.items.add(new win.File([text], fileName, { type: 'text/plain' }));
      input.files = files.files;
      input.dispatchEvent(new win.Event('change'));
      await sleep(180);
    };
    const precise = 1.23456789e-8;
    doc.getElementById('outlierMethod').value = 'none';
    doc.getElementById('bgMode').value = 'off';
    doc.getElementById('smoothType').value = 'none';
    await upload('样片.A  90 Deg.txt', '1.501234567,1.23456789e-8,2\\n1.502234567,3,4\\n1.503234567,5,6');
    const unitPending = doc.getElementById('xUnitIn').value === 'unknown' && doc.getElementById('btnExportCsv').disabled;
    doc.getElementById('xUnitIn').value = 'ev';
    doc.getElementById('xUnitIn').dispatchEvent(new win.Event('change'));
    await sleep(180);
    const noFalseAngle = doc.getElementById('btnSendToSingle').disabled && st.x.length === 3;
    const exported = [];
    const download = win.MatrixFilter.io.downloadBlob;
    win.MatrixFilter.io.downloadBlob = (blob, name) => exported.push({ blob, name });
    doc.getElementById('btnExportCsv').click();
    doc.getElementById('btnExportXlsx').click();
    const csv = await exported[0].blob.text();
    const xlsxBuf = await exported[1].blob.arrayBuffer();
    const xlsxText = new TextDecoder('latin1').decode(new Uint8Array(xlsxBuf));
    const wb = await win.MatrixFilter.io.parseXlsxWorkbook(xlsxBuf);
    const paramsRows = wb.readSheetRows('Processing_Params');
    const xlsxStyledAndDescribed = xlsxText.includes('xl/styles.xml') &&
      wb.sheetNames[0] === 'Processing_Params' &&
      paramsRows.some(r => r[0] === 'Processing_Status' && String(r[1]).includes('已处理')) &&
      paramsRows.some(r => r[0] === 'Processing_Summary' && String(r[1]).includes('平滑滤波'));
    const precisionKept = csv.includes(String(precise)) && wb.readSheetRows('Filtered_Data')[1][1] === precise;
    const namesMatch = exported[0].name === '样片.A  90 Deg_filtered.csv' && exported[1].name === '样片.A  90 Deg_filtered.xlsx';
    doc.getElementById('smoothType').value = 'sgolay';
    doc.getElementById('btnExportCsv').click();
    const rejectsStaleExport = exported.length === 2;
    doc.getElementById('smoothType').value = 'none';
    await upload('坏文件.csv', 'not a matrix');
    const badImportPreserved = st.fileName === '样片.A  90 Deg.txt' && st.Yfilt[0][0] === precise &&
      doc.getElementById('fileStatus').textContent.includes('解析失败');
    win.MatrixFilter.io.downloadBlob = download;
    doc.getElementById('btnSendToRaman').click();
    await confirmIfOpen();
    const transferPrecision = window.ramanStudio.rawMatrix.spectra[0][0] === precise &&
      window.ramanStudio.rawMatrix.shiftAxis[0] === 1.501234567 &&
      window.ramanStudio.rawMatrix.provenance.sourceFileName === '样片.A  90 Deg.txt' &&
      window.ramanStudio.rawMatrix.provenance.sources[0].sha256?.length === 64;

    document.getElementById('btnWorkspaceMatrix').click();
    win.MatrixFilter.app.acceptExternalMatrix({
      fileName: 'nonuniform.csv', spectralMode: 'pl_ev',
      rows: [['Photon_Energy (eV)', 'S1', 'S2', 'S3'], ['Angle_deg', 90, 30, 60],
        [1, 1e-8, -2e-8, null], [1.1, 2e-8, 1e-8, 1e-8], [2, 3e-8, 2e-8, null], [3, 4e-8, 3e-8, null]]
    });
    await sleep(160);
    const mesh = st.plotRects.raw.xAxis;
    const plottedPhysicalX = mesh.physical && Math.abs(mesh.centers[1] - .05) < 1e-12 && mesh.order[mesh.locate(.05)] === 1;
    const tinyLabels = doc.getElementById('rawRangeLabel').textContent.includes('e-8') && st.angleLabels;
    doc.getElementById('chkLogScale').click();
    const rejectsSignedLog = !doc.getElementById('chkLogScale').checked && doc.getElementById('axisMsg').textContent.includes('正');
    doc.getElementById('btnRightModeResid').click();
    const residualBounds = st.heatmapFrame.plots.filt.bounds;
    const residualCorrect = residualBounds[0] === -residualBounds[1] && st.heatmapFrame.plots.filt.cmap === 'residual' &&
      !st.heatmapFrame.plots.filt.useLog && Number.isNaN(st.Yresid[2][0]);
    const preview = st.viewSelection;
    const viewXMin = doc.getElementById('viewXMin');
    viewXMin.value = '1.2';
    doc.getElementById('viewXMax').value = '1.3';
    viewXMin.dispatchEvent(new win.Event('input'));
    const rejectsEmptyView = st.viewSelection === preview && Boolean(st.viewError) &&
      doc.getElementById('btnExportPng').disabled && !doc.getElementById('btnExportCsv').disabled;
    doc.getElementById('btnResetXYZ').click();
    const validViewRestored = !st.viewError && !doc.getElementById('btnExportPng').disabled;
    const auto = doc.getElementById('chkAutoRun');
    auto.checked = false;
    const scalar = doc.getElementById('outlierMethod');
    scalar.value = 'hampel';
    scalar.dispatchEvent(new win.Event('change'));
    const pendingKeepsResult = doc.getElementById('matrixPhase').dataset.phase === 'pending' &&
      !doc.getElementById('matrixResult').hidden && doc.getElementById('btnExportCsv').disabled;
    scalar.value = 'none';
    doc.getElementById('btnRun').click();
    await sleep(120);
    const readyAfterRun = doc.getElementById('matrixPhase').dataset.phase === 'ready' && !doc.getElementById('btnExportCsv').disabled;

    const app = win.MatrixFilter.app;
    const run = async () => {
      app.runProcessing();
      await sleep(100);
    };
    await upload('descending.csv', 'X (nm),A,B\\nAngle_deg,0,90\\n505,50,5\\n504,40,4\\n503,,3\\n502,20,2\\n501,10,1');
    doc.getElementById('sortAsc').value = '0';
    await run();
    const gapKept = Number.isNaN(st.Yfilt[0][2]) && st.quality.retained === 1;
    for (const policy of ['linear', 'pchip']) {
      doc.getElementById('missingPolicy').value = policy;
      await run();
      if (st.Yfilt[0][2] !== 30 || st.quality.filled !== 1) throw new Error('Descending interpolation: ' + policy);
    }
    doc.getElementById('btnPinSlice').click();
    const pinCreated = st.pinnedCols.length === 1;
    await upload('ragged.csv', 'X (eV),A\\n1.123456,1\\n1.2,2,20\\n1.3,3,30\\n1.4,4,40\\n1.987654,5,50');
    const pinsReset = pinCreated && !st.pinnedCols.length;
    doc.getElementById('chkCropX').checked = true;
    doc.getElementById('btnCropFull').click();
    await run();
    const fullPrecisionCrop = st.x.length === 5 && st.x[0] === 1.123456 && st.x[4] === 1.987654;
    const raggedPreserved = st.Yfilt.length === 2 && Number.isNaN(st.Yfilt[1][0]) && st.Yfilt[1][4] === 50;
    win.MatrixFilter.io.downloadBlob = (blob, name) => exported.push({ blob, name });
    doc.getElementById('btnExportXlsx').click();
    const gapBook = await win.MatrixFilter.io.parseXlsxWorkbook(await exported.at(-1).blob.arrayBuffer());
    doc.getElementById('btnPinSlice').click();
    const savedMatrix = await window.ProjectArchive.saveCurrentProject('Matrix audit', 'round trip');
    const gapLogged = gapBook.readSheetRows('Missing_Values')[1][3] === 'missing';
    app.loadDemoData();
    await sleep(200);
    doc.getElementById('btnExportXlsx').click();
    await upload('simulation.xlsx', exported.at(-1).blob);
    const simulationKept = st.fileName === 'simulation.xlsx' && st.dataKind === 'simulation';
    win.MatrixFilter.io.downloadBlob = download;
    const restoredMatrix = await window.ProjectArchive.openRecord(savedMatrix, 'full');
    if (!restoredMatrix) throw new Error(document.getElementById('projectArchiveStatus').textContent);
    const matrixRoundTrip = restoredMatrix && st.fileName === 'ragged.csv' && st.pinnedCols[0] === 0 &&
      st.x[0] === 1.123456 && st.x[4] === 1.987654 && Number.isNaN(st.Yfilt[1][0]) && st.Yfilt[1][4] === 50;
    const invalid = structuredClone(savedMatrix);
    invalid.payload.selectedCol = 500;
    delete invalid.payloadSha256;
    const oldRows = st.rawRows;
    const invalidRejected = !(await window.ProjectArchive.openRecord(invalid, 'full')) && oldRows === st.rawRows;

    await upload('long-gap.csv', 'X (nm),A,B\\n501,10,1\\n502,,2\\n503,,3\\n504,40,4\\n505,50,5');
    doc.getElementById('missingPolicy').value = 'linear';
    doc.getElementById('gapLimit').value = '1';
    await run();
    const gapLimitRejected = doc.getElementById('matrixPhase').dataset.phase === 'error' &&
      doc.getElementById('btnExportCsv').disabled;
    doc.getElementById('gapLimit').value = '2';
    await run();
    const gapLimitRecovered = st.Yfilt[0][1] === 20 && st.Yfilt[0][2] === 30;
    return {
      embedded: doc.body.classList.contains('is-embedded'),
      dims: demoDims,
      groupMeanDims: doc.getElementById('kpiDims').textContent,
      xMaxAfterDown,
      xMinClamped,
      evRange,
      bgCount: Object.keys(bgResults).length,
      bgAllFinite: Object.values(bgResults).every(r => r.finite),
      aslsHasBase: bgResults.asls?.hasBase,
      arplsHasBase: bgResults.arpls?.hasBase,
      snipHasBase: bgResults.snip?.hasBase,
      smCount: Object.keys(smResults).length,
      residLabel,
      sliceModeYActive,
      iframeTheme,
      canvasesOk,
      singleMode,
      singlePts,
      ramanMode,
      ramanRows,
      backToMatrixMode,
      receivedStatus,
      groupTabsVisible,
      groupPills,
      activeGroupAfterClick,
      pullBtnEnabled,
      pulledPlFile,
      pulledPlGroups,
      checks: { gapLimitRejected, gapLimitRecovered, groupExportVerified, batchCancelled, matrixRoundTrip, invalidRejected, unitPending, gapKept, pinsReset, fullPrecisionCrop, raggedPreserved, gapLogged, simulationKept, emptyIsClear, parametersKeepPreview, parametersKeepSlice, sliceStaysInView, rawTableInPreview, narrowPreview,
        cmapExpanded: cmapCount >= 18 && magmaApplied, contrastOn, contrastOff, hostMatrixExportsOk, xlsxStyledAndDescribed,
        noFalseAngle, precisionKept, namesMatch, rejectsStaleExport, badImportPreserved, transferPrecision,
        plottedPhysicalX, tinyLabels, rejectsSignedLog, residualCorrect, rejectsEmptyView, validViewRestored, pendingKeepsResult, readyAfterRun }
    };
  })()`);

  assert.equal(errors.length, 0, `Browser errors: ${errors.join('; ')}`);
  assert.equal(result.embedded, true);
  assert.equal(result.dims, '420 × 48');
  assert.ok(result.xMaxAfterDown > 500 && result.xMaxAfterDown < 582.8, `Expected xMaxAfterDown in (500, 582.8), got ${result.xMaxAfterDown}`);
  assert.equal(result.xMinClamped, 80);
  assert.ok(result.evRange[0] > 2.20 && result.evRange[0] < 2.27, `Expected eV min ~2.258, got ${result.evRange[0]}`);
  assert.ok(result.evRange[1] > 2.30 && result.evRange[1] < 2.34, `Expected eV max ~2.321, got ${result.evRange[1]}`);
  assert.equal(result.evRange[2], 'Photon_Energy (eV)');
  assert.equal(result.bgCount, 13);
  assert.equal(result.bgAllFinite, true);
  assert.equal(result.aslsHasBase, true);
  assert.equal(result.arplsHasBase, true);
  assert.equal(result.snipHasBase, true);
  assert.equal(result.smCount, 14);
  assert.ok(result.residLabel.startsWith('扣除量:'), `Expected residLabel, got ${result.residLabel}`);
  assert.equal(result.sliceModeYActive, true);
  assert.equal(result.iframeTheme, 'dark');
  assert.equal(result.canvasesOk, true);
  assert.equal(result.singleMode, 'single');
  assert.equal(result.singlePts, 48);
  assert.equal(result.ramanMode, 'raman');
  assert.equal(result.ramanRows, 420);
  assert.equal(result.backToMatrixMode, 'matrix');
  assert.ok(result.receivedStatus.includes('已从 Raman / PL 接收'), `Unexpected status: ${result.receivedStatus}`);
  assert.equal(result.groupTabsVisible, true);
  assert.ok(result.groupPills.includes('Group_1') && result.groupPills.includes('Groups_Mean_Matrix'), `Unexpected groupPills: ${result.groupPills}`);
  assert.equal(result.activeGroupAfterClick, 'Groups_Mean_Matrix');
  assert.equal(result.pullBtnEnabled, true);
  assert.ok(result.pulledPlFile.includes('PL'), `Expected PL file, got ${result.pulledPlFile}`);
  assert.ok(result.pulledPlGroups.includes('Group_1'), `Expected pulled PL Group_1, got ${result.pulledPlGroups}`);
  assert.ok(Object.values(result.checks).every(Boolean), JSON.stringify(result.checks));

  console.log('PASS matrix-filter-smoke:', JSON.stringify(result));
  ws.close();
} finally {
  chrome.kill();
  server.close();
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
}
