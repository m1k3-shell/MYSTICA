'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { normExt, categoryOf, targetsFor } = require('./formats');
const safe = require('./safe');
const ff = require('./ffmpeg');
const image = require('./image');
const media = require('./media');
const docs = require('./docs');
const fonts = require('./fonts');
const tools = require('./tools');
const { GROUPS: SOCIAL_GROUPS } = require('./social');

const extOf = (file) => normExt(path.extname(file));
const isMedia = (c) => c === 'video' || c === 'audio';
const cancelled = () => { const e = new Error('CANCELLED'); e.code = 'CANCELLED'; return e; };

async function inspectOne(file) {
  const ext = extOf(file);
  const category = categoryOf(ext);
  let info = {};
  if (category === 'image') info = await image.quickInfo(file, ext);
  else if (isMedia(category)) info = await ff.probe(file);
  const st = await fsp.stat(file);
  const targets = targetsFor(ext, info);
  if (isMedia(category)) { // solo i formati che il motore di questa piattaforma sa scrivere
    targets.groups = targets.groups.map((g) => ({ id: g.id, items: g.items.filter((t) => ff.canWrite(t)) })).filter((g) => g.items.length);
    targets.main = targets.main.filter((t) => ff.canWrite(t));
  }
  return { path: file, name: path.basename(file), ext, category, size: st.size, info, targets };
}

/** Descrive i file selezionati e le azioni possibili (comuni a tutti). */
async function inspect(files) {
  const items = [];
  for (const f of files) {
    try { if ((await fsp.stat(f)).isFile()) items.push(await inspectOne(f)); } catch { /* ignorato */ }
  }
  if (!items.length) return null;
  const first = items[0].targets;
  const sameKind = items.every((i) => i.ext === items[0].ext);
  const sameCat = items.every((i) => i.category === items[0].category);
  let targets;
  if (items.length === 1) targets = first;
  else if (sameCat) {
    const every = (fn) => items.every((i) => fn(i.targets));
    targets = {
      ...first,
      main: first.main.filter((t) => every((x) => x.main.includes(t))),
      groups: first.groups.map((g) => ({ id: g.id, items: g.items.filter((t) => every((x) => x.groups.some((y) => y.id === g.id && y.items.includes(t)))) })).filter((g) => g.items.length),
      compress: first.compress && every((x) => !!x.compress) && sameKind ? first.compress : null,
      qualities: first.qualities ? first.qualities.filter((q) => every((x) => (x.qualities || []).includes(q))) : null,
    };
    if (!targets.compress) targets.main = targets.main.filter((t) => t !== 'compress');
  } else targets = { category: 'mixed', main: ['zip', 'plus'], groups: [], compress: null, social: false, zip: true, qualities: null };
  return { items, targets, social: targets.social ? SOCIAL_GROUPS : null, tools: { libreoffice: !!tools.find('libreoffice'), calibre: !!tools.find('calibre'), inkscape: !!tools.find('inkscape') } };
}

function engineFor(category) {
  if (category === 'image') return image;
  if (isMedia(category)) return media;
  if (category === 'font') return fonts;
  return docs;
}

/** Avvisi di qualità per un lavoro. Nessun file viene scritto. */
async function plan(job) {
  const seen = new Map();
  for (const file of job.files) {
    const ext = extOf(file); const category = categoryOf(ext);
    let list = [];
    if (job.action === 'zip') list = [];
    else if (job.action === 'social') list = await image.planSocial({ src: file, ext, preset: job.preset });
    else if (job.action === 'compress') list = engineFor(category).planCompress({ ext, level: job.level });
    else {
      const info = isMedia(category) ? await ff.probe(file) : {};
      list = await engineFor(category).planConvert({ src: file, ext, target: job.target, category, info, quality: job.quality });
    }
    for (const w of list) if (!seen.has(w.id)) seen.set(w.id, w);
  }
  return [...seen.values()];
}

async function zipFiles(files, work) {
  const yazl = require('yazl');
  const out = path.join(work, 'out.zip');
  const zip = new yazl.ZipFile();
  const used = new Set();
  for (const f of files) {
    let name = path.basename(f); let n = 2;
    while (used.has(name.toLowerCase())) name = `${path.basename(f, path.extname(f))} (${n++})${path.extname(f)}`;
    used.add(name.toLowerCase());
    zip.addFile(f, name, { compressionLevel: 9 });
  }
  await new Promise((resolve, reject) => {
    zip.outputStream.pipe(fs.createWriteStream(out)).on('close', resolve).on('error', reject);
    zip.end();
  });
  return out;
}

/**
 * Esegue il lavoro. Ritorna { outputs:[percorsi], skipped:[{file, reason}] }.
 * ctx: { onProgress({index,total,name,ratio}), signal }
 */
async function run(job, ctx = {}) {
  const outputs = []; const skipped = [];
  const total = job.files.length;

  if (job.action === 'zip') {
    const first = job.files[0];
    const base = total === 1 ? path.basename(first, path.extname(first)) : (path.basename(path.dirname(first)) || 'Archivio');
    const before = await Promise.all(job.files.map((f) => safe.fingerprint(f)));
    const work = await safe.makeWorkDir();
    try { outputs.push(await safe.publish(await zipFiles(job.files, work), path.dirname(first), base, 'zip')); }
    finally { await safe.removeDir(work); }
    const after = await Promise.all(job.files.map((f) => safe.fingerprint(f)));
    if (before.some((b, i) => !safe.sameFingerprint(b, after[i]))) { const e = new Error('ORIGINAL_CHANGED'); e.code = 'ORIGINAL_CHANGED'; throw e; }
    return { outputs, skipped };
  }

  for (let index = 0; index < total; index++) {
    const file = job.files[index];
    const ext = extOf(file); const category = categoryOf(ext);
    const dir = path.dirname(file); const base = path.basename(file, path.extname(file));
    const report = (ratio) => ctx.onProgress && ctx.onProgress({ index, total, name: path.basename(file), ratio });
    report(0);
    const srcSize = (await fsp.stat(file)).size;
    await safe.guarded(file, async (work) => {
      const c = { onProgress: report, signal: ctx.signal };
      let res;
      if (job.action === 'social') res = await image.social({ src: file, ext, preset: job.preset, work });
      else {
        const info = isMedia(category) ? await ff.probe(file) : {};
        const args = { src: file, ext, category, info, work, ctx: c, target: job.target, quality: job.quality, level: job.level };
        res = job.action === 'compress' ? await engineFor(category).compress(args) : await engineFor(category).convert(args);
      }
      if (ctx.signal && ctx.signal.aborted) throw cancelled();
      if (res.length === 1 && res[0].mustShrink && (await fsp.stat(res[0].tmp)).size >= srcSize) {
        skipped.push({ file, reason: 'nogain' });
        return [];
      }
      const pub = [];
      if (res.length > 1) {
        const folder = await safe.publishDir(dir, `${base} (${res[0].ext.toUpperCase()})`);
        for (const r of res) pub.push(await safe.publish(r.tmp, folder, `${base}-${r.page}`, r.ext));
        outputs.push(folder);
      } else {
        for (const r of res) { const p = await safe.publish(r.tmp, dir, base + (r.suffix || ''), r.ext); pub.push(p); outputs.push(p); }
      }
      return pub;
    });
    report(1);
  }
  return { outputs, skipped };
}

function setHtmlToPdf(fn) { docs.setHtmlToPdf(fn); image.setHtmlToPdf(fn); }

module.exports = { inspect, plan, run, setHtmlToPdf, hasLO: docs.hasLO, SOCIAL_GROUPS, toolUrls: tools.URLS };
