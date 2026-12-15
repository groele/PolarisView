import type {AnalysisResult} from './domain'

type Peak={id:string,pointCount:number,valid:boolean,reason:string,fitFailureReason:string,negativeOvershootCount:number}
type Trace={
  main:{fileName:string,rowCount:number,spectrumCount:number,importDiagnostics?:{axisReordered?:boolean}},
  reference?:{fileName:string},
  horizontalUnit:string,spectralOffset:number,
  preprocessing:{despike:boolean,baseline?:{method?:string,applied?:boolean},spectralMask:{enabled:boolean}},
  windows:{id:string,name:string,enabled:boolean,center:number,halfWidth:number,method:string}[],
  windowResults:Peak[]
}
export function inspect(drawer:HTMLElement,data:any,raman:boolean,quality:boolean){
  if(!data){drawer.textContent='暂无记录';return}
  const rows:AnalysisResult[]=[]
  const row=(label:string,value:unknown)=>rows.push({label,value:String(value??'—')})
  if(raman){
    const trace:Trace=data
    row('来源',trace.main.fileName)
    if(quality){
      row('原始矩阵',trace.main.rowCount+' 点 × '+trace.main.spectrumCount+' 条光谱')
      if(trace.main.importDiagnostics?.axisReordered)row('横轴','已按横轴升序重排数据')
      for(const w of trace.windows.filter(w=>w.enabled)){
        const peak=trace.windowResults.find(p=>p.id===w.id)
        if(peak)row(w.name,[peak.pointCount+' 个采样点',peak.reason,peak.fitFailureReason,peak.negativeOvershootCount?'负过冲 '+peak.negativeOvershootCount+' 点':''].filter(Boolean).join(' · '))
      }
    }else{
      row('对照谱',trace.reference?.fileName||'无')
      row('横轴偏移',trace.spectralOffset+' '+trace.horizontalUnit)
      const settings=trace.preprocessing
      row('去尖峰',settings.despike?'开启':'关闭')
      row('扣背景',settings.baseline?.applied?(settings.baseline.method||'开启'):'关闭')
      row('光谱屏蔽',settings.spectralMask.enabled?'开启':'关闭')
      for(const w of trace.windows)row(w.name,(w.enabled?'':'已停用 · ')+w.center+' ± '+w.halfWidth+' '+trace.horizontalUnit+' · '+w.method)
    }
  }else if(quality){
    row('源点重复计入',data.reusedSourcePoints)
    row('截断负值',data.clampedPoints)
    for(const issue of data.issues)row(issue.severity==='error'?'错误':'提示',issue.text)
  }else{
    row('来源',data.source?.fileName)
    row('基线算法',data.baseline?.algorithm)
    row('参与统计',data.analysisGroups?.join('、'))
    row('拟合模型',data.fitModel)
  }
  const table=document.createElement('table')
  for(const {label,value} of rows){
    const tr=table.insertRow()
    tr.insertCell().textContent=label
    tr.insertCell().textContent=value
  }
  table.className='pv-inspect'
  const detail=document.createElement('details'),caption=document.createElement('summary')
  caption.textContent='完整记录 · JSON'
  detail.append(caption)
  detail.ontoggle=()=>{if(detail.open && detail.childNodes.length===1)detail.append(JSON.stringify(data,null,2))}
  drawer.append(table,detail)
}

export function chartMenu(activate:(i:number)=>void){
  const menu=document.createElement('div')
  menu.id='pvMenu'
  menu.popover='auto'
  document.body.append(menu)
  const actions:[string,()=>void][]=[
    ['复制当前坐标',async()=>{const value=document.getElementById('pvCursor')!.textContent;if(value)await navigator.clipboard.writeText(value)}],
    ['恢复光谱范围',()=>document.getElementById('pvReset')!.click()],
    ['查看原始数据',()=>activate(1)],['检查数据质量',()=>activate(2)],
    ['查看处理记录',()=>activate(3)],['切换专注模式',()=>document.getElementById('pvFocus')!.click()]
  ]
  for(const [title,run] of actions){
    const button=document.createElement('button')
    button.textContent=title
    button.onclick=()=>{menu.hidePopover();run()}
    menu.append(button)
  }
  document.getElementById('ramanSpectrumChart')!.addEventListener('contextmenu',event=>{
    event.preventDefault()
    menu.showPopover()
    menu.style.left=Math.max(0,Math.min(event.clientX,innerWidth-menu.offsetWidth))+'px'
    menu.style.top=Math.max(0,Math.min(event.clientY,innerHeight-menu.offsetHeight))+'px'
  })
}
