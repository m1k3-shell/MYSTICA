'use strict';
// Conversione di font: TTF, OTF (lettura), WOFF, WOFF2, EOT, SVG.
const fsp = require('fs').promises;
const path = require('path');

let woff2Ready = null;
async function core() {
  const fe = require('fonteditor-core');
  if (!woff2Ready) woff2Ready = fe.woff2.init().catch(() => null);
  await woff2Ready;
  return fe;
}

function planConvert({ ext }) {
  return ext === 'otf' ? [{ id: 'fontcurves' }] : [];
}

async function convert({ src, ext, target, work }) {
  const fe = await core();
  const buf = await fsp.readFile(src);
  const font = fe.Font.create(buf, { type: ext, hinting: true, kerning: true, compound2simple: false });
  const size = (d) => (d ? (typeof d === 'string' ? d.length : d.byteLength || d.length || 0) : 0);
  let data = null;
  // Si prova prima a conservare hinting e kerning; se il formato non li regge si scrive il font essenziale.
  for (const opts of [{ hinting: true, kerning: true }, { kerning: true }, {}]) {
    try { data = font.write({ type: target, ...opts }); } catch { data = null; }
    if (size(data)) break;
  }
  if (!size(data)) throw new Error('Font non convertibile in ' + target);
  const out = path.join(work, `out.${target}`);
  await fsp.writeFile(out, typeof data === 'string' ? data : Buffer.from(data));
  return [{ tmp: out, ext: target }];
}

module.exports = { planConvert, convert };
