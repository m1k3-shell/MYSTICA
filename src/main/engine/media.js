'use strict';
const path = require('path');
const ff = require('./ffmpeg');
const { LOSSY_AUDIO, AUDIO_OUT } = require('./formats');

// Codec che ogni contenitore accetta senza ricodifica (copia del flusso = zero perdita).
const COPY_V = { mp4: ['h264', 'hevc', 'mpeg4', 'av1'], ts: ['h264', 'hevc', 'mpeg2video'], m2ts: ['h264', 'hevc', 'mpeg2video'], f4v: ['h264'], m4v: ['h264', 'mpeg4'], mov: ['h264', 'hevc', 'mpeg4', 'prores', 'mjpeg'], mkv: '*', webm: ['vp8', 'vp9', 'av1'] };
const COPY_A = { mp4: ['aac', 'mp3', 'ac3'], ts: ['aac', 'mp3', 'ac3', 'mp2'], m2ts: ['aac', 'mp3', 'ac3', 'mp2'], f4v: ['aac', 'mp3'], m4v: ['aac', 'ac3'], mov: ['aac', 'mp3', 'alac', 'ac3'], mkv: '*', webm: ['opus', 'vorbis'] };
const can = (table, target, codec) => !!codec && (table[target] === '*' || (table[target] || []).includes(codec));

// Estrazione audio senza ricodifica: codec sorgente → estensioni compatibili.
const AUDIO_COPY = { aac: ['m4a', 'aac'], mp3: ['mp3'], opus: ['opus', 'ogg'], vorbis: ['ogg', 'oga'], flac: ['flac', 'mka'], ac3: ['ac3'], wmav2: ['wma'], mp2: ['mp2'], alac: ['caf'] };

function audioEncodeArgs(target, info = {}, kbps) {
  const hi = /s32|flt|dbl|s24/.test(info.sampleFmt || '');
  switch (target) {
    case 'mp3': return kbps ? ['-c:a', 'libmp3lame', '-b:a', `${kbps}k`] : ['-c:a', 'libmp3lame', '-q:a', '0'];
    case 'wav': return ['-c:a', hi ? 'pcm_s24le' : 'pcm_s16le'];
    case 'aiff': return ['-c:a', hi ? 'pcm_s24be' : 'pcm_s16be'];
    case 'flac': return ['-c:a', 'flac', '-compression_level', '8'];
    case 'm4a': return ['-c:a', 'aac', '-b:a', `${kbps || 256}k`, '-movflags', '+faststart'];
    case 'aac': return ['-c:a', 'aac', '-b:a', `${kbps || 256}k`];
    case 'ogg': return kbps ? ['-c:a', 'libvorbis', '-b:a', `${kbps}k`] : ['-c:a', 'libvorbis', '-q:a', '8'];
    case 'opus': return ['-c:a', 'libopus', '-b:a', `${kbps || 192}k`];
    case 'wma': return ['-c:a', 'wmav2', '-b:a', `${kbps || 192}k`];
    case 'ac3': return ['-c:a', 'ac3', '-b:a', `${kbps || 448}k`];
    case 'mp2': return ['-c:a', 'mp2', '-b:a', `${kbps || 320}k`];
    case 'm4r': return ['-c:a', 'aac', '-b:a', `${kbps || 256}k`, '-f', 'ipod'];
    case 'mka': return ['-c:a', 'flac', '-compression_level', '8'];
    case 'caf': return ['-c:a', 'alac'];
    case 'au': return ['-c:a', 'pcm_mulaw', '-ar', '8000', '-ac', '1'];
    case 'wv': return ['-c:a', 'wavpack'];
    case 'tta': return ['-c:a', 'tta'];
    case 'w64': return ['-c:a', hi ? 'pcm_s24le' : 'pcm_s16le'];
    case 'oga': return ['-c:a', 'libvorbis', '-q:a', '8', '-f', 'ogg'];
    case 'spx': return ['-c:a', 'libspeex', '-ar', '32000', '-q:a', '10', '-f', 'ogg'];
    default: throw new Error(`Formato audio non supportato: ${target}`);
  }
}

function scaleFilter(info, quality) {
  const q = quality && quality !== 'original' ? +quality : 0;
  const short = Math.min(info.width || 0, info.height || 0);
  if (q && short > q) return (info.width >= info.height) ? `scale=-2:${q}:flags=lanczos` : `scale=${q}:-2:flags=lanczos`;
  return 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
}

