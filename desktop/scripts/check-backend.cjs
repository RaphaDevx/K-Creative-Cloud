'use strict';
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

function request(url, token) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers: token ? {'X-K-Creative-Token': token} : {}, timeout: 1000 }, res => {
      let body = '';
      res.on('data', data => { if (body.length < 65536) body += data; });
      res.on('error', reject);
      res.on('end', () => resolve({status: res.statusCode, body}));
    });
    req.on('timeout', () => req.destroy(new Error('probe timeout')));
    req.on('error', reject);
  });
}
async function checkBackend({command, args = [], resources, version, timeoutMs = 120000, env = process.env}) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'creative-backend-smoke-'));
  const token = crypto.randomBytes(32).toString('hex');
  let child, output = '', exited = false;
  try {
    const port = await new Promise((resolve, reject) => {
      const server = net.createServer(); server.on('error', reject);
      server.listen(0, '127.0.0.1', () => { const value = server.address().port; server.close(error => error ? reject(error) : resolve(value)); });
    });
    child = spawn(command, args, {cwd: workspace, env: {...env,
      K_CREATIVE_DIR: workspace, K_CREATIVE_STORE: path.join(workspace, 'projects'), K_CREATIVE_MEDIA: path.join(workspace, 'media'),
      K_CREATIVE_RESOURCES: resources, K_CREATIVE_MODELS: path.join(resources, 'models'),
      K_CREATIVE_CORE: path.join(resources, process.platform === 'win32' ? 'creative-core.exe' : 'creative-core'),
      K_CREATIVE_FFMPEG: path.join(resources, 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'),
      K_CREATIVE_PORT: String(port), K_CREATIVE_TOKEN: token,
    }, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe']});
    child.stdout.on('data', data => {output = (output + data).slice(-12000);});
    child.stderr.on('data', data => {output = (output + data).slice(-12000);});
    let spawnError;
    child.once('error', error => {spawnError = error;});
    child.once('exit', () => {exited = true;});
    const base = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (spawnError) throw spawnError;
      if (exited) throw new Error(`Packaged backend exited before readiness (${child.exitCode || child.signalCode})`);
      let result;
      try { result = await request(base + '/api/creative/health', token); } catch { await delay(100); continue; }
      if (result.status !== 200) throw new Error(`Authenticated backend health returned ${result.status}`);
      const body = JSON.parse(result.body);
      if (body.service !== 'k-creative' || body.version !== version) throw new Error(`Backend version mismatch: expected ${version}, got ${body.version}`);
      const denied = await request(base + '/api/creative/health');
      if (![401, 403].includes(denied.status)) throw new Error('Packaged backend accepted unauthenticated health request');
      const workspace = await request(base + '/workspace', token);
      if (workspace.status !== 200 || !/<html[\s>]/i.test(workspace.body)) throw new Error('Packaged workbench page did not load');
      const page = await request(base + '/creative', token);
      if (page.status !== 200 || !/<html[\s>]/i.test(page.body)) throw new Error('Packaged creative page did not load');
      return {ok: true, version: body.version, authenticated_health: true, unauthenticated_rejected: true, creative_page: true, workbench_page: true};
    }
    throw new Error('Packaged backend readiness timeout');
  } catch (error) {
    // Keep credential values out of build logs, even if a dependency echoes env.
    const tail = output.split(token).join('[redacted]');
    throw new Error(`${error.message}\n${tail}`);
  } finally {
    if (child && child.pid && !exited) {
      const exit = new Promise(resolve => child.once('exit', resolve));
      const signal = name => {try {if (process.platform === 'win32') child.kill(name); else process.kill(-child.pid, name);} catch (error) {if (error.code !== 'ESRCH') throw error;}};
      signal('SIGTERM');
      await Promise.race([exit, delay(2000)]);
      if (!exited) {signal('SIGKILL'); await exit;}
    }
    fs.rmSync(workspace, {recursive: true, force: true});
  }
}
module.exports = {checkBackend};
