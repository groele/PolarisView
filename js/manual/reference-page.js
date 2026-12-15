// Shared utilities for the knowledge base and experiment tools.
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const embeddedReference = new URLSearchParams(location.search).get('embedded') === '1' && window.parent !== window;
document.documentElement.dataset.embedded = String(embeddedReference);

let toastTimer;
function toast(message) {
  const target = $('#toast');
  target.textContent = message;
  target.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => target.classList.remove('show'), 1800);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制');
    return true;
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.className = 'reference-clipboard-field';
    const focused = document.activeElement;
    document.body.appendChild(field);
    field.select();
    let copied = false;
    try { copied = document.execCommand('copy'); }
    catch { /* The browser can also deny fallback clipboard access. */ }
    finally { field.remove(); focused?.focus(); }
    toast(copied ? '已复制' : '复制失败，请手动选择文本');
    return copied;
  }
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('pv10.manual-theme', theme);
  const themeButton = $('#themeBtn');
  if (themeButton) themeButton.textContent = theme === 'dark' ? '亮色模式' : '暗色模式';
}

function toggleTheme() {
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
}

if (!embeddedReference) {
  const saved = localStorage.getItem('pv10.manual-theme');
  setTheme(saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
}

// Existing HTML stores CSP-safe action names and arguments instead of inline JavaScript.
function bindReferenceActions(actions) {
  for (const type of ['click', 'change', 'input']) {
    document.addEventListener(type, event => {
      const target = event.target.closest('[data-manual-on' + type + ']');
      const expression = target?.getAttribute('data-manual-on' + type);
      if (!expression) return;
      const match = expression.match(/^([a-zA-Z0-9_]+)\((.*)\)$/);
      const action = actions[expression] || (match && Object.hasOwn(actions, match[1]) && actions[match[1]]);
      if (typeof action !== 'function') return;

      const args = match?.[2]?.trim();
      if (!args || Object.hasOwn(actions, expression)) {
        action();
        return;
      }
      action(...args.split(',').map(value => {
        const token = value.trim();
        if (token === 'this') return target;
        if (token === 'event') return event;
        if ((token[0] === "'" && token.endsWith("'")) || (token[0] === '"' && token.endsWith('"'))) {
          return token.slice(1, -1);
        }
        const number = Number(token);
        return Number.isNaN(number) ? token : number;
      }));
    });
  }
}
