// Archive de la doc publiée par synco_docs (synco-docs.tar.gz) : lecture tar.gz en Node pur, sans dépendre du
// binaire `tar` de la machine (GNU, bsdtar de macOS/Windows, BusyBox d'Alpine). Format ustar POSIX écrit par
// synco_docs/scripts/lib/tar.mjs. Logique pure : testée par docsArchive.test.mjs.
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

const BLOCK = 512;

export const DOCS_REPO = 'SilverCore-Git/synco_docs';
export const ARCHIVE_NAME = 'synco-docs.tar.gz';
const VERSION_RE = /^v\d+\.\d+\.\d+$/;
const SHA_RE = /^[0-9a-f]{64}$/;

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

export function releaseUrl(version, base = `https://github.com/${DOCS_REPO}/releases/download`) {
  return `${base.replace(/\/+$/, '')}/${version}/${ARCHIVE_NAME}`;
}

/** Lit et valide docs.lock : { version: "vX.Y.Z", sha256: "<64 hex>" }. */
export function parseLock(text) {
  let lock;
  try {
    lock = JSON.parse(text);
  } catch {
    throw new Error('docs.lock : JSON invalide');
  }
  if (!VERSION_RE.test(lock?.version ?? '')) throw new Error(`docs.lock : version invalide « ${lock?.version} » (attendu vX.Y.Z)`);
  if (!SHA_RE.test(lock?.sha256 ?? '')) {
    throw new Error(`docs.lock : sha256 absent ou invalide pour ${lock.version}. Lancer « bun run docs:bump ${lock.version} ».`);
  }
  return { version: lock.version, sha256: lock.sha256 };
}

export function formatLock(version, hash) {
  return `${JSON.stringify({ version, sha256: hash }, null, 2)}\n`;
}

const str = (buf, offset, length) => {
  const s = buf.subarray(offset, offset + length);
  const end = s.indexOf(0);
  return s.subarray(0, end === -1 ? length : end).toString('utf8');
};

/**
 * Fichiers ordinaires d'une archive .tar.gz. Refuse les chemins absolus, avec `..` ou `\`.
 * @returns {{ path: string, data: Buffer }[]}
 */
export function readTarGz(gz) {
  const tar = gunzipSync(gz);
  const out = [];
  let offset = 0;
  while (offset + BLOCK <= tar.length) {
    const h = tar.subarray(offset, offset + BLOCK);
    if (h.every((b) => b === 0)) break;
    const name = str(h, 0, 100);
    const prefix = str(h, 345, 155);
    const size = parseInt(str(h, 124, 12).trim() || '0', 8);
    if (!Number.isFinite(size) || size < 0) throw new Error('archive : en-tête tar invalide');
    const type = h[156] === 0 ? '0' : String.fromCharCode(h[156]);
    const path = prefix ? `${prefix}/${name}` : name;
    offset += BLOCK;
    if (type === '0') {
      if (path.startsWith('/') || path.includes('\\') || path.split('/').includes('..') || /^[A-Za-z]:/.test(path)) {
        throw new Error(`archive : chemin refusé « ${path} »`);
      }
      out.push({ path, data: Buffer.from(tar.subarray(offset, offset + size)) });
    }
    offset += Math.ceil(size / BLOCK) * BLOCK;
  }
  return out;
}
