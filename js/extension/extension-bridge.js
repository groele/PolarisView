/**
 * extension-bridge.js - 浏览器扩展环境适配桥接器
 * Register this tab with the extension service worker.
 */

class ExtensionBridge {
  static isExtensionEnv() {
    return Boolean(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id);
  }

  static registerDashboard() {
    if (!this.isExtensionEnv()) return;
    chrome.runtime.sendMessage({ action: 'dashboard_ready' }).catch(() => {});
  }
}

if (typeof window !== 'undefined') {
  window.ExtensionBridge = ExtensionBridge;
}
