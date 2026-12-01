'use strict';
// Strumenti esterni facoltativi: se sono installati MYSTICA li usa, altrimenti propone di installarli.
// Lavorano SEMPRE su una copia privata del file, mai sull'originale.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const env = process.env;
const pf = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs')].filter(Boolean);
const home = env.HOME || '';

const CANDIDATES = {
  libreoffice: {
    win32: pf.map((p) => path.join(p, 'LibreOffice', 'program', 'soffice.exe')),
    darwin: ['/Applications/LibreOffice.app/Contents/MacOS/soffice', path.join(home, 'Applications/LibreOffice.app/Contents/MacOS/soffice')],
    linux: ['/usr/bin/soffice', '/usr/local/bin/soffice', '/snap/bin/libreoffice'],
  },
  calibre: {
    win32: [...pf.map((p) => path.join(p, 'Calibre2', 'ebook-convert.exe')), ...pf.map((p) => path.join(p, 'Calibre', 'ebook-convert.exe'))],
    darwin: ['/Applications/calibre.app/Contents/MacOS/ebook-convert', path.join(home, 'Applications/calibre.app/Contents/MacOS/ebook-convert')],
    linux: ['/usr/bin/ebook-convert', '/opt/calibre/ebook-convert'],
  },
  inkscape: {
    win32: [...pf.map((p) => path.join(p, 'Inkscape', 'bin', 'inkscape.exe')), ...pf.map((p) => path.join(p, 'Inkscape', 'inkscape.exe'))],
    darwin: ['/Applications/Inkscape.app/Contents/MacOS/inkscape', path.join(home, 'Applications/Inkscape.app/Contents/MacOS/inkscape')],
    linux: ['/usr/bin/inkscape', '/snap/bin/inkscape'],
  },
};

const URLS = {
  libreoffice: 'https://www.libreoffice.org/download/download-libreoffice/',
  calibre: 'https://calibre-ebook.com/download',
  inkscape: 'https://inkscape.org/release/',
};

function find(tool) {
  return ((CANDIDATES[tool] || {})[process.platform] || []).find((p) => fs.existsSync(p)) || null;
}
function need(tool) {
  const e = new Error('NEED_TOOL'); e.code = 'NEED_TOOL'; e.tool = tool; return e;
}

function runTool(exe, args, { signal, timeout = 300000, label = 'strumento' } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { windowsHide: true });
    const timer = setTimeout(() => { p.kill(); reject(new Error(`${label}: tempo scaduto`)); }, timeout);
    const onAbort = () => p.kill();
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', () => {
      clearTimeout(timer);
      if (signal && signal.aborted) { const e = new Error('CANCELLED'); e.code = 'CANCELLED'; reject(e); } else resolve();
    });
  });
}

async function stageCopy(src, work, prefix) {
  const stage = await fsp.mkdtemp(path.join(work, prefix));
  const copy = path.join(stage, 'input' + path.extname(src).toLowerCase());
  await fsp.copyFile(src, copy);
  return { stage, copy };
}

/** LibreOffice: `target` è l'estensione (o "ext:Nome filtro"). */
async function libreoffice(src, target, work, { infilter, signal } = {}) {
  const exe = find('libreoffice');
  if (!exe) throw need('libreoffice');
  const { stage, copy } = await stageCopy(src, work, 'lo-');
  const outDir = path.join(stage, 'out');
  await fsp.mkdir(outDir);
  await runTool(exe, ['--headless', '--norestore', '--nolockcheck', '--nodefault', `-env:UserInstallation=${pathToFileURL(path.join(stage, 'profile')).href}`,
    ...(infilter ? [`--infilter=${infilter}`] : []), '--convert-to', target, '--outdir', outDir, copy], { signal, label: 'LibreOffice' });
  const made = (await fsp.readdir(outDir))[0];
  if (!made) throw new Error('LibreOffice non è riuscito a convertire il file');
  return path.join(outDir, made);
}

/** Calibre (ebook-convert). */
async function calibre(src, targetExt, work, { signal } = {}) {
  const exe = find('calibre');
  if (!exe) throw need('calibre');
  const { stage, copy } = await stageCopy(src, work, 'cal-');
  const out = path.join(stage, `out.${targetExt}`);
  await runTool(exe, [copy, out], { signal, label: 'Calibre' });
  if (!fs.existsSync(out)) throw new Error('Calibre non è riuscito a convertire il file');
  return out;
}

/** Inkscape 1.x: esporta un SVG in EMF / WMF / PLT (HPGL) / EPS / PS / PDF. */
async function inkscape(src, targetExt, work, { signal } = {}) {
  const exe = find('inkscape');
  if (!exe) throw need('inkscape');
  const { stage, copy } = await stageCopy(src, work, 'ink-');
  const real = targetExt === 'plt' ? 'hpgl' : targetExt;
  const out = path.join(stage, `out.${real}`);
  await runTool(exe, [copy, `--export-type=${real}`, `--export-filename=${out}`], { signal, label: 'Inkscape' });
  if (!fs.existsSync(out)) throw new Error('Inkscape non è riuscito a convertire il file');
  return out;
}

module.exports = { find, need, libreoffice, calibre, inkscape, URLS };
