function copyEquation(btn){
  copyText(btn.closest('.equation').dataset.tex);
}

async function copyCode(btn){
  if (!await copyText(btn.parentElement.querySelector('pre').innerText)) return;
  btn.textContent='已复制';
  setTimeout(()=>btn.textContent='复制',1200);
}

function copySectionLink(id){
  const clean=String(id).replace(/^#/,'');
  const link = new URL('index.html?mode=knowledge', location.href);
  link.hash = clean;
  copyText(link.href);
}

function toggleSection(btn){
  const s=btn.closest('.manual-section');
  s.classList.toggle('collapsed');
  btn.textContent=s.classList.contains('collapsed')?'展开':'折叠';
}

function toggleAllSections(){
  const collapse=!$$('.manual-section').every(s=>s.classList.contains('collapsed'));
  $$('.manual-section').forEach(s=>s.classList.toggle('collapsed',collapse));
  toast(collapse?'已折叠全部章节':'已展开全部章节');
}

function setSidebar(open) {
  $('.sidebar').classList.toggle('open', open);
  $('.mobile-toggle').setAttribute('aria-expanded', String(open));
}

function toggleSidebar() {
  setSidebar(!$('.sidebar').classList.contains('open'));
}

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && $('.sidebar').classList.contains('open')) {
    setSidebar(false);
    $('.mobile-toggle').focus();
  }
});
$('.sidebar').addEventListener('click', event => {
  if (event.target.closest('.nav-item')) setSidebar(false);
});

function setFont(delta){
  const cur=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--font-scale'))||1;
  const next=Math.min(1.25,Math.max(.85,cur+delta));
  document.documentElement.style.setProperty('--font-scale',next);
  localStorage.setItem('manual-font',next);
  toast(`字号 ${Math.round(next*100)}%`);
}

function toggleFocus(){
  document.body.classList.toggle('focus-mode');
  const is=document.body.classList.contains('focus-mode');
  document.documentElement.style.setProperty('--content',is?'880px':'1220px');
  localStorage.setItem('manual-focus',is?'1':'0');
  toast(is?'已进入窄栏阅读':'已恢复宽栏');
}

function clearSearch(){
  $('#searchBox').value='';
  runSearch();
}

function debounce(fn, delay) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

function runSearch(){
  const q=$('#searchBox').value.trim().toLowerCase();
  let n=0;
  $$('.manual-section, #workflow, #measurement-reference').forEach(s=>{
    const hit=!q||s.textContent.toLowerCase().includes(q)||s.dataset.title?.toLowerCase().includes(q);
    s.classList.toggle('hidden-section',!hit);
    s.classList.toggle('search-hit',!!q&&hit);
    if(hit)n++;
  });
  $$('.nav-item').forEach(a=>{
    const href = a.getAttribute('href');
    const section = href.startsWith('#') ? document.getElementById(href.slice(1)) : null;
    const matchesTarget = !!q && !a.dataset.search.toLowerCase().includes(q) && !section?.textContent.toLowerCase().includes(q);
    a.classList.toggle('hidden', matchesTarget);
  });
  $('#searchCount').textContent=q?`匹配 ${n} 篇内容`:'输入关键词筛选知识内容';
}

function initChecks(){
  $$('input[type="checkbox"]').forEach((b,i)=>{
    const k='manual-check-'+i;
    b.checked=localStorage.getItem(k)==='1';
    b.addEventListener('change',()=>localStorage.setItem(k,b.checked?'1':'0'));
  });
}


function updateNoteBadges() {
  $$('textarea[data-note-key]').forEach(t => {
    const key = t.dataset.noteKey;
    const hasText = !!localStorage.getItem(key);

    // Update sidebar nav item badge
    const sectionId = key.replace('note-', '');
    const navItem = $(`.nav-item[href="#${sectionId}"]`);
    if (navItem) {
      let badge = navItem.querySelector('.note-badge');
      if (hasText) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'note-badge';
          badge.textContent = '📝 笔记';
          navItem.appendChild(badge);
        }
      } else {
        if (badge) badge.remove();
      }
    }

    // Update heading badge
    const header = document.querySelector(`#${sectionId} h1`);
    if (header) {
      let badge = header.querySelector('.note-badge');
      if (hasText) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'note-badge';
          badge.textContent = '📝 笔记';
          header.appendChild(badge);
        }
      } else {
        if (badge) badge.remove();
      }
    }
  });
}

function initNotes(){
  $$('textarea[data-note-key]').forEach(t=>{
    t.value=localStorage.getItem(t.dataset.noteKey)||'';
    t.oninput=()=>{
      localStorage.setItem(t.dataset.noteKey,t.value);
      updateNoteBadges();
    };
  });
  updateNoteBadges();
}

function exportNotes(){
  const notes={};
  $$('textarea[data-note-key]').forEach(t=>{
    if(t.value.trim()) notes[t.dataset.noteKey]=t.value;
  });
  const blob=new Blob([JSON.stringify(notes,null,2)],{type:'application/json'}),a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=globalThis.ExportNames ? ExportNames.file('偏振光谱手册', '实验笔记', 'json') : '偏振光谱手册_实验笔记.json';
  a.click();
  URL.revokeObjectURL(a.href);
}

function importNotes() {
  $('#noteFile').click();
}

