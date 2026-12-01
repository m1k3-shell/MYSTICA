'use strict';
const fsp = require('fs').promises;
const path = require('path');
const { pathToFileURL } = require('url');
const sharp = require('sharp');
const ff = require('./ffmpeg');
const tools = require('./tools');
const { PRESETS } = require('./social');
const { JPEG_ALIASES, MAGICK_OUT, BILEVEL, RAW_PIXELS, LIMITED, INKSCAPE_ONLY } = require('./formats');

sharp.cache(false); // nessun handle trattenuto sui file dell'utente

const NATIVE = ['jpg', 'png', 'webp', 'gif', 'avif', 'tiff', 'svg', ...JPEG_ALIASES];
const MAYBE_LOSSY_SRC = ['jpg', 'heic', 'heif', 'webp', 'avif', ...JPEG_ALIASES];
const KEEPS_META = ['jpg', 'png', 'webp', 'avif', 'tiff', ...JPEG_ALIASES];
const isJpeg = (e) => e === 'jpg' || JPEG_ALIASES.includes(e);

let htmlToPdfImpl = null; // Chromium → PDF (per SVG vettoriale)
function setHtmlToPdf(fn) { htmlToPdfImpl = fn; }

// ---------- ImageMagick (WASM) ----------
let magickReady = null;
function magick() {
  if (!magickReady) {
    magickReady = (async () => {
      const m = await import('@imagemagick/magick-wasm');
      const wasm = await fsp.readFile(require.resolve('@imagemagick/magick-wasm/magick.wasm'));
      await m.initializeImageMagick(wasm);
      return m;
    })();
  }
  return magickReady;
}
async function magickDecodeToPng(file) {
  const m = await magick();
  const bytes = await fsp.readFile(file);
  return new Promise((resolve, reject) => {
    try { m.ImageMagick.read(bytes, (img) => img.write('PNG', (data) => resolve(Buffer.from(data)))); }
    catch (e) { reject(e); }
  });
}
async function magickEncode(pngBuffer, format, tweak) {
  const m = await magick();
  return new Promise((resolve, reject) => {
    try {
      m.ImageMagick.read(pngBuffer, (img) => {
        img.quality = 100;
        if (tweak) tweak(img, m);
        img.write(format.toUpperCase(), (data) => resolve(Buffer.from(data)));
      });
    } catch (e) { reject(e); }
  });
}

async function load(src, ext, { animated = false } = {}) {
  if (NATIVE.includes(ext)) {
    return sharp(src, { animated, limitInputPixels: false, failOn: 'none', ...(ext === 'svg' ? { density: 300 } : {}) });
  }
  if (ext === 'heic' || ext === 'heif') {
    try {
      const decode = require('heic-decode');
      const { width, height, data } = await decode({ buffer: await fsp.readFile(src) });
      return sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width, height, channels: 4 }, limitInputPixels: false });
    } catch { /* prova gli altri decoder */ }
  }
  try { return sharp(await magickDecodeToPng(src), { limitInputPixels: false }); }
  catch { return sharp(await ff.decodeToPng(src), { limitInputPixels: false }); }
}

/** Informazioni rapide (solo intestazione) usate per costruire il menù. */
async function quickInfo(src, ext) {
  if (!NATIVE.includes(ext)) return {};
  try {
    const m = await sharp(src, { limitInputPixels: false, failOn: 'none' }).metadata();
    return { width: m.width, height: m.pageHeight || m.height, pages: m.pages || 1, hasAlpha: !!m.hasAlpha };
  } catch { return {}; }
}

async function fullInfo(src, ext) {
  const img = await load(src, ext, { animated: true });
  const m = await img.metadata();
  let opaque = !m.hasAlpha;
  if (m.hasAlpha) { try { opaque = (await img.clone().stats()).isOpaque; } catch { opaque = false; } }
  return { width: m.width, height: m.pageHeight || m.height, pages: m.pages || 1, opaque, depth: m.depth };
}

const DOCISH = ['docx', 'odt', 'rtf', 'doc', 'html', 'epub', 'fb2'];
const NO_ALPHA = ['jpg', ...JPEG_ALIASES, 'pcx', 'ppm', 'pgm', 'pbm', 'pnm', 'hdr', 'ras', 'sun', 'rgb', 'yuv', 'uyvy', 'jps', 'pct', 'pcd', 'fts', 'viff', 'xv', 'mtv', 'ipl', 'hrz', 'palm', 'pgx', 'pfm', 'map', 'pal', 'six', 'pdb', 'eps', 'ps', 'ai', ...BILEVEL];

