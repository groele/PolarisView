/**
 * xlsx-reader.js
 * Zero-dependency browser & Node.js XLSX / CSV / TXT spectral matrix reader.
 * Uses native DecompressionStream('deflate-raw') to extract ZIP entries from .xlsx files.
 */

class XlsxReader {
  static get MAX_FILE_BYTES() { return 64 * 1024 * 1024; }

  static validateFileList(files) {
    if (files.length > 256 || files.reduce((bytes, item) => bytes + item.size, 0) > this.MAX_FILE_BYTES) {
      throw new Error('单次导入限 256 个文件及合计 64 MiB，请拆分数据批次。');
    }
  }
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

    const sheets = Object.create(null);
    const sheetDiagnostics = Object.create(null);
    const sheetNames = [];
    for (const def of sheetDefs) {
      const bytes = entries.get(def.path);
      if (!bytes) continue;
      if (Object.hasOwn(sheets, def.name)) throw new Error('XLSX 中存在重复工作表名。');
      const xml = decoder.decode(bytes);
      const rows = this.parseWorksheetXml(xml, sharedStrings);
      sheetDiagnostics[def.name] = { formulaCells: [...xml.matchAll(/<f(?:\s|>)/g)].length };
      sheetNames.push(def.name);
      sheets[def.name] = rows;
    }

