import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
const attempted=[]
const ctx=vm.createContext({localStorage:{getItem(key){attempted.push(key);return null}},
  sessionStorage:{getItem(key){attempted.push(key);return null}},structuredClone,console,
  requestAnimationFrame(){return 1},cancelAnimationFrame(){}})
ctx.window=ctx.parent=ctx
for (const file of ['file-formats','state-store','processing-recipes','perf-utils']){
  vm.runInContext(await readFile('js/core/'+file+'.js','utf8'),ctx)
}
for(const [type,schemaVersion] of Object.entries(ctx.PolarisFormats.revisions)){
  const item={app:'PolarisView',type,schemaVersion}
  const section=type.endsWith('_snapshot')
  ctx.PolarisFormats.requireSnapshot(item,section)
  for(const version of [undefined,1,2,3,4,5,9,11,'10'])
    assert.throws(()=>ctx.PolarisFormats.requireSnapshot({...item,schemaVersion:version},section))
}
for(const type of ['polarisview_processing_bundle','polarisview_processing_params','polarisview_raman_params']){
  const file={size:100,text:async()=>JSON.stringify({type,version:1})}
  await assert.rejects(ctx.ProcessingRecipes.load(file,()=>true),/新版/)
}
for(const scope of ['raman','shell'])assert.equal(await ctx.WorkspacePreferences.read(scope),null)
assert.deepEqual(attempted,['pv10.session.recipe','pv10.preferences.raman','pv10.preferences.shell'])
let last
const task=ctx.PerfUtils.rafThrottle(function(a){last=[this.id,a]})
task.call({id:1},1);task.call({id:2},5);task.flush()
assert.deepEqual(last,[2,5])
console.log('PASS v10 format rejection, isolated keys, scheduled argument preservation')

let calls=0
ctx.RamanEngine={extractPeakWindow:()=>({id:++calls})}
vm.runInContext(await readFile('js/raman/peak-analysis.js','utf8'),ctx)
const peaks=vm.runInContext('new PeakAnalysis()',ctx)
const matrix={},windows=[{id:1,center:5},{id:2,center:10}]
peaks.compute(matrix,null,windows,{step:1})
windows[0].center++
assert.deepEqual(Array.from(peaks.compute(matrix,null,windows,{step:1}),i=>i.result.id),[3,2])
peaks.compute(matrix,null,windows,{step:2})
peaks.compute({},null,windows,{step:2})
assert.equal(calls,7)
console.log('PASS peak cache invalidation for edits, scan changes and sample changes')
