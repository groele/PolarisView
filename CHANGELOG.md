# Changelog

## v10.1.0 - 2026-12-23

- 谐波拟合改用 Givens QR，按实际自由度计算残差标准误和置信区间，区分 RMSE、拟合极值与实测极值。保留小数角度和弱信号，缺少独立重复时不再填入零误差。
- 修正非等距光谱局部背景和过零分段积分，新增带符号的局部积分。Si 峰校准检查双侧背景、峰高与半高宽。无法确认的候选峰不自动调整横轴。
- 单通道新增逐点 CSV，保留综合 CSV。多峰 CSV 与 Excel 同时记录负值保护前的提取值。Excel 记录实际拟合输入、归一化因子、采样范围、拟合状态和不可用原因。
- 数据处理的单表与批量 Excel 区分步骤配置时间、启用状态、计数依据和输入输出单位。有效数值与布尔值使用原生类型，缺失数值留空。
- 包含 v10.0.0 标签之后的光谱标尺改进、默认分组与工作区质量提示。
- 兼容现有 v10 工程。重算旧数据时请核对背景、负值保护、RMSE 和条件数定义。新增列请按列名读取。硅峰身份和仪器误差仍需实验校验。

## v10.0.0 - 2026-12-15

- 全面重构工作台外壳（TypeScript + Vite 构建为原生 ES 模块），采用顶部水平工作区导航、左侧可拖拽/可收起参数栏、右侧大图主画布、底部按需结果抽屉与状态栏布局；1920×1080 默认布局下主画布宽 1,595 px（占 83.1%）。
- 首次启动默认进入 Raman / PL 空画布拖入界面，后续自动恢复上次使用的工作区；默认浅色精密仪器风并保留完整暗色模式。
- 新增 `Ctrl+K` 命令面板、`Ctrl+Z` / `Ctrl+Shift+Z` 参数撤销重做、多样品标签页管理、图表双击复位与右键诊断菜单、一键重置布局和专注模式。
- 彻底移除历史版本兼容：项目、备份包、单区快照与处理参数统一升级至第 10 版格式（`PolarisFormats`，含 SHA-256 校验），明确拒绝 9.x 及更早版本文件；启用独立 IndexedDB（`PolarisViewProjectArchiveDB.v10`）与 `pv10.*` 偏好存储，保留原文件与旧存储不改动；移除旧入口 `raman.html`。
- 引入 Raman / PL 文本解析 Worker、峰窗口增量缓存及数据处理矩阵计算 Worker，支持百万级数据点解析取消与过期任务中止，显著降低主线程阻塞。
- 完整保留 `XLSX`、`TXT`、`CSV`、`TSV`、`DAT`、WITec 多文件合并及显微图叠加等原始实验数据导入能力，全部七个工作区与核心科研测试通过实机扩展验证。

## v9.7.0 - 2026-12-15

- 合并 Raman / PL 与数据处理的会话参数备份、导入、导出和沿用入口，支持两边分别预检、联合应用、失败回退与联合撤销重做。
- 统一光谱坐标区间、补偿积分和矩阵回读逻辑，保留完整强度精度、屏蔽区和来源记录。
- 修复平坦背景孤立尖峰漏检及跨角度去噪误删连续峰，联合检查梯度、峰肩和邻域，保护屏蔽区附近数据。
- 新增自适应双窗 SG，保护峰顶及峰肩，修复 SG 边界拟合和 Whittaker 小于 1 的惩罚系数转换。
- 修复降序橡皮筋基线及峰内分段连接，优化六种基线算法在不同强度单位和固定偏置下的数值一致性，修正 Raman 端点线性基线。
- 新增逐步数据质量诊断及 Filter_Diagnostics 单表、批量 Excel 导出，记录高频波动、单步改动 RMS、修复比例与背景负偏；Raman 导出记录归零前负值比例和归零点数。
- 增加 100 组固定种子噪声光谱的峰位、峰高、半高宽及积分回归检查，以及联合参数恢复、浏览器操作和 Excel 回读测试。
- 兼容现有项目与参数文件。新增平滑方法需手动选择；旧方案中小于 1 的 Whittaker 系数按输入值直接求解，应重新复核。单像素真峰仍需结合重复测量判断。

## v9.6.1 - 2026-12-14

- 修复数据处理单表与批量导出中 Outlier_Summary、Processing_Log 列角色缺失导致的样式与格式异常，完善 Overview 导览、多步摘要、Raw_Data 冻结样式与 PNG 自适应横幅。
- 为 XLSX 导出器增加工作表名非法字符过滤、31 字符截断与大小写不敏感去重保护，移除键值元数据表无效自动筛选并兼容无表头冻结窗格。
- 修复 Raman / PL 多峰学术报告周期一致性空值、裁剪范围缺失、光子能量模式精度截断及单谱角度读数遗漏旋转方向与零位角偏移的问题，补充双极值角、退偏比、校对横幅、来源 SHA-256 与图表嵌入。
- 数据处理基线追踪支持随常数乘除缩放并在非保尺度变换后清空，补全双工作台二次回读工作簿的优先选表与仿真标记识别，优化测试浏览器探测并补充回归断言与仓库配置。

## v9.6.0 - 2026-12-14

- 项目保存并恢复 Raman / PL 与数据处理的 X 轴联动开关。恢复后可直接在数据处理页修改区间。
- 从两个处理工作台送入单通道偏振的结果，切换页面后仍随项目保存。
- 文件读取期间暂停保存，避免误存旧数据。打开项目时阻止较早的单通道读取任务覆盖新数据。
- 项目和历史库备份优先使用分行缩进。若排版后超过 128 MiB，自动尝试紧凑 JSON。

## v9.5.1 - 2026-12-14

- 项目文件与历史库备份采用两空格缩进、层级换行和末尾换行，便于人工查看。保留原有完整性校验和旧文件兼容。

## v9.5.0 - 2026-12-14

- Raman / PL 和数据处理共用一个项目文件与项目编号。任意页面保存、另存为和保存到历史库均保存两个处理工作区。
- 完整恢复同时还原两个工作区，保存时为空的工作区恢复为空。旧版单工作区文件继续支持打开。
- 保存前验证隐藏工作区的参数、映射和计算状态，并检查保存期间的数据切换和外部文件修改。
- 支持未打开的数据处理页面自动加载恢复，补齐工具和参考页面中的保存快捷键。

## v9.4.0 - 2026-12-13

- Raman / PL 与数据处理之间传递矩阵后，默认联动 X 轴范围。数据处理修改裁剪区间时同步光谱显示，切回数据处理时应用 Raman / PL 的最新区间。
- 从 Raman / PL 传入时保留完整矩阵。支持恢复全范围、撤销和重做，切换分组时保留 X 轴单位。
- 可在“计算范围”中关闭联动。更换样品或光谱坐标后断开联动，避免将旧区间用于新数据。

