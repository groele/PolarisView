function parsePairs(text){
  return text.trim().split(/\n+/).map(l=>l.trim()).filter(Boolean).map(l=>l.split(/[\s,，;；\t]+/).map(Number)).filter(a=>a.length>=2&&a.every(Number.isFinite)).map(a=>[a[0],a[1]]);
}

function linreg(data){
  const n=data.length;
  if(n<2)return null;
  let sx=0,sy=0,sxx=0,sxy=0;
  for(const [x,y] of data){
    sx+=x;
    sy+=y;
    sxx+=x*x;
    sxy+=x*y;
  }
  const den=n*sxx-sx*sx;
  if(Math.abs(den)<1e-15)return null;
  const m=(n*sxy-sx*sy)/den,b=(sy-m*sx)/n;
  const ym=sy/n;
  let ssr=0,sst=0;
  data.forEach(([x,y])=>{
    ssr+=(y-(m*x+b))**2;
    sst+=(y-ym)**2;
  });
  const r2=sst?1-ssr/sst:1;

  let se_m = 0, se_b = 0;
  if (n > 2) {
    const s2 = ssr / (n - 2);
    const mean_x = sx / n;
    let sum_xx_diff = 0;
    data.forEach(([x,y]) => { sum_xx_diff += (x - mean_x) ** 2; });
    if (sum_xx_diff > 1e-15) {
      se_m = Math.sqrt(s2 / sum_xx_diff);
      se_b = Math.sqrt(s2 * (1/n + (mean_x ** 2) / sum_xx_diff));
    }
  }
  return {m,b,r2,se_m,se_b,n,ssr};
}

function fmt(x,n=4){
  return Number.isFinite(x)?x.toFixed(n):'—';
}

function normal(){
  let u=0,v=0;
  while(!u) u=Math.random();
  while(!v) v=Math.random();
  return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);
}

function metric(name,val,unit=''){
  return `<div class="metric"><span>${name}</span><strong>${val}</strong><small>${unit}</small></div>`;
}

function showTooltip(e, x, y) {
  const t = $('#plot-tooltip');
  if (!t) return;
  t.innerHTML = `X: ${fmt(x, 2)}<br/>Y: ${fmt(y, 2)}`;
  t.style.opacity = '1';
  t.style.left = (e.clientX + 12) + 'px';
  t.style.top = (e.clientY + 12) + 'px';
}

function hideTooltip() {
  const t = $('#plot-tooltip');
  if (t) t.style.opacity = '0';
}


function plot(svgId,data,fitFn,xLabel,yLabel){
  const svg=document.getElementById(svgId);
  if(!svg) return;
  data = data.filter(([x,y]) => Number.isFinite(x) && Number.isFinite(y));
  if(!data.length) return;

  const W=600,H=300,p={l:58,r:18,t:18,b:46};
  let xs=data.map(d=>d[0]), ys=data.map(d=>d[1]);
  let xmin=Math.min(...xs),xmax=Math.max(...xs),ymin=Math.min(...ys),ymax=Math.max(...ys);
  if(xmin===xmax){xmin-=1;xmax+=1}
  if(ymin===ymax){ymin-=1;ymax+=1}

  const px=x=>p.l+(x-xmin)/(xmax-xmin)*(W-p.l-p.r),py=y=>H-p.b-(y-ymin)/(ymax-ymin)*(H-p.t-p.b);
  let s='';

  for(let i=0;i<=5;i++){
    const x=xmin+(xmax-xmin)*i/5,y=ymin+(ymax-ymin)*i/5;
    s+=`<line class="grid" x1="${px(x)}" y1="${p.t}" x2="${px(x)}" y2="${H-p.b}"/><text x="${px(x)}" y="${H-18}" text-anchor="middle">${fmt(x,2)}</text>`;
    s+=`<line class="grid" x1="${p.l}" y1="${py(y)}" x2="${W-p.r}" y2="${py(y)}"/><text x="${p.l-8}" y="${py(y)+4}" text-anchor="end">${fmt(y,2)}</text>`;
  }

  s+=`<line class="axis" x1="${p.l}" y1="${H-p.b}" x2="${W-p.r}" y2="${H-p.b}"/><line class="axis" x1="${p.l}" y1="${p.t}" x2="${p.l}" y2="${H-p.b}"/><text x="${W/2}" y="${H-4}" text-anchor="middle">${xLabel}</text><text transform="translate(15 ${H/2}) rotate(-90)" text-anchor="middle">${yLabel}</text>`;

  data.forEach(([x,y])=>{
    s+=`<circle class="data" cx="${px(x)}" cy="${py(y)}" r="4" data-tt-x="${x}" data-tt-y="${y}"/>`;
  });

  if(fitFn){
    let path='';
    let first = true;
    for(let i=0;i<=150;i++){
      const x=xmin+(xmax-xmin)*i/150;
      const y=fitFn(x);
      if (Number.isFinite(y) && !Number.isNaN(y)) {
        path += (first ? 'M' : 'L') + px(x) + ' ' + py(y) + ' ';
        first = false;
      }
    }
    if (path) s+=`<path class="fit" d="${path}"/>`;
  }
  svg.innerHTML=s;
}

