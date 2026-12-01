'use strict';
// Prova end-to-end del motore: crea file di esempio in una cartella temporanea,
// esegue una matrice di conversioni e verifica che ogni originale resti identico.
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const engine = require('../src/main/engine');
const safe = require('../src/main/engine/safe');
const ff = require('../src/main/engine/ffmpeg');

async function fixtures(dir) {
  const f = (n) => path.join(dir, n);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><defs><linearGradient id="g"><stop offset="0" stop-color="#7b5cff"/><stop offset="1" stop-color="#19d3da"/></linearGradient></defs><circle cx="450" cy="300" r="260" fill="url(#g)"/><text x="450" y="320" font-size="80" text-anchor="middle" fill="#fff">MYSTICA</text></svg>';
  await fsp.writeFile(f('logo.svg'), svg);
  await sharp(Buffer.from(svg)).png().toFile(f('alpha.png'));
  await sharp(Buffer.from(svg)).flatten({ background: '#102030' }).jpeg({ quality: 90 }).toFile(f('foto.jpg'));
  await sharp(Buffer.from(svg)).resize(200, 133).flatten({ background: '#fff' }).webp().toFile(f('piccola.webp'));
  await ff.run(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f('clip.mp4')]);
  await ff.run(['-f', 'lavfi', '-i', 'sine=frequency=660:duration=3', '-c:a', 'pcm_s16le', f('suono.wav')]);
  await ff.run(['-f', 'lavfi', '-i', 'sine=frequency=660:duration=3', '-c:a', 'libmp3lame', '-b:a', '320k', f('brano.mp3')]);
  await ff.run(['-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=10:duration=1', f('anim.gif')]);
  await ff.run(['-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=1:duration=1', '-frames:v', '1', f('vecchia.bmp')]);
  await fsp.writeFile(f('nota.txt'), 'Ciao MYSTICA!\nRiga con accenti: àèìòù €\n');
  await fsp.writeFile(f('guida.md'), '# Titolo\n\nUn **paragrafo** con [link](https://example.com).\n\n- uno\n- due\n\n| a | b |\n|---|---|\n| 1 | 2 |\n');
  await fsp.writeFile(f('pagina.html'), '<html><head><title>T</title></head><body><h1>Pagina</h1><p>Testo &egrave; <b>grassetto</b></p></body></html>');
  await fsp.writeFile(f('dati.json'), JSON.stringify([{ nome: 'Anna', eta: 30 }, { nome: 'Luca; "B"', eta: 41 }]));
  await fsp.writeFile(f('tabella.csv'), 'nome;eta\nAnna;30\nLuca;41\n');
  await fsp.writeFile(f('sconosciuto.xyz'), 'dati qualsiasi');
  const { PDFDocument, StandardFonts } = require('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const t of ['Prima pagina del PDF', 'Seconda pagina']) pdf.addPage([595, 842]).drawText(t, { x: 60, y: 760, size: 24, font });
  await fsp.writeFile(f('doc.pdf'), await pdf.save());
}

