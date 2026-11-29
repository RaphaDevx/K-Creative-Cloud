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
function launchNativeEditor({ app, dialog, resourcesPath = process.resourcesPath, repoDir, spawnProcess = spawn }) {
  const binary = editorPath({ packaged: app.isPackaged, resourcesPath, repoDir });
  if (!fs.existsSync(binary)) {
    dialog.showErrorBox('3D-Editor nicht verfügbar', 'Das native 3D-Editor-Programm fehlt in dieser Installation. Installiere das aktuelle vollständige K-Creative-Paket.');
    return { ok: false };
  }
  const env = { ...process.env };
  // Opt-in build diagnostics must never leak into a normal launched document.
  delete env.EDITOR_3D_SMOKE_REPORT;
  const child = spawnProcess(binary, [], { cwd: app.getPath('documents'), env, detached: true, stdio: 'ignore' });
  child.once('error', error => dialog.showErrorBox('3D-Editor konnte nicht starten', error.message));
  child.unref();
  return { ok: true };
}
module.exports = { editorPath, launchNativeEditor };
