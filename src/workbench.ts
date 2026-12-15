import {inspect,chartMenu} from './inspection'
import {connectWorkspaces} from './bridge'
import {sampleTabs} from './domain'
import {installCommands} from './commands'

const $=(id:string)=>document.getElementById(id)!
const api=window as any
function start(){
  const router=api.workspaceRouter,s=api.ramanStudio,mode=()=>router.mode
  const notify=(message:string)=>router.announce(message,true)
  connectWorkspaces(router,s,api.ProcessingRecipes)
  const samples=sampleTabs(s,notify)
  api.ramanSamples=samples
  const root=document.body, drawer=$('pvDrawer'), tabs=[...$('pvTabs').querySelectorAll('button')]
  let active=-1, width=320
  function layout(n:number,closed:boolean){
    width=Math.max(300,Math.min(520,innerWidth*0.45,n))
    root.style.setProperty('--pv-side',width+'px')
    root.classList.toggle('pv-closed',closed)
    $('pvDock').setAttribute('aria-expanded',String(!closed))
    $('pvSplitter').setAttribute('aria-valuenow',String(width))
  }
  function save(){try{localStorage.setItem('pv10.layout',JSON.stringify({width,closed:root.classList.contains('pv-closed')}))}catch{}}
  try{const prefs=JSON.parse(localStorage.getItem('pv10.layout')||'{}');layout(Number(prefs.width)||320,prefs.closed ?? innerWidth<801)}catch{layout(320,false)}
  const split=$('pvSplitter')
  split.onpointerdown=e=>split.setPointerCapture(e.pointerId)
  split.onpointermove=e=>{if(split.hasPointerCapture(e.pointerId))layout(e.clientX,false)}
  split.onlostpointercapture=save
  split.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){layout(width+(e.key==='ArrowRight'?16:-16),false);save()}}
  $('pvDock').onclick=()=>{layout(width,!root.classList.contains('pv-closed'));save()}
  $('pvFocus').onclick=()=>{$('pvFocus').textContent=root.classList.toggle('pv-focus')?'退出专注':'专注模式';resize()}
  $('pvLayout').onclick=()=>{layout(320,false);root.classList.remove('pv-focus');$('pvFocus').textContent='专注模式';show(-1);save();resize()}
  $('pvReset').onclick=()=>$('ramanBtnResetZoom').click()
  $('ramanSpectrumChart').addEventListener('dblclick',()=>$('ramanBtnResetZoom').click())
  $('pvAdd').onclick=samples.add
  $('pvClose').onclick=samples.close
  const icons:Record<string,string>={raman:'modulation',matrix:'table',single:'polar',optics:'wave',tools:'sliders',spectralab:'angle',knowledge:'report'}
  for(const item of document.querySelectorAll<HTMLElement>('.workspace-link')){
    const id=item.dataset.workspace!
    item.insertAdjacentHTML('afterbegin','<svg class="ui-icon" aria-hidden="true"><use href="#i-'+icons[id]+'"/></svg>')
  }
  function history(redo:boolean){
    const id=redo?'Redo':'Undo'
    if(mode()==='matrix')return router.matrix()?.history(redo?'redo':'undo')
    const target=$('ramanRecipe'+id)
    if(!target || target.matches(':disabled'))return notify('没有可'+(redo?'重做':'撤销')+'的处理步骤')
    target.click()
  }
  $('pvUndo').onclick=()=>history(false)
  $('pvRedo').onclick=()=>history(true)
  installCommands(mode,history)
  function show(i:number){
    active=i;drawer.hidden=i<0;drawer.replaceChildren()
    tabs.forEach((b,k)=>b.setAttribute('aria-pressed',String(i===k)))
    if(i<0)return
    const r=mode()==='raman',a=api.app.parsedState
    if(i===0){
      const table=r?$('ramanSummaryBody').closest('table'):null
      if(table && $('ramanSummaryBody').children.length){
        const copy=table.cloneNode(true) as HTMLElement
        copy.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'))
        copy.querySelectorAll('button,input').forEach(el=>el.remove())
        drawer.append(copy)
      }else drawer.textContent=[...document.querySelectorAll<HTMLElement>('.kpi-info')].map(el=>el.innerText.replace(/\n/g,'  ')).join('     ')
    }else if(i===1){
      const m=s.rawMatrix, points=api.app.currentRawPoints||[]
      if(r&&!m)return
      const n=r?m.shiftAxis.length:points.length
      let start=0
      const prev=document.createElement('button'),next=document.createElement('button'),label=document.createElement('span'),table=document.createElement('table')
      prev.textContent='上一页';next.textContent='下一页'
      drawer.append(prev,label,next,table)
      function page(){
        table.replaceChildren();prev.disabled=!start;next.disabled=start+50>=n
        label.textContent=' '+(start+1)+'–'+Math.min(start+50,n)+' / '+n+' '
        const row=(values:unknown[])=>{const tr=table.insertRow();for(const v of values)tr.insertCell().textContent=String(v??'—')}
        row(r?[m.xAxisHeader||'X',...m.spectra.map((_:unknown,j:number)=>m.columnLabels?.[j]||'Y'+(j+1))]:['X','Y'])
        for(let j=start;j<Math.min(start+50,n);j++)row(r?[m.shiftAxis[j],...m.spectra.map((c:number[])=>c[j])]:[points[j].rawX,points[j].y])
      }
      prev.onclick=()=>{start-=50;page()};next.onclick=()=>{start+=50;page()};page()
    }else{
      if(r&&!s.rawMatrix){drawer.textContent="等待载入光谱";return}
      inspect(drawer,r?s.io.buildExportProvenance():i===2?a?.qualityAudit:a?.provenance,r,i===2)
    }
  }
  chartMenu(show)
  tabs.forEach((b,i)=>b.onclick=()=>show(i===active?-1:i))
  function resize(){requestAnimationFrame(()=>window.dispatchEvent(new Event('resize')))}
  new ResizeObserver(resize).observe(document.querySelector('.main-stage')!)
  const sync=()=>{
    const r=mode()==='raman',analysis=r||mode()==='single'
    root.dataset.pvMode=mode()
    root.classList.toggle('pv-empty',r&&!s.rawMatrix)
    for(const id of ['pvAdd','pvReset','pvSamples'])$(id).hidden=!r
    for(const id of ['pvUndo','pvRedo'])$(id).hidden=!r&&mode()!=='matrix'
    $('pvDock').hidden=$('pvTabs').hidden=!analysis
    $('pvStrip').hidden=!analysis
    $('pvClose').hidden=!r
    if(r)samples.paint()
    $('pvStatus').textContent=r?(s.rawMatrix?s.rawMatrix.rowCount+' 点 × '+s.rawMatrix.spectrumCount+' 条光谱 · '+s.getAxisSpec().unit:'等待导入'):mode()==='single'?(api.app.currentRawPoints?.length||0)+' 个采样点':router.activeNavLink()?.textContent.trim()
    $('pvCursor').textContent=''
    if(active>=0)show(analysis?active:-1)
  }
  window.addEventListener('pv:workspace',()=>{show(-1);sync()})
  window.addEventListener('pv:dataset',sync)
  new MutationObserver(()=>{if(mode()==='single')sync()}).observe($('ribbonDolp'),{childList:true})
  $('ramanSpectrumChart').onmousemove=e=>{
    const c=s.spectrumChart
    if(!c||!s.rawMatrix)return
    const box=$('ramanSpectrumChart').getBoundingClientRect()
    const point=c.convertFromPixel({gridIndex:0},[e.clientX-box.left,e.clientY-box.top])
    if(point?.every(Number.isFinite))$('pvCursor').textContent='X '+point[0].toFixed(3)+'    Y '+point[1].toPrecision(6)
  }
  sync()
}
window.addEventListener('DOMContentLoaded',start)