function videoEncodeArgs(target, info, quality) {
  const orig = !quality || quality === 'original';
  const vf = ['-vf', scaleFilter(info, quality)];
  switch (target) {
    case 'mp4': case 'mov': case 'm4v': case 'mkv': case 'flv':
      return [...vf, '-c:v', 'libx264', '-preset', 'medium', '-crf', orig ? '17' : '20', '-pix_fmt', 'yuv420p',
        ...(target === 'flv' ? ['-c:a', 'aac', '-b:a', '192k', '-ar', '44100'] : ['-c:a', 'aac', '-b:a', '256k']),
        ...(target === 'mp4' || target === 'mov' || target === 'm4v' ? ['-movflags', '+faststart'] : [])];
    case 'webm':
      return [...vf, '-c:v', 'libvpx-vp9', '-crf', orig ? '20' : '28', '-b:v', '0', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '3', '-pix_fmt', 'yuv420p', '-c:a', 'libopus', '-b:a', '192k'];
    case 'avi':
      return [...vf, '-c:v', 'mpeg4', '-vtag', 'xvid', '-q:v', orig ? '2' : '4', '-c:a', 'libmp3lame', '-q:a', '2'];
    case 'wmv':
      return [...vf, '-c:v', 'wmv2', '-q:v', orig ? '2' : '4', '-c:a', 'wmav2', '-b:a', '192k'];
    case 'ogv':
      return [...vf, '-c:v', 'libtheora', '-q:v', orig ? '9' : '7', '-c:a', 'libvorbis', '-q:a', '6'];
    case '3gp': case 'f4v': case 'ts': case 'm2ts':
      return [...vf, '-c:v', 'libx264', '-preset', 'medium', '-crf', orig ? '17' : '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', target === '3gp' ? '128k' : '256k',
        ...(target === '3gp' ? ['-ac', '2', '-f', '3gp'] : target === 'f4v' ? ['-f', 'f4v'] : ['-f', 'mpegts'])];
    case 'mpg': case 'vob': {
      // MPEG-2 accetta solo cadenze standard: si sceglie la più vicina.
      const rates = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
      const fps = rates.reduce((a, b) => (Math.abs(b - (info.fps || 25)) < Math.abs(a - (info.fps || 25)) ? b : a));
      return ['-vf', `${scaleFilter(info, quality)},fps=${fps}`, '-c:v', 'mpeg2video', '-q:v', orig ? '2' : '4', '-pix_fmt', 'yuv420p', '-c:a', 'mp2', '-b:a', '256k', '-ar', '48000', '-f', target === 'vob' ? 'vob' : 'mpeg'];
    }
    case 'asf':
      return [...vf, '-c:v', 'wmv2', '-q:v', orig ? '2' : '4', '-c:a', 'wmav2', '-b:a', '192k', '-f', 'asf'];
    default: throw new Error(`Formato video non supportato: ${target}`);
  }
}

/** Decide come produrre il video: copia dei flussi quando possibile, altrimenti ricodifica. */
function videoStrategy(target, info, quality) {
  const orig = !quality || quality === 'original';
  const vCopy = orig && can(COPY_V, target, info.vcodec);
  const aCopy = !info.acodec || can(COPY_A, target, info.acodec);
  return { vCopy, aCopy, lossless: vCopy && aCopy };
}

function isAudioTarget(t) { return AUDIO_OUT.includes(t); }

function planConvert({ ext, target, info, quality, category }) {
  const w = [];
  if (category === 'video') {
    if (target === 'gif') return [{ id: 'gifvideo' }];
    if (isAudioTarget(target)) {
      if (!info.acodec) return [{ id: 'noaudio', fatal: true }];
      const copy = (AUDIO_COPY[info.acodec] || []).includes(target);
      if (!copy && LOSSY_AUDIO.includes(target)) w.push({ id: 'audiolossy' });
      return w;
    }
    const s = videoStrategy(target, info, quality);
    // Qualità ridotta scelta esplicitamente dall'utente → nessun avviso aggiuntivo.
    if (!s.lossless && (!quality || quality === 'original')) w.push({ id: 'recode' });
    return w;
  }
  if (LOSSY_AUDIO.includes(target)) w.push({ id: 'audiolossy' });
  return w;
}