function handleImportNotes(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const notes = JSON.parse(e.target.result);
      if (!notes || typeof notes !== 'object' || Array.isArray(notes)) throw new Error('Invalid notes');
      const entries = $$('textarea[data-note-key]').map(field=>field.dataset.noteKey)
        .filter(key => Object.hasOwn(notes,key) && typeof notes[key] === 'string')
        .map(key=>[key,localStorage.getItem(key),notes[key]]).filter(([,old,value]) => old !== value);
      if (!entries.length) { toast('没有可更新的笔记'); return; }
      const conflicts = entries.filter(([,old]) => old);
      if (conflicts.length && !confirm('将导入 ' + entries.length + ' 篇笔记，覆盖 ' + conflicts.length +
        ' 篇已有内容。\n' + conflicts.map(([key])=>key).join('、') + '\n确定覆盖？')) return;
      const written = [];
      try {
        for (const item of entries) {
          localStorage.setItem(item[0],item[2]);
          written.push(item);
        }
      } catch {
        for (const [key,old] of written.reverse()) {
          if (old === null) localStorage.removeItem(key); else localStorage.setItem(key,old);
        }
        toast('存储空间不足，未导入笔记');
        return;
      }
      initNotes();
      toast('已导入 ' + entries.length + ' 篇笔记');
    } catch(err) {
      toast('解析失败，请上传正确的 JSON 笔记文件');
    } finally { event.target.value = ''; }
  };
  reader.onerror = () => { event.target.value = ''; toast('笔记文件读取失败'); };
  reader.readAsText(file);
}

function resetLocal(){
  if(confirm('清除检查框、笔记、主题与阅读设置？')){
    Object.keys(localStorage).filter(k=>k.startsWith('manual-')||k.startsWith('note-')).forEach(k=>localStorage.removeItem(k));
    location.reload();
  }
}

const readingPane = $('#mainContent');
const splitReading = matchMedia('(min-width: 1101px)');

function readingScroller() {
  return splitReading.matches ? readingPane : document.scrollingElement;
}

function updateProgress() {
  const scroller = readingScroller();
  const travel = scroller.scrollHeight - scroller.clientHeight;
  const progress = travel > 0 ? scroller.scrollTop / travel * 100 : 0;
  $('#progressBar').style.width = progress + '%';
}

function scrollReadingToTop() {
  readingScroller().scrollTo({ top: 0, behavior: 'smooth' });
}

window.addEventListener('scroll', updateProgress, { passive: true });
readingPane.addEventListener('scroll', updateProgress, { passive: true });
splitReading.addEventListener('change', updateProgress);
window.addEventListener('hashchange', () => {
  if (location.hash === '#top') scrollReadingToTop();
});
document.addEventListener('click', event => {
  if (event.target.closest('a[href="#top"]')) scrollReadingToTop();
});

const observer=new IntersectionObserver(es=>es.forEach(e=>{
  if(e.isIntersecting){
    $$('.nav-item').forEach(a=>a.classList.remove('active'));
    document.querySelector(`.nav-item[href="#${e.target.id}"]`)?.classList.add('active');
  }
}),{rootMargin:'-18% 0px -72% 0px'});

$$('.manual-section, #workflow, #measurement-reference').forEach(s=>observer.observe(s));

function followLegacyToolLink() {
  if (embeddedReference || !/^#(?:toolbox|panel-[a-z-]+)$/.test(location.hash)) return;
  const legacyFit = location.hash === '#panel-polfit';
  const link = new URL(legacyFit ? 'index.html?mode=single#fit' : 'index.html?mode=tools', location.href);
  if (!legacyFit && location.hash !== '#toolbox') link.hash = location.hash;
  location.replace(link.href);
}
followLegacyToolLink();
window.addEventListener('hashchange', followLegacyToolLink);

$('#searchBox').addEventListener('keydown', e => {
  if (e.key === 'Escape') clearSearch();
  if (e.key === 'Enter' && !e.isComposing) {
    runSearch();
    const first = document.querySelector('.manual-section.search-hit');
    if (first) {
      first.classList.remove('collapsed');
      first.scrollIntoView({block:'start'});
    }
  }
});
$('#searchBox').addEventListener('input', debounce(runSearch, 150));

for (const anchor of $$('.heading-anchor')) {
  anchor.addEventListener('click', event => {
    event.preventDefault();
    copySectionLink(anchor.getAttribute('href'));
  });
}

const fontScale = localStorage.getItem('manual-font');
if (fontScale) document.documentElement.style.setProperty('--font-scale', fontScale);
if (localStorage.getItem('manual-focus') === '1') {
  document.body.classList.add('focus-mode');
  document.documentElement.style.setProperty('--content', '880px');
}

// Keep wide scientific tables independently scrollable on narrow workspaces.
for (const table of $$('.section-body table')) {
  const viewport = document.createElement('div');
  viewport.className = 'reference-table-viewport';
  table.before(viewport);
  viewport.append(table);
}

initChecks();
initNotes();
updateProgress();

bindReferenceActions({
  clearSearch, toggleTheme, toggleFocus, setFont, toggleAllSections,
  exportNotes, importNotes, handleImportNotes, resetLocal, copySectionLink,
  toggleSection, copyEquation, copyCode, toggleSidebar,
  'window.print()': () => window.print(),
  "scrollTo({top:0,behavior:'smooth'})": scrollReadingToTop
});
