'use strict';
// Registro dei formati supportati e dei bersagli proposti per ogni categoria.

const ALIAS = { jpeg: 'jpg', tif: 'tiff', htm: 'html', markdown: 'md', yml: 'yaml', aif: 'aiff', mpeg: 'mpg', text: 'txt', log: 'txt', jbig: 'jbg', pict: 'pct', sixel: 'six' };

// JPEG con un'altra estensione: stessi dati, cambia solo il nome.
const JPEG_ALIASES = ['jfif', 'jpe', 'jif', 'jfi'];
// Formati scritti con ImageMagick (WASM).
const MAGICK_OUT = ['psd', 'dds', 'cur', 'hdr', 'exr', 'jp2', 'jxl', 'qoi', 'pcx', 'ppm', 'pgm', 'pbm', 'pnm', 'pam', 'pfm', 'wbmp', 'xpm', 'xbm', 'sgi', 'ras', 'sun', 'rgb', 'rgba', 'rgbo', 'yuv', 'uyvy',
  'map', 'pal', 'pdb', 'picon', 'g3', 'g4', 'fax', 'jps', 'pct', 'pcd', 'otb', 'pgx', 'six', 'fts', 'mng', 'viff', 'xv', 'mtv', 'rgf', 'ipl', 'vips', 'hrz', 'palm'];
const BILEVEL = ['wbmp', 'xbm', 'pbm', 'g3', 'g4', 'fax', 'otb', 'rgf'];
const RAW_PIXELS = ['rgb', 'rgba', 'rgbo', 'yuv', 'uyvy', 'map', 'pal'];
const LIMITED = ['rgf', 'hrz', 'palm', 'picon', 'pcd', 'pdb', 'mtv', 'ipl', 'six', 'xpm', 'pcx', 'cur'];

const SETS = {
  image: ['jpg', 'png', 'webp', 'avif', 'gif', 'tiff', 'bmp', 'ico', 'svg', 'heic', 'heif', 'tga', ...JPEG_ALIASES, ...MAGICK_OUT, 'xcf', 'xwd', 'pix', 'dib', 'dpx', 'cin', 'jng', 'pcc', 'psb', 'svgz', 'fits', 'fit', 'wpg', 'tim', 'miff'],
  video: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'wmv', 'flv', 'm4v', 'mpg', '3gp', '3g2', 'ts', 'mts', 'm2ts', 'ogv', 'vob', 'f4v', 'mxf', 'asf', 'divx', 'rm', 'rmvb', 'm2v', 'mjpeg', 'dv', 'swf', 'wtv', 'mpe', 'm1v'],
  audio: ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'opus', 'wma', 'aiff', 'amr', 'ac3', 'mka', 'caf', 'ape', 'wv', 'oga', 'm4b', 'm4r', 'mp2', 'au', 'weba', 'tta', 'w64', 'spx', 'dts', 'eac3', 'gsm', 'voc', 'ra', 'mid'],
  text: ['txt', 'md', 'html'],
  word: ['docx', 'doc', 'odt', 'rtf', 'docm', 'dot', 'dotx', 'dotm', 'ott', 'fodt', 'sxw', 'wps', 'abw', 'pages'],
  ebook: ['epub', 'fb2', 'mobi', 'azw3', 'azw', 'lrf', 'pdb', 'rb', 'snb', 'tcr', 'lit', 'htmlz', 'txtz'],
  pdf: ['pdf', 'ai'],
  sheet: ['xlsx', 'xls', 'ods', 'fods', 'xlsm', 'numbers'],
  slides: ['pptx', 'ppt', 'odp', 'pps', 'ppsx', 'fodp', 'key'],
  data: ['json', 'yaml', 'csv', 'tsv'],
  font: ['ttf', 'otf', 'woff', 'woff2', 'eot'],
};
// pdb è sia un'immagine Palm sia un ebook: come sorgente lo trattiamo da ebook.
SETS.image = SETS.image.filter((e) => e !== 'pdb');

const IMAGE_COMMON = ['jpg', 'png', 'webp', 'pdf', 'avif', 'gif', 'tiff', 'ico', 'bmp', 'heic', 'tga', 'psd', 'svg'];
const IMAGE_OUT = ['jpg', 'png', 'webp', 'avif', 'gif', 'tiff', 'bmp', 'ico', 'tga', ...JPEG_ALIASES, ...MAGICK_OUT];
const VECTOR_OUT = ['svg', 'eps', 'ps', 'ai', 'emf', 'wmf', 'plt'];
const CAD_OUT = ['dxf'];
const VIDEO_OUT = ['mp4', 'mov', 'webm', 'mkv', 'avi', 'wmv', 'flv', 'm4v', 'ogv', 'mpg', '3gp', 'ts', 'm2ts', 'vob', 'asf', 'f4v'];
const AUDIO_OUT = ['mp3', 'wav', 'flac', 'm4a', 'ogg', 'opus', 'aac', 'aiff', 'wma', 'ac3', 'mp2', 'm4r', 'mka', 'caf', 'au', 'wv', 'tta', 'w64', 'oga', 'spx'];
const DOC_OUT = ['pdf', 'docx', 'html', 'md', 'txt', 'odt', 'rtf', 'doc', 'docm', 'dotx', 'dot', 'ott', 'fodt', 'sxw'];
const EBOOK_OUT = ['epub', 'fb2', 'mobi', 'azw3', 'lrf', 'pdb', 'rb', 'snb', 'tcr'];
const CALIBRE_ONLY = ['mobi', 'azw3', 'azw', 'lrf', 'pdb', 'rb', 'snb', 'tcr', 'lit', 'htmlz', 'txtz'];
const INKSCAPE_ONLY = ['emf', 'wmf', 'plt'];
const PAGE_IMAGES = ['jpg', 'png', 'webp', 'tiff'];
const SHEET_OUT = ['pdf', 'xlsx', 'csv', 'ods', 'html', 'xls', 'fods'];
const SLIDES_OUT = ['pdf', 'pptx', 'odp', 'ppt', 'ppsx', 'fodp'];
const DATA_OUT = ['json', 'yaml', 'csv', 'tsv', 'xlsx', 'pdf'];
const FONT_OUT = ['ttf', 'woff', 'woff2', 'eot', 'svg'];

