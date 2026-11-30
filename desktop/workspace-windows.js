'use strict';
const path = require('node:path');
const VIEWS = new Set(['home','scene','photo','video','audio','library','ai','assistant']);
function workspaceURL(origin, view) {
  if (!VIEWS.has(view)) throw new Error('Unbekannter Arbeitsbereich.');
  const base = new URL(origin);
  if (base.protocol !== 'http:' || base.hostname !== '127.0.0.1') throw new Error('Kein lokaler Workspace.');
  return view === 'assistant' ? `${base.origin}/creative?assistant=1` : `${base.origin}/workspace?view=${view}&detached=1`;
}
function targetBounds(displays, requested, current) {
  if (requested === null || requested === undefined || requested === '') return current.workArea;
  const display = displays.find(d => String(d.id) === String(requested));
  if (!display) throw new Error('Der Bildschirm ist nicht mehr verbunden.');
  return display.workArea;
}
function createWorkspaceWindows({BrowserWindow, screen, preload, getContext}) {
  const windows = new Map();
  function trusted(event) {
    const context = getContext();
    if (!context.ready || event.senderFrame !== event.sender.mainFrame) throw new Error('Workspace ist nicht bereit.');
    const url = new URL(event.senderFrame.url);
    if (url.origin !== new URL(context.origin).origin) throw new Error('Unbekannter Workspace-Absender.');
    return context;
  }
  return {
    displays(event) {trusted(event);const current=screen.getDisplayMatching(BrowserWindow.fromWebContents(event.sender).getBounds()).id;return screen.getAllDisplays().map(d=>({id:String(d.id),name:d.label||`Bildschirm ${d.id}`,primary:d.id===screen.getPrimaryDisplay().id,current:d.id===current}));},
    toggle(event) {trusted(event);const window=BrowserWindow.fromWebContents(event.sender);window.setFullScreen(!window.isFullScreen());return window.isFullScreen();},
    open(event, options={}) {
      const context=trusted(event);
      if (!options || typeof options !== 'object' || Array.isArray(options) || Object.keys(options).some(k=>!['view','displayId','fullscreen'].includes(k))) throw new Error('Ungültige Fensteroptionen.');
      const url=workspaceURL(context.origin,options.view);
      if (options.fullscreen !== undefined && typeof options.fullscreen !== 'boolean') throw new Error('Ungültiger Vollbildmodus.');
      const owner=BrowserWindow.fromWebContents(event.sender);
      const bounds=targetBounds(screen.getAllDisplays(),options.displayId,screen.getDisplayMatching(owner.getBounds()));
      let window=windows.get(options.view);
      if (window && !window.isDestroyed()) {window.setFullScreen(false);window.setBounds(bounds);window.setFullScreen(options.fullscreen===true);window.show();window.focus();return {ok:true,reused:true};}
      window=new BrowserWindow({...bounds,minWidth:640,minHeight:480,title:`K-Creative · ${options.view}`,backgroundColor:'#111517',webPreferences:{preload:path.resolve(preload),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
      windows.set(options.view,window);
      window.webContents.on('will-navigate',(e,next)=>{if(next!==url)e.preventDefault();});
      window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      window.on('closed',()=>windows.delete(options.view));
      window.loadURL(url);window.setFullScreen(options.fullscreen===true);
      return {ok:true,reused:false};
    },
    closeAll() {for(const window of windows.values())if(!window.isDestroyed())window.close();windows.clear();}
  };
}
module.exports={workspaceURL,targetBounds,createWorkspaceWindows};
