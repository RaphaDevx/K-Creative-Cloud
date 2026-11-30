/**
 * K-Creative Studio — Electron Main Process
 *
 * Features:
 *   - Starts FastAPI Python backend (studio/server.py)
 *   - Opens /live split-screen interface (DJ + Claude terminal)
 *   - chokidar watches live_engine/ → hot-reload IPC to renderer
 *   - electron-updater: silent background updates via GitHub Releases
 *   - Sentry crash reporting (set K_SENTRY_DSN env var to enable)
 *   - Feature flags: fetched from GitHub raw on startup, cached in-memory
 *
 * Launch flags:
 *   --kiosk   fullscreen kiosk mode (no window chrome)
 *   --dev     open DevTools on start
 */
const { app, BrowserWindow, Menu, shell, ipcMain, dialog, screen } = require('electron');
const { spawn } = require('child_process');
const { launchNativeEditor } = require('./native-editor');
const { createWorkspaceWindows } = require('./workspace-windows');
const path = require('path');
const http = require('http');
const https = require('https');
const net = require('net');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const fs   = require('fs');

let mainWindow;
let backendProcess;
let watcher;

const REPO_DIR    = path.join(__dirname, '..');
const STUDIO_DIR  = path.join(__dirname, '..', 'studio');
const ENGINE_DIR  = path.join(__dirname, '..', 'live_engine');
let BACKEND_PORT;
let BACKEND_URL;
let LIVE_URL;
let backendReady = false;
const BACKEND_TOKEN = crypto.randomBytes(32).toString('hex');
const LOADING_URL = pathToFileURL(path.join(__dirname, 'loading.html')).href;
const DASHBOARD_URL = pathToFileURL(path.join(__dirname, 'dashboard.html')).href;
const DESIGNER_URL = pathToFileURL(path.join(__dirname, 'icon-designer.html')).href;
const BRAND_DATA_FILE = path.join(app.getPath('userData'), 'k-creative-brand.json');

const IS_KIOSK = process.argv.includes('--kiosk');
const IS_DEV   = process.argv.includes('--dev');

// ── Logging ───────────────────────────────────────────────────────────────────
const log = require('electron-log');
log.transports.file.level  = 'info';
log.transports.console.level = IS_DEV ? 'debug' : 'warn';
log.info('[K-Creative] Starting…');

// ── Sentry (optional — set K_SENTRY_DSN in environment) ──────────────────────
try {
  const Sentry = require('@sentry/electron/main');
  const dsn = process.env.K_SENTRY_DSN;
  if (dsn) {
    Sentry.init({
      dsn,
      release: `k-creative-studio@${app.getVersion()}`,
      environment: app.isPackaged ? 'production' : 'development',
    });
    log.info('[Sentry] Crash reporting enabled');
  }
} catch (e) {
  log.warn('[Sentry] Not available:', e.message);
}

// ── Feature flags ─────────────────────────────────────────────────────────────
const FLAGS_URL =
  'https://raw.githubusercontent.com/RaphaDevx/K-Creative-Cloud/main/feature_flags.json';
const FLAGS_LOCAL = app.isPackaged
  ? path.join(process.resourcesPath, 'feature_flags.json')
  : path.join(REPO_DIR, 'feature_flags.json');

let _featureFlags = {};

function loadLocalFlags() {
  try {
    _featureFlags = JSON.parse(fs.readFileSync(FLAGS_LOCAL, 'utf8'));
    log.info('[flags] Loaded local feature_flags.json');
  } catch (e) {
    log.warn('[flags] Could not read local flags:', e.message);
  }
}

async function fetchRemoteFlags() {
  return new Promise((resolve) => {
    const url = new URL(FLAGS_URL);
    https.get({ hostname: url.hostname, path: url.pathname, timeout: 5000, headers: { 'User-Agent': 'K-Creative' } },
      (res) => {
        let data = '';
        res.on('data', d => data += d);
        res.on('end', () => {
          try {
            const remote = JSON.parse(data);
            _featureFlags = { ..._featureFlags, ...remote };
            log.info('[flags] Remote flags merged — rollout:', remote._rollout_pct ?? '?', '%');
          } catch (_) {}
          resolve();
        });
      }
    ).on('error', (e) => {
      log.warn('[flags] Remote fetch failed (offline?):', e.message);
      resolve();
    });
  });
}

