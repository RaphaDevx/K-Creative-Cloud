'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { editorPath, launchNativeEditor } = require('../native-editor');

test('installed native editor is resolved from its packaged resources', () => {
  assert.equal(editorPath({packaged: true, resourcesPath: '/Applications/Studio.app/Contents/Resources'}), '/Applications/Studio.app/Contents/Resources/bin/3d-editor');
  assert.equal(editorPath({packaged: false, repoDir: '/source'}), '/source/3d-editor/target/debug/3d-editor');
});

test('missing packaged editor is reported without invoking another executable', () => {
  let reported = false;
  const app = {isPackaged: true};
  const result = launchNativeEditor({app, resourcesPath: '/missing-native-editor-test', dialog: {showErrorBox: () => {reported = true;}}, spawnProcess: () => {throw new Error('must not spawn');}});
  assert.equal(result.ok, false);
  assert.equal(reported, true);
});

test('native document survives Studio exit and receives no test-report environment', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'native-editor-launch-'));
  fs.mkdirSync(path.join(root, 'bin'));
  fs.writeFileSync(path.join(root, 'bin/3d-editor'), 'fixture');
  const prior = process.env.EDITOR_3D_SMOKE_REPORT;
  process.env.EDITOR_3D_SMOKE_REPORT = '/must-not-overwrite';
  try {
    const child = new EventEmitter(); let detached = false;
    child.unref = () => {detached = true;};
    const app = {isPackaged: true, getPath: () => root};
    const result = launchNativeEditor({app, resourcesPath: root, dialog: {showErrorBox: () => {}}, spawnProcess: (binary, args, options) => {
      assert.equal(binary, path.join(root, 'bin/3d-editor')); assert.deepEqual(args, []);
      assert.equal(options.detached, true); assert.equal(options.stdio, 'ignore');
      assert.equal(options.env.EDITOR_3D_SMOKE_REPORT, undefined); assert.equal(options.shell, undefined);
      return child;
    }});
    assert.equal(result.ok, true); assert.equal(detached, true);
  } finally {
    if (prior === undefined) delete process.env.EDITOR_3D_SMOKE_REPORT; else process.env.EDITOR_3D_SMOKE_REPORT = prior;
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test('Mac build refuses a source bundle lacking the native editor', async () => {
  const hook = require('./prepare-native.cjs');
  await assert.rejects(hook({electronPlatformName: 'darwin', packager: {projectDir: '/nonexistent-native-editor-test/desktop'}}), /source bundle is missing 3d-editor/);
});
