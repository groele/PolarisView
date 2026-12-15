from playwright.sync_api import sync_playwright
import pathlib,sys,threading,http.server,time,os
class H(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),H)
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',headless=True)
 p=b.new_page(viewport={'width':1440,'height':900})
 p.on('pageerror',lambda e:print('ERROR',e))
 p.on('console',lambda m:print(m.text[:180]) if m.type=='error' else None)
 start=time.monotonic()
 import json
 if not pathlib.Path('output/pv10/base/index.html').exists():raise RuntimeError('Extract baseline into output/pv10/base first')
 runs=[]
 for url in ['/output/pv10/base/index.html?mode=raman','/index.html?mode=raman']:
  p.goto('http://127.0.0.1:%d'%server.server_port+url)
  p.wait_for_timeout(400)
  print(url)
  data=p.evaluate('''async()=>{
  const t=()=>performance.now(),frame=()=>new Promise(r=>requestAnimationFrame(r))
  const ready=performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd
  let text=Array.from({length:10000},(_,i)=>[i+1,...Array.from({length:100},(_,j)=>100+(i+j)%100)].join(',')).join('\\n')
  const file=new File([text],'large.csv')
  const s=ramanStudio
  let cancelled=null
  if(s.io.parseText){
    const job=s.io.parseText([{text,name:'cancel.csv'}],false)
    pvCancel.click()
    try{await job;cancelled=false}catch{cancelled=s.io.jobs.size===0}
  }
  const out=[]
  for(let i=0;i<3;i++){
   let ticks=[],last=t(),start=last
   let timer=setInterval(()=>{let a=t();ticks.push(a-last);last=a},8)
   let ok=await s.loadFiles([file])
   let done=t()
   await frame();await frame();clearInterval(timer)
   if(!ok)throw Error(ramanToast.textContent)
   out.push([Math.round(done-start),Math.round(Math.max(...ticks)),ticks.length,s.rawMatrix.spectra[99][9999]])
  }
  const chart=s.spectrumChart
  const times=[]
  for(let i=0;i<45;i++){
   await frame()
   times.push(t())
   chart.dispatchAction({type:'dataZoom',dataZoomIndex:0,start:i/2,end:100-i/2})
  }
  const dt=times.slice(1).map((v,k)=>v-times[k]).sort((a,b)=>a-b)
  return {ready,canvas:document.querySelector('.main-stage').offsetWidth,cancelled,out,fps:Math.round(44000/(times.at(-1)-times[0])),p95:Math.round(dt[41])}
 }''')
  runs.append(data);print(data)
 pathlib.Path('output/pv10/benchmark.json').write_text(json.dumps(runs))
 p.wait_for_timeout(500)
 p.evaluate('()=>ramanBtnLoadDemo.click()')
 p.wait_for_timeout(350)
 cdp=p.context.new_cdp_session(p)
 def memory():
  cdp.send('HeapProfiler.collectGarbage')
  return round(cdp.send('Runtime.getHeapUsage')['usedSize']/1048576,2)
 measurements=[]
 for cycle in range(4):
  metrics=p.evaluate('''async()=>{
   const times=[]
   for(let i=0;i<20;i++){
    const t=performance.now()
    pvDock.click()
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
    times.push(performance.now()-t)
   }
   return times.sort((a,b)=>a-b)[18]
  }''')
  measurements.append([round(metrics,1),memory()])
 print('dock P95 ms and JS heap MiB',measurements)
 pathlib.Path('output/pv10/layout.json').write_text(json.dumps(measurements))
 b.close()
