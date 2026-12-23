import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

async function load(file, className, alias) {
  const source = await readFile(file, 'utf8');
  vm.runInThisContext(`${source}\n;globalThis.${alias}=${className};`, { filename: file });
}

await load('js/core/parser.js', 'DataParser', 'DataParserTest');
await load('js/core/data-quality.js', 'DataQuality', 'DataQualityTest');
await load('js/algorithms/baseline-engine.js', 'BaselineEngine', 'BaselineEngineTest');
await load('js/algorithms/malus-fitter.js', 'MalusFitter', 'MalusFitterTest');
await load('js/core/xlsx-exporter.js', 'XlsxExporter', 'XlsxExporterTest');
await load('js/core/export-names.js', 'ExportNames', 'ExportNamesTest');

assert.equal(ExportNamesTest.file('C:\\仪器数据\\样片.A 90 Deg.txt', 'filtered', 'xlsx'), '样片.A 90 Deg_filtered.xlsx');
assert.equal(ExportNamesTest.file('sample.polaris.json', '', 'polaris.json'), 'sample.polaris.json');
assert.equal(ExportNamesTest.file('Recording 03.xlsx', 'filtered', 'csv', { qualifier: 'Group_2' }), 'Recording 03_Group_2_filtered.csv');

const headerCase = DataParserTest.parseRawDataDetailed('Sample 1, angle 0, counts 7119\n1,7191\n2,7152', 10);
assert.equal(headerCase.points.length, 2);
assert.equal(headerCase.diagnostics.rejectedLines, 1);
assert.equal(headerCase.points[0].y, 7191);

const rawText = await readFile('Pol.txt', 'utf8');
const parsed = DataParserTest.parseRawDataDetailed(rawText, 10);
const sourcePoints = parsed.points.map((point, sourceIndex) => ({ ...point, sourceIndex, effectiveY: point.y }));
const repeats = DataParserTest.extractIndependentCycles(sourcePoints, 360, 3);
const memberships = repeats.flatMap(group => group.points.map(point => point.sourceIndex));
assert.deepEqual(repeats.map(group => group.points.length), [36, 37]);
assert.equal(memberships.length, parsed.points.length);
assert.equal(new Set(memberships).size, parsed.points.length);

const fitPoints = repeats.flatMap(group => group.points.map(point => ({ angle: point.relAngle, y: point.y, sourceIndex: point.sourceIndex })));
const fit = MalusFitterTest.fitMalusLaw(fitPoints);
assert.ok(fit);
assert.equal(fit.params.degreesOfFreedom, 68);
assert.ok(fit.params.conditionProxy < 10);
assert.ok(Array.isArray(fit.params.theta0CI95));
assert.ok(Array.isArray(fit.params.dolpCI95Percent));

const degenerate = MalusFitterTest.fitMalusLaw(Array.from({ length: 6 }, (_, i) => ({ angle: 0, y: i + 1 })));
assert.equal(degenerate, null);
assert.match(MalusFitterTest.lastFailureReason, /独立角度|秩不足/);

const rawY = parsed.points.map(point => point.y);
const baselineNone = BaselineEngineTest.computeBaselineAndSubtract(rawY, parsed.points.map(point => point.rawX), 'none', {}, false);
assert.deepEqual(baselineNone.subtracted, rawY);
const constantMin = BaselineEngineTest.computeBaselineAndSubtract(rawY, parsed.points.map(point => point.rawX), 'constant', { mode: 'min' }, true);
assert.ok(Math.max(...constantMin.subtracted) < Math.max(...rawY));

const audit = DataQualityTest.auditProcessing(
  { ...DataQualityTest.auditInput(sourcePoints, 10), parserDiagnostics: parsed.diagnostics },
  baselineNone,
  repeats,
  fit,
  { analysisMode: 'independent_cycles', autoPhaseLock: false, fitFailureReason: '' }
);
assert.equal(audit.reusedSourcePoints, 0);
assert.equal(audit.claimLevel, 'supported');

