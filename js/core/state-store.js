// Only this generation's preferences are read. No scientific arrays are persisted here.
class WorkspacePreferences {
  static latestWrites = new Map();
  static async read(scope) {
    const key = 'pv10.preferences.' + scope;
    const pending = this.latestWrites.get(scope);
    if (pending) return pending;
    try {
      const storage = globalThis.chrome?.storage?.local;
      const value = storage ? (await storage.get(key))[key] : JSON.parse(localStorage.getItem(key));
      return this.latestWrites.get(scope) ?? (this.isRecord(value) ? this.normalize(scope, value) : null);
    } catch { return this.latestWrites.get(scope) ?? null; }
  }

  static isRecord(value) {
    return value && typeof value === 'object' && !Array.isArray(value);
  }

  static normalize(scope, value) {
    if (scope === 'shell') return { theme: value.theme === 'dark' ? 'dark' : 'light' };
    return value;
  }

  static async write(scope, prefs) {
    this.latestWrites.set(scope, prefs);
    const key = 'pv10.preferences.' + scope;
    const storage = globalThis.chrome?.storage?.local;
    if (storage) {
      try {
        await storage.set({ [key]: prefs });
        return;
      } catch (err) {
        console.warn('写入扩展偏好失败：', err);
      }
    }
    if (this.latestWrites.get(scope) !== prefs) return;
    try {
      localStorage.setItem(key, JSON.stringify(prefs));
    } catch (_) {
      // The current tab can continue with in-memory preferences.
    }
  }
}

class StateStore {
  constructor() {
    this.state = { theme: 'light', currentDatasetName: '未导入数据', latestMetrics: null };
    this.themeChanged = false;
    this.ready = WorkspacePreferences.read('shell').then(prefs => {
      if (prefs && !this.themeChanged) this.state.theme = prefs.theme;
    });
  }

  setState(partialState) {
    this.state = { ...this.state, ...partialState };
    if ('theme' in partialState) {
      this.themeChanged = true;
      WorkspacePreferences.write('shell', { theme: this.state.theme });
    }
  }

  getState() {
    return this.state;
  }

  saveLatestMetrics(summary, fitResult) {
    const metrics = {
      timestamp: Date.now(),
      extinctionRatio: summary ? summary.extinctionRatio : '-',
      extinctionDB: summary ? (summary.extinctionRatioDB ?? summary.extinctionDB ?? '-') : '-',
      modulation: summary ? summary.modulationPercent : '-',
      rSquared: fitResult ? fitResult.params.rSquaredPercent : '-',
      theta0: fitResult ? fitResult.params.theta0 : '-',
      rmse: fitResult ? fitResult.params.rmse : '-'
    };
    this.setState({ latestMetrics: metrics });
    globalThis.chrome?.storage?.local?.set({ 'pv10.metrics': metrics })?.catch?.(() => {});
  }
}

if (typeof window !== 'undefined') {
  window.WorkspacePreferences = WorkspacePreferences;
  window.StateStore = StateStore;
}
