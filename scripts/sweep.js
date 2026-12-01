'use strict';
// Spazzata completa: prova OGNI formato di uscita dichiarato per immagini, audio, video, font e
// documenti, e verifica che l'originale resti identico. Uso: node scripts/sweep.js
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const engine = require('../src/main/engine');
const safe = require('../src/main/engine/safe');
const ff = require('../src/main/engine/ffmpeg');
const F = require('../src/main/engine/formats');

const NEEDS_APP = (src, t) => (/\.(md|txt|html|fb2|epub)$/.test(src) && ['pdf', ...F.PAGE_IMAGES].includes(t));

(async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'mystica-sweep-'));
  const f = (n) => path.join(dir, n);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><rect width="640" height="420" fill="#F0E6D2"/><circle cx="320" cy="210" r="150" fill="#5A3524"/><path d="M320 110l28 72 72 28-72 28-28 72-28-72-72-28 72-28z" fill="#00DDE8"/></svg>';
  await fsp.writeFile(f('logo.svg'), svg);
  await sharp(Buffer.from(svg)).png().toFile(f('img.png'));
  await sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toFile(f('foto.jpg'));
  await ff.run(['-f', 'lavfi', '-i', 'testsrc2=size=640x480:rate=30:duration=1', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f('clip.mp4')]);
  await ff.run(['-f', 'lavfi', '-i', 'sine=frequency=660:duration=2', '-c:a', 'pcm_s16le', f('suono.wav')]);
  await fsp.writeFile(f('libro.md'), '# Capitolo uno\n\nTesto con **grassetto** e *corsivo*.\n\n## Sezione\n\n- uno\n- due\n');
  const sysFont = ['C:/Windows/Fonts/arial.ttf', '/System/Library/Fonts/Supplemental/Arial.ttf', '/Library/Fonts/Arial.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find((p) => fs.existsSync(p));
  if (sysFont) await fsp.copyFile(sysFont, f('font.ttf'));

  const jobs = [];
  const all = (src) => F.targetsFor(path.extname(src).slice(1), { width: 640, height: 480 }).groups.flatMap((g) => g.items);
  for (const src of ['img.png', 'foto.jpg', 'logo.svg', 'clip.mp4', 'suono.wav', 'libro.md', ...(sysFont ? ['font.ttf'] : [])]) {
    for (const t of [...new Set(all(src))]) jobs.push([src, t]);
  }

  const before = {};
  for (const n of await fsp.readdir(dir)) before[n] = await safe.fingerprint(f(n));
  const res = { ok: 0, need: [], skip: [], fail: [] };
  for (const [src, target] of jobs) {
    const job = { action: 'convert', target, quality: '360', files: [f(src)] };
    const label = `${src} → ${target}`;
    try {
      if (NEEDS_APP(src, target)) { res.skip.push(label); continue; }
      const warns = await engine.plan(job);
      const fatal = warns.find((w) => w.fatal);
      if (fatal) { res.need.push(`${label} (${fatal.params ? fatal.params.tool : fatal.id})`); continue; }
      const { outputs } = await engine.run(job);
      const o = outputs[0];
      const size = fs.statSync(o).isDirectory() ? fs.readdirSync(o).length : fs.statSync(o).size;
      if (!size) throw new Error('file vuoto');
      res.ok++;
    } catch (e) { res.fail.push(`${label}: ${String(e.message).slice(0, 140)}`); }
  }
  let changed = 0;
  for (const n of Object.keys(before)) if (!safe.sameFingerprint(before[n], await safe.fingerprint(f(n)))) { changed++; console.log('ORIGINALE MODIFICATO:', n); }
  console.log(`riuscite: ${res.ok}/${jobs.length}`);
  console.log(`richiedono uno strumento esterno non installato (${res.need.length}):`, res.need.join(', '));
  console.log(`richiedono l'app (Chromium) (${res.skip.length}):`, res.skip.join(', '));
  console.log(`fallite (${res.fail.length}):`); res.fail.forEach((x) => console.log('  ' + x));
  console.log('cartella:', dir);
  process.exit(res.fail.length || changed ? 1 : 0);
})();