function buildWizard(){
  const type=$('#wizType').value,sample=$('#wizSample').value,b=$('#wizB').value,v=$('#wizV').value;
  const base=['1. 样品面功率、光斑、能量轴和偏振状态校准','2. 建立 B=0、V=0、低功率基准谱','3. 每隔若干扫描点返回基准状态','4. 保存原始谱、功率、温度、漏电和采集历史'];
  const map={
    circular:['采集 I++、I+-、I-+、I--，优先采用平衡顺序','对每个激子峰使用积分面积计算 DOCP、F±、Aexc、Pdet、Chel','校正四通道波长响应并检查 B=0 互易性'],
    linear:['实际偏振角覆盖至少 180°，起点终点重复','拟合 I=A+Bcos2θ+Csin2θ，提取 DOLP 与 θ0','检查波片转动造成的功率和光斑漂移'],
    gate:['Vmin→Vmax→Vmin，逐点记录漏电和等待时间','输出 X/T 面积、峰位、线宽、总谱重与迟滞','区分即时掺杂、陷阱和铁电效应'],
    magnet:['覆盖 +B、0、−B，记录扫场方向','提取 Eσ+、Eσ−、ΔE、g 和 DOCP','执行奇偶分解并使用非磁参考校正窗口磁光效应'],
    ferro:['跨矫顽场写入后回到 0 V 读取','依次完成双态、保持、耐久和非铁电对照','避免把动态扫描迟滞单独解释为非易失铁电'],
    raman:['采集平行/交叉及完整角度依赖','用 Raman 张量而非简单 cos² 拟合低对称体系','同时追踪峰位、线宽、面积和激光加热'],
    mapping:['先低功率粗扫，再对关键区域精扫','每像素保存完整光谱和拟合质量标记','四通道图需配准、阈值和参考区域校正']
  };
  let out=`样品：${sample}\n\n建议流程：\n${base.concat(map[type]).map((x,i)=>`${i+1}. ${x.replace(/^\d+\.\s*/,'')}`).join('\n')}`;
  if(b==='yes') out+='\n\n磁场附加要求：正负场、回零、奇偶分解、窗口 Faraday 校正。';
  if(v==='gate') out+='\n\n电学附加要求：compliance、漏电阈值、正反扫、扫描速率和电荷历史。';
  if(v==='write') out+='\n\n写入附加要求：写入幅值/宽度、零偏等待、保持、耐久和非铁电对照。';
  out+='\n\n最小输出：代表原始谱 + 二维扫描图 + 峰拟合与残差 + 定量参数与误差 + 对照与重复性。';
  $('#wizardOut').textContent=out;
}

function calcFourAdvanced(){
  const keys=['pp','pm','mp','mm'];
  const raw=keys.map(k=>+$('#i'+k).value),err=keys.map(k=>+$('#ei'+k).value),eta=keys.map(k=>+$('#eta'+k).value);
  const bg=+$('#fourBg').value||0;

  if(raw.some(x=>x<0)||eta.some(x=>x<=0)){
    toast('数据输入有误！');
    return;
  }

  // Subtract background before correction
  const vals=raw.map((x,i)=>Math.max(0,x-bg)/eta[i]);

  const f=v=>{
    const [a,b,c,d]=v,s=a+b+c+d;
    return{
      Pp:(a-b)/(a+b),
      Pm:(c-d)/(c+d),
      followM:(d-c)/(d+c),
      Aexc:((a+b)-(c+d))/s,
      Pdet:((a+c)-(b+d))/s,
      Chel:((a+d)-(b+c))/s,
      Fp:a/(a+b),
      Fm:d/(d+c),
      Adiag:(a-d)/(a+d),
      Across:(b-c)/(b+c)
    };
  };

  const r=f(vals),samples={};
  Object.keys(r).forEach(k=>samples[k]=[]);

  for(let n=0;n<3000;n++){
    const v=raw.map((x,i)=>Math.max(0,(x+normal()*err[i])-bg)/eta[i]);
    const rr=f(v);
    Object.keys(rr).forEach(k=>Number.isFinite(rr[k])&&samples[k].push(rr[k]));
  }

  const sd=k=>{
    const a=samples[k];
    const denom = a.length - 1;
    if (denom <= 0) return 0;
    const m=a.reduce((s,x)=>s+x,0)/a.length;
    return Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/denom);
  };

  $('#fourMetrics').innerHTML=metric('P_em|+ (DOCP)',fmt(r.Pp,3))+metric('P_follow()',fmt(r.followM,3))+metric('C_hel',fmt(r.Chel,3))+metric('A_exc',fmt(r.Aexc,3))+metric('P_det',fmt(r.Pdet,3))+metric('F均值',fmt((r.Fp+r.Fm)/2,3));

  $('#fourOut').innerHTML=`
基底背景值 (Bg) = ${bg}\nI++=${fmt(vals[0],2)}, I+-=${fmt(vals[1],2)}, I-+=${fmt(vals[2],2)}, I--=${fmt(vals[3],2)}

Monte Carlo 模拟不确定度分析：\n<b>P_em|+ (右旋激发圆偏振度 DOCP) = ${fmt(r.Pp,4)} ± ${fmt(sd('Pp'),4)}</b>\n<b>P_em|- (左旋激发圆偏振度 DOCP) = ${fmt(r.Pm,4)} ± ${fmt(sd('Pm'),4)}</b>\nC_hel (谷手性度) = ${fmt(r.Chel,4)} ± ${fmt(sd('Chel'),4)}
A_exc (吸收各向异性) = ${fmt(r.Aexc,4)} ± ${fmt(sd('Aexc'),4)}
P_det (检测各向异性) = ${fmt(r.Pdet,4)} ± ${fmt(sd('Pdet'),4)}
F+ (右旋谷保持率) = ${fmt(r.Fp,4)} ± ${fmt(sd('Fp'),4)}
F- (左旋谷保持率) = ${fmt(r.Fm,4)} ± ${fmt(sd('Fm'),4)}
A_diag = ${fmt(r.Adiag,4)}
A_cross = ${fmt(r.Across,4)}`;
}

