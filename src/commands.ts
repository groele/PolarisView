export function installCommands(mode:()=>string,history:(redo:boolean)=>void) {
  const dialog=document.querySelector<HTMLDialogElement>('#pvPalette')!
  const search=dialog.querySelector('input')!, list=dialog.querySelector('div')!
  function draw(){
    list.replaceChildren()
    const doc=document.querySelector<HTMLIFrameElement>('[data-workspace-panel="'+mode()+'"] iframe')?.contentDocument ?? document
    const targets=new Set([...document.querySelectorAll<HTMLElement>('.workspace-link,.header-actions button,#pvStrip button,#pvFooter button'),
      ...doc.querySelectorAll<HTMLElement>('button,summary,label[for]')])
    for (const t of targets) {
      if(t.closest('dialog,[hidden]:not([role=tabpanel])') || t.matches(':disabled,#pvSearch') || t.closest('[data-workspace-panel]')?.getAttribute('data-workspace-panel') && t.closest('[data-workspace-panel]')?.getAttribute('data-workspace-panel')!==mode())continue
      const label=t.textContent?.trim().replace(/\s+/g,' ') || t.title
      const query=search.value.trim().toLowerCase()
      if(!label || !(label+' '+t.title).toLowerCase().includes(query))continue
      if(t.closest('#appSidebar') && (mode()==='raman')!==!!t.closest('#ramanSidebarPane,#ramanSidebarTabNav'))continue
      if(!t.getClientRects().length && !t.closest('details') && !t.closest('#appSidebar'))continue
      const b=document.createElement('button')
      b.textContent=label.slice(0,72)
      b.onclick=()=>{
        dialog.close()
        if(t.closest('#appSidebar')){
          if(document.body.classList.contains('pv-closed'))document.getElementById('pvDock')!.click()
          const tab=t.closest('.tab-pane,[role=tabpanel]')?.id
          if(tab)document.querySelector<HTMLElement>('[aria-controls="'+tab+'"]')?.click()
        }
        for(let el=t.parentElement;el;el=el.parentElement)if(el.tagName==='DETAILS')(el as HTMLDetailsElement).open=true
        t.scrollIntoView({block:'nearest'})
        if(t.tagName==='LABEL')doc.getElementById(t.getAttribute('for')!)?.focus()
        else t.click()
      }
      if(label.toLowerCase()===query)list.prepend(b);else list.append(b)
    }
    if(!list.children.length)list.textContent='未找到可用工具'
  }
  const open=()=>{search.value='';draw();dialog.showModal();search.focus()}
  search.oninput=draw
  search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();list.querySelector('button')?.click()};if(e.key==='ArrowDown')list.querySelector('button')?.focus()}
  document.getElementById('pvSearch')!.onclick=open
  function key(e:KeyboardEvent){
    if(e.defaultPrevented||!(e.ctrlKey||e.metaKey)||e.altKey||e.isComposing||document.querySelector('dialog[open]'))return
    if(e.key.toLowerCase()==='k'){e.preventDefault();open()}
    if(e.key.toLowerCase()==='z' && !(e.target as Element)?.closest('input,textarea,select,[contenteditable]')&&['raman','matrix'].includes(mode())){
      e.preventDefault();history(e.shiftKey)
    }
  }
  window.addEventListener('keydown',key)
  document.querySelectorAll('iframe').forEach(f=>f.addEventListener('load',()=>f.contentDocument?.addEventListener('keydown',key)))
}
