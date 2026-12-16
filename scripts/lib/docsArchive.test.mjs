// node --test scripts/lib/docsArchive.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { formatLock, parseLock, readTarGz, releaseUrl } from './docsArchive.mjs';

// En-tête ustar minimal, comme synco_docs/scripts/lib/tar.mjs.
function entry(path, data, type = '0') {
  const body = Buffer.from(data);
  const h = Buffer.alloc(512);
  h.write(path, 0);
  h.write('0000644\0', 100);
  h.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124);
  h.write(type, 156);
  h.write('ustar\0', 257);
  return Buffer.concat([h, body, Buffer.alloc((512 - (body.length % 512)) % 512)]);
}
const tgz = (...entries) => gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));

test('readTarGz : fichiers, contenus UTF-8, dossiers ignorés', () => {
  const files = readTarGz(tgz(entry('dir/', '', '5'), entry('manifest.json', '{}'), entry('a/b.md', 'é'.repeat(600))));
  assert.deepEqual(files.map((f) => f.path), ['manifest.json', 'a/b.md']);
  assert.equal(files[1].data.toString('utf8'), 'é'.repeat(600));
});

test('readTarGz : chemins dangereux refusés', () => {
  for (const p of ['../x.md', '/etc/x', 'a/../../x', 'a\\b.md', 'C:x']) {
    assert.throws(() => readTarGz(tgz(entry(p, 'x'))), /chemin refusé/, p);
  }
});

test('docs.lock : lecture et écriture', () => {
  const sha = 'a'.repeat(64);
  assert.deepEqual(parseLock(formatLock('v1.2.3', sha)), { version: 'v1.2.3', sha256: sha });
  assert.throws(() => parseLock('{"version":"1.2.3","sha256":"' + sha + '"}'), /version invalide/);
  assert.throws(() => parseLock('{"version":"v1.0.0","sha256":null}'), /docs:bump v1\.0\.0/);
  assert.throws(() => parseLock('pas du json'), /JSON invalide/);
});

test('releaseUrl', () => {
  assert.equal(releaseUrl('v1.0.0'), 'https://github.com/SilverCore-Git/synco_docs/releases/download/v1.0.0/synco-docs.tar.gz');
  assert.equal(releaseUrl('v1.0.0', 'http://127.0.0.1:9/r/'), 'http://127.0.0.1:9/r/v1.0.0/synco-docs.tar.gz');
});
