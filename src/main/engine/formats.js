'use strict';
// Registro dei formati supportati e dei bersagli proposti per ogni categoria.

const ALIAS = { jpeg: 'jpg', jfif: 'jpg', jpe: 'jpg', tif: 'tiff', htm: 'html', markdown: 'md', yml: 'yaml', heif: 'heic', aif: 'aiff', mpeg: 'mpg', text: 'txt', log: 'txt' };

const SETS = {
  image: ['jpg', 'png', 'webp', 'avif', 'gif', 'tiff', 'bmp', 'ico', 'svg', 'heic', 'tga', 'psd', 'jp2', 'dds', 'ppm', 'pgm', 'pbm', 'exr', 'hdr', 'cur', 'pcx', 'xbm', 'sgi', 'qoi'],
  video: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'wmv', 'flv', 'm4v', 'mpg', '3gp', '3g2', 'ts', 'mts', 'm2ts', 'ogv', 'vob', 'f4v', 'mxf', 'asf', 'divx', 'rm', 'rmvb'],
  audio: ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'opus', 'wma', 'aiff', 'amr', 'ac3', 'mka', 'caf', 'ape', 'wv', 'oga', 'm4b', 'mp2', 'au', 'weba'],
  text: ['txt', 'md', 'html'],
  word: ['docx', 'doc', 'odt', 'rtf'],
  epub: ['epub'],
  pdf: ['pdf'],
  sheet: ['xlsx', 'xls', 'ods'],
  slides: ['pptx', 'ppt', 'odp'],
  data: ['json', 'yaml', 'csv', 'tsv'],
};

const IMAGE_OUT = ['jpg', 'png', 'webp', 'pdf', 'avif', 'gif', 'tiff', 'ico', 'bmp', 'tga'];
const VIDEO_OUT = ['mp4', 'mov', 'webm', 'mkv', 'gif', 'avi', 'wmv', 'flv', 'm4v', 'ogv'];
const AUDIO_OUT = ['mp3', 'wav', 'flac', 'm4a', 'ogg', 'opus', 'aac', 'aiff', 'wma', 'ac3'];
const DOC_OUT = ['pdf', 'docx', 'html', 'md', 'txt', 'epub', 'odt', 'rtf'];
const PDF_OUT_IMG = ['jpg', 'png', 'webp', 'tiff'];
const PDF_OUT_DOC = ['docx', 'txt', 'html', 'md'];
const SHEET_OUT = ['pdf', 'xlsx', 'csv', 'ods', 'html'];
const SLIDES_OUT = ['pdf', 'pptx', 'odp'];
const DATA_OUT = ['json', 'yaml', 'csv', 'tsv', 'xlsx', 'pdf'];

const LOSSY_IMAGE = ['jpg', 'heic'];
const LOSSY_AUDIO = ['mp3', 'm4a', 'aac', 'ogg', 'opus', 'wma', 'ac3', 'amr', 'oga', 'm4b', 'mp2', 'weba'];
const COMPRESSIBLE_IMAGE = ['jpg', 'png', 'webp', 'avif', 'tiff'];
const COMPRESSIBLE_AUDIO = ['mp3', 'm4a', 'ogg', 'opus', 'aac'];

function normExt(ext) {
  const e = String(ext || '').toLowerCase().replace(/^\./, '');
  return ALIAS[e] || e;
}

function categoryOf(ext) {
  const e = normExt(ext);
  for (const [cat, list] of Object.entries(SETS)) if (list.includes(e)) return cat;
  return 'other';
}

/** Bersagli disponibili per un file. `info` arriva da inspect (dimensioni, durata, ...). */
function targetsFor(ext, info = {}) {
  const e = normExt(ext);
  const cat = categoryOf(e);
  const not = (l) => l.filter((x) => x !== e);
  const out = { category: cat, main: [], groups: [], compress: null, social: false, zip: true, qualities: null };

  switch (cat) {
    case 'image':
      out.groups.push({ id: 'image', items: not(IMAGE_OUT).filter((x) => x !== 'pdf') }, { id: 'document', items: ['pdf'] });
      out.social = true;
      if (COMPRESSIBLE_IMAGE.includes(e)) out.compress = e === 'png' || e === 'tiff' ? (e === 'tiff' ? ['lossless'] : ['lossless', 'balanced', 'max']) : ['light', 'balanced', 'max'];
      out.main = [...not(IMAGE_OUT).slice(0, out.compress ? 5 : 6), 'social', ...(out.compress ? ['compress'] : [])];
      break;
    case 'video': {
      out.groups.push({ id: 'video', items: not(VIDEO_OUT).filter((x) => x !== 'gif') }, { id: 'animation', items: ['gif'] }, { id: 'audio', items: AUDIO_OUT });
      out.compress = ['light', 'balanced', 'max'];
      out.main = [...not(['mp4', 'mov', 'webm', 'mkv', 'gif', 'mp3', 'avi']).slice(0, 6), 'compress'];
      const short = Math.min(info.width || 0, info.height || 0);
      out.qualities = ['original', ...[2160, 1440, 1080, 720, 480, 360].filter((q) => short && q < short).slice(0, 5)];
      break;
    }
    case 'audio':
      out.groups.push({ id: 'audio', items: not(AUDIO_OUT) });
      if (COMPRESSIBLE_AUDIO.includes(e)) out.compress = ['light', 'balanced', 'max'];
      out.main = [...not(AUDIO_OUT).slice(0, out.compress ? 6 : 7), ...(out.compress ? ['compress'] : [])];
      break;
    case 'text':
    case 'word':
    case 'epub':
      out.groups.push({ id: 'document', items: not(DOC_OUT) });
      out.main = [...not(DOC_OUT).slice(0, 6), 'zip'];
      break;
    case 'pdf':
      out.groups.push({ id: 'image', items: PDF_OUT_IMG }, { id: 'document', items: PDF_OUT_DOC });
      out.main = ['jpg', 'png', 'docx', 'txt', 'html', 'md', 'zip'];
      break;
    case 'sheet':
      out.groups.push({ id: 'sheet', items: not(SHEET_OUT) });
      out.main = [...not(SHEET_OUT), 'zip'];
      break;
    case 'slides':
      out.groups.push({ id: 'slides', items: not(SLIDES_OUT) });
      out.main = [...not(SLIDES_OUT), 'zip'];
      break;
    case 'data':
      out.groups.push({ id: 'data', items: not(DATA_OUT) });
      out.main = [...not(DATA_OUT), 'zip'];
      break;
    default:
      out.main = ['zip'];
  }
  out.main.push('plus');
  return out;
}

module.exports = {
  normExt, categoryOf, targetsFor, SETS, IMAGE_OUT, VIDEO_OUT, AUDIO_OUT, DOC_OUT,
  LOSSY_IMAGE, LOSSY_AUDIO, COMPRESSIBLE_IMAGE, COMPRESSIBLE_AUDIO,
};
