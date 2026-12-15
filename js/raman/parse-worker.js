// Parse outside the UI thread, transfer matrix storage without a second copy.
importScripts('xlsx-reader.js');
self.onmessage = ({data:{items,label}}) => {
  try {
    let matrix;
    if (items.length === 1) {
      const {rows,meta}=XlsxReader.parseDelimitedTextWithMeta(items[0].text);
      matrix=XlsxReader.buildSpectralMatrix(rows,items[0].name,meta);
    } else matrix=XlsxReader.mergeTextFiles(items,label);
    self.postMessage({matrix},[matrix.shiftAxis,...matrix.spectra].map(series=>series.buffer));
  } catch(error) { self.postMessage({error:error.message}); }
};