## v9.3.1 - 2026-12-13

- 同步 Chrome 扩展清单、工作台、工程快照和 Excel 导出的版本号。此版本包含 v9.3.0 的双工作台参数管理和批量预检功能。
- GitHub Release 提供可解压加载的扩展 ZIP 和 SHA-256 校验文件。

## v9.3.0 - 2026-12-13

- Raman / PL 与数据处理支持独立参数文件、联合参数包、会话内沿用、预览、撤销和重做。首次复用和切换横轴时检查窗口与单位。
- 批量导出逐表预检。处理记录区分唯一修复点数和修复次数，保留插值方式及轮数。无效参数阻止导出。
- 全局清空保留本标签页的参数方案。单通道增加质量定位和逐条移除固定曲线，跨工作区交接等待接收结果。
- 实验工具、偏振光学、知识库与光谱标尺增强输入校验、复制反馈、笔记覆盖提示及标线管理。

## v9.2.0 - 2026-12-12

- 数据处理工作台默认开启“标记异常点”。原始热图用红点标出修复位置，当前光谱用红叉显示原始强度。提供全表和逐列计数，支持裁剪、排序和项目恢复。仅标记能对应到原始采样行的去尖峰修改。
- 调参复用未变化步骤，缓存热图和分位数。等间距 SG 复用卷积核，局部回归复用缓冲区，滑动中位数和 Hampel 使用有序窗口，滚球极值使用单调队列。
- 调参计算按列分片，超过 80 ms 显示处理状态。新增耗时、越界提示、视图和分隔比例记忆。按住空格对比原始数据，左右方向键切换谱列。
- 恢复项目时检查去尖峰轮数和插值方式。旧项目未保存这些字段时沿用默认值。

## v9.1.0 - 2026-12-12

### Added

- 数据处理工作台新增弱峰视图（对数 Log10、平方根 Sqrt、分位裁切 2–95%、压顶放大），同时作用于二维热图与一维光谱，悬停读数保留原始物理强度。
- 左侧恢复 8.0 风格的四段式直调流水线：计算范围（区间裁剪 + 填入全范围 + 采用当前视图 X）、异常点去尖峰、扣背景、平滑处理与一键预设方案。
- 扩充科研算法库：异常点支持 6 种算法（新增 Whitaker-Hayes 差分去尖峰、单向正尖峰、Tukey IQR，支持 1–4 轮迭代与 PCHIP/线性插值）；扣背景扩充至 14 种（新增橡皮筋下凸包 Rubberband、ModPoly、逐列低分位数/低点归零与固定常数）；平滑扩充至 16 种（新增全变分保边 1D TV、中值+SG 混合、Blackman 零相位窗）。
- 恢复一维光谱橙色虚线扣除基线叠绘、多周期分组（Group_1 / Group_2 / Group_3 / Groups_Mean_Matrix）内联切换栏与多 Group 偏振模拟示例。
- 单表与批量多 Group Excel 导出新增 Baseline_Curves 基线表、Outlier_Summary 异常点与 RMS 残差表及中文处理摘要导览，批量导出按原分组名输出简洁工作簿。

### Changed

- 热图渲染由 ECharts 逐格图元升级为离屏 Canvas ImageData 像素缓冲与 256 级查找表，消除大矩阵悬停卡顿并支持像素级坐标逆映射读数。
- 精简数据处理工作台顶部栏与画布工具栏，嵌入主站时隐藏重复标题与重复导出按钮，自动记忆所选色标偏好。
- 启用区间裁剪时同步截取左右热图与一维参考曲线，并按裁剪区间重新计算统一色标范围；引擎放行平滑单调的 CCD 光谱网格，消除光子能量/拉曼位移等间距误报。

### Fixed

- 修复参数输入框聚焦时输入小数点被防抖回写吞掉、全范围裁剪端点四舍五入丢点、切换不同列数 Group 退回原始表、以及多结构工作簿批量导出被不同列数汇总表打断的问题。

## v9.0.0 - 2026-12-12

- 数据处理工作台取代旧二维滤波界面，提供通用 XY 映射、矩阵预览、处理记录、统计与批量导出。
- 增加偏振角剖面、切片与区间积分传递，保留单通道和 Raman / PL 的专业偏振分析。
- 光谱标尺改用四项联动读数、直接波长输入和紧凑激光线选择，修正窄屏及频移输入布局。
- 旧独立二维滤波工程只保留备份和导出能力。请在 8.1 导出原始矩阵后在新模块中重新映射。

## v8.1.0 - 2026-12-12

### Added

- 二维滤波支持独立保存和打开完整项目，包含原始工作表、参数、来源、显示范围、切片与固定对比列，并接入历史项目库和文件校验。
- 缺失强度新增保留空白、线性和 PCHIP 插值选项，支持连续补值点数上限。Excel 的 Missing_Values 表记录缺失位置及输出状态。
- 参数修改支持撤销和重做。

### Fixed

- 修复倒序坐标插值错误、全范围裁剪舍入导致端点丢失、不规则矩阵忽略后续列的问题。
- 更换文件或列范围时清除固定对比，未声明的横轴单位须确认后处理。仿真 Excel 重新导入后保留仿真标识。
- 批量导出期间切换数据或参数时取消导出，并校验分组单位和题头。补充来源校验值、缺失策略和列范围记录。

### Changed

- 优化亮暗主题下的二维滤波工作台，整合指标概览与预览工具，完善导入格式示例和窄屏布局。

### Compatibility

- 保留空白模式下，滤波内部临时线性补值，输出恢复空白。插值模式下两端使用最近有效值。
- 旧单通道和 Raman / PL 项目仍可打开。新增二维滤波项目需使用 v8.1.0 或更高版本。

## v8.0.0 - 2026-12-12

### Added

- 二维滤波一维切片图新增多角度固定对比功能（最多同时叠加 4 条不同角度滤波曲线），支持彩色标签胶囊快速管理与一键清除对比。
- 全站新增 `Alt+1` 至 `Alt+7` 快捷切换工作区能力（输入框聚焦时自动避让）。

### Changed

- 全站视觉与排版系统升级：统一亮/暗室细滚动条样式、表单控件聚焦光晕、毛玻璃顶部导航栏以及 KPI/统计卡片等宽数字（`tabular-nums`）防抖动排版。
- 优化单通道偏振主控逻辑（`js/app.js`）：为元数据输入接入防抖调度，为平滑滑块与窗口尺寸调整接入帧节流（`PerfUtils.rafThrottle`），消除高频输入与拖拽时的冗余重绘。

## v7.8.1 - 2026-12-11

### Changed

