import 'reflect-metadata';
import { http as fetch } from '../../../../tests/support/http.mjs';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { before, after, test } from '../../../../tests/support/test-harness.mjs';
import pg from '../../../../packages/db/node_modules/pg/lib/index.js';
import { NestFactory } from '@nestjs/core';
import { createDirectClient } from '@online-school/db';
import { AppModule } from '../../dist/app.module.js';
import { SessionStore } from '../../dist/core/session/session.store.js';
import { PrivateUploads } from '../../dist/modules/storage/private-uploads.service.js';
import { QA, qaId, seedQA } from '../../../../packages/db/dist-tools/seed.js';

const url = process.env.TEACHER_TEST_DATABASE_URL;
assert.ok(url);
const target = new URL(url);
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname));
assert.match(target.pathname, /^\/online_school_test[a-z0-9_]*$/);
const client = createDirectClient({ DIRECT_URL: url }).value,
  pool = new pg.Pool({ connectionString: url });
const actors = {},
  state = {};
let app, base, runtimePool;
// Signing is local; the S3 round trip of confirm() is replaced by a stub.
Object.assign(process.env, {
  S3_BUCKET: 'school-test-bucket',
  S3_ENDPOINT: 'https://s3.test.invalid',
  S3_REGION: 'test-1',
  S3_ACCESS_KEY: 'test-access-key',
  S3_SECRET_KEY: 'test-secret-key',
});
const DAY = 86_400_000;
const now = Date.now();
const ago = (days) => new Date(now - days * DAY).toISOString();
const day = (iso) => iso.slice(0, 10);

before(async () => {
  assert.equal((await seedQA(client)).ok, true);
  await pool.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='task09_runtime') THEN CREATE ROLE task09_runtime LOGIN INHERIT; END IF; END $$",
  );
  await pool.query('GRANT online_school_runtime TO task09_runtime');
  const runtime = new URL(url);
  runtime.username = 'task09_runtime';
  runtime.password = '';
  process.env.DATABASE_URL = runtime.toString();
  runtimePool = new pg.Pool({ connectionString: runtime.toString() });
  process.env.CSRF_SIGNING_SECRET = randomBytes(48).toString('base64url');
  app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  app.get(PrivateUploads).confirm = async () => 'a'.repeat(64);
  const store = app.get(SessionStore);
  for (const name of ['director', 'manager', 'manager2', 'teacher', 'teacher2']) {
    const label = `seed-${name.replace(/\d/, '')}-00${/\d/.exec(name)?.[0] ?? 1}`;
    actors[name] = await client.$transaction(async (tx) =>
      store.issue(
        tx,
        qaId(label + '/auth'),
        (await tx.$queryRaw`SELECT clock_timestamp() AS now`)[0].now,
      ),
    );
  }
  // The first manager owns the first pupil, the second one owns the second pupil.
  for (const [i, student] of [QA.students[0], QA.students[1]].entries())
    if (
      !(await client.assignedManager.findFirst({ where: { student_id: student, ended_at: null } }))
    )
      await client.assignedManager.create({
        data: {
          student_id: student,
          manager_id: QA.managers[i],
        },
      });
});
after(async () => {
  await app?.close();
  await runtimePool?.end();
  await client.$disconnect();
  await pool.end();
});

