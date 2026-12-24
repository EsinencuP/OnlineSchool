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
async function invite(label, kind) {
  const r = await post('director/staff', person(label, kind));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
const access = async ({ kind, id }) => {
  const r = await actors.director.call('GET', `director/staff/${kind}/${id}/access`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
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

test('only the director invites, and only a manager or a teacher', async () => {
  for (const actor of ['manager', 'teacher'])
    assert.equal((await post('director/staff', person('stranger'), actor)).status, 403);
  for (const kind of ['DIRECTOR', 'TECH_OPERATOR'])
    assert.equal((await post('director/staff', person('stranger', kind))).status, 422);
  await invite('taken');
  expectCode(await post('director/staff', person('TAKEN')), 409, 'EMAIL_ALREADY_USED');
});

test('a teacher joins alone: password, passkey, own cabinet', async () => {
  const invitation = await invite('joining-teacher');
  assert.equal((await access(invitation)).state, 'INVITED');
  const early = await (
    await Browser.open()
  ).call('POST', 'auth/session', {
    email: invitation.email,
    password,
  });
  assert.equal(early.status, 401);
  const joined = await accept(invitation);
  assert.equal(joined.status, 200, JSON.stringify(joined.body));
  assert.deepEqual(joined.body.account.roles, ['TEACHER']);
  assert.equal(joined.body.mfa_completed, false);
  assert.equal((await access(invitation)).state, 'SECOND_FACTOR_NEEDED');
  assert.equal((await joined.browser.call('GET', 'teacher/contracts')).status, 403);
  await passkey(joined.browser);
  assert.equal((await joined.browser.call('GET', 'teacher/contracts')).status, 200);
  const state = await access(invitation);
  assert.deepEqual([state.state, state.canInvite], ['READY', false]);
  assert.ok(state.joinedAt);
  expectCode(
    await post(`director/staff/TEACHER/${invitation.id}/invitation`, {}),
    409,
    'STAFF_ALREADY_JOINED',
  );
  // An invited manager gets exactly the manager's rights.
  const manager = await accept(await invite('joining-manager', 'MANAGER'));
  await passkey(manager.browser);
  assert.equal((await manager.browser.call('GET', 'manager/me')).status, 200);
  assert.equal((await manager.browser.call('GET', 'director/staff')).status, 403);
});

test('an invitation works once, for its address and only in time', async () => {
  const invitation = await invite('careful');
  const wrong = [
    { token: randomBytes(32).toString('base64url') },
    { email: 'somebody-else@online-school.invalid' },
  ];
  for (const extra of wrong) expectCode(await accept(invitation, extra), 400, 'INVITATION_INVALID');
  assert.equal((await accept(invitation, { password: 'short' })).status, 422);
  // Two browsers at once: exactly one of them joins.
  const both = await Promise.all([accept(invitation), accept(invitation)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 400], JSON.stringify(both[0].body));

  const late = await invite('late');
  await pool.query('ALTER TABLE staff_invitations DISABLE TRIGGER trg_staff_invitation');
  await pool.query(
    "UPDATE staff_invitations SET created_at=now()-interval '73 hours', expires_at=now()-interval '1 hour' WHERE id=$1",
    [late.invitationId],
  );
  await pool.query('ALTER TABLE staff_invitations ENABLE TRIGGER trg_staff_invitation');
  expectCode(await accept(late), 400, 'INVITATION_INVALID');
  assert.equal((await access(late)).state, 'INVITATION_NEEDED');
});

test('a new invitation replaces the old one and can correct the address', async () => {
  const first = await invite('mistyped');
  const again = (body) => post(`director/staff/TEACHER/${first.id}/invitation`, body);
  expectCode(await again({ email: 'taken@online-school.invalid' }), 409, 'EMAIL_ALREADY_USED');
  const second = await again({ email: 'corrected@online-school.invalid' });
  assert.equal(second.status, 200, JSON.stringify(second.body));
  expectCode(await accept(first), 400, 'INVITATION_INVALID');
  const intruder = await accept(second.body);
  assert.equal(intruder.status, 200);
  // Joined without a passkey: the director takes the access back and invites again.
  const third = await again({});
  assert.equal(third.status, 200, JSON.stringify(third.body));
  assert.equal((await intruder.browser.call('GET', 'auth/session')).status, 401);
  assert.equal(
    (
      await (
        await Browser.open()
      ).call('POST', 'auth/session', {
        email: second.body.email,
        password,
      })
    ).status,
    401,
  );
  assert.equal((await accept(third.body)).status, 200);
});

test('switching a person off closes the invitation and the open session', async () => {
  const status = (who, action) =>
    post(`director/staff/TEACHER/${who.id}/${action}`, { reason: 'Did not start' });
  const invited = await invite('never-came');
  assert.equal((await status(invited, 'deactivate')).status, 200);
  assert.equal((await access(invited)).state, 'CLOSED');
  expectCode(await accept(invited), 400, 'INVITATION_INVALID');
  assert.equal((await status(invited, 'reactivate')).status, 200);
  expectCode(await accept(invited), 400, 'INVITATION_INVALID');
  assert.equal((await access(invited)).state, 'INVITATION_NEEDED');

  const working = await invite('left-early');
  const { browser } = await accept(working);
  await passkey(browser);
  assert.equal((await browser.call('GET', 'teacher/contracts')).status, 200);
  assert.equal((await status(working, 'deactivate')).status, 200);
  assert.ok([401, 403].includes((await browser.call('GET', 'teacher/contracts')).status));
});

test('the token is shown once and never stored', async () => {
  const key = randomUUID();
  const body = person('once');
  const first = await post('director/staff', body, 'director', key);
  assert.match(first.body.token, /^[\w-]{43}$/);
  const repeat = await post('director/staff', body, 'director', key);
  assert.deepEqual(repeat.body, { ...first.body, token: null });
  for (const table of ['staff_invitations', 'idempotency_records', 'audit_events', 'outbox_events'])
    assert.equal(
      (
        await pool.query(`SELECT count(*)::int AS n FROM ${table} t WHERE t::text LIKE $1`, [
          `%${first.body.token}%`,
        ])
      ).rows[0].n,
      0,
      table,
    );
});

test('the first working day is recorded once', async () => {
  const teacher = await invite('starting');
  const start = (startsOn, actor) =>
    post(
      `director/staff/TEACHER/${teacher.id}/start`,
      { startsOn, basis: 'Agreed with the teacher' },
      actor,
    );
  assert.equal((await start('2026-11-02', 'manager')).status, 403);
  for (const day of ['2026-02-31', '2126-01-01'])
    expectCode(await start(day), 422, 'START_DATE_INVALID');
  assert.equal((await start('2026-11-02')).status, 200);
  expectCode(await start('2026-12-01'), 409, 'TEACHER_ALREADY_STARTED');
  assert.equal((await access(teacher)).startsOn, '2026-11-02');
});

test('the database refuses to invite a director or to reopen an invitation', async () => {
  const insert = (accountId) =>
    client.staffInvitation.create({
      data: {
        account_id: accountId,
        token_hash: randomBytes(32).toString('hex'),
        created_by_id: QA.director,
        expires_at: new Date(Date.now() + 3600000),
      },
    });
  await assert.rejects(insert(qaId('seed-director-001/auth')), /not joined|ck_staff_invitation/);
  const joined = await client.staffInvitation.findFirstOrThrow({
    where: { accepted_at: { not: null }, account: { password_hash: { not: null } } },
  });
  await assert.rejects(insert(joined.account_id), /not joined|ck_staff_invitation/);
  await assert.rejects(
    pool.query('UPDATE staff_invitations SET accepted_at=NULL WHERE accepted_at IS NOT NULL'),
    /final/,
  );
  await assert.rejects(pool.query('DELETE FROM staff_invitations'), /final/);
});
