'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const {workspaceURL,targetBounds,createWorkspaceWindows}=require('../workspace-windows');
test('workspace window routes are fixed loopback destinations',()=>{
 assert.equal(workspaceURL('http://127.0.0.1:47200','audio'),'http://127.0.0.1:47200/workspace?view=audio&detached=1');
 assert.throws(()=>workspaceURL('https://example.com','audio'));assert.throws(()=>workspaceURL('http://127.0.0.1:47200','../../anything'));
});
test('display choice uses actual work areas and rejects unplugged displays',()=>{
 const one={id:1,workArea:{x:0,y:0,width:1200,height:800}},two={id:2,workArea:{x:-1920,y:0,width:1920,height:1080}};
 assert.deepEqual(targetBounds([one,two],'2',one),two.workArea);assert.deepEqual(targetBounds([one,two],null,one),one.workArea);assert.throws(()=>targetBounds([one],'2',one));
});
test('untrusted frames cannot create privileged native windows',()=>{
 const controller=createWorkspaceWindows({BrowserWindow:{},screen:{},preload:'/test',getContext:()=>({ready:true,origin:'http://127.0.0.1:47200'})});
 assert.throws(()=>controller.open({sender:{mainFrame:{}},senderFrame:{url:'http://evil.test'}},{view:'audio'}),/Absender|bereit/);
});
test('native window reuse and requested fullscreen preserve one child per view',()=>{
 const owners=[];let created=0;
 class Window{constructor(options){this.options=options;this.webContents={on(){},setWindowOpenHandler(){}};created++;owners.push(this);}on(){}loadURL(url){this.url=url;}setFullScreen(on){this.fullscreen=on;}isDestroyed(){return false;}setBounds(b){this.bounds=b;}show(){}focus(){}}
 Window.fromWebContents=()=>({getBounds:()=>({x:0,y:0,width:800,height:600})});
 const frame={url:'http://127.0.0.1:47200/workspace'},event={sender:{mainFrame:frame},senderFrame:frame};const display={id:2,workArea:{x:1200,y:0,width:1600,height:1000}};
 const controller=createWorkspaceWindows({BrowserWindow:Window,screen:{getAllDisplays:()=>[display],getDisplayMatching:()=>display},preload:'/test',getContext:()=>({ready:true,origin:'http://127.0.0.1:47200'})});
 assert.equal(controller.open(event,{view:'audio',displayId:'2',fullscreen:true}).reused,false);assert.equal(owners[0].fullscreen,true);assert.equal(owners[0].options.x,1200);
 assert.equal(controller.open(event,{view:'audio',displayId:'2'}).reused,true);assert.equal(created,1);assert.equal(owners[0].fullscreen,false);
});
