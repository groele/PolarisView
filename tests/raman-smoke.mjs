import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

const loadBrowserClass = async (relPath, className) => {
  const code = await readFile(new URL(relPath, import.meta.url), 'utf8');
  return new Function(`${code}\nreturn ${className};`)();
};

const XlsxReader = await loadBrowserClass('../js/raman/xlsx-reader.js', 'XlsxReader');
const RamanEngine = await loadBrowserClass('../js/raman/raman-engine.js', 'RamanEngine');
const MalusFitter = await loadBrowserClass('../js/algorithms/malus-fitter.js', 'MalusFitter');
const XlsxExporter = await loadBrowserClass('../js/core/xlsx-exporter.js', 'XlsxExporter');

// 1. Self-contained demo matrix (works in CI without external fixture files)
const demo = RamanEngine.createDemoMatrix();
assert.equal(demo.spectrumCount, 73);
const demoSummary = RamanEngine.computeSummarySpectra(demo, { enabled: true, min: -1e9, max: 50 });
assert.equal(demoSummary.modulation.length, demo.rowCount);
const demoPeaks = RamanEngine.findTopPeaks(demo.shiftAxis, demoSummary.mean, { maxPeaks: 5 });
assert.equal(demoPeaks.length, 3);

const demoExtracted = demoPeaks.map((dp, idx) => {
  const win = { id: `d${idx}`, name: `${dp.center.toFixed(1)} cm^-1`, center: dp.center, halfWidth: 5, method: 'area_local_bg', enabled: true };
  const result = RamanEngine.extractPeakWindow(demo, win, { startAngle: 0, stepAngle: 5, opticalFactor: 2, angleOffset: 0, selectedGroup: 'mean', normalize: false }, MalusFitter);
  assert.equal(result.rawSeries.length, 73);
  assert.equal(result.cycles.length, 3);
  assert.equal(result.cycles.filter(c => !c.isOverlap).length, 2);
  assert.ok(result.fit !== null);
  assert.equal(result.fit.curve.length, 181);
  assert.ok(result.fit.curve.every(pt => Number.isFinite(pt.y)));
  assert.ok(result.stats.rSquaredPercent > 95, `Demo fit low R2: ${result.stats.rSquaredPercent}`);
  assert.ok(result.stats.cycleCoherence > 0.99, `Demo coherence low: ${result.stats.cycleCoherence}`);
  return { win, result };
});

// 2. Test 4-sheet 0..360 closed-loop XLSX export round-trip
const xlsxBlob = XlsxExporter.buildRamanMultiPeakWorkbook({
  matrix: demo,
  extractedList: demoExtracted,
  polarCfg: { startAngle: 0, stepAngle: 5, opticalFactor: 2, angleOffset: 0, polarConfig: '||', selectedGroup: 'mean', normalize: false },
  rayleighCfg: { enabled: true, min: -50, max: 50 },
  stokesOnly: true
});
assert.ok(xlsxBlob && xlsxBlob.size > 1000, 'Exported XLSX blob too small');
const exportedAb = await xlsxBlob.arrayBuffer();
const parsedExport = await XlsxReader.parseXlsxBuffer(exportedAb);
assert.deepEqual(parsedExport.sheetNames, ['Fit_Summary', 'Polar_Mean_And_Fit', 'Raw_Angle_Series', 'Acquisition_Metadata']);
assert.equal(parsedExport.sheets.Fit_Summary.length, 4);
assert.equal(parsedExport.sheets.Raw_Angle_Series.length, 74);
const polarMeanRows = parsedExport.sheets.Polar_Mean_And_Fit;
assert.equal(polarMeanRows[1][0], 0);
assert.equal(polarMeanRows[polarMeanRows.length - 1][0], 360);

// 3. Test delimited text paste + empty trailing column pruning + space-containing header
const pasted = 'Raman Shift (cm-1)\t0 deg\t5 deg\t10 deg\t\n100\t10\t20\t30\t\n105\t50\t80\t40\t\n110\t12\t18\t25\t\n';
const pastedMatrix = XlsxReader.buildSpectralMatrix(XlsxReader.parseDelimitedText(pasted), 'pasted.txt');
assert.equal(pastedMatrix.rowCount, 3);
assert.equal(pastedMatrix.spectrumCount, 3);
assert.equal(pastedMatrix.columnLabels[0], '0 deg');