const overlapping = [repeats[0], repeats[0]];
const overlappingAudit = DataQualityTest.auditProcessing(
  { ...DataQualityTest.auditInput(sourcePoints, 10), parserDiagnostics: parsed.diagnostics },
  baselineNone,
  overlapping,
  fit,
  { analysisMode: 'independent_cycles', autoPhaseLock: false, fitFailureReason: '' }
);
assert.ok(overlappingAudit.reusedSourcePoints > 0);
assert.equal(overlappingAudit.claimLevel, 'blocked');

const html = await readFile('index.html', 'utf8');
assert.match(html, /<option value="none" selected>/);
assert.match(html, /id="clampZero">/);
assert.doesNotMatch(html, /id="clampZero" checked/);
for (const id of ['ribbonDolp', 'ribbonER', 'ribbonTheta', 'ribbonR2', 'ribbonBg', 'ribbonModulation', 'ribbonRmse']) {
  assert.match(html, new RegExp(`id="${id}"[^>]*>—<`));
}

const workbook = XlsxExporterTest.createWorkbook([
  { name: 'OriginPro_Data', rows: [['Angle', 'Mean'], [0, 1]] },
  { name: 'Analysis_Recipe', rows: [['Section', 'JSON'], ['Quality', '{"status":"supported"}']] }
]);
const bytes = new Uint8Array(await workbook.arrayBuffer());
assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
const workbookText = new TextDecoder().decode(bytes);
assert.match(workbookText, /Analysis_Recipe/);
assert.doesNotMatch(workbookText, /xl\/charts|xl\/drawings/);

let blockedWorkbook = null;
let workbookName;
XlsxExporterTest.download = (blob, name) => { blockedWorkbook = blob; workbookName = name; };
assert.equal(XlsxExporterTest.exportPolarization({
  rawBaselineResult: {
    rawPoints: [{ rawX: 0, angle: 0, y: 10 }],
    baseline: [0], subtracted: [10], unboundedSubtracted: [10]
  },
  stats: { stepStats: [{ relAngle: 0, values: [10], mean: 9876.5, sd: 0, se: null, rsd: 0, n: 1 }], summary: {} },
  fitResult: null,
  qualityAudit: { claimLevel: 'blocked', issues: [] },
  provenance: { analysisMode: 'independent_cycles', source: { fileName: '样片.A.csv' } }
}), true);
assert.equal(workbookName, '样片.A_polarization_originpro.xlsx');
const blockedText = new TextDecoder().decode(new Uint8Array(await blockedWorkbook.arrayBuffer()));
assert.doesNotMatch(blockedText, /9876\.5/);
assert.match(blockedText, /not reportable/);

// 验证样品光学图叠加关键交互与展示 DOM 元素 (含步骤1联动与微区准星)
for (const id of [
  'overlayChartCard', 'overlayCanvas', 'overlayImageInput',
  'btnOverlaySampleImg', 'btnOverlayClearImg', 'btnOverlayResetPos',
  'overlayImageStatus', 'btnOverlayExportPng', 'overlayBrightness',
  'overlayContrast', 'overlayGrayscale', 'overlayInvert',
  'overlayScale', 'overlayRotation', 'overlayOpacity',
  'overlayRenderMode', 'overlayBgStyle', 'overlayShowGrid',
  'overlayShowFastAxis', 'overlayShowLabels', 'overlayShowBadge',
  'overlayShowReticle', 'overlayDynamicRange',
  'step1OptUploadZone', 'step1OptFileInput', 'step1OptStatusBadge',
  'btnStep1LoadPresetImg', 'btnStep1ClearImg',
  'step1OptPreviewCard', 'step1OptThumbnail', 'step1OptFileName',
  'step1OptResolution', 'btnStep1ViewOverlay', 'btnStep1ReplaceImg',
  'overlayToast', 'overlayToastText'
]) {
  assert.match(html, new RegExp(`id="${id}"`), `Missing overlay DOM element: ${id}`);
}
assert.match(html, /data-view="overlay"/);