- 全面美化主导航激活态、悬停导出菜单动效、毛玻璃交接对话框与全局浮层 Toast 通知样式。
- 将单通道导出、Raman 导出、图表导出、叠图导入与报告模块中的原生浏览器 `alert()` 统一替换为站内非阻塞 Toast 提示。
- 二维滤波色标选择器新增实时渐变色带预览条，并统一美化 KPI 指标卡左色标悬停微交互与 Toast 视觉层次。

## v7.8.0 - 2026-12-11

### Added

- 二维滤波切片图新增悬停十字准星、高亮采样点与原始/基线/处理后/残差实时读数，导出对比图 PNG 自动拼接下方切片图。
- Raman / PL 新增多峰偏振学术实验报告（支持打印 PDF 与独立 HTML 导出），并在顶部悬停 导出 菜单中补齐预处理矩阵 (.xlsx) 与实验报告入口。
- Raman / PL 单谱浏览滑块与极坐标图实现双向联动，拖动单谱序号时在极图上实时高亮当前角度采样点。
- 项目归档 `.polaris.json` 新增二维滤波参数与色标快照保存与恢复。

### Changed

- 光学推演（HWP Sim）自动演示由 `setInterval` 升级为可见性感知的 `requestAnimationFrame` 驱动，切后台自动暂停以降低资源占用。

## v7.7.0 - 2026-12-11

### Added

- 二维滤波色标扩展至 19 种科研配色，按感知均匀、经典光谱、发散双色、单色与灰度分组，并持久化色标偏好。
- 新增模块化二维处理引擎 `matrix-engine.js`，支持按数据与算法阶段增量缓存，大矩阵批量分组导出改为异步分片并显示逐组进度。
- 所有 Excel 导出工作簿统一将详细参数与溯源页置于第一个 Sheet，核心分组、数据源、处理算法与状态摘要采用三级语义颜色高亮，补齐模拟数据标识与辅表标签页配色。
- Raman / PL 默认开启自动 Si 亚像素波数校准并持久化开关偏好，导入数据或切换温度模型时自动完成校准。

### Changed

- 将二维滤波接入全站 `design-tokens.css` 主题变量，提升高频「计算范围」卡片至参数栏顶部，开启自动刷新且结果就绪时自动隐藏「运行处理」按钮。
- 顶部主导航栏 导出 菜单支持悬停一键展开并统一收口各工作区导出入口，隐藏子页面与侧边栏重复导出按钮。
- 优化带状 Cholesky 惩罚最小二乘求解器、Whittaker 分解缓存与 256 级色标查找表，提升大矩阵滤波与热图渲染性能。

### Fixed

- 修复二维滤波「增强对比」再次点击取消无反应的问题，支持开关切换并恢复原 Z 轴显示范围。
- 修复主导航栏 导出 下拉菜单在左侧边缘裁切及禁用项可读性差的问题。

## v7.5.2 - 2026-12-11

- 修复二维滤波滚动到平滑或裁剪参数时预览离开视野的问题。桌面端可分别滚动处理参数和结果，窄屏工具栏可跳转到任一窗格。
- 将原始数据表移到结果窗格，保留题头与排除列标记。单元格提示可查看完整数值。

## v7.5.1 - 2026-12-11

- 二维滤波在导入前沿用双栏工作台。左侧负责打开文件，右侧显示处理前后对比区和矩阵格式示例。导入后由参数与实际结果接续显示。

## v7.5.0 - 2026-12-11

### Changed

- 二维滤波新增导入空态、独立处理状态、集中导出与交接菜单，并优化宽屏对比和窄屏排列。支持键盘选择热图采样点。
- 非等距光谱轴按实测坐标绘制，热图、读数、框选与剖面共享显示范围。小量级强度以科学记数表达，缺失值以棋盘格标识。
- 残差使用以零为中心的对称线性色标。对数色标要求有效强度与色标下限均为正。无效显示范围保留上一个有效视图并暂停图像导出。
- 「增强对比」按可见处理后强度的第 2 至第 98 百分位调整色标。异常点标记可单独开启。

### Fixed

- 切入偏振光学时，主导航和右侧子导航保留原有位置与尺寸，选中边框切换不改变按钮尺寸。
- 无标定激发波长时可直接处理无需相对波数换算的矩阵。处理失败时保留适用的上次预览，并提示当前参数需要处理。

## v7.4.0 - 2026-12-11

### Added

- 二维滤波工作区支持逐列异常值处理、扣背景、平滑、伪彩比较和分组批量导出。Raman / PL 可送出原采集列和周期分组，二维滤波可回传处理矩阵或已标注光学角的峰位剖面。
- 光谱总览支持「适配可见谱」和「查看弱峰」。Shift 加滚轮以指针高度为中心调整 Y 轴。

### Changed

- 单通道、Raman / PL 和二维滤波的测量导出统一为「源文件主名_用途.扩展名」。二维滤波单表导出包含工作表名，模拟结果保留标识。
- 二维滤波与 Raman / PL 共用 XLSX 读取器。导入失败保留上一份数据及其文件名。参数改变后须重新计算，才能导出或交接。
- 二维滤波导出和交接保留数值精度。没有明确光学角时停用偏振剖面交接。回传处理矩阵时清除原工作区的去尖峰和扣背底设置，避免重复处理。
- 切回曲线时恢复热图切换前的缩放。屏蔽区以断线表示，导入新谱时清除上一份数据的裁剪范围。

## v7.3.1 - 2026-12-11

### Changed
- **多峰位窗口按波数 / 能量自动升序编号**：新增、编辑、导入或批量替换 Raman / PL 峰位窗口后，自动按中心波数（cm⁻¹）、光子能量（eV）或波长（nm）从小到大排列并顺次编号（#1、#2、#3…），同步保持左侧列表、一峰一图预览卡片、汇总表、数字快捷键及 CSV / Excel 导出顺序一致，并保持当前选中窗口不变。

## v7.3.0 - 2026-12-11

### Added
- **偏振光谱 Y 轴交互缩放**：按住 Shift 并滚动鼠标滚轮调整光强显示范围，保留原有 X 轴滚轮缩放。
- **逐列采集角度读取**：导入含 `Angle_deg` 行的光谱矩阵时保留角度并按采集顺序设置扫描参数，识别等步进正扫和反扫。对不等步进或主对照角度不匹配的数据停止处理并提示核对。

### Changed
- **PL 横轴识别与安全换算**：区分波长、光子能量、相对波数位移和绝对波数。含糊单位或绝对波数不会静默套用相对位移换算。归档恢复验证换算坐标。
- **WITec 拆分轴文件校验**：X/Y 文件须具有匹配的导出前缀，且逐行数据有效；混合或不完整横轴单位的批量导入会被拒绝。
- **周期统计与 Excel 导出精度**：统一峰窗及矩阵周期边界的样本归属，独立周期等权计算均值。闭合绘图的 360° 列标明为 0° 副本。拟合与导出保留计算精度，恒定强度不报告拟合优度。
- **校准与预处理坐标一致**：去尖峰屏蔽区按校准偏移映射回原始光谱坐标。

