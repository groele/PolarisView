import assert from 'node:assert/strict';
import '../js/core/polarization-physics.js';

const P = globalThis.PolarizationPhysics;
assert.ok(P, 'PolarizationPhysics should attach to globalThis');

// 1. Jones QWP at 45 deg on horizontal linear polarization -> circular polarization (|S3| == 1)
const eCirc = P.jonesWaveplateOut(0, 45, 90);
const mCirc = P.polarizationMetrics(eCirc);
assert.ok(Math.abs(Math.abs(mCirc.s3) - 1) < 1e-6, `Expected circular |S3|=1, got ${mCirc.s3}`);
assert.ok(mCirc.dolp < 1e-6, `Expected linear DoLP=0 for circular light, got ${mCirc.dolp}`);

// 2. Jones HWP at 22.5 deg on 0 deg linear polarization -> 45 deg linear polarization (S2 == 1)
const eHwp = P.jonesWaveplateOut(0, 22.5, 180);
const mHwp = P.polarizationMetrics(eHwp);
assert.ok(Math.abs(mHwp.s2 - 1) < 1e-6, `Expected 45 deg linear S2=1, got ${mHwp.s2}`);
assert.ok(Math.abs(mHwp.psi - 45) < 1e-6, `Expected azimuth 45 deg, got ${mHwp.psi}`);

// 3. Harmonic 2-theta fitter recovers exact Imax, Imin, theta0, R2=1
const pts = [];
for (let a = 0; a < 360; a += 10) {
  const rad = (a - 30) * P.DEG;
  pts.push({ angle: a, intensity: 100 + 900 * Math.cos(rad) ** 2 });
}
const fit = P.fitHarmonic2Theta(pts);
assert.ok(fit, 'Fit should succeed');
assert.ok(Math.abs(fit.Imax - 1000) < 1e-4, `Expected Imax=1000, got ${fit.Imax}`);
assert.ok(Math.abs(fit.Imin - 100) < 1e-4, `Expected Imin=100, got ${fit.Imin}`);
assert.ok(Math.abs(fit.theta0 - 30) < 1e-4, `Expected theta0=30, got ${fit.theta0}`);
assert.ok(fit.r2 > 0.999999, `Expected R2~1, got ${fit.r2}`);

// 4. Angle sequence generator
const seq = P.generateAngleSequence(0, 360, 73, 2);
assert.equal(seq.points.length, 73);
assert.ok(Math.abs(seq.stepMech - 5) < 1e-9);
assert.ok(Math.abs(seq.stepOptical - 10) < 1e-9);
assert.equal(seq.totalOpticalSpan, 720);

// The default two-cycle optical scan records the endpoint and repeats each undirected axis.
assert.deepEqual({ ...P.summarizeAngleCoverage(seq, 180) }, {
  equivalentAngles: 18, minRepeat: 4, maxRepeat: 5, closureErrorDeg: 0
});
const reverse = P.generateAngleSequence(20, -70, 4, 2);
assert.deepEqual({ ...P.summarizeAngleCoverage(reverse, 360) }, {
  equivalentAngles: 4, minRepeat: 1, maxRepeat: 1, closureErrorDeg: 180
});

console.log('PASS unit-physics: Jones calculus, Stokes metrics, 2-theta harmonic fit, and angle sequence verified');
