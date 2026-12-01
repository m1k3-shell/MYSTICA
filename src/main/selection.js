'use strict';
// Selezione corrente di Esplora file / Finder (sola lettura) e, su Windows,
// eventi «Tab + clic destro» e «Esplora file / Desktop in primo piano» dal componente nativo.
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const path = require('path');
const fs = require('fs');

const MARK = '@@MYSTICA@@';
const events = new EventEmitter();
let proc = null; let buffer = ''; let waiters = []; let stopped = false; let restarts = 0;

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
      if (body === 'READY') { events.emit('log', 'componente nativo pronto'); continue; }
      if (body.startsWith('LOG ')) { events.emit('log', body.slice(4)); continue; }
      if (body.startsWith('GESTURE ')) { const [, x, y, item] = body.split(' '); events.emit('gesture', { x: +x, y: +y, item: item === '1' }); continue; }
      if (body.startsWith('FG ')) { events.emit('foreground', body.endsWith('1')); continue; }
      const w = waiters.shift();
      if (w) { try { w(JSON.parse(body)); } catch { w([]); } }
    }
  });
  proc.on('error', () => {});
  proc.on('exit', () => {
    proc = null; buffer = ''; waiters.splice(0).forEach((w) => w([]));
    if (stopped) return;
    events.emit('log', 'componente nativo terminato');
    events.emit('foreground', true); // senza componente la scorciatoia resta sempre attiva
    if (restarts++ < 5) setTimeout(startHelper, 1000);
  });
  return true;
}

function winSelection(x, y, useForeground) {
  if (!startHelper()) return Promise.resolve([]);
  return new Promise((resolve) => {
    const done = (list) => { clearTimeout(timer); resolve(list === null ? null : (list || []).filter((p) => typeof p === 'string' && p)); };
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

/**
 * Percorsi selezionati sotto il punto (pixel fisici) oppure nella finestra in primo piano.
 * Su Windows ritorna null se la finestra in primo piano non è Esplora file né il Desktop.
 */
function getSelection(point, useForeground = false) {
  if (process.platform === 'win32') return winSelection(point.x, point.y, useForeground);
  if (process.platform === 'darwin') return macSelection();
  return Promise.resolve([]);
}

/** Avvia il componente nativo (Windows). Ritorna true se segnala la finestra in primo piano. */
function start() { return process.platform === 'win32' ? startHelper() : false; }
function dispose() { stopped = true; if (proc) { try { proc.stdin.write('QUIT\n'); proc.kill(); } catch { /* */ } proc = null; } }

module.exports = { getSelection, start, dispose, events };