### Verification
- `npm run check`, `npm run test:browser`, `npm run test:modules`, `npm run test:overlay` passed.
- WITec PL source round trip verified in Chrome. The project archive retained its source SHA-256 and acquisition settings. XLSX and CSV intensity values matched all 146,000 source values.

## v7.2.0 - 2026-12-11

### Added
- **本地历史项目库与完整数据/参数存档（IndexedDB + `.polaris.json`）**：
  - 在顶部导航栏新增「保存项目」与带计数角标的「历史项目」入口（支持 `Ctrl+S` 快捷键），基于浏览器 IndexedDB 离线持久化保存 Raman / PL 与单通道偏振完整项目，含原始光谱矩阵、对照构型矩阵、全部校准/扣背底/裁剪/视图/显微图叠加参数及峰位窗口。
  - 支持「覆盖更新当前」（带防跨文件误覆盖校验）、「另存为新历史记录」、系统文件夹「另存为...」（原生 File System Access API）与「快捷下载 .polaris.json」。
- **选择性导入与全库批量备份恢复**：
  - 支持三种打开/导入范围：「完整恢复（数据 + 全部参数与窗口）」、「仅套用处理与校准参数（保留当前数据）」以及「仅导入峰位窗口配置（保留当前数据与校准）」。
  - 支持多选 `.polaris.json` 批量入库，以及一键「备份全部历史库」（`.polaris-bundle.json`）与整包导入还原。
- **半缝宽锁定按钮**：
  - 在 Raman / PL 光谱快捷栏新增「锁定缝宽」切换按钮，锁定期间禁用半缝宽滑块/输入框/边缘拉伸与 `[` `]` 快捷键，新建窗口或框选时自动沿用锁定半缝宽。

### Changed
- **顶部导航栏布局优化**：将操作按钮组移至顶栏左侧，品牌标题与图标移至顶栏右侧并将图标置于标题右边。
- **存档事务健壮性**：为 IndexedDB 列表、写入与删除事务增加超时保护与内存镜像回退，恢复单通道项目时同步更新全部滑块数值标签。

## v7.1.0 - 2026-12-11

### Added
- **抗邻峰串扰底线积分与负积分保护**：
  - 在 Raman / PL 峰位提取新增「底线积分(抗邻峰)」（`area_min_bg`）算法，以窗口最低点作平底，避免邻近正交强峰拖尾抬高局部直线背底端点。
  - 局部两端扣背底积分（`area_local_bg`）与局部峰值（`peak_local_bg`）在检测到邻峰拖尾或背底过扣导致负积分时自动仅保留正向峰面积，并在峰位卡片展示琥珀色诊断提示与切换建议。
- **中心锁峰（左右对称）寻峰辅助**：
  - 在光谱总览工具栏新增「中心锁峰(左右对称)」复选框（默认开启），框选缝宽、拖动窗口边缘或移动窗口松手时自动锁定区间内最高峰顶为中心，并保持左右半缝宽严格对称，同时在光谱图上以虚线标示当前中心线。
- **快捷栏中心峰位与半缝宽直接编辑**：
  - 光谱总览快捷调节栏的中心峰位 ω₀ 与半缝宽 ±Δω 支持直接键盘输入与回车提交，与滑块、加减按钮、窗口列表及偏振拟合实时双向联动。

### Performance & Architecture
- **共享性能调度层与零空闲空转**：新增 `js/core/perf-utils.js`，为 Raman/PL 引入预处理签名缓存（拖动峰位滑块免重复去尖峰与扣背底），将波片状态模块改造为按需渲染加标签页可见性暂停，并对高频滑块与窗口缩放接入帧合并节流。
- **显微图叠加模块拆分**：将 2,079 行 `js/ui/overlay-manager.js` 拆分为 `js/ui/overlay-sample-generator.js`、`js/ui/overlay-polar-renderer.js` 与精简交互协调器，同时修复快轴绘制缺少一次画布状态恢复的隐患。
- **光谱总览图例与配色修复**：调整图例右侧边距避免与框选清除按钮重叠，统一扣背底三线对比的图例、悬停提示与曲线颜色。

## v7.0.0 - 2026-12-11

### Added
- **Raman / PL 二维偏振伪彩热图（角度 × 光谱）与峰位一键跳转标尺**：
  - 在光谱总览新增「二维偏振伪彩热图 (角度 × 光谱)」视图模式，基于 ECharts 伪彩映射直观呈现全谱段随偏振角演化的周期条纹与强度分布，支持随时切回平均谱、范围包络或逐角度叠加。
  - 每个偏振峰位卡片新增「标尺」按钮，可将当前峰位（波数或能量）与激发波长一键直达「光谱标尺」工作区并自动定位探针（`#wl=...&laser=...&peak=...`）。
- **光谱标尺通用多谱线参考叠标系统**：
  - 在 `spectralab.html` 顶部新增「参考标线」叠标栏，内置四套通用跨平台参考包（通用实验室激光线、典型二维半导体激子、典型拉曼校准基准、近红外与通信窗口），并支持「+ 固定当前探针为标线」与「清空标线」，在四轴对齐标尺上以独立矢量竖线与标签同屏标示。
- **离线科研工程快照（`.polaris.json`）保存与恢复**：
  - 在 Raman / PL 工作台新增「保存工程 (.polaris.json)」与「载入工程」，完整保存原始光谱矩阵、采集构型、宇宙射线修复、矩阵扣背底、Si 校准偏移、偏振零位角、裁剪区间、峰位窗口及元数据，实现单文件离线存档与秒级无损复现。
- **单通道偏振多批次拟合曲线叠图对比**：
  - 在单通道主图工具栏新增「锁定对比曲线」与「清空对比」，可将当前拟合偏振曲线锁定为虚线对比层（最多同时锁定 3 条），切换样品、温度、功率或磁场批次后直接在极坐标图上直观对比主轴偏转与调制度变化。
- **通用光栅色散与非线性 FWHM 线宽快算 + 知识库第 35 章**：
  - 在「设计与快算 → 光谱换算」新增通用一级衍射光栅线色散 / 单像元分辨率计算器（输出 `nm/mm`、`nm/px`、`cm⁻¹/px`、`meV/px` 与 CCD 总谱宽）与基于中心波长的非均匀线宽（FWHM）双向换算器（`nm ↔ meV ↔ cm⁻¹`）。
  - 在知识库新增第 35 章 `#instrument_dispersion_calibration`（「光谱仪色散、仪器线宽与通用非线性换算」，共 36 节），系统梳理光栅色散、奈奎斯特采样判据、IRF 高斯/Voigt 去卷积与多仪器协同标定规范。