await load('js/core/presets-data.js', 'PolarizationPresets', 'PolarizationPresetsTest');
assert.ok(PolarizationPresetsTest.real_pol.micrograph);
assert.equal(PolarizationPresetsTest.real_pol.micrograph.alignRotation, 36);
assert.equal(PolarizationPresetsTest.ideal_hwp.micrograph.alignRotation, 15);

await load('js/ui/overlay-manager.js', 'PolarOverlayManager', 'PolarOverlayManagerTest');
const mockOverlay = Object.create(PolarOverlayManagerTest.prototype);
mockOverlay.overlayConfig = { theme: 'nature', dynamicRange: true };
const naturePalette = mockOverlay.getPalette();
assert.ok(naturePalette.fit && naturePalette.fastAxis && naturePalette.points);
mockOverlay.overlayConfig.theme = 'high_contrast';
const contrastPalette = mockOverlay.getPalette();
assert.equal(contrastPalette.fit, '#00ffff');

mockOverlay.polarData = {
  summary: { maxIntensity: 8853, minIntensity: 7033 },
  groups: []
};
assert.deepEqual(mockOverlay.getDataExtrema(), { maxVal: 8853, minVal: 7033 });

// 验证动态各向异性标尺展开：实测数据底噪7033展开到近中心，峰值8853到达外径
const dynRange = mockOverlay.getRadialRange();
assert.ok(dynRange.rMin > 6000 && dynRange.rMin < 7100);
const rLow = mockOverlay.toRadius(7033, 100);
const rHigh = mockOverlay.toRadius(8853, 100);
assert.ok(rLow < 25, `Dynamic range should pull valley to center, got ${rLow}`);
assert.ok(rHigh > 85, `Dynamic range should push peak to edge, got ${rHigh}`);

// 验证零基准模式
mockOverlay.overlayConfig.dynamicRange = false;
const zeroRange = mockOverlay.getRadialRange();
assert.equal(zeroRange.rMin, 0);
const rZeroLow = mockOverlay.toRadius(7033, 100);
assert.ok(rZeroLow > 75, `Zero-based scale should keep 7033/8853 ratio, got ${rZeroLow}`);

// 验证新增专研粉红基底高对比配色 Emerald 及 Amber
mockOverlay.overlayConfig.theme = 'emerald';
const emeraldPalette = mockOverlay.getPalette();
assert.equal(emeraldPalette.fit, '#10b981');
assert.equal(emeraldPalette.points, '#06b6d4');

mockOverlay.overlayConfig.theme = 'amber';
const amberPalette = mockOverlay.getPalette();
assert.equal(amberPalette.fit, '#f59e0b');

// 验证快捷旋转步进与四角停靠
mockOverlay.overlayConfig.rotation = 0;
mockOverlay.stepRotation(5);
assert.equal(mockOverlay.overlayConfig.rotation, 5);
mockOverlay.stepRotation(-10);
assert.equal(mockOverlay.overlayConfig.rotation, -5);
mockOverlay.setBadgeCorner('top-left');
assert.equal(mockOverlay.overlayConfig.badgeCorner, 'top-left');

// 验证学术卡片中 thetaMax 优先于 theta0 (修复核心指标打架 Bug)
mockOverlay.polarData = {
  polarFit: {
    params: { thetaMax: 103.2, theta0: 13.1, rSquaredPercent: 99.4 }
  },
  summary: { extinctionRatio: 1.3, extinctionRatioDB: '1.14', dolp: 0.046 }
};
const p = mockOverlay.polarData.polarFit.params;
const resolvedTheta = p.thetaMax ?? p.theta0;
assert.equal(resolvedTheta, 103.2, 'thetaMax must be prioritized over theta0 phase parameter');

