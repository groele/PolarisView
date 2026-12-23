/**
 * parser.js (Core Data Engine - with Auto Phase Alignment)
 * 强化版数据解析引擎：增加「智能相位锁定对齐 (Auto Phase Lock)」与错相检测
 */

class DataParser {
  static display(value, suffix = '') {
    return Number.isFinite(value) ? Number(value.toPrecision(6)) + suffix : '—';
  }

  static parseRawData(rawText, angleMultiplier = 10) {
    return this.parseRawDataDetailed(rawText, angleMultiplier).points;
  }

  static parseRawDataDetailed(rawText, angleMultiplier = 10) {
    const diagnostics = {
      totalLines: 0,
      acceptedLines: 0,
      rejectedLines: 0,
      skippedLines: 0,
      rejected: []
    };
    if (!rawText || typeof rawText !== 'string') return { points: [], diagnostics };

    const validMultiplier = Number.isFinite(angleMultiplier) && angleMultiplier > 0 ? angleMultiplier : NaN;
    const lines = rawText.split(/\r?\n/);
    const result = [];
    const numberToken = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
    diagnostics.totalLines = lines.length;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) { diagnostics.skippedLines++; continue; }
      
      if (line.startsWith('#') || line.startsWith('//') || line.startsWith('%') || line.startsWith(';')) {
        diagnostics.skippedLines++;
        continue;
      }

      const tokens = /[,;\t]/.test(lines[i]) ? lines[i].split(/[,;\t]/).map(v => v.trim()) : line.split(/\s+/);
      const numericTokens = tokens.filter(token => numberToken.test(token));
      const hasText = tokens.some(token => !numberToken.test(token));
      if (hasText || numericTokens.length < 1 || numericTokens.length > 2) {
        diagnostics.rejectedLines++;
        diagnostics.rejected.push({
          line: i + 1,
          reason: hasText ? '包含表头或非数值字段' : numericTokens.length > 2 ? '数值列超过两列，请明确选择 X/Y 列' : '未发现有效数值',
          preview: line.slice(0, 120)
        });
        continue;
      }

