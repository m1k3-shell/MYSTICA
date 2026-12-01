'use strict';
// Genera l'icona di MYSTICA (build/icon.svg → PNG, ICO e icone della barra di sistema).
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const S = 1024; const C = S / 2;
const pt = (r, deg) => { const a = (deg - 90) * Math.PI / 180; return [C + r * Math.cos(a), C + r * Math.sin(a)]; };
function wedge(r1, r2, a1, a2) {
  const [x1, y1] = pt(r2, a1); const [x2, y2] = pt(r2, a2); const [x3, y3] = pt(r1, a2); const [x4, y4] = pt(r1, a1);
  return `M${x1.toFixed(1)} ${y1.toFixed(1)}A${r2} ${r2} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}L${x3.toFixed(1)} ${y3.toFixed(1)}A${r1} ${r1} 0 0 0 ${x4.toFixed(1)} ${y4.toFixed(1)}Z`;
}
const N = 8; const GAP = 5;
let wedges = '';
for (let i = 0; i < N; i++) {
  const a1 = i * 360 / N + GAP / 2 - 360 / N / 2; const a2 = (i + 1) * 360 / N - GAP / 2 - 360 / N / 2;
  const hot = i === 1;
  wedges += `<path d="${wedge(215, 365, a1, a2)}" fill="${hot ? 'url(#hot)' : 'url(#glass)'}" stroke="${hot ? '#C8FF1A' : 'rgba(58,31,53,.0)'}" stroke-width="${hot ? 5 : 3}" ${hot ? 'filter="url(#glow)"' : ''}/>`;
}
// stella a quattro punte al centro
const star = (r, k) => { let d = ''; for (let i = 0; i < 8; i++) { const [x, y] = pt(i % 2 ? r * k : r, i * 45); d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; } return d + 'Z'; };

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4e2c47"/><stop offset=".5" stop-color="#3A1F35"/><stop offset="1" stop-color="#2b1627"/></linearGradient>
  <radialGradient id="aura" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#C8FF1A" stop-opacity=".16"/><stop offset="1" stop-color="#C8FF1A" stop-opacity="0"/></radialGradient>
  <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#EEE4D1" stop-opacity=".95"/><stop offset="1" stop-color="#EEE4D1" stop-opacity=".78"/></linearGradient>
  <linearGradient id="hot" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#C8FF1A"/><stop offset="1" stop-color="#C8FF1A"/></linearGradient>
  <linearGradient id="star" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#C8FF1A"/><stop offset="1" stop-color="#C8FF1A"/></linearGradient>
  <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="12" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>
<rect x="40" y="40" width="944" height="944" rx="216" fill="url(#bg)"/>
<rect x="43" y="43" width="938" height="938" rx="213" fill="none" stroke="rgba(238,228,209,.22)" stroke-width="6"/>
<circle cx="${C}" cy="${C}" r="440" fill="url(#aura)"/>
${wedges}
<path d="${star(150, 0.3)}" fill="url(#star)" filter="url(#soft)"/>
</svg>`;

(async () => {
  const root = path.join(__dirname, '..');
  fs.mkdirSync(path.join(root, 'build'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src', 'assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'build', 'icon.svg'), svg);
  const base = await sharp(Buffer.from(svg), { density: 144 }).resize(1024, 1024).png().toBuffer();
  fs.writeFileSync(path.join(root, 'build', 'icon.png'), base);
  const sizes = [256, 128, 64, 48, 32, 24, 16];
  const pngs = [];
  for (const size of sizes) pngs.push({ size, data: await sharp(base).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer() });
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  let off = header.length;
  pngs.forEach(({ size, data }, i) => {
    const o = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, o); header.writeUInt8(size >= 256 ? 0 : size, o + 1);
    header.writeUInt16LE(1, o + 4); header.writeUInt16LE(32, o + 6); header.writeUInt32LE(data.length, o + 8); header.writeUInt32LE(off, o + 12);
    off += data.length;
  });
  fs.writeFileSync(path.join(root, 'build', 'icon.ico'), Buffer.concat([header, ...pngs.map((p) => p.data)]));
  for (const [name, size] of [['tray.png', 16], ['tray@2x.png', 32], ['icon-256.png', 256]]) {
    fs.writeFileSync(path.join(root, 'src', 'assets', name), await sharp(base).resize(size, size).png().toBuffer());
  }
  console.log('Icone generate in build/ e src/assets/');
})();