## v6.0.0 - 2026-12-11

### Added
- **「光谱标尺」独立一级工作区与 35 章光谱物理体系**：
  - 将集成 CODATA 2022 常数的 SpectraLab 四轴对齐光谱标尺、多物理量双向联动矩阵与红蓝移计算台提升为顶部独立工作区（[spectralab.html](spectralab.html)，置于「知识库」之后），适配 PolarisView 亮/暗双色主题，支持 SVG 矢量标尺导出与激光/2D 材料特征跃迁速选。
  - 在知识库新增第 35 章 `#spectral_coords`（「光谱基础 · 换算与红蓝移」），系统梳理光子能量/波长/绝对波数/频率换算、紫外–可见六色–近红外细分波段、PL 与 Raman 跨谱学红蓝移物理判据及避坑清单。
- **Raman / PL 矩阵扣背底三线对比视图**：
  - 在光谱总览工具栏新增「显示背底对比」开关，开启扣背底后同屏叠绘扣背底前原始谱、扣除背底曲线与扣背底净光谱，便于直观核查基线拟合安全边界。
- **全渠道校准声明、双极大值 `θmax` 与完整溯源闭环**：
  - 学术 HTML/PDF 报告新增顶部琥珀色偏振零位角校对声明横幅、拟合主值 `θmax` / 实测参考双极值展示与第 6 节端到端处理操作链。
  - 单通道 CSV 新增头部校对声明、完整操作链与 `Angle_Offset_DeltaTheta(deg)` / `Calibrated_Angle(deg)` 双角度列；单通道顶部 KPI 与统计卡片同步突出 `θmax` 并附带实测极值参考。
  - Raman/PL 送至单通道交接携带矩阵扣背底、Si 校准与裁剪区间溯源；Raman 偏好持久化补全矩阵扣背底设置并修正 Si 默认值至 `524.84 cm⁻¹`。

### Changed
- **单通道超大模块拆分**：将 `js/app.js` 拆分为 `js/ui/single-overlay-controller.js`（显微图像叠加、HUD 与旋转快捷键）与 `js/ui/single-export.js`（CSV/Excel/配方/学术报告导出），核心协调器精简至约 1,270 行并保持 API 向后兼容。
- **波片状态画布下方交互调节台**：在「偏振光学 → 波片状态」主图正下方增设快轴角度实时拖动条、播放暂停、转速滑块与特征角度快捷定位胶囊。
- **设计与快算双向 Raman 换算升级**：仅填写激光波长与散射波长或 Raman 位移中任意一项即可双向推算 Stokes / Anti-Stokes 散射波长与声子能量，并内置 `1.65 K (524.84 cm⁻¹)`、`77 K (523.86 cm⁻¹)`、`300 K (520.70 cm⁻¹)` 硅峰快填芯片。
- **MV3 后台唤醒与仓库规范**：`background.js` 在 Service Worker 休眠唤醒后通过查询扩展页面 URL 复用既有工作台标签页，避免重复开页；GitHub Actions 补齐 `npm run test:modules`；早期 v3 发布说明归档至 `docs/releases/`，同步更新中英文 README。

## v5.0.0 - 2026-12-10

### Added
- **低温与室温仪器校准体系**：
  - 新增偏振零位角交互式矫正（Δθ，-180° ~ +180°）、预设快捷角度与一键以当前拟合极大值主轴归零（覆盖 Raman/PL 与单通道模块）。
  - 升级温度感知硅基底亚像素波数校准（Balkanski 非谐声子与热膨胀模型：1.65 K / 4.2 K 524.84 cm⁻¹、77 K 523.86 cm⁻¹、300 K 520.70 cm⁻¹ 及自定义目标值），集成三点抛物线亚像素定位、FWHM 峰宽诊断与 SNR 评估。
- **光谱矩阵非破坏性扣背底与区间裁剪**：
  - 新增 5 种全局矩阵扣背底模式（自定义固定背底值、常数暗底、5% 分位暗底、两端线性背底、迭代二次多项式荧光背底）及可选负值归零。
  - 在采集与预处理栏新增裁剪显示范围上下限输入框，与光谱图底部常驻边界值缩放滑块双向实时联动，导出时严格按过滤与裁剪区间切片。
- **全流程 Excel 溯源审计与预处理光谱矩阵导出**：
  - 将 `Acquisition_Metadata`（与单通道 `Processing_Notes`）置为工作簿首个工作表；当数据施加过波数或偏振角校对时，顶部以醒目琥珀高亮声明数据已校对与具体偏移参数，并完整记录每一步处理日志与原始未校对数据。
  - 新增预处理完整光谱矩阵导出（Excel / CSV），输出 `Acquisition_Metadata`、`Processed_Spectrum_Matrix`、`Group_1`、`Group_2`、`Group_3`、`Groups_Mean_Matrix` 与 `Mean_Spectrum`，第 2 行为纯数字光学角度列标签（三组与均值组均归一化至 0° ~ 360°），便于 OriginPro 直接绘制二维偏振热图。
- **双组极大值角与 PL 默认 eV 单位**：
  - 偏振峰卡片与导出表突出谐波拟合极大值 `θmax` 作为主值，同时提供离散实测最大点角度作为参考。
  - PL 数据导入后默认以光子能量 `eV` 显示与拟合，支持一键无损切换至 `nm`。

### Changed
- **模块化架构重构**：将 `raman-app.js` 拆分为 `raman-calibration.js`、`raman-io.js`、`raman-windows.js`、`raman-charts.js` 与精简协调器，并独立抽出单通道校准模块 `single-calibration.js`。
- **光学实验台视觉与交互重设计**：将动画控制与各章节参数调节区从左侧栏移至主画布正下方横向交互调节台，左侧精简为纯实验目录，波片参数三列与上方三级光路一一对应。
- **修复与细节打磨**：修复 `manual.html` 中非法 SVG `height="auto"` 扩展报错并在静态检查中新增拦截；修复光谱底部缩放滑块与横轴标题重叠问题并格式化边缘刻度。

## v4.0.0 - 2026-12-10

- 七个工作区统一采用左侧控制栏和右侧工作区，集中导航、主题和分析导出。
- 将原手册拆为八项实验工具及可搜索的 34 章知识库，保留笔记和旧章节链接。
- HWP 采样配置、模拟强度和 Raman/PL 提取序列可在模块间交接，支持覆盖确认、来源标记与处理溯源。

## v3.4.1 - 2026-12-07

### Fixed
- 光谱矩阵中的缺失强度会报告具体行列，不再补成 0；导入失败、过期读取或无法解析的 Excel 工作表都会保留当前数据。
- WITec X-Axis 与 Y-Axis 的数据行数不一致时中止合并，不再静默截短。
- 载入新的主光谱矩阵时解除上一份对照谱的关联。粘贴错误直接显示在对话框中，并保留已输入的文本。

