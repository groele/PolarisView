function inspect(drawer, data, raman, quality) {
  if (!data) {
    drawer.textContent = "暂无记录";
    return;
  }
  const rows = [];
  const row = (label, value) => rows.push({ label, value: String(value ?? "—") });
  if (raman) {
    const trace = data;
    row("来源", trace.main.fileName);
    if (quality) {
      row("原始矩阵", trace.main.rowCount + " 点 × " + trace.main.spectrumCount + " 条光谱");
      if (trace.main.importDiagnostics?.axisReordered) row("横轴", "已按横轴升序重排数据");
      for (const w of trace.windows.filter((w2) => w2.enabled)) {
        const peak = trace.windowResults.find((p) => p.id === w.id);
        if (peak) row(w.name, [peak.pointCount + " 个采样点", peak.reason, peak.fitFailureReason, peak.negativeOvershootCount ? "负过冲 " + peak.negativeOvershootCount + " 点" : ""].filter(Boolean).join(" · "));
      }
    } else {
      row("对照谱", trace.reference?.fileName || "无");
      row("横轴偏移", trace.spectralOffset + " " + trace.horizontalUnit);
      const settings = trace.preprocessing;
      row("去尖峰", settings.despike ? "开启" : "关闭");
      row("扣背景", settings.baseline?.applied ? settings.baseline.method || "开启" : "关闭");
      row("光谱屏蔽", settings.spectralMask.enabled ? "开启" : "关闭");
      for (const w of trace.windows) row(w.name, (w.enabled ? "" : "已停用 · ") + w.center + " ± " + w.halfWidth + " " + trace.horizontalUnit + " · " + w.method);
    }
  } else if (quality) {
    row("源点重复计入", data.reusedSourcePoints);
    row("截断负值", data.clampedPoints);
    for (const issue of data.issues) row(issue.severity === "error" ? "错误" : "提示", issue.text);
  } else {
    row("来源", data.source?.fileName);
    row("基线算法", data.baseline?.algorithm);
    row("参与统计", data.analysisGroups?.join("、"));
    row("拟合模型", data.fitModel);
  }
  const table = document.createElement("table");
  for (const { label, value } of rows) {
    const tr = table.insertRow();
    tr.insertCell().textContent = label;
    tr.insertCell().textContent = value;
  }
  table.className = "pv-inspect";
  const detail = document.createElement("details"), caption = document.createElement("summary");
  caption.textContent = "完整记录 · JSON";
  detail.append(caption);
  detail.ontoggle = () => {
    if (detail.open && detail.childNodes.length === 1) detail.append(JSON.stringify(data, null, 2));
  };
  drawer.append(table, detail);
}
function chartMenu(activate) {
  const menu = document.createElement("div");
  menu.id = "pvMenu";
  menu.popover = "auto";
  document.body.append(menu);
  const actions = [
    ["复制当前坐标", async () => {
      const value = document.getElementById("pvCursor").textContent;
      if (value) await navigator.clipboard.writeText(value);
    }],
    ["恢复光谱范围", () => document.getElementById("pvReset").click()],
    ["查看原始数据", () => activate(1)],
    ["检查数据质量", () => activate(2)],
    ["查看处理记录", () => activate(3)],
    ["切换专注模式", () => document.getElementById("pvFocus").click()]
  ];
  for (const [title, run] of actions) {
    const button = document.createElement("button");
    button.textContent = title;
    button.onclick = () => {
      menu.hidePopover();
      run();
    };
    menu.append(button);
  }
  document.getElementById("ramanSpectrumChart").addEventListener("contextmenu", (event) => {
    event.preventDefault();
    menu.showPopover();
    menu.style.left = Math.max(0, Math.min(event.clientX, innerWidth - menu.offsetWidth)) + "px";
    menu.style.top = Math.max(0, Math.min(event.clientY, innerHeight - menu.offsetHeight)) + "px";
  });
}
function connectWorkspaces(router, studio, recipes) {
  const matrix = document.querySelector("#matrixFilterStage iframe");
  let connected = null;
  let adapter;
  router.matrix = () => connected === matrix.contentDocument ? adapter : void 0;
  const spectral = Object.freeze({
    get linkedCropRange() {
      return studio.linkedCropRange;
    },
    get cropLinkKey() {
      return studio.cropLinkKey;
    },
    get spectrumZoomRange() {
      return studio.spectrumZoomRange;
    },
    applyCropRangeToZoom: (min, max) => studio.applyCropRangeToZoom(min, max),
    buildFilterTransferPayload: () => studio.buildFilterTransferPayload()
  });
  matrix.addEventListener("pv:connect", (event) => {
    const { attach, source } = event.detail;
    if (source !== matrix.contentDocument) return;
    attach(Object.freeze({
      recipes,
      spectral,
      navigateByKey: router.navigateByKey,
      register(app) {
        if (source !== matrix.contentDocument) return;
        connected = source;
        adapter = app;
        source.defaultView.addEventListener("pagehide", () => {
          if (source === connected) {
            connected = null;
            adapter = void 0;
          }
        }, { once: true });
      },
      runFileAction(id) {
        if (["btnOpenProjectFile", "btnSaveProjectAs", "btnSaveProjectArchive"].includes(id)) document.getElementById(id)?.click();
      },
      transfer: router.transfer.bind(router),
      syncMatrixExports: (status) => router.syncMatrixExports(status)
    }));
  });
}
function sampleTabs(studio, notify) {
  const project = { samples: [{ name: "未载入" }], active: 0 };
  let switching = false;
  const current = () => project.samples[project.active];
  function select(index) {
    if (index === project.active) return;
    if (studio.io.loading) return notify("请先完成或取消导入");
    const before = current();
    const next = project.samples[index] ?? { name: "未载入" };
    const restore = (item) => {
      if (item.snapshot) {
        studio.io.restoreSnapshotPayload(item.snapshot);
        if (item.zoom?.isCropped) studio.applyCropRangeToZoom(item.zoom.start, item.zoom.end);
      } else studio.clearProjectData();
    };
    try {
      if (studio.rawMatrix) studio.validateProjectDraft?.();
      before.snapshot = studio.io.buildSnapshotPayload() ?? void 0;
      before.zoom = structuredClone(studio.currentZoomBounds);
      switching = true;
      try {
        restore(next);
      } catch (error) {
        restore(before);
        delete before.snapshot;
        throw error;
      } finally {
        switching = false;
      }
      if (!project.samples[index]) project.samples.push(next);
      project.active = index;
      delete next.snapshot;
    } catch (error) {
      notify(String(error));
    }
    paint();
  }
  function fork(commit) {
    if (studio.io.loading) throw new Error("正在导入数据");
    studio.validateProjectDraft?.();
    const before = current();
    const backup = studio.io.buildSnapshotPayload();
    switching = true;
    try {
      commit();
      before.snapshot = backup;
      project.active = project.samples.push({ name: studio.rawMatrix.fileName }) - 1;
    } finally {
      switching = false;
      paint();
    }
  }
  function paint() {
    if (switching) return;
    current().name = studio.rawMatrix?.fileName || "未载入";
    const host = document.getElementById("pvSamples");
    document.getElementById("pvClose").hidden = project.samples.length < 2 || document.body.dataset.pvMode !== "raman";
    const key = JSON.stringify([project.active, ...project.samples.map((t) => t.name)]);
    if (host.dataset.key === key) return;
    host.dataset.key = key;
    host.replaceChildren(...project.samples.map((sample, i) => {
      const b = document.createElement("button");
      b.textContent = sample.name;
      b.title = sample.name;
      b.setAttribute("aria-pressed", String(i === project.active));
      b.onclick = () => select(i);
      return b;
    }));
    host.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function close() {
    if (project.samples.length < 2 || !confirm("关闭当前样品？未保存的修改将丢失。")) return;
    const old = project.active;
    select(old === 0 ? 1 : old - 1);
    if (project.active === old) return;
    project.samples.splice(old, 1);
    if (project.active > old) project.active--;
    paint();
  }
  return {
    paint,
    fork,
    close,
    add: () => {
      if (studio.rawMatrix) select(project.samples.length);
      else document.getElementById("ramanFileInput").click();
    },
    exportRest: () => ({
      position: project.samples.slice(0, project.active).filter((item) => item.snapshot).length,
      others: project.samples.flatMap((item) => item.snapshot ? [item.snapshot] : [])
    }),
    load: (saved) => {
      project.samples = saved.others.map((snapshot) => ({ snapshot, name: snapshot.rawMatrix.fileName }));
      project.active = saved.position;
      project.samples.splice(project.active, 0, { name: "未载入" });
      paint();
    }
  };
}
function installCommands(mode, history) {
  const dialog = document.querySelector("#pvPalette");
  const search = dialog.querySelector("input"), list = dialog.querySelector("div");
  function draw() {
    list.replaceChildren();
    const doc = document.querySelector('[data-workspace-panel="' + mode() + '"] iframe')?.contentDocument ?? document;
    const targets = /* @__PURE__ */ new Set([
      ...document.querySelectorAll(".workspace-link,.header-actions button,#pvStrip button,#pvFooter button"),
      ...doc.querySelectorAll("button,summary,label[for]")
    ]);
    for (const t of targets) {
      if (t.closest("dialog,[hidden]:not([role=tabpanel])") || t.matches(":disabled,#pvSearch") || t.closest("[data-workspace-panel]")?.getAttribute("data-workspace-panel") && t.closest("[data-workspace-panel]")?.getAttribute("data-workspace-panel") !== mode()) continue;
      const label = t.textContent?.trim().replace(/\s+/g, " ") || t.title;
      const query = search.value.trim().toLowerCase();
      if (!label || !(label + " " + t.title).toLowerCase().includes(query)) continue;
      if (t.closest("#appSidebar") && mode() === "raman" !== !!t.closest("#ramanSidebarPane,#ramanSidebarTabNav")) continue;
      if (!t.getClientRects().length && !t.closest("details") && !t.closest("#appSidebar")) continue;
      const b = document.createElement("button");
      b.textContent = label.slice(0, 72);
      b.onclick = () => {
        dialog.close();
        if (t.closest("#appSidebar")) {
          if (document.body.classList.contains("pv-closed")) document.getElementById("pvDock").click();
          const tab = t.closest(".tab-pane,[role=tabpanel]")?.id;
          if (tab) document.querySelector('[aria-controls="' + tab + '"]')?.click();
        }
        for (let el = t.parentElement; el; el = el.parentElement) if (el.tagName === "DETAILS") el.open = true;
        t.scrollIntoView({ block: "nearest" });
        if (t.tagName === "LABEL") doc.getElementById(t.getAttribute("for"))?.focus();
        else t.click();
      };
      if (label.toLowerCase() === query) list.prepend(b);
      else list.append(b);
    }
    if (!list.children.length) list.textContent = "未找到可用工具";
  }
  const open = () => {
    search.value = "";
    draw();
    dialog.showModal();
    search.focus();
  };
  search.oninput = draw;
  search.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      list.querySelector("button")?.click();
    }
    if (e.key === "ArrowDown") list.querySelector("button")?.focus();
  };
  document.getElementById("pvSearch").onclick = open;
  function key(e) {
    if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || document.querySelector("dialog[open]")) return;
    if (e.key.toLowerCase() === "k") {
      e.preventDefault();
      open();
    }
    if (e.key.toLowerCase() === "z" && !e.target?.closest("input,textarea,select,[contenteditable]") && ["raman", "matrix"].includes(mode())) {
      e.preventDefault();
      history(e.shiftKey);
    }
  }
  window.addEventListener("keydown", key);
  document.querySelectorAll("iframe").forEach((f) => f.addEventListener("load", () => f.contentDocument?.addEventListener("keydown", key)));
}
const $ = (id) => document.getElementById(id);
const api = window;
function start() {
  const router = api.workspaceRouter, s = api.ramanStudio, mode = () => router.mode;
  const notify = (message) => router.announce(message, true);
  connectWorkspaces(router, s, api.ProcessingRecipes);
  const samples = sampleTabs(s, notify);
  api.ramanSamples = samples;
  const root = document.body, drawer = $("pvDrawer"), tabs = [...$("pvTabs").querySelectorAll("button")];
  let active = -1, width = 320;
  function layout(n, closed) {
    width = Math.max(300, Math.min(520, innerWidth * 0.45, n));
    root.style.setProperty("--pv-side", width + "px");
    root.classList.toggle("pv-closed", closed);
    $("pvDock").setAttribute("aria-expanded", String(!closed));
    $("pvSplitter").setAttribute("aria-valuenow", String(width));
  }
  function save() {
    try {
      localStorage.setItem("pv10.layout", JSON.stringify({ width, closed: root.classList.contains("pv-closed") }));
    } catch {
    }
  }
  try {
    const prefs = JSON.parse(localStorage.getItem("pv10.layout") || "{}");
    layout(Number(prefs.width) || 320, prefs.closed ?? innerWidth < 801);
  } catch {
    layout(320, false);
  }
  const split = $("pvSplitter");
  split.onpointerdown = (e) => split.setPointerCapture(e.pointerId);
  split.onpointermove = (e) => {
    if (split.hasPointerCapture(e.pointerId)) layout(e.clientX, false);
  };
  split.onlostpointercapture = save;
  split.onkeydown = (e) => {
    if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
      layout(width + (e.key === "ArrowRight" ? 16 : -16), false);
      save();
    }
  };
  $("pvDock").onclick = () => {
    layout(width, !root.classList.contains("pv-closed"));
    save();
  };
  $("pvFocus").onclick = () => {
    $("pvFocus").textContent = root.classList.toggle("pv-focus") ? "退出专注" : "专注模式";
    resize();
  };
  $("pvLayout").onclick = () => {
    layout(320, false);
    root.classList.remove("pv-focus");
    $("pvFocus").textContent = "专注模式";
    show(-1);
    save();
    resize();
  };
  $("pvReset").onclick = () => $("ramanBtnResetZoom").click();
  $("ramanSpectrumChart").addEventListener("dblclick", () => $("ramanBtnResetZoom").click());
  $("pvAdd").onclick = samples.add;
  $("pvClose").onclick = samples.close;
  const icons = { raman: "modulation", matrix: "table", single: "polar", optics: "wave", tools: "sliders", spectralab: "angle", knowledge: "report" };
  for (const item of document.querySelectorAll(".workspace-link")) {
    const id = item.dataset.workspace;
    item.insertAdjacentHTML("afterbegin", '<svg class="ui-icon" aria-hidden="true"><use href="#i-' + icons[id] + '"/></svg>');
  }
  function history(redo) {
    const id = redo ? "Redo" : "Undo";
    if (mode() === "matrix") return router.matrix()?.history(redo ? "redo" : "undo");
    const target = $("ramanRecipe" + id);
    if (!target || target.matches(":disabled")) return notify("没有可" + (redo ? "重做" : "撤销") + "的处理步骤");
    target.click();
  }
  $("pvUndo").onclick = () => history(false);
  $("pvRedo").onclick = () => history(true);
  installCommands(mode, history);
  function show(i) {
    active = i;
    drawer.hidden = i < 0;
    drawer.replaceChildren();
    tabs.forEach((b, k) => b.setAttribute("aria-pressed", String(i === k)));
    if (i < 0) return;
    const r = mode() === "raman", a = api.app.parsedState;
    if (i === 0) {
      const table = r ? $("ramanSummaryBody").closest("table") : null;
      if (table && $("ramanSummaryBody").children.length) {
        const copy = table.cloneNode(true);
        copy.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
        copy.querySelectorAll("button,input").forEach((el) => el.remove());
        drawer.append(copy);
      } else drawer.textContent = [...document.querySelectorAll(".kpi-info")].map((el) => el.innerText.replace(/\n/g, "  ")).join("     ");
    } else if (i === 1) {
      let page = function() {
        table.replaceChildren();
        prev.disabled = !start2;
        next.disabled = start2 + 50 >= n;
        label.textContent = " " + (start2 + 1) + "–" + Math.min(start2 + 50, n) + " / " + n + " ";
        const row = (values) => {
          const tr = table.insertRow();
          for (const v of values) tr.insertCell().textContent = String(v ?? "—");
        };
        row(r ? [m.xAxisHeader || "X", ...m.spectra.map((_, j) => m.columnLabels?.[j] || "Y" + (j + 1))] : ["X", "Y"]);
        for (let j = start2; j < Math.min(start2 + 50, n); j++) row(r ? [m.shiftAxis[j], ...m.spectra.map((c) => c[j])] : [points[j].rawX, points[j].y]);
      };
      const m = s.rawMatrix, points = api.app.currentRawPoints || [];
      if (r && !m) return;
      const n = r ? m.shiftAxis.length : points.length;
      let start2 = 0;
      const prev = document.createElement("button"), next = document.createElement("button"), label = document.createElement("span"), table = document.createElement("table");
      prev.textContent = "上一页";
      next.textContent = "下一页";
      drawer.append(prev, label, next, table);
      prev.onclick = () => {
        start2 -= 50;
        page();
      };
      next.onclick = () => {
        start2 += 50;
        page();
      };
      page();
    } else {
      if (r && !s.rawMatrix) {
        drawer.textContent = "等待载入光谱";
        return;
      }
      inspect(drawer, r ? s.io.buildExportProvenance() : i === 2 ? a?.qualityAudit : a?.provenance, r, i === 2);
    }
  }
  chartMenu(show);
  tabs.forEach((b, i) => b.onclick = () => show(i === active ? -1 : i));
  function resize() {
    requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  }
  new ResizeObserver(resize).observe(document.querySelector(".main-stage"));
  const sync = () => {
    const r = mode() === "raman", analysis = r || mode() === "single";
    root.dataset.pvMode = mode();
    root.classList.toggle("pv-empty", r && !s.rawMatrix);
    for (const id of ["pvAdd", "pvReset", "pvSamples"]) $(id).hidden = !r;
    for (const id of ["pvUndo", "pvRedo"]) $(id).hidden = !r && mode() !== "matrix";
    $("pvDock").hidden = $("pvTabs").hidden = !analysis;
    $("pvStrip").hidden = !analysis;
    $("pvClose").hidden = !r;
    if (r) samples.paint();
    $("pvStatus").textContent = r ? s.rawMatrix ? s.rawMatrix.rowCount + " 点 × " + s.rawMatrix.spectrumCount + " 条光谱 · " + s.getAxisSpec().unit : "等待导入" : mode() === "single" ? (api.app.currentRawPoints?.length || 0) + " 个采样点" : router.activeNavLink()?.textContent.trim();
    $("pvCursor").textContent = "";
    if (active >= 0) show(analysis ? active : -1);
  };
  window.addEventListener("pv:workspace", () => {
    show(-1);
    sync();
  });
  window.addEventListener("pv:dataset", sync);
  new MutationObserver(() => {
    if (mode() === "single") sync();
  }).observe($("ribbonDolp"), { childList: true });
  $("ramanSpectrumChart").onmousemove = (e) => {
    const c = s.spectrumChart;
    if (!c || !s.rawMatrix) return;
    const box = $("ramanSpectrumChart").getBoundingClientRect();
    const point = c.convertFromPixel({ gridIndex: 0 }, [e.clientX - box.left, e.clientY - box.top]);
    if (point?.every(Number.isFinite)) $("pvCursor").textContent = "X " + point[0].toFixed(3) + "    Y " + point[1].toPrecision(6);
  };
  sync();
}
window.addEventListener("DOMContentLoaded", start);
