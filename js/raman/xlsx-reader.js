/**
 * xlsx-reader.js
 * Zero-dependency browser & Node.js XLSX / CSV / TXT spectral matrix reader.
 * Uses native DecompressionStream('deflate-raw') to extract ZIP entries from .xlsx files.
 */

class XlsxReader {
  /**
   * Parse an ArrayBuffer of an .xlsx file into { sheetNames, sheets }.
   * Each sheet is { name, rows: (number|string|null)[][] }.
   */
  static async parseXlsxBuffer(arrayBuffer) {
    const entries = await this.unzipEntries(new Uint8Array(arrayBuffer));
    const decoder = new TextDecoder('utf-8');

    const workbookXml = entries.get('xl/workbook.xml');
    if (!workbookXml) throw new Error('无效的 XLSX 文件：缺少 xl/workbook.xml');
    const workbookStr = decoder.decode(workbookXml);

    const relsXml = entries.get('xl/_rels/workbook.xml.rels');
    const relMap = new Map();
    if (relsXml) {
      const relsStr = decoder.decode(relsXml);
      for (const m of relsStr.matchAll(/<Relationship\b([^>]+)\/?>/g)) {
        const attrs = this.parseAttrs(m[1]);
        if (attrs.Id && attrs.Target) {
          const target = attrs.Target.startsWith('/')
            ? attrs.Target.slice(1)
            : (attrs.Target.startsWith('xl/') ? attrs.Target : `xl/${attrs.Target}`);
          relMap.set(attrs.Id, target);
        }
      }
    }

    let sharedStrings = [];
    const ssBytes = entries.get('xl/sharedStrings.xml');
    if (ssBytes) {
      sharedStrings = this.parseSharedStrings(decoder.decode(ssBytes));
    }

    const sheetDefs = [];
    for (const m of workbookStr.matchAll(/<sheet\b([^>]+)\/?>/g)) {
      const attrs = this.parseAttrs(m[1]);
      const name = this.unescapeXml(attrs.name || `Sheet${sheetDefs.length + 1}`);
      const rId = attrs['r:id'];
      const path = (rId && relMap.get(rId)) || `xl/worksheets/sheet${sheetDefs.length + 1}.xml`;
      sheetDefs.push({ name, path });
    }

    if (sheetDefs.length === 0) {
      for (const key of entries.keys()) {
        if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(key)) {
          sheetDefs.push({ name: key.split('/').pop().replace(/\.xml$/i, ''), path: key });
        }
      }
    }

    const sheets = {};
    const sheetNames = [];
    for (const def of sheetDefs) {
      const bytes = entries.get(def.path);
      if (!bytes) continue;
      const rows = this.parseWorksheetXml(decoder.decode(bytes), sharedStrings);
      sheetNames.push(def.name);
      sheets[def.name] = rows;
    }