const MATRIX = [
  ['alpha.png', { action: 'convert', target: 'jpg' }, ['lossy', 'alpha']],
  ['alpha.png', { action: 'convert', target: 'webp' }, []],
  ['alpha.png', { action: 'convert', target: 'avif' }, []],
  ['alpha.png', { action: 'convert', target: 'gif' }, ['colors256']],
  ['alpha.png', { action: 'convert', target: 'tiff' }, []],
  ['alpha.png', { action: 'convert', target: 'bmp' }, []],
  ['alpha.png', { action: 'convert', target: 'tga' }, []],
  ['alpha.png', { action: 'convert', target: 'ico' }, ['ico256']],
  ['alpha.png', { action: 'convert', target: 'pdf' }, []],
  ['alpha.png', { action: 'compress', level: 'lossless' }, []],
  ['alpha.png', { action: 'compress', level: 'balanced' }, ['compress']],
  ['foto.jpg', { action: 'convert', target: 'png' }, []],
  ['foto.jpg', { action: 'convert', target: 'webp' }, ['lossy']],
  ['foto.jpg', { action: 'convert', target: 'pdf' }, []],
  ['foto.jpg', { action: 'compress', level: 'max' }, ['compress']],
  ['foto.jpg', { action: 'social', preset: 'instagram-profile' }, ['upscale']],
  ['foto.jpg', { action: 'social', preset: 'x-profile' }, []],
  ['piccola.webp', { action: 'social', preset: 'youtube-cover' }, ['upscale']],
  ['logo.svg', { action: 'convert', target: 'png' }, ['raster']],
  ['vecchia.bmp', { action: 'convert', target: 'png' }, []],
  ['anim.gif', { action: 'convert', target: 'webp' }, []],
  ['anim.gif', { action: 'convert', target: 'png' }, ['animation']],
  ['clip.mp4', { action: 'convert', target: 'mov', quality: 'original' }, []],
  ['clip.mp4', { action: 'convert', target: 'mkv', quality: 'original' }, []],
  ['clip.mp4', { action: 'convert', target: 'webm', quality: 'original' }, ['recode']],
  ['clip.mp4', { action: 'convert', target: 'webm', quality: '480' }, []],
  ['clip.mp4', { action: 'convert', target: 'avi', quality: '360' }, []],
  ['clip.mp4', { action: 'convert', target: 'wmv', quality: '360' }, []],
  ['clip.mp4', { action: 'convert', target: 'ogv', quality: '360' }, []],
  ['clip.mp4', { action: 'convert', target: 'flv', quality: '360' }, []],
  ['clip.mp4', { action: 'convert', target: 'gif', quality: '360' }, ['gifvideo']],
  ['clip.mp4', { action: 'convert', target: 'mp3' }, ['audiolossy']],
  ['clip.mp4', { action: 'convert', target: 'm4a' }, []],
  ['clip.mp4', { action: 'convert', target: 'wav' }, []],
  ['clip.mp4', { action: 'compress', level: 'max' }, ['compress']],
  ['suono.wav', { action: 'convert', target: 'flac' }, []],
  ['suono.wav', { action: 'convert', target: 'mp3' }, ['audiolossy']],
  ['suono.wav', { action: 'convert', target: 'ogg' }, ['audiolossy']],
  ['suono.wav', { action: 'convert', target: 'opus' }, ['audiolossy']],
  ['suono.wav', { action: 'convert', target: 'm4a' }, ['audiolossy']],
  ['suono.wav', { action: 'convert', target: 'aac' }, ['audiolossy']],
  ['suono.wav', { action: 'convert', target: 'aiff' }, []],
  ['suono.wav', { action: 'convert', target: 'wma' }, ['audiolossy']],
  ['suono.wav', { action: 'convert', target: 'ac3' }, ['audiolossy']],
  ['brano.mp3', { action: 'convert', target: 'wav' }, []],
  ['brano.mp3', { action: 'compress', level: 'balanced' }, ['compress']],
  ['nota.txt', { action: 'convert', target: 'docx' }, []],
  ['nota.txt', { action: 'convert', target: 'html' }, []],
  ['nota.txt', { action: 'convert', target: 'epub' }, []],
  ['guida.md', { action: 'convert', target: 'html' }, []],
  ['guida.md', { action: 'convert', target: 'docx' }, []],
  ['guida.md', { action: 'convert', target: 'txt' }, []],
  ['guida.md', { action: 'convert', target: 'epub' }, []],
  ['pagina.html', { action: 'convert', target: 'md' }, ['layout']],
  ['pagina.html', { action: 'convert', target: 'txt' }, ['formatting']],
  ['pagina.html', { action: 'convert', target: 'docx' }, ['layout']],
  ['dati.json', { action: 'convert', target: 'yaml' }, []],
  ['dati.json', { action: 'convert', target: 'csv' }, []],
  ['tabella.csv', { action: 'convert', target: 'json' }, []],
  ['tabella.csv', { action: 'convert', target: 'tsv' }, []],
  ['doc.pdf', { action: 'convert', target: 'png' }, []],
  ['doc.pdf', { action: 'convert', target: 'jpg' }, ['lossy']],
  ['doc.pdf', { action: 'convert', target: 'txt' }, ['pdftext']],
  ['doc.pdf', { action: 'convert', target: 'docx' }, ['pdftext']],
  ['sconosciuto.xyz', { action: 'zip' }, []],
];

(async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'mystica-test-'));
  await fixtures(dir);
  const names = await fsp.readdir(dir);
  const prints = {};
  for (const n of names) prints[n] = await safe.fingerprint(path.join(dir, n));
  let fail = 0;
  for (const [name, job, expectWarn] of MATRIX) {
    const full = { ...job, files: [path.join(dir, name)] };
    const label = `${name} → ${job.target || job.level || job.preset || job.action}${job.quality ? ' @' + job.quality : ''}`;
    try {
      const warns = (await engine.plan(full)).map((w) => w.id).sort();
      const { outputs, skipped } = await engine.run(full);
      const okWarn = JSON.stringify(warns) === JSON.stringify([...expectWarn].sort());
      const size = outputs[0] ? (fs.statSync(outputs[0]).isDirectory() ? `cartella (${fs.readdirSync(outputs[0]).length} file)` : `${fs.statSync(outputs[0]).size} B`) : `saltato: ${skipped[0] && skipped[0].reason}`;
      if (!okWarn) fail++;
      console.log(`${okWarn ? 'OK ' : 'WARN-MISMATCH'} ${label}  [${warns}]  ${outputs[0] ? path.basename(outputs[0]) : ''}  ${size}`);
    } catch (e) { fail++; console.log(`FAIL ${label}: ${e.message}`); }
  }
  // Seconda esecuzione della stessa conversione: non deve sovrascrivere nulla.
  const again = await engine.run({ action: 'convert', target: 'png', files: [path.join(dir, 'foto.jpg')] });
  console.log('no-overwrite:', path.basename(again.outputs[0]));
  if (path.basename(again.outputs[0]) !== 'foto (2).png') fail++;
  for (const n of names) {
    if (!safe.sameFingerprint(prints[n], await safe.fingerprint(path.join(dir, n)))) { fail++; console.log('ORIGINALE MODIFICATO:', n); }
  }
  console.log(fail ? `\n${fail} problemi` : '\nTutte le conversioni riuscite, tutti gli originali intatti.');
  console.log('cartella di prova:', dir);
  process.exit(fail ? 1 : 0);
})();
