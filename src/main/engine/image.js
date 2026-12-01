'use strict';
const fsp = require('fs').promises;
const path = require('path');
const sharp = require('sharp');
const ff = require('./ffmpeg');
const { PRESETS } = require('./social');

sharp.cache(false); // nessun handle trattenuto sui file dell'utente

const NATIVE = ['jpg', 'png', 'webp', 'gif', 'avif', 'tiff', 'svg'];
const MAYBE_LOSSY_SRC = ['jpg', 'heic', 'webp', 'avif'];
const KEEPS_META = ['jpg', 'png', 'webp', 'avif', 'tiff'];

async function load(src, ext, { animated = false } = {}) {
  if (NATIVE.includes(ext)) {
    return sharp(src, { animated, limitInputPixels: false, failOn: 'none', ...(ext === 'svg' ? { density: 300 } : {}) });
  }
  if (ext === 'heic') {
    try {
      const decode = require('heic-decode');
      const { width, height, data } = await decode({ buffer: await fsp.readFile(src) });
      return sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width, height, channels: 4 }, limitInputPixels: false });
    } catch { /* prova con ffmpeg */ }
  }
  return sharp(await ff.decodeToPng(src), { limitInputPixels: false });
}

/** Informazioni rapide (solo intestazione) usate per costruire il menù. */
async function quickInfo(src, ext) {
  if (!NATIVE.includes(ext)) return {};
  try {
    const m = await sharp(src, { limitInputPixels: false, failOn: 'none' }).metadata();
    const h = m.pageHeight || m.height;
    return { width: m.width, height: h, pages: m.pages || 1, hasAlpha: !!m.hasAlpha };
  } catch { return {}; }
}

async function fullInfo(src, ext) {
  const img = await load(src, ext, { animated: true });
  const m = await img.metadata();
  const pages = m.pages || 1;
  let opaque = !m.hasAlpha;
  if (m.hasAlpha) { try { opaque = (await img.clone().stats()).isOpaque; } catch { opaque = false; } }
  return { width: m.width, height: m.pageHeight || m.height, pages, opaque, depth: m.depth };
}

async function planConvert({ src, ext, target }) {
  const w = [];
  const i = await fullInfo(src, ext);
  const animOut = ['gif', 'webp'].includes(target);
  if (ext === 'svg') w.push({ id: 'raster' });
  if (target === 'jpg') w.push({ id: 'lossy' });
  if ((target === 'webp' || target === 'avif') && MAYBE_LOSSY_SRC.includes(ext)) w.push({ id: 'lossy' });
  if (target === 'jpg' && !i.opaque) w.push({ id: 'alpha' });
  if (i.pages > 1 && !animOut) w.push({ id: 'animation' });
  if (target === 'gif' && ext !== 'gif') w.push({ id: 'colors256' });
  if (target === 'ico' && Math.max(i.width, i.height) > 256) w.push({ id: 'ico256', params: { w: i.width, h: i.height } });
  return w;
}

function buildIco(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const o = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, o); header.writeUInt8(size >= 256 ? 0 : size, o + 1);
    header.writeUInt8(0, o + 2); header.writeUInt8(0, o + 3);
    header.writeUInt16LE(1, o + 4); header.writeUInt16LE(32, o + 6);
    header.writeUInt32LE(data.length, o + 8); header.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

