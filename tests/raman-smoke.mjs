import '../js/core/spectral-math.js';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

const loadBrowserClass = async (relPath, className, dependencies = {}) => {
  const code = await readFile(new URL(relPath, import.meta.url), 'utf8');
  return new Function(...Object.keys(dependencies), `${code}\nreturn ${className};`)(...Object.values(dependencies));
};

const XlsxReader = await loadBrowserClass('../js/raman/xlsx-reader.js', 'XlsxReader');
const RamanEngine = await loadBrowserClass('../js/raman/raman-engine.js', 'RamanEngine');
const MalusFitter = await loadBrowserClass('../js/algorithms/malus-fitter.js', 'MalusFitter');
const XlsxExporter = await loadBrowserClass('../js/core/xlsx-exporter.js', 'XlsxExporter', { RamanEngine });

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

// 2. Test 5-sheet XLSX export, including the 0..360 angle grid and group styling.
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
assert.deepEqual(parsedExport.sheetNames, ['Acquisition_Metadata', 'Fit_Summary', 'Polar_Mean_And_Fit', 'Raw_Angle_Series', 'Mean_Summary']);
assert.equal(parsedExport.sheets.Fit_Summary.length, 4);
assert.equal(parsedExport.sheets.Raw_Angle_Series.length, 74);
const polarMeanRows = parsedExport.sheets.Polar_Mean_And_Fit;
assert.equal(polarMeanRows[1][0], 0);
assert.equal(polarMeanRows[polarMeanRows.length - 1][0], 360);

const assertMeanProjection = sheets => {
  const detail = sheets.Polar_Mean_And_Fit;
  const columns = detail[0].flatMap((label, index) => index === 0 || label.endsWith('_Mean') ? [index] : []);
  assert.deepEqual(sheets.Mean_Summary, detail.map(row => columns.map(index => row[index])));
};
assertMeanProjection(parsedExport.sheets);
assert.equal(parsedExport.sheets.Mean_Summary[0].length, demoExtracted.length + 1);

const xlsxXml = await XlsxReader.unzipEntries(new Uint8Array(exportedAb));
const decodeEntry = name => new TextDecoder().decode(xlsxXml.get(name));
const polarXml = decodeEntry('xl/worksheets/sheet3.xml');
const cellStyle = ref => Number(polarXml.match(new RegExp('<c r="' + ref + '" s="(\\d+)"'))?.[1]);
const firstGroupHeaders = ['B1', 'C1', 'D1'].map(cellStyle);
const firstGroupBody = ['B2', 'C2', 'D2'].map(cellStyle);
assert.ok([...firstGroupHeaders, ...firstGroupBody].every(Number.isInteger));
assert.equal(new Set(firstGroupHeaders).size, 3);
assert.equal(new Set(firstGroupBody).size, 3);
assert.deepEqual(['H1', 'I1', 'J1'].map(cellStyle), firstGroupHeaders);
assert.deepEqual(['H2', 'I2', 'J2'].map(cellStyle), firstGroupBody);
assert.ok(!firstGroupHeaders.includes(cellStyle('E1')));
assert.equal(cellStyle('F1'), cellStyle('G1'));
assert.notEqual(cellStyle('E1'), cellStyle('F1'));
assert.match(polarXml, /<pane xSplit="1" ySplit="1" topLeftCell="B2"/);
assert.match(decodeEntry('xl/worksheets/sheet5.xml'), /<tabColor rgb="FF533476"/);
assert.match(decodeEntry('xl/worksheets/sheet5.xml'), /<pane xSplit="1" ySplit="1" topLeftCell="B2"/);

const subsetExport = await XlsxExporter.buildRamanMultiPeakWorkbook({
  matrix: demo,
  extractedList: demoExtracted.map(({ win, result }) => ({
    win, result: { ...result, activePoints: result.meanCycle.slice(1, 3) }
  }))
}).arrayBuffer();
const subsetSheets = (await XlsxReader.parseXlsxBuffer(subsetExport)).sheets;
assertMeanProjection(subsetSheets);
const firstSubsetAngle = demoExtracted[0].result.meanCycle[0];
assert.deepEqual(subsetSheets.Mean_Summary[1].slice(0, 2), [
  firstSubsetAngle.angle, firstSubsetAngle.yNorm
]);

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

// 3d. Test WITec ASCII [Header]/[Data] parsing & metadata extraction
const witecAscii = [
  '[Header]',
  'FileName = ReS2_flake_01.wip',
  'Excitation Wavelength : 532.04 nm',
  'Integration Time = 2.5 s',
  'Grating = 1800 g/mm',
  '[Data]',
  '100.0\t120\t140\t160',
  '151.4\t520\t380\t240',
  '520.7\t800\t790\t810'
].join('\r\n');
const witecParsed = XlsxReader.parseDelimitedTextWithMeta(witecAscii);
assert.equal(witecParsed.rows.length, 3);
assert.equal(witecParsed.meta.Grating, '1800 g/mm');
assert.equal(witecParsed.meta['Integration Time'], '2.5 s');
const witecMatrix = XlsxReader.buildSpectralMatrix(witecParsed.rows, 'witec_ascii.txt', witecParsed.meta);
assert.equal(witecMatrix.rowCount, 3);
assert.equal(witecMatrix.spectrumCount, 3);
assert.equal(witecMatrix.witecMeta.Grating, '1800 g/mm');

// 3e. Test WITec dual-file (X-Axis + Y-Axis) and multi-file single-spectrum natural-order merge
const mergedXY = XlsxReader.mergeTextFiles([
  { name: 'Scan_Y-Axis.txt', text: '10\t20\t30\n50\t80\t40\n12\t18\t25\n' },
  { name: 'Scan_X-Axis.txt', text: '[Header]\nLaser = 532 nm\n[Data]\n100\n150\n200\n' }
]);
assert.equal(mergedXY.rowCount, 3);
assert.equal(mergedXY.spectrumCount, 3);
assert.equal(mergedXY.shiftAxis[1], 150);
assert.equal(mergedXY.spectra[1][1], 80);
assert.equal(mergedXY.witecMeta.Laser, '532 nm');
assert.throws(() => XlsxReader.mergeTextFiles([
  { name: 'Session1_X-Axis.txt', text: '100\n150\n200' },
  { name: 'Session2_Y-Axis.txt', text: '10,20\n30,40\n50,60' }
]), /同一次导出/);
assert.throws(() => XlsxReader.mergeTextFiles([
  { name: 'grid.txt', text: '100\n150\n200' },
  { name: 'spectrum.txt', text: '100,20\n150,40\n200,60' }
]), /相同文件名前缀/);

