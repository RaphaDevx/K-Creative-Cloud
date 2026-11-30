// Hosts keep this editor alive when switching apps; commands still go through its core.
(()=>{
 const params=new URLSearchParams(location.search),allowed=['photo','video','audio','characters'];
 const setMode=value=>{if(allowed.includes(value)&&mode!==value)document.querySelector(`[data-mode="${value}"]`)?.click();};
 setMode(params.get('mode'));
 if(params.has('workbench')){
  const style=document.createElement('style');
  style.textContent='body.workbench-focus{height:100dvh;overflow:hidden;display:flex;flex-direction:column}body.workbench-focus>.modes,body.workbench-focus>header>.logo,body.workbench-focus>header>.identity,body.workbench-focus>footer{display:none!important}body.workbench-focus>header{height:auto;min-height:48px;flex-shrink:0;padding:6px 12px;gap:8px;flex-wrap:wrap}body.workbench-focus>main{flex:1;min-height:0;height:auto!important;overflow:auto}body.workbench-focus>main>.workspace{min-width:0;min-height:0}body.workbench-panels-hidden>main>.library,body.workbench-panels-hidden>main>.inspector{display:none!important}body.workbench-panels-hidden>main{display:block!important}body.workbench-panels-hidden>main>.workspace{height:100%;width:100%}@media(max-width:600px){body.workbench-focus #saved{display:none}body.workbench-focus #projects{max-width:180px}}';
  document.head.append(style);document.body.classList.add('workbench-focus');
  const toggle=document.createElement('button');toggle.id='workbench-panels';
  const sync=()=>{const hidden=document.body.classList.contains('workbench-panels-hidden');toggle.textContent=hidden?'Werkzeuge einblenden':'Arbeitsfläche vergrössern';toggle.setAttribute('aria-pressed',String(hidden));};
  toggle.onclick=()=>{document.body.classList.toggle('workbench-panels-hidden');sync();dispatchEvent(new Event('resize'));};
  if(matchMedia('(max-width:750px)').matches)document.body.classList.add('workbench-panels-hidden');
  document.querySelector('header').append(toggle);sync();
  document.getElementById('projects')?.setAttribute('aria-label','Projekt auswählen');
  document.getElementById('new').textContent='＋ Neues Projekt';document.getElementById('export').textContent='Exportieren ↗';
 }
 if(params.get('assistant')==='1'){
  const style=document.createElement('style');style.textContent='body.assistant-only>.modes,body.assistant-only>main,body.assistant-only>footer{display:none!important}body.assistant-only>#console{flex:1;min-height:0;overflow:auto;margin-right:460px}body.assistant-only .console-grid{grid-template-columns:1fr;height:100%}body.assistant-only .console-grid>div:first-child{display:none}body.assistant-only #terminal-output{height:calc(100vh - 240px)!important;min-height:200px}body.assistant-only #assistant-panel{top:85px;bottom:12px}body.assistant-only #assistant-close{display:none}@media(max-width:900px){body.assistant-only>#console{margin-right:0}body.assistant-only #assistant-panel{position:relative;inset:auto;width:auto;max-height:55vh;margin:8px}}';document.head.append(style);document.body.classList.add('assistant-only');
  document.getElementById('assistant-toggle')?.click();document.getElementById('console-toggle')?.click();
 }
 addEventListener('keydown',event=>{if(parent!==window&&(event.metaKey||event.ctrlKey)&&(/^[1-7]$/.test(event.key)||event.key.toLowerCase()==='k')){event.preventDefault();parent.postMessage({type:'workbench-shortcut',key:event.key.toLowerCase()},location.origin);}});
 addEventListener('message',event=>{if(event.origin!==location.origin||event.source!==parent)return;if(event.data?.type==='workbench-activate')setMode(event.data.mode);});
})();
