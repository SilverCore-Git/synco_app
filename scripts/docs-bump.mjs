#!/usr/bin/env node
// bun run docs:bump [vX.Y.Z] : fait pointer docs.lock vers une release de synco_docs.
// Sans version : la dernière release publiée (API GitHub, sans authentification). L'archive est téléchargée pour
// calculer son sha256 et vérifiée contre le .sha256 publié à côté. On commite ensuite docs.lock dans une PR.
//   SYNCO_DOCS_BASE_URL  comme pour fetch-docs.mjs (miroir, tests) ; la version doit alors être donnée.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARCHIVE_NAME, DOCS_REPO, formatLock, readTarGz, releaseUrl, sha256 } from './lib/docsArchive.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCK = path.join(ROOT, 'docs.lock');

async function latestVersion() {
  const res = await fetch(`https://api.github.com/repos/${DOCS_REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'synco-docs-bump' },
  });
  if (!res.ok) throw new Error(`dernière release introuvable (${res.status}) : préciser la version, ex. bun run docs:bump v1.0.0`);
  return (await res.json()).tag_name;
}

try {
  const requested = process.argv[2];
  if (requested && !/^v\d+\.\d+\.\d+$/.test(requested)) throw new Error(`version invalide « ${requested} » (attendu vX.Y.Z)`);
  const version = requested || (await latestVersion());
  const base = process.env.SYNCO_DOCS_BASE_URL || undefined;

  const res = await fetch(releaseUrl(version, base));
  if (!res.ok) throw new Error(`archive ${version} introuvable (${res.status})`);
  const archive = Buffer.from(await res.arrayBuffer());
  const hash = sha256(archive);

  const published = await fetch(`${releaseUrl(version, base)}.sha256`);
  if (published.ok) {
    const expected = (await published.text()).trim().split(/\s+/)[0];
    if (expected !== hash) throw new Error(`le ${ARCHIVE_NAME}.sha256 publié (${expected}) ne correspond pas à l'archive (${hash})`);
  } else {
    console.error(`docs:bump : pas de ${ARCHIVE_NAME}.sha256 publié pour ${version}, sha256 calculé seulement`);
  }
  const manifest = readTarGz(archive).find((e) => e.path === 'manifest.json');
  if (!manifest) console.error(`docs:bump : attention, ${version} ne contient pas de manifest.json`);

  let previous = '';
  try { previous = JSON.parse(readFileSync(LOCK, 'utf8')).version; } catch { /* premier lock */ }
  writeFileSync(LOCK, formatLock(version, hash));
  console.log(`docs.lock : ${previous || '(aucune)'} → ${version} (sha256 ${hash})`);
} catch (e) {
  console.error(`docs:bump : ${e.message}`);
  process.exit(1);
}