function fitG(){
  const d=parsePairs($('#gData').value),r=linreg(d);
  if(!r){
    toast('数据输入有误！');
    return;
  }
  const mu=0.0578838;
  const g=r.m/mu;
  const se_g = r.se_m/mu;

  const df = r.n - 2;
  const t_val = df <= 2 ? 4.3 : (df <= 5 ? 2.57 : (df <= 10 ? 2.23 : (df <= 20 ? 2.08 : 1.96)));
  const ci_g = t_val * se_g;
  const ci_m = t_val * r.se_m;
  const ci_b = t_val * r.se_b;

  $('#gFitOut').innerHTML = `<b>拟合物理模型与公式：</b>
  Zeeman分裂公式:  ΔE = E_σ+ - E_σ- = g_eff * μ_B * B + ΔE₀
  线性拟合方程:  ΔE = m * B + b
  其中玻尔磁子:  μ_B = 0.0578838 meV/T
  有效g因子公式:  g_eff = m / μ_B
  零场细结构分裂: ΔE₀ = b

<b>最小二乘法拟合参数：</b>
  斜率 m (Zeeman移位率) = <b>${fmt(r.m, 5)} ± ${fmt(r.se_m, 5)} meV/T</b> (95% 置信区间: [${fmt(r.m - ci_m, 5)}, ${fmt(r.m + ci_m, 5)}])
  截距 b (零场分裂 ΔE₀) = <b>${fmt(r.b, 5)} ± ${fmt(r.se_b, 5)} meV</b> (95% 置信区间: [${fmt(r.b - ci_b, 5)}, ${fmt(r.b + ci_b, 5)}])
  <b>有效g因子 (g_eff) = ${fmt(g, 4)} ± ${fmt(se_g, 4)}</b> (95% 置信区间: [${fmt(g - ci_g, 4)}, ${fmt(g + ci_g, 4)}])
  拟合判定系数 R² = <b>${fmt(r.r2, 5)}</b>
  有效数据点数 n = ${r.n}`;

  plot('gPlot',d,x=>r.m*x+r.b,'B (T)','E (meV)');
}


function fitPower(){
  const d=parsePairs($('#powerData').value).filter(([x,y])=>x>0&&y>0),log=d.map(([x,y])=>[Math.log10(x),Math.log10(y)]),r=linreg(log);
  if(!r){
    toast('至少需要两个正数数据点');
    return;
  }
  const C=10**r.b;
  const df = r.n - 2;
  const t_val = df <= 2 ? 4.3 : (df <= 5 ? 2.57 : (df <= 10 ? 2.23 : (df <= 20 ? 2.08 : 1.96)));
  const ci_alpha = t_val * r.se_m;

  $('#powerFitOut').textContent=`I = C·P^α
指数 α = ${fmt(r.m,4)} ± ${fmt(r.se_m,4)} (95% CI: [${fmt(r.m - ci_alpha,4)}, ${fmt(r.m + ci_alpha,4)}])
常数 C = ${C.toExponential(4)}
log–log R² = ${fmt(r.r2,5)}
样本数 n = ${r.n}

α<1 可能来自激子饱和、湮灭、陷阱充放电或激光加热；α>1 常见于双分子重组或双光子激发。`;
  plot('powerPlot',log,x=>r.m*x+r.b,'log₁₀ P','log₁₀ I');
}

function syncPhotonUnits(source){
  const inputs={
    wavelength:$('#specWavelength'),
    energy:$('#specEnergy'),
    wavenumber:$('#specWavenumber')
  };
  const rows={
    wavelength:$('#rowSpecWavelength'),
    energy:$('#rowSpecEnergy'),
    wavenumber:$('#rowSpecWavenumber')
  };
  const status=$('#specSyncStatus');
  Object.keys(rows).forEach(key=>rows[key].classList[key===source?'add':'remove']('is-source'));
  const sourceInput=inputs[source];
  if(!sourceInput){
    status.className='spectral-sync-status error';
    status.textContent='无法识别当前输入物理量。';
    return;
  }
  const raw=String(sourceInput.value).trim();
  const outputs = [$('#photonResultWavelength'), $('#photonResultEnergy'), $('#photonResultWavenumber')];
  const clearDerived = () => {
    for (const key of Object.keys(inputs)) if (key !== source) inputs[key].value = '';
    for (const output of outputs) output.textContent = '—';
  };
  if(raw===''){
    clearDerived();
    status.className='spectral-sync-status';
    status.textContent='';
    return;
  }
  const value=Number(raw);
  if(!Number.isFinite(value) || value<=0){
    clearDerived();
    status.className='spectral-sync-status error';
    status.textContent='请输入有限的正数。';
    return;
  }
  const HC_EV_NM=1239.841984;
  let wavelength;
  if(source==='wavelength') wavelength=value;
  else if(source==='energy') wavelength=HC_EV_NM/value;
  else wavelength=1e7/value;
  const energy=HC_EV_NM/wavelength;
  const wavenumber=1e7/wavelength;
  if(source!=='wavelength') inputs.wavelength.value=fmt(wavelength,6);
  if(source!=='energy') inputs.energy.value=fmt(energy,6);
  if(source!=='wavenumber') inputs.wavenumber.value=fmt(wavenumber,6);
  status.className='spectral-sync-status';
  status.textContent='已同步换算其余两项。';
  outputs[0].textContent = fmt(wavelength, 6) + ' nm';
  outputs[1].textContent = fmt(energy, 6) + ' eV';
  outputs[2].textContent = fmt(wavenumber, 6) + ' cm⁻¹';
}

let ramanCalcSource = 'shift';

