// The host owns navigation and project actions. Embedded workspaces request only
// the capabilities they need. A reloaded document must reconnect before use.
type MatrixWorkspace = {
  ready:boolean
  history:(action:'undo'|'redo')=>void
  onParentActivate:()=>void
  acceptExternalMatrix:(data:unknown)=>void
}
interface Studio {
  readonly linkedCropRange:number[]|null
  readonly cropLinkKey:string|null
  readonly spectrumZoomRange:{min:number,max:number}|null
  applyCropRangeToZoom:(min:number,max:number)=>void
  buildFilterTransferPayload:()=>unknown
}
interface Router {
  freshStart:boolean
  navigateByKey:(event:KeyboardEvent)=>void
  syncMatrixExports:(status:unknown)=>void
  transfer:(target:string,payload:unknown,onApplied?:()=>void)=>void
  matrix?:()=>MatrixWorkspace|undefined
}
export function connectWorkspaces(router:Router,studio:Studio,recipes:unknown){
  const matrix=document.querySelector<HTMLIFrameElement>('#matrixFilterStage iframe')!
  let connected:Document|null=null
  let adapter:MatrixWorkspace|undefined
  router.matrix=()=>connected===matrix.contentDocument ? adapter : undefined
  const spectral=Object.freeze({
    get linkedCropRange(){return studio.linkedCropRange},
    get cropLinkKey(){return studio.cropLinkKey},
    get spectrumZoomRange(){return studio.spectrumZoomRange},
    applyCropRangeToZoom:(min:number,max:number)=>studio.applyCropRangeToZoom(min,max),
    buildFilterTransferPayload:()=>studio.buildFilterTransferPayload()
  })
  matrix.addEventListener('pv:connect',event=>{
    const {attach,source}=(event as CustomEvent).detail
    if(source!==matrix.contentDocument)return
    attach(Object.freeze({
      recipes,spectral,navigateByKey:router.navigateByKey,
      register(app:MatrixWorkspace){
        if(source!==matrix.contentDocument)return
        connected=source
        adapter=app
        source.defaultView.addEventListener('pagehide',()=>{
          if(source===connected){connected=null;adapter=undefined}
        },{once:true})
      },
      runFileAction(id:string){
        if(['btnOpenProjectFile','btnSaveProjectAs','btnSaveProjectArchive'].includes(id))document.getElementById(id)?.click()
      },
      transfer:router.transfer.bind(router),
      syncMatrixExports:(status:unknown)=>router.syncMatrixExports(status)
    }))
  })
}
