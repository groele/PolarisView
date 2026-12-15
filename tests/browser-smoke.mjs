import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { access, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';

const candidates = process.platform === 'win32'
  ? [
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe')
    ]
  : process.platform === 'darwin'
    ? [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        '/Applications/Chromium.app/Contents/MacOS/Chromium'
      ]
    : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];

let chromePath = '';
for (const candidate of [process.env.POLARISVIEW_BROWSER_PATH, ...candidates].filter(Boolean)) {
  try { await access(candidate); chromePath = candidate; break; } catch {}
}
if (!chromePath) throw new Error('Chrome/Chromium executable not found.');

const sample = await readFile('Pol.txt', 'utf8');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain' };
const runner = String.raw`<!doctype html><meta charset="utf-8"><title>RUNNING</title><iframe id="app" src="/index.html?mode=single" style="width:1440px;height:900px;border:0"></iframe><pre id="result">RUNNING</pre><script>
const frame=document.getElementById('app');
frame.addEventListener('load',async()=>{
  try {
  const w=frame.contentWindow,d=frame.contentDocument;
  const errors=[];
  w.addEventListener('error',e=>errors.push(e.message||'window error'));
  w.addEventListener('unhandledrejection',e=>errors.push(String(e.reason||'rejection')));
  await new Promise(r=>setTimeout(r,300));
  const blank={values:['ribbonDolp','ribbonER','ribbonTheta','ribbonR2','ribbonBg','ribbonModulation','ribbonRmse'].map(id=>d.getElementById(id).textContent),disabled:d.getElementById('btnExportXlsx').disabled,emptyVisible:getComputedStyle(d.getElementById('emptyWorkspaceState')).display!=='none'};
  const input=d.getElementById('rawDataInput'); input.value=${JSON.stringify(sample)}; input.dispatchEvent(new Event('input',{bubbles:true}));
  await new Promise(r=>setTimeout(r,800));
  const overlayBtn=d.querySelector('[data-view="overlay"]');
  overlayBtn.click();
  await new Promise(r=>setTimeout(r,300));
  const overlayActive=getComputedStyle(d.getElementById('overlayChartCard')).display==='flex'&&w.app.activeView==='overlay'&&Boolean(w.app.overlayManager?.polarData);
  const analysed={groups:w.app.parsedState.groups.map(g=>g.points.length),reused:w.app.parsedState.qualityAudit.reusedSourcePoints,level:w.app.parsedState.qualityAudit.claimLevel,mode:w.app.parsedState.provenance.analysisMode,baseline:w.app.parsedState.provenance.baseline.algorithm,reportable:w.app.parsedState.isReportable,exportEnabled:!d.getElementById('btnExportXlsx').disabled,overlayActive};

  // Exercise integrated Raman Studio & v3.3 WITec features
  w.ramanStudio.setWorkspaceMode('raman');
  await new Promise(r=>setTimeout(r,200));
  d.getElementById('ramanBtnLoadDemo').click();
  await new Promise(r=>setTimeout(r,450));
  const initialPeakCount=w.ramanStudio.extractedList.length;
  const initialCardCount=d.querySelectorAll('#ramanPreviewContainer .raman-win-card').length;
  d.getElementById('ramanSelectSiTemp').value='300';
  d.getElementById('ramanSelectSiTemp').dispatchEvent(new Event('change',{bubbles:true}));
  d.getElementById('ramanBtnCalibSi').click();
  await new Promise(r=>setTimeout(r,250));
  const shiftAfterCal=Number(d.getElementById('ramanInputShiftOffset').value);
  d.getElementById('ramanChkDespike').checked=true;
  d.getElementById('ramanChkDespike').dispatchEvent(new Event('change',{bubbles:true}));
  await new Promise(r=>setTimeout(r,200));
  d.getElementById('ramanSelectRotationDir').value='-1';
  d.getElementById('ramanSelectRotationDir').dispatchEvent(new Event('change',{bubbles:true}));
  await new Promise(r=>setTimeout(r,200));
  w.ramanStudio.applyRefMatrix(w.eval('RamanEngine.createDemoMatrix()'));
  await new Promise(r=>setTimeout(r,250));
  const ramanCheck={
    initialPeakCount,
    initialCardCount,
    shiftAfterCal,
    hasRef:Boolean(w.ramanStudio.refMatrix),
    depolValues:w.ramanStudio.extractedList.map(e=>e.depolRatio),
    summaryRows:d.querySelectorAll('#ramanSummaryBody tr').length,
    presetVal:d.getElementById('ramanSelectScanPreset').value,
    errors
  };

  // Exercise PL (defaults to eV, supports -> nm toggle) workflow in real browser
  d.getElementById('ramanBtnLoadPlDemo').click();
  await new Promise(r=>setTimeout(r,300));
  const plEvMode=w.ramanStudio.spectralMode;
  const plEvCount=w.ramanStudio.extractedList.length;
  const plEvFirstCenter=w.ramanStudio.windows[0]?.center;
  const plEvFirstHw=w.ramanStudio.windows[0]?.halfWidth;
  const plEvCardCount=d.querySelectorAll('#ramanPreviewContainer .raman-win-card').length;
  d.getElementById('ramanBtnConvertPlAxis').click();
  await new Promise(r=>setTimeout(r,300));
  const plCheck={
    plEvMode,
    plEvCount,
    plEvFirstCenter,
    plEvFirstHw,
    plEvCardCount,
    plNmMode:w.ramanStudio.spectralMode,
    plNmFirstCenter:w.ramanStudio.windows[0]?.center,
    previousRefCleared:!w.ramanStudio.refRawMatrix && w.ramanStudio.extractedList.every(item=>item.depolRatio===null),
    errors:errors.slice()
  };

  const el=id=>d.getElementById(id);
  const pause=()=>new Promise(r=>setTimeout(r,40));
  const waitFor=async predicate=>{
    for(let i=0;i<25;i++){if(predicate())return;await pause();}
    throw new Error('Import did not finish');
  };
  const studio=w.ramanStudio;
  let pickerOpened=false;
  const inputClick=el('ramanFileInput').click;
  el('ramanFileInput').click=()=>{pickerOpened=true;};
  el('ramanDropZone').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  el('ramanFileInput').click=inputClick;
  el('ramanBtnPaste').focus();
  el('ramanBtnPaste').click();
  const dialog=el('ramanPasteModal'), draft=el('ramanPasteTextarea');
  const pasteFocused=d.activeElement===draft;
  const currentSpectra=studio.rawMatrix;
  draft.value='Shift,A,B\n100,10,20\n150,,40\n200,50,60';
  el('ramanBtnConfirmPaste').click();
  const invalidPastePreserved=dialog.open && draft.value.includes('150,,40') &&
    el('ramanPasteError').textContent.includes('第 2 列') && studio.rawMatrix===currentSpectra;
  el('ramanBtnCancelPaste').click();
  const pasteFocusRestored=d.activeElement===el('ramanBtnPaste');

  studio.setWorkspaceMode('single');
  const makeBook=sheets=>w.eval('XlsxExporter').createWorkbook(sheets);
  const twoColumn=new w.File([makeBook([{name:'Angle',rows:Array.from({length:361},(_,i)=>[i,100+Math.cos(i/10)])}])],'long-scan.xlsx');
  const chooseFiles=(picker,...files)=>{
    const transfer=new w.DataTransfer();
    files.forEach(file=>transfer.items.add(file));
    picker.files=transfer.files;
    picker.dispatchEvent(new w.Event('change',{bubbles:true}));
  };
  chooseFiles(el('fileInput'),twoColumn);
  await waitFor(()=>w.app.sourceMetadata.fileName==='long-scan.xlsx');
  const singleScan=studio.mode==='single' && w.app.currentRawPoints.length===361 && !el('fileInput').value;
  const keptSingleText=el('rawDataInput').value;
  el('rawDataInput').value='Shift,A,B\n100,1,2\n150,3,4\n200,5,6';
  el('rawDataInput').dispatchEvent(new w.Event('input',{bubbles:true}));
  const matrixPaste=studio.mode==='raman' && studio.rawMatrix.spectrumCount===2 && el('rawDataInput').value===keptSingleText;

  studio.setWorkspaceMode('single');
  const transfer=new w.DataTransfer();
  transfer.items.add(new w.File(['100\n150\n200'],'Scan_X-Axis.txt',{type:'text/plain'}));
  transfer.items.add(new w.File(['1,2\n4,6\n2,3'],'Scan_Y-Axis.txt',{type:'text/plain'}));
  el('chartViewport').dispatchEvent(new w.DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true}));
  await waitFor(()=>studio.rawMatrix?.fileName.includes('Scan_X-Axis'));
  const mergedFromStage=studio.mode==='raman' && studio.rawMatrix.spectrumCount===2;

  const spectralBook=new w.File([makeBook([
    {name:'Notes',rows:[['Export notes']]},
    {name:'First spectrum',rows:[['Shift','A','B'],[100,3,6],[150,5,8],[200,4,7]]},
    {name:'Second spectrum',rows:[['Shift','A','B'],[100,9,6],[150,12,8],[200,10,7]]}
  ])],'spectra.xlsx');
  chooseFiles(el('ramanFileInput'),spectralBook);
  await waitFor(()=>studio.rawMatrix?.fileName==='spectra.xlsx [First spectrum]');
  const sheetPicker=el('ramanSheetSelect');
  sheetPicker.value='Notes';
  sheetPicker.dispatchEvent(new w.Event('change',{bubbles:true}));
  const failedSheetPreserved=sheetPicker.value==='First spectrum' && studio.rawMatrix.fileName==='spectra.xlsx [First spectrum]';
  sheetPicker.value='Second spectrum';
  sheetPicker.dispatchEvent(new w.Event('change',{bubbles:true}));
  const sheetNameStable=studio.rawMatrix.fileName==='spectra.xlsx [Second spectrum]';

  el('ramanAutoPlShift').checked=true;
  el('ramanPlExcitationNm').value='532.047607421875';
  const beforeInvalid=studio.rawMatrix;
  const rejectedAbsolute=!(await studio.loadFiles([new w.File([
    'Absolute wavenumber (cm-1),A,B\n12000,1,2\n13000,4,5\n14000,2,3'
  ],'PL_absolute.csv')])) && studio.rawMatrix===beforeInvalid;
  const rejectedIrregular=!(await studio.loadFiles([new w.File([
    'Photon_Energy_eV,A,B,C\nAngle_deg,0,5,13\n1.4,1,2,3\n1.5,4,5,6\n1.6,2,3,4'
  ],'PL_irregular.csv')])) && studio.rawMatrix===beforeInvalid;
  const validAngleFile=new w.File([
    'Photon_Energy_eV,A,B,C\nAngle_deg,23,18,13\n1.4,1,2,3\n1.5,4,5,6\n1.6,2,3,4'
  ],'PL_angle.csv');
  const importedAngles=await studio.loadFiles([validAngleFile]);
  const cfg=studio.getPolarConfig();
  const keptOpticalAngles=importedAngles && cfg.startAngle===-23 && cfg.stepAngle===5 && cfg.rotationDir===-1 &&
    cfg.opticalFactor===1 && cfg.angleOffset===0 && studio.rawMatrix.importDiagnostics.columnOpticalAnglesDeg.join() === '23,18,13';

  const spikedRows=Array.from({length:30},(_,i)=>[i,100,i===10 || i===20?5100:100,100]);
  const maskMatrix=w.eval('XlsxReader').buildSpectralMatrix(spikedRows,'Raman_mask.txt');
  studio.applyMatrix(maskMatrix);
  el('ramanChkStokesOnly').checked=false;
  el('ramanChkRayleigh').checked=true;
  el('ramanInputRayleighMin').value='58';
  el('ramanInputRayleighMax').value='62';
  el('ramanInputShiftOffset').value='50';
  el('ramanChkDespike').checked=true;
  const masked=studio.prepareWorkingMatrix(studio.rawMatrix);
  const calibratedMaskRespected=masked.shiftAxis[10]===60 && masked.spectra[1][10]===5100 && masked.spectra[1][20]===100;

  studio.setWorkspaceMode('single');
  let finishOldRead;
  const oldImport=w.app.readFiles([{name:'old.txt',arrayBuffer:()=>new Promise(resolve=>{finishOldRead=resolve;})}]);
  await w.app.readFiles([new w.File(['0,7\n1,8\n2,9'],'latest.csv')]);
  finishOldRead(new w.TextEncoder().encode('0,1\n1,2\n2,3').buffer);
  await oldImport;
  const latestImportWins=w.app.sourceMetadata.fileName==='latest.csv';
  await w.app.readFiles([new w.File(['unreadable'],'bad.txt')]);
  const failedFilePreserved=w.app.sourceMetadata.fileName==='latest.csv' && el('ramanToast').dataset.error==='true';
  const importCheck={pickerOpened,pasteFocused,invalidPastePreserved,pasteFocusRestored,singleScan,matrixPaste,mergedFromStage,failedSheetPreserved,sheetNameStable,rejectedAbsolute,rejectedIrregular,keptOpticalAngles,calibratedMaskRespected,latestImportWins,failedFilePreserved};

  document.getElementById('result').textContent=JSON.stringify({blank,analysed,ramanCheck,plCheck,importCheck,errors}); await fetch('/__test_result', { method: 'POST', body: document.getElementById('result').textContent });
  } catch (err) {
    document.getElementById('result').textContent=JSON.stringify({fatal:String(err && err.stack || err)});
    await fetch('/__test_result', { method: 'POST', body: document.getElementById('result').textContent });
  }
});
</script>`;

