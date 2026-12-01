'use strict';
/**
 * Protezione del file originale.
 *
 * Regole, applicate a OGNI conversione:
 *  1. L'originale viene aperto solo in lettura e non è mai passato a un motore come destinazione.
 *  2. Il risultato viene scritto in una cartella temporanea privata, mai accanto all'originale.
 *  3. Il file finito viene pubblicato nella cartella dell'originale con creazione ESCLUSIVA:
 *     se il nome esiste già (originale compreso) si passa a "nome (2).ext" — nessuna sovrascrittura.
 *  4. Prima e dopo la conversione si confronta l'impronta dell'originale (dimensione, data,
 *     SHA-256): se differisce l'operazione viene segnalata come errore.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const HASH_LIMIT = 256 * 1024 * 1024;

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file, { flags: 'r' }).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

async function fingerprint(file) {
  const st = await fsp.stat(file);
  return { size: st.size, mtimeMs: st.mtimeMs, hash: st.size <= HASH_LIMIT ? await hashFile(file) : null };
}

function sameFingerprint(a, b) {
  return a.size === b.size && a.mtimeMs === b.mtimeMs && a.hash === b.hash;
}

async function makeWorkDir() {
  return fsp.mkdtemp(path.join(os.tmpdir(), 'mystica-'));
}

async function removeDir(dir) {
  try { await fsp.rm(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* best effort */ }
}

function samePath(a, b) {
  const n = (p) => path.resolve(p).normalize('NFC');
  return process.platform === 'linux' ? n(a) === n(b) : n(a).toLowerCase() === n(b).toLowerCase();
}

/** Pubblica `tmp` in `dir` come `base.ext` senza mai sovrascrivere nulla. Ritorna il percorso finale. */
async function publish(tmp, dir, base, ext) {
  for (let n = 1; n < 10000; n++) {
    const name = n === 1 ? `${base}.${ext}` : `${base} (${n}).${ext}`;
    const dest = path.join(dir, name);
    try {
      // COPYFILE_EXCL: fallisce se la destinazione esiste → impossibile toccare un file esistente.
      await fsp.copyFile(tmp, dest, fs.constants.COPYFILE_EXCL);
      await fsp.unlink(tmp).catch(() => {});
      return dest;
    } catch (err) {
      if (err.code === 'EEXIST') continue;
      throw err;
    }
  }
  throw new Error('Impossibile trovare un nome libero per il file convertito');
}

/** Crea una sottocartella nuova (mai esistente) per risultati multipli. */
async function publishDir(dir, base) {
  for (let n = 1; n < 10000; n++) {
    const dest = path.join(dir, n === 1 ? base : `${base} (${n})`);
    try { await fsp.mkdir(dest); return dest; } catch (err) { if (err.code !== 'EEXIST') throw err; }
  }
  throw new Error('Impossibile creare la cartella di destinazione');
}

/**
 * Esegue `fn(workDir)` garantendo che `source` resti identico.
 * `fn` deve restituire l'elenco dei file pubblicati.
 */
async function guarded(source, fn) {
  const before = await fingerprint(source);
  const work = await makeWorkDir();
  let outputs = [];
  try {
    outputs = await fn(work);
    for (const o of outputs) if (samePath(o, source)) throw new Error('Violazione di sicurezza: la destinazione coincide con l\'originale');
  } finally {
    await removeDir(work);
  }
  const after = await fingerprint(source);
  if (!sameFingerprint(before, after)) {
    const e = new Error('ORIGINAL_CHANGED');
    e.code = 'ORIGINAL_CHANGED';
    throw e;
  }
  return outputs;
}

module.exports = { fingerprint, sameFingerprint, guarded, publish, publishDir, makeWorkDir, removeDir, samePath, hashFile };