ipcMain.handle('get-feature-flags', () => _featureFlags);
ipcMain.handle('get-version',       () => app.getVersion());
ipcMain.handle('open-native-editor', async (event, assetId = null) => {
  const scenePath = assetId ? (await resolveLibraryAsset(event, assetId)).path : null;
  const result=launchNativeEditor({ app, dialog, repoDir: REPO_DIR, scenePath, aiBroker:{url:BACKEND_URL,token:BACKEND_TOKEN}, onExit:()=>{if(assetId)setLibraryLease(assetId,result.pid,true).catch(error=>log.warn('[library]',error.message));} });
  if(assetId && result.pid)await setLibraryLease(assetId,result.pid);
  return result;
});

// ── Dashboard IPC ─────────────────────────────────────────────────────────────
ipcMain.on('navigate-to-live', () => { if (backendReady) mainWindow?.loadURL(LIVE_URL); });
ipcMain.on('navigate-to-dashboard', () => mainWindow?.loadURL(DASHBOARD_URL));

ipcMain.handle('load-brand', () => {
  try { return JSON.parse(fs.readFileSync(BRAND_DATA_FILE, 'utf8')); }
  catch { return null; }
});

ipcMain.handle('save-brand', (_e, data) => {
  try { fs.writeFileSync(BRAND_DATA_FILE, JSON.stringify(data, null, 2), 'utf8'); return true; }
  catch (e) { log.warn('[brand] save error:', e.message); return false; }
});

ipcMain.handle('export-icons', async (_e, files, platform) => {
  if (!['ios', 'android', 'macos', 'windows', 'web', 'all', 'icon-designer'].includes(platform)) throw new Error('Invalid platform');
  if (!Array.isArray(files) || files.length > 100) throw new Error('Invalid icon files');
  const dest = path.join(app.getPath('downloads'), `k-creative-icons-${platform}`);
  fs.mkdirSync(dest, { recursive: true });
  for (const { name, dataUrl } of files) {
    if (typeof name !== 'string' || path.basename(name) !== name || !name.endsWith('.png') || !/^data:image\/png;base64,/.test(dataUrl)) throw new Error('Invalid icon');
    const buf = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
    fs.writeFileSync(path.join(dest, name), buf);
  }
  shell.openPath(dest);
  return dest;
});

ipcMain.handle('save-file', async (_e, dataUrl, filename) => {
  const { filePath } = await dialog.showSaveDialog(mainWindow, {
    defaultPath: path.join(app.getPath('downloads'), path.basename(String(filename))),
    filters: [{ name: 'PNG Image', extensions: ['png'] }],
  });
  if (filePath) {
    const buf = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
    fs.writeFileSync(filePath, buf);
    return filePath;
  }
  return null;
});

ipcMain.handle('open-in-inkscape', async (_e, dataUrl) => {
  const tmp = path.join(app.getPath('temp'), `k-creative-icon-${Date.now()}.png`);
  const buf = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
  fs.writeFileSync(tmp, buf);
  const inkscape = process.platform === 'darwin' ? '/Applications/Inkscape.app/Contents/MacOS/inkscape'
    : process.platform === 'win32' ? 'C:\\Program Files\\Inkscape\\bin\\inkscape.exe'
    : 'inkscape';
  spawn(inkscape, [tmp], { detached: true, stdio: 'ignore' }).unref();
  return tmp;
});

ipcMain.handle('check-for-update', () => {
  if (!app.isPackaged) return 'dev';
  const { autoUpdater } = require('electron-updater');
  return autoUpdater.checkForUpdates().catch(() => null);
});

