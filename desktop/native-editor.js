'use strict';
// The native editor owns its scene, unsaved-file dialogs and AI process lifecycle.
// Closing the Studio shell must not terminate an unsaved native document.
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

function editorPath({ packaged, resourcesPath, repoDir, platform = process.platform }) {
  const filename = platform === 'win32' ? '3d-editor.exe' : '3d-editor';
  return packaged ? path.join(resourcesPath, 'bin', filename)
    : path.join(repoDir, '3d-editor', 'target', 'debug', filename);
}
function launchNativeEditor({ app, dialog, resourcesPath = process.resourcesPath, repoDir, scenePath = null, aiBroker = null, onExit = () => {}, spawnProcess = spawn }) {
  const binary = editorPath({ packaged: app.isPackaged, resourcesPath, repoDir });
  if (!fs.existsSync(binary)) {
    dialog.showErrorBox('3D-Editor nicht verfügbar', 'Das native 3D-Editor-Programm fehlt in dieser Installation. Installiere das aktuelle vollständige K-Creative-Paket.');
    return { ok: false };
  }
  if (scenePath !== null && (typeof scenePath !== 'string' || !path.isAbsolute(scenePath) || path.extname(scenePath).toLowerCase() !== '.scene3d' || !fs.existsSync(scenePath))) throw new Error('Ungültige Szenendatei.');
  const env = { ...process.env };
  // Opt-in build diagnostics must never leak into a normal launched document.
  delete env.EDITOR_3D_SMOKE_REPORT;
  if(aiBroker?.url && aiBroker?.token){const origin=new URL(aiBroker.url);if(origin.protocol!=='http:'||origin.hostname!=='127.0.0.1')throw new Error('Ungültiger KI-Broker.');env.K_CREATIVE_AI_BROKER_URL=origin.origin;env.K_CREATIVE_AI_BROKER_TOKEN=aiBroker.token;}
  const child = spawnProcess(binary, scenePath ? ['--scene', scenePath] : [], { cwd: app.getPath('documents'), env, detached: true, stdio: 'ignore' });
  child.once('exit', onExit);
  child.once('error', onExit);
  child.once('error', error => dialog.showErrorBox('3D-Editor konnte nicht starten', error.message));
  child.unref();
  return { ok: true, pid: child.pid };
}
module.exports = { editorPath, launchNativeEditor };
