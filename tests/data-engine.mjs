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
console.log('PASS SG, rolling ball, median/MAD, cached pipeline, baseline scaling and parameter validation');
