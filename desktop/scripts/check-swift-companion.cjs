'use strict';
// Executes only inside the mandatory K-Dev Mac build job, no signing/upload.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
function checkCompanion(desktop,env) {
 const project=path.join(desktop,'apple-companion/KCreative.xcodeproj');
 if(!fs.existsSync(project))throw Error('SwiftUI companion source is missing from build bundle.');
 const result=spawnSync('xcrun',['simctl','list','devices','available','--json'],{env,encoding:'utf8',timeout:30000});
 if(result.status!==0)throw Error('Cannot inspect available Apple simulators.');
 const devices=JSON.parse(result.stdout).devices;
 const options=Object.entries(devices).filter(([runtime])=>runtime.includes('iOS')).flatMap(([runtime,list])=>list.map(device=>({...device,runtime}))).filter(d=>d.isAvailable&&d.name.includes('iPhone'));
 const device=options[0];
 if(!device)throw Error('A real available iPhone simulator is required for companion tests.');
 const typeList=spawnSync('xcrun',['simctl','list','devicetypes','--json'],{env,encoding:'utf8',timeout:30000});
 if(typeList.status!==0)throw Error('Cannot inspect simulator device types.');
 const type=device.deviceTypeIdentifier||JSON.parse(typeList.stdout).devicetypes.find(d=>d.name===device.name)?.identifier;
 if(!type)throw Error('No matching iPhone simulator type.');
 const created=spawnSync('xcrun',['simctl','create',`KCreative Checks ${process.pid}`,type,device.runtime],{env,encoding:'utf8',timeout:30000});
 if(created.status!==0||!/[0-9A-F-]{36}/i.test(created.stdout.trim()))throw Error('Cannot create isolated companion test simulator.');
 const testDevice=created.stdout.trim();
 const derived=fs.mkdtempSync(path.join(os.tmpdir(),'kcreative-swift-check-'));
 try {
  const test=spawnSync('xcodebuild',['test','-project',project,'-scheme','KCreative','-destination',`platform=iOS Simulator,id=${testDevice}`,'-derivedDataPath',derived,'CODE_SIGNING_ALLOWED=NO'],{env,stdio:'inherit',timeout:600000});
  if(test.error)throw test.error;if(test.status!==0)throw Error('Native SwiftUI companion simulator tests failed.');
  console.log('SWIFT_COMPANION_CHECK_PASSED',JSON.stringify({simulator:device.name,scheme:'KCreative',signing:false,tests:'AssetLibraryTests'}));
 } finally {spawnSync('xcrun',['simctl','shutdown',testDevice],{env,stdio:'ignore',timeout:30000});spawnSync('xcrun',['simctl','delete',testDevice],{env,stdio:'ignore',timeout:30000});fs.rmSync(derived,{recursive:true,force:true});}
}
module.exports={checkCompanion};
