'use strict';
const { spawn, spawnSync } = require('child_process');

let ffmpegPath = require('ffmpeg-static');
if (ffmpegPath) ffmpegPath = ffmpegPath.replace('app.asar', 'app.asar.unpacked');

function toSeconds(t) {
  const m = /(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(t || '');
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0;
}

/** Legge le informazioni di un file multimediale (solo lettura). */
function probe(file) {
  return new Promise((resolve) => {
    const p = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-i', file], { windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', () => resolve({}));
    p.on('close', () => {
      const info = { duration: toSeconds((/Duration: ([\d:.]+)/.exec(err) || [])[1]) };
      for (const line of err.split(/\r?\n/)) {
        if (!/Stream #/.test(line)) continue;
        if (/Video:/.test(line) && !/attached pic/.test(line) && !info.vcodec) {
          const m = /Video: (\w+)/.exec(line);
          const d = /, (\d{2,5})x(\d{2,5})/.exec(line);
          const f = /([\d.]+) fps/.exec(line);
          info.vcodec = m && m[1];
          if (d) { info.width = +d[1]; info.height = +d[2]; }
          info.fps = f ? +f[1] : 0;
        } else if (/Audio:/.test(line) && !info.acodec) {
          const m = /Audio: (\w+)[^,]*, (\d+) Hz, ([^,]+), (\w+)(?:, (\d+) kb\/s)?/.exec(line);
          if (m) { info.acodec = m[1]; info.sampleRate = +m[2]; info.sampleFmt = m[4]; info.abitrate = m[5] ? +m[5] : 0; }
          else info.acodec = (/Audio: (\w+)/.exec(line) || [])[1];
        }
      }
      resolve(info);
    });
  });
}

/**
 * Esegue ffmpeg. `args` NON deve contenere l'originale come uscita: l'ingresso è sempre `-i`.
 * ctx: { duration, onProgress(0..1), signal }
 */
function run(args, ctx = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-y', ...args], { windowsHide: true });
    let tail = '';
    const onAbort = () => { try { p.kill(); } catch { /* */ } };
    if (ctx.signal) {
      if (ctx.signal.aborted) onAbort();
      ctx.signal.addEventListener('abort', onAbort, { once: true });
    }
    p.stderr.on('data', (d) => {
      const s = d.toString();
      tail = (tail + s).slice(-4000);
      if (ctx.onProgress && ctx.duration) {
        const all = s.match(/time=(\d+:\d+:\d+\.\d+)/g);
        if (all) ctx.onProgress(Math.min(0.99, toSeconds(all[all.length - 1].slice(5)) / ctx.duration));
      }
    });
    p.on('error', reject);
    p.on('close', (code) => {
      if (ctx.signal) ctx.signal.removeEventListener('abort', onAbort);
      if (ctx.signal && ctx.signal.aborted) { const e = new Error('CANCELLED'); e.code = 'CANCELLED'; return reject(e); }
      if (code === 0) return resolve();
      const lines = tail.trim().split(/\r?\n/);
      reject(new Error('ffmpeg: ' + lines.slice(-2).join(' | ')));
    });
  });
}

/** Decodifica il primo fotogramma di un'immagine "esotica" in PNG (buffer). */
function decodeToPng(file) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-i', file, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', 'pipe:1'], { windowsHide: true });
    const chunks = [];
    p.stdout.on('data', (d) => chunks.push(d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 && chunks.length ? resolve(Buffer.concat(chunks)) : reject(new Error('Formato immagine non leggibile'))));
  });
}

// Codificatori necessari per ciascun formato: il binario di FFmpeg cambia da una piattaforma all'altra,
// quindi si propongono solo i formati che quello installato sa davvero scrivere.
const NEEDS = {
  mp4: 'libx264', mov: 'libx264', mkv: 'libx264', m4v: 'libx264', flv: 'libx264', '3gp': 'libx264', ts: 'libx264', m2ts: 'libx264', f4v: 'libx264',
  webm: 'libvpx-vp9', ogv: 'libtheora', avi: 'mpeg4', wmv: 'wmv2', asf: 'wmv2', mpg: 'mpeg2video', vob: 'mpeg2video',
  mp3: 'libmp3lame', ogg: 'libvorbis', oga: 'libvorbis', opus: 'libopus', spx: 'libspeex', wma: 'wmav2', ac3: 'ac3', mp2: 'mp2',
  m4a: 'aac', aac: 'aac', m4r: 'aac', flac: 'flac', mka: 'flac', caf: 'alac', wv: 'wavpack', tta: 'tta', au: 'pcm_mulaw',
};
let encoderSet = null;
function encoders() {
  if (encoderSet) return encoderSet;
  encoderSet = new Set();
  try {
    const r = spawnSync(ffmpegPath, ['-hide_banner', '-encoders'], { windowsHide: true, encoding: 'utf8', timeout: 15000 });
    for (const line of String(r.stdout || '').split(/\r?\n/)) { const m = /^\s*[VAS][\w.]{5}\s+(\S+)/.exec(line); if (m) encoderSet.add(m[1]); }
  } catch { /* elenco non disponibile */ }
  return encoderSet;
}
/** true se FFmpeg può scrivere questo formato (o se l'elenco dei codificatori non è leggibile). */
function canWrite(ext) {
  const need = NEEDS[ext];
  const set = encoders();
  return !need || set.size === 0 || set.has(need);
}

module.exports = { probe, run, decodeToPng, canWrite, get path() { return ffmpegPath; } };