    if (sheetNames.length === 0) throw new Error('XLSX 文件中未找到可读取的工作表');
    return { sheetNames, sheets };
  }

  static async unzipEntries(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Locate End of Central Directory (EOCD) signature 0x06054b50
    let eocdOffset = -1;
    const minOffset = Math.max(0, bytes.length - 65558);
    for (let i = bytes.length - 22; i >= minOffset; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) throw new Error('无法定位 ZIP 中央目录，文件可能已损坏或非标准 XLSX');

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    const entries = new Map();
    const decoder = new TextDecoder('utf-8');

    let ptr = cdOffset;
    for (let idx = 0; idx < totalEntries && ptr + 46 <= bytes.length; idx++) {
      if (view.getUint32(ptr, true) !== 0x02014b50) break;
      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localHeaderOffset = view.getUint32(ptr + 42, true);
      const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      if (name.endsWith('/') || !name.toLowerCase().endsWith('.xml') && !name.toLowerCase().endsWith('.rels')) {
        continue;
      }

      if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
        continue;
      }
      const lNameLen = view.getUint16(localHeaderOffset + 26, true);
      const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
      const compressed = bytes.subarray(dataStart, dataStart + compSize);

      if (method === 0) {
        entries.set(name, compressed);
      } else if (method === 8) {
        const decompressed = await this.inflateRaw(compressed);
        entries.set(name, decompressed);
      }
    }
    return entries;
  }

  static async inflateRaw(compressedBytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('当前运行环境不支持 DecompressionStream，无法解压 XLSX');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(compressedBytes);
    writer.close();
    const ab = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(ab);
  }

  static parseAttrs(attrStr) {
    const attrs = {};
    for (const m of attrStr.matchAll(/([a-zA-Z0-9_:-]+)="([^"]*)"/g)) {
      attrs[m[1]] = m[2];
    }
    return attrs;
  }

  static unescapeXml(str) {
    return str
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'");
  }

  static parseSharedStrings(xml) {
    const list = [];
    for (const siMatch of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
      const inner = siMatch[1];
      const parts = [];
      for (const tMatch of inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) {
        parts.push(this.unescapeXml(tMatch[1]));
      }
      list.push(parts.join(''));
    }
    return list;
  }

  static colRefToIndex(ref) {
    let col = 0;
    for (let i = 0; i < ref.length; i++) {
      const code = ref.charCodeAt(i);
      if (code >= 65 && code <= 90) {
        col = col * 26 + (code - 64);
      } else if (code >= 97 && code <= 122) {
        col = col * 26 + (code - 96);
      } else {
        break;
      }
    }
    return col - 1;
  }

  static parseWorksheetXml(xml, sharedStrings) {
    const rows = [];
    let maxCol = 0;

    for (const rowMatch of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const rowAttrs = this.parseAttrs(rowMatch[1]);
      const rowIdx = rowAttrs.r ? parseInt(rowAttrs.r, 10) - 1 : rows.length;
      while (rows.length <= rowIdx) rows.push([]);
      const currentRow = rows[rowIdx];
      let nextColIdx = 0;

      for (const cellMatch of rowMatch[2].matchAll(/<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = this.parseAttrs(cellMatch[1]);
        const body = cellMatch[2] || '';
        const colIdx = attrs.r ? this.colRefToIndex(attrs.r) : nextColIdx;
        nextColIdx = colIdx + 1;
        if (colIdx + 1 > maxCol) maxCol = colIdx + 1;

        const type = attrs.t || 'n';
        let value = null;

        if (type === 'inlineStr') {
          const tMatches = [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)];
          value = tMatches.map(m => this.unescapeXml(m[1])).join('');
        } else {
          const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
          if (vMatch) {
            const raw = vMatch[1];
            if (type === 's') {
              const sIdx = parseInt(raw, 10);
              value = Number.isInteger(sIdx) && sIdx < sharedStrings.length ? sharedStrings[sIdx] : raw;
            } else if (type === 'str' || type === 'e') {
              value = this.unescapeXml(raw);
            } else if (type === 'b') {
              value = raw === '1';
            } else {
              const num = Number(raw);
              value = Number.isFinite(num) ? num : raw;
            }
          }
        }
        currentRow[colIdx] = value;
      }
    }

    // Normalize row lengths
    return rows.map(r => {
      if (r.length < maxCol) {
        const padded = r.slice();
        while (padded.length < maxCol) padded.push(null);
        return padded;
      }
      return r;
    });
  }

  /**
   * Parse CSV / TSV / TXT text (including WITec ASCII [Header]/[Data] exports)
   * into { rows, meta }.
   */
  static parseDelimitedTextWithMeta(text) {
    const rawLines = text.split(/\r?\n/);
    const meta = {};
    let startLine = 0;

    // Detect WITec ASCII [Data] section header
    for (let i = 0; i < Math.min(rawLines.length, 120); i++) {
      const t = rawLines[i].trim();
      if (/^\[data\]$/i.test(t)) {
        startLine = i + 1;
        break;
      }
      const kv = t.match(/^([A-Za-z0-9 _\-\/]+)\s*[:=]\s*(.+)$/);
      if (kv && !Number.isFinite(Number(kv[1].trim()))) {
        meta[kv[1].trim()] = kv[2].trim();
      }
    }

    const lines = rawLines.slice(startLine).filter(line => {
      const t = line.trim();
      return t && !t.startsWith('#') && !t.startsWith('//') && !t.startsWith('%') && !/^\[.*\]$/.test(t);
    });

    const rows = lines.map(line => {
      const trimmed = line.trim();
      const tokens = line.includes('\t')
        ? line.split('\t')
        : (/[,;]/.test(trimmed) ? trimmed.split(/[,;]/) : trimmed.split(/\s+/));
      return tokens.map(rawTok => {
        const tok = rawTok.trim();
        const num = Number(tok);
        return tok !== '' && Number.isFinite(num) ? num : tok;
      });
    });

    return { rows, meta };
  }

  /**
   * Parse CSV / TSV / TXT text into a 2D array of numbers/strings.
   */
  static parseDelimitedText(text) {
    return this.parseDelimitedTextWithMeta(text).rows;
  }

  static async readTextFile(file) {
    const buffer = await file.arrayBuffer();
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(buffer), encoding: 'UTF-8' };
    } catch (_) {
      return { text: new TextDecoder('gbk').decode(buffer), encoding: 'GBK' };
    }
  }

  static hasMatrixColumns(rows) {
    let numericRows = 0;
    const intensityColumns = new Set();
    for (const row of rows) {
      if (!Number.isFinite(this.numericCell(row[0]))) continue;
      numericRows++;
      for (let col = 1; col < row.length && intensityColumns.size < 2; col++) {
        if (Number.isFinite(this.numericCell(row[col]))) intensityColumns.add(col);
      }
      if (numericRows >= 3 && intensityColumns.size >= 2) return true;
    }
    return false;
  }

  static numericCell(cell) {
    if (typeof cell === 'number') return cell;
    if (typeof cell === 'string' && cell.trim() !== '') return Number(cell);
    return NaN;
  }

  /**
   * Merge multiple WITec exported text files:
   * - Supports 2-file X-Axis + Y-Axis pairing
   * - Supports N single-spectrum (2-column) files sorted naturally by filename
   */
  static mergeTextFiles(fileItems, groupName = 'WITec_Merged_Matrix') {
    if (!Array.isArray(fileItems) || fileItems.length < 2) {
      throw new Error('合并至少需要 2 个光谱文本文件');
    }

    const sorted = [...fileItems].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );
    const parsedList = sorted.map(item => {
      const { rows, meta } = this.parseDelimitedTextWithMeta(item.text);
      const numericRows = rows.filter(r => r.some(v => typeof v === 'number' && Number.isFinite(v)));
      const colCounts = numericRows.slice(0, 5).map(r => r.filter(v => typeof v === 'number' && Number.isFinite(v)).length);
      const typicalCols = colCounts.length ? Math.max(...colCounts) : 0;
      return { name: item.name, rows, numericRows, typicalCols, meta };
    });

    // Case A: 2-file X-Axis (1 col) + Y-Axis (M cols) pairing
    if (parsedList.length === 2) {
      const [a, b] = parsedList;
      const xFile = a.typicalCols === 1 ? a : (b.typicalCols === 1 ? b : null);
      const yFile = xFile === a ? b : (xFile === b ? a : null);
      if (xFile && yFile && xFile.numericRows.length >= 3) {
        const n = xFile.numericRows.length;
        if (n !== yFile.numericRows.length) {
          throw new Error(`X-Axis 与 Y-Axis 的数据行数不一致（${n} 与 ${yFile.numericRows.length}）。`);
        }
        const combinedRows = [];
        for (let i = 0; i < n; i++) {
          const xVal = xFile.numericRows[i].find(v => typeof v === 'number' && Number.isFinite(v));
          const yVals = yFile.numericRows[i];
          combinedRows.push([xVal, ...yVals]);
        }
        const matrix = this.buildSpectralMatrix(combinedRows, `${xFile.name} + ${yFile.name}`);
        matrix.witecMeta = { ...xFile.meta, ...yFile.meta };
        matrix.sourceFiles = [xFile.name, yFile.name];
        matrix.mergeMethod = 'paired_axes';
        return matrix;
      }
    }

    // Case B: Multiple single-spectrum (2+ column) files -> take col0 as shift, col1 as intensity
    const matrices = parsedList.map(p => this.buildSpectralMatrix(p.rows, p.name));
    const baseShift = matrices[0].shiftAxis;
    const nRows = baseShift.length;
    const interpY = (shiftArr, yArr, targetX) => {
      if (targetX <= shiftArr[0]) return yArr[0];
      if (targetX >= shiftArr[shiftArr.length - 1]) return yArr[yArr.length - 1];
      let lo = 0, hi = shiftArr.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (shiftArr[mid] <= targetX) lo = mid;
        else hi = mid;
      }
      const dx = Math.max(1e-9, shiftArr[hi] - shiftArr[lo]);
      const t = (targetX - shiftArr[lo]) / dx;
      return yArr[lo] + t * (yArr[hi] - yArr[lo]);
    };

    const mergedSpectra = [];
    const mergedLabels = [];
    const interpolatedFiles = [];
    for (let mIdx = 0; mIdx < matrices.length; mIdx++) {
      const m = matrices[mIdx];
      const sameGrid = m.rowCount === nRows && m.shiftAxis.every((x, index) => Math.abs(x - baseShift[index]) < 1e-3);
      if (!sameGrid) interpolatedFiles.push(m.fileName);
      for (let s = 0; s < m.spectra.length; s++) {
        if (sameGrid) {
          mergedSpectra.push(Float64Array.from(m.spectra[s]));
        } else {
          const col = new Float64Array(nRows);
          for (let r = 0; r < nRows; r++) col[r] = interpY(m.shiftAxis, m.spectra[s], baseShift[r]);
          mergedSpectra.push(col);
        }
        mergedLabels.push(m.spectra.length === 1 ? m.fileName.replace(/\.[^.]+$/, '') : `${m.fileName}_${s + 1}`);
      }
    }

    return {
      fileName: `${groupName} (${sorted.length} 文件)`,
      sourceFiles: matrices.map(matrix => matrix.fileName),
      mergeMethod: 'stacked_spectra',
      interpolatedFiles,
      hasHeader: false,
      xAxisHeader: matrices[0]?.xAxisHeader || '',
      rowCount: nRows,
      spectrumCount: mergedSpectra.length,
      isSingleSpectrum: mergedSpectra.length === 1,
      shiftAxis: Float64Array.from(baseShift),
      spectra: mergedSpectra,
      columnLabels: mergedLabels,
      shiftMin: baseShift[0],
      shiftMax: baseShift[nRows - 1],
      witecMeta: parsedList[0]?.meta || {}
    };
  }

  /**
   * Convert a 2D table (rows x cols) into a structured spectral dataset (Raman / PL).
   */
  static buildSpectralMatrix(rows, fileName = 'dataset', witecMeta = {}) {
    if (!Array.isArray(rows) || rows.length < 3) {
      throw new Error('数据行数不足（至少需要 3 行光谱数据）');
    }

    // Detect if row 0 is a header row (contains non-numeric text)
    const firstIndex = rows.findIndex(row => row.some(cell => cell != null && String(cell).trim() !== ''));
    if (firstIndex < 0) throw new Error('数据表为空。');
    const firstRow = rows[firstIndex];
    const hasHeader = firstRow.some(cell => typeof cell === 'string' && cell.trim() !== '' && !Number.isFinite(Number(cell)));
    const xAxisHeader = hasHeader && firstRow[0] !== null && firstRow[0] !== undefined ? String(firstRow[0]).trim() : '';
    const dataStart = firstIndex + Number(hasHeader);
    const dataRows = rows.slice(dataStart);
    const numCols = dataRows.reduce((max, row) => Math.max(max, row.length), 0);
    if (numCols < 2) throw new Error('至少需要 2 列（第 1 列为光谱横轴，第 2 列起为光谱强度）');

    const pairs = [];
    const colHasNumeric = new Array(numCols - 1).fill(false);

    for (let r = 0; r < dataRows.length; r++) {
      const row = dataRows[r];
      const x = this.numericCell(row[0]);
      if (!Number.isFinite(x)) continue;
      const vals = [];
      for (let c = 1; c < numCols; c++) {
        const y = this.numericCell(row[c]);
        if (Number.isFinite(y)) colHasNumeric[c - 1] = true;
        vals.push(y);
      }
      pairs.push({ x, vals, line: dataStart + r + 1 });
    }

    const validColIndices = [];
    for (let c = 0; c < numCols - 1; c++) {
      if (colHasNumeric[c]) validColIndices.push(c);
    }
    if (pairs.length < 3 || validColIndices.length === 0) {
      throw new Error('未解析到足够的有效光谱横轴或强度数值行');
    }
    for (const { vals, line } of pairs) {
      const missing = validColIndices.find(c => !Number.isFinite(vals[c]));
      if (missing !== undefined) {
        throw new Error(`数据表第 ${line} 行、第 ${missing + 2} 列缺少有效强度值，请核对原始导出。`);
      }
    }

    let needsSort = false;
    for (let i = 1; i < pairs.length; i++) {
      if (pairs[i].x < pairs[i - 1].x) {
        needsSort = true;
        break;
      }
    }
    if (needsSort) {
      pairs.sort((a, b) => a.x - b.x);
    }

    const shiftList = pairs.map(p => p.x);
    const shiftAxis = Float64Array.from(shiftList);
    const spectra = validColIndices.map(c => Float64Array.from(pairs.map(p => p.vals[c])));
    const columnLabels = validColIndices.map((c, idx) => {
      if (hasHeader && firstRow[c + 1] !== null && firstRow[c + 1] !== undefined && String(firstRow[c + 1]).trim() !== '') {
        return String(firstRow[c + 1]).trim();
      }
      return `Spec ${idx + 1}`;
    });

    return {
      fileName,
      hasHeader,
      xAxisHeader,
      rowCount: shiftAxis.length,
      spectrumCount: spectra.length,
      isSingleSpectrum: spectra.length === 1,
      shiftAxis,
      spectra,
      columnLabels,
      shiftMin: shiftAxis[0],
      shiftMax: shiftAxis[shiftAxis.length - 1],
      witecMeta: witecMeta || {}
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { XlsxReader };
}