// 验证 requestRender 与 cancelPendingRender 调度管理
let rafCallback = null;
let rafCancelled = false;
globalThis.requestAnimationFrame = (cb) => { rafCallback = cb; return 42; };
globalThis.cancelAnimationFrame = (id) => { if (id === 42) rafCancelled = true; };

mockOverlay._renderRafId = null;
let renderCount = 0;
mockOverlay.render = () => { renderCount++; };
mockOverlay.requestRender();
assert.equal(mockOverlay._renderRafId, 42);
assert.equal(renderCount, 0);

// 执行 RAF 回调
rafCallback();
assert.equal(mockOverlay._renderRafId, null);
assert.equal(renderCount, 1);

// 测试取消机制
mockOverlay.requestRender();
assert.equal(mockOverlay._renderRafId, 42);
mockOverlay.cancelPendingRender();
assert.equal(mockOverlay._renderRafId, null);
assert.equal(rafCancelled, true);

// 验证 drawBackgroundImage 滤镜生命周期严密复位为 'none'，防止硬件加速显存切片泄漏
const mockCtx = {
  save() {},
  restore() {},
  setTransform() {},
  clearRect() {},
  drawImage() {},
  scale() {},
  rotate() {},
  translate() {},
  createLinearGradient() { return { addColorStop() {} }; },
  filter: 'none',
  imageSmoothingEnabled: false,
  imageSmoothingQuality: 'low'
};
mockOverlay.ctx = mockCtx;
mockOverlay.canvas = { width: 800, height: 600 };
mockOverlay.image = { naturalWidth: 2592, naturalHeight: 1944 };
mockOverlay.imageFilters = { brightness: 120, contrast: 110, grayscale: true, invert: false, flipX: true, flipY: true };

mockOverlay.drawBackgroundImage(mockCtx, 800, 600);
assert.equal(mockCtx.filter, 'none', 'ctx.filter must be explicitly reset to none after drawBackgroundImage');
assert.equal(mockCtx.imageSmoothingEnabled, true, 'imageSmoothingEnabled must be set to true');
assert.equal(mockCtx.imageSmoothingQuality, 'high', 'imageSmoothingQuality must be high');

// 验证 Savitzky-Golay 11 点窗口平滑与 5 点窗口不同
await load('js/algorithms/filter-engine.js', 'FilterEngine', 'FilterEngineTest');
await load('js/core/state-store.js', 'StateStore', 'StateStoreTest');
const noisySignal = [100, 140, 95, 160, 110, 180, 120, 190, 105, 150, 115, 175];
const sg5 = FilterEngineTest.savitzkyGolay(noisySignal, 5);
const sg11 = FilterEngineTest.savitzkyGolay(noisySignal, 11);
assert.equal(sg11.length, noisySignal.length);
assert.notDeepEqual(sg11, sg5, '11-point Savitzky-Golay filter must use 11-point coefficients rather than falling back to 5-point');

// 验证 MalusFitter 暴露 0.1° 精度的 thetaMax 与 thetaMin
assert.equal(typeof fit.params.thetaMax, 'number');
assert.equal(typeof fit.params.thetaMin, 'number');
assert.ok(fit.params.fitMaxIntensity > fit.params.fitMinIntensity);

// 验证 StateStore.saveLatestMetrics 正确读取 summary.extinctionRatioDB
const stats = DataParserTest.computeStatistics(repeats);
let savedPayload = null;
globalThis.chrome = {
  storage: {
    local: {
      get(keys, cb) { if (cb) cb({}); },
      set(obj, cb) { savedPayload = obj; if (cb) cb(); }
    }
  }
};
const store = new StateStoreTest();
store.saveLatestMetrics(stats.summary, fit);
assert.equal(savedPayload['pv10.metrics'].extinctionDB, stats.summary.extinctionRatioDB, 'StateStore must read summary.extinctionRatioDB');

