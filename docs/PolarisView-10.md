# PolarisView 10.0 架构、格式说明与验收报告

本文档记录 PolarisView 10.0.0 的系统架构、工作台布局、第 10 版文件与存储规范、历史兼容性移除清单，以及重构前后的性能与验收实测结果。

## 1. 应用架构

PolarisView 10.0 保留 Chrome Manifest V3 扩展形态与七个工作区，全部运行依赖随扩展本地打包，不依赖外部网络资源。工作台外壳采用 TypeScript 与 Vite 构建为原生 ES 模块产物 `js/shell/workbench.js`，与现有科研算法引擎、后台 Worker 和 ECharts 图表解耦协作。

```text
Application
├── src/workbench.ts        工作台布局、侧栏拖拽/收起、底部抽屉、状态栏与坐标读数
├── src/domain.ts           Project / Sample / Dataset 模型与多样品标签页切换
├── src/commands.ts         Ctrl+K 命令面板、Alt+1..7 导航与撤销/重做路由
├── src/bridge.ts           跨工作区事件桥接与项目处理参数联动
├── src/inspection.ts       质量诊断、处理溯源与图表右键菜单
├── js/core/file-formats.js 第 10 版文件格式注册表与严格版本校验 (PolarisFormats)
├── js/core/state-store.js  pv10.preferences.* 偏好存储（仅存当前代设置）
├── js/core/project-archive.js  PolarisViewProjectArchiveDB.v10 与 .polaris.json 归档
├── js/raman/parse-worker.js    Raman / PL 大矩阵后台解析 Worker（支持取消）
├── js/raman/peak-analysis.js   峰窗口增量缓存与变更失效控制
├── js/data-workspace/process-worker.js  通用矩阵处理后台计算 Worker
└── js/data-workspace/compute-queue.js   任务队列与过期计算取消
```

### 布局与交互体系

- **顶部操作栏（48 px）**：品牌标识、`Ctrl+K` 命令搜索、撤销/重做、相关知识、打开/保存/另存为、项目库、导出菜单、明暗主题切换与清空数据。
- **顶部水平工作区导航（44 px）**：横向平放七个一级工作区（设计与快算、偏振光学、单通道偏振、Raman / PL、数据处理、知识库、光谱标尺）；处于偏振光学时在右侧横向展开三个子视图切换（采集推演、波片状态、光学实验台），切换时导航栏高度保持零抖动。
- **左侧可调参数栏（默认 320 px，300–520 px 可拖拽）**：承载数据源、采集与预处理、峰位窗口等参数面板；支持收起/展开与小屏抽屉覆盖；偏振光学与数据处理工作区的参数栏同步居左保持全工作台一致。
- **右侧主科研画布**：1920×1080 默认布局下宽 1,595 px（占视口宽度 83.1%），全宽工作区占满 1,920 px。顶部为多样品标签栏与专注模式/视图重置按钮，空画布中央提供直接拖入与演示入口。
- **底部按需抽屉与状态栏（32 px）**：默认收起，点击按需查看结果汇总、分页原始数据、质量诊断与处理记录；状态栏实时显示数据规模、光标坐标与“重置布局”。

## 2. 第 10 版文件格式与存储规范

第 10 版使用独立的文件格式版本号（`schemaVersion: 10`、`recipeVersion: 10`）与全新的浏览器存储命名空间：

| 类别 | 标识 / 键名 | 说明 |
|---|---|---|
| 完整项目快照 | `polarisview_project` (`schemaVersion: 10`) | 包含 Raman / PL、数据处理、单通道传递结果、多样品快照及 SHA-256 完整性校验 |
| 历史库备份包 | `polarisview_archive_bundle` (`schemaVersion: 10`) | 导出与恢复本地项目历史库 |
| 单区快照 | `polarisview_raman_snapshot` / `polarisview_data_snapshot` / `polarisview_single_snapshot` (`schemaVersion: 10`) | 项目内部各工作区独立快照段 |
| 处理参数包 | `recipeVersion: 10` | Raman / PL 与数据处理共用的参数配方 JSON |
| 本地项目库 | IndexedDB `PolarisViewProjectArchiveDB.v10` | 独立新库，不触碰旧版本数据库 |
| 偏好与布局 | `pv10.preferences.shell` / `pv10.preferences.raman` / `pv10.session.recipe` / `pv10.layout` | 仅读写第 10 版命名空间 |

## 3. 历史兼容性移除清单

