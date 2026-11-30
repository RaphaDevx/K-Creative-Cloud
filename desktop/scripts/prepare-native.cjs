'use strict';
// Runs only inside K-Dev's build job, before electron-builder signs resources.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed (${result.status})`);
}
module.exports = async context => {
  if (context.electronPlatformName !== 'darwin') throw new Error('Native editor delivery currently requires the verified macOS build route.');
  const repo = path.resolve(context.packager.projectDir, '..');
  const manifest = path.join(repo, '3d-editor', 'Cargo.toml');
  if (!fs.existsSync(manifest)) throw new Error('K-Dev source bundle is missing 3d-editor. Apply the reviewed worker include configuration before building.');
  const mediaPrefix = process.env.K_CREATIVE_MEDIA_PREFIX || path.join(os.homedir(), 'KCreativeTools/ffmpeg');
  const env = { ...process.env, PATH: [path.join(mediaPrefix, 'bin'), path.join(os.homedir(), '.cargo/bin'), '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].join(path.delimiter) };
  const hasMediaTool = name => spawnSync(name, ['-version'], { env, stdio: 'ignore' }).status === 0;
  if (!hasMediaTool('ffmpeg') || !hasMediaTool('ffprobe')) {
    run('bash', [path.join(repo, 'desktop/scripts/prepare-mac-media.sh')], { cwd: repo, env });
  }
  // Package the actual portable backend and resources rather than legacy-only PyInstaller.
  run('bash', [path.join(repo, 'desktop/scripts/build-backend.sh')], { cwd: repo, env });
  const { checkBackend } = require('./check-backend.cjs');
  const version = JSON.parse(fs.readFileSync(path.join(context.packager.projectDir, 'package.json'), 'utf8')).version;
  const backendEvidence = await checkBackend({command: path.join(repo, 'studio/dist/k-creative-server'), resources: path.join(repo, 'studio/dist/resources'), version, env});
  console.log('PACKAGED_BACKEND_CHECK_PASSED', JSON.stringify(backendEvidence));
  require('./check-swift-companion.cjs').checkCompanion(context.packager.projectDir, env);
  run('cargo', ['test', '--manifest-path', manifest, '--locked'], { cwd: repo, env });
  run('cargo', ['build', '--manifest-path', manifest, '--release', '--locked'], { cwd: repo, env });
  const binary = path.join(repo, '3d-editor/target/release/3d-editor');
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'editor3d-release-check-'));
  try {
    const scene = path.join(fixture, 'test.scene3d');
    const group = path.join(fixture, 'group.json');
    const report = path.join(fixture, 'gui.json');
    fs.writeFileSync(group, JSON.stringify({expected_revision: 0, actor: 'mac-release-check', task_path: ['Release'], label: 'Mac-Würfel', commands: [{ action: 'add', primitive: 'cube' }]}));
    run(binary, ['new', scene], { env });
    run(binary, ['apply', scene, group, scene], { env });
    run(binary, ['export-obj', scene, path.join(fixture, 'cube.obj')], { env });
    run(binary, ['--scene', scene], { env: { ...env, EDITOR_3D_SMOKE_REPORT: report }, timeout: 45000 });
    const evidence = JSON.parse(fs.readFileSync(report, 'utf8'));
    if (!evidence.ok || evidence.backend !== 'Metal' || evidence.painted_frames < 8 || evidence.objects !== 1 || !evidence.live_bridge) throw new Error(`Native Metal GUI smoke failed: ${JSON.stringify(evidence)}`);
    const evidenceDir = path.join(context.packager.projectDir, 'release');
    fs.mkdirSync(evidenceDir, { recursive: true });
    fs.writeFileSync(path.join(evidenceDir, 'native-editor-verification.json'), JSON.stringify(evidence, null, 2));
    console.log('NATIVE_EDITOR_MAC_CHECK_PASSED', JSON.stringify(evidence));
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
};
