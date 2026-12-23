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
  state = { revisions: {} };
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
  state.parent = await adult(QA.students[0], 'VERIFIED');
  state.unchecked = await adult(QA.students[0], 'PENDING');
  state.otherParent = await adult(QA.students[1], 'VERIFIED');
});
after(async () => {
  await app?.close();
  await runtimePool?.end();
  await client.$disconnect();
  await pool.end();
});

async function adult(student, verification) {
  const person = await client.representative.create({ data: { full_name: 'Synthetic adult' } });
  await client.studentRepresentativeLink.create({
    data: {
      student_id: student,
      representative_id: person.id,
      role: 'PARENT',
      basis: 'Synthetic basis',
      valid_from: new Date(ago(60)),
      verification_status: verification,
      ...(verification === 'VERIFIED'
        ? { verified_at: new Date(ago(60)), verified_by_staff_id: QA.managers[0] }
        : {}),
    },
  });
  return person.id;
}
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
const pdf = { fileName: 'Signed contract.pdf', fileSizeBytes: 2048, mimeType: 'application/pdf' };
async function document(actor, confirm = true) {
  const created = await send('POST', 'contract-documents', actor, pdf);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.match(created.body.uploadUrl, /documents\/incoming\//);
  if (confirm) {
    const done = await send('POST', `contract-documents/${created.body.id}/confirm`, actor);
    assert.deepEqual([done.status, done.body.status], [200, 'VERIFIED'], JSON.stringify(done.body));
  }
  return created.body.id;
}
const family = async (actor, extra = {}) => ({
  kind: 'TEACHER_FAMILY',
  revisionId: state.revisions.family1,
  documentId: extra.documentId ?? (await document(actor)),
  teacherId: QA.teachers[0],
  studentId: QA.students[0],
  representativeId: state.parent,
  signedOn: day(ago(10)),
  validFrom: ago(9),
  ...extra,
});

test('the director names the operator, and the next version closes the previous one', async () => {
  const first = {
    legalName: 'Synthetic Operator One',
    legalForm: 'Synthetic form',
    validFrom: ago(40),
  };
  assert.equal((await send('POST', 'director/operator-versions', 'manager', first)).status, 403);
  const key = randomUUID();
  const one = await send('POST', 'director/operator-versions', 'director', first, key);
  assert.equal(one.status, 200, JSON.stringify(one.body));
  assert.equal(one.body.registrationNumber, null);
  assert.equal(
    (await send('POST', 'director/operator-versions', 'director', first, key)).body.id,
    one.body.id,
  );
  state.operator1 = one.body.id;
  expectCode(
    await send('POST', 'director/operator-versions', 'director', first),
    409,
    'OPERATOR_VERSION_CHANGED',
  );
  expectCode(
    await send('POST', 'director/operator-versions', 'director', {
      ...first,
      previousId: one.body.id,
    }),
    422,
    'OPERATOR_VERSION_DATE_INVALID',
  );
});

test('contract texts are published once per kind, revision and language', async () => {
  const text = (kind, revision, publishedAt = ago(40), locale = 'ro') =>
    send('POST', 'director/contract-revisions', 'director', {
      kind,
      revision,
      locale,
      publishedAt,
    });
  for (const [name, kind, revision, at] of [
    ['family1', 'TEACHER_FAMILY', '1.0', ago(40)],
    ['family2', 'TEACHER_FAMILY', '2.0', ago(5)],
    ['terms1', 'PLATFORM_TERMS', '1.0', ago(40)],
    ['teacher1', 'TEACHER_OPERATOR', '1.0', ago(40)],
  ]) {
    const created = await text(kind, revision, at);
    assert.equal(created.status, 200, JSON.stringify(created.body));
    state.revisions[name] = created.body.id;
  }
  expectCode(await text('TEACHER_FAMILY', '1.0'), 409, 'CONTRACT_REVISION_EXISTS');
  assert.equal((await text('TEACHER_FAMILY', '1.0', ago(40), 'ru')).status, 200);
  expectCode(await text('TEACHER_FAMILY', '3.0', ago(-2)), 422, 'CONTRACT_REVISION_DATE_INVALID');
  const list = await send('GET', 'contract-revisions', 'manager');
  assert.deepEqual(
    list.body.items
      .filter((x) => x.current)
      .map((x) => `${x.kind} ${x.revision} ${x.locale}`)
      .sort(),
    [
      'PLATFORM_TERMS 1.0 ro',
      'TEACHER_FAMILY 1.0 ru',
      'TEACHER_FAMILY 2.0 ro',
      'TEACHER_OPERATOR 1.0 ro',
    ],
  );
  assert.equal((await send('GET', 'contract-revisions', 'teacher')).status, 403);
});

test('a manager records a family contract only for an own pupil and a checked adult', async () => {
  assert.equal((await send('POST', 'contract-documents', 'teacher', pdf)).status, 403);
  assert.equal(
    (await send('POST', 'contract-documents', 'manager', { ...pdf, mimeType: 'text/html' })).status,
    422,
  );
  const pending = await document('manager', false);
  expectCode(
    await send('POST', 'contracts', 'manager', await family('manager', { documentId: pending })),
    409,
    'CONTRACT_DOCUMENT_NOT_VERIFIED',
  );
  const documentId = await document('manager');
  const attempt = async (actor, extra) =>
    send('POST', 'contracts', actor, await family(actor, { documentId, ...extra }));
  expectCode(
    await attempt('manager', { representativeId: state.unchecked }),
    422,
    'REPRESENTATIVE_NOT_VERIFIED',
  );
  expectCode(
    await attempt('manager', { representativeId: state.otherParent }),
    422,
    'REPRESENTATIVE_NOT_VERIFIED',
  );
  expectCode(
    await attempt('manager', { studentId: QA.students[1], representativeId: state.otherParent }),
    404,
    'NOT_FOUND',
  );
  expectCode(await attempt('manager2', {}), 404, 'NOT_FOUND');
  expectCode(
    await attempt('manager2', {
      studentId: QA.students[1],
      representativeId: state.otherParent,
    }),
    404,
    'NOT_FOUND',
  );
  expectCode(
    await attempt('manager', { representativeId: undefined }),
    422,
    'CONTRACT_PARTIES_INVALID',
  );
  expectCode(
    await attempt('manager', { revisionId: state.revisions.terms1 }),
    422,
    'CONTRACT_REVISION_INVALID',
  );
  // Signed before the text existed, and signed after the start.
  expectCode(
    await attempt('manager', { revisionId: state.revisions.family2 }),
    422,
    'CONTRACT_DATES_INVALID',
  );
  expectCode(await attempt('manager', { validFrom: ago(20) }), 422, 'CONTRACT_DATES_INVALID');

  const saved = await attempt('manager', {});
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.status, 'ACTIVE');
  assert.equal(saved.body.revision.revision, '1.0');
  assert.equal(saved.body.operator, null);
  assert.equal(saved.body.representative.id, state.parent);
  state.family = saved.body.id;
  state.familyDocument = documentId;
  expectCode(await attempt('manager', {}), 409, 'CONTRACT_DOCUMENT_USED');
  expectCode(
    await send('POST', 'contracts', 'manager', await family('manager')),
    409,
    'CONTRACT_ALREADY_OPEN',
  );
});