### Changed
- 两个导入区都可一次选择或拖入多个 WITec 文本文件。Tab 与逗号分隔保留空字段；只有整条波数轴都重合时才按原样拼接，否则仍做线性重采样。

### Compatibility
Backward compatible; no migration required.

## v3.4.0 - 2026-12-06

### Added
- **偏振光致发光 (PL) 与偏振拉曼 (Raman) 统一光谱矩阵工作台**:
  - 支持自动识别并在 `Raman 位移 (cm⁻¹)`、`PL 波长 (nm)` 与 `PL 光子能量 (eV)` 三种横轴模式间自由切换；导入 PL 矩阵时自动关闭 Stokes 与瑞利区默认过滤，防止发光谱或 eV 区间被误屏蔽。
  - 新增 PL `nm ↔ eV` 一键无损横轴换算（`E = 1239.841984 / λ`），同步换算全部已建峰位窗口并在光谱提示、快捷微调栏、窗口卡片与汇总表中伴随显示另一单位读数。
  - 解除 `eV` 模式下最小半缝宽限制，按模式自适应默认缝宽、滑块量程、自动寻峰最小峰距、点击吸附半径、快捷键步进与小数位数，并在 PL 模式下自动隐藏不适用的硅峰 520.7 校准按钮。
  - 内置二维半导体激子 + 带电激子偏振 PL 演示矩阵，多工作表 Excel / CSV / 拼图 PNG 导出及机台配置档案均按 Raman/PL 模式自适应单位、精度与文件名前缀。
  - 扩充 `tests/raman-smoke.mjs` 与 `tests/browser-smoke.mjs`，覆盖 PL 自动识别、`nm ↔ eV` 换算、微缝宽 `eV` 拟合与端到端浏览器验证。

## v3.3.0 - 2026-12-06

### Added
- **WITec 多格式原始导出直读与自动合并**:
  - 原生解析 WITec ASCII `[Header]` / `[Data]` 导出文本，自动提取激发波长、光栅、积分时间等采集元数据并写入导出 Excel 的 `Acquisition_Metadata` 表。
  - 支持一次多选或拖拽 2 份 `X-Axis` + `Y-Axis` 文件自动配对合并，以及多份单谱 `.txt` 按文件名自然数字排序批量合并（波数网格微差自动线性插值对齐）。
- **WITec 扫描预设、旋转手性与激光漂移监控**:
  - 内置 6 种 WITec 常用半波片扫描预设（73 / 37 / 19 / 145 点），导入数据后自动按光谱数匹配步长。
  - 新增旋转方向（CCW 逆时针 / CW 顺时针）手性切换，并在汇总表展示周期衰减比 `G2/G1`。
- **非破坏性跨角度去宇宙射线与 Si 520.7 cm⁻¹ 一键波数校准**:
  - 基于相邻角度光谱差分与局部尖峰判据自动修复宇宙射线毛刺（自动跳过瑞利散射屏蔽区，原始矩阵保持只读无损）。
  - 新增 Si 衬底峰（520.7 cm⁻¹）一键检测与波数偏移补偿，支持即时切换与重置。
- **双偏振构型 (`||` + `⊥`) 同图叠加与真实退偏比 ρ**:
  - 支持再载入对照偏振矩阵，在极坐标图与折线图中叠加橙色菱形散点与虚线拟合曲线，并自动计算各峰位真实退偏比 `ρ`。
  - 多工作表 Excel 同步导出 `Depol_Ratio_rho`、对照构型均值与拟合列、波数偏移、去毛刺统计、旋转手性与 WITec 原始头信息。
- **WITec 机台配置档案 (`.json`) 导出/导入**:
  - 支持将扫描预设、旋转方向、零位偏移、硅峰校准、去毛刺开关、瑞利区间及常用峰位窗口一键导出或恢复。
- **测试覆盖增强**:
  - 扩充 `tests/raman-smoke.mjs` 与 `tests/browser-smoke.mjs`，覆盖 WITec ASCII/双文件/多文件合并、去宇宙射线、Si 校准、CW 镜像、双构型导出与无头浏览器端到端流程。

## v3.2.1 - 2026-12-05

### Improved
- 单通道数据源区重构：文件拖拽区置顶，支持 `.xlsx` / `.txt` / `.csv` / `.tsv` / `.dat`，新增一键粘贴与清空，并支持将文件直接拖入主舞台空白区。
- 拖入或粘贴多列光谱矩阵（或大行数 `.xlsx`）时自动切换至 Raman 多峰矩阵模式；1–2 列 `.xlsx` 直接作为单通道数据导入。
- 顶部 KPI 横幅标签随模式语义同步（Raman 模式显示 `θmax`、`θmin`、周期一致性 `r` 等）。
- Raman 峰位卡片与汇总表新增「叠图」按钮，一键送入样品显微照片叠加视图。

### Removed
- 移除「表格式交互编辑」模式及未使用的 `js/ui/table-grid.js`。

## v3.2.0 - 2026-12-05

### Added
- **原生集成「Raman 多峰矩阵」偏振光谱快速预览工作台**:
  - 在顶部导航栏新增 `单通道偏振 / Raman 多峰矩阵` 分段模式切换，共享 PolarisView 原生主题、侧边栏与顶部 KPI 横幅。
  - 新增零依赖浏览器端 `.xlsx` / `.csv` / `.tsv` / `.txt` 矩阵解析器（支持拖拽导入、剪贴板粘贴与 3 峰演示数据），兼容降序波数自动升序校准与含空格表头，自动屏蔽瑞利饱和区与默认聚焦 Stokes 区。
  - 支持多峰位与缝宽窗口管理：自动寻峰、光谱直接拖动选区平移/拉伸缝宽、拖拽框选缝宽、自动吸附峰顶、一键统一缝宽、峰位预设存取（`存预设`/`读预设`）、自定义峰名保留、快捷键微调（`←`/`→`、`[`/`]`、`1`–`9`）及切换文件保留窗口。
  - 新增「偏振调制幅度谱 (Max - Min)」视图、零位角度偏置校准（`Δθ`）以及点击极化图/线图散点直达对应单角度光谱排查异常点功能。
  - 完整对齐三组周期划分（第 1 组 `0°~360°`、第 2 组 `360°~720°`、第 3 组 `180°~540°` 跨组），消除 `0°`/`360°` 端点重复加权，支持自由切换独立周期均值、三组均值、全部组叠加或单组查看，并自动计算跨周期一致性 `r`、周期衰减比 `G2/G1`、偏振极大值角 `θmax`、极小值角 `θmin`、消光比 `ER`、调制度 `DoLP` 与五参数谐波拟合 `R²`。
  - 支持一键导出精确解析拟合的 0°–360° 闭合多工作表 Excel（`Fit_Summary`、`Polar_Mean_And_Fit`、`Raw_Angle_Series`、`Acquisition_Metadata`，含 `Group1`–`Group3`、`Mean`、`SD`、`Fitted` 与 `Decay_G2_G1_percent`）、多峰高清拼图 PNG、单峰 4× PNG、多峰 CSV、剪贴板复制拟合数据以及一键送入单通道工作台精处理。
  - 新增 `tests/raman-smoke.mjs` 自动化测试并接入 `npm run check`。

