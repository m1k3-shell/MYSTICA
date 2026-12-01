'use strict';
/* Interfaccia di MYSTICA: menù circolare, pannello «+», avvisi, avanzamento. */
const api = window.mystica;
const stage = document.getElementById('stage');
const SVG = 'http://www.w3.org/2000/svg';
const VIDEO_FORMATS = ['mp4', 'mov', 'webm', 'mkv', 'gif', 'avi', 'wmv', 'flv', 'm4v', 'ogv', 'mpg', '3gp', 'ts', 'm2ts', 'vob', 'asf', 'f4v'];
const TOOL_NAMES = { libreoffice: 'LibreOffice', calibre: 'Calibre', inkscape: 'Inkscape' };

let S = null;        // sessione: { items, targets, social, t }
let view = 'none';   // radial | quality | panel | warn | busy | done
let quality = 'original';

// ---------- utilità ----------
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') el.className = v; else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid);
  return el;
}
function s(tag, attrs, ...kids) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  for (const kid of kids.flat()) if (kid != null) el.append(kid);
  return el;
}
const t = (k, params) => String((S && S.t[k]) || k).replace(/\{(\w+)\}/g, (m, p) => (params && p in params ? params[p] : m));
const show = (el, name) => { view = name; api.fit(name === 'panel'); stage.replaceChildren(el); };
function size(n) { if (n < 1024) return `${n} B`; const u = ['KB', 'MB', 'GB', 'TB']; let i = -1; do { n /= 1024; i++; } while (n >= 1024 && i < 3); return `${n >= 100 ? Math.round(n) : n.toFixed(1)} ${u[i]}`; }
const qLabel = (q) => (q === 'original' ? t('qOriginal') : `${q}p`);
function fileTitle() { return S.items.length === 1 ? S.items[0].name : t('files', { n: S.items.length }); }
function fileMeta() {
  const it = S.items[0]; const total = S.items.reduce((a, b) => a + b.size, 0);
  const dims = S.items.length === 1 && it.info && it.info.width ? `${it.info.width}×${it.info.height} · ` : '';
  return dims + size(total);
}
function extBadge() { const e = new Set(S.items.map((i) => i.ext)); return e.size === 1 ? [...e][0].toUpperCase() || 'FILE' : '•••'; }

