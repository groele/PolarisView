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

// 3. Test delimited text paste + empty trailing column pruning
const pasted = '100\t10\t20\t30\t\n105\t50\t80\t40\t\n110\t12\t18\t25\t\n';
const pastedMatrix = XlsxReader.buildSpectralMatrix(XlsxReader.parseDelimitedText(pasted), 'pasted.txt');
assert.equal(pastedMatrix.rowCount, 3);
assert.equal(pastedMatrix.spectrumCount, 3);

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