    if (sheetNames.length === 0) throw new Error('XLSX 文件中未找到可读取的工作表');
    return { sheetNames, sheets, sheetDiagnostics };
  }

  static async unzipEntries(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Locate End of Central Directory (EOCD) signature 0x06054b50
    let eocdOffset = -1;
    if (bytes.length > this.MAX_FILE_BYTES) throw new Error('XLSX 文件超过 64 MiB。');
    const minOffset = Math.max(0, bytes.length - 65558);
    for (let i = bytes.length - 22; i >= minOffset; i--) {
      if (view.getUint32(i, true) === 0x06054b50 && i + 22 + view.getUint16(i + 20, true) === bytes.length) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) throw new Error('无法定位 ZIP 中央目录，文件可能已损坏或非标准 XLSX');

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    const entries = new Map();
    const decoder = new TextDecoder('utf-8');

    const cdSize = view.getUint32(eocdOffset + 12, true);
    if (totalEntries > 4096 || cdOffset + cdSize > eocdOffset || view.getUint16(eocdOffset + 4, true) ||
      view.getUint16(eocdOffset + 6, true)) throw new Error('XLSX 的 ZIP 容器规模或结构不受支持。');
    let expanded = 0;
    let ptr = cdOffset;
    for (let idx = 0; idx < totalEntries; idx++) {
      if (ptr + 46 > cdOffset + cdSize || view.getUint32(ptr, true) !== 0x02014b50) {
        throw new Error('ZIP 中央目录损坏。');
      }
      const flags = view.getUint16(ptr + 8, true);
      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const expectedSize = view.getUint32(ptr + 24, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localHeaderOffset = view.getUint32(ptr + 42, true);
      if (ptr + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) throw new Error('ZIP 条目超出中央目录。');
      const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      if (name.endsWith('/') || !name.toLowerCase().endsWith('.xml') && !name.toLowerCase().endsWith('.rels')) {
        continue;
      }

      expanded += expectedSize;
      if (expectedSize > 64 * 1024 * 1024 || expanded > 128 * 1024 * 1024) {
        throw new Error('XLSX XML 解压尺寸超出限制。');
      }
      if (flags & 1 || entries.has(name) || localHeaderOffset + 30 > cdOffset ||
        view.getUint32(localHeaderOffset, true) !== 0x04034b50) throw new Error('ZIP 条目加密、重复或损坏。');
      const lNameLen = view.getUint16(localHeaderOffset + 26, true);
      const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
      if (dataStart + compSize > cdOffset) throw new Error('ZIP 条目数据被截断。');
      const compressed = bytes.subarray(dataStart, dataStart + compSize);
      if (method !== 0 && method !== 8) throw new Error('不支持的 ZIP 压缩方式。');
      const xml = method === 0 ? compressed : await this.inflateRaw(compressed, expectedSize);
      if (xml.length !== expectedSize) throw new Error('ZIP 条目的解压长度与目录不同。');
      entries.set(name, xml);
    }
    return entries;
  }

  static async inflateRaw(compressedBytes, expectedSize) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('当前运行环境不支持 DecompressionStream，无法解压 XLSX');
    }
    const reader = new Blob([compressedBytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const output = new Uint8Array(expectedSize);
    let length = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (length + value.length > output.length) {
          await reader.cancel();
          throw new Error('ZIP 解压输出超出声明尺寸。');
        }
        output.set(value, length);
        length += value.length;
      }
    } finally {
      reader.releaseLock();
    }
    return output.subarray(0, length);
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
    let cellCount = 0;

    for (const rowMatch of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const rowAttrs = this.parseAttrs(rowMatch[1]);
      const rowIdx = rowAttrs.r ? parseInt(rowAttrs.r, 10) - 1 : rows.length;
      if (!Number.isInteger(rowIdx) || rowIdx < rows.length || rowIdx >= 1048576) throw new Error('XLSX 行号无效或重复。');
      while (rows.length <= rowIdx) rows.push([]);
      const currentRow = rows[rowIdx];
      let nextColIdx = 0;

      for (const cellMatch of rowMatch[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = this.parseAttrs(cellMatch[1]);
        const body = cellMatch[2] || '';
        const colIdx = attrs.r ? this.colRefToIndex(attrs.r) : nextColIdx;
        if (!Number.isInteger(colIdx) || colIdx < nextColIdx || colIdx >= 16384 || ++cellCount > 3000000) {
          throw new Error('XLSX 单元格位置无效，或单表超过 300 万单元格。');
        }
        nextColIdx = colIdx + 1;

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

    return rows;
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
      // Delimiters inside quoted CSV labels do not create extra spectra.
      const bare = trimmed.replace(/"(?:[^"]|"")*"/g, '');
      const sep = ['\t', ',', ';'].find(c => bare.includes(c));
      const tokens = [];
      if (!sep) tokens.push(...trimmed.split(/\s+/));
      else if (!line.includes('"')) tokens.push(...line.split(sep));
      else {
        let quoted = false, value = '';
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') {
            if (quoted && line[i+1] === '"') { value += '"'; i++; }
            else quoted = !quoted;
          } else if (!quoted && ch === sep) {
            tokens.push(value);
            value = '';
          } else value += ch;
        }
        if (quoted) throw new Error('数据行含未闭合的引号。');
        tokens.push(value);
      }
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

  static async readTextFile(file, buffer = null) {
    buffer ??= await file.arrayBuffer();
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(buffer), encoding: 'UTF-8' };
    } catch (_) {
      return { text: new TextDecoder('gbk', { fatal: true }).decode(buffer), encoding: 'GBK' };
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
      a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }) || (a.name < b.name ? -1 : Number(a.name > b.name))
    );
    const parsedList = sorted.map(item => {
      const { rows, meta } = this.parseDelimitedTextWithMeta(item.text);
      const numericRows = rows.filter(r => r.some(v => typeof v === 'number' && Number.isFinite(v)));
      const malformed = rows.findIndex((row, index) => index > 0 && row.some(v => String(v ?? '').trim()) &&
        !row.some(v => typeof v === 'number' && Number.isFinite(v)));
      if (malformed >= 0) throw new Error(item.name + ' 第 ' + (malformed + 1) + ' 行没有有效数值。');
      const colCounts = numericRows.map(r => r.filter(v => typeof v === 'number' && Number.isFinite(v)).length);
      const typicalCols = colCounts.length ? Math.max(...colCounts) : 0;
      return { name: item.name, rows, numericRows, typicalCols, meta };
    });

    const axisFilePattern = /^(.*?)([xy])[-_ ]?axis\.[^.]+$/i;
    // Only pair files explicitly marked as the two axes of the same export.
    if (parsedList.length === 2) {
      const [a, b] = parsedList;
      const [aName, bName] = [a.name.match(axisFilePattern), b.name.match(axisFilePattern)];
      if (aName && bName && aName[1].toLowerCase() === bName[1].toLowerCase() &&
        aName[2].toLowerCase() !== bName[2].toLowerCase()) {
        const [xFile, yFile] = aName[2].toLowerCase() === 'x' ? [a, b] : [b, a];
        const n = xFile.numericRows.length;
        if (n !== yFile.numericRows.length) {
          throw new Error(`X-Axis 与 Y-Axis 的数据行数不一致（${n} 与 ${yFile.numericRows.length}）。`);
        }
        const combinedRows = [];
        for (let i = 0; i < n; i++) {
          const xRow = xFile.numericRows[i];
          const yVals = yFile.numericRows[i];
          if (xRow.length !== 1 || !Number.isFinite(xRow[0]) || yVals.length !== yFile.numericRows[0].length ||
            !yVals.every(Number.isFinite)) {
            throw new Error('X-Axis / Y-Axis 第 ' + (i + 1) + ' 行的列数或数值无效。');
          }
          const xVal = xRow[0];
          combinedRows.push([xVal, ...yVals]);
        }
        const matrix = this.buildSpectralMatrix(combinedRows, `${xFile.name} + ${yFile.name}`);
        const xHeader = xFile.rows[0]?.[0];
        if (this.axisUnitFromHeader(xHeader)) matrix.xAxisHeader = String(xHeader);
        matrix.witecMeta = { ...xFile.meta, ...yFile.meta };
        matrix.sourceFiles = [xFile.name, yFile.name];
        matrix.mergeMethod = 'paired_axes';
        return matrix;
      }
    }
    if (parsedList.some(file => axisFilePattern.test(file.name) || file.typicalCols < 2)) {
      throw new Error('独立 X-Axis 和 Y-Axis 文件须来自同一次导出并保留相同文件名前缀。');
    }

    // Case B: Multiple single-spectrum (2+ column) files -> take col0 as shift, col1 as intensity
    const matrices = parsedList.map(p => this.buildSpectralMatrix(p.rows, p.name, p.meta));
    if (matrices.some(m => m.importDiagnostics.columnOpticalAnglesDeg)) {
      throw new Error('含 Angle_deg 的文件请单独导入，以保留各光谱的采集角度。');
    }
    const units = new Set(matrices.map(m => this.axisUnitFromHeader(m.xAxisHeader)));
    if (units.size > 1) throw new Error('批量文件的横轴单位不同或只在部分文件中声明，无法合并。');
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
      const dx = shiftArr[hi] - shiftArr[lo];
      const t = (targetX - shiftArr[lo]) / dx;
      return yArr[lo] + t * (yArr[hi] - yArr[lo]);
    };

    const mergedSpectra = [];
    const mergedLabels = [];
    const interpolatedFiles = [];
    for (let mIdx = 0; mIdx < matrices.length; mIdx++) {
      const m = matrices[mIdx];
      const sameGrid = m.rowCount === nRows && m.shiftAxis.every((x, index) => x === baseShift[index]);
      if (!sameGrid) {
        if (baseShift[0] < m.shiftMin || baseShift[nRows - 1] > m.shiftMax) {
          throw new Error(m.fileName + ' 的横轴未覆盖基准文件的范围，需要外推，已停止合并。');
        }
        interpolatedFiles.push(m.fileName);
      }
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
      interpolationGridSource: matrices[0].fileName,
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
  static axisUnitFromHeader(header) {
    const label = String(header || '').replace(/_/g, ' ').trim();
    if (/\bev\b|photon\s*energy|能量/i.test(label)) return 'pl_ev';
    if (/\bnm\b|wavelength|波长/i.test(label)) return 'pl_nm';
    if (/absolute|绝对/i.test(label) && /wave\s*number|波数|cm/i.test(label)) return 'absolute_wavenumber_cm';
    if (/\bshift\b|\brelative\b|拉曼|位移|相对/i.test(label)) return 'raman_shift_cm';
    if (/wave\s*number|波数/i.test(label)) return 'wavenumber_cm';
    if (/cm\s*\^?\s*[⁻−-]\s*[¹1]|1\s*\/\s*cm/i.test(label)) return 'cm_inverse';
    return null;
  }

  // Internal handoff: copy numeric columns once. Never round-trip through text or
  // drop empty columns, and apply exactly the same permutation to X and every Y.
  static fromProcessedColumns({x, Y, labels, angles, title}, fileName) {
    if (!Array.isArray(x) || x.length < 3 || !Array.isArray(Y) || !Y.length ||
        !Array.isArray(labels) || labels.length !== Y.length || !labels.every(v => typeof v === 'string' && v.trim()))
      throw new Error('光谱矩阵维度或列名不完整。');
    if ((x.length + (angles ? 1 : 0)) * (Y.length + 1) > 3000000)
      throw new Error('光谱矩阵超过 300 万个单元格，请拆分后导入。');
    if (angles != null && (!Array.isArray(angles) || angles.length !== Y.length || !angles.every(Number.isFinite)))
      throw new Error('Angle_deg 与光谱列不对应。');
    const descending = x[1] < x[0];
    const copy = (values, label) => {
      if (!Array.isArray(values) || values.length !== x.length) throw new Error(label + '长度与横轴不一致。');
      const out = new Float64Array(x.length);
      for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (!Number.isFinite(v)) throw new Error(label + '第 ' + (i + 1) + ' 点无效，请先处理缺失值。');
        out[descending ? x.length - i - 1 : i] = v;
      }
      return out;
    };
    const shiftAxis = copy(x, '横轴');
    for (let i = 1; i < x.length; i++) {
      if (shiftAxis[i] <= shiftAxis[i-1]) throw new Error('光谱横轴重复或折返，请先分段处理。');
    }
    const spectra = Array.from(Y, (column, j) => copy(column, '第 ' + (j + 1) + ' 列'));
    return {
      fileName, hasHeader:true, xAxisHeader:title, columnLabels:labels.slice(), witecMeta:{},
      rowCount:x.length, spectrumCount:Y.length, isSingleSpectrum:Y.length === 1,
      shiftAxis, spectra, shiftMin:shiftAxis[0], shiftMax:shiftAxis.at(-1),
      importDiagnostics: {axisReordered:descending, retainedIntensityColumns:labels.map((_, i) => i + 2),
        ...(angles ? {columnOpticalAnglesDeg:angles.slice()} : {})},
    };
  }

  static buildSpectralMatrix(rows, fileName = 'dataset', witecMeta = {}, { allowRepeatedAxis = false } = {}) {
    if (!Array.isArray(rows) || rows.length < 3) {
      throw new Error('数据行数不足（至少需要 3 行光谱数据）');
    }

    // Detect if row 0 is a header row (contains non-numeric text)
    const firstIndex = rows.findIndex(row => row.some(cell => cell != null && String(cell).trim() !== ''));
    if (firstIndex < 0) throw new Error('数据表为空。');
    const firstRow = rows[firstIndex];
    const hasHeader = !Number.isFinite(this.numericCell(firstRow[0])) &&
      firstRow.some(cell => typeof cell === 'string' && cell.trim() !== '' && !Number.isFinite(Number(cell)));
    const xAxisHeader = hasHeader && firstRow[0] !== null && firstRow[0] !== undefined ? String(firstRow[0]).trim() : '';
    const dataStart = firstIndex + Number(hasHeader);
    const dataRows = rows.slice(dataStart);
    const angleRow = hasHeader && /^Angle_deg$/i.test(String(dataRows[0]?.[0]).trim()) ? dataRows[0] : null;
    const numCols = dataRows.reduce((max, row) => Math.max(max, row.length), 0);
    if (dataRows.length * numCols > 3000000) throw new Error('光谱矩阵超过 300 万个单元格，请拆分后导入。');
    if (numCols < 2) throw new Error('至少需要 2 列（第 1 列为光谱横轴，第 2 列起为光谱强度）');

    const pairs = [];
    const colHasNumeric = new Array(numCols - 1).fill(false);

    for (let r = 0; r < dataRows.length; r++) {
      const row = dataRows[r];
      const x = this.numericCell(row[0]);
      if (!Number.isFinite(x)) {
        if (!row.some(cell => String(cell ?? '').trim())) continue;
        if (row === angleRow) continue;
        throw new Error('数据表第 ' + (dataStart + r + 1) + ' 行的横轴无效。');
      }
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
    const columnOpticalAnglesDeg = angleRow ? validColIndices.map(c => this.numericCell(angleRow[c + 1])) : null;
    if (angleRow && (columnOpticalAnglesDeg.some(value => !Number.isFinite(value)) ||
      angleRow.slice(1).some((value, c) => String(value ?? '').trim() && !colHasNumeric[c]))) {
      throw new Error('Angle_deg 行与光谱强度列不对应，请检查是否缺失角度或整列强度。');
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

    for (let i = 1; i < pairs.length; i++) {
      if (!allowRepeatedAxis && pairs[i].x === pairs[i - 1].x) {
        throw new Error('检测到重复横轴 ' + pairs[i].x + '（数据表第 ' + pairs[i - 1].line + ' 与 ' + pairs[i].line + ' 行）。');
      }
    }
    // Fill final column buffers once. Avoid per-column temporary arrays.
    const shiftAxis = new Float64Array(pairs.length);
    const spectra = validColIndices.map(() => new Float64Array(pairs.length));
    for (let i=0; i<pairs.length; ++i) {
      const row = pairs[i];
      shiftAxis[i] = row.x;
      for (let c=0; c<spectra.length; ++c) spectra[c][i] = row.vals[validColIndices[c]];
    }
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
      importDiagnostics: { axisReordered: needsSort, retainedIntensityColumns: validColIndices.map(i => i + 2),
        ...(columnOpticalAnglesDeg ? { columnOpticalAnglesDeg } : {}) },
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
