import {defineConfig} from 'vite';
export default defineConfig({build:{
  target:'es2022', outDir:'js/shell',emptyOutDir:true, minify:false,
  lib:{entry:'src/workbench.ts',formats:['es'],fileName:()=> 'workbench.js'}
}});
