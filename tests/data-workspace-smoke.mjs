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
  '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const filePath = path.resolve(ROOT, '.' + (urlPath === '/' ? '/index.html' : urlPath));
  const relativePath = path.relative(ROOT, filePath);
  if (
    relativePath.startsWith('..') ||
    path.isAbsolute(relativePath) ||
    !fs.existsSync(filePath) ||
    fs.statSync(filePath).isDirectory()
  ) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port: httpPort } = server.address();
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-matrix-smoke-'));
const chromeBin = [
  process.env.POLARISVIEW_BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]
  .filter(Boolean)
  .find((p) => fs.existsSync(p));
assert.ok(chromeBin, 'Chrome or Edge binary not found');

const chrome = spawn(
  chromeBin,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    ...(process.env.POLARISVIEW_TEST_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-breakpad'] : []),
    `--user-data-dir=${userDataDir}`,
    '--window-size=1440,960',
    `http://127.0.0.1:${httpPort}/index.html`,
  ],
  { stdio: 'ignore' },
);

function getJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let d = '';
        res.on('data', (c) => (d += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(d));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on('error', reject);
  });
}

try {
  let target = null;
  for (let i = 0; i < 40; i++) {
    try {
      const cdpPort = Number(
        fs.readFileSync(path.join(userDataDir, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0],
      );
      const list = await getJson(`http://127.0.0.1:${cdpPort}/json/list`);
      target = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
      if (target) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(target, 'PolarisView page target not found');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let cid = 1;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.rej(new Error(msg.error.message));
      else p.res(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push('EXCEPTION: ' + (msg.params.exceptionDetails.text || ''));
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push('CONSOLE_ERROR: ' + msg.params.args.map((a) => a.value || a.description).join(' '));
    }
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = cid++;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
  await send('Runtime.enable');
  await new Promise((r) => setTimeout(r, 500));

  const evalJs = async (expr) => {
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
      if (frame.contentWindow?.PolarisData?.app?.ready) break;
      await sleep(100);
    }
    const win = frame.contentWindow;
    const docOfChoice = () => document.querySelector('.pv-recipe-choice[open]');
    const doc = frame.contentDocument;
    if (!win?.PolarisData?.app) {
      throw new Error('PolarisData failed to load: src=' + frame.getAttribute('src') + ' mode=' + window.workspaceRouter?.mode + ' keys=' + Object.keys(win?.PolarisData || {}).join(','));
    }

    const exported = [], download = win.PolarisData.io.downloadBlob;
    const general = win.PolarisData.app;
    const dw = id => doc.getElementById('dw' + id);

    const altKey = (target,key) => target.dispatchEvent(new win.KeyboardEvent('keydown',{key,altKey:true,bubbles:true,cancelable:true}));
    altKey(dw('Position'),'4');
    const editGuard = window.workspaceRouter.mode === 'matrix';
    altKey(doc.body,'4');
    const frameNav = editGuard && window.workspaceRouter.mode === 'raman';
    btn.click();
    dw('Try').click();
    dw('Op').value = 'smooth';
    dw('Op').onchange();
    dw('Add').click();
    const genericRecord = await window.ProjectArchive.saveCurrentProject('Generic XY audit', 'non-optical');
    dw('Undo').click();
    const genericUndo = general.result.log.length === 0;
    dw('Redo').click();
    const genericRedo = general.result.log.length === 1;
    const genericRestore = await window.ProjectArchive.openRecord(genericRecord, 'full');
    const genericProject = genericRestore && general.result.log.length === 1 &&
      general.buildProject().params.xUnit === 's' && general.buildProject().demo;
    const before = general.state.rawRows;
    const damaged = structuredClone(genericRecord.payload.workspaces.matrix);
    damaged.params.x = 100;
    let badGeneric = false;
    try { general.restoreProject(damaged); } catch { badGeneric = before === general.state.rawRows; }
    await general.load(new win.File(['ID,t,A,note,B\\na,0,1,z,2\\nb,1,2,z,4\\nc,3,4,z,6'], 'trial.time.csv'));
    dw('X').value = '1';
    await dw('X').onchange();
    const staleBlocked = dw('Excel').disabled;
    for (const row of dw('Cols').children) row.lastElementChild.value = 'repeat';
    dw('Apply').click();
    const genericMapping = general.result.x.join() === '0,1,3' && general.result.Y.length === 2;
    win.PolarisData.io.downloadBlob = (blob, name) => exported.push({ blob, name });
    dw('Excel').click();
    win.PolarisData.io.downloadBlob = download;
    const genericWorkbook = await win.PolarisData.io.parseXlsxWorkbook(await exported.at(-1).blob.arrayBuffer());
    const genericExcel = !genericWorkbook.sheetNames.includes('Row_Map') && genericWorkbook.readSheetRows('Mean_Summary')[2][1] === 3 &&
      genericWorkbook.readSheetRows('Processed_Data')[3][2] === 6 &&
      genericWorkbook.readSheetRows('Raw_Data')[1][0] === 'a' && exported.at(-1).name === 'trial.time_processed.xlsx';
    const confirmTransfer = async () => {
      await sleep(70);
      const dialog = document.getElementById('workspaceTransferDialog');
      if (dialog?.open) dialog.querySelector('button[value="apply"]').click();
      await sleep(200);
    };
    dw('Polar').click();
    const groupTabs = () => [...dw('GroupTabs').querySelectorAll('[role=tab]')];
    const activeGroup = name => {
      const selected = groupTabs().filter(t => t.ariaSelected === 'true');
      const tab = selected[0];
      return selected.length === 1 && tab.textContent === name && tab.tabIndex === 0 &&
        dw('Sheet').selectedOptions[0].textContent === name &&
        general.buildProject().activeSheetName === name && dw('Selection').textContent.includes(name) &&
        win.getComputedStyle(tab).backgroundColor !== win.getComputedStyle(groupTabs().find(t => t !== tab)).backgroundColor &&
        win.getComputedStyle(tab, '::before').transform !== 'none';
    };
    const menuCheck = async id => {
      const el = dw(id);
      el.querySelector('summary').click();
      await sleep(50);
      const menu = el.querySelector('.dw-popover-menu');
      const rect = menu.getBoundingClientRect();
      const visible = rect.width > 0 && rect.left >= 0 && rect.right <= win.innerWidth &&
        menu.contains(doc.elementFromPoint(rect.left + 15, rect.top + 15));
      doc.body.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return visible && !el.open;
    };
    const menus = await menuCheck('SourceMenu') && await menuCheck('ShareMenu') &&
      await menuCheck('DisplayMenu') && await menuCheck('ResultsMenu');
    dw('ResultsMenu').querySelector('summary').click();
    dw('Stats').click();
    const tableNav = !dw('ResultsMenu').open && !dw('Plot').hidden && !dw('Table').hidden;
    doc.body.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    const tableEscape = dw('Table').hidden && !dw('Visual').hidden;
    const simpleViews = [...dw('ViewTabs').children].map(el => el.dataset.view).join() === 'heat,multi,resid';
    const fullRange = dw('QCrop').checked && general.result.x.length === 321 &&
      dw('QCropMin').valueAsNumber <= 0 && dw('QCropMax').valueAsNumber >= 8;
    dw('QCrop').click();
    const firstGroup = activeGroup('Group_1');
    dw('Series').selectedIndex = 10;
    await dw('Series').onchange();
    groupTabs()[1].click();
    const groupTwo = activeGroup('Group_2') && general.result.Y[10][152] > 2.5 &&
      dw('Selection').textContent.includes('100°');
    const savedGroup = general.buildProject();
    groupTabs()[1].focus();
    groupTabs()[1].dispatchEvent(new win.KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    const meanGroup = activeGroup('Groups_Mean_Matrix') && doc.activeElement === groupTabs()[3];
    dw('Sheet').selectedIndex = 2;
    await dw('Sheet').onchange();
    const sheetGroup = activeGroup('Group_3') && general.result.Y[6][95] > 3;
    general.restoreProject(savedGroup);
    const restoredGroup = !dw('QCrop').checked && activeGroup('Group_2') && dw('Series').selectedIndex === 10;
    const chartForGroups = win.echarts.getInstanceByDom(dw('Chart'));
    const scales = chartForGroups.getZr().storage.getDisplayList().filter(el =>
      el.type === 'rect' && el.style.fill?.colorStops && el.shape.height > el.shape.width * 3);
    const verticalBars = scales.length === 2 && scales.every((bar, k) => {
      const rect = chartForGroups.getModel().getComponent('grid', k).coordinateSystem.getRect();
      return bar.shape.x > rect.x + rect.width && Math.abs(rect.height - bar.shape.height) < 1 &&
        bar.style.fill.y > bar.style.fill.y2;
    });
    const paletteVisible = dw('Palette').getBoundingClientRect().width > 0 && !dw('DisplayMenu').open;
    const guides = chartForGroups.getZr().storage.getDisplayList().filter(el => el.type === 'line' &&
      el.style.lineDash?.[0] === 6 && el.style.lineWidth === 1.5);
    const linkedGuides = guides.length === 2 && guides.every((line, k) =>
      Math.abs(line.shape.y1 - chartForGroups.convertToPixel({gridIndex:k}, [0,10])[1]) < 1);
    const originalY = general.result.Y;
    dw('Palette').value = 'plasma';
    await dw('Palette').onchange();
    dw('WeakSelect').value = 'log';
    await dw('WeakSelect').onchange();
    const logLabels = chartForGroups.getZr().storage.getDisplayList()
      .filter(el => el.type === 'tspan').map(el => Number(el.style.text));
    const maxIntensity = Math.max(...general.result.stats.map(stat => stat.max));
    const logScale = originalY === general.result.Y && logLabels.includes(Number(maxIntensity.toPrecision(4)));
    dw('WeakSelect').value = 'linear';
    await dw('WeakSelect').onchange();
    const small = [['X','A','B'], [0,1,2], [1,3,4]];
    const large = [['X','C','D','E'], [0,5,6,7], [1,8,9,10]];
    general.acceptExternalMatrix({ sheetNames: ['Group_1', 'Processed_Spectrum_Matrix'],
      sheets: { Group_1: small, Processed_Spectrum_Matrix: large }, fileName: 'groups.xlsx', headerRows: 1 });
    groupTabs()[1].click();
    const widerGroup = activeGroup('Processed_Spectrum_Matrix') && general.result.Y.length === 3 &&
      general.result.Y[2][1] === 10 && dw('Series').options[2].textContent.includes('E');
    groupTabs()[0].click();
    const narrowerGroup = activeGroup('Group_1') && general.result.Y.length === 2 && general.result.Y[1][1] === 4;
    const unevenRows = [['X', 'Peak'], ...Array.from({ length: 61 }, (_, i) => {
      const x = i + (i === 30 ? 0.35 : 0);
      return [x, 10 + 100 * Math.exp(-((x - 30) ** 2) / 3)];
    })];
    general.acceptExternalMatrix({ rows: unevenRows, fileName: 'uneven.csv', headerRows: 1 });
    dw('QSmoothMode').value = 'sm_loess';
    await dw('QSmoothMode').onchange();
    for (let i = 0; i < 80 && dw('Excel').disabled; i++) await sleep(20);
    dw('QSmoothA').value = 35;
    await dw('QSmoothA').onchange();
    for (let i = 0; i < 80 && dw('Excel').disabled; i++) await sleep(20);
    dw('Quality').click();
    const fixAllBtn = dw('FixAll');
    const sawFixUi = !!fixAllBtn && !fixAllBtn.hidden && !!dw('ReviewRows')?.querySelector('[data-fix-alt]');
    fixAllBtn?.click();
    for (let i = 0; i < 100 && (!win.PolarisData.data.grid(general.result.x).uniform || dw('Excel').disabled || !dw('ReviewRows')?.querySelector('.dw-fix-resolved')); i++) await sleep(20);
    const fixedSteps = general.buildProject().steps;
    const fixedApplied = win.PolarisData.data.grid(general.result.x).uniform &&
      fixedSteps.some(s => s.op === 'resample' && s.enabled) &&
      fixedSteps.some(s => s.op === 'sm_loess' && s.a < 35) &&
      !!dw('ReviewRows')?.querySelector('.dw-fix-resolved');
    dw('Undo').click();
    for (let i = 0; i < 80 && dw('Excel').disabled; i++) await sleep(20);
    const undoneFix = general.buildProject().steps.length === 1 && general.buildProject().steps[0].a === 35;
    const qualityOneClickFix = sawFixUi && fixedApplied && undoneFix;
    dw('Polar').click();
    const linked = general.result.coords.length === 37 && dw('Angles').checked;
    dw('QSmoothMode').value = 'sm_adaptive';
    await dw('QSmoothMode').onchange();
    for (let i=0; i<100 && dw('Excel').disabled; i++) await sleep(20);
    const adaptiveMode = general.result.diagnostics.length === 37 && general.result.diagnostics[0].op === 'sm_adaptive';
    dw('Area').click();
    const integrated = general.buildProject().integration && dw('Table').querySelectorAll('tr').length===38;
    dw('Plot').click();
    win.PolarisData.io.downloadBlob = (blob, name) => exported.push({blob,name});
    dw('Excel').click();
    win.PolarisData.io.downloadBlob = download;
    const polarBook=await win.PolarisData.io.parseXlsxWorkbook(await exported.at(-1).blob.arrayBuffer());
    const preservedAngles=!polarBook.sheetNames.includes('Row_Map') && polarBook.readSheetRows('Processed_Data')[1][37]===360 && polarBook.readSheetRows('Integration').length===38;
    win.PolarisData.io.downloadBlob = (blob, name) => exported.push({blob,name});
    const exportingGroups = dw('ExportAllGroups').onclick();
    for(let i=0;i<80 && dw('BatchConfirm').disabled;i++) await sleep(10);
    dw('BatchNone').click();
    const clearedBatch = dw('BatchConfirm').disabled && !dw('BatchRows').querySelector(':checked');
    dw('BatchAll').click();
    const preflight = clearedBatch && !dw('BatchConfirm').disabled && dw('BatchDialog').open && dw('BatchRows').textContent.includes('兼容');
    dw('BatchConfirm').click();
    await exportingGroups;
    win.PolarisData.io.downloadBlob = download;
    const batchBook = await win.PolarisData.io.parseXlsxWorkbook(await exported.at(-1).blob.arrayBuffer());
    const cleanBatch = !batchBook.sheetNames.includes('Row_Map') && batchBook.sheetNames.includes('Group_2');
    const batchReview = batchBook.readSheetRows('Filter_Diagnostics');
    const batchChecks = batchReview.length > 37 && batchReview.some(row => row[0] === 'Group_2' && row[3].includes('自适应'));
    const canvas = dw('Chart').querySelector('canvas');
    const chartVisible = canvas.width > 0 && canvas.height > 0;
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new win.WheelEvent('wheel',{bubbles:true, cancelable:true, shiftKey:true, clientX:rect.left+200,clientY:rect.top+rect.height*.8,deltaY:-100}));
    const zoom = general.buildProject().zoom;
    const yZoom = zoom[0][1]===100 && zoom[1][1]-zoom[1][0]<100;
    dw('Single').click();
    await confirmTransfer();
    const single = window.workspaceRouter.mode === 'single' && window.app.currentRawPoints.length === 37;
    btn.click();
    await sleep(80);
    dw('IntegralSingle').click();
    await confirmTransfer();
    const integralSingle = window.workspaceRouter.mode === 'single' && window.app.currentRawPoints.length === 37;
    document.getElementById('btnWorkspaceRaman').click();
    await sleep(120);
    document.getElementById('ramanBtnLoadDemo').click();
    await sleep(250);
    const cropStudio = window.ramanStudio;
    cropStudio.applyCropRangeToZoom(100, 300);
    document.getElementById('ramanBtnSendToMatrix').click();
    await confirmTransfer();
    const upstream = general.buildProject().origin.source.ramanProcessing;
    const auditSource = upstream.outputAxis==='raman_cm' && upstream.maskRemovedRows===0 &&
      upstream.polarCfg.stepAngle === cropStudio.getPolarConfig().stepAngle;
    const received = window.workspaceRouter.mode === 'matrix' && dw('Sheet').options.length>1 &&
      dw('Mode').value==='raman_cm' && dw('Angles').checked;
    const fromRaman = dw('CropLink').checked && general.result.x.length < general.result.original.x.length &&
      general.result.x.every(v=>v>=100 && v<=300);
    dw('QCropMin').value = 130;
    dw('QCropMax').value = 250;
    await dw('QCropMax').onchange();
    const toRaman = Math.abs(cropStudio.currentZoomBounds.start-130)<1e-8 && Math.abs(cropStudio.currentZoomBounds.end-250)<1e-8;
    document.getElementById('btnWorkspaceRaman').click();
    cropStudio.applyCropRangeToZoom(155,225);
    btn.click();
    await sleep(120);
    const linkedReturn = Math.abs(dw('QCropMin').valueAsNumber-155)<1e-8 &&
      Math.abs(dw('QCropMax').valueAsNumber-225)<1e-8 && general.result.x.every(v=>v>=155 && v<=225);
    await dw('QCropFull').onclick();
    const linkedFull = !cropStudio.currentZoomBounds.isCropped && general.result.x.length===general.result.original.x.length;
    await dw('Undo').onclick();
    const cropUndo = Math.abs(cropStudio.currentZoomBounds.start-155)<1e-8;
    await dw('Redo').onclick();
    const cropRedo = !cropStudio.currentZoomBounds.isCropped;
    const count=general.result.x.length;
    const priorRaman = cropStudio.rawMatrix;
    dw('Raman').click();
    const wasPending = !!window.workspaceRouter.pendingTransfer;
    await dw('Undo').onclick();
    await confirmTransfer();
    const staleHandoff = wasPending && cropStudio.rawMatrix === priorRaman && window.workspaceRouter.mode === 'matrix';
    await dw('Redo').onclick();
    const sent = general.result;
    dw('Raman').click();
    await confirmTransfer();
    const receivedMatrix = window.ramanStudio.rawMatrix;
    const exactHandoff = receivedMatrix.shiftAxis.length===sent.x.length && receivedMatrix.spectra.length===sent.Y.length &&
      receivedMatrix.shiftAxis.every((v,i) => v===sent.x[i]) &&
      receivedMatrix.spectra.every((y,j)=>y.every((v,i)=>v===sent.Y[j][i])) &&
      receivedMatrix.importDiagnostics.columnOpticalAnglesDeg.every((v,i)=>v===sent.coords[i]) &&
      receivedMatrix.provenance.matrixFilter.sourceData.ramanProcessing.outputAxis==='raman_cm';
    const returned = window.workspaceRouter.mode==='raman' && window.ramanStudio.matrix.rowCount===count;
    btn.click();
    await sleep(80);
    const sample = [['X','A','B'], ...Array.from({length: 21}, (_, i) => [i, i === 10 ? 100 : i, i])];
    general.acceptExternalMatrix({ rows: sample, fileName: 'spike.csv', headerRows: 1 });
    dw('View').value = 'heat';
    await dw('View').onchange();
    dw('QCropMin').value = 3;
    dw('QCropMax').value = 17;
    const defaultCrop = dw('QCrop').checked;
    await dw('QCropMax').onchange();
    dw('QOutMode').value = 'out_posspike';
    await dw('QOutMode').onchange();
    const instance = win.echarts.getInstanceByDom(dw('Chart'));
    const series = name => instance.getOption().series.find(s => s.name === name);
    const marker = series('异常点 · 原始')?.data;
    const heatMarker = series('异常位置')?.data;
    const croppedMarkers = marker?.length === 1 && marker[0][0] === 10 && marker[0][1] === 100 &&
      heatMarker?.length === 1 && heatMarker[0][0] === 7 && heatMarker[0][1] === 0 &&
      general.result.Y[0][7] < 15 && dw('MarkCount').textContent === '本列 1';
    win.PolarisData.io.downloadBlob = (blob, name) => exported.push({blob,name});
    await dw('ExportRecipe').onclick();
    win.PolarisData.io.downloadBlob = download;
    const spikeRecipe = JSON.parse(await exported.at(-1).blob.text()).matrix;
    const priorResult = general.result;
    dw('ShowOutliers').click();
    const hideMarks = !series('异常位置') && !series('异常点 · 原始') && priorResult === general.result;
    dw('ShowOutliers').click();
    const key = type => doc.body.dispatchEvent(new win.KeyboardEvent(type, { code: 'Space', key: ' ', bubbles: true }));
    key('keydown');
    const rawHeld = !series('异常位置') && dw('Root').dataset.preview === 'raw';
    key('keyup');
    const rawRestored = !!series('异常位置') && priorResult === general.result;
    const snap = general.buildProject();
    snap.steps.at(-1).passes = 5;
    let rejectPasses = false;
    try { general.restoreProject(snap); } catch { rejectPasses = general.result === priorResult; }
    dw('QOutA').value = 103;
    await dw('QOutA').onchange();
    const invalidWindow = dw('Excel').disabled && dw('ExportRecipe').disabled && dw('QOutA').getAttribute('aria-invalid') === 'true' && general.result === priorResult;
    const isolated = snap.steps.at(-1).passes === 5 && priorResult === general.result;
    let blockedSnapshot = false;
    try { general.buildProject(); } catch { blockedSnapshot = true; }
    general.acceptExternalMatrix({rows:sample,fileName:'repeat.csv',headerRows:1});
    dw('QCrop').checked=false;
    await dw('QCrop').onchange();
    await dw('Undo').onclick();
    const undoRange = dw('QCrop').checked && !general.buildProject().steps.length;
    const repeated = general.buildProject();
    repeated.steps = [7,9].map(a=>({op:'out_posspike',a,b:3,passes:1,fill:'pchip',time:'now',enabled:true}));
    general.restoreProject(repeated);
    repeated.steps[0].a=99;
    dw('QOutA').value=5;
    await dw('QOutA').onchange();
    const sameStep = general.buildProject().steps.map(s=>s.a).join(',')==='7,5' && dw('QOutA').value==='5';
    general.acceptExternalMatrix({rows:[['X','Y'],...Array.from({length:1100},(_,i)=>[i,i===0?1:''])],fileName:'gaps.csv',headerRows:1});
    dw('ResultState').click();
    for(let page=0;page<10;page++) dw('ReviewNext').click();
    const fullReview = dw('ReviewPage').textContent.includes('1001') && dw('ReviewRows').textContent.includes('1101');
    dw('Plot').click();
    const longRows = [['X', ...Array.from({length: 12}, (_, j) => 'S' + j)],
      ...Array.from({length: 101}, (_, i) => [i, ...Array.from({length: 12}, (_, j) => Math.sin(i + j))])];
    general.acceptExternalMatrix({ rows: longRows, fileName: 'long.csv', headerRows: 1 });
    const smooth = win.PolarisData.smoothing.smoothColumn;
    win.PolarisData.smoothing.smoothColumn = (...args) => {
      const end = performance.now() + 14;
      while (performance.now() < end) { /* simulate a costly column */ }
      return smooth(...args);
    };
    dw('QSmoothMode').value = 'sm_sgolay';
    await dw('QSmoothMode').onchange();
    await sleep(100);
    const busy = !dw('ComputeStatus').hidden && dw('Excel').disabled;
    win.PolarisData.smoothing.smoothColumn = smooth;
    dw('QSmoothA').value = 11;
    await dw('QSmoothA').onchange();
    await sleep(150);
    const latestWins = dw('ComputeStatus').hidden && !dw('Excel').disabled &&
      general.buildProject().steps.at(-1).a === 11 && dw('Metrics').textContent.includes('ms');
    win.PolarisData.io.downloadBlob = (blob, name) => exported.push({blob,name});
    await dw('ExportRecipe').onclick();
    win.PolarisData.io.downloadBlob = download;
    const recipe = JSON.parse(await exported.at(-1).blob.text()).matrix;
    const paramExport = exported.at(-1).name.endsWith('.json') && recipe.steps.at(-1).a === 11 &&
      !recipe.sheets && !recipe.steps[0].time && !recipe.fileName;
    const importParams = async (value, action = 'apply', beforeConfirm) => {
      const dt = new win.DataTransfer();
      dt.items.add(new win.File([JSON.stringify(value.type === 'polarisview_processing_params' ? {type:'polarisview_processing_bundle',version:10,matrix:value} : value)], 'params.json'));
      dw('RecipeFile').files = dt.files;
      let done = false;
      const pendingImport = dw('RecipeFile').onchange().finally(() => {done = true;});
      for (let i=0; i<100 && !done && !docOfChoice(); i++) await sleep(10);
      const dialog = docOfChoice();
      if (dialog) { beforeConfirm?.(); dialog.querySelector('[value=' + action + ']').click(); }
      else if (!done) throw new Error('missing parameter preview');
      await pendingImport;
      return dialog?.textContent;
    };
    general.acceptExternalMatrix({rows:longRows.map(row=>row.slice(0,2)),fileName:'next.csv',headerRows:1});
    const untouched = general.result;
    const details = await importParams(recipe,'cancel');
    const cancelParams = general.result === untouched && details.includes('next.csv') && details.includes('11');
    await importParams(recipe);
    const paramImport = general.result.Y.length === 1 && general.buildProject().steps.at(-1)?.a === 11 &&
      general.state.fileName === 'next.csv';
    await dw('Undo').onclick();
    const paramUndo = !general.result.log.length;
    await dw('Redo').onclick();
    const savedResult = general.result;
    await importParams({...recipe,steps:[{op:'sm_sgolay',enabled:true,a:201,b:2}]});
    const invalidParams = general.result === savedResult && !dw('Message').hidden;
    await importParams({...recipe,version:99});
    const wrongVersion = general.result === savedResult && !dw('Message').hidden;
    general.acceptExternalMatrix({rows:sample.map(row=>row.slice(0,2)),fileName:'second-spike.csv',headerRows:1});
    await importParams(spikeRecipe);
    const spikeSteps = general.buildProject().steps;
    const multipleSteps = spikeSteps.length === 2 && spikeSteps[0].op === 'crop' &&
      spikeSteps[1].op === 'out_posspike' && spikeSteps[1].fill === 'pchip' &&
      spikeSteps[1].passes === spikeRecipe.steps[1].passes &&
      JSON.stringify(general.result.Y[0]) === JSON.stringify(priorResult.Y[0]) &&
      general.result.x[0] === 3 && general.result.x.at(-1) === 17;
    dw('ResultState').click();
    dw('Table').querySelector('[data-section="1"]').click();
    const diagnosticView = dw('Table').textContent.includes('本步改动 RMS') &&
      dw('Table').textContent.includes('正尖峰') && dw('QSmoothMode').querySelector('option[value="sm_adaptive"]') !== null;
    dw('Table').querySelector('[data-section="2"]').click();
    dw('CurrentOnly').click();
    dw('Table').querySelector('[data-jump]').click();
    const reviewJump = dw('Table').hidden && dw('Position').valueAsNumber === 10 &&
      dw('ShowOutliers').checked && dw('Series').selectedIndex === 0;
    win.PolarisData.io.downloadBlob = (blob, name) => exported.push({blob,name});
    dw('Excel').click();
    win.PolarisData.io.downloadBlob = download;
    const reviewBook = await win.PolarisData.io.parseXlsxWorkbook(await exported.at(-1).blob.arrayBuffer());
    const reviewRows = reviewBook.readSheetRows('Filter_Diagnostics');
    const diagnosticFile = reviewRows.length === 2 && reviewRows[1][0] === 2 &&
      Math.abs(reviewRows[1][7] - general.result.diagnostics[0].rms) < 1e-7;
    const beforeCancel = general.result;
    const clear = document.getElementById('btnClearAllData');
    const clearPlaced = clear.previousElementSibling.id === 'themeToggle' && !clear.hidden && !clear.disabled;
    clear.click();
    const dialog = document.getElementById('clearAllDialog');
    const prompted = dialog.open;
    dialog.querySelector('[value=cancel]').click();
    document.getElementById('btnWorkspaceRaman').click();
    const cancelClear = prompted && !dialog.open && !clear.hidden && general.result === beforeCancel &&
      window.ramanStudio.matrix.rowCount === count && window.app.currentRawPoints.length === 37;
    const ra = key => document.getElementById('raman'+key);
    ra('BtnLoadDemo').click();
    await sleep(250);
    const studio = window.ramanStudio;
    const pick = async value => {
      for(let i=0;i<80 && !docOfChoice();i++) await sleep(10);
      const choice = docOfChoice()?.querySelector('[value='+value+']');
      if(!choice) throw new Error('Missing choice '+value+' '+docOfChoice()?.textContent+' '+ra('RecipeState').textContent);
      choice.click();
    };
    const rawRef = studio.rawMatrix;
    const capture = URL.createObjectURL, originalLink = HTMLAnchorElement.prototype.click;
    let packed;
    try {
      URL.createObjectURL = blob => {packed = blob; return capture.call(URL,blob);};
      HTMLAnchorElement.prototype.click = () => {};
      await ra('ExportRecipe').onclick();
    } finally { URL.createObjectURL=capture; HTMLAnchorElement.prototype.click=originalLink; }
    const bundle = JSON.parse(await packed.text());
    win.PolarisData.io.downloadBlob = (blob,name) => exported.push({blob,name});
    await dw('ExportRecipe').onclick();
    win.PolarisData.io.downloadBlob = download;
    const sameBackup = (await exported.at(-1).blob.text()) === (await packed.text());
    const combined = bundle.type==='polarisview_processing_bundle' && bundle.matrix.steps.length===2 &&
      bundle.raman.windows.length===3 && !bundle.raman.rawMatrix && !('shiftOffset' in bundle.raman.settings);
    const minField = ra('InputCropMin');
    const savedMin = minField.value;
    minField.value = ra('InputCropMax').value;
    minField.dispatchEvent(new Event('input'));
    const invalidRamanBlocked = ra('ExportRecipe').disabled && ra('BtnExportMatrixXlsx').disabled;
    minField.value = savedMin;
    minField.dispatchEvent(new Event('change'));
    await sleep(30);
    const beforeBaseline = ra('SelectBaseline').value;
    const angle = ra('InputStepAngle').value, offset = ra('InputShiftOffset').value;
    bundle.raman.settings.baselineMethod='custom_const';
    bundle.raman.settings.baselineCustom=2;
    bundle.raman.settings.stepAngle=999;
    bundle.raman.settings.shiftOffset=999;
    bundle.raman.crop=[studio.matrix.shiftAxis[studio.summary.activeIndices[4]],studio.matrix.shiftAxis[studio.summary.activeIndices.at(-5)]];
    bundle.raman.windows.push({...bundle.raman.windows[0], center:1e9});
    bundle.matrix.steps[1].passes = spikeRecipe.steps[1].passes === 2 ? 1 : 2;
    const previewText = await importParams(bundle,'cancel');
    const jointCancel = previewText.includes('Raman / PL') && previewText.includes('数据处理') &&
      general.result === beforeCancel && ra('SelectBaseline').value === beforeBaseline;
    await importParams({...bundle, matrix:{...bundle.matrix, steps:[{op:'unknown',enabled:true}]}});
    const jointInvalid = general.result === beforeCancel && ra('SelectBaseline').value === beforeBaseline && !dw('Message').hidden;
    // Invalidate a hidden draft while the two-part preview is open.
    const stalePreview = importParams(bundle, 'apply', () => {minField.value = String(bundle.raman.crop[0]);});
    await stalePreview;
    const staleJoint = general.result === beforeCancel && ra('SelectBaseline').value === beforeBaseline;
    minField.value = savedMin;
    const initialMemory = JSON.stringify(ProcessingRecipes.get('raman'));
    // Force a one-shot error during matrix rendering, after the Raman editor has committed.
    const metrics = dw('Metrics');
    Object.defineProperty(metrics,'innerHTML',{ configurable:true, set() {
      delete this.innerHTML;
      throw new Error('Simulated matrix render failure');
    }});
    await importParams(bundle);
    const jointRollback = dw('Message').textContent.includes('Simulated matrix render failure') &&
      initialMemory === JSON.stringify(ProcessingRecipes.get('raman')) && general.result === beforeCancel &&
      ra('SelectBaseline').value===beforeBaseline && general.buildProject().steps[1].passes===spikeRecipe.steps[1].passes;
    const dtR = new DataTransfer();
    dtR.items.add(new File([JSON.stringify(bundle)],'combined.json'));
    ra('RecipeFile').files=dtR.files;
    const importing = ra('RecipeFile').onchange();
    await pick('apply');
    await importing;
    const ramanApply = ra('RecipeUndo').textContent === '联合撤销' && dw('Undo').textContent === '联合撤销' && studio.rawMatrix===rawRef && studio.windows.length===3 &&
      ra('SelectBaseline').value==='custom_const' && ra('InputStepAngle').value===angle &&
      ra('InputShiftOffset').value===offset && ra('InputCropMin').valueAsNumber===bundle.raman.crop[0] &&
      !ProcessingRecipes.get('matrix')?.pending && general.result!==beforeCancel &&
      general.buildProject().steps[1].passes===bundle.matrix.steps[1].passes;
    await ra('RecipeUndo').onclick();
    const ramanUndo = dw('Redo').textContent === '联合重做' && ra('SelectBaseline').value===beforeBaseline &&
      general.buildProject().steps[1].passes===spikeRecipe.steps[1].passes;
    await dw('Redo').onclick();
    const ramanRedo = ra('SelectBaseline').value==='custom_const' &&
      general.buildProject().steps[1].passes===bundle.matrix.steps[1].passes;
    await dw('Forget').onclick();
    const sharedForget = ra('LastRow').hidden && dw('LastRow').hidden &&
      !ProcessingRecipes.get('raman') && !ProcessingRecipes.get('matrix');
    await importParams(bundle);
    const beforeReuse = general.result;
    const reuse = dw('Reuse').onclick();
    await pick('apply');
    await reuse;
    const sharedReuse = general.result !== beforeReuse && !ra('LastRow').hidden && !dw('LastRow').hidden &&
      !('shiftOffset' in ProcessingRecipes.get('raman').recipe.settings) &&
      ProcessingRecipes.get('matrix').recipe.steps[1].passes === bundle.matrix.steps[1].passes;
    ra('BtnLoadPlDemo').click();
    await sleep(250);
    const pl = studio.rawMatrix;
    const rejectedUnit = await ra('Reuse').onclick() === false && pl === studio.rawMatrix &&
      ra('SelectBaseline').value === 'none' && !docOfChoice();
    studio.applyCropRangeToZoom(1.512345, 1.91);
    ra('BtnSendToMatrix').click();
    await confirmTransfer();
    dw('Sheet').selectedIndex = 0;
    await dw('Sheet').onchange();
    const plGroup = dw('XUnit').value==='eV' && Math.abs(dw('QCropMin').valueAsNumber-1.512345)<1e-9 &&
      general.result.x.every(v=>v>=1.512345 && v<=1.91);
    dw('CropLink').click();
    await dw('QCropFull').onclick();
    const independent = studio.currentZoomBounds.isCropped && general.result.x.length===general.result.original.x.length;
    dw('CropLink').click();
    await sleep(100);
    const relinked = Math.abs(dw('QCropMin').valueAsNumber-1.512345)<1e-9;
    studio.applyCropRangeToZoom(1.53, 1.88);
    const originalLinkedResult = general.result;
    win.PolarisData.io.downloadBlob = (blob,name) => exported.push({blob,name});
    await dw('ExportRecipe').onclick();
    win.PolarisData.io.downloadBlob = download;
    const linkedBundle = JSON.parse(await exported.at(-1).blob.text());
    const linkedBackup = Math.abs(linkedBundle.raman.crop[0]-1.53)<1e-9 &&
      Math.abs(linkedBundle.matrix.steps[0].a-1.53)<1e-9 && general.result===originalLinkedResult;
    studio.applyCropRangeToZoom(1.512345, 1.91);
    linkedBundle.matrix.steps[0].a = 1.56;
    const linkedText = await importParams(linkedBundle);
    const linkedApply = linkedText?.includes('X 范围联动') && Math.abs(dw('QCropMin').valueAsNumber-1.53)<1e-9 &&
      Math.abs(studio.linkedCropRange[0]-1.53)<1e-9;
    await dw('Undo').onclick();
    const linkedUndo = Math.abs(studio.linkedCropRange[0]-1.512345)<1e-9 &&
      Math.abs(dw('QCropMin').valueAsNumber-1.512345)<1e-9;
    const projectApi = window.ProjectArchive;
    const linkedRecord = await projectApi.saveCurrentProject('Linked project');
    const includedTransfer = linkedRecord.payload.workspaces.single?.rawPoints.length===37;
    dw('CropLink').click();
    await projectApi.openRecord(linkedRecord,'full');
    const connectionRestored = dw('CropLink').checked && !dw('CropLinkRow').hidden;
    await dw('QCropFull').onclick();
    const connectionWorks = !studio.currentZoomBounds.isCropped;
    await dw('Undo').onclick();
    document.getElementById('btnWorkspaceRaman').click();
    ra('BtnLoadPlDemo').click();
    await sleep(250);
    btn.click();
    const detached = dw('CropLinkRow').hidden && Math.abs(dw('QCropMin').valueAsNumber-1.512345)<1e-9;
    document.getElementById('btnWorkspaceRaman').click();
    const archive = window.ProjectArchive;
    const oldPicker = window.showSaveFilePicker, oldConfirm = window.confirm;
    let picks = 0, writes = 0, savedText;
    const handle = {
      name:'both.polaris.json',
      getFile: async () => new File([savedText], 'both.polaris.json'),
      createWritable: async () => {
        let pending;
        return {
          write: async blob => { pending = await blob.text(); },
          close: async () => { savedText = pending; writes++; }
        };
      }
    };
    window.showSaveFilePicker = async () => { picks++; return handle; };
    window.confirm = () => true;
    await archive.saveWorkspaceFile({saveAs:true});
    const firstProject = JSON.parse(savedText);
    btn.click();
    await archive.saveWorkspaceFile();
    workspaceRouter.setMode('knowledge');
    await archive.saveWorkspaceFile();
    const portableProject = JSON.parse(savedText);
    const sharedFile = savedText.charCodeAt(1)===10 && savedText.charCodeAt(savedText.length-1)===10 && savedText.includes('  "app":') && writes===3 && picks===1 && firstProject.projectMeta.recordId===portableProject.projectMeta.recordId &&
      portableProject.workspaces.raman.rawMatrix.shiftAxis.length===pl.shiftAxis.length &&
      portableProject.workspaces.matrix.steps[0].a===general.buildProject().steps[0].a;
    const history = await archive.saveCurrentProject('Both workspaces');
    const stalled = new win.File(['not data'],'pending.csv');
    let releaseRead;
    stalled.arrayBuffer = () => new Promise((_, reject) => { releaseRead = reject; });
    const loading = general.load(stalled).catch(()=>{});
    let importGuard = false;
    try { await archive.saveWorkspaceFile(); } catch(e) {
      importGuard = e.message.includes('正在导入') && writes===3;
    }
    releaseRead(new Error('cancel test import'));
    await loading;
    const readingSpectrum = studio.loadFiles([stalled]);
    let spectrumGuard = false;
    try { await archive.saveWorkspaceFile(); } catch(e) {
      spectrumGuard = e.message.includes('正在导入') && writes===3;
    }
    releaseRead(new Error('cancel test import'));
    await readingSpectrum;
    const readingSingle = window.app.readFiles([stalled]);
    let singleGuard = false;
    try { await archive.saveWorkspaceFile(); } catch(e) {
      singleGuard = e.message.includes('正在导入') && writes===3;
    }
    releaseRead(new Error('cancel test import'));
    await readingSingle;
    dw('QCropMin').setAttribute('aria-invalid','true');
    let blockedHidden = false;
    try { await archive.saveWorkspaceFile(); }
    catch(e) { blockedHidden = e.message.includes('数据处理') && writes===3; }
    dw('QCropMin').removeAttribute('aria-invalid');
    const invalid = structuredClone(history.payload);
    invalid.workspaces.matrix.params.x=99999;
    const oldRaw = studio.rawMatrix, oldResult = general.result;
    const jointPreflight = !await archive.openRecord({...history,payload:invalid,payloadSha256:undefined},'full') &&
      oldRaw===studio.rawMatrix && oldResult===general.result;
    await archive.openRecord(genericRecord,'full');
    const emptySlot = !studio.rawMatrix && !studio.matrix && general.buildProject().params.xUnit==='s';
    await archive.openProjectFile(await handle.getFile(),handle);
    const jointRestored = studio.spectralMode==='pl_ev' && studio.rawMatrix.shiftAxis.length===pl.shiftAxis.length &&
      general.buildProject().activeSheetName===portableProject.workspaces.matrix.activeSheetName &&
      Math.abs(dw('QCropMin').valueAsNumber-1.512345)<1e-9;
    const jointHistory = await archive.openRecord(history,'full') && general.buildProject().params.xUnit==='eV' &&
      studio.rawMatrix.shiftAxis.length===pl.shiftAxis.length;
    await archive.openRecord(genericRecord,'full');
    await archive.saveWorkspaceFile({saveAs:true});
    const oneSide = JSON.parse(savedText);
    document.getElementById('btnWorkspaceRaman').click();
    ra('BtnLoadDemo').click();
    await sleep(180);
    const ramanDefaultGroup = studio.buildFilterTransferPayload()?.defaultSheet === 'Group_1';
    await archive.saveWorkspaceFile();
    const filled = JSON.parse(savedText);
    const sameProject = picks===2 && writes===5 && oneSide.workspaces.raman===null &&
      filled.projectMeta.recordId===oneSide.projectMeta.recordId && !!filled.workspaces.raman && !!filled.workspaces.matrix;
    const singleSide = { ...filled, workspaces:{ ...filled.workspaces, matrix:null } };
    delete singleSide.integrity;
    singleSide.cropLink=null;
    singleSide.integrity=await archive.sha256(JSON.stringify(singleSide));
    await archive.openProjectFile(new File([JSON.stringify(singleSide)],'only-raman.polaris.json'));
    const emptyMatrix = !general.state.rawRows.length && !general.result && !!studio.rawMatrix;
    const missingText = await importParams(bundle);
    const deferred = missingText?.includes('待载入') && ProcessingRecipes.get('matrix')?.pending &&
      ra('SelectBaseline').value==='custom_const' && !dw('ImportRecipe').disabled && dw('WelcomeRecipes').contains(dw('Reuse'));
    general.acceptExternalMatrix({rows:sample.map(row=>row.slice(0,2)),fileName:'pending.csv',headerRows:1});
    const resume = ra('Reuse').onclick();
    await pick('apply');
    await resume;
    const resumed = !ProcessingRecipes.get('matrix')?.pending &&
      general.buildProject().steps[1]?.passes === bundle.matrix.steps[1].passes && dw('RecipeSlot').contains(dw('Reuse'));
    window.showSaveFilePicker = oldPicker;
    window.confirm = oldConfirm;
    document.getElementById('btnWorkspaceRaman').click();
    return {ramanDefaultGroup,qualityOneClickFix,fullReview,frameNav,tableEscape,reviewJump,adaptiveMode,batchChecks,diagnosticView,diagnosticFile,exactHandoff,staleHandoff,auditSource,staleJoint,jointRollback,linkedBackup,linkedApply,linkedUndo,deferred,resumed,sameBackup,jointCancel,jointInvalid,sharedForget,sharedReuse,singleGuard,connectionRestored,connectionWorks,includedTransfer,importGuard,spectrumGuard,blockedHidden,sameProject,emptyMatrix,sharedFile,jointPreflight,emptySlot,jointRestored,jointHistory,cropUndo,cropRedo,plGroup,independent,relinked,detached,fromRaman,toRaman,linkedReturn,linkedFull,blockedSnapshot,invalidRamanBlocked,rejectedUnit,preflight,combined,ramanApply,ramanUndo,ramanRedo,isolated,undoRange,sameStep,multipleSteps,clearPlaced,cancelClear,cancelParams,paramExport,paramImport,paramUndo,invalidParams,wrongVersion,simpleViews, fullRange, defaultCrop, logScale, cleanBatch, verticalBars, paletteVisible, menus, tableNav, widerGroup, narrowerGroup, firstGroup, groupTwo, meanGroup, sheetGroup, restoredGroup, linkedGuides, busy, latestWins, croppedMarkers, hideMarks, rawHeld, rawRestored, rejectPasses, invalidWindow, genericUndo,genericRedo,genericProject,badGeneric,staleBlocked,genericMapping,genericExcel,
      linked,integrated,preservedAngles,chartVisible,yZoom,single,integralSingle,received,returned};
  })()`);
  await evalJs("document.getElementById('btnClearAllData').click(); setTimeout(()=>document.querySelector('#clearAllDialog [value=clear]').click(), 30); true");
  for (let i = 0; i < 80; i++) {
    await new Promise(resolve => setTimeout(resolve, 100));
    if (await evalJs('!!(window.workspaceRouter?.freshStart && window.app && window.ramanStudio)').catch(()=>false)) break;
  }
  result.sessionParams = await evalJs("!!(ProcessingRecipes.get('raman')?.recipe?.windows?.length && ProcessingRecipes.get('matrix')?.recipe?.steps[1]?.passes && sessionStorage.getItem('pv10.session.recipe'))");
  result.globalClear = await evalJs("(!!window.workspaceRouter?.freshStart && workspaceRouter.mode==='raman' && !window.app.currentRawPoints.length && !window.ramanStudio.matrix?.rowCount)");
  result.reimport = await evalJs("(async()=>{document.getElementById('btnWorkspaceMatrix').click(); const win=document.querySelector('#matrixFilterStage iframe').contentWindow; for(let i=0;i<60&&!win.PolarisData?.app?.ready;i++) await new Promise(r=>setTimeout(r,100)); const app=win.PolarisData.app; if(app.result||app.state.rawRows.length)return false; await app.load(new win.File(['X,A\\n1,10\\n2,20\\n3,30'],'again.csv'));return app.result.Y[0][2]===30 && !app.result.log.length})()");
  result.coldRestore = await evalJs(`(async()=>{
    const archive = window.ProjectArchive;
    const record = (await archive.store.list()).find(r=>r.title==='Both workspaces');
    const frame = document.querySelector('#matrixFilterStage iframe');
    frame.removeAttribute('src');
    await new Promise(resolve=>setTimeout(resolve,100));
    const ok = await archive.openRecord(record,'full');
    if(!ok) throw new Error('Cold restore: '+document.getElementById('workspaceNotice').textContent+' '+document.querySelector('#projectArchiveDialog')?.innerText?.slice(0,280));
    return ok && frame.contentWindow.PolarisData.app.buildProject().params.xUnit==='eV' &&
      window.ramanStudio.spectralMode==='pl_ev';
  })()`);
  assert.equal(errors.length, 0, JSON.stringify(errors));
  assert.deepEqual(Object.keys(result).filter(key => !result[key]), [], 'Failed workspace checks: ' + Object.keys(result).filter(key => !result[key]).join(', '));
  console.log('PASS data-workspace-smoke:', JSON.stringify(result));
  ws.close();
} finally {
  chrome.kill();
  server.close();
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  } catch {}
}