## v3.1.8 - 2026-11-20

### Improved
- **「7. 样品叠加」角度精密调谐工作流升级**:
  - 支持最高 `0.1°` 亚度精度与多档位步长切换（`0.1°` / `0.5°` / `1°` / `5°` / `15°`），新增 `−` / `+` 单步微调按钮、长按连续加速步进、输入框滚轮/`↑↓` 精调与滑块双击归零。
  - 新增「精调 ▾」角度助手面板（常用特征角直达、一键对齐拟合主轴 `θmax`、正交 `+90°`、15° 刻度吸附与最多 30 步撤销 `Ctrl+Z`），并支持画布旋转参考引导环与实时 HUD 浮标反馈。

### Fixed
- **修复鼠标点击画布导致极坐标轴随意偏移的问题**:
  - 取消普通左键单击时的无条件吸附跳转，仅当在极坐标图区域内按住拖拽超过 `4px` 阈值时才平移极坐标图；保留 `Shift + 单击` 用于主动将极坐标中心吸附到指定激光微区位置。

## v3.1.7 - 2026-11-17

### Added
- **剪贴板粘贴添加光学显微图片 (`Ctrl+V` / `Cmd+V` 与快捷按钮)**:
  - 支持全局 `Ctrl+V` / `Cmd+V` 直接粘贴系统截图、本地复制的图片文件、网页/文档富文本图片（`text/html` 内嵌 `data:image/...`）以及 Base64 图像 Data URL。
  - 在步骤 1 样品光学照片联动区、叠加视图工具栏及空画布引导卡片中新增「粘贴图片 / 粘贴光学图」快捷按钮，并对文本输入区与数据表格保留纯文本粘贴防误触保护。

### Improved
- **「7. 样品叠加」默认浅色主题与易用性优化**:
  - 统一将叠加视图工具栏、画布背景、中央引导卡片、底部提示胶囊与学术角标默认适配为浅色学术白底主题，同时保留暗色模式自适应切换。
  - 未导入偏振数据时在叠加视图中不再以白屏空状态遮挡画布，支持先粘贴或拖入光学底图进行预览、镜像与预处理，再导入偏振数据叠加。
  - 修复 SVG 引导图标渲染为黑块、工具栏标签低对比度及窄屏折行重叠等问题。

## v3.1.6 - 2026-10-27

### Fixed
- **4K 叠加图像导出缩放矩阵修复 (`PolarOverlayManager.exportOverlayImage`)**:
  - 修复了高分辨率导出时 `render()` 内部 `ctx.setTransform(1, 0, 0, 1, 0, 0)` 抹除 `3×` 导出倍率导致导出图像仅左上角 1/9 区域绘制的缺陷。
- **真正矢量 SVG 导出 (`PolarChartManager.exportImage` / `exportDualStitchedImage`)**:
  - 新增 `renderChartToSvgDataUrl` 离屏 `{ renderer: 'svg' }` 矢量渲染与双联视图 SVG 拼接，修复此前在 Canvas 渲染器下导出 `.svg` 实为 PNG 位图的问题。
- **全链路质量门控 (`claimLevel === 'blocked'`) 与可见组 (`activeGroups`) 一致性**:
  - 在样品叠加视图 (`PolarOverlayManager`)、综合单图 (`renderUnifiedComboChart`)、学术实验报告 (`ReportEngine`) 以及界面统计明细表 (`updateDataTable`) 中统一拦截 `blocked` 状态下的不可报告衍生指标与拟合曲线。
  - 在叠加视图散点绘制与极值计算中同步响应图例组显隐筛选 (`activeGroups`)，并在直角坐标与综合单图中补齐 `#groupFilter` 筛选支持。
- **信号处理与拟合精度加固**:
  - 补齐 `FilterEngine.savitzkyGolay` 的 11 点窗口二次/三次多项式卷积系数 (`win = 11`)。
  - 在 `MalusFitter.fitMalusLaw` 中同时提供 `0.1°` 步长精化的 `thetaMax` 与 `thetaMin`，统一 ECharts 图表极值标注与叠加视图快轴角标数值。
  - 修复 `StateStore.saveLatestMetrics` 中 `extinctionRatioDB` 字段读取、`DataParser` 周期分组浮点容差及 `TableGrid` 编辑重绘焦点保持。
- **HTML 精灵图与自动化测试强化**:
  - 补齐 `index.html` 中缺失的 `#i-download` SVG 图标定义，并在 `tests/check-html.mjs` 中新增所有内部 `#id` 引用完整性校验。
  - 在 `tests/overlay-smoke.mjs` 中支持跨平台浏览器探测并加入 GitHub Actions CI 工作流。

## v3.1.5 - 2026-09-18

### Changed
- Reworked the sample-overlay toolbar and HUD for narrow screens so controls remain inside the viewport without covering the canvas.
- Added keyboard canvas nudging, accessible control names, live state semantics, focus handling, and Escape-to-close behavior for the overlay workflow.
- Coalesced rotation and resize rendering through `requestAnimationFrame`, cached unchanged canvas dimensions, and observed container resizing to avoid redundant bitmap reallocations.

## v3.1.4 - 2026-09-17

### Added
- **对齐偏角滑移 (Range Slider) 与直接输入 (Number Input) 模块 (Alignment Rotation Slider & Direct Input)**:
  - 在样品叠加视图舞台上方悬浮工具条 (`.overlay-rot-group`) 中新增微型滑移模块 (`#overlayQuickRotSlider`) 与数值直接输入框 (`#overlayQuickRotInput`)。
  - 用户可直接在舞台上通过平滑拖拽滑块（范围 `-180° ~ 180°`，精度 `1°`）快速粗调样品解理面/晶棱旋转对齐角。
  - 用户亦可直接在带有科研高光环绕与 `°` 单位标识的微型输入框中键入精确绝对角度（支持按回车键立即生效及失焦校验）。
  - 实现双向高灵敏度且防焦点重入打断的联动同步：滑块拖动、数值键入、原有 `-5°/-1°/0°/+1°/+5°` 微调步进按钮、侧边栏滑块、触控捏合/单指旋转以及学术卡片晶棱偏角指标保持全局实时双向同步。
  - 角度数值严格进行 `[-180°, 180°]` 闭环模除与四舍五入规范化处理，保障物理方向的数学严密性。