// ---------- menù circolare ----------
const polar = (r, deg) => { const a = (deg - 90) * Math.PI / 180; return [230 + r * Math.cos(a), 230 + r * Math.sin(a)]; };
function wedgePath(r1, r2, a1, a2) {
  const [x1, y1] = polar(r2, a1); const [x2, y2] = polar(r2, a2); const [x3, y3] = polar(r1, a2); const [x4, y4] = polar(r1, a1);
  const big = a2 - a1 > 180 ? 1 : 0;
  return `M${x1} ${y1}A${r2} ${r2} 0 ${big} 1 ${x2} ${y2}L${x3} ${y3}A${r1} ${r1} 0 ${big} 0 ${x4} ${y4}Z`;
}
const GLYPHS = {
  plus: 'M-9 0H9M0 -9V9',
  compress: 'M-10 -10L-3 -3M-3 -9V-3H-9M10 10L3 3M3 9V3H9',
  social: 'M-7 5a4 4 0 1 1 0.1 0M7 -3a3.4 3.4 0 1 1 0.1 0M7 9a3.4 3.4 0 1 1 0.1 0M-3.5 -1L4 -5M-3.5 3L4 7',
  back: 'M4 -8L-4 0L4 8',
};
function defs() {
  return s('defs', {},
    s('linearGradient', { id: 'hot', x1: 0, y1: 0, x2: 1, y2: 1 }, s('stop', { offset: 0, 'stop-color': '#00DDE8' }), s('stop', { offset: 1, 'stop-color': '#00DDE8' })),
    s('linearGradient', { id: 'prog', x1: 0, y1: 0, x2: 1, y2: 1 }, s('stop', { offset: 0, 'stop-color': '#00DDE8' }), s('stop', { offset: 1, 'stop-color': '#00DDE8' })));
}
/** items: [{ label, glyph?, special?, onPick }] — hub: elemento centrale */
function radial(items, hub, extra) {
  const n = items.length; const step = 360 / n; const gap = n === 1 ? 0 : 3.2;
  const svg = s('svg', { viewBox: '0 0 460 460', width: 460, height: 460 }, defs());
  items.forEach((it, i) => {
    const a1 = i * step - step / 2 + gap / 2; const a2 = (i + 1) * step - step / 2 - gap / 2;
    const [tx, ty] = polar(158, i * step);
    const g = s('g', { class: 'wedge' + (it.special ? ' special' : ''), tabindex: 0, role: 'button', 'aria-label': it.label });
    g.style.setProperty('--i', i);
    g.append(s('path', { d: n === 1 ? wedgePath(100, 216, 0.01, 359.99) : wedgePath(100, 216, a1, a2) }));
    if (it.glyph) {
      g.append(s('path', { class: 'glyph', d: GLYPHS[it.glyph], transform: `translate(${tx} ${ty - (it.label ? 9 : 0)})` }));
      if (it.label) { const tx2 = s('text', { class: 'small', x: tx, y: ty + 15 }); tx2.textContent = it.label; g.append(tx2); }
    } else { const txt = s('text', { x: tx, y: ty }); txt.textContent = it.label; g.append(txt); }
    const pick = (e) => { e.stopPropagation(); it.onPick(); };
    g.addEventListener('click', pick);
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') pick(e); });
    svg.append(g);
  });
  return h('div', { class: 'radial', onclick: (e) => e.stopPropagation() }, svg, hub, extra);
}
function fileHub() {
  return h('div', { class: 'hub' }, h('span', { class: 'ext', text: extBadge() }), h('span', { class: 'name', text: fileTitle() }), h('span', { class: 'meta', text: fileMeta() }));
}

function pickTarget(target) {
  const q = S.targets.qualities;
  if (S.targets.category === 'video' && VIDEO_FORMATS.includes(target) && q && q.length > 1) return showQuality(target);
  start({ action: 'convert', target, quality: 'original' });
}

function showRadial() {
  quality = 'original';
  const items = S.targets.main.map((id) => {
    if (id === 'plus') return { label: '', glyph: 'plus', special: true, onPick: showPanel };
    if (id === 'compress') return { label: t('compress'), glyph: 'compress', special: true, onPick: () => showLevels() };
    if (id === 'social') return { label: t('social'), glyph: 'social', special: true, onPick: () => showPanel('social') };
    if (id === 'zip') return { label: 'ZIP', onPick: () => start({ action: 'zip' }) };
    return { label: id.toUpperCase(), onPick: () => pickTarget(id) };
  });
  const kofi = h('button', { class: 'kofi', title: t('supportTip'), onclick: (e) => { e.stopPropagation(); api.support(); } }, h('span', { class: 'heart', text: '♥' }), t('support'));
  show(radial(items, fileHub(), kofi), 'radial');
}

function backHub(title, sub) {
  return h('div', { class: 'hub back', onclick: (e) => { e.stopPropagation(); showRadial(); }, title: t('back') },
    h('span', { class: 'ext', text: title }), h('span', { class: 'name', text: sub }), h('span', { class: 'meta', text: '‹ ' + t('back') }));
}
function showQuality(target) {
  const items = S.targets.qualities.map((q) => ({ label: qLabel(q), onPick: () => start({ action: 'convert', target, quality: String(q) }) }));
  show(radial(items, backHub(target.toUpperCase(), t('chooseQuality'))), 'quality');
}
function showLevels() {
  const items = S.targets.compress.map((lv) => ({ label: t('lv_' + lv), onPick: () => start({ action: 'compress', level: lv }) }));
  show(radial(items, backHub(extBadge(), t('compress'))), 'quality');
}