async function convert({ src, ext, target, work }) {
  const animOut = ['gif', 'webp'].includes(target);
  const img = await load(src, ext, { animated: animOut });
  const meta = await img.metadata();
  const animated = (meta.pages || 1) > 1;
  const out = path.join(work, `out.${target}`);
  const srcLossless = !MAYBE_LOSSY_SRC.includes(ext);
  let p = img;
  if (KEEPS_META.includes(target)) p = p.keepMetadata();
  else if (!animated) p = p.autoOrient();
  if (meta.depth === 'ushort' && (target === 'png' || target === 'tiff')) p = p.toColourspace('rgb16');

  switch (target) {
    case 'jpg':
      await p.flatten({ background: '#ffffff' }).jpeg({ quality: 95, chromaSubsampling: '4:4:4', mozjpeg: true }).toFile(out);
      break;
    case 'png':
      await p.png({ compressionLevel: 9 }).toFile(out);
      break;
    case 'webp':
      await p.webp(srcLossless ? { lossless: true, effort: 5 } : { quality: 93, smartSubsample: true, effort: 5 }).toFile(out);
      break;
    case 'avif':
      await p.avif(srcLossless ? { lossless: true, effort: 4 } : { quality: 85, chromaSubsampling: '4:4:4', effort: 4 }).toFile(out);
      break;
    case 'gif':
      await p.gif({ effort: 10 }).toFile(out);
      break;
    case 'tiff':
      await p.tiff({ compression: 'lzw', predictor: 'horizontal' }).toFile(out);
      break;
    case 'bmp':
    case 'tga': {
      const tmpPng = path.join(work, 'stage.png');
      await p.png({ compressionLevel: 1 }).toFile(tmpPng);
      await ff.run(['-i', tmpPng, '-frames:v', '1', out]);
      break;
    }
    case 'ico': {
      const longest = Math.max(meta.width, meta.pageHeight || meta.height);
      const sizes = [256, 128, 64, 48, 32, 16].filter((s) => s <= Math.max(16, Math.min(256, longest)) || s === 16);
      const base = await p.png().toBuffer();
      const pngs = [];
      for (const size of sizes) {
        pngs.push({ size, data: await sharp(base).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: 'lanczos3' }).png({ compressionLevel: 9 }).toBuffer() });
      }
      await fsp.writeFile(out, buildIco(pngs));
      break;
    }
    case 'pdf': {
      const { PDFDocument } = require('pdf-lib');
      const pdf = await PDFDocument.create();
      let emb;
      if (ext === 'jpg' && (!meta.orientation || meta.orientation === 1) && meta.space !== 'cmyk') {
        emb = await pdf.embedJpg(await fsp.readFile(src)); // dati JPEG originali, zero ricompressione
      } else {
        emb = await pdf.embedPng(await p.png({ compressionLevel: 9 }).toBuffer());
      }
      const k = 841.89 / Math.max(emb.width, emb.height);
      const page = pdf.addPage([emb.width * k, emb.height * k]);
      page.drawImage(emb, { x: 0, y: 0, width: emb.width * k, height: emb.height * k });
      await fsp.writeFile(out, await pdf.save());
      break;
    }
    default:
      throw new Error(`Formato immagine non supportato: ${target}`);
  }
  return [{ tmp: out, ext: target }];
}

const Q = {
  jpg: { light: 88, balanced: 78, max: 62 },
  webp: { light: 86, balanced: 75, max: 55 },
  avif: { light: 70, balanced: 55, max: 40 },
};

function planCompress({ level }) {
  return level === 'lossless' ? [] : [{ id: 'compress', params: { level } }];
}

async function compress({ src, ext, level, work }) {
  const img = await load(src, ext, { animated: ext === 'webp' });
  const out = path.join(work, `out.${ext}`);
  let p = img.keepIccProfile();
  const meta = await img.metadata();
  if ((meta.pages || 1) === 1) p = p.autoOrient();
  switch (ext) {
    case 'jpg': await p.jpeg({ quality: Q.jpg[level], mozjpeg: true }).toFile(out); break;
    case 'webp': await p.webp({ quality: Q.webp[level], effort: 6, smartSubsample: true }).toFile(out); break;
    case 'avif': await p.avif({ quality: Q.avif[level], effort: 5 }).toFile(out); break;
    case 'tiff': await p.tiff({ compression: 'deflate', predictor: 'horizontal' }).toFile(out); break;
    case 'png':
      if (level === 'lossless') await p.png({ compressionLevel: 9, effort: 10 }).toFile(out);
      else await p.png({ palette: true, quality: level === 'balanced' ? 90 : 60, colours: level === 'balanced' ? 256 : 128, effort: 10, compressionLevel: 9 }).toFile(out);
      break;
    default: throw new Error('Compressione non disponibile per questo formato');
  }
  return [{ tmp: out, ext, suffix: '-min', mustShrink: true }];
}

async function planSocial({ src, ext, preset }) {
  const ps = PRESETS[preset];
  const i = await fullInfo(src, ext);
  return i.width < ps.w || i.height < ps.h ? [{ id: 'upscale', params: { w: i.width, h: i.height, tw: ps.w, th: ps.h } }] : [];
}

async function social({ src, ext, preset, work }) {
  const ps = PRESETS[preset];
  if (!ps) throw new Error('Formato social sconosciuto');
  const img = await load(src, ext);
  const out = path.join(work, 'out.jpg');
  await img.autoOrient().keepIccProfile()
    .resize(ps.w, ps.h, { fit: 'cover', position: sharp.strategy.attention, kernel: 'lanczos3' })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 95, chromaSubsampling: '4:4:4', mozjpeg: true })
    .toFile(out);
  return [{ tmp: out, ext: 'jpg', suffix: `-${preset}` }];
}

module.exports = { quickInfo, fullInfo, planConvert, convert, planCompress, compress, planSocial, social, load };
