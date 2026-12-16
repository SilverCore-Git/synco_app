#!/usr/bin/env node
// Prépare doc/ (documentation embarquée, lue par src/services/DocumentationService.ts) avant `vite` et
// `vite build`. La doc vit dans le dépôt synco_docs ; la version embarquée est figée par docs.lock.
//
//   1. SYNCO_DOCS_PATH=<synco_docs>/docs  copie la doc locale (dev), sans _meta/ ; doc/.version = « local ».
//      Si synco_docs est à côté (<path>/../scripts/lib/docs.mjs), le manifest est généré comme au pack.
//   2. doc/.version égal à la version de docs.lock  rien à faire.
//   3. Sinon  télécharge la release <version> de synco_docs, vérifie le sha256 de docs.lock (échec en cas
//      d'écart), vide doc/ et extrait l'archive (Node pur, sans le binaire tar).
//
//   --soft   (dev) un échec n'arrête pas : avertissement, et vite démarre avec la doc présente (ou sans doc).
//   SYNCO_DOCS_BASE_URL  remplace https://github.com/SilverCore-Git/synco_docs/releases/download (miroir, tests).
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseLock, readTarGz, releaseUrl, sha256 } from './lib/docsArchive.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOC = path.join(ROOT, 'doc');
const LOCK = path.join(ROOT, 'docs.lock');
const VERSION_FILE = path.join(DOC, '.version');
const soft = process.argv.includes('--soft');

const log = (msg) => console.error(`fetch-docs : ${msg}`);

function currentVersion() {
  try { return readFileSync(VERSION_FILE, 'utf8').trim(); } catch { return ''; }
}

async function copyLocal(src) {
  const from = path.resolve(src);
  if (!existsSync(from)) throw new Error(`SYNCO_DOCS_PATH introuvable : ${from}`);
  rmSync(DOC, { recursive: true, force: true });
  cpSync(from, DOC, {
    recursive: true,
    filter: (p) => {
      const rel = path.relative(from, p).split(path.sep).join('/');
      // Comme l'archive (synco_docs/scripts/pack.mjs) : ni _meta/, ni public/ (fichiers du site), ni fichiers cachés.
      return rel === '' || !(['_meta', 'public'].some((d) => rel === d || rel.startsWith(`${d}/`)) || rel.split('/').some((s) => s.startsWith('.')));
    },
  });
  const lib = path.join(from, '..', 'scripts', 'lib', 'docs.mjs');
  if (existsSync(lib)) {
    const { loadDocs, manifestEntry } = await import(pathToFileURL(lib).href);
    const manifest = { version: 'local', generatedAt: new Date().toISOString(), chapters: loadDocs(from).map(manifestEntry) };
    writeFileSync(path.join(DOC, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  } else {
    log('pas de scripts/ de synco_docs à côté : doc copiée sans manifest.json (titres dérivés des ids)');
  }
  writeFileSync(VERSION_FILE, 'local\n');
  log(`doc locale copiée depuis ${from}`);
}

async function download({ version, sha256: expected }) {
  const url = releaseUrl(version, process.env.SYNCO_DOCS_BASE_URL || undefined);
  log(`téléchargement de ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`téléchargement impossible (${res.status} ${res.statusText}) : ${url}`);
  const archive = Buffer.from(await res.arrayBuffer());
  const actual = sha256(archive);
  if (actual !== expected) {
    throw new Error(`sha256 différent de docs.lock pour ${version} : attendu ${expected}, reçu ${actual}`);
  }
  const entries = readTarGz(archive);
  if (!entries.some((e) => e.path === 'manifest.json')) log(`attention : ${version} ne contient pas de manifest.json`);
  rmSync(DOC, { recursive: true, force: true });
  for (const { path: rel, data } of entries) {
    const dest = path.join(DOC, ...rel.split('/'));
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, data);
  }
  writeFileSync(VERSION_FILE, `${version}\n`);
  log(`doc ${version} installée (${entries.length} fichiers, sha256 vérifié)`);
}

try {
  if (process.env.SYNCO_DOCS_PATH) {
    await copyLocal(process.env.SYNCO_DOCS_PATH);
  } else {
    const lock = parseLock(readFileSync(LOCK, 'utf8'));
    if (currentVersion() === lock.version) log(`doc ${lock.version} déjà en place`);
    else await download(lock);
  }
} catch (e) {
  if (!soft) {
    log(`échec : ${e.message}. Build arrêté.`);
    process.exit(1);
  }
  log(`avertissement : ${e.message}`);
  log(currentVersion() ? `on garde la doc présente (${currentVersion()})` : 'Synco AI démarrera sans documentation');
}