function convertSpectra(preferredSource = ramanCalcSource) {
  const HC_EV_NM = 1239.841984;
  const rawL = String($('#laserWl').value).trim();
  const rawS = String($('#scatterWl').value).trim();
  const rawShift = String($('#ramanShift').value).trim();
  const L = Number(rawL), S = Number(rawS), shift = Number(rawShift);
  const out = $('#convertOut');
  if (rawL === '' || !Number.isFinite(L) || L <= 0) {
    out.textContent = '请输入有限的正激光波长 λL (nm)。';
    return;
  }
  const hasShift = rawShift !== '' && Number.isFinite(shift) && shift >= 0;
  const hasScatter = rawS !== '' && Number.isFinite(S) && S > 0;
  if (!hasShift && !hasScatter) {
    out.textContent = '请输入散射光波长 λS 或 Raman 位移中的任意一项。';
    return;
  }

  const solveFromShift = (preferredSource === 'shift' && hasShift) || (!hasScatter && hasShift);
  const eL = HC_EV_NM / L;

  if (solveFromShift) {
    const invS = 1 / L - shift / 1e7;
    if (invS <= 0) {
      out.textContent = '该激光波长与 Raman 位移组合不具物理意义：Stokes 分母 (1/λL − Δν̃/10⁷) 必须大于 0。';
      return;
    }
    const wlStokes = 1 / invS;
    const wlAnti = 1 / (1 / L + shift / 1e7);
    const eStokes = HC_EV_NM / wlStokes;
    const eAnti = HC_EV_NM / wlAnti;
    const phononMev = (shift / 8.0655439);
    if (document.activeElement !== $('#scatterWl')) $('#scatterWl').value = fmt(wlStokes, 4);
    out.textContent = [
      `激发波长 λL = ${fmt(L, 2)} nm (${fmt(eL, 5)} eV)`,
      `Raman 位移 |Δν̃| = ${fmt(shift, 3)} cm⁻¹ (声子能量 ${fmt(phononMev, 2)} meV)`,
      `Stokes 散射波长 λS = ${fmt(wlStokes, 4)} nm (${fmt(eStokes, 5)} eV)`,
      `Anti-Stokes 波长 λAS = ${fmt(wlAnti, 4)} nm (${fmt(eAnti, 5)} eV)`
    ].join('\n');
  } else {
    const signedShift = 1e7 * (1 / L - 1 / S);
    const absShift = Math.abs(signedShift);
    const wlStokes = signedShift >= 0 ? S : 1 / Math.max(1e-9, (1 / L - absShift / 1e7));
    const wlAnti = signedShift < 0 ? S : 1 / (1 / L + absShift / 1e7);
    const branchLabel = Math.abs(signedShift) < 1e-6 ? 'Rayleigh 弹性散射' : (signedShift > 0 ? 'Stokes (正位移)' : 'Anti-Stokes (负位移)');
    if (document.activeElement !== $('#ramanShift')) $('#ramanShift').value = fmt(absShift, 3);
    out.textContent = [
      `激发波长 λL = ${fmt(L, 2)} nm (${fmt(eL, 5)} eV)`,
      `由 λS = ${fmt(S, 4)} nm (${fmt(HC_EV_NM / S, 5)} eV) 得：${branchLabel} Δν̃ = ${fmt(signedShift, 3)} cm⁻¹`,
      `Stokes 对应波长 λS = ${fmt(wlStokes, 4)} nm (${fmt(HC_EV_NM / wlStokes, 5)} eV)`,
      `Anti-Stokes 对应波长 λAS = ${fmt(wlAnti, 4)} nm (${fmt(HC_EV_NM / wlAnti, 5)} eV)`
    ].join('\n');
  }
}

function estimateTime(){
  const np=+$('#nPoints').value,nc=+$('#nChannels').value,ti=+$('#intTime').value,na=+$('#nAccum').value,o=+$('#overhead').value,s=+$('#settle').value,nr=+$('#nRepeat').value,ref=+$('#nRef').value;
  const spectra=(np*nc+ref)*nr,total=spectra*(ti*na+o)+np*nr*s;
  $('#timeOut').textContent=`总光谱数：${spectra}\n估计总时间：${fmt(total/60,1)} min（${fmt(total/3600,2)} h）\n\n建议再预留 15–30% 用于重新对焦、异常重测及场/温度稳定。`;
}

function calcGratingDispersion() {
  const out = $('#gratingOut');
  if (!out) return;
  const G = Number($('#gratingGrooves')?.value);
  const f = Number($('#gratingFocal')?.value);
  const pxUm = Number($('#gratingPixel')?.value);
  const wlNm = Number($('#gratingWl')?.value);
  const nPx = $('#gratingPixelsN').valueAsNumber;
  if (!Number.isInteger(nPx) || ![G, f, pxUm, wlNm, nPx].every(v => Number.isFinite(v) && v > 0)) {
    out.textContent = '请输入有效的正数光栅刻线、焦距、像元尺寸与中心波长，像元数须为正整数。';
    return;
  }
  // Littrow / near-Littrow first-order grating equation: d * 2 sin(theta) = lambda
  const dMm = 1 / G;
  const sinHalf = (wlNm * 1e-6) / (2 * dMm);
  if (sinHalf >= 0.98) {
    out.textContent = sinHalf >= 1 ? '已达到一级衍射极限 (λ ≥ 2d)。' : '接近一级衍射极限，超出近 Littrow 快算适用范围。';
    return;
  }
  const cosTheta = Math.sqrt(1 - sinHalf * sinHalf);
  // Linear dispersion dλ/dx in nm/mm = (d_mm * cos(theta) / f_mm) * 1e6
  const nmPerMm = (dMm * cosTheta / f) * 1e6;
  const nmPerPx = nmPerMm * (pxUm / 1000);
  const cmPerPx = (1e7 / (wlNm * wlNm)) * nmPerPx;
  const mevPerPx = (1239.841984 * 1000 / (wlNm * wlNm)) * nmPerPx;
  const spanNm = nmPerPx * nPx;
  const spanCm = cmPerPx * nPx;
  out.textContent = [
    `倒线色散率 dλ/dx ≈ ${fmt(nmPerMm, 3)} nm/mm (近 Littrow 1 级衍射)`,
    `单像元采样间隔（仪器分辨率另需标定） ${fmt(nmPerPx, 4)} nm/px  |  ${fmt(cmPerPx, 2)} cm⁻¹/px  |  ${fmt(mevPerPx, 3)} meV/px`,
    `三像元瑞利判据极限：≈ ${fmt(cmPerPx * 3, 2)} cm⁻¹ (${fmt(mevPerPx * 3, 2)} meV)`,
    `单帧光谱覆盖窗口 (${nPx} px)：≈ ${fmt(spanNm, 1)} nm (${fmt(spanCm, 0)} cm⁻¹)`
  ].join('\n');
}

