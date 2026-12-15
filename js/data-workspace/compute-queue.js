// Only one matrix edit can commit. Replacing it also stops ongoing numeric work.
class MatrixComputeQueue {
  #worker;
  #source;
  #reject;
  stop() {
    this.#worker?.terminate();
    this.#worker=this.#source=null;
    this.#reject?.(new Error('计算已取消，保留上次结果'));
    this.#reject=null;
  }
  invalidate(){
    if(this.#reject)this.stop();
  }
  run(base,mapping,steps){
    this.invalidate();
    const worker=this.#worker ??= new Worker('js/data-workspace/process-worker.js');
    return new Promise((resolve,reject)=>{
      this.#reject=reject;
      worker.onmessage=({data})=>{
        if(worker!==this.#worker)return;
        this.#reject=null;
        if(data.error)reject(new Error(data.error));
        else resolve({...data.result,original:{x:base.x,Y:base.Y,ids:base.ids}});
      };
      worker.onerror=e=>{
        if(worker!==this.#worker)return;
        reject(new Error(e.message || '矩阵处理线程启动失败'));
        this.stop();
      };
      try{
        worker.postMessage({base:this.#source===base?null:base,mapping,steps});
        this.#source=base;
      }catch(error){reject(error);this.stop();}
    });
  }
}