// ── Canvas AI Bridge (targets designer iframe inside mainWindow) ──────────────
// The icon-designer.html runs as an iframe in dashboard.html within mainWindow.
// We reach canvasAPI by crossing the frame boundary via executeJavaScript.

ipcMain.handle('canvas-exec', async (_e, cmd) => {
  return mainWindow?.webContents
    .executeJavaScript(`document.getElementById('designer-frame')?.contentWindow?.canvasAPI?.exec(${JSON.stringify(cmd)})`)
    .catch(() => null);
});

ipcMain.handle('canvas-get-state', async () => {
  return mainWindow?.webContents
    .executeJavaScript(`document.getElementById('designer-frame')?.contentWindow?.canvasAPI?.getState()`)
    .catch(() => null);
});

ipcMain.handle('canvas-load-state', async (_e, state) => {
  return mainWindow?.webContents
    .executeJavaScript(`document.getElementById('designer-frame')?.contentWindow?.canvasAPI?.loadState(${JSON.stringify(state)})`)
    .catch(() => null);
});

function sendLoadingStatus(type, msg, detail) {
  mainWindow?.webContents.send('loading-status', { type, msg, detail });
}

ipcMain.on('retry-backend', async () => {
  sendLoadingStatus('status', 'Starte Backend neu…');
  if (await startBackend()) mainWindow?.loadURL(LIVE_URL);
});
ipcMain.on('open-logs', () => shell.openPath(log.transports.file.getFile().path));
ipcMain.on('quit-app',  () => app.quit());

// ── Auto-updater ──────────────────────────────────────────────────────────────
ipcMain.handle('download-update', () => {
  const { autoUpdater } = require('electron-updater');
  return autoUpdater.downloadUpdate().catch(e => log.warn('[updater] download error:', e.message));
});
ipcMain.handle('install-update',  () => {
  const { autoUpdater } = require('electron-updater');
  autoUpdater.quitAndInstall(false, true);
});

function injectUpdatePanel(js) {
  if (!mainWindow) return;
  mainWindow.webContents.executeJavaScript(js).catch(() => {});
}

function showUpdateAvailable(version) {
  const cur = app.getVersion();
  injectUpdatePanel(`(() => {
    document.getElementById('__ku')?.remove();
    const el = document.createElement('div');
    el.id = '__ku';
    el.style.cssText = [
      'position:fixed','bottom:20px','right:20px','z-index:99999',
      'width:300px','background:rgba(7,6,13,0.96)',
      'border:1px solid rgba(108,71,255,0.35)','border-radius:14px',
      'padding:16px 18px','box-shadow:0 8px 40px rgba(0,0,0,0.6),0 0 0 1px rgba(108,71,255,0.08)',
      'backdrop-filter:blur(20px)',
      'font-family:-apple-system,SF Pro Display,system-ui,sans-serif',
      'color:#e8e0ff','font-size:13px','line-height:1.5',
      'animation:__ku-in .25s cubic-bezier(.34,1.56,.64,1) both',
    ].join(';');
    el.innerHTML = \`
      <style>
        @keyframes __ku-in{from{opacity:0;transform:translateY(12px) scale(.97)}to{opacity:1;transform:none}}
        #__ku .ku-logo{font-size:11px;font-weight:900;letter-spacing:.12em;text-transform:uppercase;background:linear-gradient(135deg,#6C47FF,#a855f7,#60A5FA);-webkit-background-clip:text;-webkit-text-fill-color:transparent;margin-bottom:8px}
        #__ku .ku-title{font-size:14px;font-weight:700;color:#e8e0ff;margin-bottom:3px}
        #__ku .ku-sub{font-size:11.5px;color:rgba(232,224,255,.5);margin-bottom:14px}
        #__ku .ku-row{display:flex;gap:8px;align-items:center}
        #__ku .ku-btn{flex:1;padding:8px 0;border-radius:8px;border:none;cursor:pointer;font-size:12.5px;font-weight:700;letter-spacing:.01em;transition:opacity .15s}
        #__ku .ku-btn:hover{opacity:.8}
        #__ku .ku-primary{background:linear-gradient(135deg,#6C47FF,#a855f7);color:#fff}
        #__ku .ku-close{position:absolute;top:12px;right:14px;background:none;border:none;color:rgba(232,224,255,.35);cursor:pointer;font-size:16px;line-height:1;padding:2px 4px}
        #__ku .ku-close:hover{color:rgba(232,224,255,.7)}
      </style>
      <button class="ku-close" onclick="document.getElementById('__ku')?.remove()">×</button>
      <div class="ku-logo">K-Creative Studio</div>
      <div class="ku-title">Version ${version} verfügbar</div>
      <div class="ku-sub">Du verwendest v${cur}</div>
      <div class="ku-row">
        <button class="ku-btn ku-primary" onclick="window.electronBridge?.downloadUpdate?.();document.querySelector('#__ku .ku-primary').textContent='Wird geladen…';document.querySelector('#__ku .ku-primary').disabled=true">Update laden</button>
      </div>
    \`;
    document.body.appendChild(el);
  })()`);
}