function calcFwhmConvert() {
  const out = $('#fwhmOut');
  if (!out) return;
  const HC = 1239.841984;
  const wl0 = Number($('#fwhmCenterWl')?.value);
  const val = Number($('#fwhmVal')?.value);
  const unit = $('#fwhmUnit')?.value || 'nm';
  if (!Number.isFinite(wl0) || wl0 <= 0 || !Number.isFinite(val) || val <= 0) {
    out.textContent = '请输入有效的中心波长 λ₀ 与正峰宽数值。';
    return;
  }
  let wlLow, wlHigh;
  if (unit === 'nm') {
    wlLow = wl0 - val / 2;
    wlHigh = wl0 + val / 2;
  } else if (unit === 'mev') {
    const e0 = (HC * 1000) / wl0;
    const eLow = e0 - val / 2;
    const eHigh = e0 + val / 2;
    if (eLow <= 0) { out.textContent = '输入能量宽度超过中心光子能量上限。'; return; }
    wlLow = (HC * 1000) / eHigh;
    wlHigh = (HC * 1000) / eLow;
  } else {
    const wn0 = 1e7 / wl0;
    const wnLow = wn0 - val / 2;
    const wnHigh = wn0 + val / 2;
    if (wnLow <= 0) { out.textContent = '输入波数宽度超过中心绝对波数上限。'; return; }
    wlLow = 1e7 / wnHigh;
    wlHigh = 1e7 / wnLow;
  }
  if (wlLow <= 0) {
    out.textContent = '半高宽端点下界小于等于 0 nm，请检查输入值。';
    return;
  }
  const dNm = wlHigh - wlLow;
  const dMev = (HC * 1000) * (1 / wlLow - 1 / wlHigh);
  const dCm = 1e7 * (1 / wlLow - 1 / wlHigh);
  out.textContent = [
    `半高宽端点区间：${fmt(wlLow, 3)} nm ~ ${fmt(wlHigh, 3)} nm (中心 ${fmt(wl0, 2)} nm)`,
    `波长宽度 Δλ = ${fmt(dNm, 4)} nm`,
    `能量宽度 ΔE = ${fmt(dMev, 3)} meV (${fmt(dMev / 1000, 6)} eV)`,
    `波数宽度 Δν̃ = ${fmt(dCm, 2)} cm⁻¹`
  ].join('\n');
}


const fnHistoryItems = [];

function setFnField(id, val) {
  const el = $('#' + id);
  if (el) {
    el.value = val;
    makeFilename();
  }
}

function resetFilenameEnv() {
  if ($('#fnB')) $('#fnB').value = '0T';
  if ($('#fnV')) $('#fnV').value = '0V';
  if ($('#fnT')) $('#fnT').value = '1.65';
  if ($('#fnP')) $('#fnP').value = '0';
  makeFilename();
}

function resetFilenameAll() {
  if ($('#fnType')) $('#fnType').value = 'PL';
  if ($('#fnLayer')) $('#fnLayer').value = '';
  if ($('#fnMaterial')) $('#fnMaterial').value = '';
  if ($('#fnRegion')) $('#fnRegion').value = '';
  if ($('#fnB')) $('#fnB').value = '0T';
  if ($('#fnV')) $('#fnV').value = '0V';
  if ($('#fnT')) $('#fnT').value = '1.65';
  if ($('#fnP')) $('#fnP').value = '0';
  if ($('#fnGrating')) $('#fnGrating').value = '1800g';
  if ($('#fnCustom')) $('#fnCustom').value = '';
  updateFilenameForm();
}

async function copyGeneratedFilename() {
  const out = $('#filenameOut');
  if (!out) return;
  const text = out.innerText.trim();
  if (!await copyText(text)) return;
  const btn = $('#copyFilenameBtn');
  if (btn) {
    const oldText = btn.textContent;
    btn.textContent = '✓ 已复制标准名称';
    setTimeout(() => { btn.textContent = oldText; }, 1400);
  }
  if (text && !fnHistoryItems.includes(text)) {
    fnHistoryItems.unshift(text);
    if (fnHistoryItems.length > 5) fnHistoryItems.pop();
    renderFilenameHistory();
  }
}

