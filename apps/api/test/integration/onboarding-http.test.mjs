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
import { authenticator } from './webauthn-authenticator.mjs';

const url = process.env.TEACHER_TEST_DATABASE_URL;
assert.ok(url);
const target = new URL(url);
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname));
assert.match(target.pathname, /^\/online_school_test[a-z0-9_]*$/);
process.env.WEBAUTHN_RP_ID = 'qa.school.test';
process.env.WEBAUTHN_ALLOWED_ORIGIN = 'https://qa.school.test';
const client = createDirectClient({ DIRECT_URL: url }).value,
  pool = new pg.Pool({ connectionString: url });
const SESSION = '__Host-school_session',
  CSRF = '__Host-school_csrf';
const password = `Synthetic-${randomBytes(9).toString('base64url')}-1`;
const actors = {};
const state = {};
// Signing is local; the S3 round trip of confirm() is replaced by a stub.
Object.assign(process.env, {
  S3_BUCKET: 'school-test-bucket',
  S3_ENDPOINT: 'https://s3.test.invalid',
  S3_REGION: 'test-1',
  S3_ACCESS_KEY: 'test-access-key',
  S3_SECRET_KEY: 'test-secret-key',
});
const TEXT = 'a'.repeat(64);
const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const inDays = (days) => ago(-days).slice(0, 10);
let app, base;

class Browser {
  cookies = new Map();
  async call(method, path, body, key = randomUUID()) {
    const read = method === 'GET';
    const response = await fetch(`${base}/api/v1/${path}`, {
      method,
      headers: {
        cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        ...(read
          ? {}
          : {
              'content-type': 'application/json',
              'idempotency-key': key,
              'x-csrf-token': this.cookies.get(CSRF) ?? '',
            }),
      },
      ...(read ? {} : { body: JSON.stringify(body ?? {}) }),
    });
    for (const value of response.headers.getSetCookie()) {
      const [pair] = value.split(';');
      const at = pair.indexOf('=');
      if (/Max-Age=0(?:;|$)/i.test(value)) this.cookies.delete(pair.slice(0, at));
      else this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return { status: response.status, body: await response.json() };
  }
  static async open() {
    const browser = new Browser();
    assert.equal((await browser.call('GET', 'auth/csrf')).status, 200);
    return browser;
  }
}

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
  process.env.CSRF_SIGNING_SECRET = randomBytes(48).toString('base64url');
  app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  app.get(PrivateUploads).confirm = async () => 'a'.repeat(64);
  const store = app.get(SessionStore);
  for (const name of ['director', 'manager', 'teacher']) {
    const issued = await client.$transaction(async (tx) =>
      store.issue(
        tx,
        qaId(`seed-${name}-001/auth`),
        (await tx.$queryRaw`SELECT clock_timestamp() AS now`)[0].now,
      ),
    );
    actors[name] = new Browser();
    actors[name].cookies.set(SESSION, issued.token).set(CSRF, issued.csrfToken);
  }
});
after(async () => {
  await app?.close();
  await client.$disconnect();
  await pool.end();
});

const expectCode = (r, status, code) =>
  assert.deepEqual([r.status, r.body.code], [status, code], JSON.stringify(r.body));
