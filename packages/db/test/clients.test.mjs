import assert from 'node:assert/strict';
import { test } from '../../../tests/support/test-harness.mjs';
import { createDirectClient, createPoolClient, PrismaClient } from '../dist/index.js';

test('runtime and direct clients never fall back to the other connection', () => {
  assert.deepEqual(createPoolClient({ DIRECT_URL: 'postgresql://localhost/direct' }), {
    ok: false,
    error: { code: 'DATABASE_URL_MISSING', variable: 'DATABASE_URL' },
  });
  assert.deepEqual(createDirectClient({ DATABASE_URL: 'postgresql://localhost/pool' }), {
    ok: false,
    error: { code: 'DATABASE_URL_MISSING', variable: 'DIRECT_URL' },
  });
});

test('invalid URLs return sanitized errors without leaking credentials', () => {
  for (const value of [' ', 'invalid-secret', 'https://user:secret@localhost/db']) {
    const result = createPoolClient({ DATABASE_URL: value });
    assert.equal(result.ok, false);
    assert.equal(JSON.stringify(result).includes('secret'), false);
  }
});

test('a test environment and the working database refuse each other', async () => {
  const open = (APP_ENV, name) =>
    createPoolClient({ APP_ENV, DATABASE_URL: `postgresql://app:secret@localhost/${name}` });
  const refused = {
    ok: false,
    error: { code: 'DATABASE_ENVIRONMENT_MISMATCH', variable: 'DATABASE_URL' },
  };
  assert.deepEqual(open('test', 'online_school'), refused);
  assert.deepEqual(open('qa', 'online_school'), refused);
  assert.deepEqual(open('production', 'online_school_test'), refused);
  assert.deepEqual(open('production', 'online_school_qa_railway'), refused);
  for (const [env, name] of [
    ['test', 'online_school_test'],
    ['qa', 'online_school_qa_railway'],
    ['production', 'online_school'],
    [undefined, 'online_school'],
  ]) {
    const result = open(env, name);
    assert.equal(result.ok, true);
    await result.value.$disconnect();
  }
});

test('both factories construct independently disposable Prisma clients offline', async () => {
  const environment = {
    DATABASE_URL: 'postgresql://localhost:6432/online_school',
    DIRECT_URL: 'postgresql://localhost:5432/online_school',
  };
  const pooled = createPoolClient(environment);
  const direct = createDirectClient(environment);
  assert.equal(pooled.ok, true);
  assert.equal(direct.ok, true);
  try {
    // Prisma returns a proxy; its public lifecycle methods are the runtime contract.
    assert.equal(typeof PrismaClient, 'function');
    assert.equal(typeof pooled.value.$connect, 'function');
    assert.equal(typeof direct.value.$connect, 'function');
    assert.notEqual(pooled.value, direct.value);
  } finally {
    await Promise.all([pooled.value.$disconnect(), direct.value.$disconnect()]);
  }
});