function showUpdateProgress(pct, mbps) {
  injectUpdatePanel(`(() => {
    const el = document.getElementById('__ku');
    if (!el) return;
    const bar = el.querySelector('#__ku-bar');
    const lbl = el.querySelector('#__ku-lbl');
    if (bar) { bar.style.width = '${pct}%'; }
    if (lbl) { lbl.textContent = '${pct}% · ${mbps} MB/s'; }
    if (!bar) {
      el.innerHTML = \`
        <style>
          #__ku .ku-logo{font-size:11px;font-weight:900;letter-spacing:.12em;text-transform:uppercase;background:linear-gradient(135deg,#6C47FF,#a855f7,#60A5FA);-webkit-background-clip:text;-webkit-text-fill-color:transparent;margin-bottom:10px}
          #__ku .ku-title{font-size:13px;font-weight:600;color:rgba(232,224,255,.7);margin-bottom:12px}
          #__ku .ku-track{width:100%;height:4px;background:rgba(108,71,255,.18);border-radius:99px;overflow:hidden;margin-bottom:8px}
          #__ku .ku-fill{height:100%;background:linear-gradient(90deg,#6C47FF,#a855f7);border-radius:99px;transition:width .3s}
          #__ku .ku-pct{font-size:11px;color:rgba(232,224,255,.45);text-align:right}
        </style>
        <div class="ku-logo">K-Creative Studio</div>
        <div class="ku-title">Update wird geladen…</div>
        <div class="ku-track"><div class="ku-fill" id="__ku-bar" style="width:${pct}%"></div></div>
        <div class="ku-pct" id="__ku-lbl">${pct}% · ${mbps} MB/s</div>
      \`;
    }
  })()`);
}