const LOSSY_IMAGE = ['jpg', 'heic', 'heif', ...JPEG_ALIASES];
const LOSSY_AUDIO = ['mp3', 'm4a', 'aac', 'ogg', 'opus', 'wma', 'ac3', 'amr', 'oga', 'm4b', 'm4r', 'mp2', 'weba', 'spx', 'au'];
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
  const g = (id, items) => { if (items.length) out.groups.push({ id, items }); };

  switch (cat) {
    case 'image': {
      const common = not(IMAGE_COMMON).filter((x) => !['pdf', 'svg', 'heic'].includes(x));
      g('image', common);
      g('imageMore', not(IMAGE_OUT).filter((x) => !common.includes(x)));
      g('vector', not(VECTOR_OUT));
      g('cad', CAD_OUT);
      g('document', ['pdf', 'docx', 'odt', 'rtf', 'doc', 'html']);
      g('ebook', ['epub', 'fb2']);
      out.social = e !== 'svg' || true;
      if (COMPRESSIBLE_IMAGE.includes(e)) out.compress = e === 'tiff' ? ['lossless'] : e === 'png' ? ['lossless', 'balanced', 'max'] : ['light', 'balanced', 'max'];
      out.main = [...not(['jpg', 'png', 'webp', 'pdf', 'avif', 'gif']).slice(0, out.compress ? 5 : 6), 'social', ...(out.compress ? ['compress'] : [])];
      break;
    }
    case 'video': {
      g('video', not(VIDEO_OUT));
      g('animation', ['gif']);
      g('audio', AUDIO_OUT);
      out.compress = ['light', 'balanced', 'max'];
      out.main = [...not(['mp4', 'mov', 'webm', 'mkv', 'gif', 'mp3', 'avi']).slice(0, 6), 'compress'];
      const short = Math.min(info.width || 0, info.height || 0);
      out.qualities = ['original', ...[2160, 1440, 1080, 720, 480, 360].filter((q) => short && q < short).slice(0, 5)];
      break;
    }
    case 'audio':
      g('audio', not(AUDIO_OUT));
      if (COMPRESSIBLE_AUDIO.includes(e)) out.compress = ['light', 'balanced', 'max'];
      out.main = [...not(['mp3', 'wav', 'flac', 'm4a', 'ogg', 'opus', 'aac']).slice(0, out.compress ? 6 : 7), ...(out.compress ? ['compress'] : [])];
      break;
    case 'text':
    case 'word':
    case 'ebook':
      g('document', not(DOC_OUT));
      g('ebook', not(EBOOK_OUT));
      g('image', PAGE_IMAGES);
      out.main = [...not(['pdf', 'docx', 'epub', 'html', 'md', 'txt', 'odt']).slice(0, 6), 'zip'];
      break;
    case 'pdf':
      g('image', PAGE_IMAGES);
      g('document', ['docx', 'txt', 'html', 'md', 'odt', 'rtf']);
      g('ebook', ['epub', 'fb2']);
      out.main = ['jpg', 'png', 'docx', 'txt', 'html', 'epub', 'zip'];
      break;
    case 'sheet':
      g('sheet', not(SHEET_OUT));
      g('image', PAGE_IMAGES);
      out.main = [...not(['pdf', 'xlsx', 'csv', 'ods', 'html', 'xls']).slice(0, 6), 'zip'];
      break;
    case 'slides':
      g('slides', not(SLIDES_OUT));
      g('image', PAGE_IMAGES);
      out.main = [...not(['pdf', 'pptx', 'odp', 'ppt', 'jpg', 'png']).slice(0, 6), 'zip'];
      break;
    case 'data':
      g('data', not(DATA_OUT));
      out.main = [...not(DATA_OUT), 'zip'];
      break;
    case 'font':
      g('font', not(FONT_OUT));
      out.main = [...not(FONT_OUT), 'zip'];
      break;
    default:
      out.main = ['zip'];
  }
  out.main.push('plus');
  return out;
}

module.exports = {
  normExt, categoryOf, targetsFor, SETS, IMAGE_OUT, VIDEO_OUT, AUDIO_OUT, DOC_OUT, EBOOK_OUT, VECTOR_OUT, FONT_OUT, PAGE_IMAGES,
  JPEG_ALIASES, MAGICK_OUT, BILEVEL, RAW_PIXELS, LIMITED, CALIBRE_ONLY, INKSCAPE_ONLY,
  LOSSY_IMAGE, LOSSY_AUDIO, COMPRESSIBLE_IMAGE, COMPRESSIBLE_AUDIO,
};