async function convert({ src, target, info, quality, category, work, ctx }) {
  const out = path.join(work, `out.${target}`);
  const run = (args) => ff.run(['-i', src, ...args, out], { ...ctx, duration: info.duration });

  if (category === 'audio' || isAudioTarget(target)) {
    const copy = (AUDIO_COPY[info.acodec] || []).includes(target) && category === 'video';
    const fmt = target === 'aac' ? ['-f', 'adts'] : target === 'm4r' && copy ? ['-f', 'ipod'] : target === 'oga' && copy ? ['-f', 'ogg'] : [];
    await run(['-vn', '-map', '0:a:0', '-map_metadata', '0', ...(copy ? ['-c:a', 'copy'] : audioEncodeArgs(target, info)), ...fmt]);
    return [{ tmp: out, ext: target }];
  }

  if (target === 'gif') {
    const q = quality && quality !== 'original' ? +quality : 0;
    const short = Math.min(info.width || 480, info.height || 480);
    const limit = q ? Math.min(q, short) : Math.min(short, 720);
    const scale = (info.width >= info.height) ? `scale=-2:${limit}:flags=lanczos` : `scale=${limit}:-2:flags=lanczos`;
    const fps = Math.min(Math.round(info.fps) || 15, 15);
    await run(['-an', '-filter_complex', `fps=${fps},${scale},split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a`, '-loop', '0']);
    return [{ tmp: out, ext: 'gif' }];
  }

  const s = videoStrategy(target, info, quality);
  let args;
  if (s.vCopy) {
    args = ['-map', '0:v:0', '-map', '0:a?', '-map_metadata', '0', '-c:v', 'copy',
      ...(info.vcodec === 'hevc' && (target === 'mp4' || target === 'mov') ? ['-tag:v', 'hvc1'] : []),
      ...(s.aCopy ? ['-c:a', 'copy'] : target === 'webm' ? ['-c:a', 'libopus', '-b:a', '192k'] : ['-c:a', 'aac', '-b:a', '256k']),
      ...(['mp4', 'mov', 'm4v'].includes(target) ? ['-movflags', '+faststart'] : []),
      ...(target === 'ts' || target === 'm2ts' ? ['-f', 'mpegts'] : target === 'f4v' ? ['-f', 'f4v'] : [])];
  } else {
    args = ['-map', '0:v:0', '-map', '0:a?', '-map_metadata', '0', ...videoEncodeArgs(target, info, quality)];
    if (s.aCopy && info.acodec && ['mp4', 'mov', 'mkv', 'm4v'].includes(target)) {
      // audio già compatibile: lo si copia invece di ricodificarlo
      const i = args.indexOf('-c:a');
      args.splice(i, 4, '-c:a', 'copy');
    }
  }
  await run(args);
  return [{ tmp: out, ext: target }];
}

function planCompress({ level }) { return [{ id: 'compress', params: { level } }]; }

async function compress({ src, ext, info, level, category, work, ctx }) {
  if (category === 'audio') {
    const kbps = { light: 192, balanced: 128, max: 96 }[level];
    const out = path.join(work, `out.${ext}`);
    await ff.run(['-i', src, '-vn', '-map', '0:a:0', '-map_metadata', '0', ...audioEncodeArgs(ext, info, kbps), ...(ext === 'aac' ? ['-f', 'adts'] : []), out], { ...ctx, duration: info.duration });
    return [{ tmp: out, ext, suffix: '-min', mustShrink: true }];
  }
  const target = ['mp4', 'mov', 'mkv', 'm4v'].includes(ext) ? ext : 'mp4';
  const crf = { light: 22, balanced: 26, max: 30 }[level];
  const out = path.join(work, `out.${target}`);
  await ff.run(['-i', src, '-map', '0:v:0', '-map', '0:a?', '-map_metadata', '0', '-vf', scaleFilter(info), '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf),
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', level === 'light' ? '160k' : '128k', ...(target === 'mkv' ? [] : ['-movflags', '+faststart']), out], { ...ctx, duration: info.duration });
  return [{ tmp: out, ext: target, suffix: '-min', mustShrink: true }];
}

module.exports = { planConvert, convert, planCompress, compress, videoStrategy };