function showUpdateReady(version) {
  injectUpdatePanel(`(() => {
    const el = document.getElementById('__ku') || (() => {
      const d = document.createElement('div');
      d.id = '__ku';
      d.style.cssText = [
        'position:fixed','bottom:20px','right:20px','z-index:99999',
        'width:300px','background:rgba(7,6,13,0.96)',
        'border:1px solid rgba(0,255,136,0.3)','border-radius:14px',
        'padding:16px 18px','box-shadow:0 8px 40px rgba(0,0,0,0.6)',
        'backdrop-filter:blur(20px)',
        'font-family:-apple-system,SF Pro Display,system-ui,sans-serif',
        'color:#e8e0ff','font-size:13px',
        'animation:__ku-in .25s cubic-bezier(.34,1.56,.64,1) both',
      ].join(';');
      document.body.appendChild(d);
      return d;
    })();
    el.style.borderColor = 'rgba(0,255,136,0.3)';
    el.innerHTML = \`
      <style>
        @keyframes __ku-in{from{opacity:0;transform:translateY(12px) scale(.97)}to{opacity:1;transform:none}}
        #__ku .ku-logo{font-size:11px;font-weight:900;letter-spacing:.12em;text-transform:uppercase;background:linear-gradient(135deg,#6C47FF,#a855f7,#60A5FA);-webkit-background-clip:text;-webkit-text-fill-color:transparent;margin-bottom:8px}
        #__ku .ku-check{font-size:22px;margin-bottom:6px}
        #__ku .ku-title{font-size:14px;font-weight:700;color:#00ff88;margin-bottom:3px}
        #__ku .ku-sub{font-size:11.5px;color:rgba(232,224,255,.5);margin-bottom:14px}
        #__ku .ku-row{display:flex;gap:8px}
        #__ku .ku-btn{flex:1;padding:8px 0;border-radius:8px;border:none;cursor:pointer;font-size:12px;font-weight:700;transition:opacity .15s}
        #__ku .ku-btn:hover{opacity:.8}
        #__ku .ku-primary{background:linear-gradient(135deg,#00c872,#00ff88);color:#07060d}
        #__ku .ku-ghost{background:transparent;color:rgba(232,224,255,.5);border:1px solid rgba(108,71,255,.3)!important}
      </style>
      <div class="ku-logo">K-Creative Studio</div>
      <div class="ku-check">✓</div>
      <div class="ku-title">Update bereit</div>
      <div class="ku-sub">Version ${version} heruntergeladen</div>
      <div class="ku-row">
        <button class="ku-btn ku-primary" onclick="window.electronBridge?.installUpdate?.()">Jetzt neu starten</button>
        <button class="ku-btn ku-ghost" onclick="document.getElementById('__ku')?.remove()">Beim nächsten Start</button>
      </div>
    \`;
  })()`);
}

function initAutoUpdater() {
  if (!app.isPackaged) {
    log.info('[updater] Skipped — not packaged');
    return;
  }

  const { autoUpdater } = require('electron-updater');
  autoUpdater.logger = log;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;

  if (_featureFlags?.update_channel === 'beta') {
    autoUpdater.allowPrerelease = true;
  }

  autoUpdater.on('update-available', (info) => {
    log.info('[updater] Update available:', info.version);
    showUpdateAvailable(info.version);
  });

  autoUpdater.on('download-progress', (progress) => {
    const pct  = Math.round(progress.percent);
    const mbps = (progress.bytesPerSecond / 1024 / 1024).toFixed(1);
    log.info(`[updater] ${pct}% @ ${mbps} MB/s`);
    showUpdateProgress(pct, mbps);
  });

  autoUpdater.on('update-downloaded', (info) => {
    log.info('[updater] Downloaded:', info.version);
    showUpdateReady(info.version);
  });

  autoUpdater.on('update-not-available', () => {
    log.info('[updater] Up to date');
  });

  autoUpdater.on('error', (err) => {
    log.error('[updater]', err.message);
  });

  // Check 30s after startup, then every 30 minutes
  setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 30_000);
  setInterval(() => {
    log.info('[updater] Periodic check (30min interval)');
    autoUpdater.checkForUpdates().catch(() => {});
  }, 30 * 60 * 1000);
}

// ── Backend lifecycle ─────────────────────────────────────────────────────────
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(err => err ? reject(err) : resolve(port));
    });
  });
}