const mergedMulti = XlsxReader.mergeTextFiles([
  { name: 'angle_10deg.txt', text: '100\t30\n150\t300\n200\t35\n' },
  { name: 'angle_0deg.txt', text: '100\t10\n150\t100\n200\t15\n' },
  { name: 'angle_2deg.txt', text: '100\t20\n150\t200\n200\t25\n' }
]);
assert.equal(mergedMulti.spectrumCount, 3);
assert.deepEqual(mergedMulti.columnLabels, ['angle_0deg', 'angle_2deg', 'angle_10deg']);
assert.equal(mergedMulti.spectra[0][1], 100);
assert.equal(mergedMulti.spectra[1][1], 200);
assert.equal(mergedMulti.spectra[2][1], 300);

assert.throws(() => XlsxReader.mergeTextFiles([
  { name: 'Scan_X-Axis.txt', text: '100\n150\n200\n250' },
  { name: 'Scan_Y-Axis.txt', text: '10,20\n30,40\n50,60' }
]), /数据行数不一致/);
const sparseRows = XlsxReader.parseDelimitedText('Shift,A,B\n100,10,20\n150,,40\n200,50,60');
assert.deepEqual(sparseRows[2], [150, '', 40]);
assert.equal(XlsxReader.hasMatrixColumns(sparseRows), true);
assert.throws(() => XlsxReader.buildSpectralMatrix(sparseRows), /第 3 行、第 2 列/);
const shiftedInterior = XlsxReader.mergeTextFiles([
  { name: 'angle_0.txt', text: '100,0\n150,0\n200,0' },
  { name: 'angle_1.txt', text: '100,100\n160,160\n200,200' }
]);
assert.equal(shiftedInterior.spectra[1][1], 150);

assert.throws(() => XlsxReader.buildSpectralMatrix([[100, 1], [110, 2], [110, 3], [120, 5]]), /重复横轴/);
assert.throws(() => XlsxReader.buildSpectralMatrix([[100, 1], ['bad', 2], [110, 3], [120, 4]]), /第 2 行的横轴无效/);
assert.throws(() => XlsxReader.mergeTextFiles([
  { name: '0.txt', text: '100,0\n150,0\n200,0' },
  { name: '1.txt', text: '120,120\n160,160\n200,200' }
]), /需要外推/);
assert.deepEqual(XlsxReader.parseWorksheetXml(
  '<row r="1"><c r="A1"/><c r="B1"><v>2</v></c></row>', []
), [[null, 2]]);
assert.throws(() => XlsxReader.parseWorksheetXml('<row r="1048577"></row>', []), /行号无效/);
assert.throws(() => XlsxReader.parseWorksheetXml('<row r="1"><c r="XFE1"><v>1</v></c></row>', []), /单元格位置无效/);

const invalidWindow = RamanEngine.extractPeakWindow(demo,
  { center: demo.shiftMax + 100, halfWidth: 1, method: 'area_raw' }, {}, MalusFitter);
assert.equal(invalidWindow.window.valid, false);
assert.equal(invalidWindow.fit, null);
assert.equal(invalidWindow.rawSeries.length, 0);
const maskedWindow = RamanEngine.extractPeakWindow(demo,
  { center: 152, halfWidth: 5, method: 'area_raw' },
  { spectralMask: { enabled: true, min: 150, max: 156 } }, MalusFitter);
assert.match(maskedWindow.window.reason, /屏蔽区间重叠/);
// Excluded light must not become a background anchor just outside an otherwise valid window.
for (const method of ['area_local_bg','area_min_bg','peak_local_bg']) {
  for (const side of [0,4]) {
    const signal = [1,1,6,1,1];
    signal[side] = method === 'area_min_bg' ? -1e6 : 1e6;
    const out = RamanEngine.extractPeakWindow({shiftAxis:[0,1,2,3,4],spectra:[signal]},
      {center:2,halfWidth:1,method}, {spectralMask:{enabled:true,min:side-0.01,max:side+0.01}});
    assert.equal(out.window.pointCount,3);
    assert.equal(out.rawSeries[0].y,5);
  }
}
const smallPeak = RamanEngine.extractPeakWindow({shiftAxis:[0,1,2,3,4,5,6],spectra:[[0,1e17,0,1,0,-1e17,0]]},
  {center:3,halfWidth:3,method:'area_raw'});
assert.equal(smallPeak.rawSeries[0].y,1);
const handoff = {x:[3,2,1],Y:[[1.0000000000000002,0,-3],[5,2,-100]],labels:['left','right'],angles:[20,15],title:'Photon_Energy (eV)'};
const direct = XlsxReader.fromProcessedColumns(handoff,'handoff');
const table = XlsxReader.buildSpectralMatrix([[handoff.title,...handoff.labels],['Angle_deg',...handoff.angles],
  ...handoff.x.map((v,i)=>[v,...handoff.Y.map(y=>y[i])])],'handoff');
assert.deepEqual(direct,table);
handoff.Y[0][0]=999;
assert.equal(direct.spectra[0][2],1.0000000000000002);
for (const bad of [{x:[3,3,2]},{x:[2,1,3]},{Y:[[3,2,1],[1,NaN,2]]},{Y:[[1],[1,2,3]]},{angles:[0]}])
  assert.throws(()=>XlsxReader.fromProcessedColumns({...handoff,...bad},'invalid'));