function renderFilenameHistory() {
  const box = $('#fnHistoryBox');
  const list = $('#fnHistoryList');
  if (!box || !list) return;
  if (!fnHistoryItems.length) {
    box.style.display = 'none';
    return;
  }
  box.style.display = 'block';
  list.innerHTML = '';
  fnHistoryItems.forEach(item => {
    const row = document.createElement('div');
    row.className = 'filename-history-item';
    row.title = '点击复制此名称';
    const span = document.createElement('span');
    span.textContent = item.replace(/\n/g, ' / ');
    const small = document.createElement('small');
    small.textContent = '点击复制';
    row.appendChild(span);
    row.appendChild(small);
    row.addEventListener('click', async () => {
      if (!await copyText(item)) return;
      small.textContent = '✓ 已复制';
      setTimeout(() => { small.textContent = '点击复制'; }, 1200);
    });
    list.appendChild(row);
  });
}

function clearFilenameHistory() {
  fnHistoryItems.length = 0;
  renderFilenameHistory();
}

function updateFilenameForm() {
  const type = $('#fnType').value;

  const showField = (selector, show) => {
    const el = $(selector);
    if (el) el.style.display = show ? 'block' : 'none';
  };

  showField('#lbl_fnGrating', type === 'Raman' || type === 'LinearPolRaman');
  showField('#lbl_fnPol', type === 'CircularPol' || type === 'LinearPolPL' || type === 'LinearPolRaman' || type === 'PolSHG');
  showField('#lbl_fnP', true);
  showField('#lbl_fnV', true);
  showField('#lbl_fnB', true);
  showField('#lbl_fnCustom', true);

  const modeNames = {
    PL: 'PL 光谱模式',
    CircularPol: '圆偏振 PL 模式',
    LinearPolPL: '线偏振 PL 模式',
    Raman: 'Raman 光谱模式',
    LinearPolRaman: '线偏振 Raman 模式',
    PowerDep: '功率依赖模式',
    MagnetDep: '磁场依赖模式',
    GateDep: '电压依赖模式',
    TempDep: '温度依赖模式',
    Reflect: '反射光谱模式（双谱）',
    SHG: 'SHG 光谱模式',
    PolSHG: '偏振 SHG 模式'
  };
  const badge = $('#fnModeBadge');
  if (badge) badge.textContent = modeNames[type] || type;

  // Update polarization options dynamically
  const polSelect = $('#fnPol');
  if (polSelect) {
    const currentVal = polSelect.value;
    polSelect.innerHTML = '';
    if (type === 'LinearPolPL' || type === 'LinearPolRaman' || type === 'PolSHG') {
      const options = [
        { val: '', text: '未指定 / 完整角度扫描' },
        { val: 'Pol000deg', text: '0° (Pol000deg)' },
        { val: 'Pol045deg', text: '45° (Pol045deg)' },
        { val: 'Pol090deg', text: '90° (Pol090deg)' },
        { val: 'Pol135deg', text: '135° (Pol135deg)' }
      ];
      options.forEach(opt => {
        const o = document.createElement('option');
        o.value = opt.val;
        o.textContent = opt.text;
        polSelect.appendChild(o);
      });
      if (['', 'Pol000deg', 'Pol045deg', 'Pol090deg', 'Pol135deg'].includes(currentVal)) {
        polSelect.value = currentVal;
      } else {
        polSelect.value = '';
      }
    } else {
      const options = [
        { val: '45_0', text: '45_0 (I++)' },
        { val: '45_90', text: '45_90 (I+-)' },
        { val: '-45_0', text: '-45_0 (I-+)' },
        { val: '-45_90', text: '-45_90 (I--)' }
      ];
      options.forEach(opt => {
        const o = document.createElement('option');
        o.value = opt.val;
        o.textContent = opt.text;
        polSelect.appendChild(o);
      });
      if (['45_0', '45_90', '-45_0', '-45_90'].includes(currentVal)) {
        polSelect.value = currentVal;
      } else {
        polSelect.value = '45_0';
      }
    }
  }

  showField('#fnConditionsWrap', true);
  makeFilename();
}

