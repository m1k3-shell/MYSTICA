'use strict';
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, shell, dialog, globalShortcut, nativeImage, systemPreferences } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const engine = require('./engine');
const selection = require('./selection');
const { dict, fmt } = require('./i18n');

const WIN_W = 900; const WIN_H = 700;
const HOLD_MS = 500;          // quanto tenere premuto ALT + tasto destro
const MOVE_TOLERANCE = 14;    // px: oltre, è un trascinamento e non si apre il menù
const SHORTCUT = 'Alt+Shift+M';
const KOFI_URL = 'https://ko-fi.com/P4P02BM5IS';
const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';

let win = null; let tray = null; let T = {};
let state = 'hidden';         // hidden | menu | busy | done
let session = null;           // { files:[...] }
let abort = null;
let settings = { muted: [], firstRun: true };
let hookOk = false;
let anchor = null;             // punto in cui è stato aperto il menù
const RADIAL = 470;

if (!app.requestSingleInstanceLock()) { app.quit(); }

// ---------- impostazioni ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() { try { settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { /* predefinite */ } }
function saveSettings() { try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch { /* */ } }

// ---------- finestra del menù ----------
function createWindow() {
  win = new BrowserWindow({
    width: WIN_W, height: WIN_H, show: false, frame: false, transparent: true, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  if (isMac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.on('blur', () => { debug('blur', state); if (state === 'menu') hide(); });
  win.on('closed', () => { win = null; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// Centra la finestra sul cursore tenendo sullo schermo almeno l'area `visible` (lato in px) attorno al centro.
function place(visible) {
  const cursor = anchor || screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(cursor).workArea;
  const mx = (WIN_W - Math.min(visible, WIN_W)) / 2; const my = (WIN_H - Math.min(visible, WIN_H)) / 2;
  const x = Math.round(Math.min(Math.max(cursor.x - WIN_W / 2, area.x - mx), area.x + area.width - WIN_W + mx));
  const y = Math.round(Math.min(Math.max(cursor.y - WIN_H / 2, area.y - my), area.y + area.height - WIN_H + my));
  win.setBounds({ x, y, width: WIN_W, height: WIN_H });
}

function hide() {
  if (state === 'busy') return;
  state = 'hidden'; session = null; anchor = null;
  if (win && !win.isDestroyed()) { win.setIgnoreMouseEvents(false); win.webContents.send('mystica:reset'); win.hide(); }
}

async function openMenu(files) {
  if (!win || state !== 'hidden') return;
  const data = await engine.inspect(files);
  if (!data) return;
  session = { files: data.items.map((i) => i.path) };
  anchor = screen.getCursorScreenPoint();
  place(RADIAL);
  state = 'menu';
  win.webContents.send('mystica:open', {
    items: data.items.map((i) => ({ name: i.name, ext: i.ext, category: i.category, size: i.size, info: i.info })),
    targets: data.targets, social: data.social, libreOffice: data.libreOffice, t: T, platform: process.platform,
  });
  win.show(); win.focus();
  win.setAlwaysOnTop(true, 'screen-saver');
}

const debug = (...a) => { if (process.env.MYSTICA_DEBUG) console.log('[mystica]', ...a); };

async function trigger(physPoint, { useForeground = false, pickIfEmpty = false } = {}) {
  if (state !== 'hidden') return;
  let files = await selection.getSelection(physPoint || { x: 0, y: 0 }, useForeground);
  debug('trigger', physPoint, files);
  if (!files.length && pickIfEmpty) files = await pickFiles();
  if (files.length) await openMenu(files);
}

async function pickFiles() {
  const r = await dialog.showOpenDialog({ title: T.pickTitle, properties: ['openFile', 'multiSelections'] });
  return r.canceled ? [] : r.filePaths;
}

// ---------- ALT + tasto destro tenuto premuto ----------
function startHook(nativeGesture) {
  let uIOhook; let UiohookKey;
  try { ({ uIOhook, UiohookKey } = require('uiohook-napi')); } catch (e) { console.error('hook non disponibile:', e.message); return; }
  let timer = null; let origin = null; let altDown = false;
  const isAlt = (e) => e.keycode === UiohookKey.Alt || e.keycode === UiohookKey.AltRight;
  const disarm = () => { if (timer) { clearTimeout(timer); timer = null; } origin = null; };
  const toDip = (p) => (isWin ? screen.screenToDipPoint(p) : p);

  uIOhook.on('mousedown', (e) => {
    debug('mousedown', e.button, e.altKey, e.x, e.y, state);
    if (!nativeGesture && e.button === 2 && (e.altKey || altDown) && state === 'hidden') {
      disarm();
      origin = { x: e.x, y: e.y };
      timer = setTimeout(() => { const p = origin; disarm(); if (p) trigger(p).catch(() => {}); }, HOLD_MS);
      return;
    }
    // clic in un punto qualsiasi dello schermo → il menù scompare
    if ((state === 'menu' || state === 'done') && win) {
      const p = toDip({ x: e.x, y: e.y }); const b = win.getBounds();
      const inside = p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
      if (!inside) hide();
    }
  });
  uIOhook.on('mouseup', (e) => { debug('mouseup', e.button, state); if (e.button === 2) disarm(); });
  uIOhook.on('mousemove', (e) => { if (origin && Math.hypot(e.x - origin.x, e.y - origin.y) > MOVE_TOLERANCE) disarm(); });
  uIOhook.on('keydown', (e) => { if (isAlt(e)) altDown = true; });
  uIOhook.on('keyup', (e) => { if (isAlt(e)) { altDown = false; disarm(); } });
  try { uIOhook.start(); hookOk = true; } catch (e) { console.error('hook non avviato:', e.message); }
  app.on('will-quit', () => { try { uIOhook.stop(); } catch { /* */ } });
}

// ---------- HTML → PDF (Chromium) ----------
async function htmlToPdf(htmlFile, outFile) {
  const w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true } });
  try {
    await w.loadFile(htmlFile);
    const buf = await w.webContents.printToPDF({ printBackground: true, pageSize: 'A4', preferCSSPageSize: true });
    await fsp.writeFile(outFile, buf);
  } finally { w.destroy(); }
}

// ---------- barra di sistema ----------
function buildTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'tray.png'));
  tray = new Tray(img);
  tray.setToolTip(T.trayTip);
  const refresh = () => tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'MYSTICA ' + app.getVersion(), enabled: false },
    { type: 'separator' },
    { label: T.trayConvert, click: () => trigger(null, { useForeground: true, pickIfEmpty: true }).catch(() => {}) },
    { label: T.trayHelp, click: showHelp },
    { label: '♥ ' + T.supportTip, click: () => shell.openExternal(KOFI_URL) },
    { type: 'separator' },
    { label: T.trayAutostart, type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: (item) => { app.setLoginItemSettings({ openAtLogin: item.checked }); } },
    { label: T.trayResetWarnings, enabled: settings.muted.length > 0, click: () => { settings.muted = []; saveSettings(); refresh(); } },
    { type: 'separator' },
    { label: T.trayQuit, click: () => app.quit() },
  ]));
  refresh();
  tray.on('click', () => tray.popUpContextMenu());
  return refresh;
}

