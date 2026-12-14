// Shared by the Raman viewer and the standalone data workspace.
// Preserve small contributions when adjacent positive/negative areas nearly cancel.
(() => {
  class Accumulator {
    sum = 0;
    correction = 0;
    add(value) {
      const s = this.sum, total = s + value;
      this.correction += Math.abs(s) >= Math.abs(value) ? (s - total) + value : (value - total) + s;
      this.sum = total;
    }
    get value() { return this.sum + this.correction; }
    trapezoid(dx, left, right) {
      const pair = left + right;
      this.add(dx * (Number.isFinite(pair) ? pair / 2 : left / 2 + right / 2));
    }
  }

  // Inclusive physical bounds on the ascending Raman axis. No synthetic endpoints.
  function windowBounds(axis, low, high) {
    let lo = 0, hi = axis.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (axis[mid] < low) lo = mid + 1;
      else hi = mid;
    }
    const start = lo;
    hi = axis.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (axis[mid] <= high) lo = mid + 1;
      else hi = mid;
    }
    return [start, lo];
  }
  // Robust scale of the central sample minus the line joining its neighbours.
  // Normalize each residual by its own noise gain, including on irregular grids.
  function noiseSigma(x, y) {
    if (y.length < 9) return null;
    const residuals = new Float64Array(y.length - 2);
    let count = 0;
    for (let i = 1; i < y.length - 1; i++) {
      const t = (x[i] - x[i-1]) / (x[i+1] - x[i-1]);
      if (!(t > 0 && t < 1)) continue;
      const d = ((1-t) * (y[i] - y[i-1]) + t * (y[i] - y[i+1])) / Math.sqrt(1 + t*t + (1-t)*(1-t));
      if (Number.isFinite(d)) residuals[count++] = d;
    }
    if (count < 7) return null;
    const values = residuals.subarray(0, count);
    const median = () => {
      values.sort();
      return values[(count - 1) >> 1] / 2 + values[count >> 1] / 2;
    };
    const center = median();
    for (let i = 0; i < count; i++) values[i] = Math.abs(values[i] - center);
    return 1.482602218505602 * median();
  }

  // Only a narrow, two-sided excursion qualifies. A sustained slope or a
  // resolved peak with shoulders is not sufficient evidence for a repair.
  function isolatedSpike(y, i, sign = 1) {
    if (i < 1 || i + 1 >= y.length) return false;
    const left = sign * (y[i] - y[i-1]), right = sign * (y[i] - y[i+1]);
    const jump = Math.min(left, right);
    if (!(jump > 32 * Number.EPSILON * Math.max(Math.abs(y[i]), Math.abs(y[i-1]), Math.abs(y[i+1]))) || Math.max(left, right) > 3 * jump) return false;
    return (i < 2 || sign * (y[i-1] - y[i-2]) < 0.5 * jump) &&
      (i + 2 >= y.length || sign * (y[i+1] - y[i+2]) < 0.5 * jump);
  }
  globalThis.PolarisNumerics = Object.freeze({Accumulator, windowBounds, noiseSigma, isolatedSpike});
})();