const tablePayload = {matrix:demo,spectralMode:'raman_cm',polarCfg:{startAngle:15,stepAngle:5,opticalFactor:2,rotationDir:-1,angleOffset:1.25}};
const sheetsForFile = XlsxExporter.buildProcessedSpectrumMatrixSheets(tablePayload);
const derivedMeta = Object.fromEntries(XlsxExporter.buildProcessedSpectrumMatrixSheets({
  ...tablePayload, matrix:{...demo,sourceKind:'matrix_filter'}
})[0].rows);
assert.match(derivedMeta.Input_Origin,/DERIVED/);
assert.match(derivedMeta.Calibration_Status,/CALIBRATED/);
const noOffset = Object.fromEntries(XlsxExporter.buildProcessedSpectrumMatrixSheets({
  ...tablePayload, polarCfg:{...tablePayload.polarCfg,angleOffset:0}, matrix:{...demo,sourceKind:'matrix_filter'}
})[0].rows);
assert.match(noOffset.Input_Origin,/DERIVED/);
assert.doesNotMatch(noOffset.Calibration_Status,/RAW|CALIBRATED/);
assert.doesNotMatch(noOffset.Calibration_Notice,/未修改的原始/);
assert.doesNotMatch(derivedMeta.Calibration_Notice,/未修改的原始/);
assert.equal(RamanEngine.computeSummarySpectra({shiftAxis:[1],spectra:[[1e17],[1],[-1e17]]}).mean[0],1/3);
assert.deepEqual(XlsxExporter.buildSpectralTables(tablePayload),sheetsForFile.slice(1,-1));
console.log('PASS masked shoulders, signed area, lossless column transfer and shared workbook grouping');
const overlapMatrix = {
  shiftAxis: [100, 101, 102, 103, 104],
  shiftMin: 100, shiftMax: 104, rowCount: 5, spectrumCount: 9,
  spectra: Array.from({ length: 9 }, (_, i) => [0, i === 4 ? 400 : 0, i === 4 ? 400 : 0, i === 4 ? 400 : 0, 0])
};
const period = RamanEngine.extractPeakWindow(overlapMatrix, { center: 102, halfWidth: 2, method: 'area_raw' },
  { opticalFactor: 1, stepAngle: 90 }, MalusFitter);
assert.equal(period.cycles[0].points.at(-1).index, period.cycles[1].points[0].index);
assert.equal(period.meanCycle.find(pt => pt.angle === 0).y, 300);
assert.equal(period.rawSeries[4].cycleIndex, 2);
const cycleWorkbook = XlsxExporter.buildProcessedMatrixWorkbook({ matrix: overlapMatrix, polarCfg: { opticalFactor: 1, stepAngle: 90 } });
const cycleSheets = (await XlsxReader.parseXlsxBuffer(await cycleWorkbook.arrayBuffer())).sheets;
assert.equal(cycleSheets.Groups_Mean_Matrix[3][1], 100, '0° mean gives equal weight to each independent cycle');
assert.equal(cycleSheets.Groups_Mean_Matrix[3].at(-1), 100, '360° is the display closure of the mean');

const weak = XlsxReader.buildSpectralMatrix(Array.from({ length: 3 }, (_, i) => [100 + i,
  ...Array.from({ length: 36 }, (_, j) => 1e-8 * (1 + 0.5 * Math.cos(j * Math.PI / 9) + 0.2 * Math.cos(j * Math.PI / 3)))
]), 'weak-signal');
const weakWin = { center: 101, halfWidth: 1, method: 'area_raw', enabled: true, name: 'weak' };
const weakResult = RamanEngine.extractPeakWindow(weak, weakWin, { opticalFactor: 1, stepAngle: 10 }, MalusFitter);
assert.equal(MalusFitter.fitMalusLaw(weakResult.rawSeries.map(p => ({ angle: p.opticalAngle, y: 1e-8 }))), null);
assert.ok(weakResult.stats.fitMin > 0 && weakResult.stats.fitMax > weakResult.stats.fitMin);
assert.ok(weakResult.stats.rmse > 0 && weakResult.stats.rSquaredPercent > 80 && weakResult.stats.rSquaredPercent < 95);
const weakWorkbook = XlsxExporter.buildRamanMultiPeakWorkbook({ matrix: weak, extractedList: [{ win: weakWin, result: weakResult }] });
const weakSheets = (await XlsxReader.parseXlsxBuffer(await weakWorkbook.arrayBuffer())).sheets;
assert.equal(weakSheets.Mean_Summary[1][1], weakResult.meanCycle[0].yNorm);

// 3f. Test non-destructive cosmic ray removal + Si 520.7 calibration + CW rotation direction
const spikedSpectra = demo.spectra.map(col => Float64Array.from(col));
const spikeSpecIdx = 12;
const spikeRowIdx = 350; // 300 cm^-1 flat region
const origVal = spikedSpectra[spikeSpecIdx][spikeRowIdx];
spikedSpectra[spikeSpecIdx][spikeRowIdx] = origVal + 5000;
const spikedMatrix = { ...demo, spectra: spikedSpectra };
const despikeRes = RamanEngine.removeCosmicRays(spikedMatrix, { rayleighMin: -50, rayleighMax: 50 });
assert.ok(despikeRes.repairedPixels >= 1, 'Cosmic ray spike should be detected and repaired');
assert.ok(Math.abs(despikeRes.matrix.spectra[spikeSpecIdx][spikeRowIdx] - origVal) < 20, 'Repaired pixel should match neighbors');
assert.equal(spikedMatrix.spectra[spikeSpecIdx][spikeRowIdx], origVal + 5000, 'Input matrix must stay immutable');

const siCal = RamanEngine.detectSiCalibrationOffset(demo, 520.7);
assert.equal(siCal.found, true);
assert.ok(Math.abs(siCal.detectedShift - 520) <= 1, `Unexpected demo Si peak: ${siCal.detectedShift}`);
const calMatrix = RamanEngine.applyShiftOffset(demo, siCal.offset);
const siAfter = RamanEngine.detectSiCalibrationOffset(calMatrix, 520.7);
assert.ok(Math.abs(siAfter.detectedShift - 520.7) < 0.05, `Calibrated Si peak mismatch: ${siAfter.detectedShift}`);

