'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { pathToFileURL } = require('url');

let htmlToPdfImpl = null; // fornito dal processo principale (Chromium → PDF)
function setHtmlToPdf(fn) { htmlToPdfImpl = fn; }

// ---------- strumenti esterni ----------
const tools = require('./tools');
const { PAGE_IMAGES, CALIBRE_ONLY } = require('./formats');
const hasLO = () => !!tools.find('libreoffice');
const libreOfficePath = () => tools.find('libreoffice');
const lo = (src, target, work, opts) => tools.libreoffice(src, target, work, opts);
const LO_DOC_OUT = ['odt', 'rtf', 'doc', 'docm', 'dotx', 'dot', 'ott', 'fodt', 'sxw'];

// ---------- testo / HTML ----------
function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf.subarray(2));
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); }
  catch { return new TextDecoder('windows-1252').decode(buf); }
}
const readText = async (file) => decodeText(await fsp.readFile(file));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const PRINT_CSS = `
@page { size: A4; margin: 22mm 20mm; }
body { font-family: "Segoe UI", -apple-system, "Helvetica Neue", Arial, sans-serif; font-size: 11pt; line-height: 1.55; color: #111; }
h1,h2,h3,h4 { line-height: 1.25; margin: 1.2em 0 .5em; } h1 { font-size: 22pt; } h2 { font-size: 16pt; } h3 { font-size: 13pt; }
p { margin: 0 0 .8em; } img { max-width: 100%; height: auto; }
pre, code { font-family: Consolas, "SF Mono", Menlo, monospace; font-size: 9.5pt; }
pre { background: #f4f4f6; padding: 10px 12px; border-radius: 6px; white-space: pre-wrap; word-break: break-word; }
pre.plain { background: none; padding: 0; font-size: 10.5pt; line-height: 1.5; }
blockquote { margin: 0 0 .8em; padding-left: 12px; border-left: 3px solid #ccc; color: #444; }
table { border-collapse: collapse; margin: 0 0 1em; } th, td { border: 1px solid #bbb; padding: 4px 8px; text-align: left; }
a { color: #1a4fd6; } hr { border: 0; border-top: 1px solid #ccc; margin: 1.5em 0; }`;