test('two commands at once open one contract', async () => {
  const bodies = [];
  for (let i = 0; i < 2; i++)
    bodies.push(
      await family('manager2', {
        studentId: QA.students[1],
        representativeId: state.otherParent,
        teacherId: QA.teachers[1],
      }),
    );
  const results = await Promise.all(bodies.map((b) => send('POST', 'contracts', 'manager2', b)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409], JSON.stringify(results));
});

test('a new operator changes only later contracts', async () => {
  const terms = async (validFrom) =>
    send(
      'POST',
      'contracts',
      'manager',
      await family('manager', {
        kind: 'PLATFORM_TERMS',
        teacherId: undefined,
        revisionId: state.revisions.terms1,
        validFrom,
      }),
    );
  const old = await terms(ago(9));
  assert.equal(old.body.operator?.id, state.operator1, JSON.stringify(old.body));
  const next = {
    legalName: 'Synthetic Operator Two',
    legalForm: 'Synthetic form',
    registrationNumber: 'TEST-2',
    previousId: state.operator1,
  };
  // The old contract starts after this day, so its side cannot be changed behind its back.
  expectCode(
    await send('POST', 'director/operator-versions', 'director', { ...next, validFrom: ago(20) }),
    409,
    'OPERATOR_VERSION_IN_USE',
  );
  const two = await send('POST', 'director/operator-versions', 'director', {
    ...next,
    validFrom: ago(4),
  });
  assert.equal(two.status, 200, JSON.stringify(two.body));
  const versions = (await send('GET', 'director/operator-versions', 'director')).body.items;
  assert.deepEqual(
    versions.map((v) => [v.id, v.status, v.validTo]),
    [
      [two.body.id, 'ACTIVE', null],
      [state.operator1, 'ENDED', two.body.validFrom],
    ],
  );

  const fresh = await terms(ago(3));
  assert.equal(fresh.body.operator?.id, two.body.id, JSON.stringify(fresh.body));
  expectCode(await terms(ago(60)), 422, 'CONTRACT_DATES_INVALID');
  const list = (await send('GET', `contracts?studentId=${QA.students[0]}`, 'manager')).body.items;
  const kept = list.find((c) => c.id === old.body.id);
  assert.deepEqual([kept.operator.id, kept.status], [state.operator1, 'ACTIVE']);
});