let complete;
const report = new Promise(resolve => { complete = resolve; });
const server = createServer(async (request, response) => {
  try {
    const urlPath = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    if (urlPath === '/__test_result' && request.method === 'POST') {
      const chunks = [];
      for await (const content of request) chunks.push(content);
      complete(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      response.writeHead(204);
      response.end();
      return;
    }
    if (urlPath === '/__browser_test__.html') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); response.end(runner); return;
    }
    const relative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '');
    const absolute = path.resolve(relative);
    if (!absolute.startsWith(path.resolve('.'))) throw new Error('invalid path');
    const body = await readFile(absolute);
    response.writeHead(200, { 'Content-Type': mime[path.extname(absolute)] || 'application/octet-stream' }); response.end(body);
  } catch { response.writeHead(404); response.end('not found'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

let chrome;
let deadline;
try {
  chrome = spawn(chromePath, [
    '--headless=new', '--disable-gpu',
    ...(process.env.POLARISVIEW_TEST_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-breakpad'] : []),
    '--incognito', '--disable-extensions', '--no-first-run', '--remote-debugging-pipe',
    'http://127.0.0.1:' + port + '/__browser_test__.html'
  ], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  let stderr = '';
  chrome.stderr.on('data', chunk => { stderr += chunk; });
  const result = await Promise.race([
    report,
    new Promise((_, reject) => {
      chrome.once('error', reject);
      chrome.once('close', code => reject(new Error('Browser exited ' + code + ': ' + stderr)));
      deadline = setTimeout(() => reject(new Error('Timed out waiting for browser-smoke: ' + stderr)), 45000);
    })
  ]);
  assert.ok(!result.fatal, `Browser runner fatal error: ${result.fatal}`);
  assert.deepEqual(result.blank.values, Array(7).fill('—'));
  assert.equal(result.blank.disabled, true);
  assert.equal(result.blank.emptyVisible, true);
  assert.deepEqual(result.analysed.groups, [36, 37]);
  assert.equal(result.analysed.reused, 0);
  assert.equal(result.analysed.level, 'supported');
  assert.equal(result.analysed.mode, 'independent_cycles');
  assert.equal(result.analysed.baseline, 'none');
  assert.equal(result.analysed.reportable, true);
  assert.equal(result.analysed.exportEnabled, true);
  assert.equal(result.analysed.overlayActive, true);
  assert.deepEqual(result.ramanCheck.errors, []);
  assert.equal(result.ramanCheck.initialPeakCount, 3);
  assert.equal(result.ramanCheck.initialCardCount, 3);
  assert.ok(Math.abs(result.ramanCheck.shiftAfterCal - 0.7) < 0.5, `Unexpected Si shiftOffset: ${result.ramanCheck.shiftAfterCal}`);
  assert.equal(result.ramanCheck.hasRef, true);
  assert.equal(result.ramanCheck.summaryRows, 3);
  assert.ok(result.ramanCheck.depolValues.every(v => Number.isFinite(v) && Math.abs(v - 1.0) < 0.05));
  assert.equal(result.ramanCheck.presetVal, 'witec_73_360');
  assert.deepEqual(result.plCheck.errors, []);
  assert.equal(result.plCheck.plEvMode, 'pl_ev');
  assert.equal(result.plCheck.plEvCount, 2);
  assert.ok(result.plCheck.plEvFirstCenter > 1.65 && result.plCheck.plEvFirstCenter < 2.0, `Unexpected PL eV center: ${result.plCheck.plEvFirstCenter}`);
  assert.ok(result.plCheck.plEvFirstHw > 0.005 && result.plCheck.plEvFirstHw < 0.1, `Unexpected PL eV halfWidth: ${result.plCheck.plEvFirstHw}`);
  assert.equal(result.plCheck.plEvCardCount, 2);
  assert.equal(result.plCheck.plNmMode, 'pl_nm');
  assert.ok(result.plCheck.plNmFirstCenter > 630 && result.plCheck.plNmFirstCenter < 740, `Unexpected PL nm center: ${result.plCheck.plNmFirstCenter}`);
  assert.equal(result.plCheck.previousRefCleared, true);
  assert.deepEqual(result.errors, []);
  for (const [name, passed] of Object.entries(result.importCheck)) assert.equal(passed, true, name);
  console.log('PASS browser: single-channel analysis, overlay, Raman/PL, keyboard import, Excel sheets, WITec drop, and failed or stale imports');
} finally {
  chrome?.kill();
  clearTimeout(deadline);
  server.close();
}
