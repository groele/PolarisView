import '../js/core/spectral-math.js';
import assert from 'node:assert/strict';
import '../js/data-workspace/matrix-outliers.js';
import '../js/data-workspace/matrix-baseline.js';
import '../js/data-workspace/matrix-smoothing.js';
import '../js/data-workspace/data-engine.js';
const D = globalThis.PolarisData.data;
const close = (x, y, tol = 1e-8) => assert.ok(Math.abs(x - y) < tol, x + ' ≠ ' + y);
const seq = (a, b) => a.forEach((x, i) => close(x, b[i]));
const step = (op, a, b) => ({ op, a, b, enabled: true, time: 'test' });
const mapping = { headerRows: 1, x: 1, ys: [0, 3], unit: 'mV', xUnit: 's' };
const rows = [
  ['A', 'time', 'id', 'B'],
  [0, 0, 'a', 4],
  [1, 1, 'b', 3],
  [9, 3, 'c', 2],
  [36, 6, 'd', 1],
];
const orig = structuredClone(rows);
const process = (...steps) => D.process(rows, mapping, steps);
seq(process(step('d1')).Y[0], [0, 2, 6, 12]);
seq(process(step('d2')).Y[0], [2, 2, 2, 2]);
seq(process(step('sum')).Y[1], [0, 3.5, 8.5, 13]);
seq(process(step('crop', 1, 3)).x, [1, 3]);
seq(process(step('refSub', 2)).Y[0], [-4, -2, 7, 35]);
assert.ok(process(step('div', 0)).Y[0].every(Number.isNaN));
assert.throws(() => process(step('smooth', 3)));
assert.throws(() => process(step('resample', 1e-9)));
assert.deepEqual(rows, orig);
const g = { headerRows: 0, x: 0, ys: [1] };
const gaps = [
  [5, null],
  [4, 40],
  [3, ' '],
  [2, 20],
  [1, ''],
];
for (const op of ['linear', 'pchip']) {
  const out = D.process(gaps, g, [step(op)]);
  assert.deepEqual(out.Y[0], [NaN, 40, 30, 20, NaN]);
  assert.equal(out.changes.length, 1);
}
// Analytic directed trapezoids. Large cancelling lobes must not hide a unit-area peak.
const ax = [0,1,2,3,4,5,6], lobes = [0,1e17,0,1,0,-1e17,0];
assert.equal(D.stats([1e17,1,-1e17]).mean, 1/3);
assert.equal(D.integral(ax, lobes).at(-1), 1);
assert.equal(D.integral(ax.slice().reverse(), lobes.slice().reverse(), true), -1);
assert.equal(D.integral([0,1],[1e308,1e308], true), 1e308);
assert.throws(() => D.integral([0,2],[1e308,1e308]), /范围/);
assert.throws(() => D.integral([0,1,1],[1,2,3]), /单调/);
assert.throws(() => D.integral([0,1],[1,NaN]), /缺失/);
assert.throws(() => D.integral([0,1],[1]), /等长/);
assert.equal(D.process(ax.map((v,i) => [v,lobes[i]]), g, [step('sum')]).Y[0].at(-1), 1);
for (const dir of [1, -1]) {
  const source = [0,0.13,0.8,1.6,2,2.65,4].map(v => [v,3*v-2,Math.cos(v)]);
  if (dir < 0) source.reverse();
  const output = D.process(source, {...g,ys:[1,2]}, [step('resample',0.25)]);
  assert.equal(output.x.length,17);
  seq(output.Y[0],output.x.map(v => 3*v-2));
  seq(output.Y[1],D.interp(source.map(row=>row[0]), source.map(row=>row[2]),output.x,'linear'));
  assert.deepEqual(output.Y.map(y=>y[0]), source[0].slice(1));
  assert.deepEqual(output.Y.map(y=>y.at(-1)), source.at(-1).slice(1));
}
console.log('PASS directed compensated integration, overflow guards and shared resampling on both axis directions');
const invalid = [
  [1, 1],
  ['', 2],
  [3, 4],
];
assert.throws(() => D.process(invalid, g));
assert.equal(D.process(invalid, { ...g, skip: true }).skipped, 1);
const sweep = [
  [0, 0],
  [1, 2],
  [2, 4],
  [0, 6],
];
assert.deepEqual(D.process(sweep, g).x, [0, 1, 2, 0]);
assert.throws(() => D.process(sweep, g, [step('sum')]));
assert.deepEqual(D.process(sweep, g, [step('merge')]).Y[0], [3, 2, 4]);
assert.deepEqual(
  D.process(
    [
      [0, 1, 2],
      [9, 8, 7],
    ],
    { ...g, transpose: true },
  ).Y[0],
  [9, 8, 7],
);
const a = D.align([
  { x: [0, 1, 2, 3], Y: [[1, 2, 3, 4]] },
  { x: [2.5, 0.5], Y: [[5, 1]] },
]);
assert.deepEqual(a, {
  x: [1, 2],
  Y: [
    [2, 3],
    [2, 4],
  ],
});
assert.throws(() =>
  D.align([
    { x: [1, 2], Y: [[1, 2]] },
    { x: [3, 4], Y: [[3, 4]] },
  ]),
);
const s = D.stats([1, NaN, 2, 3]);
assert.equal(s.n, 3);
close(s.sd, 1);
close(s.sem, 1 / Math.sqrt(3));
assert.equal(D.stats([1]).sd, null);
const profile = Array.from({ length: 121 }, (_, i) => [
  i,
  20 + Math.sin(i / 7) + 3 * Math.exp(-((i - 45) ** 2) / 4),
]);
for (const [op, algo] of Object.entries(D.algorithms)) {
  const out = D.process(profile, g, [step(op, algo.p1.def, algo.p2?.def)]);
  assert.equal(out.Y[0].length, profile.length, op);
  assert.ok(out.Y[0].every(Number.isFinite), op);
}
console.log('PASS generic XY mapping, sweeps, gaps, common grid, derivatives, integration, statistics');

