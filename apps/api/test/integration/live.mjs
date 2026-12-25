import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { createDirectClient } from '@online-school/db';
import pg from '../../../../packages/db/node_modules/pg/lib/index.js';
import { QA, qaId, seedQA } from '../../../../packages/db/dist-tools/seed.js';
import { http } from '../../../../tests/support/http.mjs';
import { after, before } from '../../../../tests/support/test-harness.mjs';

export { QA, qaId };
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const iso = (ms) => new Date(ms).toISOString();

const url = process.env.TEACHER_TEST_DATABASE_URL;
assert.ok(url);
const target = new URL(url);
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname));
assert.match(target.pathname, /^\/online_school_test[a-z0-9_]*$/);
export const client = createDirectClient({ DIRECT_URL: url }).value;
export const pool = new pg.Pool({ connectionString: url });

/** The synthetic academy on a real server with the runtime database role; one session per person. */
export function live(prepare = async () => {}) {
  const sessions = {};
  const school = { client, pool, app: null };
  let base;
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
    // Modules read the environment while they load.
    const { AppModule } = await import('../../dist/app.module.js');
    const { SessionStore } = await import('../../dist/core/session/session.store.js');
    school.app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    await school.app.listen(0, '127.0.0.1');
    base = await school.app.getUrl();
    const store = school.app.get(SessionStore);
    school.open = async (name, accountId) => {
      sessions[name] = await client.$transaction(async (tx) =>
        store.issue(tx, accountId, (await tx.$queryRaw`SELECT clock_timestamp() AS now`)[0].now),
      );
    };
    for (const name of ['director', 'manager', 'teacher'])
      await school.open(name, qaId(`seed-${name}-001/auth`));
    await prepare(school);
  });
  after(async () => {
    await school.app?.close();
    await client.$disconnect();
    await pool.end();
  });
  school.call = async (actor, method, path, body, key = randomUUID()) => {
    const s = sessions[actor];
    const read = method === 'GET';
    const response = await http(`${base}/api/v1/${path}`, {
      method,
      headers: {
        cookie: s ? `__Host-school_session=${s.token}; __Host-school_csrf=${s.csrfToken}` : '',
        ...(read
          ? {}
          : {
              'content-type': 'application/json',
              'idempotency-key': key,
              'x-csrf-token': s?.csrfToken ?? '',
            }),
      },
      ...(read ? {} : { body: JSON.stringify(body ?? {}) }),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  /** The body of a successful answer; anything else fails the test with the answer in the message. */
  school.good = async (...args) => {
    const r = await school.call(...args);
    assert.ok(r.status < 300, `${args[1]} ${args[2]}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  school.refused = async (status, code, ...args) => {
    const r = await school.call(...args);
    assert.deepEqual(
      [r.status, r.body?.code],
      [status, code ?? r.body?.code],
      JSON.stringify(r.body),
    );
  };
  return school;
}