// ---------- pannello «+» ----------
function showPanel(focus) {
  const T = S.targets; const secs = [];
  const sec = (title, ...kids) => h('div', { class: 'sec' }, h('h3', { text: title }), ...kids);
  const chip = (label, sub, fn, on) => h('button', { class: 'chip' + (on ? ' on' : ''), onclick: (e) => { e.stopPropagation(); fn(); } }, label, sub ? h('small', { text: sub }) : null);

  if (T.category === 'video' && T.qualities && T.qualities.length > 1) {
    secs.push(sec(t('chooseQuality'), h('div', { class: 'chips' }, T.qualities.map((q) => chip(qLabel(q), null, () => { quality = String(q); showPanel(); }, String(q) === String(quality))))));
  }
  for (const g of T.groups) {
    secs.push(sec(t('g_' + g.id), h('div', { class: 'chips' + (g.items.length > 14 ? ' dense' : '') }, g.items.map((f) => chip(f.toUpperCase(), null, () => start({ action: 'convert', target: f, quality: T.category === 'video' && VIDEO_FORMATS.includes(f) ? quality : 'original' }))))));
  }
  if (T.compress) secs.push(sec(t('compress'), h('div', { class: 'chips' }, T.compress.map((lv) => chip(t('lv_' + lv), t('lvd_' + lv), () => start({ action: 'compress', level: lv }))))));
  let socialSec = null;
  if (S.social) {
    socialSec = sec(t('social'), S.social.map((net) => h('div', { class: 'net' }, h('div', { class: 'label', text: net.name }),
      h('div', { class: 'chips' }, net.items.map((p) => chip(t('k_' + p.kind), `${p.w}×${p.h}`, () => start({ action: 'social', preset: p.id })))))));
    if (focus === 'social') secs.unshift(socialSec); else secs.push(socialSec);
  }
  if (T.zip) secs.push(sec(t('g_archive'), h('div', { class: 'chips' }, chip('ZIP', null, () => start({ action: 'zip' })))));

  const panel = h('div', { class: 'panel', onclick: (e) => e.stopPropagation() },
    h('header', {}, h('span', { class: 'ext', text: extBadge() }), h('span', { class: 'title', text: fileTitle() + '  ·  ' + fileMeta() }),
      h('button', { class: 'btn', text: '‹ ' + t('back'), onclick: (e) => { e.stopPropagation(); showRadial(); } })),
    h('div', { class: 'scroll' }, secs));
  panel.querySelector('.btn').style.flex = '0 0 auto';
  show(panel, 'panel');
}

// ---------- avvisi, avanzamento, esito ----------
function card(...kids) { return h('div', { class: 'card', onclick: (e) => e.stopPropagation() }, ...kids); }

async function start(job) {
  const plan = await api.plan(job);
  if (plan.error) return showResult({ ok: false, message: plan.error.message });
  const warns = plan.warnings || [];
  const fatal = warns.find((w) => w.fatal);
  if (fatal && fatal.id === 'need') return showNeed(fatal.params.tool);
  if (fatal) return showResult({ ok: false, message: t('w_' + fatal.id) });
  if (!warns.length) return run(job);

  const box = h('input', { type: 'checkbox' });
  show(card(
    h('h2', { text: t('warnTitle') }), h('p', { text: t('warnIntro') }),
    h('ul', {}, warns.map((w) => h('li', { text: t('w_' + w.id, w.id === 'compress' ? { level: t('lv_' + w.params.level) } : w.params) }))),
    h('label', { class: 'check' }, box, h('span', { text: t('dontAsk') })),
    h('div', { class: 'row' },
      h('button', { class: 'btn', text: t('decline'), onclick: () => showRadial() }),
      h('button', { class: 'btn primary', text: t('accept'), onclick: () => { if (box.checked) api.mute(warns.map((w) => w.id)); run(job); } }))), 'warn');
}

