from playwright.sync_api import sync_playwright
from pathlib import Path
import pathlib,tempfile,time,os,json
if os.name=='nt':
 os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH',str(Path.home()/'AppData/Local/ms-playwright'))
Path('output/pv10').mkdir(exist_ok=True,parents=True)
version = json.loads(Path('manifest.json').read_text(encoding='utf8'))['version']
ext=Path(f'output/PolarisView-{version}').resolve()
with sync_playwright() as pw, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as td:
 ctx=pw.chromium.launch_persistent_context(td,channel='chromium',headless=True,args=[f'--disable-extensions-except={ext}',f'--load-extension={ext}'])
 sw=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker',timeout=5000)
 print(sw.url)
 p=ctx.new_page()
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.set_viewport_size({'width':1920,'height':1080})
 p.goto(sw.url.replace('background.js','index.html'))
 p.wait_for_function('window.ramanSamples',timeout=4000)
 print('canvas',p.locator('.main-stage').bounding_box())
 def shot(n):p.screenshot(path='output/pv10/ext-'+n+'.png')
 shot('start')
 p.set_default_timeout(5000)
 assert p.evaluate('workspaceRouter.mode')=='raman'
 sample=next(Path('..').glob('PL_LP*.txt'),None)
 if sample:
  p.locator('#ramanAutoPlShift').check()
  p.locator('#ramanPlExcitationNm').fill('532.047607421875')
  p.locator('#ramanFileInput').set_input_files(sample)
 else:
  p.locator('#ramanBtnEmptyPlDemo').click()
 p.wait_for_function('()=>ramanStudio.rawMatrix?.rowCount>1')
 print(p.evaluate('[ramanStudio.rawMatrix.rowCount,ramanStudio.rawMatrix.spectrumCount,pvStatus.textContent]'))
 shot('real')
 for i in [0,2,3]:
  p.locator('#pvTabs button').nth(i).click()
  assert p.locator('#pvDrawer').inner_text()
 p.locator('#ramanSpectrumChart').click(button='right')
 p.locator('#pvMenu button').nth(2).click()
 assert p.locator('#pvDrawer tr').count()==51
 p.locator('#pvTabs button').nth(1).click()
 p.locator('#pvTabs button').nth(1).click()
 assert p.locator('#pvDrawer tr').count()==51
 p.locator('#pvTabs button').nth(1).click()
 p.locator('#pvAdd').click()
 p.locator('#ramanBtnEmptyDemo').click()
 p.wait_for_function('()=>ramanStudio.rawMatrix?.isDemo')
 print('tabs',p.locator('#pvSamples').inner_text())
 p.locator('#pvSamples button').first.click()
 p.wait_for_timeout(230)
 print('restored',p.evaluate('[ramanStudio.rawMatrix?.fileName,workspaceNotice.textContent]'))
 if sample:assert p.evaluate('ramanStudio.rawMatrix.fileName.startsWith("PL_LP")')
 p.once('dialog',lambda d:d.accept())
 print('round trip',p.evaluate('''async()=>{
  const a=ProjectArchive, record=await a.saveCurrentProject('two samples')
  const pack=await a.buildPortableRecord(record)
  if(pack.samples.others.length!==1)throw Error('missing samples')
  const prev=pack.samples.others[0].rawMatrix.spectra[0][0]
  if(!await a.openProjectFile(new File([JSON.stringify(pack)],'both.polaris.json')))throw Error('open failed')
  if(ramanSamples.exportRest().others[0].rawMatrix.spectra[0][0]!==prev)throw Error('different data')
  return [pack.schemaVersion,prev,pack.integrity.length]
 }'''))
 p.locator('#themeToggle').click()
 p.wait_for_timeout(380)
 shot('dark')
 p.locator('#themeToggle').click()
 for width,height in [(1366,768),(2560,1440),(3840,2160),(1920,1080)]:
  p.set_viewport_size({'width':width,'height':height})
  p.wait_for_timeout(140)
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth && pvDock.getBoundingClientRect().right<=innerWidth')
 p.locator('#pvDock').click()
 assert not p.locator('#appSidebar').is_visible()
 p.locator('#pvDock').click()
 p.keyboard.press('Control+k')
 p.locator('#pvPalette input').fill('数据处理')
 print(p.locator('#pvPalette div').inner_text()[:130]);p.keyboard.press('Enter')
 assert p.evaluate('workspaceRouter.mode')=='matrix'
 p.locator('#btnWorkspaceSingle').click()
 p.reload()
 p.wait_for_function('()=>workspaceRouter.mode==="single"')
 print('OK')
 
 
 
 for name in ['Tools','Optics','Single','Raman','Matrix','Manual','Spectralab']:
  p.locator('#btnWorkspace'+name).click()
  p.wait_for_timeout(450)
  print(name,p.evaluate('workspaceRouter.mode'),p.locator('.main-stage').bounding_box())
  if name=='Matrix':
   frame=p.frame_locator('#matrixFilterStage iframe')
   frame.locator('#dwFile').set_input_files('../1L.xlsx' if Path('../1L.xlsx').exists() else {'name':'test.csv','mimeType':'text/csv','buffer':b'X,Y\n1,2\n3,4\n5,6'})
   p.wait_for_function('()=>workspaceRouter.matrix()?.state?.rawRows?.length>0')
   print('workbook',p.evaluate('[workspaceRouter.matrix().state.rawRows.length,workspaceRouter.matrix().state.fileName]'))
   p.wait_for_timeout(420)
   child=p.locator('#matrixFilterStage iframe').element_handle().content_frame()
   print('worker',child.evaluate('''async()=>{
    const q=new MatrixComputeQueue(),D=PolarisData.data
    const rows=Array.from({length:10001},(_,i)=>[i,...Array.from({length:10},(_,k)=>Math.sin(i+k))])
    const m={x:0,ys:Array.from({length:10},(_,k)=>k+1),headerRows:0,unit:'V',xUnit:'s'}
    const base=D.parseBase(rows,m)
    const steps=[{op:'sm_sgolay',enabled:true,a:11,b:2,time:'2026'}]
    const direct=D.process(rows,m,steps,{trackChanges:false})
    const other=await q.run(base,m,steps)
    if(JSON.stringify(direct.Y)!==JSON.stringify(other.Y))throw Error('Mismatch')
    const pending=q.run(base,m,steps)
    q.stop()
    let stopped=false
    try{await pending}catch{stopped=true}
    if(!stopped)throw Error('Not stopped')
    return [other.Y.length,other.Y[0].length,stopped]
   }'''))
  shot(name)
 print(errors)
 assert not errors
 ctx.close()