const ccwRes = RamanEngine.extractPeakWindow(demo, { id: 'dir1', name: '151.4', center: 151.4, halfWidth: 5 }, { startAngle: 0, stepAngle: 5, opticalFactor: 2, rotationDir: 1, selectedGroup: 'mean' }, MalusFitter);
const cwRes = RamanEngine.extractPeakWindow(demo, { id: 'dir2', name: '151.4', center: 151.4, halfWidth: 5 }, { startAngle: 0, stepAngle: 5, opticalFactor: 2, rotationDir: -1, selectedGroup: 'mean' }, MalusFitter);
const mirroredExpected = (180 - (ccwRes.stats.thetaMax % 180)) % 180;
const cwDiff = Math.min(Math.abs(cwRes.stats.thetaMax - mirroredExpected), 180 - Math.abs(cwRes.stats.thetaMax - mirroredExpected));
assert.ok(cwDiff < 1.0, `CW rotationDir mirroring mismatch: CCW=${ccwRes.stats.thetaMax}, CW=${cwRes.stats.thetaMax}`);

// 3g. Test dual-config (|| + perp) XLSX workbook export with metadata & depolarization ratio
const dualBlob = XlsxExporter.buildRamanMultiPeakWorkbook({
  matrix: { ...calMatrix, witecMeta: { Grating: '1800 g/mm' } },
  refMatrix: calMatrix,
  extractedList: [{ win: { id: 'p1', name: '151.4 cm^-1', center: 151.4, halfWidth: 5, method: 'area_local_bg', enabled: true }, result: ccwRes, refResult: cwRes, depolRatio: 0.42 }],
  polarCfg: { startAngle: 0, stepAngle: 5, opticalFactor: 2, angleOffset: 0, rotationDir: -1, polarConfig: '||', selectedGroup: 'mean', normalize: false },
  rayleighCfg: { enabled: true, min: -50, max: 50 },
  stokesOnly: true,
  shiftOffset: siCal.offset,
  despikeEnabled: true,
  despikeInfo: { repairedPixels: 1, affectedSpectra: 1 }
});
const dualAb = await dualBlob.arrayBuffer();
const dualParsed = await XlsxReader.parseXlsxBuffer(dualAb);
assert.equal(dualParsed.sheetNames[0], 'Acquisition_Metadata', 'Acquisition_Metadata must be the first sheet');
assert.ok(dualParsed.sheets.Fit_Summary[0].includes('Depol_Ratio_rho'));
assert.ok(dualParsed.sheets.Fit_Summary[0].includes('Fit_Theta_Max_deg_Primary'));
assert.ok(dualParsed.sheets.Fit_Summary[0].includes('Measured_Theta_Max_deg_Ref'));
assert.ok(dualParsed.sheets.Raw_Angle_Series[0].includes('Raw_Optical_Angle_deg'));
assert.ok(dualParsed.sheets.Raw_Angle_Series[0].includes('Calibrated_Optical_Angle_deg'));
const dualMeta = Object.fromEntries(dualParsed.sheets.Acquisition_Metadata.slice(1).map(r => [r[0], r[1]]));
assert.ok(String(dualMeta.Calibration_Status || '').includes('已校对'));
assert.ok(String(dualMeta.Calibration_Notice || '').includes('经过校对'));
assert.ok(String(dualMeta.Processing_Operations_Log || '').includes('[1]'));

{
  const shiftAxis = Array.from({length:101}, (_,i) => i);
  const peak = shiftAxis.map(i => 100 + 500*Math.exp(-((i-50)**2)/8));
  peak[15] += 300;
  const blank = shiftAxis.map(() => 0);
  const specimen = {shiftAxis, spectra:[blank, peak, blank]};
  const repaired = RamanEngine.removeCosmicRays(specimen, {rayleighEnabled:false});
  assert.equal(repaired.repairedPixels, 1);
  assert.equal(repaired.matrix.spectra[1][50], 600);
  assert.equal(repaired.matrix.spectra[1][15], 100);
  assert.equal(RamanEngine.removeCosmicRays(specimen, {rayleighMin:16, rayleighMax:20}).repairedPixels, 0);

  // Multi-pixel CCD cosmic rays (width 3 and 5) + genuine narrow polarized peak preservation.
  const baseLine = shiftAxis.map(i => 100 + 0.4 * i);
  const narrowPeak = (amp) => baseLine.map((v, i) => v + amp * Math.exp(-((i - 70) ** 2) / 1.8));
  const multiSpecs = [narrowPeak(180), narrowPeak(240), narrowPeak(420), narrowPeak(260), narrowPeak(190)];
  // 3-pixel cosmic ray in middle spectrum
  multiSpecs[2][25] += 260; multiSpecs[2][26] += 1100; multiSpecs[2][27] += 480;
  // 5-pixel charge-blooming cosmic ray in first spectrum
  multiSpecs[0][40] += 180; multiSpecs[0][41] += 920; multiSpecs[0][42] += 3200; multiSpecs[0][43] += 1400; multiSpecs[0][44] += 120;
  const multiRes = RamanEngine.removeCosmicRays({ shiftAxis, spectra: multiSpecs }, { rayleighEnabled: false });
  assert.equal(multiRes.affectedSpectra, 2, 'Both cosmic-ray affected spectra should be repaired');
  assert.equal(multiRes.repairedPixels, 8, 'All 3+5 blooming cosmic-ray pixels should be repaired');
  for (const r of [25, 26, 27]) {
    assert.ok(Math.abs(multiRes.matrix.spectra[2][r] - baseLine[r]) < 2, `Repaired row ${r} should match continuum`);
  }
  for (const r of [40, 41, 42, 43, 44]) {
    assert.ok(Math.abs(multiRes.matrix.spectra[0][r] - baseLine[r]) < 2, `Repaired first-spectrum row ${r} should match continuum`);
  }
  // Genuine narrow polarized peak at row 70 (even with ~1.7x angle jump) must remain completely untouched
  assert.equal(multiRes.matrix.spectra[2][70], multiSpecs[2][70], 'Genuine narrow polarized peak must not be clipped');
  for (const axis of [shiftAxis, shiftAxis.toReversed(), shiftAxis.slice(0, 80)]) {
    const ramp = {shiftAxis:axis, spectra:[axis.map(i => 100+2*i)]};
    const bg = RamanEngine.subtractMatrixBaseline(ramp, 'linear_ends');
    assert.ok(bg.matrix.spectra[0].every(v => Math.abs(v)<1e-10));
  }
  const clamped = RamanEngine.subtractMatrixBaseline({shiftAxis, spectra:[shiftAxis]}, 'custom_const',
    {customValue:25.001, clampZero:true, rayleighEnabled:true, rayleighMin:0, rayleighMax:10});
  assert.equal(clamped.clippedActivePoints, 15);
  assert.equal(clamped.negativePercent, 100*15/90);
  assert.ok(Math.abs(clamped.meanSubtracted - 25.001) < 1e-12);
  assert.throws(() => RamanEngine.subtractMatrixBaseline(specimen, 'bad'), /未知/);
}
// 3g-2. Test matrix background subtraction (custom_const & poly2_iter) & processed full spectral matrix XLSX export
const customBaseRes = RamanEngine.subtractMatrixBaseline(calMatrix, 'custom_const', { customValue: 200, clampZero: false });
assert.equal(customBaseRes.applied, true);
assert.equal(customBaseRes.meanSubtracted, 200);
assert.ok(Math.abs((calMatrix.spectra[0][100] - 200) - customBaseRes.matrix.spectra[0][100]) < 1e-6);

