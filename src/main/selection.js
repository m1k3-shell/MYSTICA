'use strict';
// Selezione corrente di Esplora file / Finder (sola lettura) e, su Windows,
// evento «ALT + tasto destro tenuto premuto» fornito dal componente nativo.
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const path = require('path');
const fs = require('fs');

const MARK = '@@MYSTICA@@';
const events = new EventEmitter();
let proc = null; let buffer = ''; let waiters = []; let config = null; let stopped = false; let restarts = 0;

function helperPath() {
  const packaged = process.resourcesPath && path.join(process.resourcesPath, 'win', 'mystica-helper.exe');
  if (packaged && fs.existsSync(packaged)) return packaged;
  const dev = path.join(__dirname, '..', '..', 'resources', 'win', 'mystica-helper.exe');
  return fs.existsSync(dev) ? dev : null;
}

function startHelper() {
  if (proc || stopped) return !!proc;
  const exe = helperPath();
  if (!exe) return false;
  proc = spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => {
    buffer += d;
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, i).trim(); buffer = buffer.slice(i + 1);
      if (!line.startsWith(MARK)) continue;
      const body = line.slice(MARK.length);
      if (body === 'READY') continue;
      if (body.startsWith('HOLD ')) { const [, x, y] = body.split(' '); events.emit('hold', { x: +x, y: +y }); continue; }
      const w = waiters.shift();
      if (w) { try { w(JSON.parse(body)); } catch { w([]); } }
    }
  });
  proc.on('error', () => {});
  proc.on('exit', () => {
    proc = null; buffer = ''; waiters.splice(0).forEach((w) => w([]));
    if (!stopped && restarts++ < 5) setTimeout(startHelper, 1000); // il gesto deve restare disponibile
  });
  if (config) proc.stdin.write(`CFG ${config.holdMs} ${config.tolerance}\n`);
  return true;
}

function winSelection(x, y, useForeground) {
  if (!startHelper()) return Promise.resolve([]);
  return new Promise((resolve) => {
    const done = (list) => { clearTimeout(timer); resolve((list || []).filter((p) => typeof p === 'string' && p)); };
    const timer = setTimeout(() => { const i = waiters.indexOf(done); if (i >= 0) waiters.splice(i, 1); resolve([]); }, 4000);
    waiters.push(done);
    proc.stdin.write(`SEL ${Math.round(x)} ${Math.round(y)} ${useForeground ? 1 : 0}\n`);
  });
}

function macSelection() {
  const script = 'tell application "Finder"\nset out to ""\nrepeat with f in (get selection)\nset out to out & POSIX path of (f as alias) & linefeed\nend repeat\nreturn out\nend tell';
  return new Promise((resolve) => {
    execFile('/usr/bin/osascript', ['-e', script], { timeout: 4000 }, (err, stdout) => {
      resolve(err ? [] : String(stdout).split('\n').map((s) => s.trim()).filter(Boolean));
    });
  });
}

/** Percorsi selezionati sotto il punto (pixel fisici) oppure nella finestra in primo piano. */
function getSelection(point, useForeground = false) {
  if (process.platform === 'win32') return winSelection(point.x, point.y, useForeground);
  if (process.platform === 'darwin') return macSelection();
  return Promise.resolve([]);
}

/** Avvia il componente nativo (Windows). Ritorna true se il gesto è gestito da lui. */
function start(cfg) {
  config = cfg;
  return process.platform === 'win32' ? startHelper() : false;
}
function dispose() { stopped = true; if (proc) { try { proc.stdin.write('QUIT\n'); proc.kill(); } catch { /* */ } proc = null; } }

module.exports = { getSelection, start, dispose, events };
