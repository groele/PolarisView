/**
 * Persist preferences only. Retain legacy keys as recovery copies.
 * Scientific datasets and module transfers belong to the active tab.
 */
class WorkspacePreferences {
  static legacyKeys = { shell: 'plo_state', raman: 'polarisview_raman_prefs' };
  static latestWrites = new Map();

  static async read(scope) {
    const key = 'polarisview_v1_' + scope;
    const legacyKey = this.legacyKeys[scope];
    const beforeRead = this.latestWrites.get(scope);
    const storage = globalThis.chrome?.storage?.local;
    if (storage) {
      try {
        const current = await storage.get([key, legacyKey]) || {};
        if (beforeRead !== this.latestWrites.get(scope)) return this.latestWrites.get(scope);
        if (this.isRecord(current[key])) return this.normalize(scope, current[key]);
        const legacy = current[legacyKey];
        if (this.isRecord(legacy)) {
          const prefs = this.normalize(scope, legacy);
          await this.write(scope, prefs);
          return prefs;
        }
      } catch (err) {
        console.warn('读取扩展偏好失败：', err);
      }
    }
    if (beforeRead !== this.latestWrites.get(scope)) return this.latestWrites.get(scope);
    for (const candidate of [key, legacyKey]) {
      try {
        const saved = JSON.parse(localStorage.getItem(candidate));
        if (!this.isRecord(saved)) continue;
        const prefs = this.normalize(scope, saved);
        if (candidate !== key || storage) await this.write(scope, prefs);
        return prefs;
      } catch (_) {
        // A missing or malformed stored value leaves defaults available.
      }
    }
    return null;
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
    const key = 'polarisview_v1_' + scope;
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
    globalThis.chrome?.storage?.local?.set({ latestMetrics: metrics })?.catch?.(() => {});
  }
}

if (typeof window !== 'undefined') {
  window.WorkspacePreferences = WorkspacePreferences;
  window.StateStore = StateStore;
}