function ringEl(cls) {
  const C = 2 * Math.PI * 58;
  const bar = s('circle', { class: 'bar', cx: 66, cy: 66, r: 58, 'stroke-dasharray': C, 'stroke-dashoffset': C });
  const pct = h('div', { class: 'pct', text: '0%' });
  const el = h('div', { class: 'ring ' + (cls || '') }, s('svg', { width: 132, height: 132, viewBox: '0 0 132 132' }, defs(), s('circle', { class: 'track', cx: 66, cy: 66, r: 58 }), bar), pct);
  return { el, set: (r) => { bar.setAttribute('stroke-dashoffset', C * (1 - r)); pct.textContent = Math.round(r * 100) + '%'; }, C, bar, pct };
}

let progress = null;
async function run(job) {
  const ring = ringEl();
  const label = h('div', { class: 'fname', text: fileTitle() });
  const c = card(h('div', { class: 'center' }, ring.el, h('h2', { text: t(job.action === 'compress' ? 'compressing' : 'converting') }), label,
    h('div', { class: 'row' }, h('button', { class: 'btn', text: t('cancel'), onclick: () => api.cancel() }))));
  c.addEventListener('mouseenter', () => api.hover(true));
  c.addEventListener('mouseleave', () => api.hover(false));
  progress = (p) => { ring.set((p.index + p.ratio) / p.total); label.textContent = p.total > 1 ? `${p.name}  (${p.index + 1}/${p.total})` : p.name; };
  show(c, 'busy');
  const res = await api.run(job);
  progress = null;
  showResult(res);
}

function showResult(res) {
  const ok = res.ok && res.outputs && res.outputs.length > 0;
  const nogain = res.ok && !ok;
  const ring = ringEl(ok ? 'ok' : 'bad'); ring.bar.setAttribute('stroke-dashoffset', 0); ring.pct.remove();
  ring.el.append(h('div', { class: 'mark' }, s('svg', { viewBox: '0 0 54 54' }, s('path', { d: ok ? 'M12 28L23 39L43 16' : nogain ? 'M14 27H40' : 'M16 16L38 38M38 16L16 38' }))));
  const kids = [ring.el];
  if (ok) {
    const out = res.outputs[0];
    const name = out.split(/[\\/]/).pop() + (res.outputs.length > 1 ? `  +${res.outputs.length - 1}` : '');
    kids.push(h('h2', { text: t('done') }), h('div', { class: 'fname', text: name }), h('p', { text: t('doneSub') }));
    if (res.skipped && res.skipped.length) kids.push(h('p', { text: t('nogain') }));
    kids.push(h('div', { class: 'row' }, h('button', { class: 'btn', text: t('showInFolder'), onclick: (e) => { e.stopPropagation(); api.reveal(out); } })));
  } else if (nogain) kids.push(h('h2', { text: t('compress') }), h('p', { text: t('nogain') }));
  else kids.push(h('h2', { text: res.code === 'CANCELLED' ? t('cancelled') : t('error') }), res.code === 'CANCELLED' ? null : h('p', { text: res.message || '' }), h('p', { text: t('errorSafe') }));
  kids.push(h('div', { class: 'hint', text: t('doneHint') }));
  const c = h('div', { class: 'card' }, h('div', { class: 'center' }, kids)); // nessuno stopPropagation: un clic ovunque chiude
  show(c, 'done');
}

function showNeed(tool) {
  const name = TOOL_NAMES[tool] || tool;
  show(card(h('h2', { text: t('needTitle', { tool: name }) }), h('p', { text: t('need_' + tool) }),
    h('div', { class: 'row' }, h('button', { class: 'btn', text: t('back'), onclick: () => showRadial() }), h('button', { class: 'btn primary', text: t('getTool', { tool: name }), onclick: () => api.tool(tool) }))), 'warn');
}

// ---------- eventi globali ----------
document.addEventListener('click', () => { if (view !== 'busy' && view !== 'none') api.close(); });
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (view === 'busy') api.cancel();
  else if (view === 'radial' || view === 'done') api.close();
  else showRadial();
});
api.onOpen((data) => { S = data; showRadial(); });
api.onReset(() => { view = 'none'; stage.replaceChildren(); S = null; });
api.onProgress((p) => { if (progress) progress(p); });