async function planConvert({ src, ext, target }) {
  const w = [];
  if (INKSCAPE_ONLY.includes(target) && !tools.find('inkscape')) return [{ id: 'need', fatal: true, params: { tool: 'inkscape' } }];
  if (['odt', 'rtf', 'doc'].includes(target) && !tools.find('libreoffice')) return [{ id: 'need', fatal: true, params: { tool: 'libreoffice' } }];
  const i = await fullInfo(src, ext);
  const animOut = ['gif', 'webp', 'mng'].includes(target);
  const vectorOut = ['svg', 'dxf', ...INKSCAPE_ONLY].includes(target);
  if (ext === 'svg' && !vectorOut && !['pdf', 'eps', 'ps', 'ai', ...DOCISH].includes(target)) w.push({ id: 'raster' });
  if (ext !== 'svg' && vectorOut) w.push({ id: 'trace' });
  if (ext !== 'svg' && ['eps', 'ps', 'ai'].includes(target)) w.push({ id: 'embedraster' });
  if (isJpeg(target)) w.push({ id: 'lossy' });
  if ((target === 'webp' || target === 'avif') && MAYBE_LOSSY_SRC.includes(ext)) w.push({ id: 'lossy' });
  if (NO_ALPHA.includes(target) && !i.opaque && !vectorOut) w.push({ id: 'alpha' });
  if (i.pages > 1 && !animOut) w.push({ id: 'animation' });
  if (target === 'gif' && ext !== 'gif') w.push({ id: 'colors256' });
  if ((target === 'ico' || target === 'cur') && Math.max(i.width, i.height) > 256) w.push({ id: 'ico256', params: { w: i.width, h: i.height } });
  if (BILEVEL.includes(target)) w.push({ id: 'bilevel' });
  if (RAW_PIXELS.includes(target)) w.push({ id: 'rawpixels', params: { w: i.width, h: i.height } });
  if (LIMITED.includes(target) && target !== 'cur') w.push({ id: 'limited' });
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

// ---------- vettorializzazione ----------
/** Traccia l'immagine (potrace). Ritorna { svg, d, width, height } */
async function traceImage(p) {
  const { Potrace } = require('potrace');
  const { data, info } = await p.clone().autoOrient().flatten({ background: '#ffffff' }).resize(2400, 2400, { fit: 'inside', withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
  return new Promise((resolve, reject) => {
    const t = new Potrace({ turdSize: 2, optTolerance: 0.2, threshold: Potrace.THRESHOLD_AUTO, color: '#000000', background: 'transparent' });
    t.loadImage(data, (err) => {
      if (err) return reject(err);
      const tag = t.getPathTag();
      const d = (/ d="([^"]+)"/.exec(tag) || [])[1] || '';
      resolve({ svg: t.getSVG(), d, width: info.width, height: info.height });
    });
  });
}

/** Tracciato SVG (M/L/C/Z assoluti) → DXF R12 con polilinee. */
function pathToDxf(d, height) {
  const tok = d.match(/[MLCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) || [];
  const polys = []; let cur = null; let i = 0; let x = 0; let y = 0; let cmd = '';
  const num = () => parseFloat(tok[i++]);
  while (i < tok.length) {
    if (/[MLCZ]/i.test(tok[i])) cmd = tok[i++].toUpperCase();
    if (cmd === 'M') { x = num(); y = num(); cur = [[x, y]]; polys.push(cur); cmd = 'L'; }
    else if (cmd === 'L') { x = num(); y = num(); cur.push([x, y]); }
    else if (cmd === 'C') {
      const x1 = num(); const y1 = num(); const x2 = num(); const y2 = num(); const x3 = num(); const y3 = num();
      for (let s = 1; s <= 8; s++) {
        const t = s / 8; const u = 1 - t;
        cur.push([u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3]);
      }
      x = x3; y = y3;
    } else if (cmd === 'Z') { if (cur) cur.closed = true; cmd = ''; }
    else i++;
  }
  const out = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  for (const p of polys) {
    if (p.length < 2) continue;
    out.push('0', 'POLYLINE', '8', '0', '66', '1', '70', p.closed ? '1' : '0');
    for (const [px, py] of p) out.push('0', 'VERTEX', '8', '0', '10', px.toFixed(3), '20', (height - py).toFixed(3), '30', '0.0');
    out.push('0', 'SEQEND');
  }
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\r\n') + '\r\n';
}

async function convert({ src, ext, target, work, ctx }) {
  const animOut = ['gif', 'webp'].includes(target);
  const img = await load(src, ext, { animated: animOut });
  const meta = await img.metadata();
  const animated = (meta.pages || 1) > 1;
  const out = path.join(work, `out.${target}`);
  const done = [{ tmp: out, ext: target }];
  const srcLossless = !MAYBE_LOSSY_SRC.includes(ext);
  let p = img;
  if (KEEPS_META.includes(target)) p = p.keepMetadata();
  else if (!animated) p = p.autoOrient();
  if (meta.depth === 'ushort' && (target === 'png' || target === 'tiff')) p = p.toColourspace('rgb16');
  const stagePng = () => p.png({ compressionLevel: 3 }).toBuffer();

  if (isJpeg(target)) {
    await p.flatten({ background: '#ffffff' }).jpeg({ quality: 95, chromaSubsampling: '4:4:4', mozjpeg: true }).toFile(out);
    return done;
  }

  // --- vettoriale / CAD ---
  if (target === 'svg' || target === 'dxf' || INKSCAPE_ONLY.includes(target)) {
    let svgFile = src;
    if (ext !== 'svg') {
      const tr = await traceImage(p);
      if (target === 'svg') { await fsp.writeFile(out, tr.svg, 'utf8'); return done; }
      if (target === 'dxf') { await fsp.writeFile(out, pathToDxf(tr.d, tr.height), 'latin1'); return done; }
      svgFile = path.join(work, 'traced.svg');
      await fsp.writeFile(svgFile, tr.svg, 'utf8');
    } else if (target === 'dxf') {
      const tr = await traceImage(p);
      await fsp.writeFile(out, pathToDxf(tr.d, tr.height), 'latin1');
      return done;
    }
    return [{ tmp: await tools.inkscape(svgFile, target, work, ctx), ext: target }];
  }
  if (['eps', 'ps', 'ai'].includes(target)) {
    const flat = await p.flatten({ background: '#ffffff' }).png().toBuffer();
    await fsp.writeFile(out, await magickEncode(flat, target === 'ps' ? 'PS3' : target === 'eps' ? 'EPS3' : 'AI'));
    return done;
  }

  // --- documenti ed ebook: l'immagine viene incorporata a piena qualità ---
  if (DOCISH.includes(target)) {
    const docs = require('./docs');
    const data = ext === 'svg' ? await p.png().toBuffer() : (isJpeg(ext) ? await fsp.readFile(src) : await p.png({ compressionLevel: 9 }).toBuffer());
    const mime = ext !== 'svg' && isJpeg(ext) ? 'image/jpeg' : 'image/png';
    return docs.fromImage({ data, mime, width: meta.width, height: meta.pageHeight || meta.height, title: path.basename(src, path.extname(src)), target, work, ctx });
  }

  switch (target) {
    case 'png': await p.png({ compressionLevel: 9 }).toFile(out); break;
    case 'webp': await p.webp(srcLossless ? { lossless: true, effort: 5 } : { quality: 93, smartSubsample: true, effort: 5 }).toFile(out); break;
    case 'avif': await p.avif(srcLossless ? { lossless: true, effort: 4 } : { quality: 85, chromaSubsampling: '4:4:4', effort: 4 }).toFile(out); break;
    case 'gif': await p.gif({ effort: 10 }).toFile(out); break;
    case 'tiff': await p.tiff({ compression: 'lzw', predictor: 'horizontal' }).toFile(out); break;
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
      if (ext === 'svg' && htmlToPdfImpl) { // SVG → PDF resta vettoriale
        const base = await sharp(src, { density: 96 }).metadata();
        const page = path.join(work, 'svg.html');
        await fsp.writeFile(page, `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${base.width}px ${base.height}px;margin:0}html,body{margin:0}img{display:block;width:${base.width}px;height:${base.height}px}</style></head><body><img src="${pathToFileURL(src).href}"></body></html>`, 'utf8');
        await htmlToPdfImpl(page, out);
        break;
      }
      const { PDFDocument } = require('pdf-lib');
      const pdf = await PDFDocument.create();
      let emb;
      if (isJpeg(ext) && (!meta.orientation || meta.orientation === 1) && meta.space !== 'cmyk') {
        emb = await pdf.embedJpg(await fsp.readFile(src)); // dati JPEG originali, zero ricompressione
      } else {
        emb = await pdf.embedPng(await p.png({ compressionLevel: 9 }).toBuffer());
      }
      const k = 841.89 / Math.max(emb.width, emb.height);
      const pg = pdf.addPage([emb.width * k, emb.height * k]);
      pg.drawImage(emb, { x: 0, y: 0, width: emb.width * k, height: emb.height * k });
      await fsp.writeFile(out, await pdf.save());
      break;
    }
    default: {
      if (!MAGICK_OUT.includes(target)) throw new Error(`Formato immagine non supportato: ${target}`);
      let stage = p;
      if (target === 'cur') stage = stage.resize(256, 256, { fit: 'inside', withoutEnlargement: true });
      if (target === 'rgf') stage = stage.resize(254, 254, { fit: 'inside', withoutEnlargement: true }); // limite del formato
      if (NO_ALPHA.includes(target)) stage = stage.flatten({ background: '#ffffff' });
      const png = await stage.png({ compressionLevel: 3 }).toBuffer();
      await fsp.writeFile(out, await magickEncode(png, target === 'six' ? 'SIXEL' : target));
    }
  }
  void stagePng;
  return done;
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

module.exports = { quickInfo, fullInfo, planConvert, convert, planCompress, compress, planSocial, social, load, setHtmlToPdf };