function probeBackend() {
  return new Promise(resolve => {
    const req = http.get(`${BACKEND_URL}/api/creative/health`, {
      headers: { 'X-K-Creative-Token': BACKEND_TOKEN }, timeout: 1500,
    }, res => {
      let data = '';
      res.on('data', chunk => { if (data.length < 65536) data += chunk; });
      res.on('end', () => {
        try { const body = JSON.parse(data); resolve(res.statusCode === 200 && body.service === 'k-creative' && body.version === app.getVersion()); }
        catch { resolve(false); }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
  });
}

let startInFlight;
function startBackend() {
  if (!startInFlight) startInFlight = launchBackend().finally(() => { startInFlight = null; });
  return startInFlight;
}

async function launchBackend() {
  stopBackend();
  backendReady = false;
  try {
    BACKEND_PORT = await freePort();
    BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
    LIVE_URL = `${BACKEND_URL}/workspace`;
    const webSession = mainWindow.webContents.session;
    webSession.webRequest.onBeforeSendHeaders((details, callback) => {
      const headers = { ...details.requestHeaders };
      for (const key of Object.keys(headers)) { if (key.toLowerCase() === 'x-k-creative-token') delete headers[key]; }
      if (new URL(details.url).origin === BACKEND_URL) headers['X-K-Creative-Token'] = BACKEND_TOKEN;
      callback({ requestHeaders: headers });
    });
    await webSession.cookies.set({ url: BACKEND_URL, name: 'k_creative_session', value: BACKEND_TOKEN, httpOnly: true, sameSite: 'strict' });
    const suffix = process.platform === 'win32' ? '.exe' : '';
    const bundled = path.join(process.resourcesPath, `k-creative-server${suffix}`);
    const python = path.join(REPO_DIR, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
    if (app.isPackaged && !fs.existsSync(bundled)) throw new Error('Bundled backend is missing. Reinstall K-Creative.');
    if (!app.isPackaged && !fs.existsSync(python)) throw new Error('Development .venv missing; run desktop/scripts/build-backend.sh.');
    const resources = app.isPackaged ? process.resourcesPath : path.join(STUDIO_DIR, 'dist', 'resources');
    const workspace = process.env.K_CREATIVE_DIR || path.join(app.getPath('documents'), 'K-Creative');
    fs.mkdirSync(workspace, { recursive: true });
    const core = app.isPackaged ? path.join(resources, `creative-core${suffix}`) : path.join(REPO_DIR, 'creative-core', 'target', 'release', `creative-core${suffix}`);
    const env = { ...process.env, K_CREATIVE_DIR: workspace,
      K_CREATIVE_STORE: path.join(workspace, 'native-projects'), K_CREATIVE_MEDIA: path.join(workspace, 'native-media'),
      K_CREATIVE_CORE: core, K_CREATIVE_MODELS: path.join(resources, 'models'),
      K_CREATIVE_PORT: String(BACKEND_PORT), K_CREATIVE_TOKEN: BACKEND_TOKEN,
      K_MUSIC_DIR: app.getPath('music') };
    const ffmpeg = path.join(resources, 'bin', `ffmpeg${suffix}`);
    if (fs.existsSync(ffmpeg)) { env.K_CREATIVE_FFMPEG = ffmpeg; env.PATH = `${path.dirname(ffmpeg)}${path.delimiter}${env.PATH || ''}`; }
    backendProcess = spawn(app.isPackaged ? bundled : python, app.isPackaged ? [] : [path.join(STUDIO_DIR, 'server.py')], {
      cwd: workspace, env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32',
    });
    let spawnError;
    backendProcess.once('error', err => { spawnError = err; });
    backendProcess.stdout.on('data', d => log.info('[backend]', d.toString().trim()));
    backendProcess.stderr.on('data', d => log.warn('[backend]', d.toString().trim()));
    const child = backendProcess;
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Backend exited (${child.exitCode || child.signalCode})`);
      if (await probeBackend()) { backendReady = true; return true; }
      sendLoadingStatus('status', 'Starte K-Creative…');
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error('Backend did not become ready within 120 seconds.');
  } catch (err) {
    log.error('[backend]', err.message);
    sendLoadingStatus('error', 'K-Creative konnte nicht starten.', err.message);
    stopBackend();
    return false;
  }
}

function stopBackend() {
  if (backendProcess) {
    try {
      if (process.platform !== 'win32') process.kill(-backendProcess.pid, 'SIGTERM');
      else backendProcess.kill('SIGTERM');
    } catch (err) { if (err.code !== 'ESRCH') log.warn('[backend] shutdown:', err.message); }
    backendProcess = null;
  }
}

// ── Chokidar hot-reload watcher ───────────────────────────────────────────────
async function startWatcher() {
  let chokidar;
  try { chokidar = await import('chokidar'); }
  catch (e) { log.warn('[watcher] chokidar not available — hot-reload disabled'); return; }

  const WATCH = [
    path.join(ENGINE_DIR, 'plugins'),
    path.join(ENGINE_DIR, 'shaders'),
    path.join(STUDIO_DIR, 'live.html'),
  ];

  watcher = chokidar.watch(WATCH, {
    ignoreInitial: true,
    ignored: /(^|[/\\])\../,
    awaitWriteFinish: { stabilityThreshold: 100, pollInterval: 50 },
  });

  const notify = (event, filePath) => {
    const ext  = path.extname(filePath).slice(1);
    const name = path.basename(filePath);
    log.debug(`[hot-reload] ${event}: ${name}`);
    mainWindow?.webContents.send('hot-reload', { event, file: name, ext });
  };

  watcher.on('change', fp => notify('change', fp));
  watcher.on('add',    fp => notify('add',    fp));
  log.info('[watcher] Watching live_engine/ for hot-reload');
}

function stopWatcher() {
  if (watcher) { watcher.close(); watcher = null; }
}

// ── Window ────────────────────────────────────────────────────────────────────
function createWindow() {
  mainWindow = new BrowserWindow({
    width:  1920,
    height: 1080,
    minWidth:  760,
    minHeight: 560,
    title: 'K-Creative Studio',
    backgroundColor: '#07060d',
    kiosk:      IS_KIOSK,
    fullscreen: IS_KIOSK,
    frame:     !IS_KIOSK,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    icon: path.join(__dirname, 'src-tauri', 'icons', '128x128.png'),
  });

  mainWindow.loadURL(LOADING_URL);

  const allowedLocal = new Set([LOADING_URL, DASHBOARD_URL, DESIGNER_URL]);
  mainWindow.webContents.on('will-navigate', (event, url) => {
    let allowed = allowedLocal.has(url);
    try { allowed ||= backendReady && new URL(url).origin === BACKEND_URL; } catch {}
    if (!allowed) event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try { if (new URL(url).protocol === 'https:') shell.openExternal(url).catch(err => log.warn(err.message)); } catch {}
    return { action: 'deny' };
  });

  if (IS_DEV) mainWindow.webContents.openDevTools({ mode: 'detach' });

  mainWindow.on('closed', () => { mainWindow = null; });
}

// ── App menu ──────────────────────────────────────────────────────────────────
function buildMenu() {
  const template = [
    {
      label: 'K-Creative',
      submenu: [
        { label: 'Über K-Creative', role: 'about' },
        { type: 'separator' },
        { label: 'Beenden', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
      ],
    },
    {
      label: 'Ansicht',
      submenu: [
        { label: 'Neu laden',  accelerator: 'CmdOrCtrl+R', click: () => mainWindow?.webContents.reload() },
        { label: 'Vollbild',   accelerator: 'F11',          role: 'togglefullscreen' },
        { type: 'separator' },
        { label: 'DevTools',   accelerator: 'CmdOrCtrl+Alt+I', click: () => mainWindow?.webContents.toggleDevTools() },
      ],
    },
    {
      label: 'Studio',
      submenu: [
        { label: '3D-Editor · Live-KI', accelerator: 'CmdOrCtrl+Shift+3', click: () => launchNativeEditor({ app, dialog, repoDir: REPO_DIR, aiBroker:{url:BACKEND_URL,token:BACKEND_TOKEN} }) },
        { label: 'Dashboard',        click: () => mainWindow?.loadURL(DASHBOARD_URL) },
        { label: 'Icon Designer',    click: () => mainWindow?.webContents.executeJavaScript("nav('designer')") },
        { label: 'Creative Workspace', click: () => { if (backendReady) mainWindow?.loadURL(LIVE_URL); } },
        { label: 'Studio (Classic)', click: () => { if (backendReady) mainWindow?.loadURL(BACKEND_URL); } },
        { type: 'separator' },
        { label: 'Log öffnen',        click: () => shell.openPath(log.transports.file.getFile().path) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const workspaceWindows = createWorkspaceWindows({BrowserWindow, screen, preload:path.join(__dirname,'preload.js'), getContext:()=>({ready:backendReady,origin:BACKEND_URL})});
function trustedWorkspace(event) {
  if (!backendReady || event.senderFrame !== event.sender.mainFrame || new URL(event.senderFrame.url).origin !== BACKEND_URL) throw new Error('Unbekannter Workspace-Absender.');
}
function setLibraryLease(id,pid,release=false) {
  return new Promise((resolve,reject)=>{const text=JSON.stringify({id,pid,release});const req=http.request(`${BACKEND_URL}/api/creative/library/lease`,{method:'POST',headers:{'X-K-Creative-Token':BACKEND_TOKEN,'Content-Type':'application/json','Content-Length':Buffer.byteLength(text)},timeout:5000},res=>{res.resume();res.on('end',()=>res.statusCode===200?resolve():reject(new Error('Editor-Dateisperre konnte nicht aktualisiert werden.')));});req.on('timeout',()=>req.destroy());req.on('error',reject);req.end(text);});
}
async function resolveLibraryAsset(event, id) {
  trustedWorkspace(event);
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Ungültige Datei.');
  return new Promise((resolve,reject)=>{
    const req=http.get(`${BACKEND_URL}/api/creative/library/location/${id}`,{headers:{'X-K-Creative-Token':BACKEND_TOKEN},timeout:5000},res=>{
      let text='';res.on('data',data=>{if(text.length<16384)text+=data;});res.on('end',()=>{try{if(res.statusCode!==200)throw new Error('Datei nicht verfügbar.');resolve(JSON.parse(text));}catch(error){reject(error);}});
    });req.on('timeout',()=>req.destroy(new Error('Dateianfrage abgelaufen.')));req.on('error',reject);
  });
}
ipcMain.handle('install-audio-plugin',async event=>{trustedWorkspace(event);return require('./audio-plugin-install').installPlugin({dialog,owner:BrowserWindow.fromWebContents(event.sender),home:app.getPath('home')});});
ipcMain.handle('workspace-displays',event=>workspaceWindows.displays(event));
ipcMain.handle('workspace-fullscreen',event=>workspaceWindows.toggle(event));
ipcMain.handle('open-workspace-window',(event,options)=>workspaceWindows.open(event,options));
ipcMain.handle('choose-library-folder',async event=>{trustedWorkspace(event);const result=await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender),{title:'Projektordner verbinden',properties:['openDirectory']});return result.canceled?null:result.filePaths[0];});
ipcMain.handle('reveal-library-asset',async(event,id)=>{const result=await resolveLibraryAsset(event,id);shell.showItemInFolder(result.path);return {ok:true};});

// ── Lifecycle ─────────────────────────────────────────────────────────────────
const ownsWorkspace = app.requestSingleInstanceLock();
if (!ownsWorkspace) app.quit();
app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
app.whenReady().then(async () => {
  if (!ownsWorkspace) return;
  loadLocalFlags();
  buildMenu();
  createWindow();
  await mainWindow.loadURL(LOADING_URL);
  if (await startBackend()) await mainWindow.loadURL(LIVE_URL);
  if (!app.isPackaged) startWatcher();
  initAutoUpdater();
  fetchRemoteFlags().then(() => mainWindow?.webContents.send('hot-reload', { event: 'flags-updated' }));
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
      if (backendReady) mainWindow.loadURL(LIVE_URL);
    }
  });
}).catch(err => { log.error('[startup]', err.message); app.quit(); });

app.on('window-all-closed', () => {
  stopWatcher();
  if (process.platform !== 'darwin') {
    stopBackend();
    app.quit();
  }
});

app.on('before-quit', () => {
  stopWatcher();
  stopBackend();
});
