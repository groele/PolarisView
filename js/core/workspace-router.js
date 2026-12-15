/**
 * Workbench navigation and one-time transfers between modules.
 * Data stays with its owning module until the target accepts a transfer.
 */
class WorkspaceRouter {
  constructor() {
    this.mode = null;
    const url = new URL(location.href);
    this.freshStart = url.searchParams.get('fresh') === '1';
    if (this.freshStart) {
      url.searchParams.delete('fresh');
      history.replaceState(history.state, '', url);
    }
    this.modules = new Map();
    this.pendingTransfer = null;
    this.opticsMode = 'hwpsim';
    this.opticsHashes = new Map();
  }

  registerModule(mode, hooks) {
    this.modules.set(mode, hooks);
  }

  start() {
    this.links = [...document.querySelectorAll('[data-workspace]')];
    this.opticsLinks = [...document.querySelectorAll('[data-optics-view]')];
    const reset = document.getElementById('clearAllDialog');
    document.getElementById('btnClearAllData').onclick = () => reset.showModal();
    reset.addEventListener('submit', event => {
      if (event.submitter?.value !== 'clear') return;
      event.preventDefault();
      // Flush the debounced spectrum zoom before the session is reloaded.
      window.ramanStudio?.recipeChanged?.();
      // Recreate every module together, including hidden frames and pending computations.
      const url = new URL(location.href);
      url.search = '?fresh=1';
      url.searchParams.set('mode', this.mode);
      if (this.isOpticsView(this.mode)) url.searchParams.set('optics', this.opticsMode);
      location.replace(url.href);
    });
    this.dialog = document.getElementById('workspaceTransferDialog');
    this.dialog.addEventListener('submit', event => {
      event.preventDefault();
      const requested = event.submitter?.value;
      const pending = this.pendingTransfer;
      this.pendingTransfer = null;
      this.dialog.close();
      if (requested === 'new' && pending?.target === 'raman') {
        this.applyTransfer({...pending, commit:()=>window.ramanSamples.fork(pending.commit)});
      } else if (requested === 'apply' && pending) this.applyTransfer(pending);
    });
    this.dialog.addEventListener('cancel', () => { this.pendingTransfer = null; });
    for (const link of this.links) {
      link.addEventListener('click', () => {
        const mode = link.dataset.workspace;
        if (mode === 'optics') this.openOptics(this.opticsMode);
        else this.setMode(mode);
      });
    }
    for (const link of this.opticsLinks) {
      link.addEventListener('click', () => this.openOptics(link.dataset.opticsView));
    }
    document.getElementById('workspaceGuide').addEventListener('click', () => {
      if (this.mode === 'knowledge' && this.guideReturn) {
        const {mode,hash} = this.guideReturn;
        this.guideReturn = null;
        this.setMode(mode,{hash});
        return;
      }
      this.guideReturn = {mode:this.mode, hash:location.hash, title:this.activeNavLink()?.textContent.trim()};
      this.setMode('knowledge', { hash: this.activeNavLink()?.dataset.guide || '' });
    });
    for (const mode of ['tools', 'spectralab', 'knowledge', 'matrix']) this.registerDocument(mode);
    const exportsMenu = document.getElementById('workspaceExports');
    const exportsSummary = exportsMenu.querySelector('summary');
    let hoverCloseTimer = null;
    let openedByHover = false;
    const cancelHoverClose = () => {
      if (hoverCloseTimer) { clearTimeout(hoverCloseTimer); hoverCloseTimer = null; }
    };
    exportsMenu.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch') return;
      cancelHoverClose();
      if (!exportsMenu.open) {
        exportsMenu.open = true;
        openedByHover = true;
      }
    });
    exportsMenu.addEventListener('pointerleave', event => {
      if (event.pointerType === 'touch') return;
      cancelHoverClose();
      hoverCloseTimer = setTimeout(() => {
        exportsMenu.open = false;
        openedByHover = false;
      }, 160);
    });
    exportsSummary?.addEventListener('click', event => {
      if (openedByHover && exportsMenu.open) {
        event.preventDefault();
        openedByHover = false;
      }
    });
    exportsMenu.addEventListener('keydown', event => {
      if (event.key === 'Escape' && exportsMenu.open) {
        exportsMenu.open = false;
        openedByHover = false;
        exportsSummary?.focus();
      }
    });
    exportsMenu.addEventListener('click', event => {
      if (event.target.closest('button')) {
        cancelHoverClose();
        exportsMenu.open = false;
        openedByHover = false;
      }
    });
    const applyLocation = () => {
      const params = new URLSearchParams(window.location.search);
      const mode = params.get('mode');
      let last;
      try { last = localStorage.getItem('pv10.workspace'); } catch {}
      this.setMode(this.supportsMode(mode) ? mode : this.supportsMode(last) ? last : 'raman', {
        fromLocation: true, hash: window.location.hash, optics: params.get('optics')
      });
    };
    this.navigateByKey = event => {
      if (event.defaultPrevented || event.repeat || event.isComposing || !event.altKey ||
          event.ctrlKey || event.metaKey || event.shiftKey || !/^[1-7]$/.test(event.key)) return;
      const target = event.target;
      if (target?.closest?.('input,textarea,select,[role="textbox"]') || target?.isContentEditable ||
          document.querySelector('dialog[open]') || target?.ownerDocument?.querySelector('dialog[open]')) return;
      const link = this.links[Number(event.key)-1];
      if (!link) return;
      event.preventDefault();
      link.click();
      link.focus({preventScroll:true});
    };
    this.links.forEach((link,i) => {
      link.setAttribute('aria-keyshortcuts', 'Alt+' + (i+1));
      link.title = (link.title || link.textContent.trim()) + ' · Alt+' + (i+1);
    });
    window.addEventListener('keydown', this.navigateByKey);
    window.addEventListener('popstate', applyLocation);
    applyLocation();
  }

  isOpticsView(mode) {
    return this.opticsLinks.some(link => link.dataset.opticsView === mode);
  }

  supportsMode(mode) {
    return this.links.some(link => link.dataset.workspace === mode) || this.isOpticsView(mode);
  }

  openOptics(mode) {
    this.setMode(mode, { hash: this.opticsHashes.get(mode) || '' });
  }

  activeNavLink() {
    return this.opticsLinks.find(link => link.dataset.opticsView === this.mode) ||
      this.links.find(link => link.dataset.workspace === this.mode);
  }

  setMode(mode, { hash = '', fromLocation = false, optics = null } = {}) {
    if (!this.links || !this.supportsMode(mode)) return;
    if (hash && !hash.startsWith('#')) hash = '#' + hash;
    if (mode === 'optics') mode = this.isOpticsView(optics) ? optics : this.opticsMode;
    if (!['tools', 'spectralab', 'knowledge', 'opticslab', 'single'].includes(mode)) hash = '';
    if (mode === 'single' && hash !== '#fit') hash = '';
    const opticsView = this.isOpticsView(mode);
    if (opticsView) {
      this.opticsMode = mode;
      this.opticsHashes.set(mode, hash);
    }
    const changed = this.mode !== mode;
    if (changed) {
      this.modules.get(this.mode)?.onDeactivate?.();
      this.mode = mode;
      if (mode !== 'knowledge') this.guideReturn = null;
      // An explicit deep link opened in another tab must not change the start page.
      if (!fromLocation) try { localStorage.setItem('pv10.workspace', mode); } catch {}
      this.render();
      window.dispatchEvent(new CustomEvent('pv:workspace', {detail:mode}));
    }
    if (changed || hash || fromLocation) {
      try {
        this.modules.get(mode)?.onActivate?.(hash);
        if (mode === 'single' && hash === '#fit') {
          document.querySelector('#singleSidebarTabNav [aria-controls="tabFitVisual"]').click();
        }
        this.notifyThemeChange(document.body.dataset.theme || 'light');
      } catch (err) {
        this.announce('无法打开工作区：' + err.message, true);
      }
    }
    if (!fromLocation) {
      const url = new URL(window.location.href);
      url.searchParams.set('mode', opticsView ? 'optics' : mode);
      if (opticsView) url.searchParams.set('optics', mode);
      else url.searchParams.delete('optics');
      url.hash = hash;
      if (url.href !== window.location.href) window.history.pushState(null, '', url);
    }
  }

  render() {
    const opticsView = this.isOpticsView(this.mode);
    const opticsNav = document.getElementById('opticsSubviewNav');
    opticsNav.hidden = !opticsView;
    opticsNav.inert = !opticsView;
    for (const link of [...this.links, ...this.opticsLinks]) {
      const route = link.dataset.workspace || link.dataset.opticsView;
      const active = route === this.mode || (route === 'optics' && opticsView);
      link.classList.toggle('active', active);
      link.setAttribute('aria-pressed', String(active));
    }
    const selectedLink = this.links.find(link => link.getAttribute('aria-pressed') === 'true');
    if (selectedLink && selectedLink.parentElement.scrollWidth > selectedLink.parentElement.clientWidth) {
      const viewport = selectedLink.parentElement;
      viewport.scrollLeft += selectedLink.getBoundingClientRect().left - viewport.getBoundingClientRect().left -
        (viewport.clientWidth - selectedLink.offsetWidth) / 2;
    }
    for (const panel of document.querySelectorAll('[data-workspace-panel]')) {
      panel.style.display = panel.dataset.workspacePanel === this.mode ? (panel.dataset.display || '') : 'none';
    }
    const analysisMode = this.mode === 'single' || this.mode === 'raman';
    const body = document.getElementById('appBody');
    body.dataset.workspaceMode = this.mode;
    body.classList.toggle('full-stage-mode', !analysisMode);
    document.getElementById('appSidebar').style.display = analysisMode ? '' : 'none';
    document.getElementById('sharedKpiRibbon').style.display = analysisMode ? '' : 'none';

    const singleNav = document.getElementById('singleSidebarTabNav');
    const activeTab = singleNav.querySelector('[aria-selected="true"]')?.getAttribute('aria-controls');
    for (const panel of singleNav.querySelectorAll('[aria-controls]')) {
      const id = panel.getAttribute('aria-controls');
      document.getElementById(id).style.display = this.mode === 'single' && id === activeTab ? 'block' : 'none';
    }

    const hasExports = analysisMode || this.mode === 'matrix';
    const menu = document.getElementById('workspaceExports');
    menu.open = false;
    menu.hidden = !hasExports;
    menu.inert = !hasExports;
    const guide = document.getElementById('workspaceGuide');
    const canReturn = this.mode === 'knowledge' && this.guideReturn;
    guide.textContent = canReturn ? '← 返回' + this.guideReturn.title : '相关知识';
    guide.hidden = !canReturn && !this.activeNavLink()?.dataset.guide;
    guide.inert = guide.hidden;
    const labels = this.mode === 'raman'
      ? ['调制度 DoLP', '消光比 (ER)', '极大值角 θmax', '拟合优度 R²', '当前选中峰位', '极小值角 θmin', '周期一致性 r']
      : ['调制度代理', '消光比 (ER)', '峰值角 θmax', '拟合优度 R²', '底噪 I_bg (占比)', '调制度 Depth', '均方根 RMSE'];
    ['Dolp', 'Er', 'Theta', 'R2', 'Bg', 'Mod', 'Rmse'].forEach((key, i) => {
      document.getElementById('kpiLabel' + key).textContent = labels[i];
    });
    if (this.mode === 'single') {
      document.getElementById('btnExportSvg').hidden = window.app.activeView === 'overlay';
    }
  }

  notifyThemeChange(theme) {
    this.modules.get(this.mode)?.onThemeChange?.(theme);
  }

  registerDocument(mode) {
    const frame = document.querySelector('[data-workspace-panel="' + mode + '"] iframe');
    let pendingPayload = null;
    const syncTheme = theme => {
      const doc = frame.contentDocument;
      if (doc?.documentElement && doc.URL !== 'about:blank') doc.documentElement.dataset.theme = theme;
    };
    const deliverPending = () => {
      if (!pendingPayload) return;
      const receiver = this.matrix?.()?.acceptExternalMatrix;
      if (typeof receiver === 'function') {
        const pending = pendingPayload;
        pendingPayload = null;
        clearTimeout(pending.timeout);
        try { receiver(pending.payload); pending.resolve(); }
        catch (error) { pending.reject(error); }
      }
    };
    frame.addEventListener('load', () => {
      const doc = frame.contentDocument;
      if (!doc || doc.URL === 'about:blank') return;
      syncTheme(document.body.dataset.theme || 'light');
      doc.addEventListener('keydown', this.navigateByKey);
      // Keyboard events inside the reference/tool frames do not bubble to the project toolbar.
      if (mode !== 'matrix') doc.addEventListener('keydown', event => {
        if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey) ||
            event.key.toLowerCase() !== 's' || doc.querySelector('dialog[open]')) return;
        event.preventDefault();
        if (!event.repeat) document.getElementById(event.shiftKey ? 'btnSaveProjectAs' : 'btnSaveProjectArchive').click();
      });
      deliverPending();
      if (mode === 'matrix') this.matrix?.()?.onParentActivate?.();
      doc.addEventListener('click', event => {
        const link = event.target.closest('a[data-workspace-link]');
        if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        const url = new URL(link.href);
        const targetMode = url.searchParams.get('mode');
        if (url.href.split(/[?#]/)[0] !== new URL('index.html', location.href).href ||
            !this.supportsMode(targetMode)) return;
        event.preventDefault();
        this.setMode(targetMode, { hash: url.hash, optics: url.searchParams.get('optics') });
        this.activeNavLink()?.focus();
      });
    });
    const hooks = {
      onActivate: hash => {
        if (!frame.hasAttribute('src')) {
          frame.src = frame.dataset.src + hash;
        } else {
          deliverPending();
          if(mode==='matrix') this.matrix?.()?.onParentActivate?.();
          if (hash) {
            const child = frame.contentWindow;
            if (child.location.href === 'about:blank') frame.src = frame.dataset.src + hash;
            else if (child.location.hash !== hash) child.location.replace(hash);
            else {
              child.document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
            }
          }
        }
      },
      onThemeChange: syncTheme
    };
    if (mode === 'matrix') {
      const exportMap = [
        ['matrixBtnExportPng', 'dwPng'],
        ['matrixBtnExportXlsx', 'dwExcel'],
        ['matrixBtnExportCsv', 'dwCsv'],
        ['matrixBtnExportAllGroups', 'dwExportAllGroups']
      ];
      for (const [hostId, childId] of exportMap) {
        document.getElementById(hostId)?.addEventListener('click', () => {
          const btn = frame.contentDocument?.getElementById(childId);
          if (btn && !btn.disabled) btn.click();
        });
      }
      this.syncMatrixExports = status => {
        const s = status || {};
        for (const [hostId, childId] of exportMap) {
          const hostBtn = document.getElementById(hostId);
          if (!hostBtn) continue;
          const entry = s[childId];
          hostBtn.disabled = entry ? Boolean(entry.disabled) : true;
          if (hostId === 'matrixBtnExportAllGroups') {
            hostBtn.hidden = entry ? Boolean(entry.hidden) : true;
          }
        }
      };
      hooks.prepareTransfer = payload => {
        if (payload?.type !== 'spectralMatrix' || !Array.isArray(payload.rows) || payload.rows.length < 3) {
          throw new Error('交接需要包含题头与至少 1 行有效光谱数据的矩阵。');
        }
        const receiver = this.matrix?.();
        if (receiver?.busy) throw new Error('数据处理正在载入或计算，请稍后再发送。');
        const revision = receiver?.revision;
        const loadedState = receiver?.state;
        const previous = loadedState?.rawRows;
        const hasData = Boolean(previous?.length);
        const nRows = Math.max(0, payload.rows.length - (payload.headerRows || 2));
        const nCols = Math.max(0, (payload.rows[0]?.length || 1) - 1);
        return {
          confirm: hasData,
          title: '将光谱矩阵发送至数据处理',
          summary: [
            `来源：${payload.fileName || 'Raman / PL 矩阵'}`,
            `维度：${nRows} 点 × ${nCols} 列`,
            payload.summary || '',
            '确认后将在数据处理工作台替换当前矩阵并立即渲染伪彩对比图。'
          ].filter(Boolean).join('\n'),
          commit: () => {
            if (payload.isCurrent?.() === false || receiver?.busy || revision !== receiver?.revision ||
                (receiver && receiver !== this.matrix?.()) ||
                (previous && loadedState.rawRows !== previous)) throw new Error('来源或目标数据已变化，请重新发送。');
            if (pendingPayload) throw new Error('上一次交接尚未完成，请稍候。');
          },
          after: () => new Promise((resolve,reject) => {
            const timeout = setTimeout(() => {
              pendingPayload = null;
              reject(new Error('等待数据处理工作台超时，请重新发送。'));
            }, 15000);
            pendingPayload = { payload, resolve, reject, timeout };
            deliverPending();
          }),
          message: `已将 ${nRows} × ${nCols} 光谱矩阵送至数据处理`
        };
      };
    }
    this.registerModule(mode, hooks);
  }

  announce(message, error = false) {
    const notice = document.getElementById('workspaceNotice');
    notice.textContent = message;
    notice.dataset.error = String(error);
    clearTimeout(this.noticeTimer);
    if (message) this.noticeTimer = setTimeout(() => { notice.textContent = ''; }, 5200);
  }

  transfer(target, payload, onApplied) {
    if (this.pendingTransfer) return;
    try {
      const prepare = this.modules.get(target)?.prepareTransfer;
      if (!prepare) throw new Error('目标工作区无法接收该内容。');
      const prepared = prepare(payload);
      const pending = { target, ...prepared, onApplied };
      if (!pending.confirm) {
        this.applyTransfer(pending);
        return;
      }
      document.getElementById('workspaceTransferTitle').textContent = pending.title;
      document.getElementById('workspaceTransferSummary').textContent = pending.summary;
      document.getElementById('pvNewTransfer').hidden = target !== 'raman';
      this.pendingTransfer = pending;
      this.dialog.returnValue = '';
      this.dialog.showModal();
    } catch (err) {
      this.pendingTransfer = null;
      this.announce(err.message, true);
    }
  }

  async applyTransfer({ target, commit, after, message, onApplied }) {
    try {
      commit();
      this.setMode(target);
      if (after) await after();
      this.announce(message);
      onApplied?.();
    } catch (err) {
      this.announce(err.message, true);
    }
  }
}

window.POLARISVIEW_VERSION = '10.0.0';
window.workspaceRouter = new WorkspaceRouter();