async function showHelp() {
  const shortcut = isMac ? '⌥⇧M' : 'Alt + Shift + M';
  const hold = fmt(T.helpBody, { shortcut });
  const detail = isMac && !hookOk ? `${hold}\n\n${T.macPerm}` : hold;
  await dialog.showMessageBox({ type: 'info', title: 'MYSTICA', message: T.helpTitle, detail, buttons: ['OK'], icon: nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon-256.png')) });
}

// ---------- IPC ----------
function validJob(job) {
  if (!session || !job || typeof job !== 'object') return null;
  const files = Array.isArray(job.files) && job.files.length ? job.files.filter((f) => session.files.includes(f)) : session.files;
  if (!files.length) return null;
  const action = ['convert', 'compress', 'social', 'zip'].includes(job.action) ? job.action : null;
  if (!action) return null;
  return { action, files, target: String(job.target || '').toLowerCase().replace(/[^a-z0-9]/g, ''), quality: String(job.quality || 'original'), level: String(job.level || 'balanced'), preset: String(job.preset || '') };
}

function registerIpc(refreshTray) {
  ipcMain.handle('mystica:plan', async (_e, raw) => {
    const job = validJob(raw); if (!job) return { warnings: [] };
    try {
      const all = await engine.plan(job);
      return { warnings: all.filter((w) => w.fatal || !settings.muted.includes(w.id)) };
    } catch (err) { return { error: describe(err) }; }
  });

  ipcMain.handle('mystica:run', async (_e, raw) => {
    const job = validJob(raw); if (!job || state === 'busy') return { ok: false, message: T.error };
    state = 'busy'; abort = new AbortController();
    win.setIgnoreMouseEvents(true, { forward: true });
    try {
      const res = await engine.run(job, { signal: abort.signal, onProgress: (p) => { if (win && !win.isDestroyed()) win.webContents.send('mystica:progress', p); } });
      return { ok: true, outputs: res.outputs, skipped: res.skipped };
    } catch (err) {
      return { ok: false, ...describe(err) };
    } finally {
      abort = null; state = 'done';
      if (win && !win.isDestroyed()) { win.setIgnoreMouseEvents(false); win.show(); }
    }
  });

  ipcMain.on('mystica:cancel', () => { if (abort) abort.abort(); });
  ipcMain.on('mystica:hover', (_e, over) => { if (state === 'busy' && win) win.setIgnoreMouseEvents(!over, { forward: true }); });
  ipcMain.on('mystica:close', () => hide());
  ipcMain.on('mystica:fit', (_e, big) => { if (win && state !== 'hidden') place(big ? WIN_W : RADIAL); });
  ipcMain.on('mystica:mute', (_e, ids) => {
    for (const id of Array.isArray(ids) ? ids : []) if (typeof id === 'string' && !settings.muted.includes(id)) settings.muted.push(id);
    saveSettings(); refreshTray();
  });
  ipcMain.on('mystica:reveal', (_e, p) => { if (typeof p === 'string' && fs.existsSync(p)) shell.showItemInFolder(p); hide(); });
  ipcMain.on('mystica:support', () => { shell.openExternal(KOFI_URL); hide(); });
  ipcMain.on('mystica:libreoffice', () => { shell.openExternal('https://www.libreoffice.org/download/download-libreoffice/'); hide(); });
}

function describe(err) {
  const code = err && err.code;
  if (code === 'CANCELLED') return { code, message: T.cancelled };
  if (code === 'NEED_LIBREOFFICE') return { code, message: T.needlo };
  if (code && T['e_' + code]) return { code, message: T['e_' + code] };
  return { code: code || 'ERROR', message: String((err && err.message) || err).slice(0, 400) };
}

// ---------- avvio ----------
app.on('second-instance', () => { showHelp(); });
app.on('window-all-closed', (e) => { e.preventDefault(); });

app.whenReady().then(async () => {
  T = dict(app.getLocale());
  loadSettings();
  if (isMac && app.dock) app.dock.hide();
  app.setAppUserModelId('com.mystica.converter');
  engine.setHtmlToPdf(htmlToPdf);
  createWindow();
  const refreshTray = buildTray();
  registerIpc(refreshTray);
  const nativeGesture = selection.start({ holdMs: HOLD_MS, tolerance: MOVE_TOLERANCE });
  selection.events.on('hold', (p) => { debug('hold', p); setTimeout(() => trigger(p).catch(() => {}), 40); });
  if (isMac) { try { systemPreferences.isTrustedAccessibilityClient(true); } catch { /* */ } }
  startHook(nativeGesture);
  globalShortcut.register(SHORTCUT, () => trigger(null, { useForeground: true, pickIfEmpty: true }).catch(() => {}));

  if (process.env.MYSTICA_OPEN) { // uso interno: apre subito il menù su un file (prove)
    win.webContents.once('did-finish-load', async () => {
      await openMenu(process.env.MYSTICA_OPEN.split('|'));
      if (app.isPackaged || !process.env.MYSTICA_STEPS) return;
      // Solo sviluppo: esegue passi automatici [{js, wait, shot}] e salva schermate.
      for (const step of JSON.parse(fs.readFileSync(process.env.MYSTICA_STEPS, 'utf8'))) {
        if (step.js) await win.webContents.executeJavaScript(step.js, true).catch((e) => console.error('step:', e.message));
        await new Promise((r) => setTimeout(r, step.wait || 600));
        if (step.shot) fs.writeFileSync(step.shot, (await win.webContents.capturePage()).toPNG());
      }
      app.quit();
    });
  } else if (settings.firstRun) {
    settings.firstRun = false; saveSettings();
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true });
    refreshTray();
    showHelp();
  }
});

app.on('will-quit', () => { globalShortcut.unregisterAll(); selection.dispose(); });