const baseSubRes = RamanEngine.subtractMatrixBaseline(calMatrix, 'poly2_iter', { clampZero: true, rayleighEnabled: true, rayleighMin: -50, rayleighMax: 50 });
assert.equal(baseSubRes.applied, true);
assert.ok(baseSubRes.meanSubtracted > 100, `Expected significant baseline subtraction on demo matrix, got ${baseSubRes.meanSubtracted}`);
assert.ok(baseSubRes.matrix.spectra[0].every(v => v >= 0), 'Clamped matrix must be non-negative');
const matBlob = XlsxExporter.buildProcessedMatrixWorkbook({
  matrix: baseSubRes.matrix,
  polarCfg: { startAngle: 0, stepAngle: 5, opticalFactor: 2, angleOffset: 15, rotationDir: 1 },
  rayleighCfg: { enabled: true, min: -50, max: 50 },
  stokesOnly: true,
  shiftOffset: siCal.offset,
  baselineInfo: baseSubRes,
  spectralMode: 'raman_cm'
});
const matParsed = await XlsxReader.parseXlsxBuffer(await matBlob.arrayBuffer());
assert.deepEqual(matParsed.sheetNames, [
  'Acquisition_Metadata', 'Processed_Spectrum_Matrix',
  'Group_1', 'Group_2', 'Group_3', 'Groups_Mean_Matrix', 'Mean_Spectrum'
]);
assert.equal(matParsed.sheets.Processed_Spectrum_Matrix.length, calMatrix.rowCount + 2);
assert.equal(matParsed.sheets.Processed_Spectrum_Matrix[1][0], 'Angle_deg');
assert.equal(typeof matParsed.sheets.Processed_Spectrum_Matrix[1][1], 'number');
for (const gName of ['Group_1', 'Group_2', 'Group_3', 'Groups_Mean_Matrix']) {
  const angRow = matParsed.sheets[gName][1].slice(1);
  assert.ok(angRow.every(v => typeof v === 'number' && v >= 0 && v <= 360), `${gName} angles must be in [0, 360]`);
  for (let i = 1; i < angRow.length; i++) {
    assert.ok(angRow[i] > angRow[i - 1], `${gName} angles must be strictly ascending`);
  }
}
const matrixStyles = await XlsxReader.unzipEntries(new Uint8Array(await matBlob.arrayBuffer()));
const groupTabs = [3, 4, 5].map(index =>
  new TextDecoder().decode(matrixStyles.get('xl/worksheets/sheet' + index + '.xml')));
assert.deepEqual(groupTabs.map(xml => xml.match(/<tabColor rgb="(FF[0-9A-F]{6})"/)?.[1]),
  ['FF2156A1', 'FF9C4018', 'FF006B60']);
assert.ok(groupTabs.every(xml => /<pane xSplit="1" ySplit="2" topLeftCell="B3"/.test(xml)));
const matMeta = Object.fromEntries(matParsed.sheets.Acquisition_Metadata.slice(1).map(r => [r[0], r[1]]));
assert.ok(String(matMeta.Calibration_Notice || '').includes('经过校对'));
assert.equal(matMeta.Matrix_Baseline_Method, 'poly2_iter');
assert.ok(dualParsed.sheets.Polar_Mean_And_Fit[0].includes('151.4 cm^-1_Ref_Mean'));
assert.ok(dualParsed.sheets.Polar_Mean_And_Fit[0].includes('151.4 cm^-1_Ref_Fitted'));
assertMeanProjection(dualParsed.sheets);
assert.ok(dualParsed.sheets.Mean_Summary[0].includes('151.4 cm^-1_Ref_Mean'));
const metaMap = Object.fromEntries(dualParsed.sheets.Acquisition_Metadata.slice(1).map(r => [r[0], r[1]]));
assert.equal(metaMap.Rotation_Direction, 'CW (-1)');
assert.ok(String(metaMap.Cosmic_Ray_Removal).startsWith('on'));
assert.ok(String(metaMap.WITec_Header_Meta_JSON).includes('1800 g/mm'));

