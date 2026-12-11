/**
 * background.js - Chrome/Edge Extension Service Worker (Manifest V3)
 * 点击图标全栏即开：点击工具栏图标一键全屏唤起/激活 1/2 波片偏振分析工作台
 */

let dashboardTabId = null;

async function focusTab(tab) {
  await chrome.tabs.update(tab.id, { active: true });
  if (Number.isInteger(tab.windowId)) {
    await chrome.windows.update(tab.windowId, { focused: true });
  }
  dashboardTabId = tab.id;
  return tab;
}

async function focusOrCreateDashboardTab() {
  const dashboardUrl = chrome.runtime.getURL('index.html');

  if (Number.isInteger(dashboardTabId)) {
    try {
      const existing = await chrome.tabs.get(dashboardTabId);
      if (existing && String(existing.url || '').startsWith(dashboardUrl)) {
        return await focusTab(existing);
      }
    } catch (_) {
      dashboardTabId = null;
    }
  }

  // MV3 Service Worker 休眠唤醒后内存变量重置，按扩展页面 URL 检索已存在的工作台标签页
  try {
    const matchingTabs = await chrome.tabs.query({ url: `${dashboardUrl}*` });
    if (matchingTabs.length > 0) {
      return await focusTab(matchingTabs[0]);
    }
  } catch (_) {}

  const created = await chrome.tabs.create({ url: dashboardUrl, active: true });
  dashboardTabId = created.id ?? null;
  return created;
}

// 1. 监听工具栏图标点击事件 (点击图标全栏直接打开或激活既有标签页)
chrome.action.onClicked.addListener(async () => {
  try {
    await focusOrCreateDashboardTab();
  } catch (err) {
    console.error('打开全栏工作台失败:', err);
    const created = await chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
    dashboardTabId = created.id ?? null;
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === dashboardTabId) dashboardTabId = null;
});

// 2. 插件安装/更新通知
chrome.runtime.onInstalled.addListener((details) => {
  console.log(`PolarisView 光学偏振与量子光谱工作台已就绪 [Reason: ${details.reason}]`);
});

// 3. 监听插件内部消息通信
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'dashboard_ready' && Number.isInteger(sender.tab?.id)) {
    dashboardTabId = sender.tab.id;
    sendResponse({ status: 'registered' });
    return false;
  }
  if (message.action === 'open_full_dashboard') {
    focusOrCreateDashboardTab().then(() => {
      sendResponse({ status: 'ok' });
    }).catch(() => {
      sendResponse({ status: 'error' });
    });
    return true;
  }
  return false;
});