function makeFilename() {
  let spaceConversions = 0;
  const clean = x => {
    const trimmed = String(x || '').trim();
    const matches = trimmed.match(/\s+/g);
    if (matches) spaceConversions += matches.length;
    return trimmed.replace(/\s+/g, '_').replace(/_+/g, '_');
  };
  const withUnit = (val, fallback, unit) => {
    const s = val || fallback;
    return /^[+-]?\d+(\.\d+)?$/.test(s) ? `${s}${unit}` : s;
  };

  const type = $('#fnType').value;
  const layer = clean($('#fnLayer').value);
  const mat = clean($('#fnMaterial').value);
  const reg = clean($('#fnRegion').value);

  const sampleLabel = [layer, mat, reg].filter(Boolean).join('_');

  const isZeroEnvValue = raw => {
    const s = String(raw || '').trim();
    if (!s) return true;
    const m = s.match(/^[+-]?(\d+(?:\.\d+)?)\s*(?:[a-zA-Zµμ]+)?$/);
    return Boolean(m && Number(m[1]) === 0);
  };

  const t = clean($('#fnT').value);
  const b = clean($('#fnB').value);
  const v = clean($('#fnV').value);
  const p = clean($('#fnP') ? $('#fnP').value : '');
  const pol = ($('#lbl_fnPol') && $('#lbl_fnPol').style.display !== 'none') ? clean($('#fnPol').value) : '';
  const grating = ($('#lbl_fnGrating') && $('#lbl_fnGrating').style.display !== 'none')
    ? (clean($('#fnGrating') ? $('#fnGrating').value : '1800g') || '1800g')
    : '1800g';
  const custom = $('#fnCustom') ? clean($('#fnCustom').value) : '';

  const bToken = isZeroEnvValue(b) ? '' : withUnit(b, '', 'T');
  const vToken = isZeroEnvValue(v) ? '' : withUnit(v, '', 'V');
  const tToken = isZeroEnvValue(t) ? '' : withUnit(t, '', 'K');
  const pToken = isZeroEnvValue(p) ? '' : withUnit(p, '', 'mW');
  const polToken = pol ? `_${pol}` : '';
  const envParts = [bToken, vToken, tToken, pToken, custom].filter(Boolean);
  const condSuffix = envParts.length ? `_${envParts.join('_')}` : '';

  let name = "";
  const tokens = [];

  if (type === 'PL') {
    name = `PL_${sampleLabel}${condSuffix}`;
    tokens.push({ k: '类型', v: 'PL' }, { k: '样品', v: sampleLabel });
  } else if (type === 'Raman') {
    name = `Raman_${sampleLabel}_${grating}${condSuffix}`;
    tokens.push({ k: '类型', v: 'Raman' }, { k: '样品', v: sampleLabel }, { k: '光栅', v: grating, cond: true });
  } else if (type === 'Reflect') {
    name = `Reflect_${sampleLabel}_sample${condSuffix}\nReflect_${sampleLabel}_sub${condSuffix}`;
    tokens.push({ k: '类型', v: 'Reflect' }, { k: '样品', v: sampleLabel }, { k: '通道', v: 'sample / sub', cond: true });
  } else if (type === 'PowerDep') {
    name = `PL_${sampleLabel}${condSuffix}`;
    tokens.push({ k: '类型', v: 'PL (功率依赖)' }, { k: '样品', v: sampleLabel });
  } else if (type === 'GateDep') {
    name = `PL_${sampleLabel}${condSuffix}`;
    tokens.push({ k: '类型', v: 'PL (电压依赖)' }, { k: '样品', v: sampleLabel });
  } else if (type === 'TempDep') {
    name = `PL_${sampleLabel}${condSuffix}`;
    tokens.push({ k: '类型', v: 'PL (温度依赖)' }, { k: '样品', v: sampleLabel });
  } else if (type === 'MagnetDep') {
    name = `PL_${sampleLabel}${condSuffix}`;
    tokens.push({ k: '类型', v: 'PL (磁场依赖)' }, { k: '样品', v: sampleLabel });
  } else if (type === 'CircularPol') {
    name = `PL_CP_${sampleLabel}_${pol}${condSuffix}`;
    tokens.push({ k: '类型', v: 'PL_CP' }, { k: '样品', v: sampleLabel }, { k: '偏振', v: pol, cond: true });
  } else if (type === 'LinearPolPL') {
    name = `PL_LP_${sampleLabel}${polToken}${condSuffix}`;
    tokens.push({ k: '类型', v: 'PL_LP' }, { k: '样品', v: sampleLabel });
    if (pol) tokens.push({ k: '偏振角', v: pol, cond: true });
  } else if (type === 'LinearPolRaman') {
    name = `Raman_LP_${sampleLabel}_${grating}${polToken}${condSuffix}`;
    tokens.push({ k: '类型', v: 'Raman_LP' }, { k: '样品', v: sampleLabel }, { k: '光栅', v: grating, cond: true });
    if (pol) tokens.push({ k: '偏振角', v: pol, cond: true });
  } else if (type === 'SHG') {
    name = `SHG_${sampleLabel}${condSuffix}`;
    tokens.push({ k: '类型', v: 'SHG' }, { k: '样品', v: sampleLabel });
  } else if (type === 'PolSHG') {
    name = `SHG_Pol_${sampleLabel}${polToken}${condSuffix}`;
    tokens.push({ k: '类型', v: 'SHG_Pol' }, { k: '样品', v: sampleLabel });
    if (pol) tokens.push({ k: '偏振角', v: pol, cond: true });
  }

  if (bToken) tokens.push({ k: '磁场', v: bToken, cond: true });
  if (vToken) tokens.push({ k: '电学', v: vToken, cond: true });
  if (tToken) tokens.push({ k: '温度', v: tToken, cond: true });
  if (pToken) tokens.push({ k: '功率', v: pToken, cond: true });
  if (custom) {
    tokens.push({ k: '备注', v: custom, cond: true });
  }

  if (!sampleLabel) name = name.split('\n').map(line => line.replace(/_+/g, '_').replace(/_$/, '')).join('\n');
  $('#filenameOut').textContent = name;

  const spaceEl = $('#fnSpaceStatus');
  if (spaceEl) {
    if (spaceConversions > 0) {
      spaceEl.textContent = `已自动转换 ${spaceConversions} 处空格 → _`;
      spaceEl.classList.add('space-active');
    } else {
      spaceEl.textContent = '空格自动转 _ 就绪';
      spaceEl.classList.remove('space-active');
    }
  }

  const charEl = $('#fnCharCount');
  if (charEl) {
    const firstLine = name.split('\n')[0] || '';
    charEl.textContent = `${firstLine.length} 字符`;
  }

  const flowEl = $('#filenameTokenFlow');
  if (flowEl) {
    flowEl.innerHTML = '';
    tokens.forEach((tk, idx) => {
      if (idx > 0) {
        const sep = document.createElement('b');
        sep.textContent = '_';
        flowEl.appendChild(sep);
      }
      const pill = document.createElement('span');
      pill.className = 'token-item' + (tk.cond ? ' token-cond' : '');
      const em = document.createElement('em');
      em.textContent = tk.k;
      pill.appendChild(em);
      pill.appendChild(document.createTextNode(tk.v));
      flowEl.appendChild(pill);
    });
  }
}

