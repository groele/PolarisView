// The last result per window belongs to one processed pair and one acquisition setup.
class PeakAnalysis {
  entries = new Map();
  compute(matrix, reference, windows, extractionConfig, fitter) {
    const setup = JSON.stringify(extractionConfig);
    if (this.main !== matrix || this.reference !== reference || this.setup !== setup || this.fitter !== fitter) {
      this.entries.clear();
      this.main = matrix;
      this.reference = reference;
      this.setup = setup;
      this.fitter = fitter;
    }
    const next = new Map();
    const values = windows.map(win => {
      const signature = JSON.stringify(win);
      const saved = this.entries.get(win.id);
      if (saved && saved.signature === signature) {
        next.set(win.id, saved);
        return {win,...saved.value};
      }
      const result = RamanEngine.extractPeakWindow(matrix, win, extractionConfig, fitter);
      let refResult = null;
      let depolRatio = null;
      if (reference && !reference.isSingleSpectrum) {
        refResult = RamanEngine.extractPeakWindow(reference, win, extractionConfig, fitter);
        if (result.window.valid && refResult.window.valid && result.fit && refResult.fit) {
          const mainMaxRaw = result.stats.fitMax * result.stats.normFactor;
          const refMaxRaw = refResult.stats.fitMax * refResult.stats.normFactor;
          const ratio = refMaxRaw / mainMaxRaw;
          if (mainMaxRaw > 0 && refMaxRaw >= 0 && Number.isFinite(ratio)) depolRatio = ratio;
        }
      }
      const value = {result,refResult,depolRatio};
      next.set(win.id,{signature,value});
      return {win,...value};
    });

    this.entries = next;
    return values;
  }
}