      if (numericTokens.length === 2) {
        const rawX = Number(numericTokens[0]);
        const y = Number(numericTokens[1]);
        if (Number.isFinite(rawX) && Number.isFinite(y) && Number.isFinite(rawX * validMultiplier)) {
          result.push({
            rawX,
            y,
            angle: rawX * validMultiplier,
            sourceLine: i + 1
          });
          diagnostics.acceptedLines++;
        } else {
          diagnostics.rejectedLines++;
          diagnostics.rejected.push({ line: i + 1, reason: '数值溢出或角度无效', preview: line.slice(0, 80) });
        }
      } else {
        const y = Number(numericTokens[0]);
        if (Number.isFinite(y) && Number.isFinite(result.length * validMultiplier)) {
          result.push({
            rawX: result.length,
            y,
            angle: result.length * validMultiplier,
            sourceLine: i + 1
          });
          diagnostics.acceptedLines++;
        } else {
          diagnostics.rejectedLines++;
          diagnostics.rejected.push({ line: i + 1, reason: '数值溢出或角度无效', preview: line.slice(0, 80) });
        }
      }
    }
    if (!Number.isFinite(validMultiplier)) {
      diagnostics.rejected.push({ line: 0, reason: '角度换算倍率必须为正数', preview: String(angleMultiplier) });
    }
    diagnostics.rejected = diagnostics.rejected.slice(0, 20);
    return { points: result, diagnostics };
  }

  static stringifyData(points) {
    if (!Array.isArray(points)) return '';
    return points.map(p => `${p.rawX}\t${p.y}`).join('\n');
  }
  static extractIndependentCycles(dataPoints, periodDeg = 360, maxGroups = 3) {
    if (!Array.isArray(dataPoints) || !dataPoints.length) return [];
    const valid = dataPoints.filter(p => Number.isFinite(p.angle));
    if (!valid.length || !Number.isFinite(periodDeg) || periodDeg <= 0) return [];
    let minAngle = Infinity, maxAngle = -Infinity;
    for (const {angle} of valid) {
      minAngle = Math.min(minAngle, angle);
      maxAngle = Math.max(maxAngle, angle);
    }
    const fullCycles = Math.max(1, Math.min(maxGroups, Math.floor((maxAngle - minAngle) / periodDeg) || 1));
    const colors = ['#3b82f6', '#10b981', '#f59e0b'];
    const groups = Array.from({ length: fullCycles }, (_, i) => ({
      id: `group${i + 1}`,
      groupIndex: i,
      name: `Repeat ${i + 1} (${periodDeg}° 独立周期)`,
      color: colors[i % colors.length],
      start: minAngle + i * periodDeg,
      end: minAngle + (i + 1) * periodDeg,
      points: []
    }));

    valid.forEach(p => {
      const delta = p.angle - minAngle;
      if (delta > fullCycles * periodDeg + 1e-9) return;
      let groupIndex = Math.floor(delta / periodDeg);
      if (groupIndex >= fullCycles) groupIndex = fullCycles - 1;
      if (groupIndex < 0) groupIndex = 0;
      let relAngle = ((delta % periodDeg) + periodDeg) % periodDeg;
      if ((p.angle === maxAngle || Math.abs(delta - (groupIndex + 1) * periodDeg) < 1e-9) && delta > 0 && Math.abs(relAngle) < 1e-9) relAngle = periodDeg;
      groups[groupIndex].points.push({
        rawX: p.rawX,
        sourceIndex: p.sourceIndex,
        originalAngle: p.angle,
        relAngle,
        y: Number.isFinite(p.effectiveY) ? p.effectiveY : p.y
      });
    });
    return groups.filter(group => group.points.length);
  }

  // A repeat contributes one value at an angle, even when the scan includes
  // duplicate rows or the offset wraps both endpoints onto the same angle.
  static cycleMeans(points) {
    const bins = new Map();
    for (const {relAngle, y} of points) {
      if (!Number.isFinite(relAngle) || !Number.isFinite(y)) continue;
      const angle = Number(relAngle.toFixed(8));
      const bin = bins.get(angle) || {mean: 0, n: 0};
      bin.mean += (y - bin.mean) / ++bin.n;
      bins.set(angle, bin);
    }
    return new Map(Array.from(bins, ([angle, bin]) => [angle, bin.mean]));
  }

  static computeStatistics(groups) {
    if (!Array.isArray(groups) || !groups.length) return null;
    const angleMap = new Map();
    const slotCount = Math.max(3, ...groups.map((g, i) => (g.groupIndex ?? i) + 1));
    groups.forEach((group, i) => {
      for (const [angle, value] of this.cycleMeans(group.points)) {
        if (!angleMap.has(angle)) angleMap.set(angle, Array(slotCount).fill(undefined));
        angleMap.get(angle)[group.groupIndex ?? i] = value;
      }
    });
    if (!angleMap.size) return null;
    const stepStats = [...angleMap.keys()].sort((a, b) => a - b).map(relAngle => {
      const values = angleMap.get(relAngle);
      const sampleValues = values.filter(Number.isFinite);
      const n = sampleValues.length;
      const mean = sampleValues.reduce((sum, v) => sum + v / n, 0);
      const sd = n > 1 ? Math.hypot(...sampleValues.map(v => v - mean)) / Math.sqrt(n - 1) : null;
      const se = n > 1 ? sd / Math.sqrt(n) : null;
      const rsd = n > 1 && mean !== 0 ? sd / Math.abs(mean) * 100 : null;
      return {relAngle, n, values, sampleValues, mean, sd, se, rsd: Number.isFinite(rsd) ? rsd : null};
    });
    const high = stepStats.reduce((a, b) => b.mean > a.mean ? b : a);
    const low = stepStats.reduce((a, b) => b.mean < a.mean ? b : a);
    const max = high.mean, min = low.mean;
    const ratio = min > 0 ? max / min : null;
    const modulation = max > 0 && min >= 0 ? (1 - min / max) / (1 + min / max) : null;
    const rsds = stepStats.map(s => s.rsd).filter(Number.isFinite);
    return {stepStats, summary: {
      maxIntensity: max, maxAngle: high.relAngle, minIntensity: min, minAngle: low.relAngle,
      extinctionRatio: Number.isFinite(ratio) ? ratio : null,
      extinctionRatioDB: Number.isFinite(ratio) ? 10 * Math.log10(ratio) : null,
      modulationPercent: modulation === null ? null : modulation * 100,
      dolpEmpiricalPercent: modulation === null ? null : modulation * 100,
      dolpEmpirical: modulation,
      avgRSD: rsds.length ? rsds.reduce((a, b) => a + b / rsds.length, 0) : null
    }};
  }
}

if (typeof window !== 'undefined') {
  window.DataParser = DataParser;
}