function initFilenameGenerator() {
  ['fnMaterial', 'fnLayer', 'fnRegion', 'fnT', 'fnB', 'fnV', 'fnP', 'fnGrating', 'fnCustom'].forEach(id => {
    const field = $('#' + id);
    if (field) field.addEventListener('input', makeFilename);
  });
  const polField = $('#fnPol');
  if (polField) polField.addEventListener('change', makeFilename);
}
let currentImportTarget = '';
function triggerImport(targetId) {
  currentImportTarget = targetId;
  $('#calculatorFileInput').click();
}

function initCalculatorFileInput() {
  const input = $('#calculatorFileInput');
  if (!input) return;
  input.addEventListener('change', (e) => {
    const file = e.target.files[0];
    const target = currentImportTarget;
    if (!file || !target) return;
    const reader = new FileReader();
    reader.onload = function(evt) {
      const text = evt.target.result;
      const parsed = parseAndCleanData(text);
      if (parsed) {
        $(target).value = parsed;
        toast('数据已导入');
        if (target === '#gData') fitG();
        else if (target === '#powerData') fitPower();
      } else {
        toast('未在该文件中找到有效的数据行');
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  });
}

function parseAndCleanData(text) {
  const lines = text.split(/\r?\n/);
  const rows = [];
  lines.forEach(l => {
    const parts = l.trim().split(/[\s,，;；\t]+/).filter(Boolean);
    const nums = parts.map(Number).filter(Number.isFinite);
    if (nums.length >= 2) {
      rows.push(`${nums[0]},${nums[1]}`);
    }
  });
  return rows.length > 0 ? rows.join('\n') : null;
}

const toolTabs = $$('.tool-tab');
function selectTool(tab, updateHash = false) {
  for (const item of toolTabs) {
    const active = item === tab;
    item.classList.toggle('active', active);
    item.setAttribute('aria-selected', String(active));
    item.tabIndex = active ? 0 : -1;
    const panel = document.getElementById(item.getAttribute('aria-controls'));
    panel.hidden = !active;
    document.getElementById('controls-' + item.dataset.panel).hidden = !active;
    panel.classList.toggle('active', active);
    panel.classList.toggle('show', active);
  }
  if (updateHash) {
    $('.tool-workspace-content').scrollTop = 0;
    // Replace the frame URL to keep app-level history focused on workspace navigation.
    history.replaceState(null, '', '#' + tab.getAttribute('aria-controls'));
  }
}

function selectToolFromHash() {
  if (!embeddedReference && location.hash === '#panel-polfit') {
    location.replace(new URL('index.html?mode=single#fit', location.href));
    return;
  }
  const tab = toolTabs.find(item => '#' + item.getAttribute('aria-controls') === location.hash);
  selectTool(tab || toolTabs[0]);
}

for (const tab of toolTabs) {
  tab.addEventListener('click', () => selectTool(tab, true));
  tab.addEventListener('keydown', event => {
    const index = toolTabs.indexOf(tab);
    const last = toolTabs.length - 1;
    const destinations = { ArrowLeft: index - 1, ArrowUp: index - 1,
      ArrowRight: index + 1, ArrowDown: index + 1, Home: 0, End: last };
    if (!Object.hasOwn(destinations, event.key)) return;
    event.preventDefault();
    const next = toolTabs[(destinations[event.key] + toolTabs.length) % toolTabs.length];
    next.focus();
    selectTool(next, true);
  });
}

selectToolFromHash();
window.addEventListener('hashchange', selectToolFromHash);

initCalculatorFileInput();
buildWizard();
calcFourAdvanced();
if (window.parent.workspaceRouter?.freshStart) {
  $('#gData').value = $('#powerData').value = '';
} else {
  fitG();
  fitPower();
}
syncPhotonUnits('wavelength');
$('#laserWl')?.addEventListener('input', () => convertSpectra(ramanCalcSource));
$('#ramanShift')?.addEventListener('input', () => { ramanCalcSource = 'shift'; convertSpectra('shift'); });
$('#scatterWl')?.addEventListener('input', () => { ramanCalcSource = 'scatter'; convertSpectra('scatter'); });
for (const chip of $$('[data-si-shift]')) {
  chip.addEventListener('click', () => {
    $('#ramanShift').value = chip.dataset.siShift;
    ramanCalcSource = 'shift';
    convertSpectra('shift');
  });
}
convertSpectra('shift');
['gratingGrooves', 'gratingFocal', 'gratingPixel', 'gratingWl', 'gratingPixelsN'].forEach(id => {
  $('#' + id)?.addEventListener('input', calcGratingDispersion);
  $('#' + id)?.addEventListener('change', calcGratingDispersion);
});
['fwhmCenterWl', 'fwhmVal', 'fwhmUnit'].forEach(id => {
  $('#' + id)?.addEventListener('input', calcFwhmConvert);
  $('#' + id)?.addEventListener('change', calcFwhmConvert);
});
calcGratingDispersion();
calcFwhmConvert();
estimateTime();
initFilenameGenerator();
updateFilenameForm();

bindReferenceActions({
  toggleTheme, buildWizard, calcFourAdvanced, fitG, triggerImport,
  fitPower, syncPhotonUnits, convertSpectra,
  updateFilenameForm, resetFilenameEnv, setFnField, makeFilename, resetFilenameAll,
  copyGeneratedFilename, clearFilenameHistory, estimateTime,
  "copyText(document.getElementById('wizardOut').innerText)": () => copyText($('#wizardOut').innerText)
});

document.addEventListener('mousemove', event => {
  const point = event.target.closest('[data-tt-x]');
  if (point) showTooltip(event, Number(point.dataset.ttX), Number(point.dataset.ttY));
});
document.addEventListener('mouseout', event => {
  if (event.target.closest('[data-tt-x]')) hideTooltip();
});
