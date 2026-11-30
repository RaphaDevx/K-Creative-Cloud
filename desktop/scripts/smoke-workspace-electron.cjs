'use strict';
// Run with an isolated Electron runtime and a disposable source backend.
const {app,BrowserWindow,ipcMain,screen}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createWorkspaceWindows}=require('../workspace-windows');
const output=process.env.TEST_WORKSPACE_OUTPUT;
if(!output)throw Error('Explicit private test output directory required.');
app.setPath('userData',path.join(output,'electron-profile'));
const origin=process.env.TEST_WORKSPACE_ORIGIN||'http://127.0.0.1:48763';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const controller=createWorkspaceWindows({BrowserWindow,screen,preload:path.resolve(__dirname,'../preload.js'),getContext:()=>({ready:true,origin})});
 ipcMain.handle('workspace-displays',e=>controller.displays(e));ipcMain.handle('open-workspace-window',(e,o)=>controller.open(e,o));ipcMain.handle('workspace-fullscreen',e=>controller.toggle(e));
 const main=new BrowserWindow({width:1280,height:900,webPreferences:{preload:path.resolve(__dirname,'../preload.js'),nodeIntegration:false,contextIsolation:true,sandbox:true}});
 await main.loadURL(origin+'/workspace');await wait(500);
 const displays=await main.webContents.executeJavaScript('window.electronBridge.workspaceDisplays()');assert.ok(displays.length);
 await main.webContents.executeJavaScript(`window.electronBridge.openWorkspaceWindow({view:'audio',displayId:${JSON.stringify(displays[0].id)},fullscreen:true})`);
 await wait(800);const audio=BrowserWindow.getAllWindows().find(w=>w!==main);assert.ok(audio.webContents.getURL().includes('view=audio'));assert.equal(audio.isFullScreen(),true);
 await main.webContents.executeJavaScript(`window.electronBridge.openWorkspaceWindow({view:'audio',displayId:${JSON.stringify(displays[0].id)},fullscreen:true})`);assert.equal(BrowserWindow.getAllWindows().length,2);
 await main.webContents.executeJavaScript(`window.electronBridge.openWorkspaceWindow({view:'ai',displayId:${JSON.stringify(displays[0].id)},fullscreen:false})`);await wait(500);assert.equal(BrowserWindow.getAllWindows().length,3);
 const result={ok:true,actual_electron_runtime:process.versions.electron,actual_displays:displays.length,independent_editor_and_ai_windows:true,native_fullscreen_verified:audio.isFullScreen(),window_reuse:true};
 fs.writeFileSync(path.join(output,'electron-windows.json'),JSON.stringify(result,null,2));fs.writeFileSync(path.join(output,'electron-desktop.png'),(await main.webContents.capturePage()).toPNG());console.log('ELECTRON_WORKSPACE_CHECK_PASSED',JSON.stringify(result));
 app.quit();
}).catch(error=>{console.error(error);app.exit(1);});