const plRelative = XlsxReader.buildSpectralMatrix([
  [-2008.26, 486, 483], [-1994.3, 488, 489], [9813.99, 491, 497]
], 'PL_LP_2L_ReS2_Center  90 Deg.txt');
assert.equal(RamanEngine.isPlRelativeExport(plRelative, null), true);
assert.equal(RamanEngine.isPlRelativeExport({ ...plRelative, fileName: 'Raman_series.txt' }, 'raman_shift_cm'), false);
assert.equal(RamanEngine.isPlRelativeExport({ ...plRelative, shiftMin: 400, shiftMax: 800 }, 'pl_nm'), false);
assert.equal(RamanEngine.isPlRelativeExport({ ...plRelative, shiftMin: 3000 }, 'raman_shift_cm'), true);
assert.equal(RamanEngine.isPlRelativeExport({ ...plRelative, shiftMin: 3000 }, 'cm_inverse'), false);
assert.equal(XlsxReader.axisUnitFromHeader('Absolute wavenumber (cm⁻¹)'), 'absolute_wavenumber_cm');
assert.equal(XlsxReader.axisUnitFromHeader('Raman Shift (cm-1)'), 'raman_shift_cm');
assert.equal(XlsxReader.axisUnitFromHeader('cm^-1'), 'cm_inverse');
assert.throws(() => RamanEngine.convertPlShiftAxis(plRelative.shiftAxis, 0), /激发波长/);
assert.throws(() => RamanEngine.convertPlShiftAxis(plRelative.shiftAxis, 1100), /无效或重复/);
const plRelativeMode = RamanEngine.PL_RELATIVE_MODE;
const plConverted = { ...plRelative, nativeSpectralMode: plRelativeMode, plShiftConversion: { excitationNm: 532.047607421875 } };
const calibratedEnergy = RamanEngine.convertSpectralAxis(plConverted, plRelativeMode, 'pl_ev');
const calibratedWave = RamanEngine.convertSpectralAxis(plConverted, plRelativeMode, 'pl_nm');
assert.deepEqual(Array.from(calibratedEnergy.spectra[0]), [491, 488, 486]);
assert.deepEqual(Array.from(calibratedWave.spectra[0]), [486, 488, 491]);
assert.equal(plRelative.shiftAxis[0], -2008.26);
assert.ok(Math.abs(calibratedEnergy.shiftMax - 2.5793140189568593) < 1e-6);
assert.ok(Math.abs(calibratedWave.shiftMin - 480.6867154939994) < 5e-5);

// 3h. Test PL (Photoluminescence) wavelength (nm) & photon energy (eV) auto-detection, conversion, fitting & XLSX export
const plDemo = RamanEngine.createDemoPlMatrix();
assert.equal(plDemo.spectrumCount, 73);
assert.equal(RamanEngine.detectSpectralMode(demo), 'raman_cm');
assert.equal(RamanEngine.detectSpectralMode(plDemo), 'pl_nm');
const plSummary = RamanEngine.computeSummarySpectra(plDemo, { enabled: false });
const plPeaks = RamanEngine.findTopPeaks(plDemo.shiftAxis, plSummary.mean, {
  rayleighCfg: { enabled: false },
  maxPeaks: 3,
  minDistance: 15,
  prominenceSpan: 35
});
assert.equal(plPeaks.length, 2, `Expected 2 PL peaks, got ${plPeaks.length}`);
assert.ok(Math.abs(plPeaks[0].center - 652.0) < 1.0, `Unexpected PL exciton peak: ${plPeaks[0].center}`);
assert.ok(Math.abs(plPeaks[1].center - 718.0) < 1.0, `Unexpected PL trion peak: ${plPeaks[1].center}`);

const plNmFit = RamanEngine.extractPeakWindow(
  plDemo,
  { id: 'pl1', name: '652.0 nm', center: 652.0, halfWidth: 12, method: 'area_local_bg', enabled: true },
  { startAngle: 0, stepAngle: 5, opticalFactor: 2, selectedGroup: 'mean' },
  MalusFitter
);
assert.ok(plNmFit.stats.rSquaredPercent > 98, `PL nm fit R2 too low: ${plNmFit.stats.rSquaredPercent}`);
assert.ok(Math.abs(plNmFit.stats.thetaMax - 42.0) < 1.5, `PL nm thetaMax mismatch: ${plNmFit.stats.thetaMax}`);

const plEv = RamanEngine.convertSpectralAxis(plDemo, 'pl_nm', 'pl_ev');
assert.equal(RamanEngine.detectSpectralMode({ ...plEv, fileName: 'sample_pl.xlsx', xAxisHeader: '' }), 'pl_ev');
assert.ok(plEv.shiftAxis[0] < plEv.shiftAxis[plEv.shiftAxis.length - 1], 'Converted eV axis must be ascending');
const evCenter = RamanEngine.HC_EV_NM / 652.0; // ~1.9016 eV
const plEvFit = RamanEngine.extractPeakWindow(
  plEv,
  { id: 'pl_ev1', name: `${evCenter.toFixed(3)} eV`, center: evCenter, halfWidth: 0.03, method: 'area_local_bg', enabled: true },
  { startAngle: 0, stepAngle: 5, opticalFactor: 2, selectedGroup: 'mean' },
  MalusFitter
);
assert.ok(Math.abs((plEvFit.window.xHigh - plEvFit.window.xLow) - 0.06) < 0.005, 'eV halfWidth must not be clamped to 0.5');
assert.ok(plEvFit.stats.rSquaredPercent > 98, `PL eV fit R2 too low: ${plEvFit.stats.rSquaredPercent}`);
assert.ok(Math.abs(plEvFit.stats.thetaMax - 42.0) < 1.5, `PL eV thetaMax mismatch: ${plEvFit.stats.thetaMax}`);

const plXlsxBlob = XlsxExporter.buildRamanMultiPeakWorkbook({
  matrix: plEv,
  extractedList: [{ win: { id: 'pl_ev1', name: '1.902 eV', center: Number(evCenter.toFixed(3)), halfWidth: 0.03, method: 'area_local_bg', enabled: true }, result: plEvFit }],
  polarCfg: { startAngle: 0, stepAngle: 5, opticalFactor: 2, selectedGroup: 'mean', normalize: false },
  rayleighCfg: { enabled: false },
  stokesOnly: false,
  spectralMode: 'pl_ev'
});
const plParsed = await XlsxReader.parseXlsxBuffer(await plXlsxBlob.arrayBuffer());
assert.ok(plParsed.sheets.Fit_Summary[0].includes('Center_eV'));
const plMetaMap = Object.fromEntries(plParsed.sheets.Acquisition_Metadata.slice(1).map(r => [r[0], r[1]]));
assert.equal(plMetaMap.Spectral_Mode, 'pl_ev');
assert.equal(plMetaMap.X_Axis_Unit, 'eV');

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

// 7. Temperature-dependent Si reference model & sub-pixel calibration accuracy
const si300 = RamanEngine.getSiliconReferenceShift(300);
const si77 = RamanEngine.getSiliconReferenceShift(77);
const si165 = RamanEngine.getSiliconReferenceShift(1.65);
assert.equal(si300, 520.7);
assert.ok(si165 >= 524.5 && si165 <= 525.1, `Expected 1.65K Si shift near 524.85, got ${si165}`);
assert.ok(si77 > si300 && si77 < si165, `Expected 77K Si shift between 300K and 1.65K, got ${si77}`);

