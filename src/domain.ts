export type Dataset = {fileName:string,shiftAxis:ArrayLike<number>,spectra:ArrayLike<number>[],importDiagnostics?:unknown}
export type ProcessingStep = {op:string, enabled:boolean}
export type AnalysisResult = {label:string,value:string}
export type Sample = {name:string,snapshot?:{rawMatrix:Dataset},zoom?:{start:number,end:number,isCropped:boolean}}
export type Project = {samples:Sample[],active:number}

export function sampleTabs(studio:any,notify:(message:string)=>void) {
  const project:Project={samples:[{name:'未载入'}],active:0}
  let switching=false
  const current=()=>project.samples[project.active]
  function select(index:number){
    if(index===project.active)return
    if(studio.io.loading)return notify('请先完成或取消导入')
    const before=current()
    const next=project.samples[index] ?? {name:'未载入'}
    const restore=(item:Sample)=>{
      if(item.snapshot) {
        studio.io.restoreSnapshotPayload(item.snapshot)
        if(item.zoom?.isCropped)studio.applyCropRangeToZoom(item.zoom.start,item.zoom.end)
      } else studio.clearProjectData()
    }
    try {
      if(studio.rawMatrix)studio.validateProjectDraft?.()
      before.snapshot=studio.io.buildSnapshotPayload() ?? undefined
      before.zoom=structuredClone(studio.currentZoomBounds)
      switching=true
      try {restore(next)} catch(error) {restore(before);delete before.snapshot;throw error} finally {switching=false}
      if (!project.samples[index])project.samples.push(next)
      project.active=index
      delete next.snapshot
    } catch(error) {notify(String(error))}
    paint()
  }
  function fork(commit:()=>void){
    if(studio.io.loading)throw new Error('正在导入数据')
    studio.validateProjectDraft?.()
    const before=current()
    const backup=studio.io.buildSnapshotPayload()
    switching=true
    try{
      commit()
      before.snapshot=backup
      project.active=project.samples.push({name:studio.rawMatrix.fileName})-1
    }finally{switching=false;paint()}
  }
  function paint(){
    if(switching)return
    current().name=studio.rawMatrix?.fileName || '未载入'
    const host=document.getElementById('pvSamples')!
    document.getElementById('pvClose')!.hidden=project.samples.length<2 || document.body.dataset.pvMode!=='raman'
    const key=JSON.stringify([project.active,...project.samples.map(t=>t.name)])
    if(host.dataset.key===key)return
    host.dataset.key=key
    host.replaceChildren(...project.samples.map((sample,i)=>{
      const b=document.createElement('button')
      b.textContent=sample.name
      b.title=sample.name
      b.setAttribute('aria-pressed',String(i===project.active))
      b.onclick=()=>select(i)
      return b
    }))
    host.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  function close(){
    if(project.samples.length<2 || !confirm('关闭当前样品？未保存的修改将丢失。')) return
    const old=project.active
    select(old===0?1:old-1)
    if(project.active===old)return
    project.samples.splice(old,1)
    if(project.active>old)project.active--
    paint()
  }
  return {paint, fork, close, add:()=>{if(studio.rawMatrix) select(project.samples.length);else document.getElementById('ramanFileInput')!.click()},
    exportRest:()=>({
      position:project.samples.slice(0,project.active).filter(item=>item.snapshot).length,
      others:project.samples.flatMap(item=>item.snapshot?[item.snapshot]:[])
    }),
    load:(saved:{position:number,others:NonNullable<Sample['snapshot']>[]})=>{
      project.samples=saved.others.map(snapshot=>({snapshot,name:snapshot.rawMatrix.fileName}))
      project.active=saved.position
      project.samples.splice(project.active,0,{name:'未载入'})
      paint()
    }}
}
