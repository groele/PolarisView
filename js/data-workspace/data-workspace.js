(function (MF) {
  'use strict';
  const matrixHost = window.matrixHost;
  const D = MF.data,
    $ = (id) => document.getElementById('dw' + id),
    root = $('Root');
  const esc = (v) => MF.io.xmlEsc(String(v ?? ''));
  const opt = (v, s) => '<option value="' + esc(v) + '">' + esc(s) + '</option>';
  const list = (obj) =>
    Object.entries(obj)
      .map(([v, s]) => opt(v, s))
      .join('');
  const optgroups = (groups) =>
    groups
      .map(([label, items]) => '<optgroup label="' + esc(label) + '">' + list(items) + '</optgroup>')
      .join('');
  const num = (v) => (Number.isFinite(v) ? Number(v.toPrecision(7)).toString() : '—');
  function roundOutward(v, dir) {
    if (!Number.isFinite(v) || v === 0) return v;
    const exp = Math.floor(Math.log10(Math.abs(v))) - 6;
    const scale = Math.pow(10, -exp);
    const fn = dir < 0 ? Math.floor : Math.ceil;
    return Number((fn(v * scale) / scale).toPrecision(8));
  }
  const table = (rows) =>
    '<table>' +
    rows
      .map(
        (r, i) =>
          '<tr>' + r.map((v) => (i ? '<td>' + esc(v) + '</td>' : '<th>' + esc(v) + '</th>')).join('') + '</tr>',
      )
      .join('') +
    '</table>';
  const button = (id, label, cls = '', title = '') =>
    '<button type="button" id="dw' +
    id +
    '" class="' +
    cls +
    '"' +
    (title ? ' title="' + esc(title) + '"' : '') +
    '>' +
    label +
    '</button>';
  const field = (id, label, type = 'text', val = '') =>
    '<label>' + label + '<input id="dw' + id + '" type="' + type + '" value="' + val + '"></label>';
  const select = (id, label, items = {}) =>
    '<label>' + label + '<select id="dw' + id + '">' + list(items) + '</select></label>';

  const COLORMAPS = {
    viridis: ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'],
    plasma: ['#0d0887', '#7e03a8', '#cc4778', '#f89540', '#f0f921'],
    inferno: ['#000004', '#57106e', '#bb3754', '#f98e09', '#fcffa4'],
    magma: ['#000004', '#51127c', '#b73779', '#fc8961', '#fcfdbf'],
    cividis: ['#00224e', '#434e6c', '#7c7b78', '#bcae6c', '#fee838'],
    turbo: ['#30123b', '#4145ab', '#28bbec', '#a2fc3c', '#fb8022', '#7a0403'],
    coolwarm: ['#3b4cc0', '#7b9ff9', '#dddddd', '#f7a889', '#b40426'],
    rdbu: ['#053061', '#4393c3', '#f7f7f7', '#d6604d', '#67001f'],
    gray: ['#171717', '#fafafa'],
  };

  const OP_GROUPS = [
    [
      '坐标与重采样',
      { sort: D.ops.sort, merge: D.ops.merge, crop: D.ops.crop, resample: D.ops.resample },
    ],
    [
      '异常与补缺',
      Object.fromEntries([
        ['hampel', D.ops.hampel],
        ...Object.entries(D.ops).filter(([k]) => k.startsWith('out_')),
        ['linear', D.ops.linear],
        ['pchip', D.ops.pchip],
      ]),
    ],
    [
      '扣背景算法',
      Object.fromEntries(
        [['baseline', D.ops.baseline], ...Object.entries(D.ops).filter(([k]) => k.startsWith('bg_'))],
      ),
    ],
    [
      '平滑算法',
      Object.fromEntries(
        [['smooth', D.ops.smooth], ...Object.entries(D.ops).filter(([k]) => k.startsWith('sm_'))],
      ),
    ],
    [
      '归一化',
      { max: D.ops.max, abs: D.ops.abs, range: D.ops.range, z: D.ops.z, area: D.ops.area },
    ],
    [
      '算术与参考列',
      {
        add: D.ops.add,
        sub: D.ops.sub,
        mul: D.ops.mul,
        div: D.ops.div,
        refAdd: D.ops.refAdd,
        refSub: D.ops.refSub,
        refMul: D.ops.refMul,
        refDiv: D.ops.refDiv,
      },
    ],
    ['微积分', { d1: D.ops.d1, d2: D.ops.d2, sum: D.ops.sum }],
  ];

  const OUTLIER_QUICK_GROUPS = [
    ['关闭', { off: '不剔除异常值' }],
    [
      '宇宙射线推荐',
      {
        out_whitaker: 'Whitaker-Hayes 差分去尖峰（推荐）',
        out_movmedian: '滑动中位数 MAD（Hampel）',
        out_posspike: '单向正尖峰宇宙射线剔除',
      },
    ],
    [
      '统计异常检测',
      {
        out_iqr: '滑动四分位距（Tukey IQR）',
        out_movmean: '滑动均值标准差（MovMean）',
        out_median: '全局中位数 MAD',
      },
    ],
  ];

  const BG_QUICK_GROUPS = [
    ['关闭', { off: '不扣除背景' }],
    [
      '惩罚最小二乘（荧光推荐）',
      { bg_asls: 'AsLS 非对称最小二乘', bg_airpls: 'airPLS 自适应重加权', bg_arpls: 'arPLS 抗噪重加权' },
    ],
    [
      '凸包、多项式与剥峰',
      {
        bg_rubberband: '橡皮筋下凸包基线（Rubberband）',
        bg_imodpoly: 'IModPoly 改进迭代多项式',
        bg_modpoly: 'ModPoly 经典迭代多项式',
        bg_poly: '普通多项式拟合',
        bg_snip: 'SNIP 非线性剥峰',
        bg_rollingball: '形态学滚球法',
        bg_linear: '两端点平均斜坡',
        baseline: '两端点直线扣背景',
      },
    ],
    [
      '常数与分位数背底',
      {
        bg_colPct: '逐列低分位数平底',
        bg_colMin: '逐列低点均值归零',
        bg_const: '固定常数背底',
      },
    ],
  ];

  const SMOOTH_QUICK_GROUPS = [
    ['关闭', { off: '不执行平滑' }],
    [
      '光谱保峰推荐',
      {
        sm_sgolay: 'Savitzky-Golay 多项式',
        sm_adaptive: '自适应双窗 SG（保留窄峰）',
        sm_whittaker: 'Whittaker 惩罚最小二乘',
        sm_bilateral: '双边保峰平滑',
        sm_tv: '全变分保边去噪（1D TV）',
        sm_medsg: '中值 + SG 混合滤波',
        sm_wavelet: '小波软阈值去噪 db4',
      },
    ],
    [
      '局部回归',
      {
        sm_loess: 'LOESS 局部二次',
        sm_lowess: 'LOWESS 局部线性',
        sm_rloess: 'RLOESS 鲁棒二次',
        sm_rlowess: 'RLOWESS 鲁棒线性',
      },
    ],
    [
      '核滤波与频域',
      {
        sm_gaussian: '高斯加权平滑',
        sm_blackman: 'Blackman 零相位窗',
        sm_fft: 'FFT 巴特沃斯低通',
        sm_ema: 'EMA 指数滑动平均',
        smooth: '滑动平均',
        sm_movmedian: '滑动中位数',
      },
    ],
  ];

  const PRESETS = {
    raman_hq: [
      { op: 'out_whitaker', a: 6, b: 3, passes: 1, fill: 'pchip' },
      { op: 'sm_sgolay', a: 9, b: 3 },
    ],
    raman_fl: [
      { op: 'out_whitaker', a: 6, b: 3, passes: 1, fill: 'pchip' },
      { op: 'bg_asls', a: 1e5, b: 0.01 },
      { op: 'sm_sgolay', a: 9, b: 3 },
    ],
    raman_lq: [
      { op: 'out_movmedian', a: 7, b: 3.5, passes: 2, fill: 'pchip' },
      { op: 'bg_arpls', a: 1e5, b: 20 },
      { op: 'sm_whittaker', a: 20, b: 2 },
    ],
    raman_weak: [
      { op: 'out_whitaker', a: 6, b: 3, passes: 1, fill: 'pchip' },
      { op: 'bg_rubberband', a: 2, b: null },
      { op: 'sm_tv', a: 1.5, b: 40 },
    ],
    cosmic: [{ op: 'out_posspike', a: 7, b: 3.0, passes: 3, fill: 'pchip' }],
    pl_broad: [
      { op: 'out_whitaker', a: 6, b: 3, passes: 1, fill: 'pchip' },
      { op: 'bg_imodpoly', a: 3, b: 60 },
      { op: 'sm_whittaker', a: 50, b: 2 },
    ],
    despike_only: [{ op: 'out_whitaker', a: 6, b: 3, passes: 1, fill: 'pchip' }],
    raw: [],
  };

  const VIEW_TABS = [
    ['heat', '矩阵'],
    ['multi', '多曲线'],
    ['resid', '残差'],
  ];

  if (window.parent !== window) document.body.classList.add('is-embedded');
  root.innerHTML = `
<header class="dw-topbar">
  <div class="dw-topbar-title">
    <strong class="dw-brand-title">数据处理</strong>
    ${button('Collapse', '隐藏参数', 'btn-sm')}
    <details class="dw-popover" id="dwSourceMenu">
      <summary title="文件信息、处理指标和导入"><span id="dwName">通用 XY 与二维光谱矩阵</span></summary>
      <div class="dw-popover-menu dw-command-list">
        <strong id="dwSourceTitle">数据来源</strong>
        <div id="dwMetrics"></div>
      ${button('Open', '打开数据', 'primary btn-sm', '打开本地 XLSX、CSV、TSV、TXT 或 DAT')}
      ${button('Pull', '读 Raman / PL', 'btn-sm', '读取 Raman / PL 当前光谱矩阵')}
      ${button('Polar', '偏振示例', 'btn-sm', '载入多周期偏振光谱矩阵示例')}
        <small>空格对比原始数据 · ← → 切列<br>Ctrl+Enter 应用映射 · Ctrl+Z 撤销<br>Ctrl+Shift+Z 重做</small>
      </div>
    </details>
    <button type="button" class="dw-badge" id="dwResultState" aria-live="polite" hidden></button>
    <span id="dwComputeStatus" role="status" aria-live="polite" hidden></span>
  </div>
      <div id="dwGroupBar" class="dw-group-inline" hidden>
        <span class="dw-group-bar-label" id="dwGroupLabel">分组</span>
        <div id="dwGroupTabs" class="dw-group-tabs" role="tablist" aria-label="周期分组切换"></div>
      </div>
  <div class="dw-topbar-actions" id="dwWorkActions" hidden>
    ${button('Plot', '返回图表', 'btn-sm')}
    <details class="dw-popover" id="dwResultsMenu">
      <summary><span id="dwResultsLabel">数据分析</span></summary>
      <div class="dw-popover-menu dw-command-list">
        ${button('Raw', '原始表')}
        ${button('Quality', '数据质量')}
        ${button('Stats', '统计')}
        ${button('Area', '积分')}
      </div>
    </details>
    <details class="dw-popover" id="dwShareMenu">
      <summary>发送与导出</summary>
      <div class="dw-popover-menu dw-command-list">
      ${button('Raman', '送至 Raman / PL', 'btn-accent btn-sm', '将处理后的光谱矩阵送至 Raman / PL 多峰拟合')}
      ${button('Single', '切片 → 单通道', 'btn-accent btn-sm', '将当前 X 位置剖面送至单通道偏振拟合')}
      ${button('IntegralSingle', '积分 → 单通道', 'btn-accent btn-sm', '将当前 X 区间积分送至单通道偏振拟合')}
      ${button('Excel', 'Excel', 'btn-export btn-sm', '导出含原始、处理结果、统计与溯源的 Excel 工作簿')}
      ${button('Csv', 'CSV', 'btn-sm', '导出处理后的纯数值 CSV')}
      ${button('Png', 'PNG', 'btn-sm', '导出当前高清图表 PNG')}
        ${button('Separate', '按序列拆分导出')}
        ${button('ExportAllGroups', '批量导出工作表…')}
        ${button('Align', '对齐合并工作表…')}
      </div>
    </details>
  </div>
  <input type="file" id="dwFile" accept=".csv,.tsv,.txt,.dat,.xlsx" hidden>
</header>
<div id="dwMessage" role="status" hidden></div>

<dialog id="dwBatchDialog" aria-labelledby="dwBatchTitle">
  <form method="dialog">
    <h2 id="dwBatchTitle">批量导出预检</h2>
    <p id="dwBatchScope"></p>
    <p class="dw-hint" id="dwBatchHelp"></p>
    <div class="tools"><button type="button" id="dwBatchAll">全选兼容数据表</button><button type="button" id="dwBatchNone">取消全选</button></div>
    <div id="dwBatchRows"></div>
    <div class="tools">
      <button value="cancel" autofocus>取消</button>
      <button class="primary" value="apply" id="dwBatchConfirm">导出选中表</button>
    </div>
  </form>
</dialog>
<div id="dwEmpty">
  <section class="dw-welcome-card">
    <small>01　导入数据</small>
    <h2>打开实验矩阵或 XY 数据</h2>
    <p>支持直接拖放本地文件，导入后自动识别坐标并立即呈现可视化对比。</p>
    <button type="button" id="dwChoose" class="dw-dropzone">
      <span class="dw-drop-icon" aria-hidden="true">↑</span>
      <strong>选择文件或拖放到此处</strong>
      <span>XLSX、CSV、TSV、TXT、DAT</span>
    </button>
    <div class="dw-welcome-actions">
      ${button('WelcomePull', '从 Raman / PL 读取', 'btn-accent')}
    </div>
    <div id="dwWelcomeRecipes"></div>
    <div class="dw-example-actions">
      <span>快速体验示例</span>
      ${button('WelcomePolar', '偏振矩阵示例', 'btn-sm')}
      ${button('Try', '时间序列示例', 'btn-sm')}
    </div>
  </section>
  <section class="dw-welcome-card">
    <small>02　格式说明</small>
    <h3>第一列为横轴，其余列为光谱或测量曲线</h3>
    <p>导入后可直接进行去尖峰、多算法扣背景与保峰平滑，并支持并排热图对比与偏振剖面联动。</p>
    <table>
      <tr><th>X (cm⁻¹ / eV / s)</th><th>光谱 1</th><th>光谱 2</th><th>光谱 3</th></tr>
      <tr class="dw-format-angles"><td>Angle_deg</td><td>0</td><td>15</td><td>30</td></tr>
      <tr><td>100.0</td><td>486.2</td><td>489.5</td><td>494.1</td></tr>
      <tr><td>102.0</td><td>512.8</td><td>524.0</td><td>538.6</td></tr>
      <tr><td>104.0</td><td>498.4</td><td>503.1</td><td>510.2</td></tr>
    </table>
    <p class="dw-format-note">若第二行首格为 Angle_deg，将自动识别为光学偏振角；含文本列或不规则表头可在映射面板中微调。</p>
  </section>
</div>

<div id="dwBody" hidden>
  <aside id="dwSide" aria-label="数据处理参数">
    <button type="button" id="dwBack" class="primary">← 返回图表预览</button>

    <section class="dw-card" id="dwQuickCard">
      <div class="dw-card-head">
        <h2 class="dw-card-title">项目处理参数</h2>
        <span class="dw-badge" id="dwQuickBadge">原始数据</span>
      </div>
      <label>一键处理方案
        <select id="dwPreset">
          <option value="">选择常用预设方案...</option>
          <option value="raman_hq">Raman 高信噪比（Whitaker-Hayes + SG 保峰）</option>
          <option value="raman_fl">Raman 荧光背景（Whitaker-Hayes + AsLS + SG）</option>
          <option value="raman_lq">Raman 低信噪比（2轮 Hampel + arPLS + Whittaker）</option>
          <option value="raman_weak">弱峰保形（Whitaker-Hayes + 橡皮筋 + 全变分 TV）</option>
          <option value="cosmic">强宇宙射线尖峰（3轮单向正尖峰剔除）</option>
          <option value="pl_broad">PL 宽峰荧光（Whitaker-Hayes + IModPoly + Whittaker）</option>
          <option value="despike_only">仅去宇宙射线尖峰（不平滑）</option>
          <option value="raw">恢复原始数据（清空步骤）</option>
        </select>
      </label>
      <div id="dwRecipeSlot"><div id="dwSharedRecipes">
      <small id="dwRecipeScope" role="status"></small>
      <div class="tools dw-recipe-actions" role="group" aria-label="项目处理参数">
        ${button('ImportRecipe', '导入参数', 'btn-sm', '一起预览 Raman / PL 与数据处理参数')}
        ${button('ExportRecipe', '导出参数', 'btn-sm', '备份两个工作区的处理参数，不含实验数据')}
        <input id="dwRecipeFile" type="file" accept=".json,application/json" hidden>
      </div>
      <div id="dwLastRow" class="tools" hidden>
        ${button('Reuse','沿用上次参数','btn-sm')}
        ${button('Forget','忘记方案','btn-sm')}
      </div>
      </div></div>
      <div class="tools" style="margin-top:5px;">
        ${button('Undo', '撤销', 'btn-sm', '撤销上一步 (Ctrl+Z)')}
        ${button('Redo', '重做', 'btn-sm', '重做 (Ctrl+Shift+Z)')}
        ${button('Reset', '恢复原始', 'btn-sm', '清空全部处理步骤')}
      </div>
    </section>

    <section class="dw-card" id="dwCropCard">
      <div class="dw-card-head">
        <h2 class="dw-card-title">计算范围（截取区间）</h2>
        <span class="dw-badge" id="dwQCropVal">全范围</span>
      </div>
      <div id="dwCropLinkRow" hidden>
        <label title="切回数据处理时采用 Raman / PL 的 X 范围。重新勾选时以 Raman / PL 为准。"><input type="checkbox" id="dwCropLink"> 与 Raman / PL 联动</label>
      </div>
      <label><input type="checkbox" id="dwQCrop"> 启用 X 轴物理区间裁剪（影响计算与导出）</label>
      <div class="pair">
        <label>X 最小值<input type="number" id="dwQCropMin" step="any"></label>
        <label>X 最大值<input type="number" id="dwQCropMax" step="any"></label>
      </div>
      <div class="tools" style="margin-top:6px;">
        <button type="button" id="dwQCropFull" class="btn-sm">填入数据全范围</button>
        <button type="button" id="dwQCropFromView" class="btn-sm" title="将当前图表显示的 X 轴范围写入裁剪区间">采用当前视图 X</button>
      </div>
    </section>

    <section class="dw-card" id="dwDespikeCard">
      <div class="dw-card-head">
        <h2 class="dw-card-title">异常点（去除尖峰噪声）</h2>
        <span class="dw-badge" id="dwQDespikeVal">关闭</span>
      </div>
      <label>检测算法
        <select id="dwQOutMode" aria-label="异常点检测算法">${optgroups(OUTLIER_QUICK_GROUPS)}</select>
      </label>
      <div id="dwQOutBody" hidden>
        <div class="pair" id="dwQOutParams">
          <label><span id="dwQOutALbl">奇数窗口</span><input type="number" id="dwQOutA" step="any"></label>
          <label><span id="dwQOutBLbl">阈值倍数</span><input type="number" id="dwQOutB" step="any"></label>
        </div>
        <div class="dw-chip-row" id="dwQOutChips">
          <button type="button" class="dw-chip" data-thresh="2.5">严格 2.5</button>
          <button type="button" class="dw-chip" data-thresh="3.5">标准 3.5</button>
          <button type="button" class="dw-chip" data-thresh="5">宽松 5</button>
          <button type="button" class="dw-chip" data-thresh="8">仅极端 8</button>
        </div>
        <div class="pair" id="dwQOutExtra">
          <label>迭代轮数（1~4）<input type="number" id="dwQOutPasses" min="1" max="4" step="1" value="1"></label>
          <label>替换插值方式
            <select id="dwQOutFill">
              <option value="pchip" selected>保形三次插值 (pchip)</option>
              <option value="linear">线性插值 (linear)</option>
            </select>
          </label>
        </div>
      </div>
      <p class="dw-hint" id="dwQOutHint" hidden></p>
    </section>

    <section class="dw-card" id="dwBgCard">
      <div class="dw-card-head">
        <h2 class="dw-card-title">扣背景</h2>
        <span class="dw-badge" id="dwQBgVal">关闭</span>
      </div>
      <label>扣背景算法
        <select id="dwQBgMode" aria-label="扣背景算法">${optgroups(BG_QUICK_GROUPS)}</select>
      </label>
      <div class="pair" id="dwQBgParams" hidden>
        <label><span id="dwQBgALbl">参数 1</span><input type="number" id="dwQBgA" step="any"></label>
        <label><span id="dwQBgBLbl">参数 2</span><input type="number" id="dwQBgB" step="any"></label>
      </div>
      <label id="dwShowBaselineRow" hidden><input type="checkbox" id="dwShowBaseline" checked> 在光谱图上叠绘扣除基线（橙虚线）</label>
      <p class="dw-hint" id="dwQBgHint" hidden></p>
    </section>

    <section class="dw-card" id="dwSmoothCard">
      <div class="dw-card-head">
        <h2 class="dw-card-title">平滑处理</h2>
        <span class="dw-badge" id="dwQSmoothVal">关闭</span>
      </div>
      <label>平滑算法
        <select id="dwQSmoothMode" aria-label="平滑算法">${optgroups(SMOOTH_QUICK_GROUPS)}</select>
      </label>
      <div class="pair" id="dwQSmoothParams" hidden>
        <label><span id="dwQSmoothALbl">参数 1</span><input type="number" id="dwQSmoothA" step="any"></label>
        <label><span id="dwQSmoothBLbl">参数 2</span><input type="number" id="dwQSmoothB" step="any"></label>
      </div>
      <div class="dw-chip-row" id="dwQSmoothChips" hidden>
        <button type="button" class="dw-chip" data-strength="0.5">轻度</button>
        <button type="button" class="dw-chip" data-strength="1">标准</button>
        <button type="button" class="dw-chip" data-strength="2">较强</button>
        <button type="button" class="dw-chip" data-strength="4">强力</button>
      </div>
      <p class="dw-hint" id="dwQSmoothHint" hidden></p>
    </section>

    <section class="dw-card">
      <div class="dw-card-head">
        <h2 class="dw-card-title">光谱坐标与偏振剖面</h2>
      </div>
      ${select('Mode', '光谱坐标声明（用于送至 Raman / PL）', { none: '普通数值轴', raman_cm: 'Raman 位移 (cm⁻¹)', pl_ev: '光子能量 (eV)', pl_nm: '波长 (nm)' })}
      <label><input type="checkbox" id="dwAngles"> 第二维为光学偏振角 (°)</label>
      ${field('Position', '偏振剖面切片 X（点击热图或直接输入）', 'number', '')}
    </section>

    <details class="dw-card" id="dwAdvancedCard">
      <summary><span>处理步骤明细与进阶运算</span><span class="dw-badge" id="dwStepCountBadge">0 步</span></summary>
      <div class="dw-card-body">
        <div id="dwSteps"></div>
        <label>添加进阶步骤（归一化、求导、算术、补缺等）
          <select id="dwOp">${optgroups(OP_GROUPS)}</select>
        </label>
        <div class="pair">${field('A', '参数', 'number', 5)}${field('B', '终点', 'number', 10)}</div>
        <p class="dw-hint" id="dwHint"></p>
        <div class="tools" style="margin-top:6px;">${button('Add', '＋ 添加步骤', 'primary')}</div>
      </div>
    </details>

    <details class="dw-card" id="dwMapping">
      <summary><span>数据映射与列选择</span><span class="dw-badge" id="dwMapBadge">已应用</span></summary>
      <div class="dw-card-body">
        ${select('Sheet', '工作表')}
        <div id="dwFields">
          <label><input type="checkbox" id="dwTranspose"> 行列转置</label>
          <div class="dw-subhead">行结构</div>
          <div class="pair">
            ${field('Start', '数据起始行', 'number', 2)}
            ${field('Header', '列名行 · 0 无', 'number', 1)}
            ${field('Units', '单位行 · 0 无', 'number', 0)}
            ${field('Row', '第二维坐标行 · 0 无', 'number', 0)}
          </div>
          <div class="dw-subhead">坐标与单位</div>
          <div class="pair">
            ${select('X', 'X 列')}
            ${field('Title', 'X 名称')}
            ${field('XUnit', 'X 单位')}
            ${field('Value', '数值名称', 'text', '信号')}
            ${field('Unit', '数值单位')}
            ${field('Second', '第二维名称', 'text', '采集列')}
          </div>
          <div class="dw-subhead">勾选 Y 列 · 列名 · 重复组名</div>
          <div id="dwCols"></div>
          <label><input id="dwSkip" type="checkbox"> 排除无效 X 并记录位置</label>
        </div>
        <div class="tools" style="margin-top:8px;">
          ${button('Apply', '应用映射', 'primary')}
          ${button('SaveTemplate', '存模板', 'btn-sm')}
          ${button('Template', '读模板', 'btn-sm')}
        </div>
      </div>
    </details>

  </aside>

  <div id="dwResize" role="separator" aria-label="调节侧栏宽度"></div>

  <section id="dwStage" aria-label="数据预览与处理结果">
    <div id="dwTable" tabindex="0"></div>

    <div id="dwVisual" hidden>
      <div class="dw-plot-toolbar">
        <div class="dw-plot-group">
          <div class="dw-seg-tabs" id="dwViewTabs" role="group" aria-label="图表模式">
            ${VIEW_TABS.map(([v, lbl]) => '<button type="button" class="dw-view-pill" data-view="' + v + '" aria-pressed="false">' + lbl + '</button>').join('')}
          </div>
          <select id="dwView" aria-label="图表视图" hidden>
            ${VIEW_TABS.map(([v, lbl]) => opt(v, lbl)).join('')}
            <option value="profile">偏振剖面</option>
            <option value="curve">曲线</option>
          </select>
          <span id="dwSelection" role="status" aria-live="polite"></span>
          <div class="dw-series-nav">
          <button type="button" id="dwPrevSeries" class="btn-sm" title="上一列">&lt;</button>
          <select id="dwSeries" aria-label="选择当前序列"></select>
          <button type="button" id="dwNextSeries" class="btn-sm" title="下一列">&gt;</button>
          ${button('Pin', '固定', 'btn-sm', '固定当前曲线叠加对比，最多 4 条')}
          </div>
        </div>
        <div class="dw-plot-group">
          <label class="dw-mark-toggle" title="红点标出原始矩阵中修复的位置，红叉标出当前谱列的原始强度"><input id="dwShowOutliers" type="checkbox" checked>标记异常点 <b id="dwMarkCount"></b></label>
          <span id="dwPaletteControl" class="dw-cmap-wrap">
            <select id="dwPalette" aria-label="热图色标" title="切换两张热图的配色">
              <optgroup label="感知均匀">
                <option value="viridis" selected>Viridis</option>
                <option value="plasma">Plasma</option>
                <option value="inferno">Inferno</option>
                <option value="magma">Magma</option>
                <option value="cividis">Cividis</option>
              </optgroup>
              <optgroup label="经典与发散">
                <option value="turbo">Turbo</option>
                <option value="coolwarm">Coolwarm</option>
                <option value="rdbu">RdBu</option>
                <option value="gray">灰度</option>
              </optgroup>
            </select>
            <span class="dw-cmap-swatch" id="dwCmapSwatch" aria-hidden="true"></span>
          </span>
          <select id="dwWeakSelect" aria-label="弱峰显示模式" title="弱峰显示模式（仅改变显示，不影响计算与导出）">
            <option value="linear" selected>线性显示</option>
            <option value="log">弱峰 · 对数 Log</option>
            <option value="sqrt">弱峰 · 平方根 Sqrt</option>
            <option value="clip">弱峰 · 裁切 2–95%</option>
            <option value="cap">弱峰 · 压顶放大</option>
          </select>
          <span class="dw-weak-range" id="dwWeakCapWrap" hidden>
            <input type="range" id="dwWeakCap" min="1" max="100" step="1" value="20" aria-label="弱峰显示上限比例">
            <strong id="dwWeakCapVal">20%</strong>
          </span>
          <details class="dw-popover" id="dwDisplayMenu">
            <summary>显示设置</summary>
            <div class="dw-popover-menu">
              ${button('Restore', '重置缩放', 'btn-sm', '重置缩放视图')}
              <div class="dw-popover-actions">
                ${button('BoxZoom', '框选放大', 'btn-sm', '拖拽矩形框选放大峰位')}
                ${button('Auto', '适配 Y', 'btn-sm')}
                ${button('Lock', '锁定缩放', 'btn-sm')}
                ${button('Full', '全屏', 'btn-sm')}
              </div>
              <div class="pair">
                ${select('Font', '字号', { 11: 11, 13: 13, 15: 15 })}
                ${select('Width', '线宽', { 1: 1, 2: 2, 3: 3 })}
              </div>
              ${select('Ticks', '建议刻度数', { 5: 5, 3: 3, 8: 8 })}
              <label style="margin-top:6px;"><input id="dwLegend" type="checkbox" checked> 显示图例</label>
            </div>
          </details>
        </div>
      </div>

      <div id="dwPinnedBar" class="dw-pinned-bar" hidden></div>
      <div id="dwChart"></div>
      <div id="dwSplit" title="拖动调整热图与切片比例"></div>
      <div id="dwRead">滚轮缩放 · Shift 仅 Y · Alt 仅 X · 双击重置</div>
    </div>
  </section>
</div>`;

  let book = null,
    result = null,
    mapping = null,
    steps = [],
    undo = [],
    redo = [],
    analysis = null,
    request = 0,
    dirty = true,
    chart = null,
    pins = [],
    locked = false,
    boxZoomOn = false,
    lastPlotXKey = '',
    split = 55,
    weakPeak = false,
    weakMode = 'log',
    weakCap = 20;
  const state = { rawRows: [], fileName: '' };
  let calculating = false, calculationId = 0, lastDuration = null, previewRaw = false;
  const stageCache = {};
  const queue = new MatrixComputeQueue();
  window.addEventListener('pagehide',()=>queue.stop());
  const sheet = () => book.sheets[$('Sheet').selectedIndex];
  const oriented = () => D.orient(sheet().rows, $('Transpose').checked);
  const actions = [
    'Add',
    'Excel',
    'Png',
    'Csv',
    'Stats',
    'Area',
    'Single',
    'IntegralSingle',
    'Raman',
    'Plot',
    'Quality',
    'ExportAllGroups',
    'SaveTemplate',
    'ImportRecipe',
    'ExportRecipe',
    'Separate',
    'Align',
  ];
  const PIN_COLORS = ['#0c9788', '#b67019', '#9967cf', '#b64373'];

  function note(msg = '') {
    $('Message').hidden = !msg;
    $('Message').textContent = msg;
  }
  function guard(fn) {
    return async (...args) => {
      try {
        note();
        await fn(...args);
      } catch (e) {
        note(e.message);
        if (!dirty && !invalidDraft()) syncQuickControls();
        sync();
      }
    };
  }
  function mark(id) {
    $('Plot').hidden = id === 'Plot';
    $('ResultsLabel').textContent = id === 'Plot' ? '数据分析' : $(id).textContent;
    for (const key of ['Raw', 'Quality', 'Stats', 'Plot', 'Area'])
      $(key).setAttribute('aria-pressed', String(key === id));
  }
  function click(id, fn) {
    $(id).onclick = guard((e) => {
      if (['Raw', 'Quality', 'Stats', 'Plot', 'Area'].includes(id)) mark(id);
      return fn(e);
    });
  }
  function updateSwatch() {
    const colors = COLORMAPS[$('Palette').value] || COLORMAPS.viridis;
    $('CmapSwatch').style.background = 'linear-gradient(0deg, ' + colors.join(', ') + ')';
  }
  function syncViewPills() {
    const v = $('View').value;
    for (const btn of $('ViewTabs').querySelectorAll('.dw-view-pill')) {
      const mode = v === 'profile' ? 'heat' : v === 'curve' && mapping?.ys.length === 1 ? 'multi' : v;
      btn.setAttribute('aria-pressed', String(btn.dataset.view === mode));
      if (btn.dataset.view === 'multi') btn.textContent = mapping?.ys.length === 1 ? '曲线' : '多曲线';
    }
  }
  function syncWeakUI() {
    $('WeakSelect').value = weakPeak ? weakMode : 'linear';
    $('WeakCapWrap').hidden = !(weakPeak && weakMode === 'cap');
    $('WeakCap').value = weakCap;
    $('WeakCapVal').textContent = weakCap + '%';
  }
  function percentileBounds(arrays, pLo = 0.02, pHi = 0.95) {
    const key = pLo + '|' + pHi;
    let memo = percentileCache.get(arrays);
    if (memo?.has(key)) return memo.get(key);
    let total = 0;
    for (const arr of arrays) total += arr.length;
    const stride = Math.max(1, Math.ceil(total / 40000));
    const vals = [];
    for (const arr of arrays) {
      for (let i = 0; i < arr.length; i += stride) {
        if (Number.isFinite(arr[i])) vals.push(arr[i]);
      }
    }
    if (!vals.length) return [0, 1];
    vals.sort((a, b) => a - b);
    const lo = vals[Math.min(vals.length - 1, Math.floor((vals.length - 1) * pLo))];
    const hi = vals[Math.min(vals.length - 1, Math.ceil((vals.length - 1) * pHi))];
    const bounds = hi > lo ? [lo, hi] : [vals[0], vals[vals.length - 1] > vals[0] ? vals[vals.length - 1] : vals[0] + 1];
    if (!memo) percentileCache.set(arrays, memo = new Map());
    memo.set(key, bounds);
    return bounds;
  }
  function mapWeakVal(v, baseMin, mode) {
    if (!Number.isFinite(v)) return null;
    const d = Math.max(0, v - baseMin);
    if (mode === 'log') return Math.log10(d + 1);
    if (mode === 'sqrt') return Math.sqrt(d);
    return v;
  }

  /* ── Fast 256-entry RGB LUT + Offscreen Canvas ImageData Heatmap (v8.0 speed) ── */
  const lutCache = new Map();
  const percentileCache = new WeakMap(), bitmapCache = new WeakMap(), rangeCache = new WeakMap();
  const cropViewCache = new WeakMap(), previewCache = new WeakMap();
  function getColormapLut(name) {
    if (lutCache.has(name)) return lutCache.get(name);
    const hexes = COLORMAPS[name] || COLORMAPS.viridis;
    const stops = hexes.map((h) => [
      parseInt(h.slice(1, 3), 16),
      parseInt(h.slice(3, 5), 16),
      parseInt(h.slice(5, 7), 16),
    ]);
    const lut = new Uint8ClampedArray(256 * 3);
    const segs = stops.length - 1;
    for (let i = 0; i < 256; i++) {
      const pos = (i / 255) * segs;
      const idx = Math.min(segs - 1, Math.floor(pos));
      const f = pos - idx;
      const a = stops[idx],
        b = stops[idx + 1];
      lut[i * 3] = Math.round(a[0] + (b[0] - a[0]) * f);
      lut[i * 3 + 1] = Math.round(a[1] + (b[1] - a[1]) * f);
      lut[i * 3 + 2] = Math.round(a[2] + (b[2] - a[2]) * f);
    }
    lutCache.set(name, lut);
    return lut;
  }

  function buildHeatmapCanvas(part, vMin, vMax, baseMin, useNonlinear, mode, paletteName) {
    const key = JSON.stringify([part.x.length, vMin, vMax, baseMin, useNonlinear, mode, paletteName]);
    let memo = bitmapCache.get(part.Y);
    if (memo?.has(key)) return memo.get(key);
    const nx = part.x.length,
      ny = part.Y.length;
    const c = document.createElement('canvas');
    c.width = Math.max(1, nx);
    c.height = Math.max(1, ny);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(c.width, c.height);
    const buf = img.data;
    const lut = getColormapLut(paletteName);
    const span = vMax > vMin ? vMax - vMin : 1;
    const invSpan = 255 / span;
    for (let row = 0; row < ny; row++) {
      const y = part.Y[row];
      const py = ny - 1 - row;
      const rowOffset = py * nx * 4;
      for (let col = 0; col < nx; col++) {
        const rawV = y[col];
        if (!Number.isFinite(rawV)) continue;
        const disp = useNonlinear ? mapWeakVal(rawV, baseMin, mode) : rawV;
        let idx = Math.round((disp - vMin) * invSpan);
        if (idx < 0) idx = 0;
        else if (idx > 255) idx = 255;
        const p = rowOffset + col * 4;
        const l = idx * 3;
        buf[p] = lut[l];
        buf[p + 1] = lut[l + 1];
        buf[p + 2] = lut[l + 2];
        buf[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    if (!memo) bitmapCache.set(part.Y, memo = new Map());
    if (memo.size >= 4) memo.delete(memo.keys().next().value);
    memo.set(key, c);
    return c;
  }

  let heatMeta = null;
  let defaultReadText = '滚轮缩放曲线 · Shift 仅 Y · Alt 仅 X · 双击重置';

  function debounce(fn, ms = 220) {
    let timer = null;
    return (...args) => {
      clearTimeout(timer);
      const source = book, active = mapping, generation = calculationId;
      timer = setTimeout(() => {
        if (source === book && active === mapping && generation === calculationId) fn(...args);
      }, ms);
    };
  }
  const rafPlot = typeof PerfUtils !== 'undefined' && PerfUtils.rafThrottle ? PerfUtils.rafThrottle(plot) : plot;
  function renderPinnedBar() {
    const bar = $('PinnedBar');
    if (!pins.length || !mapping) {
      bar.hidden = true;
      bar.innerHTML = '';
      return;
    }
    bar.hidden = false;
    bar.innerHTML =
      '<span style="color:var(--muted);">已固定对比：</span>' +
      pins
        .map(
          (idx, k) =>
            '<span class="dw-pin-pill"><span class="dw-pin-dot" style="background:' +
            PIN_COLORS[k % 4] +
            '"></span>' +
            esc(mapping.names[idx] ?? '列 ' + (idx + 1)) +
            '<button type="button" data-unpin="' +
            idx +
            '" aria-label="取消固定">×</button></span>',
        )
        .join('') +
      '<button type="button" id="dwClearPins" class="btn-sm">清除对比</button>';
    for (const btn of bar.querySelectorAll('[data-unpin]')) {
      btn.onclick = guard(() => {
        const idx = +btn.dataset.unpin;
        pins = pins.filter((i) => i !== idx);
        plot();
      });
    }
    const clr = $('ClearPins');
    if (clr) {
      clr.onclick = guard(() => {
        pins = [];
        plot();
      });
    }
  }
  const isMetaSheet = name => /^(Fit_Summary|Polar_Mean_And_Fit|Raw_Angle_Series|Mean_Spectrum|Overview|Acquisition_Metadata|Processing_Notes|Analysis_Recipe|Processing_Params|Baseline_Curves|Mean_Summary|Raw_Data|Statistics|Quality_Report|Filter_Diagnostics|Row_Map|Modified_Points|Processing_Log|Outlier_Summary|Metadata|Notes|Integration|Alignment)$/i.test(name.trim());
  let batchSelection = null;
  function renderGroupBar() {
    const bar = $('GroupBar');
    const tabsEl = $('GroupTabs');
    if (!book || book.sheets.length < 2) {
      bar.hidden = true;
      tabsEl.innerHTML = '';
      return;
    }
    const groupIndices = book.sheets
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => !isMetaSheet(t.name));
    if (groupIndices.length < 2) {
      bar.hidden = true;
      tabsEl.innerHTML = '';
      return;
    }
    const cur = $('Sheet').selectedIndex;
    const position = groupIndices.findIndex(({ i }) => i === cur);
    const focused = tabsEl.contains(document.activeElement);
    $('GroupLabel').textContent = position < 0 ? '当前表 · ' + sheet().name : '工作表';
    const roleOf = (name) =>
      /^Group_1$/i.test(name)
        ? 'g1'
        : /^Group_2$/i.test(name)
          ? 'g2'
          : /^Group_3$/i.test(name)
            ? 'g3'
            : /^Groups_Mean_Matrix$/i.test(name)
              ? 'mean'
              : 'other';
    bar.hidden = false;
    tabsEl.innerHTML = groupIndices
      .map(
        ({ t, i }) =>
          '<button type="button" role="tab" class="dw-group-tab" data-sheet-idx="' +
          i +
          '" data-role="' +
          roleOf(t.name) +
          '" aria-selected="' +
          String(i === cur) +
          '" tabindex="' +
          (i === (position < 0 ? groupIndices[0].i : cur) ? '0' : '-1') +
          '" title="' +
          esc((i === cur ? '当前工作表 · ' : '切换到 · ') + t.name) +
          '">' +
          esc(t.name) +
          '</button>',
      )
      .join('');
    const active = tabsEl.querySelector('[aria-selected="true"]');
    if (active) tabsEl.scrollLeft = active.offsetLeft - (tabsEl.clientWidth - active.offsetWidth) / 2;
    if (focused) tabsEl.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
  }

  let activeSheetIndex = -1;
  function switchSheetPreserveSteps(idx) {
    if (!book || !book.sheets[idx]) return;
    if (activeSheetIndex === idx) return;
    const previous = book.sheets[activeSheetIndex];
    releasePreview();
    const prevSteps = steps.slice();
    queue.stop();
    ++calculationId;
    calculating = false;
    pendingSteps = null;
    $('ComputeStatus').hidden = true;
    root.removeAttribute('aria-busy');
    const prevView = $('View').value;
    const prevPos = $('Position').value;
    const prevMode = $('Mode').value;
    activeSheetIndex = idx;
    $('Sheet').selectedIndex = idx;
    state.rawRows = sheet().rows;
    renderGroupBar();
    // Reuse a mapping only if the new table has the same layout and source labels.
    const sameLayout = !dirty && mapping && previous && sheetLayout(previous) === sheetLayout(sheet());
    if (sameLayout) {
      try {
        const started = performance.now();
        const next = compute(sheet().rows, mapping, prevSteps);
        lastDuration = performance.now() - started;
        result = next;
        steps = prevSteps;
        analysis = null;
        renderGroupBar();
        refresh();
        return;
      } catch {
        // Column count or layout differs between sheets (e.g. 73 cols vs 37 cols); re-detect and auto-apply immediately.
      }
    }
    invalidate();
    $('Mapping').open = true;
    loadMap(null);
    // Raman group tables share the same physical X axis even when their column counts differ.
    if (book.origin?.mode && !$('Transpose').checked && +$('X').value === 0)
      $('XUnit').value = spectralUnits[book.origin.mode] || '';
    const autoMap = read();
    try {
      const risk = prevSteps.some(t => t.enabled && (t.op.startsWith('ref') ||
        (['crop','resample'].includes(t.op) && mapping?.xUnit !== autoMap.xUnit)));
      apply(autoMap, risk ? [] : prevSteps);
      if (risk) note('列结构或坐标单位发生变化，请核对参考列和区间后沿用参数。');
    } catch {
      try {
        apply(autoMap, []);
        note('当前工作表无法沿用原处理步骤，已显示原始数据。');
      } catch {
        $('Mapping').open = true;
        renderGroupBar();
        return;
      }
    }
    if (prevMode) $('Mode').value = prevMode;
    if (prevPos) $('Position').value = prevPos;
    if (['heat', 'profile', 'curve', 'multi', 'resid'].includes(prevView)) {
      $('View').value = prevView;
      plot();
    }
    renderGroupBar();
  }

  function invalidDraft() {
    return root.querySelector('[aria-invalid="true"]');
  }
  const outputs = ['Excel','Csv','Png','ExportAllGroups','Align','Separate','ExportRecipe','Single','IntegralSingle','Raman'];
  function sync() {
    const blocked = dirty || calculating || !!invalidDraft() || !!root.querySelector('[data-editing]');
    const stateButton = $('ResultState');
    stateButton.hidden = !book || calculating;
    stateButton.disabled = blocked || !result;
    stateButton.title = stateButton.disabled ? '请先完成当前编辑' : '查看数据质量与逐步检验';
    const activeCount = activeIssues(result).length;
    stateButton.classList.toggle('warn', !blocked && !!activeCount);
    if (!calculating) {
      $('ResultState').textContent = dirty ? '待确认映射' : invalidDraft() ? '参数无效 · 图表为上次结果' :
        blocked ? '参数编辑中' : activeCount ? activeCount + ' 项提示' : '已更新';
    }
    actions.forEach((id) => ($(id).disabled = dirty || calculating));
    for (const id of outputs) $(id).disabled = blocked;
    $('Undo').disabled = calculating || dirty || !undo.length;
    $('Redo').disabled = calculating || dirty || !redo.length;
    $('Reset').disabled = dirty || !steps.length;
    $('Reuse').disabled = !!book && blocked;
    if (!book) {
      $('ImportRecipe').disabled = false;
      $('ExportRecipe').disabled = !canSaveRecipe;
    }
    $('Preset').disabled = dirty;
    $('QCrop').disabled = dirty;
    $('QCropMin').disabled = dirty;
    $('QCropMax').disabled = dirty;
    $('QCropFull').disabled = dirty;
    $('QCropFromView').disabled = dirty;
    $('QOutMode').disabled = dirty;
    $('QBgMode').disabled = dirty;
    $('QSmoothMode').disabled = dirty;
    $('PrevSeries').disabled = dirty || !mapping || mapping.ys.length <= 1;
    $('NextSeries').disabled = dirty || !mapping || mapping.ys.length <= 1;
    $('Pin').disabled = dirty || !mapping;
    $('ExportAllGroups').hidden = $('Align').hidden = !book || book.sheets.length < 2;
    $('Separate').hidden = !mapping || mapping.ys.length < 2;
    const badge = $('MapBadge');
    if (badge) {
      badge.textContent = dirty ? '待应用' : '已应用';
      badge.className = 'dw-badge ' + (dirty ? 'warn' : 'active');
    }
    const status = { dwExportAllGroups: { disabled: blocked, hidden: !book || book.sheets.length < 2 } };
    for (const id of ['dwExcel', 'dwCsv', 'dwPng']) status[id] = { disabled: blocked };
    matrixHost?.syncMatrixExports(status);
  }
  function tab(html) {
    mobile();
    $('Visual').hidden = true;
    $('Table').hidden = false;
    $('Table').innerHTML = html;
    $('Table').scrollTop = 0;
  }
  function preview() {
    if (!dirty) {
      $('Mapping').open = true;
    }
    const rows = oriented();
    mark('Raw');
    if (dirty) {
      $('ResultsMenu').classList.remove('warn');
      $('Quality').textContent = '数据质量';
      $('ResultsMenu').querySelector('summary').title = '请先应用映射';
    }
    $('Metrics').className = 'dw-metrics-note';
    $('Metrics').textContent =
      rows.length + ' 行 · 预览前 100 行、前 60 列' + (dirty ? ' · 请在左侧「数据映射与列选择」确认后点击「应用映射」' : '');
    tab(
      table([
        [
          '行',
          ...Array.from(
            {
              length: Math.min(
                60,
                rows.reduce((m, r) => Math.max(m, r.length), 0),
              ),
            },
            (_, i) => i + 1,
          ),
        ],
        ...rows.slice(0, 100).map((r, i) => [i + 1, ...r.slice(0, 60)]),
      ]),
    );
  }
  function invalidate() {
    dirty = true;
    queue.stop();
    ++calculationId;
    calculating = false;
    pendingSteps = null;
    $('ComputeStatus').hidden = true;
    root.removeAttribute('aria-busy');
    releasePreview();
    analysis = null;
    sync();
    preview();
  }
  function columns(m) {
    const rows = oriented(),
      w = rows.reduce((v, r) => Math.max(v, r.length), 0);
    D.check(w >= 2 && w <= 4096, '需要 2–4096 列，可尝试转置数据');
    const row = rows[+$('Header').value - 1] || [],
      unit = rows[+$('Units').value - 1] || [];
    const names = Array.from({ length: w }, (_, i) => String(row[i] || '列 ' + (i + 1)));
    const x = m?.x ?? (+$('X').value || 0);
    $('X').innerHTML = names.map((n, i) => opt(i, i + 1 + ' · ' + n)).join('');
    $('X').value = x;
    $('Title').value = m?.title ?? names[x];
    $('XUnit').value = m?.xUnit ?? unit[x] ?? '';
    $('Unit').value = m?.unit ?? unit.find((u, i) => i !== x && u) ?? '';
    $('Cols').innerHTML = names
      .map((name, j) => {
        if (j === x) return '';
        const k = m?.ys.indexOf(j);
        const checked = m
          ? k >= 0
          : rows.slice(+$('Start').value - 1, +$('Start').value + 30).some((r) => Number.isFinite(D.num(r[j])));
        return (
          '<div><label><input type="checkbox" value="' +
          j +
          '" ' +
          (checked ? 'checked' : '') +
          '>' +
          (j + 1) +
          '</label><input aria-label="列名" value="' +
          esc(m?.names[k] ?? name) +
          '"><input aria-label="组名" placeholder="组" value="' +
          esc(m?.groups[k] ?? '') +
          '"></div>'
        );
      })
      .join('');
    invalidate();
  }
  function loadMap(m) {
    $('Transpose').checked = !!m?.transpose;
    $('Skip').checked = !!m?.skip;
    const rows = oriented();
    const optical = String(rows[1]?.[0]).toLowerCase() === 'angle_deg';
    const start = optical ? 2 : rows.findIndex((r) => r.filter((v) => Number.isFinite(D.num(v))).length >= 2);
    $('Start').value = (m?.headerRows ?? Math.max(0, start)) + 1;
    $('Header').value = m?.header ?? (start > 0 ? 1 : 0);
    $('Units').value = m?.units ?? 0;
    $('Value').value = m?.value ?? '信号';
    $('Row').value = m?.row ?? (optical ? 2 : 0);
    $('Second').value = m?.second ?? (optical ? '光学角 (°)' : '采集列');
    $('X').innerHTML = '';
    columns(m);
  }
  function read() {
    const selected = [...$('Cols').children].filter((el) => el.querySelector('input').checked);
    return {
      transpose: $('Transpose').checked,
      skip: $('Skip').checked,
      headerRows: +$('Start').value - 1,
      header: +$('Header').value,
      units: +$('Units').value,
      x: +$('X').value,
      title: $('Title').value,
      xUnit: $('XUnit').value,
      value: $('Value').value,
      unit: $('Unit').value,
      second: $('Second').value,
      row: +$('Row').value,
      ys: selected.map((e) => +e.querySelector('input').value),
      names: selected.map((e) => e.children[1].value),
      groups: selected.map((e) => e.children[2].value.trim()),
    };
  }
  let baseCache = null;
  function compute(rows, m, s, trackChanges = false, cooperative = null) {
    D.check(
      [m.header, m.units, m.row].every((i) => Number.isInteger(i) && i >= 0 && i <= m.headerRows),
      '列名、单位和坐标行必须位于数据起始行之前',
    );
    D.check(
      [m.names, m.groups].every(
        (a) => Array.isArray(a) && a.length === m.ys.length && a.every((v) => typeof v === 'string'),
      ) && m.names.every((n) => n.trim()),
      '请检查序列名称与分组',
    );
    D.check(
      ['title', 'unit', 'value', 'xUnit', 'second'].every((k) => typeof m[k] === 'string') &&
        typeof m.transpose === 'boolean' &&
        typeof m.skip === 'boolean',
      '坐标描述无效',
    );
    D.check(
      m.names.length <= 4095 &&
        s.every(
          (t) =>
            typeof t?.time === 'string' &&
            typeof t.op === 'string' &&
            [t.a, t.b].every((v) => v == null || Number.isFinite(v)),
        ),
      '步骤参数或序列数无效',
    );
    const mapKey = JSON.stringify([m.transpose, m.skip, m.headerRows, m.header, m.units, m.row, m.x, m.ys, m.unit, m.xUnit, m.names]);
    let base, coords;
    if (baseCache && baseCache.rows === rows && baseCache.mapKey === mapKey) {
      base = baseCache.base;
      coords = baseCache.coords;
    } else {
      const r = D.orient(rows, m.transpose);
      D.check(
        r.every((row) => row.length <= 4096),
        '数据列数过多',
      );
      if (m.units)
        D.check(
          m.ys.every((j) => String(r[m.units - 1][j] ?? '') === m.unit) &&
            String(r[m.units - 1][m.x] ?? '') === m.xUnit,
          '单位行与所选数据单位不一致，请分开处理',
        );
      coords = m.row ? m.ys.map((j) => r[m.row - 1][j]) : m.names;
      D.check(
        coords.every((v) => String(v ?? '').trim()),
        '第二维坐标缺失',
      );
      base = D.parseBase(rows, m);
      baseCache = { rows, mapKey, base, coords };
    }
    if (cooperative && !trackChanges && base.x.length * base.Y.length >= 100000) {
      return queue.run(base,m,s).then(r=>({...r,coords}));
    }
    const options = { base, trackChanges, cache: stageCache, ...cooperative };
    const data = cooperative ? D.processCooperative(rows, m, s, options) : D.process(rows, m, s, options);
    return data?.then ? data.then(r => ({ ...r, coords })) : { ...data, coords };
  }
  // The full range follows each sheet until the user sets explicit bounds.
  // Avoid a redundant crop step that would truncate wider sheets during batch export.
  let autoFullRange = true;
  // A validated result is bound to the exact rows, mapping and steps passed to start.
  function precompute(rows, m, s) {
    const start = performance.now();
    const data = compute(rows, m, s);
    return {data, duration:performance.now() - start};
  }
  function start(b, m = null, s = [], index = 0, fullRange = true, prepared = null) {
    if (!m)
      D.check(
        b.sheets[index].rows.some((r) => r.length >= 2),
        '没有可用的数据列',
      );
    D.check(
      b.sheets[index].rows.every((r) => r.length <= 4096) || m?.transpose,
      '数据超出 4096 列，先在源文件中转置',
    );
    bindCrop(null);
    book = b;
    state.loading = null;
    state.projectId = crypto.randomUUID();
    autoFullRange = fullRange;
    state.fileName = b.fileName;
    $('Mode').value = b.origin?.mode || 'none';
    $('Angles').checked = false;
    $('Position').value = '';
    $('Body').classList.remove('compact');
    $('Collapse').hidden = false;
    $('Collapse').textContent = '参数';
    $('Empty').hidden = true;
    $('Body').hidden = false;
    $('WorkActions').hidden = false;
    $('Mapping').open = !m;
    $('SourceTitle').textContent = b.fileName;
    $('Name').title = b.fileName;
    $('Name').textContent =
      b.fileName + (b.demo ? ' · 模拟示例' : b.origin ? ' · 来自 Raman / PL' : '');
    $('Sheet').innerHTML = b.sheets.map((t, i) => opt(i, t.name)).join('');
    activeSheetIndex = index;
    $('Sheet').selectedIndex = index;
    batchSelection = null;
    state.rawRows = sheet().rows;
    mapping = null;
    result = null;
    steps = [];
    undo = [];
    redo = [];
    pins = [];
    renderSteps();
    renderGroupBar();
    recipes.notify();
    loadMap(m);
    if (m) {
      apply(m, s, prepared);
    } else {
      // Auto-apply clean numeric-X datasets immediately (v8.0-style instant visualization).
      // Fall back to mapping drawer if manual column selection is needed (e.g. non-numeric col 0).
      try {
        apply(read(), []);
      } catch {
        $('Mapping').open = true;
      }
    }
    renderGroupBar();
  }
  function apply(m, s, prepared = null) {
    const {data:next, duration} = prepared ?? precompute(sheet().rows, m, s);
    lastDuration = duration;
    $('ComputeStatus').hidden = true;
    queue.stop();
    ++calculationId;
    pendingSteps = null;
    calculating = false;
    previewRaw = false;
    root.removeAttribute('data-preview');
    root.removeAttribute('aria-busy');
    state.rawRows = sheet().rows;
    mapping = m;
    result = next;
    $('Angles').checked =
      !!m.row && /^angle_deg$/i.test(String(D.orient(sheet().rows, m.transpose)[m.row - 1][m.x]));
    $('Position').value = next.x[0];
    steps = s;
    undo = [];
    redo = [];
    pins = [];
    dirty = false;
    $('Series').innerHTML = m.names.map((n, i) => opt(i, i + 1 + ' · ' + n)).join('');
    locked = false;
    $('Lock').textContent = '锁定缩放';
    $('View').value = m.ys.length > 1 ? (m.row || m.ys.length > 6 ? 'heat' : 'multi') : 'curve';
    try {
      const pref = localStorage.getItem('pv10.data.view');
      if (['multi', 'heat', 'resid'].includes(pref))
        $('View').value = pref;
    } catch {}
    $('Mapping').open = false;
    mobile();
    refresh();
    recipes.notify();
  }

  /* ── Quick Spectral Pipeline Sync & Apply ── */
  const isOutOp = (op) => op === 'hampel' || op.startsWith('out_');
  const isBgOp = (op) => op === 'baseline' || op.startsWith('bg_');
  const isSmoothOp = (op) => op === 'smooth' || op.startsWith('sm_');

  function updateQuickAlgoUI(prefix, op, curA, curB) {
    const paramsEl = $(prefix + 'Params');
    const hintEl = $(prefix + 'Hint');
    const aEl = $(prefix + 'A');
    const bEl = $(prefix + 'B');
    const aLbl = $(prefix + 'ALbl');
    const bLbl = $(prefix + 'BLbl');
    const chips = prefix === 'QSmooth' ? $('QSmoothChips') : null;
    clearErrors([aEl, bEl]);
    if (op === 'off' || op === 'baseline') {
      paramsEl.hidden = true;
      if (chips) chips.hidden = true;
      hintEl.hidden = op !== 'baseline';
      if (op === 'baseline') hintEl.textContent = '连接首尾两端点作直线扣背景。';
      return;
    }
    if (op === 'smooth') {
      paramsEl.hidden = false;
      aEl.parentElement.hidden = false;
      bEl.parentElement.hidden = true;
      aLbl.textContent = '奇数窗口（点）';
      if (document.activeElement !== aEl) aEl.value = Number.isFinite(curA) ? curA : 7;
      hintEl.hidden = false;
      hintEl.textContent = '等间距滑动均值平滑，窗口须为奇数。';
      if (chips) chips.hidden = false;
      return;
    }
    const algo = D.algorithms[op];
    if (!algo) {
      paramsEl.hidden = true;
      hintEl.hidden = true;
      if (chips) chips.hidden = true;
      return;
    }
    paramsEl.hidden = false;
    aEl.parentElement.hidden = !algo.p1;
    bEl.parentElement.hidden = !algo.p2;
    if (algo.p1) {
      aLbl.textContent = algo.p1.lbl;
      if (document.activeElement !== aEl) aEl.value = Number.isFinite(curA) ? curA : algo.p1.def;
    }
    if (algo.p2) {
      bLbl.textContent = algo.p2.lbl;
      if (document.activeElement !== bEl) bEl.value = Number.isFinite(curB) ? curB : algo.p2.def;
    }
    hintEl.hidden = !algo.hint;
    hintEl.textContent = algo.hint || '';
    if (chips) chips.hidden = false;
  }

  function syncQuickControls() {
    for (const el of root.querySelectorAll('[data-editing]')) el.removeAttribute('data-editing');
    clearErrors([$('QCropMin'), $('QCropMax'), $('QOutPasses')]);
    const enabledSteps = steps.filter((s) => s.enabled);
    const cropStep = enabledSteps.find((s) => s.op === 'crop');
    const hStep = [...enabledSteps].reverse().find((s) => isOutOp(s.op));
    const bgStep = [...enabledSteps].reverse().find((s) => isBgOp(s.op));
    const smStep = [...enabledSteps].reverse().find((s) => isSmoothOp(s.op));

    $('QCrop').checked = !!cropStep || (autoFullRange && !steps.some(s => s.op === 'crop'));
    const minEl = $('QCropMin'),
      maxEl = $('QCropMax');
    if (cropStep) {
      if (document.activeElement !== minEl) minEl.value = cropStep.a;
      if (document.activeElement !== maxEl) maxEl.value = cropStep.b;
    } else if (result?.original?.x?.length) {
      const q = D.stats(result.original.x);
      if (document.activeElement !== minEl) minEl.value = roundOutward(q.min, -1);
      if (document.activeElement !== maxEl) maxEl.value = roundOutward(q.max, 1);
    }
    $('QCropVal').textContent = cropStep ? num(cropStep.a) + ' ~ ' + num(cropStep.b) : '全范围';
    $('QCropVal').className = 'dw-badge ' + ($('QCrop').checked ? 'active' : '');

    const outMode = hStep ? (hStep.op === 'hampel' ? 'out_movmedian' : hStep.op) : 'off';
    $('QOutMode').value = outMode;
    $('QOutBody').hidden = outMode === 'off';
    updateQuickAlgoUI('QOut', outMode, hStep?.a, hStep?.op === 'hampel' ? 3 : hStep?.b);
    if (hStep) {
      if (document.activeElement !== $('QOutPasses')) $('QOutPasses').value = hStep.passes || 1;
      $('QOutFill').value = hStep.fill || 'pchip';
    }
    $('QOutExtra').hidden = outMode === 'off';
    $('QDespikeVal').textContent = hStep ? D.ops[hStep.op].replace(/^去尖峰 · /, '') : '关闭';
    $('QDespikeVal').className = 'dw-badge ' + (hStep ? 'active' : '');

    $('QBgMode').value = bgStep ? bgStep.op : 'off';
    updateQuickAlgoUI('QBg', $('QBgMode').value, bgStep?.a, bgStep?.b);
    $('ShowBaselineRow').hidden = !bgStep;
    $('QBgVal').textContent = bgStep ? D.ops[bgStep.op].replace(/^扣背景 · /, '') : '关闭';
    $('QBgVal').className = 'dw-badge ' + (bgStep ? 'active' : '');

    $('QSmoothMode').value = smStep ? smStep.op : 'off';
    updateQuickAlgoUI('QSmooth', $('QSmoothMode').value, smStep?.a, smStep?.b);
    $('QSmoothVal').textContent = smStep ? D.ops[smStep.op].replace(/^平滑 · /, '') : '关闭';
    $('QSmoothVal').className = 'dw-badge ' + (smStep ? 'active' : '');

    const activeNames = [];
    if (cropStep) activeNames.push('裁剪');
    if (hStep) activeNames.push('去尖峰');
    if (bgStep) activeNames.push('扣背景');
    if (smStep) activeNames.push('平滑');
    const badge = $('QuickBadge');
    badge.textContent = enabledSteps.length > activeNames.length ? '已启用 ' + enabledSteps.length + ' 步' : activeNames.length ? activeNames.join(' · ') : '原始数据';
    badge.className = 'dw-badge ' + (enabledSteps.length ? 'active' : '');

    const countBadge = $('StepCountBadge');
    if (countBadge) {
      countBadge.textContent = enabledSteps.length + ' 步';
      countBadge.className = 'dw-badge ' + (enabledSteps.length ? 'active' : '');
    }
  }

  function upsertQuickStep(kind, nextStep, fullRange = autoFullRange, fromRaman = false) {
    D.check(!dirty, '请先应用映射');
    if (nextStep) validateStepInputs(nextStep, kind === 'crop' ? ['QCropMin', 'QCropMax'] :
      kind === 'hampel' ? ['QOutA', 'QOutB'] : kind === 'bg' ? ['QBgA', 'QBgB'] : ['QSmoothA', 'QSmoothB']);
    const next = structuredClone(pendingSteps || steps);
    const match =
      kind === 'crop'
        ? (s) => s.op === 'crop'
        : kind === 'hampel'
          ? (s) => isOutOp(s.op)
          : kind === 'bg'
            ? (s) => isBgOp(s.op)
            : (s) => isSmoothOp(s.op);
    // Match the exact enabled step shown by syncQuickControls, including repeated operations.
    const visible = s => s.enabled && match(s);
    const idx = kind === 'crop' ? next.findIndex(visible) : next.findLastIndex(visible);
    if (!nextStep) {
      if (idx >= 0) next.splice(idx, 1);
      else if (fullRange === autoFullRange) return;
    } else if (idx >= 0) {
      next[idx] = { ...nextStep, enabled: true, time: new Date().toISOString() };
    } else {
      const entry = { ...nextStep, enabled: true, time: new Date().toISOString() };
      if (kind === 'crop') {
        next.unshift(entry);
      } else if (kind === 'hampel') {
        const bgIdx = next.findIndex((s) => isBgOp(s.op) || isSmoothOp(s.op));
        if (bgIdx >= 0) next.splice(bgIdx, 0, entry);
        else next.push(entry);
      } else if (kind === 'bg') {
        const smIdx = next.findIndex((s) => isSmoothOp(s.op));
        if (smIdx >= 0) next.splice(smIdx, 0, entry);
        else next.push(entry);
      } else {
        next.push(entry);
      }
    }
    return change(next, 'edit', fullRange, fromRaman);
  }
  function clearErrors(fields) {
    for (const el of fields) {
      el.setCustomValidity('');
      el.removeAttribute('aria-invalid');
      el.title = '';
      const msg = document.getElementById(el.id + 'Error');
      if (msg) msg.hidden = true;
    }
  }
  function validateStepInputs(s, ids) {
    const algo = D.algorithms[s.op], length = result?.x.length || Infinity;
    let error = '';
    for (let i = 0; i < 2; i++) {
      const el = $(ids[i]), p = algo?.[i ? 'p2' : 'p1'], v = s[i ? 'b' : 'a'];
      let message = '';
      if (p) {
        let max = p.max;
        if (i === 0 && algo.window) max = Math.min(max, length);
        if (i === 0 && ['snip', 'rollingball', 'linear'].includes(algo.mode)) max = Math.min(max, Math.floor(length / 2));
        if (i === 0 && ['poly', 'imodpoly', 'modpoly'].includes(algo.mode)) max = Math.min(max, length - 1);
        if (!Number.isFinite(v) || v < p.min || v > max || (p.int && !Number.isInteger(v)) ||
          (i === 0 && algo.window && v % 2 !== 1))
          message = '允许范围：' + p.min + '–' + max + (algo.window && i === 0 ? '，奇数窗口' : p.int ? '，整数' : '');
        if (i === 1 && ['sgolay', 'medsg'].includes(algo.mode) && v >= s.a) message = '阶数须小于窗口';
      } else if (s.op === 'crop' && (!Number.isFinite(v) || s.a >= s.b)) message = '允许范围：有限且起点小于终点';
      else if (i === 0 && ['hampel', 'smooth'].includes(s.op) &&
        (!Number.isInteger(v) || v < 3 || v > Math.min(501, length) || v % 2 !== 1)) message = '允许范围：3–' + Math.min(501, length) + '，奇数窗口';
      el.setCustomValidity(message);
      el.setAttribute('aria-invalid', String(!!message));
      el.title = message;
      const hintId = el.id + 'Error';
      let hint = document.getElementById(hintId);
      if (!hint) { hint = document.createElement('small'); hint.id = hintId; hint.className = 'dw-field-error'; el.after(hint); el.setAttribute('aria-describedby', hintId); }
      hint.textContent = message;
      hint.hidden = !message;
      error ||= message;
    }
    sync();
    D.check(!error, error);
  }

  // A source row retains its identity through cropping and sorting, even with duplicate X.
  const marksCache = new WeakMap();
  function spikeMarks(r, m) {
    if (marksCache.has(r)) return marksCache.get(r);
    const byColumn = m.ys.map(() => new Map());
    const columns = new Map(m.ys.map((c, i) => [c + 1, i]));
    const rawIndex = new Map(r.original.ids.map((id, i) => [id, i]));
    const retained = new Set(r.ids);
    const hasSourceRows = r.ids.every(Number.isInteger);
    for (const [, op, id, col, x, before, after] of r.changes) {
      if (!isOutOp(op) || !columns.has(col) || (hasSourceRows && !retained.has(id))) continue;
      const j = columns.get(col), i = rawIndex.get(id);
      if (i === undefined || r.original.x[i] !== x || !Number.isFinite(r.original.Y[j][i])) continue;
      byColumn[j].set(id, { x, y: r.original.Y[j][i], before, after, op });
    }
    const total = byColumn.reduce((n, col) => n + col.size, 0);
    const marks = { byColumn, total };
    marksCache.set(r, marks);
    return marks;
  }
  function refresh() {
    root.querySelectorAll('[data-editing]').forEach(el => el.removeAttribute('data-editing'));
    clearErrors([...root.querySelectorAll('input[aria-invalid="true"]')]);
    $('Pin').textContent = '固定对比';
    analysis = null;
    mobile();
    if ($('View').value === 'resid' && (result.unit !== mapping.unit ||
      result.x.length !== result.original.x.length || !result.x.every((v, i) => v === result.original.x[i]))) $('View').value = 'curve';
    const r = result;
    const marks = spikeMarks(r, mapping);
    Array.from($('Series').options).forEach((o, i) => {
      o.textContent = (i + 1) + ' · ' + mapping.names[i] + (marks.byColumn[i].size ? ' (异常 ' + marks.byColumn[i].size + ')' : '');
    });
    $('Metrics').className = '';
    $('Metrics').innerHTML = [
      ['维度', r.x.length + '×' + r.Y.length],
      ['有效点', r.stats.reduce((n, s) => n + s.n, 0)],
      ['有效比例', (100 * r.stats.reduce((n, s) => n + s.n, 0) / (r.x.length * r.Y.length)).toFixed(2) + '%'],
      ['已修复异常点', marks.total],
      ['步骤', steps.filter((s) => s.enabled).length],
      ['本次计算', lastDuration === null ? '—' : lastDuration.toFixed(1) + ' ms'],
    ]
      .map(([k, v]) => '<div class="dw-kpi"><span>' + k + '</span><b>' + v + '</b></div>')
      .join('');
    const activeCount = activeIssues(r).length;
    $('Quality').classList.toggle('warn', activeCount > 0);
    $('ResultsMenu').classList.toggle('warn', activeCount > 0);
    $('Quality').textContent = '数据质量';
    $('ResultsMenu').querySelector('summary').title = activeCount ? '数据质量有 ' + activeCount + ' 项提示' : '查看原始表、质量、统计与积分';
    renderSteps();
    syncQuickControls();
    sync();
    plot();
  }
  let pendingSteps = null;
  function change(next, mode = 'edit', fullRange = autoFullRange, fromRaman = false, prepared = null) {
    $('ComputeStatus').hidden = true;
    queue.invalidate();
    const id = ++calculationId, started = performance.now(), rows = sheet().rows, m = mapping;
    const cancelled = () => id !== calculationId || dirty || sheet().rows !== rows || mapping !== m;
    const timer = setTimeout(() => {
      if (!cancelled() && calculating) {
        $('ComputeStatus').hidden = false;
        const abort=document.createElement('button');
        abort.textContent='取消计算';
        abort.onclick=()=>{
          if(cancelled())return;
          queue.stop();
          ++calculationId;
          calculating=false;
          pendingSteps=null;
          $('ComputeStatus').hidden=true;
          root.removeAttribute('aria-busy');
          syncQuickControls();
          sync();
          note('已取消计算，保留上次结果');
        };
        $('ComputeStatus').replaceChildren('处理中… ',abort);
      }
    }, 80);
    const finish = data => {
      if (cancelled()) return;
      const previousCrop = cropRange(steps);
      if (mode === 'undo') {
        redo.push({ steps, autoFullRange });
        undo.pop();
      } else {
        undo.push({ steps, autoFullRange });
        if (undo.length > 50) undo.shift();
        if (mode === 'redo') redo.pop();
        else redo = [];
      }
      autoFullRange = fullRange;
      steps = next;
      result = data;
      lastDuration = prepared?.duration ?? performance.now() - started;
      calculating = false;
      $('ComputeStatus').hidden = true;
      root.removeAttribute('aria-busy');
      refresh();
      if (!fromRaman && cropLink && (multipleCrops() || !sameRange(previousCrop, cropRange(steps)))) pushCrop();
      recipes.put('matrix', {
        type: recipeType, version: PolarisFormats.recipeVersion, xUnit: m.xUnit, autoFullRange, steps: steps.map(recipeStep),
      });
    };
    const cleanup = () => {
      clearTimeout(timer);
      if (id === calculationId) {
        pendingSteps = null;
        calculating = false;
        $('ComputeStatus').hidden = true;
        root.removeAttribute('aria-busy');
        sync();
      }
    };
    try {
      const data = prepared?.data ?? compute(rows, m, next, false, { cancelled });
      if (data?.then) {
        pendingSteps = next;
        calculating = true;
        root.setAttribute('aria-busy', 'true');
        sync();
        return data.then(finish).catch(e => { if (!cancelled()) { note(e.message); syncQuickControls(); } }).finally(cleanup);
      }
      finish(data);
      cleanup();
    } catch (e) { cleanup(); throw e; }
  }
  function renderSteps() {
    $('Steps').innerHTML =
      steps
        .map(
          (s, i) =>
            '<div><input aria-label="启用" type="checkbox" ' +
            (s.enabled ? 'checked' : '') +
            '><button title="点击编辑此步参数">' +
            (i + 1) +
            ' · ' +
            D.ops[s.op] +
            ' ' +
            [s.a, s.b].filter(Number.isFinite).join(' – ') +
            '</button><button aria-label="上移">↑</button><button aria-label="下移">↓</button><button aria-label="删除">×</button></div>',
        )
        .join('') || '<p>当前为原始数据，未添加处理步骤</p>';
    [...$('Steps').children].forEach((el, i) => {
      if (!steps[i]) return;
      [...el.children].forEach(
        (b, k) =>
          (b.onclick = guard(() => {
            D.check(!dirty, '先应用映射');
            const next = structuredClone(steps),
              s = next[i];
            if (!k) s.enabled = !s.enabled;
            if (k === 1) {
              $('Op').value = s.op;
              hint();
              $('A').value = s.a;
              $('B').value = s.b;
              $('Add').textContent = '更新第 ' + (i + 1) + ' 步';
              $('Add').dataset.index = i;
              return;
            }
            if (k === 4) next.splice(i, 1);
            if (k === 2 || k === 3) {
              const j = i + (k === 2 ? -1 : 1);
              if (!next[j]) return;
              [next[i], next[j]] = [next[j], s];
            }
            try {
              change(next);
            } finally {
              renderSteps();
              syncQuickControls();
            }
          })),
      );
    });
    hint();
  }
  function hint() {
    clearErrors([$('A'), $('B')]);
    const op = $('Op').value,
      fieldName =
        op === 'crop'
          ? '起点'
          : op === 'resample'
            ? '步长'
            : op.startsWith('ref')
              ? '参考序号'
              : /smooth|hampel/.test(op)
                ? '奇数窗口'
                : /^(add|sub|mul|div)$/.test(op)
                  ? '常数'
                  : '';
    $('A').parentElement.hidden = !fieldName;
    $('B').parentElement.hidden = op !== 'crop';
    $('A').parentElement.firstChild.textContent = fieldName || '参数';
    $('Hint').textContent = op.startsWith('ref')
      ? '对所有选中列运算，包括参考列本身。'
      : op === 'hampel'
        ? '阈值 3 × 1.4826 MAD，边缘保持原值。'
        : op === 'merge'
          ? '同一 X 的全部有效值取平均，往返扫描会合并。'
          : op === 'resample'
            ? '按原方向线性插值，不外推。'
            : '';
    const algo = D.algorithms[op];
    if (algo) {
      for (const [id, p] of [
        ['A', algo.p1],
        ['B', algo.p2],
      ]) {
        $(id).parentElement.hidden = !p;
        if (p) {
          $(id).parentElement.firstChild.textContent = p.lbl;
          $(id).value = p.def;
        }
      }
      $('Hint').textContent = algo.hint;
    } else $('B').parentElement.firstChild.textContent = '终点';
    $('Add').textContent = '＋ 添加步骤';
    delete $('Add').dataset.index;
  }
  function axisLabel(t, u) {
    return t + (u ? ' (' + u + ')' : '');
  }
  const xTitle = () => axisLabel(mapping.title, mapping.xUnit);
  function plot() {
    if (dirty) return;
    $('Visual').hidden = false;
    $('Table').hidden = true;
    $('Table').replaceChildren();
    mark('Plot');
    syncViewPills();
    syncWeakUI();
    $('Collapse').hidden = false;
    updateSwatch();
    renderPinnedBar();
    const el = $('Chart');
    const narrow = el.clientWidth < 600;
    if (!chart) {
      chart = echarts.init(el);
      new ResizeObserver(() => {
        if (el.clientWidth) {
          if (el.clientWidth !== chart.plotWidth && !dirty && !$('Visual').hidden) {
            plot();
            return;
          }
          chart.resize();
          $('Split').style.top = el.offsetTop + (el.clientHeight * split) / 100 + 'px';
        }
      }).observe(el);
      chart.on('click', ev => {
        if (dirty || ev.seriesName !== '异常点 · 原始') return;
        const col = $('Series').selectedIndex;
        const point = [...spikeMarks(result,mapping).byColumn[col].values()].find(p => p.x === ev.value[0] && p.y === ev.value[1]);
        if (!point) return;
        $('Position').value = point.x;
        note(D.ops[point.op] + ' · X ' + num(point.x) + ' · 原始 ' + num(point.y) +
          ' · 修复 ' + num(point.before) + ' → ' + num(point.after));
      });
      const zr = chart.getZr();
      zr.on('click', (ev) => {
        if (dirty || !heatMeta) return;
        const pt = [ev.offsetX, ev.offsetY];
        for (let k = 0; k < 2; k++) {
          if (!chart.containPixel({ gridIndex: k }, pt)) continue;
          const coord = chart.convertFromPixel({ gridIndex: k }, pt);
          if (!coord) continue;
          const part = heatMeta.parts[k];
          const ci = Math.max(0, Math.min(part.x.length - 1, Math.round(coord[0])));
          const ri = Math.max(0, Math.min(part.Y.length - 1, Math.round(coord[1])));
          $('Position').value = part.x[ci];
          $('Series').selectedIndex = ri;
           const point = heatMeta.marks?.[ri].get(part.ids[ci]);
          plot();
          if (point) note(D.ops[point.op] + ' · ' + mapping.names[ri] + ' · X ' + num(point.x) +
            ' · 原始 ' + num(point.y) + ' · 修复 ' + num(point.before) + ' → ' + num(point.after));
          return;
        }
      });
      zr.on('mousemove', (ev) => {
        if (dirty || !heatMeta) return;
        const pt = [ev.offsetX, ev.offsetY];
        for (let k = 0; k < 2; k++) {
          if (!chart.containPixel({ gridIndex: k }, pt)) continue;
          const coord = chart.convertFromPixel({ gridIndex: k }, pt);
          if (!coord) continue;
          const part = heatMeta.parts[k];
          const ci = Math.max(0, Math.min(part.x.length - 1, Math.round(coord[0])));
          const ri = Math.max(0, Math.min(part.Y.length - 1, Math.round(coord[1])));
          const xVal = part.x[ci];
          const yCoord = heatMeta.coords[ri];
          const vVal = part.Y[ri]?.[ci];
          let extra = '';
          if (heatMeta.same) {
            const otherV = heatMeta.parts[1 - k].Y[ri]?.[ci];
            extra = (k === 0 ? ' · 处理后 ' : ' · 原始 ') + num(otherV);
          }
          const mark = heatMeta.marks?.[ri].get(part.ids[ci]);
          if (mark) extra += ' · ' + D.ops[mark.op] + ' ' + num(mark.before) + ' → ' + num(mark.after);
          $('Read').textContent =
            (k === 0 ? '[原始] ' : '[处理后] ') +
            xTitle() +
            ' = ' +
            num(xVal) +
            ' · ' +
            mapping.second +
            ' = ' +
            yCoord +
            ' · 强度 = ' +
            num(vVal) +
            extra;
          return;
        }
        $('Read').textContent = defaultReadText;
      });
      zr.on('globalout', () => {
        if (heatMeta) $('Read').textContent = defaultReadText;
      });
      el.ondblclick = () => {
        locked = false;
        boxZoomOn = false;
        lastPlotXKey = '';
        $('Lock').textContent = '锁定缩放';
        $('BoxZoom').setAttribute('aria-pressed', 'false');
        plot();
      };
      el.addEventListener(
        'wheel',
        (e) => {
          if (locked || !chart.getOption()?.dataZoom?.length) return;
          e.preventDefault();
          e.stopPropagation();
          const box = el.getBoundingClientRect(),
            isHeat = ['heat', 'profile'].includes($('View').value);
          const overMap = isHeat && e.clientY - box.top < (box.height * split) / 100;
          const grid = chart
            .getModel()
            .getComponent('grid', overMap ? +(e.clientX - box.left > box.width / 2) : isHeat ? 2 : 0)
            .coordinateSystem.getRect();
          const rx = (e.clientX - box.left - grid.x) / grid.width,
            ry = 1 - (e.clientY - box.top - grid.y) / grid.height;
          const batch = [];
          chart.getOption().dataZoom.forEach((z, i) => {
            if (i >= 2 !== overMap || (i % 2 === 0 && e.shiftKey) || (i % 2 === 1 && e.altKey)) return;
            const pivot = Math.max(0, Math.min(1, i % 2 ? ry : rx)),
              width = z.end - z.start;
            const next = Math.max(0.01, Math.min(100, width * (e.deltaY > 0 ? 1.22 : 0.82)));
            const start = Math.max(0, Math.min(100 - next, z.start + (width - next) * pivot));
            batch.push({ dataZoomIndex: i, start, end: start + next });
          });
          chart.dispatchAction({ type: 'dataZoom', batch });
        },
        { passive: false, capture: true },
      );
    }
    let r = result;
    if (previewRaw) {
      if (!previewCache.has(result)) previewCache.set(result, {
        ...result, ...result.original, unit: mapping.unit, baseline: null,
        stats: result.original.Y.map(D.stats),
      });
      r = previewCache.get(result);
    }
    const j = $('Series').selectedIndex,
      view = previewRaw && $('View').value === 'resid' ? 'curve' : $('View').value,
      profile = view === 'profile',
      heat = view === 'heat' || profile;
    $('PaletteControl').hidden = !heat;
    const style = getComputedStyle(root),
      ink = style.color,
      paper = getComputedStyle($('Stage')).backgroundColor;
    const dark = document.documentElement.dataset.theme === 'dark',
      blue = dark ? '#79adff' : '#2459d6',
      grey = dark ? '#c3cedc' : '#59697b';
    const fontSize = +$('Font').value,
      width = +$('Width').value;
    const useNonlinear = weakPeak && (weakMode === 'log' || weakMode === 'sqrt');
    const option = {
      backgroundColor: paper,
      animation: false,
      textStyle: { color: ink, fontSize },
      tooltip: {
        trigger: 'axis',
        renderMode: 'richText',
        confine: true,
        ...(useNonlinear
          ? {
              formatter: (params) => {
                const arr = Array.isArray(params) ? params : [params];
                if (!arr.length) return '';
                const head = arr[0].axisValueLabel ?? (Array.isArray(arr[0].value) ? num(arr[0].value[0]) : '');
                const lines = arr.map((p) => {
                  const rawV = Array.isArray(p.value) && p.value.length >= 3 ? p.value[2] : p.value?.[1];
                  return p.seriesName + ': ' + num(rawV);
                });
                return head + '\n' + lines.join('\n');
              },
            }
          : {}),
      },
      legend: { show: $('Legend').checked, type: 'scroll', top: 3, textStyle: { color: ink } },
      toolbox: {
        show: false,
        feature: { dataZoom: { yAxisIndex: 'all', xAxisIndex: 'all' } },
      },
      grid: [],
      xAxis: [],
      yAxis: [],
      series: [],
    };
    function axes(left, right, top, bottom, name) {
      const gridIndex = option.grid.length;
      option.grid.push({ left, right, top, bottom, containLabel: true });
      const base = {
        gridIndex,
        type: 'value',
        scale: true,
        splitNumber: +$('Ticks').value,
        axisLabel: { color: ink, fontSize, hideOverlap: true },
        splitLine: { lineStyle: { color: dark ? '#2b394c' : '#e6edf5' } },
      };
      option.xAxis.push({ ...base, name: xTitle(), nameLocation: 'center', nameGap: 26 });
      option.yAxis.push({ ...base, name, nameTextStyle: { align: 'left' } });
      return gridIndex;
    }
    const pair = (x, y) => x.map((v, i) => [v, Number.isFinite(y[i]) ? y[i] : null]);
    const plottedYArrays = [];
    let idx = 0;
    function line(name, x, y, color, dash = 'solid') {
      plottedYArrays.push(y);
      option.series.push({
        name,
        type: 'line',
        showSymbol: x.length < 3,
        connectNulls: false,
        xAxisIndex: idx,
        yAxisIndex: idx,
        lineStyle: { width, type: dash },
        itemStyle: { color },
        data: pair(x, y),
        _rawX: x,
        _rawY: y,
      });
    }
    const coordinate = mapping.row ? ' · ' + r.coords[j] + ($('Angles').checked ? '°' : '') : '';
    $('Selection').textContent = (view === 'curve' && r.Y.length > 1 ? '当前列 · ' : '') + (book.sheets.length > 1 ? sheet().name + ' · ' : '') +
      '第 ' + (j + 1) + '/' + r.Y.length + ' 列' + coordinate;
    $('Series').title = $('Selection').textContent + ' · ' + mapping.names[j];
    $('Pin').textContent = pins.includes(j) ? '取消固定' : '固定对比';
    const label = axisLabel(mapping.value, r.unit),
      raw = r.original;
    const same = r.x.length === raw.x.length && r.x.every((v, i) => raw.x[i] === v) && r.unit === mapping.unit;
    // Slice raw matrix to match the processed X interval so both heatmaps share the exact same X & Z scale for comparison
    let rawView = raw;
    const croppedMemo = cropViewCache.get(raw.Y);
    if (croppedMemo?.x === r.x) rawView = croppedMemo.view;
    else if (r.x.length < raw.x.length && r.x.length >= 2) {
      const xLo = Math.min(r.x[0], r.x.at(-1)),
        xHi = Math.max(r.x[0], r.x.at(-1));
      const keepIdx = [];
      for (let i = 0; i < raw.x.length; i++) {
        if (raw.x[i] >= xLo && raw.x[i] <= xHi) keepIdx.push(i);
      }
      if (keepIdx.length >= 2) {
        rawView = {
          ids: keepIdx.map((i) => raw.ids[i]),
          x: keepIdx.map((i) => raw.x[i]),
          Y: raw.Y.map((y) => keepIdx.map((i) => y[i])),
        };
      }
      cropViewCache.set(raw.Y, { x: r.x, view: rawView });
    }
    const marks = spikeMarks(result, mapping);
    const showMarks = !previewRaw && $('ShowOutliers').checked && marks.total > 0;
    $('MarkCount').textContent = '本列 ' + marks.byColumn[j].size;
    $('MarkCount').hidden = marks.byColumn[j].size === 0;
    const alignedHeat =
      rawView.x.length === r.x.length && rawView.x.every((v, i) => v === r.x[i]) && r.unit === mapping.unit;
    heatMeta = null;
    if (heat) {
      const paletteName = $('Palette').value;
      const colors = COLORMAPS[paletteName] || COLORMAPS.viridis;
      const ranges = [rawView.Y, r.Y].map((Y) => {
        if (rangeCache.has(Y)) return rangeCache.get(Y);
        let min = Infinity,
          max = -Infinity;
        for (const y of Y)
          for (const v of y)
            if (Number.isFinite(v)) {
              min = Math.min(min, v);
              max = Math.max(max, v);
            }
        const bounds = min === Infinity ? [0, 1] : [min, max];
        rangeCache.set(Y, bounds);
        return bounds;
      });
      if (mapping.unit === r.unit)
        ranges.fill([Math.min(...ranges.map((v) => v[0])), Math.max(...ranges.map((v) => v[1]))]);
      const scales = [];
      const gutter = narrow ? 45 : 68;
      const scaleLabel = value => {
        const short = String(Number(value.toPrecision(narrow ? 2 : 4)));
        return short.length <= (narrow ? 5 : 8) ? short : value.toExponential(narrow ? 0 : 1).replace('e+', 'e');
      };
      option.title = [];
      heatMeta = { parts: [rawView, r], coords: r.coords, same: alignedHeat, marks: showMarks ? marks.byColumn : null };
      [rawView, r].forEach((part, k) => {
        const h = axes(k ? '51%' : '1%', k ? gutter : el.clientWidth / 2 + gutter, narrow ? 32 : 48, 100 - split + '%', '');
        const nx = part.x.length,
          ny = part.Y.length;
        const [min, max] = ranges[k];
        let vMin = min,
          vMax = max;
        if (weakPeak) {
          if (weakMode === 'clip') {
            [vMin, vMax] = percentileBounds(part.Y, 0.02, 0.95);
          } else if (weakMode === 'cap') {
            vMax = min + (max - min) * (weakCap / 100);
          } else if (useNonlinear) {
            vMin = 0;
            vMax = mapWeakVal(max, min, weakMode);
          }
        }
        const bitmap = buildHeatmapCanvas(part, vMin, vMax, min, useNonlinear, weakMode, paletteName);
        const modeTag = weakPeak
          ? weakMode === 'log'
            ? ' · Log 弱峰'
            : weakMode === 'sqrt'
              ? ' · Sqrt 弱峰'
              : weakMode === 'clip'
                ? ' · 2–95% 裁切'
                : ' · 上限 ' + weakCap + '%'
          : '';
        option.title.push({
          left: k ? '52%' : '2%',
          top: 2,
          text:
            (k && !previewRaw ? '处理后矩阵' : '原始矩阵') +
            (narrow ? '' : ((k ? r.unit : mapping.unit) ? ' · ' + (k ? r.unit : mapping.unit) : '') + modeTag),
          textStyle: { color: ink, fontSize: 12, fontWeight: 600, width: el.clientWidth * 0.44, overflow: 'truncate' },
        });
        Object.assign(option.xAxis[h], {
          type: 'category',
          data: part.x.map(String),
          name: narrow ? '' : xTitle(),
          axisLabel: {
            fontSize: 11,
            hideOverlap: true,
            interval: Math.max(0, Math.floor(nx / (narrow ? 3 : 7))),
            formatter: (v) => Number(Number(v).toPrecision(4)).toString(),
          },
        });
        Object.assign(option.yAxis[h], {
          type: 'category',
          data: r.coords.map(String),
          name: narrow ? '' : mapping.second,
          nameGap: 6,
          axisLabel: {
            fontSize: 11,
            interval: 'auto',
            width: narrow ? 45 : 90,
            overflow: 'truncate',
            hideOverlap: true,
            color: ink,
          },
        });
        option.series.push({
          type: 'custom',
          silent: true,
          clip: true,
          animation: false,
          xAxisIndex: h,
          yAxisIndex: h,
          data: [0],
          renderItem: (_params, api) => {
            const cell = api.size([1, 1]);
            const tl = api.coord([0, ny - 1]);
            const br = api.coord([nx - 1, 0]);
            return {
              type: 'group',
              children: [{
                type: 'image',
                silent: true,
                style: {
                  image: bitmap,
                  x: tl[0] - cell[0] / 2,
                  y: tl[1] - cell[1] / 2,
                  width: Math.max(1, br[0] - tl[0] + cell[0]),
                  height: Math.max(1, br[1] - tl[1] + cell[1]),
                },
              }, ...[true, false].map(outline => {
                const y = api.coord([0, j])[1];
                const { x, width } = _params.coordSys;
                return {
                  type: 'line', silent: true,
                  shape: { x1: x, x2: x + width, y1: y, y2: y },
                  style: { stroke: outline ? 'rgba(15,23,42,0.65)' : '#fff',
                    lineWidth: outline ? 3 : 1.5, lineDash: [6, 4] },
                };
              })],
            };
          },
        });
        // Draw outside the clipped bitmap, using the actual grid bounds after zoom and resize.
        const gradient = new echarts.graphic.LinearGradient(0, 1, 0, 0,
          colors.map((color, i) => ({ offset: i / (colors.length - 1), color })));
        scales.push({
          id: 'intensity-scale-' + k, type: 'custom', silent: true, clip: false,
          xAxisIndex: h, yAxisIndex: h, data: [0], tooltip: { show: false },
          renderItem: ({ coordSys: grid }) => {
            const x = grid.x + grid.width + 6, y = grid.y, width = narrow ? 6 : 10;
            const children = [{ type: 'rect', shape: { x, y, width, height: grid.height },
              style: { fill: vMax === vMin ? colors[0] : gradient } }];
            const ticks = vMax === vMin ? [0] : grid.height > 100 && !narrow ? [0, 0.5, 1] : [0, 1];
            for (const t of ticks) {
              const mapped = vMin + (vMax - vMin) * t;
              const value = !useNonlinear ? mapped : t === 1 ? max :
                min + (weakMode === 'log' ? 10 ** mapped - 1 : mapped ** 2);
              const py = y + (1 - t) * grid.height;
              children.push({ type: 'text', style: {
                text: scaleLabel(value), x: x + width + (narrow ? 2 : 5), y: py,
                verticalAlign: t === 1 ? 'top' : t === 0 ? 'bottom' : 'middle',
                fill: ink, font: (narrow ? '9px' : '11px') + ' sans-serif',
              } });
            }
            return { type: 'group', children };
          },
        });
      });
      // Keep the two heatmaps first for the profile cursor and hit testing.
      option.series.push(...scales);
      if (showMarks) {
        const indices = new Map(rawView.ids.map((id, i) => [id, i]));
        const data = [];
        marks.byColumn.forEach((col, row) => {
          for (const id of col.keys()) if (indices.has(id)) data.push([indices.get(id), row]);
        });
        if (data.length) option.series.push({
          name: '异常位置', type: 'scatter', data, xAxisIndex: 0, yAxisIndex: 0,
          silent: true, symbolSize: 5, z: 8, clip: true, tooltip: { show: false },
          itemStyle: { color: '#ef233c', borderColor: '#fff', borderWidth: 0.7, opacity: 0.95 },
        });
      }
      idx = axes('3%', '3%', split + 10 + '%', 32, narrow ? '' : label);
      option.legend.top = split + 2 + '%';
      if (narrow) option.legend.show = false;
      $('Split').style.top = el.offsetTop + (el.clientHeight * split) / 100 + 'px';
    } else idx = axes('3%', '3%', 52, 34, label);
    $('Split').hidden = !heat;
    if (heat && alignedHeat) {
      option.axisPointer = { link: [{ xAxisIndex: [0, 1] }, { yAxisIndex: [0, 1] }] };
      for (let i = 0; i < 2; i++) {
        option.xAxis[i].axisPointer = { show: true, type: 'line' };
        option.yAxis[i].axisPointer = { show: true, type: 'line' };
      }
    }
    if (profile) {
      const pos = $('Position').valueAsNumber;
      const coords = r.coords.map(D.num);
      if (!$('Angles').checked || !mapping.row || !coords.every(Number.isFinite) || !Number.isFinite(pos)) {
        $('View').value = 'heat';
        plot();
        note('请先在左侧勾选光学偏振角并填写切片 X');
        return;
      }
      const i = r.x.reduce((k, t, j) => (Math.abs(t - pos) < Math.abs(r.x[k] - pos) ? j : k), 0);
      const { min: lo, max: hi } = D.stats(r.x);
      if (pos < lo || pos > hi || r.x.filter((t) => t === r.x[i]).length !== 1) {
        $('View').value = 'heat';
        plot();
        note('切片 X 超出范围或对应多个采样点，请重新选择。');
        return;
      }
      const rawIndex = raw.x.indexOf(r.x[i]);
      Object.assign(option.xAxis[idx], { name: '光学角 (°)', min: 'dataMin', max: 'dataMax', splitNumber: 6 });
      if (rawIndex >= 0 && raw.x.lastIndexOf(r.x[i]) === rawIndex && mapping.unit === r.unit)
        line(
          '原始',
          coords,
          raw.Y.map((y) => y[rawIndex]),
          grey,
          'dashed',
        );
      line(
        (previewRaw ? '原始 · X = ' : '处理 · X = ') + num(r.x[i]),
        coords,
        r.Y.map((y) => y[i]),
        blue,
      );
      for (let k = 0; k < 2; k++) {
        const q = option.xAxis[k].data.indexOf(String(r.x[i]));
        if (q >= 0)
          option.series[k].markLine = {
            symbol: 'none',
            silent: true,
            label: { show: false },
            lineStyle: { color: '#fff', width: 1.5, type: 'dashed' },
            data: [{ xAxis: q }],
          };
      }
    } else if (view === 'resid') {
      if (!same) {
        $('View').value = 'curve';
        plot();
        throw Error('坐标或单位已变更，不能直接相减');
      }
      const y = r.Y[j].map((v, i) => raw.Y[j][i] - v);
      const bound = y.reduce((m, v) => (Number.isFinite(v) ? Math.max(m, Math.abs(v)) : m), 0) || 1;
      Object.assign(option.yAxis[idx], { min: -bound, max: bound });
      line('原始 − 处理', r.x, y, blue);
    } else {
      if (!previewRaw && mapping.unit === r.unit) {
        if (r.x.length < raw.x.length) {
          const xLo = Math.min(r.x[0], r.x.at(-1)),
            xHi = Math.max(r.x[0], r.x.at(-1));
          const rx = [],
            ry = [];
          for (let i = 0; i < raw.x.length; i++) {
            if (raw.x[i] >= xLo && raw.x[i] <= xHi) {
              rx.push(raw.x[i]);
              ry.push(raw.Y[j][i]);
            }
          }
          if (rx.length) line('原始', rx, ry, grey, 'dashed');
        } else {
          line('原始', raw.x, raw.Y[j], grey, 'dashed');
        }
      }
      if (mapping.unit === r.unit && r.baseline?.[j] && $('ShowBaseline').checked) {
        line('扣除基线', r.x, r.baseline[j], '#f59e0b', 'dashed');
      }
      line((previewRaw ? '原始 · ' : '处理 · ') + mapping.names[j], r.x, r.Y[j], blue);
      const others = view === 'multi' ? r.Y.map((_, i) => i).slice(0, 32) : pins;
      others.forEach((c, k) => {
        if (c !== j)
          line(c + 1 + ' · ' + mapping.names[c], r.x, r.Y[c], PIN_COLORS[k % 4], k % 2 ? 'dotted' : 'solid');
      });
      if (showMarks && mapping.unit === r.unit && marks.byColumn[j].size) {
        const visible = new Set(rawView.ids);
        const data = [];
        for (const [id, point] of marks.byColumn[j]) if (visible.has(id)) data.push([point.x, point.y]);
        if (data.length) option.series.push({
          name: '异常点 · 原始', type: 'scatter', data, xAxisIndex: idx, yAxisIndex: idx, z: 9, clip: true,
          symbol: 'path://M0 2L2 0L5 3L8 0L10 2L7 5L10 8L8 10L5 7L2 10L0 8L3 5Z',
          symbolSize: 10, itemStyle: { color: '#dc2626', opacity: 1, borderWidth: 0.6, borderColor: '#fff' },
        });
      }
      if (same && !previewRaw)
        for (const [pred, labelName, symbol, color] of [
          [(op) => op === 'linear', '线性补缺', 'triangle', '#159681'],
          [(op) => op === 'pchip', 'PCHIP 补缺', 'triangle', '#159681'],
        ]) {
          const data = r.changes
            .filter((c) => pred(c[1]) && c[3] === mapping.ys[j] + 1)
            .map((c) => [c[4], c[6]]);
          if (data.length)
            option.series.push({
              name: labelName + ' · 修正点',
              type: 'scatter',
              symbol,
              itemStyle: { color },
              data,
              xAxisIndex: idx,
              yAxisIndex: idx,
            });
        }
    }
    if (weakPeak && view !== 'resid' && plottedYArrays.length) {
      let yMin = Infinity,
        yMax = -Infinity;
      for (const arr of plottedYArrays) {
        for (const v of arr) {
          if (Number.isFinite(v)) {
            if (v < yMin) yMin = v;
            if (v > yMax) yMax = v;
          }
        }
      }
      if (Number.isFinite(yMin) && Number.isFinite(yMax) && yMax > yMin) {
        if (useNonlinear) {
          for (const s of option.series) {
            if (s.type === 'line' && s._rawX && s._rawY) {
              s.data = s._rawX.map((xv, k) => [xv, mapWeakVal(s._rawY[k], yMin, weakMode), s._rawY[k]]);
            } else if (s.type === 'scatter' && s.yAxisIndex === idx) {
              s.data = s.data.map(([xv, yv]) => [xv, mapWeakVal(yv, yMin, weakMode), yv]);
            }
          }
          option.yAxis[idx].name =
            (option.yAxis[idx].name ? option.yAxis[idx].name + ' ' : '') +
            (weakMode === 'log' ? '[Log10 弱峰]' : '[Sqrt 弱峰]');
        } else if (weakMode === 'clip') {
          const [lo, hi] = percentileBounds(plottedYArrays, 0.02, 0.95);
          option.yAxis[idx].min = lo;
          option.yAxis[idx].max = hi;
        } else if (weakMode === 'cap') {
          option.yAxis[idx].min = yMin;
          option.yAxis[idx].max = yMin + (yMax - yMin) * (weakCap / 100);
        }
      }
    }
    const curXKey = view + '|' + r.x.length + '|' + r.x[0] + '|' + r.x.at(-1);
    const keepZoom = locked || (curXKey === lastPlotXKey && chart.getOption()?.dataZoom?.length);
    const zoom = keepZoom ? chart.getOption()?.dataZoom : null;
    lastPlotXKey = curXKey;
    option.dataZoom = ['x', 'y'].map((a, i) => ({
      type: 'inside',
      [a + 'AxisIndex']: [idx],
      filterMode: 'none',
      zoomOnMouseWheel: false,
      moveOnMouseWheel: false,
      moveOnMouseMove: !locked && !boxZoomOn,
      start: zoom?.[i]?.start ?? 0,
      end: zoom?.[i]?.end ?? 100,
    }));
    if (heat)
      for (const [i, axis] of ['xAxisIndex', 'yAxisIndex'].entries()) {
        option.dataZoom.push({
          type: 'inside',
          [axis]: [0, 1],
          filterMode: 'none',
          zoomOnMouseWheel: false,
          moveOnMouseWheel: false,
          moveOnMouseMove: !locked && !boxZoomOn,
          start: zoom?.[i + 2]?.start ?? 0,
          end: zoom?.[i + 2]?.end ?? 100,
        });
      }
    chart.plotWidth = el.clientWidth;
    chart.resize();
    chart.setOption(option, true);
    if (heat) $('Split').style.top = el.offsetTop + (el.clientHeight * split) / 100 + 'px';
    if (boxZoomOn) {
      chart.dispatchAction({ type: 'takeGlobalCursor', key: 'dataZoomSelect', dataZoomSelectActive: true });
    }
    defaultReadText =
      (weakPeak && view !== 'resid'
        ? '弱峰视图（' +
          ({ log: '对数 Log10', sqrt: '平方根 Sqrt', clip: '分位裁切 2–95%', cap: '压顶上限 ' + weakCap + '%' }[
            weakMode
          ]) +
          '，悬停读数为原始强度）· '
        : '') +
      (r.stats[j].n < r.x.length ? '缺失值 ' + (r.x.length - r.stats[j].n) + ' 处，留空显示 · ' : '') +
      (view === 'multi' && r.Y.length > 32 ? '叠加前 32 列及当前列 · ' : '') +
      (heat ? '悬停热图查看实时读数，点击切换切片列与 X 位置 · ' : '') +
      '滚轮缩放曲线 · Shift 仅 Y · Alt 仅 X · 双击重置';
    $('Read').textContent = defaultReadText;
  }
  const logHeader = ['Operation', 'Parameters_JSON', 'Rows in', 'Rows out', 'Affected', 'Step_Configured_UTC',
    'Enabled', 'Count_Type', 'Input_Y_Unit', 'Output_Y_Unit'];
  const logRoles = ['axis', 'reference', 'support', 'support', 'metric', 'support', 'support', 'reference', 'support', 'support'];
  function statistics(r, m) {
    return [
      ['序列', 'N', 'Mean', 'SD', 'SEM', 'Min', 'Median', 'Max'],
      ...r.stats.map((s, i) => [m.names[i], s.n, s.mean, s.sd, s.sem, s.min, s.median, s.max]),
    ];
  }
  function processed(r, m) {
    if ($('Angles').checked)
      D.check(m.row && r.coords.every((v) => Number.isFinite(D.num(v))), '请指定有效的光学角坐标行');
    return [
      [axisLabel(m.title, m.xUnit), ...m.names.map((n) => axisLabel(n, r.unit))],
      ...(m.row
        ? [
            [
              $('Angles').checked ? 'Angle_deg' : m.second,
              ...r.coords.map((c) => ($('Angles').checked ? D.num(c) : c)),
            ],
          ]
        : []),
      ...r.x.map((x, i) => [x, ...r.Y.map((y) => y[i])]),
    ];
  }
  function summarizeSteps(stepList) {
    const active = (stepList || []).filter((s) => s.enabled);
    if (!active.length) return book.origin ? '沿用 Raman / PL 输入，本工作区未追加处理' : '原始数据（未启用滤波或扣背景）';
    return active
      .map((s) => {
        const label = D.ops[s.op] || s.op;
        const ps = [s.a, s.b].filter(Number.isFinite);
        return ps.length ? label + '(' + ps.join(', ') + ')' : label;
      })
      .join(' → ');
  }
  function sheetTabRole(name) {
    if (/^Group_1$/i.test(name)) return 1;
    if (/^Group_2$/i.test(name)) return 2;
    if (/^Group_3$/i.test(name)) return 3;
    if (/^Groups_Mean_Matrix$/i.test(name)) return 'mean';
    return 'filtered';
  }
  const filterHeader = ['步骤', '序列', '方法', '单位', '有效点', '处理前 σ', '处理后 σ', '本步改动 RMS', '显著负偏 (%)', '修复 (%)', '复核提示'];
  function filterRow(q, m) {
    return [q.step, m.names[q.j], D.ops[q.op], q.unit, q.n, q.before, q.after, q.rms, q.negativePct, q.repairedPct, q.note];
  }
  function outlierSummaryRows(r, m, sheetName = '') {
    const marks = spikeMarks(r, m);
    const outCounts = marks.byColumn.map(col => col.size);
    const events = new Array(m.ys.length).fill(0);
    const colToIdx = new Map(m.ys.map((c, idx) => [c + 1, idx]));
    for (const ch of r.changes) {
      if (ch[1] === 'hampel' || String(ch[1]).startsWith('out_')) {
        const j = colToIdx.get(ch[3]);
        if (j != null) events[j]++;
      }
    }
    const nPts = Math.max(1, r.x.length);
    const sameGrid = r.x.length === r.original.x.length && r.x.every((v, i) => v === r.original.x[i]);
    return m.names.map((name, j) => {
      let rms = null;
      if (sameGrid && r.unit === (m.unit || '')) {
        let sq = 0,
          cnt = 0;
        for (let i = 0; i < r.x.length; i++) {
          const a = r.original.Y[j][i],
            b = r.Y[j][i];
          if (Number.isFinite(a) && Number.isFinite(b)) {
            sq += (a - b) ** 2;
            cnt++;
          }
        }
        if (cnt > 0) rms = Math.sqrt(sq / cnt);
      }
      const row = [j + 1, name, r.coords[j], outCounts[j], (outCounts[j] / nPts) * 100, rms, events[j]];
      return sheetName ? [sheetName, ...row] : row;
    });
  }
  function formatPipelineOverview(stepList) {
    const activeSteps = stepList.filter((s) => s.enabled);
    const cropSteps = activeSteps.filter((s) => s.op === 'crop');
    const cropLo = cropSteps.length ? Math.max(...cropSteps.map((s) => Math.min(s.a, s.b))) : null;
    const cropHi = cropSteps.length ? Math.min(...cropSteps.map((s) => Math.max(s.a, s.b))) : null;
    const fmtStep = (s) => {
      const ps = [s.a, s.b].filter(Number.isFinite);
      const extra = s.passes > 1 ? ', ' + s.passes + ' passes' : '';
      return (D.ops[s.op] || s.op) + (ps.length ? ' (' + ps.join(', ') + extra + ')' : '');
    };
    const fmtCategory = (pred) => {
      const matched = activeSteps.filter((s) => pred(s.op));
      return matched.length ? matched.map(fmtStep).join(' → ') : '关闭 (off)';
    };
    return {
      activeSteps,
      cropRange: cropSteps.length ? cropLo + ' ~ ' + cropHi : '全范围 (full)',
      outlier: fmtCategory(isOutOp),
      baseline: fmtCategory(isBgOp),
      smooth: fmtCategory(isSmoothOp),
    };
  }
  function workbook(r, m, t, hasIntegration = false) {
    const groups = [...new Set(m.groups.filter(Boolean))],
      roles = ['axis', ...m.groups.map((g) => (g ? groups.indexOf(g) + 1 : 'filtered'))];
    const rows = processed(r, m);
    const tabs = [];
    function add(name, data, tabRole = 'support', columnRoles, headerRows = 1) {
      tabs.push({ name, rows: data, freezeAxis: true, tabRole, columnRoles, headerRows });
    }
    const pipe = formatPipelineOverview(steps);
    const summaryText = summarizeSteps(steps);
    const hasBaseline = Array.isArray(r.baseline) && r.baseline.length === r.Y.length;
    const sparseChanges = r.changes.filter(
      (c) => c[1] === 'hampel' || String(c[1]).startsWith('out_') || c[1] === 'linear' || c[1] === 'pchip',
    );
    const coordNote = m.row
      ? ($('Angles').checked ? '第 2 行纯数值 Angle_deg，' : '第 2 行序列坐标 ' + m.second + '，')
      : '';
    const sheetGuide = [
      'Overview [灰蓝]: 处理摘要、算法参数与工作表导览',
      'Processed_Data [青绿/分组色]: 处理后数据矩阵（首列灰蓝 X 轴，' + coordNote + '可直接导入 OriginPro）',
      hasBaseline ? 'Baseline_Curves [琥珀]: 扣背景算法拟合的逐列基线曲线' : '',
      'Outlier_Summary [玫红]: 各列异常点计数、占比与原始到最终的总改动 RMS',
      r.diagnostics.length ? 'Filter_Diagnostics [灰]: 逐步高频波动 σ、改动 RMS、显著负偏与修复比例' : '',
      'Statistics [靛蓝]: 各序列均值、标准差与极值统计',
      groups.length ? 'Mean_Summary [紫]: 同组重复序列均值与标准误' : '',
      book.origin ? 'Raw_Data [灰]: 从 Raman / PL 接收的工作表，可能包含上游校准和预处理' : 'Raw_Data [灰]: 原始未修改输入表',
      'Quality_Report [灰/玫红]: 数据质量诊断记录',
      sparseChanges.length ? 'Modified_Points [琥珀]: 异常修复与插值补缺逐点明细' : '',
      'Processing_Log [灰蓝]: 完整处理步骤与时间戳溯源',
      hasIntegration ? 'Integration [靛蓝]: 有向梯形积分结果' : '',
    ]
      .filter(Boolean)
      .join('；');
    add(
      'Overview',
      [
        ['Field', 'Value'],
        ['Export_Type', 'processed_data'],
        ['Processing_Status', pipe.activeSteps.length ? '【已处理 / FILTERED】' : book.origin ? '【上游输入 / DERIVED】' : '【原始数据 / RAW】'],
        [
          'Processing_Summary',
          '【重要提示】源文件 ' + book.fileName + '（工作表：' + t.name + '）。处理流程：' + summaryText,
        ],
        ['Workbook_Sheet_Guide', sheetGuide],
        ['=== 数据源与坐标 ===', ''],
        ['File', book.fileName],
        ['SHA256', book.hash],
        ['Sheet', t.name],
        ['Data_Type', book.demo ? '仿真示例数据 (Simulation)' : book.origin ? '派生光谱矩阵 (Derived)' : '外部导入，性质未核实 (Imported)'],
        ['Source', book.demo ? 'simulation' : book.origin ? 'derived' : 'unknown'],
        ['Source_Metadata', JSON.stringify(book.origin || {})],
        ['Spectral_Mode', $('Mode').value],
        ['Optical_Angles', $('Angles').checked ? 'yes' : 'no'],
        ['Dimensions', r.x.length + ' points x ' + r.Y.length + ' series'],
        ['=== 处理算法与参数 ===', ''],
        ['Crop_Range', pipe.cropRange],
        ['Outlier_Method', pipe.outlier],
        ['Baseline_Method', pipe.baseline],
        ['Smooth_Method', pipe.smooth],
        ['Outlier_And_Gap_Edits', sparseChanges.length],
        ['Version', '10.1.0'],
        ['Export UTC', new Date().toISOString()],
        ['X', axisLabel(m.title, m.xUnit)],
        ['Y', axisLabel(m.value, r.unit)],
        ['Coordinate', m.second],
        ['Mapping', JSON.stringify({ ...m, ys: undefined, names: undefined, groups: undefined })],
        ['Index', 'Source column', 'Name', 'Coordinate', 'Group'],
        ...m.ys.map((c, i) => [i + 1, c + 1, m.names[i], r.coords[i], m.groups[i]]),
      ],
      'reference',
    );
    add('Processed_Data', rows, sheetTabRole(t.name), roles, m.row ? 2 : 1);
    if (hasBaseline) {
      const baseRows = [
        [axisLabel(m.title, m.xUnit), ...m.names.map((n) => axisLabel(n + ' Baseline', r.unit || m.unit))],
        ...(m.row
          ? [
              [
                $('Angles').checked ? 'Angle_deg' : m.second,
                ...r.coords.map((c) => ($('Angles').checked ? D.num(c) : c)),
              ],
            ]
          : []),
        ...r.x.map((x, i) => [x, ...r.baseline.map((b) => b[i])]),
      ];
      add('Baseline_Curves', baseRows, 'baseline', ['axis', ...m.names.map(() => 'baseline')], m.row ? 2 : 1);
    }
    add(
      'Outlier_Summary',
      [
        ['Index', 'Series', m.second, 'Outlier_Count', 'Outlier_Percent', 'RMS_Residual', 'Repair_Events'],
        ...outlierSummaryRows(r, m),
      ],
      'warning',
      ['axis', 'axis', 'support', 'warning', 'warning', 'metric', 'metric'],
    );
    add(
      'Statistics',
      statistics(r, m),
      'metric',
      ['axis', 'support', 'metric', 'metric', 'metric', 'support', 'support', 'support'],
    );
    if (groups.length) {
      const members = groups.map((g) => m.groups.flatMap((v, i) => (v === g ? [i] : [])));
      add(
        'Mean_Summary',
        [
          [rows[0][0], ...groups.flatMap((g) => [g + ' Mean', g + ' N', g + ' SD', g + ' SEM'])],
          ...r.x.map((v, i) => [
            v,
            ...members.flatMap((js) => {
              const s = D.stats(js.map((j) => r.Y[j][i]));
              return [s.mean, s.n, s.sd, s.sem];
            }),
          ]),
        ],
        'mean',
        ['axis', ...groups.flatMap((_, i) => Array(4).fill(i + 1))],
      );
    }
    const rawCols = t.rows.reduce((w, row) => Math.max(w, row.length), 1);
    const rawHeaderRows = m.transpose ? 0 : Math.max(0, Math.min(m.headerRows || 0, t.rows.length));
    tabs.push({
      name: 'Raw_Data',
      rows: t.rows,
      freezeAxis: !m.transpose,
      tabRole: 'support',
      columnRoles: Array.from({ length: rawCols }, (_, i) => (!m.transpose && i === m.x ? 'axis' : 'support')),
      headerRows: rawHeaderRows,
    });
    if (r.diagnostics.length) add('Filter_Diagnostics', [filterHeader, ...r.diagnostics.map(q => filterRow(q, m))]);
    add(
      'Quality_Report',
      [['Row', 'Column', 'Issue'], ...r.issues],
      r.issues.length ? 'warning' : 'support',
      ['axis', 'axis', r.issues.length ? 'warning' : 'support'],
    );
    if (sparseChanges.length)
      add(
        'Modified_Points',
        [
          ['Step', 'Operation', 'Input row', 'Input column', 'X', 'Before', 'After'],
          ...sparseChanges.slice(0, 50000),
        ],
        'baseline',
        ['axis', 'reference', 'support', 'support', 'axis', 'support', 'filtered'],
      );
    add(
      'Processing_Log',
      [logHeader, ...r.log],
      'reference',
      logRoles,
    );
    return tabs;
  }
  function exportData(kind) {
    D.check(!dirty, '请先确认映射');
    const name = (suffix, ext) =>
      ExportNames.file(book.fileName, suffix, ext, {
        qualifier: book.sheets.length > 1 ? sheet().name : '',
        simulated: book.demo,
      });
    if (kind === 'Csv') {
      const csv = processed(result, mapping)
        .map((row) => row.map(MF.io.csvCell).join(','))
        .join('\r\n');
      MF.io.downloadBlob(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }), name('processed', 'csv'));
    } else if (kind === 'Png') {
      if ($('Visual').hidden) plot();
      const dataUrl = chart.getDataURL({ pixelRatio: 3 });
      const fileName = name('plot', 'png');
      const triggerDownload = (href) => {
        const a = document.createElement('a');
        a.href = href;
        a.download = fileName;
        a.click();
      };
      const img = new Image();
      img.onerror = () => triggerDownload(dataUrl);
      img.onload = () => {
        const scale = Math.max(0.65, Math.min(1.25, img.width / 2400));
        const padX = Math.round(28 * scale);
        const titleSize = Math.round(28 * scale);
        const subSize = Math.round(20 * scale);
        const maxTextW = Math.max(200, img.width - padX * 2);
        const measure = document.createElement('canvas').getContext('2d');
        const wrapLine = (text, font, maxLines) => {
          measure.font = font;
          if (measure.measureText(text).width <= maxTextW) return [text];
          const lines = [];
          let cur = '';
          for (const ch of text) {
            if (measure.measureText(cur + ch).width > maxTextW && cur) {
              if (lines.length === maxLines - 1) {
                while (cur.length > 1 && measure.measureText(cur + '…').width > maxTextW) cur = cur.slice(0, -1);
                lines.push(cur + '…');
                return lines;
              }
              lines.push(cur);
              cur = ch;
            } else {
              cur += ch;
            }
          }
          if (cur) lines.push(cur);
          return lines;
        };
        const titleFont = `bold ${titleSize}px "Segoe UI", "Microsoft YaHei", sans-serif`;
        const subFont = `${subSize}px "Segoe UI", "Microsoft YaHei", sans-serif`;
        const titleLine =
          book.fileName +
          (book.sheets.length > 1 ? ' · ' + sheet().name : '') +
          '  (' +
          result.x.length +
          ' × ' +
          result.Y.length +
          ')';
        const weakTag =
          weakPeak && $('View').value !== 'resid'
            ? ' · 弱峰视图(' + ({ log: 'Log10', sqrt: 'Sqrt', clip: '2–95%', cap: weakCap + '%' }[weakMode]) + ')'
            : '';
        const titleLines = wrapLine(titleLine, titleFont, 1);
        const subLines = wrapLine('处理流程：' + summarizeSteps(steps) + weakTag, subFont, 2);
        const lineGap = Math.round(8 * scale);
        const padY = Math.round(18 * scale);
        const bannerH =
          padY * 2 +
          titleLines.length * titleSize +
          subLines.length * subSize +
          (titleLines.length + subLines.length - 1) * lineGap;
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height + bannerH;
        const ctx = c.getContext('2d');
        const dark = document.documentElement.dataset.theme === 'dark';
        ctx.fillStyle = dark ? '#0f172a' : '#f8fafc';
        ctx.fillRect(0, 0, c.width, bannerH);
        ctx.fillStyle = dark ? '#3b82f6' : '#2563eb';
        ctx.fillRect(0, 0, Math.max(6, Math.round(10 * scale)), bannerH);
        ctx.textBaseline = 'top';
        let cursorY = padY;
        ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
        ctx.font = titleFont;
        for (const ln of titleLines) {
          ctx.fillText(ln, padX, cursorY);
          cursorY += titleSize + lineGap;
        }
        ctx.fillStyle = dark ? '#94a3b8' : '#475569';
        ctx.font = subFont;
        for (const ln of subLines) {
          ctx.fillText(ln, padX, cursorY);
          cursorY += subSize + lineGap;
        }
        ctx.drawImage(img, 0, bannerH);
        triggerDownload(c.toDataURL('image/png'));
      };
      img.src = dataUrl;
    } else {
      const tabs = workbook(result, mapping, sheet(), Boolean(analysis));
      if (analysis)
        tabs.push({
          name: 'Integration',
          rows: analysis.rows,
          freezeAxis: true,
          tabRole: 'metric',
          columnRoles: ['axis', 'support', 'support', 'support', 'metric', 'support'],
        });
      download(tabs, name('processed', 'xlsx'));
    }
  }
  function download(tabs, name) {
    D.check(
      tabs.every(
        (t) =>
          t.rows.length <= 1048576 &&
          t.rows.every((r) => r.length <= 16384 && (r.length === 2 && t.rows[0]?.[0] === 'Field' && r[0]?.length <= 32767 || r.every((v) => typeof v !== 'string' || v.length <= 32767))),
      ),
      '结果超出 Excel 行列或单元格长度限制，请缩小数据范围',
    );
    for (const t of tabs)
      t.rows = t.rows.map((row) => row.map((v) => (typeof v === 'number' && !Number.isFinite(v) ? null : v)));
    MF.io.downloadBlob(MF.io.buildXlsxBlob(tabs), name);
  }
  function integrate() {
    const { x, Y } = result;
    D.check(D.grid(x).mono, '积分需要严格单调的坐标');
    const rows = [
      ['序列', mapping.second, 'X 起点', 'X 终点', '有向梯形积分', '单位'],
      ...Y.map((y, j) => [
        mapping.names[j],
        result.coords[j],
        x[0],
        x.at(-1),
        D.integral(x, y, true),
        (result.unit || 'Y') + '·' + (mapping.xUnit || 'X'),
      ]),
    ];
    analysis = { rows };
    tab(table(rows));
  }
  async function load(file) {
    if (!file) return;
    const id = ++request;
    state.loading = id;
    try {
      await readWorkbook(file, id);
    } finally {
      if (state.loading === id) state.loading = null;
    }
  }
  async function readWorkbook(file, id) {
    XlsxReader.validateFileList([file]);
    const bytes = await file.arrayBuffer();
    let sheets;
    if (/\.xlsx$/i.test(file.name)) {
      const wb = await MF.io.parseXlsxWorkbook(bytes);
      sheets = wb.sheetNames.map((name) => ({ name, rows: wb.readSheetRows(name) }));
    } else {
      const decoded = await XlsxReader.readTextFile(file, bytes);
      sheets = [{ name: 'Data', rows: MF.io.parseDelimitedText(decoded.text, true) }];
    }
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (v) =>
      v.toString(16).padStart(2, '0'),
    ).join('');
    if (id !== request) return;
    const index = sheets.findIndex((t) => t.rows.length >= 2 && t.rows.some((r) => r.length >= 2));
    D.check(index >= 0, '没有可处理的二维数据');
    const demo = sheets.some(
      (t) =>
        ['Overview', 'Processing_Params', 'Acquisition_Metadata', 'Processing_Notes'].includes(t.name) &&
        t.rows.some(
          (r) =>
            (['Source', 'Data_Type', 'Source_data_kind'].includes(r[0]) && /simulation|模拟|仿真|示例/i.test(r[1])) ||
            (String(r[0] || '').startsWith('Provenance_JSON') && /"isDemo"\s*:\s*true|"dataKind"\s*:\s*"simulation"/.test(String(r[1] || ''))),
        ),
    );
    const hasData = (t) => t.rows.length >= 2 && t.rows.some((r) => r.length >= 2);
    const preferredOrder = [
      'Group_1',
      'Groups_Mean_Matrix',
      'Processed_Data',
      'Aligned',
      'Processed_Spectrum_Matrix',
      'Filtered_Data',
      'OriginPro_Data',
      'Raw_Data',
    ];
    let preferred = -1;
    for (const targetName of preferredOrder) {
      const idx = sheets.findIndex((t) => t.name === targetName && hasData(t));
      if (idx >= 0) {
        preferred = idx;
        break;
      }
    }
    if (preferred < 0) preferred = sheets.findIndex((t) => !isMetaSheet(t.name) && hasData(t));
    if (preferred < 0) preferred = index;
    start({ fileName: file.name, hash, sheets, demo }, null, [], preferred);
  }
  function polarDemo() {
    ++request;
    const angles = Array.from({ length: 37 }, (_, i) => 10 * i);
    const header = [
      ['X', ...angles.map((a) => a + '°')],
      ['Angle_deg', ...angles],
    ];
    const makeGroupRows = (groupIdx) => {
      const rows = header.map((r) => r.slice());
      const bgSlope = 0.05 + groupIdx * 0.018;
      const noiseAmp = [0.015, 0.032, 0.055][groupIdx];
      const phaseShift = [0, 0.03, -0.05][groupIdx];
      for (let i = 0; i < 321; i++) {
        const x = i / 40;
        rows.push([
          x,
          ...angles.map((deg, c) => {
            const a = (deg * Math.PI) / 180;
            let val =
              bgSlope * x +
              0.12 +
              0.04 * groupIdx +
              Math.exp(-((x - 3) ** 2) / 0.48) * (0.2 + Math.cos(a - 0.4 + phaseShift) ** 2) +
              0.6 * Math.exp(-((x - 5.8) ** 2) / 0.28) * (0.3 + Math.sin(a + 0.15) ** 2) +
              0.08 * Math.exp(-((x - 4.4) ** 2) / 0.12) * (0.15 + Math.cos(a + 0.7) ** 2) +
              noiseAmp * Math.cos(17 * x + 4 * a + groupIdx * 1.9);
            // Add realistic cosmic spikes in Group_2 and Group_3 so user can compare despiking & pick best group
            if (groupIdx === 1 && i === 152 && c === 10) val += 2.6;
            if (groupIdx === 2 && ((i === 95 && c === 6) || (i === 210 && c === 22))) val += 3.4;
            return val;
          }),
        ]);
      }
      return rows;
    };
    const g1 = makeGroupRows(0);
    const g2 = makeGroupRows(1);
    const g3 = makeGroupRows(2);
    const meanRows = header.map((r) => r.slice());
    for (let i = 2; i < g1.length; i++) {
      meanRows.push([
        g1[i][0],
        ...angles.map((_, c) => (g1[i][c + 1] + g2[i][c + 1] + g3[i][c + 1]) / 3),
      ]);
    }
    const m = {
      transpose: false,
      skip: false,
      headerRows: 2,
      header: 1,
      units: 0,
      x: 0,
      title: 'X',
      xUnit: '',
      value: '信号',
      unit: 'a.u.',
      row: 2,
      second: '光学角 (°)',
      ys: angles.map((_, i) => i + 1),
      names: header[0].slice(1),
      groups: angles.map(() => ''),
    };
    start(
      {
        fileName: 'Polarization_demo.csv',
        demo: true,
        sheets: [
          { name: 'Group_1', rows: g1 },
          { name: 'Group_2', rows: g2 },
          { name: 'Group_3', rows: g3 },
          { name: 'Groups_Mean_Matrix', rows: meanRows },
        ],
      },
      m,
    );
    $('Position').value = '3';
    $('View').value = 'heat';
    plot();
  }
  function demo() {
    ++request;
    const rows = [
      ['时间', '通道 A', '通道 B', '通道 C'],
      ['s', 'mV', 'mV', 'mV'],
    ];
    for (let i = 0; i <= 350; i++) {
      const x = i / 50;
      rows.push([
        x,
        ...[0, 1, 2].map(
          (j) =>
            0.22 * Math.sin(4 * x + j) +
            0.035 * Math.cos(33 * x + j) +
            (0.85 + j * 0.16) * Math.exp(-((x - 3.4) ** 2) / 0.35) +
            0.08 * x,
        ),
      ]);
    }
    start(
      { fileName: 'Time_series_demo.csv', demo: true, sheets: [{ name: 'Data', rows }] },
      {
        transpose: false,
        skip: false,
        headerRows: 2,
        header: 1,
        units: 2,
        x: 0,
        title: '时间',
        xUnit: 's',
        value: '信号',
        unit: 'mV',
        row: 0,
        second: '通道',
        ys: [1, 2, 3],
        names: rows[0].slice(1),
        groups: ['', '', ''],
      },
    );
  }
  function buildProject() {
    D.check(!invalidDraft() && !root.querySelector('[data-editing]'), '请先修正或完成正在编辑的参数');
    D.check(!calculating, '请等待处理完成后保存');
    D.check(!dirty && result, '请应用映射后保存');
    return structuredClone({
      app: 'PolarisView',
      type: 'polarisview_data_snapshot',
      schemaVersion: PolarisFormats.revisions.polarisview_data_snapshot,
      savedAt: new Date().toISOString(),
      version: '10.1.0',
      ...book,
      activeSheetName: sheet().name,
      params: mapping,
      steps,
      series: $('Series').selectedIndex,
      pins,
      autoFullRange,
      showOutliers: $('ShowOutliers').checked,
      view: $('View').value,
      integration: !!analysis,
      mode: $('Mode').value,
      angles: $('Angles').checked,
      position: $('Position').value,
      zoom: chart?.getOption()?.dataZoom?.map((z) => [z.start, z.end]),
      locked,
      style: [
        $('Font').value,
        $('Width').value,
        $('Ticks').value,
        $('Palette').value,
        $('Legend').checked,
        split,
      ],
    });
  }
  function prepareProject(payload) {
    const p = structuredClone(payload);
    const index = p.sheets.findIndex((t) => t.name === p.activeSheetName);
    D.check(
      index >= 0 &&
        p.schemaVersion === PolarisFormats.revisions.polarisview_data_snapshot &&
        Array.isArray(p.steps) &&
        Array.isArray(p.pins) &&
        p.pins.length <= 4 &&
        [p.series, ...p.pins].every((i) => Number.isInteger(i) && i >= 0 && i < p.params.ys.length),
      '项目选择超出范围',
    );
    const prepared = precompute(p.sheets[index].rows, p.params, p.steps), r = prepared.data;
    D.check(
      ['curve', 'multi', 'heat', 'profile', 'resid'].includes(p.view) &&
        ['none', 'raman_cm', 'pl_ev', 'pl_nm'].includes(p.mode) &&
        typeof p.angles === 'boolean' &&
        typeof p.position === 'string' &&
        (!p.position || Number.isFinite(D.num(p.position))) &&
        Array.isArray(p.style) &&
        (p.autoFullRange === undefined || typeof p.autoFullRange === 'boolean') &&
        (p.showOutliers === undefined || typeof p.showOutliers === 'boolean') &&
        Number.isFinite(p.style[5]) && p.style[5] >= 30 &&
        p.style[5] <= 68 &&
        ['Font', 'Width', 'Ticks', 'Palette'].every((id, i) =>
          [...$(id).options].some((o) => o.value === p.style[i]),
        ),
      '项目显示参数无效',
    );
    if (p.view === 'resid')
      D.check(
        r.unit === p.params.unit &&
          r.x.length === r.original.x.length &&
          r.x.every((v, i) => v === r.original.x[i]),
        '残差视图无效',
      );
    if (p.view === 'profile')
      D.check(
        p.angles &&
          p.params.row &&
          r.coords.every((v) => Number.isFinite(D.num(v))) &&
          Number.isFinite(D.num(p.position)),
        '偏振角剖面无效',
      );
    if (p.integration) {
      D.check(D.grid(r.x).mono, '分析区间无效');
      r.Y.forEach((y) => D.integral(r.x, y, true));
    }
    D.check(
      !p.zoom ||
        (Array.isArray(p.zoom) &&
          p.zoom.length === (['heat', 'profile'].includes(p.view) ? 4 : 2) &&
          p.zoom.every(
            (z) =>
              Array.isArray(z) &&
              z.length === 2 &&
              z.every(Number.isFinite) &&
              z[0] >= 0 &&
              z[0] < z[1] &&
              z[1] <= 100,
          )),
      '缩放范围无效',
    );
    return () => restorePreparedProject(p, index, prepared);
  }
  function restoreProject(payload) {
    prepareProject(payload)();
  }
  function restorePreparedProject(p, index, prepared) {
    ++request;
    start(
      { fileName: p.fileName, hash: p.hash, sheets: p.sheets, demo: p.demo, origin: p.origin },
      p.params,
      p.steps,
      index,
      p.autoFullRange === true,
      prepared,
    );
    pins = p.pins.slice();
    $('Series').selectedIndex = p.series;
    $('ShowOutliers').checked = p.showOutliers !== false;
    $('View').value = p.view;
    $('Mode').value = p.mode;
    $('Angles').checked = p.angles;
    $('Position').value = p.position;
    ['Font', 'Width', 'Ticks', 'Palette'].forEach((id, i) => ($(id).value = p.style[i]));
    $('Legend').checked = p.style[4];
    split = p.style[5];
    if (p.integration) integrate();
    plot();
    if (p.zoom) {
      chart.dispatchAction({
        type: 'dataZoom',
        batch: p.zoom.map(([start, end], dataZoomIndex) => ({ start, end, dataZoomIndex })),
      });
      if (p.locked) $('Lock').click();
    }
  }

  /* ── Quick Pipeline Event Bindings ── */
  $('Preset').onchange = guard(() => {
    const key = $('Preset').value;
    $('Preset').value = '';
    if (!key || !Object.hasOwn(PRESETS, key)) return;
    D.check(!dirty, '请先应用映射');
    const now = new Date().toISOString();
    const keepCrop = key !== 'raw' ? steps.filter((s) => s.op === 'crop' && s.enabled) : [];
    const next = [...keepCrop, ...PRESETS[key].map((s) => ({ ...s, enabled: true, time: now }))];
    change(next);
  });

  function applyQuickCrop() {
    if (!$('QCrop').checked) {
      $('QCropVal').classList.remove('active');
      clearErrors([$('QCropMin'), $('QCropMax')]);
      return upsertQuickStep('crop', null, false);
    }
    const lo = $('QCropMin').valueAsNumber;
    const hi = $('QCropMax').valueAsNumber;
    const q = D.stats(result.original.x);
    if (lo === Number(roundOutward(q.min, -1)) && hi === Number(roundOutward(q.max, 1)))
      return upsertQuickStep('crop', null, true);
    return upsertQuickStep('crop', { op: 'crop', a: lo, b: hi });
  }
  for (const id of ['QCropMin','QCropMax','QOutA','QOutB','QOutPasses','QBgA','QBgB','QSmoothA','QSmoothB']) {
    $(id).addEventListener('input', e => {
      if (id.startsWith('QCrop') && !$('QCrop').checked) return;
      e.target.dataset.editing = '1';
      sync();
    });
  }
  const debouncedCrop = debounce(() => {
    if (!$('QCrop').checked) return;
    const lo = $('QCropMin').valueAsNumber;
    const hi = $('QCropMax').valueAsNumber;
    try {
      note();
      upsertQuickStep('crop', { op: 'crop', a: lo, b: hi });
    } catch (e) {
      note(e.message);
    }
  }, 140);
  $('QCrop').onchange = guard(applyQuickCrop);
  $('QCropMin').oninput = debouncedCrop;
  $('QCropMax').oninput = debouncedCrop;
  $('QCropMin').onchange = guard(() => {
    if ($('QCrop').checked) applyQuickCrop();
  });
  $('QCropMax').onchange = guard(() => {
    if ($('QCrop').checked) applyQuickCrop();
  });
  $('QCropFull').onclick = guard(() => {
    D.check(!dirty && result?.original?.x?.length, '请先载入数据');
    const q = D.stats(result.original.x);
    $('QCropMin').value = roundOutward(q.min, -1);
    $('QCropMax').value = roundOutward(q.max, 1);
    if ($('QCrop').checked) {
      return upsertQuickStep('crop', null, true);
    }
  });
  $('QCropFromView').onclick = guard(() => {
    D.check(!dirty && result?.x?.length && chart, '请先载入数据并打开图表');
    const dz = chart.getOption()?.dataZoom || [];
    const xDz = dz.length >= 4 ? dz[2] : dz[0];
    const startPct = xDz?.start ?? 0;
    const endPct = xDz?.end ?? 100;
    const xs = result.x;
    const i0 = Math.max(0, Math.min(xs.length - 1, Math.floor((xs.length - 1) * (startPct / 100))));
    const i1 = Math.max(0, Math.min(xs.length - 1, Math.ceil((xs.length - 1) * (endPct / 100))));
    const lo = Math.min(xs[i0], xs[i1]);
    const hi = Math.max(xs[i0], xs[i1]);
    D.check(Number.isFinite(lo) && Number.isFinite(hi) && lo < hi, '当前视图范围不足两点');
    $('QCrop').checked = true;
    $('QCropMin').value = roundOutward(lo, -1);
    $('QCropMax').value = roundOutward(hi, 1);
    applyQuickCrop();
  });

  function applyQuickOut() {
    const op = $('QOutMode').value;
    if (op === 'off') {
      clearErrors([$('QOutPasses')]);
      upsertQuickStep('hampel', null);
      return;
    }
    const algo = D.algorithms[op];
    let a = algo?.p1 ? $('QOutA').valueAsNumber : null;
    const b = algo?.p2 ? $('QOutB').valueAsNumber : null;
    const passes = $('QOutPasses').valueAsNumber;
    const passError = Number.isInteger(passes) && passes >= 1 && passes <= 4 ? '' : '允许范围：1–4，整数';
    $('QOutPasses').setAttribute('aria-invalid', String(!!passError));
    $('QOutPasses').title = passError;
    if (passError) sync();
    D.check(!passError, passError);
    const fill = $('QOutFill').value || 'pchip';
    upsertQuickStep('hampel', { op, a, b, passes, fill });
  }
  const debouncedOut = debounce(guard(applyQuickOut), 140);
  $('QOutMode').onchange = guard(() => {
    const op = $('QOutMode').value;
    $('QOutBody').hidden = op === 'off';
    $('QOutExtra').hidden = op === 'off';
    updateQuickAlgoUI('QOut', op);
    applyQuickOut();
  });
  $('QOutA').oninput = debouncedOut;
  $('QOutB').oninput = debouncedOut;
  $('QOutA').onchange = guard(applyQuickOut);
  $('QOutB').onchange = guard(applyQuickOut);
  $('QOutPasses').onchange = guard(applyQuickOut);
  $('QOutFill').onchange = guard(applyQuickOut);
  $('QOutChips').onclick = guard((e) => {
    const btn = e.target.closest('[data-thresh]');
    if (!btn) return;
    const val = +btn.dataset.thresh;
    const op = $('QOutMode').value;
    if (op === 'off') return;
    if (op === 'out_whitaker' || op === 'out_median') {
      $('QOutA').value = op === 'out_whitaker' ? Math.round(val * 1.8 * 10) / 10 : val;
    } else if (op === 'out_iqr') {
      $('QOutB').value = Math.round(val * 0.6 * 10) / 10;
    } else {
      $('QOutB').value = val;
    }
    applyQuickOut();
  });

  function applyQuickBg() {
    const op = $('QBgMode').value;
    if (op === 'off') {
      upsertQuickStep('bg', null);
      return;
    }
    if (op === 'baseline') {
      upsertQuickStep('bg', { op: 'baseline', a: null, b: null });
      return;
    }
    const algo = D.algorithms[op];
    upsertQuickStep('bg', {
      op,
      a: algo?.p1 ? $('QBgA').valueAsNumber : null,
      b: algo?.p2 ? $('QBgB').valueAsNumber : null,
    });
  }
  $('QBgMode').onchange = guard(() => {
    const op = $('QBgMode').value;
    updateQuickAlgoUI('QBg', op);
    applyQuickBg();
  });
  const debouncedBg = debounce(guard(applyQuickBg), 140);
  const debouncedSmooth = debounce(guard(applyQuickSmooth), 140);
  $('QBgA').oninput = debouncedBg;
  $('QBgB').oninput = debouncedBg;
  $('QBgA').onchange = guard(applyQuickBg);
  $('QBgB').onchange = guard(applyQuickBg);

  function applyQuickSmooth() {
    const op = $('QSmoothMode').value;
    if (op === 'off') {
      upsertQuickStep('smooth', null);
      return;
    }
    if (op === 'smooth') {
      const w = $('QSmoothA').valueAsNumber;
      upsertQuickStep('smooth', { op: 'smooth', a: w, b: null });
      return;
    }
    const algo = D.algorithms[op];
    let a = algo?.p1 ? $('QSmoothA').valueAsNumber : null;
    upsertQuickStep('smooth', {
      op,
      a,
      b: algo?.p2 ? $('QSmoothB').valueAsNumber : null,
    });
  }
  $('QSmoothMode').onchange = guard(() => {
    const op = $('QSmoothMode').value;
    updateQuickAlgoUI('QSmooth', op);
    applyQuickSmooth();
  });
  $('QSmoothA').oninput = debouncedSmooth;
  $('QSmoothB').oninput = debouncedSmooth;
  $('QSmoothA').onchange = guard(applyQuickSmooth);
  $('QSmoothB').onchange = guard(applyQuickSmooth);

  $('QSmoothChips').onclick = guard((e) => {
    const btn = e.target.closest('.dw-chip');
    if (!btn) return;
    const mult = +btn.dataset.strength;
    const op = $('QSmoothMode').value;
    if (op === 'off') return;
    if (op === 'smooth') {
      let w = Math.max(3, Math.round(7 * mult));
      if (w % 2 === 0) w += 1;
      $('QSmoothA').value = w;
    } else {
      const algo = D.algorithms[op];
      if (!algo?.p1) return;
      let val = algo.p1.def * mult;
      if (algo.window) {
        val = Math.max(algo.p1.min, Math.min(algo.p1.max, Math.round(val)));
        if (val % 2 === 0) val += 1;
      } else if (algo.p1.int) {
        val = Math.max(algo.p1.min, Math.min(algo.p1.max, Math.round(val)));
      } else {
        val = Math.max(algo.p1.min, Math.min(algo.p1.max, Number(val.toPrecision(3))));
      }
      $('QSmoothA').value = val;
    }
    applyQuickSmooth();
  });

  /* ── Standard Controls Event Bindings ── */
  click('Choose', () => $('File').click());
  click('WelcomePull', () => $('Pull').click());
  click('WelcomePolar', () => $('Polar').click());
  click('Open', () => $('File').click());
  $('File').onchange = guard(() => {
    const file = $('File').files[0];
    $('File').value = '';
    return load(file);
  });
  root.ondragover = (e) => e.preventDefault();
  root.ondrop = guard((e) => {
    e.preventDefault();
    e.stopPropagation();
    return load(e.dataTransfer.files[0]);
  });
  click('Polar', polarDemo);
  click('Try', demo);
  $('Sheet').onchange = guard(() => switchSheetPreserveSteps($('Sheet').selectedIndex));
  $('GroupTabs').onkeydown = guard(e => {
    const tabs = Array.from($('GroupTabs').querySelectorAll('[role="tab"]'));
    const index = tabs.indexOf(e.target);
    if (index < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    const target = { ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (target === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    tabs[target].click();
  });
  $('GroupTabs').onclick = guard((e) => {
    const btn = e.target.closest('[data-sheet-idx]');
    if (!btn) return;
    switchSheetPreserveSteps(+btn.dataset.sheetIdx);
  });
  function sheetLayout(t) {
    const m = mapping, rows = D.orient(t.rows, m.transpose);
    return JSON.stringify([rows.reduce((width,row) => Math.max(width,row.length),0),
      ...[m.header,m.units,m.row].filter(Boolean).map(i => [m.x,...m.ys].map(j => rows[i-1]?.[j]))]);
  }
  click('ExportAllGroups', () => batch(false));
  $('Fields').oninput = guard(() => {
    if (!dirty) invalidate();
  });
  for (const id of ['X', 'Header', 'Units', 'Start']) $(id).onchange = guard(() => columns());
  $('Transpose').onchange = guard(() => {
    $('X').innerHTML = '';
    columns();
  });
  click('Apply', () => apply(read(), steps));
  // Only portable processing fields cross the file boundary. Rebuild timestamps on import.
  function recipeStep({ op, enabled, a, b, passes, fill }) {
    return { op, enabled, a, b, passes, fill };
  }
  const recipeType = 'polarisview_processing_params';
  const recipes = window.ProcessingRecipes;
  const normalUnit = value => value.trim().toLowerCase().replace(/cm(?:\^-1|⁻¹|-1)/g,'cm⁻¹');
  function currentRecipe() {
    D.check(result && !dirty && !calculating && !invalidDraft() && !root.querySelector('[data-editing]'), '请先完成参数编辑');
    return { type: recipeType, version: PolarisFormats.recipeVersion, xUnit: mapping.xUnit, autoFullRange, steps: steps.map(recipeStep) };
  }
  function withLinkedRange(recipe, range) {
    const crops = recipe.steps.filter(t => t.enabled && t.op === 'crop');
    D.check(crops.length <= 1, '存在多个裁剪步骤，请先关闭 X 范围联动');
    const next = recipe.steps.slice();
    const crop = range && {op:'crop', enabled:true, a:range[0], b:range[1]};
    if (crops.length) next.splice(next.indexOf(crops[0]), 1, ...(crop ? [crop] : []));
    else if (crop) next.unshift(crop);
    return {...recipe, steps:next, autoFullRange:true};
  }
  function backupRecipe() {
    const recipe = currentRecipe(), studio = linkedStudio();
    // Raman zoom can change while this iframe is hidden. Do not alter either undo stack on export.
    return studio && !sameRange(studio.linkedCropRange, cropLink.last)
      ? withLinkedRange(recipe, studio.linkedCropRange || cropLink.base) : recipe;
  }
  click('ExportRecipe', () => recipes.save(MF.io.downloadBlob));
  click('ImportRecipe', () => $('RecipeFile').click());
  click('Forget', recipes.forget);
  click('Reuse', recipes.reuse);
  let recipeRequest = 0;
  $('RecipeFile').onchange = guard(async () => {
    const file = $('RecipeFile').files[0];
    $('RecipeFile').value = '';
    const id = ++recipeRequest, generation = calculationId;
    return recipes.load(file, () => id === recipeRequest && generation === calculationId);
  });
  const topEntry = action => (action === 'undo' ? undo : redo).at(-1);
  async function prepareRecipe(recipe, raman, action = 'edit') {
    currentRecipe();
    const id = recipeRequest, source = book, active = mapping, generation = calculationId;
    const linked = linkedStudio();
    // The broker checks portable fields before staging. Resolve operation names here against the live engine.
    recipe.steps.forEach((s, i) => D.check(Object.hasOwn(D.ops, s.op), '第 ' + (i + 1) + ' 步算法无效'));
    const time = new Date().toISOString();
    const align = linked && raman && !sameRange(cropRange(recipe.steps), raman.crop || cropLink.base);
    if (linked && raman) {
      D.check(recipe.steps.filter(t => t?.enabled && t.op === 'crop').length <= 1, '存在多个裁剪步骤，请先关闭 X 范围联动');
      if (align) recipe = withLinkedRange(recipe, raman.crop || cropLink.base);
    }
    const next = recipe.steps.map(s => ({...recipeStep(s), time}));
    const physical = next.some(s => s.enabled && ['crop', 'resample'].includes(s.op));
    if (physical && recipe.xUnit && mapping.xUnit)
      D.check(normalUnit(recipe.xUnit) === normalUnit(mapping.xUnit), '参数文件的 X 单位与当前数据不一致');
    const stale = () => id !== recipeRequest || source !== book || active !== mapping || generation !== calculationId || dirty;
    const startTime = performance.now();
    const prepared = await compute(sheet().rows, mapping, next, false, {cancelled:stale});
    const duration = performance.now() - startTime;
    D.check(!stale(), '数据已变化，请重新预览');
    const lines = next.map(s => {
      const args = [s.a, s.b].filter(Number.isFinite);
      if (s.passes) args.push(s.passes + ' 轮');
      if (s.fill) args.push(s.fill === 'linear' ? '线性插值' : '保形插值');
      return (s.enabled ? '' : '已停用 · ') + D.ops[s.op] + (args.length ? '  (' + args.join(', ') + ')' : '');
    });
    const notes = [next.length ? '替换处理步骤 ' + steps.length + ' → ' + next.length : '空方案将移除全部处理步骤，可撤销。'];
    if (book.origin && next.some(s => s.enabled && (isOutOp(s.op) || isBgOp(s.op)))) notes.push('上游可能已预处理，请核对是否重复去尖峰或扣背景。');
    if (physical) notes.push('X 单位（参数 / 数据）为 ' + (recipe.xUnit || '未标明') + ' / ' + (mapping.xUnit || '未标明') + '，请核对范围。');
    if (next.some(s => s.enabled && s.op.startsWith('ref'))) notes.push('参考列按当前所选序列的顺序编号，请核对。');
    if (align) notes.unshift('X 范围联动已开启，将采用 Raman / PL 的裁剪范围。');
    const before = {steps, autoFullRange, result, undo:undo.slice(), redo:redo.slice(), lastDuration, last:cropLink?.last};
    return {
      summary: [book.fileName + ' · ' + sheet().name, ...notes, ...lines].join('\n'),
      check() {
        D.check(!stale() && !state.loading && linkedStudio() === linked, '数据或联动状态已变化，请重新预览');
        currentRecipe();
      },
      commit(joint) {
        change(next, action, recipe.autoFullRange, joint, {data:prepared, duration});
        if (joint && linked) cropLink.last = linked.linkedCropRange;
        if (!joint) note('参数已更新，启用 ' + next.filter(s => s.enabled).length + ' 步，可撤销');
      },
      restore() {
        ({steps, autoFullRange, result, undo, redo, lastDuration} = before);
        if (cropLink) cropLink.last = before.last;
        refresh();
      },
    };
  }
  let canSaveRecipe = false;
  const unregisterRecipes = recipes.register('matrix', {
    read: backupRecipe, prepare: prepareRecipe, loaded: () => !!book, busy: () => !!state.loading,
    source: () => book.fileName, top: topEntry,
    prepareHistory(action) {
      const entry = topEntry(action);
      return prepareRecipe({...currentRecipe(), steps:entry.steps, autoFullRange:entry.autoFullRange}, null, action);
    },
    update({available, status, canSave, undoLabel, redoLabel}) {
      $('Undo').textContent = undoLabel;
      $('Redo').textContent = redoLabel;
      canSaveRecipe = canSave;
      const slot = book ? $('RecipeSlot') : $('WelcomeRecipes');
      if ($('SharedRecipes').parentNode !== slot) slot.append($('SharedRecipes'));
      if (!book) $('ExportRecipe').disabled = !canSave;
      $('LastRow').hidden = !available;
      $('RecipeScope').textContent = status;
    },
  });
  window.addEventListener('pagehide', unregisterRecipes, {once:true});
  click('SaveTemplate', () => {
    localStorage.setItem('pv10.data.mapping', JSON.stringify(mapping));
    note('导入模板已保存在当前浏览器');
  });
  click('Template', () => {
    const m = JSON.parse(localStorage.getItem('pv10.data.mapping'));
    D.check(m, '尚未保存模板');
    invalidate();
    loadMap(m);
  });
  $('Op').onchange = () => {
    hint();
    const op = $('Op').value;
    if (D.algorithms[op]) return;
    if (op === 'crop' && result) {
      const q = D.stats(result.x);
      $('A').value = q.min;
      $('B').value = q.max;
    } else $('A').value = /smooth|hampel/.test(op) ? 5 : 1;
  };
  click('Add', () => {
    const next = steps.slice(),
      i = +$('Add').dataset.index;
    const s = {
      op: $('Op').value,
      enabled: true,
      a: $('A').parentElement.hidden ? null : $('A').valueAsNumber,
      b: $('B').parentElement.hidden ? null : $('B').valueAsNumber,
      time: new Date().toISOString(),
    };
    if (Number.isInteger(i) && steps[i]?.op === s.op && isOutOp(s.op)) {
      s.passes = steps[i].passes;
      s.fill = steps[i].fill;
    }
    if (Number.isInteger(i)) next[i] = s;
    else next.push(s);
    validateStepInputs(s, ['A', 'B']);
    return change(next);
  });
  for (const action of ['undo','redo']) {
    click(action === 'undo' ? 'Undo' : 'Redo', () => recipes.history(action, () => {
      const entry = topEntry(action);
      return change(entry.steps, action, entry.autoFullRange);
    }));
  }
  click('Reset', () => change([]));
  click('Plot', plot);
  click('Raw', preview);
  click('ResultState', () => $('Quality').click());
  function isIssueResolved(item, r, m = mapping) {
    if (!r) return false;
    const msg = String(item?.[2] || '');
    if (msg === '非均匀间距') return D.grid(r.x).uniform;
    if (msg === 'X 重复或折返，保留采集顺序') return D.grid(r.x).mono;
    if (msg === '重复 X') return new Set(r.x).size === r.x.length;
    if (msg === '缺失或无效 Y') {
      if (m) {
        const rawCol = item[m.transpose ? 0 : 1];
        const j = m.ys.indexOf((rawCol || 0) - 1);
        if (j >= 0 && r.Y[j]) return r.Y[j].every(Number.isFinite);
      }
      return r.Y.every(y => y.every(Number.isFinite));
    }
    return false;
  }
  function activeIssues(r, m = mapping) {
    return r ? r.issues.filter(item => !isIssueResolved(item, r, m)) : [];
  }
  function estimateUniformStep(x, colCount) {
    const diffs = [];
    for (let i = 1; i < x.length; i++) {
      const d = Math.abs(x[i] - x[i - 1]);
      if (Number.isFinite(d) && d > 0) diffs.push(d);
    }
    if (!diffs.length) return null;
    diffs.sort((a, b) => a - b);
    const span = Math.abs(x.at(-1) - x[0]);
    const mid = diffs[diffs.length >> 1] || span / Math.max(1, x.length - 1);
    let step = Number(mid.toPrecision(4));
    const maxN = Math.max(2, Math.floor(2000000 / Math.max(1, colCount)));
    if (span / step + 1 > maxN) step = Number((span / (maxN - 1) * 1.01).toPrecision(4));
    return step > 0 && Math.floor(span / step + 1e-10) + 1 >= 2 ? step : null;
  }
  function insertPrepIndex(next) {
    let idx = 0;
    while (idx < next.length && ['crop', 'sort', 'merge', 'linear', 'pchip'].includes(next[idx].op)) idx++;
    return idx;
  }
  function suggestIssueFix(item, r, currentSteps, m = mapping) {
    if (isIssueResolved(item, r, m)) return { resolved: true };
    const msg = String(item?.[2] || '');
    const now = () => new Date().toISOString();
    const makeFix = (key, phase, label, title, mutate, alt = null) => ({
      key,
      phase,
      label,
      title,
      mutate,
      alt,
      apply: () => {
        const next = structuredClone(pendingSteps || currentSteps);
        mutate(next);
        return change(next);
      },
    });
    if (msg === '非均匀间距') {
      const stepSize = estimateUniformStep(r.x, r.Y.length);
      if (!Number.isFinite(stepSize) || stepSize <= 0) return null;
      return makeFix(
        'prep:resample',
        'prep',
        '一键重采样',
        '添加等步长重采样（步长 ' + num(stepSize) + '）',
        (next) => {
          if (!D.grid(r.x).mono && !next.some(s => s.enabled && (s.op === 'sort' || s.op === 'merge'))) {
            next.splice(insertPrepIndex(next), 0, { op: 'sort', a: null, b: null, enabled: true, time: now() });
          }
          if (r.Y.some(y => y.some(v => !Number.isFinite(v))) && !next.some(s => s.enabled && (s.op === 'pchip' || s.op === 'linear'))) {
            next.splice(insertPrepIndex(next), 0, { op: 'pchip', a: null, b: null, enabled: true, time: now() });
          }
          const existing = next.findIndex(s => s.op === 'resample');
          if (existing >= 0 && !next[existing].enabled) next[existing] = { ...next[existing], a: stepSize, enabled: true, time: now() };
          else if (existing < 0) next.splice(insertPrepIndex(next), 0, { op: 'resample', a: stepSize, b: null, enabled: true, time: now() });
        },
      );
    }
    if (msg === 'X 重复或折返，保留采集顺序' || msg === '重复 X') {
      const hasDup = new Set(r.x).size < r.x.length;
      const op = msg === '重复 X' || hasDup ? 'merge' : 'sort';
      return makeFix(
        'prep:' + op,
        'prep',
        op === 'merge' ? '重复 X 取均值' : '按 X 升序',
        op === 'merge' ? '合并重复 X 坐标并取均值' : '按 X 坐标升序重排',
        (next) => {
          if (next.some(s => s.enabled && s.op === op)) return;
          const pos = next.findIndex(s => s.op !== 'crop');
          next.splice(pos < 0 ? next.length : pos, 0, { op, a: null, b: null, enabled: true, time: now() });
        },
      );
    }
    if (msg === '缺失或无效 Y') {
      return makeFix(
        'prep:pchip',
        'prep',
        'PCHIP 补缺',
        '使用 PCHIP 插值补全缺失或无效 Y 值',
        (next) => {
          if (next.some(s => s.enabled && (s.op === 'pchip' || s.op === 'linear'))) return;
          next.splice(insertPrepIndex(next), 0, { op: 'pchip', a: null, b: null, enabled: true, time: now() });
        },
      );
    }
    const mStep = /^第\s*(\d+)\s*步\s*·\s*.+?\s*·\s*(.+)$/.exec(msg);
    if (!mStep) return null;
    const stepIdx = Number(mStep[1]) - 1;
    const noteText = mStep[2];
    const step = currentSteps[stepIdx];
    if (!step || !step.enabled) return null;
    const algo = D.algorithms[step.op];
    const patchStep = (patch) => (next) => {
      if (!next[stepIdx]) return;
      next[stepIdx] = { ...next[stepIdx], ...patch, enabled: true, time: now() };
    };
    if (noteText.includes('局部峰顶下降明显')) {
      const adaptiveAlt = step.op !== 'sm_adaptive' && r.x.length >= 9
        ? {
            label: '改用保峰 SG',
            title: '将第 ' + (stepIdx + 1) + ' 步改为自适应双窗 SG 保峰平滑',
            apply: () => {
              const next = structuredClone(pendingSteps || currentSteps);
              if (!next[stepIdx]) return;
              next[stepIdx] = { op: 'sm_adaptive', a: 13, b: 3, enabled: true, time: now() };
              return change(next);
            },
          }
        : null;
      if (step.op === 'smooth' || algo?.window) {
        const min = algo?.p1?.min ?? 3, max = algo?.p1?.max ?? 501;
        let nextA = Math.max(min, Math.round(step.a * 0.5));
        if (nextA % 2 === 0) nextA = nextA + 1 <= max ? nextA + 1 : nextA - 1;
        if (nextA >= step.a && step.a > min) nextA = Math.max(min, step.a - 2);
        if (nextA < step.a) {
          return makeFix(
            'step:' + stepIdx,
            'step',
            '缩小窗口 → ' + nextA,
            '将第 ' + (stepIdx + 1) + ' 步窗口由 ' + step.a + ' 缩小为 ' + nextA,
            patchStep({ a: nextA }),
            adaptiveAlt,
          );
        }
      } else if (step.op === 'sm_fft' && algo?.p1) {
        const nextA = Math.min(algo.p1.max, Number((step.a * 1.5).toPrecision(3)));
        if (nextA > step.a) {
          return makeFix(
            'step:' + stepIdx,
            'step',
            '提高截止频率 → ' + nextA,
            '将第 ' + (stepIdx + 1) + ' 步截止频率由 ' + step.a + ' 提高到 ' + nextA,
            patchStep({ a: nextA }),
            adaptiveAlt,
          );
        }
      } else if (step.op === 'sm_ema' && algo?.p1) {
        const nextA = Math.max(algo.p1.min, Math.round(step.a * 0.5));
        if (nextA < step.a) {
          return makeFix(
            'step:' + stepIdx,
            'step',
            '缩小窗长 → ' + nextA,
            '将第 ' + (stepIdx + 1) + ' 步等效窗长由 ' + step.a + ' 缩小为 ' + nextA,
            patchStep({ a: nextA }),
            adaptiveAlt,
          );
        }
      } else if (algo?.p1 && Number.isFinite(step.a)) {
        const factor = step.op === 'sm_whittaker' ? 0.25 : 0.6;
        const nextA = Math.max(algo.p1.min, Number((step.a * factor).toPrecision(3)));
        if (nextA < step.a) {
          return makeFix(
            'step:' + stepIdx,
            'step',
            '减弱平滑 → ' + nextA,
            '将第 ' + (stepIdx + 1) + ' 步平滑参数由 ' + step.a + ' 调整为 ' + nextA,
            patchStep({ a: nextA }),
            adaptiveAlt,
          );
        }
      }
      if (adaptiveAlt) {
        return makeFix(
          'step:' + stepIdx,
          'step',
          adaptiveAlt.label,
          adaptiveAlt.title,
          patchStep({ op: 'sm_adaptive', a: 13, b: 3 }),
        );
      }
    }
    if (noteText.includes('扣背景后负偏较多')) {
      if (step.op === 'bg_asls' && algo?.p2 && step.b > algo.p2.min) {
        const nextB = Math.max(algo.p2.min, Number((step.b * 0.2).toPrecision(2)));
        if (nextB < step.b) {
          return makeFix(
            'step:' + stepIdx,
            'step',
            '降低 p → ' + nextB,
            '降低非对称惩罚 p 以减少负偏',
            patchStep({ b: nextB }),
          );
        }
      } else if (['bg_poly', 'bg_modpoly', 'bg_imodpoly'].includes(step.op) && algo?.p1 && step.a > algo.p1.min) {
        const nextA = step.a - 1;
        return makeFix(
          'step:' + stepIdx,
          'step',
          '降低阶数 → ' + nextA,
          '降低多项式阶数以减少过拟合负偏',
          patchStep({ a: nextA }),
        );
      } else if (step.op !== 'bg_rubberband') {
        return makeFix(
          'step:' + stepIdx,
          'step',
          '改用橡皮筋基线',
          '将第 ' + (stepIdx + 1) + ' 步改为橡皮筋下凸包基线，减少负偏',
          patchStep({ op: 'bg_rubberband', a: 2, b: null }),
        );
      }
    }
    if (noteText.includes('修复比例超过 5%')) {
      if (['out_movmedian', 'out_posspike', 'out_iqr', 'out_movmean'].includes(step.op) && algo?.p2 && step.b < algo.p2.max) {
        const nextB = Math.min(algo.p2.max, Math.round(step.b * 1.5 * 10) / 10);
        if (nextB > step.b) {
          return makeFix(
            'step:' + stepIdx,
            'step',
            '提高阈值 → ' + nextB,
            '提高尖峰判定阈值以减少误修',
            patchStep({ b: nextB }),
          );
        }
      } else if (['out_whitaker', 'out_median'].includes(step.op) && algo?.p1 && step.a < algo.p1.max) {
        const nextA = Math.min(algo.p1.max, Math.round(step.a * 1.5 * 10) / 10);
        if (nextA > step.a) {
          return makeFix(
            'step:' + stepIdx,
            'step',
            '提高阈值 → ' + nextA,
            '提高尖峰判定阈值以减少误修',
            patchStep({ a: nextA }),
          );
        }
      } else if (step.op === 'hampel') {
        return makeFix(
          'step:' + stepIdx,
          'step',
          '放宽阈值 → 5',
          '将第 ' + (stepIdx + 1) + ' 步改为 MAD 阈值 5',
          patchStep({ op: 'out_movmedian', a: step.a || 7, b: 5, passes: 1, fill: 'pchip' }),
        );
      }
    }
    return null;
  }
  click('Quality', () => {
    const r = result, m = mapping, marks = spikeMarks(r,m);
    const columns = new Map(m.ys.map((c,j) => [c+1,j]));
    const current = $('Series').selectedIndex;
    const count = marks.total;
    const activeCount = activeIssues(r, m).length;
    const groups = [
      ['提示', activeCount], ['逐步检验', r.diagnostics.length], ['修复点', count],
    ];
    let section = r.issues.length ? 0 : 1, page = 0;
    const size = 100;
    tab(`<section class="dw-review">
      <div class="dw-review-bar" role="group" aria-label="质量记录">
        ${groups.map(([name,n],i) => '<button type="button" data-section="'+i+'">'+name+' · '+n+'</button>').join('')}
        <button type="button" id="dwFixAll" hidden></button>
        <label><input type="checkbox" id="dwCurrentOnly"> 仅当前列</label>
      </div>
      <div id="dwReviewRows" tabindex="0"></div>
      <div class="dw-review-bar"><span id="dwReviewPage" role="status"></span>
        <button type="button" id="dwReviewPrev">上一页</button><button type="button" id="dwReviewNext">下一页</button>
      </div>
      <p class="dw-hint" id="dwReviewHelp"></p>
    </section>`);
    const panel = $('Table').querySelector('.dw-review');
    const headers = [['源行','源列','质量提示','修复建议'], filterHeader, ['序列','X','原始强度','修复前','修复后','方法']];
    const help = [
      '提示供复核，原始数据保持不变。点击列号返回图表，或点击修复建议一键调整参数。',
      'σ 表示局部去趋势后的高频波动。RMS 仅比较本步前后。显著负偏指低于 −3σ 的点。破折号表示不适用或数据不足。',
      '仅列出可定位到原始行的修复点。同一点多次修复时显示最后一次，完整步骤请查阅 Excel。'
    ];
    const issueColumn = row => columns.get(row[m.transpose ? 0 : 1]);
    const collectFixes = () => {
      const seen = new Map();
      for (const item of r.issues) {
        const fix = suggestIssueFix(item, r, steps, m);
        if (fix && !fix.resolved && !seen.has(fix.key)) seen.set(fix.key, fix);
      }
      return [...seen.values()];
    };
    let records;
    function render(reset = false) {
      if (reset) {
        page = 0;
        const only = $('CurrentOnly').checked;
        if (section === 0) records = only ? r.issues.filter(row => issueColumn(row) === current) : r.issues;
        if (section === 1) records = only ? r.diagnostics.filter(q => q.j === current) : r.diagnostics;
        if (section === 2) {
          records = [];
          marks.byColumn.forEach((col,j) => {
            if (!only || j === current) for (const point of col.values()) records.push({j,point});
          });
        }
      }
      const pendingFixes = section === 0 ? collectFixes() : [];
      const fixAllBtn = $('FixAll');
      if (fixAllBtn) {
        fixAllBtn.hidden = pendingFixes.length === 0;
        fixAllBtn.textContent = '一键修复全部 (' + pendingFixes.length + ')';
        fixAllBtn.title = '合并应用全部 ' + pendingFixes.length + ' 项修复建议（支持一次撤销）';
      }
      const start = page*size, end = Math.min(start+size, records.length);
      panel.querySelectorAll('[data-section]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.section === section)));
      const rows = records.slice(start,end).map((item,k) => {
        const j = section === 0 ? issueColumn(item) : item.j;
        const p = item.point;
        const fix = section === 0 ? suggestIssueFix(item, r, steps, m) : null;
        const values = section === 0 ? item : section === 1 ? filterRow(item,m) :
          [m.names[j], p.x, p.y, p.before, p.after, D.ops[p.op]];
        const action = j == null ? '—' : '<button type="button" data-jump="'+(start+k)+'" title="'+esc(m.names[j])+'">查看第 '+(j+1)+' 列</button>';
        const fixCell = section === 0
          ? '<td>'+(fix?.resolved
            ? '<span class="dw-fix-resolved">已由后续步骤处理</span>'
            : fix
              ? '<span class="dw-fix-group"><button type="button" class="dw-fix-btn" data-fix="'+(start+k)+'" title="'+esc(fix.title)+'">'+esc(fix.label)+'</button>' +
                (fix.alt ? '<button type="button" class="dw-fix-btn dw-fix-alt" data-fix-alt="'+(start+k)+'" title="'+esc(fix.alt.title)+'">'+esc(fix.alt.label)+'</button>' : '') +
                '</span>'
              : '—')+'</td>'
          : '';
        return '<tr><td>'+action+'</td>'+values.map(v => '<td>'+esc(typeof v === 'number' ? num(v) : v ?? '—')+'</td>').join('')+fixCell+'</tr>';
      });
      $('ReviewRows').innerHTML = rows.length ? '<table><tr><th>图表</th>'+headers[section].map(h => '<th>'+esc(h)+'</th>').join('')+'</tr>'+rows.join('')+'</table>' :
        '<p class="dw-review-empty">'+['没有需要复核的提示','去尖峰、扣背景或平滑后可查看逐步检验','没有可定位的修复点'][section]+'</p>';
      $('ReviewRows').scrollTop = 0;
      $('ReviewHelp').textContent = help[section];
      $('ReviewPage').textContent = records.length ? (start+1)+'–'+end+' / '+records.length : '0 条记录';
      $('ReviewPrev').disabled = !page;
      $('ReviewNext').disabled = end === records.length;
    }
    $('CurrentOnly').onchange = () => render(true);
    panel.onclick = guard(async e => {
      const b = e.target.closest('button');
      if (!b || dirty || calculating || r !== result) return;
      if (b.dataset.section != null) { section = +b.dataset.section; render(true); }
      else if (b.id === 'dwFixAll') {
        const list = collectFixes();
        if (!list.length) return;
        const next = structuredClone(pendingSteps || steps);
        for (const fix of list.filter(f => f.phase === 'step')) fix.mutate(next);
        for (const fix of list.filter(f => f.phase === 'prep')) fix.mutate(next);
        await change(next);
        if (result) $('Quality').click();
        note('已批量应用 ' + list.length + ' 项修复建议');
      } else if (b.dataset.fix != null) {
        const fix = suggestIssueFix(records[+b.dataset.fix], r, steps, m);
        if (!fix || fix.resolved) return;
        await fix.apply();
        if (result) $('Quality').click();
        note('已应用修复建议：' + fix.label);
      } else if (b.dataset.fixAlt != null) {
        const fix = suggestIssueFix(records[+b.dataset.fixAlt], r, steps, m);
        if (!fix?.alt) return;
        await fix.alt.apply();
        if (result) $('Quality').click();
        note('已应用修复建议：' + fix.alt.label);
      } else if (b.dataset.jump != null) {
        const item = records[+b.dataset.jump];
        $('Series').selectedIndex = section === 0 ? issueColumn(item) : item.j;
        $('View').value = 'curve';
        if (item.point) {
          $('ShowOutliers').checked = true;
          $('Position').value = item.point.x;
        }
        lastPlotXKey = '';
        plot();
        $('Series').focus();
        if (item.point) {
          const series = chart.getOption().series;
          const seriesIndex = series.findIndex(v => v.name === '异常点 · 原始');
          const dataIndex = series[seriesIndex]?.data.findIndex(v => v[0] === item.point.x && v[1] === item.point.y);
          if (dataIndex >= 0) chart.dispatchAction({type:'showTip',seriesIndex,dataIndex});
          note('X '+num(item.point.x)+' · 修复前 '+num(item.point.before)+' → '+num(item.point.after) +
            (dataIndex >= 0 ? '' : ' · 当前坐标或单位已变化，请核对原始表'));
        }
      } else { page += b.id === 'dwReviewNext' ? 1 : -1; render(); }
    });
    render(true);
  });
  click('Stats', () => tab(table(statistics(result, mapping))));
  click('Area', integrate);
  for (const id of ['Excel', 'Csv', 'Png']) click(id, () => exportData(id));
  click('Separate', () => {
    const rows = processed(result, mapping);
    D.check(mapping.ys.length <= 200, '拆分导出限 200 条序列');
    const tabs = workbook(result, mapping, sheet());
    mapping.names.forEach((n, i) => {
      const role = (i % 6) + 1;
      tabs.push({
        name: 'Series_' + (i + 1),
        rows: rows.map((r) => [r[0], r[i + 1]]),
        freezeAxis: true,
        headerRows: mapping.row ? 2 : 1,
        tabRole: role,
        columnRoles: ['axis', role],
      });
    });
    download(tabs, ExportNames.file(book.fileName, 'series', 'xlsx', { simulated: book.demo }));
  });
  async function batch(align) {
    const m = mapping, token = calculationId, layout = sheetLayout(sheet());
    const dialog = $('BatchDialog'), rows = $('BatchRows'), confirm = $('BatchConfirm');
    const entries = [], prepared = new Map();
    const began = performance.now();
    const update = () => {
      const n = entries.filter(e => e.box.checked && !e.box.disabled).length;
      $('BatchScope').textContent = '已选 ' + n + ' / ' + entries.length + ' 张 · ' +
        steps.filter(s => s.enabled).length + ' 个处理步骤' + (align ? ' · 按首表网格对齐' : '');
      confirm.disabled = n < (align ? 2 : 1);
    };
    rows.onchange = null;
    rows.replaceChildren();
    $('BatchHelp').textContent = '沿用当前参数，辅助表默认不选。' + (align ? '按首张选中表的公共区间对齐，其他表线性插值，不外推。' : '');
    for (const id of ['BatchAll','BatchNone']) {
      $(id).disabled = true;
      $(id).onclick = () => {
        for (const {box,t} of entries) box.checked = id === 'BatchAll' && !box.disabled && (!isMetaSheet(t.name) || t === sheet());
        update();
      };
    }
    $('BatchTitle').textContent = align ? '对齐与导出预检' : '批量导出预检';
    confirm.textContent = align ? '对齐并导出' : '导出选中表';
    dialog.returnValue = '';
    const closed = new Promise(resolve => dialog.addEventListener('close', () => {
      rows.onchange = null;
      $('BatchAll').onclick = $('BatchNone').onclick = null;
      resolve();
    }, {once:true}));
    dialog.showModal();
    confirm.disabled = true;
    $('BatchScope').textContent = '正在检查各表的坐标、单位和参数…';
    await new Promise(resolve => requestAnimationFrame(resolve));
    for (const [i,t] of book.sheets.entries()) {
      if (!dialog.open || token !== calculationId || dirty) { dialog.close(); return; }
      let reason = '';
      if (sheetLayout(t) !== layout) reason = '表头、列数、单位或坐标行不同';
      else {
        try {
          const result = await compute(t.rows,m,steps,false,{cancelled:() => !dialog.open || token !== calculationId});
          prepared.set(t,result);
        }
        catch (e) { reason = e.message; }
      }
      const label = document.createElement('label'), box = document.createElement('input');
      box.type = 'checkbox';
      box.disabled = !!reason;
      box.checked = !reason && (batchSelection ? batchSelection.has(t) : !isMetaSheet(t.name) || t === sheet());
      const dim = D.orient(t.rows,m.transpose);
      const warnCount = !reason && prepared.has(t) ? activeIssues(prepared.get(t), m).length : 0;
      const statusText = reason || (warnCount ? '兼容 · ' + warnCount + ' 项提示' : '兼容');
      label.append(box, t.name + ' · ' + Math.max(0,dim.length-m.headerRows) + ' × ' +
        Math.max(0,dim.reduce((n,row) => Math.max(n,row.length),0)-1) + ' · ' + statusText);
      rows.append(label);
      entries.push({box,t});
    }
    $('BatchAll').disabled = $('BatchNone').disabled = false;
    rows.onchange = update;
    update();
    await closed;
    if (dialog.returnValue !== 'apply') return;
    D.check(token === calculationId && !dirty && m === mapping, '数据已变化，请重新预检');
    const selected = entries.filter(e => e.box.checked && !e.box.disabled).map(e => e.t);
    D.check(selected.length >= (align ? 2 : 1), '请勾选兼容工作表');
    batchSelection = new Set(selected);
    const computed = [];
    const groupTabs = [];
    const outSummary = [['Sheet', 'Index', 'Series', m.second, 'Outlier_Count', 'Outlier_Percent', 'RMS_Residual', 'Repair_Events']];
    const statSummary = [['Sheet', '序列', 'N', 'Mean', 'SD', 'SEM', 'Min', 'Median', 'Max']];
    selected.forEach((t) => {
      const r = prepared.get(t);
      computed.push(r);
      const role = sheetTabRole(t.name);
      groupTabs.push({
        name: t.name.slice(0, 31),
        rows: processed(r, m),
        freezeAxis: true,
        headerRows: m.row ? 2 : 1,
        tabRole: role,
        columnRoles: ['axis', ...m.names.map(() => role)],
      });
      outSummary.push(...outlierSummaryRows(r, m, t.name));
      r.stats.forEach((s, j) => statSummary.push([t.name, m.names[j], s.n, s.mean, s.sd, s.sem, s.min, s.median, s.max]));
    });
    const pipe = formatPipelineOverview(steps);
    const summaryText = summarizeSteps(steps);
    const roleColorTag = (name) =>
      /^Group_1$/i.test(name)
        ? ' [蓝]'
        : /^Group_2$/i.test(name)
          ? ' [棕]'
          : /^Group_3$/i.test(name)
            ? ' [青]'
            : /^Groups_Mean_Matrix$/i.test(name)
              ? ' [紫]'
              : ' [青绿]';
    const reviews = computed.flatMap((r, i) => r.diagnostics.map(q => [selected[i].name, ...filterRow(q, m)]));
    const batchSheetGuide = [
      reviews.length ? 'Filter_Diagnostics [灰]: 各工作表逐步检验与复核提示' : '',
      'Overview [灰蓝]: 批量处理参数与溯源',
      align ? 'Aligned [紫]: 公共区间线性对齐合并矩阵' : '',
      selected.map((t) => t.name + roleColorTag(t.name)).join(' / ') +
        ': 各表处理后数据矩阵（首列灰蓝 X 轴，可直接导入 OriginPro）',
      'Outlier_Summary [玫红]: 各表异常点与残差统计',
      'Statistics [靛蓝]: 各表统计量',
      'Processing_Log [灰蓝]: 处理步骤记录',
      align ? 'Alignment [灰]: 公共区间对齐参考网格参数' : '',
    ]
      .filter(Boolean)
      .join('；');
    const tabs = [
      {
        name: 'Overview',
        tabRole: 'reference',
        freezeAxis: true,
        rows: [
          ['Field', 'Value'],
          ['Export_Type', align ? 'aligned_batch' : 'processed_batch'],
          ['Processing_Status', pipe.activeSteps.length ? '【批量已处理 / BATCH FILTERED】' : book.origin ? '【上游输入 / BATCH DERIVED】' : '【原始数据 / BATCH RAW】'],
          [
            'Processing_Summary',
            '【重要提示】本工作簿包含全部批量工作表（' +
              selected.map((t) => t.name).join(', ') +
              '）的处理结果（源文件：' +
              book.fileName +
              '）。处理流程：' +
              summaryText,
          ],
          ['Processed_Group_Sheets', selected.map((t) => t.name).join(', ')],
          ['Workbook_Sheet_Guide', batchSheetGuide],
          ['File', book.fileName],
          ['SHA256', book.hash],
          ['Data_Type', book.demo ? '仿真示例数据 (Simulation)' : book.origin ? '派生光谱矩阵 (Derived)' : '外部导入，性质未核实 (Imported)'],
          ['Source', book.demo ? 'simulation' : book.origin ? 'derived' : 'unknown'],
          ['Source_Metadata', JSON.stringify(book.origin || {})],
          ['Spectral_Mode', $('Mode').value],
          ['Optical_Angles', $('Angles').checked ? 'yes' : 'no'],
          ['Crop_Range', pipe.cropRange],
          ['Outlier_Method', pipe.outlier],
          ['Baseline_Method', pipe.baseline],
          ['Smooth_Method', pipe.smooth],
          ['Version', '10.1.0'],
          ['Export UTC', new Date().toISOString()],
          ['X', axisLabel(m.title, m.xUnit)],
          ['Y', axisLabel(m.value, result.unit)],
        ],
      },
      ...groupTabs,
      {
        name: 'Outlier_Summary',
        rows: outSummary,
        freezeAxis: true,
        tabRole: 'warning',
        columnRoles: ['reference', 'axis', 'axis', 'support', 'warning', 'warning', 'metric', 'metric'],
      },
      {
        name: 'Statistics',
        rows: statSummary,
        freezeAxis: true,
        tabRole: 'metric',
        columnRoles: ['reference', 'axis', 'support', 'metric', 'metric', 'metric', 'support', 'support', 'support'],
      },
      {
        name: 'Processing_Log',
        rows: [[...logHeader, 'Sheet'], ...computed.flatMap((r,i) => r.log.map(row => [...row,selected[i].name]))],
        freezeAxis: true,
        tabRole: 'reference',
        columnRoles: [...logRoles, 'reference'],
      },
    ];
    if (reviews.length) tabs.push({name: 'Filter_Diagnostics', rows: [['Sheet', ...filterHeader], ...reviews], freezeAxis: true, tabRole: 'support'});
    if (align) {
      D.check(computed.length >= 2, '请选择至少两张表');
      const merged = D.align(computed);
      tabs.splice(1, 0, {
        name: 'Aligned',
        rows: [
          [
            xTitle(),
            ...selected.flatMap((t) => m.names.map((n) => t.name + ' · ' + axisLabel(n, result.unit))),
          ],
          ...merged.x.map((x, i) => [x, ...merged.Y.map((y) => y[i])]),
        ],
        columnRoles: ['axis', ...selected.flatMap((t, i) => m.names.map(() => i + 1))],
        freezeAxis: true,
        tabRole: 'mean',
      });
      tabs.push({
        name: 'Alignment',
        rows: [
          ['Field', 'Value'],
          ['Method', 'Linear, common domain, first table grid'],
          ['Reference', selected[0].name],
          ['Start', merged.x[0]],
          ['End', merged.x.at(-1)],
          ['Aligned_Points', merged.x.length],
        ],
        freezeAxis: true,
        tabRole: 'support',
      });
    }
    download(
      tabs,
      ExportNames.file(book.fileName, align ? 'aligned' : 'batch_processed', 'xlsx', { simulated: book.demo }),
    );
    const repairs = computed.reduce((sum,r) => sum + spikeMarks(r,m).total,0);
    note('已生成 ' + selected.length + ' 张表 · ' + steps.filter(s=>s.enabled).length + ' 步 · 修复 ' + repairs +
      ' 点 · ' + (performance.now()-began).toFixed(0) + ' ms');
  }
  click('Align', () => batch(true));

  $('WeakSelect').onchange = guard(() => {
    const val = $('WeakSelect').value;
    if (val === 'linear') {
      weakPeak = false;
    } else {
      weakPeak = true;
      weakMode = val;
    }
    syncWeakUI();
    if (!dirty) plot();
  });
  $('WeakCap').oninput = guard(() => {
    weakCap = +$('WeakCap').value;
    $('WeakCapVal').textContent = weakCap + '%';
    if (!dirty && weakPeak && weakMode === 'cap') rafPlot();
  });
  $('ViewTabs').onclick = guard((e) => {
    const btn = e.target.closest('.dw-view-pill');
    if (!btn) return;
    $('View').value = btn.dataset.view;
    plot();
    rememberView();
  });
  click('PrevSeries', () => {
    const sel = $('Series');
    if (!sel.options.length) return;
    sel.selectedIndex = (sel.selectedIndex - 1 + sel.options.length) % sel.options.length;
    plot();
  });
  click('NextSeries', () => {
    const sel = $('Series');
    if (!sel.options.length) return;
    sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
    plot();
  });
  $('Position').onchange = guard(() => {
    if (!dirty && $('View').value === 'profile') plot();
  });
  $('Angles').onchange = guard(() => {
    if (!dirty && $('View').value === 'profile') plot();
  });
  $('ShowOutliers').onchange = guard(plot);
  $('ShowBaseline').onchange = guard(plot);
  $('Series').onchange = guard(() => {
    plot();
  });
  function rememberView() {
    try { localStorage.setItem('pv10.data.view', $('View').value); } catch {}
  }
  $('View').onchange = guard(() => { plot(); rememberView(); });
  for (const id of ['Font', 'Width', 'Ticks', 'Legend']) $(id).onchange = guard(plot);
  $('Palette').onchange = guard(() => {
    try {
      localStorage.setItem('pv10.data.palette', $('Palette').value);
    } catch {}
    plot();
  });
  try {
    const savedSplit = Number(localStorage.getItem('pv10.data.split'));
    if (savedSplit >= 30 && savedSplit <= 68) split = savedSplit;
    const savedPal = localStorage.getItem('pv10.data.palette');
    if (savedPal && COLORMAPS[savedPal]) $('Palette').value = savedPal;
  } catch {}
  click('Pin', () => {
    const j = $('Series').selectedIndex;
    if (pins.includes(j)) pins = pins.filter((i) => i !== j);
    else {
      D.check(pins.length < 4, '最多固定 4 条');
      pins.push(j);
    }
    if (!['curve', 'heat'].includes($('View').value)) $('View').value = mapping.ys.length > 1 ? 'heat' : 'curve';
    plot();
  });
  click('BoxZoom', () => {
    boxZoomOn = !boxZoomOn;
    $('BoxZoom').setAttribute('aria-pressed', String(boxZoomOn));
    if (!dirty && chart) {
      chart.dispatchAction({ type: 'takeGlobalCursor', key: 'dataZoomSelect', dataZoomSelectActive: boxZoomOn });
      plot();
    }
  });
  click('Restore', () => $('Chart').ondblclick());
  click('Auto', () => chart.dispatchAction({ type: 'dataZoom', dataZoomIndex: 1, start: 0, end: 100 }));
  click('Lock', () => {
    locked = !locked;
    $('Lock').textContent = locked ? '解锁缩放' : '锁定缩放';
    plot();
  });
  function mobile() {
    if (innerWidth <= 900 && !dirty) $('Body').classList.add('compact');
    $('Collapse').setAttribute('aria-expanded', String(!$('Body').classList.contains('compact')));
  }
  window.matchMedia('(max-width:900px)').addEventListener('change', mobile);
  click('Back', () => {
    $('Body').classList.add('compact');
    $('Collapse').setAttribute('aria-expanded', 'false');
  });
  click('Collapse', () => {
    const compact = $('Body').classList.toggle('compact');
    $('Collapse').setAttribute('aria-expanded', String(!compact));
  });
  click('Full', () =>
    document.fullscreenElement ? document.exitFullscreen() : $('Stage').requestFullscreen(),
  );
  function drag(id, move) {
    const e = $(id);
    e.onpointerdown = (ev) => {
      e.setPointerCapture(ev.pointerId);
      e.onpointermove = move;
    };
    e.onlostpointercapture = () => {
      e.onpointermove = null;
      if (id === 'Split') try { localStorage.setItem('pv10.data.split', String(split)); } catch {}
    };
  }
  drag('Resize', (e) =>
    root.style.setProperty('--panel', Math.max(260, Math.min(innerWidth * 0.45, e.clientX)) + 'px'),
  );
  drag('Split', (e) => {
    const b = $('Chart').getBoundingClientRect();
    split = Math.max(30, Math.min(68, ((e.clientY - b.top) * 100) / b.height));
    rafPlot();
  });
  new MutationObserver(() => {
    if (!dirty && !$('Visual').hidden) plot();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  root.addEventListener('click', e => {
    const list = e.target.closest('.dw-command-list');
    if (list && e.target.closest('button')) list.closest('details').open = false;
    if (e.target.closest('#dwDisplayMenu button')) $('DisplayMenu').open = false;
  });
  for (const pop of root.querySelectorAll('details.dw-popover')) {
    pop.addEventListener('toggle', () => {
      if (!pop.open) return;
      for (const other of root.querySelectorAll('details.dw-popover[open]')) if (other !== pop) other.open = false;
      const menu = pop.querySelector('.dw-popover-menu');
      menu.style.removeProperty('transform');
      const rect = menu.getBoundingClientRect();
      const dx = Math.max(8 - rect.left, Math.min(0, innerWidth - 8 - rect.right));
      if (dx) menu.style.transform = 'translateX(' + dx + 'px)';
    });
  }
  document.addEventListener('pointerdown', (e) => {
    for (const pop of root.querySelectorAll('details.dw-popover[open]')) {
      if (!pop.contains(e.target)) pop.open = false;
    }
  });
  let savedZoom;
  function releasePreview() {
    if (!previewRaw) return;
    previewRaw = false;
    root.removeAttribute('data-preview');
    if (dirty || $('Visual').hidden) return;
    plot();
    if (savedZoom?.length) chart.dispatchAction({ type: 'dataZoom', batch: savedZoom });
  }
  window.addEventListener('blur', releasePreview);
  document.addEventListener('visibilitychange', releasePreview);
  document.addEventListener('keyup', e => { if (e.code === 'Space') releasePreview(); });
  document.addEventListener('keydown', (e) => {
    if (!dirty && !$('Visual').hidden && !e.ctrlKey && !e.metaKey && !e.altKey &&
        !e.target.closest?.('input,textarea,select,button,summary,[contenteditable=true]')) {
      if (e.code === 'Space') {
        e.preventDefault();
        if (e.repeat || previewRaw || calculating) return;
        savedZoom = chart.getOption().dataZoom.map(({ start, end }, dataZoomIndex) => ({ start, end, dataZoomIndex }));
        previewRaw = true;
        root.dataset.preview = 'raw';
        plot();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        $(e.key === 'ArrowLeft' ? 'PrevSeries' : 'NextSeries').click();
      }
    }
    if (e.key === 'Escape' && !e.defaultPrevented && !root.querySelector('dialog[open]')) {
      if (!root.querySelector('details.dw-popover[open]') && !$('Table').hidden && !dirty &&
          !calculating && !e.target.closest?.('input,textarea,select,[contenteditable=true]')) {
        e.preventDefault();
        $('Plot').click();
        $('ResultsMenu').querySelector('summary').focus();
        return;
      }
      for (const pop of root.querySelectorAll('details.dw-popover[open]')) {
        pop.open = false;
        pop.querySelector('summary').focus();
      }
    }
  });
  document.addEventListener(
    'keydown',
    (e) => {
      if (!(e.ctrlKey || e.metaKey) || root.querySelector('dialog[open]')) return;
      if (matrixHost && ['o', 's'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        if (!e.repeat)
          matrixHost.runFileAction(e.key.toLowerCase()==='o' ? 'btnOpenProjectFile' :
            e.shiftKey ? 'btnSaveProjectAs' : 'btnSaveProjectArchive');
        return;
      }
      if (e.key.toLowerCase() === 'z' && !e.target.matches('input,textarea')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        $(e.shiftKey ? 'Redo' : 'Undo').click();
      }
      if (e.key === 'Enter' && book) {
        e.preventDefault();
        e.stopImmediatePropagation();
        $('Apply').click();
      }
    },
    true,
  );
  // Save only the explicit connection. A reopened project gets a new session key.
  let cropLink = null;
  function cropRange(list) {
    const crop = list.find(t => t.enabled && t.op === 'crop');
    return crop ? [crop.a, crop.b] : null;
  }
  function sameRange(a, b) {
    return a === b || !!(a && b && a.every((v, i) =>
      Math.abs(v - b[i]) <= 64 * Number.EPSILON * Math.max(1, Math.abs(v), Math.abs(b[i]))));
  }
  function bindCrop(key, base = null) {
    cropLink = key ? { key, base, last: matrixHost?.spectral.linkedCropRange,
      x: mapping.x, unit: mapping.xUnit, transpose: mapping.transpose } : null;
    $('CropLinkRow').hidden = !cropLink;
    $('CropLink').checked = !!cropLink;
  }
  function linkedStudio() {
    if (!cropLink) return null;
    const studio = matrixHost?.spectral;
    if (studio?.cropLinkKey !== cropLink.key || mapping?.x !== cropLink.x ||
        mapping.transpose !== cropLink.transpose || mapping.xUnit !== cropLink.unit) {
      bindCrop(null);
      note('样品或光谱坐标已改变，已断开 X 范围联动。');
      return null;
    }
    return $('CropLink').checked ? studio : null;
  }
  function pauseCrop(message) {
    $('CropLink').checked = false;
    note(message + '，已暂停 X 范围联动。');
  }
  function multipleCrops() {
    return steps.filter(t => t.enabled && t.op === 'crop').length > 1;
  }
  function pushCrop() {
    const studio = linkedStudio();
    if (!studio) return;
    const range = cropRange(steps);
    const domain = studio.spectrumZoomRange;
    if (multipleCrops()) return pauseCrop('存在多个裁剪步骤');
    if (!domain || (range && (range[1] <= domain.min || range[0] >= domain.max)))
      return pauseCrop('区间超出 Raman / PL 可显示范围');
    try {
      studio.applyCropRangeToZoom(...(range || [domain.min, domain.max]));
      cropLink.last = studio.linkedCropRange;
    } catch (err) { pauseCrop(err.message); }
  }
  // Read on activation so dragging a spectrum does not enqueue hidden calculations or undo entries.
  async function pullCrop(force = false) {
    const studio = linkedStudio();
    if (!studio || (!force && sameRange(studio.linkedCropRange, cropLink.last))) return;
    if (dirty || calculating || invalidDraft()) return pauseCrop('请先完成当前编辑');
    if (multipleCrops()) return pauseCrop('存在多个裁剪步骤');
    const link = cropLink;
    // A processed matrix sent back to Raman may itself be a subset of the source.
    const incoming = studio.linkedCropRange;
    const range = incoming || link.base;
    if (sameRange(range, cropRange(steps))) {
      link.last = studio.linkedCropRange;
      return;
    }
    try {
      await upsertQuickStep('crop', range && { op: 'crop', a: range[0], b: range[1] }, true, true);
      if (link !== cropLink) return;
      if (sameRange(range, cropRange(steps))) link.last = incoming;
      else pauseCrop('该区间无法应用于当前处理步骤');
    } catch (err) { pauseCrop(err.message); }
  }
  $('CropLink').onchange = guard(() => pullCrop(true));

  const spectralUnits = {raman_cm:'cm⁻¹', pl_nm:'nm', pl_ev:'eV'};
  function acceptExternalMatrix(payload) {
    const sheets = payload.sheetNames?.length
      ? payload.sheetNames.map((name) => ({ name, rows: payload.sheets[name] }))
      : [{ name: 'Data', rows: payload.rows }];
    const index = Math.max(
      0,
      sheets.findIndex((t) => t.name === payload.defaultSheet),
    );
    const rows = sheets[index].rows;
    const ys = rows[0].slice(1).map((_, i) => i + 1);
    const optical = String(rows[1][0]).toLowerCase() === 'angle_deg';
    const m = {
      header: 1,
      headerRows: payload.headerRows,
      units: 0,
      x: 0,
      ys,
      names: ys.map((i) => String(rows[0][i] || '列 ' + i)),
      groups: ys.map(() => ''),
      transpose: false,
      skip: false,
      row: optical ? 2 : 0,
      second: optical ? '光学角 (°)' : '采集列',
      title: rows[0][0],
      xUnit: spectralUnits[payload.spectralMode] || '',
      unit: '',
      value: '强度',
    };
    const key = payload.cropLinkKey;
    D.check(payload.isCurrent?.() !== false && (!key || key === matrixHost?.spectral?.cropLinkKey), 'Raman / PL 数据已改变，请重新传送');
    const range = key && matrixHost?.spectral.linkedCropRange;
    const initial = range ? [{ op: 'crop', enabled: true, a: range[0], b: range[1], time: new Date().toISOString() }] : [];
    const prepared = precompute(rows, m, initial);
    request++;
    note();
    start(
      {
        fileName: payload.fileName,
        demo: payload.dataKind === 'simulation',
        origin: {
          source: payload.source,
          mode: payload.spectralMode,
          sourceFileName: payload.sourceFileName,
          excitationNm: payload.excitationNm,
        },
        sheets,
      },
      m,
      initial,
      index,
      true,
      prepared,
    );
    bindCrop(key);
  }
  function send(target, integrated = false) {
    D.check(!state.loading && !dirty && result && !calculating && !invalidDraft() &&
      !root.querySelector('[data-editing]') && matrixHost, '请先完成数据载入、编辑与计算');
    const generation = calculationId;
    const r = result,
      mode = $('Mode').value,
      angles = $('Angles').checked;
    const coords = r.coords.map(D.num);
    if (angles || target === 'single')
      D.check(
        angles && mapping.row > 0 && coords.every(Number.isFinite),
        '需在映射中指定数值坐标行，并确认光学角度',
      );
    const fileName = book.origin?.sourceFileName || book.fileName,
      source = book.origin?.source || { sources: [{ fileName, sha256: book.hash }] },
      dataKind = book.demo ? 'simulation' : 'derived';
    const processing = {
      sourceData: source,
      outputUnit: r.unit,
      sheetName: sheet().name,
      parameters: mapping,
      steps,
      excitationNm: book.origin?.excitationNm,
    };
    if (target === 'single') {
      D.check(coords.length >= 3, '至少需要三个偏振角');
      const v = $('Position').valueAsNumber;
      const { min, max } = D.stats(r.x);
      if (!integrated) D.check(Number.isFinite(v) && v >= min && v <= max, 'X 超出数据范围');
      const i = r.x.reduce((k, t, j) => (Math.abs(t - v) < Math.abs(r.x[k] - v) ? j : k), 0);
      if (integrated) D.check(D.grid(r.x).mono, '积分需要严格单调坐标');
      else D.check(r.x.filter((t) => t === r.x[i]).length === 1, '该 X 有多个采样点，请先选择或合并重复点');
      const rows = coords.map((angle, j) => [angle, integrated ? D.integral(r.x, r.Y[j], true) : r.Y[j][i]]);
      D.check(
        rows.every((t) => Number.isFinite(t[1])),
        '截面含缺失值，无法发送',
      );
      if (integrated) processing.interval = [r.x[0], r.x.at(-1)];
      else processing.xPosition = r.x[i];
      matrixHost.transfer('single', {
        type: 'series',
        rows,
        label:
          ExportNames.stem(fileName) +
          ' · ' +
          (integrated ? '积分 ' + processing.interval.join(' – ') : 'X = ' + r.x[i]),
        provenance: {
          sourceType: 'matrix_filter',
          fileName,
          origin: 'matrix',
          dataKind,
          angleBasis: 'optical',
          angleUnit: 'deg',
          intensityUnit: integrated ? (r.unit || 'Y') + '·' + (mapping.xUnit || 'X') : r.unit || 'a.u.',
          processing,
        },
      });
      return;
    }
    const declared = (mapping.xUnit || mapping.title).trim().toLowerCase().replaceAll('_', ' ');
    const expected = /\bnm\b|波长/.test(declared)
      ? 'pl_nm'
      : /\bev\b|光子能量/.test(declared)
        ? 'pl_ev'
        : /raman|拉曼/.test(declared)
          ? 'raman_cm'
          : null;
    D.check(!expected || expected === mode, '所选光谱坐标与数据轴描述不一致');
    D.check(
      !mapping.xUnit || expected || (mode === 'raman_cm' && /^cm(\^-1|⁻¹|-1)$/.test(declared)),
      '该坐标单位不能直接发送为光谱',
    );
    const title = { pl_ev: 'Photon_Energy (eV)', pl_nm: 'Wavelength (nm)', raman_cm: 'Raman_Shift (cm^-1)' }[
      mode
    ];
    D.check(title, '请先明确光谱坐标，选择仅声明单位，不换算数值');
    D.check(!book.origin?.mode || book.origin.mode === mode, '光谱轴与来源不一致，请在 Raman / PL 中换算');
    matrixHost.transfer('raman', {
      type: 'filteredMatrix',
      columns: {x:r.x, Y:r.Y, labels:mapping.names, angles:angles ? coords : null, title},
      isCurrent: () => generation === calculationId && result === r && !dirty && !calculating &&
        !state.loading && !invalidDraft() && !root.querySelector('[data-editing]') &&
        $('Mode').value === mode && $('Angles').checked === angles,
      source,
      sourceFileName: fileName,
      dataKind,
      processing,
      targetSpectralMode: mode,
      fileName: ExportNames.file(fileName, 'processed', 'csv', { simulated: book.demo }),
      summary:
        steps
          .filter((t) => t.enabled)
          .map((t) => D.ops[t.op])
          .join(' → ') || '原始数据',
    }, () => {
      if (result !== r) return;
      bindCrop(matrixHost?.spectral?.cropLinkKey, cropRange(steps));
      if (multipleCrops()) pauseCrop('存在多个裁剪步骤');
    });
  }
  click('Single', () => send('single'));
  click('IntegralSingle', () => send('single', true));
  click('Raman', () => send('raman'));
  click('Pull', () => {
    const payload = matrixHost?.spectral?.buildFilterTransferPayload();
    D.check(payload, '请先在 Raman / PL 中载入数据');
    matrixHost.transfer('matrix', payload);
  });
  $('Collapse').hidden = true;
  updateSwatch();
  syncViewPills();
  syncWeakUI();
  root.hidden = false;
  // The frame can accept input before the parent receives its load event.
  const navigate = matrixHost?.navigateByKey;
  if (navigate) document.addEventListener('keydown', navigate);
  MF.app = {
    state,
    ready: true,
    history(action) { $(action === 'undo' ? 'Undo' : 'Redo').click(); },
    buildProject,
    prepareProject,
    restoreProject,
    clearProjectData() {
      ++request;
      queue.stop();
      ++calculationId;
      bindCrop(null);
      book = result = mapping = analysis = pendingSteps = null;
      steps = []; undo = []; redo = []; pins = [];
      recipes.notify();
      state.rawRows = [];
      state.fileName = '';
      state.loading = null;
      state.projectId = undefined;
      dirty = true;
      calculating = previewRaw = false;
      chart?.clear();
      baseCache = null;
      for (const k of Object.keys(stageCache)) delete stageCache[k];
      root.removeAttribute('aria-busy');
      root.removeAttribute('data-preview');
      $('Table').replaceChildren();
      $('Body').hidden = $('Collapse').hidden = $('WorkActions').hidden = true;
      $('Empty').hidden = false;
      $('Name').textContent = '';
      note();
      sync();
    },
    projectCropLink() {
      if (!cropLink) return null;
      linkedStudio();
      return cropLink && { enabled: $('CropLink').checked, base: cropLink.base };
    },
    restoreCropLink(link) {
      if (!link || !matrixHost?.spectral?.cropLinkKey) return;
      bindCrop(matrixHost?.spectral.cropLinkKey, link.base);
      $('CropLink').checked = link.enabled;
    },
    async syncForSave() {
      if (!cropLink || !$('CropLink').checked) return;
      D.check(!dirty && !calculating && !invalidDraft() && !root.querySelector('[data-editing]'),
        '请先完成参数编辑、映射或计算');
      await pullCrop();
      D.check(!cropLink || $('CropLink').checked, '联动区间未能应用，请检查计算范围后再保存');
    },
    load,
    compute,
    get revision() { return calculationId; },
    get busy() { return !!state.loading || calculating; },
    get result() {
      return result;
    },
    acceptExternalMatrix,
    onParentActivate() {
      sync();
      pullCrop();
    },
  };
  matrixHost?.register(MF.app);
  sync();
})(globalThis.PolarisData);