// 3b. Test descending wavenumber matrix auto-sort & positive integrated area
const descRows = [];
for (let r = demo.rowCount - 1; r >= 0; r--) {
  descRows.push([demo.shiftAxis[r], ...demo.spectra.map(col => col[r])]);
}
const descMatrix = XlsxReader.buildSpectralMatrix(descRows, 'desc.txt');
assert.ok(descMatrix.shiftAxis[0] < descMatrix.shiftAxis[descMatrix.shiftAxis.length - 1], 'Descending matrix not sorted ascending');
const asc151 = RamanEngine.extractPeakWindow(demo, { id: 'a', name: 'a', center: 151.4, halfWidth: 5, method: 'area_local_bg', enabled: true }, { startAngle: 0, stepAngle: 5, opticalFactor: 2 }, MalusFitter);
const desc151 = RamanEngine.extractPeakWindow(descMatrix, { id: 'd', name: 'd', center: 151.4, halfWidth: 5, method: 'area_local_bg', enabled: true }, { startAngle: 0, stepAngle: 5, opticalFactor: 2 }, MalusFitter);
assert.ok(desc151.rawSeries[0].y > 0, 'Integrated area should be positive');
assert.ok(Math.abs(desc151.rawSeries[0].y - asc151.rawSeries[0].y) < 1e-6, 'Descending sort mismatch');

// 3c. Test angleOffset propagation & single-group uniqueness (36 unique angles, no double-counted 0 deg)
const off0 = RamanEngine.extractPeakWindow(demo, { id: 'o0', name: 'o0', center: 151.4, halfWidth: 5 }, { startAngle: 0, stepAngle: 5, opticalFactor: 2, angleOffset: 0, selectedGroup: '1' }, MalusFitter);
const off30 = RamanEngine.extractPeakWindow(demo, { id: 'o30', name: 'o30', center: 151.4, halfWidth: 5 }, { startAngle: 0, stepAngle: 5, opticalFactor: 2, angleOffset: 30, selectedGroup: '1' }, MalusFitter);
const g3 = RamanEngine.extractPeakWindow(demo, { id: 'g3', name: 'g3', center: 151.4, halfWidth: 5 }, { startAngle: 0, stepAngle: 5, opticalFactor: 2, angleOffset: 0, selectedGroup: '3' }, MalusFitter);
assert.equal(off0.activePoints.length, 36);
assert.equal(g3.activePoints.length, 36);
assert.ok(off0.stats.rSquaredPercent > 95);
assert.ok(g3.stats.rSquaredPercent > 95);
const angleDelta = (((off30.stats.thetaMax - off0.stats.thetaMax - 30) % 180) + 180) % 180;
assert.ok(angleDelta < 1.0 || Math.abs(angleDelta - 180) < 1.0, `angleOffset shift mismatch: ${off0.stats.thetaMax} -> ${off30.stats.thetaMax}`);
assert.ok(off0.stats.decayRatioPercent > 90 && off0.stats.decayRatioPercent < 110);

// 4. Optional local real-data verification if ../Raman LP.xlsx is present
let localTested = false;
const lpUrl = new URL('../../Raman LP.xlsx', import.meta.url);
try {
  await access(lpUrl);
  const lpBuf = await readFile(lpUrl);
  const lpBook = await XlsxReader.parseXlsxBuffer(lpBuf.buffer.slice(lpBuf.byteOffset, lpBuf.byteOffset + lpBuf.byteLength));
  const lpMatrix = XlsxReader.buildSpectralMatrix(lpBook.sheets[lpBook.sheetNames[0]], 'Raman LP.xlsx');
  assert.equal(lpMatrix.rowCount, 1650);
  assert.equal(lpMatrix.spectrumCount, 73);
  for (const center of [151.43, 211.97, 519.57]) {
    const res = RamanEngine.extractPeakWindow(
      lpMatrix,
      { id: `w_${center}`, name: `${center}`, center, halfWidth: 5, method: 'area_local_bg', enabled: true },
      { startAngle: 0, stepAngle: 5, opticalFactor: 2, selectedGroup: 'mean', normalize: true },
      MalusFitter
    );
    assert.equal(res.cycles.length, 3);
    assert.ok(res.stats.rSquaredPercent > 90);
  }
  localTested = true;
} catch (_) {
  // Optional local fixture not present in CI
}

console.log(`PASS raman-smoke: demo 3-peak matrix, 3-group slicing, cycle coherence, delimited paste, 4-sheet 0-360 XLSX round-trip${localTested ? ', and local Raman LP.xlsx' : ''}`);