const { smoothing, baseline, math, outliers } = globalThis.PolarisData;
const x = profile.map(r => r[0]);
const y = profile.map((r, i) => i === 42 ? 300 : Math.round(r[1] * 10) / 10);
for (const axis of [x, x.slice().reverse(), x.map(t => t + t ** 2 / 1000)]) {
  for (const [w, degree] of [[5, 2], [9, 3], [21, 5], [101, 4]]) {
    seq(smoothing.smoothColumn(y, axis, 'sgolay', w, degree),
      smoothing._localPolySmooth(y, axis, w, degree, false, 1));
  }
}
for (const radius of [2, 7, 35, 60]) {
  seq(baseline.estimateBaselineCurve(y, x, 'rollingball', radius), baseline._rollingBallRef(y, radius));
  const win = 2 * radius + 1;
  const med = smoothing.smoothColumn(y, x, 'movmedian', win);
  const mask = outliers.detectOutliersColumn(y, 'movmedian', win, 3);
  y.forEach((v, i) => {
    const a = y.slice(Math.max(0, i - radius), i + radius + 1);
    const m = math.medianOf(a), sigma = math.medianOf(a.map(t => Math.abs(t - m))) * 1.482602218505602;
    close(med[i], m);
    assert.equal(mask[i], +(sigma > 1e-12 && Math.abs(v - m) > 3 * sigma));
  });
}
const base = D.parseBase(profile, g), cache = {};
const chain = [step('crop', 10, 90), step('bg_rollingball', 6), step('sm_sgolay', 7, 2)];
const opts = { base, cache, trackChanges: false };
const first = D.process(profile, g, chain, opts);
chain[2].a = 9;
const second = await D.processCooperative(profile, g, chain, opts);
assert.equal(first.baseline, second.baseline);
assert.deepEqual(second, D.process(profile, g, chain, { trackChanges: false }));
chain[0].a = 20;
assert.deepEqual(D.process(profile, g, chain, opts), D.process(profile, g, chain, { trackChanges: false }));
for (const invalid of [{ passes: 0 }, { passes: 1.5 }, { passes: 5 }, { fill: 'bad' }, { fill: null }])
  assert.throws(() => D.process(profile, g, [{ ...step('out_movmedian', 7, 3), ...invalid }]));