const truePeak = 526.68;
const gamma = 1.1; // FWHM = 2.2 cm^-1
const synthAxis = [];
const synthSpec = [];
for (let x = 505; x <= 538; x += 0.4) {
  synthAxis.push(Number(x.toFixed(2)));
  synthSpec.push(100 + 2000 * (gamma * gamma) / ((x - truePeak) ** 2 + gamma * gamma));
}
const calib = RamanEngine.detectSiCalibrationOffset({ shiftAxis: synthAxis, spectra: [synthSpec] }, si165);
assert.equal(calib.found, true);
assert.ok(Math.abs(calib.detectedShift - truePeak) < 0.05, `Expected sub-pixel peak ~${truePeak}, got ${calib.detectedShift}`);
assert.ok(Math.abs(calib.offset - (si165 - truePeak)) < 0.05, `Unexpected offset ${calib.offset}`);
assert.ok(calib.fwhm > 1.8 && calib.fwhm < 2.6, `Expected FWHM ~2.2, got ${calib.fwhm}`);
assert.ok(calib.snr > 20, `Expected high SNR, got ${calib.snr}`);

// 8. Test neighboring orthogonal peak shoulder overshoot protection & area_min_bg mode
const closeAxis = [];
for (let x = 125; x <= 160; x += 0.5) closeAxis.push(Number(x.toFixed(2)));
const closeSpectra = [];
for (let sIdx = 0; sIdx < 37; sIdx++) {
  const optDeg = sIdx * 10; // 0..360 deg
  const rad = (optDeg * Math.PI) / 180;
  // Strong neighbor at 137.2 cm^-1 peaking at 110 deg (orthogonal to 144.5 cm^-1 peaking at 20 deg)
  const amp137 = 1000 * Math.pow(Math.cos(rad - (110 * Math.PI) / 180), 2);
  const amp144 = 400 * Math.pow(Math.cos(rad - (20 * Math.PI) / 180), 2);
  const col = closeAxis.map(x => {
    const l137 = amp137 * 4 / ((x - 137.2) ** 2 + 4);
    const l144 = amp144 * 2.25 / ((x - 144.5) ** 2 + 2.25);
    return 100 + l137 + l144;
  });
  closeSpectra.push(col);
}
const closeMat = {
  shiftAxis: closeAxis,
  spectra: closeSpectra,
  rowCount: closeAxis.length,
  spectrumCount: closeSpectra.length,
  shiftMin: closeAxis[0],
  shiftMax: closeAxis[closeAxis.length - 1],
  isSingleSpectrum: false
};
const localBgRes = RamanEngine.extractPeakWindow(
  closeMat,
  { id: 'w144', name: '144.5 cm⁻¹', center: 144.5, halfWidth: 3.5, method: 'area_local_bg', enabled: true },
  { startAngle: 0, stepAngle: 5, opticalFactor: 2, normalize: true },
  MalusFitter
);
assert.ok(localBgRes.stats.yMin >= 0, `area_local_bg must not produce negative intensities, got ${localBgRes.stats.yMin}`);
assert.ok(localBgRes.stats.negativeOvershootCount > 0, 'Expected negativeOvershootCount > 0 on orthogonal neighbor shoulder');
const minBgRes = RamanEngine.extractPeakWindow(
  closeMat,
  { id: 'w144m', name: '144.5 cm⁻¹', center: 144.5, halfWidth: 3.5, method: 'area_min_bg', enabled: true },
  { startAngle: 0, stepAngle: 5, opticalFactor: 2, normalize: true },
  MalusFitter
);
assert.ok(minBgRes.stats.yMin >= 0, `area_min_bg must stay non-negative, got ${minBgRes.stats.yMin}`);
assert.ok((minBgRes.stats.rSquaredPercent || 0) > 95, `Expected high R² in area_min_bg, got ${minBgRes.stats.rSquaredPercent}`);

// 9. Verify XLSX sheet name sanitization, case-insensitive deduplication, key-value autoFilter omission, and 0-header pane validity
const messyWorkbookBlob = XlsxExporter.createWorkbook([
  { name: 'Overview', rows: [['Field', 'Value'], ['Source', 'test'], ['Index', 'Source column', 'Name', 'Coord', 'Group']], tabRole: 'reference' },
  { name: 'overview', rows: [['X', 'Y'], [1, 2]], columnRoles: ['axis', 'filtered'] },
  { name: "'bad:name/with?chars*[12345678901234567890]'", rows: [[1, 2], [3, 4]], headerRows: 0, freezeAxis: true, columnRoles: ['axis', 'support'] }
]);
const messyEntries = await XlsxReader.unzipEntries(new Uint8Array(await messyWorkbookBlob.arrayBuffer()));
const messyBook = await XlsxReader.parseXlsxBuffer(await messyWorkbookBlob.arrayBuffer());
assert.equal(messyBook.sheetNames.length, 3);
assert.equal(messyBook.sheetNames[0], 'Overview');
assert.equal(messyBook.sheetNames[1], 'overview_2');
assert.ok(messyBook.sheetNames[2].length <= 31 && !/[:\\/?*[\]]/.test(messyBook.sheetNames[2]) && !messyBook.sheetNames[2].startsWith("'") && !messyBook.sheetNames[2].endsWith("'"));
const kvSheetXml = new TextDecoder('utf-8').decode(messyEntries.get('xl/worksheets/sheet1.xml'));
assert.ok(!kvSheetXml.includes('<autoFilter'), 'Key-value sheet must not emit autoFilter across empty columns');
assert.ok(kvSheetXml.includes('min="3" max="3" width="20"'), 'Auxiliary Overview sub-table columns should use compact width');
const rawZeroHeaderXml = new TextDecoder('utf-8').decode(messyEntries.get('xl/worksheets/sheet3.xml'));
assert.ok(!rawZeroHeaderXml.includes('ySplit="0"') && rawZeroHeaderXml.includes('activePane="topRight"'), '0-header frozen sheet must use topRight pane without ySplit="0"');