| 已移除的历史兼容路径 | 第 10 版行为 |
|---|---|
| 旧版 `.polaris.json`（v1–v9）与无版本快照解析 | `PolarisFormats.requireSnapshot` 严格校验 `app === 'PolarisView'` 与 `schemaVersion === 10`，旧文件明确报错拒绝，不执行隐式迁移 |
| 旧版处理参数配方（v1 / v2）自动降级与别名字段 | `ProcessingRecipes.load` 仅接受第 10 版参数包，旧配方提示使用新版格式 |
| 旧存储键回退读取（历史偏好、历史会话配方、旧 IndexedDB） | 仅读写 `pv10.*` 键与 `PolarisViewProjectArchiveDB.v10`，历史存储保留原样不被修改 |
| 独立旧入口页 `raman.html` | 已移除，统一由 `index.html` 多工作区外壳加载，首次启动默认进入 Raman / PL 并记忆上次工作区 |
| 单通道旧滑动窗口统计模式 | 正式统计统一使用非重叠 360° 独立周期，每个原始采样点只参与一次统计 |

保留内容：
- 所有原始实验数据导入格式继续完整支持：`XLSX`、`TXT`、`CSV`、`TSV`、`DAT`、WITec 多文件合并与显微图像叠加。
- 用户磁盘上的历史工程文件及浏览器中既有旧版本 IndexedDB/本地存储均保持原样。

## 4. 性能对比与实机验收报告

### 4.1 百万级数据点性能对比（`tests/benchmark-v10.py`）

在统一本机 Chromium 环境、10,000 × 100（1,000,000 个强度值）合成矩阵下连续执行三轮对比（基线为重构前 9.7.0 快照 `output/pv10/base`）：

| 指标 | 9.7.0 基线 | 10.0.0 候选版 | 说明 |
|---|---|---|---|
| 页面就绪 (`DOMContentLoaded`) | 485.3 ms | 173.1 ms | 降低约 64% |
| 百万点导入耗时（3 轮中位数） | 186 ms（186 / 203 / 134） | 140 ms（163 / 140 / 126） | 后台 Worker 解析 |
| 主线程最大计时器间隔（3 轮中位数） | 149 ms（209 / 147 / 149） | 76 ms（116 / 76 / 54） | 显著降低主线程阻塞 |
| 大文件解析取消能力 | 不支持 (`null`) | 支持 (`true`，取消后任务清空) | 界面响应可随时中止 |
| 45 帧连续缩放帧率 / 帧间隔 P95 | 60 FPS / 17 ms | 60 FPS / 17 ms | 超过 50 FPS 目标 |
| 侧栏折叠 80 次交互 P95 / 堆内存 | — | 33.4–33.5 ms / 11.65–12.32 MiB | 远低于 100 ms 目标，无持续内存泄漏 |

### 4.2 实机扩展与回归验证

- **扩展实机测试 (`tests/extension-v10.py`)**：在独立 Chromium 扩展上下文加载 `output/PolarisView-10.0.0`，零页面错误 (`[]`)。
  - 首次启动直接进入 Raman / PL，1920×1080 下主画布宽 1,595 px（占 83.1%），高 919 px。
  - 真实样品 `PL_LP_2L_ReS2_Center  90 Deg.txt` 成功载入（2,000 点 × 73 条光谱，eV 模式）。
  - 多样品标签页切换、`.polaris.json` 第 10 版工程完整往返（含 64 位 SHA-256 校验）、明暗主题切换、1366×768 / 1920×1080 / 2560×1440 / 3840×2160 无横向溢出、侧栏折叠与 `Ctrl+K` 跳转均通过。
  - 全部七个工作区可正常打开；数据处理工作区成功读取真实 `1L.xlsx`（1,496 行）；矩阵 Worker 10,001 × 10 计算结果与主线程逐值一致，且取消任务生效。
- **核心与回归测试 (`npm run check` 及全套烟雾测试)**：
  - `tests/v10.mjs`：旧格式拒绝、独立存储键、调度参数保留与峰缓存失效通过。
  - `tests/check-syntax.mjs`、`tests/check-html.mjs`、`tests/unit-physics.mjs`、`tests/data-engine.mjs`、`tests/run-tests.mjs`、`tests/raman-smoke.mjs`、`tests/modules-smoke.mjs`、`tests/data-workspace-smoke.mjs`、`tests/browser-smoke.mjs`、`tests/overlay-smoke.mjs` 全部通过。
