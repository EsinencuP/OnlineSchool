// The whole way of a file on a running stand: upload, scan, download, delete.
// docker compose -f docker-compose.yml -f docker-compose.files.yml exec -T api node --input-type=module < infra/files/smoke.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const { PrivateUploads } =
  await import('file:///workspace/apps/api/dist/modules/storage/private-uploads.service.js');

const uploads = new PrivateUploads();
const bucket = uploads.bucket();
const code = (error) => error?.domain?.code ?? error?.message;

async function send(bytes, declared = bytes.length) {
  const fileId = randomUUID();
  const file = {
    bucket,
    key: `documents/final/${fileId}`,
    stagingKey: `documents/incoming/${fileId}`,
    size: declared,
    mimeType: 'text/plain',
    expiresAt: new Date(Date.now() + 600_000),
  };
  const url = await uploads.sign(file);
  const put = () =>
    fetch(url, { method: 'PUT', body: bytes, headers: { 'Content-Type': file.mimeType } });
  const clean = () =>
    uploads.deleteExpiredUpload({ bucket, fileId, scope: 'documents', mode: 'ABANDONED' });
  return { file, put, clean };
}
const open = (key) =>
  uploads.signRead({
    bucket,
    key,
    fileName: 'smoke.txt',
    canDownload: true,
    signingDate: new Date(),
    expiresIn: 60,
  });

const text = Buffer.from('Обычный учебный файл\n');
const clean = await send(text);
assert.equal((await clean.put()).status, 200, 'upload');
await uploads.confirm(clean.file);
const read = await open(clean.file.key);
assert.deepEqual(Buffer.from(await (await fetch(read)).arrayBuffer()), text, 'download');
assert.equal((await fetch(read.split('?')[0])).ok, false, 'a file without a signature is closed');
await clean.clean();
assert.equal((await fetch(await open(clean.file.key))).ok, false, 'deleted');

// The official harmless test file of every scanner, assembled here so that no scanner stops this script.
const eicar = await send(
  Buffer.from(
    ['X5O!P%@AP[4\\PZX54(P^)7CC)7}$', 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'].join(''),
  ),
);
assert.equal((await eicar.put()).status, 200);
await assert.rejects(uploads.confirm(eicar.file), (e) => code(e) === 'UPLOAD_SCAN_REJECTED');
assert.equal(
  (await fetch(await open(eicar.file.key))).ok,
  false,
  'an infected file is never published',
);
await eicar.clean();

// The connection broke before the upload: nothing to confirm.
const lost = await send(text);
await assert.rejects(uploads.confirm(lost.file));

const large = await send(Buffer.alloc(50 * 1024 * 1024, 'a'));
assert.equal((await large.put()).status, 200, 'the largest allowed file');
const started = Date.now();
await uploads.confirm(large.file);
const seconds = (Date.now() - started) / 1000;
await large.clean();
uploads.onModuleDestroy();
console.log(JSON.stringify({ files: 'OK', largeFileSeconds: seconds }));
