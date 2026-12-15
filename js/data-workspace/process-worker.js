// Keep the parsed source and reusable intermediate stages in this worker.
importScripts('../core/spectral-math.js','matrix-outliers.js','matrix-baseline.js','matrix-smoothing.js','data-engine.js');
let source, cache;
self.onmessage = ({data:{base,mapping,steps}}) => {
  try {
    if (base) {source=base; cache={};}
    const result=PolarisData.data.process(null,mapping,steps,{base:source,cache,trackChanges:false});
    // The owner already retains the immutable original series.
    delete result.original;
    self.postMessage({result});
  } catch(error) { self.postMessage({error:error.message}); }
};
