#!/usr/bin/env node
// Télécharge les vecteurs NIST ACVP figés par tests/vectors/acvp.lock.json dans tests/vectors/acvp/
// (hors git, 6 Mo une fois filtrés côté test) et vérifie leur SHA-256. Rien n'est retéléchargé si le
// fichier présent a la bonne empreinte. Un écart d'empreinte est une erreur (fichier non écrit).
//
//   node scripts/fetch-acvp.mjs        puis    bun test src/assets/utils/pqAcvp.test.ts
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCK = JSON.parse(readFileSync(path.join(ROOT, 'tests/vectors/acvp.lock.json'), 'utf8'));
const DIR = path.join(ROOT, 'tests/vectors/acvp');
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

mkdirSync(DIR, { recursive: true });
let failed = false;
for (const [name, expected] of Object.entries(LOCK.files)) {
  const file = path.join(DIR, `${name}.json`);
  if (existsSync(file) && sha256(readFileSync(file)) === expected) continue;
  const url = LOCK.source.replace('{commit}', LOCK.commit).replace('{name}', name);
  const res = await fetch(url);
  if (!res.ok) { console.error(`fetch-acvp : ${name} : HTTP ${res.status}`); failed = true; continue; }
  const buf = Buffer.from(await res.arrayBuffer());
  const got = sha256(buf);
  if (got !== expected) { console.error(`fetch-acvp : ${name} : empreinte ${got} ≠ ${expected}`); failed = true; continue; }
  writeFileSync(file, buf);
  console.error(`fetch-acvp : ${name} OK`);
}
process.exit(failed ? 1 : 0);