- **自动化测试拓展**:
  - 在 `tests/overlay-smoke.mjs` 中添加针对滑移模块拖动、数字输入框键盘变更、微调步进联动及一键复位的无头端对端自动化断言。

## v3.1.3 - 2026-09-17

### Fixed
- **Canvas 2D 硬件加速切片渲染与黑块根治 (Black Tile Clipping Fix)**:
  - 修复了在导入大尺寸高分辨率光学显微照片（如 2592×1944 px 实拍图）时，Windows Chrome 硬件加速 (Direct3D 11 / Skia) 渲染临时滤波切片显存泄漏的问题。
  - 在 `drawBackgroundImage` 中引入严密的滤镜显式复位机制，确保绘制完毕后立即恢复 `ctx.filter = 'none'`，并在重绘入口强制重置 `ctx.setTransform(1, 0, 0, 1, 0, 0)` 与 `ctx.filter = 'none'`，彻底阻断切片残留与脏状态污染。
  - 引入基于 `requestAnimationFrame` 的平滑调度例程 (`requestRender` / `cancelPendingRender`)，将鼠标高频拖拽、滚轮平滑缩放与滑块调节合并为最高 60/120Hz 的单帧渲染，杜绝 GPU 显存队列饱和与掉帧撕裂。
- **浮动调控层 GPU 混合合成加固 (Compositing Layer Isolation)**:
  - 将 `.overlay-floating-bar`、`.overlay-quick-hud` 和 `.overlay-drag-hint` 的脆弱毛玻璃 `backdrop-filter` 替换为高保真、抗撕裂的深色防反射实色背景，避免 ANGLE Direct3D 在 Canvas 上方产生图层剪裁黑洞。
  - 为 `#overlayCanvas` 赋予 `width: 100%; height: 100%; touch-action: none;`，防止画布亚像素缩放间隙与多点触控滚动冲突。

## v3.1.2 - 2026-09-17

### Added
- Keyboard hotkey toggles for overlay mirroring: press `X` to toggle horizontal flip and `Y` to toggle vertical flip in real-time.
- Touch screen and tablet gesture support: single-finger drag to position and two-finger pinch to smoothly scale micrographs/polar plots on laboratory touch devices.
- Scientific provenance watermark tag in academic card: displays `[X-Flip]`, `[Y-Flip]`, or `[XY-Flip]` on canvas.
- Traceable export file naming: 4K exported images automatically append `_xflip`, `_yflip`, or `_xyflip` to their filenames.

### Fixed
- Added canvas boundary bounding-box check on mouse release to prevent erratic click-to-locate shifts when dragging outside window borders.
- Explicitly reset image pan and zoom offsets when importing new local image files.

## v3.1.1 - 2026-09-17

### Added
- Independent X-axis (horizontal) and Y-axis (vertical) optical micrograph mirroring options for the sample overlay view.
- Support for physical optical setups: inverted microscope camera mountings, reflected light paths, and prism-induced image reversals.
- Three synchronized control surfaces: Stage floating toolbar buttons (`#btnOverlayFlipX`, `#btnOverlayFlipY`), Quick HUD drawer toggles (`#hudChkFlipX`, `#hudChkFlipY`), and Sidebar panel checkboxes (`#overlayFlipX`, `#overlayFlipY`).
- In-place centered scale transformations (`scale(-1, 1)` and `scale(1, -1)`) around optical micrograph center without distorting the polar coordinate system, degree markers, or fast-axis vectors.
- Automated reset of mirror flip toggles on micrograph clearance and filter mode preservation during image processing adjustments.
- URL deep-link parameter support (`?flipX=1&flipY=1`) for shareable and reproducible microscope overlay configurations.
- Automated end-to-end regression tests covering mirror state transitions, multi-surface synchronization, and 4K publication export compatibility.

## v3.1.0 - 2026-09-17

### Added
- Micro-area polar plot & optical micrograph overlay engine (Tab 7: 样品叠加).
- Prioritized polar plot presentation with clean darkroom coordinate grid and subtle lab micro-dots.
- Fully on-demand optical micrograph loading with drag-and-drop, file chooser, and preset linkage buttons.
- Optical micrograph Pan & Zoom (Ctrl + Wheel to zoom, Middle-click / Ctrl + Left-drag to pan).
- Fast-axis angle and crystal cleavage offset angle Delta-theta = |theta_max - theta_align| real-time solver in academic info badge.
- Billboarded upright text rendering for angle labels (0°, 90°, 180°, 270°) and fast axis callouts during rotation.
- Quick rotation steppers (-5° / -1° / 0° / +1° / +5°) and Shift + Wheel smooth rotation for crystal alignment.
- Canvas overlay quick HUD drawer with 4-corner anti-occlusion docking.
- High-contrast scientific color themes (Emerald, Amber, Platinum, PRL, IEEE, Dark Lab).
- Publication-grade 4K / 300DPI lossless image export (.png, .jpg, .webp).

### Fixed
- Fixed scientific metric discrepancy: unified Malus fit peak angle across fast-axis rays, academic badges, and summary cards to theta_max = 103.2°.
- Removed automatic injection of synthetic reference micrographs on initialization and preset switching.
- Resolved canvas label inversion during rotation by introducing screen-aligned billboarded transforms.

### Compatibility
- Fully backward compatible with v3.0.0 recipes, datasets, and exports.

## v3.0.0 - 2026-08-19

### Added
- Independent-cycle analysis with source-membership auditing.
- Parser diagnostics, quality gating, uncertainty estimates, source fingerprints, experiment metadata, and reproducible analysis recipes.
- Automated scientific-integrity, asset, syntax, browser, and CI checks.

### Changed
- Raw pass-through with no negative clipping is now the safe default.
- Hidden groups are excluded from statistics, smoothing, fitting, reports, and exports.
- Excel exports contain data and provenance worksheets without embedded charts.
- Reports distinguish conditional modulation metrics from calibrated physical claims.

### Fixed
- Rejected malformed input instead of silently treating numeric header fragments as measurements.
- Rejected singular or underdetermined harmonic fits.
- Prevented blocked analyses and overlapping diagnostic windows from producing reportable derived statistics.
- Repaired extension-tab reuse without adding broader browser permissions.

### Compatibility
The default preprocessing and grouping semantics changed. Existing users should review saved workflows and explicitly select legacy sliding-window diagnostics only when required.

## v2.5.0 - 2026-08-18

### Added

- Added explicit analysis-participation status and a one-click restore-all-groups control.
- Recorded analysed and excluded groups in CSV, Excel, and standalone HTML reports.

### Changed

- Generated report plots now use only groups participating in the current analysis.
- Preserved zero-valued group measurements in CSV exports.

### Fixed

- Corrected XLSX ZIP header byte order so Microsoft Excel opens exported workbooks without repair.

### Compatibility

- Backward compatible; no migration is required.