test('a new text does not touch the contract signed on the old one', async () => {
  assert.equal(
    (await send('POST', `contracts/${state.family}/end`, 'manager2', { reason: 'Synthetic' }))
      .status,
    404,
  );
  const ended = await send('POST', `contracts/${state.family}/end`, 'manager', {
    reason: 'New text signed',
  });
  assert.deepEqual([ended.status, ended.body.status], [200, 'ENDED'], JSON.stringify(ended.body));
  expectCode(
    await send('POST', `contracts/${state.family}/end`, 'manager', { reason: 'Again please' }),
    409,
    'CONTRACT_ALREADY_ENDED',
  );
  const next = await send(
    'POST',
    'contracts',
    'manager',
    await family('manager', {
      revisionId: state.revisions.family2,
      signedOn: day(ago(2)),
      validFrom: ago(1),
    }),
  );
  assert.equal(next.body.revision?.revision, '2.0', JSON.stringify(next.body));
  const list = (await send('GET', `contracts?studentId=${QA.students[0]}`, 'director')).body.items;
  assert.equal(list.find((c) => c.id === state.family).revision.revision, '1.0');
});

test('only the director records and ends a contract with a teacher', async () => {
  const body = async (actor) => ({
    kind: 'TEACHER_OPERATOR',
    revisionId: state.revisions.teacher1,
    documentId: await document(actor),
    teacherId: QA.teachers[0],
    signedOn: day(ago(3)),
    validFrom: ago(2),
  });
  // The manager prepares the file, the director records the contract with it.
  const prepared = await body('manager');
  assert.equal((await send('POST', 'contracts', 'manager', prepared)).status, 403);
  const saved = await send('POST', 'contracts', 'director', prepared);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  state.teacherContract = saved.body.id;
  for (const path of [
    `contracts/${saved.body.id}/document`,
    `contracts?teacherId=${QA.teachers[0]}`,
  ])
    assert.ok([403, 404].includes((await send('GET', path, 'manager')).status), path);
  assert.equal(
    (await send('POST', `contracts/${saved.body.id}/end`, 'manager', { reason: 'Synthetic' }))
      .status,
    404,
  );
  assert.equal((await send('GET', 'contracts', 'director')).status, 422);
});

test('each side sees only its own contracts and every file address is logged', async () => {
  const own = (await send('GET', 'teacher/contracts', 'teacher')).body.items;
  assert.deepEqual([...new Set(own.map((c) => c.kind))].sort(), [
    'TEACHER_FAMILY',
    'TEACHER_OPERATOR',
  ]);
  assert.ok(own.every((c) => c.teacher.id === QA.teachers[0]));
  const path = `/${state.family}/document`;
  assert.equal((await send('GET', 'teacher/contracts' + path, 'teacher2')).status, 404);
  assert.equal((await send('GET', 'contracts' + path, 'manager2')).status, 404);
  assert.equal((await send('GET', 'contracts' + path, 'teacher')).status, 403);
  for (const [actor, prefix] of [
    ['teacher', 'teacher/contracts'],
    ['manager', 'contracts'],
    ['director', 'contracts'],
  ]) {
    const r = await send('GET', prefix + path, actor);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.url, new RegExp(`documents/final/${state.familyDocument}`));
  }
  assert.equal(
    await client.fileAuditLog.count({ where: { s3_object_id: state.familyDocument } }),
    3,
  );
});

test('the database keeps signed contracts, texts, operators and files final', async () => {
  const refused = (sql, params, pattern) => assert.rejects(pool.query(sql, params), pattern);
  await refused(
    'UPDATE contracts SET teacher_id=$2 WHERE id=$1',
    [state.teacherContract, QA.teachers[1]],
    /final/,
  );
  await refused("UPDATE contracts SET end_reason='Rewritten' WHERE id=$1", [state.family], /final/);
  await refused(
    "UPDATE contract_revisions SET revision='9' WHERE id=$1",
    [state.revisions.family1],
    /immutable/,
  );
  await refused(
    "UPDATE operator_versions SET legal_name='Other' WHERE id=$1",
    [state.operator1],
    /final/,
  );
  await refused(
    'UPDATE private_documents SET confirmed_at=NULL WHERE id=$1',
    [state.familyDocument],
    /never replaced/,
  );
  // A contract cannot name an operator of another period, whatever the API does.
  await refused(
    `INSERT INTO contracts (id,kind,revision_id,operator_version_id,teacher_id,document_id,signed_on,valid_from,checked_by_id,source_operation_id)
     SELECT gen_random_uuid(),kind,revision_id,$2,teacher_id,$3,signed_on,valid_from,checked_by_id,gen_random_uuid() FROM contracts WHERE id=$1`,
    [state.teacherContract, state.operator1, await document('director')],
    /Another operator/,
  );
  for (const table of ['contracts', 'contract_revisions', 'operator_versions', 'private_documents'])
    await assert.rejects(runtimePool.query(`DELETE FROM ${table}`), /permission denied/);
});