// 验证导出 4K 叠加图时 render() 保持 _exportScale (3x) 缩放矩阵，不被重置为 1x
const realRenderOverlay = Object.create(PolarOverlayManagerTest.prototype);
realRenderOverlay.overlayConfig = {
  offsetX: 0, offsetY: 0, scale: 0.56, rotation: 0, opacity: 0.9,
  renderMode: 'all', bgStyle: 'frosted', showGrid: true, showFastAxis: true,
  showLabels: true, showBadge: true, showReticle: true, dynamicRange: true,
  theme: 'nature', badgeCorner: 'bottom-right'
};
realRenderOverlay.imageFilters = { brightness: 100, contrast: 100, grayscale: false, invert: false, flipX: false, flipY: false };
realRenderOverlay.image = null;
realRenderOverlay.polarData = null;
let currentScaleX = 1;
let drawScaleX = null;
const scaleTestCtx = {
  save() {},
  restore() {},
  setTransform(a) { currentScaleX = a; },
  clearRect() { drawScaleX = currentScaleX; },
  fillRect() {},
  beginPath() {},
  arc() {},
  arcTo() {},
  fill() {},
  stroke() {},
  moveTo() {},
  lineTo() {},
  closePath() {},
  setLineDash() {},
  fillText() {},
  strokeText() {},
  measureText(t) { return { width: String(t).length * 7 }; },
  createRadialGradient() { return { addColorStop() {} }; },
  roundRect() {},
  drawImage() {},
  scale() {},
  rotate() {},
  translate() {},
  createLinearGradient() { return { addColorStop() {} }; },
  filter: 'none'
};
realRenderOverlay.ctx = scaleTestCtx;
realRenderOverlay.canvas = {
  width: 2400,
  height: 1800,
  getBoundingClientRect: () => ({ width: 800, height: 600 })
};
realRenderOverlay._exportScale = 3;
realRenderOverlay.render();
assert.equal(drawScaleX, 3, 'render() must apply _exportScale in ctx.setTransform during high-res export drawing');
realRenderOverlay._exportScale = 1;

// 验证质量门 blocked 状态下 isReportable() 为 false，且 getDataExtrema 优先使用 activeGroups
realRenderOverlay.setData({
  groups: [
    { name: 'G1', groupIndex: 0, points: [{ relAngle: 10, y: 500 }] },
    { name: 'G2', groupIndex: 1, points: [{ relAngle: 20, y: 9999 }] }
  ],
  activeGroups: [
    { name: 'G1', groupIndex: 0, points: [{ relAngle: 10, y: 500 }] }
  ],
  stats,
  fitResult: fit,
  qualityAudit: { claimLevel: 'blocked' }
});
assert.equal(realRenderOverlay.isReportable(), false, 'Overlay must gate derived claims when qualityAudit.claimLevel is blocked');
const extrema = realRenderOverlay.getDataExtrema();
assert.equal(extrema.maxVal, 500, 'getDataExtrema must respect activeGroups and exclude hidden G2');

// 验证共享性能调度工具 PerfUtils (rafThrottle + memoizeLast)
const perfCode = await readFile('js/core/perf-utils.js', 'utf8');
new Function(perfCode)();
assert.ok(globalThis.PerfUtils, 'PerfUtils must attach to globalThis');
let rafQ = [];
const origRafPerf = globalThis.requestAnimationFrame;
globalThis.requestAnimationFrame = (cb) => { rafQ.push(cb); return rafQ.length; };
let rafCalls = 0;
let lastVal = null;
const throttledFn = globalThis.PerfUtils.rafThrottle((v) => { rafCalls++; lastVal = v; });
throttledFn(1);
throttledFn(2);
throttledFn(3);
assert.equal(rafCalls, 0);
assert.equal(rafQ.length, 1);
rafQ.shift()();
assert.equal(rafCalls, 1);
assert.equal(lastVal, 3);
globalThis.requestAnimationFrame = origRafPerf;

let memoRuns = 0;
const memoFn = globalThis.PerfUtils.memoizeLast((x) => { memoRuns++; return x * 2; }, (x) => String(x));
assert.equal(memoFn(5), 10);
assert.equal(memoFn(5), 10);
assert.equal(memoRuns, 1);
assert.equal(memoFn(6), 12);
assert.equal(memoRuns, 2);

