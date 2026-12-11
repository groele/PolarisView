/** Shared filenames for data downloads and cross-workspace exports. */
const ExportNames = Object.freeze({
  stem(source, fallback = 'polarisview') {
    const name = String(source || '').trim().split(/[\\/]/).at(-1)
      .replace(/\.(?:polaris(?:-bundle)?\.json|xlsx?|csv|tsv|txt|dat|asc|json|png|jpe?g|tiff?|svg|html?)$/i, '');
    return this.clean(name, fallback);
  },

  clean(value, fallback) {
    const cleaned = Array.from(String(value || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim())
      .slice(0, 100).join('').replace(/^[. ]+|[. ]+$/g, '');
    const name = cleaned || fallback;
    return /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name) ? '_' + name : name;
  },

  matrixSource(matrix) {
    const sources = matrix?.provenance?.sources;
    return matrix?.provenance?.sourceFileName ||
      (sources?.length === 1 ? sources[0].fileName : '') || matrix?.fileName || '';
  },

  file(source, suffix, extension, { fallback = 'polarisview', qualifier = '', simulated = false } = {}) {
    const base = this.stem(source, fallback);
    const detail = qualifier ? '_' + this.clean(qualifier, 'selection') : '';
    const simulation = simulated && !/(?:^|[ _-])(?:simulation|demo)(?:[ _-]|$)/i.test(base) ? '_simulation' : '';
    const prefix = Array.from(base + detail).slice(0, 150).join('').replace(/[. ]+$/g, '');
    return `${prefix}${simulation}${suffix ? '_' + suffix : ''}.${extension}`;
  }
});