const post = (path, body, actor = 'director', key) => actors[actor].call('POST', path, body, key);
const person = (label, kind = 'TEACHER') => ({
  kind,
  fullName: `Synthetic ${label}`,
  email: `${label}@online-school.invalid`,
});
async function document(kind) {
  const file = {
    fileName: 'Synthetic.pdf',
    fileSizeBytes: 2048,
    mimeType: 'application/pdf',
    kind,
  };
  const created = await post('contract-documents', file);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.equal((await post(`contract-documents/${created.body.id}/confirm`, {})).status, 200);
  return created.body.id;
}
const good = async (promise) => {
  const r = await promise;
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const onboarding = () =>
  good(actors.director.call('GET', `teachers/${state.teacher.id}/onboarding`));
async function accept(invitation, extra = {}, browser) {
  const used = browser ?? (await Browser.open());
  const r = await used.call('POST', 'auth/invitations/accept', {
    token: invitation.token,
    email: invitation.email,
    password,
    ...extra,
  });
  return { ...r, browser: used };
}
async function passkey(browser) {
  const key = authenticator();
  const start = await browser.call('POST', 'auth/webauthn/register/start');
  assert.equal(start.status, 200, JSON.stringify(start.body));
  const done = await browser.call(
    'POST',
    'auth/webauthn/register/finish',
    key.registration(start.body),
  );
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const ask = await browser.call('POST', 'auth/webauthn/authenticate/start');
  const finish = await browser.call(
    'POST',
    'auth/webauthn/authenticate/finish',
    key.authentication(ask.body),
  );
  assert.equal(finish.body.mfa_completed, true, JSON.stringify(finish.body));
}

const candidate = (label, extra = {}) => ({
  fullName: `Synthetic ${label}`,
  email: `${label}@online-school.invalid`,
  subjectIds: [state.subject],
  ...extra,
});
const step = (id, name, passed = true, actor = 'manager') =>
  post(
    `teacher-candidates/${id}/steps`,
    { step: name, passed, note: 'Synthetic result', heldAt: ago(0.01) },
    actor,
  );

test('a candidate passes three steps and only the director decides', async () => {
  state.subject = (await client.subject.findFirst({ where: { archived_at: null } })).id;
  assert.equal((await post('teacher-candidates', candidate('nobody'), 'teacher')).status, 403);
  const created = await good(post('teacher-candidates', candidate('joining'), 'manager'));
  state.candidate = created.id;
  expectCode(
    await post('teacher-candidates', candidate('JOINING'), 'manager'),
    409,
    'CANDIDATE_ALREADY_OPEN',
  );
  const decide = (body, actor) =>
    post(`director/teacher-candidates/${created.id}/decision`, body, actor);
  assert.equal((await decide({ decision: 'ACCEPTED' }, 'manager')).status, 403);
  await good(step(created.id, 'DOCUMENTS'));
  await good(step(created.id, 'INTERVIEW'));
  await good(step(created.id, 'DEMO_LESSON', false));
  // The last result of a step counts.
  expectCode(await decide({ decision: 'ACCEPTED' }), 409, 'CANDIDATE_STEPS_INCOMPLETE');
  await good(step(created.id, 'DEMO_LESSON'));
  assert.equal((await good(decide({ decision: 'ACCEPTED' }))).status, 'ACCEPTED');
  expectCode(await step(created.id, 'DOCUMENTS'), 409, 'CANDIDATE_ALREADY_DECIDED');
});

test('a refused candidate comes back only after three months', async () => {
  const { id } = await good(post('teacher-candidates', candidate('refused'), 'manager'));
  const refuse = (body) => post(`director/teacher-candidates/${id}/decision`, body);
  expectCode(await refuse({ decision: 'REJECTED' }), 422, 'REASON_REQUIRED');
  await good(refuse({ decision: 'REJECTED', reason: 'Synthetic reason' }));
  const again = () => post('teacher-candidates', candidate('refused'), 'manager');
  expectCode(await again(), 409, 'CANDIDATE_RECENTLY_REJECTED');
  await pool.query('ALTER TABLE teacher_candidates DISABLE TRIGGER trg_teacher_candidate');
  await pool.query('UPDATE teacher_candidates SET decided_at=$1 WHERE id=$2', [ago(93), id]);
  await pool.query('ALTER TABLE teacher_candidates ENABLE TRIGGER trg_teacher_candidate');
  await good(again());
  expectCode(
    await post('director/staff', { ...person('refused'), candidateId: id }),
    409,
    'CANDIDATE_NOT_ACCEPTED',
  );
});

test('an invited teacher gets no pupil before the admission', async () => {
  const invitation = await good(
    post('director/staff', { ...person('joining'), candidateId: state.candidate }),
  );
  state.teacher = invitation;
  const joined = await accept(invitation);
  await passkey(joined.browser);
  actors.newcomer = joined.browser;
  const enrollment = await client.studentSubjectEnrollment.findFirst({ where: { valid_to: null } });
  state.assign = () =>
    post('teaching-assignments', {
      enrollmentId: enrollment.id,
      teacherId: invitation.id,
      validFrom: new Date(Date.now() + DAY).toISOString(),
      basis: 'Synthetic assignment',
      googleMeetLink: 'https://meet.google.com/abc-defg-hij',
    });
  expectCode(await state.assign(), 409, 'TEACHER_NOT_ADMITTED');
  const shown = await good(joined.browser.call('GET', 'teacher/onboarding'));
  assert.deepEqual(
    [shown.admitted, shown.missing],
    [false, ['EXECUTOR_STATUS', 'REQUISITES', 'CONTRACT']],
  );
  expectCode(
    await post(`director/teachers/${invitation.id}/admission`, {}),
    409,
    'TEACHER_NOT_READY',
  );
  await assert.rejects(
    pool.query(
      `INSERT INTO teaching_assignments(id,enrollment_id,teacher_id,valid_from,basis,google_meet_link,assigned_by_id,source_operation_id)
       VALUES (gen_random_uuid(),$1,$2,now(),'Synthetic','https://meet.google.com/abc-defg-hij',$3,gen_random_uuid())`,
      [enrollment.id, invitation.id, QA.managers[0]],
    ),
    /not admitted yet/,
  );
});

test('the teacher sends standing and account, the director checks them', async () => {
  const own = (path, body) => post(`teacher/onboarding/${path}`, body, 'newcomer');
  const status = { legalForm: 'Synthetic form', activity: 'Synthetic lessons' };
  const account = { beneficiaryName: 'Synthetic Teacher', bankName: 'Synthetic Bank' };
  expectCode(
    await own('requisites', { ...account, accountNumber: 'MD24AG000225100013104169' }),
    422,
    'ACCOUNT_NUMBER_INVALID',
  );
  // The published example of a Moldovan IBAN.
  const requisites = await good(
    own('requisites', { ...account, accountNumber: 'MD24 AG00 0225 1000 1310 4168' }),
  );
  assert.deepEqual(
    [requisites.accountNumber, requisites.state],
    ['MD24AG000225100013104168', 'PENDING'],
  );
  const sent = await good(own('executor-status', status));
  expectCode(await own('executor-status', status), 409, 'PAPER_ALREADY_PENDING');
  const base = `director/teachers/${state.teacher.id}`;
  const check = (body, actor) => post(`${base}/executor-statuses/${sent.id}/decision`, body, actor);
  assert.equal(
    (await check({ decision: 'VERIFIED', checkDueOn: inDays(90) }, 'manager')).status,
    403,
  );
  expectCode(await check({ decision: 'VERIFIED' }), 422, 'CHECK_DATE_INVALID');
  expectCode(
    await check({ decision: 'VERIFIED', checkDueOn: inDays(-1) }),
    422,
    'CHECK_DATE_INVALID',
  );
  await good(check({ decision: 'VERIFIED', checkDueOn: inDays(90) }));
  expectCode(
    await check({ decision: 'REJECTED', reason: 'Too late' }),
    409,
    'PAPER_ALREADY_DECIDED',
  );
  await good(post(`${base}/requisites/${requisites.id}/decision`, { decision: 'VERIFIED' }));
  // Another manager does not even see this teacher.
  const stranger = `teachers/${QA.teachers[1]}/onboarding`;
  await pool.query('UPDATE assigned_managers SET ended_at=now() WHERE ended_at IS NULL');
  expectCode(await actors.manager.call('GET', stranger), 404, 'NOT_FOUND');
  // The manager prepares a change; until it is checked the previous account stays in force.
  const changed = await good(
    post(
      `teachers/${state.teacher.id}/requisites`,
      { ...account, bankName: 'Another Bank', accountNumber: 'MD24AG000225100013104168' },
      'manager',
    ),
  );
  assert.deepEqual(
    (await onboarding()).requisites.map((x) => x.state),
    ['PENDING', 'VERIFIED'],
  );
  assert.deepEqual([changed.submittedBy.teacher, changed.teacherConfirmedAt], [false, null]);
  const verify = () => post(`${base}/requisites/${changed.id}/decision`, { decision: 'VERIFIED' });
  // An account named by the staff alone never receives money.
  expectCode(await verify(), 409, 'REQUISITES_NOT_CONFIRMED');
  await good(own(`requisites/${changed.id}/confirm`, {}));
  await good(verify());
  assert.deepEqual(
    (await onboarding()).requisites.map((x) => x.state),
    ['VERIFIED', 'REPLACED'],
  );
  await assert.rejects(
    pool.query("UPDATE teacher_requisites SET bank_name='Rewritten' WHERE id=$1", [changed.id]),
    /final/,
  );
});

test('rules are accepted by their exact text and marks, a new text again', async () => {
  const publish = async (revision, publishedAt) =>
    good(
      post('director/contract-revisions', {
        kind: 'TEACHER_RULES',
        revision,
        locale: 'ro',
        publishedAt,
        documentId: await document('CONTRACT'),
        marks: ['rules', 'confidentiality', 'news'],
        requiredMarks: ['rules', 'confidentiality'],
      }),
    );
  const accept = (id, body) => post(`teacher/onboarding/rules/${id}/accept`, body, 'newcomer');
  const one = await publish('1.0', ago(3));
  assert.equal(one.textSha256, TEXT);
  const full = { textSha256: TEXT, marks: ['rules', 'confidentiality'] };
  expectCode(
    await accept(one.id, { ...full, textSha256: 'b'.repeat(64) }),
    409,
    'TERMS_TEXT_CHANGED',
  );
  expectCode(await accept(one.id, { ...full, marks: ['rules'] }), 422, 'TERMS_MARKS_REQUIRED');
  await good(accept(one.id, full));
  expectCode(await accept(one.id, full), 409, 'TERMS_ALREADY_ACCEPTED');
  const two = await publish('2.0', ago(1));
  assert.ok((await onboarding()).missing.includes('RULES'));
  expectCode(await accept(one.id, full), 409, 'TERMS_REVISION_OUTDATED');
  await good(accept(two.id, full));
  assert.ok(!(await onboarding()).missing.includes('RULES'));
  await assert.rejects(pool.query('DELETE FROM terms_acceptances'), /immutable/i);
});

test('the admission needs everything and opens the work', async () => {
  await good(
    post('director/operator-versions', {
      legalName: 'Synthetic Operator',
      legalForm: 'Synthetic form',
      validFrom: ago(40),
    }),
  );
  const revision = await good(
    post('director/contract-revisions', {
      kind: 'TEACHER_OPERATOR',
      revision: '1.0',
      locale: 'ro',
      publishedAt: ago(30),
    }),
  );
  const contract = await good(
    post('contracts', {
      kind: 'TEACHER_OPERATOR',
      revisionId: revision.id,
      documentId: await document('CONTRACT'),
      teacherId: state.teacher.id,
      signedOn: ago(2).slice(0, 10),
      validFrom: ago(1),
    }),
  );
  assert.deepEqual([contract.acceptedMarks, contract.outdated], [[], false]);
  assert.deepEqual((await onboarding()).missing, []);
  const admit = (actor) => post(`director/teachers/${state.teacher.id}/admission`, {}, actor);
  assert.equal((await admit('manager')).status, 403);
  await good(admit());
  expectCode(await admit(), 409, 'TEACHER_ALREADY_ADMITTED');
  assert.equal((await onboarding()).admitted, true);
  const assigned = await state.assign();
  assert.notEqual(assigned.body.code, 'TEACHER_NOT_ADMITTED', JSON.stringify(assigned.body));
  assert.equal(
    (
      await good(
        post('director/contract-revisions', {
          kind: 'TEACHER_OPERATOR',
          revision: '2.0',
          locale: 'ro',
          publishedAt: ago(0.5),
        }),
      )
    ).revision,
    '2.0',
  );
  const listed = await good(actors.director.call('GET', `contracts?teacherId=${state.teacher.id}`));
  assert.equal(listed.items[0].outdated, true);
});