// 10. Verify Raman/PL academic report renders cycleCoherence, cropRange, 3-decimal eV precision, dual thetaMax, and escaped fields
const ReportEngine = await loadBrowserClass('../js/ui/report-engine.js', 'ReportEngine');
let capturedHtml = '';
const prevWindow = globalThis.window;
globalThis.window = {
  POLARISVIEW_VERSION: '9.6.1',
  open: () => ({
    document: {
      open() {},
      write(html) { capturedHtml = html; },
      close() {},
      getElementById() { return null; }
    }
  })
};
try {
  ReportEngine.generateRamanReport({
    matrix: { ...demo, fileName: 'Sample_<A&B>.txt', provenance: { sources: [{ sha256: 'abc123def456' }] } },
    extractedList: [{
      win: { name: 'Exciton <X>', center: 1.845, halfWidth: 0.005, enabled: true },
      result: demoExtracted[0].result,
      depolRatio: 0.425
    }],
    polarCfg: { angleOffset: 12.5, polarConfig: '||', normalize: true },
    spectralMode: 'pl_ev',
    shiftOffset: 0.003,
    cropRange: { start: 1.5, end: 2.1, unit: 'eV' },
    version: '9.6.1'
  });
} finally {
  globalThis.window = prevWindow;
}
assert.ok(capturedHtml.includes(demoExtracted[0].result.stats.cycleCoherence.toFixed(4)), 'Report must render result.stats.cycleCoherence');
assert.ok(capturedHtml.includes('1.845 ± 0.005 eV'), 'Report must preserve 3-decimal precision in pl_ev mode');
assert.ok(capturedHtml.includes('1.5 ~ 2.1 eV'), 'Report must render active cropRange');
assert.ok(capturedHtml.includes('0.425'), 'Report must render depolarization ratio when present');
assert.ok(capturedHtml.includes('abc123def456'), 'Report must include source SHA-256');
assert.ok(capturedHtml.includes('Sample_&lt;A&amp;B&gt;.txt') && capturedHtml.includes('Exciton &lt;X&gt;'), 'Report must escape HTML in filenames and peak names');

console.log(`PASS raman-smoke: demo 3-peak matrix, 3-group slicing, cycle coherence, delimited paste, 5-sheet XLSX round-trip, group styles and Mean_Summary, Si cryo sub-pixel calibration (${si165} cm^-1 @1.65K), neighbor-shoulder overshoot guard, XLSX sheet sanitization, and Raman report checks${localTested ? ', and local Raman LP.xlsx' : ''}`);

// A tilted background must integrate to zero even on a nonuniform grid.
const grid = [0, 1, 2, 4, 5, 8];
const tilted = grid.map(x => 7 + 3 * x);
const runWindow = (signal, method) => RamanEngine.extractPeakWindow(
  {shiftAxis:grid, spectra:[signal]}, {center:3, halfWidth:2.2, method});
assert.ok(Math.abs(runWindow(tilted, 'area_local_bg').rawSeries[0].y) < 1e-12);
assert.equal(runWindow([0,5,5,5,5,0], 'area_min_bg').rawSeries[0].y, 0);
assert.equal(runWindow([0,5,NaN,5,5,0], 'peak_local_bg').window.valid, false);
const mixed = [0,0,1,-3,0,0];
const adjusted = runWindow(mixed, 'area_local_bg');
assert.equal(adjusted.rawSeries[0].signedY, -3);
assert.equal(adjusted.rawSeries[0].y, 0.75);
assert.equal(runWindow(mixed, 'area_signed_bg').rawSeries[0].y, -3);
assert.equal(adjusted.stats.fitMax, null);
assert.equal(adjusted.stats.dolpPercent, null);
const invalidFitBook = XlsxExporter.buildRamanMultiPeakWorkbook({
  matrix: {...demo, spectrumCount:1}, extractedList:[{win:{name:'test',enabled:true,center:3,halfWidth:2.2},result:adjusted}]
});
const out = (await XlsxReader.parseXlsxBuffer(await invalidFitBook.arrayBuffer())).sheets;
const fields = Object.fromEntries(out.Fit_Summary[0].map((label, i) => [label, out.Fit_Summary[1][i]]));
assert.equal(fields.Fit_Status, 'not_fitted');
assert.equal(fields.Fit_Max_Intensity, null);
assert.equal(fields['First_Sample_cm-1'], 1);
assert.equal(fields['Last_Sample_cm-1'], 5);
assert.equal(fields.Negative_Adjustments, 1);
assert.equal(out.Raw_Angle_Series[1].at(-1), -3);
assert.equal(out.Polar_Mean_And_Fit[1][out.Polar_Mean_And_Fit[0].indexOf('test_SD')], null);
for (const factor of [1e-10, 1, 1e8]) {
  const spectra = [synthSpec.map((v,i) => factor * (v + i * 3))];
  const detected = RamanEngine.detectSiCalibrationOffset({shiftAxis:synthAxis, spectra}, si165);
  assert.ok(Math.abs(detected.detectedShift - truePeak) < 0.03);
  assert.ok(Math.abs(detected.fwhm - 2.2) < 0.1);
}
for (const noise of [synthAxis.map(x => x * 4), synthAxis.map((_,i) => i === 34 ? 100 : 0)]) {
  assert.equal(RamanEngine.detectSiCalibrationOffset({shiftAxis:synthAxis, spectra:[noise]}).found, false);
}
const typed = XlsxExporter.createWorkbook([{name:'T',rows:[['X','Y','B','C','D','E'],[1e-12, NaN, true, false, '  =A1  ', Infinity]]}]);
const readBack = (await XlsxReader.parseXlsxBuffer(await typed.arrayBuffer())).sheets.T;
assert.deepEqual(readBack[1], [1e-12,null,true,false,'  =A1  ',null]);
assert.deepEqual(XlsxReader.parseDelimitedText('X,"peak, ""A"";B"\n0,3'), [['X','peak, "A";B'],[0,3]]);
console.log('PASS signed extraction, tilted backgrounds, calibration rejection and typed XLSX round-trip');