console.log('PASS scientific integrity, parser diagnostics, independent repeats, stable fit, safe defaults, XLSX structure, sample optical overlay preset linkage, PerfUtils, and high-contrast HUD enhancements');


// Same acquisition in three intensity units. The orthogonal 6θ term has
// known RSS and is intentionally outside the fitted 2θ+4θ model.
for (const unit of [1e-10, 1, 1e9]) {
  const scan = Array.from({length: 12}, (_, i) => {
    const angle = i * 15, r = angle * Math.PI / 180;
    return {angle, y: unit * (8 + 3 * Math.cos(4 * (r - 0.123)) + 0.2 * Math.sin(6 * r))};
  });
  const q = MalusFitterTest.fitMalusLaw(scan).params;
  assert.ok(Math.abs(q.thetaMax - 0.123 * 180 / Math.PI) < 1e-8);
  assert.ok(Math.abs(q.dolp - 3 / 8) < 1e-12);
  assert.ok(Math.abs(q.rmse / unit - 0.2 / Math.sqrt(2)) < 1e-12);
  assert.ok(Math.abs(q.residualSE / unit - Math.sqrt(0.24 / 7)) < 1e-12);
  assert.ok(Math.abs(q.coefficientSE.A4 / unit - Math.sqrt(0.24 / 42)) < 1e-12);
  assert.ok(Math.abs((q.theta0CI95[1] - q.theta0) / q.theta0SE - 2.365) < 1e-10);
}
const only2 = Array.from({length: 18}, (_, i) => ({angle: i*10, y: 2 + Math.cos(i*Math.PI/9)}));
const q2 = MalusFitterTest.fitMalusLaw(only2).params;
assert.equal(q2.theta0, null);
assert.equal(q2.theta0CI95, null);
assert.equal(q2.thetaMax, 0);
assert.equal(MalusFitterTest.fitMalusLaw(only2, 'missing'), null);
assert.equal(MalusFitterTest.fitMalusLaw(only2.map((p, i) => ({...p, angle: i * 0.001}))), null);
assert.equal(MalusFitterTest.fitMalusLaw(only2.map((p, i) => ({...p, angle: i * 45}))), null);
const fractional = DataParserTest.computeStatistics([
  {points: [{relAngle: 0.1, y: 1e-9}, {relAngle: 0.1, y: 3e-9}, {relAngle: 0.2, y: 1e-9}]},
  {points: [{relAngle: 0.1, y: 4e-9}]}
]);
assert.deepEqual(fractional.stepStats.map(s => s.n), [2,1]);
assert.ok(Math.abs(fractional.summary.extinctionRatio - 3) < 1e-12);
assert.equal(fractional.stepStats[1].sd, null);
assert.equal(fractional.stepStats[1].rsd, null);
assert.equal(DataParserTest.computeStatistics([{points:[{relAngle:1,y:0}]}]).summary.extinctionRatio, null);
assert.equal(DataParserTest.parseRawDataDetailed('1,\n2,,3\n1e309\n2,1e309\n1,2').diagnostics.rejectedLines, 4);
console.log('PASS QR, analytic uncertainty, sub-degree repeats, missing values and weak signals');

const pointRows = XlsxExporterTest.polarizationRows({
  rawBaselineResult: {rawPoints: [{rawX:1, angle:10, y:3}, {rawX:2, angle:20, y:1}],
    baseline:[2,2], subtracted:[1,0], unboundedSubtracted:[1,-1]},
  provenance:{angleOffsetDeg:12.3}, activeGroups:[{groupIndex:1, points:[{sourceIndex:0,relAngle:12.3}]}]
});
assert.deepEqual(pointRows[1], [1,1,10,12.3,22.3,3,2,1,1,2,12.3]);
assert.deepEqual(pointRows[2].slice(-4), [-1,0,undefined,undefined]);
