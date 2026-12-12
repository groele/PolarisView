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