async function send(method, path, actor, body, key = randomUUID()) {
  const s = actors[actor];
  const r = await fetch(base + '/api/v1/' + path, {
    method,
    headers: {
      cookie: `__Host-school_session=${s.token}; __Host-school_csrf=${s.csrfToken}`,
      ...(method === 'GET'
        ? {}
        : {
            'content-type': 'application/json',
            'idempotency-key': key,
            'x-csrf-token': s.csrfToken,
          }),
    },
    ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  return { status: r.status, body: await r.json() };
}
const code = (r) => r.body.error?.code ?? r.body.code;
const expectCode = (r, status, expected) =>
  assert.deepEqual([r.status, code(r)], [status, expected], JSON.stringify(r.body));
const post = (path, actor, body) => send('POST', path, actor, body);
const adults = (student) => `students/${student}/representatives`;
const [first, second] = QA.students;
const parent = (extra = {}) => ({
  fullName: 'Synthetic Parent',
  phone: '+37360000000',
  role: 'PARENT',
  basis: 'Birth certificate checked',
  ...extra,
});
async function file(actor, kind = 'CONSENT') {
  const created = await post('contract-documents', actor, {
    kind,
    fileName: 'Signed consent.pdf',
    fileSizeBytes: 2048,
    mimeType: 'application/pdf',
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.equal((await post(`contract-documents/${created.body.id}/confirm`, actor)).status, 200);
  return created.body.id;
}
const consent = async (actor, studentId, representativeId, extra = {}) =>
  post('contracts', actor, {
    kind: 'DATA_CONSENT',
    revisionId: state.revision,
    documentId: extra.documentId ?? (await file(actor)),
    studentId,
    representativeId,
    signedOn: day(ago(2)),
    validFrom: ago(1),
    ...extra,
  });

test('a manager checks an adult only for an own pupil', async () => {
  expectCode(await post(adults(first), 'manager2', parent()), 404, 'NOT_FOUND');
  assert.equal((await post(adults(first), 'teacher', parent())).status, 403);
  for (const bad of [
    parent({ role: 'AUTHORIZED_CONTACT' }),
    parent({ basis: '' }),
    parent({ fullName: undefined }),
    parent({ representativeId: randomUUID() }),
  ])
    assert.equal((await post(adults(first), 'manager', bad)).status, 422, JSON.stringify(bad));
  const saved = await post(adults(first), 'manager', parent());
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(
    [saved.body.verification, saved.body.canSign, saved.body.openContracts],
    ['VERIFIED', true, 0],
  );
  state.link = saved.body.id;
  state.parent = saved.body.representativeId;
  expectCode(
    await post(adults(first), 'manager', {
      representativeId: state.parent,
      role: 'PARENT',
      basis: 'Birth certificate checked',
    }),
    409,
    'REPRESENTATIVE_ALREADY_VERIFIED',
  );
});

test('two adults and two children: a link never opens another child', async () => {
  const guardian = await post(
    adults(first),
    'manager',
    parent({ fullName: 'Synthetic Guardian', role: 'LEGAL_GUARDIAN' }),
  );
  assert.equal(guardian.status, 200);
  state.guardian = guardian.body.representativeId;
  const same = { representativeId: state.parent, role: 'PARENT', basis: 'Second child checked' };
  // The second manager has no pupil of this adult, so the adult is unknown to them.
  expectCode(await post(adults(second), 'manager2', same), 404, 'REPRESENTATIVE_NOT_FOUND');
  state.revision = (
    await post('director/contract-revisions', 'director', {
      kind: 'DATA_CONSENT',
      revision: '1.0',
      locale: 'ro',
      publishedAt: ago(30),
    })
  ).body.id;
  const operator = await post('director/operator-versions', 'director', {
    legalName: 'Synthetic Operator',
    legalForm: 'Synthetic form',
    validFrom: ago(30),
  });
  assert.equal(operator.status, 200, JSON.stringify(operator.body));
  // Checked for the first child only: no consent for the second one.
  expectCode(await consent('manager2', second, state.parent), 422, 'REPRESENTATIVE_NOT_VERIFIED');
  assert.equal((await post(adults(second), 'director', same)).status, 200);
  assert.equal((await consent('manager2', second, state.parent)).status, 200);
  const list = (await send('GET', adults(first), 'manager')).body.items;
  assert.deepEqual(
    list
      .filter((x) => x.canSign)
      .map((x) => x.representativeId)
      .sort(),
    [state.parent, state.guardian].sort(),
  );
  assert.equal(list.find((x) => x.representativeId === state.parent).openContracts, 0);
  assert.equal((await send('GET', adults(first), 'manager2')).status, 404);
});

test('a consent shows the adult, the text and the day', async () => {
  expectCode(
    await consent('manager', first, state.parent, {
      documentId: await file('manager', 'CONTRACT'),
    }),
    404,
    'NOT_FOUND',
  );
  const saved = await consent('manager', first, state.parent);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(
    [
      saved.body.kind,
      saved.body.representative.id,
      saved.body.revision.revision,
      saved.body.signedOn,
      saved.body.teacher,
    ],
    ['DATA_CONSENT', state.parent, '1.0', day(ago(2)), null],
  );
  state.consent = saved.body.id;
});

test('a withdrawal needs a signed paper and waits for the director', async () => {
  const end = (body) => post(`contracts/${state.consent}/end`, 'manager', body);
  const reason = 'Family withdrew it';
  expectCode(await end({ reason }), 422, 'WITHDRAWAL_DOCUMENT_REQUIRED');
  const documentId = await file('manager');
  for (const receivedAt of [ago(-1), ago(5)])
    expectCode(await end({ reason, documentId, receivedAt }), 422, 'CONTRACT_DATES_INVALID');
  const receivedAt = ago(0.5);
  const ended = await end({ reason, documentId, receivedAt });
  assert.equal(ended.status, 200, JSON.stringify(ended.body));
  assert.deepEqual(
    [ended.body.status, ended.body.endedAt, ended.body.endCheckedAt, ended.body.signedOn],
    ['ENDED', receivedAt, null, day(ago(2))],
  );
  for (const part of ['document', 'withdrawal-document'])
    assert.equal((await send('GET', `contracts/${state.consent}/${part}`, 'manager')).status, 200);
  assert.equal((await send('GET', 'director/consent-withdrawals', 'manager')).status, 403);
  const waiting = async () =>
    (await send('GET', 'director/consent-withdrawals', 'director')).body.items.map((x) => x.id);
  assert.deepEqual(await waiting(), [state.consent]);
  const path = `director/consent-withdrawals/${state.consent}/check`;
  const checked = await post(path, 'director', { note: 'Data use stopped' });
  assert.ok(checked.body.endCheckedAt, JSON.stringify(checked.body));
  expectCode(
    await post(path, 'director', { note: 'Data use stopped' }),
    409,
    'WITHDRAWAL_ALREADY_CHECKED',
  );
  assert.deepEqual(await waiting(), []);
  // A new consent is a new row, the withdrawn one stays.
  assert.equal((await consent('manager', first, state.parent)).status, 200);
  await assert.rejects(
    pool.query("UPDATE contracts SET end_check_note='Rewritten' WHERE id=$1", [state.consent]),
    /final/,
  );
});

test('only the director revokes an adult, and the history stays', async () => {
  const path = `${adults(first)}/${state.link}/revoke`;
  const reason = 'Court decision received';
  assert.equal((await post(path, 'manager', { reason })).status, 403);
  assert.equal(
    (await post(`${adults(second)}/${state.link}/revoke`, 'director', { reason })).status,
    404,
  );
  const revoked = await post(path, 'director', { reason });
  assert.deepEqual(
    [revoked.body.verification, revoked.body.canSign, revoked.body.openContracts],
    ['REVOKED', false, 1],
    JSON.stringify(revoked.body),
  );
  expectCode(await post(path, 'director', { reason }), 409, 'REPRESENTATIVE_NOT_VERIFIED');
  // Neither the same record nor a copy of the person brings the right back without the director.
  for (const again of [
    { representativeId: state.parent, role: 'PARENT', basis: 'Trying once more' },
    parent(),
    parent({ fullName: 'Synthetic  Parent', phone: '+37360000001' }),
  ])
    expectCode(await post(adults(first), 'manager', again), 409, 'REPRESENTATIVE_REVOKED');
  const added = await post(adults(first), 'director', parent({ fullName: 'Synthetic Relative' }));
  assert.equal(added.status, 200, JSON.stringify(added.body));
  const history = await client.relationshipVerification.findMany({
    where: { link_id: state.link },
    orderBy: { verified_at: 'asc' },
  });
  assert.deepEqual(
    history.map((x) => [x.result, x.verified_by_staff_id]),
    [
      ['VERIFIED', QA.managers[0]],
      ['REVOKED', QA.director],
    ],
  );
  // The link to the other child is separate.
  const other = (await send('GET', adults(second), 'director')).body.items;
  assert.equal(other.find((x) => x.representativeId === state.parent).canSign, true);
});
