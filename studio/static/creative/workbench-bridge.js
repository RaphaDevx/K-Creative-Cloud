// Hosts keep this editor alive when switching apps; commands still go through its core.
(()=>{
 const params=new URLSearchParams(location.search),allowed=['photo','video','audio','characters'];
 const setMode=value=>{if(allowed.includes(value)&&mode!==value)document.querySelector(`[data-mode="${value}"]`)?.click();};
 setMode(params.get('mode'));
 if(params.has('workbench')){
  const style=document.createElement('style');style.textContent='body.workbench-focus>header,body.workbench-focus>.modes,body.workbench-focus>main>.library,body.workbench-focus>main>.inspector{display:none!important}body.workbench-focus>main{display:block!important;flex:1;min-height:0;height:100%!important}body.workbench-focus>main>.workspace{height:100%;width:100%}body.workbench-focus{height:100vh;overflow:hidden}';document.head.append(style);document.body.classList.add('workbench-focus');
 }
 if(params.get('assistant')==='1'){document.getElementById('assistant-toggle')?.click();document.getElementById('console-toggle')?.click();}
 addEventListener('keydown',event=>{if(parent!==window&&(event.metaKey||event.ctrlKey)&&(/^[1-7]$/.test(event.key)||event.key.toLowerCase()==='k')){event.preventDefault();parent.postMessage({type:'workbench-shortcut',key:event.key.toLowerCase()},location.origin);}});
 addEventListener('message',event=>{if(event.origin!==location.origin||event.source!==parent)return;if(event.data?.type==='workbench-activate')setMode(event.data.mode);});
})();
