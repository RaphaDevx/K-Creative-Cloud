'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
async function installPlugin({dialog,owner,home,platform=process.platform}) {
 const result=await dialog.showOpenDialog(owner,{title:'Audio-Plug-in installieren',buttonLabel:'Installieren',properties:['openFile','openDirectory'],filters:[{name:'Native Audio-Plug-ins',extensions:platform==='darwin'?['vst3','component']:['vst3']}]});
 if(result.canceled)return {canceled:true};const source=result.filePaths[0],suffix=path.extname(source).toLowerCase();
 if(!['.vst3',...(platform==='darwin'?['.component']:[])].includes(suffix))throw new Error('Ein VST3- oder unterstütztes AU-Plug-in auswählen.');
 const root=platform==='darwin'?path.join(home,'Library/Audio/Plug-Ins',suffix==='.component'?'Components':'VST3'):platform==='win32'?path.join(home,'AppData/Local/Programs/Common/VST3'):path.join(home,'.vst3');
 await fs.mkdir(root,{recursive:true});const target=path.join(root,path.basename(source));
 try{await fs.lstat(target);throw new Error('Dieses Plug-in ist bereits installiert. Die bestehende Version wird nicht überschrieben.');}catch(error){if(error.code!=='ENOENT')throw error;}
 await fs.cp(source,target,{recursive:true,force:false,errorOnExist:true,dereference:false});
 return {installed:true,name:path.basename(source)};
}
module.exports={installPlugin};
