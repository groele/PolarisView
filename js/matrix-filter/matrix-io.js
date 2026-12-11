(() => {
  'use strict';

  const MF = (globalThis.MatrixFilter = globalThis.MatrixFilter || {});

  function xmlEsc(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function parseXlsxWorkbook(arrayBuffer) {
    const workbook = await XlsxReader.parseXlsxBuffer(arrayBuffer);
    return {
      sheetNames: workbook.sheetNames,
      sheetDiagnostics: workbook.sheetDiagnostics,
      readSheetRows: name => workbook.sheets[name] || []
    };
  }

  function parseDelimitedText(text) {
    const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)
      .filter(line => line.trim() && !line.trimStart().startsWith('#'));
    if (!lines.length) return [];
    const sample = lines.slice(0, 6);
    const delimiter = ['\t', ',', ';'].find(sep => sample.some(line => line.includes(sep)));
    const cell = token => token.trim() && Number.isFinite(Number(token)) ? Number(token) : token.trim();
    return lines.map(line => {
      if (!delimiter) return line.trim().split(/\s+/).map(cell);
      const result = [];
      let value = '', quoted = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (quoted && line[i + 1] === '"') { value += '"'; i++; }
          else quoted = !quoted;
        } else if (ch === delimiter && !quoted) {
          result.push(cell(value));
          value = '';
        } else value += ch;
      }
      if (quoted) throw new Error('数据行含未闭合的引号。');
      result.push(cell(value));
      return result;
    });
  }

  function csvCell(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
    let label = String(value ?? '').replace(/[\r\n]/g, ' ');
    if (/^[\s\x00-\x1f]*[=+\-@]/.test(label)) label = "'" + label;
    return /[,"\t;]/.test(label) ? '"' + label.replace(/"/g, '""') + '"' : label;
  }

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZipStore(fileMap) {
    const enc = new TextEncoder();
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const [name, content] of Object.entries(fileMap)) {
      const nameBytes = enc.encode(name);
      const dataBytes = typeof content === 'string' ? enc.encode(content) : content;
      const crc = crc32(dataBytes);
      const lfh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lfh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lfh.set(nameBytes, 30);
      locals.push(lfh, dataBytes);

      const cdh = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cdh.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      cdh.set(nameBytes, 46);
      centrals.push(cdh);
      offset += lfh.length + dataBytes.length;
    }
    const cdSize = centrals.reduce((s, a) => s + a.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, centrals.length, true);
    ev.setUint16(10, centrals.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    return new Blob([...locals, ...centrals, eocd], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
  }

  function idxToCol(i) {
    let s = '';
    let n = i + 1;
    while (n > 0) {
      const m = (n - 1) % 26;
      s = String.fromCharCode(65 + m) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function buildSheetXml(rows) {
    const parts = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
    ];
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      parts.push(`<row r="${r + 1}">`);
      for (let c = 0; c < row.length; c++) {
        const val = row[c];
        if (val === '' || val === null || val === undefined) continue;
        const ref = `${idxToCol(c)}${r + 1}`;
        if (typeof val === 'number' && Number.isFinite(val)) {
          parts.push(`<c r="${ref}"><v>${val}</v></c>`);
        } else {
          parts.push(`<c r="${ref}" t="inlineStr"><is><t>${xmlEsc(val)}</t></is></c>`);
        }
      }
      parts.push('</row>');
    }
    parts.push('</sheetData></worksheet>');
    return parts.join('');
  }

  function buildXlsxBlob(sheetsList) {
    if (globalThis.XlsxExporter?.createWorkbook) {
      return globalThis.XlsxExporter.createWorkbook(sheetsList);
    }
    const files = {
      '[Content_Types].xml':
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        sheetsList.map((_, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
        ).join('') + '</Types>',
      '_rels/.rels':
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>',
      'xl/workbook.xml':
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
        sheetsList.map((sh, i) => `<sheet name="${xmlEsc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
        '</sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheetsList.map((_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
        ).join('') + '</Relationships>'
    };
    sheetsList.forEach((sh, i) => {
      files[`xl/worksheets/sheet${i + 1}.xml`] = buildSheetXml(sh.rows);
    });
    return buildZipStore(files);
  }

  function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 0);
  }

  function generateDemoRows() {
    const nX = 420;
    const nCol = 48;
    const r1 = ['Raman_Shift (cm^-1)'];
    const r2 = ['Angle_deg'];
    for (let j = 0; j < nCol; j++) {
      r1.push(`Spec_${j + 1}_${(j * 7.5).toFixed(1)}deg`);
      r2.push(Number((j * 7.5).toFixed(1)));
    }
    const rows = [r1, r2];
    for (let i = 0; i < nX; i++) {
      const x = Number((80 + i * 1.2).toFixed(2));
      const row = [x];
      const u = i / (nX - 1);
      for (let j = 0; j < nCol; j++) {
        const ang = (j * 7.5 * Math.PI) / 180;
        const p1 = (240 + 480 * Math.cos(ang) ** 2) * (16 / ((x - 152) ** 2 + 16));
        const p2 = (160 + 380 * Math.sin(ang) ** 2) * (25 / ((x - 214) ** 2 + 25));
        const p3 = (320 + 260 * Math.cos(2 * ang) ** 2) * (9 / ((x - 524.8) ** 2 + 9));
        // 含缓慢荧光漂移背底 + 噪声 + 宇宙射线尖峰
        const bgDrift = 38 + 42 * u + 28 * Math.sin(u * Math.PI) * (0.7 + 0.3 * Math.cos(ang));
        const noise = ((Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1) * 24;
        let y = bgDrift + p1 + p2 + p3 + noise;
        if ((i * 31 + j * 17) % 523 === 0) y += 650 + (j % 5) * 120;
        row.push(Number(y.toFixed(2)));
      }
      rows.push(row);
    }
    return { rows, nX, nCol };
  }

  MF.io = {
    xmlEsc,
    parseXlsxWorkbook,
    parseDelimitedText,
    csvCell,
    buildXlsxBlob,
    downloadBlob,
    generateDemoRows
  };
})();