const bgOnly = D.process(profile, g, [step('bg_rollingball', 6)]);
const bgScaled = D.process(profile, g, [step('bg_rollingball', 6), step('mul', 2)]);
seq(bgScaled.baseline[0], bgOnly.baseline[0].map(v => v * 2));
const bgDiv = D.process(profile, g, [step('bg_rollingball', 6), step('div', 4)]);
seq(bgDiv.baseline[0], bgOnly.baseline[0].map(v => v / 4));
assert.equal(D.process(profile, g, [step('bg_rollingball', 6), step('max')]).baseline, null);
assert.equal(D.process(profile, g, [step('bg_rollingball', 6), step('d1')]).baseline, null);
const bgAfterNorm = D.process(profile, g, [step('bg_rollingball', 6), step('max'), step('bg_const', 0.1)]);
assert.ok(bgAfterNorm.baseline && bgAfterNorm.baseline[0].every(v => Math.abs(v - 0.1) < 1e-12));
{
  const axis = Array.from({length:101}, (_,i) => i);
  const spike = axis.map(i => i === 50 ? 100 : 0);
  for (const [mode, a, b] of [['movmean',7,3.5], ['movmedian',7,3.5], ['iqr',9,2], ['posspike',7,3.5], ['whitaker',6,3]]) {
    const result = D.process(axis.map(i => [i,spike[i]]), g, [step('out_' + mode, a, b)]);
    assert.equal(result.changes.length, 1, mode);
    assert.equal(result.Y[0][50], 0);
    close(result.diagnostics[0].repairedPct, 100/101);
  }
  const dip = spike.map(v => -v);
  seq(outliers.despikeColumn(dip, axis, 'posspike', 7, 3.5), dip);
  const peak = axis.map(i => 100*Math.exp(-((i-50)**2)/8) + Math.sin(i)*0.05);
  seq(outliers.despikeColumn(peak, axis, 'whitaker', 6, 3), peak);
  const withSpike = peak.slice();
  withSpike[30] += 200;
  const repaired = outliers.despikeColumn(withSpike, axis, 'whitaker', 6, 3, 1, 'linear');
  close(repaired[30], (peak[29] + peak[31])/2);
  assert.equal(repaired[29], peak[29]);
  assert.equal(repaired[31], peak[31]);
  // Multi-pixel cliff-edge cosmic ray (3 pixels) should be repaired while resolved Gaussian peak stays intact
  const withMultiSpike = peak.slice();
  withMultiSpike[20] += 220; withMultiSpike[21] += 950; withMultiSpike[22] += 440;
  const repairedMulti = outliers.despikeColumn(withMultiSpike, axis, 'whitaker', 6, 3, 1, 'linear');
  for (const idx of [20, 21, 22]) close(repairedMulti[idx], peak[idx], 0.25);
  close(repairedMulti[50], peak[50]);
  for (const segments of [1, 3]) {
    const bg = baseline.estimateBaselineCurve(peak, axis, 'rubberband', segments);
    seq(baseline.estimateBaselineCurve(peak.toReversed(), axis.toReversed(), 'rubberband', segments).reverse(), bg);
  }
  close(baseline.estimateBaselineCurve(spike, axis, 'rubberband', 2)[50], 0);
  for (const [mode, a, b] of [['asls',1e5,0.01], ['airpls',1e5,15], ['arpls',1e5,20],
    ['modpoly',2,30], ['imodpoly',2,30], ['poly',2]]) {
    const estimate = (k,c) => baseline.estimateBaselineCurve(peak.map((v,i)=>k*(v + 3 + i*0.01) + c), axis, mode, a, b)
      .map(v => (v-c)/k);
    seq(estimate(1,1e6), estimate(1,0));
    seq(estimate(1e-12,0), estimate(1,0));
  }
  const quadratic = axis.map(i => 2 - i + i*i/30);
  seq(smoothing.smoothColumn(quadratic, axis, 'sgolay', 5, 4), quadratic);
  const height = lambda => smoothing.smoothColumn(spike, axis, 'whittaker', lambda, 2)[50];
  assert.ok(height(0.5) > height(1));
  assert.equal(PolarisNumerics.noiseSigma(axis, [0,1,2,3,4]), null);
  const irregular = axis.map(i => i + (i%2)*0.3);
  close(PolarisNumerics.noiseSigma(irregular, irregular.map(t => 3*t + 1)), 0);
  seq(smoothing.smoothColumn(spike, axis, 'adaptive', 13, 3), spike);
}
{
  // Fixed-seed Gaussian noise; compare peak position, height, FWHM, area and flat-region noise.
  let seed = 7391;
  const rand = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) + 0.5) / 2**32;
  const axis = Array.from({length:401}, (_,i) => i);
  const clean = axis.map(i => 100 * Math.exp(-((i-200)**2)/8));
  const noisySample = () => clean.map(v => 10 + v + 2 * Math.sqrt(-2 * Math.log(rand())) * Math.cos(2*Math.PI*rand()));
  const noisy = noisySample();
  const flatRms = a => Math.sqrt(a.slice(0,160).reduce((s,v) => s + (v-10)**2, 0)/160);
  const area = a => a.slice(188,213).reduce((s,v) => s + v - 10, 0);
  const width = a => {
    const h = (a[200] + 10) / 2;
    const edge = dir => {
      let i = 200;
      while (a[i] >= h) i += dir;
      return i + dir * (h - a[i]) / (a[i] - a[i-dir]);
    };
    return edge(1) - edge(-1);
  };
  const input = axis.map(i => [i,noisy[i]]);
  const filtered = D.process(input, g, [step('sm_adaptive', 13, 3)]);
  const result = filtered.Y[0];
  close(filtered.diagnostics[0].before, 2, 0.3);
  assert.ok(flatRms(result) < 0.6 * flatRms(noisy));
  assert.equal(result.indexOf(Math.max(...result)), 200);
  close(result[200] - 10, 100, 5);
  close(width(result), 4 * Math.sqrt(2*Math.log(2)), 0.5);
  close(area(result)/clean.reduce((s,v) => s+v,0), 1, 0.05);
  assert.equal(filtered.diagnostics[0].note, '');
  // Guard against a systematic area loss on the shoulders even when the
  // tallest sample stays in place. Separate the random noise from this bias.
  const expectedArea = clean.reduce((s,v) => s+v, 0);
  let areaRatio = 0, rawNoise = 0, filteredNoise = 0, peakHeight = 0, fwhm = 0;
  for (let i = 0; i < 100; i++) {
    seed = 7391 + i;
    const sample = noisySample();
    const z = smoothing.smoothColumn(sample, axis, 'adaptive', 13, 3);
    assert.equal(z.indexOf(Math.max(...z)), 200);
    areaRatio += area(z) / expectedArea / 100;
    rawNoise += flatRms(sample) / 100;
    filteredNoise += flatRms(z) / 100;
    peakHeight += (z[200]-10) / 100;
    fwhm += width(z) / 100;
  }
  close(areaRatio, 1, 0.01);
  close(peakHeight, 100, 3);
  close(fwhm, 4 * Math.sqrt(2*Math.log(2)), 0.25);
  assert.ok(filteredNoise < rawNoise/2);
  console.log('PASS 100 noisy spectra: mean RMS %s -> %s, height %s, FWHM %s, area ratio %s',
    ...[rawNoise, filteredNoise, peakHeight, fwhm, areaRatio].map(v=>v.toFixed(4)));
  const excess = D.process(input, g, [step('sm_sgolay', 31, 2), step('bg_const', 50)]);
  assert.match(excess.diagnostics[0].note, /峰顶/);
  assert.match(excess.diagnostics[1].note, /负偏/);
  assert.equal(excess.diagnostics[0].after, excess.diagnostics[1].before);
  close(excess.diagnostics[1].rms, 50);
  assert.ok(excess.Y[0][0] < 0);
  console.log('PASS adaptive SG: flat RMS %s -> %s, peak %s, FWHM %s, area ratio %s',
    ...[flatRms(noisy), flatRms(result), result[200]-10, width(result), area(result)/clean.reduce((s,v)=>s+v,0)].map(v=>v.toFixed(4)));
}
console.log('PASS SG, rolling ball, median/MAD, cached pipeline, baseline scaling and parameter validation');

assert.equal(D.stats([1e16, 1e16 + 2, 1e16 + 4]).sd, 2);
close(D.stats([1e-180, 2e-180, 3e-180]).sd / 1e-180, 1);
const auditSteps = process(step('crop', 1, 3), {...step('mul', 4), enabled:false}, step('sum')).log;
assert.equal(auditSteps[0][4], 2);
assert.equal(auditSteps[0][7], 'removed_rows');
assert.equal(auditSteps[1][6], false);
assert.equal(JSON.parse(auditSteps[1][1]).enabled, false);
assert.deepEqual(auditSteps[2].slice(7), ['changed_cells', 'mV', '(mV)·(s)']);