function wrapHtml(body, title) {
  return `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>${esc(title)}</title>\n<style>${PRINT_CSS}</style>\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
}
const bodyOf = (html) => { const m = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html); return m ? m[1] : html; };

const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", egrave: 'è', eacute: 'é', agrave: 'à', igrave: 'ì', ograve: 'ò', ugrave: 'ù', euro: '€', copy: '©', reg: '®', hellip: '…', ndash: '–', mdash: '—', laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', deg: '°' };
function decodeEntities(s) {
  return s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (n in ENT ? ENT[n] : m));
}
function htmlToText(html) {
  let s = bodyOf(html).replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<li[^>]*>/gi, '• ').replace(/<\/(td|th)>/gi, '\t')
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|pre|section|article|table|ul|ol)>/gi, '\n\n').replace(/<[^>]+>/g, '');
  return decodeEntities(s).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
function htmlToMd(html) {
  const Turndown = require('turndown');
  const td = new Turndown({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
  td.remove(['script', 'style']);
  return td.turndown(bodyOf(html)).trim() + '\n';
}

// ---------- EPUB ----------
function toXhtml(html) {
  return bodyOf(html).replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(br|hr|img|input|meta|link|col|wbr|source)\b([^>]*?)\/?>/gi, '<$1$2/>')
    .replace(/&([a-z]+);/gi, (m, n) => (['amp', 'lt', 'gt', 'quot', 'apos'].includes(n) ? m : n in ENT ? `&#${ENT[n].codePointAt(0)};` : ''));
}
async function writeEpub(html, title, out) {
  const JSZip = require('jszip');
  const zip = new JSZip();
  const id = 'urn:uuid:' + require('crypto').randomUUID();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', '<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${id}</dc:identifier><dc:title>${esc(title)}</dc:title><dc:language>und</dc:language><meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="content.xhtml" media-type="application/xhtml+xml"/><item id="css" href="style.css" media-type="text/css"/></manifest>
<spine><itemref idref="c1"/></spine>
</package>`);
  zip.file('OEBPS/style.css', 'body{font-family:serif;line-height:1.5} img{max-width:100%} pre{white-space:pre-wrap}');
  zip.file('OEBPS/nav.xhtml', `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${esc(title)}</title></head><body><nav epub:type="toc"><ol><li><a href="content.xhtml">${esc(title)}</a></li></ol></nav></body></html>`);
  zip.file('OEBPS/content.xhtml', `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${esc(title)}</title><link rel="stylesheet" href="style.css"/></head><body>\n${toXhtml(html)}\n</body></html>`);
  await fsp.writeFile(out, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', mimeType: 'application/epub+zip' }));
}
async function readEpub(src) {
  const JSZip = require('jszip');
  const zip = await JSZip.loadAsync(await fsp.readFile(src));
  const container = await zip.file('META-INF/container.xml').async('string');
  const opfPath = /full-path="([^"]+)"/.exec(container)[1];
  const opf = await zip.file(opfPath).async('string');
  const baseDir = path.posix.dirname(opfPath);
  const items = {};
  for (const m of opf.matchAll(/<item\b[^>]*>/g)) {
    const id = /\bid="([^"]+)"/.exec(m[0]); const href = /\bhref="([^"]+)"/.exec(m[0]); const type = /media-type="([^"]+)"/.exec(m[0]);
    if (id && href) items[id[1]] = { href: decodeURIComponent(href[1]), type: type && type[1] };
  }
  let body = '';
  for (const m of opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)) {
    const it = items[m[1]]; if (!it) continue;
    const p = path.posix.normalize(path.posix.join(baseDir, it.href));
    const f = zip.file(p); if (!f) continue;
    let chunk = bodyOf(await f.async('string'));
    const dir = path.posix.dirname(p);
    const srcs = [...chunk.matchAll(/(<img\b[^>]*?\bsrc=")([^"]+)(")/gi)];
    for (const s of srcs) {
      if (/^data:|^https?:/.test(s[2])) continue;
      const imgFile = zip.file(path.posix.normalize(path.posix.join(dir, decodeURIComponent(s[2]))));
      if (!imgFile) continue;
      const e = path.extname(s[2]).slice(1).toLowerCase();
      const mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp' }[e] || 'application/octet-stream';
      chunk = chunk.replace(s[0], `${s[1]}data:${mime};base64,${await imgFile.async('base64')}${s[3]}`);
    }
    body += chunk + '\n';
  }
  return body;
}

// ---------- FB2 ----------
function htmlToFb2(html, title) {
  const bins = [];
  let s = bodyOf(html).replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<img\b[^>]*?\bsrc="data:(image\/[a-z+]+);base64,([^"]+)"[^>]*>/gi, (_, mime, b64) => { const id = 'img' + (bins.length + 1); bins.push({ id, mime, b64 }); return '\n@@IMG:' + id + '@@\n'; });
  s = s.replace(/<(b|strong)\b[^>]*>/gi, '[[S]]').replace(/<\/(b|strong)>/gi, '[[/S]]').replace(/<(i|em)\b[^>]*>/gi, '[[E]]').replace(/<\/(i|em)>/gi, '[[/E]]');
  s = s.replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, (_, t) => '\n@@H:' + t.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ') + '@@\n');
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<li[^>]*>/gi, '• ').replace(/<\/(p|div|li|tr|blockquote|pre|section|article|table|ul|ol)>/gi, '\n').replace(/<[^>]+>/g, '');
  const mark = (t) => {
    const bal = (a, b) => t.split(a).length === t.split(b).length;
    let x = esc(decodeEntities(t));
    x = bal('[[S]]', '[[/S]]') ? x.replace(/\[\[S\]\]/g, '<strong>').replace(/\[\[\/S\]\]/g, '</strong>') : x.replace(/\[\[\/?S\]\]/g, '');
    x = bal('[[E]]', '[[/E]]') ? x.replace(/\[\[E\]\]/g, '<emphasis>').replace(/\[\[\/E\]\]/g, '</emphasis>') : x.replace(/\[\[\/?E\]\]/g, '');
    return x;
  };
  const body = s.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => {
    let m;
    if ((m = /^@@H:(.*)@@$/.exec(l))) return '<subtitle>' + mark(m[1]) + '</subtitle>';
    if ((m = /^@@IMG:(.*)@@$/.exec(l))) return '<image l:href="#' + m[1] + '"/>';
    return '<p>' + mark(l) + '</p>';
  }).join('\n');
  const today = new Date().toISOString().slice(0, 10);
  return '<?xml version="1.0" encoding="utf-8"?>\n<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">\n<description>\n'
    + '<title-info><genre>nonfiction</genre><author><nickname>-</nickname></author><book-title>' + esc(title) + '</book-title><lang>und</lang></title-info>\n'
    + '<document-info><author><nickname>MYSTICA</nickname></author><program-used>MYSTICA</program-used><date value="' + today + '">' + today + '</date><id>' + require('crypto').randomUUID() + '</id><version>1.0</version></document-info>\n'
    + '</description>\n<body>\n<title><p>' + esc(title) + '</p></title>\n<section>\n' + (body || '<empty-line/>') + '\n</section>\n</body>\n'
    + bins.map((b) => '<binary id="' + b.id + '" content-type="' + b.mime + '">' + b.b64 + '</binary>').join('\n') + '\n</FictionBook>\n';
}
async function readFb2(src) {
  const xml = await readText(src);
  const bins = {};
  for (const m of xml.matchAll(/<binary\b([^>]*)>([\s\S]*?)<\/binary>/g)) {
    const id = /\bid="([^"]+)"/.exec(m[1]); const type = /content-type="([^"]+)"/.exec(m[1]);
    if (id) bins[id[1]] = 'data:' + (type ? type[1] : 'image/jpeg') + ';base64,' + m[2].replace(/\s+/g, '');
  }
  let b = (xml.match(/<body\b[^>]*>[\s\S]*?<\/body>/g) || []).join('\n');
  b = b.replace(/<image\b[^>]*?href="#([^"]+)"[^>]*\/?>(<\/image>)?/g, (_, id) => (bins[id] ? '<p><img src="' + bins[id] + '"/></p>' : ''));
  b = b.replace(/<title\b[^>]*>([\s\S]*?)<\/title>/g, (_, t) => '<h2>' + t.replace(/<\/p>\s*<p[^>]*>/g, ' — ').replace(/<\/?p[^>]*>/g, '') + '</h2>')
    .replace(/<subtitle\b[^>]*>/g, '<h3>').replace(/<\/subtitle>/g, '</h3>')
    .replace(/<emphasis>/g, '<em>').replace(/<\/emphasis>/g, '</em>').replace(/<empty-line\s*\/>/g, '<br>')
    .replace(/<(cite|epigraph)\b[^>]*>/g, '<blockquote>').replace(/<\/(cite|epigraph)>/g, '</blockquote>')
    .replace(/<v\b[^>]*>/g, '<p>').replace(/<\/v>/g, '</p>')
    .replace(/<\/?(body|section|poem|stanza|text-author|annotation|a|style|strikethrough|sub|sup|code)\b[^>]*>/g, '');
  return b;
}

// ---------- sorgente → HTML intermedio ----------
async function toHtml(src, ext, work, ctx) {
  const title = path.basename(src, path.extname(src));
  if (ext === 'txt') return wrapHtml(`<pre class="plain">${esc(await readText(src))}</pre>`, title);
  if (ext === 'md') { const { marked } = require('marked'); return wrapHtml(marked.parse(await readText(src), { gfm: true }), title); }
  if (ext === 'html') return readText(src);
  if (ext === 'epub') return wrapHtml(await readEpub(src), title);
  if (ext === 'fb2') return wrapHtml(await readFb2(src), title);
  if (CALIBRE_ONLY.includes(ext)) return wrapHtml(await readEpub(await tools.calibre(src, 'epub', work, ctx)), title);
  let docx = src;
  if (ext !== 'docx') docx = await lo(src, 'docx', work, ctx);
  const mammoth = require('mammoth');
  const r = await mammoth.convertToHtml({ buffer: await fsp.readFile(docx) });
  return wrapHtml(r.value, title);
}

async function htmlToDocx(html, out) {
  const mod = require('html-to-docx');
  const HTMLtoDOCX = mod.default || mod;
  const buf = await HTMLtoDOCX(`<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${bodyOf(html)}</body></html>`, null, { table: { row: { cantSplit: true } }, footer: false, pageNumber: false, font: 'Calibri' });
  await fsp.writeFile(out, Buffer.isBuffer(buf) ? buf : Buffer.from(await buf.arrayBuffer()));
}

async function renderPdfFromHtml(html, src, work, out, isUserHtml) {
  if (!htmlToPdfImpl) throw new Error('Motore PDF non disponibile');
  let page = html;
  if (isUserHtml && !/<base\b/i.test(page)) {
    const base = `<base href="${pathToFileURL(path.dirname(src) + path.sep).href}">`;
    page = /<head[^>]*>/i.test(page) ? page.replace(/<head[^>]*>/i, (m) => m + base) : base + page;
  }
  const stage = path.join(work, 'page.html');
  await fsp.writeFile(stage, page, 'utf8');
  await htmlToPdfImpl(stage, out);
}

// ---------- PDF (lettura) ----------
async function openPdf(src) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const root = path.dirname(require.resolve('pdfjs-dist/package.json'));
  const dir = (d) => path.join(root, d).split(path.sep).join('/') + '/';
  return pdfjs.getDocument({ data: new Uint8Array(await fsp.readFile(src)), standardFontDataUrl: dir('standard_fonts'), cMapUrl: dir('cmaps'), cMapPacked: true, wasmUrl: dir('wasm'), useSystemFonts: true, verbosity: 0 }).promise;
}
async function closePdf(doc) {
  try { if (typeof doc.destroy === "function") await doc.destroy(); else if (doc.loadingTask) await doc.loadingTask.destroy(); } catch { /* */ }
}
async function pdfPagesText(src) {
  const doc = await openPdf(src);
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    let text = ''; let lastY = null;
    for (const it of tc.items) {
      if (!('str' in it)) continue;
      const y = it.transform[5];
      if (lastY !== null && Math.abs(y - lastY) > (it.height || 10) * 1.6 && !text.endsWith('\n\n')) text = text.replace(/\n?$/, '\n\n');
      text += it.str + (it.hasEOL ? '\n' : '');
      lastY = y;
    }
    pages.push(text.trim());
  }
  await closePdf(doc);
  return pages;
}
async function pdfToImages(src, target, work, ctx) {
  const sharp = require('sharp');
  const { createCanvas } = require('@napi-rs/canvas');
  const doc = await openPdf(src);
  const outs = [];
  const digits = String(doc.numPages).length;
  for (let i = 1; i <= doc.numPages; i++) {
    if (ctx.signal && ctx.signal.aborted) { const e = new Error('CANCELLED'); e.code = 'CANCELLED'; throw e; }
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(200 / 72, 7000 / Math.max(base.width, base.height));
    const vp = page.getViewport({ scale });
    const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
    const c2d = canvas.getContext('2d');
    c2d.fillStyle = '#ffffff'; c2d.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: c2d, viewport: vp, canvas }).promise;
    const out = path.join(work, `page-${i}.${target}`);
    let s = sharp(canvas.toBuffer('image/png')).withMetadata({ density: Math.round(scale * 72) });
    if (target === 'jpg') s = s.jpeg({ quality: 95, chromaSubsampling: '4:4:4', mozjpeg: true });
    else if (target === 'png') s = s.png({ compressionLevel: 9 });
    else if (target === 'webp') s = s.webp({ lossless: true });
    else s = s.tiff({ compression: 'lzw' });
    await s.toFile(out);
    outs.push({ tmp: out, ext: target, page: String(i).padStart(digits, '0') });
    page.cleanup();
    if (ctx.onProgress) ctx.onProgress(i / doc.numPages);
  }
  await closePdf(doc);
  return outs;
}

// ---------- dati ----------
function parseCsv(text, delim) {
  const first = text.split(/\r?\n/, 1)[0] || '';
  const d = delim || ([';', '\t', ','].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0]);
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === d) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}
function toCsv(rows, d) {
  const q = (v) => { const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /["\r\n]/.test(s) || s.includes(d) ? `"${s.replace(/"/g, '""')}"` : s; };
  return rows.map((r) => r.map(q).join(d)).join('\r\n') + '\r\n';
}
async function loadData(src, ext) {
  const text = await readText(src);
  if (ext === 'json') return JSON.parse(text);
  if (ext === 'yaml') return require('js-yaml').load(text);
  const rows = parseCsv(text, ext === 'tsv' ? '\t' : null);
  const head = rows.shift() || [];
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
function tabular(data) {
  const arr = Array.isArray(data) ? data : [data];
  if (!arr.length || arr.some((r) => r === null || typeof r !== 'object' || Array.isArray(r))) { const e = new Error('NOT_TABULAR'); e.code = 'NOT_TABULAR'; throw e; }
  const head = [...new Set(arr.flatMap((r) => Object.keys(r)))];
  return [head, ...arr.map((r) => head.map((h) => r[h]))];
}

// ---------- pianificazione ----------
const need = (tool) => [{ id: 'need', fatal: true, params: { tool } }];

function planConvert({ ext, target, category }) {
  const LO = hasLO(); const CAL = !!tools.find('calibre');
  const img = PAGE_IMAGES.includes(target);
  if (category === 'sheet' || category === 'slides') {
    if (!LO) return need('libreoffice');
    if (target === 'csv') return [{ id: 'firstsheet' }];
    return img && target === 'jpg' ? [{ id: 'lossy' }] : [];
  }
  if (category === 'data') return ['xlsx', 'pdf'].includes(target) && !LO ? need('libreoffice') : [];
  if (category === 'pdf') {
    if (img) return target === 'jpg' ? [{ id: 'lossy' }] : [];
    if (CALIBRE_ONLY.includes(target) && !CAL) return need('calibre');
    if (LO_DOC_OUT.includes(target) && !LO) return need('libreoffice');
    return [{ id: target === 'docx' && LO ? 'pdfdocx' : 'pdftext' }];
  }
  const w = [];
  if ((CALIBRE_ONLY.includes(ext) || CALIBRE_ONLY.includes(target)) && !CAL) return need('calibre');
  if (category === 'word' && ext !== 'docx' && !LO) return need('libreoffice');
  if (LO_DOC_OUT.includes(target) && !LO) return need('libreoffice');
  if (img) {
    if (target === 'jpg') w.push({ id: 'lossy' });
    if (category === 'word' && !LO) w.push({ id: 'nolo' });
    return w;
  }
  if (category === 'word') {
    if (target === 'docx' || LO_DOC_OUT.includes(target)) return [];
    if (target === 'pdf') return LO ? [] : [{ id: 'nolo' }];
    return [{ id: target === 'txt' ? 'formatting' : 'layout' }];
  }
  if (target === 'txt' && ext !== 'md') w.push({ id: 'formatting' });
  else if ((ext === 'html' || category === 'ebook') && target !== 'txt') w.push({ id: 'layout' });
  return w;
}

/** Scrive un documento a partire dall'HTML intermedio. */
async function htmlTo(html, target, { title, src, ext, work, ctx, out }) {
  const done = [{ tmp: out, ext: target }];
  switch (target) {
    case 'pdf': await renderPdfFromHtml(html, src, work, out, ext === 'html'); break;
    case 'html': await fsp.writeFile(out, html, 'utf8'); break;
    case 'md': await fsp.writeFile(out, ext === 'txt' ? await readText(src) : htmlToMd(html), 'utf8'); break;
    case 'txt': await fsp.writeFile(out, htmlToText(html), 'utf8'); break;
    case 'epub': await writeEpub(html, title, out); break;
    case 'fb2': await fsp.writeFile(out, htmlToFb2(html, title), 'utf8'); break;
    case 'docx': await htmlToDocx(html, out); break;
    default: {
      if (LO_DOC_OUT.includes(target)) {
        const stage = path.join(work, 'stage.docx');
        await htmlToDocx(html, stage);
        return [{ tmp: await lo(stage, target, work, ctx), ext: target }];
      }
      if (CALIBRE_ONLY.includes(target)) {
        const stage = path.join(work, 'stage.epub');
        await writeEpub(html, title, stage);
        return [{ tmp: await tools.calibre(stage, target, work, ctx), ext: target }];
      }
      throw new Error(`Conversione non supportata: ${ext || ''} → ${target}`);
    }
  }
  return done;
}

/** Un'immagine incorporata in un documento / ebook (usato dal motore immagini). */
async function fromImage({ data, mime, width, height, title, target, work, ctx }) {
  const w = Math.min(width || 600, 600); const h = Math.round((height || w) * (w / (width || w)));
  const html = wrapHtml(`<p><img src="data:${mime};base64,${data.toString('base64')}" width="${w}" height="${h}" alt=""/></p>`, title);
  return htmlTo(html, target, { title, src: null, ext: 'image', work, ctx, out: path.join(work, `out.${target}`) });
}

async function convert({ src, ext, target, category, work, ctx }) {
  const out = path.join(work, `out.${target}`);
  const done = [{ tmp: out, ext: target }];
  const title = path.basename(src, path.extname(src));

  // Documento → immagini: passa da un PDF temporaneo, poi una immagine per pagina.
  if (PAGE_IMAGES.includes(target) && category !== 'pdf') {
    const pdf = path.join(work, 'pages.pdf');
    if (category === 'sheet' || category === 'slides' || (category === 'word' && hasLO())) await fsp.copyFile(await lo(src, 'pdf', work, ctx), pdf);
    else await renderPdfFromHtml(await toHtml(src, ext, work, ctx), src, work, pdf, ext === 'html');
    return pdfToImages(pdf, target, work, ctx);
  }

  if (category === 'sheet' || category === 'slides') return [{ tmp: await lo(src, target, work, ctx), ext: target }];

  if (category === 'data') {
    if (target === 'xlsx' || target === 'pdf') {
      let input = src;
      if (ext !== 'csv') { input = path.join(work, 'data.csv'); await fsp.writeFile(input, '﻿' + toCsv(tabular(await loadData(src, ext)), ','), 'utf8'); }
      return [{ tmp: await lo(input, target, work, ctx), ext: target }];
    }
    const data = await loadData(src, ext);
    if (target === 'json') await fsp.writeFile(out, JSON.stringify(data, null, 2) + '\n', 'utf8');
    else if (target === 'yaml') await fsp.writeFile(out, require('js-yaml').dump(data, { lineWidth: -1 }), 'utf8');
    else await fsp.writeFile(out, (target === 'csv' ? '﻿' : '') + toCsv(tabular(data), target === 'tsv' ? '\t' : ','), 'utf8');
    return done;
  }

  if (category === 'pdf') {
    if (PAGE_IMAGES.includes(target)) return pdfToImages(src, target, work, ctx);
    if (target === 'docx' && hasLO()) return [{ tmp: await lo(src, 'docx:MS Word 2007 XML', work, { ...ctx, infilter: 'writer_pdf_import' }), ext: 'docx' }];
    const pages = await pdfPagesText(src);
    if (!pages.join('').trim()) { const e = new Error('PDF_NO_TEXT'); e.code = 'PDF_NO_TEXT'; throw e; }
    if (target === 'txt') { await fsp.writeFile(out, pages.join('\n\n') + '\n', 'utf8'); return done; }
    if (target === 'md') { await fsp.writeFile(out, pages.join('\n\n---\n\n') + '\n', 'utf8'); return done; }
    const html = wrapHtml(pages.map((p) => `<section>${p.split(/\n{2,}/).map((b) => `<p>${esc(b).replace(/\n/g, '<br>')}</p>`).join('\n')}</section>`).join('\n<hr>\n'), title);
    return htmlTo(html, target, { title, src, ext: 'pdf', work, ctx, out });
  }

  // Famiglia documenti di testo ed ebook
  if (category === 'word' && hasLO() && ['pdf', 'docx', ...LO_DOC_OUT].includes(target)) {
    return [{ tmp: await lo(src, target, work, ctx), ext: target }]; // resa fedele
  }
  if (ext === 'epub' && CALIBRE_ONLY.includes(target)) return [{ tmp: await tools.calibre(src, target, work, ctx), ext: target }];
  if (ext === 'md' && target === 'txt') { await fsp.writeFile(out, htmlToText(await toHtml(src, ext, work, ctx)), 'utf8'); return done; }
  return htmlTo(await toHtml(src, ext, work, ctx), target, { title, src, ext, work, ctx, out });
}

module.exports = { setHtmlToPdf, planConvert, convert, fromImage, hasLO, libreOfficePath };
