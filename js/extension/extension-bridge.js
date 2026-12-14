/**
 * extension-bridge.js - 浏览器扩展环境适配桥接器
 * 仅向 MV3 Service Worker 注册已激活工作台标签页；早期 Popup 暂存通道已退役，保留空方法以兼容旧调用点。
 */

class ExtensionBridge {
  static isExtensionEnv() {
    return Boolean(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id);
  }

  static registerDashboard() {
    if (!this.isExtensionEnv()) return;
    chrome.runtime.sendMessage({ action: 'dashboard_ready' }).catch(() => {});
  }

  static checkPendingClipboard() {}

  static notifyStateUpdate() {}
}

if (typeof window !== 'undefined') {
  window.ExtensionBridge = ExtensionBridge;
}
