'use strict';
// Compila il componente nativo di Windows (native/win/helper.cs) con il compilatore C#
// incluso in ogni installazione di Windows (.NET Framework 4.x). Su altri sistemi non fa nulla.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

if (process.platform !== 'win32') { console.log('build-helper: non necessario su', process.platform); process.exit(0); }

const root = path.join(__dirname, '..');
const windir = process.env.WINDIR || 'C:\\Windows';
const fw = ['Framework64', 'Framework'].map((d) => path.join(windir, 'Microsoft.NET', d, 'v4.0.30319')).find((d) => fs.existsSync(path.join(d, 'csc.exe')));
if (!fw) { console.error('build-helper: csc.exe non trovato (.NET Framework 4.x)'); process.exit(1); }

const outDir = path.join(root, 'resources', 'win');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, 'mystica-helper.exe');
const wpf = path.join(fw, 'WPF');
execFileSync(path.join(fw, 'csc.exe'), [
  '/nologo', '/optimize+', '/target:winexe', '/platform:anycpu', `/out:${out}`,
  `/win32icon:${path.join(root, 'build', 'icon.ico')}`,
  '/r:System.dll', '/r:System.Core.dll', '/r:Microsoft.CSharp.dll',
  `/r:${path.join(wpf, 'UIAutomationClient.dll')}`, `/r:${path.join(wpf, 'UIAutomationTypes.dll')}`, `/r:${path.join(wpf, 'WindowsBase.dll')}`,
  path.join(root, 'native', 'win', 'helper.cs'),
], { stdio: 'inherit' });
console.log('build-helper: creato', path.relative(root, out), `(${fs.statSync(out).size} byte)`);
